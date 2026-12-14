export const MAX_CSV_BYTES = 192_000;
export const MAX_PRODUCTS = 250;
export const SAMPLE_PRODUCTS = 200;
const SALES = Array.from({length: 7}, (_, i) => 'sold_d' + (i + 1));
const COLUMNS = ['sku', 'product', 'category', 'stock', 'lead_days', 'safety_stock', ...SALES];

export function parseRows(source) {
  const rows = [];
  let row = [], field = '', quoted = false, closed = false;
  const finishField = () => {
    row.push(field.trim());
    field = '';
    closed = false;
  };
  const finishRow = () => {
    finishField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  const input = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (input[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === ',') finishField();
    else if (ch === '\n') finishRow();
    else if (closed) {
      if (ch !== ' ' && ch !== '\t') throw new Error('Unexpected text after a quoted CSV field.');
    } else if (ch === '"') {
      if (field) throw new Error('A quoted CSV field must start with a double quote.');
      quoted = true;
    } else field += ch;
  }
  if (quoted) throw new Error('The CSV contains an unclosed quoted field.');
  finishRow();
  return rows;
}

export function planInventory(csv) {
  if (typeof csv !== 'string' || new TextEncoder().encode(csv).length > MAX_CSV_BYTES) {
    throw new Error('Choose a CSV file under 192 KB.');
  }
  const [headers, ...rows] = parseRows(csv);
  if (!headers || !rows.length) throw new Error('The CSV needs a header and at least one product.');
  if (rows.length > MAX_PRODUCTS) throw new Error('Upload at most ' + MAX_PRODUCTS + ' products.');
  const normalized = headers.map(header => header.toLowerCase());
  if (new Set(normalized).size !== normalized.length) throw new Error('CSV headers must be unique.');
  const missing = COLUMNS.filter(column => !normalized.includes(column));
  if (missing.length) throw new Error('Missing columns: ' + missing.join(', ') + '. See the sample CSV.');
  const index = Object.fromEntries(normalized.map((column, i) => [column, i]));
  const skus = new Set();
  return rows.map((row, i) => {
    const label = 'Product row ' + (i + 1) + ': ';
    if (row.length !== headers.length) throw new Error(label + 'column count differs from the header.');
    const readText = (column, limit) => {
      const value = row[index[column]];
      if (!value || value.length > limit || /[\x00-\x1F\x7F]/.test(value)) {
        throw new Error(label + column + ' must contain 1–' + limit + ' characters on one line.');
      }
      return value;
    };
    const readNumber = (column, min = 0, max = 1_000_000) => {
      const value = row[index[column]];
      if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
        throw new Error(label + column + ' must be a whole number from ' + min + ' to ' + max + '.');
      }
      return Number(value);
    };

    const sku = readText('sku', 30).toUpperCase();
    if (skus.has(sku)) throw new Error(label + 'duplicate SKU ' + sku + '.');
    skus.add(sku);
    const product = readText('product', 80);
    const category = readText('category', 40);
    const stock = readNumber('stock');
    const leadDays = readNumber('lead_days', 1, 365);
    const safetyStock = readNumber('safety_stock');
    const sales = SALES.map(column => readNumber(column));
    const forecast = sales.reduce((sum, count) => sum + count, 0);
    const daily = forecast / 7;
    const leadDemand = Math.ceil(forecast * leadDays / 7);
    const reorderPoint = leadDemand + safetyStock;
    const cover = daily > 0 ? stock / daily : null;
    const status = stock === 0 ? 'Out of stock'
      : stock < leadDemand ? 'Stockout risk'
      : stock <= reorderPoint && reorderPoint > 0 ? 'Reorder soon' : 'Healthy';
    const orderTarget = leadDemand + forecast + safetyStock;
    const orderQty = status === 'Healthy' ? 0 : Math.max(0, orderTarget - stock);
    return {sku, product, category, stock, leadDays, safetyStock, sales, forecast, daily,
      leadDemand, reorderPoint, cover, status, orderQty};
  });
}

const priority = {'Out of stock': 0, 'Stockout risk': 1, 'Reorder soon': 2, 'Healthy': 3};
export function sortByRisk(items) {
  return [...items].sort((a, b) => priority[a.status] - priority[b.status]
    || (a.cover ?? Infinity) - (b.cover ?? Infinity) || a.product.localeCompare(b.product));
}

const qty = value => value.toLocaleString('en-IN');
const decimal = value => value.toLocaleString('en-IN', {maximumFractionDigits: 1});

export function matchingItems(question, items, sku) {
  if (sku) return items.filter(item => item.sku === sku);
  const canonical = value => value.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu,' ').trim();
  const fullQuestion = ' ' + canonical(question) + ' ';
  const exact = items.filter(item => [item.sku,item.product].some(value => {
    const full = canonical(value);
    return full && fullQuestion.includes(' ' + full + ' ');
  }));
  if (exact.length) return exact;
  const words = question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const common = new Set(['the', 'and', 'stock', 'item', 'product', 'or', 'of', 'a', 'for']);
  return items.filter(item => {
    const nameWords = item.product.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    const identifiers = [item.sku.toLowerCase(), ...nameWords.filter(word => word.length >= 3 && !common.has(word))];
    const wholeQuestion = ' ' + question.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, ' ') + ' ';
    return identifiers.some(identifier => words.includes(identifier) || wholeQuestion.includes(' ' + identifier + ' '));
  });
}

export function demoReply(question, items, matches) {
  const query = question.toLowerCase();
  if (matches.length) {
    const result = matches.slice(0, 6).map(item => {
      const cover = item.cover === null ? 'Seven-day sales were zero, so stock cover is unavailable.'
        : 'At ' + decimal(item.daily) + ' units/day, current stock covers about ' + decimal(item.cover) + ' days.';
      const action = item.orderQty > 0 ? ' Suggested order: ' + qty(item.orderQty) +
        ' units, covering the lead time, seven further days and safety stock.' : '';
      return item.product + ' (' + item.sku + ') · ' + item.status + '\n' +
        qty(item.stock) + ' units in stock. ' + cover + ' Expected demand over ' + item.leadDays +
        ' supplier day(s): ' + qty(item.leadDemand) + ' units. Reorder point: ' +
        qty(item.reorderPoint) + ' units, including ' + qty(item.safetyStock) + ' safety units.' + action;
    });
    if (matches.length > 6) result.push('Use a full product name or SKU to narrow these matches.');
    return result.join('\n\n');
  }
  if (/\b(formula|calculat(?:e|ed|ion)|method|kaise)\b/.test(query)) {
    return 'Daily demand is total sales over the last seven days divided by seven. Lead-time demand is daily demand multiplied by supplier lead time, rounded up. Reorder point adds safety stock. For flagged products, the suggested order tops up stock to the reorder point plus another seven days of expected sales.';
  }
  if (/\b(reorder(?:s|ed|ing)?|restock(?:s|ed|ing)?|alerts?|risk|low|urgent|shortage|khatam|mangwana|stockout)\b/.test(query) || ['रीऑर्डर', 'स्टॉक कम', 'खत्म', 'मंगाना'].some(term => query.includes(term))) {
    const alerts = sortByRisk(items).filter(item => item.status !== 'Healthy');
    if (!alerts.length) return 'No product has reached its reorder point in the current dataset.';
    return alerts.length + ' product(s) need attention.\n\n' + alerts.slice(0, 8).map(item =>
      item.product + ' · ' + item.status + ' · ' + qty(item.stock) + ' on hand · suggested order ' +
      qty(item.orderQty) + ' units').join('\n') +
      (alerts.length > 8 ? '\n\nOpen Reorder alerts to see every flagged product.' : '');
  }
  if (/\b(demand|forecast|popular|selling|bik|bikega)\b/.test(query) || ['मांग', 'बिक्री', 'पूर्वानुमान'].some(term => query.includes(term))) {
    const leaders = [...items].sort((a, b) => b.forecast - a.forecast).slice(0, 5);
    const total = items.reduce((sum, item) => sum + item.forecast, 0);
    return 'Estimated demand for the next seven days is ' + qty(total) + ' units across ' + items.length +
      ' products, based on the last seven days of sales.\n\nHighest forecasts\n' +
      leaders.map(item => item.product + ' · ' + qty(item.forecast) + ' units').join('\n');
  }
  if (/\b(summary|overview|total|inventory)\b/.test(query)) {
    const stock = items.reduce((sum, item) => sum + item.stock, 0);
    const alerts = items.filter(item => item.status !== 'Healthy').length;
    return 'The current dataset contains ' + items.length + ' products and ' + qty(stock) +
      ' units on hand. ' + alerts + ' product(s) need replenishment attention.';
  }
  return 'I can use the current dataset to list reorder alerts, estimate seven-day demand, explain the formula, or inspect a specific product. Ask by product name or SKU for a stock and lead-time breakdown.';
}
