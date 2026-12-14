'use client';

import {useEffect, useState} from 'react';
import SupplierComparison from './SupplierComparison';
import {confirmPurchase,dateFor,normalizeBranch,normalizeQuotes,parseSalesHistory,recordSale,
  scenarioValue,scenarios,settlePurchase,supplyQuote,transferStock} from '../lib/replenishment.mjs';

const number = new Intl.NumberFormat('en-IN',{maximumFractionDigits:1});
const currency = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const fmt = value => number.format(value);
const money = paise => currency.format(paise/100);
const when = value => new Date(value).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
const keyFor = sku => 'sku:' + sku;

function Fields({fields, values, disabled, onChange}) {
  return <div className="proc-fields">{fields.map(([key,label,type,min,max,step,optional]) =>
    <label key={key}><span>{label}</span><input name={key} type={type} required={!optional} disabled={disabled}
      min={min} max={max} step={step} maxLength={type==='text'?80:undefined}
      {...(onChange ? {value:values[key]??'',onChange:event=>onChange(key,event.target.value)}
        : {defaultValue:values[key]})}/></label>)}</div>;
}

function Quantity({label,action,max,initial,disabled,onSubmit}) {
  return <form className="proc-inline" onSubmit={event=>{
    event.preventDefault();
    onSubmit(new FormData(event.currentTarget).get('quantity'));
  }}>
    <label><span>{label}</span><input name="quantity" type="number" min="1" max={max} required
      defaultValue={initial || undefined} disabled={disabled||!max}/></label>
    <button className="subtle" disabled={disabled||!max}>{action}</button>
  </form>;
}

function Bill({product,purchase}) {
  const {quote,qty,bill}=purchase;
  const rows = [['Item',product],['Supplier',quote.name],['Quantity × unit price',fmt(qty)+' × '+money(bill.unit)],
    ['Items subtotal',money(bill.subtotal)],['Estimated GST ('+quote.taxRate+'%)',money(bill.tax)],
    ['Delivery charge',money(bill.shipping)],['Estimated total',money(bill.total)]];
  return <dl className="proc-bill">{rows.map(([title,value])=>
    <div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>;
}

const quoteFields = [
  ['name','Supplier name','text'],['leadDays','Delivery days','number',1,365,1],
  ['available','Available units','number',0,1000000,1],['unitPrice','Unit price (INR)','number',.01,100000,.01],
  ['shipping','Delivery charge (INR)','number',0,100000,.01],['taxRate','GST rate (%)','number',0,100,.01],
  ['reliability','On-time deliveries % (optional)','number',0,100,.01,true]
];
const branchFields = [['name','Branch name','text'],['stock','Branch stock','number',0,1000000,1],
  ['reserve','Units to keep at branch','number',0,1000000,1]];

function Suppliers({current,disabled,save}) {
  const [list,setList]=useState(current);
  return <form onSubmit={event=>{event.preventDefault();save(list);}}>
    {list.map((values,index)=><fieldset key={index} className="proc-quote">
      <legend>Supplier {index+1}</legend>
      <Fields fields={quoteFields} values={values} disabled={disabled} onChange={(field,value)=>
        setList(old=>old.map((item,i)=>i===index?{...item,[field]:value}:item))}/>
      <button type="button" className="text-button" disabled={disabled}
        onClick={()=>setList(old=>old.filter((_,i)=>i!==index))}>Remove quote</button>
    </fieldset>)}
    <div className="proc-actions"><button type="button" className="subtle" disabled={disabled||list.length>=4}
      onClick={()=>setList(old=>[...old,supplyQuote()])}>Add supplier quote</button>
      <button className="primary" disabled={disabled}>Save quotes</button></div>
  </form>;
}

function Scenario({saved,disabled,save}) {
  const [preset,setPreset]=useState(saved.preset);
  return <form className="proc-inline" onSubmit={event=>{
    event.preventDefault();
    save(preset,new FormData(event.currentTarget).get('uplift'));
  }}>
    <label><span>Demand scenario</span><select value={preset} disabled={disabled}
      onChange={event=>setPreset(event.target.value)}>
      {scenarios.map(([id,label,uplift])=><option key={id} value={id}>
        {label}{uplift?' ('+(uplift>0?'+':'')+uplift+'%)':''}
      </option>)}
    </select></label>
    {preset==='custom' && <label><span>Change (%)</span><input name="uplift" type="number"
      min="-90" max="300" defaultValue={saved.uplift} required disabled={disabled}/></label>}
    <button className="subtle" disabled={disabled}>Apply scenario</button>
  </form>;
}

export default function ReplenishmentWorkspace({base,items,portfolio,ledger,defaultSku,update,loading,storageError,desktopAlerts,toggleDesktopAlerts}) {
  const [selected,setSelected]=useState(defaultSku||'');
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState(null);
  const [printOrder,setPrintOrder]=useState(null);
  const active=portfolio.find(plan=>plan.item.sku===selected)??portfolio[0];
  const urgent=portfolio.filter(plan=>plan.risk!=='Healthy'||plan.draft||plan.openOrder);
  const disabled=busy||loading||Boolean(storageError);
  const sku=active?.item.sku;

  useEffect(()=>{
    if(!printOrder)return;
    const clear=()=>setPrintOrder(null);
    window.addEventListener('afterprint',clear);
    window.print();
    return ()=>window.removeEventListener('afterprint',clear);
  },[printOrder]);

  async function run(change,message) {
    if(disabled)return;
    setBusy(true);
    try {
      await update(change);
      setNotice({message});
    } catch(error) {
      setNotice({message:error.message,error:true});
    } finally { setBusy(false); }
  }

  async function uploadHistory(file) {
    if(!file)return;
    try {
      if(!file.name.toLowerCase().endsWith('.csv')||file.size>1_000_000)throw new Error('Choose a history CSV under 1 MB.');
      const history=parseSalesHistory(await file.text(),items,dateFor());
      await run(next=>{next.history=history;},'Sales history imported and forecast recalculated.');
    } catch(error) {setNotice({message:error.message,error:true});}
  }

  return <section className="page procurement" aria-labelledby="planning-title">
    <div className="page-heading"><div><h1 id="planning-title" tabIndex={-1}>Replenishment</h1>
      <p>Review stock warnings, compare quotes, and confirm purchase orders.</p></div>
      <button type="button" className="subtle" aria-pressed={desktopAlerts} onClick={async()=>{
        const message=await toggleDesktopAlerts();setNotice({message});
      }}>{desktopAlerts?'Turn off desktop alerts':'Enable desktop alerts'}</button></div>
    {storageError && <p className="notice error" role="alert">{storageError}</p>}
    {loading && <p className="notice" role="status">Loading saved orders and stock movements…</p>}
    <p className="proc-note">{base.sample
      ? 'Sample suppliers, prices and branch balances are for practice. Purchase orders are recorded in this browser.'
      : 'Purchase orders and stock movements are saved in this browser. Share confirmed orders through your supplier’s usual channel.'}</p>
    {notice && <p className={'notice'+(notice.error?' error':'')} role={notice.error?'alert':'status'}>{notice.message}</p>}
    {!active ? <p className="notice">Load an inventory CSV to generate purchase drafts.</p> : <>
      <div className="proc-summary">
        <div><span>Early warnings</span><strong>{portfolio.filter(plan=>plan.risk!=='Healthy').length}</strong></div>
        <div><span>Draft orders</span><strong>{portfolio.filter(plan=>plan.draft).length}</strong></div>
        <div><span>Open purchase orders</span><strong>{ledger.orders.filter(order=>order.status==='Confirmed').length}</strong></div>
      </div>
      <div className="proc-grid">
        <article className="card proc-card"><h2>Stock warnings and drafts</h2>
          {urgent.length ? <ul className="proc-queue">{urgent.map(plan=><li key={plan.item.sku}>
            <button type="button" className="proc-select" aria-pressed={sku===plan.item.sku} onClick={()=>setSelected(plan.item.sku)}>
              <strong>{plan.item.product}</strong><span>{plan.risk}</span>
              <small>{plan.openOrder?plan.openOrder.id+' confirmed':plan.draft
                ?fmt(plan.draft.qty)+' units · '+money(plan.draft.bill.total):'Supplier quote needed'}</small>
            </button></li>)}</ul> : <p>No products need replenishment under this scenario.</p>}
          <label className="proc-picker"><span>Choose any product</span><select aria-label="Choose any product" value={sku}
            onChange={event=>setSelected(event.target.value)}>
            {portfolio.map(plan=><option key={plan.item.sku} value={plan.item.sku}>{plan.item.product} ({plan.item.sku})</option>)}
          </select></label>
        </article>
        <div className="proc-stack">
          <article className="card proc-card">
            <h2>{active.item.product}</h2><p>{sku} · {fmt(active.item.stock)} on hand · {active.risk}</p>
            <h3>Demand planning</h3>
            <Scenario key={JSON.stringify(ledger.scenario)} saved={ledger.scenario} disabled={disabled}
              save={(preset,value)=>run(next=>{next.scenario=scenarioValue(preset,value);},'Demand scenario applied to purchase drafts.')}/>
            <dl className="proc-stats">
              <div><dt>Baseline demand/day</dt><dd>{fmt(active.demand.average)}</dd></div>
              <div><dt>Next 7 days</dt><dd>{fmt(active.demand.forecast7)} units</dd></div>
              <div><dt>Stock cover</dt><dd>{active.cover===null?'Unavailable':fmt(active.cover)+' days'}</dd></div>
              <div><dt>Excluded stockout days</dt><dd>{active.demand.excluded}</dd></div>
              <div><dt>Estimated missed sales</dt><dd>{fmt(active.demand.estimatedLost)} units</dd></div>
            </dl>
            <p className="proc-note">{active.demand.observed?'Based on '+active.demand.observed+' in-stock days in the latest 56-day window.'
              :'Based on seven sales values in the inventory CSV.'} Adjusted demand is a planning estimate.</p>
            <details className="proc-config"><summary>Import dated sales history</summary>
              <p>Use <code>sku,date,units_sold,stockout</code>. Enter dates as <code>YYYY-MM-DD</code> and mark stockouts with <code>1</code>.</p>
              <label><span>Sales history CSV</span><input type="file" accept=".csv,text/csv" disabled={disabled}
                onChange={event=>{const file=event.target.files[0];event.target.value='';void uploadHistory(file);}}/></label>
            </details>
          </article>
          <article className="card proc-card">
            <h2>Purchase-order draft</h2>
            {active.openOrder ? <p>{active.openOrder.id} is confirmed for {fmt(active.openOrder.qty)} units. Mark it received below when it arrives.</p>
              : active.draft ? <>
                <p>{active.draft.quote.leadDays} day supplier lead time · {active.draft.timely?'Expected to cover the lead time':'May arrive after stock runs out'}</p>
                {active.draft.qty<active.draft.need && <p className="notice error">Supplier can cover {active.draft.qty} of {active.draft.need} units needed.</p>}
                <Bill product={active.item.product} purchase={active.draft}/>
                <button type="button" className="primary" disabled={disabled}
                  onClick={()=>run(next=>confirmPurchase(base,next,sku,active.draft,new Date()),
                    'Purchase order confirmed in this app. Open it below to print or save the estimate.')}>Confirm purchase order</button>
                <p className="proc-note">Confirmation creates a purchase order here. The estimate is available to share with the supplier.</p>
              </> : <p>{active.risk==='Healthy'?'Stock does not require a purchase order under this scenario.'
                :'No supplier quote can fulfil this item. Add or update a quote below.'}</p>}
            <SupplierComparison key={sku+JSON.stringify(active.quotes)} quotes={active.quotes}
              stockCoverDays={active.cover} disabled={disabled} sample={base.sample&&!ledger.quotes[keyFor(sku)]}/>
            {active.offers.length>0 && <details className="proc-config"><summary>Purchase quote details</summary>
              <div className="table-scroll"><table><thead><tr>{['Supplier','Lead time','Units','Timing','Estimate'].map(a=><th key={a}>{a}</th>)}</tr></thead>
                <tbody>{active.offers.map(offer=><tr key={offer.quote.name}><td>{offer.quote.name}</td>
                  <td>{offer.quote.leadDays} days</td><td>{offer.qty}</td><td>{offer.timely?'In time':'Late risk'}</td><td>{money(offer.bill.total)}</td></tr>)}</tbody>
              </table></div>
              <p>Ranking favours complete orders that arrive in time. If all offers are late, earlier delivery takes priority.</p>
            </details>}
            <details className="proc-config"><summary>Edit supplier quotes</summary>
              <Suppliers key={sku+JSON.stringify(active.quotes)} current={active.quotes} disabled={disabled}
                save={quotes=>run(next=>{next.quotes[keyFor(sku)]=normalizeQuotes(quotes);},'Supplier quotes saved.')}/>
            </details>
          </article>
          <article className="card proc-card"><h2>Stock movements</h2>
            <Quantity key={sku+':sale'} action="Record sale" label="Units sold" max={active.item.stock} disabled={disabled}
              onSubmit={value=>run(next=>recordSale(base,next,sku,value,new Date()),'Sale recorded and stock updated.')}/>
            <h3>Branch transfer</h3>
            <p>{active.branch.name?active.branch.name+' has '+fmt(active.branch.stock)+' units and keeps '+fmt(active.branch.reserve)+' in reserve.'
              :'Add another branch to see available transfer stock.'}</p>
            {active.transferable>0 && <p>Suggested transfer {fmt(active.transferable)} units.</p>}
            <Quantity key={sku+':'+active.transferable} action="Transfer stock" label="Units to transfer"
              max={Math.min(1000000-active.item.stock,active.branch.stock-active.branch.reserve)} initial={active.transferable} disabled={disabled}
              onSubmit={value=>run(next=>transferStock(base,next,sku,value,new Date()),'Branch transfer recorded and stock updated.')}/>
            <details className="proc-config"><summary>Edit branch stock</summary>
              <form key={sku+JSON.stringify(active.branch)} onSubmit={event=>{
                event.preventDefault();
                const value=Object.fromEntries(new FormData(event.currentTarget));
                void run(next=>{next.branches[keyFor(sku)]=normalizeBranch(value);},'Branch stock saved.');
              }}>
                <Fields fields={branchFields} values={active.branch} disabled={disabled}/>
                <button className="primary" disabled={disabled}>Save branch stock</button>
              </form>
            </details>
          </article>
        </div>
      </div>
      <article className="card proc-card proc-history"><h2>Purchase orders</h2>
        {ledger.orders.length?ledger.orders.map(order=><details key={order.id} className="proc-order">
          <summary>{order.id} · {order.product} · {order.status} · {money(order.bill.total)}</summary>
          <p>{when(order.created)} · {order.quote.leadDays} day quoted lead time</p>
          <Bill product={order.product} purchase={order}/>
          <div className="proc-actions">
            <button type="button" className="subtle" onClick={()=>setPrintOrder({...order})}>Print / save PDF</button>
            {order.status==='Confirmed' && <>
              <button className="primary" type="button" disabled={disabled} onClick={()=>run(
                next=>settlePurchase(base,next,order.id,'receive',new Date()),'Purchase received and stock updated.')}>Mark received</button>
              <button className="subtle" type="button" disabled={disabled} onClick={()=>run(
                next=>settlePurchase(base,next,order.id,'cancel',new Date()),'Purchase order cancelled.')}>Cancel order</button>
            </>}
          </div>
        </details>):<p>Confirmed orders appear here.</p>}
      </article>
      <article className="card proc-card proc-history"><h2>Inventory activity</h2>
        {ledger.movements.length?<div className="table-scroll"><table>
          <thead><tr>{['When','Product','Activity','Units','Stock after'].map(a=><th key={a}>{a}</th>)}</tr></thead>
          <tbody>{ledger.movements.map(row=><tr key={row.id}><td>{when(row.date)}</td><td>{row.product}</td>
            <td>{row.type}{row.detail?' · '+row.detail:''}</td><td>{row.quantity}</td><td>{row.stock}</td></tr>)}</tbody>
        </table></div>:<p>Sales, receipts and branch transfers appear here.</p>}
      </article>
    </>}
    {printOrder && <div className="purchase-print">
      <h1>Purchase order and cost estimate</h1>
      <p>{printOrder.id} · {when(printOrder.created)} · {printOrder.status}</p>
      <p>Product code {printOrder.sku} · {printOrder.quote.leadDays} day quoted lead time</p>
      <Bill product={printOrder.product} purchase={printOrder}/>
      <p>Amounts are estimated from the selected supplier quote.</p>
    </div>}
  </section>;
}
