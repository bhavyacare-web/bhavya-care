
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
// BHAVYA DIAGNOSTICS - PATIENT DASHBOARD ENGINE
// Part 1 of 3: Sections 1 to 4
// =======================================================

// =======================================================
// 1. FIREBASE CONFIGURATION & INITIALIZATION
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

let db = null;
let storage = null;
try {
    if (typeof firebase !== "undefined") {
        if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
        if (typeof firebase.firestore === "function") db = firebase.firestore();
        if (typeof firebase.storage === "function") storage = firebase.storage();
    }
} catch (e) {
    console.error("Init error:", e);
}

const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwIxSjlD6oVAGi4InT6Lb8RPg6NWrl7vpptoYrEG5HKPzPaadUp_0pVnN_1OZfJ7X_r/exec";
const GOOGLE_REVIEW_URL = "https://g.page/r/CVJ-y9iylxpfEBM/review";

let isUserVip = false;
let currentPlanStatus = "basic";
let currentVipEntitlements = { discount_enabled: true, include_blood_pkg: true, include_ecg_pft_pkg: true };
let hasDashTriggeredAutoExpiry = false;
let currentAuthUser = null;
let currentPatientDoc = null;
let globalBookingsData = [];
let globalCompletedReports = [];
let globalSupportTickets = [];
let globalNotificationsList = [];
let dashAllServices = [];
let dashCurrentSubCat = "all";
let dashPageCart = [];
let currentPrintableBillHtml = "";
let currentPrintableOrderId = "";

// Saved Family Members, VIP Edit Requests & Multiple Collection Addresses State
let dashSavedMembers = [];
let dashSavedAddresses = [];
let dashVipMembersList = [];
let dashVipEditRequests = [];
let dashAddrTempGps = { lat: "", lng: "", map_link: "" };

// Reschedule Modal State (30-min before collection rule)
let reschedSelectedDate = "";
let reschedSelectedTime = "";

// Live listener unsubscribers
let unsubPatient = null;
let unsubWallet = null;
let unsubBookingsUid = null;
let unsubBookingsMobile = null;
let unsubRetests = null;
let unsubTicketsUid = null;
let unsubTicketsMobile = null;
let unsubCampMode = null;
let unsubVipEdits = null;
let unsubNotifications = null;

let bookingsByUidMap = new Map();
let bookingsByMobileMap = new Map();
let retestByOrderMap = new Map();
let ticketsByUidMap = new Map();
let ticketsByMobileMap = new Map();

// =======================================================
// 2. SECURITY, AVATAR, DETAILED AGE, VIP EXPIRY & HELPERS
// =======================================================
function escapeHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function escapeRegex(str) {
    return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeOrderId(id) {
    return String(id || "").replace(/^#/, "").trim().toUpperCase();
}

function parseDashVipExpiryMillis(vd) {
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

function getDashDetailedAgeFromDob(dobStr) {
    if (typeof window.bhavyaGetDetailedAgeFromDob === "function") {
        return window.bhavyaGetDetailedAgeFromDob(dobStr);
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

function calcAgeFromDob(dobStr) {
    const det = getDashDetailedAgeFromDob(dobStr);
    if (det) return det.years;
    if (typeof window.bhavyaCalcAgeFromDob === "function") {
        return window.bhavyaCalcAgeFromDob(dobStr);
    }
    return "";
}

function formatDashMemberAge(member) {
    if (!member) return "";
    if (typeof window.bhavyaFormatMemberAge === "function") {
        const res = window.bhavyaFormatMemberAge(member);
        if (res) return res;
    }
    if (member.dob) {
        const det = getDashDetailedAgeFromDob(member.dob);
        if (det) return det.label;
    }
    if (member.age_display) return String(member.age_display);
    const y = Number(member.age_years ?? member.age ?? 0) || 0;
    const m = Number(member.age_months ?? 0) || 0;
    const d = Number(member.age_days ?? 0) || 0;
    if (y === 0 && m === 0 && d > 0) return `${d} ${d === 1 ? "Day" : "Days"}`;
    if (y === 0 && m > 0) return `${m} ${m === 1 ? "Month" : "Months"}`;
    if (y > 0 || m > 0) return `${y} ${y === 1 ? "Yr" : "Yrs"} ${m} ${m === 1 ? "Mo" : "Mos"}`;
    return "";
}

function hasValidDashMemberAge(member) {
    if (!member) return false;
    if (member.dob && getDashDetailedAgeFromDob(member.dob)) return true;
    if (member.age_display && String(member.age_display).trim() !== "") return true;
    const y = Number(member.age_years ?? member.age);
    const m = Number(member.age_months || 0);
    const d = Number(member.age_days || 0);
    if (!isNaN(y) && (y > 0 || m > 0 || d > 0)) return true;
    return false;
}

function formatDashShortDob(dobStr) {
    if (!dobStr) return "";
    const m = String(dobStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(dobStr);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${m[3]}-${months[parseInt(m[2], 10) - 1] || m[2]}-${m[1]}`;
}

function isPincodeHomeAvailable(pin) {
    const clean = String(pin || "").replace(/\D/g, "");
    if (clean.length !== 6) return false;
    return clean.startsWith("1245");
}

function getDashVipEntitlements(patient) {
    const raw = (patient && patient.vip_entitlements) ? patient.vip_entitlements : {};
    return {
        discount_enabled: raw.discount_enabled !== false,
        include_blood_pkg: raw.include_blood_pkg !== false,
        include_ecg_pft_pkg: raw.include_ecg_pft_pkg !== false
    };
}

function isDashVipDiscountEligible() {
    const planCache = (localStorage.getItem("bhavya_plan_cache") || currentPlanStatus || "basic").toLowerCase();
    const hasVipPlan = (isUserVip || planCache === "vip" || planCache === "pending");
    return hasVipPlan && currentVipEntitlements.discount_enabled !== false;
}

function isDashMemberVipLocked(member) {
    const isAccountVipOrPending = (currentPlanStatus === "vip" || currentPlanStatus === "pending");
    if (!isAccountVipOrPending || !member) return false;
    const nameLow = String(member.name || "").trim().toLowerCase();
    return !!(
        member.vip_locked === true ||
        member.is_vip_member === true ||
        (nameLow && dashVipMembersList.some(v => String(v || "").trim().toLowerCase() === nameLow))
    );
}

function createLocalAvatarSvg(name) {
    const clean = String(name || "P").trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    const initials = parts.length >= 2
        ? (parts[0][0] + parts[1][0]).toUpperCase()
        : (clean.slice(0, 2) || "BD").toUpperCase();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">
        <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0056b3"/><stop offset="100%" stop-color="#10b981"/></linearGradient></defs>
        <rect width="120" height="120" rx="24" fill="url(#g)"/>
        <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Inter,Arial,sans-serif" font-size="44" font-weight="800">${initials}</text>
    </svg>`;
    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function dashFormatText(text) {
    if (!text) return "";
    let cleanText = String(text).replace(/_/g, " ");
    let formatted = cleanText.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    const acronyms = /\b(cbc|esr|usg|mri|ecg|echo|ct|lft|kft|hba1c|tsh|t3|t4|ana|psa|hiv|hcv|bun|aptt|sgpt|sgot|vdrl|rbc|wbc|bchg|aec|anc|amh|ada|hbsag|crp|abp|ncv|emg|ssep|dlco|eeg|pft|nabl|nabh|crl|ved|bca)\b/gi;
    return formatted.replace(acronyms, match => match.toUpperCase());
}

function dashFormatPrice(price) {
    return (!price || isNaN(price)) ? 0 : parseFloat(Number(price).toFixed(2));
}

function generateCustomUserId(name, mobile) {
    const cleanName = String(name || "USR").replace(/[^a-zA-Z]/g, "").toUpperCase();
    const prefix = (cleanName + "XXX").slice(0, 3);
    const digits = String(mobile || "").replace(/\D/g, "").slice(-4) || Math.floor(1000 + Math.random() * 9000);
    return prefix + digits;
}

function syncPublicReferralCode() { /* Legacy referral disabled */ }

function normalizeServiceType(t) {
    return String(t || "").trim().toLowerCase().replace(/\s+/g, "_");
}

function isDiscountProfileService(s) {
    const norm = normalizeServiceType(s.service_type);
    return norm === "discount_profile" || norm === "vip_offer" || norm === "vip_special";
}

function isVipFreeServiceId(id) {
    const up = String(id || "").toUpperCase();
    return up === "VIP-FREE-001" || up === "VIP-FREE-002";
}

function isSurpriseService(s) {
    return normalizeServiceType(s.service_type) === "surprise_package" || String(s.service_id || "").startsWith("SURP-");
}

function clearAuthLocalStorage() {
    localStorage.removeItem("bhavya_uid");
    localStorage.removeItem("bhavya_mobile");
    localStorage.removeItem("bhavya_role");
    localStorage.removeItem("bhavya_user_id");
    localStorage.removeItem("bhavya_name");
    localStorage.removeItem("bhavya_plan_cache");
    localStorage.removeItem("bhavya_profile_cache");
    localStorage.removeItem("bhavyaCart");
    localStorage.removeItem("bhavya_cart_owner_uid");
}

function formatFirestoreDate(val) {
    if (!val) return "N/A";
    try {
        let d = (typeof val.toDate === "function") ? val.toDate() : (val.seconds ? new Date(val.seconds * 1000) : new Date(val));
        if (isNaN(d.getTime())) return String(val);

        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const yyyy = d.getFullYear();
        let hrs = d.getHours();
        const mins = String(d.getMinutes()).padStart(2, "0");
        const ampm = hrs >= 12 ? "PM" : "AM";
        hrs = hrs % 12 || 12;
        return `${dd}-${mm}-${yyyy} ${String(hrs).padStart(2, "0")}:${mins} ${ampm}`;
    } catch (e) {
        return String(val);
    }
}

function getTimestampMillis(val) {
    if (!val) return 0;
    try {
        if (typeof val.toMillis === "function") return val.toMillis();
        if (val.seconds) return val.seconds * 1000;
        const t = new Date(val).getTime();
        return isNaN(t) ? 0 : t;
    } catch (e) {
        return 0;
    }
}

const EMAIL_SENDERS = {
    contact: "Bhavya Diagnostics <contact@bhavyadiagnostics.com>",
    booking: "Bhavya Diagnostics Booking <booking@bhavyadiagnostics.com>",
    report: "Bhavya Diagnostics Reports <report@bhavyadiagnostics.com>"
};

async function sendAutoEmail({ type = "contact", to, subject, html, replyTo = "contact@bhavyadiagnostics.com" }) {
    if (!db || !to) return;
    const recipients = (Array.isArray(to) ? to : [to]).filter(e => e && String(e).includes("@"));
    if (recipients.length === 0) return;

    return db.collection("mail").add({
        from: EMAIL_SENDERS[type] || EMAIL_SENDERS.contact,
        replyTo: replyTo,
        to: recipients,
        message: { subject: subject, html: html }
    }).catch(err => console.error("Auto email error:", err));
}

function queueDashPushNotification({ uid = "", mobile = "", title, body, url = "/patient_dashboard/patient_dashboard.html", type = "vip" }) {
    if (!db || (!uid && !mobile)) return Promise.resolve();
    return db.collection("push_notifications").add({
        target: "user",
        uid: String(uid || ""),
        mobile: String(mobile || ""),
        title: String(title || "Bhavya Diagnostics"),
        body: String(body || ""),
        url: String(url),
        type: String(type),
        status: "pending",
        created_at: firebase.firestore.FieldValue.serverTimestamp()
    }).catch(() => {});
}

function showToast(message, type = "success") {
    let container = document.getElementById("toast-container");
    if (!container) {
        container = document.createElement("div");
        container.id = "toast-container";
        document.body.appendChild(container);
    }
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    let icon = type === "error" ? "fa-exclamation-circle" : (type === "info" ? "fa-info-circle" : "fa-check-circle");
    toast.innerHTML = `<i class="fas ${icon}"></i> <span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => { toast.remove(); }, 3200);
}

// =======================================================
// 3. INITIALIZATION, LIVE CAMP EXIT/RESTORE, AUTH & BELL
// =======================================================
document.addEventListener("DOMContentLoaded", () => {
    const maxToday = new Date().toISOString().split("T")[0];
    const memDobEl = document.getElementById("dashMemDob");
    if (memDobEl) memDobEl.max = maxToday;

    const defaultAv = createLocalAvatarSvg("User");
    document.querySelectorAll(".profile-img").forEach(img => { if (!img.getAttribute("src")) img.src = defaultAv; });
    const editPrev = document.getElementById("editProfilePreview");
    if (editPrev && !editPrev.getAttribute("src")) editPrev.src = defaultAv;

    const gRevLink = document.getElementById("googleReviewLinkBtn");
    if (gRevLink) gRevLink.href = GOOGLE_REVIEW_URL;

    try {
        let storedCart = localStorage.getItem("bhavyaCart");
        if (storedCart) dashPageCart = JSON.parse(storedCart);
    } catch (e) { dashPageCart = []; }

    updateGlobalCartBadge();
    refreshDashNotificationBellVisibility();
    startLiveCampDashListener();
    initAuthAndDashboard();
    loadDashboardPackages();
});

let dashLiveCampData = { active: false };

function getDashCampDismissKey(campData) {
    if (!campData) return "";
    return bhvGetUnifiedCampDismissKey(campData);
}

function setDashMenuCampDot(show) {
    const mobMenuBtn = document.getElementById("dashBottomMenuBtn") || document.querySelector(".bottom-nav .nav-item.mobile-only");
    if (!mobMenuBtn) return;

    let dot = document.getElementById("dashMenuCampDot");
    if (show) {
        if (!dot) {
            dot = document.createElement("span");
            dot.id = "dashMenuCampDot";
            dot.style.cssText = "position:absolute; top:3px; right:22%; width:9px; height:9px; border-radius:50%; background:#10b981; border:2px solid #ffffff; box-shadow:0 0 0 2px rgba(16,185,129,0.28);";
            mobMenuBtn.appendChild(dot);
        }
        dot.style.display = "block";
    } else if (dot) {
        dot.style.display = "none";
    }
}

function renderDashCampCardUI(campData) {
    dashLiveCampData = campData || { active: false };
    const card = document.getElementById("dashCampCard");
    const title = document.getElementById("dashCampTitle");
    const sub = document.getElementById("dashCampSub");
    const vipStrip = document.getElementById("dashCampVipStrip");
    const vipChips = document.getElementById("dashCampVipChips");
    const vipBtn = document.getElementById("dashCampVipBtn");
    const mobRestore = document.getElementById("mobileMenuCampRestore");
    const mobRestoreTxt = document.getElementById("mobileMenuCampText");
    const deskRestore = document.getElementById("desktopMenuCampRestore");
    const deskRestoreTxt = document.getElementById("desktopMenuCampText");
    if (!card) return;

    const isDesktop = window.innerWidth > 768;

    if (bhvIsCampLiveNow(dashLiveCampData)) {
        const area = String(dashLiveCampData.area_name || "Bahadurgarh").trim();
        const timing = String(dashLiveCampData.camp_date || "").trim();
        const campKey = getDashCampDismissKey(dashLiveCampData);
        const isDismissed = bhvIsUnifiedCampDismissed(dashLiveCampData);

        if (title) title.innerText = `Health Camp Live at ${area}`;
        if (sub) sub.innerText = timing
            ? `${timing} • Pre-book online & pay at the Health Camp desk (no home collection for camp bookings).`
            : "Pre-book online & pay at the Health Camp desk (no home collection for camp bookings).";

        const campVip1 = Number(dashLiveCampData.vip_1_price || 0);
        const campVip2 = Number(dashLiveCampData.vip_2_price || 0);
        const campVipExtra = Number(dashLiveCampData.vip_extra_member_price || 1600);
        const showVipOffer = (campVip1 > 0 || campVip2 > 0) && currentPlanStatus !== "vip" && currentPlanStatus !== "pending";

        if (vipStrip && vipChips && vipBtn) {
            if (showVipOffer) {
                let html = "";
                const chipStyle = "background:#fef3c7;color:#92400e;border:1px solid #fcd34d;padding:3px 8px;border-radius:7px;font-size:11px;font-weight:800;";
                if (campVip1 > 0) html += `<span style="${chipStyle}">1 Member: ₹${campVip1.toLocaleString("en-IN")}</span>`;
                if (campVip2 > 0) html += `<span style="${chipStyle}">2 Members: ₹${campVip2.toLocaleString("en-IN")}</span>`;
                html += `<span style="${chipStyle}">3rd+ Member: +₹${campVipExtra.toLocaleString("en-IN")}/person</span>`;
                vipChips.innerHTML = html;
                vipStrip.style.display = "block";
                vipBtn.style.display = "inline-flex";
            } else {
                vipStrip.style.display = "none";
                vipBtn.style.display = "none";
            }
        }

        if (typeof syncDashCampMapBtn === "function") syncDashCampMapBtn(dashLiveCampData);
        if (mobRestoreTxt) mobRestoreTxt.innerText = `Health Camp: ${area} — Show Offer`;
        if (deskRestoreTxt) deskRestoreTxt.innerText = `Health Camp (${area})`;

        if (isDismissed) {
            card.style.display = "none";
            if (mobRestore) mobRestore.style.display = "flex";
            if (deskRestore) deskRestore.style.display = isDesktop ? "flex" : "none";
            setDashMenuCampDot(true);
        } else {
            card.style.display = "flex";
            if (mobRestore) mobRestore.style.display = "none";
            if (deskRestore) deskRestore.style.display = "none";
            setDashMenuCampDot(false);
        }
    } else {
        card.style.display = "none";
        if (mobRestore) mobRestore.style.display = "none";
        if (deskRestore) deskRestore.style.display = "none";
        setDashMenuCampDot(false);
    }
}

window.exitDashCampCard = function () {
    const card = document.getElementById("dashCampCard");
    if (!card) return;

    const campKey = getDashCampDismissKey(dashLiveCampData);
    bhvSetUnifiedCampDismissed(dashLiveCampData, true);

    const mobMenuBtn = document.getElementById("dashBottomMenuBtn") || document.querySelector(".bottom-nav .nav-item.mobile-only");
    const deskRestore = document.getElementById("desktopMenuCampRestore");
    const sidebar = document.getElementById("sidebar");

    const mobRect = mobMenuBtn ? mobMenuBtn.getBoundingClientRect() : null;
    const isBottomMenuVisible = !!(mobRect && mobRect.width > 0 && mobRect.height > 0);

    let targetEl = isBottomMenuVisible ? mobMenuBtn : (deskRestore || sidebar);
    if (!isBottomMenuVisible && deskRestore) {
        deskRestore.style.display = "flex";
    }

    const fromRect = card.getBoundingClientRect();
    const targetRect = targetEl ? targetEl.getBoundingClientRect() : null;
    const toRect = (targetRect && targetRect.width > 0 && targetRect.height > 0)
        ? targetRect
        : { left: window.innerWidth - 52, top: window.innerHeight - 40, width: 44, height: 36 };

    const finishExit = () => {
        const mobRestore = document.getElementById("mobileMenuCampRestore");
        if (mobRestore) mobRestore.style.display = "flex";
        setDashMenuCampDot(true);
        if (targetEl) {
            targetEl.classList.remove("dash-menu-bounce");
            void targetEl.offsetWidth;
            targetEl.classList.add("dash-menu-bounce");
        }
        showToast("Camp offer moved to Menu. Tap Menu anytime to view it.", "info");
    };

    if (fromRect.width === 0 || fromRect.height === 0) {
        card.style.display = "none";
        finishExit();
        return;
    }

    const flyer = document.createElement("div");
    flyer.style.cssText = `
        position: fixed; z-index: 999999; pointer-events: none;
        left: ${fromRect.left}px; top: ${fromRect.top}px;
        width: ${fromRect.width}px; height: ${fromRect.height}px;
        border-radius: 16px; border: 2px solid #10b981;
        background: linear-gradient(135deg, #ecfdf5 0%, #a7f3d0 100%);
        box-shadow: 0 14px 30px rgba(16, 185, 129, 0.4);
        display: flex; align-items: center; justify-content: center; gap: 8px;
        color: #065f46; font-weight: 800; font-size: 14px;
        transform-origin: center center;
        will-change: transform, opacity;
    `;
    flyer.innerHTML = `<i class="fas fa-campground"></i><span>Moving to Menu...</span>`;
    document.documentElement.appendChild(flyer);

    card.style.display = "none";

    const dx = (toRect.left + toRect.width / 2) - (fromRect.left + fromRect.width / 2);
    const dy = (toRect.top + toRect.height / 2) - (fromRect.top + fromRect.height / 2);

    let done = false;
    const cleanup = () => {
        if (done) return;
        done = true;
        flyer.remove();
        finishExit();
    };

    if (typeof flyer.animate === "function") {
        const anim = flyer.animate(
            [
                { transform: "translate3d(0px, 0px, 0) scale(1)", opacity: 1, borderRadius: "16px" },
                { transform: `translate3d(${dx * 0.45}px, ${dy * 0.45}px, 0) scale(0.55)`, opacity: 0.85, borderRadius: "28px", offset: 0.5 },
                { transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.12)`, opacity: 0.15, borderRadius: "999px" }
            ],
            { duration: 680, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }
        );
        anim.onfinish = cleanup;
        setTimeout(cleanup, 780);
    } else {
        setTimeout(cleanup, 250);
    }
};

window.restoreDashCampCard = function (e) {
    if (e && typeof e.preventDefault === "function") e.preventDefault();
    if (e && typeof e.stopPropagation === "function") e.stopPropagation();

    // 1. Clear BOTH unified dismiss keys so card is guaranteed not dismissed
    try {
        localStorage.removeItem("bhavya_camp_dismissed_id");
        localStorage.removeItem("bhavya_dash_camp_dismissed_id");
    } catch (err) {}
    if (typeof bhvSetUnifiedCampDismissed === "function") {
        bhvSetUnifiedCampDismissed(dashLiveCampData, false);
    }

    // 2. Close mobile bottom menu sheet cleanly (without toggling it open)
    try {
        const sheet = document.getElementById("mobileMenuSheet");
        const backdrop = document.getElementById("menuBackdrop");
        const isOpen = !!(sheet && (sheet.classList.contains("active") || sheet.classList.contains("show") || sheet.classList.contains("open")));
        if (isOpen && typeof toggleMobileMenu === "function") {
            toggleMobileMenu();
        }
        if (sheet) sheet.classList.remove("active", "show", "open");
        if (backdrop) backdrop.classList.remove("active", "show", "open");
        document.body.style.overflow = "";
    } catch (err) {}

    // 3. Switch back to Overview (Home) tab where #dashCampCard sits
    try {
        const ovNav = document.querySelector('.nav-item[data-tab="overview"]');
        if (typeof switchTab === "function") switchTab("overview", ovNav || null);
    } catch (err) {}

    // 4. Re-render and force card visible
    if (typeof renderDashCampCardUI === "function") {
        renderDashCampCardUI(dashLiveCampData);
    }
    const card = document.getElementById("dashCampCard");
    const mobRestore = document.getElementById("mobileMenuCampRestore");
    const deskRestore = document.getElementById("desktopMenuCampRestore");
    const isLive = (typeof bhvIsCampLiveNow === "function")
        ? bhvIsCampLiveNow(dashLiveCampData)
        : !!(dashLiveCampData && dashLiveCampData.active === true);

    if (card && isLive) {
        card.style.display = "flex";
        if (mobRestore) mobRestore.style.display = "none";
        if (deskRestore) deskRestore.style.display = "none";
        if (typeof setDashMenuCampDot === "function") setDashMenuCampDot(false);
        setTimeout(() => {
            try { card.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (err) {}
        }, 120);
        if (typeof showToast === "function") {
            showToast("Health Camp offer dashboard par wapas aa gaya hai!", "success");
        }
    } else if (typeof showToast === "function") {
        showToast("Health Camp abhi live nahi hai.", "info");
    }
};

window.addEventListener("resize", () => {
    if (dashLiveCampData && dashLiveCampData.active) {
        renderDashCampCardUI(dashLiveCampData);
    }
});

function startLiveCampDashListener() {
    try {
        const cached = localStorage.getItem("bhavya_camp_mode_cache");
        if (cached) renderDashCampCardUI(JSON.parse(cached));
    } catch (e) {}

    if (!db) return;
    if (unsubCampMode) unsubCampMode();
    unsubCampMode = db.collection("settings").doc("camp_mode").onSnapshot((doc) => {
        const data = doc.exists ? doc.data() : { active: false };
        try { localStorage.setItem("bhavya_camp_mode_cache", JSON.stringify(data)); } catch (e) {}
        renderDashCampCardUI(data);
    }, (err) => console.warn("Camp dashboard listener:", err.message));
}

function initAuthAndDashboard() {
    if (typeof firebase === "undefined" || !firebase.auth) {
        showToast("Authentication module unavailable.", "error");
        return;
    }

    let authHandled = false;
    firebase.auth().onAuthStateChanged(async (user) => {
        if (authHandled) return;
        authHandled = true;

        if (!user) {
            clearAuthLocalStorage();
            const fromChrome = new URLSearchParams(window.location.search).get("browser") === "chrome";
            window.location.replace("../index.html?from=patient-dashboard" + (fromChrome ? "&browser=chrome" : ""));
            return;
        }

        currentAuthUser = user;
        startRealtimeDashboard(user);
    });
}

function stopRealtimeListeners() {
    [
        unsubPatient, unsubWallet, unsubBookingsUid, unsubBookingsMobile,
        unsubRetests, unsubTicketsUid, unsubTicketsMobile, unsubCampMode,
        unsubVipEdits, unsubNotifications
    ].forEach(fn => {
        try { if (typeof fn === "function") fn(); } catch (e) {}
    });
}

// Logout Confirmation Modal (Yes / No)
function promptLogoutConfirm() {
    const modal = document.getElementById("logoutConfirmModal");
    if (modal) {
        modal.style.display = "block";
    } else if (confirm("Are you sure you want to logout?")) {
        logoutDashboard();
    }
}

function closeLogoutConfirmModal() {
    const modal = document.getElementById("logoutConfirmModal");
    if (modal) modal.style.display = "none";
}

async function confirmLogoutDashboard() {
    const btn = document.getElementById("btnConfirmLogoutYes");
    if (btn) {
        btn.disabled = true;
        btn.innerText = "Logging out...";
    }
    closeLogoutConfirmModal();
    await logoutDashboard();
}

async function logoutDashboard() {
    stopRealtimeListeners();
    try {
        clearAuthLocalStorage();
        if (typeof firebase !== "undefined" && firebase.auth) {
            await firebase.auth().signOut();
        }
    } catch (err) {
        console.error("Sign out error:", err);
    } finally {
        clearAuthLocalStorage();
        window.location.replace("../index.html");
    }
}

// Notification Bell (Visible when Notifications ON — Shows Recent 10)
function isDashNotificationsEnabled() {
    const browserGranted = (typeof Notification !== "undefined" && Notification.permission === "granted");
    const docPushEnabled = !!(currentPatientDoc && currentPatientDoc.push_enabled === true);
    const hasRecentNotifs = globalNotificationsList.length > 0;
    return browserGranted || docPushEnabled || hasRecentNotifs;
}

function refreshDashNotificationBellVisibility() {
    const enabled = isDashNotificationsEnabled();
    const mobBtn = document.getElementById("mobileNotifBellBtn");
    const deskBtn = document.getElementById("desktopNotifBellBtn");

    if (mobBtn) mobBtn.style.display = enabled ? "inline-flex" : "none";
    if (deskBtn) deskBtn.style.display = enabled ? "inline-flex" : "none";

    if (!enabled) return;

    const lastSeenTs = Number(localStorage.getItem("bhavya_last_notif_seen_ts") || 0);
    const recent10 = globalNotificationsList.slice(0, 10);
    const unreadCount = recent10.filter(n => n.ts > lastSeenTs).length;

    ["mobileNotifBadge", "desktopNotifBadge"].forEach(id => {
        const badge = document.getElementById(id);
        if (!badge) return;
        if (unreadCount > 0) {
            badge.innerText = unreadCount > 9 ? "10" : String(unreadCount);
            badge.style.display = "flex";
        } else {
            badge.style.display = "none";
        }
    });
}

function openNotificationsModal() {
    const modal = document.getElementById("notificationsModal");
    const listEl = document.getElementById("notifModalList");
    const summaryEl = document.getElementById("notifUnreadSummary");
    if (!modal || !listEl) return;

    const lastSeenTs = Number(localStorage.getItem("bhavya_last_notif_seen_ts") || 0);
    const recent10 = globalNotificationsList.slice(0, 10);

    if (summaryEl) {
        summaryEl.innerText = recent10.length > 0
            ? `Showing ${recent10.length} most recent notification${recent10.length === 1 ? "" : "s"}`
            : "Latest 10 updates from Bhavya Diagnostics";
    }

    if (recent10.length === 0) {
        listEl.innerHTML = `<div style="text-align:center; padding:30px 14px; color:#94a3b8; font-size:13px; font-weight:600;">
            <i class="far fa-bell-slash" style="font-size:26px; margin-bottom:8px; display:block;"></i>
            No notifications received yet.
        </div>`;
    } else {
        listEl.innerHTML = recent10.map(n => {
            const isUnread = n.ts > lastSeenTs;
            return `
                <div class="notif-item ${isUnread ? "unread" : ""}">
                    <div class="notif-item-title">${escapeHtml(n.title || "Bhavya Diagnostics")}</div>
                    <div class="notif-item-body">${escapeHtml(n.body || "")}</div>
                    <div class="notif-item-time"><i class="far fa-clock"></i> ${escapeHtml(n.dateStr)}</div>
                </div>`;
        }).join("");
    }

    modal.style.display = "block";

    const latestTs = recent10.length > 0 ? Math.max(Date.now(), recent10[0].ts) : Date.now();
    try { localStorage.setItem("bhavya_last_notif_seen_ts", String(latestTs)); } catch (e) {}
    refreshDashNotificationBellVisibility();
}

function computeDashCartTotal(items) {
    if (!Array.isArray(items) || items.length === 0) return 0;
    return items.reduce((sum, it) => {
        if (!it || typeof it !== "object") return sum;
        const sid = String(it.service_id || "").toUpperCase();
        if (typeof isVipFreeServiceId === "function" && isVipFreeServiceId(sid)) return sum;
        if (it.is_duplicate_covered) return sum;
        const p = Number(it.price ?? it.basic_price ?? it.service_price ?? 0);
        const q = Math.max(1, Number(it.qty || 1));
        return sum + (Number.isFinite(p) && p > 0 ? p * q : 0);
    }, 0);
}

function updateGlobalCartBadge() {
    try {
        dashPageCart = JSON.parse(localStorage.getItem("bhavyaCart")) || [];
        if (!Array.isArray(dashPageCart)) dashPageCart = [];
        const totalItems = dashPageCart.length;
        const totalAmt = Math.round(computeDashCartTotal(dashPageCart));
        const badge = document.getElementById("globalCartBadge");
        if (badge) { badge.innerText = String(totalItems); badge.style.display = totalItems > 0 ? "flex" : "none"; }
        const bar = document.getElementById("dashBottomCartBar");
        const txt = document.getElementById("dashBottomCartText");
        if (bar) {
            if (totalItems > 0) {
                if (txt) txt.innerHTML = (totalItems === 1 ? "1 Item" : (totalItems + " Items")) + " &bull; ₹" + totalAmt.toLocaleString("en-IN");
                bar.style.display = "flex";
            } else {
                bar.style.display = "none";
            }
        }
        if (document.body) document.body.classList.toggle("has-dash-cart-bar", totalItems > 0);
    } catch (e) {}
}

function goToGlobalCart() {
    let cart = JSON.parse(localStorage.getItem("bhavyaCart")) || [];
    window.location.href = cart.length > 0 ? "../booking/booking.html?view=cart" : "../booking/booking.html";
}

function toggleMobileMenu() {
    const sheet = document.getElementById("mobileMenuSheet");
    const backdrop = document.getElementById("menuBackdrop");
    if (sheet && backdrop) {
        sheet.classList.toggle("active");
        backdrop.classList.toggle("active");
    }
}

function safeSetText(id, text) { const el = document.getElementById(id); if (el) el.innerText = text; }
function safeSetValue(id, val) { const el = document.getElementById(id); if (el && val !== undefined && val !== null) el.value = val; }

function switchTab(tabId, clickedEl) {
    const contents = document.getElementsByClassName("tab-content");
    for (let i = 0; i < contents.length; i++) contents[i].classList.remove("active");
    document.querySelectorAll(".nav-item").forEach(link => link.classList.remove("active"));
    const selectedTab = document.getElementById(tabId);
    if (selectedTab) selectedTab.classList.add("active");

    if (clickedEl && clickedEl.classList && clickedEl.classList.contains("nav-item")) {
        clickedEl.classList.add("active");
    } else {
        const activeNav = document.querySelector(`.nav-item[data-tab="${tabId}"]`);
        if (activeNav) activeNav.classList.add("active");
    }
    const mainEl = document.querySelector(".main-content");
    if (mainEl && !(tabId === "overview" && window.__bhvFocusVipPackagesPending)) mainEl.scrollTop = 0;
}

function openDashManagerSection(sectionType) {
    switchTab("profile");
    setTimeout(() => {
        const targetId = sectionType === "addresses" ? "dashSavedAddressesSection" : "dashSavedMembersSection";
        const el = document.getElementById(targetId);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        if (sectionType === "members" && dashSavedMembers.length === 0) {
            openDashMemberForm();
        } else if (sectionType === "addresses" && dashSavedAddresses.length === 0) {
            openDashAddressForm();
        }
    }, 80);
}

// =======================================================
// 4. SMART DASHBOARD SEARCH (INFO ICON ON EVERY TEST & PACKAGE)
// =======================================================
function handleGlobalSearch(e) {
    if (e.key === "Enter") executeGlobalSearch();
}

function executeGlobalSearch() {
    let query = document.getElementById("globalTestSearch").value.trim();
    if (query) {
        window.location.href = `../booking/booking.html?search=${encodeURIComponent(query)}`;
    } else {
        window.location.href = "../booking/booking.html";
    }
}

function handleDashLiveSearch() {
    const ov = document.getElementById("dashSearchOverlay");
    const ovActive = !!(ov && ov.classList.contains("active"));
    const mainInp = document.getElementById("globalTestSearch");
    const ovInp = document.getElementById("dashOverlaySearchInput");
    const input = (ovActive && ovInp) ? ovInp : mainInp;
    const box = (ovActive && document.getElementById("dashOverlaySearchResults")) ? document.getElementById("dashOverlaySearchResults") : document.getElementById("dashSearchResults");
    if (!input || !box) return;
    if (ovActive && mainInp && ovInp) mainInp.value = ovInp.value;
    const cnt = document.getElementById("dashOverlayCartCount");
    if (cnt && typeof dashPageCart !== "undefined") cnt.innerText = String(dashPageCart.length || 0);

    const query = input.value.toLowerCase().trim();
    if (dashAllServices.length === 0) {
        box.style.display = "none";
        return;
    }

    const isPkgType = (s) => {
        const t = normalizeServiceType(s.service_type);
        return t === "profile" || t === "package" || t === "discount_profile" || t === "health_package";
    };

    const isVip = isDashVipDiscountEligible();

    const renderSearchRow = (s, isPkg, includesTag = false) => {
        const basicPrice = dashFormatPrice(s.basic_price || s.service_price);
        const rawVip = dashFormatPrice(s.vip_price);
        const vipPrice = (rawVip > 0 && rawVip <= basicPrice) ? rawVip : basicPrice;
        const price = isVip ? vipPrice : basicPrice;
        const mrp = dashFormatPrice(s.service_price);
        const saved = Math.max(0, Math.round(mrp - price));
        const extraVipSave = Math.max(0, Math.round(basicPrice - vipPrice));
        const sId = String(s.service_id).replace(/'/g, "\\'");
        const safeName = dashFormatText(s.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const safeType = String(s.service_type || "").replace(/'/g, "\\'");
        const infoIconHtml = ` <i class="fas fa-info-circle" style="color:var(--primary);font-size:13px;cursor:pointer;margin-left:4px;vertical-align:middle;" onclick="event.stopPropagation(); showDashPopup('${sId}')" title="View test details"></i>`;
        const pkgBadge = isPkg
            ? `<span style="background:#e0f2fe;color:#0284c7;font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:5px;margin-left:5px;vertical-align:middle;">PACKAGE${s.number_of_test ? " • " + escapeHtml(s.number_of_test) + " Tests" : ""}</span>${infoIconHtml}`
            : infoIconHtml;
        const includedNote = (isPkg && includesTag)
            ? `<div style="font-size:11px;color:#059669;font-weight:700;margin-top:2px;"><i class="fas fa-check-circle"></i> Includes this test</div>` : "";
        const dualRatesHtml = isVip
            ? `<div class="bhv-dual-rates"><span class="bhv-rate-main vip-main"><i class="fas fa-crown"></i> VIP ₹${vipPrice}</span><span class="bhv-rate-sub basic-sub">Basic ${extraVipSave > 0 ? `<del>₹${basicPrice}</del>` : `₹${basicPrice}`}</span></div>`
            : `<div class="bhv-dual-rates"><span class="bhv-rate-main">₹${basicPrice}</span><a href="../vip/vip_member.html" onclick="event.stopPropagation();try{sessionStorage.removeItem('bhavya_vip_camp_mode');}catch(e){}" class="bhv-rate-sub vip-sub" style="text-decoration:none;cursor:pointer;"><i class="fas fa-crown"></i> VIP ₹${vipPrice}</a></div>`;
        const inCart = dashPageCart.some(c => String(c.service_id) === String(s.service_id));
        const actionHtml = inCart
            ? `<button type="button" class="ds-added-btn" onclick="event.stopPropagation(); updateDashCartQty('${sId}', -1, ${price}, '${safeName}', '${safeType}'); handleDashLiveSearch();">✓ Added</button>`
            : `<button type="button" class="ds-add-btn" onclick="event.stopPropagation(); updateDashCartQty('${sId}', 1, ${price}, '${safeName}', '${safeType}'); handleDashLiveSearch();">ADD +</button>`;
        return `<div class="ds-row">
                    <div class="ds-left" onclick="window.location.href='../booking/booking.html?search=${encodeURIComponent(dashFormatText(s.service_name))}'">
                        <span class="ds-name">${escapeHtml(dashFormatText(s.service_name))}${pkgBadge}</span>
                        ${dualRatesHtml}
                        ${saved > 0 ? `<div class="bhv-sr-mrp">Save ₹${saved} &bull; <del style="color:#94a3b8;">MRP ₹${mrp}</del></div>` : ""}
                        ${includedNote}
                    </div>
                    ${actionHtml}
                </div>`;
    };

    let html = "";
    const pool = dashAllServices.filter(s => !isVipFreeServiceId(s.service_id) && !isSurpriseService(s));

    if (query.length === 0) {
        const keywords = ["cbc", "thyroid", "hba1c", "lipid", "lft", "kft", "vitamin d", "full body"];
        let popular = [];
        keywords.forEach(k => {
            const m = pool.find(s => !popular.includes(s) && String(s.service_name || "").toLowerCase().startsWith(k));
            if (m) popular.push(m);
        });
        popular = popular.slice(0, 6);
        if (popular.length === 0) popular = pool.slice(0, 6);

        html += `<div style="padding:8px 14px; background:#f8fafc; font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase;">🔥 Popular Tests &amp; Packages</div>`;
        popular.forEach(s => { html += renderSearchRow(s, isPkgType(s), false); });
    } else {
        const ranked = (typeof window.bhavyaSmartSearch === "function")
            ? window.bhavyaSmartSearch(pool, query)
            : pool.filter(s =>
                String(s.service_name || "").toLowerCase().includes(query) ||
                String(s.second_name || "").toLowerCase().includes(query)
              );

        const tests = ranked.filter(s => !isPkgType(s)).slice(0, 6);

        const pkgMap = new Map();
        ranked.filter(s => isPkgType(s)).forEach(pkg => {
            pkgMap.set(String(pkg.service_id), { pkg, score: 100, includesTag: false });
        });

        if (query.length >= 2) {
            const genericStopWords = new Set(["test", "tests", "profile", "package", "panel", "blood", "serum", "total", "level", "count", "checkup", "complete", "basic", "screen", "screening"]);
            const qWordRegex = new RegExp(`(?:^|[\\s,(\\/\\-+])${escapeRegex(query)}`, "i");

            const matchedTestTerms = [];
            tests.slice(0, 3).forEach(t => {
                const rawName = String(t.service_name || "").toLowerCase().trim();
                const cleanBase = rawName.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
                if (cleanBase.length >= 3 && !genericStopWords.has(cleanBase)) {
                    matchedTestTerms.push(cleanBase);
                }
                const parenMatches = rawName.match(/\(([^)]+)\)/g) || [];
                parenMatches.forEach(m => {
                    const inner = m.replace(/[()]/g, "").trim();
                    if (inner.length >= 3 && !genericStopWords.has(inner)) {
                        matchedTestTerms.push(inner);
                    }
                });
            });
            const uniqueTestTerms = [...new Set(matchedTestTerms)];

            pool.forEach(s => {
                if (!isPkgType(s)) return;
                const pid = String(s.service_id);
                const descText = String(s.description || "")
                    .replace(/<br\s*\/?>/gi, " , ")
                    .replace(/<[^>]+>/g, " ")
                    .toLowerCase();
                const secondText = String(s.second_name || "").toLowerCase();
                const combined = `${descText} , ${secondText}`;

                let matchedByInclude = false;
                let score = 0;

                if (qWordRegex.test(combined)) {
                    matchedByInclude = true;
                    score = 80;
                } else if (uniqueTestTerms.some(term => new RegExp(`(?:^|[\\s,(\\/\\-+])${escapeRegex(term)}(?:$|[\\s,)\\/\\-+])`, "i").test(combined))) {
                    matchedByInclude = true;
                    score = 65;
                }

                if (matchedByInclude) {
                    if (pkgMap.has(pid)) pkgMap.get(pid).includesTag = true;
                    else pkgMap.set(pid, { pkg: s, score, includesTag: true });
                }
            });
        }

        const pkgs = Array.from(pkgMap.values())
            .sort((a, b) => (b.score - a.score) || (dashFormatPrice(a.pkg.basic_price || a.pkg.service_price) - dashFormatPrice(b.pkg.basic_price || b.pkg.service_price)))
            .slice(0, 6);

        if (tests.length === 0 && pkgs.length === 0) {
            const waHref = "https://wa.me/918950112467?text=" + encodeURIComponent(`Hi Bhavya Diagnostics, I could not find "${query}" online. I want to share my prescription for booking.`);
            box.innerHTML = `<div class="bhv-search-miss-box">
                <div class="bhv-search-miss-title">No tests or packages found for "${escapeHtml(query)}".</div>
                <div class="bhv-search-miss-sub">Share your doctor's prescription and our team will book the exact tests for you.</div>
                <div class="bhv-search-miss-actions">
                    <a href="../prescription.html" class="bhv-miss-btn rx"><i class="fas fa-file-upload"></i> Upload Prescription</a>
                    <a href="${waHref}" target="_blank" rel="noopener noreferrer" class="bhv-miss-btn wa"><i class="fab fa-whatsapp"></i> WhatsApp Prescription</a>
                </div>
            </div>`;
            box.style.display = "block";
            return;
        }
        if (tests.length > 0) {
            html += `<div style="padding:7px 14px; background:#f8fafc; font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase;">🧪 Matching Tests</div>`;
            tests.forEach(s => { html += renderSearchRow(s, false, false); });
        }
        if (pkgs.length > 0) {
            const hasIncluded = pkgs.some(x => x.includesTag);
            html += `<div style="padding:7px 14px; background:#eff6ff; font-size:11px; font-weight:800; color:#2563eb; text-transform:uppercase;">📦 ${hasIncluded ? "Related Packages (Includes This Test)" : "Matching Packages"}</div>`;
            pkgs.forEach(x => { html += renderSearchRow(x.pkg, true, x.includesTag); });
        }
    }

    html += `<div style="padding:11px; text-align:center; background:#f8fafc; cursor:pointer; color:var(--primary); font-size:12.5px; font-weight:800;" onclick="goToBookingPortalFromSearch()">View all in Booking Portal <i class="fas fa-arrow-right"></i></div>`;
    box.innerHTML = html;
    box.style.display = "block";
}

document.addEventListener("click", (e) => {
    const wrap = document.getElementById("dashSearchBoxWrap");
    const box = document.getElementById("dashSearchResults");
    if (wrap && box && !wrap.contains(e.target)) {
        box.style.display = "none";
    }
});
// =======================================================
// BHAVYA DIAGNOSTICS - PATIENT DASHBOARD ENGINE
// Part 2 of 3: Sections 5 to 10
// =======================================================

// =======================================================
// 5. SAVED FAMILY MEMBERS (DOB OR AGE + VIP EDIT REQUEST) & ADDRESSES
// =======================================================
function getLatestVipEditReqForMember(member) {
    if (!member || !Array.isArray(dashVipEditRequests) || dashVipEditRequests.length === 0) return null;
    const mid = String(member.id || "").trim();
    const mNameLow = String(member.name || "").trim().toLowerCase();

    return dashVipEditRequests.find(r => {
        if (String(r.request_type || "").toLowerCase() === "add_vip_member") return false;
        if (mid && r.member_id && String(r.member_id) === mid) return true;
        if (mNameLow && r.old_name && String(r.old_name).trim().toLowerCase() === mNameLow) return true;
        if (mNameLow && r.applied_name && String(r.applied_name).trim().toLowerCase() === mNameLow) return true;
        return false;
    }) || null;
}

function ensureDashVipEditModal() {
    if (document.getElementById("dashVipEditReqModal")) return;

    const maxToday = new Date().toISOString().split("T")[0];
    const overlay = document.createElement("div");
    overlay.id = "dashVipEditReqModal";
    overlay.style.cssText =
        "display:none; position:fixed; inset:0; background:rgba(15,23,42,0.68); z-index:99995; align-items:center; justify-content:center; padding:14px; backdrop-filter:blur(4px);";
    overlay.innerHTML = `
        <div style="background:#ffffff; width:100%; max-width:440px; border-radius:20px; padding:22px 20px; max-height:90vh; overflow-y:auto; position:relative; box-shadow:0 24px 55px rgba(15,23,42,0.32); font-family:'Inter',sans-serif;">
            <button type="button" onclick="closeDashVipEditRequestModal()" aria-label="Close" style="position:absolute; top:14px; right:14px; border:none; background:#f1f5f9; color:#64748b; width:32px; height:32px; border-radius:50%; font-size:16px; cursor:pointer; font-weight:800;">&times;</button>
            <h3 style="margin:0 0 6px; font-size:17.5px; font-weight:800; color:#0056b3;">
                <i class="fas fa-user-edit" style="color:#d97706;"></i> Request VIP Member Correction
            </h3>
            <p style="margin:0 0 12px; font-size:12px; color:#64748b; line-height:1.5;">
                VIP members are locked for security. Submit a correction request below — once verified by our team, your Profile &amp; VIP ID Card will update automatically.
            </p>

            <input type="hidden" id="dverMemberId">
            <input type="hidden" id="dverOldName">
            <input type="hidden" id="dverOldDob">
            <input type="hidden" id="dverOldGender">

            <div style="background:#fffbeb; border:1px solid #fde68a; border-radius:11px; padding:10px 12px; margin-bottom:12px; font-size:12px; color:#92400e; line-height:1.55;">
                <div style="font-size:10.5px; font-weight:800; text-transform:uppercase; margin-bottom:3px;"><i class="fas fa-lock"></i> Current Locked Details</div>
                <div id="dverCurrentSummary">-</div>
            </div>

            <label style="display:block; font-size:12px; font-weight:700; color:#334155; margin:8px 0 4px;">Corrected Full Name *</label>
            <input type="text" id="dverNewName" placeholder="Enter corrected full name" style="width:100%; padding:11px 12px; border:1.5px solid #cbd5e1; border-radius:10px; font-size:13.5px; font-weight:600; outline:none; background:#f8fafc; color:#0f172a; box-sizing:border-box;">

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:4px;">
                <div>
                    <label style="display:block; font-size:12px; font-weight:700; color:#334155; margin:8px 0 4px;">Corrected DOB</label>
                    <input type="date" id="dverNewDob" max="${maxToday}" style="width:100%; padding:10px 10px; border:1.5px solid #cbd5e1; border-radius:10px; font-size:13px; font-weight:600; outline:none; background:#f8fafc; color:#0f172a; box-sizing:border-box;">
                </div>
                <div>
                    <label style="display:block; font-size:12px; font-weight:700; color:#334155; margin:8px 0 4px;">Corrected Gender</label>
                    <select id="dverNewGender" style="width:100%; padding:10px 10px; border:1.5px solid #cbd5e1; border-radius:10px; font-size:13px; font-weight:600; outline:none; background:#f8fafc; color:#0f172a; box-sizing:border-box;">
                        <option value="">Keep Existing</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                    </select>
                </div>
            </div>

            <label style="display:block; font-size:12px; font-weight:700; color:#334155; margin:10px 0 4px;">Reason for Correction *</label>
            <textarea id="dverReason" rows="2" placeholder="e.g. Spelling mistake in name / Wrong DOB entered" style="width:100%; padding:10px 12px; border:1.5px solid #cbd5e1; border-radius:10px; font-size:13px; font-weight:600; outline:none; background:#f8fafc; color:#0f172a; box-sizing:border-box; resize:vertical;"></textarea>

            <div style="font-size:11px; color:#64748b; margin-top:8px; line-height:1.45;">
                <i class="fas fa-info-circle" style="color:#0056b3;"></i> Note: Only spelling, DOB, or gender corrections for the same covered VIP person are permitted (transferring VIP to a different person is not allowed).
            </div>

            <div style="display:flex; gap:10px; margin-top:14px;">
                <button type="button" onclick="closeDashVipEditRequestModal()" style="flex:0.7; border:none; background:#f1f5f9; color:#475569; padding:12px; border-radius:11px; font-size:13.5px; font-weight:800; cursor:pointer;">Cancel</button>
                <button type="button" id="btnSubmitDashVipEdit" onclick="submitDashVipEditRequest()" style="flex:1.4; border:none; background:linear-gradient(135deg,#0056b3 0%,#1d4ed8 100%); color:#ffffff; padding:12px; border-radius:11px; font-size:13.5px; font-weight:800; cursor:pointer;">
                    <i class="fas fa-paper-plane"></i> Submit Request
                </button>
            </div>
        </div>
    `;

    overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeDashVipEditRequestModal();
    });
    document.body.appendChild(overlay);
}

window.openDashVipEditRequestModal = function (memberId) {
    const member = dashSavedMembers.find(m => String(m.id) === String(memberId));
    if (!member) {
        showToast("VIP member details not found.", "error");
        return;
    }

    const existingReq = getLatestVipEditReqForMember(member);
    if (existingReq && String(existingReq.status || "").toLowerCase() === "pending") {
        showToast("An edit request for this VIP member is already under review by our verification team.", "info");
        return;
    }

    ensureDashVipEditModal();

    document.getElementById("dverMemberId").value = member.id || "";
    document.getElementById("dverOldName").value = member.name || "";
    document.getElementById("dverOldDob").value = member.dob || "";
    document.getElementById("dverOldGender").value = member.gender || "";

    const oldMetaParts = [
        `<strong>Name:</strong> ${escapeHtml(member.name || "-")}`,
        `<strong>DOB/Age:</strong> ${escapeHtml(member.dob ? formatDashShortDob(member.dob) : (formatDashMemberAge(member) || "Not set"))}`,
        `<strong>Gender:</strong> ${escapeHtml(member.gender || "Not set")}`
    ];
    document.getElementById("dverCurrentSummary").innerHTML = oldMetaParts.join(" &nbsp;|&nbsp; ");

    document.getElementById("dverNewName").value = member.name || "";
    document.getElementById("dverNewDob").value = member.dob || "";
    document.getElementById("dverNewGender").value = member.gender || "";
    document.getElementById("dverReason").value = "";

    const modal = document.getElementById("dashVipEditReqModal");
    if (modal) modal.style.display = "flex";
};

window.openDashVipEditByName = function (memberName) {
    const low = String(memberName || "").trim().toLowerCase();
    const found = dashSavedMembers.find(m => String(m.name || "").trim().toLowerCase() === low);
    const vipModal = document.getElementById("vip-details-modal");
    if (vipModal) vipModal.style.display = "none";

    if (found) window.openDashVipEditRequestModal(found.id);
    else openDashManagerSection("members");
};

window.closeDashVipEditRequestModal = function () {
    const modal = document.getElementById("dashVipEditReqModal");
    if (modal) modal.style.display = "none";
};

window.submitDashVipEditRequest = async function () {
    if (!db || !currentAuthUser) {
        showToast("Please login again to submit request.", "error");
        return;
    }

    const memberId = String(document.getElementById("dverMemberId")?.value || "").trim();
    const oldName = String(document.getElementById("dverOldName")?.value || "").trim();
    const oldDob = String(document.getElementById("dverOldDob")?.value || "").trim();
    const oldGender = String(document.getElementById("dverOldGender")?.value || "").trim();

    const newName = String(document.getElementById("dverNewName")?.value || "").trim();
    const newDob = String(document.getElementById("dverNewDob")?.value || "").trim();
    const newGender = String(document.getElementById("dverNewGender")?.value || "").trim();
    const reason = String(document.getElementById("dverReason")?.value || "").trim();

    if (!newName) {
        showToast("Please enter the corrected Full Name.", "error");
        return;
    }
    if (!reason) {
        showToast("Please enter a short reason for this correction.", "error");
        return;
    }

    const sameName = newName.toLowerCase() === oldName.toLowerCase();
    const sameDob = newDob === oldDob;
    const sameGender = (newGender || oldGender) === oldGender;
    if (sameName && sameDob && sameGender) {
        showToast("Please modify at least one detail (Name, DOB, or Gender) before submitting.", "error");
        return;
    }

    const btn = document.getElementById("btnSubmitDashVipEdit");
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting...';
    }

    try {
        const pData = currentPatientDoc || {};
        const pName = pData.name || pData.patient_name || localStorage.getItem("bhavya_name") || oldName || "Patient";
        const pMobile = pData.mobile || pData.mobile_number || currentAuthUser.phoneNumber || "";
        const pEmail = pData.email || "";
        const pUserId = pData.user_id || localStorage.getItem("bhavya_user_id") || currentAuthUser.uid;

        await db.collection("vip_edit_requests").add({
            request_type: "edit_vip_member",
            uid: currentAuthUser.uid,
            user_id: pUserId,
            patient_name: pName,
            mobile: pMobile,
            email: pEmail,
            member_id: memberId,
            old_name: oldName,
            old_dob: oldDob,
            old_gender: oldGender,
            new_name: newName,
            new_dob: newDob,
            new_gender: newGender || oldGender,
            reason: reason,
            status: "pending",
            admin_remarks: "",
            created_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        await sendAutoEmail({
            type: "contact",
            to: "contact@bhavyadiagnostics.com",
            subject: `✏️ VIP Member Edit Request: ${oldName} → ${newName} (${pUserId})`,
            html: `<div style="font-family:Arial,sans-serif;padding:16px;border:1px solid #e2e8f0;border-radius:10px;">
                    <h3 style="color:#0056b3;margin-top:0;">VIP Member Detail Change Request</h3>
                    <p><b>Account:</b> ${escapeHtml(pName)} (${escapeHtml(pUserId)}) • ${escapeHtml(pMobile)}</p>
                    <p><b>Old Details:</b> ${escapeHtml(oldName)} | DOB: ${escapeHtml(oldDob || "-")} | Gender: ${escapeHtml(oldGender || "-")}</p>
                    <p><b>Requested Details:</b> ${escapeHtml(newName)} | DOB: ${escapeHtml(newDob || "-")} | Gender: ${escapeHtml(newGender || oldGender || "-")}</p>
                    <p><b>Reason:</b> ${escapeHtml(reason)}</p>
                    <p style="font-size:12px;color:#64748b;">Open Admin Panel → Patients &amp; VIP → VIP Name / Edit Requests to Accept &amp; Apply.</p>
                   </div>`
        });

        closeDashVipEditRequestModal();
        showToast("Correction request sent! Our verification team will review & update your VIP Card.", "success");
    } catch (err) {
        showToast("Could not submit request: " + err.message, "error");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-paper-plane"></i> Submit Request';
        }
    }
};

function buildDashMergedMembers(data) {
    const primaryName = data.name || data.patient_name || localStorage.getItem("bhavya_name") || "";
    const planStr = String(data.current_plan_status || data.plan || "basic").toLowerCase().trim();
    const isAccountVip = (planStr === "vip" || planStr === "pending" || data.isVip === true);

    const rawVip = Array.isArray(data.vipMembers) && data.vipMembers.length > 0
        ? data.vipMembers
        : (isAccountVip && primaryName ? [primaryName] : []);
    const mCount = Number(data.vip_member_count || rawVip.length || 1);
    dashVipMembersList = isAccountVip ? rawVip.slice(0, mCount) : [];

    const existingSaved = Array.isArray(data.saved_members) ? [...data.saved_members] : [];
    const seenLower = new Set();
    const merged = [];

    dashVipMembersList.forEach((vName, idx) => {
        const cleanV = String(vName || "").trim();
        if (!cleanV) return;
        const low = cleanV.toLowerCase();
        if (seenLower.has(low)) return;

        const found = existingSaved.find(m => String(m.name || "").trim().toLowerCase() === low);
        if (found) {
            merged.push({ ...found, is_vip_member: true, vip_locked: true });
        } else {
            const isPrimary = primaryName && low === primaryName.trim().toLowerCase();
            const dob = isPrimary ? (data.dob || "") : "";
            const det = dob ? getDashDetailedAgeFromDob(dob) : null;
            merged.push({
                id: "vip_mem_" + (idx + 1),
                name: cleanV,
                dob: dob,
                age: isPrimary ? (det ? det.years : (data.age || "")) : "",
                age_display: det ? det.label : (isPrimary ? (data.age_display || "") : ""),
                gender: isPrimary ? (data.gender || "") : "",
                is_vip_member: true,
                vip_locked: true
            });
        }
        seenLower.add(low);
    });

    if (primaryName && !seenLower.has(primaryName.trim().toLowerCase())) {
        const foundPrimary = existingSaved.find(m => String(m.name || "").trim().toLowerCase() === primaryName.trim().toLowerCase());
        const dob = data.dob || "";
        const det = dob ? getDashDetailedAgeFromDob(dob) : null;
        merged.push(foundPrimary ? { ...foundPrimary, is_vip_member: false, vip_locked: false } : {
            id: "self_mem_1",
            name: primaryName.trim(),
            dob: dob,
            age: det ? det.years : (data.age || ""),
            age_display: det ? det.label : (data.age_display || ""),
            gender: data.gender || "",
            is_vip_member: false,
            vip_locked: false
        });
        seenLower.add(primaryName.trim().toLowerCase());
    }

    existingSaved.forEach(m => {
        const low = String(m.name || "").trim().toLowerCase();
        if (!low || seenLower.has(low)) return;
        merged.push({
            ...m,
            id: m.id || ("mem_" + Math.random().toString(36).slice(2, 8)),
            is_vip_member: false,
            vip_locked: false
        });
        seenLower.add(low);
    });

    return merged;
}

function buildDashMergedAddresses(data) {
    const list = Array.isArray(data.saved_addresses) ? [...data.saved_addresses] : [];
    if (list.length === 0 && data.address && data.pincode) {
        list.push({
            id: "addr_default_1",
            label: "Home",
            area: data.area || "",
            city: data.city || data.city_village || "Bahadurgarh",
            pincode: String(data.pincode || "").replace(/\D/g, ""),
            address_line: data.address,
            full_address: `${data.address}${data.area ? ", " + data.area : ""}`,
            lat: data.location_lat || "",
            lng: data.location_lng || "",
            map_link: data.map_link || ""
        });
    }
    return list;
}

function renderDashProfileMembersAndAddresses() {
    const memSubEl = document.getElementById("dashOverviewMemberSub");
    if (memSubEl) {
        memSubEl.innerText = `${dashSavedMembers.length} Saved Member${dashSavedMembers.length === 1 ? "" : "s"}`;
    }
    const addrSubEl = document.getElementById("dashOverviewAddrSub");
    if (addrSubEl) {
        addrSubEl.innerText = `${dashSavedAddresses.length} Saved Address${dashSavedAddresses.length === 1 ? "" : "es"}`;
    }

    const btnAddToVip = document.getElementById("btnDashAddMemberToVip");
    if (btnAddToVip) {
        btnAddToVip.style.display = isUserVip ? "flex" : "none";
    }

    const memListEl = document.getElementById("dashSavedMembersList");
    const memPillEl = document.getElementById("dashMembersCountPill");
    if (memPillEl) memPillEl.innerText = `${dashSavedMembers.length} Member${dashSavedMembers.length === 1 ? "" : "s"}`;

    if (memListEl) {
        if (dashSavedMembers.length === 0) {
            memListEl.innerHTML = `<div style="font-size:12.5px; color:var(--text-light); padding:10px; background:#f8fafc; border-radius:10px; margin-bottom:8px;">No family members saved yet.</div>`;
        } else {
            memListEl.innerHTML = dashSavedMembers.map(m => {
                const ageDisplay = formatDashMemberAge(m);
                const meta = [m.dob ? `DOB: ${formatDashShortDob(m.dob)}` : "", ageDisplay, m.gender || ""].filter(Boolean).join(" • ") || "Age/DOB & Gender pending";
                const isLockedVip = isDashMemberVipLocked(m);

                const badge = isLockedVip
                    ? `<span style="background:#fef3c7; color:#b45309; border:1px solid #fde68a; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px;"><i class="fas fa-crown"></i> VIP Member</span>`
                    : `<span style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px;">Basic Rate</span>`;
                const safeId = String(m.id).replace(/'/g, "\\'");

                let editStatusHtml = "";
                let actionsHtml = "";

                if (isLockedVip) {
                    const latestReq = getLatestVipEditReqForMember(m);
                    const reqSt = latestReq ? String(latestReq.status || "").toLowerCase() : "";

                    if (reqSt === "pending") {
                        editStatusHtml = `
                            <div style="margin-top:6px; background:#fffbeb; border:1px solid #fcd34d; color:#92400e; padding:6px 9px; border-radius:8px; font-size:11px; font-weight:700; line-height:1.45;">
                                <i class="fas fa-hourglass-half"></i> <strong>Edit Request Pending:</strong> Requested → ${escapeHtml(latestReq.new_name || m.name)}${latestReq.new_dob ? ` (DOB: ${escapeHtml(formatDashShortDob(latestReq.new_dob))})` : ""}
                            </div>`;
                        actionsHtml = `
                            <span style="background:#fef3c7; color:#b45309; border:1px solid #fcd34d; padding:6px 10px; border-radius:8px; font-size:11px; font-weight:800; display:inline-flex; align-items:center; gap:5px; white-space:nowrap;">
                                <i class="fas fa-clock"></i> Edit Pending
                            </span>`;
                    } else {
                        if (reqSt === "approved") {
                            editStatusHtml = `
                                <div style="margin-top:5px; color:#059669; font-size:10.5px; font-weight:700;">
                                    <i class="fas fa-check-circle"></i> Correction applied${latestReq.admin_remarks ? `: ${escapeHtml(latestReq.admin_remarks)}` : ""}
                                </div>`;
                        } else if (reqSt === "rejected") {
                            editStatusHtml = `
                                <div style="margin-top:6px; background:#fef2f2; border:1px solid #fecaca; color:#991b1b; padding:6px 9px; border-radius:8px; font-size:11px; font-weight:700; line-height:1.45;">
                                    <i class="fas fa-times-circle"></i> <strong>Last Edit Rejected:</strong> ${escapeHtml(latestReq.admin_remarks || "Could not be approved during verification")}
                                </div>`;
                        } else {
                            editStatusHtml = `<div style="font-size:10.5px; color:#92400e; font-weight:600; margin-top:3px;"><i class="fas fa-lock"></i> VIP Locked • Need spelling/DOB fix? Tap Request Edit</div>`;
                        }

                        actionsHtml = `
                            <button type="button" onclick="openDashVipEditRequestModal('${safeId}')" style="background:#eff6ff; color:#0056b3; border:1.5px solid #93c5fd; padding:6px 10px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:5px; white-space:nowrap;">
                                <i class="fas fa-user-edit"></i> Request Edit
                            </button>`;
                    }
                } else {
                    actionsHtml = `
                        <button type="button" class="btn-entity-icon edit" onclick="editDashFamilyMember('${safeId}')" title="Edit Member"><i class="fas fa-pen"></i> Edit</button>
                        ${dashSavedMembers.length > 1 ? `<button type="button" class="btn-entity-icon del" onclick="deleteDashFamilyMember('${safeId}')" title="Delete Member"><i class="fas fa-trash"></i></button>` : ""}`;
                }

                return `
                    <div class="saved-entity-card" style="${isLockedVip ? "border-color:#fde68a; background:#fffdf5;" : ""}">
                        <div style="min-width:0; flex:1;">
                            <div style="font-size:14px; font-weight:800; color:var(--text-main); display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                <span>${escapeHtml(m.name)}</span>
                                ${badge}
                            </div>
                            <div style="font-size:11.5px; color:var(--text-light); font-weight:600; margin-top:3px;">${escapeHtml(meta)}</div>
                            ${editStatusHtml}
                        </div>
                        <div class="entity-actions">${actionsHtml}</div>
                    </div>`;
            }).join("");
        }
    }

    const addrListEl = document.getElementById("dashSavedAddressesList");
    const addrPillEl = document.getElementById("dashAddressesCountPill");
    if (addrPillEl) addrPillEl.innerText = `${dashSavedAddresses.length} Address${dashSavedAddresses.length === 1 ? "" : "es"}`;

    if (addrListEl) {
        if (dashSavedAddresses.length === 0) {
            addrListEl.innerHTML = `<div style="font-size:12.5px; color:var(--text-light); padding:10px; background:#f8fafc; border-radius:10px; margin-bottom:8px;">No saved addresses yet. Add your home or office address below.</div>`;
        } else {
            addrListEl.innerHTML = dashSavedAddresses.map((addr, idx) => {
                const isDefault = idx === 0;
                const okPin = isPincodeHomeAvailable(addr.pincode);
                const safeId = String(addr.id).replace(/'/g, "\\'");
                const defaultBadge = isDefault
                    ? `<span style="background:#0056b3; color:#ffffff; font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px;">Default #1</span>`
                    : "";
                const pinBadge = okPin
                    ? `<span style="background:#dcfce7; color:#166534; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px;">Home Collection ✓</span>`
                    : `<span style="background:#fef3c7; color:#92400e; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px;">Centre Visit Only</span>`;

                return `
                    <div class="saved-entity-card ${isDefault ? "default-addr" : ""}">
                        <div style="min-width:0; flex:1;">
                            <div style="font-size:13.5px; font-weight:800; color:var(--text-main); display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                <span>${escapeHtml(addr.label || "Home")} • ${escapeHtml(addr.area || addr.city)}</span>
                                ${defaultBadge}
                                ${pinBadge}
                            </div>
                            <div style="font-size:11.5px; color:var(--text-light); font-weight:600; margin-top:3px; line-height:1.45;">
                                ${escapeHtml(addr.address_line)}${addr.area ? ", " + escapeHtml(addr.area) : ""}, ${escapeHtml(addr.city)} - <b>${escapeHtml(addr.pincode)}</b>
                            </div>
                            ${!isDefault ? `<button type="button" class="btn-entity-icon default-btn" style="margin-top:7px;" onclick="setDefaultDashAddress('${safeId}')"><i class="fas fa-star"></i> Make Default #1</button>` : ""}
                        </div>
                        <div class="entity-actions">
                            <button type="button" class="btn-entity-icon edit" onclick="editDashCollectionAddress('${safeId}')" title="Edit Address"><i class="fas fa-pen"></i> Edit</button>
                            <button type="button" class="btn-entity-icon del" onclick="deleteDashCollectionAddress('${safeId}')" title="Delete Address"><i class="fas fa-trash"></i></button>
                        </div>
                    </div>`;
            }).join("");
        }
    }
}

// Family Member Add / Edit / Delete Handlers (DOB OR Direct Age — Any 1 Mandatory)
function openDashMemberForm(memberObj = null) {
    if (memberObj && isDashMemberVipLocked(memberObj)) {
        window.openDashVipEditRequestModal(memberObj.id);
        return;
    }

    const box = document.getElementById("dashMemberFormBox");
    const addBtn = document.getElementById("btnDashShowAddMember");
    const titleEl = document.getElementById("dashMemFormTitle");
    if (!box) return;

    document.getElementById("dashMemEditId").value = memberObj ? memberObj.id : "";
    document.getElementById("dashMemName").value = memberObj ? (memberObj.name || "") : "";
    document.getElementById("dashMemDob").value = memberObj ? (memberObj.dob || "") : "";
    document.getElementById("dashMemGender").value = memberObj ? (memberObj.gender || "") : "";

    const yEl = document.getElementById("dashMemAgeYears");
    const mEl = document.getElementById("dashMemAgeMonths");
    const dEl = document.getElementById("dashMemAgeDays");

    if (memberObj && memberObj.dob) {
        if (typeof onDashMemberDobUpdated === "function") onDashMemberDobUpdated();
    } else if (memberObj && hasValidDashMemberAge(memberObj)) {
        if (yEl) yEl.value = (memberObj.age_years ?? memberObj.age ?? "") || "";
        if (mEl) mEl.value = memberObj.age_months || "";
        if (dEl) dEl.value = memberObj.age_days || "";
        if (typeof onDashDirectAgeUpdated === "function") onDashDirectAgeUpdated();
    } else {
        if (yEl) yEl.value = "";
        if (mEl) mEl.value = "";
        if (dEl) dEl.value = "";
        if (typeof onDashMemberDobUpdated === "function") onDashMemberDobUpdated();
    }

    if (titleEl) {
        titleEl.innerHTML = memberObj
            ? `<i class="fas fa-user-edit"></i> Edit Family Member`
            : `<i class="fas fa-user-plus"></i> Add Family Member`;
    }

    box.style.display = "block";
    if (addBtn) addBtn.style.display = "none";
}

function closeDashMemberForm() {
    const box = document.getElementById("dashMemberFormBox");
    const addBtn = document.getElementById("btnDashShowAddMember");
    if (box) box.style.display = "none";
    if (addBtn) addBtn.style.display = "flex";
}

window.editDashFamilyMember = function (memberId) {
    const found = dashSavedMembers.find(m => String(m.id) === String(memberId));
    if (!found) return;
    if (isDashMemberVipLocked(found)) {
        window.openDashVipEditRequestModal(found.id);
        return;
    }
    openDashMemberForm(found);
};

async function saveDashFamilyMember() {
    if (!db || !currentAuthUser) return;

    const editId = String(document.getElementById("dashMemEditId")?.value || "").trim();
    const name = String(document.getElementById("dashMemName")?.value || "").trim();
    const gender = String(document.getElementById("dashMemGender")?.value || "").trim();

    if (!name || !gender) {
        showToast("Please enter Member Name and select Gender.", "error");
        return;
    }

    if (editId) {
        const existingTarget = dashSavedMembers.find(m => String(m.id) === editId);
        if (existingTarget && isDashMemberVipLocked(existingTarget)) {
            showToast("VIP members are locked. Use 'Request Edit' to submit a correction.", "error");
            closeDashMemberForm();
            return;
        }
    }

    const duplicateVip = dashSavedMembers.find(m =>
        String(m.name || "").trim().toLowerCase() === name.toLowerCase() &&
        isDashMemberVipLocked(m)
    );
    if (duplicateVip) {
        showToast(`${name} is already registered as a locked VIP Member.`, "error");
        return;
    }

    const dobInp = document.getElementById("dashMemDob");
    const daySel = document.getElementById("dashMemDobDay");
    const monthSel = document.getElementById("dashMemDobMonth");
    const yearSel = document.getElementById("dashMemDobYear");

    let dob = String(dobInp?.value || "").trim();
    if (!dob && daySel && monthSel && yearSel && daySel.value && monthSel.value && yearSel.value) {
        dob = `${yearSel.value}-${monthSel.value}-${daySel.value}`;
        if (dobInp) dobInp.value = dob;
    }

    const inputYears = Math.max(0, parseInt(document.getElementById("dashMemAgeYears")?.value || "0", 10) || 0);
    const inputMonths = Math.max(0, parseInt(document.getElementById("dashMemAgeMonths")?.value || "0", 10) || 0);
    const inputDays = Math.max(0, parseInt(document.getElementById("dashMemAgeDays")?.value || "0", 10) || 0);
    const hasDirectAge = (inputYears > 0 || inputMonths > 0 || inputDays > 0);

    let ageYears = 0;
    let ageMonths = 0;
    let ageDays = 0;
    let ageDisplay = "";
    let ageMode = "dob";

    if (dob) {
        const det = getDashDetailedAgeFromDob(dob);
        if (!det) {
            showToast("Please select a valid Date of Birth or enter Age directly.", "error");
            return;
        }
        ageYears = det.years;
        ageMonths = det.months;
        ageDays = det.days;
        ageDisplay = det.label;
        ageMode = "dob";
    } else if (hasDirectAge) {
        if (inputYears > 120 || inputMonths > 11 || inputDays > 30) {
            showToast("Please enter valid Age (Years 0–120, Months 0–11, Days 1–30).", "error");
            return;
        }
        ageYears = inputYears;
        ageMonths = inputMonths;
        ageDays = inputDays;
        ageDisplay = (ageYears === 0 && ageMonths === 0)
            ? `${ageDays} ${ageDays === 1 ? "Day" : "Days"}`
            : (ageYears === 0
                ? `${ageMonths} ${ageMonths === 1 ? "Month" : "Months"}`
                : `${ageYears} ${ageYears === 1 ? "Yr" : "Yrs"} ${ageMonths} ${ageMonths === 1 ? "Mo" : "Mos"}`);
        ageMode = "age";
    } else {
        showToast("Please enter either Date of Birth or Age (any one is required).", "error");
        return;
    }

    const btn = document.getElementById("btnSaveDashMember");
    if (btn) { btn.disabled = true; btn.innerText = "Saving..."; }

    try {
        const targetId = editId || ("mem_" + Date.now());
        const newObj = {
            id: targetId,
            name: name,
            dob: dob,
            age: ageYears,
            age_years: ageYears,
            age_months: ageMonths,
            age_days: ageDays,
            age_display: ageDisplay,
            age_input_mode: ageMode,
            gender: gender,
            is_vip_member: false,
            vip_locked: false
        };

        const idx = dashSavedMembers.findIndex(m => String(m.id) === targetId);
        if (idx > -1) dashSavedMembers[idx] = newObj;
        else dashSavedMembers.push(newObj);

        const primaryName = (currentPatientDoc && (currentPatientDoc.name || currentPatientDoc.patient_name)) || "";
        const updatePayload = {
            saved_members: dashSavedMembers,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };

        if (primaryName && name.toLowerCase() === primaryName.trim().toLowerCase()) {
            updatePayload.dob = dob;
            updatePayload.age = ageYears;
            updatePayload.age_years = ageYears;
            updatePayload.age_months = ageMonths;
            updatePayload.age_days = ageDays;
            updatePayload.age_display = ageDisplay;
            updatePayload.gender = gender;
        }

        await db.collection("patients").doc(currentAuthUser.uid).set(updatePayload, { merge: true });
        db.collection("patients").doc(currentAuthUser.uid).collection("members").doc(targetId).set({
            ...newObj,
            uid: currentAuthUser.uid,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true }).catch(() => {});

        closeDashMemberForm();
        renderDashProfileMembersAndAddresses();
        showToast(`${name} saved successfully!`, "success");
    } catch (e) {
        showToast("Error saving member: " + e.message, "error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check"></i> Save Member'; }
    }
}

window.deleteDashFamilyMember = async function (memberId) {
    if (!db || !currentAuthUser) return;
    if (dashSavedMembers.length <= 1) {
        showToast("At least one primary member must remain saved.", "error");
        return;
    }
    const target = dashSavedMembers.find(m => String(m.id) === String(memberId));
    if (!target) return;

    if (isDashMemberVipLocked(target)) {
        showToast("VIP members are locked and cannot be deleted.", "error");
        return;
    }

    const ok = typeof window.bhavyaConfirm === "function"
        ? await window.bhavyaConfirm(`Remove ${target.name} from saved family members?`, "Remove Member")
        : confirm(`Remove ${target.name} from saved family members?`);
    if (!ok) return;

    dashSavedMembers = dashSavedMembers.filter(m => String(m.id) !== String(memberId));
    await db.collection("patients").doc(currentAuthUser.uid).set({
        saved_members: dashSavedMembers,
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    db.collection("patients").doc(currentAuthUser.uid).collection("members").doc(String(memberId)).delete().catch(() => {});

    renderDashProfileMembersAndAddresses();
    showToast("Family member removed.", "info");
};

// Collection Address Add / Edit / Set Default #1 / Delete Handlers
function openDashAddressForm(addrObj = null) {
    const box = document.getElementById("dashAddressFormBox");
    const addBtn = document.getElementById("btnDashShowAddAddress");
    const titleEl = document.getElementById("dashAddrFormTitle");
    if (!box) return;

    document.getElementById("dashAddrEditId").value = addrObj ? addrObj.id : "";
    document.getElementById("dashAddrLabel").value = addrObj ? (addrObj.label || "Home") : "Home";
    document.getElementById("dashAddrPincode").value = addrObj ? (addrObj.pincode || "") : "";
    document.getElementById("dashAddrArea").value = addrObj ? (addrObj.area || "") : "";
    document.getElementById("dashAddrCity").value = addrObj ? (addrObj.city || "") : "";
    document.getElementById("dashAddrLine").value = addrObj ? (addrObj.address_line || "") : "";
    dashAddrTempGps = {
        lat: addrObj ? (addrObj.lat || "") : "",
        lng: addrObj ? (addrObj.lng || "") : "",
        map_link: addrObj ? (addrObj.map_link || "") : ""
    };

    if (titleEl) {
        titleEl.innerHTML = addrObj
            ? `<i class="fas fa-edit"></i> Edit Collection Address`
            : `<i class="fas fa-home"></i> Add New Address`;
    }

    box.style.display = "block";
    if (addBtn) addBtn.style.display = "none";
}

function closeDashAddressForm() {
    const box = document.getElementById("dashAddressFormBox");
    const addBtn = document.getElementById("btnDashShowAddAddress");
    if (box) box.style.display = "none";
    if (addBtn) addBtn.style.display = "flex";
}

window.editDashCollectionAddress = function (addrId) {
    const found = dashSavedAddresses.find(a => String(a.id) === String(addrId));
    if (found) openDashAddressForm(found);
};

function detectDashAddressLocation() {
    const btn = document.getElementById("btnDashAddrDetectGps");
    const statusMsg = document.getElementById("dashAddrGpsStatus");

    if (!navigator.geolocation) {
        if (statusMsg) { statusMsg.style.color = "var(--danger)"; statusMsg.innerText = "GPS not supported by browser."; }
        return;
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Detecting Location...';
    if (statusMsg) { statusMsg.style.color = "var(--primary)"; statusMsg.innerText = "Please allow location permission..."; }

    navigator.geolocation.getCurrentPosition(
        async (position) => {
            const lat = position.coords.latitude.toFixed(6);
            const lng = position.coords.longitude.toFixed(6);
            dashAddrTempGps = { lat, lng, map_link: `https://www.google.com/maps?q=${lat},${lng}` };

            try {
                const geo = (typeof window.bhavyaReverseGeocodeEnglish === "function")
                    ? await window.bhavyaReverseGeocodeEnglish(lat, lng)
                    : null;

                if (geo) {
                    if (geo.area) safeSetValue("dashAddrArea", geo.area);
                    if (geo.city) safeSetValue("dashAddrCity", geo.city);
                    if (geo.pincode) safeSetValue("dashAddrPincode", geo.pincode);
                    if (geo.fullAddress) safeSetValue("dashAddrLine", geo.fullAddress);
                    if (statusMsg) { statusMsg.style.color = "var(--success)"; statusMsg.innerHTML = '<i class="fas fa-check-circle"></i> GPS location detected! Verify House No &amp; Sector.'; }
                } else if (statusMsg) {
                    statusMsg.style.color = "var(--warning)";
                    statusMsg.innerText = "GPS pin captured! Please fill address details below.";
                }
            } catch (e) {
                if (statusMsg) { statusMsg.style.color = "var(--warning)"; statusMsg.innerText = "GPS pin captured! Enter address manually below."; }
            } finally {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-check"></i> Location Detected (Re-detect)';
            }
        },
        () => {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-crosshairs"></i> Detect Current Location (GPS)';
            if (statusMsg) { statusMsg.style.color = "var(--danger)"; statusMsg.innerText = "Location permission denied or unavailable."; }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
}

async function saveDashCollectionAddress() {
    if (!db || !currentAuthUser) return;

    const editId = String(document.getElementById("dashAddrEditId")?.value || "").trim();
    const label = String(document.getElementById("dashAddrLabel")?.value || "Home").trim();
    const pincode = String(document.getElementById("dashAddrPincode")?.value || "").trim().replace(/\D/g, "");
    const area = String(document.getElementById("dashAddrArea")?.value || "").trim();
    const city = String(document.getElementById("dashAddrCity")?.value || "").trim();
    const addrLine = String(document.getElementById("dashAddrLine")?.value || "").trim();

    if (pincode.length !== 6 || !area || !city || !addrLine) {
        showToast("Please enter 6-digit Pincode, Sector/Area, City, and House/Street Address.", "error");
        return;
    }

    const btn = document.getElementById("btnSaveDashAddress");
    if (btn) { btn.disabled = true; btn.innerText = "Saving..."; }

    try {
        const targetId = editId || ("addr_" + Date.now());
        const addrObj = {
            id: targetId,
            label: label,
            area: area,
            city: city,
            pincode: pincode,
            address_line: addrLine,
            full_address: `${addrLine}, ${area}`,
            lat: dashAddrTempGps.lat || "",
            lng: dashAddrTempGps.lng || "",
            map_link: dashAddrTempGps.map_link || ""
        };

        const idx = dashSavedAddresses.findIndex(a => String(a.id) === targetId);
        if (idx > -1) dashSavedAddresses[idx] = addrObj;
        else dashSavedAddresses.push(addrObj);

        const primaryAddr = dashSavedAddresses[0];
        const updatePayload = {
            saved_addresses: dashSavedAddresses,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };
        if (primaryAddr) {
            updatePayload.area = primaryAddr.area;
            updatePayload.city = primaryAddr.city;
            updatePayload.city_village = primaryAddr.city;
            updatePayload.pincode = primaryAddr.pincode;
            updatePayload.address = primaryAddr.address_line;
        }

        await db.collection("patients").doc(currentAuthUser.uid).set(updatePayload, { merge: true });
        db.collection("patients").doc(currentAuthUser.uid).collection("addresses").doc(targetId).set({
            ...addrObj,
            uid: currentAuthUser.uid,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true }).catch(() => {});

        closeDashAddressForm();
        renderDashProfileMembersAndAddresses();
        showToast("Collection address saved!", "success");
    } catch (e) {
        showToast("Error saving address: " + e.message, "error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check"></i> Save Address'; }
    }
}

window.setDefaultDashAddress = async function (addrId) {
    if (!db || !currentAuthUser) return;
    const idx = dashSavedAddresses.findIndex(a => String(a.id) === String(addrId));
    if (idx <= 0) return;

    const [chosen] = dashSavedAddresses.splice(idx, 1);
    dashSavedAddresses.unshift(chosen);

    await db.collection("patients").doc(currentAuthUser.uid).set({
        saved_addresses: dashSavedAddresses,
        area: chosen.area || "",
        city: chosen.city || "",
        city_village: chosen.city || "",
        pincode: chosen.pincode || "",
        address: chosen.address_line || "",
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    renderDashProfileMembersAndAddresses();
    showToast(`${chosen.label || "Address"} set as Default #1!`, "success");
};

window.deleteDashCollectionAddress = async function (addrId) {
    if (!db || !currentAuthUser) return;
    const target = dashSavedAddresses.find(a => String(a.id) === String(addrId));
    if (!target) return;

    const ok = typeof window.bhavyaConfirm === "function"
        ? await window.bhavyaConfirm(`Delete this ${target.label || "saved"} address?`, "Delete Address")
        : confirm(`Delete this ${target.label || "saved"} address?`);
    if (!ok) return;

    dashSavedAddresses = dashSavedAddresses.filter(a => String(a.id) !== String(addrId));
    const nextFirst = dashSavedAddresses[0] || null;

    await db.collection("patients").doc(currentAuthUser.uid).set({
        saved_addresses: dashSavedAddresses,
        area: nextFirst ? (nextFirst.area || "") : "",
        city: nextFirst ? (nextFirst.city || "") : "",
        city_village: nextFirst ? (nextFirst.city || "") : "",
        pincode: nextFirst ? (nextFirst.pincode || "") : "",
        address: nextFirst ? (nextFirst.address_line || "") : "",
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    db.collection("patients").doc(currentAuthUser.uid).collection("addresses").doc(String(addrId)).delete().catch(() => {});

    renderDashProfileMembersAndAddresses();
    showToast("Address deleted.", "info");
};

// =======================================================
// 6. PROFILE PHOTO UPLOAD HANDLER
// =======================================================
const fileInput = document.getElementById("profileImageInput");
if (fileInput) {
    fileInput.addEventListener("change", function (e) {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = function (event) {
            const img = new Image();
            img.src = event.target.result;
            img.onload = function () {
                const canvas = document.createElement("canvas");
                const scaleSize = 200 / img.width;
                canvas.width = 200;
                canvas.height = img.height * scaleSize;
                canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
                const compressedBase64 = canvas.toDataURL("image/jpeg", 0.65);
                document.getElementById("editProfilePreview").src = compressedBase64;
                document.getElementById("infoImageBase64").value = compressedBase64;
            };
        };
    });
}

async function saveProfilePhotoOnly() {
    if (!db || !currentAuthUser) {
        showToast("Please login again.", "error");
        return;
    }

    const newImg = String(document.getElementById("infoImageBase64")?.value || "").trim();
    if (!newImg || !newImg.startsWith("data:image")) {
        showToast("Please select a photo first using 'Upload Photo'.", "error");
        return;
    }

    const btn = document.getElementById("btnSaveProfilePhoto");
    if (btn) { btn.disabled = true; btn.innerText = "Saving..."; }

    try {
        await db.collection("patients").doc(currentAuthUser.uid).set({
            image: newImg,
            patient_image: newImg,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        document.querySelectorAll(".profile-img").forEach(img => { img.src = newImg; });
        document.getElementById("infoImageBase64").value = "";
        showToast("Profile photo updated!", "success");
    } catch (err) {
        showToast("Could not update photo: " + err.message, "error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check"></i> Save Photo'; }
    }
}

// =======================================================
// 7. REAL-TIME FIRESTORE LISTENERS (6M AUTO-EXPIRY + REJECTION BANNER)
// =======================================================
async function checkAndAutoExpireDashVip(user, patient) {
    if (!db || !user || !patient || hasDashTriggeredAutoExpiry) return false;
    const planRaw = String(patient.current_plan_status || patient.plan || "basic").toLowerCase().trim();
    if (planRaw !== "vip") return false;

    const expMs = parseDashVipExpiryMillis(patient.vip_details);
    if (!expMs || Date.now() <= expMs) return false;

    hasDashTriggeredAutoExpiry = true;
    try {
        const unlockedMembers = Array.isArray(patient.saved_members)
            ? patient.saved_members.map(m => ({ ...m, is_vip_member: false, vip_locked: false }))
            : [];

        const endLabel = (patient.vip_details && (patient.vip_details.end_date || patient.vip_details.vip_end_date)) || "expiry date";
        const expiryMsg = `Your 6-month Bhavya VIP Membership expired on ${endLabel} and your account has been automatically converted to Standard Basic plan. Renew anytime to enjoy up to 50% OFF again!`;

        await db.collection("patients").doc(user.uid).set({
            current_plan_status: "basic",
            plan: "basic",
            isVip: false,
            vipMembers: [],
            saved_members: unlockedMembers,
            vip_details: { ...(patient.vip_details || {}), vip_status: "expired" },
            vip_expiry_notice: expiryMsg,
            vip_expired_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        localStorage.setItem("bhavya_plan_cache", "basic");

        queueDashPushNotification({
            uid: user.uid,
            mobile: patient.mobile || patient.mobile_number || user.phoneNumber || "",
            title: "VIP Membership Expired — Converted to Basic",
            body: `Your 6-month Bhavya VIP Membership expired on ${endLabel}. Your account is now on Basic plan.`,
            url: "/vip/vip_member.html",
            type: "vip_expired"
        });

        showToast("Your 6-month VIP plan has expired & converted to Basic.", "info");
        return true;
    } catch (err) {
        console.error("Dashboard VIP auto-expiry error:", err);
        hasDashTriggeredAutoExpiry = false;
        return false;
    }
}

window.dismissDashVipNotice = async function () {
    const banner = document.getElementById("dashVipRejectionBanner");
    if (banner) banner.style.display = "none";
    if (!db || !currentAuthUser) return;
    try {
        await db.collection("patients").doc(currentAuthUser.uid).set({
            vip_rejection_notice: "",
            vip_expiry_notice: ""
        }, { merge: true });
    } catch (e) {}
};

function startRealtimeDashboard(user) {
    if (!db || !user) return;
    [
        unsubPatient, unsubWallet, unsubBookingsUid, unsubBookingsMobile,
        unsubRetests, unsubTicketsUid, unsubTicketsMobile, unsubVipEdits, unsubNotifications
    ].forEach(fn => {
        try { if (typeof fn === "function") fn(); } catch (e) {}
    });

    const patientRef = db.collection("patients").doc(user.uid);
    let mobileListenersStarted = false;

    unsubPatient = patientRef.onSnapshot(async (docSnap) => {
        try {
            let patient = {};
            if (docSnap.exists) {
                patient = docSnap.data();
            } else {
                const fallbackName = localStorage.getItem("bhavya_name") || "Patient";
                const customId = generateCustomUserId(fallbackName, user.phoneNumber);
                patient = {
                    uid: user.uid,
                    user_id: customId,
                    name: fallbackName,
                    patient_name: fallbackName,
                    mobile: user.phoneNumber || "",
                    mobile_number: user.phoneNumber || "",
                    role: "patient",
                    referral_code: customId,
                    current_wallet_balance: 100,
                    wallet_balance: 100,
                    withdrawable_balance: 0,
                    welcome_bonus_credited: true,
                    withdraw: "inactive",
                    current_plan_status: "basic",
                    plan: "basic",
                    status: "active",
                    created_at: firebase.firestore.FieldValue.serverTimestamp()
                };
                await patientRef.set(patient, { merge: true });
            }

            // Auto-convert expired 6-month VIP to Basic
            const didExpireNow = await checkAndAutoExpireDashVip(user, patient);
            if (didExpireNow) return;

            currentPatientDoc = patient;
            refreshDashNotificationBellVisibility();

            if (patient.status && String(patient.status).toLowerCase() === "blocked") {
                showToast("Your account is temporarily restricted. Please contact support (89501 12467).", "error");
                await logoutDashboard();
                return;
            }

            let pName = patient.name || patient.patient_name || localStorage.getItem("bhavya_name") || "Patient";
            const pMobile = patient.mobile || patient.mobile_number || user.phoneNumber || "";
            const generatedShortId = generateCustomUserId(pName, pMobile);

            let pUserId = patient.user_id || "";
            if (!pUserId || pUserId === user.uid || pUserId.length > 12) pUserId = generatedShortId;

            let pRefCode = patient.referral_code || "";
            if (!pRefCode || pRefCode === user.uid || pRefCode.length > 12) pRefCode = pUserId;

            if (patient.user_id !== pUserId || patient.referral_code !== pRefCode) {
                patientRef.set({ user_id: pUserId, referral_code: pRefCode }, { merge: true }).catch(() => {});
            }

            syncPublicReferralCode(pRefCode, user.uid, pUserId);

            window.__bhvDashPatientDoc = patient;
        const pWallet = Number(patient.current_wallet_balance ?? patient.wallet_balance ?? 0);
        if (typeof window.__bhvRenderDashWalletHistory === "function") window.__bhvRenderDashWalletHistory();
            const planRaw = String(patient.current_plan_status || patient.plan || "basic").toLowerCase().trim();
            currentPlanStatus = planRaw;
            isUserVip = (planRaw === "vip");
            currentVipEntitlements = getDashVipEntitlements(patient);

            localStorage.setItem("bhavya_uid", user.uid);
            localStorage.setItem("bhavya_mobile", pMobile);
            localStorage.setItem("bhavya_role", "patient");
            localStorage.setItem("bhavya_user_id", pUserId);
            localStorage.setItem("bhavya_name", pName);
            localStorage.setItem("bhavya_plan_cache", planRaw);
            localStorage.setItem("bhavya_profile_cache", JSON.stringify(patient));

            safeSetText("userNameMobile", pName);
            safeSetText("userNameDesktop", pName);
            safeSetText("userIdDisplay", "ID: " + pUserId);
            const pWithdrawable = Math.min(pWallet, Math.max(0, Number(patient.withdrawable_balance || 0)));
            const pNonWithdrawable = Math.max(0, pWallet - pWithdrawable);
            safeSetText("walletBal", pWallet.toFixed(2));
            safeSetText("dashWithdrawableMini", Math.round(pWithdrawable));
            safeSetText("dashNonWithdrawableMini", Math.round(pNonWithdrawable));
            safeSetText("dashWalletTotalTab", Math.round(pWallet));
            safeSetText("dashWithdrawableTab", Math.round(pWithdrawable));
            safeSetText("dashNonWithdrawableTab", Math.round(pNonWithdrawable));
            safeSetText("dashSimpleWalletTab", Math.round(pWallet));

            const isWithdrawApproved = String(patient.withdraw || "").toLowerCase().trim() === "active";
            const elMiniSplit = document.getElementById("dashMiniSplitLine");
            if (elMiniSplit) elMiniSplit.style.display = isWithdrawApproved ? "block" : "none";
            const elSimpleCard = document.getElementById("walletSimpleBalanceCard");
            if (elSimpleCard) elSimpleCard.style.display = isWithdrawApproved ? "none" : "block";
            const elApprovedSec = document.getElementById("walletApprovedSection");
            if (elApprovedSec) elApprovedSec.style.display = isWithdrawApproved ? "block" : "none";
            const elNormalPromo = document.getElementById("walletNormalWithdrawPromo");
            if (elNormalPromo) elNormalPromo.style.display = isWithdrawApproved ? "none" : "flex";

            if (typeof window.__bhvRenderDashMiniQr === "function") {
                window.__bhvRenderDashMiniQr(user, patient);
            }
            safeSetText("refCodeDisplay", pRefCode);
            safeSetText("infoName", pName);
            safeSetText("infoMobile", pMobile);

            const btnWithdraw = document.getElementById("btn-withdraw");
            if (btnWithdraw) {
                const isWithdrawActive = String(patient.withdraw || "").toLowerCase() === "active";
                btnWithdraw.style.display = "inline-flex";
                btnWithdraw.innerHTML = isWithdrawActive
                    ? '<i class="fas fa-university"></i> Withdraw Funds'
                    : '<i class="fas fa-university"></i> Withdraw / KYC';
            }

            const pendingWarnEl = document.getElementById("dashPendingVipWarning");
            if (pendingWarnEl) {
                pendingWarnEl.style.display = (planRaw === "pending") ? "flex" : "none";
            }

            // Show Admin VIP Rejection / 6-Month Expiry Alert Banner
            const rejBanner = document.getElementById("dashVipRejectionBanner");
            const rejText = document.getElementById("dashVipRejectionText");
            const rejIcon = document.getElementById("dashVipRejIcon");
            if (rejBanner && rejText) {
                if (planRaw === "basic" && patient.vip_rejection_notice) {
                    rejBanner.classList.remove("expiry");
                    if (rejIcon) { rejIcon.className = "fas fa-exclamation-circle"; rejIcon.style.color = "#dc2626"; }
                    rejText.innerHTML = `<strong>VIP Request Update:</strong> ${escapeHtml(patient.vip_rejection_notice)}`;
                    rejBanner.style.display = "flex";
                } else if (planRaw === "basic" && patient.vip_expiry_notice) {
                    rejBanner.classList.add("expiry");
                    if (rejIcon) { rejIcon.className = "fas fa-clock"; rejIcon.style.color = "#d97706"; }
                    rejText.innerHTML = `<strong>VIP Plan Expired (6 Months):</strong> ${escapeHtml(patient.vip_expiry_notice)}`;
                    rejBanner.style.display = "flex";
                } else {
                    rejBanner.style.display = "none";
                }
            }

            const isDiscountOnly = isUserVip && !currentVipEntitlements.include_blood_pkg && !currentVipEntitlements.include_ecg_pft_pkg;
            safeSetText("vipStatus", planRaw === "pending" ? "VIP PENDING" : (isDiscountOnly ? "VIP DISCOUNT" : planRaw.toUpperCase()));

            const vipBtn = document.getElementById("btn-vip-action");
            if (vipBtn) {
                if (planRaw === "vip") {
                    vipBtn.style.display = "none";
                } else if (planRaw === "pending") {
                    vipBtn.style.display = "inline-block";
                    vipBtn.innerText = "View Status";
                } else {
                    vipBtn.style.display = "inline-block";
                    vipBtn.innerText = "Upgrade Now";
                }
            }

            dashSavedMembers = buildDashMergedMembers(patient);
            dashSavedAddresses = buildDashMergedAddresses(patient);
            renderDashProfileMembersAndAddresses();

            renderVipPackagesSection(patient, pName, pUserId);
            renderDashCampCardUI(dashLiveCampData);

            const profileImages = document.querySelectorAll(".profile-img");
            const editPreview = document.getElementById("editProfilePreview");
            const fallbackUrl = createLocalAvatarSvg(pName);
            const pImage = patient.image || patient.patient_image || "";

            if (pImage && String(pImage).startsWith("data:image")) {
                profileImages.forEach(img => img.src = pImage);
                if (editPreview) editPreview.src = pImage;
            } else {
                profileImages.forEach(img => img.src = fallbackUrl);
                if (editPreview) editPreview.src = fallbackUrl;
            }

            if (dashAllServices.length > 0) {
                renderVipSpecialOffers();
                renderDashboardPackages(dashCurrentSubCat);
            }

            if (!mobileListenersStarted && pMobile) {
                mobileListenersStarted = true;
                startMobileLinkedListeners(pMobile);
            }
        } catch (err) {
            console.error("Patient snapshot error:", err);
        }
    });

    // Live Recent 10 Push Notifications Listener
    let __bhvFirstNotifSnap = true;
    const __bhvSeenNotifIds = new Set();
    unsubNotifications = db.collection("push_notifications")
        .where("uid", "==", user.uid)
        .onSnapshot((snap) => {
            const list = [];
            snap.forEach(doc => {
                const d = doc.data();
                list.push({
                    id: doc.id,
                    title: d.title || "Bhavya Diagnostics",
                    body: d.body || "",
                    type: d.type || "info",
                    dateStr: formatFirestoreDate(d.created_at || d.sent_at),
                    ts: getTimestampMillis(d.created_at || d.sent_at)
                });
            });
            if (__bhvFirstNotifSnap) {
                snap.forEach(d => __bhvSeenNotifIds.add(d.id));
                __bhvFirstNotifSnap = false;
            } else if (typeof snap.docChanges === "function") {
                snap.docChanges().forEach((chg) => {
                    if (chg.type !== "added" || __bhvSeenNotifIds.has(chg.doc.id)) return;
                    __bhvSeenNotifIds.add(chg.doc.id);
                    const nd = chg.doc.data() || {};
                    const cMs = nd.created_at && typeof nd.created_at.toMillis === "function" ? nd.created_at.toMillis() : Date.now();
                    if (Date.now() - cMs <= 180000 && typeof showToast === "function" && nd.title) {
                        showToast(String(nd.title).slice(0, 90), "info");
                    }
                });
            }
            list.sort((a, b) => b.ts - a.ts);
            globalNotificationsList = list.slice(0, 10);
            refreshDashNotificationBellVisibility();
        }, (err) => console.warn("Notifications listener:", err.message));

    // Live VIP Member Edit Requests Listener
    unsubVipEdits = db.collection("vip_edit_requests").where("uid", "==", user.uid).onSnapshot((snap) => {
        const list = [];
        snap.forEach(doc => {
            const d = doc.data();
            list.push({
                docId: doc.id,
                ...d,
                ts: getTimestampMillis(d.created_at || d.updated_at)
            });
        });
        list.sort((a, b) => b.ts - a.ts);
        dashVipEditRequests = list;
        renderDashProfileMembersAndAddresses();
    }, (err) => console.warn("VIP edit requests listener:", err.message));

    window.__bhvWalletTxnsCache = [];
    window.__bhvRenderDashWalletHistory = function () {
        const container = document.getElementById("walletHistoryContainer");
        if (!container) return;
        const history = Array.isArray(window.__bhvWalletTxnsCache) ? window.__bhvWalletTxnsCache.slice() : [];
        const hasWelcome = history.some(t => /welcome|first login|sign[- ]?up/i.test(String(t.description || "")) || String(t.reference || "").toUpperCase() === "WELCOME-100");
        const pat = window.__bhvDashPatientDoc || null;
        if (!hasWelcome && pat) {
            const bal = Number(pat.current_wallet_balance ?? pat.wallet_balance ?? 0);
            const hasDebit = history.some(t => String(t.type).toLowerCase() === "debit") || (Array.isArray(globalBookingsData) && globalBookingsData.some(b => Number(b.wallet_used || 0) > 0));
            if (pat.welcome_bonus_credited === true || bal > 0 || hasDebit) {
                history.push({
                    type: "credit",
                    amount: 100,
                    description: "Welcome Bonus on Login (Sign-up Credit)",
                    date: pat.created_at ? formatFirestoreDate(pat.created_at) : "Account Created",
                    ts: pat.created_at ? getTimestampMillis(pat.created_at) : 1
                });
            }
        }
        if (Array.isArray(globalBookingsData)) {
            globalBookingsData.forEach(bk => {
                const wu = Number(bk.wallet_used || 0);
                if (wu <= 0) return;
                const oid = String(bk.order_id || "");
                const already = history.some(t => String(t.type).toLowerCase() === "debit" && oid && String(t.description || "").includes(oid));
                if (!already) history.push({ type: "debit", amount: wu, description: "Wallet used on Booking #" + oid, date: bk.date || "-", ts: bk.timestamp || 0 });
            });
        }
        history.sort((a, b) => b.ts - a.ts);
        if (history.length === 0) {
            container.innerHTML = `<div style="text-align: center; padding: 36px; color: #94a3b8; font-weight:600;"><i class="fas fa-receipt" style="font-size: 32px; margin-bottom: 10px;"></i><p>No wallet transactions yet.</p></div>`;
            return;
        }
        container.innerHTML = history.map(txn => {
            const isCredit = String(txn.type).toLowerCase() === "credit";
            const color = isCredit ? "#10b981" : "#ef4444";
            const sign = isCredit ? "+" : "-";
            return `<div class="list-item" style="align-items:flex-start;">
                        <div class="list-info"><h5 style="margin-bottom:3px;">${escapeHtml(txn.description)}</h5><p><i class="far fa-clock"></i> ${escapeHtml(txn.date)}</p></div>
                        <div style="font-weight:800; color:${color}; font-size:15.5px;">${sign}₹${txn.amount}</div>
                    </div>`;
        }).join("");
    };

    unsubWallet = db.collection("wallet_transactions").where("uid", "==", user.uid).onSnapshot((snap) => {
        const list = [];
        snap.forEach(doc => {
            const d = doc.data();
            list.push({
                type: d.type || "credit",
                amount: Number(d.amount || 0),
                description: d.description || "-",
                reference: d.reference || "",
                date: formatFirestoreDate(d.created_at || d.date),
                ts: getTimestampMillis(d.created_at || d.date)
            });
        });
        window.__bhvWalletTxnsCache = list;
        window.__bhvRenderDashWalletHistory();
    }, (err) => { console.warn("Wallet history listener:", err && err.message); window.__bhvRenderDashWalletHistory(); });

    unsubBookingsUid = db.collection("bookings").where("uid", "==", user.uid).onSnapshot((snap) => {
        bookingsByUidMap.clear();
        snap.forEach(doc => {
            bookingsByUidMap.set(doc.id, normalizeBookingDoc(doc.id, doc.data()));
        });
        mergeAndRenderAllBookings();
    });

    unsubRetests = db.collection("retest_requests").where("uid", "==", user.uid).onSnapshot((snap) => {
        retestByOrderMap.clear();
        const docs = [];
        snap.forEach(doc => {
            const d = doc.data();
            docs.push({ docId: doc.id, ...d, ts: getTimestampMillis(d.created_at) });
        });
        docs.sort((a, b) => a.ts - b.ts);
        docs.forEach(r => {
            const normKey = normalizeOrderId(r.order_id);
            if (normKey) retestByOrderMap.set(normKey, r);
        });
        renderBookingCards(globalBookingsData);
        renderFilteredReports(globalCompletedReports);
    }, (err) => console.warn("Retest listener skipped:", err.message));

    unsubTicketsUid = db.collection("support_queries").where("uid", "==", user.uid).onSnapshot((snap) => {
        ticketsByUidMap.clear();
        snap.forEach(doc => {
            ticketsByUidMap.set(doc.id, normalizeSupportTicketDoc(doc.id, doc.data()));
        });
        mergeAndRenderSupportTickets();
    }, (err) => console.warn("Support tickets UID listener:", err.message));
}

// =======================================================
// 8. AUTO-LINK WALK-IN / CAMP BOOKINGS & TICKETS BY MOBILE
// =======================================================
function startMobileLinkedListeners(rawMobile) {
    if (!db || !rawMobile || !currentAuthUser) return;
    const digits10 = String(rawMobile).replace(/\D/g, "").slice(-10);
    if (digits10.length !== 10) return;

    const variants = [digits10, "+91" + digits10, "91" + digits10];

    unsubBookingsMobile = db.collection("bookings").where("mobile", "in", variants).onSnapshot((snap) => {
        bookingsByMobileMap.clear();
        snap.forEach(doc => {
            const rawData = doc.data();
            bookingsByMobileMap.set(doc.id, normalizeBookingDoc(doc.id, rawData));

            if (!rawData.uid && currentAuthUser && currentAuthUser.uid) {
                db.collection("bookings").doc(doc.id).update({
                    uid: currentAuthUser.uid,
                    user_id: localStorage.getItem("bhavya_user_id") || rawData.user_id || "WALKIN"
                }).catch(() => {});
            }
        });
        mergeAndRenderAllBookings();
    }, (err) => console.warn("Mobile bookings auto-link:", err.message));

    unsubTicketsMobile = db.collection("support_queries").where("mobile", "in", variants).onSnapshot((snap) => {
        ticketsByMobileMap.clear();
        snap.forEach(doc => {
            ticketsByMobileMap.set(doc.id, normalizeSupportTicketDoc(doc.id, doc.data()));
        });
        mergeAndRenderSupportTickets();
    }, (err) => console.warn("Mobile tickets auto-link:", err.message));
}

function mergeAndRenderAllBookings() {
    const merged = new Map();
    bookingsByMobileMap.forEach((val, key) => merged.set(key, val));
    bookingsByUidMap.forEach((val, key) => merged.set(key, val));

    const list = Array.from(merged.values());
    list.sort((a, b) => b.timestamp - a.timestamp);
    globalBookingsData = list;

    renderBookingCards(globalBookingsData);
    globalCompletedReports = globalBookingsData.filter(bk => {
        const hasPdf = parseReportUrls(bk.report_pdf).length > 0 || parseReportUrls(bk.hand_reports).length > 0;
        return bk.status.includes("complete") || hasPdf;
    });
    renderReportMemberFilterChips();
    filterPatientReports();
    if (typeof renderTopRecentBookingsCards === "function") renderTopRecentBookingsCards();
    if (typeof window.__bhvPrewarmM5 === 'function') window.__bhvPrewarmM5();
    if (typeof window.__bhvRenderDashWalletHistory === 'function') window.__bhvRenderDashWalletHistory();
    updateRecentActivity();
    if (typeof renderV8m8PaymentHistory === "function") renderV8m8PaymentHistory();
}

// =======================================================
// 9. SUPPORT / HELP TICKETS HISTORY ON DASHBOARD
// =======================================================
function normalizeSupportTicketDoc(docId, d) {
    return {
        docId: docId,
        ticket_id: d.ticket_id || docId,
        issue_type: d.issue_type || "General Support",
        order_id: (d.order_id && String(d.order_id).toUpperCase() !== "N/A") ? d.order_id : "",
        message: d.message || "",
        status: String(d.status || "Open").trim(),
        admin_reply: d.admin_reply || d.admin_remarks || "",
        date: formatFirestoreDate(d.created_at || d.date),
        ts: getTimestampMillis(d.created_at || d.date)
    };
}

function mergeAndRenderSupportTickets() {
    const merged = new Map();
    ticketsByMobileMap.forEach((val, key) => merged.set(key, val));
    ticketsByUidMap.forEach((val, key) => merged.set(key, val));

    const list = Array.from(merged.values());
    list.sort((a, b) => b.ts - a.ts);
    globalSupportTickets = list;

    const openCount = list.filter(t => String(t.status).toLowerCase() !== "resolved").length;
    const badgeEl = document.getElementById("navTicketBadge");
    if (badgeEl) {
        badgeEl.innerText = openCount;
        badgeEl.style.display = openCount > 0 ? "inline-flex" : "none";
    }

    renderSupportTicketsList();
    updateRecentActivity();
}

function renderSupportTicketsList() {
    const container = document.getElementById("supportTicketsContainer");
    if (!container) return;

    if (globalSupportTickets.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding:34px; color:#94a3b8; font-weight:600; background:#f8fafc; border-radius:14px; border:1px dashed #cbd5e1;">
            <i class="fas fa-headset" style="font-size:28px; margin-bottom:8px; color:#cbd5e1;"></i>
            <p style="margin:0 0 12px;">You have not raised any help tickets yet.</p>
            <a href="../contact.html" style="display:inline-block; background:var(--primary); color:#fff; padding:9px 18px; border-radius:9px; font-size:12.5px; font-weight:800; text-decoration:none;">Raise a Support Ticket</a>
        </div>`;
        return;
    }

    container.innerHTML = globalSupportTickets.map(t => {
        const isResolved = String(t.status || "").toLowerCase() === "resolved";
        const badgeCls = isResolved ? "status-success" : "status-warning";
        return `
        <div style="background:#ffffff; border:1px solid var(--border); border-left:4px solid ${isResolved ? "var(--success)" : "#e11d48"}; border-radius:14px; padding:15px; margin-bottom:12px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:8px;">
                <div>
                    <div style="font-size:10px; color:var(--text-light); font-weight:700; text-transform:uppercase;">Ticket ID</div>
                    <strong style="font-size:13.5px; color:var(--text-main);">#${escapeHtml(t.ticket_id)}</strong>
                    ${t.order_id ? `<span style="margin-left:6px; font-size:11px; background:#eff6ff; color:var(--primary); padding:2px 7px; border-radius:5px; font-weight:700;">Order #${escapeHtml(t.order_id)}</span>` : ""}
                </div>
                <div style="text-align:right;">
                    <span class="status-badge ${badgeCls}">${escapeHtml(t.status)}</span><br>
                    <small style="font-size:10.5px; color:var(--text-light); font-weight:600;">${escapeHtml(t.date)}</small>
                </div>
            </div>
            <div style="font-size:12.5px; font-weight:800; color:var(--primary); margin-bottom:4px;">${escapeHtml(t.issue_type)}</div>
            <div style="font-size:12.5px; color:#334155; background:#f8fafc; padding:10px 12px; border-radius:9px; border:1px solid #e2e8f0; line-height:1.5;">${escapeHtml(t.message || "-")}</div>
            ${t.admin_reply ? `<div style="margin-top:8px; font-size:12px; color:#065f46; background:#ecfdf5; border:1px solid #a7f3d0; padding:8px 11px; border-radius:8px;"><strong>Support Response:</strong> ${escapeHtml(t.admin_reply)}</div>` : ""}
        </div>`;
    }).join("");
}

// =======================================================
// 10. VIP ENTITLEMENT-AWARE PACKAGES (6 MONTHS) & MEMBERS MODAL
// =======================================================
function renderVipPackagesSection(patient, pName, pUserId) {
    const cardBox = document.getElementById("vipPackagesCard");
    const grid = document.getElementById("vipPackagesGrid");
    const validityMini = document.getElementById("vipValidityMini");

    const vd = patient.vip_details || {};
    const ent = getDashVipEntitlements(patient);

    const membersArr = (Array.isArray(patient.vipMembers) && patient.vipMembers.length > 0)
        ? patient.vipMembers
        : [pName];
    const memberCount = Number(patient.vip_member_count || vd.member_count || membersArr.length || 1);
    const activeMembers = membersArr.slice(0, memberCount);

    const bloodClaimedBy = Array.isArray(patient.vip_blood_claimed_by) ? patient.vip_blood_claimed_by : [];
    const ecgClaimedBy = Array.isArray(patient.vip_ecg_pft_claimed_by) ? patient.vip_ecg_pft_claimed_by : [];
    const bloodLower = bloodClaimedBy.map(m => String(m).trim().toLowerCase());
    const ecgLower = ecgClaimedBy.map(m => String(m).trim().toLowerCase());

    const bloodRem = ent.include_blood_pkg ? Math.max(0, activeMembers.length - bloodLower.length) : 0;
    const ecgRem = ent.include_ecg_pft_pkg ? Math.max(0, activeMembers.length - ecgLower.length) : 0;

    const isDiscountOnly = !ent.include_blood_pkg && !ent.include_ecg_pft_pkg;

    safeSetText(
        "vd-plan-type",
        `${memberCount} Member${memberCount > 1 ? "s" : ""} ${isDiscountOnly ? "Discount-Only VIP" : (memberCount >= 2 ? "Family VIP" : "Individual VIP")} (6 Months)`
    );
    safeSetText("vd-start", vd.start_date || vd.vip_start_date || (isUserVip ? "Active" : "Pending"));
    safeSetText("vd-end", vd.end_date || vd.vip_end_date || (isUserVip ? "6 Months" : "Pending"));

    const pkgStatusBox = document.getElementById("vd-pkg-status");
    if (pkgStatusBox) {
        const discLine = `<div><strong>• VIP Test Discounts (Up to 50% OFF):</strong> ${ent.discount_enabled ? `<span style="color:#059669;">Active ✓</span>` : `<span style="color:#64748b;">Not Included</span>`}</div>`;
        const bloodLine = ent.include_blood_pkg
            ? `<div><strong>• VIP Blood Health Package:</strong> ${bloodRem > 0 ? `<span style="color:#059669;">${bloodRem} of ${activeMembers.length} Available (₹0)</span>` : `<span style="color:#64748b;">All Claimed ✓</span>`}</div>`
            : `<div><strong>• VIP Blood Health Package:</strong> <span style="color:#64748b;">Not Included in This Plan</span></div>`;
        const ecgLine = ent.include_ecg_pft_pkg
            ? `<div><strong>• ECG + PFT + 50+ Body Parameters:</strong> ${ecgRem > 0 ? `<span style="color:#059669;">${ecgRem} of ${activeMembers.length} Available (₹0)</span>` : `<span style="color:#64748b;">All Claimed ✓</span>`}</div>`
            : `<div><strong>• ECG + PFT + 50+ Body Parameters:</strong> <span style="color:#64748b;">Not Included in This Plan</span></div>`;
        pkgStatusBox.innerHTML = discLine + bloodLine + ecgLine;
    }

    const mem1 = document.getElementById("vd-mem1");
    const mem2 = document.getElementById("vd-mem2");
    const mem3 = document.getElementById("vd-mem3");
    if (mem2) mem2.style.display = "none";
    if (mem3) mem3.style.display = "none";

    if (mem1) {
        mem1.style.cssText = "display:flex; flex-direction:column; gap:7px; background:transparent; border:none; padding:0; margin-bottom:8px;";
        mem1.innerHTML = activeMembers.map((mName, idx) => {
            const subId = (vd.members_list && vd.members_list[idx] && vd.members_list[idx].member_id)
                || vd[`member${idx + 1}_id`]
                || `${pUserId}_M${idx + 1}`;
            const roleTag = idx === 0 ? `<small style="color:#64748b;"> (Self)</small>` : `<small style="color:#64748b;"> (Family)</small>`;
            const safeMName = String(mName || "").replace(/'/g, "\\'");
            return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; width:100%; background:#ffffff; border:1px solid var(--border); padding:9px 13px; border-radius:10px;">
                        <span><strong>${escapeHtml(mName)}</strong>${roleTag}</span>
                        <div style="display:flex; align-items:center; gap:6px;">
                            <span style="font-size:11px; background:#e6f0fa; color:#0056b3; padding:3px 8px; border-radius:5px; font-weight:800;">${escapeHtml(subId)}</span>
                            <button type="button" onclick="openDashVipEditByName('${safeMName}')" title="Request Name/DOB Correction" style="border:1px solid #cbd5e1; background:#f8fafc; color:#0056b3; padding:3px 7px; border-radius:6px; font-size:10.5px; font-weight:800; cursor:pointer;"><i class="fas fa-pen"></i></button>
                        </div>
                    </div>`;
        }).join("");
    }

    if (!cardBox || !grid) return;
    if (!isUserVip) {
        cardBox.style.display = "none";
        return;
    }

    cardBox.style.display = "block";
    if (validityMini) {
        const endStr = vd.end_date || vd.vip_end_date || "";
        validityMini.innerText = `${memberCount} Member${memberCount > 1 ? "s" : ""} 6-Month Plan${endStr ? " • Valid till " + endStr : ""}${ent.discount_enabled ? " • Up to 50% OFF on Tests" : ""}`;
    }

    const buildMemberRows = (pkgId, claimedListLower, btnBg) => {
        return activeMembers.map(memberName => {
            const isClaimed = claimedListLower.includes(String(memberName).trim().toLowerCase());
            const safeM = String(memberName).replace(/'/g, "\\'");
            const btnHtml = isClaimed
                ? `<span style="color:#34d399; font-size:11px; font-weight:800;"><i class="fas fa-check-circle"></i> Claimed</span>`
                : `<button class="vip-pkg-claim-btn" style="background:${btnBg}; color:#0f172a;" onclick="claimSplitVipPackage('${pkgId}', '${safeM}')">Claim Now</button>`;
            return `<div class="vip-member-row"><span style="font-weight:700; color:#f8fafc;">${escapeHtml(memberName)}</span>${btnHtml}</div>`;
        }).join("");
    };

    const cards = [];
    if (ent.include_blood_pkg) {
        cards.push(`
        <div class="vip-pkg-item">
            <div>
                <h5>
                    <span>🩸 Blood Health Package</span>
                    <i class="fas fa-info-circle" style="color:#93c5fd; cursor:pointer;" onclick="showDashPopup('VIP-FREE-001')" title="View included tests"></i>
                </h5>
                <p>Complete NABL Blood Checkup (CBC, LFT, KFT, Lipid, Thyroid, HbA1c, Vitamin D3 &amp; B12, Urine) with Free Home Collection.</p>
            </div>
            <div>${buildMemberRows("VIP-FREE-001", bloodLower, "#f59e0b")}</div>
        </div>`);
    }

    if (ent.include_ecg_pft_pkg) {
        cards.push(`
        <div class="vip-pkg-item">
            <div>
                <h5>
                    <span>❤️ ECG + PFT + 50+ Body Para</span>
                    <i class="fas fa-info-circle" style="color:#93c5fd; cursor:pointer;" onclick="showDashPopup('VIP-FREE-002')" title="View details"></i>
                </h5>
                <p>Heart ECG, Lung Function Test (PFT) &amp; 50+ Body Composition Analysis directly at Bhavya Diagnostics Center.</p>
            </div>
            <div>${buildMemberRows("VIP-FREE-002", ecgLower, "#38bdf8")}</div>
        </div>`);
    }

    if (cards.length === 0) {
        grid.style.gridTemplateColumns = "1fr";
        grid.innerHTML = `
            <div class="vip-pkg-item" style="background:rgba(16,185,129,0.14); border-color:rgba(52,211,153,0.4);">
                <div>
                    <h5 style="color:#34d399;"><span>🏷️ VIP Discount Membership Active (6 Months)</span></h5>
                    <p>You enjoy exclusive VIP discounted rates (up to 50% OFF) on 700+ NABL blood tests &amp; packages for <strong>${escapeHtml(activeMembers.join(", "))}</strong>.</p>
                </div>
                <button class="vip-pkg-claim-btn" style="background:#facc15; color:#0f172a; width:max-content; padding:8px 14px;" onclick="window.location.href='../booking/booking.html'">
                    <i class="fas fa-microscope"></i> Book Tests at VIP Rates
                </button>
            </div>`;
    } else {
        grid.style.gridTemplateColumns = cards.length === 1 ? "1fr" : "";
        grid.innerHTML = cards.join("");
    }
}

function claimSplitVipPackage(pkgId, memberName = "") {
    const id = String(pkgId || "VIP-FREE-001").toUpperCase();

    if (id === "VIP-FREE-001" && !currentVipEntitlements.include_blood_pkg) {
        showToast("Complimentary Blood Package is not included in your VIP plan.", "error");
        return;
    }
    if (id === "VIP-FREE-002" && !currentVipEntitlements.include_ecg_pft_pkg) {
        showToast("Complimentary ECG + PFT Package is not included in your VIP plan.", "error");
        return;
    }

    let cart = JSON.parse(localStorage.getItem("bhavyaCart")) || [];
    let existingIdx = cart.findIndex(item => String(item.service_id).toUpperCase() === id);

    if (existingIdx === -1) {
        const liveSvc = dashAllServices.find(s => String(s.service_id).toUpperCase() === id);
        const defaultName = id === "VIP-FREE-002"
            ? "VIP Package: ECG + PFT + 50+ Body Parameters"
            : "VIP Package: Platinum Blood Health Package";
        cart.push({
            service_id: id,
            service_name: liveSvc ? dashFormatText(liveSvc.service_name) : defaultName,
            price: 0,
            mrp_price: liveSvc ? dashFormatPrice(liveSvc.service_price) : (id === "VIP-FREE-002" ? 2000 : 6000),
            basic_price: liveSvc ? dashFormatPrice(liveSvc.basic_price) : (id === "VIP-FREE-002" ? 700 : 4000),
            vip_price: 0,
            qty: 1,
            vip_target_member: memberName,
            service_type: liveSvc ? liveSvc.service_type : (id === "VIP-FREE-002" ? "ecg" : "profile"),
            labs: liveSvc ? (liveSvc.labs || "") : (id === "VIP-FREE-002" ? "Bhavya Diagnostics" : ""),
            lab_cost: liveSvc ? (Number(liveSvc.lab_cost) || 0) : 0
        });
    } else if (memberName) {
        cart[existingIdx].vip_target_member = memberName;
    }

    localStorage.setItem("bhavyaCart", JSON.stringify(cart));
    const memberQuery = memberName ? `&member=${encodeURIComponent(memberName)}` : "";
    window.location.href = `../booking/booking.html?view=cart${memberQuery}`;
}

function handleVipCardClick() {
    if (isUserVip) {
        document.getElementById("vip-details-modal").style.display = "block";
    } else {
        try { sessionStorage.removeItem("bhavya_vip_camp_mode"); } catch (e) {}
        window.location.href = "../vip/vip_member.html";
    }
}
// =======================================================
// BHAVYA DIAGNOSTICS - PATIENT DASHBOARD ENGINE
// Part 3 of 3: Sections 11 to 16
// =======================================================

// =======================================================
// 11. BOOKINGS, 30-MIN RESCHEDULE, RECEIPT, BOOK AGAIN & RE-TEST
// =======================================================
function getCleanPatientCollectorName(rawName) {
    const clean = String(rawName || "").trim();
    if (!clean) return "";
    const low = clean.toLowerCase();
    const blocked = [
        "admin", "super admin", "super_admin", "booking admin", "booking_staff",
        "report team", "report_staff", "vip desk", "vip_staff", "staff", "administrator"
    ];
    if (blocked.includes(low) || low.includes("super admin")) return "";
    return clean;
}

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
        if (rs === "SUCCESS") return "REFUNDED";
        if (["PENDING", "ONHOLD", "INITIATING", "PENDING_CHECK"].includes(rs)) return "REFUND PENDING";
        if (rs === "FAILED" || rs === "CANCELLED") return "REFUND " + rs;
        return "REFUND REVIEW";
    }
    if (!Number.isFinite(total) || total < 0 || row.refund_id || row.refund_amount || Object.prototype.hasOwnProperty.call(row,"payment_lock") ||
        (gateway && (!paid || !row.cf_payment_id || !row.cf_order_id ||
        row.payment_gateway !== "Cashfree" || row.cashfree_paid_inr !== total))) return "REVIEW";
    if (paid) return "PAID" + (label ? " · " + label : "");
    if (/cancel/i.test(row.status || "")) return "CANCELLED";
    return status === "DUE" || status === "UNPAID" ? "DUE" : "REVIEW";
}
function v8mBalance(bill, total, locked=false) {
    const paid = bill.startsWith("PAID");
    const due = bill === "DUE";
    const isRefundDone = bill === "REFUNDED";
    const isRefundWait = bill === "REFUND PENDING";
    const isRefundIssue = bill === "REFUND FAILED" || bill === "REFUND CANCELLED" || bill === "REFUND REVIEW";
    const color = paid ? "#04634d" : (isRefundDone ? "#0f172a" : (isRefundIssue ? "#991b1b" : "#8a4808"));
    const amount = Number(total).toLocaleString("en-IN",{maximumFractionDigits:2});
    const detail = locked ? "Payment verification in progress" : paid ? "✓ Paid ₹" + amount + bill.slice(4) : due ? "Payment pending (Due)" :
        isRefundDone ? ("↩ Refund completed · ₹" + amount) :
        isRefundWait ? ("⏳ Refund in progress (not yet credited) · ₹" + amount) :
        isRefundIssue ? ("⚠ Refund needs centre review — call 89501 12467") :
        bill === "CANCELLED" ? "Booking cancelled" : "Check payment with centre";
    const right = paid ? "Balance ₹0" : due ? "Balance ₹" + amount : (isRefundDone ? "REFUNDED" : (isRefundWait ? "REFUND PENDING" : (isRefundIssue ? "CALL CENTRE" : "Do not pay")));
    return `<div style="display:flex;gap:6px 12px;flex-wrap:wrap;justify-content:space-between;align-items:center;padding:8px 10px;margin-top:7px;border-radius:8px;font-size:12px;line-height:1.5;font-weight:700;background:${paid ? '#e7f7f1' : '#fff5e2'};color:${color}"><span>${detail}</span><strong>${right}</strong></div>`;
}

// V8M.8F | Block direct patient self-cancel on PAID, locked, refund or gateway bookings.
function isV8m8CancelBlocked(row) {
    if (!row || typeof row !== "object") return true;
    const isNormalized = Object.prototype.hasOwnProperty.call(row, "billLabel");
    const bill = isNormalized ? String(row.billLabel || "") : v8mBill(row);
    const paySt = String(row.payment_status || "").trim().toLowerCase();
    const hasLock = !!(row.m5Lock || Object.prototype.hasOwnProperty.call(row, "payment_lock"));
    const hasRefund = !!(row.m5Refund || row.refund_status || row.refund_id || row.refund_amount);
    const hasGateway = !!(row.m5Receipt || row.payment_gateway || row.cf_payment_id || row.cf_order_id || row.cashfree_method || row.payment_id || /cashfree|online/i.test(String(row.payment_mode || "")));
    const isPaid = bill.startsWith("PAID") || ["paid", "complete", "completed", "verified"].includes(paySt);
    const isReview = bill === "REVIEW";
    return hasLock || hasRefund || hasGateway || isPaid || isReview;
}

function normalizeBookingDoc(docId, d) {
    const items = Array.isArray(d.cart_items) ? d.cart_items : [];
    const labNames = [...new Set(items.map(i => i.selected_lab_name || i.lab_name).filter(Boolean))];
    const labDisplay = d.lab_id || (labNames.length > 0 ? labNames.join(", ") : "Bhavya Diagnostics");

    let collDate = String(d.collection_date || "").trim();
    let collTime = String(d.collection_time || "").trim();

    if ((!collDate || !collTime) && d.lab_slots && typeof d.lab_slots === "object") {
        const firstReg = Object.entries(d.lab_slots).find(([k, v]) => k !== "VIP_ECG_PFT_CENTRE" && v && (v.date || v.time));
        const fallbackSlot = firstReg ? firstReg[1] : Object.values(d.lab_slots).find(v => v && (v.date || v.time));
        if (fallbackSlot) {
            if (!collDate && fallbackSlot.date) collDate = String(fallbackSlot.date).trim();
            if (!collTime && fallbackSlot.time) collTime = String(fallbackSlot.time).trim();
        }
    }

    let slotDisplay = d.slot || "";
    if (!slotDisplay && d.lab_slots && typeof d.lab_slots === "object") {
        slotDisplay = Object.values(d.lab_slots)
            .filter(s => s && (s.date || s.time))
            .map(s => `${s.date || ""} ${s.time || ""}`.trim())
            .join(" | ");
    }
    if (!slotDisplay && collDate) {
        slotDisplay = `${collDate} ${collTime}`.trim();
    }
    if (!slotDisplay) slotDisplay = "As Scheduled";

    const fullAddress = [d.address, d.area, d.city, d.pincode].filter(Boolean).join(", ");
    const createdTs = getTimestampMillis(d.created_at || d.date);

    // Support all possible discount field names saved by booking.js / admin.js
    const walletUsed = resolvePositiveWalletUsed(d);
    const referralDiscount = Number(d.referral_discount ?? d.ref_discount ?? d.referral_bonus_discount ?? 0) || 0;
    const referralCode = String(d.referral_code_used || d.referral_code || d.applied_referral_code || "").trim().toUpperCase();
    const promoDiscount = Number(d.promo_discount ?? d.coupon_discount ?? 0) || 0;
    const promoCode = String(d.promo_code || d.promo_code_used || d.coupon_code || "").trim().toUpperCase();
    const collectionCharge = Number(d.collection_charge ?? 0) || 0;
    const finalPayable = Number(d.final_total ?? d.final_payable ?? 0) || 0;

    const itemsSum = items.reduce((sum, it) => sum + ((Number(it.price || 0)) * (Number(it.qty || 1))), 0);
    let computedSubtotal = Number(d.subtotal ?? 0) || 0;
    const totalAppliedDisc = walletUsed + referralDiscount + promoDiscount;
    if (computedSubtotal <= 0) {
        computedSubtotal = itemsSum > 0 ? itemsSum : Math.max(0, finalPayable - collectionCharge + totalAppliedDisc);
    } else if (itemsSum > 0 && computedSubtotal === finalPayable && totalAppliedDisc > 0 && itemsSum > finalPayable) {
        computedSubtotal = itemsSum;
    }

    return {
        order_id: d.order_id || docId,
        date: formatFirestoreDate(d.created_at || d.date),
        timestamp: createdTs,
        completed_at_ms: getTimestampMillis(d.completed_at || d.updated_at || d.created_at),
        patient_name: d.patient_name || "Patient",
        patient_age: d.patient_age || "",
        patient_age_display: d.patient_age_display || "",
        patient_gender: d.patient_gender || "",
        selected_members: Array.isArray(d.selected_members) ? d.selected_members : [],
        mobile: d.mobile || "",
        email: d.email || "",
        lab_id: labDisplay,
        lab_slots: (d.lab_slots && typeof d.lab_slots === "object") ? d.lab_slots : {},
        collection_date: collDate,
        collection_time: collTime,
        cart_items: items,
        subtotal: computedSubtotal,
        total_mrp: Number(d.total_mrp ?? 0) || 0,
        collection_charge: collectionCharge,
        mrp_discount: Number(d.mrp_discount ?? 0) || 0,
        vip_discount: Number(d.vip_discount ?? 0) || 0,
        free_collection_discount: Number(d.free_collection_discount ?? 0) || 0,
        wallet_used: walletUsed,
        referral_discount: referralDiscount,
        referral_code: referralCode,
        promo_discount: promoDiscount,
        promo_code: promoCode,
        total_discount: Number(d.total_discount ?? totalAppliedDisc) || totalAppliedDisc,
        pricing_tier: String(d.pricing_tier || "basic").toUpperCase(),
        booking_source: String(d.booking_source || "online").toLowerCase(),
        camp_area: d.camp_area || "",
        is_clubbed_visit: !!d.is_clubbed_visit,
        clubbed_with_order_id: d.clubbed_with_order_id || "",
        final_payable: finalPayable,
        fulfillment: d.fulfillment || (items.some(i => i.fulfillment === "home") ? "home" : "center"),
        address: fullAddress || "Center / Camp Walk-in",
        slot: slotDisplay,
        vip_ecg_pft_date: d.vip_ecg_pft_date || "",
        vip_ecg_pft_time: d.vip_ecg_pft_time || "",
        status: String(d.status || "Pending").toLowerCase(),
        cancel_reason: d.cancel_reason || "",
        payment_status: String(d.payment_status || "").toLowerCase(),
        billLabel: v8mBill(d),
        ...m5Fields(docId,d),
        sample_collected_by: getCleanPatientCollectorName(d.sample_collected_by),
        sample_collected_at_ms: getTimestampMillis(d.sample_collected_at),
        reverted_to_basic: !!d.reverted_to_basic,
        report_pdf: mergeBookingReportUrls(d),
        retest_report_url: d.retest_report_url || "",
        retest_status: d.retest_status || "",
        hand_reports: d.hand_reports || "",
        hard_copy_requested: !!d.hard_copy_requested,
        hard_copy_status: String(d.hard_copy_status || "").trim(),
        hard_copy_mode: String(d.hard_copy_mode || "").trim(),
        hard_copy_delivered_by: sanitizeDeliveredByName(d.hard_copy_delivered_by),
        hard_copy_receiver: String(d.hard_copy_receiver || "").trim(),
        hard_copy_note: String(d.hard_copy_note || "").trim(),
        hard_copy_delivered_at: d.hard_copy_delivered_at ? formatFirestoreDate(d.hard_copy_delivered_at) : "",
        rating: d.rating || ""
    };
}

// =======================================================
// 30-MINUTE BEFORE COLLECTION TIME RESCHEDULE ENGINE
// =======================================================
function dashGetLocalIsoDateOffset(daysOffset = 0) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

function dashParseTimeToMins(t) {
    if (!t) return null;
    const match = String(t).match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (!match) return null;
    let h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const ampm = match[3].toUpperCase();
    if (ampm === "PM" && h < 12) h += 12;
    if (ampm === "AM" && h === 12) h = 0;
    return (h * 60) + m;
}

function dashFormatMinsToTime(mins) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    const ampm = h >= 12 ? "PM" : "AM";
    let h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${ampm}`;
}

function getScheduledCollectionMillis(bk) {
    if (!bk) return null;
    let dStr = String(bk.collection_date || "").trim();
    let tStr = String(bk.collection_time || "").trim();

    if ((!dStr || !tStr) && bk.slot) {
        const dMatch = String(bk.slot).match(/(\d{4}-\d{2}-\d{2})/);
        const tMatch = String(bk.slot).match(/(\d{1,2}:\d{2}\s*(?:AM|PM))/i);
        if (!dStr && dMatch) dStr = dMatch[1];
        if (!tStr && tMatch) tStr = tMatch[1];
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) return null;
    const mins = dashParseTimeToMins(tStr);
    if (mins === null) return null;

    const [yyyy, mm, dd] = dStr.split("-").map(Number);
    const dt = new Date(yyyy, mm - 1, dd, Math.floor(mins / 60), mins % 60, 0, 0);
    return isNaN(dt.getTime()) ? null : dt.getTime();
}

function canRescheduleBooking(bk) {
    if (!bk) return { allowed: false, reason: "Booking not found.", lockedBy30Min: false };
    const st = String(bk.status || "").toLowerCase();
    if (st.includes("complete") || st.includes("cancel") || st.includes("sample")) {
        return { allowed: false, reason: "Cannot change time after sample collection or completion.", lockedBy30Min: false };
    }
    if (bk.booking_source === "camp") {
        return { allowed: false, reason: "Health Camp bookings follow camp timings.", lockedBy30Min: false };
    }

    const schedMs = getScheduledCollectionMillis(bk);
    if (schedMs !== null) {
        const minsLeft = (schedMs - Date.now()) / (1000 * 60);
        if (minsLeft < 30) {
            return {
                allowed: false,
                lockedBy30Min: true,
                reason: "Collection time can only be changed up to 30 minutes before the scheduled slot."
            };
        }
    }
    return { allowed: true, reason: "", lockedBy30Min: false };
}

function openRescheduleModal(orderId) {
    const bk = globalBookingsData.find(b => normalizeOrderId(b.order_id) === normalizeOrderId(orderId));
    if (!bk) {
        showToast("Booking details not found.", "error");
        return;
    }

    const check = canRescheduleBooking(bk);
    if (!check.allowed) {
        showToast(check.reason, "error");
        return;
    }

    const todayIso = dashGetLocalIsoDateOffset(0);
    const tomorrowIso = dashGetLocalIsoDateOffset(1);
    const curDate = (bk.collection_date && bk.collection_date >= todayIso) ? bk.collection_date : todayIso;

    reschedSelectedDate = curDate;
    reschedSelectedTime = "";

    document.getElementById("reschedOrderIdHidden").value = bk.order_id;
    document.getElementById("reschedOrderIdTxt").innerText = "#" + bk.order_id;
    document.getElementById("reschedCurrentSlotTxt").innerText = formatCleanCollectionSlot(bk);

    const dateInp = document.getElementById("reschedDateInput");
    if (dateInp) {
        dateInp.min = todayIso;
        dateInp.value = reschedSelectedDate;
    }

    updateReschedQuickChips(todayIso, tomorrowIso);
    renderReschedTimeSlots(reschedSelectedDate);
    document.getElementById("rescheduleModal").style.display = "block";
}

function updateReschedQuickChips(todayIso, tomorrowIso) {
    const cToday = document.getElementById("reschedChipToday");
    const cTomorrow = document.getElementById("reschedChipTomorrow");
    if (cToday) cToday.classList.toggle("selected", reschedSelectedDate === todayIso);
    if (cTomorrow) cTomorrow.classList.toggle("selected", reschedSelectedDate === tomorrowIso);
}

function selectReschedQuickDate(which) {
    const todayIso = dashGetLocalIsoDateOffset(0);
    const tomorrowIso = dashGetLocalIsoDateOffset(1);
    reschedSelectedDate = (which === "tomorrow") ? tomorrowIso : todayIso;
    reschedSelectedTime = "";

    const dateInp = document.getElementById("reschedDateInput");
    if (dateInp) dateInp.value = reschedSelectedDate;

    updateReschedQuickChips(todayIso, tomorrowIso);
    renderReschedTimeSlots(reschedSelectedDate);
}

function onReschedDateChange(val) {
    if (!val) return;
    reschedSelectedDate = val;
    reschedSelectedTime = "";
    updateReschedQuickChips(dashGetLocalIsoDateOffset(0), dashGetLocalIsoDateOffset(1));
    renderReschedTimeSlots(val);
}

function renderReschedTimeSlots(dateStr) {
    const grid = document.getElementById("reschedTimeSlotsGrid");
    if (!grid || !dateStr) return;

    const todayIso = dashGetLocalIsoDateOffset(0);
    const isToday = (dateStr === todayIso);
    const now = new Date();
    const currentMins = (now.getHours() * 60) + now.getMinutes();
    const minLeadMins = 30;

    const openM = dashParseTimeToMins("07:00 AM");
    const closeM = dashParseTimeToMins("08:00 PM");

    let html = "";
    let count = 0;
    for (let t = openM; t <= closeM - 30; t += 30) {
        if (isToday && t < (currentMins + minLeadMins)) continue;
        const slotStr = dashFormatMinsToTime(t);
        const isSel = reschedSelectedTime === slotStr;
        html += `<button type="button" class="resched-slot-btn notranslate ${isSel ? "selected" : ""}" onclick="selectReschedTimeSlot('${slotStr}')">${slotStr}</button>`;
        count++;
    }

    if (count === 0) {
        html = `<div style="grid-column:1/-1; font-size:12px; color:#dc2626; font-weight:700; padding:6px 0;">
            No slots left for Today (7:00 AM – 8:00 PM). Tap <b>Tomorrow</b> above.
        </div>`;
    }
    grid.innerHTML = html;
}

function selectReschedTimeSlot(timeStr) {
    reschedSelectedTime = timeStr;
    document.querySelectorAll("#reschedTimeSlotsGrid .resched-slot-btn").forEach(btn => {
        btn.classList.toggle("selected", btn.innerText === timeStr);
    });
}

async function submitRescheduleSlot() {
    const orderId = String(document.getElementById("reschedOrderIdHidden")?.value || "").trim();
    if (!orderId || !db || !currentAuthUser) return;

    if (!reschedSelectedDate || !reschedSelectedTime) {
        showToast("Please select a new Date and Time slot.", "error");
        return;
    }

    const bk = globalBookingsData.find(b => normalizeOrderId(b.order_id) === normalizeOrderId(orderId));
    const check = canRescheduleBooking(bk);
    if (!check.allowed) {
        showToast(check.reason, "error");
        document.getElementById("rescheduleModal").style.display = "none";
        return;
    }

    const [yyyy, mm, dd] = reschedSelectedDate.split("-").map(Number);
    const chosenMins = dashParseTimeToMins(reschedSelectedTime);
    const newSlotDt = new Date(yyyy, mm - 1, dd, Math.floor(chosenMins / 60), chosenMins % 60, 0, 0);
    if ((newSlotDt.getTime() - Date.now()) < 25 * 60 * 1000) {
        showToast("Please select a time slot at least 30 minutes from now.", "error");
        return;
    }

    const btn = document.getElementById("btnConfirmReschedule");
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Updating...'; }

    try {
        const orderRef = db.collection("bookings").doc(bk.order_id);
        const snap = await orderRef.get();
        if (!snap.exists) throw new Error("Booking not found.");

        const liveData = snap.data();
        const liveStatus = String(liveData.status || "").toLowerCase();
        if (liveStatus.includes("complete") || liveStatus.includes("cancel") || liveStatus.includes("sample")) {
            throw new Error("This booking can no longer be rescheduled.");
        }

        const updatedLabSlots = (liveData.lab_slots && typeof liveData.lab_slots === "object")
            ? { ...liveData.lab_slots }
            : {};
        const slotKeys = Object.keys(updatedLabSlots);
        if (slotKeys.length === 0) {
            updatedLabSlots["BHAVYA_DIAGNOSTICS"] = {
                date: reschedSelectedDate,
                time: reschedSelectedTime,
                lab_name: bk.lab_id || "Bhavya Diagnostics"
            };
        } else {
            slotKeys.forEach(k => {
                if (k === "VIP_ECG_PFT_CENTRE") return;
                updatedLabSlots[k] = {
                    ...(updatedLabSlots[k] || {}),
                    date: reschedSelectedDate,
                    time: reschedSelectedTime
                };
            });
        }

        const oldSlotDisplay = formatCleanCollectionSlot(bk);
        const newSlotDisplay = `${reschedSelectedDate} ${reschedSelectedTime}`;

        await orderRef.update({
            collection_date: reschedSelectedDate,
            collection_time: reschedSelectedTime,
            slot: newSlotDisplay,
            lab_slots: updatedLabSlots,
            previous_slot: oldSlotDisplay,
            rescheduled_by: "patient",
            rescheduled_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        await sendAutoEmail({
            type: "booking",
            to: ["booking@bhavyadiagnostics.com", "contact@bhavyadiagnostics.com"],
            replyTo: "booking@bhavyadiagnostics.com",
            subject: `⏰ Booking Rescheduled: #${bk.order_id} - ${bk.patient_name}`,
            html: `<div style="font-family:Arial,sans-serif;padding:16px;border:1px solid #e2e8f0;border-radius:10px;">
                    <h3 style="color:#0056b3;margin-top:0;">Collection Time Changed by Patient</h3>
                    <p><b>Order ID:</b> #${escapeHtml(bk.order_id)}<br>
                    <b>Patient:</b> ${escapeHtml(bk.patient_name)} (${escapeHtml(bk.mobile || "")})<br>
                    <b>Previous Slot:</b> ${escapeHtml(oldSlotDisplay)}<br>
                    <b>New Slot:</b> <strong style="color:#059669;">${escapeHtml(reschedSelectedDate)} at ${escapeHtml(reschedSelectedTime)}</strong></p>
                   </div>`
        });

        if (bk.email && bk.email.includes("@")) {
            sendAutoEmail({
                type: "booking",
                to: bk.email,
                subject: `Collection Time Updated (#${bk.order_id}) - Bhavya Diagnostics`,
                html: `<p>Dear <b>${escapeHtml(bk.patient_name)}</b>,</p>
                       <p>Your sample collection slot for Order <b>#${escapeHtml(bk.order_id)}</b> has been updated to <b>${escapeHtml(reschedSelectedDate)} at ${escapeHtml(reschedSelectedTime)}</b>.</p>
                       <p style="font-size:12px;color:#64748b;">Bhavya Diagnostics Bahadurgarh • Helpline: 89501 12467</p>`
            });
        }

        document.getElementById("rescheduleModal").style.display = "none";
        showToast(`Collection time updated to ${reschedSelectedDate} at ${reschedSelectedTime}!`, "success");
    } catch (e) {
        showToast("Could not reschedule: " + e.message, "error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check"></i> Save New Time'; }
    }
}

function parseReportUrls(rawVal) {
    if (!rawVal) return [];
    if (Array.isArray(rawVal)) return rawVal.filter(u => u && String(u).trim() !== "");
    const str = String(rawVal).trim();
    if (!str) return [];
    try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) return parsed.filter(u => u && String(u).trim() !== "");
    } catch (e) {}
    return [str];
}

function buildRetestStatusOrBtnHtml(bk) {
    const normId = normalizeOrderId(bk.order_id);
    const rt = retestByOrderMap.get(normId);
    const retestPdf = (rt && rt.retest_report_url) || bk.retest_report_url || "";

    if (retestPdf || (rt && String(rt.status || "").toLowerCase() === "completed")) {
        return `
        <div style="margin-top:10px; padding:11px 12px; background:#eff6ff; border:1.5px solid #3b82f6; border-radius:10px;">
            <div style="font-size:11.5px; color:#1d4ed8; font-weight:800; margin-bottom:4px;">
                <i class="fas fa-shield-alt"></i> Same-Sample Re-check Completed
            </div>
            ${rt && rt.test_name ? `<div style="font-size:11.5px; color:#334155;"><strong>Tests:</strong> ${escapeHtml(rt.test_name)}</div>` : ""}
            ${rt && rt.admin_remarks ? `<div style="font-size:11.5px; color:#475569; margin-top:3px;"><strong>Lab Remarks:</strong> ${escapeHtml(rt.admin_remarks)}</div>` : ""}
            ${retestPdf ? `<a href="${escapeHtml(retestPdf)}" target="_blank" rel="noopener noreferrer" style="display:block; text-align:center; margin-top:8px; padding:10px; background:#2563eb; color:white; border-radius:8px; text-decoration:none; font-weight:800; font-size:12px;"><i class="fas fa-file-download"></i> Download Verified Re-test PDF</a>` : ""}
        </div>`;
    }

    if (rt || bk.retest_status) {
        const st = String((rt && rt.status) || bk.retest_status || "Pending").toLowerCase();

        if (st === "rejected") {
            return `
            <div style="margin-top:10px; padding:11px 12px; background:#fef2f2; border:1.5px solid #ef4444; border-radius:10px; font-size:12px; color:#991b1b; line-height:1.5;">
                <div style="font-weight:800; margin-bottom:3px;"><i class="fas fa-times-circle"></i> Re-check Request Rejected</div>
                ${rt && rt.test_name ? `<div><strong>Tests:</strong> ${escapeHtml(rt.test_name)}</div>` : ""}
                <div style="margin-top:4px; background:#ffffff; padding:7px 9px; border-radius:7px; border:1px solid #fecaca;">
                    <strong>Reason:</strong> ${escapeHtml((rt && rt.admin_remarks) || "Request did not meet same-sample re-check criteria.")}
                </div>
            </div>`;
        }

        if (st === "approved" || st === "recheck_in_progress") {
            return `
            <div style="margin-top:10px; padding:11px 12px; background:#ecfdf5; border:1.5px solid #10b981; border-radius:10px; font-size:12px; color:#065f46; line-height:1.5;">
                <div style="font-weight:800; margin-bottom:3px;"><i class="fas fa-check-circle"></i> Same-Sample Re-check Approved</div>
                ${rt && rt.test_name ? `<div><strong>Tests:</strong> ${escapeHtml(rt.test_name)}</div>` : ""}
                ${rt && rt.admin_remarks ? `<div style="margin-top:4px; background:#ffffff; padding:7px 9px; border-radius:7px; border:1px solid #a7f3d0;"><strong>Lab Note:</strong> ${escapeHtml(rt.admin_remarks)}</div>` : ""}
            </div>`;
        }

        return `
        <div style="margin-top:10px; padding:10px 12px; background:#fffbeb; border:1.5px solid #f59e0b; border-radius:10px; font-size:12px; color:#92400e; line-height:1.5;">
            <div style="font-weight:800;"><i class="fas fa-hourglass-half"></i> Re-check Request Under Quality Review</div>
            <div>${rt && rt.test_name ? `<strong>Tests:</strong> ${escapeHtml(rt.test_name)} &bull; ` : ""}Our Quality Team is reviewing your request for same-sample re-run.</div>
        </div>`;
    }

    const stLow = String(bk.status || "").toLowerCase();
    const hasReport = parseReportUrls(bk.report_pdf).length > 0;
    if (stLow === "cancelled" || !hasReport) return "";

    const payUp = String(bk.payment_status || "DUE").toUpperCase();
    const isPaidOrFree = payUp.startsWith("PAID") || Number(bk.final_total || 0) <= 0;
    if (!isPaidOrFree) {
        return `<div style="margin-top:8px; font-size:11px; color:#92400e; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:7px 9px; text-align:center; font-weight:700;"><i class="fas fa-info-circle"></i> Same-sample re-check is available on paid completed orders.</div>`;
    }

    const baseMs = bhvGetRetestSampleBaseMs(bk, getTimestampMillis);
    const hoursPassed = baseMs > 0 ? ((Date.now() - baseMs) / (1000 * 60 * 60)) : 0;
    if (baseMs > 0 && hoursPassed > BHV_RETEST_WINDOW_HOURS) {
        return `<div style="margin-top:8px; font-size:11px; color:#64748b; text-align:center; font-weight:600;"><i class="fas fa-lock"></i> 48-hour same-sample re-check window closed (from sample collection).</div>`;
    }
    const hrsLeft = baseMs > 0 ? Math.max(1, Math.floor(BHV_RETEST_WINDOW_HOURS - hoursPassed)) : 48;

    return `<button onclick="openRetestModal('${escapeHtml(bk.order_id)}')" style="margin-top:8px; width:100%; background:#ffffff; color:var(--primary); border:1.5px solid var(--primary); padding:9px; border-radius:8px; font-size:12px; font-weight:800; cursor:pointer;"><i class="fas fa-shield-alt"></i> Request Same-Sample Re-check (${hrsLeft}h left)</button>`;
}

function clearBookingFilters() {
    document.getElementById("searchBookingText").value = "";
    document.getElementById("searchBookingDate").value = "";
    renderBookingCards(globalBookingsData);
}

function filterMyBookings() {
    const searchText = document.getElementById("searchBookingText").value.toLowerCase().trim();
    const searchDate = document.getElementById("searchBookingDate").value;
    const filtered = globalBookingsData.filter(bk => {
        let matchText = true;
        if (searchText !== "") {
            const testNames = (bk.cart_items || []).map(i => (typeof i === "object" && i !== null) ? (i.service_name || i.test_name || "") : String(i)).join(" ").toLowerCase();
            matchText = (bk.lab_id || "").toLowerCase().includes(searchText) || testNames.includes(searchText) || (bk.order_id || "").toLowerCase().includes(searchText);
        }
        let matchDate = true;
        if (searchDate !== "") {
            const [year, month, day] = searchDate.split("-");
            matchDate = (bk.date || "").includes(`${day}-${month}-${year}`) || (bk.slot || "").includes(searchDate) || (bk.collection_date || "").includes(searchDate);
        }
        return matchText && matchDate;
    });
    renderBookingCards(filtered);
}

function renderBookingCards(bookings) {
    const container = document.getElementById("patientBookingsContainer");
    if (!container) return;

    if (bookings.length === 0) {
        container.innerHTML = `<div class="bk-empty-state">
            <i class="fas fa-microscope"></i>
            <p>No lab bookings found yet.</p>
            <button type="button" onclick="window.location.href='../booking/booking.html'">Book Your First Test</button>
        </div>`;
        return;
    }

    let cardsHtml = "";
    bookings.forEach(bk => {
        const items = Array.isArray(bk.cart_items) ? bk.cart_items : [];
        let testsListHtml = items.length > 0
            ? `<div class="bk-test-list">` +
              items.map(item => {
                  const isObj = (typeof item === "object" && item !== null);
                  const tName = isObj ? (item.service_name || item.test_name || "Lab Test") : String(item);
                  const qtyNum = isObj ? Number(item.qty || 1) : 1;
                  const qtyStr = qtyNum > 1 ? ` <span class="bk-qty-tag">x${qtyNum}</span>` : "";
                  const sidUp = isObj ? String(item.service_id || "").toUpperCase() : "";
                  const isDupCovered = isObj && !!item.is_duplicate_covered;
                  const isVipFree = sidUp && isVipFreeServiceId(sidUp);
                  let priceHtml = "";
                  let tagHtml = "";
                  if (isDupCovered) {
                      const pkgLabel = item.included_in_package ? `Included in ${escapeHtml(item.included_in_package)}` : "Included in Package";
                      tagHtml = `<div class="bk-included-note"><i class="fas fa-check-circle"></i> ${pkgLabel}</div>`;
                      priceHtml = `<span class="bk-test-price free">₹0</span>`;
                  } else if (isVipFree) {
                      tagHtml = `<div class="bk-included-note"><i class="fas fa-crown"></i> Complimentary VIP Package</div>`;
                      priceHtml = `<span class="bk-test-price free">₹0</span>`;
                  } else if (isObj && item.price !== undefined) {
                      priceHtml = `<span class="bk-test-price">₹${(Number(item.price) * qtyNum).toLocaleString("en-IN")}</span>`;
                  }
                  const itemLabRaw = isObj ? (item.selected_lab_name || item.lab_name || "") : "";
                  const itemLabHtml = itemLabRaw ? `<div class="bk-test-lab-line">${buildDashLabBadgesHtml(itemLabRaw, true)}</div>` : "";
                  return `<div class="bk-test-row">
                            <div class="bk-test-name-wrap"><strong>${escapeHtml(tName)}${qtyStr}</strong>${itemLabHtml}${tagHtml}</div>
                            ${priceHtml}
                          </div>`;
              }).join("") + `</div>`
            : `<p class="bk-muted-line">No test details available.</p>`;

        const safeStatus = String(bk.status || "pending").toLowerCase();
        let badgeClass = "status-warning";
        let statusText = "Pending";
        let statusKey = "pending";
        let isComplete = false;

        if (safeStatus.includes("sample")) { badgeClass = "status-info"; statusText = "Sample Collected"; statusKey = "sample"; }
        else if (safeStatus.includes("confirm")) { badgeClass = "status-primary"; statusText = "Confirmed"; statusKey = "confirmed"; }
        else if (safeStatus.includes("complete")) { badgeClass = "status-success"; statusText = "Completed"; statusKey = "completed"; isComplete = true; }
        else if (safeStatus.includes("cancel")) { badgeClass = "status-danger"; statusText = "Cancelled"; statusKey = "cancelled"; }

        const modeDisplay = bk.booking_source === "camp"
            ? `Health Camp${bk.camp_area ? " (" + bk.camp_area + ")" : ""}`
            : (String(bk.fulfillment || "").includes("home") ? "Home Collection" : "Centre Visit");
        const sourceTagHtml = bk.booking_source === "camp"
            ? `<span class="bk-source-pill camp">Camp</span>`
            : (bk.booking_source === "walkin" ? `<span class="bk-source-pill walkin">Walk-in</span>` : "");

        const payStatus = bk.billLabel;
        const ageText = bk.patient_age_display || (bk.patient_age ? `${bk.patient_age} Yrs` : "");
        const patientDisplay = (bk.selected_members && bk.selected_members.length > 1)
            ? bk.selected_members.map(m => `${m.name} (${m.age_display || (m.age ? m.age + "Y" : "")}/${m.gender || ""})`).join(", ")
            : `${bk.patient_name}${(ageText || bk.patient_gender) ? ` (${[ageText, bk.patient_gender].filter(Boolean).join(" / ")})` : ""}`;

        const vipEcgCell = (bk.vip_ecg_pft_date && bk.vip_ecg_pft_time)
            ? `<div class="bk-info-cell">
                 <span class="bk-cell-label">VIP ECG / PFT Slot</span>
                 <span class="bk-cell-value accent-amber">${escapeHtml(bk.vip_ecg_pft_date)} · ${escapeHtml(bk.vip_ecg_pft_time)}</span>
               </div>`
            : "";

        const collectorCell = bk.sample_collected_by
            ? `<div class="bk-info-cell">
                 <span class="bk-cell-label">Sample Collected By</span>
                 <span class="bk-cell-value accent-blue">${escapeHtml(bk.sample_collected_by)}</span>
               </div>`
            : "";

        const clubbedBadge = (bk.is_clubbed_visit && bk.clubbed_with_order_id)
            ? `<div class="bk-banner ok"><i class="fas fa-truck"></i> Clubbed Same-Visit Collection with Order #${escapeHtml(bk.clubbed_with_order_id)} (FREE)</div>`
            : "";

        const cancelReasonNote = (safeStatus.includes("cancel") && bk.cancel_reason)
            ? `<div class="bk-banner danger"><i class="fas fa-ban"></i> Cancellation Reason: ${escapeHtml(bk.cancel_reason)}</div>`
            : "";

        const revertedNote = bk.reverted_to_basic
            ? `<div class="bk-banner danger"><i class="fas fa-info-circle"></i> Prices were converted to Standard Basic rates because VIP Membership was not approved.</div>`
            : "";

        const hasRepeatableItems = items.some(it => {
            const sid = String((it && it.service_id) || "").toUpperCase();
            return sid && !isVipFreeServiceId(sid) && !sid.startsWith("SURP-");
        });

        const safeOrderIdEsc = escapeHtml(bk.order_id);
        const utilityRowHtml = `
            <div class="booking-action-row" style="${hasRepeatableItems ? "" : "grid-template-columns:1fr;"}">
                <button type="button" class="btn-bill-print" onclick="openBillPreview('${safeOrderIdEsc}')">
                    <i class="fas fa-file-invoice"></i> Bill / Receipt
                </button>
                ${hasRepeatableItems ? `<button type="button" class="btn-book-again" onclick="bookAgainOrder('${safeOrderIdEsc}')"><i class="fas fa-redo-alt"></i> Book Again</button>` : ""}
            </div>`;

        let billDiscountLinesHtml = "";
        if (bk.wallet_used > 0 || bk.promo_discount > 0 || bk.referral_discount > 0 || bk.collection_charge > 0 || bk.is_clubbed_visit) {
            billDiscountLinesHtml += `<div class="bk-bill-row"><span>Tests Subtotal</span><strong>₹${Number(bk.subtotal || 0).toLocaleString("en-IN")}</strong></div>`;
        }
        if (bk.collection_charge > 0) {
            billDiscountLinesHtml += `<div class="bk-bill-row"><span>Home Collection Charge</span><strong>+₹${Number(bk.collection_charge).toLocaleString("en-IN")}</strong></div>`;
        } else if (bk.is_clubbed_visit) {
            billDiscountLinesHtml += `<div class="bk-bill-row disc"><span>Home Collection (Clubbed)</span><strong>FREE</strong></div>`;
        }
        if (bk.wallet_used > 0) {
            billDiscountLinesHtml += `<div class="bk-bill-row disc"><span><i class="fas fa-wallet"></i> Wallet Discount</span><strong>-₹${Number(bk.wallet_used).toLocaleString("en-IN")}</strong></div>`;
        }
        if (bk.referral_discount > 0) {
            billDiscountLinesHtml += `<div class="bk-bill-row purple"><span><i class="fas fa-gift"></i> Referral Discount${bk.referral_code ? " (" + escapeHtml(bk.referral_code) + ")" : ""}</span><strong>-₹${Number(bk.referral_discount).toLocaleString("en-IN")}</strong></div>`;
        } else if (bk.referral_code) {
            billDiscountLinesHtml += `<div class="bk-bill-row purple"><span><i class="fas fa-gift"></i> Referral Code Applied</span><strong>${escapeHtml(bk.referral_code)}</strong></div>`;
        }
        if (bk.promo_discount > 0) {
            billDiscountLinesHtml += `<div class="bk-bill-row purple"><span><i class="fas fa-tag"></i> Promo Discount${bk.promo_code ? " (" + escapeHtml(bk.promo_code) + ")" : ""}</span><strong>-₹${Number(bk.promo_discount).toLocaleString("en-IN")}</strong></div>`;
        }

        let rescheduleBtnHtml = "";
        if (!isComplete && !safeStatus.includes("cancel") && !safeStatus.includes("sample") && bk.booking_source !== "camp") {
            const rCheck = canRescheduleBooking(bk);
            if (rCheck.allowed) {
                rescheduleBtnHtml = `
                    <button type="button" class="btn-reschedule-slot" onclick="openRescheduleModal('${safeOrderIdEsc}')">
                        <i class="far fa-clock"></i> Reschedule Date &amp; Time (Up to 30m Before)
                    </button>`;
            } else if (rCheck.lockedBy30Min) {
                rescheduleBtnHtml = `
                    <div class="bk-resched-locked">
                        <i class="fas fa-lock"></i> Time change closed (less than 30 mins before collection). Call 89501 12467 for assistance.
                    </div>`;
            }
        }

        let manageBookingHtml = "";
        if (!isComplete && !safeStatus.includes("cancel") && !safeStatus.includes("sample") && !bk.m5Lock) {
            const cancelBlocked = isV8m8CancelBlocked(bk);
            const waCancelText = encodeURIComponent(`Hello Bhavya Diagnostics, I need help with cancellation/refund for Order #${bk.order_id}.`);
            const cancelInnerHtml = cancelBlocked
                ? `<div class="bk-cancel-blocked" style="margin-top:${rescheduleBtnHtml ? "10px" : "0"};">
                        <div class="bk-cb-title"><i class="fas fa-shield-alt"></i> Direct Cancel Closed (Paid / Under Review)</div>
                        <div>Bookings with online or verified payments cannot be cancelled directly. Please contact our centre for cancellation or refund support:</div>
                        <div class="bk-cb-actions">
                            <a href="tel:8950112467" class="bk-cb-call"><i class="fas fa-phone-alt"></i> Call 89501 12467</a>
                            <a href="https://wa.me/918950112467?text=${waCancelText}" target="_blank" rel="noopener noreferrer" class="bk-cb-wa"><i class="fab fa-whatsapp"></i> WhatsApp Support</a>
                        </div>
                   </div>`
                : `<div style="${rescheduleBtnHtml ? "margin-top:10px; padding-top:10px; border-top:1px dashed #e2e8f0;" : ""}">
                        <button type="button" class="bk-cancel-btn" onclick="openCancelModal('${safeOrderIdEsc}')">
                            <i class="fas fa-ban"></i> Cancel Booking
                        </button>
                   </div>`;
            manageBookingHtml = `
                <details class="bk-manage-details">
                    <summary>
                        <span><i class="fas fa-sliders-h"></i> Manage Booking (Reschedule / Cancel)</span>
                        <span class="bk-caret">▼</span>
                    </summary>
                    <div class="bk-manage-body">
                        ${rescheduleBtnHtml}
                        ${cancelInnerHtml}
                    </div>
                </details>`;
        }

        let rateBtnHtml = "";
        if (isComplete) {
            rateBtnHtml = (bk.rating && bk.rating !== "")
                ? `<button disabled class="bk-rate-done"><i class="fas fa-check-circle"></i> Feedback Submitted (${escapeHtml(bk.rating)}★)</button>`
                : `<button type="button" class="bk-rate-btn" onclick="openFeedbackModal('${safeOrderIdEsc}')"><i class="fas fa-star"></i> Rate Lab Experience</button>`;
        }

        const onlinePdfArr = parseReportUrls(bk.report_pdf);
        const handReportsArr = parseReportUrls(bk.hand_reports);
        let reportSectionHtml = "";

        if ((isComplete || onlinePdfArr.length > 0) && (onlinePdfArr.length > 0 || handReportsArr.length > 0)) {
            reportSectionHtml = `<div class="bk-report-box"><div class="bk-report-head"><i class="fas fa-check-circle"></i> Report Ready</div>`;
            onlinePdfArr.forEach((url, i) => {
                reportSectionHtml += `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="bk-report-dl"><i class="fas fa-download"></i> Download Report ${onlinePdfArr.length > 1 ? i + 1 : "PDF"}</a>`;
            });
            if (handReportsArr.length > 0) {
                reportSectionHtml += `<div class="bk-hand-title">Collect Physically (In-Hand):</div><ul class="bk-hand-list">${handReportsArr.map(s => `<li>${escapeHtml(s)}</li>`).join("")}</ul>`;
            }
            reportSectionHtml += buildHardCopyStatusOrBtnHtml(bk) + buildRetestStatusOrBtnHtml(bk) + `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed #cbd5e1;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11.5px;"><a href="https://g.page/r/CVJ-y9iylxpfEBM/review" target="_blank" rel="noopener noreferrer" style="color:#0759b8;font-weight:800;text-decoration:none;display:inline-flex;align-items:center;gap:5px;"><i class="fab fa-google" style="color:#ea4335;"></i> Share Feedback on Google</a><a href="tel:8950112467" style="color:#475569;font-weight:700;text-decoration:none;">Help: 89501 12467</a></div></div>`;
        }

        const cardDomKey = sanitizeOrderDomKey(bk.order_id);
        const cardPdfs = parseReportUrls(bk.report_pdf);
        const labBadgesHtml = buildDashLabBadgesHtml(bk.lab_id, false);
        const shortTestsTxt = bhvDashShortTestsLine(items);
        const payUp = String(payStatus || "DUE").toUpperCase();
        const payCls = payUp.startsWith("PAID") ? "paid" : (payUp === "REVIEW" ? "rev" : "due");
        const payLbl = payUp.startsWith("PAID") ? "PAID" : (payUp === "REVIEW" ? "REVIEW" : "DUE");
        const m5Html = m5Panel(bk);
        const trackHtml = buildBkMiniProgressHtml(statusKey, cardPdfs.length > 0);
        const quickPdfHtml = cardPdfs.length > 0
            ? `<a href="${escapeHtml(cardPdfs[0])}" target="_blank" rel="noopener noreferrer" class="bk-pro-qbtn pdf" onclick="event.stopPropagation()"><i class="fas fa-file-pdf"></i> Report PDF</a>`
            : "";

        cardsHtml += `
        <article id="bkCard_${cardDomKey}" data-order-id="${safeOrderIdEsc}" class="bk-card bk-pro-card bk-status-${statusKey}">
            <div class="bk-pro-top" onclick="toggleProBookingCard('${cardDomKey}')" style="cursor:pointer;">
                <div class="bk-pro-h1">
                    <div class="bk-pro-id-col">
                        <div class="bk-pro-order notranslate">#${safeOrderIdEsc} ${sourceTagHtml}</div>
                        <div class="bk-pro-lab-row">${labBadgesHtml}</div>
                    </div>
                    <div class="bk-pro-st-col">
                        <div class="bk-pro-st-row">
                            <span class="status-badge ${badgeClass}">${statusText}</span>
                            ${(["confirmed", "sample", "completed"].includes(statusKey) && !payUp.startsWith("PAID") && Number(bk.final_payable || 0) > 0 && (bk.m5Eligible || bk.m5Lock)) ? `<button type="button" class="pd-tr-paynow-btn" onclick="event.stopPropagation(); focusOrderPayBox('${safeOrderIdEsc}')"><i class="fas fa-bolt"></i> Pay Now</button>` : ""}
                        </div>
                        <span class="bk-pro-date">${escapeHtml(bk.date || "")}</span>
                    </div>
                </div>

                ${trackHtml}

                <div class="bk-pro-tests-bar">
                    <span class="bk-pro-tests-txt"><i class="fas fa-vials" style="color:var(--primary); margin-right:5px;"></i>${escapeHtml(shortTestsTxt)}</span>
                    <span class="bk-pro-tests-cnt">${items.length} ${items.length === 1 ? "Test" : "Tests"}</span>
                </div>

                <div class="bk-pro-meta-row">
                    <span><i class="fas fa-user" style="color:#64748b;"></i> ${escapeHtml(bk.patient_name || "Patient")} &bull; ${escapeHtml(modeDisplay)}</span>
                    <span><i class="far fa-clock" style="color:#0759b8;"></i> ${escapeHtml(formatCleanCollectionSlot(bk))}</span>
                </div>
            </div>

            <div class="bk-pro-foot">
                <div class="bk-pro-amt-box">
                    <span class="bk-pro-amt">₹${Number(bk.final_payable || 0).toLocaleString("en-IN")}</span>
                    <span class="bk-pro-pay ${payCls}">${payLbl}</span>
                </div>
                <div class="bk-pro-quick-btns">
                    ${quickPdfHtml}
                    <button type="button" class="bk-pro-qbtn det" id="bkDetBtn_${cardDomKey}" onclick="toggleProBookingCard('${cardDomKey}')">
                        <span>Details</span> <i class="fas fa-chevron-down"></i>
                    </button>
                </div>
            </div>

            ${m5Html ? `<div class="bk-pro-m5-outer">${m5Html}</div>` : ""}

            <div class="bk-pro-details">
                ${clubbedBadge}${cancelReasonNote}${revertedNote}

                <div class="bk-section">
                    <div class="bk-section-label"><i class="fas fa-vials"></i> Booked Tests &amp; Packages (${items.length})</div>
                    ${testsListHtml}
                </div>

                <div class="bk-section">
                    <div class="bk-section-label"><i class="fas fa-user-clock"></i> Patient &amp; Collection Details</div>
                    <div class="bk-info-grid">
                        <div class="bk-info-cell">
                            <span class="bk-cell-label">Patient</span>
                            <span class="bk-cell-value">${escapeHtml(patientDisplay)}</span>
                        </div>
                        <div class="bk-info-cell">
                            <span class="bk-cell-label">Collection Mode</span>
                            <span class="bk-cell-value">${escapeHtml(modeDisplay)}</span>
                        </div>
                        <div class="bk-info-cell">
                            <span class="bk-cell-label">Scheduled Slot</span>
                            <span class="bk-cell-value">${escapeHtml(formatCleanCollectionSlot(bk))}</span>
                        </div>
                        ${vipEcgCell}
                        ${collectorCell}
                        <div class="bk-info-cell full">
                            <span class="bk-cell-label">Address</span>
                            <span class="bk-cell-value">${escapeHtml(bk.address || "Centre Visit")}</span>
                        </div>
                    </div>
                </div>

                <div class="bk-bill-box">
                    <div class="bk-section-label" style="margin-bottom:6px;"><i class="fas fa-receipt"></i> Billing &amp; Payment Summary</div>
                    ${billDiscountLinesHtml}
                    <div class="bk-bill-total ${billDiscountLinesHtml ? "with-divider" : ""}">
                        <span>Total Bill</span>
                        <span>₹${Number(bk.final_payable || 0).toLocaleString("en-IN")}</span>
                    </div>
                    ${v8mBalance(payStatus, bk.final_payable, bk.m5Lock)}
                    ${m5Html ? `<div class="bk-pro-m5-inner">${m5Html}</div>` : ""}
                </div>

                <div class="bk-actions-area">
                    ${utilityRowHtml}${manageBookingHtml}${reportSectionHtml}${rateBtnHtml}
                </div>
            </div>
        </article>`;
    });
    container.innerHTML = cardsHtml;
}

// =======================================================
// 12. PRINTABLE DIAGNOSTIC BILL / RECEIPT (WITH WALLET & REFERRAL DISCOUNTS)
// =======================================================
function openBillPreview(orderId) {
    const bk = globalBookingsData.find(b => normalizeOrderId(b.order_id) === normalizeOrderId(orderId));
    if (!bk) {
        showToast("Booking details not found.", "error");
        return;
    }

    const payStatus = bk.billLabel;
    const payColor = payStatus.startsWith("PAID") ? "#059669" : "#dc2626";
    const ageLabel = bk.patient_age_display || (bk.patient_age ? `${bk.patient_age} Yrs` : "");
    const ageGenderTxt = (bk.selected_members && bk.selected_members.length > 1)
        ? `${bk.selected_members.length} Family Members`
        : ([ageLabel, bk.patient_gender || ""].filter(Boolean).join(" / ") || "N/A");
    const modeTxt = bk.booking_source === "camp"
        ? `Health Camp${bk.camp_area ? " (" + bk.camp_area + ")" : ""}`
        : (bk.fulfillment.includes("home") ? "Home Sample Collection" : "Centre Visit");

    const items = Array.isArray(bk.cart_items) ? bk.cart_items : [];
    const rowsHtml = items.map((item, idx) => {
        const name = (typeof item === "object" && item !== null) ? (item.service_name || item.test_name || "Diagnostic Test") : String(item);
        const qty = Number(item.qty || 1);
        const unitPrice = Number(item.price || 0);
        const lineTotal = unitPrice * qty;
        const labLabel = item.selected_lab_name || bk.lab_id || "Bhavya Diagnostics";
        return `
            <tr>
                <td style="padding:8px 6px; border-bottom:1px solid #e2e8f0; text-align:center;">${idx + 1}</td>
                <td style="padding:8px 6px; border-bottom:1px solid #e2e8f0;">
                    <strong>${escapeHtml(name)}</strong>
                    <div style="font-size:10.5px; color:#64748b;">Lab: ${escapeHtml(labLabel)}</div>
                </td>
                <td style="padding:8px 6px; border-bottom:1px solid #e2e8f0; text-align:center;">${qty}</td>
                <td style="padding:8px 6px; border-bottom:1px solid #e2e8f0; text-align:right; font-weight:700;">₹${lineTotal}</td>
            </tr>`;
    }).join("");

    const totalExtraDiscounts = bk.wallet_used + bk.referral_discount + bk.promo_discount;

    const billHtml = `
        <div class="receipt-sheet" style="font-family:'Inter',Arial,sans-serif; color:#0f172a;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; border-bottom:2px solid #0056b3; padding-bottom:12px; margin-bottom:12px;">
                <div style="display:flex; align-items:center; gap:10px;">
                    <img src="../image/logo.jpeg" alt="Bhavya Diagnostics" style="width:46px; height:46px; border-radius:8px; object-fit:contain; border:1px solid #cbd5e1;">
                    <div>
                        <div style="font-size:17px; font-weight:900; color:#0056b3; line-height:1.15;">BHAVYA DIAGNOSTICS</div>
                        <div style="font-size:10.5px; color:#475569; margin-top:2px;">Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh (HR) – 124507</div>
                        <div style="font-size:10.5px; color:#0f172a; font-weight:700;">Helpline: +91 89501 12467 &bull; bhavyadiagnostics.com</div>
                    </div>
                </div>
                <div style="text-align:right;">
                    <div style="font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase;">Receipt</div>
                    <div style="font-size:13.5px; font-weight:900; color:#0f172a;">#${escapeHtml(bk.order_id)}</div>
                    <span style="display:inline-block; margin-top:4px; padding:2px 8px; border-radius:6px; font-size:10px; font-weight:800; color:#fff; background:${payColor};">${payStatus}</span>
                </div>
            </div>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:9px; padding:10px 12px; font-size:11.5px; line-height:1.55; margin-bottom:12px;">
                <div>
                    <div><strong>Patient(s):</strong> ${escapeHtml(bk.patient_name)}</div>
                    <div><strong>Details:</strong> ${escapeHtml(ageGenderTxt)}</div>
                    <div><strong>Mobile:</strong> ${escapeHtml(bk.mobile || "N/A")}</div>
                    <div><strong>Address:</strong> ${escapeHtml(bk.address)}</div>
                </div>
                <div>
                    <div><strong>Booking Date:</strong> ${escapeHtml(bk.date)}</div>
                    <div><strong>Appointment:</strong> ${escapeHtml(formatCleanCollectionSlot(bk))}</div>
                    <div><strong>Service Mode:</strong> ${escapeHtml(modeTxt)}</div>
                    <div><strong>Rate Plan:</strong> ${escapeHtml(bk.pricing_tier)}</div>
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
                ${bk.total_mrp > bk.subtotal ? `<div style="display:flex; justify-content:space-between; color:#64748b;"><span>Total MRP:</span><span><del>₹${bk.total_mrp}</del></span></div>` : ""}
                <div style="display:flex; justify-content:space-between;"><span>Package / Test Subtotal:</span><strong>₹${bk.subtotal}</strong></div>
                <div style="display:flex; justify-content:space-between;"><span>Collection Charge:</span><strong>${bk.collection_charge > 0 ? "₹" + bk.collection_charge : (bk.is_clubbed_visit ? "FREE (Clubbed Visit)" : "FREE")}</strong></div>
                ${bk.vip_discount > 0 ? `<div style="display:flex; justify-content:space-between; color:#b45309;"><span>VIP Member Savings (Included in Rates):</span><strong>₹${bk.vip_discount} Saved</strong></div>` : ""}
                ${bk.wallet_used > 0 ? `<div style="display:flex; justify-content:space-between; color:#059669; font-weight:700;"><span>Wallet Balance Discount:</span><strong>-₹${bk.wallet_used}</strong></div>` : ""}
                ${bk.referral_discount > 0 ? `<div style="display:flex; justify-content:space-between; color:#6d28d9; font-weight:700;"><span>Referral Code Discount${bk.referral_code ? " (" + escapeHtml(bk.referral_code) + ")" : ""}:</span><strong>-₹${bk.referral_discount}</strong></div>` : (bk.referral_code ? `<div style="display:flex; justify-content:space-between; color:#6d28d9; font-weight:700;"><span>Referral Code Applied:</span><strong>${escapeHtml(bk.referral_code)}</strong></div>` : "")}
                ${bk.promo_discount > 0 ? `<div style="display:flex; justify-content:space-between; color:#059669; font-weight:700;"><span>Promo Code Discount${bk.promo_code ? " (" + escapeHtml(bk.promo_code) + ")" : ""}:</span><strong>-₹${bk.promo_discount}</strong></div>` : ""}
                ${totalExtraDiscounts > 0 ? `<div style="display:flex; justify-content:space-between; color:#059669; font-weight:800; background:#ecfdf5; padding:4px 8px; border-radius:6px; margin:4px 0;"><span>Total Extra Discounts Applied:</span><span>-₹${totalExtraDiscounts}</span></div>` : ""}
                <div style="display:flex; justify-content:space-between; font-size:15px; font-weight:900; color:#0056b3; border-top:1px solid #cbd5e1; margin-top:6px; padding-top:8px;">
                    <span>Total bill</span>
                    <span>₹${bk.final_payable}</span>
                </div>
                ${v8mBalance(payStatus, bk.final_payable, bk.m5Lock)}
                ${m5Reference(bk)}
            </div>

            <div style="margin-top:14px; padding-top:10px; border-top:1px solid #e2e8f0; font-size:10px; color:#64748b; text-align:center; line-height:1.5;">
                This is a computer-generated diagnostic bill &amp; receipt from Bhavya Diagnostics, Bahadurgarh.<br>
                Reports are strictly for clinical correlation by a qualified physician. Thank you for trusting Bhavya Diagnostics!
            </div>
        </div>`;

    currentPrintableBillHtml = billHtml;
    currentPrintableOrderId = bk.order_id;
    document.getElementById("billPreviewBody").innerHTML = billHtml;
    document.getElementById("billPreviewModal").style.display = "block";
}

function printCurrentBill() {
    if (!currentPrintableBillHtml) return;
    const win = window.open("", "_blank", "width=820,height=900");
    if (!win) {
        showToast("Please allow popups in your browser to print or save PDF.", "error");
        return;
    }
    const absoluteLogo = new URL("../image/logo.jpeg", window.location.href).href;
    const printableHtml = currentPrintableBillHtml.replace(/src="\.\.\/image\/logo\.jpeg"/g, `src="${absoluteLogo}"`);

    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Bhavya Diagnostics Receipt #${escapeHtml(currentPrintableOrderId)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    body { margin: 0; padding: 24px; background: #ffffff; font-family: 'Inter', Arial, sans-serif; }
    .receipt-sheet { max-width: 720px; margin: 0 auto; border: 1.5px solid #cbd5e1; border-radius: 12px; padding: 22px; }
    @media print {
      body { padding: 0; }
      .receipt-sheet { border: none; padding: 8px; }
    }
  </style>
</head>
<body>
  ${printableHtml}
  <script>
    window.onload = function() { setTimeout(function(){ window.print(); }, 300); };
  <\/script>
</body>
</html>`);
    win.document.close();
}

// =======================================================
// 13. 1-CLICK "BOOK AGAIN" (QTY LOCKED TO 1)
// =======================================================
function bookAgainOrder(orderId) {
    const bk = globalBookingsData.find(b => normalizeOrderId(b.order_id) === normalizeOrderId(orderId));
    if (!bk || !Array.isArray(bk.cart_items)) {
        showToast("No repeatable tests found in this booking.", "error");
        return;
    }

    const isVip = isDashVipDiscountEligible();
    let newCart = [];

    bk.cart_items.forEach(item => {
        const sid = String(item.service_id || "").trim();
        if (!sid || isVipFreeServiceId(sid) || sid.toUpperCase().startsWith("SURP-")) return;

        const liveSvc = dashAllServices.find(s => String(s.service_id) === sid);
        const unitBasic = liveSvc ? dashFormatPrice(liveSvc.basic_price || liveSvc.service_price) : Number(item.basic_price || item.price || 0);
        const unitVip = liveSvc ? dashFormatPrice(liveSvc.vip_price || unitBasic) : Number(item.vip_price || unitBasic);
        const unitMrp = liveSvc ? dashFormatPrice(liveSvc.service_price) : Number(item.mrp_price || unitBasic);
        const appliedPrice = isVip ? unitVip : unitBasic;

        newCart.push({
            service_id: sid,
            service_name: liveSvc ? dashFormatText(liveSvc.service_name) : (item.service_name || "Test"),
            price: appliedPrice,
            mrp_price: unitMrp,
            basic_price: unitBasic,
            vip_price: unitVip,
            qty: 1,
            service_type: liveSvc ? liveSvc.service_type : (item.service_type || "pathology"),
            labs: liveSvc ? (liveSvc.labs || "") : (item.labs || ""),
            lab_cost: liveSvc ? (Number(liveSvc.lab_cost) || 0) : (Number(item.lab_cost) || 0)
        });
    });

    if (newCart.length === 0) {
        showToast("No repeatable tests found in this booking.", "info");
        return;
    }

    localStorage.setItem("bhavyaCart", JSON.stringify(newCart));
    if (currentAuthUser && currentAuthUser.uid) {
        localStorage.setItem("bhavya_cart_owner_uid", currentAuthUser.uid);
    }
    updateGlobalCartBadge();
    showToast(`${newCart.length} test(s) loaded into your cart!`, "success");
    window.location.href = "../booking/booking.html?view=cart";
}


// === BHAVYA SAME-SAMPLE RE-CHECK RULES ENGINE (MAX 2 TESTS | <500 DIRECT | 500-1500 RX | >1500 BLOCKED) ===
const BHV_RETEST_MAX_TESTS = 2;
const BHV_RETEST_RX_MIN_TOTAL = 500;
const BHV_RETEST_MAX_TOTAL = 1500;
const BHV_RETEST_WINDOW_HOURS = 48;

function bhvClassifyRetestTest(name, sheetCategoryOverride) {
    const ov = String(sheetCategoryOverride || "").trim().toLowerCase();
    if (ov === "excluded" || ov === "non_storable" || ov === "fluctuating" || ov === "b" || ov === "c") {
        return {
            code: "excluded",
            eligible: false,
            label: "Not Eligible • Rapidly fluctuating / Sample stability limit",
            shortReason: "Rapidly fluctuating / Sample stability limit",
            css: "cat-excluded",
            icon: "fa-ban"
        };
    }
    if (ov === "stable" || ov === "a") {
        return {
            code: "stable",
            eligible: true,
            label: "Eligible • Same Sample (48h)",
            shortReason: "",
            css: "cat-stable",
            icon: "fa-vial"
        };
    }

    const txt = String(name || "").toLowerCase();

    // 1. Non-storable / body fluids / consumed / non-pathology
    const nonStorableRe = /\b(urine|urinalysis|stool|semen|sputum|pus|swab|fluid|microscopy|culture|sensitivity|biopsy|histopath|histopathology|cytology|fnac|allergy|genetic|karyotyp|ecg|pft|bca|body\s*composition|x-?ray|ultrasound|usg|bt\b|ct\b|bleeding\s*time|clotting\s*time)\b/i;
    if (nonStorableRe.test(txt)) {
        return {
            code: "non_storable",
            eligible: false,
            label: "Not Eligible • Non-storable / Consumed sample",
            shortReason: "Sample degrades rapidly or is consumed in testing",
            css: "cat-nonstorable",
            icon: "fa-ban"
        };
    }

    // 2. Rapidly fluctuating blood sugar, haematology cells, electrolytes, coagulation, diurnal hormones, acute/cardiac markers
    const rapidRe = /\b(fbs|ppbs|rbs|ogtt|blood\s*sugar|fasting\s*sugar|post\s*prandial|random\s*sugar|glucose|cbc|complete\s*blood|haemogram|hemogram|platelet|platelets|plt|esr|reticulocyte|peripheral\s*smear|wbc|tlc|dlc|rbc|hemoglobin|haemoglobin|\bhb\b|pcv|mcv|mch|mchc|rdw|mpv|aec|neutrophil|lymphocyte|eosinophil|monocyte|basophil|electrolyte|electrolytes|sodium|potassium|chloride|ionized\s*calcium|abg|pt\s*\/?\s*inr|\binr\b|prothrombin|aptt|d-?dimer|cortisol|insulin|acth|prolactin|dengue|ns1|malaria|typhoid|widal|rapid\s*antigen|troponin|ketone)\b/i;
    if (rapidRe.test(txt) && !/\bhba1c\b/i.test(txt)) {
        return {
            code: "fluctuating",
            eligible: false,
            label: "Not Eligible • Rapidly fluctuating / Sample stability limit",
            shortReason: "Result changes rapidly or sample unstable for 48h re-run",
            css: "cat-fluctuating",
            icon: "fa-wave-square"
        };
    }

    return {
        code: "stable",
        eligible: true,
        label: "Eligible • Same Sample (48h)",
        shortReason: "",
        css: "cat-stable",
        icon: "fa-vial"
    };
}

function bhvParseRetestSubTestNames(raw) {
    if (!raw) return [];
    let s = Array.isArray(raw) ? raw.join("\n") : String(raw);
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
    let lines = s.split(/\r?\n|\s*\|\s*/).map(cleanLead).filter(Boolean);
    if (lines.length === 1 && /[,;]/.test(lines[0])) {
        lines = lines[0].split(/\s*[,;]\s*/).map(cleanLead).filter(Boolean);
    }
    return [...new Set(lines)];
}

function bhvLookupRetestSinglePrice(paramName, catalog, fallbackPrice) {
    const fb = Math.max(100, Math.round(Number(fallbackPrice || 200) || 200));
    if (!paramName || !Array.isArray(catalog) || catalog.length === 0) return fb;
    const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    const clean = norm(paramName);
    const cleanNoParen = norm(String(paramName).replace(/\([^)]*\)/g, " "));
    if (!clean) return fb;

    const singles = catalog.filter(s => {
        if (!s || !s.service_name) return false;
        const t = String(s.service_type || "").toLowerCase();
        const sid = String(s.service_id || "").toUpperCase();
        return t !== "package" && t !== "profile" && t !== "discount_profile" && !sid.startsWith("HP") && !sid.startsWith("VIP-FREE-");
    });

    let match = singles.find(s => norm(s.service_name) === clean || (cleanNoParen && norm(s.service_name) === cleanNoParen));
    if (!match) {
        match = singles.find(s => {
            const sn = norm(s.service_name);
            const snNoP = norm(String(s.service_name).replace(/\([^)]*\)/g, " "));
            const sec = norm(s.second_name);
            return (sn && (sn === clean || (clean.length >= 4 && sn.includes(clean)) || (snNoP.length >= 4 && clean.includes(snNoP)))) ||
                   (sec && clean.length >= 3 && (sec === clean || sec.includes(clean)));
        });
    }
    if (match) {
        const p = Math.round(Number(match.basic_price || match.service_price || 0) || 0);
        if (p > 0) return p;
    }
    return fb;
}

function bhvEvaluateRetestSelection(selectedArr) {
    const list = Array.isArray(selectedArr) ? selectedArr : [];
    let totalValue = 0;
    let hasExcluded = false;
    let hasOverCapSingle = false;
    list.forEach(p => {
        const pr = Math.max(0, Math.round(Number(p.estimatedPrice || 0) || 0));
        totalValue += pr;
        if (pr > BHV_RETEST_MAX_TOTAL) hasOverCapSingle = true;
        if (!p.category || !p.category.eligible) hasExcluded = true;
    });
    const overMaxCount = list.length > BHV_RETEST_MAX_TESTS;
    const overMaxTotal = totalValue > BHV_RETEST_MAX_TOTAL || hasOverCapSingle;
    const isRxMandatory = !overMaxTotal && totalValue >= BHV_RETEST_RX_MIN_TOTAL;
    const isDirectEligible = list.length > 0 && !overMaxCount && !overMaxTotal && !hasExcluded && totalValue < BHV_RETEST_RX_MIN_TOTAL;
    return {
        selected: list,
        count: list.length,
        totalValue,
        hasExcluded,
        overMaxCount,
        overMaxTotal,
        isRxMandatory,
        isDirectEligible,
        canSubmit: list.length > 0 && !overMaxCount && !overMaxTotal && !hasExcluded
    };
}

function bhvParseRetestSlotMs(bk) {
    if (!bk) return 0;
    let dStr = String(bk.collection_date || "").trim();
    let tStr = String(bk.collection_time || "").trim();
    if ((!dStr || !tStr) && bk.slot) {
        const dm = String(bk.slot).match(/(\d{4}-\d{2}-\d{2})/);
        const tm = String(bk.slot).match(/(\d{1,2}:\d{2}\s*(?:AM|PM))/i);
        if (!dStr && dm) dStr = dm[1];
        if (!tStr && tm) tStr = tm[1];
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) return 0;
    const [yyyy, mm, dd] = dStr.split("-").map(Number);
    let hrs = 9, mins = 0;
    const tm = tStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (tm) {
        hrs = parseInt(tm[1], 10);
        mins = parseInt(tm[2], 10);
        const ap = tm[3].toUpperCase();
        if (ap === "PM" && hrs < 12) hrs += 12;
        if (ap === "AM" && hrs === 12) hrs = 0;
    }
    const dt = new Date(yyyy, mm - 1, dd, hrs, mins, 0, 0);
    return isNaN(dt.getTime()) ? 0 : dt.getTime();
}

function bhvGetRetestSampleBaseMs(bk, tsFn) {
    if (!bk) return 0;
    const toMs = typeof tsFn === "function" ? tsFn : (v) => {
        if (!v) return 0;
        if (typeof v === "number") return v;
        if (typeof v.toMillis === "function") return v.toMillis();
        if (v.seconds) return v.seconds * 1000;
        const t = new Date(v).getTime();
        return isNaN(t) ? 0 : t;
    };
    const scMs = Number(bk.sample_collected_at_ms || 0) || toMs(bk.sample_collected_at);
    if (scMs > 0) return scMs;
    const slotMs = bhvParseRetestSlotMs(bk);
    if (slotMs > 0) return slotMs;
    return Number(bk.completed_at_ms || 0) || toMs(bk.completed_at || bk.created_at || bk.date);
}

let rtDashGroups = [];
let rtDashSelectedMap = new Map();
let rtDashActiveBooking = null;

async function ensureDashCatalogForRetest() {
    if (typeof dashAllServices !== "undefined" && Array.isArray(dashAllServices) && dashAllServices.length > 0) {
        return dashAllServices;
    }
    try {
        const cached = JSON.parse(localStorage.getItem("bhavya_services_cache") || "null");
        if (Array.isArray(cached) && cached.length > 0) {
            if (typeof dashAllServices !== "undefined") dashAllServices = cached;
            return cached;
        }
    } catch (e) {}
    const url = "https://script.google.com/macros/s/AKfycbwIxSjlD6oVAGi4InT6Lb8RPg6NWrl7vpptoYrEG5HKPzPaadUp_0pVnN_1OZfJ7X_r/exec";
    if (url) {
        try {
            const res = await fetch(url, {
                method: "POST",
                body: JSON.stringify({ action: "getBookingData", user_id: localStorage.getItem("bhavya_user_id") || "" })
            });
            const json = await res.json();
            if (json && json.status === "success" && json.data && Array.isArray(json.data.services)) {
                if (typeof dashAllServices !== "undefined") dashAllServices = json.data.services;
                try { localStorage.setItem("bhavya_services_cache", JSON.stringify(json.data.services)); } catch (e) {}
                return json.data.services;
            }
        } catch (e) {}
    }
    return [];
}

function buildDashRetestGroups(bk, catalog) {
    const groups = [];
    const items = Array.isArray(bk && bk.cart_items) ? bk.cart_items : [];
    const cat = Array.isArray(catalog) ? catalog : [];

    items.forEach((item, idx) => {
        const obj = (typeof item === "object" && item !== null) ? item : { service_name: String(item || "") };
        const sid = String(obj.service_id || "").trim();
        const itemName = String(obj.service_name || obj.test_name || `Test ${idx + 1}`).trim();
        const itemPrice = Math.round(Number(obj.basic_price || obj.price || obj.mrp_price || 0) || 0);
        const itemType = String(obj.service_type || "").toLowerCase();

        const liveSvc = cat.find(s =>
            (sid && String(s.service_id || "").toUpperCase() === sid.toUpperCase()) ||
            (String(s.service_name || "").trim().toLowerCase() === itemName.toLowerCase())
        );
        const rawSub = (liveSvc && (liveSvc.included_tests || liveSvc.test_list || liveSvc.parameters || liveSvc.description)) || obj.description || "";
        const extracted = bhvParseRetestSubTestNames(rawSub);
        const isPkg = itemType === "package" || itemType === "profile" || itemType === "discount_profile" ||
            sid.toUpperCase().startsWith("HP") || sid.toUpperCase() === "VIP-FREE-001" || extracted.length > 1;

        const gKey = `dgrp_${idx}`;
        if (isPkg && extracted.length > 1) {
            const perFb = Math.min(450, Math.max(150, Math.round((itemPrice || 900) / Math.max(3, Math.min(extracted.length, 8)))));
            const params = extracted.map((pName, pIdx) => {
                const estPrice = bhvLookupRetestSinglePrice(pName, cat, perFb);
                const catInfo = bhvClassifyRetestTest(pName, "");
                return {
                    uid: `${gKey}_p_${pIdx}`,
                    groupKey: gKey,
                    isFromPackage: true,
                    packageName: itemName,
                    name: pName,
                    estimatedPrice: estPrice,
                    overPriceCap: estPrice > BHV_RETEST_MAX_TOTAL,
                    category: catInfo
                };
            });
            groups.push({ groupKey: gKey, title: itemName, isPackage: true, basePrice: itemPrice, params });
        } else {
            const estPrice = itemPrice > 0 ? itemPrice : bhvLookupRetestSinglePrice(itemName, cat, 250);
            const sheetCat = (liveSvc && liveSvc.retest_category) || "";
            const catInfo = bhvClassifyRetestTest(itemName, sheetCat);
            groups.push({
                groupKey: gKey,
                title: itemName,
                isPackage: false,
                basePrice: estPrice,
                params: [{
                    uid: `${gKey}_s`,
                    groupKey: gKey,
                    isFromPackage: false,
                    packageName: "",
                    name: itemName,
                    estimatedPrice: estPrice,
                    overPriceCap: estPrice > BHV_RETEST_MAX_TOTAL,
                    category: catInfo
                }]
            });
        }
    });
    return groups;
}

function renderDashRetestPicker() {
    const box = document.getElementById("rtBookingTestsContainer");
    if (!box) return;
    if (!rtDashGroups.length) {
        box.innerHTML = `<div style="padding:12px; background:#fef2f2; color:#991b1b; border-radius:9px; font-size:12px; font-weight:700;">No test items found in this booking.</div>`;
        updateDashRetestRuleUI();
        return;
    }

    const evalRes = bhvEvaluateRetestSelection(Array.from(rtDashSelectedMap.values()));
    const atMaxCount = evalRes.count >= BHV_RETEST_MAX_TESTS;

    box.innerHTML = rtDashGroups.map(grp => {
        const rowsHtml = grp.params.map(p => {
            const isSel = rtDashSelectedMap.has(p.uid);
            const notElig = !p.category.eligible;
            const tooExp = p.overPriceCap;
            const wouldExceedTotal = !isSel && (evalRes.totalValue + p.estimatedPrice > BHV_RETEST_MAX_TOTAL);
            const isDisabled = !isSel && (notElig || tooExp || atMaxCount || wouldExceedTotal);

            let statusTag = `<span class="rt-tag elig"><i class="fas fa-check"></i> Eligible</span>`;
            if (notElig) {
                statusTag = `<span class="rt-tag ${p.category.code === "fluctuating" ? "fluc" : "excl"}"><i class="fas fa-ban"></i> ${escapeHtml(p.category.shortReason || "Not eligible")}</span>`;
            } else if (tooExp) {
                statusTag = `<span class="rt-tag excl"><i class="fas fa-ban"></i> Above ₹${BHV_RETEST_MAX_TOTAL} — Not eligible</span>`;
            } else if (wouldExceedTotal) {
                statusTag = `<span class="rt-tag excl">Exceeds ₹${BHV_RETEST_MAX_TOTAL} limit</span>`;
            }

            return `<label class="rt-item-row ${isSel ? "selected" : ""} ${isDisabled ? "disabled" : ""}">
                <input type="checkbox" ${isSel ? "checked" : ""} ${isDisabled ? "disabled" : ""} onchange="toggleDashRetestItem('${escapeHtml(p.uid)}')">
                <div style="flex:1; min-width:0;">
                    <div class="rt-item-name">${escapeHtml(p.name)}</div>
                    <div class="rt-item-meta">
                        <span class="rt-tag price">₹${p.estimatedPrice.toLocaleString("en-IN")}</span>
                        ${statusTag}
                    </div>
                </div>
            </label>`;
        }).join("");

        return `<div class="rt-grp-box">
            <div class="rt-grp-title">
                <span><i class="fas ${grp.isPackage ? "fa-box-open" : "fa-flask"}" style="color:var(--primary);"></i> ${escapeHtml(grp.title)}</span>
                <span style="font-size:10.5px; color:#64748b;">${grp.isPackage ? `${grp.params.length} tests inside` : "Individual Test"}</span>
            </div>
            ${rowsHtml}
        </div>`;
    }).join("");

    updateDashRetestRuleUI();
}

window.toggleDashRetestItem = function (uid) {
    if (rtDashSelectedMap.has(uid)) {
        rtDashSelectedMap.delete(uid);
        renderDashRetestPicker();
        return;
    }
    let found = null;
    for (const grp of rtDashGroups) {
        const hit = grp.params.find(p => p.uid === uid);
        if (hit) { found = hit; break; }
    }
    if (!found) return;
    if (!found.category.eligible) {
        showToast("This test cannot be re-run due to rapid biological fluctuation / sample stability limits.", "error");
        renderDashRetestPicker();
        return;
    }
    if (found.overPriceCap) {
        showToast(`Tests above ₹${BHV_RETEST_MAX_TOTAL} are not eligible for re-run.`, "error");
        renderDashRetestPicker();
        return;
    }
    if (rtDashSelectedMap.size >= BHV_RETEST_MAX_TESTS) {
        showToast(`You can select a maximum of ${BHV_RETEST_MAX_TESTS} tests per booking.`, "error");
        renderDashRetestPicker();
        return;
    }
    const cur = bhvEvaluateRetestSelection(Array.from(rtDashSelectedMap.values()));
    if (cur.totalValue + found.estimatedPrice > BHV_RETEST_MAX_TOTAL) {
        showToast(`Combined total cannot exceed ₹${BHV_RETEST_MAX_TOTAL}. Current: ₹${cur.totalValue} + ₹${found.estimatedPrice}.`, "error");
        renderDashRetestPicker();
        return;
    }
    rtDashSelectedMap.set(uid, found);
    renderDashRetestPicker();
};

function updateDashRetestRuleUI() {
    const evalRes = bhvEvaluateRetestSelection(Array.from(rtDashSelectedMap.values()));
    const cntEl = document.getElementById("rtSelCountBadge");
    const totEl = document.getElementById("rtSelTotalBadge");
    const rxWrap = document.getElementById("rtRxSectionWrap");
    const rxLbl = document.getElementById("rtRxLabel");
    const rxBadge = document.getElementById("rtRxBadge");
    const rxHint = document.getElementById("rtRxHint");

    if (cntEl) cntEl.innerText = `Selected: ${evalRes.count} / ${BHV_RETEST_MAX_TESTS}`;
    if (totEl) {
        totEl.innerText = `Total: ₹${evalRes.totalValue.toLocaleString("en-IN")}`;
        totEl.className = "rt-pill " + (evalRes.overMaxTotal ? "bad" : (evalRes.isRxMandatory ? "rx" : "ok"));
    }
    if (rxWrap && rxLbl && rxBadge && rxHint) {
        if (evalRes.isRxMandatory) {
            rxWrap.style.background = "#fef2f2";
            rxWrap.style.borderColor = "#fca5a5";
            rxLbl.innerHTML = `Upload Doctor's Prescription <span style="color:var(--danger);">*</span>`;
            rxBadge.className = "rt-pill bad";
            rxBadge.innerText = "MANDATORY (₹500–₹1,500)";
            rxHint.innerText = `Selected total is ₹${evalRes.totalValue.toLocaleString("en-IN")}. Uploading a doctor's written prescription is mandatory for ₹500–₹1,500 re-checks.`;
        } else {
            rxWrap.style.background = "#f0fdf4";
            rxWrap.style.borderColor = "#86efac";
            rxLbl.innerText = "Doctor's Prescription (Optional for < ₹500)";
            rxBadge.className = "rt-pill ok";
            rxBadge.innerText = "Direct Request";
            rxHint.innerText = "Below ₹500: direct same-sample re-check request allowed without prescription (subject to Quality Team approval).";
        }
    }
}

async function openRetestModal(orderId) {
    const normId = normalizeOrderId(orderId);
    if (retestByOrderMap.has(normId)) {
        showToast("Re-check request already submitted for this order.", "info");
        return;
    }
    const bk = globalBookingsData.find(b => normalizeOrderId(b.order_id) === normId);
    if (!bk) {
        showToast("Booking details not found.", "error");
        return;
    }
    const baseMs = bhvGetRetestSampleBaseMs(bk, getTimestampMillis);
    const hrsPassed = baseMs > 0 ? ((Date.now() - baseMs) / 3600000) : 0;
    if (baseMs > 0 && hrsPassed > BHV_RETEST_WINDOW_HOURS) {
        showToast("48-hour same-sample re-check window from sample collection has expired.", "error");
        return;
    }

    rtDashActiveBooking = bk;
    rtDashSelectedMap = new Map();
    rtDashGroups = [];

    document.getElementById("rtOrderIdHidden").value = normId;
    document.getElementById("rtOrderIdTxt").innerText = "#" + normId;
    const selEl = document.getElementById("rtReasonSelect");
    if (selEl) selEl.value = "";
    const reasonEl = document.getElementById("rtReasonInput");
    if (reasonEl) reasonEl.value = "";
    const rxEl = document.getElementById("rtDoctorRxFile");
    if (rxEl) rxEl.value = "";
    const cbEl = document.getElementById("rtPolicyConsent");
    if (cbEl) cbEl.checked = false;

    const hrsLeft = baseMs > 0 ? Math.max(1, Math.floor(BHV_RETEST_WINDOW_HOURS - hrsPassed)) : 48;
    const winBadge = document.getElementById("rtWindowHoursBadge");
    if (winBadge) winBadge.innerText = `${hrsLeft}h left (Same Sample)`;

    const box = document.getElementById("rtBookingTestsContainer");
    if (box) box.innerHTML = `<div style="padding:14px; text-align:center; font-size:12px; color:#475569;"><i class="fas fa-spinner fa-spin"></i> Loading booking tests &amp; rates...</div>`;
    document.getElementById("retestModal").style.display = "block";

    const catalog = await ensureDashCatalogForRetest();
    rtDashGroups = buildDashRetestGroups(bk, catalog);
    renderDashRetestPicker();
}


function compressRxImageToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (ev) => {
            const img = new Image();
            img.src = ev.target.result;
            img.onload = () => {
                const canvas = document.createElement("canvas");
                const maxW = 800;
                const scale = img.width > maxW ? (maxW / img.width) : 1;
                canvas.width = img.width * scale;
                canvas.height = img.height * scale;
                canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL("image/jpeg", 0.72));
            };
            img.onerror = reject;
        };
        reader.onerror = reject;
    });
}

async function submitRetestRequest() {
    const orderId = normalizeOrderId(document.getElementById("rtOrderIdHidden").value);
    const reasonCat = String(document.getElementById("rtReasonSelect")?.value || "").trim();
    const reasonNote = String(document.getElementById("rtReasonInput")?.value || "").trim();
    const rxFileInput = document.getElementById("rtDoctorRxFile");
    const consentCb = document.getElementById("rtPolicyConsent");
    const btn = document.getElementById("btnSubmitRetest");

    if (retestByOrderMap.has(orderId)) {
        showToast("You have already submitted a re-check request for this order.", "error");
        document.getElementById("retestModal").style.display = "none";
        return;
    }

    const bk = rtDashActiveBooking || globalBookingsData.find(b => normalizeOrderId(b.order_id) === orderId);
    if (!bk) return showToast("Booking details not found.", "error");

    const baseMs = bhvGetRetestSampleBaseMs(bk, getTimestampMillis);
    if (baseMs > 0 && ((Date.now() - baseMs) / 3600000) > BHV_RETEST_WINDOW_HOURS) {
        return showToast("48-hour same-sample re-check window from sample collection has expired.", "error");
    }

    const evalRes = bhvEvaluateRetestSelection(Array.from(rtDashSelectedMap.values()));
    if (evalRes.count === 0) {
        return showToast("Please select at least 1 eligible test from your booking.", "error");
    }
    if (evalRes.overMaxCount) {
        return showToast(`Maximum ${BHV_RETEST_MAX_TESTS} tests can be selected per booking.`, "error");
    }
    if (evalRes.hasExcluded) {
        return showToast("Rapidly fluctuating / non-storable tests cannot be selected for re-run.", "error");
    }
    if (evalRes.overMaxTotal) {
        return showToast(`Combined selected test total cannot exceed ₹${BHV_RETEST_MAX_TOTAL}.`, "error");
    }

    const hasRxFile = !!(rxFileInput && rxFileInput.files && rxFileInput.files.length > 0);
    if (evalRes.isRxMandatory && !hasRxFile) {
        return showToast("Selected test total is ₹500–₹1,500. Uploading a doctor's prescription is mandatory.", "error");
    }

    if (!reasonCat) {
        return showToast("Please select a reason for re-check.", "error");
    }
    if (reasonCat === "Other" && !reasonNote) {
        return showToast("Please explain your reason in the details box.", "error");
    }
    if (consentCb && !consentCb.checked) {
        return showToast("Please accept the 48-hour same-sample re-check policy checkbox.", "error");
    }
    if (!db || !currentAuthUser) return;

    const fullReason = reasonNote ? `${reasonCat} — ${reasonNote}` : reasonCat;
    const cleanParams = evalRes.selected.map(p => ({
        name: p.name,
        package_name: p.packageName || "",
        is_from_package: !!p.isFromPackage,
        estimated_price: Number(p.estimatedPrice || 0),
        category: p.category.code,
        category_label: p.category.label
    }));
    const testNameSummary = cleanParams.map(p => p.name).join(", ");

    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting...';
    btn.disabled = true;

    try {
        let doctorRxUrl = "";
        let doctorRxBase64 = "";

        if (hasRxFile) {
            const file = rxFileInput.files[0];
            if (!storage && typeof firebase.storage === "function") storage = firebase.storage();
            if (storage) {
                try {
                    const safeName = `retest_rx_${orderId}_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
                    const snap = await storage.ref().child(`prescriptions/${safeName}`).put(file);
                    doctorRxUrl = await snap.ref.getDownloadURL();
                } catch (stErr) {
                    console.warn("Storage upload fallback:", stErr);
                }
            }
            if (!doctorRxUrl) {
                if (file.type && file.type.startsWith("image/")) {
                    doctorRxBase64 = await compressRxImageToBase64(file);
                } else if (evalRes.isRxMandatory) {
                    throw new Error("Could not upload PDF. Please upload a clear photo of the doctor's prescription.");
                }
            }
        }

        const pName = (currentPatientDoc && (currentPatientDoc.name || currentPatientDoc.patient_name)) || bk.patient_name || "Patient";
        const pMobile = (currentPatientDoc && (currentPatientDoc.mobile || currentPatientDoc.mobile_number)) || currentAuthUser.phoneNumber || "";
        const pEmail = (currentPatientDoc && currentPatientDoc.email) || bk.email || "";

        const newReqPayload = {
            order_id: orderId,
            uid: currentAuthUser.uid,
            user_id: (currentPatientDoc && currentPatientDoc.user_id) || currentAuthUser.uid,
            patient_name: pName,
            mobile: pMobile,
            email: pEmail,
            test_name: testNameSummary,
            selected_parameters: cleanParams,
            selected_total_value: evalRes.totalValue,
            rx_mandatory_applied: evalRes.isRxMandatory,
            same_sample_only: true,
            super_admin_approval_required: true,
            reason_category: reasonCat,
            reason: fullReason,
            doctor_rx_url: doctorRxUrl,
            doctor_rx_base64: doctorRxBase64,
            policy_accepted: true,
            status: "Pending",
            admin_remarks: "",
            retest_report_url: "",
            created_at: firebase.firestore.FieldValue.serverTimestamp()
        };

        await db.collection("retest_requests").doc(orderId).set(newReqPayload);

        retestByOrderMap.set(orderId, { docId: orderId, ...newReqPayload, ts: Date.now() });
        renderBookingCards(globalBookingsData);
        renderFilteredReports(globalCompletedReports);

        await sendAutoEmail({
            type: "report",
            to: ["contact@bhavyadiagnostics.com", "report@bhavyadiagnostics.com"],
            subject: `🛡️ Same-Sample Re-check Request (Super Admin Review): #${orderId} - ${pName}`,
            html: `<div style="font-family:Arial,sans-serif;padding:16px;border:1px solid #e2e8f0;border-radius:10px;">
                    <h3 style="color:#0056b3;margin-top:0;">Same-Sample Re-check Request (Super Admin Approval Required)</h3>
                    <ul>
                      <li><b>Order ID:</b> #${escapeHtml(orderId)}</li>
                      <li><b>Patient:</b> ${escapeHtml(pName)} (${escapeHtml(pMobile)})</li>
                      <li><b>Selected Tests (${cleanParams.length}/2):</b> ${escapeHtml(testNameSummary)}</li>
                      <li><b>Combined Value:</b> ₹${evalRes.totalValue} (${evalRes.isRxMandatory ? "₹500–₹1,500 Rx Mandatory" : "Direct Request < ₹500"})</li>
                      <li><b>Reason:</b> ${escapeHtml(fullReason)}</li>
                      ${doctorRxUrl ? `<li><b>Doctor Rx:</b> <a href="${escapeHtml(doctorRxUrl)}">View Prescription</a></li>` : (doctorRxBase64 ? "<li><b>Doctor Rx:</b> Attached in Admin Panel</li>" : "<li><b>Doctor Rx:</b> Not required (&lt; ₹500)</li>")}
                    </ul>
                   </div>`
        });

        if (pEmail && pEmail.includes("@")) {
            await sendAutoEmail({
                type: "report",
                to: pEmail,
                subject: `Same-Sample Re-check Request Received (#${orderId}) - Bhavya Diagnostics`,
                html: `<p>Dear <b>${escapeHtml(pName)}</b>,</p>
                       <p>We have received your Same-Sample Re-check Request for <b>${escapeHtml(testNameSummary)}</b> (Order #${escapeHtml(orderId)}). Status is currently <b>Under Quality Team Review</b>.</p>
                       <p>Once approved by our Quality Team, the re-run will be performed on your preserved sample (within 48 hours of collection) and updated on your Patient Dashboard.</p>
                       <p style="font-size:12px;color:#64748b;">Bhavya Diagnostics Bahadurgarh • Helpline: 89501 12467</p>`
            });
        }

        document.getElementById("retestModal").style.display = "none";
        showToast("Re-check request submitted! Currently under Quality Team review.", "success");
    } catch (e) {
        showToast("Submission failed: " + e.message, "error");
    } finally {
        btn.innerHTML = '<i class="fas fa-sync-alt"></i> Submit Re-check Request';
        btn.disabled = false;
    }
}

function openCancelModal(orderId) {
    const bk = globalBookingsData.find(b => normalizeOrderId(b.order_id) === normalizeOrderId(orderId));
    if (bk && isV8m8CancelBlocked(bk)) {
        showToast("Paid or under-review bookings cannot be cancelled directly. Please contact 89501 12467.", "error");
        return;
    }
    document.getElementById("cancelOrderIdHidden").value = orderId;
    document.getElementById("cancelReasonInput").value = "";
    document.getElementById("cancel-order-modal").style.display = "block";
}

async function submitCancelOrder() {
    const orderId = document.getElementById("cancelOrderIdHidden").value;
    const reason = document.getElementById("cancelReasonInput").value.trim();
    const btn = document.getElementById("btnConfirmCancel");

    if (!reason) { showToast("Please enter a reason for cancellation.", "error"); return; }
    if (!db || !currentAuthUser) return;

    btn.innerText = "Processing...";
    btn.disabled = true;

    try {
        const orderRef = db.collection("bookings").doc(orderId);
        const orderSnap = await orderRef.get();
        if (!orderSnap.exists) throw new Error("Order not found.");

        const oData = orderSnap.data();
        const st = String(oData.status || "").toLowerCase();
        if (st.includes("complete")) throw new Error("Completed orders cannot be cancelled.");
        if (st.includes("cancel")) throw new Error("Order is already cancelled.");
        if (isV8m8CancelBlocked(oData)) throw new Error("Paid or payment-locked bookings cannot be cancelled directly. Please call 89501 12467 for cancellation/refund.");

        await orderRef.update({
            status: "Cancelled",
            cancel_reason: reason,
            cancelled_by: "patient",
            cancelled_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        const patientRef = db.collection("patients").doc(currentAuthUser.uid);
        const pSnap = await patientRef.get();
        if (pSnap.exists) {
            const pData = pSnap.data();
            const updates = {};

            let serverRefundedAmt = 0;
            if (Number(oData.wallet_used ?? oData.wallet_discount ?? 0) > 0 && !oData.wallet_refunded) {
                try {
                    const rfRes = await bhavyaCallWalletOps({ action: "refund_booking", orderId: orderId });
                    serverRefundedAmt = Number(rfRes.refunded || 0);
                } catch (rfErr) {
                    console.warn("Patient cancel refund warning:", rfErr.message);
                }
            }

            const items = Array.isArray(oData.cart_items) ? oData.cart_items : [];
            const hasVipFree = items.some(it => /^VIP-FREE-00[12]$/i.test(String(it?.service_id || "").trim()));
            if (hasVipFree) {
                try {
                    await bhavyaCallWalletOps({ action: "sync_vip_booking_quota", orderId: orderId, mode: "restore" });
                } catch (vqErr) {
                    console.warn("VIP quota restore warning:", vqErr.message);
                }
            }
        }

        await sendAutoEmail({
            type: "booking",
            to: "booking@bhavyadiagnostics.com",
            replyTo: "booking@bhavyadiagnostics.com",
            subject: `Booking Cancelled: #${orderId} - ${oData.patient_name || "Patient"}`,
            html: `<p>Booking <b>#${escapeHtml(orderId)}</b> (${escapeHtml(oData.patient_name || "")}) cancelled by patient.</p><p><b>Reason:</b> ${escapeHtml(reason)}</p>`
        });

        showToast(Number(oData.wallet_used ?? oData.wallet_discount ?? 0) > 0 ? "Order cancelled & wallet refund processed." : "Order cancelled.", "success");
        document.getElementById("cancel-order-modal").style.display = "none";
    } catch (e) {
        showToast("Error: " + e.message, "error");
    } finally {
        btn.innerText = "Confirm Cancellation";
        btn.disabled = false;
    }
}

let selectedReportMemberFilter = "ALL";

function getReportMemberKey(bk) {
    return String(bk?.patient_name || bk?.member_name || "Self").trim().replace(/\s+/g, " ");
}

function renderReportMemberFilterChips() {
    const bar = document.getElementById("reportMemberChipsBar");
    if (!bar) return;
    const reportsWithFiles = globalCompletedReports.filter(bk =>
        parseReportUrls(bk.report_pdf).length > 0 || parseReportUrls(bk.hand_reports).length > 0
    );
    const counts = new Map();
    reportsWithFiles.forEach(bk => {
        const key = getReportMemberKey(bk);
        const norm = key.toLowerCase();
        if (!counts.has(norm)) counts.set(norm, { label: key, count: 0 });
        counts.get(norm).count++;
    });

    if (counts.size === 0) {
        selectedReportMemberFilter = "ALL";
        bar.style.display = "none";
        bar.innerHTML = "";
        return;
    }

    if (selectedReportMemberFilter !== "ALL" && !counts.has(selectedReportMemberFilter)) {
        selectedReportMemberFilter = "ALL";
    }

    let html = `<span class="report-member-label"><i class="fas fa-users"></i> Member:</span>`;
    html += `<button type="button" class="report-member-chip ${selectedReportMemberFilter === "ALL" ? "active" : ""}" onclick="selectReportMemberFilter('ALL')">All Members (${reportsWithFiles.length})</button>`;
    Array.from(counts.entries()).forEach(([norm, info]) => {
        const safeNorm = escapeHtml(norm).replace(/'/g, "\\'");
        html += `<button type="button" class="report-member-chip ${selectedReportMemberFilter === norm ? "active" : ""}" onclick="selectReportMemberFilter('${safeNorm}')">${escapeHtml(info.label)} (${info.count})</button>`;
    });
    bar.innerHTML = html;
    bar.style.display = "flex";
}

function selectReportMemberFilter(memberNorm) {
    selectedReportMemberFilter = memberNorm || "ALL";
    renderReportMemberFilterChips();
    filterPatientReports();
}

function clearReportFilters() {
    const tEl = document.getElementById("searchReportText");
    const dEl = document.getElementById("searchReportDate");
    if (tEl) tEl.value = "";
    if (dEl) dEl.value = "";
    selectedReportMemberFilter = "ALL";
    renderReportMemberFilterChips();
    renderFilteredReports(globalCompletedReports);
}

function filterPatientReports() {
    const searchText = (document.getElementById("searchReportText")?.value || "").toLowerCase().trim();
    const searchDate = document.getElementById("searchReportDate")?.value || "";
    const filtered = globalCompletedReports.filter(bk => {
        let matchMember = true;
        if (selectedReportMemberFilter !== "ALL") {
            matchMember = getReportMemberKey(bk).toLowerCase() === selectedReportMemberFilter;
        }
        let matchText = true;
        if (searchText !== "") {
            const testNames = (bk.cart_items || []).map(i => typeof i === "object" ? (i.service_name || i.test_name || "") : String(i)).join(" ").toLowerCase();
            const memberName = getReportMemberKey(bk).toLowerCase();
            matchText = (bk.lab_id || "").toLowerCase().includes(searchText) || testNames.includes(searchText) || (bk.order_id || "").toLowerCase().includes(searchText) || memberName.includes(searchText);
        }
        let matchDate = true;
        if (searchDate !== "") {
            const [y, m, d] = searchDate.split("-");
            matchDate = (bk.date || "").includes(`${d}-${m}-${y}`) || (bk.collection_date || "").includes(searchDate);
        }
        return matchMember && matchText && matchDate;
    });
    renderFilteredReports(filtered);
}

function renderFilteredReports(bookings) {
    const reportsTab = document.getElementById("reportsTabContainer");
    if (!reportsTab) return;
    let reportsHtml = "";
    let hasReports = false;

    bookings.forEach(bk => {
        let onlinePdfArr = parseReportUrls(bk.report_pdf);
        let handReportsArr = parseReportUrls(bk.hand_reports);

        if (onlinePdfArr.length > 0 || handReportsArr.length > 0) {
            hasReports = true;
            const ageLbl = bk.patient_age_display || (bk.patient_age ? bk.patient_age + " Yrs" : "");
            const ageGenderStr = (ageLbl || bk.patient_gender)
                ? ` (${[ageLbl, bk.patient_gender].filter(Boolean).join(" / ")})`
                : "";
            let linksHtml = "";
            onlinePdfArr.forEach((url, i) => {
                linksHtml += `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:block; text-align:center; background:var(--success-light); color:#065f46; padding:11px; border-radius:10px; text-decoration:none; font-weight:800; font-size:12px; margin-top:8px; border:1px solid #a7f3d0;"><i class="fas fa-cloud-download-alt"></i> Download Original E-Report ${onlinePdfArr.length > 1 ? i + 1 : "PDF"}</a>`;
            });
            if (handReportsArr.length > 0) {
                linksHtml += `<div style="font-size:11px; color:#b45309; margin-top:10px; font-weight:700; text-transform:uppercase;">Collect Physically (In-Hand):</div><ul style="margin:4px 0; padding-left:20px; font-size:12px; color:#b45309; font-weight:600;">${handReportsArr.map(s => `<li>${escapeHtml(s)}</li>`).join("")}</ul>`;
            }
            linksHtml += `<button type="button" class="btn-bill-print" style="width:100%; margin-top:8px;" onclick="openBillPreview('${escapeHtml(bk.order_id)}')"><i class="fas fa-file-invoice"></i> View / Print Bill Receipt</button>`;
            linksHtml += buildHardCopyStatusOrBtnHtml(bk) + buildRetestStatusOrBtnHtml(bk) + `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed #cbd5e1;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11.5px;"><a href="https://g.page/r/CVJ-y9iylxpfEBM/review" target="_blank" rel="noopener noreferrer" style="color:#0759b8;font-weight:800;text-decoration:none;display:inline-flex;align-items:center;gap:5px;"><i class="fab fa-google" style="color:#ea4335;"></i> Share Feedback on Google</a><a href="tel:8950112467" style="color:#475569;font-weight:700;text-decoration:none;">Help: 89501 12467</a></div>`;

            reportsHtml += `
            <div style="background:#fff; border:1px solid var(--border); border-left: 4px solid var(--success); border-radius:12px; padding:16px; margin-bottom:14px;">
                <div style="display:flex; justify-content:space-between; margin-bottom:8px;">
                    <h5 class="notranslate" style="margin:0; font-size:14px; color:var(--text-main); font-weight:800;"><i class="fas fa-file-medical" style="color:var(--success); margin-right:5px;"></i> Order #${escapeHtml(bk.order_id)}</h5>
                    <span style="font-size:11px; color:var(--text-light); font-weight:700;">${escapeHtml(bk.date.split(" ")[0])}</span>
                </div>
                <div style="font-size:12px; color:var(--text-light); line-height:1.55; font-weight:500;">
                    <strong>Patient(s):</strong> ${escapeHtml(bk.patient_name)}${escapeHtml(ageGenderStr)} <br>
                    <strong>Lab:</strong> ${escapeHtml(bk.lab_id)}
                </div>
                ${linksHtml}
            </div>`;
        }
    });

    if (!hasReports) {
        reportsHtml = `<div style="text-align: center; padding: 36px; color: #94a3b8; font-weight:600; background:white; border-radius:15px; border:1px solid #e2e8f0;"><i class="fas fa-folder-open" style="font-size: 28px; margin-bottom: 10px;"></i><p>No medical reports uploaded yet.</p><p style="font-size:11.5px; color:#64748b;">Digital reports remain available for 1 year. Save a copy once ready.</p></div>`;
    }
    reportsTab.innerHTML = reportsHtml;
}

function formatCleanCollectionSlot(bk) {
    const rawSlot = String(bk.slot || "").trim();
    if (!rawSlot || rawSlot === "As Scheduled") {
        return bk.date || "As Scheduled";
    }
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const parts = rawSlot
        .split("|")
        .map(s => s.trim())
        .filter(Boolean)
        .map(entry => entry.replace(/(\d{4})-(\d{2})-(\d{2})/, (_, yyyy, mm, dd) => {
            const mName = months[parseInt(mm, 10) - 1] || mm;
            return `${dd} ${mName} ${yyyy}`;
        }));

    const uniqueSlots = [...new Set(parts)];
    return uniqueSlots.length > 0 ? uniqueSlots.join(" • ") : rawSlot;
}

function updateRecentActivity() {
    let combined = [];

    globalBookingsData.forEach(bk => {
        let safeStatus = String(bk.status || "pending").toLowerCase();
        let badgeClass = "status-warning";
        let statusText = "Pending";
        let accentColor = "#f59e0b";

        if (safeStatus.includes("sample")) {
            badgeClass = "status-info";
            statusText = "Sample Collected";
            accentColor = "#0284c7";
        } else if (safeStatus.includes("confirm")) {
            badgeClass = "status-primary";
            statusText = "Confirmed";
            accentColor = "#0056b3";
        } else if (safeStatus.includes("complete")) {
            badgeClass = "status-success";
            statusText = "Completed";
            accentColor = "#10b981";
        } else if (safeStatus.includes("cancel")) {
            badgeClass = "status-danger";
            statusText = "Cancelled";
            accentColor = "#ef4444";
        }

        const items = Array.isArray(bk.cart_items) ? bk.cart_items : [];
        const fullTestNames = items.map(i => i.service_name || i.test_name || "Lab Test").join(", ") || "Diagnostic Booking";
        const chars = Array.from(fullTestNames);
        const testSummary = chars.length > 52 ? chars.slice(0, 52).join("") + "..." : fullTestNames;

        const itemLabs = [...new Set(items.map(i => i.selected_lab_name || i.lab_name).filter(Boolean))];
        const labNameDisplay = itemLabs.length > 0 ? itemLabs.join(", ") : (bk.lab_id || "Bhavya Diagnostics");

        const collectionSlot = formatCleanCollectionSlot(bk);
        const modeLabel = bk.booking_source === "camp"
            ? `Health Camp${bk.camp_area ? " (" + bk.camp_area + ")" : ""}`
            : (String(bk.fulfillment || "").includes("home") ? "Home Collection" : "Centre Visit");

        const hasReport = parseReportUrls(bk.report_pdf).length > 0;
        const targetTab = hasReport ? "reports" : "bookings";

        combined.push({
            ts: bk.timestamp,
            html: `
            <div onclick="switchTab('${targetTab}')" style="background:#f8fafc; border:1px solid #e2e8f0; border-left:4px solid ${accentColor}; border-radius:14px; padding:13px; margin-bottom:11px; cursor:pointer; transition:0.2s;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:7px;">
                    <div style="display:flex; gap:10px; align-items:flex-start; min-width:0; flex:1;">
                        <div style="background:var(--primary-light); color:var(--primary); width:36px; height:36px; border-radius:10px; display:flex; align-items:center; justify-content:center; flex-shrink:0; margin-top:1px;">
                            <i class="fas fa-microscope" style="font-size:15px;"></i>
                        </div>
                        <div style="min-width:0; flex:1;">
                            <div style="font-size:13.5px; font-weight:800; color:var(--text-main); line-height:1.35; word-break:break-word;">${escapeHtml(testSummary)}</div>
                            <div class="notranslate" style="font-size:11px; color:var(--text-light); font-weight:700; margin-top:2px;">Order #${escapeHtml(bk.order_id)}</div>
                        </div>
                    </div>
                    <div style="text-align:right; flex-shrink:0;">
                        <span class="status-badge ${badgeClass}" style="font-size:9.5px; margin:0;">${statusText}</span>
                        ${hasReport ? `<div style="font-size:10px; font-weight:800; color:#059669; margin-top:3px;"><i class="fas fa-file-pdf"></i> Report Ready</div>` : ""}
                    </div>
                </div>

                <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:10px; padding:8px 10px; font-size:11.5px; color:#334155; line-height:1.65; display:flex; flex-direction:column; gap:2px;">
                    <div><i class="fas fa-flask" style="color:var(--primary); width:15px;"></i> <strong>Lab:</strong> ${escapeHtml(labNameDisplay)}</div>
                    <div><i class="far fa-calendar-check" style="color:#059669; width:15px;"></i> <strong>Collection:</strong> ${escapeHtml(collectionSlot)} <span style="background:#eff6ff; color:var(--primary); padding:1px 6px; border-radius:5px; font-size:10px; font-weight:800; margin-left:4px;">${escapeHtml(modeLabel)}</span></div>
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                        <span><i class="fas fa-user" style="color:#64748b; width:15px;"></i> <strong>Patient(s):</strong> ${escapeHtml(bk.patient_name)}</span>
                        <span style="font-weight:800;">Total Bill: ₹${bk.final_payable}</span>
                    </div>
                    ${v8mBalance(bk.billLabel, bk.final_payable, bk.m5Lock)}
                    ${m5Panel(bk)}
                </div>
            </div>`
        });
    });

    globalSupportTickets.forEach(t => {
        const isRes = String(t.status || "").toLowerCase() === "resolved";
        combined.push({
            ts: t.ts,
            html: `
            <div onclick="switchTab('tickets')" style="background:#f8fafc; border:1px solid #e2e8f0; border-left:4px solid ${isRes ? "#10b981" : "#e11d48"}; border-radius:14px; padding:13px; margin-bottom:11px; cursor:pointer;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    <div style="display:flex; gap:10px; align-items:center; min-width:0;">
                        <div style="background:#ffe4e6; color:#e11d48; width:36px; height:36px; border-radius:10px; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                            <i class="fas fa-headset" style="font-size:15px;"></i>
                        </div>
                        <div style="min-width:0;">
                            <div style="font-size:13px; font-weight:800; color:var(--text-main);">Help Ticket: ${escapeHtml(t.issue_type)}</div>
                            <div style="font-size:11px; color:var(--text-light); font-weight:600; margin-top:2px;"><i class="far fa-clock"></i> ${escapeHtml(t.date)} • #${escapeHtml(t.ticket_id)}</div>
                        </div>
                    </div>
                    <span class="status-badge ${isRes ? "status-success" : "status-warning"}" style="font-size:9.5px; flex-shrink:0;">${escapeHtml(t.status)}</span>
                </div>
            </div>`
        });
    });

    combined.sort((a, b) => b.ts - a.ts);

    const rcContainer = document.getElementById("recentActivityContainer");
    if (rcContainer) {
        rcContainer.innerHTML = combined.length > 0
            ? combined.slice(0, 5).map(x => x.html).join("")
            : `<div style="text-align: center; padding: 28px; color: #94a3b8; font-weight:600;"><i class="fas fa-history" style="font-size:26px; margin-bottom:8px;"></i><br>No recent activity yet.</div>`;
    }
}

// =======================================================
// 14. RATING & FEEDBACK + GOOGLE MAPS REVIEW PROMPT
// =======================================================
let currentFeedbackOrderId = null;

document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".star").forEach(star => {
        star.addEventListener("click", function () {
            let rating = this.getAttribute("data-val");
            document.getElementById("fbRatingValue").value = rating;
            document.querySelectorAll(".star").forEach(s => {
                s.style.color = (s.getAttribute("data-val") <= rating) ? "var(--warning)" : "#e2e8f0";
            });
        });
    });
});

function openFeedbackModal(orderId) {
    currentFeedbackOrderId = orderId;
    document.getElementById("fbOrderIdTxt").innerText = "#" + orderId;
    document.getElementById("fbRatingValue").value = 0;
    document.getElementById("fbReviewText").value = "";
    document.querySelectorAll(".star").forEach(s => s.style.color = "#e2e8f0");
    document.getElementById("feedbackModal").style.display = "block";
}

async function submitFeedback() {
    let rating = Number(document.getElementById("fbRatingValue").value || 0);
    let review = document.getElementById("fbReviewText").value.trim();

    if (rating === 0) { showToast("Please select a star rating first!", "error"); return; }
    if (!db || !currentAuthUser) return;

    const btn = document.getElementById("submitFeedbackBtn");
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Submitting...`;
    btn.disabled = true;

    try {
        await db.collection("bookings").doc(currentFeedbackOrderId).update({
            rating: rating,
            feedback: review,
            feedback_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        await sendAutoEmail({
            type: "contact",
            to: "contact@bhavyadiagnostics.com",
            subject: `New Patient Feedback (${rating}★) - Order #${currentFeedbackOrderId}`,
            html: `<p><b>Order ID:</b> #${escapeHtml(currentFeedbackOrderId)}<br><b>Rating:</b> ${escapeHtml(rating)} / 5<br><b>Review:</b> ${escapeHtml(review || "No text review")}</p>`
        });

        document.getElementById("feedbackModal").style.display = "none";
        showToast("Thank you! Your feedback is saved.", "success");

        const gModal = document.getElementById("googleReviewModal");
        const gLink = document.getElementById("googleReviewLinkBtn");
        const gHelp = document.getElementById("googleReviewHelpNote");
        if (gLink) gLink.href = GOOGLE_REVIEW_URL;
        if (gHelp) {
            if (rating <= 3) {
                gHelp.style.cssText = "margin-top:10px;padding:8px 10px;border-radius:9px;background:#fffbeb;border:1px solid #fde68a;font-size:12px;color:#92400e;font-weight:700;";
                gHelp.innerHTML = 'Need quick assistance? Call our helpline: <a href="tel:8950112467" style="color:#0759b8;text-decoration:none;font-weight:800;">89501 12467</a>';
            } else {
                gHelp.style.cssText = "margin-top:10px;font-size:11.5px;color:#64748b;font-weight:600;";
                gHelp.innerHTML = 'Need help? Helpline: <a href="tel:8950112467" style="color:#0759b8;text-decoration:none;font-weight:700;">89501 12467</a>';
            }
        }
        if (gModal) gModal.style.display = "block";
    } catch (e) {
        showToast("Error submitting feedback: " + e.message, "error");
    } finally {
        btn.innerHTML = `<i class="fas fa-paper-plane"></i> Submit Feedback`;
        btn.disabled = false;
    }
}

// =======================================================
// 15. VIP SPECIAL OFFERS, TRENDING PACKAGES & RICH TEST DETAILS MODAL
// =======================================================
function loadDashboardPackages() {
    try {
        let cached = localStorage.getItem("bhavya_services_cache");
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) {
                dashAllServices = parsed;
                renderVipSpecialOffers();
                renderDashboardPackages("all");
            }
        }
    } catch (e) {}

    fetch(GOOGLE_SCRIPT_URL, {
        method: "POST",
        body: JSON.stringify({ action: "getBookingData", user_id: localStorage.getItem("bhavya_user_id") || "" })
    })
        .then(res => res.json())
        .then(res => {
            if (res.status === "success") {
                dashAllServices = res.data.services || [];
                try { localStorage.setItem("bhavya_services_cache", JSON.stringify(dashAllServices)); } catch (e) {}
                renderVipSpecialOffers();
                renderDashboardPackages(dashCurrentSubCat);
            }
        })
        .catch(err => console.log("Dashboard packages error:", err));
}

function buildPackageCardHtml(pkg, isVip, isSpecialOffer = false) {
    const cleanName = dashFormatText(pkg.service_name || "Health Package");
    const cleanCat = dashFormatText(pkg.service_category || (isSpecialOffer ? "VIP Special" : "Package"));
    const cleanType = String(pkg.service_type || "profile").replace(/'/g, "\\'");
    const s_id = String(pkg.service_id).replace(/'/g, "\\'");
    const totalMrp = dashFormatPrice(pkg.service_price);
    const basicPrice = dashFormatPrice(pkg.basic_price || pkg.service_price);
    const vipPrice = dashFormatPrice(pkg.vip_price || basicPrice);
    const applicablePrice = isVip ? vipPrice : basicPrice;

    const inCart = dashPageCart.some(item => String(item.service_id) === String(pkg.service_id));
    const actionBtnHtml = inCart
        ? `<button type="button" class="btn-added-cart" onclick="updateDashCartQty('${s_id}', -1, ${applicablePrice}, '${cleanName.replace(/'/g, "\\'")}', '${cleanType}')"><i class="fas fa-check"></i> Added</button>`
        : `<button type="button" class="btn-add-cart" onclick="updateDashCartQty('${s_id}', 1, ${applicablePrice}, '${cleanName.replace(/'/g, "\\'")}', '${cleanType}')">ADD +</button>`;

    const fastingVal = String(pkg.fasting || "").trim();
    const reportVal = String(pkg.reporting_time || "").trim();
    const fastingLabel = fastingVal ? (fastingVal.toLowerCase().includes("fast") || fastingVal.toLowerCase().includes("empty") ? fastingVal : `Fasting: ${fastingVal}`) : "";
    const reportLabel = reportVal ? (reportVal.toLowerCase().includes("report") ? reportVal : `Report: ${reportVal}`) : "";

    let metaHtml = (fastingLabel || reportLabel)
        ? `<div class="pkg-meta-row">
            ${fastingLabel ? `<span class="pkg-meta-badge pkg-meta-fasting"><i class="fas fa-utensils"></i> ${escapeHtml(fastingLabel)}</span>` : ""}
            ${reportLabel ? `<span class="pkg-meta-badge pkg-meta-report"><i class="fas fa-clock"></i> ${escapeHtml(reportLabel)}</span>` : ""}
           </div>`
        : "";

    let descRaw = String(pkg.description || "");
    let descPreviewHtml = "";
    if (descRaw.trim() !== "") {
        let items = descRaw.split(/<br\s*\/?>|\n/i).filter(i => i.trim() !== "");
        if (items.length === 1 && descRaw.includes(",")) items = descRaw.split(",").filter(i => i.trim() !== "");
        if (items.length > 0) {
            let previewItems = items.length <= 4
                ? items.map(i => dashFormatText(i.trim()))
                : [...items.slice(0, 2), ...items.slice(-2)].map(i => dashFormatText(i.trim()));
            let moreText = pkg.number_of_test ? `+ ${pkg.number_of_test} Parameters` : (items.length > 4 ? "+ More Details" : "");
            descPreviewHtml = `<div class="pkg-desc"><ul>${previewItems.map(i => `<li>${escapeHtml(i)}</li>`).join("")}</ul>${moreText ? `<div class="pkg-param-pill" onclick="showDashPopup('${s_id}')">${escapeHtml(moreText)}</div>` : ""}</div>`;
        }
    }

    const savedAmt = Math.max(0, Math.round(totalMrp - applicablePrice));
    const savedPct = totalMrp > 0 ? Math.round((savedAmt / totalMrp) * 100) : 0;
    const extraVipSave = Math.max(0, Math.round(basicPrice - vipPrice));

    let pricingHtml = "";
    if (isVip) {
        const basicCompareHtml = extraVipSave > 0
            ? `<div class="pkg-vip-basic-compare"><i class="fas fa-crown" style="color:#d97706;"></i> Basic: <del>₹${basicPrice}</del> • <span>VIP Saves ₹${extraVipSave} extra</span></div>`
            : `<div class="pkg-vip-basic-compare"><i class="fas fa-tag" style="color:#059669;"></i> Basic Rate: ₹${basicPrice}</div>`;

        pricingHtml = `
            <div class="pkg-basic-price" style="color:#059669;">
                ₹${vipPrice} <i class="fas fa-crown" style="color:var(--warning); font-size:13px;"></i>
                <span style="font-size:9.5px; font-weight:800; background:#fef3c7; color:#92400e; padding:2px 6px; border-radius:5px; border:1px solid #fde68a;">VIP RATE</span>
            </div>
            ${basicCompareHtml}
            ${savedAmt > 0 ? `<span class="pkg-total-mrp">Save ₹${savedAmt} (${savedPct}% OFF) • MRP: <del>₹${totalMrp}</del></span>` : ""}`;
    } else {
        pricingHtml = `
            <div class="pkg-basic-price">₹${basicPrice} <span class="pkg-basic-badge">BASIC</span></div>
            ${savedAmt > 0 ? `<span class="pkg-total-mrp">Save ₹${savedAmt} (${savedPct}% OFF) • MRP: <del>₹${totalMrp}</del></span>` : ""}
            ${vipPrice < basicPrice ? `<div class="pkg-vip-pill" onclick="openVipPromo()"><i class="fas fa-crown" style="color:#d97706;"></i> VIP Rate: ₹${vipPrice} (Save ₹${extraVipSave} more)</div>` : ""}`;
    }

    const borderStyle = isSpecialOffer ? "border-color:#f59e0b; background:#ffffff;" : "";
    const catBadgeStyle = isSpecialOffer ? "background:#fef3c7; color:#b45309;" : "";

    return `
    <div class="pkg-card" style="${borderStyle}">
        <div class="pkg-header-row">
            <span class="pkg-cat-badge" style="${catBadgeStyle}">${escapeHtml(cleanCat)}</span>
            ${pkg.number_of_test ? `<span class="pkg-test-count"><i class="fas fa-microscope"></i> ${escapeHtml(pkg.number_of_test)} Tests</span>` : ""}
        </div>
        <h4 class="pkg-title">${escapeHtml(cleanName)} <i class="fas fa-info-circle" onclick="showDashPopup('${s_id}')" style="color:var(--primary); cursor:pointer; font-size:14px;" title="View details"></i></h4>
        ${descPreviewHtml}
        ${metaHtml}
        <div class="pkg-footer">
            <div class="pkg-price-area">${pricingHtml}</div>
            ${actionBtnHtml}
        </div>
    </div>`;
}

function renderVipSpecialOffers() {
    const section = document.getElementById("vipSpecialOffersSection");
    const slider = document.getElementById("vipSpecialOffersSlider");
    if (!section || !slider) return;

    const isVip = isDashVipDiscountEligible();
    const discountProfiles = dashAllServices.filter(s => !isVipFreeServiceId(s.service_id) && isDiscountProfileService(s));

    if (!isVip || discountProfiles.length === 0) {
        section.style.display = "none";
        return;
    }

    section.style.display = "block";
    slider.innerHTML = discountProfiles.map(pkg => buildPackageCardHtml(pkg, true, true)).join("");
}

function renderDashboardPackages(subCat = dashCurrentSubCat) {
    dashCurrentSubCat = subCat;
    const sliderContainer = document.getElementById("dashboardDiscountSlider");
    const catNav = document.getElementById("dashPackageCategories");
    if (!sliderContainer) return;

    const isVip = isDashVipDiscountEligible();

    const packages = dashAllServices.filter(s => {
        if (isVipFreeServiceId(s.service_id) || isSurpriseService(s)) return false;
        const norm = normalizeServiceType(s.service_type);
        return norm === "profile" || norm === "package" || (!isVip && isDiscountProfileService(s));
    });

    if (catNav) {
        const categories = ["all", ...new Set(packages.map(s => String(s.service_category || "Other").trim()).filter(Boolean))];
        catNav.innerHTML = categories.map(c => {
            const activeClass = c === dashCurrentSubCat ? "active" : "";
            const label = c === "all" ? "All" : dashFormatText(c);
            return `<button class="dash-cat-btn ${activeClass}" onclick="renderDashboardPackages('${c.replace(/'/g, "\\'")}')">${escapeHtml(label)}</button>`;
        }).join("");
    }

    let displayPkgs = packages;
    if (dashCurrentSubCat !== "all") {
        displayPkgs = packages.filter(s => String(s.service_category || "Other").trim() === dashCurrentSubCat);
    }

    if (displayPkgs.length === 0) {
        sliderContainer.innerHTML = `<div style="font-size:12px; color:#64748b; padding:10px;">No health packages available in this category.</div>`;
        return;
    }

    sliderContainer.innerHTML = displayPkgs.map(pkg => buildPackageCardHtml(pkg, isVip, false)).join("");
}

window.updateDashCartQty = function (id, change, price, name, type) {
    id = String(id);
    dashPageCart = JSON.parse(localStorage.getItem("bhavyaCart")) || [];
    let index = dashPageCart.findIndex(item => String(item.service_id) === id);

    if (change <= 0) {
        if (index > -1) {
            dashPageCart.splice(index, 1);
            showToast("Removed from cart.", "info");
        }
    } else {
        if (index > -1) {
            showToast("Already in Cart! Tap Cart icon to checkout.", "info");
            return;
        }
        const svcObj = dashAllServices.find(s => String(s.service_id) === id);
        dashPageCart.push({
            service_id: id,
            service_name: name,
            price: price,
            mrp_price: svcObj ? dashFormatPrice(svcObj.service_price) : price,
            basic_price: svcObj ? dashFormatPrice(svcObj.basic_price || svcObj.service_price) : price,
            vip_price: svcObj ? dashFormatPrice(svcObj.vip_price || svcObj.basic_price || price) : price,
            qty: 1,
            service_type: type,
            labs: svcObj ? (svcObj.labs || "") : "",
            lab_cost: svcObj ? (Number(svcObj.lab_cost) || 0) : 0
        });
        showToast("Added to Cart! Tap Cart icon to checkout.", "success");
    }

    localStorage.setItem("bhavyaCart", JSON.stringify(dashPageCart));
    if (currentAuthUser && currentAuthUser.uid) {
        localStorage.setItem("bhavya_cart_owner_uid", currentAuthUser.uid);
    }
    updateGlobalCartBadge();
    renderVipSpecialOffers();
    renderDashboardPackages(dashCurrentSubCat);
};

// RICH TEST & PACKAGE INFO MODAL (WORKS FOR EVERY SINGLE TEST & PACKAGE)
window.showDashPopup = function (id) {
    const cleanId = String(id || "").toUpperCase();
    const srv = dashAllServices.find(s => String(s.service_id || "").toUpperCase() === cleanId);

    if (srv) {
        document.getElementById("dashModalTitle").innerText = dashFormatText(srv.service_name);

        const badges = [];
        if (srv.service_category) {
            badges.push(`<span style="background:#eff6ff;color:#1d4ed8;padding:4px 9px;border-radius:7px;font-weight:800;font-size:11px;">${escapeHtml(dashFormatText(srv.service_category))}</span>`);
        }
        if (srv.number_of_test) {
            badges.push(`<span style="background:#fef3c7;color:#b45309;padding:4px 9px;border-radius:7px;font-weight:800;font-size:11px;"><i class="fas fa-microscope"></i> ${escapeHtml(srv.number_of_test)} Parameters</span>`);
        }
        const fastingVal = String(srv.fasting || "").trim();
        if (fastingVal) {
            const fLbl = (fastingVal.toLowerCase().includes("fast") || fastingVal.toLowerCase().includes("empty")) ? fastingVal : `Fasting: ${fastingVal}`;
            badges.push(`<span style="background:#fff7ed;color:#c2410c;padding:4px 9px;border-radius:7px;font-weight:800;font-size:11px;"><i class="fas fa-utensils"></i> ${escapeHtml(fLbl)}</span>`);
        }
        const reportVal = String(srv.reporting_time || "").trim();
        if (reportVal) {
            const rLbl = reportVal.toLowerCase().includes("report") ? reportVal : `Report: ${reportVal}`;
            badges.push(`<span style="background:#f0fdf4;color:#15803d;padding:4px 9px;border-radius:7px;font-weight:800;font-size:11px;"><i class="fas fa-clock"></i> ${escapeHtml(rLbl)}</span>`);
        }

        const headerMeta = badges.length > 0 ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:11px;">${badges.join("")}</div>` : "";

        const basicP = dashFormatPrice(srv.basic_price || srv.service_price);
        const mrpP = dashFormatPrice(srv.service_price);
        const vipP = dashFormatPrice(srv.vip_price || basicP);

        const rateStrip = !isVipFreeServiceId(srv.service_id)
            ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:9px 11px;margin-bottom:11px;font-size:12px;color:#0f172a;display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
                <span><strong>Basic Rate:</strong> ₹${basicP}</span>
                ${mrpP > basicP ? `<span style="color:#64748b;">MRP: <del>₹${mrpP}</del></span>` : ""}
                ${vipP < basicP ? `<span style="color:#b45309;font-weight:800;"><i class="fas fa-crown" style="color:#d97706;"></i> VIP: ₹${vipP}</span>` : ""}
               </div>`
            : "";

        const descRaw = String(srv.description || "").trim();
        let bodyHtml = "";
        if (descRaw !== "") {
            let items = descRaw.split(/<br\s*\/?>|\n/i).filter(i => i.trim() !== "");
            if (items.length === 1 && descRaw.includes(",")) items = descRaw.split(",").filter(i => i.trim() !== "");
            bodyHtml = "<ul style='margin:0;padding-left:18px;'>" + items.map(i => `<li style="margin-bottom:5px;border-bottom:1px dashed #eee;padding-bottom:4px;">${escapeHtml(dashFormatText(i.trim()))}</li>`).join("") + "</ul>";
        } else {
            const aka = String(srv.second_name || "").trim();
            bodyHtml = `<p style="margin:0;line-height:1.6;color:#475569;">${aka ? `<strong>Also Known As:</strong> ${escapeHtml(dashFormatText(aka))}<br>` : ""}NABL accredited partner laboratory test processed under Bhavya Diagnostics Triple Protection quality verification.</p>`;
        }

        document.getElementById("dashModalDesc").innerHTML = headerMeta + rateStrip + bodyHtml;
        document.getElementById("dashboardInfoModal").style.display = "flex";
    } else if (cleanId === "VIP-FREE-002") {
        document.getElementById("dashModalTitle").innerText = "VIP Package: ECG + PFT + 50+ Body Parameters";
        document.getElementById("dashModalDesc").innerHTML = "<ul><li>ECG (Heart Screening)</li><li>PFT (Pulmonary Function Test)</li><li>50+ Body Composition Parameters Analysis</li></ul>";
        document.getElementById("dashboardInfoModal").style.display = "flex";
    } else {
        showToast("Details loading or unavailable.", "info");
    }
};

window.openVipPromo = function () {
    try { sessionStorage.removeItem("bhavya_vip_camp_mode"); } catch (e) {}
    window.location.href = "../vip/vip_member.html";
};

window.copyDashReferralCode = function () {
    const code = document.getElementById("refCodeDisplay").innerText;
    if (code && code !== "N/A" && code !== "Loading..") {
        navigator.clipboard.writeText(code);
        showToast("Referral Code '" + code + "' Copied!", "success");
    } else {
        showToast("Referral code not available right now.", "error");
    }
};

// =======================================================
// 16. PROFESSIONAL VIP PRIVILEGE ID CARD (6 MONTHS • UNLIMITED MEMBERS)
// =======================================================
function generateAndShowVipCard() {
    document.getElementById("vip-details-modal").style.display = "none";

    const pData = currentPatientDoc || {};
    const vd = pData.vip_details || {};
    const ent = getDashVipEntitlements(pData);
    const name = pData.name || pData.patient_name || localStorage.getItem("bhavya_name") || "VIP Member";
    const id = pData.user_id || localStorage.getItem("bhavya_user_id") || "---";
    const mobile = pData.mobile || pData.mobile_number || localStorage.getItem("bhavya_mobile") || "";
    const refCode = pData.referral_code || id || "NONE";

    const photoSrc = (pData.image && String(pData.image).startsWith("data:image"))
        ? pData.image
        : createLocalAvatarSvg(name);

    document.getElementById("vc-name").innerText = name;
    document.getElementById("vc-id").innerText = "MEMBER ID: " + id;
    document.getElementById("vc-phone").innerText = mobile ? ("📞 " + mobile) : "Bhavya VIP Member";
    document.getElementById("vc-photo").src = photoSrc;
    document.getElementById("vc-ref").innerText = refCode;

    document.getElementById("vc-start").innerText = vd.start_date || vd.vip_start_date || document.getElementById("vd-start").innerText || "Active";
    document.getElementById("vc-end").innerText = vd.end_date || vd.vip_end_date || document.getElementById("vd-end").innerText || "6 Months";

    const membersArr = (Array.isArray(pData.vipMembers) && pData.vipMembers.length > 0) ? pData.vipMembers : [name];
    const mCount = Number(pData.vip_member_count || vd.member_count || membersArr.length || 1);
    const activeMembers = membersArr.slice(0, mCount);

    const isDiscountOnly = !ent.include_blood_pkg && !ent.include_ecg_pft_pkg;
    const planBadge = document.getElementById("vc-plan-badge");
    if (planBadge) {
        planBadge.innerText = isDiscountOnly
            ? `${mCount}M DISCOUNT • 6M VIP`
            : (mCount >= 2 ? `${mCount} MEMBERS • 6M VIP` : "1 MEMBER • 6M VIP");
    }

    const memHtml = activeMembers.map((m, idx) => {
        const subId = (vd.members_list && vd.members_list[idx] && vd.members_list[idx].member_id)
            || vd[`member${idx + 1}_id`]
            || `${id}_M${idx + 1}`;
        const tag = idx === 0 ? "Primary" : "Family";
        return `<p><span>${escapeHtml(m)} <small style="color:#94a3b8; font-weight:600;">(${tag})</small></span><span>${escapeHtml(subId)}</span></p>`;
    }).join("");

    document.getElementById("vc-members-container").innerHTML = memHtml;
    document.getElementById("vipCardModal").classList.add("active");
}

function closeVipCardModal() {
    document.getElementById("vipCardModal").classList.remove("active");
}

function downloadVipCard() {
    const cardElement = document.getElementById("vipCardElement");
    const name = localStorage.getItem("bhavya_name") || "VIP_Member";
    const btn = document.getElementById("btnDownloadVipCard");

    let originalText = btn.innerHTML;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Generating HD Card...`;
    btn.disabled = true;

    html2canvas(cardElement, { scale: 3, backgroundColor: null, useCORS: true, logging: false }).then(canvas => {
        let link = document.createElement("a");
        link.download = `BhavyaDiagnostics_6M_VIP_ID_Card_${name.replace(/\s+/g, "_")}.png`;
        link.href = canvas.toDataURL("image/png");
        link.click();

        btn.innerHTML = `<i class="fas fa-check"></i> Downloaded!`;
        setTimeout(() => {
            btn.innerHTML = originalText;
            btn.disabled = false;
            showToast("6-Month VIP ID Card downloaded successfully!", "success");
        }, 1800);
    }).catch((err) => {
        console.error("Card download error:", err);
        showToast("Could not download card. Please try again.", "error");
        btn.innerHTML = originalText;
        btn.disabled = false;
    });
}

;
// V8M.8D | Confirmed booking payments, verified receipt card, payment history & confirmation dialog.
function m5Fields(id,d) {
    const valid = typeof id === 'string' && /^(?:ORD|WLK|CMP)-\d{6}$/.test(id) && id === d.order_id;
    const pending = Object.prototype.hasOwnProperty.call(d,'payment_lock');
    const refund = !!(d.refund_status || d.refund_amount || d.refund_id);
    const bill = v8mBill(d);
    const stNorm = String(d.status || '').trim().toLowerCase();
    const statusOk = ['confirmed', 'sample collected', 'completed'].includes(stNorm);
    const srcNorm = String(d.booking_source || 'online').trim().toLowerCase();
    const tierNorm = String(d.pricing_tier || 'basic').trim().toLowerCase();
    const isAdminDesk = d.booked_by_admin === true;
    const memOk = isAdminDesk || (Number.isSafeInteger(d.member_count) && d.member_count >= 1 && d.member_count <= 10);
    const discOk = isAdminDesk || !d.manual_discount;
    const eligible = valid && !refund && statusOk && String(d.payment_status || '').trim().toUpperCase() === 'DUE' &&
        ['online','walkin','camp'].includes(srcNorm) && ['basic','vip','camp'].includes(tierNorm) &&
        memOk && !d.is_vip_pending_booking && discOk &&
        Number.isSafeInteger(d.final_total) && d.final_total > 0 && d.final_total <= 100000;
    const receipt = valid && !pending && !refund && d.payment_gateway === 'Cashfree' &&
        bill.startsWith('PAID') && typeof d.cf_payment_id === 'string' && /^[1-9]\d{0,39}$/.test(d.cf_payment_id) ? d.cf_payment_id : '';
    const cfOrderId = receipt && typeof d.cf_order_id === 'string' && /^BHL_[a-f0-9]{28}$/.test(d.cf_order_id) ? d.cf_order_id : '';
    const methodRaw = String(d.cashfree_method || d.payment_method || '').trim();
    const method = ['UPI','Cash','Card','Net Banking','Wallet'].includes(methodRaw) ? methodRaw : '';
    const paidAt = bill.startsWith('PAID') ? formatFirestoreDate(d.cashfree_verified_at || d.paid_at || d.updated_at || d.created_at) : '';
    const curAuthUid = (typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser) ? firebase.auth().currentUser.uid : '';
    const dUid = typeof d.uid === 'string' ? d.uid.trim() : '';
    return {
        m5Owner: valid ? (dUid || curAuthUid) : '',
        m5Lock: pending,
        m5Refund: refund,
        m5Receipt: receipt,
        m5OrderId: cfOrderId,
        m5Method: method,
        m5PaidAt: paidAt,
        m5Eligible: eligible && !pending && bill === 'DUE'
    };
}
function m5Reference(b) {
    if (!b || !b.m5Receipt || b.m5Owner !== firebase.auth().currentUser?.uid) return '';
    const pid = escapeHtml(b.m5Receipt);
    const oid = b.m5OrderId ? escapeHtml(b.m5OrderId) : '';
    const meth = b.m5Method ? escapeHtml(b.m5Method) : 'Online';
    const paidAt = b.m5PaidAt && b.m5PaidAt !== 'N/A' ? escapeHtml(b.m5PaidAt) : '';
    return '<div class="notranslate" style="margin-top:8px;padding:10px 11px;border-radius:10px;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font:600 11.5px/1.55 system-ui;overflow-wrap:anywhere">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px">' +
            '<span style="font-weight:800;font-size:12px">✓ Verified Online Receipt (Cashfree)</span>' +
            '<span style="background:#d1fae5;color:#047857;padding:2px 7px;border-radius:6px;font-size:10.5px;font-weight:800">' + meth + ' · Balance ₹0</span>' +
        '</div>' +
        '<div><strong>Payment ID:</strong> ' + pid + '</div>' +
        (oid ? '<div><strong>Gateway Ref:</strong> ' + oid + '</div>' : '') +
        (paidAt ? '<div><strong>Verified On:</strong> ' + paidAt + '</div>' : '') +
    '</div>';
}
function m5Panel(b) {
    if (!b.m5Owner || b.m5Owner !== firebase.auth().currentUser?.uid || !/^ORD-\d{6}$/.test(b.order_id)) return '';
    if (b.m5Refund) return '<div role="status" style="margin-top:8px;padding:9px 11px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font:700 12px/1.5 system-ui">Refund under review. Do not pay again — please contact our centre (89501 12467).</div>';
    if (b.m5Receipt) return m5Reference(b);
    if (!b.m5Lock && !b.m5Eligible) return '';
    return '<div data-m5="' + escapeHtml(b.order_id) + '" style="font:600 13px/1.55 system-ui"></div>';
}
function renderV8m8PaymentHistory() {
    const walletList = document.getElementById('walletHistoryContainer');
    const walletTab = document.getElementById('wallet');
    if (!walletList || !walletTab) return;
    let box = document.getElementById('v8m8PaymentHistoryBox');
    if (!box) {
        box = document.createElement('div');
        box.id = 'v8m8PaymentHistoryBox';
        box.className = 'data-box';
        const targetCard = walletList.closest('.data-box');
        if (targetCard && targetCard.parentNode) targetCard.parentNode.insertBefore(box, targetCard);
        else walletTab.appendChild(box);
    }
    const uid = firebase.auth().currentUser?.uid || '';
    const rows = (globalBookingsData || []).filter(b =>
        (!b.m5Owner || !uid || b.m5Owner === uid) &&
        (b.m5Receipt || b.m5Lock || b.m5Refund || String(b.billLabel || '').startsWith('PAID'))
    );
    const totalPaid = rows.filter(b => String(b.billLabel || '').startsWith('PAID')).reduce((s, b) => s + (Number(b.final_payable) || 0), 0);
    const headHtml = '<div class="section-title" style="margin-bottom:10px;">' +
        '<span><i class="fas fa-receipt" style="color:var(--primary);margin-right:6px;"></i> Payment &amp; Receipt History</span>' +
        (totalPaid > 0 ? '<span style="font-size:11px;background:#ecfdf5;color:#059669;padding:3px 9px;border-radius:999px;font-weight:800;">Paid: ₹' + totalPaid.toLocaleString('en-IN') + '</span>' : '') +
    '</div>';
    if (rows.length === 0) {
        box.innerHTML = headHtml + '<div style="text-align:center;padding:20px 12px;color:#94a3b8;font-size:12.5px;font-weight:600;background:#f8fafc;border-radius:12px;border:1px dashed #cbd5e1;">No diagnostic payments or online receipts recorded yet.</div>';
        return;
    }
    const listHtml = rows.slice(0, 25).map(b => {
        const oidEsc = escapeHtml(b.order_id);
        const isPaid = String(b.billLabel || '').startsWith('PAID');
        const badgeBg = b.m5Refund ? '#fee2e2' : (b.m5Lock ? '#fef3c7' : (isPaid ? '#d1fae5' : '#f1f5f9'));
        const badgeFg = b.m5Refund ? '#991b1b' : (b.m5Lock ? '#92400e' : (isPaid ? '#065f46' : '#475569'));
        const statusTxt = b.m5Refund ? 'REFUND REVIEW' : (b.m5Lock ? 'VERIFYING' : escapeHtml(b.billLabel));
        const amtTxt = '₹' + (Number(b.final_payable) || 0).toLocaleString('en-IN');
        const whenTxt = escapeHtml((b.m5PaidAt && b.m5PaidAt !== 'N/A') ? b.m5PaidAt : (b.date || ''));
        return '<div class="list-item" style="align-items:flex-start;flex-wrap:wrap;gap:8px;">' +
            '<div class="list-info" style="flex:1;min-width:190px;">' +
                '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:3px;">' +
                    '<strong class="notranslate" style="font-size:13px;color:var(--text-main);">#' + oidEsc + '</strong>' +
                    '<span style="background:' + badgeBg + ';color:' + badgeFg + ';padding:2px 7px;border-radius:6px;font-size:10px;font-weight:800;">' + statusTxt + '</span>' +
                '</div>' +
                '<p style="margin:0;font-size:11.5px;color:var(--text-light);"><i class="far fa-clock"></i> ' + whenTxt + (b.m5Method ? ' · ' + escapeHtml(b.m5Method) : '') + '</p>' +
                (b.m5Receipt ? '<div class="notranslate" style="font-size:11px;color:#047857;font-weight:700;margin-top:2px;overflow-wrap:anywhere;">Cashfree ID: ' + escapeHtml(b.m5Receipt) + '</div>' : '') +
            '</div>' +
            '<div style="text-align:right;display:flex;flex-direction:column;align-items:flex-end;gap:5px;">' +
                '<div style="font-weight:900;font-size:14px;color:' + (isPaid ? '#059669' : '#b45309') + ';">' + amtTxt + (isPaid ? ' <span style="font-size:10px;color:#047857;">(₹0 due)</span>' : '') + '</div>' +
                '<button type="button" onclick="openBillPreview(\'' + oidEsc + '\')" style="background:#eff6ff;color:var(--primary);border:1px solid #bfdbfe;padding:5px 10px;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;"><i class="fas fa-file-invoice"></i> Receipt</button>' +
            '</div>' +
        '</div>';
    }).join('');
    box.innerHTML = headHtml + listHtml;
}
(function(){
    const api='https://bhavya-v8m-edge-979254809111.asia-south1.run.app';
    const root='[data-m5]', store=new Map();
    let sdkPromise, paying=false;
    function sdk(){
        if(!sdkPromise) sdkPromise=new Promise((ok,no)=>{
            if(window.Cashfree) return ok();
            const tag=document.createElement('script');
            tag.src='https://sdk.cashfree.com/js/v3/cashfree.js';
            tag.onload=ok;tag.onerror=no;document.head.appendChild(tag);
        }).catch(err=>{sdkPromise=null;throw err});
        return sdkPromise;
    }
    function row(id){
        const uid=firebase.auth().currentUser?.uid;
        return uid && globalBookingsData.find(b=>b.order_id===id && b.m5Owner===uid);
    }
    function confirmCheckout(b, amount){
        return new Promise(resolve=>{
            const prev=document.getElementById('v8m8PayConfirmOverlay');
            if(prev)prev.remove();
            const overlay=document.createElement('div');
            overlay.id='v8m8PayConfirmOverlay';
            overlay.style.cssText='position:fixed;inset:0;z-index:99998;background:rgba(15,23,42,0.65);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px;';
            const card=document.createElement('div');
            card.style.cssText='background:#ffffff;width:100%;max-width:410px;border-radius:18px;padding:20px;box-shadow:0 20px 50px rgba(15,23,42,0.3);font-family:Inter,system-ui,sans-serif;color:#0f172a;';
            const modeTxt=b.fulfillment==='home'?'Home Collection':'Centre Visit';
            const slotTxt=typeof formatCleanCollectionSlot==='function'?formatCleanCollectionSlot(b):(b.slot||'');
            const fee=Number(b.collection_charge||0);
            const wDisc=Number(b.wallet_used||0), pDisc=Number(b.promo_discount||0), rDisc=Number(b.referral_discount||0);
            const testAmt=Number(b.subtotal||0)>0?Number(b.subtotal):Math.max(0, amount-fee+wDisc+pDisc+rDisc);

            const title=document.createElement('h3');
            title.style.cssText='margin:0 0 4px;font-size:17px;font-weight:800;color:#0056b3;';
            title.textContent='Confirm Online Payment';
            const sub=document.createElement('div');
            sub.style.cssText='font-size:12px;color:#475569;font-weight:700;margin-bottom:12px;';
            sub.textContent='Order #'+b.order_id+' · '+modeTxt+(slotTxt?' · '+slotTxt:'');

            const box=document.createElement('div');
            box.style.cssText='background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:12px;font-size:13px;line-height:1.7;margin-bottom:12px;';
            function addRow(l,r,bold){
                const d=document.createElement('div');
                d.style.cssText='display:flex;justify-content:space-between;gap:8px;'+(bold?'border-top:1px dashed #cbd5e1;margin-top:6px;padding-top:7px;font-size:15px;font-weight:900;color:#04634d;':'font-weight:600;color:#334155;');
                const s1=document.createElement('span');s1.textContent=l;
                const s2=document.createElement('span');s2.textContent=r;
                d.append(s1,s2);box.appendChild(d);
            }
            addRow('Tests Fee:','₹'+testAmt.toLocaleString('en-IN'),false);
            addRow('Collection Charge:',fee>0?'₹'+fee.toLocaleString('en-IN'):(b.is_clubbed_visit?'FREE (Clubbed)':'FREE (₹0)'),false);
            if(wDisc>0)addRow('Wallet Discount:','-₹'+wDisc.toLocaleString('en-IN'),false);
            if(pDisc>0)addRow('Promo Discount:','-₹'+pDisc.toLocaleString('en-IN'),false);
            if(rDisc>0)addRow('Referral Discount:','-₹'+rDisc.toLocaleString('en-IN'),false);
            addRow('Total Online Payment:','₹'+amount.toLocaleString('en-IN'),true);

            const note=document.createElement('div');
            note.style.cssText='background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:10px;padding:9px 11px;font-size:11.5px;line-height:1.5;font-weight:600;margin-bottom:14px;';
            note.textContent='Please pay only once. Once confirmed, your balance automatically updates to ₹0. If bank confirmation is pending, do not pay again.';

            const actions=document.createElement('div');
            actions.style.cssText='display:grid;grid-template-columns:1fr 1.35fr;gap:10px;';
            const cancelBtn=document.createElement('button');
            cancelBtn.type='button';
            cancelBtn.textContent='Cancel';
            cancelBtn.style.cssText='padding:11px;border-radius:10px;border:1px solid #cbd5e1;background:#f1f5f9;color:#334155;font-weight:800;font-size:13px;cursor:pointer;';
            const okBtn=document.createElement('button');
            okBtn.type='button';
            okBtn.textContent='Pay ₹'+amount.toLocaleString('en-IN')+' Online';
            okBtn.style.cssText='padding:11px;border-radius:10px;border:0;background:#00715f;color:#ffffff;font-weight:800;font-size:13.5px;cursor:pointer;';

            let settled=false;
            function done(val){
                if(settled)return;
                settled=true;
                overlay.remove();
                resolve(val);
            }
            cancelBtn.onclick=e=>{e.stopPropagation();done(false);};
            okBtn.onclick=e=>{e.stopPropagation();if(e.isTrusted)done(true);};
            overlay.onclick=e=>{if(e.target===overlay)done(false);};
            actions.append(cancelBtn,okBtn);
            card.append(title,sub,box,note,actions);
            overlay.appendChild(card);
            document.body.appendChild(overlay);
        });
    }
    function draw(id,s){
        const b=row(id);
        if(store.get(id)!==s||!b || b.m5Owner!==s.uid)return;
        document.querySelectorAll('[data-m5="'+id+'"]').forEach(box=>{
            box.replaceChildren();
            const msg=document.createElement('div');
            msg.setAttribute('role','status');msg.textContent=s.text;
            msg.style.cssText='color:#184963;margin-top:7px;font-size:12.5px;line-height:1.5;white-space:pre-line';
            if(s.text)box.appendChild(msg);
            const pay=s.ready && !s.started && b.m5Eligible && !b.m5Lock && s.amount===b.final_payable;
            const canResume=!!b.m5Lock && !s.noResume && s.amount===b.final_payable;
            if(s.busy||s.done||(!pay&&!s.started&&!b.m5Lock))return;
            if(canResume){
                const rBtn=document.createElement('button');
                rBtn.type='button';rBtn.textContent='Resume Online Payment ₹'+s.amount.toLocaleString('en-IN');
                rBtn.style.cssText='font:700 14px system-ui;width:100%;padding:12px;margin-top:8px;cursor:pointer;border:0;border-radius:10px;color:white;background:#00715f';
                rBtn.onclick=e=>{e.stopPropagation();if(e.isTrusted)update(id,s,'resume')};
                box.appendChild(rBtn);
            }
            const btn=document.createElement('button');
            btn.type='button';btn.textContent=pay?'Pay Online ₹'+s.amount.toLocaleString('en-IN'):'Check Payment Status';
            btn.style.cssText='font:700 14px system-ui;width:100%;padding:12px;margin-top:8px;cursor:pointer;border:0;border-radius:10px;color:white;background:'+(pay?'#00715f':'#135786');
            btn.onclick=e=>{e.stopPropagation();if(e.isTrusted)update(id,s,pay?'start':'status')};
            box.appendChild(btn);
        });
    }
    async function call(id,s,action){
        const user=firebase.auth().currentUser;
        if(!user||user.uid!==s.uid)throw Error('AUTH');
        const token=await user.getIdToken();
        if(!row(id)||row(id).m5Owner!==s.uid)throw Error('OWNER');
        const r=await fetch(api+'/'+action,{method:'POST',cache:'no-store',redirect:'error',credentials:'omit',
            headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
            body:JSON.stringify(action==='start'?{booking:id,expected:s.amount}:{booking:id}),signal:AbortSignal.timeout(58000)});
        if(r.status===423)throw Object.assign(Error('LOCKED'),{status:423});
        if(!r.ok||firebase.auth().currentUser?.uid!==s.uid)throw Error('HTTP_'+r.status);
        return r.json();
    }
    async function update(id,s,action){
        const b=row(id);
        if(!b||s.uid!==b.m5Owner||s.busy||s.done||store.get(id)!==s)return;
        if(action==='start'){
            if(paying||!s.ready||s.started||!b.m5Eligible||b.m5Lock||b.final_payable!==s.amount)return;
            const okPay=await confirmCheckout(b, s.amount);
            if(!okPay)return;
            const latest=row(id);
            if(!latest||!latest.m5Eligible||latest.m5Lock||latest.final_payable!==s.amount)return;
            paying=true;
        }else if(action==='resume'){
            if(paying||!b.m5Lock||b.final_payable!==s.amount)return;
            paying=true;
        }
        s.busy=true;s.ready=false;
        s.text=action==='review'?'Checking online payment…':(action==='start'||action==='resume')?'Opening secure Cashfree checkout…':'Checking payment status…';
        draw(id,s);
        try{
            if(action==='start'){
                await sdk();
                const cf=window.Cashfree({mode:'production'});
                if(!row(id)?.m5Eligible||row(id).final_payable!==s.amount)throw Error('CHANGED');
                s.started=true;
                const d=await call(id,s,'start');
                if(d.state==='ACTIVE'&&d.amount===s.amount&&d.currency==='INR'&&typeof d.session==='string'&&d.session.length>10){
                    await cf.checkout({paymentSessionId:d.session,redirectTarget:'_modal'});
                }
            }else if(action==='resume'){
                const rev=await call(id,s,'review');
                if(rev.state==='READY'&&rev.amount===s.amount&&rev.currency==='INR'){
                    await sdk();
                    const cf=window.Cashfree({mode:'production'});
                    const d=await call(id,s,'start');
                    if(d.state==='ACTIVE'&&d.amount===s.amount&&d.currency==='INR'&&typeof d.session==='string'&&d.session.length>10){
                        await cf.checkout({paymentSessionId:d.session,redirectTarget:'_modal'});
                    }
                }else if(rev.state==='PENDING'||rev.state==='REFUND_REVIEW'||rev.state==='CLOSED_REVIEW'){
                    s.noResume=true;
                }
            }
            const d=await call(id,s,action==='review'?'review':'status');
            if(d.state==='PAID'){
                s.done=true;s.text='✓ Payment verified · Balance ₹0';
            }else if(action==='review' && d.state==='READY' && d.amount===s.amount && d.currency==='INR' && !row(id)?.m5Lock){
                s.ready=true;s.text='Pay online or at sample collection — please pay only once.';
            }else if(action==='review')s.text='';
            else if(d.state==='REFUND_REVIEW'){s.noResume=true;s.text='Refund under review · Do not pay again. Please contact our centre (89501 12467).';}
            else if(d.state==='WAITING'){s.noResume=false;s.text='Checkout session is still open. Use "Resume Online Payment" above to continue, or click Check Payment Status.';}
            else if(d.state==='PENDING'){s.noResume=true;s.text='Bank confirmation is pending. Do not pay online or in cash again — check status in a few minutes.';}
            else if(d.state==='ATTEMPT_ENDED'){s.noResume=false;s.text='Previous payment attempt did not complete. If no money was deducted, tap "Resume Online Payment" to retry, or check status.';}
            else if(d.state==='CLOSED_REVIEW'){s.noResume=true;s.text='Checkout session closed and payment is under review. Do not pay again — please contact our centre (89501 12467).';}
            else if(d.state==='WAIT'){
                s.text='Previous incomplete session cleared safely. Refreshing booking…';
                setTimeout(()=>{
                    const cur=row(id);
                    if(cur && cur.m5Eligible && !cur.m5Lock && store.get(id)===s){
                        const fresh={uid:cur.m5Owner,amount:cur.final_payable,text:'',started:false,checked:Date.now()};
                        store.set(id,fresh);update(id,fresh,'review');
                    }
                },1500);
            }else s.text='Please confirm payment status with our centre (89501 12467). Do not pay again.';
        }catch(err){
            if(err && err.status===423){
                s.text=action==='review'?'':'Online payment is temporarily unavailable. Please pay by Cash/UPI at sample collection.';
            }else{
                s.text=s.started||b.m5Lock?'Payment is not confirmed yet. Do not pay again — check status or contact our centre (89501 12467).':action==='review'?'':'Checkout is currently unavailable. Please refresh the page and try again.';
            }
        }finally{
            if(action==='start'||action==='resume')paying=false;
            s.busy=false;draw(id,s);
        }
    }
    function mount(box){
        const id=box.dataset.m5,b=row(id);
        if(!b||!/^ORD-\d{6}$/.test(id)||(!b.m5Eligible&&!b.m5Lock))return;
        let s=store.get(id);
        if(!s||s.uid!==b.m5Owner||s.amount!==b.final_payable){
            s={uid:b.m5Owner,amount:b.final_payable,text:'',started:false};store.set(id,s);
        }
        if(b.m5Lock){
            s.started=true;s.ready=false;
            s.seenLock=true;if(!s.text||s.text.startsWith('Pay online')||s.text.startsWith('Pay now'))s.text='Payment verification in progress · Do not pay again.';
            draw(id,s);return;
        }
        if(s.seenLock && b.m5Eligible && !b.m5Lock){
            s={uid:b.m5Owner,amount:b.final_payable,text:'',started:false};store.set(id,s);
        }
        if(!s.started&&!s.done&&!s.busy&&(!s.checked||Date.now()-s.checked>120000)){
            s.checked=Date.now();update(id,s,'review');
        }else draw(id,s);
    }
    const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(items=>{
        for(const item of items)if(item.isIntersecting){observer.unobserve(item.target);mount(item.target)}
    }):null;
    function scan(el){
        if(el.nodeType!==1)return;
        const boxes=el.matches(root)?[el]:el.querySelectorAll(root);
        for(const box of boxes)mount(box);
    }
    new MutationObserver(changes=>{
        for(const c of changes)for(const el of c.addedNodes)scan(el);
    }).observe(document.documentElement,{childList:true,subtree:true});
    window.__bhvPrewarmM5 = function () {
        if (!Array.isArray(globalBookingsData)) return;
        globalBookingsData.filter(b => b && b.m5Eligible && !b.m5Lock && /^(?:ORD|WLK|CMP)-\d{6}$/.test(b.order_id || "")).slice(0, 5).forEach(b => {
            mount({ dataset: { m5: b.order_id } });
        });
    };
    scan(document.documentElement);
})();


// =======================================================
// PRINTED HARD COPY REPORT REQUEST & DELIVERY STATUS (ENGLISH UI)
// =======================================================
function buildHardCopyStatusOrBtnHtml(bk) {
    if (!bk || String(bk.status || "").toLowerCase().includes("cancel")) return "";
    const hcStatus = String(bk.hard_copy_status || "").trim().toLowerCase();
    const safeDocId = escapeHtml(bk.docId || bk.order_id || "").replace(/'/g, "\\'");
    const safeOrderId = escapeHtml(bk.order_id || bk.docId || "");

    if (hcStatus === "delivered") {
        const by = bk.hard_copy_delivered_by ? ` by <strong>${escapeHtml(bk.hard_copy_delivered_by)}</strong>` : "";
        const recv = bk.hard_copy_receiver ? ` &bull; Received by: ${escapeHtml(bk.hard_copy_receiver)}` : "";
        const at = bk.hard_copy_delivered_at ? ` &bull; ${escapeHtml(bk.hard_copy_delivered_at)}` : "";
        return `<div style="margin-top:9px; background:#ecfdf5; border:1px solid #86efac; border-radius:10px; padding:9px 11px; font-size:12px; color:#065f46; line-height:1.45;">
            <div style="font-weight:800;"><i class="fas fa-print"></i> Printed Hard Copy Report Delivered ✓</div>
            <div style="font-size:11.2px; font-weight:600; margin-top:2px;">Delivered${by}${recv}${at}</div>
            ${bk.hard_copy_note ? `<div style="font-size:11px; color:#047857; margin-top:2px;">Remarks: ${escapeHtml(bk.hard_copy_note)}</div>` : ""}
        </div>`;
    }

    if (bk.hard_copy_requested || hcStatus === "requested") {
        const modeTxt = String(bk.hard_copy_mode || "").toLowerCase() === "center" ? "Centre Pickup" : "Home Delivery";
        return `<div style="margin-top:9px; background:#eff6ff; border:1px solid #bfdbfe; border-radius:10px; padding:9px 11px; font-size:12px; color:#1e40af; line-height:1.45;">
            <div style="font-weight:800;"><i class="fas fa-print"></i> Printed Hard Copy Requested (${escapeHtml(modeTxt)})</div>
            <div style="font-size:11.2px; font-weight:600; margin-top:2px;">Your printed report is being prepared. You will receive an email &amp; dashboard update once delivered.</div>
        </div>`;
    }

    return `<button type="button" onclick="openPatientHardCopyModal('${safeDocId}', '${safeOrderId}')" style="width:100%; margin-top:8px; background:#f0f9ff; color:#0369a1; border:1.5px solid #bae6fd; padding:10px 12px; border-radius:10px; font-size:12px; font-weight:800; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:7px;">
        <i class="fas fa-print"></i> Request Printed Hard Copy Report
    </button>`;
}

function openPatientHardCopyModal(docId, orderId) {
    let modal = document.getElementById("patientHardCopyModal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "patientHardCopyModal";
        modal.style.cssText = "display:none; position:fixed; inset:0; background:rgba(15,23,42,0.65); z-index:9999; align-items:center; justify-content:center; padding:14px; backdrop-filter:blur(3px);";
        modal.innerHTML = `<div style="background:#fff; width:100%; max-width:410px; border-radius:16px; padding:18px; box-shadow:0 20px 45px rgba(0,0,0,0.25); position:relative;">
            <button type="button" onclick="document.getElementById('patientHardCopyModal').style.display='none'" style="position:absolute; right:12px; top:12px; border:none; background:#f1f5f9; width:30px; height:30px; border-radius:50%; cursor:pointer; font-weight:800; color:#475569;">&times;</button>
            <h4 style="margin:0 26px 6px 0; font-size:16px; color:#0f172a; font-weight:800;"><i class="fas fa-print" style="color:#0284c7;"></i> Request Printed Hard Copy</h4>
            <div id="phcOrderLabel" style="font-size:12px; color:#475569; font-weight:600; margin-bottom:12px;"></div>
            <input type="hidden" id="phcDocId" value="">
            <label style="display:block; font-size:12px; font-weight:800; color:#334155; margin-bottom:6px;">Select Delivery Preference</label>
            <select id="phcModeSelect" style="width:100%; padding:10px 12px; border:1.5px solid #cbd5e1; border-radius:10px; font-size:13.5px; font-weight:700; margin-bottom:14px;">
                <option value="home">Home Delivery (at Registered Address)</option>
                <option value="center">Centre Pickup (Main Jhajjar Road, Bahadurgarh)</option>
            </select>
            <button id="phcSubmitBtn" type="button" onclick="submitPatientHardCopyRequest()" style="width:100%; background:#0284c7; color:#fff; border:none; padding:12px; border-radius:10px; font-size:13.5px; font-weight:800; cursor:pointer;">
                Confirm Hard Copy Request
            </button>
        </div>`;
        document.body.appendChild(modal);
    }
    document.getElementById("phcDocId").value = docId;
    document.getElementById("phcOrderLabel").innerText = "Order #" + orderId + " — Choose how you want to receive your printed lab report:";
    modal.style.display = "flex";
}

async function submitPatientHardCopyRequest() {
    const docId = document.getElementById("phcDocId")?.value;
    const mode = document.getElementById("phcModeSelect")?.value || "home";
    const btn = document.getElementById("phcSubmitBtn");
    if (!docId || !db) return;
    btn.disabled = true;
    btn.innerText = "Submitting...";
    try {
        await db.collection("bookings").doc(docId).update({
            hard_copy_requested: true,
            hard_copy_mode: mode,
            hard_copy_status: "Requested",
            hard_copy_requested_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        document.getElementById("patientHardCopyModal").style.display = "none";
        if (typeof showToast === "function") showToast("Printed hard copy report requested!", "success");
    } catch (err) {
        if (typeof showToast === "function") showToast("Could not request hard copy: " + err.message, "error");
    } finally {
        btn.disabled = false;
        btn.innerText = "Confirm Hard Copy Request";
    }
}



// =======================================================
// PATIENT DASHBOARD DESIGN V2:
// DOUBLE-FIELD SAFE HELPERS, TOP 2-3 STACKED RECENT CARDS,
// PROFESSIONAL COMPACT BOOKING CARDS & WHATSAPP CONSENT
// =======================================================
function resolvePositiveWalletUsed(d) {
    if (!d || typeof d !== "object") return 0;
    const keys = ["wallet_used", "wallet_discount", "wallet_deducted", "wallet_amount"];
    for (const k of keys) {
        const n = Number(d[k]);
        if (Number.isFinite(n) && n > 0) return n;
    }
    return 0;
}

function mergeBookingReportUrls(d) {
    if (!d || typeof d !== "object") return [];
    const seen = new Set();
    const out = [];
    const sources = [d.report_pdf, d.report_urls, d.report_url];
    for (const src of sources) {
        const list = typeof parseReportUrls === "function"
            ? parseReportUrls(src)
            : (Array.isArray(src) ? src : (typeof src === "string" && src.trim() ? [src.trim()] : []));
        for (const u of list) {
            const clean = String(u || "").trim();
            if (clean && !seen.has(clean)) {
                seen.add(clean);
                out.push(clean);
            }
        }
    }
    return out;
}

function sanitizeDeliveredByName(raw) {
    return String(raw || "")
        .replace(/\([^)]*@[^)]*\)/g, "")
        .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "")
        .replace(/\[[^\]]*\]/g, "")
        .replace(/\s{2,}/g, " ")
        .trim();
}

function parseDashLabEntries(rawLabStr) {
    const raw = String(rawLabStr || "").trim();
    if (!raw) return [{ name: "Bhavya Diagnostics", tags: [] }];
    const parts = raw.split(",").map(p => p.trim()).filter(Boolean);
    const seen = new Set(), out = [];
    for (const entry of parts) {
        const key = entry.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const tags = [...entry.matchAll(/\(([^)]+)\)/g)].map(m => m[1].trim()).filter(Boolean);
        const cleanName = entry.replace(/\([^)]*\)/g, "").replace(/\s{2,}/g, " ").trim() || entry;
        out.push({ name: cleanName, tags: tags });
    }
    return out.length ? out : [{ name: "Bhavya Diagnostics", tags: [] }];
}
function classifyDashLabTag(t) {
    if (/nabl|nabh/i.test(t)) return "nabl";
    if (/certif|iso|cap/i.test(t)) return "certified";
    return "sponsored";
}
function buildDashLabBadgesHtml(rawLabStr, isMini) {
    const cls = isMini ? "pd-lab-item mini" : "pd-lab-item";
    const h = parseDashLabEntries(rawLabStr).map(ent => {
        const tagsHtml = ent.tags.map(t => `<span class="pd-lab-tag ${classifyDashLabTag(t)}">${escapeHtml(t)}</span>`).join("");
        return `<span class="${cls}"><i class="fas fa-flask" style="color:var(--primary); font-size:9.5px;"></i><span>${escapeHtml(ent.name)}</span>${tagsHtml}</span>`;
    }).join("");
    return `<span class="pd-lab-group">${h}</span>`;
}

function sanitizeOrderDomKey(orderId) {
    return String(orderId || "ord").replace(/[^a-zA-Z0-9_-]/g, "_");
}

function bhvDashShortTestName(item) {
    const raw = (typeof item === "object" && item !== null)
        ? String(item.short_name || item.service_name || item.test_name || "Lab Test").trim()
        : String(item || "Lab Test").trim();
    const rules = [
        [/complete\s+blood\s+count|\bcbc\b/i, "CBC"],
        [/liver\s+function|\blft\b/i, "LFT"],
        [/kidney\s+function|renal\s+function|\bkft\b|\brft\b/i, "KFT"],
        [/lipid\s+profile|\blipid\b/i, "Lipid"],
        [/thyroid\s+profile|thyroid\s+function|\btft\b/i, "Thyroid"],
        [/\btsh\b/i, "TSH"],
        [/\bhba1c\b|glycosylated/i, "HbA1c"],
        [/vitamin\s*d|25\s*oh/i, "Vit D3"],
        [/vitamin\s*b\s*12|\bb12\b/i, "Vit B12"],
        [/urine\s+routine|urine\s+r\/m/i, "Urine R/M"],
        [/\becg\b/i, "ECG"],
        [/\bpft\b|pulmonary\s+function/i, "PFT"]
    ];
    for (const [re, lbl] of rules) {
        if (re.test(raw)) return lbl;
    }
    const clean = raw.replace(/^🎁\s*Surprise:\s*/i, "").replace(/\s*\([^)]*\)/g, "").trim();
    return clean.length <= 18 ? clean : (clean.slice(0, 17).trim() + "…");
}

function bhvDashShortTestsLine(items) {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) return "Diagnostic Booking";
    const names = [];
    for (const it of list) {
        const sn = bhvDashShortTestName(it);
        if (sn && !names.includes(sn)) names.push(sn);
    }
    const shown = names.slice(0, 2).join(", ");
    const extra = list.length > 2 ? (" +" + (list.length - 2)) : "";
    return shown + extra;
}

function buildBkMiniProgressHtml(statusKey, hasPdf) {
    if (statusKey === "cancelled") return "";
    const rank = statusKey === "completed" || hasPdf ? 4 : (statusKey === "sample" ? 3 : (statusKey === "confirmed" ? 2 : 1));
    const steps = [
        { n: 1, lbl: "Booked" },
        { n: 2, lbl: "Confirmed" },
        { n: 3, lbl: "Collected" },
        { n: 4, lbl: "Report" }
    ];
    return `<div class="bk-pro-track">` + steps.map(s => {
        const cls = s.n < rank ? "done" : (s.n === rank ? (rank === 4 ? "done" : "curr") : "");
        const dot = s.n <= rank && (s.n < rank || rank === 4) ? "✓" : String(s.n);
        return `<div class="bk-pt-step ${cls}"><span class="bk-pt-dot">${dot}</span><span>${s.lbl}</span></div>`;
    }).join("") + `</div>`;
}

window.toggleProBookingCard = function (cardDomKey) {
    const card = document.getElementById("bkCard_" + cardDomKey);
    const btn = document.getElementById("bkDetBtn_" + cardDomKey);
    if (!card) return;
    const isDesktop = window.innerWidth >= 769;
    let nowExpanded;
    if (isDesktop) {
        const currentlyOpen = !card.classList.contains("is-user-collapsed");
        nowExpanded = !currentlyOpen;
        card.classList.toggle("is-user-collapsed", !nowExpanded);
        card.classList.toggle("is-expanded", nowExpanded);
    } else {
        nowExpanded = !card.classList.contains("is-expanded");
        card.classList.toggle("is-expanded", nowExpanded);
    }
    if (btn) {
        btn.innerHTML = nowExpanded
            ? '<span>Hide</span> <i class="fas fa-chevron-up"></i>'
            : '<span>Details</span> <i class="fas fa-chevron-down"></i>';
    }
};

function renderTopRecentBookingsCards() {
    const box = document.getElementById("topRecentBookingsBox");
    const listEl = document.getElementById("topRecentBookingsList");
    if (!box || !listEl) return;
    const list = Array.isArray(globalBookingsData) ? globalBookingsData.slice(0, 3) : [];
    if (list.length === 0) { box.style.display = "none"; listEl.innerHTML = ""; return; }

    listEl.innerHTML = list.map(bk => {
        const st = String(bk.status || "pending").toLowerCase();
        let stKey = "pending", stLbl = "Pending";
        if (st.includes("complete")) { stKey = "completed"; stLbl = "Completed"; }
        else if (st.includes("cancel")) { stKey = "cancelled"; stLbl = "Cancelled"; }
        else if (st.includes("sample")) { stKey = "sample"; stLbl = "Collected"; }
        else if (st.includes("confirm")) { stKey = "confirmed"; stLbl = "Confirmed"; }

        const payUp = String(bk.billLabel || bk.payment_status || "DUE").toUpperCase();
        const isPaid = payUp.startsWith("PAID");
        const isRev = payUp === "REVIEW";
        const payCls = isPaid ? "paid" : (isRev ? "rev" : "due");
        const payLbl = isPaid ? "PAID" : (isRev ? "REVIEW" : "DUE");
        const showPayNow = ["confirmed", "sample", "completed"].includes(stKey) && !isPaid && Number(bk.final_payable || 0) > 0 && (bk.m5Eligible || bk.m5Lock);
        const hasPdf = parseReportUrls(bk.report_pdf).length > 0;
        const shortTests = bhvDashShortTestsLine(bk.cart_items);
        const labMini = buildDashLabBadgesHtml(bk.lab_id, true);
        const slotTxt = typeof formatCleanCollectionSlot === "function" ? formatCleanCollectionSlot(bk) : (bk.slot || bk.date || "");
        const safeOrd = escapeHtml(bk.order_id);

        return `<div role="button" tabindex="0" class="pd-tr-card st-${stKey}" onclick="jumpToMainBookingCard('${safeOrd}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();jumpToMainBookingCard('${safeOrd}');}">
            <div class="pd-tr-r1">
                <span class="pd-tr-id notranslate">#${safeOrd}</span>
                <span class="pd-tr-r1-right">
                    <span class="pd-tr-st st-${stKey}">${stLbl}</span>
                    ${showPayNow ? `<button type="button" class="pd-tr-paynow-btn" onclick="event.stopPropagation(); triggerRecentBookingPayNow('${safeOrd}')"><i class="fas fa-bolt"></i> Pay Now</button>` : ""}
                    <i class="fas fa-chevron-right" style="font-size:11px; color:#64748b;"></i>
                </span>
            </div>
            <div class="pd-tr-r2">
                <span class="pd-tr-tests">${escapeHtml(shortTests)}</span>
                <span class="pd-tr-amt-wrap">
                    <span class="pd-tr-amt">₹${Number(bk.final_payable || 0).toLocaleString("en-IN")}</span>
                    <span class="pd-tr-pay-pill ${payCls}">${payLbl}</span>
                </span>
            </div>
            <div class="pd-tr-r3">
                <span class="pd-tr-meta-wrap">${labMini}<span class="pd-tr-slot-txt">&bull; ${escapeHtml(slotTxt)}</span></span>
                ${hasPdf ? '<span class="pd-tr-pdf"><i class="fas fa-file-pdf"></i> PDF Ready</span>' : ""}
            </div>
        </div>`;
    }).join("");
    box.style.display = "block";
}

window.focusOrderPayBox = function (orderId) {
    const boxes = Array.from(document.querySelectorAll('[data-m5="' + orderId + '"]'));
    const target = boxes.find(el => el.offsetParent !== null) || boxes[0];
    if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.classList.add("bk-m5-pulse");
        setTimeout(() => target.classList.remove("bk-m5-pulse"), 2800);
    }
};

window.triggerRecentBookingPayNow = function (orderId) {
    jumpToMainBookingCard(orderId);
    setTimeout(() => focusOrderPayBox(orderId), 260);
};

window.jumpToMainBookingCard = function (orderId) {
    const txtEl = document.getElementById("searchBookingText");
    const dtEl = document.getElementById("searchBookingDate");
    const needsReset = (txtEl && txtEl.value.trim() !== "") || (dtEl && dtEl.value !== "");
    if (needsReset) {
        if (txtEl) txtEl.value = "";
        if (dtEl) dtEl.value = "";
        renderBookingCards(globalBookingsData);
    }

    switchTab("bookings");
    const domKey = sanitizeOrderDomKey(orderId);
    setTimeout(() => {
        const card = document.getElementById("bkCard_" + domKey);
        if (!card) return;
        card.classList.remove("is-user-collapsed");
        card.classList.add("is-expanded");
        const btn = document.getElementById("bkDetBtn_" + domKey);
        if (btn) btn.innerHTML = '<span>Hide</span> <i class="fas fa-chevron-up"></i>';
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        card.classList.add("bk-jump-highlight");
        setTimeout(() => card.classList.remove("bk-jump-highlight"), 2200);
    }, 110);
};

// OPTIONAL WHATSAPP CONSENT TOGGLE ON PATIENT DASHBOARD
const PD_WA_CONSENT_URL = "https://asia-south1-bhavya-care.cloudfunctions.net/whatsappConsent";
let pdWaState = { ready: false, enabled: false, stopped: false, busy: false, noPhone: false };

async function pdWaApiCall(user, method, enabled) {
    const token = await user.getIdToken();
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
        const r = await fetch(PD_WA_CONSENT_URL, {
            method: method,
            cache: "no-store",
            credentials: "omit",
            signal: ctl.signal,
            headers: Object.assign(
                { Authorization: "Bearer " + token },
                method === "POST" ? { "Content-Type": "application/json" } : {}
            ),
            body: method === "POST" ? JSON.stringify({ enabled: !!enabled }) : undefined
        });
        if (!r.ok) throw new Error("WA_HTTP_" + r.status);
        return await r.json();
    } finally {
        clearTimeout(t);
    }
}

function renderPdWaConsentUI() {
    const stTxt = document.getElementById("pdWaConsentStatusTxt");
    const profBtn = document.getElementById("pdWaProfileToggleBtn");
    const labels = document.querySelectorAll(".dash-wa-label");

    if (pdWaState.noPhone) {
        if (stTxt) stTxt.innerText = "Verified mobile number login is required for WhatsApp alerts.";
        if (profBtn) { profBtn.disabled = true; profBtn.innerText = "Unavailable"; profBtn.className = "pd-wa-btn"; }
        labels.forEach(el => { el.innerText = "WhatsApp Alerts (Phone Login Only)"; });
        return;
    }
    if (pdWaState.stopped) {
        if (stTxt) stTxt.innerText = "Paused via STOP. Send START to +91 89501 12467 on WhatsApp to re-enable.";
        if (profBtn) { profBtn.disabled = true; profBtn.innerText = "Paused (STOP)"; profBtn.className = "pd-wa-btn"; }
        labels.forEach(el => { el.innerText = "WhatsApp Alerts Paused"; });
        return;
    }
    if (!pdWaState.ready) {
        if (stTxt) stTxt.innerText = "Optional: Receive booking confirmation & PDF reports on WhatsApp.";
        if (profBtn) { profBtn.disabled = pdWaState.busy; profBtn.innerText = "Enable"; profBtn.className = "pd-wa-btn"; }
        return;
    }
    if (pdWaState.enabled) {
        if (stTxt) stTxt.innerText = "ON — Booking confirmation, sample pickup & PDF reports will be sent on WhatsApp.";
        if (profBtn) { profBtn.disabled = pdWaState.busy; profBtn.innerText = pdWaState.busy ? "Saving..." : "Active ✓ (Turn OFF)"; profBtn.className = "pd-wa-btn is-on"; }
        labels.forEach(el => { el.innerText = "WhatsApp Alerts ON ✓"; });
    } else {
        if (stTxt) stTxt.innerText = "OFF — Turn ON anytime to receive booking & PDF report alerts on WhatsApp.";
        if (profBtn) { profBtn.disabled = pdWaState.busy; profBtn.innerText = pdWaState.busy ? "Saving..." : "Enable WhatsApp"; profBtn.className = "pd-wa-btn"; }
        labels.forEach(el => { el.innerText = "Enable WhatsApp Alerts"; });
    }
}

async function initDashWhatsAppConsent() {
    if (typeof firebase === "undefined" || !firebase.auth) return;
    firebase.auth().onAuthStateChanged(async (user) => {
        if (!user || !user.phoneNumber) {
            pdWaState = { ready: false, enabled: false, stopped: false, busy: false, noPhone: true };
            renderPdWaConsentUI();
            return;
        }
        pdWaState = { ready: false, enabled: false, stopped: false, busy: true, noPhone: false };
        renderPdWaConsentUI();
        try {
            const data = await pdWaApiCall(user, "GET");
            pdWaState = { ready: true, enabled: data.enabled === true, stopped: data.stopped === true, busy: false, noPhone: false };
        } catch (e) {
            pdWaState = { ready: false, enabled: false, stopped: false, busy: false, noPhone: false };
        }
        renderPdWaConsentUI();
    });
}

window.toggleDashWhatsAppConsent = async function () {
    const user = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
    if (!user || !user.phoneNumber) {
        showToast("Verified phone login is required for WhatsApp alerts.", "error");
        return;
    }
    if (pdWaState.stopped) {
        showToast("Send START on WhatsApp to re-enable alerts.", "info");
        return;
    }
    if (pdWaState.busy) return;
    const nextVal = !pdWaState.enabled;
    pdWaState.busy = true;
    renderPdWaConsentUI();
    try {
        const res = await pdWaApiCall(user, "POST", nextVal);
        pdWaState = { ready: true, enabled: res.enabled === true, stopped: res.stopped === true, busy: false, noPhone: false };
        showToast(pdWaState.enabled ? "WhatsApp alerts enabled!" : "WhatsApp alerts turned OFF.", "success");
    } catch (e) {
        pdWaState.busy = false;
        showToast("Could not update WhatsApp preference right now.", "error");
    }
    renderPdWaConsentUI();
};

initDashWhatsAppConsent();

window.addEventListener("storage", e => { if (e && e.key === "bhavyaCart") updateGlobalCartBadge(); });
window.addEventListener("pageshow", () => { if (typeof updateGlobalCartBadge === "function") updateGlobalCartBadge(); });


// =======================================================
// VIP6: DIRECT SCROLL TO COMPLIMENTARY VIP PACKAGES + EXPIRY BANNER (DASH + PUSH)
// =======================================================
(function initBhvVip6Dash() {
    try {
        const sp = new URLSearchParams(window.location.search || "");
        if (sp.get("focus") === "vip-packages" || window.location.hash === "#vipPackagesCard") {
            window.__bhvFocusVipPackagesPending = true;
        }
    } catch (e) {}

    function parseEndMsIst(vd) {
        if (!vd || typeof vd !== "object") return 0;
        const ts = Number(vd.end_timestamp_ms || 0);
        if (Number.isFinite(ts) && ts > 0) return ts;
        const raw = String(vd.end_date || vd.vip_end_date || "").trim();
        const m1 = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
        if (m1) return Date.parse(`${m1[3]}-${m1[2]}-${m1[1]}T23:59:59.999+05:30`) || 0;
        const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
        if (m2) return Date.parse(`${m2[1]}-${m2[2]}-${m2[3]}T23:59:59.999+05:30`) || 0;
        return 0;
    }

    function updateVipExpiryBannerAndPush(patient) {
        const box = document.getElementById("vipExpiryWarnBanner");
        if (!box) return;
        const plan = String((patient && (patient.current_plan_status || patient.plan)) || "basic").toLowerCase();
        const vd = (patient && patient.vip_details) || {};
        const endMs = parseEndMsIst(vd);
        if (plan !== "vip" || !endMs) {
            box.style.display = "none";
            box.innerHTML = "";
            return;
        }
        const istDay = ms => new Date(ms + 19800000).toISOString().slice(0, 10);
        const todayMs = Date.parse(istDay(Date.now()) + "T00:00:00+05:30");
        const endDayMs = Date.parse(istDay(endMs) + "T00:00:00+05:30");
        const daysLeft = Math.round((endDayMs - todayMs) / 86400000);
        if (daysLeft < 0 || daysLeft > 10) {
            box.style.display = "none";
            box.innerHTML = "";
            return;
        }
        const urgent = daysLeft <= 3;
        const endLabel = vd.end_date || istDay(endMs).split("-").reverse().join("/");
        const headline = daysLeft === 0
            ? "Your VIP Membership expires TODAY!"
            : (daysLeft === 1
                ? "1 day left before your VIP Membership expires!"
                : `${daysLeft} days left before your VIP Membership expires`);
        box.className = "bhv-vip-exp-banner" + (urgent ? " urgent" : "");
        box.innerHTML = `<div><i class="fas fa-exclamation-triangle"></i> <strong>${escapeHtml(headline)}</strong><div style="font-size:11.5px;font-weight:600;margin-top:2px;">Valid till ${escapeHtml(endLabel)}. Please claim any remaining complimentary packages and renew to keep VIP rates.</div></div><a href="../vip/vip_member.html" class="bhv-vip-exp-btn"><i class="fas fa-crown"></i> Renew VIP</a>`;
        box.style.display = "flex";

        // Local browser Push reminder only on 10, 5, 3, 1, 0 day milestones (no WhatsApp)
        if ([10, 5, 3, 1, 0].includes(daysLeft) && typeof Notification !== "undefined" && Notification.permission === "granted") {
            const uid = (typeof firebase !== "undefined" && firebase.auth && firebase.auth().currentUser?.uid) || "self";
            const dKey = `bhv_vip_exp_push_${uid}_${endLabel}_${daysLeft}`;
            try {
                if (!localStorage.getItem(dKey)) {
                    localStorage.setItem(dKey, "1");
                    const title = "Bhavya VIP Expiry Reminder";
                    const body = `${headline} Valid till ${endLabel}. Open Dashboard to claim packages or renew.`;
                    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
                        navigator.serviceWorker.ready.then(reg => {
                            reg.showNotification(title, { body, icon: "../image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg", tag: dKey, data: { url: "/patient_dashboard/patient_dashboard.html?focus=vip-packages#vipPackagesCard" } });
                        }).catch(() => {});
                    } else {
                        new Notification(title, { body });
                    }
                }
            } catch (e) {}
        }
    }

    function maybeScrollToVipCard() {
        if (!window.__bhvFocusVipPackagesPending) return;
        const card = document.getElementById("vipPackagesCard");
        if (!card) return;
        const isShown = window.getComputedStyle(card).display !== "none";
        if (!isShown) return;
        if (typeof switchTab === "function") {
            const ov = document.getElementById("overview");
            if (ov && !ov.classList.contains("active")) switchTab("overview");
        }
        window.__bhvFocusVipPackagesPending = false;
        const doScroll = () => {
            card.scrollIntoView({ behavior: "smooth", block: "start" });
            card.classList.remove("bhv-vip-focus-glow");
            void card.offsetWidth;
            card.classList.add("bhv-vip-focus-glow");
        };
        setTimeout(doScroll, 80);
        setTimeout(() => card.scrollIntoView({ behavior: "smooth", block: "start" }), 420);
        try {
            const cleanUrl = window.location.pathname + "#vipPackagesCard";
            window.history.replaceState({}, "", cleanUrl);
        } catch (e) {}
    }

    if (typeof renderVipPackagesSection === "function") {
        const _origRenderVip = renderVipPackagesSection;
        renderVipPackagesSection = function (patient, pName, pUserId) {
            const res = _origRenderVip.apply(this, arguments);
            try { updateVipExpiryBannerAndPush(patient); } catch (e) {}
            try { maybeScrollToVipCard(); } catch (e) {}
            return res;
        };
    }
})();


// =======================================================
// SYNC2: PATIENT DASHBOARD REFRESH-SAFE TABS + LIVE VIP_REQ
// =======================================================
(function initBhvDashSyncAndPersist() {
    const VALID_TABS = new Set(["overview", "bookings", "reports", "tickets", "wallet", "profile"]);
    let restoring = false;

    function getHashTab() {
        const h = String(window.location.hash || "").replace(/^#/, "").trim();
        if (h === "vipPackagesCard") return "overview";
        return VALID_TABS.has(h) ? h : "";
    }

    function saveDashTab(tabId) {
        if (!VALID_TABS.has(tabId)) return;
        try { sessionStorage.setItem("bhv_pd_active_tab", tabId); } catch (e) {}
        try {
            if (window.location.hash === "#vipPackagesCard" && tabId === "overview") return;
            const nextH = "#" + tabId;
            if (window.location.hash !== nextH) {
                history.replaceState(null, "", window.location.pathname + window.location.search + nextH);
            }
        } catch (e) {}
    }

    if (typeof window.switchTab === "function" && !window.switchTab.__bhvPersisted) {
        const _origSwitch = window.switchTab;
        window.switchTab = function (tabId, clickedEl) {
            const r = _origSwitch.apply(this, arguments);
            if (!restoring && VALID_TABS.has(tabId)) saveDashTab(tabId);
            return r;
        };
        window.switchTab.__bhvPersisted = true;
    }

    function restoreDashTab() {
        try {
            const sp = new URLSearchParams(window.location.search || "");
            if (sp.get("focus") === "vip-packages" || window.location.hash === "#vipPackagesCard") return;
            let target = getHashTab();
            if (!target) target = sessionStorage.getItem("bhv_pd_active_tab") || "";
            if (target && VALID_TABS.has(target) && typeof window.switchTab === "function") {
                restoring = true;
                try { window.switchTab(target); } finally { restoring = false; }
            }
        } catch (e) {}
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", restoreDashTab);
    else restoreDashTab();

    window.addEventListener("hashchange", () => {
        const ht = getHashTab();
        if (ht && typeof window.switchTab === "function") {
            restoring = true;
            try { window.switchTab(ht); } finally { restoring = false; }
        }
    });

    // Live 1-doc watch on vip_requests/{uid} (instant status toast, minimal reads)
    let wiredAuth = false;
    function wireLiveVipReq() {
        if (wiredAuth) return;
        if (typeof firebase === "undefined" || !firebase.auth || typeof db === "undefined" || !db) return;
        wiredAuth = true;
        firebase.auth().onAuthStateChanged((user) => {
            if (window.__bhvDashVipReqUnsub) { try { window.__bhvDashVipReqUnsub(); } catch (e) {} window.__bhvDashVipReqUnsub = null; }
            if (!user) {
                try { sessionStorage.removeItem("bhv_pd_active_tab"); } catch (e) {}
                return;
            }
            let lastVipSt = null;
            window.__bhvDashVipReqUnsub = db.collection("vip_requests").doc(user.uid).onSnapshot((snap) => {
                const nextSt = snap.exists ? String((snap.data() || {}).status || "").toLowerCase() : "";
                if (lastVipSt !== null && nextSt && nextSt !== lastVipSt && typeof showToast === "function") {
                    if (nextSt === "active") showToast("Your VIP Membership is now ACTIVE!", "success");
                    else if (nextSt === "rejected") showToast("VIP request not approved. Account updated to Basic plan.", "info");
                }
                lastVipSt = nextSt;
            }, () => {});
        });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(wireLiveVipReq, 200));
    else setTimeout(wireLiveVipReq, 200);
    setTimeout(wireLiveVipReq, 1200);
})();


// =======================================================
// BHAVYA PHASE 2: FIRST-TOUCH PERMANENT QR/LINK REFERRAL LOCK
// =======================================================
(function initBhvQrReferralBinding() {
    try {
        const params = new URLSearchParams(window.location.search || "");
        const raw = String(params.get("ref") || params.get("c") || params.get("partner") || "").trim().toUpperCase();
        if (/^[A-Z0-9_-]{3,24}$/.test(raw)) {
            localStorage.setItem("bhv_pending_ref_code", raw);
        }
    } catch (e) {}

    async function attemptBind(user, retryLeft) {
        let pending = "";
        try { pending = String(localStorage.getItem("bhv_pending_ref_code") || "").trim().toUpperCase(); } catch (e) {}
        if (!pending || !/^[A-Z0-9_-]{3,24}$/.test(pending) || !user) return;
        try {
            const token = await user.getIdToken();
            const r = await fetch("https://asia-south1-bhavya-care.cloudfunctions.net/walletOps", {
                method: "POST",
                headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
                body: JSON.stringify({ action: "bind_referral_on_login", code: pending }),
                cache: "no-store"
            });
            const data = await r.json().catch(() => ({}));
            if (r.status === 404 && retryLeft > 0) {
                setTimeout(() => attemptBind(user, retryLeft - 1), 3000);
                return;
            }
            if (r.ok && (data.bound === true || ["ALREADY_LOCKED", "EXISTING_PATIENT", "SELF_REFERRAL", "INVALID_CODE", "CODE_INACTIVE"].includes(data.reason))) {
                try { localStorage.removeItem("bhv_pending_ref_code"); } catch (e) {}
            }
        } catch (e) {}
    }

    if (typeof firebase !== "undefined" && firebase.auth) {
        firebase.auth().onAuthStateChanged((user) => {
            if (user) setTimeout(() => attemptBind(user, 2), 1400);
        });
    }
})();


// =======================================================
// DASHBOARD MINI LIVE QR CODE RENDERER (FIXED + AUTO-RETRY) & JOINED MEMBERS
// =======================================================
(function () {
    let fetchInFlight = false;
    let lastRenderedCode = "";
    const WALLET_OPS_ENDPOINT = "https://asia-south1-bhavya-care.cloudfunctions.net/walletOps";

    function drawMiniQr(code, retryCount) {
        const clean = String(code || "").trim().toUpperCase();
        if (!clean) return;
        const lbl = document.getElementById("dashMiniQrCodeLbl");
        if (lbl) lbl.innerText = clean;
        if (clean === lastRenderedCode && document.getElementById("dashMiniQrFallback")?.style.display === "none") return;

        const canvas = document.getElementById("dashMiniQrCanvas");
        const fb = document.getElementById("dashMiniQrFallback");
        if (!canvas) return;

        if (typeof window.qrcode !== "function") {
            if ((retryCount || 0) === 1 && !window.__bhvQrCdnFallbackLoaded) {
                window.__bhvQrCdnFallbackLoaded = true;
                const s = document.createElement("script");
                s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
                s.async = true;
                s.onload = () => drawMiniQr(clean, 0);
                document.head.appendChild(s);
            }
            if ((retryCount || 0) < 6) {
                setTimeout(() => drawMiniQr(clean, (retryCount || 0) + 1), 650);
            } else if (fb) {
                fb.style.display = "flex";
                fb.innerText = "Open QR";
            }
            return;
        }
        try {
            const url = "https://bhavyadiagnostics.com/r/?c=" + encodeURIComponent(clean);
            const qr = window.qrcode(0, "M");
            qr.addData(url);
            qr.make();
            const count = qr.getModuleCount();
            const size = canvas.width;
            const pad = 4;
            const inner = size - pad * 2;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, size, size);
            const cell = inner / count;
            ctx.fillStyle = "#0f172a";
            for (let r = 0; r < count; r++) {
                for (let c = 0; c < count; c++) {
                    if (qr.isDark(r, c)) {
                        ctx.fillRect(Math.floor(pad + c * cell), Math.floor(pad + r * cell), Math.ceil(cell), Math.ceil(cell));
                    }
                }
            }
            if (fb) fb.style.display = "none";
            lastRenderedCode = clean;
        } catch (e) {
            if (fb) { fb.style.display = "flex"; fb.innerText = "Open QR"; }
        }
    }

    window.__bhvRenderDashMiniQr = async function (user, patient, forceRetry) {
        const lbl = document.getElementById("dashMiniQrCodeLbl");
        const fb = document.getElementById("dashMiniQrFallback");
        const existing = String((patient && patient.qr_referral_code) || "").trim().toUpperCase();
        if (!forceRetry && /^[A-Z0-9_-]{3,24}$/.test(existing)) {
            drawMiniQr(existing, 0);
            return;
        }
        const activeUser = user || ((typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null);
        if (!activeUser || fetchInFlight) return;
        fetchInFlight = true;
        try {
            const token = await activeUser.getIdToken();
            const res = await fetch(WALLET_OPS_ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
                body: JSON.stringify({ action: "get_or_create_referral_code" }),
                cache: "no-store"
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data && data.ok && data.code) {
                if (patient && typeof patient === "object") patient.qr_referral_code = data.code;
                drawMiniQr(data.code, 0);
            } else {
                if (lbl && (lbl.innerText === "Loading..." || forceRetry)) lbl.innerText = "Tap Retry QR";
                if (fb) {
                    fb.style.display = "flex";
                    fb.innerText = "Retry QR";
                    fb.style.cursor = "pointer";
                    fb.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); window.__bhvRenderDashMiniQr(activeUser, patient, true); };
                }
            }
        } catch (e) {
            if (lbl && (lbl.innerText === "Loading..." || forceRetry)) lbl.innerText = "Tap Retry QR";
            if (fb) {
                fb.style.display = "flex";
                fb.innerText = "Retry QR";
                fb.style.cursor = "pointer";
                fb.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); window.__bhvRenderDashMiniQr(activeUser, patient, true); };
            }
        } finally {
            fetchInFlight = false;
        }
    };

    window.__bhvRenderDashMiniQr = async function (user, patient) {
        const existing = String((patient && patient.qr_referral_code) || "").trim().toUpperCase();
        if (/^[A-Z0-9_-]{3,24}$/.test(existing)) {
            drawMiniQr(existing, 0);
            return;
        }
        if (!user || fetchInFlight) return;
        fetchInFlight = true;
        try {
            const token = await user.getIdToken();
            const res = await fetch(WALLET_OPS_ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
                body: JSON.stringify({ action: "get_or_create_referral_code" }),
                cache: "no-store"
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data && data.ok && data.code) {
                drawMiniQr(data.code, 0);
            } else {
                const lbl = document.getElementById("dashMiniQrCodeLbl");
                const fb = document.getElementById("dashMiniQrFallback");
                if (lbl && lbl.innerText === "Loading...") lbl.innerText = "Tap Open Poster";
                if (fb) fb.innerText = "Open QR";
            }
        } catch (e) {
            const lbl = document.getElementById("dashMiniQrCodeLbl");
            const fb = document.getElementById("dashMiniQrFallback");
            if (lbl && lbl.innerText === "Loading...") lbl.innerText = "Tap Open Poster";
            if (fb) fb.innerText = "Open QR";
        } finally {
            fetchInFlight = false;
        }
    };

    window.openDashJoinedMembersModal = async function () {
        const modal = document.getElementById("dashJoinedMembersModal");
        const body = document.getElementById("dashJoinedMembersBody");
        if (!modal || !body) return;
        modal.style.display = "flex";
        body.innerHTML = '<div style="text-align:center; padding:26px; color:#64748b; font-weight:700;">Loading your joined members...</div>';

        const user = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
        if (!user) {
            body.innerHTML = '<div style="color:#b91c1c; font-weight:700; text-align:center; padding:20px;">Please login first.</div>';
            return;
        }
        try {
            const token = await user.getIdToken();
            const res = await fetch(WALLET_OPS_ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
                body: JSON.stringify({ action: "get_joined_members" }),
                cache: "no-store"
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) throw new Error(data.message || data.error || "Could not load joined members.");

            const list = Array.isArray(data.members) ? data.members : [];
            if (list.length === 0) {
                body.innerHTML = `<div style="text-align:center; padding:26px 14px;">
                    <div style="font-size:34px; color:#94a3b8; margin-bottom:8px;"><i class="fas fa-user-friends"></i></div>
                    <div style="font-weight:800; color:#0f172a; margin-bottom:5px;">No Joined Members Yet</div>
                    <div style="font-size:12.5px; color:#64748b; margin-bottom:14px;">Share your QR Poster Card or Invite Link. Every new patient who joins via your link will appear here.</div>
                    <a href="../referral/share.html" style="display:inline-flex; align-items:center; gap:6px; background:#0056b3; color:#fff; padding:9px 16px; border-radius:10px; text-decoration:none; font-weight:800; font-size:12.5px;"><i class="fas fa-qrcode"></i> Open QR Poster</a>
                </div>`;
                return;
            }

            const fmt = (ms) => ms ? new Date(ms).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-";
            const esc = (s) => String(s || "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
            const rows = list.map((m) => {
                const statusBadge = m.isActiveWindow
                    ? `<span style="background:#dcfce7; color:#166534; padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:800;">Active • ${m.daysLeft}d left</span>`
                    : `<span style="background:#f1f5f9; color:#64748b; padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:800;">1-Yr Expired</span>`;
                return `<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border:1px solid #e2e8f0; border-radius:12px; margin-bottom:8px; background:#f8fafc;">
                    <div>
                        <div style="font-weight:800; color:#0f172a; font-size:13.5px;">${esc(m.name)}</div>
                        <div style="font-size:11.5px; color:#64748b; margin-top:2px;">Joined: ${fmt(m.joinedAtMs)} &bull; Eligible Orders: <b>${m.ordersCount}</b></div>
                        <div style="margin-top:4px;">${statusBadge}</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-size:15px; font-weight:900; color:#059669;">₹${Number(m.earnedInr || 0).toLocaleString("en-IN")}</div>
                        <div style="font-size:10.5px; color:#64748b; font-weight:700;">Earned</div>
                    </div>
                </div>`;
            }).join("");

            body.innerHTML = `<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px;">
                <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:10px; padding:9px 11px;">
                    <div style="font-size:10.5px; color:#1e40af; font-weight:800;">TOTAL JOINED</div>
                    <div style="font-size:19px; font-weight:900; color:#0f172a;">${list.length}</div>
                </div>
                <div style="background:#ecfdf5; border:1px solid #a7f3d0; border-radius:10px; padding:9px 11px;">
                    <div style="font-size:10.5px; color:#065f46; font-weight:800;">TOTAL COMMISSION</div>
                    <div style="font-size:19px; font-weight:900; color:#059669;">₹${Number(data.totalEarned || 0).toLocaleString("en-IN")}</div>
                </div>
            </div>` + rows;
        } catch (err) {
            body.innerHTML = `<div style="color:#b91c1c; font-weight:700; text-align:center; padding:20px;">${err.message || "Error loading joined members."}</div>`;
        }
    };

    // Safety trigger if auth is already ready right after script loads
    if (typeof firebase !== "undefined" && firebase.auth) {
        firebase.auth().onAuthStateChanged((u) => {
            if (u) setTimeout(() => {
                if (!lastRenderedCode) window.__bhvRenderDashMiniQr(u, window.__bhvDashPatientDoc || {});
            }, 1200);
        });
    }
})();


// =======================================================
// BATCH 2: PARTNER MILESTONE REWARDS UI (WALLET TAB)
// =======================================================
let bhvPartnerRewardsState = null;

window.loadPartnerMilestoneRewards = async function (showSpin = false) {
    const box = document.getElementById("partnerMilestoneRewardsBox");
    const strip = document.getElementById("partnerRewardsBannerStrip");
    const grid = document.getElementById("partnerRewardsGrid");
    if (!box || !strip || !grid) return;

    const user = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
    if (!user) return;

    if (showSpin) {
        grid.innerHTML = `<div style="font-size:12.5px;color:#475569;padding:8px;"><i class="fas fa-spinner fa-spin"></i> Checking partner status...</div>`;
    }
    try {
        const res = await bhavyaCallWalletOps({ action: "get_partner_rewards_status" });
        bhvPartnerRewardsState = res;
        if (!res.enabled) {
            box.style.display = "none";
            return;
        }
        box.style.display = "block";
        const p = res.partner || {};
        const kycSt = String(p.kyc_status || "").toLowerCase().trim();
        const isPartnerAppliedOrApproved = p.kyc_approved === true || kycSt === "pending";
        const titleSpan = box.querySelector(".section-title span");

        if (!isPartnerAppliedOrApproved) {
            if (titleSpan) titleSpan.innerHTML = `<i class="fas fa-handshake" style="color:#d97706;"></i> Withdrawal &amp; Commission Partner Program`;
            strip.className = "";
            strip.innerHTML = "";
            grid.innerHTML = `
                <div class="pmr-promo-card">
                    <h4><i class="fas fa-crown"></i> Become a Bhavya Diagnostics Withdrawal &amp; Commission Partner</h4>
                    <p>Turn your network into a steady monthly income while helping friends, family, and customers save on trusted NABL-accredited lab tests.</p>
                    <ul class="pmr-promo-list">
                        <li><strong>Earn Direct Cash Commission:</strong> Receive withdrawable commission directly in your wallet on eligible bookings and VIP memberships made through your referral link or QR standee.</li>
                        <li><strong>Direct UPI Payouts:</strong> Transfer your earned commission straight to your verified UPI ID anytime once you meet the minimum withdrawal limit.</li>
                        <li><strong>Unlock Exclusive Partner Milestone Gifts:</strong> Get access to complimentary health packages and free 6-month VIP plans as your referrals grow <em>(unlocked after KYC &amp; Banner verification)</em>.</li>
                        <li><strong>100% Transparent Tracking:</strong> Monitor joined members, referral earnings, and payout history live from your dashboard.</li>
                    </ul>
                    <a href="../withdraw.html" class="pmr-promo-cta">
                        <i class="fas fa-user-check"></i> Apply for Partner KYC &rarr;
                    </a>
                </div>`;
            return;
        }

        if (titleSpan) titleSpan.innerHTML = `<i class="fas fa-gift" style="color:#d97706;"></i> Partner Milestone Free Rewards`;
        if (!Array.isArray(res.rewards) || res.rewards.length === 0) {
            box.style.display = "none";
            return;
        }

        const modeLabel = p.gift_collection_mode === "home_approved"
            ? "🏠 Free Home Collection Approved"
            : "🏥 Center Visit Only (Main Jhajjar Road, Bahadurgarh)";

        if (!p.kyc_approved) {
            strip.className = "pmr-banner-strip pmr-strip-wait";
            strip.innerHTML = `<strong><i class="fas fa-hourglass-half"></i> Withdrawal KYC Under Review:</strong> Your partner application is currently under review by our verification team. Once your KYC and shop Banner/QR standee are verified, your FREE milestone health packages below will unlock.`;
        } else if (!p.banner_verified) {
            strip.className = "pmr-banner-strip pmr-strip-wait";
            strip.innerHTML = `<strong><i class="fas fa-hourglass-half"></i> KYC Approved! Banner Verification Pending:</strong> Please send a photo of your installed Banner / QR Standee on WhatsApp (+91 89501 12467). Once verified by our team, your Starter Gift will unlock and your Home/Center collection mode will be confirmed. <span style="display:inline-block;margin-left:4px;"><strong>Paid Referrals:</strong> ${Number(p.qualified_paid_referrals || 0)}</span>`;
        } else {
            strip.className = "pmr-banner-strip pmr-strip-ok";
            strip.innerHTML = `<strong><i class="fas fa-check-circle"></i> Banner Verified!</strong> &bull; <strong>Gift Collection Rule:</strong> ${modeLabel} &bull; <strong>Paid Referrals:</strong> ${Number(p.qualified_paid_referrals || 0)}${p.banner_admin_note ? `<div style="margin-top:4px;font-size:11.5px;color:#047857;"><b>Official Note:</b> ${escapeHtml(p.banner_admin_note)}</div>` : ""}`;
        }

        grid.innerHTML = res.rewards.map(r => {
            const isOpen = r.state === "unlocked";
            const isDone = r.state === "claimed";
            const cls = isOpen ? "is-unlocked" : (isDone ? "is-claimed" : "is-locked");
            const badge = isOpen
                ? `<span class="pmr-badge pmr-b-open"><i class="fas fa-unlock"></i> UNLOCKED • ₹0</span>`
                : (isDone ? `<span class="pmr-badge pmr-b-done"><i class="fas fa-check"></i> CLAIMED</span>` : `<span class="pmr-badge pmr-b-lock"><i class="fas fa-lock"></i> LOCKED</span>`);

            let progHtml = "";
            if (r.unlock_type === "referral_count" && r.target_count > 0) {
                const pct = Math.min(100, Math.round((Number(r.qualified_count || 0) / Number(r.target_count)) * 100));
                progHtml = `<div class="pmr-prog-track"><div class="pmr-prog-fill" style="width:${pct}%;"></div></div>`;
            }

            const mrpBadge = r.linked_service_mrp > 0 ? `<span style="text-decoration:line-through;color:#94a3b8;font-size:11px;margin-left:4px;">₹${r.linked_service_mrp}</span> <strong style="color:#059669;">FREE</strong>` : `<strong style="color:#059669;">FREE</strong>`;
            const btnHtml = isOpen
                ? `<button type="button" class="pmr-claim-btn" onclick="openPartnerRewardClaimModal('${escapeHtml(r.reward_id)}')"><i class="fas fa-gift"></i> Claim Free Reward →</button>`
                : (isDone
                    ? `<button type="button" class="pmr-claim-btn" disabled><i class="fas fa-check-circle"></i> ${escapeHtml(r.lock_reason || "Claimed")}</button>`
                    : `<button type="button" class="pmr-claim-btn" disabled><i class="fas fa-lock"></i> Locked</button>`);

            return `<div class="pmr-card ${cls}">
                <div>
                    <div class="pmr-top">
                        <div class="pmr-title">${escapeHtml(r.title)}</div>
                        ${badge}
                    </div>
                    <div class="pmr-pkg">${escapeHtml(r.linked_service_name || r.linked_service_id)} ${mrpBadge}</div>
                    ${progHtml}
                    <div class="pmr-reason">${escapeHtml(r.lock_reason || "")}</div>
                </div>
                ${btnHtml}
            </div>`;
        }).join("");
    } catch (err) {
        console.warn("Partner rewards load:", err.message);
    }
};

window.togglePmrAddressField = function () {
    const sel = document.getElementById("pmrClaimFulfillment");
    const wrap = document.getElementById("pmrHomeAddrWrap");
    if (wrap) wrap.style.display = (sel && sel.value === "home") ? "block" : "none";
};

window.openPartnerRewardClaimModal = function (rewardId) {
    if (!bhvPartnerRewardsState) return;
    const r = (bhvPartnerRewardsState.rewards || []).find(x => x.reward_id === rewardId);
    const p = bhvPartnerRewardsState.partner || {};
    if (!r) return;

    document.getElementById("pmrClaimRewardId").value = r.reward_id;
    document.getElementById("pmrClaimRewardKind").value = r.reward_kind;

    const isPkg = r.reward_kind === "service_package";
    const pkgWrap = document.getElementById("pmrPkgFieldsWrap");
    if (pkgWrap) pkgWrap.style.display = isPkg ? "block" : "none";

    const homeAllowed = p.gift_collection_mode === "home_approved";
    const modeMsg = homeAllowed
        ? "🏠 <b>Home Collection Approved</b> (You can choose Home or Center Visit)"
        : "🏥 <b>Center Visit Only</b> (Verified Mode — visit Main Jhajjar Road, Bahadurgarh)";

    document.getElementById("pmrModalSummary").innerHTML =
        `<strong>${escapeHtml(r.title)}</strong><br>` +
        `Package: <b>${escapeHtml(r.linked_service_name)}</b> (<b>₹0 FREE</b>)<br>` +
        (isPkg ? `${modeMsg}${p.banner_admin_note ? `<br><i>Official Note: ${escapeHtml(p.banner_admin_note)}</i>` : ""}` : "Our team will verify your members and activate your FREE 6-Month VIP Plan.");

    const nameEl = document.getElementById("pmrClaimName");
    if (nameEl) nameEl.value = p.name || localStorage.getItem("bhavya_name") || "";

    const sel = document.getElementById("pmrClaimFulfillment");
    if (sel) {
        const homeOpt = sel.querySelector('option[value="home"]');
        if (homeOpt) {
            homeOpt.disabled = !homeAllowed;
            homeOpt.text = homeAllowed ? "🏠 Free Home Collection (Approved)" : "🏠 Home Collection (Not Enabled — Center Only)";
        }
        sel.value = homeAllowed ? "home" : "center";
        togglePmrAddressField();
    }

    const addrEl = document.getElementById("pmrClaimAddress");
    if (addrEl && !addrEl.value && Array.isArray(dashSavedAddresses) && dashSavedAddresses.length > 0) {
        const a0 = dashSavedAddresses[0];
        addrEl.value = [a0.address_line || a0.address || "", a0.area || "", a0.city || "Bahadurgarh", a0.pincode || ""].filter(Boolean).join(", ");
    }

    const dateEl = document.getElementById("pmrClaimDate");
    if (dateEl) {
        const t = new Date();
        const ymd = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
        dateEl.min = ymd;
        dateEl.value = ymd;
    }

    const modal = document.getElementById("partnerRewardClaimModal");
    if (modal) modal.classList.add("active");
};

window.closePartnerRewardClaimModal = function () {
    const modal = document.getElementById("partnerRewardClaimModal");
    if (modal) modal.classList.remove("active");
};

window.submitPartnerRewardClaim = async function () {
    const rewardId = String(document.getElementById("pmrClaimRewardId")?.value || "").trim();
    const rewardKind = String(document.getElementById("pmrClaimRewardKind")?.value || "service_package");
    const fulfillment = String(document.getElementById("pmrClaimFulfillment")?.value || "center");
    const collectionDate = String(document.getElementById("pmrClaimDate")?.value || "").trim();
    const collectionTime = String(document.getElementById("pmrClaimTime")?.value || "08:00 AM - 09:00 AM");
    const memberName = String(document.getElementById("pmrClaimName")?.value || "").trim();
    const address = String(document.getElementById("pmrClaimAddress")?.value || "").trim();
    const btn = document.getElementById("btnSubmitPmrClaim");

    if (rewardKind === "service_package") {
        if (!memberName) return showToast("Please enter Patient Name.", "error");
        if (!collectionDate) return showToast("Please select a collection date.", "error");
        if (fulfillment === "home" && !address) return showToast("Please enter your home collection address.", "error");
    }

    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing ₹0 Claim...'; }
    try {
        const res = await bhavyaCallWalletOps({
            action: "claim_partner_reward",
            rewardId,
            fulfillment,
            collectionDate,
            collectionTime,
            memberName,
            address
        });
        closePartnerRewardClaimModal();
        if (res.kind === "service_package") {
            showToast(`FREE Booking Confirmed! Order #${res.orderId}`, "success");
        } else {
            showToast("FREE VIP Reward Claimed! Our team will verify and activate it shortly.", "success");
        }
        loadPartnerMilestoneRewards(true);
    } catch (err) {
        showToast(err.message || "Could not claim reward.", "error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check-circle"></i> Confirm ₹0 Free Claim'; }
    }
};

// Auto-load Partner Milestone Rewards after login & on Wallet tab switch
(function bindPartnerRewardsAutoLoad() {
    if (typeof firebase !== "undefined" && firebase.auth) {
        firebase.auth().onAuthStateChanged((user) => {
            if (user) setTimeout(() => loadPartnerMilestoneRewards(false), 650);
        });
    }
    const origSwitch = window.switchTab || (typeof switchTab === "function" ? switchTab : null);
    if (typeof origSwitch === "function") {
        window.switchTab = function (tabId, clickedEl) {
            origSwitch(tabId, clickedEl);
            if (tabId === "wallet") loadPartnerMilestoneRewards(false);
        };
    }
})();


// --- DASHBOARD SEARCH POPUP OVERLAY ---

(function () {
    function syncBhvVv() {
        var vv = window.visualViewport;
        var h = vv ? Math.round(vv.height) : window.innerHeight;
        var t = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
        if (h > 160) {
            document.documentElement.style.setProperty('--bhv-vv-h', h + 'px');
            document.documentElement.style.setProperty('--bhv-vv-top', t + 'px');
        }
    }
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', syncBhvVv);
        window.visualViewport.addEventListener('scroll', syncBhvVv);
    }
    window.addEventListener('resize', syncBhvVv);
    syncBhvVv();
})();

window.__bhvLastDashCloseAt = 0;
window.openDashSearchOverlay = function () {
    if (Date.now() - window.__bhvLastDashCloseAt < 350) return;
    const ov = document.getElementById("dashSearchOverlay");
    const mainInp = document.getElementById("globalTestSearch");
    const ovInp = document.getElementById("dashOverlaySearchInput");
    if (!ov || !ovInp) return;
    ovInp.value = mainInp ? mainInp.value : "";
    const drop = document.getElementById("dashSearchResults");
    if (drop) drop.style.display = "none";
    ov.classList.add("active");
    try { ovInp.focus(); } catch (e) {}
    if (typeof handleDashLiveSearch === "function") handleDashLiveSearch();
    setTimeout(() => { try { ovInp.focus(); } catch (e) {} }, 30);
};
window.closeDashSearchOverlay = function () {
    window.__bhvLastDashCloseAt = Date.now();
    const ov = document.getElementById("dashSearchOverlay");
    if (ov) ov.classList.remove("active");
    document.body.style.overflow = "";
    const mainInp = document.getElementById("globalTestSearch");
    if (mainInp) mainInp.blur();
};
document.addEventListener("DOMContentLoaded", () => {
    const inp = document.getElementById("globalTestSearch");
    if (inp) {
        inp.addEventListener("focus", () => window.openDashSearchOverlay());
        inp.addEventListener("click", () => window.openDashSearchOverlay());
    }
    if (typeof window.executeGlobalSearch === "function") {
        window.executeGlobalSearch = () => { window.openDashSearchOverlay(); handleDashLiveSearch(); };
    }
});
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        const ov = document.getElementById("dashSearchOverlay");
        if (ov && ov.classList.contains("active")) window.closeDashSearchOverlay();
    }
});


window.goToBookingPortalFromSearch = function () {
    const ovInp = document.getElementById("dashOverlaySearchInput");
    const mainInp = document.getElementById("globalTestSearch");
    const q = String((ovInp && ovInp.value) || (mainInp && mainInp.value) || "").trim();
    if (typeof window.closeDashSearchOverlay === "function") window.closeDashSearchOverlay();
    window.location.href = q ? ("../booking/booking.html?search=" + encodeURIComponent(q)) : "../booking/booking.html";
};


// Unified Address Cache Sync (Patient Dashboard)
(function initDashUnifiedAddrSync() {
    if (typeof window.openDashAddressForm === "function" && !window.openDashAddressForm.__bhvAddrFillHook) {
        const orig = window.openDashAddressForm;
        window.openDashAddressForm = function (addrObj) {
            const r = orig.apply(this, arguments);
            if (!addrObj && typeof window.bhvReadCachedUnifiedAddress === "function") {
                const src = (typeof currentPatientDoc !== "undefined" && currentPatientDoc) ? window.bhvNormalizeUnifiedAddress(currentPatientDoc) : window.bhvReadCachedUnifiedAddress();
                const cached = window.bhvReadCachedUnifiedAddress();
                const setIf = (id, v) => { const el = document.getElementById(id); if (el && !el.value.trim() && v) el.value = v; };
                setIf("dashAddrPincode", src.pincode || cached.pincode);
                setIf("dashAddrArea", src.area || cached.area);
                setIf("dashAddrCity", src.city || cached.city);
                setIf("dashAddrLine", src.address_line || cached.address_line);
            }
            return r;
        };
        window.openDashAddressForm.__bhvAddrFillHook = true;
    }
    const origRender = window.renderDashProfileMembersAndAddresses;
    if (typeof origRender === "function" && !origRender.__bhvAddrCacheHook) {
        window.renderDashProfileMembersAndAddresses = function () {
            const r = origRender.apply(this, arguments);
            try {
                if (typeof dashSavedAddresses !== "undefined" && dashSavedAddresses[0] && typeof window.bhvCacheUnifiedAddress === "function") {
                    window.bhvCacheUnifiedAddress({ saved_addresses: dashSavedAddresses });
                }
            } catch (e) {}
            return r;
        };
        window.renderDashProfileMembersAndAddresses.__bhvAddrCacheHook = true;
    }
})();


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
            bhvSetUnifiedCampDismissed(dashLiveCampData, false);
        }
    } catch (e) {}
}

if (!window.__bhvDashCampAutoTimer) {
    window.__bhvDashCampAutoTimer = setInterval(() => {
        try {
            if (typeof dashLiveCampData !== "undefined" && dashLiveCampData && dashLiveCampData.active === true && typeof renderDashCampCardUI === "function") {
                renderDashCampCardUI(dashLiveCampData);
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

function syncDashCampMapBtn(campData) {
    const sub = document.getElementById("dashCampSub");
    const mapUrl = bhvGetCampMapUrl(campData);
    let link = document.getElementById("dashCampMapLinkBtn");
    if (!mapUrl || !sub) {
        if (link) link.style.display = "none";
        return;
    }
    if (!link) {
        link = document.createElement("a");
        link.id = "dashCampMapLinkBtn";
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.style.cssText = "display:inline-flex; align-items:center; gap:5px; margin-top:7px; background:#ffffff; color:#065f46; border:1px solid #34d399; padding:5px 10px; border-radius:8px; font-size:11.5px; font-weight:800; text-decoration:none;";
        sub.insertAdjacentElement("afterend", link);
    }
    link.href = mapUrl;
    link.innerHTML = '<i class="fas fa-map-marker-alt" style="color:#059669;"></i> Open Camp Location in Google Maps ↗';
    link.style.display = "inline-flex";
}
