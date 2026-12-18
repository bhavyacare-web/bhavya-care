'use strict';
// Local integration harness only. Keep emulator credentials out of deployed services.
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {databases,connect}=require('./v8f-booking.cjs');
const projectId='demo-bhavya-v8e';
const prices=new Map([['DEMO-CENTRE',1000],['DEMO-A',400],['DEMO-B',600]]);
function check(ok,code){if(!ok)throw Error(code)}
function local(){
  check(process.env.GCLOUD_PROJECT===projectId &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099' &&
    process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8787','DEMO_ONLY');
}
function compute(b){
  check(b.fulfillment==='center' && b.pricing_tier==='basic' && b.member_count===1 &&
    b.is_vip_pending_booking===false && b.promo_code==='' &&
    ['wallet_used','wallet_discount','referral_discount','promo_discount','vip_discount',
     'collection_charge','free_collection_discount'].every(k=>b[k]===0),'UNSUPPORTED_BILL');
  const items=b.cart_items;
  check(Array.isArray(items)&&items.length>=1&&items.length<=prices.size,'BAD_CART');
  const used=new Set();
  let paise=0;
  for(const line of items){
    const id=line?.service_id;
    check(prices.has(id)&&!used.has(id)&&line.qty===1,'BAD_SERVICE');
    used.add(id);
    const price=prices.get(id);
    check(line.price===price/100 && line.line_total===price/100,'PRICE_MISMATCH');
    paise+=price;
  }
  check(paise===1000 && b.final_total===paise/100 && b.subtotal===paise/100,'TOTAL_MISMATCH');
  return paise;
}
function makeDemo(mockGateway){
  local();
  const app=initializeApp({projectId},'v8f-phone');
  const auth=getAuth(app);
  const db=databases();
  async function start(authorization,input){
    local();
    check(typeof authorization==='string' && /^Bearer [^\s]+$/.test(authorization),'LOGIN_REQUIRED');
    let user;
    try{user=await auth.verifyIdToken(authorization.slice(7),true)}
    catch{throw Error('INVALID_LOGIN')}
    check(user.firebase?.sign_in_provider==='phone' && user.phone_number && user.uid,'PHONE_LOGIN_REQUIRED');
    // Read the stored cart independently and bind the quote to the exact revision.
    async function quote(bookingId,revision){
      local();
      const snap=await db.bookings.collection('bookings').doc(bookingId).get();
      check(snap.exists && snap.get('uid')===user.uid && snap.get('order_id')===bookingId &&
        snap.updateTime.seconds+'.'+snap.updateTime.nanoseconds===revision,'STALE_BOOKING');
      return {bookingId,uid:user.uid,revision,currency:'INR',paise:compute(snap.data())};
    }
    return connect(db,quote,mockGateway).start(user.uid,input);
  }
  return {start,close:()=>Promise.all([deleteApp(app),db.bookings.terminate(),db.payments.terminate()])};
}
module.exports={makeDemo};
