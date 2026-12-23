'use strict';

// Bhavya Diagnostics — WhatsApp Cloud API, phase 6B (approved manual Utility templates; V6A preserved).
// All data access uses the dedicated named database. Never add credentials here.
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue, Timestamp, AggregateField } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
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

// =======================================================
// V8: INSTANT BACKGROUND FCM PUSH TO ALL ACTIVE STAFF
// =======================================================
const waPushDefaultDb = getFirestore(app);

function waFormatPushPreview(m) {
  const type = String(m?.type || 'text').toLowerCase();
  let txt = '';
  if (type === 'text') txt = String(m?.text?.body || '').trim();
  else if (type === 'image') txt = m?.image?.caption ? ('📷 ' + String(m.image.caption).trim()) : '📷 Photo / Prescription received';
  else if (type === 'document') txt = m?.document?.filename ? ('📄 ' + String(m.document.filename).trim()) : '📄 Document / PDF received';
  else if (type === 'audio') txt = '🎤 Voice message received';
  else if (type === 'video') txt = m?.video?.caption ? ('🎥 ' + String(m.video.caption).trim()) : '🎥 Video received';
  else if (type === 'button') txt = String(m?.button?.text || '').trim();
  else if (type === 'interactive') txt = String(m?.interactive?.button_reply?.title || m?.interactive?.list_reply?.title || '').trim();
  if (!txt) txt = 'New WhatsApp message received';
  return txt.replace(/\s+/g, ' ').slice(0, 140);
}

function waResolveSenderLabel(phone, contacts) {
  const arr = Array.isArray(contacts) ? contacts : [];
  const hit = arr.find(c => String(c?.wa_id || '') === phone);
  const name = String(hit?.profile?.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const local10 = phone.startsWith('91') && phone.length === 12 ? phone.slice(2) : phone;
  return name ? `${name} (${local10})` : `+${phone}`;
}

async function waNotifyActiveStaffIncoming(m, contacts) {
  try {
    const phone = String(m && m.from ? m.from : '').trim();
    const msgId = String(m && m.id ? m.id : '').trim();
    if (!isPhone(phone) || !isMessageId(msgId)) return;

    // Atomic deduplication so Meta webhook retries never send duplicate alerts
    try {
      await db.collection('whatsapp_push_events').doc(hash(msgId)).create({
        phone,
        at: FieldValue.serverTimestamp(),
      });
    } catch (e) {
      if ((e && e.code === 6) || /ALREADY_EXISTS/i.test(String((e && e.message) || ''))) return;
      throw e;
    }

    const [tokSnap, roleSnap, waAdmSnap, setSnap] = await Promise.all([
      waPushDefaultDb.collection('admin_fcm_tokens').limit(150).get(),
      waPushDefaultDb.collection('admin_roles').limit(100).get().catch(() => null),
      admins.limit(100).get().catch(() => null),
      waPushDefaultDb.collection('settings').doc('admin_alert_settings').get().catch(() => null),
    ]);

    const cfg = (setSnap && setSnap.exists) ? (setSnap.data() || {}) : {};
    if (cfg.enabled === false) return;
    if (cfg.actors && cfg.actors.patient === false) return;
    if (cfg.activities && cfg.activities.whatsapp_incoming === false) return;

    const superEmails = new Set([
      'admin@bhavyadiagnostics.com',
      'contact@bhavyadiagnostics.com',
      'diagnosticsbhavya@gmail.com',
    ]);
    const allowedEmails = new Set(superEmails);
    const inactiveEmails = new Set();

    if (roleSnap && Array.isArray(roleSnap.docs)) {
      for (const d of roleSnap.docs) {
        const em = String(d.id || d.get('email') || '').toLowerCase().trim();
        if (!em) continue;
        const st = String(d.get('status') || 'active').toLowerCase().trim();
        const role = String(d.get('role') || '').toLowerCase().trim();
        const waOk = role === 'super_admin' || d.get('whatsapp_manage') === true;
        if (st === 'inactive') {
          if (!superEmails.has(em)) {
            inactiveEmails.add(em);
            allowedEmails.delete(em);
          }
        } else if (waOk) {
          allowedEmails.add(em);
        }
      }
    }

    const waAdminUids = [];
    if (waAdmSnap && Array.isArray(waAdmSnap.docs)) {
      for (const d of waAdmSnap.docs) {
        if (d.get('enabled') !== true) continue;
        const em = String(d.get('email') || '').toLowerCase().trim();
        if (em) allowedEmails.add(em);
        else if (d.id) waAdminUids.push(String(d.id));
      }
    }
    if (waAdminUids.length > 0) {
      try {
        const resp = await getAuth(app).getUsers(waAdminUids.slice(0, 100).map((uid) => ({ uid })));
        for (const u of (resp.users || [])) {
          const em = String(u.email || '').toLowerCase().trim();
          if (em && !inactiveEmails.has(em)) allowedEmails.add(em);
        }
      } catch {}
    }

    const tokenSet = new Set();
    for (const d of ((tokSnap && tokSnap.docs) || [])) {
      const data = d.data() || {};
      const st = String(data.status || 'active').toLowerCase().trim();
      const email = String(data.email || '').toLowerCase().trim();
      const role = String(data.role || '').toLowerCase().trim();
      const tok = typeof data.token === 'string' ? data.token.trim() : '';
      if (st !== 'active' || !tok || tok.length < 20) continue;
      if (email && inactiveEmails.has(email)) continue;
      if (email ? !allowedEmails.has(email) : role !== 'super_admin') continue;
      tokenSet.add(tok);
    }

    const tokens = Array.from(tokenSet);
    if (tokens.length === 0) return;

    const title = 'By Patient: WhatsApp from ' + waResolveSenderLabel(phone, contacts);
    const body = waFormatPushPreview(m);
    const targetPath = '/wa_desk.html?phone=' + encodeURIComponent(phone);

    await getMessaging(app).sendEachForMulticast({
      tokens,
      data: {
        title,
        body,
        url: targetPath,
        tag: 'wa_' + phone,
        type: 'whatsapp_incoming',
        audience: 'admin',
        actor: 'patient',
        phone,
      },
      webpush: {
        headers: { Urgency: 'high', TTL: '86400' },
        fcmOptions: { link: 'https://bhavyadiagnostics.com' + targetPath },
      },
    });
  } catch {
    safeLog('whatsapp_push_notify_failed');
  }
}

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
async function v7bReadStaffDocViaCaller(authHeader, email) {
  const em = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!em || !em.includes('@')) return null;
  const url = 'https://firestore.googleapis.com/v1/projects/bhavya-care/databases/(default)/documents/admin_roles/' + encodeURIComponent(em);
  const r = await fetch(url, { headers: { Authorization: authHeader }, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (r.status === 404) {
    return V7B_FALLBACK_SUPER_ADMINS.has(em) ? { role: 'super_admin', whatsappManage: true, name: 'Super Admin' } : null;
  }
  if (!r.ok) throw new Error('ROLE_READ_UNAVAILABLE');
  const f = (await r.json()).fields || {};
  const st = String(f.status?.stringValue || 'active').toLowerCase().trim();
  const role = String(f.role?.stringValue || '').trim();
  if (st === 'inactive' || !role) return null;
  const whatsappManage = role === 'super_admin' || f.whatsapp_manage?.booleanValue === true;
  const staffName = String(f.name?.stringValue || '').trim().slice(0, 60);
  return { role, whatsappManage, name: staffName };
}

async function recheckAdminPermissionDoc(user) {
  try {
    const snap = await admins.doc(user.uid).get();
    if (snap.exists && snap.get('enabled') === true) return snap;
    if (user && user._authHeader && user.email) {
      const info = await v7bReadStaffDocViaCaller(user._authHeader, user.email);
      if (info && info.whatsappManage === true) {
        return { exists: true, get: (k) => k === 'enabled' };
      }
    }
  } catch {}
  return { exists: false, get: () => null };
}


const WA_FALLBACK_NAMES = new Map([
  ['admin@bhavyadiagnostics.com', 'Super Admin'],
  ['contact@bhavyadiagnostics.com', 'Super Admin'],
  ['diagnosticsbhavya@gmail.com', 'Super Admin'],
]);
const waUidNameCache = new Map();
function waResolveStaffName(user, hintName) {
  const direct = typeof hintName === 'string' ? hintName.trim() : '';
  if (direct) return direct.slice(0, 60);
  const cached = typeof user?._waStaffName === 'string' ? user._waStaffName.trim() : '';
  if (cached) return cached.slice(0, 60);
  const tokenName = typeof user?.name === 'string' ? user.name.trim() : '';
  if (tokenName) return tokenName.slice(0, 60);
  const em = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (em && WA_FALLBACK_NAMES.has(em)) return WA_FALLBACK_NAMES.get(em);
  if (em && em.includes('@')) return em.split('@')[0].slice(0, 40);
  return 'Staff';
}
async function waLookupLegacyUidNames(uidList) {
  const now = Date.now();
  const missing = [];
  for (const uid of uidList) {
    const c = waUidNameCache.get(uid);
    if (!c || (now - c.at > 10 * 60 * 1000)) missing.push(uid);
  }
  if (missing.length > 0) {
    try {
      const resp = await getAuth(app).getUsers(missing.slice(0, 100).map((uid) => ({ uid })));
      for (const u of (resp.users || [])) {
        const lbl = waResolveStaffName({ email: u.email, name: u.displayName }, '');
        waUidNameCache.set(u.uid, { name: lbl, at: now });
      }
      for (const nf of (resp.notFound || [])) {
        if (nf.uid) waUidNameCache.set(nf.uid, { name: '', at: now });
      }
    } catch {
      for (const uid of missing) waUidNameCache.set(uid, { name: '', at: now });
    }
  }
}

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
  user._authHeader = header;
  const snap = await admins.doc(user.uid).get();
  if (snap.exists && snap.get('enabled') === true) {
    user._waViaStaffRole = false;
    user._waStaffName = waResolveStaffName(user, snap.get('name'));
    return user;
  }
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (email && email.includes('@')) {
    try {
      const info = await v7bReadStaffDocViaCaller(header, email);
      if (info && info.whatsappManage === true) {
        user._waViaStaffRole = true;
        user._waStaffName = waResolveStaffName(user, info.name);
        return user;
      }
    } catch {
      fail(res, 503, checkRevoked ? 'MEDIA_AUTH_UNAVAILABLE' : 'AUTH_UNAVAILABLE');
      return null;
    }
  }
  fail(res, 403, 'ADMIN_REQUIRED'); return null;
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


// =======================================================
// V9: ENGLISH WELCOME MENU + QUICK REPLIES + AUTO BLUE TICK
// =======================================================
const WA_BOT_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const WA_BOT_STALE_MS = 30 * 60 * 1000;
const WA_BOT_OPT_OUT_RE = /^(stop|unsubscribe|opt\s*out|optout|cancel\s*updates?)$/i;
const WA_BOT_BOOK_URL = 'https://bhavyadiagnostics.com/booking/booking.html';
const WA_BOT_PORTAL_URL = 'https://bhavyadiagnostics.com/patient_dashboard/patient_dashboard.html';
const WA_BOT_EVENTS = db.collection('whatsapp_bot_events');

const WA_BOT_BUTTONS = Object.freeze([
  { id: 'wa_btn_book_rates', title: 'Book / Check Rates' },
  { id: 'wa_btn_upload_rx', title: 'Upload Prescription' },
  { id: 'wa_btn_talk_lab', title: 'Talk to Lab / Report' },
]);

const WA_BOT_BUTTON_REPLIES = Object.freeze({
  wa_btn_book_rates:
    'You can check live test rates and book online anytime here:\n' +
    WA_BOT_BOOK_URL +
    '\n\nOur team will contact you shortly if you need any assistance.',
  wa_btn_upload_rx:
    "Please send a clear photo or PDF of your doctor's prescription right here.\n\n" +
    'Our team will contact you shortly with test rates and details.',
  wa_btn_talk_lab:
    'Thank you for reaching out to Bhavya Diagnostics. Our team will contact you shortly.\n\n' +
    'To view or download your reports anytime, visit:\n' +
    WA_BOT_PORTAL_URL,
});

function waBotFlagOn(settingsData, key) {
  if (!settingsData || typeof settingsData !== 'object') return true;
  if (settingsData.productionEnabled === false) return false;
  return settingsData[key] !== false;
}

async function waBotSendGraph(body) {
  const version = graphVersion.value();
  const pId = phoneId.value();
  const tokenVal = accessToken.value();
  if (!/^v\d+\.\d+$/.test(version) || !/^\d+$/.test(pId) || !tokenVal) {
    throw new Error('WA_BOT_CONFIG_MISSING');
  }
  const response = await fetch('https://graph.facebook.com/' + version + '/' + pId + '/messages', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + tokenVal,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error('META_HTTP_' + response.status);
  return payload;
}

async function waBotLogOutgoing(phone, messageId, displayText) {
  const now = Timestamp.now();
  const ref = conversations.doc(phone);
  await db.runTransaction(async (tx) => {
    const c = await tx.get(ref);
    tx.set(ref.collection('messages').doc(hash(messageId)), {
      messageId,
      direction: 'outgoing',
      type: 'text',
      text: displayText,
      status: 'accepted',
      at: now,
      operatorUid: 'auto_bot',
    });
    // Only bump lastActivityAt; keep unread counters & lastIncomingAt untouched for staff!
    if (c.exists && now.toMillis() >= (c.get('lastActivityAt')?.toMillis() || 0)) {
      tx.update(ref, { lastActivityAt: now });
    }
  });
}

async function waBotHandleIncoming(m, contacts) {
  try {
    const phone = String(m?.from || '').trim();
    const msgId = String(m?.id || '').trim();
    if (!isPhone(phone) || !isMessageId(msgId)) return;

    const msgMs = ts(m?.timestamp);
    if (msgMs && (Date.now() - msgMs > WA_BOT_STALE_MS)) return;

    const settingsSnap = await waAutoSettings.get().catch(() => null);
    const settingsData = settingsSnap && settingsSnap.exists ? settingsSnap.data() : {};
    if (!waBotFlagOn(settingsData, 'welcomeAutoReplyEnabled')) return;

    const mType = String(m?.type || '').toLowerCase();
    const btnId = mType === 'interactive'
      ? String(m?.interactive?.button_reply?.id || '').trim()
      : '';
    const isKnownBtn = btnId && Object.hasOwn(WA_BOT_BUTTON_REPLIES, btnId);
    if (mType === 'interactive' && !isKnownBtn) return;

    const rawText = mType === 'text' ? String(m?.text?.body || '').trim() : '';
    if (rawText && WA_BOT_OPT_OUT_RE.test(rawText)) return;

    const convRef = conversations.doc(phone);
    const evtRef = WA_BOT_EVENTS.doc(hash(msgId));
    const claim = await db.runTransaction(async (tx) => {
      const [evt, conv] = await Promise.all([tx.get(evtRef), tx.get(convRef)]);
      if (evt.exists) return { send: false };
      if (!conv.exists || conv.get('optedOut') === true) return { send: false };

      if (!isKnownBtn) {
        const lastAutoMs = conv.get('waLastAutoReplyAt')?.toMillis() || 0;
        if (lastAutoMs && (Date.now() - lastAutoMs < WA_BOT_COOLDOWN_MS)) {
          return { send: false };
        }
        tx.update(convRef, { waLastAutoReplyAt: Timestamp.now() });
      }
      tx.create(evtRef, {
        phone,
        kind: isKnownBtn ? btnId : 'welcome',
        status: 'pending',
        at: FieldValue.serverTimestamp(),
      });
      return { send: true };
    });

    if (!claim.send) return;

    let apiBody;
    let logText;
    if (isKnownBtn) {
      logText = WA_BOT_BUTTON_REPLIES[btnId];
      apiBody = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: phone,
        type: 'text',
        text: { body: logText, preview_url: false },
      };
    } else if (mType === 'image' || mType === 'document' || mType === 'audio' || mType === 'video') {
      logText = 'Welcome to Bhavya Diagnostics! We have received your attachment. Our team will contact you shortly.';
      apiBody = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: phone,
        type: 'text',
        text: { body: logText, preview_url: false },
      };
    } else {
      const welcomeBody =
        'Welcome to Bhavya Diagnostics! Our team will contact you shortly.\n\n' +
        'Meanwhile, choose an option below for quick help:';
      logText = welcomeBody + '\n[Buttons: ' + WA_BOT_BUTTONS.map((b) => b.title).join(' | ') + ']';
      apiBody = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: phone,
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: welcomeBody },
          footer: { text: 'Bhavya Diagnostics | Bahadurgarh' },
          action: {
            buttons: WA_BOT_BUTTONS.map((b) => ({
              type: 'reply',
              reply: { id: b.id, title: b.title },
            })),
          },
        },
      };
    }

    let sentId = null;
    try {
      const res = await waBotSendGraph(apiBody);
      sentId = res?.messages?.[0]?.id || null;
      await evtRef.update({ status: 'sent', ...(isMessageId(sentId) ? { messageId: sentId } : {}) });
    } catch {
      await evtRef.update({ status: 'failed' }).catch(() => {});
      safeLog('whatsapp_bot_send_failed');
      return;
    }

    if (isMessageId(sentId)) {
      await waBotLogOutgoing(phone, sentId, logText).catch(() => {
        safeLog('whatsapp_bot_log_failed');
      });
    }
  } catch {
    safeLog('whatsapp_bot_failed');
  }
}

async function waBotMarkLatestIncomingRead(phone) {
  try {
    if (!isPhone(phone)) return;
    const settingsSnap = await waAutoSettings.get().catch(() => null);
    const settingsData = settingsSnap && settingsSnap.exists ? settingsSnap.data() : {};
    if (!waBotFlagOn(settingsData, 'readReceiptEnabled')) return;

    // Single-field ordering on `at` avoids requiring any new composite Firestore index
    const snap = await conversations.doc(phone).collection('messages')
      .orderBy('at', 'desc').limit(10).get();
    const latestIn = snap.docs.find((d) =>
      d.get('direction') === 'incoming' && isMessageId(d.get('messageId'))
    );
    if (!latestIn) return;

    await waBotSendGraph({
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: latestIn.get('messageId'),
    });
  } catch {
    safeLog('whatsapp_read_receipt_failed');
  }
}


exports.whatsappWebhook = onRequest({ ...base, secrets: [verifyToken, appSecret, accessToken] }, async (req, res) => {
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
        for (const m of (Array.isArray(v.messages) ? v.messages : [])) {
          await storeIncoming(m, contacts);
          await waNotifyActiveStaffIncoming(m, contacts);
          await waBotHandleIncoming(m, contacts);
        }
        for (const s of (Array.isArray(v.statuses) ? v.statuses : [])) await storeStatus(s);
      }
    }
    return res.sendStatus(200);
  } catch {
    safeLog('whatsapp_webhook_storage_failed');
    return fail(res, 503, 'RETRY_LATER');
  }
});

const WA_CHAT_TAGS = new Set(['', 'new_lead', 'prescription', 'booked', 'resolved']);

exports.whatsappInbox = onRequest(adminOptions, async (req, res) => {
  noCache(res);
  if (req.method === 'POST') {
    try {
      const user = await requireAdmin(req, res);
      if (!user) return;
      if (req.body?.action === 'note') {
        const { phone: nPhone, text: nText, requestId: nReqId } = req.body || {};
        const cleanNote = typeof nText === 'string' ? nText.trim() : '';
        if (!isPhone(nPhone) || !cleanNote || cleanNote.length > 2000 || (nReqId !== undefined && (typeof nReqId !== 'string' || !/^[A-Za-z0-9_-]{12,100}$/.test(nReqId)))) {
          return fail(res, 400, 'INVALID_NOTE_REQUEST');
        }
        const operatorName = waResolveStaffName(user);
        const ref = conversations.doc(nPhone);
        const noteDocRef = nReqId ? ref.collection('messages').doc(hash('note:' + nReqId)) : ref.collection('messages').doc();
        const noteOut = await db.runTransaction(async (tx) => {
          const [permission, conversation, existing] = await Promise.all([
            user._waViaStaffRole ? Promise.resolve({ exists: true, get: (k) => k === 'enabled' }) : tx.get(admins.doc(user.uid)),
            tx.get(ref),
            nReqId ? tx.get(noteDocRef) : Promise.resolve(null),
          ]);
          if (!permission.exists || permission.get('enabled') !== true) return { error: 'ADMIN_REQUIRED', code: 403 };
          if (!conversation.exists) return { error: 'CONVERSATION_NOT_FOUND', code: 404 };
          if (existing && existing.exists) return { ok: true, id: noteDocRef.id, duplicate: true };
          tx.set(noteDocRef, {
            direction: 'note',
            type: 'note',
            text: cleanNote,
            status: null,
            at: Timestamp.now(),
            operatorUid: user.uid,
            operatorName,
          });
          return { ok: true, id: noteDocRef.id, operatorName };
        });
        if (noteOut.error) return fail(res, noteOut.code, noteOut.error);
        return res.json(noteOut);
      }
      const { phone, tag } = req.body || {};
      const cleanTag = tag === null || tag === undefined ? '' : String(tag).trim().toLowerCase();
      if (!isPhone(phone) || !WA_CHAT_TAGS.has(cleanTag)) return fail(res, 400, 'INVALID_TAG_REQUEST');
      const tagBy = String(user.email || user.uid || '').trim().toLowerCase().slice(0, 80);
      const ref = conversations.doc(phone);
      const outcome = await db.runTransaction(async (tx) => {
        const [permission, conversation] = await Promise.all([
          user._waViaStaffRole ? Promise.resolve({ exists: true, get: (k) => k === 'enabled' }) : tx.get(admins.doc(user.uid)),
          tx.get(ref),
        ]);
        if (!permission.exists || permission.get('enabled') !== true) return { error: 'ADMIN_REQUIRED', code: 403 };
        if (!conversation.exists) return { error: 'CONVERSATION_NOT_FOUND', code: 404 };
        tx.update(ref, {
          waTag: cleanTag,
          waTagBy: cleanTag ? tagBy : '',
          waTagAt: FieldValue.serverTimestamp(),
        });
        return { ok: true, phone, tag: cleanTag, tagBy: cleanTag ? tagBy : '' };
      });
      if (outcome.error) return fail(res, outcome.code, outcome.error);
      return res.json(outcome);
    } catch {
      safeLog('whatsapp_tag_update_failed');
      return fail(res, 500, 'TAG_UPDATE_UNAVAILABLE');
    }
  }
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
        tag: WA_CHAT_TAGS.has(d.get('waTag')) ? (d.get('waTag') || '') : '',
        tagBy: typeof d.get('waTagBy') === 'string' ? d.get('waTagBy') : '',
      })) });
    }
    if (!isPhone(phone)) return fail(res, 400, 'INVALID_PHONE');
    const ref = conversations.doc(phone);
    // Capture the watermark BEFORE loading history. Later arrivals cannot be
    // acknowledged by this response, even if they appear in the history query.
    const conversation = await ref.get();
    const readThrough = unreadState(conversation.data()).incoming;
    const snap = await ref.collection('messages').orderBy('at', 'desc').limit(100).get();
    const legacyUids = [...new Set(snap.docs.map((d) => {
      const m = d.data();
      const u = typeof m.operatorUid === 'string' ? m.operatorUid : '';
      return (!m.operatorName && ['outgoing', 'note'].includes(m.direction) && u && u !== 'auto_bot' && !u.startsWith('svc:')) ? u : '';
    }).filter(Boolean))];
    if (legacyUids.length) await waLookupLegacyUidNames(legacyUids);
    const items = await Promise.all(snap.docs.map(async (d) => {
      const m = d.data();
      const receipt = m.direction === 'outgoing' ? await ref.collection('delivery').doc(d.id).get() : null;
      const u = typeof m.operatorUid === 'string' ? m.operatorUid : '';
      let operatorName = '';
      if (['outgoing', 'note'].includes(m.direction)) {
        if (typeof m.operatorName === 'string' && m.operatorName.trim()) operatorName = m.operatorName.trim();
        else if (u === 'auto_bot') operatorName = 'Auto Bot';
        else if (u.startsWith('svc:')) operatorName = 'Auto Update';
        else if (m.automatic === true) operatorName = 'Auto Template';
        else if (u && waUidNameCache.has(u)) operatorName = waUidNameCache.get(u).name || '';
      }
      return { id: d.id, direction: m.direction, type: m.type, text: m.text,
        at: m.at.toMillis(), status: receipt?.get('status') || m.status || null,
        ...(operatorName ? { operatorName } : {}),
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
exports.whatsappUnread = onRequest({ ...adminOptions, secrets: [accessToken] }, async (req, res) => {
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
      const [permission, conversation] = await Promise.all([user._waViaStaffRole ? Promise.resolve({ exists: true, get: k => k === 'enabled' }) : tx.get(admins.doc(user.uid)), tx.get(ref)]);
      if (!permission.exists || permission.get('enabled') !== true) return { error: 'ADMIN_REQUIRED', code: 403 };
      if (!conversation.exists) return { error: 'CONVERSATION_NOT_FOUND', code: 404 };
      const state = unreadState(conversation.data());
      if (readThrough > state.incoming) return { error: 'INVALID_READ_THROUGH', code: 409 };
      const read = Math.max(state.read, readThrough);
      const unreadCount = state.incoming - read;
      const didAdvance = read > state.read;
      if (didAdvance || conversation.get('waUnreadCount') !== unreadCount) tx.update(ref, {
        waReadSeq: read, waUnreadCount: unreadCount,
      });
      return { unreadCount, readThrough: read, didAdvance };
    });
    if (decision.error) return fail(res, decision.code, decision.error);
    if (decision.didAdvance) await waBotMarkLatestIncomingRead(phone);
    return res.json({ unreadCount: decision.unreadCount, readThrough: decision.readThrough });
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
    const permission = await recheckAdminPermissionDoc(user);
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

const REPLY_STAFF_ROLES = new Set(['super_admin', 'booking_staff', 'phlebo_staff']);
async function requireReplyOperator(req, res) {
  const header = req.get('authorization') || '';
  if (!header.startsWith('Bearer ')) { fail(res, 401, 'AUTH_REQUIRED'); return null; }
  let user;
  try { user = await getAuth(app).verifyIdToken(header.slice(7), true); }
  catch (error) {
    const invalid = ['auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled',
      'auth/user-not-found', 'auth/invalid-id-token', 'auth/argument-error', 'auth/invalid-argument'];
    if (!invalid.includes(error?.code)) { fail(res, 503, 'AUTH_UNAVAILABLE'); return null; }
    fail(res, 401, 'INVALID_TOKEN'); return null;
  }
  const snap = await admins.doc(user.uid).get();
  if (snap.exists && snap.get('enabled') === true) {
    user._waStaffName = waResolveStaffName(user, snap.get('name'));
    return user;
  }
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (email && email.includes('@')) {
    try {
      const info = await v7bReadStaffDocViaCaller(header, email);
      if (info && (info.whatsappManage === true || REPLY_STAFF_ROLES.has(info.role))) {
        user._waStaffName = waResolveStaffName(user, info.name);
        return user;
      }
    } catch {
      fail(res, 503, 'AUTH_UNAVAILABLE'); return null;
    }
  }
  fail(res, 403, 'ADMIN_REQUIRED'); return null;
}

exports.whatsappReply = onRequest({ ...adminOptions, secrets: [accessToken] }, async (req, res) => {
  noCache(res);
  if (req.method !== 'POST') return fail(res, 405, 'METHOD_NOT_ALLOWED');
  try {
    const user = await requireReplyOperator(req, res);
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
          status: 'accepted', at: now, operatorUid: user.uid, operatorName: waResolveStaffName(user),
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
      const [permission,c,prior] = await Promise.all([user._waViaStaffRole ? Promise.resolve({ exists: true, get: k => k === 'enabled' }) : tx.get(admins.doc(user.uid)),tx.get(ref),tx.get(attemptRef)]);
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
    const [permission,c]=await Promise.all([recheckAdminPermissionDoc(user),ref.get()]);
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
        status:'accepted',at:now,operatorUid:user.uid,operatorName:waResolveStaffName(user),media});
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
      const [permission,c,prior,pref]=await Promise.all([user._waViaStaffRole ? Promise.resolve({ exists: true, get: k => k === 'enabled' }) : tx.get(admins.doc(user.uid)),tx.get(ref),tx.get(attemptRef),tx.get(waConsents.doc(phone))]);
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
    const [permission,c,pref]=await Promise.all([recheckAdminPermissionDoc(user),ref.get(),waConsents.doc(phone).get()]);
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
        status:'accepted',at:now,operatorUid:user.uid,operatorName:waResolveStaffName(user),templateName:template});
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
// V7B Revised: role-aware booking confirmation + booking updates (payment, sample, report)
// Supports ORD- logged-in patient bookings only, plus verified server-to-server Cashfree OIDC.
const V7B_FALLBACK_SUPER_ADMINS = new Set([
  'admin@bhavyadiagnostics.com',
  'contact@bhavyadiagnostics.com',
  'diagnosticsbhavya@gmail.com',
]);
const V7B_UPDATE_URL = process.env.WA_UPDATE_URL || 'https://asia-south1-bhavya-care.cloudfunctions.net/whatsappAutoBookingUpdate';
const V7B_CORE_SA_EMAIL = process.env.WA_CORE_SA_EMAIL || 'bhavya-v8m-core@bhavya-care.iam.gserviceaccount.com';
const V7B_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const V7B_EVENT_ROLES = Object.freeze({
  booking_confirmed: new Set(['super_admin', 'booking_staff', 'phlebo_staff']),
  payment_confirmed: new Set(['super_admin', 'booking_staff', 'phlebo_staff']),
  sample_collected: new Set(['super_admin', 'booking_staff', 'phlebo_staff']),
  report_ready: new Set(['super_admin', 'booking_staff', 'report_staff']),
});
const V7B_EVENT_FLAGS = Object.freeze({
  booking_confirmed: 'bookingConfirmationEnabled',
  payment_confirmed: 'paymentEnabled',
  sample_collected: 'sampleCollectedEnabled',
  report_ready: 'reportReadyEnabled',
  appointment_reminder: 'appointmentReminderEnabled',
});

let v7bJwksCache = { keys: {}, expiresAt: 0, lastFetchAt: 0 };
function v7bBase64UrlToBuf(s) {
  return Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}
async function v7bGetGoogleJwk(kid) {
  const now = Date.now();
  if (now < v7bJwksCache.expiresAt && v7bJwksCache.keys[kid]) return v7bJwksCache.keys[kid];
  if (now - v7bJwksCache.lastFetchAt < 10000 && v7bJwksCache.keys[kid]) return v7bJwksCache.keys[kid];
  v7bJwksCache.lastFetchAt = now;
  const r = await fetch(V7B_JWKS_URL, { redirect: 'error', signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error('JWKS_UNAVAILABLE');
  const maxAgeMatch = /max-age=(\d+)/i.exec(r.headers.get('cache-control') || '');
  const ttlMs = Math.min(Math.max(Number(maxAgeMatch?.[1] || 3600), 60), 21600) * 1000;
  const data = await r.json();
  const keys = {};
  for (const k of (Array.isArray(data?.keys) ? data.keys : [])) {
    if (k && typeof k.kid === 'string' && k.kty === 'RSA') keys[k.kid] = k;
  }
  v7bJwksCache = { keys, expiresAt: now + ttlMs, lastFetchAt: now };
  return keys[kid] || null;
}
async function v7bVerifyCoreOidc(headerVal) {
  const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(String(headerVal || '').trim());
  if (!m) throw new Error('INVALID_SERVICE_TOKEN');
  const hdr = JSON.parse(v7bBase64UrlToBuf(m[1]).toString('utf8'));
  const claims = JSON.parse(v7bBase64UrlToBuf(m[2]).toString('utf8'));
  if (hdr.alg !== 'RS256' || typeof hdr.kid !== 'string' || !hdr.kid) throw new Error('INVALID_ALG');
  const jwk = await v7bGetGoogleJwk(hdr.kid);
  if (!jwk) throw new Error('UNKNOWN_KID');
  const { createPublicKey, verify } = require('node:crypto');
  const pubKey = createPublicKey({ key: jwk, format: 'jwk' });
  const sigOk = verify('RSA-SHA256', Buffer.from(m[1] + '.' + m[2], 'utf8'), pubKey, v7bBase64UrlToBuf(m[3]));
  if (!sigOk) throw new Error('BAD_SIGNATURE');
  const nowSec = Math.floor(Date.now() / 1000);
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)) throw new Error('BAD_ISS');
  if (claims.aud !== V7B_UPDATE_URL) throw new Error('BAD_AUD');
  if (String(claims.email || '').toLowerCase() !== V7B_CORE_SA_EMAIL.toLowerCase() || claims.email_verified !== true) throw new Error('BAD_CALLER');
  if (!Number.isFinite(claims.exp) || claims.exp <= nowSec) throw new Error('TOKEN_EXPIRED');
  if (!Number.isFinite(claims.iat) || claims.iat > nowSec + 60) throw new Error('TOKEN_FUTURE');
  return { email: V7B_CORE_SA_EMAIL, role: 'cashfree_core' };
}

function v7bParseFsNumber(fv) {
  if (!fv || typeof fv !== 'object') return NaN;
  if (fv.integerValue !== undefined) return Number(fv.integerValue);
  if (fv.doubleValue !== undefined) return Number(fv.doubleValue);
  return NaN;
}
function v7bMapPayMode(raw) {
  const s = String(raw || '').trim();
  if (!s || /^(pending|due|cash\s*\/\s*upi\s*on\s*collection.*|pay\s*at\s*cent(?:re|er).*)$/i.test(s)) return null;
  if (/upi/i.test(s)) return 'UPI';
  if (/cash/i.test(s)) return 'Cash';
  if (/card|credit|debit/i.test(s)) return 'Card';
  if (/net ?bank|bank|neft|rtgs|imps/i.test(s)) return 'Bank Transfer';
  if (/wallet/i.test(s)) return 'Wallet';
  return 'Other';
}
function v7bIstDateTime(ms) {
  return new Date(ms + 330 * 60000).toISOString().slice(0, 16);
}
function v7bIstDate(ms) {
  return new Date(ms + 330 * 60000).toISOString().slice(0, 10);
}
function v7bHasDigitalReport(fields) {
  if (typeof fields?.report_url?.stringValue === 'string' && fields.report_url.stringValue.trim().length > 0) return true;
  const vals = fields?.report_pdf?.arrayValue?.values;
  if (Array.isArray(vals) && vals.some((v) => typeof v?.stringValue === 'string' && v.stringValue.trim().length > 0)) return true;
  return false;
}

async function v7bReadRoleViaCaller(authHeader, email) {
  if (V7B_FALLBACK_SUPER_ADMINS.has(email)) return 'super_admin';
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return null;
  const url = 'https://firestore.googleapis.com/v1/projects/bhavya-care/databases/(default)/documents/admin_roles/' + encodeURIComponent(email);
  const r = await fetch(url, { headers: { Authorization: authHeader }, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('ROLE_READ_UNAVAILABLE');
  const f = (await r.json()).fields || {};
  const st = String(f.status?.stringValue || 'active').toLowerCase().trim();
  const role = String(f.role?.stringValue || '').trim();
  if (st === 'inactive' || !role) return null;
  return role;
}

async function requireStaffRole(req, res, eventType, checkRevoked = true) {
  const header = req.get('authorization') || '';
  if (!header.startsWith('Bearer ')) { fail(res, 401, 'AUTH_REQUIRED'); return null; }
  let user;
  try { user = await getAuth(app).verifyIdToken(header.slice(7), checkRevoked); }
  catch (error) {
    const invalid = ['auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled',
      'auth/user-not-found', 'auth/invalid-id-token', 'auth/argument-error', 'auth/invalid-argument'];
    if (checkRevoked && !invalid.includes(error?.code)) {
      fail(res, 503, 'AUTH_UNAVAILABLE'); return null;
    }
    fail(res, 401, 'INVALID_TOKEN'); return null;
  }
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) { fail(res, 403, 'STAFF_REQUIRED'); return null; }
  const role = await v7bReadRoleViaCaller(header, email);
  const allowed = V7B_EVENT_ROLES[eventType];
  if (!role || !allowed || !allowed.has(role)) { fail(res, 403, 'ROLE_FORBIDDEN'); return null; }
  return { user, email, role, authHeader: header };
}

async function readBookingV7B(authHeader, orderId) {
  const url = new URL('https://firestore.googleapis.com/v1/projects/bhavya-care/databases/(default)/documents/bookings/' + encodeURIComponent(orderId));
  const fields = [
    'order_id', 'uid', 'mobile', 'patient_name', 'status', 'created_at', 'confirmed_at',
    'booked_by_admin', 'whatsapp_updates_requested', 'collection_date', 'collection_time',
    'payment_status', 'payment_method', 'payment_mode', 'cashfree_paid_inr', 'cashfree_verified_at',
    'final_total', 'refund_status', 'refund_id', 'wa_payment_at', 'wa_payment_amount',
    'wa_payment_mode', 'sample_collected_at', 'completed_at', 'wa_report_at',
    'report_url', 'report_pdf'
  ];
  for (const field of fields) url.searchParams.append('mask.fieldPaths', field);
  const r = await fetch(url, { headers: { Authorization: authHeader }, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('BOOKING_READ_UNAVAILABLE');
  const f = (await r.json()).fields || {};
  return {
    order_id: f.order_id?.stringValue ?? null,
    uid: f.uid?.stringValue ?? null,
    mobile: f.mobile?.stringValue ?? null,
    patient_name: f.patient_name?.stringValue ?? null,
    status: f.status?.stringValue ?? null,
    created_at: f.created_at?.timestampValue ?? null,
    confirmed_at: f.confirmed_at?.timestampValue ?? null,
    booked_by_admin: f.booked_by_admin?.booleanValue ?? null,
    whatsapp_updates_requested: f.whatsapp_updates_requested?.booleanValue ?? null,
    collection_date: f.collection_date?.stringValue ?? null,
    collection_time: f.collection_time?.stringValue ?? null,
    payment_status: f.payment_status?.stringValue ?? null,
    payment_method: f.payment_method?.stringValue ?? null,
    payment_mode: f.payment_mode?.stringValue ?? null,
    cashfree_paid_inr: v7bParseFsNumber(f.cashfree_paid_inr),
    cashfree_verified_at: f.cashfree_verified_at?.timestampValue ?? null,
    final_total: v7bParseFsNumber(f.final_total),
    refund_status: f.refund_status?.stringValue ?? null,
    refund_id: f.refund_id?.stringValue ?? null,
    wa_payment_at: f.wa_payment_at?.timestampValue ?? null,
    wa_payment_amount: v7bParseFsNumber(f.wa_payment_amount),
    wa_payment_mode: f.wa_payment_mode?.stringValue ?? null,
    sample_collected_at: f.sample_collected_at?.timestampValue ?? null,
    completed_at: f.completed_at?.timestampValue ?? null,
    wa_report_at: f.wa_report_at?.timestampValue ?? null,
    has_digital_report: v7bHasDigitalReport(f),
  };
}

function v7bAutoAllows(settings, pref, c, eventType, phone, uid) {
  const flag = V7B_EVENT_FLAGS[eventType];
  if (!flag || settings.get(flag) !== true) return false;
  if (!(settings.get('productionEnabled') === true || settings.get('testPhone') === phone)) return false;
  return pref.get('uid') === uid && pref.get('enabled') === true && c.get('optedOut') !== true;
}

function bookingAutoDataV7A(b, orderId) {
  if (!b || b.order_id !== orderId || b.status !== 'Confirmed' || !b.uid ||
      !(b.whatsapp_updates_requested === true || b.booked_by_admin === true)) return null;
  const phone = indianPhone(b.mobile);
  const eventAt = Date.parse(b.confirmed_at || (b.booked_by_admin === true ? b.created_at : ''));
  const bookingAt = Date.parse(b.created_at);
  if (!phone || !Number.isFinite(eventAt) || !Number.isFinite(bookingAt) ||
      eventAt > Date.now() + 30000 || Date.now() - eventAt > 5 * 60 * 1000) return null;
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(b.collection_time || '');
  if (!m || +m[1] < 1 || +m[1] > 12 || +m[2] > 59) return null;
  const time = String(+m[1] % 12 + (m[3].toUpperCase() === 'PM' ? 12 : 0)).padStart(2, '0') + ':' + m[2];
  const day = v7bIstDate(bookingAt);
  const params = templateParams('booking_confirmed', [b.patient_name, orderId, day, b.collection_date + 'T' + time]);
  return params ? { phone, uid: b.uid, eventAt, params, eventKey: 'booking-confirmed-v7a:' + orderId } : null;
}

function v7bUpdateDataFromBooking(b, orderId, eventType) {
  if (!b || b.order_id !== orderId || !/^ORD-[A-Z0-9-]{1,35}$/.test(orderId) || !b.uid ||
      !(b.whatsapp_updates_requested === true || b.booked_by_admin === true)) return null;
  const phone = indianPhone(b.mobile);
  if (!phone) return null;
  if (eventType === 'payment_confirmed') {
    if (b.status === 'Cancelled' || b.payment_status !== 'PAID' || b.refund_status || b.refund_id) return null;
    const paidMs = Date.parse(b.wa_payment_at || '');
    if (!Number.isFinite(paidMs) || paidMs > Date.now() + 30000 || Date.now() - paidMs > 5 * 60 * 1000) return null;
    const amt = Number.isFinite(b.wa_payment_amount) && b.wa_payment_amount > 0 ? b.wa_payment_amount : b.final_total;
    if (!Number.isFinite(amt) || amt <= 0 || amt > 100000) return null;
    if (Number.isFinite(b.final_total) && b.final_total > 0 && amt !== b.final_total) return null;
    if (Number.isFinite(b.cashfree_paid_inr) && b.cashfree_paid_inr > 0 && amt !== b.cashfree_paid_inr) return null;
    const mode = v7bMapPayMode(b.wa_payment_mode || b.payment_method || b.payment_mode);
    if (!mode) return null;
    const params = templateParams('payment_confirmed', [b.patient_name, orderId, String(Number(amt)), v7bIstDateTime(paidMs), mode]);
    return params ? { phone, uid: b.uid, params, eventKey: 'payment-confirmed-v7b:' + orderId } : null;
  }
  if (eventType === 'sample_collected') {
    if (b.status !== 'Sample Collected') return null;
    const colMs = Date.parse(b.sample_collected_at || '');
    if (!Number.isFinite(colMs) || colMs > Date.now() + 30000 || Date.now() - colMs > 5 * 60 * 1000) return null;
    const params = templateParams('sample_collected', [b.patient_name, orderId, v7bIstDateTime(colMs)]);
    return params ? { phone, uid: b.uid, params, eventKey: 'sample-collected-v7b:' + orderId } : null;
  }
  if (eventType === 'report_ready') {
    if (b.status !== 'Completed' || b.has_digital_report !== true) return null;
    const repMs = Date.parse(b.wa_report_at || '');
    if (!Number.isFinite(repMs) || repMs > Date.now() + 30000 || Date.now() - repMs > 5 * 60 * 1000) return null;
    const params = templateParams('report_ready', [b.patient_name, orderId]);
    return params ? { phone, uid: b.uid, params, eventKey: 'report-ready-v7b:' + orderId } : null;
  }
  return null;
}

function v7bUpdateDataFromCashfreeCore(body) {
  if (!body || body.source !== 'cashfree_core' || body.eventType !== 'payment_confirmed') return null;
  const orderId = body.orderId;
  if (typeof orderId !== 'string' || !/^ORD-[A-Z0-9-]{1,35}$/.test(orderId)) return null;
  const uid = typeof body.uid === 'string' ? body.uid.trim() : '';
  if (!uid || !(body.whatsappUpdatesRequested === true || body.bookedByAdmin === true)) return null;
  const phone = indianPhone(body.mobile);
  if (!phone) return null;
  if (!/^BHL_[a-f0-9]{28}$/.test(String(body.cfOrderId || '')) || !/^[1-9]\d{0,39}$/.test(String(body.cfPaymentId || ''))) return null;
  const paidMs = Number(body.paidAtMs);
  if (!Number.isFinite(paidMs) || paidMs > Date.now() + 30000 || Date.now() - paidMs > 10 * 60 * 1000) return null;
  const amt = Number(body.amount);
  if (!Number.isFinite(amt) || amt <= 0 || amt > 100000) return null;
  const mode = v7bMapPayMode(body.paymentMode);
  if (!mode) return null;
  const params = templateParams('payment_confirmed', [body.patient_name, orderId, String(Number(amt)), v7bIstDateTime(paidMs), mode]);
  return params ? { phone, uid, params, eventKey: 'payment-confirmed-v7b:' + orderId, orderId } : null;
}

async function v7bDispatchAutoTemplate({ eventType, data, operatorUid, recheckFn }) {
  const version = graphVersion.value(), productionPhone = phoneId.value();
  if (!/^v\d+\.\d+$/.test(version) || !/^\d+$/.test(productionPhone)) return { http: 503, body: { error: 'CONFIG_REQUIRED' } };
  const { phone, uid, params, eventKey } = data;
  const ref = conversations.doc(phone), pref = waConsents.doc(phone);
  const event = waAutoEvents.doc(hash(eventKey));
  const key = hash(JSON.stringify(['template-v6b', phone, eventType, params]));
  const attempt = ref.collection('send_requests').doc(key);
  let reservation = null, sendStarted = false;
  const finish = async (status) => {
    if (!reservation) return;
    await db.runTransaction(async (tx) => {
      tx.update(reservation.event, { status });
      tx.update(reservation.attempt, { status });
    });
  };
  try {
    const decision = await db.runTransaction(async (tx) => {
      const [s, p, c, prior, exact] = await Promise.all([waAutoSettings, pref, ref, event, attempt].map((d) => tx.get(d)));
      if (!v7bAutoAllows(s, p, c, eventType, phone, uid)) return 'NO_CONSENT_OR_DISABLED';
      if (prior.exists) return 'ALREADY_ATTEMPTED';
      if (exact.exists && exact.get('status') !== 'rejected') return 'EXISTING_TEMPLATE_ATTEMPT';
      tx.set(event, { status: 'pending', eventType, createdAt: FieldValue.serverTimestamp(), fingerprint: key });
      tx.set(attempt, { status: 'pending', operatorUid, fingerprint: key, consentAttested: true, at: FieldValue.serverTimestamp() });
      return 'READY';
    });
    if (decision !== 'READY') return { http: 200, body: { status: 'skipped', reason: decision } };
    reservation = { event, attempt };
    const [okRecheck, s, p, c] = await Promise.all([
      recheckFn(),
      waAutoSettings.get(),
      pref.get(),
      ref.get(),
    ]);
    if (!okRecheck || !v7bAutoAllows(s, p, c, eventType, phone, uid)) {
      await finish('rejected');
      return { http: 200, body: { status: 'skipped', reason: 'BOOKING_OR_CONSENT_CHANGED' } };
    }
    sendStarted = true;
    const response = await fetch('https://graph.facebook.com/' + version + '/' + productionPhone + '/messages', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + accessToken.value(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', recipient_type: 'individual', to: phone, type: 'template',
        template: { name: eventType, language: { code: TEMPLATE_LANGUAGE }, components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] }
      })
    });
    const payload = await metaJSON(response), id = payload?.messages?.[0]?.id;
    if (!response.ok || !isMessageId(id)) {
      const rejected = response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429;
      await finish(rejected ? 'rejected' : 'unknown');
      return { http: 502, body: { error: rejected ? 'META_REJECTED' : 'SEND_OUTCOME_UNKNOWN' } };
    }
    const now = Timestamp.now();
    await db.runTransaction(async (tx) => {
      const latest = await tx.get(ref);
      tx.set(ref.collection('messages').doc(hash(id)), {
        messageId: id, direction: 'outgoing', type: 'template',
        text: templatePreview(eventType, params), status: 'accepted', at: now,
        operatorUid, templateName: eventType, automatic: true
      });
      const patch = { phone };
      if (!latest.exists) { patch.waIncomingSeq = 0; patch.waReadSeq = 0; patch.waUnreadCount = 0; }
      if (now.toMillis() >= (latest.get('lastActivityAt')?.toMillis() || 0)) patch.lastActivityAt = now;
      tx.set(ref, patch, { merge: true });
      tx.update(attempt, { status: 'accepted', messageId: id });
      tx.update(event, { status: 'accepted', messageId: id });
    });
    return { http: 200, body: { status: 'accepted' } };
  } catch {
    if (reservation) try { await finish(sendStarted ? 'unknown' : 'rejected'); } catch {}
    safeLog('whatsapp_auto_template_failed');
    return { http: sendStarted ? 502 : 503, body: { error: sendStarted ? 'SEND_OUTCOME_UNKNOWN' : 'AUTOMATION_UNAVAILABLE' } };
  }
}

exports.whatsappAutoConfirmBooking = onRequest({ ...adminOptions, secrets: [accessToken] }, async (req, res) => {
  noCache(res);
  if (req.method !== 'POST') return fail(res, 405, 'METHOD_NOT_ALLOWED');
  try {
    const staff = await requireStaffRole(req, res, 'booking_confirmed', true);
    if (!staff) return;
    const orderId = req.body?.orderId;
    if (typeof orderId !== 'string' || !/^ORD-[A-Z0-9-]{1,35}$/.test(orderId)) return res.json({ status: 'skipped', reason: 'UNSUPPORTED_BOOKING' });
    const settings = await waAutoSettings.get();
    if (settings.get('bookingConfirmationEnabled') !== true) return res.json({ status: 'skipped', reason: 'AUTOMATION_OFF' });
    const booking = bookingAutoDataV7A(await readBookingV7B(staff.authHeader, orderId), orderId);
    if (!booking) return res.json({ status: 'skipped', reason: 'BOOKING_NOT_ELIGIBLE' });
    const out = await v7bDispatchAutoTemplate({
      eventType: 'booking_confirmed',
      data: booking,
      operatorUid: staff.user.uid,
      recheckFn: async () => {
        const cur = bookingAutoDataV7A(await readBookingV7B(staff.authHeader, orderId), orderId);
        const curRole = await v7bReadRoleViaCaller(staff.authHeader, staff.email);
        return !!(cur && JSON.stringify(cur) === JSON.stringify(booking) && curRole && V7B_EVENT_ROLES.booking_confirmed.has(curRole));
      }
    });
    return res.status(out.http).json(out.body);
  } catch {
    safeLog('whatsapp_auto_booking_unavailable');
    return fail(res, 503, 'AUTOMATION_UNAVAILABLE');
  }
});

exports.whatsappAutoBookingUpdate = onRequest({ ...adminOptions, secrets: [accessToken] }, async (req, res) => {
  noCache(res);
  if (req.method !== 'POST') return fail(res, 405, 'METHOD_NOT_ALLOWED');
  try {
    const svcAuth = req.get('x-bhavya-service-auth');
    if (svcAuth) {
      let caller;
      try { caller = await v7bVerifyCoreOidc(svcAuth); }
      catch { return fail(res, 401, 'INVALID_SERVICE_TOKEN'); }
      const body = req.body || {};
      if (body.eventType !== 'payment_confirmed' || body.source !== 'cashfree_core') {
        return fail(res, 403, 'SERVICE_EVENT_FORBIDDEN');
      }
      const settings = await waAutoSettings.get();
      if (settings.get('paymentEnabled') !== true) return res.json({ status: 'skipped', reason: 'AUTOMATION_OFF' });
      const data = v7bUpdateDataFromCashfreeCore(body);
      if (!data) return res.json({ status: 'skipped', reason: 'BOOKING_NOT_ELIGIBLE' });
      const out = await v7bDispatchAutoTemplate({
        eventType: 'payment_confirmed',
        data,
        operatorUid: 'svc:' + caller.email,
        recheckFn: async () => true
      });
      return res.status(out.http).json(out.body);
    }

    const { orderId, eventType } = req.body || {};
    if (!['payment_confirmed', 'sample_collected', 'report_ready'].includes(eventType)) {
      return fail(res, 400, 'INVALID_EVENT_TYPE');
    }
    const staff = await requireStaffRole(req, res, eventType, true);
    if (!staff) return;
    if (typeof orderId !== 'string' || !/^ORD-[A-Z0-9-]{1,35}$/.test(orderId)) {
      return res.json({ status: 'skipped', reason: 'UNSUPPORTED_BOOKING' });
    }
    const settings = await waAutoSettings.get();
    if (settings.get(V7B_EVENT_FLAGS[eventType]) !== true) return res.json({ status: 'skipped', reason: 'AUTOMATION_OFF' });
    const data = v7bUpdateDataFromBooking(await readBookingV7B(staff.authHeader, orderId), orderId, eventType);
    if (!data) return res.json({ status: 'skipped', reason: 'BOOKING_NOT_ELIGIBLE' });
    const out = await v7bDispatchAutoTemplate({
      eventType,
      data,
      operatorUid: staff.user.uid,
      recheckFn: async () => {
        const cur = v7bUpdateDataFromBooking(await readBookingV7B(staff.authHeader, orderId), orderId, eventType);
        const curRole = await v7bReadRoleViaCaller(staff.authHeader, staff.email);
        return !!(cur && JSON.stringify(cur) === JSON.stringify(data) && curRole && V7B_EVENT_ROLES[eventType].has(curRole));
      }
    });
    return res.status(out.http).json(out.body);
  } catch {
    safeLog('whatsapp_auto_update_unavailable');
    return fail(res, 503, 'AUTOMATION_UNAVAILABLE');
  }
});

// --- V7C: Scheduled appointment reminder (~1 hour before sample collection) ---
const defaultDb = getFirestore(app);
const V7C_REMINDER_URL = process.env.WA_REMINDER_URL || 'https://asia-south1-bhavya-care.cloudfunctions.net/whatsappAutoAppointmentReminder';
const V7C_SCHEDULER_SA_EMAIL = process.env.WA_SCHEDULER_SA_EMAIL || 'bhavya-wa-scheduler@bhavya-care.iam.gserviceaccount.com';
const V7C_ALLOWED_STATUSES = new Set(['Confirmed', 'Assigned', 'Phlebo Assigned', 'Rescheduled']);
const V7C_WINDOW_MIN_MS = 45 * 60 * 1000;
const V7C_WINDOW_MAX_MS = 65 * 60 * 1000;
const V7C_MIN_BOOKING_AGE_MS = 15 * 60 * 1000;
const V7C_MAX_PER_RUN = 15;

async function v7cVerifySchedulerOidc(headerVal) {
  const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(String(headerVal || '').trim());
  if (!m) throw new Error('INVALID_SCHEDULER_TOKEN');
  const hdr = JSON.parse(v7bBase64UrlToBuf(m[1]).toString('utf8'));
  const claims = JSON.parse(v7bBase64UrlToBuf(m[2]).toString('utf8'));
  if (hdr.alg !== 'RS256' || typeof hdr.kid !== 'string' || !hdr.kid) throw new Error('INVALID_ALG');
  const jwk = await v7bGetGoogleJwk(hdr.kid);
  if (!jwk) throw new Error('UNKNOWN_KID');
  const { createPublicKey, verify } = require('node:crypto');
  const pubKey = createPublicKey({ key: jwk, format: 'jwk' });
  const sigOk = verify('RSA-SHA256', Buffer.from(m[1] + '.' + m[2], 'utf8'), pubKey, v7bBase64UrlToBuf(m[3]));
  if (!sigOk) throw new Error('BAD_SIGNATURE');
  const nowSec = Math.floor(Date.now() / 1000);
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)) throw new Error('BAD_ISS');
  if (claims.aud !== V7C_REMINDER_URL) throw new Error('BAD_AUD');
  if (String(claims.email || '').toLowerCase() !== V7C_SCHEDULER_SA_EMAIL.toLowerCase() || claims.email_verified !== true) throw new Error('BAD_CALLER');
  if (!Number.isFinite(claims.exp) || claims.exp <= nowSec) throw new Error('TOKEN_EXPIRED');
  if (!Number.isFinite(claims.iat) || claims.iat > nowSec + 60) throw new Error('TOKEN_FUTURE');
  return { email: V7C_SCHEDULER_SA_EMAIL, role: 'wa_scheduler' };
}

function v7cToMillis(v) {
  if (!v) return NaN;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'string') return Date.parse(v);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return NaN;
}

function v7cMapCollectionType(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'home' || s === 'home collection' || s === 'home_collection') return 'Home Collection';
  if (s === 'center' || s === 'centre' || s === 'center visit' || s === 'centre visit' ||
      s === 'centre_visit' || s === 'center_visit' || s === 'lab' || s === 'walk-in') return 'Centre Visit';
  return null;
}

function v7cParseTime(raw) {
  const s = String(raw || '').trim();
  let m = /^(\d{1,2}):(\d{2})\s*(AM|PM)\b/i.exec(s);
  if (m) {
    const h12 = Number(m[1]), min = Number(m[2]);
    if (h12 < 1 || h12 > 12 || min > 59) return null;
    const h24 = (h12 % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0);
    return String(h24).padStart(2, '0') + ':' + m[2];
  }
  m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m) {
    const h24 = Number(m[1]), min = Number(m[2]);
    if (h24 > 23 || min > 59) return null;
    return String(h24).padStart(2, '0') + ':' + m[2];
  }
  return null;
}

function v7cParseAppt(d) {
  const dateStr = typeof d.collection_date === 'string' ? d.collection_date.trim() : '';
  let ymd = /^(20\d\d)-(\d\d)-(\d\d)$/.test(dateStr) ? dateStr : null;
  let hhmm = v7cParseTime(d.collection_time);
  if ((!ymd || !hhmm) && typeof d.slot === 'string') {
    const sm = /^\s*(20\d\d-\d\d-\d\d)\s+(.+)$/.exec(d.slot);
    if (sm) {
      if (!ymd) ymd = sm[1];
      if (!hhmm) hhmm = v7cParseTime(sm[2]);
    }
  }
  if (!hhmm && ymd && d.lab_slots && typeof d.lab_slots === 'object' && !Array.isArray(d.lab_slots)) {
    const matches = [];
    for (const entry of Object.values(d.lab_slots)) {
      if (entry && typeof entry === 'object' && String(entry.date || '').trim() === ymd) {
        const t = v7cParseTime(entry.time);
        if (t) matches.push(t);
      }
    }
    if (matches.length) {
      matches.sort();
      hhmm = matches[0];
    }
  }
  if (!ymd || !hhmm) return null;
  const dm = /^(20\d\d)-(\d\d)-(\d\d)$/.exec(ymd);
  const tm = /^(\d\d):(\d\d)$/.exec(hhmm);
  if (!dm || !tm) return null;
  const year = Number(dm[1]), month = Number(dm[2]), day = Number(dm[3]);
  const hour = Number(tm[1]), min = Number(tm[2]);
  const utcCheck = new Date(Date.UTC(year, month - 1, day, hour, min));
  if (utcCheck.getUTCFullYear() !== year || utcCheck.getUTCMonth() !== month - 1 || utcCheck.getUTCDate() !== day) return null;
  return { slotIso: ymd + 'T' + hhmm, apptMs: utcCheck.getTime() - 330 * 60000 };
}

function v7cReminderDataFromBooking(d, orderId, nowMs, checkWindow = true) {
  if (!d || typeof orderId !== 'string' || !/^ORD-[A-Z0-9-]{1,35}$/.test(orderId)) return { ok: false, reason: 'BAD_ID' };
  if (d.order_id !== orderId) return { ok: false, reason: 'ORDER_ID_MISMATCH' };
  const status = String(d.status || '').trim();
  if (!V7C_ALLOWED_STATUSES.has(status)) return { ok: false, reason: 'STATUS_SKIP' };
  if (d.sample_collected_at) return { ok: false, reason: 'ALREADY_COLLECTED' };
  if (typeof d.sample_collected_by === 'string' && d.sample_collected_by.trim().length > 0) return { ok: false, reason: 'ALREADY_COLLECTED' };
  const uid = typeof d.uid === 'string' ? d.uid.trim() : '';
  if (!uid || !(d.whatsapp_updates_requested === true || d.booked_by_admin === true)) return { ok: false, reason: 'NO_BOOKING_OPTIN' };
  const phone = indianPhone(d.mobile);
  if (!phone) return { ok: false, reason: 'BAD_PHONE' };
  const collectionType = v7cMapCollectionType(d.fulfillment);
  if (!collectionType) return { ok: false, reason: 'BAD_FULFILLMENT' };
  const appt = v7cParseAppt(d);
  if (!appt) return { ok: false, reason: 'BAD_DATETIME' };
  const deltaMs = appt.apptMs - nowMs;
  if (checkWindow && (deltaMs < V7C_WINDOW_MIN_MS || deltaMs > V7C_WINDOW_MAX_MS)) return { ok: false, reason: 'OUT_OF_WINDOW' };
  const cMs = v7cToMillis(d.confirmed_at);
  const crMs = v7cToMillis(d.created_at);
  const ageAnchor = Math.max(Number.isFinite(cMs) ? cMs : -Infinity, Number.isFinite(crMs) ? crMs : -Infinity);
  if (checkWindow && Number.isFinite(ageAnchor) && nowMs - ageAnchor < V7C_MIN_BOOKING_AGE_MS) {
    return { ok: false, reason: 'TOO_RECENTLY_BOOKED' };
  }
  const params = templateParams('appointment_reminder', [String(d.patient_name || ''), orderId, appt.slotIso, collectionType]);
  if (!params) return { ok: false, reason: 'BAD_PARAMS' };
  return { ok: true, data: { phone, uid, params, eventKey: 'appointment-reminder-v7c:' + orderId + ':' + appt.slotIso } };
}

exports.whatsappAutoAppointmentReminder = onRequest({
  ...base,
  concurrency: 1,
  maxInstances: 1,
  secrets: [accessToken],
}, async (req, res) => {
  noCache(res);
  if (req.method !== 'POST') return fail(res, 405, 'METHOD_NOT_ALLOWED');
  try {
    let caller;
    try { caller = await v7cVerifySchedulerOidc(req.get('authorization')); }
    catch { return fail(res, 401, 'INVALID_SCHEDULER_TOKEN'); }
    const settings = await waAutoSettings.get();
    if (settings.get('appointmentReminderEnabled') !== true) {
      return res.json({ status: 'skipped', reason: 'AUTOMATION_OFF' });
    }
    const nowMs = Date.now();
    const todayIst = v7bIstDate(nowMs);
    const lookaheadIst = v7bIstDate(nowMs + V7C_WINDOW_MAX_MS + 15 * 60 * 1000);
    const [todaySnap, nextSnap] = await Promise.all([
      defaultDb.collection('bookings').where('collection_date', '==', todayIst).get(),
      lookaheadIst !== todayIst
        ? defaultDb.collection('bookings').where('collection_date', '==', lookaheadIst).get()
        : Promise.resolve({ docs: [] }),
    ]);
    const seen = new Set();
    const docs = [];
    for (const snap of [...todaySnap.docs, ...nextSnap.docs]) {
      if (seen.has(snap.id)) continue;
      seen.add(snap.id);
      docs.push(snap);
    }
    const counts = { scanned: docs.length, accepted: 0, skipped: 0, failed: 0 };
    const skipReasons = {};
    let attempted = 0;
    for (const snap of docs) {
      if (attempted >= V7C_MAX_PER_RUN) break;
      const evalRes = v7cReminderDataFromBooking(snap.data(), snap.id, nowMs, true);
      if (!evalRes.ok) {
        counts.skipped++;
        skipReasons[evalRes.reason] = (skipReasons[evalRes.reason] || 0) + 1;
        continue;
      }
      const cand = evalRes.data;
      const orderId = snap.id;
      const out = await v7bDispatchAutoTemplate({
        eventType: 'appointment_reminder',
        data: cand,
        operatorUid: 'svc:' + caller.email,
        recheckFn: async () => {
          const freshSnap = await defaultDb.collection('bookings').doc(orderId).get();
          if (!freshSnap.exists) return false;
          const fresh = v7cReminderDataFromBooking(freshSnap.data(), orderId, Date.now(), false);
          return fresh.ok &&
            fresh.data.eventKey === cand.eventKey &&
            fresh.data.phone === cand.phone &&
            fresh.data.uid === cand.uid &&
            JSON.stringify(fresh.data.params) === JSON.stringify(cand.params);
        }
      });
      if (out.body?.status === 'accepted') {
        attempted++;
        counts.accepted++;
      } else if (out.body?.status === 'skipped') {
        counts.skipped++;
        const r = String(out.body?.reason || 'SKIPPED');
        skipReasons[r] = (skipReasons[r] || 0) + 1;
      } else {
        attempted++;
        counts.failed++;
      }
    }
    return res.json({ status: 'ok', ...counts, skipReasons });
  } catch {
    safeLog('whatsapp_auto_reminder_unavailable');
    return fail(res, 503, 'AUTOMATION_UNAVAILABLE');
  }
});
