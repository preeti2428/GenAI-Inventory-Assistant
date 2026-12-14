import assert from 'node:assert/strict';
import test from 'node:test';
import {answerSupplier} from '../lib/supplier-agent.mjs';
import {POST} from '../app/api/supplier-agent/route.js';

const input={question:'Which supplier can deliver before we run out? Prefer speed.',
  stockCoverDays:4,suppliers:[
    {id:'local',name:'Local',unitPrice:68,leadDays:7,reliability:92},
    {id:'express',name:'Express',unitPrice:77,leadDays:3,reliability:null}
  ]};
const completion=message=>Response.json({choices:[{message}]});
const tool=(id,name,args={})=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});

test('agent follows model-chosen calls and returns real timing and weighted scores',async()=>{
  const weights={unitPrice:10,leadDays:70,reliability:20};
  const steps=[
    body=>{
      assert.equal(body.tool_choice,'required');
      assert.match(body.messages[1].content,/Prefer speed/);
      return completion({tool_calls:[tool('step1','check_stockout_timing')]});
    },
    body=>{
      assert.equal(body.tool_choice,'auto');
      const timing=JSON.parse(body.messages.at(-1).content);
      assert.equal(timing.stockCoverDays,4);
      assert.equal(timing.suppliers.find(row=>row.id==='local').timing,'stockout risk');
      assert.equal(timing.suppliers.find(row=>row.id==='express').timing,'within stock cover');
      return completion({tool_calls:[tool('step2','compare_suppliers',{weights})]});
    },
    body=>{
      assert.equal(body.messages.at(-1).tool_call_id,'step2');
      const ranking=JSON.parse(body.messages.at(-1).content);
      assert.equal(ranking.recommendedId,'express');
      assert.deepEqual(ranking.omittedMetrics,['reliability']);
      return completion({content:'Express fits the stock cover, but its reliability is unavailable.'});
    }
  ];
  const answer=await answerSupplier(input,'test-key',async(url,options)=>steps.shift()(JSON.parse(options.body)));
  assert.equal(steps.length,0);
  assert.equal(answer.mode,'Live AI agent');
  assert.deepEqual(answer.trace.map(step=>step.name),['check_stockout_timing','compare_suppliers']);
  assert.deepEqual(answer.trace[1].args.weights,weights);
});

test('invalid model-selected supplier IDs are sent back and can be corrected',async()=>{
  const steps=[
    ()=>completion({tool_calls:[tool('wrong','compare_suppliers',{ids:['bogus']})]}),
    body=>{
      assert.match(body.messages.at(-1).content,/not found/);
      return completion({tool_calls:[tool('retry','list_supplier_quotes')]});
    },
    body=>{
      assert.equal(JSON.parse(body.messages.at(-1).content).suppliers.length,2);
      return completion({content:'Two supplier quotes are available.'});
    }
  ];
  const answer=await answerSupplier(input,'test-key',async(url,options)=>steps.shift()(JSON.parse(options.body)));
  assert.equal(answer.mode,'Live AI agent');
  assert.ok(answer.trace[0].result.error);
});

test('agent route validates input and labels an unavailable provider without leaking errors',async()=>{
  const result=await answerSupplier(input,'test-key',async()=>{throw Error('private provider error');});
  assert.equal(result.mode,'Rule-based fallback');
  assert.equal(result.trace.length,0);
  assert.doesNotMatch(result.answer,/private provider error/);
  const request=new Request('https://inventory.example/api/supplier-agent',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,stockCoverDays:-1})});
  assert.equal((await POST(request)).status,400);
});
