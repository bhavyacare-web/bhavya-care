'use strict';

// Bhavya Diagnostics — WhatsApp Cloud API, phase 3 (persistent inbox unread state).
// All data access uses the dedicated named database. Never add credentials here.
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { createHmac, createHash, timingSafeEqual } = require('node:crypto');

const app = initializeApp();
const db = getFirestore(app, 'whatsapp');
const verifyToken = defineSecret('WHATSAPP_VERIFY_TOKEN');
const appSecret = defineSecret('WHATSAPP_APP_SECRET');
const accessToken = defineSecret('WHATSAPP_ACCESS_TOKEN');
const phoneId = defineString('WHATSAPP_PHONE_NUMBER_ID');
const wabaId = defineString('WHATSAPP_BUSINESS_ACCOUNT_ID');
const graphVersion = defineString('WHATSAPP_GRAPH_VERSION', { default: 'v26.0' });
const base = {
  region: 'asia-south1',
  serviceAccount: 'bhavya-whatsapp-runtime@bhavya-care.iam.gserviceaccount.com',
  invoker: 'public',
  timeoutSeconds: 60,
  maxInstances: 5,
};
const adminOptions = {
  ...base,
  cors: ['https://bhavyadiagnostics.com', 'https://www.bhavyadiagnostics.com'],
};
const conversations = db.collection('whatsapp_conversations');
const admins = db.collection('whatsapp_admins');
const hash = (s) => createHash('sha256').update(s).digest('hex');
const isPhone = (v) => typeof v === 'string' && /^[1-9]\d{6,14}$/.test(v);
const isMessageId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 512;
const equals = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const ts = (v) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 && n * 1000 <= Date.now() + 300000
    ? n * 1000 : null;
};
const timestamp = (ms) => Timestamp.fromMillis(ms);
const fail = (res, status, code) => res.status(status).json({ error: code });
const noCache = (res) => res.set('Cache-Control', 'no-store');
const safeLog = (event) => console.error(event); // Never log request bodies or tokens.

// Shared inbox state; legacy conversations start at zero without rewriting history.
const isSeq = (v) => Number.isSafeInteger(v) && v >= 0;
function unreadState(data) {
  const incoming = data?.waIncomingSeq ?? 0;
  const read = data?.waReadSeq ?? 0;
  if (!isSeq(incoming) || !isSeq(read) || read > incoming) throw new Error('INVALID_UNREAD_STATE');
  return { incoming, read, count: incoming - read };
}

// Dedicated database authorization. Create whatsapp_admins/<Firebase Auth UID>
// with enabled: true for each trusted operator. Missing records deny access.
async function requireAdmin(req, res) {
  const header = req.get('authorization') || '';
  if (!header.startsWith('Bearer ')) { fail(res, 401, 'AUTH_REQUIRED'); return null; }
  let user;
  try { user = await getAuth(app).verifyIdToken(header.slice(7)); }
  catch { fail(res, 401, 'INVALID_TOKEN'); return null; }
  const snap = await admins.doc(user.uid).get();
  if (!snap.exists || snap.get('enabled') !== true) {
    fail(res, 403, 'ADMIN_REQUIRED'); return null;
  }
  return user;
}

async function storeIncoming(m, contacts) {
  if (!isPhone(m.from) || !isMessageId(m.id)) return;
  const ms = ts(m.timestamp);
  if (ms === null) return;
  const contact = contacts.find((c) => c.wa_id === m.from);
  const name = typeof contact?.profile?.name === 'string'
    ? contact.profile.name.slice(0, 200) : '';
  const kind = typeof m.type === 'string' ? m.type.slice(0, 40) : 'unknown';
  const body = kind === 'text' && typeof m.text?.body === 'string'
    ? m.text.body.slice(0, 4096) : '';
  const ref = conversations.doc(m.from);
  const message = ref.collection('messages').doc(hash(m.id));
  await db.runTransaction(async (tx) => {
    const [existing, conversation] = await Promise.all([tx.get(message), tx.get(ref)]);
    if (existing.exists) return; // Meta retries must not create duplicate messages.
    tx.create(message, {
      direction: 'incoming', messageId: m.id, type: kind, text: body,
      at: timestamp(ms), receivedAt: FieldValue.serverTimestamp(),
    });
    const old = conversation.data() || {};
    const state = unreadState(old);
    const incoming = state.incoming + 1;
    if (!isSeq(incoming)) throw new Error('UNREAD_SEQUENCE_OVERFLOW');
    // Increment only inside the existing deduplicating transaction.
    const patch = { phone: m.from, waIncomingSeq: incoming,
      waReadSeq: state.read, waUnreadCount: incoming - state.read };
    if (name && (!old.name || ms >= (old.lastIncomingAt?.toMillis() || 0))) patch.name = name;
    if (ms >= (old.lastIncomingAt?.toMillis() || 0)) patch.lastIncomingAt = timestamp(ms);
    if (ms >= (old.lastActivityAt?.toMillis() || 0)) patch.lastActivityAt = timestamp(ms);
    const keyword = body.trim().toUpperCase();
    if (['STOP', 'START'].includes(keyword) && ms >= (old.preferenceAt?.toMillis() || 0)) {
      patch.optedOut = keyword === 'STOP';
      patch.preferenceAt = timestamp(ms);
    }
    tx.set(ref, patch, { merge: true });
  });
}

async function storeStatus(s) {
  if (!isPhone(s.recipient_id) || !isMessageId(s.id)) return;
  if (!['sent', 'delivered', 'read', 'failed'].includes(s.status)) return;
  const ms = ts(s.timestamp);
  if (ms === null) return;
  // Separate status document avoids races if a receipt arrives before the API response.
  const ref = conversations.doc(s.recipient_id).collection('delivery').doc(hash(s.id));
  await db.runTransaction(async (tx) => {
    const old = await tx.get(ref);
    const prior = old.get('at')?.toMillis() || 0;
    const rank = { sent: 1, delivered: 2, read: 3, failed: 4 };
    if (ms < prior || (ms === prior && rank[s.status] < (rank[old.get('status')] || 0))) return;
    tx.set(ref, { status: s.status, at: timestamp(ms) }, { merge: true });
  });
}

exports.whatsappWebhook = onRequest({ ...base, secrets: [verifyToken, appSecret] }, async (req, res) => {
  noCache(res);
  if (req.method === 'GET') {
    const q = req.query;
    if (q['hub.mode'] === 'subscribe' && equals(q['hub.verify_token'], verifyToken.value())
        && typeof q['hub.challenge'] === 'string') {
      return res.status(200).type('text/plain').send(q['hub.challenge']);
    }
    return fail(res, 403, 'VERIFICATION_FAILED');
  }
  if (req.method !== 'POST') return fail(res, 405, 'METHOD_NOT_ALLOWED');
  if (!Buffer.isBuffer(req.rawBody)) return fail(res, 400, 'RAW_BODY_REQUIRED');
  const expected = 'sha256=' + createHmac('sha256', appSecret.value()).update(req.rawBody).digest('hex');
  if (!equals(req.get('x-hub-signature-256'), expected)) return fail(res, 403, 'INVALID_SIGNATURE');
  try {
    const data = req.body;
    if (data?.object !== 'whatsapp_business_account') return res.sendStatus(200);
    for (const entry of (Array.isArray(data.entry) ? data.entry : [])) {
      if (String(entry.id) !== wabaId.value()) continue;
      for (const change of (Array.isArray(entry.changes) ? entry.changes : [])) {
        const v = change.value;
        if (change.field !== 'messages' || String(v?.metadata?.phone_number_id) !== phoneId.value()) continue;
        const contacts = Array.isArray(v.contacts) ? v.contacts : [];
        for (const m of (Array.isArray(v.messages) ? v.messages : [])) await storeIncoming(m, contacts);
        for (const s of (Array.isArray(v.statuses) ? v.statuses : [])) await storeStatus(s);
      }
    }
    return res.sendStatus(200);
  } catch {
    safeLog('whatsapp_webhook_storage_failed');
    return fail(res, 503, 'RETRY_LATER');
  }
});

exports.whatsappInbox = onRequest(adminOptions, async (req, res) => {
  noCache(res);
  if (req.method !== 'GET') return fail(res, 405, 'METHOD_NOT_ALLOWED');
  try {
    if (!await requireAdmin(req, res)) return;
    const phone = req.query.phone;
    if (phone === undefined) {
      const unreadOnly = req.query.unread === '1';
      const query = unreadOnly
        ? conversations.where('waUnreadCount', '>', 0).orderBy('waUnreadCount', 'desc')
        : conversations.orderBy('lastActivityAt', 'desc');
      const snap = await query.limit(50).get();
      const docs = unreadOnly ? [...snap.docs].sort((a, b) =>
        (b.get('lastActivityAt')?.toMillis() || 0) - (a.get('lastActivityAt')?.toMillis() || 0)) : snap.docs;
      return res.json({ conversations: docs.map((d) => ({
        phone: d.id, name: d.get('name') || '', optedOut: d.get('optedOut') === true,
        lastIncomingAt: d.get('lastIncomingAt')?.toMillis() || null,
        lastActivityAt: d.get('lastActivityAt')?.toMillis() || null,
        unreadCount: unreadState(d.data()).count,
      })) });
    }
    if (!isPhone(phone)) return fail(res, 400, 'INVALID_PHONE');
    const ref = conversations.doc(phone);
    // Capture the watermark BEFORE loading history. Later arrivals cannot be
    // acknowledged by this response, even if they appear in the history query.
    const conversation = await ref.get();
    const readThrough = unreadState(conversation.data()).incoming;
    const snap = await ref.collection('messages').orderBy('at', 'desc').limit(100).get();
    const items = await Promise.all(snap.docs.map(async (d) => {
      const m = d.data();
      const receipt = m.direction === 'outgoing' ? await ref.collection('delivery').doc(d.id).get() : null;
      return { id: d.id, direction: m.direction, type: m.type, text: m.text,
        at: m.at.toMillis(), status: receipt?.get('status') || m.status || null };
    }));
    return res.json({ messages: items.reverse(), readThrough });
  } catch {
    safeLog('whatsapp_inbox_failed');
    return fail(res, 500, 'INBOX_UNAVAILABLE');
  }
});

// GET: global unread conversation count, including those outside the latest 50.
// POST: acknowledge a previously loaded conversation watermark; never sends to Meta.
exports.whatsappUnread = onRequest(adminOptions, async (req, res) => {
  noCache(res);
  if (!['GET', 'POST'].includes(req.method)) return fail(res, 405, 'METHOD_NOT_ALLOWED');
  try {
    const user = await requireAdmin(req, res);
    if (!user) return;
    if (req.method === 'GET') {
      const snap = await conversations.where('waUnreadCount', '>', 0).count().get();
      return res.json({ unreadConversations: snap.data().count });
    }
    const { phone, readThrough } = req.body || {};
    if (!isPhone(phone) || !isSeq(readThrough)) return fail(res, 400, 'INVALID_REQUEST');
    const ref = conversations.doc(phone);
    const decision = await db.runTransaction(async (tx) => {
      // Recheck authorization in the same transaction as the write.
      const [permission, conversation] = await Promise.all([tx.get(admins.doc(user.uid)), tx.get(ref)]);
      if (!permission.exists || permission.get('enabled') !== true) return { error: 'ADMIN_REQUIRED', code: 403 };
      if (!conversation.exists) return { error: 'CONVERSATION_NOT_FOUND', code: 404 };
      const state = unreadState(conversation.data());
      if (readThrough > state.incoming) return { error: 'INVALID_READ_THROUGH', code: 409 };
      const read = Math.max(state.read, readThrough);
      const unreadCount = state.incoming - read;
      if (read > state.read || conversation.get('waUnreadCount') !== unreadCount) tx.update(ref, {
        waReadSeq: read, waUnreadCount: unreadCount,
      });
      return { unreadCount, readThrough: read };
    });
    if (decision.error) return fail(res, decision.code, decision.error);
    return res.json(decision);
  } catch {
    safeLog('whatsapp_unread_failed');
    return fail(res, 500, 'UNREAD_UNAVAILABLE');
  }
});

exports.whatsappReply = onRequest({ ...adminOptions, secrets: [accessToken] }, async (req, res) => {
  noCache(res);
  if (req.method !== 'POST') return fail(res, 405, 'METHOD_NOT_ALLOWED');
  try {
    const user = await requireAdmin(req, res);
    if (!user) return;
    const { phone, text, requestId } = req.body || {};
    if (!isPhone(phone) || typeof text !== 'string' || !text.trim() || text.length > 4096
        || typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(requestId)) {
      return fail(res, 400, 'INVALID_REQUEST');
    }
    const version = graphVersion.value();
    if (!/^v\d+\.\d+$/.test(version) || !/^\d+$/.test(phoneId.value())) return fail(res, 503, 'CONFIG_REQUIRED');
    const ref = conversations.doc(phone);
    const attempt = ref.collection('send_requests').doc(hash(requestId));
    const fingerprint = hash(phone + '\n' + text);
    const decision = await db.runTransaction(async (tx) => {
      const [c, prior] = await Promise.all([tx.get(ref), tx.get(attempt)]);
      if (prior.exists) return { duplicate: true, same: prior.get('fingerprint') === fingerprint, status: prior.get('status') };
      if (!c.exists || c.get('optedOut') === true) return { denied: 'NOT_CONTACTABLE' };
      const last = c.get('lastIncomingAt')?.toMillis() || 0;
      if (!last || Date.now() >= last + 24 * 60 * 60 * 1000) return { denied: 'WINDOW_CLOSED' };
      tx.create(attempt, { fingerprint, operatorUid: user.uid, status: 'pending', at: FieldValue.serverTimestamp() });
      return { ready: true };
    });
    if (decision.denied) return fail(res, 409, decision.denied);
    if (decision.duplicate) {
      if (!decision.same) return fail(res, 409, 'REQUEST_ID_REUSED');
      return res.status(decision.status === 'accepted' ? 200 : 409).json({ duplicate: true, status: decision.status });
    }
    let response, payload;
    try {
      response = await fetch('https://graph.facebook.com/' + version + '/' + phoneId.value() + '/messages', {
        method: 'POST', headers: { Authorization: 'Bearer ' + accessToken.value(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: phone,
          type: 'text', text: { body: text.trim(), preview_url: false } }),
        signal: AbortSignal.timeout(15000),
      });
      payload = await response.json();
    } catch {
      await attempt.update({ status: 'unknown' });
      return fail(res, 502, 'SEND_OUTCOME_UNKNOWN'); // No automatic resend.
    }
    const id = payload?.messages?.[0]?.id;
    if (!response.ok || !isMessageId(id)) {
      const status = response.status >= 400 && response.status < 500 ? 'rejected' : 'unknown';
      await attempt.update({ status });
      return fail(res, 502, status === 'rejected' ? 'META_REJECTED' : 'SEND_OUTCOME_UNKNOWN');
    }
    const now = Timestamp.now();
    try {
      await db.runTransaction(async (tx) => {
        const c = await tx.get(ref);
        tx.set(ref.collection('messages').doc(hash(id)), {
          messageId: id, direction: 'outgoing', type: 'text', text: text.trim(),
          status: 'accepted', at: now, operatorUid: user.uid,
        });
        if (now.toMillis() >= (c.get('lastActivityAt')?.toMillis() || 0)) tx.update(ref, { lastActivityAt: now });
        tx.update(attempt, { status: 'accepted', messageId: id });
      });
    } catch {
      safeLog('whatsapp_sent_record_failed');
      return fail(res, 502, 'SEND_OUTCOME_UNKNOWN');
    }
    return res.json({ status: 'accepted', messageId: id });
  } catch {
    safeLog('whatsapp_reply_failed');
    return fail(res, 500, 'REPLY_UNAVAILABLE');
  }
});
