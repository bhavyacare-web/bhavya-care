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
try {
    if (typeof firebase !== "undefined") {
        if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
        if (typeof firebase.firestore === "function") db = firebase.firestore();
    }
} catch (e) {
    console.error("Init error:", e);
}

const GAS_URL = "https://script.google.com/macros/s/AKfycbwIxSjlD6oVAGi4InT6Lb8RPg6NWrl7vpptoYrEG5HKPzPaadUp_0pVnN_1OZfJ7X_r/exec";
const VIP_REFERRAL_SELF_REWARD = 100;
const VIP_REFERRAL_REFERRER_REWARD = 100;
const VIP_VALIDITY_MONTHS = 6;
const CAMP_DEFAULT_EXTRA_MEMBER_PRICE = 1600;
const ADD_ACTIVE_VIP_MEMBER_DEFAULT_PRICE = 1800;
const VIP_MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MAX_EXTRA_MEMBERS = 8; // Base 2 + 8 Extra = Up to 10 Family Members

// State
let currentUser = null;
let currentPatient = null;
let sheetRules = {};
let campConfig = { active: false, area_name: "", camp_date: "", vip_1_price: 0, vip_2_price: 0, vip_extra_member_price: CAMP_DEFAULT_EXTRA_MEMBER_PRICE };
let isCampVipMode = false;
let shouldAutoOpenAddMember = false;
let hasTriggeredAutoExpiry = false;

let regularPrice1 = 2000;
let regularPrice2 = 3600;
let regularExtraMemberPrice = ADD_ACTIVE_VIP_MEMBER_DEFAULT_PRICE;

let selectedBasePlan = 1; // 1 or 2
let extraMemberCount = 0; // 0, 1, 2... (3rd member onwards)
let vipMembersDraft = [{ name: "", dob: "", gender: "" }];

let selectedPayMode = "online_cashfree";
let isPincodeVerified = false;
let isPincodeHomeEligible = true;
let vipCenterVisitConfirmed = false;
let vipGeoData = { lat: "", lng: "", map_link: "" };

let appliedPromo = null;    // { code, discount_type, discount_value, min_order }
let appliedReferral = null; // { code, referrer_uid, referrer_user_id }
let uploadedScreenshotBase64 = "";

// Add New Member to Active VIP State
let addMemberPayMode = "online_cashfree";
let addMemberScreenshotBase64 = "";
let unsubAddMemberReqs = null;

function showMsg(msg, title) {
    if (typeof window.bhavyaAlert === "function") return window.bhavyaAlert(msg, title);
    alert(msg);
    return Promise.resolve();
}

function escapeHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function calcAgeFromDob(dobStr) {
    if (typeof window.bhavyaCalcAgeFromDob === "function") {
        return window.bhavyaCalcAgeFromDob(dobStr);
    }
    if (!dobStr) return "";
    const dob = new Date(dobStr);
    if (isNaN(dob.getTime())) return "";
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const m = today.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
    return (age >= 0 && age <= 120) ? age : "";
}

function parseVipExpiryMillis(vd) {
    if (!vd || typeof vd !== "object") return 0;
    const explicitMs = Number(vd.end_timestamp_ms || 0);
    if (explicitMs > 0) return explicitMs;

    const raw = String(vd.end_date || vd.vip_end_date || "").trim();
    if (!raw || /^(active|pending|n\/a|-|1 year|6 months)$/i.test(raw)) return 0;

    // YYYY-MM-DD
    let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999).getTime();

    // DD-MM-YYYY or DD/MM/YYYY
    m = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 23, 59, 59, 999).getTime();

    // Fallback readable date like "07 Jun 2027"
    const parsed = Date.parse(raw);
    if (!isNaN(parsed)) {
        const d = new Date(parsed);
        d.setHours(23, 59, 59, 999);
        return d.getTime();
    }
    return 0;
}

function getTotalSelectedMembers() {
    return selectedBasePlan + extraMemberCount;
}

function isCampVipActiveNow() {
    if (!isCampVipMode || !bhvIsCampLiveNow(campConfig)) return false;
    return Number(campConfig.vip_1_price || 0) > 0 || Number(campConfig.vip_2_price || 0) > 0;
}

function getActiveExtraMemberPrice() {
    if (isCampVipActiveNow()) {
        const customCampExtra = Number(campConfig.vip_extra_member_price || 0);
        return customCampExtra > 0 ? customCampExtra : CAMP_DEFAULT_EXTRA_MEMBER_PRICE;
    }
    return regularExtraMemberPrice;
}

function getAddActiveMemberPrice() {
    return regularExtraMemberPrice > 0 ? regularExtraMemberPrice : ADD_ACTIVE_VIP_MEMBER_DEFAULT_PRICE;
}

function generateCustomUserId(name, mobile) {
    const cleanName = String(name || "USR").replace(/[^a-zA-Z]/g, "").toUpperCase();
    const prefix = (cleanName + "XXX").slice(0, 3);
    const digits = String(mobile || "").replace(/\D/g, "").slice(-4) || Math.floor(1000 + Math.random() * 9000);
    return prefix + digits;
}

function syncPublicReferralCode() { /* Legacy referral disabled */ }

async function sendAutoEmail({ to, subject, html }) {
    if (!db || !to) return;
    const recipients = (Array.isArray(to) ? to : [to]).filter(e => e && String(e).includes("@"));
    if (recipients.length === 0) return;

    return db.collection("mail").add({
        from: "Bhavya Diagnostics <contact@bhavyadiagnostics.com>",
        replyTo: "contact@bhavyadiagnostics.com",
        to: recipients,
        message: { subject: subject, html: html }
    }).catch(err => console.error("Email trigger error:", err));
}

function queuePushNotification({ uid = "", mobile = "", title, body, url = "/patient_dashboard/patient_dashboard.html", type = "vip" }) {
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

function compressImageFile(file, maxW = 700) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (ev) => {
            const img = new Image();
            img.src = ev.target.result;
            img.onload = () => {
                const canvas = document.createElement("canvas");
                const scale = img.width > maxW ? (maxW / img.width) : 1;
                canvas.width = img.width * scale;
                canvas.height = img.height * scale;
                canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL("image/jpeg", 0.68));
            };
            img.onerror = reject;
        };
        reader.onerror = reject;
    });
}

// =======================================================
// 2. INITIALIZATION & AUTH CHECK (STRICT ?mode=camp ONLY)
// =======================================================
document.addEventListener("DOMContentLoaded", () => {
    const urlParams = new URLSearchParams(window.location.search);
    const modeParam = String(urlParams.get("mode") || "").toLowerCase();
    const actionParam = String(urlParams.get("action") || "").toLowerCase();

    // STRICT FIX: Only apply Camp VIP rates when explicitly opened with ?mode=camp
    if (modeParam === "camp") {
        isCampVipMode = true;
    } else {
        isCampVipMode = false;
        try { sessionStorage.removeItem("bhavya_vip_camp_mode"); } catch (e) {}
    }

    if (actionParam === "add_member") {
        shouldAutoOpenAddMember = true;
    }

    initAddVipDobDropdowns();
    renderVipMembersFields();
    bindScreenshotInputs();
    startLiveCampVipListener();
    fetchVipRulesFromSheet();
    initVipAuth();
});

function initVipAuth() {
    if (typeof firebase === "undefined" || !firebase.auth) return;

    firebase.auth().onAuthStateChanged((user) => {
        if (!user) {
            showMsg("Please login with your mobile number first to apply for Bhavya VIP Membership.", "Login Required")
                .then(() => window.location.replace("../index.html"));
            return;
        }
        currentUser = user;
        startPatientAndRequestListeners(user);
    });
}

async function autoExpireVipIfPastEndDate(user, patient) {
    if (!db || !user || !patient || hasTriggeredAutoExpiry) return false;
    const plan = String(patient.current_plan_status || patient.plan || "basic").toLowerCase().trim();
    if (plan !== "vip") return false;

    const expMs = parseVipExpiryMillis(patient.vip_details);
    if (!expMs || Date.now() <= expMs) return false;

    hasTriggeredAutoExpiry = true;
    try {
        const unlockedMembers = Array.isArray(patient.saved_members)
            ? patient.saved_members.map(m => ({ ...m, is_vip_member: false, vip_locked: false }))
            : [];

        const updatedVipDetails = {
            ...(patient.vip_details || {}),
            vip_status: "expired"
        };

        const expiryMsg = `Your 6-month Bhavya VIP Membership expired on ${patient.vip_details?.end_date || "expiry date"} and your account has been automatically converted to Basic. Renew anytime below!`;

        await db.collection("patients").doc(user.uid).set({
            current_plan_status: "basic",
            plan: "basic",
            isVip: false,
            vipMembers: [],
            saved_members: unlockedMembers,
            vip_details: updatedVipDetails,
            vip_expiry_notice: expiryMsg,
            vip_expired_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        localStorage.setItem("bhavya_plan_cache", "basic");

        queuePushNotification({
            uid: user.uid,
            mobile: patient.mobile || patient.mobile_number || user.phoneNumber || "",
            title: "VIP Membership Expired — Converted to Basic",
            body: "Your 6-month Bhavya VIP Membership has expired. Your account is now on Basic plan. Renew anytime for up to 50% OFF!",
            url: "/vip/vip_member.html",
            type: "vip_expired"
        });

        return true;
    } catch (err) {
        console.error("Auto-expiry conversion error:", err);
        hasTriggeredAutoExpiry = false;
        return false;
    }
}


// === BHAVYA VIP: AUTO-PREFILL EDITABLE AGE/DOB FROM LOGIN & BOOKING PROFILE ===
function bhvVipComputeDobFromAge(y, m, d) {
    const yrs = Math.max(0, Math.min(120, parseInt(y || "0", 10) || 0));
    const mos = Math.max(0, Math.min(11, parseInt(m || "0", 10) || 0));
    const dys = Math.max(0, Math.min(31, parseInt(d || "0", 10) || 0));
    if (yrs === 0 && mos === 0 && dys === 0) return "";
    const dt = new Date();
    dt.setFullYear(dt.getFullYear() - yrs);
    dt.setMonth(dt.getMonth() - mos);
    dt.setDate(dt.getDate() - dys);
    if (dt.getTime() > Date.now()) return "";
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const dd = String(dt.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

function bhvVipAgePartsFromDob(dobStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dobStr || "").trim())) {
        return { years: "", months: "", days: "" };
    }
    const [yy, mm, dd] = String(dobStr).trim().split("-").map(n => parseInt(n, 10));
    const birth = new Date(yy, mm - 1, dd);
    const now = new Date();
    if (isNaN(birth.getTime()) || birth > now) return { years: "", months: "", days: "" };
    let years = now.getFullYear() - birth.getFullYear();
    let months = now.getMonth() - birth.getMonth();
    let days = now.getDate() - birth.getDate();
    if (days < 0) {
        months -= 1;
        const prevMonthDays = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
        days += prevMonthDays;
    }
    if (months < 0) {
        years -= 1;
        months += 12;
    }
    if (years < 0 || years > 120) return { years: "", months: "", days: "" };
    return { years, months, days };
}

function bhvVipParseAgeDisplay(str) {
    const s = String(str || "");
    const ym = s.match(/(\d+)\s*(?:yr|yrs|year|years|y)\b/i);
    const mm = s.match(/(\d+)\s*(?:mo|mos|month|months|m)\b/i);
    const dm = s.match(/(\d+)\s*(?:day|days|d)\b/i);
    if (!ym && !mm && !dm) return null;
    return {
        y: ym ? parseInt(ym[1], 10) : 0,
        m: mm ? parseInt(mm[1], 10) : 0,
        d: dm ? parseInt(dm[1], 10) : 0
    };
}

function bhvVipResolvePrimaryAge(patient, primaryName) {
    if (!patient || typeof patient !== "object") {
        return { dob: "", years: "", months: "", days: "", source: "none" };
    }
    const lowName = String(primaryName || "").trim().toLowerCase();
    const savedList = Array.isArray(patient.saved_members) ? patient.saved_members : [];
    const selfMem = savedList.find(m => m && (
        (lowName && String(m.name || "").trim().toLowerCase() === lowName) ||
        String(m.id || "") === "self_mem_1"
    )) || null;

    const pickDob = (obj) => {
        const d = obj && obj.dob ? String(obj.dob).trim() : "";
        return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "";
    };
    const dob = pickDob(patient) || pickDob(selfMem);

    const pickAgeParts = (obj) => {
        if (!obj) return null;
        const rawY = obj.age_years !== undefined && obj.age_years !== "" ? obj.age_years : obj.age;
        const rawM = obj.age_months !== undefined && obj.age_months !== "" ? obj.age_months : 0;
        const rawD = obj.age_days !== undefined && obj.age_days !== "" ? obj.age_days : 0;
        const y = parseInt(rawY, 10);
        const m = parseInt(rawM, 10) || 0;
        const d = parseInt(rawD, 10) || 0;
        if (!isNaN(y) && y >= 0 && y <= 120 && (y > 0 || m > 0 || d > 0)) {
            return { y, m: Math.max(0, Math.min(11, m)), d: Math.max(0, Math.min(31, d)) };
        }
        return bhvVipParseAgeDisplay(obj.age_display);
    };

    const partsObj = pickAgeParts(patient) || pickAgeParts(selfMem);

    if (dob) {
        const fromDob = bhvVipAgePartsFromDob(dob);
        if (fromDob.years !== "") {
            // Use saved explicit age parts only if consistent with DOB
            if (partsObj && Math.abs(partsObj.y - fromDob.years) <= 1) {
                return { dob, years: partsObj.y, months: partsObj.m, days: partsObj.d, source: "dob" };
            }
            return { dob, years: fromDob.years, months: fromDob.months, days: fromDob.days, source: "dob" };
        }
    }

    if (partsObj) {
        const calcDob = bhvVipComputeDobFromAge(partsObj.y, partsObj.m, partsObj.d);
        if (calcDob) {
            return { dob: calcDob, years: partsObj.y, months: partsObj.m, days: partsObj.d, source: "age" };
        }
    }
    return { dob: "", years: "", months: "", days: "", source: "none" };
}

function startPatientAndRequestListeners(user) {
    if (!db || !user) return;

    db.collection("patients").doc(user.uid).onSnapshot(async (doc) => {
        if (!doc.exists) return;
        currentPatient = doc.data();

        // Auto-convert expired 6-month VIP to Basic
        const didExpireNow = await autoExpireVipIfPastEndDate(user, currentPatient);
        if (didExpireNow) return; // Snapshot will fire immediately with updated "basic" status

        const plan = String(currentPatient.current_plan_status || currentPatient.plan || "basic").toLowerCase().trim();
        const pName = currentPatient.name || currentPatient.patient_name || localStorage.getItem("bhavya_name") || "";
        const _bhvPrimaryAge = bhvVipResolvePrimaryAge(currentPatient, pName);
        window.__bhvVipPrimaryAge = _bhvPrimaryAge;
        const pDob = _bhvPrimaryAge.dob || "";
        const pGender = currentPatient.gender || "";
        const pMobile = String(currentPatient.mobile || currentPatient.mobile_number || user.phoneNumber || "").replace(/^\+91/, "");
        const pEmail = currentPatient.email || "";

        // Show rejection or expiry notice banner when back on basic plan
        const noticeEl = document.getElementById("vipTopNoticeBanner");
        if (noticeEl) {
            if (plan === "basic" && currentPatient.vip_rejection_notice) {
                noticeEl.className = "vip-top-notice";
                noticeEl.innerHTML = `<i class="fas fa-exclamation-circle"></i> <strong>Previous VIP Request Update:</strong> ${escapeHtml(currentPatient.vip_rejection_notice)}`;
                noticeEl.style.display = "block";
            } else if (plan === "basic" && currentPatient.vip_expiry_notice) {
                noticeEl.className = "vip-top-notice expiry";
                noticeEl.innerHTML = `<i class="fas fa-clock"></i> ${escapeHtml(currentPatient.vip_expiry_notice)}`;
                noticeEl.style.display = "block";
            } else {
                noticeEl.style.display = "none";
            }
        }

        const firstSavedAddr = (Array.isArray(currentPatient.saved_addresses) && currentPatient.saved_addresses.length > 0)
            ? currentPatient.saved_addresses[0]
            : null;

        const pArea = (firstSavedAddr && firstSavedAddr.area) || currentPatient.area || "";
        const pAddr = (firstSavedAddr && firstSavedAddr.address_line) || currentPatient.address || "";
        const pCity = (firstSavedAddr && firstSavedAddr.city) || currentPatient.city || currentPatient.city_village || "";
        const pDistrict = currentPatient.district || "";
        const pState = currentPatient.state || "";
        const pPin = String((firstSavedAddr && firstSavedAddr.pincode) || currentPatient.pincode || "").replace(/\D/g, "").slice(0, 6);

        vipGeoData = {
            lat: (firstSavedAddr && firstSavedAddr.lat) || currentPatient.location_lat || "",
            lng: (firstSavedAddr && firstSavedAddr.lng) || currentPatient.location_lng || "",
            map_link: (firstSavedAddr && firstSavedAddr.map_link) || currentPatient.map_link || ""
        };

        const shortId = generateCustomUserId(pName, pMobile);
        const pUserId = (currentPatient.user_id && currentPatient.user_id.length <= 12) ? currentPatient.user_id : shortId;
        const pRefCode = (currentPatient.referral_code && currentPatient.referral_code.length <= 12) ? currentPatient.referral_code : pUserId;
        syncPublicReferralCode(pRefCode, user.uid, pUserId);

        if (!vipMembersDraft[0]) vipMembersDraft[0] = { name: "", dob: "", gender: "" };
        let shouldRerenderMembers = false;
        if (!vipMembersDraft[0].name && pName) { vipMembersDraft[0].name = pName; shouldRerenderMembers = true; }
        if (!vipMembersDraft[0].dob && pDob) { vipMembersDraft[0].dob = pDob; shouldRerenderMembers = true; }
        if (!vipMembersDraft[0].gender && pGender) { vipMembersDraft[0].gender = pGender; shouldRerenderMembers = true; }
        if (shouldRerenderMembers) renderVipMembersFields();

        const mobEl = document.getElementById("vipMobile");
        if (mobEl) mobEl.value = pMobile;

        const emailEl = document.getElementById("vipEmail");
        if (emailEl && !emailEl.value && pEmail) emailEl.value = pEmail;

        const areaEl = document.getElementById("vipArea");
        if (areaEl && !areaEl.value && pArea) areaEl.value = pArea;

        const addrEl = document.getElementById("vipAddress");
        if (addrEl && !addrEl.value && pAddr) addrEl.value = pAddr;

        const cityEl = document.getElementById("vipCity");
        if (cityEl && !cityEl.value && pCity) cityEl.value = pCity;

        const distEl = document.getElementById("vipDistrict");
        if (distEl && !distEl.value && pDistrict) distEl.value = pDistrict;

        const stateEl = document.getElementById("vipState");
        if (stateEl && !stateEl.value && pState) stateEl.value = pState;

        const pinEl = document.getElementById("vipPincode");
        if (pinEl && !pinEl.value && pPin) {
            pinEl.value = pPin;
            verifyVipPincode(true);
        }

        // Auto-fill Member 1 DOB/Age from login or booking profile when untouched (patient can still edit freely)
        if (plan !== "vip" && plan !== "pending" && pDob && !window.__bhvVipMember1DobTouched) {
            if (typeof vipMembersDraft !== "undefined" && Array.isArray(vipMembersDraft)) {
                if (!vipMembersDraft[0]) vipMembersDraft[0] = { name: pName, dob: "", gender: pGender };
                if (!String(vipMembersDraft[0].dob || "").trim()) {
                    vipMembersDraft[0].dob = pDob;
                    if (typeof renderVipMembersFields === "function") renderVipMembersFields();
                }
            }
            if (typeof window.__bhvSyncVipDirectAge === "function") {
                setTimeout(() => window.__bhvSyncVipDirectAge(), 40);
            }
        }

        if (plan === "vip" || plan === "pending") {
            showExistingVipStatus(plan, currentPatient);
        } else {
            document.getElementById("vipStatusScreen").style.display = "none";
            document.getElementById("vipFormContainer").style.display = "block";
        }
    });

    // Listen for live "Add Member to Active VIP" requests
    if (unsubAddMemberReqs) unsubAddMemberReqs();
    unsubAddMemberReqs = db.collection("vip_edit_requests")
        .where("uid", "==", user.uid)
        .onSnapshot((snap) => {
            const addReqs = [];
            snap.forEach(d => {
                const data = d.data();
                if (String(data.request_type || "").toLowerCase() === "add_vip_member") {
                    const ts = data.created_at && typeof data.created_at.toMillis === "function" ? data.created_at.toMillis() : 0;
                    addReqs.push({ id: d.id, ...data, ts });
                }
            });
            addReqs.sort((a, b) => b.ts - a.ts);
            renderPendingAddMemberRequests(addReqs);
        }, (err) => console.warn("Add member req listener:", err.message));
}

function showExistingVipStatus(plan, patient) {
    document.getElementById("vipFormContainer").style.display = "none";
    const screen = document.getElementById("vipStatusScreen");
    screen.style.display = "block";

    const iconBox = document.getElementById("vsIconCircle");
    const titleEl = document.getElementById("vsTitle");
    const msgEl = document.getElementById("vsMessage");
    const detailsBox = document.getElementById("vsDetailsBox");
    const addBox = document.getElementById("addMemberToActiveVipBox");

    const vd = patient.vip_details || {};
    const ent = patient.vip_entitlements || { discount_enabled: true, include_blood_pkg: true, include_ecg_pft_pkg: true };

    const members = Array.isArray(patient.vipMembers) && patient.vipMembers.length > 0
        ? patient.vipMembers.join(", ")
        : (patient.name || "Member");
    const mCount = Number(patient.vip_member_count || (Array.isArray(patient.vipMembers) ? patient.vipMembers.length : 1) || 1);

    const benefitsList = [];
    if (ent.discount_enabled !== false) benefitsList.push("VIP Test Discounts");
    if (ent.include_blood_pkg !== false) benefitsList.push("Complimentary Blood Package");
    if (ent.include_ecg_pft_pkg !== false) benefitsList.push("Complimentary ECG + PFT + 50+ Parameters");

    const centerOnlyNote = vd.fulfillment_mode === "center_only"
        ? `<div><strong>Service Mode:</strong> Center Visit Only (Bhavya Diagnostics, Main Jhajjar Road, Bahadurgarh)</div>`
        : "";
    const campPendingNote = vd.camp_mode_applied
        ? `<div style="margin-top:8px; background:#fffbeb; border:1px solid #f59e0b; color:#92400e; padding:9px 11px; border-radius:9px; font-size:12px; font-weight:700;">Payment must be made at the camp desk only. 6-Month VIP membership activates after visiting the camp.</div>`
        : "";

    if (plan === "vip") {
        iconBox.style.background = "var(--success-soft)";
        iconBox.style.color = "#059669";
        iconBox.innerHTML = '<i class="fas fa-crown"></i>';
        titleEl.innerText = "Your Bhavya VIP Membership is ACTIVE!";
        msgEl.innerText = "Your 6-month VIP benefits and Official VIP ID Card are live in your dashboard. You can also add another family member to your active VIP plan below.";
        detailsBox.innerHTML = `
            <div><strong>Plan:</strong> ${mCount} Member${mCount > 1 ? "s" : ""} VIP Plan (6 Months)</div>
            <div><strong>Covered Members (Locked):</strong> ${escapeHtml(members)}</div>
            <div><strong>Active Benefits:</strong> ${escapeHtml(benefitsList.join(" • ") || "VIP Member Discounts")}</div>
            <div><strong>Valid From:</strong> ${escapeHtml(vd.start_date || "Active")}</div>
            <div><strong>Valid Till:</strong> ${escapeHtml(vd.end_date || "6 Months")}</div>
            ${centerOnlyNote}
        `;

        const pendPayBox = document.getElementById("vipPendingOnlinePayBox");
        if (pendPayBox) pendPayBox.style.display = "none";
        if (addBox) {
            addBox.style.display = "block";
            syncAddActiveMemberRateLabels();
            if (shouldAutoOpenAddMember) {
                shouldAutoOpenAddMember = false;
                toggleAddActiveMemberForm(true);
                setTimeout(() => addBox.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
            }
        }
    } else {
        iconBox.style.background = "var(--gold-soft)";
        iconBox.style.color = "#d97706";
        iconBox.innerHTML = '<i class="fas fa-hourglass-half"></i>';
        titleEl.innerText = "VIP Application Pending Verification";
        msgEl.innerText = "Your 6-month VIP application has been received! Once our team verifies your payment (or after your visit at the Camp / Center), your VIP card and benefits will unlock immediately.";
        detailsBox.innerHTML = `
            <div><strong>Plan:</strong> ${mCount} Member${mCount > 1 ? "s" : ""} VIP Plan (6 Months)</div>
            <div><strong>Covered Members:</strong> ${escapeHtml(members)}</div>
            <div><strong>Status:</strong> <span style="color:#d97706; font-weight:800;">Pending Admin Approval</span></div>
            ${centerOnlyNote}
            ${campPendingNote}
            <div style="margin-top:6px; font-size:12px; color:#92400e;">Need instant activation? Call/WhatsApp <strong>89501 12467</strong>.</div>
        `;
        if (addBox) addBox.style.display = "none";
        refreshPendingVipOnlinePayBox(patient);
    }
}

// =======================================================
// 2B. ADD NEW MEMBER TO EXISTING ACTIVE VIP PLAN (₹1,800)
// =======================================================
function syncAddActiveMemberRateLabels() {
    const fee = getAddActiveMemberPrice();
    const formatted = fee.toLocaleString("en-IN");
    const el1 = document.getElementById("addActiveVipRateTxt");
    const el2 = document.getElementById("addVipPayFeeSpan");
    const el3 = document.getElementById("addVipUpiAmtSpan");
    const el4 = document.getElementById("addVipBtnAmtSpan");
    if (el1) el1.innerText = `₹${formatted}`;
    if (el2) el2.innerText = formatted;
    if (el3) el3.innerText = formatted;
    if (el4) el4.innerText = formatted;
}

function initAddVipDobDropdowns() {
    const daySel = document.getElementById("addVipMemDobDay");
    const monthSel = document.getElementById("addVipMemDobMonth");
    const yearSel = document.getElementById("addVipMemDobYear");
    const dobInp = document.getElementById("addVipMemDob");
    if (dobInp) dobInp.max = new Date().toISOString().split("T")[0];

    if (daySel && daySel.options.length <= 1) {
        daySel.innerHTML = buildDayOptionsHtml("");
    }
    if (monthSel && monthSel.options.length <= 1) {
        monthSel.innerHTML = buildMonthOptionsHtml("");
    }
    if (yearSel && yearSel.options.length <= 1) {
        yearSel.innerHTML = buildYearOptionsHtml("");
    }
}

window.toggleAddActiveMemberForm = function (forceOpen) {
    const wrap = document.getElementById("addActiveMemberFormWrap");
    const btn = document.getElementById("btnToggleAddActiveForm");
    if (!wrap) return;
    const willOpen = typeof forceOpen === "boolean" ? forceOpen : (wrap.style.display === "none");
    wrap.style.display = willOpen ? "block" : "none";
    if (btn) {
        btn.innerHTML = willOpen
            ? `<i class="fas fa-times"></i> Close`
            : `<i class="fas fa-plus"></i> Add VIP Member`;
    }
};

window.openAddVipDobPicker = function () {
    const inp = document.getElementById("addVipMemDob");
    if (!inp) return;
    inp.focus();
    if (typeof inp.showPicker === "function") {
        try { inp.showPicker(); } catch (e) {}
    }
};

window.onAddVipDobChange = function () {
    const dobInp = document.getElementById("addVipMemDob");
    const labelEl = document.getElementById("addVipMemDobLabel");
    const ageEl = document.getElementById("addVipMemAgeBadge");
    const daySel = document.getElementById("addVipMemDobDay");
    const monthSel = document.getElementById("addVipMemDobMonth");
    const yearSel = document.getElementById("addVipMemDobYear");
    if (!dobInp) return;

    const val = String(dobInp.value || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        const [yyyy, mm, dd] = val.split("-");
        const mName = VIP_MONTH_NAMES[parseInt(mm, 10) - 1] || mm;
        if (labelEl) {
            labelEl.classList.remove("empty");
            labelEl.innerHTML = `<i class="far fa-calendar-check" style="color:#059669;"></i> ${dd}-${mName}-${yyyy} (${dd}/${mm}/${yyyy})`;
        }
        if (daySel) daySel.value = dd;
        if (monthSel) monthSel.value = mm;
        if (yearSel) yearSel.value = yyyy;
        const age = calcAgeFromDob(val);
        if (ageEl) {
            if (age !== "" && age >= 0 && age <= 120) {
                ageEl.innerText = `${age} Yrs`;
                ageEl.style.display = "inline-block";
            } else ageEl.style.display = "none";
        }
    } else {
        if (labelEl) {
            labelEl.classList.add("empty");
            labelEl.innerHTML = `<i class="far fa-calendar-alt" style="color:var(--primary);"></i> Tap to select Date of Birth`;
        }
        if (daySel) daySel.value = "";
        if (monthSel) monthSel.value = "";
        if (yearSel) yearSel.value = "";
        if (ageEl) ageEl.style.display = "none";
    }
};

window.syncAddVipDobDropdowns = function () {
    const daySel = document.getElementById("addVipMemDobDay");
    const monthSel = document.getElementById("addVipMemDobMonth");
    const yearSel = document.getElementById("addVipMemDobYear");
    const dobInp = document.getElementById("addVipMemDob");
    if (!daySel || !monthSel || !yearSel || !dobInp) return;
    if (daySel.value && monthSel.value && yearSel.value) {
        dobInp.value = `${yearSel.value}-${monthSel.value}-${daySel.value}`;
        onAddVipDobChange();
    }
};

window.selectAddMemberPayMode = function (mode) {
    addMemberPayMode = mode;
    const optUpi = document.getElementById("addPayOptUpi");
    const optCenter = document.getElementById("addPayOptCenter");
    const radUpi = document.getElementById("radAddPayUpi");
    const radCenter = document.getElementById("radAddPayCenter");
    const upiBox = document.getElementById("addMemUpiBox");

    const isOnline = (mode === "online_cashfree" || mode === "online_upi");
    addMemberPayMode = isOnline ? "online_cashfree" : "center_cash";
    if (optUpi) optUpi.classList.toggle("selected", isOnline);
    if (optCenter) optCenter.classList.toggle("selected", !isOnline);
    if (radUpi) radUpi.checked = isOnline;
    if (radCenter) radCenter.checked = !isOnline;
    if (upiBox) upiBox.style.display = isOnline ? "block" : "none";
};

function renderPendingAddMemberRequests(list) {
    const el = document.getElementById("pendingAddMemberReqList");
    if (!el) return;
    if (!Array.isArray(list) || list.length === 0) {
        el.innerHTML = "";
        return;
    }

    el.innerHTML = list.slice(0, 3).map(r => {
        const st = String(r.status || "pending").toLowerCase();
        const borderCol = st === "approved" ? "#10b981" : (st === "rejected" ? "#ef4444" : "#f59e0b");
        const stTxt = st === "approved" ? "Approved & Added ✓" : (st === "rejected" ? "Rejected" : "Pending Admin Approval");
        return `
            <div class="add-req-pill-card" style="border-left-color:${borderCol};">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
                    <strong>+ Add Member: ${escapeHtml(r.new_name || "-")}</strong>
                    <span style="font-size:11px; font-weight:800; color:${borderCol};">${stTxt}</span>
                </div>
                <div style="color:#475569; margin-top:2px;">
                    Fee: ₹${Number(r.amount_paid || 1800).toLocaleString("en-IN")} • Mode: ${escapeHtml(r.payment_mode_label || r.payment_mode || "-")}
                    ${r.admin_remarks ? `<br><strong>Admin Note:</strong> ${escapeHtml(r.admin_remarks)}` : ""}
                </div>
                ${(st === "pending" && String(r.payment_status || "").toUpperCase() !== "PAID" && !r.refund_status) ? `
                <div style="margin-top:7px;">
                    <button type="button" class="btn-inline" style="padding:7px 12px; font-size:12px; background:linear-gradient(135deg,#0056b3,#2563eb);" onclick="startVipCashfreeFlow('vip_add', '${escapeHtml(r.id)}', ${Number(r.amount_paid || 1800)})">
                        <i class="fas fa-bolt"></i> ${r.payment_lock ? ("Resume / Pay ₹" + Number(r.amount_paid || 1800).toLocaleString("en-IN") + " Online") : ("Pay ₹" + Number(r.amount_paid || 1800).toLocaleString("en-IN") + " Online Now")}
                    </button>
                </div>` : ""}
            </div>`;
    }).join("");
}

window.submitAddMemberToActiveVip = async function () {
    if (!db || !currentUser || !currentPatient) return;

    const name = String(document.getElementById("addVipMemName")?.value || "").trim();
    const dobInp = document.getElementById("addVipMemDob");
    const daySel = document.getElementById("addVipMemDobDay");
    const monthSel = document.getElementById("addVipMemDobMonth");
    const yearSel = document.getElementById("addVipMemDobYear");
    let dob = String(dobInp?.value || "").trim();
    if (!dob && daySel && monthSel && yearSel && daySel.value && monthSel.value && yearSel.value) {
        dob = `${yearSel.value}-${monthSel.value}-${daySel.value}`;
    }
    const gender = String(document.getElementById("addVipMemGender")?.value || "").trim();
    const utr = String(document.getElementById("addVipUtrInput")?.value || "").trim();

    if (!name) return showMsg("Please enter the new VIP member's Full Name.", "Name Required");
    if (!dob) return showMsg("Please select Date of Birth for the new VIP member.", "DOB Required");
    const age = calcAgeFromDob(dob);
    if (age === "" || age < 0 || age > 120) return showMsg("Please select a valid Date of Birth.", "Invalid DOB");
    if (!gender) return showMsg("Please select Gender.", "Gender Required");

    const existingVips = Array.isArray(currentPatient.vipMembers) ? currentPatient.vipMembers : [];
    if (existingVips.some(v => String(v || "").trim().toLowerCase() === name.toLowerCase())) {
        return showMsg(`${name} is already covered in your Active VIP Plan.`, "Already Covered");
    }

    const isAddCashfree = (addMemberPayMode === "online_cashfree" || addMemberPayMode === "online_upi");

    const btn = document.getElementById("btnSubmitAddActiveMember");
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting...'; }

    try {
        const fee = getAddActiveMemberPrice();
        const pName = currentPatient.name || currentPatient.patient_name || "VIP Member";
        const pMobile = currentPatient.mobile || currentPatient.mobile_number || currentUser.phoneNumber || "";
        const pEmail = currentPatient.email || "";
        const pUserId = currentPatient.user_id || localStorage.getItem("bhavya_user_id") || currentUser.uid;
        const payLabel = isAddCashfree ? "Online Payment (Cashfree)" : "Pay at Center / Collection";

        const addedDocRef = await db.collection("vip_edit_requests").add({
            request_type: "add_vip_member",
            uid: currentUser.uid,
            user_id: pUserId,
            patient_name: pName,
            mobile: pMobile,
            email: pEmail,
            old_name: `Add New VIP Member (+1)`,
            new_name: name,
            new_dob: dob,
            new_age: age,
            new_gender: gender,
            amount_paid: fee,
            payment_mode: isAddCashfree ? "online_cashfree" : "center_cash",
            payment_mode_label: payLabel,
            payment_status: "DUE",
            payment_utr: isAddCashfree ? "CASHFREE_PENDING" : payLabel,
            payment_screenshot: "",
            existing_end_date: (currentPatient.vip_details && currentPatient.vip_details.end_date) || "",
            reason: `Add new family member (${name}) to active 6-month VIP plan at ₹${fee}`,
            status: "pending",
            admin_remarks: "",
            created_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        if (isAddCashfree) {
            document.getElementById("addVipMemName").value = "";
            document.getElementById("addVipMemDob").value = "";
            onAddVipDobChange();
            document.getElementById("addVipMemGender").value = "";
            toggleAddActiveMemberForm(false);
            await startVipCashfreeFlow("vip_add", addedDocRef.id, fee, { name, email: pEmail, mobile: pMobile, pName, pUserId });
            return;
        }

        await sendAutoEmail({
            to: "contact@bhavyadiagnostics.com",
            subject: `👑 Add New VIP Member Request: ${name} (+₹${fee}) — ${pName} (${pUserId})`,
            html: `<div style="font-family:Arial,sans-serif;padding:16px;border:1px solid #e2e8f0;border-radius:10px;">
                    <h3 style="color:#0056b3;margin-top:0;">Add New Member to Active VIP Plan</h3>
                    <ul>
                        <li><b>Primary VIP Account:</b> ${escapeHtml(pName)} (${escapeHtml(pUserId)}) • ${escapeHtml(pMobile)}</li>
                        <li><b>New Member:</b> ${escapeHtml(name)} (${age} Yrs / ${escapeHtml(gender)}, DOB: ${escapeHtml(dob)})</li>
                        <li><b>Fee:</b> ₹${fee} (${escapeHtml(payLabel)}${utr ? ` • UTR: ${escapeHtml(utr)}` : ""})</li>
                    </ul>
                    <p style="font-size:12px;color:#64748b;">Open Admin Panel → Patients &amp; VIP → VIP Edit / Add Member Requests to Approve &amp; Add.</p>
                   </div>`
        });

        queuePushNotification({
            uid: currentUser.uid,
            mobile: pMobile,
            title: "Add VIP Member Request Received 👑",
            body: `Your request to add ${name} to your VIP plan (₹${fee}) is pending Admin verification.`,
            url: "/patient_dashboard/patient_dashboard.html",
            type: "vip"
        });

        // Reset form
        document.getElementById("addVipMemName").value = "";
        document.getElementById("addVipMemDob").value = "";
        onAddVipDobChange();
        document.getElementById("addVipMemGender").value = "";
        const addUtrEl = document.getElementById("addVipUtrInput"); if (addUtrEl) addUtrEl.value = "";
        const ssEl = document.getElementById("addVipSsFile");
        if (ssEl) ssEl.value = "";
        addMemberScreenshotBase64 = "";
        toggleAddActiveMemberForm(false);

        await showMsg(`Request submitted to add ${name} to your active VIP plan (₹${fee})!\n\nOnce verified by Admin, ${name} will be added to your VIP ID Card along with their complimentary Blood & ECG/PFT packages.`, "👑 Request Submitted");
    } catch (err) {
        console.error("Add VIP member error:", err);
        showMsg("Could not submit request: " + err.message, "Error");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<i class="fas fa-user-plus"></i> Submit Request to Add Member (₹<span id="addVipBtnAmtSpan">${getAddActiveMemberPrice().toLocaleString("en-IN")}</span>)`;
        }
    }
};

// =======================================================
// 3. DYNAMIC COVERED MEMBERS (NAME + EASY DOB + GENDER)
// =======================================================
function syncDraftArrayLength() {
    const total = getTotalSelectedMembers();
    while (vipMembersDraft.length < total) {
        vipMembersDraft.push({ name: "", dob: "", gender: "" });
    }
}

function buildDayOptionsHtml(selectedDay) {
    let html = `<option value="">Day</option>`;
    for (let d = 1; d <= 31; d++) {
        const val = String(d).padStart(2, "0");
        html += `<option value="${val}" ${val === selectedDay ? "selected" : ""}>${val}</option>`;
    }
    return html;
}

function buildMonthOptionsHtml(selectedMonth) {
    let html = `<option value="">Month</option>`;
    VIP_MONTH_NAMES.forEach((mName, idx) => {
        const val = String(idx + 1).padStart(2, "0");
        html += `<option value="${val}" ${val === selectedMonth ? "selected" : ""}>${val} - ${mName}</option>`;
    });
    return html;
}

function buildYearOptionsHtml(selectedYear) {
    const curYear = new Date().getFullYear();
    let html = `<option value="">Year</option>`;
    for (let y = curYear; y >= 1925; y--) {
        const val = String(y);
        html += `<option value="${val}" ${val === selectedYear ? "selected" : ""}>${val}</option>`;
    }
    return html;
}

function renderVipMembersFields() {
    const container = document.getElementById("vipMembersFieldsContainer");
    if (!container) return;

    syncDraftArrayLength();
    const total = getTotalSelectedMembers();
    const todayMax = new Date().toISOString().split("T")[0];
    const activeExtraRate = getActiveExtraMemberPrice();

    let html = "";
    for (let idx = 0; idx < total; idx++) {
        const num = idx + 1;
        const m = vipMembersDraft[idx] || { name: "", dob: "", gender: "" };
        const dobVal = String(m.dob || "").trim();
        let yyyy = "", mm = "", dd = "", formattedDob = "", ageBadgeHtml = "";

        if (/^\d{4}-\d{2}-\d{2}$/.test(dobVal)) {
            [yyyy, mm, dd] = dobVal.split("-");
            const mName = VIP_MONTH_NAMES[parseInt(mm, 10) - 1] || mm;
            formattedDob = `<i class="far fa-calendar-check" style="color:#059669;"></i> ${dd}-${mName}-${yyyy} (${dd}/${mm}/${yyyy})`;
            const age = calcAgeFromDob(dobVal);
            if (age !== "" && age >= 0 && age <= 120) {
                ageBadgeHtml = `<span id="vipMemAge_${idx}" class="age-pill-badge">${age} Yrs</span>`;
            } else {
                ageBadgeHtml = `<span id="vipMemAge_${idx}" class="age-pill-badge" style="display:none;">0 Yrs</span>`;
            }
        } else {
            formattedDob = `<i class="far fa-calendar-alt" style="color:var(--primary);"></i> Tap to select Date of Birth`;
            ageBadgeHtml = `<span id="vipMemAge_${idx}" class="age-pill-badge" style="display:none;">0 Yrs</span>`;
        }

        const isExtra = num > selectedBasePlan;
        const badgeLabel = num === 1
            ? "Member 1 (Primary — Self)"
            : (isExtra
                ? `Extra Member ${num} (+₹${activeExtraRate.toLocaleString("en-IN")})`
                : `Member ${num} (Family)`);

        const namePlaceholder = num === 1
            ? "Full Name of Primary Member"
            : `Full Name of Family Member ${num}`;

        html += `
        <div class="vip-member-card">
            <div class="vip-member-card-head">
                <span class="vip-member-badge ${isExtra ? "extra" : ""}">${escapeHtml(badgeLabel)}</span>
                <span class="vip-lock-pill"><i class="fas fa-lock"></i> Locks After Submit</span>
            </div>

            <label class="form-label" style="margin-top:2px;">Full Name *</label>
            <input type="text" id="vipMemName_${idx}" class="form-input notranslate" value="${escapeHtml(m.name)}" placeholder="${escapeHtml(namePlaceholder)}" oninput="onVipMemberInput(${idx}, 'name', this.value)">

            <div class="dob-easy-card">
                <div class="dob-header-row">
                    <span style="font-size:12px; font-weight:800; color:#0f172a;"><i class="fas fa-birthday-cake" style="color:var(--primary);"></i> Date of Birth <span style="color:var(--danger);">*</span></span>
                    ${ageBadgeHtml}
                </div>

                <div class="dob-visible-bar notranslate" onclick="openVipMemberDobPicker(${idx})">
                    <span id="vipMemDobLabel_${idx}" class="dob-visible-text ${dobVal ? "" : "empty"}">${formattedDob}</span>
                    <span style="font-size:10.5px; font-weight:800; color:var(--primary); background:#ffffff; padding:3px 8px; border-radius:6px; border:1px solid #bfdbfe;">Calendar</span>
                </div>

                <input type="date" id="vipMemDob_${idx}" max="${todayMax}" value="${escapeHtml(dobVal)}" class="dob-native-input notranslate" onclick="openVipMemberDobPicker(${idx})" onchange="onVipMemberDobChange(${idx})">

                <div class="dob-quick-selects notranslate" aria-label="Quick Date of Birth Selector">
                    <select id="vipMemDobDay_${idx}" onchange="syncVipMemberDobDropdowns(${idx})">${buildDayOptionsHtml(dd)}</select>
                    <select id="vipMemDobMonth_${idx}" onchange="syncVipMemberDobDropdowns(${idx})">${buildMonthOptionsHtml(mm)}</select>
                    <select id="vipMemDobYear_${idx}" onchange="syncVipMemberDobDropdowns(${idx})">${buildYearOptionsHtml(yyyy)}</select>
                </div>
            </div>

            <label class="form-label">Gender *</label>
            <select id="vipMemGender_${idx}" class="form-input" onchange="onVipMemberInput(${idx}, 'gender', this.value)">
                <option value="">Select Gender</option>
                <option value="Male" ${m.gender === "Male" ? "selected" : ""}>Male</option>
                <option value="Female" ${m.gender === "Female" ? "selected" : ""}>Female</option>
                <option value="Other" ${m.gender === "Other" ? "selected" : ""}>Other</option>
            </select>
        </div>`;
    }

    container.innerHTML = html;
}

window.onVipMemberInput = function (idx, field, val) {
    if (!vipMembersDraft[idx]) vipMembersDraft[idx] = { name: "", dob: "", gender: "" };
    vipMembersDraft[idx][field] = val;
};

window.openVipMemberDobPicker = function (idx) {
    const inp = document.getElementById(`vipMemDob_${idx}`);
    if (!inp) return;
    inp.focus();
    if (typeof inp.showPicker === "function") {
        try { inp.showPicker(); } catch (e) {}
    }
};

window.onVipMemberDobChange = function (idx) {
    const dobInput = document.getElementById(`vipMemDob_${idx}`);
    const labelEl = document.getElementById(`vipMemDobLabel_${idx}`);
    const ageEl = document.getElementById(`vipMemAge_${idx}`);
    const daySel = document.getElementById(`vipMemDobDay_${idx}`);
    const monthSel = document.getElementById(`vipMemDobMonth_${idx}`);
    const yearSel = document.getElementById(`vipMemDobYear_${idx}`);
    if (!dobInput) return;

    const val = String(dobInput.value || "").trim();
    if (!vipMembersDraft[idx]) vipMembersDraft[idx] = { name: "", dob: "", gender: "" };
    vipMembersDraft[idx].dob = val;

    if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        const [yyyy, mm, dd] = val.split("-");
        const mName = VIP_MONTH_NAMES[parseInt(mm, 10) - 1] || mm;
        if (labelEl) {
            labelEl.classList.remove("empty");
            labelEl.innerHTML = `<i class="far fa-calendar-check" style="color:#059669;"></i> ${dd}-${mName}-${yyyy} (${dd}/${mm}/${yyyy})`;
        }
        if (daySel) daySel.value = dd;
        if (monthSel) monthSel.value = mm;
        if (yearSel) yearSel.value = yyyy;

        const age = calcAgeFromDob(val);
        if (ageEl) {
            if (age !== "" && age >= 0 && age <= 120) {
                ageEl.innerText = `${age} Yrs`;
                ageEl.style.display = "inline-block";
            } else {
                ageEl.style.display = "none";
            }
        }
    } else {
        if (labelEl) {
            labelEl.classList.add("empty");
            labelEl.innerHTML = `<i class="far fa-calendar-alt" style="color:var(--primary);"></i> Tap to select Date of Birth`;
        }
        if (daySel) daySel.value = "";
        if (monthSel) monthSel.value = "";
        if (yearSel) yearSel.value = "";
        if (ageEl) ageEl.style.display = "none";
    }
};

window.syncVipMemberDobDropdowns = function (idx) {
    const daySel = document.getElementById(`vipMemDobDay_${idx}`);
    const monthSel = document.getElementById(`vipMemDobMonth_${idx}`);
    const yearSel = document.getElementById(`vipMemDobYear_${idx}`);
    const dobInput = document.getElementById(`vipMemDob_${idx}`);
    if (!daySel || !monthSel || !yearSel || !dobInput) return;

    if (daySel.value && monthSel.value && yearSel.value) {
        dobInput.value = `${yearSel.value}-${monthSel.value}-${daySel.value}`;
        onVipMemberDobChange(idx);
    }
};

// =======================================================
// 4. GPS LOCATION DETECTOR (ENGLISH ONLY)
// =======================================================
function detectVipLocation() {
    const btn = document.getElementById("btnVipDetectLocation");
    const statusMsg = document.getElementById("vipLocationStatus");

    if (!navigator.geolocation) {
        statusMsg.style.color = "var(--danger)";
        statusMsg.innerText = "GPS location is not supported by your browser. Please enter address manually below.";
        return;
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Detecting Exact Location...';
    statusMsg.style.color = "var(--primary)";
    statusMsg.innerText = "Please allow location access on your device...";

    navigator.geolocation.getCurrentPosition(
        async (position) => {
            const lat = position.coords.latitude.toFixed(6);
            const lng = position.coords.longitude.toFixed(6);
            vipGeoData = {
                lat: lat,
                lng: lng,
                map_link: `https://www.google.com/maps?q=${lat},${lng}`
            };

            try {
                const geo = (typeof window.bhavyaReverseGeocodeEnglish === "function")
                    ? await window.bhavyaReverseGeocodeEnglish(lat, lng)
                    : null;

                if (geo) {
                    if (geo.area) document.getElementById("vipArea").value = geo.area;
                    if (geo.fullAddress) document.getElementById("vipAddress").value = geo.fullAddress;
                    if (geo.city) document.getElementById("vipCity").value = geo.city;
                    if (geo.district) document.getElementById("vipDistrict").value = geo.district;
                    if (geo.state) document.getElementById("vipState").value = geo.state;
                    if (geo.pincode) {
                        document.getElementById("vipPincode").value = geo.pincode;
                        verifyVipPincode(false);
                    }

                    statusMsg.style.color = "var(--success-dark)";
                    statusMsg.innerHTML = '<i class="fas fa-check-circle"></i> GPS location detected in English! Verify Sector/Area and House No. below.';
                } else {
                    statusMsg.style.color = "#b45309";
                    statusMsg.innerText = "GPS pin captured! Please verify Sector/Area, City & Pincode manually below.";
                }
            } catch (e) {
                statusMsg.style.color = "#b45309";
                statusMsg.innerText = "GPS pin captured! Please enter Sector/Area, City & Pincode manually below.";
            } finally {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-check"></i> Location Detected (Re-detect)';
            }
        },
        (err) => {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-crosshairs"></i> Detect My Current Location (GPS)';
            statusMsg.style.color = "var(--danger)";
            statusMsg.innerText = err.code === 1
                ? "Location permission denied. Please turn on GPS or enter your address manually below."
                : "Could not detect location. Please enter your address manually below.";
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
}

// =======================================================
// 5. LIVE HEALTH CAMP LISTENER & PRICING UI
// =======================================================
function startLiveCampVipListener() {
    try {
        const cached = localStorage.getItem("bhavya_camp_mode_cache");
        if (cached) {
            campConfig = JSON.parse(cached);
            applyCampVipPricingUI();
        }
    } catch (e) {}

    if (!db) return;
    db.collection("settings").doc("camp_mode").onSnapshot((doc) => {
        campConfig = doc.exists
            ? doc.data()
            : { active: false, area_name: "", camp_date: "", vip_1_price: 0, vip_2_price: 0, vip_extra_member_price: CAMP_DEFAULT_EXTRA_MEMBER_PRICE };
        try { localStorage.setItem("bhavya_camp_mode_cache", JSON.stringify(campConfig)); } catch (e) {}
        if (!campConfig.active) {
            isCampVipMode = false;
            try { sessionStorage.removeItem("bhavya_vip_camp_mode"); } catch (e) {}
        }
        applyCampVipPricingUI();
    }, (err) => console.warn("Camp VIP listener:", err.message));
}

function fetchVipRulesFromSheet() {
    fetch(GAS_URL, {
        method: "POST",
        body: JSON.stringify({ action: "getBookingData", user_id: localStorage.getItem("bhavya_user_id") || "" })
    })
        .then(r => r.json())
        .then(res => {
            if (res.status === "success" && res.data && res.data.rules) {
                sheetRules = res.data.rules;
                const p1 = Number(sheetRules.vip_plan_price_1_member || sheetRules.vip_plan_price || 0);
                const p2 = Number(sheetRules.vip_plan_price_2_member || 0);
                const pExtra = Number(sheetRules.vip_extra_member_price || 0);
                if (p1 > 0) regularPrice1 = p1;
                if (p2 > 0) regularPrice2 = p2;
                if (pExtra > 0) regularExtraMemberPrice = pExtra;

                syncAddActiveMemberRateLabels();
                applyCampVipPricingUI();

                const pinVal = document.getElementById("vipPincode")?.value.trim() || "";
                if (pinVal.length === 6) verifyVipPincode(true);
            }
        })
        .catch(() => applyCampVipPricingUI());
}

function applyCampVipPricingUI() {
    const campBanner = document.getElementById("vipCampBanner");
    const campTitle = document.getElementById("vipCampBannerTitle");
    const campSub = document.getElementById("vipCampBannerSub");
    const campBadgeSmall = document.getElementById("campBadgeSmall");
    const step1Heading = document.getElementById("step1PlanHeading");
    const heroBadge = document.getElementById("vipHeroBadge");
    const extraBox = document.getElementById("extraMemberBox");
    const extraRateLbl = document.getElementById("extraMemberRateLabel");
    const payOptCamp = document.getElementById("payOptCamp");
    const payCampDesc = document.getElementById("payCampDeskDesc");
    const payOptOnline = document.getElementById("payOptOnline");
    const onlineUpiBox = document.getElementById("onlineUpiBox");
    const payOptCenter = document.getElementById("payOptCenter");
    const policyNote = document.getElementById("vipPendingPolicyNote");

    const campVipActive = isCampVipActiveNow();
    const area = String(campConfig.area_name || "Bahadurgarh").trim();
    const timing = String(campConfig.camp_date || "").trim();
    const activeExtraRate = getActiveExtraMemberPrice();

    if (campBanner) {
        if (campVipActive) {
            campBanner.style.display = "block";
            if (campTitle) campTitle.innerText = `Health Camp Live at ${area} — Special Camp VIP Offer (6 Months)`;
            if (campSub) campSub.innerText = timing
                ? `${timing} • Payment at Health Camp desk only. Full 6-Month VIP benefits unlocked after visiting the camp.`
                : "Payment at Health Camp desk only. Full 6-Month VIP benefits unlocked after visiting the camp.";
        } else {
            campBanner.style.display = "none";
        }
    }

    if (heroBadge) {
        heroBadge.innerHTML = campVipActive
            ? `<i class="fas fa-campground"></i> Special Health Camp VIP Membership • 6 Months`
            : `<i class="fas fa-crown"></i> Bhavya VIP Privilege Membership • 6 Months`;
    }

    if (step1Heading) {
        step1Heading.innerText = campVipActive ? "Choose Your 6-Month Camp VIP Plan" : "Choose Your 6-Month VIP Plan";
    }

    if (extraBox) {
        extraBox.classList.toggle("camp-extra", campVipActive);
    }
    if (extraRateLbl) {
        extraRateLbl.innerText = campVipActive
            ? `+₹${activeExtraRate.toLocaleString("en-IN")} per extra person (3rd member onwards) • 6-Month VIP benefits & free packages included`
            : `+₹${activeExtraRate.toLocaleString("en-IN")} per extra person • 6-Month VIP benefits & free packages included`;
    }

    if (campVipActive) {
        if (payOptCamp) payOptCamp.style.display = "flex";
        if (payCampDesc) {
            payCampDesc.innerText = `Payment must be made at the Health Camp (${area}) desk only (Cash / UPI). 6-Month VIP membership activates after visiting the camp.`;
        }
        if (payOptOnline) payOptOnline.style.display = "none";
        if (onlineUpiBox) onlineUpiBox.style.display = "none";
        if (payOptCenter) payOptCenter.style.display = "none";
        selectPayMode("camp_desk");

        if (policyNote) {
            policyNote.innerHTML = `<strong>Camp VIP Policy:</strong> Payment must be made at the <b>Health Camp Desk (${escapeHtml(area)})</b> only. Online payment is not required. Once activated at the camp, you enjoy all standard <b>6-Month VIP benefits</b> (up to 50% OFF, free Blood Package, ECG + PFT + 50+ Body Scan &amp; Free Home Collection on future bookings). After 6 months, account automatically converts to Basic.`;
        }
    } else {
        if (payOptCamp) payOptCamp.style.display = "none";
        if (payOptOnline) payOptOnline.style.display = "flex";
        if (payOptCenter) payOptCenter.style.display = "flex";
        if (selectedPayMode === "camp_desk") {
            selectPayMode("online_cashfree");
        } else {
            selectPayMode(selectedPayMode);
        }

        if (policyNote) {
            policyNote.innerHTML = `<strong>Important:</strong> Online payment activates your <b>6-Month VIP Membership &amp; ID Card instantly</b>. If you choose Pay at Center, your status stays <b>VIP Pending</b> until verified at the center. After 6 months, account automatically converts to <b>Basic</b>.`;
        }
    }

    // PLAN 1 CARD
    const card1 = document.getElementById("planCard1");
    const tag1 = document.getElementById("planTag1");
    const camp1 = Number(campConfig.vip_1_price || 0);
    const hasCamp1 = campVipActive && camp1 > 0;

    if (card1) card1.classList.toggle("camp-active", hasCamp1);
    if (tag1) {
        tag1.className = hasCamp1 ? "plan-tag camp" : "plan-tag";
        tag1.innerText = hasCamp1 ? "Camp VIP Price" : "Individual";
    }
    document.getElementById("plan1Mrp").innerText = "";
    document.getElementById("plan1Price").innerText = `₹${(hasCamp1 ? camp1 : regularPrice1).toLocaleString("en-IN")}`;
    document.getElementById("plan1Save").innerText = hasCamp1
        ? `Special Camp Rate • 6 Months Full VIP Benefits`
        : "6 Months Full VIP Benefits";

    // PLAN 2 CARD
    const card2 = document.getElementById("planCard2");
    const tag2 = document.getElementById("planTag2");
    const camp2 = Number(campConfig.vip_2_price || 0);
    const hasCamp2 = campVipActive && camp2 > 0;

    if (card2) card2.classList.toggle("camp-active", hasCamp2);
    if (tag2) {
        tag2.className = hasCamp2 ? "plan-tag camp" : "plan-tag";
        tag2.innerText = hasCamp2 ? "Camp Family Offer" : "Best Value";
    }
    document.getElementById("plan2Mrp").innerText = "";
    document.getElementById("plan2Price").innerText = `₹${(hasCamp2 ? camp2 : regularPrice2).toLocaleString("en-IN")}`;
    document.getElementById("plan2Save").innerText = hasCamp2
        ? `3rd+ Member: +₹${activeExtraRate.toLocaleString("en-IN")}/person`
        : "Ideal for Couples / Parents • 6 Months";

    if (campVipActive && !hasCamp1 && hasCamp2 && selectedBasePlan === 1) {
        selectedBasePlan = 2;
        document.getElementById("planCard1").classList.remove("selected");
        document.getElementById("planCard2").classList.add("selected");
    }

    if (campBadgeSmall) campBadgeSmall.style.display = campVipActive ? "inline-block" : "none";

    const noStackNote = document.getElementById("campNoStackNote");
    const codeWrap = document.getElementById("vipCodeInputWrap");
    if (noStackNote && codeWrap) {
        noStackNote.style.display = campVipActive ? "block" : "none";
        codeWrap.style.display = "block";
    }

    if (campVipActive) {
        if (appliedPromo && appliedPromo.allow_camp !== true && appliedPromo.apply_on !== "camp") {
            appliedPromo = null;
        }
        appliedReferral = null;
    }

    renderVipMembersFields();
    updateMemberCountBadges();
    updateVipBillSummary();

    const pinVal = document.getElementById("vipPincode")?.value.trim() || "";
    if (pinVal.length === 6) verifyVipPincode(true);
}

function updateMemberCountBadges() {
    const total = getTotalSelectedMembers();
    const badgeEl = document.getElementById("totalCoveredMembersBadge");
    if (badgeEl) {
        badgeEl.innerText = `${total} Member${total > 1 ? "s" : ""} Selected`;
    }
    const countEl = document.getElementById("extraMemberCount");
    if (countEl) countEl.innerText = extraMemberCount;

    const btnDec = document.getElementById("btnDecExtraMember");
    const btnInc = document.getElementById("btnIncExtraMember");
    if (btnDec) btnDec.disabled = (extraMemberCount <= 0);
    if (btnInc) btnInc.disabled = (extraMemberCount >= MAX_EXTRA_MEMBERS);
}

function selectVipPlan(baseCount) {
    selectedBasePlan = baseCount === 2 ? 2 : 1;
    if (selectedBasePlan === 1) {
        extraMemberCount = 0;
    }
    document.getElementById("planCard1").classList.toggle("selected", selectedBasePlan === 1);
    document.getElementById("planCard2").classList.toggle("selected", selectedBasePlan === 2);
    applyCampVipPricingUI();
}

function changeExtraVipMembers(delta) {
    if (delta > 0) {
        if (selectedBasePlan === 1) {
            selectedBasePlan = 2;
            extraMemberCount = 0;
            document.getElementById("planCard1").classList.remove("selected");
            document.getElementById("planCard2").classList.add("selected");
            applyCampVipPricingUI();
            return;
        }
        if (extraMemberCount >= MAX_EXTRA_MEMBERS) return;
        extraMemberCount += 1;
    } else if (delta < 0) {
        if (extraMemberCount <= 0) return;
        extraMemberCount -= 1;
    }

    applyCampVipPricingUI();
}

function selectPayMode(mode) {
    if (isCampVipActiveNow()) {
        mode = "camp_desk";
    } else if (mode === "online_upi") {
        mode = "online_cashfree";
    }
    selectedPayMode = mode;

    const map = {
        camp_desk: { el: "payOptCamp", radio: "radioCampDesk" },
        online_cashfree: { el: "payOptOnline", radio: "radioOnlineUpi" },
        center_cash: { el: "payOptCenter", radio: "radioCenterCash" }
    };

    Object.keys(map).forEach(k => {
        const opt = document.getElementById(map[k].el);
        const rad = document.getElementById(map[k].radio);
        if (opt) opt.classList.toggle("selected", k === mode);
        if (rad) rad.checked = (k === mode);
    });

    const upiBox = document.getElementById("onlineUpiBox");
    if (upiBox) {
        upiBox.style.display = (!isCampVipActiveNow() && mode === "online_cashfree") ? "block" : "none";
    }
    const subBtn = document.getElementById("btnSubmitVipApp");
    if (subBtn && !subBtn.disabled) {
        if (mode === "online_cashfree") subBtn.innerHTML = '<i class="fas fa-bolt"></i> Pay Online &amp; Activate VIP Instantly';
        else if (mode === "camp_desk") subBtn.innerHTML = '<i class="fas fa-campground"></i> Submit Camp VIP Application';
        else subBtn.innerHTML = '<i class="fas fa-crown"></i> Submit VIP Application (Pay at Center)';
    }
}

// =======================================================
// 6. PINCODE CHECK
// =======================================================
function verifyVipPincode(silent = false) {
    const pin = document.getElementById("vipPincode").value.trim().replace(/\D/g, "");
    const msg = document.getElementById("pinStatusMsg");
    const fallbackBox = document.getElementById("vipCenterFallbackBox");
    const centerCb = document.getElementById("vipCenterVisitCheckbox");

    if (pin.length !== 6) {
        isPincodeVerified = false;
        isPincodeHomeEligible = false;
        if (fallbackBox) fallbackBox.style.display = "none";
        if (!silent) {
            msg.style.color = "var(--danger)";
            msg.innerText = "Please enter a valid 6-digit pincode.";
        }
        updateVipBillSummary();
        return false;
    }

    if (isCampVipActiveNow()) {
        isPincodeVerified = true;
        isPincodeHomeEligible = true;
        vipCenterVisitConfirmed = false;
        if (fallbackBox) fallbackBox.style.display = "none";
        msg.style.color = "var(--success-dark)";
        msg.innerHTML = `<i class="fas fa-check-circle"></i> Pincode ${pin} verified. Complete Camp VIP activation at the Health Camp desk!`;
        updateVipBillSummary();
        return true;
    }

    const rawPins = String(sheetRules.vip_available_pincodes || sheetRules.serviceable_pincodes || "124507").trim();
    const allowed = rawPins ? rawPins.split(",").map(p => p.trim()).filter(Boolean) : [];

    if (allowed.length === 0 || allowed.includes(pin)) {
        isPincodeVerified = true;
        isPincodeHomeEligible = true;
        vipCenterVisitConfirmed = false;
        if (fallbackBox) fallbackBox.style.display = "none";
        msg.style.color = "var(--success-dark)";
        msg.innerHTML = `<i class="fas fa-check-circle"></i> Free Home Sample Collection &amp; VIP Service available in ${pin}!`;
        updateVipBillSummary();
        return true;
    } else {
        isPincodeHomeEligible = false;
        if (fallbackBox) fallbackBox.style.display = "block";
        vipCenterVisitConfirmed = centerCb ? centerCb.checked : true;
        isPincodeVerified = vipCenterVisitConfirmed;

        msg.style.color = "#b45309";
        msg.innerHTML = `<i class="fas fa-hospital"></i> Home collection is not available in ${pin}. You can complete your VIP membership &amp; packages by visiting our Bahadurgarh Center.`;
        updateVipBillSummary();
        return isPincodeVerified;
    }
}

function handleVipCenterVisitToggle() {
    const cb = document.getElementById("vipCenterVisitCheckbox");
    vipCenterVisitConfirmed = cb ? cb.checked : false;
    if (!isPincodeHomeEligible) {
        isPincodeVerified = vipCenterVisitConfirmed;
    }
    updateVipBillSummary();
}

// =======================================================
// 7. PROMO CODE & VIP REFERRAL (NORMAL MODE)
// =======================================================
async function applyVipPromoOrRef() {
    const campVipNow = isCampVipActiveNow();

    const input = document.getElementById("vipCodeInput");
    const code = input.value.trim().toUpperCase();
    const msg = document.getElementById("vipCodeMsg");
    const btnApply = document.getElementById("btnApplyVipCode");
    const btnRemove = document.getElementById("btnRemoveVipCode");

    if (!code) {
        msg.style.color = "var(--danger)";
        msg.innerText = "Please enter a Promo Code.";
        return;
    }

    btnApply.disabled = true;
    btnApply.innerText = "Checking...";

    try {
        if (!db) throw new Error("Service unavailable");
        const billPreview = getComputedVipBill();

        const promoDoc = await db.collection("promo_codes").doc(code).get();
        if (promoDoc.exists) {
            const p = promoDoc.data();
            const st = String(p.status || "inactive").toLowerCase().trim();
            const applyOn = String(p.apply_on || "all").toLowerCase().trim();
            const allowCamp = p.allow_camp === true || applyOn === "camp";
            const userFilter = String(p.user_filter || "all").toLowerCase().trim();
            const usageRule = String(p.usage_rule || "unlimited").toLowerCase().trim();
            const minOrder = Number(p.min_order || 0);

            if (st !== "active") {
                msg.style.color = "var(--danger)";
                msg.innerText = "This promo code is expired or inactive.";
                return;
            }
            if (campVipNow) {
                if (!allowCamp) {
                    msg.style.color = "var(--danger)";
                    msg.innerText = "This promo code is not valid for Health Camp VIP Plans.";
                    return;
                }
            } else {
                if (applyOn !== "vip" && applyOn !== "all") {
                    msg.style.color = "var(--danger)";
                    msg.innerText = "This promo code is not valid for VIP Membership.";
                    return;
                }
            }
            if (billPreview.grossFee < minOrder) {
                msg.style.color = "var(--danger)";
                msg.innerText = `Minimum plan value ₹${minOrder} required for this code.`;
                return;
            }

            const uid = currentUser ? currentUser.uid : (firebase.auth().currentUser?.uid || "");
            const patPlan = String(currentPatient?.current_plan_status || currentPatient?.plan || "basic").toLowerCase().trim();
            const isVipUser = patPlan === "vip";

            if ((userFilter !== "all" || usageRule !== "unlimited") && !uid) {
                msg.style.color = "var(--danger)";
                msg.innerText = "Please login first to use this promo code.";
                return;
            }
            if (userFilter === "vip" && !isVipUser) {
                msg.style.color = "var(--danger)";
                msg.innerText = "This promo code is only for Active VIP Members.";
                return;
            }
            if (userFilter === "basic" && isVipUser) {
                msg.style.color = "var(--danger)";
                msg.innerText = "This promo code is only for Basic (Non-VIP) users.";
                return;
            }
            if (userFilter === "withdrawal_accepted") {
                let kycOk = String(currentPatient?.withdraw || "").toLowerCase() === "active" || currentPatient?.kyc_verified === true;
                if (!kycOk && uid) {
                    try {
                        const ks = await db.collection("withdrawal_profiles").doc(uid).get();
                        if (ks.exists && String(ks.data()?.status || "").toLowerCase() === "approved") kycOk = true;
                    } catch (e) {}
                }
                if (!kycOk) {
                    msg.style.color = "var(--danger)";
                    msg.innerText = "This promo code is only for Withdrawal-Accepted (KYC Approved) partners.";
                    return;
                }
            }
            if (usageRule === "one_time" || usageRule === "first_order") {
                const bSnap = await db.collection("bookings").where("uid", "==", uid).get();
                const nonCancelled = [];
                bSnap.forEach(d => {
                    const row = d.data() || {};
                    if (String(row.status || "").toLowerCase() !== "cancelled") nonCancelled.push(row);
                });
                const vs = await db.collection("vip_requests").doc(uid).get().catch(() => null);
                const vd = (vs && vs.exists) ? (vs.data() || {}) : null;
                const hasPriorVip = vd && ["active", "expired"].includes(String(vd.status || "").toLowerCase());

                if (usageRule === "first_order" && (nonCancelled.length > 0 || hasPriorVip)) {
                    msg.style.color = "var(--danger)";
                    msg.innerText = "This promo code is valid for First Order / New Customers only.";
                    return;
                }
                if (usageRule === "one_time") {
                    const usedBefore = nonCancelled.some(r => String(r.promo_code || "").toUpperCase() === code) ||
                        (vd && String(vd.status || "").toLowerCase() !== "rejected" && String(vd.promo_code_used || "").toUpperCase() === code);
                    if (usedBefore) {
                        msg.style.color = "var(--danger)";
                        msg.innerText = "You have already used this one-time promo code.";
                        return;
                    }
                }
            }

            appliedPromo = {
                code: code,
                apply_on: applyOn,
                allow_camp: allowCamp,
                user_filter: userFilter,
                usage_rule: usageRule,
                discount_type: String(p.discount_type || "flat").toLowerCase(),
                discount_value: Number(p.discount_value || 0),
                min_order: minOrder
            };
            appliedReferral = null;

            const label = appliedPromo.discount_type === "percent"
                ? `${appliedPromo.discount_value}% OFF`
                : `₹${appliedPromo.discount_value} OFF`;
            msg.style.color = "var(--success-dark)";
            msg.innerHTML = `<i class="fas fa-check-circle"></i> Promo Code Applied! ${label} discount added.`;
            input.readOnly = true;
            btnApply.style.display = "none";
            btnRemove.style.display = "inline-block";
            updateVipBillSummary();
            return;
        }

        // Legacy VIP referral code lookup removed (Promo codes only)

        msg.style.color = "var(--danger)";
        msg.innerText = "Code not matched. Please check and try again.";
    } catch (e) {
        msg.style.color = "var(--danger)";
        msg.innerText = "Unable to verify code right now. Please try again.";
    } finally {
        btnApply.disabled = false;
        btnApply.innerText = "Apply";
    }
}

function removeVipCode() {
    appliedPromo = null;
    appliedReferral = null;
    const input = document.getElementById("vipCodeInput");
    input.readOnly = false;
    input.value = "";
    document.getElementById("vipCodeMsg").innerHTML = "";
    document.getElementById("btnApplyVipCode").style.display = "inline-block";
    document.getElementById("btnRemoveVipCode").style.display = "none";
    updateVipBillSummary();
}

// =======================================================
// 8. BILL CALCULATION & SCREENSHOT COMPRESSION
// =======================================================
function getComputedVipBill() {
    const campVipActive = isCampVipActiveNow();
    const activeExtraRate = getActiveExtraMemberPrice();
    const campRate = selectedBasePlan === 2 ? Number(campConfig.vip_2_price || 0) : Number(campConfig.vip_1_price || 0);
    const hasCampRate = campVipActive && campRate > 0;

    if (hasCampRate) {
        const baseFee = campRate;
        const extraFee = extraMemberCount * activeExtraRate;
        const grossFee = baseFee + extraFee;
        const regularRefGross = (selectedBasePlan === 2 ? regularPrice2 : regularPrice1) + (extraMemberCount * regularExtraMemberPrice);
        let campDisc = 0;
        let campDiscLbl = "";
        if (appliedPromo && (appliedPromo.allow_camp === true || appliedPromo.apply_on === "camp") && grossFee >= Number(appliedPromo.min_order || 0)) {
            campDisc = appliedPromo.discount_type === "percent"
                ? Math.round((grossFee * appliedPromo.discount_value) / 100)
                : appliedPromo.discount_value;
            campDisc = Math.min(Math.max(0, campDisc), grossFee);
            campDiscLbl = `Camp Promo (${appliedPromo.code})`;
        }
        const finalPayable = Math.max(0, grossFee - campDisc);

        return {
            baseFee,
            extraFee,
            extraRate: activeExtraRate,
            grossFee,
            regularRefGross,
            discount: campDisc,
            discountLabel: campDiscLbl,
            finalPayable,
            isCampRateApplied: true
        };
    }

    const baseFee = selectedBasePlan === 2 ? regularPrice2 : regularPrice1;
    const extraFee = extraMemberCount * activeExtraRate;
    const grossFee = baseFee + extraFee;

    let discount = 0;
    let discountLabel = "";

    if (appliedPromo) {
        discount = appliedPromo.discount_type === "percent"
            ? Math.round((grossFee * appliedPromo.discount_value) / 100)
            : appliedPromo.discount_value;
        discount = Math.min(discount, grossFee);
        discountLabel = `Promo Code (${appliedPromo.code})`;
    }

    const finalPayable = Math.max(0, grossFee - discount);
    return {
        baseFee,
        extraFee,
        extraRate: activeExtraRate,
        grossFee,
        regularRefGross: grossFee,
        discount,
        discountLabel,
        finalPayable,
        isCampRateApplied: false
    };
}

function updateVipBillSummary() {
    const bill = getComputedVipBill();
    const totalMembers = getTotalSelectedMembers();

    document.getElementById("sumPlanLabel").innerText = totalMembers === 1
        ? (bill.isCampRateApplied ? "1 Member Camp VIP Plan (6 Months)" : "1 Member Individual VIP Plan (6 Months)")
        : (bill.isCampRateApplied ? `${totalMembers} Members Camp Family VIP Plan (6 Months)` : `${totalMembers} Members Family VIP Plan (6 Months)`);

    const baseLbl = document.getElementById("sumBaseLabel");
    if (baseLbl) {
        baseLbl.innerText = bill.isCampRateApplied
            ? `Camp VIP Plan (${selectedBasePlan} Member${selectedBasePlan > 1 ? "s" : ""}):`
            : "Base Plan Fee:";
    }
    document.getElementById("sumBasePrice").innerText = `₹${bill.baseFee.toLocaleString("en-IN")}`;

    const extraRow = document.getElementById("sumExtraMembersRow");
    const extraLbl = document.getElementById("sumExtraMembersLabel");
    const extraVal = document.getElementById("sumExtraMembersVal");
    if (extraRow && extraLbl && extraVal) {
        if (extraMemberCount > 0) {
            extraRow.style.display = "flex";
            extraLbl.innerText = `Extra Members (${extraMemberCount} × ₹${bill.extraRate.toLocaleString("en-IN")}):`;
            extraVal.innerText = `+₹${bill.extraFee.toLocaleString("en-IN")}`;
        } else {
            extraRow.style.display = "none";
        }
    }

    const modeEl = document.getElementById("sumCollectionMode");
    if (modeEl) {
        if (bill.isCampRateApplied) {
            modeEl.innerText = `Pay at Health Camp (${campConfig.area_name || "Camp"})`;
            modeEl.style.color = "#059669";
        } else if (!isPincodeHomeEligible) {
            modeEl.innerText = "Center Visit Only (No Home Collection)";
            modeEl.style.color = "#b45309";
        } else {
            modeEl.innerText = "Home / Center Collection Eligible";
            modeEl.style.color = "var(--primary)";
        }
    }

    const discRow = document.getElementById("sumDiscountRow");
    if (!bill.isCampRateApplied && bill.discount > 0) {
        discRow.style.display = "flex";
        document.getElementById("sumDiscountLabel").innerText = bill.discountLabel + ":";
        document.getElementById("sumDiscountVal").innerText = `-₹${bill.discount.toLocaleString("en-IN")}`;
    } else if (!bill.isCampRateApplied && appliedReferral) {
        discRow.style.display = "flex";
        document.getElementById("sumDiscountLabel").innerText = `Referral Bonus (${appliedReferral.code}):`;
        document.getElementById("sumDiscountVal").innerText = `+₹${VIP_REFERRAL_SELF_REWARD} Wallet on Activation`;
    } else {
        discRow.style.display = "none";
    }

    document.getElementById("sumFinalPayable").innerText = bill.finalPayable.toLocaleString("en-IN");
}

function bindScreenshotInputs() {
    const fileEl = document.getElementById("vipSsFile");
    if (fileEl) {
        fileEl.addEventListener("change", async (e) => {
            const file = e.target.files[0];
            if (!file) { uploadedScreenshotBase64 = ""; return; }
            try { uploadedScreenshotBase64 = await compressImageFile(file, 700); } catch (err) { uploadedScreenshotBase64 = ""; }
        });
    }

    const addFileEl = document.getElementById("addVipSsFile");
    if (addFileEl) {
        addFileEl.addEventListener("change", async (e) => {
            const file = e.target.files[0];
            if (!file) { addMemberScreenshotBase64 = ""; return; }
            try { addMemberScreenshotBase64 = await compressImageFile(file, 700); } catch (err) { addMemberScreenshotBase64 = ""; }
        });
    }
}

// =======================================================
// 9. SUBMIT VIP APPLICATION (6 MONTHS VALIDITY)
// =======================================================
async function submitVipApplication() {
    if (!db || !currentUser) {
        return showMsg("Please login again to submit your VIP application.", "Login Required");
    }

    const totalMembers = getTotalSelectedMembers();
    const collectedMembers = [];
    const seenNamesLower = new Set();

    for (let idx = 0; idx < totalMembers; idx++) {
        const num = idx + 1;
        const name = String(document.getElementById(`vipMemName_${idx}`)?.value || "").trim();
        const dobInp = document.getElementById(`vipMemDob_${idx}`);
        const daySel = document.getElementById(`vipMemDobDay_${idx}`);
        const monthSel = document.getElementById(`vipMemDobMonth_${idx}`);
        const yearSel = document.getElementById(`vipMemDobYear_${idx}`);

        let dob = String(dobInp?.value || "").trim();
        if (!dob && daySel && monthSel && yearSel && daySel.value && monthSel.value && yearSel.value) {
            dob = `${yearSel.value}-${monthSel.value}-${daySel.value}`;
        }

        const gender = String(document.getElementById(`vipMemGender_${idx}`)?.value || "").trim();

        if (!name) return showMsg(`Please enter Full Name for Member ${num}.`, "Member Name Required");
        if (!dob) return showMsg(`Please select Date of Birth for ${name} (Member ${num}).`, "Date of Birth Required");
        const age = calcAgeFromDob(dob);
        if (age === "" || age < 0 || age > 120) {
            return showMsg(`Please select a valid Date of Birth for ${name}.`, "Invalid Date of Birth");
        }
        if (!gender) return showMsg(`Please select Gender for ${name} (Member ${num}).`, "Gender Required");

        const nameKey = name.toLowerCase();
        if (seenNamesLower.has(nameKey)) {
            return showMsg(`Duplicate member name "${name}" detected. Each VIP member must have a unique name.`, "Duplicate Member");
        }
        seenNamesLower.add(nameKey);

        collectedMembers.push({
            id: `vip_mem_${num}_${Date.now()}`,
            name: name,
            dob: dob,
            age: age,
            gender: gender,
            is_vip_member: true,
            vip_locked: true
        });
    }

    const mobile = document.getElementById("vipMobile").value.trim();
    const email = document.getElementById("vipEmail").value.trim().toLowerCase();
    const area = document.getElementById("vipArea").value.trim();
    const addressLine = document.getElementById("vipAddress").value.trim();
    const city = document.getElementById("vipCity").value.trim();
    const district = document.getElementById("vipDistrict").value.trim();
    const state = document.getElementById("vipState").value.trim();
    const pincode = document.getElementById("vipPincode").value.trim().replace(/\D/g, "");
    const utr = String(document.getElementById("vipUtrInput")?.value || "").trim();

    if (!area) return showMsg("Please enter your Sector / Colony / Local Area.", "Area Required");
    if (!addressLine) return showMsg("Please enter your House No, Street & Landmark.", "Address Required");
    if (!city) return showMsg("Please enter your City / Town.", "City Required");

    const pinValid = verifyVipPincode(false);
    if (!pinValid) {
        return showMsg("Please enter a valid 6-digit pincode (or confirm Center Visit if your pincode is outside home collection area).", "Pincode / Mode Required");
    }

    const bill = getComputedVipBill();
    const effectivePayMode = bill.isCampRateApplied ? "camp_desk" : selectedPayMode;

    const isOnlineCashfree = (!bill.isCampRateApplied && (effectivePayMode === "online_cashfree" || effectivePayMode === "online_upi"));

    const btn = document.getElementById("btnSubmitVipApp");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting Application...';

    try {
        const primaryMember = collectedMembers[0];
        const userId = (currentPatient && currentPatient.user_id) || localStorage.getItem("bhavya_user_id") || generateCustomUserId(primaryMember.name, mobile);
        const membersNamesArray = collectedMembers.map(m => m.name);

        const fulfillmentMode = bill.isCampRateApplied
            ? "home_or_center"
            : (isPincodeHomeEligible ? "home_or_center" : "center_only");

        const fullFormattedAddress = [addressLine, area, city, district, state].filter(Boolean).join(", ");

        const payModeLabels = {
            camp_desk: `Pay at Health Camp (${campConfig.area_name || "Camp Desk"})`,
            online_cashfree: "Online Payment (Cashfree)",
            online_upi: "Online Payment (Cashfree)",
            center_cash: "Pay at Center / Collection"
        };

        const vipDetailsObj = {
            member_count: totalMembers,
            base_plan_count: selectedBasePlan,
            extra_member_count: extraMemberCount,
            validity_months: VIP_VALIDITY_MONTHS,
            member1_name: collectedMembers[0]?.name || "",
            member1_id: `${userId}_M1`,
            member2_name: collectedMembers[1]?.name || "",
            member2_id: collectedMembers[1] ? `${userId}_M2` : "",
            member3_name: collectedMembers[2]?.name || "",
            member3_id: collectedMembers[2] ? `${userId}_M3` : "",
            members_list: collectedMembers.map((m, idx) => ({
                ...m,
                member_id: `${userId}_M${idx + 1}`
            })),
            vip_status: "pending",
            fulfillment_mode: fulfillmentMode,
            camp_mode_applied: bill.isCampRateApplied,
            camp_area: bill.isCampRateApplied ? (campConfig.area_name || "") : ""
        };

        const defaultEntitlements = {
            discount_enabled: true,
            include_blood_pkg: true,
            include_ecg_pft_pkg: true
        };

        const existingSavedMembers = Array.isArray(currentPatient && currentPatient.saved_members)
            ? [...currentPatient.saved_members]
            : [];

        const mergedSavedMembers = [...collectedMembers];
        existingSavedMembers.forEach(em => {
            const emNameLow = String(em.name || "").trim().toLowerCase();
            if (!emNameLow || seenNamesLower.has(emNameLow)) return;
            mergedSavedMembers.push({
                ...em,
                is_vip_member: false,
                vip_locked: false
            });
        });

        const existingSavedAddresses = Array.isArray(currentPatient && currentPatient.saved_addresses)
            ? [...currentPatient.saved_addresses]
            : [];
        const vipAddrObj = {
            id: (existingSavedAddresses[0] && existingSavedAddresses[0].id) || "addr_default_1",
            label: (existingSavedAddresses[0] && existingSavedAddresses[0].label) || "Home",
            area: area,
            city: city,
            pincode: pincode,
            address_line: addressLine,
            full_address: `${addressLine}, ${area}`,
            lat: vipGeoData.lat || "",
            lng: vipGeoData.lng || "",
            map_link: vipGeoData.map_link || ""
        };
        const mergedSavedAddresses = existingSavedAddresses.length > 0
            ? [vipAddrObj, ...existingSavedAddresses.slice(1)]
            : [vipAddrObj];

        const reqPayload = {
            uid: currentUser.uid,
            user_id: userId,
            patient_name: primaryMember.name,
            patient_dob: primaryMember.dob,
            patient_age: primaryMember.age,
            patient_gender: primaryMember.gender,
            mobile: mobile,
            email: email,
            area: area,
            address: fullFormattedAddress,
            street_address: addressLine,
            city: city,
            district: district,
            state: state,
            pincode: pincode,
            fulfillment_mode: fulfillmentMode,
            validity_months: VIP_VALIDITY_MONTHS,
            members: membersNamesArray,
            members_details: collectedMembers,
            member_count: totalMembers,
            base_plan_count: selectedBasePlan,
            extra_member_count: extraMemberCount,
            extra_member_rate: bill.extraRate,
            vip_entitlements: defaultEntitlements,
            regular_price: bill.regularRefGross,
            discount_amount: bill.isCampRateApplied ? Math.max(0, bill.regularRefGross - bill.finalPayable) : bill.discount,
            amount_paid: bill.finalPayable,
            booking_source: bill.isCampRateApplied ? "camp" : "online",
            camp_mode_applied: bill.isCampRateApplied,
            camp_area: bill.isCampRateApplied ? (campConfig.area_name || "") : "",
            promo_code_used: (!bill.isCampRateApplied && appliedPromo) ? appliedPromo.code : "",
            referral_code_used: "",
            referrer_uid: "",
            referrer_user_id: "",
            vip_ref_self_bonus: 0,
            vip_ref_referrer_bonus: 0,
            vip_referral_credited: false,
            payment_mode: isOnlineCashfree ? "online_cashfree" : effectivePayMode,
            payment_mode_label: payModeLabels[effectivePayMode] || effectivePayMode,
            payment_status: "DUE",
            payment_id: isOnlineCashfree ? "CASHFREE_PENDING" : payModeLabels[effectivePayMode],
            payment_screenshot: "",
            status: "pending",
            admin_remarks: "",
            created_at: firebase.firestore.FieldValue.serverTimestamp()
        };

        if (vipGeoData.lat && vipGeoData.lng) {
            reqPayload.location_lat = vipGeoData.lat;
            reqPayload.location_lng = vipGeoData.lng;
            reqPayload.map_link = vipGeoData.map_link;
        }

        await db.collection("vip_requests").doc(currentUser.uid).set(reqPayload);

        const patientUpdate = {
            user_id: userId,
            referral_code: (currentPatient && currentPatient.referral_code) || userId,
            name: primaryMember.name,
            patient_name: primaryMember.name,
            dob: primaryMember.dob,
            age: primaryMember.age,
            gender: primaryMember.gender,
            email: email || (currentPatient && currentPatient.email) || "",
            area: area,
            address: addressLine,
            city: city,
            city_village: city,
            district: district,
            state: state,
            pincode: pincode,
            saved_members: mergedSavedMembers,
            saved_addresses: mergedSavedAddresses,
            current_plan_status: "pending",
            plan: "pending",
            vip_rejection_notice: "",
            vip_expiry_notice: "",
            vipMembers: membersNamesArray,
            vip_member_count: totalMembers,
            vip_entitlements: defaultEntitlements,
            vip_details: vipDetailsObj,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };

        if (vipGeoData.lat && vipGeoData.lng) {
            patientUpdate.location_lat = vipGeoData.lat;
            patientUpdate.location_lng = vipGeoData.lng;
            patientUpdate.map_link = vipGeoData.map_link;
        }

        await db.collection("patients").doc(currentUser.uid).set(patientUpdate, { merge: true });

        collectedMembers.forEach(m => {
            db.collection("patients").doc(currentUser.uid).collection("members").doc(m.id).set({
                ...m,
                uid: currentUser.uid,
                mobile: mobile,
                updated_at: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true }).catch(() => {});
        });

        syncPublicReferralCode((currentPatient && currentPatient.referral_code) || userId, currentUser.uid, userId);

        if (!bill.isCampRateApplied && appliedPromo && appliedPromo.code) {
            db.collection("promo_codes").doc(appliedPromo.code).update({
                used_count: firebase.firestore.FieldValue.increment(1)
            }).catch(() => {});
        }

        const membersEmailList = collectedMembers
            .map((m, i) => `${i + 1}. ${m.name} (${m.age} Yrs / ${m.gender}, DOB: ${m.dob})`)
            .join("<br>");

        const campWarningHtml = bill.isCampRateApplied
            ? `<p style="background:#fffbeb;border:1px solid #f59e0b;color:#92400e;padding:10px;border-radius:8px;font-size:12.5px;"><b>Important Camp Policy:</b> Payment must be made at the camp desk only. 6-Month VIP membership activates after visiting the camp, unlocking all full VIP benefits.</p>`
            : "";

        const centerNoteHtml = fulfillmentMode === "center_only"
            ? `<p style="background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;padding:10px;border-radius:8px;font-size:12.5px;"><b>Collection Mode:</b> Center Visit Only — Bhavya Diagnostics, Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh, Haryana – 124507 (No Home Collection for pincode ${escapeHtml(pincode)}).</p>`
            : "";

        const refRewardHtml = (!bill.isCampRateApplied && appliedReferral)
            ? `<li><b>Referral Code Used:</b> ${escapeHtml(appliedReferral.code)} (₹${VIP_REFERRAL_SELF_REWARD} wallet reward for you &amp; ₹${VIP_REFERRAL_REFERRER_REWARD} for referrer upon VIP activation)</li>`
            : "";

        const summaryHtml = `
            <div style="font-family:Arial,sans-serif;max-width:580px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                <div style="background:#0f172a;color:#facc15;padding:18px 22px;">
                    <h2 style="margin:0;font-size:19px;">👑 Bhavya 6-Month VIP Membership Application</h2>
                    <p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">Applicant: <b>${escapeHtml(primaryMember.name)}</b> (${escapeHtml(userId)})</p>
                </div>
                <div style="padding:18px 22px;color:#1e293b;font-size:13.5px;line-height:1.6;">
                    ${campWarningHtml}
                    ${centerNoteHtml}
                    <ul style="padding-left:18px;">
                        <li><b>Plan:</b> ${totalMembers} Member${totalMembers > 1 ? "s" : ""} VIP Plan (6 Months) ${bill.isCampRateApplied ? `(Health Camp: ${escapeHtml(campConfig.area_name || "Camp")})` : ""}</li>
                        <li><b>Covered Members (Locked):</b><br>${membersEmailList}</li>
                        <li><b>Mobile:</b> ${escapeHtml(mobile)}</li>
                        <li><b>Address:</b> ${escapeHtml(fullFormattedAddress)} - ${escapeHtml(pincode)}</li>
                        <li><b>Payable Amount:</b> ₹${bill.finalPayable}</li>
                        <li><b>Payment Mode:</b> ${escapeHtml(payModeLabels[effectivePayMode])} ${(effectivePayMode === "online_upi" && utr) ? `(UTR: ${escapeHtml(utr)})` : ""}</li>
                        ${refRewardHtml}
                    </ul>
                    <p style="font-size:12px;color:#64748b;">Bhavya Diagnostics • Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh – 124507 • Helpline: 89501 12467</p>
                </div>
            </div>`;

        if (isOnlineCashfree && bill.finalPayable > 0) {
            localStorage.setItem("bhavya_plan_cache", "pending");
            try { sessionStorage.removeItem("bhavya_vip_camp_mode"); } catch (e) {}
            await startVipCashfreeFlow("vip_new", null, bill.finalPayable, {
                name: primaryMember.name, userId, email, mobile, totalMembers, summaryHtml
            });
            return;
        }

        await sendAutoEmail({
            to: "contact@bhavyadiagnostics.com",
            subject: `👑 New 6-Month VIP Application: ${primaryMember.name} (${totalMembers}M — ₹${bill.finalPayable})${bill.isCampRateApplied ? " [CAMP]" : ""}`,
            html: summaryHtml
        });

        if (email && email.includes("@")) {
            await sendAutoEmail({
                to: email,
                subject: "Bhavya 6-Month VIP Application Received - Bhavya Diagnostics",
                html: summaryHtml
            });
        }

        queuePushNotification({
            uid: currentUser.uid,
            mobile: mobile,
            title: "VIP Application Received 👑",
            body: bill.isCampRateApplied
                ? "Your 6-Month Camp VIP application is submitted. Visit the Health Camp desk to complete payment & activation."
                : "Your 6-Month Bhavya VIP application is pending verification. Your VIP Card will unlock once approved.",
            url: "/patient_dashboard/patient_dashboard.html",
            type: "vip"
        });

        localStorage.setItem("bhavya_plan_cache", "pending");
        try { sessionStorage.removeItem("bhavya_vip_camp_mode"); } catch (e) {}

        const finalAlertMsg = bill.isCampRateApplied
            ? `6-Month Camp VIP Application submitted for ${totalMembers} Member Plan (₹${bill.finalPayable})!\n\nPayment must be made at the Health Camp desk only. VIP membership & full benefits will activate after visiting the camp.`
            : `6-Month VIP Application submitted for ${totalMembers} Member Plan (₹${bill.finalPayable})!\n\nYour VIP members have been saved & locked in your profile. Once payment is verified by Admin, your VIP ID Card and benefits will unlock.`;

        await showMsg(finalAlertMsg, "🎉 VIP Application Submitted");
        window.location.href = "../patient_dashboard/patient_dashboard.html";
    } catch (err) {
        console.error("VIP submit error:", err);
        showMsg("Could not submit VIP application: " + err.message, "Submission Error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-crown"></i> Submit VIP Membership Application';
    }
}

// =======================================================
// 10. V8M.10 CASHFREE ONLINE PAYMENT (VIP NEW & ADD MEMBER)
// =======================================================
const V8M10_EDGE = "https://bhavya-v8m-edge-979254809111.asia-south1.run.app";
let v8m10Busy = false;

function loadCashfreeSdkV3() {
    if (typeof window.Cashfree === "function") return Promise.resolve(window.Cashfree({ mode: "production" }));
    return new Promise((resolve, reject) => {
        const sc = document.createElement("script");
        sc.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
        sc.onload = () => {
            if (typeof window.Cashfree === "function") resolve(window.Cashfree({ mode: "production" }));
            else reject(new Error("Cashfree SDK unavailable"));
        };
        sc.onerror = () => reject(new Error("Could not load Cashfree checkout"));
        document.head.appendChild(sc);
    });
}

async function v8m10Call(route, payload) {
    if (!currentUser) throw new Error("LOGIN_REQUIRED");
    const token = await currentUser.getIdToken();
    const res = await fetch(V8M10_EDGE + route, {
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
        err.http = res.status;
        throw err;
    }
    return data;
}

async function refreshPendingVipOnlinePayBox(patient) {
    const box = document.getElementById("vipPendingOnlinePayBox");
    if (!box || !db || !currentUser) return;
    try {
        const snap = await db.collection("vip_requests").doc(currentUser.uid).get();
        if (!snap.exists) { box.style.display = "none"; return; }
        const r = snap.data();
        const isEligibleOnline = r.status === "pending" && !r.camp_mode_applied &&
            String(r.booking_source || "online").toLowerCase() === "online" &&
            String(r.payment_status || "DUE").toUpperCase() !== "PAID" &&
            !r.refund_status && Number(r.amount_paid || 0) > 0;

        if (!isEligibleOnline) { box.style.display = "none"; return; }
        const amt = Number(r.amount_paid || 0);
        const hasLock = !!r.payment_lock;
        box.style.display = "block";
        box.innerHTML = `
            <div style="font-size:13.5px; font-weight:800; color:#1e3a8a; margin-bottom:6px;">
                <i class="fas fa-bolt" style="color:#f59e0b;"></i> ${hasLock ? "Online Payment In Progress" : "Activate Your VIP Instantly via Online Payment"}
            </div>
            <div style="font-size:12px; color:#334155; margin-bottom:10px; line-height:1.5;">
                ${hasLock
                    ? "Your previous online payment session is still open. Click below to resume payment immediately or check status."
                    : ("Pay <strong>₹" + amt.toLocaleString("en-IN") + "</strong> via UPI / Card / Net Banking to unlock your 6-Month VIP ID Card immediately.")}
            </div>
            <button type="button" id="btnPendingVipPayOnline" class="btn-submit-vip" style="margin-top:0; padding:12px 16px; font-size:14px; background:linear-gradient(135deg,#0056b3,#2563eb); box-shadow:none;" onclick="startVipCashfreeFlow('vip_new', null, ${amt})">
                <i class="fas fa-bolt"></i> ${hasLock ? ("Resume / Pay ₹" + amt.toLocaleString("en-IN") + " Online") : ("Pay ₹" + amt.toLocaleString("en-IN") + " Online Now")}
            </button>
            <div id="vipPendingPayStatusNote" style="font-size:11.5px; font-weight:700; color:#475569; margin-top:7px;"></div>
        `;
    } catch (e) {
        box.style.display = "none";
    }
}

window.startVipCashfreeFlow = async function (kind, reqId, expectedHint, meta) {
    if (v8m10Busy) return;
    if (!currentUser) return showMsg("Please login again to pay online.", "Login Required");
    v8m10Busy = true;
    const statusNote = document.getElementById("vipPendingPayStatusNote");
    const setNote = (txt) => { if (statusNote) statusNote.innerText = txt; };

    try {
        const basePayload = kind === "vip_add" ? { kind: "vip_add", req_id: reqId } : { kind: "vip_new" };
        setNote("Checking payment eligibility...");

        let rev;
        try {
            rev = await v8m10Call("/vip-review", basePayload);
        } catch (err) {
            // If locked or already paid, check status / reconcile first
            const st = await v8m10Call("/vip-status", basePayload);
            if (st.state === "PAID") {
                await handleVipOnlineSuccess(kind, expectedHint, meta);
                return;
            }
            if (st.state === "WAIT") {
                rev = await v8m10Call("/vip-review", basePayload);
            } else if (st.state === "WAITING" || st.state === "PENDING" || st.state === "ATTEMPT_ENDED") {
                setNote("Previous payment attempt is still verifying. Please wait 1-2 minutes and tap Check Status again.");
                await showMsg("Your previous payment session is still active or verifying with the bank. If you already paid, wait 1 minute and click Check Status. If not paid, you can retry once the session expires (~20 min).", "Payment Verification In Progress");
                return;
            } else if (st.state === "REFUND_REVIEW") {
                await showMsg("This payment is under review. Please call/WhatsApp Bhavya Diagnostics at 89501 12467.", "Review Required");
                return;
            } else {
                throw err;
            }
        }

        if (rev.state === "WAIT") {
            rev = await v8m10Call("/vip-review", basePayload);
        }
        if (rev.state === "PAID") {
            await handleVipOnlineSuccess(kind, expectedHint, meta);
            return;
        }
        if (rev.state === "PENDING") {
            setNote("Bank confirmation pending. Please do not pay again — wait 1-2 minutes and tap again.");
            await showMsg("Your previous payment is pending confirmation from the bank. Do NOT pay again — wait 1-2 minutes and click the button again to check status.", "Bank Confirmation Pending");
            return;
        }
        if (rev.state === "WAITING" || rev.state === "ATTEMPT_ENDED") {
            setNote("Previous payment session is about to expire. Please wait 2 minutes and tap again.");
            await showMsg("Your previous payment session is nearly expired. Wait 2 minutes and tap again to start a fresh payment.", "Session Expiring");
            return;
        }
        if (rev.state === "REFUND_REVIEW" || rev.state === "CLOSED_REVIEW") {
            await showMsg("This payment is under review. Please call/WhatsApp Bhavya Diagnostics at 89501 12467.", "Review Required");
            return;
        }
        if (rev.state !== "READY" || !rev.amount) {
            throw new Error(rev.state || "NOT_READY");
        }

        const verifiedAmount = Number(rev.amount);
        setNote("Opening secure Cashfree checkout for ₹" + verifiedAmount.toLocaleString("en-IN") + "...");
        const startPayload = { ...basePayload, expected: verifiedAmount };
        const started = await v8m10Call("/vip-start", startPayload);
        if (started.state !== "ACTIVE" || !started.session) {
            throw new Error(started.state || "START_FAILED");
        }

        const cf = await loadCashfreeSdkV3();
        await cf.checkout({ paymentSessionId: started.session, redirectTarget: "_modal" });

        // Poll /vip-status to confirm instant auto-activation
        setNote("Verifying payment with Cashfree...");
        let finalState = "WAITING";
        for (let attempt = 0; attempt < 4; attempt++) {
            const st = await v8m10Call("/vip-status", basePayload);
            finalState = st.state;
            if (finalState === "PAID" || finalState === "REFUND_REVIEW" || finalState === "WAIT") break;
            await new Promise(r => setTimeout(r, 2500));
        }

        if (finalState === "PAID") {
            await handleVipOnlineSuccess(kind, verifiedAmount, meta);
        } else if (finalState === "REFUND_REVIEW") {
            await showMsg("Payment received and flagged for review. Our team will contact you shortly or call 89501 12467.", "Payment Under Review");
        } else {
            setNote("Payment not confirmed yet. Tap Check Status after completing UPI/Card payment.");
            await showMsg("Payment is not confirmed yet. If amount was deducted, wait 1 minute and tap 'Check Online Payment Status' — your VIP will activate automatically without paying again.", "Payment Pending");
            if (kind === "vip_new" && currentPatient) refreshPendingVipOnlinePayBox(currentPatient);
        }
    } catch (e) {
        console.error("V8M.10 VIP payment error:", e);
        setNote("Could not start online payment right now.");
        await showMsg("Online payment could not be completed right now (" + (e.state || e.message || "Error") + "). You can retry from the button below or call 89501 12467.", "Online Payment");
        if (kind === "vip_new" && currentPatient) refreshPendingVipOnlinePayBox(currentPatient);
    } finally {
        v8m10Busy = false;
    }
};

async function handleVipOnlineSuccess(kind, amount, meta) {
    localStorage.setItem("bhavya_plan_cache", "vip");
    try {
        if (kind === "vip_new" && meta) {
            await sendAutoEmail({
                to: "contact@bhavyadiagnostics.com",
                subject: `👑 VIP AUTO-ACTIVATED (Cashfree ₹${amount}): ${meta.name} (${meta.totalMembers}M)`,
                html: meta.summaryHtml || `<p>6-Month VIP auto-activated via Cashfree for <b>${escapeHtml(meta.name)}</b> (₹${amount}).</p>`
            });
            if (meta.email && meta.email.includes("@")) {
                await sendAutoEmail({
                    to: meta.email,
                    subject: "👑 Your 6-Month Bhavya VIP Membership is ACTIVE! - Bhavya Diagnostics",
                    html: `<p>Dear <b>${escapeHtml(meta.name)}</b>,</p><p>Your payment of <b>₹${amount}</b> has been verified via Cashfree and your <b>6-Month Bhavya VIP Membership</b> is now <b>ACTIVE</b>! Open your Patient Dashboard to view your VIP ID Card and book tests at up to 50% OFF.</p>`
                });
            }
            queuePushNotification({
                uid: currentUser.uid,
                mobile: meta.mobile || "",
                title: "👑 Bhavya VIP Membership ACTIVE!",
                body: `Payment of ₹${amount} verified! Your 6-Month VIP ID Card & benefits are now live.`,
                url: "/patient_dashboard/patient_dashboard.html",
                type: "vip"
            });
        } else if (kind === "vip_add" && meta) {
            await sendAutoEmail({
                to: "contact@bhavyadiagnostics.com",
                subject: `👑 VIP Member Auto-Added (Cashfree ₹${amount}): ${meta.name} — ${meta.pName}`,
                html: `<p><b>${escapeHtml(meta.name)}</b> was auto-added to <b>${escapeHtml(meta.pName)}</b>'s Active VIP Plan via Cashfree (₹${amount}).</p>`
            });
            queuePushNotification({
                uid: currentUser.uid,
                mobile: meta.mobile || "",
                title: `👑 ${meta.name} Added to Your VIP Plan!`,
                body: `Payment of ₹${amount} verified! ${meta.name} is now live on your VIP ID Card.`,
                url: "/patient_dashboard/patient_dashboard.html",
                type: "vip"
            });
        }
    } catch (e) {}

    if (kind === "vip_new") {
        await showMsg(`Payment of ₹${Number(amount || 0).toLocaleString("en-IN")} verified!

Your 6-Month Bhavya VIP Membership & Official VIP ID Card are now ACTIVE!`, "🎉 VIP Activated!");
        window.location.href = "../patient_dashboard/patient_dashboard.html";
    } else {
        await showMsg(`Payment of ₹${Number(amount || 0).toLocaleString("en-IN")} verified!

The new family member has been added to your Active VIP Plan and ID Card!`, "🎉 VIP Member Added!");
    }
}


// =======================================================
// VIP FORM UPGRADE: STOP PINCODE AUTOFILL IN REFERRAL + DIRECT AGE (Y/M/D)
// =======================================================
(function initBhvVipFormProUpgrades() {
    // 1. Prevent browser from autofilling Pincode into #vipCodeInput
    function guardReferralCodeInput() {
        const refEl = document.getElementById("vipCodeInput");
        if (!refEl || refEl.dataset.bhvPinGuard) return;
        refEl.dataset.bhvPinGuard = "1";
        refEl.setAttribute("autocomplete", "new-password");
        refEl.setAttribute("name", "vip_ref_promo_no_pin");
        refEl.setAttribute("data-lpignore", "true");

        const clearIfPincode = () => {
            const pin = String(document.getElementById("vipPincode")?.value || "").replace(/\D/g, "");
            const val = String(refEl.value || "").trim();
            if (!val) return;
            if ((pin && val === pin) || (/^\d{6}$/.test(val) && !appliedPromo && !appliedReferral)) {
                refEl.value = "";
            }
        };
        setTimeout(clearIfPincode, 250);
        setTimeout(clearIfPincode, 900);
        setTimeout(clearIfPincode, 1800);
        refEl.addEventListener("focus", clearIfPincode);
        refEl.addEventListener("change", clearIfPincode);
        const pinEl = document.getElementById("vipPincode");
        if (pinEl) pinEl.addEventListener("input", () => setTimeout(clearIfPincode, 80));
    }

    // 2. Compute valid YYYY-MM-DD DOB from Direct Age (Years / Months / Days)
    function computeDobFromAgeParts(y, m, d) {
        const yrs = Math.max(0, Math.min(120, parseInt(y || "0", 10) || 0));
        const mos = Math.max(0, Math.min(11, parseInt(m || "0", 10) || 0));
        const dys = Math.max(0, Math.min(31, parseInt(d || "0", 10) || 0));
        if (yrs === 0 && mos === 0 && dys === 0) return "";
        const dt = new Date();
        dt.setFullYear(dt.getFullYear() - yrs);
        dt.setMonth(dt.getMonth() - mos);
        dt.setDate(dt.getDate() - dys);
        if (dt.getTime() > Date.now()) return "";
        const yyyy = dt.getFullYear();
        const mm = String(dt.getMonth() + 1).padStart(2, "0");
        const dd = String(dt.getDate()).padStart(2, "0");
        return `${yyyy}-${mm}-${dd}`;
    }

    // 3. Inject editable "OR Direct Age (Years / Months / Days)" synced with prefilled DOB/Age
    function fillAgeInputsFromDate(card, dateInp, yEl, mEl, dEl, force) {
        if (!card || !dateInp || !yEl || !mEl || !dEl) return;
        if (card.dataset.bhvAgeSyncing === "1") return;
        if (!force && card.dataset.bhvAgeEdited === "1") return;
        const dobVal = String(dateInp.value || "").trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dobVal)) return;
        if (!force && card.dataset.bhvPrefilledDob === dobVal && (yEl.value !== "" || mEl.value !== "" || dEl.value !== "")) return;

        let parts = null;
        if (dateInp.id === "vipMemDob_0" && window.__bhvVipPrimaryAge && window.__bhvVipPrimaryAge.dob === dobVal && window.__bhvVipPrimaryAge.years !== "") {
            parts = {
                years: window.__bhvVipPrimaryAge.years,
                months: window.__bhvVipPrimaryAge.months || 0,
                days: window.__bhvVipPrimaryAge.days || 0
            };
        } else if (typeof bhvVipAgePartsFromDob === "function") {
            parts = bhvVipAgePartsFromDob(dobVal);
        }
        if (!parts || parts.years === "") return;
        yEl.value = String(parts.years);
        mEl.value = parts.months > 0 ? String(parts.months) : "";
        dEl.value = parts.days > 0 ? String(parts.days) : "";
        card.dataset.bhvPrefilledDob = dobVal;
    }

    function enhanceDobCardsWithDirectAge() {
        document.querySelectorAll(".dob-easy-card").forEach((card) => {
            const dateInp = card.querySelector('input[type="date"]');
            if (!dateInp) return;

            let wrap = card.querySelector(".vip-direct-age-wrap");
            if (wrap) {
                fillAgeInputsFromDate(
                    card, dateInp,
                    wrap.querySelector(".vip-age-y"),
                    wrap.querySelector(".vip-age-m"),
                    wrap.querySelector(".vip-age-d"),
                    false
                );
                return;
            }

            wrap = document.createElement("div");
            wrap.className = "vip-direct-age-wrap";
            wrap.innerHTML = `
                <div class="vip-direct-age-divider"><i></i><span>OR ENTER / EDIT AGE DIRECTLY</span><i></i></div>
                <div class="vip-direct-age-grid">
                    <div><label>Years</label><input type="number" class="vip-age-y" inputmode="numeric" min="0" max="120" placeholder="e.g. 32"></div>
                    <div><label>Months</label><input type="number" class="vip-age-m" inputmode="numeric" min="0" max="11" placeholder="0"></div>
                    <div><label>Days</label><input type="number" class="vip-age-d" inputmode="numeric" min="0" max="31" placeholder="0"></div>
                </div>
            `;
            card.appendChild(wrap);

            const yEl = wrap.querySelector(".vip-age-y");
            const mEl = wrap.querySelector(".vip-age-m");
            const dEl = wrap.querySelector(".vip-age-d");

            const onAgeType = () => {
                card.dataset.bhvAgeEdited = "1";
                if (dateInp.id === "vipMemDob_0") window.__bhvVipMember1DobTouched = true;
                const dobStr = computeDobFromAgeParts(yEl.value, mEl.value, dEl.value);
                if (!dobStr) return;
                card.dataset.bhvAgeSyncing = "1";
                try {
                    dateInp.value = dobStr;
                    card.dataset.bhvPrefilledDob = dobStr;
                    dateInp.dispatchEvent(new Event("change", { bubbles: true }));
                    dateInp.dispatchEvent(new Event("input", { bubbles: true }));
                } finally {
                    card.dataset.bhvAgeSyncing = "";
                }
            };

            [yEl, mEl, dEl].forEach(el => el.addEventListener("input", onAgeType));

            dateInp.addEventListener("change", (ev) => {
                if (card.dataset.bhvAgeSyncing === "1") return;
                if (ev && ev.isTrusted && dateInp.id === "vipMemDob_0") {
                    window.__bhvVipMember1DobTouched = true;
                }
                fillAgeInputsFromDate(card, dateInp, yEl, mEl, dEl, true);
            });

            if (dateInp.id === "vipMemDob_0") {
                card.querySelectorAll("select").forEach(sel => {
                    sel.addEventListener("change", () => {
                        window.__bhvVipMember1DobTouched = true;
                        setTimeout(() => fillAgeInputsFromDate(card, dateInp, yEl, mEl, dEl, true), 20);
                    });
                });
            }

            fillAgeInputsFromDate(card, dateInp, yEl, mEl, dEl, false);
        });
    }
    window.__bhvSyncVipDirectAge = enhanceDobCardsWithDirectAge;

    function runAll() {
        guardReferralCodeInput();
        enhanceDobCardsWithDirectAge();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", runAll);
    else runAll();
    setTimeout(runAll, 600);

    const obs = new MutationObserver(() => enhanceDobCardsWithDirectAge());
    obs.observe(document.documentElement, { childList: true, subtree: true });
})();


// VIP6: Show expiry warning ONLY when adding a new member on a different date than VIP start_date
(function initBhvVipAddDiffDateNote() {
    function toIsoDate(raw) {
        const s = String(raw || "").trim();
        let m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
        if (m) return `${m[3]}-${m[2]}-${m[1]}`;
        m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (m) return `${m[1]}-${m[2]}-${m[3]}`;
        return "";
    }
    function syncDiffDateNote() {
        const note = document.getElementById("addVipDiffDateExpiryNote");
        if (!note) return;
        const p = (typeof currentPatient !== "undefined" && currentPatient) ? currentPatient : null;
        const plan = String((p && (p.current_plan_status || p.plan)) || "").toLowerCase();
        const vd = (p && p.vip_details) || {};
        const startIso = toIsoDate(vd.start_date);
        const todayIstIso = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
        const isDiffDate = plan === "vip" && !!startIso && startIso !== todayIstIso;
        if (!isDiffDate) {
            note.style.display = "none";
            note.innerHTML = "";
            return;
        }
        const startLbl = vd.start_date || startIso;
        const endLbl = vd.end_date || "your existing VIP expiry date";
        note.innerHTML = `<i class="fas fa-calendar-alt" style="color:#d97706;"></i> <strong>Expiry Notice:</strong> This new member is being added on a different date than your VIP start date (${escapeHtml(startLbl)}). Benefits for this member will expire along with your existing plan on <strong>${escapeHtml(endLbl)}</strong> (not a separate 6 months).`;
        note.style.display = "block";
    }
    if (typeof window.toggleAddActiveMemberForm === "function" && !window.toggleAddActiveMemberForm.__bhvNoteWrap) {
        const origT = window.toggleAddActiveMemberForm;
        window.toggleAddActiveMemberForm = function () {
            const r = origT.apply(this, arguments);
            setTimeout(syncDiffDateNote, 30);
            return r;
        };
        window.toggleAddActiveMemberForm.__bhvNoteWrap = true;
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(syncDiffDateNote, 300));
    else setTimeout(syncDiffDateNote, 300);
    setInterval(syncDiffDateNote, 2000);
})();


// Unified Address Auto-Fill & Cross-Form Cache Sync (VIP)
(function initVipUnifiedAddrSync() {
    function fillFromObj(src) {
        if (!src) return;
        const a = (typeof window.bhvNormalizeUnifiedAddress === "function")
            ? window.bhvNormalizeUnifiedAddress(src)
            : { pincode: src.pincode || "", area: src.area || "", city: src.city || "", address_line: src.address || src.address_line || "", district: src.district || "", state: src.state || "" };
        const setIfEmpty = (id, val) => { const el = document.getElementById(id); if (el && !el.value.trim() && val) el.value = val; };
        setIfEmpty("vipPincode", a.pincode);
        setIfEmpty("vipArea", a.area);
        setIfEmpty("vipCity", a.city);
        setIfEmpty("vipAddress", a.address_line);
        setIfEmpty("vipDistrict", a.district || "Jhajjar");
        setIfEmpty("vipState", a.state || "Haryana");
        if (a.pincode && a.pincode.length === 6 && typeof verifyVipPincode === "function") verifyVipPincode(true);
    }
    function persistVipDraftAddr() {
        const obj = {
            pincode: (document.getElementById("vipPincode")?.value || "").replace(/\D/g, "").slice(0, 6),
            area: (document.getElementById("vipArea")?.value || "").trim(),
            city: (document.getElementById("vipCity")?.value || "").trim(),
            address_line: (document.getElementById("vipAddress")?.value || "").trim(),
            district: (document.getElementById("vipDistrict")?.value || "").trim(),
            state: (document.getElementById("vipState")?.value || "").trim()
        };
        if (typeof window.bhvCacheUnifiedAddress === "function") window.bhvCacheUnifiedAddress(obj);
    }
    document.addEventListener("DOMContentLoaded", () => {
        if (typeof window.bhvReadCachedUnifiedAddress === "function") fillFromObj(window.bhvReadCachedUnifiedAddress());
        ["vipPincode", "vipArea", "vipCity", "vipAddress"].forEach(id => {
            document.getElementById(id)?.addEventListener("change", persistVipDraftAddr);
        });
        setTimeout(() => {
            if (typeof currentPatient !== "undefined" && currentPatient) fillFromObj(currentPatient);
        }, 1200);
    });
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
            localStorage.removeItem("bhavya_dash_camp_dismissed_id");
        }
    } catch (e) {}
}

if (!window.__bhvVipCampAutoTimer) {
    window.__bhvVipCampAutoTimer = setInterval(() => {
        try {
            if (typeof campConfig !== "undefined" && campConfig && campConfig.active === true && typeof updatePlanPricesUI === "function") {
                updatePlanPricesUI();
            }
        } catch (e) {}
    }, 30000);
}
