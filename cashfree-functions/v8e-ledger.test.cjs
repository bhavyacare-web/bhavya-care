'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {ledger,localDB}=require('./v8e-ledger.cjs');
const {cashfreeSandbox}=require('./index.js');
const {cashfreeWebhookSandbox}=require('./webhook.js');
const {createHmac}=require('node:crypto');
const db=localDB(),{reserve,reconcile}=ledger(db);
test.after(async()=>db.terminate());
const cart=[{sku:'DEMO_A',qty:2}];
const pid='1487064574759415809';
const paid=(order_id,extra={})=>async()=>({order_id,status:'PAID',sandbox:true,amount:10,verified:true,cf_payment_id:pid,...extra});
const get=async(c,id)=>(await db.collection('v8e_'+c).doc(id).get()).data();
let id;
test('V8E refuses other Firestore projects',()=>assert.throws(()=>ledger({projectId:'live'}),/WRONG_DATABASE/));
test('V8E rejects price overrides, unknown items, invalid quantity and total',async()=>{
  for(const i of [{sku:'DEMO_A',qty:2,amount:1},{sku:'other',qty:1},{sku:'DEMO_A',qty:-1},{sku:'DEMO_A',qty:1}])
    await assert.rejects(reserve('DEMO_BAD',[i]),/BAD_LINE|SANDBOX_AMOUNT_ONLY/);
  assert.equal((await db.collection('v8e_orders').get()).size,0);
});
test('V8E repeated booking creates one order',async()=>{
  const a=await reserve('DEMO_ONE',cart);id=a.orderId;
  assert.deepEqual(await reserve('DEMO_ONE',cart),a);
  await assert.rejects(reserve('DEMO_ONE',[{sku:'DEMO_B',qty:1}]),/BOOKING_CONFLICT/);
  assert.equal((await db.collection('v8e_bookings').get()).size,1);
});
test('V8E missing and mismatched orders fail closed',async()=>{
  await assert.rejects(reconcile('BHV8B_'+'0'.repeat(24),paid(id)),/UNKNOWN_ORDER/);
  for(const x of [{order_id:'different'},{sandbox:false},{amount:1},{verified:false},{cf_payment_id:123}])
    await assert.rejects(reconcile(id,paid(id,x)),/WRONG_ORDER|AMOUNT_MISMATCH|UNVERIFIED/);
});
test('V8E pending, failure, cancellation and offline leave booking DUE',async()=>{
  for(const status of ['ACTIVE','FAILED','PENDING','CANCELLED','EXPIRED'])
    assert.equal(await reconcile(id,paid(id,{status,verified:false})),'NO_CHANGE');
  await assert.rejects(reconcile(id,async()=>{throw Error('offline')}),/offline/);
  assert.equal((await get('bookings','DEMO_ONE')).payment_status,'DUE');
});
test('V8E signed mock webhook + actual V8C status logic + three concurrent deliveries',async()=>{
  const order={order_id:id,order_amount:10,order_currency:'INR',order_status:'PAID',customer_details:{customer_id:'V8B_TEST_ONLY'}};
  const payment={order_id:id,cf_payment_id:pid,payment_status:'SUCCESS',payment_currency:'INR',payment_amount:10};
  const key='local-test-only';
  process.env.CASHFREE_TEST_SECRET_KEY=key;process.env.CASHFREE_TEST_APP_ID='mock';
  const original=global.fetch;
  global.fetch=async(url,opt)=>{
    assert.equal(opt.method,'GET');
    assert.ok(url.startsWith('https://sandbox.cashfree.com/pg/orders/'+id));
    return {ok:true,text:async()=>JSON.stringify(url.endsWith('/payments')?[payment]:order)};
  };
  async function invoke(fn,path,body){
    const rawBody=Buffer.from(JSON.stringify(body)),t=String(Date.now());
    const headers={'x-webhook-version':'2026-01-01','x-webhook-timestamp':t,
      'x-webhook-signature':createHmac('sha256',key).update(t).update(rawBody).digest('base64')};
    const res={code:200,set(){},status(n){this.code=n;return this},json(data){this.data=data}};
    await fn({rawBody,path,method:'POST',is:()=>true,get:k=>headers[k]},res);
    assert.equal(res.code,200);assert.equal(res.data.verified,true);return res.data;
  }
  async function delivery(){
    await invoke(cashfreeWebhookSandbox,'/',{type:'PAYMENT_SUCCESS_WEBHOOK',data:{order,payment}});
    return reconcile(id,order_id=>invoke(cashfreeSandbox,'/status',{order_id}));
  }
  try {
    const results=await Promise.all([delivery(),delivery(),delivery()]);
    assert.deepEqual(results.sort(),['APPLIED','DUPLICATE','DUPLICATE']);
  }finally{global.fetch=original}
  assert.equal((await get('bookings','DEMO_ONE')).payment_status,'PAID');
  assert.equal((await get('orders',id)).paymentId,pid);
  assert.equal((await get('payments',pid)).orderId,id);
});
test('V8E late failure and different success cannot overwrite paid order',async()=>{
  await reconcile(id,paid(id,{status:'FAILED',verified:false}));
  await assert.rejects(reconcile(id,paid(id,{cf_payment_id:'2222'})),/ALREADY_PAID/);
  assert.equal((await reserve('DEMO_ONE',cart)).status,'PAID');
});
test('V8E same payment cannot pay a second booking',async()=>{
  const b=await reserve('DEMO_TWO',cart);
  await assert.rejects(reconcile(b.orderId,paid(b.orderId)),/PAYMENT_CONFLICT/);
  assert.equal((await get('bookings','DEMO_TWO')).payment_status,'DUE');
  assert.equal((await db.collection('v8e_payments').get()).size,1);
});
