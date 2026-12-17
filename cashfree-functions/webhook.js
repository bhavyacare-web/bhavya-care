'use strict';
// Read-only sandbox receiver. No checkout routes.
// No production credentials, patient data, balance updates or notifications.
const {createHmac,timingSafeEqual} = require('node:crypto');
const base = 'https://sandbox.cashfree.com/pg/orders';
const amount = 10;
const customer = 'V8B_TEST_ONLY';
const idPattern = /^BHV8B_[a-zA-Z0-9_-]{1,32}$/;
const money = x => typeof x === 'number' && x === amount;
function matches(o,id) {
  return o?.order_id === id && money(o.order_amount) &&
    o.order_currency === 'INR' && o.customer_details?.customer_id === customer;
}
// Preserve integer payment identifiers beyond Number.MAX_SAFE_INTEGER (Node 22).
function decode(raw) {
  return JSON.parse(raw,(key,value,ctx)=>{
    if (key==='cf_payment_id' && typeof value==='number') {
      if (!ctx?.source || !/^\d+$/.test(ctx.source)) throw new Error('Invalid payment ID');
      return ctx.source;
    }
    return value;
  });
}
function signed(req,key) {
  const t = req.get('x-webhook-timestamp');
  const sig = req.get('x-webhook-signature');
  if (!/^\d{13}$/.test(t) || typeof sig !== 'string' || !Buffer.isBuffer(req.rawBody)) return false;
  const expected = createHmac('sha256',key).update(t).update(req.rawBody).digest('base64');
  return Buffer.byteLength(sig) === expected.length && timingSafeEqual(Buffer.from(sig),Buffer.from(expected));
}

exports.cashfreeWebhookSandbox = async (req,res) => {
  res.set('Cache-Control','no-store');
  const fail = (status,error) => res.status(status).json({error});
  if (req.path !== '/') return fail(404,'UNKNOWN_PATH');
  if (req.method === 'GET' || req.method === 'HEAD') return res.status(200).json({ready:true});
  if (req.method !== 'POST') return fail(405,'POST_ONLY');
  const app = process.env.CASHFREE_TEST_APP_ID;
  const key = process.env.CASHFREE_TEST_SECRET_KEY;
  if (!app || !key) return fail(503,'TEST_CONFIGURATION_MISSING');
  if (!Buffer.isBuffer(req.rawBody) || req.rawBody.length > 65536) return fail(400,'INVALID_BODY');
  if (!signed(req,key)) return fail(401,'BAD_SIGNATURE');
  if (req.get('x-webhook-version')!=='2026-01-01') return fail(400,'WRONG_VERSION');
  if (!req.is('application/json')) return fail(415,'JSON_REQUIRED');
  let body;
  try { body = decode(req.rawBody.toString('utf8')); } catch { return fail(400,'INVALID_JSON'); }
  const id=body?.data?.order?.order_id;
  const ignore=()=>res.status(200).json({ignored:true});
  if (typeof id!=='string' || !idPattern.test(id)) return ignore();
  if (body.type !== 'PAYMENT_SUCCESS_WEBHOOK') return ignore();
  const {order:eventOrder,payment:payment}=body.data;
  const paymentId=String(payment?.cf_payment_id ?? '');
  if (!money(eventOrder.order_amount) || eventOrder.order_currency!=='INR' ||
      payment?.payment_status!=='SUCCESS' || !money(payment.payment_amount) ||
      payment.payment_currency!=='INR' || !/^[0-9]+$/.test(paymentId))
    return fail(409,'EVENT_MISMATCH');
  const signal=AbortSignal.timeout(7000);
  async function request(url) {
    const headers={'x-api-version':'2025-01-01','x-client-id':app,'x-client-secret':key};
    const r=await fetch(url,{method:'GET',headers,redirect:'error',signal});
    if (!r.ok) throw new Error('gateway');
    return decode(await r.text());
  }
  try {
    const url=base+'/'+id;
    const order=await request(url);
    if (!matches(order,id)) return fail(409,'ORDER_MISMATCH');
    if (order.order_status!=='PAID') return fail(503,'AWAITING_CONFIRMATION');
    const rows=await request(url+'/payments');
    const success=rows.filter(p=>p.payment_status==='SUCCESS');
    const p=success[0];
    if (success.length!==1 || p.order_id!==id || !money(p.payment_amount) ||
        p.payment_currency!=='INR' || String(p.cf_payment_id)!==paymentId)
      return fail(409,'PAYMENT_MISMATCH');
    // Repeated deliveries only repeat verification. No booking, credit or notification.
    console.info(JSON.stringify({event:'SANDBOX_PAYMENT_VERIFIED',order_id:id}));
    return res.status(200).json({verified:true});
  } catch { return fail(503,'RETRY_VERIFICATION'); }
};
