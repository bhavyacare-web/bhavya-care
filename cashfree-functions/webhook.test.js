'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
const {cashfreeWebhookSandbox:handler}=require('./webhook');
process.env.CASHFREE_TEST_APP_ID='mock';
process.env.CASHFREE_TEST_SECRET_KEY='dummy-test-only';
const order={order_id:'BHV8B_demo',order_amount:10,order_currency:'INR',order_status:'PAID',customer_details:{customer_id:'V8B_TEST_ONLY'}};
const payment={order_id:order.order_id,payment_amount:10,payment_currency:'INR',payment_status:'SUCCESS',cf_payment_id:'1487064574759415809'};
async function run({path='/',method='POST',version='2026-01-01',type='PAYMENT_SUCCESS_WEBHOOK',bad=false,rows=[payment],o=order,p=payment,offline=false}={}){
  const rawBody=Buffer.from(JSON.stringify({type,data:{order,payment:p}}).replace('"payment_amount":10,','"payment_amount":10.00,'));
  const ts=String(Date.now());
  const headers={'x-webhook-version':version,'x-webhook-timestamp':ts,
    'x-webhook-signature':createHmac('sha256','dummy-test-only').update(ts).update(rawBody).digest('base64')};
  if(bad)rawBody[0]=32;
  const req={path,method,rawBody,is:()=>true,get:key=>headers[key]};
  const res={calls:[],set(){},status(n){this.code=n;return this},json(d){this.data=d}};
  global.fetch=async(url,opt)=>{
    res.calls.push([url,opt.method]);
    if(offline)throw Error();
    return {ok:true,text:async()=>JSON.stringify(url.endsWith('/payments')?rows:o)};
  };
  await handler(req,res);
  return res;
}
test('private routes absent',async()=>{for(const path of ['/create','/status'])assert.equal((await run({path})).code,404)});
test('tampered raw bytes',async()=>{const r=await run({bad:true});assert.equal(r.code,401);assert.equal(r.calls.length,0)});
test('wrong version',async()=>assert.equal((await run({version:'2023-08-01'})).code,400));
test('failed and dropped never credit',async()=>{for(const type of ['PAYMENT_FAILED_WEBHOOK','PAYMENT_USER_DROPPED_WEBHOOK']){const r=await run({type});assert.equal(r.data.ignored,true);assert.equal(r.calls.length,0)}});
test('exact signed decimal and replay read only',async()=>{
  for(let i=0;i<2;i++){
    const r=await run();assert.equal(r.data.verified,true);
    const url='https://sandbox.cashfree.com/pg/orders/BHV8B_demo';
    assert.deepEqual(r.calls,[[url,'GET'],[url+'/payments','GET']]);
  }
});
test('pending confirmation',async()=>assert.equal((await run({o:{...order,order_status:'ACTIVE'}})).code,503));
test('reject mismatch and multiple successes',async()=>{
  for(const input of [{rows:[payment,payment]},{rows:[]},{p:{...payment,payment_amount:1}},{o:{...order,order_currency:'USD'}},{rows:[{...payment,cf_payment_id:'1487064574759415808'}]}])
    assert.equal((await run(input)).code,409);
});
test('retry after outage',async()=>assert.equal((await run({offline:true})).code,503));
