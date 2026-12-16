'use strict';

// Bhavya Diagnostics — WhatsApp Cloud API, phase 6B (approved manual Utility templates; V6A preserved).
// All data access uses the dedicated named database. Never add credentials here.
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue, Timestamp, AggregateField } = require('firebase-admin/firestore');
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
async function requireAdmin(req, res, checkRevoked = false) {
  const header = req.get('authorization') || '';
  if (!header.startsWith('Bearer ')) { fail(res, 401, 'AUTH_REQUIRED'); return null; }
  let user;
  try { user = await getAuth(app).verifyIdToken(header.slice(7), checkRevoked); }
  catch (error) {
    // V4 media access checks revocation; distinguish server/IAM errors.
    const invalid = ['auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled',
      'auth/user-not-found', 'auth/invalid-id-token', 'auth/argument-error', 'auth/invalid-argument'];
    if (checkRevoked && !invalid.includes(error?.code)) {
      fail(res, 503, 'MEDIA_AUTH_UNAVAILABLE'); return null;
    }
    fail(res, 401, 'INVALID_TOKEN'); return null;
  }
  const snap = await admins.doc(user.uid).get();
  if (!snap.exists || snap.get('enabled') !== true) {
    fail(res, 403, 'ADMIN_REQUIRED'); return null;
  }
  return user;
}

// Media bytes and access tokens are never stored in Firestore.
// Supported types and intentionally conservative size limits for phase 4.
const MEDIA_TYPES = Object.freeze({
  'image/jpeg': { ext: 'jpg', limit: 5 * 1024 * 1024 },
  'image/png': { ext: 'png', limit: 5 * 1024 * 1024 },
  'application/pdf': { ext: 'pdf', limit: 10 * 1024 * 1024 },
  'audio/ogg': { ext: 'ogg', limit: 10 * 1024 * 1024 },
  'audio/mpeg': { ext: 'mp3', limit: 10 * 1024 * 1024 },
  'audio/mp4': { ext: 'm4a', limit: 10 * 1024 * 1024 },
  'audio/aac': { ext: 'aac', limit: 10 * 1024 * 1024 },
  'video/mp4': { ext: 'mp4', limit: 10 * 1024 * 1024 },
});
const isMediaId = v => typeof v === 'string' && /^[0-9]{1,40}$/.test(v);
const isDocKey = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
function mediaType(v) {
  const mime = typeof v === 'string' ? v.split(';')[0].trim().toLowerCase() : '';
  return Object.hasOwn(MEDIA_TYPES, mime) ? mime : null;
}
function mediaFilename(value, mime) {
  const ext = MEDIA_TYPES[mime].ext;
  const baseName = typeof value === 'string'
    ? value.replace(/[^a-zA-Z0-9 ._-]/g, '_').replace(/\.[^.]*$/, '').replace(/^[ .]+|[ .]+$/g, '').slice(0, 100)
    : '';
  return (baseName || 'whatsapp-attachment') + '.' + ext;
}
function mediaDigest(v) {
  if (typeof v !== 'string') return null;
  if (/^[a-fA-F0-9]{64}$/.test(v)) return v.toLowerCase();
  if (/^[A-Za-z0-9+/]{43}=?$/.test(v)) {
    const b = Buffer.from(v, 'base64');
    if (b.length === 32) return b.toString('hex');
  }
  return null;
}
function mediaMatchesKind(kind, mime) {
  if (kind === 'image') return ['image/jpeg','image/png'].includes(mime);
  if (kind === 'document') return ['application/pdf','image/jpeg','image/png'].includes(mime);
  if (kind === 'audio') return ['audio/ogg','audio/mpeg','audio/mp4','audio/aac'].includes(mime);
  if (kind === 'video') return mime === 'video/mp4';
  return false;
}
function incomingMedia(m) {
  if (!['image', 'document', 'audio', 'video'].includes(m.type)) return null;
  const x = m[m.type];
  const mime = mediaType(x?.mime_type);
  if (!mime || !isMediaId(x?.id) || !mediaMatchesKind(m.type, mime)) return null;
  return { id: x.id, mime, filename: mediaFilename(x.filename, mime),
    sha256: mediaDigest(x.sha256), voice: m.type === 'audio' && x.voice === true,
    caption: typeof x.caption === 'string' ? x.caption.slice(0, 4096) : '' };
}
function isStoredMedia(x) {
  return !!x && isMediaId(x.id) && !!mediaType(x.mime) && x.mime === mediaType(x.mime);
}
function publicMedia(x) {
  if (!isStoredMedia(x)) return null;
  return { mime: x.mime, filename: mediaFilename(x.filename, x.mime), voice: x.voice === true,
    caption: typeof x.caption === 'string' ? x.caption.slice(0, 4096) : '' };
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
  const media = incomingMedia(m);
  const ref = conversations.doc(m.from);
  const message = ref.collection('messages').doc(hash(m.id));
  await db.runTransaction(async (tx) => {
    const [existing, conversation] = await Promise.all([tx.get(message), tx.get(ref)]);
    if (existing.exists) return; // Meta retries must not create duplicate messages.
    tx.create(message, {
      direction: 'incoming', messageId: m.id, type: kind, text: body,
      at: timestamp(ms), receivedAt: FieldValue.serverTimestamp(),
      ...(media ? { media } : {}),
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
        at: m.at.toMillis(), status: receipt?.get('status') || m.status || null,
        ...(['incoming','outgoing'].includes(m.direction) && mediaMatchesKind(m.type,m.media?.mime) && publicMedia(m.media) ? { media: publicMedia(m.media) } : {}) };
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
      const result = { unreadConversations: snap.data().count };
      // Optional notification signal: sum of deduplicated incoming watermarks.
      // Reading a chat does not change the signal. Legacy rows without a sequence
      // are ignored. Failure of the added query must not break the V5 badge.
      if (req.query?.signal === '1') {
        try {
          const signal = await conversations.aggregate({
            incomingTotal: AggregateField.sum('waIncomingSeq'),
          }).get();
          const total = signal.data().incomingTotal;
          if (isSeq(total)) result.incomingTotal = total;
        } catch { safeLog('whatsapp_notification_signal_unavailable'); }
      }
      return res.json(result);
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

// Never accept a media ID, URL, or filename from the browser. Resolve only
// from a verified webhook's stored message, scoped to the production phone ID.
function trustedMediaURL(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return null;
    if (!['lookaside.fbsbx.com', 'lookaside.facebook.com'].includes(u.hostname)) return null;
    if (!u.pathname.startsWith('/whatsapp_business/attachments/')) return null;
    return u.href;
  } catch { return null; }
}
function mediaError(status, code) {
  return Object.assign(new Error(code), { mediaStatus: status, mediaCode: code });
}
async function boundedBody(response, limit) {
  const declared = response.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) {
    await response.body?.cancel().catch(() => {});
    throw mediaError(413, 'MEDIA_TOO_LARGE');
  }
  if (!response.body) throw mediaError(502, 'MEDIA_UNAVAILABLE');
  const reader = response.body.getReader();
  let total = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) throw mediaError(413, 'MEDIA_TOO_LARGE');
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, total);
  } catch (e) {
    await reader.cancel().catch(() => {});
    throw e;
  } finally { reader.releaseLock(); }
}
function validMediaBytes(mime, bytes) {
  if (mime === 'image/jpeg') return bytes.length > 3 && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  if (mime === 'image/png') return bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (mime === 'application/pdf') return bytes.length > 5 && bytes.subarray(0,5).toString('ascii') === '%PDF-';
  if (mime === 'audio/ogg') return bytes.length > 32 && bytes.subarray(0,4).toString('ascii') === 'OggS'
    && bytes.subarray(0,512).includes(Buffer.from('OpusHead'));
  if (mime === 'audio/mpeg') return bytes.length > 3 && (bytes.subarray(0,3).toString('ascii') === 'ID3' ||
    (bytes[0] === 255 && (bytes[1] & 224) === 224));
  if (mime === 'audio/aac') return bytes.length > 7 && bytes[0] === 255 && (bytes[1] & 246) === 240;
  if (mime === 'audio/mp4' || mime === 'video/mp4') return bytes.length > 12 && bytes.subarray(4,8).toString('ascii') === 'ftyp';
  return false;
}
async function fetchMedia(stored) {
  const mime = stored.mime, limit = MEDIA_TYPES[mime].limit;
  const version = graphVersion.value(), phone = phoneId.value();
  if (!/^v\d+\.\d+$/.test(version) || !/^\d+$/.test(phone)) throw mediaError(503, 'CONFIG_REQUIRED');
  const token = accessToken.value();
  const headers = { Authorization: 'Bearer ' + token };
  for (let attempt = 0; attempt < 2; attempt++) {
    const meta = await fetch('https://graph.facebook.com/' + version + '/' + stored.id
      + '?phone_number_id=' + encodeURIComponent(phone),
      { headers, redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!meta.ok) {
      await meta.body?.cancel().catch(() => {});
      throw mediaError(meta.status === 404 ? 404 : 502, meta.status === 404 ? 'MEDIA_EXPIRED_OR_UNAVAILABLE' : 'MEDIA_UNAVAILABLE');
    }
    const rawMeta = await boundedBody(meta, 64 * 1024);
    let data;
    try { data = JSON.parse(rawMeta.toString('utf8')); } catch { throw mediaError(502, 'MEDIA_UNAVAILABLE'); }
    const url = trustedMediaURL(data.url);
    if (!url || String(data.id) !== stored.id || mediaType(data.mime_type) !== mime) throw mediaError(502, 'MEDIA_METADATA_MISMATCH');
    const size = Number(data.file_size);
    if (!Number.isSafeInteger(size) || size <= 0) throw mediaError(502, 'MEDIA_METADATA_MISMATCH');
    if (size > limit) throw mediaError(413, 'MEDIA_TOO_LARGE');
    const expected = mediaDigest(data.sha256);
    if (!expected || (stored.sha256 && !equals(stored.sha256, expected))) throw mediaError(502, 'MEDIA_INTEGRITY_FAILED');
    const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (response.status === 404 && attempt === 0) {
      await response.body?.cancel().catch(() => {});
      continue; // Fresh URL once, never blindly retry beyond this.
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw mediaError(response.status === 404 ? 404 : 502, response.status === 404 ? 'MEDIA_EXPIRED_OR_UNAVAILABLE' : 'MEDIA_UNAVAILABLE');
    }
    const actualMime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (actualMime !== mime && actualMime !== 'application/octet-stream') {
      await response.body?.cancel().catch(() => {});
      throw mediaError(415, 'MEDIA_TYPE_MISMATCH');
    }
    const bytes = await boundedBody(response, limit);
    if (bytes.length !== size || !validMediaBytes(mime, bytes) ||
        !equals(createHash('sha256').update(bytes).digest('hex'), expected)) {
      throw mediaError(502, 'MEDIA_INTEGRITY_FAILED');
    }
    return bytes;
  }
  throw mediaError(404, 'MEDIA_EXPIRED_OR_UNAVAILABLE');
}

exports.whatsappMedia = onRequest({ ...adminOptions, concurrency: 1, secrets: [accessToken] }, async (req, res) => {
  noCache(res);
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  if (req.method !== 'GET') return fail(res, 405, 'METHOD_NOT_ALLOWED');
  try {
    const user = await requireAdmin(req, res, true);
    if (!user) return;
    const { phone, message } = req.query;
    if (!isPhone(phone) || !isDocKey(message)) return fail(res, 400, 'INVALID_REQUEST');
    const snap = await conversations.doc(phone).collection('messages').doc(message).get();
    const record = snap.data();
    if (!snap.exists || !['incoming','outgoing'].includes(record.direction) || !isStoredMedia(record.media) || !mediaMatchesKind(record.type,record.media.mime)) {
      return fail(res, 404, 'MEDIA_NOT_FOUND');
    }
    const bytes = await fetchMedia(record.media);
    // Recheck operator membership before releasing sensitive bytes.
    const permission = await admins.doc(user.uid).get();
    if (!permission.exists || permission.get('enabled') !== true) return fail(res, 403, 'ADMIN_REQUIRED');
    res.set('Content-Type', record.media.mime);
    res.set('Content-Disposition', 'attachment; filename="' + mediaFilename(record.media.filename, record.media.mime) + '"');
    res.set('Content-Length', String(bytes.length));
    return res.status(200).send(bytes);
  } catch (e) {
    safeLog('whatsapp_media_failed');
    return fail(res, e.mediaStatus || 502, e.mediaCode || 'MEDIA_UNAVAILABLE');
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

// V5 attachment replies: accept only bounded JPEG/PNG/PDF bytes from a
// verified operator. Never accept a client-supplied Meta URL or media ID.
const SEND_MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'application/pdf']);
function decodeUpload(value, mime) {
  const limit = MEDIA_TYPES[mime].limit;
  if (typeof value !== 'string' || value.length === 0 || value.length > 4 * Math.ceil(limit / 3) ||
      value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw mediaError(400, 'INVALID_MEDIA_DATA');
  }
  const bytes = Buffer.from(value, 'base64');
  if (!bytes.length || bytes.length > limit) throw mediaError(413, 'MEDIA_TOO_LARGE');
  if (bytes.toString('base64') !== value || !validMediaBytes(mime, bytes)) throw mediaError(415, 'MEDIA_TYPE_MISMATCH');
  return bytes;
}
function sendEligibility(c) {
  if (!c.exists || c.get('optedOut') === true) return 'NOT_CONTACTABLE';
  const last = c.get('lastIncomingAt')?.toMillis() || 0;
  if (!last || Date.now() >= last + 24 * 60 * 60 * 1000) return 'WINDOW_CLOSED';
  return null;
}
async function metaJSON(response) {
  const bytes = await boundedBody(response, 64 * 1024);
  return JSON.parse(bytes.toString('utf8'));
}
exports.whatsappSendMedia = onRequest({ ...adminOptions, memory: '512MiB', concurrency: 1, secrets: [accessToken] }, async (req, res) => {
  noCache(res);
  if (req.method !== 'POST') return fail(res, 405, 'METHOD_NOT_ALLOWED');
  let attempt = null, sendStarted = false;
  try {
    const user = await requireAdmin(req, res, true);
    if (!user) return;
    const { phone, requestId, mime, filename, caption = '', base64 } = req.body || {};
    if (!isPhone(phone) || typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(requestId)
        || !SEND_MEDIA_TYPES.has(mime) || typeof filename !== 'string' || filename.length > 250
        || typeof caption !== 'string' || caption.length > 1024) return fail(res, 400, 'INVALID_REQUEST');
    const version = graphVersion.value(), productionPhone = phoneId.value();
    if (!/^v\d+\.\d+$/.test(version) || !/^\d+$/.test(productionPhone)) return fail(res, 503, 'CONFIG_REQUIRED');
    const bytes = decodeUpload(base64, mime);
    const name = mediaFilename(filename, mime);
    const text = caption.trim();
    const kind = mime === 'application/pdf' ? 'document' : 'image';
    const digest = createHash('sha256').update(bytes).digest('hex');
    const fingerprint = hash(JSON.stringify(['media-v5', phone, mime, name, text, digest]));
    const ref = conversations.doc(phone), attemptRef = ref.collection('send_requests').doc(hash(requestId));
    const decision = await db.runTransaction(async tx => {
      const [permission,c,prior] = await Promise.all([tx.get(admins.doc(user.uid)),tx.get(ref),tx.get(attemptRef)]);
      if (!permission.exists || permission.get('enabled') !== true) return { denied: 'ADMIN_REQUIRED', code: 403 };
      if (prior.exists) return { duplicate:true, same:prior.get('fingerprint')===fingerprint, status:prior.get('status') };
      const denied = sendEligibility(c);
      if (denied) return {denied, code:409};
      tx.create(attemptRef,{fingerprint,operatorUid:user.uid,status:'pending',at:FieldValue.serverTimestamp()});
      return {ready:true};
    });
    if (decision.denied) return fail(res,decision.code,decision.denied);
    if (decision.duplicate) {
      if (!decision.same) return fail(res,409,'REQUEST_ID_REUSED');
      return res.status(decision.status==='accepted'?200:409).json({duplicate:true,status:decision.status});
    }
    attempt=attemptRef;
    const endpoint='https://graph.facebook.com/'+version+'/'+productionPhone;
    const headers={Authorization:'Bearer '+accessToken.value()};
    // First upload bytes to Meta; no WhatsApp message is sent in this call.
    const form=new FormData();
    form.append('messaging_product','whatsapp');
    form.append('type',mime);
    form.append('file',new Blob([bytes],{type:mime}),name);
    let mediaId;
    try {
      const upload=await fetch(endpoint+'/media',{method:'POST',headers,body:form,redirect:'error',signal:AbortSignal.timeout(15000)});
      const data=await metaJSON(upload);
      if (!upload.ok || !isMediaId(data?.id)) throw Error('UPLOAD_FAILED');
      mediaId=data.id;
    } catch {
      await attempt.update({status:'rejected'});
      return fail(res,502,'MEDIA_UPLOAD_FAILED');
    }
    // Recheck permission and the 24-hour window immediately before sending.
    const [permission,c]=await Promise.all([admins.doc(user.uid).get(),ref.get()]);
    if (!permission.exists || permission.get('enabled')!==true) {
      await attempt.update({status:'rejected'});return fail(res,403,'ADMIN_REQUIRED');
    }
    const denied=sendEligibility(c);
    if (denied) { await attempt.update({status:'rejected'}); return fail(res,409,denied); }
    const attachment={id:mediaId,...(text?{caption:text}:{}),...(kind==='document'?{filename:name}:{})};
    let response,payload;
    sendStarted=true;
    try {
      response=await fetch(endpoint+'/messages',{
        method:'POST',headers:{...headers,'Content-Type':'application/json'},
        body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:phone,type:kind,[kind]:attachment}),
        redirect:'error',signal:AbortSignal.timeout(15000)
      });
      payload=await metaJSON(response);
    } catch {
      await attempt.update({status:'unknown'});
      return fail(res,502,'SEND_OUTCOME_UNKNOWN');
    }
    const id=payload?.messages?.[0]?.id;
    if (!response.ok || !isMessageId(id)) {
      const rejection=response.status>=400&&response.status<500&&response.status!==408&&response.status!==429;
      await attempt.update({status:rejection?'rejected':'unknown'});
      return fail(res,502,rejection?'META_REJECTED':'SEND_OUTCOME_UNKNOWN');
    }
    const now=Timestamp.now();
    // Meta may transform an uploaded image. Verify its eventual download against
    // Meta's authenticated metadata hash, rather than assuming identical bytes.
    const media={id:mediaId,mime,filename:name,caption:text,sha256:null};
    await db.runTransaction(async tx=>{
      const latest=await tx.get(ref);
      tx.set(ref.collection('messages').doc(hash(id)),{messageId:id,direction:'outgoing',type:kind,text:'',
        status:'accepted',at:now,operatorUid:user.uid,media});
      if (now.toMillis()>=(latest.get('lastActivityAt')?.toMillis()||0)) tx.update(ref,{lastActivityAt:now});
      tx.update(attempt,{status:'accepted',messageId:id});
    });
    return res.json({status:'accepted',messageId:id});
  } catch(e) {
    // A failure after the message call is ambiguous: do not automatically resend.
    if (attempt) { try { await attempt.update({status:sendStarted?'unknown':'rejected'}); } catch {} }
    safeLog('whatsapp_send_media_failed');
    return fail(res,sendStarted?502:(e.mediaStatus||503),sendStarted?'SEND_OUTCOME_UNKNOWN':(e.mediaCode||'MEDIA_SEND_UNAVAILABLE'));
  }
});

// V6B approved English (en) Utility templates, static login CTA.
// Keep the server and local preview catalogue in sync with approved Meta settings.
const TEMPLATE_URL = 'https://bhavyadiagnostics.com/patient_dashboard/patient_dashboard.html';
const TEMPLATE_LANGUAGE = 'en';
const TEMPLATES = Object.freeze({
  booking_confirmed: {title:'Booking Confirmed',button:'View Booking',fields:['name','booking','date','collection'],body:'Dear {{1}},\n\nYour booking with Bhavya Diagnostics has been successfully confirmed.\n\nBooking ID: {{2}}\nBooking Date: {{3}}\nSample Collection Date And Time : {{4}}\n\nYou can view your booking details by logging in to your patient account.\n\nFor any assistance regarding your booking, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.'},
  payment_confirmed: {title:'Payment Received',button:'View Booking',fields:['name','booking','amount','paymentAt','mode'],body:'Dear {{1}},\n\nWe have successfully received your payment for your booking with Bhavya Diagnostics.\n\nBooking ID: {{2}}\nAmount Paid: Rs. {{3}}\nPayment Date & Time: {{4}}\nPayment Mode: {{5}}\nPayment Status: Successful\n\nYou can view your booking and payment details by logging in to your patient account.\n\nFor any assistance regarding your payment, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.'},
  sample_collected: {title:'Sample Collection Confirmed',button:'Track Booking',fields:['name','booking','collection'],body:'Dear {{1}},\n\nYour sample has been successfully collected by Bhavya Diagnostics.\n\nBooking ID: {{2}}\nSample Collection Date & Time: {{3}}\n\nWe will notify you once your report is ready.\n\nYou can check your booking status by logging in to your patient account.\n\nFor any assistance, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.'},
  report_ready: {title:'Your Report Is Ready',button:'View Report',fields:['name','booking'],body:'Dear {{1}},\n\nYour report from Bhavya Diagnostics is now available.\n\nBooking ID: {{2}}\n\nYou can securely view and download your report by logging in to your patient account.\n\nPlease click the button below to access your report.\n\nFor any assistance regarding your report, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.'},
  appointment_reminder: {title:'Appointment Reminder',button:'View Appointment',fields:['name','booking','appointment','collectionType'],body:'Dear {{1}},\n\nThis is a friendly reminder about your upcoming appointment with Bhavya Diagnostics.\n\nBooking ID: {{2}}\nAppointment Date & Time: {{3}}\nCollection Type: {{4}}\n\nPlease be available at your scheduled appointment time.\n\nYou can view your appointment details by logging in to your patient account.\n\nIf you need any assistance or wish to reschedule your appointment, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.'}
});
const TEMPLATE_FIELDS = Object.freeze({
  name:{label:'Patient name',type:'text',max:100},booking:{label:'Booking ID',type:'text',max:40},
  date:{label:'Booking date (IST)',type:'date'},
  collection:{label:'Sample collection date and time (IST)',type:'datetime-local'},
  amount:{label:'Amount paid (INR)',type:'text',max:12},
  paymentAt:{label:'Payment date and time (IST)',type:'datetime-local'},
  mode:{label:'Payment mode',options:['UPI','Cash','Card','Bank Transfer','Wallet','Other']},
  appointment:{label:'Appointment date and time (IST)',type:'datetime-local'},
  collectionType:{label:'Collection type',options:['Home Collection','Centre Visit']}
});
function templateDate(value,withTime){
  const m=(withTime?/^(20\d\d)-(\d\d)-(\d\d)T(\d\d):(\d\d)$/:/^(20\d\d)-(\d\d)-(\d\d)$/).exec(value);
  if(!m)return null;
  const [,y,mo,d,h='00',min='00']=m;
  const year=Number(y),month=Number(mo),day=Number(d),hour=Number(h);
  const dt=new Date(Date.UTC(year,month-1,day,hour,Number(min)));
  if(dt.getUTCFullYear()!==year||dt.getUTCMonth()!==month-1||dt.getUTCDate()!==day||hour>23||Number(min)>59)return null;
  const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
  return day+' '+months[month-1]+' '+year+(withTime?', '+(hour%12||12)+':'+min+' '+(hour<12?'AM':'PM'):'');
}
function templateParams(name,values){
  if(typeof name!=='string'||!Object.hasOwn(TEMPLATES,name)||!Array.isArray(values))return null;
  const spec=TEMPLATES[name];if(values.length!==spec.fields.length)return null;
  const result=[];
  for(let i=0;i<values.length;i++){
    if(typeof values[i]!=='string'||values[i].length>120)return null;
    const v=values[i].trim(),field=spec.fields[i],def=TEMPLATE_FIELDS[field];
    let formatted=null;
    if(field==='name'&&v.length<=100&&/^[\p{L}\p{M}][\p{L}\p{M} .’'-]*$/u.test(v))formatted=v.replace(/ +/g,' ');
    if(field==='booking'&&/^ORD-[A-Za-z0-9-]{1,35}$/i.test(v))formatted=v.toUpperCase();
    if(field==='amount'&&/^\d{1,8}(?:\.\d{1,2})?$/.test(v)&&Number(v)>0)formatted=String(Number(v));
    if(def.type==='date'||def.type==='datetime-local')formatted=templateDate(v,def.type==='datetime-local');
    if(def.options?.includes(v))formatted=v;
    if(formatted===null)return null;
    result.push(formatted);
  }
  return result;
}
function templatePreview(name,params){
  const spec=TEMPLATES[name];
  return spec.title+'\n\n'+spec.body.replace(/\{\{(\d+)\}\}/g,(_,i)=>params[Number(i)-1])+'\n\nBhavya Diagnostics | Bahadurgarh\n['+spec.button+']';
}


// Manual approved-template sending only, including outside the service window.
// Recipient must already exist in the dedicated inbox. No booking writes, bulk
// send, arbitrary body, URL, template name, language or client Meta credentials.
exports.whatsappSendTemplate = onRequest({...adminOptions,secrets:[accessToken]},async (req,res)=>{
  noCache(res);
  if(req.method!=='POST')return fail(res,405,'METHOD_NOT_ALLOWED');
  let attempt=null,sendStarted=false;
  try{
    const user=await requireAdmin(req,res,true);if(!user)return;
    const {phone,template,values,consentConfirmed}=req.body||{};
    const params=templateParams(template,values);
    if(!isPhone(phone)||!params)return fail(res,400,'INVALID_TEMPLATE');
    if(consentConfirmed!==true)return fail(res,400,'CONSENT_REQUIRED');
    const version=graphVersion.value(),productionPhone=phoneId.value();
    if(!/^v\d+\.\d+$/.test(version)||!/^\d+$/.test(productionPhone))return fail(res,503,'CONFIG_REQUIRED');
    const ref=conversations.doc(phone);
    // Persistent exact-content dedup, including across tabs and browser reloads.
    // An ambiguous attempt remains blocked; only explicit retry after known
    // rejection is allowed. No automatic retry and no arbitrary reset endpoint.
    const key=hash(JSON.stringify(['template-v6b',phone,template,params]));
    const attemptRef=ref.collection('send_requests').doc(key);
    const decision=await db.runTransaction(async tx=>{
      const [permission,c,prior,pref]=await Promise.all([tx.get(admins.doc(user.uid)),tx.get(ref),tx.get(attemptRef),tx.get(waConsents.doc(phone))]);
      if(pref.exists && pref.get('enabled')===false)return {error:'NOT_CONTACTABLE',code:409};
      if(!permission.exists||permission.get('enabled')!==true)return {error:'ADMIN_REQUIRED',code:403};
      if(!c.exists||c.get('optedOut')===true)return {error:'NOT_CONTACTABLE',code:409};
      if(prior.exists&&prior.get('status')!=='rejected')return {duplicate:true,status:prior.get('status')};
      tx.set(attemptRef,{fingerprint:key,operatorUid:user.uid,consentAttested:true,status:'pending',at:FieldValue.serverTimestamp()});
      return {ready:true};
    });
    if(decision.error)return fail(res,decision.code,decision.error);
    if(decision.duplicate){
      if(decision.status==='accepted')return res.json({status:'accepted',duplicate:true});
      return fail(res,409,'TEMPLATE_OUTCOME_UNKNOWN');
    }
    attempt=attemptRef;
    const [permission,c,pref]=await Promise.all([admins.doc(user.uid).get(),ref.get(),waConsents.doc(phone).get()]);
    if(pref.exists && pref.get('enabled')===false){await attempt.update({status:'rejected'});return fail(res,409,'NOT_CONTACTABLE');}
    if(!permission.exists||permission.get('enabled')!==true){await attempt.update({status:'rejected'});return fail(res,403,'ADMIN_REQUIRED');}
    if(!c.exists||c.get('optedOut')===true){await attempt.update({status:'rejected'});return fail(res,409,'NOT_CONTACTABLE');}
    let response,payload;
    sendStarted=true;
    try{
      response=await fetch('https://graph.facebook.com/'+version+'/'+productionPhone+'/messages',{
        method:'POST',redirect:'error',headers:{Authorization:'Bearer '+accessToken.value(),'Content-Type':'application/json'},
        body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:phone,type:'template',
          template:{name:template,language:{code:TEMPLATE_LANGUAGE},components:[{type:'body',parameters:params.map(text=>({type:'text',text}))}]}}),
        signal:AbortSignal.timeout(15000)
      });
      payload=await metaJSON(response);
    }catch{
      await attempt.update({status:'unknown'});return fail(res,502,'SEND_OUTCOME_UNKNOWN');
    }
    const id=payload?.messages?.[0]?.id;
    if(!response.ok||!isMessageId(id)){
      const rejected=response.status>=400&&response.status<500&&response.status!==408&&response.status!==429;
      await attempt.update({status:rejected?'rejected':'unknown'});
      return fail(res,502,rejected?'META_REJECTED':'SEND_OUTCOME_UNKNOWN');
    }
    const now=Timestamp.now();
    await db.runTransaction(async tx=>{
      const latest=await tx.get(ref);
      tx.set(ref.collection('messages').doc(hash(id)),{messageId:id,direction:'outgoing',type:'template',text:templatePreview(template,params),
        status:'accepted',at:now,operatorUid:user.uid,templateName:template});
      if(now.toMillis()>=(latest.get('lastActivityAt')?.toMillis()||0))tx.update(ref,{lastActivityAt:now});
      tx.update(attempt,{status:'accepted',messageId:id});
    });
    return res.json({status:'accepted',messageId:id});
  }catch{
    if(attempt)try{await attempt.update({status:sendStarted?'unknown':'rejected'});}catch{}
    safeLog('whatsapp_send_template_failed');
    return fail(res,sendStarted?502:503,sendStarted?'SEND_OUTCOME_UNKNOWN':'TEMPLATE_UNAVAILABLE');
  }
});


// V7A: verified consent + one booking-confirmation notification per order.
// The default database is read ONLY as the authenticated operator via Firestore REST.
// Automatic sends remain off until the dedicated settings document explicitly enables them.
const waConsents = db.collection('whatsapp_consents');
const waAutoSettings = db.collection('whatsapp_settings').doc('automation');
const waAutoEvents = db.collection('whatsapp_automation');
const indianPhone = value => {
  const v = typeof value === 'string' ? value.trim() : '';
  if (/^[6-9]\d{9}$/.test(v)) return '91'+v;
  if (/^\+?91[6-9]\d{9}$/.test(v)) return v.replace(/^\+/, '');
  return null;
};
exports.whatsappConsent = onRequest(adminOptions, async (req,res) => {
  noCache(res);
  if (!['GET','POST'].includes(req.method)) return fail(res,405,'METHOD_NOT_ALLOWED');
  try {
    const header = req.get('authorization') || '';
    if (!header.startsWith('Bearer ')) return fail(res,401,'AUTH_REQUIRED');
    let user;
    try { user = await getAuth(app).verifyIdToken(header.slice(7),true); }
    catch { return fail(res,401,'INVALID_TOKEN'); }
    const phone = indianPhone(user.phone_number);
    if (!phone) return fail(res,403,'VERIFIED_PHONE_REQUIRED');
    const pref = waConsents.doc(phone), contact = conversations.doc(phone);
    if (req.method==='POST') {
      if (typeof req.body?.enabled !== 'boolean') return fail(res,400,'INVALID_PREFERENCE');
      const enabled = req.body.enabled;
      const result = await db.runTransaction(async tx => {
        const c = await tx.get(contact);
        if (enabled && c.get('optedOut')===true) return false;
        tx.set(pref,{uid:user.uid,enabled,policyVersion:'booking-updates-v7a',updatedAt:FieldValue.serverTimestamp()});
        return true;
      });
      if (!result) return fail(res,409,'WHATSAPP_STOP_ACTIVE');
    }
    const [p,c] = await Promise.all([pref.get(),contact.get()]);
    return res.json({enabled:p.get('uid')===user.uid && p.get('enabled')===true && c.get('optedOut')!==true,
      stopped:c.get('optedOut')===true});
  } catch { safeLog('whatsapp_consent_unavailable'); return fail(res,503,'CONSENT_UNAVAILABLE'); }
});
async function readBookingV7A(req,orderId) {
  const url = new URL('https://firestore.googleapis.com/v1/projects/bhavya-care/databases/(default)/documents/bookings/'+encodeURIComponent(orderId));
  const fields = ['order_id','uid','mobile','patient_name','status','created_at','confirmed_at','booked_by_admin','whatsapp_updates_requested','collection_date','collection_time'];
  for (const field of fields) url.searchParams.append('mask.fieldPaths',field);
  const r = await fetch(url,{headers:{Authorization:req.get('authorization')},redirect:'error',signal:AbortSignal.timeout(8000)});
  if (r.status===404) return null;
  if (!r.ok) throw new Error('BOOKING_READ_UNAVAILABLE');
  const f=(await r.json()).fields || {};
  const data={};
  for (const k of fields) data[k]=f[k]?.stringValue ?? f[k]?.booleanValue ?? f[k]?.timestampValue ?? null;
  return data;
}
function bookingAutoDataV7A(b,orderId) {
  if (!b || b.order_id!==orderId || b.status!=='Confirmed' || !b.uid ||
      !(b.whatsapp_updates_requested===true || b.booked_by_admin===true)) return null;
  const phone=indianPhone(b.mobile);
  const eventAt=Date.parse(b.confirmed_at || (b.booked_by_admin===true?b.created_at:''));
  const bookingAt=Date.parse(b.created_at);
  if (!phone || !Number.isFinite(eventAt) || !Number.isFinite(bookingAt) ||
      eventAt>Date.now()+30000 || Date.now()-eventAt>5*60*1000) return null;
  const m=/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(b.collection_time || '');
  if (!m || +m[1]<1 || +m[1]>12 || +m[2]>59) return null;
  const time=String(+m[1]%12+(m[3].toUpperCase()==='PM'?12:0)).padStart(2,'0')+':'+m[2];
  const day=new Date(bookingAt+330*60000).toISOString().slice(0,10);
  const params=templateParams('booking_confirmed',[b.patient_name,orderId,day,b.collection_date+'T'+time]);
  return params?{phone,uid:b.uid,eventAt,params}:null;
}
function autoAllowsV7A(settings,pref,c,booking,identifier) {
  return settings.get('bookingConfirmationEnabled')===true &&
    // Test-only until owner explicitly enables production, with a verified test number.
    (settings.get('productionEnabled')===true || settings.get('testPhone')===booking.phone) &&
    pref.get('uid')===booking.uid && pref.get('enabled')===true &&
    c.get('optedOut')!==true && identifier.get('enabled')===true;
}
exports.whatsappAutoConfirmBooking=onRequest({...adminOptions,secrets:[accessToken]},async(req,res)=>{
  noCache(res);
  if(req.method!=='POST') return fail(res,405,'METHOD_NOT_ALLOWED');
  let reservation=null, sendStarted=false;
  const skip=reason=>res.json({status:'skipped',reason});
  const finish=async status=>{
    if(!reservation)return;
    await db.runTransaction(async tx=>{
      tx.update(reservation.event,{status});
      tx.update(reservation.attempt,{status});
    });
  };
  try{
    const user=await requireAdmin(req,res,true);if(!user)return;
    const orderId=req.body?.orderId;
    if(typeof orderId!=='string'||!/^ORD-[A-Z0-9-]{1,35}$/.test(orderId))return skip('UNSUPPORTED_BOOKING');
    const settings=await waAutoSettings.get();
    if(settings.get('bookingConfirmationEnabled')!==true)return skip('AUTOMATION_OFF');
    const booking=bookingAutoDataV7A(await readBookingV7A(req,orderId),orderId);
    if(!booking)return skip('BOOKING_NOT_ELIGIBLE');
    const {phone,params}=booking;
    const version=graphVersion.value(), productionPhone=phoneId.value();
    if(!/^v\d+\.\d+$/.test(version)||!/^\d+$/.test(productionPhone))return fail(res,503,'CONFIG_REQUIRED');
    const ref=conversations.doc(phone), pref=waConsents.doc(phone), permission=admins.doc(user.uid);
    const event=waAutoEvents.doc(hash('booking-confirmed-v7a:'+orderId));
    const key=hash(JSON.stringify(['template-v6b',phone,'booking_confirmed',params]));
    const attempt=ref.collection('send_requests').doc(key);
    const decision=await db.runTransaction(async tx=>{
      const [s,p,c,a,prior,exact]=await Promise.all([waAutoSettings,pref,ref,permission,event,attempt].map(d=>tx.get(d)));
      if(!autoAllowsV7A(s,p,c,booking,a))return 'NO_CONSENT_OR_DISABLED';
      if(prior.exists)return 'ALREADY_ATTEMPTED';
      if(exact.exists && exact.get('status')!=='rejected')return 'EXISTING_TEMPLATE_ATTEMPT';
      tx.set(event,{status:'pending',createdAt:FieldValue.serverTimestamp(),fingerprint:key});
      tx.set(attempt,{status:'pending',operatorUid:user.uid,fingerprint:key,consentAttested:true,at:FieldValue.serverTimestamp()});
      return 'READY';
    });
    if(decision!=='READY')return skip(decision);
    reservation={event,attempt};
    const current=bookingAutoDataV7A(await readBookingV7A(req,orderId),orderId);
    const [s,p,c,a]=await Promise.all([waAutoSettings,pref,ref,permission].map(d=>d.get()));
    if(!current || JSON.stringify(current)!==JSON.stringify(booking) || !autoAllowsV7A(s,p,c,booking,a)){
      await finish('rejected');return skip('BOOKING_OR_CONSENT_CHANGED');
    }
    sendStarted=true;
    const response=await fetch('https://graph.facebook.com/'+version+'/'+productionPhone+'/messages',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+accessToken.value(),'Content-Type':'application/json'},
      body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:phone,type:'template',
        template:{name:'booking_confirmed',language:{code:TEMPLATE_LANGUAGE},components:[{type:'body',parameters:params.map(text=>({type:'text',text}))}]}})
    });
    const payload=await metaJSON(response), id=payload?.messages?.[0]?.id;
    if(!response.ok || !isMessageId(id)){
      const rejected=response.status>=400&&response.status<500&&response.status!==408&&response.status!==429;
      await finish(rejected?'rejected':'unknown');
      return fail(res,502,rejected?'META_REJECTED':'SEND_OUTCOME_UNKNOWN');
    }
    const now=Timestamp.now();
    await db.runTransaction(async tx=>{
      const latest=await tx.get(ref);
      tx.set(ref.collection('messages').doc(hash(id)),{messageId:id,direction:'outgoing',type:'template',
        text:templatePreview('booking_confirmed',params),status:'accepted',at:now,operatorUid:user.uid,templateName:'booking_confirmed',automatic:true});
      const patch={phone};
      if(!latest.exists){patch.waIncomingSeq=0;patch.waReadSeq=0;patch.waUnreadCount=0;}
      if(now.toMillis()>=(latest.get('lastActivityAt')?.toMillis()||0))patch.lastActivityAt=now;
      tx.set(ref,patch,{merge:true});
      tx.update(attempt,{status:'accepted',messageId:id});
      tx.update(event,{status:'accepted',messageId:id});
    });
    return res.json({status:'accepted'});
  } catch{
    if(reservation)try{await finish(sendStarted?'unknown':'rejected');}catch{}
    safeLog('whatsapp_auto_booking_unavailable');
    return fail(res,sendStarted?502:503,sendStarted?'SEND_OUTCOME_UNKNOWN':'AUTOMATION_UNAVAILABLE');
  }
});
