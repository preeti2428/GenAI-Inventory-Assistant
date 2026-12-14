import {parseRows} from './inventory.mjs';

const DAY=86400000;
const names=[['sku','item_code','product_code'],['date','sales_date','transaction_date'],
  ['units_sold','quantity','quantity_sold','sales'],['stockout','out_of_stock','stockout_flag']];
const asDay=date=>Date.parse(String(date)+'T00:00:00Z')/DAY;
const toDate=day=>new Date(day*DAY).toISOString().slice(0,10);
const today=()=>new Date().toISOString().slice(0,10);

export function cleanSales(text, items, reference=today()) {
  if(typeof text!=='string'||new TextEncoder().encode(text).length>550000) throw Error('Use an ERP sales CSV under 550 KB.');
  const [head,...rows]=parseRows(text);
  if(!head?.length||!rows.length) throw Error('The CSV must contain headers and data.');
  const headers=head.map(field=>field.toLowerCase().replaceAll(' ','_'));
  const ix=names.map(aliases=>headers.findIndex(value=>aliases.includes(value)));
  if(ix.slice(0,3).some(i=>i<0)) throw Error('Required columns are SKU, date and units sold.');
  const allowed=new Set(items.map(item=>item.sku));
  const repaired=new Map();
  let rejected=0,merged=0;
  for(const row of rows){
    const [sku,date,units,flag]=ix.map(index=>row[index]??'');
    const cleanSku=sku.toUpperCase();
    const day=asDay(date);
    const stockout=flag.toLowerCase();
    if(row.length!==head.length||!allowed.has(cleanSku)||!Number.isFinite(day)||toDate(day)!==date||date>=reference
      || !/^\d+$/.test(units)||+units>1000000||!['','0','1','true','false','yes','no'].includes(stockout)){
      rejected++;continue;
    }
    const key=cleanSku+'|'+date;
    const old=repaired.get(key);
    if(old) merged++;
    repaired.set(key,{sku:cleanSku,date,units:(old?.units??0)+Number(units),
      out:Boolean(old?.out||['1','true','yes'].includes(stockout))});
  }
  if(!repaired.size)throw Error('No valid rows matched the active inventory and historical dates.');
  return {rows:[...repaired.values()],rejected,merged};
}

export function demoHistory(items, reference=today()) {
  const anchor=asDay(reference);
  return items.flatMap(item=>Array.from({length:110},(_,i)=>{
    const average=item.daily;
    const w=((i*17+item.sku.length*3)%13-6)/50;
    const isWeekend=[0,6].includes(new Date((anchor-110+i)*DAY).getUTCDay());
    const out=item.sku==='GR-101'&&(i===39||i===81);
    return {sku:item.sku,date:toDate(anchor-110+i),out,units:out?0:Math.round(average*(1+w+(isWeekend?.32:0)+i/800))};
  }));
}

const mean=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:0;

function features(day,series,baseline){
  const value=gap=>series.get(day-gap)??baseline;
  const weekday=new Date(day*DAY).getUTCDay();
  return [value(1),value(7),value(14),mean(Array.from({length:7},(_,i)=>value(i+1))),
    weekday, [0,6].includes(weekday)?1:0];
}

// Fit gradient-boosted stumps using up to 16 quantile bins per input feature.
function train(samples){
  const initial=mean(samples.map(row=>row.y));
  const residual=samples.map(row=>row.y-initial);
  const trees=[];
  const columns=samples[0].x.map((_,column)=>{
    const sorted=samples.map(row=>row.x[column]).sort((a,b)=>a-b);
    const thresholds=[...new Set(Array.from({length:15},(_,i)=>sorted[Math.floor((i+1)*sorted.length/16)-1]))]
      .filter(value=>value<sorted.at(-1));
    const bins=samples.map(row=>{const bin=thresholds.findIndex(value=>row.x[column]<=value);return bin<0?thresholds.length:bin;});
    const counts=Array(thresholds.length+1).fill(0);
    for(const bin of bins)counts[bin]++;
    return {column,thresholds,bins,counts};
  });
  for(let iteration=0;iteration<24;iteration++){
    let best=null;
    const total=residual.reduce((a,b)=>a+b,0);
    for(const {column,thresholds,bins,counts} of columns){
      const sums=Array(counts.length).fill(0);
      for(let row=0;row<bins.length;row++)sums[bins[row]]+=residual[row];
      let left=0,n=0;
      for(let bin=0;bin<thresholds.length;bin++){
        left+=sums[bin];
        n+=counts[bin];
        const r=samples.length-n;
        if(n<4||r<4)continue;
        const right=total-left;
        const gain=left*left/n+right*right/r;
        if(!best||gain>best.gain)best={column,threshold:thresholds[bin],low:.18*left/n,high:.18*right/r,gain};
      }
    }
    if(!best||best.gain<1e-10)break;
    trees.push(best);
    for(let i=0;i<samples.length;i++)residual[i]-=samples[i].x[best.column]<=best.threshold?best.low:best.high;
  }
  const predict=x=>Math.max(0,initial+trees.reduce((value,tree)=>value+(x[tree.column]<=tree.threshold?tree.low:tree.high),0));
  return {predict,splits:[...new Set(trees.map(tree=>tree.column))]};
}

const drivers=['Previous day sales','Sales one week ago','Sales two weeks ago','Trailing seven-day average','Day of week','Weekend'];

export function forecastSku(item, history, reference=today()){
  const anchor=asDay(reference);
  const recent=history.filter(row=>row.sku===item.sku&&asDay(row.date)>=anchor-240).sort((a,b)=>a.date.localeCompare(b.date));
  const valid=recent.filter(row=>!row.out);
  const baseline=valid.length?mean(valid.slice(-28).map(row=>row.units)):item.daily;
  const series=new Map();
  const samples=[];
  for(const row of valid){
    const day=asDay(row.date);
    if(series.size>=14) samples.push({x:features(day,series,mean(item.sales)),y:row.units});
    series.set(day,row.units);
  }
  let model=null,margin=null;
  if(samples.length>=60){
    const training=train(samples.slice(0,-24));
    const errors=samples.slice(-24).map(row=>Math.abs(training.predict(row.x)-row.y)).sort((a,b)=>a-b);
    margin=errors[Math.min(errors.length-1,Math.ceil(.9*(errors.length+1))-1)];
    model=train(samples);
  }
  const future=[];
  for(let i=0;i<30;i++){
    const day=anchor+i;
    const units=model?model.predict(features(day,series,baseline)):baseline;
    future.push(units);
    series.set(day,units);
  }
  const horizons=[14,30].map(days=>{
    const sum=future.slice(0,days).reduce((a,b)=>a+b,0);
    // Scale a holdout absolute daily error to a conservative cumulative band.
    return {days,units:Math.round(sum),interval:margin===null?null:
      [Math.max(0,Math.floor(sum-margin*days)),Math.ceil(sum+margin*days)]};
  });
  return {horizons,future,method:model?'Histogram gradient boosting':'Recent-average fallback',
    drivers:model?.splits.length?model.splits.map(i=>drivers[i]):['Recent sales level'],
    observations:valid.length,stockoutDays:recent.length-valid.length,holdout:model?24:0};
}

export function simulate(item, forecast, change=0, delay=0){
  if(!Number.isInteger(change)||change< -90||change>300||!Number.isInteger(delay)||delay<0||delay>60)
    throw Error('Demand change must be −90% to 300%, and delay 0 to 60 days.');
  const factor=1+change/100;
  const avg=mean(forecast.future)*factor;
  const expected=days=>{
    const within=forecast.future.slice(0,days).reduce((sum,value)=>sum+value,0)*factor;
    return within+Math.max(0,days-30)*avg;
  };
  const leadDays=item.leadDays+delay;
  const leadDemand=Math.ceil(expected(leadDays));
  const reorderPoint=leadDemand+item.safetyStock;
  return {change,delay,leadDays,leadDemand,reorderPoint,quantity:Math.max(0,Math.ceil(expected(leadDays+7))+item.safetyStock-item.stock),
    cover:avg?Math.round(item.stock/avg*10)/10:null,status:item.stock===0?'Out of stock':
      item.stock<leadDemand?'Stockout risk':item.stock<=reorderPoint&&reorderPoint>0?'Reorder soon':'Healthy'};
}
