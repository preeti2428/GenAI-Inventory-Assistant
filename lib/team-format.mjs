const inr=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const clock=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
export const moneyINR=paise=>inr.format(paise/100);
export const timeIST=value=>clock.format(new Date(value))+' IST';

export function orderText(order){
  const {quote,bill}=order.offer;
  return ['Purchase order '+order.id,'Status: '+order.status,'Created: '+timeIST(order.created),
    'Supplier: '+order.supplier,'Product: '+order.product+' ('+order.sku+')','Quantity: '+order.offer.qty+' units',
    'Unit price: '+moneyINR(bill.unit),'Items: '+moneyINR(bill.subtotal),
    'Estimated GST ('+quote.taxRate+'%): '+moneyINR(bill.tax),'Delivery: '+moneyINR(bill.shipping),
    'Estimated total: '+moneyINR(bill.total),'Quoted lead time: '+quote.leadDays+' days',
    'Please confirm availability, delivery date and final invoice.'].join('\n');
}

export function briefText(plan,order,now=new Date()){
  const chosen=plan.offers[0];
  return ['Inventory decision brief',timeIST(now),'Product: '+plan.stock.product+' ('+plan.stock.sku+')',
    'Stock on hand: '+plan.stock.stock+' units','Forecast method: '+plan.forecast.method,
    ...plan.forecast.horizons.map(row=>row.days+'-day demand: '+row.units+' units'+
      (row.interval?' (approx. 90% band '+row.interval.join('–')+' units)':'')),
    'Scenario: '+(plan.scenario.change>0?'+':'')+plan.scenario.change+'% demand / '+plan.scenario.delay+' days of supplier delay',
    'Stock cover: '+(plan.scenario.cover===null?'Unavailable':plan.scenario.cover+' days'),
    'Stock warning: '+plan.scenario.status,'Reorder point: '+plan.scenario.reorderPoint+' units',
    'Baseline-supplier order estimate: '+plan.scenario.quantity+' units',
    chosen&&plan.scenario.status!=='Healthy'?'Top eligible quote: '+chosen.quote.name+' · '+chosen.qty+' units · '+moneyINR(chosen.bill.total):'No purchase quote recommended for this scenario.',
    order?'Existing purchase: '+order.id+' · '+order.status:'Purchase approval: review the estimate and submit a draft.'].join('\n');
}
