'use client';

import {useEffect,useState} from 'react';
import {briefText,moneyINR as money,orderText,timeIST} from '../lib/team-format.mjs';
import './team-workspace.css';
const roleNames=['Planner','Admin','Viewer'];
const stageSections={access:'team-title',forecast:'team-forecast',data:'team-data',assistant:'team-assistant',outputs:'team-outputs'};
function downloadText(name,text){
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const demoPasswords={Planner:'planner-demo',Admin:'admin-demo',Viewer:'viewer-demo'};

async function respond(url,options){
  const response=await fetch(url,{cache:'no-store',...options});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'Request failed.');
  return data;
}

function OrderEmail({order}){
  const message='To: '+order.supplier+'\nSubject: '+order.id+' — '+order.product+'\n\nHello '+order.supplier+',\n\n'+
    'Please confirm availability and delivery for '+order.offer.qty+' units of '+order.product+' ('+order.sku+').\n'+
    'Unit price: '+money(order.offer.bill.unit)+'\nSubtotal: '+money(order.offer.bill.subtotal)+
    '\nEstimated GST: '+money(order.offer.bill.tax)+'\nDelivery: '+money(order.offer.bill.shipping)+
    '\nEstimated total: '+money(order.offer.bill.total)+'\nCreated: '+timeIST(order.created)+'\n\nPlease reply to confirm the final total and delivery date.\n';
  return <><pre>{message}</pre><button className="subtle" type="button" onClick={async event=>{
    const button=event.currentTarget;
    try{await navigator.clipboard.writeText(message);button.textContent='Copied';}
    catch{button.textContent='Select the email text above to copy';}
  }}>Copy email preview</button></>;
}

export default function TeamWorkspace({inventoryCsv,inventoryQuotes,focusStage}){
  const [state,setState]=useState(null);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [roleChoice,setRoleChoice]=useState('Planner');
  const [password,setPassword]=useState(null);
  const [remember,setRemember]=useState(false);
  const [sku,setSku]=useState('');
  const [demand,setDemand]=useState(0);
  const [delay,setDelay]=useState(0);
  const [busy,setBusy]=useState(false);
  const [question,setQuestion]=useState('');
  const [reply,setReply]=useState(null);
  const [showBrief,setShowBrief]=useState(false);
  const [revision,setRevision]=useState(0);

  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      const params=new URLSearchParams({sku,change:String(demand),delay:String(delay)});
      respond('/api/team?'+params,{signal:controller.signal})
        .then(data=>{setState(data);if(data.role&&data.plan.stock.sku!==sku)setSku(data.plan.stock.sku);})
        .catch(error=>{if(!controller.signal.aborted)setError(error.message);});
    },120);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[sku,demand,delay,revision]);

  async function perform(payload){
    if(busy)return;
    setBusy(true);setNotice('');setError('');
    try{
      const result=await respond('/api/team',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload)});
      if(payload.action==='ask')setReply(result);
      else{
        if(payload.action==='logout'){setState(null);setReply(null);}
        if(payload.action==='login'||payload.action==='resume'){setPassword(null);setRemember(false);setSku('');}
        if(payload.action==='publicDemo')setReply(null);
        if(payload.action==='inventory')setSku('');
        setRevision(old=>old+1);
      }
      if(result.message)setNotice(result.message);
    }catch(error){
      setError(error.message);
      if(payload.action==='resume')setRevision(old=>old+1);
    }
    finally{setBusy(false);}
  }

  const role=state?.role;
  const savedRole=state?.remembered?.includes(roleChoice);
  const loginPassword=password??(state?.demo?demoPasswords[roleChoice]:'');
  const plan=state?.plan;
  useEffect(()=>{
    if(!role||!plan||!focusStage)return;
    document.getElementById(stageSections[focusStage])?.scrollIntoView({block:'start'});
  },[role,Boolean(plan),focusStage]);
  const canPlan=role==='Planner'||role==='Admin';
  const synchronized=plan?.stock.sku===sku&&state?.input?.change===demand&&state?.input.delay===delay;
  const selection={sku,change:demand,delay};
  const best=plan?.offers[0];
  const matchesOrder=state?.orders?.find(order=>order.sku===sku&&['Pending approval','Approved'].includes(order.status));
  const conflicts=Boolean(matchesOrder);
  return <section className="page team" aria-labelledby="team-title">
    <header className="team-hero"><div><h1 id="team-title" tabIndex={-1}>Planning team workspace</h1>
      <p>Forecast demand, simulate disruptions and review purchases before approval.</p></div>
      {role&&<div className="team-actions"><span className="team-role">{state.publicDemo?'Public demo · '+role:role}</span>
        {state.publicDemo&&<label>Demo role <select value={role} disabled={busy}
          onChange={event=>perform({action:'publicDemo',role:event.target.value})}>
          {roleNames.map(name=><option key={name}>{name}</option>)}</select></label>}
        <button className="subtle" onClick={()=>perform({action:'logout'})} disabled={busy}>Sign out</button></div>}</header>
    {error&&<p className="notice error" role="alert">{error}</p>}
    {notice&&<p className="notice" role="status">{notice}</p>}
    {!state&&!error&&<p className="notice" role="status">Loading team workspace…</p>}
    {state&&!role&&<article className="card team-card team-login">
      {state.publicDemoAvailable&&<>
        <h2>Try the public demo</h2>
        <p>Choose a role to explore a shared workspace with sample inventory and purchase orders.</p>
        <div className="team-actions">
          {roleNames.map(name=><button key={name} type="button" className="primary" disabled={busy}
            onClick={()=>perform({action:'publicDemo',role:name})}>Enter as {name}</button>)}
        </div>
      </>}
      <details className="team-private-login" open={state.publicDemoAvailable?undefined:true}>
      <summary>Sign in to your team workspace</summary>
      <p>Planners prepare drafts, Admins decide, and Viewers can inspect forecasts and orders.</p>
      <form className="team-form" onSubmit={event=>{
        event.preventDefault();
        void perform(savedRole?{action:'resume',role:roleChoice}:
          {action:'login',role:roleChoice,password:loginPassword,remember});
      }}>
        <label>Role<select value={roleChoice} disabled={busy} onChange={event=>{
          setRoleChoice(event.target.value);setPassword(null);setRemember(false);setError('');
        }}>
          {roleNames.map(name=><option key={name}>{name}</option>)}</select></label>
        {!savedRole&&<label>Password<input type="password" required value={loginPassword} onChange={event=>setPassword(event.target.value)} autoComplete="current-password"/></label>}
        <button className="primary" disabled={busy}>{savedRole?'Sign in as '+roleChoice:'Sign in'}</button>
        {!savedRole&&state.canRemember&&<label className="team-remember">
          <input type="checkbox" checked={remember} onChange={event=>setRemember(event.target.checked)}/>
          Remember this role on this browser for 7 days
        </label>}
      </form>
      {state.remembered?.length>0&&<button type="button" className="subtle" disabled={busy}
        onClick={()=>perform({action:'forget'})}>Forget saved roles on this browser</button>}
      </details>
    </article>}
    {role&&plan&&<>
      <div className="team-pipeline">
        {[
          ['ERP data',state.products.length+' products · '+state.historyRows+' historical sales rows'],
          ['Forecasting',plan.forecast.method],
          ['Grounded assistant','Live stock, forecast drivers and supplier policies'],
          ['Purchase approvals',state.orders.filter(order=>order.status==='Pending approval').length+' awaiting Admin review']
        ].map(([title,text])=><article className="team-tile" key={title}><h2>{title}</h2><p>{text}</p></article>)}
      </div>
      <article className="card team-card" id="team-forecast">
        <div className="team-bar"><div><h2>Baseline demand forecast</h2>
          <p>{plan.stock.product} · {plan.stock.stock} on hand · {plan.forecast.observations} in-stock observations</p></div>
          <label>Product<select value={sku} onChange={event=>{setSku(event.target.value);setReply(null);}}>
            {state.products.map(item=><option key={item.sku} value={item.sku}>{item.product} ({item.sku})</option>)}</select></label>
        </div>
        <div className="team-figures">{plan.forecast.horizons.map(row=><div key={row.days}>
          <span>{row.days}-day forecast</span><strong>{row.units} units</strong>
          <small>{row.interval?'Approx. 90% prediction band: '+row.interval.join('–')+' units':'Band unavailable with this history'}</small>
        </div>)}</div>
        <p>Forecast drivers: {plan.forecast.drivers.join(', ')}. {plan.forecast.stockoutDays} stockout days excluded.</p>
        {plan.forecast.holdout>0&&<p className="team-muted">The approximate band comes from {plan.forecast.holdout} held-out days of forecast errors.</p>}
      </article>
      <div className="team-grid">
        <article className="card team-card">
          <h2>What-if simulation</h2>
          <div className="team-form">
            <label>Demand change (%)<input type="number" min="-90" max="300" value={demand}
              onChange={event=>setDemand(Math.max(-90,Math.min(300,Math.trunc(Number(event.target.value)||0))))}/></label>
            <label>Supplier delay (days)<input type="number" min="0" max="60" value={delay}
              onChange={event=>setDelay(Math.max(0,Math.min(60,Math.trunc(Number(event.target.value)||0))))}/></label>
          </div>
          <dl className="team-dl">
            <div><dt>Stock warning</dt><dd>{plan.scenario.status}</dd></div>
            <div><dt>Effective lead time</dt><dd>{plan.scenario.leadDays} days</dd></div>
            <div><dt>Reorder point</dt><dd>{plan.scenario.reorderPoint} units</dd></div>
            <div><dt>Suggested order</dt><dd>{plan.scenario.quantity} units</dd></div>
          </dl>
        </article>
        <article className="card team-card" id="team-data">
          <h2>ERP sales pipeline</h2>
          <p>{state.sample?'Using labelled sample stock and simulated sales history.':'Using the synced team inventory.'}</p>
          {canPlan&&!state.publicDemo&&<>
            <button className="subtle" disabled={busy||!inventoryCsv}
              onClick={()=>perform({action:'inventory',csv:inventoryCsv,quotes:inventoryQuotes})}>Sync current inventory and quotes</button>
            <label className="team-upload">ERP sales CSV<input type="file" accept=".csv,text/csv" disabled={busy}
              onChange={async event=>{
                const input=event.currentTarget;
                const file=input.files[0];
                input.value='';
                if(!file)return;
                if(file.size>550000){setError('Use an ERP CSV under 550 KB.');return;}
                try{await perform({action:'history',csv:await file.text()});}catch{setError('Could not read the file.');}
              }}/></label>
          </>}
          {state.publicDemo?<p className="team-muted">CSV import is available in the private team workspace.</p>:
            <p className="team-muted">Use SKU, date and units sold, with an optional stockout flag. The importer validates rows, merges duplicate product days and reports rejected records.</p>}
        </article>
      </div>
      <article className="card team-card" id="team-assistant">
        <h2>Grounded assistant</h2>
        <form className="team-form" onSubmit={event=>{event.preventDefault();void perform({action:'ask',...selection,question});}}>
          <label className="team-question">Inventory or policy question
            <input required maxLength={500} value={question} onChange={event=>setQuestion(event.target.value)}
              placeholder="Why is this SKU at risk, and who can approve a purchase?"/></label>
          <button className="primary" disabled={busy||!synchronized}>Ask</button>
        </form>
        {reply&&<div className="team-reply"><strong>{reply.mode}</strong><p>{reply.answer}</p>
          <h3>Tool execution</h3><ul>{reply.trace.map((call,i)=><li key={i}><code>{call.name}</code> · {call.detail}</li>)}</ul>
          {reply.sources.length>0&&<p className="team-muted">Policy sources: {reply.sources.map(doc=>doc.title).join(', ')}</p>}
        </div>}
      </article>
      <article className="card team-card" id="team-outputs">
        <h2>Decision brief and purchase approvals</h2>
        <div className="team-actions"><button className="subtle" disabled={!synchronized} onClick={()=>setShowBrief(old=>!old)}>
          {showBrief?'Hide decision brief':'Preview decision brief'}</button>
          <button className="subtle" disabled={!synchronized} onClick={()=>downloadText(sku+'-decision-brief.txt',briefText(plan,matchesOrder))}>Download decision brief</button></div>
        {showBrief&&synchronized&&<pre className="team-report">{briefText(plan,matchesOrder)}</pre>}
        {best&&plan.scenario.status!=='Healthy'?<p>Draft estimate for {plan.stock.product}: {best.qty} units from {best.quote.name}, {money(best.bill.total)} including estimated GST and delivery.</p>
          :<p>Current scenario does not have an eligible draft. A flagged product and supplier quote are needed.</p>}
        {canPlan&&<button className="primary" disabled={!best||plan.scenario.status==='Healthy'||busy||!synchronized||conflicts}
          onClick={()=>perform({action:'draft',...selection,version:state.version})}>Submit purchase draft</button>}
        {conflicts&&<p>An open order already exists for this product.</p>}
        {state.orders.length===0&&<p>Submitted drafts appear here.</p>}
        {state.orders.map(order=><details className="team-order" key={order.id}>
          <summary>{order.id} · {order.product} · {order.status}</summary>
          <p>{order.offer.qty} units · {order.supplier} · {money(order.offer.bill.total)} · {timeIST(order.created)}</p>
          {['Approved','Received'].includes(order.status)&&<button className="subtle" onClick={()=>downloadText(order.id+'.txt',orderText(order))}>Download purchase order</button>}
          <h3>Supplier email preview</h3><OrderEmail key={order.status} order={order}/>
          {role==='Admin'&&order.status==='Pending approval'&&<div className="team-actions">
            <button className="primary" disabled={busy} onClick={()=>perform({action:'approve',id:order.id})}>Approve order</button>
            <button className="subtle" disabled={busy} onClick={()=>perform({action:'reject',id:order.id})}>Reject draft</button></div>}
          {role==='Admin'&&order.status==='Approved'&&<button className="subtle" disabled={busy}
            onClick={()=>perform({action:'receive',id:order.id})}>Mark team stock received</button>}
        </details>)}
        <p className="team-muted">Approval records an order decision. The email preview is available to send through your own supplier channel.</p>
      </article>
      {role!=='Viewer'&&<article className="card team-card"><h2>Audit trail</h2>
        <div className="table-scroll"><table><thead><tr>{['Time','Role','Action','Details'].map(text=><th key={text}>{text}</th>)}</tr></thead>
          <tbody>{state.audit.map(entry=><tr key={entry.id}><td>{timeIST(entry.date)}</td><td>{entry.role}</td>
            <td>{entry.action}</td><td>{entry.detail}</td></tr>)}</tbody></table></div>
      </article>}
    </>}
  </section>;
}
