import {fromApp,limitedBody} from '../../../lib/requests.mjs';
import {answerSupplier} from '../../../lib/supplier-agent.mjs';
import {SupplierComparisonError} from '../../../lib/supplier-comparison.mjs';

export const runtime='nodejs';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function POST(request){
  if(!fromApp(request))return json({error:'Use the inventory workspace to ask the supplier agent.'},403);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??'')){
    return json({error:'Expected a JSON supplier request.'},415);
  }
  try{
    const body=await limitedBody(request,16384);
    return json(await answerSupplier(JSON.parse(await body.text()),process.env.GROQ_API_KEY?.trim()));
  }catch(error){
    if(error instanceof SupplierComparisonError)return json({error:error.message},error.status);
    if(error instanceof SyntaxError)return json({error:'Enter valid JSON.'},400);
    if(error instanceof RangeError)return json({error:'The supplier request is too large.'},413);
    return json({error:'Supplier agent is temporarily unavailable.'},500);
  }
}
