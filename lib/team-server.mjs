import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {planInventory} from './inventory.mjs';
import {adjustedInventory,blankLedger,estimateBill,normalizeQuotes,quotesFor} from './replenishment.mjs';
import {demoHistory,forecastSku,simulate} from './team-forecast.mjs';
import {createPostgresWorkspace} from './team-postgres.mjs';
import {compareSuppliers,comparisonQuotes} from './supplier-comparison.mjs';

const lifetime=8*60*60;
const rememberLifetime=7*24*60*60;
const localKey=process.env.TEAM_SESSION_SECRET || randomBytes(40).toString('hex');
const attempts=new Map();
const roles=['Planner','Admin','Viewer'];
const demoCredentials={Planner:'planner-demo',Admin:'admin-demo',Viewer:'viewer-demo'};
const teamDatabaseUrl=()=>process.env.TEAM_DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim() ||
  process.env.DATABASE_URL?.trim();
const rolePassword=role=>process.env['TEAM_'+role.toUpperCase()+'_PASSWORD'];
const localWorkspace=()=>process.env.VERCEL!=='1'&&process.env.TEAM_LOCAL_ENABLED==='1';
export function teamEnabled(){
  if(localWorkspace())return true;
  if(!teamDatabaseUrl()||process.env.TEAM_ENABLED!=='1'||localKey!==process.env.TEAM_SESSION_SECRET||
    localKey.length<32)return false;
  const passwords=roles.map(rolePassword);
  return passwords.every(password=>password?.length>=16&&password.length<=160)&&new Set(passwords).size===roles.length;
}
export const demoMode=()=>localWorkspace()&&process.env.TEAM_DEMO==='1';
export const publicDemoEnabled=()=>!localWorkspace()&&teamEnabled()&&process.env.TEAM_PUBLIC_DEMO!=='0';
export const cookieName='inventory_team';
const signature=value=>createHmac('sha256',localKey).update(value).digest('base64url');
const equal=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);

export function login(role,password){
  if(!roles.includes(role)||typeof password!=='string'||password.length>160)return null;
  const expected=rolePassword(role) || (demoMode()?demoCredentials[role]:'');
  if(!expected||(!demoMode()&&(expected.length<12||!process.env.TEAM_SESSION_SECRET)))return null;
  const now=Date.now();
  const record=attempts.get(role);
  if(record&&record.until>now&&record.count>=12)return null;
  if(!equal(Buffer.from(signature(expected)),Buffer.from(signature(password)))){
    attempts.set(role,record?.until>now?{...record,count:record.count+1}:{count:1,until:now+60000});
    return null;
  }
  attempts.delete(role);
  return startSession(role);
}

function startSession(role,publicDemo=false){
  const token=Buffer.from(JSON.stringify({role,publicDemo,expires:Date.now()+lifetime*1000})).toString('base64url');
  return token+'.'+signature(token);
}
export const startPublicDemo=role=>publicDemoEnabled()&&roles.includes(role)?startSession(role,true):null;

function readCookie(request,name){
  return (request.headers.get('cookie')??'').split(/;\s*/).find(item=>item.startsWith(name+'='))?.slice(name.length+1);
}

export function getTeamSession(request){
  const value=readCookie(request,cookieName);
  if(!value||value.length>500)return null;
  const [token,hash,...other]=value.split('.');
  if(!token||!hash||other.length||!equal(Buffer.from(hash),Buffer.from(signature(token))))return null;
  try{
    const {role,expires,publicDemo}=JSON.parse(Buffer.from(token,'base64url').toString());
    if(expires<=Date.now()||!Number.isSafeInteger(expires)||!roles.includes(role))return null;
    if(publicDemo===true&&!publicDemoEnabled())return null;
    return {role,publicDemo:publicDemo===true};
  }catch{return null;}
}

export const cookie=(value,secure,maxAge=lifetime,name=cookieName)=>
  name+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+maxAge+(secure?'; Secure':'');

const rememberedName=role=>'inventory_team_saved_'+role.toLowerCase();
const rememberSignature=(role,expiry)=>signature(JSON.stringify(['saved role',role,expiry,rolePassword(role)]));

export function rememberRole(role,secure){
  const expiry=Date.now()+rememberLifetime*1000;
  return cookie(expiry+'.'+rememberSignature(role,expiry),secure,rememberLifetime,rememberedName(role));
}

export function rememberedRoles(request,secure){
  if(!secure||demoMode())return [];
  return roles.filter(role=>{
    if(!rolePassword(role))return false;
    const value=readCookie(request,rememberedName(role));
    if(!value||value.length>100)return false;
    const [timestamp,hash,...rest]=value.split('.');
    const expiry=Number(timestamp);
    return Boolean(hash&&!rest.length&&Number.isSafeInteger(expiry)&&expiry>Date.now()&&
      equal(Buffer.from(hash),Buffer.from(rememberSignature(role,expiry))));
  });
}

export const resumeRole=(request,role,secure)=>rememberedRoles(request,secure).includes(role)?startSession(role):null;
export const forgetRoles=secure=>roles.map(role=>cookie('',secure,0,rememberedName(role)));

const dir=()=>path.resolve(/*turbopackIgnore: true*/ process.env.TEAM_DATA_DIR||'.inventory-team');
let database;
function workspaceDb(){
  if(database)return database;
  mkdirSync(dir(),{recursive:true});
  const db=new DatabaseSync(path.join(dir(),'workspace.sqlite'));
  try{
    db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)');
    if(!db.prepare('SELECT id FROM workspace WHERE id=1').get()){
      const legacy=path.join(dir(),'workspace.json');
      const seed=existsSync(legacy)?JSON.parse(readFileSync(legacy,'utf8')):initial();
      db.prepare('INSERT OR IGNORE INTO workspace (id,state) VALUES (1,?)').run(JSON.stringify(seed));
    }
    database=db;
    return db;
  }catch(error){db.close();throw error;}
}
const initial=()=>{
  const csv=readFileSync(path.join(process.cwd(),'public','sample-inventory.csv'),'utf8');
  const items=planInventory(csv);
  return {csv,sample:true,history:demoHistory(items),quotes:{},orders:[],audit:[],version:0};
};
function refreshSampleCatalog(state){
  if(!state.sample)return state;
  const current=planInventory(state.csv);
  const catalog=planInventory(readFileSync(path.join(process.cwd(),'public','sample-inventory.csv'),'utf8'));
  const currentSkus=new Set(current.map(item=>item.sku));
  const additions=catalog.filter(item=>!currentSkus.has(item.sku));
  if(!additions.length)return state;
  state.csv=adjustedInventory({items:[...current,...additions]},blankLedger()).csv;
  if(!state.audit.some(entry=>entry.action==='ERP history imported'))state.history.push(...demoHistory(additions));
  return state;
}

let postgres,publicDemoPostgres;
function hostedWorkspace(publicDemo){
  if(publicDemo){
    if(!publicDemoEnabled())throw Error('The public demo is unavailable.');
    return publicDemoPostgres??=createPostgresWorkspace(teamDatabaseUrl(),initial,true);
  }
  if(localWorkspace()||!teamDatabaseUrl())return null;
  return postgres??=createPostgresWorkspace(teamDatabaseUrl(),initial);
}

function readLocal(db){
  return JSON.parse(db.prepare('SELECT state FROM workspace WHERE id=1').get().state);
}

export async function readTeam(publicDemo=false){
  const hosted=hostedWorkspace(publicDemo);
  return refreshSampleCatalog(hosted?await hosted.read():readLocal(workspaceDb()));
}

export async function changeTeam(change,publicDemo=false){
  const hosted=hostedWorkspace(publicDemo);
  if(hosted)return hosted.change(state=>change(refreshSampleCatalog(state)));
  const db=workspaceDb();
  db.exec('BEGIN IMMEDIATE');
  try{
    const state=refreshSampleCatalog(readLocal(db));
    const result=change(state);
    db.prepare('UPDATE workspace SET state=? WHERE id=1').run(JSON.stringify(state));
    db.exec('COMMIT');
    return result;
  }catch(error){db.exec('ROLLBACK');throw error;}
}

export function audit(state,role,action,detail){
  state.audit.unshift({id:randomBytes(8).toString('hex'),date:new Date().toISOString(),role,action,detail});
}

export function teamPlan(state,sku,change,delay){
  const all=planInventory(state.csv);
  const item=all.find(entry=>entry.sku===sku);
  if(!item)throw Error('Choose a product in the active team dataset.');
  const forecast=forecastSku(item,state.history);
  const scenario=simulate(item,forecast,change,delay);
  const quotes=state.quotes['sku:'+sku]??quotesFor(blankLedger(),item,state.sample);
  const offers=quotes.map(quote=>{
    const need=simulate({...item,leadDays:quote.leadDays},forecast,change,delay).quantity;
    const qty=Math.min(quote.available,need,1000000-item.stock);
    const timely=scenario.cover!==null?quote.leadDays+delay<=scenario.cover:true;
    return {quote,qty,need,timely,bill:estimateBill(quote,qty)};
  }).filter(offer=>offer.qty>0).sort((a,b)=>(Number(!a.timely)*2+Number(a.qty<a.need))-
    (Number(!b.timely)*2+Number(b.qty<b.need))||(!a.timely&&!b.timely?a.quote.leadDays-b.quote.leadDays:0)||
    a.bill.total-b.bill.total);
  const supplierComparison=compareSuppliers({suppliers:comparisonQuotes(quotes)});
  return {stock:item,forecast,scenario,offers,supplierComparison};
}

export function verifiedQuotes(incoming,items){
  const verified={};
  for(const item of items){
    const key='sku:'+item.sku;
    if(Array.isArray(incoming?.[key]))verified[key]=normalizeQuotes(incoming[key]);
  }
  return verified;
}

export function submitDraft(state,plan,role,change,delay){
  const offer=plan.offers[0];
  if(!offer||plan.scenario.status==='Healthy')throw Error('No eligible purchase draft fits this scenario.');
  if(state.orders.some(order=>order.sku===plan.stock.sku&&['Pending approval','Approved'].includes(order.status)))
    throw Error('This SKU already has a pending or approved order.');
  if(state.orders.length>=300)throw Error('The workspace stores up to 300 orders.');
  const id='TEAM-PO-'+randomBytes(4).toString('hex').toUpperCase();
  const order={id,created:new Date().toISOString(),sku:plan.stock.sku,product:plan.stock.product,
    supplier:offer.quote.name,offer,change,delay,version:state.version,status:'Pending approval'};
  state.orders.unshift(order);
  audit(state,role,'Draft submitted',id+' · '+order.product);
  return order;
}

export function decideDraft(state,id,action,role){
  const order=state.orders.find(candidate=>candidate.id===id);
  if(action==='receive'){
    if(!order||order.status!=='Approved')throw Error('Only an approved order can be received.');
    const items=planInventory(state.csv);
    const product=items.find(item=>item.sku===order.sku);
    if(!product||product.stock+order.offer.qty>1000000)throw Error('Receipt exceeds the stock limit or the product is unavailable.');
    const ledger=blankLedger();
    ledger.stock['sku:'+order.sku]=product.stock+order.offer.qty;
    state.csv=adjustedInventory({items},ledger).csv;
    state.version++;
    order.status='Received';
    order.decided=new Date().toISOString();
    audit(state,role,'Stock received',id+' · '+order.product+' · '+order.offer.qty+' units');
    return order;
  }
  if(!order||order.status!=='Pending approval')throw Error('This purchase order is no longer awaiting approval.');
  if(action==='approve'&&order.version!==state.version)throw Error('Inventory or history changed. Reject this draft and create a fresh one.');
  order.status=action==='approve'?'Approved':'Rejected';
  order.decided=new Date().toISOString();
  audit(state,role,order.status,id+' · '+order.product);
  return order;
}
