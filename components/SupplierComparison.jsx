'use client';

import {useState} from 'react';
import {comparisonQuotes,defaultSupplierWeights,supplierMetrics} from '../lib/supplier-comparison.mjs';

const rupees=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const labels=Object.fromEntries(supplierMetrics.map(({key,label})=>[key,label]));

export default function SupplierComparison({quotes,disabled,sample}){
  const [weights,setWeights]=useState(defaultSupplierWeights);
  const [result,setResult]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const winner=result?.suppliers.find(row=>row.id===result.recommendedId);

  async function compare(event){
    event.preventDefault();
    setBusy(true);setResult(null);setError('');
    try{
      const response=await fetch('/api/supplier-comparison',{method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({suppliers:comparisonQuotes(quotes),
          weights:Object.fromEntries(supplierMetrics.map(({key})=>[key,Number(weights[key])]))})});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Supplier comparison failed.');
      setResult(data);
    }catch(error){
      setError(error.message==='Failed to fetch'?'Supplier comparison is unavailable. Please try again.':error.message);
    }finally{setBusy(false);}
  }

  return <details className="proc-config">
    <summary>Compare suppliers</summary>
    <p>Give higher weights to the factors that matter most. Price is per unit, and reliability is past on-time delivery percentage.</p>
    {sample&&<p className="proc-note">Demo quotes use fictional prices and delivery records.</p>}
    {quotes.length===0?<p role="status">No supplier quotes available. Add quotes below to compare.</p>:
      <form className="proc-inline" onSubmit={compare}>
        {supplierMetrics.map(({key,label})=><label key={key}><span>{label} weight</span>
          <input type="number" min="0" max="100" step="1" required disabled={disabled||busy}
            value={weights[key]} onChange={event=>{
              setWeights(old=>({...old,[key]:event.target.value}));setResult(null);setError('');
            }}/>
        </label>)}
        <button className="primary" disabled={disabled||busy}>{busy?'Comparing…':'Compare quotes'}</button>
      </form>}
    {error&&<p className="notice error" role="alert">{error}</p>}
    {result&&<>
      <div className="notice" role="status">
        {result.status==='fallback'&&<p>Ranked with shared data. Missing for at least one supplier: {result.omittedMetrics.map(key=>labels[key]).join(', ')}.</p>}
        {result.status==='unavailable'?<p>No comparable data for the selected weights.</p>:
          winner?<p><strong>Top match</strong> {winner.name}</p>:
            <p>{result.suppliers.length===1?'Add another supplier for a comparison.':'The top suppliers are tied at these weights.'}</p>}
      </div>
      <div className="table-scroll"><table>
        <caption className="proc-note">Weighted supplier comparison</caption>
        <thead><tr>{['Supplier','Unit price','Lead time','Reliability','Score / 100'].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{result.suppliers.map(row=><tr key={row.id}>
          <th scope="row">{row.name}</th>
          <td>{row.unitPrice===null?'Unavailable':rupees.format(row.unitPrice)}</td>
          <td>{row.leadDays===null?'Unavailable':row.leadDays+' days'}</td>
          <td>{row.reliability===null?'Unavailable':row.reliability+'%'}</td>
          <td>{row.score??'Unavailable'}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="proc-note">Use the purchase draft to check available quantity, stockout timing and total cost before confirming.</p>
    </>}
  </details>;
}
