import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {planInventory} from '../lib/inventory.mjs';
import {
  adjustedInventory, blankLedger, branchFor, confirmPurchase, estimateBill, parseSalesHistory,
  planReplenishment, previewDemandQuestion, recordSale, scenarioValue, settlePurchase, transferStock
} from '../lib/replenishment.mjs';

const csv = readFileSync(new URL('../public/sample-inventory.csv',import.meta.url),'utf8');
const items = planInventory(csv);
const base = {items,sample:true};
const rice = items.find(item=>item.sku === 'GR-101');
const today = '2026-12-13';
const now = new Date(2026,11,13,12);

test('rice produces a pre-stockout draft and chooses delivery within stock cover',()=>{
  const plan = planReplenishment(rice,blankLedger(),today,true);
  assert.equal(plan.risk,'Stockout risk');
  assert.equal(plan.cover,4);
  assert.equal(plan.demand.excluded,2);
  assert.equal(plan.demand.estimatedLost,10);
  assert.equal(plan.draft.quote.name,'Demo Express Supply');
  assert.equal(plan.draft.qty,40);
  assert.deepEqual(plan.draft.bill,estimateBill(plan.draft.quote,40));
  assert.equal(plan.draft.bill.total,339400);
});

test('confirmation protects against stale quotes and duplicate orders; stock changes on receipt once',()=>{
  const ledger=blankLedger();
  const draft=planReplenishment(rice,ledger,today,true).draft;
  ledger.scenario=scenarioValue('festival');
  assert.throws(()=>confirmPurchase(base,ledger,rice.sku,draft,now),/draft changed/);
  ledger.scenario=scenarioValue('normal');
  const order=confirmPurchase(base,ledger,rice.sku,draft,now);
  assert.equal(adjustedInventory(base,ledger).items.find(item=>item.sku===rice.sku).stock,20);
  assert.throws(()=>confirmPurchase(base,ledger,rice.sku,draft,now),/open purchase order/);
  settlePurchase(base,ledger,order.id,'receive',now);
  assert.equal(adjustedInventory(base,ledger).items.find(item=>item.sku===rice.sku).stock,60);
  assert.throws(()=>settlePurchase(base,ledger,order.id,'receive',now),/no longer open/);
});

test('branch reserve, stockout sales, and CSV stock stay consistent',()=>{
  const ledger=blankLedger();
  assert.throws(()=>transferStock(base,ledger,rice.sku,25,now),/only 24 transferable/);
  transferStock(base,ledger,rice.sku,24,now);
  assert.equal(branchFor(ledger,rice,true).stock,12);
  assert.throws(()=>recordSale(base,ledger,rice.sku,45,now),/only 44/);
  recordSale(base,ledger,rice.sku,44,now);
  const stock = adjustedInventory(base,ledger);
  assert.equal(stock.items.find(item=>item.sku===rice.sku).status,'Out of stock');
  assert.match(stock.csv,/"GR-101","Basmati Rice","Grains","0"/);
  assert.equal(planReplenishment(rice,ledger,'2026-12-14',false).demand.excluded,1);
});

test('longer history excludes stockout days and scenario changes demand',()=>{
  const history=parseSalesHistory('sku,date,units_sold,stockout\nGR-101,2026-12-01,10,0\nGR-101,2026-12-02,0,1\nGR-101,2026-12-03,14,0',items,today);
  const ledger={...blankLedger(),history,scenario:scenarioValue('custom',30)};
  const plan=planReplenishment(rice,ledger,today,false);
  assert.equal(plan.demand.average,12);
  assert.equal(plan.demand.estimatedLost,12);
  assert.equal(plan.demand.forecast7,110);
  assert.equal(plan.draft,null);
  const preview=previewDemandQuestion('What if demand increases by 30% for Basmati Rice?',items,ledger,today,false);
  assert.match(preview,/110 units/);
  assert.match(preview,/1\.3 days/);
  assert.throws(()=>parseSalesHistory('sku,date,units_sold,stockout\nGR-101,2026-02-30,10,0',items,today),/past date/);
});
