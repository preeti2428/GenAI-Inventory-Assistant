export const supplierMetrics = [
  {key:'unitPrice',label:'Unit price',min:0.01,max:100000},
  {key:'leadDays',label:'Lead time',min:1,max:365},
  {key:'reliability',label:'Reliability',min:0,max:100}
];
export const defaultSupplierWeights = {unitPrice:40,leadDays:35,reliability:25};
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = id => typeof id === 'string' && idPattern.test(id);

export class SupplierComparisonError extends Error {
  constructor(message,status=400){
    super(message);
    this.status=status;
  }
}

export function comparisonQuotes(quotes){
  return quotes.map(({name,unitPrice,leadDays,reliability},index)=>({
    id:'supplier-'+(index+1),name,unitPrice,leadDays,reliability
  }));
}

export function compareSuppliers(input){
  if(!record(input)||!Array.isArray(input.suppliers)||input.suppliers.length>4){
    throw new SupplierComparisonError('Provide up to four supplier records.');
  }
  const {suppliers,ids,weights=defaultSupplierWeights}=input;
  if(!record(weights)||Object.keys(weights).length!==supplierMetrics.length||
    supplierMetrics.some(({key})=>!Number.isInteger(weights[key])||weights[key]<0||weights[key]>100)||
    !Object.values(weights).some(weight=>weight>0)){
    throw new SupplierComparisonError('Use whole-number weights from 0 to 100, with at least one above zero.');
  }
  const seen=new Set();
  const rows=suppliers.map(supplier=>{
    if(!record(supplier)||!validId(supplier.id)||seen.has(supplier.id)){
      throw new SupplierComparisonError('Supplier IDs must be valid and unique.');
    }
    if(typeof supplier.name!=='string'||!supplier.name.trim()||supplier.name.length>80||
      /[\x00-\x1f\x7f]/.test(supplier.name)){
      throw new SupplierComparisonError('Enter a valid name for each supplier.');
    }
    seen.add(supplier.id);
    const metrics=Object.fromEntries(supplierMetrics.map(({key,label,min,max})=>{
      const value=supplier[key]??null;
      if(value!==null&&(!Number.isFinite(value)||value<min||value>max||(key==='leadDays'&&!Number.isInteger(value)))){
        throw new SupplierComparisonError(label+' is outside the allowed range.');
      }
      return [key,value];
    }));
    return {id:supplier.id,name:supplier.name.trim(),...metrics,
      missingMetrics:supplierMetrics.filter(({key})=>metrics[key]===null).map(({key})=>key)};
  });
  if(ids!==undefined){
    if(!Array.isArray(ids)||ids.length<1||ids.length>4||!ids.every(validId)||new Set(ids).size!==ids.length){
      throw new SupplierComparisonError('Choose one to four unique supplier IDs.');
    }
    if(ids.some(id=>!seen.has(id)))throw new SupplierComparisonError('A selected supplier ID was not found.',404);
  }
  const selected=ids===undefined?rows:rows.filter(row=>ids.includes(row.id));
  const active=supplierMetrics.filter(({key})=>weights[key]>0).map(({key})=>key);
  const usedMetrics=selected.length?active.filter(key=>selected.every(row=>row[key]!==null)):[];
  const omittedMetrics=active.filter(key=>!usedMetrics.includes(key));
  const totalWeight=usedMetrics.reduce((total,key)=>total+weights[key],0);
  const ranges=usedMetrics.map(key=>{
    const values=selected.map(row=>row[key]);
    return {key,min:Math.min(...values),max:Math.max(...values)};
  });
  const results=selected.map(row=>{
    const points=ranges.reduce((total,{key,min,max})=>{
      const value=row[key];
      const normalized=min===max?1:(key==='reliability'?value-min:max-value)/(max-min);
      return total+normalized*weights[key];
    },0);
    return {...row,score:totalWeight?Math.round(points/totalWeight*10000)/100:null};
  }).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
  const status=!totalWeight?'unavailable':omittedMetrics.length?'fallback':'success';
  const leaderIds=status==='unavailable'?[]:results.filter(row=>row.score===results[0].score).map(row=>row.id);
  return {status,weights,usedMetrics,omittedMetrics,suppliers:results,leaderIds,
    recommendedId:results.length>1&&leaderIds.length===1?leaderIds[0]:null};
}
