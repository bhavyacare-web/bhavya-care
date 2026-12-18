'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {databases,connect}=require('./v8f-booking.cjs');
const {cashfreeSandbox}=require('./index.js');
const db=databases(),quotes=new Map();
test.after(()=>Promise.all(Object.values(db).map(d=>d.terminate())));
const uid='demo-auth', mode='Cash / UPI on Collection Time / Centre';
let count=100000;
async function fixture(fields={},custom){
  const bookingId=custom||'ORD-'+(++count);
  const ref=db.bookings.collection('bookings').doc(bookingId);
  const created=await ref.create({order_id:bookingId,uid,booking_source:'online',payment_status:'DUE',
    status:'Pending',payment_mode:mode,final_total:10,...fields});
  const revision=created.writeTime.seconds+'.'+created.writeTime.nanoseconds;
  quotes.set(bookingId,{uid,bookingId,revision,currency:'INR',paise:1000});
  return {ref,input:{bookingId}};
}
const quote=id=>quotes.get(id);
function mock(pid,patch={}){
  return async(path,order_id)=>path==='/create'?{order_id,sandbox:true,status:'ACTIVE',amount:10,payment_session_id:'fake'}:
    {sandbox:true,order_id,status:'PAID',verified:true,cf_payment_id:pid,amount:10,...patch};
}
const make=g=>connect(db,quote,g);
test('reject non-demo environment',()=>{
  const old=process.env.GCLOUD_PROJECT;
  try{process.env.GCLOUD_PROJECT='other';assert.throws(databases,/EMULATOR_ONLY/)}finally{process.env.GCLOUD_PROJECT=old}
});
test('reject another account, price, UID and paid flags before gateway',async()=>{
  const {input}=await fixture();
  const a=make(()=>assert.fail());
  await assert.rejects(a.start('wrong',input),/NOT_OWNER/);
  for(const extra of [{amount:10},{payment_status:'PAID'},{uid},{bookingId:'CMP-123456'}])
    await assert.rejects(a.start(uid,{...input,...extra}),/BAD_INPUT/);
});
test('no camp, cancelled, paid or wrong amount',async()=>{
  for(const f of [{booking_source:'camp'},{status:'Cancelled'},{payment_status:'PAID'},{final_total:1}]){
    const {input}=await fixture(f);
    await assert.rejects(make(()=>assert.fail()).start(uid,input),/INELIGIBLE|NO_MATCHING_QUOTE/);
  }
});
test('missing or stale server quote rejected',async()=>{
  const {input,ref}=await fixture();
  await ref.update({final_total:10,note:'changed'});
  await assert.rejects(make(mock('1')).start(uid,input),/NO_MATCHING_QUOTE/);
  quotes.clear();
  await assert.rejects(make(mock('1')).start(uid,input),/NO_MATCHING_QUOTE/);
});
test('existing sandbox handler checks fake Cashfree responses, Pay Later booking untouched',async()=>{
  process.env.CASHFREE_TEST_APP_ID='mock';
  process.env.CASHFREE_TEST_SECRET_KEY='mock';
  const {input,ref}=await fixture();
  const original=await ref.get();
  const before=global.fetch;
  let paid=false,created=false;
  const a=make(async(path,order_id)=>{
    const rawBody=Buffer.from(JSON.stringify({order_id}));
    const res={set(){},status(n){this.code=n;return this},json(d){this.data=d}};
    global.fetch=async(url,opt)=>{
      if(opt.method==='POST'){
        const body=JSON.parse(opt.body);
        assert.equal(body.order_id,order_id);
        assert.equal(body.order_amount,10);
        assert.ok(!opt.body.includes(input.bookingId));
        created=true;
      }
      if(!created)return {ok:false,status:404};
      const value=url.endsWith('/payments')?[{order_id,cf_payment_id:'10001',payment_currency:'INR',payment_amount:10,payment_status:'SUCCESS'}]:
        {order_id,order_amount:10,order_currency:'INR',customer_details:{customer_id:'V8B_TEST_ONLY'},order_status:paid?'PAID':'ACTIVE',payment_session_id:'demo-session'};
      return {ok:true,text:async()=>JSON.stringify(value)};
    };
    await cashfreeSandbox({path,method:'POST',rawBody,is:()=>true},res);
    assert.equal(res.code||200,200,JSON.stringify(res.data));
    return res.data;
  });
  try{
    const {orderId,session}=await a.start(uid,input);
    assert.equal(session,'demo-session');
    assert.equal(await a.verify(orderId),'NO_CHANGE');
    paid=true;
    assert.equal(await a.verify(orderId),'VERIFIED');
    assert.equal(await a.verify(orderId),'DUPLICATE');
    assert.deepEqual((await ref.get()).data(),original.data());
    await assert.rejects(a.start(uid,input),/ALREADY_PAID/);
  }finally{global.fetch=before}
});
test('concurrent checkout and verification retries',async()=>{
  const {input}=await fixture(),a=make(mock('2'));
  const [x,y]=await Promise.all([a.start(uid,input),a.start(uid,input)]);
  assert.equal(x.orderId,y.orderId);
  assert.deepEqual((await Promise.all([a.verify(x.orderId),a.verify(x.orderId)])).sort(),['DUPLICATE','VERIFIED']);
});
test('same payment cannot cover two bookings or second payment replace first',async()=>{
  const a=make(mock('3'));
  const x=await a.start(uid,(await fixture()).input),y=await a.start(uid,(await fixture()).input);
  assert.equal(await a.verify(x.orderId),'VERIFIED');
  await assert.rejects(a.verify(y.orderId),/PAYMENT_CONFLICT/);
  await assert.rejects(make(mock('4')).verify(x.orderId),/PAYMENT_CONFLICT/);
});
test('reused booking ID separates old and new instances',async()=>{
  const {input,ref}=await fixture(),a=make(mock('5'));
  const x=await a.start(uid,input);
  await ref.delete();
  await fixture({},input.bookingId);
  const y=await a.start(uid,input);
  assert.notEqual(x.orderId,y.orderId);
  assert.equal(await a.verify(x.orderId),'REVIEW');
  assert.equal((await ref.get()).get('payment_status'),'DUE');
});
test('cancel during checkout sends late payment to review',async()=>{
  const {input,ref}=await fixture(),a=make(mock('6'));
  const x=await a.start(uid,input);
  await ref.update({status:'Cancelled'});
  assert.equal(await a.verify(x.orderId),'REVIEW');
});
test('offline, failed, wrong amount and mismatched order never verify',async()=>{
  const {input}=await fixture(),a=make(mock('7'));
  const {orderId}=await a.start(uid,input);
  await assert.rejects(make(async()=>{throw Error('offline')}).verify(orderId),/offline/);
  for(const patch of [{amount:9},{order_id:'wrong'},{verified:false},{cf_payment_id:7},{sandbox:false}])
    await assert.rejects(make(mock('7',patch)).verify(orderId),/UNVERIFIED|WRONG_ORDER/);
  assert.equal(await make(mock('7',{status:'FAILED'})).verify(orderId),'NO_CHANGE');
  assert.equal(await a.verify(orderId),'VERIFIED');
});
