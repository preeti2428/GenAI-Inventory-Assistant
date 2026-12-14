import {fromApp,limitedBody} from '../../../lib/requests.mjs';
import {planInventory} from '../../../lib/inventory.mjs';
import {cleanSales} from '../../../lib/team-forecast.mjs';
import {answerTeam} from '../../../lib/team-assistant.mjs';
import {audit,changeTeam,cookie,decideDraft,demoMode,getRole,login,readTeam,submitDraft,
  teamEnabled,teamPlan,verifiedQuotes} from '../../../lib/team-server.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{'Cache-Control':'no-store',...extra}});
const blocked=()=>json({error:'This server has no team workspace configured.'},503);
const can=(role,action)=>action==='ask'||(['approve','reject','receive'].includes(action)?role==='Admin':role==='Planner'||role==='Admin');

export function GET(request){
  if(!teamEnabled())return blocked();
  const role=getRole(request);
  if(!role)return json({role:null,demo:demoMode()});
  try{
    const state=readTeam();
    const products=planInventory(state.csv).map(({sku,product})=>({sku,product}));
    const query=new URL(request.url).searchParams;
    const sku=query.get('sku')||products.find(item=>item.sku==='GR-101')?.sku||products[0].sku;
    const change=Number(query.get('change')||0),delay=Number(query.get('delay')||0);
    const plan=teamPlan(state,sku,change,delay);
    return json({role,demo:demoMode(),products,plan,orders:state.orders,
      audit:role==='Viewer'?[]:state.audit.slice(0,150),sample:state.sample,historyRows:state.history.length,input:{change,delay},version:state.version});
  }catch(error){return json({error:error.message},400);}
}

export async function POST(request){
  if(!teamEnabled())return blocked();
  if(!fromApp(request))return json({error:'Use the team workspace to perform this action.'},403);
  if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'Expected JSON.'},415);
  try{
    const {action,role:requested,password,sku,change=0,delay=0,csv,quotes,question,id,version}
      =JSON.parse(await(await limitedBody(request,950000)).text())??{};
    const secure=new URL(request.url).protocol==='https:';
    if(action==='login'){
      const token=login(requested,password);
      if(!token)return json({error:'Login failed. Check the role and password, then try again.'},401);
      changeTeam(state=>audit(state,requested,'Sign-in','Team workspace session'));
      return json({role:requested},200,{'Set-Cookie':cookie(token,secure)});
    }
    if(action==='logout')return json({role:null},200,{'Set-Cookie':cookie('',secure,0)});
    const role=getRole(request);
    if(!role)return json({error:'Sign in to the team workspace.'},401);
    if(!can(role,action))return json({error:'This action requires a different role.'},403);
    if(action==='ask'){
      if(typeof question!=='string'||!question.trim()||question.length>500)throw Error('Enter a question up to 500 characters.');
      const state=readTeam();
      const plan=teamPlan(state,sku,change,delay);
      const orders=state.orders.filter(order=>order.sku===sku).slice(0,10).map(({id,status,created})=>({id,status,created}));
      return json(await answerTeam(question,{...plan,orders},process.env.GROQ_API_KEY?.trim()));
    }
    return json(changeTeam(state=>{
      if(action==='inventory'){
        const items=planInventory(csv);
        const available=new Set(items.map(item=>item.sku));
        state.csv=csv;
        state.sample=false;
        state.quotes=verifiedQuotes(quotes,items);
        state.history=state.history.filter(row=>available.has(row.sku));
        state.version++;
        audit(state,role,'Inventory synced',items.length+' products');
        return {message:'Team inventory and supplier quotes updated.'};
      }
      if(action==='history'){
        const cleaned=cleanSales(csv,planInventory(state.csv));
        state.history=cleaned.rows;
        state.version++;
        const message=cleaned.rows.length+' clean rows saved · '+cleaned.rejected+' rejected · '+cleaned.merged+' duplicate rows merged.';
        audit(state,role,'ERP history imported',message);
        return {message};
      }
      if(action==='draft'){
        if(state.version!==version)throw Error('The team inventory changed. Review the refreshed proposal and submit again.');
        const plan=teamPlan(state,sku,change,delay);
        return {message:'Draft submitted for Admin approval.',order:submitDraft(state,plan,role,change,delay)};
      }
      if(action==='approve'||action==='reject'||action==='receive'){
        const order=decideDraft(state,id,action,role);
        return {message:order.id+' '+order.status.toLowerCase()+'.',order};
      }
      throw Error('Unknown team action.');
    }));
  }catch(error){return json({error:error.message},error instanceof RangeError?413:400);}
}
