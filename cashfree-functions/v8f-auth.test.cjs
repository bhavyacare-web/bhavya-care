'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {makeDemo}=require('./v8f-auth.cjs');
const {databases}=require('./v8f-booking.cjs');
const calls=[];
const service=makeDemo(async (path,order_id)=>{
  calls.push([path,order_id]);
  return {order_id,sandbox:true,amount:10,status:'ACTIVE',payment_session_id:'demo-session'};
});
const db=databases();
test.after(()=>Promise.all([service.close(),db.bookings.terminate(),db.payments.terminate()]));
async function api(path,body){
  const r=await fetch('http://127.0.0.1:9099/'+path,{redirect:'error',
    method:body?'POST':'GET',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal(r.status,200,path);
  return r.json();
}
const accounts='identitytoolkit.googleapis.com/v1/accounts:';
async function login(phoneNumber){
  const {sessionInfo}=await api(accounts+'sendVerificationCode?key=demo',{phoneNumber});
  const list=await api('emulator/v1/projects/demo-bhavya-v8e/verificationCodes');
  const {code}=list.verificationCodes.find(v=>v.sessionInfo===sessionInfo);
  const u=await api(accounts+'signInWithPhoneNumber?key=demo',{sessionInfo,code});
  return {uid:u.localId,header:'Bearer '+u.idToken};
}
let a,b,i=300000;
test.before(async()=>{a=await login('+16505550101');b=await login('+16505550102');assert.notEqual(a.uid,b.uid)});
function item(service_id='DEMO-CENTRE',price=10){return {service_id,price,qty:1,line_total:price}}
async function booking(patch={}){
  const bookingId='ORD-'+(++i);
  await db.bookings.doc('bookings/'+bookingId).create({order_id:bookingId,uid:a.uid,booking_source:'online',
    status:'Pending',payment_status:'DUE',payment_mode:'Cash / UPI on Collection Time / Centre',
    fulfillment:'center',pricing_tier:'basic',is_vip_pending_booking:false,member_count:1,
    promo_code:'',promo_discount:0,wallet_used:0,wallet_discount:0,vip_discount:0,referral_discount:0,
    free_collection_discount:0,collection_charge:0,subtotal:10,final_total:10,cart_items:[item()],...patch});
  return {bookingId};
}
async function deny(header,input,regex){
  const n=calls.length;
  await assert.rejects(service.start(header,input),regex);
  assert.equal(calls.length,n);
}
test('guard rejects non-emulator auth',()=>{
  const key='FIREBASE_AUTH_EMULATOR_HOST',old=process.env[key];
  try{delete process.env[key];assert.throws(()=>makeDemo(),/DEMO_ONLY/)}finally{process.env[key]=old}
});
test('missing or malformed login',async()=>{
  const input=await booking();
  await deny('',input,/LOGIN_REQUIRED/);
  await deny('Bearer bad',input,/INVALID_LOGIN/);
});
test('anonymous Firebase login rejected',async()=>{
  const guest=await api(accounts+'signUp?key=demo',{returnSecureToken:true});
  await deny('Bearer '+guest.idToken,await booking({uid:guest.localId}),/PHONE_LOGIN_REQUIRED/);
});
test('second phone cannot pay for first account',async()=>{
  await deny(b.header,await booking(),/NOT_OWNER/);
});
test('refuse request UID, price, paid state or cart',async()=>{
  const input=await booking();
  for(const extra of [{uid:a.uid},{amount:10},{payment_status:'PAID'},{cart_items:[item()]}])
    await deny(a.header,{...input,...extra},/BAD_INPUT/);
});
test('reject incorrect bill, even when client totals agree',async()=>{
  for(const patch of [{final_total:1},{subtotal:0},{cart_items:[item('DEMO-A',10)]},
    {cart_items:[item('DEMO-A',4)]},{cart_items:[item('UNKNOWN')]},
    {cart_items:[item(),item()]},{cart_items:[{...item(),qty:2}]}])
    await deny(a.header,await booking(patch),/MISMATCH|BAD_SERVICE/);
});
test('unsupported price rules leave Pay Later alone',async()=>{
  for(const patch of [{wallet_used:2},{vip_discount:1},{pricing_tier:'vip'},{fulfillment:'home'},{promo_code:'SAVE'}])
    await deny(a.header,await booking(patch),/UNSUPPORTED_BILL/);
});
test('phone login, two services, retry, no contact data sent, original unchanged',async()=>{
  const input=await booking({cart_items:[item('DEMO-A',4),item('DEMO-B',6)]});
  const doc=db.bookings.doc('bookings/'+input.bookingId);
  const before=await doc.get();
  const x=await service.start(a.header,input);
  assert.match(x.orderId,/^BHV8B_[A-F0-9]{24}$/);
  assert.equal(x.session,'demo-session');
  assert.deepEqual(await service.start(a.header,input),x);
  assert.deepEqual(calls.slice(-2),[['/create',x.orderId],['/create',x.orderId]]);
  assert.ok(before.updateTime.isEqual((await doc.get()).updateTime));
});
test('disabled Firebase account rejected with previously issued token',async()=>{
  const {initializeApp,deleteApp}=require('firebase-admin/app');
  const app=initializeApp({projectId:'demo-bhavya-v8e'},'fixture');
  try{await require('firebase-admin/auth').getAuth(app).updateUser(b.uid,{disabled:true})}finally{await deleteApp(app)}
  await deny(b.header,await booking({uid:b.uid}),/INVALID_LOGIN/);
});
