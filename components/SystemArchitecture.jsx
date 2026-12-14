'use client';

import {useState} from 'react';
import Icon from './Icon';
import './system-architecture.css';

const nodes=[
  {id:'access',icon:'database',title:'Team access',spec:'Next.js and server-side roles',
    summary:'Sign in as Planner, Admin or Viewer. Server routes verify the signed session and enforce each role.',
    output:'Authorized requests to data, forecasts and purchase actions.',action:'Open team access'},
  {id:'forecast',icon:'trending-up',title:'ML forecaster',spec:'Histogram-based gradient boosting',
    summary:'Train per product on sales lags and calendar features. Short histories use an average forecast.',
    output:'14- and 30-day forecasts, approximate 90% bands and a demand and lead-time simulator.',action:'Open forecast and simulation'},
  {id:'data',icon:'layers',title:'Inventory and policy data',spec:'Postgres or SQLite, validated CSVs and TF-IDF',
    summary:'Store stock, sales imports, quotes, orders and audit records. Search supplier policies by relevance.',
    output:'Current synced stock, supplier quotes, policy matches and validated sales history.',action:'Open ERP data pipeline'},
  {id:'assistant',icon:'sparkles',title:'Grounded assistant',spec:'Groq GPT-OSS 120B with fallback',
    summary:'Read stock, forecasts, supplier policies, scenario quantities, quotes, weighted supplier comparisons and order status through seven read-only tools.',
    output:'Answers with a tool trace. Live Groq requests can use up to four tool rounds.',action:'Open grounded assistant'},
  {id:'outputs',icon:'package',title:'Decisions and purchase orders',spec:'INR estimates and IST timestamps',
    summary:'Generate a decision brief and submit a draft. An Admin can approve it, then record the receipt when stock arrives.',
    output:'Decision brief, purchase order, supplier email preview and audit trail.',action:'Open briefs and purchase orders'}
];

export default function SystemArchitecture({openStage}){
  const [active,setActive]=useState('access');
  const selected=nodes.find(node=>node.id===active);
  return <section className="page architecture" aria-labelledby="architecture-title">
    <div className="page-heading"><div><h1 id="architecture-title" tabIndex={-1}>System architecture</h1>
      <p>Follow stock and sales data from import to forecast, explanation and purchase approval.</p></div></div>
    <div className="architecture-map" aria-label="Interactive inventory decision flow">
      {nodes.map(node=><button type="button" key={node.id} className={'architecture-node architecture-'+node.id}
        aria-pressed={active===node.id} onClick={()=>setActive(node.id)}>
        <span className="architecture-icon"><Icon name={node.icon}/></span>
        <strong>{node.title}</strong><small>{node.spec}</small>
      </button>)}
      <span className="architecture-wire arch-start" aria-hidden="true"/>
      <span className="architecture-wire arch-upper" aria-hidden="true"/>
      <span className="architecture-wire arch-lower" aria-hidden="true"/>
      <span className="architecture-wire arch-end" aria-hidden="true"/>
    </div>
    <article className="card architecture-detail" aria-live="polite">
      <div><h2>{selected.title}</h2><p>{selected.summary}</p><p><strong>Output</strong> {selected.output}</p></div>
      <button className="primary" type="button" onClick={()=>openStage(selected.id)}>{selected.action}</button>
    </article>
  </section>;
}
