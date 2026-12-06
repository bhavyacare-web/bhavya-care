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
        : `${years} ${years === 1 ? "Yr" : "Yrs"} ${months} ${months === 1 ? "Mo" : "Mos"}`;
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

function syncPublicReferralCode(code, uid, userId) {
    if (!db || !code || !uid) return;
    const cleanCode = String(code).trim().toUpperCase();
    if (!cleanCode) return;
    db.collection("referral_codes").doc(cleanCode).set({
        code: cleanCode,
        uid: uid,
        user_id: userId || cleanCode,
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true }).catch(() => {});
}

// =======================================================
// 2. GLOBALS & STATE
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

// Member-Wise VIP & Multiple Saved Family Members State
let vipMembersList = [];
let vipBloodClaimedBy = [];
let vipEcgPftClaimedBy = [];
let vipBloodRemaining = 0;
let vipEcgPftRemaining = 0;
let selectedVipClaimMember = "";

let savedMembers = [];
let selectedMemberIds = [];
let editingMemberId = "";
// Smart Cart Search target ("ALL" or a specific member.id)
let cartSearchTargetMode = "";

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

let patientRealtimeUnsub = null;
let campRealtimeUnsub = null;

// Persist Cart + Owner UID (Prevents previous patient's cart showing after logout / switch)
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
        // User logged out — clear any logged-in patient's leftover cart
        if (storedOwner) {
            clearCartCompletely(true);
            savedMembers = [];
            selectedMemberIds = [];
            savedAddresses = [];
            selectedAddressId = "";
            userPlanStatus = "basic";
            updateCartUI();
            if (currentView === "cart") showEmptyCartState();
        }
        return;
    }

    if (storedOwner && storedOwner !== currentUid) {
        // Different patient logged in — wipe previous patient's cart cleanly
        clearCartCompletely(false);
        localStorage.setItem("bhavya_cart_owner_uid", currentUid);
        selectedMemberIds = [];
        selectedAddressId = "";
        cartSearchTargetMode = "";
        updateCartUI();
        if (currentView === "cart") showEmptyCartState();
    } else if (!storedOwner) {
        // Guest built a cart and then logged in — bind cart to this patient
        localStorage.setItem("bhavya_cart_owner_uid", currentUid);
    }
}

try {
    let stored = localStorage.getItem("bhavyaCart");
    if (stored) {
        let parsed = JSON.parse(stored);
        if (typeof parsed === "string") parsed = JSON.parse(parsed);
        if (Array.isArray(parsed)) {
            cart = parsed.map(item => ({
                ...item,
                qty: Number(item.qty || 1),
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
let userWalletBalance = 0;
let finalBill = {
    subtotal: 0, totalMrp: 0, totalBasic: 0, collectionCharge: 0,
    mrpDiscount: 0, vipDiscount: 0, freeCollectionDiscount: 0,
    walletUsed: 0, refDiscount: 0, promoDiscount: 0, totalPayable: 0,
    refCode: "", promoCode: ""
};
let labSlots = {};
let renderedLabClusters = [];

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

        const campActive = isCampBookingMode && campConfig && campConfig.active;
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
// 4. CATALOG, VIP ENTITLEMENTS & PER-MEMBER PRICING ENGINE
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

    if (forCart && selectedMemberIds.length > 0) {
        const targetIds = getEffectiveCartTargetMemberIds();
        if (targetIds.length === 1) {
            const targetMem = savedMembers.find(m => m.id === targetIds[0]);
            if (targetMem) return getPriceForSpecificMember(serviceObj, targetMem);
        }
    }

    const useVipRate = forCart
        ? isCurrentOrderVipEligible()
        : ((userPlanStatus === "vip" || userPlanStatus === "pending") && currentVipEntitlements.discount_enabled !== false);
    const basicP = formatPrice(serviceObj.basic_price || serviceObj.service_price);
    const vipP = formatPrice(serviceObj.vip_price || basicP);
    return useVipRate ? vipP : basicP;
}

// Computes exact Option 1 per-member pricing for any cart item
function getCartItemPricingSummary(item) {
    const liveSvc = findCatalogServiceById(item.service_id);
    const isFreeVip = isVipFreePackage(item.service_id);
    const isSurp = isSurpriseItem(item);
    const campActive = isCampBookingMode && campConfig && campConfig.active;
    const campP = getCampRate(item);
    const isCampItem = campActive && campP > 0 && !isFreeVip && !isSurp;

    const unitMrp = formatPrice(item.mrp_price || (liveSvc ? liveSvc.service_price : item.price) || item.price);
    const unitBasic = formatPrice(item.basic_price || (liveSvc ? (liveSvc.basic_price || liveSvc.service_price) : item.price) || item.price);
    const unitVip = formatPrice(item.vip_price || (liveSvc ? (liveSvc.vip_price || unitBasic) : unitBasic));

    const selectedObjs = getSelectedMembersObjects();
    const assignedObjs = (Array.isArray(item.assigned_member_ids) && selectedObjs.length > 0)
        ? selectedObjs.filter(m => item.assigned_member_ids.includes(m.id))
        : [];

    const effectiveQty = assignedObjs.length > 0 ? assignedObjs.length : Math.max(0, Number(item.qty || 1));

    if (isFreeVip) {
        return {
            qty: assignedObjs.length,
            lineTotal: 0,
            lineMrp: Math.max(unitMrp, unitBasic) * assignedObjs.length,
            lineBasic: unitBasic * assignedObjs.length,
            vipCount: assignedObjs.length,
            basicCount: 0,
            mrpDiscount: Math.max(0, Math.round((Math.max(unitMrp, unitBasic) - unitBasic) * assignedObjs.length)),
            vipDiscount: Math.max(0, Math.round(unitBasic * assignedObjs.length)),
            unitBasic,
            unitVip: 0,
            unitMrp,
            assignedMembers: assignedObjs,
            isMixedRates: false
        };
    }

    if (isSurp) {
        const q = Math.max(1, effectiveQty);
        return {
            qty: q,
            lineTotal: 100 * q,
            lineMrp: Math.max(unitMrp, 100) * q,
            lineBasic: Math.max(unitBasic, 100) * q,
            vipCount: 0,
            basicCount: q,
            mrpDiscount: Math.max(0, Math.round((Math.max(unitMrp, 100) - 100) * q)),
            vipDiscount: 0,
            unitBasic: 100,
            unitVip: 100,
            unitMrp,
            assignedMembers: assignedObjs,
            isMixedRates: false
        };
    }

    if (isCampItem) {
        const q = Math.max(1, effectiveQty);
        return {
            qty: q,
            lineTotal: campP * q,
            lineMrp: Math.max(unitMrp, campP) * q,
            lineBasic: Math.max(unitBasic, campP) * q,
            vipCount: 0,
            basicCount: q,
            mrpDiscount: Math.max(0, Math.round((Math.max(unitMrp, campP) - campP) * q)),
            vipDiscount: 0,
            unitBasic,
            unitVip,
            unitMrp,
            assignedMembers: assignedObjs,
            isMixedRates: false
        };
    }

    let lineTotal = 0;
    let vipCount = 0;
    let basicCount = 0;

    if (assignedObjs.length > 0) {
        assignedObjs.forEach(m => {
            if (isMemberEligibleForVipRate(m)) {
                lineTotal += unitVip;
                vipCount++;
            } else {
                lineTotal += unitBasic;
                basicCount++;
            }
        });
    } else {
        const q = Math.max(1, Number(item.qty || 1));
        if (isCurrentOrderVipEligible()) {
            lineTotal = unitVip * q;
            vipCount = q;
        } else {
            lineTotal = unitBasic * q;
            basicCount = q;
        }
    }

    const q = Math.max(1, assignedObjs.length || Number(item.qty || 1));
    const lineMrp = Math.max(unitMrp, unitBasic) * q;
    const lineBasic = unitBasic * q;

    return {
        qty: q,
        lineTotal: formatPrice(lineTotal),
        lineMrp: formatPrice(lineMrp),
        lineBasic: formatPrice(lineBasic),
        vipCount,
        basicCount,
        mrpDiscount: Math.max(0, Math.round(lineMrp - lineBasic)),
        vipDiscount: Math.max(0, Math.round(lineBasic - lineTotal)),
        unitBasic,
        unitVip,
        unitMrp,
        assignedMembers: assignedObjs,
        isMixedRates: vipCount > 0 && basicCount > 0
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
    const maxToday = new Date().toISOString().split("T")[0];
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

    // Continuous auth watcher: clears stale cart on logout or patient switch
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
        if (!campConfig.active) {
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
            calculateFinalBill();
        }
    }, (err) => console.warn("Camp config listener:", err.message));
}

function applyCampModeState() {
    const banner = document.getElementById("campModeBanner");
    const txt = document.getElementById("campBannerText");
    if (!banner) return;

    if (isCampBookingMode && campConfig && campConfig.active) {
        const area = campConfig.area_name || "Bahadurgarh";
        const timing = campConfig.camp_date ? ` (${campConfig.camp_date})` : "";
        if (txt) txt.innerText = `Health Camp Mode • ${area}${timing} — Pay at Camp Only (No Home Collection)`;
        banner.style.display = "block";
    } else {
        banner.style.display = "none";
    }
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
        calculateFinalBill();
    }
}

// =======================================================
// 8. REAL-TIME PATIENT SYNC (UNLIMITED VIP MEMBERS + ADDRESSES)
// =======================================================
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
            sum3.innerText = `${firstOrSelected.label || "Home"} • ${firstOrSelected.area || firstOrSelected.pincode}`;
        }
    }
    return firstOrSelected;
}

async function startRealtimePatientSync() {
    if (!db) return;
    try {
        const authUser = await getAuthUser();
        if (!authUser) return;

        enforceCartOwnerIsolation(authUser.uid);

        const patientRef = db.collection("patients").doc(authUser.uid);
        if (patientRealtimeUnsub) patientRealtimeUnsub();

        patientRealtimeUnsub = patientRef.onSnapshot(async (doc) => {
            if (!doc.exists) return;
            const data = doc.data();
            const pName = data.name || data.patient_name || localStorage.getItem("bhavya_name") || "Patient";
            accountHolderName = pName;
            accountHolderDob = data.dob ? String(data.dob) : accountHolderDob;
            accountHolderAge = data.age ? String(data.age) : accountHolderAge;
            accountHolderGender = data.gender ? String(data.gender) : accountHolderGender;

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

            userWalletBalance = Number(data.current_wallet_balance ?? data.wallet_balance ?? 0);
            const wTxt = document.getElementById("walletBalTxt");
            if (wTxt) wTxt.innerText = userWalletBalance;

            welcomeEmailAlreadySent = !!data.welcome_email_sent;

            vipBloodClaimedBy = Array.isArray(data.vip_blood_claimed_by) ? data.vip_blood_claimed_by : [];
            vipEcgPftClaimedBy = Array.isArray(data.vip_ecg_pft_claimed_by) ? data.vip_ecg_pft_claimed_by : [];

            savedMembers = buildMergedSavedMembers(data);
            selectedMemberIds = selectedMemberIds.filter(id => savedMembers.some(m => m.id === id));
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
    return savedMembers.filter(m => selectedMemberIds.includes(m.id));
}

// Keeps every cart item's assigned_member_ids strictly aligned with selectedMemberIds & VIP eligibility
function syncCartMemberAssignments() {
    const selectedObjs = getSelectedMembersObjects();
    if (selectedObjs.length === 0) return;

    const validIdSet = new Set(selectedObjs.map(m => m.id));
    let modified = false;

    cart.forEach(item => {
        let cur = Array.isArray(item.assigned_member_ids) ? item.assigned_member_ids.filter(id => validIdSet.has(id)) : [];

        if (isVipFreePackage(item.service_id)) {
            // Keep ONLY members eligible for this complimentary VIP package
            cur = cur.filter(id => {
                const mem = selectedObjs.find(m => m.id === id);
                return mem && getMemberVipPackageStatus(mem, item.service_id).eligible;
            });

            if (cur.length === 0) {
                // Auto-pick target member if eligible, else first eligible selected VIP member
                const preferred = item.vip_target_member || selectedVipClaimMember || "";
                const prefObj = preferred
                    ? selectedObjs.find(m => String(m.name || "").toLowerCase() === String(preferred).toLowerCase() && getMemberVipPackageStatus(m, item.service_id).eligible)
                    : null;
                const firstEligible = prefObj || selectedObjs.find(m => getMemberVipPackageStatus(m, item.service_id).eligible);
                if (firstEligible) {
                    cur = [firstEligible.id];
                }
            }
            item.assigned_member_ids = cur;
            item.qty = cur.length;
            item.vip_target_member = cur.map(id => {
                const m = selectedObjs.find(x => x.id === id);
                return m ? m.name : "";
            }).filter(Boolean).join(", ");
            modified = true;
        } else {
            if (cur.length === 0) {
                cur = [selectedObjs[0].id];
            }
            item.assigned_member_ids = cur;
            if (selectedObjs.length >= 2) {
                item.qty = cur.length;
            }
            modified = true;
        }
    });

    if (modified) saveCartState();
}

function getUnassignedSelectedMembers() {
    const selectedObjs = getSelectedMembersObjects();
    if (selectedObjs.length <= 1) return [];
    const assignedSet = new Set();
    cart.forEach(item => {
        (Array.isArray(item.assigned_member_ids) ? item.assigned_member_ids : []).forEach(id => assignedSet.add(id));
    });
    return selectedObjs.filter(m => !assignedSet.has(m.id));
}

// Smart Auto-Focus: picks unassigned member first for Cart Search Bar
function getEffectiveCartTargetMemberIds() {
    const selectedObjs = getSelectedMembersObjects();
    if (selectedObjs.length === 0) return [];
    if (selectedObjs.length === 1) return [selectedObjs[0].id];

    if (cartSearchTargetMode === "ALL") {
        return selectedObjs.map(m => m.id);
    }
    if (cartSearchTargetMode && selectedObjs.some(m => m.id === cartSearchTargetMode)) {
        return [cartSearchTargetMode];
    }
    const unassigned = getUnassignedSelectedMembers();
    if (unassigned.length > 0) {
        cartSearchTargetMode = unassigned[0].id;
        return [unassigned[0].id];
    }
    cartSearchTargetMode = selectedObjs[0].id;
    return [selectedObjs[0].id];
}

function setCartSearchTarget(mode) {
    cartSearchTargetMode = mode;
    renderSmartCartTargetBars();
    if (document.getElementById("cartSearchOverlay")?.classList.contains("active")) {
        handleOverlayCartSearchInput();
    }
    renderCartRecommendations();
}

function renderSmartCartTargetBars() {
    const endBar = document.getElementById("cartEndTargetMemberBar");
    const ovBar = document.getElementById("overlayTargetMemberBar");
    const selectedObjs = getSelectedMembersObjects();

    if (selectedObjs.length < 2) {
        if (endBar) endBar.style.display = "none";
        if (ovBar) ovBar.style.display = "none";
        return;
    }

    const activeTargets = getEffectiveCartTargetMemberIds();
    const isAll = (cartSearchTargetMode === "ALL");

    const buildChipsHtml = (chipClass) => {
        const memChips = selectedObjs.map(m => {
            const active = !isAll && activeTargets.length === 1 && activeTargets[0] === m.id;
            const safeId = escapeHtml(m.id).replace(/'/g, "\\'");
            const vipTag = isMemberEligibleForVipRate(m) ? " 👑" : "";
            const firstName = String(m.name || "Member").split(" ")[0];
            return `<button type="button" class="${chipClass} ${active ? "active" : ""}" onclick="event.stopPropagation(); setCartSearchTarget('${safeId}')">${active ? "✓ " : ""}${escapeHtml(firstName)}${vipTag}</button>`;
        }).join("");
        const allChip = `<button type="button" class="${chipClass} ${isAll ? "active" : ""}" onclick="event.stopPropagation(); setCartSearchTarget('ALL')">${isAll ? "✓ " : ""}All (${selectedObjs.length})</button>`;
        return memChips + allChip;
    };

    if (endBar) {
        endBar.style.display = "block";
        endBar.innerHTML = `<span class="cart-target-label"><i class="fas fa-user-tag"></i> Adding Test For:</span><div class="cart-target-chips">${buildChipsHtml("ct-chip")}</div>`;
    }
    if (ovBar) {
        ovBar.style.display = "block";
        ovBar.innerHTML = `<div class="cso-target-inner"><span style="font-size:11px; font-weight:800; color:#1e3a8a;"><i class="fas fa-user-tag"></i> Add Test For:</span>${buildChipsHtml("cso-target-chip")}</div>`;
    }
}

function applySelectedMembersPricing(triggerUiRefresh = true) {
    const selectedList = getSelectedMembersObjects();
    const isAccountVip = (userPlanStatus === "vip" || userPlanStatus === "pending");

    if (selectedList.length === 0) {
        isBookingForOtherPatient = false;
    } else if (isAccountVip) {
        const anyVipSelected = selectedList.some(m => isBookingMemberVipLocked(m));
        isBookingForOtherPatient = !anyVipSelected;
    } else {
        isBookingForOtherPatient = false;
    }

    bookingData.isVip = isCurrentOrderVipEligible();
    const primarySel = selectedList[0];
    if (primarySel) {
        bookingData.name = selectedList.map(m => m.name).join(", ");
        bookingData.dob = primarySel.dob || "";
        bookingData.age = primarySel.age !== undefined && primarySel.age !== "" ? primarySel.age : calcAgeFromDob(primarySel.dob || "");
        bookingData.age_display = formatMemberAgeDisplay(primarySel);
        bookingData.gender = primarySel.gender || "";
        bookingData.bookedForOther = isBookingForOtherPatient || (accountHolderName && primarySel.name.toLowerCase() !== accountHolderName.toLowerCase());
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
        const summary = getCartItemPricingSummary(item);
        const avgUnit = summary.qty > 0 ? formatPrice(summary.lineTotal / summary.qty) : Number(item.price || 0);
        if (Number(item.price) !== Number(avgUnit)) {
            item.price = avgUnit;
            changed = true;
        }
    });

    if (changed || forceUiUpdate) {
        saveCartState();
        updateCartUI();
        if (currentView === "cart" && cart.length > 0) {
            renderSmartCartTargetBars();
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
// 9. PARSE LABS FROM SERVICES SHEET COLUMN R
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
    const cachedPlan = localStorage.getItem("bhavya_plan_cache");

    function checkUrlAndRender() {
        const urlParams = new URLSearchParams(window.location.search);
        const searchParam = urlParams.get("search");
        const viewParam = urlParams.get("view");
        const chipParam = String(urlParams.get("chip") || "").toLowerCase().trim();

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
                try { localStorage.setItem("bhavya_services_cache", JSON.stringify(allServices)); } catch (e) {}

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
                    renderSmartCartTargetBars();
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

function handleBannerDisplay() {
    applyCampModeState();

    const isPendingVip = (userPlanStatus === "pending");
    const banner = document.getElementById("pendingWarningBanner");
    if (banner) banner.style.display = (isPendingVip && currentView === "booking") ? "block" : "none";

    const campActive = isCampBookingMode && campConfig && campConfig.active;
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
                btnsHtml += `<button class="vip-claim-btn" style="background:var(--warning); color:#0f172a;" onclick="claimVipPackage('VIP-FREE-001')">
                    <i class="fas fa-vials"></i> Claim Blood Package (${vipBloodRemaining} left)
                </button>`;
            }
            if (showEcgPft) {
                btnsHtml += `<button class="vip-claim-btn" style="background:#38bdf8; color:#0f172a;" onclick="claimVipPackage('VIP-FREE-002')">
                    <i class="fas fa-heartbeat"></i> Claim ECG + PFT + 50+ BCA (${vipEcgPftRemaining} left)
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
// 10. HEALTH CHIPS, CATEGORIES & CATALOG SEARCH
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

    const isPkgType = (s) => {
        const t = String(s.service_type || "").toLowerCase().trim();
        return t === "profile" || t === "package" || t === "discount_profile";
    };

    const ranked = (typeof window.bhavyaSmartSearch === "function")
        ? window.bhavyaSmartSearch(allServices, query)
        : allServices.filter(s => !isVipFreePackage(s.service_id) && !isSurpriseItem(s) && String(s.service_name || "").toLowerCase().startsWith(query));

    const matchingTests = ranked.filter(s => !isPkgType(s)).slice(0, 6);
    const matchingPackages = ranked.filter(s => isPkgType(s)).slice(0, 5);

    if (matchingTests.length === 0 && matchingPackages.length === 0) {
        suggestBox.innerHTML = `<div style="padding:14px; text-align:center; color:#64748b; font-size:13px; font-weight:600;">No matching tests or packages starting with "${escapeHtml(query)}".</div>`;
        suggestBox.style.display = "block";
        filterServices();
        return;
    }

    const isVip = (userPlanStatus === "vip" || userPlanStatus === "pending") && currentVipEntitlements.discount_enabled !== false;

    const renderRow = (m, isPkg) => {
        const priceToShow = getEffectiveItemPrice(m, false);
        const basicP = formatPrice(m.basic_price || m.service_price);
        const mrpToShow = formatPrice(m.service_price);
        const saved = Math.max(0, Math.round(mrpToShow - priceToShow));
        const sId = String(m.service_id).replace(/'/g, "\\'");
        const safeName = formatText(m.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const safeType = String(m.service_type || "").replace(/'/g, "\\'");
        const badge = isPkg ? `<span style="background:#e0f2fe;color:#0284c7;font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:5px;margin-left:5px;">PACKAGE</span>` : "";

        const cartItem = cart.find(c => String(c.service_id) === String(m.service_id));
        const actionHtml = cartItem
            ? `<div class="suggest-qty" onclick="event.stopPropagation()">
                <button type="button" onclick="event.stopPropagation(); updateQty('${sId}', -1, ${priceToShow}, '${safeName}', '${safeType}'); handleAutoSuggest();">−</button>
                <span>${cartItem.qty}</span>
                <button type="button" onclick="event.stopPropagation(); updateQty('${sId}', 1, ${priceToShow}, '${safeName}', '${safeType}'); handleAutoSuggest();">+</button>
               </div>`
            : `<button type="button" class="suggest-add-btn" onclick="event.stopPropagation(); updateQty('${sId}', 1, ${priceToShow}, '${safeName}', '${safeType}'); handleAutoSuggest();">ADD +</button>`;

        const vipCompNote = (isVip && priceToShow < basicP)
            ? ` <span style="font-size:10px; color:#92400e; background:#fef3c7; padding:1px 6px; border-radius:4px; font-weight:800;">Basic: <del>₹${basicP}</del></span>`
            : "";

        return `<div class="suggest-row">
                    <div class="suggest-left" onclick="selectSuggested('${safeName}')">
                        <span class="suggest-name">${escapeHtml(formatText(m.service_name))}${badge}</span>
                        <span class="suggest-price">₹${priceToShow}</span>${vipCompNote}
                        ${saved > 0 ? `<div style="font-size:10.5px; color:#059669; font-weight:700;">Save ₹${saved} • <del style="color:#94a3b8;">MRP ₹${mrpToShow}</del></div>` : ""}
                    </div>
                    ${actionHtml}
                </div>`;
    };

    let html = "";
    if (matchingTests.length > 0) {
        html += `<div style="padding:7px 14px; background:#f8fafc; font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase;">🧪 Matching Tests</div>`;
        matchingTests.forEach(m => { html += renderRow(m, false); });
    }
    if (matchingPackages.length > 0) {
        html += `<div style="padding:7px 14px; background:#eff6ff; font-size:11px; font-weight:800; color:#2563eb; text-transform:uppercase;">📦 Matching Packages</div>`;
        matchingPackages.forEach(m => { html += renderRow(m, true); });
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
// 11. SMART TOP-SCREEN SEARCH OVERLAY (MEMBER-TARGET AWARE)
// =======================================================
function handleOverlayCartSearchInput() {
    const input = document.getElementById("overlayCartSearchInput");
    const box = document.getElementById("overlayCartSearchResults");
    if (!input || !box) return;

    renderSmartCartTargetBars();

    const query = input.value.toLowerCase().trim();
    const pool = allServices.filter(s => !isVipFreePackage(s.service_id) && !isSurpriseItem(s));
    if (pool.length === 0) {
        box.innerHTML = `<div style="padding:18px; text-align:center; color:#64748b; font-size:13px; font-weight:600;">Loading tests &amp; packages...</div>`;
        return;
    }

    const isPkgType = (s) => {
        const t = String(s.service_type || "").toLowerCase().trim();
        return t === "profile" || t === "package" || t === "discount_profile";
    };

    const targetIds = getEffectiveCartTargetMemberIds();
    const targetSingleMem = targetIds.length === 1 ? savedMembers.find(m => m.id === targetIds[0]) : null;
    const targetIsVip = targetSingleMem ? isMemberEligibleForVipRate(targetSingleMem) : isCurrentOrderVipEligible();

    const renderRow = (m, isPkg, includesTag = false) => {
        const basicP = formatPrice(m.basic_price || m.service_price);
        const priceToShow = targetSingleMem ? getPriceForSpecificMember(m, targetSingleMem) : getEffectiveItemPrice(m, true);
        const mrpToShow = formatPrice(m.service_price);
        const saved = Math.max(0, Math.round(mrpToShow - priceToShow));
        const sId = String(m.service_id).replace(/'/g, "\\'");
        const safeName = formatText(m.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const safeType = String(m.service_type || "").replace(/'/g, "\\'");
        const badge = isPkg
            ? `<span style="background:#e0f2fe;color:#0284c7;font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:5px;margin-left:5px;">PACKAGE</span>`
            : "";
        const incNote = (isPkg && includesTag)
            ? `<div style="font-size:10.5px;color:#059669;font-weight:700;margin-top:2px;"><i class="fas fa-check-circle"></i> Includes this test</div>`
            : "";

        const cartItem = cart.find(c => String(c.service_id) === String(m.service_id));
        const alreadyAssignedToAllTargets = !!(cartItem && targetIds.length > 0 && targetIds.every(tid => (cartItem.assigned_member_ids || []).includes(tid)));

        const actionHtml = alreadyAssignedToAllTargets
            ? `<button type="button" class="suggest-add-btn" style="background:#dcfce7; color:#166534; border-color:#86efac;" onclick="event.stopPropagation(); closeCartTopSearchOverlay();">✓ Added</button>`
            : `<button type="button" class="suggest-add-btn" onclick="event.stopPropagation(); addFromOverlayAndReturnToCart('${sId}', ${priceToShow}, '${safeName}', '${safeType}');">ADD +</button>`;

        const vipCompNote = (targetIsVip && priceToShow < basicP)
            ? ` <span style="font-size:10px; color:#92400e; background:#fef3c7; padding:1px 6px; border-radius:4px; font-weight:800;">Basic: <del>₹${basicP}</del></span>`
            : "";

        return `<div class="suggest-row">
                    <div class="suggest-left" onclick="openServiceDetailsById('${sId}')">
                        <span class="suggest-name">${escapeHtml(formatText(m.service_name))}${badge}</span>
                        <span class="suggest-price">₹${priceToShow}</span>${vipCompNote}
                        ${saved > 0 ? `<div style="font-size:10.5px; color:#059669; font-weight:700;">Save ₹${saved} • <del style="color:#94a3b8;">MRP ₹${mrpToShow}</del></div>` : ""}
                        ${incNote}
                    </div>
                    ${actionHtml}
                </div>`;
    };

    let html = "";
    if (query.length === 0) {
        const popularKeys = ["cbc", "thyroid", "hba1c", "vitamin d", "lipid", "full body"];
        const popular = [];
        popularKeys.forEach(k => {
            const found = pool.find(s => !popular.includes(s) && String(s.service_name || "").toLowerCase().startsWith(k));
            if (found) popular.push(found);
        });
        const list = (popular.length > 0 ? popular : pool).slice(0, 8);
        html += `<div style="padding:9px 14px; background:#f8fafc; font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase;">🔥 Popular Tests &amp; Packages — Tap ADD +</div>`;
        list.forEach(m => { html += renderRow(m, isPkgType(m), false); });
    } else {
        const ranked = (typeof window.bhavyaSmartSearch === "function")
            ? window.bhavyaSmartSearch(pool, query)
            : pool.filter(s => String(s.service_name || "").toLowerCase().includes(query));

        const matchingTests = ranked.filter(s => !isPkgType(s)).slice(0, 7);
        const pkgMap = new Map();
        ranked.filter(s => isPkgType(s)).forEach(pkg => {
            pkgMap.set(String(pkg.service_id), { pkg, includesTag: false });
        });

        if (query.length >= 2) {
            const qWordRegex = new RegExp(`(?:^|[\\s,(\\/\\-+])${escapeRegex(query)}`, "i");
            pool.forEach(s => {
                if (!isPkgType(s)) return;
                const pid = String(s.service_id);
                const descBlob = `${String(s.description || "").replace(/<[^>]+>/g, " ")} ${String(s.second_name || "")}`.toLowerCase();
                if (qWordRegex.test(descBlob)) {
                    if (pkgMap.has(pid)) pkgMap.get(pid).includesTag = true;
                    else pkgMap.set(pid, { pkg: s, includesTag: true });
                }
            });
        }

        const matchingPackages = Array.from(pkgMap.values()).slice(0, 5);

        if (matchingTests.length === 0 && matchingPackages.length === 0) {
            box.innerHTML = `<div style="padding:18px; text-align:center; color:#64748b; font-size:13px; font-weight:600;">No matching tests or packages for "${escapeHtml(query)}".</div>`;
            return;
        }

        if (matchingTests.length > 0) {
            html += `<div style="padding:8px 14px; background:#f8fafc; font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase;">🧪 Matching Tests</div>`;
            matchingTests.forEach(m => { html += renderRow(m, false, false); });
        }
        if (matchingPackages.length > 0) {
            html += `<div style="padding:8px 14px; background:#eff6ff; font-size:11px; font-weight:800; color:#2563eb; text-transform:uppercase;">📦 Related Packages</div>`;
            matchingPackages.forEach(x => { html += renderRow(x.pkg, true, x.includesTag); });
        }
    }

    box.innerHTML = html;
}

window.addFromOverlayAndReturnToCart = function (sId, price, name, type) {
    const targets = getEffectiveCartTargetMemberIds();
    updateQty(sId, 1, price, name, type, targets);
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
// 12. RENDER CATALOG SERVICES (MOBILE-CLEAN + VIP VS BASIC)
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

    const campActive = isCampBookingMode && campConfig && campConfig.active;
    if (campActive && !searchQuery) {
        filtered = [...filtered].sort((a, b) => (getCampRate(b) > 0 ? 1 : 0) - (getCampRate(a) > 0 ? 1 : 0));
    }

    if (filtered.length === 0) {
        container.innerHTML = "<div style='text-align:center; padding:40px; grid-column:1/-1;'><i class='fas fa-search' style='font-size:28px; color:#cbd5e1; margin-bottom:12px;'></i><br><span style='color:var(--text-muted); font-weight:600;'>No tests or packages found.</span></div>";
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
        const cartItem = cart.find(item => String(item.service_id) === String(service.service_id));
        const inCart = !!cartItem;
        const currentQty = cartItem ? cartItem.qty : 0;

        const cleanName = formatText(service.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const cleanType = String(service.service_type || "").replace(/'/g, "\\'");
        const cleanCat = formatText(service.service_category);

        let actionBtnHtml = inCart
            ? `<div class="qty-control"><button onclick="updateQty('${s_id}', -1, ${applicablePrice}, '${cleanName}', '${cleanType}')"><i class="fas fa-minus"></i></button><span class="qty-text">${currentQty}</span><button onclick="updateQty('${s_id}', 1, ${applicablePrice}, '${cleanName}', '${cleanType}')"><i class="fas fa-plus"></i></button></div>`
            : `<button class="add-to-cart-btn" onclick="updateQty('${s_id}', 1, ${applicablePrice}, '${cleanName}', '${cleanType}')">ADD +</button>`;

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

        let infoIconHtml = "";
        if (descText !== "") {
            infoIconHtml = isPackageOrProfile
                ? `<i class="fas fa-info-circle" onclick="openModal('${s_id}')" style="color:#3b82f6; cursor:pointer; margin-left:7px; font-size:15px;"></i>`
                : `<i class="fas fa-info-circle" onclick="showTestInfo('${s_id}')" style="color:#3b82f6; cursor:pointer; margin-left:7px; font-size:15px;"></i>`;
        }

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
// 13. CART ITEM QUANTITY, OPTION 1 ASSIGNMENT & VIP LOCK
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

function updateQty(id, change, price, name, type, explicitTargetMemberIds = null) {
    id = String(id);
    const upId = id.toUpperCase();

    if (isVipFreePackage(upId) && change > 0) {
        const eligible = getRemainingEligibleMembers(upId);
        const existingItem = cart.find(item => String(item.service_id).toUpperCase() === upId);
        const currentInCart = existingItem ? Number(existingItem.qty || 1) : 0;

        if (eligible.length === 0) {
            showMsg("This complimentary package is not available or all covered VIP members have already claimed it.", "Not Available");
            return;
        }
        if (currentInCart + change > eligible.length) {
            showMsg(`Only ${eligible.length} eligible VIP member(s) remaining for this complimentary package.`, "Member Limit Reached");
            return;
        }
    }

    const targets = Array.isArray(explicitTargetMemberIds) && explicitTargetMemberIds.length > 0
        ? explicitTargetMemberIds
        : getEffectiveCartTargetMemberIds();

    let index = cart.findIndex(item => String(item.service_id) === id);
    if (index > -1) {
        if (change > 0 && Array.isArray(explicitTargetMemberIds) && explicitTargetMemberIds.length > 0 && !isVipFreePackage(upId)) {
            // Smart Cart Add for another member: merge target member into existing item's chips
            const existingAssigned = Array.isArray(cart[index].assigned_member_ids) ? [...cart[index].assigned_member_ids] : [];
            explicitTargetMemberIds.forEach(tid => {
                if (!existingAssigned.includes(tid)) existingAssigned.push(tid);
            });
            cart[index].assigned_member_ids = existingAssigned;
            cart[index].qty = Math.max(1, existingAssigned.length);
            showToast("Updated member assignment in cart!", "success");
        } else {
            cart[index].qty += change;
            if (cart[index].qty <= 0) cart.splice(index, 1);
        }
    } else if (change > 0) {
        const svcObj = findCatalogServiceById(id);
        const campP = svcObj ? getCampRate(svcObj) : 0;
        const effectivePrice = svcObj ? getEffectiveItemPrice(svcObj, currentView === "cart") : price;
        const defaultLabCost = upId === "VIP-FREE-001" ? VIP_BLOOD_B2B_COST : 0;

        const initialAssigned = (targets.length > 0) ? [...targets] : [];
        const initialQty = initialAssigned.length > 0 ? initialAssigned.length : 1;

        cart.push({
            service_id: id,
            service_name: name,
            price: effectivePrice,
            mrp_price: svcObj ? formatPrice(svcObj.service_price) : effectivePrice,
            basic_price: svcObj ? formatPrice(svcObj.basic_price || svcObj.service_price) : effectivePrice,
            vip_price: svcObj ? formatPrice(svcObj.vip_price || svcObj.basic_price || effectivePrice) : effectivePrice,
            camp_price: campP,
            is_camp_item: !!(isCampBookingMode && campConfig.active && campP > 0),
            vip_target_member: isVipFreePackage(upId) ? selectedVipClaimMember : "",
            assigned_member_ids: initialAssigned,
            qty: initialQty,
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
            renderSmartCartTargetBars();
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
    let totalItems = 0;
    let totalPrice = 0;

    cart.forEach(item => {
        const s = getCartItemPricingSummary(item);
        totalItems += Math.max(1, s.qty || Number(item.qty || 1));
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
}

async function initCartCheckout5Step() {
    autoAssignGroupLabs();
    ensureAddMoreAboveSelectedPackages();
    renderSmartCartTargetBars();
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
    validateCheckout();
}

async function syncLoggedInAccordionState() {
    if (db) {
        try {
            const authUser = await getAuthUser();
            if (authUser) {
                localStorage.setItem("bhavya_uid", authUser.uid);
                localStorage.setItem("bhavya_cart_owner_uid", authUser.uid);
                const doc = await db.collection("patients").doc(authUser.uid).get();
                if (doc.exists) {
                    const data = doc.data();
                    localStorage.setItem("bhavya_profile_cache", JSON.stringify(data));
                    currentVipEntitlements = getParsedVipEntitlements(data);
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

    selectedMemberIds = selectedMemberIds.filter(id => savedMembers.some(m => m.id === id));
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
    renderSmartCartTargetBars();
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

        // Bind current guest cart to this logged-in patient (or wipe if belonged to a different UID)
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

        // Send Admin Alert Email on Cart Login / New Patient Registration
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
        step1PrefsCompleted = true;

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
// 16. STEP 2: MULTIPLE MEMBER SELECT + DUAL DOB/AGE + VIP LOCK
// =======================================================
function renderSavedMembersList() {
    const container = document.getElementById("savedMembersListContainer");
    const noteEl = document.getElementById("vipPricingStatusNote");
    const countBadge = document.getElementById("selectedMembersCountBadge");
    if (!container) return;

    selectedMemberIds = selectedMemberIds.filter(id => savedMembers.some(m => m.id === id));
    if (savedMembers.length > 0 && selectedMemberIds.length === 0) {
        selectedMemberIds = [savedMembers[0].id];
    }

    if (countBadge) {
        countBadge.innerText = `${selectedMemberIds.length} Selected`;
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
        const isSel = selectedMemberIds.includes(m.id);
        const ageLabel = formatMemberAgeDisplay(m);
        const subMeta = [ageLabel, m.gender || ""].filter(Boolean).join(" • ") || "Complete DOB / Age & Gender";
        const isLockedVip = isBookingMemberVipLocked(m);
        const needsLegacyDob = isLockedVip && (!hasValidMemberAge(m) || !m.gender);

        const badgeHtml = isLockedVip
            ? `<span style="background:#fef3c7; color:#b45309; border:1px solid #fde68a; font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px;"><i class="fas fa-crown"></i> VIP Member</span>`
            : (isAccountVip
                ? `<span style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px;">Basic Rate</span>`
                : "");

        const safeId = escapeHtml(m.id).replace(/'/g, "\\'");

        let rightBtnHtml = "";
        if (isLockedVip && !needsLegacyDob) {
            rightBtnHtml = `<span title="Locked VIP Member. Use Patient Dashboard → Request Edit for corrections." style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:5px 9px; border-radius:8px; font-size:10.5px; font-weight:800; display:inline-flex; align-items:center; gap:4px; flex-shrink:0;">
                <i class="fas fa-lock" style="color:#d97706;"></i> VIP Locked
            </span>`;
        } else if (needsLegacyDob) {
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
                    <span class="saved-check-box">${isSel ? "✓" : ""}</span>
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
        const selectedObjs = getSelectedMembersObjects();
        const vipSelCount = selectedObjs.filter(m => isMemberEligibleForVipRate(m)).length;
        const basicSelCount = selectedObjs.length - vipSelCount;

        if (isAccountVip) {
            if (!currentVipEntitlements.discount_enabled) {
                noteEl.style.display = "block";
                noteEl.style.background = "#f8fafc";
                noteEl.style.border = "1px solid #cbd5e1";
                noteEl.style.color = "#475569";
                noteEl.innerHTML = `<i class="fas fa-info-circle"></i> Standard test rates apply for this booking.`;
            } else if (vipSelCount > 0 && basicSelCount > 0) {
                noteEl.style.display = "block";
                noteEl.style.background = "#eff6ff";
                noteEl.style.border = "1px solid #bfdbfe";
                noteEl.style.color = "#1e40af";
                noteEl.innerHTML = `<i class="fas fa-layer-group"></i> Mixed Selection: <b>VIP Members</b> get VIP Rates &amp; <b>Basic Members</b> get Basic Rates automatically per assigned test below!`;
            } else if (vipSelCount === 0) {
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

    const alreadySelected = selectedMemberIds.includes(memberId);
    if (alreadySelected) {
        if (selectedMemberIds.length === 1) {
            showToast("At least 1 patient member must remain selected.", "error");
            return;
        }
        selectedMemberIds = selectedMemberIds.filter(id => id !== memberId);
        if (cartSearchTargetMode === memberId) cartSearchTargetMode = "";
    } else {
        selectedMemberIds.push(memberId);
        // Smart auto-focus search target to the newly added member
        cartSearchTargetMode = memberId;
    }

    applySelectedMembersPricing(true);
    renderSavedMembersList();
    renderSmartCartTargetBars();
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

            if (nInp) { nInp.value = ""; nInp.readOnly = false; nInp.style.background = ""; }
            if (dInp) dInp.value = "";
            if (gInp) gInp.value = "";
            if (yInp) yInp.value = "";
            if (mInp) mInp.value = "";
            if (dayInp) dayInp.value = "";
            if (typeof switchMemberAgeInputMode === "function") switchMemberAgeInputMode("dob");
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
    } else if (hasValidMemberAge(member)) {
        if (dInp) dInp.value = "";
        if (yInp) yInp.value = member.age_years ?? member.age ?? "";
        if (mInp) mInp.value = member.age_months ?? "";
        if (dayInp) dayInp.value = member.age_days ?? "";
        if (typeof switchMemberAgeInputMode === "function") switchMemberAgeInputMode("age");
    } else {
        if (dInp) dInp.value = "";
        if (typeof switchMemberAgeInputMode === "function") switchMemberAgeInputMode("dob");
    }

    if (form) form.scrollIntoView({ behavior: "smooth", block: "nearest" });
};

async function saveNewFamilyMember() {
    const nInp = document.getElementById("newMemberName");
    let name = String(nInp?.value || "").trim();
    const ageMode = document.getElementById("newMemberAgeMode")?.value || "dob";
    const gender = String(document.getElementById("newMemberGender")?.value || "").trim();

    if (!name || !gender) {
        return showMsg("Please enter Member Full Name and select Gender.", "Incomplete Member Details");
    }

    let dob = "";
    let ageYears = 0;
    let ageMonths = 0;
    let ageDays = 0;
    let ageDisplay = "";

    if (ageMode === "dob") {
        const dobInp = document.getElementById("newMemberDob");
        const daySel = document.getElementById("newMemberDobDay");
        const monthSel = document.getElementById("newMemberDobMonth");
        const yearSel = document.getElementById("newMemberDobYear");

        dob = String(dobInp?.value || "").trim();
        if (!dob && daySel && monthSel && yearSel && daySel.value && monthSel.value && yearSel.value) {
            dob = `${yearSel.value}-${monthSel.value}-${daySel.value}`;
            if (dobInp) dobInp.value = dob;
        }
        const det = getDetailedAgeFromDob(dob);
        if (!det) {
            return showMsg("Please select a valid Date of Birth (or switch to 'Enter Age Directly').", "Invalid Date of Birth");
        }
        ageYears = det.years;
        ageMonths = det.months;
        ageDays = det.days;
        ageDisplay = det.label;
    } else {
        ageYears = Math.max(0, parseInt(document.getElementById("newMemberAgeYears")?.value || "0", 10) || 0);
        ageMonths = Math.max(0, parseInt(document.getElementById("newMemberAgeMonths")?.value || "0", 10) || 0);
        ageDays = Math.max(0, parseInt(document.getElementById("newMemberAgeDays")?.value || "0", 10) || 0);

        if (ageYears > 120 || ageMonths > 11 || ageDays > 30 || (ageYears === 0 && ageMonths === 0 && ageDays === 0)) {
            return showMsg("Please enter a valid Age (Years 0–120, Months 0–11, or Days 1–30 for infants under 1 month).", "Invalid Age");
        }
        ageDisplay = (ageYears === 0 && ageMonths === 0)
            ? `${ageDays} ${ageDays === 1 ? "Day" : "Days"}`
            : `${ageYears} ${ageYears === 1 ? "Yr" : "Yrs"} ${ageMonths} ${ageMonths === 1 ? "Mo" : "Mos"}`;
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

    if (existingIdx > -1) {
        savedMembers[existingIdx] = memberObj;
    } else {
        savedMembers.push(memberObj);
    }

    if (!selectedMemberIds.includes(memberId)) {
        selectedMemberIds.push(memberId);
        cartSearchTargetMode = memberId;
    }
    applySelectedMembersPricing(true);

    const authUser = await getAuthUser();
    if (db && authUser) {
        const updatePayload = { saved_members: savedMembers };
        if (accountHolderName && name.toLowerCase() === accountHolderName.toLowerCase()) {
            updatePayload.dob = dob;
            updatePayload.age = ageYears;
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
    renderSmartCartTargetBars();
    renderSelectedPackagesSection();
    calculateFinalBill();
    validateCheckout();
    showToast(isEditing ? `${name} updated!` : `${name} added & selected!`, "success");
}

function confirmStep2Member() {
    const selectedList = getSelectedMembersObjects();
    if (selectedList.length === 0) {
        return showMsg("Please select or add at least 1 patient member.", "Select Member");
    }

    const incompleteMember = selectedList.find(m => !hasValidMemberAge(m) || !m.gender);

    if (incompleteMember) {
        editBookingMember(incompleteMember.id);
        return showMsg(`Please complete Age/DOB and Gender for ${incompleteMember.name} and click Update Member.`, "Age/DOB & Gender Required");
    }

    applySelectedMembersPricing(true);
    document.getElementById("accStep2").classList.add("done");

    if (selectedList.length === 1) {
        const m = selectedList[0];
        document.getElementById("accSum2").innerText = `${m.name} (${formatMemberAgeDisplay(m)}, ${m.gender})`;
    } else {
        document.getElementById("accSum2").innerText = `${selectedList.length} Members (${selectedList.map(m => m.name.split(" ")[0]).join(", ")})`;
    }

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
    if (!box) return;

    renderedLabClusters = buildSmartLabClusters();
    const campActive = isCampBookingMode && campConfig && campConfig.active;
    const activeAddr = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
    const activePin = (activeAddr && activeAddr.pincode) || document.getElementById("headerPincodeInput")?.value || bookingData.pincode || "";
    const canHomeAtPin = !campActive && (activePin.length !== 6 || isPincodeServiceable(activePin));

    const allItemsHomeCapable = renderedLabClusters.every(c => c.homeEligible);
    const isHomeSelected = canHomeAtPin && allItemsHomeCapable && (selectedFulfillmentGlobal === "home");

    let html = "";
    if (campActive) {
        html += `<div style="background:#ecfdf5; border:1px solid #6ee7b7; color:#065f46; padding:9px 12px; border-radius:10px; font-size:12px; font-weight:700; margin-bottom:10px;">
            <i class="fas fa-campground"></i> Health Camp (${escapeHtml(campConfig.area_name || "Camp")}) — Sample collected at Camp Desk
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

    if (isHomeSelected) {
        forceShowPatientAddressBox = false;
        if (patientWrap) patientWrap.style.display = "block";
        if (centreCard) centreCard.style.display = "none";
        injectChangeAddressAboveCentreCard(false);
    } else {
        if (centreCard) centreCard.style.display = "block";
        injectChangeAddressAboveCentreCard(!campActive && allItemsHomeCapable);
        if (patientWrap) patientWrap.style.display = forceShowPatientAddressBox ? "block" : "none";
        const sum3 = document.getElementById("accSum3");
        if (sum3) sum3.innerText = "Centre Visit • Main Jhajjar Road";
    }
}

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
        const lineText = addr.address_line || addr.full_address || addr.area || "";

        html += `
            <div class="saved-item-card ${isSel ? "selected" : ""}" onclick="selectSavedAddress('${safeId}')">
                <div style="display:flex; align-items:flex-start; gap:10px; min-width:0; flex:1;">
                    <span class="saved-radio-dot" style="margin-top:2px;">${isSel ? "✓" : ""}</span>
                    <div style="min-width:0;">
                        <div style="font-size:13.5px; font-weight:800; color:var(--text-main); display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            <span>${escapeHtml(addr.label || "Home")} • ${escapeHtml(addr.area || addr.city)}</span>
                            ${primaryTag}
                            ${pinBadge}
                        </div>
                        <div style="font-size:11.5px; color:var(--text-muted); font-weight:600; margin-top:2px; line-height:1.4;">
                            ${escapeHtml(lineText)}${addr.area && !lineText.includes(addr.area) ? ", " + escapeHtml(addr.area) : ""}, ${escapeHtml(addr.city)} - <b>${escapeHtml(addr.pincode)}</b>
                        </div>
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

        const campActive = isCampBookingMode && campConfig && campConfig.active;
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

    const campActive = isCampBookingMode && campConfig && campConfig.active;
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
    const campActive = isCampBookingMode && campConfig && campConfig.active;
    const isCentreMode = campActive || selectedFulfillmentGlobal === "center" || !hasNonVipEcgItemsInCart();

    if (isCentreMode) {
        bookingData.area = "Main Jhajjar Road";
        bookingData.city = "bahadurgarh";
        bookingData.pincode = "124507";
        bookingData.address = BHAVYA_CENTRE_ADDRESS;
        forceShowPatientAddressBox = false;
        document.getElementById("accStep3").classList.add("done");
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
        document.getElementById("accSum3").innerText = `${addr.label || "Home"} • ${addr.area || effPin}`;
    }

    initDefaultStep4DateSlots();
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

    renderStep4DateTimeVisibility();

    const dateInp = document.getElementById("step4DateInput");
    if (dateInp) dateInp.min = todayIso;
    if (!selectedCollectionDate) selectedCollectionDate = todayIso;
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
    validateCheckout();
}

function onStep4DateInputChange(val) {
    if (!val) return;
    selectedCollectionDate = val;
    selectedCollectionTime = "";
    updateQuickDateChipHighlight(getLocalIsoDateOffset(0), getLocalIsoDateOffset(1));
    if (typeof refreshCollectionDateVisualBar === "function") refreshCollectionDateVisualBar();
    renderStep4TimeSlots(val);
    syncLabSlotsMap();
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
    grid.innerHTML = buildTimeSlotsHtml(dateStr, selectedCollectionTime, "selectStep4TimeSlot");
}

function selectStep4TimeSlot(timeStr) {
    selectedCollectionTime = timeStr;
    document.querySelectorAll("#step4TimeSlotsGrid .slot-btn").forEach(btn => {
        btn.classList.toggle("selected", btn.innerText === timeStr);
    });
    syncLabSlotsMap();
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
    const campActive = isCampBookingMode && campConfig && campConfig.active;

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
    const campActive = isCampBookingMode && campConfig && campConfig.active;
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

    syncLabSlotsMap();
    saveCartState();

    const modal = document.getElementById("labSwitchModal");
    if (modal) modal.classList.remove("active");

    renderSelectedPackagesSection();
    showToast(`Lab updated to ${rawLabel}`, "success");
};

// =======================================================
// 20. OPTION 1: PER-TEST MEMBER CHIPS, VIP LOCK & DUPLICATES
// =======================================================
window.toggleCartItemMember = function (cartIdx, memberId) {
    const item = cart[cartIdx];
    const member = savedMembers.find(m => m.id === memberId);
    if (!item || !member) return;

    const isFreeVip = isVipFreePackage(item.service_id);
    if (isFreeVip) {
        const st = getMemberVipPackageStatus(member, item.service_id);
        if (!st.eligible) {
            showToast(`${member.name} cannot claim this VIP package (${st.reason}).`, "error");
            return;
        }
    }

    let cur = Array.isArray(item.assigned_member_ids) ? [...item.assigned_member_ids] : [];
    const exists = cur.includes(memberId);

    if (exists) {
        if (cur.length <= 1) {
            showToast("At least 1 member must stay assigned. Tap trash icon to remove this item.", "error");
            return;
        }
        cur = cur.filter(id => id !== memberId);
    } else {
        cur.push(memberId);
    }

    item.assigned_member_ids = cur;
    item.qty = cur.length;

    if (isFreeVip) {
        const selectedObjs = getSelectedMembersObjects();
        item.vip_target_member = cur.map(id => {
            const m = selectedObjs.find(x => x.id === id);
            return m ? m.name : "";
        }).filter(Boolean).join(", ");
    } else {
        const pSum = getCartItemPricingSummary(item);
        item.price = pSum.qty > 0 ? formatPrice(pSum.lineTotal / pSum.qty) : item.price;
    }

    saveCartState();
    updateCartUI();
    renderSmartCartTargetBars();
    renderSelectedPackagesSection();
    calculateFinalBill();
    validateCheckout();
};

window.unselectMemberFromWarning = function (memberId) {
    if (selectedMemberIds.length <= 1) return;
    selectedMemberIds = selectedMemberIds.filter(id => id !== memberId);
    if (cartSearchTargetMode === memberId) cartSearchTargetMode = "";
    applySelectedMembersPricing(true);
    renderSavedMembersList();
    renderSmartCartTargetBars();
    renderSelectedPackagesSection();
    calculateFinalBill();
    validateCheckout();
    showToast("Unassigned member removed from this booking.", "success");
};

window.openSearchForSpecificMember = function (memberId) {
    cartSearchTargetMode = memberId;
    if (typeof openCartTopSearchOverlay === "function") {
        openCartTopSearchOverlay();
    }
};

function detectCartDuplicatesAndOverlaps() {
    const warnings = [];
    const selectedList = getSelectedMembersObjects();
    const memberCount = Math.max(1, selectedList.length);
    const memberLabel = selectedList[0] ? selectedList[0].name : "1 Member";

    // Only check raw Qty > 1 when a single member is selected (2+ members sync Qty directly with assigned chips)
    if (memberCount === 1) {
        cart.forEach((item, idx) => {
            if (!isVipFreePackage(item.service_id) && (item.qty || 1) > 1) {
                warnings.push({
                    type: "qty",
                    index: idx,
                    targetQty: 1,
                    message: `Duplicate Selection: <b>${escapeHtml(item.service_name)}</b> is selected <b>${item.qty} times</b> for <b>${escapeHtml(memberLabel)}</b>.`,
                    btnLabel: "Set Qty to 1"
                });
            }
        });
    }

    const packagesInCart = cart.filter(c => {
        const t = String(c.service_type || "").toLowerCase().trim();
        return t === "profile" || t === "package" || t === "discount_profile";
    });

    if (packagesInCart.length > 0) {
        cart.forEach((item, idx) => {
            const t = String(item.service_type || "").toLowerCase().trim();
            if (t === "profile" || t === "package" || t === "discount_profile" || isVipFreePackage(item.service_id)) return;

            const testClean = String(item.service_name || "").replace(/^🎁\s*Surprise:\s*/i, "").toLowerCase().trim();
            const testTokens = extractKeywordsFromText(testClean);
            const itemMembers = Array.isArray(item.assigned_member_ids) ? item.assigned_member_ids : [];

            for (const pkg of packagesInCart) {
                const pkgMembers = Array.isArray(pkg.assigned_member_ids) ? pkg.assigned_member_ids : [];
                // Member-wise check: only warn if same member has BOTH the package and the single test
                const sharedMemberIds = selectedList.length > 1
                    ? itemMembers.filter(id => pkgMembers.includes(id))
                    : ["SINGLE"];

                if (sharedMemberIds.length === 0) continue;

                const livePkg = findCatalogServiceById(pkg.service_id);
                const pkgBlob = `${String(pkg.service_name || "")} ${livePkg ? (livePkg.description || "") + " " + (livePkg.second_name || "") : ""}`.toLowerCase();
                const isIncluded = (testClean.length >= 3 && pkgBlob.includes(testClean)) ||
                    (testTokens.length > 0 && testTokens.every(tok => pkgBlob.includes(tok)));

                if (isIncluded) {
                    const whoTxt = selectedList.length > 1
                        ? ` for <b>${escapeHtml(sharedMemberIds.map(id => savedMembers.find(m => m.id === id)?.name || "").filter(Boolean).join(", "))}</b>`
                        : "";
                    warnings.push({
                        type: "overlap",
                        index: idx,
                        targetQty: 0,
                        message: `Duplicate Parameter Warning: <b>${escapeHtml(item.service_name)}</b> is already covered inside <b>${escapeHtml(pkg.service_name)}</b>${whoTxt}!`,
                        btnLabel: "Remove Duplicate"
                    });
                    break;
                }
            }
        });
    }

    return warnings;
}

window.fixCartDuplicateWarning = function (type, index, targetQty = 1) {
    if (!cart[index]) return;
    if (type === "qty") {
        cart[index].qty = Math.max(1, Number(targetQty) || 1);
        showToast(`Quantity updated to ${cart[index].qty}.`, "success");
    } else {
        cart.splice(index, 1);
        showToast("Duplicate test removed.", "success");
    }
    saveCartState();
    updateCartUI();
    if (cart.length === 0) {
        showEmptyCartState();
        return;
    }
    autoAssignGroupLabs();
    ensureAddMoreAboveSelectedPackages();
    renderSmartCartTargetBars();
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
    const unassignedBox = document.getElementById("unassignedMemberWarningBox");
    if (!listContainer) return;

    const selectedObjs = getSelectedMembersObjects();
    const totalItems = cart.reduce((sum, item) => {
        const s = getCartItemPricingSummary(item);
        return sum + Math.max(1, s.qty || Number(item.qty || 1));
    }, 0);
    if (countBadge) countBadge.innerText = `${totalItems} Item${totalItems > 1 ? "s" : ""}`;

    // 1. Unassigned Member Guard Box (when 2+ members selected)
    const unassignedMembers = getUnassignedSelectedMembers();
    if (unassignedBox) {
        if (unassignedMembers.length > 0) {
            unassignedBox.style.display = "flex";
            unassignedBox.innerHTML = unassignedMembers.map(m => {
                const safeId = escapeHtml(m.id).replace(/'/g, "\\'");
                const firstName = String(m.name || "Member").split(" ")[0];
                return `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span><i class="fas fa-user-exclamation"></i> <b>${escapeHtml(m.name)}</b> has no test assigned yet. Tap their chip on a test below or add a test for them.</span>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button type="button" onclick="openSearchForSpecificMember('${safeId}')" style="background:#0056b3; color:#fff; border:none; padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;">+ Add Test for ${escapeHtml(firstName)}</button>
                        <button type="button" onclick="unselectMemberFromWarning('${safeId}')" style="background:#ffffff; color:#991b1b; border:1px solid #fca5a5; padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;">Unselect</button>
                    </div>
                </div>`;
            }).join("");
        } else {
            unassignedBox.style.display = "none";
            unassignedBox.innerHTML = "";
        }
    }

    // 2. Duplicate Test / Parameter Warning Box
    const warnings = detectCartDuplicatesAndOverlaps();
    if (warnBox) {
        if (warnings.length > 0) {
            warnBox.style.display = "flex";
            warnBox.innerHTML = warnings.map(w => `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span><i class="fas fa-exclamation-triangle" style="color:#d97706;"></i> ${w.message}</span>
                    <button type="button" onclick="fixCartDuplicateWarning('${w.type}', ${w.index}, ${w.targetQty || 1})" style="background:#d97706; color:#fff; border:none; padding:5px 10px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; white-space:nowrap;">
                        ${w.btnLabel}
                    </button>
                </div>
            `).join("");
        } else {
            warnBox.style.display = "none";
            warnBox.innerHTML = "";
        }
    }

    const campActive = isCampBookingMode && campConfig && campConfig.active;
    let html = "";

    cart.forEach((item, idx) => {
        const isFreeVip = isVipFreePackage(item.service_id);
        const pSum = getCartItemPricingSummary(item);
        const qty = pSum.qty;
        const totalItemPrice = pSum.lineTotal;
        const totalItemMrp = pSum.lineMrp;
        const totalItemBasic = pSum.lineBasic;
        const totalSaved = Math.max(0, Math.round(totalItemMrp - totalItemPrice));

        const availableLabs = getLabsForService(item);
        const hasMultipleLabs = availableLabs.length > 1 && !isVipEcgPftItem(item);
        const labDisplay = item.selected_lab_name || (availableLabs[0] && availableLabs[0].raw_label) || "Bhavya Diagnostics (NABL)";

        const changeLabBtnHtml = hasMultipleLabs
            ? `<button type="button" class="btn-change-lab" onclick="openChangeLabModal(${idx})"><i class="fas fa-exchange-alt"></i> Change Lab</button>`
            : "";

        const sId = String(item.service_id).replace(/'/g, "\\'");
        const safeName = formatText(item.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const safeType = String(item.service_type || "").replace(/'/g, "\\'");

        const discountPct = totalItemMrp > totalItemPrice
            ? Math.round(((totalItemMrp - totalItemPrice) / totalItemMrp) * 100)
            : 0;

        let rateLabel = "BASIC RATE";
        if (isFreeVip) rateLabel = "VIP FREE ₹0";
        else if (campActive && item.is_camp_item) rateLabel = "CAMP OFFER";
        else if (pSum.isMixedRates) rateLabel = "VIP + BASIC MIX";
        else if (pSum.vipCount > 0) rateLabel = "VIP MEMBER RATE";
        else if (discountPct > 0) rateLabel = `${discountPct}% OFF`;

        // Option 1: Per-Test Member Assignment Chips (Shown when 2+ members selected OR VIP Free Package)
        let memberChipsHtml = "";
        if (selectedObjs.length >= 2 || isFreeVip) {
            const assignedIds = Array.isArray(item.assigned_member_ids) ? item.assigned_member_ids : [];
            const chips = selectedObjs.map(m => {
                const isAssigned = assignedIds.includes(m.id);
                const safeMemId = escapeHtml(m.id).replace(/'/g, "\\'");
                const firstName = String(m.name || "Member").trim();

                if (isFreeVip) {
                    const elig = getMemberVipPackageStatus(m, item.service_id);
                    if (!elig.eligible) {
                        return `<button type="button" class="tm-chip locked" onclick="toggleCartItemMember(${idx}, '${safeMemId}')" title="${escapeHtml(elig.reason)}">
                            <i class="fas fa-lock" style="font-size:10px;"></i> ${escapeHtml(firstName)} <span class="tm-chip-sub">${escapeHtml(elig.reason)}</span>
                        </button>`;
                    }
                    return `<button type="button" class="tm-chip ${isAssigned ? "selected vip-chip" : ""}" onclick="toggleCartItemMember(${idx}, '${safeMemId}')">
                        ${isAssigned ? "✓" : "+"} ${escapeHtml(firstName)} <span class="tm-chip-sub">₹0 Due</span>
                    </button>`;
                } else {
                    const memRate = getPriceForSpecificMember(item, m);
                    const isMemVip = isMemberEligibleForVipRate(m) && !campActive && !isSurpriseItem(item);
                    return `<button type="button" class="tm-chip ${isAssigned ? "selected" + (isMemVip ? " vip-chip" : "") : ""}" onclick="toggleCartItemMember(${idx}, '${safeMemId}')">
                        ${isAssigned ? "✓" : "+"} ${escapeHtml(firstName)} <span class="tm-chip-sub">₹${Math.round(memRate)}${isMemVip ? " VIP" : ""}</span>
                    </button>`;
                }
            }).join("");

            const noEligibleVipWarn = (isFreeVip && assignedIds.length === 0)
                ? `<div style="margin-top:6px; font-size:11px; color:#dc2626; font-weight:800;"><i class="fas fa-ban"></i> No eligible VIP member selected for this complimentary package. Select an eligible VIP member in Step 2 or remove this item.</div>`
                : "";

            memberChipsHtml = `
                <div class="test-member-assign-box">
                    <div class="test-member-assign-label">
                        <span><i class="fas fa-user-check" style="color:var(--primary);"></i> ${isFreeVip ? "VIP Package Claimed For:" : "Test For (Tap to Select Members):"}</span>
                        <span style="color:var(--primary);">${assignedIds.length} Member${assignedIds.length === 1 ? "" : "s"}</span>
                    </div>
                    <div class="test-member-chips-row">${chips}</div>
                    ${noEligibleVipWarn}
                </div>`;
        }

        // Qty Controls: Locked to chips when VIP Free Package or 2+ members selected
        let qtyControlsHtml = "";
        if (isFreeVip || selectedObjs.length >= 2) {
            qtyControlsHtml = `<span style="font-size:11.5px; font-weight:800; color:#059669; background:#dcfce7; padding:4px 8px; border-radius:7px;">Qty: ${qty}</span>`;
        } else {
            qtyControlsHtml = `<div style="display:inline-flex; align-items:center; border:1px solid #cbd5e1; border-radius:8px; overflow:hidden; height:28px;">
                <button type="button" onclick="updateQty('${sId}', -1, ${pSum.lineTotal}, '${safeName}', '${safeType}')" style="border:none; background:#f1f5f9; width:26px; height:100%; font-weight:800; cursor:pointer;">−</button>
                <span style="padding:0 9px; font-size:12.5px; font-weight:800;">${qty}</span>
                <button type="button" onclick="updateQty('${sId}', 1, ${pSum.lineTotal}, '${safeName}', '${safeType}')" style="border:none; background:#f1f5f9; width:26px; height:100%; font-weight:800; cursor:pointer;">+</button>
               </div>`;
        }

        // VIP vs Basic Comparison Line inside Cart Card
        const vipCompareRowHtml = (!isFreeVip && !isSurpriseItem(item) && !campActive && pSum.vipDiscount > 0)
            ? `<div style="font-size:11px; color:#92400e; font-weight:800; background:#fffbeb; border:1px solid #fde68a; border-radius:7px; padding:3px 8px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:4px;">
                <span><i class="fas fa-crown" style="color:#d97706;"></i> Basic Rate: <del style="color:#64748b;">₹${Math.round(totalItemBasic)}</del></span>
                <span>VIP Saves ₹${pSum.vipDiscount} extra</span>
               </div>`
            : "";

        const discountBottomHtml = totalSaved > 0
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
                        <h4 class="sel-item-title">${escapeHtml(item.service_name)}</h4>
                        <div class="sel-lab-row">
                            <span class="sel-lab-tag">
                                <i class="fas fa-microscope"></i> ${escapeHtml(labDisplay)}
                            </span>
                            ${changeLabBtnHtml}
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:7px; flex-shrink:0;">
                        ${qtyControlsHtml}
                        <button type="button" onclick="removeCartItem(${idx})" title="Remove item" style="background:#fee2e2; color:#dc2626; border:none; width:28px; height:28px; border-radius:8px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center;">
                            <i class="fas fa-trash-alt" style="font-size:12px;"></i>
                        </button>
                    </div>
                </div>

                ${memberChipsHtml}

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
        renderSmartCartTargetBars();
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
// 21. RECOMMENDED RELATED TESTS & PACKAGES (TARGET-MEMBER AWARE)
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

    const targetIds = getEffectiveCartTargetMemberIds();
    const targetSingleMem = targetIds.length === 1 ? savedMembers.find(m => m.id === targetIds[0]) : null;
    const targetIsVip = targetSingleMem ? isMemberEligibleForVipRate(targetSingleMem) : isCurrentOrderVipEligible();

    let cardsHtml = "";
    finalRecs.forEach(({ svc, isPkg }) => {
        const basicP = formatPrice(svc.basic_price || svc.service_price);
        const priceToUse = targetSingleMem ? getPriceForSpecificMember(svc, targetSingleMem) : getEffectiveItemPrice(svc, true);
        const mrp = formatPrice(svc.service_price);
        const saved = Math.max(0, Math.round(mrp - priceToUse));
        const sId = String(svc.service_id).replace(/'/g, "\\'");
        const safeName = formatText(svc.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const safeType = String(svc.service_type || "").replace(/'/g, "\\'");
        const hasDesc = svc.description && String(svc.description).trim() !== "";

        const badgeHtml = isPkg
            ? `<span class="rec-badge" style="background:#e0f2fe; color:#0284c7;">📦 Package${svc.number_of_test ? " • " + escapeHtml(svc.number_of_test) + " Tests" : ""}</span>`
            : `<span class="rec-badge" style="background:#f1f5f9; color:#475569;">🧪 Related Test</span>`;

        const infoBtnHtml = hasDesc
            ? `<button type="button" class="rec-info-btn" onclick="openServiceDetailsById('${sId}')" title="View Details"><i class="fas fa-info"></i></button>`
            : "";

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
                    <button type="button" class="rec-add-btn" onclick="updateQty('${sId}', 1, ${priceToUse}, '${safeName}', '${safeType}', getEffectiveCartTargetMemberIds())">+ Add</button>
                </div>
            </div>`;
    });

    const targetNote = (selectedMemberIds.length >= 2 && targetSingleMem)
        ? `<span style="font-size:11px; color:var(--primary); font-weight:700;">For: ${escapeHtml(targetSingleMem.name.split(" ")[0])}</span>`
        : "";

    container.innerHTML = `
        <div class="rec-section">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <h4 style="margin:0; font-size:13.5px; font-weight:800; color:var(--text-main);"><i class="fas fa-stethoscope" style="color:var(--primary); margin-right:6px;"></i> Recommended Packages &amp; Tests</h4>
                ${targetNote}
            </div>
            <div class="rec-slider">${cardsHtml}</div>
        </div>`;
    container.style.display = "block";
}

// =======================================================
// 22. PROMO CODE, REFERRAL & PER-MEMBER BILL BREAKDOWN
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

async function applyCodeOrReferral() {
    const msg = document.getElementById("refMessage");
    if (isCampBookingMode && campConfig && campConfig.active) {
        msg.innerHTML = `<i class="fas fa-info-circle"></i> Special Camp Rates are already applied on this booking.`;
        msg.style.color = "#047857";
        return;
    }

    const input = document.getElementById("refCodeInput");
    const code = input.value.trim().toUpperCase();
    const btn = document.getElementById("applyRefBtn");
    const remBtn = document.getElementById("removeRefBtn");

    if (!code) {
        msg.innerHTML = `<i class="fas fa-exclamation-circle"></i> Please enter a coupon or referral code.`;
        msg.style.color = "var(--danger)";
        return;
    }

    btn.innerText = "Checking...";
    btn.disabled = true;

    try {
        if (!db) throw new Error("offline");

        const promoSnap = await db.collection("promo_codes").doc(code).get();
        if (promoSnap.exists) {
            const promo = promoSnap.data();
            const status = String(promo.status || "inactive").toLowerCase().trim();
            const applyOn = String(promo.apply_on || "all").toLowerCase().trim();
            const minOrder = Number(promo.min_order || 0);

            if (status !== "active" || (applyOn !== "tests" && applyOn !== "all")) {
                msg.innerHTML = `<i class="fas fa-times-circle"></i> Coupon expired or not valid on test bookings.`;
                msg.style.color = "var(--danger)";
                return;
            }
            if (finalBill.subtotal < minOrder) {
                msg.innerHTML = `<i class="fas fa-times-circle"></i> Minimum order of ₹${minOrder} required for this coupon.`;
                msg.style.color = "var(--danger)";
                return;
            }

            appliedPromo = {
                code: code,
                discount_type: String(promo.discount_type || "flat").toLowerCase(),
                discount_value: Number(promo.discount_value || 0),
                min_order: minOrder
            };
            validReferrerUid = "";
            validReferrerUserId = "";
            finalBill.refCode = "";
            finalBill.refDiscount = 0;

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

        const authUser = await getAuthUser();
        const eligibleSubtotal = getEligibleReferralAndWalletSubtotal();
        let minOrderRef = Number(appRules.min_order_for_referral || 300);
        const myCustomId = (localStorage.getItem("bhavya_user_id") || "").toUpperCase();
        const allowSelf = String(appRules.allow_self_referral || "FALSE").toUpperCase() === "TRUE";

        if (!allowSelf && myCustomId && code === myCustomId) {
            msg.innerHTML = `<i class="fas fa-times-circle"></i> You cannot use your own referral code.`;
            msg.style.color = "var(--danger)";
            return;
        }

        const refDocSnap = await db.collection("referral_codes").doc(code).get();
        if (refDocSnap.exists) {
            const refData = refDocSnap.data();
            if (!allowSelf && authUser && refData.uid === authUser.uid) {
                msg.innerHTML = `<i class="fas fa-times-circle"></i> You cannot use your own referral code.`;
                msg.style.color = "var(--danger)";
                return;
            }
            if (eligibleSubtotal < minOrderRef) {
                msg.innerHTML = `<i class="fas fa-times-circle"></i> Minimum ₹${minOrderRef} of eligible Tests/Packages required for referral discount.`;
                msg.style.color = "var(--danger)";
                return;
            }

            appliedPromo = null;
            validReferrerUid = refData.uid || "";
            validReferrerUserId = refData.user_id || code;
            finalBill.refCode = code;
            finalBill.refDiscount = Number(appRules.referral_bonus || 50);

            msg.innerHTML = `<i class="fas fa-check-circle"></i> Referral Code Applied! ₹${finalBill.refDiscount} off on eligible Tests/Packages.`;
            msg.style.color = "var(--success-dark)";
            input.readOnly = true;
            btn.style.display = "none";
            if (remBtn) remBtn.style.display = "inline-block";
            calculateFinalBill();
            return;
        }

        appliedPromo = null;
        validReferrerUid = "";
        validReferrerUserId = "";
        finalBill.refCode = "";
        finalBill.refDiscount = 0;
        msg.innerHTML = `<i class="fas fa-times-circle"></i> Coupon or Referral code not matched. Please check and try again.`;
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
    let totalUnits = 0;
    let isHomeCollection = false;
    let hasVipPackage = false;

    const campActive = isCampBookingMode && campConfig && campConfig.active;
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
        totalUnits += Math.max(1, pSum.qty || Number(item.qty || 1));

        if (item.fulfillment === "home") isHomeCollection = true;
    });

    const standardCollCharge = Number(appRules.home_collection_charge || 50);
    let collectionCharge = 0;
    let freeCollectionDiscount = 0;

    if (!campActive && isHomeCollection) {
        if (hasVipPackage) {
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

    let walletUsed = 0;
    let walletCb = document.getElementById("useWalletCb");
    if (walletCb && walletCb.checked) {
        if (campActive) {
            walletCb.checked = false;
            showMsg("Wallet balance cannot be combined with discounted Health Camp rates.", "Camp Offer Active");
        } else if (eligibleSubtotal <= 0) {
            walletCb.checked = false;
            showMsg("Add at least one Pathology Test or Health Package to use Wallet balance.", "Wallet Rule");
        } else {
            let maxAllowed = orderIsVip ? Number(appRules.vip_max_wallet_use || 200) : Number(appRules.basic_max_wallet_use || 50);
            walletUsed = Math.min(userWalletBalance, maxAllowed, eligibleSubtotal);
        }
    }

    let promoDiscount = 0;
    let promoCode = "";
    if (!campActive && appliedPromo) {
        promoCode = appliedPromo.code;
        if (appliedPromo.discount_type === "percent") {
            promoDiscount = Math.round((subtotal * appliedPromo.discount_value) / 100);
        } else {
            promoDiscount = appliedPromo.discount_value;
        }
        promoDiscount = Math.min(promoDiscount, Math.max(0, subtotal - walletUsed));
    }

    let actualRefDiscount = (!campActive && !appliedPromo) ? finalBill.refDiscount : 0;
    if (actualRefDiscount > 0) {
        if (eligibleSubtotal <= 0) actualRefDiscount = 0;
        else if ((eligibleSubtotal - walletUsed) < actualRefDiscount) {
            actualRefDiscount = Math.max(0, eligibleSubtotal - walletUsed);
        }
    }

    const extraDiscount = walletUsed + actualRefDiscount + promoDiscount;
    const totalPayable = Math.max(0, Math.round(subtotal + collectionCharge - extraDiscount));

    finalBill.subtotal = subtotal;
    finalBill.totalMrp = totalMrp;
    finalBill.totalBasic = totalBasic;
    finalBill.collectionCharge = collectionCharge;
    finalBill.mrpDiscount = mrpDiscount;
    finalBill.vipDiscount = vipMemberDiscount;
    finalBill.freeCollectionDiscount = freeCollectionDiscount;
    finalBill.walletUsed = walletUsed;
    finalBill.promoDiscount = promoDiscount;
    finalBill.promoCode = promoCode;
    finalBill.totalPayable = totalPayable;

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
        chargeUI.innerHTML = collectionCharge === 0
            ? `<span style="color:#059669; font-weight:800;">FREE</span>`
            : `₹${collectionCharge}`;
    }
    if (rowFreeColl && freeCollAmtEl) {
        if (freeCollectionDiscount > 0 && isHomeCollection) {
            rowFreeColl.style.display = "flex";
            freeCollAmtEl.innerText = freeCollectionDiscount;
        } else {
            rowFreeColl.style.display = "none";
        }
    }

    const discRow = document.getElementById("summaryDiscountRow");
    const discTxt = document.getElementById("summaryDiscountTxt");
    if (discRow && discTxt) {
        if (extraDiscount > 0) {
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
            billBox.innerHTML = `🎉 Total Savings on this order: <b>₹${totalSaved}</b>`;
        } else {
            billBox.style.display = "none";
        }
    }

    validateCheckout();
}

function validateCheckout() {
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

    const selectedList = getSelectedMembersObjects();
    const hasValidMembers = selectedList.length > 0 && selectedList.every(m => !!(m.name && m.gender && hasValidMemberAge(m)));

    // Option 1 & VIP Eligibility Guards
    const hasUnassignedMember = getUnassignedSelectedMembers().length > 0;
    const hasInvalidVipPkg = cart.some(item => isVipFreePackage(item.service_id) && (!Array.isArray(item.assigned_member_ids) || item.assigned_member_ids.length === 0));

    const campActive = isCampBookingMode && campConfig && campConfig.active;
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

    const ready = isLoggedIn && hasValidMembers && !hasUnassignedMember && !hasInvalidVipPkg && hasValidAddr && hasRegularSlot && hasVipSlot;
    btn.disabled = !ready;
    if (ready) btn.removeAttribute("disabled");
}

// =======================================================
// 23. FINALIZE BOOKING (PER-TEST MEMBER MAPPING + VIP QUOTA)
// =======================================================
function runWithTimeout(promise, ms = 3500) {
    return Promise.race([
        promise,
        new Promise((resolve) => setTimeout(resolve, ms))
    ]);
}

async function finalizeBooking() {
    const authUser = await getAuthUser();
    if (!authUser) {
        showMsg("Please complete Step 1 (Mobile Login) to confirm your booking.", "Login Required");
        setActiveAccordionStep(1);
        return;
    }

    const selectedList = getSelectedMembersObjects();
    const invalidMem = selectedList.find(m => !m.name || !m.gender || !hasValidMemberAge(m));
    if (selectedList.length === 0 || invalidMem) {
        showMsg("Please select or complete Member Details (Name, Age/DOB, Gender) in Step 2.", "Member Required");
        setActiveAccordionStep(2);
        if (invalidMem) editBookingMember(invalidMem.id);
        return;
    }

    const unassigned = getUnassignedSelectedMembers();
    if (unassigned.length > 0) {
        showMsg(`Please assign at least 1 test to ${unassigned.map(m => m.name).join(", ")} (or unselect them in Step 2).`, "Member Without Test");
        document.getElementById("selectedPackagesSection")?.scrollIntoView({ behavior: "smooth" });
        return;
    }

    const invalidVipPkg = cart.find(item => isVipFreePackage(item.service_id) && (!Array.isArray(item.assigned_member_ids) || item.assigned_member_ids.length === 0));
    if (invalidVipPkg) {
        showMsg(`No eligible VIP member is assigned to "${invalidVipPkg.service_name}". Please select an eligible VIP member or remove it from cart.`, "VIP Eligibility Required");
        return;
    }

    const campActive = isCampBookingMode && campConfig && campConfig.active;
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

    const btn = document.getElementById("confirmBtn");
    const overlay = document.getElementById("loadingOverlay");
    btn.innerText = "Processing Order...";
    btn.disabled = true;
    if (overlay) overlay.style.display = "flex";

    try {
        if (!db) throw new Error("Database offline. Please check internet and try again.");

        const primaryMember = selectedList[0];
        const joinedNames = selectedList.map(m => m.name).join(", ");
        const membersDetailPayload = selectedList.map(m => ({
            id: m.id,
            name: m.name,
            dob: m.dob || "",
            age: m.age !== undefined && m.age !== "" ? m.age : calcAgeFromDob(m.dob),
            age_display: formatMemberAgeDisplay(m),
            gender: m.gender || "",
            is_vip_member: isBookingMemberVipLocked(m)
        }));

        const orderId = (campActive ? "CMP-" : "ORD-") + Date.now().toString().slice(-6);
        const customUserId = localStorage.getItem("bhavya_user_id") || generateCustomUserId(accountHolderName || primaryMember.name, bookingData.mobile);

        const allowSelf = String(appRules.allow_self_referral || "FALSE").toUpperCase() === "TRUE";
        let appliedRefCode = finalBill.refCode || "";
        let appliedRefDiscount = Number(finalBill.refDiscount || 0);
        let refUidForCompletion = validReferrerUid || "";
        let refUserIdForCompletion = validReferrerUserId || "";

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
            const pSum = getCartItemPricingSummary(item);

            const assignedDetails = (pSum.assignedMembers.length > 0 ? pSum.assignedMembers : [primaryMember]).map(m => ({
                id: m.id,
                name: m.name,
                age_display: formatMemberAgeDisplay(m),
                gender: m.gender || "",
                rate_type: isVipFreePackage(sidUp) ? "VIP_FREE" : (isMemberEligibleForVipRate(m) ? "VIP" : "BASIC"),
                unit_price: getPriceForSpecificMember(item, m)
            }));

            if (isVipFreePackage(sidUp) && userPlanStatus === "vip") {
                const targetSet = sidUp === "VIP-FREE-002" ? claimedEcgSet : claimedBloodSet;
                assignedDetails.forEach(am => {
                    const low = String(am.name || "").trim().toLowerCase();
                    if (low && !targetSet.has(low)) {
                        targetSet.add(low);
                        if (sidUp === "VIP-FREE-002") newlyClaimedEcg.push(am.name);
                        else newlyClaimedBlood.push(am.name);
                    }
                });
            }

            const defaultLabCost = sidUp === "VIP-FREE-001" ? VIP_BLOOD_B2B_COST : 0;
            const unitAvg = pSum.qty > 0 ? formatPrice(pSum.lineTotal / pSum.qty) : Number(item.price || 0);

            return {
                ...item,
                qty: pSum.qty,
                price: unitAvg,
                line_total: pSum.lineTotal,
                assigned_member_ids: assignedDetails.map(a => a.id),
                assigned_members: assignedDetails,
                assigned_member_names: assignedDetails.map(a => a.name).join(", "),
                vip_target_member: isVipFreePackage(sidUp) ? assignedDetails.map(a => a.name).join(", ") : "",
                mrp_price: Number(item.mrp_price ?? (liveSvc ? liveSvc.service_price : unitAvg)) || 0,
                basic_price: Number(item.basic_price ?? (liveSvc ? liveSvc.basic_price : unitAvg)) || 0,
                vip_price: Number(item.vip_price ?? (liveSvc ? liveSvc.vip_price : unitAvg)) || 0,
                lab_cost: Number(item.lab_cost || (liveSvc ? liveSvc.lab_cost : 0) || defaultLabCost)
            };
        });

        const totalLabCost = enrichedCart.reduce((sum, item) => sum + ((Number(item.lab_cost) || 0) * (Number(item.qty) || 1)), 0);
        const effectivePricingTier = campActive ? "camp" : (isBookingForOtherPatient ? "basic" : userPlanStatus);
        const finalNetPayable = finalBill.totalPayable;
        const primaryAge = (primaryMember.age !== undefined && primaryMember.age !== "") ? primaryMember.age : calcAgeFromDob(primaryMember.dob);
        const primaryAgeDisp = formatMemberAgeDisplay(primaryMember);

        syncLabSlotsMap();

        const finalArea = isCentreMode ? "Main Jhajjar Road" : ((addr && addr.area) || bookingData.area || "");
        const finalCity = isCentreMode ? "bahadurgarh" : String((addr && addr.city) || bookingData.city || "Bahadurgarh").toLowerCase();
        const finalPin = isCentreMode ? "124507" : String((addr && addr.pincode) || bookingData.pincode || headerPin || "").replace(/\D/g, "");
        const finalAddress = isCentreMode
            ? BHAVYA_CENTRE_ADDRESS
            : ((addr && (addr.full_address || addr.address_line || addr.address || addr.area)) || bookingData.address || "");

        await db.collection("bookings").doc(orderId).set({
            order_id: orderId,
            uid: authUser.uid,
            user_id: customUserId,
            booking_source: campActive ? "camp" : "online",
            camp_area: campActive ? (campConfig.area_name || "") : "",
            patient_name: joinedNames,
            patient_dob: primaryMember.dob || "",
            patient_age: primaryAge,
            patient_age_display: primaryAgeDisp,
            patient_gender: primaryMember.gender,
            selected_member_id: primaryMember.id,
            selected_member_ids: selectedMemberIds,
            selected_members: membersDetailPayload,
            member_count: selectedList.length,
            booked_for_other: !!bookingData.bookedForOther,
            account_holder_name: accountHolderName || primaryMember.name,
            mobile: bookingData.mobile,
            email: bookingData.email || "",
            area: finalArea,
            city: finalCity,
            pincode: finalPin,
            address: finalAddress,
            location_lat: isCentreMode ? "" : ((addr && addr.lat) || bookingData.lat || ""),
            location_lng: isCentreMode ? "" : ((addr && addr.lng) || bookingData.lng || ""),
            map_link: isCentreMode ? "" : ((addr && addr.map_link) || bookingData.map_link || ""),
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
            wallet_used: finalBill.walletUsed,
            referral_discount: appliedRefDiscount,
            promo_code: finalBill.promoCode || "",
            promo_discount: finalBill.promoDiscount || 0,
            total_discount: (finalBill.mrpDiscount + finalBill.vipDiscount + finalBill.freeCollectionDiscount + finalBill.walletUsed + appliedRefDiscount + (finalBill.promoDiscount || 0)),
            referral_code: appliedRefCode,
            referrer_uid: refUidForCompletion,
            referrer_user_id: refUserIdForCompletion,
            referral_bonus_amount: appliedRefCode ? Number(appRules.referral_bonus || 50) : 0,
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

        if (newlyClaimedBlood.length > 0) {
            const finalBloodClaimed = [...new Set([...vipBloodClaimedBy, ...newlyClaimedBlood])];
            const remBlood = Math.max(0, vipMembersList.length - finalBloodClaimed.length);
            patientUpdateObj.vip_blood_claimed_by = finalBloodClaimed;
            patientUpdateObj.vip_blood_pkg_remaining = remBlood;
            if (remBlood === 0) {
                patientUpdateObj.vip_blood_pkg_claimed = true;
                patientUpdateObj.vip_blood_pkg_status = "completed";
                patientUpdateObj.vip_package_claimed = true;
            }
        }

        if (newlyClaimedEcg.length > 0) {
            const finalEcgClaimed = [...new Set([...vipEcgPftClaimedBy, ...newlyClaimedEcg])];
            const remEcg = Math.max(0, vipMembersList.length - finalEcgClaimed.length);
            patientUpdateObj.vip_ecg_pft_claimed_by = finalEcgClaimed;
            patientUpdateObj.vip_ecg_pft_pkg_remaining = remEcg;
            if (remEcg === 0) {
                patientUpdateObj.vip_ecg_pft_pkg_claimed = true;
                patientUpdateObj.vip_ecg_pft_pkg_status = "completed";
            }
        }

        if (finalBill.walletUsed > 0) {
            const newOwnBal = Math.max(0, userWalletBalance - finalBill.walletUsed);
            patientUpdateObj.current_wallet_balance = newOwnBal;
            patientUpdateObj.wallet_balance = newOwnBal;

            db.collection("wallet_transactions").add({
                uid: authUser.uid,
                user_id: customUserId,
                type: "debit",
                amount: finalBill.walletUsed,
                description: `Used in Booking (${orderId})`,
                reference: orderId,
                created_at: firebase.firestore.FieldValue.serverTimestamp()
            }).catch(() => {});
        }

        if (finalBill.promoCode) {
            db.collection("promo_codes").doc(finalBill.promoCode).update({
                used_count: firebase.firestore.FieldValue.increment(1)
            }).catch(() => {});
        }

        const itemsRowsHtml = enrichedCart.map(i => `
            <tr>
                <td style="padding:8px;border-bottom:1px solid #e2e8f0;">
                    <b>${escapeHtml(i.service_name)}</b> (x${i.qty || 1})<br>
                    <small style="color:#0056b3;font-weight:bold;">For: ${escapeHtml(i.assigned_member_names || joinedNames)}</small><br>
                    <small style="color:#64748b;">Lab: ${escapeHtml(i.selected_lab_name || "Bhavya Diagnostics")} (${escapeHtml(i.fulfillment || "home")})</small>
                </td>
                <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:bold;">₹${Math.round(Number(i.line_total ?? (Number(i.price || 0) * Number(i.qty || 1))))}</td>
            </tr>`).join("");

        const membersSummaryText = membersDetailPayload
            .map(m => `${m.name} (${m.age_display || (m.age + " Yrs")} / ${m.gender})`)
            .join(", ");

        const slotEmailLine = (hasRegular && hasVipEcg)
            ? `Tests: ${selectedCollectionDate} at ${selectedCollectionTime} | VIP ECG/PFT (Centre): ${vipEcgCollectionDate} at ${vipEcgCollectionTime}`
            : (hasVipEcg ? `${vipEcgCollectionDate} at ${vipEcgCollectionTime}` : `${selectedCollectionDate} at ${selectedCollectionTime}`);

        const confirmationHtml = `
            <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                <div style="background:#0056b3;color:#ffffff;padding:18px 24px;">
                    <h2 style="margin:0;font-size:20px;">Bhavya Diagnostics — Booking Confirmed</h2>
                    <p style="margin:4px 0 0;font-size:13px;opacity:0.9;">Order ID: <b>${escapeHtml(orderId)}</b></p>
                </div>
                <div style="padding:20px 24px;color:#1e293b;">
                    <p>Dear <b>${escapeHtml(joinedNames)}</b>,</p>
                    <p>Your diagnostic booking has been received and is currently <b>Pending Confirmation</b>.</p>
                    <p style="font-size:13px;line-height:1.6;background:#f8fafc;padding:12px;border-radius:8px;">
                        <b>Patient(s):</b> ${escapeHtml(membersSummaryText)}<br>
                        <b>Mobile:</b> +91 ${escapeHtml(bookingData.mobile)}<br>
                        <b>Address:</b> ${escapeHtml(finalAddress)}<br>
                        <b>Date &amp; Time:</b> ${escapeHtml(slotEmailLine)}<br>
                        <b>Payment Mode:</b> Cash / UPI on Collection Time / Centre
                    </p>
                    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:12px;">
                        <thead><tr style="background:#f1f5f9;"><th style="padding:8px;text-align:left;">Test / Package &amp; Member</th><th style="padding:8px;text-align:right;">Amount</th></tr></thead>
                        <tbody>${itemsRowsHtml}</tbody>
                    </table>
                    <p style="text-align:right;font-size:16px;margin-top:14px;"><b>Total Payable: ₹${finalNetPayable}</b></p>
                    <hr style="border:none;border-top:1px solid #e2e8f0;margin:18px 0;">
                    <p style="font-size:12px;color:#64748b;margin:0;">Bhavya Diagnostics • Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh • Helpline: 89501 12467</p>
                </div>
            </div>`;

        const backgroundTasks = [
            savePatientToFirebase(patientUpdateObj),
            sendAutoEmail({
                type: "booking",
                to: ["booking@bhavyadiagnostics.com", "contact@bhavyadiagnostics.com"],
                subject: `New Booking: ${orderId} - ${joinedNames} (₹${finalNetPayable})`,
                html: confirmationHtml
            }),
            queuePushNotification({
                uid: authUser.uid,
                mobile: bookingData.mobile,
                title: `Booking Confirmed (#${orderId})`,
                body: `Hi ${primaryMember.name}, your booking for ₹${finalNetPayable} is received.`,
                url: "/patient_dashboard/patient_dashboard.html",
                type: "booking"
            })
        ];

        if (bookingData.email && bookingData.email.includes("@")) {
            backgroundTasks.push(
                sendAutoEmail({
                    type: "booking",
                    to: bookingData.email,
                    subject: `Booking Confirmed (${orderId}) - Bhavya Diagnostics`,
                    html: confirmationHtml
                })
            );
        }

        await runWithTimeout(Promise.allSettled(backgroundTasks), 3000);

        clearCartCompletely(false);
        updateCartUI();

        if (overlay) overlay.style.display = "none";
        btn.innerText = "Confirm Booking";
        btn.disabled = false;

        document.getElementById("bsOrderId").innerText = "#" + orderId;
        document.getElementById("bsTotalAmt").innerText = finalNetPayable;

        const campWarnBox = document.getElementById("bsCampWarningBox");
        if (campWarnBox) campWarnBox.style.display = campActive ? "block" : "none";

        const pushBtn = document.getElementById("bsEnablePushBtn");
        if (pushBtn && typeof Notification !== "undefined" && Notification.permission === "granted") {
            pushBtn.style.display = "none";
        }

        document.getElementById("bookingSuccessModal").classList.add("active");
    } catch (err) {
        console.error("Booking error:", err);
        if (overlay) overlay.style.display = "none";
        showMsg("Could not complete booking: " + err.message, "Booking Error");
        btn.innerText = "Confirm Booking";
        btn.disabled = false;
    }
}

// =======================================================
// 24. MODALS, VIP CLAIM & NAVIGATION
// =======================================================
function openModal(serviceId) {
    const service = findCatalogServiceById(serviceId);
    if (!service) return;

    document.getElementById("modalTitle").innerText = formatText(service.service_name);
    let descRaw = String(service.description || "");
    let formattedDesc = "<p style='text-align:center;'>No details available.</p>";
    if (descRaw.trim() !== "") {
        let items = descRaw.split(/<br\s*\/?>|\n/i).filter(i => i.trim() !== "");
        formattedDesc = "<ul>" + items.map(i => `<li style="margin-bottom:6px; border-bottom:1px dashed #eee; padding-bottom:4px;">${escapeHtml(formatText(i.trim()))}</li>`).join("") + "</ul>";
        if (service.number_of_test) {
            formattedDesc = `<div style="background:#e0f2fe; color:#0284c7; padding:8px 12px; border-radius:8px; font-weight:bold; font-size:12px; margin-bottom:12px; display:inline-block;"><i class="fas fa-microscope"></i> Includes ${escapeHtml(service.number_of_test)} Parameters</div>` + formattedDesc;
        }
    }
    document.getElementById("modalBody").innerHTML = formattedDesc;
    document.getElementById("infoModal").classList.add("active");
}
function closeModal() { document.getElementById("infoModal").classList.remove("active"); }

window.openServiceDetailsById = function (serviceId) {
    const svc = findCatalogServiceById(serviceId);
    if (!svc) return showToast("Details not available right now.", "error");
    const t = String(svc.service_type || "").toLowerCase().trim();
    if (t === "profile" || t === "package" || t === "discount_profile") {
        openModal(serviceId);
    } else {
        showTestInfo(serviceId);
    }
};

window.showTestInfo = function (serviceId) {
    let service = findCatalogServiceById(serviceId);
    if (service && service.description && String(service.description).trim() !== "") {
        document.getElementById("testInfoTitle").innerText = formatText(service.service_name);
        document.getElementById("testInfoDesc").innerHTML = escapeHtml(String(service.description).trim()).replace(/\n/g, "<br>");
        document.getElementById("testInfoModal").style.display = "flex";
    } else {
        showToast("Details not available for this test.", "error");
    }
};

function openVipPromo() { document.getElementById("vipPromoModal").classList.add("active"); }
function closeVipPromo() { document.getElementById("vipPromoModal").classList.remove("active"); }

function goToVipPage() {
    closeVipPromo();
    window.location.href = "../vip/vip_member.html";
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

    // Auto-select this eligible VIP member in Step 2 and map their member ID
    const matchedMemberObj = savedMembers.find(m => String(m.name || "").trim().toLowerCase() === chosenMember.toLowerCase());
    const initialAssignedIds = matchedMemberObj ? [matchedMemberObj.id] : [];
    if (matchedMemberObj && !selectedMemberIds.includes(matchedMemberObj.id)) {
        selectedMemberIds.push(matchedMemberObj.id);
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
            assigned_member_ids: initialAssignedIds,
            service_type: service ? service.service_type : defaultType,
            labs: service ? (service.labs || "") : (id === "VIP-FREE-002" ? "Bhavya Diagnostics" : ""),
            lab_cost: service ? (Number(service.lab_cost) || defaultB2b) : defaultB2b
        });
    } else {
        cart[existingIdx].vip_target_member = chosenMember;
        if (matchedMemberObj) {
            const cur = Array.isArray(cart[existingIdx].assigned_member_ids) ? cart[existingIdx].assigned_member_ids : [];
            if (!cur.includes(matchedMemberObj.id)) cur.push(matchedMemberObj.id);
            cart[existingIdx].assigned_member_ids = cur;
            cart[existingIdx].qty = cur.length;
        }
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
// 25. SURPRISE SCRATCH CARD LOGIC (PACKAGES ONLY, NO SINGLE TEST)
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

    // Only show Surprise Package if cart has a Health Package/Profile (not single pathology tests alone)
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

    const campActive = isCampBookingMode && campConfig && campConfig.active;
    const activeAddr = savedAddresses.find(a => a.id === selectedAddressId) || savedAddresses[0];
    const pin = (activeAddr && activeAddr.pincode) || document.getElementById("headerPincodeInput")?.value || "";
    const canHome = !campActive && (pin.length !== 6 || isPincodeServiceable(pin)) && isSurpriseHomeEligible(surpriseService);
    const targetIds = getEffectiveCartTargetMemberIds();
    const initialIds = targetIds.length > 0 ? [targetIds[0]] : [];

    cart.push({
        service_id: "SURP-" + surpriseService.service_id,
        service_name: "🎁 Surprise: " + formatText(surpriseService.service_name),
        price: 100,
        mrp_price: Number(surpriseService.service_price || surpriseService.basic_price || 500),
        basic_price: Number(surpriseService.basic_price || surpriseService.service_price || 500),
        vip_price: 100,
        qty: 1,
        assigned_member_ids: initialIds,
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
        renderSmartCartTargetBars();
        renderSelectedPackagesSection();
        renderStep3AddressMode();
        renderStep4DateTimeVisibility();
        calculateFinalBill();
        validateCheckout();
    }, 1100);
}
