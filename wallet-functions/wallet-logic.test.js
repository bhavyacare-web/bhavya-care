'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWalletService, getIstDayKey } = require('./wallet-logic');

function makeMockDb(seed = {}) {
  const store = new Map();
  for (const [k, v] of Object.entries(seed)) store.set(k, structuredClone(v));
  const clone = (v) => (v === undefined ? undefined : structuredClone(v));
  let txChain = Promise.resolve();

  function makeRef(col, id) {
    const path = `${col}/${id}`;
    return {
      path,
      id,
      async get() {
        return { exists: store.has(path), id, data: () => clone(store.get(path)) };
      }
    };
  }

  const db = {
    collection(col) {
      return {
        doc(id) { return makeRef(col, id); },
        where(field, op, val) {
          return {
            limit() {
              return {
                _col: col, _field: field, _op: op, _val: val
              };
            }
          };
        }
      };
    },
    async runTransaction(fn) {
      const run = async () => {
        const staged = [];
        const tx = {
          async get(refOrQuery) {
            if (refOrQuery && refOrQuery.path) {
              return { exists: store.has(refOrQuery.path), id: refOrQuery.id, data: () => clone(store.get(refOrQuery.path)) };
            }
            const docs = [];
            for (const [k, v] of store.entries()) {
              if (k.startsWith(refOrQuery._col + '/') && v[refOrQuery._field] === refOrQuery._val) {
                docs.push({ id: k.split('/')[1], data: () => clone(v) });
              }
            }
            return { empty: docs.length === 0, docs };
          },
          set(ref, data, opts) {
            staged.push(() => {
              const cur = store.get(ref.path) || {};
              store.set(ref.path, opts?.merge ? { ...cur, ...clone(data) } : clone(data));
            });
          },
          update(ref, data) {
            staged.push(() => {
              if (!store.has(ref.path)) throw new Error('DOC_MISSING:' + ref.path);
              store.set(ref.path, { ...store.get(ref.path), ...clone(data) });
            });
          },
          create(ref, data) {
            staged.push(() => {
              if (store.has(ref.path)) throw new Error('ALREADY_EXISTS:' + ref.path);
              store.set(ref.path, clone(data));
            });
          }
        };
        const out = await fn(tx);
        for (const apply of staged) apply();
        return out;
      };
      const p = txChain.then(run, run);
      txChain = p.catch(() => {});
      return p;
    },
    _dump(path) { return clone(store.get(path)); }
  };
  return db;
}

const fixedMs = Date.parse('2026-12-22T05:00:00Z');
const today = getIstDayKey(fixedMs);
const mkSvc = (db) => createWalletService({ db, serverTimestamp: () => 'TS', nowMs: () => fixedMs });

test('Basic patient debit capped at Rs 50 daily & ignores Free VIP / Surprise items', async () => {
  const db = makeMockDb({
    'patients/user_001': { user_id: 'U1', current_wallet_balance: 100, wallet_balance: 100, current_plan_status: 'basic' },
    'bookings/ORD-100001': {
      uid: 'user_001', booking_source: 'online', pricing_tier: 'basic', status: 'Pending', payment_status: 'DUE',
      wallet_used: 0, wallet_discount: 0, final_total: 400, total_discount: 0,
      cart_items: [
        { service_id: 'BD1', service_type: 'pathology', price: 350, line_total: 350, qty: 1 },
        { service_id: 'VIP-FREE-001', service_type: 'package', price: 0, line_total: 0, qty: 1 }
      ]
    }
  });
  const svc = mkSvc(db);
  const res = await svc.applyBookingWallet({ uid: 'user_001', role: 'patient' }, { orderId: 'ORD-100001', requestedAmount: 999 });
  assert.equal(res.walletUsed, 50);
  assert.equal(res.finalTotal, 350);
  assert.equal(db._dump('patients/user_001').current_wallet_balance, 50);
  assert.equal(db._dump(`wallet_days/user_001_${today}`).used, 50);
  assert.equal(db._dump('bookings/ORD-100001').wallet_used, 50);
});

test('Concurrent retry cannot double-debit same order', async () => {
  const db = makeMockDb({
    'patients/user_001': { user_id: 'U1', current_wallet_balance: 100, wallet_balance: 100, current_plan_status: 'basic' },
    'bookings/ORD-100002': {
      uid: 'user_001', booking_source: 'online', pricing_tier: 'basic', status: 'Pending', payment_status: 'DUE',
      wallet_used: 0, wallet_discount: 0, final_total: 200, total_discount: 0,
      cart_items: [{ service_id: 'BD1', service_type: 'pathology', price: 200, line_total: 200, qty: 1 }]
    }
  });
  const svc = mkSvc(db);
  const [a, b] = await Promise.all([
    svc.applyBookingWallet({ uid: 'user_001', role: 'patient' }, { orderId: 'ORD-100002', requestedAmount: 50 }),
    svc.applyBookingWallet({ uid: 'user_001', role: 'patient' }, { orderId: 'ORD-100002', requestedAmount: 50 })
  ]);
  assert.equal([a.alreadyApplied, b.alreadyApplied].sort().join(','), 'false,true');
  assert.equal(db._dump('patients/user_001').current_wallet_balance, 50);
});

test('VIP patient gets Rs 200 daily cap', async () => {
  const db = makeMockDb({
    'patients/user_vip1': { user_id: 'V1', current_wallet_balance: 500, wallet_balance: 500, current_plan_status: 'vip' },
    'bookings/ORD-200001': {
      uid: 'user_vip1', booking_source: 'online', pricing_tier: 'vip', status: 'Pending', payment_status: 'DUE',
      wallet_used: 0, wallet_discount: 0, final_total: 600, total_discount: 0,
      cart_items: [{ service_id: 'HP1', service_type: 'package', price: 600, line_total: 600, qty: 1 }]
    }
  });
  const svc = mkSvc(db);
  const res = await svc.applyBookingWallet({ uid: 'user_vip1', role: 'patient' }, { orderId: 'ORD-200001', requestedAmount: 400 });
  assert.equal(res.walletUsed, 200);
  assert.equal(res.finalTotal, 400);
});

test('Camp bookings and non-owners are blocked', async () => {
  const db = makeMockDb({
    'patients/user_001': { user_id: 'U1', current_wallet_balance: 100, wallet_balance: 100 },
    'bookings/CMP-100': {
      uid: 'user_001', booking_source: 'camp', pricing_tier: 'camp', status: 'Pending', payment_status: 'DUE',
      wallet_used: 0, wallet_discount: 0, final_total: 200, cart_items: [{ service_id: 'BD1', price: 200, qty: 1 }]
    }
  });
  const svc = mkSvc(db);
  await assert.rejects(() => svc.applyBookingWallet({ uid: 'user_002', role: 'patient' }, { orderId: 'CMP-100' }), { code: 'FORBIDDEN' });
  await assert.rejects(() => svc.applyBookingWallet({ uid: 'user_001', role: 'patient' }, { orderId: 'CMP-100' }), { code: 'CAMP_EXCLUDED' });
});

test('Walk-in staff booking can debit wallet even if marked PAID at desk', async () => {
  const db = makeMockDb({
    'patients/user_001': { user_id: 'U1', current_wallet_balance: 100, wallet_balance: 100, current_plan_status: 'basic' },
    'bookings/WLK-100001': {
      uid: 'user_001', booking_source: 'walkin', booked_by_admin: true, pricing_tier: 'basic',
      status: 'Sample Collected', payment_status: 'PAID', wallet_used: 0, wallet_discount: 0, final_total: 300,
      cart_items: [{ service_id: 'BD1', price: 300, qty: 1 }]
    }
  });
  const svc = mkSvc(db);
  const res = await svc.applyBookingWallet({ uid: 'staff1', role: 'booking_staff' }, { orderId: 'WLK-100001', requestedAmount: 50 });
  assert.equal(res.walletUsed, 50);
  assert.equal(res.finalTotal, 250);
});

test('Cancel refund restores balance and same-day daily cap once', async () => {
  const db = makeMockDb({
    'patients/user_001': { user_id: 'U1', current_wallet_balance: 100, wallet_balance: 100, current_plan_status: 'basic' },
    'bookings/ORD-300001': {
      uid: 'user_001', booking_source: 'online', pricing_tier: 'basic', status: 'Pending', payment_status: 'DUE',
      wallet_used: 0, wallet_discount: 0, final_total: 300, cart_items: [{ service_id: 'BD1', price: 300, qty: 1 }]
    }
  });
  const svc = mkSvc(db);
  await svc.applyBookingWallet({ uid: 'user_001', role: 'patient' }, { orderId: 'ORD-300001', requestedAmount: 50 });
  await assert.rejects(() => svc.refundBooking({ uid: 'user_001', role: 'patient' }, { orderId: 'ORD-300001' }), { code: 'NOT_CANCELLED' });
  await db.runTransaction(async tx => tx.update(db.collection('bookings').doc('ORD-300001'), { status: 'Cancelled' }));
  const r1 = await svc.refundBooking({ uid: 'user_001', role: 'patient' }, { orderId: 'ORD-300001' });
  const r2 = await svc.refundBooking({ uid: 'user_001', role: 'patient' }, { orderId: 'ORD-300001' });
  assert.equal(r1.refunded, 50);
  assert.equal(r2.alreadyRefunded, true);
  assert.equal(db._dump('patients/user_001').current_wallet_balance, 100);
  assert.equal(db._dump(`wallet_days/user_001_${today}`).used, 0);
});

test('Booking referral credit works once on Completed and blocks self-referral', async () => {
  const db = makeMockDb({
    'patients/user_ref1': { user_id: 'R1', current_wallet_balance: 20, wallet_balance: 20 },
    'bookings/ORD-400001': {
      uid: 'user_001', status: 'Completed', referral_code: 'R1', referrer_uid: 'user_ref1',
      referral_bonus_amount: 50, referral_bonus_credited: false, patient_name: 'Amit'
    }
  });
  const svc = mkSvc(db);
  await assert.rejects(() => svc.creditBookingReferral({ uid: 'user_001', role: 'patient' }, { orderId: 'ORD-400001' }), { code: 'FORBIDDEN' });
  const c1 = await svc.creditBookingReferral({ uid: 'rep1', role: 'report_staff' }, { orderId: 'ORD-400001' });
  const c2 = await svc.creditBookingReferral({ uid: 'rep1', role: 'report_staff' }, { orderId: 'ORD-400001' });
  assert.equal(c1.credited, true);
  assert.equal(c1.amount, 50);
  assert.equal(c2.alreadyCredited, true);
  assert.equal(db._dump('patients/user_ref1').current_wallet_balance, 70);
});

test('Self-referral booking returns zero credit', async () => {
  const db = makeMockDb({
    'patients/user_001': { user_id: 'U1', current_wallet_balance: 10 },
    'bookings/ORD-400002': {
      uid: 'user_001', status: 'Completed', referral_code: 'U1', referrer_uid: 'user_001', referral_bonus_amount: 50
    }
  });
  const svc = mkSvc(db);
  const res = await svc.creditBookingReferral({ uid: 'rep1', role: 'super_admin' }, { orderId: 'ORD-400002' });
  assert.equal(res.reason, 'SELF_REFERRAL_BLOCKED');
  assert.equal(db._dump('patients/user_001').current_wallet_balance, 10);
});

test('VIP referral credits self and referrer once', async () => {
  const db = makeMockDb({
    'patients/user_001': { user_id: 'U1', name: 'Neha', current_wallet_balance: 100 },
    'patients/user_ref1': { user_id: 'R1', name: 'Ravi', current_wallet_balance: 0 },
    'vip_requests/user_001': {
      status: 'active', patient_name: 'Neha', referrer_uid: 'user_ref1',
      vip_ref_self_bonus: 100, vip_ref_referrer_bonus: 200, vip_referral_credited: false
    }
  });
  const svc = mkSvc(db);
  const v1 = await svc.creditVipReferral({ uid: 'a1', role: 'super_admin' }, { targetUid: 'user_001' });
  const v2 = await svc.creditVipReferral({ uid: 'a1', role: 'super_admin' }, { targetUid: 'user_001' });
  assert.equal(v1.selfCredited, 100);
  assert.equal(v1.referrerCredited, 200);
  assert.equal(v2.alreadyCredited, true);
  assert.equal(db._dump('patients/user_001').current_wallet_balance, 200);
  assert.equal(db._dump('patients/user_ref1').current_wallet_balance, 200);
});

test('Super admin manual adjustment enforces RBAC, idempotency, and non-negative balance', async () => {
  const db = makeMockDb({
    'patients/user_001': { user_id: 'U1', current_wallet_balance: 40, wallet_balance: 40 }
  });
  const svc = mkSvc(db);
  await assert.rejects(() => svc.adminAdjust({ uid: 'b1', role: 'booking_staff' }, {
    targetUid: 'user_001', type: 'credit', amount: 50, reason: 'Test', idempotencyKey: 'adjkey_001'
  }), { code: 'FORBIDDEN' });

  const a1 = await svc.adminAdjust({ uid: 'sa', role: 'super_admin', name: 'Boss' }, {
    targetUid: 'user_001', type: 'debit', amount: 100, reason: 'Reversal test', idempotencyKey: 'adjkey_002'
  });
  const a2 = await svc.adminAdjust({ uid: 'sa', role: 'super_admin', name: 'Boss' }, {
    targetUid: 'user_001', type: 'debit', amount: 100, reason: 'Reversal test', idempotencyKey: 'adjkey_002'
  });
  assert.equal(a1.appliedAmount, 40);
  assert.equal(a1.newBalance, 0);
  assert.equal(a2.alreadyApplied, true);
  assert.equal(db._dump('patients/user_001').current_wallet_balance, 0);
});
