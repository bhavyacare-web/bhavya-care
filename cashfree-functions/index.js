'use strict';
// Private IAM-only sandbox. Never enable public invocation on this function.
// No production credentials, patient data, balance updates or notifications.
const {createHmac,timingSafeEqual,createHash} = require('node:crypto');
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
exports.cashfreeSandbox = async (req,res) => {
  res.set('Cache-Control','no-store');
  const fail = (status,error) => res.status(status).json({error});
  if (req.method !== 'POST') return fail(405,'POST_ONLY');
  const app = process.env.CASHFREE_TEST_APP_ID;
  const key = process.env.CASHFREE_TEST_SECRET_KEY;
  if (!app || !key) return fail(503,'TEST_CONFIGURATION_MISSING');
  if (!req.is('application/json')) return fail(415,'JSON_REQUIRED');
  const webhook = req.path === '/webhook';
  if (!webhook && !['/create','/status'].includes(req.path)) return fail(404,'UNKNOWN_PATH');
  if (!Buffer.isBuffer(req.rawBody) || req.rawBody.length > 65536) return fail(400,'INVALID_BODY');
  if (webhook && !signed(req,key)) return fail(401,'BAD_SIGNATURE');
  let body;
  try { body = decode(req.rawBody.toString('utf8')); } catch { return fail(400,'INVALID_JSON'); }
  const id = webhook ? body?.data?.order?.order_id : body?.order_id;
  if (typeof id !== 'string' || !idPattern.test(id)) return fail(400,'INVALID_TEST_ORDER');
  if (!webhook && Object.keys(body).length !== 1) return fail(400,'ONLY_ORDER_ID_ALLOWED');
  let paymentId;
  if (webhook) {
    if (body.type !== 'PAYMENT_SUCCESS_WEBHOOK') return res.status(200).json({ignored:true});
    const {order,payment:p} = body.data;
    paymentId = String(p?.cf_payment_id ?? '');
    if (!money(order.order_amount) || order.order_currency !== 'INR' ||
        p?.payment_status !== 'SUCCESS' || !money(p.payment_amount) ||
        p.payment_currency !== 'INR' || !/^\d+$/.test(paymentId)) return fail(409,'EVENT_MISMATCH');
  }
  async function request(url,payload,idem) {
    const headers = {'x-api-version':'2025-01-01','x-client-id':app,'x-client-secret':key};
    if (payload) Object.assign(headers,{'Content-Type':'application/json','x-idempotency-key':idem});
    const response = await fetch(url,{method:payload?'POST':'GET',headers,
      redirect:'error',signal:AbortSignal.timeout(8000),body:payload && JSON.stringify(payload)});
    if (!response.ok) {
      const e = new Error('gateway');
      e.http = response.status;
      throw e;
    }
    return decode(await response.text());
  }
  try {
    const url = base + '/' + id;
    let order;
    if (req.path === '/create') {
      try { order = await request(url); }
      catch (err) {
        if (err.http !== 404) throw err;
        // Same test reference => same order and deterministic UUID across cold starts.
        const bytes = createHash('sha256').update('bhavya-test:'+id).digest();
        bytes[6]=(bytes[6]&15)|64; bytes[8]=(bytes[8]&63)|128;
        const uuid=bytes.subarray(0,16).toString('hex').match(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/).slice(1).join('-');
        try {
          await request(base,{order_id:id,order_amount:amount,order_currency:'INR',
            customer_details:{customer_id:customer,customer_phone:'9999999999'}},uuid);
        } catch (e) {
          if (![409,422].includes(e.http)) throw e;
        }
        // Reconcile even after conflicts or a cached creation response.
        order = await request(url);
      }
      if (!matches(order,id)) return fail(409,'ORDER_MISMATCH');
      if (order.order_status === 'ACTIVE') {
        if (typeof order.payment_session_id !== 'string' || !order.payment_session_id.trim())
          return fail(502,'SESSION_UNAVAILABLE');
        return res.json({sandbox:true,order_id:id,status:'ACTIVE',amount,payment_session_id:order.payment_session_id});
      }
    }
    // Never accept a cached create response or a callback alone as proof of payment.
    if (req.path !== '/create') order = await request(url);
    if (!matches(order,id)) return fail(409,'ORDER_MISMATCH');
    if (order.order_status !== 'PAID') {
      if (webhook) return fail(503,'AWAITING_CONFIRMATION');
      return res.json({sandbox:true,order_id:id,verified:false,status:order.order_status || 'UNKNOWN'});
    }
    const rows = await request(url+'/payments');
    const success = rows.filter(p=>p.payment_status === 'SUCCESS');
    const p = success[0];
    if (success.length !== 1 || p.order_id !== id || !money(p.payment_amount) ||
        p.payment_currency !== 'INR' || !/^\d+$/.test(String(p.cf_payment_id)) ||
        (webhook && String(p.cf_payment_id)!==paymentId)) return fail(409,'PAYMENT_MISMATCH');
    // Read-only result. Replayed callbacks can't credit a booking.
    return res.json({sandbox:true,order_id:id,amount,status:'PAID',verified:true,
      ...(req.path === '/create' ? {code:'ALREADY_PAID'} : {}),
      cf_payment_id:String(p.cf_payment_id)});
  } catch(e) {
    return fail(502, Number.isInteger(e.http) ? 'CASHFREE_HTTP_'+e.http : 'CASHFREE_UNAVAILABLE');
  }
};
