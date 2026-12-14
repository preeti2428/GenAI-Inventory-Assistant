import {matchingItems, parseRows, planInventory, sortByRisk} from './inventory.mjs';

const DAY = 86_400_000;
const MAX_UNITS = 1_000_000;
const skuKey = sku => 'sku:' + sku;
export const scenarios = [
  ['normal', 'Normal', 0], ['promotion', 'Promotion', 25], ['festival', 'Festival', 40],
  ['slow', 'Slow week', -15], ['custom', 'Custom', null]
];
export const blankLedger = () => ({
  stock: {}, branches: {}, quotes: {}, history: {}, recordedDays: {}, orders: [], movements: [],
  scenario: {preset: 'normal', uplift: 0}
});
export const supplyQuote = () => ({
  name: '', leadDays: 1, available: 1000, unitPrice: 0, shipping: 0, taxRate: 0
});

const demoPrices = new Map([
  ['GR-101', 68], ['GR-102', 39], ['GR-103', 40], ['GR-104', 66],
  ['DY-201', 25], ['DY-202', 28], ['DY-203', 76], ['PN-301', 111],
  ['PN-302', 39], ['PN-303', 64], ['SN-401', 12], ['SN-402', 25],
  ['BV-501', 52], ['BV-502', 12]
]);

export function quotesFor(ledger, item, sample) {
  const saved = ledger.quotes[skuKey(item.sku)];
  if (saved) return saved;
  if (!sample) return [];
  const categoryPrice = {Produce:32,Vegetables:28,Grains:51,Pulses:70,Dairy:45,Pantry:69,Spices:36,Bakery:41,Snacks:24,Beverages:30,Frozen:62,Household:78};
  const variant = [...item.sku].reduce((total,char)=>total+char.charCodeAt(0),0)%17;
  const price = demoPrices.get(item.sku) ?? (categoryPrice[item.category] ?? 45) + variant;
  return [
    {name: 'Demo Local Wholesale', leadDays: item.leadDays, available: 2500, unitPrice: price,
      shipping: 100, taxRate: 5, reliability: 92},
    {name: 'Demo Express Supply', leadDays: Math.max(1, item.leadDays - 4), available: 900,
      unitPrice: price + 9, shipping: 160, taxRate: 5, reliability: 98}
  ];
}

export function branchFor(ledger, item, sample) {
  return ledger.branches[skuKey(item.sku)] ?? (sample
    ? {name: 'Demo North Branch', stock: item.sku === 'GR-101' ? 36 : 20, reserve: 12}
    : {name: '', stock: 0, reserve: 0});
}

const csvValue = value => '"' + String(value).replaceAll('"', '""') + '"';
export function adjustedInventory(base, ledger) {
  const header = ['sku','product','category','stock','lead_days','safety_stock',
    'sold_d1','sold_d2','sold_d3','sold_d4','sold_d5','sold_d6','sold_d7'];
  const csv = [header.join(','), ...base.items.map(item => [
    item.sku, item.product, item.category, ledger.stock[skuKey(item.sku)] ?? item.stock,
    item.leadDays, item.safetyStock, ...item.sales
  ].map(csvValue).join(','))].join('\n');
  return {csv, items: sortByRisk(planInventory(csv))};
}

function dateValue(value) {
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) && Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(iso) && new Date(iso).toISOString().slice(0, 10) === value ? iso : null;
}

export function parseSalesHistory(csv, items, today) {
  if (typeof csv !== 'string' || new TextEncoder().encode(csv).length > 1_000_000) {
    throw new Error('Use a sales history CSV under 1 MB.');
  }
  const [head, ...rows] = parseRows(csv);
  const expected = ['sku','date','units_sold','stockout'];
  if (!head || head.length !== expected.length ||
      expected.some((column, i) => head[i].toLowerCase() !== column) || !rows.length || rows.length > 15000) {
    throw new Error('Use the header sku,date,units_sold,stockout and at most 15,000 rows.');
  }
  const present = new Set(items.map(item => item.sku));
  const seen = new Set();
  const byProduct = {};
  rows.forEach(([raw, date, units, flag, ...extra], i) => {
    const sku = raw?.toUpperCase();
    const out = flag?.toLowerCase();
    const id = sku + '@' + date;
    if (extra.length || !present.has(sku) || dateValue(date) === null || date >= today ||
        !/^\d+$/.test(units ?? '') || +units > MAX_UNITS || !['0','1','true','false'].includes(out) || seen.has(id)) {
      throw new Error('History row ' + (i + 2) + ' needs a known SKU, a unique past date, whole sales, and stockout 0 or 1.');
    }
    seen.add(id);
    (byProduct[skuKey(sku)] ??= []).push({date, sales:+units, out:out === '1' || out === 'true'});
  });
  return byProduct;
}

export function dateFor(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset()*60_000).toISOString().slice(0,10);
}

function byDay(item, ledger, today, sample) {
  const uploaded = ledger.history[skuKey(item.sku)];
  const date = dateValue(today);
  const recorded = Object.values(ledger.recordedDays?.[skuKey(item.sku)] ?? {});
  const demo = sample ? Array.from({length:28}, (_, index) => {
    const gap = 28 - index;
    const out = item.sku === 'GR-101' && [15,22].includes(gap);
    const sales = item.sales[index % 7];
    return {date:new Date(date - gap*DAY).toISOString().slice(0,10), sales:out ? 0 : sales, out};
  }) : [];
  const history = new Map([...(uploaded ? [] : demo), ...recorded, ...(uploaded ?? [])].map(row => [row.date,row]));
  return [...history.values()].filter(row=>row.date<today && dateValue(row.date)>=date-56*DAY);
}

function forecast(item, ledger, today, sample) {
  const rows = byDay(item, ledger, today, sample);
  const inStock = rows.filter(row => !row.out);
  const average = inStock.length
    ? inStock.reduce((total, row) => total + row.sales, 0) / inStock.length : item.daily;
  const lostSales = rows.filter(row => row.out).reduce((sum, row) => sum + Math.max(0, average - row.sales), 0);
  const uplift = ledger.scenario.uplift;
  const projected = average * (1 + uplift/100);
  return {average, projected, forecast7: Math.ceil(projected*7), excluded: rows.length-inStock.length,
    observed:inStock.length, estimatedLost:Math.round(lostSales)};
}

const priceToPaise = amount => Math.round(Number(amount)*100);
export function estimateBill(quote, quantity) {
  const unit = priceToPaise(quote.unitPrice);
  const subtotal = unit*quantity;
  const tax = Math.round(subtotal*quote.taxRate/100);
  const shipping = priceToPaise(quote.shipping);
  return {unit, subtotal, tax, shipping, total: subtotal+tax+shipping};
}

function replenishmentQty(item, daily, lead) {
  const target = Math.ceil(lead*daily)+Math.ceil(daily*7)+item.safetyStock;
  return Math.max(0, target-item.stock);
}

export function planReplenishment(item, ledger, today, sample) {
  const demand = forecast(item, ledger, today, sample);
  const cover = demand.projected > 0 ? item.stock / demand.projected : null;
  const lead = Math.ceil(demand.projected*item.leadDays);
  const risk = item.stock === 0 ? 'Out of stock'
    : item.stock < lead ? 'Stockout risk'
    : lead+item.safetyStock > 0 && item.stock <= lead+item.safetyStock ? 'Reorder soon' : 'Healthy';
  const openOrder = ledger.orders.find(order => order.sku === item.sku && order.status === 'Confirmed');
  const requested = replenishmentQty(item, demand.projected, item.leadDays);
  const offers = quotesFor(ledger, item, sample).map(quote => {
    const need = replenishmentQty(item, demand.projected, quote.leadDays);
    const qty = Math.min(need, quote.available, MAX_UNITS-item.stock);
    const timely = cover === null || quote.leadDays <= cover;
    return {quote, qty, need, timely, bill: estimateBill(quote, qty)};
  }).filter(offer => offer.qty > 0).sort((a, b) => {
    const rank = offer => offer.timely ? (offer.qty === offer.need ? 0 : 1) : (offer.qty === offer.need ? 2 : 3);
    return rank(a)-rank(b) || (!a.timely && !b.timely ? a.quote.leadDays-b.quote.leadDays : 0)
      || a.bill.total-b.bill.total || a.quote.leadDays-b.quote.leadDays;
  });
  const branch = branchFor(ledger, item, sample);
  const transferable = Math.min(Math.max(0,branch.stock-branch.reserve),requested,MAX_UNITS-item.stock);
  return {item, demand, cover, risk, openOrder, offers, draft:risk === 'Healthy' || openOrder ? null : offers[0] ?? null,
    branch, transferable:risk === 'Healthy' ? 0 : transferable};
}

function whole(value, low, high, label) {
  if (String(value).trim() === '' || !Number.isInteger(+value) || +value < low || +value > high) {
    throw new Error(label + ' must be a whole number from ' + low + ' to ' + high + '.');
  }
  return +value;
}

function money(value, max, label) {
  if (String(value).trim() === '' || !Number.isFinite(+value) || +value < 0 || +value > max) {
    throw new Error(label + ' must be between 0 and ' + max + '.');
  }
  return Math.round(+value * 100) / 100;
}

function name(value, label) {
  const text = value.trim();
  if (!text || text.length > 80) throw new Error(label + ' must contain 1–80 characters.');
  return text;
}

export function previewDemandQuestion(question, items, ledger, today, sample) {
  if (!/\bwhat if\b/i.test(question) || !/\b(?:demand|sales)\b/i.test(question)) return null;
  const number = question.match(/([+-]?\d{1,3})\s*(?:%|percent\b)/i);
  if (!number) return 'Include the demand change as a percentage and a product name, for example Basmati Rice and 30%.';
  const decrease = /\b(?:falls?|drops?|decreases?|decreased|declines?|lower|less|reduces?|reduced)\b/i.test(question);
  const amount = decrease ? -Math.abs(+number[1]) : +number[1];
  let scenario;
  try {scenario = scenarioValue('custom',amount);} catch(error) {return error.message;}
  const matches = matchingItems(question,items);
  if (matches.length !== 1) return 'Name one product or SKU so I can calculate a stock-cover and purchase estimate.';
  const result = planReplenishment(matches[0],{...ledger,scenario},today,sample);
  const cover = result.cover === null ? 'unavailable with zero projected demand' : result.cover.toFixed(1)+' days';
  const draft = result.draft ? ' Estimated purchase: '+result.draft.qty+' units from '+result.draft.quote.name+'.' : '';
  return 'What-if preview for '+result.item.product+' ('+(amount>0?'+':'')+amount+'% demand). '
    + 'Projected 7-day demand: '+result.demand.forecast7+' units. Stock cover: '+cover+'. '+result.risk+'.'+draft
    + ' The active planning scenario and purchase orders are unchanged.';
}

export function normalizeQuotes(values) {
  if (values.length > 4) throw new Error('Use up to four supplier quotes per product.');
  const seen = new Set();
  return values.map(row => {
    const title = name(row.name, 'Supplier name');
    const key = title.toLowerCase();
    if (seen.has(key)) throw new Error('Supplier names must be unique per product.');
    seen.add(key);
    const unitPrice = money(row.unitPrice, 100000, 'Unit price');
    if (unitPrice === 0) throw new Error('Enter a unit price above zero.');
    const reliability = row.reliability == null || String(row.reliability).trim() === ''
      ? undefined : money(row.reliability,100,'Reliability');
    return {name:title, leadDays:whole(row.leadDays,1,365,'Lead time'),
      available:whole(row.available,0,MAX_UNITS,'Available quantity'),
      unitPrice, shipping:money(row.shipping,100000,'Delivery charge'),
      taxRate:money(row.taxRate,100,'Tax rate'),...(reliability===undefined?{}:{reliability})};
  });
}

export function normalizeBranch(value) {
  const stock = whole(value.stock,0,MAX_UNITS,'Branch stock');
  return {name:name(value.name,'Branch name'),stock,reserve:whole(value.reserve,0,stock,'Branch reserve')};
}

export function scenarioValue(preset, custom) {
  const choice = scenarios.find(([id]) => id === preset);
  if (!choice) throw new Error('Choose a valid demand scenario.');
  return {preset,uplift:choice[2] ?? whole(custom,-90,300,'Demand change')};
}

const record = (base, ledger, sku) => {
  const item = base.items.find(product => product.sku === sku);
  if (!item) throw new Error('This product is no longer in the active dataset.');
  return {...item,stock:ledger.stock[skuKey(sku)] ?? item.stock};
};

function addMovement(ledger, item, type, quantity, now, detail) {
  ledger.movements.unshift({id:crypto.randomUUID(),sku:item.sku,product:item.product,type,quantity,
    stock:ledger.stock[skuKey(item.sku)],date:now.toISOString(),detail});
  ledger.movements = ledger.movements.slice(0,500);
}

export function recordSale(base, ledger, sku, raw, now) {
  const item = record(base,ledger,sku);
  const qty = whole(raw,1,MAX_UNITS,'Sale quantity');
  if (qty > item.stock) throw new Error(item.product + ' has only ' + item.stock + ' available to sell.');
  const key = skuKey(sku);
  ledger.stock[key] = item.stock-qty;
  const days = ((ledger.recordedDays ??= {})[key] ??= {});
  const date = dateFor(now);
  const previous = days[date];
  days[date] = {date,sales:(previous?.sales ?? 0)+qty,out:Boolean(previous?.out || item.stock===qty)};
  const stale = Object.keys(days).filter(day=>dateValue(day)<dateValue(date)-56*DAY);
  for (const day of stale) delete days[day];
  addMovement(ledger,item,'Sale',qty,now,item.stock === qty ? 'Stock reached zero' : '');
}

export function transferStock(base, ledger, sku, raw, now) {
  const item = record(base,ledger,sku);
  const branch = branchFor(ledger,item,base.sample);
  const max = Math.min(branch.stock-branch.reserve,MAX_UNITS-item.stock);
  const qty = whole(raw,1,MAX_UNITS,'Transfer quantity');
  if (qty > max) throw new Error('The branch has only ' + Math.max(0,max) + ' transferable units.');
  ledger.stock[skuKey(sku)] = item.stock+qty;
  ledger.branches[skuKey(sku)] = {...branch,stock:branch.stock-qty};
  addMovement(ledger,item,'Branch transfer',qty,now,branch.name);
}

export function confirmPurchase(base, ledger, sku, expected, now) {
  const item = record(base,ledger,sku);
  const calculated = planReplenishment(item,ledger,dateFor(now),base.sample);
  if (calculated.openOrder) throw new Error('An open purchase order already exists for this product.');
  const draft = calculated.draft;
  if (!draft || JSON.stringify(draft) !== JSON.stringify(expected)) {
    throw new Error('The draft changed. Review the latest quantity and bill before confirming.');
  }
  const id = 'PO-' + crypto.randomUUID().slice(0,8).toUpperCase();
  const order = {id,sku,product:item.product,supplier:draft.quote.name,quote:draft.quote,
    qty:draft.qty,bill:draft.bill,status:'Confirmed',created:now.toISOString()};
  ledger.orders.unshift(order);
  return order;
}

export function settlePurchase(base, ledger, id, mode, now) {
  const order = ledger.orders.find(entry => entry.id === id);
  if (!order || order.status !== 'Confirmed') throw new Error('This purchase order is no longer open.');
  if (mode === 'receive') {
    const item = record(base,ledger,order.sku);
    if (item.stock+order.qty > MAX_UNITS) throw new Error('Receiving this order would exceed the stock limit.');
    ledger.stock[skuKey(order.sku)] = item.stock+order.qty;
    addMovement(ledger,item,'Purchase received',order.qty,now,order.id);
    order.status = 'Received';
  } else if (mode === 'cancel') {
    order.status = 'Cancelled';
  } else throw new Error('Unknown purchase-order action.');
  order.updated = now.toISOString();
}
