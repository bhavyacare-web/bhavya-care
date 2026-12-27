'use strict';

const DEFAULT_BASIC_DAILY_CAP = 50;
const DEFAULT_VIP_DAILY_CAP = 100;
const MAX_CONFIG_CAP = 1000;
const MAX_REF_BONUS = 500;
const MAX_VIP_REF_BONUS = 1000;
const MAX_ADMIN_ADJUST = 10000;

const COLLECTION_ROLES = new Set(['super_admin', 'booking_staff', 'phlebo_staff']);
const REPORT_ROLES = new Set(['super_admin', 'booking_staff', 'report_staff']);
const VIP_ROLES = new Set(['super_admin', 'vip_staff']);
const ADMIN_CANCEL_ROLES = new Set(['super_admin', 'booking_staff']);

function makeErr(status, code, message) {
  const err = new Error(message || code);
  err.httpStatus = status;
  err.code = code;
  return err;
}

function safeMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

function getPatientWalletBalance(data) {
  if (!data || typeof data !== 'object') return 0;
  const raw = data.current_wallet_balance !== undefined ? data.current_wallet_balance : data.wallet_balance;
  return safeMoney(raw);
}

function getIstDayKey(ms = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(ms));
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

function isEligibleCatalogLine(item) {
  if (!item || typeof item !== 'object') return false;
  const sid = String(item.service_id || '').trim().toUpperCase();
  if (!sid) return false;
  if (sid === 'VIP-FREE-001' || sid === 'VIP-FREE-002' || sid.startsWith('SURP-')) return false;
  const stype = String(item.service_type || '').toLowerCase();
  if (stype.includes('surprise')) return false;
  if (item.is_camp_item === true) return false;
  if (item.is_duplicate_covered === true) return false;
  return true;
}

function computeEligibleSubtotal(booking) {
  const items = Array.isArray(booking?.cart_items) ? booking.cart_items : [];
  let sum = 0;
  for (const it of items) {
    if (!isEligibleCatalogLine(it)) continue;
    const qty = Math.max(1, Math.round(Number(it.qty || 1) || 1));
    const line = it.line_total !== undefined ? safeMoney(it.line_total) : safeMoney(it.price) * qty;
    sum += line;
  }
  return safeMoney(sum);
}

function isSafeDocId(v) {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{3,80}$/.test(v);
}

function isSafeIdemKey(v) {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(v);
}

function createWalletService({ db, serverTimestamp, nowMs = () => Date.now() }) {
  async function readDailyCaps(tx) {
    let basicCap = DEFAULT_BASIC_DAILY_CAP;
    let vipCap = DEFAULT_VIP_DAILY_CAP;
    try {
      const cfgSnap = await tx.get(db.collection('settings').doc('wallet_config'));
      if (cfgSnap.exists) {
        const d = cfgSnap.data() || {};
        const b = Number(d.basic_max_wallet_use);
        const v = Number(d.vip_max_wallet_use);
        if (Number.isFinite(b) && b >= 0 && b <= MAX_CONFIG_CAP) basicCap = Math.round(b);
        if (Number.isFinite(v) && v >= 0 && v <= MAX_CONFIG_CAP) vipCap = Math.round(v);
      }
    } catch {
      // Keep default caps if optional config doc is unavailable.
    }
    return { basicCap, vipCap };
  }

  async function applyBookingWallet(caller, body) {
    const orderId = String(body?.orderId || '').trim();
    if (!isSafeDocId(orderId)) throw makeErr(400, 'INVALID_ORDER_ID', 'Invalid order ID.');

    const rawReq = body?.requestedAmount;
    const hasRequested = rawReq !== undefined && rawReq !== null && rawReq !== '';
    const requestedAmount = hasRequested ? safeMoney(rawReq) : null;
    if (hasRequested && requestedAmount <= 0) {
      throw makeErr(400, 'INVALID_AMOUNT', 'Wallet amount must be greater than zero.');
    }

    const isCollStaff = COLLECTION_ROLES.has(caller.role || '');
    const bookingRef = db.collection('bookings').doc(orderId);
    const eventRef = db.collection('wallet_events').doc(`debit_${orderId}`);
    const txnRef = db.collection('wallet_transactions').doc(`debit_${orderId}`);
    const todayKey = getIstDayKey(nowMs());

    return db.runTransaction(async (tx) => {
      const [bSnap, evSnap] = await Promise.all([tx.get(bookingRef), tx.get(eventRef)]);
      if (!bSnap.exists) throw makeErr(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
      const b = bSnap.data() || {};

      const targetUid = String(b.uid || '').trim();
      if (!targetUid) throw makeErr(400, 'NO_LINKED_ACCOUNT', 'Wallet requires a linked registered patient account.');

      const isOwner = caller.uid === targetUid;
      if (!isOwner && !isCollStaff) {
        throw makeErr(403, 'FORBIDDEN', 'Not authorized to apply wallet on this booking.');
      }

      if (evSnap.exists || b.wallet_debited_server === true) {
        const ev = evSnap.exists ? (evSnap.data() || {}) : {};
        return {
          ok: true,
          alreadyApplied: true,
          walletUsed: safeMoney(ev.amount ?? b.wallet_used ?? 0),
          finalTotal: safeMoney(b.final_total ?? 0)
        };
      }

      const stLow = String(b.status || '').toLowerCase();
      if (stLow.includes('cancel')) throw makeErr(409, 'BOOKING_CANCELLED', 'Cancelled booking cannot use wallet.');

      const srcLow = String(b.booking_source || '').toLowerCase();
      const tierLow = String(b.pricing_tier || '').toLowerCase();
      if (srcLow === 'camp' || tierLow === 'camp') {
        throw makeErr(409, 'CAMP_EXCLUDED', 'Wallet balance cannot be combined with Health Camp rates.');
      }

      const paySt = String(b.payment_status || 'DUE').trim().toUpperCase();
      if (!isCollStaff) {
        if (stLow !== 'pending' || paySt !== 'DUE') {
          throw makeErr(409, 'BOOKING_NOT_ELIGIBLE', 'Wallet can only be applied on a new pending DUE booking.');
        }
      } else if (b.booked_by_admin !== true && paySt !== 'DUE') {
        throw makeErr(409, 'BOOKING_ALREADY_PAID', 'Wallet cannot be applied after payment is already finalized.');
      }

      if (safeMoney(b.wallet_used) > 0 || safeMoney(b.wallet_discount) > 0) {
        throw makeErr(409, 'WALLET_ALREADY_PRESENT', 'Booking already has a wallet deduction recorded.');
      }

      const patientRef = db.collection('patients').doc(targetUid);
      const dayRef = db.collection('wallet_days').doc(`${targetUid}_${todayKey}`);
      const [pSnap, dSnap, caps] = await Promise.all([
        tx.get(patientRef),
        tx.get(dayRef),
        readDailyCaps(tx)
      ]);

      if (!pSnap.exists) throw makeErr(404, 'PATIENT_NOT_FOUND', 'Patient account not found.');
      const pData = pSnap.data() || {};
      const curBal = getPatientWalletBalance(pData);
      const usedToday = dSnap.exists ? safeMoney(dSnap.data()?.used) : 0;

      const patPlan = String(pData.current_plan_status || pData.plan || 'basic').toLowerCase();
      const isVip = patPlan === 'vip' &&
        b.booked_for_other !== true &&
        pData.vip_entitlements?.discount_enabled !== false;
      const dailyCap = isVip ? caps.vipCap : caps.basicCap;
      const remainingDaily = Math.max(0, dailyCap - usedToday);

      const eligibleSub = computeEligibleSubtotal(b);
      if (eligibleSub <= 0) {
        throw makeErr(409, 'NO_ELIGIBLE_ITEMS', 'No pathology tests or packages eligible for wallet discount.');
      }

      const promoDisc = safeMoney(b.promo_discount);
      const refDisc = safeMoney(b.referral_discount);
      const manualDisc = safeMoney(b.manual_discount);
      const preWalletSubtotalNet = Math.max(0, eligibleSub - promoDisc - refDisc - manualDisc);
      const oldFinalTotal = safeMoney(b.final_total);
      const oldTotalDisc = safeMoney(b.total_discount);

      let maxAllowed = Math.min(curBal, remainingDaily, preWalletSubtotalNet, oldFinalTotal);
      if (requestedAmount !== null) maxAllowed = Math.min(maxAllowed, requestedAmount);
      const applied = safeMoney(maxAllowed);

      if (applied <= 0) {
        return {
          ok: true,
          alreadyApplied: false,
          walletUsed: 0,
          finalTotal: oldFinalTotal,
          remainingBalance: curBal,
          remainingDailyLimit: remainingDaily,
          dailyCap,
          reason: curBal <= 0 ? 'ZERO_BALANCE' : (remainingDaily <= 0 ? 'DAILY_LIMIT_REACHED' : 'NOT_APPLICABLE')
        };
      }

      const nextBal = curBal - applied;
      const nextUsedToday = usedToday + applied;
      const nextFinalTotal = Math.max(0, oldFinalTotal - applied);

      tx.update(patientRef, {
        current_wallet_balance: nextBal,
        wallet_balance: nextBal
      });
      tx.set(dayRef, {
        uid: targetUid,
        day: todayKey,
        used: nextUsedToday,
        updated_at: serverTimestamp()
      }, { merge: true });
      tx.create(eventRef, {
        type: 'booking_debit',
        uid: targetUid,
        order_id: orderId,
        amount: applied,
        day: todayKey,
        actor_uid: caller.uid,
        actor_role: caller.role || 'patient',
        created_at: serverTimestamp()
      });
      tx.create(txnRef, {
        uid: targetUid,
        user_id: pData.user_id || b.user_id || targetUid,
        type: 'debit',
        amount: applied,
        description: `Used in Booking (#${orderId})`,
        reference: orderId,
        created_at: serverTimestamp()
      });
      tx.update(bookingRef, {
        wallet_used: applied,
        wallet_discount: applied,
        pre_wallet_final_total: oldFinalTotal,
        total_discount: oldTotalDisc + applied,
        final_total: nextFinalTotal,
        wallet_debited_server: true,
        wallet_debit_day: todayKey,
        updated_at: serverTimestamp()
      });

      return {
        ok: true,
        alreadyApplied: false,
        walletUsed: applied,
        finalTotal: nextFinalTotal,
        remainingBalance: nextBal,
        remainingDailyLimit: Math.max(0, dailyCap - nextUsedToday),
        dailyCap
      };
    });
  }

  async function refundBooking(caller, body) {
    const orderId = String(body?.orderId || '').trim();
    if (!isSafeDocId(orderId)) throw makeErr(400, 'INVALID_ORDER_ID', 'Invalid order ID.');

    const isAdminCanceller = ADMIN_CANCEL_ROLES.has(caller.role || '');
    const bookingRef = db.collection('bookings').doc(orderId);
    const eventRef = db.collection('wallet_events').doc(`refund_${orderId}`);
    const debitEvRef = db.collection('wallet_events').doc(`debit_${orderId}`);
    const txnRef = db.collection('wallet_transactions').doc(`refund_${orderId}`);
    const todayKey = getIstDayKey(nowMs());

    return db.runTransaction(async (tx) => {
      const [bSnap, evSnap, debSnap] = await Promise.all([
        tx.get(bookingRef),
        tx.get(eventRef),
        tx.get(debitEvRef)
      ]);
      if (!bSnap.exists) throw makeErr(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
      const b = bSnap.data() || {};
      const targetUid = String(b.uid || '').trim();
      if (!targetUid) return { ok: true, refunded: 0, alreadyRefunded: false, reason: 'NO_LINKED_ACCOUNT' };

      if (caller.uid !== targetUid && !isAdminCanceller) {
        throw makeErr(403, 'FORBIDDEN', 'Not authorized to refund this booking.');
      }
      if (!String(b.status || '').toLowerCase().includes('cancel')) {
        throw makeErr(409, 'NOT_CANCELLED', 'Only cancelled bookings can be refunded.');
      }
      if (evSnap.exists || b.wallet_refunded === true) {
        return { ok: true, refunded: 0, alreadyRefunded: true };
      }

      const refundAmt = safeMoney(b.wallet_used ?? b.wallet_discount ?? (debSnap.exists ? debSnap.data()?.amount : 0));
      if (refundAmt <= 0) {
        return { ok: true, refunded: 0, alreadyRefunded: false, reason: 'NO_WALLET_USED' };
      }

      const patientRef = db.collection('patients').doc(targetUid);
      const debitDay = String(b.wallet_debit_day || (debSnap.exists ? debSnap.data()?.day : '') || '').trim();
      const shouldRestoreDay = debitDay === todayKey;
      const dayRef = shouldRestoreDay ? db.collection('wallet_days').doc(`${targetUid}_${todayKey}`) : null;

      const reads = [tx.get(patientRef)];
      if (dayRef) reads.push(tx.get(dayRef));
      const [pSnap, dSnap] = await Promise.all(reads);
      if (!pSnap.exists) throw makeErr(404, 'PATIENT_NOT_FOUND', 'Patient account not found.');

      const pData = pSnap.data() || {};
      const curBal = getPatientWalletBalance(pData);
      const nextBal = curBal + refundAmt;

      tx.update(patientRef, {
        current_wallet_balance: nextBal,
        wallet_balance: nextBal
      });
      if (dayRef && dSnap && dSnap.exists) {
        const prevUsed = safeMoney(dSnap.data()?.used);
        tx.set(dayRef, {
          uid: targetUid,
          day: todayKey,
          used: Math.max(0, prevUsed - refundAmt),
          updated_at: serverTimestamp()
        }, { merge: true });
      }
      tx.create(eventRef, {
        type: 'booking_refund',
        uid: targetUid,
        order_id: orderId,
        amount: refundAmt,
        actor_uid: caller.uid,
        actor_role: caller.role || 'patient',
        created_at: serverTimestamp()
      });
      tx.create(txnRef, {
        uid: targetUid,
        user_id: pData.user_id || b.user_id || targetUid,
        type: 'credit',
        amount: refundAmt,
        description: `Refund: Order #${orderId} Cancelled`,
        reference: orderId,
        created_at: serverTimestamp()
      });
      tx.update(bookingRef, {
        wallet_refunded: true,
        wallet_refund_amount: refundAmt,
        wallet_refunded_at: serverTimestamp(),
        updated_at: serverTimestamp()
      });

      return { ok: true, refunded: refundAmt, alreadyRefunded: false, newBalance: nextBal };
    });
  }

  async function creditBookingReferral(caller, body) {
    if (!REPORT_ROLES.has(caller.role || '')) {
      throw makeErr(403, 'FORBIDDEN', 'Only Report/Booking/Super Admin can credit referral rewards.');
    }
    const orderId = String(body?.orderId || '').trim();
    if (!isSafeDocId(orderId)) throw makeErr(400, 'INVALID_ORDER_ID', 'Invalid order ID.');

    const bookingRef = db.collection('bookings').doc(orderId);
    const eventRef = db.collection('wallet_events').doc(`ref_book_${orderId}`);
    const txnRef = db.collection('wallet_transactions').doc(`ref_book_${orderId}`);

    return db.runTransaction(async (tx) => {
      const [bSnap, evSnap] = await Promise.all([tx.get(bookingRef), tx.get(eventRef)]);
      if (!bSnap.exists) throw makeErr(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
      const b = bSnap.data() || {};

      if (evSnap.exists || b.referral_bonus_credited === true) {
        return { ok: true, credited: false, alreadyCredited: true, amount: 0 };
      }
      if (!String(b.status || '').toLowerCase().includes('complete')) {
        throw makeErr(409, 'NOT_COMPLETED', 'Booking must be Completed before referral credit.');
      }

      const referrerUid = String(b.referrer_uid || '').trim();
      const refCode = String(b.referral_code || '').trim();
      if (!refCode || !referrerUid) {
        return { ok: true, credited: false, reason: 'NO_REFERRER', amount: 0 };
      }
      if (referrerUid === String(b.uid || '').trim()) {
        return { ok: true, credited: false, reason: 'SELF_REFERRAL_BLOCKED', amount: 0 };
      }

      const bonusAmt = Math.min(MAX_REF_BONUS, safeMoney(b.referral_bonus_amount || 50));
      if (bonusAmt <= 0) return { ok: true, credited: false, reason: 'ZERO_BONUS', amount: 0 };

      const referrerRef = db.collection('patients').doc(referrerUid);
      const rSnap = await tx.get(referrerRef);
      if (!rSnap.exists) return { ok: true, credited: false, reason: 'REFERRER_MISSING', amount: 0 };

      const rData = rSnap.data() || {};
      const nextBal = getPatientWalletBalance(rData) + bonusAmt;

      tx.update(referrerRef, {
        current_wallet_balance: nextBal,
        wallet_balance: nextBal
      });
      tx.create(eventRef, {
        type: 'booking_referral',
        uid: referrerUid,
        order_id: orderId,
        amount: bonusAmt,
        actor_uid: caller.uid,
        actor_role: caller.role,
        created_at: serverTimestamp()
      });
      tx.create(txnRef, {
        uid: referrerUid,
        user_id: rData.user_id || b.referrer_user_id || refCode,
        type: 'credit',
        amount: bonusAmt,
        description: `Booking Referral Bonus: ${b.patient_name || 'Patient'} (#${orderId})`,
        reference: orderId,
        created_at: serverTimestamp()
      });
      tx.update(bookingRef, {
        referral_bonus_credited: true,
        referral_credited_at: serverTimestamp(),
        updated_at: serverTimestamp()
      });

      return { ok: true, credited: true, referrerUid, amount: bonusAmt, newBalance: nextBal };
    });
  }

  async function creditVipReferral(caller, body) {
    if (!VIP_ROLES.has(caller.role || '')) {
      throw makeErr(403, 'FORBIDDEN', 'Only Super Admin or VIP Desk can credit VIP referral rewards.');
    }
    const targetUid = String(body?.targetUid || '').trim();
    if (!isSafeDocId(targetUid)) throw makeErr(400, 'INVALID_UID', 'Invalid patient UID.');

    const reqRef = db.collection('vip_requests').doc(targetUid);
    const patRef = db.collection('patients').doc(targetUid);
    const eventRef = db.collection('wallet_events').doc(`ref_vip_${targetUid}`);

    return db.runTransaction(async (tx) => {
      const [reqSnap, evSnap, pSnap] = await Promise.all([
        tx.get(reqRef),
        tx.get(eventRef),
        tx.get(patRef)
      ]);
      if (!reqSnap.exists) throw makeErr(404, 'VIP_REQ_NOT_FOUND', 'VIP request not found.');
      if (!pSnap.exists) throw makeErr(404, 'PATIENT_NOT_FOUND', 'Patient not found.');

      const req = reqSnap.data() || {};
      if (evSnap.exists || req.vip_referral_credited === true) {
        return { ok: true, credited: false, alreadyCredited: true };
      }
      if (String(req.status || '').toLowerCase() !== 'active') {
        throw makeErr(409, 'VIP_NOT_ACTIVE', 'VIP membership must be active before crediting referral bonus.');
      }

      const hasReferrer = !!(req.referrer_uid || req.referrer_user_id);
      if (!hasReferrer) return { ok: true, credited: false, reason: 'NO_REFERRER' };

      const selfBonus = Math.min(MAX_VIP_REF_BONUS, safeMoney(req.vip_ref_self_bonus ?? body?.selfBonus ?? 0));
      const refBonus = Math.min(MAX_VIP_REF_BONUS, safeMoney(req.vip_ref_referrer_bonus ?? body?.referrerBonus ?? 0));

      let refSnap = null;
      if (req.referrer_uid && String(req.referrer_uid).trim() !== targetUid) {
        const s = await tx.get(db.collection('patients').doc(String(req.referrer_uid).trim()));
        if (s.exists) refSnap = s;
      } else if (req.referrer_user_id && typeof db.collection('patients').where === 'function') {
        const qSnap = await tx.get(db.collection('patients').where('user_id', '==', String(req.referrer_user_id).trim()).limit(1));
        if (!qSnap.empty && qSnap.docs[0].id !== targetUid) refSnap = qSnap.docs[0];
      }

      const pData = pSnap.data() || {};
      const userId = pData.user_id || req.user_id || targetUid;
      let selfCredited = 0;
      let referrerCredited = 0;

      if (selfBonus > 0) {
        const nextSelfBal = getPatientWalletBalance(pData) + selfBonus;
        tx.update(patRef, {
          current_wallet_balance: nextSelfBal,
          wallet_balance: nextSelfBal
        });
        tx.create(db.collection('wallet_transactions').doc(`ref_vip_self_${targetUid}`), {
          uid: targetUid,
          user_id: userId,
          type: 'credit',
          amount: selfBonus,
          description: `VIP Referral Reward (Code: ${req.referral_code_used || req.referrer_user_id || 'REF'})`,
          reference: 'VIP-REF-SELF',
          created_at: serverTimestamp()
        });
        selfCredited = selfBonus;
      }

      if (refBonus > 0 && refSnap && refSnap.id !== targetUid) {
        const rData = refSnap.data() || {};
        const nextRefBal = getPatientWalletBalance(rData) + refBonus;
        tx.update(db.collection('patients').doc(refSnap.id), {
          current_wallet_balance: nextRefBal,
          wallet_balance: nextRefBal
        });
        tx.create(db.collection('wallet_transactions').doc(`ref_vip_ref_${targetUid}`), {
          uid: refSnap.id,
          user_id: rData.user_id || refSnap.id,
          type: 'credit',
          amount: refBonus,
          description: `VIP Referral Bonus from ${req.patient_name || pData.name || 'Member'}`,
          reference: userId,
          created_at: serverTimestamp()
        });
        referrerCredited = refBonus;
      }

      tx.create(eventRef, {
        type: 'vip_referral',
        uid: targetUid,
        referrer_uid: refSnap ? refSnap.id : '',
        self_amount: selfCredited,
        referrer_amount: referrerCredited,
        actor_uid: caller.uid,
        actor_role: caller.role,
        created_at: serverTimestamp()
      });
      tx.update(reqRef, {
        vip_referral_credited: true,
        vip_referral_credited_at: serverTimestamp()
      });

      return { ok: true, credited: true, selfCredited, referrerCredited };
    });
  }

  async function adminAdjust(caller, body) {
    if (caller.role !== 'super_admin') {
      throw makeErr(403, 'FORBIDDEN', 'Only Super Admin can manually adjust wallet balances.');
    }
    const targetUid = String(body?.targetUid || '').trim();
    const type = String(body?.type || '').trim().toLowerCase();
    const amount = safeMoney(body?.amount);
    const reason = String(body?.reason || '').trim().slice(0, 200);
    const idemKey = String(body?.idempotencyKey || '').trim();

    if (!isSafeDocId(targetUid)) throw makeErr(400, 'INVALID_UID', 'Invalid patient UID.');
    if (!['credit', 'debit'].includes(type)) throw makeErr(400, 'INVALID_TYPE', 'Type must be credit or debit.');
    if (amount <= 0 || amount > MAX_ADMIN_ADJUST) {
      throw makeErr(400, 'INVALID_AMOUNT', `Amount must be between 1 and ${MAX_ADMIN_ADJUST}.`);
    }
    if (reason.length < 3) throw makeErr(400, 'REASON_REQUIRED', 'Please enter a valid reason.');
    if (!isSafeIdemKey(idemKey)) throw makeErr(400, 'IDEM_KEY_REQUIRED', 'Missing idempotency key.');

    const eventRef = db.collection('wallet_events').doc(`adj_${idemKey}`);
    const txnRef = db.collection('wallet_transactions').doc(`adj_${idemKey}`);
    const patRef = db.collection('patients').doc(targetUid);

    return db.runTransaction(async (tx) => {
      const [evSnap, pSnap] = await Promise.all([tx.get(eventRef), tx.get(patRef)]);
      if (evSnap.exists) {
        const ev = evSnap.data() || {};
        return { ok: true, alreadyApplied: true, newBalance: safeMoney(ev.after_balance), appliedAmount: safeMoney(ev.amount) };
      }
      if (!pSnap.exists) throw makeErr(404, 'PATIENT_NOT_FOUND', 'Patient not found.');

      const pData = pSnap.data() || {};
      const curBal = getPatientWalletBalance(pData);
      const appliedAmt = type === 'credit' ? amount : Math.min(curBal, amount);
      const nextBal = type === 'credit' ? (curBal + appliedAmt) : (curBal - appliedAmt);

      tx.update(patRef, {
        current_wallet_balance: nextBal,
        wallet_balance: nextBal
      });
      tx.create(eventRef, {
        type: `admin_${type}`,
        uid: targetUid,
        amount: appliedAmt,
        before_balance: curBal,
        after_balance: nextBal,
        reason,
        actor_uid: caller.uid,
        actor_email: caller.email || '',
        created_at: serverTimestamp()
      });
      tx.create(txnRef, {
        uid: targetUid,
        user_id: pData.user_id || targetUid,
        type,
        amount: appliedAmt,
        description: `Admin ${type === 'credit' ? 'Added' : 'Deducted'}: ${reason}`,
        reference: caller.name || caller.email || 'Super Admin',
        created_at: serverTimestamp()
      });

      return { ok: true, alreadyApplied: false, appliedAmount: appliedAmt, newBalance: nextBal };
    });
  }


  async function approveCampCommission(caller, body) {
    if (caller.role !== 'super_admin') {
      throw makeErr(403, 'FORBIDDEN', 'Only Super Admin can approve camp commissions.');
    }
    const orderId = String(body?.orderId || '').trim();
    if (!isSafeDocId(orderId)) throw makeErr(400, 'INVALID_ORDER_ID', 'Invalid order ID.');

    const bookingRef = db.collection('bookings').doc(orderId);
    const eventRef = db.collection('wallet_events').doc(`camp_comm_${orderId}`);
    const txnRef = db.collection('wallet_transactions').doc(`camp_comm_${orderId}`);

    return db.runTransaction(async (tx) => {
      const [bSnap, evSnap] = await Promise.all([tx.get(bookingRef), tx.get(eventRef)]);
      if (!bSnap.exists) throw makeErr(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
      const b = bSnap.data() || {};

      if (evSnap.exists || b.camp_comm_credited === true) {
        return { ok: true, credited: false, alreadyCredited: true, amount: safeMoney(b.camp_comm_amount || 0) };
      }
      const isCamp = String(b.booking_source || '').toLowerCase() === 'camp' || orderId.startsWith('CMP-');
      if (!isCamp) {
        throw makeErr(400, 'NOT_CAMP_ORDER', 'Camp commission applies only to Health Camp bookings.');
      }
      if (!String(b.status || '').toLowerCase().includes('complete')) {
        throw makeErr(409, 'NOT_COMPLETED', 'Booking must be Completed before approving camp commission.');
      }
      if (String(b.payment_status || '').trim().toUpperCase() !== 'PAID') {
        throw makeErr(409, 'NOT_PAID', 'Booking must be PAID before approving camp commission.');
      }
      const finalTotal = safeMoney(b.final_total ?? b.final_payable ?? 0);
      if (finalTotal <= 0) {
        return { ok: true, credited: false, reason: 'ZERO_ORDER_AMOUNT', amount: 0 };
      }

      const taggedPartnerUid = String(b.camp_partner_uid || '').trim();
      const partnerUid = taggedPartnerUid || String(body?.partnerUid || '').trim();
      if (!isSafeDocId(partnerUid)) {
        throw makeErr(400, 'PARTNER_REQUIRED', 'No valid camp partner linked to this booking.');
      }
      if (partnerUid === String(b.uid || '').trim()) {
        return { ok: true, credited: false, reason: 'SELF_REFERRAL_BLOCKED', amount: 0 };
      }

      const partnerRef = db.collection('patients').doc(partnerUid);
      const kycRef = db.collection('withdrawal_kyc').doc(partnerUid);
      const [pSnap, kSnap] = await Promise.all([tx.get(partnerRef), tx.get(kycRef)]);
      if (!pSnap.exists) throw makeErr(404, 'PARTNER_NOT_FOUND', 'Camp partner profile not found.');

      const kData = kSnap.exists ? (kSnap.data() || {}) : {};
      if (!taggedPartnerUid && kData.camp_comm_enabled !== true) {
        throw makeErr(409, 'CAMP_COMM_DISABLED', 'Camp commission toggle is OFF for this partner.');
      }

      const amount = Math.round(finalTotal * 0.05);
      if (amount <= 0) {
        return { ok: true, credited: false, reason: 'AMOUNT_TOO_SMALL', amount: 0 };
      }

      const pData = pSnap.data() || {};
      const curBal = getPatientWalletBalance(pData);
      const curWithdrawable = Math.min(curBal, Math.max(0, safeMoney(pData.withdrawable_balance || 0)));
      const nextBal = curBal + amount;
      const nextWithdrawable = curWithdrawable + amount;
      const nowTs = serverTimestamp();

      tx.set(partnerRef, {
        current_wallet_balance: nextBal,
        wallet_balance: nextBal,
        withdrawable_balance: nextWithdrawable,
        updated_at: nowTs
      }, { merge: true });

      tx.set(eventRef, {
        type: 'camp_commission',
        order_id: orderId,
        uid: partnerUid,
        amount,
        rate_pct: 5,
        before_balance: curBal,
        after_balance: nextBal,
        approved_by: caller.email || caller.name || 'Super Admin',
        created_at: nowTs
      });

      tx.set(txnRef, {
        uid: partnerUid,
        user_id: pData.user_id || kData.user_id || '',
        type: 'credit',
        amount,
        wallet_bucket: 'withdrawable',
        category: 'camp_commission',
        order_id: orderId,
        description: `5% Camp Commission (#${orderId}${b.camp_area ? ' - ' + b.camp_area : ''})`,
        reference: caller.name || caller.email || 'Super Admin',
        status: 'completed',
        created_at: nowTs
      });

      tx.update(bookingRef, {
        camp_partner_uid: partnerUid,
        camp_comm_credited: true,
        camp_comm_amount: amount,
        camp_comm_rate: 5,
        camp_comm_approved_by: caller.email || 'Super Admin',
        camp_comm_approved_at: nowTs
      });

      return {
        ok: true,
        credited: true,
        amount,
        ratePct: 5,
        partnerUid,
        newBalance: nextBal,
        newWithdrawable: nextWithdrawable
      };
    });
  }

  return {
    applyBookingWallet,
    refundBooking,
    creditBookingReferral,
    creditVipReferral,
    adminAdjust,
    approveCampCommission
  };
}

module.exports = {
  createWalletService,
  getIstDayKey,
  computeEligibleSubtotal,
  getPatientWalletBalance,
  makeErr
};
