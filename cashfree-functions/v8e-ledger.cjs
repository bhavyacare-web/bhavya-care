'use strict';
// Emulator-only prototype. No HTTP export, patient identifiers or production catalog.
const {Firestore,FieldValue}=require('@google-cloud/firestore');
const {createHash}=require('node:crypto');
const projectId='demo-bhavya-v8e';
function check(ok,code){ if(!ok) throw new Error(code); }
function localDB(){
  check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8787','EMULATOR_REQUIRED');
  return new Firestore({projectId,host:'127.0.0.1:8787',ssl:false});
}
const catalog=new Map([['DEMO_A',500],['DEMO_B',1000]]); // paise
const stamp=()=>FieldValue.serverTimestamp();
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,24).toUpperCase();
function ledger(db){
  check(db.projectId===projectId && process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8787','WRONG_DATABASE');
  const ref=(bucket,id)=>db.collection('v8e_'+bucket).doc(id);
  // bookingRef is a trusted, immutable server booking key, never a new ID per retry.
  async function reserve(bookingRef,items){
    check(/^DEMO_[A-Z0-9_]{1,36}$/.test(bookingRef),'BAD_REFERENCE');
    check(Array.isArray(items)&&items.length>0&&items.length<=10,'BAD_CART');
    const lines=items.map(i=>{
      check(i && Object.keys(i).sort().join(',')==='qty,sku' && catalog.has(i.sku)
        && Number.isSafeInteger(i.qty)&&i.qty>0&&i.qty<=10,'BAD_LINE');
      return [i.sku,i.qty,catalog.get(i.sku)];
    }).sort();
    const paise=lines.reduce((n,[,q,price])=>n+price*q,0);
    check(paise===1000,'SANDBOX_AMOUNT_ONLY');
    const orderId='BHV8B_'+hash('V8E/'+bookingRef);
    const fingerprint=hash(JSON.stringify(lines));
    const b=ref('bookings',bookingRef),o=ref('orders',orderId);
    return db.runTransaction(async tx=>{
      const [booking,order]=await tx.getAll(b,o);
      if(booking.exists||order.exists){
        check(booking.get('orderId')===orderId&&order.get('bookingRef')===bookingRef&&
          order.get('fingerprint')===fingerprint,'BOOKING_CONFLICT');
        return {orderId,status:order.get('status')};
      }
      tx.create(b,{orderId,payment_status:'DUE',paise,created:stamp()});
      tx.create(o,{bookingRef,fingerprint,paise,currency:'INR',status:'DUE',created:stamp()});
      return {orderId,status:'DUE'};
    });
  }
  // Only accept output of a trusted server verifier, never a browser-supplied status.
  async function reconcile(orderId,readVerifiedStatus){
    check(/^BHV8B_[0-9A-F]{24}$/.test(orderId),'BAD_ORDER');
    const o=ref('orders',orderId);
    check((await o.get()).exists,'UNKNOWN_ORDER');
    const v=await readVerifiedStatus(orderId);
    check(v?.sandbox===true && v.order_id===orderId,'WRONG_ORDER');
    if(v.status!=='PAID') return 'NO_CHANGE';
    check(v.verified===true && typeof v.cf_payment_id==='string' && /^[1-9][0-9]{0,39}$/.test(v.cf_payment_id),'UNVERIFIED');
    const pid=v.cf_payment_id;
    return db.runTransaction(async tx=>{
      const order=await tx.get(o);
      check(order.exists && order.get('currency')==='INR' && order.get('paise')===1000 &&
        v.amount===10,'AMOUNT_MISMATCH');
      const bookingRef=order.get('bookingRef');
      const b=ref('bookings',bookingRef),p=ref('payments',pid);
      const [booking,receipt]=await tx.getAll(b,p);
      check(booking.exists && booking.get('orderId')===orderId &&
        booking.get('paise')===order.get('paise'),'BOOKING_MISMATCH');
      if(receipt.exists){
        check(receipt.get('orderId')===orderId && order.get('paymentId')===pid &&
          booking.get('paymentId')===pid && order.get('status')==='PAID' &&
          booking.get('payment_status')==='PAID','PAYMENT_CONFLICT');
        return 'DUPLICATE';
      }
      check(order.get('status')==='DUE'&&booking.get('payment_status')==='DUE','ALREADY_PAID');
      tx.create(p,{orderId,bookingRef,paise:1000,currency:'INR',verifiedAt:stamp()});
      tx.update(o,{status:'PAID',paymentId:pid,paidAt:stamp()});
      tx.update(b,{payment_status:'PAID',paymentId:pid,paidAt:stamp()});
      return 'APPLIED';
    });
  }
  return {reserve,reconcile};
}
module.exports={localDB,ledger};
