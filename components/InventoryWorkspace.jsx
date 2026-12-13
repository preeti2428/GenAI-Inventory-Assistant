'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {MAX_CSV_BYTES, planInventory, sortByRisk, matchingItems, demoReply} from '../lib/inventory.mjs';
import Icon from './Icon';
import VoiceInput from './VoiceInput';

const navigation = {
  dashboard: ['Dashboard', 'layout-dashboard'],
  alerts: ['Reorder alerts', 'bell'],
  chat: ['Ask assistant', 'sparkles'],
  data: ['Data', 'database']
};

const questions = [
  ['Which products need reordering?', 'Which products need reordering?'],
  ['Show the 7-day forecast', 'What is the seven-day demand forecast?'],
  ['Explain the reorder point', 'How is the reorder point calculated?']
];

const number = new Intl.NumberFormat('en-IN');
const compact = new Intl.NumberFormat('en-IN', {notation: 'compact', maximumFractionDigits: 1});
const decimal = new Intl.NumberFormat('en-IN', {maximumFractionDigits: 1});
const quantity = value => number.format(value);
const productCount = value => quantity(value) + (value === 1 ? ' product' : ' products');
const greeting = {author: 'Assistant', text: 'Ask about low stock, reorder recommendations, or seven-day demand.'};

function Badge({item}) {
  const style = item.status === 'Healthy' ? 'healthy' : item.status === 'Reorder soon' ? 'soon' : 'urgent';
  return <span className={'badge badge-' + style}>{item.status}</span>;
}

function Product({item, onSelect}) {
  return <button type="button" className="product-button" onClick={() => onSelect(item)}>{item.product}</button>;
}

function Metric({title, value, hint, tone, icon}) {
  return <article className="metric">
    <div><span className={'metric-icon ' + tone}><Icon name={icon}/></span><h2>{title}</h2></div>
    <strong>{quantity(value)}</strong><small>{hint}</small>
  </article>;
}

function Dashboard({items, alerts, onPage, onProduct}) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const demand = new Map();
  const sales = Array(7).fill(0);
  let stock = 0, forecast = 0, critical = 0;
  for (const item of items) {
    demand.set(item.category, (demand.get(item.category) || 0) + item.forecast);
    item.sales.forEach((units, day) => { sales[day] += units; });
    stock += item.stock;
    forecast += item.forecast;
    if (item.status === 'Out of stock' || item.status === 'Stockout risk') critical++;
  }
  const categories = [...demand.keys()].sort((a, b) => a.localeCompare(b));
  const categoryRanking = [...demand].sort((a, b) => b[1] - a[1]);
  const visible = categoryRanking.slice(0, 5);
  if (categoryRanking.length > 5) {
    visible.push(['Remaining categories', categoryRanking.slice(5).reduce((sum, [, value]) => sum + value, 0)]);
  }
  const topCategory = Math.max(1, ...visible.map(([, units]) => units));
  const peak = Math.max(...sales);
  const term = search.trim().toLowerCase();
  const filtered = items.filter(item => (!category || item.category === category) &&
    [item.product, item.sku, item.category].some(value => value.toLowerCase().includes(term)));

  return <section className="page" aria-labelledby="dashboard-title">
    <header className="hero">
      <div className="hero-copy">
        <h1 id="dashboard-title" tabIndex={-1}>Inventory dashboard</h1>
        <p>See where stock is running low, estimate demand, and plan your next order.</p>
        <div className="hero-actions">
          <button className="hero-primary" onClick={() => onPage('chat')}><Icon name="sparkles"/> Ask assistant</button>
          <button className="hero-secondary" onClick={() => onPage('alerts')}><Icon name="bell"/> Reorder alerts</button>
        </div>
      </div>
      <div className="hero-chart">
        <div className="hero-chart-head">
          <div><h2>Recent sales</h2><p>Last 7 days · units sold</p></div>
          <span><Icon name="trending-up"/></span>
        </div>
        <div className="sales-chart" aria-label="Units sold by day">
          {sales.map((units,index) => <div key={index} className={'sale-column' + (units && units === peak ? ' peak' : '')}>
            <strong>{units < 1000 ? quantity(units) : compact.format(units)}</strong>
            <progress aria-label={'Day ' + (index + 1) + ': ' + quantity(units) + ' units'} max={Math.max(peak * 1.15, 1)} value={units}/>
            <span>Day {index + 1}</span>
          </div>)}
        </div>
      </div>
    </header>
    <div className="metrics" aria-label="Inventory totals">
      <Metric title="Products" value={items.length} hint={categories.length + (categories.length === 1 ? ' category' : ' categories')} tone="lavender" icon="package"/>
      <Metric title="Stock on hand" value={stock} hint="Units across all products" tone="mint" icon="layers"/>
      <Metric title="Need attention" value={alerts.length} hint={critical ? quantity(critical) + ' at immediate risk' : 'No immediate stockout risk'} tone="apricot" icon="triangle-alert"/>
      <Metric title="7-day forecast" value={forecast} hint="Expected units sold" tone="sky" icon="trending-up"/>
    </div>
    <div className="overview">
      <article className="card" aria-labelledby="forecast-title">
        <div className="card-heading"><div><h2 id="forecast-title">Demand by category</h2><p>Estimated units over the next 7 days</p></div></div>
        <div className="chart">{visible.map(([name, units], index) => <div className="chart-row" key={index}>
          <span>{name}</span><meter min="0" max={topCategory} value={units} aria-label={name + ' expected units'}/><strong>{quantity(units)}</strong>
        </div>)}</div>
      </article>
      <article className="card" aria-labelledby="attention-title">
        <div className="card-heading"><div><h2 id="attention-title">Reorder priorities</h2><p>Products that need attention first</p></div>
          <button className="text-button" onClick={() => onPage('alerts')}>View all</button>
        </div>
        <div className="priorities">{alerts.length ? alerts.slice(0,3).map(item => <div className="priority-row" key={item.sku}>
          <div><Product item={item} onSelect={onProduct}/><small>{quantity(item.stock)} on hand · reorder point {quantity(item.reorderPoint)}</small></div>
          <Badge item={item}/>
        </div>) : <p className="empty">No products need reordering.</p>}</div>
      </article>
    </div>
    <article className="card inventory-card" aria-labelledby="stock-title">
      <div className="card-heading table-head">
        <div><h2 id="stock-title">Stock overview</h2><p aria-live="polite">Showing {quantity(filtered.length)} of {productCount(items.length)}</p></div>
        <div className="filters">
          <div className="search-field"><Icon name="search"/><input type="search" value={search} onChange={event => setSearch(event.target.value)} aria-label="Search products" placeholder="Search products"/></div>
          <select aria-label="Filter by category" value={category} onChange={event => setCategory(event.target.value)}>
            <option value="">All categories</option>{categories.map(name => <option key={name}>{name}</option>)}
          </select>
        </div>
      </div>
      <div className="table-scroll"><table>
        <thead><tr>{['Product','Category','In stock','7-day demand','Reorder point','Status'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{filtered.length ? filtered.map(item => <tr key={item.sku}>
          <td><Product item={item} onSelect={onProduct}/><small>{item.sku}</small></td>
          <td>{item.category}</td><td>{quantity(item.stock)}</td><td>{quantity(item.forecast)}</td><td>{quantity(item.reorderPoint)}</td><td><Badge item={item}/></td>
        </tr>) : <tr><td className="empty" colSpan="6">No products match these filters.</td></tr>}</tbody>
      </table></div>
    </article>
  </section>;
}

function Alerts({items, onProduct}) {
  return <section className="page" aria-labelledby="alerts-title">
    <div className="page-heading"><div><h1 id="alerts-title" tabIndex={-1}>Reorder alerts</h1><p>Review stockout risks and products that have reached their reorder point.</p></div></div>
    <div className="card">
      <div className="card-heading"><div><h2>Replenishment queue</h2><p>{productCount(items.length)} flagged</p></div></div>
      <div className="table-scroll"><table>
        <thead><tr>{['Product','In stock','Stock cover','Lead time','Reorder point','Suggested order','Status'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{items.length ? items.map(item => <tr key={item.sku}>
          <td><Product item={item} onSelect={onProduct}/><small>{item.sku}</small></td>
          <td>{quantity(item.stock)}</td><td>{item.cover === null ? '—' : decimal.format(item.cover) + ' days'}</td>
          <td>{quantity(item.leadDays)} d</td><td>{quantity(item.reorderPoint)}</td>
          <td>{item.orderQty ? quantity(item.orderQty) + ' units' : 'Review demand'}</td><td><Badge item={item}/></td>
        </tr>) : <tr><td className="empty" colSpan="7">No products are flagged in this dataset.</td></tr>}</tbody>
      </table></div>
    </div>
  </section>;
}

function Data({busy, notice, onUpload, onSample}) {
  const [dragging, setDragging] = useState(false);
  return <section className="page" aria-labelledby="data-title">
    <div className="page-heading"><div><h1 id="data-title" tabIndex={-1}>Inventory data</h1><p>Import stock and sales records to update the dashboard and alerts.</p></div></div>
    <div className="data-grid">
      <div className="card">
        <div className="card-heading"><div><h2>Import inventory CSV</h2><p>One row per product with seven days of sales.</p></div></div>
        <div className="data-content">
          <label className={'dropzone' + (dragging ? ' dragging' : '')}
            onDragOver={event => {event.preventDefault(); if (!busy) setDragging(true);}}
            onDragLeave={() => setDragging(false)}
            onDrop={event => {event.preventDefault(); setDragging(false); if (!busy) void onUpload(event.dataTransfer.files[0]);}}>
            <span><Icon name="upload"/></span><strong>Choose a CSV file</strong><small>or drag it here · 192 KB maximum</small>
            <input type="file" className="file-input" accept=".csv,text/csv" disabled={busy} onChange={event => {
              const file = event.currentTarget.files[0];
              event.currentTarget.value = '';
              if (file) void onUpload(file);
            }}/>
          </label>
          {notice && <p className={'notice' + (notice.error ? ' error' : '')} role="status">{notice.text}</p>}
        </div>
      </div>
      <div className="card">
        <div className="card-heading"><div><h2>Sample grocery data</h2><p>Try the demo with 14 grocery products and their sales records.</p></div></div>
        <div className="data-content">
          <div className="data-actions"><a className="primary" href="/sample-inventory.csv" download><Icon name="download"/> Download sample CSV</a>
            <button className="subtle" onClick={onSample} disabled={busy}>Load sample</button>
          </div>
          <details><summary>Required CSV columns</summary>
            <p><code>sku</code>, <code>product</code>, <code>category</code>, <code>stock</code>, <code>lead_days</code>, <code>safety_stock</code>, and <code>sold_d1</code> through <code>sold_d7</code>.</p>
            <p>Enter sales from oldest to newest. Use zero for days with no sales.</p>
          </details>
        </div>
      </div>
    </div>
  </section>;
}

function Chat({settings, messages, asking, question, setQuestion, onAsk}) {
  const log = useRef(null);
  const composer = useRef(null);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [messages, asking]);
  const insertTranscript = text => {
    setQuestion(previous => [previous.trim(), text].filter(Boolean).join(' ').slice(0,500));
    composer.current?.focus();
  };

  return <section className="page" aria-labelledby="chat-title">
    <div className="page-heading">
      <div><h1 id="chat-title" tabIndex={-1}>Ask assistant</h1><p>Get answers about stock, demand, and when to reorder.</p></div>
      <span className="mode">{settings.chat === 'groq' ? 'Live AI configured' : 'Demo answers'}</span>
    </div>
    <div className="card chat-card">
      <div ref={log} className="messages" role="log" aria-label="Conversation" aria-live="polite">
        {messages.map(({author,text}, index) => <div key={index} className={'message' + (author === 'You' ? ' user' : '')}>
          <strong>{author}</strong><p>{text}</p>
        </div>)}
        {asking && <div className="message"><strong>Assistant</strong><p>Checking the inventory…</p></div>}
      </div>
      <div className="chat-controls">
        <div className="prompts" aria-label="Suggested questions">{questions.map(([label,text]) =>
          <button key={label} className="subtle" disabled={asking} onClick={() => onAsk(text)}>{label}</button>)}</div>
        <VoiceInput cloud={settings.transcription} onTranscript={insertTranscript} disabled={asking}/>
        <form className="chat-form" onSubmit={event => {event.preventDefault(); if (question.trim() && !asking) onAsk(question);}}>
          <input ref={composer} aria-label="Inventory question" placeholder="Type or dictate an inventory question…" value={question}
            onChange={event => setQuestion(event.target.value)} maxLength={500} required/>
          <button className="primary" type="submit" disabled={asking}>Send</button>
        </form>
      </div>
    </div>
  </section>;
}

export default function InventoryWorkspace() {
  const [page, setPage] = useState('dashboard');
  const [dataset, setDataset] = useState({csv: '', items: [], name: '', version: 0});
  const [settings, setSettings] = useState({chat: 'demo', transcription: false});
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([greeting]);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState(null);
  const [initialError, setInitialError] = useState('');
  const pendingQuestion = useRef(null);

  function openPage(name) {
    setPage(name);
    window.scrollTo(0,0);
    requestAnimationFrame(() => document.getElementById(name + '-title')?.focus({preventScroll:true}));
  }

  const accept = useCallback((csv, name, sample) => {
    const items = sortByRisk(planInventory(csv));
    pendingQuestion.current?.abort();
    pendingQuestion.current = null;
    setDataset(previous => ({csv, items, name: sample ? 'Sample grocery data' : name, version: previous.version + 1}));
    setAsking(false);
    setQuestion('');
    setMessages([greeting]);
    setInitialError('');
    setNotice({text: productCount(items.length) + ' loaded from ' + name + '.'});
  }, []);

  const sample = useCallback(async signal => {
    setBusy(true);
    try {
      const result = await fetch('/sample-inventory.csv', {signal});
      if (!result.ok) throw new Error('The sample CSV could not be loaded.');
      const csv = await result.text();
      if (!signal?.aborted) accept(csv, 'sample-inventory.csv', true);
    } catch (error) {
      if (!signal?.aborted) {
        if (signal) setInitialError(error.message);
        setNotice({text:error.message,error:true});
      }
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, [accept]);

  useEffect(() => {
    const controller = new AbortController();
    void sample(controller.signal);
    fetch('/api/status', {signal:controller.signal}).then(response => {
      if (!response.ok) throw new Error('Status unavailable.');
      return response.json();
    }).then(value => {if (!controller.signal.aborted) setSettings(value);}).catch(() => {});
    return () => {
      controller.abort();
      pendingQuestion.current?.abort();
    };
  }, [sample]);

  async function upload(file) {
    if (!file || busy) return;
    if (!file.name.toLowerCase().endsWith('.csv') || file.size > MAX_CSV_BYTES) {
      setNotice({text:'Choose a .csv file under 192 KB.',error:true});
      return;
    }
    setBusy(true);
    try {
      accept(await file.text(),file.name,false);
    } catch (error) {
      setNotice({text:error.message,error:true});
    } finally {
      setBusy(false);
    }
  }

  async function ask(raw, sku = '') {
    const text = raw.trim();
    if (!text || pendingQuestion.current) return;
    if (!dataset.csv) {
      setMessages(previous => [...previous,{author:'Assistant',text:'Load an inventory CSV in Data first.'}]);
      return;
    }
    const controller = new AbortController();
    pendingQuestion.current = controller;
    setAsking(true);
    setQuestion('');
    setMessages(previous => [...previous,{author:'You',text}]);
    let result;
    try {
      const response = await fetch('/api/chat',{
        method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,
        body:JSON.stringify({question:text,sku,csv:dataset.csv})
      });
      result = await response.json();
      if (!response.ok || !result.answer) throw new Error(result.error || 'No answer returned.');
    } catch {
      if (controller.signal.aborted) return;
      result = {mode:'fallback',answer:demoReply(text,dataset.items,matchingItems(text,dataset.items,sku))};
    }
    if (pendingQuestion.current !== controller) return;
    pendingQuestion.current = null;
    setAsking(false);
    const author = result.mode === 'ai' ? 'Groq AI' : result.mode === 'fallback' ? 'Demo answer · live AI unavailable' : 'Demo answer';
    setMessages(previous => [...previous,{author,text:result.answer}]);
  }

  function inspect(item) {
    openPage('chat');
    void ask('Explain the stock position for ' + item.product + ' (' + item.sku + ').',item.sku);
  }

  const alerts = dataset.items.filter(item => item.status !== 'Healthy');
  return <>
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark"><Icon name="package"/></span><div><strong>Inventory Assistant</strong><small>GenAI demand planning</small></div></div>
      <nav aria-label="Main navigation">{Object.entries(navigation).map(([name,[label,icon]]) => <button key={name}
        aria-current={page === name ? 'page' : undefined} onClick={() => openPage(name)}>
        <Icon name={icon}/> {label}{name === 'alerts' && alerts.length > 0 && <b>{quantity(alerts.length)}</b>}
      </button>)}</nav>
      <div className="sidebar-foot"><span className="dataset-symbol"><Icon name="database"/></span>
        <div><strong>{dataset.name || (busy ? 'Loading data' : 'No data loaded')}</strong>{dataset.items.length > 0 && <small>{productCount(dataset.items.length)}</small>}</div>
      </div>
    </aside>
    <main>
      <header className="topbar"><span>Planning workspace <span aria-hidden="true">/</span> <strong>{navigation[page][0]}</strong></span>
        <button className="subtle" onClick={() => openPage('data')}><Icon name="upload"/> Import CSV</button>
      </header>
      <div className="wrap">
        {initialError && <p className="notice error" role="alert">{initialError} Open Data to try again.</p>}
        {page === 'dashboard' && <Dashboard key={dataset.version} items={dataset.items} alerts={alerts} onPage={openPage} onProduct={inspect}/>}
        {page === 'alerts' && <Alerts items={alerts} onProduct={inspect}/>}
        {page === 'chat' && <Chat key={dataset.version} settings={settings} messages={messages} asking={asking} question={question} setQuestion={setQuestion} onAsk={ask}/>}
        {page === 'data' && <Data busy={busy} notice={notice} onUpload={upload} onSample={() => void sample()}/>}
      </div>
    </main>
  </>;
}
