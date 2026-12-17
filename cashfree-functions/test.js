'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
const {cashfreeSandbox}=require('./index');
process.env.CASHFREE_TEST_APP_ID='mock-id';
process.env.CASHFREE_TEST_SECRET_KEY='mock-secret';
const order_id='BHV8B_demo01', order={order_id,order_status:'PAID',order_amount:10,
  order_currency:'INR',customer_details:{customer_id:'V8B_TEST_ONLY'}};
const p={order_id,cf_payment_id:123,payment_amount:10,payment_currency:'INR',payment_status:'SUCCESS'};
const event={type:'PAYMENT_SUCCESS_WEBHOOK',data:{order,payment:p}};
async function call(path,body={order_id},rows=[p],o=order,good=true){
  const rawBody=Buffer.from(JSON.stringify(body));
  const t=String(Date.now());
  const sig=createHmac('sha256','mock-secret').update(t).update(rawBody).digest('base64');
  const req={rawBody,path,method:'POST',is:()=>true,get:k=>k.endsWith('timestamp')?t:good?sig:'bad'};
  const res={code:200,set(){},status(n){this.code=n;return this},json(data){this.data=data}};
  const calls=[];
  global.fetch=async(url,options)=>{
    calls.push({url,options});
    if (o===null) return {ok:false,status:401};
    return {ok:true,json:async()=>url.endsWith('/payments')?rows:o};
  };
  await cashfreeSandbox(req,res);
  for(const c of calls) assert.ok(c.url.startsWith('https://sandbox.cashfree.com/pg/orders'));
  return {...res,calls};
}
test('same reference reuses order and key', async()=>{
  const create=()=>call('/create',{order_id},[],{...order,order_status:'ACTIVE',payment_session_id:'test'});
  const a=await create(),b=await create();
  assert.equal(a.data.payment_session_id,'test');
  assert.equal(JSON.parse(a.calls[0].options.body).order_amount,10);
  const key=a.calls[0].options.headers['x-idempotency-key'];
  assert.equal(key.length,36);assert.equal(key,b.calls[0].options.headers['x-idempotency-key']);
});
test('reject client amount and patient references',async()=>{
  for(const body of [{order_id,amount:1},{order_id:'ORD-REAL'}])
    assert.equal((await call('/create',body)).code,400);
});
test('unpaid',async()=>assert.equal((await call('/status',undefined,[],{...order,order_status:'ACTIVE'})).data.verified,false));
test('paid after a failed attempt',async()=>assert.equal((await call('/status',undefined,[{...p,payment_status:'FAILED'},p])).data.verified,true));
test('reject inconsistent payment records',async()=>{
  for(const rows of [[],[p,p],[{...p,payment_amount:2}],[{...p,payment_currency:'USD'}],[{...p,order_id:'other'}]])
    assert.equal((await call('/status',undefined,rows)).code,409);
});
test('order amount mismatch',async()=>assert.equal((await call('/status',undefined,[p],{...order,order_amount:1})).code,409));
test('bad signature makes no API request',async()=>{
  const a=await call('/webhook',event,[p],order,false);assert.equal(a.code,401);assert.equal(a.calls.length,0);
});
test('signed replay only reads',async()=>{
  for(let i=0;i<2;i++){const a=await call('/webhook',event);assert.equal(a.data.verified,true);
    assert.ok(a.calls.every(x=>x.options.method==='GET'))}
});
test('signed ID mismatch',async()=>assert.equal((await call('/webhook',event,[{...p,cf_payment_id:999}])).code,409));
test('gateway errors sanitized',async()=>assert.deepEqual((await call('/status',undefined,[],null)).data,{error:'CASHFREE_HTTP_401'}));
