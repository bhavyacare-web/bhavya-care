'use strict';
// V8F.1: emulator only. No HTTP export. Server dependencies must never come from request data.
const {Firestore,FieldValue}=require('@google-cloud/firestore');
const {randomBytes,createHash}=require('node:crypto');
const projectId='demo-bhavya-v8e';
function requireThat(ok,msg){if(!ok)throw Error(msg)}
function databases(){
  requireThat(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8787' &&
    process.env.GCLOUD_PROJECT===projectId,'EMULATOR_ONLY');
  const open=databaseId=>new Firestore({host:'127.0.0.1:8787',ssl:false,projectId,databaseId});
  return {bookings:open('(default)'),payments:open('payments')};
}
const stamp=()=>FieldValue.serverTimestamp();
const hash=values=>createHash('sha256').update(JSON.stringify(values)).digest('hex');
const version=t=>[t.seconds,t.nanoseconds].join('.');
function connect({bookings,payments},quote,gateway){
  requireThat([bookings,payments].every(db=>db.projectId===projectId) &&
    bookings.databaseId==='(default)' && payments.databaseId==='payments' &&
    process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8787','EMULATOR_ONLY');
  const ref=(kind,id)=>payments.collection('sandbox_v8f_'+kind).doc(id);
  async function inspect(uid,id){
    const snap=await bookings.collection('bookings').doc(id).get();
    const b=snap.data();
    requireThat(b && b.uid===uid && b.order_id===id,'NOT_OWNER_OR_MISSING');
    requireThat(b.booking_source==='online' && b.status==='Pending' && b.payment_status==='DUE','INELIGIBLE');
    // Test fixture quote from a separate server-controlled source, bound to this exact revision.
    const revision=version(snap.updateTime);
    const q=await quote(id,revision);
    requireThat(q && q.uid===uid && q.bookingId===id && q.revision===revision &&
      q.paise===1000 && q.currency==='INR' && b.final_total===10,'NO_MATCHING_QUOTE');
    return {bookingId:id,instance:version(snap.createTime),revision,ownerHash:hash([uid]),paise:1000,currency:'INR'};
  }
  // uid represents the verified login, never an input field.
  async function start(uid,input){
    requireThat(typeof uid==='string' && uid.length>0 && input &&
      Object.keys(input).join(',')==='bookingId' && typeof input.bookingId==='string' &&
      /^ORD-[0-9]{6}$/.test(input.bookingId),'BAD_INPUT');
    const id=input.bookingId;
    const b=await inspect(uid,id);
    const key=hash([id,b.instance]);
    const link=ref('links',key);
    const candidate='BHV8B_'+randomBytes(12).toString('hex').toUpperCase();
    const orderId=await payments.runTransaction(async tx=>{
      const prev=await tx.get(link);
      if(prev.exists){
        const oid=prev.get('orderId');
        const order=await tx.get(ref('orders',oid));
        requireThat(order.exists && order.get('key')===key && order.get('orderId')===oid &&
          Object.entries(b).every(([k,v])=>order.get(k)===v),'STALE_LINK');
        requireThat(order.get('state')==='DUE','ALREADY_PAID');
        return oid;
      }
      tx.create(link,{orderId:candidate});
      tx.create(ref('orders',candidate),{...b,key,orderId:candidate,state:'DUE',createdAt:stamp()});
      return candidate;
    });
    requireThat((await inspect(uid,id)).revision===b.revision,'BOOKING_CHANGED');
    const v=await gateway('/create',orderId);
    requireThat(v?.sandbox===true && v.order_id===orderId && v.amount===10,'WRONG_ORDER');
    if(v.status==='PAID')return {orderId,state:await verify(orderId)};
    requireThat(v.status==='ACTIVE' && typeof v.payment_session_id==='string' && v.payment_session_id,'NO_SESSION');
    return {orderId,session:v.payment_session_id};
  }
  // Internal only. No client proof of payment. Never mutate the default database.
  async function verify(orderId){
    requireThat(typeof orderId==='string' && /^BHV8B_[0-9A-F]{24}$/.test(orderId),'BAD_ORDER');
    const order=ref('orders',orderId),snap=await order.get();
    requireThat(snap.exists,'UNKNOWN_ORDER');
    const o=snap.data();
    const v=await gateway('/status',orderId);
    requireThat(v?.sandbox===true && v.order_id===orderId,'WRONG_ORDER');
    if(v.status!=='PAID')return 'NO_CHANGE';
    requireThat(v.verified===true && v.amount===10 && o.paise===1000 && o.currency==='INR' &&
      typeof v.cf_payment_id==='string' && /^[1-9][0-9]{0,39}$/.test(v.cf_payment_id),'UNVERIFIED');
    const pid=v.cf_payment_id;
    const booking=await bookings.collection('bookings').doc(o.bookingId).get();
    // Independent DB snapshots cannot authorize fulfilment. Record mismatches for review.
    const same=booking.exists && version(booking.createTime)===o.instance &&
      version(booking.updateTime)===o.revision && hash([booking.get('uid')])===o.ownerHash;
    const state=same?'VERIFIED':'REVIEW';
    return payments.runTransaction(async tx=>{
      const receipt=ref('receipts',pid);
      const [latest,link,prior]=await tx.getAll(order,ref('links',o.key),receipt);
      requireThat(latest.exists && link.exists && link.get('orderId')===orderId &&
        o.orderId===orderId && o.key===hash([o.bookingId,o.instance]) &&
        ['key','revision','instance','bookingId','ownerHash','orderId','paise','currency'].every(k=>latest.get(k)===o[k]),'LINK_CONFLICT');
      if(prior.exists){
        requireThat(prior.get('orderId')===orderId && prior.get('key')===o.key &&
          latest.get('paymentId')===pid && prior.get('state')===latest.get('state'),'PAYMENT_CONFLICT');
        return 'DUPLICATE';
      }
      requireThat(latest.get('state')==='DUE','PAYMENT_CONFLICT');
      tx.create(receipt,{key:o.key,orderId,state,paise:1000,currency:'INR',verifiedAt:stamp()});
      tx.update(order,{paymentId:pid,state});
      return state;
    });
  }
  return {start,verify};
}
module.exports={databases,connect};
