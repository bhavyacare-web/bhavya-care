'use strict';

const { onRequest } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { createWalletService, makeErr } = require('./wallet-logic');

const app = initializeApp();
const defaultDb = getFirestore(app);
const auth = getAuth(app);

const FALLBACK_SUPER_ADMINS = new Set([
  'admin@bhavyadiagnostics.com',
  'contact@bhavyadiagnostics.com',
  'diagnosticsbhavya@gmail.com'
]);

const walletOptions = {
  region: 'asia-south1',
  serviceAccount: 'bhavya-wallet-runtime@bhavya-care.iam.gserviceaccount.com',
  invoker: 'public',
  cors: ['https://bhavyadiagnostics.com', 'https://www.bhavyadiagnostics.com'],
  timeoutSeconds: 60,
  maxInstances: 5
};

const service = createWalletService({
  db: defaultDb,
  serverTimestamp: () => FieldValue.serverTimestamp()
});

async function resolveCallerRole(decoded) {
  const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  if (!email) return { role: 'patient', name: decoded.name || 'Patient' };
  const roleSnap = await defaultDb.collection('admin_roles').doc(email).get();
  if (roleSnap.exists) {
    const d = roleSnap.data() || {};
    const st = String(d.status || 'active').toLowerCase().trim();
    if (st !== 'inactive' && d.role) {
      return { role: String(d.role).trim(), name: String(d.name || email).trim() };
    }
    return { role: 'patient', name: '' };
  }
  if (FALLBACK_SUPER_ADMINS.has(email)) {
    return { role: 'super_admin', name: 'Super Admin' };
  }
  return { role: 'patient', name: '' };
}

exports.walletOps = onRequest(walletOptions, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST_ONLY' });

  const header = String(req.get('authorization') || '');
  if (!header.startsWith('Bearer ')) return res.status(401).json({ ok: false, error: 'AUTH_REQUIRED' });

  const rawLen = Buffer.isBuffer(req.rawBody) ? req.rawBody.length : JSON.stringify(req.body || {}).length;
  if (rawLen > 4096) return res.status(400).json({ ok: false, error: 'BODY_TOO_LARGE' });

  let decoded;
  try {
    decoded = await auth.verifyIdToken(header.slice(7), true);
  } catch {
    return res.status(401).json({ ok: false, error: 'INVALID_TOKEN' });
  }

  try {
    const staffInfo = await resolveCallerRole(decoded);
    const caller = {
      uid: decoded.uid,
      email: decoded.email || '',
      role: staffInfo.role,
      name: staffInfo.name
    };
    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    const action = String(body.action || '').trim();

    let result;
    if (action === 'apply_booking_wallet') result = await service.applyBookingWallet(caller, body);
    else if (action === 'refund_booking') result = await service.refundBooking(caller, body);
    else if (action === 'credit_booking_referral') result = await service.creditBookingReferral(caller, body);
    else if (action === 'credit_vip_referral') result = await service.creditVipReferral(caller, body);
    else if (action === 'admin_adjust') result = await service.adminAdjust(caller, body);
    else if (action === 'approve_camp_commission') result = await service.approveCampCommission(caller, body);
    else throw makeErr(400, 'UNKNOWN_ACTION', 'Unsupported wallet action.');

    return res.status(200).json(result);
  } catch (err) {
    const status = Number.isInteger(err?.httpStatus) ? err.httpStatus : 500;
    const code = typeof err?.code === 'string' ? err.code : 'WALLET_UNAVAILABLE';
    if (status >= 500) console.error('wallet_ops_failed:' + code);
    return res.status(status).json({
      ok: false,
      error: code,
      message: status < 500 ? (err.message || code) : 'Wallet service temporarily unavailable.'
    });
  }
});
