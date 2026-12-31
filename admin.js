
const WALLET_OPS_ENDPOINT = "https://asia-south1-bhavya-care.cloudfunctions.net/walletOps";
async function bhavyaCallWalletOps(payload) {
    const user = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
    if (!user) throw new Error("Please login to use wallet balance.");
    const token = await user.getIdToken();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
        const res = await fetch(WALLET_OPS_ENDPOINT, {
            method: "POST",
            cache: "no-store",
            credentials: "omit",
            signal: ctl.signal,
            headers: {
                Authorization: "Bearer " + token,
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok !== true) {
            throw new Error(data.message || data.error || "Wallet service unavailable.");
        }
        return data;
    } finally {
        clearTimeout(timer);
    }
}

// =======================================================
// BHAVYA DIAGNOSTICS - ADMIN & OPERATIONS PANEL ENGINE
// Part 1 of 3: Sections 1 to 6
// =======================================================

const firebaseConfig = {
    apiKey: "AIzaSyC2nYH22wkYDhh-BWfHvkT-bQvdKLCxask",
    authDomain: "bhavya-care.firebaseapp.com",
    projectId: "bhavya-care",
    storageBucket: "bhavya-care.firebasestorage.app",
    messagingSenderId: "979254809111",
    appId: "1:979254809111:web:0181e0c97277a5d0d9c252",
    measurementId: "G-G82G4VWGGT"
};

if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}

const db = firebase.firestore();
const storage = typeof firebase.storage === "function" ? firebase.storage() : null;

const GAS_URL = "https://script.google.com/macros/s/AKfycbwIxSjlD6oVAGi4InT6Lb8RPg6NWrl7vpptoYrEG5HKPzPaadUp_0pVnN_1OZfJ7X_r/exec";
const BHAVYA_FCM_VAPID_KEY = "BB2D0jF63Tawg6qaqG8GkFmTpN2N-o30cGk6tt2-RpZHqL8CkRKT2LbvR_GehaFCRiSDaSNmII5b7Hi4RbFy2Zo";
const BHAVYA_CENTRE_ADDRESS = "Bhavya Diagnostics Centre, Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh, Haryana - 124507";

const FALLBACK_SUPER_ADMIN_EMAILS = [
    "admin@bhavyadiagnostics.com",
    "contact@bhavyadiagnostics.com",
    "diagnosticsbhavya@gmail.com"
];

const VIP_VALIDITY_MONTHS = 6;
const VIP_REFERRAL_SELF_REWARD = 100;
const VIP_REFERRAL_REFERRER_REWARD = 100;
const VIP_B2B_PER_MEMBER = 800;

const adminAutoExpiredUids = new Set();

function parseAdminVipExpiryMillis(vd) {
    if (!vd || typeof vd !== "object") return 0;
    const explicitMs = Number(vd.end_timestamp_ms || 0);
    if (explicitMs > 0) return explicitMs;

    const raw = String(vd.end_date || vd.vip_end_date || "").trim();
    if (!raw || /^(active|pending|n\/a|-|1 year|6 months)$/i.test(raw)) return 0;

    let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999).getTime();

    m = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 23, 59, 59, 999).getTime();

    const parsed = Date.parse(raw);
    if (!isNaN(parsed)) {
        const d = new Date(parsed);
        d.setHours(23, 59, 59, 999);
        return d.getTime();
    }
    return 0;
}

async function runAdminVipAutoExpirySweep(patientsList) {
    if (!hasTabAccess("patients") || !Array.isArray(patientsList) || patientsList.length === 0) return;

    const nowMs = Date.now();
    const expiredPatients = patientsList.filter(p => {
        if (!p || !p.uid || adminAutoExpiredUids.has(p.uid)) return false;
        const planRaw = String(p.current_plan_status || p.plan || "basic").toLowerCase().trim();
        if (planRaw !== "vip") return false;

        const expMs = parseAdminVipExpiryMillis(p.vip_details);
        return expMs > 0 && nowMs > expMs;
    });

    if (expiredPatients.length === 0) return;

    let convertedCount = 0;

    for (const p of expiredPatients) {
        adminAutoExpiredUids.add(p.uid);
        try {
            const unlockedMembers = Array.isArray(p.saved_members)
                ? p.saved_members.map(m => ({ ...m, is_vip_member: false, vip_locked: false }))
                : [];

            const endLabel = (p.vip_details && (p.vip_details.end_date || p.vip_details.vip_end_date)) || "expiry date";
            const expiryMsg = `Your 6-month Bhavya VIP Membership expired on ${endLabel} and your account has been automatically converted to Standard Basic plan. Renew anytime to enjoy up to 50% OFF again!`;

            await db.collection("patients").doc(p.uid).set({
                current_plan_status: "basic",
                plan: "basic",
                isVip: false,
                vipMembers: [],
                vip_blood_pkg_remaining: 0,
                vip_ecg_pft_pkg_remaining: 0,
                saved_members: unlockedMembers,
                vip_details: { ...(p.vip_details || {}), vip_status: "expired" },
                vip_expiry_notice: expiryMsg,
                vip_expired_at: firebase.firestore.FieldValue.serverTimestamp(),
                updated_at: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });

            const vrRef = db.collection("vip_requests").doc(p.uid);
            const vrSnap = await vrRef.get().catch(() => null);
            if (vrSnap && vrSnap.exists && String(vrSnap.data().status || "").toLowerCase() === "active") {
                await vrRef.update({
                    status: "expired",
                    expired_at: firebase.firestore.FieldValue.serverTimestamp(),
                    updated_at: firebase.firestore.FieldValue.serverTimestamp()
                }).catch(() => {});
            }

            queuePushNotification({
                uid: p.uid,
                mobile: p.mobile || p.mobile_number || "",
                title: "VIP Membership Expired — Converted to Basic",
                body: `Your 6-month Bhavya VIP Membership expired on ${endLabel}. Your account is now on Basic plan.`,
                url: "/vip/vip_member.html",
                type: "vip_expired"
            });

            if (p.email && String(p.email).includes("@")) {
                sendAutoEmail({
                    type: "contact",
                    to: p.email,
                    subject: "Your 6-Month Bhavya VIP Membership Has Expired",
                    html: `<p>Dear <b>${escapeHtml(p.name || p.patient_name || "Patient")}</b>,</p>
                           <p>Your 6-month Bhavya VIP Membership expired on <b>${escapeHtml(endLabel)}</b> and your account has been automatically converted to the <b>Standard Basic Plan</b>.</p>
                           <p>Renew anytime at <a href="https://www.bhavyadiagnostics.com/vip/vip_member.html">bhavyadiagnostics.com</a> or call <b>89501 12467</b>.</p>`
                });
            }

            convertedCount++;
        } catch (err) {
            console.error("Admin VIP auto-expiry failed for", p.uid, err);
            adminAutoExpiredUids.delete(p.uid);
        }
    }

    if (convertedCount > 0) {
        showAdminToast(`⏰ ${convertedCount} expired 6-month VIP account(s) auto-converted to Basic!`, "info");
    }
}

const ROLE_PERMISSIONS = {
    super_admin: ["bookings", "walkin", "camp", "supersearch", "patients", "retests", "support", "push", "promos", "withdrawals", "pnl", "staff", "register"],
    booking_staff: ["bookings", "walkin", "camp", "supersearch", "retests", "support", "register"],
    report_staff: ["bookings", "walkin", "retests", "register"],
    phlebo_staff: ["bookings", "walkin", "camp", "register"],
    vip_staff: ["supersearch", "patients", "register"]
};

// Global State
let currentStaff = { email: "", name: "", role: "", whatsapp_manage: false };
let sheetRules = {};
let allCatalogServices = [];
let allBookings = [];
let allRetestRequests = [];
let allPatients = [];
let allVipRequests = [];
let allVipEditRequests = [];
let allPromoCodes = [];
let allPushLogs = [];
let allKycProfiles = [];
let allPayouts = [];
let allPrescriptions = [];
let allSupportQueries = [];
let allExpenses = [];
let allStaffList = [];
let currentCampSettings = { active: false, area_name: "", camp_date: "", vip_1_price: 0, vip_2_price: 0 };

let liveUnsubscribers = [];
let allClinicalNotes = {};
let clinicalNotesListenerStarted = false;
let initialBookingsLoaded = false;
const ADMIN_BOOKING_LIVE_DAYS = 45;
const ADMIN_BOOKING_LIVE_LIMIT = 200;
let adminLiveBookingsMap = new Map();
let adminArchiveBookingsMap = new Map();
let adminAllHistoryLoaded = false;
let adminLoadingAllHistory = false;
let adminSeenBookingIds = new Set();
let currentModalReportUrls = [];
let walkinSelectedItems = [];
let walkinLinkedPatient = null;
let walkinLinkedMemberObj = null;
let walkinLinkedAddressObj = null;
let walkinAppliedPromo = null;
let walkinAppliedRef = { code: "", referrerUid: "", referrerUserId: "", discount: 0 };
let walkinLastBillSummary = null;

let vipApprovalMembersDraft = [];
let directVipMembersDraft = [];
let currentWithdrawSub = "kyc";
let adminPrintableBillHtml = "";
let adminPrintableOrderId = "";
let adminForegroundPushAttached = false;

// =======================================================
// 1. SHARED UTILITIES, DETAILED AGE, COLLECTOR & BILLING HELPERS
// =======================================================
function showMsg(msg, title) {
    if (typeof window.bhavyaAlert === "function") return window.bhavyaAlert(msg, title);
    alert(msg);
    return Promise.resolve();
}

function showAdminToast(message, type = "info") {
    const box = document.getElementById("adminToastBox");
    if (!box) return;
    const t = document.createElement("div");
    t.className = `admin-toast ${type}`;
    t.textContent = message;
    box.appendChild(t);
    setTimeout(() => t.remove(), 4000);
}

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function generateCustomUserId(name, mobile) {
    const cleanName = String(name || "USR").replace(/[^a-zA-Z]/g, "").toUpperCase();
    const prefix = (cleanName + "XXX").slice(0, 3);
    const digits = String(mobile || "").replace(/\D/g, "").slice(-4) || Math.floor(1000 + Math.random() * 9000);
    return prefix + digits;
}

function getDateObj(val) {
    if (!val) return null;
    if (typeof val.toDate === "function") return val.toDate();
    if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
    if (typeof val === "object" && typeof val.seconds === "number") return new Date(val.seconds * 1000);
    const parsed = new Date(val);
    return isNaN(parsed.getTime()) ? null : parsed;
}

function getIsoDateStr(val) {
    const d = getDateObj(val);
    if (!d) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function getTodayIsoLocal() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function formatDateDisplay(val) {
    const d = getDateObj(val);
    if (!d) return String(val || "-");
    return d.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function formatShortDob(dobStr) {
    if (!dobStr) return "";
    const m = String(dobStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(dobStr);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${m[3]}-${months[parseInt(m[2], 10) - 1] || m[2]}-${m[1]}`;
}

function getAdminDetailedAgeFromDob(dobStr) {
    if (typeof getAdminExactAgeParts === "function" && typeof formatAdminAgeLabel === "function") {
        const parts = getAdminExactAgeParts(dobStr);
        if (parts) {
            return { ...parts, label: formatAdminAgeLabel(parts.years, parts.months, parts.days) };
        }
    }
    if (!dobStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(dobStr).trim())) return null;
    const [y, m, d] = String(dobStr).trim().split("-").map(Number);
    const dob = new Date(y, m - 1, d);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (isNaN(dob.getTime()) || dob > today) return null;

    let years = today.getFullYear() - dob.getFullYear();
    let months = today.getMonth() - dob.getMonth();
    let days = today.getDate() - dob.getDate();
    if (days < 0) {
        months--;
        days += new Date(today.getFullYear(), today.getMonth(), 0).getDate();
    }
    if (months < 0) {
        years--;
        months += 12;
    }
    if (years < 0 || years > 120) return null;
    const label = (years === 0 && months === 0)
        ? `${Math.max(1, days)} ${Math.max(1, days) === 1 ? "Day" : "Days"}`
        : (years === 0
            ? `${months} ${months === 1 ? "Month" : "Months"}`
            : `${years} ${years === 1 ? "Yr" : "Yrs"} ${months} ${months === 1 ? "Mo" : "Mos"}`);
    return { years, months, days, label };
}

function calcAgeYearsFromDob(dobStr) {
    const det = getAdminDetailedAgeFromDob(dobStr);
    return det ? det.years : "";
}

function formatAdminBookingAge(obj) {
    if (!obj) return "";
    if (obj.patient_age_display && String(obj.patient_age_display).trim()) return String(obj.patient_age_display).trim();
    if (obj.age_display && String(obj.age_display).trim()) return String(obj.age_display).trim();
    const dob = obj.patient_dob || obj.dob || "";
    if (dob) {
        const det = getAdminDetailedAgeFromDob(dob);
        if (det) return det.label;
    }
    const y = Number(obj.age_years ?? obj.patient_age ?? obj.age ?? 0) || 0;
    const m = Number(obj.age_months ?? 0) || 0;
    const d = Number(obj.age_days ?? 0) || 0;
    if (y === 0 && m === 0 && d > 0) return `${d} ${d === 1 ? "Day" : "Days"}`;
    if (y === 0 && m > 0) return `${m} ${m === 1 ? "Month" : "Months"}`;
    if (y > 0 && m > 0) return `${y} ${y === 1 ? "Yr" : "Yrs"} ${m} ${m === 1 ? "Mo" : "Mos"}`;
    if (y > 0) return `${y} Yrs`;
    return "";
}

// Ensures "Super Admin" / "Admin" / generic role names NEVER appear as sample collector in notifications
function getSafeCollectorDisplayName(rawName) {
    const clean = String(rawName || "").trim();
    if (!clean) return "";
    const low = clean.toLowerCase();
    const blocked = [
        "admin", "super admin", "super_admin", "booking admin", "booking_staff",
        "report team", "report_staff", "vip desk", "vip_staff", "staff", "operations", "bhavya admin"
    ];
    if (blocked.includes(low) || low.includes("super admin") || low === "administrator") {
        return "";
    }
    return clean;
}

function isAdminPincodeServiceable(pincode) {
    const cleanPin = String(pincode || "").replace(/\D/g, "");
    if (cleanPin.length !== 6) return false;
    const rawPins = String(sheetRules.serviceable_pincodes || "").trim();
    if (!rawPins) return cleanPin.startsWith("1245");
    const allowed = rawPins.split(",").map(p => p.trim()).filter(Boolean);
    return allowed.length === 0 ? true : allowed.includes(cleanPin);
}

function normalizeAddrForClubbing(str) {
    return String(str || "").toLowerCase().replace(/[^a-z0-9]/g, "").trim();
}

function getPatientBookingUsageStats(uid) {
    if (!uid) return { walletUsedToday: 0, hasUsedReferral: false };
    const todayIso = getTodayIsoLocal();
    const pat = allPatients.find(p => p.uid === uid);
    let usedToday = 0;
    let refUsed = !!(pat && pat.referral_code_used);

    allBookings.forEach(bk => {
        if (bk.uid !== uid) return;
        const st = String(bk.status || "").toLowerCase();
        if (st.includes("cancel")) return;
        if (Number(bk.referral_discount || 0) > 0 || (bk.referral_code && String(bk.referral_code).trim() !== "")) {
            refUsed = true;
        }
        const wUsed = Number(bk.wallet_used ?? bk.wallet_discount ?? 0);
        if (wUsed > 0 && bk.isoDate === todayIso) {
            usedToday += wUsed;
        }
    });

    return { walletUsedToday: Math.round(usedToday), hasUsedReferral: refUsed };
}

function findAdminMatchingClubbedOrder(uid, dateStr, timeStr, addrText, pincodeStr, addressId = "") {
    if (!uid || !dateStr || !timeStr) return null;
    const cleanDate = String(dateStr).trim();
    const cleanTime = String(timeStr).trim().toUpperCase();
    const cleanPin = String(pincodeStr || "").replace(/\D/g, "");
    const cleanNormAddr = normalizeAddrForClubbing(addrText);

    for (const bk of allBookings) {
        if (bk.uid !== uid) continue;
        const st = String(bk.status || "").toLowerCase();
        if (st.includes("cancel") || st.includes("complete")) continue;
        if (String(bk.fulfillment || "").toLowerCase() !== "home") continue;
        if (String(bk.booking_source || "").toLowerCase() === "camp") continue;

        const bkDate = String(bk.collection_date || "").trim();
        const bkTime = String(bk.collection_time || "").trim().toUpperCase();
        if (bkDate !== cleanDate || bkTime !== cleanTime) continue;

        const bkPin = String(bk.pincode || "").replace(/\D/g, "");
        if (cleanPin && bkPin && cleanPin !== bkPin) continue;

        const sameAddrId = !!(addressId && bk.selected_address_id && String(bk.selected_address_id) === String(addressId));
        const bkNormAddr = normalizeAddrForClubbing(bk.address || "");
        const sameAddrTxt = !!(cleanNormAddr && bkNormAddr && (
            cleanNormAddr === bkNormAddr || cleanNormAddr.includes(bkNormAddr) || bkNormAddr.includes(cleanNormAddr)
        ));

        if (sameAddrId || sameAddrTxt) return bk;
    }
    return null;
}

function toggleGatePassword() {
    const inp = document.getElementById("gatePassword");
    const eye = document.getElementById("gatePassEye");
    if (!inp) return;
    const isPass = inp.type === "password";
    inp.type = isPass ? "text" : "password";
    if (eye) eye.className = isPass ? "fas fa-eye-slash" : "fas fa-eye";
}

function hasTabAccess(tabName) {
    const allowed = ROLE_PERMISSIONS[currentStaff.role] || [];
    return allowed.includes(tabName);
}

function canManageBookingReports() {
    return ["super_admin", "booking_staff", "report_staff"].includes(currentStaff.role);
}

function canManageSampleCollection() {
    return ["super_admin", "booking_staff", "phlebo_staff"].includes(currentStaff.role);
}

function canCancelBookings() {
    return ["super_admin", "booking_staff"].includes(currentStaff.role);
}

function clearAllRealtimeListeners() {
    liveUnsubscribers.forEach(unsub => {
        try { if (typeof unsub === "function") unsub(); } catch (e) {}
    });
    liveUnsubscribers = [];
    allClinicalNotes = {};
    clinicalNotesListenerStarted = false;
}

function getVipEntitlements(obj) {
    const e = (obj && obj.vip_entitlements) || {};
    return {
        discount_enabled: e.discount_enabled !== false,
        include_blood_pkg: e.include_blood_pkg !== false,
        include_ecg_pft_pkg: e.include_ecg_pft_pkg !== false
    };
}

function computeVipB2bCost(memberCount, includeBloodPkg) {
    if (!includeBloodPkg) return 0;
    return Math.max(1, Number(memberCount) || 1) * VIP_B2B_PER_MEMBER;
}

function isVipBloodBooking(booking) {
    const items = Array.isArray(booking && booking.cart_items) ? booking.cart_items : [];
    return items.some(i => String(i.service_id || "").toUpperCase() === "VIP-FREE-001");
}

function getBookingEffectiveB2bCost(booking) {
    if (!booking) return 0;
    if (booking.lab_cost !== undefined && booking.lab_cost !== "" && Number(booking.lab_cost) > 0) {
        return Number(booking.lab_cost);
    }
    if (isVipBloodBooking(booking)) {
        const count = Array.isArray(booking.selected_members) && booking.selected_members.length > 0
            ? booking.selected_members.length
            : 1;
        return count * VIP_B2B_PER_MEMBER;
    }
    const items = Array.isArray(booking.cart_items) ? booking.cart_items : [];
    return items.reduce((sum, i) => sum + (Number(i.lab_cost || 0) * Number(i.qty || 1)), 0);
}

async function sendAutoEmail({ type = "contact", to = "", replyTo = "", subject = "", html = "" }) {
    if (!to) return;
    const recipients = (Array.isArray(to) ? to : [to]).filter(e => e && String(e).includes("@"));
    if (recipients.length === 0) return;

    const fromEmail = type === "report"
        ? "Bhavya Diagnostics Reports <report@bhavyadiagnostics.com>"
        : (type === "booking"
            ? "Bhavya Diagnostics Bookings <booking@bhavyadiagnostics.com>"
            : "Bhavya Diagnostics <contact@bhavyadiagnostics.com>");

    try {
        await db.collection("mail").add({
            from: fromEmail,
            replyTo: replyTo || "contact@bhavyadiagnostics.com",
            to: recipients,
            message: {
                subject: String(subject || "Update from Bhavya Diagnostics"),
                html: String(html || "")
            },
            created_at: firebase.firestore.FieldValue.serverTimestamp()
        });
    } catch (err) {
        console.warn("Auto email queue skipped:", err.message);
    }
}

async function queuePushNotification({
    target = "user",
    uid = "",
    mobile = "",
    title = "Bhavya Diagnostics",
    body = "",
    url = "/patient_dashboard/patient_dashboard.html",
    type = "general",
    image_url = ""
}) {
    if (target !== "all" && !uid && !mobile) return;
    const cleanMob = String(mobile || "").replace(/\D/g, "").slice(-10);

    // Resolve patient UID by mobile if missing so Notification Bell on Dashboard receives it
    let resolvedUid = String(uid || "");
    if (!resolvedUid && target !== "all" && cleanMob.length === 10) {
        const matched = allPatients.find(p => String(p.mobile || p.mobile_number || "").replace(/\D/g, "").slice(-10) === cleanMob);
        if (matched && matched.uid) resolvedUid = matched.uid;
    }

    const payload = {
        target: target,
        uid: resolvedUid,
        mobile: cleanMob,
        title: String(title || "Bhavya Diagnostics"),
        body: String(body || ""),
        url: String(url || "/patient_dashboard/patient_dashboard.html"),
        type: String(type || "general"),
        status: "pending",
        sent_by: currentStaff.email || "admin",
        created_at: firebase.firestore.FieldValue.serverTimestamp()
    };
    if (image_url && String(image_url).startsWith("http")) {
        payload.image_url = String(image_url).trim();
    }
    try {
        await db.collection("push_notifications").add(payload);
    } catch (err) {
        console.warn("Push notification queue error:", err.message);
    }
}

// =======================================================
// 1B. ADMIN & STAFF ROLE-BASED PUSH ALERTS (admin_fcm_tokens)
// =======================================================
function updateAdminPushBtnUI(enabled) {
    const btn = document.getElementById("btnEnableAdminPush");
    if (!btn) return;
    if (enabled) {
        btn.classList.add("active");
        btn.innerHTML = '<i class="fas fa-bell"></i> Alerts ON';
        btn.title = "Admin Push Alerts Active on This Device (Click to Refresh Token)";
    } else {
        btn.classList.remove("active");
        btn.innerHTML = '<i class="fas fa-bell"></i> Alerts';
        btn.title = "Enable Admin Push Alerts on This Device";
    }
}

async function saveAdminFcmToken(token) {
    if (!token || !currentStaff.email) return;
    const safeEmail = currentStaff.email.replace(/[^a-zA-Z0-9]/g, "_");
    const tokenSuffix = token.replace(/[^a-zA-Z0-9]/g, "").slice(-18);
    const docId = `${safeEmail}_${tokenSuffix}`;
    const isMobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent || "");

    await db.collection("admin_fcm_tokens").doc(docId).set({
        token: token,
        email: currentStaff.email,
        name: currentStaff.name || "Admin",
        role: currentStaff.role || "super_admin",
        status: "active",
        device: isMobile ? "mobile" : "desktop",
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
}

function attachAdminForegroundPushListener(messaging) {
    if (adminForegroundPushAttached || !messaging || typeof messaging.onMessage !== "function") return;
    adminForegroundPushAttached = true;

    messaging.onMessage((payload) => {
        const notif = (payload && payload.notification) || {};
        const data = (payload && payload.data) || {};
        const title = notif.title || data.title || "Admin Alert";
        const body = notif.body || data.body || "";
        showAdminToast(body ? `${title} — ${body}` : title, "success");
    });
}

async function enableAdminPushNotifications(silent = false) {
    try {
        if (typeof Notification === "undefined" || !("serviceWorker" in navigator)) {
            if (!silent) showMsg("Push notifications are not supported on this browser.", "Unsupported Browser");
            return false;
        }
        if (typeof firebase === "undefined" || typeof firebase.messaging !== "function") {
            if (!silent) showMsg("Messaging SDK is still loading. Please refresh and try again.", "Please Wait");
            return false;
        }

        let permission = Notification.permission;
        if (permission === "default") {
            if (silent) {
                updateAdminPushBtnUI(false);
                return false;
            }
            permission = await Notification.requestPermission();
        }

        if (permission !== "granted") {
            updateAdminPushBtnUI(false);
            if (!silent) {
                showMsg("Notifications are blocked for this site. Please allow Notifications in browser site settings.", "Permission Blocked");
            }
            return false;
        }

        const swReg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
        await navigator.serviceWorker.ready;

        const messaging = firebase.messaging();
        attachAdminForegroundPushListener(messaging);

        const token = await messaging.getToken({
            vapidKey: BHAVYA_FCM_VAPID_KEY,
            serviceWorkerRegistration: swReg
        });

        if (token) {
            await saveAdminFcmToken(token);
            updateAdminPushBtnUI(true);
            if (!silent) {
                showAdminToast(`🔔 Role-based Admin Alerts ON (${currentStaff.role.replace("_", " ")})!`, "success");
            }
            return true;
        }
        return false;
    } catch (err) {
        console.warn("Admin Push init error:", err);
        if (!silent) showAdminToast("Could not enable alerts on this device.", "error");
        return false;
    }
}

function initAdminPushSyncOnLogin() {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        enableAdminPushNotifications(true);
    } else {
        updateAdminPushBtnUI(false);
    }
}

// =======================================================
// 2. AUTH GATE & ROLE VERIFICATION
// =======================================================
firebase.auth().onAuthStateChanged(async (user) => {
    const gate = document.getElementById("adminLoginGate");
    const app = document.getElementById("adminAppWrapper");

    if (!user || !user.email) {
        clearAllRealtimeListeners();
        window.__bhvWaManageUid = null;
        window.__bhvWaManageAllowed = false;
        if (typeof window.bhvSyncWhatsappInboxAccess === "function") window.bhvSyncWhatsappInboxAccess(null, false);
        if (gate) gate.style.display = "flex";
        if (app) app.style.display = "none";
        return;
    }

    const emailLower = user.email.toLowerCase().trim();
    let role = "";
    let staffName = emailLower.split("@")[0];
    let staffWaManage = false;

    try {
        const roleDoc = await db.collection("admin_roles").doc(emailLower).get();
        if (roleDoc.exists) {
            const rd = roleDoc.data();
            if (String(rd.status || "active").toLowerCase() === "inactive") {
                await showMsg("Access Denied: Your staff account has been deactivated by Admin.", "Account Inactive");
                await firebase.auth().signOut();
                return;
            }
            role = String(rd.role || "report_staff").trim();
            staffName = rd.name || staffName;
            staffWaManage = (role === "super_admin") || (rd.whatsapp_manage === true);
        } else if (FALLBACK_SUPER_ADMIN_EMAILS.includes(emailLower)) {
            role = "super_admin";
            staffName = "Super Admin";
            staffWaManage = true;
        } else {
            await showMsg("Access Denied: Your email is not authorized for the Admin Panel.", "Unauthorized");
            await firebase.auth().signOut();
            return;
        }
    } catch (e) {
        if (FALLBACK_SUPER_ADMIN_EMAILS.includes(emailLower)) {
            role = "super_admin";
            staffName = "Super Admin";
            staffWaManage = true;
        } else {
            await showMsg("Unable to verify staff role. Please try again.", "Auth Error");
            await firebase.auth().signOut();
            return;
        }
    }

    if (!ROLE_PERMISSIONS[role]) role = "report_staff";
    if (role === "super_admin") staffWaManage = true;

    currentStaff = { email: emailLower, name: staffName, role: role, whatsapp_manage: staffWaManage };
    window.__bhvWaManageUid = user.uid;
    window.__bhvWaManageAllowed = staffWaManage;
    if (typeof window.bhvSyncWhatsappInboxAccess === "function") window.bhvSyncWhatsappInboxAccess(user.uid, staffWaManage);
    const roleLabelMap = {
        super_admin: "SUPER ADMIN",
        booking_staff: "BOOKING ADMIN",
        report_staff: "REPORT TEAM",
        phlebo_staff: "TECHNICIAN",
        vip_staff: "VIP DESK"
    };
    document.getElementById("loggedStaffEmail").innerText = `${staffName} (${emailLower})`;
    document.getElementById("loggedStaffRole").innerText = roleLabelMap[role] || role.replace("_", " ");

    applyRolePermissions(role);
    if (gate) gate.style.display = "none";
    if (app) app.style.display = "block";

    await loadSheetRulesAndCatalog();
    startRealtimeAdminListeners();
    initClinicalNotesListenerIfAllowed();
    initAdminPushSyncOnLogin();
});

async function handleGateLogin() {
    const email = document.getElementById("gateEmail").value.trim();
    const pass = document.getElementById("gatePassword").value;
    const btn = document.getElementById("btnGateLogin");

    if (!email || !pass) return showMsg("Please enter both Email and Password.", "Missing Credentials");
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Signing In...';
    btn.disabled = true;

    try {
        await firebase.auth().signInWithEmailAndPassword(email, pass);
    } catch (err) {
        showMsg("Invalid Email or Password. Please try again.", "Login Failed");
    } finally {
        btn.innerHTML = '<span>Sign In to Dashboard</span><i class="fas fa-arrow-right"></i>';
        btn.disabled = false;
    }
}

async function logoutAdmin() {
    if (!confirm("Logout from Admin Panel?")) return;
    clearAllRealtimeListeners();
    localStorage.removeItem("bhavya_role");
    await firebase.auth().signOut();
    window.location.href = "index.html";
}

function applyRolePermissions(role) {
    const allowedTabs = ROLE_PERMISSIONS[role] || ["bookings"];
    document.querySelectorAll("#adminMainTabs .main-tab-btn").forEach(btn => {
        const tabName = btn.getAttribute("data-tab");
        btn.style.display = allowedTabs.includes(tabName) ? "inline-flex" : "none";
    });

    const walkinBtn = document.getElementById("btnOpenWalkin");
    if (walkinBtn) walkinBtn.style.display = canManageSampleCollection() ? "inline-flex" : "none";

    const campWalkinBtn = document.getElementById("btnOpenCampWalkin");
    if (campWalkinBtn) campWalkinBtn.style.display = canManageSampleCollection() ? "inline-flex" : "none";

    ["btnHeaderRateCalc", "btnToolbarRateCalc", "btnCampRateCalc", "btnWalkinRateCalc"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = canManageSampleCollection() ? "inline-flex" : "none";
    });
    const walkinTabAddBtn = document.getElementById("btnOpenWalkinTab");
    if (walkinTabAddBtn) walkinTabAddBtn.style.display = canManageSampleCollection() ? "inline-flex" : "none";
    const walkinHoBtn = document.getElementById("btnWalkinHandover");
    if (walkinHoBtn) walkinHoBtn.style.display = (role === "super_admin" || role === "booking_staff") ? "inline-flex" : "none";

    const repLabWrap = document.getElementById("repLabCostWrap");
    if (repLabWrap) repLabWrap.style.display = (role === "super_admin") ? "block" : "none";

    const masterExportBtn = document.getElementById("btnOpenMasterExport");
    if (masterExportBtn) masterExportBtn.style.display = (role === "super_admin" || role === "booking_staff") ? "inline-flex" : "none";

    const handoverBtn = document.getElementById("btnDailyHandover");
    if (handoverBtn) handoverBtn.style.display = (role === "super_admin" || role === "booking_staff") ? "inline-flex" : "none";

    if (allowedTabs.length > 0) switchMainTab(allowedTabs[0]);
    if (!window.__bhvWaDeepLinkHandled) {
        window.__bhvWaDeepLinkHandled = true;
        try {
            const __wp = new URLSearchParams(window.location.search);
            const __waAct = __wp.get("wa_action");
            const __waMob = String(__wp.get("phone") || __wp.get("q") || "").replace(/\D/g, "").slice(-10);
            if (__waAct === "supersearch" && allowedTabs.includes("supersearch")) {
                switchMainTab("supersearch");
                setTimeout(() => {
                    const inp = document.getElementById("superSearchInput") || document.querySelector("#panel-supersearch input[type='search'], #panel-supersearch input[type='text']");
                    if (inp && __waMob) {
                        inp.value = __waMob;
                        inp.dispatchEvent(new Event("input", { bubbles: true }));
                        const btn = document.querySelector("#panel-supersearch button[onclick*='SuperSearch'], #panel-supersearch button[onclick*='superSearch']");
                        if (btn) btn.click();
                    }
                }, 450);
                try { history.replaceState(null, "", window.location.pathname); } catch (e) {}
            } else if (__waAct === "walkin" && typeof openWalkinModal === "function") {
                if (allowedTabs.includes("walkin")) switchMainTab("walkin");
                setTimeout(() => {
                    try { openWalkinModal("walkin", ""); } catch (e) {}
                    const mob = document.getElementById("wkMobile") || document.querySelector("#walkinModal input[type='tel']");
                    if (mob && __waMob) {
                        mob.value = __waMob;
                        mob.dispatchEvent(new Event("input", { bubbles: true }));
                        if (typeof onWalkinMobileAutoMatch === "function") onWalkinMobileAutoMatch();
                    }
                }, 450);
                try { history.replaceState(null, "", window.location.pathname); } catch (e) {}
            }
        } catch (e) {}
    }
}

function switchMainTab(tabName) {
    if (!hasTabAccess(tabName)) return;

    document.querySelectorAll("#adminMainTabs .main-tab-btn").forEach(b => {
        b.classList.toggle("active", b.getAttribute("data-tab") === tabName);
    });
    document.querySelectorAll(".section-panel").forEach(p => p.classList.remove("active"));
    const target = document.getElementById(`panel-${tabName}`);
    if (target) target.classList.add("active");
    if (tabName === "register" && typeof renderLabRegisterTable === "function") renderLabRegisterTable();
}

function closeAllModals() {
    document.querySelectorAll(".modal-backdrop").forEach(m => m.classList.remove("active"));
}

// =======================================================
// 3. LOAD SHEET RULES & SERVICES CATALOG
// =======================================================
async function loadSheetRulesAndCatalog(forceRefresh = false) {
    let hydratedFromCache = false;
    if (!forceRefresh) {
        try {
            const cSvc = localStorage.getItem("bhavya_services_cache");
            const cRules = localStorage.getItem("bhavya_rules_cache");
            if (cSvc) {
                const parsedSvc = JSON.parse(cSvc);
                if (Array.isArray(parsedSvc) && parsedSvc.length > 0) {
                    allCatalogServices = parsedSvc;
                    hydratedFromCache = true;
                }
            }
            if (cRules) {
                const parsedRules = JSON.parse(cRules);
                if (parsedRules && typeof parsedRules === "object") {
                    sheetRules = parsedRules;
                }
            }
        } catch (e) {}
    }

    const fetchLiveCatalog = async () => {
        try {
            const res = await fetch(GAS_URL, {
                method: "POST",
                body: JSON.stringify({ action: "getBookingData", user_id: "", forceRefresh: forceRefresh })
            });
            const json = await res.json();
            if (json.status === "success" && json.data) {
                sheetRules = json.data.rules || {};
                allCatalogServices = json.data.services || [];
                try {
                    localStorage.setItem("bhavya_services_cache", JSON.stringify(allCatalogServices));
                    localStorage.setItem("bhavya_rules_cache", JSON.stringify(sheetRules));
                } catch (e) {}
            }
        } catch (e) {
            console.warn("Catalog fetch skipped:", e);
        }
    };

    if (hydratedFromCache && !forceRefresh) {
        void fetchLiveCatalog(); // Stale-While-Revalidate: instant UI, silent live refresh
        return;
    }
    await fetchLiveCatalog();
}

function mapAdminBookingDoc(doc) {
    const d = doc.data();
    const ts = getDateObj(d.created_at || d.date);
    return {
        docId: doc.id,
        ...d,
        tsMillis: ts ? ts.getTime() : 0,
        isoDate: getIsoDateStr(d.created_at || d.date)
    };
}

function updateBookingHistoryScopeUI() {
    const liveCnt = adminLiveBookingsMap.size;
    const totalCnt = allBookings.length;
    const onlineCnt = allBookings.filter(b => !isCampBookingRecord(b) && !isDeskWalkinBookingRecord(b)).length;
    const walkinCnt = allBookings.filter(b => isDeskWalkinBookingRecord(b)).length;
    const campCnt = allBookings.filter(b => isCampBookingRecord(b)).length;
    const bkBar = document.getElementById("bookingsScopeBar");
    const bkTxt = document.getElementById("bookingsScopeText");
    const wkBar = document.getElementById("walkinScopeBar");
    const wkTxt = document.getElementById("walkinScopeText");
    const cpBar = document.getElementById("campScopeBar");
    const cpTxt = document.getElementById("campScopeText");
    const pnlBar = document.getElementById("pnlScopeBar");
    const pnlTxt = document.getElementById("pnlScopeText");

    if (adminAllHistoryLoaded) {
        [bkBar, wkBar, cpBar, pnlBar].forEach(el => { if (el) el.classList.add("full"); });
        if (bkTxt) bkTxt.innerHTML = `<i class="fas fa-check-circle"></i> Full History Loaded: <strong>${onlineCnt}</strong> Online bookings`;
        if (wkTxt) wkTxt.innerHTML = `<i class="fas fa-check-circle"></i> Full History Loaded: <strong>${walkinCnt}</strong> Walk-in &amp; Self bookings`;
        if (cpTxt) cpTxt.innerHTML = `<i class="fas fa-check-circle"></i> Full History Loaded: <strong>${campCnt}</strong> Health Camp bookings`;
        if (pnlTxt) pnlTxt.innerHTML = `<i class="fas fa-check-circle"></i> Full History Loaded: <strong>${totalCnt}</strong> total bookings included in P&amp;L`;
    } else {
        [bkBar, wkBar, cpBar, pnlBar].forEach(el => { if (el) el.classList.remove("full"); });
        if (bkTxt) bkTxt.innerHTML = `<i class="fas fa-bolt"></i> Fast Mode (Last ${ADMIN_BOOKING_LIVE_DAYS} Days) &bull; <strong>${onlineCnt}</strong> Online bookings`;
        if (wkTxt) wkTxt.innerHTML = `<i class="fas fa-bolt"></i> Fast Mode (Last ${ADMIN_BOOKING_LIVE_DAYS} Days) &bull; <strong>${walkinCnt}</strong> Walk-in &amp; Self bookings`;
        if (cpTxt) cpTxt.innerHTML = `<i class="fas fa-bolt"></i> Fast Mode (Last ${ADMIN_BOOKING_LIVE_DAYS} Days) &bull; <strong>${campCnt}</strong> Health Camp bookings`;
        if (pnlTxt) pnlTxt.innerHTML = `<i class="fas fa-bolt"></i> Fast Mode: Last ${ADMIN_BOOKING_LIVE_DAYS} Days (${liveCnt} live orders). Click "Load All History" for full All-Time P&amp;L.`;
    }

    document.querySelectorAll(".js-load-all-history-btn").forEach(btn => {
        if (adminAllHistoryLoaded) {
            btn.style.display = "none";
        } else {
            btn.style.display = "inline-flex";
            btn.disabled = adminLoadingAllHistory;
            btn.innerHTML = adminLoadingAllHistory
                ? '<i class="fas fa-spinner fa-spin"></i> Loading History...'
                : '<i class="fas fa-history"></i> Load All History';
        }
    });
}

function rebuildMergedBookingsAndRender() {
    const allowed = ROLE_PERMISSIONS[currentStaff.role] || [];
    const merged = new Map();
    adminArchiveBookingsMap.forEach((val, key) => merged.set(key, val));
    adminLiveBookingsMap.forEach((val, key) => merged.set(key, val)); // Live snapshot always overrides archive
    allBookings = Array.from(merged.values()).sort((a, b) => b.tsMillis - a.tsMillis);

    updateBookingHistoryScopeUI();
    if (allowed.includes("bookings")) renderBookingsTable();
    if (allowed.includes("register") && typeof renderLabRegisterTable === "function") renderLabRegisterTable();
    if (allowed.includes("camp")) renderCampBookingsTable();
    if (allowed.includes("support")) renderPatientReviewsTable();
    if (allowed.includes("pnl")) calculateProfitAndLoss();
    if (typeof window.renderDailyHandoverReport === "function") window.renderDailyHandoverReport();
}

window.loadAllBookingHistory = async function () {
    if (!db || adminLoadingAllHistory || adminAllHistoryLoaded) return;
    adminLoadingAllHistory = true;
    updateBookingHistoryScopeUI();
    try {
        const snap = await db.collection("bookings").get();
        adminArchiveBookingsMap.clear();
        snap.forEach(doc => {
            adminArchiveBookingsMap.set(doc.id, mapAdminBookingDoc(doc));
            adminSeenBookingIds.add(doc.id);
        });
        adminAllHistoryLoaded = true;
        adminLoadingAllHistory = false;
        rebuildMergedBookingsAndRender();
        showAdminToast(`Full history loaded (${allBookings.length} total bookings).`, "success");
    } catch (err) {
        adminLoadingAllHistory = false;
        updateBookingHistoryScopeUI();
        showMsg("Could not load full booking history: " + err.message, "History Error");
    }
};

// =======================================================
// 4. LIVE AUTO-REFRESH LISTENERS
// =======================================================
function startRealtimeAdminListeners() {
    clearAllRealtimeListeners();
    adminLiveBookingsMap.clear();
    adminArchiveBookingsMap.clear();
    adminAllHistoryLoaded = false;
    adminLoadingAllHistory = false;
    adminSeenBookingIds.clear();
    initialBookingsLoaded = false;
    const allowed = ROLE_PERMISSIONS[currentStaff.role] || [];

    if (allowed.includes("bookings") || allowed.includes("register") || allowed.includes("camp") || allowed.includes("pnl") || allowed.includes("supersearch")) {
        const cutoffDate = new Date(Date.now() - ADMIN_BOOKING_LIVE_DAYS * 24 * 60 * 60 * 1000);
        const cutoffTs = (typeof firebase !== "undefined" && firebase.firestore && firebase.firestore.Timestamp)
            ? firebase.firestore.Timestamp.fromDate(cutoffDate)
            : cutoffDate;
        const bookingsQuery = db.collection("bookings")
            .where("created_at", ">=", cutoffTs)
            .orderBy("created_at", "desc")
            .limit(ADMIN_BOOKING_LIVE_LIMIT);

        const unsub = bookingsQuery.onSnapshot((snap) => {
            let hasBrandNew = false;
            adminLiveBookingsMap.clear();
            snap.forEach(doc => {
                if (initialBookingsLoaded && !adminSeenBookingIds.has(doc.id)) {
                    hasBrandNew = true;
                }
                adminSeenBookingIds.add(doc.id);
                adminLiveBookingsMap.set(doc.id, mapAdminBookingDoc(doc));
            });
            rebuildMergedBookingsAndRender();
            if (hasBrandNew) {
                showAdminToast("🔔 New Booking Received!", "success");
            }
            initialBookingsLoaded = true;
        }, (err) => {
            console.error("Bookings listener error:", err);
            updateBookingHistoryScopeUI();
        });
        liveUnsubscribers.push(unsub);
    }

    if (allowed.includes("camp")) {
        const uCamp = db.collection("settings").doc("camp_mode").onSnapshot((doc) => {
            currentCampSettings = doc.exists ? doc.data() : { active: false, area_name: "", camp_date: "", vip_1_price: 0, vip_2_price: 0 };
            renderCampSettingsUI();
        }, (err) => console.warn("Camp listener:", err.message));
        liveUnsubscribers.push(uCamp);
    }

    if (allowed.includes("retests") || allowed.includes("supersearch")) {
        const unsub = db.collection("retest_requests").onSnapshot((snap) => {
            allRetestRequests = [];
            snap.forEach(doc => {
                const d = doc.data();
                const ts = getDateObj(d.created_at);
                allRetestRequests.push({ docId: doc.id, ...d, tsMillis: ts ? ts.getTime() : 0 });
            });
            allRetestRequests.sort((a, b) => b.tsMillis - a.tsMillis);
            if (allowed.includes("retests")) renderRetestsTable();
        }, (err) => console.warn("Retests listener:", err.message));
        liveUnsubscribers.push(unsub);
    }

    if (allowed.includes("patients") || allowed.includes("pnl") || allowed.includes("bookings") || allowed.includes("camp") || allowed.includes("supersearch")) {
        const uPat = db.collection("patients").onSnapshot((snap) => {
            allPatients = [];
            snap.forEach(doc => allPatients.push({ uid: doc.id, ...doc.data() }));
            if (allowed.includes("patients")) {
                renderPatientsMasterTable();
                runAdminVipAutoExpirySweep(allPatients);
            }
            if (allowed.includes("bookings")) renderBookingsTable();
            if (allowed.includes("camp")) renderCampBookingsTable();
        }, (err) => console.warn("Patients listener:", err.message));
        liveUnsubscribers.push(uPat);

        if (allowed.includes("patients") || allowed.includes("pnl") || allowed.includes("supersearch")) {
            const uVip = db.collection("vip_requests").onSnapshot((snap) => {
                allVipRequests = [];
                snap.forEach(doc => {
                    const d = doc.data();
                    const ts = getDateObj(d.created_at);
                    allVipRequests.push({ uid: doc.id, ...d, tsMillis: ts ? ts.getTime() : 0 });
                });
                allVipRequests.sort((a, b) => b.tsMillis - a.tsMillis);
                if (allowed.includes("patients")) renderVipTable();
                if (allowed.includes("pnl")) calculateProfitAndLoss();
            }, (err) => console.warn("VIP listener:", err.message));
            liveUnsubscribers.push(uVip);
        }

        if (allowed.includes("patients") || allowed.includes("supersearch")) {
            const uVipEdits = db.collection("vip_edit_requests").onSnapshot((snap) => {
                allVipEditRequests = [];
                snap.forEach(doc => {
                    const d = doc.data();
                    const ts = getDateObj(d.created_at || d.updated_at);
                    allVipEditRequests.push({ docId: doc.id, ...d, tsMillis: ts ? ts.getTime() : 0 });
                });
                allVipEditRequests.sort((a, b) => b.tsMillis - a.tsMillis);
                if (allowed.includes("patients")) renderVipEditRequestsTable();
            }, (err) => console.warn("VIP Edit Requests listener:", err.message));
            liveUnsubscribers.push(uVipEdits);
        }
    }

    if (allowed.includes("promos") || canManageSampleCollection()) {
        const uPromo = db.collection("promo_codes").onSnapshot((snap) => {
            allPromoCodes = [];
            snap.forEach(doc => allPromoCodes.push({ code: doc.id, ...doc.data() }));
            if (allowed.includes("promos")) renderPromoTable();
            if (typeof renderWalkinStaffPromoChips === "function") renderWalkinStaffPromoChips();
        }, (err) => console.warn("Promo listener:", err.message));
        liveUnsubscribers.push(uPromo);
    }

    if (allowed.includes("push")) {
        if (typeof bindAdminAlertSettingsListener === "function") bindAdminAlertSettingsListener();
        const uPush = db.collection("push_notifications").onSnapshot((snap) => {
            allPushLogs = [];
            snap.forEach(doc => {
                const d = doc.data();
                const ts = getDateObj(d.created_at || d.processed_at);
                allPushLogs.push({ docId: doc.id, ...d, tsMillis: ts ? ts.getTime() : 0 });
            });
            allPushLogs.sort((a, b) => b.tsMillis - a.tsMillis);
            renderPushHistoryTable();
        }, (err) => console.warn("Push logs listener:", err.message));
        liveUnsubscribers.push(uPush);
    }

    if (allowed.includes("withdrawals")) {
        const uKyc = db.collection("withdrawal_profiles").onSnapshot((snap) => {
            allKycProfiles = [];
            snap.forEach(d => allKycProfiles.push({ docId: d.id, ...d.data() }));
            renderWithdrawalsTable();
        });
        const uPay = db.collection("payout_requests").onSnapshot((snap) => {
            allPayouts = [];
            snap.forEach(d => allPayouts.push({ docId: d.id, ...d.data() }));
            renderWithdrawalsTable();
            if (allowed.includes("pnl")) calculateProfitAndLoss();
        });
        liveUnsubscribers.push(uKyc, uPay);
    }

    if (allowed.includes("support") || allowed.includes("supersearch")) {
        const uRx = db.collection("prescriptions").onSnapshot((snap) => {
            allPrescriptions = [];
            snap.forEach(d => allPrescriptions.push({ docId: d.id, ...d.data() }));
            if (allowed.includes("support")) renderRxAndSupportTables();
        });
        const uSup = db.collection("support_queries").onSnapshot((snap) => {
            allSupportQueries = [];
            snap.forEach(d => allSupportQueries.push({ docId: d.id, ...d.data() }));
            if (allowed.includes("support")) renderRxAndSupportTables();
        });
        liveUnsubscribers.push(uRx, uSup);
    }

    if (allowed.includes("pnl")) {
        const uExp = db.collection("expenses").onSnapshot((snap) => {
            allExpenses = [];
            snap.forEach(d => allExpenses.push({ docId: d.id, ...d.data() }));
            allExpenses.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
            calculateProfitAndLoss();
        });
        liveUnsubscribers.push(uExp);
    }

    if (allowed.includes("staff")) {
        const uStaff = db.collection("admin_roles").onSnapshot((snap) => {
            allStaffList = [];
            snap.forEach(d => allStaffList.push({ email: d.id, ...d.data() }));
            renderStaffTable();
        });
        liveUnsubscribers.push(uStaff);
    }
    if (typeof applyAdminAlertDeepLink === "function") applyAdminAlertDeepLink(allowed);
}

async function refreshAllAdminData(manualClick = false) {
    const icon = document.getElementById("refreshIcon");
    const btn = document.getElementById("btnMasterRefresh");
    if (icon) icon.classList.add("fa-spin");
    if (btn) btn.disabled = true;

    try {
        await Promise.allSettled([loadSheetRulesAndCatalog(manualClick)]);
        startRealtimeAdminListeners();
        if (manualClick) showAdminToast("✅ Live data & sheet prices refreshed!", "success");
    } catch (e) {
        if (manualClick) showAdminToast("Refresh encountered an error.", "error");
    } finally {
        setTimeout(() => {
            if (icon) icon.classList.remove("fa-spin");
            if (btn) btn.disabled = false;
        }, 500);
    }
}

// =======================================================
// 5. LIVE HEALTH CAMP CONTROL + SEPARATE CAMP ENTRIES TABLE
// =======================================================
function renderCampSettingsUI() {
    const badge = document.getElementById("campStatusLiveBadge");
    const areaEl = document.getElementById("campAreaInput");
    const dateEl = document.getElementById("campDateInput");
    const v1El = document.getElementById("campVip1Input");
    const v2El = document.getElementById("campVip2Input");
    const vExtraEl = document.getElementById("campVipExtraInput");

    const rt = bhvGetCampRuntimeState(currentCampSettings);
    const areaTxt = String((currentCampSettings && currentCampSettings.area_name) || "ACTIVE").trim();
    const fmtBrief = (ms) => {
        if (!ms) return "";
        try {
            return new Date(ms).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
        } catch (e) { return ""; }
    };
    let badgeCls = "badge b-cancelled";
    let badgeTxt = "CAMP OFF";
    let summaryTxt = "Tap button to set Camp Area, Auto ON/OFF timing, VIP offer & Push Alert.";

    if (rt.state === "LIVE") {
        badgeCls = "badge b-completed";
        badgeTxt = `CAMP LIVE • ${areaTxt}`;
        summaryTxt = `${currentCampSettings.camp_date || areaTxt}${rt.endMs ? " • Auto OFF: " + fmtBrief(rt.endMs) : ""}`;
    } else if (rt.state === "SCHEDULED") {
        badgeCls = "badge b-confirmed";
        badgeTxt = `SCHEDULED • ${areaTxt}`;
        summaryTxt = `Auto ON: ${fmtBrief(rt.startMs)} → Auto OFF: ${fmtBrief(rt.endMs)}`;
    } else if (rt.state === "EXPIRED") {
        badgeCls = "badge b-cancelled";
        badgeTxt = `AUTO ENDED • ${areaTxt}`;
        summaryTxt = `Camp time ended (${fmtBrief(rt.endMs)}). Auto turned OFF.`;
        if (currentCampSettings && currentCampSettings.active === true && !window.__bhvCampAutoOffBusy && typeof db !== "undefined" && hasTabAccess("camp")) {
            window.__bhvCampAutoOffBusy = true;
            db.collection("settings").doc("camp_mode").set({
                active: false,
                auto_turned_off_at: firebase.firestore.FieldValue.serverTimestamp(),
                auto_off_reason: "SCHEDULE_ENDED"
            }, { merge: true }).catch(() => {}).finally(() => { setTimeout(() => { window.__bhvCampAutoOffBusy = false; }, 15000); });
        }
    }

    if (badge) { badge.className = badgeCls; badge.innerText = badgeTxt; }
    const modalBadge = document.getElementById("campModalStatusBadge");
    if (modalBadge) { modalBadge.className = badgeCls; modalBadge.innerText = badgeTxt; }
    const sumEl = document.getElementById("campCompactSummaryText");
    if (sumEl) sumEl.innerText = summaryTxt;
    const qPushBtn = document.getElementById("btnQuickCampPush");
    if (qPushBtn) qPushBtn.style.display = (rt.state === "LIVE" || rt.state === "SCHEDULED") ? "inline-flex" : "none";
    const pushHint = document.getElementById("campPushStatusHint");
    if (pushHint) {
        const curKey = bhvGetUnifiedCampDismissKey(currentCampSettings);
        const alreadySent = !!(currentCampSettings && currentCampSettings.last_camp_push_key && currentCampSettings.last_camp_push_key === curKey);
        pushHint.innerText = alreadySent
            ? "Is camp schedule ke liye Push Alert bheja ja chuka hai ✓ (Dobara bhejne ke liye button dabayein)."
            : "Start time par Camp auto ON aur end time par auto OFF hoga. Niche button se sabhi patients ko push bhejein.";
    }
    if (areaEl && document.activeElement !== areaEl) areaEl.value = currentCampSettings.area_name || "";
    if (dateEl && document.activeElement !== dateEl) dateEl.value = currentCampSettings.camp_date || "";
    const addrEl = document.getElementById("campAddressInput");
    const pinEl = document.getElementById("campPincodeInput");
    const sdEl = document.getElementById("campStartDateInput");
    const edEl = document.getElementById("campEndDateInput");
    const stEl = document.getElementById("campStartTimeInput");
    const etEl = document.getElementById("campEndTimeInput");
    if (addrEl && document.activeElement !== addrEl) addrEl.value = currentCampSettings.camp_address || "";
    if (pinEl && document.activeElement !== pinEl) pinEl.value = currentCampSettings.camp_pincode || "";
    if (sdEl && document.activeElement !== sdEl) sdEl.value = currentCampSettings.camp_start_date || "";
    if (edEl && document.activeElement !== edEl) edEl.value = currentCampSettings.camp_end_date || "";
    if (stEl && document.activeElement !== stEl) stEl.value = currentCampSettings.camp_start_time || "";
    if (etEl && document.activeElement !== etEl) etEl.value = currentCampSettings.camp_end_time || "";
    if (v1El && document.activeElement !== v1El) v1El.value = currentCampSettings.vip_1_price || "";
    if (v2El && document.activeElement !== v2El) v2El.value = currentCampSettings.vip_2_price || "";
    if (vExtraEl && document.activeElement !== vExtraEl) vExtraEl.value = currentCampSettings.vip_extra_member_price || 1600;
    if (typeof syncAdminCampGpsUI === "function") syncAdminCampGpsUI();
}

async function saveCampModeSettings(turnOn) {
    if (!hasTabAccess("camp")) return;

    const area = document.getElementById("campAreaInput").value.trim();
    let campDate = document.getElementById("campDateInput").value.trim();
    const campAddress = (document.getElementById("campAddressInput")?.value || "").trim();
    const campPincode = (document.getElementById("campPincodeInput")?.value || "").replace(/\D/g, "").slice(0, 6);
    const campMapLinkRaw = (document.getElementById("campMapLinkInput")?.value || "").trim();
    const campMapLink = /^https?:\/\/\S+/i.test(campMapLinkRaw) ? campMapLinkRaw : "";
    const parsedMapCoords = campMapLink ? bhvParseCoordsFromMapLink(campMapLink) : null;
    const rawLatVal = (document.getElementById("campLatInput")?.value || "").trim();
    const rawLngVal = (document.getElementById("campLngInput")?.value || "").trim();
    const campLat = rawLatVal !== "" && Number.isFinite(Number(rawLatVal)) ? Number(Number(rawLatVal).toFixed(6)) : (parsedMapCoords ? parsedMapCoords.lat : "");
    const campLng = rawLngVal !== "" && Number.isFinite(Number(rawLngVal)) ? Number(Number(rawLngVal).toFixed(6)) : (parsedMapCoords ? parsedMapCoords.lng : "");
    const finalCampMapLink = campMapLink || ((campLat !== "" && campLng !== "") ? `https://www.google.com/maps?q=${campLat},${campLng}` : "");
    const campStartDate = (document.getElementById("campStartDateInput")?.value || "").trim();
    const rawEndDate = (document.getElementById("campEndDateInput")?.value || "").trim();
    const campEndDate = rawEndDate || campStartDate;
    const campStartTime = (document.getElementById("campStartTimeInput")?.value || "").trim();
    const campEndTime = (document.getElementById("campEndTimeInput")?.value || "").trim();
    const vip1 = Number(document.getElementById("campVip1Input").value || 0);
    const vip2 = Number(document.getElementById("campVip2Input").value || 0);
    const vipExtra = Number(document.getElementById("campVipExtraInput")?.value || 1600) || 1600;

    const toMins24 = (hhmm) => {
        const m = /^(\d{2}):(\d{2})$/.exec(hhmm || "");
        if (!m) return null;
        return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    };
    const fmt12 = (hhmm) => {
        const mins = toMins24(hhmm);
        if (mins === null) return "";
        const h24 = Math.floor(mins / 60);
        const mm = String(mins % 60).padStart(2, "0");
        const ap = h24 >= 12 ? "PM" : "AM";
        const h12 = (h24 % 12) === 0 ? 12 : (h24 % 12);
        return `${String(h12).padStart(2, "0")}:${mm} ${ap}`;
    };
    const fmtShortDate = (iso) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
        if (!m) return iso || "";
        const mons = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
        return `${parseInt(m[3], 10)} ${mons[parseInt(m[2], 10) - 1] || m[2]}`;
    };

    if (turnOn) {
        if (!area) {
            return showMsg("Please enter the Camp Area / Location Name before turning Camp ON.", "Area Name Required");
        }
        if (!campAddress) {
            return showMsg("Please enter the Complete Camp Venue Address so patients see it on checkout instead of the Centre address.", "Camp Address Required");
        }
        if (campPincode && campPincode.length !== 6) {
            return showMsg("Please enter a valid 6-digit Camp Pincode or leave it blank.", "Invalid Pincode");
        }
        if (!campStartDate) {
            return showMsg("Please select the Camp Start Date.", "Camp Date Required");
        }
        if (campEndDate && campEndDate < campStartDate) {
            return showMsg("Camp End Date cannot be earlier than Camp Start Date.", "Invalid Camp Dates");
        }
        const sMins = toMins24(campStartTime);
        const eMins = toMins24(campEndTime);
        if (sMins === null || eMins === null) {
            return showMsg("Please select both Camp Start Time and Camp End Time.", "Camp Timing Required");
        }
        if (eMins <= sMins) {
            return showMsg("Camp End Time must be later than Camp Start Time.", "Invalid Camp Timing");
        }
    }

    if (!campDate && campStartDate && campStartTime && campEndTime) {
        const dPart = (campEndDate && campEndDate !== campStartDate)
            ? `${fmtShortDate(campStartDate)} – ${fmtShortDate(campEndDate)}`
            : fmtShortDate(campStartDate);
        campDate = `${dPart} • ${fmt12(campStartTime)} – ${fmt12(campEndTime)}`;
    }

    const btnOn = document.getElementById("btnTurnCampOn");
    const btnOff = document.getElementById("btnTurnCampOff");
    if (btnOn) btnOn.disabled = true;
    if (btnOff) btnOff.disabled = true;

    try {
        await db.collection("settings").doc("camp_mode").set({
            active: turnOn === true,
            area_name: area,
            camp_date: campDate,
            camp_address: campAddress,
            camp_pincode: campPincode,
            camp_lat: campLat,
            camp_lng: campLng,
            camp_map_link: finalCampMapLink,
            camp_start_date: campStartDate,
            camp_end_date: campEndDate,
            camp_start_time: campStartTime,
            camp_end_time: campEndTime,
            vip_1_price: vip1,
            vip_2_price: vip2,
            vip_extra_member_price: vipExtra,
            updated_by: currentStaff.email,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        const savedCfg = {
            active: turnOn === true,
            area_name: area,
            camp_date: campDate,
            camp_address: campAddress,
            camp_pincode: campPincode,
            camp_lat: campLat,
            camp_lng: campLng,
            camp_map_link: finalCampMapLink,
            camp_start_date: campStartDate,
            camp_end_date: campEndDate,
            camp_start_time: campStartTime,
            camp_end_time: campEndTime,
            vip_1_price: vip1,
            vip_2_price: vip2,
            vip_extra_member_price: vipExtra
        };
        const rtAfter = bhvGetCampRuntimeState(savedCfg);
        if (turnOn && rtAfter.state === "EXPIRED") {
            showAdminToast("Warning: Camp End Time pehle hi nikal chuka hai — timing aage ki select karein.", "error");
        } else if (turnOn && rtAfter.state === "SCHEDULED") {
            showAdminToast(`Health Camp Scheduled (${area}) — Start time par Auto ON ho jayega!`, "success");
        } else {
            showAdminToast(
                turnOn ? `🏕️ Health Camp LIVE at ${area}!` : "Health Camp turned OFF.",
                turnOn ? "success" : "error"
            );
        }
        if (typeof closeCampControlModal === "function") closeCampControlModal();
        if (turnOn && rtAfter.state !== "EXPIRED" && typeof sendCampBroadcastPush === "function") {
            setTimeout(() => { sendCampBroadcastPush(savedCfg, true); }, 250);
        }
    } catch (err) {
        showMsg("Error saving camp status: " + err.message, "Error");
    } finally {
        if (btnOn) btnOn.disabled = false;
        if (btnOff) btnOff.disabled = false;
    }
}

function renderCampBookingsTable() {
    const tbody = document.getElementById("campBookingsTableBody");
    const countBadge = document.getElementById("campCountBadge");

    const campBookings = allBookings.filter(b => String(b.booking_source || "").toLowerCase() === "camp");
    const pendingCampCount = campBookings.filter(b => String(b.status || "pending").toLowerCase() === "pending").length;

    if (countBadge) {
        countBadge.innerText = pendingCampCount;
        countBadge.style.display = pendingCampCount > 0 ? "inline-block" : "none";
    }

    if (!tbody) return;

    const search = (document.getElementById("campSearchInput")?.value || "").toLowerCase().trim();
    const statusFilter = (document.getElementById("campStatusFilter")?.value || "ALL").toLowerCase();

    if (typeof updateAllAdminPendingBadges === "function") updateAllAdminPendingBadges();
    if (typeof syncMobFilterCountsUI === "function") syncMobFilterCountsUI("camp", campBookings);

    const filtered = campBookings.filter(b => {
        const st = String(b.status || "pending").toLowerCase();
        if (statusFilter !== "all" && !st.includes(statusFilter)) return false;
        if (typeof matchesMobExtraFilter === "function" && !matchesMobExtraFilter("camp", b)) return false;
        if (search) {
            const itemsStr = (Array.isArray(b.cart_items) ? b.cart_items : []).map(i => i.service_name || "").join(" ").toLowerCase();
            const hay = `${b.order_id || ""} ${b.patient_name || ""} ${b.mobile || ""} ${b.camp_area || ""} ${b.area || ""} ${itemsStr}`.toLowerCase();
            if (!hay.includes(search)) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-row-cell" style="text-align:center; padding:26px; color:#64748b;">No health camp entries found.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(b => buildBookingRowHtml(b, true)).join("");
}

// =======================================================
// 6. REGULAR BOOKINGS — STRICT WORKFLOW: CONFIRM → COLLECTION → REPORT
// =======================================================
function getOrderReportUrls(order) {
    if (!order) return [];
    const urls = [];
    const addUrl = (u) => {
        const clean = String(u || "").trim();
        if (clean && !urls.includes(clean)) urls.push(clean);
    };
    if (Array.isArray(order.report_pdf)) {
        order.report_pdf.forEach(addUrl);
    } else if (order.report_pdf) {
        try {
            const parsed = JSON.parse(order.report_pdf);
            if (Array.isArray(parsed)) parsed.forEach(addUrl);
            else addUrl(order.report_pdf);
        } catch (e) {
            addUrl(order.report_pdf);
        }
    }
    if (order.report_url) addUrl(order.report_url);
    return urls;
}

function renderStarsHtml(ratingVal) {
    const r = Math.max(0, Math.min(5, Math.round(Number(ratingVal) || 0)));
    if (!r) return "";
    return "★".repeat(r) + "☆".repeat(5 - r);
}

function isUnapprovedVipBooking(booking) {
    const st = String(booking.status || "").toLowerCase();
    if (st.includes("cancel") || booking.reverted_to_basic) return false;

    const tier = String(booking.pricing_tier || "").toLowerCase();
    if (tier === "basic" || tier === "camp") return false;
    const bookedAtPendingVip = (booking.is_vip_pending_booking === true || tier === "pending");

    if (booking.uid) {
        const pat = allPatients.find(p => p.uid === booking.uid);
        if (pat) {
            const livePlan = String(pat.current_plan_status || pat.plan || "").toLowerCase();
            if (livePlan === "vip") return false;
            if (bookedAtPendingVip || tier === "vip") return true;
        }
    }
    return bookedAtPendingVip;
}

function clearBookingFilters() {
    document.getElementById("bookingSearchInput").value = "";
    document.getElementById("bookingStatusFilter").value = "ALL";
    document.getElementById("bookingDateFilter").value = "";
    const hcEl = document.getElementById("bookingHcFilter");
    if (hcEl) hcEl.value = "ALL";
    if (typeof resetMobExtraState === "function") resetMobExtraState("bookings");
    renderBookingsTable();
}

function renderBookingsTable() {
    if (typeof renderWalkinBookingsTable === "function") renderWalkinBookingsTable();
    const tbody = document.getElementById("bookingsTableBody");
    if (!tbody) return;

    const hcFilter = (document.getElementById("bookingHcFilter")?.value || "ALL").toLowerCase();
    const regularBookings = allBookings.filter(b => {
        if (isCampBookingRecord(b) || isDeskWalkinBookingRecord(b)) return false;
        if (hcFilter === "requested") return isHardCopyRequestedPending(b);
        if (hcFilter === "delivered") return isHardCopyDelivered(b);
        return true;
    });

    const search = document.getElementById("bookingSearchInput").value.toLowerCase().trim();
    const statusFilter = document.getElementById("bookingStatusFilter").value.toLowerCase();
    const dateFilter = document.getElementById("bookingDateFilter").value;

    let pendingCnt = 0, collectedCnt = 0, completedCnt = 0;
    regularBookings.forEach(b => {
        const st = String(b.status || "pending").toLowerCase();
        if (st.includes("complete")) completedCnt++;
        else if (st.includes("sample")) collectedCnt++;
        else if (!st.includes("cancel")) pendingCnt++;
    });

    document.getElementById("kpiTotalOrders").innerText = regularBookings.length;
    document.getElementById("kpiPendingOrders").innerText = pendingCnt;
    document.getElementById("kpiCollectedOrders").innerText = collectedCnt;
    document.getElementById("kpiCompletedOrders").innerText = completedCnt;

    if (typeof updateAllAdminPendingBadges === "function") updateAllAdminPendingBadges();
    if (typeof syncMobFilterCountsUI === "function") syncMobFilterCountsUI("bookings", regularBookings);

    const filtered = regularBookings.filter(b => {
        const st = String(b.status || "pending").toLowerCase();
        if (statusFilter !== "all" && !st.includes(statusFilter)) return false;
        if (dateFilter && b.isoDate !== dateFilter && String(b.collection_date || "") !== dateFilter) return false;
        if (typeof matchesMobExtraFilter === "function" && !matchesMobExtraFilter("bookings", b)) return false;
        if (search) {
            const itemsStr = (Array.isArray(b.cart_items) ? b.cart_items : []).map(i => i.service_name || "").join(" ").toLowerCase();
            const hay = `${b.order_id || ""} ${b.patient_name || ""} ${b.mobile || ""} ${b.area || ""} ${b.patient_dob || ""} ${itemsStr}`.toLowerCase();
            if (!hay.includes(search)) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-row-cell" style="text-align:center; padding:28px; color:#64748b;">No bookings found matching filters.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(b => buildBookingRowHtml(b, false)).join("");
}

function buildBookingRowHtml(b, isCampView = false) {
    const canUploadReport = canManageBookingReports();
    const canCollectSample = canManageSampleCollection();
    const canCancel = canCancelBookings();
    const canSeeB2B = (currentStaff.role === "super_admin");

    const st = String(b.status || "Pending").toLowerCase();
    const isCompleted = st.includes("complete");
    const isCancelled = st.includes("cancel");
    const isSampleCollected = st.includes("sample");
    const isConfirmed = st.includes("confirm");
    const isPending = !isConfirmed && !isSampleCollected && !isCompleted && !isCancelled;

    let badgeCls = "b-pending";
    if (isSampleCollected) badgeCls = "b-sample";
    else if (isConfirmed) badgeCls = "b-confirmed";
    else if (isCompleted) badgeCls = "b-completed";
    else if (isCancelled) badgeCls = "b-cancelled";

    const items = Array.isArray(b.cart_items) ? b.cart_items : [];
    const itemsHtml = items.map(i => {
        const labTag = i.selected_lab_name ? ` <small style="color:#0056b3;">[${escapeHtml(i.selected_lab_name)}]</small>` : "";
        const dupTag = i.is_duplicate_covered ? ` <span style="font-size:10px;background:#dcfce7;color:#166534;padding:1px 5px;border-radius:4px;font-weight:800;">₹0 in ${escapeHtml(i.included_in_package || "Package")}</span>` : "";
        return `<div>• <b>${escapeHtml(i.service_name)}</b>${Number(i.qty || 1) > 1 ? ` (x${i.qty})` : ""}${labTag}${dupTag}</div>`;
    }).join("") || "Diagnostic Order";

    let slotTxt = b.slot || "As scheduled";
    if (!b.slot && b.lab_slots && typeof b.lab_slots === "object") {
        const parts = Object.values(b.lab_slots).filter(s => s && s.date).map(s => `${s.date} ${s.time || ""}`);
        if (parts.length) slotTxt = parts.join(" | ");
    } else if (b.collection_date && !b.slot) {
        slotTxt = `${b.collection_date} ${b.collection_time || ""}`.trim();
    }

    const vipEcgLine = (b.vip_ecg_pft_date && b.vip_ecg_pft_time)
        ? `<div style="margin-top:4px; font-size:11px; font-weight:700; color:#b45309;"><i class="fas fa-heartbeat"></i> VIP ECG/PFT: ${escapeHtml(b.vip_ecg_pft_date)} ${escapeHtml(b.vip_ecg_pft_time)}</div>`
        : "";

    const clubbedBadgeHtml = (b.is_clubbed_visit && b.clubbed_with_order_id)
        ? `<div><span class="badge-clubbed"><i class="fas fa-truck"></i> Same Visit (#${escapeHtml(b.clubbed_with_order_id)})</span></div>`
        : "";

    const rescheduledBadgeHtml = b.rescheduled_by === "patient"
        ? `<div><span class="badge-rescheduled" title="Previous slot: ${escapeHtml(b.previous_slot || "")}"><i class="far fa-clock"></i> Rescheduled by Patient</span></div>`
        : "";

    const ageStr = formatAdminBookingAge(b);
    const ageGenderBadge = (ageStr || b.patient_gender)
        ? ` <span style="font-size:11px; color:var(--primary); font-weight:700;">(${escapeHtml([ageStr, b.patient_gender || ""].filter(Boolean).join(" / "))})</span>`
        : "";

    const dobPillHtml = b.patient_dob
        ? `<span class="meta-dob-pill"><i class="fas fa-birthday-cake"></i> DOB: ${escapeHtml(formatShortDob(b.patient_dob))}</span>`
        : "";

    const areaPillHtml = b.area
        ? `<span class="meta-area-pill"><i class="fas fa-map-pin"></i> Sector/Area: ${escapeHtml(b.area)}</span>`
        : "";

    const multiMembersHtml = (Array.isArray(b.selected_members) && b.selected_members.length > 1)
        ? `<div style="margin-top:4px; font-size:11px; color:#334155; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:4px 7px;">
            <b>${b.selected_members.length} Members:</b> ${b.selected_members.map(m => `${escapeHtml(m.name)} (${escapeHtml(formatAdminBookingAge(m) || "-")} / ${escapeHtml(m.gender || "-")})`).join(", ")}
           </div>`
        : "";

    const cleanMobile = String(b.mobile || "").replace(/\D/g, "").slice(-10);
    const callBtn = cleanMobile.length === 10
        ? ` <a href="tel:${cleanMobile}" style="color:#059669; font-weight:800; text-decoration:none; margin-left:6px;"><i class="fas fa-phone-alt"></i> Call</a>`
        : "";

    const mapUrl = b.map_link || (b.location_lat && b.location_lng ? `https://www.google.com/maps?q=${b.location_lat},${b.location_lng}` : "");
    const mapLinkHtml = mapUrl
        ? `<div style="margin-top:5px;"><a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:5px; background:#eff6ff; color:#1d4ed8; padding:4px 9px; border-radius:7px; font-size:11.5px; font-weight:800; text-decoration:none; border:1px solid #bfdbfe;"><i class="fas fa-map-marker-alt"></i> Open Google Map</a></div>`
        : "";

    const bookedByAdminTag = b.booked_by_admin
        ? ` <span class="badge b-confirmed" style="background:#f3e8ff; color:#6d28d9;">BY DESK</span>`
        : "";

    const sourceBadge = b.booking_source === "walkin"
        ? ` <span class="badge b-confirmed">WALK-IN</span>`
        : (b.booking_source === "camp" ? ` <span class="badge b-sample">CAMP${b.camp_area ? " • " + escapeHtml(b.camp_area) : ""}</span>` : bookedByAdminTag);

    const paySt = v8mBill(b);
    const payColor = paySt.startsWith("PAID") ? "var(--success)" : "var(--danger)";
    const orderNum = b.order_id || b.docId;
    const pNameSafe = b.patient_name || "Patient";
    const modeTxt = b.booking_source === "camp"
        ? `Health Camp${b.camp_area ? " (" + b.camp_area + ")" : ""}`
        : (String(b.fulfillment || "home").toLowerCase().includes("home") ? "Home Sample Collection" : "Center Visit (Main Jhajjar Road, Bahadurgarh)");

    const reportUrls = getOrderReportUrls(b);
    const waLinksBlock = reportUrls.map((u, idx) => (reportUrls.length > 1 ? `Report ${idx + 1}: ${u}` : `Download Report PDF: ${u}`)).join("\n");
    const waReportMsg = reportUrls.length > 0
        ? `Namaste ${pNameSafe}, your diagnostic report${reportUrls.length > 1 ? "s" : ""} for Order #${orderNum} from Bhavya Diagnostics Bahadurgarh ${reportUrls.length > 1 ? "are" : "is"} ready.\n\n${waLinksBlock}\n\nHelpline: 89501 12467`
        : "";
    const waShareBtn = (reportUrls.length > 0 && cleanMobile.length === 10)
        ? `<a href="https://wa.me/91${cleanMobile}?text=${encodeURIComponent(waReportMsg)}" target="_blank" rel="noopener noreferrer" class="btn-act btn-wa"><i class="fab fa-whatsapp"></i> WA Report${reportUrls.length > 1 ? "s (" + reportUrls.length + ")" : ""}</a>`
        : "";

    const waConfirmMsg = `Namaste ${pNameSafe}, your booking #${orderNum} at Bhavya Diagnostics Bahadurgarh is CONFIRMED.\n\nMode: ${modeTxt}\nSlot: ${slotTxt}\nTotal bill: ₹${Number(b.final_total || 0)} (${paySt})\n\nPlease follow fasting instructions if applicable. Helpline: 89501 12467`;
    const waConfirmBtn = (canCollectSample && isConfirmed && cleanMobile.length === 10)
        ? `<a href="https://wa.me/91${cleanMobile}?text=${encodeURIComponent(waConfirmMsg)}" target="_blank" rel="noopener noreferrer" class="btn-act btn-wa-soft"><i class="fab fa-whatsapp"></i> WA Slot</a>`
        : "";

    const safeCollectorForWa = getSafeCollectorDisplayName(b.sample_collected_by);
    const collectorWaSegment = safeCollectorForWa ? ` by ${safeCollectorForWa}` : "";
    const waSampleMsg = `Namaste ${pNameSafe}, your diagnostic sample for Order #${orderNum} has been safely collected${collectorWaSegment} for Bhavya Diagnostics.\n\nAmount: ₹${Number(b.final_total || 0)}\nPayment Status: ${paySt}\n\nYour digital report will be shared soon on WhatsApp & Dashboard. Helpline: 89501 12467`;
    const waSampleBtn = (canCollectSample && isSampleCollected && cleanMobile.length === 10)
        ? `<a href="https://wa.me/91${cleanMobile}?text=${encodeURIComponent(waSampleMsg)}" target="_blank" rel="noopener noreferrer" class="btn-act btn-wa-soft"><i class="fab fa-whatsapp"></i> WA Sample</a>`
        : "";

    const reportLinkHtml = reportUrls.length > 0
        ? `<div style="margin-top:5px; display:flex; flex-direction:column; gap:3px;">` +
          reportUrls.map((u, i) => `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer" style="color:var(--success); font-weight:800; font-size:12px; text-decoration:none;"><i class="fas fa-file-pdf"></i> View Report ${reportUrls.length > 1 ? i + 1 : "PDF"}</a>`).join("") +
          formatReportUploaderBadgeHtml(b) + `</div>`
        : "";

    const retestUrlHtml = b.retest_report_url
        ? `<div style="margin-top:4px;"><a href="${escapeHtml(b.retest_report_url)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary); font-weight:800; font-size:12px; text-decoration:none;"><i class="fas fa-shield-alt"></i> View Re-test PDF</a></div>`
        : "";

    const safeDisplayCollector = getSafeCollectorDisplayName(b.sample_collected_by);
    const markedLoginLabel = (b.sample_marked_by_name && b.sample_marked_by)
        ? `${b.sample_marked_by_name} (${b.sample_marked_by})`
        : (b.sample_marked_by_name || b.sample_marked_by || "");
    const collectedParts = [];
    if (safeDisplayCollector) collectedParts.push(`<div><i class="fas fa-vial"></i> Collector: ${escapeHtml(safeDisplayCollector)}</div>`);
    if (markedLoginLabel && (isSampleCollected || isCompleted)) collectedParts.push(`<div style="color:#475569;font-size:10.5px;"><i class="fas fa-user-shield"></i> Login ID: ${escapeHtml(markedLoginLabel)}</div>`);
    const chRec = canCollectSample ? allClinicalNotes[b.docId] : null;
    if (chRec) {
        const chParts = [chRec.symptoms, chRec.medicines, Array.isArray(chRec.conditions) ? chRec.conditions.join(", ") : ""].filter(Boolean).join(" • ");
        const chShort = chParts.length > 55 ? chParts.slice(0, 55) + "…" : (chParts || "Notes saved");
        collectedParts.push(`<div style="margin-top:3px;font-size:10.5px;color:#5b21b6;background:#f5f3ff;border:1px solid #ddd6fe;border-radius:5px;padding:2px 6px;"><i class="fas fa-lock"></i> <b>History:</b> ${escapeHtml(chShort)}</div>`);
    }
    const collectedNote = collectedParts.length
        ? `<div style="font-size:11.5px; color:#0369a1; font-weight:700; margin-top:4px;">${collectedParts.join("")}</div>`
        : "";

    const cancelReasonHtml = (isCancelled && b.cancel_reason)
        ? `<div style="font-size:11px; color:#991b1b; background:#fef2f2; border:1px solid #fecaca; padding:4px 7px; border-radius:6px; margin-top:4px;"><b>Reason:</b> ${escapeHtml(b.cancel_reason)}</div>`
        : "";

    // Wallet, Promo, Referral & VIP Discount Breakdown inside Booking Details Row
    const walletDiscAmt = Number(b.wallet_used ?? b.wallet_discount ?? 0) || 0;
    const promoDiscAmt = Number(b.promo_discount ?? 0) || 0;
    const refDiscAmt = Number(b.referral_discount ?? b.ref_discount ?? 0) || 0;
    const refCodeLabel = String(b.referral_code || b.referral_code_used || "").trim();
    const manualDiscAmt = Number(b.manual_discount ?? 0) || 0;
    const vipDiscAmt = Number(b.vip_discount ?? 0) || 0;

    let discountsHtml = "";
    if (walletDiscAmt > 0) {
        discountsHtml += `<div><span class="wallet-disc-pill"><i class="fas fa-wallet"></i> Wallet Discount: -₹${walletDiscAmt}</span></div>`;
    }
    if (promoDiscAmt > 0) {
        discountsHtml += `<div><span class="extra-disc-pill"><i class="fas fa-tag"></i> Promo${b.promo_code ? " (" + escapeHtml(b.promo_code) + ")" : ""}: -₹${promoDiscAmt}</span></div>`;
    }
    if (refDiscAmt > 0) {
        discountsHtml += `<div><span class="extra-disc-pill"><i class="fas fa-gift"></i> Referral${refCodeLabel ? " (" + escapeHtml(refCodeLabel) + ")" : ""}: -₹${refDiscAmt}</span></div>`;
    }
    if (manualDiscAmt > 0) {
        discountsHtml += `<div><span class="extra-disc-pill"><i class="fas fa-percent"></i> Manual Disc: -₹${manualDiscAmt}</span></div>`;
    }
    const isCampRow = isCampBookingRecord(b) || String(b.pricing_tier || "").toLowerCase() === "camp";
    const campDiscAmt = isCampRow ? Math.max(0, Number(b.camp_discount || b.vip_discount || 0)) : 0;
    if (campDiscAmt > 0) {
        discountsHtml += `<div><small style="color:#047857; font-weight:700;"><i class="fas fa-campground"></i> Camp Rate Savings: ₹${campDiscAmt}</small></div>`;
    } else if (!isCampRow && vipDiscAmt > 0) {
        discountsHtml += `<div><small style="color:#b45309; font-weight:700;"><i class="fas fa-crown"></i> VIP Rate Savings: ₹${vipDiscAmt}</small></div>`;
    }

    const refPendingBadge = "";

    const effectiveB2b = getBookingEffectiveB2bCost(b);
    const hasVipBlood = isVipBloodBooking(b);
    const b2bLineHtml = canSeeB2B
        ? (isCompleted || hasVipBlood
            ? `<br><small style="color:#b45309; font-weight:800;">B2B Lab Cost: ₹${effectiveB2b}${hasVipBlood ? " (VIP Pkg)" : ""}</small>`
            : `<br><small style="color:#94a3b8; font-weight:600;">B2B Cost: On Completion</small>`)
        : "";

    const vipWarnHtml = isUnapprovedVipBooking(b)
        ? `<div class="vip-unapproved-warn" ${canCollectSample && b.uid ? `onclick="openStaffVipCollectModal('${escapeHtml(b.uid)}', '${escapeHtml(b.docId)}')" style="cursor:pointer;" title="Tap to collect VIP payment"` : ""}><i class="fas fa-exclamation-triangle"></i> VIP Pending — Booked at VIP rates${canCollectSample && b.uid ? ` <span style="text-decoration:underline;font-weight:900;margin-left:4px;">(Tap: VIP Pay Due)</span>` : ""}.</div>`
        : "";

    const otherPatientTag = b.booked_for_other
        ? `<br><span style="font-size:10px; background:#e0e7ff; color:#3730a3; padding:2px 6px; border-radius:4px; font-weight:800;">OTHER PATIENT (${escapeHtml(String(b.pricing_tier || "BASIC").toUpperCase())})</span>`
        : "";

    const revertedTag = b.reverted_to_basic
        ? `<br><span style="font-size:10px; background:#fee2e2; color:#991b1b; padding:2px 6px; border-radius:4px; font-weight:800;">REVERTED TO BASIC</span>`
        : "";

    // STRICT WORKFLOW ENFORCEMENT:
    // Step 1 (Pending): ONLY Confirm (+ Bill / Cancel)
    // Step 2 (Confirmed): ONLY Sample Collected (+ Bill / Mark Paid / Cancel / WA Slot)
    // Step 3 (Sample Collected / Completed): ONLY Upload / Manage Report (+ Bill / Mark Paid / WA Sample or Report)
    let actionBtns = [];
    actionBtns.push(`<button class="btn-act btn-bill" onclick="openAdminBillPreview('${escapeHtml(b.docId)}')"><i class="fas fa-file-invoice"></i> Bill</button>
                    ${v8m11RefundActionHtml("lab", b.docId, b)}`);

    if (canCollectSample && isPending) {
        actionBtns.push(`<button class="btn-act btn-blue" onclick="updateOrderStatus('${escapeHtml(b.docId)}', 'Confirmed')"><i class="fas fa-check"></i> ${isCampView ? "Confirm Camp" : "1. Confirm Booking"}</button>`);
    }
    if (canCollectSample && isConfirmed) {
        actionBtns.push(`<button class="btn-act btn-sky" onclick="openSampleCollectModal('${escapeHtml(b.docId)}')"><i class="fas fa-vial"></i> 2. Sample Collected</button>`);
    }
    if (canCollectSample && isUnapprovedVipBooking(b) && b.uid) {
        actionBtns.push(`<button class="btn-act" style="background:#d97706;color:#fff;border:none;" onclick="openStaffVipCollectModal('${escapeHtml(b.uid)}', '${escapeHtml(b.docId)}')"><i class="fas fa-crown"></i> VIP Pay Due</button>`);
    }
    if (canCollectSample && !isCancelled) {
        const hasCh = !!allClinicalNotes[b.docId];
        actionBtns.push(`<button class="btn-act" style="background:${hasCh ? "#5b21b6" : "#f5f3ff"};color:${hasCh ? "#fff" : "#5b21b6"};border:1px solid #c4b5fd;" onclick="openClinicalHistoryModal('${escapeHtml(b.docId)}')"><i class="fas fa-notes-medical"></i> ${hasCh ? "History ✓" : "History"}</button>`);
    }
    if (typeof canCurrentStaffEditBookingPatient === "function" && canCurrentStaffEditBookingPatient(b)) {
        actionBtns.push(`<button class="btn-act btn-edit-pat" onclick="openEditBookingPatientModal('${escapeHtml(b.docId)}')"><i class="fas fa-user-edit"></i> Edit Patient</button>`);
    }
    if (b.booking_source === "camp" && currentStaff.role === "super_admin") {
        if (b.camp_comm_credited === true) {
            actionBtns.push(`<span class="badge b-completed" style="padding:5px 8px;"><i class="fas fa-check-circle"></i> Camp 5% Paid (₹${Number(b.camp_comm_amount || 0)})</span>`);
        } else if (isCompleted && paySt.startsWith("PAID") && Number(b.final_total || 0) > 0 && b.camp_partner_uid) {
            const cAmt = Math.round(Number(b.final_total || 0) * 0.05);
            if (cAmt > 0) {
                actionBtns.push(`<button class="btn-act btn-green" onclick="approveCampOrderCommission('${escapeHtml(b.docId)}','${escapeHtml(b.camp_partner_uid)}','${escapeHtml(String(b.camp_partner_name || 'Partner').replace(/'/g, ''))}',${cAmt})"><i class="fas fa-percentage"></i> Approve 5% (₹${cAmt})</button>`);
            }
        }
    }
    if (canUploadReport && (isSampleCollected || isCompleted)) {
        actionBtns.push(`<button class="btn-act btn-green" onclick="openReportUploadModal('${escapeHtml(b.docId)}')"><i class="fas fa-upload"></i> ${reportUrls.length > 0 ? "Manage Reports" : "3. Upload Report"}</button>`);
    }
    const canDeliverHardCopy = ["super_admin", "booking_staff", "phlebo_staff", "report_staff"].includes(currentStaff.role);
    if (canDeliverHardCopy && !isCancelled && !isHardCopyDelivered(b) && (isCompleted || reportUrls.length > 0 || isHardCopyRequestedPending(b))) {
        const isHcReq = isHardCopyRequestedPending(b);
        actionBtns.push(`<button class="btn-act btn-hc-deliver ${isHcReq ? "priority" : ""}" onclick="openHardCopyDeliveryModal('${escapeHtml(b.docId)}')"><i class="fas fa-print"></i> ${isHcReq ? "Deliver Hard Copy ★" : "Deliver Hard Copy"}</button>`);
    }
    if (canCollectSample && v8mCanCollect(b) && !isCancelled && !isPending) {
        actionBtns.push(`<button class="btn-act btn-amber" onclick="markOrderPaid('${escapeHtml(b.docId)}')"><i class="fas fa-rupee-sign"></i> Mark Paid</button>`);
    }
    const staffPayBtn = v8m12StaffPayActionHtml(b);
    if (staffPayBtn) actionBtns.push(staffPayBtn);
    if (typeof canCurrentStaffCancelOrder === "function" ? canCurrentStaffCancelOrder(b) : (canCancel && !isCompleted && !isCancelled)) {
        actionBtns.push(`<button class="btn-act btn-red" onclick="openAdminCancelModal('${escapeHtml(b.docId)}')"><i class="fas fa-ban"></i> Cancel</button>`);
    }
    if (waConfirmBtn) actionBtns.push(waConfirmBtn);
    if (waSampleBtn) actionBtns.push(waSampleBtn);
    if (waShareBtn) actionBtns.push(waShareBtn);

    const addressFull = [b.address, b.pincode].filter(Boolean).join(" - ");
    const slotColContent = isCampView
        ? `<span class="badge b-sample">${escapeHtml(b.camp_area || "Health Camp")}</span><small style="font-weight:700; display:block; margin-top:4px;">${escapeHtml(slotTxt)}</small>${b.camp_address ? `<small style="display:block; color:#065f46; font-weight:600; margin-top:2px; line-height:1.3;">${escapeHtml(b.camp_address)}</small>` : ""}${vipEcgLine}${rescheduledBadgeHtml}`
        : `<span class="badge b-confirmed">${escapeHtml(String(b.fulfillment || "home").toUpperCase())}</span><small style="font-weight:700; display:block; margin-top:4px;">${escapeHtml(slotTxt)}</small>${clubbedBadgeHtml}${rescheduledBadgeHtml}${vipEcgLine}`;

    const mainRowHtml = `
    <tr>
        <td data-label="${isCampView ? "Camp ID & Date" : "Order ID & Date"}"><strong>#${escapeHtml(orderNum)}</strong>${sourceBadge}<br><small style="color:#64748b;">${formatDateDisplay(b.created_at)}</small></td>
        <td data-label="Patient, DOB/Age & Sector/GPS">
            <strong>${escapeHtml(pNameSafe)}</strong>${ageGenderBadge}<br>
            <small>📞 ${escapeHtml(b.mobile || "-")}${callBtn}</small>
            <div style="display:flex; flex-wrap:wrap; gap:5px; margin-top:2px;">${dobPillHtml}${areaPillHtml}</div>
            ${typeof buildPatientEditedAuditBadgeHtml === "function" ? buildPatientEditedAuditBadgeHtml(b) : ""}
            ${multiMembersHtml}
            <small style="color:#64748b; display:block; margin-top:3px;">${escapeHtml(addressFull)}</small>
            ${mapLinkHtml}
        </td>
        <td data-label="Tests & Lab">${itemsHtml}</td>
        <td data-label="${isCampView ? "Camp Area & Slot" : "Slot & Mode"}">${slotColContent}</td>
        <td data-label="Billing, Wallet & B2B Cost">
            <strong>Bill: ₹${Number(b.final_total || 0)}</strong>
            <span style="font-size:10.5px; font-weight:800; color:${payColor}; margin-left:4px;">(${escapeHtml(paySt)})</span>
            ${paySt.startsWith("PAID") ? '<div style="color:#047857;font-size:11px;font-weight:700">₹0 to collect</div>' : paySt === "REVIEW" ? '<div style="color:#92400e">Do not collect</div>' : ""}
            ${discountsHtml}${b2bLineHtml}${refPendingBadge}${otherPatientTag}${revertedTag}${vipWarnHtml}
        </td>
        <td data-label="Status & Report">
            <span class="badge ${badgeCls}">${escapeHtml(b.status || "Pending")}</span>
            ${collectedNote}${cancelReasonHtml}${reportLinkHtml}${retestUrlHtml}${buildAdminHardCopyStatusHtml(b)}
        </td>
        <td data-label="Actions">
            <div class="actions-wrap">${actionBtns.join("")}</div>
        </td>
        <td colspan="7" class="mob-card-td">${typeof buildCompactMobileBookingCardHtml === "function" ? buildCompactMobileBookingCardHtml(b, { isCampView, orderNum, pNameSafe, ageStr, badgeCls, paySt, slotTxt, isPending, isConfirmed, isSampleCollected, isCompleted, isCancelled, reportUrls, canCollectSample, canUploadReport, actionBtnsHtml: actionBtns.join("") }) : ""}</td>
    </tr>`;

    const hasReview = Number(b.rating) > 0 || (b.feedback && String(b.feedback).trim() !== "");
    const reviewSubRowHtml = hasReview
        ? `<tr class="booking-review-subrow">
            <td colspan="7">
                <div class="review-strip-inner">
                    <div>
                        <strong style="color:#d97706;"><i class="fas fa-star"></i> Patient Review (${Number(b.rating || 0)}/5): ${renderStarsHtml(b.rating)}</strong>
                        ${b.feedback ? ` — <span style="font-weight:600;">"${escapeHtml(b.feedback)}"</span>` : ` <small style="color:#92400e;">(No written comment)</small>`}
                    </div>
                    <small style="color:#92400e; font-weight:700;">#${escapeHtml(orderNum)}</small>
                </div>
            </td>
           </tr>`
        : "";

    return mainRowHtml + reviewSubRowHtml;
}

// =======================================================
// ADMIN CANCEL BOOKING
// =======================================================
function openAdminCancelModal(docId) {
    if (!canCancelBookings()) return showMsg("You do not have permission to cancel bookings.", "Access Denied");
    const order = allBookings.find(b => b.docId === docId);
    if (!order) return;
    if (typeof canCurrentStaffCancelOrder === "function" && !canCurrentStaffCancelOrder(order)) {
        return showMsg("Booking cannot be cancelled after Sample Collection, Payment, or Completion. Only Super Admin can cancel this order.", "Cancellation Locked");
    }

    document.getElementById("acModalDocId").value = docId;
    document.getElementById("acModalOrderId").innerText = "#" + (order.order_id || docId);
    document.getElementById("acModalPatientName").innerText = order.patient_name || "Patient";
    document.getElementById("acReasonInput").value = "";
    document.getElementById("adminCancelModal").classList.add("active");
}

async function submitAdminCancelBooking() {
    if (!canCancelBookings()) return;
    const docId = document.getElementById("acModalDocId").value;
    const reason = document.getElementById("acReasonInput").value.trim();
    const order = allBookings.find(b => b.docId === docId);
    if (!order) return;
    if (typeof canCurrentStaffCancelOrder === "function" && !canCurrentStaffCancelOrder(order)) {
        return showMsg("Booking cannot be cancelled after Sample Collection, Payment, or Completion. Only Super Admin can cancel this order.", "Cancellation Locked");
    }

    if (!reason) {
        return showMsg("Please enter a clear cancellation reason (this will be emailed to the patient).", "Reason Required");
    }

    const btn = document.getElementById("btnConfirmAdminCancel");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Cancelling...';

    try {
        await db.collection("bookings").doc(docId).update({
            status: "Cancelled",
            cancel_reason: reason,
            cancelled_by: `${currentStaff.name} (${currentStaff.email})`,
            cancelled_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        let refundedAmt = 0;
        if (order.uid && Number(order.wallet_used ?? order.wallet_discount ?? 0) > 0 && !order.wallet_refunded) {
            try {
                const rfRes = await bhavyaCallWalletOps({ action: "refund_booking", orderId: docId });
                refundedAmt = Number(rfRes.refunded || 0);
            } catch (rfErr) {
                console.warn("Server refund warning:", rfErr.message);
                showAdminToast("Order cancelled, but wallet refund needs retry: " + rfErr.message, "error");
            }
        }
        if (order.uid) {
            const items = Array.isArray(order.cart_items) ? order.cart_items : [];
            const hasVipFree = items.some(it => /^VIP-FREE-00[12]$/i.test(String(it?.service_id || "").trim()));
            if (hasVipFree) {
                try {
                    await bhavyaCallWalletOps({ action: "sync_vip_booking_quota", orderId: docId, mode: "restore" });
                } catch (vqErr) {
                    console.warn("Admin VIP quota restore warning:", vqErr.message);
                    showAdminToast("Order cancelled, but VIP quota restore needs check: " + vqErr.message, "error");
                }
            }
        }

        const orderNum = order.order_id || docId;
        if (order.email && order.email.includes("@")) {
            await sendAutoEmail({
                type: "booking",
                to: order.email,
                subject: `Booking Cancelled (#${orderNum}) - Bhavya Diagnostics`,
                html: `<div style="font-family:Arial,sans-serif;max-width:580px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                        <div style="background:#dc2626;color:#ffffff;padding:16px 22px;">
                            <h2 style="margin:0;font-size:19px;">Booking Cancelled — Bhavya Diagnostics</h2>
                            <p style="margin:4px 0 0;font-size:13px;">Order ID: <b>#${escapeHtml(orderNum)}</b></p>
                        </div>
                        <div style="padding:20px 22px;color:#1e293b;font-size:13.5px;line-height:1.6;">
                            <p>Dear <b>${escapeHtml(order.patient_name || "Patient")}</b>,</p>
                            <p>Your diagnostic booking <b>#${escapeHtml(orderNum)}</b> has been cancelled by our team.</p>
                            <p style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:10px 12px;border-radius:8px;"><b>Reason:</b> ${escapeHtml(reason)}</p>
                            ${refundedAmt > 0 ? `<p style="color:#059669;font-weight:bold;">₹${refundedAmt} used from your wallet has been refunded back to your Bhavya Diagnostics wallet.</p>` : ""}
                            <p style="font-size:12px;color:#64748b;">Need to reschedule? Call/WhatsApp <b>+91 89501 12467</b> • Main Jhajjar Road, Bahadurgarh.</p>
                        </div>
                       </div>`
            });
        }

        queuePushNotification({
            uid: order.uid || "",
            mobile: order.mobile || "",
            title: `Booking Cancelled (#${orderNum})`,
            body: `Reason: ${reason}${refundedAmt > 0 ? `. ₹${refundedAmt} refunded to wallet.` : ""}`,
            url: "/patient_dashboard/patient_dashboard.html",
            type: "cancel"
        });

        closeAllModals();
        showAdminToast(`Booking #${orderNum} cancelled & patient notified.`, "error");
    } catch (err) {
        showMsg("Error cancelling booking: " + err.message, "Error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-ban"></i> Confirm Cancellation &amp; Email Patient';
    }
}

// =======================================================
// PRINTABLE BILL / PAYMENT RECEIPT (WITH WALLET & REFERRAL DISCOUNTS)
// =======================================================
function openAdminBillPreview(docId) {
    const b = allBookings.find(x => x.docId === docId);
    if (!b) return;

    const orderNum = b.order_id || b.docId;
    const paySt = v8mBill(b);
    const payColor = paySt.startsWith("PAID") ? "#059669" : "#dc2626";
    const ageLabel = formatAdminBookingAge(b);
    const ageGenderTxt = [b.patient_dob ? `DOB: ${formatShortDob(b.patient_dob)}` : "", ageLabel, b.patient_gender || ""].filter(Boolean).join(" / ") || "N/A";
    const modeTxt = b.booking_source === "camp"
        ? `Health Camp${b.camp_area ? " (" + b.camp_area + ")" : ""}`
        : (String(b.fulfillment || "home").toLowerCase().includes("home") ? "Home Sample Collection" : "Center Visit");

    let slotTxt = b.slot || "As scheduled";
    if (!b.slot && b.lab_slots && typeof b.lab_slots === "object") {
        const parts = Object.values(b.lab_slots).filter(s => s && s.date).map(s => `${s.date} ${s.time || ""}`);
        if (parts.length) slotTxt = parts.join(" | ");
    } else if (b.collection_date && !b.slot) {
        slotTxt = `${b.collection_date} ${b.collection_time || ""}`.trim();
    }

    const items = Array.isArray(b.cart_items) ? b.cart_items : [];
    const rowsHtml = items.map((item, idx) => {
        const name = item.service_name || item.test_name || "Diagnostic Test";
        const qty = Number(item.qty || 1);
        const lineAmt = Number(item.price || 0) * qty;
        const labName = item.selected_lab_name || b.lab_id || "Bhavya Diagnostics";
        return `
            <tr>
                <td style="padding:8px 6px; border-bottom:1px solid #e2e8f0; text-align:center;">${idx + 1}</td>
                <td style="padding:8px 6px; border-bottom:1px solid #e2e8f0;">
                    <strong>${escapeHtml(name)}</strong>
                    <div style="font-size:10.5px; color:#64748b;">Lab: ${escapeHtml(labName)}</div>
                </td>
                <td style="padding:8px 6px; border-bottom:1px solid #e2e8f0; text-align:center;">${qty}</td>
                <td style="padding:8px 6px; border-bottom:1px solid #e2e8f0; text-align:right; font-weight:700;">₹${lineAmt}</td>
            </tr>`;
    }).join("");

    const collCharge = Number(b.collection_charge ?? 0) || 0;
    const walletUsed = Number(b.wallet_used ?? b.wallet_discount ?? 0) || 0;
    const promoDisc = Number(b.promo_discount ?? 0) || 0;
    const promoCode = String(b.promo_code || "").trim();
    const refDisc = Number(b.referral_discount ?? b.ref_discount ?? 0) || 0;
    const refCode = String(b.referral_code || b.referral_code_used || "").trim();
    const manualDisc = Number(b.manual_discount ?? 0) || 0;
    const vipDisc = Number(b.vip_discount ?? 0) || 0;
    const finalTotal = Number(b.final_total ?? 0) || 0;

    const totalExtraDiscounts = walletUsed + promoDisc + refDisc + manualDisc;
    const itemsSum = items.reduce((s, it) => s + (Number(it.price || 0) * Number(it.qty || 1)), 0);
    let subtotal = Number(b.subtotal ?? 0) || 0;
    if (subtotal <= 0) {
        subtotal = itemsSum > 0 ? itemsSum : Math.max(0, finalTotal - collCharge + totalExtraDiscounts);
    } else if (itemsSum > 0 && subtotal === finalTotal && totalExtraDiscounts > 0 && itemsSum > finalTotal) {
        subtotal = itemsSum;
    }

    const billHtml = `
        <div class="receipt-sheet" style="font-family:'Inter',Arial,sans-serif; color:#0f172a;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; border-bottom:2px solid #0056b3; padding-bottom:12px; margin-bottom:12px;">
                <div style="display:flex; align-items:center; gap:10px;">
                    <img src="image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg" onerror="this.src='image/logo.jpeg'" alt="Bhavya Diagnostics" style="width:48px; height:48px; border-radius:8px; object-fit:cover; border:1px solid #cbd5e1;">
                    <div>
                        <div style="font-size:17px; font-weight:900; color:#0056b3; line-height:1.15;">BHAVYA DIAGNOSTICS</div>
                        <div style="font-size:10.5px; color:#475569; margin-top:2px;">Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh (HR) – 124507</div>
                        <div style="font-size:10.5px; color:#0f172a; font-weight:700;">Helpline: +91 89501 12467 &bull; bhavyadiagnostics.com</div>
                    </div>
                </div>
                <div style="text-align:right;">
                    <div style="font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase;">Receipt</div>
                    <div style="font-size:13.5px; font-weight:900; color:#0f172a;">#${escapeHtml(orderNum)}</div>
                    <span style="display:inline-block; margin-top:4px; padding:2px 8px; border-radius:6px; font-size:10px; font-weight:800; color:#fff; background:${payColor};">${paySt}</span>
                </div>
            </div>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:9px; padding:10px 12px; font-size:11.5px; line-height:1.55; margin-bottom:12px;">
                <div>
                    <div><strong>Patient Name:</strong> ${escapeHtml(b.patient_name || "Patient")}</div>
                    <div><strong>DOB / Age / Gender:</strong> ${escapeHtml(ageGenderTxt)}</div>
                    <div><strong>Mobile:</strong> ${escapeHtml(b.mobile || "N/A")}</div>
                    <div><strong>Sector / Address:</strong> ${escapeHtml([b.area, b.address, b.city, b.pincode].filter(Boolean).join(", ") || "Bahadurgarh")}</div>
                </div>
                <div>
                    <div><strong>Booking Date:</strong> ${escapeHtml(formatDateDisplay(b.created_at || b.date))}</div>
                    <div><strong>Appointment:</strong> ${escapeHtml(slotTxt)}</div>
                    <div><strong>Service Mode:</strong> ${escapeHtml(modeTxt)}</div>
                    <div><strong>Rate Plan:</strong> ${escapeHtml(String(b.pricing_tier || b.booking_source || "BASIC").toUpperCase())}${b.payment_method ? " • " + escapeHtml(b.payment_method) : ""}</div>
                </div>
            </div>

            <table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:12px;">
                <thead>
                    <tr style="background:#eff6ff; color:#0056b3;">
                        <th style="padding:7px 6px; text-align:center; width:34px;">#</th>
                        <th style="padding:7px 6px; text-align:left;">Test / Health Package</th>
                        <th style="padding:7px 6px; text-align:center; width:44px;">Qty</th>
                        <th style="padding:7px 6px; text-align:right; width:74px;">Amount</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>

            <div style="border-top:1.5px dashed #cbd5e1; padding-top:10px; font-size:12px; line-height:1.75;">
                ${Number(b.total_mrp || 0) > subtotal ? `<div style="display:flex; justify-content:space-between; color:#64748b;"><span>Total MRP:</span><span><del>₹${Number(b.total_mrp)}</del></span></div>` : ""}
                <div style="display:flex; justify-content:space-between;"><span>Package / Test Subtotal:</span><strong>₹${subtotal}</strong></div>
                <div style="display:flex; justify-content:space-between;"><span>Home Collection Charge:</span><strong>${collCharge > 0 ? "₹" + collCharge : (b.is_clubbed_visit ? "FREE (Clubbed Visit)" : "FREE")}</strong></div>
                ${vipDisc > 0 ? `<div style="display:flex; justify-content:space-between; color:#b45309;"><span>VIP Member Savings (Included in Rates):</span><strong>₹${vipDisc} Saved</strong></div>` : ""}
                ${walletUsed > 0 ? `<div style="display:flex; justify-content:space-between; color:#059669; font-weight:700;"><span>Wallet Balance Discount:</span><strong>-₹${walletUsed}</strong></div>` : ""}
                ${refDisc > 0 ? `<div style="display:flex; justify-content:space-between; color:#6d28d9; font-weight:700;"><span>Referral Code Discount${refCode ? " (" + escapeHtml(refCode) + ")" : ""}:</span><strong>-₹${refDisc}</strong></div>` : (refCode ? `<div style="display:flex; justify-content:space-between; color:#6d28d9; font-weight:700;"><span>Referral Code Applied:</span><strong>${escapeHtml(refCode)}</strong></div>` : "")}
                ${promoDisc > 0 ? `<div style="display:flex; justify-content:space-between; color:#059669; font-weight:700;"><span>Promo Code Discount${promoCode ? " (" + escapeHtml(promoCode) + ")" : ""}:</span><strong>-₹${promoDisc}</strong></div>` : ""}
                ${manualDisc > 0 ? `<div style="display:flex; justify-content:space-between; color:#059669; font-weight:700;"><span>Manual / Camp Discount:</span><strong>-₹${manualDisc}</strong></div>` : ""}
                ${totalExtraDiscounts > 0 ? `<div style="display:flex; justify-content:space-between; color:#059669; font-weight:800; background:#ecfdf5; padding:4px 8px; border-radius:6px; margin:4px 0;"><span>Total Extra Discounts Applied:</span><span>-₹${totalExtraDiscounts}</span></div>` : ""}
                <div style="display:flex; justify-content:space-between; font-size:15px; font-weight:900; color:#0056b3; border-top:1px solid #cbd5e1; margin-top:6px; padding-top:8px;">
                    <span>Total bill</span>
                    <span>₹${finalTotal}</span>
                </div>
                ${v8mBalance(paySt, finalTotal)}
            </div>

            <div style="margin-top:14px; padding-top:10px; border-top:1px solid #e2e8f0; font-size:10px; color:#64748b; text-align:center; line-height:1.5;">
                This is a computer-generated diagnostic bill &amp; receipt from Bhavya Diagnostics, Bahadurgarh.<br>
                Reports are strictly for clinical correlation by a qualified physician. Thank you for choosing Bhavya Diagnostics!
            </div>
        </div>`;

    adminPrintableBillHtml = billHtml;
    adminPrintableOrderId = orderNum;
    document.getElementById("adminBillPreviewBody").innerHTML = billHtml;
    document.getElementById("adminBillPreviewModal").classList.add("active");
}

function printAdminCurrentBill() {
    if (!adminPrintableBillHtml) return;
    const win = window.open("", "_blank", "width=820,height=900");
    if (!win) return showMsg("Please allow popups in your browser to print or save receipt PDF.", "Popup Blocked");
    const absoluteLogo = new URL("image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg", window.location.href).href;
    const printableHtml = adminPrintableBillHtml.replace(/src="image\/BHAVYA%20DIAGNOSTICS%20LOGO\.jpg"/g, `src="${absoluteLogo}"`);

    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Bhavya Diagnostics Receipt #${escapeHtml(adminPrintableOrderId)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    body { margin: 0; padding: 24px; background: #ffffff; font-family: 'Inter', Arial, sans-serif; }
    .receipt-sheet { max-width: 720px; margin: 0 auto; border: 1.5px solid #cbd5e1; border-radius: 12px; padding: 22px; }
    @media print { body { padding: 0; } .receipt-sheet { border: none; padding: 8px; } }
  </style>
</head>
<body>
  ${printableHtml}
  <script>window.onload = function() { setTimeout(function(){ window.print(); }, 300); };<\/script>
</body>
</html>`);
    win.document.close();
}

// =======================================================
// REPORT UPLOAD (STRICTLY REQUIRES SAMPLE COLLECTED FIRST)
// =======================================================
function renderModalExistingReports() {
    const wrap = document.getElementById("repExistingReportsWrap");
    const listEl = document.getElementById("repExistingReportsList");
    if (!wrap || !listEl) return;

    if (currentModalReportUrls.length === 0) {
        wrap.style.display = "none";
        listEl.innerHTML = "";
        return;
    }

    wrap.style.display = "block";
    listEl.innerHTML = currentModalReportUrls.map((u, idx) => `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 8px; background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; margin-bottom:5px; font-size:12px;">
            <a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary); font-weight:700; text-decoration:none; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                <i class="fas fa-file-pdf" style="color:var(--danger);"></i> Report ${idx + 1} (View)
            </a>
            <button type="button" onclick="removeModalReportUrl(${idx})" style="border:none; background:#fee2e2; color:#dc2626; border-radius:6px; padding:3px 8px; font-size:11px; font-weight:800; cursor:pointer;">✖ Remove</button>
        </div>
    `).join("");
}

function removeModalReportUrl(index) {
    currentModalReportUrls.splice(index, 1);
    renderModalExistingReports();
}

function openReportUploadModal(docId) {
    if (!canManageBookingReports()) {
        return showMsg("Only Super Admin, Booking Admin, or Report Team can upload reports.", "Access Denied");
    }
    const order = allBookings.find(b => b.docId === docId);
    if (!order) return;

    const st = String(order.status || "pending").toLowerCase();
    if (!st.includes("sample") && !st.includes("complete")) {
        return showMsg("Strict Workflow: Please Confirm the booking and mark 'Sample Collected' first before uploading the report.", "Sample Collection Required First");
    }

    currentModalReportUrls = getOrderReportUrls(order);

    document.getElementById("repModalOrderDocId").value = docId;
    document.getElementById("repModalOrderId").innerText = "#" + (order.order_id || docId);
    document.getElementById("repModalPatientName").innerText = order.patient_name || "Patient";
    document.getElementById("repPdfFileInput").value = "";
    document.getElementById("repExternalUrlInput").value = "";
    document.getElementById("repHandNoteInput").value = Array.isArray(order.hand_reports) ? order.hand_reports.join(", ") : (order.hand_reports || "");
    document.getElementById("repLabCostInput").value = getBookingEffectiveB2bCost(order) || "";
    renderModalExistingReports();
    document.getElementById("reportUploadModal").classList.add("active");
}

async function submitOrderReport() {
    if (!canManageBookingReports()) return;
    const docId = document.getElementById("repModalOrderDocId").value;
    const order = allBookings.find(b => b.docId === docId);
    if (!order) return;

    const st = String(order.status || "pending").toLowerCase();
    if (!st.includes("sample") && !st.includes("complete")) {
        closeAllModals();
        return showMsg("Strict Workflow: Sample must be marked Collected before uploading a report.", "Workflow Blocked");
    }

    const fileInput = document.getElementById("repPdfFileInput");
    const extraLink = document.getElementById("repExternalUrlInput").value.trim();
    const handNote = document.getElementById("repHandNoteInput").value.trim();
    const defaultB2b = getBookingEffectiveB2bCost(order);
    const labCost = (currentStaff.role === "super_admin")
        ? Number(document.getElementById("repLabCostInput").value || defaultB2b || 0)
        : defaultB2b;

    const hasNewFiles = fileInput && fileInput.files && fileInput.files.length > 0;
    if (!hasNewFiles && !extraLink && currentModalReportUrls.length === 0 && !handNote) {
        return showMsg("Please upload at least one Report PDF, paste a report link, or enter a physical report note.", "Missing Report");
    }

    const btn = document.getElementById("btnSubmitReport");
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Uploading & Sending...';
    btn.disabled = true;

    try {
        const finalUrls = [...currentModalReportUrls];

        if (hasNewFiles) {
            if (!storage) throw new Error("Storage service unavailable.");
            for (let i = 0; i < fileInput.files.length; i++) {
                const file = fileInput.files[i];
                const safeName = `${order.order_id || docId}_${Date.now()}_${i + 1}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
                const storageRef = storage.ref().child(`reports/${safeName}`);
                const uploadSnap = await storageRef.put(file);
                const dlUrl = await uploadSnap.ref.getDownloadURL();
                if (dlUrl && !finalUrls.includes(dlUrl)) finalUrls.push(dlUrl);
            }
        }

        if (extraLink && !finalUrls.includes(extraLink)) {
            finalUrls.push(extraLink);
        }

        const hadDigitalReport = !!(String(order.report_url || "").trim() || (Array.isArray(order.report_pdf) && order.report_pdf.some(u => String(u || "").trim())));
        const shouldNotifyReportReady = !hadDigitalReport && finalUrls.length > 0;
        const uploaderRoleLbl = getAdminRoleDisplayLabel(currentStaff.role);
        const updateData = {
            status: "Completed",
            lab_cost: labCost,
            report_url: finalUrls[0] || "",
            report_pdf: finalUrls,
            report_uploaded_by: `${currentStaff.name || currentStaff.email} [${uploaderRoleLbl}] (${currentStaff.email})`,
            report_uploaded_by_name: currentStaff.name || currentStaff.email || "",
            report_uploaded_by_role: currentStaff.role || "",
            report_uploaded_at: firebase.firestore.FieldValue.serverTimestamp(),
            completed_at: order.completed_at || firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };

        if (handNote) updateData.hand_reports = [handNote];
        if (shouldNotifyReportReady) updateData.wa_report_at = firebase.firestore.FieldValue.serverTimestamp();

        let refCreditedNow = false;
        const refBonusAmt = Number(order.referral_bonus_amount || sheetRules.referral_bonus || 50);

        try {
            await db.collection("bookings").doc(docId).update(updateData);
        } catch (upErr) {
            if (String(upErr?.code || "").includes("permission-denied")) {
                const legacyUpd = { ...updateData };
                delete legacyUpd.report_uploaded_by_name;
                delete legacyUpd.report_uploaded_by_role;
                delete legacyUpd.report_uploaded_at;
                await db.collection("bookings").doc(docId).update(legacyUpd);
            } else {
                throw upErr;
            }
        }
        // Legacy booking referral credit permanently removed

        const patientEmail = order.email || "";
        const itemsList = (Array.isArray(order.cart_items) ? order.cart_items : []).map(i => i.service_name).join(", ") || "Diagnostic Tests";
        const orderNum = order.order_id || docId;

        if (patientEmail && patientEmail.includes("@")) {
            const pdfButtonsHtml = finalUrls.map((u, idx) => `
                <p style="margin:10px 0;">
                    <a href="${escapeHtml(u)}" style="background:#10b981;color:white;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold;display:inline-block;">
                        📄 Download Report ${finalUrls.length > 1 ? idx + 1 : ""} PDF
                    </a>
                </p>`).join("");

            await sendAutoEmail({
                type: "report",
                replyTo: "report@bhavyadiagnostics.com",
                to: patientEmail,
                subject: `Your Diagnostic Report${finalUrls.length > 1 ? "s are" : " is"} Ready (#${orderNum}) - Bhavya Diagnostics`,
                html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                        <div style="background:#0056b3;color:white;padding:18px 24px;">
                            <h2 style="margin:0;font-size:20px;">Bhavya Diagnostics — Digital Lab Report</h2>
                            <p style="margin:4px 0 0;font-size:13px;">Order ID: <b>#${escapeHtml(orderNum)}</b></p>
                        </div>
                        <div style="padding:22px 24px;color:#1e293b;">
                            <p>Dear <b>${escapeHtml(order.patient_name || "Patient")}</b>,</p>
                            <p>Your diagnostic report${finalUrls.length > 1 ? "s" : ""} for <b>${escapeHtml(itemsList)}</b> ${finalUrls.length > 1 ? "are" : "is"} now ready.</p>
                            ${pdfButtonsHtml}
                            ${handNote ? `<p style="background:#fffbeb;padding:10px;border-radius:8px;color:#92400e;font-size:13px;"><b>Physical Report Note:</b> ${escapeHtml(handNote)}</p>` : ""}
                            <p style="font-size:12px;color:#64748b;">Bhavya Diagnostics • Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh • Helpline: 89501 12467</p>
                        </div>
                       </div>`
            });
        }

        queuePushNotification({
            uid: order.uid || "",
            mobile: order.mobile || "",
            title: `📄 Your Lab Report is Ready! (#${orderNum})`,
            body: `Hi ${order.patient_name || "Patient"}, your report for ${itemsList.slice(0, 60)} is ready to download.`,
            url: "/patient_dashboard/patient_dashboard.html",
            type: "report"
        });

        closeAllModals();
        showAdminToast(`✅ ${finalUrls.length} report PDF(s) saved!`, "success");
        void bhvTriggerQrCommission(docId);
        if (shouldNotifyReportReady && /^(?:ORD|WLK|CMP)-[A-Z0-9-]{1,35}$/.test(String(order.order_id || docId)) && (order.uid || (order.whatsapp_updates_requested === true && ["walkin_desk", "camp_desk"].includes(String(order.whatsapp_consent_source || ""))))) void waV7BAutoUpdate(order.order_id || docId, "report_ready");
    } catch (err) {
        showMsg("Report Upload Error: " + err.message, "Upload Failed");
    } finally {
        btn.innerHTML = '<i class="fas fa-paper-plane"></i> Save Reports &amp; Notify Patient';
        btn.disabled = false;
    }
}

// =======================================================
// SAMPLE COLLECTED (STRICTLY REQUIRES BOOKING CONFIRMED FIRST)
// =======================================================
// V8M.1 Preserve existing payments during sample collection
// V8M.2C | A bill total and an amount still due are distinct.
function v8mBill(row) {
    const status = String(row.payment_status || "").trim().toUpperCase();
    const total = row.final_total ?? row.final_payable;
    const gateway = !!(row.payment_gateway || row.cf_payment_id || row.cf_order_id ||
        row.cashfree_method || row.payment_id || /cashfree|online/i.test(row.payment_mode || ""));
    const paid = ["PAID","COMPLETE","COMPLETED","VERIFIED"].includes(status);
    const method = String(row.cashfree_method || row.payment_method || "").trim();
    const label = ["UPI","Cash","Card","Net Banking","Wallet"].includes(method) ? method : "";
    if (row.refund_status) {
        const rs = String(row.refund_status).trim().toUpperCase();
        return rs === "SUCCESS" ? "REFUNDED" : ("REFUND " + rs);
    }
    if (!Number.isFinite(total) || total < 0 || row.payment_lock ||
        (gateway && (!paid || !row.cf_payment_id || !row.cf_order_id ||
        row.payment_gateway !== "Cashfree" || row.cashfree_paid_inr !== total))) return "REVIEW";
    if (paid) return "PAID" + (label ? " · " + label : "");
    if (/cancel/i.test(row.status || "")) return "CANCELLED";
    return status === "DUE" || status === "UNPAID" ? "DUE" : "REVIEW";
}
function v8mBalance(bill, total) {
    const paid = bill.startsWith("PAID");
    const due = bill === "DUE";
    const color = paid ? "#04634d" : "#8a4808";
    const amount = Number(total).toLocaleString("en-IN",{maximumFractionDigits:2});
    const refunded = bill.startsWith("REFUND");
    const detail = paid ? "Paid ₹" + amount + bill.slice(4) : due ? "Payment due" :
        refunded ? (bill === "REFUNDED" ? "Refunded ₹" + amount : "Refund " + bill.slice(7) + " · ₹" + amount) :
        bill === "CANCELLED" ? "Booking cancelled" : "Check payment with centre";
    const right = paid ? "Balance ₹0" : due ? "Balance ₹" + amount : refunded ? bill : "Do not pay";
    return `<div style="display:flex;gap:6px 12px;flex-wrap:wrap;justify-content:space-between;align-items:center;padding:8px 10px;margin-top:7px;border-radius:8px;font-size:12px;line-height:1.5;font-weight:700;background:${paid ? '#e7f7f1' : '#fff5e2'};color:${color}"><span>${detail}</span><strong>${right}</strong></div>`;
}

function v8mSampleState(row) {
    const bill = v8mBill(row);
    return bill.startsWith("PAID") ? "LOCKED" : bill === "DUE" && String(row.payment_status).trim().toUpperCase() === "DUE" ? "DUE" : "REVIEW";
}
function v8mSampleMethod(row) {
    return v8mBill(row).slice(7) || "Prepaid";
}
function v8mCanCollect(row) {
    return v8mSampleState(row) === "DUE" && row.final_total > 0 &&
        ["confirmed","sample collected","completed"].includes(String(row.status || "").trim().toLowerCase());
}
function openSampleCollectModal(docId) {
    if (!canManageSampleCollection()) return showMsg("You do not have permission for sample collection.", "Access Denied");
    const b = allBookings.find(x => x.docId === docId);
    if (!b) return;

    const st = String(b.status || "pending").toLowerCase();
    if (!st.includes("confirm")) {
        return showMsg("Strict Workflow: Please Confirm the booking first before marking Sample Collected.", "Confirm Booking First");
    }

    document.getElementById("scModalDocId").value = docId;
    document.getElementById("scModalOrderId").innerText = "#" + (b.order_id || docId);
    document.getElementById("scModalPatientName").innerText = b.patient_name || "Patient";
    const amount = document.getElementById("scModalAmount");
    amount.innerText = Number(b.final_total || 0).toLocaleString("en-IN");
    const caption = amount.parentElement?.previousSibling;
    if (caption?.nodeType === 3) caption.textContent = "Total bill · ";
    const box = amount.closest("p");
    document.getElementById("scBalanceV8M")?.remove();
    if (box) {
        const panel = document.createElement("div");
        panel.id = "scBalanceV8M";
        panel.innerHTML = v8mBalance(v8mBill(b), b.final_total) + v8m12ModalOnlinePayHtml(b);
        box.after(panel);
    }
    const select = document.getElementById("scPaymentSelect");
    select.querySelector('option[value="V8M_PAID"]')?.remove();
    const state = v8mSampleState(b);
    if (state === "REVIEW") return showMsg("Verify payment before collection.", "Payment review");
    select.disabled = state === "LOCKED";
    if (select.disabled) {
        const option = document.createElement("option");
        option.value = "V8M_PAID";
        option.textContent = "PAID · " + v8mSampleMethod(b) + " · ₹0 to collect";
        select.appendChild(option);
        select.value = option.value;
    } else {
        select.value = "DUE";
    }

    const staffLbl = document.getElementById("scLoggedStaffLabel");
    if (staffLbl) {
        staffLbl.innerText = `${currentStaff.name || "Staff"} (${currentStaff.email || "-"})`;
    }

    const colInp = document.getElementById("scCollectorNameInput");
    if (colInp) {
        const prefill = (currentStaff.role === "phlebo_staff") ? getSafeCollectorDisplayName(currentStaff.name) : "";
        colInp.value = prefill;
    }

    document.getElementById("scNoteInput").value = "";
    document.getElementById("sampleCollectModal").classList.add("active");
}

async function submitSampleCollected() {
    if (!canManageSampleCollection()) return;
    const docId = document.getElementById("scModalDocId").value;
    const payVal = document.getElementById("scPaymentSelect").value;
    const rawCollector = document.getElementById("scCollectorNameInput")?.value || "";
    const safeCollectorName = getSafeCollectorDisplayName(rawCollector);
    const note = document.getElementById("scNoteInput").value.trim();
    const order = allBookings.find(b => b.docId === docId);
    if (!order) return;

    const st = String(order.status || "pending").toLowerCase();
    if (!st.includes("confirm")) {
        closeAllModals();
        return showMsg("Strict Workflow: Please Confirm the booking first before marking Sample Collected.", "Workflow Blocked");
    }

    const btn = document.getElementById("btnConfirmSample");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';

    try {
        const ref = db.collection("bookings").doc(docId);
        const {payStatus, payMethod} = await db.runTransaction(async tx => {
            const snap = await tx.get(ref);
            const live = snap.exists && snap.data();
            const prepaid = payVal === "V8M_PAID";
            if (!live || String(live.status).trim().toLowerCase() !== "confirmed" ||
                live.order_id !== order.order_id || live.uid !== order.uid || live.mobile !== order.mobile || live.final_total !== order.final_total ||
                v8mSampleState(live) !== (prepaid ? "LOCKED" : "DUE") ||
                (!prepaid && !["DUE", "PAID_CASH", "PAID_UPI"].includes(payVal))) {
                throw new Error("Booking or payment changed. Refresh and verify before continuing.");
            }
            const payStatus = payVal === "DUE" ? "DUE" : "PAID";
            const payMethod = prepaid ? v8mSampleMethod(live) :
                payVal === "PAID_CASH" ? "Cash" : payVal === "PAID_UPI" ? "UPI" : "Pending";
            tx.update(ref, {
                status: "Sample Collected",
                ...(prepaid ? {} : (payStatus === "PAID" ? {payment_status: payStatus, payment_method: payMethod, wa_payment_at: firebase.firestore.FieldValue.serverTimestamp(), wa_payment_amount: live.final_total, wa_payment_mode: payMethod} : {payment_status: payStatus, payment_method: payMethod})),
                sample_collected_by: safeCollectorName,
                sample_marked_by: currentStaff.email,
                sample_marked_by_name: String(currentStaff.name || currentStaff.email || "").trim(),
                sample_note: note,
                sample_collected_at: firebase.firestore.FieldValue.serverTimestamp(),
                updated_at: firebase.firestore.FieldValue.serverTimestamp()
            });
            return {payStatus, payMethod};
        });

        const orderNum = order.order_id || docId;
        const collectedByHtml = safeCollectorName ? ` by <b>${escapeHtml(safeCollectorName)}</b>` : "";
        const collectedByText = safeCollectorName ? ` by ${safeCollectorName}` : "";

        if (order.email && order.email.includes("@")) {
            await sendAutoEmail({
                type: "booking",
                to: order.email,
                subject: `Sample Collected (#${orderNum}) - Bhavya Diagnostics`,
                html: `<p>Dear <b>${escapeHtml(order.patient_name || "Patient")}</b>,</p>
                       <p>Your diagnostic sample for Order <b>#${escapeHtml(orderNum)}</b> has been safely collected${collectedByHtml} and sent for lab processing.</p>
                       <p><b>Payment Status:</b> ${escapeHtml(payStatus)} (${escapeHtml(payMethod)})</p>
                       <p style="font-size:12px;color:#64748b;">You will receive your digital report on WhatsApp, Email &amp; Patient Dashboard shortly.</p>`
            });
        }

        queuePushNotification({
            uid: order.uid || "",
            mobile: order.mobile || "",
            title: `Sample Collected (#${orderNum})`,
            body: `Your sample has been safely collected${collectedByText}. Your report will arrive soon.`,
            url: "/patient_dashboard/patient_dashboard.html",
            type: "booking"
        });

        closeAllModals();
        showAdminToast("✅ Sample marked as collected! Report upload is now unlocked.", "success");
        if (/^(?:ORD|WLK|CMP)-[A-Z0-9-]{1,35}$/.test(String(order.order_id || docId)) && (order.uid || (order.whatsapp_updates_requested === true && ["walkin_desk", "camp_desk"].includes(String(order.whatsapp_consent_source || ""))))) {
            void waV7BAutoUpdate(order.order_id || docId, "sample_collected");
            if (payVal !== "V8M_PAID" && payStatus === "PAID") void waV7BAutoUpdate(order.order_id || docId, "payment_confirmed");
        }
    } catch (err) {
        showMsg("Error updating sample status: " + err.message, "Error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-check-circle"></i> Mark Sample Collected';
    }
}

async function updateOrderStatus(docId, newStatus) {
    if (!canManageSampleCollection()) return;
    const order = allBookings.find(b => b.docId === docId);

    const payload = {
        status: newStatus,
        updated_by: currentStaff.name,
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    };
    if (newStatus === "Confirmed") {
        payload.confirmed_by = currentStaff.name;
        payload.confirmed_at = firebase.firestore.FieldValue.serverTimestamp();
    }

    await db.collection("bookings").doc(docId).update(payload);

    if (order) {
        queuePushNotification({
            uid: order.uid || "",
            mobile: order.mobile || "",
            title: `Booking ${newStatus} (#${order.order_id || docId})`,
            body: `Hi ${order.patient_name || "Patient"}, your Bhavya Diagnostics booking is now ${newStatus}.`,
            url: "/patient_dashboard/patient_dashboard.html",
            type: "booking"
        });
    }
    showAdminToast(`Order marked ${newStatus}`, "success");
    if (newStatus === "Confirmed" && order && order.status === "Pending") void waV7AAutoConfirm(docId);
}

async function markOrderPaid(docId) {
    if (!canManageSampleCollection()) return;
    const b = allBookings.find(x => x.docId === docId);
    if (!b || !v8mCanCollect(b)) return showMsg("Refresh and check payment. Do not collect again.", "Payment review");
    const answer = window.prompt(`Order #${b.order_id || docId} · ₹${b.final_total}\nOnly for money already received at the centre or visit.\nEnter CASH or UPI. For Cashfree or an uncertain payment, cancel.`);
    if (answer == null) return;
    const method = {CASH:"Cash",UPI:"UPI"}[answer.trim().toUpperCase()];
    if (!method) return showMsg("Enter CASH or UPI. No change made.", "Payment method");
    try {
        const ref = db.collection("bookings").doc(docId);
        await db.runTransaction(async tx => {
            const snap = await tx.get(ref);
            const live = snap.exists && snap.data();
            if (!live || !v8mCanCollect(live) || live.status !== b.status || live.order_id !== b.order_id ||
                live.final_total !== b.final_total || live.uid !== b.uid || live.mobile !== b.mobile) throw Error();
            tx.update(ref,{payment_status:"PAID",payment_method:method,paid_marked_by:currentStaff.name || currentStaff.email,
                wa_payment_at:firebase.firestore.FieldValue.serverTimestamp(),wa_payment_amount:live.final_total,wa_payment_mode:method,
                updated_at:firebase.firestore.FieldValue.serverTimestamp()});
        });
        showAdminToast("Payment recorded · " + method, "success");
        void bhvTriggerQrCommission(docId);
        try {
            if (typeof queuePushNotification === "function") {
                queuePushNotification({
                    uid: b.uid || "",
                    mobile: b.mobile || "",
                    title: `Payment Confirmed · ₹${b.final_total} (#${b.order_id || docId})`,
                    body: `Your ${method} payment has been received. Thank you for choosing Bhavya Diagnostics.`,
                    url: "/patient_dashboard/patient_dashboard.html#bookings",
                    type: "payment"
                });
            }
        } catch (_pdPushErr) { console.warn("Payment push:", _pdPushErr); }
        if (/^(?:ORD|WLK|CMP)-[A-Z0-9-]{1,35}$/.test(String(b.order_id || docId)) && (b.uid || (b.whatsapp_updates_requested === true && ["walkin_desk", "camp_desk"].includes(String(b.whatsapp_consent_source || ""))))) void waV7BAutoUpdate(b.order_id || docId, "payment_confirmed");
    } catch {
        showMsg("Refresh the booking and check the payment before retrying.", "Payment not confirmed");
    }
}
// =======================================================
// BHAVYA DIAGNOSTICS - ADMIN & OPERATIONS PANEL ENGINE
// Part 2 of 3: Sections 7 to 9
// =======================================================

// =======================================================
// 7. NEW BOOKING ENGINE (REGISTERED PATIENT + WALK-IN + CAMP)
// =======================================================
function handleWalkinDobChange() {
    const dob = document.getElementById("wkDob")?.value || "";
    const ageHidden = document.getElementById("wkAge");
    const badge = document.getElementById("wkAgeBadge");
    const det = getAdminDetailedAgeFromDob(dob);

    if (det) {
        if (ageHidden) ageHidden.value = String(det.years);
        if (badge) { badge.innerText = det.label; badge.style.display = "inline-block"; }
    } else {
        if (ageHidden) ageHidden.value = "";
        if (badge) badge.style.display = "none";
    }
}

function getLinkedPatientMembersList(pat) {
    if (!pat) return [];
    const primaryName = pat.name || pat.patient_name || "Patient";
    const planStr = String(pat.current_plan_status || pat.plan || "basic").toLowerCase();
    const isAccountVip = (planStr === "vip" || planStr === "pending");
    const vipNames = isAccountVip && Array.isArray(pat.vipMembers) ? pat.vipMembers : [];
    const saved = Array.isArray(pat.saved_members) ? [...pat.saved_members] : [];

    if (saved.length === 0) {
        return [{
            id: "self_mem_1",
            name: primaryName,
            dob: pat.dob || "",
            age: pat.age || "",
            age_display: formatAdminBookingAge(pat),
            gender: pat.gender || "",
            is_vip_member: isAccountVip,
            vip_locked: isAccountVip
        }];
    }

    return saved.map(m => {
        const low = String(m.name || "").trim().toLowerCase();
        const isVipMem = isAccountVip && (m.is_vip_member || m.vip_locked || vipNames.some(v => String(v || "").trim().toLowerCase() === low));
        return { ...m, is_vip_member: isVipMem, vip_locked: isVipMem };
    });
}

function getLinkedPatientAddressesList(pat) {
    if (!pat) return [];
    const list = Array.isArray(pat.saved_addresses) ? [...pat.saved_addresses] : [];
    if (list.length === 0 && (pat.address || pat.area)) {
        list.push({
            id: "addr_default_1",
            label: "Home",
            area: pat.area || "",
            city: pat.city || pat.city_village || "Bahadurgarh",
            pincode: String(pat.pincode || "124507").replace(/\D/g, ""),
            address_line: pat.address || pat.area || "",
            full_address: [pat.address, pat.area].filter(Boolean).join(", ")
        });
    }
    return list;
}

function isWalkinLinkedMemberVip() {
    if (!walkinLinkedPatient) return false;
    const planStr = String(walkinLinkedPatient.current_plan_status || walkinLinkedPatient.plan || "basic").toLowerCase();
    if (planStr !== "vip" && planStr !== "pending") return false;
    const ent = getVipEntitlements(walkinLinkedPatient);
    if (!ent.discount_enabled) return false;
    if (walkinLinkedMemberObj) return !!walkinLinkedMemberObj.is_vip_member;
    return true;
}

function getWalkinEffectiveItemPrice(svc) {
    if (!svc) return 0;
    const source = document.getElementById("wkSource")?.value || "walkin";
    const basicP = Number(svc.basic_price || svc.service_price || 0);
    const vipP = Number(svc.vip_price || basicP);
    const campP = Number(svc.camp_price || 0);

    if (source === "camp" && campP > 0) return campP;
    if (source !== "camp" && isWalkinLinkedMemberVip()) return vipP;
    return basicP;
}

function openWalkinModal(defaultSource = "walkin", preselectUid = "") {
    if (!canManageSampleCollection()) return;

    walkinSelectedItems = [];
    walkinLinkedPatient = null;
    walkinLinkedMemberObj = null;
    walkinLinkedAddressObj = null;
    walkinAppliedPromo = null;
    walkinAppliedRef = { code: "", referrerUid: "", referrerUserId: "", discount: 0 };
    walkinLastBillSummary = null;

    const todayIso = getTodayIsoLocal();
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };

    setVal("wkPatientSearchInput", "");
    setVal("wkLinkedPatientUid", "");
    setVal("wkLinkedPatientUserId", "");
    setVal("wkLinkedPatientPlan", "basic");
    const patRes = document.getElementById("wkPatientSearchResults");
    if (patRes) patRes.style.display = "none";
    const patBanner = document.getElementById("wkLinkedPatientBanner");
    if (patBanner) patBanner.style.display = "none";
    const hcCb = document.getElementById("wkHardCopyCb");
    if (hcCb) hcCb.checked = false;
    const hcMode = document.getElementById("wkHardCopyMode");
    if (hcMode) { hcMode.value = "home"; hcMode.style.display = "none"; }
    const fastBox = document.getElementById("wkFastingAlertBox");
    if (fastBox) { fastBox.style.display = "none"; fastBox.innerHTML = ""; }
    const labSumBox = document.getElementById("wkLabSummaryBox");
    if (labSumBox) { labSumBox.style.display = "none"; labSumBox.innerHTML = ""; }
    setTimeout(() => { if (typeof syncWalkinModePillsUI === "function") syncWalkinModePillsUI(); }, 0);
    const memWrap = document.getElementById("wkLinkedMemberWrap");
    if (memWrap) memWrap.style.display = "none";
    const addrWrap = document.getElementById("wkLinkedAddressWrap");
    if (addrWrap) addrWrap.style.display = "none";
    const walBox = document.getElementById("wkWalletBox");
    if (walBox) walBox.style.display = "none";

    setVal("wkName", "");
    setVal("wkMobile", "");
    setVal("wkDob", "");
    const dobEl = document.getElementById("wkDob");
    if (dobEl) dobEl.max = todayIso;
    if (typeof onWalkinDobFieldUpdated === "function") onWalkinDobFieldUpdated();
    setVal("wkAge", "");
    setVal("wkAgeYears", "");
    setVal("wkAgeMonths", "");
    setVal("wkAgeDays", "");
    const ageBadge = document.getElementById("wkAgeBadge");
    if (ageBadge) ageBadge.style.display = "none";
    setVal("wkGender", "");
    setVal("wkArea", defaultSource === "camp" ? ((currentCampSettings && currentCampSettings.area_name) || "") : "");
    setVal("wkAddressLine", "");
    setVal("wkPincode", "124507");
    setVal("wkEmail", "");
    const normOpenSrc = defaultSource === "camp" ? "camp" : (defaultSource === "online" ? "online" : "walkin");
    setVal("wkSource", normOpenSrc);
    setVal("wkFulfillmentMode", normOpenSrc === "camp" ? "center" : ((normOpenSrc === "online" || preselectUid) ? "home" : "center"));
    try { if (typeof applyWalkinModalSourceLock === "function") applyWalkinModalSourceLock(normOpenSrc); } catch (e) { console.warn("applyWalkinModalSourceLock:", e); }
    setVal("wkDateInput", todayIso);
    setVal("wkTestSearch", "");
    setVal("wkDiscount", "0");
    setVal("wkPayStatus", "DUE");
    setVal("wkSampleStatus", "NOT_COLLECTED");
    setVal("wkCollectorName", "");
    try { if (typeof syncWalkinSampleStatusUI === "function") syncWalkinSampleStatusUI(); } catch (e) { console.warn("syncWalkinSampleStatusUI:", e); }
    setVal("wkPromoCodeInput", "");
    const useWal = document.getElementById("wkUseWalletCb");
    if (useWal) useWal.checked = false;
    const waCb = document.getElementById("wkWaConsentCb");
    if (waCb) waCb.checked = false;
    try { if (typeof syncWalkinPayBtnLabel === "function") syncWalkinPayBtnLabel(); } catch (e) { console.warn("syncWalkinPayBtnLabel:", e); }
    try { if (typeof clearWalkinPromoOrRef === "function") clearWalkinPromoOrRef(true); } catch (e) { console.warn("clearWalkinPromoOrRef:", e); }

    const sr = document.getElementById("wkSearchResults");
    if (sr) sr.style.display = "none";

    try {
        if (preselectUid) {
            selectRegisteredPatientForBooking(preselectUid);
        } else {
            renderWalkinSelected();
        }
    } catch (e) { console.warn("renderWalkinSelected:", e); }

    const wkModalEl = document.getElementById("walkinModal");
    if (wkModalEl) wkModalEl.classList.add("active");
}

function searchRegisteredPatientsForBooking() {
    const q = (document.getElementById("wkPatientSearchInput")?.value || "").toLowerCase().trim();
    const box = document.getElementById("wkPatientSearchResults");
    if (!box) return;
    if (q.length < 2) {
        box.style.display = "none";
        return;
    }

    const matches = allPatients.filter(p => {
        const hay = `${p.name || p.patient_name || ""} ${p.mobile || p.mobile_number || ""} ${p.user_id || ""}`.toLowerCase();
        return hay.includes(q);
    }).slice(0, 8);

    if (matches.length === 0) {
        box.innerHTML = `<div style="padding:9px; text-align:center; color:#64748b; font-size:12px;">No registered patient found. Fill details manually below.</div>`;
        box.style.display = "block";
        return;
    }

    box.innerHTML = matches.map(p => {
        const name = p.name || p.patient_name || "Patient";
        const mob = p.mobile || p.mobile_number || "-";
        const plan = String(p.current_plan_status || p.plan || "basic").toUpperCase();
        const wal = Number(p.current_wallet_balance ?? p.wallet_balance ?? 0);
        return `
            <div class="walkin-res-row">
                <div>
                    <strong>${escapeHtml(name)}</strong> <span class="badge ${plan === "VIP" ? "b-completed" : "b-confirmed"}" style="font-size:9px;">${escapeHtml(plan)}</span>
                    <div style="font-size:11px; color:#64748b;">📞 ${escapeHtml(mob)} • Wallet: ₹${wal}</div>
                </div>
                <button type="button" class="btn-act btn-green" onclick="selectRegisteredPatientForBooking('${escapeHtml(p.uid)}')">Select</button>
            </div>`;
    }).join("");
    box.style.display = "block";
}

function onWalkinMobileAutoMatch() {
    const mob = (document.getElementById("wkMobile")?.value || "").replace(/\D/g, "");
    if (mob.length === 10 && !walkinLinkedPatient) {
        const found = allPatients.find(p => String(p.mobile || p.mobile_number || "").replace(/\D/g, "").slice(-10) === mob);
        if (found) {
            selectRegisteredPatientForBooking(found.uid);
            showAdminToast(`Auto-linked registered patient: ${found.name || found.patient_name}`, "success");
        }
    }
}

function selectRegisteredPatientForBooking(uid) {
    const pat = allPatients.find(p => p.uid === uid);
    if (!pat) return;

    walkinLinkedPatient = pat;
    const patRes = document.getElementById("wkPatientSearchResults");
    if (patRes) patRes.style.display = "none";

    const name = pat.name || pat.patient_name || "Patient";
    const mob = String(pat.mobile || pat.mobile_number || "").replace(/^\+91/, "").replace(/\D/g, "").slice(-10);
    const plan = String(pat.current_plan_status || pat.plan || "basic").toLowerCase();
    const wal = Number(pat.current_wallet_balance ?? pat.wallet_balance ?? 0);

    document.getElementById("wkLinkedPatientUid").value = pat.uid;
    document.getElementById("wkLinkedPatientUserId").value = pat.user_id || generateCustomUserId(name, mob);
    document.getElementById("wkLinkedPatientPlan").value = plan;
    document.getElementById("wkPatientSearchInput").value = `${name} (${mob})`;

    if (document.getElementById("wkSource").value === "walkin") {
        document.getElementById("wkSource").value = "online";
    }
    document.getElementById("wkPayStatus").value = "DUE";
    document.getElementById("wkMobile").value = mob;
    document.getElementById("wkEmail").value = pat.email || "";

    const banner = document.getElementById("wkLinkedPatientBanner");
    if (banner) {
        banner.style.display = "block";
        banner.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                <div>
                    <strong style="color:#065f46;"><i class="fas fa-check-circle"></i> Linked: ${escapeHtml(name)}</strong>
                    <span class="badge ${plan === "vip" ? "b-completed" : "b-confirmed"}" style="margin-left:5px;">${escapeHtml(plan.toUpperCase())}</span>
                    <div style="font-size:11px; color:#475569; margin-top:2px;">ID: ${escapeHtml(pat.user_id || "-")} • Wallet: <b>₹${wal}</b></div>
                </div>
                <button type="button" onclick="clearLinkedPatientForBooking()" style="border:none; background:#fee2e2; color:#dc2626; padding:4px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;">Unlink ✖</button>
            </div>`;
    }

    const members = getLinkedPatientMembersList(pat);
    const memWrap = document.getElementById("wkLinkedMemberWrap");
    const memSel = document.getElementById("wkLinkedMemberSelect");
    if (memWrap && memSel && members.length > 0) {
        memSel.innerHTML = members.map((m, i) => {
            const tag = m.is_vip_member ? " 👑 VIP Rate" : " (Basic Rate)";
            return `<option value="${i}">${escapeHtml(m.name)}${tag}</option>`;
        }).join("");
        memWrap.style.display = "block";
        onLinkedPatientMemberChanged();
    }

    const addrs = getLinkedPatientAddressesList(pat);
    const addrWrap = document.getElementById("wkLinkedAddressWrap");
    const addrSel = document.getElementById("wkLinkedAddressSelect");
    if (addrWrap && addrSel && addrs.length > 0) {
        addrSel.innerHTML = addrs.map((a, i) => {
            const pinTxt = a.pincode ? ` - ${a.pincode}` : "";
            return `<option value="${i}">${escapeHtml(a.label || "Home")}: ${escapeHtml(a.address_line || a.area || "")}${escapeHtml(pinTxt)}</option>`;
        }).join("");
        addrWrap.style.display = "block";
        onLinkedPatientAddressChanged();
    }

    const walBox = document.getElementById("wkWalletBox");
    if (walBox) walBox.style.display = "block";
    const walAvail = document.getElementById("wkWalletAvailTxt");
    if (walAvail) walAvail.innerText = wal;

    repriceWalkinSelectedItems();
    renderWalkinSelected();
}

function clearLinkedPatientForBooking() {
    walkinLinkedPatient = null;
    walkinLinkedMemberObj = null;
    walkinLinkedAddressObj = null;
    document.getElementById("wkLinkedPatientUid").value = "";
    document.getElementById("wkLinkedPatientUserId").value = "";
    document.getElementById("wkLinkedPatientPlan").value = "basic";
    document.getElementById("wkPatientSearchInput").value = "";
    const banner = document.getElementById("wkLinkedPatientBanner");
    if (banner) banner.style.display = "none";
    const memWrap = document.getElementById("wkLinkedMemberWrap");
    if (memWrap) memWrap.style.display = "none";
    const addrWrap = document.getElementById("wkLinkedAddressWrap");
    if (addrWrap) addrWrap.style.display = "none";
    const walBox = document.getElementById("wkWalletBox");
    if (walBox) walBox.style.display = "none";
    const useWal = document.getElementById("wkUseWalletCb");
    if (useWal) useWal.checked = false;
    clearWalkinPromoOrRef(true);
    repriceWalkinSelectedItems();
    renderWalkinSelected();
}

function onLinkedPatientMemberChanged() {
    if (!walkinLinkedPatient) return;
    const members = getLinkedPatientMembersList(walkinLinkedPatient);
    const idx = parseInt(document.getElementById("wkLinkedMemberSelect")?.value || "0", 10) || 0;
    const m = members[idx] || members[0];
    if (!m) return;

    walkinLinkedMemberObj = m;
    document.getElementById("wkName").value = m.name || "";
    document.getElementById("wkGender").value = m.gender || "";

    if (m.dob) {
        document.getElementById("wkDob").value = m.dob;
        if (typeof onWalkinDobFieldUpdated === "function") onWalkinDobFieldUpdated();
    } else {
        document.getElementById("wkDob").value = "";
        if (document.getElementById("wkAgeYears")) document.getElementById("wkAgeYears").value = (m.age_years ?? m.age ?? "") || "";
        if (document.getElementById("wkAgeMonths")) document.getElementById("wkAgeMonths").value = m.age_months || "";
        if (document.getElementById("wkAgeDays")) document.getElementById("wkAgeDays").value = m.age_days || "";
        if (typeof onWalkinDirectAgeUpdated === "function") onWalkinDirectAgeUpdated();
    }

    repriceWalkinSelectedItems();
    renderWalkinSelected();
}

function onLinkedPatientAddressChanged() {
    if (!walkinLinkedPatient) return;
    const addrs = getLinkedPatientAddressesList(walkinLinkedPatient);
    const idx = parseInt(document.getElementById("wkLinkedAddressSelect")?.value || "0", 10) || 0;
    const a = addrs[idx] || addrs[0];
    if (!a) return;

    walkinLinkedAddressObj = a;
    document.getElementById("wkArea").value = a.area || "";
    document.getElementById("wkAddressLine").value = a.address_line || a.full_address || "";
    document.getElementById("wkPincode").value = a.pincode || "124507";

    const source = document.getElementById("wkSource").value;
    if (source !== "camp") {
        document.getElementById("wkFulfillmentMode").value = isAdminPincodeServiceable(a.pincode) ? "home" : "center";
    }
    renderWalkinSelected();
}

function onWalkinSourceOrModeChanged() {
    const source = document.getElementById("wkSource").value;
    if (source === "camp") {
        document.getElementById("wkFulfillmentMode").value = "center";
        if (walkinAppliedPromo || walkinAppliedRef.code) clearWalkinPromoOrRef(true);
    }
    if (typeof syncWalkinModePillsUI === "function") syncWalkinModePillsUI();
    repriceWalkinSelectedItems();
    searchWalkinServices();
    renderWalkinSelected();
}

function repriceWalkinSelectedItems() {
    walkinSelectedItems = walkinSelectedItems.map(it => {
        const liveSvc = allCatalogServices.find(s => String(s.service_id) === String(it.service_id));
        const newPrice = liveSvc ? getWalkinEffectiveItemPrice(liveSvc) : it.price;
        return { ...it, price: newPrice };
    });
}

async function applyWalkinPromoOrRef() {
    const inp = document.getElementById("wkPromoCodeInput");
    const msg = document.getElementById("wkCodeMsg");
    const btnApply = document.getElementById("wkApplyCodeBtn");
    const btnRem = document.getElementById("wkRemoveCodeBtn");
    const code = String(inp?.value || "").trim().toUpperCase();
    if (!code) return;

    const isCampSrc = String(document.getElementById("wkSource")?.value || "").toLowerCase() === "camp";

    try {
        const promoSnap = await db.collection("promo_codes").doc(code).get();
        if (!promoSnap.exists) {
            if (msg) { msg.style.color = "#dc2626"; msg.innerText = "Code not found."; }
            return;
        }
        const p = promoSnap.data();
        const st = String(p.status || "").toLowerCase().trim();
        const applyOn = String(p.apply_on || "all").toLowerCase().trim();
        const allowCamp = p.allow_camp === true || applyOn === "camp";
        const userFilter = String(p.user_filter || "all").toLowerCase().trim();
        const usageRule = String(p.usage_rule || "unlimited").toLowerCase().trim();

        if (st !== "active") {
            if (msg) { msg.style.color = "#dc2626"; msg.innerText = "Coupon is inactive."; }
            return;
        }
        if (typeof isPromoAllowedForCurrentStaff === "function" && !isPromoAllowedForCurrentStaff(p)) {
            if (msg) { msg.style.color = "#dc2626"; msg.innerText = "This promo code is not authorized for your staff role."; }
            return;
        }
        if (isCampSrc) {
            if (!allowCamp) {
                if (msg) { msg.style.color = "#dc2626"; msg.innerText = "This promo code is not valid for Health Camp bookings."; }
                return;
            }
        } else {
            if (applyOn !== "tests" && applyOn !== "all") {
                if (msg) { msg.style.color = "#dc2626"; msg.innerText = "Coupon not valid for regular test bookings."; }
                return;
            }
        }

        const linkedPat = walkinLinkedPatient || null;
        const patUid = String(linkedPat?.uid || "").trim();
        const patMob = String(document.getElementById("wkMobile")?.value || "").replace(/\D/g, "").slice(-10);
        const patPlan = String(linkedPat?.current_plan_status || linkedPat?.plan || "basic").toLowerCase().trim();
        const isPatVip = patPlan === "vip";

        if (userFilter === "vip" && !isPatVip) {
            if (msg) { msg.style.color = "#dc2626"; msg.innerText = "This promo code is only for Active VIP members."; }
            return;
        }
        if (userFilter === "basic" && isPatVip) {
            if (msg) { msg.style.color = "#dc2626"; msg.innerText = "This promo code is only for Basic (Non-VIP) patients."; }
            return;
        }
        if (userFilter === "withdrawal_accepted") {
            let kycOk = String(linkedPat?.withdraw || "").toLowerCase() === "active" || linkedPat?.kyc_verified === true;
            if (!kycOk && patUid) {
                const kRec = allKycProfiles.find(k => k.docId === patUid || k.uid === patUid);
                if (kRec && String(kRec.status || "").toLowerCase() === "approved") kycOk = true;
                if (!kycOk) {
                    try {
                        const ks = await db.collection("withdrawal_profiles").doc(patUid).get();
                        if (ks.exists && String(ks.data()?.status || "").toLowerCase() === "approved") kycOk = true;
                    } catch (e) {}
                }
            }
            if (!kycOk) {
                if (msg) { msg.style.color = "#dc2626"; msg.innerText = "This promo code is only for Withdrawal-Accepted (KYC Approved) partners."; }
                return;
            }
        }

        if (usageRule === "one_time" || usageRule === "first_order") {
            const patOrders = allBookings.filter(b => {
                const bSt = String(b.status || "").toLowerCase();
                if (bSt === "cancelled") return false;
                const bMob = String(b.mobile || "").replace(/\D/g, "").slice(-10);
                return (patUid && b.uid === patUid) || (patMob.length === 10 && bMob === patMob);
            });
            if (usageRule === "first_order" && patOrders.length > 0) {
                if (msg) { msg.style.color = "#dc2626"; msg.innerText = "This promo code is valid on First Order only."; }
                return;
            }
            if (usageRule === "one_time" && patOrders.some(b => String(b.promo_code || "").toUpperCase() === code)) {
                if (msg) { msg.style.color = "#dc2626"; msg.innerText = "This patient has already used this one-time promo code."; }
                return;
            }
        }

        walkinAppliedPromo = {
            code: code,
            apply_on: applyOn,
            allow_camp: allowCamp,
            user_filter: userFilter,
            usage_rule: usageRule,
            discount_type: String(p.discount_type || "flat").toLowerCase(),
            discount_value: Number(p.discount_value || 0),
            min_order: Number(p.min_order || 0)
        };
        walkinAppliedRef = { code: "", referrerUid: "", referrerUserId: "", discount: 0 };
        if (msg) { msg.style.color = "#059669"; msg.innerText = `Coupon ${code} applied!`; }
        if (inp) inp.readOnly = true;
        if (btnApply) btnApply.style.display = "none";
        if (btnRem) btnRem.style.display = "inline-flex";
        if (typeof renderWalkinStaffPromoChips === "function") renderWalkinStaffPromoChips();
        renderWalkinSelected();
    } catch (e) {
        if (msg) { msg.style.color = "#dc2626"; msg.innerText = "Could not verify code."; }
    }
}

function clearWalkinPromoOrRef(silent = false) {
    walkinAppliedPromo = null;
    walkinAppliedRef = { code: "", referrerUid: "", referrerUserId: "", discount: 0 };
    const inp = document.getElementById("wkPromoCodeInput");
    const msg = document.getElementById("wkCodeMsg");
    const btnApply = document.getElementById("wkApplyCodeBtn");
    const btnRem = document.getElementById("wkRemoveCodeBtn");
    if (inp) { inp.readOnly = false; inp.value = ""; }
    if (msg) msg.innerText = "";
    if (btnApply) btnApply.style.display = "inline-flex";
    if (btnRem) btnRem.style.display = "none";
    if (!silent) renderWalkinSelected();
}


// =======================================================
// WALK-IN / CAMP PER-TEST LAB SELECTION ENGINE (MATCHES NORMAL BOOKING FLOW)
// =======================================================
function parseWalkinLabsFromSheet(labsRawString) {
    const raw = String(labsRawString || "").trim();
    const parts = raw ? raw.split(",").map(p => p.trim()).filter(Boolean) : ["Bhavya Diagnostics (NABL)"];
    const seen = new Set();
    const out = [];
    for (const entry of parts) {
        const tagMatches = [...entry.matchAll(/\(([^)]+)\)/g)].map(m => m[1].trim().toUpperCase());
        const cleanName = entry.replace(/\([^)]*\)/g, "").trim() || "Bhavya Diagnostics";
        const labId = cleanName.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "BHAVYA_DIAGNOSTICS";
        if (seen.has(labId)) continue;
        seen.add(labId);
        out.push({ lab_id: labId, lab_name: cleanName, tags: tagMatches, raw_label: entry });
    }
    return out.length ? out : [{ lab_id: "BHAVYA_DIAGNOSTICS", lab_name: "Bhavya Diagnostics", tags: ["NABL"], raw_label: "Bhavya Diagnostics (NABL)" }];
}

function getWalkinLabsForService(svcObj, catalogList) {
    if (!svcObj) return parseWalkinLabsFromSheet("");
    const sidUp = String(svcObj.service_id || "").trim().toUpperCase();
    if (sidUp === "VIP-FREE-002") {
        return [{
            lab_id: "BHAVYA_DIAGNOSTICS",
            lab_name: "Bhavya Diagnostics",
            tags: ["ECG", "PFT", "50+ BCA"],
            raw_label: "Bhavya Diagnostics (ECG + PFT + 50+ BCA)"
        }];
    }
    const pool = Array.isArray(catalogList) ? catalogList : (typeof allCatalogServices !== "undefined" && Array.isArray(allCatalogServices) ? allCatalogServices : []);
    const liveSvc = pool.find(s => String(s.service_id || "").trim().toUpperCase() === sidUp);
    const labsStr = (liveSvc && liveSvc.labs) || svcObj.labs || "";
    return parseWalkinLabsFromSheet(labsStr);
}

function isWalkinVedLab(labName, labId) {
    return /\bved\b/i.test(String(labName || "") + " " + String(labId || "").replace(/_/g, " "));
}

function getWalkinLabTypeBadge(labObj) {
    if (!labObj) return { cls: "nabl", text: "Partner Lab" };
    if (isWalkinVedLab(labObj.lab_name, labObj.lab_id)) {
        return { cls: "ved", text: "Local / Screening" };
    }
    const tags = Array.isArray(labObj.tags) ? labObj.tags : [];
    if (tags.includes("NABL") || /crl|madcom|wdpl|bhavya/i.test(String(labObj.lab_name || ""))) {
        return { cls: "nabl", text: "NABL Partner" };
    }
    return { cls: "nabl", text: tags[0] || "Partner Lab" };
}

function autoAssignWalkinLabs(itemsList, catalogList) {
    const items = Array.isArray(itemsList) ? itemsList : (typeof walkinSelectedItems !== "undefined" ? walkinSelectedItems : []);
    if (!items.length) return items;

    // Ensure every item has fresh available_labs array
    items.forEach(it => {
        if (!Array.isArray(it.available_labs) || it.available_labs.length === 0) {
            it.available_labs = getWalkinLabsForService(it, catalogList);
        }
    });

    // Greedy cluster assignment for unlocked items (mirrors booking.js smart lab grouping)
    const remaining = new Set();
    items.forEach((it, idx) => {
        if (!it.manual_lab_locked) remaining.add(idx);
    });

    // First, respect any manually locked lab if it can also cover unlocked items?
    // Even better: score all labs across ALL items (locked + unlocked), prioritizing locked labs slightly to reduce splits.
    const lockedLabBonus = new Map();
    items.forEach(it => {
        if (it.manual_lab_locked && it.selected_lab_id) {
            lockedLabBonus.set(it.selected_lab_id, (lockedLabBonus.get(it.selected_lab_id) || 0) + 0.5);
        }
    });

    while (remaining.size > 0) {
        const counts = new Map();
        const firstOrder = new Map();
        const labMeta = new Map();
        let ord = 0;
        remaining.forEach(idx => {
            const labs = items[idx].available_labs || [];
            labs.forEach((l, li) => {
                const scoreAdd = 1 + (li === 0 ? 0.01 : 0);
                counts.set(l.lab_id, (counts.get(l.lab_id) || 0) + scoreAdd);
                if (!firstOrder.has(l.lab_id)) firstOrder.set(l.lab_id, ord++);
                if (!labMeta.has(l.lab_id)) labMeta.set(l.lab_id, l);
            });
        });

        let bestId = "";
        let bestScore = -1;
        let bestOrd = Infinity;
        counts.forEach((sc, lid) => {
            const totalSc = sc + (lockedLabBonus.get(lid) || 0);
            const o = firstOrder.get(lid) ?? Infinity;
            if (totalSc > bestScore || (totalSc === bestScore && o < bestOrd)) {
                bestScore = totalSc;
                bestId = lid;
                bestOrd = o;
            }
        });
        if (!bestId) break;

        const chosenMeta = labMeta.get(bestId);
        const assignedNow = [];
        remaining.forEach(idx => {
            const hit = (items[idx].available_labs || []).find(l => l.lab_id === bestId);
            if (hit) {
                items[idx].selected_lab_id = hit.lab_id;
                items[idx].selected_lab_name = hit.lab_name;
                items[idx].selected_lab_label = hit.raw_label;
                assignedNow.push(idx);
            }
        });
        if (assignedNow.length === 0) break;
        assignedNow.forEach(idx => remaining.delete(idx));
        if (chosenMeta && !lockedLabBonus.has(bestId)) lockedLabBonus.set(bestId, 0.25);
    }

    // Fallback safety for every item
    items.forEach(it => {
        const labs = it.available_labs || [];
        const matched = labs.find(l => l.lab_id === it.selected_lab_id) || labs[0];
        if (matched) {
            it.selected_lab_id = matched.lab_id;
            it.selected_lab_name = matched.lab_name;
            it.selected_lab_label = matched.raw_label;
        }
    });
    return items;
}

function buildWalkinBookingLabPayload(items, collDate, collTime) {
    const labSlots = {};
    const uniqueNames = [];
    (Array.isArray(items) ? items : []).forEach(it => {
        const labs = Array.isArray(it.available_labs) && it.available_labs.length ? it.available_labs : getWalkinLabsForService(it);
        const chosen = labs.find(l => l.lab_id === it.selected_lab_id) ||
            labs.find(l => l.lab_name.toLowerCase() === String(it.selected_lab_name || "").toLowerCase()) ||
            labs[0];
        const lid = (chosen && chosen.lab_id) || it.selected_lab_id || "BHAVYA_DIAGNOSTICS";
        const lname = (chosen && chosen.lab_name) || it.selected_lab_name || "Bhavya Diagnostics";
        if (!labSlots[lid]) {
            labSlots[lid] = { date: collDate, time: collTime, lab_name: lname };
        }
        if (lname && !uniqueNames.includes(lname)) uniqueNames.push(lname);
    });
    if (Object.keys(labSlots).length === 0) {
        labSlots.BHAVYA_DIAGNOSTICS = { date: collDate, time: collTime, lab_name: "Bhavya Diagnostics" };
        uniqueNames.push("Bhavya Diagnostics");
    }
    return { labSlots, labIdSummary: uniqueNames.join(", ") };
}

function changeWalkinItemLab(idx, newLabId) {
    const it = walkinSelectedItems[idx];
    if (!it) return;
    const labs = Array.isArray(it.available_labs) && it.available_labs.length ? it.available_labs : getWalkinLabsForService(it);
    const chosen = labs.find(l => l.lab_id === newLabId);
    if (!chosen) return;
    it.selected_lab_id = chosen.lab_id;
    it.selected_lab_name = chosen.lab_name;
    it.selected_lab_label = chosen.raw_label;
    it.manual_lab_locked = true;
    renderWalkinSelected();
}

function applyWalkinLabToCompatible(labId) {
    if (!labId) return;
    let changed = 0;
    walkinSelectedItems.forEach(it => {
        const labs = Array.isArray(it.available_labs) && it.available_labs.length ? it.available_labs : getWalkinLabsForService(it);
        const hit = labs.find(l => l.lab_id === labId);
        if (hit) {
            it.selected_lab_id = hit.lab_id;
            it.selected_lab_name = hit.lab_name;
            it.selected_lab_label = hit.raw_label;
            it.manual_lab_locked = true;
            changed++;
        }
    });
    if (changed > 0 && typeof showAdminToast === "function") {
        const sample = walkinSelectedItems.find(x => x.selected_lab_id === labId);
        showAdminToast(`Applied ${sample ? sample.selected_lab_name : "selected lab"} to ${changed} compatible test(s).`, "success");
    }
    renderWalkinSelected();
}

function autoOptimizeWalkinLabs() {
    walkinSelectedItems.forEach(it => { it.manual_lab_locked = false; });
    autoAssignWalkinLabs(walkinSelectedItems, allCatalogServices);
    if (typeof showAdminToast === "function") {
        showAdminToast("Labs auto-grouped to minimum partner labs.", "info");
    }
    renderWalkinSelected();
}

function searchWalkinServices() {
    const inp = document.getElementById("wkTestSearch");
    const box = document.getElementById("wkSearchResults");
    const clr = document.getElementById("wkTestSearchClr");
    if (!inp || !box) return;
    const q = inp.value.toLowerCase().trim();
    if (clr) clr.style.display = q ? "inline-flex" : "none";
    const isCampSource = document.getElementById("wkSource")?.value === "camp";

    if (!Array.isArray(allCatalogServices) || allCatalogServices.length === 0) {
        box.innerHTML = `<div style="padding:12px; color:#b45309; text-align:center; font-size:12px; font-weight:700;"><i class="fas fa-spinner fa-spin"></i> Loading test catalog... please wait 1 second.</div>`;
        box.style.display = "block";
        void loadSheetRulesAndCatalog(false);
        return;
    }

    let matches = [];
    if (!q) {
        const popKeys = ["cbc", "thyroid", "hba1c", "lipid", "lft", "kft", "vitamin d", "vitamin b12", "full body"];
        const picked = [];
        popKeys.forEach(k => {
            const hit = allCatalogServices.find(s => !picked.includes(s) && String(s.service_name || "").toLowerCase().replace(/[-_]+/g, " ").includes(k));
            if (hit) picked.push(hit);
        });
        matches = (picked.length ? picked : allCatalogServices.slice(0, 8)).slice(0, 8).map(svc => ({ svc, matchedViaDesc: false }));
    } else if (typeof window.bhavyaSmartSearch === "function") {
        const smart = window.bhavyaSmartSearch(allCatalogServices, q).slice(0, 14);
        const seenIds = new Set(smart.map(s => String(s.service_id)));
        matches = smart.map(svc => ({ svc, matchedViaDesc: false }));
        const legacy = typeof scoreWalkinCatalogMatches === "function" ? scoreWalkinCatalogMatches(allCatalogServices, q) : [];
        legacy.forEach(item => {
            const sid = String(item?.svc?.service_id || "");
            if (sid && !seenIds.has(sid) && matches.length < 18) {
                seenIds.add(sid);
                matches.push(item);
            }
        });
    } else {
        matches = scoreWalkinCatalogMatches(allCatalogServices, q);
    }
    if (matches.length === 0) {
        box.innerHTML = `<div style="padding:12px; color:#64748b; text-align:center; font-size:12.5px; font-weight:600;">No matching tests or packages found for "${escapeHtml(q)}".</div>`;
        box.style.display = "block";
        return;
    }

    const isVipMem = !isCampSource && isWalkinLinkedMemberVip();
    box.innerHTML = matches.map(({ svc: s, matchedViaDesc }) => {
        const appliedP = getWalkinEffectiveItemPrice(s);
        const basicP = Number(s.basic_price || s.service_price || 0);
        const sid = String(s.service_id).replace(/'/g, "\\'");
        const alreadyAdded = walkinSelectedItems.some(it => String(it.service_id) === String(s.service_id));
        const stype = String(s.service_type || "").toLowerCase();
        const isPkg = stype.includes("package") || stype.includes("profile");
        const hasFast = s.fasting && !/^not required$/i.test(String(s.fasting).trim());

        const rateTag = (isCampSource && Number(s.camp_price || 0) > 0)
            ? `<span style="color:#047857; font-weight:800;">Camp Rate</span>`
            : (isVipMem ? `<span style="color:#b45309; font-weight:800;">VIP Rate</span>` : `<span>Basic Rate</span>`);
        const strikeHtml = (basicP > appliedP) ? `<del style="color:#94a3b8;">₹${basicP}</del>` : "";
        const availLabs = getWalkinLabsForService(s, allCatalogServices);
        const labsPreview = availLabs.length > 1
            ? `${availLabs[0].lab_name} (+${availLabs.length - 1} more lab${availLabs.length > 2 ? "s" : ""})`
            : availLabs[0].lab_name;

        return `<div class="wk-res-item">
                    <div style="min-width:0; flex:1;">
                        <div class="wk-res-title">
                            ${escapeHtml(s.service_name)}
                            ${isPkg ? `<span class="wk-pkg-tag">PACKAGE${s.number_of_test ? " • " + escapeHtml(s.number_of_test) : ""}</span>` : ""}
                            ${hasFast ? `<span class="wk-fast-tag">Fasting</span>` : ""}
                        </div>
                        <div class="wk-res-meta">
                            <strong style="color:#059669; font-size:12.5px;">₹${appliedP}</strong>
                            ${strikeHtml}
                            ${rateTag}
                            ${matchedViaDesc ? `<span style="color:#2563eb;">• Includes searched test</span>` : ""}
                        </div>
                        <div class="wk-res-labs"><i class="fas fa-hospital"></i> ${escapeHtml(labsPreview)}</div>
                    </div>
                    ${alreadyAdded
                        ? `<button type="button" class="btn-act btn-green" style="opacity:0.85;" onclick="removeWalkinTestById('${sid}')">✓ Added</button>`
                        : `<button type="button" class="btn-act btn-blue" onclick="addWalkinTest('${sid}')">+ Add</button>`
                    }
                </div>`;
    }).join("");
    box.style.display = "block";
}

function removeWalkinTestById(serviceId) {
    const idx = walkinSelectedItems.findIndex(i => String(i.service_id) === String(serviceId));
    if (idx >= 0) walkinSelectedItems.splice(idx, 1);
    autoAssignWalkinLabs(walkinSelectedItems, allCatalogServices);
    searchWalkinServices();
    renderWalkinSelected();
}

function addWalkinTest(serviceId) {
    const svc = allCatalogServices.find(s => String(s.service_id) === String(serviceId));
    if (!svc) return;
    if (walkinSelectedItems.some(i => String(i.service_id) === String(serviceId))) return;

    const basicP = Number(svc.basic_price || svc.service_price || 0);
    const vipP = Number(svc.vip_price || basicP);
    const campP = Number(svc.camp_price || 0);
    const appliedP = getWalkinEffectiveItemPrice(svc);
    const fulfillment = document.getElementById("wkFulfillmentMode")?.value || "center";
    const availLabs = getWalkinLabsForService(svc, allCatalogServices);
    const defLab = availLabs[0];

    walkinSelectedItems.push({
        service_id: String(svc.service_id),
        service_name: svc.service_name,
        price: appliedP,
        basic_price: basicP,
        vip_price: vipP,
        camp_price: campP,
        mrp_price: Number(svc.service_price || basicP || 0),
        qty: 1,
        service_type: svc.service_type || "pathology",
        fasting: String(svc.fasting || "").trim(),
        reporting_time: String(svc.reporting_time || "").trim(),
        labs: String(svc.labs || "").trim(),
        available_labs: availLabs,
        selected_lab_id: defLab.lab_id,
        selected_lab_name: defLab.lab_name,
        selected_lab_label: defLab.raw_label,
        manual_lab_locked: false,
        fulfillment: fulfillment,
        lab_cost: Number(svc.lab_cost || 0)
    });
    autoAssignWalkinLabs(walkinSelectedItems, allCatalogServices);
    document.getElementById("wkTestSearch").value = "";
    document.getElementById("wkSearchResults").style.display = "none";
    renderWalkinSelected();
}

function removeWalkinTest(idx) {
    walkinSelectedItems.splice(idx, 1);
    autoAssignWalkinLabs(walkinSelectedItems, allCatalogServices);
    renderWalkinSelected();
}

function renderWalkinSelected() {
    const box = document.getElementById("wkSelectedList");
    const breakupBox = document.getElementById("wkBillBreakupBox");
    const source = document.getElementById("wkSource")?.value || "walkin";
    const isCamp = source === "camp";
    const fulfillment = isCamp ? "center" : (document.getElementById("wkFulfillmentMode")?.value || "center");
    const manualDisc = 0;

    let subtotal = 0;
    let totalMrp = 0;
    let totalBasic = 0;

    const labSumBox = document.getElementById("wkLabSummaryBox");
    if (walkinSelectedItems.length === 0) {
        box.innerHTML = `<span style="color:#64748b;">No tests added yet.</span>`;
        if (labSumBox) { labSumBox.style.display = "none"; labSumBox.innerHTML = ""; }
        if (breakupBox) breakupBox.innerHTML = "";
        document.getElementById("wkFinalTotal").innerText = "0";
        walkinLastBillSummary = null;
        return;
    }

    // Ensure lab metadata exists on every selected item
    walkinSelectedItems.forEach(it => {
        if (!Array.isArray(it.available_labs) || it.available_labs.length === 0) {
            it.available_labs = getWalkinLabsForService(it, allCatalogServices);
        }
        const cur = it.available_labs.find(l => l.lab_id === it.selected_lab_id) || it.available_labs[0];
        it.selected_lab_id = cur.lab_id;
        it.selected_lab_name = cur.lab_name;
        it.selected_lab_label = cur.raw_label;
    });

    box.innerHTML = walkinSelectedItems.map((it, idx) => {
        const lineP = Number(it.price || 0);
        const lineBasic = Number(it.basic_price || lineP);
        subtotal += lineP;
        totalMrp += Math.max(Number(it.mrp_price || lineP), lineBasic);
        totalBasic += lineBasic;
        const rateBadge = (isCamp && Number(it.camp_price || 0) > 0)
            ? `<span style="font-size:10px; background:#dcfce7; color:#065f46; padding:1px 6px; border-radius:5px; font-weight:800;">Camp</span>`
            : ((!isCamp && isWalkinLinkedMemberVip()) ? `<span style="font-size:10px; background:#fef3c7; color:#92400e; padding:1px 6px; border-radius:5px; font-weight:800;">VIP</span>` : "");

        const labs = it.available_labs || [];
        const curLab = labs.find(l => l.lab_id === it.selected_lab_id) || labs[0];
        const lBadge = getWalkinLabTypeBadge(curLab);
        const otherCompatCount = walkinSelectedItems.filter((o, oIdx) =>
            oIdx !== idx && o.selected_lab_id !== curLab.lab_id && (o.available_labs || []).some(l => l.lab_id === curLab.lab_id)
        ).length;

        const labCtrlHtml = labs.length > 1
            ? `<select class="wk-lab-select" aria-label="Select lab for ${escapeHtml(it.service_name)}" onchange="changeWalkinItemLab(${idx}, this.value)">` +
                labs.map(l => `<option value="${escapeHtml(l.lab_id)}" ${l.lab_id === curLab.lab_id ? "selected" : ""}>🏥 ${escapeHtml(l.raw_label)}</option>`).join("") +
              `</select>`
            : `<span class="wk-lab-fixed"><i class="fas fa-hospital" style="color:#0056b3;"></i> ${escapeHtml(curLab.raw_label)}</span>`;

        const applyAllBtn = otherCompatCount > 0
            ? `<button type="button" class="wk-lab-apply-btn" onclick="applyWalkinLabToCompatible('${escapeHtml(curLab.lab_id)}')" title="Apply this lab to ${otherCompatCount} other compatible test(s)">Apply to +${otherCompatCount} matching</button>`
            : "";

        return `<div class="wk-sel-row" style="align-items:flex-start;">
                    <div style="min-width:0; flex:1;">
                        <div style="font-size:12.5px; font-weight:800; color:#0f172a;">${escapeHtml(it.service_name)} ${rateBadge}</div>
                        <div style="font-size:11.5px; font-weight:700; color:#059669;">₹${lineP}${lineBasic > lineP ? ` <del style="color:#94a3b8; font-weight:600;">₹${lineBasic}</del>` : ""}</div>
                        <div class="wk-lab-row">
                            ${labCtrlHtml}
                            <span class="wk-lab-pill ${lBadge.cls}">${escapeHtml(lBadge.text)}</span>
                            ${applyAllBtn}
                        </div>
                    </div>
                    <button type="button" onclick="removeWalkinTest(${idx})" style="border:none; background:#fee2e2; color:#dc2626; border-radius:7px; padding:4px 9px; cursor:pointer; font-weight:800; flex-shrink:0;">✖</button>
                </div>`;
    }).join("");

    if (labSumBox) {
        const byLab = new Map();
        walkinSelectedItems.forEach(it => {
            const lid = it.selected_lab_id || "BHAVYA_DIAGNOSTICS";
            const entry = byLab.get(lid) || { id: lid, name: it.selected_lab_name || "Bhavya Diagnostics", count: 0, ved: isWalkinVedLab(it.selected_lab_name, lid) };
            entry.count++;
            byLab.set(lid, entry);
        });
        const labList = Array.from(byLab.values());
        const isMulti = labList.length > 1;
        const hasAnyManual = walkinSelectedItems.some(it => it.manual_lab_locked);
        labSumBox.className = "wk-lab-summary-box" + (isMulti ? " multi" : "");
        labSumBox.innerHTML =
            `<div class="wk-lab-sum-head">` +
                `<span><i class="fas fa-vials"></i> ${isMulti ? `Tests split across ${labList.length} Labs` : `Selected Lab (${walkinSelectedItems.length} test${walkinSelectedItems.length > 1 ? "s" : ""})`}</span>` +
                (isMulti && hasAnyManual ? `<button type="button" class="wk-lab-apply-btn" onclick="autoOptimizeWalkinLabs()"><i class="fas fa-magic"></i> Auto-Club Labs</button>` : "") +
            `</div>` +
            `<div class="wk-lab-sum-chips">` +
                labList.map(l => `<span class="wk-lab-sum-chip"><i class="fas fa-hospital" style="color:${l.ved ? "#059669" : "#1d4ed8"};"></i> ${escapeHtml(l.name)} <strong>(${l.count})</strong></span>`).join("") +
            `</div>`;
        labSumBox.style.display = "block";
    }

    const fastBox = document.getElementById("wkFastingAlertBox");
    if (fastBox) {
        const fAlerts = getWalkinFastingAlertList(walkinSelectedItems, allCatalogServices);
        if (fAlerts.length > 0) {
            fastBox.innerHTML = `<i class="fas fa-utensils"></i> <strong>Pre-Test Preparation Alert:</strong> ` +
                fAlerts.slice(0, 3).map(a => `<b>${escapeHtml(a.name)}</b>: ${escapeHtml(a.text)}`).join(" &bull; ");
            fastBox.style.display = "block";
        } else {
            fastBox.style.display = "none";
            fastBox.innerHTML = "";
        }
    }

    const isVipOrder = !isCamp && isWalkinLinkedMemberVip();
    const vipDiscount = isVipOrder ? Math.max(0, Math.round(totalBasic - subtotal)) : 0;
    const campDiscount = isCamp ? Math.max(0, Math.round(totalBasic - subtotal)) : 0;
    const mrpDiscount = Math.max(0, Math.round(totalMrp - totalBasic));

    const stdCollCharge = Number(sheetRules.home_collection_charge || 50);
    let collCharge = 0;
    let freeCollDisc = 0;
    let clubbedOrder = null;

    if (!isCamp && fulfillment === "home") {
        const uid = walkinLinkedPatient ? walkinLinkedPatient.uid : "";
        const dateVal = document.getElementById("wkDateInput")?.value || "";
        const timeVal = document.getElementById("wkTimeSelect")?.value || "";
        const addrFull = [document.getElementById("wkAddressLine")?.value, document.getElementById("wkArea")?.value].filter(Boolean).join(", ");
        const pinVal = document.getElementById("wkPincode")?.value || "";
        const addrId = walkinLinkedAddressObj ? walkinLinkedAddressObj.id : "";

        clubbedOrder = findAdminMatchingClubbedOrder(uid, dateVal, timeVal, addrFull, pinVal, addrId);
        if (clubbedOrder) {
            collCharge = 0;
            freeCollDisc = stdCollCharge;
        } else {
            const freeLim = isVipOrder ? Number(sheetRules.free_collection_limit_vip || 100) : Number(sheetRules.free_collection_limit_basic || 300);
            if (subtotal < freeLim) collCharge = stdCollCharge;
            else freeCollDisc = stdCollCharge;
        }
    }

    let walletUsed = 0;
    const walCb = document.getElementById("wkUseWalletCb");
    const walNote = document.getElementById("wkWalletLimitNote");
    if (walkinLinkedPatient) {
        const patWal = Number(walkinLinkedPatient.current_wallet_balance ?? walkinLinkedPatient.wallet_balance ?? 0);
        const dailyCap = isVipOrder ? Number(sheetRules.vip_max_wallet_use || 100) : Number(sheetRules.basic_max_wallet_use || 50);
        const usage = getPatientBookingUsageStats(walkinLinkedPatient.uid);
        const remDaily = Math.max(0, dailyCap - usage.walletUsedToday);
        if (walNote) {
            walNote.innerText = remDaily > 0
                ? `Daily Wallet Limit: ₹${remDaily} of ₹${dailyCap} remaining today.`
                : `Daily Wallet Limit reached (₹${usage.walletUsedToday}/₹${dailyCap} used today).`;
        }
        if (walCb) {
            walCb.disabled = isCamp || remDaily <= 0 || patWal <= 0;
            if (walCb.disabled) walCb.checked = false;
            if (walCb.checked && !isCamp) walletUsed = Math.min(patWal, remDaily, subtotal);
        }
    }

    let promoDiscount = 0;
    if (walkinAppliedPromo && (!isCamp || walkinAppliedPromo.allow_camp === true || walkinAppliedPromo.apply_on === "camp") && subtotal >= walkinAppliedPromo.min_order) {
        promoDiscount = walkinAppliedPromo.discount_type === "percent"
            ? Math.round((subtotal * walkinAppliedPromo.discount_value) / 100)
            : walkinAppliedPromo.discount_value;
        promoDiscount = Math.min(promoDiscount, Math.max(0, subtotal - walletUsed));
    }

    let refDiscount = 0;
    if (!isCamp && !walkinAppliedPromo && walkinAppliedRef.code) {
        const minRef = Number(sheetRules.min_order_for_referral || 300);
        if (subtotal >= minRef) {
            refDiscount = Math.min(walkinAppliedRef.discount, Math.max(0, subtotal - walletUsed));
        }
    }

    const totalDiscounts = walletUsed + promoDiscount + refDiscount + manualDisc;
    const finalTotal = Math.max(0, Math.round(subtotal + collCharge - totalDiscounts));

    walkinLastBillSummary = {
        subtotal, totalMrp, totalBasic, mrpDiscount, vipDiscount, campDiscount,
        collCharge, freeCollDisc, walletUsed, promoDiscount, refDiscount, manualDisc,
        finalTotal,
        isClubbedVisit: !!clubbedOrder,
        clubbedOrderId: clubbedOrder ? String(clubbedOrder.order_id || clubbedOrder.docId) : ""
    };

    const minRefCheck = Number(sheetRules.min_order_for_referral || 300);
    const refMinHint = (!isCamp && !walkinAppliedPromo && walkinAppliedRef.code && subtotal < minRefCheck)
        ? `<div class="wk-promo-warn-box"><i class="fas fa-exclamation-triangle"></i> Referral ${escapeHtml(walkinAppliedRef.code)} needs ₹${minRefCheck - subtotal} more (Min ₹${minRefCheck}) to apply -₹${walkinAppliedRef.discount}.</div>`
        : "";

    let promoMinHint = "";
    const wkCodeMsgEl = document.getElementById("wkCodeMsg");
    if (walkinAppliedPromo) {
        const pCodeEsc = escapeHtml(walkinAppliedPromo.code);
        const pMin = Math.max(0, Number(walkinAppliedPromo.min_order || 0));
        const campAllowed = !isCamp || walkinAppliedPromo.allow_camp === true || walkinAppliedPromo.apply_on === "camp";
        if (!campAllowed) {
            promoMinHint = `<div class="wk-promo-warn-box"><i class="fas fa-ban"></i> Note: Promo code <b>${pCodeEsc}</b> Health Camp mode me valid nahi hai — koi discount nahi kata.</div>`;
            if (wkCodeMsgEl) { wkCodeMsgEl.style.color = "#dc2626"; wkCodeMsgEl.innerText = `⚠️ ${walkinAppliedPromo.code} is not valid in Health Camp mode (₹0 discount).`; }
        } else if (subtotal < pMin) {
            const diff = Math.max(0, Math.round(pMin - subtotal));
            const offLbl = walkinAppliedPromo.discount_type === "percent" ? `${walkinAppliedPromo.discount_value}% OFF` : `₹${walkinAppliedPromo.discount_value} OFF`;
            promoMinHint = `<div class="wk-promo-warn-box"><i class="fas fa-info-circle"></i> Note: <b>${pCodeEsc}</b> (${offLbl}) lagane ke liye minimum order <b>₹${pMin}</b> hona chahiye. Abhi subtotal ₹${subtotal} hai — discount katne ke liye <b>₹${diff} aur tests jodein</b>.</div>`;
            if (wkCodeMsgEl) { wkCodeMsgEl.style.color = "#b45309"; wkCodeMsgEl.innerText = `⚠️ ${walkinAppliedPromo.code}: Min order ₹${pMin} required (add ₹${diff} more — ₹0 deducted yet).`; }
        } else if (promoDiscount > 0) {
            if (wkCodeMsgEl) { wkCodeMsgEl.style.color = "#059669"; wkCodeMsgEl.innerText = `✅ Coupon ${walkinAppliedPromo.code} applied! Discount deducted: -₹${promoDiscount}.`; }
        } else {
            if (wkCodeMsgEl) { wkCodeMsgEl.style.color = "#b45309"; wkCodeMsgEl.innerText = `ℹ️ Coupon ${walkinAppliedPromo.code} active (add tests to apply discount).`; }
        }
    }

    if (breakupBox) {
        breakupBox.innerHTML = `
            <div style="display:flex; justify-content:space-between;"><span>Subtotal (${isVipOrder ? "VIP Rate" : (isCamp ? "Camp Rate" : "Basic Rate")}):</span><strong>₹${subtotal}</strong></div>
            ${campDiscount > 0 ? `<div style="display:flex; justify-content:space-between; color:#047857;"><span>Camp Rate Savings (vs Basic):</span><strong>₹${campDiscount}</strong></div>` : ""}
            ${vipDiscount > 0 ? `<div style="display:flex; justify-content:space-between; color:#b45309;"><span>VIP Rate Savings (vs Basic):</span><strong>₹${vipDiscount}</strong></div>` : ""}
            <div style="display:flex; justify-content:space-between;"><span>Collection Charge:</span><strong>${collCharge > 0 ? "₹" + collCharge : (clubbedOrder ? "FREE (Clubbed #" + escapeHtml(clubbedOrder.order_id) + ")" : "FREE")}</strong></div>
            ${walletUsed > 0 ? `<div style="display:flex; justify-content:space-between; color:#059669;"><span>Wallet Discount:</span><strong>-₹${walletUsed}</strong></div>` : ""}
            ${promoDiscount > 0 ? `<div style="display:flex; justify-content:space-between; color:#6d28d9;"><span>Promo (${escapeHtml(walkinAppliedPromo.code)}):</span><strong>-₹${promoDiscount}</strong></div>` : ""}
            ${refDiscount > 0 ? `<div style="display:flex; justify-content:space-between; color:#6d28d9;"><span>Referral (${escapeHtml(walkinAppliedRef.code)}):</span><strong>-₹${refDiscount}</strong></div>` : ""}
            ${manualDisc > 0 ? `<div style="display:flex; justify-content:space-between; color:#6d28d9;"><span>Manual Discount:</span><strong>-₹${manualDisc}</strong></div>` : ""}
            ${promoMinHint}
            ${refMinHint}
        `;
    }

    document.getElementById("wkFinalTotal").innerText = finalTotal;
}

async function submitWalkinBooking() {
    if (!canManageSampleCollection()) return;
    const name = document.getElementById("wkName").value.trim();
    const mobile = document.getElementById("wkMobile").value.trim().replace(/\D/g, "");
    const dobInp = document.getElementById("wkDob");
    const daySel = document.getElementById("wkDobDay");
    const monthSel = document.getElementById("wkDobMonth");
    const yearSel = document.getElementById("wkDobYear");

    let dobVal = dobInp ? dobInp.value.trim() : "";
    if (!dobVal && daySel && monthSel && yearSel && daySel.value && monthSel.value && yearSel.value) {
        dobVal = `${yearSel.value}-${monthSel.value}-${daySel.value}`;
        if (dobInp) dobInp.value = dobVal;
    }

    const inY = Math.max(0, parseInt(document.getElementById("wkAgeYears")?.value || "0", 10) || 0);
    const inM = Math.max(0, parseInt(document.getElementById("wkAgeMonths")?.value || "0", 10) || 0);
    const inD = Math.max(0, parseInt(document.getElementById("wkAgeDays")?.value || "0", 10) || 0);
    const hasDirectAge = (inY > 0 || inM > 0 || inD > 0);

    let ageNum = 0;
    let ageDisplay = "";
    if (dobVal) {
        const det = getAdminDetailedAgeFromDob(dobVal);
        if (!det) return showMsg("Please enter a valid Date of Birth or Direct Age.", "Invalid DOB");
        ageNum = det.years;
        ageDisplay = det.label;
    } else if (hasDirectAge) {
        if (inY > 120 || inM > 11 || inD > 30) return showMsg("Please enter valid Age (Years 0–120, Months 0–11, Days 1–30).", "Invalid Age");
        ageNum = inY;
        ageDisplay = (inY === 0 && inM === 0)
            ? `${inD} ${inD === 1 ? "Day" : "Days"}`
            : (inY === 0 ? `${inM} ${inM === 1 ? "Month" : "Months"}` : `${inY} ${inY === 1 ? "Yr" : "Yrs"} ${inM} ${inM === 1 ? "Mo" : "Mos"}`);
    } else {
        return showMsg("Please enter either Date of Birth or Direct Age (any one is mandatory).", "DOB or Age Required");
    }

    const gender = document.getElementById("wkGender")?.value.trim() || "";
    const area = document.getElementById("wkArea")?.value.trim() || "";
    const addressLine = document.getElementById("wkAddressLine")?.value.trim() || "";
    const pincode = (document.getElementById("wkPincode")?.value || "124507").replace(/\D/g, "") || "124507";
    const email = document.getElementById("wkEmail").value.trim().toLowerCase();
    const source = document.getElementById("wkSource").value;
    const isCamp = source === "camp";
    const fulfillment = isCamp ? "center" : (document.getElementById("wkFulfillmentMode")?.value || "center");
    const collDate = document.getElementById("wkDateInput")?.value || getTodayIsoLocal();
    const collTime = document.getElementById("wkTimeSelect")?.value || "08:00 AM";
    const paySel = document.getElementById("wkPayStatus").value;

    if (!name || !gender || walkinSelectedItems.length === 0) {
        return showMsg("Please enter Patient Name, Gender, and add at least one test/package.", "Incomplete Booking");
    }
    if (fulfillment === "home" && (!addressLine && !area)) {
        return showMsg("Please enter Address / Sector for Home Sample Collection.", "Address Required");
    }
    const isPayOnlineNow = (paySel === "PAY_ONLINE_NOW");
    if (isPayOnlineNow && !/^[6-9]\d{9}$/.test(mobile)) {
        return showMsg("Please enter a valid 10-digit patient mobile number to start Cashfree Pay Now.", "Mobile Required");
    }

    renderWalkinSelected();
    const bill = walkinLastBillSummary;
    if (!bill) return;
    if (isPayOnlineNow && Number(bill.finalTotal || 0) < 1) {
        return showMsg("Payable amount must be at least ₹1 for Cashfree online payment. Select Pay Later / DUE instead.", "Amount Too Low");
    }

    const btn = document.getElementById("btnSaveWalkin");
    btn.disabled = true;
    btn.innerText = "Saving Booking...";

    try {
        const isNormalOnlineBooking = (source === "online");
        const prefix = isCamp ? "CMP-" : (isNormalOnlineBooking ? "ORD-" : "WLK-");
        const orderId = prefix + Date.now().toString().slice(-6);

        let linkedUid = walkinLinkedPatient ? walkinLinkedPatient.uid : "";
        let linkedUserId = walkinLinkedPatient ? (walkinLinkedPatient.user_id || generateCustomUserId(name, mobile)) : source.toUpperCase();
        if (!linkedUid && mobile.length === 10) {
            const matchedPat = allPatients.find(p => String(p.mobile || p.mobile_number || "").replace(/\D/g, "").slice(-10) === mobile);
            if (matchedPat) {
                linkedUid = matchedPat.uid || "";
                linkedUserId = matchedPat.user_id || linkedUserId;
            }
        }

        const totalLabCost = walkinSelectedItems.reduce((s, i) => s + Number(i.lab_cost || 0), 0);
        const isPaidNow = (paySel === "PAID_CASH" || paySel === "PAID_UPI");
        const payStatus = isPaidNow ? "PAID" : "DUE";
        const payMethod = paySel === "PAID_CASH" ? "Cash" : (paySel === "PAID_UPI" ? "UPI" : "Cash / UPI on Collection");
        const deskWaConsent = !!((source === "walkin" || source === "camp") && /^[6-9]\d{9}$/.test(mobile) && document.getElementById("wkWaConsentCb")?.checked);
        const campArea = isCamp ? (area || currentCampSettings.area_name || "Health Camp") : "";
        const finalAddress = isCamp
            ? `Health Camp (${campArea})`
            : (fulfillment === "center" ? BHAVYA_CENTRE_ADDRESS : ([addressLine, area].filter(Boolean).join(", ") || "Bahadurgarh"));
        const pricingTier = isCamp ? "camp" : (isWalkinLinkedMemberVip() ? "vip" : "basic");

        const itemsToSave = walkinSelectedItems.map(it => {
            const labs = Array.isArray(it.available_labs) && it.available_labs.length ? it.available_labs : getWalkinLabsForService(it, allCatalogServices);
            const chosen = labs.find(l => l.lab_id === it.selected_lab_id) || labs[0];
            return {
                service_id: it.service_id,
                service_name: it.service_name,
                price: Number(it.price || 0),
                basic_price: Number(it.basic_price || 0),
                vip_price: Number(it.vip_price || 0),
                camp_price: Number(it.camp_price || 0),
                mrp_price: Number(it.mrp_price || 0),
                qty: 1,
                service_type: it.service_type || "pathology",
                fasting: String(it.fasting || "").trim(),
                reporting_time: String(it.reporting_time || "").trim(),
                selected_lab_id: (chosen && chosen.lab_id) || it.selected_lab_id || "BHAVYA_DIAGNOSTICS",
                selected_lab_name: (chosen && chosen.lab_name) || it.selected_lab_name || "Bhavya Diagnostics",
                selected_lab_label: (chosen && chosen.raw_label) || it.selected_lab_label || it.selected_lab_name || "Bhavya Diagnostics",
                fulfillment: fulfillment,
                lab_cost: Number(it.lab_cost || 0)
            };
        });
        const { labSlots, labIdSummary } = buildWalkinBookingLabPayload(itemsToSave, collDate, collTime);

        const wkSampleState = wkResolveNewBookingSampleState(
            isNormalOnlineBooking,
            document.getElementById("wkSampleStatus")?.value,
            document.getElementById("wkCollectorName")?.value,
            currentStaff,
            firebase.firestore.FieldValue.serverTimestamp(),
            typeof getSafeCollectorDisplayName === "function" ? getSafeCollectorDisplayName : null
        );
        const initialStatus = wkSampleState.initialStatus; // Walk-in, Camp & Online Desk entries start as Confirmed

        await db.collection("bookings").doc(orderId).set({
            order_id: orderId,
            uid: linkedUid,
            user_id: linkedUserId,
            booking_source: source,
            booked_by_admin: true,
            booked_by_staff: currentStaff.email,
            booked_by_staff_name: currentStaff.name || currentStaff.email,
            booked_by_staff_role: currentStaff.role || "",
            pricing_tier: pricingTier,
            camp_area: campArea,
            ...(isCamp && document.getElementById("wkCampPartnerSelect")?.value ? {
                camp_partner_uid: String(document.getElementById("wkCampPartnerSelect").value).trim(),
                camp_partner_name: String(document.getElementById("wkCampPartnerSelect").selectedOptions?.[0]?.dataset?.name || "").trim(),
                camp_comm_rate: 5,
                camp_comm_credited: false
            } : {}),
            patient_name: name,
            patient_dob: dobVal,
            patient_age: ageNum,
            patient_age_display: ageDisplay,
            patient_gender: gender,
            selected_member_id: walkinLinkedMemberObj ? (walkinLinkedMemberObj.id || "") : "",
            mobile: mobile,
            email: email,
            selected_address_id: walkinLinkedAddressObj ? (walkinLinkedAddressObj.id || "") : "",
            area: area,
            address: finalAddress,
            city: "bahadurgarh",
            pincode: pincode,
            is_clubbed_visit: bill.isClubbedVisit,
            clubbed_with_order_id: bill.clubbedOrderId,
            cart_items: itemsToSave,
            lab_id: labIdSummary,
            lab_slots: labSlots,
            fulfillment: fulfillment,
            collection_date: collDate,
            collection_time: collTime,
            slot: `${collDate} ${collTime}`,
            total_mrp: bill.totalMrp,
            total_basic: bill.totalBasic,
            subtotal: bill.subtotal,
            collection_charge: bill.collCharge,
            mrp_discount: bill.mrpDiscount,
            vip_discount: bill.vipDiscount,
            camp_discount: bill.campDiscount || 0,
            free_collection_discount: bill.freeCollDisc,
            wallet_used: 0,
            wallet_discount: 0,
            promo_code: walkinAppliedPromo ? walkinAppliedPromo.code : "",
            promo_discount: bill.promoDiscount,
            referral_code: "",
            referral_code_used: "",
            referrer_uid: "",
            referrer_user_id: "",
            referral_discount: 0,
            referral_bonus_amount: 0,
            referral_bonus_credited: false,
            manual_discount: bill.manualDisc,
            total_discount: bill.mrpDiscount + bill.vipDiscount + (bill.campDiscount || 0) + bill.freeCollDisc + bill.promoDiscount + bill.refDiscount + bill.manualDisc,
            final_total: bill.finalTotal + bill.walletUsed,
            lab_cost: totalLabCost,
            payment_status: payStatus,
            payment_method: payMethod,
            ...(deskWaConsent ? {
                whatsapp_updates_requested: true,
                whatsapp_consent_source: isCamp ? "camp_desk" : "walkin_desk",
                whatsapp_consent_by: currentStaff.email || "",
                whatsapp_consent_at: firebase.firestore.FieldValue.serverTimestamp()
            } : {}),
            ...(isPaidNow ? {
                wa_payment_at: firebase.firestore.FieldValue.serverTimestamp(),
                wa_payment_mode: paySel === "PAID_CASH" ? "Cash" : "UPI",
                ...(Number(bill.walletUsed || 0) > 0 ? {} : { wa_payment_amount: bill.finalTotal })
            } : {}),
            status: initialStatus,
            sample_collected_by: wkSampleState.sample_collected_by,
            confirmed_by: currentStaff.email || "",
            confirmed_at: firebase.firestore.FieldValue.serverTimestamp(),
            ...wkSampleState.extraFields,
            hard_copy_requested: !!document.getElementById("wkHardCopyCb")?.checked,
            hard_copy_mode: document.getElementById("wkHardCopyCb")?.checked ? (document.getElementById("wkHardCopyMode")?.value || "home") : "",
            hard_copy_status: document.getElementById("wkHardCopyCb")?.checked ? "Requested" : "",
            report_url: "",
            created_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        if (linkedUid && walkinAppliedRef.code) {
            await db.collection("patients").doc(linkedUid).set({ referral_code_used: true }, { merge: true }).catch(() => {});
        }
        if (linkedUid && bill.walletUsed > 0) {
            try {
                const wRes = await bhavyaCallWalletOps({
                    action: "apply_booking_wallet",
                    orderId,
                    requestedAmount: bill.walletUsed
                });
                if (wRes.walletUsed > 0) {
                    showAdminToast(`Wallet ₹${wRes.walletUsed} applied securely (Net: ₹${wRes.finalTotal})`, "success");
                }
            } catch (wErr) {
                showAdminToast("Booking saved, wallet debit needs check: " + wErr.message, "error");
            }
        }

        if (walkinAppliedPromo && walkinAppliedPromo.code) {
            db.collection("promo_codes").doc(walkinAppliedPromo.code).update({
                used_count: firebase.firestore.FieldValue.increment(1)
            }).catch(() => {});
        }

        if (linkedUid || mobile.length === 10) {
            queuePushNotification({
                uid: linkedUid,
                mobile: mobile,
                title: `Booking Confirmed (#${orderId})`,
                body: `Hi ${name}, your booking for ₹${bill.finalTotal} (${collDate} ${collTime}) is confirmed.`,
                url: "/patient_dashboard/patient_dashboard.html",
                type: "booking"
            });
        }

        if (email && email.includes("@")) {
            sendAutoEmail({
                type: "booking",
                to: email,
                subject: `Booking Confirmed (#${orderId}) - Bhavya Diagnostics`,
                html: `<p>Dear <b>${escapeHtml(name)}</b>,</p>
                       <p>Your diagnostic booking <b>#${escapeHtml(orderId)}</b> is confirmed for <b>${escapeHtml(collDate)} at ${escapeHtml(collTime)}</b>.</p>
                       <p><b>Total Payable:</b> ₹${bill.finalTotal} (${escapeHtml(payStatus)})</p>
                       <p style="font-size:12px;color:#64748b;">Bhavya Diagnostics Bahadurgarh • Helpline: 89501 12467</p>`
            });
        }

        closeAllModals();
        if (typeof switchMainTab === "function") switchMainTab(isCamp ? "camp" : (isNormalOnlineBooking ? "bookings" : "walkin"));
        showAdminToast(`✅ Booking #${orderId} saved!`, "success");
        if (initialStatus === "Confirmed") void waV7AAutoConfirm(orderId);
        if (isPayOnlineNow) {
            const fallbackRow = {
                order_id: orderId, docId: orderId, patient_name: name, mobile,
                booking_source: source, payment_status: "DUE", status: initialStatus,
                final_total: bill.finalTotal
            };
            setTimeout(() => { void v8m12StartStaffPay(orderId, fallbackRow); }, 250);
        } else if (isPaidNow && /^[6-9]\d{9}$/.test(mobile) && (linkedUid || deskWaConsent)) {
            void waV7BAutoUpdate(orderId, "payment_confirmed");
        }
    } catch (err) {
        showMsg("Error saving booking: " + err.message, "Error");
    } finally {
        btn.disabled = false;
        if (typeof syncWalkinPayBtnLabel === "function") syncWalkinPayBtnLabel(); else btn.innerHTML = '<i class="fas fa-check"></i> Confirm &amp; Save Booking';
    }
}

// =======================================================
// 8. TRIPLE PROTECTION RE-TEST REQUESTS
// =======================================================
function renderRetestsTable() {
    const tbody = document.getElementById("retestsTableBody");
    const badge = document.getElementById("retestCountBadge");

    const isPendingSt = (s) => {
        const low = String(s || "pending").toLowerCase();
        return low === "pending" || low === "pending_call_proof";
    };
    const pendingCount = allRetestRequests.filter(r => isPendingSt(r.status)).length;
    if (badge) {
        badge.innerText = pendingCount;
        badge.style.display = pendingCount > 0 ? "inline-block" : "none";
    }

    if (!tbody) return;
    const filter = (document.getElementById("retestStatusFilter")?.value || "ALL").toLowerCase();
    const list = allRetestRequests.filter(r => {
        if (filter === "all") return true;
        if (filter === "pending") return isPendingSt(r.status);
        return String(r.status || "pending").toLowerCase() === filter;
    });

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-row-cell" style="text-align:center; padding:26px; color:#64748b;">No re-test requests found.</td></tr>`;
        return;
    }

    const isSuper = currentStaff && currentStaff.role === "super_admin";

    tbody.innerHTML = list.map(r => {
        const st = String(r.status || "Pending").toLowerCase();
        const isPend = isPendingSt(st);
        const bCls = st === "completed" ? "b-completed" : (st === "rejected" ? "b-cancelled" : (st === "approved" ? "b-confirmed" : "b-pending"));

        let rxViewHtml = r.rx_mandatory_applied === false
            ? `<span class="badge b-completed" style="font-size:10px;">Direct (&lt; ₹500 • No Rx)</span>`
            : `<span style="color:#94a3b8; font-size:11px;">No Rx attached</span>`;
        if (r.doctor_rx_url) {
            rxViewHtml = `<a href="${escapeHtml(r.doctor_rx_url)}" target="_blank" rel="noopener noreferrer" class="btn-act btn-gray" style="margin-bottom:4px;"><i class="fas fa-file-prescription"></i> View Doctor Rx</a>`;
        } else if (r.doctor_rx_base64) {
            rxViewHtml = `<button class="btn-act btn-gray" style="margin-bottom:4px;" onclick="viewRetestRxBase64('${escapeHtml(r.docId)}')"><i class="fas fa-image"></i> View Doctor Rx</button>`;
        }

        const totalVal = Number(r.selected_total_value || 0);
        const valPill = totalVal > 0
            ? `<div style="margin-top:4px;"><span class="badge ${totalVal >= 500 ? "b-pending" : "b-completed"}" style="font-size:10px;">Value: ₹${totalVal.toLocaleString("en-IN")}${r.same_sample_only ? " • Same Sample" : ""}</span></div>`
            : "";

        const cleanWa = String(r.mobile || "").replace(/\D/g, "").slice(-10);
        const callBtn = cleanWa.length === 10
            ? ` <a href="tel:${cleanWa}" style="color:#059669; font-weight:800; text-decoration:none; margin-left:6px;"><i class="fas fa-phone-alt"></i> Call</a>`
            : "";

        let retestPdfHtml = "";
        let waRetestBtn = "";
        if (r.retest_report_url) {
            const waTxt = `Namaste ${r.patient_name || "Patient"}, your Triple Protection Verified Re-test Report for ${r.test_name || "Test"} (Order #${r.order_id}) is ready.\n\nDownload PDF: ${r.retest_report_url}\n\nBhavya Diagnostics Bahadurgarh (89501 12467)`;
            retestPdfHtml = `<div style="margin-top:5px;"><a href="${escapeHtml(r.retest_report_url)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary); font-weight:800; font-size:12px; text-decoration:none;"><i class="fas fa-file-pdf"></i> View Re-test PDF</a></div>`;
            if (cleanWa.length === 10) {
                waRetestBtn = `<a href="https://wa.me/91${cleanWa}?text=${encodeURIComponent(waTxt)}" target="_blank" rel="noopener noreferrer" class="btn-act btn-wa"><i class="fab fa-whatsapp"></i> WhatsApp PDF</a>`;
            }
        }

        let btns = [];
        if (isSuper) {
            if (isPend) {
                btns.push(`<button class="btn-act btn-blue" onclick="updateRetestStatus('${escapeHtml(r.docId)}', 'Approved')">Approve</button>`);
            }
            if (st !== "rejected") {
                btns.push(`<button class="btn-act btn-green" onclick="openRetestReportModal('${escapeHtml(r.docId)}')"><i class="fas fa-upload"></i> Upload Re-test PDF</button>`);
            }
            if (isPend || st === "approved") {
                btns.push(`<button class="btn-act btn-red" onclick="updateRetestStatus('${escapeHtml(r.docId)}', 'Rejected')">Reject</button>`);
            }
        } else {
            btns.push(`<span style="font-size:11px; color:#64748b; font-weight:800;"><i class="fas fa-lock"></i> Super Admin Only</span>`);
        }
        if (waRetestBtn) btns.push(waRetestBtn);

        return `
        <tr>
            <td data-label="Order & Date"><strong>#${escapeHtml(r.order_id || "-")}</strong><br><small style="color:#64748b;">${formatDateDisplay(r.created_at)}</small></td>
            <td data-label="Patient"><strong>${escapeHtml(r.patient_name || "Patient")}</strong><br><small>📞 ${escapeHtml(r.mobile || "-")}${callBtn}</small></td>
            <td data-label="Doubtful Test"><strong>${escapeHtml(r.test_name || "-")}</strong>${valPill}</td>
            <td data-label="Doctor Rx & Reason">${rxViewHtml}<br><small style="color:#475569;">${escapeHtml(r.reason || "-")}</small></td>
            <td data-label="Status & Re-test PDF">
                <span class="badge ${bCls}">${escapeHtml(r.status || "Pending")}</span>
                ${r.admin_remarks ? `<br><small style="color:#64748b;"><b>Remarks:</b> ${escapeHtml(r.admin_remarks)}</small>` : ""}
                ${retestPdfHtml}
            </td>
            <td data-label="Actions"><div class="actions-wrap">${btns.join("") || '<small style="color:#94a3b8;">Done</small>'}</div></td>
        </tr>`;
    }).join("");
}

function viewRetestRxBase64(docId) {
    const r = allRetestRequests.find(x => x.docId === docId);
    if (!r || !r.doctor_rx_base64 || !String(r.doctor_rx_base64).startsWith("data:image/")) return;
    const win = window.open("");
    if (win) {
        const img = win.document.createElement("img");
        img.src = r.doctor_rx_base64;
        img.style.maxWidth = "100%";
        win.document.body.appendChild(img);
    }
}

async function updateRetestStatus(docId, newStatus) {
    if (!currentStaff || currentStaff.role !== "super_admin") return showMsg("Only Super Admin can approve or reject re-check requests.", "Super Admin Only");
    const req = allRetestRequests.find(r => r.docId === docId);
    if (!req) return;

    const promptText = newStatus === "Rejected"
        ? "Enter Rejection Reason (Mandatory — patient will see this exact reason on their dashboard):"
        : "Enter approval / sample collection instructions for patient (visible on dashboard):";

    const remarks = prompt(promptText);
    if (remarks === null) return;

    if (newStatus === "Rejected" && !remarks.trim()) {
        return showMsg("Please enter a clear rejection reason so the patient can see it on their dashboard.", "Reason Required");
    }

    await db.collection("retest_requests").doc(docId).update({
        status: newStatus,
        admin_remarks: remarks.trim(),
        handled_by: currentStaff.name,
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    });

    if (req.order_id) {
        db.collection("bookings").doc(req.order_id).set({ retest_status: newStatus }, { merge: true }).catch(() => {});
    }

    if (req.email && req.email.includes("@")) {
        await sendAutoEmail({
            type: "report",
            to: req.email,
            subject: `Triple Protection Re-test Update (#${req.order_id}) - ${newStatus}`,
            html: `<p>Dear <b>${escapeHtml(req.patient_name || "Patient")}</b>,</p>
                   <p>Your Triple Protection re-test request for <b>${escapeHtml(req.test_name || "")}</b> (Order #${escapeHtml(req.order_id || "")}) status is now: <b>${escapeHtml(newStatus)}</b>.</p>
                   ${remarks.trim() ? `<p><b>Remarks / Reason:</b> ${escapeHtml(remarks.trim())}</p>` : ""}
                   <p style="font-size:12px;color:#64748b;">Bhavya Diagnostics Bahadurgarh • Helpline: 89501 12467</p>`
        });
    }

    queuePushNotification({
        uid: req.uid || "",
        mobile: req.mobile || "",
        title: `Re-test Request ${newStatus} (#${req.order_id})`,
        body: remarks.trim() || `Your Triple Protection re-test for ${req.test_name || "test"} is ${newStatus}.`,
        url: "/patient_dashboard/patient_dashboard.html",
        type: "report"
    });

    showAdminToast(`Re-test marked ${newStatus}`, newStatus === "Rejected" ? "error" : "success");
}

function openRetestReportModal(docId) {
    if (!currentStaff || currentStaff.role !== "super_admin") return showMsg("Only Super Admin can upload re-test reports.", "Super Admin Only");
    const r = allRetestRequests.find(x => x.docId === docId);
    if (!r) return;
    document.getElementById("rtUpDocId").value = docId;
    document.getElementById("rtUpOrderId").innerText = "#" + (r.order_id || "-");
    document.getElementById("rtUpPatientName").innerText = r.patient_name || "Patient";
    document.getElementById("rtUpTestName").innerText = r.test_name || "-";
    document.getElementById("rtUpPdfFile").value = "";
    document.getElementById("rtUpExternalUrl").value = r.retest_report_url || "";
    document.getElementById("rtUpRemarks").value = r.admin_remarks || "Re-tested and verified under Triple Protection.";
    document.getElementById("retestReportModal").classList.add("active");
}

async function submitRetestReport() {
    if (!currentStaff || currentStaff.role !== "super_admin") return showMsg("Only Super Admin can complete re-test requests.", "Super Admin Only");
    const docId = document.getElementById("rtUpDocId").value;
    const req = allRetestRequests.find(x => x.docId === docId);
    if (!req) return;

    const fileInput = document.getElementById("rtUpPdfFile");
    let pdfUrl = document.getElementById("rtUpExternalUrl").value.trim();
    const remarks = document.getElementById("rtUpRemarks").value.trim();

    if ((!fileInput.files || fileInput.files.length === 0) && !pdfUrl) {
        return showMsg("Please select a Re-test Report PDF file or paste a report link.", "Report Required");
    }

    const btn = document.getElementById("btnSubmitRetestPdf");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Uploading & Sending...';

    try {
        if (fileInput.files && fileInput.files.length > 0) {
            if (!storage) throw new Error("Storage unavailable.");
            const file = fileInput.files[0];
            const safeName = `retest_${req.order_id}_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
            const snap = await storage.ref().child(`reports/${safeName}`).put(file);
            pdfUrl = await snap.ref.getDownloadURL();
        }

        await db.collection("retest_requests").doc(docId).update({
            status: "Completed",
            retest_report_url: pdfUrl,
            admin_remarks: remarks,
            completed_by: currentStaff.name,
            completed_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        if (req.order_id) {
            await db.collection("bookings").doc(req.order_id).set({
                retest_status: "Completed",
                retest_report_url: pdfUrl,
                retest_completed_at: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
        }

        if (req.email && req.email.includes("@")) {
            await sendAutoEmail({
                type: "report",
                replyTo: "report@bhavyadiagnostics.com",
                to: req.email,
                subject: `Verified Re-test Report Ready (#${req.order_id}) - Bhavya Diagnostics`,
                html: `<div style="font-family:Arial,sans-serif;max-width:580px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                        <div style="background:#0056b3;color:white;padding:18px 22px;">
                            <h2 style="margin:0;font-size:19px;">Triple Protection — Verified Re-test Report</h2>
                            <p style="margin:4px 0 0;font-size:13px;">Order ID: <b>#${escapeHtml(req.order_id)}</b></p>
                        </div>
                        <div style="padding:20px 22px;color:#1e293b;">
                            <p>Dear <b>${escapeHtml(req.patient_name || "Patient")}</b>,</p>
                            <p>Your verified re-test report for <b>${escapeHtml(req.test_name || "Test")}</b> is ready.</p>
                            <p style="margin:18px 0;"><a href="${escapeHtml(pdfUrl)}" style="background:#2563eb;color:white;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold;display:inline-block;">📄 Download Verified Re-test PDF</a></p>
                            ${remarks ? `<p style="background:#f8fafc;padding:10px;border-radius:8px;font-size:13px;"><b>Lab Remarks:</b> ${escapeHtml(remarks)}</p>` : ""}
                            <p style="font-size:12px;color:#64748b;">Bhavya Diagnostics Bahadurgarh • Helpline: 89501 12467</p>
                        </div>
                       </div>`
            });
        }

        queuePushNotification({
            uid: req.uid || "",
            mobile: req.mobile || "",
            title: `🛡️ Verified Re-test Report Ready (#${req.order_id})`,
            body: `Your Triple Protection re-test PDF for ${req.test_name || "Test"} is ready to download.`,
            url: "/patient_dashboard/patient_dashboard.html",
            type: "report"
        });

        closeAllModals();
        showAdminToast("✅ Verified Re-test Report uploaded & notified!", "success");
    } catch (err) {
        showMsg("Error uploading re-test PDF: " + err.message, "Upload Failed");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-paper-plane"></i> Upload Re-test PDF &amp; Email Patient';
    }
}

// =======================================================
// 9. VIP APPLICATIONS (6M), ADD NEW VIP MEMBER (₹1,800),
//    VIP EDIT REQUESTS, REJECT NOTIFICATIONS & ALL PATIENTS
// =======================================================
function switchPatientSubTab(sub) {
    ["vip", "vipedits", "allpatients"].forEach(k => {
        const tabBtn = document.getElementById(`subtab-${k}`);
        const panel = document.getElementById(`subpanel-${k}`);
        if (tabBtn) tabBtn.classList.toggle("active", k === sub);
        if (panel) panel.style.display = k === sub ? "block" : "none";
    });
    if (sub === "vipedits") renderVipEditRequestsTable();
}

function buildBenefitBadgesHtml(entitlements) {
    const ent = getVipEntitlements(entitlements);
    const pills = [];
    if (ent.discount_enabled) pills.push(`<span style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; font-size:9.5px; font-weight:800; padding:2px 6px; border-radius:999px;">VIP Discount</span>`);
    if (ent.include_blood_pkg) pills.push(`<span style="background:#dcfce7; color:#065f46; border:1px solid #86efac; font-size:9.5px; font-weight:800; padding:2px 6px; border-radius:999px;">Blood Pkg</span>`);
    if (ent.include_ecg_pft_pkg) pills.push(`<span style="background:#fef3c7; color:#92400e; border:1px solid #fde68a; font-size:9.5px; font-weight:800; padding:2px 6px; border-radius:999px;">ECG+PFT</span>`);
    if (!ent.include_blood_pkg && !ent.include_ecg_pft_pkg) {
        return `<span style="background:#e0e7ff; color:#3730a3; border:1px solid #c7d2fe; font-size:9.5px; font-weight:800; padding:2px 7px; border-radius:999px;">Discount-Only VIP</span>`;
    }
    return pills.join(" ");
}

function renderVipTable() {
    const tbody = document.getElementById("vipTableBody");
    if (!tbody) return;

    const filter = document.getElementById("vipStatusFilter").value.toLowerCase();
    const list = allVipRequests.filter(v => filter === "all" || String(v.status || "pending").toLowerCase() === filter);

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-row-cell" style="text-align:center; padding:24px; color:#64748b;">No VIP applications found.</td></tr>`;
        return;
    }

    tbody.innerHTML = list.map(v => {
        const st = String(v.status || "pending").toLowerCase();
        const badge = st === "active"
            ? `<span class="badge b-completed">Active (6M)</span>`
            : (st === "expired"
                ? `<span class="badge b-cancelled" style="background:#f1f5f9; color:#475569;">Expired (6M)</span>`
                : (st === "refunded" ? `<span class="badge b-cancelled">Refunded</span>` : (st === "rejected" ? `<span class="badge b-cancelled">Rejected</span>` : `<span class="badge b-pending">Pending</span>`)));

        const members = Array.isArray(v.members) ? v.members.join(", ") : (v.patient_name || "-");
        const mCount = Number(v.member_count || (Array.isArray(v.members) ? v.members.length : 1));
        const ssHtml = v.payment_screenshot ? `<button class="btn-act btn-gray" onclick="viewBase64Image('${escapeHtml(v.uid)}')"><i class="fas fa-image"></i> View SS</button>` : "";
        const validity = (v.start_date && v.end_date) ? `${v.start_date} to ${v.end_date}` : "Not Started";

        const ent = getVipEntitlements(v);
        const b2bVal = v.vip_b2b_cost !== undefined ? Number(v.vip_b2b_cost) : computeVipB2bCost(mCount, ent.include_blood_pkg);
        const benefitPills = buildBenefitBadgesHtml(v);

        const campTag = v.camp_mode_applied ? `<br><span class="badge b-sample" style="margin-top:4px;">CAMP</span>` : "";
        const centerOnlyBadge = v.fulfillment_mode === "center_only"
            ? `<br><span class="badge-center-only"><i class="fas fa-hospital"></i> Center Visit Only</span>`
            : "";

        let actBtn = "";
        if (st === "pending") {
            actBtn = `<button class="btn-act btn-blue btn-full" onclick="openVipReviewModal('${escapeHtml(v.uid)}')">Review / Edit / Approve</button>`;
        } else if (st === "active") {
            actBtn = `
                <button class="btn-act btn-gold" onclick="openDirectVipModal('${escapeHtml(v.uid)}')"><i class="fas fa-edit"></i> Edit VIP</button>
                <button class="btn-act btn-red" onclick="openVipReviewModal('${escapeHtml(v.uid)}')">Revoke</button>`;
        } else if (st === "expired") {
            actBtn = `<small style="color:#64748b;">Auto-converted to Basic</small><br><button class="btn-act btn-gold" style="margin-top:4px;" onclick="openDirectVipModal('${escapeHtml(v.uid)}')"><i class="fas fa-redo"></i> Renew VIP (6M)</button>`;
        } else {
            actBtn = `<small style="color:#64748b;">${escapeHtml(v.admin_remarks || (st === "refunded" ? "Refunded" : "Rejected"))}</small><br><button class="btn-act btn-gold" style="margin-top:4px;" onclick="openDirectVipModal('${escapeHtml(v.uid)}')">Grant VIP</button>`;
        }
        actBtn += v8m11RefundActionHtml("vip_new", v.uid, v);

        const codeInfo = v.promo_code_used
            ? `Promo: <b>${escapeHtml(v.promo_code_used)}</b>`
            : "None";

        return `
        <tr>
            <td data-label="User ID & Mode"><strong>${escapeHtml(v.user_id || v.uid.slice(0, 8))}</strong>${campTag}${centerOnlyBadge}</td>
            <td data-label="Applicant, Members & Benefits">
                <strong>${escapeHtml(v.patient_name || "-")}</strong> <span class="badge b-confirmed">${mCount}M</span>
                <br><small><b>Members:</b> ${escapeHtml(members)}</small>
                <div style="margin-top:5px; display:flex; flex-wrap:wrap; gap:4px;">${benefitPills}</div>
            </td>
            <td data-label="Promo Code"><small>${codeInfo}</small></td>
            <td data-label="Payment"><strong>${escapeHtml(v.payment_mode_label || String(v.payment_mode || "online").toUpperCase())}</strong><br>${bhvVipPayBadge(v)}<br><small>UTR: ${escapeHtml(v.payment_id || "-")}</small><br>${ssHtml}</td>
            <td data-label="Amount & B2B Cost">
                <strong style="color:var(--success); font-size:15px;">₹${Number(v.amount_paid || 0)}</strong>
                <br><small style="color:#b45309; font-weight:800;">VIP B2B Cost: ₹${b2bVal}</small>
            </td>
            <td data-label="Status & Validity">${badge}<br><small style="color:#64748b;">${escapeHtml(validity)}</small></td>
            <td data-label="Action"><div class="actions-wrap">${actBtn}</div></td>
        </tr>`;
    }).join("");
}

function viewVipEditScreenshot(docId) {
    const req = allVipEditRequests.find(r => r.docId === docId);
    if (!req || !req.payment_screenshot || !String(req.payment_screenshot).startsWith("data:image/")) return;
    const win = window.open("");
    if (win) {
        const img = win.document.createElement("img");
        img.src = req.payment_screenshot;
        img.style.maxWidth = "100%";
        win.document.body.appendChild(img);
    }
}

function renderVipEditRequestsTable() {
    const tbody = document.getElementById("vipEditRequestsBody");
    const mainBadge = document.getElementById("vipEditMainBadge");
    const subBadge = document.getElementById("vipEditCountBadge");

    const pendingCount = allVipEditRequests.filter(r => String(r.status || "pending").toLowerCase() === "pending").length;
    [mainBadge, subBadge].forEach(el => {
        if (!el) return;
        el.innerText = pendingCount;
        el.style.display = pendingCount > 0 ? "inline-block" : "none";
    });

    if (!tbody) return;

    const search = (document.getElementById("vipEditSearchInput")?.value || "").toLowerCase().trim();
    const statusFilter = (document.getElementById("vipEditStatusFilter")?.value || "ALL").toLowerCase();

    const filtered = allVipEditRequests.filter(r => {
        const st = String(r.status || "pending").toLowerCase();
        if (statusFilter !== "all" && st !== statusFilter) return false;
        if (search) {
            const hay = `${r.user_id || ""} ${r.patient_name || ""} ${r.mobile || ""} ${r.old_name || ""} ${r.new_name || ""} ${r.reason || ""} ${r.request_type || ""}`.toLowerCase();
            if (!hay.includes(search)) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-row-cell" style="text-align:center; padding:26px; color:#64748b;">No VIP member edit or add-member requests found.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(r => {
        const isAddNew = String(r.request_type || "").toLowerCase() === "add_vip_member";
        const st = String(r.status || "pending").toLowerCase();
        const badgeCls = st === "approved" ? "b-completed" : ((st === "rejected" || st === "refunded") ? "b-cancelled" : "b-pending");
        const stLabel = st === "approved" ? (isAddNew ? "Approved & Added ✓" : "Accepted & Applied") : (st === "refunded" ? "Refunded" : (st === "rejected" ? "Rejected" : "Pending"));

        const cleanMob = String(r.mobile || "").replace(/\D/g, "").slice(-10);
        const callBtn = cleanMob.length === 10
            ? ` <a href="tel:${cleanMob}" style="color:#059669; font-weight:800; text-decoration:none; margin-left:6px;"><i class="fas fa-phone-alt"></i> Call</a>`
            : "";

        const oldMeta = [r.old_dob ? `DOB: ${formatShortDob(r.old_dob)}` : "", r.old_gender || ""].filter(Boolean).join(" • ") || "-";
        const newMeta = [r.new_dob ? `DOB: ${formatShortDob(r.new_dob)}` : "", r.new_gender || ""].filter(Boolean).join(" • ") || "Keep Existing";

        const typePill = isAddNew
            ? `<div style="margin-bottom:5px;"><span class="badge b-completed" style="background:#fef3c7; color:#92400e; border:1px solid #f59e0b;"><i class="fas fa-user-plus"></i> ADD NEW VIP MEMBER • ₹${Number(r.amount_paid || 1800)}</span></div>`
            : "";

        const ssBtn = (isAddNew && r.payment_screenshot)
            ? `<div style="margin-top:5px;"><button type="button" class="btn-act btn-gray" onclick="viewVipEditScreenshot('${escapeHtml(r.docId)}')"><i class="fas fa-image"></i> View Payment SS</button></div>`
            : "";

        const oldColHtml = isAddNew
            ? `<div style="background:#fffbeb; border:1px solid #fcd34d; border-radius:8px; padding:6px 9px; color:#92400e;">
                    <strong>Fee: ₹${Number(r.amount_paid || 1800)}</strong><br>
                    <small>${escapeHtml(r.payment_mode_label || r.payment_mode || "UPI")}${r.payment_utr ? ` • UTR: ${escapeHtml(r.payment_utr)}` : ""}</small>
                    ${ssBtn}
               </div>`
            : `<div style="background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:6px 9px; color:#991b1b;">
                    <strong>${escapeHtml(r.old_name || "-")}</strong><br>
                    <small>${escapeHtml(oldMeta)}</small>
               </div>`;

        const actionHtml = (st === "pending"
            ? `<button class="btn-act btn-green btn-full" onclick="openVipEditReviewModal('${escapeHtml(r.docId)}')"><i class="fas fa-check-double"></i> ${isAddNew ? "Review & Add Member" : "Review / Accept & Apply"}</button>`
            : `<small style="color:#64748b;">${escapeHtml(r.admin_remarks || (st === "approved" ? "Applied" : (st === "refunded" ? "Refunded" : "Rejected")))}</small>${r.handled_by ? `<br><small style="color:#94a3b8;">By: ${escapeHtml(r.handled_by)}</small>` : ""}`) + (isAddNew ? v8m11RefundActionHtml("vip_add", r.docId, r) : "");

        return `
        <tr>
            <td data-label="Date & User ID">${typePill}<strong>${escapeHtml(r.user_id || String(r.uid || "").slice(0, 8))}</strong><br><small style="color:#64748b;">${formatDateDisplay(r.created_at)}</small></td>
            <td data-label="Patient & Mobile"><strong>${escapeHtml(r.patient_name || r.old_name || "Patient")}</strong><br><small>📞 ${escapeHtml(r.mobile || "-")}${callBtn}</small></td>
            <td data-label="${isAddNew ? "Payment Proof" : "Current (Old)"}">${oldColHtml}</td>
            <td data-label="${isAddNew ? "New Member Details" : "Requested (New)"}">
                <div style="background:#ecfdf5; border:1px solid #6ee7b7; border-radius:8px; padding:6px 9px; color:#065f46;">
                    <strong>${escapeHtml(r.new_name || r.old_name || "-")}</strong><br>
                    <small>${escapeHtml(newMeta)}</small>
                </div>
            </td>
            <td data-label="Reason & Status">
                <span class="badge ${badgeCls}">${stLabel}</span>
                <div style="margin-top:4px; font-size:11.5px; color:#475569;">${escapeHtml(r.reason || "VIP Member Update")}</div>
            </td>
            <td data-label="Action"><div class="actions-wrap">${actionHtml}</div></td>
        </tr>`;
    }).join("");
}

function openVipEditReviewModal(docId) {
    if (!hasTabAccess("patients")) return;
    const req = allVipEditRequests.find(r => r.docId === docId);
    if (!req) return;

    const isAddNew = String(req.request_type || "").toLowerCase() === "add_vip_member";

    document.getElementById("verDocId").value = docId;
    document.getElementById("verPatientUid").value = req.uid || "";
    document.getElementById("verMemberId").value = req.member_id || "";
    document.getElementById("verAccountInfo").innerText = `${req.patient_name || req.old_name || "Patient"} (${req.user_id || req.uid || ""}) • ${req.mobile || "-"}`;

    if (isAddNew) {
        const ssImg = (req.payment_screenshot && String(req.payment_screenshot).startsWith("data:image/"))
            ? `<div style="margin-top:8px;"><img src="${req.payment_screenshot}" style="max-height:140px; border-radius:8px; border:1px solid #cbd5e1; display:block;"></div>`
            : "";
        document.getElementById("verOldSummary").innerHTML = `
            <div style="color:#92400e; font-weight:800;">+ ADD NEW MEMBER TO ACTIVE VIP PLAN</div>
            <div><strong>Fee:</strong> ₹${Number(req.amount_paid || 1800)}</div>
            <div><strong>Payment Mode:</strong> ${escapeHtml(req.payment_mode_label || req.payment_mode || "UPI")}</div>
            <div><strong>UTR / Ref:</strong> ${escapeHtml(req.payment_utr || "-")}</div>
            ${ssImg}
        `;
    } else {
        document.getElementById("verOldSummary").innerHTML = `
            <div><strong>Name:</strong> ${escapeHtml(req.old_name || "-")}</div>
            <div><strong>DOB:</strong> ${escapeHtml(req.old_dob ? formatShortDob(req.old_dob) : "-")}</div>
            <div><strong>Gender:</strong> ${escapeHtml(req.old_gender || "-")}</div>
        `;
    }

    document.getElementById("verNewSummary").innerHTML = `
        <div><strong>Name:</strong> ${escapeHtml(req.new_name || req.old_name || "-")}</div>
        <div><strong>DOB:</strong> ${escapeHtml(req.new_dob ? formatShortDob(req.new_dob) : (req.old_dob ? formatShortDob(req.old_dob) : "-"))}</div>
        <div><strong>Gender:</strong> ${escapeHtml(req.new_gender || req.old_gender || "-")}</div>
    `;

    document.getElementById("verPatientReasonTxt").innerText = req.reason || (isAddNew ? "Add new family member to active VIP plan" : "No reason provided");
    document.getElementById("verFinalName").value = req.new_name || req.old_name || "";
    const finalDobEl = document.getElementById("verFinalDob");
    if (finalDobEl) {
        finalDobEl.max = new Date().toISOString().split("T")[0];
        finalDobEl.value = req.new_dob || req.old_dob || "";
    }
    document.getElementById("verFinalGender").value = req.new_gender || req.old_gender || "";
    document.getElementById("verAdminRemarks").value = req.admin_remarks || "";

    const btnAcc = document.getElementById("btnAcceptApplyVipEdit");
    if (btnAcc) {
        btnAcc.innerHTML = isAddNew
            ? '<i class="fas fa-user-plus"></i> Approve &amp; Add Member to VIP'
            : '<i class="fas fa-check"></i> Accept &amp; Apply';
    }

    document.getElementById("vipEditReviewModal").classList.add("active");
}

async function processVipEditRequest(decision) {
    if (!hasTabAccess("patients")) return;
    const docId = document.getElementById("verDocId").value;
    const req = allVipEditRequests.find(r => r.docId === docId);
    if (!req) return;

    const isAddNew = String(req.request_type || "").toLowerCase() === "add_vip_member";
    const uid = document.getElementById("verPatientUid").value || req.uid || "";
    const targetMemberId = document.getElementById("verMemberId").value || req.member_id || "";
    const finalName = document.getElementById("verFinalName").value.trim();
    const finalDob = document.getElementById("verFinalDob").value.trim();
    const finalGender = document.getElementById("verFinalGender").value.trim();
    const remarks = document.getElementById("verAdminRemarks").value.trim();

    if (decision === "approved" && !finalName) {
        return showMsg("Please enter the Full Name before approving.", "Name Required");
    }
    if (decision === "rejected" && !remarks) {
        return showMsg("Please enter Admin Remarks explaining why this request was rejected.", "Remarks Required");
    }

    const btnAcc = document.getElementById("btnAcceptApplyVipEdit");
    const btnRej = document.getElementById("btnRejectVipEdit");
    btnAcc.disabled = true;
    btnRej.disabled = true;

    try {
        if (decision === "approved") {
            if (!uid) throw new Error("Patient UID missing in request.");

            const pRef = db.collection("patients").doc(uid);
            const pSnap = await pRef.get();
            if (!pSnap.exists) throw new Error("Patient record not found.");

            const pData = pSnap.data();

            if (isAddNew) {
                const detAge = finalDob ? getAdminDetailedAgeFromDob(finalDob) : null;
                const resolvedAge = detAge ? detAge.years : (req.new_age || "");
                const resolvedAgeDisplay = detAge ? detAge.label : (resolvedAge !== "" ? `${resolvedAge} Yrs` : "");
                const newMemId = `vip_mem_${Date.now()}`;

                const newMemObj = {
                    id: newMemId,
                    name: finalName,
                    dob: finalDob,
                    age: resolvedAge,
                    age_display: resolvedAgeDisplay,
                    gender: finalGender || req.new_gender || "",
                    is_vip_member: true,
                    vip_locked: true
                };

                let vipNames = Array.isArray(pData.vipMembers) ? [...pData.vipMembers] : [pData.name || pData.patient_name || "Primary"];
                if (!vipNames.some(n => String(n || "").trim().toLowerCase() === finalName.toLowerCase())) {
                    vipNames.push(finalName);
                }

                let savedList = Array.isArray(pData.saved_members) ? [...pData.saved_members] : [];
                const existingSavedIdx = savedList.findIndex(m => String(m.name || "").trim().toLowerCase() === finalName.toLowerCase());
                if (existingSavedIdx > -1) {
                    savedList[existingSavedIdx] = { ...savedList[existingSavedIdx], ...newMemObj, id: savedList[existingSavedIdx].id || newMemId };
                } else {
                    savedList.push(newMemObj);
                }

                const newCount = vipNames.length;
                const ent = getVipEntitlements(pData);
                const existingBloodClaimed = Array.isArray(pData.vip_blood_claimed_by) ? pData.vip_blood_claimed_by : [];
                const existingEcgClaimed = Array.isArray(pData.vip_ecg_pft_claimed_by) ? pData.vip_ecg_pft_claimed_by : [];
                const newBloodRem = ent.include_blood_pkg ? Math.max(0, newCount - existingBloodClaimed.length) : 0;
                const newEcgRem = ent.include_ecg_pft_pkg ? Math.max(0, newCount - existingEcgClaimed.length) : 0;

                const addedFee = Number(req.amount_paid || 1800);
                const addedB2b = ent.include_blood_pkg ? VIP_B2B_PER_MEMBER : 0;
                const prevB2b = pData.vip_b2b_cost !== undefined ? Number(pData.vip_b2b_cost) : computeVipB2bCost(Math.max(1, newCount - 1), ent.include_blood_pkg);
                const newB2bCost = prevB2b + addedB2b;

                const userId = pData.user_id || req.user_id || generateCustomUserId(vipNames[0], pData.mobile);
                const vd = { ...(pData.vip_details || {}) };
                vd.member_count = newCount;
                if (vipNames[0]) vd.member1_name = vipNames[0];
                if (vipNames[1]) { vd.member2_name = vipNames[1]; vd.member2_id = `${userId}_M2`; }
                if (vipNames[2]) { vd.member3_name = vipNames[2]; vd.member3_id = `${userId}_M3`; }
                const vipSavedOnly = savedList.filter(m => m.is_vip_member || m.vip_locked);
                vd.members_list = vipSavedOnly.map((m, idx) => ({ ...m, member_id: `${userId}_M${idx + 1}` }));

                await pRef.set({
                    saved_members: savedList,
                    vipMembers: vipNames,
                    vip_member_count: newCount,
                    vip_b2b_cost: newB2bCost,
                    vip_blood_pkg_remaining: newBloodRem,
                    vip_ecg_pft_pkg_remaining: newEcgRem,
                    vip_details: vd,
                    updated_at: firebase.firestore.FieldValue.serverTimestamp()
                }, { merge: true });

                pRef.collection("members").doc(newMemId).set({
                    ...newMemObj,
                    uid: uid,
                    updated_at: firebase.firestore.FieldValue.serverTimestamp()
                }, { merge: true }).catch(() => {});

                const vrRef = db.collection("vip_requests").doc(uid);
                const vrSnap = await vrRef.get().catch(() => null);
                if (vrSnap && vrSnap.exists) {
                    const prevPaid = Number(vrSnap.data().amount_paid || 0);
                    await vrRef.set({
                        members: vipNames,
                        members_details: vipSavedOnly,
                        member_count: newCount,
                        amount_paid: prevPaid + addedFee,
                        vip_b2b_cost: newB2bCost,
                        updated_at: firebase.firestore.FieldValue.serverTimestamp()
                    }, { merge: true }).catch(() => {});
                }

                await db.collection("vip_edit_requests").doc(docId).update({
                    status: "approved",
                    payment_status: "PAID",
                    amount_paid: Number(addedFee || 0),
                    applied_name: finalName,
                    applied_dob: finalDob,
                    applied_gender: finalGender,
                    admin_remarks: remarks || `Added to Active VIP Plan (+₹${addedFee})`,
                    handled_by: currentStaff.name,
                    handled_at: firebase.firestore.FieldValue.serverTimestamp()
                });
                void bhvTriggerVipCommission("vip_add", docId);

                const emailTo = req.email || pData.email || "";
                if (emailTo && emailTo.includes("@")) {
                    await sendAutoEmail({
                        type: "contact",
                        to: emailTo,
                        subject: `👑 ${finalName} Added to Your Active VIP Plan - Bhavya Diagnostics`,
                        html: `<p>Dear <b>${escapeHtml(pData.name || "VIP Member")}</b>,</p>
                               <p><b>${escapeHtml(finalName)}</b> has been approved and added to your Active Bhavya VIP Membership (${newCount} Members total, valid till ${escapeHtml(vd.end_date || "6 months")}).</p>
                               <p>Their complimentary Blood Package &amp; ECG/PFT/50+ BCA benefits and updated VIP ID Card are now live in your Dashboard!</p>`
                    });
                }

                queuePushNotification({
                    uid: uid,
                    mobile: req.mobile || pData.mobile || "",
                    title: `👑 ${finalName} Added to Your VIP Plan!`,
                    body: `${finalName} is now covered on your VIP ID Card along with VIP discounts & complimentary packages.`,
                    url: "/patient_dashboard/patient_dashboard.html",
                    type: "vip"
                });

                showAdminToast(`✅ ${finalName} added to Active VIP Plan (${newCount}M)!`, "success");
            } else {
                const oldName = String(req.old_name || "").trim();
                const oldNameLow = oldName.toLowerCase();

                let savedList = Array.isArray(pData.saved_members) ? [...pData.saved_members] : [];
                let matchedIdx = -1;
                if (targetMemberId) matchedIdx = savedList.findIndex(m => String(m.id || "") === String(targetMemberId));
                if (matchedIdx === -1 && oldNameLow) matchedIdx = savedList.findIndex(m => String(m.name || "").trim().toLowerCase() === oldNameLow);

                const existingMem = matchedIdx > -1 ? savedList[matchedIdx] : null;
                const resolvedDob = finalDob || (existingMem && existingMem.dob) || req.old_dob || "";
                const resolvedGender = finalGender || (existingMem && existingMem.gender) || req.old_gender || "";
                const detAge = resolvedDob ? getAdminDetailedAgeFromDob(resolvedDob) : null;
                const resolvedAge = detAge ? detAge.years : ((existingMem && existingMem.age) || "");
                const resolvedAgeDisplay = detAge ? detAge.label : ((existingMem && existingMem.age_display) || "");
                const resolvedId = (existingMem && existingMem.id) || targetMemberId || `vip_mem_${Date.now()}`;

                const updatedMemObj = {
                    ...(existingMem || {}),
                    id: resolvedId,
                    name: finalName,
                    dob: resolvedDob,
                    age: resolvedAge,
                    age_display: resolvedAgeDisplay,
                    gender: resolvedGender,
                    is_vip_member: true,
                    vip_locked: true
                };

                if (matchedIdx > -1) savedList[matchedIdx] = updatedMemObj;
                else savedList.unshift(updatedMemObj);

                let vipNames = Array.isArray(pData.vipMembers) ? [...pData.vipMembers] : [];
                let vipIdx = vipNames.findIndex(n => String(n || "").trim().toLowerCase() === oldNameLow);
                if (vipIdx > -1) vipNames[vipIdx] = finalName;
                else if (matchedIdx > -1 && matchedIdx < vipNames.length) vipNames[matchedIdx] = finalName;
                else if (vipNames.length === 0) vipNames = [finalName];

                const replaceInList = (arr) => Array.isArray(arr) ? arr.map(n => (String(n || "").trim().toLowerCase() === oldNameLow ? finalName : n)) : [];
                const updatedBloodClaimed = replaceInList(pData.vip_blood_claimed_by);
                const updatedEcgClaimed = replaceInList(pData.vip_ecg_pft_claimed_by);

                const userId = pData.user_id || req.user_id || generateCustomUserId(vipNames[0] || finalName, pData.mobile);
                const vd = { ...(pData.vip_details || {}) };
                if (vipNames[0]) vd.member1_name = vipNames[0];
                if (vipNames[1]) vd.member2_name = vipNames[1];
                if (vipNames[2]) vd.member3_name = vipNames[2];

                const vipSavedOnly = savedList.filter(m => m.is_vip_member || m.vip_locked);
                vd.members_list = vipSavedOnly.map((m, idx) => ({ ...m, member_id: `${userId}_M${idx + 1}` }));

                const patientPatch = {
                    saved_members: savedList,
                    vipMembers: vipNames,
                    vip_blood_claimed_by: updatedBloodClaimed,
                    vip_ecg_pft_claimed_by: updatedEcgClaimed,
                    vip_details: vd,
                    updated_at: firebase.firestore.FieldValue.serverTimestamp()
                };

                const isPrimaryMember = vipIdx === 0 || matchedIdx === 0 || (oldNameLow && String(pData.name || pData.patient_name || "").trim().toLowerCase() === oldNameLow);
                if (isPrimaryMember) {
                    patientPatch.name = finalName;
                    patientPatch.patient_name = finalName;
                    if (resolvedDob) patientPatch.dob = resolvedDob;
                    if (resolvedAge !== "") patientPatch.age = resolvedAge;
                    if (resolvedAgeDisplay) patientPatch.age_display = resolvedAgeDisplay;
                    if (resolvedGender) patientPatch.gender = resolvedGender;
                }

                await pRef.set(patientPatch, { merge: true });
                pRef.collection("members").doc(resolvedId).set({ ...updatedMemObj, uid: uid, updated_at: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true }).catch(() => {});

                const vrRef = db.collection("vip_requests").doc(uid);
                const vrSnap = await vrRef.get().catch(() => null);
                if (vrSnap && vrSnap.exists) {
                    await vrRef.set({
                        patient_name: isPrimaryMember ? finalName : (vrSnap.data().patient_name || finalName),
                        members: vipNames,
                        members_details: vipSavedOnly,
                        updated_at: firebase.firestore.FieldValue.serverTimestamp()
                    }, { merge: true }).catch(() => {});
                }

                await db.collection("vip_edit_requests").doc(docId).update({
                    status: "approved",
                    applied_name: finalName,
                    applied_dob: resolvedDob,
                    applied_gender: resolvedGender,
                    admin_remarks: remarks || "Correction accepted & applied",
                    handled_by: currentStaff.name,
                    handled_at: firebase.firestore.FieldValue.serverTimestamp()
                });

                const emailTo = req.email || pData.email || "";
                if (emailTo && emailTo.includes("@")) {
                    await sendAutoEmail({
                        type: "contact",
                        to: emailTo,
                        subject: "VIP Member Detail Updated - Bhavya Diagnostics",
                        html: `<p>Dear <b>${escapeHtml(finalName)}</b>,</p><p>Your VIP member detail correction request has been <b>Accepted &amp; Applied</b>.</p>`
                    });
                }

                queuePushNotification({
                    uid: uid,
                    mobile: req.mobile || pData.mobile || "",
                    title: "✅ VIP Member Details Updated",
                    body: `Your correction (${oldName || "Member"} → ${finalName}) has been accepted & updated on your VIP Card.`,
                    url: "/patient_dashboard/patient_dashboard.html",
                    type: "vip"
                });

                showAdminToast(`✅ VIP Member updated: ${oldName || "Member"} → ${finalName}`, "success");
            }
        } else {
            await db.collection("vip_edit_requests").doc(docId).update({
                status: "rejected",
                admin_remarks: remarks,
                handled_by: currentStaff.name,
                handled_at: firebase.firestore.FieldValue.serverTimestamp()
            });

            queuePushNotification({
                uid: uid,
                mobile: req.mobile || "",
                title: isAddNew ? "Add VIP Member Request Update" : "VIP Member Edit Request Update",
                body: `Request not approved. Reason: ${remarks}`,
                url: "/patient_dashboard/patient_dashboard.html",
                type: "vip"
            });

            showAdminToast(isAddNew ? "Add VIP Member request rejected & patient notified." : "VIP Member edit request rejected.", "error");
        }

        closeAllModals();
    } catch (err) {
        showMsg("Error processing VIP request: " + err.message, "Error");
    } finally {
        btnAcc.disabled = false;
        btnRej.disabled = false;
    }
}

function viewBase64Image(uid) {
    const req = allVipRequests.find(v => v.uid === uid);
    if (!req || !req.payment_screenshot || !String(req.payment_screenshot).startsWith("data:image/")) return;
    const win = window.open("");
    if (win) {
        const img = win.document.createElement("img");
        img.src = req.payment_screenshot;
        img.style.maxWidth = "100%";
        win.document.body.appendChild(img);
    }
}

function renderEditableVipMemberList(containerId, draftArr, modePrefix) {
    const box = document.getElementById(containerId);
    if (!box) return;
    const maxDate = new Date().toISOString().split("T")[0];

    box.innerHTML = draftArr.map((m, idx) => `
        <div class="vip-edit-mem-card">
            <div class="vip-edit-mem-head">
                <span>VIP Member #${idx + 1} ${idx === 0 ? "(Primary)" : "(Family)"}</span>
                ${draftArr.length > 1 ? `<button type="button" onclick="removeEditableVipMember('${modePrefix}', ${idx})" style="border:none; background:#fee2e2; color:#dc2626; padding:2px 8px; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer;">✖ Remove</button>` : ""}
            </div>
            <div class="three-col-grid">
                <input type="text" class="full-input" style="padding:8px 10px; font-size:13px;" value="${escapeHtml(m.name || "")}" placeholder="Full Name *" oninput="updateEditableVipMember('${modePrefix}', ${idx}, 'name', this.value)">
                <input type="date" class="full-input" style="padding:8px 9px; font-size:12.5px;" max="${maxDate}" value="${escapeHtml(m.dob || "")}" onchange="updateEditableVipMember('${modePrefix}', ${idx}, 'dob', this.value)">
                <select class="full-input" style="padding:8px 9px; font-size:12.5px;" onchange="updateEditableVipMember('${modePrefix}', ${idx}, 'gender', this.value)">
                    <option value="">Gender</option>
                    <option value="Male" ${m.gender === "Male" ? "selected" : ""}>Male</option>
                    <option value="Female" ${m.gender === "Female" ? "selected" : ""}>Female</option>
                    <option value="Other" ${m.gender === "Other" ? "selected" : ""}>Other</option>
                </select>
            </div>
        </div>
    `).join("");
}

window.updateEditableVipMember = function (modePrefix, idx, field, val) {
    const arr = modePrefix === "direct" ? directVipMembersDraft : vipApprovalMembersDraft;
    if (!arr[idx]) arr[idx] = { id: `vip_mem_${idx + 1}`, name: "", dob: "", gender: "" };
    arr[idx][field] = val;
};

window.removeEditableVipMember = function (modePrefix, idx) {
    if (modePrefix === "direct") {
        if (directVipMembersDraft.length <= 1) return;
        directVipMembersDraft.splice(idx, 1);
        renderEditableVipMemberList("dvMembersEditorList", directVipMembersDraft, "direct");
        recalcDirectVipB2b();
    } else {
        if (vipApprovalMembersDraft.length <= 1) return;
        vipApprovalMembersDraft.splice(idx, 1);
        renderEditableVipMemberList("vipModalMembersEditor", vipApprovalMembersDraft, "approval");
        recalcVipApprovalB2b();
    }
};

function addVipApprovalMemberRow() {
    vipApprovalMembersDraft.push({ id: `vip_mem_${Date.now()}`, name: "", dob: "", gender: "" });
    renderEditableVipMemberList("vipModalMembersEditor", vipApprovalMembersDraft, "approval");
    recalcVipApprovalB2b();
}

function recalcVipApprovalB2b() {
    const bloodChecked = !!document.getElementById("vipAppCbBlood")?.checked;
    const costInp = document.getElementById("vipModalB2bCost");
    if (costInp) costInp.value = computeVipB2bCost(vipApprovalMembersDraft.length, bloodChecked);
}

function openVipReviewModal(uid) {
    if (!hasTabAccess("patients")) return;
    const req = allVipRequests.find(v => v.uid === uid);
    if (!req) return;
    const pat = allPatients.find(p => p.uid === uid) || {};

    document.getElementById("vipModalUid").value = uid;
    document.getElementById("vipModalApplicant").innerText = `${req.patient_name} (${req.user_id || uid}) — ₹${req.amount_paid}`;
    document.getElementById("vipModalRemarks").value = req.admin_remarks || "";

    const centerBadge = document.getElementById("vipModalCenterOnlyBadge");
    if (centerBadge) centerBadge.style.display = req.fulfillment_mode === "center_only" ? "inline-flex" : "none";

    const ssBox = document.getElementById("vipModalScreenshotBox");
    ssBox.innerHTML = req.payment_screenshot ? `<img src="${req.payment_screenshot}" style="max-height:190px; border-radius:10px; border:1px solid #cbd5e1;">` : "";

    if (Array.isArray(req.members_details) && req.members_details.length > 0) {
        vipApprovalMembersDraft = req.members_details.map((m, i) => ({
            id: m.id || `vip_mem_${i + 1}`,
            name: m.name || "",
            dob: m.dob || "",
            gender: m.gender || ""
        }));
    } else {
        const names = Array.isArray(req.members) && req.members.length > 0 ? req.members : [req.patient_name || pat.name || "Member 1"];
        const saved = Array.isArray(pat.saved_members) ? pat.saved_members : [];
        vipApprovalMembersDraft = names.map((nm, i) => {
            const match = saved.find(s => String(s.name || "").trim().toLowerCase() === String(nm || "").trim().toLowerCase());
            return {
                id: (match && match.id) || `vip_mem_${i + 1}`,
                name: nm,
                dob: (match && match.dob) || (i === 0 ? (req.patient_dob || pat.dob || "") : ""),
                gender: (match && match.gender) || (i === 0 ? (req.patient_gender || pat.gender || "") : "")
            };
        });
    }

    const ent = getVipEntitlements(req);
    document.getElementById("vipAppCbDiscount").checked = ent.discount_enabled;
    document.getElementById("vipAppCbBlood").checked = ent.include_blood_pkg;
    document.getElementById("vipAppCbEcgPft").checked = ent.include_ecg_pft_pkg;

    renderEditableVipMemberList("vipModalMembersEditor", vipApprovalMembersDraft, "approval");
    document.getElementById("vipModalB2bCost").value = req.vip_b2b_cost !== undefined
        ? Number(req.vip_b2b_cost)
        : computeVipB2bCost(vipApprovalMembersDraft.length, ent.include_blood_pkg);

    document.getElementById("vipActionModal").classList.add("active");
}

function mergeVipLockedMembersIntoSaved(existingSavedMembers, cleanedVipMembers) {
    const vipNamesLower = new Set(cleanedVipMembers.map(m => m.name.toLowerCase()));
    const result = [...cleanedVipMembers];
    (Array.isArray(existingSavedMembers) ? existingSavedMembers : []).forEach(em => {
        const low = String(em.name || "").trim().toLowerCase();
        if (!low || vipNamesLower.has(low)) return;
        if (em.vip_locked === true || em.is_vip_member === true) return;
        result.push({ ...em, is_vip_member: false, vip_locked: false });
    });
    return result;
}

async function revertPatientBookingsToBasic(uid, patientEmail, patientName) {
    const snap = await db.collection("bookings").where("uid", "==", uid).get();
    let revertedCount = 0;

    const freeLimitBasic = Number(sheetRules.free_collection_limit_basic || 300);
    const homeChargeRule = Number(sheetRules.home_collection_charge || 50);

    for (const doc of snap.docs) {
        const b = doc.data();
        const st = String(b.status || "").toLowerCase();
        if (st.includes("complete") || st.includes("cancel") || b.reverted_to_basic) continue;

        const tier = String(b.pricing_tier || "").toLowerCase();
        const wasVipPriced = (tier === "pending" || tier === "vip" || b.is_vip_pending_booking === true);
        if (!wasVipPriced) continue;

        const items = Array.isArray(b.cart_items) ? b.cart_items : [];
        let newSubtotal = 0;
        const updatedItems = items.map(item => {
            const isSurprise = String(item.service_type || "").toLowerCase().includes("surprise") || String(item.service_id || "").startsWith("SURP-");
            if (isSurprise) {
                newSubtotal += Number(item.price || 100) * Number(item.qty || 1);
                return item;
            }
            const liveSvc = allCatalogServices.find(s => String(s.service_id) === String(item.service_id));
            const basicRate = Number(item.basic_price || (liveSvc ? (liveSvc.basic_price || liveSvc.service_price) : item.price) || item.price);
            newSubtotal += basicRate * Number(item.qty || 1);
            return { ...item, price: basicRate };
        });

        const isHome = b.fulfillment === "home" || updatedItems.some(i => i.fulfillment === "home");
        const newCollectionCharge = (isHome && newSubtotal < freeLimitBasic) ? homeChargeRule : 0;
        const existingDiscount = Number(b.wallet_used ?? b.wallet_discount ?? 0) + Number(b.promo_discount || 0) + Number(b.referral_discount || 0);
        const newFinalTotal = Math.max(0, newSubtotal + newCollectionCharge - existingDiscount);

        await db.collection("bookings").doc(doc.id).update({
            cart_items: updatedItems,
            subtotal: newSubtotal,
            collection_charge: newCollectionCharge,
            final_total: newFinalTotal,
            pricing_tier: "basic",
            is_vip_pending_booking: false,
            reverted_to_basic: true,
            reverted_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        revertedCount++;
    }

    if (revertedCount > 0 && patientEmail && patientEmail.includes("@")) {
        await sendAutoEmail({
            type: "booking",
            to: patientEmail,
            subject: "Booking Prices Updated to Standard Basic Rates - Bhavya Diagnostics",
            html: `<p>Dear <b>${escapeHtml(patientName || "Patient")}</b>,</p>
                   <p>Since your VIP Membership was not activated/approved, <b>${revertedCount}</b> pending booking(s) have been updated from VIP rates to <b>Standard Basic rates</b> as per policy.</p>`
        });
    }
    return revertedCount;
}

// 6-MONTH VIP APPROVAL + REJECT/REMOVE DASHBOARD NOTIFICATION
async function processVipApproval(newStatus) {
    if (!hasTabAccess("patients")) return;
    const uid = document.getElementById("vipModalUid").value;
    const remarks = document.getElementById("vipModalRemarks").value.trim();
    const req = allVipRequests.find(v => v.uid === uid);
    if (!req) return;

    if (newStatus === "rejected" && !remarks) {
        return showMsg("Please enter Admin Remarks (reason) before rejecting / removing VIP.", "Remarks Required");
    }

    const btnA = document.getElementById("btnApproveVip");
    const btnR = document.getElementById("btnRejectVip");
    btnA.disabled = true; btnR.disabled = true;

    try {
        const patientRef = db.collection("patients").doc(uid);
        const pSnap = await patientRef.get();
        const pData = pSnap.exists ? pSnap.data() : {};

        if (newStatus === "active") {
            const cleanedMembers = [];
            for (let i = 0; i < vipApprovalMembersDraft.length; i++) {
                const m = vipApprovalMembersDraft[i];
                const nm = String(m.name || "").trim();
                if (!nm) throw new Error(`Please enter Full Name for VIP Member #${i + 1}.`);
                const det = m.dob ? getAdminDetailedAgeFromDob(m.dob) : null;
                cleanedMembers.push({
                    id: m.id || `vip_mem_${i + 1}_${Date.now()}`,
                    name: nm,
                    dob: String(m.dob || "").trim(),
                    age: det ? det.years : (m.age || ""),
                    age_display: det ? det.label : (m.age_display || ""),
                    gender: String(m.gender || "").trim(),
                    is_vip_member: true,
                    vip_locked: true
                });
            }

            const entitlements = {
                discount_enabled: !!document.getElementById("vipAppCbDiscount")?.checked,
                include_blood_pkg: !!document.getElementById("vipAppCbBlood")?.checked,
                include_ecg_pft_pkg: !!document.getElementById("vipAppCbEcgPft")?.checked
            };

            const memberCount = cleanedMembers.length;
            const memberNames = cleanedMembers.map(m => m.name);
            const vipB2bCost = Number(document.getElementById("vipModalB2bCost")?.value || computeVipB2bCost(memberCount, entitlements.include_blood_pkg));

            const today = new Date();
            const end = new Date(today.getTime());
            end.setMonth(end.getMonth() + VIP_VALIDITY_MONTHS);
            end.setHours(23, 59, 59, 999);
            const startStr = today.toLocaleDateString("en-GB");
            const endStr = end.toLocaleDateString("en-GB");
            const endTimestampMs = end.getTime();

            const alreadyActive = String(req.status || "").toLowerCase() === "active";
            const alreadyRefCredited = req.vip_referral_credited === true;

            const hasReferrer = false;
            const selfRefBonus = 0;
            const referrerBonus = 0;

            const curWallet = Number(pData.current_wallet_balance ?? pData.wallet_balance ?? 0);
            const updatedWallet = curWallet + selfRefBonus;
            const userId = req.user_id || pData.user_id || generateCustomUserId(cleanedMembers[0].name, req.mobile || pData.mobile);

            const mergedSavedMembers = mergeVipLockedMembersIntoSaved(pData.saved_members, cleanedMembers);
            const existingBloodClaimed = Array.isArray(pData.vip_blood_claimed_by) ? pData.vip_blood_claimed_by : [];
            const existingEcgClaimed = Array.isArray(pData.vip_ecg_pft_claimed_by) ? pData.vip_ecg_pft_claimed_by : [];

            const bloodRem = entitlements.include_blood_pkg ? Math.max(0, memberCount - existingBloodClaimed.length) : 0;
            const ecgRem = entitlements.include_ecg_pft_pkg ? Math.max(0, memberCount - existingEcgClaimed.length) : 0;

            adminAutoExpiredUids.delete(uid);

            await patientRef.set({
                name: cleanedMembers[0].name,
                patient_name: cleanedMembers[0].name,
                dob: cleanedMembers[0].dob || pData.dob || "",
                age: cleanedMembers[0].age !== "" ? cleanedMembers[0].age : (pData.age || ""),
                age_display: cleanedMembers[0].age_display || pData.age_display || "",
                gender: cleanedMembers[0].gender || pData.gender || "",
                saved_members: mergedSavedMembers,
                current_plan_status: "vip",
                plan: "vip",
                isVip: true,
                vip_rejection_notice: "",
                vip_expiry_notice: "",
                vipMembers: memberNames,
                vip_member_count: memberCount,
                vip_entitlements: entitlements,
                vip_b2b_cost: vipB2bCost,
                vip_blood_pkg_remaining: bloodRem,
                vip_ecg_pft_pkg_remaining: ecgRem,
                /* wallet updated via walletOps */
                vip_details: {
                    ...(pData.vip_details || {}),
                    validity_months: VIP_VALIDITY_MONTHS,
                    start_date: startStr,
                    end_date: endStr,
                    end_timestamp_ms: endTimestampMs,
                    member_count: memberCount,
                    member1_name: cleanedMembers[0]?.name || "",
                    member1_id: `${userId}_M1`,
                    member2_name: cleanedMembers[1]?.name || "",
                    member2_id: cleanedMembers[1] ? `${userId}_M2` : "",
                    member3_name: cleanedMembers[2]?.name || "",
                    member3_id: cleanedMembers[2] ? `${userId}_M3` : "",
                    members_list: cleanedMembers.map((m, i) => ({ ...m, member_id: `${userId}_M${i + 1}` })),
                    admin_remarks: remarks || "Approved",
                    vip_status: "active"
                }
            }, { merge: true });

            await db.collection("vip_requests").doc(uid).update({
                status: "active",
                patient_name: cleanedMembers[0].name,
                members: memberNames,
                members_details: cleanedMembers,
                member_count: memberCount,
                vip_entitlements: entitlements,
                vip_b2b_cost: vipB2bCost,
                validity_months: VIP_VALIDITY_MONTHS,
                start_date: startStr,
                end_date: endStr,
                end_timestamp_ms: endTimestampMs,
                admin_remarks: remarks || "Approved",
                vip_referral_credited: alreadyRefCredited,
                payment_status: "PAID",
                approved_by: currentStaff.name,
                approved_at: firebase.firestore.FieldValue.serverTimestamp()
            });
            void bhvTriggerVipCommission("vip_new", uid);

            let vipRefMsg = "";
            if (hasReferrer && !alreadyActive && !alreadyRefCredited) {
                try {
                    const refRes = await bhavyaCallWalletOps({
                        action: "credit_vip_referral",
                        targetUid: uid,
                        selfBonus: selfRefBonus || VIP_REFERRAL_SELF_REWARD,
                        referrerBonus: referrerBonus || VIP_REFERRAL_REFERRER_REWARD
                    });
                    if (refRes && refRes.credited) {
                        vipRefMsg = ` | Referral credited: +₹${refRes.selfCredited || 0} (Member) & +₹${refRes.referrerCredited || 0} (Referrer)`;
                        try {
                            if (typeof queuePushNotification === "function") {
                                if (Number(refRes.selfCredited || 0) > 0) {
                                    queuePushNotification({
                                        uid: uid,
                                        mobile: req.mobile || pData.mobile || pData.mobile_number || "",
                                        title: `₹${refRes.selfCredited} VIP Referral Reward Credited!`,
                                        body: "Your VIP referral reward has been added to your wallet.",
                                        url: "/patient_dashboard/patient_dashboard.html#wallet",
                                        type: "wallet"
                                    });
                                }
                                if (Number(refRes.referrerCredited || 0) > 0 && req.referrer_uid && req.referrer_uid !== uid) {
                                    const _rp = Array.isArray(allPatients) ? allPatients.find(p => p && p.uid === req.referrer_uid) : null;
                                    queuePushNotification({
                                        uid: req.referrer_uid,
                                        mobile: (_rp && (_rp.mobile || _rp.mobile_number)) || "",
                                        title: `₹${refRes.referrerCredited} VIP Referral Bonus Credited!`,
                                        body: "A friend activated Bhavya VIP using your referral code. Bonus added to your wallet.",
                                        url: "/patient_dashboard/patient_dashboard.html#wallet",
                                        type: "wallet"
                                    });
                                }
                            }
                        } catch (_vrPushErr) { console.warn("VIP ref push:", _vrPushErr); }
                    } else if (refRes && refRes.alreadyCredited) {
                        vipRefMsg = " | Referral already credited earlier";
                    } else {
                        showMsg("VIP approved, but referral bonus returned no credit (" + ((refRes && refRes.reason) || "CHECK_REFERRER") + "). Check referrer account or retry from VIP list.", "Referral Bonus Check");
                    }
                } catch (vipRefErr) {
                    console.error("VIP referral credit error:", vipRefErr);
                    showMsg("VIP approved, but wallet referral credit failed: " + (vipRefErr && vipRefErr.message ? vipRefErr.message : "Error") + ". You can retry using the Credit Ref button.", "Referral Credit Failed");
                }
            }

            queuePushNotification({
                uid: uid,
                mobile: req.mobile || pData.mobile || "",
                title: "👑 Bhavya 6-Month VIP Membership Activated!",
                body: `Your ${memberCount}-Member VIP Plan is now ACTIVE (${startStr} – ${endStr}).`,
                url: "/patient_dashboard/patient_dashboard.html",
                type: "vip"
            });

            showAdminToast(`✅ 6-Month VIP Approved (${memberCount}M, B2B ₹${vipB2bCost})${vipRefMsg}!`, "success");
        } else {
            const unlockedMembers = (Array.isArray(pData.saved_members) ? pData.saved_members : []).map(m => ({
                ...m,
                is_vip_member: false,
                vip_locked: false
            }));

            const rejNoticeMsg = `Your VIP Membership request was not approved/removed by Admin. Reason: ${remarks}. Your account is now on Standard Basic plan.`;

            await patientRef.set({
                current_plan_status: "basic",
                plan: "basic",
                isVip: false,
                vipMembers: [],
                vip_blood_pkg_remaining: 0,
                vip_ecg_pft_pkg_remaining: 0,
                saved_members: unlockedMembers,
                vip_rejection_notice: rejNoticeMsg,
                vip_rejected_at: firebase.firestore.FieldValue.serverTimestamp(),
                vip_details: { ...(pData.vip_details || {}), vip_status: "rejected", admin_remarks: remarks }
            }, { merge: true });

            await db.collection("vip_requests").doc(uid).update({
                status: "rejected",
                admin_remarks: remarks,
                rejected_by: currentStaff.name,
                updated_at: firebase.firestore.FieldValue.serverTimestamp()
            });

            const revertedCount = await revertPatientBookingsToBasic(uid, req.email || pData.email, req.patient_name || pData.name);

            queuePushNotification({
                uid: uid,
                mobile: req.mobile || pData.mobile || pData.mobile_number || "",
                title: "VIP Membership Request Not Approved",
                body: `Reason: ${remarks}. Your account is now on Standard Basic plan.${revertedCount > 0 ? ` ${revertedCount} pending booking(s) updated to Basic rates.` : ""}`,
                url: "/patient_dashboard/patient_dashboard.html",
                type: "vip_rejected"
            });

            const targetEmail = req.email || pData.email || "";
            if (targetEmail && targetEmail.includes("@")) {
                await sendAutoEmail({
                    type: "contact",
                    to: targetEmail,
                    subject: "VIP Membership Request Update - Bhavya Diagnostics",
                    html: `<p>Dear <b>${escapeHtml(req.patient_name || pData.name || "Patient")}</b>,</p>
                           <p>Your Bhavya VIP Membership request could not be approved/activated at this time.</p>
                           <p style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:10px 12px;border-radius:8px;"><b>Reason:</b> ${escapeHtml(remarks)}</p>
                           <p>Your account is currently on the <b>Standard Basic Plan</b>. For assistance, call/WhatsApp <b>89501 12467</b>.</p>`
                });
            }

            showAdminToast(`VIP Rejected & Patient Notified (${revertedCount} booking(s) reverted to Basic).`, "error");
        }

        closeAllModals();
    } catch (err) {
        showMsg("Error processing VIP action: " + err.message, "Error");
    } finally {
        btnA.disabled = false; btnR.disabled = false;
    }
}

function openDirectVipModal(uid) {
    if (!hasTabAccess("patients")) return;
    const p = allPatients.find(x => x.uid === uid);
    const existingReq = allVipRequests.find(v => v.uid === uid);
    if (!p) return;

    document.getElementById("dvPatientUid").value = uid;
    document.getElementById("dvPatientLabel").innerText = p.name || p.patient_name || "Patient";
    document.getElementById("dvPatientMobile").innerText = p.mobile || p.mobile_number || "-";

    const ent = getVipEntitlements(p.vip_entitlements ? p : (existingReq || {}));
    document.getElementById("dvCbDiscount").checked = ent.discount_enabled;
    document.getElementById("dvCbBlood").checked = ent.include_blood_pkg;
    document.getElementById("dvCbEcgPft").checked = ent.include_ecg_pft_pkg;

    const saved = Array.isArray(p.saved_members) ? p.saved_members : [];
    const lockedVipSaved = saved.filter(m => m.is_vip_member || m.vip_locked);

    if (lockedVipSaved.length > 0) {
        directVipMembersDraft = lockedVipSaved.map((m, i) => ({
            id: m.id || `vip_mem_${i + 1}`,
            name: m.name || "",
            dob: m.dob || "",
            gender: m.gender || ""
        }));
    } else if (Array.isArray(p.vipMembers) && p.vipMembers.length > 0) {
        directVipMembersDraft = p.vipMembers.map((nm, i) => {
            const match = saved.find(s => String(s.name || "").trim().toLowerCase() === String(nm || "").trim().toLowerCase());
            return {
                id: (match && match.id) || `vip_mem_${i + 1}`,
                name: nm,
                dob: (match && match.dob) || (i === 0 ? (p.dob || "") : ""),
                gender: (match && match.gender) || (i === 0 ? (p.gender || "") : "")
            };
        });
    } else {
        directVipMembersDraft = [{
            id: "vip_mem_1",
            name: p.name || p.patient_name || "",
            dob: p.dob || "",
            gender: p.gender || ""
        }];
    }

    renderEditableVipMemberList("dvMembersEditorList", directVipMembersDraft, "direct");

    document.getElementById("dvAmountPaid").value = existingReq ? Number(existingReq.amount_paid || 0) : 0;
    document.getElementById("dvB2bCost").value = p.vip_b2b_cost !== undefined
        ? Number(p.vip_b2b_cost)
        : computeVipB2bCost(directVipMembersDraft.length, ent.include_blood_pkg);
    document.getElementById("dvFulfillmentMode").value = (p.vip_details && p.vip_details.fulfillment_mode) || (existingReq && existingReq.fulfillment_mode) || "home_or_center";
    document.getElementById("dvValidityMonths").value = VIP_VALIDITY_MONTHS;
    document.getElementById("dvAdminNote").value = (p.vip_details && p.vip_details.admin_remarks) || "";

    const isCurrentlyVip = String(p.current_plan_status || p.plan || "").toLowerCase() === "vip";
    const revokeBtn = document.getElementById("btnRevokeDirectVip");
    if (revokeBtn) revokeBtn.style.display = isCurrentlyVip ? "inline-flex" : "none";

    document.getElementById("directVipModal").classList.add("active");
}

function addDirectVipMemberRow() {
    directVipMembersDraft.push({ id: `vip_mem_${Date.now()}`, name: "", dob: "", gender: "" });
    renderEditableVipMemberList("dvMembersEditorList", directVipMembersDraft, "direct");
    recalcDirectVipB2b();
}

function recalcDirectVipB2b() {
    const bloodChecked = !!document.getElementById("dvCbBlood")?.checked;
    const costInp = document.getElementById("dvB2bCost");
    if (costInp) costInp.value = computeVipB2bCost(directVipMembersDraft.length, bloodChecked);
}

async function submitDirectVipGrant() {
    if (!hasTabAccess("patients")) return;
    const uid = document.getElementById("dvPatientUid").value;
    const p = allPatients.find(x => x.uid === uid);
    if (!p) return;

    const cleanedMembers = [];
    const seenLower = new Set();
    for (let i = 0; i < directVipMembersDraft.length; i++) {
        const m = directVipMembersDraft[i];
        const nm = String(m.name || "").trim();
        if (!nm) return showMsg(`Please enter Full Name for VIP Member #${i + 1}.`, "Name Required");
        if (seenLower.has(nm.toLowerCase())) return showMsg(`Duplicate member name "${nm}".`, "Duplicate Member");
        seenLower.add(nm.toLowerCase());

        const det = m.dob ? getAdminDetailedAgeFromDob(m.dob) : null;
        cleanedMembers.push({
            id: m.id || `vip_mem_${i + 1}_${Date.now()}`,
            name: nm,
            dob: String(m.dob || "").trim(),
            age: det ? det.years : (m.age || ""),
            age_display: det ? det.label : (m.age_display || ""),
            gender: String(m.gender || "").trim(),
            is_vip_member: true,
            vip_locked: true
        });
    }

    const entitlements = {
        discount_enabled: !!document.getElementById("dvCbDiscount")?.checked,
        include_blood_pkg: !!document.getElementById("dvCbBlood")?.checked,
        include_ecg_pft_pkg: !!document.getElementById("dvCbEcgPft")?.checked
    };

    if (!entitlements.discount_enabled && !entitlements.include_blood_pkg && !entitlements.include_ecg_pft_pkg) {
        return showMsg("Please enable at least one VIP benefit.", "Select Benefit");
    }

    const amountPaid = Number(document.getElementById("dvAmountPaid")?.value || 0);
    const b2bCost = Number(document.getElementById("dvB2bCost")?.value || computeVipB2bCost(cleanedMembers.length, entitlements.include_blood_pkg));
    const fulfillmentMode = document.getElementById("dvFulfillmentMode")?.value || "home_or_center";
    const months = Math.max(1, Number(document.getElementById("dvValidityMonths")?.value || VIP_VALIDITY_MONTHS));
    const adminNote = document.getElementById("dvAdminNote")?.value.trim() || "Direct VIP Granted by Admin";

    const btn = document.getElementById("btnSaveDirectVip");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving VIP...';

    try {
        const today = new Date();
        const isEditingActiveVip = (String(p.current_plan_status || "").toLowerCase() === "vip" && p.vip_details && p.vip_details.start_date);
        const startStr = isEditingActiveVip ? p.vip_details.start_date : today.toLocaleDateString("en-GB");

        let baseStartDate = new Date(today.getTime());
        if (isEditingActiveVip) {
            const dm = String(startStr).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
            if (dm) baseStartDate = new Date(Number(dm[3]), Number(dm[2]) - 1, Number(dm[1]));
        }

        const end = new Date(baseStartDate.getTime());
        end.setMonth(end.getMonth() + months);
        end.setHours(23, 59, 59, 999);
        const endStr = end.toLocaleDateString("en-GB");
        const endTimestampMs = end.getTime();

        const memberCount = cleanedMembers.length;
        const memberNames = cleanedMembers.map(m => m.name);
        const mobile = p.mobile || p.mobile_number || "";
        const userId = p.user_id || generateCustomUserId(cleanedMembers[0].name, mobile);

        const existingBloodClaimed = isEditingActiveVip && Array.isArray(p.vip_blood_claimed_by) ? p.vip_blood_claimed_by : [];
        const existingEcgClaimed = isEditingActiveVip && Array.isArray(p.vip_ecg_pft_claimed_by) ? p.vip_ecg_pft_claimed_by : [];
        const bloodRem = entitlements.include_blood_pkg ? Math.max(0, memberCount - existingBloodClaimed.length) : 0;
        const ecgRem = entitlements.include_ecg_pft_pkg ? Math.max(0, memberCount - existingEcgClaimed.length) : 0;

        const mergedSavedMembers = mergeVipLockedMembersIntoSaved(p.saved_members, cleanedMembers);

        const vipDetailsObj = {
            ...(p.vip_details || {}),
            validity_months: months,
            member_count: memberCount,
            member1_name: cleanedMembers[0]?.name || "",
            member1_id: `${userId}_M1`,
            member2_name: cleanedMembers[1]?.name || "",
            member2_id: cleanedMembers[1] ? `${userId}_M2` : "",
            member3_name: cleanedMembers[2]?.name || "",
            member3_id: cleanedMembers[2] ? `${userId}_M3` : "",
            members_list: cleanedMembers.map((m, i) => ({ ...m, member_id: `${userId}_M${i + 1}` })),
            start_date: startStr,
            end_date: endStr,
            end_timestamp_ms: endTimestampMs,
            fulfillment_mode: fulfillmentMode,
            admin_remarks: adminNote,
            vip_status: "active",
            granted_by_admin: currentStaff.email
        };

        adminAutoExpiredUids.delete(uid);

        await db.collection("patients").doc(uid).set({
            name: cleanedMembers[0].name,
            patient_name: cleanedMembers[0].name,
            dob: cleanedMembers[0].dob || p.dob || "",
            age: cleanedMembers[0].age !== "" ? cleanedMembers[0].age : (p.age || ""),
            age_display: cleanedMembers[0].age_display || p.age_display || "",
            gender: cleanedMembers[0].gender || p.gender || "",
            saved_members: mergedSavedMembers,
            current_plan_status: "vip",
            plan: "vip",
            isVip: true,
            vip_rejection_notice: "",
            vip_expiry_notice: "",
            vipMembers: memberNames,
            vip_member_count: memberCount,
            vip_entitlements: entitlements,
            vip_b2b_cost: b2bCost,
            vip_blood_claimed_by: existingBloodClaimed,
            vip_ecg_pft_claimed_by: existingEcgClaimed,
            vip_blood_pkg_remaining: bloodRem,
            vip_ecg_pft_pkg_remaining: ecgRem,
            vip_details: vipDetailsObj,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        await db.collection("vip_requests").doc(uid).set({
            uid: uid,
            user_id: userId,
            patient_name: cleanedMembers[0].name,
            mobile: mobile,
            email: p.email || "",
            area: p.area || "",
            address: p.address || "",
            pincode: p.pincode || "",
            fulfillment_mode: fulfillmentMode,
            validity_months: months,
            members: memberNames,
            members_details: cleanedMembers,
            member_count: memberCount,
            vip_entitlements: entitlements,
            vip_b2b_cost: b2bCost,
            amount_paid: amountPaid,
            payment_mode: "direct_admin",
            payment_mode_label: amountPaid > 0 ? "Direct Admin Grant (Paid)" : "Direct Admin Grant (Complimentary)",
            payment_id: "ADMIN-GRANT",
            payment_status: "PAID",
            status: "active",
            start_date: startStr,
            end_date: endStr,
            end_timestamp_ms: endTimestampMs,
            admin_remarks: adminNote,
            approved_by: currentStaff.name,
            approved_at: firebase.firestore.FieldValue.serverTimestamp(),
            created_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        void bhvTriggerVipCommission("vip_new", uid);

        queuePushNotification({
            uid: uid,
            mobile: mobile,
            title: "👑 Bhavya VIP Membership Active!",
            body: `Your ${memberCount}-Member VIP Plan (${months} Months) is active till ${endStr}.`,
            url: "/patient_dashboard/patient_dashboard.html",
            type: "vip"
        });

        closeAllModals();
        showAdminToast(`✅ Direct VIP (${months}M: ${startStr} → ${endStr}) saved for ${cleanedMembers[0].name}!`, "success");
    } catch (err) {
        showMsg("Error saving Direct VIP: " + err.message, "Error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-crown"></i> Save &amp; Activate VIP';
    }
}

async function revokeDirectVipMembership() {
    if (!hasTabAccess("patients")) return;
    const uid = document.getElementById("dvPatientUid").value;
    const p = allPatients.find(x => x.uid === uid);
    if (!p) return;

    const reason = prompt("Enter reason for removing / revoking VIP Membership (patient will be notified on Dashboard):", "Revoked by Admin");
    if (reason === null || !reason.trim()) return;

    const unlockedMembers = (Array.isArray(p.saved_members) ? p.saved_members : []).map(m => ({
        ...m,
        is_vip_member: false,
        vip_locked: false
    }));

    const rejNoticeMsg = `Your VIP Membership has been removed/revoked by Admin. Reason: ${reason.trim()}. Your account is now on Standard Basic plan.`;

    await db.collection("patients").doc(uid).set({
        current_plan_status: "basic",
        plan: "basic",
        isVip: false,
        vipMembers: [],
        vip_blood_pkg_remaining: 0,
        vip_ecg_pft_pkg_remaining: 0,
        saved_members: unlockedMembers,
        vip_rejection_notice: rejNoticeMsg,
        vip_rejected_at: firebase.firestore.FieldValue.serverTimestamp(),
        vip_details: { ...(p.vip_details || {}), vip_status: "rejected", admin_remarks: reason.trim() }
    }, { merge: true });

    await db.collection("vip_requests").doc(uid).set({
        status: "rejected",
        admin_remarks: reason.trim(),
        rejected_by: currentStaff.name,
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    const revertedCount = await revertPatientBookingsToBasic(uid, p.email, p.name || p.patient_name);

    queuePushNotification({
        uid: uid,
        mobile: p.mobile || p.mobile_number || "",
        title: "VIP Membership Removed / Revoked",
        body: `Reason: ${reason.trim()}. Your account is now on Standard Basic plan.`,
        url: "/patient_dashboard/patient_dashboard.html",
        type: "vip_rejected"
    });

    if (p.email && p.email.includes("@")) {
        await sendAutoEmail({
            type: "contact",
            to: p.email,
            subject: "VIP Membership Status Update - Bhavya Diagnostics",
            html: `<p>Dear <b>${escapeHtml(p.name || p.patient_name || "Patient")}</b>,</p>
                   <p>Your Bhavya VIP Membership has been removed/revoked and your account is now on the <b>Standard Basic Plan</b>.</p>
                   <p style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:10px 12px;border-radius:8px;"><b>Reason:</b> ${escapeHtml(reason.trim())}</p>
                   <p>For assistance, call/WhatsApp <b>89501 12467</b>.</p>`
        });
    }

    closeAllModals();
    showAdminToast(`VIP Revoked & Patient Notified. ${revertedCount} booking(s) reverted to Basic rates.`, "error");
}

function renderPatientsMasterTable() {
    const tbody = document.getElementById("patientsMasterBody");
    if (!tbody) return;

    const search = (document.getElementById("patientMasterSearch")?.value || "").toLowerCase().trim();
    const list = allPatients.filter(p => {
        if (!search) return true;
        const hay = `${p.name || p.patient_name || ""} ${p.user_id || ""} ${p.mobile || p.mobile_number || ""} ${p.area || ""} ${p.dob || ""}`.toLowerCase();
        return hay.includes(search);
    });

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" class="empty-row-cell" style="text-align:center; padding:24px; color:#64748b;">No patients found.</td></tr>`;
        return;
    }

    const isSuperAdmin = currentStaff.role === "super_admin";
    const canManageVip = hasTabAccess("patients");
    const canBookForPatient = canManageSampleCollection();

    tbody.innerHTML = list.map(p => {
        const name = p.name || p.patient_name || "Patient";
        const mobile = p.mobile || p.mobile_number || "-";
        const ageDisplay = formatAdminBookingAge(p);
        const ageGender = (ageDisplay || p.gender)
            ? ` <small style="color:var(--primary); font-weight:700;">(${escapeHtml([ageDisplay, p.gender || ""].filter(Boolean).join(" / "))})</small>`
            : "";
        const dobPill = p.dob ? `<br><span class="meta-dob-pill"><i class="fas fa-birthday-cake"></i> DOB: ${escapeHtml(formatShortDob(p.dob))}</span>` : "";
        const areaPill = p.area ? `<span class="meta-area-pill"><i class="fas fa-map-pin"></i> ${escapeHtml(p.area)}</span><br>` : "";

        const wallet = Number(p.current_wallet_balance ?? p.wallet_balance ?? 0);
        const plan = String(p.current_plan_status || p.plan || "basic").toUpperCase();
        const isVipActive = plan === "VIP";
        const mCount = Number(p.vip_member_count || (Array.isArray(p.vipMembers) ? p.vipMembers.length : 1) || 1);
        const vipDatesTag = (isVipActive && p.vip_details && (p.vip_details.start_date || p.vip_details.end_date))
            ? `<div style="font-size:10.5px; color:#475569; font-weight:700; margin-top:3px;"><i class="far fa-calendar-alt"></i> ${escapeHtml(p.vip_details.start_date || "-")} → <span style="color:#dc2626;">${escapeHtml(p.vip_details.end_date || "-")}</span></div>`
            : "";
        const benefitPills = isVipActive ? `<div style="margin-top:4px; display:flex; flex-wrap:wrap; gap:3px;">${buildBenefitBadgesHtml(p)}</div>` : "";
        const centerOnlyTag = (p.vip_details && p.vip_details.fulfillment_mode === "center_only")
            ? `<br><span class="badge-center-only" style="font-size:9px;">Center Only</span>` : "";

        const wStatus = String(p.withdraw || "inactive").toLowerCase();
        const aStatus = String(p.status || "active").toLowerCase();
        const avatar = (p.image && String(p.image).startsWith("data:image")) ? p.image : `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=e6f0fa&color=0056b3`;

        return `
        <tr>
            <td data-label="Photo"><img src="${avatar}" class="patient-avatar" alt="Pic"></td>
            <td data-label="User ID"><strong>${escapeHtml(p.user_id || p.uid.slice(0, 8))}</strong></td>
            <td data-label="Name, DOB/Age & Contact"><strong onclick="jumpToPatientSuperSearch('${escapeHtml(p.uid)}')" style="color:var(--primary); cursor:pointer; text-decoration:underline;" title="Open A-to-Z 360° History">${escapeHtml(name)} <i class="fas fa-external-link-alt" style="font-size:10px;"></i></strong>${ageGender}${dobPill}<br><small>📞 ${escapeHtml(mobile)}</small><br><small style="color:#64748b;">${escapeHtml(p.email || "")}</small></td>
            <td data-label="Sector / Area & Address">${areaPill}<small>${escapeHtml([p.address, p.city, p.pincode].filter(Boolean).join(", ") || "Not Provided")}</small></td>
            <td data-label="Wallet"><strong style="color:var(--success); font-size:15px;">₹${wallet}</strong><br><small style="color:#0369a1;font-weight:700;">Withdrawable: ₹${Math.min(wallet, Math.max(0, Number(p.withdrawable_balance || 0)))}</small><br><small style="color:#64748b;font-weight:600;">Booking-Only: ₹${Math.max(0, wallet - Math.min(wallet, Math.max(0, Number(p.withdrawable_balance || 0))))}</small></td>
            <td data-label="VIP Plan & Benefits">
                <span class="badge ${isVipActive ? "b-completed" : "b-confirmed"}">${escapeHtml(plan)}${isVipActive ? ` (${mCount}M)` : ""}</span>
                ${vipDatesTag}${centerOnlyTag}${benefitPills}
            </td>
            <td data-label="Withdraw Access"><button class="btn-act ${wStatus === "active" ? "btn-green" : "btn-red"}" ${!isSuperAdmin ? "disabled" : ""} onclick="togglePatientField('${escapeHtml(p.uid)}', 'withdraw', '${wStatus}')">${wStatus.toUpperCase()}</button></td>
            <td data-label="Account Status"><button class="btn-act ${aStatus === "active" ? "btn-green" : "btn-red"}" ${!isSuperAdmin ? "disabled" : ""} onclick="togglePatientField('${escapeHtml(p.uid)}', 'status', '${aStatus}')">${aStatus.toUpperCase()}</button></td>
            <td data-label="Book / Manage VIP / Wallet">
                <div class="actions-wrap">
                    ${canBookForPatient ? `<button class="btn-act btn-green" onclick="openWalkinModal('online', '${escapeHtml(p.uid)}')"><i class="fas fa-plus-circle"></i> Book Test</button>` : ""}
                    ${canManageVip ? `<button class="btn-act btn-gold" onclick="openDirectVipModal('${escapeHtml(p.uid)}')"><i class="fas fa-crown"></i> ${isVipActive ? "Edit VIP" : "Give VIP"}</button>` : ""}
                    ${isSuperAdmin ? `<button class="btn-act btn-blue" onclick="openWalletAdjustModal('${escapeHtml(p.uid)}')"><i class="fas fa-wallet"></i> +/- Wallet</button>` : ""}
                    ${(isSuperAdmin && wStatus === "active") ? `<button class="btn-act btn-green" onclick="openDirectPayoutFlow('${escapeHtml(p.uid)}')"><i class="fas fa-paper-plane"></i> Direct Payout</button>` : ""}
                    <button class="btn-act btn-gray" onclick="openAdminJoinedMembers('${escapeHtml(p.uid)}', '${escapeHtml(String(p.name || p.patient_name || "User").replace(/'/g, ""))}')"><i class="fas fa-users"></i> Joined Members</button>
                </div>
            </td>
        </tr>`;
    }).join("");
}

async function togglePatientField(uid, field, curVal) {
    if (currentStaff.role !== "super_admin") return;
    const nextVal = curVal === "active" ? "inactive" : "active";
    if (!confirm(`Change ${field.toUpperCase()} to ${nextVal.toUpperCase()}?`)) return;
    await db.collection("patients").doc(uid).update({ [field]: nextVal });
    showAdminToast(`Updated ${field} to ${nextVal}`, "success");
}

function openWalletAdjustModal(uid) {
    if (currentStaff.role !== "super_admin") return;
    const p = allPatients.find(x => x.uid === uid);
    if (!p) return;
    document.getElementById("walModalUid").value = uid;
    document.getElementById("walModalPatientName").innerText = p.name || p.patient_name || "Patient";
    const _wTot = Number(p.current_wallet_balance ?? p.wallet_balance ?? 0);
    const _wWith = Math.min(_wTot, Math.max(0, Number(p.withdrawable_balance || 0)));
    const _wNon = Math.max(0, _wTot - _wWith);
    document.getElementById("walModalCurrentBal").innerText = `${_wTot} (Withdrawable: ₹${_wWith} | Non-Withdrawable: ₹${_wNon} — Admin credits are Non-Withdrawable)`;
    document.getElementById("walModalAmount").value = "";
    document.getElementById("walModalReason").value = "";
    document.getElementById("walletModal").classList.add("active");
}

async function submitAdminWalletAdjustment() {
    if (currentStaff.role !== "super_admin") return;
    const uid = document.getElementById("walModalUid").value;
    const type = document.getElementById("walModalType").value;
    const amt = Number(document.getElementById("walModalAmount").value || 0);
    const reason = document.getElementById("walModalReason").value.trim();

    if (amt <= 0 || !reason) return showMsg("Enter valid amount and reason.", "Invalid Input");

    const btn = document.getElementById("btnSaveWalletAdj");
    if (btn) btn.disabled = true;
    try {
        const idempotencyKey = "wadj_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
        const res = await bhavyaCallWalletOps({
            action: "admin_adjust",
            targetUid: uid,
            type,
            amount: amt,
            reason,
            idempotencyKey
        });
        closeAllModals();
        showAdminToast(`Wallet updated! New balance: ₹${res.newBalance}`, "success");
        try {
            const _wPat = Array.isArray(allPatients) ? allPatients.find(p => p && (p.uid === uid || p.id === uid)) : null;
            if (_wPat) {
                _wPat.current_wallet_balance = res.newBalance;
                _wPat.wallet_balance = res.newBalance;
            }
            const _isCred = /^(credit|add)$/i.test(String(type || ""));
            const _cleanAmt = Number(amt || 0);
            const _cleanReason = String(reason || "Admin adjustment").trim().slice(0, 80);
            if (typeof queuePushNotification === "function" && uid && _cleanAmt > 0) {
                queuePushNotification({
                    uid: uid,
                    mobile: (_wPat && (_wPat.mobile || _wPat.mobile_number)) || "",
                    title: _isCred ? `Wallet Credited (+₹${_cleanAmt})` : `Wallet Deducted (-₹${_cleanAmt})`,
                    body: `Reason: ${_cleanReason}. Updated balance: ₹${res.newBalance}.`,
                    url: "/patient_dashboard/patient_dashboard.html#wallet",
                    type: "wallet"
                });
            }
            if (typeof window.__bhvRefreshAdminAfterWallet === "function") window.__bhvRefreshAdminAfterWallet(uid);
        } catch (_wErr) { console.warn("Wallet sync/push hook:", _wErr); }
    } catch (err) {
        showMsg("Wallet adjustment failed: " + err.message, "Wallet Error");
    } finally {
        if (btn) btn.disabled = false;
    }
}
// =======================================================
// BHAVYA DIAGNOSTICS - ADMIN & OPERATIONS PANEL ENGINE
// Part 3 of 3: Sections 10 to 16
// =======================================================

// =======================================================
// 10. PROMO CODE MANAGER & PUSH BROADCAST (WITH BANNER IMAGE)
// =======================================================
function formatPromoRuleBadges(p) {
    const applyOn = String(p.apply_on || "all").toLowerCase();
    const allowCamp = p.allow_camp === true || applyOn === "camp";
    const uf = String(p.user_filter || "all").toLowerCase();
    const ur = String(p.usage_rule || "unlimited").toLowerCase();
    const applyMap = { all: "TESTS + VIP", tests: "TESTS ONLY", vip: "VIP ONLY", camp: "CAMP ONLY" };
    const userMap = {
        all: "All Users",
        withdrawal_accepted: "Withdrawal KYC Only",
        vip: "VIP Only",
        basic: "Basic Only"
    };
    const useMap = {
        unlimited: "Unlimited",
        one_time: "1x Per User",
        first_order: "First Order Only"
    };
    let chips = `<span class="badge b-confirmed">${escapeHtml(applyMap[applyOn] || applyOn.toUpperCase())}</span>`;
    chips += `<div class="promo-meta-chips">`;
    if (allowCamp && applyOn !== "camp") chips += `<span class="promo-chip c-camp">+ Camp Allowed</span>`;
    if (uf !== "all") chips += `<span class="promo-chip c-user">${escapeHtml(userMap[uf] || uf)}</span>`;
    if (ur !== "unlimited") chips += `<span class="promo-chip c-use">${escapeHtml(useMap[ur] || ur)}</span>`;
    chips += `</div>`;
    return chips;
}

function renderPromoTable() {
    const tbody = document.getElementById("promoTableBody");
    if (!tbody) return;

    if (allPromoCodes.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-row-cell" style="text-align:center; padding:24px; color:#64748b;">No promo codes created yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = allPromoCodes.map(p => {
        const isActive = String(p.status || "inactive").toLowerCase() === "active";
        const discTxt = p.discount_type === "percent" ? `${p.discount_value}% OFF` : `₹${p.discount_value} OFF`;
        const cEsc = escapeHtml(p.code);
        return `
        <tr>
            <td data-label="Promo Code"><strong style="color:var(--primary); letter-spacing:0.5px;">${cEsc}</strong></td>
            <td data-label="Applies On">${formatPromoRuleBadges(p)}${typeof formatPromoAudienceBadge === "function" ? formatPromoAudienceBadge(p) : ""}</td>
            <td data-label="Discount"><strong>${escapeHtml(discTxt)}</strong><br><small style="color:#64748b;">Min: ₹${Number(p.min_order || 0)}</small></td>
            <td data-label="Times Used"><strong>${Number(p.used_count || 0)}</strong></td>
            <td data-label="Status"><span class="badge ${isActive ? "b-completed" : "b-cancelled"}">${isActive ? "ACTIVE" : "INACTIVE"}</span></td>
            <td data-label="Actions">
                <div class="actions-wrap">
                    <button class="btn-act btn-blue" onclick="editPromoCode('${cEsc}')"><i class="fas fa-edit"></i> Edit</button>
                    <button class="btn-act ${isActive ? "btn-amber" : "btn-green"}" onclick="togglePromoStatus('${cEsc}', '${isActive ? "inactive" : "active"}')">${isActive ? "Turn OFF" : "Turn ON"}</button>
                    <button class="btn-act btn-red" onclick="deletePromoCode('${cEsc}')"><i class="fas fa-trash"></i> Delete</button>
                </div>
            </td>
        </tr>`;
    }).join("");
}

window.editPromoCode = function (code) {
    if (currentStaff.role !== "super_admin") return;
    const p = allPromoCodes.find(x => String(x.code) === String(code));
    if (!p) return;
    const codeEl = document.getElementById("promoCodeInput");
    if (codeEl) { codeEl.value = p.code; codeEl.focus(); }
    const ao = document.getElementById("promoApplyOn");
    if (ao) ao.value = String(p.apply_on || "all").toLowerCase();
    const ac = document.getElementById("promoAllowCamp");
    if (ac) ac.checked = p.allow_camp === true || String(p.apply_on || "").toLowerCase() === "camp";
    const aud = document.getElementById("promoAudience");
    if (aud) aud.value = String(p.staff_access || "public").toLowerCase();
    const uf = document.getElementById("promoUserFilter");
    if (uf) uf.value = String(p.user_filter || "all").toLowerCase();
    const ur = document.getElementById("promoUsageRule");
    if (ur) ur.value = String(p.usage_rule || "unlimited").toLowerCase();
    const dt = document.getElementById("promoDiscType");
    if (dt) dt.value = String(p.discount_type || "flat").toLowerCase();
    const dv = document.getElementById("promoDiscVal");
    if (dv) dv.value = Number(p.discount_value || 0);
    const mo = document.getElementById("promoMinOrder");
    if (mo) mo.value = Number(p.min_order || 0);
    const rst = document.getElementById("btnResetPromoForm");
    if (rst) rst.style.display = "inline-flex";
    showAdminToast(`Editing ${p.code} — update filters & Save`, "info");
};

window.resetPromoForm = function () {
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    setVal("promoCodeInput", "");
    setVal("promoApplyOn", "all");
    const ac = document.getElementById("promoAllowCamp"); if (ac) ac.checked = false;
    setVal("promoAudience", "public");
    setVal("promoUserFilter", "all");
    setVal("promoUsageRule", "unlimited");
    setVal("promoDiscType", "flat");
    setVal("promoDiscVal", "");
    setVal("promoMinOrder", "0");
    const rst = document.getElementById("btnResetPromoForm"); if (rst) rst.style.display = "none";
};

async function savePromoCode() {
    if (currentStaff.role !== "super_admin") return;
    const code = document.getElementById("promoCodeInput").value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    const applyOn = document.getElementById("promoApplyOn").value;
    const allowCamp = Boolean(document.getElementById("promoAllowCamp")?.checked) || applyOn === "camp";
    const staffAccess = String(document.getElementById("promoAudience")?.value || "public").toLowerCase();
    const userFilter = String(document.getElementById("promoUserFilter")?.value || "all").toLowerCase();
    const usageRule = String(document.getElementById("promoUsageRule")?.value || "unlimited").toLowerCase();
    const discType = document.getElementById("promoDiscType").value;
    const discVal = Number(document.getElementById("promoDiscVal").value || 0);
    const minOrder = Number(document.getElementById("promoMinOrder").value || 0);

    if (!code || discVal <= 0) return showMsg("Enter a valid Promo Code and Discount Value.", "Invalid Input");

    const existing = allPromoCodes.find(x => String(x.code) === code);
    await db.collection("promo_codes").doc(code).set({
        code: code,
        apply_on: applyOn,
        allow_camp: allowCamp,
        staff_access: staffAccess,
        user_filter: userFilter,
        usage_rule: usageRule,
        discount_type: discType,
        discount_value: discVal,
        min_order: minOrder,
        status: "active",
        used_count: existing ? Number(existing.used_count || 0) : 0,
        updated_at: firebase.firestore.FieldValue.serverTimestamp(),
        created_at: existing?.created_at || firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    resetPromoForm();
    showAdminToast(`Promo Code ${code} saved & activated!`, "success");
}

async function togglePromoStatus(code, nextStatus) {
    if (currentStaff.role !== "super_admin") return;
    await db.collection("promo_codes").doc(code).update({ status: nextStatus });
    showAdminToast(`Code ${code} set to ${nextStatus.toUpperCase()}`, "success");
}

async function deletePromoCode(code) {
    if (currentStaff.role !== "super_admin") return;
    if (!confirm(`Delete promo code ${code}?`)) return;
    await db.collection("promo_codes").doc(code).delete();
    showAdminToast(`Deleted ${code}`, "error");
}

function renderPushHistoryTable() {
    const tbody = document.getElementById("pushHistoryBody");
    if (!tbody) return;

    if (allPushLogs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-row-cell" style="text-align:center; padding:24px; color:#64748b;">No push notifications sent yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = allPushLogs.slice(0, 30).map(p => {
        const st = String(p.status || "pending").toLowerCase();
        const badge = st === "sent" ? "b-completed" : (st === "error" ? "b-cancelled" : "b-pending");
        const targetTxt = p.target === "all" ? "ALL APP USERS" : (p.mobile || p.uid || "User");
        const bannerThumb = (p.image_url && String(p.image_url).startsWith("http"))
            ? `<div style="margin-top:6px;"><a href="${escapeHtml(p.image_url)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(p.image_url)}" alt="Banner" style="max-height:54px; max-width:120px; border-radius:7px; border:1px solid #cbd5e1; object-fit:cover; display:block;"></a></div>`
            : "";

        return `
        <tr>
            <td data-label="Date"><small>${formatDateDisplay(p.created_at || p.processed_at)}</small></td>
            <td data-label="Target"><span class="badge b-confirmed">${escapeHtml(targetTxt)}</span><br><small style="color:#64748b;">${escapeHtml(String(p.type || "general").toUpperCase())}</small></td>
            <td data-label="Message & Banner"><strong>${escapeHtml(p.title || "-")}</strong><br><small style="color:#475569;">${escapeHtml(p.body || "-")}</small>${bannerThumb}</td>
            <td data-label="Status"><span class="badge ${badge}">${escapeHtml(st)}</span>${p.sent_count !== undefined ? `<br><small style="color:#059669; font-weight:700;">Delivered: ${Number(p.sent_count || 0)}</small>` : ""}</td>
        </tr>`;
    }).join("");
}

async function sendBroadcastPushNotification() {
    if (currentStaff.role !== "super_admin") return;
    const title = document.getElementById("pushTitleInput").value.trim();
    const body = document.getElementById("pushBodyInput").value.trim();
    const url = document.getElementById("pushUrlSelect").value;
    const fileInput = document.getElementById("pushBannerFileInput");
    const manualImgUrl = String(document.getElementById("pushBannerUrlInput")?.value || "").trim();

    if (!title || !body) {
        return showMsg("Please enter both Notification Title and Message.", "Missing Details");
    }

    const hasBannerFile = !!(fileInput && fileInput.files && fileInput.files.length > 0);
    const bannerConfirmNote = (hasBannerFile || manualImgUrl.startsWith("http")) ? "\nBanner Image: Attached ✅" : "";

    if (!confirm(`Send this closed-app Push Notification to ALL registered Bhavya Diagnostics app users?\n\nTitle: ${title}\nMessage: ${body}${bannerConfirmNote}`)) {
        return;
    }

    const btn = document.getElementById("btnSendBroadcastPush");
    btn.disabled = true;
    btn.innerHTML = hasBannerFile
        ? '<i class="fas fa-spinner fa-spin"></i> Uploading Banner & Sending...'
        : '<i class="fas fa-spinner fa-spin"></i> Sending...';

    try {
        let finalImageUrl = manualImgUrl.startsWith("http") ? manualImgUrl : "";

        if (hasBannerFile) {
            if (!storage) throw new Error("Firebase Storage unavailable for banner upload.");
            const file = fileInput.files[0];
            const safeName = `banner_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
            const uploadSnap = await storage.ref().child(`push_banners/${safeName}`).put(file);
            finalImageUrl = await uploadSnap.ref.getDownloadURL();
        }

        await queuePushNotification({
            target: "all",
            title: title,
            body: body,
            url: url,
            type: "promo",
            image_url: finalImageUrl
        });

        document.getElementById("pushTitleInput").value = "";
        document.getElementById("pushBodyInput").value = "";
        if (typeof clearPushBannerSelection === "function") clearPushBannerSelection();

        showAdminToast(
            finalImageUrl
                ? "🔔 Rich Image Push Notification queued for all app users!"
                : "🔔 Broadcast Push Notification queued for all app users!",
            "success"
        );
    } catch (err) {
        showMsg("Error sending push alert: " + err.message, "Error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-paper-plane"></i> Send Push Notification to All App Users';
    }
}

// =======================================================
// 11. WALLET & WITHDRAWALS (SUPER ADMIN ONLY)
// =======================================================
function switchWithdrawSubTab(sub) {
    currentWithdrawSub = sub;
    document.getElementById("subtab-kyc").classList.toggle("active", sub === "kyc");
    document.getElementById("subtab-payouts").classList.toggle("active", sub === "payouts");
    renderWithdrawalsTable();
}

function renderWithdrawalsTable() {
    const thead = document.getElementById("withdrawTableHead");
    const tbody = document.getElementById("withdrawTableBody");
    const filter = document.getElementById("withdrawStatusFilter").value;
    if (!thead || !tbody) return;

    if (currentWithdrawSub === "kyc") {
        thead.innerHTML = `<tr><th>Date</th><th>User ID</th><th>Name &amp; Profession</th><th>UPI / QR</th><th>Status</th><th>Action</th></tr>`;
        const list = allKycProfiles.filter(item => {
            if (filter === "ALL") return true;
            const st = String(item.status || "Pending").toLowerCase();
            const hasPendingEdit = String(item.pending_edit?.status || "").toLowerCase() === "pending";
            return filter === "Pending" ? (st === "pending" || hasPendingEdit) : (st === "approved" || st === "paid");
        });

        if (list.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row-cell" style="text-align:center; padding:24px; color:#64748b;">No KYC requests found.</td></tr>`;
            return;
        }

        tbody.innerHTML = list.map(req => {
            const st = String(req.status || "Pending");
            const isApproved = st.toLowerCase() === "approved";
            return `
            <tr>
                <td data-label="Date">${formatDateDisplay(req.created_at || req.timestamp)}</td>
                <td data-label="User ID"><strong>${escapeHtml(req.user_id || req.userId || "-")}</strong></td>
                <td data-label="Name & Profession"><strong>${escapeHtml(req.full_name || req.fullName || "-")}</strong><br><small>${escapeHtml(req.profession || "")}</small></td>
                <td data-label="UPI & Documents">UPI: <strong>${escapeHtml(req.upi_id || req.upiId || "-")}</strong><br><small>${req.user_image ? `<a href="${escapeHtml(req.user_image)}" target="_blank">Photo</a> | ` : ""}${req.prof_doc ? `<a href="${escapeHtml(req.prof_doc)}" target="_blank">Doc</a> | ` : ""}${req.qr_code ? `<a href="${escapeHtml(req.qr_code)}" target="_blank">QR</a>` : ""}</small></td>
                <td data-label="Status">
                    <span class="badge ${isApproved ? "b-completed" : "b-pending"}">${escapeHtml(st)}</span>${isApproved ? (req.camp_comm_enabled === true ? ' <span class="badge b-completed" style="background:#dcfce7;color:#166534;">Camp 5% ON</span>' : ' <span class="badge" style="background:#f1f5f9;color:#64748b;">Camp 5% OFF</span>') : ""}
                    ${isApproved ? (
                        req.banner_verified === true
                            ? `<br><span class="pr-banner-pill pr-b-ok">Banner Verified</span> <span class="pr-banner-pill ${req.gift_collection_mode === "home_approved" ? "pr-m-home" : "pr-m-center"}">${req.gift_collection_mode === "home_approved" ? "Home OK" : "Center Only"}</span>`
                            : `<br><span class="pr-banner-pill pr-b-pend">Banner Pending</span>`
                    ) : ""}
                    ${String(req.pending_edit?.status || "").toLowerCase() === "pending" ? `<div style="margin-top:5px; padding:5px 7px; background:#fef3c7; border:1px solid #fde68a; border-radius:7px; font-size:11px; color:#92400e;"><b>Edit Req:</b> UPI <code>${escapeHtml(req.pending_edit.upi_id || "-")}</code>${req.pending_edit.full_name ? " • " + escapeHtml(req.pending_edit.full_name) : ""}${req.pending_edit.qr_code ? ` • <a href="${escapeHtml(req.pending_edit.qr_code)}" target="_blank">New QR</a>` : ""}</div>` : ""}
                </td>
                <td data-label="Action">
                    <div class="actions-wrap">
                        ${!isApproved ? `<button class="btn-act btn-blue" onclick="approveKycProfile('${escapeHtml(req.docId)}', '${escapeHtml(req.uid || "")}')">Approve KYC</button>` : ""}
                        ${String(req.pending_edit?.status || "").toLowerCase() === "pending" ? `<button class="btn-act btn-green" onclick="reviewProfileEditRequest('${escapeHtml(req.uid || req.docId)}', 'approve')">Approve Edit</button><button class="btn-act btn-red" onclick="reviewProfileEditRequest('${escapeHtml(req.uid || req.docId)}', 'reject')">Reject Edit</button>` : ""}
                        ${isApproved && currentStaff.role === "super_admin" ? `<button class="btn-act ${req.camp_comm_enabled === true ? 'btn-red' : 'btn-blue'}" onclick="togglePartnerCampComm('${escapeHtml(req.uid || req.docId)}', ${req.camp_comm_enabled === true ? 'false' : 'true'}, '${escapeHtml(String(req.full_name || req.fullName || 'Partner').replace(/'/g, ''))}')"><i class="fas fa-campground"></i> ${req.camp_comm_enabled === true ? 'Camp 5%: OFF' : 'Camp 5%: ON'}</button>` : ""}
                        ${isApproved ? `<button class="btn-act btn-green" onclick="openBannerVerifyModal('${escapeHtml(req.uid || req.docId)}', '${escapeHtml(req.full_name || req.fullName || "Partner")}', '${escapeHtml(req.user_id || req.userId || "")}', '${escapeHtml(req.banner_status || (req.banner_verified ? "verified" : "pending"))}', '${escapeHtml(req.gift_collection_mode || "center_only")}', '${escapeHtml(String(req.banner_admin_note || "").replace(/'/g, ""))}')">${req.banner_verified ? "Edit Banner" : "Verify Banner"}</button><button class="btn-act btn-blue" onclick="adminDirectEditUpi('${escapeHtml(req.uid || req.docId)}', '${escapeHtml(req.upi_id || "")}')">Edit UPI</button><button class="btn-act btn-red" onclick="adminAllowReKyc('${escapeHtml(req.uid || req.docId)}')">Allow Re-KYC</button>` : ""}
                    </div>
                </td>
            </tr>`;
        }).join("");
    } else {
        thead.innerHTML = `<tr><th>Date</th><th>User ID</th><th>Patient Name</th><th>Amount</th><th>Pay To (UPI)</th><th>UTR / Remarks</th><th>Status</th><th>Action</th></tr>`;
        const list = allPayouts.filter(item => {
            if (filter === "ALL") return true;
            const st = String(item.status || "Pending").toLowerCase();
            return filter === "Pending" ? st === "pending" : (st === "approved" || st === "paid");
        });

        if (list.length === 0) {
            tbody.innerHTML = `<tr><td colspan="8" class="empty-row-cell" style="text-align:center; padding:24px; color:#64748b;">No payout requests found.</td></tr>`;
            return;
        }

        tbody.innerHTML = list.map(req => {
            const st = String(req.status || "Pending");
            const stLow = st.toLowerCase();
            const isPaid = stLow === "paid";
            const isRej = stLow === "rejected";
            const upiRaw = String(req.upi_id || req.upiId || "").trim();
            const hasValidUpi = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,40}$/.test(upiRaw);
            const amtNum = Number(req.amount || 0);
            const upiDeepLink = hasValidUpi
                ? `upi://pay?pa=${encodeURIComponent(upiRaw)}&pn=${encodeURIComponent(String(req.patient_name || req.patientName || "Bhavya Partner").slice(0, 40))}&am=${amtNum}&cu=INR&tn=${encodeURIComponent("Bhavya Referral Payout " + req.docId.slice(-6))}`
                : "";
            const badgeCls = isPaid ? "b-completed" : (isRej ? "b-cancelled" : "b-pending");
            const srcBadge = req.source === "admin_direct" ? '<br><small style="color:#0369a1;font-weight:700;">Direct Admin Payout</small>' : "";
            const actHtml = isPaid
                ? "Paid ✅"
                : (isRej
                    ? '<span style="color:#b91c1c;font-weight:700;">Rejected (Refunded)</span>'
                    : `<div class="actions-wrap">
                        <button type="button" class="btn-act btn-outline" onclick="openMemberHistoryFromPayout('${escapeHtml(req.mobile || req.uid || req.user_id || req.patient_name || "")}')"><i class="fas fa-history"></i> Check History</button>
                        ${upiDeepLink ? `<a href="${upiDeepLink}" class="btn-act btn-blue" style="text-decoration:none;"><i class="fas fa-mobile-alt"></i> Pay via UPI</a>` : ""}
                        <button class="btn-act btn-green" onclick="markPayoutPaid('${escapeHtml(req.docId)}')">Mark Paid (UTR)</button>
                        <button class="btn-act btn-red" onclick="rejectPayoutRequest('${escapeHtml(req.docId)}')">Reject &amp; Refund</button>
                       </div>`);
            return `
            <tr>
                <td data-label="Date">${formatDateDisplay(req.created_at || req.timestamp)}${srcBadge}</td>
                <td data-label="User ID"><strong>${escapeHtml(req.user_id || req.userId || "-")}</strong></td>
                <td data-label="Patient Name"><strong>${escapeHtml(req.patient_name || req.patientName || "-")}</strong></td>
                <td data-label="Amount"><strong style="color:var(--danger); font-size:15px;">₹${amtNum}</strong></td>
                <td data-label="Pay To (UPI)"><strong style="color:var(--primary);">${escapeHtml(upiRaw || "-")}</strong>${req.qr_code ? `<br><a href="${escapeHtml(req.qr_code)}" target="_blank" style="font-size:11px;">View QR</a>` : ""}</td>
                <td data-label="UTR / Remarks">${escapeHtml(req.txn_id || req.remarks || "-")}</td>
                <td data-label="Status"><span class="badge ${badgeCls}">${escapeHtml(st)}</span></td>
                <td data-label="Action">${actHtml}</td>
            </tr>`;
        }).join("");
    }
}

async function approveKycProfile(docId, uid) {
    if (currentStaff.role !== "super_admin") return;
    if (!confirm("Approve this KYC profile for wallet withdrawals?")) return;
    const req = allKycProfiles.find(k => k.docId === docId) || {};
    await db.collection("withdrawal_profiles").doc(docId).update({ status: "Approved" });
    if (uid) await db.collection("patients").doc(uid).set({ withdraw: "active" }, { merge: true });

    queuePushNotification({
        uid: uid || req.uid || "",
        mobile: req.mobile || "",
        title: "✅ Withdrawal KYC Approved!",
        body: "Your Partner KYC is approved. You can now withdraw wallet earnings directly to your UPI ID.",
        url: "/withdraw.html",
        type: "wallet"
    });
    showAdminToast("KYC Approved!", "success");
}

async function markPayoutPaid(docId) {
    if (currentStaff.role !== "super_admin") return;
    const req = allPayouts.find(p => p.docId === docId);
    if (!req) return;
    const txnId = prompt(`Enter UPI Transaction ID / UTR for ₹${req.amount} paid to ${req.patient_name || req.patientName}:`);
    if (!txnId || txnId.trim().length < 4) return showMsg("Please enter a valid UPI Transaction ID / UTR (min 4 characters).", "UTR Required");

    try {
        const res = await bhavyaCallWalletOps({
            action: "admin_mark_payout_paid",
            payoutId: docId,
            utr: txnId.trim()
        });
        if (!res || !res.ok) throw new Error(res?.message || "Failed to mark payout paid.");

        if (req.email && req.email.includes("@")) {
            sendAutoEmail({
                type: "contact",
                to: req.email,
                subject: `Wallet Payout of ₹${req.amount} Processed - Bhavya Diagnostics`,
                html: `<p>Dear <b>${escapeHtml(req.patient_name || "Member")}</b>,</p><p>Your withdrawal payout of <b>₹${req.amount}</b> has been transferred to UPI ID <b>${escapeHtml(req.upi_id || "")}</b>.</p><p><b>Transaction ID / UTR:</b> ${escapeHtml(txnId.trim())}</p>`
            });
        }
        queuePushNotification({
            uid: req.uid || "",
            mobile: req.mobile || "",
            title: `Payout of ₹${req.amount} Transferred!`,
            body: `Sent to UPI ${req.upi_id || req.upiId || ""} (UTR: ${txnId.trim()}).`,
            url: "/withdraw.html",
            type: "wallet"
        });
        showAdminToast("Payout marked Paid securely!", "success");
    } catch (err) {
        showMsg("Error marking payout paid: " + err.message, "Payout Error");
    }
}

async function rejectPayoutRequest(docId) {
    if (currentStaff.role !== "super_admin") return;
    const req = allPayouts.find(p => p.docId === docId);
    if (!req) return;
    const reason = prompt(`Reject payout of ₹${req.amount} for ${req.patient_name || req.patientName}?\nThe full ₹${req.amount} will be automatically refunded back to their Withdrawable Wallet.\n\nEnter rejection reason:`);
    if (!reason || reason.trim().length < 3) return;

    try {
        const res = await bhavyaCallWalletOps({
            action: "admin_reject_payout",
            payoutId: docId,
            reason: reason.trim()
        });
        if (!res || !res.ok) throw new Error(res?.message || "Could not reject payout.");
        queuePushNotification({
            uid: req.uid || "",
            mobile: req.mobile || "",
            title: `Withdrawal Request Rejected — ₹${req.amount} Refunded`,
            body: `Reason: ${reason.trim()}. Full ₹${req.amount} has been restored to your Withdrawable Wallet.`,
            url: "/withdraw.html",
            type: "wallet"
        });
        showAdminToast(`Rejected & ₹${req.amount} auto-refunded to wallet!`, "success");
    } catch (err) {
        showMsg("Reject failed: " + err.message, "Reject Error");
    }
}

async function openDirectPayoutFlow(uid) {
    if (currentStaff.role !== "super_admin") return;
    const p = allPatients.find(x => x.uid === uid);
    if (!p) return showMsg("User not found.", "Not Found");
    const totalBal = Number(p.current_wallet_balance ?? p.wallet_balance ?? 0);
    const withBal = Math.min(totalBal, Math.max(0, Number(p.withdrawable_balance || 0)));
    if (withBal < 1) {
        return showMsg(`No Withdrawable Referral Balance available for ${p.name || p.patient_name || "this user"}.\nTotal Wallet: ₹${totalBal} (Booking-Only).`, "Zero Withdrawable Balance");
    }
    const kyc = (Array.isArray(allKycProfiles) ? allKycProfiles.find(k => k.uid === uid || k.docId === uid) : null) || {};
    const savedUpi = String(kyc.upi_id || "").trim();

    const amtStr = prompt(
        `DIRECT UPI PAYOUT (ADMIN)\n` +
        `User: ${p.name || p.patient_name || "Member"} (${p.user_id || uid.slice(0, 8)})\n` +
        `Available Withdrawable Balance: ₹${withBal}\n` +
        `Saved UPI ID: ${savedUpi || "Not set"}\n\n` +
        `Enter Payout Amount (₹1 to ₹${withBal}):`,
        String(withBal)
    );
    if (amtStr === null) return;
    const amt = Math.round(Number(amtStr || 0));
    if (!amt || amt < 1 || amt > withBal) {
        return showMsg(`Enter a valid amount between ₹1 and ₹${withBal}.`, "Invalid Amount");
    }

    const upiId = prompt("Confirm UPI ID paid to:", savedUpi || "");
    if (upiId === null) return;
    const cleanUpi = upiId.trim();

    if (/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,40}$/.test(cleanUpi)) {
        const openUpi = confirm(`Open UPI app now to pay ₹${amt} to ${cleanUpi}?\n\nClick OK to open UPI app (or Cancel if you have already paid and want to enter UTR now).`);
        if (openUpi) {
            window.location.href = `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(String(p.name || p.patient_name || "Bhavya Partner").slice(0, 40))}&am=${amt}&cu=INR&tn=${encodeURIComponent("Bhavya Referral Payout")}`;
        }
    }

    const utr = prompt(`Enter UPI Transaction ID / UTR for ₹${amt} paid to ${cleanUpi || "user"} (Wallet will be deducted automatically):`);
    if (!utr || utr.trim().length < 4) return showMsg("Cancelled — valid UTR (min 4 characters) is required to deduct wallet.", "UTR Required");

    try {
        const idemKey = "dp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
        const res = await bhavyaCallWalletOps({
            action: "admin_direct_payout",
            targetUid: uid,
            amount: amt,
            upiId: cleanUpi,
            utr: utr.trim(),
            idempotencyKey: idemKey
        });
        if (!res || !res.ok) throw new Error(res?.message || "Direct payout failed.");
        queuePushNotification({
            uid,
            mobile: p.mobile || p.mobile_number || "",
            title: `Direct Payout of ₹${amt} Transferred!`,
            body: `Paid to ${res.upiId} (UTR: ${utr.trim()}). Remaining withdrawable balance: ₹${res.newWithdrawableBalance}.`,
            url: "/withdraw.html",
            type: "wallet"
        });
        showAdminToast(`Direct Payout ₹${amt} recorded & wallet deducted automatically!`, "success");
    } catch (err) {
        showMsg("Direct Payout failed: " + err.message, "Payout Error");
    }
}

async function bhvTriggerQrCommission(orderId) {
    try {
        const oid = String(orderId || "").trim();
        if (!oid || /^CMP-/i.test(oid)) return;
        const res = await bhavyaCallWalletOps({ action: "credit_qr_commission", orderId: oid });
        if (res && res.credited && Number(res.amount || 0) > 0) {
            showAdminToast(`Referral Commission ₹${res.amount} (${res.ratePct}%) auto-credited!`, "success");
            const refPat = Array.isArray(allPatients) ? allPatients.find(p => p.uid === res.referrerUid) : null;
            if (typeof queuePushNotification === "function") {
                queuePushNotification({
                    uid: res.referrerUid || "",
                    mobile: (refPat && (refPat.mobile || refPat.mobile_number)) || "",
                    title: `₹${res.amount} Referral Commission Credited!`,
                    body: `You earned ${res.ratePct}% commission on completed Order #${oid}. Added to your Withdrawable Wallet.`,
                    url: "/referral/share.html",
                    type: "wallet"
                });
            }
        }
    } catch (e) {
        console.warn("QR commission check note:", e && e.message);
    }
}

// =======================================================
// 12. PRESCRIPTIONS, SUPPORT QUERIES (WITH PUSH ALERT) & REVIEWS
// =======================================================
function switchSupportSubTab(sub) {
    document.getElementById("subtab-rx").classList.toggle("active", sub === "rx");
    document.getElementById("subtab-tickets").classList.toggle("active", sub === "tickets");
    const revTab = document.getElementById("subtab-reviews");
    if (revTab) revTab.classList.toggle("active", sub === "reviews");

    document.getElementById("subpanel-rx").style.display = sub === "rx" ? "block" : "none";
    document.getElementById("subpanel-tickets").style.display = sub === "tickets" ? "block" : "none";
    const revPanel = document.getElementById("subpanel-reviews");
    if (revPanel) revPanel.style.display = sub === "reviews" ? "block" : "none";

    if (sub === "reviews") renderPatientReviewsTable();
}

function renderRxAndSupportTables() {
    const rxBody = document.getElementById("rxTableBody");
    const supBody = document.getElementById("supportTableBody");

    if (rxBody) {
        if (allPrescriptions.length === 0) {
            rxBody.innerHTML = `<tr><td colspan="6" class="empty-row-cell" style="text-align:center; padding:24px; color:#64748b;">No prescriptions uploaded yet.</td></tr>`;
        } else {
            rxBody.innerHTML = allPrescriptions.map(r => {
                const st = String(r.status || "Pending");
                const fileUrl = r.prescription_url || r.file_url || "";
                return `
                <tr>
                    <td data-label="RX ID & Date"><strong>${escapeHtml(r.prescription_id || r.docId)}</strong><br><small>${formatDateDisplay(r.created_at || r.upload_date)}</small></td>
                    <td data-label="Patient"><strong>${escapeHtml(r.patient_name || r.user_id || "Guest")}</strong><br><small>📞 ${escapeHtml(r.mobile || r.mobile_number || "-")}</small></td>
                    <td data-label="Prescription">${fileUrl ? `<a href="${escapeHtml(fileUrl)}" target="_blank" class="btn-act btn-gray">View Prescription</a>` : "N/A"}</td>
                    <td data-label="Notes"><small>${escapeHtml(r.notes || r.patient_notes || "-")}</small></td>
                    <td data-label="Status"><span class="badge ${st.toLowerCase() === "completed" ? "b-completed" : "b-pending"}">${escapeHtml(st)}</span></td>
                    <td data-label="Action">${st.toLowerCase() !== "completed" ? `<button class="btn-act btn-green" onclick="markRxCompleted('${escapeHtml(r.docId)}')">Mark Processed</button>` : "Done"}</td>
                </tr>`;
            }).join("");
        }
    }

    if (supBody) {
        if (allSupportQueries.length === 0) {
            supBody.innerHTML = `<tr><td colspan="6" class="empty-row-cell" style="text-align:center; padding:24px; color:#64748b;">No support tickets found.</td></tr>`;
        } else {
            supBody.innerHTML = allSupportQueries.map(q => {
                const st = String(q.status || "Open");
                const isRes = st.toLowerCase() === "resolved";
                const replyNote = q.admin_reply
                    ? `<div style="margin-top:5px; font-size:11.5px; color:#065f46; background:#ecfdf5; border:1px solid #a7f3d0; padding:5px 8px; border-radius:6px;"><b>Reply:</b> ${escapeHtml(q.admin_reply)}</div>`
                    : "";
                return `
                <tr>
                    <td data-label="Ticket & Date"><strong>${escapeHtml(q.ticket_id || q.docId)}</strong><br><small>${formatDateDisplay(q.created_at || q.date)}</small></td>
                    <td data-label="User Info"><strong>${escapeHtml(q.name || "-")}</strong><br><small>📞 ${escapeHtml(q.mobile || "-")}</small></td>
                    <td data-label="Issue & Order"><strong>${escapeHtml(q.issue_type || "-")}</strong><br><small>Order: ${escapeHtml(q.order_id || "N/A")}</small></td>
                    <td data-label="Message"><small>${escapeHtml(q.message || "-")}</small>${replyNote}</td>
                    <td data-label="Status"><span class="badge ${isRes ? "b-completed" : "b-pending"}">${escapeHtml(st)}</span></td>
                    <td data-label="Action">${!isRes ? `<button class="btn-act btn-green" onclick="resolveTicket('${escapeHtml(q.docId)}')">Reply &amp; Resolve</button>` : "Resolved ✅"}</td>
                </tr>`;
            }).join("");
        }
    }
}

function renderPatientReviewsTable() {
    const tbody = document.getElementById("reviewsTableBody");
    const avgEl = document.getElementById("kpiAvgRating");
    const totalEl = document.getElementById("kpiTotalReviews");
    if (!tbody) return;

    const reviewed = allBookings.filter(b => Number(b.rating) > 0);

    if (totalEl) totalEl.innerText = reviewed.length;
    if (avgEl) {
        const avg = reviewed.length
            ? (reviewed.reduce((s, b) => s + Number(b.rating || 0), 0) / reviewed.length).toFixed(1)
            : "0.0";
        avgEl.innerText = `${avg} ★`;
    }

    if (reviewed.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="empty-row-cell" style="text-align:center; padding:26px; color:#64748b;">No patient reviews submitted yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = reviewed.map(b => {
        const items = Array.isArray(b.cart_items) ? b.cart_items : [];
        const testsStr = items.map(i => i.service_name || "Test").join(", ") || "Diagnostic Order";
        const labsStr = [...new Set(items.map(i => i.selected_lab_name).filter(Boolean))].join(", ") || "Bhavya Diagnostics";
        const revDate = formatDateDisplay(b.feedback_at || b.completed_at || b.created_at);

        return `
        <tr>
            <td data-label="Order & Date"><strong>#${escapeHtml(b.order_id || b.docId)}</strong><br><small style="color:#64748b;">${revDate}</small></td>
            <td data-label="Patient"><strong>${escapeHtml(b.patient_name || "Patient")}</strong><br><small>📞 ${escapeHtml(b.mobile || "-")}</small></td>
            <td data-label="Tests & Lab"><div>${escapeHtml(testsStr)}</div><small style="color:var(--primary); font-weight:700;">${escapeHtml(labsStr)}</small></td>
            <td data-label="Rating"><span style="color:#d97706; font-size:15px; font-weight:800;">${renderStarsHtml(b.rating)}</span><br><small style="font-weight:700;">${Number(b.rating)} / 5</small></td>
            <td data-label="Comment">${b.feedback ? `<div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:8px 10px; font-size:12.5px;">"${escapeHtml(b.feedback)}"</div>` : `<small style="color:#94a3b8;">No written comment</small>`}</td>
        </tr>`;
    }).join("");
}

async function markRxCompleted(docId) {
    await db.collection("prescriptions").doc(docId).update({ status: "Completed" });
    try {
        if (typeof queuePushNotification === "function") {
            const _rxSnap = await db.collection("prescriptions").doc(docId).get().catch(() => null);
            const _rx = (_rxSnap && _rxSnap.exists) ? (_rxSnap.data() || {}) : {};
            queuePushNotification({
                uid: _rx.uid || "",
                mobile: _rx.mobile || _rx.mobile_number || _rx.phone || "",
                title: "Prescription Reviewed",
                body: "Your uploaded prescription has been processed by Bhavya Diagnostics. Open Dashboard for details.",
                url: "/patient_dashboard/patient_dashboard.html#overview",
                type: "prescription"
            });
        }
    } catch (_rxPushErr) { console.warn("Rx push:", _rxPushErr); }
    showAdminToast("Prescription marked Processed", "success");
}

async function resolveTicket(docId) {
    const ticket = allSupportQueries.find(q => q.docId === docId);
    const reply = prompt(
        "Enter resolution / reply message for patient (shown live on their Patient Dashboard & Bell):",
        "Your query has been resolved. Thank you for contacting Bhavya Diagnostics."
    );
    if (reply === null) return;

    await db.collection("support_queries").doc(docId).update({
        status: "Resolved",
        admin_reply: reply.trim(),
        resolved_by: currentStaff.name,
        resolved_at: firebase.firestore.FieldValue.serverTimestamp()
    });

    if (ticket) {
        const ticketNo = ticket.ticket_id || docId;
        if (ticket.email && ticket.email.includes("@")) {
            await sendAutoEmail({
                type: "contact",
                to: ticket.email,
                subject: `Support Ticket Resolved (#${ticketNo}) - Bhavya Diagnostics`,
                html: `<p>Dear <b>${escapeHtml(ticket.name || "Patient")}</b>,</p>
                       <p>Your support ticket <b>#${escapeHtml(ticketNo)}</b> (${escapeHtml(ticket.issue_type || "")}) has been marked <b>Resolved</b>.</p>
                       ${reply.trim() ? `<p><b>Support Response:</b> ${escapeHtml(reply.trim())}</p>` : ""}
                       <p style="font-size:12px;color:#64748b;">Bhavya Diagnostics Bahadurgarh • Helpline: 89501 12467</p>`
            });
        }

        queuePushNotification({
            uid: ticket.uid || "",
            mobile: ticket.mobile || "",
            title: `✅ Support Ticket Resolved (#${ticketNo})`,
            body: reply.trim() || "Your help ticket has been resolved. View response in Dashboard → Help.",
            url: "/patient_dashboard/patient_dashboard.html",
            type: "support"
        });
    }
    showAdminToast("Ticket Resolved & Patient Notified (Dashboard + Bell + Email)", "success");
}

// =======================================================
// 13. PROFIT & LOSS ACCOUNTING (ACTIVE + EXPIRED 6M VIP SAFE)
// =======================================================
function toggleCustomPnlDates() {
    const period = document.getElementById("pnlPeriodFilter").value;
    document.getElementById("pnlStartDate").style.display = period === "custom" ? "inline-block" : "none";
    document.getElementById("pnlEndDate").style.display = period === "custom" ? "inline-block" : "none";
}

function isDateInPnlRange(isoDateStr) {
    const period = document.getElementById("pnlPeriodFilter").value;
    if (period === "all") return true;
    if (!isoDateStr) return false;

    const todayIso = getTodayIsoLocal();
    if (period === "today") return isoDateStr === todayIso;
    if (period === "month") return isoDateStr.slice(0, 7) === todayIso.slice(0, 7);
    if (period === "custom") {
        const s = document.getElementById("pnlStartDate").value;
        const e = document.getElementById("pnlEndDate").value;
        if (s && isoDateStr < s) return false;
        if (e && isoDateStr > e) return false;
        return true;
    }
    return true;
}

function getPnlComputedSnapshot() {
    let bookingRev = 0;
    let bookingLabCost = 0;
    let pendingDueAmt = 0;
    let pendingDueCount = 0;
    let refundedExcludedCount = 0;
    let refundedExcludedAmt = 0;

    allBookings.forEach(b => {
        const st = String(b.status || "").toLowerCase();
        if (st.includes("cancel")) return;
        if (!isDateInPnlRange(b.isoDate)) return;

        const amt = Math.max(0, Number(b.final_total ?? b.final_payable ?? 0) || 0);
        const billState = v8mBill(b);
        const isRefundOrReview = !!b.refund_status || !!b.payment_lock || billState.startsWith("REFUND") || billState === "REVIEW";
        if (isRefundOrReview) {
            refundedExcludedCount++;
            refundedExcludedAmt += amt;
            return;
        }

        const isCompleted = st.includes("complete");
        const isPaid = billState.startsWith("PAID");

        if (isPaid) {
            bookingRev += amt;
        } else if (amt > 0) {
            pendingDueAmt += amt;
            pendingDueCount++;
        }

        if (isCompleted && !isVipBloodBooking(b)) {
            bookingLabCost += Number(b.lab_cost || 0);
        }
    });

    let vipRev = 0;
    let vipLabCost = 0;
    allVipRequests.forEach(v => {
        const vSt = String(v.status || "").toLowerCase();
        if (vSt !== "active" && vSt !== "expired") return;
        const vDate = getIsoDateStr(v.approved_at || v.created_at);
        if (!isDateInPnlRange(vDate)) return;
        vipRev += Number(v.amount_paid || 0);

        const mCount = Number(v.member_count || (Array.isArray(v.members) ? v.members.length : 1) || 1);
        const ent = getVipEntitlements(v);
        const vB2b = v.vip_b2b_cost !== undefined
            ? Number(v.vip_b2b_cost)
            : computeVipB2bCost(mCount, ent.include_blood_pkg);
        vipLabCost += vB2b;
    });

    let totalExp = 0;
    const filteredExpenses = allExpenses.filter(e => isDateInPnlRange(e.date));
    filteredExpenses.forEach(e => { totalExp += Number(e.amount || 0); });

    let paidPayouts = 0;
    let paidPayoutsCount = 0;
    if (Array.isArray(allPayouts)) {
        allPayouts.forEach(p => {
            if (String(p.status || "").trim().toLowerCase() !== "paid") return;
            const pDate = getIsoDateStr(p.paid_at || p.updated_at || p.created_at || p.date);
            if (!isDateInPnlRange(pDate)) return;
            paidPayouts += Math.max(0, Number(p.amount || 0) || 0);
            paidPayoutsCount++;
        });
    }

    const totalRevenue = bookingRev + vipRev;
    const totalLabCost = bookingLabCost + vipLabCost;
    const netProfit = totalRevenue - (totalLabCost + totalExp + paidPayouts);

    return {
        bookingRev,
        vipRev,
        totalRevenue,
        bookingLabCost,
        vipLabCost,
        totalLabCost,
        totalExp,
        paidPayouts,
        paidPayoutsCount,
        pendingDueAmt,
        pendingDueCount,
        refundedExcludedCount,
        refundedExcludedAmt,
        netProfit,
        filteredExpenses
    };
}

function calculateProfitAndLoss() {
    if (!hasTabAccess("pnl")) return;

    const period = document.getElementById("pnlPeriodFilter")?.value || "month";
    let needsFullHistory = (period === "all");
    if (period === "custom") {
        const sVal = document.getElementById("pnlStartDate")?.value || "";
        if (sVal) {
            const cutD = new Date(Date.now() - (ADMIN_BOOKING_LIVE_DAYS - 1) * 86400000);
            const cutoffIso = `${cutD.getFullYear()}-${String(cutD.getMonth() + 1).padStart(2, "0")}-${String(cutD.getDate()).padStart(2, "0")}`;
            if (sVal < cutoffIso) needsFullHistory = true;
        }
    }
    if (needsFullHistory && !adminAllHistoryLoaded && !adminLoadingAllHistory && typeof window.loadAllBookingHistory === "function") {
        const pnlTxt = document.getElementById("pnlScopeText");
        if (pnlTxt) pnlTxt.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading full booking history for accurate P&amp;L...';
        void window.loadAllBookingHistory();
    }

    const pnl = getPnlComputedSnapshot();

    document.getElementById("pnlRevenue").innerText = pnl.totalRevenue.toLocaleString("en-IN");
    document.getElementById("pnlRevenueBreakup").innerText = `Paid Bookings: ₹${pnl.bookingRev.toLocaleString("en-IN")} | VIP: ₹${pnl.vipRev.toLocaleString("en-IN")}`;
    document.getElementById("pnlLabCost").innerText = pnl.totalLabCost.toLocaleString("en-IN");

    const costBreakupEl = document.getElementById("pnlLabCostBreakup");
    if (costBreakupEl) {
        costBreakupEl.innerText = `Bookings: ₹${pnl.bookingLabCost.toLocaleString("en-IN")} | VIP (₹800/M): ₹${pnl.vipLabCost.toLocaleString("en-IN")}`;
    }

    document.getElementById("pnlExpenses").innerText = pnl.totalExp.toLocaleString("en-IN");
    document.getElementById("pnlNetProfit").innerText = pnl.netProfit.toLocaleString("en-IN");

    const dueEl = document.getElementById("pnlPendingDue");
    const dueMetaEl = document.getElementById("pnlPendingDueMeta");
    if (dueEl) dueEl.innerText = "₹" + pnl.pendingDueAmt.toLocaleString("en-IN");
    if (dueMetaEl) dueMetaEl.innerText = `${pnl.pendingDueCount} order${pnl.pendingDueCount === 1 ? "" : "s"} awaiting payment`;

    const payEl = document.getElementById("pnlWalletPayouts");
    const payMetaEl = document.getElementById("pnlWalletPayoutsMeta");
    if (payEl) payEl.innerText = "₹" + pnl.paidPayouts.toLocaleString("en-IN");
    if (payMetaEl) payMetaEl.innerText = `${pnl.paidPayoutsCount} payout${pnl.paidPayoutsCount === 1 ? "" : "s"} transferred • Do not re-add in Expenses`;

    const refEl = document.getElementById("pnlRefundedExcluded");
    const refMetaEl = document.getElementById("pnlRefundedExcludedMeta");
    if (refEl) refEl.innerText = String(pnl.refundedExcludedCount);
    if (refMetaEl) refMetaEl.innerText = `₹${pnl.refundedExcludedAmt.toLocaleString("en-IN")} excluded from revenue`;

    const netCard = document.getElementById("pnlNetCard");
    const netValEl = document.getElementById("pnlNetProfit").parentElement;
    const netSub = document.getElementById("pnlNetStatus");

    if (pnl.netProfit >= 0) {
        netCard.style.background = "#f0fdf4";
        netCard.style.borderLeftColor = "var(--success)";
        netValEl.style.color = "var(--success)";
        netSub.innerText = "Paid Revenue − (B2B + Expenses + Payouts)";
    } else {
        netCard.style.background = "#fef2f2";
        netCard.style.borderLeftColor = "var(--danger)";
        netValEl.style.color = "var(--danger)";
        netSub.innerText = "Net Loss in selected period";
    }

    const expBody = document.getElementById("expensesTableBody");
    if (expBody) {
        if (pnl.filteredExpenses.length === 0) {
            expBody.innerHTML = `<tr><td colspan="6" class="empty-row-cell" style="text-align:center; padding:24px; color:#64748b;">No expenses recorded for this period.</td></tr>`;
        } else {
            expBody.innerHTML = pnl.filteredExpenses.map(e => `
                <tr>
                    <td data-label="Date"><strong>${escapeHtml(e.date || "-")}</strong></td>
                    <td data-label="Category"><span class="badge b-confirmed">${escapeHtml(e.category || "Expense")}</span></td>
                    <td data-label="Description">${escapeHtml(e.note || "-")}</td>
                    <td data-label="Amount"><strong style="color:var(--danger);">₹${Number(e.amount || 0)}</strong></td>
                    <td data-label="Added By"><small>${escapeHtml(e.added_by || "Admin")}</small></td>
                    <td data-label="Action"><button class="btn-act btn-red" onclick="deleteClinicExpense('${escapeHtml(e.docId)}')"><i class="fas fa-trash"></i> Delete</button></td>
                </tr>`).join("");
        }
    }
}

function openAddExpenseModal() {
    if (currentStaff.role !== "super_admin") return;
    document.getElementById("expDateInput").value = getTodayIsoLocal();
    document.getElementById("expAmountInput").value = "";
    document.getElementById("expNoteInput").value = "";
    document.getElementById("expenseModal").classList.add("active");
}

async function saveClinicExpense() {
    if (currentStaff.role !== "super_admin") return;
    const date = document.getElementById("expDateInput").value;
    const category = document.getElementById("expCategoryInput").value;
    const amount = Number(document.getElementById("expAmountInput").value || 0);
    const note = document.getElementById("expNoteInput").value.trim();

    if (!date || amount <= 0) return showMsg("Please enter valid Date and Amount.", "Invalid Input");

    const btn = document.getElementById("btnSaveExpense");
    btn.disabled = true;
    try {
        await db.collection("expenses").add({
            date: date,
            category: category,
            amount: amount,
            note: note,
            added_by: currentStaff.name,
            created_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        closeAllModals();
        showAdminToast("Expense saved!", "success");
    } catch (err) {
        showMsg("Error saving expense: " + err.message, "Error");
    } finally {
        btn.disabled = false;
    }
}

async function deleteClinicExpense(docId) {
    if (currentStaff.role !== "super_admin") return;
    if (!confirm("Delete this expense entry?")) return;
    await db.collection("expenses").doc(docId).delete();
    showAdminToast("Expense deleted", "error");
}

// =======================================================
// 14. COMPLETE EXCEL (.XLSX) & PDF DATA EXPORT (WITH WALLET & REFERRAL)
// =======================================================
function openExportDataModal() {
    document.getElementById("exportDataModal").classList.add("active");
}

function triggerMasterExport(format) {
    const scope = document.getElementById("exportDatasetSelect")?.value || "all";
    closeAllModals();
    if (format === "pdf") {
        exportAdminDataToPDF(scope);
    } else {
        exportAdminDataToExcel(scope);
    }
}

function buildBookingsExportRows(list) {
    return list.map(b => ({
        "Order ID": b.order_id || b.docId,
        "Date": formatDateDisplay(b.created_at || b.date),
        "Source": b.booking_source || "online",
        "Patient Name": b.patient_name || "",
        "DOB": b.patient_dob || "",
        "Age": formatAdminBookingAge(b) || b.patient_age || "",
        "Gender": b.patient_gender || "",
        "Mobile": b.mobile || "",
        "Sector / Area": b.area || "",
        "Address": [b.address, b.city, b.pincode].filter(Boolean).join(", "),
        "Tests / Packages": (Array.isArray(b.cart_items) ? b.cart_items : []).map(i => `${i.service_name || ""}${Number(i.qty || 1) > 1 ? " (x" + i.qty + ")" : ""}`).join(" | "),
        "Lab": [...new Set((Array.isArray(b.cart_items) ? b.cart_items : []).map(i => i.selected_lab_name).filter(Boolean))].join(", ") || "Bhavya Diagnostics",
        "Mode": b.fulfillment || "home",
        "Slot": b.slot || `${b.collection_date || ""} ${b.collection_time || ""}`.trim(),
        "Clubbed Visit": b.is_clubbed_visit ? `Yes (#${b.clubbed_with_order_id || ""})` : "No",
        "Pricing Tier": b.pricing_tier || "basic",
        "Wallet Discount (INR)": Number(b.wallet_used ?? b.wallet_discount ?? 0),
        "Referral Discount (INR)": Number(b.referral_discount ?? b.ref_discount ?? 0),
        "Promo Discount (INR)": Number(b.promo_discount || 0),
        "Payable (INR)": Number(b.final_total || 0),
        "B2B Cost (INR)": getBookingEffectiveB2bCost(b),
        "Payment Status": b.payment_status || "DUE",
        "Booking Status": b.status || "Pending"
    }));
}

function buildPatientsExportRows() {
    return allPatients.map(p => {
        const ent = getVipEntitlements(p);
        return {
            "User ID": p.user_id || p.uid,
            "Name": p.name || p.patient_name || "",
            "DOB": p.dob || "",
            "Age": formatAdminBookingAge(p) || p.age || "",
            "Gender": p.gender || "",
            "Mobile": p.mobile || p.mobile_number || "",
            "Email": p.email || "",
            "Sector / Area": p.area || "",
            "Address": [p.address, p.city, p.pincode].filter(Boolean).join(", "),
            "Plan": String(p.current_plan_status || p.plan || "basic").toUpperCase(),
            "VIP Members": Array.isArray(p.vipMembers) ? p.vipMembers.join(", ") : "",
            "VIP Benefits": String(p.current_plan_status || "").toLowerCase() === "vip"
                ? [ent.discount_enabled ? "Discount" : "", ent.include_blood_pkg ? "Blood Pkg" : "", ent.include_ecg_pft_pkg ? "ECG+PFT" : ""].filter(Boolean).join(", ")
                : "-",
            "Wallet Balance (INR)": Number(p.current_wallet_balance ?? p.wallet_balance ?? 0),
            "Account Status": p.status || "active"
        };
    });
}

function buildVipExportRows() {
    return allVipRequests.map(v => {
        const mCount = Number(v.member_count || (Array.isArray(v.members) ? v.members.length : 1));
        const ent = getVipEntitlements(v);
        const b2b = v.vip_b2b_cost !== undefined ? Number(v.vip_b2b_cost) : computeVipB2bCost(mCount, ent.include_blood_pkg);
        return {
            "User ID": v.user_id || v.uid,
            "Applicant": v.patient_name || "",
            "Mobile": v.mobile || "",
            "Members Count": mCount,
            "Covered Members": Array.isArray(v.members) ? v.members.join(", ") : "",
            "Service Mode": v.fulfillment_mode === "center_only" ? "Center Visit Only" : (v.camp_mode_applied ? "Health Camp" : "Home / Center"),
            "Benefits": [ent.discount_enabled ? "Discount" : "", ent.include_blood_pkg ? "Blood Pkg" : "", ent.include_ecg_pft_pkg ? "ECG+PFT" : ""].filter(Boolean).join(", "),
            "Amount Paid (INR)": Number(v.amount_paid || 0),
            "VIP B2B Cost (INR)": b2b,
            "Payment Mode": v.payment_mode_label || v.payment_mode || "",
            "UTR / Ref": v.payment_id || "",
            "Status": v.status || "pending",
            "Start Date": v.start_date || "",
            "End Date": v.end_date || ""
        };
    });
}

function buildPnlExportRows() {
    const pnl = getPnlComputedSnapshot();
    const summaryRows = [
        { "Metric": "Bookings Revenue (INR)", "Amount": pnl.bookingRev },
        { "Metric": "VIP Membership Revenue (INR)", "Amount": pnl.vipRev },
        { "Metric": "Total Revenue (INR)", "Amount": pnl.totalRevenue },
        { "Metric": "Regular Bookings B2B Cost (INR)", "Amount": pnl.bookingLabCost },
        { "Metric": "VIP Package B2B Cost (INR, ₹800/Member)", "Amount": pnl.vipLabCost },
        { "Metric": "Total B2B Lab Cost (INR)", "Amount": pnl.totalLabCost },
        { "Metric": "Total Clinic Expenses (INR)", "Amount": pnl.totalExp },
        { "Metric": "Net Profit / Loss (INR)", "Amount": pnl.netProfit }
    ];
    const expenseRows = pnl.filteredExpenses.map(e => ({
        "Date": e.date || "",
        "Category": e.category || "",
        "Notes": e.note || "",
        "Amount (INR)": Number(e.amount || 0),
        "Added By": e.added_by || ""
    }));
    return { summaryRows, expenseRows };
}

function exportAdminDataToExcel(scope = "all") {
    const dateStamp = getTodayIsoLocal();
    const sheets = [];

    if (scope === "all" || scope === "bookings") {
        const reg = allBookings.filter(b => String(b.booking_source || "").toLowerCase() !== "camp");
        sheets.push({ name: "Bookings", rows: buildBookingsExportRows(reg) });
    }
    if (scope === "all" || scope === "camp") {
        const camp = allBookings.filter(b => String(b.booking_source || "").toLowerCase() === "camp");
        sheets.push({ name: "Health_Camp", rows: buildBookingsExportRows(camp) });
    }
    if (scope === "all" || scope === "patients") {
        sheets.push({ name: "Patients", rows: buildPatientsExportRows() });
    }
    if (scope === "all" || scope === "vip") {
        sheets.push({ name: "VIP_Memberships", rows: buildVipExportRows() });
    }
    if (scope === "all" || scope === "pnl") {
        const { summaryRows, expenseRows } = buildPnlExportRows();
        sheets.push({ name: "PnL_Summary", rows: summaryRows });
        sheets.push({ name: "Expenses", rows: expenseRows });
    }

    if (typeof XLSX !== "undefined") {
        const wb = XLSX.utils.book_new();
        sheets.forEach(s => {
            const safeRows = s.rows.length > 0 ? s.rows : [{ "Status": "No records available" }];
            const ws = XLSX.utils.json_to_sheet(safeRows);
            XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
        });
        XLSX.writeFile(wb, `Bhavya_Diagnostics_${scope.toUpperCase()}_${dateStamp}.xlsx`);
        showAdminToast(`✅ Excel (.xlsx) downloaded!`, "success");
        return;
    }

    const first = sheets[0];
    if (!first || first.rows.length === 0) return showMsg("No records available to export.", "Empty Data");
    const headers = Object.keys(first.rows[0]);
    const csvLines = [headers.join(",")];
    first.rows.forEach(r => {
        csvLines.push(headers.map(h => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(","));
    });
    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Bhavya_Diagnostics_${scope.toUpperCase()}_${dateStamp}.csv`;
    link.click();
    showAdminToast("✅ CSV Backup downloaded!", "success");
}

function buildPrintableHtmlTable(title, rows) {
    if (!rows || rows.length === 0) {
        return `<h3 style="color:#0056b3;margin:18px 0 6px;">${escapeHtml(title)}</h3><p style="font-size:12px;color:#64748b;">No records available.</p>`;
    }
    const cols = Object.keys(rows[0]);
    const ths = cols.map(c => `<th style="padding:6px;border:1px solid #cbd5e1;background:#eff6ff;color:#0056b3;font-size:10px;text-align:left;">${escapeHtml(c)}</th>`).join("");
    const trs = rows.map(r => `<tr>${cols.map(c => `<td style="padding:6px;border:1px solid #e2e8f0;font-size:10px;vertical-align:top;">${escapeHtml(r[c])}</td>`).join("")}</tr>`).join("");
    return `<h3 style="color:#0056b3;margin:18px 0 8px;font-size:14px;">${escapeHtml(title)} (${rows.length})</h3>
            <table style="width:100%;border-collapse:collapse;margin-bottom:14px;"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
}

function exportAdminDataToPDF(scope = "all") {
    const win = window.open("", "_blank", "width=1050,height=820");
    if (!win) return showMsg("Please allow popups in your browser to download PDF.", "Popup Blocked");

    let sectionsHtml = "";
    if (scope === "all" || scope === "bookings") {
        const reg = allBookings.filter(b => String(b.booking_source || "").toLowerCase() !== "camp");
        sectionsHtml += buildPrintableHtmlTable("Regular Bookings", buildBookingsExportRows(reg));
    }
    if (scope === "all" || scope === "camp") {
        const camp = allBookings.filter(b => String(b.booking_source || "").toLowerCase() === "camp");
        sectionsHtml += buildPrintableHtmlTable("Health Camp Bookings", buildBookingsExportRows(camp));
    }
    if (scope === "all" || scope === "patients") {
        sectionsHtml += buildPrintableHtmlTable("All Patients Master List", buildPatientsExportRows());
    }
    if (scope === "all" || scope === "vip") {
        sectionsHtml += buildPrintableHtmlTable("VIP Memberships", buildVipExportRows());
    }
    if (scope === "all" || scope === "pnl") {
        const { summaryRows, expenseRows } = buildPnlExportRows();
        sectionsHtml += buildPrintableHtmlTable("Profit & Loss Summary", summaryRows);
        sectionsHtml += buildPrintableHtmlTable("Clinic Expenses Ledger", expenseRows);
    }

    const genDate = new Date().toLocaleString("en-IN");
    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Bhavya Diagnostics Report (${scope.toUpperCase()})</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 18px; }
    .pdf-head { display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #0056b3; padding-bottom:10px; margin-bottom:14px; }
    @media print { @page { size: landscape; margin: 10mm; } body { margin: 0; } }
  </style>
</head>
<body>
  <div class="pdf-head">
    <div>
      <h2 style="margin:0;color:#0056b3;">BHAVYA DIAGNOSTICS — ADMIN DATA REPORT</h2>
      <div style="font-size:11px;color:#475569;">Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh (HR) • +91 89501 12467</div>
    </div>
    <div style="text-align:right;font-size:11px;color:#475569;">
      <strong>Dataset:</strong> ${escapeHtml(scope.toUpperCase())}<br>
      <strong>Generated:</strong> ${escapeHtml(genDate)}
    </div>
  </div>
  ${sectionsHtml}
  <script>window.onload = function() { setTimeout(function(){ window.print(); }, 350); };<\/script>
</body>
</html>`);
    win.document.close();
}

// =======================================================
// 15. STAFF MANAGEMENT (WITH FCM ROLE SYNC) & 1-YEAR CLEANUP
// =======================================================
async function syncStaffFcmTokenMetadata(email, patchObj) {
    try {
        const snap = await db.collection("admin_fcm_tokens").where("email", "==", email).get();
        if (snap.empty) return;
        const batch = db.batch();
        snap.forEach(doc => batch.set(doc.ref, patchObj, { merge: true }));
        await batch.commit();
    } catch (e) {
        console.warn("Staff FCM token sync skipped:", e.message);
    }
}

function renderStaffTable() {
    const tbody = document.getElementById("staffTableBody");
    if (!tbody) return;

    if (allStaffList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-row-cell" style="text-align:center; padding:24px; color:#64748b;">No staff accounts created yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = allStaffList.map(s => {
        const st = String(s.status || "active").toLowerCase();
        const isSuper = s.role === "super_admin";
        const waOn = isSuper || s.whatsapp_manage === true;
        const waCellHtml = isSuper
            ? `<span class="badge b-completed"><i class="fab fa-whatsapp"></i> Always ON</span>`
            : `<button class="btn-act ${waOn ? "btn-green" : "btn-gray"}" onclick="toggleStaffWhatsappManage('${escapeHtml(s.email)}', ${waOn ? "true" : "false"})"><i class="fab fa-whatsapp"></i> ${waOn ? "ON ✓" : "OFF"}</button>`;
        return `
        <tr>
            <td data-label="Name"><strong>${escapeHtml(s.name || "-")}</strong></td>
            <td data-label="Email">${escapeHtml(s.email)}</td>
            <td data-label="Role">
                <select class="input-ctrl" style="padding:6px 8px; font-size:12px; width:100%;" onchange="changeStaffRole('${escapeHtml(s.email)}', this.value)">
                    <option value="booking_staff" ${s.role === "booking_staff" ? "selected" : ""}>Booking Admin (All Booking Actions)</option>
                    <option value="report_staff" ${s.role === "report_staff" ? "selected" : ""}>Report Team</option>
                    <option value="phlebo_staff" ${s.role === "phlebo_staff" ? "selected" : ""}>Technician / Phlebo</option>
                    <option value="vip_staff" ${s.role === "vip_staff" ? "selected" : ""}>VIP Desk</option>
                    <option value="super_admin" ${s.role === "super_admin" ? "selected" : ""}>Super Admin</option>
                </select>
            </td>
            <td data-label="WhatsApp Inbox">${waCellHtml}</td>
            <td data-label="Status"><span class="badge ${st === "active" ? "b-completed" : "b-cancelled"}">${escapeHtml(st)}</span></td>
            <td data-label="Action">
                <div style="display:flex; gap:5px; flex-wrap:wrap;">
                    <button type="button" class="btn-act btn-blue" style="margin:0;" onclick="openChangeStaffPassModal('${escapeHtml(s.email)}', '${escapeHtml(String(s.name || s.email).replace(/\\/g, "").replace(/'/g, ""))}')"><i class="fas fa-key"></i> Password</button>
                    <button class="btn-act ${st === "active" ? "btn-red" : "btn-green"}" style="margin:0;" onclick="toggleStaffStatus('${escapeHtml(s.email)}', '${st}')">
                        ${st === "active" ? "Deactivate" : "Activate"}
                    </button>
                </div>
            </td>
        </tr>`;
    }).join("");
}

async function changeStaffRole(email, newRole) {
    if (currentStaff.role !== "super_admin") return;
    const upd = { role: newRole };
    if (newRole === "super_admin") upd.whatsapp_manage = true;
    await db.collection("admin_roles").doc(email).update(upd);
    await syncStaffFcmTokenMetadata(email, { role: newRole });
    showAdminToast(`Role & push permissions updated for ${email}`, "success");
}

async function toggleStaffWhatsappManage(email, curAllowed) {
    if (currentStaff.role !== "super_admin") return;
    const next = !curAllowed;
    if (!confirm(`${next ? "ENABLE" : "DISABLE"} WhatsApp Inbox Manage (Chats, Replies, Media & Templates) for ${email}?`)) return;
    await db.collection("admin_roles").doc(email).update({ whatsapp_manage: next });
    showAdminToast(`WhatsApp Inbox ${next ? "ENABLED" : "DISABLED"} for ${email}`, "success");
}

async function createStaffAccount() {
    if (currentStaff.role !== "super_admin") return;

    const name = document.getElementById("newStaffName").value.trim();
    const email = document.getElementById("newStaffEmail").value.trim().toLowerCase();
    const pass = document.getElementById("newStaffPass").value.trim();
    const role = document.getElementById("newStaffRole").value;
    const waManage = (role === "super_admin") || !!document.getElementById("newStaffWaManage")?.checked;

    if (!name || !email || pass.length < 6) {
        return showMsg("Enter Staff Name, valid Email, and Password (minimum 6 characters).", "Invalid Input");
    }

    const btn = document.getElementById("btnCreateStaff");
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
    btn.disabled = true;

    let secondaryApp = null;
    try {
        secondaryApp = firebase.initializeApp(firebaseConfig, "StaffCreator_" + Date.now());
        await secondaryApp.auth().createUserWithEmailAndPassword(email, pass);
        await secondaryApp.auth().signOut();

        await db.collection("admin_roles").doc(email).set({
            name: name,
            email: email,
            role: role,
            whatsapp_manage: waManage,
            status: "active",
            created_by: currentStaff.email,
            created_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        document.getElementById("newStaffName").value = "";
        document.getElementById("newStaffEmail").value = "";
        document.getElementById("newStaffPass").value = "";
        const waCb = document.getElementById("newStaffWaManage");
        if (waCb) waCb.checked = false;

        showMsg(`Staff Account Created!\n\nEmail: ${email}\nPassword: ${pass}\nRole: ${role}\nWhatsApp Inbox: ${waManage ? "Allowed" : "OFF"}`, "✅ Staff Created");
    } catch (err) {
        if (err.code === "auth/email-already-in-use") {
            await db.collection("admin_roles").doc(email).set({
                name: name,
                email: email,
                role: role,
                whatsapp_manage: waManage,
                status: "active"
            }, { merge: true });
            await syncStaffFcmTokenMetadata(email, { role: role, status: "active" });
            showMsg(`Existing user updated!\nRole: ${role}\nWhatsApp Inbox: ${waManage ? "Allowed" : "OFF"}`, "✅ Role Updated");
        } else {
            showMsg("Error creating staff account: " + err.message, "Error");
        }
    } finally {
        if (secondaryApp) {
            try { await secondaryApp.delete(); } catch (e) {}
        }
        btn.innerHTML = '<i class="fas fa-key"></i> Create / Update Staff Account';
        btn.disabled = false;
    }
}

async function toggleStaffStatus(email, curStatus) {
    if (currentStaff.role !== "super_admin") return;
    const next = curStatus === "active" ? "inactive" : "active";
    if (!confirm(`Set ${email} access to ${next.toUpperCase()}?`)) return;
    await db.collection("admin_roles").doc(email).update({ status: next });
    await syncStaffFcmTokenMetadata(email, { status: next });
    showAdminToast(`${email} set to ${next.toUpperCase()}`, "success");
}

function getOneYearCutoffMillis() {
    const d = new Date();
    d.setDate(d.getDate() - 365);
    return d.getTime();
}

async function fetchOldMailDocs(cutoffMillis) {
    try {
        const snap = await db.collection("mail").get();
        const oldMails = [];
        snap.forEach(doc => {
            const d = doc.data();
            const dt = getDateObj((d.delivery && (d.delivery.endTime || d.delivery.startTime)) || d.created_at || d.timestamp);
            if (dt && dt.getTime() < cutoffMillis) {
                oldMails.push(doc.id);
            }
        });
        return oldMails;
    } catch (e) {
        console.warn("Mail scan skipped:", e.message);
        return [];
    }
}

async function scanOldRecords() {
    if (currentStaff.role !== "super_admin") return;
    const el = document.getElementById("cleanupStatusText");
    if (el) el.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Scanning bookings, prescriptions &amp; email logs older than 365 days...';

    const cutoff = getOneYearCutoffMillis();
    const oldBookings = allBookings.filter(b => b.tsMillis > 0 && b.tsMillis < cutoff);
    const oldRx = allPrescriptions.filter(r => {
        const d = getDateObj(r.created_at || r.upload_date);
        return d && d.getTime() < cutoff;
    });
    const oldMailIds = await fetchOldMailDocs(cutoff);

    if (el) {
        el.innerHTML = `Found <strong>${oldBookings.length}</strong> bookings, <strong>${oldRx.length}</strong> prescriptions, and <strong>${oldMailIds.length}</strong> email logs (<code>mail</code>) older than 365 days.`;
    }
}

async function backupAndDeleteOldRecords() {
    if (currentStaff.role !== "super_admin") return;
    const cutoff = getOneYearCutoffMillis();

    const oldBookings = allBookings.filter(b => b.tsMillis > 0 && b.tsMillis < cutoff);
    const oldRx = allPrescriptions.filter(r => {
        const d = getDateObj(r.created_at || r.upload_date);
        return d && d.getTime() < cutoff;
    });
    const oldMailIds = await fetchOldMailDocs(cutoff);

    if (oldBookings.length === 0 && oldRx.length === 0 && oldMailIds.length === 0) {
        return showMsg("No bookings, prescriptions, or email logs older than 365 days found.", "Already Clean");
    }

    if (oldBookings.length > 0) {
        const csvRows = [
            ["Order ID", "Date", "Source", "Patient Name", "DOB", "Age", "Gender", "Mobile", "Area", "Tests", "Status", "Payment Status", "Wallet Discount (INR)", "Referral Discount (INR)", "Final Total (INR)", "B2B Lab Cost (INR)"]
        ];
        oldBookings.forEach(b => {
            const tests = (Array.isArray(b.cart_items) ? b.cart_items : []).map(i => i.service_name || "").join(" | ");
            const row = [
                b.order_id || b.docId,
                b.isoDate || "",
                b.booking_source || "online",
                b.patient_name || "",
                b.patient_dob || "",
                formatAdminBookingAge(b) || b.patient_age || "",
                b.patient_gender || "",
                b.mobile || "",
                b.area || "",
                tests,
                b.status || "",
                b.payment_status || "",
                Number(b.wallet_used ?? b.wallet_discount ?? 0),
                Number(b.referral_discount ?? b.ref_discount ?? 0),
                Number(b.final_total || 0),
                getBookingEffectiveB2bCost(b)
            ].map(v => `"${String(v).replace(/"/g, '""')}"`);
            csvRows.push(row);
        });

        const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `Bhavya_Diagnostics_1Yr_Archive_${getTodayIsoLocal()}.csv`;
        link.click();
    }

    const confirmMsg = `${oldBookings.length > 0 ? "CSV Backup downloaded!\n\n" : ""}Now permanently delete:\n• ${oldBookings.length} old bookings (with PDFs)\n• ${oldRx.length} old prescriptions\n• ${oldMailIds.length} old email logs?`;
    if (!confirm(confirmMsg)) return;

    const btn = document.getElementById("btnBackupAndDeleteOld");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Deleting Old Data...';

    try {
        if (storage) {
            for (const b of oldBookings) {
                const urls = [...getOrderReportUrls(b)];
                if (b.retest_report_url) urls.push(b.retest_report_url);
                for (const u of urls) {
                    if (u && String(u).includes("firebasestorage")) {
                        try { await storage.refFromURL(u).delete(); } catch (e) {}
                    }
                }
            }
        }

        const targets = [
            ...oldBookings.map(b => db.collection("bookings").doc(b.docId)),
            ...oldRx.map(r => db.collection("prescriptions").doc(r.docId)),
            ...oldMailIds.map(id => db.collection("mail").doc(id))
        ];

        for (let i = 0; i < targets.length; i += 450) {
            const batch = db.batch();
            targets.slice(i, i + 450).forEach(ref => batch.delete(ref));
            await batch.commit();
        }

        showMsg(`Backup saved & ${targets.length} records older than 1 year permanently deleted.`, "✅ Cleanup Complete");
        await scanOldRecords();
    } catch (err) {
        showMsg("Cleanup error: " + err.message, "Error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-download"></i> Download CSV Backup &amp; Delete Old Data';
    }
}

// =======================================================
// 16. PATIENT 360° SUPER SEARCH (A TO Z COMPLETE HISTORY)
// =======================================================
let superSearchCurrentKey = "";
let superSearchBookingFilter = "all";
let superSearchWalletTxnsCache = {};

function ssParseVipExpiryMs(vd) {
    if (!vd || typeof vd !== "object") return 0;
    const explicitMs = Number(vd.end_timestamp_ms || 0);
    if (explicitMs > 0) return explicitMs;
    const raw = String(vd.end_date || vd.vip_end_date || "").trim();
    if (!raw || /^(active|pending|n\/a|-|1 year|6 months)$/i.test(raw)) return 0;

    let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999).getTime();

    m = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 23, 59, 59, 999).getTime();

    const parsed = Date.parse(raw);
    if (!isNaN(parsed)) {
        const d = new Date(parsed);
        d.setHours(23, 59, 59, 999);
        return d.getTime();
    }
    return 0;
}

function buildSuperSearchDirectory() {
    const entries = [];
    const seenMobiles = new Set();

    allPatients.forEach(p => {
        const mob10 = String(p.mobile || p.mobile_number || "").replace(/\D/g, "").slice(-10);
        if (mob10.length === 10) seenMobiles.add(mob10);

        const relBookings = allBookings.filter(b =>
            (b.uid && b.uid === p.uid) ||
            (mob10.length === 10 && String(b.mobile || "").replace(/\D/g, "").slice(-10) === mob10)
        );

        const memberNames = [
            ...(Array.isArray(p.vipMembers) ? p.vipMembers : []),
            ...(Array.isArray(p.saved_members) ? p.saved_members.map(m => m.name || "") : [])
        ].filter(Boolean).join(" ");

        const addrBlob = [
            p.area || "", p.address || "", p.city || "", p.pincode || "",
            ...(Array.isArray(p.saved_addresses) ? p.saved_addresses.map(a => `${a.area || ""} ${a.address_line || ""} ${a.pincode || ""}`) : [])
        ].join(" ");

        const orderIdsBlob = relBookings.map(b => `${b.order_id || b.docId} ${b.patient_name || ""}`).join(" ");

        entries.push({
            key: "uid:" + p.uid,
            type: "registered",
            uid: p.uid,
            name: p.name || p.patient_name || "Patient",
            mobile: mob10 || String(p.mobile || p.mobile_number || ""),
            user_id: p.user_id || p.uid.slice(0, 8),
            plan: String(p.current_plan_status || p.plan || "basic").toLowerCase(),
            wallet: Number(p.current_wallet_balance ?? p.wallet_balance ?? 0),
            bookingsCount: relBookings.length,
            dueAmount: relBookings.reduce((s, b) => {
                const st = String(b.status || "").toLowerCase();
                const ps = v8mBill(b);
                return (!st.includes("cancel") && ps === "DUE") ? (s + Number(b.final_total || 0)) : s;
            }, 0),
            patientObj: p,
            searchBlob: `${p.name || ""} ${p.patient_name || ""} ${mob10} ${p.mobile || ""} ${p.user_id || ""} ${p.referral_code || ""} ${p.email || ""} ${memberNames} ${addrBlob} ${orderIdsBlob}`.toLowerCase()
        });
    });

    const walkinGroups = new Map();
    allBookings.forEach(b => {
        if (b.uid && allPatients.some(p => p.uid === b.uid)) return;
        const mob10 = String(b.mobile || "").replace(/\D/g, "").slice(-10);
        if (mob10.length === 10 && seenMobiles.has(mob10)) return;

        const gKey = mob10.length === 10 ? ("mob:" + mob10) : ("ord:" + b.docId);
        if (!walkinGroups.has(gKey)) {
            walkinGroups.set(gKey, {
                key: gKey,
                type: "walkin_only",
                uid: "",
                name: b.patient_name || "Walk-in Patient",
                mobile: mob10 || String(b.mobile || ""),
                user_id: String(b.booking_source || "WALKIN").toUpperCase(),
                plan: "walk-in",
                wallet: 0,
                bookings: []
            });
        }
        walkinGroups.get(gKey).bookings.push(b);
    });

    walkinGroups.forEach(g => {
        const orderBlob = g.bookings.map(b => `${b.order_id || b.docId} ${b.patient_name || ""} ${b.area || ""} ${b.address || ""} ${b.camp_area || ""}`).join(" ");
        entries.push({
            key: g.key,
            type: "walkin_only",
            uid: "",
            name: g.name,
            mobile: g.mobile,
            user_id: g.user_id,
            plan: "walk-in",
            wallet: 0,
            bookingsCount: g.bookings.length,
            dueAmount: g.bookings.reduce((s, b) => {
                const st = String(b.status || "").toLowerCase();
                const ps = v8mBill(b);
                return (!st.includes("cancel") && ps === "DUE") ? (s + Number(b.final_total || 0)) : s;
            }, 0),
            patientObj: null,
            walkinBookings: g.bookings,
            searchBlob: `${g.name} ${g.mobile} ${orderBlob}`.toLowerCase()
        });
    });

    return entries;
}

function handleSuperSearchInput() {
    const q = String(document.getElementById("superSearchInput")?.value || "").toLowerCase().trim();
    const wrap = document.getElementById("superSearchMatchesWrap");
    const listEl = document.getElementById("superSearchMatchesList");
    const titleEl = document.getElementById("superSearchMatchesTitle");
    if (!wrap || !listEl) return;

    if (q.length < 2) {
        wrap.style.display = "none";
        listEl.innerHTML = "";
        return;
    }

    const dir = buildSuperSearchDirectory();
    const matches = dir.filter(e => e.searchBlob.includes(q)).slice(0, 12);

    wrap.style.display = "block";
    if (titleEl) titleEl.innerText = `Matching Patients (${matches.length})`;

    if (matches.length === 0) {
        listEl.innerHTML = `<div class="ss-item-box" style="grid-column:1/-1; text-align:center; color:#64748b; font-weight:700;">No patient, order, or mobile matched "${escapeHtml(q)}".</div>`;
        return;
    }

    listEl.innerHTML = matches.map(m => {
        const planBadge = m.plan === "vip"
            ? `<span class="badge b-completed">VIP</span>`
            : (m.plan === "pending" ? `<span class="badge b-pending">VIP PENDING</span>` : (m.plan === "walk-in" ? `<span class="badge b-sample">WALK-IN</span>` : `<span class="badge b-confirmed">BASIC</span>`));
        const duePill = m.dueAmount > 0
            ? ` <span style="background:#fee2e2; color:#dc2626; font-size:10px; font-weight:800; padding:2px 6px; border-radius:5px;">DUE ₹${m.dueAmount}</span>`
            : "";
        const avatar = (m.patientObj && m.patientObj.image && String(m.patientObj.image).startsWith("data:image"))
            ? m.patientObj.image
            : `https://ui-avatars.com/api/?name=${encodeURIComponent(m.name)}&background=e6f0fa&color=0056b3`;
        const safeKey = escapeHtml(m.key).replace(/'/g, "\\'");

        return `
            <div class="ss-match-card" onclick="openSuperSearchProfile('${safeKey}')">
                <img src="${avatar}" class="patient-avatar" alt="Pic">
                <div style="min-width:0; flex:1;">
                    <div style="font-size:13.5px; font-weight:800; color:var(--text-main); display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                        <span>${escapeHtml(m.name)}</span> ${planBadge}
                    </div>
                    <div style="font-size:11.5px; color:var(--text-muted); font-weight:600; margin-top:2px;">
                        📞 ${escapeHtml(m.mobile || "-")} • ID: <b>${escapeHtml(m.user_id)}</b>
                    </div>
                    <div style="font-size:11px; color:#334155; font-weight:700; margin-top:3px;">
                        Orders: ${m.bookingsCount} • Wallet: ₹${m.wallet}${duePill}
                    </div>
                </div>
                <i class="fas fa-chevron-right" style="color:var(--primary);"></i>
            </div>`;
    }).join("");

    if (matches.length === 1 && (q.length >= 6 || /^ord-|^wlk-|^cmp-/i.test(q))) {
        openSuperSearchProfile(matches[0].key);
    }
}

function clearSuperSearch() {
    const inp = document.getElementById("superSearchInput");
    if (inp) inp.value = "";
    const wrap = document.getElementById("superSearchMatchesWrap");
    if (wrap) wrap.style.display = "none";
    superSearchCurrentKey = "";
    const box = document.getElementById("superSearchProfileContainer");
    if (box) {
        box.innerHTML = `<div class="ss-section-card" style="text-align:center; padding:38px 18px; color:var(--text-muted);">
            <i class="fas fa-user-md" style="font-size:36px; color:#93c5fd; margin-bottom:10px; display:block;"></i>
            <strong style="font-size:15px; color:var(--text-main); display:block; margin-bottom:5px;">Search any patient to view complete A-to-Z record</strong>
            <span style="font-size:12.5px;">Profile, VIP Plan &amp; Expiry, Wallet Balance &amp; Ledger, Pending DUE, All Bookings &amp; Reports, Saved Members, Addresses, Re-tests &amp; Support Tickets.</span>
        </div>`;
    }
}

async function openSuperSearchProfile(key, keepFilter = false) {
    superSearchCurrentKey = key;
    if (!keepFilter) superSearchBookingFilter = "all";

    const dir = buildSuperSearchDirectory();
    const entry = dir.find(e => e.key === key);
    const container = document.getElementById("superSearchProfileContainer");
    if (!entry || !container) return;

    const p = entry.patientObj || {};
    const uid = entry.uid || "";
    const mob10 = String(entry.mobile || "").replace(/\D/g, "").slice(-10);

    const bookings = entry.type === "walkin_only"
        ? (entry.walkinBookings || [])
        : allBookings.filter(b =>
            (uid && b.uid === uid) ||
            (mob10.length === 10 && String(b.mobile || "").replace(/\D/g, "").slice(-10) === mob10)
          );
    bookings.sort((a, b) => (b.tsMillis || 0) - (a.tsMillis || 0));

    const vipReq = uid ? allVipRequests.find(v => v.uid === uid) : null;
    const vipEdits = uid ? allVipEditRequests.filter(r => r.uid === uid) : [];
    const retests = allRetestRequests.filter(r =>
        (uid && r.uid === uid) ||
        (mob10.length === 10 && String(r.mobile || "").replace(/\D/g, "").slice(-10) === mob10)
    );
    const prescriptions = allPrescriptions.filter(r =>
        (uid && r.uid === uid) ||
        (mob10.length === 10 && String(r.mobile || r.mobile_number || "").replace(/\D/g, "").slice(-10) === mob10)
    );
    const tickets = allSupportQueries.filter(q =>
        (uid && q.uid === uid) ||
        (mob10.length === 10 && String(q.mobile || "").replace(/\D/g, "").slice(-10) === mob10)
    );
    const kycDoc = uid ? allKycProfiles.find(k => k.docId === uid || k.uid === uid) : null;
    const payouts = uid ? allPayouts.filter(x => x.uid === uid) : [];

    let totalPaid = 0;
    let totalDue = 0;
    let totalWalletDiscountUsed = 0;
    bookings.forEach(b => {
        const st = String(b.status || "").toLowerCase();
        if (st.includes("cancel")) return;
        const amt = Number(b.final_total || 0);
        const isPaid = v8mBill(b).startsWith("PAID");
        if (isPaid) totalPaid += amt;
        else if (v8mBill(b) === "DUE") totalDue += amt;
        totalWalletDiscountUsed += Number(b.wallet_used ?? b.wallet_discount ?? 0);
    });
    if (vipReq && (String(vipReq.status || "").toLowerCase() === "active" || String(vipReq.status || "").toLowerCase() === "expired")) {
        totalPaid += Number(vipReq.amount_paid || 0);
    }

    const vd = p.vip_details || {};
    const planRaw = entry.plan;
    const startDateStr = vd.start_date || vd.vip_start_date || (vipReq && vipReq.start_date) || "-";
    const endDateStr = vd.end_date || vd.vip_end_date || (vipReq && vipReq.end_date) || "-";
    const expMs = ssParseVipExpiryMs(vd) || ssParseVipExpiryMs(vipReq);
    let expiryDaysHtml = "";
    if (planRaw === "vip" && expMs > 0) {
        const daysLeft = Math.ceil((expMs - Date.now()) / (1000 * 60 * 60 * 24));
        expiryDaysHtml = daysLeft > 0
            ? `<span style="background:#dcfce7; color:#065f46; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:800;">${daysLeft} Days Left</span>`
            : `<span style="background:#fee2e2; color:#991b1b; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:800;">Expired</span>`;
    }

    const avatar = (p.image && String(p.image).startsWith("data:image"))
        ? p.image
        : `https://ui-avatars.com/api/?name=${encodeURIComponent(entry.name)}&background=e6f0fa&color=0056b3`;
    const ageLabel = formatAdminBookingAge(p) || (bookings[0] ? formatAdminBookingAge(bookings[0]) : "");
    const dobLabel = p.dob ? formatShortDob(p.dob) : (bookings[0] && bookings[0].patient_dob ? formatShortDob(bookings[0].patient_dob) : "");
    const genderLabel = p.gender || (bookings[0] && bookings[0].patient_gender) || "";
    const emailLabel = p.email || (bookings[0] && bookings[0].email) || "Not added";
    const refCode = p.referral_code || entry.user_id || "-";

    const isSuperAdmin = currentStaff.role === "super_admin";
    const canBook = canManageSampleCollection();
    const canVip = hasTabAccess("patients");

    const savedMembersArr = Array.isArray(p.saved_members) ? p.saved_members : [];
    const savedAddrArr = getLinkedPatientAddressesList(p);
    const membersHtml = savedMembersArr.length > 0
        ? savedMembersArr.map(m => {
            const mAge = formatAdminBookingAge(m) || (m.age ? `${m.age} Yrs` : "-");
            const isVipM = m.is_vip_member || m.vip_locked;
            return `<div class="ss-item-box" style="${isVipM ? "border-color:#fde68a; background:#fffdf5;" : ""}">
                <strong>${escapeHtml(m.name || "-")}</strong> ${isVipM ? `<span class="badge b-completed" style="font-size:9px;">VIP Locked</span>` : `<span class="badge b-confirmed" style="font-size:9px;">Basic</span>`}
                <div style="color:#64748b; font-size:11.5px; margin-top:2px;">${m.dob ? `DOB: ${escapeHtml(formatShortDob(m.dob))} • ` : ""}${escapeHtml(mAge)} • ${escapeHtml(m.gender || "-")}</div>
            </div>`;
        }).join("")
        : `<div class="ss-item-box" style="color:#64748b;">No saved family members in profile.</div>`;

    const addressesHtml = savedAddrArr.length > 0
        ? savedAddrArr.map((a, idx) => {
            const okPin = isAdminPincodeServiceable(a.pincode);
            const mapUrl = a.map_link || (a.lat && a.lng ? `https://www.google.com/maps?q=${a.lat},${a.lng}` : "");
            return `<div class="ss-item-box">
                <strong>${escapeHtml(a.label || "Home")} ${idx === 0 ? "(Default #1)" : ""}</strong>
                <span class="badge ${okPin ? "b-completed" : "b-pending"}" style="font-size:9px; margin-left:4px;">${okPin ? "Home ✓" : "Centre Only"}</span>
                <div style="color:#334155; font-size:12px; margin-top:3px;">${escapeHtml([a.address_line, a.area, a.city, a.pincode].filter(Boolean).join(", "))}</div>
                ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" style="font-size:11px; color:var(--primary); font-weight:800; text-decoration:none;"><i class="fas fa-map-marker-alt"></i> Open GPS Map</a>` : ""}
            </div>`;
        }).join("")
        : `<div class="ss-item-box" style="color:#64748b;">${escapeHtml((bookings[0] && bookings[0].address) || "No saved address found.")}</div>`;

    const ent = getVipEntitlements(p.vip_entitlements ? p : (vipReq || {}));
    const vipNames = Array.isArray(p.vipMembers) && p.vipMembers.length > 0 ? p.vipMembers : (vipReq && Array.isArray(vipReq.members) ? vipReq.members : []);
    const bloodClaimed = Array.isArray(p.vip_blood_claimed_by) ? p.vip_blood_claimed_by : [];
    const ecgClaimed = Array.isArray(p.vip_ecg_pft_claimed_by) ? p.vip_ecg_pft_claimed_by : [];
    const vipDetailsHtml = `
        <div class="ss-mini-grid">
            <div class="ss-item-box">
                <div><strong>Current Plan:</strong> <span class="badge ${planRaw === "vip" ? "b-completed" : (planRaw === "pending" ? "b-pending" : "b-confirmed")}">${escapeHtml(planRaw.toUpperCase())}</span> ${expiryDaysHtml}</div>
                <div style="margin-top:4px;"><strong>Start Date:</strong> ${escapeHtml(startDateStr)} &nbsp;|&nbsp; <strong>Expiry Date:</strong> <span style="color:#dc2626; font-weight:800;">${escapeHtml(endDateStr)}</span></div>
                <div style="margin-top:4px;"><strong>VIP Members (${vipNames.length}):</strong> ${escapeHtml(vipNames.join(", ") || "None")}</div>
                <div style="margin-top:4px;"><strong>VIP Fee Paid:</strong> ₹${Number((vipReq && vipReq.amount_paid) || 0)} &nbsp;|&nbsp; <strong>UTR/Mode:</strong> ${escapeHtml((vipReq && (vipReq.payment_id || vipReq.payment_mode_label)) || "-")}</div>
            </div>
            <div class="ss-item-box">
                <div><strong>Benefits Enabled:</strong> ${buildBenefitBadgesHtml(p.vip_entitlements ? p : (vipReq || {}))}</div>
                <div style="margin-top:5px;"><strong>🩸 Blood Package:</strong> ${ent.include_blood_pkg ? `Remaining: <b>${Number(p.vip_blood_pkg_remaining || 0)}</b>` : "Not in plan"} ${bloodClaimed.length ? `<br><small style="color:#059669;">Claimed by: ${escapeHtml(bloodClaimed.join(", "))}</small>` : ""}</div>
                <div style="margin-top:4px;"><strong>❤️ ECG+PFT+BCA:</strong> ${ent.include_ecg_pft_pkg ? `Remaining: <b>${Number(p.vip_ecg_pft_pkg_remaining || 0)}</b>` : "Not in plan"} ${ecgClaimed.length ? `<br><small style="color:#059669;">Claimed by: ${escapeHtml(ecgClaimed.join(", "))}</small>` : ""}</div>
                ${p.vip_rejection_notice ? `<div style="margin-top:5px; color:#dc2626; font-size:11px;"><b>Last Notice:</b> ${escapeHtml(p.vip_rejection_notice)}</div>` : ""}
                ${p.vip_expiry_notice ? `<div style="margin-top:5px; color:#b45309; font-size:11px;"><b>Expiry Notice:</b> ${escapeHtml(p.vip_expiry_notice)}</div>` : ""}
            </div>
        </div>
        ${vipEdits.length > 0 ? `<div style="margin-top:10px; font-size:12px;"><strong>VIP Edit / Add-Member Requests (${vipEdits.length}):</strong>
            ${vipEdits.map(r => `<div style="background:#f8fafc; border:1px solid #e2e8f0; padding:7px 10px; border-radius:8px; margin-top:5px;">
                <span class="badge ${r.status === "approved" ? "b-completed" : (r.status === "rejected" ? "b-cancelled" : "b-pending")}" style="font-size:9px;">${escapeHtml(r.status)}</span>
                <strong>${r.request_type === "add_vip_member" ? `Add Member (+₹${Number(r.amount_paid || 1800)}): ${escapeHtml(r.new_name)}` : `Edit: ${escapeHtml(r.old_name)} → ${escapeHtml(r.new_name)}`}</strong>
                <small style="color:#64748b;"> • ${formatDateDisplay(r.created_at)}${r.admin_remarks ? " • " + escapeHtml(r.admin_remarks) : ""}</small>
            </div>`).join("")}
        </div>` : ""}`;

    const filteredBookings = bookings.filter(b => {
        const st = String(b.status || "pending").toLowerCase();
        const ps = v8mBill(b);
        if (superSearchBookingFilter === "due") return !st.includes("cancel") && ps === "DUE";
        if (superSearchBookingFilter === "completed") return st.includes("complete");
        if (superSearchBookingFilter === "pending") return !st.includes("complete") && !st.includes("cancel");
        if (superSearchBookingFilter === "camp") return String(b.booking_source || "").toLowerCase() === "camp";
        return true;
    });

    const bookingsHtml = filteredBookings.length > 0
        ? filteredBookings.map(b => {
            const st = String(b.status || "Pending").toLowerCase();
            const bCls = st.includes("complete") ? "b-completed" : (st.includes("cancel") ? "b-cancelled" : (st.includes("sample") ? "b-sample" : (st.includes("confirm") ? "b-confirmed" : "b-pending")));
            const ps = v8mBill(b);
            const isPaid = ps.startsWith("PAID");
            const items = Array.isArray(b.cart_items) ? b.cart_items : [];
            const testsTxt = items.map(i => `${i.service_name || "Test"} (₹${Number(i.price || 0)})`).join(", ") || "Diagnostic Order";
            const repUrls = getOrderReportUrls(b);
            const wDisc = Number(b.wallet_used ?? b.wallet_discount ?? 0);
            const rDisc = Number(b.referral_discount ?? b.ref_discount ?? 0);
            const pDisc = Number(b.promo_discount || 0);

            return `<div class="ss-item-box" style="margin-bottom:9px; border-left:4px solid ${isPaid ? "#10b981" : (st.includes("cancel") ? "#94a3b8" : "#ef4444")};">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
                    <div>
                        <strong style="font-size:13.5px; color:var(--primary);">#${escapeHtml(b.order_id || b.docId)}</strong>
                        <span class="badge ${bCls}" style="margin-left:5px;">${escapeHtml(b.status || "Pending")}</span>
                        <span class="badge ${isPaid ? "b-completed" : "b-cancelled"}" style="margin-left:4px;">${escapeHtml(ps)}</span>
                        <span style="font-size:11px; color:#64748b; margin-left:6px;">${formatDateDisplay(b.created_at)} • ${escapeHtml(String(b.booking_source || "online").toUpperCase())}</span>
                    </div>
                    <strong style="font-size:15px; color:#0f172a;">₹${Number(b.final_total || 0)}</strong>
                </div>
                <div style="margin-top:5px; font-size:12.5px; color:#1e293b;"><strong>Patient:</strong> ${escapeHtml(b.patient_name || "-")} &nbsp;|&nbsp; <strong>Slot:</strong> ${escapeHtml(b.slot || `${b.collection_date || ""} ${b.collection_time || ""}`)} (${escapeHtml(b.fulfillment || "home")})</div>
                ${formatSuperSearchBookingAddr(b)}
                <div style="margin-top:3px; font-size:12px; color:#334155;"><strong>Tests:</strong> ${escapeHtml(testsTxt)}</div>
                ${(wDisc > 0 || rDisc > 0 || pDisc > 0) ? `<div style="margin-top:4px; font-size:11.5px; color:#059669; font-weight:700;">Discounts Applied: ${wDisc > 0 ? `Wallet -₹${wDisc} ` : ""}${rDisc > 0 ? `Referral -₹${rDisc} ` : ""}${pDisc > 0 ? `Promo -₹${pDisc}` : ""}</div>` : ""}
                ${b.rating ? `<div style="margin-top:4px; font-size:11.5px; color:#b45309; font-weight:700;">⭐ Rated ${b.rating}/5 ${b.feedback ? `— "${escapeHtml(b.feedback)}"` : ""}</div>` : ""}
                <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">
                    <button type="button" class="btn-act btn-bill" onclick="openAdminBillPreview('${escapeHtml(b.docId)}')"><i class="fas fa-file-invoice"></i> View Bill</button>
                    ${v8m11RefundActionHtml("lab", b.docId, b)}
                    ${v8m12StaffPayActionHtml(b)}
                    ${repUrls.map((u, i) => `<a href="${escapeHtml(u)}" target="_blank" class="btn-act btn-green"><i class="fas fa-file-pdf"></i> Report ${repUrls.length > 1 ? i + 1 : "PDF"}</a>`).join("")}
                    ${(v8mCanCollect(b) && canBook && canManageSampleCollection()) ? `<button type="button" class="btn-act btn-amber" onclick="markOrderPaid('${escapeHtml(b.docId)}'); setTimeout(() => openSuperSearchProfile('${escapeHtml(key).replace(/'/g, "\\'")}', true), 450);"><i class="fas fa-rupee-sign"></i> Mark Paid</button>` : ""}
                </div>
            </div>`;
        }).join("")
        : `<div class="ss-item-box" style="color:#64748b; text-align:center;">No bookings found in this filter.</div>`;

    const extraOpsHtml = `
        <div class="ss-mini-grid">
            <div class="ss-item-box">
                <strong style="color:var(--primary);"><i class="fas fa-shield-alt"></i> Re-test Requests (${retests.length})</strong>
                ${retests.length ? retests.map(r => `<div style="margin-top:6px; padding-top:6px; border-top:1px dashed #cbd5e1;">
                    <b>#${escapeHtml(r.order_id)} — ${escapeHtml(r.test_name)}</b> <span class="badge b-confirmed" style="font-size:9px;">${escapeHtml(r.status)}</span>
                    <div style="font-size:11.5px; color:#475569;">${escapeHtml(r.reason || "-")}</div>
                    ${r.retest_report_url ? `<a href="${escapeHtml(r.retest_report_url)}" target="_blank" style="font-size:11px; color:#059669; font-weight:800;">View Re-test PDF</a>` : ""}
                </div>`).join("") : `<div style="color:#94a3b8; margin-top:5px;">No re-test requests.</div>`}
            </div>
            <div class="ss-item-box">
                <strong style="color:var(--primary);"><i class="fas fa-file-prescription"></i> Prescriptions (${prescriptions.length})</strong>
                ${prescriptions.length ? prescriptions.map(r => `<div style="margin-top:6px; padding-top:6px; border-top:1px dashed #cbd5e1;">
                    <b>${escapeHtml(r.prescription_id || r.docId)}</b> <span class="badge b-confirmed" style="font-size:9px;">${escapeHtml(r.status || "Pending")}</span>
                    <div style="font-size:11.5px; color:#475569;">${escapeHtml(r.notes || r.patient_notes || "-")}</div>
                    ${(r.prescription_url || r.file_url) ? `<a href="${escapeHtml(r.prescription_url || r.file_url)}" target="_blank" style="font-size:11px; color:var(--primary); font-weight:800;">Open Rx</a>` : ""}
                </div>`).join("") : `<div style="color:#94a3b8; margin-top:5px;">No prescriptions uploaded.</div>`}
            </div>
            <div class="ss-item-box">
                <strong style="color:var(--primary);"><i class="fas fa-headset"></i> Support Tickets (${tickets.length})</strong>
                ${tickets.length ? tickets.map(t => `<div style="margin-top:6px; padding-top:6px; border-top:1px dashed #cbd5e1;">
                    <b>${escapeHtml(t.issue_type || "Query")}</b> <span class="badge ${String(t.status).toLowerCase() === "resolved" ? "b-completed" : "b-pending"}" style="font-size:9px;">${escapeHtml(t.status || "Open")}</span>
                    <div style="font-size:11.5px; color:#475569;">${escapeHtml(t.message || "-")}</div>
                    ${t.admin_reply ? `<div style="font-size:11px; color:#059669;"><b>Reply:</b> ${escapeHtml(t.admin_reply)}</div>` : ""}
                </div>`).join("") : `<div style="color:#94a3b8; margin-top:5px;">No support tickets.</div>`}
            </div>
        </div>`;

    const safeKeyAttr = escapeHtml(key).replace(/'/g, "\\'");

    container.innerHTML = `
        <div id="superSearchPrintableArea">
            <div class="ss-dossier-head">
                <div style="display:flex; gap:13px; align-items:flex-start; flex:1; min-width:240px;">
                    <img src="${avatar}" style="width:62px; height:62px; border-radius:16px; object-fit:cover; border:2px solid #bfdbfe;" alt="Patient">
                    <div style="min-width:0;">
                        <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                            <h3 style="margin:0; font-size:19px; font-weight:900; color:var(--text-main);">${escapeHtml(entry.name)}</h3>
                            <span class="badge ${planRaw === "vip" ? "b-completed" : (planRaw === "pending" ? "b-pending" : "b-confirmed")}">${escapeHtml(planRaw.toUpperCase())}</span>
                            <span class="badge ${String(p.status || "active").toLowerCase() === "blocked" ? "b-cancelled" : "b-completed"}">${escapeHtml(String(p.status || "active").toUpperCase())}</span>
                        </div>
                        <div style="font-size:12.5px; color:#334155; font-weight:600; margin-top:5px; line-height:1.6;">
                            <strong>User ID:</strong> ${escapeHtml(entry.user_id)} &bull;
                            <strong>Referral Code:</strong> <span style="color:var(--primary); font-weight:800;">${escapeHtml(refCode)}</span> &bull;
                            <strong>Withdraw:</strong> ${escapeHtml(String(p.withdraw || "inactive").toUpperCase())}<br>
                            <strong>Mobile:</strong> 📞 ${escapeHtml(mob10 || entry.mobile || "-")} &bull;
                            <strong>Email:</strong> ${escapeHtml(emailLabel)}<br>
                            <strong>DOB / Age / Gender:</strong> ${escapeHtml([dobLabel, ageLabel, genderLabel].filter(Boolean).join(" • ") || "Not set")} &bull;
                            <strong>Joined:</strong> ${formatDateDisplay(p.created_at || (bookings[bookings.length - 1] && bookings[bookings.length - 1].created_at))}
                        </div>
                    </div>
                </div>
                <div class="actions-wrap">
                    ${mob10.length === 10 ? `<a href="tel:${mob10}" class="btn-act btn-green"><i class="fas fa-phone-alt"></i> Call</a>` : ""}
                    ${mob10.length === 10 ? `<a href="https://wa.me/91${mob10}" target="_blank" class="btn-act btn-wa"><i class="fab fa-whatsapp"></i> WhatsApp</a>` : ""}
                    ${(canBook && uid) ? `<button type="button" class="btn-act btn-blue" onclick="openWalkinModal('online', '${escapeHtml(uid)}')"><i class="fas fa-plus-circle"></i> Book Test</button>` : ""}
                    ${(canVip && uid) ? `<button type="button" class="btn-act btn-gold" onclick="openDirectVipModal('${escapeHtml(uid)}')"><i class="fas fa-crown"></i> ${planRaw === "vip" ? "Edit VIP" : "Give VIP"}</button>` : ""}
                    ${(isSuperAdmin && uid) ? `<button type="button" class="btn-act btn-sky" onclick="openWalletAdjustModal('${escapeHtml(uid)}')"><i class="fas fa-wallet"></i> +/- Wallet</button>` : ""}
                    <button type="button" class="btn-act btn-gray" onclick="printSuperSearchProfile()"><i class="fas fa-print"></i> Print PDF</button>
                </div>
            </div>

            <div class="kpi-grid">
                <div class="kpi-card" style="border-left:4px solid var(--success);">
                    <div class="kpi-label">Total Paid (Bookings + VIP)</div>
                    <div class="kpi-val" style="color:var(--success);">₹${totalPaid.toLocaleString("en-IN")}</div>
                    <div class="kpi-sub">Wallet Discount Used: ₹${totalWalletDiscountUsed}</div>
                </div>
                <div class="kpi-card" style="border-left:4px solid ${totalDue > 0 ? "var(--danger)" : "#cbd5e1"}; background:${totalDue > 0 ? "#fff5f5" : "#fff"};">
                    <div class="kpi-label">Pending DUE (बकाया)</div>
                    <div class="kpi-val" style="color:${totalDue > 0 ? "var(--danger)" : "#64748b"};">₹${totalDue.toLocaleString("en-IN")}</div>
                    <div class="kpi-sub">${totalDue > 0 ? "Payment Pending on Orders" : "All Clear ✓"}</div>
                </div>
                <div class="kpi-card" style="border-left:4px solid var(--primary);">
                    <div class="kpi-label">Current Wallet Balance</div>
                    <div class="kpi-val" style="color:var(--primary);">₹${Number(entry.wallet || 0).toLocaleString("en-IN")}</div>
                    <div class="kpi-sub">KYC: ${escapeHtml((kycDoc && kycDoc.status) || "Not Submitted")}</div>
                </div>
                <div class="kpi-card" style="border-left:4px solid var(--warning);">
                    <div class="kpi-label">VIP Plan &amp; Expiry</div>
                    <div class="kpi-val" style="font-size:17px; color:#b45309;">${escapeHtml(planRaw.toUpperCase())} ${planRaw === "vip" ? `(${vipNames.length}M)` : ""}</div>
                    <div class="kpi-sub">Valid Thru: <b>${escapeHtml(endDateStr)}</b></div>
                </div>
                <div class="kpi-card" style="border-left:4px solid #6366f1;">
                    <div class="kpi-label">Total Bookings</div>
                    <div class="kpi-val" style="color:#4f46e5;">${bookings.length}</div>
                    <div class="kpi-sub">Re-tests: ${retests.length} • Tickets: ${tickets.length}</div>
                </div>
            </div>

            <div class="ss-section-card">
                <h4 class="ss-sec-title"><span><i class="fas fa-crown" style="color:var(--warning);"></i> 1. VIP Plan, 6-Month Expiry &amp; Complimentary Packages</span></h4>
                ${vipDetailsHtml}
            </div>

            <div class="ss-section-card">
                <h4 class="ss-sec-title"><span><i class="fas fa-users"></i> 2. Saved Family Members (${savedMembersArr.length}) &amp; Addresses (${savedAddrArr.length})</span></h4>
                <div class="two-col-grid">
                    <div>
                        <div style="font-size:11.5px; font-weight:800; color:#475569; margin-bottom:6px; text-transform:uppercase;">Family Members</div>
                        <div style="display:flex; flex-direction:column; gap:7px;">${membersHtml}</div>
                    </div>
                    <div>
                        <div style="font-size:11.5px; font-weight:800; color:#475569; margin-bottom:6px; text-transform:uppercase;">Saved Collection Addresses</div>
                        <div style="display:flex; flex-direction:column; gap:7px;">${addressesHtml}</div>
                    </div>
                </div>
            </div>

            <div class="ss-section-card">
                <h4 class="ss-sec-title">
                    <span><i class="fas fa-microscope"></i> 3. All Bookings, Bills &amp; Reports (${filteredBookings.length}/${bookings.length})</span>
                    <div style="display:flex; gap:5px; flex-wrap:wrap;">
                        <button type="button" class="ss-filter-chip ${superSearchBookingFilter === "all" ? "active" : ""}" onclick="setSuperSearchBookingFilter('all', '${safeKeyAttr}')">All</button>
                        <button type="button" class="ss-filter-chip ${superSearchBookingFilter === "due" ? "active" : ""}" onclick="setSuperSearchBookingFilter('due', '${safeKeyAttr}')">DUE Only</button>
                        <button type="button" class="ss-filter-chip ${superSearchBookingFilter === "pending" ? "active" : ""}" onclick="setSuperSearchBookingFilter('pending', '${safeKeyAttr}')">Active</button>
                        <button type="button" class="ss-filter-chip ${superSearchBookingFilter === "completed" ? "active" : ""}" onclick="setSuperSearchBookingFilter('completed', '${safeKeyAttr}')">Completed</button>
                        <button type="button" class="ss-filter-chip ${superSearchBookingFilter === "camp" ? "active" : ""}" onclick="setSuperSearchBookingFilter('camp', '${safeKeyAttr}')">Camp</button>
                    </div>
                </h4>
                ${bookingsHtml}
            </div>

            <div class="ss-section-card">
                <h4 class="ss-sec-title"><span><i class="fas fa-wallet" style="color:var(--success);"></i> 4. Wallet Transactions Ledger, KYC &amp; Payouts</span></h4>
                <div class="two-col-grid">
                    <div>
                        <div style="font-size:11.5px; font-weight:800; color:#475569; margin-bottom:6px; text-transform:uppercase;">Wallet Credit / Debit History</div>
                        <div id="ssWalletLedgerBox" class="ss-item-box" style="max-height:260px; overflow-y:auto;">
                            ${uid ? '<i class="fas fa-spinner fa-spin"></i> Loading wallet transactions...' : 'Walk-in patient (no registered wallet).'}
                        </div>
                    </div>
                    <div>
                        <div style="font-size:11.5px; font-weight:800; color:#475569; margin-bottom:6px; text-transform:uppercase;">Partner KYC &amp; Withdrawal Payouts</div>
                        <div class="ss-item-box">
                            ${kycDoc ? `<div><strong>KYC Status:</strong> <span class="badge ${String(kycDoc.status).toLowerCase() === "approved" ? "b-completed" : "b-pending"}">${escapeHtml(kycDoc.status)}</span><br><strong>UPI ID:</strong> ${escapeHtml(kycDoc.upi_id || kycDoc.upiId || "-")} • <strong>Profession:</strong> ${escapeHtml(kycDoc.profession || "-")}</div>` : `<div style="color:#94a3b8;">No KYC submitted.</div>`}
                            ${payouts.length > 0 ? `<div style="margin-top:8px; padding-top:8px; border-top:1px dashed #cbd5e1;"><strong>Payouts (${payouts.length}):</strong>` + payouts.map(po => `<div style="font-size:11.5px; margin-top:4px;">• <b>₹${Number(po.amount || 0)}</b> (${escapeHtml(po.status)}) — UTR: ${escapeHtml(po.txn_id || "-")}</div>`).join("") + `</div>` : ""}
                        </div>
                    </div>
                </div>
            </div>

            <div class="ss-section-card">
                <h4 class="ss-sec-title"><span><i class="fas fa-clipboard-check"></i> 5. Re-tests, Prescriptions &amp; Support History</span></h4>
                ${extraOpsHtml}
            </div>
        </div>
    `;

    if (uid) {
        loadSuperSearchWalletTxns(uid);
    }
}

function setSuperSearchBookingFilter(filterType, key) {
    superSearchBookingFilter = filterType;
    openSuperSearchProfile(key, true);
}

async function loadSuperSearchWalletTxns(uid) {
    const box = document.getElementById("ssWalletLedgerBox");
    if (!box) return;
    try {
        const snap = await db.collection("wallet_transactions").where("uid", "==", uid).get();
        const txns = [];
        snap.forEach(doc => {
            const d = doc.data();
            const dt = getDateObj(d.created_at || d.date);
            txns.push({ ...d, ts: dt ? dt.getTime() : 0 });
        });
        txns.sort((a, b) => b.ts - a.ts);
        superSearchWalletTxnsCache[uid] = txns;

        if (txns.length === 0) {
            box.innerHTML = `<span style="color:#94a3b8;">No wallet transactions recorded yet.</span>`;
            return;
        }
        box.innerHTML = txns.map(t => {
            const isCr = String(t.type || "").toLowerCase() === "credit";
            return `<div style="display:flex; justify-content:space-between; gap:8px; padding:6px 0; border-bottom:1px dashed #e2e8f0;">
                <div>
                    <div style="font-weight:700; color:#0f172a;">${escapeHtml(t.description || "-")}</div>
                    <div style="font-size:10.5px; color:#64748b;">${formatDateDisplay(t.created_at || t.date)}</div>
                </div>
                <strong style="color:${isCr ? "#059669" : "#dc2626"}; white-space:nowrap;">${isCr ? "+" : "-"}₹${Number(t.amount || 0)}</strong>
            </div>`;
        }).join("");
    } catch (e) {
        box.innerHTML = `<span style="color:#dc2626;">Could not load wallet ledger.</span>`;
    }
}

function printSuperSearchProfile() {
    const area = document.getElementById("superSearchPrintableArea");
    if (!area) return;
    const win = window.open("", "_blank", "width=950,height=850");
    if (!win) return showMsg("Please allow popups to print patient summary PDF.", "Popup Blocked");
    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Bhavya Diagnostics — Patient 360° Record</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet">
  <style>
    body { font-family: 'Inter', Arial, sans-serif; margin: 18px; color: #0f172a; }
    .actions-wrap, .ss-filter-chip, button { display: none !important; }
    .ss-section-card, .ss-dossier-head, .kpi-card, .ss-item-box { border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px; margin-bottom: 10px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .two-col-grid, .ss-mini-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .badge { padding: 2px 7px; border-radius: 10px; font-size: 10px; font-weight: 800; background: #e2e8f0; }
    img { max-width: 56px; border-radius: 10px; }
  </style>
</head>
<body>
  <h2 style="margin:0 0 12px; color:#0056b3;">BHAVYA DIAGNOSTICS — PATIENT 360° COMPLETE RECORD</h2>
  ${area.innerHTML}
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 350); };<\/script>
</body>
</html>`);
    win.document.close();
}

function jumpToPatientSuperSearch(uid) {
    if (!uid || !hasTabAccess("supersearch")) return;
    switchMainTab("supersearch");
    const pat = allPatients.find(p => p.uid === uid);
    const inp = document.getElementById("superSearchInput");
    if (inp && pat) inp.value = pat.mobile || pat.mobile_number || pat.name || pat.patient_name || "";
    const wrap = document.getElementById("superSearchMatchesWrap");
    if (wrap) wrap.style.display = "none";
    openSuperSearchProfile("uid:" + uid);
    window.scrollTo({ top: 0, behavior: "smooth" });
}

// V7A: booking success is never rolled back by a WhatsApp error.
async function waV7AAutoConfirm(orderId){
    try{
        const oid = String(orderId || "").trim();
        if(!/^ORD-[A-Z0-9-]{1,35}$/.test(oid))return;
        const user=firebase.auth().currentUser;
        if(!user||!canManageSampleCollection())return;
        const token=await user.getIdToken();
        const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),55000);
        try{
            const r=await fetch("https://asia-south1-bhavya-care.cloudfunctions.net/whatsappAutoConfirmBooking",{
                method:"POST",cache:"no-store",credentials:"omit",signal:ctl.signal,
                headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({orderId})});
            const result=await r.json();
            if(firebase.auth().currentUser?.uid!==user.uid)return;
            if(r.ok&&result.status==="accepted")showAdminToast("WhatsApp booking confirmation accepted", "success");
            else if(!r.ok)showAdminToast("Booking saved. WhatsApp outcome needs verification; do not resend blindly.", "error");
        }finally{clearTimeout(timer);}
    }catch{showAdminToast("Booking saved. WhatsApp outcome not verified. Check inbox before retrying.", "error");}
}


// V7B Revised: non-blocking automatic updates for ORD- logged-in patient bookings only.
async function waV7BAutoUpdate(orderId, eventType){
    try{
        const oid = String(orderId || "").trim();
        if(!/^(?:ORD|WLK|CMP)-[A-Z0-9-]{1,35}$/.test(oid))return;
        if(!["payment_confirmed","sample_collected","report_ready"].includes(eventType))return;
        const user=firebase.auth().currentUser;
        if(!user)return;
        if(eventType==="report_ready"?!canManageBookingReports():!canManageSampleCollection())return;
        const token=await user.getIdToken();
        const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),55000);
        try{
            const r=await fetch("https://asia-south1-bhavya-care.cloudfunctions.net/whatsappAutoBookingUpdate",{
                method:"POST",cache:"no-store",credentials:"omit",signal:ctl.signal,
                headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
                body:JSON.stringify({orderId:oid,eventType})});
            const result=await r.json();
            if(firebase.auth().currentUser?.uid!==user.uid)return;
            if(r.ok&&result.status==="accepted")showAdminToast("WhatsApp " + eventType.replace("_"," ") + " accepted", "success");
            else if(!r.ok)showAdminToast("Saved. WhatsApp outcome needs verification; do not resend blindly.", "error");
        }finally{clearTimeout(timer);}
    }catch{showAdminToast("Saved. WhatsApp outcome not verified. Check inbox before retrying.", "error");}
}

// =======================================================
// V8M.11 SUPER ADMIN DIRECT REFUND (CASHFREE | BLOCKED ON COMPLETED ORDERS)
// =======================================================
const V8M11_EDGE = "https://bhavya-v8m-edge-979254809111.asia-south1.run.app";
let v8m11RefundBusy = false;

function v8m11HasUploadedReport(row) {
    if (!row) return false;
    if (String(row.report_url || "").trim()) return true;
    if (Array.isArray(row.report_pdf) && row.report_pdf.length > 0) return true;
    if (Array.isArray(row.report_urls) && row.report_urls.length > 0) return true;
    return false;
}

function v8m11RefundActionHtml(kind, targetId, row) {
    if (!row || currentStaff.role !== "super_admin") return "";
    const safeKind = escapeHtml(kind);
    const safeTarget = escapeHtml(targetId);

    if (row.refund_status) {
        const rs = String(row.refund_status).trim().toUpperCase();
        const rAmt = Number(row.refund_amount || row.cashfree_paid_inr || 0);
        if (rs === "SUCCESS") {
            const arnTip = row.refund_arn ? (" | ARN: " + escapeHtml(row.refund_arn)) : "";
            return '<span class="badge b-completed" style="background:#f1f5f9;color:#0f172a;border:1px solid #cbd5e1;" title="Cashfree Refund ID: ' + escapeHtml(row.refund_id || "") + arnTip + '"><i class="fas fa-undo"></i> Refunded ₹' + rAmt.toLocaleString("en-IN") + '</span>';
        }
        return '<button type="button" class="btn-act btn-amber" onclick="v8m11CheckRefundStatus(\'' + safeKind + '\', \'' + safeTarget + '\')"><i class="fas fa-sync-alt"></i> Refund ' + escapeHtml(rs) + ' (Check)</button>';
    }

    if (row.payment_gateway !== "Cashfree") return "";
    if (String(row.payment_status || "").trim().toUpperCase() !== "PAID") return "";
    const cfOrderId = String(row.cf_order_id || "");
    const cfPayId = String(row.cf_payment_id || "");
    const paidInr = Number(row.cashfree_paid_inr || 0);
    if (!cfOrderId || !cfPayId || !Number.isSafeInteger(paidInr) || paidInr <= 0 || row.payment_lock) return "";

    if (kind === "lab") {
        const st = String(row.status || "").toLowerCase();
        if (st.includes("complete") || v8m11HasUploadedReport(row)) return "";
    } else if (kind === "vip_new") {
        const st = String(row.status || "").toLowerCase();
        if (st === "expired" || st === "refunded") return "";
    } else if (kind === "vip_add") {
        if (String(row.status || "").toLowerCase() === "refunded") return "";
    }

    return '<button type="button" class="btn-act btn-red" style="background:#fff1f2;color:#be123c;border:1.5px solid #fda4af;" onclick="v8m11InitiateRefund(\'' + safeKind + '\', \'' + safeTarget + '\', ' + paidInr + ')"><i class="fas fa-undo-alt"></i> Refund ₹' + paidInr.toLocaleString("en-IN") + '</button>';
}

async function v8m11AdminApi(route, payload) {
    const user = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
    if (!user) throw new Error("LOGIN");
    const token = await user.getIdToken(true);
    const res = await fetch(V8M11_EDGE + route, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify(payload),
        cache: "no-store",
        credentials: "omit"
    });
    let data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
        const err = new Error(data.state || ("HTTP_" + res.status));
        err.state = data.state || "HOLD";
        throw err;
    }
    return data;
}

window.v8m11InitiateRefund = async function (kind, targetId, paidInr) {
    if (v8m11RefundBusy) return;
    if (currentStaff.role !== "super_admin") {
        return showMsg("Only Super Admin can initiate Cashfree refunds.", "Access Denied");
    }

    if (kind === "lab") {
        const liveBk = allBookings.find(b => b.docId === targetId || b.order_id === targetId);
        if (liveBk && (String(liveBk.status || "").toLowerCase().includes("complete") || v8m11HasUploadedReport(liveBk))) {
            return showMsg("Completed orders (or orders with uploaded reports) cannot be refunded.", "Completed Order Locked");
        }
    }

    const rawReason = prompt("Enter Refund Reason for #" + targetId + " (₹" + Number(paidInr).toLocaleString("en-IN") + "):", "Slot unavailable / Patient requested cancellation");
    if (rawReason === null) return;
    const reason = String(rawReason || "").trim();
    if (reason.length < 3 || reason.length > 120) {
        return showMsg("Please enter a valid refund reason (3 to 120 characters).", "Invalid Reason");
    }

    const label = kind === "lab" ? ("Lab Order #" + targetId) : (kind === "vip_new" ? "VIP Membership (" + targetId + ")" : "VIP Add-Member (" + targetId + ")");
    const okConfirm = confirm(
        "CONFIRM CASHFREE REFUND (SUPER ADMIN)\n\n" +
        "Target: " + label + "\n" +
        "Refund Amount: ₹" + Number(paidInr).toLocaleString("en-IN") + "\n" +
        "Reason: " + reason + "\n\n" +
        "This will trigger a real Cashfree refund to the patient's original payment source and cancel the order/VIP benefit. Continue?"
    );
    if (!okConfirm) return;

    v8m11RefundBusy = true;
    showAdminToast("Initiating Cashfree refund for " + label + "...", "info");
    try {
        const out = await v8m11AdminApi("/admin-refund", {
            kind: kind,
            target: targetId,
            expected: Number(paidInr),
            reason: reason
        });
        const arnTxt = out.refund_arn ? ("\nBank ARN: " + out.refund_arn) : "";
        const rsnTxt = out.reason ? ("\nDiscrepancy: " + out.reason) : "";
        const tKind = out.state === "REFUNDED" ? "success" : (["NEEDS_REVIEW","REFUND_FAILED","REFUND_CANCELLED"].includes(out.state) ? "error" : "info");
        const mTitle = out.state === "REFUNDED" ? "Refund Completed" : (out.state === "NEEDS_REVIEW" ? "Refund Needs Review" : (out.state === "REFUND_FAILED" ? "Refund Failed" : "Refund Pending"));
        showAdminToast("Cashfree Refund " + (out.refund_status || out.state || "PENDING") + " (₹" + Number(out.refund_amount || paidInr).toLocaleString("en-IN") + ")", tKind);
        await showMsg(
            "Cashfree Refund Status\n\n" +
            "Status: " + (out.refund_status || out.state) + "\n" +
            "Amount: ₹" + Number(out.refund_amount || paidInr).toLocaleString("en-IN") + "\n" +
            "Refund ID: " + (out.refund_id || "-") + arnTxt + rsnTxt,
            mTitle
        );
    } catch (e) {
        const code = e.state || e.message || "HOLD";
        const friendly = {
            COMPLETED_ORDER_LOCKED: "Order is already Completed (or report uploaded). Refund is strictly blocked.",
            VIP_BENEFIT_USED: "Complimentary VIP package has already been claimed by a member. Refund blocked.",
            ALREADY_REFUNDED: "A refund already exists for this payment.",
            NOT_CASHFREE_PAID: "Only verified Cashfree online payments can be refunded here.",
            NEEDS_REVIEW: "Refund discrepancy detected — check Cashfree dashboard and review.",
            REFUND_FAILED: "Refund failed at gateway — review before retrying.",
            REFUND_CANCELLED: "Refund was cancelled at gateway.",
            UNAUTHORIZED_DISCOUNT: "Unauthorized manual discount on this booking — Super Admin review needed.",
            RATE_LIMITED: "Too many requests — please wait 60 seconds and try again.",
            FORBIDDEN: "Only Super Admin is authorized for direct refunds."
        }[code] || ("Could not complete refund (" + code + "). Check Cashfree dashboard or retry.");
        showAdminToast("Refund blocked/failed: " + code, "error");
        await showMsg(friendly, "Refund Not Processed");
    } finally {
        v8m11RefundBusy = false;
    }
};

window.v8m11CheckRefundStatus = async function (kind, targetId) {
    if (v8m11RefundBusy) return;
    if (currentStaff.role !== "super_admin") return;
    v8m11RefundBusy = true;
    showAdminToast("Checking live Cashfree refund status...", "info");
    try {
        const out = await v8m11AdminApi("/admin-refund-status", { kind: kind, target: targetId });
        const arnTxt = out.refund_arn ? ("\nBank ARN: " + out.refund_arn) : "";
        const rsnTxt = out.reason ? ("\nDiscrepancy: " + out.reason) : "";
        const tKind = out.state === "REFUNDED" ? "success" : (["NEEDS_REVIEW","REFUND_FAILED","REFUND_CANCELLED"].includes(out.state) ? "error" : "info");
        showAdminToast("Refund Status: " + (out.refund_status || out.state), tKind);
        await showMsg(
            "Live Cashfree Refund Status\n\n" +
            "Status: " + (out.refund_status || out.state) + "\n" +
            "Amount: ₹" + Number(out.refund_amount || 0).toLocaleString("en-IN") + "\n" +
            "Refund ID: " + (out.refund_id || "-") + arnTxt + rsnTxt,
            out.state === "NEEDS_REVIEW" ? "Refund Needs Review" : "Refund Status"
        );
    } catch (e) {
        showAdminToast("Status check failed: " + (e.state || e.message), "error");
    } finally {
        v8m11RefundBusy = false;
    }
};

// =======================================================
// V8M.12 COLLECTION BOY / CENTRE STAFF DIRECT ONLINE PAYMENT (CASHFREE QR / UPI)
// =======================================================
let v8m12StaffPayBusy = false;

function v8m12CleanIndianMobile(raw) {
    const s = String(raw || "").trim().replace(/^(?:\+?91)?([6-9]\d{9})$/, "$1");
    return /^[6-9]\d{9}$/.test(s) ? s : "";
}

function v8m12CanStaffPay(row) {
    if (!row || !canManageSampleCollection()) return false;
    const src = String(row.booking_source || "online").toLowerCase().trim();
    if (!["online", "walkin", "camp"].includes(src)) return false;
    const oid = String(row.order_id || row.docId || "").trim();
    if (!/^(?:ORD|WLK|CMP)-\d{6}$/.test(oid)) return false;
    if (row.refund_status || row.payment_lock) return false;
    if (!v8mCanCollect(row)) return false;
    // Keep Online Pay visible even when Walk-in/Camp mobile is blank/invalid; prompt & save on click
    return true;
}

function v8m12HasPendingOnlineLock(row) {
    if (!row || !canManageSampleCollection()) return false;
    const oid = String(row.order_id || row.docId || "").trim();
    if (!/^(?:ORD|WLK|CMP)-\d{6}$/.test(oid)) return false;
    return !!(row.payment_lock && String(row.payment_status || "").trim().toUpperCase() === "DUE" && !row.refund_status);
}

function v8m12StaffPayActionHtml(row) {
    if (!row || !canManageSampleCollection()) return "";
    const targetId = String(row.order_id || row.docId || "").trim();
    if (!targetId) return "";
    if (v8m12HasPendingOnlineLock(row)) {
        return '<button type="button" class="btn-act btn-green" style="background:#0f766e;color:#fff;" onclick="v8m12StartStaffPay(\'' + escapeHtml(targetId) + '\')"><i class="fas fa-qrcode"></i> Resume Pay</button> ' +
            '<button type="button" class="btn-act btn-blue" style="background:#e0f2fe;color:#0369a1;border:1.5px solid #7dd3fc;" onclick="v8m12CheckStaffPayStatus(\'' + escapeHtml(targetId) + '\')"><i class="fas fa-sync-alt"></i> Check Pay</button>';
    }
    if (!v8m12CanStaffPay(row)) return "";
    const amt = Number(row.final_total || 0);
    return '<button type="button" class="btn-act btn-green" style="background:#0f766e;color:#fff;" onclick="v8m12StartStaffPay(\'' + escapeHtml(targetId) + '\')"><i class="fas fa-qrcode"></i> Online Pay ₹' + amt.toLocaleString("en-IN") + '</button>';
}

function v8m12ModalOnlinePayHtml(row) {
    if (!row || !canManageSampleCollection()) return "";
    const targetId = String(row.order_id || row.docId || "").trim();
    if (v8m12HasPendingOnlineLock(row)) {
        return '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;"><button type="button" class="btn-act btn-green" style="flex:1;padding:9px;background:#0f766e;color:#fff;font-size:12.5px;" onclick="closeAllModals(); v8m12StartStaffPay(\'' + escapeHtml(targetId) + '\')"><i class="fas fa-qrcode"></i> Resume Online Pay (QR/UPI)</button><button type="button" class="btn-act btn-blue" style="flex:1;padding:9px;font-size:12.5px;" onclick="closeAllModals(); v8m12CheckStaffPayStatus(\'' + escapeHtml(targetId) + '\')"><i class="fas fa-sync-alt"></i> Check Pay Status</button></div>';
    }
    if (!v8m12CanStaffPay(row)) return "";
    const amt = Number(row.final_total || 0);
    return '<div style="margin-top:8px;"><button type="button" class="btn-act btn-green" style="width:100%;padding:10px;background:#0f766e;color:#fff;font-size:13px;" onclick="closeAllModals(); v8m12StartStaffPay(\'' + escapeHtml(targetId) + '\')"><i class="fas fa-qrcode"></i> Take Direct Online Payment Now (₹' + amt.toLocaleString("en-IN") + ' QR/UPI)</button></div>';
}

async function v8m12EnsureCashfreeSdk() {
    if (typeof window.Cashfree === "function") return window.Cashfree;
    await new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
        s.async = true;
        s.onload = () => (typeof window.Cashfree === "function" ? resolve() : reject(new Error("SDK_LOAD_FAIL")));
        s.onerror = () => reject(new Error("SDK_LOAD_FAIL"));
        document.head.appendChild(s);
    });
    return window.Cashfree;
}

async function v8m12StaffApi(route, payload) {
    const user = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
    if (!user) throw new Error("LOGIN");
    const token = await user.getIdToken(true);
    const res = await fetch(V8M11_EDGE + route, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify(payload),
        cache: "no-store",
        credentials: "omit"
    });
    let data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
        const err = new Error(data.state || ("HTTP_" + res.status));
        err.state = data.state || "HOLD";
        throw err;
    }
    return data;
}

function v8m12FriendlyError(code) {
    return {
        MOBILE_REQUIRED: "Valid 10-digit patient mobile number is required for Cashfree online payment.",
        CAMP_DESK_ONLY: "Health Camp bookings accept desk payment only.",
        STATUS_NOT_ELIGIBLE: "Please Confirm the booking first before taking online payment.",
        ALREADY_PAID: "This booking is already marked PAID.",
        PAYMENT_LOCKED: "An online payment session is already open for this booking. Click Check Online Pay instead.",
        AMOUNT_MISMATCH: "Booking amount changed. Please refresh and try again.",
        FORBIDDEN: "Only Super Admin, Booking Admin, and Collection Technician can collect online payment.",
        LOCKED: "Online payment is temporarily paused by Admin."
    }[code] || ("Could not start online payment (" + code + "). Check booking details or collect manually.");
}

window.v8m12StartStaffPay = async function (orderId, fallbackRow) {
    if (v8m12StaffPayBusy) return;
    if (!canManageSampleCollection()) {
        return showMsg("You do not have permission to collect online payments.", "Access Denied");
    }
    const liveBk = allBookings.find(x => x.order_id === orderId || x.docId === orderId) || fallbackRow;
    if (!liveBk) return showMsg("Booking not found. Please refresh.", "Not Found");

    v8m12StaffPayBusy = true;
    showAdminToast("Verifying order #" + orderId + " with server...", "info");
    try {
        let rev = await v8m12StaffApi("/staff-pay-review", { booking: orderId });
        if (rev.state === "WAIT") {
            rev = await v8m12StaffApi("/staff-pay-review", { booking: orderId });
        }
        if (rev.state === "PAID") {
            showAdminToast("Order #" + orderId + " is already PAID!", "success");
            return;
        }
        if (rev.state === "PENDING") {
            await showMsg("Payment is pending confirmation from bank/UPI. Do NOT collect cash or retry — click Check Pay after 1 minute.", "Payment Pending");
            return;
        }
        if (rev.state === "WAITING" || rev.state === "ATTEMPT_ENDED") {
            await showMsg("Previous payment session is nearly expired. Wait 2 minutes and click Check Pay to clear lock.", "Session Expiring");
            return;
        }
        if (rev.state === "REFUND_REVIEW" || rev.state === "CLOSED_REVIEW") {
            await showMsg("Payment requires centre/admin review (" + rev.state + "). Do not collect cash again.", "Payment Review");
            return;
        }
        if (rev.state !== "READY" || !rev.amount) {
            throw Object.assign(new Error(rev.state || "HOLD"), { state: rev.state || "HOLD" });
        }

        const okProceed = confirm(
            "DIRECT ONLINE PAYMENT (CASHFREE QR / UPI)\n\n" +
            "Order: #" + orderId + "\n" +
            "Patient: " + (liveBk.patient_name || "Patient") + "\n" +
            "Verified Payable Amount: ₹" + Number(rev.amount).toLocaleString("en-IN") + "\n\n" +
            "Cashfree payment popup (UPI QR / Card) will open on this screen for the patient to pay. Once received, the booking will automatically turn PAID. Continue?"
        );
        if (!okProceed) return;

        const CashfreeFn = await v8m12EnsureCashfreeSdk();
        const started = await v8m12StaffApi("/staff-pay-start", { booking: orderId, expected: Number(rev.amount) });
        if (started.state === "PAID") {
            showAdminToast("Order #" + orderId + " is already PAID!", "success");
            return;
        }
        if (started.state !== "ACTIVE" || !started.session) {
            throw Object.assign(new Error(started.state || "HOLD"), { state: started.state || "HOLD" });
        }

        const cf = CashfreeFn({ mode: "production" });
        await cf.checkout({ paymentSessionId: started.session, redirectTarget: "_modal" });

        // Poll server status after checkout modal closes
        showAdminToast("Checking live payment confirmation for #" + orderId + "...", "info");
        let lastState = "WAITING";
        for (let i = 0; i < 6; i++) {
            const st = await v8m12StaffApi("/staff-pay-status", { booking: orderId });
            lastState = st.state || "HOLD";
            if (lastState === "PAID") {
                showAdminToast("✅ Online Payment ₹" + Number(rev.amount).toLocaleString("en-IN") + " Verified & Marked PAID!", "success");
                void bhvTriggerQrCommission(orderId);
                await showMsg(
                    "Online Payment Confirmed!\n\nOrder: #" + orderId + "\nAmount Paid: ₹" + Number(rev.amount).toLocaleString("en-IN") + "\nStatus: PAID (Cashfree Verified)",
                    "Payment Successful"
                );
                return;
            }
            if (["WAIT", "REFUND_REVIEW", "CLOSED_REVIEW"].includes(lastState)) break;
            await new Promise(r => setTimeout(r, 2200));
        }

        if (lastState === "PENDING") {
            await showMsg("Payment is pending confirmation from bank/UPI. Do NOT collect cash again — click Check Online Pay after 1 minute.", "Payment Pending");
        } else if (lastState === "WAITING" || lastState === "ATTEMPT_ENDED") {
            await showMsg("Payment not completed yet. If money was deducted from patient's UPI app, click Check Online Pay before retrying or taking cash.", "Payment Not Confirmed");
        } else if (lastState === "REFUND_REVIEW" || lastState === "CLOSED_REVIEW") {
            await showMsg("Payment requires centre/admin review (" + lastState + "). Do not collect cash again.", "Payment Review");
        }
    } catch (e) {
        const code = e.state || e.message || "HOLD";
        showAdminToast("Online pay blocked/failed: " + code, "error");
        await showMsg(v8m12FriendlyError(code), "Online Payment");
    } finally {
        v8m12StaffPayBusy = false;
    }
};

window.v8m12CheckStaffPayStatus = async function (orderId) {
    if (v8m12StaffPayBusy) return;
    if (!canManageSampleCollection()) return;
    v8m12StaffPayBusy = true;
    showAdminToast("Checking Cashfree payment status for #" + orderId + "...", "info");
    try {
        const st = await v8m12StaffApi("/staff-pay-status", { booking: orderId });
        const s = st.state || "HOLD";
        if (s === "PAID") {
            showAdminToast("✅ Payment confirmed PAID for #" + orderId + "!", "success");
            void bhvTriggerQrCommission(orderId);
            await showMsg("Payment for #" + orderId + " is verified PAID via Cashfree. Balance ₹0.", "Payment Confirmed");
        } else if (s === "WAIT") {
            showAdminToast("Previous attempt closed/expired. You can retry Online Pay or collect manually.", "info");
            await showMsg("No payment was received on the expired session. Payment lock is cleared — you can start Online Pay again or collect Cash/UPI.", "Ready to Collect");
        } else if (s === "PENDING" || s === "WAITING" || s === "ATTEMPT_ENDED") {
            await showMsg("Online payment status: " + s + ". Wait for patient UPI confirmation or session expiry (~20 mins) before collecting again.", "Payment In Progress");
        } else {
            await showMsg("Status: " + s + ". Please verify with Super Admin / Cashfree dashboard before collecting.", "Payment Review");
        }
    } catch (e) {
        showAdminToast("Status check failed: " + (e.state || e.message), "error");
    } finally {
        v8m12StaffPayBusy = false;
    }
};


// =======================================================
// PRIVATE CLINICAL HISTORY / MEDICINES / SYMPTOMS (ADMIN & COLLECTOR ONLY)
// =======================================================
function initClinicalNotesListenerIfAllowed() {
    if (clinicalNotesListenerStarted || !db || !canManageSampleCollection()) return;
    clinicalNotesListenerStarted = true;
    const unsub = db.collection("booking_clinical_notes").onSnapshot(snap => {
        const map = {};
        snap.forEach(doc => { map[doc.id] = doc.data(); });
        allClinicalNotes = map;
        if (typeof renderBookingsTable === "function") renderBookingsTable();
        if (typeof renderCampBookingsTable === "function") renderCampBookingsTable();
    }, err => {
        console.warn("Clinical notes listener skipped:", err?.message || err);
    });
    liveUnsubscribers.push(unsub);
}

window.closeClinicalHistoryModal = function () {
    const m = document.getElementById("clinicalHistoryModal");
    if (m) m.classList.remove("active");
};

window.openClinicalHistoryModal = async function (docId) {
    if (!canManageSampleCollection()) {
        return showMsg("Only Admin and Collection Staff can access patient clinical history.", "Access Denied");
    }
    const order = allBookings.find(x => x.docId === docId);
    if (!order) return showMsg("Booking not found.", "Not Found");

    document.getElementById("chModalDocId").value = docId;
    document.getElementById("chModalOrderId").innerText = "#" + (order.order_id || docId);
    document.getElementById("chModalPatientName").innerText = order.patient_name || "Patient";

    let data = allClinicalNotes[docId] || null;
    if (!data && db) {
        try {
            const snap = await db.collection("booking_clinical_notes").doc(docId).get();
            if (snap.exists) data = snap.data();
        } catch (e) {}
    }

    document.getElementById("chSymptoms").value = data?.symptoms || "";
    document.getElementById("chMedicines").value = data?.medicines || "";
    const condSet = new Set(Array.isArray(data?.conditions) ? data.conditions : []);
    document.querySelectorAll("#chConditionsWrap .ch-cond-cb").forEach(cb => {
        cb.checked = condSet.has(cb.value);
    });
    document.getElementById("chHistoryDetails").value = data?.history_details || "";
    document.getElementById("chAllergies").value = data?.allergies || "";
    document.getElementById("chFastingStatus").value = data?.fasting_status || "Not Required";
    document.getElementById("chFastingHours").value = data?.fasting_hours || "";
    document.getElementById("chBp").value = data?.vitals?.bp || "";
    document.getElementById("chSugar").value = data?.vitals?.sugar || "";
    document.getElementById("chSpo2").value = data?.vitals?.spo2 || "";
    document.getElementById("chPulse").value = data?.vitals?.pulse || "";
    document.getElementById("chWeight").value = data?.vitals?.weight || "";
    document.getElementById("chHeight").value = data?.vitals?.height || "";
    document.getElementById("chPregnancyLmp").value = data?.pregnancy_lmp || "";
    document.getElementById("chRemarks").value = data?.remarks || "";

    const meta = document.getElementById("chMetaFooter");
    if (meta) {
        meta.innerText = data?.updated_by_name || data?.updated_by_email
            ? `Last updated by: ${data.updated_by_name || ""} (${data.updated_by_email || ""})`
            : "Not filled yet.";
    }
    document.getElementById("clinicalHistoryModal").classList.add("active");
};

window.saveClinicalHistory = async function () {
    if (!canManageSampleCollection()) return;
    const docId = document.getElementById("chModalDocId").value;
    const order = allBookings.find(x => x.docId === docId);
    if (!order || !db) return;

    const btn = document.getElementById("btnSaveClinicalHistory");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
    try {
        const conditions = [];
        document.querySelectorAll("#chConditionsWrap .ch-cond-cb:checked").forEach(cb => conditions.push(cb.value));
        const payload = {
            order_id: order.order_id || docId,
            uid: order.uid || "",
            patient_name: order.patient_name || "",
            symptoms: document.getElementById("chSymptoms").value.trim(),
            medicines: document.getElementById("chMedicines").value.trim(),
            conditions,
            history_details: document.getElementById("chHistoryDetails").value.trim(),
            allergies: document.getElementById("chAllergies").value.trim(),
            fasting_status: document.getElementById("chFastingStatus").value,
            fasting_hours: document.getElementById("chFastingHours").value.trim(),
            vitals: {
                bp: document.getElementById("chBp").value.trim(),
                sugar: document.getElementById("chSugar").value.trim(),
                spo2: document.getElementById("chSpo2").value.trim(),
                pulse: document.getElementById("chPulse").value.trim(),
                weight: document.getElementById("chWeight").value.trim(),
                height: document.getElementById("chHeight").value.trim()
            },
            pregnancy_lmp: document.getElementById("chPregnancyLmp").value.trim(),
            remarks: document.getElementById("chRemarks").value.trim(),
            updated_by_email: currentStaff.email || "",
            updated_by_name: String(currentStaff.name || currentStaff.email || "").trim(),
            updated_by_role: currentStaff.role || "",
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };
        await db.collection("booking_clinical_notes").doc(docId).set(payload, { merge: true });
        allClinicalNotes[docId] = { ...payload };
        closeClinicalHistoryModal();
        showAdminToast("Private patient history saved (Admin & Collector only).", "success");
        if (typeof renderBookingsTable === "function") renderBookingsTable();
        if (typeof renderCampBookingsTable === "function") renderCampBookingsTable();
    } catch (err) {
        showMsg("Error saving clinical history: " + err.message, "Error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-save"></i> Save Private Clinical History';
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
// ADMIN & COLLECTION STAFF: LIVE RATE CALCULATOR (BASIC / VIP / CAMP)
// =======================================================
(function () {
    const RC_POPULAR_QUERIES = [
        "CBC", "LFT", "KFT", "Lipid Profile", "Thyroid",
        "HbA1c", "Vitamin D3", "Vitamin B12", "BHAVYA GOLD", "BHAVYA PLATINUM"
    ];

    const RC_WA_REPLY_URL = "https://asia-south1-bhavya-care.cloudfunctions.net/whatsappReply";
    const rcState = {
        mode: "basic",
        includeHomeColl: false,
        items: [],
        listenersBound: false,
        waSending: false,
        lastReqKey: "",
        lastReqId: ""
    };

    function rcMakeRequestId() {
        let rand = "";
        if (typeof crypto !== "undefined" && crypto.getRandomValues) {
            const bytes = new Uint8Array(10);
            crypto.getRandomValues(bytes);
            rand = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
        } else {
            rand = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
        }
        return ("rcq_" + Date.now().toString(36) + "_" + rand).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48);
    }

    function rcSetWaStatus(kind, html) {
        const el = document.getElementById("rcWaApiStatus");
        if (!el) return;
        if (!kind || !html) {
            el.style.display = "none";
            el.className = "rc-wa-status";
            el.innerHTML = "";
            return;
        }
        el.className = "rc-wa-status " + kind;
        el.innerHTML = html;
        el.style.display = "block";
    }

    function rcResetWaSendState() {
        rcState.lastReqKey = "";
        rcState.lastReqId = "";
        rcSetWaStatus(null, "");
    }

    function isSellableForRateCalc(s) {
        if (!s || !s.service_id) return false;
        const idUp = String(s.service_id).trim().toUpperCase();
        if (idUp.startsWith("VIP-FREE-") || idUp.startsWith("SURP-")) return false;
        const st = String(s.status ?? "active").trim().toLowerCase();
        if (["inactive", "disabled", "false", "0"].includes(st)) return false;
        const ty = String(s.service_type || "").toLowerCase().trim();
        if (/surprise[ _]package/i.test(ty)) return false;
        return Number(s.basic_price || s.service_price || 0) > 0;
    }

    function getModePriceForSingle(svc, mode) {
        const mrp = Math.round(Number(svc.service_price || svc.basic_price || 0));
        const basic = Math.round(Number(svc.basic_price || svc.service_price || 0));
        const vip = Math.round(Number(svc.vip_price || basic));
        const campRaw = Math.round(Number(svc.camp_price || 0));
        const camp = campRaw > 0 ? campRaw : basic;
        const price = mode === "camp" ? camp : (mode === "vip" ? vip : basic);
        return { mrp: Math.max(mrp, basic), basic, vip, camp, campFallback: campRaw <= 0, price };
    }

    function computeQuoteForMode(items, mode, includeHomeColl, rules) {
        const list = Array.isArray(items) ? items : [];
        const r = rules || {};
        const matcher = (typeof window !== "undefined" && window.bhvRateCalcMatcher)
            ? window.bhvRateCalcMatcher
            : { isPackageCatalogItem: () => false, isSingleCoveredByPackage: () => false };

        const pkgs = list.filter(s => matcher.isPackageCatalogItem(s));
        let totalMrp = 0;
        let basicSubtotal = 0;
        let subtotal = 0;
        let dupAvoidedTotal = 0;
        let dupCount = 0;
        let campFallbackCount = 0;

        const rows = list.map(svc => {
            const p = getModePriceForSingle(svc, mode);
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
                return {
                    svc, isPkg, coveredByName: coveredBy.service_name,
                    mrp: p.mrp, basic: p.basic, modeUnit: p.price,
                    effective: 0, campFallback: mode === "camp" && p.campFallback
                };
            }
            totalMrp += p.mrp;
            basicSubtotal += p.basic;
            subtotal += p.price;
            if (mode === "camp" && p.campFallback) campFallbackCount++;
            return {
                svc, isPkg, coveredByName: "",
                mrp: p.mrp, basic: p.basic, modeUnit: p.price,
                effective: p.price, campFallback: mode === "camp" && p.campFallback
            };
        });

        const stdFee = Math.max(0, Math.round(Number(r.home_collection_charge ?? 50)));
        const freeLimit = mode === "vip"
            ? Math.max(0, Math.round(Number(r.free_collection_limit_vip ?? 100)))
            : Math.max(0, Math.round(Number(r.free_collection_limit_basic ?? 300)));

        let homeCollFee = 0;
        let homeCollReason = "";
        if (mode === "camp") {
            homeCollFee = 0;
            homeCollReason = "Camp Desk Only (No Home Collection)";
        } else if (!includeHomeColl || list.length === 0) {
            homeCollFee = 0;
            homeCollReason = list.length === 0 ? "Add tests to calculate" : "Centre Visit (₹0)";
        } else if (subtotal >= freeLimit) {
            homeCollFee = 0;
            homeCollReason = "FREE (Order ≥ ₹" + freeLimit + ")";
        } else {
            homeCollFee = stdFee;
            homeCollReason = "Below ₹" + freeLimit + " free limit";
        }

        const payable = subtotal + homeCollFee;
        const savingsVsMrp = Math.max(0, totalMrp - subtotal);
        const mrpPct = totalMrp > 0 ? Math.round((savingsVsMrp / totalMrp) * 100) : 0;
        const extraVsBasic = Math.max(0, basicSubtotal - subtotal);

        return {
            mode, rows, totalMrp, basicSubtotal, subtotal,
            homeCollFee, homeCollReason, freeLimit, stdFee, payable,
            savingsVsMrp, mrpPct, extraVsBasic, dupAvoidedTotal, dupCount, campFallbackCount
        };
    }

    if (typeof window !== "undefined") {
        window.bhvComputeRateCalcQuote = computeQuoteForMode;
    }

    function modeLabel(mode) {
        if (mode === "vip") return "VIP Member Rates";
        if (mode === "camp") return "Health Camp Rates";
        return "Basic Rates";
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

    function buildQuoteShareText(q) {
        const lines = [];
        lines.push("Bhavya Diagnostics — Rate Quotation");
        lines.push("Plan: " + modeLabel(q.mode));
        lines.push("--------------------------------");
        q.rows.forEach((row, i) => {
            const label = (i + 1) + ". " + row.svc.service_name;
            if (row.coveredByName) {
                lines.push(label + " — ₹0 (Included in " + row.coveredByName + ")");
            } else {
                const tag = row.campFallback ? " (Basic)" : "";
                lines.push(label + " — ₹" + row.effective.toLocaleString("en-IN") + tag);
                if (row.isPkg) {
                    const subTests = bhvGetServiceIncludedTests(row.svc);
                    if (subTests.length > 0) {
                        lines.push("   Included Tests (" + subTests.length + "):");
                        subTests.forEach(t => lines.push("   • " + t));
                    }
                }
            }
        });
        lines.push("--------------------------------");
        if (q.totalMrp > q.subtotal) {
            lines.push("TOTAL " + q.totalMrp.toLocaleString("en-IN") + " ka hai, " + q.subtotal.toLocaleString("en-IN") + " me ho jayega");
            lines.push("Total MRP: ₹" + q.totalMrp.toLocaleString("en-IN"));
        }
        lines.push("Tests Subtotal: ₹" + q.subtotal.toLocaleString("en-IN"));
        if (q.mode === "camp") {
            lines.push("Collection: Camp Desk Only (₹0)");
        } else {
            lines.push("Collection Charge: " + (q.homeCollFee > 0 ? "₹" + q.homeCollFee : "FREE (₹0)"));
        }
        lines.push("Estimated Total Payable: ₹" + q.payable.toLocaleString("en-IN"));
        if (q.savingsVsMrp > 0) {
            lines.push("Total Savings vs MRP: ₹" + q.savingsVsMrp.toLocaleString("en-IN") + " (" + q.mrpPct + "% OFF)");
        }
        if (q.mode !== "basic" && q.extraVsBasic > 0) {
            lines.push("Extra Savings vs Basic: ₹" + q.extraVsBasic.toLocaleString("en-IN"));
        }
        if (q.dupAvoidedTotal > 0) {
            lines.push("Duplicate Test Saved: ₹" + q.dupAvoidedTotal.toLocaleString("en-IN") + " (" + q.dupCount + " included free)");
        }
        lines.push("");
        lines.push("Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh");
        lines.push("Call / WhatsApp: 89501 12467");
        lines.push("bhavyadiagnostics.com");
        return lines.join("\n");
    }

    function renderPopularChips() {
        const box = document.getElementById("rcQuickChips");
        if (!box) return;
        box.innerHTML = RC_POPULAR_QUERIES.map(lbl =>
            '<button type="button" class="rc-chip" data-rc-chip="' + escapeHtml(lbl) + '">' + escapeHtml(lbl) + "</button>"
        ).join("");
    }

    function renderSearchResults() {
        const box = document.getElementById("rcSearchResults");
        const inp = document.getElementById("rcSearchInput");
        if (!box || !inp) return;

        const q = String(inp.value || "").trim().toLowerCase();
        const pool = (Array.isArray(allCatalogServices) ? allCatalogServices : []).filter(isSellableForRateCalc);

        if (!q) {
            box.style.display = "none";
            box.innerHTML = "";
            return;
        }
        if (pool.length === 0) {
            box.innerHTML = '<div class="rc-res-empty">Catalog loading or empty. Tap Refresh Sheet above.</div>';
            box.style.display = "block";
            return;
        }

        const tokens = q.split(/\s+/).filter(Boolean);
        const matches = pool.filter(s => {
            const hay = [s.service_name, s.second_name, s.service_id, s.service_category, s.description].join(" ").toLowerCase();
            return tokens.every(t => hay.includes(t));
        }).sort((a, b) => {
            const aName = String(a.service_name || "").toLowerCase();
            const bName = String(b.service_name || "").toLowerCase();
            const aExact = aName === q || aName.includes(q) ? 0 : 1;
            const bExact = bName === q || bName.includes(q) ? 0 : 1;
            if (aExact !== bExact) return aExact - bExact;
            const aPkg = window.bhvRateCalcMatcher.isPackageCatalogItem(a) ? 0 : 1;
            const bPkg = window.bhvRateCalcMatcher.isPackageCatalogItem(b) ? 0 : 1;
            return aPkg - bPkg;
        }).slice(0, 18);

        if (matches.length === 0) {
            box.innerHTML = '<div class="rc-res-empty">No matching tests or packages found for "' + escapeHtml(inp.value) + '".</div>';
            box.style.display = "block";
            return;
        }

        box.innerHTML = matches.map(s => {
            const sid = String(s.service_id);
            const p = getModePriceForSingle(s, rcState.mode);
            const isPkg = window.bhvRateCalcMatcher.isPackageCatalogItem(s);
            const added = rcState.items.some(i => String(i.service_id) === sid);
            const meta = (rcState.mode === "camp" && p.campFallback) ? " • Basic fallback" : "";
            return '<div class="rc-res-row">' +
                '<div class="rc-res-info">' +
                    '<div class="rc-res-name">' +
                        '<span class="rc-type-pill ' + (isPkg ? "pkg" : "tst") + '">' + (isPkg ? "PKG" : "TEST") + '</span> ' +
                        escapeHtml(s.service_name) +
                    '<button type="button" class="rc-info-btn" data-rc-info="' + escapeHtml(sid) + '" title="View details" aria-label="View test or package details"><i class="fas fa-info"></i></button></div>' +
                    '<div class="rc-res-prices">' +
                        '<strong>₹' + p.price.toLocaleString("en-IN") + '</strong>' +
                        (p.mrp > p.price ? ' <del>MRP ₹' + p.mrp.toLocaleString("en-IN") + '</del>' : '') +
                        '<span class="rc-mini-all">B: ₹' + p.basic + ' · V: ₹' + p.vip + ' · C: ₹' + p.camp + meta + '</span>' +
                    '</div>' +
                '</div>' +
                '<button type="button" class="rc-add-btn ' + (added ? "added" : "") + '" data-rc-add="' + escapeHtml(sid) + '">' +
                    (added ? "✓ Added" : "+ Add") +
                '</button>' +
            '</div>';
        }).join("");
        box.style.display = "block";
    }

    function renderRateCalcUI() {
        document.querySelectorAll("#rateCalculatorModal .rc-mode-btn").forEach(btn => {
            const m = btn.getAttribute("data-rc-mode");
            btn.classList.toggle("active", m === rcState.mode);
        });

        const hcCb = document.getElementById("rcHomeCollToggle");
        const hcHint = document.getElementById("rcHomeCollHint");
        const q = computeQuoteForMode(rcState.items, rcState.mode, rcState.includeHomeColl, sheetRules);
        const qB = computeQuoteForMode(rcState.items, "basic", rcState.includeHomeColl, sheetRules);
        const qV = computeQuoteForMode(rcState.items, "vip", rcState.includeHomeColl, sheetRules);
        const qC = computeQuoteForMode(rcState.items, "camp", false, sheetRules);

        if (hcCb) {
            hcCb.disabled = (rcState.mode === "camp");
            hcCb.checked = (rcState.mode !== "camp") && rcState.includeHomeColl;
        }
        if (hcHint) hcHint.innerText = q.homeCollReason;

        const countEl = document.getElementById("rcSelectedCount");
        if (countEl) countEl.innerText = rcState.items.length + " Selected";

        const listEl = document.getElementById("rcSelectedList");
        if (listEl) {
            if (q.rows.length === 0) {
                listEl.innerHTML = '<div class="rc-empty-sel">Search &amp; add tests above (e.g. CBC, LFT, KFT, BHAVYA GOLD) to see live rates and savings.</div>';
            } else {
                listEl.innerHTML = q.rows.map(row => {
                    const sid = String(row.svc.service_id);
                    const subNote = row.coveredByName
                        ? '<div class="rc-dup-pill"><i class="fas fa-check-circle"></i> Included in ' + escapeHtml(row.coveredByName) + ' (₹0 extra · saves ₹' + row.modeUnit.toLocaleString("en-IN") + ')</div>'
                        : (row.campFallback ? '<div class="rc-fallback-note">No separate camp rate — using Basic rate</div>' : '');
                    const rightPrice = row.coveredByName
                        ? '<div class="rc-sel-price free">₹0</div><del class="rc-sel-mrp">₹' + row.modeUnit.toLocaleString("en-IN") + '</del>'
                        : '<div class="rc-sel-price">₹' + row.effective.toLocaleString("en-IN") + '</div>' +
                          (row.mrp > row.effective ? '<del class="rc-sel-mrp">MRP ₹' + row.mrp.toLocaleString("en-IN") + '</del>' : '') +
                          (rcState.mode !== "basic" && row.basic > row.effective ? '<div class="rc-sel-vsb">Basic ₹' + row.basic.toLocaleString("en-IN") + '</div>' : '');
                    return '<div class="rc-sel-row ' + (row.coveredByName ? "covered" : "") + '">' +
                        '<div class="rc-sel-left">' +
                            '<div class="rc-sel-title"><span class="rc-type-pill ' + (row.isPkg ? "pkg" : "tst") + '">' + (row.isPkg ? "PKG" : "TEST") + '</span> ' + escapeHtml(row.svc.service_name) + '<button type="button" class="rc-info-btn" data-rc-info="' + escapeHtml(sid) + '" title="View details" aria-label="View test or package details"><i class="fas fa-info"></i></button></div>' +
                            subNote +
                        '</div>' +
                        '<div class="rc-sel-right">' + rightPrice + '</div>' +
                        '<button type="button" class="rc-rem-btn" data-rc-rem="' + escapeHtml(sid) + '" title="Remove">×</button>' +
                    '</div>';
                }).join("");
            }
        }

        const sumEl = document.getElementById("rcSummaryBox");
        if (sumEl) {
            sumEl.innerHTML =
                '<div class="rc-sum-head">' + escapeHtml(modeLabel(rcState.mode)) + ' Summary</div>' +
                (q.totalMrp > q.subtotal ? '<div class="rc-sum-row muted"><span>Total MRP</span><span><del>₹' + q.totalMrp.toLocaleString("en-IN") + '</del></span></div>' : '') +
                (rcState.mode !== "basic" && q.basicSubtotal > 0 ? '<div class="rc-sum-row muted"><span>Basic Rate Total</span><span>₹' + q.basicSubtotal.toLocaleString("en-IN") + '</span></div>' : '') +
                '<div class="rc-sum-row"><span>Tests Subtotal</span><strong>₹' + q.subtotal.toLocaleString("en-IN") + '</strong></div>' +
                '<div class="rc-sum-row"><span>Collection Charge</span><strong>' + (q.homeCollFee > 0 ? "+₹" + q.homeCollFee : "FREE (₹0)") + '</strong></div>' +
                '<div class="rc-sum-total"><span>Estimated Payable</span><span>₹' + q.payable.toLocaleString("en-IN") + '</span></div>' +
                '<div class="rc-savings-wrap">' +
                    (q.savingsVsMrp > 0 ? '<span class="rc-sav-pill mrp"><i class="fas fa-tag"></i> Save vs MRP: ₹' + q.savingsVsMrp.toLocaleString("en-IN") + ' (' + q.mrpPct + '% OFF)</span>' : '') +
                    (rcState.mode !== "basic" && q.extraVsBasic > 0 ? '<span class="rc-sav-pill extra"><i class="fas fa-crown"></i> Extra vs Basic: ₹' + q.extraVsBasic.toLocaleString("en-IN") + '</span>' : '') +
                    (q.dupAvoidedTotal > 0 ? '<span class="rc-sav-pill dup"><i class="fas fa-check-circle"></i> Duplicate Saved: ₹' + q.dupAvoidedTotal.toLocaleString("en-IN") + '</span>' : '') +
                '</div>';
        }

        const cmpEl = document.getElementById("rcCompareGrid");
        if (cmpEl) {
            const card = (m, label, data) =>
                '<button type="button" class="rc-cmp-card ' + m + (rcState.mode === m ? " active" : "") + '" data-rc-mode="' + m + '">' +
                    '<span class="rc-cmp-lbl">' + label + '</span>' +
                    '<strong class="rc-cmp-val">₹' + data.payable.toLocaleString("en-IN") + '</strong>' +
                    '<small class="rc-cmp-sub">' + (data.savingsVsMrp > 0 ? "Save ₹" + data.savingsVsMrp.toLocaleString("en-IN") : "Standard") + '</small>' +
                '</button>';
            cmpEl.innerHTML = card("basic", "Basic", qB) + card("vip", "VIP", qV) + card("camp", "Camp", qC);
        }

        const quoteActionsDisabled = (rcState.items.length === 0);
        const copyBtn = document.getElementById("rcCopyBtn");
        const waBtn = document.getElementById("rcWaBtn");
        if (copyBtn) copyBtn.disabled = quoteActionsDisabled;
        if (waBtn) {
            waBtn.disabled = quoteActionsDisabled || rcState.waSending;
            if (!rcState.waSending) waBtn.innerHTML = '<i class="fab fa-whatsapp"></i> Send WhatsApp';
        }
        rcResetWaSendState();
    }

    function bindModalEventsOnce() {
        if (rcState.listenersBound) return;
        const modal = document.getElementById("rateCalculatorModal");
        if (!modal) return;
        rcState.listenersBound = true;

        modal.addEventListener("click", (e) => {
            const modeBtn = e.target.closest("[data-rc-mode]");
            if (modeBtn) {
                rcState.mode = modeBtn.getAttribute("data-rc-mode") || "basic";
                renderSearchResults();
                renderRateCalcUI();
                return;
            }
            const addBtn = e.target.closest("[data-rc-add]");
            if (addBtn) {
                const sid = addBtn.getAttribute("data-rc-add");
                const idx = rcState.items.findIndex(i => String(i.service_id) === String(sid));
                if (idx >= 0) {
                    rcState.items.splice(idx, 1);
                } else {
                    const svc = (allCatalogServices || []).find(s => String(s.service_id) === String(sid));
                    if (svc) rcState.items.push(svc);
                }
                renderSearchResults();
                renderRateCalcUI();
                return;
            }
            const remBtn = e.target.closest("[data-rc-rem]");
            if (remBtn) {
                const sid = remBtn.getAttribute("data-rc-rem");
                rcState.items = rcState.items.filter(i => String(i.service_id) !== String(sid));
                renderSearchResults();
                renderRateCalcUI();
                return;
            }
            const chipBtn = e.target.closest("[data-rc-chip]");
            if (chipBtn) {
                const inp = document.getElementById("rcSearchInput");
                if (inp) {
                    inp.value = chipBtn.getAttribute("data-rc-chip") || "";
                    inp.focus();
                    renderSearchResults();
                }
                return;
            }
        });

        const inp = document.getElementById("rcSearchInput");
        if (inp) {
            inp.addEventListener("input", renderSearchResults);
        }
        const hcCb = document.getElementById("rcHomeCollToggle");
        if (hcCb) {
            hcCb.addEventListener("change", () => {
                rcState.includeHomeColl = !!hcCb.checked;
                renderRateCalcUI();
            });
        }
        const mobInp = document.getElementById("rcWaMobileInput");
        if (mobInp) {
            mobInp.addEventListener("input", rcResetWaSendState);
        }
    }

    window.openRateCalculator = async function (defaultMode) {
        if (typeof canManageSampleCollection === "function" && !canManageSampleCollection()) {
            return showMsg("Only Admin and Collection Staff can open the Rate Calculator.", "Access Denied");
        }
        if (defaultMode === "basic" || defaultMode === "vip" || defaultMode === "camp") {
            rcState.mode = defaultMode;
        }
        bindModalEventsOnce();
        renderPopularChips();
        const modal = document.getElementById("rateCalculatorModal");
        if (modal) modal.classList.add("active");
        renderRateCalcUI();

        if (!Array.isArray(allCatalogServices) || allCatalogServices.length === 0) {
            const box = document.getElementById("rcSearchResults");
            if (box) { box.innerHTML = '<div class="rc-res-empty">Loading live Google Sheet catalog...</div>'; box.style.display = "block"; }
            if (typeof loadSheetRulesAndCatalog === "function") await loadSheetRulesAndCatalog(false);
        }
        renderSearchResults();
        renderRateCalcUI();
        setTimeout(() => document.getElementById("rcSearchInput")?.focus(), 80);
    };

    window.closeRateCalculator = function () {
        const modal = document.getElementById("rateCalculatorModal");
        if (modal) modal.classList.remove("active");
    };

    window.clearRateCalcItems = function () {
        rcState.items = [];
        const inp = document.getElementById("rcSearchInput");
        if (inp) inp.value = "";
        renderSearchResults();
        renderRateCalcUI();
    };

    window.refreshRateCalcCatalog = async function () {
        const btn = document.getElementById("rcRefreshSheetBtn");
        if (btn) btn.disabled = true;
        try {
            if (typeof loadSheetRulesAndCatalog === "function") await loadSheetRulesAndCatalog(true);
            showAdminToast("Live rates refreshed from Google Sheet.", "success");
            renderSearchResults();
            renderRateCalcUI();
        } catch (e) {
            showAdminToast("Could not refresh sheet right now.", "error");
        } finally {
            if (btn) btn.disabled = false;
        }
    };

    window.copyRateCalcQuote = async function () {
        if (rcState.items.length === 0) return;
        const q = computeQuoteForMode(rcState.items, rcState.mode, rcState.includeHomeColl, sheetRules);
        const txt = buildQuoteShareText(q);
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(txt);
            } else {
                const ta = document.createElement("textarea");
                ta.value = txt;
                ta.style.position = "fixed";
                ta.style.opacity = "0";
                document.body.appendChild(ta);
                ta.select();
                document.execCommand("copy");
                ta.remove();
            }
            showAdminToast("Rate quotation copied! Ready to paste on WhatsApp.", "success");
        } catch (e) {
            showMsg("Copy failed. Please copy manually:\n\n" + txt, "Rate Quotation");
        }
    };

    window.openRateCalcNormalWhatsApp = function () {
        if (rcState.items.length === 0) return;
        const q = computeQuoteForMode(rcState.items, rcState.mode, rcState.includeHomeColl, sheetRules);
        const txt = buildQuoteShareText(q);
        const parts = bhvSplitQuoteForWhatsApp(txt);
        const shareTxt = parts.length > 1 ? parts[0] : txt;
        const digits = String(document.getElementById("rcWaMobileInput")?.value || "").replace(/\D/g, "");
        const mob10 = digits.length >= 10 ? digits.slice(-10) : "";
        const url = /^[6-9]\d{9}$/.test(mob10)
            ? "https://wa.me/91" + mob10 + "?text=" + encodeURIComponent(shareTxt)
            : "https://wa.me/?text=" + encodeURIComponent(shareTxt);
        window.open(url, "_blank", "noopener,noreferrer");
        if (parts.length > 1 && typeof showAdminToast === "function") {
            showAdminToast("Quote is long (" + parts.length + " parts). Opened Part 1 — use Copy Quote for full text or Send via API.", "info");
        }
    };

    window.shareRateCalcWhatsApp = async function () {
        if (rcState.items.length === 0 || rcState.waSending) return;
        const rawInput = String(document.getElementById("rcWaMobileInput")?.value || "").trim();
        if (!rawInput) {
            window.openRateCalcNormalWhatsApp();
            rcSetWaStatus("info", "Opened normal WhatsApp. Enter a 10-digit mobile number to send directly via official WhatsApp API.");
            return;
        }
        const digits = rawInput.replace(/\D/g, "");
        const mob10 = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
        if (!/^[6-9]\d{9}$/.test(mob10)) {
            rcSetWaStatus("err", "Please enter a valid 10-digit Indian mobile number, or leave it blank to open normal WhatsApp.");
            return;
        }

        const q = computeQuoteForMode(rcState.items, rcState.mode, rcState.includeHomeColl, sheetRules);
        const fullTxt = buildQuoteShareText(q);
        const parts = bhvSplitQuoteForWhatsApp(fullTxt);

        const user = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
        if (!user) {
            rcSetWaStatus("err", 'Session expired. Please login again, or send via normal WhatsApp:<div class="rc-wa-fallback-row"><button type="button" class="rc-wa-fallback-btn" onclick="openRateCalcNormalWhatsApp()"><i class="fab fa-whatsapp"></i> Send via Normal WhatsApp (+91 ' + escapeHtml(mob10) + ')</button></div>');
            return;
        }

        const phone = "91" + mob10;
        const reqKey = phone + "|" + fullTxt;
        if (rcState.lastReqKey !== reqKey || !rcState.lastReqId) {
            rcState.lastReqKey = reqKey;
            rcState.lastReqId = rcMakeRequestId();
            rcState.sentPartIndexes = {};
        }
        if (!rcState.sentPartIndexes) rcState.sentPartIndexes = {};
        const baseReqId = String(rcState.lastReqId || rcMakeRequestId()).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 88);

        const waBtn = document.getElementById("rcWaBtn");
        rcState.waSending = true;
        if (waBtn) {
            waBtn.disabled = true;
            waBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ' + (parts.length > 1 ? "Sending " + parts.length + " parts..." : "Sending via API...");
        }
        rcSetWaStatus("info", "Checking 24-hour WhatsApp API window &amp; sending" + (parts.length > 1 ? " (" + parts.length + " parts)" : "") + " to +91 " + escapeHtml(mob10) + "...");

        const fallbackButtons =
            '<div class="rc-wa-fallback-row">' +
                '<button type="button" class="rc-wa-fallback-btn" onclick="openRateCalcNormalWhatsApp()"><i class="fab fa-whatsapp"></i> Send via Normal WhatsApp (+91 ' + escapeHtml(mob10) + ')</button>' +
                '<button type="button" class="rc-wa-retry-btn" onclick="shareRateCalcWhatsApp()"><i class="fas fa-redo-alt"></i> Retry API</button>' +
            '</div>';

        try {
            const token = await user.getIdToken();
            for (let i = 0; i < parts.length; i++) {
                if (rcState.sentPartIndexes[i]) continue;
                if (parts.length > 1) {
                    rcSetWaStatus("info", "Sending Part " + (i + 1) + " of " + parts.length + " via WhatsApp API to +91 " + escapeHtml(mob10) + "...");
                }
                let partReqId = parts.length === 1 ? baseReqId : (baseReqId + "_p" + (i + 1));
                if (partReqId.length < 16) partReqId = partReqId.padEnd(16, "0");

                const res = await fetch(RC_WA_REPLY_URL, {
                    method: "POST",
                    cache: "no-store",
                    credentials: "omit",
                    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
                    body: JSON.stringify({ phone, text: parts[i], requestId: partReqId }),
                    signal: AbortSignal.timeout(45000)
                });
                let data = {};
                try { data = await res.json(); } catch {}

                if (res.ok && data.status === "accepted") {
                    rcState.sentPartIndexes[i] = true;
                    continue;
                }

                const code = String(data.error || ("HTTP_" + res.status));
                if (code === "WINDOW_CLOSED") {
                    rcState.lastReqKey = "";
                    rcState.lastReqId = "";
                    rcState.sentPartIndexes = {};
                    rcSetWaStatus("warn",
                        '<div><i class="fas fa-clock"></i> <strong>24-hour WhatsApp API window is closed</strong> for +91 ' + escapeHtml(mob10) + '. Ask the patient to send <strong>"Hi"</strong> to your WhatsApp API number (then tap Retry API), or send from your normal WhatsApp account:</div>' +
                        fallbackButtons
                    );
                    return;
                }
                if (code === "NOT_CONTACTABLE") {
                    rcState.lastReqKey = "";
                    rcState.lastReqId = "";
                    rcState.sentPartIndexes = {};
                    rcSetWaStatus("warn",
                        '<div><i class="fas fa-info-circle"></i> <strong>No active WhatsApp API chat found</strong> for +91 ' + escapeHtml(mob10) + ' (new number or opted out). Ask the patient to send <strong>"Hi"</strong> first (then tap Retry API), or send from your normal WhatsApp account:</div>' +
                        fallbackButtons
                    );
                    return;
                }
                if (code === "SEND_OUTCOME_UNKNOWN") {
                    rcSetWaStatus("err",
                        '<div><i class="fas fa-exclamation-triangle"></i> Send outcome unknown on Part ' + (i + 1) + '/' + parts.length + ' — please check WhatsApp Inbox before resending to avoid duplicate messages.</div>'
                    );
                    return;
                }
                if (i === 0) {
                    rcState.lastReqKey = "";
                    rcState.lastReqId = "";
                    rcState.sentPartIndexes = {};
                }
                rcSetWaStatus("err",
                    '<div>WhatsApp API could not send Part ' + (i + 1) + '/' + parts.length + ' (' + escapeHtml(code) + '). You can retry API or send via normal WhatsApp:</div>' +
                    fallbackButtons
                );
                return;
            }

            rcState.lastReqKey = "";
            rcState.lastReqId = "";
            rcState.sentPartIndexes = {};
            const sentNote = parts.length > 1
                ? "Full quotation (" + parts.length + " parts with all included tests) sent via <strong>Official WhatsApp API</strong> to +91 " + escapeHtml(mob10) + "!"
                : "Quotation sent via <strong>Official WhatsApp API</strong> to +91 " + escapeHtml(mob10) + "!";
            rcSetWaStatus("ok", '<i class="fas fa-check-circle"></i> ' + sentNote);
            if (typeof showAdminToast === "function") {
                showAdminToast("Quotation sent via WhatsApp API to +91 " + mob10 + (parts.length > 1 ? " (" + parts.length + " parts)" : ""), "success");
            }
        } catch (err) {
            rcSetWaStatus("err",
                '<div>Network/timeout error while calling WhatsApp API. Check Inbox before retrying, or send via normal WhatsApp:</div>' +
                '<div class="rc-wa-fallback-row"><button type="button" class="rc-wa-fallback-btn" onclick="openRateCalcNormalWhatsApp()"><i class="fab fa-whatsapp"></i> Send via Normal WhatsApp (+91 ' + escapeHtml(mob10) + ')</button></div>'
            );
        } finally {
            rcState.waSending = false;
            if (waBtn) {
                waBtn.disabled = (rcState.items.length === 0);
                waBtn.innerHTML = '<i class="fab fa-whatsapp"></i> Send WhatsApp';
            }
        }
    };
})();



// =======================================================
// PHASE 2: DAILY STAFF CASH / UPI HANDOVER SUMMARY (SUPER ADMIN + BOOKING STAFF)
// =======================================================
(function () {
    const hoState = {
        dateIso: "",
        dateMode: "payment",
        staffFilter: "ALL"
    };

    function hoToIstIso(val) {
        if (!val) return "";
        if (typeof val === "string") {
            const s = val.trim();
            if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
        }
        let d = null;
        if (typeof getDateObj === "function") {
            d = getDateObj(val);
        } else if (val && typeof val.toDate === "function") {
            d = val.toDate();
        } else if (val instanceof Date) {
            d = val;
        } else if (typeof val === "number") {
            d = new Date(val);
        } else if (typeof val === "string") {
            const parsed = new Date(val);
            if (!isNaN(parsed.getTime())) d = parsed;
        }
        if (!d || isNaN(d.getTime())) return "";
        try {
            return new Intl.DateTimeFormat("en-CA", {
                timeZone: "Asia/Kolkata",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }).format(d);
        } catch (e) {
            const ist = new Date(d.getTime() + 330 * 60000);
            return ist.toISOString().slice(0, 10);
        }
    }

    function hoTodayIstOffset(daysOffset) {
        const d = new Date(Date.now() + (daysOffset || 0) * 86400000);
        return hoToIstIso(d);
    }

    function hoResolveStaffName(b, isCashfree) {
        const cleanColl = (typeof getSafeCollectorDisplayName === "function")
            ? getSafeCollectorDisplayName(b.sample_collected_by)
            : String(b.sample_collected_by || "").trim();
        if (isCashfree) return "Online (Cashfree Gateway)";
        const candidates = [
            b.paid_marked_by,
            cleanColl,
            b.sample_marked_by_name,
            b.sample_marked_by,
            b.booked_by_staff,
            b.booked_by_admin
        ];
        for (const c of candidates) {
            const t = String(c || "").trim();
            if (t) return t;
        }
        return "Centre Desk / Unassigned";
    }

    function computeDailyHandover(bookings, targetIso, dateMode) {
        const list = Array.isArray(bookings) ? bookings : [];
        const mode = dateMode === "booking" ? "booking" : "payment";
        const staffMap = new Map();
        const paidRows = [];
        const dueRows = [];
        const reviewRows = [];

        let totalCash = 0, cashCount = 0;
        let totalUpi = 0, upiCount = 0;
        let totalOnline = 0, onlineCount = 0;
        let totalDue = 0, dueCount = 0;

        for (const b of list) {
            if (!b) continue;
            const stLow = String(b.status || "").toLowerCase();
            if (stLow.includes("cancel")) continue;

            const amt = Math.max(0, Math.round(Number(b.final_total ?? b.final_payable ?? 0) || 0));
            const billLabel = (typeof v8mBill === "function") ? String(v8mBill(b) || "") : "";
            const ps = String(b.payment_status || "").trim().toUpperCase();
            const isRefundOrReview = !!b.refund_status || !!b.payment_lock || billLabel.startsWith("REFUND") || billLabel === "REVIEW";
            const isPaid = !isRefundOrReview && (billLabel.startsWith("PAID") || ["PAID", "COMPLETE", "COMPLETED", "VERIFIED"].includes(ps));
            const isCashfree = !!(b.payment_gateway === "Cashfree" || b.cf_payment_id || b.cf_order_id || b.cashfree_method);

            const bookIso = hoToIstIso(b.created_at || b.date);
            const payIso = hoToIstIso(b.wa_payment_at || b.cashfree_verified_at || b.paid_at || b.sample_collected_at || b.created_at || b.date);
            const colIso = hoToIstIso(b.sample_collected_at) || bookIso;
            const matchIso = mode === "booking" ? bookIso : (isPaid ? payIso : colIso);
            if (matchIso !== targetIso) continue;

            const staffName = hoResolveStaffName(b, isPaid && isCashfree);
            const markedBy = String(b.paid_marked_by || b.sample_marked_by_name || b.sample_marked_by || "").trim();
            const orderId = String(b.order_id || b.docId || "-");
            const patientName = String(b.patient_name || "Patient");
            const sourceLabel = String(b.booking_source || "").toLowerCase() === "camp" ? "Camp" : (String(b.booking_source || "").toLowerCase() === "walkin" ? "Walk-in" : "Online");

            if (isRefundOrReview) {
                reviewRows.push({ orderId, patientName, sourceLabel, amt, staffName, status: billLabel || b.refund_status || "REVIEW" });
                continue;
            }

            if (!isPaid) {
                if (amt > 0) {
                    totalDue += amt;
                    dueCount++;
                    dueRows.push({ orderId, patientName, sourceLabel, amt, staffName, status: b.status || "Pending" });
                }
                continue;
            }

            let channel = "cash";
            let channelLabel = "Cash";
            if (isCashfree) {
                channel = "online";
                channelLabel = "Online (" + String(b.cashfree_method || "Cashfree") + ")";
                totalOnline += amt;
                onlineCount++;
            } else {
                const rawMethod = String(b.payment_method || b.wa_payment_mode || b.payment_mode || "").trim();
                if (/upi|gpay|phonepe|paytm|qr/i.test(rawMethod)) {
                    channel = "upi";
                    channelLabel = "Manual UPI";
                    totalUpi += amt;
                    upiCount++;
                } else {
                    channel = "cash";
                    channelLabel = "Cash";
                    totalCash += amt;
                    cashCount++;
                }
            }

            if (!staffMap.has(staffName)) {
                staffMap.set(staffName, {
                    staff: staffName,
                    isGateway: isCashfree,
                    orders: 0,
                    cash: 0,
                    upi: 0,
                    online: 0,
                    handoverTotal: 0,
                    grandTotal: 0
                });
            }
            const agg = staffMap.get(staffName);
            agg.orders++;
            if (channel === "cash") agg.cash += amt;
            else if (channel === "upi") agg.upi += amt;
            else agg.online += amt;
            agg.handoverTotal = agg.cash + agg.upi;
            agg.grandTotal = agg.cash + agg.upi + agg.online;

            paidRows.push({
                orderId,
                patientName,
                mobile: String(b.mobile || ""),
                sourceLabel,
                channel,
                channelLabel,
                amt,
                staffName,
                markedBy,
                bookIso,
                payIso
            });
        }

        const staffSummary = Array.from(staffMap.values()).sort((a, b) => {
            if (a.isGateway !== b.isGateway) return a.isGateway ? 1 : -1;
            return b.handoverTotal - a.handoverTotal || b.grandTotal - a.grandTotal;
        });

        return {
            targetIso,
            dateMode: mode,
            totals: {
                cash: totalCash, cashCount,
                upi: totalUpi, upiCount,
                online: totalOnline, onlineCount,
                handover: totalCash + totalUpi,
                grandPaid: totalCash + totalUpi + totalOnline,
                paidCount: cashCount + upiCount + onlineCount,
                due: totalDue, dueCount
            },
            staffSummary,
            paidRows,
            dueRows,
            reviewRows
        };
    }

    if (typeof window !== "undefined") {
        window.bhvComputeDailyHandover = computeDailyHandover;
    }

    function canSeeHandover() {
        return currentStaff && (currentStaff.role === "super_admin" || currentStaff.role === "booking_staff");
    }

    function renderDailyHandoverReport() {
        const modal = document.getElementById("dailyHandoverModal");
        if (!modal || !modal.classList.contains("active")) return;
        if (!hoState.dateIso) hoState.dateIso = hoTodayIstOffset(0);

        const dateInp = document.getElementById("hoDateInput");
        const modeSel = document.getElementById("hoDateModeSelect");
        if (dateInp && dateInp.value !== hoState.dateIso) dateInp.value = hoState.dateIso;
        if (modeSel && modeSel.value !== hoState.dateMode) modeSel.value = hoState.dateMode;

        const data = computeDailyHandover(allBookings, hoState.dateIso, hoState.dateMode);
        const t = data.totals;

        const kpiEl = document.getElementById("hoKpiGrid");
        if (kpiEl) {
            kpiEl.innerHTML =
                '<div class="ho-kpi cash"><small>Cash Handover</small><strong>₹' + t.cash.toLocaleString("en-IN") + '</strong><span>' + t.cashCount + ' orders</span></div>' +
                '<div class="ho-kpi upi"><small>Manual UPI</small><strong>₹' + t.upi.toLocaleString("en-IN") + '</strong><span>' + t.upiCount + ' orders</span></div>' +
                '<div class="ho-kpi online"><small>Online (Cashfree)</small><strong>₹' + t.online.toLocaleString("en-IN") + '</strong><span>' + t.onlineCount + ' orders</span></div>' +
                '<div class="ho-kpi due"><small>Pending / Due</small><strong>₹' + t.due.toLocaleString("en-IN") + '</strong><span>' + t.dueCount + ' orders</span></div>';
        }

        const staffBody = document.getElementById("hoStaffTableBody");
        if (staffBody) {
            if (data.staffSummary.length === 0) {
                staffBody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:18px; color:#64748b; font-weight:600;">No paid collections recorded for ' + escapeHtml(hoState.dateIso) + '.</td></tr>';
            } else {
                staffBody.innerHTML = data.staffSummary.map(s => {
                    const activeCls = hoState.staffFilter === s.staff ? " active" : "";
                    return '<tr class="ho-staff-row' + activeCls + '" data-ho-staff="' + escapeHtml(s.staff) + '">' +
                        '<td><strong>' + escapeHtml(s.staff) + '</strong></td>' +
                        '<td>' + s.orders + '</td>' +
                        '<td style="color:#065f46; font-weight:800;">₹' + s.cash.toLocaleString("en-IN") + '</td>' +
                        '<td style="color:#1d4ed8; font-weight:800;">₹' + s.upi.toLocaleString("en-IN") + '</td>' +
                        '<td style="color:#6d28d9; font-weight:700;">₹' + s.online.toLocaleString("en-IN") + '</td>' +
                        '<td><strong>₹' + s.handoverTotal.toLocaleString("en-IN") + '</strong></td>' +
                    '</tr>';
                }).join("") +
                '<tr class="ho-total-row">' +
                    '<td><strong>TOTAL (' + t.paidCount + ' Paid)</strong></td>' +
                    '<td><strong>' + t.paidCount + '</strong></td>' +
                    '<td><strong>₹' + t.cash.toLocaleString("en-IN") + '</strong></td>' +
                    '<td><strong>₹' + t.upi.toLocaleString("en-IN") + '</strong></td>' +
                    '<td><strong>₹' + t.online.toLocaleString("en-IN") + '</strong></td>' +
                    '<td><strong>₹' + t.handover.toLocaleString("en-IN") + '</strong></td>' +
                '</tr>';
            }
        }

        const filterLbl = document.getElementById("hoOrderFilterLabel");
        const visiblePaid = hoState.staffFilter === "ALL"
            ? data.paidRows
            : data.paidRows.filter(r => r.staffName === hoState.staffFilter);
        if (filterLbl) {
            filterLbl.innerHTML = hoState.staffFilter === "ALL"
                ? 'Order-wise Paid Ledger (' + visiblePaid.length + ')'
                : 'Showing: <strong>' + escapeHtml(hoState.staffFilter) + '</strong> (' + visiblePaid.length + ') <button type="button" class="ho-mini-clear" onclick="clearDailyHandoverStaffFilter()">Show All</button>';
        }

        const ordBody = document.getElementById("hoOrdersTableBody");
        if (ordBody) {
            if (visiblePaid.length === 0) {
                ordBody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:14px; color:#64748b;">No orders in this filter.</td></tr>';
            } else {
                ordBody.innerHTML = visiblePaid.map(r => {
                    const pillCls = r.channel === "cash" ? "cash" : (r.channel === "upi" ? "upi" : "online");
                    return '<tr>' +
                        '<td><strong>#' + escapeHtml(r.orderId) + '</strong><br><small style="color:#64748b;">' + escapeHtml(r.sourceLabel) + '</small></td>' +
                        '<td>' + escapeHtml(r.patientName) + '</td>' +
                        '<td>' + escapeHtml(r.staffName) + (r.markedBy && r.markedBy !== r.staffName ? '<br><small style="color:#64748b;">By: ' + escapeHtml(r.markedBy) + '</small>' : '') + '</td>' +
                        '<td><span class="ho-pill ' + pillCls + '">' + escapeHtml(r.channelLabel) + '</span></td>' +
                        '<td style="font-weight:800;">₹' + r.amt.toLocaleString("en-IN") + '</td>' +
                    '</tr>';
                }).join("");
            }
        }

        const extraBox = document.getElementById("hoExtraNotesBox");
        if (extraBox) {
            const notes = [];
            if (data.dueRows.length > 0) {
                notes.push('<div class="ho-warn-box"><strong><i class="fas fa-clock"></i> Pending / Due Orders (' + data.dueRows.length + ' · ₹' + t.due.toLocaleString("en-IN") + '):</strong> ' +
                    data.dueRows.slice(0, 8).map(r => '#' + escapeHtml(r.orderId) + ' ' + escapeHtml(r.patientName) + ' (₹' + r.amt + ')').join(', ') +
                    (data.dueRows.length > 8 ? ' +' + (data.dueRows.length - 8) + ' more' : '') + '</div>');
            }
            if (data.reviewRows.length > 0) {
                notes.push('<div class="ho-review-box"><strong><i class="fas fa-shield-alt"></i> Excluded Refund / Review Orders (' + data.reviewRows.length + '):</strong> ' +
                    data.reviewRows.map(r => '#' + escapeHtml(r.orderId) + ' (' + escapeHtml(r.status) + ')').join(', ') + '</div>');
            }
            if (!adminAllHistoryLoaded) {
                const daysDiff = Math.floor((Date.now() - new Date(hoState.dateIso + "T00:00:00+05:30").getTime()) / 86400000);
                if (daysDiff > ADMIN_BOOKING_LIVE_DAYS - 2) {
                    notes.push('<div class="ho-warn-box">Selected date is older than the 45-day fast window. <button type="button" class="ho-mini-clear" onclick="loadAllBookingHistory()">Load All History</button></div>');
                }
            }
            extraBox.innerHTML = notes.join("");
        }
    }

    window.renderDailyHandoverReport = renderDailyHandoverReport;

    window.openDailyHandoverModal = function () {
        if (!canSeeHandover()) {
            return showMsg("Only Super Admin and Booking Staff can view the Daily Handover summary.", "Access Denied");
        }
        hoState.dateIso = hoTodayIstOffset(0);
        hoState.staffFilter = "ALL";
        const modal = document.getElementById("dailyHandoverModal");
        if (!modal) return;
        modal.classList.add("active");
        if (!modal.dataset.hoBound) {
            modal.dataset.hoBound = "1";
            modal.addEventListener("click", (e) => {
                const tr = e.target.closest("tr.ho-staff-row");
                if (tr) {
                    const st = tr.getAttribute("data-ho-staff") || "ALL";
                    hoState.staffFilter = (hoState.staffFilter === st) ? "ALL" : st;
                    renderDailyHandoverReport();
                }
            });
        }
        renderDailyHandoverReport();
    };

    window.closeDailyHandoverModal = function () {
        document.getElementById("dailyHandoverModal")?.classList.remove("active");
    };

    window.setDailyHandoverQuickDate = function (daysOffset) {
        hoState.dateIso = hoTodayIstOffset(daysOffset);
        hoState.staffFilter = "ALL";
        renderDailyHandoverReport();
    };

    window.onDailyHandoverFilterChange = function () {
        const d = document.getElementById("hoDateInput")?.value;
        const m = document.getElementById("hoDateModeSelect")?.value;
        if (d) hoState.dateIso = d;
        if (m) hoState.dateMode = m;
        hoState.staffFilter = "ALL";
        renderDailyHandoverReport();
    };

    window.clearDailyHandoverStaffFilter = function () {
        hoState.staffFilter = "ALL";
        renderDailyHandoverReport();
    };

    window.exportDailyHandoverCsv = function () {
        if (!canSeeHandover()) return;
        const data = computeDailyHandover(allBookings, hoState.dateIso || hoTodayIstOffset(0), hoState.dateMode);
        const esc = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
        const lines = [
            ["Date", "Order ID", "Patient", "Source", "Staff / Collector", "Marked By", "Mode", "Amount (INR)"].map(esc).join(",")
        ];
        data.paidRows.forEach(r => {
            lines.push([data.targetIso, r.orderId, r.patientName, r.sourceLabel, r.staffName, r.markedBy, r.channelLabel, r.amt].map(esc).join(","));
        });
        lines.push("");
        lines.push(["STAFF SUMMARY", "Orders", "Cash", "Manual UPI", "Online Cashfree", "Cash+UPI Handover", "Grand Total"].map(esc).join(","));
        data.staffSummary.forEach(s => {
            lines.push([s.staff, s.orders, s.cash, s.upi, s.online, s.handoverTotal, s.grandTotal].map(esc).join(","));
        });
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "bhavya_handover_" + data.targetIso + ".csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    window.printDailyHandoverSlip = function () {
        if (!canSeeHandover()) return;
        const data = computeDailyHandover(allBookings, hoState.dateIso || hoTodayIstOffset(0), hoState.dateMode);
        const t = data.totals;
        const rowsHtml = data.staffSummary.map(s =>
            '<tr><td>' + escapeHtml(s.staff) + '</td><td>' + s.orders + '</td><td>₹' + s.cash.toLocaleString("en-IN") + '</td><td>₹' + s.upi.toLocaleString("en-IN") + '</td><td>₹' + s.online.toLocaleString("en-IN") + '</td><td><b>₹' + s.handoverTotal.toLocaleString("en-IN") + '</b></td></tr>'
        ).join("") || '<tr><td colspan="6" style="text-align:center;">No paid collections</td></tr>';
        const ordHtml = data.paidRows.map(r =>
            '<tr><td>#' + escapeHtml(r.orderId) + '</td><td>' + escapeHtml(r.patientName) + '</td><td>' + escapeHtml(r.staffName) + '</td><td>' + escapeHtml(r.channelLabel) + '</td><td>₹' + r.amt.toLocaleString("en-IN") + '</td></tr>'
        ).join("");
        const w = window.open("", "_blank", "width=820,height=720");
        if (!w) return showAdminToast("Popup blocked. Allow popups to print slip.", "error");
        w.document.write('<!doctype html><html><head><title>Daily Handover - ' + escapeHtml(data.targetIso) + '</title><style>body{font-family:Inter,Arial,sans-serif;padding:20px;color:#0f172a}h2{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:12px 0;font-size:12.5px}th,td{border:1px solid #cbd5e1;padding:7px 8px;text-align:left}th{background:#f1f5f9}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0}.kpi{border:1px solid #cbd5e1;border-radius:8px;padding:8px}.sigs{display:flex;justify-content:space-between;margin-top:40px;font-size:12.5px}.sigs div{border-top:1px solid #334155;padding-top:6px;width:220px;text-align:center}</style></head><body>' +
            '<h2>Bhavya Diagnostics — Daily Cash &amp; UPI Handover</h2>' +
            '<div style="font-size:12px;color:#475569;">Date: <b>' + escapeHtml(data.targetIso) + '</b> | Mode: ' + escapeHtml(data.dateMode === "booking" ? "Booking Date" : "Payment Date") + ' | Prepared by: ' + escapeHtml(currentStaff.name || currentStaff.email || "Admin") + '</div>' +
            '<div class="kpis">' +
                '<div class="kpi"><small>Cash Handover</small><br><b>₹' + t.cash.toLocaleString("en-IN") + '</b> (' + t.cashCount + ')</div>' +
                '<div class="kpi"><small>Manual UPI</small><br><b>₹' + t.upi.toLocaleString("en-IN") + '</b> (' + t.upiCount + ')</div>' +
                '<div class="kpi"><small>Online Cashfree</small><br><b>₹' + t.online.toLocaleString("en-IN") + '</b> (' + t.onlineCount + ')</div>' +
                '<div class="kpi"><small>Pending Due</small><br><b>₹' + t.due.toLocaleString("en-IN") + '</b> (' + t.dueCount + ')</div>' +
            '</div>' +
            '<h3>Staff-wise Settlement</h3><table><thead><tr><th>Staff / Collector</th><th>Orders</th><th>Cash</th><th>Manual UPI</th><th>Online Cashfree</th><th>Cash+UPI Handover</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
            (ordHtml ? '<h3>Order-wise Breakdown (' + data.paidRows.length + ')</h3><table><thead><tr><th>Order ID</th><th>Patient</th><th>Staff / Collector</th><th>Mode</th><th>Amount</th></tr></thead><tbody>' + ordHtml + '</tbody></table>' : '') +
            '<div class="sigs"><div>Collector / Staff Signature</div><div>Admin / Desk Verification</div></div>' +
            '<script>window.onload=function(){setTimeout(function(){window.print();},250);};<\/script></body></html>');
        w.document.close();
    };
})();



// =======================================================
// WALK-IN / DESK TAB + SMART SEARCH + HARD COPY DELIVERY + UPLOADER ROLE HELPERS
// =======================================================
function getAdminRoleDisplayLabel(role) {
    const map = {
        super_admin: "Super Admin",
        booking_staff: "Booking Admin",
        report_staff: "Report Team",
        phlebo_staff: "Technician / Phlebo",
        vip_staff: "VIP Desk"
    };
    return map[String(role || "").trim()] || "Staff";
}

function isCampBookingRecord(b) {
    return String(b?.booking_source || "").toLowerCase() === "camp";
}

function isDeskWalkinBookingRecord(b) {
    if (isCampBookingRecord(b)) return false;
    const src = String(b?.booking_source || "").toLowerCase().trim();
    if (src === "walkin" || src === "self" || src === "desk") return true;
    if (src === "online") return false;
    return b?.booked_by_admin === true;
}

function isHardCopyDelivered(b) {
    return String(b?.hard_copy_status || "").trim().toLowerCase() === "delivered";
}

function isHardCopyRequestedPending(b) {
    if (isHardCopyDelivered(b)) return false;
    return b?.hard_copy_requested === true || String(b?.hard_copy_status || "").trim().toLowerCase() === "requested";
}

function formatReportUploaderBadgeHtml(b) {
    const rawBy = String(b?.report_uploaded_by || "").trim();
    const byName = String(b?.report_uploaded_by_name || "").trim();
    const byRole = String(b?.report_uploaded_by_role || "").trim();
    const atTxt = b?.report_uploaded_at ? formatDateDisplay(b.report_uploaded_at) : "";
    if (!rawBy && !byName) return "";

    let displayName = byName || rawBy;
    let roleLabel = byRole ? getAdminRoleDisplayLabel(byRole) : "";
    if (!roleLabel && /\[([^\]]+)\]/.test(rawBy)) {
        const m = rawBy.match(/^([^\[]+)\[([^\]]+)\]/);
        if (m) {
            displayName = m[1].trim();
            roleLabel = m[2].trim();
        }
    }
    const isSuper = /super admin/i.test(roleLabel) || byRole === "super_admin";
    const pillBg = isSuper ? "#fef3c7" : "#e0f2fe";
    const pillCol = isSuper ? "#92400e" : "#075985";
    const rolePill = roleLabel
        ? ` <span style="background:${pillBg}; color:${pillCol}; font-size:9.5px; font-weight:800; padding:1px 6px; border-radius:999px;">${escapeHtml(roleLabel)}</span>`
        : "";
    return `<div style="margin-top:3px; font-size:10.5px; color:#475569; line-height:1.4;">
        <i class="fas fa-user-check" style="color:#059669;"></i> <b>Uploaded by:</b> ${escapeHtml(displayName)}${rolePill}${atTxt ? `<br><span style="color:#64748b;">${escapeHtml(atTxt)}</span>` : ""}
    </div>`;
}

function buildAdminHardCopyStatusHtml(b) {
    if (isHardCopyDelivered(b)) {
        const by = String(b.hard_copy_delivered_by || b.hard_copy_delivered_by_name || "Staff").trim();
        const recv = String(b.hard_copy_receiver || "").trim();
        const at = b.hard_copy_delivered_at ? formatDateDisplay(b.hard_copy_delivered_at) : "";
        return `<div class="hc-status-pill delivered">
            <div><i class="fas fa-print"></i> <strong>Hard Copy Delivered ✓</strong></div>
            <div style="font-size:10.5px; font-weight:600; margin-top:2px;">By: ${escapeHtml(by)}${recv ? ` &bull; To: ${escapeHtml(recv)}` : ""}${at ? `<br>${escapeHtml(at)}` : ""}</div>
        </div>`;
    }
    if (isHardCopyRequestedPending(b)) {
        const modeLbl = String(b.hard_copy_mode || "").toLowerCase() === "center" ? "Centre Pickup" : "Home Delivery";
        return `<div class="hc-status-pill requested">
            <i class="fas fa-print"></i> <strong>Hard Copy Requested</strong> (${escapeHtml(modeLbl)})
        </div>`;
    }
    return "";
}

function scoreWalkinCatalogMatches(services, rawQuery) {
    const q = String(rawQuery || "").toLowerCase().trim();
    if (!q) return [];
    const tokens = q.replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];
    const scored = [];

    for (const s of (Array.isArray(services) ? services : [])) {
        if (!s) continue;
        const sid = String(s.service_id || "").toUpperCase();
        if (sid === "VIP-FREE-001" || sid === "VIP-FREE-002" || sid.startsWith("SURP-")) continue;

        const name = String(s.service_name || "").toLowerCase();
        const second = String(s.second_name || "").toLowerCase();
        const cat = String(s.service_category || "").toLowerCase();
        const desc = String(s.description || "").replace(/<[^>]+>/g, " ").toLowerCase();
        const normName = name.replace(/[^a-z0-9]+/g, " ");
        const normSecond = second.replace(/[^a-z0-9]+/g, " ");
        const sidLow = sid.toLowerCase();
        const combined = `${normName} ${normSecond} ${sidLow} ${cat} ${desc}`;

        let score = 0;
        let matchedViaDesc = false;

        if (sidLow === q || name === q || second === q) score = 120;
        else if (name.startsWith(q) || second.startsWith(q)) score = 105;
        else if (normName.includes(" " + q) || normName.startsWith(q + " ") || normSecond.includes(" " + q)) score = 95;
        else if (name.includes(q) || second.includes(q) || sidLow.includes(q)) score = 85;
        else if (tokens.every(t => normName.includes(t) || normSecond.includes(t) || sidLow.includes(t))) score = 78;
        else if (tokens.every(t => combined.includes(t))) {
            score = 55;
            matchedViaDesc = true;
        }

        if (score > 0) {
            scored.push({ svc: s, score, matchedViaDesc });
        }
    }

    scored.sort((a, b) => (b.score - a.score) || String(a.svc.service_name || "").localeCompare(String(b.svc.service_name || "")));
    return scored.slice(0, 18);
}

function getWalkinFastingAlertList(items, catalog) {
    const alerts = [];
    for (const it of (Array.isArray(items) ? items : [])) {
        const live = (Array.isArray(catalog) ? catalog : []).find(s => String(s.service_id) === String(it.service_id)) || it;
        const f = String(live?.fasting || it?.fasting || "").trim();
        if (f && !/^not required$/i.test(f)) {
            alerts.push({ name: it.service_name || live.service_name || "Test", text: f });
        }
    }
    return alerts;
}

function setWalkinModePill(sourceVal) {
    const sel = document.getElementById("wkSource");
    if (sel && sel.value !== sourceVal) sel.value = sourceVal;
    syncWalkinModePillsUI();
    onWalkinSourceOrModeChanged();
}

function syncWalkinModePillsUI() {
    const cur = document.getElementById("wkSource")?.value || "walkin";
    document.querySelectorAll("#wkModePills .wk-mode-pill").forEach(btn => {
        btn.classList.toggle("active", btn.getAttribute("data-src") === cur);
    });
    const campNote = document.getElementById("wkPromoCampNote");
    const promoRow = document.getElementById("wkPromoInputRow");
    if (campNote && promoRow) {
        campNote.style.display = (cur === "camp") ? "block" : "none";
        promoRow.style.opacity = (cur === "camp") ? "0.5" : "1";
    }
    const hcMode = document.getElementById("wkHardCopyMode");
    const hcCb = document.getElementById("wkHardCopyCb");
    if (hcMode && hcCb) hcMode.style.display = hcCb.checked ? "inline-block" : "none";
}

function clearWalkinBookingsFilters() {
    const s = document.getElementById("walkinSearchInput");
    const st = document.getElementById("walkinStatusFilter");
    const dt = document.getElementById("walkinDateFilter");
    const hc = document.getElementById("walkinHcFilter");
    if (s) s.value = "";
    if (st) st.value = "ALL";
    if (dt) dt.value = "";
    if (hc) hc.value = "ALL";
    if (typeof resetMobExtraState === "function") resetMobExtraState("walkin");
    renderWalkinBookingsTable();
}

function renderWalkinBookingsTable() {
    const tbody = document.getElementById("walkinBookingsTableBody");
    const badge = document.getElementById("walkinCountBadge");
    const deskBookings = allBookings.filter(b => isDeskWalkinBookingRecord(b));

    const activeCnt = deskBookings.filter(b => {
        const st = String(b.status || "pending").toLowerCase();
        return !st.includes("complete") && !st.includes("cancel");
    }).length;
    if (badge) {
        badge.innerText = activeCnt;
        badge.style.display = activeCnt > 0 ? "inline-block" : "none";
    }

    const wkBar = document.getElementById("walkinScopeBar");
    const wkTxt = document.getElementById("walkinScopeText");
    if (wkBar && wkTxt) {
        if (adminAllHistoryLoaded) {
            wkBar.classList.add("full");
            wkTxt.innerHTML = `<i class="fas fa-check-circle"></i> Full History Loaded: <strong>${deskBookings.length}</strong> Desk / Walk-in bookings`;
        } else {
            wkBar.classList.remove("full");
            wkTxt.innerHTML = `<i class="fas fa-bolt"></i> Fast Mode: Last ${ADMIN_BOOKING_LIVE_DAYS} Days &bull; <strong>${deskBookings.length}</strong> Desk / Walk-in bookings loaded`;
        }
    }

    if (!tbody) return;

    const search = (document.getElementById("walkinSearchInput")?.value || "").toLowerCase().trim();
    const statusFilter = (document.getElementById("walkinStatusFilter")?.value || "ALL").toLowerCase();
    const dateFilter = document.getElementById("walkinDateFilter")?.value || "";
    const hcFilter = (document.getElementById("walkinHcFilter")?.value || "ALL").toLowerCase();

    let pendingCnt = 0, collectedCnt = 0, completedCnt = 0;
    deskBookings.forEach(b => {
        const st = String(b.status || "pending").toLowerCase();
        if (st.includes("complete")) completedCnt++;
        else if (st.includes("sample")) collectedCnt++;
        else if (!st.includes("cancel")) pendingCnt++;
    });

    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
    setTxt("wkKpiTotal", deskBookings.length);
    setTxt("wkKpiPending", pendingCnt);
    setTxt("wkKpiCollected", collectedCnt);
    setTxt("wkKpiCompleted", completedCnt);

    if (typeof updateAllAdminPendingBadges === "function") updateAllAdminPendingBadges();
    if (typeof syncMobFilterCountsUI === "function") syncMobFilterCountsUI("walkin", deskBookings);

    const filtered = deskBookings.filter(b => {
        if (hcFilter === "requested" && !isHardCopyRequestedPending(b)) return false;
        if (hcFilter === "delivered" && !isHardCopyDelivered(b)) return false;
        const st = String(b.status || "pending").toLowerCase();
        if (statusFilter !== "all" && !st.includes(statusFilter)) return false;
        if (dateFilter && b.isoDate !== dateFilter && String(b.collection_date || "") !== dateFilter) return false;
        if (typeof matchesMobExtraFilter === "function" && !matchesMobExtraFilter("walkin", b)) return false;
        if (search) {
            const hay = `${b.order_id || b.docId} ${b.patient_name || ""} ${b.mobile || ""} ${b.area || ""} ${b.booked_by_staff || ""} ${b.referral_code || ""} ${(b.cart_items || []).map(i => i.service_name || "").join(" ")}`.toLowerCase();
            if (!hay.includes(search)) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-row-cell" style="text-align:center; padding:26px; color:#64748b; font-weight:600;">No Desk / Walk-in bookings match the current filter.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(b => buildBookingRowHtml(b, false)).join("");
}

function openHardCopyDeliveryModal(docId) {
    const b = allBookings.find(x => x.docId === docId);
    if (!b) return;
    if (!["super_admin", "booking_staff", "phlebo_staff", "report_staff"].includes(currentStaff.role)) {
        return showMsg("You are not authorized to confirm Hard Copy delivery.", "Access Denied");
    }
    document.getElementById("hcModalDocId").value = docId;
    document.getElementById("hcModalOrderMeta").innerHTML =
        `Order <strong>#${escapeHtml(b.order_id || docId)}</strong> &bull; <strong>${escapeHtml(b.patient_name || "Patient")}</strong> (${escapeHtml(b.mobile || "No Mobile")})` +
        (b.hard_copy_mode ? `<br><span style="color:#0369a1;">Preference: <strong>${b.hard_copy_mode === "center" ? "Centre Pickup" : "Home Delivery"}</strong></span>` : "") +
        (b.email ? `<br><span style="color:#059669;"><i class="fas fa-envelope"></i> Auto Email will be sent to: ${escapeHtml(b.email)}</span>` : `<br><span style="color:#94a3b8;">No email saved on this booking (Dashboard status will still update).</span>`);

    document.getElementById("hcDeliveredByInput").value = currentStaff.name || currentStaff.email || "";
    document.getElementById("hcReceiverInput").value = b.patient_name || "";
    document.getElementById("hcNoteInput").value = b.hard_copy_mode === "center" ? "Collected at Centre Desk" : "Delivered to Patient / Family";
    document.getElementById("hardCopyDeliveryModal").classList.add("active");
}

async function submitHardCopyDelivery() {
    const docId = document.getElementById("hcModalDocId").value;
    const deliveredBy = document.getElementById("hcDeliveredByInput").value.trim();
    const receiver = document.getElementById("hcReceiverInput").value.trim();
    const note = document.getElementById("hcNoteInput").value.trim();
    const order = allBookings.find(x => x.docId === docId);
    if (!order) return;
    if (!deliveredBy) return showMsg("Please enter the name of the staff member who delivered the hard copy.", "Staff Name Required");

    const btn = document.getElementById("btnConfirmHardCopy");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';

    try {
        await db.collection("bookings").doc(docId).update({
            hard_copy_requested: true,
            hard_copy_mode: order.hard_copy_mode || "home",
            hard_copy_status: "Delivered",
            hard_copy_delivered_by: deliveredBy,
            hard_copy_delivered_by_email: currentStaff.email || "",
            hard_copy_delivered_by_name: currentStaff.name || currentStaff.email || "",
            hard_copy_delivered_by_role: currentStaff.role || "",
            hard_copy_receiver: receiver || order.patient_name || "Patient",
            hard_copy_note: note,
            hard_copy_delivered_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        const orderNum = order.order_id || docId;
        const patientEmail = String(order.email || "").trim();
        const deliveredTimeStr = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

        if (patientEmail && patientEmail.includes("@") && typeof sendAutoEmail === "function") {
            await sendAutoEmail({
                type: "report",
                to: patientEmail,
                subject: `Printed Hard Copy Report Delivered - Order #${orderNum} | Bhavya Diagnostics`,
                html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                    <div style="background:#059669;color:#ffffff;padding:16px 20px;">
                        <h2 style="margin:0;font-size:18px;">Printed Hard Copy Report Delivered</h2>
                        <div style="font-size:12px;opacity:0.9;margin-top:3px;">Bhavya Diagnostics &bull; Bahadurgarh</div>
                    </div>
                    <div style="padding:18px 20px;color:#1e293b;font-size:13.5px;line-height:1.6;">
                        <p style="margin:0 0 10px;">Dear <strong>${escapeHtml(order.patient_name || "Patient")}</strong>,</p>
                        <p style="margin:0 0 12px;">Your printed hard copy diagnostic report for <strong>Order #${escapeHtml(orderNum)}</strong> has been delivered.</p>
                        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin-bottom:14px;">
                            <div><strong>Handed Over To:</strong> ${escapeHtml(receiver || order.patient_name || "Patient")}</div>
                            <div><strong>Delivered By:</strong> ${escapeHtml(deliveredBy)}</div>
                            <div><strong>Date &amp; Time:</strong> ${escapeHtml(deliveredTimeStr)}</div>
                            ${note ? `<div><strong>Remarks:</strong> ${escapeHtml(note)}</div>` : ""}
                        </div>
                        <p style="margin:0;font-size:12px;color:#475569;">Your digital PDF copy also remains available anytime in your Patient Dashboard at <strong>bhavyadiagnostics.com</strong>. For any help, call/WhatsApp <strong>89501 12467</strong>.</p>
                    </div>
                </div>`
            });
        }

        if ((order.uid || String(order.mobile || "").replace(/\D/g, "").length >= 10) && typeof queuePushNotification === "function") {
            queuePushNotification({
                uid: order.uid || "",
                mobile: order.mobile || "",
                title: `Printed Report Delivered (#${orderNum})`,
                body: `Your hard copy report for Order #${orderNum} has been delivered by ${deliveredBy}.`,
                url: "/patient_dashboard/patient_dashboard.html",
                type: "report"
            });
        }

        closeAllModals();
        showAdminToast(`Hard copy marked Delivered for #${orderNum}${patientEmail ? " & Email sent!" : "!"}`, "success");
    } catch (err) {
        showMsg("Could not confirm hard copy delivery: " + err.message, "Error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-check-circle"></i> Confirm Hard Copy Delivered';
    }
}



// =======================================================
// RATE CALCULATOR TEST / PACKAGE INFO ('i') MODAL ENGINE
// =======================================================
function rcStripHtmlToLines(raw) {
    let s = String(raw || "");
    if (!s.trim()) return [];
    s = s.replace(/<script[\s\S]*?<\/script>/gi, " ")
         .replace(/<style[\s\S]*?<\/style>/gi, " ")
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

function rcBuildServiceDetailsPayload(s) {
    const isPkg = (typeof window !== "undefined" && window.bhvRateCalcMatcher && typeof window.bhvRateCalcMatcher.isPackageCatalogItem === "function")
        ? window.bhvRateCalcMatcher.isPackageCatalogItem(s)
        : /package|profile/i.test(String(s?.service_type || ""));
    const mrp = Math.round(Number(s?.service_price || s?.basic_price || 0) || 0);
    const basic = Math.round(Number(s?.basic_price || s?.service_price || 0) || 0);
    const vip = Math.round(Number(s?.vip_price || basic) || 0);
    const campRaw = Math.round(Number(s?.camp_price || 0) || 0);
    const camp = campRaw > 0 ? campRaw : basic;
    const fasting = String(s?.fasting || "Not specified").trim();
    const fastingReq = !!(fasting && !/^(not required|not specified|no|none)$/i.test(fasting));
    const reportTime = String(s?.reporting_time || s?.report_time || "As per lab schedule").trim();
    const sampleType = String(s?.sample_type || s?.specimen || s?.sample || "").trim();
    const testCount = String(s?.number_of_test || s?.test_count || "").trim();
    const labs = String(s?.labs || s?.lab_name || "Bhavya Diagnostics Partner Lab").trim();
    const category = String(s?.service_category || (isPkg ? "Health Package" : "Pathology Test")).trim();
    const secondName = String(s?.second_name || "").trim();
    const prepNote = String(s?.preparation || s?.pre_test_note || "").trim();
    const includedItems = (() => {
        const cands = [s?.included_tests, s?.test_list, s?.parameters, s?.description];
        for (let i = 0; i < cands.length; i++) {
            const arr = rcStripHtmlToLines(cands[i]);
            if (arr.length > 0) return arr;
        }
        return [];
    })();
    return {
        sid: String(s?.service_id || ""),
        name: String(s?.service_name || "Service"),
        secondName, isPkg, category, mrp, basic, vip, camp, campFallback: campRaw <= 0,
        fasting, fastingReq, reportTime, sampleType, testCount, labs, prepNote, includedItems
    };
}

let rcLastInfoCopyText = "";

window.openRateCalcInfoModal = function (serviceId) {
    const sid = String(serviceId || "").trim();
    if (!sid) return;
    const svc = (Array.isArray(allCatalogServices) ? allCatalogServices : []).find(x => String(x.service_id) === sid);
    const modal = document.getElementById("rcInfoModal");
    const body = document.getElementById("rcInfoModalBody");
    if (!svc || !modal || !body) return;

    const d = rcBuildServiceDetailsPayload(svc);
    const lines = [
        d.name + (d.testCount ? " (" + d.testCount + ")" : ""),
        "Category: " + d.category,
        "Fasting: " + d.fasting,
        "Reporting Time: " + d.reportTime,
        d.sampleType ? "Sample: " + d.sampleType : "",
        "Rates — MRP: ₹" + d.mrp + " | Basic: ₹" + d.basic + " | VIP: ₹" + d.vip + " | Camp: ₹" + d.camp + (d.campFallback ? " (Basic)" : ""),
        d.includedItems.length ? "Included Tests / Details:\n• " + d.includedItems.join("\n• ") : ""
    ].filter(Boolean);
    rcLastInfoCopyText = lines.join("\n");

    const incHtml = d.includedItems.length > 0
        ? '<ul class="rc-info-inc-list">' + d.includedItems.map(it => '<li>' + escapeHtml(it) + '</li>').join('') + '</ul>'
        : '<div style="font-size:12px;color:#475569;">No extra parameter list available in Google Sheet for this item.</div>';

    body.innerHTML =
        '<div class="rc-info-head">' +
            '<div style="min-width:0;flex:1;">' +
                '<div style="margin-bottom:4px;">' +
                    '<span class="rc-type-pill ' + (d.isPkg ? 'pkg' : 'tst') + '">' + (d.isPkg ? 'PACKAGE / PROFILE' : 'SINGLE TEST') + '</span> ' +
                    '<span style="font-size:10.5px;font-weight:800;color:#475569;">' + escapeHtml(d.sid) + '</span>' +
                '</div>' +
                '<h3 class="rc-info-title">' + escapeHtml(d.name) + '</h3>' +
                (d.secondName ? '<div class="rc-info-sub">Also known as: ' + escapeHtml(d.secondName) + '</div>' : '') +
            '</div>' +
        '</div>' +
        '<div class="rc-info-rates">' +
            '<div class="rc-info-rate-cell"><small>MRP</small><strong>₹' + d.mrp.toLocaleString("en-IN") + '</strong></div>' +
            '<div class="rc-info-rate-cell"><small>Basic</small><strong>₹' + d.basic.toLocaleString("en-IN") + '</strong></div>' +
            '<div class="rc-info-rate-cell vip"><small>VIP</small><strong>₹' + d.vip.toLocaleString("en-IN") + '</strong></div>' +
            '<div class="rc-info-rate-cell camp"><small>Camp' + (d.campFallback ? ' (B)' : '') + '</small><strong>₹' + d.camp.toLocaleString("en-IN") + '</strong></div>' +
        '</div>' +
        '<div class="rc-info-meta-grid">' +
            '<div class="rc-info-meta-card ' + (d.fastingReq ? 'fasting-warn' : '') + '">' +
                '<div class="rc-info-meta-lbl"><i class="fas fa-utensils"></i> Fasting Requirement</div>' +
                '<strong>' + escapeHtml(d.fasting) + '</strong>' +
            '</div>' +
            '<div class="rc-info-meta-card">' +
                '<div class="rc-info-meta-lbl"><i class="far fa-clock"></i> Reporting Time</div>' +
                '<strong>' + escapeHtml(d.reportTime) + '</strong>' +
            '</div>' +
            (d.testCount ? '<div class="rc-info-meta-card"><div class="rc-info-meta-lbl"><i class="fas fa-vials"></i> Total Tests / Params</div><strong>' + escapeHtml(d.testCount) + '</strong></div>' : '') +
            (d.sampleType ? '<div class="rc-info-meta-card"><div class="rc-info-meta-lbl"><i class="fas fa-tint"></i> Sample Type</div><strong>' + escapeHtml(d.sampleType) + '</strong></div>' : '') +
            '<div class="rc-info-meta-card"><div class="rc-info-meta-lbl"><i class="fas fa-clinic-medical"></i> Partner Lab(s)</div><strong>' + escapeHtml(d.labs) + '</strong></div>' +
            '<div class="rc-info-meta-card"><div class="rc-info-meta-lbl"><i class="fas fa-folder-open"></i> Category</div><strong>' + escapeHtml(d.category) + '</strong></div>' +
        '</div>' +
        (d.prepNote ? '<div class="rc-info-meta-card" style="margin-bottom:12px;background:#fefce8;border-color:#fde047;"><div class="rc-info-meta-lbl" style="color:#854d0e;">Preparation Note</div><div>' + escapeHtml(d.prepNote) + '</div></div>' : '') +
        '<div class="rc-info-inc-box">' +
            '<div class="rc-info-inc-head"><i class="fas fa-list-ul"></i> ' + (d.isPkg ? 'Included Tests &amp; Profile Details' : 'Test Details &amp; Parameters') + (d.includedItems.length ? ' (' + d.includedItems.length + ')' : '') + '</div>' +
            incHtml +
        '</div>' +
        '<div class="rc-info-actions">' +
            '<button type="button" class="btn-act btn-blue" style="flex:1;" onclick="copyRateCalcInfoDetails()"><i class="fas fa-copy"></i> Copy Details</button>' +
            '<button type="button" class="btn-act btn-gray" style="flex:1;" onclick="closeRateCalcInfoModal()">Close</button>' +
        '</div>';

    modal.classList.add("active");
};

window.closeRateCalcInfoModal = function () {
    const modal = document.getElementById("rcInfoModal");
    if (modal) modal.classList.remove("active");
};

window.copyRateCalcInfoDetails = async function () {
    if (!rcLastInfoCopyText) return;
    try {
        await navigator.clipboard.writeText(rcLastInfoCopyText);
        if (typeof showAdminToast === "function") showAdminToast("Test details copied!", "success");
    } catch {
        const ta = document.createElement("textarea");
        ta.value = rcLastInfoCopyText;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        if (typeof showAdminToast === "function") showAdminToast("Test details copied!", "success");
    }
};

document.addEventListener("click", function (e) {
    const infoBtn = e.target && e.target.closest ? e.target.closest("[data-rc-info]") : null;
    if (infoBtn) {
        e.preventDefault();
        e.stopPropagation();
        window.openRateCalcInfoModal(infoBtn.getAttribute("data-rc-info"));
        return;
    }
    const infoModal = document.getElementById("rcInfoModal");
    if (infoModal && e.target === infoModal) {
        window.closeRateCalcInfoModal();
    }
}, true);

document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
        const infoModal = document.getElementById("rcInfoModal");
        if (infoModal && infoModal.classList.contains("active")) window.closeRateCalcInfoModal();
    }
});



// =======================================================
// ADMIN & STAFF POST-BOOKING PATIENT DETAILS EDIT ENGINE
// =======================================================
function epCalcAgeFromDob(dobStr, nowDate) {
    const raw = String(dobStr || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
    const parts = raw.split("-").map(n => parseInt(n, 10));
    const dob = new Date(parts[0], parts[1] - 1, parts[2]);
    const now = nowDate instanceof Date ? nowDate : new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (isNaN(dob.getTime()) || dob > today) return null;

    let years = today.getFullYear() - dob.getFullYear();
    let months = today.getMonth() - dob.getMonth();
    let days = today.getDate() - dob.getDate();

    if (days < 0) {
        const prevMonthDays = new Date(today.getFullYear(), today.getMonth(), 0).getDate();
        days += prevMonthDays;
        months -= 1;
    }
    if (months < 0) {
        months += 12;
        years -= 1;
    }
    if (years < 0 || years > 125) return null;

    let ageDisplay = "";
    if (years > 0) {
        ageDisplay = months > 0 ? `${years} Yrs ${months} Mos` : `${years} Yrs`;
    } else if (months > 0) {
        ageDisplay = days > 0 ? `${months} Mos ${days} Days` : `${months} Mos`;
    } else {
        ageDisplay = `${days} Days`;
    }
    return { ageNum: years, ageDisplay, years, months, days };
}

function epFormatDirectAge(yearsRaw, monthsRaw, daysRaw) {
    const hasAny = [yearsRaw, monthsRaw, daysRaw].some(v => String(v ?? "").trim() !== "");
    if (!hasAny) return null;
    const years = Math.max(0, parseInt(yearsRaw || "0", 10) || 0);
    const months = Math.max(0, parseInt(monthsRaw || "0", 10) || 0);
    const days = Math.max(0, parseInt(daysRaw || "0", 10) || 0);
    if (years > 125 || months > 11 || days > 31) return null;
    if (years === 0 && months === 0 && days === 0) return null;

    let ageDisplay = "";
    if (years > 0) {
        ageDisplay = months > 0 ? `${years} Yrs ${months} Mos` : `${years} Yrs`;
    } else if (months > 0) {
        ageDisplay = days > 0 ? `${months} Mos ${days} Days` : `${months} Mos`;
    } else {
        ageDisplay = `${days} Days`;
    }
    return { ageNum: years, ageDisplay, years, months, days };
}

function epParseDisplayToParts(ageDisp, fallbackAge) {
    const s = String(ageDisp || "").trim();
    const yM = s.match(/(\d+)\s*Yr/i);
    const mM = s.match(/(\d+)\s*Mo/i);
    const dM = s.match(/(\d+)\s*Day/i);
    if (yM || mM || dM) {
        return {
            years: yM ? yM[1] : "",
            months: mM ? mM[1] : "",
            days: dM ? dM[1] : ""
        };
    }
    const n = Number(fallbackAge);
    return {
        years: (Number.isFinite(n) && n > 0) ? String(Math.floor(n)) : "",
        months: "",
        days: ""
    };
}

function canCurrentStaffEditBookingPatient(b) {
    if (!b || b.payment_lock) return false;
    const role = String(currentStaff?.role || "").trim();
    const st = String(b.status || "").toLowerCase();
    if (st.includes("cancel")) return false;
    if (role === "super_admin" || role === "booking_staff" || role === "report_staff") return true;
    if (role === "phlebo_staff") return !st.includes("complete");
    return false;
}

function buildPatientEditedAuditBadgeHtml(b) {
    const by = String(b?.patient_details_edited_by || "").trim();
    if (!by) return "";
    const at = b.patient_details_edited_at ? formatDateDisplay(b.patient_details_edited_at) : "";
    return `<div style="margin-top:3px;"><span style="display:inline-block;font-size:10px;font-weight:700;background:#eef2ff;color:#3730a3;border:1px solid #c7d2fe;padding:1px 6px;border-radius:5px;"><i class="fas fa-user-edit"></i> Edited by ${escapeHtml(by)}${at ? ` &bull; ${escapeHtml(at)}` : ""}</span></div>`;
}

function epUpdateAgePreviewUI(text) {
    const badge = document.getElementById("epAgePreviewBadge");
    if (!badge) return;
    if (text) {
        badge.innerText = text;
        badge.style.display = "inline-block";
    } else {
        badge.innerText = "";
        badge.style.display = "none";
    }
}

window.onEditPatientDobChanged = function () {
    const dob = document.getElementById("epDobInput")?.value || "";
    if (dob) {
        ["epAgeYears", "epAgeMonths", "epAgeDays"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = "";
        });
        const calc = epCalcAgeFromDob(dob);
        epUpdateAgePreviewUI(calc ? calc.ageDisplay : "Invalid DOB");
    } else {
        epUpdateAgePreviewUI("");
    }
};

window.onEditPatientDirectAgeChanged = function () {
    const y = document.getElementById("epAgeYears")?.value || "";
    const m = document.getElementById("epAgeMonths")?.value || "";
    const d = document.getElementById("epAgeDays")?.value || "";
    if (y !== "" || m !== "" || d !== "") {
        const dobEl = document.getElementById("epDobInput");
        if (dobEl) dobEl.value = "";
        const calc = epFormatDirectAge(y, m, d);
        epUpdateAgePreviewUI(calc ? calc.ageDisplay : "Invalid Age");
    } else {
        epUpdateAgePreviewUI("");
    }
};

// --- Booking Status Edit Helpers (Confirmed <-> Sample Collected) ---
const EP_STATUS_EDIT_ROLES = ["super_admin", "booking_staff"];

function epNormalizeBookingStatus(rawStatus) {
    const s = String(rawStatus || "Pending").trim().toLowerCase();
    if (s.includes("cancel")) return "Cancelled";
    if (s.includes("complete")) return "Completed";
    if (s.includes("sample")) return "Sample Collected";
    if (s.includes("confirm")) return "Confirmed";
    return "Pending";
}

function epCanEditBookingStatus(order, role) {
    if (!order || order.payment_lock) return false;
    const norm = epNormalizeBookingStatus(order.status);
    if (norm === "Completed" || norm === "Cancelled") return false;
    return EP_STATUS_EDIT_ROLES.includes(String(role || "").trim());
}

function epBuildStatusPayload(order, nextStatusRaw, rawCollector, staffInfo, serverTsVal, deleteSentinel, sanitizeCollectorFn) {
    const curNorm = epNormalizeBookingStatus(order && order.status);
    if (curNorm === "Completed" || curNorm === "Cancelled") {
        return { changed: false, updates: {} };
    }
    const allowedNext = curNorm === "Pending"
        ? ["Pending", "Confirmed", "Sample Collected"]
        : ["Confirmed", "Sample Collected"];
    const nextNorm = epNormalizeBookingStatus(nextStatusRaw);
    if (!nextStatusRaw || !allowedNext.includes(nextNorm)) {
        return { changed: false, updates: {} };
    }

    const cleanColRaw = String(rawCollector || "").trim();
    const safeCollector = cleanColRaw
        ? (typeof sanitizeCollectorFn === "function" ? sanitizeCollectorFn(cleanColRaw) : cleanColRaw)
        : "";
    const curCollector = String((order && order.sample_collected_by) || "").trim();
    const staffEmail = String((staffInfo && staffInfo.email) || "").trim();
    const staffName = String((staffInfo && staffInfo.name) || staffEmail).trim();

    const updates = {};
    if (nextNorm === "Confirmed" && curNorm !== "Confirmed") {
        updates.status = "Confirmed";
        updates.sample_collected_by = "";
        updates.sample_collected_at = deleteSentinel;
        updates.sample_marked_by = "";
        updates.sample_marked_by_name = "";
        updates.sample_note = "";
        if (!order || !order.confirmed_at) {
            updates.confirmed_at = serverTsVal;
            updates.confirmed_by = staffEmail;
        }
        return { changed: true, updates };
    }
    if (nextNorm === "Sample Collected") {
        if (curNorm !== "Sample Collected") {
            updates.status = "Sample Collected";
            updates.sample_collected_by = safeCollector;
            updates.sample_marked_by = staffEmail;
            updates.sample_marked_by_name = staffName;
            updates.sample_collected_at = serverTsVal;
            return { changed: true, updates };
        }
        if (safeCollector !== curCollector) {
            updates.sample_collected_by = safeCollector;
            return { changed: true, updates };
        }
    }
    return { changed: false, updates: {} };
}

window.onEditPatientStatusChanged = function () {
    const sel = document.getElementById("epStatusSelect");
    const colWrap = document.getElementById("epCollectorWrap");
    if (!sel || !colWrap) return;
    colWrap.style.display = sel.value === "Sample Collected" ? "block" : "none";
};

window.openEditBookingPatientModal = function (docId) {
    const b = allBookings.find(x => x.docId === docId);
    if (!b) return;
    if (!canCurrentStaffEditBookingPatient(b)) {
        return showMsg("You do not have permission to edit patient details on this booking.", "Access Denied");
    }

    document.getElementById("epDocId").value = docId;
    document.getElementById("epOrderMeta").innerHTML =
        `Order <strong>#${escapeHtml(b.order_id || docId)}</strong> &bull; Status: <strong>${escapeHtml(b.status || "Pending")}</strong><br>` +
        `Mobile: <strong>${escapeHtml(b.mobile || "Not Provided")}</strong> <span style="color:#64748b;">(Locked for account &amp; WhatsApp safety)</span>`;

    document.getElementById("epNameInput").value = String(b.patient_name || "").trim();
    const gVal = String(b.patient_gender || "").trim();
    const gSel = document.getElementById("epGenderSelect");
    if (gSel) gSel.value = ["Male", "Female", "Other"].includes(gVal) ? gVal : "";

    const dobVal = /^\d{4}-\d{2}-\d{2}$/.test(String(b.patient_dob || "").trim()) ? String(b.patient_dob).trim() : "";
    const dobEl = document.getElementById("epDobInput");
    if (dobEl) dobEl.value = dobVal;

    if (dobVal) {
        ["epAgeYears", "epAgeMonths", "epAgeDays"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = "";
        });
        const calc = epCalcAgeFromDob(dobVal);
        epUpdateAgePreviewUI(calc ? calc.ageDisplay : (b.patient_age_display || ""));
    } else {
        const parts = epParseDisplayToParts(b.patient_age_display, b.patient_age);
        document.getElementById("epAgeYears").value = parts.years;
        document.getElementById("epAgeMonths").value = parts.months;
        document.getElementById("epAgeDays").value = parts.days;
        const calc = epFormatDirectAge(parts.years, parts.months, parts.days);
        epUpdateAgePreviewUI(calc ? calc.ageDisplay : (b.patient_age_display || ""));
    }

    // Populate Booking & Sample Status selector inside Edit Patient modal
    const stSec = document.getElementById("epBookingStatusSection");
    const stLock = document.getElementById("epStatusLockedNote");
    const stSel = document.getElementById("epStatusSelect");
    const colInp = document.getElementById("epCollectorInput");
    const curNorm = epNormalizeBookingStatus(b.status);
    if (stSec && stSel) {
        if (epCanEditBookingStatus(b, currentStaff && currentStaff.role)) {
            const opts = curNorm === "Pending"
                ? ["Pending", "Confirmed", "Sample Collected"]
                : ["Confirmed", "Sample Collected"];
            stSel.innerHTML = opts.map(v => `<option value="${v}"${v === curNorm ? " selected" : ""}>${v}</option>`).join("");
            stSel.value = curNorm;
            if (colInp) colInp.value = String(b.sample_collected_by || "").trim();
            stSec.style.display = "block";
            if (stLock) stLock.style.display = "none";
            if (typeof window.onEditPatientStatusChanged === "function") window.onEditPatientStatusChanged();
        } else {
            stSel.innerHTML = "";
            if (colInp) colInp.value = "";
            stSec.style.display = "none";
            if (stLock) {
                stLock.style.display = "block";
                stLock.innerHTML = `<i class="fas fa-lock"></i> Status locked (${escapeHtml(curNorm)}).`;
            }
        }
    }

    if (typeof populateAdminFullBookingProfileFields === "function") populateAdminFullBookingProfileFields(b);
    if (typeof epInitItemsEditor === "function") epInitItemsEditor(b);
    document.getElementById("epNoteInput").value = "";
    document.getElementById("editBookingPatientModal").classList.add("active");
};

window.submitEditBookingPatient = async function () {
    const docId = document.getElementById("epDocId")?.value || "";
    const order = allBookings.find(x => x.docId === docId);
    if (!order || !canCurrentStaffEditBookingPatient(order)) {
        return showMsg("Booking cannot be edited.", "Not Allowed");
    }

    const name = String(document.getElementById("epNameInput")?.value || "").trim().replace(/\s+/g, " ");
    const gender = String(document.getElementById("epGenderSelect")?.value || "").trim();
    const dobVal = String(document.getElementById("epDobInput")?.value || "").trim();
    const yVal = document.getElementById("epAgeYears")?.value || "";
    const mVal = document.getElementById("epAgeMonths")?.value || "";
    const dVal = document.getElementById("epAgeDays")?.value || "";
    const note = String(document.getElementById("epNoteInput")?.value || "").trim().slice(0, 160);

    if (name.length < 2) return showMsg("Please enter a valid patient name (at least 2 characters).", "Invalid Name");
    if (!["Male", "Female", "Other"].includes(gender)) return showMsg("Please select patient gender.", "Gender Required");

    let ageInfo = null;
    let finalDob = "";
    if (dobVal) {
        ageInfo = epCalcAgeFromDob(dobVal);
        if (!ageInfo) return showMsg("Please enter a valid Date of Birth (cannot be in the future).", "Invalid DOB");
        finalDob = dobVal;
    } else {
        ageInfo = epFormatDirectAge(yVal, mVal, dVal);
        if (!ageInfo) return showMsg("Please enter either Date of Birth or Direct Age (Years / Months / Days).", "Age Required");
    }

    const btn = document.getElementById("btnSaveEditPatient");
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
    }

    try {
        const roleLabel = typeof getAdminRoleDisplayLabel === "function"
            ? getAdminRoleDisplayLabel(currentStaff.role)
            : (currentStaff.role || "Staff");
        const editorTag = `${currentStaff.name || currentStaff.email || "Staff"} [${roleLabel}]`;

        const payload = {
            patient_name: name,
            patient_dob: finalDob,
            patient_age: ageInfo.ageNum,
            patient_age_display: ageInfo.ageDisplay,
            patient_gender: gender,
            patient_details_edited_by: editorTag,
            patient_details_edited_by_role: currentStaff.role || "",
            patient_details_edit_note: note,
            patient_details_edited_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };

        if (Array.isArray(order.selected_members) && order.selected_members.length === 1 && order.selected_members[0] && typeof order.selected_members[0] === "object") {
            payload.selected_members = [{
                ...order.selected_members[0],
                name: name,
                dob: finalDob,
                age: ageInfo.ageNum,
                age_display: ageInfo.ageDisplay,
                gender: gender
            }];
        }

        if (epCanEditBookingStatus(order, currentStaff && currentStaff.role)) {
            const stSel = document.getElementById("epStatusSelect");
            const colInp = document.getElementById("epCollectorInput");
            const stRes = epBuildStatusPayload(
                order,
                stSel ? stSel.value : "",
                colInp ? colInp.value : "",
                currentStaff,
                firebase.firestore.FieldValue.serverTimestamp(),
                firebase.firestore.FieldValue.delete(),
                typeof getSafeCollectorDisplayName === "function" ? getSafeCollectorDisplayName : null
            );
            if (stRes.changed) Object.assign(payload, stRes.updates);
        }

        if (typeof applyAdminFullBookingProfilePayload === "function") {
            const profErr = applyAdminFullBookingProfilePayload(order, payload);
            if (profErr) { showMsg(profErr, "Invalid Booking Field"); return; }
        }
        if (typeof epApplyItemsEditPayload === "function") {
            const itemsErr = epApplyItemsEditPayload(order, payload);
            if (itemsErr) { showMsg(itemsErr, "Cannot Update Tests"); return; }
        }
        await db.collection("bookings").doc(docId).update(payload);
        try {
            if (typeof queuePushNotification === "function" && order && (order.uid || order.mobile)) {
                const _chg = [];
                if (payload.collection_date || payload.collection_time || payload.slot) _chg.push("date/time slot");
                if (payload.fulfillment) _chg.push("visit mode");
                if (payload.address || payload.area || payload.city || payload.pincode) _chg.push("address");
                if (payload.cart_items || payload.lab_id) _chg.push(payload.items_edited_by ? "tests/packages & bill" : "lab selection");
                if (_chg.length > 0) {
                    const _oid = order.order_id || "";
                    queuePushNotification({
                        uid: order.uid || "",
                        mobile: order.mobile || "",
                        title: _oid ? `Booking Updated (#${_oid})` : "Booking Updated",
                        body: `Your booking ${_chg.join(", ")} has been updated by Bhavya Diagnostics.`,
                        url: "/patient_dashboard/patient_dashboard.html#bookings",
                        type: "booking"
                    });
                }
            }
        } catch (_bePushErr) { console.warn("Booking edit push:", _bePushErr); }
        closeAllModals();
        showAdminToast(`Patient details updated for #${order.order_id || docId}`, "success");
    } catch (err) {
        showMsg("Could not update patient details: " + err.message, "Update Failed");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-save"></i> Save Patient Details';
        }
    }
};



// =======================================================
// FULL NOTIFICATION DESIGN: ADMIN ALERT SETTINGS + DEEP LINKS
// =======================================================
const BHV_DEFAULT_ADMIN_ALERTS = {
    enabled: true,
    selfMuteStaff: true,
    actors: { patient: true, staff: true, system: true, admin: false },
    activities: {
        new_booking_online: true, new_booking_walkin_camp: true,
        payment_received: true, sample_collected: true, report_uploaded: true,
        booking_rescheduled: true, booking_cancelled: true,
        vip_request: true, vip_edit_request: true, prescription: true,
        review_rating: true, support_query: true, retest_request: true,
        wallet_withdrawal: true, patient_details_edited: true, whatsapp_incoming: true,
        new_patient_signup: true
    },
    staffRolesEnabled: { booking_staff: true, report_staff: true, phlebo_staff: true, vip_staff: true }
};
let currentAdminAlertSettings = JSON.parse(JSON.stringify(BHV_DEFAULT_ADMIN_ALERTS));
let adminDeepLinkApplied = false;

function mergeBhvAlertSettings(raw) {
    const r = raw && typeof raw === "object" ? raw : {};
    return {
        enabled: r.enabled !== false,
        selfMuteStaff: r.selfMuteStaff !== false,
        actors: Object.assign({}, BHV_DEFAULT_ADMIN_ALERTS.actors, r.actors || {}),
        activities: Object.assign({}, BHV_DEFAULT_ADMIN_ALERTS.activities, r.activities || {}),
        staffRolesEnabled: Object.assign({}, BHV_DEFAULT_ADMIN_ALERTS.staffRolesEnabled, r.staffRolesEnabled || {})
    };
}

function renderAdminAlertSettingsUI() {
    const cfg = currentAdminAlertSettings;
    const mEl = document.getElementById("fnMasterEnabled");
    const sEl = document.getElementById("fnSelfMuteStaff");
    const bEl = document.getElementById("fnMasterBadge");
    if (mEl) mEl.checked = cfg.enabled !== false;
    if (sEl) sEl.checked = cfg.selfMuteStaff !== false;
    if (bEl) {
        bEl.textContent = cfg.enabled !== false ? "ACTIVE" : "PAUSED";
        bEl.className = "fn-pill " + (cfg.enabled !== false ? "on" : "off");
    }
    document.querySelectorAll("[data-fn-actor]").forEach(function (el) {
        el.checked = cfg.actors[el.getAttribute("data-fn-actor")] !== false;
    });
    document.querySelectorAll("[data-fn-act]").forEach(function (el) {
        el.checked = cfg.activities[el.getAttribute("data-fn-act")] !== false;
    });
    document.querySelectorAll("[data-fn-role]").forEach(function (el) {
        el.checked = cfg.staffRolesEnabled[el.getAttribute("data-fn-role")] !== false;
    });
}

function bindAdminAlertSettingsListener() {
    const unsub = db.collection("settings").doc("admin_alert_settings").onSnapshot(function (doc) {
        currentAdminAlertSettings = mergeBhvAlertSettings(doc.exists ? doc.data() : null);
        renderAdminAlertSettingsUI();
    }, function (err) {
        console.warn("Alert settings listener:", err && err.message);
        renderAdminAlertSettingsUI();
    });
    liveUnsubscribers.push(unsub);
}

window.saveAdminAlertSettings = async function () {
    const btn = document.getElementById("btnSaveFnAlerts");
    const msg = document.getElementById("fnAlertStatusMsg");
    const payload = {
        enabled: !!document.getElementById("fnMasterEnabled")?.checked,
        selfMuteStaff: !!document.getElementById("fnSelfMuteStaff")?.checked,
        actors: {},
        activities: {},
        staffRolesEnabled: {},
        updated_by: currentStaff.email || "super_admin",
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    };
    document.querySelectorAll("[data-fn-actor]").forEach(function (el) {
        payload.actors[el.getAttribute("data-fn-actor")] = !!el.checked;
    });
    document.querySelectorAll("[data-fn-act]").forEach(function (el) {
        payload.activities[el.getAttribute("data-fn-act")] = !!el.checked;
    });
    document.querySelectorAll("[data-fn-role]").forEach(function (el) {
        payload.staffRolesEnabled[el.getAttribute("data-fn-role")] = !!el.checked;
    });
    if (btn) btn.disabled = true;
    try {
        await db.collection("settings").doc("admin_alert_settings").set(payload, { merge: true });
        if (msg) msg.textContent = "Saved! Alert rules updated live.";
        showAdminToast("Push Alert Settings saved live!", "success");
    } catch (err) {
        if (msg) msg.textContent = "Save failed: " + (err && err.message ? err.message : "Permission error");
        showAdminToast("Could not save alert settings: " + (err && err.message || ""), "error");
    } finally {
        if (btn) btn.disabled = false;
    }
};

window.resetAdminAlertSettingsDefaults = function () {
    currentAdminAlertSettings = JSON.parse(JSON.stringify(BHV_DEFAULT_ADMIN_ALERTS));
    renderAdminAlertSettingsUI();
    const msg = document.getElementById("fnAlertStatusMsg");
    if (msg) msg.textContent = "Defaults restored (By Admin OFF). Click Save Alert Settings to apply.";
};

function applyAdminAlertDeepLink(allowedTabs) {
    if (adminDeepLinkApplied) return;
    const params = new URLSearchParams(window.location.search || "");
    const tab = String(params.get("tab") || "").trim();
    const sub = String(params.get("sub") || "").trim();
    if (!tab || !Array.isArray(allowedTabs) || !allowedTabs.includes(tab)) return;
    adminDeepLinkApplied = true;
    setTimeout(function () {
        if (typeof switchMainTab === "function") switchMainTab(tab);
        if (tab === "support" && sub && typeof switchSupportSubTab === "function") switchSupportSubTab(sub);
        if (tab === "patients" && sub && typeof switchPatientSubTab === "function") switchPatientSubTab(sub);
        if (tab === "withdrawals" && sub && typeof switchWithdrawSubTab === "function") switchWithdrawSubTab(sub);
    }, 150);
}


// =======================================================
// ADMIN PAGE DESIGN V2: LIVE BADGES, SHORT TEST NAMES,
// MOBILE COMPACT CARDS, 2-LINE FILTERS & SOURCE LOCK
// =======================================================
window.__bhvRowActionMap = {};
window.__bhvMobFilterState = {
    bookings: { datePreset: "ALL", customDate: "", mode: "ALL", plan: "ALL", pay: "ALL", hc: "ALL", quickUnpaid: false },
    walkin:   { datePreset: "ALL", customDate: "", mode: "ALL", plan: "ALL", pay: "ALL", hc: "ALL", quickUnpaid: false },
    camp:     { datePreset: "ALL", customDate: "", mode: "ALL", plan: "ALL", pay: "ALL", hc: "ALL", quickUnpaid: false }
};
let activeMobFilterScope = "bookings";
let mobFilterDraft = null;

function isBookingUnprocessedPending(b) {
    const st = String((b && b.status) || "pending").toLowerCase().trim();
    return !st.includes("complete") && !st.includes("cancel");
}

function bhvComputeAllPendingCounts(data) {
    const bks = Array.isArray(data.bookings) ? data.bookings : [];
    const retests = Array.isArray(data.retests) ? data.retests : [];
    const vipReqs = Array.isArray(data.vipReqs) ? data.vipReqs : [];
    const vipEdits = Array.isArray(data.vipEdits) ? data.vipEdits : [];
    const rxs = Array.isArray(data.rxs) ? data.rxs : [];
    const tickets = Array.isArray(data.tickets) ? data.tickets : [];
    const kycs = Array.isArray(data.kycs) ? data.kycs : [];
    const payouts = Array.isArray(data.payouts) ? data.payouts : [];

    let online = 0, walkin = 0, camp = 0;
    for (const b of bks) {
        if (!isBookingUnprocessedPending(b)) continue;
        if (isCampBookingRecord(b)) camp++;
        else if (isDeskWalkinBookingRecord(b)) walkin++;
        else online++;
    }
    const retestPending = retests.filter(r => {
        const st = String((r && r.status) || "pending").toLowerCase().trim();
        return !st || st === "pending";
    }).length;
    const vipAppPending = vipReqs.filter(v => String((v && v.status) || "").toLowerCase().trim() === "pending").length;
    const vipEditPending = vipEdits.filter(v => {
        const st = String((v && v.status) || "pending").toLowerCase().trim();
        return !st || st === "pending";
    }).length;
    const rxPending = rxs.filter(r => {
        const st = String((r && r.status) || "pending").toLowerCase().trim();
        return !st.includes("complete") && !st.includes("closed") && !st.includes("cancel") && !st.includes("reject") && !st.includes("booked");
    }).length;
    const ticketPending = tickets.filter(t => {
        const st = String((t && t.status) || "open").toLowerCase().trim();
        return !st.includes("resolv") && !st.includes("closed") && !st.includes("complete");
    }).length;
    const kycPending = kycs.filter(k => {
        const st = String((k && k.status) || "pending").toLowerCase().trim();
        return !st || st === "pending";
    }).length;
    const payoutPending = payouts.filter(p => {
        const st = String((p && p.status) || "pending").toLowerCase().trim();
        return !st || st === "pending";
    }).length;

    return {
        online, walkin, camp,
        retest: retestPending,
        vipApp: vipAppPending,
        vipEdit: vipEditPending,
        vipTotal: vipAppPending + vipEditPending,
        rx: rxPending,
        ticket: ticketPending,
        supportTotal: rxPending + ticketPending,
        kyc: kycPending,
        payout: payoutPending,
        withdrawTotal: kycPending + payoutPending
    };
}

function setAdminBadgeCount(elId, count) {
    const el = document.getElementById(elId);
    if (!el) return;
    const n = Number(count || 0);
    el.innerText = n > 99 ? "99+" : String(n);
    el.style.display = n > 0 ? "inline-block" : "none";
}

function syncMainTabDividers() {
    const tabs = Array.from(document.querySelectorAll("#adminMainTabs .main-tab-btn"));
    const isVis = (tabName) => {
        const btn = tabs.find(b => b.getAttribute("data-tab") === tabName);
        return !!(btn && btn.style.display !== "none");
    };
    const g1 = ["bookings", "walkin", "camp"].some(isVis);
    const g2 = ["supersearch", "patients", "retests", "support"].some(isVis);
    const g3 = ["push", "promos", "withdrawals", "pnl", "staff"].some(isVis);
    const d1 = document.getElementById("tabDivGroup1");
    const d2 = document.getElementById("tabDivGroup2");
    if (d1) d1.style.display = (g1 && (g2 || g3)) ? "" : "none";
    if (d2) d2.style.display = (g2 && g3) ? "" : "none";

    const canAdd = typeof canManageSampleCollection === "function" && canManageSampleCollection();
    document.querySelectorAll(".js-mob-add-btn").forEach(btn => {
        btn.style.display = canAdd ? "inline-flex" : "none";
    });
}

function updateAllAdminPendingBadges() {
    const c = bhvComputeAllPendingCounts({
        bookings: allBookings,
        retests: allRetestRequests,
        vipReqs: allVipRequests,
        vipEdits: allVipEditRequests,
        rxs: allPrescriptions,
        tickets: allSupportQueries,
        kycs: allKycProfiles,
        payouts: allPayouts
    });
    setAdminBadgeCount("onlineCountBadge", c.online);
    setAdminBadgeCount("walkinCountBadge", c.walkin);
    setAdminBadgeCount("campCountBadge", c.camp);
    setAdminBadgeCount("retestCountBadge", c.retest);
    setAdminBadgeCount("vipAppCountBadge", c.vipApp);
    setAdminBadgeCount("vipEditCountBadge", c.vipEdit);
    setAdminBadgeCount("vipEditMainBadge", c.vipTotal);
    setAdminBadgeCount("rxCountBadge", c.rx);
    setAdminBadgeCount("supportTicketCountBadge", c.ticket);
    setAdminBadgeCount("supportMainBadge", c.supportTotal);
    setAdminBadgeCount("kycCountBadge", c.kyc);
    setAdminBadgeCount("payoutCountBadge", c.payout);
    setAdminBadgeCount("withdrawMainBadge", c.withdrawTotal);
    syncMainTabDividers();
}

// Wrap existing sub-module renderers so badges NEVER get clobbered
[
    "renderRetestsTable",
    "renderVipTable",
    "renderVipEditRequestsTable",
    "renderWithdrawalsTable",
    "renderRxAndSupportTables",
    "switchMainTab"
].forEach(fnName => {
    if (typeof window[fnName] === "function") {
        const orig = window[fnName];
        window[fnName] = function () {
            const res = orig.apply(this, arguments);
            if (typeof updateAllAdminPendingBadges === "function") updateAllAdminPendingBadges();
            return res;
        };
    }
});

// Strict Modal Source Lock (Online vs Walk-in & Self vs Camp)
function applyWalkinModalSourceLock(sourceVal) {
    const src = sourceVal === "camp" ? "camp" : (sourceVal === "online" ? "online" : "walkin");
    const pills = document.getElementById("wkModePills");
    const srcWrap = document.getElementById("wkSourceFieldWrap");
    const banner = document.getElementById("wkLockedSourceBanner");
    const titleEl = document.getElementById("wkModalTitle");

    if (pills) pills.style.display = "none";
    if (srcWrap) srcWrap.style.display = "none";
    if (banner) {
        banner.style.display = "flex";
        banner.className = "wk-locked-banner" + (src === "walkin" ? " is-walkin" : (src === "camp" ? " is-camp" : ""));
        if (src === "online") {
            banner.innerHTML = '<i class="fas fa-globe"></i> Online Booking Mode Only (Saves under Online Bookings tab)';
        } else if (src === "camp") {
            banner.innerHTML = '<i class="fas fa-campground"></i> Health Camp Mode Only (Camp Rates • Saves under Health Camp tab)';
        } else {
            banner.innerHTML = '<i class="fas fa-store-alt"></i> Walk-in &amp; Self Mode Only (Centre Desk / Collection Boy Visit)';
        }
    }
    if (titleEl) {
        if (src === "online") titleEl.innerHTML = '<i class="fas fa-globe"></i> New Online Booking';
        else if (src === "camp") titleEl.innerHTML = '<i class="fas fa-campground"></i> New Health Camp Booking';
        else titleEl.innerHTML = '<i class="fas fa-store-alt"></i> New Walk-in &amp; Self Booking';
    }
}

// Smart Test Short Names for Mobile Cards
const BHV_SHORT_NAME_RULES = [
    [/complete\s+blood\s+count|\bcbc\b/i, "CBC"],
    [/liver\s+function|\blft\b/i, "LFT"],
    [/kidney\s+function|renal\s+function|\bkft\b|\brft\b/i, "KFT"],
    [/lipid\s+profile|\blipid\b/i, "Lipid"],
    [/thyroid\s+profile|thyroid\s+function|\btft\b/i, "Thyroid"],
    [/\btsh\b/i, "TSH"],
    [/\bhba1c\b|glycosylated/i, "HbA1c"],
    [/vitamin\s*d|25\s*oh/i, "Vit D3"],
    [/vitamin\s*b\s*12|\bb12\b/i, "Vit B12"],
    [/fasting\s+blood\s+(sugar|glucose)|\bfbs\b/i, "FBS"],
    [/post\s+prandial|\bppbs\b/i, "PPBS"],
    [/random\s+blood\s+(sugar|glucose)|\brbs\b/i, "RBS"],
    [/urine\s+routine|urine\s+r\/m/i, "Urine R/M"],
    [/iron\s+(profile|studies)/i, "Iron"],
    [/\besr\b/i, "ESR"],
    [/\bcrp\b|c-reactive/i, "CRP"],
    [/\becg\b/i, "ECG"],
    [/\bpft\b|pulmonary\s+function/i, "PFT"],
    [/platinum/i, "Platinum Pkg"],
    [/gold\s+(package|pkg|health|checkup)/i, "Gold Pkg"],
    [/arogya/i, "Arogya Pkg"],
    [/full\s+body/i, "Full Body"]
];

function bhvShortTestName(item, catalog) {
    const raw = String((item && (item.short_name || item.service_name)) || "Test").trim();
    for (const [re, lbl] of BHV_SHORT_NAME_RULES) {
        if (re.test(raw)) return lbl;
    }
    const br = raw.match(/\(([A-Za-z0-9+\/\-\s]{2,14})\)/);
    if (br && br[1]) return br[1].trim();
    if (Array.isArray(catalog) && item && item.service_id) {
        const hit = catalog.find(s => String(s.service_id) === String(item.service_id));
        const sec = String((hit && hit.second_name) || "").trim();
        if (sec && sec.length >= 2 && sec.length <= 14) return sec;
    }
    const clean = raw.replace(/\s*\([^)]*\)/g, "").trim();
    return clean.length <= 16 ? clean : (clean.slice(0, 15).trim() + "…");
}

function bhvBuildShortTestsLine(items, catalog) {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) return "Diagnostic Order";
    const names = [];
    for (const it of list) {
        const sn = bhvShortTestName(it, catalog);
        if (sn && !names.includes(sn)) names.push(sn);
    }
    const shown = names.slice(0, 3).join(", ");
    const extra = list.length > 3 ? (" +" + (list.length - 3)) : "";
    return shown + extra;
}

function buildCompactMobileBookingCardHtml(b, ctx) {
    window.__bhvRowActionMap[b.docId] = ctx.actionBtnsHtml || "";

    const isVip = String(b.pricing_tier || "").toLowerCase() === "vip" || Number(b.vip_discount || 0) > 0;
    const isCamp = ctx.isCampView || isCampBookingRecord(b);
    const modeLbl = isCamp ? "Camp" : (String(b.fulfillment || "home").toLowerCase() === "home" ? "Home" : "Centre");
    const payUp = String(ctx.paySt || "DUE").toUpperCase();
    const payCls = payUp.startsWith("PAID") ? "paid" : (payUp === "REVIEW" ? "rev" : "due");
    const payLbl = payUp.startsWith("PAID") ? "PAID" : (payUp === "REVIEW" ? "REV" : "DUE");
    const shortTests = bhvBuildShortTestsLine(b.cart_items, allCatalogServices);
    const loc = isCamp ? (b.camp_area || "Health Camp") : (b.area || "");
    const metaLine = [ctx.slotTxt, loc].filter(Boolean).join(" • ");
    const hasCh = !!allClinicalNotes[b.docId];
    const hcPending = typeof isHardCopyRequestedPending === "function" && isHardCopyRequestedPending(b);
    const mobDigits = String(b.mobile || "").replace(/\D/g, "").slice(-10);
    const safeId = escapeHtml(b.docId);

    // Primary workflow button
    let mainBtn = `<button type="button" class="mbc-act-main slate" onclick="openAdminBillPreview('${safeId}')"><i class="fas fa-file-invoice"></i> View Bill</button>`;
    if (ctx.canCollectSample && ctx.isPending) {
        mainBtn = `<button type="button" class="mbc-act-main" onclick="updateOrderStatus('${safeId}', 'Confirmed')"><i class="fas fa-check"></i> Confirm</button>`;
    } else if (ctx.canCollectSample && ctx.isConfirmed) {
        mainBtn = `<button type="button" class="mbc-act-main sky" onclick="openSampleCollectModal('${safeId}')"><i class="fas fa-vial"></i> Mark Sample</button>`;
    } else if (ctx.canUploadReport && (ctx.isSampleCollected || ctx.isCompleted)) {
        mainBtn = `<button type="button" class="mbc-act-main green" onclick="openReportUploadModal('${safeId}')"><i class="fas fa-upload"></i> ${ctx.reportUrls.length > 0 ? "Reports" : "Upload PDF"}</button>`;
    }

    const histBtn = (ctx.canCollectSample && !ctx.isCancelled)
        ? `<button type="button" class="mbc-act-ico hist ${hasCh ? "done" : ""}" onclick="openClinicalHistoryModal('${safeId}')" title="Clinical History"><i class="fas fa-notes-medical"></i>${hasCh ? "✓" : ""}</button>`
        : "";
    const callBtn = mobDigits.length === 10
        ? `<a class="mbc-act-ico call" href="tel:+91${mobDigits}" title="Call Patient"><i class="fas fa-phone-alt"></i></a>`
        : "";

    return `<div class="mbc-card">
        <div class="mbc-r1">
            <div class="mbc-id-wrap">
                <span>#${escapeHtml(ctx.orderNum)}</span>
                ${isVip ? '<span class="mbc-pill vip">VIP</span>' : ""}
                ${isCamp ? '<span class="mbc-pill camp">Camp</span>' : `<span class="mbc-pill mode">${escapeHtml(modeLbl)}</span>`}
                ${hcPending ? '<span class="mbc-pill hc">HC</span>' : ""}
            </div>
            <span class="badge ${ctx.badgeCls}">${escapeHtml(b.status || "Pending")}</span>
        </div>
        <div class="mbc-r2">
            <div class="mbc-name">${escapeHtml(ctx.pNameSafe)}${ctx.ageStr ? `<span class="mbc-age">(${escapeHtml(ctx.ageStr)}${b.patient_gender ? " " + escapeHtml(String(b.patient_gender).charAt(0)) : ""})</span>` : ""}</div>
            <div class="mbc-amt-wrap"><span>₹${Number(b.final_total || 0)}</span><span class="mbc-pay-tag ${payCls}">${payLbl}</span></div>
        </div>
        <div class="mbc-r3" onclick="openMobBookingSheet('${safeId}')">🧪 ${escapeHtml(shortTests)}</div>
        <div class="mbc-r4" onclick="openMobBookingSheet('${safeId}')">
            <span class="mbc-meta">${escapeHtml(metaLine || formatDateDisplay(b.created_at))}</span>
        </div>
        <div class="mbc-r5">
            ${mainBtn}
            ${histBtn}
            ${callBtn}
            <button type="button" class="mbc-act-ico det" onclick="openMobBookingSheet('${safeId}')">Details ▾</button>
        </div>
    </div>`;
}

window.openMobBookingSheet = function (docId) {
    const b = allBookings.find(x => x.docId === docId);
    if (!b) return;
    const sheet = document.getElementById("mobBookingSheet");
    const titleEl = document.getElementById("mobSheetTitle");
    const bodyEl = document.getElementById("mobSheetBody");
    if (!sheet || !bodyEl) return;

    const orderNum = b.order_id || b.docId;
    const items = Array.isArray(b.cart_items) ? b.cart_items : [];
    const itemsListHtml = items.map(i => {
        const lab = i.selected_lab_name ? ` <small style="color:#0759b8;">[${escapeHtml(i.selected_lab_name)}]</small>` : "";
        return `<div style="margin-bottom:3px;">• <strong>${escapeHtml(i.service_name || "Test")}</strong>${Number(i.qty || 1) > 1 ? " (x" + i.qty + ")" : ""}${lab}</div>`;
    }).join("") || "Diagnostic Order";

    const addrFull = [b.address, b.area, b.pincode].filter(Boolean).join(", ");
    const mapHtml = b.map_link ? `<div style="margin-top:5px;"><a href="${escapeHtml(b.map_link)}" target="_blank" rel="noopener noreferrer" style="color:#0759b8; font-weight:800;"><i class="fas fa-map-marked-alt"></i> Open GPS Location</a></div>` : "";
    const reportUrls = typeof getOrderReportUrls === "function" ? getOrderReportUrls(b) : [];
    const repHtml = reportUrls.length > 0
        ? reportUrls.map((u, idx) => `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer" class="btn-act btn-outline" style="margin:3px 4px 0 0; padding:5px 9px; font-size:11.5px;"><i class="fas fa-file-pdf"></i> Report ${idx + 1}</a>`).join("")
        : '<span style="color:#64748b; font-size:12px;">No digital report uploaded yet.</span>';

    const paySt = typeof v8mBill === "function" ? v8mBill(b) : String(b.payment_status || "DUE");
    const auditParts = [];
    if (b.confirmed_by) auditParts.push("Confirmed by: " + b.confirmed_by);
    if (b.sample_marked_by_name || b.sample_marked_by) auditParts.push("Sample by: " + (b.sample_marked_by_name || b.sample_marked_by));
    if (b.paid_marked_by) auditParts.push("Paid marked by: " + b.paid_marked_by);
    if (b.report_uploaded_by_name || b.report_uploaded_by) auditParts.push("Report by: " + (b.report_uploaded_by_name || b.report_uploaded_by));
    if (b.cancel_reason) auditParts.push("Cancel Reason: " + b.cancel_reason);

    const actionsHtml = window.__bhvRowActionMap[docId] || "";
    if (titleEl) titleEl.innerHTML = `#${escapeHtml(orderNum)} &bull; ${escapeHtml(b.status || "Pending")}`;

    bodyEl.innerHTML = `
        <div class="mob-sheet-sec">
            <span class="mob-sheet-lbl">Patient &amp; Contact</span>
            <div style="font-weight:800; font-size:14.5px;">${escapeHtml(b.patient_name || "Patient")} ${b.patient_gender ? "(" + escapeHtml(b.patient_gender) + ")" : ""}</div>
            <div style="margin-top:3px; font-size:12.5px;">📞 ${escapeHtml(b.mobile || "-")} ${b.patient_dob ? "&bull; DOB: " + escapeHtml(formatShortDob(b.patient_dob)) : ""}</div>
            ${addrFull ? `<div style="margin-top:4px; font-size:12px; color:#475569;"><i class="fas fa-map-marker-alt"></i> ${escapeHtml(addrFull)}</div>` : ""}
            ${mapHtml}
        </div>
        <div class="mob-sheet-sec">
            <span class="mob-sheet-lbl">Tests &amp; Packages (${items.length})</span>
            ${itemsListHtml}
        </div>
        <div class="mob-sheet-sec">
            <span class="mob-sheet-lbl">Billing &amp; Reports</span>
            <div style="font-weight:800; font-size:14px;">Total: ₹${Number(b.final_total || 0)} <span style="font-size:11.5px; color:#0759b8;">(${escapeHtml(paySt)})</span></div>
            <div style="font-size:12px; color:#475569; margin-top:2px;">Booked: ${escapeHtml(formatDateDisplay(b.created_at))} &bull; Mode: ${escapeHtml(String(b.fulfillment || "home").toUpperCase())}</div>
            <div style="margin-top:6px;">${repHtml}</div>
            ${auditParts.length ? `<div style="margin-top:7px; font-size:11.5px; color:#475569; background:#f8fafc; padding:6px 8px; border-radius:8px;">${auditParts.map(x => escapeHtml(x)).join("<br>")}</div>` : ""}
        </div>
        <div class="mob-sheet-sec">
            <span class="mob-sheet-lbl">All Actions</span>
            <div class="mob-sheet-actions" onclick="if(event.target.closest('button')) closeMobBookingSheet()">${actionsHtml}${(String(actionsHtml || "").includes("v8m12StartStaffPay") || typeof v8m12StaffPayActionHtml !== "function") ? "" : v8m12StaffPayActionHtml(b)}</div>
        </div>
    `;
    sheet.classList.add("active");
};

window.closeMobBookingSheet = function () {
    const s = document.getElementById("mobBookingSheet");
    if (s) s.classList.remove("active");
};

// Mobile Compact Filter Engine
function getIsoOffsetDate(daysOffset) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function getBookingDateCandidate(b) {
    return String(b.collection_date || b.isoDate || "").slice(0, 10);
}

function matchesMobExtraFilter(scope, b) {
    const st = window.__bhvMobFilterState[scope];
    if (!st) return true;

    const payRaw = (typeof v8mBill === "function" ? v8mBill(b) : String(b.payment_status || "DUE")).toUpperCase();
    const isPaid = payRaw.startsWith("PAID");
    if (st.quickUnpaid && isPaid) return false;
    if (st.pay === "PAID" && !isPaid) return false;
    if (st.pay === "UNPAID" && isPaid) return false;
    if (st.pay === "ONLINE_UPI") {
        const gw = String(b.payment_gateway || b.payment_method || b.payment_mode || "").toLowerCase();
        if (!gw.includes("cashfree") && !gw.includes("upi") && !gw.includes("online")) return false;
    }
    if (st.mode !== "ALL") {
        const ful = String(b.fulfillment || "home").toLowerCase();
        if (st.mode === "home" && ful !== "home") return false;
        if (st.mode === "center" && ful === "home") return false;
    }
    if (st.plan !== "ALL") {
        const isVip = String(b.pricing_tier || "").toLowerCase() === "vip" || Number(b.vip_discount || 0) > 0;
        if (st.plan === "vip" && !isVip) return false;
        if (st.plan === "basic" && isVip) return false;
    }
    if (st.hc === "requested" && typeof isHardCopyRequestedPending === "function" && !isHardCopyRequestedPending(b)) return false;
    if (st.hc === "delivered" && typeof isHardCopyDelivered === "function" && !isHardCopyDelivered(b)) return false;

    const dVal = getBookingDateCandidate(b);
    if (st.customDate) {
        if (b.isoDate !== st.customDate && String(b.collection_date || "") !== st.customDate) return false;
    } else if (st.datePreset === "TODAY") {
        const td = getIsoOffsetDate(0);
        if (b.isoDate !== td && dVal !== td) return false;
    } else if (st.datePreset === "TOMORROW") {
        const tm = getIsoOffsetDate(1);
        if (dVal !== tm) return false;
    } else if (st.datePreset === "WEEK") {
        const start = getIsoOffsetDate(-6);
        const end = getIsoOffsetDate(7);
        if (!dVal || dVal < start || dVal > end) return false;
    }
    return true;
}

function triggerScopeRender(scope) {
    if (scope === "walkin" && typeof renderWalkinBookingsTable === "function") renderWalkinBookingsTable();
    else if (scope === "camp" && typeof renderCampBookingsTable === "function") renderCampBookingsTable();
    else if (typeof renderBookingsTable === "function") renderBookingsTable();
}

function getDesktopFilterIds(scope) {
    if (scope === "walkin") return { search: "walkinSearchInput", status: "walkinStatusFilter", date: "walkinDateFilter", hc: "walkinHcFilter" };
    if (scope === "camp") return { search: "campSearchInput", status: "campStatusFilter", date: "", hc: "" };
    return { search: "bookingSearchInput", status: "bookingStatusFilter", date: "bookingDateFilter", hc: "bookingHcFilter" };
}

window.onMobSearchInput = function (scope, val) {
    const ids = getDesktopFilterIds(scope);
    const deskEl = document.getElementById(ids.search);
    const mobEl = document.getElementById("mobSearch_" + scope);
    const clrEl = document.getElementById("mobSearchClr_" + scope);
    if (deskEl && deskEl.value !== val) deskEl.value = val;
    if (mobEl && mobEl.value !== val) mobEl.value = val;
    if (clrEl) clrEl.style.display = val ? "inline-block" : "none";
    triggerScopeRender(scope);
};

window.onMobQuickChip = function (scope, val) {
    const ids = getDesktopFilterIds(scope);
    const stEl = document.getElementById(ids.status);
    const extra = window.__bhvMobFilterState[scope];
    if (val === "UNPAID") {
        extra.quickUnpaid = !extra.quickUnpaid;
        if (stEl) stEl.value = "ALL";
    } else {
        extra.quickUnpaid = false;
        if (stEl) stEl.value = val;
    }
    triggerScopeRender(scope);
};

function resetMobExtraState(scope) {
    window.__bhvMobFilterState[scope] = { datePreset: "ALL", customDate: "", mode: "ALL", plan: "ALL", pay: "ALL", hc: "ALL", quickUnpaid: false };
    const mobEl = document.getElementById("mobSearch_" + scope);
    const clrEl = document.getElementById("mobSearchClr_" + scope);
    if (mobEl) mobEl.value = "";
    if (clrEl) clrEl.style.display = "none";
}

function syncMobFilterCountsUI(scope, baseList) {
    const chipsWrap = document.getElementById("mobChips_" + scope);
    if (!chipsWrap) return;
    const ids = getDesktopFilterIds(scope);
    const curStatus = String(document.getElementById(ids.status)?.value || "ALL");
    const extra = window.__bhvMobFilterState[scope];

    const cnts = { ALL: baseList.length, pending: 0, confirmed: 0, "sample collected": 0, completed: 0, cancelled: 0, UNPAID: 0 };
    for (const b of baseList) {
        const st = String(b.status || "pending").toLowerCase();
        if (st.includes("complete")) cnts.completed++;
        else if (st.includes("cancel")) cnts.cancelled++;
        else if (st.includes("sample")) cnts["sample collected"]++;
        else if (st.includes("confirm")) cnts.confirmed++;
        else cnts.pending++;
        const payRaw = (typeof v8mBill === "function" ? v8mBill(b) : String(b.payment_status || "DUE")).toUpperCase();
        if (!payRaw.startsWith("PAID") && !st.includes("cancel")) cnts.UNPAID++;
    }
    chipsWrap.querySelectorAll(".mob-chip").forEach(btn => {
        const v = btn.getAttribute("data-val");
        const sp = btn.querySelector(".mc-n");
        if (sp) sp.innerText = String(cnts[v] ?? 0);
        const active = v === "UNPAID" ? extra.quickUnpaid : (!extra.quickUnpaid && curStatus.toLowerCase() === v.toLowerCase());
        btn.classList.toggle("active", active);
    });

    // Active sheet filter pills + count badge
    const pills = [];
    if (extra.customDate) pills.push({ k: "customDate", lbl: extra.customDate });
    else if (extra.datePreset !== "ALL") pills.push({ k: "datePreset", lbl: extra.datePreset });
    if (extra.mode !== "ALL") pills.push({ k: "mode", lbl: extra.mode === "home" ? "Home" : "Centre" });
    if (extra.plan !== "ALL") pills.push({ k: "plan", lbl: extra.plan.toUpperCase() });
    if (extra.pay !== "ALL") pills.push({ k: "pay", lbl: extra.pay === "ONLINE_UPI" ? "Cashfree/UPI" : extra.pay });
    if (extra.hc !== "ALL") pills.push({ k: "hc", lbl: "HC: " + extra.hc });

    const btnF = document.getElementById("mobFilterBtn_" + scope);
    const cntF = document.getElementById("mobFilterCnt_" + scope);
    const pillsEl = document.getElementById("mobActivePills_" + scope);
    if (btnF) btnF.classList.toggle("has-filters", pills.length > 0);
    if (cntF) {
        cntF.innerText = String(pills.length);
        cntF.style.display = pills.length > 0 ? "inline-block" : "none";
    }
    if (pillsEl) {
        if (pills.length === 0) {
            pillsEl.style.display = "none";
            pillsEl.innerHTML = "";
        } else {
            pillsEl.style.display = "flex";
            pillsEl.innerHTML = pills.map(p => `<button type="button" class="mob-apill" onclick="removeMobFilterPill('${scope}','${p.k}')">${escapeHtml(p.lbl)} &times;</button>`).join("");
        }
    }
}

window.removeMobFilterPill = function (scope, key) {
    const extra = window.__bhvMobFilterState[scope];
    if (!extra) return;
    extra[key] = key === "customDate" ? "" : "ALL";
    const ids = getDesktopFilterIds(scope);
    if (key === "customDate" && ids.date) { const el = document.getElementById(ids.date); if (el) el.value = ""; }
    if (key === "hc" && ids.hc) { const el = document.getElementById(ids.hc); if (el) el.value = "ALL"; }
    triggerScopeRender(scope);
};

window.openMobFilterSheet = function (scope) {
    activeMobFilterScope = scope;
    mobFilterDraft = Object.assign({}, window.__bhvMobFilterState[scope]);
    const sheet = document.getElementById("mobFilterSheet");
    const titleEl = document.getElementById("mobFilterSheetTitle");
    if (titleEl) {
        const lbl = scope === "walkin" ? "Walk-in & Self Filters" : (scope === "camp" ? "Health Camp Filters" : "Online Booking Filters");
        titleEl.innerHTML = '<i class="fas fa-sliders-h"></i> ' + lbl;
    }
    const modeSec = document.getElementById("mfsModeSec");
    const hcSec = document.getElementById("mfsHcSec");
    if (modeSec) modeSec.style.display = scope === "camp" ? "none" : "block";
    if (hcSec) hcSec.style.display = scope === "camp" ? "none" : "block";

    const toolsEl = document.getElementById("mfsQuickTools");
    if (toolsEl) {
        const expType = scope === "camp" ? "camp" : "bookings";
        const rcMode = scope === "camp" ? "camp" : "basic";
        const canHo = currentStaff && (currentStaff.role === "super_admin" || currentStaff.role === "booking_staff");
        toolsEl.innerHTML = `
            ${canHo && scope !== "camp" ? `<button type="button" class="ms-chip" onclick="closeMobFilterSheet(); openDailyHandoverModal()"><i class="fas fa-hand-holding-usd"></i> Daily Handover</button>` : ""}
            <button type="button" class="ms-chip" onclick="closeMobFilterSheet(); openRateCalculator('${rcMode}')"><i class="fas fa-calculator"></i> Rates</button>
            <button type="button" class="ms-chip" onclick="closeMobFilterSheet(); exportAdminDataToExcel('${expType}')"><i class="fas fa-file-excel"></i> Excel</button>
            <button type="button" class="ms-chip" onclick="closeMobFilterSheet(); exportAdminDataToPDF('${expType}')"><i class="fas fa-file-pdf"></i> PDF</button>
        `;
    }
    syncMobFilterSheetDraftUI();
    if (sheet) sheet.classList.add("active");
};

function syncMobFilterSheetDraftUI() {
    if (!mobFilterDraft) return;
    document.querySelectorAll("#mobFilterSheet .ms-chip[data-k]").forEach(btn => {
        const k = btn.getAttribute("data-k");
        const v = btn.getAttribute("data-v");
        const active = k === "datePreset" ? (!mobFilterDraft.customDate && mobFilterDraft.datePreset === v) : (mobFilterDraft[k] === v);
        btn.classList.toggle("active", active);
    });
    const dEl = document.getElementById("mfsCustomDate");
    if (dEl) dEl.value = mobFilterDraft.customDate || "";
}

window.pickMobFilterOpt = function (key, val) {
    if (!mobFilterDraft) return;
    mobFilterDraft[key] = val;
    if (key === "datePreset") mobFilterDraft.customDate = "";
    syncMobFilterSheetDraftUI();
};

window.onMobCustomDatePick = function (val) {
    if (!mobFilterDraft) return;
    mobFilterDraft.customDate = val || "";
    mobFilterDraft.datePreset = "ALL";
    syncMobFilterSheetDraftUI();
};

window.clearMobFilterSheet = function () {
    mobFilterDraft = { datePreset: "ALL", customDate: "", mode: "ALL", plan: "ALL", pay: "ALL", hc: "ALL", quickUnpaid: false };
    window.__bhvMobFilterState[activeMobFilterScope] = Object.assign({}, mobFilterDraft);
    const ids = getDesktopFilterIds(activeMobFilterScope);
    if (ids.date) { const el = document.getElementById(ids.date); if (el) el.value = ""; }
    if (ids.hc) { const el = document.getElementById(ids.hc); if (el) el.value = "ALL"; }
    if (ids.status) { const el = document.getElementById(ids.status); if (el) el.value = "ALL"; }
    closeMobFilterSheet();
    triggerScopeRender(activeMobFilterScope);
};

window.applyMobFilterSheet = function () {
    if (!mobFilterDraft) return;
    window.__bhvMobFilterState[activeMobFilterScope] = Object.assign({}, mobFilterDraft);
    const ids = getDesktopFilterIds(activeMobFilterScope);
    if (ids.date) { const el = document.getElementById(ids.date); if (el) el.value = mobFilterDraft.customDate || ""; }
    if (ids.hc) { const el = document.getElementById(ids.hc); if (el) el.value = mobFilterDraft.hc || "ALL"; }
    closeMobFilterSheet();
    triggerScopeRender(activeMobFilterScope);
};

window.closeMobFilterSheet = function () {
    const s = document.getElementById("mobFilterSheet");
    if (s) s.classList.remove("active");
};


// =======================================================
// FIX #5: COMPLETE BOOKING PROFILE EDITOR (REAL GOOGLE SHEET LABS + SAFE DIFF)
// =======================================================
function epBuildStandardTimeSlots(currentVal) {
    const slots = [];
    for (let mins = 6 * 60 + 30; mins <= 20 * 60; mins += 30) {
        let h = Math.floor(mins / 60), m = mins % 60;
        const ap = h >= 12 ? "PM" : "AM";
        const h12 = h % 12 === 0 ? 12 : (h % 12);
        slots.push(`${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${ap}`);
    }
    const cur = String(currentVal || "").trim();
    if (cur && !slots.includes(cur)) slots.unshift(cur);
    return slots;
}

function epSplitLabList(rawStr) {
    const seen = new Set(), out = [];
    String(rawStr || "").split(",").map(s => s.trim()).filter(Boolean).forEach(lbl => {
        const k = lbl.toLowerCase();
        if (!seen.has(k)) { seen.add(k); out.push(lbl); }
    });
    return out;
}

function epGetSheetCatalog() {
    if (typeof allCatalogServices !== "undefined" && Array.isArray(allCatalogServices)) return allCatalogServices;
    try {
        const cached = JSON.parse(localStorage.getItem("bhavya_services_cache") || "[]");
        if (Array.isArray(cached)) return cached;
    } catch (e) {}
    return [];
}

function epFindSheetServiceForItem(item) {
    const cat = epGetSheetCatalog();
    if (!item || !cat.length) return null;
    const rawId = String(item.service_id || "").trim().toUpperCase();
    const baseId = rawId.replace(/^SURP-/i, "");
    if (rawId) {
        const byId = cat.find(s => String(s?.service_id || "").trim().toUpperCase() === rawId)
            || cat.find(s => String(s?.service_id || "").trim().toUpperCase() === baseId);
        if (byId) return byId;
    }
    const nm = String(item.service_name || item.test_name || "").replace(/^🎁\s*Surprise:\s*/i, "").trim().toLowerCase();
    if (nm) return cat.find(s => String(s?.service_name || "").trim().toLowerCase() === nm) || null;
    return null;
}

function epGetLabsForOrderItem(item, fallbackOrderLab) {
    const sid = String(item?.service_id || "").trim().toUpperCase();
    if (sid === "VIP-FREE-002") return { labs: ["Bhavya Diagnostics (ECG + PFT + 50+ BCA)"], fromSheet: true };
    const svc = epFindSheetServiceForItem(item);
    let sheetLabs = epSplitLabList((svc && svc.labs) || (item && item.labs) || "");
    const fromSheet = sheetLabs.length > 0;
    if (!fromSheet) {
        const allSet = new Map();
        epGetSheetCatalog().forEach(s => epSplitLabList(s && s.labs).forEach(l => { if (!allSet.has(l.toLowerCase())) allSet.set(l.toLowerCase(), l); }));
        sheetLabs = Array.from(allSet.values());
    }
    const curLab = String(item?.selected_lab_name || item?.lab_name || fallbackOrderLab || "").trim();
    if (curLab && !sheetLabs.some(l => l.toLowerCase() === curLab.toLowerCase())) sheetLabs = [curLab, ...sheetLabs];
    if (!sheetLabs.length) sheetLabs = ["Bhavya Diagnostics (NABL)"];
    return { labs: sheetLabs, fromSheet };
}

function epToLabId(rawLabel) {
    const clean = String(rawLabel || "").replace(/\([^)]*\)/g, "").trim();
    return clean.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "BHAVYA_DIAGNOSTICS";
}

window.onEpBulkLabChange = function (val) {
    if (!val) return;
    document.querySelectorAll(".ep-item-lab-sel").forEach(sel => {
        const match = Array.from(sel.options).find(o => o.value.toLowerCase() === val.toLowerCase());
        if (match) sel.value = match.value;
    });
};

function populateAdminFullBookingProfileFields(b) {
    const sec = document.getElementById("epFullBookingSection");
    if (!sec) return;
    const role = String(currentStaff?.role || "").trim();
    const canFull = (role === "super_admin" || role === "booking_staff");
    sec.style.display = canFull ? "block" : "none";
    if (!canFull) return;

    const dtEl = document.getElementById("epCollDateInput");
    const tmEl = document.getElementById("epCollTimeSelect");
    const mdEl = document.getElementById("epFulfillmentSelect");
    if (dtEl) dtEl.value = /^\d{4}-\d{2}-\d{2}$/.test(String(b.collection_date || "")) ? b.collection_date : "";
    if (tmEl) {
        const curT = String(b.collection_time || "").trim();
        tmEl.innerHTML = `<option value="">Keep Existing</option>` + epBuildStandardTimeSlots(curT).map(s => `<option value="${escapeHtml(s)}" ${s === curT ? "selected" : ""}>${escapeHtml(s)}</option>`).join("");
    }
    if (mdEl) mdEl.value = String(b.fulfillment || "home").toLowerCase().includes("cent") ? "center" : "home";
    const setV = (id, v) => { const e = document.getElementById(id); if (e) e.value = String(v || "").trim(); };
    setV("epAddressInput", b.address);
    setV("epAreaInput", b.area);
    setV("epCityInput", b.city);
    setV("epPincodeInput", b.pincode);

    const renderLabsUI = () => {
        const listEl = document.getElementById("epTestLabsList");
        const bulkSel = document.getElementById("epBulkLabSelect");
        if (!listEl) return;
        const items = Array.isArray(b.cart_items) ? b.cart_items : [];
        const bulkMap = new Map();
        if (items.length === 0) {
            const allLabs = epGetLabsForOrderItem({}, b.lab_id).labs;
            allLabs.forEach(l => bulkMap.set(l.toLowerCase(), l));
            listEl.innerHTML = `<select id="epFallbackLabSel" class="full-input" style="background:#fff; margin-top:0;">${allLabs.map(l => `<option value="${escapeHtml(l)}" ${l === b.lab_id ? "selected" : ""}>${escapeHtml(l)}</option>`).join("")}</select>`;
        } else {
            listEl.innerHTML = items.map((it, idx) => {
                const info = epGetLabsForOrderItem(it, b.lab_id);
                info.labs.forEach(l => { if (!bulkMap.has(l.toLowerCase())) bulkMap.set(l.toLowerCase(), l); });
                const curLab = String(it.selected_lab_name || it.lab_name || b.lab_id || "").trim();
                const tag = info.fromSheet
                    ? `<span style="font-size:10px;font-weight:700;color:#047857;background:#ecfdf5;border:1px solid #a7f3d0;padding:1px 6px;border-radius:999px;">Sheet Labs (${info.labs.length})</span>`
                    : `<span style="font-size:10px;font-weight:700;color:#92400e;background:#fffbeb;border:1px solid #fde68a;padding:1px 6px;border-radius:999px;">All Catalog Labs</span>`;
                return `<div style="background:#fff; border:1px solid #cbd5e1; border-radius:8px; padding:6px 8px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
                        <span style="font-size:11.5px; font-weight:800; color:#0f172a;">${escapeHtml(it.service_name || it.test_name || ("Test #" + (idx + 1)))}</span>${tag}
                    </div>
                    <select class="full-input ep-item-lab-sel" data-idx="${idx}" style="margin-top:0; padding:6px 8px; font-size:12px; background:#f8fafc;">
                        ${info.labs.map(l => `<option value="${escapeHtml(l)}" ${l.toLowerCase() === curLab.toLowerCase() ? "selected" : ""}>${escapeHtml(l)}</option>`).join("")}
                    </select>
                </div>`;
            }).join("");
        }
        if (bulkSel) {
            const bLabs = Array.from(bulkMap.values());
            bulkSel.innerHTML = `<option value="">Apply 1 Lab to Eligible Tests...</option>` + bLabs.map(l => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join("");
        }
    };

    renderLabsUI();
    if (epGetSheetCatalog().length === 0 && typeof loadSheetRulesAndCatalog === "function") {
        loadSheetRulesAndCatalog(false).then(() => renderLabsUI()).catch(() => {});
    }
}

function applyAdminFullBookingProfilePayload(order, payload) {
    const role = String(currentStaff?.role || "").trim();
    if (role !== "super_admin" && role !== "booking_staff") return null;

    const cDate = String(document.getElementById("epCollDateInput")?.value || "").trim();
    const cTime = String(document.getElementById("epCollTimeSelect")?.value || "").trim();
    const cMode = String(document.getElementById("epFulfillmentSelect")?.value || "").trim();
    const addr = String(document.getElementById("epAddressInput")?.value || "").trim();
    const area = String(document.getElementById("epAreaInput")?.value || "").trim();
    const city = String(document.getElementById("epCityInput")?.value || "").trim();
    const pin = String(document.getElementById("epPincodeInput")?.value || "").trim();

    if (cDate && !/^\d{4}-\d{2}-\d{2}$/.test(cDate)) return "Please enter a valid Collection Date.";
    if (cDate && cDate !== String(order.collection_date || "")) payload.collection_date = cDate;
    if (cTime && cTime !== String(order.collection_time || "")) payload.collection_time = cTime;
    const effDate = cDate || order.collection_date || "";
    const effTime = cTime || order.collection_time || "";
    const nextSlot = `${effDate} ${effTime}`.trim();
    if (nextSlot && nextSlot !== String(order.slot || "").trim()) payload.slot = nextSlot;

    const prevMode = String(order.fulfillment || "home").toLowerCase().includes("cent") ? "center" : "home";
    if ((cMode === "home" || cMode === "center") && cMode !== prevMode) payload.fulfillment = cMode;
    if (addr !== String(order.address || "").trim()) payload.address = addr;
    if (area !== String(order.area || "").trim()) payload.area = area;
    if (city !== String(order.city || "").trim()) payload.city = city;
    if (pin !== String(order.pincode || "").trim()) payload.pincode = pin;

    const items = Array.isArray(order.cart_items) ? order.cart_items : [];
    const sels = Array.from(document.querySelectorAll(".ep-item-lab-sel"));
    if (items.length > 0 && sels.length === items.length) {
        let anyLabChanged = false;
        const nextItems = items.map((it, idx) => {
            const prevName = String(it.selected_lab_name || it.lab_name || "").trim();
            const chosen = String(sels[idx].value || prevName).trim();
            if (chosen !== prevName) anyLabChanged = true;
            return Object.assign({}, it, { selected_lab_name: chosen, selected_lab_id: epToLabId(chosen) });
        });
        if (anyLabChanged) {
            payload.cart_items = nextItems;
            const uniqLabs = [...new Set(nextItems.map(i => i.selected_lab_name).filter(Boolean))];
            if (uniqLabs.length > 0) payload.lab_id = uniqLabs.join(", ");
        }
    } else {
        const fb = document.getElementById("epFallbackLabSel");
        if (fb && fb.value && fb.value !== String(order.lab_id || "")) payload.lab_id = fb.value;
    }

    if ((payload.collection_date || payload.collection_time) && order.lab_slots && typeof order.lab_slots === "object") {
        const nextSlots = {};
        Object.entries(order.lab_slots).forEach(([k, v]) => {
            if (k === "VIP_ECG_PFT_CENTRE") nextSlots[k] = v;
            else nextSlots[k] = Object.assign({}, v || {}, { date: effDate || (v && v.date) || "", time: effTime || (v && v.time) || "" });
        });
        payload.lab_slots = nextSlots;
    }
    return null;
}


// VIP6: One-click manual retry for uncredited Active VIP Referral bonus (₹100 + ₹100 + Wallet History)
window.retryVipReferralCredit = async function (targetUid) {
    showAdminToast("Legacy VIP referral bonus is permanently disabled.", "info"); return;
    if (!targetUid) return;
    try {
        const res = await bhavyaCallWalletOps({
            action: "credit_vip_referral",
            targetUid: String(targetUid).trim(),
            selfBonus: VIP_REFERRAL_SELF_REWARD,
            referrerBonus: VIP_REFERRAL_REFERRER_REWARD
        });
        if (res && res.credited) {
            showAdminToast(`✅ Credited +₹${res.selfCredited || 0} (Member) & +₹${res.referrerCredited || 0} (Referrer) to wallets & history!`, "success");
            try {
                if (typeof queuePushNotification === "function") {
                    const _tUid = String(targetUid).trim();
                    const _tp = Array.isArray(allPatients) ? allPatients.find(p => p && p.uid === _tUid) : null;
                    if (Number(res.selfCredited || 0) > 0) {
                        queuePushNotification({
                            uid: _tUid,
                            mobile: (_tp && (_tp.mobile || _tp.mobile_number)) || "",
                            title: `₹${res.selfCredited} VIP Referral Reward Credited!`,
                            body: "Your VIP referral reward has been added to your wallet.",
                            url: "/patient_dashboard/patient_dashboard.html#wallet",
                            type: "wallet"
                        });
                    }
                    const _vrDoc = await db.collection("vip_requests").doc(_tUid).get().catch(() => null);
                    const _vrData = (_vrDoc && _vrDoc.exists) ? (_vrDoc.data() || {}) : {};
                    if (Number(res.referrerCredited || 0) > 0 && _vrData.referrer_uid && _vrData.referrer_uid !== _tUid) {
                        const _rp2 = Array.isArray(allPatients) ? allPatients.find(p => p && p.uid === _vrData.referrer_uid) : null;
                        queuePushNotification({
                            uid: _vrData.referrer_uid,
                            mobile: (_rp2 && (_rp2.mobile || _rp2.mobile_number)) || "",
                            title: `₹${res.referrerCredited} VIP Referral Bonus Credited!`,
                            body: "A friend activated Bhavya VIP using your referral code. Bonus added to your wallet.",
                            url: "/patient_dashboard/patient_dashboard.html#wallet",
                            type: "wallet"
                        });
                    }
                }
            } catch (_rrPushErr) { console.warn("Retry VIP ref push:", _rrPushErr); }
        } else if (res && res.alreadyCredited) {
            showAdminToast("Referral bonus was already credited earlier.", "info");
        } else {
            showMsg("Could not credit referral bonus: " + ((res && res.reason) || "Unknown reason"), "Referral Check");
        }
    } catch (err) {
        showMsg("Referral credit failed: " + (err && err.message ? err.message : "Error"), "Error");
    }
};

// =======================================================
// SYNC3: ADMIN REFRESH-SAFE TABS (STARTUP-GUARDED) + NO LOGIN FLASH + LIVE UI SYNC
// =======================================================
(function initBhvAdminSync3() {
    const MAIN_TABS = new Set([
        "bookings", "walkin", "camp", "supersearch", "patients",
        "retests", "support", "push", "promos", "withdrawals", "pnl", "staff"
    ]);
    const SUB_MAP = {
        patients: { key: "bhv_admin_sub_patients", fn: "switchPatientSubTab" },
        withdrawals: { key: "bhv_admin_sub_withdrawals", fn: "switchWithdrawSubTab" },
        support: { key: "bhv_admin_sub_support", fn: "switchSupportSubTab" }
    };
    const AUTH_HINT_KEY = "bhv_admin_auth_hint";

    let restoring = false;
    let restoredOnce = false;
    let restoredAt = 0;
    let currentMain = "bookings";
    let lastTrustedClickAt = 0;
    let tabAllowRetries = 0;

    function readHash() {
        try {
            const raw = String(window.location.hash || "").replace(/^#/, "");
            if (!raw) return { tab: "", sub: "" };
            if (MAIN_TABS.has(raw)) return { tab: raw, sub: "" };
            const p = new URLSearchParams(raw);
            const t = String(p.get("tab") || "").trim();
            const s = String(p.get("sub") || "").trim();
            return {
                tab: MAIN_TABS.has(t) ? t : "",
                sub: /^[a-z0-9_-]{1,32}$/i.test(s) ? s : ""
            };
        } catch (e) { return { tab: "", sub: "" }; }
    }

    function readSavedTabAndSub() {
        const h = readHash();
        let tab = h.tab;
        if (!tab) {
            try {
                const st = sessionStorage.getItem("bhv_admin_active_tab") || "";
                if (MAIN_TABS.has(st)) tab = st;
            } catch (e) {}
        }
        let sub = h.sub;
        if (!sub && tab && SUB_MAP[tab]) {
            try {
                const ss = sessionStorage.getItem(SUB_MAP[tab].key) || "";
                if (/^[a-z0-9_-]{1,32}$/i.test(ss)) sub = ss;
            } catch (e) {}
        }
        return { tab, sub };
    }

    // Capture BEFORE onAuthStateChanged or any startup switchMainTab("bookings") runs
    const INITIAL_STATE = readSavedTabAndSub();

    function hideSplash() {
        try { document.documentElement.classList.remove("bhv-auth-restoring"); } catch (e) {}
    }

    function setAuthHint(on) {
        try {
            if (on) localStorage.setItem(AUTH_HINT_KEY, "1");
            else localStorage.removeItem(AUTH_HINT_KEY);
        } catch (e) {}
    }

    function isUserAction() {
        return (Date.now() - lastTrustedClickAt) < 1200;
    }

    document.addEventListener("pointerdown", (e) => { if (e && e.isTrusted) lastTrustedClickAt = Date.now(); }, true);
    document.addEventListener("click", (e) => { if (e && e.isTrusted) lastTrustedClickAt = Date.now(); }, true);
    document.addEventListener("keydown", (e) => {
        if (e && e.isTrusted && (e.key === "Enter" || e.key === " ")) lastTrustedClickAt = Date.now();
    }, true);

    function saveHash(tab, sub) {
        try {
            const p = new URLSearchParams();
            if (tab && MAIN_TABS.has(tab)) p.set("tab", tab);
            if (sub && /^[a-z0-9_-]{1,32}$/i.test(sub)) p.set("sub", sub);
            const h = p.toString() ? ("#" + p.toString()) : "";
            if (window.location.hash !== h) {
                history.replaceState(null, "", window.location.pathname + window.location.search + h);
            }
        } catch (e) {}
    }

    function isTabAllowed(tab) {
        if (!MAIN_TABS.has(tab)) return false;
        const btn = document.querySelector(`.main-tab-btn[data-tab="${tab}"]`);
        if (!btn || btn.disabled || btn.hidden) return false;
        const st = window.getComputedStyle(btn);
        return st.display !== "none" && st.visibility !== "hidden";
    }

    function anyNavBtnVisible() {
        const btns = document.querySelectorAll(".main-tab-btn");
        for (let i = 0; i < btns.length; i++) {
            if (btns[i].offsetParent !== null) return true;
        }
        return false;
    }

    function persistMain(tabName, explicitSub) {
        if (!MAIN_TABS.has(tabName)) return;
        currentMain = tabName;
        try { sessionStorage.setItem("bhv_admin_active_tab", tabName); } catch (e) {}
        let sub = explicitSub || "";
        if (!sub && SUB_MAP[tabName]) {
            try { sub = sessionStorage.getItem(SUB_MAP[tabName].key) || ""; } catch (e) {}
        }
        saveHash(tabName, sub);
    }

    if (typeof window.switchMainTab === "function" && !window.switchMainTab.__bhvPersisted) {
        const _origMain = window.switchMainTab;
        window.switchMainTab = function (tabName) {
            const fromUser = isUserAction();

            // Block late programmatic fallback to "bookings" right after restoring another tab
            if (
                !restoring &&
                restoredOnce &&
                !fromUser &&
                tabName === "bookings" &&
                INITIAL_STATE.tab &&
                INITIAL_STATE.tab !== "bookings" &&
                (Date.now() - restoredAt) < 2500 &&
                isTabAllowed(INITIAL_STATE.tab)
            ) {
                return;
            }

            const r = _origMain.apply(this, arguments);

            if (MAIN_TABS.has(tabName)) {
                if (restoring) {
                    currentMain = tabName;
                } else if (fromUser) {
                    restoredOnce = true;
                    restoredAt = Date.now();
                    persistMain(tabName, "");
                    hideSplash();
                } else if (restoredOnce) {
                    persistMain(tabName, "");
                } else {
                    // Programmatic startup switch before restore ran: keep INITIAL_STATE intact!
                    setTimeout(tryRestore, 0);
                }
            }
            return r;
        };
        window.switchMainTab.__bhvPersisted = true;
    }

    Object.entries(SUB_MAP).forEach(([parentTab, cfg]) => {
        const orig = window[cfg.fn];
        if (typeof orig === "function" && !orig.__bhvPersisted) {
            window[cfg.fn] = function (sub) {
                const fromUser = isUserAction();
                const r = orig.apply(this, arguments);
                const cleanSub = String(sub || "").trim();
                if (!restoring && (restoredOnce || fromUser) && /^[a-z0-9_-]{1,32}$/i.test(cleanSub)) {
                    try { sessionStorage.setItem(cfg.key, cleanSub); } catch (e) {}
                    if (currentMain === parentTab) saveHash(parentTab, cleanSub);
                }
                return r;
            };
            window[cfg.fn].__bhvPersisted = true;
        }
    });

    if (typeof window.logoutAdmin === "function" && !window.logoutAdmin.__bhvPersisted) {
        const _origOut = window.logoutAdmin;
        window.logoutAdmin = function () {
            setAuthHint(false);
            try {
                sessionStorage.removeItem("bhv_admin_active_tab");
                Object.values(SUB_MAP).forEach(c => sessionStorage.removeItem(c.key));
            } catch (e) {}
            return _origOut.apply(this, arguments);
        };
        window.logoutAdmin.__bhvPersisted = true;
    }

    function tryRestore() {
        if (restoredOnce) return;
        const sp = new URLSearchParams(window.location.search || "");
        if (sp.get("wa_action") || sp.get("tab")) {
            restoredOnce = true;
            restoredAt = Date.now();
            setAuthHint(true);
            hideSplash();
            return;
        }
        if (typeof currentStaff === "undefined" || !currentStaff || !currentStaff.role) return;
        setAuthHint(true);
        if (!anyNavBtnVisible()) return;

        const targetTab = INITIAL_STATE.tab;
        const targetSub = INITIAL_STATE.sub;

        // Wait briefly if role-based visibility is still enabling targetTab
        if (targetTab && !isTabAllowed(targetTab) && tabAllowRetries < 8) {
            tabAllowRetries++;
            return;
        }

        restoredOnce = true;
        restoredAt = Date.now();
        if (targetTab && isTabAllowed(targetTab)) {
            restoring = true;
            try {
                window.switchMainTab(targetTab);
                persistMain(targetTab, targetSub);
                const cfg = SUB_MAP[targetTab];
                if (cfg && targetSub && typeof window[cfg.fn] === "function") {
                    setTimeout(() => {
                        try { window[cfg.fn](targetSub); } catch (e) {}
                        saveHash(targetTab, targetSub);
                    }, 80);
                }
            } finally {
                setTimeout(() => { hideSplash(); }, 120);
                setTimeout(() => { restoring = false; }, 350);
            }
        } else {
            hideSplash();
        }
    }

    // Clear auth hint & hide splash right away if signed out
    let authHooked = false;
    function hookAuthState() {
        if (authHooked) return;
        if (typeof firebase === "undefined" || !firebase.auth) return;
        authHooked = true;
        try {
            firebase.auth().onAuthStateChanged((user) => {
                if (!user) {
                    setAuthHint(false);
                    hideSplash();
                } else {
                    setTimeout(tryRestore, 0);
                }
            });
        } catch (e) { hideSplash(); }
    }
    hookAuthState();

    let tries = 0;
    const tId = setInterval(() => {
        tries++;
        hookAuthState();
        tryRestore();
        if (restoredOnce || tries >= 120) {
            clearInterval(tId);
            if (!restoredOnce) hideSplash();
        }
    }, 50);

    window.addEventListener("hashchange", () => {
        const h = readHash();
        if (h.tab && isTabAllowed(h.tab)) {
            restoring = true;
            try {
                window.switchMainTab(h.tab);
                persistMain(h.tab, h.sub);
                const cfg = SUB_MAP[h.tab];
                if (cfg && h.sub && typeof window[cfg.fn] === "function") window[cfg.fn](h.sub);
            } finally {
                setTimeout(() => { restoring = false; }, 120);
            }
        }
    });

    // Immediate refresh hook after wallet +/- adjustments
    let ssTimer = null;
    window.__bhvRefreshAdminAfterWallet = function (targetUid) {
        const patPanel = document.getElementById("panel-patients");
        if (patPanel && patPanel.classList.contains("active") && typeof renderPatientsMasterTable === "function") {
            try { renderPatientsMasterTable(); } catch (e) {}
        }
        const ssPanel = document.getElementById("panel-supersearch");
        if (ssPanel && ssPanel.classList.contains("active")) {
            clearTimeout(ssTimer);
            ssTimer = setTimeout(() => {
                try {
                    const profEl = document.getElementById("superSearchProfileContainer");
                    const hasProfile = profEl && profEl.children.length > 0 && /Wallet|₹/.test(profEl.textContent || "");
                    if (hasProfile && targetUid && typeof openSuperSearchProfile === "function" && openSuperSearchProfile.length >= 1) {
                        openSuperSearchProfile(targetUid);
                        return;
                    }
                    const ssInput = document.getElementById("superSearchInput");
                    if (ssInput && ssInput.value.trim()) {
                        ssInput.dispatchEvent(new Event("input", { bubbles: true }));
                    }
                } catch (e) {}
            }, 220);
        }
    };
})();


function syncWalkinPayBtnLabel() {
    const btn = document.getElementById("btnSaveWalkin");
    const payEl = document.getElementById("wkPayStatus");
    const srcEl = document.getElementById("wkSource");
    const waWrap = document.getElementById("wkWaConsentWrap");
    if (waWrap && srcEl) {
        const s = String(srcEl.value || "walkin").toLowerCase();
        waWrap.style.display = (s === "walkin" || s === "camp") ? "block" : "none";
    }
    if (!btn || btn.disabled) return;
    if (payEl && payEl.value === "PAY_ONLINE_NOW") {
        btn.innerHTML = '<i class="fas fa-qrcode"></i> Save &amp; Open Pay Now (Cashfree)';
        btn.style.background = "#0f766e";
    } else {
        btn.innerHTML = '<i class="fas fa-check-circle"></i> Confirm &amp; Save Booking';
        btn.style.background = "";
    }
}

async function bhvTriggerVipCommission(kind, targetId) {
    try {
        const tid = String(targetId || "").trim();
        if (!tid) return;
        const res = await bhavyaCallWalletOps({ action: "credit_vip_commission", kind: kind || "vip_new", targetId: tid });
        if (res && res.credited && Number(res.amount || 0) > 0) {
            showAdminToast(`VIP Referral Commission ₹${res.amount} (5%) auto-credited!`, "success");
            const refPat = Array.isArray(allPatients) ? allPatients.find(p => p.uid === res.referrerUid) : null;
            if (typeof queuePushNotification === "function") {
                queuePushNotification({
                    uid: res.referrerUid || "",
                    mobile: (refPat && (refPat.mobile || refPat.mobile_number)) || "",
                    title: `₹${res.amount} VIP Referral Commission Credited!`,
                    body: `You earned 5% commission on a paid VIP Membership. Added to your Withdrawable Wallet.`,
                    url: "/referral/share.html",
                    type: "wallet"
                });
            }
        }
    } catch (e) {
        console.warn("VIP commission check note:", e && e.message);
    }
}

async function reviewProfileEditRequest(targetUid, decision) {
    if (currentStaff.role !== "super_admin") return;
    let remarks = "";
    if (decision === "reject") {
        remarks = prompt("Enter rejection reason for this profile edit request:") || "";
        if (remarks.trim().length < 3) return;
    } else if (!confirm("Approve these updated UPI / Profile details?")) {
        return;
    }
    try {
        const res = await bhavyaCallWalletOps({
            action: "admin_review_profile_edit",
            targetUid,
            decision,
            remarks: remarks.trim()
        });
        if (!res || !res.ok) throw new Error(res?.message || "Failed to review edit.");
        showAdminToast(decision === "approve" ? "Profile Edit Approved!" : "Profile Edit Rejected!", "success");
    } catch (err) {
        showMsg("Error: " + err.message, "Profile Edit Error");
    }
}

async function adminDirectEditUpi(targetUid, currentUpi) {
    if (currentStaff.role !== "super_admin") return;
    const newUpi = prompt("Enter updated UPI ID for this approved partner (e.g. name@okaxis):", currentUpi || "");
    if (!newUpi || !newUpi.trim()) return;
    try {
        const res = await bhavyaCallWalletOps({
            action: "admin_edit_withdraw_profile",
            targetUid,
            upiId: newUpi.trim()
        });
        if (!res || !res.ok) throw new Error(res?.message || "Failed to update UPI.");
        showAdminToast("UPI ID updated securely!", "success");
    } catch (err) {
        showMsg("Update failed: " + err.message, "UPI Update Error");
    }
}

async function adminAllowReKyc(targetUid) {
    if (currentStaff.role !== "super_admin") return;
    const reason = prompt("Reset this partner for Re-KYC?\nTheir Withdraw Access will pause until they submit fresh KYC details & you approve again.\n\nReason / Note:", "Please submit updated KYC & UPI details.");
    if (!reason || reason.trim().length < 3) return;
    try {
        const res = await bhavyaCallWalletOps({
            action: "admin_edit_withdraw_profile",
            targetUid,
            resetToReKyc: true,
            remarks: reason.trim()
        });
        if (!res || !res.ok) throw new Error(res?.message || "Failed to reset for Re-KYC.");
        showAdminToast("User reset to Re-KYC mode!", "success");
    } catch (err) {
        showMsg("Re-KYC reset failed: " + err.message, "Re-KYC Error");
    }
}

async function openAdminJoinedMembers(targetUid, ownerName) {
    try {
        showAdminToast("Loading joined members...", "info");
        const res = await bhavyaCallWalletOps({ action: "get_joined_members", targetUid });
        if (!res || !res.ok) throw new Error(res?.message || "Could not load joined members.");
        const list = Array.isArray(res.members) ? res.members : [];
        const fmt = (ms) => ms ? new Date(ms).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-";

        let existing = document.getElementById("adminJoinedMembersOverlay");
        if (existing) existing.remove();
        const ov = document.createElement("div");
        ov.id = "adminJoinedMembersOverlay";
        ov.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.65);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;";
        const rowsHtml = list.length === 0
            ? '<div style="text-align:center;padding:24px;color:#64748b;font-weight:700;">No members joined via this user\'s QR / Link yet.</div>'
            : `<table style="width:100%;border-collapse:collapse;font-size:12.5px;">
                <thead><tr style="background:#f1f5f9;text-align:left;"><th style="padding:8px;">Member</th><th style="padding:8px;">Mobile / Plan</th><th style="padding:8px;">Joined / Validity</th><th style="padding:8px;text-align:right;">Orders / Earned</th></tr></thead>
                <tbody>${list.map(m => `<tr style="border-bottom:1px solid #e2e8f0;">
                    <td style="padding:8px;"><b>${escapeHtml(m.name)}</b><br><small style="color:#64748b;">${escapeHtml(m.userId || "")}</small></td>
                    <td style="padding:8px;">${escapeHtml(m.mobile || "-")}<br><small style="font-weight:700;color:#0369a1;">${escapeHtml(m.plan || "BASIC")}</small></td>
                    <td style="padding:8px;">${fmt(m.joinedAtMs)}<br><small style="font-weight:700;color:${m.isActiveWindow ? "#059669" : "#94a3b8"};">${m.isActiveWindow ? (m.daysLeft + "d left") : "1-Yr Expired"}</small></td>
                    <td style="padding:8px;text-align:right;"><b>₹${Number(m.earnedInr || 0)}</b><br><small style="color:#64748b;">${m.ordersCount} order(s)</small></td>
                </tr>`).join("")}</tbody>
              </table>`;
        ov.innerHTML = `<div style="background:#fff;width:100%;max-width:660px;max-height:85vh;border-radius:16px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,0.3);">
            <div style="background:#0f172a;color:#fff;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;">
                <div><div style="font-size:15.5px;font-weight:900;">Joined Members — ${escapeHtml(ownerName || "User")}</div><div style="font-size:12px;opacity:0.85;">Total Joined: ${list.length} &bull; Total Commission Earned: ₹${Number(res.totalEarned || 0).toLocaleString("en-IN")}</div></div>
                <button type="button" onclick="document.getElementById('adminJoinedMembersOverlay').remove()" style="background:rgba(255,255,255,0.2);color:#fff;border:none;width:30px;height:30px;border-radius:50%;font-size:16px;cursor:pointer;">&times;</button>
            </div>
            <div style="padding:12px 16px;overflow-y:auto;flex:1;">${rowsHtml}</div>
        </div>`;
        document.body.appendChild(ov);
    } catch (err) {
        showMsg("Could not load joined members: " + err.message, "Error");
    }
}

function bhvVipPayBadge(v) {
    if (!v || typeof v !== "object") return "";
    if (v.refund_status) {
        const rs = String(v.refund_status).trim().toUpperCase();
        const txt = rs === "SUCCESS" ? "REFUNDED" : ("REFUND " + rs);
        const bg = rs === "SUCCESS" ? "#e2e8f0" : (["FAILED","CANCELLED","NEEDS_REVIEW"].includes(rs) ? "#fee2e2" : "#fef3c7");
        const fg = rs === "SUCCESS" ? "#0f172a" : (["FAILED","CANCELLED","NEEDS_REVIEW"].includes(rs) ? "#991b1b" : "#92400e");
        const bd = rs === "SUCCESS" ? "#cbd5e1" : (["FAILED","CANCELLED","NEEDS_REVIEW"].includes(rs) ? "#fca5a5" : "#fde68a");
        return `<span style="display:inline-block;margin:3px 0;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:800;background:${bg};color:${fg};border:1px solid ${bd};">${escapeHtml(txt)}</span>`;
    }
    const paidAmt = Number(v.amount_paid || 0);
    if (v.camp_mode_applied === true && paidAmt === 0) {
        return `<span style="display:inline-block;margin:3px 0;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:800;background:#e0f2fe;color:#075985;border:1px solid #7dd3fc;">CAMP FREE</span>`;
    }
    const st = String(v.payment_status || "").trim().toUpperCase();
    const modeTxt = (String(v.payment_mode_label || "") + " " + String(v.payment_mode || "") + " " + String(v.payment_id || "")).toLowerCase();
    const isPaid = ["PAID", "COMPLETE", "COMPLETED", "VERIFIED"].includes(st) ||
        (!st && String(v.status || "").toLowerCase() === "active" && /cashfree|online|direct_admin|admin-grant/.test(modeTxt));
    if (isPaid) {
        return `<span style="display:inline-block;margin:3px 0;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:800;background:#dcfce7;color:#166534;border:1px solid #86efac;">PAID</span>`;
    }
    return `<span style="display:inline-block;margin:3px 0;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:800;background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;">DUE</span>`;
}

// =======================================================
// COLLECTOR / ADMIN VIP PAY DUE MODAL (NOTE + CASH/UPI + CASHFREE ONLINE PAY)
// =======================================================
let bhvStaffVipCtx = { uid: "", orderId: "", amount: 0, patientName: "" };
let bhvStaffVipBusy = false;

async function openStaffVipCollectModal(targetUid, orderId) {
    if (!canManageSampleCollection()) {
        return showMsg("You do not have permission to collect VIP payments.", "Access Denied");
    }
    const uid = String(targetUid || "").trim();
    if (!uid) return showMsg("Patient UID not found for this booking.", "Error");

    bhvStaffVipCtx = { uid, orderId: String(orderId || ""), amount: 0, patientName: "" };

    let ov = document.getElementById("bhvStaffVipCollectOverlay");
    if (ov) ov.remove();
    ov = document.createElement("div");
    ov.id = "bhvStaffVipCollectOverlay";
    ov.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.68);z-index:99999;display:flex;align-items:center;justify-content:center;padding:14px;";
    ov.innerHTML = `
        <div style="background:#ffffff;width:100%;max-width:460px;max-height:90vh;border-radius:18px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 24px 55px rgba(0,0,0,0.32);">
            <div style="background:linear-gradient(135deg,#b45309,#d97706);color:#fff;padding:14px 16px;display:flex;justify-content:space-between;align-items:center;">
                <div>
                    <div style="font-size:15.5px;font-weight:900;"><i class="fas fa-crown"></i> VIP Membership — Pay Due</div>
                    <div style="font-size:11.5px;opacity:0.92;">Collect VIP Fee (Cash / UPI / Cashfree Online)</div>
                </div>
                <button type="button" onclick="document.getElementById('bhvStaffVipCollectOverlay')?.remove()" style="background:rgba(255,255,255,0.22);color:#fff;border:none;width:30px;height:30px;border-radius:50%;font-size:16px;cursor:pointer;font-weight:800;">&times;</button>
            </div>
            <div id="bhvStaffVipModalBody" style="padding:15px 16px;overflow-y:auto;font-size:13px;color:#1e293b;">
                <div style="text-align:center;padding:24px;color:#64748b;font-weight:700;">Loading VIP details from server...</div>
            </div>
        </div>`;
    document.body.appendChild(ov);

    try {
        const info = await bhavyaCallWalletOps({ action: "staff_get_pending_vip", targetUid: uid, orderId: bhvStaffVipCtx.orderId });
        const body = document.getElementById("bhvStaffVipModalBody");
        if (!body) return;

        if (!info || !info.ok || !info.found) {
            body.innerHTML = `<div style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:12px;border-radius:10px;font-weight:700;">No pending VIP membership application was found for this patient.</div>`;
            return;
        }

        bhvStaffVipCtx.amount = Number(info.amountPaid || 0);
        bhvStaffVipCtx.patientName = String(info.patientName || "Patient");

        const st = String(info.status || "").toLowerCase();
        const paySt = String(info.paymentStatus || "DUE").toUpperCase();
        const membersTxt = Array.isArray(info.members) && info.members.length ? info.members.join(", ") : bhvStaffVipCtx.patientName;

        if (st === "active" && paySt === "PAID") {
            body.innerHTML = `
                <div style="background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;padding:14px;border-radius:12px;font-weight:700;line-height:1.5;">
                    <div style="font-size:15px;font-weight:900;margin-bottom:4px;"><i class="fas fa-check-circle"></i> VIP Already PAID &amp; ACTIVE!</div>
                    <div>Patient: <b>${escapeHtml(bhvStaffVipCtx.patientName)}</b> (${info.memberCount}M)</div>
                    <div>Amount Paid: <b>₹${bhvStaffVipCtx.amount.toLocaleString("en-IN")}</b></div>
                    ${info.collectedBy ? `<div>Collected / Approved By: <b>${escapeHtml(info.collectedBy)}</b></div>` : ""}
                </div>`;
            return;
        }

        const lockWarn = info.paymentLock
            ? `<div style="background:#fef3c7;border:1px solid #fcd34d;color:#92400e;padding:9px 11px;border-radius:10px;font-size:12px;font-weight:700;margin-bottom:10px;"><i class="fas fa-clock"></i> An online Cashfree payment session is open. Click <b>Check Online Pay Status</b> first before collecting Cash/UPI.</div>`
            : "";

        body.innerHTML = `
            <div style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;padding:10px 12px;border-radius:10px;font-size:12px;font-weight:700;line-height:1.45;margin-bottom:12px;">
                <i class="fas fa-exclamation-triangle"></i> <b>Note:</b> This patient booked at <b>VIP Member Rates</b> while their VIP Membership request is pending. Collect the VIP fee below to mark <b>PAID</b> &amp; activate 6-Month VIP immediately.
            </div>
            ${lockWarn}
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:11px 13px;margin-bottom:13px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;">
                    <div style="font-weight:900;font-size:14.5px;color:#0f172a;">${escapeHtml(bhvStaffVipCtx.patientName)} <span style="font-size:11px;background:#e0f2fe;color:#0369a1;padding:2px 7px;border-radius:999px;">${info.memberCount}M</span></div>
                    <div style="font-size:18px;font-weight:900;color:#dc2626;">₹${bhvStaffVipCtx.amount.toLocaleString("en-IN")} <span style="font-size:10.5px;background:#fee2e2;color:#991b1b;padding:2px 6px;border-radius:6px;">DUE</span></div>
                </div>
                <div style="font-size:12px;color:#475569;"><b>Members:</b> ${escapeHtml(membersTxt)}</div>
                <div style="font-size:11.5px;color:#64748b;margin-top:3px;">Selected Mode: <b>${escapeHtml(info.paymentModeLabel || "Pay at Center / Collection")}</b></div>
            </div>

            <!-- 1. ONLINE PAY (CASHFREE) -->
            <div style="background:#f0fdfa;border:1.5px solid #99f6e4;border-radius:12px;padding:12px;margin-bottom:12px;">
                <div style="font-size:12.5px;font-weight:900;color:#0f766e;margin-bottom:8px;"><i class="fas fa-qrcode"></i> Option 1: Online Payment (Cashfree UPI QR / Card)</div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" id="btnStaffVipOnlinePay" onclick="bhvStartStaffVipOnlinePay()" style="flex:1.5;background:linear-gradient(135deg,#0f766e,#0d9488);color:#fff;border:none;padding:10px 12px;border-radius:10px;font-weight:800;font-size:12.5px;cursor:pointer;">
                        <i class="fas fa-credit-card"></i> Online Pay Now (Cashfree)
                    </button>
                    <button type="button" onclick="bhvCheckStaffVipOnlineStatus()" style="flex:1;background:#ffffff;color:#0f766e;border:1.5px solid #5eead4;padding:10px 10px;border-radius:10px;font-weight:800;font-size:12px;cursor:pointer;">
                        <i class="fas fa-sync-alt"></i> Check Status
                    </button>
                </div>
            </div>

            <!-- 2. CASH / DIRECT UPI RECEIVED -->
            <div style="background:#f8fafc;border:1.5px solid #cbd5e1;border-radius:12px;padding:12px;">
                <div style="font-size:12.5px;font-weight:900;color:#0f172a;margin-bottom:8px;"><i class="fas fa-hand-holding-usd"></i> Option 2: Cash / Direct UPI Collected</div>
                <label style="display:block;font-size:11.5px;font-weight:800;color:#334155;margin-bottom:4px;">Payment Mode</label>
                <select id="bhvStaffVipMethod" style="width:100%;padding:9px 10px;border:1px solid #cbd5e1;border-radius:9px;font-size:13px;font-weight:700;margin-bottom:8px;background:#fff;">
                    <option value="Cash">Cash Received (Home / Center)</option>
                    <option value="UPI">UPI Received (Official QR)</option>
                </select>
                <label style="display:block;font-size:11.5px;font-weight:800;color:#334155;margin-bottom:4px;">Collection Note / UTR (Optional)</label>
                <input type="text" id="bhvStaffVipNote" placeholder="e.g. Cash collected at doorstep / UPI ref" style="width:100%;padding:9px 10px;border:1px solid #cbd5e1;border-radius:9px;font-size:12.5px;margin-bottom:10px;box-sizing:border-box;">
                <button type="button" id="btnStaffVipManualPay" onclick="bhvSubmitStaffVipManualPay()" style="width:100%;background:linear-gradient(135deg,#059669,#047857);color:#fff;border:none;padding:11px;border-radius:10px;font-weight:800;font-size:13px;cursor:pointer;">
                    <i class="fas fa-check-circle"></i> Mark VIP Paid &amp; Activate (6 Months)
                </button>
            </div>
        `;
    } catch (err) {
        const body = document.getElementById("bhvStaffVipModalBody");
        if (body) body.innerHTML = `<div style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:12px;border-radius:10px;font-weight:700;">Error: ${escapeHtml(err.message || "Could not load VIP details.")}</div>`;
    }
}

async function bhvSubmitStaffVipManualPay() {
    if (bhvStaffVipBusy || !bhvStaffVipCtx.uid) return;
    const method = document.getElementById("bhvStaffVipMethod")?.value || "Cash";
    const note = String(document.getElementById("bhvStaffVipNote")?.value || "").trim();
    const okGo = confirm(
        `Confirm VIP Membership Payment?\n\nPatient: ${bhvStaffVipCtx.patientName}\nVIP Amount: ₹${bhvStaffVipCtx.amount.toLocaleString("en-IN")}\nMode: ${method}\n\nVIP will turn PAID & ACTIVE (6 Months) immediately.`
    );
    if (!okGo) return;

    const btn = document.getElementById("btnStaffVipManualPay");
    bhvStaffVipBusy = true;
    if (btn) { btn.disabled = true; btn.innerText = "Activating VIP..."; }
    try {
        const res = await bhavyaCallWalletOps({
            action: "staff_collect_vip_payment",
            targetUid: bhvStaffVipCtx.uid,
            orderId: bhvStaffVipCtx.orderId,
            method,
            note,
            staffName: (currentStaff && (currentStaff.name || currentStaff.email)) || "Staff"
        });
        if (!res || !res.ok) throw new Error(res?.message || res?.error || "Could not complete VIP payment.");

        let msg = `VIP PAID (${method}) & Activated (6M)!`;
        if (res.commissionCredited && Number(res.commissionAmount || 0) > 0) {
            msg += ` | 5% Commission ₹${res.commissionAmount} credited!`;
        }
        showAdminToast(msg, "success");

        if (typeof queuePushNotification === "function") {
            queuePushNotification({
                uid: bhvStaffVipCtx.uid,
                mobile: res.patientMobile || "",
                title: "👑 Bhavya VIP Membership Activated!",
                body: `Your 6-Month VIP Membership (₹${res.amountPaid}) is now PAID & ACTIVE.`,
                url: "/patient_dashboard/patient_dashboard.html",
                type: "vip"
            });
            if (res.commissionCredited && res.referrerUid && Number(res.commissionAmount || 0) > 0) {
                const refPat = Array.isArray(allPatients) ? allPatients.find(p => p.uid === res.referrerUid) : null;
                queuePushNotification({
                    uid: res.referrerUid,
                    mobile: (refPat && (refPat.mobile || refPat.mobile_number)) || "",
                    title: `₹${res.commissionAmount} VIP Referral Commission Credited!`,
                    body: "You earned 5% commission on a paid VIP Membership. Added to your Withdrawable Wallet.",
                    url: "/referral/share.html",
                    type: "wallet"
                });
            }
        }
        document.getElementById("bhvStaffVipCollectOverlay")?.remove();
    } catch (err) {
        showMsg(err.message || "VIP collection failed.", "VIP Payment Error");
    } finally {
        bhvStaffVipBusy = false;
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check-circle"></i> Mark VIP Paid &amp; Activate (6 Months)'; }
    }
}

async function bhvStartStaffVipOnlinePay() {
    if (bhvStaffVipBusy || !bhvStaffVipCtx.uid) return;
    if (typeof v8m12StaffApi !== "function" || typeof v8m12EnsureCashfreeSdk !== "function") {
        return showMsg("Cashfree Staff Pay module is not loaded on this page.", "Unavailable");
    }
    const btn = document.getElementById("btnStaffVipOnlinePay");
    bhvStaffVipBusy = true;
    if (btn) { btn.disabled = true; btn.innerText = "Verifying..."; }
    try {
        let rev = await v8m12StaffApi("/staff-pay-review", { kind: "vip_new", uid: bhvStaffVipCtx.uid });
        if (rev.state === "WAIT") {
            rev = await v8m12StaffApi("/staff-pay-review", { kind: "vip_new", uid: bhvStaffVipCtx.uid });
        }
        if (rev.state === "PAID") {
            showAdminToast("VIP Membership is already PAID & ACTIVE!", "success");
            document.getElementById("bhvStaffVipCollectOverlay")?.remove();
            return;
        }
        if (rev.state === "PENDING") {
            return await showMsg("Online payment is pending bank/UPI confirmation. Do NOT collect cash — click Check Status after 1 minute.", "Payment Pending");
        }
        if (rev.state !== "READY" || !Number(rev.amount)) {
            throw new Error("Server status: " + (rev.state || "HOLD"));
        }

        const okGo = confirm(
            `Open Cashfree Online Payment for VIP?\n\nPatient: ${bhvStaffVipCtx.patientName}\nVerified VIP Amount: ₹${Number(rev.amount).toLocaleString("en-IN")}\n\nOnce paid, VIP will turn PAID & ACTIVE automatically.`
        );
        if (!okGo) return;

        const CashfreeFn = await v8m12EnsureCashfreeSdk();
        const started = await v8m12StaffApi("/staff-pay-start", { kind: "vip_new", uid: bhvStaffVipCtx.uid, expected: Number(rev.amount) });
        if (started.state === "PAID") {
            showAdminToast("VIP Membership is already PAID & ACTIVE!", "success");
            document.getElementById("bhvStaffVipCollectOverlay")?.remove();
            return;
        }
        if (started.state !== "ACTIVE" || !started.session) {
            throw new Error("Could not start Cashfree session (" + (started.state || "HOLD") + ").");
        }

        const cf = CashfreeFn({ mode: "production" });
        await cf.checkout({ paymentSessionId: started.session, redirectTarget: "_modal" });

        showAdminToast("Checking live VIP payment confirmation...", "info");
        let lastState = "WAIT";
        for (let i = 0; i < 6; i++) {
            const st = await v8m12StaffApi("/staff-pay-status", { kind: "vip_new", uid: bhvStaffVipCtx.uid });
            lastState = st.state || "HOLD";
            if (lastState === "PAID") {
                showAdminToast("✅ VIP Online Payment Verified, Activated & Commission Triggered!", "success");
                await showMsg(`VIP Online Payment Confirmed!\n\nPatient: ${bhvStaffVipCtx.patientName}\nAmount Paid: ₹${Number(rev.amount).toLocaleString("en-IN")}\nStatus: PAID & ACTIVE (6 Months)`, "VIP Activated");
                document.getElementById("bhvStaffVipCollectOverlay")?.remove();
                return;
            }
            if (lastState === "WAIT" || lastState === "REFUND_REVIEW") break;
            await new Promise(r => setTimeout(r, 2000));
        }
        await showMsg(`Payment status: ${lastState}. If patient completed payment, click "Check Status" in 30 seconds.`, "Status Check");
    } catch (err) {
        showMsg(err.message || "Could not start VIP Online Payment.", "Cashfree VIP Error");
    } finally {
        bhvStaffVipBusy = false;
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-credit-card"></i> Online Pay Now (Cashfree)'; }
    }
}

async function bhvCheckStaffVipOnlineStatus() {
    if (bhvStaffVipBusy || !bhvStaffVipCtx.uid) return;
    if (typeof v8m12StaffApi !== "function") return;
    bhvStaffVipBusy = true;
    showAdminToast("Checking VIP online payment status...", "info");
    try {
        const st = await v8m12StaffApi("/staff-pay-status", { kind: "vip_new", uid: bhvStaffVipCtx.uid });
        const s = st.state || "HOLD";
        if (s === "PAID") {
            showAdminToast("✅ VIP Payment Confirmed PAID & ACTIVE!", "success");
            await showMsg("VIP payment is verified PAID via Cashfree and VIP is now ACTIVE (6 Months).", "VIP Confirmed");
            document.getElementById("bhvStaffVipCollectOverlay")?.remove();
        } else if (s === "WAIT") {
            await showMsg("No payment was received on the expired online session. Lock is cleared — you can retry Online Pay or collect Cash/UPI.", "Ready to Collect");
            openStaffVipCollectModal(bhvStaffVipCtx.uid, bhvStaffVipCtx.orderId);
        } else {
            await showMsg("Current online payment status: " + s, "VIP Status");
        }
    } catch (err) {
        showMsg(err.message || "Status check failed.", "Error");
    } finally {
        bhvStaffVipBusy = false;
    }
}


// =======================================================
// COMPACT SINGLE-LINE LAB REGISTER v2 (ALL STAFF & ADMIN)
// =======================================================
function bhvLocalYmd(dt) {
    if (!dt || isNaN(dt.getTime())) return "";
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function bhvFormatShortAge(b) {
    const rawDisp = String(b?.patient_age_display || "").trim();
    if (rawDisp) {
        const mY = rawDisp.match(/(\d+)\s*Yr/i);
        if (mY && Number(mY[1]) > 0) return `${mY[1]} Yr`;
        const mM = rawDisp.match(/(\d+)\s*Mo/i);
        if (mM && Number(mM[1]) > 0) return `${mM[1]} Mo`;
        const mD = rawDisp.match(/(\d+)\s*Day/i);
        if (mD && Number(mD[1]) > 0) return `${mD[1]} Day`;
        const numOnly = rawDisp.match(/^(\d+)\s*$/);
        if (numOnly && Number(numOnly[1]) > 0) return `${numOnly[1]} Yr`;
        return rawDisp.slice(0, 10);
    }
    const rawAge = String(b?.patient_age || "").trim();
    if (rawAge) {
        const mM = rawAge.match(/(\d+)\s*Mo/i);
        if (mM && Number(mM[1]) > 0) return `${mM[1]} Mo`;
        const mD = rawAge.match(/(\d+)\s*Day/i);
        if (mD && Number(mD[1]) > 0) return `${mD[1]} Day`;
        const num = rawAge.match(/\d+/);
        if (num && Number(num[0]) > 0) return `${num[0]} Yr`;
        return rawAge.slice(0, 10);
    }
    return "";
}

function bhvGetBookingTypeInfo(b) {
    if (typeof isCampBookingRecord === "function" && isCampBookingRecord(b)) {
        return { key: "camp", tab: "camp", label: "Camp", tabLabel: "Health Camp", cls: "lr-type-camp" };
    }
    if (typeof isDeskWalkinBookingRecord === "function" && isDeskWalkinBookingRecord(b)) {
        return { key: "walkin", tab: "walkin", label: "Walk", tabLabel: "Walk-in & Self", cls: "lr-type-walkin" };
    }
    return { key: "online", tab: "bookings", label: "Online", tabLabel: "Online Bookings", cls: "lr-type-online" };
}

function bhvGetCollectionTypeInfo(b) {
    const items = Array.isArray(b?.cart_items) ? b.cart_items : [];
    let hasHome = false, hasCenter = false, hasCampItem = false;
    items.forEach(it => {
        const f = String(it?.fulfillment || "").toLowerCase().trim();
        if (!f) return;
        if (f.includes("home")) hasHome = true;
        else if (f.includes("center") || f.includes("centre") || f.includes("visit") || f.includes("clinic")) hasCenter = true;
        else if (f.includes("camp")) hasCampItem = true;
    });
    if (hasHome && hasCenter) return { key: "mixed", label: "Home+Center", cls: "lr-col-mixed" };
    if (hasHome) return { key: "home", label: "Home", cls: "lr-col-home" };
    if (hasCenter) return { key: "center", label: "Center", cls: "lr-col-center" };
    if (hasCampItem) return { key: "camp", label: "Camp", cls: "lr-col-camp" };

    const raw = String(b?.fulfillment || b?.collection_type || b?.visit_type || "").toLowerCase().trim();
    if (raw) {
        if (raw === "mixed" || (raw.includes("home") && (raw.includes("center") || raw.includes("centre")))) {
            return { key: "mixed", label: "Home+Center", cls: "lr-col-mixed" };
        }
        if (raw.includes("home")) return { key: "home", label: "Home", cls: "lr-col-home" };
        if (raw.includes("center") || raw.includes("centre") || raw.includes("visit") || raw.includes("clinic") || raw.includes("desk")) {
            return { key: "center", label: "Center", cls: "lr-col-center" };
        }
        if (raw.includes("camp")) return { key: "camp", label: "Camp", cls: "lr-col-camp" };
    }

    if (typeof isCampBookingRecord === "function" && isCampBookingRecord(b)) {
        return { key: "camp", label: "Camp", cls: "lr-col-camp" };
    }
    if (typeof isDeskWalkinBookingRecord === "function" && isDeskWalkinBookingRecord(b)) {
        return { key: "center", label: "Center", cls: "lr-col-center" };
    }
    return { key: "na", label: "-", cls: "lr-col-na" };
}

function bhvGetShortStatusInfo(rawSt) {
    const s = String(rawSt || "Pending").toLowerCase().trim();
    if (s.includes("complete")) return { label: "Completed", cls: "lr-st-completed" };
    if (s.includes("sample") || s.includes("collect")) return { label: "Collected", cls: "lr-st-collected" };
    if (s.includes("confirm")) return { label: "Confirmed", cls: "lr-st-confirmed" };
    if (s.includes("cancel")) return { label: "Cancelled", cls: "lr-st-cancelled" };
    return { label: "Pending", cls: "lr-st-pending" };
}

function bhvFindBookingRowEl(panel, docId, orderId) {
    if (!panel) return null;
    const keys = Array.from(new Set([String(docId || "").trim(), String(orderId || "").trim()].filter(Boolean)));
    for (const k of keys) {
        const safeK = (typeof CSS !== "undefined" && CSS.escape) ? CSS.escape(k) : k.replace(/"/g, '\\"');
        const byAttr = panel.querySelector(`tr[data-doc-id="${safeK}"], tr[data-order-id="${safeK}"]`);
        if (byAttr) return byAttr;
    }
    const rows = Array.from(panel.querySelectorAll("tbody tr"));
    for (const r of rows) {
        if (r.querySelector(".empty-row-cell")) continue;
        const txt = r.innerText || "";
        const html = r.innerHTML || "";
        for (const k of keys) {
            const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const tokRe = new RegExp(`(^|[^A-Za-z0-9])${esc}([^A-Za-z0-9]|$)`);
            if (tokRe.test(txt) || html.includes(`'${k}'`) || html.includes(`"${k}"`)) {
                return r;
            }
        }
    }
    return null;
}

function bhvResetTargetTabFilters(targetTab) {
    if (targetTab === "bookings") {
        if (typeof resetBookingFilters === "function") {
            try { resetBookingFilters(); } catch (e) {}
        }
        const s = document.getElementById("bookingSearchInput"); if (s) s.value = "";
        const st = document.getElementById("bookingStatusFilter"); if (st) st.value = "ALL";
        const dt = document.getElementById("bookingDateFilter"); if (dt) dt.value = "";
        const hc = document.getElementById("bookingHcFilter"); if (hc) hc.value = "ALL";
    }
    const panel = document.getElementById(`panel-${targetTab}`);
    if (panel) {
        panel.querySelectorAll('.toolbar input[type="text"], .toolbar input[type="search"], .toolbar input[type="date"], .mob-f-search-box input').forEach(el => {
            el.value = "";
        });
        panel.querySelectorAll('.toolbar select').forEach(sel => {
            const allOpt = Array.from(sel.options).find(o => String(o.value).toUpperCase() === "ALL" || o.value === "");
            if (allOpt) sel.value = allOpt.value;
        });
        panel.querySelectorAll('.mob-chip').forEach(chip => {
            chip.classList.toggle("active", String(chip.getAttribute("data-val") || "").toUpperCase() === "ALL");
        });
        const clrBtn = document.getElementById(`mobSearchClr_${targetTab}`);
        if (clrBtn) clrBtn.style.display = "none";
    }
    if (typeof resetMobExtraState === "function") {
        try { resetMobExtraState(targetTab); } catch (e) {}
    }
    if (targetTab === "bookings" && typeof renderBookingsTable === "function") renderBookingsTable();
    else if (targetTab === "walkin" && typeof renderWalkinBookingsTable === "function") renderWalkinBookingsTable();
    else if (targetTab === "camp" && typeof renderCampBookingsTable === "function") renderCampBookingsTable();
}

function bhvPulseRow(row) {
    document.querySelectorAll("tr.bhv-jump-highlight").forEach(el => el.classList.remove("bhv-jump-highlight"));
    row.classList.add("bhv-jump-highlight");
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => row.classList.remove("bhv-jump-highlight"), 3500);
}

window.jumpToBookingFromRegister = async function (docId, orderId, srcKey) {
    const targetTab = srcKey === "camp" ? "camp" : (srcKey === "walkin" ? "walkin" : "bookings");
    if (typeof hasTabAccess === "function" && !hasTabAccess(targetTab)) {
        if (typeof showAdminToast === "function") {
            showAdminToast("Your role does not have permission to open that booking tab.", "error");
        }
        return;
    }

    switchMainTab(targetTab);
    bhvResetTargetTabFilters(targetTab);

    const panel = document.getElementById(`panel-${targetTab}`);
    const tryLocate = () => bhvFindBookingRowEl(panel, docId, orderId);

    setTimeout(async () => {
        let row = tryLocate();
        if (row) {
            bhvPulseRow(row);
            return;
        }
        // Fallback 1: narrow via tab search box if pagination or JS state hid it
        const q = String(orderId || docId || "").trim();
        const searchEl = panel?.querySelector('.toolbar input[type="text"], .toolbar input[type="search"]');
        if (searchEl && q) {
            searchEl.value = q;
            searchEl.dispatchEvent(new Event("input", { bubbles: true }));
            searchEl.dispatchEvent(new Event("keyup", { bubbles: true }));
            if (targetTab === "bookings" && typeof renderBookingsTable === "function") renderBookingsTable();
            else if (targetTab === "walkin" && typeof renderWalkinBookingsTable === "function") renderWalkinBookingsTable();
            else if (targetTab === "camp" && typeof renderCampBookingsTable === "function") renderCampBookingsTable();
            row = tryLocate();
            if (row) {
                bhvPulseRow(row);
                return;
            }
        }
        // Fallback 2: load full history once if older than 45 days
        if (typeof adminAllHistoryLoaded !== "undefined" && !adminAllHistoryLoaded && typeof loadAllBookingHistory === "function") {
            await loadAllBookingHistory();
            if (searchEl) searchEl.value = "";
            bhvResetTargetTabFilters(targetTab);
            row = tryLocate();
            if (row) {
                bhvPulseRow(row);
                return;
            }
        }
        if (typeof showAdminToast === "function") {
            showAdminToast(`Could not locate booking #${q} in tab.`, "info");
        }
    }, 90);
};

window.setLabRegisterQuickDate = function (mode) {
    const inp = document.getElementById("regDateFilter");
    const bToday = document.getElementById("regBtnToday");
    const bYest = document.getElementById("regBtnYest");
    const bAll = document.getElementById("regBtnAll");
    [bToday, bYest, bAll].forEach(x => x && x.classList.remove("active"));

    if (mode === "today") {
        if (inp) inp.value = bhvLocalYmd(new Date());
        if (bToday) bToday.classList.add("active");
    } else if (mode === "yesterday") {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        if (inp) inp.value = bhvLocalYmd(d);
        if (bYest) bYest.classList.add("active");
    } else {
        if (inp) inp.value = "";
        if (bAll) bAll.classList.add("active");
    }
    renderLabRegisterTable();
};

window.onLabRegisterDateChange = function () {
    const val = String(document.getElementById("regDateFilter")?.value || "").trim();
    const todayStr = bhvLocalYmd(new Date());
    const yest = new Date(); yest.setDate(yest.getDate() - 1);
    const yestStr = bhvLocalYmd(yest);
    const bToday = document.getElementById("regBtnToday");
    const bYest = document.getElementById("regBtnYest");
    const bAll = document.getElementById("regBtnAll");
    if (bToday) bToday.classList.toggle("active", val === todayStr);
    if (bYest) bYest.classList.toggle("active", val === yestStr);
    if (bAll) bAll.classList.toggle("active", !val);
    renderLabRegisterTable();
};

window.renderLabRegisterTable = function () {
    const tbody = document.getElementById("labRegisterBody");
    const countEl = document.getElementById("regCountInfo");
    const badgeEl = document.getElementById("registerCountBadge");
    const histBtn = document.getElementById("regLoadHistoryBtn");
    if (!tbody) return;

    if (histBtn) histBtn.style.display = adminAllHistoryLoaded ? "none" : "inline-flex";

    const dateFilter = String(document.getElementById("regDateFilter")?.value || "").trim();
    const typeFilter = String(document.getElementById("regTypeFilter")?.value || "ALL").toLowerCase();

    const rows = allBookings.filter(b => {
        const tInfo = bhvGetBookingTypeInfo(b);
        if (typeFilter !== "all" && tInfo.key !== typeFilter) return false;
        if (dateFilter) {
            const cDate = String(b.collection_date || "").slice(0, 10);
            const createdDate = b.tsMillis ? bhvLocalYmd(new Date(b.tsMillis)) : "";
            if (cDate !== dateFilter && createdDate !== dateFilter) return false;
        }
        return true;
    });

    if (countEl) countEl.innerText = `${rows.length} ${rows.length === 1 ? "Entry" : "Entries"}`;
    if (badgeEl) {
        badgeEl.innerText = allBookings.length;
        badgeEl.style.display = allBookings.length > 0 ? "inline-block" : "none";
    }

    if (rows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:#64748b; font-weight:600;">No entries found for selected date.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows.map(b => {
        const name = escapeHtml(b.patient_name || "Patient");
        const ageStr = bhvFormatShortAge(b);
        const ageHtml = ageStr ? `<span class="lr-age-inline">(${escapeHtml(ageStr)})</span>` : "";
        const docId = String(b.docId || b.order_id || "");
        const orderId = String(b.order_id || b.docId || "");
        const tInfo = bhvGetBookingTypeInfo(b);
        const colInfo = bhvGetCollectionTypeInfo(b);
        const rate = Math.round(Number(b.final_total || 0));
        const isPaid = String(b.payment_status || "DUE").toUpperCase() === "PAID";
        const payCls = isPaid ? "lr-pay-paid" : "lr-pay-due";
        const payTxt = isPaid ? "PAID" : "DUE";
        const stInfo = bhvGetShortStatusInfo(b.status);
        return `<tr>
            <td><button type="button" class="lr-name-link" data-doc-id="${escapeHtml(docId)}" data-order-id="${escapeHtml(orderId)}" data-src="${tInfo.key}" onclick="jumpToBookingFromRegister(this.dataset.docId, this.dataset.orderId, this.dataset.src)" title="Open #${escapeHtml(orderId)} in ${tInfo.tabLabel}"><span class="lr-name-txt">${name}</span>${ageHtml}</button></td>
            <td><span class="lr-pill ${tInfo.cls}">${tInfo.label}</span></td>
            <td><span class="lr-pill ${colInfo.cls}">${colInfo.label}</span></td>
            <td class="lr-rate">₹${rate}</td>
            <td><span class="lr-pill ${payCls}">${payTxt}</span></td>
            <td><span class="lr-pill ${stInfo.cls}">${stInfo.label}</span></td>
        </tr>`;
    }).join("");
};


// =======================================================
// BATCH 2: PARTNER MILESTONE REWARDS & BANNER VERIFICATION (SUPER ADMIN)
// =======================================================
const BHV_DEFAULT_PR_RULES = [
    { reward_id: "PRW-00", title: "Banner Partner Starter Gift", unlock_type: "banner_verified", target_count: 0, min_order_amount: 0, reward_kind: "service_package", linked_service_id: "HP123", status: "active" },
    { reward_id: "PRW-10", title: "Level 1 Milestone Reward", unlock_type: "referral_count", target_count: 10, min_order_amount: 200, reward_kind: "service_package", linked_service_id: "HP934", status: "active" },
    { reward_id: "PRW-25", title: "Level 2 Milestone Reward", unlock_type: "referral_count", target_count: 25, min_order_amount: 200, reward_kind: "service_package", linked_service_id: "HP378", status: "active" },
    { reward_id: "PRW-50", title: "Free 6-Month VIP Plan (1 Member)", unlock_type: "referral_count", target_count: 50, min_order_amount: 200, reward_kind: "vip_plan_1m", linked_service_id: "", status: "active" },
    { reward_id: "PRW-100", title: "Free 6-Month Family VIP (2 Members)", unlock_type: "referral_count", target_count: 100, min_order_amount: 200, reward_kind: "vip_plan_2m", linked_service_id: "", status: "active" }
];
let bhvPrSettingsLoaded = false;

(function wrapWithdrawSubTabForRewards() {
    const origFn = window.switchWithdrawSubTab || (typeof switchWithdrawSubTab === "function" ? switchWithdrawSubTab : null);
    window.switchWithdrawSubTab = function (sub) {
        const panel = document.getElementById("panel-withdrawals");
        const rewPanel = document.getElementById("subpanel-rewards");
        const rewBtn = document.getElementById("subtab-rewards");
        const kycBtn = document.getElementById("subtab-kyc");
        const payBtn = document.getElementById("subtab-payouts");
        const tblCard = panel ? panel.querySelector(":scope > .table-card") : null;
        const tbar = panel ? panel.querySelector(":scope > .toolbar") : null;

        if (sub === "rewards") {
            if (kycBtn) kycBtn.classList.remove("active");
            if (payBtn) payBtn.classList.remove("active");
            if (rewBtn) rewBtn.classList.add("active");
            if (tblCard) tblCard.style.display = "none";
            if (tbar) tbar.style.display = "none";
            if (rewPanel) rewPanel.style.display = "block";
            loadPartnerRewardsSettingsUI();
            loadAdminPartnerRewardsSummary();
            return;
        }
        if (rewBtn) rewBtn.classList.remove("active");
        if (rewPanel) rewPanel.style.display = "none";
        if (tblCard) tblCard.style.display = "block";
        if (tbar) tbar.style.display = "flex";
        if (typeof origFn === "function") origFn(sub);
    };
})();

function bhvBuildPrRuleRowHtml(r) {
    const rid = escapeHtml(r.reward_id || "");
    const title = escapeHtml(r.title || "");
    const ut = String(r.unlock_type || "referral_count") === "banner_verified" ? "banner_verified" : "referral_count";
    const tgt = Number(r.target_count || 0);
    const minO = Number(r.min_order_amount || 0);
    const rk = String(r.reward_kind || "service_package");
    const sid = escapeHtml(r.linked_service_id || "");
    const st = String(r.status || "active") === "inactive" ? "inactive" : "active";
    const svcMatch = sid && Array.isArray(allCatalogServices)
        ? allCatalogServices.find(s => String(s.service_id || "").toUpperCase() === sid.toUpperCase())
        : null;
    const svcHint = svcMatch ? `<div style="font-size:10px;color:#059669;font-weight:700;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(svcMatch.service_name)}">${escapeHtml(svcMatch.service_name)}</div>` : "";
    return `<div class="pr-rule-row">
        <div><span class="pr-rule-lbl">ID</span><input type="text" class="pr-f-id" value="${rid}" placeholder="PRW-10" oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9_-]/g,'')"></div>
        <div><span class="pr-rule-lbl">Title</span><input type="text" class="pr-f-title" value="${title}" placeholder="Reward Title"></div>
        <div><span class="pr-rule-lbl">Unlock By</span><select class="pr-f-ut"><option value="banner_verified" ${ut==="banner_verified"?"selected":""}>Banner Verified</option><option value="referral_count" ${ut==="referral_count"?"selected":""}>Paid Referrals</option></select></div>
        <div><span class="pr-rule-lbl">Target</span><input type="number" class="pr-f-tgt" min="0" value="${tgt}"></div>
        <div><span class="pr-rule-lbl">Min Order ₹</span><input type="number" class="pr-f-min" min="0" value="${minO}"></div>
        <div><span class="pr-rule-lbl">Reward Kind</span><select class="pr-f-kind"><option value="service_package" ${rk==="service_package"?"selected":""}>Lab Package</option><option value="vip_plan_1m" ${rk==="vip_plan_1m"?"selected":""}>Free VIP (1M)</option><option value="vip_plan_2m" ${rk==="vip_plan_2m"?"selected":""}>Free VIP (2M)</option></select></div>
        <div><span class="pr-rule-lbl">Service ID</span><input type="text" class="pr-f-sid" value="${sid}" placeholder="HP123" oninput="this.value=this.value.toUpperCase().trim()">${svcHint}</div>
        <div><span class="pr-rule-lbl">Status</span><select class="pr-f-st"><option value="active" ${st==="active"?"selected":""}>Active</option><option value="inactive" ${st==="inactive"?"selected":""}>Inactive</option></select></div>
        <div><button type="button" class="btn-act btn-red" style="padding:6px 8px;margin:0;min-height:34px;" onclick="this.closest('.pr-rule-row').remove()" title="Remove"><i class="fas fa-trash"></i></button></div>
    </div>`;
}

window.addPartnerRewardRuleRow = function () {
    const body = document.getElementById("prRulesEditorBody");
    if (!body) return;
    body.insertAdjacentHTML("beforeend", bhvBuildPrRuleRowHtml({
        reward_id: "PRW-" + Math.floor(10 + Math.random() * 89),
        title: "New Milestone Reward",
        unlock_type: "referral_count",
        target_count: 15,
        min_order_amount: 200,
        reward_kind: "service_package",
        linked_service_id: "",
        status: "active"
    }));
};

window.loadPartnerRewardsSettingsUI = async function () {
    if (currentStaff.role !== "super_admin") return;
    const body = document.getElementById("prRulesEditorBody");
    const masterEl = document.getElementById("prMasterEnabled");
    if (!body) return;
    try {
        const snap = await db.collection("settings").doc("partner_rewards").get();
        let enabled = true;
        let rules = BHV_DEFAULT_PR_RULES;
        if (snap.exists) {
            const d = snap.data() || {};
            enabled = d.enabled !== false;
            if (Array.isArray(d.rules) && d.rules.length > 0) rules = d.rules;
        }
        if (masterEl) masterEl.checked = enabled;
        body.innerHTML = rules.map(bhvBuildPrRuleRowHtml).join("");
        bhvPrSettingsLoaded = true;
    } catch (err) {
        body.innerHTML = `<div style="color:#dc2626;font-size:12.5px;">Failed to load settings: ${escapeHtml(err.message)}</div>`;
    }
};

window.savePartnerRewardsSettings = async function () {
    if (currentStaff.role !== "super_admin") return;
    const btn = document.getElementById("btnSavePrSettings");
    const enabled = Boolean(document.getElementById("prMasterEnabled")?.checked);
    const rows = Array.from(document.querySelectorAll("#prRulesEditorBody .pr-rule-row"));
    const rules = [];
    const seen = new Set();
    for (const row of rows) {
        const rid = String(row.querySelector(".pr-f-id")?.value || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
        const title = String(row.querySelector(".pr-f-title")?.value || "").trim();
        const ut = String(row.querySelector(".pr-f-ut")?.value || "referral_count");
        const rawTgt = Math.max(0, Math.round(Number(row.querySelector(".pr-f-tgt")?.value || 0)));
        const minO = Math.max(0, Math.round(Number(row.querySelector(".pr-f-min")?.value || 0)));
        const rk = String(row.querySelector(".pr-f-kind")?.value || "service_package");
        const sid = rk === "service_package" ? String(row.querySelector(".pr-f-sid")?.value || "").trim().toUpperCase() : "";
        const st = String(row.querySelector(".pr-f-st")?.value || "active");
        if (!rid || !title) return showMsg("Each rule must have a Reward ID and Title.", "Invalid Rule");
        if (seen.has(rid)) return showMsg(`Duplicate Reward ID: ${rid}`, "Duplicate ID");
        if (ut === "referral_count" && rawTgt < 1) return showMsg(`${rid}: Paid Referrals target must be at least 1.`, "Invalid Target");
        if (rk === "service_package" && !sid) return showMsg(`${rid}: Enter a valid Service ID (e.g. HP123) for Lab Package reward.`, "Missing Service ID");
        seen.add(rid);
        rules.push({
            reward_id: rid, title, unlock_type: ut,
            target_count: ut === "banner_verified" ? 0 : rawTgt,
            min_order_amount: minO, reward_kind: rk, linked_service_id: sid, status: st
        });
    }
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...'; }
    try {
        await db.collection("settings").doc("partner_rewards").set({
            enabled,
            rules,
            updated_by: currentStaff.name || currentStaff.email || "Super Admin",
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        showAdminToast("Partner Milestone Rewards settings saved!", "success");
        loadPartnerRewardsSettingsUI();
    } catch (err) {
        showMsg("Could not save settings: " + err.message, "Error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-save"></i> Save Settings'; }
    }
};

window.loadAdminPartnerRewardsSummary = async function () {
    const tbody = document.getElementById("prPartnersSummaryBody");
    if (!tbody || currentStaff.role !== "super_admin") return;
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:18px; color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Loading partner progress...</td></tr>`;
    try {
        const res = await bhavyaCallWalletOps({ action: "admin_get_partner_rewards_summary" });
        const list = Array.isArray(res.partners) ? res.partners : [];
        if (list.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:18px; color:#64748b;">No KYC-approved partners found yet.</td></tr>`;
            return;
        }
        tbody.innerHTML = list.map(p => {
            const bPill = p.banner_verified
                ? `<span class="pr-banner-pill pr-b-ok">Verified</span>`
                : (p.banner_status === "rejected" ? `<span class="pr-banner-pill pr-b-rej">Rejected</span>` : `<span class="pr-banner-pill pr-b-pend">Pending</span>`);
            const mPill = p.gift_collection_mode === "home_approved"
                ? `<span class="pr-banner-pill pr-m-home">Home Approved</span>`
                : `<span class="pr-banner-pill pr-m-center">Center Only</span>`;
            const noteHtml = p.banner_admin_note ? `<div style="font-size:11px;color:#475569;margin-top:3px;">${escapeHtml(p.banner_admin_note)}</div>` : "";
            const claimsHtml = p.claimed_ids.length > 0
                ? p.claimed_ids.map(cid => `<span class="badge b-completed" style="margin:1px;">${escapeHtml(cid)}</span>`).join(" ")
                : `<span style="color:#64748b;font-size:12px;">None</span>`;
            const safeNote = escapeHtml(String(p.banner_admin_note || "").replace(/'/g, ""));
            return `<tr>
                <td data-label="Partner"><strong>${escapeHtml(p.full_name)}</strong><br><small style="color:#64748b;">${escapeHtml(p.user_id || p.uid.slice(0, 8))}${p.profession ? " • " + escapeHtml(p.profession) : ""}</small></td>
                <td data-label="Banner">${bPill}</td>
                <td data-label="Gift Collection">${mPill}${noteHtml}</td>
                <td data-label="Paid Referrals"><strong style="font-size:14px;color:#0f766e;">${Number(p.qualified_paid_referrals || 0)}</strong> <small style="color:#64748b;">/ ${Number(p.total_joined || 0)} joined</small></td>
                <td data-label="Claimed">${claimsHtml}</td>
                <td data-label="Action"><button type="button" class="btn-act btn-green" onclick="openBannerVerifyModal('${escapeHtml(p.uid)}','${escapeHtml(p.full_name)}','${escapeHtml(p.user_id || "")}','${escapeHtml(p.banner_status)}','${escapeHtml(p.gift_collection_mode)}','${safeNote}')"><i class="fas fa-award"></i> ${p.banner_verified ? "Edit" : "Verify Banner"}</button></td>
            </tr>`;
        }).join("");
    } catch (err) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:18px; color:#dc2626;">${escapeHtml(err.message)}</td></tr>`;
    }
};

window.openBannerVerifyModal = function (uid, name, userId, bannerStatus, collectionMode, note) {
    if (currentStaff.role !== "super_admin") return;
    document.getElementById("bvTargetUid").value = uid || "";
    document.getElementById("bvPartnerMeta").innerHTML = `<strong>Partner:</strong> ${escapeHtml(name || "Partner")} ${userId ? `(${escapeHtml(userId)})` : ""}`;
    document.getElementById("bvStatusSelect").value = ["verified", "pending", "rejected"].includes(bannerStatus) ? bannerStatus : "verified";
    document.getElementById("bvCollectionModeSelect").value = collectionMode === "home_approved" ? "home_approved" : "center_only";
    document.getElementById("bvAdminNoteInput").value = note || "";
    const m = document.getElementById("bannerVerifyModal");
    if (m) m.classList.add("active");
};

window.closeBannerVerifyModal = function () {
    const m = document.getElementById("bannerVerifyModal");
    if (m) m.classList.remove("active");
};

window.submitPartnerBannerVerification = async function () {
    const targetUid = String(document.getElementById("bvTargetUid")?.value || "").trim();
    const bannerStatus = String(document.getElementById("bvStatusSelect")?.value || "verified");
    const giftCollectionMode = String(document.getElementById("bvCollectionModeSelect")?.value || "center_only");
    const adminNote = String(document.getElementById("bvAdminNoteInput")?.value || "").trim();
    const btn = document.getElementById("btnSaveBannerVerify");
    if (!targetUid) return;
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...'; }
    try {
        await bhavyaCallWalletOps({
            action: "admin_set_partner_banner",
            targetUid,
            bannerStatus,
            giftCollectionMode,
            adminNote
        });
        closeBannerVerifyModal();
        showAdminToast("Banner status & Gift collection rule saved!", "success");
        loadAdminPartnerRewardsSummary();
    } catch (err) {
        showMsg("Could not save banner status: " + err.message, "Error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check-circle"></i> Save & Notify Partner'; }
    }
};


// =======================================================
// C3.2: SUPER ADMIN SECURITY, PAYMENT & REFUND ALERTS
// =======================================================
window.bhvCheckRefundFromAlert = async function (kind, target) {
    if (typeof window.v8m11CheckRefundStatus !== "function") return;
    await window.v8m11CheckRefundStatus(kind, target);
    setTimeout(() => { if (typeof window.loadAdminSecurityAlerts === "function") window.loadAdminSecurityAlerts(); }, 400);
};

window.loadAdminSecurityAlerts = async function () {
    if (currentStaff.role !== "super_admin") return;
    const sumEl = document.getElementById("secAlertsSummaryBar");
    const wrapEl = document.getElementById("secAlertsTableWrap");
    const btn = document.getElementById("btnRefreshSecAlerts");
    if (!sumEl || !wrapEl) return;

    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Scanning...'; }
    try {
        const res = await bhavyaCallWalletOps({ action: "admin_get_security_alerts" });
        const s = res.summary || {};
        const kpi = (lbl, val, bad) => `<div style="background:#fff;border:1px solid ${bad && val > 0 ? "#fca5a5" : "#e2e8f0"};border-radius:10px;padding:9px 11px;">
            <div style="font-size:10.5px;font-weight:800;color:#64748b;text-transform:uppercase;">${escapeHtml(lbl)}</div>
            <div style="font-size:20px;font-weight:900;color:${bad && val > 0 ? "#b91c1c" : "#0f172a"};">${Number(val || 0)}</div>
        </div>`;
        sumEl.innerHTML =
            kpi("Expired Locks", s.expired_locks, true) +
            kpi("Active Locks", s.active_locks, false) +
            kpi("Refund Issues", s.pending_or_issue_refunds, true) +
            kpi("Late Pay Review", s.late_success_reviews, true) +
            kpi("Comm. Reviews", s.open_commission_reviews, true) +
            kpi("Wallet Mismatch", s.wallet_anomalies, true);

        const alerts = Array.isArray(res.alerts) ? res.alerts : [];
        if (alerts.length === 0) {
            wrapEl.innerHTML = `<div style="font-size:12.5px;font-weight:700;color:#065f46;background:#ecfdf5;border:1px solid #86efac;padding:12px;border-radius:10px;"><i class="fas fa-check-circle"></i> All clear — no active payment locks, refund discrepancies, commission reviews or wallet anomalies found.</div>`;
            return;
        }
        const rows = alerts.map(a => {
            const bg = a.severity === "HIGH" ? "#fee2e2" : (a.severity === "WARN" ? "#fef3c7" : "#e0f2fe");
            const fg = a.severity === "HIGH" ? "#991b1b" : (a.severity === "WARN" ? "#92400e" : "#0369a1");
            const act = a.can_check_refund
                ? `<button type="button" class="btn-act btn-amber" style="margin:0;padding:5px 9px;font-size:11px;" onclick="bhvCheckRefundFromAlert('${escapeHtml(a.kind)}','${escapeHtml(a.target)}')"><i class="fas fa-sync-alt"></i> Check Cashfree</button>`
                : `<span style="font-size:11px;color:#64748b;">Manual Review</span>`;
            return `<tr>
                <td data-label="Severity"><span style="display:inline-block;padding:2px 7px;border-radius:6px;font-size:10.5px;font-weight:800;background:${bg};color:${fg};">${escapeHtml(a.severity)}</span></td>
                <td data-label="Category"><strong>${escapeHtml(a.category)}</strong><br><small style="color:#64748b;">${escapeHtml(a.kind)}</small></td>
                <td data-label="Target"><code>${escapeHtml(a.target)}</code></td>
                <td data-label="Status"><b>${escapeHtml(a.status)}</b>${a.amount ? ` &bull; ₹${Number(a.amount).toLocaleString("en-IN")}` : ""}</td>
                <td data-label="Detail" style="font-size:12px;color:#334155;">${escapeHtml(a.detail || "")}</td>
                <td data-label="Action">${act}</td>
            </tr>`;
        }).join("");
        const truncNote = Object.entries(res.truncated || {}).filter(([, v]) => v).map(([k]) => k).join(", ");
        wrapEl.innerHTML = `<table class="responsive-table" style="min-width:600px;background:#fff;border-radius:10px;overflow:hidden;">
            <thead><tr><th>Level</th><th>Alert</th><th>Target</th><th>Status / Amt</th><th>Note</th><th>Action</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>${truncNote ? `<div style="font-size:11px;color:#92400e;margin-top:6px;">Scan cap reached on: ${escapeHtml(truncNote)}</div>` : ""}`;
    } catch (err) {
        wrapEl.innerHTML = `<div style="color:#dc2626;font-size:12.5px;padding:10px;background:#fff;border:1px solid #fecaca;border-radius:10px;">${escapeHtml(err.message || "Could not load alerts.")}</div>`;
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-sync-alt"></i> Scan Alerts'; }
    }
};


// =======================================================
// WALK-IN / CAMP ENTRY: SAMPLE STATUS (COLLECTED / NOT COLLECTED) & DEFAULT DUE
// =======================================================
function wkResolveNewBookingSampleState(isNormalOnline, sampleSelVal, rawCollector, staffInfo, serverTsVal, sanitizeFn) {
    const pickedCollected = !isNormalOnline && String(sampleSelVal || "").trim() === "COLLECTED";
    if (!pickedCollected) {
        return {
            pickedCollected: false,
            initialStatus: "Confirmed",
            sample_collected_by: "",
            extraFields: {}
        };
    }
    const rawCol = String(rawCollector || "").trim();
    const staffRole = String((staffInfo && staffInfo.role) || "").trim();
    const staffName = String((staffInfo && staffInfo.name) || "").trim();
    const staffEmail = String((staffInfo && staffInfo.email) || "").trim();
    const fallbackCol = staffRole === "phlebo_staff" ? staffName : "";
    const pickName = rawCol || fallbackCol;
    const safeCol = pickName
        ? (typeof sanitizeFn === "function" ? sanitizeFn(pickName) : pickName)
        : "";
    return {
        pickedCollected: true,
        initialStatus: "Sample Collected",
        sample_collected_by: safeCol,
        extraFields: {
            sample_marked_by: staffEmail,
            sample_marked_by_name: staffName || staffEmail,
            sample_collected_at: serverTsVal
        }
    };
}

window.syncWalkinSampleStatusUI = function () {
    const src = String(document.getElementById("wkSource")?.value || "walkin").trim();
    const isWkOrCamp = (src === "walkin" || src === "camp");
    const wrap = document.getElementById("wkSampleStatusWrap");
    const sel = document.getElementById("wkSampleStatus");
    const colWrap = document.getElementById("wkCollectorNameWrap");
    const hint = document.getElementById("wkSampleStatusHint");
    if (wrap) wrap.style.display = isWkOrCamp ? "block" : "none";
    if (!isWkOrCamp) {
        if (sel) sel.value = "NOT_COLLECTED";
        if (colWrap) colWrap.style.display = "none";
        return;
    }
    const isCol = !!(sel && sel.value === "COLLECTED");
    if (wrap) {
        wrap.style.background = isCol ? "#ecfdf5" : "#f8fafc";
        wrap.style.borderColor = isCol ? "#34d399" : "#cbd5e1";
    }
    if (colWrap) colWrap.style.display = isCol ? "block" : "none";
    if (hint) {
        hint.innerHTML = isCol
            ? 'Saves immediately as <b>Sample Collected</b> (starts the 48-hour same-sample window).'
            : 'Saves as <b>Confirmed</b> only (sample not collected yet).';
    }
};

(function hookWalkinSampleStatusWrappers() {
    ["syncWalkinModePillsUI", "onWalkinSourceOrModeChanged", "setWalkinModePill", "applyWalkinModalSourceLock"].forEach(fnName => {
        if (typeof window[fnName] === "function" && !window[fnName].__bhvWkSampleWrap) {
            const orig = window[fnName];
            const wrapped = function () {
                const r = orig.apply(this, arguments);
                if (typeof window.syncWalkinSampleStatusUI === "function") window.syncWalkinSampleStatusUI();
                return r;
            };
            wrapped.__bhvWkSampleWrap = true;
            window[fnName] = wrapped;
        }
    });
    if (!window.__bhvWkSampleChangeBound) {
        window.__bhvWkSampleChangeBound = true;
        document.addEventListener("change", (e) => {
            if (!e.target) return;
            if (e.target.id === "wkSource" || e.target.id === "wkSampleStatus") {
                if (typeof window.syncWalkinSampleStatusUI === "function") window.syncWalkinSampleStatusUI();
            }
        });
    }
})();


// =======================================================
// 5% CAMP COMMISSION (PARTNER ON/OFF TOGGLE + PER-PATIENT APPROVAL)
// =======================================================
window.togglePartnerCampComm = async function (uid, enable, partnerName) {
    if (currentStaff.role !== "super_admin") {
        return showMsg("Only Super Admin can change Camp Commission settings.", "Access Denied");
    }
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) return;
    const actionTxt = enable ? "ON (5%)" : "OFF (0%)";
    if (!confirm(`Turn Camp Commission ${actionTxt} for ${partnerName || "this partner"}?`)) return;
    try {
        const payload = {
            camp_comm_enabled: !!enable,
            camp_comm_rate: 5,
            camp_comm_updated_by: currentStaff.email || "Super Admin",
            camp_comm_updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };
        await Promise.all([
            db.collection("withdrawal_kyc").doc(cleanUid).set(payload, { merge: true }),
            db.collection("patients").doc(cleanUid).set(payload, { merge: true })
        ]);
        showAdminToast(`Camp 5% Commission turned ${enable ? "ON" : "OFF"} for ${partnerName || "Partner"}!`, "success");
        if (typeof populateCampPartnerDropdown === "function") populateCampPartnerDropdown();
    } catch (err) {
        showMsg("Could not update Camp Commission toggle: " + err.message, "Error");
    }
};

window.approveCampOrderCommission = async function (orderId, partnerUid, partnerName, estAmt) {
    if (currentStaff.role !== "super_admin") {
        return showMsg("Only Super Admin can approve camp commissions.", "Access Denied");
    }
    if (!confirm(`Approve 5% Camp Commission (₹${estAmt}) for Order #${orderId} to ${partnerName || "Partner"}'s Withdrawable Wallet?`)) return;
    try {
        const res = await bhavyaCallWalletOps({
            action: "approve_camp_commission",
            orderId,
            partnerUid
        });
        if (res && res.alreadyCredited) {
            showAdminToast(`Camp commission already credited earlier (₹${res.amount || estAmt}).`, "info");
        } else if (res && res.credited) {
            showAdminToast(`✅ ₹${res.amount} (5%) credited to ${partnerName || "Partner"}'s Withdrawable Wallet!`, "success");
        } else {
            showAdminToast(`Not credited: ${(res && res.reason) || "Check order eligibility."}`, "error");
        }
    } catch (err) {
        showMsg("Camp Commission Approval Failed: " + err.message, "Error");
    }
};

window.populateCampPartnerDropdown = function () {
    try {
    const wrap = document.getElementById("wkCampPartnerWrap");
    const sel = document.getElementById("wkCampPartnerSelect");
    const src = String(document.getElementById("wkSource")?.value || "walkin").trim();
    if (!wrap || !sel) return;
    if (src !== "camp") {
        wrap.style.display = "none";
        sel.value = "";
        return;
    }
    wrap.style.display = "block";
    const prev = sel.value;
    const list = (Array.isArray((typeof allKycProfiles !== 'undefined' && Array.isArray(allKycProfiles) ? allKycProfiles : [])) ? (typeof allKycProfiles !== 'undefined' && Array.isArray(allKycProfiles) ? allKycProfiles : []) : []).filter(r => {
        const st = String(r.status || "").toLowerCase();
        return (st === "approved" || st === "verified") && r.camp_comm_enabled === true;
    });
    sel.innerHTML = '<option value="">-- No Camp Partner (0% Commission) --</option>' +
        list.map(r => {
            const uid = escapeHtml(r.uid || r.docId || "");
            const nm = escapeHtml(r.full_name || r.fullName || "Partner");
            const mob = escapeHtml(r.mobile || r.phone || "");
            return `<option value="${uid}" data-name="${nm}">${nm}${mob ? " (" + mob + ")" : ""} — 5% ON</option>`;
        }).join("");
    if (prev && list.some(r => String(r.uid || r.docId) === prev)) sel.value = prev;
    } catch (err) { console.warn('populateCampPartnerDropdown:', err); }
};

(function hookCampPartnerDropdown() {
    document.addEventListener("change", (e) => {
        if (e.target && e.target.id === "wkSource") populateCampPartnerDropdown();
    });
    if (typeof window.syncWalkinSampleStatusUI === "function" && !window.syncWalkinSampleStatusUI.__bhvCampPartnerWrap) {
        const orig = window.syncWalkinSampleStatusUI;
        const wrapped = function () {
            let r;
            try { r = orig.apply(this, arguments); } catch (e) { console.warn("syncWalkinSampleStatusUI:", e); }
            try { if (typeof populateCampPartnerDropdown === "function") populateCampPartnerDropdown(); } catch (e) { console.warn("populateCampPartnerDropdown:", e); }
            return r;
        };
        wrapped.__bhvCampPartnerWrap = true;
        window.syncWalkinSampleStatusUI = wrapped;
    }
})();


// =======================================================
// ROLE-BASED STAFF PROMO CODES, STRICT CANCEL GUARD & EDIT PATIENT TEST/PACKAGE EDITOR
// =======================================================
function isPromoAllowedForStaffRole(promo, role) {
    const acc = String(promo?.staff_access || "public").toLowerCase().trim();
    const r = String(role || "").toLowerCase().trim();
    if (!acc || acc === "public") return true;
    if (r === "super_admin") return true;
    if (acc === "all_staff") return ["booking_staff", "phlebo_staff", "report_staff"].includes(r);
    if (acc === "booking_staff") return r === "booking_staff";
    if (acc === "phlebo_staff") return r === "phlebo_staff";
    return false;
}

function isPromoAllowedForCurrentStaff(promo) {
    return isPromoAllowedForStaffRole(promo, currentStaff && currentStaff.role);
}

function formatPromoAudienceBadge(p) {
    const acc = String(p?.staff_access || "public").toLowerCase().trim();
    const map = {
        public: { txt: "Public + Desk", bg: "#e0f2fe", fg: "#0369a1" },
        all_staff: { txt: "All Staff Only", bg: "#ede9fe", fg: "#5b21b6" },
        super_admin: { txt: "Super Admin Only", bg: "#fee2e2", fg: "#991b1b" },
        booking_staff: { txt: "Booking Staff Only", bg: "#fef3c7", fg: "#92400e" },
        phlebo_staff: { txt: "Sample Collector Only", bg: "#dcfce7", fg: "#166534" }
    };
    const meta = map[acc] || map.public;
    return ` <span class="badge" style="background:${meta.bg};color:${meta.fg};font-size:10px;margin-top:3px;">${meta.txt}</span>`;
}

window.renderWalkinStaffPromoChips = function () {
    const wrap = document.getElementById("wkStaffPromoChipsWrap");
    if (!wrap) return;
    const isCampSrc = String(document.getElementById("wkSource")?.value || "").toLowerCase() === "camp";
    const campNote = document.getElementById("wkPromoCampNote");
    const inputRow = document.getElementById("wkPromoInputRow");
    if (inputRow) inputRow.style.display = "flex";
    if (campNote) campNote.style.display = isCampSrc ? "block" : "none";

    const list = (Array.isArray(allPromoCodes) ? allPromoCodes : []).filter(p => {
        if (String(p.status || "").toLowerCase().trim() !== "active") return false;
        const applyOn = String(p.apply_on || "all").toLowerCase().trim();
        const allowCamp = p.allow_camp === true || applyOn === "camp";
        if (isCampSrc) {
            if (!allowCamp) return false;
        } else {
            if (applyOn !== "tests" && applyOn !== "all") return false;
        }
        return isPromoAllowedForCurrentStaff(p);
    });

    if (list.length === 0) {
        wrap.innerHTML = `<div style="font-size:11px;color:#64748b;font-weight:700;">No active ${isCampSrc ? "Health Camp" : "desk"} promo codes available for your role.</div>`;
        return;
    }

    const activeCode = String(walkinAppliedPromo?.code || "").toUpperCase();
    wrap.innerHTML = `<div style="font-size:11px;font-weight:800;color:#4c1d95;margin-bottom:5px;">Tap a promo code to apply:</div><div class="wk-promo-chips">` +
        list.map(p => {
            const c = String(p.code || "").toUpperCase();
            const isSel = activeCode === c;
            const offTxt = p.discount_type === "percent" ? `${Number(p.discount_value || 0)}%` : `₹${Number(p.discount_value || 0)}`;
            const minTxt = Number(p.min_order || 0) > 0 ? ` (Min ₹${Number(p.min_order)})` : "";
            const tag = String(p.staff_access || "public").toLowerCase() !== "public" ? " ★" : "";
            return `<button type="button" class="wk-promo-chip${isSel ? " active" : ""}" onclick="applyWalkinStaffPromoChip('${escapeHtml(c)}')" title="Min Order ₹${Number(p.min_order || 0)}">${escapeHtml(c)}${tag} <span class="chip-off">${escapeHtml(offTxt)} OFF${escapeHtml(minTxt)}</span></button>`;
        }).join("") + `</div>`;
};

window.applyWalkinStaffPromoChip = function (code) {
    const inp = document.getElementById("wkPromoCodeInput");
    if (!inp) return;
    if (walkinAppliedPromo && String(walkinAppliedPromo.code || "").toUpperCase() === String(code || "").toUpperCase()) {
        if (typeof clearWalkinPromoOrRef === "function") clearWalkinPromoOrRef();
        renderWalkinStaffPromoChips();
        return;
    }
    if (walkinAppliedPromo && typeof clearWalkinPromoOrRef === "function") clearWalkinPromoOrRef(true);
    inp.readOnly = false;
    inp.value = String(code || "").toUpperCase();
    if (typeof applyWalkinPromoOrRef === "function") applyWalkinPromoOrRef();
};

(function hookWalkinStaffPromoLifecycle() {
    document.addEventListener("change", (e) => {
        if (e.target && e.target.id === "wkSource") setTimeout(() => renderWalkinStaffPromoChips(), 30);
    });
    if (typeof window.openWalkinModal === "function" && !window.openWalkinModal.__bhvStaffPromoHook) {
        const orig = window.openWalkinModal;
        const wrapped = function () {
            const r = orig.apply(this, arguments);
            setTimeout(() => renderWalkinStaffPromoChips(), 40);
            return r;
        };
        wrapped.__bhvStaffPromoHook = true;
        window.openWalkinModal = wrapped;
    }
    if (typeof window.onWalkinSourceOrModeChanged === "function" && !window.onWalkinSourceOrModeChanged.__bhvStaffPromoHook) {
        const orig = window.onWalkinSourceOrModeChanged;
        const wrapped = function () {
            const r = orig.apply(this, arguments);
            setTimeout(() => renderWalkinStaffPromoChips(), 20);
            return r;
        };
        wrapped.__bhvStaffPromoHook = true;
        window.onWalkinSourceOrModeChanged = wrapped;
    }
    if (typeof clearWalkinPromoOrRef === "function" && !clearWalkinPromoOrRef.__bhvStaffPromoHook) {
        const orig = clearWalkinPromoOrRef;
        window.clearWalkinPromoOrRef = function () {
            const r = orig.apply(this, arguments);
            renderWalkinStaffPromoChips();
            return r;
        };
        window.clearWalkinPromoOrRef.__bhvStaffPromoHook = true;
    }
})();

// --- STRICT PAYMENT / COLLECTION / CANCEL LOCK HELPERS ---
function epIsOrderPaymentLocked(b) {
    if (!b || typeof b !== "object") return true;
    const bill = (typeof v8mBill === "function") ? String(v8mBill(b) || "") : "";
    const paySt = String(b.payment_status || "").trim().toLowerCase();
    const hasLock = !!(b.payment_lock || Object.prototype.hasOwnProperty.call(b, "payment_lock"));
    const hasRefund = !!(b.refund_status || b.refund_id || b.refund_amount);
    const hasGateway = !!(b.payment_gateway || b.cf_payment_id || b.cf_order_id || b.cashfree_method || b.payment_id || /cashfree|online/i.test(String(b.payment_mode || "")));
    const isPaid = bill.startsWith("PAID") || ["paid", "complete", "completed", "verified"].includes(paySt);
    const isReview = bill === "REVIEW";
    return hasLock || hasRefund || hasGateway || isPaid || isReview;
}

function canStaffCancelOrderForRole(b, role) {
    if (!b || typeof b !== "object") return false;
    const r = String(role || "").trim();
    if (!["super_admin", "booking_staff"].includes(r)) return false;
    const st = String(b.status || "Pending").toLowerCase();
    if (st.includes("complete") || st.includes("cancel")) return false;
    // Super Admin retains override before Completion
    if (r === "super_admin") return true;
    // Booking Staff cannot cancel after Sample Collection or Payment/Review/Lock
    if (st.includes("sample")) return false;
    if (epIsOrderPaymentLocked(b)) return false;
    return true;
}

function canCurrentStaffCancelOrder(b) {
    return canStaffCancelOrderForRole(b, currentStaff && currentStaff.role);
}

function epGetItemsEditBlockReason(b, role) {
    if (!b || typeof b !== "object") return "Booking not found.";
    const r = String(role || "").trim();
    if (!["super_admin", "booking_staff", "phlebo_staff"].includes(r)) {
        return "Your role does not have permission to add or remove tests.";
    }
    const st = String(b.status || "Pending").toLowerCase();
    if (st.includes("cancel")) return "Booking is Cancelled.";
    if (st.includes("complete")) return "Booking is Completed. Patient must place a new booking for any additional tests.";
    if (st.includes("sample")) return "Sample is already collected. Patient must place a new booking for any additional tests.";
    if (epIsOrderPaymentLocked(b)) return "Payment is already received or under gateway verification. Patient must place a new booking for additional tests.";
    if (Number(b.wallet_used || b.wallet_discount || 0) > 0) {
        return "Wallet balance was already debited for this booking. Patient must place a new booking for additional tests.";
    }
    return "";
}

// --- EDIT PATIENT: ADD / DELETE TESTS & PACKAGES ENGINE ---
let epEditState = {
    docId: "",
    tier: "basic",
    editable: false,
    changed: false,
    items: [],
    order: null
};

function epDetectOrderTier(b) {
    const t = String(b?.pricing_tier || "").toLowerCase().trim();
    if (t === "camp" || String(b?.booking_source || "").toLowerCase() === "camp") return "camp";
    if (t === "vip") return "vip";
    return "basic";
}

function epCatalogUnitPricing(svc, tier) {
    const mrp = Math.max(0, Number(svc?.mrp ?? svc?.mrp_price ?? svc?.basic_price ?? svc?.price ?? 0));
    const basic = Math.max(0, Number(svc?.basic_price ?? svc?.price ?? mrp));
    const vip = Math.max(0, Number(svc?.vip_price ?? basic));
    const camp = Math.max(0, Number(svc?.camp_price ?? vip ?? basic));
    const unitPrice = tier === "camp" ? camp : (tier === "vip" ? vip : basic);
    return { mrp: Math.max(mrp, unitPrice), basic, vip, camp, unitPrice };
}

function epComputeUpdatedOrderBill(order, items, tier, fulfillmentOverride) {
    const safeItems = Array.isArray(items) ? items : [];
    let subtotal = 0;
    let totalMrp = 0;
    let totalBasic = 0;
    let totalLabCost = 0;

    safeItems.forEach(it => {
        const qty = Math.max(1, Number(it.qty || 1));
        const unit = Math.max(0, Number(it.price ?? 0));
        const mrp = Math.max(unit, Number(it.mrp ?? unit));
        const basic = Math.max(unit, Number(it.basic_price ?? unit));
        const lCost = Math.max(0, Number(it.lab_cost ?? it.b2b_cost ?? 0));
        subtotal += unit * qty;
        totalMrp += mrp * qty;
        totalBasic += basic * qty;
        totalLabCost += lCost * qty;
    });

    const isCamp = tier === "camp" || String(order?.booking_source || "").toLowerCase() === "camp";
    const isVip = tier === "vip";
    const fulfRaw = fulfillmentOverride || order?.fulfillment || "home";
    const isHome = !isCamp && !String(fulfRaw).toLowerCase().includes("cent");

    const vipFreeMin = Number((typeof sheetRules !== "undefined" && sheetRules?.vip_free_coll_min) || 100);
    const basicFreeMin = Number((typeof sheetRules !== "undefined" && sheetRules?.basic_free_coll_min) || 300);
    const stdCollFee = Number((typeof sheetRules !== "undefined" && sheetRules?.home_collection_charge) || 50);

    let collCharge = 0;
    if (isHome && !order?.is_clubbed_visit && subtotal > 0) {
        const freeMin = isVip ? vipFreeMin : basicFreeMin;
        collCharge = subtotal >= freeMin ? 0 : stdCollFee;
    }

    // Re-evaluate existing promo code if order had one
    let promoDiscount = 0;
    const promoCode = String(order?.promo_code || "").trim().toUpperCase();
    if (promoCode) {
        const pObj = (Array.isArray(allPromoCodes) ? allPromoCodes : []).find(x => String(x.code || "").toUpperCase() === promoCode);
        if (pObj) {
            const minO = Number(pObj.min_order || 0);
            if (subtotal >= minO) {
                promoDiscount = String(pObj.discount_type || "flat").toLowerCase() === "percent"
                    ? Math.round((subtotal * Number(pObj.discount_value || 0)) / 100)
                    : Math.round(Number(pObj.discount_value || 0));
                promoDiscount = Math.min(subtotal, Math.max(0, promoDiscount));
            }
        } else {
            promoDiscount = Math.min(subtotal, Math.max(0, Number(order?.promo_discount || 0)));
        }
    }

    const refDiscount = Math.min(Math.max(0, subtotal - promoDiscount), Math.max(0, Number(order?.referral_discount ?? order?.ref_discount ?? 0)));
    const manualDisc = Math.max(0, Number(order?.manual_discount || 0));
    const mrpDiscount = Math.max(0, Math.round(totalMrp - subtotal));
    const vipDiscount = isVip ? Math.max(0, Math.round(totalBasic - subtotal)) : 0;
    const campDiscount = isCamp ? Math.max(0, Math.round(totalBasic - subtotal)) : 0;

    const finalTotal = Math.max(0, Math.round(subtotal + collCharge - promoDiscount - refDiscount - manualDisc));
    const totalDiscount = mrpDiscount + vipDiscount + campDiscount + promoDiscount + refDiscount + manualDisc;

    return {
        subtotal: Math.round(subtotal),
        collCharge: Math.round(collCharge),
        promoDiscount: Math.round(promoDiscount),
        refDiscount: Math.round(refDiscount),
        mrpDiscount,
        vipDiscount,
        campDiscount,
        totalDiscount: Math.round(totalDiscount),
        finalTotal,
        labCost: Math.round(totalLabCost)
    };
}

window.epInitItemsEditor = function (b) {
    const sec = document.getElementById("epItemsEditSection");
    const badge = document.getElementById("epItemsTierBadge");
    const lockNote = document.getElementById("epItemsLockedNote");
    const body = document.getElementById("epItemsEditableBody");
    const searchInp = document.getElementById("epAddTestSearch");
    const resBox = document.getElementById("epAddTestResults");
    if (!sec) return;

    const tier = epDetectOrderTier(b);
    const blockReason = epGetItemsEditBlockReason(b, currentStaff && currentStaff.role);
    const rawItems = Array.isArray(b.cart_items) ? b.cart_items : [];

    epEditState = {
        docId: b.docId || "",
        tier,
        editable: !blockReason,
        changed: false,
        order: b,
        items: rawItems.map(it => {
            const availLabs = typeof getWalkinLabsForService === "function"
                ? getWalkinLabsForService(it, allCatalogServices)
                : [];
            const selName = String(it.selected_lab_name || it.lab_name || (availLabs[0]?.lab_name) || "Bhavya Diagnostics").trim();
            const matchedLab = availLabs.find(l => l.lab_name === selName || l.lab_id === it.selected_lab_id) || availLabs[0];
            return {
                ...it,
                qty: Math.max(1, Number(it.qty || 1)),
                price: Math.max(0, Number(it.price ?? it.line_total ?? 0)),
                selected_lab_name: matchedLab ? matchedLab.lab_name : selName,
                selected_lab_id: matchedLab ? matchedLab.lab_id : (it.selected_lab_id || ""),
                lab_cost: Number(it.lab_cost ?? it.b2b_cost ?? matchedLab?.cost ?? matchedLab?.b2b_cost ?? 0),
                _availLabs: availLabs
            };
        })
    };

    if (badge) {
        badge.innerText = tier === "camp" ? "CAMP RATE" : (tier === "vip" ? "VIP RATE" : "BASIC RATE");
        badge.className = "badge " + (tier === "camp" ? "b-sample" : (tier === "vip" ? "b-completed" : "b-confirmed"));
    }
    if (searchInp) searchInp.value = "";
    if (resBox) { resBox.style.display = "none"; resBox.innerHTML = ""; }

    if (!epEditState.editable) {
        if (lockNote) {
            lockNote.style.display = "block";
            lockNote.innerHTML = `<i class="fas fa-lock"></i> ${escapeHtml(blockReason)}`;
        }
        if (body) body.style.display = "none";
    } else {
        if (lockNote) lockNote.style.display = "none";
        if (body) body.style.display = "block";
        epRenderItemsEditor();
    }
};

window.epRenderItemsEditor = function () {
    const listBox = document.getElementById("epItemsListBox");
    const billBox = document.getElementById("epItemsBillBox");
    if (!listBox || !epEditState.editable) return;

    if (epEditState.items.length === 0) {
        listBox.innerHTML = `<div style="color:#dc2626;font-size:12px;font-weight:700;padding:6px;">At least 1 test or package is required in the booking.</div>`;
    } else {
        listBox.innerHTML = epEditState.items.map((it, idx) => {
            const labs = Array.isArray(it._availLabs) && it._availLabs.length > 0
                ? it._availLabs
                : [{ lab_id: it.selected_lab_id || "", lab_name: it.selected_lab_name || "Bhavya Diagnostics", cost: it.lab_cost || 0 }];
            const labOpts = labs.map(l =>
                `<option value="${escapeHtml(l.lab_name)}"${l.lab_name === it.selected_lab_name ? " selected" : ""}>${escapeHtml(l.lab_name)}</option>`
            ).join("");
            const canDel = epEditState.items.length > 1;
            return `<div class="ep-item-row">
                <div class="ep-item-top">
                    <div style="font-size:12.5px;font-weight:800;color:#0f172a;line-height:1.3;">${escapeHtml(it.service_name || "Test")}${it.qty > 1 ? ` (x${it.qty})` : ""}</div>
                    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                        <strong style="color:#0759b8;font-size:12.5px;">₹${Math.round(Number(it.price || 0) * Number(it.qty || 1))}</strong>
                        <button type="button" class="btn-act btn-red" style="padding:3px 7px;margin:0;font-size:11px;min-height:auto;${canDel ? "" : "opacity:0.45;cursor:not-allowed;"}" ${canDel ? `onclick="epRemoveItemFromEdit(${idx})"` : "disabled title='At least 1 test required'"}><i class="fas fa-trash"></i></button>
                    </div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <small style="color:#64748b;font-weight:700;">Lab:</small>
                    <select onchange="epChangeEditItemLab(${idx}, this.value)" style="font-size:11.5px;font-weight:700;padding:3px 7px;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;max-width:100%;">${labOpts}</select>
                </div>
            </div>`;
        }).join("");
    }

    const fulfSel = document.getElementById("epFulfillmentSelect");
    const fulfOverride = (fulfSel && fulfSel.offsetParent !== null) ? fulfSel.value : epEditState.order?.fulfillment;
    const calc = epComputeUpdatedOrderBill(epEditState.order, epEditState.items, epEditState.tier, fulfOverride);
    if (billBox) {
        const oldTotal = Math.round(Number(epEditState.order?.final_total || 0));
        billBox.innerHTML =
            `<div style="display:flex;justify-content:space-between;"><span>Updated Tests Subtotal:</span><strong>₹${calc.subtotal}</strong></div>` +
            `<div style="display:flex;justify-content:space-between;"><span>Collection Charge:</span><strong>${calc.collCharge > 0 ? "₹" + calc.collCharge : "FREE"}</strong></div>` +
            (calc.promoDiscount > 0 ? `<div style="display:flex;justify-content:space-between;color:#6d28d9;"><span>Promo (${escapeHtml(epEditState.order?.promo_code || "")}):</span><strong>-₹${calc.promoDiscount}</strong></div>` : "") +
            (calc.refDiscount > 0 ? `<div style="display:flex;justify-content:space-between;color:#6d28d9;"><span>Referral Discount:</span><strong>-₹${calc.refDiscount}</strong></div>` : "") +
            `<div style="display:flex;justify-content:space-between;border-top:1px solid #86efac;margin-top:4px;padding-top:4px;font-size:13.5px;font-weight:900;color:#064e3b;"><span>New Payable Bill (Old ₹${oldTotal}):</span><span>₹${calc.finalTotal}</span></div>`;
    }
};

window.epChangeEditItemLab = function (idx, labName) {
    const it = epEditState.items[idx];
    if (!it) return;
    const match = (it._availLabs || []).find(l => l.lab_name === labName);
    it.selected_lab_name = labName;
    if (match) {
        it.selected_lab_id = match.lab_id || it.selected_lab_id || "";
        it.lab_cost = Number(match.cost ?? match.b2b_cost ?? it.lab_cost ?? 0);
    }
    epEditState.changed = true;
    epRenderItemsEditor();
};

window.epRemoveItemFromEdit = function (idx) {
    if (!epEditState.editable || epEditState.items.length <= 1) return;
    epEditState.items.splice(idx, 1);
    epEditState.changed = true;
    epRenderItemsEditor();
};

window.epSearchCatalogForEdit = function (query) {
    const box = document.getElementById("epAddTestResults");
    if (!box) return;
    const q = String(query || "").trim().toLowerCase();
    if (q.length < 2) {
        box.style.display = "none";
        box.innerHTML = "";
        return;
    }
    const existingIds = new Set(epEditState.items.map(i => String(i.service_id || "").toUpperCase()));
    const matches = (Array.isArray(allCatalogServices) ? allCatalogServices : []).filter(s => {
        const hay = `${s.service_name || ""} ${s.service_id || ""} ${s.category || ""} ${s.keywords || ""}`.toLowerCase();
        return hay.includes(q);
    }).slice(0, 12);

    if (matches.length === 0) {
        box.innerHTML = `<div style="padding:8px 10px;font-size:12px;color:#64748b;">No matching tests or packages found.</div>`;
        box.style.display = "block";
        return;
    }

    box.innerHTML = matches.map(s => {
        const sid = String(s.service_id || "").toUpperCase();
        const pr = epCatalogUnitPricing(s, epEditState.tier);
        const already = existingIds.has(sid);
        return `<div class="ep-search-row">
            <div>
                <div style="font-weight:800;color:#0f172a;">${escapeHtml(s.service_name || sid)}</div>
                <small style="color:#64748b;">${escapeHtml(sid)}${s.category ? " • " + escapeHtml(s.category) : ""} • <b>₹${Math.round(pr.unitPrice)}</b></small>
            </div>
            <button type="button" class="btn-act ${already ? "btn-outline" : "btn-green"}" style="margin:0;padding:4px 9px;font-size:11.5px;min-height:auto;" ${already ? "disabled" : `onclick="epAddCatalogItemToEdit('${escapeHtml(sid)}')"`}>${already ? "Added" : "+ Add"}</button>
        </div>`;
    }).join("");
    box.style.display = "block";
};

window.epAddCatalogItemToEdit = function (serviceId) {
    if (!epEditState.editable) return;
    const sid = String(serviceId || "").toUpperCase();
    const svc = (Array.isArray(allCatalogServices) ? allCatalogServices : []).find(s => String(s.service_id || "").toUpperCase() === sid);
    if (!svc) return;
    if (epEditState.items.some(i => String(i.service_id || "").toUpperCase() === sid)) return;

    const pr = epCatalogUnitPricing(svc, epEditState.tier);
    const availLabs = typeof getWalkinLabsForService === "function"
        ? getWalkinLabsForService(svc, allCatalogServices)
        : [];
    const defLab = availLabs[0] || {
        lab_id: svc.lab_id || "",
        lab_name: svc.lab_name || "Bhavya Diagnostics",
        cost: Number(svc.b2b_cost ?? svc.lab_cost ?? 0)
    };

    epEditState.items.push({
        service_id: svc.service_id || sid,
        service_name: svc.service_name || sid,
        category: svc.category || "",
        qty: 1,
        mrp: pr.mrp,
        basic_price: pr.basic,
        vip_price: pr.vip,
        camp_price: pr.camp,
        price: pr.unitPrice,
        line_total: pr.unitPrice,
        selected_lab_id: defLab.lab_id || "",
        selected_lab_name: defLab.lab_name || "Bhavya Diagnostics",
        lab_cost: Number(defLab.cost ?? defLab.b2b_cost ?? svc.b2b_cost ?? svc.lab_cost ?? 0),
        _availLabs: availLabs
    });
    epEditState.changed = true;
    const inp = document.getElementById("epAddTestSearch");
    const resBox = document.getElementById("epAddTestResults");
    if (inp) inp.value = "";
    if (resBox) { resBox.style.display = "none"; resBox.innerHTML = ""; }
    epRenderItemsEditor();
};

function epApplyItemsEditPayload(order, payload) {
    if (!epEditState.editable || !epEditState.changed) return "";
    const recheck = epGetItemsEditBlockReason(order, currentStaff && currentStaff.role);
    if (recheck) return recheck;
    if (!Array.isArray(epEditState.items) || epEditState.items.length === 0) {
        return "Booking must have at least 1 test or package.";
    }
    const cleanItems = epEditState.items.map(it => {
        const copy = { ...it };
        delete copy._availLabs;
        copy.line_total = Math.round(Number(copy.price || 0) * Math.max(1, Number(copy.qty || 1)));
        return copy;
    });
    const fulfVal = payload.fulfillment || order.fulfillment || "home";
    const calc = epComputeUpdatedOrderBill(order, cleanItems, epEditState.tier, fulfVal);
    const labNames = [...new Set(cleanItems.map(i => i.selected_lab_name).filter(Boolean))];
    const labIds = [...new Set(cleanItems.map(i => i.selected_lab_id).filter(Boolean))];

    payload.cart_items = cleanItems;
    payload.subtotal = calc.subtotal;
    payload.collection_charge = calc.collCharge;
    payload.promo_discount = calc.promoDiscount;
    payload.mrp_discount = calc.mrpDiscount;
    payload.vip_discount = calc.vipDiscount;
    payload.camp_discount = calc.campDiscount;
    payload.total_discount = calc.totalDiscount;
    payload.final_total = calc.finalTotal;
    payload.lab_cost = calc.labCost;
    if (labNames.length > 0) payload.lab_name = labNames.join(", ");
    if (labIds.length > 0) payload.lab_id = labIds.join(", ");
    payload.items_edited_by = `${currentStaff.name || currentStaff.email || "Staff"} [${currentStaff.role || ""}]`;
    payload.items_edited_at = firebase.firestore.FieldValue.serverTimestamp();
    return "";
}

(function hookEpFulfillmentRecalc() {
    document.addEventListener("change", (e) => {
        if (e.target && e.target.id === "epFulfillmentSelect" && epEditState.editable) {
            epRenderItemsEditor();
        }
    });
})();


// =======================================================
// SUPER ADMIN: CHANGE STAFF PASSWORD (SERVER-SIDE AUTH)
// =======================================================
window.openChangeStaffPassModal = function (email, name) {
    if (currentStaff.role !== "super_admin") {
        return showMsg("Only Super Admin can change staff passwords.", "Access Denied");
    }
    const cleanEmail = String(email || "").trim().toLowerCase();
    document.getElementById("cspEmailInput").value = cleanEmail;
    document.getElementById("cspTargetLabel").innerText = `${name || cleanEmail} (${cleanEmail})`;
    const p1 = document.getElementById("cspNewPass");
    const p2 = document.getElementById("cspConfirmPass");
    if (p1) { p1.value = ""; p1.type = "password"; }
    if (p2) { p2.value = ""; p2.type = "password"; }
    document.getElementById("changeStaffPassModal")?.classList.add("active");
};

window.closeChangeStaffPassModal = function () {
    const p1 = document.getElementById("cspNewPass");
    const p2 = document.getElementById("cspConfirmPass");
    if (p1) p1.value = "";
    if (p2) p2.value = "";
    document.getElementById("changeStaffPassModal")?.classList.remove("active");
};

window.toggleCspVisibility = function () {
    const p1 = document.getElementById("cspNewPass");
    const p2 = document.getElementById("cspConfirmPass");
    if (!p1) return;
    const next = p1.type === "password" ? "text" : "password";
    p1.type = next;
    if (p2) p2.type = next;
};

window.submitChangeStaffPassword = async function () {
    if (currentStaff.role !== "super_admin") return;
    const targetEmail = String(document.getElementById("cspEmailInput")?.value || "").trim().toLowerCase();
    const p1 = String(document.getElementById("cspNewPass")?.value || "");
    const p2 = String(document.getElementById("cspConfirmPass")?.value || "");
    if (!targetEmail) return showMsg("Staff email missing.", "Error");
    if (p1.length < 8 || p1.trim().length < 8) return showMsg("Password must be at least 8 characters long.", "Weak Password");
    if (p1 !== p2) return showMsg("Both password fields must match exactly.", "Password Mismatch");

    const btn = document.getElementById("btnSubmitChangeStaffPass");
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Updating...'; }
    try {
        const res = await bhavyaCallWalletOps({
            action: "admin_change_staff_password",
            targetEmail,
            newPassword: p1
        });
        if (!res || !res.ok) throw new Error(res?.message || "Password update failed.");
        closeChangeStaffPassModal();
        showAdminToast(`Password updated & old sessions signed out for ${targetEmail}`, "success");
    } catch (err) {
        showMsg("Could not change password: " + err.message, "Password Update Failed");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-save"></i> Update Password &amp; Sign Out Old Sessions'; }
    }
};


// =======================================================
// BATCH 3: SUPER SEARCH ADDRESS, PAYOUT HISTORY JUMP & WALK-IN CITY SYNC
// =======================================================
function formatSuperSearchBookingAddr(b) {
    if (!b || typeof b !== "object") return "";
    const modeRaw = String(b.fulfillment || "").toLowerCase();
    const isCamp = String(b.booking_source || "").toLowerCase() === "camp" || b.is_camp_booking === true;
    const modeLabel = isCamp ? "Health Camp" : (modeRaw.includes("cent") ? "Centre Visit" : "Home Collection");
    const parts = [b.address || b.address_line || "", b.area || "", b.city || b.city_village || ""].map(x => String(x || "").trim()).filter(Boolean);
    const dedup = [];
    parts.forEach(p => {
        if (!dedup.some(e => e.toLowerCase().includes(p.toLowerCase()))) dedup.push(p);
    });
    const pin = String(b.pincode || "").replace(/\D/g, "");
    const fullStr = (dedup.join(", ") + (pin ? ` - ${pin}` : "")).trim();
    const mapHref = (b.map_link && /^https?:\/\//i.test(String(b.map_link))) ? String(b.map_link) : "";
    if (!fullStr && !mapHref) {
        return `<div style="font-size:11.5px; color:#64748b; margin-top:3px;"><i class="fas fa-map-marker-alt"></i> <strong>${escapeHtml(modeLabel)}:</strong> Address not recorded</div>`;
    }
    return `<div style="font-size:11.5px; color:#1e293b; background:#f8fafc; border:1px solid #e2e8f0; border-radius:7px; padding:5px 8px; margin-top:4px; line-height:1.4;">
        <i class="fas fa-map-marker-alt" style="color:#0759b8;"></i> <strong>${escapeHtml(modeLabel)}:</strong> ${escapeHtml(fullStr || "Pinned Location")}
        ${mapHref ? ` <a href="${escapeHtml(mapHref)}" target="_blank" rel="noopener noreferrer" style="color:#0759b8; font-weight:800; margin-left:4px;">Open Map ↗</a>` : ""}
    </div>`;
}

window.openMemberHistoryFromPayout = function (queryKey) {
    const q = String(queryKey || "").trim();
    if (!q) return showAdminToast("Member identifier not available on this payout.", "error");
    if (typeof switchMainTab === "function") switchMainTab("supersearch");
    setTimeout(() => {
        const inp = document.getElementById("superSearchInput") || document.querySelector("#panel-supersearch input[type='search'], #panel-supersearch input[type='text']");
        if (inp) {
            inp.value = q;
            inp.dispatchEvent(new Event("input", { bubbles: true }));
        }
        const firstHit = document.querySelector("#superSearchResults .ss-result-item, #superSearchResults [onclick*='openSuperSearchProfile']");
        if (firstHit) firstHit.click();
    }, 180);
};

// Keep Walk-in City (#wkCity) synced when linking patient or changing address
(function hookWalkinCitySync() {
    function syncCityFromLinked() {
        const cityEl = document.getElementById("wkCity");
        if (!cityEl) return;
        const aObj = (typeof walkinLinkedAddressObj !== "undefined" && walkinLinkedAddressObj) ? walkinLinkedAddressObj : null;
        const pObj = (typeof walkinLinkedPatient !== "undefined" && walkinLinkedPatient) ? walkinLinkedPatient : null;
        const c = (aObj && (aObj.city || aObj.city_village)) || (pObj && (pObj.city || pObj.city_village)) || "Bahadurgarh";
        if (c) cityEl.value = c;
    }
    if (typeof window.selectRegisteredPatientForBooking === "function" && !window.selectRegisteredPatientForBooking.__bhvCityHook) {
        const orig = window.selectRegisteredPatientForBooking;
        window.selectRegisteredPatientForBooking = function () {
            const r = orig.apply(this, arguments);
            setTimeout(syncCityFromLinked, 30);
            return r;
        };
        window.selectRegisteredPatientForBooking.__bhvCityHook = true;
    }
    if (typeof window.onWalkinAddressSelected === "function" && !window.onWalkinAddressSelected.__bhvCityHook) {
        const orig = window.onWalkinAddressSelected;
        window.onWalkinAddressSelected = function () {
            const r = orig.apply(this, arguments);
            setTimeout(syncCityFromLinked, 20);
            return r;
        };
        window.onWalkinAddressSelected.__bhvCityHook = true;
    }
})();


// =======================================================
// ADMIN STAFF ONLINE PAY: BLANK/INVALID MOBILE AUTO-PROMPT & SAVE
// =======================================================
(function initAdminBlankMobileOnlinePayPrompt() {
    const origStart = window.v8m12StartStaffPay;
    if (typeof origStart !== "function" || origStart.__bhvBlankMobPrompt) return;
    window.v8m12StartStaffPay = async function (orderId) {
        try {
            const oid = String(orderId || "").trim();
            const bk = (typeof allBookings !== "undefined" && Array.isArray(allBookings))
                ? allBookings.find(x => String(x.order_id || x.docId || "").trim() === oid || String(x.docId || "").trim() === oid)
                : null;
            if (bk && typeof v8m12CleanIndianMobile === "function" && !v8m12CleanIndianMobile(bk.mobile)) {
                const entered = window.prompt(
                    `Order #${oid} (${bk.patient_name || "Patient"}) · ₹${Number(bk.final_total || 0)}\n\nCashfree Online Payment के लिए मरीज़ का सही 10-अंक का मोबाइल नंबर डालें (6-9 से शुरू):`
                );
                if (entered === null) return;
                const cleanMob = v8m12CleanIndianMobile(String(entered).replace(/\D/g, "").slice(-10));
                if (!cleanMob) {
                    if (typeof showMsg === "function") showMsg("कृपया सही 10-अंक का भारतीय मोबाइल नंबर डालें (6, 7, 8 या 9 से शुरू होने वाला)।", "Mobile Required");
                    else alert("Please enter a valid 10-digit Indian mobile number.");
                    return;
                }
                await db.collection("bookings").doc(bk.docId || oid).update({
                    mobile: cleanMob,
                    updated_at: firebase.firestore.FieldValue.serverTimestamp()
                });
                bk.mobile = cleanMob;
                if (typeof showAdminToast === "function") showAdminToast("Mobile saved (" + cleanMob + ") — Opening Cashfree...", "success");
            }
        } catch (err) {
            if (typeof showMsg === "function") showMsg("Mobile save failed: " + (err?.message || err), "Error");
            return;
        }
        return origStart.apply(this, arguments);
    };
    window.v8m12StartStaffPay.__bhvBlankMobPrompt = true;
})();

window.openCampControlModal = function () {
    try {
        if (typeof renderCampSettingsUI === "function") renderCampSettingsUI();
    } catch (err) {
        console.warn("renderCampSettingsUI error:", err);
    }
    const m = document.getElementById("campControlModal");
    if (m) {
        m.classList.add("active");
        m.style.display = "flex";
    } else if (typeof showAdminToast === "function") {
        showAdminToast("Camp Settings modal missing in HTML — hard refresh karein.", "error");
    }
};

window.closeCampControlModal = function () {
    const m = document.getElementById("campControlModal");
    if (m) {
        m.classList.remove("active");
        m.style.display = "";
    }
};

// === BHAVYA CAMP V2: IST AUTO ON/OFF & UNIFIED SKIP KEY ===
function bhvGetCampRuntimeState(cfg, nowMs) {
    const now = typeof nowMs === "number" ? nowMs : Date.now();
    if (!cfg || cfg.active !== true) {
        return { live: false, state: "OFF", startMs: 0, endMs: 0 };
    }
    const sd = String(cfg.camp_start_date || "").trim();
    const ed = String(cfg.camp_end_date || sd).trim() || sd;
    const st = String(cfg.camp_start_time || "").trim();
    const et = String(cfg.camp_end_time || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(sd) && /^\d{4}-\d{2}-\d{2}$/.test(ed) && /^\d{2}:\d{2}$/.test(st) && /^\d{2}:\d{2}$/.test(et)) {
        const startMs = Date.parse(sd + "T" + st + ":00+05:30");
        const endMs = Date.parse(ed + "T" + et + ":00+05:30");
        if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
            if (now < startMs) return { live: false, state: "SCHEDULED", startMs: startMs, endMs: endMs };
            if (now > endMs) return { live: false, state: "EXPIRED", startMs: startMs, endMs: endMs };
            return { live: true, state: "LIVE", startMs: startMs, endMs: endMs };
        }
    }
    return { live: true, state: "LIVE", startMs: 0, endMs: 0 };
}
function bhvIsCampLiveNow(cfg, nowMs) {
    return bhvGetCampRuntimeState(cfg, nowMs).live === true;
}
function bhvGetUnifiedCampDismissKey(cfg) {
    if (!cfg) return "";
    return [
        String(cfg.area_name || "").trim(),
        String(cfg.camp_start_date || "").trim(),
        String(cfg.camp_end_date || "").trim(),
        String(cfg.camp_start_time || "").trim(),
        String(cfg.camp_end_time || "").trim(),
        String(cfg.camp_date || "").trim()
    ].join("|");
}
function bhvIsUnifiedCampDismissed(cfg) {
    const k = bhvGetUnifiedCampDismissKey(cfg);
    if (!k) return false;
    try {
        return localStorage.getItem("bhavya_camp_dismissed_id") === k ||
               localStorage.getItem("bhavya_dash_camp_dismissed_id") === k;
    } catch (e) { return false; }
}
function bhvSetUnifiedCampDismissed(cfg, dismissed) {
    const k = bhvGetUnifiedCampDismissKey(cfg);
    try {
        if (dismissed && k) {
            localStorage.setItem("bhavya_camp_dismissed_id", k);
            localStorage.setItem("bhavya_dash_camp_dismissed_id", k);
        } else {
            localStorage.removeItem("bhavya_camp_dismissed_id");
            localStorage.removeItem("bhavya_dash_camp_dismissed_id");
        }
    } catch (e) {}
}


window.sendCampBroadcastPush = async function (overrideCfg = null, fromSave = false) {
    if (!hasTabAccess("camp")) return;
    const cfg = overrideCfg || currentCampSettings || {};
    const rt = bhvGetCampRuntimeState(cfg);
    if (!cfg.active || rt.state === "EXPIRED") {
        return showMsg("Pehle Health Camp ko ON ya valid upcoming time par Schedule karein, phir Push Notification bhejein.", "Camp Not Active");
    }
    const area = String(cfg.area_name || "Bahadurgarh").trim();
    const timing = String(cfg.camp_date || "").trim();
    const venue = String(cfg.camp_address || "").trim();
    const v1 = Number(cfg.vip_1_price || 0);
    const title = rt.state === "SCHEDULED"
        ? `Upcoming Health Camp: ${area}`
        : `Health Camp Live at ${area}!`;
    const bodyParts = [];
    if (timing) bodyParts.push(timing);
    if (venue) bodyParts.push(venue);
    bodyParts.push(v1 > 0
        ? `Special Camp Test Rates & Camp VIP from ₹${v1}. Book your slot online now!`
        : "Special Camp Test & Package Rates open now. Pre-book your slot online!");
    const body = bodyParts.join(" • ").slice(0, 220);

    const intro = fromSave
        ? "Camp settings save ho gayi hain!\n\nKya aap abhi SABHI registered patients ko ye Camp Push Notification bhejna chahte hain?"
        : "Kya aap abhi SABHI registered patients ko ye Camp Push Notification bhejna chahte hain?";
    if (!confirm(`${intro}\n\nTitle: ${title}\nMessage: ${body}`)) {
        return;
    }

    const btn1 = document.getElementById("btnSendCampPushAll");
    const btn2 = document.getElementById("btnQuickCampPush");
    if (btn1) { btn1.disabled = true; btn1.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sending...'; }
    if (btn2) btn2.disabled = true;
    try {
        await queuePushNotification({
            target: "all",
            title: title,
            body: body,
            url: "/booking/booking.html?mode=camp",
            type: "camp"
        });
        const curKey = bhvGetUnifiedCampDismissKey(cfg);
        await db.collection("settings").doc("camp_mode").set({
            last_camp_push_key: curKey,
            last_camp_push_by: (currentStaff && currentStaff.email) || "admin",
            last_camp_push_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true }).catch(() => {});
        showAdminToast("All Patients ko Camp Push Notification bhej diya gaya hai!", "success");
    } catch (err) {
        showMsg("Camp Push bhejne mein dikkat aayi: " + (err && err.message ? err.message : err), "Push Error");
    } finally {
        if (btn1) { btn1.disabled = false; btn1.innerHTML = '<i class="fas fa-paper-plane"></i> Send Camp Push'; }
        if (btn2) btn2.disabled = false;
    }
};


if (!window.__bhvAdminCampAutoTimer) {
    window.__bhvAdminCampAutoTimer = setInterval(() => {
        try {
            if (typeof currentCampSettings !== "undefined" && currentCampSettings && currentCampSettings.active === true && typeof renderCampSettingsUI === "function") {
                renderCampSettingsUI();
            }
        } catch (e) {}
    }, 30000);
}


// === BHAVYA CAMP GPS MAP LINK HELPERS ===
function bhvParseCoordsFromMapLink(rawUrl) {
    const s = String(rawUrl || "").trim();
    if (!s) return null;
    const patterns = [
        /[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
        /@(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
        /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/i
    ];
    for (const re of patterns) {
        const m = re.exec(s);
        if (m) {
            const lat = Number(m[1]);
            const lng = Number(m[2]);
            if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) {
                return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
            }
        }
    }
    return null;
}
function bhvGetCampMapUrl(cfg) {
    if (!cfg || typeof cfg !== "object") return "";
    const rawLink = String(cfg.camp_map_link || "").trim();
    if (/^https?:\/\/\S+/i.test(rawLink)) return rawLink;
    const lat = Number(cfg.camp_lat);
    const lng = Number(cfg.camp_lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) {
        return `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
    }
    return "";
}

// === ADMIN CAMP GPS LOCATION ENGINE (FORM + 1-TAP VENUE PIN) ===
window.syncAdminCampGpsUI = function () {
    const cfg = (typeof currentCampSettings !== "undefined" && currentCampSettings) ? currentCampSettings : {};
    const latEl = document.getElementById("campLatInput");
    const lngEl = document.getElementById("campLngInput");
    const linkEl = document.getElementById("campMapLinkInput");
    const prevEl = document.getElementById("campGpsPreviewLine");
    const barBtn = document.getElementById("btnQuickPinCampGps");

    const savedLink = bhvGetCampMapUrl(cfg);
    if (linkEl && document.activeElement !== linkEl) linkEl.value = savedLink;
    if (latEl && document.activeElement !== linkEl) latEl.value = (cfg.camp_lat !== undefined && cfg.camp_lat !== null && cfg.camp_lat !== "") ? String(cfg.camp_lat) : "";
    if (lngEl && document.activeElement !== linkEl) lngEl.value = (cfg.camp_lng !== undefined && cfg.camp_lng !== null && cfg.camp_lng !== "") ? String(cfg.camp_lng) : "";

    if (prevEl) {
        const curLink = (linkEl && linkEl.value.trim()) || savedLink;
        const curLat = latEl ? latEl.value.trim() : "";
        const curLng = lngEl ? lngEl.value.trim() : "";
        if (curLink) {
            const coordTxt = (curLat && curLng) ? `${curLat}, ${curLng}` : "Map Link Saved";
            prevEl.innerHTML = `<span style="color:#059669;"><i class="fas fa-check-circle"></i> Camp GPS Ready (${escapeHtml(coordTxt)})</span> &bull; <a href="${escapeHtml(curLink)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7; font-weight:800;">Preview on Map ↗</a>`;
        } else {
            prevEl.innerText = "GPS not pinned yet (Optional — Camp venue pahunch kar bhi 1 tap mein pin kar sakte hain).";
        }
    }
    if (barBtn) {
        if (savedLink) {
            barBtn.innerHTML = '<i class="fas fa-map-marker-alt"></i> Update GPS ✓';
            barBtn.title = "Camp GPS pinned hai — nayi location set karne ke liye tap karein";
        } else {
            barBtn.innerHTML = '<i class="fas fa-map-marker-alt"></i> Pin Camp GPS';
            barBtn.title = "Camp venue par pahunch kar 1 tap mein exact GPS save karein";
        }
    }
};

window.onCampMapLinkManualInput = function () {
    const linkEl = document.getElementById("campMapLinkInput");
    const latEl = document.getElementById("campLatInput");
    const lngEl = document.getElementById("campLngInput");
    const prevEl = document.getElementById("campGpsPreviewLine");
    const val = String(linkEl?.value || "").trim();
    const coords = bhvParseCoordsFromMapLink(val);
    if (latEl) latEl.value = coords ? String(coords.lat) : "";
    if (lngEl) lngEl.value = coords ? String(coords.lng) : "";
    if (prevEl) {
        if (/^https?:\/\/\S+/i.test(val)) {
            const cTxt = coords ? `${coords.lat}, ${coords.lng}` : "Google Maps Link";
            prevEl.innerHTML = `<span style="color:#059669;"><i class="fas fa-check-circle"></i> Link Ready (${escapeHtml(cTxt)})</span> &bull; <a href="${escapeHtml(val)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7; font-weight:800;">Preview ↗</a>`;
        } else if (!val) {
            prevEl.innerText = "GPS cleared — Save ya Update GPS Only dabayein.";
        } else {
            prevEl.innerHTML = '<span style="color:#dc2626;">Valid https:// Google Maps link paste karein ya Use Current GPS dabayein.</span>';
        }
    }
};

function bhvReadDeviceGpsPromise() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            return reject(new Error("Is browser/phone mein GPS geolocation supported nahi hai."));
        }
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const lat = Number(pos.coords.latitude.toFixed(6));
                const lng = Number(pos.coords.longitude.toFixed(6));
                const acc = Math.round(Number(pos.coords.accuracy || 0));
                resolve({ lat, lng, acc, mapUrl: `https://www.google.com/maps?q=${lat},${lng}` });
            },
            (err) => {
                const msg = err && err.code === 1
                    ? "Location permission denied. Browser mein Location allow karke dobara try karein."
                    : (err && err.code === 3 ? "GPS signal slow hai — khuli jagah mein dobara try karein." : "GPS location capture nahi ho saki.");
                reject(new Error(msg));
            },
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
        );
    });
}

window.captureCampGpsInModal = async function () {
    const btn = document.getElementById("btnCaptureCampGps");
    const prevEl = document.getElementById("campGpsPreviewLine");
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Reading GPS...'; }
    try {
        const g = await bhvReadDeviceGpsPromise();
        const latEl = document.getElementById("campLatInput");
        const lngEl = document.getElementById("campLngInput");
        const linkEl = document.getElementById("campMapLinkInput");
        if (latEl) latEl.value = String(g.lat);
        if (lngEl) lngEl.value = String(g.lng);
        if (linkEl) linkEl.value = g.mapUrl;
        if (prevEl) {
            prevEl.innerHTML = `<span style="color:#059669;"><i class="fas fa-check-circle"></i> GPS Captured (${g.lat}, ${g.lng}${g.acc ? " • ±" + g.acc + "m" : ""})</span> &bull; <a href="${escapeHtml(g.mapUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7; font-weight:800;">Preview on Map ↗</a>`;
        }
        if (typeof showAdminToast === "function") showAdminToast(`GPS captured (±${g.acc || "?"}m) — ab Save ya Update GPS Only dabayein.`, "success");
    } catch (err) {
        if (typeof showMsg === "function") showMsg(err.message || String(err), "GPS Error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-crosshairs"></i> Use Current GPS'; }
    }
};

window.clearCampGpsInModal = function () {
    const latEl = document.getElementById("campLatInput");
    const lngEl = document.getElementById("campLngInput");
    const linkEl = document.getElementById("campMapLinkInput");
    const prevEl = document.getElementById("campGpsPreviewLine");
    if (latEl) latEl.value = "";
    if (lngEl) lngEl.value = "";
    if (linkEl) linkEl.value = "";
    if (prevEl) prevEl.innerText = "GPS cleared — save karne ke liye 'Update GPS Only' ya 'Save & Turn Camp ON' dabayein.";
};

window.saveCampGpsOnly = async function () {
    if (!hasTabAccess("camp")) return;
    const rawLink = String(document.getElementById("campMapLinkInput")?.value || "").trim();
    const mapLink = /^https?:\/\/\S+/i.test(rawLink) ? rawLink : "";
    if (rawLink && !mapLink) {
        return showMsg("Please enter a valid https:// Google Maps link or use 'Use Current GPS'.", "Invalid Map Link");
    }
    const parsed = mapLink ? bhvParseCoordsFromMapLink(mapLink) : null;
    const rawLat = String(document.getElementById("campLatInput")?.value || "").trim();
    const rawLng = String(document.getElementById("campLngInput")?.value || "").trim();
    const lat = rawLat !== "" && Number.isFinite(Number(rawLat)) ? Number(Number(rawLat).toFixed(6)) : (parsed ? parsed.lat : "");
    const lng = rawLng !== "" && Number.isFinite(Number(rawLng)) ? Number(Number(rawLng).toFixed(6)) : (parsed ? parsed.lng : "");
    const finalLink = mapLink || ((lat !== "" && lng !== "") ? `https://www.google.com/maps?q=${lat},${lng}` : "");

    const btn = document.getElementById("btnSaveCampGpsOnly");
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...'; }
    try {
        await db.collection("settings").doc("camp_mode").set({
            camp_lat: lat,
            camp_lng: lng,
            camp_map_link: finalLink,
            camp_gps_updated_by: (currentStaff && currentStaff.email) || "staff",
            camp_gps_updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        showAdminToast(finalLink ? "Camp GPS Location updated! Patients ko ab Map Directions dikhenge." : "Camp GPS Location हटा दी गई है।", "success");
    } catch (err) {
        showMsg("GPS update error: " + (err && err.message ? err.message : err), "Error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-map-pin"></i> Update GPS Only'; }
    }
};

window.quickPinCampGpsFromBar = async function () {
    if (!hasTabAccess("camp")) return;
    const btn = document.getElementById("btnQuickPinCampGps");
    const origHtml = btn ? btn.innerHTML : "";
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Pinning GPS...'; }
    try {
        const g = await bhvReadDeviceGpsPromise();
        const area = String((currentCampSettings && currentCampSettings.area_name) || "Health Camp").trim();
        const ok = confirm(
            `Camp Exact GPS Pin Confirm Karein?\n\n` +
            `Camp Area: ${area}\n` +
            `Coordinates: ${g.lat}, ${g.lng}${g.acc ? ` (Accuracy ±${g.acc}m)` : ""}\n` +
            `Map: ${g.mapUrl}\n\n` +
            `Isse sirf Camp Location update hogi (timing/status change nahi hoga).`
        );
        if (!ok) return;
        await db.collection("settings").doc("camp_mode").set({
            camp_lat: g.lat,
            camp_lng: g.lng,
            camp_map_link: g.mapUrl,
            camp_gps_accuracy: g.acc || 0,
            camp_gps_updated_by: (currentStaff && currentStaff.email) || "staff",
            camp_gps_updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        showAdminToast(`Camp GPS pinned (±${g.acc || "?"}m)! Patients ko ab exact Map link dikhega.`, "success");
    } catch (err) {
        showMsg(err && err.message ? err.message : String(err), "GPS Error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = origHtml || '<i class="fas fa-map-marker-alt"></i> Pin Camp GPS'; }
        if (typeof syncAdminCampGpsUI === "function") syncAdminCampGpsUI();
    }
};
