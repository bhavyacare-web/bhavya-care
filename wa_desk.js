const firebaseConfig = {
    apiKey: "AIzaSyC2nYH22wkYDhh-BWfHvkT-bQvdKLCxask",
    authDomain: "bhavya-care.firebaseapp.com",
    projectId: "bhavya-care",
    storageBucket: "bhavya-care.firebasestorage.app",
    messagingSenderId: "979254809111",
    appId: "1:979254809111:web:0181e0c97277a5d0d9c252",
    measurementId: "G-G82G4VWGGT"
};
if (!firebase.apps.length) { firebase.initializeApp(firebaseConfig); }

'use strict';

const WA_API_ORIGIN = 'https://asia-south1-bhavya-care.cloudfunctions.net/';
const FALLBACK_SUPER_ADMINS = new Set([
    'admin@bhavyadiagnostics.com',
    'contact@bhavyadiagnostics.com',
    'diagnosticsbhavya@gmail.com'
]);

const QUICK_REPLIES = [
    { label: 'Greeting', text: 'Hello! Thank you for contacting Bhavya Diagnostics, Bahadurgarh. How may we help you today?' },
    { label: 'Fasting (10-12 hrs)', text: 'For this test/package, 10–12 hours overnight fasting is recommended. Plain water is allowed.' },
    { label: 'Share Prescription', text: 'Please share a clear photo of your doctor\'s prescription here. We will share the exact test rates and details shortly.' },
    { label: 'Home Collection', text: 'Free home sample collection is available in Bahadurgarh (Basic orders ₹300+, VIP orders ₹100+). Would you like to book a slot?' },
    { label: 'Centre Location', text: 'Bhavya Diagnostics, Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh, Haryana – 124507 (Plus Code: MWPC+2M3 Bahadurgarh, Haryana).\nTimings: 7:00 AM – 8:00 PM (Daily).\nGoogle Maps: https://maps.app.goo.gl/uUmfKRmQhtz6GHZs9' },
    { label: 'Report Status', text: 'You can securely view and download your lab reports anytime by logging in at https://bhavyadiagnostics.com/patient_dashboard/patient_dashboard.html' },
    { label: 'Book Online', text: 'You can check live rates and book tests directly here: https://bhavyadiagnostics.com/booking/booking.html' },
    { label: 'Thank You', text: 'Thank you for choosing Bhavya Diagnostics! Please message us anytime if you need further assistance.' }
];

const TEMPLATES = Object.freeze({
    booking_confirmed: { title: 'Booking Confirmed', button: 'View Booking', fields: ['name', 'booking', 'date', 'collection'], body: 'Dear {{1}},\n\nYour booking with Bhavya Diagnostics has been successfully confirmed.\n\nBooking ID: {{2}}\nBooking Date: {{3}}\nSample Collection Date And Time : {{4}}\n\nYou can view your booking details by logging in to your patient account.\n\nFor any assistance regarding your booking, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.' },
    payment_confirmed: { title: 'Payment Received', button: 'View Booking', fields: ['name', 'booking', 'amount', 'paymentAt', 'mode'], body: 'Dear {{1}},\n\nWe have successfully received your payment for your booking with Bhavya Diagnostics.\n\nBooking ID: {{2}}\nAmount Paid: Rs. {{3}}\nPayment Date & Time: {{4}}\nPayment Mode: {{5}}\nPayment Status: Successful\n\nYou can view your booking and payment details by logging in to your patient account.\n\nFor any assistance regarding your payment, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.' },
    sample_collected: { title: 'Sample Collection Confirmed', button: 'Track Booking', fields: ['name', 'booking', 'collection'], body: 'Dear {{1}},\n\nYour sample has been successfully collected by Bhavya Diagnostics.\n\nBooking ID: {{2}}\nSample Collection Date & Time: {{3}}\n\nWe will notify you once your report is ready.\n\nYou can check your booking status by logging in to your patient account.\n\nFor any assistance, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.' },
    report_ready: { title: 'Your Report Is Ready', button: 'View Report', fields: ['name', 'booking'], body: 'Dear {{1}},\n\nYour report from Bhavya Diagnostics is now available.\n\nBooking ID: {{2}}\n\nYou can securely view and download your report by logging in to your patient account.\n\nPlease click the button below to access your report.\n\nFor any assistance regarding your report, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.' },
    appointment_reminder: { title: 'Appointment Reminder', button: 'View Appointment', fields: ['name', 'booking', 'appointment', 'collectionType'], body: 'Dear {{1}},\n\nThis is a friendly reminder about your upcoming appointment with Bhavya Diagnostics.\n\nBooking ID: {{2}}\nAppointment Date & Time: {{3}}\nCollection Type: {{4}}\n\nPlease be available at your scheduled appointment time.\n\nYou can view your appointment details by logging in to your patient account.\n\nIf you need any assistance or wish to reschedule your appointment, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.' }
});

const TEMPLATE_FIELDS = Object.freeze({
    name: { label: 'Patient Name', type: 'text', max: 100 },
    booking: { label: 'Booking ID (ORD-...)', type: 'text', max: 40 },
    date: { label: 'Booking Date (IST)', type: 'date' },
    collection: { label: 'Collection Date & Time (IST)', type: 'datetime-local' },
    amount: { label: 'Amount Paid (INR)', type: 'text', max: 12 },
    paymentAt: { label: 'Payment Date & Time (IST)', type: 'datetime-local' },
    mode: { label: 'Payment Mode', options: ['UPI', 'Cash', 'Card', 'Bank Transfer', 'Wallet', 'Other'] },
    appointment: { label: 'Appointment Date & Time (IST)', type: 'datetime-local' },
    collectionType: { label: 'Collection Type', options: ['Home Collection', 'Centre Visit'] }
});

const MEDIA_EXT = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/zip': 'zip',
    'text/plain': 'txt', 'text/csv': 'csv',
    'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr', 'audio/wav': 'wav',
    'video/mp4': 'mp4', 'video/3gpp': '3gp'
};
const SEND_MEDIA_MIMES = new Set([
    'image/jpeg', 'image/png', 'application/pdf',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain', 'text/csv', 'audio/mpeg', 'audio/ogg', 'audio/mp4', 'audio/aac', 'video/mp4'
]);

const state = {
    user: null,
    staffName: '',
    staffRole: '',
    conversations: [],
    filter: 'all',
    selectedPhone: null,
    activeMessages: [],
    soundOn: false,
    audioCtx: null,
    lastIncomingTotal: null,
    pollTimer: null,
    sending: false,
    mediaUrl: null,
    tplInputs: []
};

function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function makeReqId() {
    const rand = Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 10);
    return ('wd_' + Date.now() + '_' + rand).slice(0, 64);
}

function fmtTime(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    return sameDay
        ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
        : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function isWindowOpen(conv) {
    if (!conv || conv.optedOut || !conv.lastIncomingAt) return false;
    return Date.now() < (conv.lastIncomingAt + 24 * 60 * 60 * 1000);
}

function setStatus(msg, isErr = false) {
    const el = document.getElementById('waStatusStrip');
    if (!el) return;
    if (!msg) { el.style.display = 'none'; el.textContent = ''; return; }
    el.style.display = 'block';
    el.style.background = isErr ? '#fef2f2' : '#fffbeb';
    el.style.color = isErr ? '#991b1b' : '#92400e';
    el.textContent = msg;
}

async function waApi(pathAndQuery, opts = {}) {
    if (!state.user) throw new Error('Not signed in');
    const token = await state.user.getIdToken();
    const res = await fetch(WA_API_ORIGIN + pathAndQuery, {
        method: opts.method || 'GET',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
            Authorization: 'Bearer ' + token,
            ...(opts.body ? { 'Content-Type': 'application/json' } : {})
        },
        ...(opts.body ? { body: JSON.stringify(opts.body) } : {})
    });
    if (opts.rawBlob) {
        if (!res.ok) {
            const j = await res.json().catch(() => ({}));
            throw new Error(j.error || ('HTTP_' + res.status));
        }
        return res.blob();
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('HTTP_' + res.status));
    return data;
}

function playBeep() {
    if (!state.soundOn || !state.audioCtx || state.audioCtx.state !== 'running') return;
    try {
        const now = state.audioCtx.currentTime;
        for (const [off, hz] of [[0, 660], [0.14, 880]]) {
            const osc = state.audioCtx.createOscillator();
            const gain = state.audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.value = hz;
            gain.gain.setValueAtTime(0, now + off);
            gain.gain.linearRampToValueAtTime(0.14, now + off + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, now + off + 0.12);
            osc.connect(gain);
            gain.connect(state.audioCtx.destination);
            osc.start(now + off);
            osc.stop(now + off + 0.13);
        }
    } catch {}
}

window.waToggleSound = async function () {
    const btn = document.getElementById('waSoundBtn');
    if (state.soundOn) {
        state.soundOn = false;
        if (state.audioCtx) { try { await state.audioCtx.close(); } catch {} state.audioCtx = null; }
        btn.classList.remove('sound-on');
        btn.innerHTML = '<i class="fas fa-volume-mute"></i> <span>Sound OFF</span>';
        return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return setStatus('Browser does not support sound alerts.', true);
    try {
        state.audioCtx = new AudioCtor();
        await state.audioCtx.resume();
        state.soundOn = true;
        btn.classList.add('sound-on');
        btn.innerHTML = '<i class="fas fa-volume-up"></i> <span>Sound ON</span>';
        playBeep();
        setStatus('');
    } catch {
        setStatus('Tap Sound button again to enable audio.', true);
    }
};

function initStaticUI() {
    const qBar = document.getElementById('waQuickBar');
    if (qBar) {
        qBar.innerHTML = QUICK_REPLIES.map((q, i) =>
            `<button type="button" class="wa-qchip" onclick="waInsertQuickReply(${i})">${esc(q.label)}</button>`
        ).join('');
    }
    const tSel = document.getElementById('waTplSelect');
    if (tSel && tSel.options.length <= 1) {
        for (const [k, spec] of Object.entries(TEMPLATES)) {
            const opt = document.createElement('option');
            opt.value = k;
            opt.textContent = spec.title;
            tSel.appendChild(opt);
        }
    }
}

window.waInsertQuickReply = function (idx) {
    const item = QUICK_REPLIES[idx];
    const inp = document.getElementById('waDraftInput');
    if (!item || !inp) return;
    inp.value = inp.value.trim() ? (inp.value.trim() + '\n' + item.text) : item.text;
    waAutoResizeDraft(inp);
    inp.focus();
};

window.waAutoResizeDraft = function (el) {
    el.style.height = 'auto';
    el.style.height = Math.min(120, Math.max(44, el.scrollHeight)) + 'px';
};

window.waSetFilter = function (f) {
    state.filter = f;
    document.getElementById('waTabAll').classList.toggle('active', f === 'all');
    document.getElementById('waTabUnread').classList.toggle('active', f === 'unread');
    waRefreshAll(false);
};

window.waCloseMobileChat = function () {
    document.getElementById('waBodyGrid').classList.remove('chat-open');
    if (typeof waClearMediaViewer === 'function') waClearMediaViewer();
    document.getElementById('waQuoteDrawer')?.classList.remove('open');
    document.getElementById('waBtnQuoteDrawer')?.classList.remove('active');
    if (typeof window.__bhvSyncQuotePopupState === 'function') window.__bhvSyncQuotePopupState(false);
};

window.waToggleDrawer = function (which) {
    const map = {
        quote: ['waQuoteDrawer', 'waBtnQuoteDrawer'],
        attach: ['waAttachDrawer', 'waBtnAttachDrawer'],
        template: ['waTemplateDrawer', 'waBtnTplDrawer']
    };
    const isSameOpen = which !== 'none' && map[which] && document.getElementById(map[which][0])?.classList.contains('open');
    const target = isSameOpen ? 'none' : which;
    for (const [k, [dId, bId]] of Object.entries(map)) {
        const dEl = document.getElementById(dId);
        const bEl = document.getElementById(bId);
        if (dEl) dEl.classList.toggle('open', target === k);
        if (bEl) bEl.classList.toggle('active', target === k);
    }
    if (target === 'quote' && typeof waEnsureQuoteCatalog === 'function') {
        waEnsureQuoteCatalog(false);
        const rxOpenNow = !!document.getElementById('waMediaDrawer')?.classList.contains('open');
        if (window.innerWidth > 820 && !rxOpenNow) {
            setTimeout(() => document.getElementById('waQuoteSearchInp')?.focus(), 100);
        }
    }
    if (typeof window.__bhvSyncQuotePopupState === 'function') {
        window.__bhvSyncQuotePopupState(true);
    }
};

window.waClearMediaViewer = function () {
    if (state.mediaMeta && state.mediaMeta.pdfDoc && state.mediaMeta.pdfDoc.destroy) { try { state.mediaMeta.pdfDoc.destroy(); } catch {} }
    if (state.mediaUrl) { URL.revokeObjectURL(state.mediaUrl); state.mediaUrl = null; }
    state.mediaMeta = null;
    document.getElementById('waMediaContent').innerHTML = '';
    document.getElementById('waMediaDrawer').classList.remove('open');
};

window.waRenderList = function () {
    if (typeof waRenderTagFilters === 'function') waRenderTagFilters();
    const box = document.getElementById('waChatList');
    const q = String(document.getElementById('waSearchInput')?.value || '').trim().toLowerCase();
    const list = state.conversations.filter(c => {
        if (state.filter === 'unread' && !(c.unreadCount > 0)) return false;
        if (state.tagFilter && state.tagFilter !== 'all' && (c.tag || '') !== state.tagFilter) return false;
        if (!q) return true;
        return String(c.name || '').toLowerCase().includes(q) || String(c.phone || '').includes(q);
    });
    if (list.length === 0) {
        const msg = state.tagFilter && state.tagFilter !== 'all'
            ? 'No chats with this status tag.'
            : (state.filter === 'unread' ? 'No unread chats.' : 'No conversations found.');
        box.innerHTML = `<div class="wa-empty-list">${msg}</div>`;
        return;
    }
    const sortedList = [...list].sort((a, b) => ((b.needsStaff || b.tag === 'needs_staff') ? 1 : 0) - ((a.needsStaff || a.tag === 'needs_staff') ? 1 : 0) || ((b.lastActivityAt || 0) - (a.lastActivityAt || 0)));
    box.innerHTML = sortedList.map(c => {
        const name = c.name || c.patientName || ('+' + c.phone);
        const init = name.replace(/[^A-Za-z0-9]/g, '').slice(0, 1).toUpperCase() || 'P';
        const isSel = c.phone === state.selectedPhone;
        const winTxt = c.optedOut ? 'Opted Out' : (isWindowOpen(c) ? '24h Active' : 'Template Only');
        const tagHtml = typeof waTagBadgeHtml === 'function' ? waTagBadgeHtml(c.tag) : '';
        const cachedCrm = state.crmCache ? state.crmCache.get(c.phone)?.data : null;
        const tier = c.patientTier || (cachedCrm?.vip?.tier || '');
        const orders = Number.isFinite(Number(c.totalOrders)) ? Number(c.totalOrders) : (cachedCrm ? Number(cachedCrm.totalOrders || 0) : null);
        const kind = c.patientKind || (orders !== null ? (orders > 0 ? 'old' : 'new') : '');
        const needStaff = c.needsStaff === true || c.tag === 'needs_staff';
        const botPaused = c.botPausedUntil && c.botPausedUntil > Date.now();
        let metaPills = '';
        if (needStaff) metaPills += '<span class="wa-ls-pill wa-ls-staff">Needs Staff</span>';
        if (tier === 'vip') metaPills += '<span class="wa-ls-pill wa-ls-vip">VIP</span>';
        else if (tier === 'pending') metaPills += '<span class="wa-ls-pill wa-ls-pending">VIP Pending</span>';
        else if (tier === 'expired') metaPills += '<span class="wa-ls-pill wa-ls-expired">VIP Expired</span>';
        else if (tier === 'basic') metaPills += '<span class="wa-ls-pill wa-ls-basic">Basic</span>';
        else if (tier === 'new') metaPills += '<span class="wa-ls-pill wa-ls-new">New</span>';
        if (kind === 'old' && orders > 0) metaPills += `<span class="wa-ls-pill wa-ls-old">Old (${orders})</span>`;
        else if (kind === 'new' && tier !== 'new') metaPills += '<span class="wa-ls-pill wa-ls-new">New</span>';
        if (botPaused && !needStaff) metaPills += '<span class="wa-ls-pill wa-ls-paused">Bot Paused</span>';
        return `<button type="button" class="wa-chat-item ${isSel ? 'active' : ''} ${c.unreadCount > 0 ? 'unread' : ''} ${needStaff ? 'needs-staff' : ''}" onclick="waSelectChat('${esc(c.phone)}')">
            <div class="wa-avatar">${esc(init)}</div>
            <div class="wa-ci-mid">
                <div class="wa-ci-top">
                    <span class="wa-ci-name">${esc(name)}</span>
                    <span class="wa-ci-time">${esc(fmtTime(c.lastActivityAt))}</span>
                </div>
                <div class="wa-ci-sub">
                    <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">+${esc(c.phone)} &bull; ${winTxt}</span>
                    <span class="wa-ci-tags">${tagHtml}${c.unreadCount > 0 ? `<span class="wa-ci-badge">${c.unreadCount}</span>` : ''}</span>
                </div>
                ${metaPills ? `<div class="wa-list-status-row">${metaPills}</div>` : ''}
            </div>
        </button>`;
    }).join('');
};

window.waSelectChat = async function (phone) {
    state.selectedPhone = phone;
    waClearMediaViewer();
    waToggleDrawer('none');
    document.getElementById('waBodyGrid').classList.add('chat-open');
    waRenderList();
    updateActiveHeader();
    if (typeof waResetOnChatChange === 'function') waResetOnChatChange(phone);
    if (typeof waRenderCrmBar === 'function') waRenderCrmBar(phone);
    await loadActiveMessages(true);
};

function updateActiveHeader() {
    const conv = state.conversations.find(c => c.phone === state.selectedPhone);
    const nameEl = document.getElementById('waActiveName');
    const metaEl = document.getElementById('waActiveMeta');
    const sendBtn = document.getElementById('waSendTextBtn');
    const attBtn = document.getElementById('waBtnAttachDrawer');
    const tplBtn = document.getElementById('waBtnTplDrawer');
    const quoteBtn = document.getElementById('waBtnQuoteDrawer');
    if (!conv) {
        nameEl.textContent = 'Select a conversation';
        metaEl.textContent = 'Choose a patient chat from the left';
        metaEl.className = 'wa-ch-meta';
        sendBtn.disabled = true; attBtn.disabled = true; tplBtn.disabled = true;
        if (quoteBtn) quoteBtn.disabled = true;
        if (typeof waRenderCrmBar === 'function') waRenderCrmBar(null);
        return;
    }
    nameEl.textContent = (conv.name ? conv.name + ' ' : '') + '(+' + conv.phone + ')';
    const open = isWindowOpen(conv);
    if (conv.optedOut) {
        metaEl.textContent = 'Patient opted out of WhatsApp messages';
        metaEl.className = 'wa-ch-meta win-closed';
    } else if (open) {
        metaEl.textContent = '24-Hour Free Reply Window Active • Text, Image & PDF enabled';
        metaEl.className = 'wa-ch-meta win-open';
    } else {
        metaEl.textContent = '24-Hour Window Closed • Use Approved Template button to message';
        metaEl.className = 'wa-ch-meta win-closed';
    }
    const isNoteMode = state.composerMode === 'note';
    sendBtn.disabled = isNoteMode ? state.sending : (!open || state.sending);
    attBtn.disabled = !open || state.sending;
    tplBtn.disabled = conv.optedOut || state.sending;
    if (quoteBtn) quoteBtn.disabled = false;
    if (typeof waRenderQuoteUI === 'function' && document.getElementById('waQuoteDrawer')?.classList.contains('open')) waRenderQuoteUI();
}

async function loadActiveMessages(scrollToBottom) {
    if (!state.selectedPhone) return;
    const phone = state.selectedPhone;
    const box = document.getElementById('waMessagesBox');
    try {
        const data = await waApi('whatsappInbox?phone=' + encodeURIComponent(phone));
        if (state.selectedPhone !== phone) return;
        state.activeMessages = Array.isArray(data.messages) ? data.messages : [];
        if (state.activeMessages.length === 0) {
            box.innerHTML = '<div class="wa-placeholder">No messages in this conversation yet.</div>';
        } else {
            box.innerHTML = state.activeMessages.map((m, i) => {
                if (m.direction === 'note') {
                    const nBy = m.operatorName ? ` &bull; ${esc(m.operatorName)}` : '';
                    return `<div class="wa-bubble note"><div class="wa-note-head"><i class="fas fa-lock"></i> Internal Note${nBy}<span class="wa-note-tag">Staff Only</span></div><div class="wa-note-body">${esc(m.text || '')}</div><div class="wa-b-meta">${esc(fmtTime(m.at))}</div></div>`;
                }
                const isOut = m.direction === 'outgoing';
                const hasMedia = m.media && MEDIA_EXT[m.media.mime];
                const locHtml = typeof waRenderLocationCard === 'function' ? waRenderLocationCard(m) : '';
                const contactsHtml = typeof waRenderContactCards === 'function' ? waRenderContactCards(m) : '';
                const isNativeLoc = String(m.type || '').toLowerCase() === 'location';
                const isNativeContacts = String(m.type || '').toLowerCase() === 'contacts';
                const rawBodyTxt = m.text || (m.media?.caption) || (hasMedia ? '' : (isNativeLoc || isNativeContacts ? '' : `[${m.type || 'message'}]`));
                const hideAutoLocText = isNativeLoc && locHtml && (!rawBodyTxt || rawBodyTxt.trim().startsWith('📍') || rawBodyTxt.trim().toLowerCase() === '[location]');
                const hideAutoContactText = isNativeContacts && contactsHtml && (!rawBodyTxt || rawBodyTxt.trim().startsWith('👤') || rawBodyTxt.trim().toLowerCase() === '[contacts]');
                const bodyHtml = (hideAutoLocText || hideAutoContactText || !rawBodyTxt)
                    ? ''
                    : (typeof waLinkifyText === 'function' ? waLinkifyText(rawBodyTxt) : esc(rawBodyTxt));
                const mediaBtnLabel = hasMedia && typeof waFormatMediaBtnLabel === 'function'
                    ? waFormatMediaBtnLabel(m)
                    : (hasMedia ? `<i class="fas fa-file-download"></i> View / Download ${esc(m.media.filename || m.type)}` : '');
                const mediaHtml = hasMedia
                    ? `<div><button type="button" class="wa-media-btn" onclick="waViewMedia(${i})">${mediaBtnLabel}</button></div>`
                    : '';
                const senderHtml = isOut && m.operatorName
                    ? `<div class="wa-sender-lbl ${waIsBotSender(m.operatorName) ? 'bot' : ''}">${esc(m.operatorName)}</div>`
                    : '';
                const tickHtml = isOut ? waRenderStatusTick(m.status) : '';
                return `<div class="wa-bubble ${isOut ? 'out' : 'in'}">${senderHtml}${bodyHtml}${locHtml}${contactsHtml}${mediaHtml}<div class="wa-b-meta">${esc(fmtTime(m.at))}${tickHtml}</div></div>`;
            }).join('');
            if (scrollToBottom) box.scrollTop = box.scrollHeight;
        }
        if (typeof data.readThrough === 'number' && data.readThrough > 0) {
            const conv = state.conversations.find(c => c.phone === phone);
            if (conv && conv.unreadCount > 0) {
                waApi('whatsappUnread', { method: 'POST', body: { phone, readThrough: data.readThrough } })
                    .then(() => { conv.unreadCount = 0; waRenderList(); waPollUnreadSignal(); })
                    .catch(() => {});
            }
        }
    } catch (e) {
        setStatus('Could not load messages: ' + e.message, true);
    }
}

window.waViewMedia = async function (msgIdx) {
    const m = state.activeMessages[msgIdx];
    if (!m || !m.media || !state.selectedPhone) return;
    waClearMediaViewer();
    const drawer = document.getElementById('waMediaDrawer');
    const title = document.getElementById('waMediaTitle');
    const content = document.getElementById('waMediaContent');
    const fname = m.media.filename || 'attachment';
    const mime = m.media.mime || 'application/octet-stream';
    title.textContent = fname;
    content.innerHTML = '<div style="font-size:13px;color:#475569;padding:12px;"><i class="fas fa-spinner fa-spin"></i> Loading attachment securely...</div>';
    drawer.classList.add('open');
    try {
        const rawBlob = await waApi('whatsappMedia?phone=' + encodeURIComponent(state.selectedPhone) + '&message=' + encodeURIComponent(m.id), { rawBlob: true });
        const blob = rawBlob.type === mime ? rawBlob : new Blob([rawBlob], { type: mime });
        state.mediaUrl = URL.createObjectURL(blob);
        state.mediaMeta = { blob, mime, filename: fname, url: state.mediaUrl, extractedText: '', pdfDoc: null, pdfRendered: 0, pdfTextExtracted: false };

        const canForward = SEND_MEDIA_MIMES.has(mime) && (mime === 'application/pdf' ? blob.size <= 20 * 1024 * 1024 : blob.size <= 15 * 1024 * 1024);
        const isPdf = mime === 'application/pdf';
        const isDocx = mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        const isZip = mime === 'application/zip';
        const isText = mime === 'text/plain' || mime === 'text/csv';
        const hasCopyBtn = isPdf || isDocx || isZip || isText;
        const copyLabel = isZip ? 'Copy File List' : (isPdf ? 'Copy PDF Text' : 'Copy Text');

        const toolbarHtml = `<div class="wa-media-toolbar">
            <a href="${state.mediaUrl}" download="${esc(fname)}" class="wa-mtool-btn primary"><i class="fas fa-download"></i> Download</a>
            <button type="button" class="wa-mtool-btn" onclick="waShareCurrentMedia(this)"><i class="fas fa-share-alt"></i> Share</button>
            ${canForward ? `<button type="button" class="wa-mtool-btn" onclick="waToggleForwardPanel()"><i class="fas fa-share"></i> Forward in Desk</button>` : ''}
            ${hasCopyBtn ? `<button type="button" id="waCopyMediaTextBtn" class="wa-mtool-btn" onclick="waCopyCurrentMediaText(this)"><i class="fas fa-copy"></i> ${copyLabel}</button>` : ''}
            ${isPdf ? `<a href="${state.mediaUrl}" target="_blank" rel="noopener noreferrer" class="wa-mtool-btn"><i class="fas fa-external-link-alt"></i> Open Full</a>` : ''}
        </div>
        <div id="waForwardPanel" class="wa-fwd-panel" style="display:none;"></div>`;

        let previewHtml = '';
        if (mime.startsWith('image/')) {
            previewHtml = `<img src="${state.mediaUrl}" alt="${esc(fname)}">`;
        } else if (mime.startsWith('video/')) {
            previewHtml = `<video controls playsinline src="${state.mediaUrl}"></video>`;
        } else if (mime.startsWith('audio/')) {
            const vBadge = m.media.voice ? `<div class="wa-audio-badge"><i class="fas fa-microphone"></i> Voice Message (${esc(waFmtBytes(blob.size))})</div>` : `<div class="wa-audio-badge"><i class="fas fa-music"></i> Audio File (${esc(waFmtBytes(blob.size))})</div>`;
            previewHtml = `<div class="wa-audio-card">${vBadge}<audio controls src="${state.mediaUrl}"></audio></div>`;
        } else if (isPdf) {
            const bigNote = blob.size > 12 * 1024 * 1024
                ? `<div class="wa-pdf-warn"><i class="fas fa-info-circle"></i> Large report (${esc(waFmtBytes(blob.size))}). Showing 3 pages at a time for smooth phone preview &mdash; use <b>Open Full</b> or <b>Download</b> anytime.</div>`
                : '';
            previewHtml = `${bigNote}<div id="waPdfPreviewHost" class="wa-pdf-host"><div style="font-size:12.5px;color:#475569;padding:10px;"><i class="fas fa-spinner fa-spin"></i> Rendering PDF preview...</div></div>`;
        } else if (isDocx || isZip || isText) {
            previewHtml = `<div id="waDocPreviewHost" class="wa-doc-host"><div style="font-size:12.5px;color:#475569;padding:10px;"><i class="fas fa-spinner fa-spin"></i> Preparing document preview...</div></div>`;
        } else {
            previewHtml = `<div class="wa-doc-fallback"><i class="fas fa-file-alt" style="font-size:28px;color:#0759b8;"></i><div><strong>${esc(fname)}</strong><div style="font-size:11.5px;color:#64748b;margin-top:2px;">${esc(mime)} &bull; ${esc(waFmtBytes(blob.size))}</div><div style="font-size:11.5px;color:#475569;margin-top:4px;">Use <b>Download</b> or <b>Share</b> above to open this file.</div></div></div>`;
        }

        content.innerHTML = toolbarHtml + previewHtml;

        if (isPdf) void waRenderPdfPreview(blob, state.mediaUrl);
        else if (isDocx) void waRenderDocxPreview(blob);
        else if (isZip) void waRenderZipPreview(blob);
        else if (isText) void waRenderTextFilePreview(blob);
    } catch (e) {
        const msg = String(e?.message || e || '');
        const hint = /TOO_LARGE|413/i.test(msg)
            ? '<div style="font-size:12px;color:#475569;margin-top:5px;">This file exceeds the 25 MB WhatsApp Desk limit. Ask the sender/lab to share a compressed PDF (under 20 MB) or download via Patient Dashboard link.</div>'
            : '';
        content.innerHTML = `<div style="color:#b91c1c;font-size:13px;font-weight:700;padding:10px;">Failed to load attachment: ${esc(msg)}${hint}</div>`;
    }
};

window.waSendTextReply = async function () {
    if (state.composerMode === 'note') return waSaveInternalNote();
    const inp = document.getElementById('waDraftInput');
    const text = String(inp?.value || '').trim();
    if (!state.selectedPhone || !text || state.sending) return;
    state.sending = true;
    updateActiveHeader();
    setStatus('Sending reply...');
    try {
        await waApi('whatsappReply', { method: 'POST', body: { phone: state.selectedPhone, text, requestId: makeReqId() } });
        const sentConv = state.conversations.find(c => c.phone === state.selectedPhone);
        if (sentConv) {
            sentConv.needsStaff = false;
            sentConv.botPausedUntil = Date.now() + 4 * 60 * 60 * 1000;
            if (sentConv.tag === 'needs_staff') sentConv.tag = '';
            waRenderList();
            waPaintCrmBadges(sentConv.phone, state.crmCache?.get(sentConv.phone)?.data || null, false);
        }
        inp.value = '';
        waAutoResizeDraft(inp);
        setStatus('');
        await loadActiveMessages(true);
    } catch (e) {
        setStatus('Send failed: ' + e.message, true);
    } finally {
        state.sending = false;
        updateActiveHeader();
    }
};

window.waSendAttachment = async function () {
    const f = document.getElementById('waFileInp')?.files?.[0];
    const cap = String(document.getElementById('waCaptionInp')?.value || '').trim();
    if (!state.selectedPhone || !f || state.sending) return setStatus('Please select a JPG, PNG, or PDF file.', true);
    const maxBytes = f.type === 'application/pdf' ? 20 * 1024 * 1024 : (f.type.startsWith('image/') ? 5 * 1024 * 1024 : 15 * 1024 * 1024);
    if (f.size > maxBytes) return setStatus('File is too large (Images max 5MB, PDF max 20MB, Docs/Audio/Video max 15MB).', true);
    state.sending = true;
    document.getElementById('waSendFileBtn').disabled = true;
    setStatus('Uploading & sending attachment...');
    try {
        const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
            reader.onerror = () => reject(new Error('File read error'));
            reader.readAsDataURL(f);
        });
        await waApi('whatsappSendMedia', {
            method: 'POST',
            body: { phone: state.selectedPhone, requestId: makeReqId(), mime: f.type, filename: f.name, caption: cap, base64 }
        });
        document.getElementById('waFileInp').value = '';
        document.getElementById('waCaptionInp').value = '';
        waToggleDrawer('none');
        setStatus('');
        await loadActiveMessages(true);
    } catch (e) {
        setStatus('Attachment failed: ' + e.message, true);
    } finally {
        state.sending = false;
        document.getElementById('waSendFileBtn').disabled = false;
    }
};

function fmtTemplateDate(val, withTime) {
    const re = withTime ? /^(20\d\d)-(\d\d)-(\d\d)T(\d\d):(\d\d)$/ : /^(20\d\d)-(\d\d)-(\d\d)$/;
    const m = re.exec(val);
    if (!m) return null;
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const [, y, mo, d, h = '00', min = '00'] = m;
    const hr = Number(h);
    return Number(d) + ' ' + months[Number(mo) - 1] + ' ' + y + (withTime ? ', ' + (hr % 12 || 12) + ':' + min + ' ' + (hr < 12 ? 'AM' : 'PM') : '');
}

window.waDrawTemplateFields = function () {
    const key = document.getElementById('waTplSelect').value;
    const wrap = document.getElementById('waTplFields');
    const prev = document.getElementById('waTplPreview');
    document.getElementById('waTplConsent').checked = false;
    wrap.innerHTML = '';
    state.tplInputs = [];
    if (!TEMPLATES[key]) { prev.style.display = 'none'; waUpdateTemplateBtn(); return; }
    for (const fKey of TEMPLATES[key].fields) {
        const def = TEMPLATE_FIELDS[fKey];
        const lbl = document.createElement('label');
        lbl.textContent = def.label;
        const inp = document.createElement(def.options ? 'select' : 'input');
        if (def.options) {
            inp.innerHTML = '<option value="">Choose...</option>' + def.options.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('');
        } else {
            inp.type = def.type;
            if (def.max) inp.maxLength = def.max;
        }
        inp.addEventListener('input', waUpdateTemplateBtn);
        inp.addEventListener('change', waUpdateTemplateBtn);
        lbl.appendChild(inp);
        wrap.appendChild(lbl);
        state.tplInputs.push({ key: fKey, el: inp });
    }
    waUpdateTemplateBtn();
};

window.waUpdateTemplateBtn = function () {
    const key = document.getElementById('waTplSelect').value;
    const prev = document.getElementById('waTplPreview');
    const btn = document.getElementById('waSendTplBtn');
    const consent = document.getElementById('waTplConsent').checked;
    if (!TEMPLATES[key]) { btn.disabled = true; prev.style.display = 'none'; return; }
    const rawVals = state.tplInputs.map(x => String(x.el.value || '').trim());
    const allFilled = rawVals.every(Boolean);
    if (allFilled) {
        const pretty = state.tplInputs.map(x => {
            const def = TEMPLATE_FIELDS[x.key];
            if (def.type === 'date' || def.type === 'datetime-local') return fmtTemplateDate(x.el.value, def.type === 'datetime-local') || x.el.value;
            return x.el.value.trim();
        });
        prev.textContent = TEMPLATES[key].body.replace(/\{\{(\d+)\}\}/g, (_, i) => pretty[Number(i) - 1] || '');
        prev.style.display = 'block';
    } else {
        prev.style.display = 'none';
    }
    btn.disabled = !(allFilled && consent && state.selectedPhone && !state.sending);
};

window.waSendTemplate = async function () {
    const key = document.getElementById('waTplSelect').value;
    if (!TEMPLATES[key] || !state.selectedPhone || state.sending) return;
    const values = state.tplInputs.map(x => String(x.el.value || '').trim());
    state.sending = true;
    waUpdateTemplateBtn();
    setStatus('Sending approved template...');
    try {
        await waApi('whatsappSendTemplate', {
            method: 'POST',
            body: { phone: state.selectedPhone, template: key, values, consentConfirmed: true }
        });
        document.getElementById('waTplSelect').value = '';
        waDrawTemplateFields();
        waToggleDrawer('none');
        setStatus('');
        await loadActiveMessages(true);
    } catch (e) {
        setStatus('Template failed: ' + e.message, true);
    } finally {
        state.sending = false;
        waUpdateTemplateBtn();
    }
};

async function waPollUnreadSignal() {
    if (!state.user) return;
    try {
        const res = await waApi('whatsappUnread?signal=1');
        const unread = Number(res.unreadConversations || 0);
        const chip = document.getElementById('waTopUnreadChip');
        if (chip) {
            chip.textContent = unread;
            chip.style.display = unread > 0 ? 'inline-block' : 'none';
        }
        document.title = unread > 0 ? `(${unread}) New WhatsApp — Bhavya Desk` : 'WhatsApp Desk — Bhavya Diagnostics';
        if (typeof res.incomingTotal === 'number') {
            if (state.lastIncomingTotal !== null && res.incomingTotal > state.lastIncomingTotal) {
                playBeep();
                await waRefreshAll(false);
            }
            state.lastIncomingTotal = res.incomingTotal;
        }
    } catch {}
}

window.waRefreshAll = async function (showNote) {
    if (!state.user) return;
    if (showNote) setStatus('Refreshing chats...');
    try {
        const q = state.filter === 'unread' ? 'whatsappInbox?unread=1' : 'whatsappInbox';
        const data = await waApi(q);
        state.conversations = Array.isArray(data.conversations) ? data.conversations : [];
        waRenderList();
        updateActiveHeader();
        if (state.selectedPhone) await loadActiveMessages(false);
        if (showNote) setStatus('');
    } catch (e) {
        setStatus('Refresh error: ' + e.message, true);
    }
};

async function checkStaffAuthorization(user) {
    const email = String(user.email || '').trim().toLowerCase();
    if (FALLBACK_SUPER_ADMINS.has(email)) return { ok: true, name: 'Super Admin', role: 'super_admin' };
    try {
        const snap = await firebase.firestore().collection('admin_roles').doc(email).get();
        if (snap.exists) {
            const d = snap.data() || {};
            const active = String(d.status || 'active').toLowerCase() !== 'inactive';
            if (active && (d.role === 'super_admin' || d.whatsapp_manage === true)) {
                return { ok: true, name: d.name || email, role: d.role || 'staff' };
            }
        }
    } catch {}
    return { ok: false };
}

window.waDeskLogin = async function (e) {
    e.preventDefault();
    const errEl = document.getElementById('waLoginErr');
    const btn = document.getElementById('waLoginBtn');
    errEl.textContent = '';
    btn.disabled = true;
    try {
        await firebase.auth().signInWithEmailAndPassword(
            document.getElementById('waEmailInp').value.trim(),
            document.getElementById('waPassInp').value
        );
    } catch (err) {
        errEl.textContent = err.message || 'Login failed.';
        btn.disabled = false;
    }
};

window.waDeskLogout = async function () {
    if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
    await firebase.auth().signOut();
    location.reload();
};

initStaticUI();
firebase.auth().onAuthStateChanged(async (user) => {
    const gate = document.getElementById('waLoginGate');
    const appEl = document.getElementById('waDeskApp');
    const chk = document.getElementById('waAuthChecking');
    const form = document.getElementById('waLoginForm');
    const errEl = document.getElementById('waLoginErr');
    if (!user) {
        state.user = null;
        if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
        chk.style.display = 'none';
        form.style.display = 'block';
        gate.style.display = 'flex';
        appEl.style.display = 'none';
        return;
    }
    const authz = await checkStaffAuthorization(user);
    if (!authz.ok) {
        chk.style.display = 'none';
        form.style.display = 'block';
        errEl.textContent = 'Access denied: WhatsApp Inbox Manage permission is not enabled for this account.';
        await firebase.auth().signOut();
        return;
    }
    state.user = user;
    state.staffName = authz.name;
    state.staffRole = authz.role;
    document.getElementById('waStaffLabel').textContent = `${authz.name} (${user.email})`;
    gate.style.display = 'none';
    appEl.style.display = 'flex';
    await waRefreshAll(false);
    waHandleDeepLinkPhone();
    await waPollUnreadSignal();
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') { waEnablePushAlerts(true); } else { waUpdatePushBtnUI(false); }
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(waPollUnreadSignal, 15000);
});


const WA_DESK_VAPID_KEY = "BB2D0jF63Tawg6qaqG8GkFmTpN2N-o30cGk6tt2-RpZHqL8CkRKT2LbvR_GehaFCRiSDaSNmII5b7Hi4RbFy2Zo";

// =======================================================
// WA DESK: PUSH ALERTS REGISTER + FOREGROUND LISTENER + DEEP-LINK CHAT
// =======================================================
function waUpdatePushBtnUI(enabled) {
    const btn = document.getElementById('waPushBtn');
    if (!btn) return;
    if (enabled) {
        btn.classList.add('sound-on');
        btn.innerHTML = '<i class="fas fa-bell"></i> <span>Alerts ON</span>';
        btn.title = 'Background WhatsApp Push Alerts are ON for this device';
    } else {
        btn.classList.remove('sound-on');
        btn.innerHTML = '<i class="far fa-bell-slash"></i> <span>Enable Alerts</span>';
        btn.title = 'Turn ON background phone/PC push alerts for new WhatsApp messages';
    }
}

let waFgPushBound = false;

window.waEnablePushAlerts = async function (silent = false) {
    try {
        if (!state.user || !state.user.email) return false;
        if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) {
            if (!silent) setStatus('Push notifications are not supported on this browser.', true);
            return false;
        }
        if (typeof firebase === 'undefined' || typeof firebase.messaging !== 'function') {
            if (!silent) setStatus('Messaging SDK not loaded. Refresh and try again.', true);
            return false;
        }

        let perm = Notification.permission;
        if (perm === 'default') {
            if (silent) { waUpdatePushBtnUI(false); return false; }
            perm = await Notification.requestPermission();
        }
        if (perm !== 'granted') {
            waUpdatePushBtnUI(false);
            if (!silent) setStatus('Notifications blocked. Please allow Notifications in browser site settings.', true);
            return false;
        }

        const swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
        await navigator.serviceWorker.ready;
        const messaging = firebase.messaging();

        if (!waFgPushBound) {
            waFgPushBound = true;
            messaging.onMessage((payload) => {
                const d = payload?.data || {};
                if (d.type === 'whatsapp_incoming') {
                    playBeep();
                    setStatus(`${d.title || 'New WhatsApp'}: ${d.body || ''}`);
                    waRefreshAll(false);
                    waPollUnreadSignal();
                }
            });
        }

        const token = await messaging.getToken({
            vapidKey: WA_DESK_VAPID_KEY,
            serviceWorkerRegistration: swReg
        });

        if (!token) {
            waUpdatePushBtnUI(false);
            return false;
        }

        const email = String(state.user.email || '').trim().toLowerCase();
        const safeEmail = email.replace(/[^a-z0-9]/gi, '_');
        const safeTail = token.slice(-18).replace(/[^a-zA-Z0-9]/g, '');
        const docId = `${safeEmail}_${safeTail}`;
        const device = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || '') ? 'mobile' : 'desktop';

        await firebase.firestore().collection('admin_fcm_tokens').doc(docId).set({
            email,
            name: state.staffName || 'Staff',
            role: state.staffRole || 'staff',
            device,
            status: 'active',
            token,
            updated_at: new Date().toISOString()
        }, { merge: true });

        waUpdatePushBtnUI(true);
        if (!silent) setStatus('Background WhatsApp Push Alerts enabled on this device!');
        return true;
    } catch (err) {
        waUpdatePushBtnUI(false);
        if (!silent) setStatus('Could not enable push alerts: ' + (err?.message || 'Error'), true);
        return false;
    }
};

function waHandleDeepLinkPhone() {
    try {
        const p = new URLSearchParams(window.location.search).get('phone');
        const clean = String(p || '').replace(/\D/g, '');
        if (/^[1-9]\d{6,14}$/.test(clean) && state.selectedPhone !== clean) {
            waSelectChat(clean);
        }
    } catch {}
}



// =======================================================
// PHASE 3: SHARED CHAT STATUS TAGS + MINI-CRM INFO STRIP
// =======================================================
const WA_TAG_DEFS = Object.freeze([
    { id: 'needs_staff', label: 'Needs Staff' },
    { id: 'rate_checked', label: 'Rate Checked' },
    { id: 'new_lead', label: 'New Lead' },
    { id: 'prescription', label: 'Prescription' },
    { id: 'booked', label: 'Booked' },
    { id: 'resolved', label: 'Resolved' }
]);
const WA_TAG_MAP = Object.freeze(Object.fromEntries(WA_TAG_DEFS.map(t => [t.id, t.label])));
const WA_CRM_TTL_MS = 60 * 1000;

state.tagFilter = 'all';
state.crmCache = new Map();

function waGetLocal10(phone) {
    const d = String(phone || '').replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) return d.slice(2);
    if (d.length >= 10) return d.slice(-10);
    return d;
}

function waTagBadgeHtml(tagId) {
    if (!tagId || !WA_TAG_MAP[tagId]) return '';
    return `<span class="wa-tag-pill tag-${esc(tagId)}">${esc(WA_TAG_MAP[tagId])}</span>`;
}

function waRenderTagFilters() {
    const wrap = document.getElementById('waTagFilters');
    if (!wrap) return;
    const counts = { all: state.conversations.length };
    for (const t of WA_TAG_DEFS) counts[t.id] = 0;
    for (const c of state.conversations) {
        if (c.tag && WA_TAG_MAP[c.tag]) counts[c.tag]++;
    }
    const items = [{ id: 'all', label: 'All Tags' }, ...WA_TAG_DEFS];
    wrap.innerHTML = items.map(it =>
        `<button type="button" class="wa-tf-chip ${state.tagFilter === it.id ? 'active' : ''}" onclick="waSetTagFilter('${it.id}')">${esc(it.label)} <span class="wa-tf-cnt">${counts[it.id] || 0}</span></button>`
    ).join('');
}

window.waSetTagFilter = function (tagId) {
    state.tagFilter = (tagId && (tagId === 'all' || WA_TAG_MAP[tagId])) ? tagId : 'all';
    waRenderList();
};

function waRenderCrmTagRow(phone) {
    const row = document.getElementById('waCrmTagRow');
    if (!row) return;
    const conv = state.conversations.find(c => c.phone === phone);
    const curTag = conv ? (conv.tag || '') : '';
    const byTxt = (conv && conv.tag && conv.tagBy) ? ` <span class="wa-tag-by">by ${esc(String(conv.tagBy).split('@')[0])}</span>` : '';
    row.innerHTML =
        `<span class="wa-crm-tag-lbl">Tag:</span>` +
        WA_TAG_DEFS.map(t =>
            `<button type="button" class="wa-tag-btn tag-${t.id} ${curTag === t.id ? 'active' : ''}" onclick="waSetChatTag('${t.id}')">${curTag === t.id ? '✓ ' : ''}${esc(t.label)}</button>`
        ).join('') +
        (curTag ? `<button type="button" class="wa-tag-btn tag-clear" onclick="waSetChatTag('')">Clear</button>` : '') +
        byTxt;
}

window.waSetChatTag = async function (nextTag) {
    const phone = state.selectedPhone;
    if (!phone) return;
    const conv = state.conversations.find(c => c.phone === phone);
    if (!conv) return;
    const targetTag = (nextTag && conv.tag === nextTag) ? '' : (WA_TAG_MAP[nextTag] ? nextTag : '');
    const prevTag = conv.tag || '';
    const prevBy = conv.tagBy || '';
    conv.tag = targetTag;
    conv.tagBy = targetTag ? (state.user?.email || '') : '';
    if (targetTag !== 'needs_staff') conv.needsStaff = false;
    waRenderList();
    waRenderCrmTagRow(phone);
    try {
        const res = await waApi('whatsappInbox', {
            method: 'POST',
            body: { phone, tag: targetTag }
        });
        conv.tag = res.tag || '';
        conv.tagBy = res.tagBy || '';
        waRenderList();
        waRenderCrmTagRow(phone);
        setStatus(conv.tag ? `Chat tagged as "${WA_TAG_MAP[conv.tag]}".` : 'Chat tag cleared.');
    } catch (e) {
        conv.tag = prevTag;
        conv.tagBy = prevBy;
        waRenderList();
        waRenderCrmTagRow(phone);
        setStatus('Could not save tag: ' + e.message, true);
    }
};

window.waCopyPhoneNumber = async function (num) {
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(num);
        } else {
            const ta = document.createElement('textarea');
            ta.value = num;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        }
        setStatus(`Copied mobile number: ${num}`);
    } catch {
        setStatus(`Mobile: ${num}`);
    }
};

function waTsToMs(v) {
    if (!v) return 0;
    if (typeof v === 'number') return v;
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
    const parsed = Date.parse(String(v));
    return Number.isFinite(parsed) ? parsed : 0;
}

function waExtractVipInfo(p) {
    if (!p) return { tier: 'new', label: 'New / Unregistered', expiry: '' };
    const plan = String(p.current_plan_status || p.plan || '').trim().toLowerCase();
    const pStatus = String(p.current_plan_status || p.status || '').trim().toLowerCase();
    const vd = (p.vip_details && typeof p.vip_details === 'object') ? p.vip_details : {};
    const rawExp = vd.end_date || vd.vip_end_date || p.vip_expiry || p.plan_expiry || p.vip_valid_till || p.vip_end_date || '';
    const isExpired = pStatus.includes('expir') || String(vd.vip_status || '').toLowerCase() === 'expired' || pStatus === 'inactive';
    if (plan === 'pending' || pStatus === 'pending') {
        return { tier: 'pending', label: 'VIP Pending', expiry: '' };
    }
    const isVip = (plan.includes('vip') || pStatus === 'vip' || pStatus.includes('vip_active')) && !isExpired;
    if (isVip) {
        const expTxt = rawExp ? ` (till ${String(rawExp).slice(0, 10)})` : '';
        return { tier: 'vip', label: 'VIP Member' + expTxt, expiry: String(rawExp || '') };
    }
    if ((plan.includes('vip') || vd.end_date) && isExpired) {
        return { tier: 'expired', label: 'Basic (VIP Expired)', expiry: String(rawExp || '') };
    }
    return { tier: 'basic', label: 'Basic Member', expiry: '' };
}

function waBuildPhoneVariants(phone) {
    const clean = String(phone || '').replace(/\D/g, '');
    const l10 = waGetLocal10(clean);
    return Array.from(new Set([l10, clean, clean ? ('+' + clean) : '', l10 ? ('91' + l10) : '', l10 ? ('+91' + l10) : ''].filter(Boolean))).slice(0, 10);
}

async function waFetchCrmData(phone, force = false) {
    const cached = state.crmCache.get(phone);
    if (!force && cached && (Date.now() - cached.at < WA_CRM_TTL_MS)) {
        return cached.data;
    }
    const fdb = firebase.firestore();
    const variants = waBuildPhoneVariants(phone);
    let patient = null;
    let permDenied = false;

    const tryQuery = async (promise) => {
        try { return await promise; }
        catch (e) {
            if (e && (e.code === 'permission-denied' || /permission/i.test(String(e.message || '')))) permDenied = true;
            return null;
        }
    };

    const [pSnap1, pSnap2, bSnap1] = await Promise.all([
        tryQuery(fdb.collection('patients').where('mobile', 'in', variants).limit(3).get()),
        tryQuery(fdb.collection('patients').where('mobile_number', 'in', variants).limit(3).get()),
        tryQuery(fdb.collection('bookings').where('mobile', 'in', variants).limit(20).get())
    ]);

    const pDoc = (pSnap1 && !pSnap1.empty ? pSnap1.docs[0] : null) || (pSnap2 && !pSnap2.empty ? pSnap2.docs[0] : null);
    if (pDoc) patient = { id: pDoc.id, ...(pDoc.data() || {}) };

    let bookings = bSnap1 && !bSnap1.empty ? bSnap1.docs.map(d => ({ id: d.id, ...(d.data() || {}) })) : [];
    const patUid = patient ? (patient.uid || patient.user_id || patient.id) : '';
    if (bookings.length === 0 && patUid) {
        const bSnap2 = await tryQuery(fdb.collection('bookings').where('uid', '==', patUid).limit(20).get());
        if (bSnap2 && !bSnap2.empty) bookings = bSnap2.docs.map(d => ({ id: d.id, ...(d.data() || {}) }));
    }

    bookings.sort((a, b) => waTsToMs(b.created_at || b.updated_at) - waTsToMs(a.created_at || a.updated_at));
    const latest = bookings[0] || null;
    const rawBal = patient ? (patient.wallet_balance ?? patient.current_wallet_balance ?? 0) : 0;
    const walletBal = Number.isFinite(Number(rawBal)) ? Number(rawBal) : 0;

    const data = {
        found: !!patient || bookings.length > 0,
        permDenied: permDenied && !patient && bookings.length === 0,
        vip: waExtractVipInfo(patient),
        patientName: patient ? String(patient.patient_name || patient.name || '').trim() : '',
        walletBal,
        totalOrders: bookings.length,
        latestOrder: latest ? {
            orderId: String(latest.order_id || latest.id || '').trim(),
            status: String(latest.status || 'Pending').trim(),
            amount: Number(latest.final_total || 0),
            payStatus: String(latest.payment_status || '').trim()
        } : null
    };
    state.crmCache.set(phone, { at: Date.now(), data });
    return data;
}

function waPaintCrmBadges(phone, data, loading = false) {
    const badgesEl = document.getElementById('waCrmBadges');
    const actsEl = document.getElementById('waCrmActions');
    if (!badgesEl || !actsEl) return;
    const l10 = waGetLocal10(phone);

    const curConv = state.conversations.find(c => c.phone === phone);
    const showResume = !!(curConv && (curConv.needsStaff || curConv.tag === 'needs_staff' || (curConv.botPausedUntil && curConv.botPausedUntil > Date.now())));
    actsEl.innerHTML =
        (showResume ? `<button type="button" class="wa-crm-act wa-resume-bot-btn" onclick="waResumeBot('${esc(phone)}')" title="Resume WhatsApp Chatbot"><i class="fas fa-robot"></i> <span>Resume Bot</span></button>` : '') +
        `<button type="button" class="wa-crm-act" onclick="waRenderCrmBar('${esc(phone)}', true)" title="Refresh patient info"><i class="fas fa-sync-alt"></i></button>` +
        `<button type="button" class="wa-crm-act" onclick="waCopyPhoneNumber('${esc(l10)}')" title="Copy 10-digit number"><i class="far fa-copy"></i> <span>Copy</span></button>` +
        `<a class="wa-crm-act wa-crm-act-primary" href="admin.html?wa_action=walkin&phone=${encodeURIComponent(l10)}" target="_blank" rel="noopener"><i class="fas fa-plus-circle"></i> <span>Book / Walk-in</span></a>` +
        `<a class="wa-crm-act" href="admin.html?wa_action=supersearch&q=${encodeURIComponent(l10)}" target="_blank" rel="noopener"><i class="fas fa-search"></i> <span>History</span></a>`;

    if (loading) {
        badgesEl.innerHTML = `<span class="wa-crm-chip chip-muted"><i class="fas fa-spinner fa-spin"></i> Loading patient info...</span>`;
        return;
    }
    if (!data || data.permDenied) {
        badgesEl.innerHTML = `<span class="wa-crm-chip chip-muted">CRM info unavailable for this role</span>`;
        return;
    }
    const vipCls = data.vip.tier === 'vip' ? 'chip-vip' : (data.vip.tier === 'pending' ? 'chip-vip' : (data.vip.tier === 'basic' ? 'chip-basic' : 'chip-new'));
    const vipIcon = data.vip.tier === 'vip' ? '<i class="fas fa-crown"></i> ' : '';
    let html = `<span class="wa-crm-chip ${vipCls}">${vipIcon}${esc(data.vip.label)}</span>`;
    if (data.found) {
        html += `<span class="wa-crm-chip chip-wallet"><i class="fas fa-wallet"></i> Wallet: &#8377;${esc(data.walletBal)}</span>`;
    }
    if (data.latestOrder) {
        const oid = data.latestOrder.orderId.startsWith('#') ? data.latestOrder.orderId : ('#' + data.latestOrder.orderId);
        const amt = data.latestOrder.amount > 0 ? ` • ₹${data.latestOrder.amount}` : '';
        html += `<span class="wa-crm-chip chip-order"><i class="fas fa-receipt"></i> ${esc(oid)} • ${esc(data.latestOrder.status)}${esc(amt)}${data.totalOrders > 1 ? ` (${data.totalOrders} orders)` : ''}</span>`;
    } else if (data.found) {
        html += `<span class="wa-crm-chip chip-muted">No orders yet</span>`;
    }
    badgesEl.innerHTML = html;
}

window.waRenderCrmBar = async function (phone, force = false) {
    const strip = document.getElementById('waCrmStrip');
    if (!strip) return;
    if (!phone) {
        strip.style.display = 'none';
        return;
    }
    strip.style.display = 'flex';
    waRenderCrmTagRow(phone);
    const cached = !force ? state.crmCache.get(phone) : null;
    if (cached && (Date.now() - cached.at < WA_CRM_TTL_MS)) {
        waPaintCrmBadges(phone, cached.data, false);
        return;
    }
    waPaintCrmBadges(phone, null, true);
    const data = await waFetchCrmData(phone, force);
    const cObj = state.conversations.find(c => c.phone === phone);
    if (cObj && data && !data.permDenied) {
        if (!cObj.patientTier && data.vip?.tier) cObj.patientTier = data.vip.tier;
        if (!Number.isFinite(Number(cObj.totalOrders))) cObj.totalOrders = Number(data.totalOrders || 0);
        if (!cObj.patientKind) cObj.patientKind = Number(data.totalOrders || 0) > 0 ? 'old' : 'new';
        waRenderList();
    }
    if (state.selectedPhone === phone) {
        waPaintCrmBadges(phone, data, false);
        if (typeof waSyncQuoteTierFromCrm === 'function') waSyncQuoteTierFromCrm(phone, data);
    }
};


window.bhvRateCalcMatcher = (function () {
// === BHAVYA STRICT PACKAGE-DUPLICATE COVERAGE MATCHER (v1) ===
const BHV_PKG_TYPES = new Set(['profile', 'package', 'discount_profile']);
function isPackageCatalogItem(s) {
    if (!s) return false;
    const idUp = String(s.service_id || '').trim().toUpperCase();
    if (idUp === 'VIP-FREE-001' || idUp === 'VIP-FREE-002') return true;
    return BHV_PKG_TYPES.has(String(s.service_type || '').toLowerCase().trim());
}
function normBhvTestName(s) {
    return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}
const BHV_PKG_LINE_RULES = [
    [/^(?:complete blood count\s*\(cbc\)|cbc\s*-\s*complete blood count|cbc)$/i, ['BD5052']],
    [/^(?:erythrocyte sedimentation rate\s*\(esr\)|esr)$/i, ['BD2080']],
    [/^blood sugar fasting$/i, ['BD6429']],
    [/^blood sugar$/i, ['BD6429', 'BD3298']],
    [/^hba1c\b/i, ['BD4235']],
    [/^urine sugar\s*\(fasting\)$/i, ['BD0113']],
    [/^liver function test\s*\(lft\)$/i, ['BD6700','BD3822','BD2811','BD2662','BD7967','BD1959','BD9459','BD7346','BD8291','BD2081','BD2969']],
    [/^kidney function test\s*\(kft\)$/i, ['BD9525','BD3300','BD3032','BD5593','BD7292']],
    [/^lipid profile$/i, ['BD3631','BD8146','BD6394','BD5344','BD8721','BD2176']],
    [/^thyroid profile\b/i, ['BD9168','BD3613','BD3849','BD2786']],
    [/^thyroid stimulating hormone\s*\(tsh\)$/i, ['BD2786']],
    [/^iron profile$/i, ['BD8914','BD6279','BD6774','BD7700']],
    [/^ferritin$/i, ['BD0448']],
    [/^vitamin d3$/i, ['BD9928']],
    [/^vitamin b12$/i, ['BD9339']],
    [/^folic acid$/i, ['BD0807']],
    [/^sgot\s*\/\s*ast$/i, ['BD3822']],
    [/^creatinine$/i, ['BD3300']],
    [/^total protein$/i, ['BD2081']],
    [/^calcium$/i, ['BD1127']],
    [/^urine examination$/i, ['BD9505']],
    [/^blood group$/i, ['BD1716']],
    [/^hiv 1\s*&\s*2 antibody$/i, ['BD8347','BD8749','BD1000']],
    [/^hepatitis b surface antigen\s*\(hbsag\)$/i, ['BD0557','BD5406']],
    [/^hepatitis c antibody\s*\(hcv\)$/i, ['BD3882','BD8193']],
    [/^vdrl$/i, ['BD5361']],
    [/^total ige$/i, ['BD3192']],
    [/^malaria parasite$/i, ['BD4551']],
    [/^widal test\s*\(typhoid\)$/i, ['BD1753','BD4506']],
    [/^c-reactive protein\s*\(crp\)$/i, ['BD1890']],
    [/^typhidot igm\s*&\s*igg$/i, ['BD3582','BD1739']],
    [/^dengue ns1 antigen$/i, ['BD6567','BD9548']],
    [/^hemoglobin electrophoresis\s*\(hplc\)$/i, ['BD7442']],
    [/^peripheral blood smear examination\s*\(ps\)$/i, ['BD6475']],
    [/^luteinizing hormone\s*\(lh\)$/i, ['BD8050']],
    [/^follicle stimulating hormone\s*\(fsh\)$/i, ['BD6830']],
    [/^prolactin$/i, ['BD5213']],
    [/^estradiol\s*\(e2\)$/i, ['BD0604']],
    [/^total testosterone$/i, ['BD9967']],
    [/^insulin\s*\(fasting\)$/i, ['BD8329']],
    [/^anti-mullerian hormone\s*\(amh\)$/i, ['BD4403']],
    [/^progesterone$/i, ['BD1408']],
    [/^ecg$/i, ['ECG2']],
    [/^pft$/i, ['PFT1']]
];
function getBhvPackageCoverage(pkgSvc) {
    const ids = new Set();
    const exactLines = new Set();
    const lines = String(pkgSvc?.description || '').split(/[\r\n|]+/).map(l => l.replace(/^[\s•\-*]+/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    let hasCbc = false, hasEsr = false;
    for (const line of lines) {
        for (const [re, mapped] of BHV_PKG_LINE_RULES) {
            if (re.test(line)) {
                mapped.forEach(x => ids.add(x));
                if (mapped.includes('BD5052')) hasCbc = true;
                if (mapped.includes('BD2080')) hasEsr = true;
            }
        }
        const nFull = normBhvTestName(line);
        if (nFull.length >= 3) exactLines.add(nFull);
        const nNoParen = normBhvTestName(line.replace(/\([^)]*\)/g, ''));
        if (nNoParen.length >= 3) exactLines.add(nNoParen);
    }
    if (hasCbc && hasEsr) ids.add('BD7213');
    return { ids, exactLines };
}
function isSingleCoveredByPackage(singleSvc, pkgSvc) {
    if (!singleSvc || !pkgSvc) return false;
    const sId = String(singleSvc.service_id || '').trim().toUpperCase();
    const pId = String(pkgSvc.service_id || '').trim().toUpperCase();
    if (!sId || sId === pId || /^SURP-/i.test(sId) || /^VIP-FREE/i.test(sId)) return false;
    if (isPackageCatalogItem(singleSvc)) return false;
    const cov = getBhvPackageCoverage(pkgSvc);
    if (cov.ids.has(sId)) return true;
    const rawName = String(singleSvc.service_name || '').trim();
    const nFull = normBhvTestName(rawName);
    const nNoParen = normBhvTestName(rawName.replace(/\([^)]*\)/g, ''));
    if (cov.exactLines.has(nFull)) return true;
    if (nNoParen.length >= 4 && !/\b(24|hour|spot|urine|free|ratio|culture|pcr|rna|dna|western|genotyp|pp|postprandial|random|ogtt|hs crp|ionized|with peripheral)\b/i.test(rawName) && cov.exactLines.has(nNoParen)) return true;
    return false;
}
// === END BHAVYA MATCHER ===
return { isPackageCatalogItem, isSingleCoveredByPackage };
})();

// =======================================================
// PHASE 4 (A + B): TICKS, STAFF LABELS, PRIVATE NOTES & RATE QUOTE DRAWER
// =======================================================
const WA_GAS_URL = "https://script.google.com/macros/s/AKfycbwIxSjlD6oVAGi4InT6Lb8RPg6NWrl7vpptoYrEG5HKPzPaadUp_0pVnN_1OZfJ7X_r/exec";
const WA_RC_POPULAR_QUERIES = [
    "CBC", "LFT", "KFT", "Lipid Profile", "Thyroid",
    "HbA1c", "Vitamin D3", "Vitamin B12", "BHAVYA GOLD", "BHAVYA PLATINUM"
];

state.composerMode = 'reply';
state.quote = {
    mode: 'basic',
    includeHomeColl: false,
    items: [],
    catalog: [],
    rules: {},
    loading: false,
    loaded: false,
    reqKey: '',
    reqId: '',
    tierAutoSetFor: ''
};

function waRenderStatusTick(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'read') return ' <span class="wa-tick tick-read" title="Read by patient"><i class="fas fa-check-double"></i></span>';
    if (s === 'delivered') return ' <span class="wa-tick tick-deliv" title="Delivered"><i class="fas fa-check-double"></i></span>';
    if (s === 'sent') return ' <span class="wa-tick tick-sent" title="Sent"><i class="fas fa-check"></i></span>';
    if (s === 'failed') return ' <span class="wa-tick tick-fail" title="Delivery failed"><i class="fas fa-exclamation-circle"></i> Failed</span>';
    if (s === 'accepted') return ' <span class="wa-tick tick-pend" title="Accepted by WhatsApp"><i class="fas fa-check"></i></span>';
    return '';
}

function waIsBotSender(name) {
    const n = String(name || '').toLowerCase();
    return n === 'auto bot' || n === 'auto update' || n === 'auto template';
}

window.waSetComposerMode = function (mode) {
    const next = mode === 'note' ? 'note' : 'reply';
    state.composerMode = next;
    const rBtn = document.getElementById('waModeReplyBtn');
    const nBtn = document.getElementById('waModeNoteBtn');
    const comp = document.getElementById('waComposerBox');
    const inp = document.getElementById('waDraftInput');
    const sendBtn = document.getElementById('waSendTextBtn');
    if (rBtn) rBtn.classList.toggle('active', next === 'reply');
    if (nBtn) nBtn.classList.toggle('active', next === 'note');
    if (comp) comp.classList.toggle('note-mode', next === 'note');
    if (inp) {
        inp.placeholder = next === 'note'
            ? 'Write a private internal note (NOT sent to patient)...'
            : 'Type a reply...';
    }
    if (sendBtn) {
        sendBtn.innerHTML = next === 'note'
            ? '<i class="fas fa-lock"></i> Save Note'
            : '<i class="fas fa-paper-plane"></i> Send';
    }
    updateActiveHeader();
};

window.waSaveInternalNote = async function () {
    const inp = document.getElementById('waDraftInput');
    const text = String(inp?.value || '').trim();
    if (!state.selectedPhone || !text || state.sending) return;
    if (text.length > 2000) return setStatus('Internal note max length is 2000 characters.', true);
    state.sending = true;
    updateActiveHeader();
    setStatus('Saving private internal note...');
    try {
        await waApi('whatsappInbox', {
            method: 'POST',
            body: { phone: state.selectedPhone, action: 'note', text, requestId: makeReqId() }
        });
        inp.value = '';
        waAutoResizeDraft(inp);
        waSetComposerMode('reply');
        setStatus('Private internal note saved (visible to staff only).');
        await loadActiveMessages(true);
    } catch (e) {
        setStatus('Could not save note: ' + e.message, true);
    } finally {
        state.sending = false;
        updateActiveHeader();
    }
};

function waResetOnChatChange(phone) {
    waSetComposerMode('reply');
    state.quote.reqKey = '';
    state.quote.reqId = '';
    if (phone && state.quote.tierAutoSetFor !== phone) {
        const cached = state.crmCache ? state.crmCache.get(phone) : null;
        if (cached && cached.data && cached.data.vip) {
            state.quote.mode = cached.data.vip.tier === 'vip' ? 'vip' : 'basic';
            state.quote.tierAutoSetFor = phone;
        }
    }
    if (typeof waRenderQuoteUI === 'function') waRenderQuoteUI();
}

function waSyncQuoteTierFromCrm(phone, crmData) {
    if (!phone || state.quote.tierAutoSetFor === phone) return;
    state.quote.mode = (crmData && crmData.vip && crmData.vip.tier === 'vip') ? 'vip' : 'basic';
    state.quote.tierAutoSetFor = phone;
    waRenderQuoteUI();
}

function waIsSellableForQuote(s) {
    if (!s || !s.service_id) return false;
    const idUp = String(s.service_id).trim().toUpperCase();
    if (idUp.startsWith('VIP-FREE-') || idUp.startsWith('SURP-')) return false;
    const st = String(s.status ?? 'active').trim().toLowerCase();
    if (['inactive', 'disabled', 'false', '0'].includes(st)) return false;
    const ty = String(s.service_type || '').toLowerCase().trim();
    if (/surprise[ _]package/i.test(ty)) return false;
    return Number(s.basic_price || s.service_price || 0) > 0;
}

function waGetUnitPrice(svc, mode) {
    const mrp = Math.round(Number(svc.service_price || svc.basic_price || 0));
    const basic = Math.round(Number(svc.basic_price || svc.service_price || 0));
    const vip = Math.round(Number(svc.vip_price || basic));
    const campRaw = Math.round(Number(svc.camp_price || 0));
    const camp = campRaw > 0 ? campRaw : basic;
    const price = mode === 'camp' ? camp : (mode === 'vip' ? vip : basic);
    return { mrp: Math.max(mrp, basic), basic, vip, camp, campFallback: campRaw <= 0, price };
}

function waComputeQuote(items, mode, includeHomeColl, rules) {
    const list = Array.isArray(items) ? items : [];
    const r = rules || {};
    const matcher = (typeof window !== 'undefined' && window.bhvRateCalcMatcher)
        ? window.bhvRateCalcMatcher
        : { isPackageCatalogItem: () => false, isSingleCoveredByPackage: () => false };

    const pkgs = list.filter(s => matcher.isPackageCatalogItem(s));
    let totalMrp = 0, basicSubtotal = 0, subtotal = 0, dupAvoidedTotal = 0, dupCount = 0;

    const rows = list.map(svc => {
        const p = waGetUnitPrice(svc, mode);
        const isPkg = matcher.isPackageCatalogItem(svc);
        let coveredBy = null;
        if (!isPkg) {
            for (const pkg of pkgs) {
                if (matcher.isSingleCoveredByPackage(svc, pkg)) {
                    coveredBy = pkg;
                    break;
                }
            }
        }
        if (coveredBy) {
            dupCount++;
            dupAvoidedTotal += p.price;
            return { svc, isPkg, coveredByName: coveredBy.service_name, mrp: p.mrp, basic: p.basic, effective: 0, campFallback: mode === 'camp' && p.campFallback };
        }
        totalMrp += p.mrp;
        basicSubtotal += p.basic;
        subtotal += p.price;
        return { svc, isPkg, coveredByName: '', mrp: p.mrp, basic: p.basic, effective: p.price, campFallback: mode === 'camp' && p.campFallback };
    });

    const stdFee = Math.max(0, Math.round(Number(r.home_collection_charge ?? 50)));
    const freeLimit = mode === 'vip'
        ? Math.max(0, Math.round(Number(r.free_collection_limit_vip ?? 100)))
        : Math.max(0, Math.round(Number(r.free_collection_limit_basic ?? 300)));

    let homeCollFee = 0;
    let homeCollReason = '';
    if (mode === 'camp') {
        homeCollReason = 'Camp Desk Only (No Home Collection)';
    } else if (!includeHomeColl || list.length === 0) {
        homeCollReason = list.length === 0 ? 'Add tests to calculate' : 'Centre Visit (₹0)';
    } else if (subtotal >= freeLimit) {
        homeCollReason = 'FREE (Order ≥ ₹' + freeLimit + ')';
    } else {
        homeCollFee = stdFee;
        homeCollReason = 'Below ₹' + freeLimit + ' free limit (+₹' + stdFee + ')';
    }

    const payable = subtotal + homeCollFee;
    const savingsVsMrp = Math.max(0, totalMrp - subtotal);
    const mrpPct = totalMrp > 0 ? Math.round((savingsVsMrp / totalMrp) * 100) : 0;
    const extraVsBasic = Math.max(0, basicSubtotal - subtotal);
    return { mode, rows, totalMrp, basicSubtotal, subtotal, homeCollFee, homeCollReason, freeLimit, payable, savingsVsMrp, mrpPct, extraVsBasic, dupAvoidedTotal, dupCount };
}

function waQuoteModeLabel(mode) {
    if (mode === 'vip') return 'VIP Member Rates';
    if (mode === 'camp') return 'Health Camp Rates';
    return 'Basic Rates';
}

function bhvParseSubTestLines(raw) {
    if (raw === null || raw === undefined) return [];
    let s = Array.isArray(raw) ? raw.join("\n") : String(raw);
    if (!s.trim()) return [];
    s = s.replace(/<style[\s\S]*?<\/style>/gi, " ")
         .replace(/<script[\s\S]*?<\/script>/gi, " ")
         .replace(/<br\s*\/?>/gi, "\n")
         .replace(/<\/(li|p|div|tr|h[1-6])>/gi, "\n")
         .replace(/<[^>]+>/g, " ")
         .replace(/&nbsp;/gi, " ")
         .replace(/&amp;/gi, "&")
         .replace(/&lt;/gi, "<")
         .replace(/&gt;/gi, ">")
         .replace(/&#39;/gi, "'")
         .replace(/&quot;/gi, '"');
    const cleanLead = (x) => String(x || "").replace(/^(?:[•*\-–—]+|\d+[.)]\s+)\s*/, "").replace(/\s+/g, " ").trim();
    const rawLines = s.split(/\r?\n|\s*\|\s*/).map(cleanLead).filter(Boolean);
    if (rawLines.length === 1 && /[,;]/.test(rawLines[0])) {
        return rawLines[0].split(/\s*[,;]\s*/).map(cleanLead).filter(Boolean);
    }
    return rawLines;
}

function bhvGetServiceIncludedTests(svc) {
    if (!svc || typeof svc !== "object") return [];
    const cands = [svc.included_tests, svc.test_list, svc.parameters, svc.description];
    for (let i = 0; i < cands.length; i++) {
        const items = bhvParseSubTestLines(cands[i]);
        if (items.length > 0) return items;
    }
    return [];
}

function bhvSplitQuoteForWhatsApp(fullText, maxBodyLen) {
    const text = String(fullText || "").trim();
    const hardLimit = 3950;
    const chunkCap = Math.min(3750, Number(maxBodyLen || 3700));
    if (!text) return [];
    if (text.length <= hardLimit) return [text];

    const lines = text.split("\n");
    const rawChunks = [];
    let cur = "";

    const pushPiece = (piece) => {
        if (!piece) return;
        if (!cur) {
            cur = piece;
        } else if ((cur.length + 1 + piece.length) <= chunkCap) {
            cur += "\n" + piece;
        } else {
            rawChunks.push(cur);
            cur = piece;
        }
    };

    for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        if (ln.length <= chunkCap) {
            pushPiece(ln);
        } else {
            let rem = ln;
            while (rem.length > chunkCap) {
                let cut = rem.lastIndexOf(" ", chunkCap);
                if (cut < Math.floor(chunkCap * 0.5)) cut = chunkCap;
                pushPiece(rem.slice(0, cut).trimEnd());
                rem = rem.slice(cut).trimStart();
            }
            if (rem) pushPiece(rem);
        }
    }
    if (cur) rawChunks.push(cur);

    const total = rawChunks.length;
    if (total === 1) return rawChunks;
    return rawChunks.map((body, idx) => {
        const head = idx === 0
            ? `(Part 1/${total})\n`
            : `(Part ${idx + 1}/${total} — Bhavya Diagnostics Quote)\n`;
        return head + body;
    });
}

function waBuildQuoteText(q) {
    const lines = [];
    lines.push('Bhavya Diagnostics — Rate Quotation');
    lines.push('Plan: ' + waQuoteModeLabel(q.mode));
    lines.push('--------------------------------');
    q.rows.forEach((row, i) => {
        const label = (i + 1) + '. ' + row.svc.service_name;
        if (row.coveredByName) {
            lines.push(label + ' — ₹0 (Included in ' + row.coveredByName + ')');
        } else {
            const tag = row.campFallback ? ' (Basic)' : '';
            lines.push(label + ' — ₹' + row.effective.toLocaleString('en-IN') + tag);
            if (row.isPkg) {
                const subTests = bhvGetServiceIncludedTests(row.svc);
                if (subTests.length > 0) {
                    lines.push('   Included Tests (' + subTests.length + '):');
                    subTests.forEach(t => lines.push('   • ' + t));
                }
            }
        }
    });
    lines.push('--------------------------------');
    if (q.totalMrp > q.subtotal) {
        lines.push('TOTAL ' + q.totalMrp.toLocaleString('en-IN') + ' ka hai, ' + q.subtotal.toLocaleString('en-IN') + ' me ho jayega');
        lines.push('Total MRP: ₹' + q.totalMrp.toLocaleString('en-IN'));
    }
    lines.push('Tests Subtotal: ₹' + q.subtotal.toLocaleString('en-IN'));
    if (q.mode === 'camp') {
        lines.push('Collection: Camp Desk Only (₹0)');
    } else {
        lines.push('Collection Charge: ' + (q.homeCollFee > 0 ? '₹' + q.homeCollFee : 'FREE (₹0)'));
    }
    lines.push('Estimated Total Payable: ₹' + q.payable.toLocaleString('en-IN'));
    if (q.savingsVsMrp > 0) {
        lines.push('Total Savings vs MRP: ₹' + q.savingsVsMrp.toLocaleString('en-IN') + ' (' + q.mrpPct + '% OFF)');
    }
    if (q.mode !== 'basic' && q.extraVsBasic > 0) {
        lines.push('Extra Savings vs Basic: ₹' + q.extraVsBasic.toLocaleString('en-IN'));
    }
    if (q.dupAvoidedTotal > 0) {
        lines.push('Duplicate Test Saved: ₹' + q.dupAvoidedTotal.toLocaleString('en-IN') + ' (' + q.dupCount + ' included free)');
    }
    lines.push('');
    lines.push('Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh');
    lines.push('Call / WhatsApp: 89501 12467');
    lines.push('bhavyadiagnostics.com');
    return lines.join('\n');
}

let waLastQuoteInfoCopy = '';

window.waOpenQuoteInfoModal = function (serviceId) {
    const sid = String(serviceId || '').trim();
    if (!sid) return;
    const svc = (state.quote.catalog || []).find(x => String(x.service_id) === sid)
        || (state.quote.items || []).find(x => String(x.service_id) === sid);
    const modal = document.getElementById('waQuoteInfoModal');
    const body = document.getElementById('waQuoteInfoBody');
    if (!svc || !modal || !body) return;

    const matcher = window.bhvRateCalcMatcher || { isPackageCatalogItem: () => /package|profile/i.test(String(svc.service_type || '')) };
    const isPkg = matcher.isPackageCatalogItem(svc);
    const mrp = Math.round(Number(svc.service_price || svc.basic_price || 0) || 0);
    const basic = Math.round(Number(svc.basic_price || svc.service_price || 0) || 0);
    const vip = Math.round(Number(svc.vip_price || basic) || 0);
    const campRaw = Math.round(Number(svc.camp_price || 0) || 0);
    const camp = campRaw > 0 ? campRaw : basic;
    const fasting = String(svc.fasting || 'Not specified').trim();
    const fastingReq = !!(fasting && !/^(not required|not specified|no|none)$/i.test(fasting));
    const reportTime = String(svc.reporting_time || svc.report_time || 'As per lab schedule').trim();
    const sampleType = String(svc.sample_type || svc.specimen || svc.sample || '').trim();
    const testCount = String(svc.number_of_test || svc.test_count || '').trim();
    const labs = String(svc.labs || svc.lab_name || 'Bhavya Diagnostics Partner Lab').trim();
    const category = String(svc.service_category || (isPkg ? 'Health Package' : 'Pathology Test')).trim();
    const secondName = String(svc.second_name || '').trim();
    const prepNote = String(svc.preparation || svc.pre_test_note || '').trim();
    const includedItems = bhvGetServiceIncludedTests(svc);

    waLastQuoteInfoCopy = [
        String(svc.service_name || 'Service') + (testCount ? ' (' + testCount + ')' : ''),
        'Category: ' + category,
        'Fasting: ' + fasting,
        'Reporting Time: ' + reportTime,
        sampleType ? 'Sample: ' + sampleType : '',
        'Rates — MRP: ₹' + mrp + ' | Basic: ₹' + basic + ' | VIP: ₹' + vip + ' | Camp: ₹' + camp + (campRaw <= 0 ? ' (Basic)' : ''),
        includedItems.length ? 'Included Tests (' + includedItems.length + '):\n• ' + includedItems.join('\n• ') : ''
    ].filter(Boolean).join('\n');

    const incHtml = includedItems.length > 0
        ? '<ul>' + includedItems.map(it => '<li>' + esc(it) + '</li>').join('') + '</ul>'
        : '<div style="font-size:12px;color:#475569;">No extra included test list available in Google Sheet for this item.</div>';

    body.innerHTML =
        '<div style="margin-bottom:4px;">' +
            '<span class="wa-qpkg-badge">' + (isPkg ? 'PACKAGE / PROFILE' : 'SINGLE TEST') + '</span> ' +
            '<span style="font-size:10.5px;font-weight:800;color:#475569;">' + esc(sid) + '</span>' +
        '</div>' +
        '<h3 class="wa-qi-title">' + esc(svc.service_name || 'Service') + '</h3>' +
        (secondName ? '<div class="wa-qi-sub">Also known as: ' + esc(secondName) + '</div>' : '<div style="margin-bottom:8px;"></div>') +
        '<div class="wa-qi-rates">' +
            '<div class="wa-qi-rcell"><small>MRP</small><strong>₹' + mrp.toLocaleString('en-IN') + '</strong></div>' +
            '<div class="wa-qi-rcell"><small>Basic</small><strong>₹' + basic.toLocaleString('en-IN') + '</strong></div>' +
            '<div class="wa-qi-rcell vip"><small>VIP</small><strong>₹' + vip.toLocaleString('en-IN') + '</strong></div>' +
            '<div class="wa-qi-rcell camp"><small>Camp' + (campRaw <= 0 ? ' (B)' : '') + '</small><strong>₹' + camp.toLocaleString('en-IN') + '</strong></div>' +
        '</div>' +
        '<div class="wa-qi-meta">' +
            '<div class="wa-qi-mcard' + (fastingReq ? ' fast' : '') + '"><small>Fasting</small><strong>' + esc(fasting) + '</strong></div>' +
            '<div class="wa-qi-mcard"><small>Reporting Time</small><strong>' + esc(reportTime) + '</strong></div>' +
            (testCount ? '<div class="wa-qi-mcard"><small>Total Tests / Params</small><strong>' + esc(testCount) + '</strong></div>' : '') +
            (sampleType ? '<div class="wa-qi-mcard"><small>Sample Type</small><strong>' + esc(sampleType) + '</strong></div>' : '') +
            '<div class="wa-qi-mcard"><small>Partner Lab(s)</small><strong>' + esc(labs) + '</strong></div>' +
            '<div class="wa-qi-mcard"><small>Category</small><strong>' + esc(category) + '</strong></div>' +
        '</div>' +
        (prepNote ? '<div class="wa-qi-mcard fast" style="margin-bottom:10px;"><small>Preparation Note</small>' + esc(prepNote) + '</div>' : '') +
        '<div class="wa-qi-inc">' +
            '<div class="wa-qi-inc-head"><i class="fas fa-list-ul"></i> ' + (isPkg ? 'Included Tests &amp; Profile Details' : 'Test Details &amp; Parameters') + (includedItems.length ? ' (' + includedItems.length + ')' : '') + '</div>' +
            incHtml +
        '</div>' +
        '<div class="wa-qi-actions">' +
            '<button type="button" class="wa-tool-btn" style="flex:1;justify-content:center;" onclick="waCopyQuoteInfoDetails()"><i class="far fa-copy"></i> Copy Details</button>' +
            '<button type="button" class="wa-tool-btn" style="flex:1;justify-content:center;" onclick="waCloseQuoteInfoModal()">Close</button>' +
        '</div>';

    modal.classList.add('open');
};

window.waCloseQuoteInfoModal = function () {
    const modal = document.getElementById('waQuoteInfoModal');
    if (modal) modal.classList.remove('open');
};

window.waCopyQuoteInfoDetails = async function () {
    if (!waLastQuoteInfoCopy) return;
    try {
        await navigator.clipboard.writeText(waLastQuoteInfoCopy);
        setStatus('Test / profile details copied.');
    } catch {
        setStatus('Copy blocked on this browser.', true);
    }
};

document.addEventListener('click', function (e) {
    const infoBtn = e.target && e.target.closest ? e.target.closest('[data-wq-info]') : null;
    if (infoBtn) {
        e.preventDefault();
        e.stopPropagation();
        window.waOpenQuoteInfoModal(infoBtn.getAttribute('data-wq-info'));
        return;
    }
    const modal = document.getElementById('waQuoteInfoModal');
    if (modal && e.target === modal) window.waCloseQuoteInfoModal();
}, true);

document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
        const modal = document.getElementById('waQuoteInfoModal');
        if (modal && modal.classList.contains('open')) window.waCloseQuoteInfoModal();
    }
});

window.waEnsureQuoteCatalog = async function (force = false) {
    if (!force && !state.quote.loaded) {
        try {
            const cSvc = JSON.parse(localStorage.getItem('bhavya_services_cache') || 'null');
            const cRules = JSON.parse(localStorage.getItem('bhavya_rules_cache') || 'null');
            if (Array.isArray(cSvc) && cSvc.length > 0) {
                state.quote.catalog = cSvc;
                state.quote.loaded = true;
            }
            if (cRules && typeof cRules === 'object') state.quote.rules = cRules;
        } catch {}
    }
    if (state.quote.loading) return;
    if (!force && state.quote.loaded && state.quote.catalog.length > 0) {
        waRenderQuoteUI();
    }
    state.quote.loading = true;
    const refBtn = document.getElementById('waQuoteRefreshBtn');
    if (refBtn) refBtn.disabled = true;
    try {
        const res = await fetch(WA_GAS_URL, {
            method: 'POST',
            body: JSON.stringify({ action: 'getBookingData', user_id: '', forceRefresh: !!force })
        });
        const json = await res.json();
        if (json?.status === 'success' && json.data) {
            state.quote.rules = json.data.rules || {};
            state.quote.catalog = Array.isArray(json.data.services) ? json.data.services : [];
            state.quote.loaded = true;
            try {
                localStorage.setItem('bhavya_services_cache', JSON.stringify(state.quote.catalog));
                localStorage.setItem('bhavya_rules_cache', JSON.stringify(state.quote.rules));
            } catch {}
        }
    } catch (e) {
        if (!state.quote.catalog.length) setStatus('Could not load rate catalog: ' + (e?.message || 'Network error'), true);
    } finally {
        state.quote.loading = false;
        if (refBtn) refBtn.disabled = false;
        waRenderQuoteUI();
    }
};

window.waSetQuoteMode = function (mode) {
    if (!['basic', 'vip', 'camp'].includes(mode)) return;
    state.quote.mode = mode;
    state.quote.reqKey = '';
    state.quote.reqId = '';
    waRenderQuoteUI();
};

window.waQuoteToggleHome = function (checked) {
    state.quote.includeHomeColl = !!checked;
    state.quote.reqKey = '';
    state.quote.reqId = '';
    waRenderQuoteUI();
};

window.waQuoteQuickChip = function (lbl) {
    const inp = document.getElementById('waQuoteSearchInp');
    if (!inp) return;
    inp.value = lbl;
    waRenderQuoteSearch();
    inp.focus();
};

window.waQuoteAddItem = function (serviceId) {
    const found = state.quote.catalog.find(s => String(s.service_id) === String(serviceId));
    if (!found) return;
    if (state.quote.items.some(x => String(x.service_id) === String(serviceId))) return;
    state.quote.items.push(found);
    state.quote.reqKey = '';
    state.quote.reqId = '';
    const inp = document.getElementById('waQuoteSearchInp');
    if (inp) inp.value = '';
    waRenderQuoteUI();
};

window.waQuoteRemoveItem = function (idx) {
    state.quote.items.splice(idx, 1);
    state.quote.reqKey = '';
    state.quote.reqId = '';
    waRenderQuoteUI();
};

window.waQuoteClearItems = function () {
    state.quote.items = [];
    state.quote.reqKey = '';
    state.quote.reqId = '';
    waRenderQuoteUI();
};

window.waRenderQuoteSearch = function () {
    const box = document.getElementById('waQuoteResults');
    const inp = document.getElementById('waQuoteSearchInp');
    if (!box || !inp) return;
    const q = String(inp.value || '').trim().toLowerCase();
    if (!q) { box.style.display = 'none'; box.innerHTML = ''; return; }
    const pool = state.quote.catalog.filter(waIsSellableForQuote);
    if (!pool.length) {
        box.innerHTML = `<div class="wa-qres-empty">${state.quote.loading ? 'Loading live Google Sheet catalog...' : 'Catalog empty. Tap Refresh Sheet above.'}</div>`;
        box.style.display = 'block';
        return;
    }
    const matcher = window.bhvRateCalcMatcher || { isPackageCatalogItem: () => false };
    const tokens = q.split(/\s+/).filter(Boolean);
    const matches = pool.filter(s => {
        const hay = [s.service_name, s.second_name, s.service_id, s.service_category, s.description].join(' ').toLowerCase();
        return tokens.every(t => hay.includes(t));
    }).sort((a, b) => {
        const an = String(a.service_name || '').toLowerCase();
        const bn = String(b.service_name || '').toLowerCase();
        const ae = an === q || an.includes(q) ? 0 : 1;
        const be = bn === q || bn.includes(q) ? 0 : 1;
        if (ae !== be) return ae - be;
        return (matcher.isPackageCatalogItem(a) ? 0 : 1) - (matcher.isPackageCatalogItem(b) ? 0 : 1);
    }).slice(0, 15);

    if (!matches.length) {
        box.innerHTML = `<div class="wa-qres-empty">No tests or packages found for "${esc(inp.value)}".</div>`;
        box.style.display = 'block';
        return;
    }
    box.innerHTML = matches.map(s => {
        const p = waGetUnitPrice(s, state.quote.mode);
        const added = state.quote.items.some(x => String(x.service_id) === String(s.service_id));
        const pkgBadge = matcher.isPackageCatalogItem(s) ? '<span class="wa-qpkg-badge">PKG</span> ' : '';
        return `<div class="wa-qres-row">
            <button type="button" class="wa-qres-main" onclick="waQuoteAddItem('${esc(s.service_id)}')" ${added ? 'disabled' : ''}>
                <span class="wa-qres-name">${pkgBadge}${esc(s.service_name)}</span>
                <span class="wa-qres-price">₹${p.price.toLocaleString('en-IN')} ${added ? '✓' : '+'}</span>
            </button>
            <button type="button" class="wa-qinfo-btn" data-wq-info="${esc(s.service_id)}" title="View included tests &amp; details" aria-label="View included tests and details">i</button>
        </div>`;
    }).join('');
    box.style.display = 'block';
};

window.waRenderQuoteUI = function () {
    const chipsBox = document.getElementById('waQuoteChips');
    if (chipsBox && !chipsBox.innerHTML) {
        chipsBox.innerHTML = WA_RC_POPULAR_QUERIES.map(lbl =>
            `<button type="button" class="wa-qchip" onclick="waQuoteQuickChip('${esc(lbl)}')">${esc(lbl)}</button>`
        ).join('');
    }
    document.querySelectorAll('.wa-qmode-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.qmode === state.quote.mode);
    });
    const homeRow = document.getElementById('waQuoteHomeRow');
    const homeChk = document.getElementById('waQuoteHomeToggle');
    const homeHint = document.getElementById('waQuoteHomeHint');
    if (homeRow) homeRow.style.display = state.quote.mode === 'camp' ? 'none' : 'flex';
    if (homeChk) homeChk.checked = !!state.quote.includeHomeColl;

    const q = waComputeQuote(state.quote.items, state.quote.mode, state.quote.includeHomeColl, state.quote.rules);
    if (homeHint) homeHint.textContent = q.homeCollReason;

    const cntEl = document.getElementById('waQuoteSelCount');
    if (cntEl) cntEl.textContent = `${state.quote.items.length} Selected`;

    const selBox = document.getElementById('waQuoteSelected');
    if (selBox) {
        if (!q.rows.length) {
            selBox.innerHTML = '<div class="wa-qres-empty">Search and add tests/packages above.</div>';
        } else {
            selBox.innerHTML = q.rows.map((row, idx) => {
                const sub = row.coveredByName
                    ? `<span class="wa-qdup-note">₹0 • Included in ${esc(row.coveredByName)}</span>`
                    : `<span class="wa-qitem-price">₹${row.effective.toLocaleString('en-IN')}${row.campFallback ? ' (Basic)' : ''}</span>`;
                return `<div class="wa-qsel-row">
                    <div class="wa-qsel-left">${row.isPkg ? '<span class="wa-qpkg-badge">PKG</span>' : ''}<span>${esc(row.svc.service_name)}</span> ${sub} <button type="button" class="wa-qinfo-btn" data-wq-info="${esc(row.svc.service_id)}" title="View included tests &amp; details" aria-label="View included tests and details">i</button></div>
                    <button type="button" class="wa-qrem-btn" onclick="waQuoteRemoveItem(${idx})" title="Remove">&times;</button>
                </div>`;
            }).join('');
        }
    }

    const prevEl = document.getElementById('waQuotePreview');
    const hasItems = q.rows.length > 0;
    if (prevEl) {
        if (hasItems) {
            prevEl.textContent = waBuildQuoteText(q);
            prevEl.style.display = 'block';
        } else {
            prevEl.textContent = '';
            prevEl.style.display = 'none';
        }
    }

    const conv = state.conversations.find(c => c.phone === state.selectedPhone);
    const canSend = !!conv && !conv.optedOut && isWindowOpen(conv) && hasItems && !state.sending;
    const copyBtn = document.getElementById('waQuoteCopyBtn');
    const draftBtn = document.getElementById('waQuoteDraftBtn');
    const sendBtn = document.getElementById('waQuoteSendBtn');
    const hintEl = document.getElementById('waQuoteHint');
    if (copyBtn) copyBtn.disabled = !hasItems;
    if (draftBtn) draftBtn.disabled = !hasItems;
    if (sendBtn) sendBtn.disabled = !canSend;
    if (hintEl) {
        if (!conv) hintEl.textContent = 'Select a chat to send.';
        else if (conv.optedOut) hintEl.textContent = 'Opted out — Copy Quote only.';
        else if (!isWindowOpen(conv)) hintEl.textContent = '24h window closed — use Copy Quote or Template.';
        else {
            const pCnt = hasItems ? bhvSplitQuoteForWhatsApp(prevEl ? prevEl.textContent : waBuildQuoteText(q)).length : 0;
            hintEl.textContent = hasItems ? `Total Payable: ₹${q.payable.toLocaleString('en-IN')}${pCnt > 1 ? ` (${pCnt} msgs)` : ''}` : 'Add tests to enable send.';
        }
    }
    waRenderQuoteSearch();
};

window.waCopyQuoteText = async function () {
    if (!state.quote.items.length) return;
    const txt = waBuildQuoteText(waComputeQuote(state.quote.items, state.quote.mode, state.quote.includeHomeColl, state.quote.rules));
    try {
        await navigator.clipboard.writeText(txt);
        setStatus('Rate quote copied to clipboard.');
    } catch {
        setStatus('Copy blocked — use Edit in Box.', true);
    }
};

window.waInsertQuoteToDraft = function () {
    if (!state.quote.items.length) return;
    const txt = waBuildQuoteText(waComputeQuote(state.quote.items, state.quote.mode, state.quote.includeHomeColl, state.quote.rules));
    const parts = bhvSplitQuoteForWhatsApp(txt);
    const inp = document.getElementById('waDraftInput');
    if (!inp) return;
    waSetComposerMode('reply');
    inp.value = parts.length > 1 ? parts[0] : txt;
    waAutoResizeDraft(inp);
    waToggleDrawer('none');
    inp.focus();
    if (parts.length > 1) {
        setStatus(`Quote has ${parts.length} parts (over 4096 chars). Inserted Part 1 — use "Send Quote" to auto-send all ${parts.length} parts, or Copy for full text.`);
    }
};

window.waSendQuoteToChat = async function () {
    if (!state.selectedPhone || !state.quote.items.length || state.sending) return;
    const conv = state.conversations.find(c => c.phone === state.selectedPhone);
    if (!conv || conv.optedOut || !isWindowOpen(conv)) {
        return setStatus('Cannot send quote: 24-hour reply window is closed or patient opted out.', true);
    }
    const fullText = waBuildQuoteText(waComputeQuote(state.quote.items, state.quote.mode, state.quote.includeHomeColl, state.quote.rules));
    const parts = bhvSplitQuoteForWhatsApp(fullText);
    const reqKey = state.selectedPhone + '|' + fullText;
    if (state.quote.reqKey !== reqKey || !state.quote.reqId) {
        state.quote.reqKey = reqKey;
        state.quote.reqId = makeReqId();
        state.quote.sentParts = {};
    }
    if (!state.quote.sentParts) state.quote.sentParts = {};
    const baseReqId = String(state.quote.reqId || makeReqId()).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 88);

    state.sending = true;
    waRenderQuoteUI();
    updateActiveHeader();
    setStatus(parts.length > 1 ? `Sending rate quote (${parts.length} parts)...` : 'Sending rate quote to chat...');
    try {
        for (let i = 0; i < parts.length; i++) {
            if (state.quote.sentParts[i]) continue;
            if (parts.length > 1) setStatus(`Sending quote Part ${i + 1} of ${parts.length}...`);
            let partReqId = parts.length === 1 ? baseReqId : (baseReqId + '_p' + (i + 1));
            if (partReqId.length < 16) partReqId = partReqId.padEnd(16, '0');
            await waApi('whatsappReply', {
                method: 'POST',
                body: { phone: state.selectedPhone, text: parts[i], requestId: partReqId }
            });
            state.quote.sentParts[i] = true;
        }
        state.quote.items = [];
        state.quote.reqKey = '';
        state.quote.reqId = '';
        state.quote.sentParts = {};
        waToggleDrawer('none');
        setStatus(parts.length > 1 ? `Full rate quote (${parts.length} parts) sent to WhatsApp chat.` : 'Rate quote sent to WhatsApp chat.');
        await loadActiveMessages(true);
    } catch (e) {
        setStatus('Quote send failed: ' + e.message, true);
    } finally {
        state.sending = false;
        waRenderQuoteUI();
        updateActiveHeader();
    }
};



window.waResumeBot = async function (phone) {
    if (!phone) return;
    try {
        setStatus('Resuming chatbot...');
        const res = await waApi('whatsappInbox', { method: 'POST', body: { action: 'resume_bot', phone } });
        const conv = state.conversations.find(c => c.phone === phone);
        if (conv) {
            conv.needsStaff = false;
            conv.botPausedUntil = null;
            conv.botMode = '';
            if (res && res.clearedTag && conv.tag === 'needs_staff') conv.tag = '';
        }
        waRenderList();
        if (state.selectedPhone === phone) {
            waRenderCrmTagRow(phone);
            waPaintCrmBadges(phone, state.crmCache?.get(phone)?.data || null, false);
        }
        setStatus('Chatbot resumed for this contact.');
        setTimeout(() => setStatus(''), 2200);
    } catch (e) {
        setStatus('Could not resume bot: ' + e.message, true);
    }
};


// =======================================================
// PHASE 4A-V3: FLOATING QUOTE POPUP + MOBILE RX SPLIT VIEW
// =======================================================
(function initBhvQuotePopupV3() {
    let quotePopupSize = 'split'; // 'split' | 'rx_big' | 'full' | 'mini'
    let rxZoomPct = 100;

    function findLatestRxMessageIndex() {
        const msgs = (typeof state !== 'undefined' && Array.isArray(state.activeMessages)) ? state.activeMessages : [];
        for (let i = msgs.length - 1; i >= 0; i--) {
            const m = msgs[i];
            if (!m || m.direction !== 'incoming' || !m.media || !m.media.mime) continue;
            const mime = String(m.media.mime).toLowerCase();
            if (mime.startsWith('image/') || mime === 'application/pdf') return i;
        }
        return -1;
    }

    function updateMiniSummary() {
        const el = document.getElementById('waQuoteMiniSummary');
        const emptyEl = document.getElementById('waQuotePrevEmpty');
        const prevEl = document.getElementById('waQuotePreview');
        const cnt = (typeof state !== 'undefined' && state.quote && Array.isArray(state.quote.items)) ? state.quote.items.length : 0;
        if (el) {
            let totalTxt = '';
            if (cnt > 0 && typeof waComputeQuote === 'function') {
                try {
                    const q = waComputeQuote(state.quote.items, state.quote.mode, state.quote.includeHomeColl, state.quote.rules);
                    totalTxt = ' • ₹' + Number(q.payable || 0).toLocaleString('en-IN');
                } catch {}
            }
            el.textContent = cnt + ' Selected' + totalTxt;
        }
        if (emptyEl && prevEl) {
            emptyEl.style.display = (prevEl.style.display === 'block' && prevEl.textContent.trim()) ? 'none' : 'block';
        }
    }

    function applyZoomUi() {
        document.documentElement.style.setProperty('--wa-rx-zoom', rxZoomPct + '%');
        const lbl = document.getElementById('waMediaZoomPct');
        if (lbl) lbl.textContent = rxZoomPct + '%';
    }

    function syncQuoteLayout() {
        const qd = document.getElementById('waQuoteDrawer');
        const md = document.getElementById('waMediaDrawer');
        const qOpen = !!(qd && qd.classList.contains('open'));
        const rxOpen = !!(md && md.classList.contains('open'));

        const vv = window.visualViewport;
        const vvH = Math.round((vv && vv.height) ? vv.height : window.innerHeight);
        const vvTop = Math.round((vv && vv.offsetTop) ? vv.offsetTop : 0);
        const vvBottom = Math.max(0, Math.round(window.innerHeight - (vvH + vvTop)));
        const isMob = window.innerWidth <= 820;

        document.documentElement.style.setProperty('--wa-vv-h', vvH + 'px');
        document.documentElement.style.setProperty('--wa-vv-top', vvTop + 'px');
        document.documentElement.style.setProperty('--wa-vv-bottom', vvBottom + 'px');

        const topBar = document.querySelector('.wa-topbar');
        const sideBar = document.querySelector('.wa-sidebar');
        const topH = topBar ? Math.round(topBar.getBoundingClientRect().bottom) : 56;
        const sideW = (!isMob && sideBar) ? Math.round(sideBar.getBoundingClientRect().right) : 0;
        document.documentElement.style.setProperty('--wa-desk-top-h', Math.max(40, topH) + 'px');
        document.documentElement.style.setProperty('--wa-desk-side-w', Math.max(0, sideW) + 'px');

        document.body.classList.toggle('wa-quote-open', qOpen);
        document.body.classList.toggle('wa-rx-split', qOpen && rxOpen);
        document.body.classList.toggle('wa-quote-mini', qOpen && quotePopupSize === 'mini');
        document.body.classList.toggle('wa-quote-full', qOpen && quotePopupSize === 'full');

        // Compute clean pixel heights so Rx top half & Quote bottom half never overlap
        let rxPx = 0;
        let qPx = 420;
        if (isMob) {
            const kbOpen = vvH < 540;
            if (qOpen && rxOpen) {
                if (quotePopupSize === 'mini') { qPx = 50; rxPx = Math.max(140, vvH - qPx); }
                else if (quotePopupSize === 'full') { qPx = Math.round(vvH * 0.90); rxPx = 0; }
                else if (quotePopupSize === 'rx_big') { rxPx = kbOpen ? Math.round(vvH * 0.42) : Math.round(vvH * 0.60); qPx = Math.max(185, vvH - rxPx); }
                else { rxPx = kbOpen ? Math.max(106, Math.round(vvH * 0.27)) : Math.round(vvH * 0.42); qPx = Math.max(210, vvH - rxPx); }
            } else if (qOpen) {
                if (quotePopupSize === 'mini') qPx = 50;
                else if (quotePopupSize === 'full') qPx = Math.round(vvH * 0.88);
                else qPx = kbOpen ? Math.round(vvH * 0.84) : Math.round(vvH * 0.66);
            }
        } else {
            const availH = Math.max(300, vvH - Math.max(40, topH));
            if (qOpen && rxOpen) {
                if (quotePopupSize === 'mini') { qPx = 50; rxPx = Math.max(180, availH - qPx - 18); }
                else if (quotePopupSize === 'full') { qPx = Math.min(Math.round(availH * 0.86), 760); rxPx = 0; }
                else if (quotePopupSize === 'rx_big') { rxPx = Math.round(availH * 0.56); qPx = Math.max(250, availH - rxPx - 18); }
                else { qPx = Math.min(Math.round(availH * 0.52), 480); rxPx = Math.max(180, availH - qPx - 18); }
            } else if (qOpen) {
                if (quotePopupSize === 'mini') qPx = 50;
                else if (quotePopupSize === 'full') qPx = Math.min(Math.round(availH * 0.84), 760);
                else qPx = Math.min(Math.round(availH * 0.58), 540);
            }
        }
        document.documentElement.style.setProperty('--wa-rx-px', rxPx + 'px');
        document.documentElement.style.setProperty('--wa-q-px', qPx + 'px');

        document.querySelectorAll('#waQuoteDrawer .size-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.qsize === quotePopupSize);
        });

        // Show/hide 1-tap Rx shortcut button inside Quote popup header
        const rxBtn = document.getElementById('waQuoteRxBtn');
        if (rxBtn) {
            const rxIdx = findLatestRxMessageIndex();
            rxBtn.style.display = rxIdx >= 0 ? 'inline-flex' : 'none';
            if (rxIdx >= 0) {
                rxBtn.innerHTML = rxOpen
                    ? '<i class="fas fa-eye-slash"></i> Hide Rx'
                    : '<i class="fas fa-file-medical"></i> Rx';
            }
        }

        updateMiniSummary();
    }

    window.__bhvSyncQuotePopupState = function (resetSizeOnOpen) {
        const qd = document.getElementById('waQuoteDrawer');
        if (resetSizeOnOpen && qd && qd.classList.contains('open')) {
            if (quotePopupSize === 'mini') quotePopupSize = 'split';
        }
        syncQuoteLayout();
    };

    window.waSetQuotePopupSize = function (mode) {
        if (!['split', 'rx_big', 'full', 'mini'].includes(mode)) return;
        quotePopupSize = mode;
        syncQuoteLayout();
    };

    window.waOpenLatestRxFromQuote = function () {
        const md = document.getElementById('waMediaDrawer');
        if (md && md.classList.contains('open')) {
            if (typeof waClearMediaViewer === 'function') waClearMediaViewer();
            if (quotePopupSize === 'rx_big') quotePopupSize = 'split';
            syncQuoteLayout();
            return;
        }
        const idx = findLatestRxMessageIndex();
        if (idx < 0) {
            if (typeof setStatus === 'function') setStatus('No image/PDF prescription found in this chat.', true);
            return;
        }
        if (quotePopupSize === 'full' || quotePopupSize === 'mini') quotePopupSize = 'split';
        if (typeof window.waViewMedia === 'function') {
            window.waViewMedia(idx);
            setTimeout(syncQuoteLayout, 80);
        }
    };

    window.waRxZoom = function (action) {
        if (action === 'in') rxZoomPct = Math.min(300, rxZoomPct + 35);
        else if (action === 'out') rxZoomPct = Math.max(75, rxZoomPct - 35);
        else rxZoomPct = 100;
        applyZoomUi();
    };

    // Wrap waRenderQuoteUI so mini summary & preview empty placeholder stay synced
    if (typeof window.waRenderQuoteUI === 'function' && !window.waRenderQuoteUI.__bhvV3Wrap) {
        const origRender = window.waRenderQuoteUI;
        window.waRenderQuoteUI = function () {
            const r = origRender.apply(this, arguments);
            updateMiniSummary();
            return r;
        };
        window.waRenderQuoteUI.__bhvV3Wrap = true;
    }

    // Wrap waSelectChat so previous patient's prescription never lingers
    if (typeof window.waSelectChat === 'function' && !window.waSelectChat.__bhvV3Wrap) {
        const origSelect = window.waSelectChat;
        window.waSelectChat = async function () {
            const prevPhone = (typeof state !== 'undefined') ? state.selectedPhone : null;
            const res = await origSelect.apply(this, arguments);
            if (prevPhone && typeof state !== 'undefined' && state.selectedPhone !== prevPhone) {
                rxZoomPct = 100;
                applyZoomUi();
            }
            setTimeout(syncQuoteLayout, 80);
            return res;
        };
        window.waSelectChat.__bhvV3Wrap = true;
    }

    // Wrap waDeskLogout so floating popup hides on logout
    if (typeof window.waDeskLogout === 'function' && !window.waDeskLogout.__bhvV3Wrap) {
        const origLogout = window.waDeskLogout;
        window.waDeskLogout = async function () {
            document.getElementById('waQuoteDrawer')?.classList.remove('open');
            document.getElementById('waBtnQuoteDrawer')?.classList.remove('active');
            syncQuoteLayout();
            return origLogout.apply(this, arguments);
        };
        window.waDeskLogout.__bhvV3Wrap = true;
    }

    // Observe drawer class toggles & message list updates
    const obs = new MutationObserver(() => syncQuoteLayout());
    ['waQuoteDrawer', 'waMediaDrawer'].forEach(id => {
        const el = document.getElementById(id);
        if (el) obs.observe(el, { attributes: true, attributeFilter: ['class'] });
    });
    const msgBox = document.getElementById('waMessagesBox');
    if (msgBox) {
        let msgTick = null;
        new MutationObserver(() => {
            clearTimeout(msgTick);
            msgTick = setTimeout(syncQuoteLayout, 60);
        }).observe(msgBox, { childList: true });
    }

    // Viewport / keyboard resize listeners
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', syncQuoteLayout);
        window.visualViewport.addEventListener('scroll', syncQuoteLayout);
    }
    window.addEventListener('resize', syncQuoteLayout);
    window.addEventListener('orientationchange', () => setTimeout(syncQuoteLayout, 180));
    document.addEventListener('focusin', (e) => {
        if (e.target && e.target.id === 'waQuoteSearchInp') {
            setTimeout(syncQuoteLayout, 120);
            setTimeout(syncQuoteLayout, 360);
        }
    });
    document.addEventListener('focusout', (e) => {
        if (e.target && e.target.id === 'waQuoteSearchInp') {
            setTimeout(syncQuoteLayout, 150);
        }
    });

    // Escape closes Info modal FIRST; only if Info modal closed does it close Quote popup
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const infoModal = document.getElementById('waQuoteInfoModal');
        if (infoModal && infoModal.classList.contains('open')) return;
        const qd = document.getElementById('waQuoteDrawer');
        if (qd && qd.classList.contains('open') && typeof waToggleDrawer === 'function') {
            waToggleDrawer('none');
        }
    });

    applyZoomUi();
    syncQuoteLayout();
})();


// =======================================================
// LOCATION PREVIEW CARD & CLICKABLE LINKS IN WHATSAPP DESK
// =======================================================
function waLinkifyText(raw) {
    const safe = esc(raw || '');
    return safe.replace(/https?:\/\/[^\s<>"']+/gi, (match) => {
        let url = match;
        let trail = '';
        while (/[.,)!?;:]+$/.test(url)) {
            trail = url.slice(-1) + trail;
            url = url.slice(0, -1);
        }
        if (!/^https?:\/\//i.test(url)) return match;
        return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="wa-chat-link">${url}</a>${trail}`;
    });
}

function waExtractCoordsFromUrl(url) {
    const u = String(url || '');
    const patterns = [
        /[?&](?:q|ll|destination|query)=(-?\d{1,2}\.\d+)\s*(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i,
        /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
        /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/
    ];
    for (const rx of patterns) {
        const m = rx.exec(u);
        if (!m) continue;
        const lat = Number(m[1]);
        const lng = Number(m[2]);
        if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
            return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
        }
    }
    return null;
}

function waExtractMapPreview(m) {
    if (m && m.location && typeof m.location === 'object') {
        const lat = Number(m.location.latitude);
        const lng = Number(m.location.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
            const latF = Number(lat.toFixed(6));
            const lngF = Number(lng.toFixed(6));
            const url = (typeof m.location.url === 'string' && /^https:\/\/(?:www\.)?google\.com\/maps\b/i.test(m.location.url.trim()))
                ? m.location.url.trim()
                : `https://www.google.com/maps?q=${latF},${lngF}`;
            return {
                source: 'pin',
                lat: latF,
                lng: lngF,
                name: String(m.location.name || '').trim(),
                address: String(m.location.address || '').trim(),
                url,
                embedUrl: `https://maps.google.com/maps?q=${latF},${lngF}&z=16&output=embed`
            };
        }
    }
    const txt = String(m?.text || '');
    const mapRx = /https?:\/\/(?:maps\.app\.goo\.gl\/[^\s<>"']+|goo\.gl\/maps\/[^\s<>"']+|(?:www\.|maps\.)?google\.[a-z.]+\/maps[^\s<>"']*)/i;
    const hit = mapRx.exec(txt);
    if (!hit) return null;
    let url = hit[0];
    while (/[.,)!?;:]+$/.test(url)) url = url.slice(0, -1);
    const coords = waExtractCoordsFromUrl(url);
    return {
        source: 'link',
        lat: coords ? coords.lat : null,
        lng: coords ? coords.lng : null,
        name: '',
        address: '',
        url,
        embedUrl: coords ? `https://maps.google.com/maps?q=${coords.lat},${coords.lng}&z=16&output=embed` : ''
    };
}

window.waCopyLocationLink = function (btn) {
    const url = btn?.getAttribute('data-copy-url') || '';
    if (!url) return;
    const orig = btn.innerHTML;
    const done = () => {
        btn.innerHTML = '<i class="fas fa-check"></i> Copied';
        setTimeout(() => { btn.innerHTML = orig; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done).catch(() => {
            try {
                const ta = document.createElement('textarea');
                ta.value = url;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                ta.remove();
                done();
            } catch {}
        });
    } else {
        try {
            const ta = document.createElement('textarea');
            ta.value = url;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
            done();
        } catch {}
    }
};

function waRenderLocationCard(m) {
    const info = waExtractMapPreview(m);
    if (!info) {
        if (String(m?.type || '').toLowerCase() === 'location') {
            return `<div class="wa-loc-card legacy"><div class="wa-loc-info"><div class="wa-loc-title"><i class="fas fa-map-marker-alt" style="color:#dc2626;"></i> Location received</div><div class="wa-loc-sub">Older location message (coordinates were not saved before map update). Ask patient to resend location pin.</div></div></div>`;
        }
        return '';
    }
    const frameHtml = info.embedUrl
        ? `<div class="wa-loc-frame"><iframe src="${esc(info.embedUrl)}" title="Shared Location Map Preview" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`
        : '';
    const titleTxt = info.name || (info.source === 'pin' ? 'Shared Location Pin' : 'Google Maps Location Link');
    const addrTxt = info.address && info.address !== info.name ? `<div class="wa-loc-sub">${esc(info.address)}</div>` : '';
    const coordTxt = (info.lat !== null && info.lng !== null)
        ? `<div class="wa-loc-coords">${esc(info.lat)}, ${esc(info.lng)}</div>`
        : '';
    return `<div class="wa-loc-card">${frameHtml}<div class="wa-loc-info"><div class="wa-loc-title"><i class="fas fa-map-marker-alt" style="color:#dc2626;"></i> ${esc(titleTxt)}</div>${addrTxt}${coordTxt}<div class="wa-loc-actions"><a href="${esc(info.url)}" target="_blank" rel="noopener noreferrer" class="wa-loc-btn primary"><i class="fas fa-directions"></i> Open in Google Maps</a><button type="button" class="wa-loc-btn" data-copy-url="${esc(info.url)}" onclick="waCopyLocationLink(this)"><i class="fas fa-copy"></i> Copy Link</button></div></div></div>`;
}


// =======================================================
// COMPLETE MEDIA PREVIEWS (LAZY PDF, DOCX, ZIP, TEXT, CONTACTS, SHARE & FORWARD)
// =======================================================
function waFmtBytes(n) {
    const b = Number(n || 0);
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
}

function waFormatMediaBtnLabel(m) {
    const mime = m?.media?.mime || '';
    const fname = m?.media?.filename || m?.type || 'Attachment';
    let icon = 'fa-file-download';
    let tag = 'File';
    if (mime === 'application/pdf') { icon = 'fa-file-pdf'; tag = 'PDF Preview'; }
    else if (mime.startsWith('image/')) { icon = 'fa-image'; tag = m?.type === 'sticker' ? 'Sticker' : 'Photo'; }
    else if (mime.startsWith('video/')) { icon = 'fa-video'; tag = 'Video'; }
    else if (mime.startsWith('audio/')) { icon = m?.media?.voice ? 'fa-microphone' : 'fa-music'; tag = m?.media?.voice ? 'Voice Note' : 'Audio'; }
    else if (mime.includes('word')) { icon = 'fa-file-word'; tag = 'Word Doc'; }
    else if (mime.includes('excel') || mime.includes('spreadsheet')) { icon = 'fa-file-excel'; tag = 'Excel'; }
    else if (mime === 'application/zip') { icon = 'fa-file-archive'; tag = 'ZIP Archive'; }
    else if (mime === 'text/plain' || mime === 'text/csv') { icon = 'fa-file-alt'; tag = 'Text'; }
    return `<i class="fas ${icon}"></i> ${tag}: ${esc(fname)}`;
}

function waRenderContactCards(m) {
    const list = Array.isArray(m?.contacts) ? m.contacts : [];
    if (!list.length) {
        if (String(m?.type || '').toLowerCase() === 'contacts') {
            return `<div class="wa-contact-card"><div class="wa-cc-name"><i class="fas fa-user-circle"></i> Contact received</div><div class="wa-cc-sub">Older contact card (details were not saved before update). Ask patient to resend.</div></div>`;
        }
        return '';
    }
    return list.map(c => {
        const phonesHtml = (Array.isArray(c.phones) ? c.phones : []).map(p => {
            const disp = p.phone || (p.wa_id ? ('+' + p.wa_id) : '');
            const tel = (p.phone || p.wa_id || '').replace(/[^\d+]/g, '');
            const copyVal = disp || tel;
            return `<div class="wa-cc-phone-row">
                <span class="wa-cc-phone"><i class="fas fa-phone-alt"></i> ${esc(disp)}${p.type ? ` <small>(${esc(p.type)})</small>` : ''}</span>
                <span class="wa-cc-acts">
                    ${tel ? `<a href="tel:${esc(tel)}" class="wa-cc-btn">Call</a>` : ''}
                    <button type="button" class="wa-cc-btn" data-copy-url="${esc(copyVal)}" onclick="waCopyLocationLink(this)">Copy</button>
                </span>
            </div>`;
        }).join('');
        const emailHtml = (Array.isArray(c.emails) && c.emails.length)
            ? `<div class="wa-cc-sub"><i class="fas fa-envelope"></i> ${esc(c.emails.join(', '))}</div>`
            : '';
        return `<div class="wa-contact-card">
            <div class="wa-cc-name"><i class="fas fa-address-card" style="color:#0759b8;"></i> ${esc(c.name || 'Shared Contact')}</div>
            ${c.org ? `<div class="wa-cc-sub">${esc(c.org)}</div>` : ''}
            ${phonesHtml || '<div class="wa-cc-sub">No phone number included</div>'}
            ${emailHtml}
        </div>`;
    }).join('');
}

let _waPdfJsPromise = null;
function waEnsurePdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (_waPdfJsPromise) return _waPdfJsPromise;
    _waPdfJsPromise = new Promise((resolve, reject) => {
        const sc = document.createElement('script');
        sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
        sc.crossOrigin = 'anonymous';
        sc.onload = () => {
            if (window.pdfjsLib) {
                window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                resolve(window.pdfjsLib);
            } else reject(new Error('pdfjsLib unavailable'));
        };
        sc.onerror = () => reject(new Error('Failed to load PDF viewer'));
        document.head.appendChild(sc);
    });
    return _waPdfJsPromise;
}

async function waRenderPdfPageRange(pdf, fromPage, toPage, blobUrl, scale) {
    const pagesWrap = document.getElementById('waPdfPagesWrap');
    if (!pagesWrap) return;
    for (let p = fromPage; p <= toPage; p++) {
        if (!state.mediaMeta || state.mediaMeta.url !== blobUrl) return;
        const page = await pdf.getPage(p);
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        canvas.className = 'wa-pdf-canvas';
        const ctx = canvas.getContext('2d');
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        if (!state.mediaMeta || state.mediaMeta.url !== blobUrl) return;
        const lbl = document.createElement('div');
        lbl.className = 'wa-pdf-pg-lbl';
        lbl.textContent = `Page ${p} of ${pdf.numPages}`;
        pagesWrap.appendChild(lbl);
        pagesWrap.appendChild(canvas);
        state.mediaMeta.pdfRendered = p;
        try {
            const tc = await page.getTextContent();
            const txt = tc.items.map(it => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
            if (txt) {
                state.mediaMeta.extractedText = (state.mediaMeta.extractedText ? state.mediaMeta.extractedText + '\n\n' : '') + `--- Page ${p} ---\n${txt}`;
            }
        } catch {}
    }
}

function waUpdatePdfMoreBtn() {
    const wrap = document.getElementById('waPdfMoreWrap');
    const meta = state.mediaMeta;
    if (!wrap || !meta || !meta.pdfDoc) return;
    const total = meta.pdfDoc.numPages;
    const done = meta.pdfRendered || 0;
    if (done >= total) {
        meta.pdfTextExtracted = true;
        wrap.innerHTML = '';
        return;
    }
    const rem = total - done;
    const nextBatch = Math.min(3, rem);
    wrap.innerHTML = `<button type="button" id="waPdfLoadMoreBtn" class="wa-pdf-more-btn" onclick="waLoadMorePdfPages()"><i class="fas fa-chevron-down"></i> Load Next ${nextBatch} Page${nextBatch > 1 ? 's' : ''} (${done}/${total} shown)</button>`;
}

window.waLoadMorePdfPages = async function () {
    const meta = state.mediaMeta;
    if (!meta || !meta.pdfDoc) return;
    const btn = document.getElementById('waPdfLoadMoreBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading pages...'; }
    const fromP = (meta.pdfRendered || 0) + 1;
    const toP = Math.min(meta.pdfDoc.numPages, fromP + 2);
    const scale = meta.blob && meta.blob.size > 5 * 1024 * 1024 ? 1.1 : 1.35;
    await waRenderPdfPageRange(meta.pdfDoc, fromP, toP, meta.url, scale);
    waUpdatePdfMoreBtn();
};

async function waRenderPdfPreview(blob, blobUrl) {
    const host = document.getElementById('waPdfPreviewHost');
    if (!host) return;
    try {
        const pdfjs = await waEnsurePdfJs();
        const buf = await blob.arrayBuffer();
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
        if (!state.mediaMeta || state.mediaMeta.url !== blobUrl) { try { pdf.destroy(); } catch {} return; }
        state.mediaMeta.pdfDoc = pdf;
        state.mediaMeta.pdfRendered = 0;
        const firstBatch = Math.min(3, pdf.numPages);
        const scale = blob.size > 5 * 1024 * 1024 ? 1.1 : 1.35;
        host.innerHTML = `<div class="wa-pdf-meta">PDF Report &bull; ${pdf.numPages} page${pdf.numPages > 1 ? 's' : ''} (${esc(waFmtBytes(blob.size))})</div><div class="wa-pdf-pages" id="waPdfPagesWrap"></div><div id="waPdfMoreWrap" style="margin-top:8px;text-align:center;"></div>`;
        await waRenderPdfPageRange(pdf, 1, firstBatch, blobUrl, scale);
        waUpdatePdfMoreBtn();
    } catch {
        host.innerHTML = `<iframe src="${esc(blobUrl)}#toolbar=1&navpanes=0" class="wa-pdf-iframe" title="PDF Preview"></iframe>`;
    }
}

function waParseZipEntries(uint8) {
    const dv = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
    let eocd = -1;
    const minOff = Math.max(0, uint8.length - 65557);
    for (let i = uint8.length - 22; i >= minOff; i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd === -1) return [];
    const totalEntries = dv.getUint16(eocd + 10, true);
    const cdOffset = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder('utf-8');
    const entries = [];
    let pos = cdOffset;
    for (let idx = 0; idx < Math.min(totalEntries, 200) && pos + 46 <= uint8.length; idx++) {
        if (dv.getUint32(pos, true) !== 0x02014b50) break;
        const method = dv.getUint16(pos + 10, true);
        const compSize = dv.getUint32(pos + 20, true);
        const uncompSize = dv.getUint32(pos + 24, true);
        const nameLen = dv.getUint16(pos + 28, true);
        const extraLen = dv.getUint16(pos + 30, true);
        const cmtLen = dv.getUint16(pos + 32, true);
        const localOff = dv.getUint32(pos + 42, true);
        const name = dec.decode(uint8.subarray(pos + 46, pos + 46 + nameLen));
        entries.push({ name, method, compSize, uncompSize, localOff });
        pos += 46 + nameLen + extraLen + cmtLen;
    }
    return entries;
}

async function waReadZipEntryText(uint8, entry) {
    const dv = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
    const off = entry.localOff;
    if (off + 30 > uint8.length || dv.getUint32(off, true) !== 0x04034b50) return '';
    const nameLen = dv.getUint16(off + 26, true);
    const extraLen = dv.getUint16(off + 28, true);
    const dataStart = off + 30 + nameLen + extraLen;
    const slice = uint8.subarray(dataStart, dataStart + entry.compSize);
    if (entry.method === 0) return new TextDecoder('utf-8').decode(slice);
    if (entry.method === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([slice]).stream().pipeThrough(ds);
        const outBuf = await new Response(stream).arrayBuffer();
        return new TextDecoder('utf-8').decode(outBuf);
    }
    return '';
}

async function waRenderZipPreview(blob) {
    const host = document.getElementById('waDocPreviewHost');
    if (!host) return;
    try {
        const u8 = new Uint8Array(await blob.arrayBuffer());
        const entries = waParseZipEntries(u8);
        if (!entries.length) {
            host.innerHTML = `<div class="wa-doc-fallback">ZIP archive (${esc(waFmtBytes(blob.size))}) &mdash; download to inspect contents.</div>`;
            return;
        }
        const listText = entries.map(e => `${e.name} (${waFmtBytes(e.uncompSize)})`).join('\n');
        if (state.mediaMeta) state.mediaMeta.extractedText = listText;
        host.innerHTML = `<div class="wa-pdf-meta"><i class="fas fa-file-archive"></i> ZIP Contents &bull; ${entries.length} item(s) (${esc(waFmtBytes(blob.size))})</div>
            <div class="wa-zip-list">${entries.map(e => `<div class="wa-zip-item"><span><i class="fas ${e.name.endsWith('/') ? 'fa-folder' : 'fa-file'}"></i> ${esc(e.name)}</span><small>${esc(waFmtBytes(e.uncompSize))}</small></div>`).join('')}</div>`;
    } catch {
        host.innerHTML = `<div class="wa-doc-fallback">ZIP archive (${esc(waFmtBytes(blob.size))}) &mdash; use Download to open.</div>`;
    }
}

async function waRenderDocxPreview(blob) {
    const host = document.getElementById('waDocPreviewHost');
    if (!host) return;
    try {
        const u8 = new Uint8Array(await blob.arrayBuffer());
        const entries = waParseZipEntries(u8);
        const docEntry = entries.find(e => e.name === 'word/document.xml');
        if (!docEntry) throw new Error('No document.xml');
        const xml = await waReadZipEntryText(u8, docEntry);
        const plain = xml
            .replace(/<w:p\b[^>]*>/g, '\n')
            .replace(/<w:tab\b[^>]*\/>/g, '  ')
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
            .replace(/\n{3,}/g, '\n\n')
            .trim()
            .slice(0, 50000);
        if (state.mediaMeta) state.mediaMeta.extractedText = plain;
        host.innerHTML = `<div class="wa-pdf-meta"><i class="fas fa-file-word"></i> Word Document Preview (${esc(waFmtBytes(blob.size))})</div>
            <pre class="wa-text-preview">${esc(plain || '(No readable text found in document)')}</pre>`;
    } catch {
        host.innerHTML = `<div class="wa-doc-fallback">Word Document (${esc(waFmtBytes(blob.size))}) &mdash; use <b>Download</b> or <b>Share</b> to open.</div>`;
    }
}

async function waRenderTextFilePreview(blob) {
    const host = document.getElementById('waDocPreviewHost');
    if (!host) return;
    try {
        const txt = (await blob.text()).slice(0, 50000);
        if (state.mediaMeta) state.mediaMeta.extractedText = txt;
        host.innerHTML = `<div class="wa-pdf-meta"><i class="fas fa-file-alt"></i> Text Preview (${esc(waFmtBytes(blob.size))})</div>
            <pre class="wa-text-preview">${esc(txt)}</pre>`;
    } catch {
        host.innerHTML = `<div class="wa-doc-fallback">Text file (${esc(waFmtBytes(blob.size))}) &mdash; use Download to open.</div>`;
    }
}

window.waCopyCurrentMediaText = async function (btn) {
    const meta = state.mediaMeta;
    if (!meta) return;
    const orig = btn.innerHTML;
    if (meta.mime === 'application/pdf' && meta.pdfDoc && !meta.pdfTextExtracted && meta.pdfRendered < meta.pdfDoc.numPages) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Reading...';
        try {
            const maxExtract = Math.min(meta.pdfDoc.numPages, 40);
            for (let p = meta.pdfRendered + 1; p <= maxExtract; p++) {
                const page = await meta.pdfDoc.getPage(p);
                const tc = await page.getTextContent();
                const t = tc.items.map(it => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
                if (t) meta.extractedText = (meta.extractedText ? meta.extractedText + '\n\n' : '') + `--- Page ${p} ---\n${t}`;
            }
            meta.pdfTextExtracted = true;
        } catch {}
        btn.disabled = false;
    }
    const txt = meta.extractedText || '';
    if (!txt) {
        btn.innerHTML = orig;
        setStatus('No selectable text found (this may be a scanned/image PDF). Use Share or Download.', true);
        return;
    }
    const done = () => {
        btn.innerHTML = '<i class="fas fa-check"></i> Copied';
        setTimeout(() => { btn.innerHTML = orig; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done).catch(() => {
            try {
                const ta = document.createElement('textarea');
                ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done();
            } catch {}
        });
    } else {
        try {
            const ta = document.createElement('textarea');
            ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done();
        } catch {}
    }
};

window.waShareCurrentMedia = async function (btn) {
    const meta = state.mediaMeta;
    if (!meta || !meta.blob) return;
    try {
        const file = new File([meta.blob], meta.filename, { type: meta.mime });
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: meta.filename });
            return;
        }
    } catch (e) {
        if (e && e.name === 'AbortError') return;
    }
    setStatus('Direct app share is not supported on this desktop browser &mdash; downloading file so you can attach/share it.', false);
    const a = document.createElement('a');
    a.href = meta.url;
    a.download = meta.filename;
    a.click();
};

window.waToggleForwardPanel = function () {
    const panel = document.getElementById('waForwardPanel');
    if (!panel) return;
    if (panel.style.display !== 'none') { panel.style.display = 'none'; return; }
    const eligible = (state.conversations || []).filter(c => isWindowOpen(c));
    if (!eligible.length) {
        panel.innerHTML = `<div style="font-size:12px;color:#b45309;font-weight:700;">No chats currently have an open 24-hour WhatsApp window for forwarding.</div>`;
        panel.style.display = 'block';
        return;
    }
    panel.innerHTML = `<div style="font-size:11.5px;font-weight:800;color:#0f172a;margin-bottom:6px;"><i class="fas fa-share"></i> Forward this file to an open WhatsApp chat (24h window active):</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <select id="waFwdTargetPhone" style="flex:1;min-width:170px;padding:6px 8px;border:1px solid #cbd5e1;border-radius:7px;font-size:12px;background:#fff;">
                ${eligible.map(c => `<option value="${esc(c.phone)}">${esc(c.name || c.patientName || ('+' + c.phone))} (+${esc(c.phone)})</option>`).join('')}
            </select>
            <button type="button" id="waFwdSendNowBtn" class="wa-mtool-btn primary" onclick="waForwardCurrentMediaNow()"><i class="fas fa-paper-plane"></i> Send Now</button>
        </div>`;
    panel.style.display = 'block';
};

window.waForwardCurrentMediaNow = async function () {
    const meta = state.mediaMeta;
    const targetPhone = document.getElementById('waFwdTargetPhone')?.value || '';
    const btn = document.getElementById('waFwdSendNowBtn');
    if (!meta || !meta.blob || !targetPhone) return;
    if (meta.mime === 'application/pdf' && meta.blob.size > 20 * 1024 * 1024) {
        return setStatus('PDF exceeds 20 MB Cloud API forward limit. Use Share button or Patient Dashboard link instead.', true);
    }
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sending...'; }
    try {
        const base64 = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result || '').split(',')[1] || '');
            r.onerror = () => reject(new Error('File read failed'));
            r.readAsDataURL(meta.blob);
        });
        await waApi('whatsappSendMedia', {
            method: 'POST',
            body: {
                phone: targetPhone,
                requestId: makeReqId(),
                mime: meta.mime,
                filename: meta.filename,
                caption: '',
                base64
            }
        });
        setStatus('File forwarded successfully to +' + targetPhone + '!', false);
        const panel = document.getElementById('waForwardPanel');
        if (panel) panel.style.display = 'none';
        if (targetPhone === state.selectedPhone) await loadActiveMessages(true);
    } catch (e) {
        setStatus('Forward failed: ' + e.message, true);
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-paper-plane"></i> Send Now'; }
    }
};
