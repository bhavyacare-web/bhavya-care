// =======================================================
// BHAVYA DIAGNOSTICS - BOOKING ENGINE
// Part 1 of 3: Sections 1 to 13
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
try {
    if (typeof firebase !== "undefined") {
        if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
        if (typeof firebase.firestore === "function") db = firebase.firestore();
    }
} catch (e) {
    console.error("Init error:", e);
}

const GAS_URL = "https://script.google.com/macros/s/AKfycbwIxSjlD6oVAGi4InT6Lb8RPg6NWrl7vpptoYrEG5HKPzPaadUp_0pVnN_1OZfJ7X_r/exec";
const WELCOME_BONUS_AMOUNT = 100;
const VIP_BLOOD_B2B_COST = 800;
const BHAVYA_CENTRE_ADDRESS = "Bhavya Diagnostics Centre, Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh, Haryana - 124507";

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

function escapeRegex(str) {
    return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function generateCustomUserId(name, mobile) {
    const cleanName = String(name || "USR").replace(/[^a-zA-Z]/g, "").toUpperCase();
    const prefix = (cleanName + "XXX").slice(0, 3);
    const digits = String(mobile || "").replace(/\D/g, "").slice(-4) || Math.floor(1000 + Math.random() * 9000);
    return prefix + digits;
}

function parseBookingVipExpiryMillis(vd) {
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

function getTodayIsoDateLocal() {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

function getBookingCreatedIsoDate(val) {
    if (!val) return "";
    try {
        const d = (typeof val.toDate === "function") ? val.toDate() : (val.seconds ? new Date(val.seconds * 1000) : new Date(val));
        if (isNaN(d.getTime())) return "";
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        return `${yyyy}-${mm}-${dd}`;
    } catch (e) {
        return "";
    }
}

function getDetailedAgeFromDob(dobStr) {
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
    const det = getDetailedAgeFromDob(dobStr);
    if (det) return det.years;
    if (typeof window.bhavyaCalcAgeFromDob === "function") {
        return window.bhavyaCalcAgeFromDob(dobStr);
    }
    return "";
}

function formatMemberAgeDisplay(member) {
    if (!member) return "";
    if (typeof window.bhavyaFormatMemberAge === "function") {
        const res = window.bhavyaFormatMemberAge(member);
        if (res) return res;
    }
    if (member.dob) {
        const det = getDetailedAgeFromDob(member.dob);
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

function hasValidMemberAge(member) {
    if (!member) return false;
    if (member.dob && getDetailedAgeFromDob(member.dob)) return true;
    if (member.age_display && String(member.age_display).trim() !== "") return true;
    const y = Number(member.age_years ?? member.age);
    const m = Number(member.age_months || 0);
    const d = Number(member.age_days || 0);
    if (!isNaN(y) && (y > 0 || m > 0 || d > 0)) return true;
    return false;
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

function queuePushNotification({ uid = "", mobile = "", title, body, url = "/patient_dashboard/patient_dashboard.html", type = "booking" }) {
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

function getAuthUser() {
    return new Promise((resolve) => {
        if (typeof firebase === "undefined" || !firebase.auth) return resolve(null);
        if (firebase.auth().currentUser) return resolve(firebase.auth().currentUser);
        const unsubscribe = firebase.auth().onAuthStateChanged((user) => {
            unsubscribe();
            resolve(user);
        });
        setTimeout(() => {
            try { unsubscribe(); } catch (e) {}
            resolve(firebase.auth().currentUser || null);
        }, 2000);
    });
}

async function savePatientToFirebase(profileObj) {
    if (!db) return;
    const authUser = await getAuthUser();
    if (!authUser) return;

    return db.collection("patients").doc(authUser.uid).set({
        ...profileObj,
        uid: authUser.uid,
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true }).catch(err => console.error("Patient save error:", err));
}

function syncPublicReferralCode() { /* Legacy referral disabled */ }

// =======================================================
// 2. GLOBALS, CART ISOLATION & DAILY/REFERRAL/CLUBBING STATE
// =======================================================
let cart = [];
let currentView = "booking";
const categoryConfig = {
    pathology: { name: "Test", icon: "🩸" },
    profile: { name: "Package", icon: "🩺" },
    pft: { name: "PFT", icon: "🫁" },
    ecg: { name: "ECG", icon: "❤️" }
};
const defaultIcon = "🧪";
const mainCategoryKeys = ["pathology", "profile", "pft", "ecg"];
const homeServiceCategories = ["pathology", "profile", "package", "discount_profile", "ecg", "blood test"];

let allServices = [];
let userPlanStatus = "basic";
let currentVipEntitlements = { discount_enabled: true, include_blood_pkg: true, include_ecg_pft_pkg: true };
let hasBookingTriggeredAutoExpiry = false;
let accountHolderName = "";
let accountHolderDob = "";
let accountHolderAge = "";
let accountHolderGender = "";
let isBookingForOtherPatient = false;
let currentCategory = "profile";
let currentSubCategory = "all";
let activeHealthChip = "";
let welcomeEmailAlreadySent = false;

// Live Health Camp Mode state
let campConfig = { active: false, area_name: "", camp_date: "", vip_1_price: 0, vip_2_price: 0 };
let isCampBookingMode = false;

// Member-Wise VIP & Single Member Selection State
let vipMembersList = [];
let vipBloodClaimedBy = [];
let vipEcgPftClaimedBy = [];
let vipBloodRemaining = 0;
let vipEcgPftRemaining = 0;
let selectedVipClaimMember = "";

let savedMembers = [];
let selectedMemberIds = [];
let editingMemberId = "";

// Saved Multiple Addresses State
let savedAddresses = [];
let selectedAddressId = "";
let editingAddressId = "";
let forceShowPatientAddressBox = false;

// Step 4 Date & Time State
let selectedCollectionDate = "";
let selectedCollectionTime = "";
let vipEcgCollectionDate = "";
let vipEcgCollectionTime = "";

let selectedLabIdGlobal = "";
let selectedLabNameGlobal = "";
let selectedFulfillmentGlobal = "home";

// 5-Step Accordion & Login Flow State
let activeAccordionStep = 1;
let step1PrefsCompleted = false;
let step1InlineConfirmationResult = null;
let pendingTempGps = { lat: "", lng: "", map_link: "" };

// Daily Wallet Limit, One-Time Referral Lock & Same-Visit Clubbed Collection State
let userActiveBookings = [];
let patientReferralFlagFromDoc = false;
let hasUsedReferralBefore = false;
let walletUsedToday = 0;
let matchedClubbedOrder = null;

let patientRealtimeUnsub = null;
let userBookingsRealtimeUnsub = null;
let campRealtimeUnsub = null;

// Persist Cart + Owner UID (Clears stale cart after logout or patient switch)
function saveCartState() {
    localStorage.setItem("bhavyaCart", JSON.stringify(cart));
    const curUser = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
    const activeUid = (curUser && curUser.uid) || localStorage.getItem("bhavya_uid") || "";
    if (activeUid) {
        localStorage.setItem("bhavya_cart_owner_uid", activeUid);
    }
}

function clearCartCompletely(resetOwner = true) {
    cart = [];
    localStorage.removeItem("bhavyaCart");
    if (resetOwner) localStorage.removeItem("bhavya_cart_owner_uid");
}

function enforceCartOwnerIsolation(currentUid) {
    const storedOwner = localStorage.getItem("bhavya_cart_owner_uid") || "";

    if (!currentUid) {
        if (storedOwner) {
            clearCartCompletely(true);
            savedMembers = [];
            selectedMemberIds = [];
            savedAddresses = [];
            selectedAddressId = "";
            userActiveBookings = [];
            walletUsedToday = 0;
            hasUsedReferralBefore = false;
            matchedClubbedOrder = null;
            userPlanStatus = "basic";
            updateCartUI();
            if (currentView === "cart") showEmptyCartState();
        }
        return;
    }

    if (storedOwner && storedOwner !== currentUid) {
        clearCartCompletely(false);
        localStorage.setItem("bhavya_cart_owner_uid", currentUid);
        selectedMemberIds = [];
        selectedAddressId = "";
        userActiveBookings = [];
        walletUsedToday = 0;
        hasUsedReferralBefore = false;
        matchedClubbedOrder = null;
        updateCartUI();
        if (currentView === "cart") showEmptyCartState();
    } else if (!storedOwner) {
        localStorage.setItem("bhavya_cart_owner_uid", currentUid);
    }
}

function normalizeAddressForClubbing(str) {
    return String(str || "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .trim();
}

function recomputeUserBookingLimits() {
    const todayIso = getTodayIsoDateLocal();
    let usedToday = 0;
    let refUsed = !!patientReferralFlagFromDoc;

    userActiveBookings.forEach(bk => {
        const st = String(bk.status || "").toLowerCase();
        if (st.includes("cancel")) return;

        if (Number(bk.referral_discount || 0) > 0 || (bk.referral_code && String(bk.referral_code).trim() !== "")) {
            refUsed = true;
        }

        const createdIso = getBookingCreatedIsoDate(bk.created_at);
        const wAmt = Number(bk.wallet_used ?? bk.wallet_discount ?? 0);
        if (wAmt > 0 && createdIso === todayIso) {
            usedToday += wAmt;
        }
    });

    walletUsedToday = Math.max(0, Math.round(usedToday));
    hasUsedReferralBefore = refUsed;
}

function findMatchingClubbedBooking(dateStr, timeStr, addressStr, pincodeStr, addressId = "") {
    if (!dateStr || !timeStr || !Array.isArray(userActiveBookings) || userActiveBookings.length === 0) {
        return null;
    }
    const cleanDate = String(dateStr).trim();
    const cleanTime = String(timeStr).trim().toUpperCase();
    const cleanPin = String(pincodeStr || "").replace(/\D/g, "");
    const cleanNormAddr = normalizeAddressForClubbing(addressStr);

    for (const bk of userActiveBookings) {
        const st = String(bk.status || "").toLowerCase();
        if (st.includes("cancel") || st.includes("complete")) continue;
        if (String(bk.fulfillment || "").toLowerCase() !== "home") continue;
        if (String(bk.booking_source || "online").toLowerCase() === "camp") continue;

        const bkDate = String(bk.collection_date || "").trim();
        const bkTime = String(bk.collection_time || "").trim().toUpperCase();
        if (bkDate !== cleanDate || bkTime !== cleanTime) continue;

        const bkPin = String(bk.pincode || "").replace(/\D/g, "");
        if (cleanPin && bkPin && cleanPin !== bkPin) continue;

        const sameAddrId = !!(addressId && bk.selected_address_id && String(bk.selected_address_id) === String(addressId));
        const bkNormAddr = normalizeAddressForClubbing(bk.address || "");
        const sameAddrText = !!(cleanNormAddr && bkNormAddr && (
            cleanNormAddr === bkNormAddr ||
            cleanNormAddr.includes(bkNormAddr) ||
            bkNormAddr.includes(cleanNormAddr)
        ));

        if (sameAddrId || sameAddrText) {
            return bk;
        }
    }
    return null;
}

try {
    let stored = localStorage.getItem("bhavyaCart");
    if (stored) {
        let parsed = JSON.parse(stored);
        if (typeof parsed === "string") parsed = JSON.parse(parsed);
        if (Array.isArray(parsed)) {
            cart = parsed.map(item => ({
                ...item,
                qty: 1,
                assigned_member_ids: Array.isArray(item.assigned_member_ids) ? item.assigned_member_ids : []
            }));
        }
    }
} catch (e) {
    cart = [];
}

let searchTimeout;
let baseVipPrice = 2000;
let validReferrerUid = "";
let validReferrerUserId = "";
let appliedPromo = null;

let bookingData = {
    name: "", dob: "", age: "", age_display: "", gender: "", mobile: "", email: "",
    area: "", city: "", pincode: "", address: "",
    lat: "", lng: "", map_link: "", isVip: false, bookedForOther: false
};
let appRules = {};
const WALLET_REDEMPTION_PAUSED = false; // Enabled securely via walletOps Gen2 Cloud Function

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

let userWalletBalance = 0;
let finalBill = {
    subtotal: 0, totalMrp: 0, totalBasic: 0, collectionCharge: 0,
    mrpDiscount: 0, vipDiscount: 0, freeCollectionDiscount: 0,
    walletUsed: 0, refDiscount: 0, actualRefDiscount: 0, promoDiscount: 0, totalPayable: 0,
    refCode: "", promoCode: "", isClubbedVisit: false, clubbedOrderId: ""
};
let labSlots = {};
let renderedLabClusters = [];


// =======================================================
// PHASE 3 HELPERS: SEARCH-MISS CTA, ADDRESS CARD DETAIL & PRE-TEST PREP GUIDE
// =======================================================
let lastComputedCartPrepSummary = null;

function buildBookingSearchMissHtml(query) {
    const cleanQ = String(query || "").trim();
    const title = cleanQ
        ? `No matching tests or packages found for "${escapeHtml(cleanQ)}".`
        : "No tests or packages found.";
    const waText = cleanQ
        ? `Hi Bhavya Diagnostics, I could not find "${cleanQ}" online. I want to share my prescription for booking.`
        : "Hi Bhavya Diagnostics, I want to share my prescription for test booking.";
    const waHref = "https://wa.me/918950112467?text=" + encodeURIComponent(waText);
    return `<div class="bhv-search-miss-box">
        <div class="bhv-search-miss-title">${title}</div>
        <div class="bhv-search-miss-sub">Share your doctor's prescription and our team will add the exact tests for you.</div>
        <div class="bhv-search-miss-actions">
            <a href="../prescription.html" class="bhv-miss-btn rx"><i class="fas fa-file-upload"></i> Upload Prescription</a>
            <a href="${waHref}" target="_blank" rel="noopener noreferrer" class="bhv-miss-btn wa"><i class="fab fa-whatsapp"></i> WhatsApp Prescription</a>
        </div>
    </div>`;
}

function formatCheckoutFullAddressLine(addr) {
    if (!addr) return "";
    const parts = [];
    const seen = new Set();
    const pushUnique = (val) => {
        const s = String(val || "").trim();
        if (!s) return;
        const low = s.toLowerCase();
        if (seen.has(low)) return;
        if (parts.some(p => p.toLowerCase().includes(low))) return;
        seen.add(low);
        parts.push(s);
    };
    pushUnique(addr.address_line || addr.full_address);
    pushUnique(addr.area);
    pushUnique(addr.city || "Bahadurgarh");
    const base = parts.join(", ");
    const pin = String(addr.pincode || "").trim();
    if (pin && !base.includes(pin)) {
        return base ? `${base} - ${pin}` : pin;
    }
    return base;
}

function formatCheckoutCompactAddressPill(addr) {
    if (!addr) return "Add Address";
    const lbl = String(addr.label || "Home").trim();
    const full = formatCheckoutFullAddressLine(addr);
    const shortFull = full.length > 44 ? full.slice(0, 42).trim() + "…" : full;
    return shortFull ? `${lbl} • ${shortFull}` : lbl;
}

function updateStep3AddressPreviewCard(addr, opts = {}) {
    const box = document.getElementById("accStep3AddressPreview");
    if (!box) return;
    if (opts.campActive) {
        const campName = String(opts.campArea || "Health Camp Desk").trim();
        const campVenue = String((typeof campConfig !== "undefined" && campConfig && campConfig.camp_address) || "").trim();
        const campMapUrl = (typeof bhvGetCampMapUrl === "function" && typeof campConfig !== "undefined") ? bhvGetCampMapUrl(campConfig) : "";
        const mapHtml = campMapUrl ? ` &bull; <a href="${escapeHtml(campMapUrl)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" style="color:#059669; font-weight:800;">Open Camp Map ↗</a>` : "";
        box.innerHTML = `<div class="acc-addr-preview-main">
            <div class="acc-addr-preview-title"><i class="fas fa-campground" style="color:#059669;"></i> Health Camp Visit &bull; ${escapeHtml(campName)}</div>
            <div class="acc-addr-preview-line">${escapeHtml(campVenue || "Sample will be collected at the Health Camp Desk.")}${mapHtml}</div>
        </div><span class="acc-addr-preview-edit">View</span>`;
        box.style.display = "flex";
        return;
    }
    if (opts.isCenter) {
        box.innerHTML = `<div class="acc-addr-preview-main">
            <div class="acc-addr-preview-title"><i class="fas fa-hospital" style="color:#0284c7;"></i> Centre Visit &bull; Bhavya Diagnostics Centre</div>
            <div class="acc-addr-preview-line">Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh, Haryana - 124507 &bull; <a href="https://maps.app.goo.gl/uUmfKRmQhtz6GHZs9" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" style="color:#0759b8;font-weight:800;text-decoration:none;"><i class="fas fa-map-marker-alt" style="color:#dc2626;"></i> Maps</a></div>
        </div><span class="acc-addr-preview-edit">Change</span>`;
        box.style.display = "flex";
        return;
    }
    if (!addr) {
        box.style.display = "none";
        box.innerHTML = "";
        return;
    }
    const fullLine = formatCheckoutFullAddressLine(addr);
    const hasGps = !!(addr.lat && addr.lng) || !!addr.map_link;
    const gpsTag = hasGps ? '<span class="saved-addr-gps-pill"><i class="fas fa-map-pin"></i> GPS Saved</span>' : '';
    box.innerHTML = `<div class="acc-addr-preview-main">
        <div class="acc-addr-preview-title"><i class="fas fa-map-marker-alt" style="color:#059669;"></i> ${escapeHtml(addr.label || "Home")} Collection Address ${gpsTag}</div>
        <div class="acc-addr-preview-line">${escapeHtml(fullLine)}</div>
    </div><span class="acc-addr-preview-edit">Change</span>`;
    box.style.display = "flex";
}

function parseReportingRank(rawStr) {
    const s = String(rawStr || "").trim();
    if (!s) return { rank: -1, label: "" };
    const low = s.toLowerCase();
    if (low.includes("same day")) return { rank: 0, label: s };
    if (low.includes("next day")) return { rank: 1, label: s };
    const m = low.match(/(d+)s*(?:st|nd|rd|th)?s*(?:workings*)?day/);
    if (m) return { rank: Math.max(1, Number(m[1])), label: s };
    if (low.includes("working day")) return { rank: 1, label: s };
    return { rank: 50, label: s };
}

function computeCartPreparationSummary(items, catalogList) {
    const list = Array.isArray(items) ? items : [];
    const cat = Array.isArray(catalogList) ? catalogList : [];
    if (list.length === 0) return null;

    const strictFasting = [];
    const preferredFasting = [];
    const specialNotes = [];
    let strictestHours = 0;
    let strictestFastingText = "";
    let earliestRep = null;
    let latestRep = null;

    for (const item of list) {
        if (!item) continue;
        const sid = String(item.service_id || "").trim();
        const live = cat.find(s => String(s.service_id || "").trim() === sid) || item;
        const name = String(item.service_name || live.service_name || "Test").trim();
        const fRaw = String(live.fasting || item.fasting || "").trim();
        const fLow = fRaw.toLowerCase();

        if (fRaw) {
            if (fLow.startsWith("required")) {
                strictFasting.push({ name, text: fRaw });
                const hrsMatch = fLow.match(/(d+)s*tos*(d+)s*hour/);
                const maxHrs = hrsMatch ? Number(hrsMatch[2]) : 12;
                if (maxHrs >= strictestHours) {
                    strictestHours = maxHrs;
                    strictestFastingText = fRaw;
                }
            } else if (fLow.startsWith("preferred")) {
                preferredFasting.push({ name, text: fRaw });
            } else if (!/^not required$/i.test(fRaw)) {
                specialNotes.push({ name, text: fRaw });
            }
        }

        const rRaw = String(live.reporting_time || item.reporting_time || "").trim();
        const parsedRep = parseReportingRank(rRaw);
        if (parsedRep.rank >= 0) {
            if (!earliestRep || parsedRep.rank < earliestRep.rank) earliestRep = parsedRep;
            if (!latestRep || parsedRep.rank > latestRep.rank) latestRep = parsedRep;
        }
    }

    let fastingLevel = "none";
    let fastingHeadline = "No fasting required — you may eat and drink normally before sample collection.";
    let fastingTestNames = [];

    if (strictFasting.length > 0) {
        fastingLevel = "required";
        fastingHeadline = strictestFastingText || "10 to 12 Hours Overnight Fasting Required (plain water allowed).";
        fastingTestNames = strictFasting.map(x => x.name);
    } else if (preferredFasting.length > 0) {
        fastingLevel = "preferred";
        fastingHeadline = preferredFasting[0].text || "8 to 10 Hours Morning Fasting Recommended.";
        fastingTestNames = preferredFasting.map(x => x.name);
    }

    let reportTimeSummary = "Same Day / As per lab schedule";
    if (earliestRep && latestRep) {
        reportTimeSummary = earliestRep.label === latestRep.label
            ? earliestRep.label
            : `Starts ${earliestRep.label} (full report by ${latestRep.label})`;
    }

    return {
        fastingLevel,
        fastingHeadline,
        fastingTestNames,
        specialNotes,
        reportTimeSummary
    };
}

function parseSlotStartMinutes(slotStr) {
    const s = String(slotStr || "").trim().toUpperCase();
    if (!s) return null;
    const m12 = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b/);
    if (m12) {
        let hh = parseInt(m12[1], 10);
        const mm = parseInt(m12[2] || "0", 10);
        const ap = m12[3];
        if (hh < 1 || hh > 12 || mm < 0 || mm > 59) return null;
        if (ap === "AM" && hh === 12) hh = 0;
        if (ap === "PM" && hh !== 12) hh += 12;
        return hh * 60 + mm;
    }
    const m24 = s.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (m24) return parseInt(m24[1], 10) * 60 + parseInt(m24[2], 10);
    return null;
}

function isAfter4PmCollectionSlot(slotStr) {
    const mins = parseSlotStartMinutes(slotStr);
    return mins !== null && mins >= 16 * 60;
}

function isVedDiagnosticLab(labName, labId) {
    const s = (String(labName || "") + " " + String(labId || "")).toLowerCase();
    return /\bved\b|ved[\s_-]*(diag|lab|path|hosp)/i.test(s);
}

function analyzeCartLabs(itemsList) {
    const list = Array.isArray(itemsList) ? itemsList : (typeof cart !== "undefined" && Array.isArray(cart) ? cart : []);
    let vedCount = 0;
    let partnerCount = 0;
    for (const it of list) {
        if (!it) continue;
        if (typeof isVipEcgPftItem === "function" && isVipEcgPftItem(it)) continue;
        let ln = it.selected_lab_name || "", lid = it.selected_lab_id || "";
        if (!ln && !lid && typeof getLabsForService === "function") {
            const defL = getLabsForService(it)[0];
            if (defL) { ln = defL.raw_label || defL.lab_name || ""; lid = defL.lab_id || ""; }
        }
        if (isVedDiagnosticLab(ln, lid)) vedCount++;
        else partnerCount++;
    }
    return {
        vedCount: vedCount,
        partnerCount: partnerCount,
        allVed: vedCount > 0 && partnerCount === 0,
        hasVed: vedCount > 0,
        hasPartner: partnerCount > 0
    };
}

function getEffectiveReportCutoffNote(slotStr, labAnalysis) {
    if (!isAfter4PmCollectionSlot(slotStr)) {
        return { isLate: false, allVed: false, mixed: false, badge: "", text: "" };
    }
    const la = labAnalysis || analyzeCartLabs();
    if (la.allVed) {
        return { isLate: false, allVed: true, mixed: false, badge: "", text: "" };
    }
    if (la.hasVed && la.hasPartner) {
        return {
            isLate: true,
            allVed: false,
            mixed: true,
            badge: "+1 Working Day (Partner Lab Tests Only)",
            text: "Selected slot is 4:00 PM or later. Partner lab pickups close by 4:00 PM (+1 working day), while Ved Diagnostics tests process without cutoff."
        };
    }
    return {
        isLate: true,
        allVed: false,
        mixed: false,
        badge: "+1 Working Day (After 4:00 PM Slot)",
        text: "Your selected sample collection slot is 4:00 PM or later. Since partner lab pickups close by 4:00 PM, report delivery shifts by +1 working day."
    };
}

function buildPrepGuideInnerHtml(prep, collectionSlot = "") {
    if (!prep) return "";
    const badgeTxt = prep.fastingLevel === "required"
        ? "Fasting Required"
        : (prep.fastingLevel === "preferred" ? "Fasting Preferred" : "No Fasting Needed");
    const fIcon = prep.fastingLevel === "required"
        ? '<i class="fas fa-utensils" style="color:#d97706;"></i>'
        : (prep.fastingLevel === "preferred"
            ? '<i class="fas fa-clock" style="color:#0284c7;"></i>'
            : '<i class="fas fa-check-circle" style="color:#059669;"></i>');
    const testsHint = prep.fastingTestNames.length > 0
        ? ` <span style="color:#64748b; font-weight:700;">(${escapeHtml(prep.fastingTestNames.slice(0, 3).join(", "))}${prep.fastingTestNames.length > 3 ? " +" + (prep.fastingTestNames.length - 3) + " more" : ""})</span>`
        : "";
    const specialHtml = prep.specialNotes.slice(0, 3).map(n =>
        `<li><i class="fas fa-info-circle" style="color:#0284c7;"></i><span><strong>${escapeHtml(n.name)}:</strong> ${escapeHtml(n.text)}</span></li>`
    ).join("");
    return `<div class="bhv-prep-head">
            <span><i class="fas fa-clipboard-check" style="color:${prep.fastingLevel === "required" ? "#d97706" : "#0284c7"};"></i> Pre-Test Preparation &amp; Report Guide</span>
            <span class="bhv-prep-badge">${badgeTxt}</span>
        </div>
        <ul class="bhv-prep-list">
            <li>${fIcon}<span><strong>Fasting:</strong> ${escapeHtml(prep.fastingHeadline)}${testsHint}</span></li>
            ${specialHtml}
            <li><i class="fas fa-file-medical-alt" style="color:#059669;"></i><span><strong>Estimated Report Time:</strong> ${escapeHtml(prep.reportTimeSummary)}</span></li>
            ${(() => {
                const cNote = getEffectiveReportCutoffNote(collectionSlot || prep.slotTime || "", prep.labAnalysis || null);
                if (!cNote || !cNote.isLate) return "";
                const boxStyle = "background:#fffbeb; border:1px solid #fcd34d; color:#92400e; padding:7px 9px; border-radius:8px; margin-top:2px;";
                return `<li style="${boxStyle}"><i class="fas fa-business-time" style="color:#d97706;"></i><span><strong>${escapeHtml(cNote.badge)}:</strong> ${escapeHtml(cNote.text)}</span></li>`;
            })()}
        </ul>`;
}

function renderCartPreparationGuide() {
    const box = document.getElementById("cartPrepGuideBox");
    const activeSlot = (typeof selectedCollectionTime !== "undefined" && selectedCollectionTime) ? String(selectedCollectionTime) : "";
    const prep = computeCartPreparationSummary(cart, allServices);
    if (prep) {
        prep.slotTime = activeSlot;
        prep.labAnalysis = analyzeCartLabs(cart);
        lastComputedCartPrepSummary = prep;
    }
    if (!box) return;
    if (!prep) {
        box.style.display = "none";
        box.innerHTML = "";
        if (box.dataset) box.dataset.lastPrepHtml = "";
        return;
    }
    const isLate = !!(getEffectiveReportCutoffNote(activeSlot, prep.labAnalysis).isLate);
    const nextCls = "bhv-prep-guide-card" + ((prep.fastingLevel === "required" || isLate) ? " fasting-required" : "");
    const nextHtml = buildPrepGuideInnerHtml(prep, activeSlot);
    if (box.className !== nextCls) box.className = nextCls;
    if (!box.dataset || box.dataset.lastPrepHtml !== nextHtml) {
        box.innerHTML = nextHtml;
        if (box.dataset) box.dataset.lastPrepHtml = nextHtml;
    }
    box.style.display = "block";
}

// =======================================================
// 3. HEADER PINCODE CHECKER ("YOUR PINCODE")
// =======================================================
function isPincodeServiceable(pincode) {
    const cleanPin = String(pincode || "").trim().replace(/\D/g, "");
    if (cleanPin.length !== 6) return false;
    const rawPins = String(appRules.serviceable_pincodes || "").trim();
    if (!rawPins) {
        return cleanPin.startsWith("1245");
    }
    const allowedList = rawPins.split(",").map(p => p.trim()).filter(Boolean);
    if (allowedList.length === 0) return true;
    return allowedList.includes(cleanPin);
}

function handleHeaderPincodeChange(rawVal, silent = false) {
    const input = document.getElementById("headerPincodeInput");
    const statusEl = document.getElementById("headerPinStatus");
    const cleanPin = String(rawVal || "").replace(/\D/g, "").slice(0, 6);

    if (input && input.value !== cleanPin) input.value = cleanPin;
    try { localStorage.setItem("bhavya_header_pincode", cleanPin); } catch (e) {}

    if (!statusEl) return;

    if (cleanPin.length < 6) {
        statusEl.className = "header-pin-status empty";
        statusEl.innerText = "Check Home Collection";
        validateCheckout();
        return;
    }

    const ok = isPincodeServiceable(cleanPin);
    if (ok) {
        statusEl.className = "header-pin-status ok";
        statusEl.innerText = "Home Collection ✓";
        bookingData.pincode = cleanPin;
        const newPinEl = document.getElementById("newAddrPincode");
        if (newPinEl && !newPinEl.value) newPinEl.value = cleanPin;

        const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
        if (!campActive && selectedFulfillmentGlobal === "center") {
            const clusters = buildSmartLabClusters();
            if (clusters.every(c => c.homeEligible)) {
                selectedFulfillmentGlobal = "home";
                forceShowPatientAddressBox = false;
                cart.forEach(item => {
                    if (!isVipEcgPftItem(item)) item.fulfillment = "home";
                });
                saveCartState();
            }
        }
        if (!silent) showToast(`Home Sample Collection available at ${cleanPin}!`, "success");
    } else {
        statusEl.className = "header-pin-status no";
        statusEl.innerText = "Center Visit Only";
        bookingData.pincode = cleanPin;
        selectedFulfillmentGlobal = "center";
        forceShowPatientAddressBox = false;
        cart.forEach(item => { item.fulfillment = "center"; });
        saveCartState();
        if (!silent) showToast(`Home collection not available at ${cleanPin}. Centre Visit selected.`, "error");
    }

    if (currentView === "cart" && cart.length > 0) {
        renderStep3AddressMode();
        renderSavedAddressesList();
        calculateFinalBill();
        validateCheckout();
    }
}

function showHomeUnavailableAlert() {
    const pin = document.getElementById("headerPincodeInput")?.value || bookingData.pincode || "";
    showMsg(`Home Sample Collection is currently not available for Pincode ${pin || "entered"}. Tap "Change Address" to select or add an address with a serviceable pincode, or proceed with Centre Visit.`, "Home Collection Unavailable");
}

// =======================================================
// 4. CATALOG, VIP ENTITLEMENTS & PRICING ENGINE
// =======================================================
function getParsedVipEntitlements(data) {
    const raw = (data && data.vip_entitlements) ? data.vip_entitlements : {};
    return {
        discount_enabled: raw.discount_enabled !== false,
        include_blood_pkg: raw.include_blood_pkg !== false,
        include_ecg_pft_pkg: raw.include_ecg_pft_pkg !== false
    };
}

function isBookingMemberVipLocked(member) {
    const isAccountVipOrPending = (userPlanStatus === "vip" || userPlanStatus === "pending");
    if (!isAccountVipOrPending || !member) return false;
    const nameLow = String(member.name || "").trim().toLowerCase();
    return !!(
        member.vip_locked === true ||
        member.is_vip_member === true ||
        (nameLow && vipMembersList.some(v => String(v || "").trim().toLowerCase() === nameLow))
    );
}

function isMemberEligibleForVipRate(member) {
    const isAccountVip = (userPlanStatus === "vip" || userPlanStatus === "pending");
    if (!isAccountVip || currentVipEntitlements.discount_enabled === false) return false;
    return isBookingMemberVipLocked(member);
}

function getMemberVipPackageStatus(member, pkgId) {
    const up = String(pkgId || "").toUpperCase();
    if (!member) return { eligible: false, reason: "Invalid" };
    if (userPlanStatus !== "vip") {
        return { eligible: false, reason: userPlanStatus === "pending" ? "VIP Pending" : "Not VIP" };
    }
    if (up === "VIP-FREE-001" && !currentVipEntitlements.include_blood_pkg) {
        return { eligible: false, reason: "Not in Plan" };
    }
    if (up === "VIP-FREE-002" && !currentVipEntitlements.include_ecg_pft_pkg) {
        return { eligible: false, reason: "Not in Plan" };
    }
    if (!isBookingMemberVipLocked(member)) {
        return { eligible: false, reason: "Not VIP" };
    }
    const claimedArr = (up === "VIP-FREE-002") ? vipEcgPftClaimedBy : vipBloodClaimedBy;
    const nameLow = String(member.name || "").trim().toLowerCase();
    const alreadyClaimed = claimedArr.some(c => String(c || "").trim().toLowerCase() === nameLow);
    if (alreadyClaimed) {
        return { eligible: false, reason: "Claimed" };
    }
    return { eligible: true, reason: "Due (₹0)" };
}

function isVipFreePackage(serviceId) {
    const id = String(serviceId || "").toUpperCase();
    return id === "VIP-FREE-001" || id === "VIP-FREE-002";
}

function isVipEcgPftItem(item) {
    return String(item && item.service_id || "").toUpperCase() === "VIP-FREE-002";
}

function hasVipEcgPftInCart() {
    return cart.some(c => isVipEcgPftItem(c));
}

function hasNonVipEcgItemsInCart() {
    return cart.some(c => !isVipEcgPftItem(c));
}

function isSurpriseItem(item) {
    const t = String(item.service_type || "").toLowerCase().trim().replace(/_/g, " ");
    return t === "surprise package" || String(item.service_id || "").toUpperCase().startsWith("SURP-");
}

function findCatalogServiceById(serviceId) {
    const rawId = String(serviceId || "").trim();
    const strippedId = rawId.replace(/^SURP-/i, "");
    return allServices.find(s => String(s.service_id).trim() === rawId || String(s.service_id).trim() === strippedId);
}

function isSurpriseHomeEligible(item) {
    const liveSvc = findCatalogServiceById(item.service_id);
    const underlyingType = String((liveSvc && liveSvc.service_type) || item.underlying_service_type || "pathology").toLowerCase().trim();
    if (underlyingType === "surprise_package" || underlyingType === "surprise package") return true;
    return homeServiceCategories.includes(underlyingType);
}

function isCurrentOrderVipEligible() {
    return (userPlanStatus === "vip" || userPlanStatus === "pending") &&
        currentVipEntitlements.discount_enabled !== false &&
        !isBookingForOtherPatient;
}

function getCampRate(serviceObj) {
    if (!serviceObj) return 0;
    const liveSvc = findCatalogServiceById(serviceObj.service_id);
    const rawCamp = Number(serviceObj.camp_price ?? (liveSvc ? liveSvc.camp_price : 0)) || 0;
    return rawCamp > 0 ? formatPrice(rawCamp) : 0;
}

function getPriceForSpecificMember(serviceObj, memberObj) {
    if (!serviceObj) return 0;
    if (isVipFreePackage(serviceObj.service_id)) return 0;
    if (isSurpriseItem(serviceObj)) return 100;

    const campP = getCampRate(serviceObj);
    if (isCampBookingMode && campConfig.active && campP > 0) return campP;

    const liveSvc = findCatalogServiceById(serviceObj.service_id);
    const basicP = formatPrice(serviceObj.basic_price || (liveSvc ? (liveSvc.basic_price || liveSvc.service_price) : serviceObj.service_price) || serviceObj.price);
    const vipP = formatPrice(serviceObj.vip_price || (liveSvc ? (liveSvc.vip_price || basicP) : basicP));

    if (memberObj) {
        return isMemberEligibleForVipRate(memberObj) ? vipP : basicP;
    }
    return isCurrentOrderVipEligible() ? vipP : basicP;
}

function getEffectiveItemPrice(serviceObj, forCart = false) {
    if (!serviceObj) return 0;
    if (isVipFreePackage(serviceObj.service_id)) return 0;
    if (isSurpriseItem(serviceObj)) return 100;

    const campP = getCampRate(serviceObj);
    if (isCampBookingMode && campConfig.active && campP > 0) {
        return campP;
    }

    if (forCart) {
        const singleMem = getSelectedSingleMember();
        if (singleMem) return getPriceForSpecificMember(serviceObj, singleMem);
    }

    const useVipRate = forCart
        ? isCurrentOrderVipEligible()
        : ((userPlanStatus === "vip" || userPlanStatus === "pending") && currentVipEntitlements.discount_enabled !== false);
    const basicP = formatPrice(serviceObj.basic_price || serviceObj.service_price);
    const vipP = formatPrice(serviceObj.vip_price || basicP);
    return useVipRate ? vipP : basicP;
}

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
function findCoveringPackageForCartItem(item) {
    if (!item || isVipFreePackage(item.service_id) || isSurpriseItem(item)) return null;
    const singleSvc = findCatalogServiceById(item.service_id) || item;
    if (isPackageCatalogItem(singleSvc)) return null;
    const singleMem = getSelectedSingleMember();
    for (const c of cart) {
        if (!c || String(c.service_id) === String(item.service_id) || isSurpriseItem(c)) continue;
        if (isVipFreePackage(c.service_id)) {
            if (!(singleMem && getMemberVipPackageStatus(singleMem, c.service_id).eligible)) continue;
        }
        const pkgSvc = findCatalogServiceById(c.service_id) || c;
        if (!isPackageCatalogItem(pkgSvc)) continue;
        if (isSingleCoveredByPackage(singleSvc, pkgSvc)) {
            return { service_id: pkgSvc.service_id, service_name: formatText(pkgSvc.service_name || c.service_name) };
        }
    }
    return null;
}

function getCartItemPricingSummary(item) {
    const liveSvc = findCatalogServiceById(item.service_id);
    const isFreeVip = isVipFreePackage(item.service_id);
    const isSurp = isSurpriseItem(item);
    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    const campP = getCampRate(item);
    const isCampItem = campActive && campP > 0 && !isFreeVip && !isSurp;

    const unitMrp = formatPrice(item.mrp_price || (liveSvc ? liveSvc.service_price : item.price) || item.price);
    const unitBasic = formatPrice(item.basic_price || (liveSvc ? (liveSvc.basic_price || liveSvc.service_price) : item.price) || item.price);
    const unitVip = formatPrice(item.vip_price || (liveSvc ? (liveSvc.vip_price || unitBasic) : unitBasic));

    const singleMem = getSelectedSingleMember();

    if (isFreeVip) {
        const eligible = !!(singleMem && getMemberVipPackageStatus(singleMem, item.service_id).eligible);
        return {
            qty: eligible ? 1 : 0,
            lineTotal: 0,
            lineMrp: Math.max(unitMrp, unitBasic),
            lineBasic: unitBasic,
            vipCount: eligible ? 1 : 0,
            basicCount: 0,
            mrpDiscount: Math.max(0, Math.round(Math.max(unitMrp, unitBasic) - unitBasic)),
            vipDiscount: Math.max(0, Math.round(unitBasic)),
            unitBasic,
            unitVip: 0,
            unitMrp,
            assignedMembers: eligible ? [singleMem] : []
        };
    }

    if (isSurp) {
        return {
            qty: 1,
            lineTotal: 100,
            lineMrp: Math.max(unitMrp, 100),
            lineBasic: Math.max(unitBasic, 100),
            vipCount: 0,
            basicCount: 1,
            mrpDiscount: Math.max(0, Math.round(Math.max(unitMrp, 100) - 100)),
            vipDiscount: 0,
            unitBasic: 100,
            unitVip: 100,
            unitMrp,
            assignedMembers: singleMem ? [singleMem] : []
        };
    }

    const coveredByPkg = findCoveringPackageForCartItem(item);
    if (coveredByPkg) {
        return {
            qty: 1,
            lineTotal: 0,
            lineMrp: 0,
            lineBasic: 0,
            vipCount: 0,
            basicCount: 0,
            mrpDiscount: 0,
            vipDiscount: 0,
            origUnitPrice: (singleMem ? isMemberEligibleForVipRate(singleMem) : isCurrentOrderVipEligible()) ? unitVip : unitBasic,
            coveredByPackage: coveredByPkg,
            unitBasic,
            unitVip,
            unitMrp,
            assignedMembers: singleMem ? [singleMem] : []
        };
    }

    if (isCampItem) {
        return {
            qty: 1,
            lineTotal: campP,
            lineMrp: Math.max(unitMrp, campP),
            lineBasic: Math.max(unitBasic, campP),
            vipCount: 0,
            basicCount: 1,
            mrpDiscount: Math.max(0, Math.round(Math.max(unitMrp, campP) - campP)),
            vipDiscount: 0,
            unitBasic,
            unitVip,
            unitMrp,
            assignedMembers: singleMem ? [singleMem] : []
        };
    }

    const useVip = singleMem ? isMemberEligibleForVipRate(singleMem) : isCurrentOrderVipEligible();
    const lineTotal = useVip ? unitVip : unitBasic;
    const lineMrp = Math.max(unitMrp, unitBasic);

    return {
        qty: 1,
        lineTotal: formatPrice(lineTotal),
        lineMrp: formatPrice(lineMrp),
        lineBasic: formatPrice(unitBasic),
        vipCount: useVip ? 1 : 0,
        basicCount: useVip ? 0 : 1,
        mrpDiscount: Math.max(0, Math.round(lineMrp - unitBasic)),
        vipDiscount: Math.max(0, Math.round(unitBasic - lineTotal)),
        unitBasic,
        unitVip,
        unitMrp,
        assignedMembers: singleMem ? [singleMem] : []
    };
}

function buildDiscountSublineHtml(mrpPrice, finalPrice, prefixNote = "") {
    const mrp = Math.round(Number(mrpPrice || 0));
    const rate = Math.round(Number(finalPrice || 0));
    const saved = Math.max(0, mrp - rate);
    if (saved <= 0) return "";
    const pct = mrp > 0 ? Math.round((saved / mrp) * 100) : 0;
    const prefix = prefixNote ? `${escapeHtml(prefixNote)} • ` : "";
    return `<div class="mrp-row">${prefix}Save ₹${saved} (${pct}% OFF) • MRP: <span class="mrp">₹${mrp}</span></div>`;
}

// =======================================================
// 5. EMPTY CART STATE
// =======================================================
function showEmptyCartState() {
    const emptyEl = document.getElementById("emptyCartDesign");
    const checkoutEl = document.getElementById("cartCheckoutProcess");
    const confirmBtn = document.getElementById("confirmBtn");
    const tAmt = document.getElementById("totalAmt");

    if (checkoutEl) checkoutEl.style.display = "none";
    if (confirmBtn) confirmBtn.disabled = true;
    if (tAmt) tAmt.innerText = "0";

    if (emptyEl) {
        emptyEl.innerHTML = `
            <div style="background:#ffffff; border:1.5px dashed #cbd5e1; border-radius:20px; padding:38px 20px; text-align:center; max-width:440px; margin:28px auto; box-shadow:0 8px 24px rgba(15,23,42,0.05);">
                <div style="width:68px; height:68px; border-radius:50%; background:#eff6ff; color:var(--primary); display:flex; align-items:center; justify-content:center; font-size:28px; margin:0 auto 14px; border:1.5px solid #bfdbfe;">
                    <i class="fas fa-shopping-basket"></i>
                </div>
                <h3 style="margin:0 0 8px; font-size:18.5px; font-weight:900; color:#0f172a;">No Test / Package Selected</h3>
                <p style="margin:0 0 20px; font-size:13px; color:#64748b; line-height:1.55; font-weight:500;">
                    Your booking cart is currently empty. Add blood tests or preventive health packages to proceed with checkout.
                </p>
                <button type="button" onclick="toggleView('booking')" style="background:linear-gradient(135deg, #0056b3 0%, #2563eb 100%); color:#ffffff; border:none; padding:13px 26px; border-radius:12px; font-size:14.5px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:8px; box-shadow:0 6px 18px rgba(37,99,235,0.28);">
                    <i class="fas fa-plus-circle"></i> Book New
                </button>
            </div>`;
        emptyEl.style.display = "block";
    }
}

// =======================================================
// 6. ENSURE "ADD MORE" SEARCH BOX STAYS ABOVE SELECTED TESTS
// =======================================================
function ensureAddMoreAboveSelectedPackages() {
    const addMoreEl = document.getElementById("cartEndSearchSection");
    const selectedEl = document.getElementById("selectedPackagesSection");
    if (!addMoreEl || !selectedEl || !selectedEl.parentNode) return;
    if (addMoreEl.nextElementSibling !== selectedEl) {
        selectedEl.parentNode.insertBefore(addMoreEl, selectedEl);
    }
}

// =======================================================
// 7. BOOT & REAL-TIME SYNC (WITH LOGOUT/USER-SWITCH GUARD)
// =======================================================
window.onload = async () => {
    const maxToday = getTodayIsoDateLocal();
    const newMemDob = document.getElementById("newMemberDob");
    if (newMemDob) newMemDob.max = maxToday;

    const step4Date = document.getElementById("step4DateInput");
    if (step4Date) step4Date.min = maxToday;

    const vipEcgDate = document.getElementById("vipEcgDateInput");
    if (vipEcgDate) vipEcgDate.min = maxToday;

    const savedHeaderPin = localStorage.getItem("bhavya_header_pincode") || "";
    if (savedHeaderPin) {
        handleHeaderPincodeChange(savedHeaderPin, true);
    }

    const urlParams = new URLSearchParams(window.location.search);
    const modeParam = String(urlParams.get("mode") || "").toLowerCase();
    const vipClaimParam = urlParams.get("vip_claim");
    const memberParam = urlParams.get("member") || "";
    const chipParam = String(urlParams.get("chip") || "").toLowerCase().trim();

    if (modeParam === "camp" || sessionStorage.getItem("bhavya_booking_mode") === "camp") {
        isCampBookingMode = true;
    }
    if (memberParam) {
        selectedVipClaimMember = decodeURIComponent(memberParam);
    }
    if (chipParam) {
        activeHealthChip = chipParam;
        updateHealthChipUI();
    }

    if (typeof firebase !== "undefined" && firebase.auth) {
        firebase.auth().onAuthStateChanged((user) => {
            enforceCartOwnerIsolation(user ? user.uid : "");
        });
    }

    const initialUser = await getAuthUser();
    enforceCartOwnerIsolation(initialUser ? initialUser.uid : "");

    updateCartUI();
    startLiveCampConfigListener();
    await startRealtimePatientSync();
    fetchBookingData();

    if (vipClaimParam && (vipClaimParam.toUpperCase() === "VIP-FREE-001" || vipClaimParam.toUpperCase() === "VIP-FREE-002")) {
        setTimeout(() => {
            if (userPlanStatus === "vip") {
                claimVipPackage(vipClaimParam.toUpperCase(), selectedVipClaimMember);
            }
        }, 450);
    }
};

function startLiveCampConfigListener() {
    try {
        const cached = localStorage.getItem("bhavya_camp_mode_cache");
        if (cached) {
            campConfig = JSON.parse(cached);
            applyCampModeState();
        }
    } catch (e) {}

    if (!db) return;
    if (campRealtimeUnsub) campRealtimeUnsub();

    campRealtimeUnsub = db.collection("settings").doc("camp_mode").onSnapshot((doc) => {
        campConfig = doc.exists ? doc.data() : { active: false, area_name: "", camp_date: "", vip_1_price: 0, vip_2_price: 0 };
        try { localStorage.setItem("bhavya_camp_mode_cache", JSON.stringify(campConfig)); } catch (e) {}
        if (!bhvIsCampLiveNow(campConfig)) {
            isCampBookingMode = false;
            sessionStorage.removeItem("bhavya_booking_mode");
        }
        applyCampModeState();
        syncCartPricesWithCurrentPlan();
        if (currentView === "booking" && allServices.length > 0) {
            renderServices(document.getElementById("searchInput").value.toLowerCase());
        } else if (currentView === "cart" && cart.length > 0) {
            renderSelectedPackagesSection();
            renderStep3AddressMode();
            initDefaultStep4DateSlots();
            calculateFinalBill();
        }
    }, (err) => console.warn("Camp config listener:", err.message));
}

function goToCampVipFromBooking() {
    try { sessionStorage.setItem("bhavya_vip_camp_mode", "true"); } catch (e) {}
    window.location.href = "../vip/vip_member.html?mode=camp";
}


// === BHAVYA CAMP MODE: VENUE ADDRESS & CAMP TIMING HELPERS (ONLY CAMP MODE) ===
function isCampBookingActiveNow() {
    return !!(typeof isCampBookingMode !== "undefined" && isCampBookingMode && typeof campConfig !== "undefined" && bhvIsCampLiveNow(campConfig));
}

function bhvCampPad2(n) {
    return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, "0");
}

function bhvCampIsIsoDate(s) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "").trim());
}

function bhvCampFormatIsoShort(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
    if (!m) return String(iso || "");
    const mons = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${parseInt(m[3], 10)} ${mons[parseInt(m[2], 10) - 1] || m[2]}`;
}

function bhvCampMinsTo12(totalMins) {
    const mins = Math.max(0, Math.min(24 * 60, Math.round(Number(totalMins) || 0)));
    const h24 = Math.floor(mins / 60) % 24;
    const mm = mins % 60;
    const ap = h24 >= 12 ? "PM" : "AM";
    const h12 = (h24 % 12) === 0 ? 12 : (h24 % 12);
    return `${bhvCampPad2(h12)}:${bhvCampPad2(mm)} ${ap}`;
}

function bhvCampParse24(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
    if (!m) return null;
    const h = parseInt(m[1], 10);
    const mi = parseInt(m[2], 10);
    if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return h * 60 + mi;
}

function bhvCampParseLegacyTimeRange(rawText) {
    const txt = String(rawText || "");
    const re = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi;
    const found = [];
    let m;
    while ((m = re.exec(txt)) !== null) {
        let h = parseInt(m[1], 10);
        const mi = m[2] ? parseInt(m[2], 10) : 0;
        const ap = m[3].toLowerCase();
        if (h < 1 || h > 12 || mi < 0 || mi > 59) continue;
        if (ap === "am") {
            if (h === 12) h = 0;
        } else if (h !== 12) {
            h += 12;
        }
        found.push(h * 60 + mi);
    }
    if (found.length >= 2 && found[1] > found[0]) {
        return { startMins: found[0], endMins: found[1] };
    }
    return null;
}

function getCampPincode() {
    const cfg = (typeof campConfig !== "undefined" && campConfig) ? campConfig : {};
    const direct = String(cfg.camp_pincode || "").replace(/\D/g, "");
    if (direct.length === 6) return direct;
    const addr = String(cfg.camp_address || "");
    const pm = addr.match(/\b([1-9]\d{5})\b/);
    if (pm) return pm[1];
    return "124507";
}

function getCampFullAddressText() {
    const cfg = (typeof campConfig !== "undefined" && campConfig) ? campConfig : {};
    const area = String(cfg.area_name || "Health Camp").trim();
    const rawAddr = String(cfg.camp_address || "").trim();
    const pin = String(cfg.camp_pincode || "").replace(/\D/g, "");
    if (rawAddr) {
        if (pin.length === 6 && !rawAddr.includes(pin)) {
            return `${rawAddr} - ${pin}`;
        }
        return rawAddr;
    }
    return `${area} (Health Camp Venue)`;
}

function getCampDateBounds() {
    const cfg = (typeof campConfig !== "undefined" && campConfig) ? campConfig : {};
    const sd = bhvCampIsIsoDate(cfg.camp_start_date) ? String(cfg.camp_start_date).trim() : "";
    const rawEd = bhvCampIsIsoDate(cfg.camp_end_date) ? String(cfg.camp_end_date).trim() : "";
    const ed = (sd && rawEd && rawEd >= sd) ? rawEd : sd;
    return { startDate: sd, endDate: ed, hasDates: !!sd };
}

function getCampTimeWindow() {
    const cfg = (typeof campConfig !== "undefined" && campConfig) ? campConfig : {};
    const s24 = bhvCampParse24(cfg.camp_start_time);
    const e24 = bhvCampParse24(cfg.camp_end_time);
    if (s24 !== null && e24 !== null && e24 > s24) {
        const s12 = bhvCampMinsTo12(s24);
        const e12 = bhvCampMinsTo12(e24);
        return { startMins: s24, endMins: e24, start12: s12, end12: e12, displayTime: `${s12} – ${e12}`, isFallbackDefault: false, source: "structured" };
    }
    const legacy = bhvCampParseLegacyTimeRange(cfg.camp_date);
    if (legacy) {
        const s12 = bhvCampMinsTo12(legacy.startMins);
        const e12 = bhvCampMinsTo12(legacy.endMins);
        return { startMins: legacy.startMins, endMins: legacy.endMins, start12: s12, end12: e12, displayTime: `${s12} – ${e12}`, isFallbackDefault: false, source: "legacy_text" };
    }
    return { startMins: 420, endMins: 1200, start12: "07:00 AM", end12: "08:00 PM", displayTime: "07:00 AM – 08:00 PM", isFallbackDefault: true, source: "default" };
}

function getCampTimingSummaryText() {
    const cfg = (typeof campConfig !== "undefined" && campConfig) ? campConfig : {};
    const bounds = getCampDateBounds();
    const twin = getCampTimeWindow();
    if (bounds.hasDates) {
        const dPart = (bounds.endDate && bounds.endDate !== bounds.startDate)
            ? `${bhvCampFormatIsoShort(bounds.startDate)} – ${bhvCampFormatIsoShort(bounds.endDate)}`
            : bhvCampFormatIsoShort(bounds.startDate);
        return `${dPart} • ${twin.displayTime}`;
    }
    const rawLbl = String(cfg.camp_date || "").trim();
    return rawLbl || twin.displayTime;
}

function getCampBookableDateBounds(todayIso) {
    const bounds = getCampDateBounds();
    if (!bounds.hasDates) {
        return { hasDates: false, minDate: todayIso, maxDate: "", campEnded: false, singleDay: false };
    }
    const campEnded = bounds.endDate < todayIso;
    const minDate = bounds.startDate > todayIso ? bounds.startDate : (campEnded ? bounds.endDate : todayIso);
    return {
        hasDates: true,
        minDate,
        maxDate: bounds.endDate,
        campEnded,
        singleDay: bounds.startDate === bounds.endDate
    };
}

function generateCampSlotLabels(dateStr, nowDate, todayIsoOverride) {
    const todayIso = todayIsoOverride || getLocalIsoDateOffset(0);
    const bounds = getCampDateBounds();
    const twin = getCampTimeWindow();
    if (bounds.hasDates) {
        if (bounds.endDate < todayIso) {
            return { slots: [], status: "past_date", window: twin, bounds };
        }
        if (dateStr < bounds.startDate || dateStr > bounds.endDate) {
            return { slots: [], status: "outside_dates", window: twin, bounds };
        }
    }
    const now = nowDate || new Date();
    const isToday = (dateStr === todayIso);
    const currentMins = (now.getHours() * 60) + now.getMinutes();
    const totalDur = twin.endMins - twin.startMins;
    const stepMins = totalDur <= 120 ? 30 : 60;
    const slots = [];
    for (let s = twin.startMins; s < twin.endMins; s += stepMins) {
        const e = Math.min(twin.endMins, s + stepMins);
        if (e <= s) break;
        if (isToday && e <= currentMins + 5) continue;
        slots.push(`${bhvCampMinsTo12(s)} - ${bhvCampMinsTo12(e)}`);
    }
    let status = "ok";
    if (slots.length === 0) {
        status = (bounds.hasDates && bounds.endDate > todayIso && isToday) ? "ended_today_more_days" : "ended_today";
    }
    return { slots, status, window: twin, bounds };
}

function buildCampTimeSlotsHtml(dateStr, selectedSlotStr, clickHandlerName) {
    const res = generateCampSlotLabels(dateStr);
    if (res.status === "past_date") {
        return `<div style="grid-column:1/-1; font-size:12px; color:#dc2626; font-weight:700; padding:6px 0;">This Health Camp (${escapeHtml(getCampTimingSummaryText())}) has ended.</div>`;
    }
    if (res.status === "outside_dates") {
        const dTxt = res.bounds.startDate === res.bounds.endDate
            ? bhvCampFormatIsoShort(res.bounds.startDate)
            : `${bhvCampFormatIsoShort(res.bounds.startDate)} – ${bhvCampFormatIsoShort(res.bounds.endDate)}`;
        return `<div style="grid-column:1/-1; font-size:12px; color:#dc2626; font-weight:700; padding:6px 0;">Please select the Health Camp date (${escapeHtml(dTxt)}) to view available slots.</div>`;
    }
    if (res.slots.length === 0) {
        if (res.status === "ended_today_more_days") {
            return `<div style="grid-column:1/-1; font-size:12px; color:#dc2626; font-weight:700; padding:6px 0;">No more Health Camp slots left for Today (${escapeHtml(res.window.displayTime)}). Please choose another camp date.</div>`;
        }
        return `<div style="grid-column:1/-1; font-size:12px; color:#dc2626; font-weight:700; padding:6px 0;">Health Camp timing (${escapeHtml(res.window.displayTime)}) has ended for today.</div>`;
    }
    return res.slots.map(label => {
        const isSel = selectedSlotStr === label;
        const safeLbl = escapeHtml(label);
        return `<button type="button" class="slot-btn ${isSel ? "selected" : ""}" onclick="${clickHandlerName}('${label}')">${safeLbl}</button>`;
    }).join("");
}

function renderCampVenueCard() {
    const card = document.getElementById("campVenueAddressCard");
    if (!card) return;
    const areaLbl = String((campConfig && campConfig.area_name) || "Health Camp").trim();
    const fullAddr = getCampFullAddressText();
    const timeSummary = getCampTimingSummaryText();
    card.innerHTML = `<div style="display:flex; align-items:flex-start; gap:11px;">
        <div style="width:42px; height:42px; border-radius:11px; background:#059669; color:#ffffff; display:flex; align-items:center; justify-content:center; font-size:18px; flex-shrink:0;">
            <i class="fas fa-campground"></i>
        </div>
        <div style="min-width:0; flex:1;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
                <strong style="font-size:14.5px; color:#064e3b;">Health Camp &bull; ${escapeHtml(areaLbl)}</strong>
                <span style="background:#dcfce7; color:#166534; font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px; border:1px solid #86efac;">Camp Venue Selected ✓</span>
            </div>
            <div style="font-size:12.5px; color:#0f172a; font-weight:700; margin-top:4px; line-height:1.45;">
                <i class="fas fa-map-pin" style="color:#dc2626;"></i> ${escapeHtml(fullAddr)}
            </div>
            <div style="font-size:11.5px; color:#065f46; font-weight:700; margin-top:5px; display:flex; flex-wrap:wrap; gap:10px;">
                <span><i class="far fa-clock" style="color:#059669;"></i> ${escapeHtml(timeSummary)}</span>
                <span><i class="fas fa-phone-alt" style="color:var(--primary);"></i> +91 89501 12467</span>
            </div>
            <div style="margin-top:6px; font-size:11px; color:#047857; font-weight:700;">
                Sample collection &amp; payment take place at this Health Camp venue only.
            </div>
        </div>
    </div>`;
}

function syncCampStep4Ui(campActive) {
    const box = document.getElementById("regularDateTimeBox");
    if (!box) return;
    let strip = document.getElementById("campStep4VenueStrip");
    const todayChip = document.getElementById("chipDateToday");
    const tomorrowChip = document.getElementById("chipDateTomorrow");
    const dateInp = document.getElementById("step4DateInput");
    const hdrBadge = box.querySelector('span[style*="background:#dcfce7"]');
    const slotSub = box.querySelector('div[style*="Select Preferred Time Slot"]') || Array.from(box.querySelectorAll("div")).find(d => /Select (?:Preferred|Camp) Time Slot/i.test(d.textContent || "") && d.children.length === 0);

    if (!campActive) {
        if (strip) strip.style.display = "none";
        if (todayChip) todayChip.style.display = "";
        if (tomorrowChip) tomorrowChip.style.display = "";
        if (dateInp) dateInp.removeAttribute("max");
        if (hdrBadge) hdrBadge.innerText = "All Selected Labs";
        if (slotSub) slotSub.innerText = "Select Preferred Time Slot (Same for All Selected Labs):";
        return;
    }

    const todayIso = getLocalIsoDateOffset(0);
    const tomorrowIso = getLocalIsoDateOffset(1);
    const bkBounds = getCampBookableDateBounds(todayIso);
    const twin = getCampTimeWindow();
    const areaLbl = String((campConfig && campConfig.area_name) || "Health Camp").trim();

    if (hdrBadge) hdrBadge.innerText = "Health Camp Timing";
    if (slotSub) slotSub.innerText = `Select Camp Time Slot (${twin.displayTime}):`;

    if (dateInp) {
        dateInp.min = bkBounds.minDate;
        if (bkBounds.maxDate) dateInp.max = bkBounds.maxDate;
        else dateInp.removeAttribute("max");
    }
    if (todayChip) {
        const showToday = !bkBounds.hasDates || (!bkBounds.campEnded && todayIso >= bkBounds.minDate && todayIso <= bkBounds.maxDate);
        todayChip.style.display = showToday ? "" : "none";
    }
    if (tomorrowChip) {
        const showTom = !bkBounds.hasDates || (!bkBounds.campEnded && tomorrowIso >= bkBounds.minDate && tomorrowIso <= bkBounds.maxDate);
        tomorrowChip.style.display = showTom ? "" : "none";
    }

    if (!strip) {
        strip = document.createElement("div");
        strip.id = "campStep4VenueStrip";
        strip.style.cssText = "background:#ecfdf5; border:1px solid #6ee7b7; color:#065f46; padding:8px 10px; border-radius:9px; font-size:11.5px; font-weight:700; margin-bottom:9px; line-height:1.4;";
        const firstBar = box.querySelector(".dob-visible-bar");
        if (firstBar) box.insertBefore(strip, firstBar);
        else box.prepend(strip);
    }
    strip.innerHTML = `<i class="fas fa-campground"></i> <strong>${escapeHtml(areaLbl)}:</strong> ${escapeHtml(getCampFullAddressText())}<br><i class="far fa-clock"></i> <strong>Camp Hours:</strong> ${escapeHtml(getCampTimingSummaryText())}`;
    strip.style.display = "block";
}

function applyCampModeState() {
    const banner = document.getElementById("campModeBanner");
    const txt = document.getElementById("campBannerText");
    if (!banner) return;

    const isCampLive = bhvIsCampLiveNow(campConfig);
    if (!isCampLive && isCampBookingMode) {
        isCampBookingMode = false;
        try { sessionStorage.removeItem("bhavya_booking_mode"); } catch (e) {}
    }

    const area = String((campConfig && campConfig.area_name) || "Bahadurgarh").trim();
    const timing = (campConfig && campConfig.camp_date) ? ` (${campConfig.camp_date})` : "";

    if (isCampBookingMode && isCampLive) {
        if (txt) txt.innerText = `Health Camp Mode • ${area}${timing} — Pay at Camp Only (No Home Collection)`;
        banner.style.display = "block";
    } else {
        banner.style.display = "none";
    }

    // Unified Top Health Camp Banner on Booking Page (Respects Skip/× from Home, Dashboard & Booking)
    let topCard = document.getElementById("bookingCampVipCard");
    const isDismissed = bhvIsUnifiedCampDismissed(campConfig);
    const campVip1 = Number((campConfig && campConfig.vip_1_price) || 0);
    const campVip2 = Number((campConfig && campConfig.vip_2_price) || 0);
    const campVipExtra = Number((campConfig && campConfig.vip_extra_member_price) || 1600);
    const showVipOffer = (campVip1 > 0 || campVip2 > 0) && userPlanStatus !== "vip" && userPlanStatus !== "pending";

    // Hide completely if camp is not live, not on booking view, or skipped by patient
    if (!isCampLive || currentView !== "booking" || isDismissed) {
        if (topCard) topCard.style.display = "none";
        return;
    }

    if (!topCard) {
        topCard = document.createElement("div");
        topCard.id = "bookingCampVipCard";
        topCard.style.cssText = "position:relative; max-width:860px; margin:10px auto 12px; background:linear-gradient(135deg,#ecfdf5 0%,#f0fdf4 55%,#fffbeb 100%); border:1.5px solid #34d399; border-radius:15px; padding:12px 38px 12px 14px; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; box-shadow:0 6px 18px rgba(5,150,105,0.12);";
        const bView = document.getElementById("bookingView");
        if (bView && bView.parentNode) {
            bView.parentNode.insertBefore(topCard, bView);
        } else {
            banner.insertAdjacentElement("afterend", topCard);
        }
    }

    const chipStyle = "background:#ffffff;color:#92400e;border:1px solid #fcd34d;padding:3px 8px;border-radius:7px;font-size:11px;font-weight:800;";
    let vipHtml = "";
    if (showVipOffer) {
        let chips = "";
        if (campVip1 > 0) chips += `<span style="${chipStyle}">1 Member: ₹${campVip1.toLocaleString("en-IN")}</span>`;
        if (campVip2 > 0) chips += `<span style="${chipStyle}">2 Members: ₹${campVip2.toLocaleString("en-IN")}</span>`;
        chips += `<span style="${chipStyle}">3rd+ Member: +₹${campVipExtra.toLocaleString("en-IN")}/person</span>`;
        vipHtml = `<div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">${chips}</div>`;
    }

    const testBtnHtml = isCampBookingMode
        ? `<span style="background:#d1fae5; color:#065f46; border:1px solid #6ee7b7; padding:8px 12px; border-radius:10px; font-size:12px; font-weight:800; display:inline-flex; align-items:center; gap:6px;"><i class="fas fa-check-circle"></i> Camp Test Rates Active</span>`
        : `<button type="button" onclick="bhvActivateCampModeFromBanner()" style="background:linear-gradient(135deg,#059669 0%,#047857 100%); color:#ffffff; border:none; padding:9px 14px; border-radius:10px; font-size:12px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:6px; white-space:nowrap;"><i class="fas fa-microscope"></i> Book Camp Tests / Packages</button>`;

    const vipBtnHtml = showVipOffer
        ? `<button type="button" onclick="goToCampVipFromBooking()" style="background:linear-gradient(135deg,#f59e0b 0%,#d97706 100%); color:#ffffff; border:none; padding:9px 14px; border-radius:10px; font-size:12px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:6px; white-space:nowrap;"><i class="fas fa-crown"></i> Book Camp VIP</button>`
        : "";
    const campMapUrl = (typeof bhvGetCampMapUrl === "function") ? bhvGetCampMapUrl(campConfig) : "";
    const mapBtnHtml = campMapUrl
        ? `<a href="${escapeHtml(campMapUrl)}" target="_blank" rel="noopener noreferrer" style="background:#ffffff; color:#065f46; border:1.5px solid #34d399; padding:8px 12px; border-radius:10px; font-size:12px; font-weight:800; text-decoration:none; display:inline-flex; align-items:center; gap:5px; white-space:nowrap;"><i class="fas fa-map-marker-alt" style="color:#059669;"></i> Camp Map ↗</a>`
        : "";
    if (typeof syncBookingSuccessCampMapBtn === "function") syncBookingSuccessCampMapBtn(campConfig);

    topCard.innerHTML = `
        <button type="button" onclick="bhvDismissBookingCampBanner()" aria-label="Skip Health Camp Offer" title="Skip Health Camp Offer" style="position:absolute; top:9px; right:9px; width:26px; height:26px; border-radius:50%; border:1px solid rgba(6,95,70,0.28); background:#ffffff; color:#065f46; font-size:16px; font-weight:900; line-height:1; cursor:pointer; display:inline-flex; align-items:center; justify-content:center;">&times;</button>
        <div style="flex:1; min-width:220px;">
            <div style="font-size:13px; font-weight:900; color:#065f46;"><i class="fas fa-campground"></i> Health Camp Live at ${escapeHtml(area)}${escapeHtml(timing)}</div>
            <div style="font-size:11.5px; color:#334155; font-weight:600; margin-top:2px;">Special Camp Test/Package Rates${showVipOffer ? " &amp; Exclusive 6-Month Camp VIP Offer" : ""} • Pay at Camp Desk.</div>
            ${vipHtml}
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
            ${testBtnHtml}
            ${vipBtnHtml}
            ${mapBtnHtml}
            <button type="button" onclick="bhvDismissBookingCampBanner()" style="background:#ffffff; color:#64748b; border:1px solid #cbd5e1; padding:8px 11px; border-radius:10px; font-size:11.5px; font-weight:800; cursor:pointer;">Skip</button>
        </div>`;
    topCard.style.display = "flex";
}

function exitCampMode() {
    isCampBookingMode = false;
    sessionStorage.removeItem("bhavya_booking_mode");
    applyCampModeState();
    syncCartPricesWithCurrentPlan();
    renderServices(document.getElementById("searchInput").value.toLowerCase());
    if (currentView === "cart" && cart.length > 0) {
        renderSelectedPackagesSection();
        renderStep3AddressMode();
        initDefaultStep4DateSlots();
        calculateFinalBill();
    }
}

// =======================================================
// 8. REAL-TIME PATIENT & BOOKINGS SYNC (6-MONTH AUTO-EXPIRY + SINGLE MEMBER)
// =======================================================
async function checkAndAutoExpireBookingVip(authUser, data) {
    if (!db || !authUser || !data || hasBookingTriggeredAutoExpiry) return false;
    const plan = String(data.current_plan_status || data.plan || "basic").toLowerCase().trim();
    if (plan !== "vip") return false;

    const expMs = parseBookingVipExpiryMillis(data.vip_details);
    if (!expMs || Date.now() <= expMs) return false;

    hasBookingTriggeredAutoExpiry = true;
    try {
        const unlockedMembers = Array.isArray(data.saved_members)
            ? data.saved_members.map(m => ({ ...m, is_vip_member: false, vip_locked: false }))
            : [];
        const endLabel = (data.vip_details && (data.vip_details.end_date || data.vip_details.vip_end_date)) || "expiry date";
        const expiryMsg = `Your 6-month Bhavya VIP Membership expired on ${endLabel} and your account has been automatically converted to Standard Basic plan.`;

        await db.collection("patients").doc(authUser.uid).set({
            current_plan_status: "basic",
            plan: "basic",
            isVip: false,
            vipMembers: [],
            saved_members: unlockedMembers,
            vip_details: { ...(data.vip_details || {}), vip_status: "expired" },
            vip_expiry_notice: expiryMsg,
            vip_expired_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        localStorage.setItem("bhavya_plan_cache", "basic");
        queuePushNotification({
            uid: authUser.uid,
            mobile: data.mobile || data.mobile_number || authUser.phoneNumber || "",
            title: "VIP Membership Expired — Converted to Basic",
            body: `Your 6-month Bhavya VIP Membership expired on ${endLabel}. Your account is now on Basic plan.`,
            url: "/vip/vip_member.html",
            type: "vip_expired"
        });
        showToast("Your 6-month VIP plan has expired & converted to Basic.", "error");
        return true;
    } catch (err) {
        console.error("Booking VIP auto-expiry error:", err);
        hasBookingTriggeredAutoExpiry = false;
        return false;
    }
}

function buildMergedSavedMembers(data) {
    const primaryName = data.name || data.patient_name || localStorage.getItem("bhavya_name") || "";
    const planStr = String(data.current_plan_status || data.plan || "basic").toLowerCase().trim();
    const isAccountVip = (planStr === "vip" || planStr === "pending" || data.isVip === true);

    const rawVip = Array.isArray(data.vipMembers) && data.vipMembers.length > 0
        ? data.vipMembers
        : (isAccountVip && primaryName ? [primaryName] : []);
    const mCount = Number(data.vip_member_count || rawVip.length || 1);
    vipMembersList = isAccountVip ? rawVip.slice(0, mCount) : [];

    const existingSaved = Array.isArray(data.saved_members) ? [...data.saved_members] : [];
    const seenLower = new Set();
    const merged = [];

    vipMembersList.forEach((vName, idx) => {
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
            const det = dob ? getDetailedAgeFromDob(dob) : null;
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
        const det = dob ? getDetailedAgeFromDob(dob) : null;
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

function buildMergedSavedAddresses(data) {
    const rawList = Array.isArray(data.saved_addresses) ? data.saved_addresses : [];
    const list = rawList.map((a, idx) => {
        const line = String(a.address_line || a.address || a.full_address || a.area || "").trim();
        const area = String(a.area || "").trim();
        const pin = String(a.pincode || data.pincode || "").replace(/\D/g, "");
        return {
            ...a,
            id: a.id || ("addr_" + (idx + 1)),
            label: a.label || "Home",
            area: area,
            city: a.city || a.city_village || data.city || "Bahadurgarh",
            pincode: pin,
            address_line: line,
            full_address: a.full_address || (line && area && !line.includes(area) ? `${line}, ${area}` : line)
        };
    });

    if (list.length === 0 && (data.address || data.area)) {
        const line = String(data.address || data.area || "").trim();
        list.push({
            id: "addr_default_1",
            label: "Home",
            area: data.area || "",
            city: data.city || data.city_village || "Bahadurgarh",
            pincode: String(data.pincode || "").replace(/\D/g, ""),
            address_line: line,
            full_address: `${line}${data.area && !line.includes(data.area) ? ", " + data.area : ""}`,
            lat: data.location_lat || "",
            lng: data.location_lng || "",
            map_link: data.map_link || ""
        });
    }
    return list;
}

function ensureFirstAddressPreselected() {
    if (savedAddresses.length === 0) return null;
    if (!selectedAddressId || !savedAddresses.some(a => a.id === selectedAddressId)) {
        selectedAddressId = savedAddresses[0].id;
    }
    const firstOrSelected = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
    if (firstOrSelected) {
        bookingData.area = firstOrSelected.area || "";
        bookingData.city = String(firstOrSelected.city || "Bahadurgarh").toLowerCase();
        bookingData.pincode = firstOrSelected.pincode || "";
        bookingData.address = firstOrSelected.full_address || firstOrSelected.address_line || firstOrSelected.area || "";
        bookingData.lat = firstOrSelected.lat || "";
        bookingData.lng = firstOrSelected.lng || "";
        bookingData.map_link = firstOrSelected.map_link || "";

        if (firstOrSelected.pincode && !document.getElementById("headerPincodeInput")?.value) {
            handleHeaderPincodeChange(firstOrSelected.pincode, true);
        }

        const sum3 = document.getElementById("accSum3");
        if (sum3 && selectedFulfillmentGlobal !== "center") {
            sum3.innerText = formatCheckoutCompactAddressPill(firstOrSelected);
        }
        if (selectedFulfillmentGlobal !== "center") {
            updateStep3AddressPreviewCard(firstOrSelected, { campActive: !!(isCampBookingMode && bhvIsCampLiveNow(campConfig)), campArea: campConfig?.area_name });
        }
    }
    return firstOrSelected;
}

function startUserBookingsSync(uid) {
    if (!db || !uid) return;
    if (userBookingsRealtimeUnsub) userBookingsRealtimeUnsub();

    userBookingsRealtimeUnsub = db.collection("bookings")
        .where("uid", "==", uid)
        .onSnapshot((snap) => {
            const list = [];
            snap.forEach(doc => {
                list.push({ order_id: doc.id, ...doc.data() });
            });
            userActiveBookings = list;
            recomputeUserBookingLimits();

            if (currentView === "cart" && cart.length > 0) {
                calculateFinalBill();
            }
        }, (err) => console.warn("User bookings sync:", err.message));
}

async function startRealtimePatientSync() {
    if (!db) return;
    try {
        const authUser = await getAuthUser();
        if (!authUser) return;

        enforceCartOwnerIsolation(authUser.uid);
        startUserBookingsSync(authUser.uid);

        const patientRef = db.collection("patients").doc(authUser.uid);
        if (patientRealtimeUnsub) patientRealtimeUnsub();

        patientRealtimeUnsub = patientRef.onSnapshot(async (doc) => {
            if (!doc.exists) return;
            const data = doc.data();

            // Auto-convert expired 6-month VIP to Basic
            const didExpireNow = await checkAndAutoExpireBookingVip(authUser, data);
            if (didExpireNow) return;

            const pName = data.name || data.patient_name || localStorage.getItem("bhavya_name") || "Patient";
            accountHolderName = pName;
            accountHolderDob = data.dob ? String(data.dob) : accountHolderDob;
            accountHolderAge = data.age ? String(data.age) : accountHolderAge;
            accountHolderGender = data.gender ? String(data.gender) : accountHolderGender;

            patientReferralFlagFromDoc = !!data.referral_code_used;
            recomputeUserBookingLimits();

            const pMobile = String(data.mobile || data.mobile_number || authUser.phoneNumber || "").replace(/^\+91/, "");
            bookingData.mobile = pMobile;
            bookingData.email = data.email || bookingData.email || "";

            const shortId = generateCustomUserId(pName, pMobile);
            let pUserId = data.user_id || "";
            if (!pUserId || pUserId === authUser.uid || pUserId.length > 12) pUserId = shortId;

            let pRefCode = data.referral_code || "";
            if (!pRefCode || pRefCode === authUser.uid || pRefCode.length > 12) pRefCode = pUserId;

            if (data.user_id !== pUserId || data.referral_code !== pRefCode) {
                patientRef.set({ user_id: pUserId, referral_code: pRefCode }, { merge: true }).catch(() => {});
            }
            syncPublicReferralCode(pRefCode, authUser.uid, pUserId);

            const prevPlan = userPlanStatus;
            const plan = String(data.current_plan_status || data.plan || "basic").toLowerCase().trim();
            userPlanStatus = plan;
            currentVipEntitlements = getParsedVipEntitlements(data);

            localStorage.setItem("bhavya_uid", authUser.uid);
            localStorage.setItem("bhavya_cart_owner_uid", authUser.uid);
            localStorage.setItem("bhavya_plan_cache", plan);
            localStorage.setItem("bhavya_user_id", pUserId);
            if (pName) localStorage.setItem("bhavya_name", pName);
            localStorage.setItem("bhavya_profile_cache", JSON.stringify(data));

            const __bhvPrevWallet = userWalletBalance;
            userWalletBalance = Number(data.current_wallet_balance ?? data.wallet_balance ?? 0);
            const wTxt = document.getElementById("walletBalTxt");
            if (wTxt) wTxt.innerText = userWalletBalance;
            if ((__bhvPrevWallet !== userWalletBalance || prevPlan !== plan) && Array.isArray(cart) && cart.length > 0) {
                try { if (typeof calculateFinalBill === "function") calculateFinalBill(); } catch (_wbErr) {}
                try { if (typeof updateCartUI === "function") updateCartUI(); } catch (_wuErr) {}
            }

            welcomeEmailAlreadySent = !!data.welcome_email_sent;

            vipBloodClaimedBy = Array.isArray(data.vip_blood_claimed_by) ? data.vip_blood_claimed_by : [];
            vipEcgPftClaimedBy = Array.isArray(data.vip_ecg_pft_claimed_by) ? data.vip_ecg_pft_claimed_by : [];

            savedMembers = buildMergedSavedMembers(data);

            selectedMemberIds = selectedMemberIds.filter(id => savedMembers.some(m => m.id === id)).slice(0, 1);
            if (selectedVipClaimMember && savedMembers.length > 0) {
                const targetMem = savedMembers.find(m => String(m.name || "").trim().toLowerCase() === selectedVipClaimMember.trim().toLowerCase());
                if (targetMem) selectedMemberIds = [targetMem.id];
            }
            if (savedMembers.length > 0 && selectedMemberIds.length === 0) {
                selectedMemberIds = [savedMembers[0].id];
            }

            if (plan === "vip") {
                vipBloodRemaining = currentVipEntitlements.include_blood_pkg ? Math.max(0, vipMembersList.length - vipBloodClaimedBy.length) : 0;
                vipEcgPftRemaining = currentVipEntitlements.include_ecg_pft_pkg ? Math.max(0, vipMembersList.length - vipEcgPftClaimedBy.length) : 0;
            } else {
                vipBloodRemaining = 0;
                vipEcgPftRemaining = 0;
            }

            syncCartMemberAssignments();
            applySelectedMembersPricing(false);

            savedAddresses = buildMergedSavedAddresses(data);
            ensureFirstAddressPreselected();

            if (prevPlan !== plan && allServices.length > 0) {
                syncCartPricesWithCurrentPlan();
            }

            const notifEl = document.getElementById("postLoginNotifToggle");
            if (notifEl && typeof data.push_enabled === "boolean") notifEl.checked = data.push_enabled;
            const gmailEl = document.getElementById("postLoginGmailInput");
            if (gmailEl && data.email && !gmailEl.value) gmailEl.value = data.email;

            handleBannerDisplay();
            if (currentView === "booking" && allServices.length > 0) {
                renderServices(document.getElementById("searchInput").value.toLowerCase());
            } else if (currentView === "cart" && cart.length > 0) {
                syncLoggedInAccordionState();
            }
        });
    } catch (e) {
        console.error("Sync patient state error:", e);
    }
}

function getSelectedMembersObjects() {
    const firstId = selectedMemberIds[0];
    if (!firstId) return [];
    const found = savedMembers.find(m => m.id === firstId);
    return found ? [found] : [];
}

function getSelectedSingleMember() {
    return getSelectedMembersObjects()[0] || null;
}

function syncCartMemberAssignments() {
    const singleMember = getSelectedSingleMember();
    let modified = false;

    cart.forEach(item => {
        if (isVipFreePackage(item.service_id)) {
            if (singleMember && getMemberVipPackageStatus(singleMember, item.service_id).eligible) {
                item.assigned_member_ids = [singleMember.id];
                item.qty = 1;
                item.vip_target_member = singleMember.name;
            } else {
                item.assigned_member_ids = [];
                item.qty = 0;
                item.vip_target_member = "";
            }
            modified = true;
        } else {
            item.qty = 1;
            item.assigned_member_ids = singleMember ? [singleMember.id] : [];
            modified = true;
        }
    });

    if (modified) saveCartState();
}

function applySelectedMembersPricing(triggerUiRefresh = true) {
    const singleMember = getSelectedSingleMember();
    const isAccountVip = (userPlanStatus === "vip" || userPlanStatus === "pending");

    if (!singleMember) {
        isBookingForOtherPatient = false;
    } else if (isAccountVip) {
        isBookingForOtherPatient = !isBookingMemberVipLocked(singleMember);
    } else {
        isBookingForOtherPatient = false;
    }

    bookingData.isVip = isCurrentOrderVipEligible();
    if (singleMember) {
        bookingData.name = singleMember.name;
        bookingData.dob = singleMember.dob || "";
        bookingData.age = singleMember.age !== undefined && singleMember.age !== "" ? singleMember.age : calcAgeFromDob(singleMember.dob || "");
        bookingData.age_display = formatMemberAgeDisplay(singleMember);
        bookingData.gender = singleMember.gender || "";
        bookingData.bookedForOther = isBookingForOtherPatient || (accountHolderName && singleMember.name.toLowerCase() !== accountHolderName.toLowerCase());
    }

    syncCartMemberAssignments();

    if (triggerUiRefresh) {
        syncCartPricesWithCurrentPlan(true);
    }
}

function syncCartPricesWithCurrentPlan(forceUiUpdate = false) {
    let changed = false;
    cart.forEach(item => {
        if (isVipFreePackage(item.service_id) || isSurpriseItem(item)) return;
        item.qty = 1;
        const summary = getCartItemPricingSummary(item);
        const unitP = summary.qty > 0 ? formatPrice(summary.lineTotal / summary.qty) : Number(item.price || 0);
        if (Number(item.price) !== Number(unitP)) {
            item.price = unitP;
            changed = true;
        }
    });

    if (changed || forceUiUpdate) {
        saveCartState();
        updateCartUI();
        if (currentView === "cart" && cart.length > 0) {
            renderSelectedPackagesSection();
            renderCartRecommendations();
            calculateFinalBill();
        }
    }
}

function showToast(message, type = "success") {
    let container = document.getElementById("toast-container");
    if (!container) return;
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    let icon = type === "success" ? "fa-check-circle" : "fa-exclamation-circle";
    toast.innerHTML = `<i class="fas ${icon}"></i> <span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => { toast.remove(); }, 3000);
}

function formatText(text) {
    if (!text) return "";
    let cleanText = String(text).replace(/_/g, " ");
    let formatted = cleanText.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    const acronyms = /\b(cbc|esr|usg|mri|ecg|echo|ct|lft|kft|hba1c|tsh|t3|t4|ana|psa|hiv|hcv|bun|aptt|sgpt|sgot|vdrl|rbc|wbc|bchg|aec|anc|amh|ada|hbsag|crp|abp|ncv|emg|ssep|dlco|eeg|pft|nabl|nabh|crl|ved|bca)\b/gi;
    return formatted.replace(acronyms, match => match.toUpperCase());
}

function formatPrice(price) {
    return (!price || isNaN(price)) ? 0 : parseFloat(Number(price).toFixed(2));
}

// =======================================================
// 9. PARSE LABS, CATALOG FETCH & VIP BANNER -> DASHBOARD
// =======================================================
function parseLabsFromColumnR(labsRawString) {
    const raw = String(labsRawString || "").trim();
    const parts = raw ? raw.split(",").map(p => p.trim()).filter(Boolean) : ["Bhavya Diagnostics (NABL)"];

    return parts.map(entry => {
        const tagMatches = [...entry.matchAll(/\(([^)]+)\)/g)].map(m => m[1].trim().toUpperCase());
        const cleanName = entry.replace(/\([^)]*\)/g, "").trim() || "Bhavya Diagnostics";
        const labId = cleanName.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "BHAVYA_DIAGNOSTICS";
        return { lab_id: labId, lab_name: cleanName, tags: tagMatches, raw_label: entry };
    });
}

function getLabsForService(serviceObj) {
    if (!serviceObj) return parseLabsFromColumnR("");
    if (String(serviceObj.service_id).toUpperCase() === "VIP-FREE-002") {
        return [{
            lab_id: "BHAVYA_DIAGNOSTICS",
            lab_name: "Bhavya Diagnostics",
            tags: ["ECG", "PFT", "50+ BCA"],
            raw_label: "Bhavya Diagnostics (ECG + PFT + 50+ BCA)"
        }];
    }
    const liveSvc = findCatalogServiceById(serviceObj.service_id);
    const labsStr = (liveSvc && liveSvc.labs) || serviceObj.labs || "";
    return parseLabsFromColumnR(labsStr);
}

function fetchBookingData() {
    const userId = localStorage.getItem("bhavya_user_id") || "";
    const cachedServices = localStorage.getItem("bhavya_services_cache");
    const cachedRules = localStorage.getItem("bhavya_rules_cache");
    const cachedPlan = localStorage.getItem("bhavya_plan_cache");
    if (cachedRules) {
        try {
            const parsedRules = JSON.parse(cachedRules);
            if (parsedRules && typeof parsedRules === "object") {
                appRules = parsedRules;
                if (appRules.vip_plan_price_1_member || appRules.vip_plan_price) {
                    baseVipPrice = Number(appRules.vip_plan_price_1_member || appRules.vip_plan_price);
                }
            }
        } catch (e) {}
    }

    function checkUrlAndRender() {
        const urlParams = new URLSearchParams(window.location.search);
        const searchParam = urlParams.get("search");
        const viewParam = urlParams.get("view");
        const chipParam = String(urlParams.get("chip") || "").toLowerCase().trim();


        const addParam = String(urlParams.get("add") || "").trim().toUpperCase();
        const goParam = String(urlParams.get("go") || "").trim().toLowerCase();
        if (addParam && !window.__bhvAutoAddedFromHome) {
            window.__bhvAutoAddedFromHome = true;
            try {
                const already = Array.isArray(cart) && cart.some(c => String(c && c.service_id || "").trim().toUpperCase() === addParam);
                const liveSvc = (typeof findCatalogServiceById === "function") ? findCatalogServiceById(addParam) : null;
                if (!already && liveSvc && Array.isArray(cart)) {
                    
                    const nowInCart = cart.some(c => String(c && c.service_id || "").trim().toUpperCase() === addParam);
                    if (!nowInCart) {
                        const isVip = String(typeof userPlanStatus !== "undefined" ? userPlanStatus : "").toLowerCase().trim() === "vip";
                        const basicP = Number(liveSvc.basic_price || liveSvc.price || 0);
                        const vipP = Number(liveSvc.vip_price || basicP);
                        const unitP = (isVip && vipP > 0) ? vipP : basicP;
                        cart.push({
                            service_id: liveSvc.service_id,
                            service_name: liveSvc.service_name || addParam,
                            service_type: liveSvc.service_type || "profile",
                            price: unitP,
                            basic_price: basicP,
                            vip_price: vipP,
                            qty: 1,
                            line_total: unitP,
                            lab_cost: Number(liveSvc.lab_cost || 0)
                        });
                        if (typeof saveCartState === "function") saveCartState();
                        if (typeof updateCartUI === "function") updateCartUI();
                    }
                }
            } catch (e) {
                console.warn("starter_auto_add_warn:", e);
            }
            
        }

        if (viewParam === "cart") {
            toggleView("cart");
        } else if (chipParam) {
            activeHealthChip = chipParam;
            updateHealthChipUI();
            renderServices();
        } else if (searchParam) {
            document.getElementById("searchInput").value = searchParam;
            renderServices(searchParam.toLowerCase());
        } else {
            renderServices();
        }
    }

    if (cachedServices) {
        try {
            const parsedCache = JSON.parse(cachedServices);
            if (Array.isArray(parsedCache) && parsedCache.length > 0) {
                allServices = parsedCache;
                if (cachedPlan) userPlanStatus = cachedPlan;
                syncCartPricesWithCurrentPlan();
                handleBannerDisplay();
                renderCategories();
                checkUrlAndRender();
            }
        } catch (e) {}
    }

    fetch(GAS_URL, { method: "POST", body: JSON.stringify({ action: "getBookingData", user_id: userId }) })
        .then(res => res.json())
        .then(response => {
            if (response.status === "success") {
                allServices = response.data.services || [];
                if (response.data.rules) {
                    appRules = response.data.rules;
                    if (appRules.vip_plan_price_1_member || appRules.vip_plan_price) {
                        baseVipPrice = Number(appRules.vip_plan_price_1_member || appRules.vip_plan_price);
                    }
                }
                try {
                    localStorage.setItem("bhavya_services_cache", JSON.stringify(allServices));
                    if (response.data.rules) localStorage.setItem("bhavya_rules_cache", JSON.stringify(response.data.rules));
                } catch (e) {}

                const curPin = document.getElementById("headerPincodeInput")?.value || "";
                if (curPin.length === 6) handleHeaderPincodeChange(curPin, true);

                syncCartPricesWithCurrentPlan();
                handleBannerDisplay();
                renderCategories();

                if (currentView === "booking") {
                    renderServices(document.getElementById("searchInput").value.toLowerCase());
                } else if (currentView === "cart" && cart.length > 0) {
                    autoAssignGroupLabs();
                    ensureAddMoreAboveSelectedPackages();
                    renderSelectedPackagesSection();
                    renderStep3AddressMode();
                    renderStep4DateTimeVisibility();
                    renderCartRecommendations();
                    calculateFinalBill();
                }
            }
        })
        .catch(() => {
            if (allServices.length === 0) {
                document.getElementById("servicesList").innerHTML = "<p style='text-align:center; padding:30px;'>Unable to load tests right now. Please refresh.</p>";
            }
        });
}

function goToDashboardForVipClaim() {
    window.location.href = "../patient_dashboard/patient_dashboard.html";
}

function handleBannerDisplay() {
    applyCampModeState();

    const isPendingVip = (userPlanStatus === "pending");
    const banner = document.getElementById("pendingWarningBanner");
    if (banner) banner.style.display = (isPendingVip && currentView === "booking") ? "block" : "none";

    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    const cartWarn = document.getElementById("cartPendingVipWarning");
    if (cartWarn) {
        cartWarn.style.display = (isPendingVip && !isBookingForOtherPatient && !campActive && currentView === "cart") ? "flex" : "none";
    }

    const claimBanner = document.getElementById("vipClaimBanner");
    const claimBtnsBox = document.getElementById("vipClaimButtons");
    if (claimBanner && claimBtnsBox) {
        const showBlood = userPlanStatus === "vip" && currentVipEntitlements.include_blood_pkg && vipBloodRemaining > 0;
        const showEcgPft = userPlanStatus === "vip" && currentVipEntitlements.include_ecg_pft_pkg && vipEcgPftRemaining > 0;

        if ((showBlood || showEcgPft) && currentView === "booking") {
            let btnsHtml = "";
            if (showBlood) {
                btnsHtml += `<button type="button" class="vip-claim-btn" style="background:var(--warning); color:#0f172a;" onclick="goToDashboardForVipClaim()">
                    <i class="fas fa-vials"></i> Claim Blood Package (${vipBloodRemaining} due) → Dashboard
                </button>`;
            }
            if (showEcgPft) {
                btnsHtml += `<button type="button" class="vip-claim-btn" style="background:#38bdf8; color:#0f172a;" onclick="goToDashboardForVipClaim()">
                    <i class="fas fa-heartbeat"></i> Claim ECG + PFT + 50+ BCA (${vipEcgPftRemaining} due) → Dashboard
                </button>`;
            }
            claimBtnsBox.innerHTML = btnsHtml;
            claimBanner.style.display = "block";
        } else {
            claimBanner.style.display = "none";
        }
    }
}

// =======================================================
// 10. HEALTH CHIPS, CATEGORIES & SMART SEARCH (INFO ICON ON EVERY TEST)
// =======================================================
function updateHealthChipUI() {
    document.querySelectorAll("#bookingHealthChips .b-chip-btn").forEach(btn => {
        btn.classList.toggle("active", btn.getAttribute("data-chip") === activeHealthChip);
    });
}

function toggleHealthChipFilter(chipKey) {
    activeHealthChip = (activeHealthChip === chipKey) ? "" : chipKey;
    document.getElementById("searchInput").value = "";
    const suggestBox = document.getElementById("autoSuggestBox");
    if (suggestBox) suggestBox.style.display = "none";
    updateHealthChipUI();
    renderServices("");
}

function renderCategories() {
    const mainContainer = document.getElementById("mainCategories");
    const sliderContainer = document.getElementById("dynamicCategorySlider");
    if (!mainContainer) return;

    let mainHtml = "";
    let sliderHtml = "";
    let filteredTypes = allServices.filter(s => !isVipFreePackage(s.service_id) && !isSurpriseItem(s));
    const existingTypes = [...new Set(filteredTypes.map(s => String(s.service_type || "").toLowerCase().trim()))];

    mainCategoryKeys.forEach(key => {
        let config = categoryConfig[key] || { name: formatText(key), icon: defaultIcon };
        if (existingTypes.includes(key)) {
            let isSelected = (!activeHealthChip && currentCategory === key) ? "selected" : "";
            mainHtml += `<div class="cat-card ${isSelected}" onclick="selectCategory('${key}')">
                            <div class="cat-icon">${config.icon}</div>
                            <span class="cat-name">${config.name}</span>
                         </div>`;
        }
    });
    mainContainer.innerHTML = mainHtml;

    let hasNewCategories = false;
    existingTypes.forEach(key => {
        if (!key || mainCategoryKeys.includes(key)) return;
        hasNewCategories = true;
        let isActive = (!activeHealthChip && currentCategory === key) ? "active" : "";
        let config = categoryConfig[key] || { name: formatText(key), icon: defaultIcon };
        sliderHtml += `<button class="sub-cat-btn ${isActive}" onclick="selectCategory('${key}')" style="display:flex; align-items:center; gap:5px;">
                          <span>${config.icon}</span> ${config.name}
                       </button>`;
    });

    if (sliderContainer) {
        if (hasNewCategories) {
            sliderContainer.innerHTML = sliderHtml;
            sliderContainer.style.display = "flex";
        } else {
            sliderContainer.innerHTML = "";
            sliderContainer.style.display = "none";
        }
    }
}

function selectCategory(categoryKey) {
    activeHealthChip = "";
    updateHealthChipUI();
    currentCategory = categoryKey;
    currentSubCategory = "all";
    document.getElementById("searchInput").value = "";
    document.getElementById("autoSuggestBox").style.display = "none";
    renderCategories();
    renderServices();
}

function selectSubCategory(subCat) {
    currentSubCategory = subCat;
    renderServices();
}

function filterServices() {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
        renderServices(document.getElementById("searchInput").value.toLowerCase());
    }, 200);
}

function buildSmartTestAndRelatedPackagesMatches(pool, query) {
    const isPkgType = (s) => {
        const t = String(s.service_type || "").toLowerCase().trim();
        return t === "profile" || t === "package" || t === "discount_profile" || t === "health_package";
    };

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
        .sort((a, b) => (b.score - a.score) || (formatPrice(a.pkg.basic_price || a.pkg.service_price) - formatPrice(b.pkg.basic_price || b.pkg.service_price)))
        .slice(0, 6);

    return { tests, pkgs };
}

function handleAutoSuggest() {
    let query = document.getElementById("searchInput").value.toLowerCase().trim();
    let suggestBox = document.getElementById("autoSuggestBox");
    if (!suggestBox) return;

    if (query.length > 0 && activeHealthChip) {
        activeHealthChip = "";
        updateHealthChipUI();
    }

    if (query.length < 1) {
        suggestBox.style.display = "none";
        filterServices();
        return;
    }

    const pool = allServices.filter(s => !isVipFreePackage(s.service_id) && !isSurpriseItem(s));
    const { tests: matchingTests, pkgs: matchingPackages } = buildSmartTestAndRelatedPackagesMatches(pool, query);

    if (matchingTests.length === 0 && matchingPackages.length === 0) {
        suggestBox.innerHTML = buildBookingSearchMissHtml(query);
        suggestBox.style.display = "block";
        filterServices();
        return;
    }

    const isVip = (userPlanStatus === "vip" || userPlanStatus === "pending") && currentVipEntitlements.discount_enabled !== false;

    const renderRow = (m, isPkg, includesTag = false) => {
        const basicP = formatPrice(m.basic_price || m.service_price);
        const rawVip = formatPrice(m.vip_price);
        const vipP = (rawVip > 0 && rawVip <= basicP) ? rawVip : basicP;
        const vipExtraSave = Math.max(0, Math.round(basicP - vipP));
        const priceToShow = getEffectiveItemPrice(m, false);
        const mrpToShow = formatPrice(m.service_price);
        const saved = Math.max(0, Math.round(mrpToShow - priceToShow));
        const sId = String(m.service_id).replace(/'/g, "\\'");
        const safeName = formatText(m.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const safeType = String(m.service_type || "").replace(/'/g, "\\'");
        const infoIconHtml = ` <i class="fas fa-info-circle" style="color:var(--primary);font-size:13px;cursor:pointer;margin-left:4px;vertical-align:middle;" onclick="event.stopPropagation(); openServiceDetailsById('${sId}')" title="View test details"></i>`;
        const badge = isPkg ? `<span style="background:#e0f2fe;color:#0284c7;font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:5px;margin-left:5px;vertical-align:middle;">PACKAGE${m.number_of_test ? " • " + escapeHtml(m.number_of_test) + " Tests" : ""}</span>${infoIconHtml}` : infoIconHtml;
        const incNote = (isPkg && includesTag) ? `<div style="font-size:11px;color:#059669;font-weight:700;margin-top:2px;"><i class="fas fa-check-circle"></i> Includes this test</div>` : "";
        const inCart = cart.some(c => String(c.service_id) === String(m.service_id));
        const actionHtml = inCart
            ? `<button type="button" class="suggest-added-btn" onclick="event.stopPropagation(); updateQty('${sId}', -1, ${priceToShow}, '${safeName}', '${safeType}'); handleAutoSuggest();">✓ Added</button>`
            : `<button type="button" class="suggest-add-btn" onclick="event.stopPropagation(); updateQty('${sId}', 1, ${priceToShow}, '${safeName}', '${safeType}'); handleAutoSuggest();">ADD +</button>`;
        const isCampNow = (typeof isCampBookingMode !== "undefined" && isCampBookingMode && typeof campConfig !== "undefined" && campConfig && campConfig.active);
        const dualHtml = isCampNow
            ? `<div class="bhv-dual-rates"><span class="bhv-rate-main camp-main">Camp ₹${priceToShow}</span><span class="bhv-rate-sub">Basic ₹${basicP} &bull; <a href="../vip/vip_member.html?mode=camp" onclick="event.stopPropagation();" style="color:#92400e;font-weight:800;text-decoration:underline;">VIP ₹${vipP}</a></span></div>`
            : (isVip
                ? `<div class="bhv-dual-rates"><span class="bhv-rate-main vip-main"><i class="fas fa-crown"></i> VIP ₹${vipP}</span><span class="bhv-rate-sub basic-sub">Basic ${vipExtraSave > 0 ? `<del>₹${basicP}</del>` : `₹${basicP}`}</span></div>`
                : `<div class="bhv-dual-rates"><span class="bhv-rate-main">₹${basicP}</span><a href="../vip/vip_member.html" onclick="event.stopPropagation();try{sessionStorage.removeItem('bhavya_vip_camp_mode');}catch(e){}" class="bhv-rate-sub vip-sub" style="text-decoration:none;cursor:pointer;"><i class="fas fa-crown"></i> VIP ₹${vipP}</a></div>`);
        return `<div class="suggest-row">
                    <div class="suggest-left" onclick="openServiceDetailsById('${sId}')">
                        <span class="suggest-name">${escapeHtml(formatText(m.service_name))}${badge}</span>
                        ${dualHtml}
                        ${saved > 0 ? `<div class="bhv-sr-mrp">Save ₹${saved} &bull; <del style="color:#94a3b8;">MRP ₹${mrpToShow}</del></div>` : ""}
                        ${incNote}
                    </div>
                    ${actionHtml}
                </div>`;
    };

    let html = "";
    if (matchingTests.length > 0) {
        html += `<div style="padding:7px 14px; background:#f8fafc; font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase;">🧪 Matching Tests</div>`;
        matchingTests.forEach(m => { html += renderRow(m, false, false); });
    }
    if (matchingPackages.length > 0) {
        const hasIncluded = matchingPackages.some(x => x.includesTag);
        html += `<div style="padding:7px 14px; background:#eff6ff; font-size:11px; font-weight:800; color:#2563eb; text-transform:uppercase;">📦 ${hasIncluded ? "Related Packages (Includes This Test)" : "Matching Packages"}</div>`;
        matchingPackages.forEach(x => { html += renderRow(x.pkg, true, x.includesTag); });
    }

    suggestBox.innerHTML = html;
    suggestBox.style.display = "block";
    filterServices();
}

function selectSuggested(name) {
    document.getElementById("searchInput").value = name;
    document.getElementById("autoSuggestBox").style.display = "none";
    renderServices(name.toLowerCase());
}

// =======================================================
// 11. CART SEARCH OVERLAY (INFO ICON ON EVERY TEST & PACKAGE)
// =======================================================
function handleOverlayCartSearchInput() {
    const input = document.getElementById("overlayCartSearchInput");
    const box = document.getElementById("overlayCartSearchResults");
    if (!input || !box) return;

    const query = input.value.toLowerCase().trim();
    const pool = allServices.filter(s => !isVipFreePackage(s.service_id) && !isSurpriseItem(s));
    if (pool.length === 0) {
        box.innerHTML = `<div style="padding:18px; text-align:center; color:#64748b; font-size:13px; font-weight:600;">Loading tests &amp; packages...</div>`;
        return;
    }

    const isPkgType = (s) => {
        const t = String(s.service_type || "").toLowerCase().trim();
        return t === "profile" || t === "package" || t === "discount_profile" || t === "health_package";
    };

    const singleMem = getSelectedSingleMember();
    const targetIsVip = singleMem ? isMemberEligibleForVipRate(singleMem) : isCurrentOrderVipEligible();

    const renderRow = (m, isPkg, includesTag = false) => {
        const basicP = formatPrice(m.basic_price || m.service_price);
        const rawVip = formatPrice(m.vip_price);
        const vipP = (rawVip > 0 && rawVip <= basicP) ? rawVip : basicP;
        const vipExtraSave = Math.max(0, Math.round(basicP - vipP));
        const priceToShow = singleMem ? getPriceForSpecificMember(m, singleMem) : getEffectiveItemPrice(m, true);
        const mrpToShow = formatPrice(m.service_price);
        const saved = Math.max(0, Math.round(mrpToShow - priceToShow));
        const sId = String(m.service_id).replace(/'/g, "\\'");
        const safeName = formatText(m.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const safeType = String(m.service_type || "").replace(/'/g, "\\'");
        const infoIconHtml = ` <i class="fas fa-info-circle" style="color:var(--primary);font-size:13px;cursor:pointer;margin-left:4px;vertical-align:middle;" onclick="event.stopPropagation(); openServiceDetailsById('${sId}')" title="View test details"></i>`;
        const badge = isPkg ? `<span style="background:#e0f2fe;color:#0284c7;font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:5px;margin-left:5px;vertical-align:middle;">PACKAGE${m.number_of_test ? " • " + escapeHtml(m.number_of_test) + " Tests" : ""}</span>${infoIconHtml}` : infoIconHtml;
        const incNote = (isPkg && includesTag) ? `<div style="font-size:11px;color:#059669;font-weight:700;margin-top:2px;"><i class="fas fa-check-circle"></i> Includes this test</div>` : "";
        const fromCatalog = window.__bhvOverlayOpenedFrom === "catalog";
        const inCart = cart.some(c => String(c.service_id) === String(m.service_id));
        const actionHtml = inCart
            ? (fromCatalog ? `<button type="button" class="suggest-added-btn" onclick="event.stopPropagation(); updateQty('${sId}', -1, ${priceToShow}, '${safeName}', '${safeType}'); handleOverlayCartSearchInput();">✓ Added</button>` : `<button type="button" class="suggest-added-btn" onclick="event.stopPropagation(); closeCartTopSearchOverlay();">✓ Added</button>`)
            : (fromCatalog ? `<button type="button" class="suggest-add-btn" onclick="event.stopPropagation(); updateQty('${sId}', 1, ${priceToShow}, '${safeName}', '${safeType}'); handleOverlayCartSearchInput();">ADD +</button>` : `<button type="button" class="suggest-add-btn" onclick="event.stopPropagation(); addFromOverlayAndReturnToCart('${sId}', ${priceToShow}, '${safeName}', '${safeType}');">ADD +</button>`);
        const pill = document.getElementById("overlayCartCountPill"); if (pill) pill.innerText = String(cart.length || 0);
        const isCampNow = (typeof isCampBookingMode !== "undefined" && isCampBookingMode && typeof campConfig !== "undefined" && campConfig && campConfig.active);
        const dualHtml = isCampNow
            ? `<div class="bhv-dual-rates"><span class="bhv-rate-main camp-main">Camp ₹${priceToShow}</span><span class="bhv-rate-sub">Basic ₹${basicP} &bull; <a href="../vip/vip_member.html?mode=camp" onclick="event.stopPropagation();" style="color:#92400e;font-weight:800;text-decoration:underline;">VIP ₹${vipP}</a></span></div>`
            : (targetIsVip
                ? `<div class="bhv-dual-rates"><span class="bhv-rate-main vip-main"><i class="fas fa-crown"></i> VIP ₹${vipP}</span><span class="bhv-rate-sub basic-sub">Basic ${vipExtraSave > 0 ? `<del>₹${basicP}</del>` : `₹${basicP}`}</span></div>`
                : `<div class="bhv-dual-rates"><span class="bhv-rate-main">₹${basicP}</span><a href="../vip/vip_member.html" onclick="event.stopPropagation();try{sessionStorage.removeItem('bhavya_vip_camp_mode');}catch(e){}" class="bhv-rate-sub vip-sub" style="text-decoration:none;cursor:pointer;"><i class="fas fa-crown"></i> VIP ₹${vipP}</a></div>`);
        return `<div class="suggest-row">
                    <div class="suggest-left" onclick="openServiceDetailsById('${sId}')">
                        <span class="suggest-name">${escapeHtml(formatText(m.service_name))}${badge}</span>
                        ${dualHtml}
                        ${saved > 0 ? `<div class="bhv-sr-mrp">Save ₹${saved} &bull; <del style="color:#94a3b8;">MRP ₹${mrpToShow}</del></div>` : ""}
                        ${incNote}
                    </div>
                    ${actionHtml}
                </div>`;
    };

    let html = "";
    if (query.length === 0) {
        const popularKeys = ["cbc", "thyroid", "hba1c", "vitamin d", "lipid", "lft", "kft"];
        const popularTests = [];
        popularKeys.forEach(k => {
            const found = pool.find(s => !isPkgType(s) && !popularTests.includes(s) && String(s.service_name || "").toLowerCase().startsWith(k));
            if (found) popularTests.push(found);
        });
        const topPkgs = pool.filter(s => isPkgType(s)).slice(0, 5);

        if (popularTests.length > 0) {
            html += `<div style="padding:8px 14px; background:#f8fafc; font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase;">🔥 Popular Tests</div>`;
            popularTests.slice(0, 5).forEach(m => { html += renderRow(m, false, false); });
        }
        if (topPkgs.length > 0) {
            html += `<div style="padding:8px 14px; background:#eff6ff; font-size:11px; font-weight:800; color:#2563eb; text-transform:uppercase;">📦 Popular Health Packages</div>`;
            topPkgs.forEach(m => { html += renderRow(m, true, false); });
        }
    } else {
        const { tests: matchingTests, pkgs: matchingPackages } = buildSmartTestAndRelatedPackagesMatches(pool, query);

        if (matchingTests.length === 0 && matchingPackages.length === 0) {
            box.innerHTML = buildBookingSearchMissHtml(query);
            return;
        }

        if (matchingTests.length > 0) {
            html += `<div style="padding:8px 14px; background:#f8fafc; font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase;">🧪 Matching Tests</div>`;
            matchingTests.forEach(m => { html += renderRow(m, false, false); });
        }
        if (matchingPackages.length > 0) {
            const hasIncluded = matchingPackages.some(x => x.includesTag);
            html += `<div style="padding:8px 14px; background:#eff6ff; font-size:11px; font-weight:800; color:#2563eb; text-transform:uppercase;">📦 ${hasIncluded ? "Related Packages (Includes This Test)" : "Matching Packages"}</div>`;
            matchingPackages.forEach(x => { html += renderRow(x.pkg, true, x.includesTag); });
        }
    }

    box.innerHTML = html;
}

window.addFromOverlayAndReturnToCart = function (sId, price, name, type) {
    updateQty(sId, 1, price, name, type);
    const inp = document.getElementById("overlayCartSearchInput");
    if (inp) inp.value = "";
    if (typeof closeCartTopSearchOverlay === "function") {
        closeCartTopSearchOverlay();
    }
};

document.addEventListener("click", function (e) {
    const searchWrap = document.querySelector(".search-container");
    const suggestBox = document.getElementById("autoSuggestBox");
    if (searchWrap && suggestBox && !searchWrap.contains(e.target)) {
        suggestBox.style.display = "none";
    }
});

// =======================================================
// 12. RENDER CATALOG SERVICES (INFO ICON ON EVERY TEST & PACKAGE)
// =======================================================
function renderServices(searchQuery = "") {
    const container = document.getElementById("servicesList");
    const subContainer = document.getElementById("subCategoryContainer");
    if (!container) return;

    if (allServices.length === 0) {
        fetchBookingData();
        return;
    }

    let displayServices = allServices.filter(s => !isVipFreePackage(s.service_id) && !isSurpriseItem(s));
    let filtered = [];

    if (searchQuery && searchQuery.trim() !== "") {
        subContainer.innerHTML = "";
        filtered = (typeof window.bhavyaSmartSearch === "function")
            ? window.bhavyaSmartSearch(displayServices, searchQuery.trim())
            : displayServices.filter(s => String(s.service_name || "").toLowerCase().startsWith(searchQuery.trim().toLowerCase()));
    } else if (activeHealthChip) {
        subContainer.innerHTML = `<div style="max-width:820px; margin:0 auto; padding:2px 14px 10px; display:flex; justify-content:space-between; align-items:center;">
            <span style="font-size:12.5px; font-weight:800; color:var(--primary);"><i class="fas fa-filter"></i> Showing ${escapeHtml(formatText(activeHealthChip))} Tests &amp; Packages</span>
            <button type="button" onclick="toggleHealthChipFilter('${escapeHtml(activeHealthChip)}')" style="background:#fee2e2; color:#dc2626; border:none; padding:4px 10px; border-radius:7px; font-size:11.5px; font-weight:800; cursor:pointer;">Clear Filter ✖</button>
        </div>`;
        filtered = (typeof window.bhavyaFilterByHealthChip === "function")
            ? window.bhavyaFilterByHealthChip(displayServices, activeHealthChip)
            : displayServices;
    } else {
        filtered = displayServices.filter(s => String(s.service_type || "").toLowerCase().trim() === currentCategory);

        if (currentCategory === "profile" || currentCategory === "discount_profile") {
            let subCats = ["all", ...new Set(filtered.map(s => String(s.service_category || "Other").trim()))];
            let subHtml = `<div class="sub-cat-nav">`;
            subCats.forEach(sc => {
                let active = currentSubCategory === sc ? "active" : "";
                subHtml += `<button class="sub-cat-btn ${active}" onclick="selectSubCategory('${sc.replace(/'/g, "\\'")}')">${escapeHtml(formatText(sc))}</button>`;
            });
            subHtml += `</div>`;
            subContainer.innerHTML = subHtml;

            if (currentSubCategory !== "all") {
                filtered = filtered.filter(s => String(s.service_category || "Other").trim() === currentSubCategory);
            }
        } else {
            subContainer.innerHTML = "";
        }
    }

    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    if (campActive && !searchQuery) {
        filtered = [...filtered].sort((a, b) => (getCampRate(b) > 0 ? 1 : 0) - (getCampRate(a) > 0 ? 1 : 0));
    }

    if (filtered.length === 0) {
        container.innerHTML = "<div style='grid-column:1/-1; padding:12px 0;'>" + buildBookingSearchMissHtml(searchQuery) + "</div>";
        return;
    }

    let htmlContent = "";
    const isVip = (userPlanStatus === "vip" || userPlanStatus === "pending") && currentVipEntitlements.discount_enabled !== false;

    filtered.forEach(service => {
        const totalMrp = formatPrice(service.service_price);
        const basicPrice = formatPrice(service.basic_price || service.service_price);
        const vipPrice = formatPrice(service.vip_price || basicPrice);
        const campPrice = getCampRate(service);
        const hasCampDiscount = campActive && campPrice > 0;
        const applicablePrice = getEffectiveItemPrice(service, false);

        const s_id = String(service.service_id).replace(/'/g, "\\'");
        const inCart = cart.some(item => String(item.service_id) === String(service.service_id));

        const cleanName = formatText(service.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const cleanType = String(service.service_type || "").replace(/'/g, "\\'");
        const cleanCat = formatText(service.service_category);

        const actionBtnHtml = inCart
            ? `<button type="button" class="added-in-cart-btn" onclick="updateQty('${s_id}', -1, ${applicablePrice}, '${cleanName}', '${cleanType}')"><i class="fas fa-check"></i> Added</button>`
            : `<button type="button" class="add-to-cart-btn" onclick="updateQty('${s_id}', 1, ${applicablePrice}, '${cleanName}', '${cleanType}')">ADD +</button>`;

        let pricingHtml = "";
        if (hasCampDiscount) {
            const campSaved = Math.max(0, Math.round(totalMrp - campPrice));
            pricingHtml = `
                <div class="final-price" style="color:#059669;">
                    ₹${campPrice}
                    <span style="font-size:10px; font-weight:800; background:#d1fae5; color:#065f46; padding:2px 7px; border-radius:5px; border:1px solid #6ee7b7;">CAMP PRICE</span>
                </div>
                ${buildDiscountSublineHtml(totalMrp, campPrice, campSaved > 0 ? "Camp Offer" : "")}
                <div class="camp-4price-box">
                    <span class="c4-pill">Basic: <del>₹${basicPrice}</del></span>
                    <span class="c4-pill" style="background:#fef3c7; color:#92400e; border-color:#fde68a;">VIP: ₹${vipPrice}</span>
                </div>`;
        } else if (isVip) {
            const extraVipSave = Math.max(0, Math.round(basicPrice - vipPrice));
            const vipCompareHtml = extraVipSave > 0
                ? `<div class="vip-basic-compare-pill"><i class="fas fa-crown" style="color:#d97706;"></i> Basic: <del>₹${basicPrice}</del> • <span>VIP Saves ₹${extraVipSave} extra</span></div>`
                : `<div class="vip-basic-compare-pill"><i class="fas fa-tag" style="color:#059669;"></i> Basic Rate: ₹${basicPrice}</div>`;

            pricingHtml = `
                <div class="final-price" style="color:#059669;">
                    ₹${vipPrice} <i class="fas fa-crown" style="color:var(--warning); font-size:14px;"></i>
                    <span style="font-size:10px; font-weight:800; background:#fef3c7; color:#92400e; padding:2px 7px; border-radius:5px; border:1px solid #fde68a;">VIP RATE</span>
                </div>
                ${vipCompareHtml}
                ${buildDiscountSublineHtml(totalMrp, vipPrice)}`;
        } else {
            pricingHtml = `
                <div class="final-price">
                    ₹${basicPrice}
                    <span style="font-size:10px; font-weight:800; background:var(--primary-light); color:var(--primary); padding:2px 6px; border-radius:4px;">BASIC</span>
                </div>
                ${buildDiscountSublineHtml(totalMrp, basicPrice)}
                ${vipPrice < basicPrice ? `<div class="locked-price" onclick="openVipPromo()"><i class="fas fa-crown" style="font-size:10px; color:#d97706;"></i> VIP Rate: ₹${vipPrice} (Save ₹${Math.round(basicPrice - vipPrice)} more)</div>` : ""}`;
        }

        let sTypeLowerCase = String(service.service_type || "").toLowerCase().trim();
        let isPackageOrProfile = (sTypeLowerCase === "profile" || sTypeLowerCase === "package" || sTypeLowerCase === "discount_profile");
        let descText = service.description ? String(service.description).trim() : "";

        const infoIconHtml = isPackageOrProfile
            ? `<i class="fas fa-info-circle" onclick="openModal('${s_id}')" style="color:#3b82f6; cursor:pointer; margin-left:7px; font-size:15px;" title="View package details"></i>`
            : `<i class="fas fa-info-circle" onclick="showTestInfo('${s_id}')" style="color:#3b82f6; cursor:pointer; margin-left:7px; font-size:15px;" title="View test details"></i>`;

        let fastingVal = service.fasting ? String(service.fasting).trim() : "";
        let reportVal = service.reporting_time ? String(service.reporting_time).trim() : "";
        let metaHtml = "";
        if (fastingVal || reportVal) {
            const fText = fastingVal ? (fastingVal.toLowerCase().includes("fast") ? fastingVal : `Fasting: ${fastingVal}`) : "";
            const rText = reportVal ? (reportVal.toLowerCase().includes("report") ? reportVal : `Report: ${reportVal}`) : "";
            metaHtml = `<div class="meta-badges-row">
                ${fText ? `<span class="meta-pill-fast"><i class="fas fa-utensils"></i> ${escapeHtml(fText)}</span>` : ""}
                ${rText ? `<span class="meta-pill-report"><i class="fas fa-clock"></i> ${escapeHtml(rText)}</span>` : ""}
            </div>`;
        }

        const campTopBadge = hasCampDiscount ? `<span class="camp-badge-tag"><i class="fas fa-campground"></i> Camp Offer</span>` : "";

        if (isPackageOrProfile) {
            let descPreviewHtml = "";
            if (descText !== "") {
                let items = descText.split(/<br\s*\/?>|\n/i).filter(i => i.trim() !== "");
                if (items.length > 0) {
                    let previewItems = items.slice(0, 2).map(i => formatText(i.trim()));
                    let moreText = service.number_of_test ? `+ ${service.number_of_test} Parameters` : (items.length > 2 ? "View All Details" : "");
                    descPreviewHtml = `<div class="desc-preview"><ul>${previewItems.map(i => `<li>${escapeHtml(i)}</li>`).join("")}</ul>${moreText ? `<div class="view-more-btn" onclick="openModal('${s_id}')">${escapeHtml(moreText)}</div>` : ""}</div>`;
                }
            }
            htmlContent += `<div class="profile-item ${hasCampDiscount ? "camp-highlight" : ""}"><div class="profile-header"><div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;"><span class="profile-badge">${escapeHtml(cleanCat)}</span>${campTopBadge}</div>${service.number_of_test ? `<span class="param-badge"><i class="fas fa-microscope"></i> ${escapeHtml(service.number_of_test)} Tests</span>` : ""}</div><div class="service-info"><h3>${escapeHtml(formatText(service.service_name))} ${infoIconHtml}</h3>${metaHtml}${descPreviewHtml}</div><div class="price-action-row"><div class="price-box">${pricingHtml}</div><div class="action-container">${actionBtnHtml}</div></div></div>`;
        } else {
            let catIcon = categoryConfig[sTypeLowerCase]?.icon || defaultIcon;
            htmlContent += `<div class="service-item ${hasCampDiscount ? "camp-highlight" : ""}">
                <div class="service-item-top">
                    <div class="service-img-box">${catIcon}</div>
                    <div class="service-info-normal">
                        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px; flex-wrap:wrap;">
                            <h3>${escapeHtml(formatText(service.service_name))} ${infoIconHtml}</h3>
                            ${campTopBadge}
                        </div>
                        ${metaHtml}
                    </div>
                </div>
                <div class="price-action-row">
                    <div class="price-box">${pricingHtml}</div>
                    <div class="action-container">${actionBtnHtml}</div>
                </div>
            </div>`;
        }
    });

    container.innerHTML = htmlContent;
}

// =======================================================
// 13. CART ITEM ADD / REMOVE (QTY LOCKED TO 1 + VIP GUARD)
// =======================================================
function getRemainingEligibleMembers(pkgId) {
    if (userPlanStatus !== "vip") return [];
    const up = String(pkgId).toUpperCase();
    if (up === "VIP-FREE-001" && !currentVipEntitlements.include_blood_pkg) return [];
    if (up === "VIP-FREE-002" && !currentVipEntitlements.include_ecg_pft_pkg) return [];
    const claimedArr = (up === "VIP-FREE-002") ? vipEcgPftClaimedBy : vipBloodClaimedBy;
    const claimedLower = claimedArr.map(n => String(n).trim().toLowerCase());
    return vipMembersList.filter(m => !claimedLower.includes(String(m).trim().toLowerCase()));
}

function updateQty(id, change, price, name, type) {
    id = String(id);
    const upId = id.toUpperCase();

    let index = cart.findIndex(item => String(item.service_id) === id);

    if (change <= 0) {
        if (index > -1) {
            cart.splice(index, 1);
            showToast("Removed from cart.", "error");
        }
    } else {
        if (index > -1) {
            showToast("Already added in cart.", "success");
            return;
        }

        if (isVipFreePackage(upId)) {
            const eligible = getRemainingEligibleMembers(upId);
            if (eligible.length === 0) {
                showMsg("This complimentary package is not available or already claimed.", "Not Available");
                return;
            }
        }

        const svcObj = findCatalogServiceById(id);
        const campP = svcObj ? getCampRate(svcObj) : 0;
        const effectivePrice = svcObj ? getEffectiveItemPrice(svcObj, currentView === "cart") : price;
        const defaultLabCost = upId === "VIP-FREE-001" ? VIP_BLOOD_B2B_COST : 0;
        const singleMem = getSelectedSingleMember();

        cart.push({
            service_id: id,
            service_name: name,
            price: effectivePrice,
            mrp_price: svcObj ? formatPrice(svcObj.service_price) : effectivePrice,
            basic_price: svcObj ? formatPrice(svcObj.basic_price || svcObj.service_price) : effectivePrice,
            vip_price: svcObj ? formatPrice(svcObj.vip_price || svcObj.basic_price || effectivePrice) : effectivePrice,
            camp_price: campP,
            is_camp_item: !!(isCampBookingMode && campConfig.active && campP > 0),
            vip_target_member: isVipFreePackage(upId) ? (selectedVipClaimMember || (singleMem ? singleMem.name : "")) : "",
            assigned_member_ids: singleMem ? [singleMem.id] : [],
            qty: 1,
            service_type: type,
            labs: svcObj ? (svcObj.labs || "") : "",
            lab_cost: svcObj ? (Number(svcObj.lab_cost) || defaultLabCost) : defaultLabCost
        });
        showToast("Added to cart!", "success");
    }

    syncCartMemberAssignments();
    saveCartState();
    updateCartUI();

    if (currentView === "booking") {
        renderServices(document.getElementById("searchInput").value.toLowerCase());
    } else if (currentView === "cart") {
        if (cart.length === 0) {
            showEmptyCartState();
        } else {
            autoAssignGroupLabs();
            ensureAddMoreAboveSelectedPackages();
            renderSelectedPackagesSection();
            renderStep3AddressMode();
            renderStep4DateTimeVisibility();
            renderCartRecommendations();
            calculateFinalBill();
            validateCheckout();
        }
    }
}

function updateCartUI() {
    const topCartBtn = document.getElementById("topCartBtn");
    const cartBar = document.getElementById("bottomCartBar");
    const cartText = document.getElementById("bottomCartText");
    const totalItems = cart.length;
    let totalPrice = 0;

    cart.forEach(item => {
        const s = getCartItemPricingSummary(item);
        totalPrice += Number(s.lineTotal || 0);
    });

    if (topCartBtn) topCartBtn.innerText = `🛒 Cart (${totalItems})`;
    if (typeof updateOverlayCartCount === "function") updateOverlayCartCount();

    if (totalItems > 0) {
        if (cartText) cartText.innerHTML = `${totalItems} Item${totalItems > 1 ? "s" : ""} <span style="color:#94a3b8; margin:0 6px;">|</span> ₹${Math.round(totalPrice)}`;
        if (cartBar) cartBar.classList.add("visible");
    } else {
        if (cartBar) cartBar.classList.remove("visible");
    }
    checkSurpriseBannerStatus();
}

function toggleView(view) {
    if (view === "cart") {
        currentView = "cart";
        syncCartMemberAssignments();
        syncCartPricesWithCurrentPlan();
        handleBannerDisplay();
        document.getElementById("bookingView").style.display = "none";
        document.getElementById("cartView").style.display = "block";
        document.getElementById("topCartBtn").style.display = "none";
        document.getElementById("navBackText").innerText = "Back";
        document.getElementById("pageMainTitle").innerText = isCampBookingMode && campConfig.active ? "Camp Checkout" : "Checkout";
        window.scrollTo(0, 0);

        if (cart.length === 0) {
            showEmptyCartState();
        } else {
            document.getElementById("emptyCartDesign").style.display = "none";
            document.getElementById("cartCheckoutProcess").style.display = "block";
            initCartCheckout5Step();
        }
    } else {
        currentView = "booking";
        handleBannerDisplay();
        document.getElementById("cartView").style.display = "none";
        document.getElementById("bookingView").style.display = "block";
        document.getElementById("topCartBtn").style.display = "inline-block";
        document.getElementById("navBackText").innerText = "Home";
        document.getElementById("pageMainTitle").innerText = "Book Lab Tests & Packages";
        window.scrollTo(0, 0);
        updateCartUI();

        if (allServices.length === 0) {
            fetchBookingData();
        } else {
            renderCategories();
            renderServices(document.getElementById("searchInput").value.toLowerCase());
        }
    }
}
// =======================================================
// BHAVYA DIAGNOSTICS - BOOKING ENGINE
// Part 2 of 3: Sections 14 to 20
// =======================================================

// =======================================================
// 14. 5-STEP ACCORDION CHECKOUT CONTROLLER
// =======================================================
function toggleAccordionStep(stepNum) {
    const fbUser = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
    const isLoggedIn = !!(fbUser || localStorage.getItem("bhavya_uid") || localStorage.getItem("bhavya_user_id") || document.getElementById("accStep1")?.classList.contains("done"));
    if (stepNum > 1 && !isLoggedIn) {
        showToast("Please complete Step 1 (Mobile Login) first.", "error");
        setActiveAccordionStep(1);
        return;
    }
    setActiveAccordionStep(stepNum);
}

function setActiveAccordionStep(stepNum) {
    activeAccordionStep = stepNum;
    [1, 2, 3, 4, 5].forEach(n => {
        const card = document.getElementById(`accStep${n}`);
        if (!card) return;
        card.classList.toggle("active", n === stepNum);
    });
    if (typeof syncBkWizardFromAccordion === "function") syncBkWizardFromAccordion(stepNum);
}

async function initCartCheckout5Step() {
    window.__bhvWizardInitLock = true;
    autoAssignGroupLabs();
    ensureAddMoreAboveSelectedPackages();
    renderSelectedPackagesSection();
    renderCartRecommendations();
    calculateFinalBill();

    const authUser = await getAuthUser();
    const isLoggedIn = !!(authUser || localStorage.getItem("bhavya_uid") || localStorage.getItem("bhavya_user_id"));

    if (isLoggedIn) {
        await syncLoggedInAccordionState();
    } else {
        document.getElementById("step1LoginFormBox").style.display = "block";
        document.getElementById("step1PostLoginPrefsBox").style.display = "none";
        document.getElementById("accSum1").innerText = "Not logged in";
        document.getElementById("accStep1").classList.remove("done");
        setActiveAccordionStep(1);
        renderSavedMembersList();
        renderStep3AddressMode();
        renderSavedAddressesList();
        initDefaultStep4DateSlots();
    }
    window.__bhvWizardInitLock = false;
    if (typeof setBkWizardStage === "function") setBkWizardStage(1, true);
    validateCheckout();
}

async function syncLoggedInAccordionState() {
    if (db) {
        try {
            const authUser = await getAuthUser();
            if (authUser) {
                localStorage.setItem("bhavya_uid", authUser.uid);
                localStorage.setItem("bhavya_cart_owner_uid", authUser.uid);
                if (!userBookingsRealtimeUnsub) startUserBookingsSync(authUser.uid);

                const doc = await db.collection("patients").doc(authUser.uid).get();
                if (doc.exists) {
                    const data = doc.data();
                    const didExpire = await checkAndAutoExpireBookingVip(authUser, data);
                    if (didExpire) return;

                    localStorage.setItem("bhavya_profile_cache", JSON.stringify(data));
                    currentVipEntitlements = getParsedVipEntitlements(data);
                    patientReferralFlagFromDoc = !!data.referral_code_used;
                    recomputeUserBookingLimits();
                    vipBloodClaimedBy = Array.isArray(data.vip_blood_claimed_by) ? data.vip_blood_claimed_by : [];
                    vipEcgPftClaimedBy = Array.isArray(data.vip_ecg_pft_claimed_by) ? data.vip_ecg_pft_claimed_by : [];
                    savedMembers = buildMergedSavedMembers(data);
                    savedAddresses = buildMergedSavedAddresses(data);
                    accountHolderName = data.name || data.patient_name || accountHolderName || "";
                    bookingData.mobile = String(data.mobile || data.mobile_number || authUser.phoneNumber || "").replace(/^\+91/, "");
                    bookingData.email = data.email || "";
                    userWalletBalance = Number(data.current_wallet_balance ?? data.wallet_balance ?? 0);
                    const wTxt = document.getElementById("walletBalTxt");
                    if (wTxt) wTxt.innerText = userWalletBalance;
                }
            }
        } catch (e) {}
    }

    if (savedMembers.length === 0) {
        try {
            const c = JSON.parse(localStorage.getItem("bhavya_profile_cache") || "null");
            if (c) {
                currentVipEntitlements = getParsedVipEntitlements(c);
                savedMembers = buildMergedSavedMembers(c);
                savedAddresses = buildMergedSavedAddresses(c);
            }
        } catch (e) {}
    }

    selectedMemberIds = selectedMemberIds.filter(id => savedMembers.some(m => m.id === id)).slice(0, 1);
    if (savedMembers.length > 0 && selectedMemberIds.length === 0) {
        selectedMemberIds = [savedMembers[0].id];
    }
    applySelectedMembersPricing(false);
    ensureFirstAddressPreselected();

    const displayUser = accountHolderName || localStorage.getItem("bhavya_name") || "Patient";
    const displayMob = bookingData.mobile || String(localStorage.getItem("bhavya_mobile") || "").replace(/^\+91/, "");

    document.getElementById("accStep1").classList.add("done");
    document.getElementById("accSum1").innerText = displayMob ? `${displayUser} • +91 ${displayMob}` : displayUser;
    document.getElementById("prefsVerifiedUserLabel").innerText = `${displayUser} (+91 ${displayMob})`;

    document.getElementById("step1LoginFormBox").style.display = "none";
    document.getElementById("step1PostLoginPrefsBox").style.display = "block";

    renderSavedMembersList();
    renderSelectedPackagesSection();
    renderStep3AddressMode();
    renderSavedAddressesList();
    initDefaultStep4DateSlots();
    calculateFinalBill();

    if (activeAccordionStep === 1 && !step1PrefsCompleted) {
        setActiveAccordionStep(2);
    }
    validateCheckout();
}

// =======================================================
// 15. STEP 1: MOBILE + NAME + INLINE OTP -> ADMIN MAIL + PREFS
// =======================================================
function sendInlineStep1Otp() {
    const name = document.getElementById("step1UserName").value.trim();
    const mobile = document.getElementById("step1Mobile").value.trim().replace(/\D/g, "");

    if (!name) {
        return showMsg("Please enter your Full Name (this will be added to your member list).", "Name Required");
    }
    if (mobile.length !== 10) {
        return showMsg("Please enter a valid 10-digit Mobile Number.", "Invalid Mobile");
    }

    const btn = document.getElementById("step1ContinueBtn");
    btn.disabled = true;
    btn.innerText = "Sending OTP...";

    try {
        if (!window.step1RecaptchaVerifier) {
            window.step1RecaptchaVerifier = new firebase.auth.RecaptchaVerifier("step1-recaptcha-container", { size: "normal" });
            window.step1RecaptchaVerifier.render();
        }
    } catch (e) {}

    firebase.auth().signInWithPhoneNumber("+91" + mobile, window.step1RecaptchaVerifier)
        .then((result) => {
            step1InlineConfirmationResult = result;
            document.getElementById("step1-recaptcha-container").style.display = "none";
            document.getElementById("step1OtpInlineBox").style.display = "block";
            btn.style.display = "none";
            showToast("OTP Sent to +91 " + mobile, "success");
            setTimeout(() => document.getElementById("step1OtpInput")?.focus(), 100);
        })
        .catch((err) => {
            console.error("Step 1 OTP error:", err);
            btn.disabled = false;
            btn.innerHTML = 'Continue <i class="fas fa-arrow-right"></i>';
            showMsg("Unable to send OTP. Please complete captcha and try again.", "OTP Failed");
        });
}

function verifyInlineStep1Otp() {
    const otp = document.getElementById("step1OtpInput").value.trim();
    if (otp.length !== 6) {
        return showMsg("Please enter the 6-digit OTP sent to your mobile.", "Invalid OTP");
    }

    const btn = document.getElementById("step1VerifyOtpBtn");
    btn.disabled = true;
    btn.innerText = "Verifying...";

    step1InlineConfirmationResult.confirm(otp).then(async (result) => {
        const user = result.user;
        const typedName = document.getElementById("step1UserName").value.trim();
        const cleanMob = String(user.phoneNumber || "").replace(/^\+91/, "");
        let customUserId = generateCustomUserId(typedName, cleanMob);
        let isNewRegistration = false;

        enforceCartOwnerIsolation(user.uid);

        localStorage.setItem("bhavya_uid", user.uid);
        localStorage.setItem("bhavya_cart_owner_uid", user.uid);
        localStorage.setItem("bhavya_mobile", user.phoneNumber);
        localStorage.setItem("bhavya_role", "patient");
        localStorage.setItem("bhavya_name", typedName);

        bookingData.mobile = cleanMob;
        accountHolderName = typedName;

        const existingSnap = db ? await db.collection("patients").doc(user.uid).get().catch(() => null) : null;
        if (!existingSnap || !existingSnap.exists) {
            isNewRegistration = true;
            const firstMember = {
                id: "mem_" + Date.now(),
                name: typedName,
                dob: "",
                age: "",
                age_display: "",
                gender: "",
                is_vip_member: false,
                vip_locked: false
            };
            savedMembers = [firstMember];
            selectedMemberIds = [firstMember.id];

            await savePatientToFirebase({
                user_id: customUserId,
                udi: user.uid,
                name: typedName,
                patient_name: typedName,
                mobile: cleanMob,
                mobile_number: cleanMob,
                role: "patient",
                referral_code: customUserId,
                saved_members: savedMembers,
                current_wallet_balance: WELCOME_BONUS_AMOUNT,
                wallet_balance: WELCOME_BONUS_AMOUNT,
                withdrawable_balance: 0,
                welcome_bonus_credited: true,
                current_plan_status: "basic",
                plan: "basic",
                status: "active",
                created_at: firebase.firestore.FieldValue.serverTimestamp()
            });

            syncPublicReferralCode(customUserId, user.uid, customUserId);

            db.collection("wallet_transactions").add({
                uid: user.uid,
                user_id: customUserId,
                type: "credit",
                amount: WELCOME_BONUS_AMOUNT,
                description: "Welcome Bonus on First Login (Test Discount)",
                reference: "WELCOME-100",
                created_at: firebase.firestore.FieldValue.serverTimestamp()
            }).catch(() => {});

            showToast(`Verified! ₹${WELCOME_BONUS_AMOUNT} Welcome Bonus added.`, "success");
        } else {
            const ex = existingSnap.data();
            accountHolderName = ex.name || ex.patient_name || typedName;
            if (ex.user_id && ex.user_id.length <= 12) customUserId = ex.user_id;
            currentVipEntitlements = getParsedVipEntitlements(ex);
            savedMembers = buildMergedSavedMembers(ex);
            if (typedName && !savedMembers.some(m => m.name.toLowerCase() === typedName.toLowerCase())) {
                const addedMem = {
                    id: "mem_" + Date.now(),
                    name: typedName,
                    dob: "",
                    age: "",
                    age_display: "",
                    gender: "",
                    is_vip_member: false,
                    vip_locked: false
                };
                savedMembers.push(addedMem);
                selectedMemberIds = [addedMem.id];
                await savePatientToFirebase({ saved_members: savedMembers });
            } else if (savedMembers.length > 0 && selectedMemberIds.length === 0) {
                selectedMemberIds = [savedMembers[0].id];
            }
            savedAddresses = buildMergedSavedAddresses(ex);
            ensureFirstAddressPreselected();
            if (ex.email) {
                const gmailInp = document.getElementById("postLoginGmailInput");
                if (gmailInp) gmailInp.value = ex.email;
            }
            showToast("Mobile Verified!", "success");
        }

        localStorage.setItem("bhavya_user_id", customUserId);

        const cartTestsSummary = cart.length > 0
            ? cart.map(c => `${c.service_name} (₹${Number(c.price || 0)})`).join(", ")
            : "No tests in cart yet";
        const loginTypeLabel = isNewRegistration ? "New Patient Registered via Cart" : "Patient Logged In via Cart";

        sendAutoEmail({
            type: "contact",
            to: ["contact@bhavyadiagnostics.com", "booking@bhavyadiagnostics.com"],
            subject: `🔔 ${loginTypeLabel}: ${accountHolderName} (+91 ${cleanMob})`,
            html: `<div style="font-family:Arial,sans-serif;max-width:580px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                    <div style="background:#0056b3;color:#ffffff;padding:15px 20px;">
                        <h3 style="margin:0;font-size:17px;">${escapeHtml(loginTypeLabel)}</h3>
                    </div>
                    <div style="padding:18px 20px;color:#1e293b;font-size:13.5px;line-height:1.65;">
                        <p style="margin:0 0 8px;"><b>Patient Name:</b> ${escapeHtml(accountHolderName)}</p>
                        <p style="margin:0 0 8px;"><b>Mobile:</b> +91 ${escapeHtml(cleanMob)}</p>
                        <p style="margin:0 0 8px;"><b>User ID:</b> ${escapeHtml(customUserId)}</p>
                        <p style="margin:0 0 8px;"><b>Status:</b> ${isNewRegistration ? "New Account Created (₹100 Welcome Bonus Credited)" : "Existing Account Verified"}</p>
                        <p style="margin:0;"><b>Current Cart Items:</b> ${escapeHtml(cartTestsSummary)}</p>
                    </div>
                   </div>`
        });

        document.getElementById("prefsVerifiedUserLabel").innerText = `${accountHolderName} (+91 ${cleanMob})`;
        document.getElementById("step1LoginFormBox").style.display = "none";
        document.getElementById("step1PostLoginPrefsBox").style.display = "block";

        let fastAdvanceToStep2 = false;
        if (!isNewRegistration) {
            try {
                const curU = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
                if (curU && db) {
                    const pSnap = await db.collection("patients").doc(curU.uid).get();
                    const pDat = pSnap.exists ? (pSnap.data() || {}) : {};
                    if (pDat.email && String(pDat.email).includes("@")) {
                        bookingData.email = pDat.email;
                        const emInp = document.getElementById("postLoginEmailInput");
                        if (emInp) emInp.value = pDat.email;
                        fastAdvanceToStep2 = true;
                    }
                }
            } catch (e) {}
        }

        if (fastAdvanceToStep2) {
            step1PrefsCompleted = false;
            document.getElementById("accStep1")?.classList.add("done");
            const s1 = document.getElementById("accSum1");
            if (s1) s1.innerText = `${accountHolderName} • +91 ${cleanMob}`;
            setActiveAccordionStep(2);
        } else {
            step1PrefsCompleted = true;
        }

        await startRealtimePatientSync();
    }).catch(() => {
        btn.disabled = false;
        btn.innerText = "Verify OTP & Continue";
        showMsg("Invalid OTP. Please check and try again.", "Verification Failed");
    });
}

async function submitPostLoginPrefs() {
    const notifOn = !!document.getElementById("postLoginNotifToggle")?.checked;
    const gmail = String(document.getElementById("postLoginGmailInput")?.value || "").trim().toLowerCase();

    if (gmail && !gmail.includes("@")) {
        return showMsg("Please enter a valid Gmail address or leave it blank.", "Invalid Gmail");
    }

    bookingData.email = gmail;

    if (notifOn && typeof window.bhavyaEnablePushNotifications === "function") {
        window.bhavyaEnablePushNotifications(false).catch(() => {});
    }

    const updateObj = {
        push_enabled: notifOn,
        email: gmail
    };

    if (gmail && gmail.includes("@") && !welcomeEmailAlreadySent) {
        welcomeEmailAlreadySent = true;
        updateObj.welcome_email_sent = true;
        sendAutoEmail({
            type: "contact",
            to: gmail,
            subject: "Welcome to Bhavya Diagnostics!",
            html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;padding:20px;">
                    <h2 style="color:#0056b3;margin-top:0;">Welcome to Bhavya Diagnostics!</h2>
                    <p>Dear <b>${escapeHtml(accountHolderName || "Patient")}</b>,</p>
                    <p>Thank you for logging in to <b>Bhavya Diagnostics</b> (Main Jhajjar Road, Bahadurgarh). Your digital reports and booking updates will be sent here.</p>
                   </div>`
        });
    }

    await savePatientToFirebase(updateObj);

    const displayUser = accountHolderName || "Patient";
    const displayMob = bookingData.mobile || "";
    document.getElementById("accStep1").classList.add("done");
    document.getElementById("accSum1").innerText = `${displayUser} • +91 ${displayMob}`;

    renderSavedMembersList();
    setActiveAccordionStep(2);
    validateCheckout();
}

// =======================================================
// 16. STEP 2: SINGLE MEMBER + DOB OR AGE + REPORT NAME LOCK
// =======================================================
function ensureReportNameLockNoteInStep2() {
    const body2 = document.getElementById("accBody2");
    if (!body2) return;
    if (document.getElementById("reportNameLockNote")) return;

    const note = document.createElement("div");
    note.id = "reportNameLockNote";
    note.style.cssText = "margin-top:10px; background:#fffbeb; border:1px solid #fde68a; color:#92400e; border-radius:10px; padding:8px 10px; font-size:11px; font-weight:700; line-height:1.45;";
    note.innerHTML = `<i class="fas fa-shield-alt" style="color:#d97706;"></i> <b>Report Name Policy:</b> Lab report will be issued strictly in the selected member's Name, Age &amp; Gender. For another family member, book separately after confirming (same address &amp; slot gets <b>Free Clubbed Collection</b>).<div style="margin-top:6px; padding-top:5px; border-top:1px dashed #fcd34d; color:#78350f; font-size:11.5px;"><b>ध्यान दें:</b> कृपया जिस मरीज़ का टेस्ट होना है, उसी का सही नाम और जहाँ सैंपल कलेक्शन होना है, वही सही पता दर्ज करें।</div>`;

    const continueBtn = body2.querySelector("button.btn-orange");
    if (continueBtn && continueBtn.parentNode === body2) {
        body2.insertBefore(note, continueBtn);
    } else {
        body2.appendChild(note);
    }
}

function renderSavedMembersList() {
    const container = document.getElementById("savedMembersListContainer");
    const noteEl = document.getElementById("vipPricingStatusNote");
    const countBadge = document.getElementById("selectedMembersCountBadge");
    if (!container) return;

    ensureReportNameLockNoteInStep2();

    selectedMemberIds = selectedMemberIds.filter(id => savedMembers.some(m => m.id === id)).slice(0, 1);
    if (savedMembers.length > 0 && selectedMemberIds.length === 0) {
        selectedMemberIds = [savedMembers[0].id];
    }

    if (countBadge) {
        countBadge.innerText = selectedMemberIds.length === 1 ? "1 Selected" : "Select 1";
    }

    if (savedMembers.length === 0) {
        container.innerHTML = `<p style="font-size:12.5px; color:var(--text-muted); margin:0 0 10px;">No saved member yet. Click <b>+ Add Member</b> below.</p>`;
        toggleAddMemberSubform(true);
        return;
    }

    if (!editingMemberId) {
        toggleAddMemberSubform(false);
    }

    const isAccountVip = (userPlanStatus === "vip" || userPlanStatus === "pending");

    let html = "";
    savedMembers.forEach(m => {
        const isSel = selectedMemberIds[0] === m.id;
        const ageLabel = formatMemberAgeDisplay(m);
        const subMeta = [ageLabel, m.gender || ""].filter(Boolean).join(" • ") || "Complete DOB / Age & Gender";
        const isLockedVip = isBookingMemberVipLocked(m);
        const needsLegacyAge = isLockedVip && (!hasValidMemberAge(m) || !m.gender);

        const badgeHtml = isLockedVip
            ? `<span style="background:#fef3c7; color:#b45309; border:1px solid #fde68a; font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px;"><i class="fas fa-crown"></i> VIP Member</span>`
            : (isAccountVip
                ? `<span style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px;">Basic Rate</span>`
                : "");

        const safeId = escapeHtml(m.id).replace(/'/g, "\\'");

        let rightBtnHtml = "";
        if (isLockedVip && !needsLegacyAge) {
            rightBtnHtml = `<span title="Locked VIP Member. Use Patient Dashboard → Request Edit for corrections." style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:5px 9px; border-radius:8px; font-size:10.5px; font-weight:800; display:inline-flex; align-items:center; gap:4px; flex-shrink:0;">
                <i class="fas fa-lock" style="color:#d97706;"></i> VIP Locked
            </span>`;
        } else if (needsLegacyAge) {
            rightBtnHtml = `<button type="button" onclick="event.stopPropagation(); editBookingMember('${safeId}');" style="background:#fef3c7; color:#92400e; border:1px solid #f59e0b; padding:6px 9px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:4px; flex-shrink:0;">
                <i class="fas fa-calendar-alt"></i> Add Age/DOB
            </button>`;
        } else {
            rightBtnHtml = `<button type="button" onclick="event.stopPropagation(); editBookingMember('${safeId}');" title="Edit Member" style="background:#eff6ff; color:var(--primary); border:1px solid #bfdbfe; padding:6px 10px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:4px; flex-shrink:0;">
                <i class="fas fa-pen" style="font-size:10px;"></i> Edit
            </button>`;
        }

        html += `
            <div class="saved-item-card ${isSel ? "selected" : ""}" onclick="toggleSavedMemberSelection('${safeId}')">
                <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
                    <span class="saved-radio-dot">${isSel ? "✓" : ""}</span>
                    <div style="min-width:0;">
                        <div style="font-size:14px; font-weight:800; color:var(--text-main); display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            <span>${escapeHtml(m.name)}</span>
                            ${badgeHtml}
                        </div>
                        <div style="font-size:11.5px; color:var(--text-muted); font-weight:600; margin-top:2px;">${escapeHtml(subMeta)}</div>
                    </div>
                </div>
                ${rightBtnHtml}
            </div>`;
    });

    container.innerHTML = html;

    if (noteEl) {
        const singleMem = getSelectedSingleMember();
        const isSelVip = singleMem && isMemberEligibleForVipRate(singleMem);

        if (isAccountVip) {
            if (!currentVipEntitlements.discount_enabled) {
                noteEl.style.display = "block";
                noteEl.style.background = "#f8fafc";
                noteEl.style.border = "1px solid #cbd5e1";
                noteEl.style.color = "#475569";
                noteEl.innerHTML = `<i class="fas fa-info-circle"></i> Standard test rates apply for this booking.`;
            } else if (!isSelVip) {
                noteEl.style.display = "block";
                noteEl.style.background = "#eff6ff";
                noteEl.style.border = "1px solid #bfdbfe";
                noteEl.style.color = "#1e40af";
                noteEl.innerHTML = `<i class="fas fa-info-circle"></i> Non-VIP Member selected — cart prices automatically switched to <b>Standard Basic Rates</b>.`;
            } else {
                noteEl.style.display = "block";
                noteEl.style.background = "#ecfdf5";
                noteEl.style.border = "1px solid #86efac";
                noteEl.style.color = "#065f46";
                noteEl.innerHTML = `<i class="fas fa-crown" style="color:#d97706;"></i> VIP Member selected — exclusive <b>VIP Discounted Rates</b> applied!`;
            }
        } else {
            noteEl.style.display = "none";
        }
    }
}

function toggleSavedMemberSelection(memberId) {
    const member = savedMembers.find(m => m.id === memberId);
    if (!member) return;

    selectedMemberIds = [memberId];

    const blockedVipItem = cart.find(c => isVipFreePackage(c.service_id) && !getMemberVipPackageStatus(member, c.service_id).eligible);
    if (blockedVipItem) {
        const st = getMemberVipPackageStatus(member, blockedVipItem.service_id);
        showToast(`${member.name} is not eligible for ${blockedVipItem.service_name} (${st.reason}).`, "error");
    }

    applySelectedMembersPricing(true);
    renderSavedMembersList();
    renderSelectedPackagesSection();
    renderCartRecommendations();
    calculateFinalBill();
    validateCheckout();
}

function toggleAddMemberSubform(show, isEditMode = false) {
    const form = document.getElementById("addMemberSubform");
    const btn = document.getElementById("btnShowAddMemberForm");
    if (!form) return;

    const headingEl = form.querySelector("strong");
    const saveBtn = form.querySelector("button.btn-main");
    const nInp = document.getElementById("newMemberName");

    if (show) {
        if (!isEditMode) {
            editingMemberId = "";
            const dInp = document.getElementById("newMemberDob");
            const gInp = document.getElementById("newMemberGender");
            const yInp = document.getElementById("newMemberAgeYears");
            const mInp = document.getElementById("newMemberAgeMonths");
            const dayInp = document.getElementById("newMemberAgeDays");
            const ageBadge = document.getElementById("newMemberAgeDisplay");

            if (nInp) { nInp.value = ""; nInp.readOnly = false; nInp.style.background = ""; }
            if (dInp) dInp.value = "";
            if (gInp) gInp.value = "";
            if (yInp) yInp.value = "";
            if (mInp) mInp.value = "";
            if (dayInp) dayInp.value = "";
            if (ageBadge) ageBadge.style.display = "none";
            if (typeof switchMemberAgeInputMode === "function") switchMemberAgeInputMode("dob");
            if (typeof onMemberDobUpdated === "function") onMemberDobUpdated();
            if (headingEl) headingEl.innerHTML = '<i class="fas fa-user-plus"></i> Family Member Details';
            if (saveBtn) saveBtn.innerHTML = '<i class="fas fa-check"></i> Save Member';
        }
        form.style.display = "block";
        if (btn) btn.style.display = "none";
    } else {
        editingMemberId = "";
        if (nInp) { nInp.readOnly = false; nInp.style.background = ""; }
        form.style.display = "none";
        if (btn) btn.style.display = "flex";
        if (headingEl) headingEl.innerHTML = '<i class="fas fa-user-plus"></i> Family Member Details';
        if (saveBtn) saveBtn.innerHTML = '<i class="fas fa-check"></i> Save Member';
    }
}

window.editBookingMember = function (memberId) {
    const member = savedMembers.find(m => String(m.id) === String(memberId));
    if (!member) return;

    const isLockedVip = isBookingMemberVipLocked(member);
    const hasCompleteProfile = !!(hasValidMemberAge(member) && member.gender);

    if (isLockedVip && hasCompleteProfile) {
        showMsg("VIP members are locked and cannot be edited here. To request a spelling or DOB correction, open Patient Dashboard → Profile → Request Edit.", "VIP Member Locked");
        return;
    }

    editingMemberId = member.id;
    toggleAddMemberSubform(true, true);

    const form = document.getElementById("addMemberSubform");
    const headingEl = form ? form.querySelector("strong") : null;
    const saveBtn = form ? form.querySelector("button.btn-main") : null;
    if (headingEl) {
        headingEl.innerHTML = isLockedVip
            ? '<i class="fas fa-lock"></i> Complete Age/DOB &amp; Gender (VIP Name Locked)'
            : '<i class="fas fa-user-edit"></i> Edit Family Member';
    }
    if (saveBtn) saveBtn.innerHTML = '<i class="fas fa-check"></i> Update Member';

    const nInp = document.getElementById("newMemberName");
    const dInp = document.getElementById("newMemberDob");
    const gInp = document.getElementById("newMemberGender");
    const yInp = document.getElementById("newMemberAgeYears");
    const mInp = document.getElementById("newMemberAgeMonths");
    const dayInp = document.getElementById("newMemberAgeDays");

    if (nInp) {
        nInp.value = member.name || "";
        nInp.readOnly = isLockedVip;
        nInp.style.background = isLockedVip ? "#e2e8f0" : "";
    }
    if (gInp) gInp.value = member.gender || "";

    if (member.dob) {
        if (dInp) dInp.value = member.dob;
        if (typeof switchMemberAgeInputMode === "function") switchMemberAgeInputMode("dob");
        if (typeof onMemberDobUpdated === "function") onMemberDobUpdated();
    } else if (hasValidMemberAge(member)) {
        if (dInp) dInp.value = "";
        if (yInp) yInp.value = (member.age_years ?? member.age ?? "") || "";
        if (mInp) mInp.value = member.age_months || "";
        if (dayInp) dayInp.value = member.age_days || "";
        if (typeof onDirectAgeUpdated === "function") onDirectAgeUpdated();
    } else {
        if (dInp) dInp.value = "";
        if (yInp) yInp.value = "";
        if (mInp) mInp.value = "";
        if (dayInp) dayInp.value = "";
        if (typeof switchMemberAgeInputMode === "function") switchMemberAgeInputMode("dob");
        if (typeof onMemberDobUpdated === "function") onMemberDobUpdated();
    }

    if (form) form.scrollIntoView({ behavior: "smooth", block: "nearest" });
};

async function saveNewFamilyMember() {
    const nInp = document.getElementById("newMemberName");
    let name = String(nInp?.value || "").trim();
    const gender = String(document.getElementById("newMemberGender")?.value || "").trim();

    if (!name || !gender) {
        return showMsg("Please enter Member Full Name and select Gender.", "Incomplete Member Details");
    }

    const dobInp = document.getElementById("newMemberDob");
    const daySel = document.getElementById("newMemberDobDay");
    const monthSel = document.getElementById("newMemberDobMonth");
    const yearSel = document.getElementById("newMemberDobYear");

    let dob = String(dobInp?.value || "").trim();
    if (!dob && daySel && monthSel && yearSel && daySel.value && monthSel.value && yearSel.value) {
        dob = `${yearSel.value}-${monthSel.value}-${daySel.value}`;
        if (dobInp) dobInp.value = dob;
    }

    const inputYears = Math.max(0, parseInt(document.getElementById("newMemberAgeYears")?.value || "0", 10) || 0);
    const inputMonths = Math.max(0, parseInt(document.getElementById("newMemberAgeMonths")?.value || "0", 10) || 0);
    const inputDays = Math.max(0, parseInt(document.getElementById("newMemberAgeDays")?.value || "0", 10) || 0);
    const hasDirectAge = (inputYears > 0 || inputMonths > 0 || inputDays > 0);

    let ageYears = 0;
    let ageMonths = 0;
    let ageDays = 0;
    let ageDisplay = "";
    let ageMode = "dob";

    if (dob) {
        const det = getDetailedAgeFromDob(dob);
        if (!det) {
            return showMsg("Please select a valid Date of Birth or enter Age directly.", "Invalid Date of Birth");
        }
        ageYears = det.years;
        ageMonths = det.months;
        ageDays = det.days;
        ageDisplay = det.label;
        ageMode = "dob";
    } else if (hasDirectAge) {
        if (inputYears > 120 || inputMonths > 11 || inputDays > 30) {
            return showMsg("Please enter a valid Age (Years 0–120, Months 0–11, or Days 1–30 for infants under 1 month).", "Invalid Age");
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
        return showMsg("Please enter either Date of Birth or Age (any one is required).", "DOB or Age Required");
    }

    const isEditing = !!editingMemberId;
    let existingIdx = isEditing
        ? savedMembers.findIndex(m => String(m.id) === String(editingMemberId))
        : savedMembers.findIndex(m => String(m.name || "").trim().toLowerCase() === name.toLowerCase());

    let keepLockedVip = false;
    if (existingIdx > -1 && isBookingMemberVipLocked(savedMembers[existingIdx])) {
        const target = savedMembers[existingIdx];
        if (hasValidMemberAge(target) && target.gender) {
            toggleAddMemberSubform(false);
            return showMsg("VIP members are locked and cannot be edited.", "VIP Member Locked");
        }
        name = target.name;
        keepLockedVip = true;
    }

    const memberId = existingIdx > -1 ? savedMembers[existingIdx].id : ("mem_" + Date.now());
    const memberObj = {
        id: memberId,
        name: name,
        dob: dob,
        age: ageYears,
        age_years: ageYears,
        age_months: ageMonths,
        age_days: ageDays,
        age_display: ageDisplay,
        age_input_mode: ageMode,
        gender: gender,
        is_vip_member: keepLockedVip,
        vip_locked: keepLockedVip
    };

    if (existingIdx > -1) savedMembers[existingIdx] = memberObj;
    else savedMembers.push(memberObj);

    selectedMemberIds = [memberId];
    applySelectedMembersPricing(true);

    const authUser = await getAuthUser();
    if (db && authUser) {
        const updatePayload = { saved_members: savedMembers };
        if (accountHolderName && name.toLowerCase() === accountHolderName.toLowerCase()) {
            updatePayload.dob = dob;
            updatePayload.age = ageYears;
            updatePayload.age_years = ageYears;
            updatePayload.age_months = ageMonths;
            updatePayload.age_days = ageDays;
            updatePayload.age_display = ageDisplay;
            updatePayload.gender = gender;
        }
        await savePatientToFirebase(updatePayload);
        db.collection("patients").doc(authUser.uid).collection("members").doc(memberId).set({
            ...memberObj,
            uid: authUser.uid,
            mobile: bookingData.mobile || "",
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true }).catch(() => {});
    }

    toggleAddMemberSubform(false);
    renderSavedMembersList();
    renderSelectedPackagesSection();
    calculateFinalBill();
    validateCheckout();
    showToast(isEditing ? `${name} updated!` : `${name} added & selected!`, "success");
}

function confirmStep2Member() {
    const singleMember = getSelectedSingleMember();
    if (!singleMember) {
        return showMsg("Please select or add a patient member for this booking.", "Select Member");
    }

    if (!hasValidMemberAge(singleMember) || !singleMember.gender) {
        editBookingMember(singleMember.id);
        return showMsg(`Please enter Date of Birth or Age and Gender for ${singleMember.name}, then click Update Member.`, "Age/DOB & Gender Required");
    }

    const blockedVipItem = cart.find(c => isVipFreePackage(c.service_id) && !getMemberVipPackageStatus(singleMember, c.service_id).eligible);
    if (blockedVipItem) {
        const st = getMemberVipPackageStatus(singleMember, blockedVipItem.service_id);
        return showMsg(`${singleMember.name} cannot claim "${blockedVipItem.service_name}" (${st.reason}). Please select an eligible VIP member or remove the VIP package from your cart.`, "VIP Package Protection");
    }

    applySelectedMembersPricing(true);
    document.getElementById("accStep2").classList.add("done");
    document.getElementById("accSum2").innerText = `${singleMember.name} (${formatMemberAgeDisplay(singleMember)}, ${singleMember.gender})`;

    ensureFirstAddressPreselected();
    renderStep3AddressMode();
    renderSavedAddressesList();
    setActiveAccordionStep(3);
    validateCheckout();
}

// =======================================================
// 17. STEP 3: ADDRESS + "CHANGE ADDRESS" ABOVE CENTRE VISIT
// =======================================================
function injectChangeAddressAboveCentreCard(showChangeOption) {
    const centreCard = document.getElementById("centreVisitAddressCard");
    if (!centreCard) return;

    let strip = document.getElementById("centreChangeAddrStrip");
    if (!showChangeOption) {
        if (strip) strip.remove();
        return;
    }

    if (!strip) {
        strip = document.createElement("div");
        strip.id = "centreChangeAddrStrip";
        strip.style.cssText = "display:flex; justify-content:space-between; align-items:center; gap:8px; padding-bottom:8px; margin-bottom:8px; border-bottom:1px dashed #cbd5e1;";
        strip.innerHTML = `
            <span style="font-size:11px; font-weight:700; color:#64748b;">Centre Visit Address</span>
            <button type="button" onclick="openChangeAddressFromCenter()" style="background:#eff6ff; color:#0056b3; border:1px solid #bfdbfe; padding:3px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                <i class="fas fa-map-marker-alt" style="font-size:10px;"></i> Change Address
            </button>`;
        centreCard.insertBefore(strip, centreCard.firstChild);
    }
}

window.openChangeAddressFromCenter = function () {
    forceShowPatientAddressBox = true;
    const patientWrap = document.getElementById("patientAddressSectionWrap");
    if (patientWrap) patientWrap.style.display = "block";
    renderSavedAddressesList();

    const hasServiceableSaved = savedAddresses.some(a => isPincodeServiceable(a.pincode));
    if (!hasServiceableSaved) toggleAddAddressSubform(true);

    if (patientWrap) patientWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
    showToast("Select or add a Home Collection address (e.g. 124507) to switch back.", "success");
};

function renderStep3AddressMode() {
    const box = document.getElementById("step3CollectionModeBox");
    const patientWrap = document.getElementById("patientAddressSectionWrap");
    const centreCard = document.getElementById("centreVisitAddressCard");
    const campCard = document.getElementById("campVenueAddressCard");
    const step3Title = document.querySelector("#accStep3 .acc-title");
    if (!box) return;

    renderedLabClusters = buildSmartLabClusters();
    const campActive = isCampBookingActiveNow();
    const activeAddr = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
    const activePin = (activeAddr && activeAddr.pincode) || document.getElementById("headerPincodeInput")?.value || bookingData.pincode || "";
    const canHomeAtPin = !campActive && (activePin.length !== 6 || isPincodeServiceable(activePin));

    const allItemsHomeCapable = renderedLabClusters.every(c => c.homeEligible);
    const isHomeSelected = canHomeAtPin && allItemsHomeCapable && (selectedFulfillmentGlobal === "home");

    let html = "";
    if (campActive) {
        html += `<div style="background:#ecfdf5; border:1px solid #6ee7b7; color:#065f46; padding:9px 12px; border-radius:10px; font-size:12px; font-weight:700; margin-bottom:10px;">
            <i class="fas fa-campground"></i> Health Camp (${escapeHtml(campConfig.area_name || "Camp")}) — Sample collected at Camp Venue below
        </div>`;
    } else if (allItemsHomeCapable) {
        const homeBtnClick = canHomeAtPin ? `setGlobalFulfillment('home')` : `openChangeAddressFromCenter()`;
        const homeBtnOpacity = canHomeAtPin ? "" : "opacity:0.75;";
        html += `
            <div class="service-toggle-box">
                <button type="button" class="toggle-btn ${isHomeSelected ? "active" : ""}" style="${homeBtnOpacity}" onclick="${homeBtnClick}">
                    <i class="fas fa-home"></i> Home Collection ${!canHomeAtPin ? "🔒" : ""}
                </button>
                <button type="button" class="toggle-btn ${!isHomeSelected ? "active" : ""}" onclick="setGlobalFulfillment('center')">
                    <i class="fas fa-hospital"></i> Centre Visit
                </button>
            </div>`;
    } else {
        html += `<div style="background:#fef3c7; border:1px solid #fde68a; color:#92400e; padding:8px 11px; border-radius:9px; font-size:11.5px; font-weight:700; margin-bottom:10px;">
            <i class="fas fa-info-circle"></i> Centre Visit required for selected ECG/PFT tests.
        </div>`;
    }

    box.innerHTML = html;

    if (step3Title) {
        step3Title.innerHTML = campActive
            ? '<i class="fas fa-campground"></i> Camp Venue Address'
            : '<i class="fas fa-map-marker-alt"></i> Address';
    }

    if (isHomeSelected) {
        forceShowPatientAddressBox = false;
        if (patientWrap) patientWrap.style.display = "block";
        if (centreCard) centreCard.style.display = "none";
        if (campCard) campCard.style.display = "none";
        injectChangeAddressAboveCentreCard(false);
    } else if (campActive) {
        if (centreCard) centreCard.style.display = "none";
        if (campCard) {
            renderCampVenueCard();
            campCard.style.display = "block";
        }
        injectChangeAddressAboveCentreCard(false);
        if (patientWrap) patientWrap.style.display = "none";
        const sum3 = document.getElementById("accSum3");
        if (sum3) sum3.innerText = `Health Camp • ${String(campConfig.area_name || "Camp").trim()}`;
    } else {
        if (campCard) campCard.style.display = "none";
        if (centreCard) centreCard.style.display = "block";
        injectChangeAddressAboveCentreCard(allItemsHomeCapable);
        if (patientWrap) patientWrap.style.display = forceShowPatientAddressBox ? "block" : "none";
        const sum3 = document.getElementById("accSum3");
        if (sum3) sum3.innerText = "Centre Visit • Main Jhajjar Road";
    }
}


// Wrap updateStep3AddressPreviewCard for Camp Mode preview
(function wrapStep3PreviewForCamp() {
    if (typeof updateStep3AddressPreviewCard !== "function" || updateStep3AddressPreviewCard.__bhvCampWrap) return;
    const __origPreviewFn = updateStep3AddressPreviewCard;
    updateStep3AddressPreviewCard = function (addr, opts = {}) {
        if ((opts && opts.campActive) || (isCampBookingActiveNow() && !addr)) {
            const box = document.getElementById("accStep3AddressPreview");
            if (!box) return;
            const areaLbl = (opts && opts.campArea) || (campConfig && campConfig.area_name) || "Health Camp";
            const fullAddr = getCampFullAddressText();
            const timeLbl = getCampTimingSummaryText();
            box.innerHTML = `<div class="acc-addr-preview-main">
                <div class="acc-addr-preview-title"><i class="fas fa-campground" style="color:#059669;"></i> Health Camp &bull; ${escapeHtml(areaLbl)}</div>
                <div class="acc-addr-preview-line">${escapeHtml(fullAddr)}${timeLbl ? " • " + escapeHtml(timeLbl) : ""}</div>
            </div><span class="acc-addr-preview-edit">View</span>`;
            box.style.display = "flex";
            return;
        }
        return __origPreviewFn.apply(this, arguments);
    };
    updateStep3AddressPreviewCard.__bhvCampWrap = true;
})();

function setGlobalFulfillment(mode) {
    if (mode === "home") {
        const activeAddr = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
        const pin = (activeAddr && activeAddr.pincode) || document.getElementById("headerPincodeInput")?.value || "";
        if (pin.length === 6 && !isPincodeServiceable(pin)) {
            openChangeAddressFromCenter();
            return;
        }
        forceShowPatientAddressBox = false;
    } else {
        forceShowPatientAddressBox = false;
    }
    selectedFulfillmentGlobal = mode;
    cart.forEach(item => {
        item.fulfillment = isVipEcgPftItem(item) ? "center" : mode;
    });
    saveCartState();
    renderStep3AddressMode();
    if (mode === "home") renderSavedAddressesList();
    calculateFinalBill();
    validateCheckout();
}

function renderSavedAddressesList() {
    const container = document.getElementById("savedAddressesListContainer");
    if (!container) return;

    ensureFirstAddressPreselected();

    if (savedAddresses.length === 0) {
        container.innerHTML = `<p style="font-size:12.5px; color:var(--text-muted); margin:0 0 10px;">No saved address yet. Click <b>+ Add Address</b> below.</p>`;
        toggleAddAddressSubform(true);
        return;
    }

    if (!editingAddressId && !forceShowPatientAddressBox) {
        toggleAddAddressSubform(false);
    }

    let html = "";
    savedAddresses.forEach((addr, index) => {
        const isSel = addr.id === selectedAddressId;
        const okPin = isPincodeServiceable(addr.pincode);
        const primaryTag = index === 0
            ? `<span style="background:#eff6ff; color:var(--primary); border:1px solid #bfdbfe; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px;">Default #1</span>`
            : "";
        const pinBadge = okPin
            ? `<span style="background:#dcfce7; color:#166534; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px;">Home Collection ✓</span>`
            : `<span style="background:#fef3c7; color:#92400e; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px;">Centre Visit Only</span>`;

        const safeId = escapeHtml(addr.id).replace(/'/g, "\\'");
        const fullAddrDisplay = formatCheckoutFullAddressLine(addr);
        const hasGps = !!(addr.lat && addr.lng) || !!addr.map_link;
        const gpsBadge = hasGps
            ? `<span class="saved-addr-gps-pill"><i class="fas fa-map-pin"></i> GPS Pinned</span>`
            : `<span><i class="fas fa-map-marker-alt" style="color:#94a3b8;"></i> Pincode: ${escapeHtml(addr.pincode || "-")}</span>`;

        html += `
            <div class="saved-item-card ${isSel ? "selected" : ""}" onclick="selectSavedAddress('${safeId}')">
                <div style="display:flex; align-items:flex-start; gap:10px; min-width:0; flex:1;">
                    <span class="saved-radio-dot" style="margin-top:2px;">${isSel ? "✓" : ""}</span>
                    <div style="min-width:0; flex:1;">
                        <div style="font-size:13.5px; font-weight:800; color:var(--text-main); display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            <span>${escapeHtml(addr.label || "Home")} • ${escapeHtml(addr.area || addr.city)}</span>
                            ${primaryTag}
                            ${pinBadge}
                        </div>
                        <div class="saved-addr-detail">${escapeHtml(fullAddrDisplay)}</div>
                        <div class="saved-addr-meta">${gpsBadge}</div>
                    </div>
                </div>
                <button type="button" onclick="event.stopPropagation(); editBookingAddress('${safeId}');" title="Edit Address" style="background:#eff6ff; color:var(--primary); border:1px solid #bfdbfe; padding:6px 10px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:4px; flex-shrink:0;">
                    <i class="fas fa-pen" style="font-size:10px;"></i> Edit
                </button>
            </div>`;
    });

    container.innerHTML = html;
}

function selectSavedAddress(addrId) {
    selectedAddressId = addrId;
    const addr = savedAddresses.find(a => a.id === addrId);
    if (addr) {
        bookingData.area = addr.area || "";
        bookingData.city = String(addr.city || "Bahadurgarh").toLowerCase();
        bookingData.pincode = addr.pincode || "";
        bookingData.address = addr.full_address || addr.address_line || addr.area || "";
        bookingData.lat = addr.lat || "";
        bookingData.lng = addr.lng || "";
        bookingData.map_link = addr.map_link || "";

        if (addr.pincode) handleHeaderPincodeChange(addr.pincode, true);

        const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
        const clusters = buildSmartLabClusters();
        if (!campActive && isPincodeServiceable(addr.pincode) && clusters.every(c => c.homeEligible)) {
            selectedFulfillmentGlobal = "home";
            forceShowPatientAddressBox = false;
            cart.forEach(item => {
                if (!isVipEcgPftItem(item)) item.fulfillment = "home";
            });
            saveCartState();
            showToast(`Home Collection active for ${addr.label || "Home"} (${addr.pincode})`, "success");
        }
    }
    renderSavedAddressesList();
    renderStep3AddressMode();
    calculateFinalBill();
    validateCheckout();
}

function toggleAddAddressSubform(show, isEditMode = false) {
    const form = document.getElementById("addAddressSubform");
    const btn = document.getElementById("btnShowAddAddressForm");
    if (!form) return;

    const headingEl = form.querySelector("strong");
    const saveBtn = form.querySelector("button.btn-main");

    if (show) {
        if (!isEditMode) {
            editingAddressId = "";
            const headerPin = document.getElementById("headerPincodeInput")?.value || "";
            const lblInp = document.getElementById("newAddrLabel");
            const pinInp = document.getElementById("newAddrPincode");
            const areaInp = document.getElementById("newAddrArea");
            const cityInp = document.getElementById("newAddrCity");
            const lineInp = document.getElementById("newAddrLine");
            if (lblInp) lblInp.value = "Home";
            if (pinInp) pinInp.value = (headerPin.length === 6 && isPincodeServiceable(headerPin)) ? headerPin : "";
            if (areaInp) areaInp.value = "";
            if (cityInp) cityInp.value = "";
            if (lineInp) lineInp.value = "";
            pendingTempGps = { lat: "", lng: "", map_link: "" };
            if (headingEl) headingEl.innerHTML = '<i class="fas fa-home"></i> Add New Address';
            if (saveBtn) saveBtn.innerHTML = '<i class="fas fa-check"></i> Save Address';
        }
        form.style.display = "block";
        if (btn) btn.style.display = "none";
    } else {
        editingAddressId = "";
        form.style.display = "none";
        if (btn) btn.style.display = "flex";
        if (headingEl) headingEl.innerHTML = '<i class="fas fa-home"></i> Add New Address';
        if (saveBtn) saveBtn.innerHTML = '<i class="fas fa-check"></i> Save Address';
    }
}

window.editBookingAddress = function (addrId) {
    const addr = savedAddresses.find(a => String(a.id) === String(addrId));
    if (!addr) return;

    editingAddressId = addr.id;
    toggleAddAddressSubform(true, true);

    const form = document.getElementById("addAddressSubform");
    const headingEl = form ? form.querySelector("strong") : null;
    const saveBtn = form ? form.querySelector("button.btn-main") : null;
    if (headingEl) headingEl.innerHTML = '<i class="fas fa-edit"></i> Edit Collection Address';
    if (saveBtn) saveBtn.innerHTML = '<i class="fas fa-check"></i> Update Address';

    const lblInp = document.getElementById("newAddrLabel");
    const pinInp = document.getElementById("newAddrPincode");
    const areaInp = document.getElementById("newAddrArea");
    const cityInp = document.getElementById("newAddrCity");
    const lineInp = document.getElementById("newAddrLine");

    if (lblInp) lblInp.value = addr.label || "Home";
    if (pinInp) pinInp.value = addr.pincode || "";
    if (areaInp) areaInp.value = addr.area || "";
    if (cityInp) cityInp.value = addr.city || "Bahadurgarh";
    if (lineInp) lineInp.value = addr.address_line || addr.address || addr.full_address || "";

    pendingTempGps = { lat: addr.lat || "", lng: addr.lng || "", map_link: addr.map_link || "" };
    if (form) form.scrollIntoView({ behavior: "smooth", block: "nearest" });
};

function detectPatientLocation() {
    const btn = document.getElementById("btnDetectLocation");
    const statusMsg = document.getElementById("locationStatusMsg");

    if (!navigator.geolocation) {
        if (statusMsg) {
            statusMsg.style.color = "var(--danger)";
            statusMsg.innerText = "GPS location is not supported by your browser. Please enter address manually.";
        }
        return;
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Detecting Location...';
    if (statusMsg) {
        statusMsg.style.color = "var(--primary)";
        statusMsg.innerText = "Please allow location access on your device...";
    }

    navigator.geolocation.getCurrentPosition(
        async (position) => {
            const lat = position.coords.latitude.toFixed(6);
            const lng = position.coords.longitude.toFixed(6);
            pendingTempGps = { lat, lng, map_link: `https://www.google.com/maps?q=${lat},${lng}` };

            try {
                const geo = (typeof window.bhavyaReverseGeocodeEnglish === "function")
                    ? await window.bhavyaReverseGeocodeEnglish(lat, lng)
                    : null;

                if (geo) {
                    if (geo.area && document.getElementById("newAddrArea")) document.getElementById("newAddrArea").value = geo.area;
                    if (geo.city && document.getElementById("newAddrCity")) document.getElementById("newAddrCity").value = geo.city;
                    if (geo.pincode && document.getElementById("newAddrPincode")) {
                        document.getElementById("newAddrPincode").value = geo.pincode;
                        handleHeaderPincodeChange(geo.pincode, true);
                    }
                    if (geo.fullAddress && document.getElementById("newAddrLine")) document.getElementById("newAddrLine").value = geo.fullAddress;

                    if (statusMsg) {
                        statusMsg.style.color = "var(--success-dark)";
                        statusMsg.innerHTML = '<i class="fas fa-check-circle"></i> GPS location detected! Verify House No &amp; Sector below.';
                    }
                } else if (statusMsg) {
                    statusMsg.style.color = "var(--warning)";
                    statusMsg.innerText = "GPS pin captured! Please fill Sector, City & Pincode below.";
                }
            } catch (e) {
                if (statusMsg) {
                    statusMsg.style.color = "var(--warning)";
                    statusMsg.innerText = "GPS pin captured! Please enter address details below.";
                }
            } finally {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-check"></i> Location Detected (Re-detect)';
            }
        },
        (err) => {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-crosshairs"></i> Detect Current Location (GPS)';
            if (statusMsg) {
                statusMsg.style.color = "var(--danger)";
                statusMsg.innerText = err.code === 1
                    ? "Location permission denied. Please enter address manually."
                    : "Could not detect location. Please enter address manually.";
            }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
}

async function saveNewCollectionAddress() {
    const label = String(document.getElementById("newAddrLabel")?.value || "Home").trim();
    const pincode = String(document.getElementById("newAddrPincode")?.value || "").trim().replace(/\D/g, "");
    const area = String(document.getElementById("newAddrArea")?.value || "").trim();
    const city = String(document.getElementById("newAddrCity")?.value || "").trim();
    const addrLine = String(document.getElementById("newAddrLine")?.value || "").trim();

    if (pincode.length !== 6 || !area || !city || !addrLine) {
        return showMsg("Please enter 6-digit Pincode, Sector/Area, City, and Complete House/Street Address.", "Incomplete Address");
    }

    const isEditing = !!editingAddressId;
    const existingIdx = isEditing
        ? savedAddresses.findIndex(a => String(a.id) === String(editingAddressId))
        : -1;
    const addrId = existingIdx > -1 ? savedAddresses[existingIdx].id : ("addr_" + Date.now());

    const addrObj = {
        id: addrId,
        label: label,
        area: area,
        city: city,
        pincode: pincode,
        address_line: addrLine,
        full_address: `${addrLine}, ${area}`,
        lat: pendingTempGps.lat || "",
        lng: pendingTempGps.lng || "",
        map_link: pendingTempGps.map_link || ""
    };

    if (existingIdx > -1) savedAddresses[existingIdx] = addrObj;
    else savedAddresses.push(addrObj);
    selectedAddressId = addrId;

    bookingData.area = addrObj.area;
    bookingData.city = addrObj.city.toLowerCase();
    bookingData.pincode = addrObj.pincode;
    bookingData.address = addrObj.full_address;
    bookingData.lat = addrObj.lat;
    bookingData.lng = addrObj.lng;
    bookingData.map_link = addrObj.map_link;

    handleHeaderPincodeChange(pincode, true);

    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    const clusters = buildSmartLabClusters();
    if (!campActive && isPincodeServiceable(pincode) && clusters.every(c => c.homeEligible)) {
        selectedFulfillmentGlobal = "home";
        forceShowPatientAddressBox = false;
        cart.forEach(item => {
            if (!isVipEcgPftItem(item)) item.fulfillment = "home";
        });
        saveCartState();
    }

    const authUser = await getAuthUser();
    if (db && authUser) {
        const primaryAddr = savedAddresses[0] || addrObj;
        await savePatientToFirebase({
            saved_addresses: savedAddresses,
            area: primaryAddr.area,
            city: primaryAddr.city,
            city_village: primaryAddr.city,
            pincode: primaryAddr.pincode,
            address: primaryAddr.address_line
        });
        db.collection("patients").doc(authUser.uid).collection("addresses").doc(addrId).set({
            ...addrObj,
            uid: authUser.uid,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true }).catch(() => {});
    }

    toggleAddAddressSubform(false);
    renderSavedAddressesList();
    renderStep3AddressMode();
    calculateFinalBill();
    validateCheckout();
    showToast(isEditing ? "Address updated!" : "Address saved!", "success");
}

function confirmStep3Address() {
    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    const isCentreMode = campActive || selectedFulfillmentGlobal === "center" || !hasNonVipEcgItemsInCart();

    if (campActive) {
        const campAreaLbl = String((campConfig && campConfig.area_name) || "Health Camp").trim();
        const campVenueAddr = getCampFullAddressText();
        bookingData.area = campAreaLbl;
        bookingData.city = "bahadurgarh";
        bookingData.pincode = getCampPincode();
        bookingData.address = campVenueAddr;
        bookingData.lat = "";
        bookingData.lng = "";
        bookingData.map_link = "";
        forceShowPatientAddressBox = false;
        document.getElementById("accStep3").classList.add("done");
        updateStep3AddressPreviewCard(null, { campActive: true, campArea: campAreaLbl, isCenter: false });
        document.getElementById("accSum3").innerText = `Health Camp • ${campAreaLbl}`;
    } else if (isCentreMode) {
        bookingData.area = "Main Jhajjar Road";
        bookingData.city = "bahadurgarh";
        bookingData.pincode = "124507";
        bookingData.address = BHAVYA_CENTRE_ADDRESS;
        forceShowPatientAddressBox = false;
        document.getElementById("accStep3").classList.add("done");
        updateStep3AddressPreviewCard(null, { campActive: !!campActive, campArea: campConfig?.area_name, isCenter: !campActive });
            document.getElementById("accSum3").innerText = campActive
            ? `Health Camp • ${campConfig.area_name || "Camp"}`
            : "Centre Visit • Main Jhajjar Road";
    } else {
        const addr = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
        if (!addr) {
            return showMsg("Please add a Patient Address or choose Centre Visit.", "Address Required");
        }
        const headerPin = String(document.getElementById("headerPincodeInput")?.value || "").replace(/\D/g, "");
        const effPin = String(addr.pincode || headerPin || "").replace(/\D/g, "");
        const effLine = String(addr.address_line || addr.full_address || addr.address || addr.area || "").trim();

        if (effPin.length !== 6 || !effLine) {
            editBookingAddress(addr.id);
            return showMsg("Please complete Pincode and House/Street Address, then tap Update Address.", "Address Incomplete");
        }

        bookingData.area = addr.area || "";
        bookingData.city = String(addr.city || "Bahadurgarh").toLowerCase();
        bookingData.pincode = effPin;
        bookingData.address = addr.full_address || `${effLine}${addr.area ? ", " + addr.area : ""}`;
        bookingData.lat = addr.lat || "";
        bookingData.lng = addr.lng || "";
        bookingData.map_link = addr.map_link || "";

        document.getElementById("accStep3").classList.add("done");
        document.getElementById("accSum3").innerText = formatCheckoutCompactAddressPill(addr);
            updateStep3AddressPreviewCard(addr, { campActive: false, isCenter: false });
    }

    initDefaultStep4DateSlots();
    calculateFinalBill();
    setActiveAccordionStep(4);
    validateCheckout();
}

// =======================================================
// 18. STEP 4: DATE & TIME (COMMON LABS + SEPARATE VIP ECG/PFT)
// =======================================================
function getLocalIsoDateOffset(daysOffset = 0) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

function renderStep4DateTimeVisibility() {
    const regBox = document.getElementById("regularDateTimeBox");
    const vipBox = document.getElementById("vipEcgPftSlotSection");
    if (regBox) regBox.style.display = hasNonVipEcgItemsInCart() ? "block" : "none";
    if (vipBox) vipBox.style.display = hasVipEcgPftInCart() ? "block" : "none";
}

function initDefaultStep4DateSlots() {
    const todayIso = getLocalIsoDateOffset(0);
    const tomorrowIso = getLocalIsoDateOffset(1);
    const campActive = isCampBookingActiveNow();

    renderStep4DateTimeVisibility();
    syncCampStep4Ui(campActive);

    const dateInp = document.getElementById("step4DateInput");
    if (campActive) {
        const bkBounds = getCampBookableDateBounds(todayIso);
        if (dateInp) {
            dateInp.min = bkBounds.minDate;
            if (bkBounds.maxDate) dateInp.max = bkBounds.maxDate;
            else dateInp.removeAttribute("max");
        }
        if (bkBounds.hasDates) {
            if (!selectedCollectionDate || selectedCollectionDate < bkBounds.minDate || selectedCollectionDate > bkBounds.maxDate) {
                selectedCollectionDate = bkBounds.minDate;
                selectedCollectionTime = "";
            }
        } else if (!selectedCollectionDate || selectedCollectionDate < todayIso) {
            selectedCollectionDate = todayIso;
        }
        if (selectedCollectionTime) {
            const avail = generateCampSlotLabels(selectedCollectionDate).slots;
            if (!avail.includes(selectedCollectionTime)) selectedCollectionTime = "";
        }
    } else {
        if (dateInp) {
            dateInp.min = todayIso;
            dateInp.removeAttribute("max");
        }
        if (!selectedCollectionDate) selectedCollectionDate = todayIso;
    }
    if (dateInp) dateInp.value = selectedCollectionDate;

    updateQuickDateChipHighlight(todayIso, tomorrowIso);
    if (typeof refreshCollectionDateVisualBar === "function") refreshCollectionDateVisualBar();
    renderStep4TimeSlots(selectedCollectionDate);

    const vipDateInp = document.getElementById("vipEcgDateInput");
    if (vipDateInp) vipDateInp.min = todayIso;
    if (!vipEcgCollectionDate) vipEcgCollectionDate = todayIso;
    if (vipDateInp) vipDateInp.value = vipEcgCollectionDate;

    updateVipEcgQuickDateHighlight(todayIso, tomorrowIso);
    renderVipEcgTimeSlots(vipEcgCollectionDate);
}

function updateQuickDateChipHighlight(todayIso, tomorrowIso) {
    const cToday = document.getElementById("chipDateToday");
    const cTomorrow = document.getElementById("chipDateTomorrow");
    if (cToday) cToday.classList.toggle("selected", selectedCollectionDate === todayIso);
    if (cTomorrow) cTomorrow.classList.toggle("selected", selectedCollectionDate === tomorrowIso);
}

function selectQuickDateChip(which) {
    const todayIso = getLocalIsoDateOffset(0);
    const tomorrowIso = getLocalIsoDateOffset(1);
    selectedCollectionDate = (which === "tomorrow") ? tomorrowIso : todayIso;
    selectedCollectionTime = "";

    const dateInp = document.getElementById("step4DateInput");
    if (dateInp) dateInp.value = selectedCollectionDate;

    updateQuickDateChipHighlight(todayIso, tomorrowIso);
    if (typeof refreshCollectionDateVisualBar === "function") refreshCollectionDateVisualBar();
    renderStep4TimeSlots(selectedCollectionDate);
    syncLabSlotsMap();
    calculateFinalBill();
    validateCheckout();
}

function onStep4DateInputChange(val) {
    if (!val) return;
    if (isCampBookingActiveNow()) {
        const bkBounds = getCampBookableDateBounds(getLocalIsoDateOffset(0));
        if (bkBounds.hasDates && (val < bkBounds.minDate || (bkBounds.maxDate && val > bkBounds.maxDate))) {
            showToast("Please select a date within the Health Camp schedule.", "error");
            val = bkBounds.minDate;
            const dateInp = document.getElementById("step4DateInput");
            if (dateInp) dateInp.value = val;
        }
    }
    selectedCollectionDate = val;
    selectedCollectionTime = "";
    updateQuickDateChipHighlight(getLocalIsoDateOffset(0), getLocalIsoDateOffset(1));
    if (typeof refreshCollectionDateVisualBar === "function") refreshCollectionDateVisualBar();
    renderStep4TimeSlots(val);
    syncLabSlotsMap();
    calculateFinalBill();
    validateCheckout();
}

function parseTime(t) {
    if (!t) return null;
    let match = t.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (!match) return null;
    let h = parseInt(match[1]);
    let m = parseInt(match[2]);
    let ampm = match[3].toUpperCase();
    if (ampm === "PM" && h < 12) h += 12;
    if (ampm === "AM" && h === 12) h = 0;
    return h * 60 + m;
}

function formatTime(mins) {
    let h = Math.floor(mins / 60);
    let m = mins % 60;
    let ampm = h >= 12 ? "PM" : "AM";
    let h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return `${h12.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")} ${ampm}`;
}

function buildTimeSlotsHtml(dateStr, selectedSlotStr, clickHandlerName) {
    const todayIso = getLocalIsoDateOffset(0);
    const isToday = (dateStr === todayIso);
    const now = new Date();
    const currentMins = (now.getHours() * 60) + now.getMinutes();
    const bufferMins = (userPlanStatus === "pending" && !isBookingForOtherPatient) ? 120 : 30;

    const o = parseTime("07:00 AM");
    const c = parseTime("08:00 PM");

    let html = "";
    let count = 0;
    for (let t = o; t <= c - 30; t += 30) {
        if (isToday && t < (currentMins + bufferMins)) continue;
        const slotStr = formatTime(t);
        const isSel = selectedSlotStr === slotStr;
        html += `<button type="button" class="slot-btn notranslate ${isSel ? "selected" : ""}" onclick="${clickHandlerName}('${slotStr}')">${slotStr}</button>`;
        count++;
    }

    if (count === 0) {
        html = `<div style="grid-column:1/-1; font-size:12px; color:#dc2626; font-weight:700; padding:6px 0;">
            No more slots left for Today (7:00 AM – 8:00 PM). Tap <b>Tomorrow</b> above.
        </div>`;
    }
    return html;
}

function renderStep4TimeSlots(dateStr) {
    const grid = document.getElementById("step4TimeSlotsGrid");
    if (!grid || !dateStr) return;
    grid.innerHTML = isCampBookingActiveNow()
        ? buildCampTimeSlotsHtml(dateStr, selectedCollectionTime, "selectStep4TimeSlot")
        : buildTimeSlotsHtml(dateStr, selectedCollectionTime, "selectStep4TimeSlot");
    if (typeof syncStep4After4PmWarning === "function") syncStep4After4PmWarning();
}

function selectStep4TimeSlot(timeStr) {
    selectedCollectionTime = timeStr;
    document.querySelectorAll("#step4TimeSlotsGrid .slot-btn").forEach(btn => {
        btn.classList.toggle("selected", btn.innerText === timeStr);
    });
    if (typeof syncStep4After4PmWarning === "function") syncStep4After4PmWarning();
    syncLabSlotsMap();
    calculateFinalBill();
    validateCheckout();
}

function updateVipEcgQuickDateHighlight(todayIso, tomorrowIso) {
    const cToday = document.getElementById("vipChipDateToday");
    const cTomorrow = document.getElementById("vipChipDateTomorrow");
    if (cToday) cToday.classList.toggle("selected", vipEcgCollectionDate === todayIso);
    if (cTomorrow) cTomorrow.classList.toggle("selected", vipEcgCollectionDate === tomorrowIso);
}

function selectVipEcgQuickDate(which) {
    const todayIso = getLocalIsoDateOffset(0);
    const tomorrowIso = getLocalIsoDateOffset(1);
    vipEcgCollectionDate = (which === "tomorrow") ? tomorrowIso : todayIso;
    vipEcgCollectionTime = "";

    const inp = document.getElementById("vipEcgDateInput");
    if (inp) inp.value = vipEcgCollectionDate;

    updateVipEcgQuickDateHighlight(todayIso, tomorrowIso);
    renderVipEcgTimeSlots(vipEcgCollectionDate);
    syncLabSlotsMap();
    validateCheckout();
}

function onVipEcgDateChange(val) {
    if (!val) return;
    vipEcgCollectionDate = val;
    vipEcgCollectionTime = "";
    updateVipEcgQuickDateHighlight(getLocalIsoDateOffset(0), getLocalIsoDateOffset(1));
    renderVipEcgTimeSlots(val);
    syncLabSlotsMap();
    validateCheckout();
}

function renderVipEcgTimeSlots(dateStr) {
    const grid = document.getElementById("vipEcgTimeSlotsGrid");
    if (!grid || !dateStr) return;
    grid.innerHTML = buildTimeSlotsHtml(dateStr, vipEcgCollectionTime, "selectVipEcgTimeSlot");
}

function selectVipEcgTimeSlot(timeStr) {
    vipEcgCollectionTime = timeStr;
    document.querySelectorAll("#vipEcgTimeSlotsGrid .slot-btn").forEach(btn => {
        btn.classList.toggle("selected", btn.innerText === timeStr);
    });
    syncLabSlotsMap();
    validateCheckout();
}

function syncLabSlotsMap() {
    labSlots = {};
    cart.forEach(item => {
        if (isVipEcgPftItem(item)) return;
        const lid = item.selected_lab_id || "BHAVYA_DIAGNOSTICS";
        labSlots[lid] = {
            date: selectedCollectionDate || "",
            time: selectedCollectionTime || "",
            lab_name: item.selected_lab_name || selectedLabNameGlobal || "Bhavya Diagnostics"
        };
    });

    if (hasVipEcgPftInCart()) {
        labSlots["VIP_ECG_PFT_CENTRE"] = {
            date: vipEcgCollectionDate || "",
            time: vipEcgCollectionTime || "",
            lab_name: "Bhavya Diagnostics (ECG + PFT + 50+ BCA)"
        };
    }
}

function confirmStep4DateTime() {
    const hasRegular = hasNonVipEcgItemsInCart();
    const hasVipEcg = hasVipEcgPftInCart();

    if (hasRegular && isCampBookingActiveNow()) {
        const bkBounds = getCampBookableDateBounds(getLocalIsoDateOffset(0));
        if (bkBounds.campEnded) {
            return showMsg("This Health Camp has ended. Please exit Camp Mode to place a regular booking.", "Camp Ended");
        }
        if (bkBounds.hasDates && (selectedCollectionDate < bkBounds.minDate || selectedCollectionDate > bkBounds.maxDate)) {
            return showMsg("Please select a valid Health Camp date.", "Camp Date Required");
        }
        const validCampSlots = generateCampSlotLabels(selectedCollectionDate).slots;
        if (!selectedCollectionTime || !validCampSlots.includes(selectedCollectionTime)) {
            return showMsg("Please select an available Health Camp time slot.", "Camp Time Slot Required");
        }
    }
    if (hasRegular && (!selectedCollectionDate || !selectedCollectionTime)) {
        return showMsg("Please select Date and Time Slot for your lab tests.", "Date & Time Required");
    }
    if (hasVipEcg && (!vipEcgCollectionDate || !vipEcgCollectionTime)) {
        return showMsg("Please select a separate Centre Visit Date and Time Slot for VIP ECG + PFT + 50+ Parameters.", "VIP ECG/PFT Slot Required");
    }

    syncLabSlotsMap();

    const todayIso = getLocalIsoDateOffset(0);
    const tomorrowIso = getLocalIsoDateOffset(1);
    const formatChip = (d) => d === todayIso ? "Today" : (d === tomorrowIso ? "Tomorrow" : d);

    let summaryTxt = "";
    if (hasRegular && hasVipEcg) {
        summaryTxt = `Tests: ${formatChip(selectedCollectionDate)} ${selectedCollectionTime} | ECG/PFT: ${formatChip(vipEcgCollectionDate)} ${vipEcgCollectionTime}`;
    } else if (hasVipEcg) {
        summaryTxt = `${formatChip(vipEcgCollectionDate)}, ${vipEcgCollectionTime}`;
    } else {
        summaryTxt = `${formatChip(selectedCollectionDate)}, ${selectedCollectionTime}`;
    }

    document.getElementById("accStep4").classList.add("done");
    document.getElementById("accSum4").innerText = summaryTxt;

    calculateFinalBill();
    setActiveAccordionStep(5);
    validateCheckout();
}

// =======================================================
// 19. SMART LAB ASSIGNMENT & "CHANGE LAB" MODAL
// =======================================================
function buildSmartLabClusters() {
    const clusters = [];
    const regularItems = [];

    cart.forEach((item, index) => {
        if (isVipEcgPftItem(item)) {
            clusters.push({
                id: "vip-ecg-pft",
                title: "VIP Package: ECG + PFT + 50+ Body Parameters",
                specialType: "vip_bhavya",
                homeEligible: false,
                items: [{ ...item, originalIndex: index }],
                commonLabs: getLabsForService(item)
            });
        } else {
            regularItems.push({ ...item, originalIndex: index, eligibleLabs: getLabsForService(item) });
        }
    });

    let remaining = [...regularItems];
    let clusterCounter = 1;
    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);

    while (remaining.length > 0) {
        const labFreq = new Map();
        const labObjMap = new Map();
        remaining.forEach(item => {
            item.eligibleLabs.forEach(lab => {
                labFreq.set(lab.lab_id, (labFreq.get(lab.lab_id) || 0) + 1);
                if (!labObjMap.has(lab.lab_id)) labObjMap.set(lab.lab_id, lab);
            });
        });

        let bestLabId = null;
        let maxCount = 0;
        labFreq.forEach((count, lid) => {
            if (count > maxCount) {
                maxCount = count;
                bestLabId = lid;
            }
        });

        const groupItems = remaining.filter(it => it.eligibleLabs.some(l => l.lab_id === bestLabId));
        remaining = remaining.filter(it => !it.eligibleLabs.some(l => l.lab_id === bestLabId));

        let commonLabs = groupItems[0].eligibleLabs.filter(lab =>
            groupItems.every(it => it.eligibleLabs.some(l => l.lab_id === lab.lab_id))
        );
        if (commonLabs.length === 0 && bestLabId && labObjMap.has(bestLabId)) {
            commonLabs = [labObjMap.get(bestLabId)];
        }

        const allHomeEligible = !campActive && groupItems.every(it => {
            if (isSurpriseItem(it)) return isSurpriseHomeEligible(it);
            const t = (it.service_type || "pathology").toLowerCase().trim();
            return homeServiceCategories.includes(t) || String(it.service_id).toUpperCase() === "VIP-FREE-001";
        });

        clusters.push({
            id: "cluster-" + clusterCounter,
            title: `Lab Group ${clusterCounter}`,
            specialType: null,
            homeEligible: allHomeEligible,
            items: groupItems,
            commonLabs: commonLabs
        });
        clusterCounter++;
    }

    return clusters;
}

function autoAssignGroupLabs() {
    renderedLabClusters = buildSmartLabClusters();
    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    const activeAddr = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
    const activePin = (activeAddr && activeAddr.pincode) || document.getElementById("headerPincodeInput")?.value || bookingData.pincode || "";
    const canHome = !campActive && (activePin.length !== 6 || isPincodeServiceable(activePin));

    renderedLabClusters.forEach(cluster => {
        if (cluster.specialType === "vip_bhavya") {
            cluster.items.forEach(ci => {
                const orig = cart[ci.originalIndex];
                if (!orig) return;
                orig.selected_lab_id = "BHAVYA_DIAGNOSTICS";
                orig.selected_lab_name = "Bhavya Diagnostics (ECG + PFT + 50+ BCA)";
                orig.fulfillment = "center";
            });
            return;
        }

        const firstSelected = cart[cluster.items[0].originalIndex]?.selected_lab_id;
        const validExisting = cluster.commonLabs.find(l => l.lab_id === firstSelected);
        const chosenLab = validExisting || cluster.commonLabs[0] || {
            lab_id: "BHAVYA_DIAGNOSTICS",
            raw_label: "Bhavya Diagnostics (NABL)"
        };

        selectedLabIdGlobal = chosenLab.lab_id;
        selectedLabNameGlobal = chosenLab.raw_label;

        cluster.items.forEach(ci => {
            const orig = cart[ci.originalIndex];
            if (!orig) return;
            const itemLabs = getLabsForService(orig);
            const curItemLabValid = itemLabs.find(l => l.lab_id === orig.selected_lab_id);
            if (curItemLabValid) {
                orig.selected_lab_name = curItemLabValid.raw_label;
            } else {
                orig.selected_lab_id = chosenLab.lab_id;
                orig.selected_lab_name = chosenLab.raw_label;
            }

            if (!cluster.homeEligible || !canHome) {
                orig.fulfillment = "center";
            } else {
                orig.fulfillment = selectedFulfillmentGlobal || orig.fulfillment || "home";
            }
        });
    });

    syncLabSlotsMap();
    saveCartState();
}

window.openChangeLabModal = function (cartIdx) {
    const item = cart[cartIdx];
    if (!item) return;

    const eligibleLabs = getLabsForService(item);
    if (eligibleLabs.length <= 1) return;

    const titleEl = document.getElementById("labSwitchItemTitle");
    const listEl = document.getElementById("labSwitchOptionsList");
    const modal = document.getElementById("labSwitchModal");
    if (!titleEl || !listEl || !modal) return;

    titleEl.innerText = `For: ${item.service_name}`;

    listEl.innerHTML = eligibleLabs.map(lab => {
        const isCurrent = String(item.selected_lab_id) === String(lab.lab_id);
        const badgesHtml = lab.tags.map(t => {
            const bg = (t === "NABL" || t === "NABH")
                ? "background:#dcfce7; color:#166534; border:1px solid #86efac;"
                : "background:#fef3c7; color:#92400e; border:1px solid #fde68a;";
            return `<span style="font-size:9.5px; font-weight:800; padding:2px 7px; border-radius:999px; ${bg}">${escapeHtml(t)}</span>`;
        }).join(" ");

        return `
            <div onclick="applyLabChangeForCartItem(${cartIdx}, '${lab.lab_id}', '${lab.raw_label.replace(/'/g, "\\'")}')" style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:12px 13px; border-radius:12px; border:1.5px solid ${isCurrent ? "var(--primary)" : "#cbd5e1"}; background:${isCurrent ? "var(--primary-soft)" : "#ffffff"}; cursor:pointer;">
                <div style="min-width:0;">
                    <div style="font-size:13.5px; font-weight:800; color:var(--text-main); display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span>${escapeHtml(lab.lab_name)}</span>
                        ${badgesHtml}
                    </div>
                    <div style="font-size:11px; color:var(--text-muted); font-weight:600; margin-top:2px;">
                        <i class="far fa-clock" style="color:#059669;"></i> Open 07:00 AM – 08:00 PM
                    </div>
                </div>
                ${isCurrent
                    ? '<i class="fas fa-check-circle" style="color:var(--primary); font-size:18px; flex-shrink:0;"></i>'
                    : '<span style="font-size:11.5px; font-weight:800; color:var(--primary); background:#eff6ff; padding:4px 9px; border-radius:7px;">Select</span>'}
            </div>`;
    }).join("");

    modal.classList.add("active");
};

window.applyLabChangeForCartItem = function (cartIdx, labId, rawLabel) {
    if (!cart[cartIdx]) return;
    cart[cartIdx].selected_lab_id = labId;
    cart[cartIdx].selected_lab_name = rawLabel;
    setTimeout(() => {
        if (typeof syncStep4After4PmWarning === "function") syncStep4After4PmWarning();
        if (typeof renderCartPreparationGuide === "function") renderCartPreparationGuide();
        if (typeof syncBkStage4TrustLine === "function") syncBkStage4TrustLine();
    }, 30);

    syncLabSlotsMap();
    saveCartState();

    const modal = document.getElementById("labSwitchModal");
    if (modal) modal.classList.remove("active");

    renderSelectedPackagesSection();
    showToast(`Lab updated to ${rawLabel}`, "success");
};

// =======================================================
// 20. SELECTED PACKAGE / TESTS (WITH INFO ICON + VIP PROTECTION)
// =======================================================
function detectCartDuplicatesAndOverlaps() {
    const warnings = [];
    cart.forEach((item, idx) => {
        const cov = findCoveringPackageForCartItem(item);
        if (cov) {
            warnings.push({
                type: "covered",
                index: idx,
                message: `<b>${escapeHtml(item.service_name)}</b> पहले से आपके पैकेज <b>${escapeHtml(cov.service_name)}</b> में शामिल है — अतिरिक्त चार्ज <b>₹0</b> (Already included free).`,
                btnLabel: "Remove"
            });
        }
    });
    return warnings;
}

window.fixCartDuplicateWarning = function (type, index) {
    if (!cart[index]) return;
    cart.splice(index, 1);
    showToast("Duplicate test removed.", "success");
    saveCartState();
    updateCartUI();
    if (cart.length === 0) {
        showEmptyCartState();
        return;
    }
    autoAssignGroupLabs();
    ensureAddMoreAboveSelectedPackages();
    renderSelectedPackagesSection();
    renderStep3AddressMode();
    renderStep4DateTimeVisibility();
    renderCartRecommendations();
    calculateFinalBill();
    validateCheckout();
};

function renderSelectedPackagesSection() {
    ensureAddMoreAboveSelectedPackages();
    syncCartMemberAssignments();

    const listContainer = document.getElementById("selectedPackagesCardsList");
    const countBadge = document.getElementById("selectedPkgCountBadge");
    const warnBox = document.getElementById("duplicateTestWarningBox");
    if (!listContainer) return;

    const singleMember = getSelectedSingleMember();
    const totalItems = cart.length;
    if (countBadge) countBadge.innerText = `${totalItems} Item${totalItems > 1 ? "s" : ""}`;

    const warnings = detectCartDuplicatesAndOverlaps();
    if (warnBox) {
        if (warnings.length > 0) {
            warnBox.style.display = "flex";
            warnBox.style.background = "#ecfdf5";
            warnBox.style.borderColor = "#86efac";
            warnBox.style.color = "#065f46";
            warnBox.innerHTML = warnings.map(w => `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; width:100%;">
                    <span><i class="fas fa-check-circle" style="color:#059669;"></i> ${w.message}</span>
                    <button type="button" onclick="fixCartDuplicateWarning('${w.type}', ${w.index})" style="background:#ffffff; color:#065f46; border:1px solid #86efac; padding:4px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; white-space:nowrap;">
                        ${w.btnLabel}
                    </button>
                </div>
            `).join("");
        } else {
            warnBox.style.display = "none";
            warnBox.innerHTML = "";
        }
    }

    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    let html = "";

    cart.forEach((item, idx) => {
        const isFreeVip = isVipFreePackage(item.service_id);
        const pSum = getCartItemPricingSummary(item);
        const totalItemPrice = pSum.lineTotal;
        const totalItemMrp = pSum.lineMrp;
        const totalItemBasic = pSum.lineBasic;
        const totalSaved = Math.max(0, Math.round(totalItemMrp - totalItemPrice));

        const availableLabs = getLabsForService(item);
        const hasMultipleLabs = availableLabs.length > 1 && !isVipEcgPftItem(item);
        const labDisplay = item.selected_lab_name || (availableLabs[0] && availableLabs[0].raw_label) || "Bhavya Diagnostics (NABL)";
        const safeSid = String(item.service_id || "").replace(/'/g, "\\'");

        const covPkg = pSum.coveredByPackage || null;
        const changeLabBtnHtml = (hasMultipleLabs && !covPkg)
            ? `<button type="button" class="btn-change-lab" onclick="openChangeLabModal(${idx})"><i class="fas fa-exchange-alt"></i> Change Lab</button>`
            : "";

        const discountPct = (!covPkg && totalItemMrp > totalItemPrice)
            ? Math.round(((totalItemMrp - totalItemPrice) / totalItemMrp) * 100)
            : 0;

        let rateLabel = "BASIC RATE";
        if (isFreeVip) rateLabel = "VIP FREE ₹0";
        else if (covPkg) rateLabel = "INCLUDED IN PKG • ₹0";
        else if (campActive && item.is_camp_item) rateLabel = "CAMP OFFER";
        else if (pSum.vipCount > 0) rateLabel = "VIP MEMBER RATE";
        else if (discountPct > 0) rateLabel = `${discountPct}% OFF`;

        let vipProtectionHtml = "";
        if (isFreeVip) {
            if (singleMember) {
                const elig = getMemberVipPackageStatus(singleMember, item.service_id);
                if (elig.eligible) {
                    vipProtectionHtml = `
                        <div class="vip-elig-box">
                            <i class="fas fa-crown" style="color:#d97706;"></i> Complimentary VIP Package verified for <b>${escapeHtml(singleMember.name)}</b> (₹0 Due).
                        </div>`;
                } else {
                    vipProtectionHtml = `
                        <div class="vip-elig-box blocked">
                            <i class="fas fa-lock"></i> <b>${escapeHtml(singleMember.name)}</b> cannot claim this VIP Package (<b>${escapeHtml(elig.reason)}</b>). Select an eligible VIP member in Step 2 or remove this package to book paid tests.
                        </div>`;
                }
            } else {
                vipProtectionHtml = `
                    <div class="vip-elig-box blocked">
                        <i class="fas fa-lock"></i> Please login &amp; select an eligible VIP member in Step 2 to claim this complimentary VIP Package.
                    </div>`;
            }
        }

        const vipCompareRowHtml = (!isFreeVip && !isSurpriseItem(item) && !campActive && pSum.vipDiscount > 0)
            ? `<div style="font-size:11px; color:#92400e; font-weight:800; background:#fffbeb; border:1px solid #fde68a; border-radius:7px; padding:3px 8px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:4px;">
                <span><i class="fas fa-crown" style="color:#d97706;"></i> Basic Rate: <del style="color:#64748b;">₹${Math.round(totalItemBasic)}</del></span>
                <span>VIP Saves ₹${pSum.vipDiscount} extra</span>
               </div>`
            : "";

        if (covPkg) {
            vipProtectionHtml = `<div class="vip-elig-box" style="background:#ecfdf5;border-color:#86efac;color:#065f46;">
                <i class="fas fa-check-circle" style="color:#059669;"></i> आपने यह टेस्ट पैकेज <b>${escapeHtml(covPkg.service_name)}</b> में पहले ही बुक कर लिया है — इसकी पेमेंट <b>₹0</b> लगेगी।
                <div style="font-size:11px;font-weight:700;margin-top:2px;">Already covered in ${escapeHtml(covPkg.service_name)} • ₹0 extra</div>
            </div>`;
        }

        const discountBottomHtml = covPkg
            ? `<div class="sel-offer-left" style="color:#065f46;">
                <span><i class="fas fa-check-circle"></i> Included with ${escapeHtml(covPkg.service_name)}</span>
                <del style="color:#64748b;">₹${Math.round(pSum.origUnitPrice || 0)}</del>
               </div>`
            : totalSaved > 0
            ? `<div class="sel-offer-left">
                <span><i class="fas fa-tag"></i> Total Discount: Save ₹${totalSaved} (${discountPct}% OFF)</span>
                <del style="color:#64748b;">MRP ₹${Math.round(totalItemMrp)}</del>
               </div>`
            : `<div class="sel-offer-left" style="color:#64748b;">
                <span>Standard Lab Rate</span>
                <span>MRP ₹${Math.round(totalItemMrp)}</span>
               </div>`;

        html += `
            <div class="sel-item-card">
                <div class="sel-item-top">
                    <div style="min-width:0; flex:1;">
                        <h4 class="sel-item-title">${escapeHtml(item.service_name)} <i class="fas fa-info-circle" onclick="openServiceDetailsById('${safeSid}')" style="color:var(--primary); font-size:13.5px; cursor:pointer; margin-left:4px;" title="View details"></i></h4>
                        <div class="sel-lab-row">
                            <span class="sel-lab-tag">
                                <i class="fas fa-microscope"></i> ${escapeHtml(labDisplay)}
                            </span>
                            ${changeLabBtnHtml}
                        </div>
                    </div>
                    <button type="button" onclick="removeCartItem(${idx})" title="Remove item" style="background:#fee2e2; color:#dc2626; border:none; width:30px; height:30px; border-radius:8px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;">
                        <i class="fas fa-trash-alt" style="font-size:12.5px;"></i>
                    </button>
                </div>

                ${vipProtectionHtml}

                <div class="sel-offer-strip">
                    <div class="sel-offer-right">
                        <strong>₹${Math.round(totalItemPrice)}</strong>
                        <span>${escapeHtml(rateLabel)}</span>
                    </div>
                    ${vipCompareRowHtml}
                    ${discountBottomHtml}
                </div>
            </div>`;
    });

    listContainer.innerHTML = html;
    renderCartPreparationGuide();
}

function removeCartItem(originalIndex) {
    cart.splice(originalIndex, 1);
    saveCartState();
    updateCartUI();
    if (cart.length === 0) {
        showEmptyCartState();
    } else {
        autoAssignGroupLabs();
        ensureAddMoreAboveSelectedPackages();
        renderSelectedPackagesSection();
        renderStep3AddressMode();
        renderStep4DateTimeVisibility();
        renderCartRecommendations();
        calculateFinalBill();
        validateCheckout();
    }
    showToast("Item removed from cart.", "error");
}
// =======================================================
// BHAVYA DIAGNOSTICS - BOOKING ENGINE
// Part 3 of 3: Sections 21 to 25
// =======================================================

// =======================================================
// 21. RECOMMENDED RELATED TESTS & PACKAGES (INFO ICON ON ALL)
// =======================================================
function extractKeywordsFromText(str) {
    const stopWords = new Set(["test", "tests", "blood", "serum", "profile", "package", "health", "checkup", "complete", "total", "panel", "routine", "fasting", "with", "and", "for", "the", "basic", "gold", "platinum", "arogya", "bhavya", "vip"]);
    return String(str || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter(w => w.length >= 3 && !stopWords.has(w));
}

function renderCartRecommendations() {
    const container = document.getElementById("relatedRecsContainer");
    if (!container) return;

    if (cart.length === 0 || allServices.length === 0) {
        container.style.display = "none";
        return;
    }

    const cartIds = new Set(cart.map(c => String(c.service_id).replace(/^SURP-/i, "")));
    const cartKeywords = new Set();
    const cartCategories = new Set();

    cart.forEach(item => {
        const liveSvc = findCatalogServiceById(item.service_id);
        extractKeywordsFromText(item.service_name).forEach(k => cartKeywords.add(k));
        if (liveSvc) {
            extractKeywordsFromText(liveSvc.second_name).forEach(k => cartKeywords.add(k));
            if (liveSvc.service_category) cartCategories.add(String(liveSvc.service_category).toLowerCase().trim());
        }
    });

    const isPkgType = (s) => {
        const t = String(s.service_type || "").toLowerCase().trim();
        return t === "profile" || t === "package" || t === "discount_profile";
    };

    const eligiblePool = allServices.filter(svc => !cartIds.has(String(svc.service_id)) && !isVipFreePackage(svc.service_id) && !isSurpriseItem(svc));
    const scored = [];

    eligiblePool.forEach(svc => {
        let score = 0;
        const textBlob = `${svc.service_name || ""} ${svc.second_name || ""} ${svc.description || ""} ${svc.service_category || ""}`.toLowerCase();
        cartKeywords.forEach(kw => {
            if (textBlob.includes(kw)) score += isPkgType(svc) ? 3 : 2;
        });
        if (svc.service_category && cartCategories.has(String(svc.service_category).toLowerCase().trim())) {
            score += 2;
        }
        if (score > 0) scored.push({ svc, score, isPkg: isPkgType(svc) });
    });

    scored.sort((a, b) => b.score - a.score);
    let topPackages = scored.filter(x => x.isPkg).slice(0, 4);
    let topTests = scored.filter(x => !x.isPkg).slice(0, 4);

    if (topPackages.length < 3) {
        const seenIds = new Set(topPackages.map(x => String(x.svc.service_id)));
        eligiblePool.filter(s => isPkgType(s) && !seenIds.has(String(s.service_id))).slice(0, 3 - topPackages.length)
            .forEach(svc => topPackages.push({ svc, score: 1, isPkg: true }));
    }
    if (topTests.length < 3) {
        const seenIds = new Set(topTests.map(x => String(x.svc.service_id)));
        eligiblePool.filter(s => !isPkgType(s) && !seenIds.has(String(s.service_id))).slice(0, 3 - topTests.length)
            .forEach(svc => topTests.push({ svc, score: 1, isPkg: false }));
    }

    const finalRecs = [...topPackages, ...topTests].slice(0, 8);
    if (finalRecs.length === 0) {
        container.style.display = "none";
        return;
    }

    const singleMem = getSelectedSingleMember();
    const targetIsVip = singleMem ? isMemberEligibleForVipRate(singleMem) : isCurrentOrderVipEligible();

    let cardsHtml = "";
    finalRecs.forEach(({ svc, isPkg }) => {
        const basicP = formatPrice(svc.basic_price || svc.service_price);
        const priceToUse = singleMem ? getPriceForSpecificMember(svc, singleMem) : getEffectiveItemPrice(svc, true);
        const mrp = formatPrice(svc.service_price);
        const saved = Math.max(0, Math.round(mrp - priceToUse));
        const sId = String(svc.service_id).replace(/'/g, "\\'");
        const safeName = formatText(svc.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const safeType = String(svc.service_type || "").replace(/'/g, "\\'");

        const badgeHtml = isPkg
            ? `<span class="rec-badge" style="background:#e0f2fe; color:#0284c7;">📦 Package${svc.number_of_test ? " • " + escapeHtml(svc.number_of_test) + " Tests" : ""}</span>`
            : `<span class="rec-badge" style="background:#f1f5f9; color:#475569;">🧪 Related Test</span>`;

        const infoBtnHtml = `<button type="button" class="rec-info-btn" onclick="openServiceDetailsById('${sId}')" title="View Details"><i class="fas fa-info"></i></button>`;

        const vipBasicLine = (targetIsVip && priceToUse < basicP)
            ? `<div style="font-size:10px; color:#92400e; font-weight:800;">Basic: <del>₹${basicP}</del></div>`
            : "";

        cardsHtml += `
            <div class="rec-card">
                <div>
                    ${badgeHtml}
                    <h4 class="rec-title" style="margin-top:6px;">
                        <span>${escapeHtml(formatText(svc.service_name))}</span>
                        ${infoBtnHtml}
                    </h4>
                </div>
                <div class="rec-foot">
                    <div>
                        <strong style="color:#059669; font-size:15.5px; display:block; line-height:1.15;">₹${priceToUse}</strong>
                        ${vipBasicLine}
                        ${saved > 0 ? `<span style="font-size:10px; color:#059669; font-weight:700;">Save ₹${saved} • <del style="color:#94a3b8;">₹${mrp}</del></span>` : ""}
                    </div>
                    <button type="button" class="rec-add-btn" onclick="updateQty('${sId}', 1, ${priceToUse}, '${safeName}', '${safeType}')">+ Add</button>
                </div>
            </div>`;
    });

    container.innerHTML = `
        <div class="rec-section">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <h4 style="margin:0; font-size:13.5px; font-weight:800; color:var(--text-main);"><i class="fas fa-stethoscope" style="color:var(--primary); margin-right:6px;"></i> Recommended Packages &amp; Tests</h4>
            </div>
            <div class="rec-slider">${cardsHtml}</div>
        </div>`;
    container.style.display = "block";
}

// =======================================================
// 22. ONE-TIME REFERRAL, DAILY WALLET & CLUBBED COLLECTION BILL
// =======================================================
function getEligibleReferralAndWalletSubtotal() {
    let allowedTypesStr = appRules.wallet_applicable_services_type || appRules.referral_applicable_services_type || "pathology, test, blood test, profile, package";
    let allowedTypes = allowedTypesStr.toLowerCase().split(",").map(s => s.trim());
    ["pathology", "test", "blood test", "profile", "package"].forEach(core => {
        if (!allowedTypes.includes(core)) allowedTypes.push(core);
    });

    let eligibleSubtotal = 0;
    cart.forEach(item => {
        if (isVipFreePackage(item.service_id) || isSurpriseItem(item)) return;
        let type = String(item.service_type || "pathology").toLowerCase().trim();
        if (allowedTypes.includes(type) || allowedTypes.includes("all")) {
            eligibleSubtotal += getCartItemPricingSummary(item).lineTotal;
        }
    });
    return eligibleSubtotal;
}

function updateDailyWalletHintNote(dailyLimit, remainingDailyLimit) {
    const walletCb = document.getElementById("useWalletCb");
    if (!walletCb || !walletCb.parentElement) return;

    let hintEl = document.getElementById("dailyWalletLimitHint");
    if (!hintEl) {
        hintEl = document.createElement("div");
        hintEl.id = "dailyWalletLimitHint";
        hintEl.style.cssText = "font-size:11px; font-weight:700; margin:-6px 0 10px 24px;";
        walletCb.parentElement.insertAdjacentElement("afterend", hintEl);
    }

    if (walletUsedToday > 0) {
        if (remainingDailyLimit <= 0) {
            hintEl.style.color = "#dc2626";
            hintEl.innerHTML = `<i class="fas fa-lock"></i> Daily wallet limit reached (₹${walletUsedToday}/₹${dailyLimit} used today). Resets tomorrow.`;
        } else {
            hintEl.style.color = "#0369a1";
            hintEl.innerHTML = `<i class="fas fa-info-circle"></i> Daily limit: ₹${remainingDailyLimit} of ₹${dailyLimit} remaining today.`;
        }
        hintEl.style.display = "block";
    } else {
        hintEl.style.display = "none";
    }
}

async function applyCodeOrReferral() {
    const msg = document.getElementById("refMessage");
    /* Camp-specific promo codes are checked inside bhvValidatePromoRulesForBooking */

    const input = document.getElementById("refCodeInput");
    const code = input.value.trim().toUpperCase();
    const btn = document.getElementById("applyRefBtn");
    const remBtn = document.getElementById("removeRefBtn");

    if (!code) {
        msg.innerHTML = `<i class="fas fa-exclamation-circle"></i> Please enter a promo code.`;
        msg.style.color = "var(--danger)";
        return;
    }

    btn.innerText = "Checking...";
    btn.disabled = true;

    try {
        if (!db) throw new Error("offline");

        // 1. Check Promo Codes first
        const promoSnap = await db.collection("promo_codes").doc(code).get();
        if (promoSnap.exists) {
            const promo = promoSnap.data();
            const campActiveNow = Boolean(isCampBookingMode && bhvIsCampLiveNow(campConfig));
            const vRes = await bhvValidatePromoRulesForBooking(code, promo, {
                campActive: campActiveNow,
                subtotal: Number(finalBill.subtotal || 0),
                isVip: (typeof isCurrentOrderVipEligible === "function") ? isCurrentOrderVipEligible() : Boolean(bookingData?.isVip)
            });

            if (!vRes.ok) {
                msg.innerHTML = `<i class="fas fa-times-circle"></i> ${vRes.message}`;
                msg.style.color = "var(--danger)";
                return;
            }

            appliedPromo = vRes.promoObj;
            validReferrerUid = "";
            validReferrerUserId = "";
            finalBill.refCode = "";
            finalBill.refDiscount = 0;
            finalBill.actualRefDiscount = 0;

            const label = appliedPromo.discount_type === "percent"
                ? `${appliedPromo.discount_value}% OFF`
                : `₹${appliedPromo.discount_value} OFF`;

            msg.innerHTML = `<i class="fas fa-check-circle"></i> Coupon Applied! ${label} discount added.`;
            msg.style.color = "var(--success-dark)";
            input.readOnly = true;
            btn.style.display = "none";
            if (remBtn) remBtn.style.display = "inline-block";
            calculateFinalBill();
            return;
        }

        // Legacy referral code lookup removed (Promo codes only)
        appliedPromo = null;
        validReferrerUid = "";
        validReferrerUserId = "";
        finalBill.refCode = "";
        finalBill.refDiscount = 0;
        finalBill.actualRefDiscount = 0;
        msg.innerHTML = `<i class="fas fa-times-circle"></i> Promo code not matched. Please check and try again.`;
        msg.style.color = "var(--danger)";
        calculateFinalBill();
    } catch (e) {
        msg.innerHTML = `<i class="fas fa-times-circle"></i> Unable to verify code right now. Please try again.`;
        msg.style.color = "var(--danger)";
    } finally {
        btn.innerText = "Apply";
        btn.disabled = false;
    }
}

function removeAppliedCode() {
    appliedPromo = null;
    validReferrerUid = "";
    validReferrerUserId = "";
    finalBill.refCode = "";
    finalBill.refDiscount = 0;
    finalBill.actualRefDiscount = 0;
    finalBill.promoCode = "";
    finalBill.promoDiscount = 0;

    const input = document.getElementById("refCodeInput");
    const msg = document.getElementById("refMessage");
    const btn = document.getElementById("applyRefBtn");
    const remBtn = document.getElementById("removeRefBtn");

    if (input) { input.readOnly = false; input.value = ""; }
    if (msg) msg.innerHTML = "";
    if (btn) btn.style.display = "inline-block";
    if (remBtn) remBtn.style.display = "none";
    calculateFinalBill();
}

function calculateFinalBill() {
    let subtotal = 0;
    let totalMrp = 0;
    let totalBasic = 0;
    let mrpDiscount = 0;
    let vipMemberDiscount = 0;
    let totalUnits = cart.length;
    let isHomeCollection = false;
    let hasVipPackage = false;

    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    const orderIsVip = isCurrentOrderVipEligible();
    const eligibleSubtotal = getEligibleReferralAndWalletSubtotal();

    cart.forEach(item => {
        if (isVipFreePackage(item.service_id)) hasVipPackage = true;
        const pSum = getCartItemPricingSummary(item);

        subtotal += pSum.lineTotal;
        totalMrp += pSum.lineMrp;
        totalBasic += pSum.lineBasic;
        mrpDiscount += pSum.mrpDiscount;
        vipMemberDiscount += pSum.vipDiscount;

        if (item.fulfillment === "home") isHomeCollection = true;
    });

    // Home Sample Collection Charge (+ Same Address & Slot = Free Clubbed Collection)
    const standardCollCharge = Number(appRules.home_collection_charge || 50);
    let collectionCharge = 0;
    let freeCollectionDiscount = 0;
    matchedClubbedOrder = null;

    if (!campActive && isHomeCollection) {
        const activeAddr = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
        const effAddrText = (activeAddr && (activeAddr.full_address || activeAddr.address_line || activeAddr.area)) || bookingData.address || "";
        const effPin = (activeAddr && activeAddr.pincode) || bookingData.pincode || document.getElementById("headerPincodeInput")?.value || "";

        matchedClubbedOrder = findMatchingClubbedBooking(
            selectedCollectionDate,
            selectedCollectionTime,
            effAddrText,
            effPin,
            activeAddr ? activeAddr.id : selectedAddressId
        );

        if (matchedClubbedOrder) {
            collectionCharge = 0;
            freeCollectionDiscount = standardCollCharge;
        } else if (hasVipPackage) {
            collectionCharge = 0;
            freeCollectionDiscount = standardCollCharge;
        } else {
            let freeLimit = orderIsVip ? Number(appRules.free_collection_limit_vip || 100) : Number(appRules.free_collection_limit_basic || 300);
            if (subtotal < freeLimit) {
                collectionCharge = standardCollCharge;
                freeCollectionDiscount = 0;
            } else {
                collectionCharge = 0;
                freeCollectionDiscount = standardCollCharge;
            }
        }
    }

    // Daily Wallet Limit (Paused while V8M.10B.2H wallet hold is active in Firestore Rules)
    let walletUsed = 0;
    let walletCb = document.getElementById("useWalletCb");
    if (WALLET_REDEMPTION_PAUSED) {
        if (walletCb) {
            walletCb.checked = false;
            walletCb.disabled = true;
        }
        const dailyHintEl = document.getElementById("dailyWalletLimitHint");
        if (dailyHintEl) dailyHintEl.style.display = "none";
    } else {
        if (walletCb) walletCb.disabled = campActive;
        const isWalletActiveVip = orderIsVip && typeof userPlanStatus !== "undefined" && String(userPlanStatus).toLowerCase() === "vip";
        const dailyWalletCap = isWalletActiveVip ? Number(appRules.vip_max_wallet_use || 100) : Number(appRules.basic_max_wallet_use || 50);
        const remainingDailyWallet = Math.max(0, dailyWalletCap - walletUsedToday);
        updateDailyWalletHintNote(dailyWalletCap, remainingDailyWallet);
        (function () {
            const wEl = document.getElementById("useWalletCb");
            if (!wEl || !wEl.parentElement) return;
            let pNote = document.getElementById("pendingVipWalletNote");
            if (!pNote) {
                pNote = document.createElement("div");
                pNote.id = "pendingVipWalletNote";
                pNote.style.cssText = "display:none; font-size:11.5px; font-weight:700; color:#92400e; background:#fffbeb; border:1px solid #fcd34d; border-radius:8px; padding:6px 9px; margin:6px 0 4px 24px; line-height:1.4;";
                const afterEl = document.getElementById("dailyWalletLimitHint") || wEl.parentElement;
                afterEl.insertAdjacentElement("afterend", pNote);
            }
            const isPendingVip = typeof userPlanStatus !== "undefined" && String(userPlanStatus).toLowerCase() === "pending";
            const showPendingNote = isPendingVip && !campActive && !!wEl.checked;
            pNote.innerHTML = `<i class="fas fa-info-circle" style="color:#d97706;"></i> Your VIP approval is pending — Basic wallet rule applied (max ₹${dailyWalletCap}/day).`;
            pNote.style.display = showPendingNote ? "block" : "none";
        })();
        if (walletCb && walletCb.checked) {
            if (campActive) {
                walletCb.checked = false;
                showMsg("Wallet balance cannot be combined with discounted Health Camp rates.", "Camp Offer Active");
            } else if (eligibleSubtotal <= 0) {
                walletCb.checked = false;
                showMsg("Add at least one Pathology Test or Health Package to use Wallet balance.", "Wallet Rule");
            } else if (remainingDailyWallet <= 0) {
                walletCb.checked = false;
                showMsg(`You have already used today's maximum wallet limit (₹${dailyWalletCap}/day). You can use wallet balance again tomorrow.`, "Daily Wallet Limit Reached");
            } else {
                walletUsed = Math.min(userWalletBalance, remainingDailyWallet, eligibleSubtotal);
            }
        }
    }

    let promoDiscount = 0;
    let promoCode = "";
    if (appliedPromo && (!campActive || appliedPromo.allow_camp === true || appliedPromo.apply_on === "camp")) {
        promoCode = appliedPromo.code;
        if (appliedPromo.discount_type === "percent") {
            promoDiscount = Math.round((subtotal * appliedPromo.discount_value) / 100);
        } else {
            promoDiscount = appliedPromo.discount_value;
        }
        promoDiscount = Math.min(promoDiscount, Math.max(0, subtotal - walletUsed));
    }

    if (hasUsedReferralBefore && finalBill.refCode) {
        removeAppliedCode();
    }

    let actualRefDiscount = (!campActive && !appliedPromo && !hasUsedReferralBefore) ? finalBill.refDiscount : 0;
    if (actualRefDiscount > 0) {
        if (eligibleSubtotal <= 0) actualRefDiscount = 0;
        else if ((eligibleSubtotal - walletUsed) < actualRefDiscount) {
            actualRefDiscount = Math.max(0, eligibleSubtotal - walletUsed);
        }
    }

    const extraDiscount = walletUsed + actualRefDiscount + promoDiscount;
    const totalPayable = Math.max(0, Math.round(subtotal + collectionCharge - extraDiscount));
    const preWalletPayable = Math.max(0, Math.round(subtotal + collectionCharge - (actualRefDiscount + promoDiscount)));

    finalBill.subtotal = subtotal;
    finalBill.totalMrp = totalMrp;
    finalBill.totalBasic = totalBasic;
    finalBill.collectionCharge = collectionCharge;
    finalBill.mrpDiscount = mrpDiscount;
    finalBill.vipDiscount = vipMemberDiscount;
    finalBill.freeCollectionDiscount = freeCollectionDiscount;
    finalBill.walletUsed = walletUsed;
    finalBill.actualRefDiscount = actualRefDiscount;
    finalBill.promoDiscount = promoDiscount;
    finalBill.promoCode = promoCode;
    finalBill.totalPayable = totalPayable;
    finalBill.preWalletPayable = preWalletPayable;
    finalBill.isClubbedVisit = !!matchedClubbedOrder;
    finalBill.clubbedOrderId = matchedClubbedOrder ? String(matchedClubbedOrder.order_id || "") : "";

    const tAmt = document.getElementById("totalAmt");
    if (tAmt) tAmt.innerText = totalPayable;

    const sumTotal = document.getElementById("summaryTotalAmt");
    if (sumTotal) sumTotal.innerText = totalPayable;

    const sumCount = document.getElementById("summaryItemCount");
    if (sumCount) sumCount.innerText = totalUnits;

    const sumMrp = document.getElementById("summaryMrpAmt");
    if (sumMrp) sumMrp.innerText = Math.round(totalMrp);

    const rowMrpDisc = document.getElementById("rowMrpDiscount");
    const mrpDiscAmtEl = document.getElementById("summaryMrpDiscAmt");
    if (rowMrpDisc && mrpDiscAmtEl) {
        if (mrpDiscount > 0) {
            rowMrpDisc.style.display = "flex";
            mrpDiscAmtEl.innerText = mrpDiscount;
        } else {
            rowMrpDisc.style.display = "none";
        }
    }

    const rowVipDisc = document.getElementById("rowVipDiscount");
    const vipDiscAmtEl = document.getElementById("summaryVipDiscAmt");
    if (rowVipDisc && vipDiscAmtEl) {
        if (vipMemberDiscount > 0) {
            rowVipDisc.style.display = "flex";
            vipDiscAmtEl.innerText = vipMemberDiscount;
        } else {
            rowVipDisc.style.display = "none";
        }
    }

    const chargeUI = document.getElementById("summaryChargeTxt");
    const rowFreeColl = document.getElementById("rowFreeCollectionDiscount");
    const freeCollAmtEl = document.getElementById("summaryFreeCollDiscAmt");
    if (chargeUI) {
        if (matchedClubbedOrder) {
            chargeUI.innerHTML = `<span style="color:#059669; font-weight:800;">FREE (Same Visit)</span>`;
        } else if (collectionCharge === 0) {
            chargeUI.innerHTML = `<span style="color:#059669; font-weight:800;">FREE</span>`;
        } else {
            chargeUI.innerHTML = `₹${collectionCharge}`;
        }
    }
    if (rowFreeColl && freeCollAmtEl) {
        if (freeCollectionDiscount > 0 && isHomeCollection) {
            const labelSpan = rowFreeColl.querySelector("span:first-child");
            if (labelSpan) {
                labelSpan.innerHTML = matchedClubbedOrder
                    ? `<i class="fas fa-truck"></i> Free Clubbed Visit (#${escapeHtml(matchedClubbedOrder.order_id)})`
                    : `<i class="fas fa-truck"></i> Free Collection Discount`;
            }
            rowFreeColl.style.display = "flex";
            freeCollAmtEl.innerText = freeCollectionDiscount;
        } else {
            rowFreeColl.style.display = "none";
        }
    }

    // Clear itemized Wallet / Referral / Promo discount breakdown in Checkout Summary
    const discRow = document.getElementById("summaryDiscountRow");
    const discTxt = document.getElementById("summaryDiscountTxt");
    if (discRow && discTxt) {
        if (extraDiscount > 0) {
            const labelParts = [];
            if (walletUsed > 0) labelParts.push(`Wallet ₹${Math.round(walletUsed)}`);
            if (actualRefDiscount > 0) labelParts.push(`Referral${finalBill.refCode ? " (" + escapeHtml(finalBill.refCode) + ")" : ""} ₹${Math.round(actualRefDiscount)}`);
            if (promoDiscount > 0) labelParts.push(`Promo${promoCode ? " (" + escapeHtml(promoCode) + ")" : ""} ₹${Math.round(promoDiscount)}`);

            const leftLabelSpan = discRow.querySelector("span:first-child");
            if (leftLabelSpan) {
                leftLabelSpan.innerHTML = `<i class="fas fa-wallet"></i> ${labelParts.join(" + ")}`;
            }
            discRow.style.display = "flex";
            discTxt.innerText = `-₹${Math.round(extraDiscount)}`;
        } else {
            discRow.style.display = "none";
        }
    }

    const totalSaved = Math.max(0, Math.round((totalMrp - subtotal) + freeCollectionDiscount + extraDiscount));
    const billBox = document.getElementById("billSavingsBox");
    if (billBox) {
        if (totalSaved > 0) {
            billBox.style.display = "block";
            const clubNote = matchedClubbedOrder
                ? `<div style="font-size:11px; margin-top:3px; color:#047857;">🤝 Clubbed with Order #${escapeHtml(matchedClubbedOrder.order_id)} (Same Address &amp; Slot)</div>`
                : "";
            billBox.innerHTML = `🎉 Total Savings on this order: <b>₹${totalSaved}</b>${clubNote}`;
        } else {
            billBox.style.display = "none";
        }
    }

    validateCheckout();
}

function validateCheckout() {
    if (typeof renderCartPreparationGuide === "function") renderCartPreparationGuide();
    const btn = document.getElementById("confirmBtn");
    if (!btn) return;

    if (cart.length === 0) {
        btn.disabled = true;
        return;
    }

    const fbUser = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
    const isLoggedIn = !!(
        fbUser ||
        localStorage.getItem("bhavya_uid") ||
        localStorage.getItem("bhavya_user_id") ||
        document.getElementById("accStep1")?.classList.contains("done")
    );

    const singleMember = getSelectedSingleMember();
    const hasValidMember = !!(singleMember && singleMember.name && singleMember.gender && hasValidMemberAge(singleMember));

    const hasInvalidVipPkg = cart.some(item =>
        isVipFreePackage(item.service_id) &&
        (!singleMember || !getMemberVipPackageStatus(singleMember, item.service_id).eligible)
    );

    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    const isCentreMode = campActive || selectedFulfillmentGlobal === "center" || !hasNonVipEcgItemsInCart();
    const addr = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
    const headerPin = String(document.getElementById("headerPincodeInput")?.value || "").replace(/\D/g, "");
    const effectivePin = String((addr && addr.pincode) || bookingData.pincode || headerPin || "").replace(/\D/g, "");
    const effectiveAddrText = String((addr && (addr.address_line || addr.full_address || addr.address || addr.area)) || bookingData.address || "").trim();
    const hasValidAddr = isCentreMode ? true : !!(effectivePin.length === 6 && effectiveAddrText);

    const hasRegular = hasNonVipEcgItemsInCart();
    const hasVipEcg = hasVipEcgPftInCart();
    const hasRegularSlot = !hasRegular || !!(selectedCollectionDate && selectedCollectionTime);
    const hasVipSlot = !hasVipEcg || !!(vipEcgCollectionDate && vipEcgCollectionTime);

    const ready = isLoggedIn && hasValidMember && !hasInvalidVipPkg && hasValidAddr && hasRegularSlot && hasVipSlot;
    btn.disabled = !ready;
    if (ready) btn.removeAttribute("disabled");
    if (typeof syncBkWizardBottomBar === "function") syncBkWizardBottomBar();
}

// =======================================================
// 23. FINALIZE BOOKING (SAVES EXACT WALLET & REFERRAL DISCOUNTS + RECEIPT)
// =======================================================
function runWithTimeout(promise, ms = 3500) {
    return Promise.race([
        promise,
        new Promise((resolve) => setTimeout(resolve, ms))
    ]);
}

// V8M.2E | No gateway calls. Review the current quote before submitting a request.
let v8mSubmitting = false;
function v8mVisit(camp,centre) {
    return camp ? "Health Camp" : centre ? "Centre Visit" : "Home Collection";
}
function v8mReview(camp,centre) {
    const mode = v8mVisit(camp,centre);
    const fee = finalBill.collectionCharge;
    const total = finalBill.totalPayable;
    if (![fee,total].every(n=>Number.isFinite(n) && n>=0) || (centre && fee>0)) {
        showMsg("Check the visit type in Step 3 and review the bill again.", "Check collection fee");
        return false;
    }
    const due = total === 0 ? "No balance due." : camp ? "Pay at the camp." : centre ?
        "Pay at the centre by cash or UPI." : "Pay the sample collector by cash or UPI.";
    const details = [mode, "Collection fee · ₹"+fee, "Total after discounts · ₹"+total, due];
    const box = document.getElementById("v8mVisitDialog");
    if (!box || typeof box.showModal!=="function") return window.confirm(details.join("\n")+"\nSubmit booking request?");
    ["Visit","Fee","Total","Due"].forEach((k,i)=>document.getElementById("v8m"+k).textContent=details[i]);
    const revWaBox = document.getElementById("v8mWaConsentBox");
    const revWaCb = document.getElementById("v8mWaConsentCb");
    if (revWaBox && revWaCb) {
        const mainWaCb = document.getElementById("waV7AConsent");
        const curUser = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
        const d10 = v => String(v || "").replace(/\D/g, "").slice(-10);
        const authMob = d10(curUser && curUser.phoneNumber);
        const bookMob = d10((typeof bookingData === "object" && bookingData && bookingData.mobile) || document.getElementById("mobileInput")?.value || document.getElementById("otpMobileInput")?.value || authMob);
        const phoneMatch = !!(authMob && authMob.length === 10 && (!bookMob || bookMob === authMob));
        const alreadyTicked = !!(mainWaCb && mainWaCb.checked === true);
        const isStopped = !!(mainWaCb && mainWaCb.disabled === true && !alreadyTicked && typeof waV7AState === "object" && waV7AState && waV7AState.ready);
        const showRevWa = phoneMatch && !alreadyTicked && !isStopped;
        revWaBox.style.display = showRevWa ? "block" : "none";
        revWaCb.checked = false;
    }
    box.returnValue="";
    return new Promise(resolve=>{
        box.addEventListener("close",()=>{
            if (box.returnValue === "send" && revWaBox && revWaBox.style.display !== "none" && revWaCb && revWaCb.checked === true) {
                const mainWaCb = document.getElementById("waV7AConsent");
                if (mainWaCb && !mainWaCb.disabled) {
                    mainWaCb.checked = true;
                    if (typeof waV7AState === "object" && waV7AState) waV7AState.dirty = true;
                }
            }
            if(box.returnValue==="edit") setActiveAccordionStep(3);
            resolve(box.returnValue==="send");
        },{once:true});
        box.showModal();
    });
}
function v8mQuoteKey() {
    return JSON.stringify([selectedFulfillmentGlobal,selectedAddressId,selectedCollectionDate,selectedCollectionTime,
        vipEcgCollectionDate,vipEcgCollectionTime,!!(isCampBookingMode && bhvIsCampLiveNow(campConfig)),
        getSelectedSingleMember()?.id,cart.map(i=>[i.service_id,i.fulfillment,i.quantity]),finalBill]);
}
async function finalizeBooking() {
    if(v8mSubmitting)return;
    v8mSubmitting=true;
    try { await v8mSaveBooking(); }
    finally { v8mSubmitting=false; }
}

async function v8mSaveBooking() {
    const authUser = await getAuthUser();
    if (!authUser) {
        showMsg("Please complete Step 1 (Mobile Login) to confirm your booking.", "Login Required");
        setActiveAccordionStep(1);
        return;
    }

    const singleMember = getSelectedSingleMember();
    if (!singleMember || !singleMember.name || !singleMember.gender || !hasValidMemberAge(singleMember)) {
        showMsg("Please select or complete Patient Details (Name, Age/DOB, Gender) in Step 2.", "Member Required");
        setActiveAccordionStep(2);
        if (singleMember) editBookingMember(singleMember.id);
        return;
    }

    const invalidVipPkg = cart.find(item => isVipFreePackage(item.service_id) && !getMemberVipPackageStatus(singleMember, item.service_id).eligible);
    if (invalidVipPkg) {
        const st = getMemberVipPackageStatus(singleMember, invalidVipPkg.service_id);
        showMsg(`${singleMember.name} is not eligible for "${invalidVipPkg.service_name}" (${st.reason}). Please select an eligible VIP member in Step 2 or remove this package.`, "VIP Eligibility Required");
        setActiveAccordionStep(2);
        return;
    }

    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    const isCentreMode = campActive || selectedFulfillmentGlobal === "center" || !hasNonVipEcgItemsInCart();
    const addr = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
    const headerPin = String(document.getElementById("headerPincodeInput")?.value || "").replace(/\D/g, "");

    if (!isCentreMode && !addr && !bookingData.address) {
        showMsg("Please select or add a Patient Address in Step 3.", "Address Required");
        setActiveAccordionStep(3);
        return;
    }

    const hasRegular = hasNonVipEcgItemsInCart();
    const hasVipEcg = hasVipEcgPftInCart();
    if ((hasRegular && (!selectedCollectionDate || !selectedCollectionTime)) ||
        (hasVipEcg && (!vipEcgCollectionDate || !vipEcgCollectionTime))) {
        showMsg("Please select required Date & Time Slot in Step 4.", "Slot Required");
        setActiveAccordionStep(4);
        return;
    }

    calculateFinalBill();
    const quoteKey = v8mQuoteKey();
    if (!await v8mReview(campActive,isCentreMode)) return;
    calculateFinalBill();
    if (quoteKey !== v8mQuoteKey() || firebase.auth().currentUser?.uid !== authUser.uid) {
        return showMsg("Your selection or login changed. Please review the booking again.", "Review required");
    }
    const visitFee = finalBill.collectionCharge;
    const btn = document.getElementById("confirmBtn");
    const overlay = document.getElementById("loadingOverlay");
    btn.innerText = "Processing Order...";
    btn.disabled = true;
    if (overlay) overlay.style.display = "flex";

    try {
        if (!db) throw new Error("Database offline. Please check internet and try again.");

        const primaryAge = (singleMember.age !== undefined && singleMember.age !== "") ? singleMember.age : calcAgeFromDob(singleMember.dob);
        const primaryAgeDisp = formatMemberAgeDisplay(singleMember);
        const memberDetailPayload = {
            id: singleMember.id,
            name: singleMember.name,
            dob: singleMember.dob || "",
            age: primaryAge,
            age_display: primaryAgeDisp,
            gender: singleMember.gender || "",
            is_vip_member: isBookingMemberVipLocked(singleMember)
        };

        const orderId = (campActive ? "CMP-" : "ORD-") + Date.now().toString().slice(-6);
        const customUserId = localStorage.getItem("bhavya_user_id") || generateCustomUserId(accountHolderName || singleMember.name, bookingData.mobile);

        const allowSelf = false;
        let appliedRefCode = "";
        let appliedRefDiscount = 0;
        let refUidForCompletion = "";
        let refUserIdForCompletion = "";

        if (!allowSelf && refUidForCompletion && refUidForCompletion === authUser.uid) {
            appliedRefCode = "";
            appliedRefDiscount = 0;
            refUidForCompletion = "";
            refUserIdForCompletion = "";
        }

        const claimedBloodSet = new Set(vipBloodClaimedBy.map(m => String(m).trim().toLowerCase()));
        const claimedEcgSet = new Set(vipEcgPftClaimedBy.map(m => String(m).trim().toLowerCase()));
        const newlyClaimedBlood = [];
        const newlyClaimedEcg = [];

        const enrichedCart = cart.map(item => {
            const liveSvc = findCatalogServiceById(item.service_id);
            const sidUp = String(item.service_id || "").toUpperCase();
            const covPkg = findCoveringPackageForCartItem(item);
            const unitPrice = covPkg ? 0 : getPriceForSpecificMember(item, singleMember);

            if (isVipFreePackage(sidUp) && userPlanStatus === "vip") {
                const targetSet = sidUp === "VIP-FREE-002" ? claimedEcgSet : claimedBloodSet;
                const low = String(singleMember.name || "").trim().toLowerCase();
                if (low && !targetSet.has(low)) {
                    targetSet.add(low);
                    if (sidUp === "VIP-FREE-002") newlyClaimedEcg.push(singleMember.name);
                    else newlyClaimedBlood.push(singleMember.name);
                }
            }

            const defaultLabCost = sidUp === "VIP-FREE-001" ? VIP_BLOOD_B2B_COST : 0;

            return {
                ...item,
                qty: 1,
                price: unitPrice,
                line_total: unitPrice,
                assigned_member_ids: [singleMember.id],
                assigned_members: [{
                    id: singleMember.id,
                    name: singleMember.name,
                    age_display: primaryAgeDisp,
                    gender: singleMember.gender || "",
                    rate_type: covPkg ? "INCLUDED_IN_PACKAGE" : (isVipFreePackage(sidUp) ? "VIP_FREE" : (isMemberEligibleForVipRate(singleMember) ? "VIP" : "BASIC")),
                    unit_price: unitPrice
                }],
                assigned_member_names: singleMember.name,
                vip_target_member: isVipFreePackage(sidUp) ? singleMember.name : "",
                vip_target_member_id: isVipFreePackage(sidUp) ? String(singleMember.id || "") : "",
                is_duplicate_covered: !!covPkg,
                included_in_package: covPkg ? covPkg.service_name : "",
                included_in_package_id: covPkg ? covPkg.service_id : "",
                mrp_price: Number(item.mrp_price ?? (liveSvc ? liveSvc.service_price : unitPrice)) || 0,
                basic_price: Number(item.basic_price ?? (liveSvc ? liveSvc.basic_price : unitPrice)) || 0,
                vip_price: Number(item.vip_price ?? (liveSvc ? liveSvc.vip_price : unitPrice)) || 0,
                lab_cost: covPkg ? 0 : (Number(item.lab_cost || (liveSvc ? liveSvc.lab_cost : 0) || defaultLabCost))
            };
        });

        const totalLabCost = enrichedCart.reduce((sum, item) => sum + (Number(item.lab_cost) || 0), 0);
        const effectivePricingTier = campActive ? "camp" : (isBookingForOtherPatient ? "basic" : userPlanStatus);
        const requestedWalletAmt = Math.max(0, Math.round(Number(finalBill.walletUsed || 0)));
        const preWalletNetTotal = Math.max(0, Math.round(Number(finalBill.preWalletPayable ?? (finalBill.totalPayable + requestedWalletAmt))));
        let appliedWalletAmt = 0;
        let finalNetPayable = preWalletNetTotal;

        syncLabSlotsMap();

        const finalArea = isCentreMode ? "Main Jhajjar Road" : ((addr && addr.area) || bookingData.area || "");
        const finalCity = isCentreMode ? "bahadurgarh" : String((addr && addr.city) || bookingData.city || "Bahadurgarh").toLowerCase();
        const finalPin = isCentreMode ? "124507" : String((addr && addr.pincode) || bookingData.pincode || headerPin || "").replace(/\D/g, "");
        const finalAddress = isCentreMode
            ? BHAVYA_CENTRE_ADDRESS
            : ((addr && (addr.full_address || addr.address_line || addr.address || addr.area)) || bookingData.address || "");

        const isClubbedVisit = !!finalBill.isClubbedVisit;
        const clubbedOrderId = finalBill.clubbedOrderId || "";

        // Preference service is independent of the booking transaction.
        const whatsappBookingMobile = bookingData.mobile;
        const whatsappRequested = await waV7ASaveBookingPreference(authUser, whatsappBookingMobile);
        await db.collection("bookings").doc(orderId).set({
            whatsapp_updates_requested: whatsappRequested,
            order_id: orderId,
            uid: authUser.uid,
            user_id: customUserId,
            booking_source: campActive ? "camp" : "online",
            camp_area: campActive ? (campConfig.area_name || "") : "",
            camp_address: campActive ? getCampFullAddressText() : "",
            camp_timing: campActive ? getCampTimingSummaryText() : "",
            patient_name: singleMember.name,
            patient_dob: singleMember.dob || "",
            patient_age: primaryAge,
            patient_age_display: primaryAgeDisp,
            patient_gender: singleMember.gender,
            selected_member_id: singleMember.id,
            selected_member_ids: [singleMember.id],
            selected_members: [memberDetailPayload],
            member_count: 1,
            booked_for_other: !!bookingData.bookedForOther,
            account_holder_name: accountHolderName || singleMember.name,
            mobile: whatsappBookingMobile,
            email: bookingData.email || "",
            selected_address_id: isCentreMode ? "" : ((addr && addr.id) || selectedAddressId || ""),
            area: finalArea,
            city: finalCity,
            pincode: finalPin,
            address: finalAddress,
            location_lat: isCentreMode ? "" : ((addr && addr.lat) || bookingData.lat || ""),
            location_lng: isCentreMode ? "" : ((addr && addr.lng) || bookingData.lng || ""),
            map_link: isCentreMode ? "" : ((addr && addr.map_link) || bookingData.map_link || ""),
            is_clubbed_visit: isClubbedVisit,
            clubbed_with_order_id: clubbedOrderId,
            pricing_tier: effectivePricingTier,
            is_vip_pending_booking: !campActive && !isBookingForOtherPatient && userPlanStatus === "pending",
            cart_items: enrichedCart,
            lab_slots: labSlots,
            collection_date: hasRegular ? selectedCollectionDate : vipEcgCollectionDate,
            collection_time: hasRegular ? selectedCollectionTime : vipEcgCollectionTime,
            vip_ecg_pft_date: hasVipEcg ? vipEcgCollectionDate : "",
            vip_ecg_pft_time: hasVipEcg ? vipEcgCollectionTime : "",
            fulfillment: isCentreMode ? "center" : "home",
            payment_mode: "Cash / UPI on Collection Time / Centre",
            total_mrp: finalBill.totalMrp,
            total_basic: finalBill.totalBasic,
            subtotal: finalBill.subtotal,
            collection_charge: finalBill.collectionCharge,
            mrp_discount: finalBill.mrpDiscount,
            vip_discount: finalBill.vipDiscount,
            free_collection_discount: finalBill.freeCollectionDiscount,
            wallet_used: 0,
            wallet_discount: 0,
            referral_discount: appliedRefDiscount,
            promo_code: finalBill.promoCode || "",
            promo_discount: finalBill.promoDiscount || 0,
            total_discount: (finalBill.mrpDiscount + finalBill.vipDiscount + finalBill.freeCollectionDiscount + appliedRefDiscount + (finalBill.promoDiscount || 0)),
            referral_code: appliedRefCode,
            referral_code_used: appliedRefCode,
            referrer_uid: refUidForCompletion,
            referrer_user_id: refUserIdForCompletion,
            referral_bonus_amount: 0,
            referral_bonus_credited: false,
            final_total: finalNetPayable,
            lab_cost: totalLabCost,
            report_url: "",
            status: "Pending",
            payment_status: "DUE",
            created_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        const patientUpdateObj = {
            user_id: customUserId,
            mobile: bookingData.mobile,
            email: bookingData.email || "",
            saved_members: savedMembers,
            saved_addresses: savedAddresses
        };

        if (appliedRefCode || appliedRefDiscount > 0) {
            patientUpdateObj.referral_code_used = true;
            patientReferralFlagFromDoc = true;
            hasUsedReferralBefore = true;
        }

        if (newlyClaimedBlood.length > 0 || newlyClaimedEcg.length > 0) {
            try {
                await bhavyaCallWalletOps({
                    action: "sync_vip_booking_quota",
                    orderId,
                    mode: "reserve"
                });
            } catch (vqErr) {
                console.warn("VIP quota server reserve warning:", vqErr.message);
                showToast("VIP package verification warning: " + (vqErr.message || "Please call 89501 12467."), "error");
            }
        }

        if (requestedWalletAmt > 0) {
            try {
                const wRes = await bhavyaCallWalletOps({
                    action: "apply_booking_wallet",
                    orderId,
                    requestedAmount: requestedWalletAmt
                });
                appliedWalletAmt = Math.max(0, Math.round(Number(wRes.walletUsed || 0)));
                finalNetPayable = Math.max(0, Math.round(Number(wRes.finalTotal ?? (preWalletNetTotal - appliedWalletAmt))));
                if (typeof wRes.remainingBalance === "number") {
                    userWalletBalance = wRes.remainingBalance;
                    const wTxt = document.getElementById("walletBalTxt");
                    if (wTxt) wTxt.innerText = userWalletBalance;
                }
            } catch (wErr) {
                console.warn("Wallet apply skipped:", wErr.message);
                appliedWalletAmt = 0;
                finalNetPayable = preWalletNetTotal;
                showToast("Booking saved! Wallet discount could not be applied (" + (wErr.message || "retry later") + "). Payable: ₹" + finalNetPayable, "error");
            }
            finalBill.walletUsed = appliedWalletAmt;
            finalBill.totalPayable = finalNetPayable;
        }

        if (finalBill.promoCode) {
            db.collection("promo_codes").doc(finalBill.promoCode).update({
                used_count: firebase.firestore.FieldValue.increment(1)
            }).catch(() => {});
        }

        const itemsRowsHtml = enrichedCart.map(i => `
            <tr>
                <td style="padding:8px;border-bottom:1px solid #e2e8f0;">
                    <b>${escapeHtml(i.service_name)}</b><br>
                    <small style="color:#64748b;">Lab: ${escapeHtml(i.selected_lab_name || "Bhavya Diagnostics")} (${escapeHtml(i.fulfillment || "home")})</small>
                </td>
                <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:bold;">₹${Math.round(Number(i.line_total ?? i.price ?? 0))}</td>
            </tr>`).join("");

        const slotEmailLine = (hasRegular && hasVipEcg)
            ? `Tests: ${selectedCollectionDate} at ${selectedCollectionTime} | VIP ECG/PFT (Centre): ${vipEcgCollectionDate} at ${vipEcgCollectionTime}`
            : (hasVipEcg ? `${vipEcgCollectionDate} at ${vipEcgCollectionTime}` : `${selectedCollectionDate} at ${selectedCollectionTime}`);

        const clubbedEmailRow = isClubbedVisit
            ? `<div style="margin-bottom:12px;background:#ecfdf5;border:1px solid #86efac;color:#065f46;padding:10px 12px;border-radius:8px;font-size:13px;"><b>🤝 Same Visit / Clubbed Collection:</b> Linked with Order <b>#${escapeHtml(clubbedOrderId)}</b> (Same Address &amp; Slot — Collection Charge FREE).</div>`
            : "";

        const emailDiscountsHtml = `
            <div style="margin-top:12px;font-size:13px;line-height:1.75;background:#f8fafc;padding:11px 13px;border-radius:8px;border:1px dashed #cbd5e1;">
                <div style="display:flex;justify-content:space-between;"><span>Package / Test Subtotal:</span><b>₹${Math.round(finalBill.subtotal)}</b></div>
                <div style="display:flex;justify-content:space-between;"><span>Collection Charge:</span><b>${finalBill.collectionCharge > 0 ? "₹" + finalBill.collectionCharge : "FREE"}</b></div>
                ${finalBill.walletUsed > 0 ? `<div style="display:flex;justify-content:space-between;color:#059669;"><span>Wallet Balance Discount:</span><b>-₹${Math.round(finalBill.walletUsed)}</b></div>` : ""}
                ${appliedRefDiscount > 0 ? `<div style="display:flex;justify-content:space-between;color:#6d28d9;"><span>Referral Code Discount${appliedRefCode ? " (" + escapeHtml(appliedRefCode) + ")" : ""}:</span><b>-₹${Math.round(appliedRefDiscount)}</b></div>` : ""}
                ${finalBill.promoDiscount > 0 ? `<div style="display:flex;justify-content:space-between;color:#059669;"><span>Promo Code Discount${finalBill.promoCode ? " (" + escapeHtml(finalBill.promoCode) + ")" : ""}:</span><b>-₹${Math.round(finalBill.promoDiscount)}</b></div>` : ""}
                <div style="display:flex;justify-content:space-between;font-size:15.5px;color:#0056b3;border-top:1px solid #cbd5e1;margin-top:6px;padding-top:6px;">
                    <b>Net Payable:</b><b>₹${finalNetPayable}</b>
                </div>
            </div>`;

        const confirmationHtml = `
            <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                <div style="background:#0056b3;color:#ffffff;padding:18px 24px;">
                    <h2 style="margin:0;font-size:20px;">Bhavya Diagnostics — Booking Received</h2>
                    <p style="margin:4px 0 0;font-size:13px;opacity:0.9;">Order ID: <b>${escapeHtml(orderId)}</b>${isClubbedVisit ? ` • Clubbed with #${escapeHtml(clubbedOrderId)}` : ""}</p>
                </div>
                <div style="padding:20px 24px;color:#1e293b;">
                    <p>Dear <b>${escapeHtml(singleMember.name)}</b>,</p>
                    <p>Your diagnostic booking has been received and is currently <b>Pending Confirmation</b>.</p>
                    ${clubbedEmailRow}
                    <p style="font-size:13px;line-height:1.6;background:#f8fafc;padding:12px;border-radius:8px;">
                        <b>Patient:</b> ${escapeHtml(singleMember.name)} (${escapeHtml(primaryAgeDisp || (primaryAge + " Yrs"))} / ${escapeHtml(singleMember.gender)}) — ${escapeHtml(effectivePricingTier.toUpperCase())} Rate<br>
                        <b>Mobile:</b> +91 ${escapeHtml(bookingData.mobile)}<br>
                        <b>Address:</b> ${escapeHtml(finalAddress)}<br>
                        <b>Date &amp; Time:</b> ${escapeHtml(slotEmailLine)}<br>
                        <b>Payment:</b> ${finalNetPayable === 0 ? "No balance due" : campActive ? "Pay at camp" : isCentreMode ? "Cash / UPI at centre" : "Cash / UPI at home collection"}
                    </p>
                    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:12px;">
                        <thead><tr style="background:#f1f5f9;"><th style="padding:8px;text-align:left;">Test / Package</th><th style="padding:8px;text-align:right;">Amount</th></tr></thead>
                        <tbody>${itemsRowsHtml}</tbody>
                    </table>
                    ${emailDiscountsHtml}
                    <hr style="border:none;border-top:1px solid #e2e8f0;margin:18px 0;">
                    <p style="font-size:12px;color:#64748b;margin:0;">Bhavya Diagnostics • Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh • Helpline: 89501 12467</p>
                </div>
            </div>`;

        const adminSubjectPrefix = isClubbedVisit ? `[CLUBBED #${clubbedOrderId}] New Booking` : "New Booking";

        const backgroundTasks = [
            savePatientToFirebase(patientUpdateObj),
            sendAutoEmail({
                type: "booking",
                to: ["booking@bhavyadiagnostics.com", "contact@bhavyadiagnostics.com"],
                subject: `${adminSubjectPrefix}: ${orderId} - ${singleMember.name} (₹${finalNetPayable})`,
                html: confirmationHtml
            }),
            queuePushNotification({
                uid: authUser.uid,
                mobile: bookingData.mobile,
                title: `Booking Received (#${orderId})`,
                body: `Hi ${singleMember.name}, your booking for ₹${finalNetPayable} is received.`,
                url: "/patient_dashboard/patient_dashboard.html",
                type: "booking"
            })
        ];

        if (bookingData.email && bookingData.email.includes("@")) {
            backgroundTasks.push(
                sendAutoEmail({
                    type: "booking",
                    to: bookingData.email,
                    subject: `Booking Received (${orderId}) - Bhavya Diagnostics`,
                    html: confirmationHtml
                })
            );
        }

        await runWithTimeout(Promise.allSettled(backgroundTasks), 3000);

        clearCartCompletely(false);
        updateCartUI();

        if (overlay) overlay.style.display = "none";
        btn.innerText = "Review Booking";
        btn.disabled = false;

        document.getElementById("bsOrderId").innerText = "#" + orderId;
        document.getElementById("bsTotalAmt").innerText = finalNetPayable;

        const summary = document.getElementById("v8mReceipt");
        if (summary) summary.textContent = v8mVisit(campActive,isCentreMode) + " · Collection ₹" + visitFee +
            (finalNetPayable > 0 ? " · Payment due ₹"+finalNetPayable : " · No balance due");
        const prepForModal = (cart.length > 0 ? computeCartPreparationSummary(cart, allServices) : null) || lastComputedCartPrepSummary;
        const bsPrepBox = document.getElementById("bsPrepGuideBox");
        if (bsPrepBox) {
            if (prepForModal) {
                bsPrepBox.className = "bhv-prep-guide-card" + (prepForModal.fastingLevel === "required" ? " fasting-required" : "");
                const modalSlot = (typeof selectedCollectionTime !== "undefined" && selectedCollectionTime) ? String(selectedCollectionTime) : (prepForModal.slotTime || "");
                const modalLate = !!(typeof getEffectiveReportCutoffNote === "function" ? getEffectiveReportCutoffNote(modalSlot, prepForModal.labAnalysis || analyzeCartLabs(cart)).isLate : isAfter4PmCollectionSlot(modalSlot));
                bsPrepBox.className = "bhv-prep-guide-card" + ((prepForModal.fastingLevel === "required" || modalLate) ? " fasting-required" : "");
                bsPrepBox.innerHTML = buildPrepGuideInnerHtml(prepForModal, modalSlot);
                bsPrepBox.style.display = "block";
            } else {
                bsPrepBox.style.display = "none";
            }
        }
        const campWarnBox = document.getElementById("bsCampWarningBox");
        if (campWarnBox) campWarnBox.style.display = campActive ? "block" : "none";

        const pushBtn = document.getElementById("bsEnablePushBtn");
        if (pushBtn) {
            const granted = (typeof Notification !== "undefined" && Notification.permission === "granted");
            pushBtn.style.display = "flex";
            if (granted) {
                pushBtn.innerHTML = '<i class="fas fa-check-circle" style="color:#059669;"></i> Phone Push Report Alerts Enabled';
                pushBtn.style.background = "#ecfdf5"; pushBtn.style.color = "#065f46"; pushBtn.style.borderColor = "#86efac";
            } else {
                pushBtn.innerHTML = '<i class="fas fa-bell"></i> Tick / Tap to Enable Phone Push Alerts for Reports';
                pushBtn.style.background = "#eff6ff"; pushBtn.style.color = "var(--primary)"; pushBtn.style.borderColor = "#bfdbfe";
            }
        }

        if (typeof renderBookingSuccessWaConsentCard === "function") {
            renderBookingSuccessWaConsentCard({
                orderId: orderId,
                mobile: whatsappBookingMobile,
                whatsappRequested: !!whatsappRequested,
                authUser: authUser
            });
        }
        document.getElementById("bookingSuccessModal").classList.add("active");
    } catch (err) {
        console.error("Booking error:", err);
        if (overlay) overlay.style.display = "none";
        showMsg("Could not complete booking: " + err.message, "Booking Error");
        btn.innerText = "Review Booking";
        btn.disabled = false;
    }
}

// =======================================================
// 24. RICH TEST/PACKAGE INFO MODALS, VIP CLAIM & NAVIGATION
// =======================================================
function buildRichServiceDetailsHtml(service) {
    const badges = [];
    if (service.service_category) {
        badges.push(`<span style="background:#eff6ff;color:#1d4ed8;padding:4px 9px;border-radius:7px;font-weight:800;font-size:11px;">${escapeHtml(formatText(service.service_category))}</span>`);
    }
    if (service.number_of_test) {
        badges.push(`<span style="background:#fef3c7;color:#b45309;padding:4px 9px;border-radius:7px;font-weight:800;font-size:11px;"><i class="fas fa-microscope"></i> ${escapeHtml(service.number_of_test)} Parameters</span>`);
    }
    const fastingVal = String(service.fasting || "").trim();
    if (fastingVal) {
        const fLbl = (fastingVal.toLowerCase().includes("fast") || fastingVal.toLowerCase().includes("empty")) ? fastingVal : `Fasting: ${fastingVal}`;
        badges.push(`<span style="background:#fff7ed;color:#c2410c;padding:4px 9px;border-radius:7px;font-weight:800;font-size:11px;"><i class="fas fa-utensils"></i> ${escapeHtml(fLbl)}</span>`);
    }
    const reportVal = String(service.reporting_time || "").trim();
    if (reportVal) {
        const rLbl = reportVal.toLowerCase().includes("report") ? reportVal : `Report: ${reportVal}`;
        badges.push(`<span style="background:#f0fdf4;color:#15803d;padding:4px 9px;border-radius:7px;font-weight:800;font-size:11px;"><i class="fas fa-clock"></i> ${escapeHtml(rLbl)}</span>`);
    }

    const headerMeta = badges.length > 0 ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:11px;">${badges.join("")}</div>` : "";

    const basicP = formatPrice(service.basic_price || service.service_price);
    const mrpP = formatPrice(service.service_price);
    const vipP = formatPrice(service.vip_price || basicP);

    const rateStrip = !isVipFreePackage(service.service_id)
        ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:9px 11px;margin-bottom:11px;font-size:12px;color:#0f172a;display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
            <span><strong>Basic Rate:</strong> ₹${basicP}</span>
            ${mrpP > basicP ? `<span style="color:#64748b;">MRP: <del>₹${mrpP}</del></span>` : ""}
            ${vipP < basicP ? `<span style="color:#b45309;font-weight:800;"><i class="fas fa-crown" style="color:#d97706;"></i> VIP: ₹${vipP}</span>` : ""}
           </div>`
        : "";

    const descRaw = String(service.description || "").trim();
    let bodyHtml = "";
    if (descRaw !== "") {
        let items = descRaw.split(/<br\s*\/?>|\n/i).filter(i => i.trim() !== "");
        if (items.length === 1 && descRaw.includes(",")) items = descRaw.split(",").filter(i => i.trim() !== "");
        bodyHtml = "<ul style='margin:0;padding-left:18px;'>" + items.map(i => `<li style="margin-bottom:6px; border-bottom:1px dashed #eee; padding-bottom:4px;">${escapeHtml(formatText(i.trim()))}</li>`).join("") + "</ul>";
    } else {
        const aka = String(service.second_name || "").trim();
        bodyHtml = `<p style="margin:0;line-height:1.6;color:#475569;">${aka ? `<strong>Also Known As:</strong> ${escapeHtml(formatText(aka))}<br>` : ""}NABL accredited partner laboratory test processed under Bhavya Diagnostics Triple Protection quality verification.</p>`;
    }

    return headerMeta + rateStrip + bodyHtml;
}

function openModal(serviceId) {
    const service = findCatalogServiceById(serviceId);
    if (!service) return;

    document.getElementById("modalTitle").innerText = formatText(service.service_name);
    document.getElementById("modalBody").innerHTML = buildRichServiceDetailsHtml(service);
    document.getElementById("infoModal").classList.add("active");
}
function closeModal() { document.getElementById("infoModal").classList.remove("active"); }

window.openServiceDetailsById = function (serviceId) {
    const svc = findCatalogServiceById(serviceId);
    if (!svc) {
        if (String(serviceId || "").toUpperCase() === "VIP-FREE-002") {
            document.getElementById("modalTitle").innerText = "VIP Package: ECG + PFT + 50+ Body Parameters";
            document.getElementById("modalBody").innerHTML = "<ul><li>ECG (Heart Screening)</li><li>PFT (Pulmonary Function Test)</li><li>50+ Body Composition Parameters Analysis</li></ul>";
            document.getElementById("infoModal").classList.add("active");
            return;
        }
        return showToast("Details loading or unavailable.", "error");
    }
    const t = String(svc.service_type || "").toLowerCase().trim();
    if (t === "profile" || t === "package" || t === "discount_profile") {
        openModal(serviceId);
    } else {
        showTestInfo(serviceId);
    }
};

window.showTestInfo = function (serviceId) {
    const service = findCatalogServiceById(serviceId);
    if (!service) {
        showToast("Details loading or unavailable.", "error");
        return;
    }
    const titleEl = document.getElementById("testInfoTitle");
    const descEl = document.getElementById("testInfoDesc");
    const modalEl = document.getElementById("testInfoModal");

    if (titleEl && descEl && modalEl) {
        titleEl.innerText = formatText(service.service_name);
        descEl.innerHTML = buildRichServiceDetailsHtml(service);
        modalEl.style.display = "flex";
    } else {
        openModal(serviceId);
    }
};

function openVipPromo() { document.getElementById("vipPromoModal").classList.add("active"); }
function closeVipPromo() { document.getElementById("vipPromoModal").classList.remove("active"); }

function goToVipPage() {
    closeVipPromo();
    try { sessionStorage.removeItem("bhavya_vip_camp_mode"); } catch (e) {}
    window.location.href = "../vip/vip_member.html";
}

function bookForAnotherMember() {
    const modal = document.getElementById("bookingSuccessModal");
    if (modal) modal.classList.remove("active");

    clearCartCompletely(false);
    selectedVipClaimMember = "";
    removeAppliedCode();

    const walletCb = document.getElementById("useWalletCb");
    if (walletCb) walletCb.checked = false;

    const accStep2 = document.getElementById("accStep2");
    if (accStep2) accStep2.classList.remove("done");
    const accSum2 = document.getElementById("accSum2");
    if (accSum2) accSum2.innerText = "Select 1 Member";

    if (savedMembers.length > 1) {
        const currentId = selectedMemberIds[0];
        const nextMember = savedMembers.find(m => m.id !== currentId);
        if (nextMember) selectedMemberIds = [nextMember.id];
    }

    activeAccordionStep = 2;
    step1PrefsCompleted = true;
    applySelectedMembersPricing(false);
    toggleView("booking");
    showToast("Select tests for another member — same address & slot gets Free Clubbed Collection!", "success");
}

function claimVipPackage(pkgId, targetMember = "") {
    const id = String(pkgId || "VIP-FREE-001").toUpperCase();

    if (id === "VIP-FREE-001" && !currentVipEntitlements.include_blood_pkg) {
        showMsg("Complimentary Blood Health Package is not included in your VIP plan.", "Not Included");
        return;
    }
    if (id === "VIP-FREE-002" && !currentVipEntitlements.include_ecg_pft_pkg) {
        showMsg("Complimentary ECG + PFT + 50+ Body Parameters package is not included in your VIP plan.", "Not Included");
        return;
    }

    const eligible = getRemainingEligibleMembers(id);
    if (eligible.length === 0) {
        showMsg("All VIP members have already claimed this complimentary package.", "Already Claimed");
        return;
    }

    const chosenMember = (targetMember && eligible.some(m => m.toLowerCase() === targetMember.toLowerCase()))
        ? eligible.find(m => m.toLowerCase() === targetMember.toLowerCase())
        : eligible[0];

    selectedVipClaimMember = chosenMember;

    const matchedMemberObj = savedMembers.find(m => String(m.name || "").trim().toLowerCase() === chosenMember.toLowerCase());
    if (matchedMemberObj) {
        selectedMemberIds = [matchedMemberObj.id];
    }

    const existingIdx = cart.findIndex(c => String(c.service_id).toUpperCase() === id);
    const service = findCatalogServiceById(id);
    const defaultName = id === "VIP-FREE-002"
        ? "VIP Package: ECG + PFT + 50+ Body Parameters"
        : "VIP Package: Platinum Blood Health Package";
    const defaultType = id === "VIP-FREE-002" ? "ecg" : "profile";
    const defaultB2b = id === "VIP-FREE-001" ? VIP_BLOOD_B2B_COST : 0;

    if (existingIdx === -1) {
        cart.push({
            service_id: id,
            service_name: service ? formatText(service.service_name) : defaultName,
            price: 0,
            mrp_price: service ? formatPrice(service.service_price) : (id === "VIP-FREE-002" ? 2000 : 6000),
            basic_price: service ? formatPrice(service.basic_price) : (id === "VIP-FREE-002" ? 700 : 4000),
            vip_price: 0,
            qty: 1,
            vip_target_member: chosenMember,
            assigned_member_ids: matchedMemberObj ? [matchedMemberObj.id] : [],
            service_type: service ? service.service_type : defaultType,
            labs: service ? (service.labs || "") : (id === "VIP-FREE-002" ? "Bhavya Diagnostics" : ""),
            lab_cost: service ? (Number(service.lab_cost) || defaultB2b) : defaultB2b
        });
    } else {
        cart[existingIdx].vip_target_member = chosenMember;
        cart[existingIdx].assigned_member_ids = matchedMemberObj ? [matchedMemberObj.id] : [];
        cart[existingIdx].qty = 1;
    }

    saveCartState();
    updateCartUI();
    showToast(`VIP Package selected for ${chosenMember}!`, "success");
    toggleView("cart");
}

function handleHomeNavigation() {
    if (currentView === "cart") {
        toggleView("booking");
        return;
    }
    const userId = localStorage.getItem("bhavya_user_id");
    if (userId) window.location.href = "../patient_dashboard/patient_dashboard.html";
    else window.location.href = "../index.html";
}

window.addEventListener("load", () => {
    setTimeout(() => {
        let checkTarget = localStorage.getItem("targetCategory");
        if (checkTarget) {
            currentCategory = checkTarget;
            localStorage.removeItem("targetCategory");
            renderCategories();
            renderServices();
        }
    }, 1200);
});

// =======================================================
// 25. SURPRISE SCRATCH CARD LOGIC (PACKAGES ONLY)
// =======================================================
let surpriseService = null;
let isScratched = false;

function hasPaidPackageInCart() {
    const packageTypes = ["profile", "package", "discount_profile"];
    return cart.some(item =>
        !isVipFreePackage(item.service_id) &&
        !isSurpriseItem(item) &&
        packageTypes.includes(String(item.service_type || "").toLowerCase().trim())
    );
}

function getEligibleSurpriseTests() {
    const surprisePool = allServices.filter(s => isSurpriseItem(s));
    if (surprisePool.length === 0) return [];

    let cartFullText = "";
    const cartExactNames = new Set();

    cart.forEach(item => {
        const cleanCartName = String(item.service_name || "").replace(/^🎁\s*Surprise:\s*/i, "").toLowerCase().trim();
        cartExactNames.add(cleanCartName);
        cartFullText += " " + cleanCartName;

        const liveSvc = findCatalogServiceById(item.service_id);
        if (liveSvc) {
            cartFullText += " " + String(liveSvc.service_name || "").toLowerCase();
            cartFullText += " " + String(liveSvc.second_name || "").toLowerCase();
            cartFullText += " " + String(liveSvc.description || "").toLowerCase();
        }
    });

    return surprisePool.filter(s => {
        const sName = String(s.service_name || "").toLowerCase().trim();
        const sSecond = String(s.second_name || "").toLowerCase().trim();
        if (!sName) return false;
        if (cartExactNames.has(sName) || cartFullText.includes(sName)) return false;

        const aliases = [sName, ...sSecond.split(/[,/|]/).map(a => a.trim()).filter(a => a.length >= 3)];
        for (const alias of aliases) {
            if (cartFullText.includes(alias)) return false;
        }

        const keyTokens = extractKeywordsFromText(sName);
        if (keyTokens.length > 0 && keyTokens.every(tok => cartFullText.includes(tok))) {
            return false;
        }
        return true;
    });
}

function checkSurpriseBannerStatus() {
    let banner = document.getElementById("surpriseOfferBanner");
    if (!banner) return;

    if (cart.some(item => isSurpriseItem(item))) {
        banner.style.display = "none";
        return;
    }

    let nonDuplicateSurprises = getEligibleSurpriseTests();
    banner.style.display = (hasPaidPackageInCart() && nonDuplicateSurprises.length > 0) ? "flex" : "none";
}

function openSurpriseModal() {
    if (!hasPaidPackageInCart()) {
        showToast("Surprise Test is available only with Health Packages.", "error");
        document.getElementById("surpriseOfferBanner").style.display = "none";
        return;
    }

    let eligibleTests = getEligibleSurpriseTests();
    if (eligibleTests.length === 0) {
        showToast("All available surprise tests are already covered in your cart!", "error");
        document.getElementById("surpriseOfferBanner").style.display = "none";
        return;
    }

    surpriseService = eligibleTests[Math.floor(Math.random() * eligibleTests.length)];
    document.getElementById("scratchTestName").innerText = formatText(surpriseService.service_name);
    let actualPrice = surpriseService.service_price || surpriseService.basic_price || 500;
    document.getElementById("scratchActualPrice").innerText = "₹" + actualPrice;
    let desc = surpriseService.description ? surpriseService.description : "Highly recommended by doctors for routine health tracking.";
    document.getElementById("scratchDesc").innerHTML = `<i class="fas fa-stethoscope" style="color:var(--primary);"></i> <b>Why do this?</b><br>${escapeHtml(desc)}`;

    document.getElementById("scratchModal").classList.add("active");
    document.getElementById("scratchSuccessMsg").style.display = "none";
    setupScratchCanvas();
}

function setupScratchCanvas() {
    isScratched = false;
    const canvas = document.getElementById("scratchCanvas");
    const ctx = canvas.getContext("2d");

    canvas.style.display = "block";
    canvas.style.opacity = "1";
    canvas.width = canvas.parentElement.offsetWidth;
    canvas.height = canvas.parentElement.offsetHeight;

    let gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, "#cbd5e1");
    gradient.addColorStop(0.5, "#94a3b8");
    gradient.addColorStop(1, "#64748b");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.font = "bold 18px Inter";
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.fillText("🪙 Scratch to Reveal", canvas.width / 2, canvas.height / 2);

    let isDrawing = false;
    function getMousePos(e) {
        let rect = canvas.getBoundingClientRect();
        let clientX = e.touches ? e.touches[0].clientX : e.clientX;
        let clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return { x: clientX - rect.left, y: clientY - rect.top };
    }

    function scratch(e) {
        if (!isDrawing) return;
        e.preventDefault();
        let pos = getMousePos(e);
        ctx.globalCompositeOperation = "destination-out";
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 25, 0, 2 * Math.PI);
        ctx.fill();
    }

    canvas.onmousedown = (e) => { isDrawing = true; scratch(e); };
    canvas.ontouchstart = (e) => { isDrawing = true; scratch(e); };
    canvas.onmousemove = scratch;
    canvas.ontouchmove = scratch;
    canvas.onmouseup = () => { isDrawing = false; checkScratchedArea(ctx, canvas); };
    canvas.ontouchend = () => { isDrawing = false; checkScratchedArea(ctx, canvas); };
}

function checkScratchedArea(ctx, canvas) {
    if (isScratched) return;
    let pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let transparentPixels = 0;
    for (let i = 3; i < pixels.length; i += 16) {
        if (pixels[i] === 0) transparentPixels++;
    }
    let scratchedPercentage = (transparentPixels / (pixels.length / 16)) * 100;

    if (scratchedPercentage > 40) {
        isScratched = true;
        canvas.style.transition = "opacity 0.5s ease-out";
        canvas.style.opacity = "0";
        setTimeout(() => {
            canvas.style.display = "none";
            addSurpriseToCart();
        }, 500);
    }
}

function addSurpriseToCart() {
    if (!surpriseService) return;

    const surpriseLabs = getLabsForService(surpriseService);
    const existingLabIds = new Set(cart.map(c => c.selected_lab_id).filter(Boolean));
    const chosenLab = surpriseLabs.find(l => existingLabIds.has(l.lab_id)) || surpriseLabs[0] || {
        lab_id: "BHAVYA_DIAGNOSTICS",
        raw_label: "Bhavya Diagnostics (NABL)"
    };

    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    const activeAddr = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
    const pin = (activeAddr && activeAddr.pincode) || document.getElementById("headerPincodeInput")?.value || "";
    const canHome = !campActive && (pin.length !== 6 || isPincodeServiceable(pin)) && isSurpriseHomeEligible(surpriseService);
    const singleMem = getSelectedSingleMember();

    cart.push({
        service_id: "SURP-" + surpriseService.service_id,
        service_name: "🎁 Surprise: " + formatText(surpriseService.service_name),
        price: 100,
        mrp_price: Number(surpriseService.service_price || surpriseService.basic_price || 500),
        basic_price: Number(surpriseService.basic_price || surpriseService.service_price || 500),
        vip_price: 100,
        qty: 1,
        assigned_member_ids: singleMem ? [singleMem.id] : [],
        service_type: "surprise_package",
        labs: surpriseService.labs || "",
        selected_lab_id: chosenLab.lab_id,
        selected_lab_name: chosenLab.raw_label,
        fulfillment: canHome ? "home" : "center",
        lab_cost: Number(surpriseService.lab_cost) || 0
    });

    saveCartState();
    document.getElementById("scratchSuccessMsg").style.display = "block";
    showToast("Surprise Test added for ₹100!", "success");

    setTimeout(() => {
        document.getElementById("scratchModal").classList.remove("active");
        updateCartUI();
        autoAssignGroupLabs();
        ensureAddMoreAboveSelectedPackages();
        renderSelectedPackagesSection();
        renderStep3AddressMode();
        renderStep4DateTimeVisibility();
        calculateFinalBill();
        validateCheckout();
    }, 1100);
}

// V7A: explicit first opt-in; remembered preference for verified phone only.
const waV7AEndpoint = "https://asia-south1-bhavya-care.cloudfunctions.net/whatsappConsent";
let waV7AState = {uid:null,ready:false,enabled:false,dirty:false};
const waV7APhone = v => String(v || "").trim().replace(/^\+91(?=[6-9]\d{9}$)/,"").replace(/^91(?=[6-9]\d{9}$)/,"");
async function waV7ARequest(user, method, enabled) {
    const token=await user.getIdToken();
    const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),8000);
    try{
        const r=await fetch(waV7AEndpoint,{method,cache:"no-store",credentials:"omit",signal:ctl.signal,
            headers:{Authorization:"Bearer "+token,...(method==="POST"?{"Content-Type":"application/json"}:{})},
            ...(method==="POST"?{body:JSON.stringify({enabled})}:{})});
        if(!r.ok)throw new Error("PREFERENCE_UNAVAILABLE");
        return await r.json();
    }finally{clearTimeout(timer);}
}
let waV7APreLogin = { dirty: false, checked: false };
function placeWaV7AConsentBox(isLoggedIn) {
    const wrap = document.getElementById("waV7AConsentBox");
    if (!wrap) return;
    if (isLoggedIn) {
        const postBox = document.getElementById("step1PostLoginPrefsBox");
        const verified = document.getElementById("prefsVerifiedUserLabel")?.parentElement;
        if (postBox && verified && wrap.parentElement !== postBox) {
            verified.insertAdjacentElement("afterend", wrap);
        }
    } else {
        const loginBox = document.getElementById("step1LoginFormBox");
        const mobRow = document.getElementById("step1Mobile")?.parentElement;
        if (loginBox && mobRow && wrap.parentElement !== loginBox) {
            mobRow.insertAdjacentElement("afterend", wrap);
        }
    }
}
function waV7AInit(){
    const box=document.getElementById("waV7AConsent"), status=document.getElementById("waV7AStatus");
    if(!box||!status||!db)return;
    box.disabled=false;
    box.addEventListener("change",()=>{
        if(!waV7AState.uid){
            waV7APreLogin={dirty:true,checked:box.checked===true};
        }else{
            waV7AState.dirty=true;
        }
    });
    firebase.auth().onAuthStateChanged(async user=>{
        const prevUid=waV7AState.uid;
        if(!user?.phoneNumber){
            waV7AState={uid:null,ready:false,enabled:false,dirty:false};
            if(prevUid){waV7APreLogin={dirty:false,checked:false};box.checked=false;}
            box.disabled=false;
            placeWaV7AConsentBox(false);
            status.textContent="Tick now — saved automatically after OTP login. Previously enabled users stay ticked.";
            return;
        }
        const state={uid:user.uid,ready:false,enabled:false,dirty:false};
        waV7AState=state;
        placeWaV7AConsentBox(true);
        status.textContent="Loading WhatsApp preference...";
        try{
            const data=await waV7ARequest(user,"GET");
            if(waV7AState!==state)return;
            state.ready=true;
            state.enabled=data.enabled===true;
            if(data.stopped===true){
                waV7APreLogin={dirty:false,checked:false};
                box.checked=false;
                box.disabled=true;
                status.textContent="WhatsApp updates are stopped. Send START on WhatsApp to enable them again.";
            }else if(waV7APreLogin.dirty){
                box.checked=waV7APreLogin.checked;
                box.disabled=false;
                state.dirty=true;
                status.textContent="Choice remembered from login. Saved when you confirm booking. You can also send STOP on WhatsApp.";
            }else{
                box.checked=state.enabled;
                box.disabled=false;
                status.textContent=state.enabled?"WhatsApp updates are ON (remembered). You can change anytime or send STOP on WhatsApp.":"Optional. Your choice will be saved when you confirm booking. You can also send STOP on WhatsApp.";
            }
        }catch{
            if(waV7AState===state){
                box.disabled=false;
                status.textContent="WhatsApp preference unavailable. Booking can still continue without automatic WhatsApp updates.";
            }
        }
    });
}
async function waV7ASaveBookingPreference(user,mobile){
    const box=document.getElementById("waV7AConsent"), status=document.getElementById("waV7AStatus"), state=waV7AState;
    if(!box||!state.ready||state.uid!==user.uid||firebase.auth().currentUser?.uid!==user.uid)return false;
    // An alternate booking mobile cannot inherit consent from the login number.
    const same=/^[6-9]\d{9}$/.test(waV7APhone(mobile))&&waV7APhone(mobile)===waV7APhone(user.phoneNumber);
    if(!same)return false;
    const wanted=box.checked===true&&!box.disabled;
    if(!state.dirty && !wanted)return false;
    const wasDisabled=box.disabled;box.disabled=true;
    try{
        const data=await waV7ARequest(user,"POST",wanted);
        if(waV7AState!==state||firebase.auth().currentUser?.uid!==user.uid)return false;
        state.enabled=data.enabled===true;state.dirty=false;waV7APreLogin={dirty:false,checked:state.enabled};
        return wanted&&state.enabled;
    }catch{
        if(status)status.textContent="Preference could not be saved. This booking will not send automatic WhatsApp updates. To stop earlier updates, send STOP on WhatsApp.";
        if(!wanted) await showMsg("WhatsApp opt-out could not be saved. This booking will not request WhatsApp updates. Please send STOP to stop earlier updates.","WhatsApp preference");
        return false;
    }finally{if(waV7AState===state)box.disabled=wasDisabled;}
}
waV7AInit();


// =======================================================
// BOOKING HTML DESIGN V2: 4-STEP WIZARD + CONDITIONAL
// 4:00 PM WARNING + POST-BOOKING WHATSAPP CONSENT CARD
// =======================================================
let bkCurrentWizardStage = 1;
window.__bhvWizardInitLock = false;
window.__bhvLastSuccessWaCtx = null;

function bkIsUserLoggedInNow() {
    const fbUser = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
    return !!(
        fbUser ||
        localStorage.getItem("bhavya_uid") ||
        localStorage.getItem("bhavya_user_id") ||
        document.getElementById("accStep1")?.classList.contains("done")
    );
}

function syncStep4After4PmWarning() {
    const box = document.getElementById("step4After4PmWarning");
    if (!box) return;
    const slot = (typeof selectedCollectionTime !== "undefined" && selectedCollectionTime) ? String(selectedCollectionTime) : "";
    const show = typeof isAfter4PmCollectionSlot === "function" && isAfter4PmCollectionSlot(slot);
    box.style.display = show ? "flex" : "none";
}

function renderBkStage4MiniSummary() {
    const box = document.getElementById("bkStage4MiniSummary");
    if (!box) return;
    const mem = typeof getSelectedSingleMember === "function" ? getSelectedSingleMember() : null;
    const memTxt = mem ? (mem.name + (mem.gender ? " (" + mem.gender + ")" : "")) : "Selected Patient";
    const sum3 = document.getElementById("accSum3")?.innerText || "Collection Mode";
    const sum4 = document.getElementById("accSum4")?.innerText || "Selected Slot";
    box.innerHTML = `
        <div class="bk-s4-row">
            <span><i class="fas fa-user" style="color:#0759b8; width:16px;"></i> <strong>${escapeHtml(memTxt)}</strong></span>
            <button type="button" class="bk-s4-edit" onclick="goBkWizardStage(2)">Edit</button>
        </div>
        <div class="bk-s4-row">
            <span><i class="fas fa-map-marker-alt" style="color:#059669; width:16px;"></i> ${escapeHtml(sum3)}</span>
            <button type="button" class="bk-s4-edit" onclick="goBkWizardStage(3); setActiveAccordionStep(3);">Edit</button>
        </div>
        <div class="bk-s4-row">
            <span><i class="far fa-clock" style="color:#d97706; width:16px;"></i> ${escapeHtml(sum4)}</span>
            <button type="button" class="bk-s4-edit" onclick="goBkWizardStage(3); setActiveAccordionStep(4);">Edit</button>
        </div>
    `;
    box.style.display = "flex";
}

function setBkWizardStage(stageNum, skipScroll = false) {
    const st = Math.max(1, Math.min(4, Number(stageNum) || 1));
    bkCurrentWizardStage = st;
    const wrap = document.getElementById("cartCheckoutProcess");
    const loggedIn = bkIsUserLoggedInNow();
    if (wrap) {
        wrap.setAttribute("data-stage", String(st));
        wrap.setAttribute("data-logged-in", loggedIn ? "1" : "0");
    }
    document.querySelectorAll("#bkWizardStepper .bk-wiz-step").forEach(btn => {
        const n = Number(btn.getAttribute("data-wiz") || 0);
        btn.classList.toggle("active", n === st);
        btn.classList.toggle("done", n < st);
    });
    if (st === 4) {
        renderBkStage4MiniSummary();
    }
    syncStep4After4PmWarning();
    syncBkWizardBottomBar();
    if (!skipScroll) window.scrollTo({ top: 0, behavior: "smooth" });
}

function syncBkWizardFromAccordion(stepNum) {
    if (window.__bhvWizardInitLock) return;
    if (stepNum === 1 || stepNum === 2) {
        if (bkCurrentWizardStage !== 2) setBkWizardStage(2);
        else syncBkWizardBottomBar();
    } else if (stepNum === 3 || stepNum === 4) {
        if (bkCurrentWizardStage !== 3) setBkWizardStage(3);
        else syncBkWizardBottomBar();
    } else if (stepNum === 5) {
        setBkWizardStage(4);
    }
}

window.goBkWizardStage = function (targetStage) {
    const st = Math.max(1, Math.min(4, Number(targetStage) || 1));
    const loggedIn = bkIsUserLoggedInNow();
    if (st > 2 && !loggedIn) {
        showToast("Please complete Mobile Login first.", "error");
        setActiveAccordionStep(1);
        setBkWizardStage(2);
        return;
    }
    if (st === 1) {
        setBkWizardStage(1);
    } else if (st === 2) {
        setBkWizardStage(2);
        setActiveAccordionStep(loggedIn ? 2 : 1);
    } else if (st === 3) {
        setBkWizardStage(3);
        const addrDone = document.getElementById("accStep3")?.classList.contains("done");
        setActiveAccordionStep(addrDone ? 4 : 3);
    } else if (st === 4) {
        const hasRegular = typeof hasNonVipEcgItemsInCart === "function" ? hasNonVipEcgItemsInCart() : true;
        const hasSlot = !hasRegular || !!(selectedCollectionDate && selectedCollectionTime);
        if (!hasSlot) {
            showToast("Please select a Date & Time Slot first.", "error");
            setBkWizardStage(3);
            setActiveAccordionStep(4);
            return;
        }
        setBkWizardStage(4);
        setActiveAccordionStep(5);
    }
};

window.bkWizardPrev = function () {
    if (bkCurrentWizardStage === 3 && activeAccordionStep === 4) {
        setActiveAccordionStep(3);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
    }
    if (bkCurrentWizardStage > 1) {
        goBkWizardStage(bkCurrentWizardStage - 1);
    }
};

window.bkWizardNext = function () {
    const loggedIn = bkIsUserLoggedInNow();
    if (bkCurrentWizardStage === 1) {
        if (!Array.isArray(cart) || cart.length === 0) {
            showToast("Please add at least one test or package.", "error");
            return;
        }
        goBkWizardStage(2);
        return;
    }
    if (bkCurrentWizardStage === 2) {
        if (!loggedIn) {
            const otpVisible = document.getElementById("step1OtpInlineBox")?.style.display !== "none";
            if (otpVisible && typeof verifyInlineStep1Otp === "function") verifyInlineStep1Otp();
            else if (typeof sendInlineStep1Otp === "function") sendInlineStep1Otp();
            return;
        }
        if (typeof confirmStep2Member === "function") confirmStep2Member();
        return;
    }
    if (bkCurrentWizardStage === 3) {
        if (activeAccordionStep === 3 && typeof confirmStep3Address === "function") {
            confirmStep3Address();
        } else if (typeof confirmStep4DateTime === "function") {
            confirmStep4DateTime();
        }
    }
};

function syncBkWizardBottomBar() {
    const wrap = document.getElementById("cartCheckoutProcess");
    const loggedIn = bkIsUserLoggedInNow();
    if (wrap) wrap.setAttribute("data-logged-in", loggedIn ? "1" : "0");

    const backBtn = document.getElementById("bkStickyBackBtn");
    const nextBtn = document.getElementById("bkWizardNextBtn");
    const confBtn = document.getElementById("confirmBtn");
    if (!nextBtn || !confBtn) return;

    if (backBtn) backBtn.style.display = bkCurrentWizardStage > 1 ? "inline-flex" : "none";

    if (bkCurrentWizardStage === 4) {
        nextBtn.style.display = "none";
        confBtn.style.display = "inline-flex";
    } else {
        confBtn.style.display = "none";
        nextBtn.style.display = "inline-flex";
        if (bkCurrentWizardStage === 1) {
            nextBtn.innerHTML = 'Next: Patient <i class="fas fa-arrow-right"></i>';
        } else if (bkCurrentWizardStage === 2) {
            nextBtn.innerHTML = loggedIn
                ? 'Next: Slot <i class="fas fa-arrow-right"></i>'
                : 'Send / Verify OTP <i class="fas fa-arrow-right"></i>';
        } else if (bkCurrentWizardStage === 3) {
            nextBtn.innerHTML = activeAccordionStep === 3
                ? 'Next: Date &amp; Time <i class="fas fa-arrow-right"></i>'
                : 'Next: Payment <i class="fas fa-arrow-right"></i>';
        }
    }
}

// POST-BOOKING CONFIRMATION POPUP: OPTIONAL WHATSAPP CONSENT CARD
function renderBookingSuccessWaConsentCard(ctx) {
    const card = document.getElementById("bsWaConsentCard");
    if (!card) return;
    window.__bhvLastSuccessWaCtx = ctx || null;

    const alreadyOn = !!(ctx && ctx.whatsappRequested);
    const authUser = (ctx && ctx.authUser) || (typeof firebase !== "undefined" && firebase.auth ? firebase.auth().currentUser : null);
    const mobOk = !!(authUser && authUser.phoneNumber && ctx && ctx.mobile && waV7APhone(ctx.mobile) === waV7APhone(authUser.phoneNumber));
    const isStopped = !!(document.getElementById("waV7AConsent")?.disabled && !alreadyOn && waV7AState && waV7AState.ready);

    if (alreadyOn) {
        card.className = "bs-wa-consent-card is-confirmed";
        card.innerHTML = '<i class="fab fa-whatsapp" style="font-size:18px; color:#059669;"></i> <span>WhatsApp updates ON — Booking confirmation &amp; PDF reports will be sent to your WhatsApp.</span>';
        card.style.display = "flex";
        return;
    }

    if (isStopped) {
        card.className = "bs-wa-consent-card is-stopped";
        card.innerHTML = '<i class="fab fa-whatsapp"></i> <strong>WhatsApp Alerts Paused:</strong> Send <b>START</b> on WhatsApp to re-enable report PDF alerts anytime.';
        card.style.display = "block";
        return;
    }

    if (!mobOk) {
        card.style.display = "none";
        card.innerHTML = "";
        return;
    }

    card.className = "bs-wa-consent-card";
    card.innerHTML = `
        <div style="display:flex; align-items:flex-start; gap:8px;">
            <i class="fab fa-whatsapp" style="font-size:20px; color:#059669; margin-top:2px; flex-shrink:0;"></i>
            <div>
                <div style="font-weight:800; color:#064e3b; font-size:13px;">Get Booking Confirmation &amp; PDF Report on WhatsApp?</div>
                <div style="font-size:11.5px; color:#047857; margin-top:2px;">Optional: Enable instant sample pickup &amp; report alerts on your verified WhatsApp number.</div>
            </div>
        </div>
        <div class="bs-wa-actions">
            <button type="button" id="bsEnableWaBtn" class="bs-wa-btn-enable" onclick="enableWhatsAppConsentFromPopup()">
                <i class="fab fa-whatsapp"></i> Enable WhatsApp Updates
            </button>
            <button type="button" class="bs-wa-btn-skip" onclick="skipWhatsAppConsentFromPopup()">Skip</button>
        </div>
    `;
    card.style.display = "block";
}

window.skipWhatsAppConsentFromPopup = function () {
    const card = document.getElementById("bsWaConsentCard");
    if (card) card.style.display = "none";
};

window.enableWhatsAppConsentFromPopup = async function () {
    const btn = document.getElementById("bsEnableWaBtn");
    const card = document.getElementById("bsWaConsentCard");
    const ctx = window.__bhvLastSuccessWaCtx;
    const authUser = (ctx && ctx.authUser) || (typeof firebase !== "undefined" && firebase.auth ? firebase.auth().currentUser : null);
    if (!authUser || !authUser.phoneNumber) {
        showToast("Verified phone login required for WhatsApp consent.", "error");
        return;
    }
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enabling...';
    }
    try {
        const res = await waV7ARequest(authUser, "POST", true);
        if (res && res.enabled === true) {
            if (typeof waV7AState === "object" && waV7AState) {
                waV7AState.enabled = true;
                waV7AState.dirty = false;
            }
            const cb = document.getElementById("waV7AConsent");
            if (cb) cb.checked = true;
            // Best-effort sync to the newly created booking document (safe if rules restrict post-create updates)
            if (ctx && ctx.orderId && typeof db !== "undefined" && db) {
                try {
                    await db.collection("bookings").doc(ctx.orderId).update({ whatsapp_updates_requested: true });
                } catch (e) {}
            }
            if (card) {
                card.className = "bs-wa-consent-card is-confirmed";
                card.innerHTML = '<i class="fas fa-check-circle" style="font-size:17px; color:#059669;"></i> <span>WhatsApp updates enabled! Booking &amp; PDF report alerts will arrive on your WhatsApp.</span>';
                card.style.display = "flex";
            }
            showToast("WhatsApp updates enabled!", "success");
            return;
        }
        throw new Error("NOT_ENABLED");
    } catch (err) {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fab fa-whatsapp"></i> Enable WhatsApp Updates';
        }
        showToast("Could not enable right now. You can turn it ON anytime in Patient Dashboard.", "error");
    }
};


// =======================================================
// BOOKING HTML DESIGN V3: YOUR TESTS DRAWER, SUMMARY MINI
// CARDS, VED 4PM BYPASS & CERTIFIED VS NABL BADGES
// =======================================================
let bkYourTestsOpen = false;

function getLabAccreditationInfo(labName, labId) {
    const raw = String(labName || "").trim();
    if (isVedDiagnosticLab(raw, labId)) {
        return {
            isVed: true,
            cls: "is-ved",
            labLabel: raw || "Ved Diagnostics",
            badgeText: "Certified In-House Lab • Urgent"
        };
    }
    const low = raw.toLowerCase();
    const badge = low.includes("nabh") ? "NABL / NABH Partner" : "NABL Partner Lab";
    return {
        isVed: false,
        cls: "is-nabl",
        labLabel: raw || "Partner Lab",
        badgeText: badge
    };
}

function getShortBookingTestLabel(name) {
    const s = String(name || "Test").replace(/^🎁\s*Surprise:\s*/i, "").trim();
    const rules = [
        [/complete\s+blood\s+count|\bcbc\b/i, "CBC"],
        [/liver\s+function|\blft\b/i, "LFT"],
        [/kidney\s+function|renal\s+function|\bkft\b|\brft\b/i, "KFT"],
        [/lipid\s+profile|\blipid\b/i, "Lipid"],
        [/thyroid\s+profile|thyroid\s+function|\btft\b/i, "Thyroid"],
        [/\bhba1c\b/i, "HbA1c"],
        [/vitamin\s*d|25\s*oh/i, "Vit D3"],
        [/vitamin\s*b\s*12|\bb12\b/i, "Vit B12"]
    ];
    for (const [re, lbl] of rules) {
        if (re.test(s)) return lbl;
    }
    const clean = s.replace(/\s*\([^)]*\)/g, "").trim();
    return clean.length <= 16 ? clean : (clean.slice(0, 15).trim() + "…");
}

function syncStep4After4PmWarning() {
    const box = document.getElementById("step4After4PmWarning");
    if (!box) return;
    const slot = (typeof selectedCollectionTime !== "undefined" && selectedCollectionTime) ? String(selectedCollectionTime) : "";
    const note = getEffectiveReportCutoffNote(slot, analyzeCartLabs(cart));
    if (!note || !note.isLate) {
        box.style.display = "none";
        box.innerHTML = "";
        return;
    }
    box.className = "bk-after4pm-warn";
    box.innerHTML = `<i class="fas fa-business-time"></i><div><strong>${escapeHtml(note.badge)}:</strong> ${escapeHtml(note.text)}</div>`;
    box.style.display = "flex";
}

function syncBkStage4TrustLine() {
    const el = document.getElementById("bkStage4TrustLine");
    if (!el) return;
    const la = analyzeCartLabs(cart);
    const labTxt = la.allVed
        ? '<i class="fas fa-check-circle"></i> Certified In-House Lab (Fast Reporting)'
        : (la.hasVed && la.hasPartner
            ? '<i class="fas fa-shield-alt"></i> Certified In-House &amp; NABL Partner Labs'
            : '<i class="fas fa-shield-alt"></i> NABL Accredited Partner Labs');
    el.innerHTML = `<span>${labTxt}</span><span>&bull;</span><span><i class="far fa-calendar-check"></i> Free Reschedule</span><span>&bull;</span><span><i class="fab fa-whatsapp"></i> Reports on WhatsApp &amp; Portal</span>`;
}

function renderBkYourTestsDrawer() {
    const drawer = document.getElementById("bkBotTestsDrawer");
    const cntEl = document.getElementById("bkBotTestsCount");
    const prevEl = document.getElementById("bkBotTestsPreview");
    const bodyEl = document.getElementById("bkBotTestsBody");
    const arrowEl = document.getElementById("bkBotTestsArrow");
    const toggleBtn = document.getElementById("bkBotTestsToggle");
    if (!drawer || !bodyEl) return;

    const showDrawer = bkCurrentWizardStage >= 2 && Array.isArray(cart) && cart.length > 0;
    drawer.style.display = showDrawer ? "block" : "none";
    if (!showDrawer) {
        bkYourTestsOpen = false;
        bodyEl.style.display = "none";
        return;
    }

    if (cntEl) cntEl.innerText = String(cart.length);
    const shortNames = cart.map(it => getShortBookingTestLabel(it.service_name));
    const previewTxt = shortNames.slice(0, 2).join(", ") + (shortNames.length > 2 ? (" +" + (shortNames.length - 2)) : "");
    if (prevEl) prevEl.innerText = previewTxt;

    const cardsHtml = cart.map(it => {
        const pSum = typeof getCartItemPricingSummary === "function" ? getCartItemPricingSummary(it) : { lineTotal: Number(it.price || 0), lineMrp: Number(it.mrp || 0) };
        const labInfo = getLabAccreditationInfo(it.selected_lab_name, it.selected_lab_id);
        const isFree = pSum.lineTotal <= 0;
        const mrpHtml = (!isFree && pSum.lineMrp > pSum.lineTotal) ? `<del>₹${pSum.lineMrp}</del>` : "";
        const priceHtml = isFree ? '<span style="color:#059669;">FREE</span>' : ("₹" + pSum.lineTotal);
        return `<div class="bk-bt-item-card">
            <div style="min-width:0; flex:1;">
                <div class="bk-bt-item-name">${escapeHtml(it.service_name || "Test")}</div>
                <div class="bk-bt-item-meta">
                    <span>${escapeHtml(labInfo.labLabel)}</span>
                    <span class="bk-lab-pill ${labInfo.cls}">${escapeHtml(labInfo.badgeText)}</span>
                </div>
            </div>
            <div class="bk-bt-item-price">${mrpHtml}${priceHtml}</div>
        </div>`;
    }).join("");

    bodyEl.innerHTML = cardsHtml + `<div class="bk-bt-foot-row"><button type="button" class="bk-bt-edit-btn" onclick="bkYourTestsOpen=false; goBkWizardStage(1);"><i class="fas fa-edit"></i> Edit Tests in Cart</button></div>`;
    bodyEl.style.display = bkYourTestsOpen ? "block" : "none";
    if (arrowEl) arrowEl.innerHTML = bkYourTestsOpen ? "Hide &#9652;" : "Details &#9662;";
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", bkYourTestsOpen ? "true" : "false");
}

window.toggleBkYourTestsDrawer = function () {
    bkYourTestsOpen = !bkYourTestsOpen;
    renderBkYourTestsDrawer();
};

function renderBkSummaryMiniCards() {
    const wrap = document.getElementById("summaryMiniTestsList");
    if (!wrap) return;
    if (!Array.isArray(cart) || cart.length === 0) {
        wrap.innerHTML = "";
        wrap.style.display = "none";
        return;
    }
    const campActive = isCampBookingMode && bhvIsCampLiveNow(campConfig);
    const html = cart.map((it, idx) => {
        const pSum = typeof getCartItemPricingSummary === "function" ? getCartItemPricingSummary(it) : { lineTotal: Number(it.price || 0), lineMrp: Number(it.mrp || 0), vipDiscount: 0, isDuplicateCovered: false };
        const labInfo = getLabAccreditationInfo(it.selected_lab_name, it.selected_lab_id);
        const isSurp = typeof isSurpriseItem === "function" && isSurpriseItem(it);
        const isFreeVip = typeof isVipFreePackage === "function" && isVipFreePackage(it.service_id);
        const saved = Math.max(0, Number(pSum.lineMrp || 0) - Number(pSum.lineTotal || 0));

        let tagHtml = "";
        if (pSum.isDuplicateCovered) tagHtml = '<span class="bk-tag-pill free">₹0 Included in Pkg</span>';
        else if (isFreeVip) tagHtml = '<span class="bk-tag-pill vip">VIP Complimentary</span>';
        else if (isSurp) tagHtml = '<span class="bk-tag-pill surp">Surprise ₹100</span>';
        else if (campActive) tagHtml = '<span class="bk-tag-pill camp">Camp Rate</span>';
        else if (pSum.vipDiscount > 0) tagHtml = '<span class="bk-tag-pill vip">VIP Rate</span>';

        return `<div class="bk-sum-mini-card ${labInfo.isVed ? "is-ved-card" : ""}">
            <div style="min-width:0; flex:1;">
                <div class="bk-sum-mini-name">${escapeHtml(it.service_name || "Test")}</div>
                <div class="bk-sum-mini-meta">
                    <span><i class="fas fa-flask" style="color:${labInfo.isVed ? "#059669" : "#0759b8"};"></i> ${escapeHtml(labInfo.labLabel)}</span>
                    <span class="bk-lab-pill ${labInfo.cls}">${escapeHtml(labInfo.badgeText)}</span>
                    ${tagHtml}
                </div>
            </div>
            <div class="bk-sum-mini-right">
                <div class="bk-sum-mini-prices">
                    ${pSum.lineMrp > pSum.lineTotal ? `<span class="bk-sum-mini-mrp">₹${pSum.lineMrp}</span>` : ""}
                    <span class="bk-sum-mini-now">${pSum.lineTotal <= 0 ? '<span style="color:#059669;">FREE</span>' : ("₹" + pSum.lineTotal)}</span>
                    ${saved > 0 ? `<span class="bk-sum-mini-save">Save ₹${saved}</span>` : ""}
                </div>
                <button type="button" class="bk-sum-del-btn" onclick="removeTestFromPaySummary(${idx})" title="Remove ${escapeHtml(it.service_name || "Test")}" aria-label="Remove ${escapeHtml(it.service_name || "Test")}">&times;</button>
            </div>
        </div>`;
    }).join("");
    wrap.innerHTML = html;
    wrap.style.display = "flex";
}

window.removeTestFromPaySummary = function (idx) {
    if (typeof removeCartItem === "function") {
        removeCartItem(idx);
    } else if (Array.isArray(cart) && idx >= 0 && idx < cart.length) {
        cart.splice(idx, 1);
        if (typeof saveCartState === "function") saveCartState();
        if (typeof updateCartUI === "function") updateCartUI();
    }
    if (!Array.isArray(cart) || cart.length === 0) {
        if (typeof showEmptyCartState === "function") showEmptyCartState();
        return;
    }
    if (typeof calculateFinalBill === "function") calculateFinalBill();
    if (typeof validateCheckout === "function") validateCheckout();
    if (typeof renderBkSummaryMiniCards === "function") renderBkSummaryMiniCards();
    if (typeof renderBkYourTestsDrawer === "function") renderBkYourTestsDrawer();
    if (typeof syncStep4After4PmWarning === "function") syncStep4After4PmWarning();
    if (typeof syncBkStage4TrustLine === "function") syncBkStage4TrustLine();
};

// Enhance sticky bottom bar labels & keep Your Tests drawer synced
const __origSyncBkWizardBottomBarV3 = syncBkWizardBottomBar;
syncBkWizardBottomBar = function () {
    __origSyncBkWizardBottomBarV3();
    const nextBtn = document.getElementById("bkWizardNextBtn");
    const loggedIn = bkIsUserLoggedInNow();
    if (nextBtn && bkCurrentWizardStage !== 4) {
        if (bkCurrentWizardStage === 1) nextBtn.innerHTML = 'Next: Patient <i class="fas fa-arrow-right"></i>';
        else if (bkCurrentWizardStage === 2) nextBtn.innerHTML = loggedIn ? 'Next: Slot <i class="fas fa-arrow-right"></i>' : 'Verify OTP <i class="fas fa-arrow-right"></i>';
        else if (bkCurrentWizardStage === 3) nextBtn.innerHTML = activeAccordionStep === 3 ? 'Next: Date &amp; Time <i class="fas fa-arrow-right"></i>' : 'Next: Payment <i class="fas fa-arrow-right"></i>';
    }
    renderBkYourTestsDrawer();
    syncBkStage4TrustLine();
};

const __origSetBkWizardStageV3 = setBkWizardStage;
setBkWizardStage = function (stageNum, skipScroll = false) {
    bkYourTestsOpen = false;
    __origSetBkWizardStageV3(stageNum, skipScroll);
    renderBkSummaryMiniCards();
    renderBkYourTestsDrawer();
    syncBkStage4TrustLine();
};

const __origCalculateFinalBillV3 = calculateFinalBill;
calculateFinalBill = function () {
    const r = __origCalculateFinalBillV3.apply(this, arguments);
    renderBkSummaryMiniCards();
    renderBkYourTestsDrawer();
    syncStep4After4PmWarning();
    syncBkStage4TrustLine();
    return r;
};


// =======================================================
// FIX #2 & #4: PUSH CHECKBOX BESIDE WHATSAPP + LIVE 4PM SYNC
// =======================================================
(function initBhvPushAndCutoffSync() {
    function syncAll4PmUI() {
        if (typeof syncStep4After4PmWarning === "function") syncStep4After4PmWarning();
        if (typeof renderCartPreparationGuide === "function") renderCartPreparationGuide();
        if (typeof syncBkStage4TrustLine === "function") syncBkStage4TrustLine();
    }
    if (typeof window.removeFromCart === "function" && !window.removeFromCart.__bhv4pmWrap) {
        const origRm = window.removeFromCart;
        window.removeFromCart = function () { const r = origRm.apply(this, arguments); setTimeout(syncAll4PmUI, 30); return r; };
        window.removeFromCart.__bhv4pmWrap = true;
    }
    function mountPushConsentBesideWhatsApp() {
        const waBox = document.getElementById("waV7AConsentBox");
        if (!waBox || document.getElementById("bkPushConsentBox")) return;
        const box = document.createElement("label");
        box.id = "bkPushConsentBox";
        box.className = "bk-push-consent-box";
        const granted = (typeof Notification !== "undefined" && Notification.permission === "granted");
        const postEl = document.getElementById("postLoginNotifToggle");
        const checked = granted || (postEl ? postEl.checked : true);
        box.innerHTML = `<input type="checkbox" id="bkPushConsentCb" ${checked ? "checked" : ""}>
            <div>
                <div style="font-weight:800;"><i class="fas fa-bell" style="color:#d97706;"></i> Instant Phone Push Notifications</div>
                <div id="bkPushConsentStatus" class="bk-push-consent-sub">${granted ? "Active — Instant sample & report alerts enabled on this device." : "Tick to get instant browser/app alerts when your report is ready."}</div>
            </div>`;
        waBox.insertAdjacentElement("afterend", box);
        const cb = document.getElementById("bkPushConsentCb");
        const st = document.getElementById("bkPushConsentStatus");
        if (cb) {
            cb.addEventListener("change", async () => {
                if (postEl) postEl.checked = cb.checked;
                if (cb.checked && typeof window.bhavyaEnablePushNotifications === "function") {
                    try { await window.bhavyaEnablePushNotifications(false); } catch (e) {}
                }
                const nowGranted = (typeof Notification !== "undefined" && Notification.permission === "granted");
                if (st) st.textContent = nowGranted
                    ? "Active — Instant sample & report alerts enabled on this device."
                    : (cb.checked ? "Permission requested — tap Allow in browser popup to activate." : "Turned off for this booking.");
            });
        }
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => { mountPushConsentBesideWhatsApp(); syncAll4PmUI(); });
    else { mountPushConsentBesideWhatsApp(); syncAll4PmUI(); }
    setTimeout(() => { mountPushConsentBesideWhatsApp(); syncAll4PmUI(); }, 900);
})();


// VIP6: Complimentary VIP Packages banner navigates straight to Dashboard card
(function initBhvVipClaimDirectScroll() {
    function wire() {
        const banner = document.getElementById("vipClaimBanner");
        if (!banner || banner.dataset.bhvDirectWired) return;
        banner.dataset.bhvDirectWired = "1";
        banner.style.cursor = "pointer";
        banner.title = "Tap to view Complimentary VIP Packages in Dashboard";
        banner.addEventListener("click", function (ev) {
            if (ev.target && ev.target.closest("button, a")) return;
            window.location.href = "../patient_dashboard/patient_dashboard.html?focus=vip-packages#vipPackagesCard";
        });
        banner.querySelectorAll("a[href*='patient_dashboard.html']").forEach(a => {
            a.setAttribute("href", "../patient_dashboard/patient_dashboard.html?focus=vip-packages#vipPackagesCard");
        });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
    else wire();
    setTimeout(wire, 800);
})();

// =======================================================
// SYNC4: BOOKING WIZARD REFRESH-SAFE + EXACT CARD AUTO-SCROLL
// =======================================================
(function initBhvBookingSync4() {
    const KEY = "bhv_bk_ui_state";
    const MAX_AGE_MS = 2 * 60 * 60 * 1000;
    let state = { view: "booking", stage: 1, step: 1, ts: Date.now() };
    let restored = false;
    let isRestoring = false;
    let userInteracted = false;
    let scrollTimer = null;

    function readSaved() {
        try {
            const raw = JSON.parse(sessionStorage.getItem(KEY) || "null");
            if (!raw || typeof raw !== "object") return null;
            if (Date.now() - Number(raw.ts || 0) > MAX_AGE_MS) {
                sessionStorage.removeItem(KEY);
                return null;
            }
            const view = raw.view === "cart" ? "cart" : "booking";
            const stage = Math.max(1, Math.min(4, parseInt(raw.stage || "1", 10) || 1));
            const step = Math.max(1, Math.min(5, parseInt(raw.step || "1", 10) || 1));
            return { view, stage, step, ts: Number(raw.ts || Date.now()) };
        } catch (e) { return null; }
    }

    function writeSaved(patch) {
        try {
            state = Object.assign({}, state, patch, { ts: Date.now() });
            sessionStorage.setItem(KEY, JSON.stringify(state));
        } catch (e) {}
    }

    function clearSaved() {
        try {
            state = { view: "booking", stage: 1, step: 1, ts: Date.now() };
            sessionStorage.removeItem(KEY);
        } catch (e) {}
    }

    function isVisibleEl(el) {
        if (!el || typeof el.getBoundingClientRect !== "function") return false;
        try {
            const cs = window.getComputedStyle(el);
            if (!cs || cs.display === "none" || cs.visibility === "hidden") return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        } catch (e) { return false; }
    }

    function getStickyOffset() {
        try {
            const hdr = document.querySelector(".sticky-top-wrapper");
            if (hdr && isVisibleEl(hdr)) {
                const h = hdr.getBoundingClientRect().height || 0;
                if (h > 10 && h < 220) return Math.round(h + 12);
            }
        } catch (e) {}
        return 86;
    }

    function pickScrollTarget(stageNum, stepNum) {
        try {
            const proc = document.getElementById("cartCheckoutProcess");
            const st = stageNum || Number(proc?.getAttribute("data-stage") || (typeof bkCurrentWizardStage !== "undefined" ? bkCurrentWizardStage : 1)) || 1;

            if (st === 1) {
                const pkg = document.getElementById("selectedPackagesSection");
                if (pkg && isVisibleEl(pkg)) return pkg;
                const wiz = document.getElementById("bkWizardStepper");
                return (wiz && isVisibleEl(wiz)) ? wiz : proc;
            }
            if (stepNum >= 1 && stepNum <= 5) {
                const exact = document.getElementById("accStep" + stepNum);
                if (exact && isVisibleEl(exact)) return exact;
            }
            if (st === 2) {
                const s2 = document.getElementById("accStep2");
                const s1 = document.getElementById("accStep1");
                if (s2 && isVisibleEl(s2) && s2.classList.contains("active")) return s2;
                if (s1 && isVisibleEl(s1) && s1.classList.contains("active")) return s1;
                if (s2 && isVisibleEl(s2)) return s2;
                if (s1 && isVisibleEl(s1)) return s1;
            }
            if (st === 3) {
                const s4 = document.getElementById("accStep4");
                const s3 = document.getElementById("accStep3");
                if (s4 && isVisibleEl(s4) && s4.classList.contains("active")) return s4;
                if (s3 && isVisibleEl(s3) && s3.classList.contains("active")) return s3;
                if (s3 && isVisibleEl(s3)) return s3;
                if (s4 && isVisibleEl(s4)) return s4;
            }
            if (st === 4) {
                const s5 = document.getElementById("accStep5");
                if (s5 && isVisibleEl(s5)) return s5;
            }
            const wiz = document.getElementById("bkWizardStepper");
            return (wiz && isVisibleEl(wiz)) ? wiz : proc;
        } catch (e) { return null; }
    }

    function scrollToCheckoutCard(stageNum, stepNum, delayMs) {
        try {
            clearTimeout(scrollTimer);
            scrollTimer = setTimeout(() => {
                try {
                    const cartView = document.getElementById("cartView");
                    if (cartView && !isVisibleEl(cartView)) return;
                    const target = pickScrollTarget(stageNum, stepNum);
                    if (!target) return;
                    const offset = getStickyOffset();
                    const rect = target.getBoundingClientRect();
                    const curY = window.pageYOffset || document.documentElement.scrollTop || 0;
                    const top = Math.max(0, Math.round(curY + rect.top - offset));
                    if (typeof window.scrollTo === "function") {
                        window.scrollTo({ top, behavior: "smooth" });
                    }
                } catch (e) {}
            }, typeof delayMs === "number" ? delayMs : 95);
        } catch (e) {}
    }

    // 1. Wrap toggleView (safe, never throws)
    if (typeof window.toggleView === "function" && !window.toggleView.__bhvSync4) {
        const _origView = window.toggleView;
        window.toggleView = function (view) {
            const r = _origView.apply(this, arguments);
            try {
                if (!isRestoring) userInteracted = true;
                if (view === "cart" || view === "booking") writeSaved({ view });
                if (view === "cart" && !window.__bhvWizardInitLock) {
                    scrollToCheckoutCard(0, 0, 140);
                }
            } catch (e) {}
            return r;
        };
        window.toggleView.__bhvSync4 = true;
    }

    // 2. Wrap setBkWizardStage (exact Cart / Patient / Slot / Pay stage transitions)
    if (typeof window.setBkWizardStage === "function" && !window.setBkWizardStage.__bhvSync4) {
        const _origStage = window.setBkWizardStage;
        window.setBkWizardStage = function (stageNum, skipScroll) {
            const r = _origStage.apply(this, arguments);
            try {
                const st = Math.max(1, Math.min(4, Number(stageNum) || 1));
                if (!window.__bhvWizardInitLock) {
                    if (!isRestoring) userInteracted = true;
                    writeSaved({ view: "cart", stage: st });
                    if (!skipScroll) {
                        const curStep = typeof activeAccordionStep !== "undefined" ? Number(activeAccordionStep) : 0;
                        scrollToCheckoutCard(st, curStep, 100);
                    }
                }
            } catch (e) {}
            return r;
        };
        window.setBkWizardStage.__bhvSync4 = true;
    }

    // 3. Wrap setActiveAccordionStep & toggleAccordionStep (supports all 5 steps: 1..5)
    ["setActiveAccordionStep", "toggleAccordionStep"].forEach((fnName) => {
        const orig = window[fnName];
        if (typeof orig === "function" && !orig.__bhvSync4) {
            window[fnName] = function (stepNum) {
                const r = orig.apply(this, arguments);
                try {
                    const s = parseInt(stepNum, 10);
                    if (s >= 1 && s <= 5 && !window.__bhvWizardInitLock) {
                        if (!isRestoring) userInteracted = true;
                        const st = s <= 2 ? 2 : (s <= 4 ? 3 : 4);
                        writeSaved({ view: "cart", stage: st, step: s });
                        scrollToCheckoutCard(st, s, 110);
                    }
                } catch (e) {}
                return r;
            };
            window[fnName].__bhvSync4 = true;
        }
    });

    function observeSuccessModal() {
        try {
            const modal = document.getElementById("bookingSuccessModal");
            if (!modal || modal.dataset.bhvClearWired) return;
            modal.dataset.bhvClearWired = "1";
            new MutationObserver(() => {
                if (modal.classList.contains("active")) clearSaved();
            }).observe(modal, { attributes: true, attributeFilter: ["class"] });
        } catch (e) {}
    }

    function tryRestore() {
        observeSuccessModal();
        if (restored || userInteracted) return;
        if (window.__bhvWizardInitLock) return;

        const sp = new URLSearchParams(window.location.search || "");
        if (sp.get("vip_claim") || sp.get("chip") || sp.get("search") || sp.get("add") || sp.get("view") === "cart") {
            restored = true;
            return;
        }
        const saved = readSaved();
        if (!saved || saved.view !== "cart") {
            if (sp.get("view") === "cart") {
                restored = true;
                scrollToCheckoutCard(1, 0, 160);
            }
            return;
        }
        const curCart = (typeof cart !== "undefined" && Array.isArray(cart)) ? cart : [];
        if (curCart.length === 0) return;

        restored = true;
        state = saved;
        isRestoring = true;
        try {
            const cartView = document.getElementById("cartView");
            const alreadyCart = cartView && isVisibleEl(cartView);
            if (!alreadyCart && typeof window.toggleView === "function") {
                window.toggleView("cart");
            }
            setTimeout(() => {
                if (window.__bhvWizardInitLock) return;
                isRestoring = true;
                try {
                    const loggedIn = typeof bkIsUserLoggedInNow === "function" ? bkIsUserLoggedInNow() : false;
                    let targetStage = saved.stage;
                    if (targetStage > 2 && !loggedIn) targetStage = 2;
                    if (targetStage === 4) {
                        const hasReg = typeof hasNonVipEcgItemsInCart === "function" ? hasNonVipEcgItemsInCart() : true;
                        const hasSlot = !hasReg || !!(typeof selectedCollectionDate !== "undefined" && selectedCollectionDate && typeof selectedCollectionTime !== "undefined" && selectedCollectionTime);
                        if (!hasSlot) targetStage = 3;
                    }
                    if (targetStage > 1 && typeof window.setBkWizardStage === "function") {
                        window.setBkWizardStage(targetStage, false);
                        if (saved.step >= 1 && saved.step <= 5 && typeof window.setActiveAccordionStep === "function") {
                            const validStep = targetStage === 2 ? (loggedIn ? 2 : 1) : (targetStage === 3 ? (saved.step === 4 ? 4 : 3) : 5);
                            window.setActiveAccordionStep(validStep);
                        }
                    } else {
                        scrollToCheckoutCard(1, 0, 120);
                    }
                } catch (e) {}
                finally { isRestoring = false; }
            }, 220);
        } catch (e) {}
        finally { isRestoring = false; }
    }

    let tries = 0;
    const tId = setInterval(() => {
        tries++;
        tryRestore();
        if (restored || userInteracted || tries >= 25) clearInterval(tId);
    }, 200);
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


async function bhvValidatePromoRulesForBooking(code, promo, opts) {
    const status = String(promo.status || "inactive").toLowerCase().trim();
    const applyOn = String(promo.apply_on || "all").toLowerCase().trim();
    const allowCamp = promo.allow_camp === true || applyOn === "camp";
    const userFilter = String(promo.user_filter || "all").toLowerCase().trim();
    const usageRule = String(promo.usage_rule || "unlimited").toLowerCase().trim();
    const minOrder = Number(promo.min_order || 0);

    if (status !== "active") {
        return { ok: false, message: "This coupon is currently inactive or expired." };
    }
    const staffAccess = String(promo.staff_access || "public").toLowerCase().trim();
    if (staffAccess && staffAccess !== "public") {
        return { ok: false, message: "This promo code is for clinic desk use only and cannot be applied online." };
    }
    if (opts.campActive) {
        if (!allowCamp) {
            return { ok: false, message: "This promo code is not valid on Health Camp bookings." };
        }
    } else {
        if (applyOn !== "tests" && applyOn !== "all") {
            return { ok: false, message: "This promo code is not valid on regular test bookings." };
        }
    }
    if (opts.subtotal < minOrder) {
        return { ok: false, message: `Minimum order of ₹${minOrder} required for this coupon.` };
    }

    const needsAuth = userFilter !== "all" || usageRule !== "unlimited";
    const authUser = (typeof firebase !== "undefined" && firebase.auth) ? firebase.auth().currentUser : null;
    if (needsAuth && !authUser) {
        return { ok: false, message: "Please login first to verify eligibility for this promo code." };
    }

    if (authUser && needsAuth) {
        let patData = null;
        try {
            const ps = await db.collection("patients").doc(authUser.uid).get();
            if (ps.exists) patData = ps.data();
        } catch (e) {}

        const patPlan = String(patData?.current_plan_status || patData?.plan || (opts.isVip ? "vip" : "basic")).toLowerCase().trim();
        const isVipUser = patPlan === "vip" || opts.isVip === true;

        if (userFilter === "vip" && !isVipUser) {
            return { ok: false, message: "This promo code is exclusively for Active VIP Members." };
        }
        if (userFilter === "basic" && isVipUser) {
            return { ok: false, message: "This promo code is only for Basic (Non-VIP) users." };
        }
        if (userFilter === "withdrawal_accepted") {
            let kycOk = String(patData?.withdraw || "").toLowerCase() === "active" || patData?.kyc_verified === true;
            if (!kycOk) {
                try {
                    const ks = await db.collection("withdrawal_profiles").doc(authUser.uid).get();
                    if (ks.exists && String(ks.data()?.status || "").toLowerCase() === "approved") kycOk = true;
                } catch (e) {}
            }
            if (!kycOk) {
                return { ok: false, message: "This promo code is only for Withdrawal-Accepted (KYC Approved) partners." };
            }
        }

        if (usageRule === "one_time" || usageRule === "first_order") {
            try {
                const bSnap = await db.collection("bookings").where("uid", "==", authUser.uid).get();
                const nonCancelled = [];
                bSnap.forEach(d => {
                    const row = d.data() || {};
                    if (String(row.status || "").toLowerCase() !== "cancelled") nonCancelled.push(row);
                });
                if (usageRule === "first_order" && nonCancelled.length > 0) {
                    return { ok: false, message: "This promo code is valid on your First Order only." };
                }
                if (usageRule === "one_time") {
                    const usedInBookings = nonCancelled.some(r => String(r.promo_code || "").toUpperCase() === code);
                    if (usedInBookings) {
                        return { ok: false, message: "You have already used this one-time promo code." };
                    }
                    try {
                        const vs = await db.collection("vip_requests").doc(authUser.uid).get();
                        if (vs.exists) {
                            const vd = vs.data() || {};
                            if (String(vd.status || "").toLowerCase() !== "rejected" && String(vd.promo_code_used || "").toUpperCase() === code) {
                                return { ok: false, message: "You have already used this one-time promo code." };
                            }
                        }
                    } catch (e) {}
                }
            } catch (e) {
                return { ok: false, message: "Could not verify coupon usage history. Please try again." };
            }
        }
    }

    return {
        ok: true,
        promoObj: {
            code: code,
            apply_on: applyOn,
            allow_camp: allowCamp,
            user_filter: userFilter,
            usage_rule: usageRule,
            discount_type: String(promo.discount_type || "flat").toLowerCase(),
            discount_value: Number(promo.discount_value || 0),
            min_order: minOrder
        }
    };
}


// --- BOOKING CATALOG SEARCH POPUP + SUCCESS MODAL CLOSE ---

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

window.__bhvLastBkOverlayCloseAt = 0;
window.__bhvOverlayOpenedFrom = "cart";
window.closeBookingSuccessModal = function () {
    const modal = document.getElementById("bookingSuccessModal");
    if (modal) modal.classList.remove("active");
    document.body.style.overflow = "";
    try { if (typeof toggleView === "function") toggleView("booking"); } catch (e) {}
};
(function wireBkPopupAndSuccess() {
    const bindAll = () => {
        const sInp = document.getElementById("searchInput");
        if (sInp && !sInp.dataset.bhvPopupWired) {
            sInp.dataset.bhvPopupWired = "1";
            const openCat = () => {
                if (Date.now() - window.__bhvLastBkOverlayCloseAt < 350) return;
                window.__bhvOverlayOpenedFrom = "catalog";
                const ovInp = document.getElementById("overlayCartSearchInput");
                const drop = document.getElementById("autoSuggestBox");
                if (drop) drop.style.display = "none";
                if (typeof window.openCartTopSearchOverlay === "function") {
                    window.openCartTopSearchOverlay();
                    if (ovInp) {
                        ovInp.value = sInp.value || "";
                        if (typeof handleOverlayCartSearchInput === "function") handleOverlayCartSearchInput();
                    }
                }
            };
            sInp.addEventListener("focus", openCat);
            sInp.addEventListener("click", openCat);
        }
        if (typeof window.closeCartTopSearchOverlay === "function" && !window.closeCartTopSearchOverlay.__bhvWrap) {
            const origClose = window.closeCartTopSearchOverlay;
            const wrappedClose = function () {
                window.__bhvLastBkOverlayCloseAt = Date.now();
                const r = origClose.apply(this, arguments);
                document.body.style.overflow = "";
                const s = document.getElementById("searchInput");
                if (s) s.blur();
                window.__bhvOverlayOpenedFrom = "cart";
                return r;
            };
            wrappedClose.__bhvWrap = true;
            window.closeCartTopSearchOverlay = wrappedClose;
        }
        const modal = document.getElementById("bookingSuccessModal");
        if (modal && !modal.dataset.bhvScrollLock) {
            modal.dataset.bhvScrollLock = "1";
            new MutationObserver(() => {
                document.body.style.overflow = modal.classList.contains("active") ? "hidden" : "";
            }).observe(modal, { attributes: true, attributeFilter: ["class"] });
        }
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindAll);
    else bindAll();
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            const sm = document.getElementById("bookingSuccessModal");
            if (sm && sm.classList.contains("active")) window.closeBookingSuccessModal();
        }
    });
})();


// Direct VIP Form redirect (replaces old image popup)
window.openVipPromo = function () {
    const isCampNow = (typeof isCampBookingMode !== "undefined" && isCampBookingMode && typeof campConfig !== "undefined" && campConfig && campConfig.active);
    try {
        if (isCampNow) sessionStorage.setItem("bhavya_vip_camp_mode", "true");
        else sessionStorage.removeItem("bhavya_vip_camp_mode");
    } catch (e) {}
    window.location.href = isCampNow ? "../vip/vip_member.html?mode=camp" : "../vip/vip_member.html";
};


// Unified Address Cache Sync (Booking)
(function initBookingUnifiedAddrSync() {
    if (typeof window.savePatientToFirebase === "function" && !window.savePatientToFirebase.__bhvAddrCacheHook) {
        const orig = window.savePatientToFirebase;
        window.savePatientToFirebase = function (profileObj) {
            if (profileObj && typeof window.bhvCacheUnifiedAddress === "function") window.bhvCacheUnifiedAddress(profileObj);
            return orig.apply(this, arguments);
        };
        window.savePatientToFirebase.__bhvAddrCacheHook = true;
    }
    if (typeof window.toggleAddAddressSubform === "function" && !window.toggleAddAddressSubform.__bhvAddrFillHook) {
        const orig = window.toggleAddAddressSubform;
        window.toggleAddAddressSubform = function (show) {
            const r = orig.apply(this, arguments);
            if (show && typeof window.bhvReadCachedUnifiedAddress === "function") {
                const c = window.bhvReadCachedUnifiedAddress();
                const setIf = (id, v) => { const el = document.getElementById(id); if (el && !el.value.trim() && v) el.value = v; };
                setIf("newAddrPincode", c.pincode);
                setIf("newAddrArea", c.area);
                setIf("newAddrCity", c.city);
                setIf("newAddrLine", c.address_line);
            }
            return r;
        };
        window.toggleAddAddressSubform.__bhvAddrFillHook = true;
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
            localStorage.removeItem("bhavya_dash_camp_dismissed_id");
        }
    } catch (e) {}
}

window.bhvDismissBookingCampBanner = function () {
    bhvSetUnifiedCampDismissed(campConfig, true);
    const card = document.getElementById("bookingCampVipCard");
    if (card) card.style.display = "none";
    if (typeof showToast === "function") showToast("Health Camp offer skipped.", "info");
};

window.bhvActivateCampModeFromBanner = function () {
    if (!bhvIsCampLiveNow(campConfig)) {
        if (typeof showToast === "function") showToast("Health Camp is currently closed.", "error");
        return;
    }
    isCampBookingMode = true;
    try { sessionStorage.setItem("bhavya_booking_mode", "camp"); } catch (e) {}
    applyCampModeState();
    if (typeof syncCartPricesWithCurrentPlan === "function") syncCartPricesWithCurrentPlan();
    const sInp = document.getElementById("searchInput");
    if (typeof renderServices === "function") renderServices((sInp && sInp.value ? sInp.value : "").toLowerCase());
    if (typeof showToast === "function") showToast("Health Camp Test & Package rates activated!", "success");
};

if (!window.__bhvBookingCampAutoTimer) {
    window.__bhvBookingCampAutoTimer = setInterval(() => {
        try {
            if (typeof campConfig !== "undefined" && campConfig && campConfig.active === true) {
                const liveNow = bhvIsCampLiveNow(campConfig);
                if (!liveNow && isCampBookingMode) {
                    exitCampMode();
                } else if (typeof applyCampModeState === "function") {
                    applyCampModeState();
                }
            }
        } catch (e) {}
    }, 30000);
}
