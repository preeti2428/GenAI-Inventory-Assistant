import assert from 'node:assert/strict';
import test from 'node:test';
import {compareSuppliers} from '../lib/supplier-comparison.mjs';
import {normalizeQuotes} from '../lib/replenishment.mjs';
import {POST} from '../app/api/supplier-comparison/route.js';

const local={id:'local',name:'Local Wholesale',unitPrice:68,leadDays:7,reliability:92};
const express={id:'express',name:'Express Supply',unitPrice:77,leadDays:3,reliability:98};
const sample={suppliers:[local,express]};
const priceOnly={unitPrice:100,leadDays:0,reliability:0};
const body=(input,headers={})=>new Request('https://inventory.example/api/supplier-comparison',{
  method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(input)
});

test('weights change the winner while boundary values and ties remain valid',()=>{
  const all=compareSuppliers(sample);
  assert.equal(all.status,'success');
  assert.equal(all.recommendedId,'express');
  assert.deepEqual(all.suppliers.map(({score})=>score),[60,40]);
  assert.equal(compareSuppliers({...sample,weights:priceOnly}).recommendedId,'local');
  const tied=compareSuppliers({...sample,suppliers:[local,{...local,id:'other'}]});
  assert.equal(tied.recommendedId,null);
  assert.deepEqual(tied.leaderIds,['local','other']);
  const boundary=compareSuppliers({suppliers:[
    {...local,unitPrice:.01,leadDays:1,reliability:0},
    {...express,unitPrice:100000,leadDays:365,reliability:100}
  ],weights:{unitPrice:0,leadDays:0,reliability:100}});
  assert.deepEqual(boundary.suppliers.map(({score})=>score),[100,0]);
  assert.equal(compareSuppliers({...sample,ids:['express']}).recommendedId,null);
});

test('missing metrics are omitted consistently without imputation',()=>{
  const partial={...express,reliability:null};
  const result=compareSuppliers({suppliers:[local,partial]});
  assert.equal(result.status,'fallback');
  assert.deepEqual(result.omittedMetrics,['reliability']);
  assert.deepEqual(result.suppliers.map(({score})=>score),[53.33,46.67]);
  assert.equal(result.suppliers.find(row=>row.id==='express').reliability,null);
  const none=compareSuppliers({suppliers:[local,partial],weights:{unitPrice:0,leadDays:0,reliability:100}});
  assert.equal(none.status,'unavailable');
  assert.ok(none.suppliers.every(({score})=>score===null));
  assert.deepEqual(compareSuppliers({suppliers:[]}).leaderIds,[]);
});

test('existing quotes support absent reliability and store genuine zero',()=>{
  const quote={...local,available:10,taxRate:5,shipping:0};
  assert.equal(normalizeQuotes([{...quote,reliability:''}])[0].reliability,undefined);
  assert.equal(normalizeQuotes([{...quote,reliability:'0'}])[0].reliability,0);
  assert.throws(()=>normalizeQuotes([{...quote,reliability:'101'}]),/Reliability/);
});

test('API responds to valid, invalid, unknown and oversized requests',async()=>{
  const good=await POST(body(sample));
  assert.equal(good.status,200);
  assert.equal((await good.json()).recommendedId,'express');
  const partial=await POST(body({suppliers:[local,{...express,reliability:null}]}));
  assert.equal((await partial.json()).status,'fallback');
  for(const input of [
    {...sample,weights:{unitPrice:0,leadDays:0,reliability:0}},
    {...sample,weights:{...priceOnly,unitPrice:-1}},
    {...sample,ids:['local','local']},
    {...sample,ids:['not valid']},
    {suppliers:[local,{...express,id:'local'}]},
    {suppliers:[{...local,leadDays:1.5}]},
    {suppliers:[{...local,reliability:101}]}
  ])assert.equal((await POST(body(input))).status,400);
  assert.equal((await POST(body({...sample,ids:['not-found']}))).status,404);
  assert.equal((await POST(body(sample,{origin:'https://elsewhere.example'}))).status,403);
  assert.equal((await POST(body(sample,{'content-type':'text/plain'}))).status,415);
  assert.equal((await POST(body({suppliers:[],padding:'x'.repeat(17000)}))).status,413);
  const failure=await POST({url:'https://inventory.example/api/supplier-comparison',
    headers:new Headers({'content-type':'application/json'}),
    body:{getReader(){throw Error('private internal detail');}}});
  assert.equal(failure.status,500);
  assert.deepEqual(await failure.json(),{error:'Supplier comparison is temporarily unavailable.'});
});
