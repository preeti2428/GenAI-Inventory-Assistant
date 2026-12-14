import {fromApp,limitedBody} from '../../../lib/requests.mjs';
import {compareSuppliers,SupplierComparisonError} from '../../../lib/supplier-comparison.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function POST(request){
  if(!fromApp(request))return json({error:'Use the inventory workspace to compare suppliers.'},403);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??'')){
    return json({error:'Expected a JSON comparison request.'},415);
  }
  try{
    const body=await limitedBody(request,16384);
    return json(compareSuppliers(JSON.parse(await body.text())));
  }catch(error){
    if(error instanceof SupplierComparisonError)return json({error:error.message},error.status);
    if(error instanceof SyntaxError)return json({error:'Enter valid JSON.'},400);
    if(error instanceof RangeError)return json({error:'The comparison request is too large.'},413);
    return json({error:'Supplier comparison is temporarily unavailable.'},500);
  }
}
