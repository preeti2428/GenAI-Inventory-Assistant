import {fromApp,limitedBody} from '../../../lib/requests.mjs';
import {planInventory} from '../../../lib/inventory.mjs';
import {cleanSales} from '../../../lib/team-forecast.mjs';
import {answerTeam} from '../../../lib/team-assistant.mjs';
import {TeamStorageError} from '../../../lib/team-postgres.mjs';
import {audit,changeTeam,cookie,decideDraft,demoMode,forgetRoles,getTeamSession,login,publicDemoEnabled,readTeam,
  rememberedRoles,rememberRole,resumeRole,startPublicDemo,submitDraft,
  teamEnabled,teamPlan,verifiedQuotes} from '../../../lib/team-server.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{'Cache-Control':'no-store',...extra}});
const secureRequest=request=>process.env.VERCEL==='1'||new URL(request.url).protocol==='https:';
function withCookies(response,values){
  for(const value of values)response.headers.append('Set-Cookie',value);
  return response;
}
const blocked=()=>json({error:'Planning Team is unavailable on this server. Use the localhost demo or contact the site administrator.'},503);
function failed(error){
  if(error instanceof TeamStorageError){
    console.error('Planning Team storage:',error.cause?.code??'unknown');
    return json({error:error.message},503);
  }
  return json({error:error.message},error instanceof RangeError?413:400);
}
const can=(role,action)=>action==='ask'||(['approve','reject','receive'].includes(action)?role==='Admin':role==='Planner'||role==='Admin');

export async function GET(request){
  if(!teamEnabled())return blocked();
  const session=getTeamSession(request);
  if(!session){
    const secure=secureRequest(request);
    const demo=demoMode();
    return json({role:null,demo,publicDemoAvailable:publicDemoEnabled(),canRemember:secure&&!demo,
      remembered:rememberedRoles(request,secure)});
  }
  const {role,publicDemo}=session;
  try{
    const state=await readTeam(publicDemo);
    const products=planInventory(state.csv).map(({sku,product})=>({sku,product}));
    const query=new URL(request.url).searchParams;
    const sku=query.get('sku')||products.find(item=>item.sku==='GR-101')?.sku||products[0].sku;
    const change=Number(query.get('change')||0),delay=Number(query.get('delay')||0);
    const plan=teamPlan(state,sku,change,delay);
    return json({role,demo:demoMode(),publicDemo,products,plan,orders:state.orders,
      audit:role==='Viewer'?[]:state.audit.slice(0,150),sample:state.sample,historyRows:state.history.length,input:{change,delay},version:state.version});
  }catch(error){return failed(error);}
}

export async function POST(request){
  if(!teamEnabled())return blocked();
  if(!fromApp(request))return json({error:'Use the team workspace to perform this action.'},403);
  if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'Expected JSON.'},415);
  try{
    const {action,role:requested,password,remember,sku,change=0,delay=0,csv,quotes,question,id,version}
      =JSON.parse(await(await limitedBody(request,950000)).text())??{};
    const secure=secureRequest(request);
    if(action==='publicDemo'){
      const token=startPublicDemo(requested);
      if(!token)return json({error:'Choose an available demo role.'},403);
      return withCookies(json({role:requested}),[cookie(token,secure)]);
    }
    if(action==='login'||action==='resume'){
      const saved=action==='resume';
      const token=saved?resumeRole(request,requested,secure):login(requested,password);
      if(!token)return json({error:saved?'Saved sign-in expired. Enter the role password again.':
        'Login failed. Check the role and password, then try again.'},401);
      await changeTeam(state=>audit(state,requested,'Sign-in',saved?'Saved browser role':'Team workspace session'));
      const cookies=[cookie(token,secure)];
      if(!saved&&remember===true&&secure&&!demoMode())cookies.push(rememberRole(requested,secure));
      return withCookies(json({role:requested}),cookies);
    }
    if(action==='logout')return json({role:null},200,{'Set-Cookie':cookie('',secure,0)});
    if(action==='forget')return withCookies(json({message:'Saved roles cleared from this browser.'}),forgetRoles(secure));
    const session=getTeamSession(request);
    if(!session)return json({error:'Sign in to the team workspace.'},401);
    const {role,publicDemo}=session;
    if(!can(role,action))return json({error:'This action requires a different role.'},403);
    if(publicDemo&&(action==='inventory'||action==='history')){
      return json({error:'The public demo uses sample data.'},403);
    }
    if(action==='ask'){
      if(typeof question!=='string'||!question.trim()||question.length>500)throw Error('Enter a question up to 500 characters.');
      const state=await readTeam(publicDemo);
      const plan=teamPlan(state,sku,change,delay);
      const orders=state.orders.filter(order=>order.sku===sku).slice(0,10).map(({id,status,created})=>({id,status,created}));
      return json(await answerTeam(question,{...plan,orders},publicDemo?undefined:process.env.GROQ_API_KEY?.trim()));
    }
    return json(await changeTeam(state=>{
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
    },publicDemo));
  }catch(error){return failed(error);}
}
