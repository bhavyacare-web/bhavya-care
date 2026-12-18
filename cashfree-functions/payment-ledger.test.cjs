'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Firestore}=require('@google-cloud/firestore');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8787');
process.env.NODE_ENV='test';
const {local}=require('./payment-ledger.js');
const db=new Firestore({projectId:'demo-bhavya-v8e',databaseId:'payments',host:'127.0.0.1:8787',ssl:false});
test.after(()=>db.terminate());
const order_id='BHV8B_TEST001',pid='1487064574759415809';
const order=db.doc('sandbox_v8e_orders/'+order_id),payment=db.doc('sandbox_v8e_payments/'+pid);
const paid={order_id,verified:true,sandbox:true,amount:10,status:'PAID',cf_payment_id:pid};
async function call(v=paid,b={order_id},path='/record',method='POST'){
  const res={set(){},status(n){this.code=n;return this},json(data){this.data=data}};
  await local(db,async()=>{if(v===null)throw Error('offline');return v})(
    {path,method,is:()=>true,rawBody:Buffer.from(JSON.stringify(b))},res);
  return res;
}
test('only sandbox payments emulator',()=>assert.throws(()=>local({projectId:'bhavya-care'},null)));
test('no public checkout or status routes',async()=>{
  for(const path of ['/','/status','/create','/webhook'])assert.equal((await call(paid,{},path)).code,404);
  assert.equal((await call(paid,{},'/record','GET')).code,405);
});
test('reject client status, amounts, non-test references',async()=>{
  for(const b of [{order_id,amount:1},{order_id,verified:true},{order_id:'LIVE'},null])
    assert.equal((await call(paid,b)).code,400);
});
test('no writes for offline, wrong order, unsafe ID, amount or state',async()=>{
  assert.equal((await call(null)).code,503);
  for(const diff of [{sandbox:false},{verified:false},{order_id:'OTHER'},{status:'ACTIVE'},
    {status:'FAILED'},{cf_payment_id:123},{cf_payment_id:'a/b'},{amount:9}])
    assert.equal((await call({...paid,...diff})).code,409);
  assert.equal((await order.get()).exists,false);
  assert.equal((await payment.get()).exists,false);
});
test('concurrent attempts create one matching pair only',async()=>{
  const results=await Promise.all([call(),call(),call()]);
  assert.deepEqual(results.map(r=>r.data.result).sort(),['ALREADY_RECORDED','ALREADY_RECORDED','RECORDED']);
  for(const ref of [order,payment]){
    const d=await ref.get();assert.equal(d.get('paymentId'),pid);assert.equal(d.get('paise'),1000);
    assert.equal((await ref.parent.get()).size,1);
  }
});
test('retry does not rewrite original record',async()=>{
  const before=await order.get();assert.equal((await call()).data.result,'ALREADY_RECORDED');
  assert.ok((await order.get()).updateTime.isEqual(before.updateTime));
});
test('second payment for same order rejected',async()=>{
  assert.equal((await call({...paid,cf_payment_id:'999'})).data.error,'LEDGER_CONFLICT');
  assert.equal((await db.doc('sandbox_v8e_payments/999').get()).exists,false);
});
test('incomplete pair never marked successful',async()=>{
  await payment.delete(); // emulator fixture only
  assert.equal((await call()).data.error,'LEDGER_CONFLICT');
  assert.equal((await payment.get()).exists,false);
});
