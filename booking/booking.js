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
// GLOBALS & STATE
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

// Member-Wise VIP & Saved Members / Addresses State
let vipMembersList = [];
let vipBloodClaimedBy = [];
let vipEcgPftClaimedBy = [];
let vipBloodRemaining = 0;
let vipEcgPftRemaining = 0;
let selectedVipClaimMember = "";

let savedMembersStore = [];
let selectedMemberId = "";
let savedAddressesStore = [];
let selectedAddressId = "";
let activeCheckoutStep = 1;
let loginPrefsCompleted = false;

// Slot State
let activeSlotDate = "";
let activeSlotPeriod = "morning";
let activeSlotTime = "";

let patientRealtimeUnsub = null;
let campRealtimeUnsub = null;

try {
    let stored = localStorage.getItem("bhavyaCart");
    if (stored) {
        let parsed = JSON.parse(stored);
        if (typeof parsed === "string") parsed = JSON.parse(parsed);
        if (Array.isArray(parsed)) cart = parsed.map(item => ({ ...item, qty: item.qty || 1 }));
    }
} catch (e) {
    cart = [];
}

let searchTimeout;
let baseVipPrice = 2000;
let validReferrerUid = "";
let validReferrerUserId = "";
let appliedPromo = null;

let activeHeaderPincode = localStorage.getItem("bhavya_selected_pincode") || "124507";

let bookingData = {
    name: "", dob: "", age: "", gender: "", mobile: "", email: "",
    area: "", city: "bahadurgarh", pincode: activeHeaderPincode, address: "",
    lat: "", lng: "", map_link: "", isVip: false, bookedForOther: false
};
let checkoutConfirmationResult = null;
let appRules = {};
let userWalletBalance = 0;
let finalBill = {
    subtotal: 0, totalMrp: 0, totalBasic: 0, collectionCharge: 0,
    walletUsed: 0, refDiscount: 0, promoDiscount: 0, totalPayable: 0,
    refCode: "", promoCode: ""
};
let labSlots = {};
let renderedLabClusters = [];

// =======================================================
// HEADER PINCODE CHECKER
// =======================================================
function isPincodeServiceable(pincode) {
    const cleanPin = String(pincode || "").trim().replace(/\D/g, "");
    if (cleanPin.length !== 6) return false;
    const rawPins = String(appRules.serviceable_pincodes || "124507").trim();
    if (!rawPins) return true;
    const allowedList = rawPins.split(",").map(p => p.trim()).filter(Boolean);
    if (allowedList.length === 0) return true;
    return allowedList.includes(cleanPin);
}

function updateHeaderPincodeUI(pinStr) {
    const cleanPin = String(pinStr || "124507").replace(/\D/g, "").slice(0, 6) || "124507";
    activeHeaderPincode = cleanPin;
    bookingData.pincode = cleanPin;
    try { localStorage.setItem("bhavya_selected_pincode", cleanPin); } catch (e) {}

    const valEl = document.getElementById("headerPinValText");
    const badgeEl = document.getElementById("headerPinModeBadge");
    const inputEl = document.getElementById("headerPincodeInput");
    const statusEl = document.getElementById("headerPinStatusText");
    const newAddrPinEl = document.getElementById("newAddrPin");

    if (valEl) valEl.innerText = cleanPin;
    if (inputEl && document.activeElement !== inputEl) inputEl.value = cleanPin;
    if (newAddrPinEl && !newAddrPinEl.value) newAddrPinEl.value = cleanPin;

    const campActive = isCampBookingMode && campConfig && campConfig.active;
    const canHome = !campActive && isPincodeServiceable(cleanPin);

    if (badgeEl) {
        if (campActive) {
            badgeEl.innerText = "Camp";
            badgeEl.className = "pin-mode-tag";
        } else if (canHome) {
            badgeEl.innerText = "Home";
            badgeEl.className = "pin-mode-tag";
        } else {
            badgeEl.innerText = "Center";
            badgeEl.className = "pin-mode-tag center";
        }
    }

    if (statusEl) {
        if (campActive) {
            statusEl.style.color = "#059669";
            statusEl.innerHTML = `<i class="fas fa-campground"></i> Health Camp Desk Collection active.`;
        } else if (canHome) {
            statusEl.style.color = "#059669";
            statusEl.innerHTML = `<i class="fas fa-check-circle"></i> Free Home Sample Collection available for <b>${cleanPin}</b>!`;
        } else {
            statusEl.style.color = "#b45309";
            statusEl.innerHTML = `<i class="fas fa-hospital"></i> Home collection not available for <b>${cleanPin}</b>. Booking will be via <b>Center Visit</b> (Main Jhajjar Road, Bahadurgarh).`;
        }
    }

    // Update cart items fulfillment when header pincode changes
    if (cart.length > 0) {
        cart.forEach(item => {
            const type = (item.service_type || "pathology").toLowerCase().trim();
            if (campActive || String(item.service_id).toUpperCase() === "VIP-FREE-002") {
                item.fulfillment = "center";
            } else if (isSurpriseItem(item)) {
                item.fulfillment = (canHome && isSurpriseHomeEligible(item)) ? "home" : "center";
            } else if (!canHome) {
                item.fulfillment = "center";
            } else {
                item.fulfillment = homeServiceCategories.includes(type) ? "home" : "center";
            }
        });
        localStorage.setItem("bhavyaCart", JSON.stringify(cart));
        if (currentView === "cart") {
            renderLabAndFulfillmentSelector();
            calculateFinalBill();
        }
    }
}

function toggleHeaderPincodeBox(e) {
    if (e) e.stopPropagation();
    const pop = document.getElementById("headerPincodePopover");
    if (!pop) return;
    pop.classList.toggle("open");
    if (pop.classList.contains("open")) {
        const inp = document.getElementById("headerPincodeInput");
        if (inp) {
            inp.value = activeHeaderPincode;
            setTimeout(() => inp.focus(), 50);
        }
    }
}

function applyHeaderPincode() {
    const inp = document.getElementById("headerPincodeInput");
    const raw = (inp ? inp.value : "").replace(/\D/g, "");
    if (raw.length !== 6) {
        showToast("Please enter a valid 6-digit pincode.", "error");
        return;
    }
    updateHeaderPincodeUI(raw);
    const canHome = isPincodeServiceable(raw);
    showToast(
        canHome
            ? `Home Collection available in ${raw}!`
            : `Home collection unavailable in ${raw}. Center Visit selected.`,
        canHome ? "success" : "error"
    );
    setTimeout(() => {
        const pop = document.getElementById("headerPincodePopover");
        if (pop) pop.classList.remove("open");
    }, 900);
}

function showHomeUnavailableAlert() {
    showMsg(`Home Sample Collection is currently not available for Pincode ${bookingData.pincode}. Please select Center Visit to proceed.`, "Home Collection Unavailable");
}

function isVipFreePackage(serviceId) {
    const id = String(serviceId || "").toUpperCase();
    return id === "VIP-FREE-001" || id === "VIP-FREE-002";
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
    return (userPlanStatus === "vip" || userPlanStatus === "pending") && !isBookingForOtherPatient;
}

function getCampRate(serviceObj) {
    if (!serviceObj) return 0;
    const liveSvc = findCatalogServiceById(serviceObj.service_id);
    const rawCamp = Number(serviceObj.camp_price ?? (liveSvc ? liveSvc.camp_price : 0)) || 0;
    return rawCamp > 0 ? formatPrice(rawCamp) : 0;
}

function getEffectiveItemPrice(serviceObj, forCart = false) {
    const campP = getCampRate(serviceObj);
    if (isCampBookingMode && campConfig.active && campP > 0) {
        return campP;
    }
    const useVipRate = forCart
        ? isCurrentOrderVipEligible()
        : (userPlanStatus === "vip" || userPlanStatus === "pending");
    const basicP = formatPrice(serviceObj.basic_price || serviceObj.service_price);
    const vipP = formatPrice(serviceObj.vip_price || basicP);
    return useVipRate ? vipP : basicP;
}

function calcAgeYears(dobStr) {
    if (!dobStr) return "";
    if (typeof window.bhavyaCalcAgeFromDob === "function") {
        return window.bhavyaCalcAgeFromDob(dobStr);
    }
    const d = new Date(dobStr);
    if (isNaN(d.getTime())) return "";
    const now = new Date();
    let age = now.getFullYear() - d.getFullYear();
    const m = now.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
    return age >= 0 ? age : "";
}

function formatReadableDob(dobStr) {
    if (!dobStr || !/^\d{4}-\d{2}-\d{2}$/.test(dobStr)) return dobStr || "";
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const [yyyy, mm, dd] = dobStr.split("-");
    return `${dd}-${months[parseInt(mm, 10) - 1] || mm}-${yyyy}`;
}

window.onload = async () => {
    const newDobEl = document.getElementById("newMemDob");
    if (newDobEl) newDobEl.max = new Date().toISOString().split("T")[0];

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

    updateHeaderPincodeUI(activeHeaderPincode);
    updateCartUI();
    startLiveCampConfigListener();
    await startRealtimePatientSync();
    fetchBookingData();

    if (vipClaimParam && (vipClaimParam.toUpperCase() === "VIP-FREE-001" || vipClaimParam.toUpperCase() === "VIP-FREE-002")) {
        setTimeout(() => {
            if (userPlanStatus === "vip") {
                claimVipPackage(vipClaimParam.toUpperCase(), selectedVipClaimMember);
            }
        }, 400);
    }
};

// =======================================================
// LIVE CAMP CONFIG LISTENER
// =======================================================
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
        updateHeaderPincodeUI(activeHeaderPincode);
        syncCartPricesWithCurrentPlan();
        if (currentView === "booking" && allServices.length > 0) {
            renderServices(document.getElementById("searchInput").value.toLowerCase());
        } else if (currentView === "cart" && cart.length > 0) {
            refreshCheckoutUI();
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
        if (txt) txt.innerText = `Health Camp Mode • ${area}${timing} — Pay at Camp Only`;
        banner.style.display = "block";
    } else {
        banner.style.display = "none";
    }
}

function exitCampMode() {
    isCampBookingMode = false;
    sessionStorage.removeItem("bhavya_booking_mode");
    applyCampModeState();
    updateHeaderPincodeUI(activeHeaderPincode);
    syncCartPricesWithCurrentPlan();
    renderServices(document.getElementById("searchInput").value.toLowerCase());
    if (currentView === "cart" && cart.length > 0) {
        refreshCheckoutUI();
    }
}

// =======================================================
// REAL-TIME PATIENT SYNC + SAVED MEMBERS & ADDRESSES
// =======================================================
async function startRealtimePatientSync() {
    if (!db) return;
    try {
        const authUser = await getAuthUser();
        if (!authUser) return;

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
            bookingData.isVip = isCurrentOrderVipEligible();

            localStorage.setItem("bhavya_plan_cache", plan);
            localStorage.setItem("bhavya_user_id", pUserId);
            if (pName) localStorage.setItem("bhavya_name", pName);
            localStorage.setItem("bhavya_profile_cache", JSON.stringify(data));

            userWalletBalance = Number(data.current_wallet_balance ?? data.wallet_balance ?? 0);
            const wTxt = document.getElementById("walletBalTxt");
            if (wTxt) wTxt.innerText = userWalletBalance;

            welcomeEmailAlreadySent = !!data.welcome_email_sent;

            const rawMembers = Array.isArray(data.vipMembers) && data.vipMembers.length > 0
                ? data.vipMembers
                : [pName];
            const mCount = Number(data.vip_member_count || rawMembers.length || 1);
            vipMembersList = rawMembers.slice(0, mCount);

            vipBloodClaimedBy = Array.isArray(data.vip_blood_claimed_by) ? data.vip_blood_claimed_by : [];
            vipEcgPftClaimedBy = Array.isArray(data.vip_ecg_pft_claimed_by) ? data.vip_ecg_pft_claimed_by : [];

            if (plan === "vip") {
                vipBloodRemaining = Math.max(0, vipMembersList.length - vipBloodClaimedBy.length);
                vipEcgPftRemaining = Math.max(0, vipMembersList.length - vipEcgPftClaimedBy.length);
            } else {
                vipBloodRemaining = 0;
                vipEcgPftRemaining = 0;
            }

            hydrateMembersAndAddressesFromPatient(data, pMobile);

            if (prevPlan !== plan && allServices.length > 0) {
                syncCartPricesWithCurrentPlan();
            }

            handleBannerDisplay();
            if (currentView === "booking" && allServices.length > 0) {
                renderServices(document.getElementById("searchInput").value.toLowerCase());
            } else if (currentView === "cart" && cart.length > 0) {
                syncAccordionLoginState(authUser, data);
                refreshCheckoutUI();
            }
        });
    } catch (e) {
        console.error("Sync patient state error:", e);
    }
}

function hydrateMembersAndAddressesFromPatient(data, pMobile) {
    const pName = data.name || data.patient_name || "Self";
    const isAccountVip = (userPlanStatus === "vip" || userPlanStatus === "pending");

    // 1. Build Unified Members List (VIP Members + Self + Saved Family Members)
    const mapMembers = new Map();

    if (isAccountVip && vipMembersList.length > 0) {
        vipMembersList.forEach((vm, idx) => {
            const cleanVm = String(vm || "").trim();
            if (!cleanVm) return;
            const isSelfMatch = cleanVm.toLowerCase() === pName.toLowerCase();
            mapMembers.set(cleanVm.toLowerCase(), {
                id: `vip_${idx + 1}`,
                name: cleanVm,
                gender: isSelfMatch ? (data.gender || "") : "",
                dob: isSelfMatch ? (data.dob || "") : "",
                age: isSelfMatch ? (data.age || calcAgeYears(data.dob)) : "",
                isVipMember: true,
                tag: idx === 0 ? "VIP Primary" : "VIP Family"
            });
        });
    }

    if (pName && !mapMembers.has(pName.toLowerCase())) {
        mapMembers.set(pName.toLowerCase(), {
            id: "self_member",
            name: pName,
            gender: data.gender || "",
            dob: data.dob || "",
            age: data.age || calcAgeYears(data.dob),
            isVipMember: isAccountVip,
            tag: "Self"
        });
    }

    const extraSaved = Array.isArray(data.saved_members) ? data.saved_members : [];
    extraSaved.forEach((m, idx) => {
        const mName = String(m.name || "").trim();
        if (!mName) return;
        const key = mName.toLowerCase();
        const inVip = isAccountVip && vipMembersList.some(v => String(v).trim().toLowerCase() === key);
        if (mapMembers.has(key)) {
            const existing = mapMembers.get(key);
            if (!existing.gender && m.gender) existing.gender = m.gender;
            if (!existing.dob && m.dob) existing.dob = m.dob;
            if (!existing.age && (m.age || m.dob)) existing.age = m.age || calcAgeYears(m.dob);
        } else {
            mapMembers.set(key, {
                id: m.id || `fam_${idx + 1}`,
                name: mName,
                gender: m.gender || "",
                dob: m.dob || "",
                age: m.age || calcAgeYears(m.dob),
                isVipMember: inVip,
                tag: inVip ? "VIP Member" : "Family"
            });
        }
    });

    savedMembersStore = Array.from(mapMembers.values());

    if (!selectedMemberId && savedMembersStore.length > 0) {
        const targetPick = selectedVipClaimMember
            ? savedMembersStore.find(m => m.name.toLowerCase() === selectedVipClaimMember.toLowerCase())
            : savedMembersStore[0];
        const chosen = targetPick || savedMembersStore[0];
        selectedMemberId = chosen.id;
        applySelectedMemberToBookingData(chosen, false);
    }

    // 2. Build Unified Addresses List (Primary Profile Address + Saved Multiple Addresses)
    const addrList = [];
    if (data.address || data.area || data.pincode) {
        addrList.push({
            id: "primary_addr",
            tag: "Home",
            area: data.area || "",
            house: data.address || "",
            city: data.city || data.city_village || "Bahadurgarh",
            pincode: String(data.pincode || activeHeaderPincode || "124507").replace(/\D/g, "").slice(0, 6)
        });
    }
    const extraAddrs = Array.isArray(data.saved_addresses) ? data.saved_addresses : [];
    extraAddrs.forEach((a, idx) => {
        addrList.push({
            id: a.id || `addr_${idx + 1}`,
            tag: a.tag || "Saved",
            area: a.area || "",
            house: a.house || a.address || "",
            city: a.city || "Bahadurgarh",
            pincode: String(a.pincode || "124507").replace(/\D/g, "").slice(0, 6)
        });
    });

    savedAddressesStore = addrList;
    if (!selectedAddressId && savedAddressesStore.length > 0) {
        selectedAddressId = savedAddressesStore[0].id;
        applySelectedAddressToBookingData(savedAddressesStore[0], false);
    }

    bookingData.mobile = pMobile || bookingData.mobile;
    bookingData.email = data.email || bookingData.email;
}

function syncCartPricesWithCurrentPlan(forceUiUpdate = false) {
    let changed = false;
    cart.forEach(item => {
        if (isVipFreePackage(item.service_id) || isSurpriseItem(item)) return;
        const liveSvc = findCatalogServiceById(item.service_id);
        const targetPrice = liveSvc
            ? getEffectiveItemPrice(liveSvc, true)
            : (isCampBookingMode && campConfig.active && Number(item.camp_price) > 0
                ? Number(item.camp_price)
                : (isCurrentOrderVipEligible()
                    ? Number(item.vip_price || item.basic_price || item.price)
                    : Number(item.basic_price || item.price)));

        if (Number(item.price) !== Number(targetPrice)) {
            item.price = Number(targetPrice);
            changed = true;
        }
    });

    if (changed || forceUiUpdate) {
        localStorage.setItem("bhavyaCart", JSON.stringify(cart));
        updateCartUI();
        if (currentView === "cart") {
            refreshCheckoutUI();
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
// PARSE LABS FROM SERVICES SHEET COLUMN R (INCLUDING SURPRISE)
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
                updateHeaderPincodeUI(activeHeaderPincode);
                syncCartPricesWithCurrentPlan();
                handleBannerDisplay();
                renderCategories();

                if (currentView === "booking") {
                    renderServices(document.getElementById("searchInput").value.toLowerCase());
                } else if (currentView === "cart") {
                    refreshCheckoutUI();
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
        const showBlood = userPlanStatus === "vip" && vipBloodRemaining > 0;
        const showEcgPft = userPlanStatus === "vip" && vipEcgPftRemaining > 0;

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
// HEALTH CHIPS & CATALOG CATEGORIES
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

// =======================================================
// CATALOG AUTO-SUGGEST SEARCH
// =======================================================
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
        suggestBox.innerHTML = `<div style="padding:14px; text-align:center; color:#64748b; font-size:13px; font-weight:600;">No matching tests or packages for "${escapeHtml(query)}".</div>`;
        suggestBox.style.display = "block";
        filterServices();
        return;
    }

    const renderRow = (m, isPkg) => {
        const priceToShow = getEffectiveItemPrice(m, false);
        const mrpToShow = formatPrice(m.service_price);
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

        return `<div class="suggest-row">
                    <div class="suggest-left" onclick="selectSuggested('${safeName}')">
                        <span class="suggest-name">${escapeHtml(formatText(m.service_name))}${badge}</span>
                        <span class="suggest-price">₹${priceToShow} ${mrpToShow > priceToShow ? `<del style="color:#94a3b8; font-size:11px; margin-left:4px;">₹${mrpToShow}</del>` : ""}</span>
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

document.addEventListener("click", function (e) {
    const searchWrap = document.querySelector(".search-container");
    const suggestBox = document.getElementById("autoSuggestBox");
    if (searchWrap && suggestBox && !searchWrap.contains(e.target)) {
        suggestBox.style.display = "none";
    }

    const pinCluster = document.querySelector(".header-right-cluster");
    const pinPop = document.getElementById("headerPincodePopover");
    if (pinCluster && pinPop && !pinCluster.contains(e.target)) {
        pinPop.classList.remove("open");
    }

    const addMoreSec = document.getElementById("addMoreSection");
    const addMoreBox = document.getElementById("cartAddMoreResults");
    if (addMoreSec && addMoreBox && !addMoreSec.contains(e.target)) {
        addMoreBox.style.display = "none";
    }
});

// =======================================================
// RENDER SERVICES IN CATALOG VIEW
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
        subContainer.innerHTML = `<div style="max-width:820px; margin:0 auto; padding:2px 16px 10px; display:flex; justify-content:space-between; align-items:center;">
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
    const isVip = (userPlanStatus === "vip" || userPlanStatus === "pending");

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
            pricingHtml = `
                <div class="camp-4price-box">
                    <span class="c4-pill">MRP: <del>₹${totalMrp}</del></span>
                    <span class="c4-pill">Basic: <del>₹${basicPrice}</del></span>
                    <span class="c4-pill" style="background:#fef3c7; color:#92400e; border-color:#fde68a;">VIP: ₹${vipPrice}</span>
                </div>
                <div class="final-price" style="color:#059669;">
                    ₹${campPrice}
                    <span style="font-size:10px; font-weight:800; background:#d1fae5; color:#065f46; padding:2px 7px; border-radius:5px; border:1px solid #6ee7b7;">CAMP PRICE</span>
                </div>`;
        } else if (isVip) {
            pricingHtml = `<div class="mrp-row"><span>MRP: <span class="mrp">₹${totalMrp}</span></span><span style="margin-left:8px;">Basic: <span class="mrp">₹${basicPrice}</span></span></div><div class="final-price">₹${vipPrice} <i class="fas fa-crown" style="color:var(--warning); font-size:14px;"></i></div>`;
        } else {
            pricingHtml = `<div class="mrp-row"><span>MRP: <span class="mrp">₹${totalMrp}</span></span></div><div class="final-price">₹${basicPrice} <span style="font-size:10px; font-weight:800; background:var(--primary-light); color:var(--primary); padding:2px 6px; border-radius:4px;">BASIC</span></div><div class="locked-price" onclick="openVipPromo()"><i class="fas fa-lock" style="font-size:10px;"></i> VIP Rate: ₹${vipPrice}</div>`;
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
            htmlContent += `<div class="service-item ${hasCampDiscount ? "camp-highlight" : ""}"><div class="service-img-box">${catIcon}</div><div class="service-info-normal"><div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;"><h3 style="font-size:14px; margin:0 0 2px;">${escapeHtml(formatText(service.service_name))} ${infoIconHtml}</h3>${campTopBadge}</div>${metaHtml}<div class="price-box" style="margin-top:6px;">${pricingHtml}</div></div><div class="action-container">${actionBtnHtml}</div></div>`;
        }
    });

    container.innerHTML = htmlContent;
}

// =======================================================
// CART ITEM OPERATIONS
// =======================================================
function getRemainingEligibleMembers(pkgId) {
    if (userPlanStatus !== "vip") return [];
    const claimedArr = (String(pkgId).toUpperCase() === "VIP-FREE-002") ? vipEcgPftClaimedBy : vipBloodClaimedBy;
    const claimedLower = claimedArr.map(n => String(n).trim().toLowerCase());
    return vipMembersList.filter(m => !claimedLower.includes(String(m).trim().toLowerCase()));
}

function updateQty(id, change, price, name, type) {
    id = String(id);
    const upId = id.toUpperCase();

    if (isVipFreePackage(upId) && change > 0) {
        const eligible = getRemainingEligibleMembers(upId);
        const existingItem = cart.find(item => String(item.service_id).toUpperCase() === upId);
        const currentInCart = existingItem ? Number(existingItem.qty || 1) : 0;

        if (eligible.length === 0) {
            showMsg("All covered VIP members have already claimed this complimentary package.", "Quota Completed");
            return;
        }
        if (currentInCart + change > eligible.length) {
            showMsg(`Only ${eligible.length} eligible VIP member(s) remaining for this complimentary package.`, "Member Limit Reached");
            return;
        }
        isBookingForOtherPatient = false;
    }

    let index = cart.findIndex(item => String(item.service_id) === id);
    if (index > -1) {
        cart[index].qty += change;
        if (cart[index].qty <= 0) cart.splice(index, 1);
    } else if (change > 0) {
        const svcObj = findCatalogServiceById(id);
        const campP = svcObj ? getCampRate(svcObj) : 0;
        const effectivePrice = svcObj ? getEffectiveItemPrice(svcObj, currentView === "cart") : price;
        const campActive = isCampBookingMode && campConfig && campConfig.active;
        const canHome = !campActive && isPincodeServiceable(activeHeaderPincode);

        cart.push({
            service_id: id,
            service_name: name,
            price: effectivePrice,
            mrp_price: svcObj ? formatPrice(svcObj.service_price) : effectivePrice,
            basic_price: svcObj ? formatPrice(svcObj.basic_price || svcObj.service_price) : effectivePrice,
            vip_price: svcObj ? formatPrice(svcObj.vip_price || svcObj.basic_price || effectivePrice) : effectivePrice,
            camp_price: campP,
            is_camp_item: !!(campActive && campP > 0),
            vip_target_member: isVipFreePackage(upId) ? selectedVipClaimMember : "",
            qty: 1,
            service_type: type,
            fulfillment: (campActive || upId === "VIP-FREE-002" || !canHome) ? "center" : "home",
            labs: svcObj ? (svcObj.labs || "") : "",
            lab_cost: svcObj ? (Number(svcObj.lab_cost) || 0) : 0
        });
        showToast("Added to cart!", "success");
    }

    localStorage.setItem("bhavyaCart", JSON.stringify(cart));
    updateCartUI();

    if (currentView === "booking") {
        renderServices(document.getElementById("searchInput").value.toLowerCase());
    } else if (currentView === "cart") {
        if (cart.length === 0) {
            toggleView("booking");
        } else {
            refreshCheckoutUI();
        }
    }
}

function removeCartItemByIndex(idx) {
    cart.splice(idx, 1);
    localStorage.setItem("bhavyaCart", JSON.stringify(cart));
    updateCartUI();
    if (cart.length === 0) {
        toggleView("booking");
    } else {
        refreshCheckoutUI();
    }
    showToast("Item removed from cart.", "error");
}

function updateCartUI() {
    const topCartBtn = document.getElementById("topCartBtn");
    const cartBar = document.getElementById("bottomCartBar");
    const cartText = document.getElementById("bottomCartText");
    let totalItems = cart.reduce((sum, item) => sum + (item.qty || 1), 0);
    let totalPrice = cart.reduce((sum, item) => sum + (Number(item.price || 0) * (item.qty || 1)), 0);
    if (topCartBtn) topCartBtn.innerText = `🛒 (${totalItems})`;
    if (totalItems > 0) {
        if (cartText) cartText.innerHTML = `${totalItems} Item${totalItems > 1 ? "s" : ""} <span style="color:#94a3b8; margin:0 6px;">|</span> ₹${totalPrice}`;
        if (cartBar) cartBar.classList.add("visible");
    } else {
        if (cartBar) cartBar.classList.remove("visible");
    }
    checkSurpriseBannerStatus();
}

function toggleView(view) {
    if (view === "cart") {
        currentView = "cart";
        if (cart.some(c => isVipFreePackage(c.service_id))) {
            isBookingForOtherPatient = false;
        }
        syncCartPricesWithCurrentPlan();
        handleBannerDisplay();
        document.getElementById("bookingView").style.display = "none";
        document.getElementById("cartView").style.display = "block";
        document.getElementById("topCartBtn").style.display = "none";
        document.getElementById("navBackText").innerText = "Tests";
        document.getElementById("pageMainTitle").innerText = "Checkout";
        window.scrollTo(0, 0);

        if (cart.length === 0) {
            document.getElementById("emptyCartDesign").style.display = "block";
            document.getElementById("cartCheckoutProcess").style.display = "none";
        } else {
            document.getElementById("emptyCartDesign").style.display = "none";
            document.getElementById("cartCheckoutProcess").style.display = "block";
            initAccordionCheckout();
        }
    } else {
        currentView = "booking";
        handleBannerDisplay();
        document.getElementById("cartView").style.display = "none";
        document.getElementById("bookingView").style.display = "block";
        document.getElementById("topCartBtn").style.display = "inline-block";
        document.getElementById("navBackText").innerText = "Home";
        document.getElementById("pageMainTitle").innerText = "Bhavya Diagnostics";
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

function handleHomeNavigation() {
    if (currentView === "cart") {
        toggleView("booking");
        return;
    }
    const userId = localStorage.getItem("bhavya_user_id");
    if (userId) window.location.href = "../patient_dashboard/patient_dashboard.html";
    else window.location.href = "../index.html";
}

// =======================================================
// 4-STEP ACCORDION CHECKOUT CONTROLLER
// =======================================================
async function initAccordionCheckout() {
    const authUser = await getAuthUser();
    let profileData = {};
    try {
        const cached = localStorage.getItem("bhavya_profile_cache");
        if (cached) profileData = JSON.parse(cached);
    } catch (e) {}

    if (authUser && db) {
        try {
            const snap = await db.collection("patients").doc(authUser.uid).get();
            if (snap.exists) {
                profileData = snap.data();
                localStorage.setItem("bhavya_profile_cache", JSON.stringify(profileData));
                hydrateMembersAndAddressesFromPatient(profileData, String(profileData.mobile || authUser.phoneNumber || "").replace(/^\+91/, ""));
            }
        } catch (e) {}
    }

    syncAccordionLoginState(authUser, profileData);
    refreshCheckoutUI();
}

function syncAccordionLoginState(authUser, profileData = {}) {
    const step1Card = document.getElementById("accStep1Card");
    const loginBox = document.getElementById("loginMobileOtpBox");
    const prefsBox = document.getElementById("postLoginPrefsBox");
    const sumEl = document.getElementById("accStep1Summary");
    const editTag = document.getElementById("accStep1Edit");

    if (!authUser) {
        loginBox.style.display = "block";
        prefsBox.style.display = "none";
        step1Card.classList.remove("done");
        if (editTag) editTag.style.display = "none";
        if (sumEl) sumEl.innerText = "Verify mobile number with OTP";
        openAccordionStep(1);
        return;
    }

    // Logged in
    const cleanMob = String(profileData.mobile || authUser.phoneNumber || bookingData.mobile || "").replace(/^\+91/, "");
    bookingData.mobile = cleanMob;
    loginBox.style.display = "none";
    prefsBox.style.display = "block";

    const mobLbl = document.getElementById("loggedInMobileLabel");
    if (mobLbl) mobLbl.innerText = "+91 " + cleanMob;

    const notifCb = document.getElementById("checkoutNotifToggle");
    const notifTxt = document.getElementById("checkoutNotifStatusText");
    const isGranted = typeof Notification !== "undefined" && Notification.permission === "granted";
    if (notifCb) notifCb.checked = isGranted;
    if (notifTxt) {
        notifTxt.innerText = isGranted
            ? "Alerts ON ✓ You will receive sample & report updates"
            : "Turn ON to receive instant sample & PDF report alerts";
    }

    const emailInp = document.getElementById("checkoutEmailInput");
    const savedEmail = String(profileData.email || bookingData.email || "").trim();
    if (emailInp && !emailInp.value && savedEmail) emailInp.value = savedEmail;

    if (savedEmail || loginPrefsCompleted) {
        loginPrefsCompleted = true;
        step1Card.classList.add("done");
        if (editTag) editTag.style.display = "inline-block";
        if (sumEl) sumEl.innerText = `+91 ${cleanMob}${savedEmail ? " • " + savedEmail : ""}`;
        if (activeCheckoutStep === 1) {
            openAccordionStep(2);
        }
    } else {
        step1Card.classList.remove("done");
        if (editTag) editTag.style.display = "none";
        if (sumEl) sumEl.innerText = `+91 ${cleanMob} — Set Alerts & Gmail`;
        openAccordionStep(1);
    }
}

function openAccordionStep(stepNum) {
    const card = document.getElementById(`accStep${stepNum}Card`);
    if (!card) return;
    if (card.classList.contains("locked")) {
        showToast("Please complete the previous step first.", "error");
        return;
    }

    activeCheckoutStep = stepNum;
    [1, 2, 3, 4].forEach(n => {
        const c = document.getElementById(`accStep${n}Card`);
        if (c) c.classList.toggle("active", n === stepNum);
    });
}

// =======================================================
// STEP 1: INLINE MOBILE OTP + NOTIFICATION TOGGLE + GMAIL
// =======================================================
function sendCheckoutInlineOtp() {
    const mob = (document.getElementById("checkoutMobileInput")?.value || "").replace(/\D/g, "");
    if (mob.length !== 10) {
        return showMsg("Please enter a valid 10-digit Indian mobile number.", "Invalid Mobile");
    }

    const btn = document.getElementById("btnCheckoutSendOtp");
    btn.disabled = true;
    btn.innerText = "Sending OTP...";

    if (!window.checkoutRecaptchaVerifier) {
        window.checkoutRecaptchaVerifier = new firebase.auth.RecaptchaVerifier("checkout-recaptcha-container", { size: "invisible" });
    }

    firebase.auth().signInWithPhoneNumber("+91" + mob, window.checkoutRecaptchaVerifier)
        .then((res) => {
            checkoutConfirmationResult = res;
            document.getElementById("checkoutOtpSentTo").innerText = "+91 " + mob;
            document.getElementById("checkoutInlineOtpBox").style.display = "block";
            btn.style.display = "none";
            showToast("OTP sent to +91 " + mob, "success");
            setTimeout(() => document.getElementById("checkoutOtpInput")?.focus(), 80);
        })
        .catch((err) => {
            console.error("Inline OTP error:", err);
            showMsg("Unable to send OTP. Please check your mobile number and try again.", "OTP Error");
            if (window.checkoutRecaptchaVerifier) {
                try { window.checkoutRecaptchaVerifier.clear(); } catch (e) {}
                window.checkoutRecaptchaVerifier = null;
            }
        })
        .finally(() => {
            btn.disabled = false;
            btn.innerText = "Continue";
        });
}

async function verifyCheckoutInlineOtp() {
    const code = (document.getElementById("checkoutOtpInput")?.value || "").replace(/\D/g, "");
    if (code.length !== 6 || !checkoutConfirmationResult) {
        return showMsg("Please enter the 6-digit OTP.", "Invalid OTP");
    }

    const btn = document.getElementById("btnCheckoutVerifyOtp");
    btn.disabled = true;
    btn.innerText = "Verifying...";

    try {
        const res = await checkoutConfirmationResult.confirm(code);
        const user = res.user;
        const cleanMob = String(user.phoneNumber || "").replace(/^\+91/, "");
        const customId = generateCustomUserId("Patient", cleanMob);

        localStorage.setItem("bhavya_uid", user.uid);
        localStorage.setItem("bhavya_mobile", cleanMob);
        localStorage.setItem("bhavya_role", "patient");
        localStorage.setItem("bhavya_user_id", customId);

        let profileData = {};
        if (db) {
            const snap = await db.collection("patients").doc(user.uid).get();
            if (!snap.exists) {
                profileData = {
                    uid: user.uid,
                    udi: user.uid,
                    user_id: customId,
                    name: "Patient",
                    patient_name: "Patient",
                    mobile: cleanMob,
                    mobile_number: cleanMob,
                    role: "patient",
                    referral_code: customId,
                    current_wallet_balance: WELCOME_BONUS_AMOUNT,
                    wallet_balance: WELCOME_BONUS_AMOUNT,
                    welcome_bonus_credited: true,
                    current_plan_status: "basic",
                    plan: "basic",
                    status: "active",
                    created_at: firebase.firestore.FieldValue.serverTimestamp()
                };
                await savePatientToFirebase(profileData);
                syncPublicReferralCode(customId, user.uid, customId);
                db.collection("wallet_transactions").add({
                    uid: user.uid,
                    user_id: customId,
                    type: "credit",
                    amount: WELCOME_BONUS_AMOUNT,
                    description: "Welcome Bonus on First Login",
                    reference: "WELCOME-100",
                    created_at: firebase.firestore.FieldValue.serverTimestamp()
                }).catch(() => {});
                showToast(`Verified! ₹${WELCOME_BONUS_AMOUNT} Welcome Bonus added.`, "success");
            } else {
                profileData = snap.data();
                showToast("Mobile verified!", "success");
            }
        }

        await startRealtimePatientSync();
        loginPrefsCompleted = false;
        syncAccordionLoginState(user, profileData);
    } catch (err) {
        showMsg("Invalid OTP. Please check and try again.", "Verification Failed");
    } finally {
        btn.disabled = false;
        btn.innerText = "Verify";
    }
}

async function handleCheckoutNotifToggle(cbEl) {
    const statusTxt = document.getElementById("checkoutNotifStatusText");
    if (cbEl.checked) {
        if (typeof window.bhavyaEnablePushNotifications === "function") {
            await window.bhavyaEnablePushNotifications(false);
        }
        const granted = typeof Notification !== "undefined" && Notification.permission === "granted";
        cbEl.checked = granted;
        if (statusTxt) {
            statusTxt.innerText = granted
                ? "Alerts ON ✓ You will receive sample & report updates"
                : "Permission blocked in browser settings. Enable from site settings.";
        }
    } else {
        if (statusTxt) statusTxt.innerText = "Alerts OFF — You can turn ON anytime for report alerts";
    }
}

async function submitLoginPrefsAndProceed() {
    const email = (document.getElementById("checkoutEmailInput")?.value || "").trim().toLowerCase();
    if (email && !email.includes("@")) {
        return showMsg("Please enter a valid Gmail / Email address or leave blank.", "Invalid Email");
    }

    const btn = document.getElementById("btnSaveLoginPrefs");
    btn.disabled = true;
    btn.innerText = "Saving...";

    try {
        bookingData.email = email;
        loginPrefsCompleted = true;

        if (email) {
            const updateObj = { email: email };
            if (!welcomeEmailAlreadySent) {
                welcomeEmailAlreadySent = true;
                updateObj.welcome_email_sent = true;
                sendAutoEmail({
                    type: "contact",
                    to: email,
                    subject: "Welcome to Bhavya Diagnostics!",
                    html: `<p>Dear <b>${escapeHtml(accountHolderName || "Patient")}</b>, welcome to Bhavya Diagnostics Bahadurgarh! Your digital reports will be delivered to this email.</p>`
                });
            }
            await savePatientToFirebase(updateObj);
        }

        const step1Card = document.getElementById("accStep1Card");
        step1Card.classList.add("done");
        document.getElementById("accStep1Edit").style.display = "inline-block";
        document.getElementById("accStep1Summary").innerText = `+91 ${bookingData.mobile}${email ? " • " + email : ""}`;

        const step2Card = document.getElementById("accStep2Card");
        step2Card.classList.remove("locked");
        openAccordionStep(2);
    } finally {
        btn.disabled = false;
        btn.innerText = "Save & Continue to Add Member";
    }
}

// =======================================================
// STEP 2: ADD / SELECT MEMBER (VIP vs BASIC AUTO-RATE)
// =======================================================
function renderSavedMembersList() {
    const container = document.getElementById("savedMembersList");
    const rateBanner = document.getElementById("memberRateModeBanner");
    if (!container) return;

    const vipFreeItem = cart.find(c => isVipFreePackage(c.service_id));
    const isAccountVip = (userPlanStatus === "vip" || userPlanStatus === "pending");

    if (savedMembersStore.length === 0) {
        container.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted); margin-bottom:10px;">No saved member yet. Tap <b>+ Add New Member</b> below.</div>`;
        toggleNewMemberForm(true);
        return;
    }

    container.innerHTML = savedMembersStore.map(m => {
        const isSelected = m.id === selectedMemberId;
        const ageTxt = m.age ? `${m.age} Yrs` : (m.dob ? `${calcAgeYears(m.dob)} Yrs` : "");
        const dobTxt = m.dob ? `DOB: ${formatReadableDob(m.dob)}` : "";
        const subMeta = [m.gender, ageTxt, dobTxt].filter(Boolean).join(" • ") || "Tap Add New Member to update DOB/Gender";

        const badgeHtml = m.isVipMember
            ? `<span class="m-badge-vip"><i class="fas fa-crown"></i> ${escapeHtml(m.tag || "VIP")}</span>`
            : `<span class="m-badge-basic">Basic Plan</span>`;

        const disabledForFreeVip = vipFreeItem && !m.isVipMember;

        return `
        <div class="member-select-card ${isSelected ? "selected" : ""}" style="${disabledForFreeVip ? "opacity:0.55; cursor:not-allowed;" : ""}" onclick="${disabledForFreeVip ? "showToast('Complimentary VIP packages are only for VIP members.', 'error')" : `selectCheckoutMember('${m.id}')`}">
            <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                <input type="radio" name="selectedMemberRadio" ${isSelected ? "checked" : ""} style="width:17px; height:17px; accent-color:var(--teal); flex-shrink:0;">
                <div style="min-width:0;">
                    <div style="font-size:13.5px; font-weight:800; color:var(--text-main);">${escapeHtml(m.name)}</div>
                    <div style="font-size:11.5px; color:var(--text-muted); font-weight:600; margin-top:2px;">${escapeHtml(subMeta)}</div>
                </div>
            </div>
            ${badgeHtml}
        </div>`;
    }).join("");

    const curMember = savedMembersStore.find(m => m.id === selectedMemberId);
    if (rateBanner && isAccountVip && curMember) {
        rateBanner.style.display = "block";
        if (curMember.isVipMember) {
            rateBanner.style.background = "#ecfdf5";
            rateBanner.style.border = "1px solid #6ee7b7";
            rateBanner.style.color = "#065f46";
            rateBanner.innerHTML = `<i class="fas fa-crown" style="color:#d97706;"></i> <strong>VIP Member Selected:</strong> Exclusive Bhavya VIP rates are active for <b>${escapeHtml(curMember.name)}</b>.`;
        } else {
            rateBanner.style.background = "#fffbeb";
            rateBanner.style.border = "1px solid #fcd34d";
            rateBanner.style.color = "#92400e";
            rateBanner.innerHTML = `<i class="fas fa-info-circle"></i> <strong>Non-VIP Member Selected:</strong> Since <b>${escapeHtml(curMember.name)}</b> is not covered under your VIP Membership, prices have been converted to <strong>Standard Basic Plan rates</strong>.`;
        }
    } else if (rateBanner) {
        rateBanner.style.display = "none";
    }
}

function applySelectedMemberToBookingData(memberObj, triggerSync = true) {
    if (!memberObj) return;
    const isAccountVip = (userPlanStatus === "vip" || userPlanStatus === "pending");
    isBookingForOtherPatient = isAccountVip ? !memberObj.isVipMember : (memberObj.name.toLowerCase() !== accountHolderName.toLowerCase());

    bookingData.name = memberObj.name;
    bookingData.dob = memberObj.dob || "";
    bookingData.age = memberObj.age || calcAgeYears(memberObj.dob) || "";
    bookingData.gender = memberObj.gender || "";
    bookingData.isVip = isCurrentOrderVipEligible();
    bookingData.bookedForOther = (memberObj.name.toLowerCase() !== accountHolderName.toLowerCase());

    cart.forEach(item => {
        if (isVipFreePackage(item.service_id)) {
            item.vip_target_member = memberObj.name;
        }
    });

    if (triggerSync) {
        syncCartPricesWithCurrentPlan(true);
    }
}

function selectCheckoutMember(memberId) {
    selectedMemberId = memberId;
    const chosen = savedMembersStore.find(m => m.id === memberId);
    if (chosen) {
        applySelectedMemberToBookingData(chosen, true);
    }
    renderSavedMembersList();
}

function toggleNewMemberForm(forceShow = null) {
    const box = document.getElementById("newMemberFormBox");
    if (!box) return;
    const show = forceShow !== null ? forceShow : (box.style.display === "none");
    box.style.display = show ? "block" : "none";
    if (show) {
        setTimeout(() => document.getElementById("newMemName")?.focus(), 60);
    }
}

function updateNewMemberAgeTag() {
    const dob = document.getElementById("newMemDob")?.value || "";
    const tag = document.getElementById("newMemAgeTag");
    if (!tag) return;
    const age = calcAgeYears(dob);
    tag.innerText = age !== "" ? `${age} Yrs` : "";
}

async function saveAndSelectNewMember() {
    const name = (document.getElementById("newMemName")?.value || "").trim();
    const gender = (document.getElementById("newMemGender")?.value || "").trim();
    const dob = (document.getElementById("newMemDob")?.value || "").trim();

    if (!name || !gender || !dob) {
        return showMsg("Please enter Full Name, Gender, and Date of Birth.", "Member Details Required");
    }

    const age = calcAgeYears(dob);
    if (age === "" || age < 0 || age > 120) {
        return showMsg("Please select a valid Date of Birth.", "Invalid Date of Birth");
    }

    const isAccountVip = (userPlanStatus === "vip" || userPlanStatus === "pending");
    const inVipList = isAccountVip && vipMembersList.some(v => String(v).trim().toLowerCase() === name.toLowerCase());

    const newMemberObj = {
        id: "mem_" + Date.now(),
        name: name,
        gender: gender,
        dob: dob,
        age: age,
        isVipMember: inVipList,
        tag: inVipList ? "VIP Member" : "Family"
    };

    // Update or append in savedMembersStore
    const existingIdx = savedMembersStore.findIndex(m => m.name.toLowerCase() === name.toLowerCase());
    if (existingIdx > -1) {
        savedMembersStore[existingIdx] = { ...savedMembersStore[existingIdx], ...newMemberObj, id: savedMembersStore[existingIdx].id };
        selectedMemberId = savedMembersStore[existingIdx].id;
    } else {
        savedMembersStore.push(newMemberObj);
        selectedMemberId = newMemberObj.id;
    }

    // Save to Firestore patients/{uid}.saved_members so Admin & future bookings see it
    const authUser = await getAuthUser();
    if (db && authUser) {
        const persistMembers = savedMembersStore.map(m => ({
            id: m.id,
            name: m.name,
            gender: m.gender || "",
            dob: m.dob || "",
            age: m.age || ""
        }));
        const updatePayload = { saved_members: persistMembers };
        if (name.toLowerCase() === accountHolderName.toLowerCase() || accountHolderName === "Patient") {
            accountHolderName = name;
            accountHolderDob = dob;
            accountHolderAge = String(age);
            accountHolderGender = gender;
            updatePayload.name = name;
            updatePayload.patient_name = name;
            updatePayload.dob = dob;
            updatePayload.age = age;
            updatePayload.gender = gender;
        }
        savePatientToFirebase(updatePayload);
    }

    document.getElementById("newMemName").value = "";
    document.getElementById("newMemGender").value = "";
    document.getElementById("newMemDob").value = "";
    document.getElementById("newMemAgeTag").innerText = "";
    toggleNewMemberForm(false);

    applySelectedMemberToBookingData(savedMembersStore.find(m => m.id === selectedMemberId), true);
    renderSavedMembersList();
    showToast(`${name} saved & selected!`, "success");
}

function confirmMemberStep() {
    const chosen = savedMembersStore.find(m => m.id === selectedMemberId);
    if (!chosen) {
        return showMsg("Please select or add a patient member first.", "Select Member");
    }
    if (!chosen.gender || (!chosen.dob && chosen.age === "")) {
        document.getElementById("newMemName").value = chosen.name;
        document.getElementById("newMemGender").value = chosen.gender || "";
        document.getElementById("newMemDob").value = chosen.dob || "";
        toggleNewMemberForm(true);
        return showMsg(`Please complete Gender and Date of Birth for ${chosen.name}.`, "DOB & Gender Required");
    }

    applySelectedMemberToBookingData(chosen, true);

    const step2Card = document.getElementById("accStep2Card");
    step2Card.classList.add("done");
    document.getElementById("accStep2Edit").style.display = "inline-block";
    document.getElementById("accStep2Summary").innerText = `${chosen.name} (${chosen.gender} • ${chosen.age} Yrs)`;

    const step3Card = document.getElementById("accStep3Card");
    step3Card.classList.remove("locked");
    openAccordionStep(3);
}

// =======================================================
// STEP 3: SAVED ADDRESSES, LABS, QUICK DATES & SLOTS
// =======================================================
function renderSavedAddressesList() {
    const container = document.getElementById("savedAddressesList");
    if (!container) return;

    if (savedAddressesStore.length === 0) {
        container.innerHTML = `<div style="font-size:12px; color:var(--text-muted); margin-bottom:9px;">No saved address yet. Tap <b>+ Add New Address</b> below.</div>`;
        toggleNewAddressForm(true);
        return;
    }

    container.innerHTML = savedAddressesStore.map(a => {
        const isSel = a.id === selectedAddressId;
        const fullLine = [a.house, a.area, a.city, a.pincode].filter(Boolean).join(", ");
        return `
        <div class="addr-select-card ${isSel ? "selected" : ""}" onclick="selectCheckoutAddress('${a.id}')">
            <input type="radio" name="selectedAddrRadio" ${isSel ? "checked" : ""} style="margin-top:3px; width:17px; height:17px; accent-color:var(--teal); flex-shrink:0;">
            <div style="min-width:0; flex:1;">
                <div style="font-size:12.5px; font-weight:800; color:var(--text-main);">
                    <span style="background:var(--primary-light); color:var(--primary); padding:2px 7px; border-radius:5px; font-size:10px; margin-right:5px;">${escapeHtml(a.tag || "Home")}</span>
                    ${escapeHtml(a.area || a.city || "Address")}
                </div>
                <div style="font-size:12px; color:var(--text-muted); margin-top:3px; line-height:1.4;">${escapeHtml(fullLine)}</div>
            </div>
        </div>`;
    }).join("");
}

function applySelectedAddressToBookingData(addrObj, triggerUi = true) {
    if (!addrObj) return;
    bookingData.area = addrObj.area || "";
    bookingData.city = (addrObj.city || "Bahadurgarh").toLowerCase();
    bookingData.pincode = String(addrObj.pincode || activeHeaderPincode || "124507").replace(/\D/g, "").slice(0, 6);
    bookingData.address = [addrObj.house, addrObj.area].filter(Boolean).join(", ");
    updateHeaderPincodeUI(bookingData.pincode);
    if (triggerUi) {
        renderSavedAddressesList();
        renderLabAndFulfillmentSelector();
        calculateFinalBill();
    }
}

function selectCheckoutAddress(addrId) {
    selectedAddressId = addrId;
    const chosen = savedAddressesStore.find(a => a.id === addrId);
    if (chosen) applySelectedAddressToBookingData(chosen, true);
}

function toggleNewAddressForm(forceShow = null) {
    const box = document.getElementById("newAddressFormBox");
    if (!box) return;
    const show = forceShow !== null ? forceShow : (box.style.display === "none");
    box.style.display = show ? "block" : "none";
    if (show) {
        const pinEl = document.getElementById("newAddrPin");
        if (pinEl && !pinEl.value) pinEl.value = activeHeaderPincode;
    }
}

async function saveAndSelectNewAddress() {
    const tag = (document.getElementById("newAddrTag")?.value || "Home").trim();
    const area = (document.getElementById("newAddrArea")?.value || "").trim();
    const house = (document.getElementById("newAddrHouse")?.value || "").trim();
    const city = (document.getElementById("newAddrCity")?.value || "Bahadurgarh").trim();
    const pin = (document.getElementById("newAddrPin")?.value || "").replace(/\D/g, "");

    if (!area || !house || !city || pin.length !== 6) {
        return showMsg("Please enter Sector/Area, House/Street, City, and 6-digit Pincode.", "Address Incomplete");
    }

    const newAddrObj = {
        id: "addr_" + Date.now(),
        tag: tag,
        area: area,
        house: house,
        city: city,
        pincode: pin
    };

    savedAddressesStore.push(newAddrObj);
    selectedAddressId = newAddrObj.id;

    // Persist multiple addresses in Firestore
    const extraOnly = savedAddressesStore.filter(a => a.id !== "primary_addr");
    const updateObj = { saved_addresses: extraOnly };
    if (savedAddressesStore.length === 1) {
        updateObj.area = area;
        updateObj.address = house;
        updateObj.city = city;
        updateObj.city_village = city;
        updateObj.pincode = pin;
    }
    savePatientToFirebase(updateObj);

    document.getElementById("newAddrArea").value = "";
    document.getElementById("newAddrHouse").value = "";
    toggleNewAddressForm(false);

    applySelectedAddressToBookingData(newAddrObj, true);
    showToast("Address saved & selected!", "success");
}

// Lab & Collection Mode Selector inside Step 3
function renderLabAndFulfillmentSelector() {
    const box = document.getElementById("cartLabClusterBox");
    if (!box || cart.length === 0) return;

    renderedLabClusters = buildSmartLabClusters();
    const campActive = isCampBookingMode && campConfig && campConfig.active;
    const canHomeAtPincode = !campActive && isPincodeServiceable(bookingData.pincode);

    let html = "";
    renderedLabClusters.forEach((cluster, cIdx) => {
        const firstOrig = cart[cluster.items[0].originalIndex] || {};
        const selectedLabId = firstOrig.selected_lab_id || (cluster.commonLabs[0]?.lab_id || "");
        const isHome = cluster.homeEligible && canHomeAtPincode && (firstOrig.fulfillment === "home");

        html += `<div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:11px 12px; margin-bottom:10px;">
            <div style="font-size:11.5px; font-weight:800; color:var(--primary); text-transform:uppercase; margin-bottom:8px;">
                <i class="${cluster.icon}"></i> ${escapeHtml(cluster.title)} (${cluster.items.length} Item${cluster.items.length > 1 ? "s" : ""})
            </div>`;

        if (cluster.specialType === "vip_bhavya") {
            html += `<div style="font-size:12px; font-weight:700; color:#0f172a;"><i class="fas fa-hospital" style="color:var(--primary);"></i> Bhavya Diagnostics Center, Main Jhajjar Road, Bahadurgarh</div></div>`;
            return;
        }

        if (campActive) {
            html += `<div style="font-size:11.5px; font-weight:700; color:#065f46; background:#ecfdf5; padding:7px 9px; border-radius:8px; margin-bottom:8px;"><i class="fas fa-campground"></i> Health Camp Desk (${escapeHtml(campConfig.area_name || "Camp")})</div>`;
        } else if (cluster.homeEligible) {
            const homeClick = canHomeAtPincode ? `changeClusterFulfill(${cIdx}, 'home')` : `showHomeUnavailableAlert()`;
            const lockIcon = canHomeAtPincode ? "" : ' <i class="fas fa-lock" style="font-size:10px;"></i>';
            html += `
                <div class="service-toggle-box">
                    <button type="button" class="toggle-btn ${isHome ? "active" : ""}" style="${canHomeAtPincode ? "" : "opacity:0.55;"}" onclick="${homeClick}"><i class="fas fa-home"></i> Home Collection${lockIcon}</button>
                    <button type="button" class="toggle-btn ${!isHome ? "active" : ""}" onclick="changeClusterFulfill(${cIdx}, 'center')"><i class="fas fa-hospital"></i> Center Visit</button>
                </div>`;
        } else {
            html += `<div style="font-size:11.5px; font-weight:700; color:#b45309; background:#fef3c7; padding:7px 9px; border-radius:8px; margin-bottom:8px;"><i class="fas fa-info-circle"></i> Center Visit Required</div>`;
        }

        cluster.commonLabs.forEach(lab => {
            const isSel = String(lab.lab_id) === String(selectedLabId);
            const badges = lab.tags.map(t => `<span class="badge-small ${t === "NABL" || t === "NABH" ? "badge-nabl" : (t === "URGENT" ? "badge-urgent" : "")}">${escapeHtml(t)}</span>`).join(" ");
            html += `
            <div class="lab-card ${isSel ? "selected" : ""}" onclick="assignLabToCluster(${cIdx}, '${lab.lab_id}', '${lab.raw_label.replace(/'/g, "\\'")}')">
                <div style="flex:1; min-width:0;">
                    <div style="font-size:13px; font-weight:800; color:var(--text-main);">${escapeHtml(lab.lab_name)} ${badges}</div>
                    <div style="font-size:10.5px; color:var(--text-muted); font-weight:600;">7:00 AM – 8:00 PM</div>
                </div>
                ${isSel ? '<i class="fas fa-check-circle" style="color:var(--success); font-size:17px;"></i>' : ""}
            </div>`;
        });

        html += `</div>`;
    });

    box.innerHTML = html;
}

// Quick Date Chips ("Today", "Tomorrow", "Day After") + Morning/Afternoon/Evening Slots
function renderQuickDateAndSlots() {
    const chipsRow = document.getElementById("quickDateChipsRow");
    const dateInput = document.getElementById("checkoutSlotDateInput");
    if (!chipsRow || !dateInput) return;

    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const now = new Date();
    const todayIso = now.toISOString().split("T")[0];
    dateInput.min = todayIso;

    if (!activeSlotDate) {
        activeSlotDate = todayIso;
    }
    dateInput.value = activeSlotDate;

    const quickDays = [0, 1, 2].map(offset => {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        const iso = `${yyyy}-${mm}-${dd}`;
        const label = offset === 0 ? "Today" : (offset === 1 ? "Tomorrow" : "Day After");
        return { iso, label, sub: `${dd} ${months[d.getMonth()]}` };
    });

    chipsRow.innerHTML = quickDays.map(qd => `
        <button type="button" class="q-date-chip ${activeSlotDate === qd.iso ? "active" : ""}" onclick="onCheckoutDatePicked('${qd.iso}')">
            ${qd.label}
            <small>${qd.sub}</small>
        </button>`).join("");

    renderPeriodTimeSlots();
}

function onCheckoutDatePicked(dateStr) {
    if (!dateStr) return;
    activeSlotDate = dateStr;
    activeSlotTime = "";
    syncAllLabSlotsWithSelection();
    renderQuickDateAndSlots();
    validateCheckout();
}

function switchSlotPeriod(period) {
    activeSlotPeriod = period;
    document.querySelectorAll("#slotPeriodTabs .slot-period-btn").forEach(btn => {
        btn.classList.toggle("active", btn.getAttribute("data-period") === period);
    });
    renderPeriodTimeSlots();
}

function renderPeriodTimeSlots() {
    const grid = document.getElementById("checkoutTimeSlotsGrid");
    if (!grid) return;

    const periodRanges = {
        morning: { start: 7 * 60, end: 11 * 60 + 30 },
        afternoon: { start: 12 * 60, end: 15 * 60 + 30 },
        evening: { start: 16 * 60, end: 19 * 60 + 30 }
    };
    const range = periodRanges[activeSlotPeriod] || periodRanges.morning;

    const now = new Date();
    const isToday = (activeSlotDate === now.toISOString().split("T")[0]);
    const currentMins = now.getHours() * 60 + now.getMinutes();
    const bufferMins = (userPlanStatus === "pending" && !isBookingForOtherPatient) ? 120 : 30;

    let html = "";
    let count = 0;
    for (let t = range.start; t <= range.end; t += 30) {
        if (isToday && t < currentMins + bufferMins) continue;
        const slotStr = formatTime(t);
        const sel = activeSlotTime === slotStr ? "selected" : "";
        html += `<button type="button" class="slot-btn notranslate ${sel}" onclick="selectCheckoutTimeSlot('${slotStr}')">${slotStr}</button>`;
        count++;
    }

    if (count === 0) {
        html = `<div style="grid-column:1/-1; font-size:12px; color:var(--danger); font-weight:700; padding:6px 2px;">No slots left in this period today. Try Afternoon/Evening or Tomorrow.</div>`;
    }
    grid.innerHTML = html;
}

function selectCheckoutTimeSlot(timeStr) {
    activeSlotTime = timeStr;
    syncAllLabSlotsWithSelection();
    renderPeriodTimeSlots();
    validateCheckout();
}

function syncAllLabSlotsWithSelection() {
    const uniqueLabIds = [...new Set(cart.map(c => c.selected_lab_id).filter(Boolean))];
    labSlots = {};
    uniqueLabIds.forEach(lid => {
        const sampleItem = cart.find(c => c.selected_lab_id === lid);
        labSlots[lid] = {
            date: activeSlotDate,
            time: activeSlotTime,
            lab_name: (sampleItem && sampleItem.selected_lab_name) || "Bhavya Diagnostics"
        };
    });
}

function confirmAddressSlotStep() {
    const chosenAddr = savedAddressesStore.find(a => a.id === selectedAddressId);
    if (!chosenAddr) {
        return showMsg("Please select or add a Sample Collection Address.", "Address Required");
    }
    if (!activeSlotDate || !activeSlotTime) {
        return showMsg("Please select both Collection Date and Time Slot.", "Date & Time Required");
    }

    syncAllLabSlotsWithSelection();

    const step3Card = document.getElementById("accStep3Card");
    step3Card.classList.add("done");
    document.getElementById("accStep3Edit").style.display = "inline-block";
    document.getElementById("accStep3Summary").innerText = `${chosenAddr.area || chosenAddr.city} (${chosenAddr.pincode}) • ${formatReadableDob(activeSlotDate)}, ${activeSlotTime}`;

    const step4Card = document.getElementById("accStep4Card");
    step4Card.classList.remove("locked");
    openAccordionStep(4);
    validateCheckout();
}

// =======================================================
// SMART LAB CLUSTERING (SURPRISE USES SHEET LABS COLUMN)
// =======================================================
function buildSmartLabClusters() {
    const clusters = [];
    const regularItems = [];

    cart.forEach((item, index) => {
        const sid = String(item.service_id || "").toUpperCase();
        if (sid === "VIP-FREE-002") {
            clusters.push({
                id: "vip-ecg-pft",
                title: "VIP Package: ECG + PFT + 50+ Body Parameters",
                icon: "fas fa-heartbeat",
                specialType: "vip_bhavya",
                homeEligible: false,
                items: [{ ...item, originalIndex: index }],
                commonLabs: getLabsForService(item)
            });
        } else {
            // Both standard tests AND Surprise Package read labs from Google Sheet Column R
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

        const title = (clusters.filter(c => !c.specialType).length === 0 && remaining.length === 0)
            ? (campActive ? `Health Camp Tests (${campConfig.area_name || "Camp"})` : "Processing Lab")
            : `Lab Group ${clusterCounter}`;

        clusters.push({
            id: "cluster-" + clusterCounter,
            title: title,
            icon: campActive ? "fas fa-campground" : "fas fa-flask",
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
    const canHome = !campActive && isPincodeServiceable(bookingData.pincode);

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

        cluster.items.forEach(ci => {
            const orig = cart[ci.originalIndex];
            if (!orig) return;
            orig.selected_lab_id = chosenLab.lab_id;
            orig.selected_lab_name = chosenLab.raw_label;
            if (!cluster.homeEligible || !canHome) {
                orig.fulfillment = "center";
            } else if (!orig.fulfillment) {
                orig.fulfillment = "home";
            }
        });
    });

    localStorage.setItem("bhavyaCart", JSON.stringify(cart));
}

function changeClusterFulfill(clusterIdx, fulfillment) {
    if (isCampBookingMode && campConfig && campConfig.active) return;
    if (fulfillment === "home" && !isPincodeServiceable(bookingData.pincode)) {
        showHomeUnavailableAlert();
        return;
    }
    const cluster = renderedLabClusters[clusterIdx];
    if (!cluster) return;
    cluster.items.forEach(ci => {
        if (cart[ci.originalIndex]) cart[ci.originalIndex].fulfillment = fulfillment;
    });
    localStorage.setItem("bhavyaCart", JSON.stringify(cart));
    renderLabAndFulfillmentSelector();
    calculateFinalBill();
}

function assignLabToCluster(clusterIdx, labId, rawLabel) {
    const cluster = renderedLabClusters[clusterIdx];
    if (!cluster) return;
    cluster.items.forEach(ci => {
        if (cart[ci.originalIndex]) {
            cart[ci.originalIndex].selected_lab_id = String(labId);
            cart[ci.originalIndex].selected_lab_name = rawLabel || labId;
        }
    });
    localStorage.setItem("bhavyaCart", JSON.stringify(cart));
    syncAllLabSlotsWithSelection();
    renderLabAndFulfillmentSelector();
    validateCheckout();
}

// =======================================================
// SELECTED PACKAGE / TESTS + DUPLICATE WARNING + ADD MORE SEARCH
// =======================================================
function refreshCheckoutUI() {
    autoAssignGroupLabs();
    renderSavedMembersList();
    renderSavedAddressesList();
    renderLabAndFulfillmentSelector();
    renderQuickDateAndSlots();
    renderSelectedPackageCartCard();
    renderDuplicateWarning();
    renderCartRecommendations();
    calculateFinalBill();
    validateCheckout();
}

function renderSelectedPackageCartCard() {
    const listEl = document.getElementById("selectedPackageCartList");
    const countTag = document.getElementById("selectedCartCountTag");
    if (!listEl) return;

    const totalItems = cart.reduce((sum, i) => sum + Number(i.qty || 1), 0);
    if (countTag) countTag.innerText = `${totalItems} Item${totalItems > 1 ? "s" : ""}`;

    listEl.innerHTML = cart.map((item, idx) => {
        const unitPrice = Number(item.price || 0);
        const liveSvc = findCatalogServiceById(item.service_id);
        const mrpUnit = Number(item.mrp_price || (liveSvc ? liveSvc.service_price : unitPrice) || unitPrice);
        const qty = Number(item.qty || 1);
        const linePrice = unitPrice * qty;
        const lineMrp = mrpUnit * qty;
        const offPct = lineMrp > linePrice ? Math.round(((lineMrp - linePrice) / lineMrp) * 100) : 0;

        const sId = String(item.service_id).replace(/'/g, "\\'");
        const safeName = String(item.service_name || "").replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const safeType = String(item.service_type || "").replace(/'/g, "\\'");

        const isFreeVip = isVipFreePackage(item.service_id);
        const offerLabel = isFreeVip
            ? "VIP COMPLIMENTARY"
            : (isSurpriseItem(item) ? "SURPRISE OFFER" : (isCurrentOrderVipEligible() ? "VIP MEMBER OFFER" : "EXCLUSIVE OFFER"));

        return `
        <div class="sel-item-card">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                <div style="flex:1; min-width:0;">
                    <div style="font-size:14.5px; font-weight:800; color:var(--text-main); line-height:1.35;">${escapeHtml(item.service_name)}</div>
                    ${item.selected_lab_name ? `<div style="font-size:11px; color:var(--text-muted); font-weight:600; margin-top:2px;"><i class="fas fa-flask" style="color:var(--teal);"></i> ${escapeHtml(item.selected_lab_name)}</div>` : ""}
                </div>
                <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
                    ${!isFreeVip && !isSurpriseItem(item) ? `
                    <div class="qty-control" style="height:28px; width:78px;">
                        <button type="button" onclick="updateQty('${sId}', -1, ${unitPrice}, '${safeName}', '${safeType}')">−</button>
                        <span class="qty-text" style="font-size:12.5px;">${qty}</span>
                        <button type="button" onclick="updateQty('${sId}', 1, ${unitPrice}, '${safeName}', '${safeType}')">+</button>
                    </div>` : ""}
                    <button type="button" onclick="removeCartItemByIndex(${idx})" style="background:var(--danger-soft); color:var(--danger); border:none; width:28px; height:28px; border-radius:7px; cursor:pointer;" title="Remove"><i class="fas fa-trash-alt" style="font-size:11px;"></i></button>
                </div>
            </div>

            <div class="offer-strip-row">
                <div class="offer-strip-left">${offPct > 0 ? `UPTO<br><strong style="font-size:13px;">${offPct}% OFF</strong>` : `SPECIAL<br><strong>RATE</strong>`}</div>
                <div class="offer-strip-right">
                    <span style="font-size:10px; display:block; font-weight:800;">${offerLabel}</span>
                    ${lineMrp > linePrice ? `<del style="font-size:11px; opacity:0.75; margin-right:4px;">₹${lineMrp}</del>` : ""}
                    <span style="font-size:14px;">₹${linePrice}</span>
                </div>
            </div>
        </div>`;
    }).join("");
}

// Duplicate Test / Package Detector (Qty > 1 OR Standalone Test Already Included Inside a Selected Package)
function renderDuplicateWarning() {
    const warnBox = document.getElementById("duplicateWarningBox");
    if (!warnBox) return;

    const warnings = [];
    const packagesInCart = [];
    const testsInCart = [];

    cart.forEach((item, idx) => {
        if (Number(item.qty || 1) > 1) {
            warnings.push({
                msg: `<strong>${escapeHtml(item.service_name)}</strong> is selected <b>${item.qty} times</b> for a single member.`,
                fixAction: `resetSingleQty(${idx})`,
                btnLabel: "Keep 1 Qty"
            });
        }

        const liveSvc = findCatalogServiceById(item.service_id);
        const t = String((liveSvc && liveSvc.service_type) || item.service_type || "").toLowerCase().trim();
        if (t === "profile" || t === "package" || t === "discount_profile") {
            const descBlob = `${String((liveSvc && liveSvc.description) || "").replace(/<[^>]+>/g, " , ")} , ${String((liveSvc && liveSvc.second_name) || "")}`.toLowerCase();
            packagesInCart.push({ idx, name: item.service_name, descBlob });
        } else if (!isVipFreePackage(item.service_id) && !isSurpriseItem(item)) {
            testsInCart.push({ idx, name: item.service_name, liveSvc });
        }
    });

    if (packagesInCart.length > 0 && testsInCart.length > 0) {
        testsInCart.forEach(tItem => {
            const rawName = String(tItem.name || "").toLowerCase().trim();
            const cleanBase = rawName.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
            const parenMatches = (rawName.match(/\(([^)]+)\)/g) || []).map(m => m.replace(/[()]/g, "").trim()).filter(x => x.length >= 3);
            const termsToCheck = [cleanBase, ...parenMatches].filter(t => t.length >= 3);

            for (const pkg of packagesInCart) {
                const isIncluded = termsToCheck.some(term => {
                    const rx = new RegExp(`(?:^|[\\s,(\\/\\-+])${escapeRegex(term)}(?:$|[\\s,)\\/\\-+])`, "i");
                    return rx.test(pkg.descBlob);
                });
                if (isIncluded) {
                    warnings.push({
                        msg: `Duplicate Alert: <strong>${escapeHtml(tItem.name)}</strong> is already included inside <strong>${escapeHtml(pkg.name)}</strong>!`,
                        fixAction: `removeCartItemByIndex(${tItem.idx})`,
                        btnLabel: `Remove ${escapeHtml(tItem.name)}`
                    });
                    break;
                }
            }
        });
    }

    if (warnings.length === 0) {
        warnBox.style.display = "none";
        return;
    }

    warnBox.innerHTML = warnings.map(w => `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
            <div style="flex:1; min-width:200px;"><i class="fas fa-exclamation-triangle"></i> ${w.msg}</div>
            <button type="button" onclick="${w.fixAction}" style="background:#dc2626; color:#ffffff; border:none; padding:6px 11px; border-radius:7px; font-size:11.5px; font-weight:800; cursor:pointer; white-space:nowrap;">${w.btnLabel}</button>
        </div>`).join("");
    warnBox.style.display = "block";
}

function resetSingleQty(idx) {
    if (cart[idx]) {
        cart[idx].qty = 1;
        localStorage.setItem("bhavyaCart", JSON.stringify(cart));
        updateCartUI();
        refreshCheckoutUI();
    }
}

// Add More Search Bar inside Cart
function focusCartAddMoreSearch() {
    const inp = document.getElementById("cartAddMoreInput");
    if (inp) {
        inp.focus();
        handleCartAddMoreSearch();
    }
}

function handleCartAddMoreSearch() {
    const inp = document.getElementById("cartAddMoreInput");
    const box = document.getElementById("cartAddMoreResults");
    if (!inp || !box) return;

    const query = inp.value.toLowerCase().trim();
    const pool = allServices.filter(s => !isVipFreePackage(s.service_id) && !isSurpriseItem(s));
    if (pool.length === 0) {
        box.style.display = "none";
        return;
    }

    const isPkgType = (s) => {
        const t = String(s.service_type || "").toLowerCase().trim();
        return t === "profile" || t === "package" || t === "discount_profile";
    };

    const renderRow = (m, isPkg, includesTag = false) => {
        const priceToShow = getEffectiveItemPrice(m, true);
        const mrpToShow = formatPrice(m.service_price);
        const sId = String(m.service_id).replace(/'/g, "\\'");
        const safeName = formatText(m.service_name).replace(/'/g, "\\'").replace(/"/g, "&quot;");
        const safeType = String(m.service_type || "").replace(/'/g, "\\'");
        const badge = isPkg ? `<span style="background:#e0f2fe;color:#0284c7;font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:5px;margin-left:5px;">PACKAGE</span>` : "";
        const incNote = (isPkg && includesTag) ? `<div style="font-size:10.5px;color:#059669;font-weight:700;margin-top:2px;"><i class="fas fa-check-circle"></i> Includes this test</div>` : "";

        const cartItem = cart.find(c => String(c.service_id) === String(m.service_id));
        const actionHtml = cartItem
            ? `<span style="font-size:11px; font-weight:800; color:var(--success); background:var(--success-soft); padding:4px 9px; border-radius:6px;">Added ✓</span>`
            : `<button type="button" class="suggest-add-btn" onclick="event.stopPropagation(); updateQty('${sId}', 1, ${priceToShow}, '${safeName}', '${safeType}'); handleCartAddMoreSearch();">+ Add</button>`;

        return `<div class="suggest-row">
                    <div class="suggest-left" onclick="openServiceDetailsById('${sId}')">
                        <span class="suggest-name">${escapeHtml(formatText(m.service_name))}${badge}</span>
                        <span class="suggest-price">₹${priceToShow} ${mrpToShow > priceToShow ? `<del style="color:#94a3b8; font-size:11px; margin-left:4px;">₹${mrpToShow}</del>` : ""}</span>
                        ${incNote}
                    </div>
                    ${actionHtml}
                </div>`;
    };

    let html = "";
    if (query.length === 0) {
        const keys = ["cbc", "thyroid", "hba1c", "vitamin d", "lipid", "full body"];
        const popular = [];
        keys.forEach(k => {
            const f = pool.find(s => !popular.includes(s) && String(s.service_name || "").toLowerCase().startsWith(k));
            if (f) popular.push(f);
        });
        (popular.length > 0 ? popular : pool).slice(0, 5).forEach(m => { html += renderRow(m, isPkgType(m), false); });
    } else {
        const ranked = (typeof window.bhavyaSmartSearch === "function")
            ? window.bhavyaSmartSearch(pool, query)
            : pool.filter(s => String(s.service_name || "").toLowerCase().includes(query));

        const tests = ranked.filter(s => !isPkgType(s)).slice(0, 5);
        const pkgMap = new Map();
        ranked.filter(s => isPkgType(s)).forEach(pkg => pkgMap.set(String(pkg.service_id), { pkg, includesTag: false }));

        if (query.length >= 2) {
            const qRx = new RegExp(`(?:^|[\\s,(\\/\\-+])${escapeRegex(query)}`, "i");
            pool.forEach(s => {
                if (!isPkgType(s)) return;
                const pid = String(s.service_id);
                const blob = `${String(s.description || "").replace(/<[^>]+>/g, " ")} ${String(s.second_name || "")}`.toLowerCase();
                if (qRx.test(blob)) {
                    if (pkgMap.has(pid)) pkgMap.get(pid).includesTag = true;
                    else pkgMap.set(pid, { pkg: s, includesTag: true });
                }
            });
        }
        const pkgs = Array.from(pkgMap.values()).slice(0, 4);

        if (tests.length === 0 && pkgs.length === 0) {
            box.innerHTML = `<div style="padding:12px; text-align:center; color:#64748b; font-size:12.5px;">No matching tests or packages found.</div>`;
            box.style.display = "block";
            return;
        }
        tests.forEach(m => { html += renderRow(m, false, false); });
        pkgs.forEach(x => { html += renderRow(x.pkg, true, x.includesTag); });
    }

    box.innerHTML = html;
    box.style.display = "block";
}

// =======================================================
// RECOMMENDED PACKAGES & TESTS AT BOTTOM OF CART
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
        const seen = new Set(topPackages.map(x => String(x.svc.service_id)));
        eligiblePool.filter(s => isPkgType(s) && !seen.has(String(s.service_id))).slice(0, 3 - topPackages.length)
            .forEach(svc => topPackages.push({ svc, score: 1, isPkg: true }));
    }
    if (topTests.length < 3) {
        const seen = new Set(topTests.map(x => String(x.svc.service_id)));
        eligiblePool.filter(s => !isPkgType(s) && !seen.has(String(s.service_id))).slice(0, 3 - topTests.length)
            .forEach(svc => topTests.push({ svc, score: 1, isPkg: false }));
    }

    const finalRecs = [...topPackages, ...topTests].slice(0, 8);
    if (finalRecs.length === 0) {
        container.style.display = "none";
        return;
    }

    const cardsHtml = finalRecs.map(({ svc, isPkg }) => {
        const priceToUse = getEffectiveItemPrice(svc, true);
        const mrp = formatPrice(svc.service_price);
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

        return `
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
                        <strong style="color:var(--success); font-size:14.5px;">₹${priceToUse}</strong>
                        ${mrp > priceToUse ? `<del style="color:#94a3b8; font-size:11px; margin-left:4px;">₹${mrp}</del>` : ""}
                    </div>
                    <button type="button" class="rec-add-btn" onclick="updateQty('${sId}', 1, ${priceToUse}, '${safeName}', '${safeType}')">+ Add</button>
                </div>
            </div>`;
    }).join("");

    container.innerHTML = `
        <div class="rec-section">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <h4 style="margin:0; font-size:13.5px; font-weight:800; color:var(--text-main);"><i class="fas fa-stethoscope" style="color:var(--teal); margin-right:6px;"></i> Recommended Packages &amp; Tests</h4>
            </div>
            <div class="rec-slider">${cardsHtml}</div>
        </div>`;
    container.style.display = "block";
}

// =======================================================
// PROMO CODE & REFERRAL CODE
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
            eligibleSubtotal += (Number(item.price || 0) * Number(item.qty || 1));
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

            const label = appliedPromo.discount_type === "percent" ? `${appliedPromo.discount_value}% OFF` : `₹${appliedPromo.discount_value} OFF`;
            msg.innerHTML = `<i class="fas fa-check-circle"></i> Coupon Applied! ${label} discount added.`;
            msg.style.color = "var(--success)";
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
            msg.style.color = "var(--success)";
            input.readOnly = true;
            btn.style.display = "none";
            if (remBtn) remBtn.style.display = "inline-block";
            calculateFinalBill();
            return;
        }

        msg.innerHTML = `<i class="fas fa-times-circle"></i> Coupon or Referral code not matched.`;
        msg.style.color = "var(--danger)";
    } catch (e) {
        msg.innerHTML = `<i class="fas fa-times-circle"></i> Unable to verify code right now.`;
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

// =======================================================
// BILL SUMMARY & SAVINGS ON THIS ORDER BREAKDOWN (IMAGE 2)
// =======================================================
function calculateFinalBill() {
    let subtotal = 0;
    let totalMrp = 0;
    let totalBasic = 0;
    let isHomeCollection = false;
    let hasVipPackage = false;
    const campActive = isCampBookingMode && campConfig && campConfig.active;
    const orderIsVip = isCurrentOrderVipEligible();

    const eligibleSubtotal = getEligibleReferralAndWalletSubtotal();

    cart.forEach(item => {
        const qty = Number(item.qty || 1);
        if (isVipFreePackage(item.service_id)) hasVipPackage = true;

        const liveSvc = findCatalogServiceById(item.service_id);
        const unitApplied = Number(item.price || 0);
        const unitMrp = Number(item.mrp_price || (liveSvc ? liveSvc.service_price : unitApplied) || unitApplied);
        const unitBasic = Number(item.basic_price || (liveSvc ? liveSvc.basic_price : unitApplied) || unitApplied);

        subtotal += unitApplied * qty;
        totalMrp += Math.max(unitMrp, unitApplied) * qty;
        totalBasic += Math.max(unitBasic, unitApplied) * qty;

        if (item.fulfillment === "home") isHomeCollection = true;
    });

    const stdCollectionFee = Number(appRules.home_collection_charge || 50);
    const freeLimit = orderIsVip ? Number(appRules.free_collection_limit_vip || 100) : Number(appRules.free_collection_limit_basic || 300);

    let collectionCharge = 0;
    let collectionSaved = 0;
    if (!campActive && isHomeCollection) {
        if (hasVipPackage || subtotal >= freeLimit) {
            collectionCharge = 0;
            collectionSaved = stdCollectionFee;
        } else {
            collectionCharge = stdCollectionFee;
            collectionSaved = 0;
        }
    }

    let walletUsed = 0;
    const walletCb = document.getElementById("useWalletCb");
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
        promoDiscount = appliedPromo.discount_type === "percent"
            ? Math.round((subtotal * appliedPromo.discount_value) / 100)
            : appliedPromo.discount_value;
        promoDiscount = Math.min(promoDiscount, Math.max(0, subtotal - walletUsed));
    }

    let actualRefDiscount = (!campActive && !appliedPromo) ? finalBill.refDiscount : 0;
    if (actualRefDiscount > 0) {
        if (eligibleSubtotal <= 0) actualRefDiscount = 0;
        else if ((eligibleSubtotal - walletUsed) < actualRefDiscount) actualRefDiscount = Math.max(0, eligibleSubtotal - walletUsed);
    }

    const extraDiscount = Math.round(walletUsed + actualRefDiscount + promoDiscount);
    const totalPayable = Math.max(0, Math.round(subtotal + collectionCharge - extraDiscount));

    finalBill.subtotal = subtotal;
    finalBill.totalMrp = totalMrp;
    finalBill.totalBasic = totalBasic;
    finalBill.collectionCharge = collectionCharge;
    finalBill.walletUsed = walletUsed;
    finalBill.promoDiscount = promoDiscount;
    finalBill.promoCode = promoCode;
    finalBill.totalPayable = totalPayable;

    // Update Bill Summary Card
    const mrpStrikeEl = document.getElementById("bsMrpStrike");
    const itemTotEl = document.getElementById("bsItemTotal");
    if (mrpStrikeEl) {
        mrpStrikeEl.innerText = "₹" + Math.round(totalMrp);
        mrpStrikeEl.style.display = totalMrp > subtotal ? "inline" : "none";
    }
    if (itemTotEl) itemTotEl.innerText = "₹" + Math.round(subtotal);

    const colHintEl = document.getElementById("bsCollectionUnlockHint");
    const colDispEl = document.getElementById("bsCollectionFeeDisplay");
    if (colHintEl && colDispEl) {
        if (!isHomeCollection || campActive) {
            colHintEl.innerText = campActive ? "Health Camp Desk Collection" : "Center Visit Selected";
            colDispEl.innerHTML = `<strong style="color:var(--success);">FREE</strong>`;
        } else if (collectionCharge === 0) {
            colHintEl.innerText = "";
            colDispEl.innerHTML = `<del style="color:#94a3b8; margin-right:4px;">₹${stdCollectionFee}</del><strong style="color:var(--success);">FREE</strong>`;
        } else {
            const remToUnlock = Math.max(1, Math.round(freeLimit - subtotal));
            colHintEl.innerText = `Free above ₹${freeLimit} (Unlock by adding ₹${remToUnlock} more)`;
            colDispEl.innerHTML = `<strong style="color:var(--text-main);">₹${collectionCharge}</strong>`;
        }
    }

    const vipSaved = orderIsVip ? Math.max(0, Math.round(totalBasic - subtotal)) : 0;
    const bsVipLine = document.getElementById("bsVipDiscountLine");
    const bsVipVal = document.getElementById("bsVipDiscountVal");
    if (bsVipLine && bsVipVal) {
        bsVipLine.style.display = vipSaved > 0 ? "flex" : "none";
        bsVipVal.innerText = `-₹${vipSaved}`;
    }

    const bsExtLine = document.getElementById("bsExtraDiscountLine");
    const bsExtVal = document.getElementById("bsExtraDiscountVal");
    if (bsExtLine && bsExtVal) {
        bsExtLine.style.display = extraDiscount > 0 ? "flex" : "none";
        bsExtVal.innerText = `-₹${extraDiscount}`;
    }

    const toPayStrike = document.getElementById("bsToPayStrike");
    const grandBaseline = Math.round(totalMrp + (isHomeCollection && !campActive ? stdCollectionFee : 0));
    if (toPayStrike) {
        toPayStrike.innerText = "₹" + grandBaseline;
        toPayStrike.style.display = grandBaseline > totalPayable ? "inline" : "none";
    }

    const sumTotalEl = document.getElementById("summaryTotalAmt");
    const botTotalEl = document.getElementById("totalAmt");
    if (sumTotalEl) sumTotalEl.innerText = totalPayable;
    if (botTotalEl) botTotalEl.innerText = totalPayable;

    // Update Savings on This Order Card
    const mrpDiscountOnly = Math.max(0, Math.round(totalMrp - totalBasic));
    const totalOrderSavings = Math.max(0, mrpDiscountOnly + vipSaved + collectionSaved + extraDiscount);

    const savCard = document.getElementById("savingsOrderCard");
    if (savCard) savCard.style.display = totalOrderSavings > 0 ? "block" : "none";

    const totSavEl = document.getElementById("totalOrderSavingsAmt");
    if (totSavEl) totSavEl.innerText = totalOrderSavings;

    const savMrpRow = document.getElementById("savMrpRow");
    const savMrpVal = document.getElementById("savMrpVal");
    if (savMrpRow && savMrpVal) {
        savMrpRow.style.display = mrpDiscountOnly > 0 ? "flex" : "none";
        savMrpVal.innerText = `₹${mrpDiscountOnly}`;
    }

    const savVipRow = document.getElementById("savVipRow");
    const savVipVal = document.getElementById("savVipVal");
    if (savVipRow && savVipVal) {
        savVipRow.style.display = vipSaved > 0 ? "flex" : "none";
        savVipVal.innerText = `₹${vipSaved}`;
    }

    const savColRow = document.getElementById("savCollectionRow");
    const savColVal = document.getElementById("savCollectionVal");
    if (savColRow && savColVal) {
        savColRow.style.display = collectionSaved > 0 ? "flex" : "none";
        savColVal.innerText = `₹${collectionSaved}`;
    }

    const savExtRow = document.getElementById("savExtraRow");
    const savExtVal = document.getElementById("savExtraVal");
    if (savExtRow && savExtVal) {
        savExtRow.style.display = extraDiscount > 0 ? "flex" : "none";
        savExtVal.innerText = `₹${extraDiscount}`;
    }
}

function validateCheckout() {
    const btn = document.getElementById("confirmBtn");
    if (!btn) return;

    const step1Done = document.getElementById("accStep1Card")?.classList.contains("done");
    const step2Done = document.getElementById("accStep2Card")?.classList.contains("done");
    const step3Done = document.getElementById("accStep3Card")?.classList.contains("done");
    const hasSlot = !!(activeSlotDate && activeSlotTime);

    btn.disabled = !(cart.length > 0 && step1Done && step2Done && step3Done && hasSlot);
}

// =======================================================
// TIME HELPERS
// =======================================================
function formatTime(mins) {
    let h = Math.floor(mins / 60);
    let m = mins % 60;
    let ampm = h >= 12 ? "PM" : "AM";
    let h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return `${h12.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")} ${ampm}`;
}

// =======================================================
// GPS LOCATION DETECTOR
// =======================================================
function detectPatientLocation() {
    const btn = document.getElementById("btnDetectLocation");
    const statusMsg = document.getElementById("locationStatusMsg");

    if (!navigator.geolocation) {
        statusMsg.style.color = "var(--danger)";
        statusMsg.innerText = "GPS not supported by your browser.";
        return;
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Detecting Location...';
    statusMsg.style.color = "var(--primary)";
    statusMsg.innerText = "Allow location access on your phone...";

    navigator.geolocation.getCurrentPosition(
        async (position) => {
            const lat = position.coords.latitude.toFixed(6);
            const lng = position.coords.longitude.toFixed(6);
            bookingData.lat = lat;
            bookingData.lng = lng;
            bookingData.map_link = `https://www.google.com/maps?q=${lat},${lng}`;

            try {
                const geo = (typeof window.bhavyaReverseGeocodeEnglish === "function")
                    ? await window.bhavyaReverseGeocodeEnglish(lat, lng)
                    : null;

                if (geo) {
                    if (geo.area) document.getElementById("newAddrArea").value = geo.area;
                    if (geo.fullAddress) document.getElementById("newAddrHouse").value = geo.fullAddress;
                    if (geo.city) document.getElementById("newAddrCity").value = geo.city;
                    if (geo.pincode) document.getElementById("newAddrPin").value = geo.pincode;

                    statusMsg.style.color = "var(--success)";
                    statusMsg.innerHTML = '<i class="fas fa-check-circle"></i> Location detected! Verify Area & House No. below.';
                } else {
                    statusMsg.style.color = "var(--warning)";
                    statusMsg.innerText = "GPS pin captured! Please fill Area & House No. below.";
                }
            } catch (e) {
                statusMsg.style.color = "var(--warning)";
                statusMsg.innerText = "GPS pin captured! Please fill Area & House No. below.";
            } finally {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-check"></i> Location Detected (Re-detect)';
            }
        },
        () => {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-crosshairs"></i> Detect Current GPS Location';
            statusMsg.style.color = "var(--danger)";
            statusMsg.innerText = "Location permission denied. Enter address manually below.";
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
}

// =======================================================
// FINALIZE BOOKING & SUBMIT TO FIRESTORE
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
        openAccordionStep(1);
        return showMsg("Please verify your mobile number in Step 1 first.", "Login Required");
    }

    const chosenMember = savedMembersStore.find(m => m.id === selectedMemberId);
    const chosenAddr = savedAddressesStore.find(a => a.id === selectedAddressId);
    if (!chosenMember || !chosenAddr || !activeSlotDate || !activeSlotTime) {
        return showMsg("Please complete Member, Address, and Appointment Slot steps before confirming.", "Incomplete Details");
    }

    applySelectedMemberToBookingData(chosenMember, false);
    applySelectedAddressToBookingData(chosenAddr, false);
    syncAllLabSlotsWithSelection();
    calculateFinalBill();

    const btn = document.getElementById("confirmBtn");
    const overlay = document.getElementById("loadingOverlay");
    btn.innerText = "Processing...";
    btn.disabled = true;
    if (overlay) overlay.style.display = "flex";

    try {
        const campActive = isCampBookingMode && campConfig && campConfig.active;
        const orderId = (campActive ? "CMP-" : "ORD-") + Date.now().toString().slice(-6);
        const customUserId = localStorage.getItem("bhavya_user_id") || generateCustomUserId(accountHolderName || bookingData.name, bookingData.mobile);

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
            let memberAssigned = item.vip_target_member || bookingData.name;

            if (isVipFreePackage(sidUp) && userPlanStatus === "vip" && !isBookingForOtherPatient) {
                const targetSet = sidUp === "VIP-FREE-002" ? claimedEcgSet : claimedBloodSet;
                const avail = vipMembersList.filter(m => !targetSet.has(String(m).trim().toLowerCase()));
                if (avail.length > 0) {
                    const pick = avail.find(m => String(m).toLowerCase() === String(memberAssigned).toLowerCase()) || avail[0];
                    memberAssigned = pick;
                    targetSet.add(String(pick).trim().toLowerCase());
                    if (sidUp === "VIP-FREE-002") newlyClaimedEcg.push(pick);
                    else newlyClaimedBlood.push(pick);
                }
            }

            return {
                ...item,
                vip_target_member: isVipFreePackage(sidUp) ? memberAssigned : "",
                mrp_price: Number(item.mrp_price ?? (liveSvc ? liveSvc.service_price : item.price)) || 0,
                basic_price: Number(item.basic_price ?? (liveSvc ? liveSvc.basic_price : item.price)) || 0,
                vip_price: Number(item.vip_price ?? (liveSvc ? liveSvc.vip_price : item.price)) || 0,
                lab_cost: Number(item.lab_cost ?? (liveSvc ? liveSvc.lab_cost : 0)) || 0
            };
        });

        const totalLabCost = enrichedCart.reduce((sum, item) => sum + ((Number(item.lab_cost) || 0) * (Number(item.qty) || 1)), 0);
        const effectivePricingTier = campActive ? "camp" : (isBookingForOtherPatient ? "basic" : userPlanStatus);
        const finalNetPayable = finalBill.totalPayable;

        await db.collection("bookings").doc(orderId).set({
            order_id: orderId,
            uid: authUser.uid,
            user_id: customUserId,
            booking_source: campActive ? "camp" : "online",
            camp_area: campActive ? (campConfig.area_name || "") : "",
            patient_name: bookingData.name,
            patient_dob: bookingData.dob || "",
            patient_age: bookingData.age,
            patient_gender: bookingData.gender,
            booked_for_other: !!bookingData.bookedForOther,
            account_holder_name: accountHolderName || bookingData.name,
            mobile: bookingData.mobile,
            email: bookingData.email || "",
            area: bookingData.area || "",
            city: bookingData.city,
            pincode: bookingData.pincode,
            address: bookingData.address,
            location_lat: bookingData.lat || "",
            location_lng: bookingData.lng || "",
            map_link: bookingData.map_link || "",
            pricing_tier: effectivePricingTier,
            is_vip_pending_booking: !campActive && !isBookingForOtherPatient && userPlanStatus === "pending",
            cart_items: enrichedCart,
            lab_slots: labSlots,
            fulfillment: campActive ? "center" : (enrichedCart.some(c => c.fulfillment === "home") ? "home" : "center"),
            total_mrp: finalBill.totalMrp,
            total_basic: finalBill.totalBasic,
            subtotal: finalBill.subtotal,
            collection_charge: finalBill.collectionCharge,
            wallet_used: finalBill.walletUsed,
            referral_discount: appliedRefDiscount,
            promo_code: finalBill.promoCode || "",
            promo_discount: finalBill.promoDiscount || 0,
            total_discount: (finalBill.walletUsed + appliedRefDiscount + (finalBill.promoDiscount || 0)),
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
            area: bookingData.area || "",
            city: bookingData.city,
            city_village: bookingData.city,
            pincode: bookingData.pincode,
            address: chosenAddr.house || bookingData.address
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
                <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(i.service_name)} (x${i.qty || 1})<br><small style="color:#64748b;">Lab: ${escapeHtml(i.selected_lab_name || "Bhavya Diagnostics")} (${escapeHtml(i.fulfillment || "home")})</small></td>
                <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;">₹${Number(i.price || 0) * Number(i.qty || 1)}</td>
            </tr>`).join("");

        const confirmationHtml = `
            <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                <div style="background:#0056b3;color:#ffffff;padding:18px 24px;">
                    <h2 style="margin:0;font-size:20px;">Bhavya Diagnostics — Booking Confirmed</h2>
                    <p style="margin:4px 0 0;font-size:13px;opacity:0.9;">Order ID: <b>${escapeHtml(orderId)}</b></p>
                </div>
                <div style="padding:20px 24px;color:#1e293b;">
                    <p>Dear <b>${escapeHtml(bookingData.name)}</b>,</p>
                    <p>Your diagnostic booking has been received and is currently <b>Pending Confirmation</b>.</p>
                    <p style="font-size:13px;line-height:1.6;background:#f8fafc;padding:12px;border-radius:8px;">
                        <b>Patient:</b> ${escapeHtml(bookingData.name)} (${escapeHtml(bookingData.age)} Yrs / ${escapeHtml(bookingData.gender)}) — ${escapeHtml(effectivePricingTier.toUpperCase())} Rate<br>
                        <b>Mobile:</b> +91 ${escapeHtml(bookingData.mobile)}<br>
                        <b>Address:</b> ${escapeHtml(bookingData.address)}, ${escapeHtml(bookingData.city.toUpperCase())} - ${escapeHtml(bookingData.pincode)}<br>
                        <b>Preferred Slot:</b> ${escapeHtml(activeSlotDate)} at ${escapeHtml(activeSlotTime)}<br>
                        <b>Payment Mode:</b> Cash / UPI on Collection Time / Center
                    </p>
                    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:12px;">
                        <thead><tr style="background:#f1f5f9;"><th style="padding:8px;text-align:left;">Test / Package</th><th style="padding:8px;text-align:right;">Amount</th></tr></thead>
                        <tbody>${itemsRowsHtml}</tbody>
                    </table>
                    <p style="text-align:right;font-size:16px;margin-top:14px;"><b>Total Payable: ₹${finalNetPayable}</b></p>
                </div>
            </div>`;

        const backgroundTasks = [
            savePatientToFirebase(patientUpdateObj),
            sendAutoEmail({
                type: "booking",
                to: ["booking@bhavyadiagnostics.com", "contact@bhavyadiagnostics.com"],
                subject: `New Booking: ${orderId} - ${bookingData.name} (₹${finalNetPayable})`,
                html: confirmationHtml
            }),
            queuePushNotification({
                uid: authUser.uid,
                mobile: bookingData.mobile,
                title: `Booking Confirmed (#${orderId})`,
                body: `Hi ${bookingData.name}, your booking for ₹${finalNetPayable} is received. Track status in your dashboard.`,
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

        cart = [];
        localStorage.removeItem("bhavyaCart");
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
// MODALS, VIP CLAIM & SURPRISE SCRATCH CARD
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
    const userId = localStorage.getItem("bhavya_user_id");
    if (userId) {
        window.location.href = "../vip/vip_member.html";
    } else {
        localStorage.setItem("pending_vip_redirect", "true");
        toggleView("cart");
    }
}

function claimVipPackage(pkgId, targetMember = "") {
    const id = String(pkgId || "VIP-FREE-001").toUpperCase();
    const eligible = getRemainingEligibleMembers(id);

    if (eligible.length === 0) {
        showMsg("All VIP members have already claimed this complimentary package.", "Already Claimed");
        return;
    }

    const chosenMember = (targetMember && eligible.some(m => m.toLowerCase() === targetMember.toLowerCase()))
        ? eligible.find(m => m.toLowerCase() === targetMember.toLowerCase())
        : eligible[0];

    selectedVipClaimMember = chosenMember;
    isBookingForOtherPatient = false;

    const existingIdx = cart.findIndex(c => String(c.service_id).toUpperCase() === id);
    const service = findCatalogServiceById(id);
    const defaultName = id === "VIP-FREE-002"
        ? "VIP Package: ECG + PFT + 50+ Body Parameters"
        : "VIP Package: Platinum Blood Health Package";
    const defaultType = id === "VIP-FREE-002" ? "ecg" : "profile";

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
            service_type: service ? service.service_type : defaultType,
            labs: service ? (service.labs || "") : (id === "VIP-FREE-002" ? "Bhavya Diagnostics" : ""),
            lab_cost: service ? (Number(service.lab_cost) || 0) : 0
        });
    } else {
        cart[existingIdx].vip_target_member = chosenMember;
    }

    localStorage.setItem("bhavyaCart", JSON.stringify(cart));
    updateCartUI();
    showToast(`VIP Package selected for ${chosenMember}!`, "success");
    toggleView("cart");
}

// Surprise Scratch Card (Connected to Google Sheet Column R Labs)
let surpriseService = null;
let isScratched = false;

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

    let eligibleTypes = ["pathology", "test", "blood test", "profile", "package", "discount_profile"];
    let hasEligibleService = cart.some(item => eligibleTypes.includes(String(item.service_type || "").toLowerCase().trim()));
    let nonDuplicateSurprises = getEligibleSurpriseTests();

    banner.style.display = (hasEligibleService && nonDuplicateSurprises.length > 0) ? "flex" : "none";
}

function openSurpriseModal() {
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
    const canHome = !campActive && isPincodeServiceable(bookingData.pincode) && isSurpriseHomeEligible(surpriseService);

    cart.push({
        service_id: "SURP-" + surpriseService.service_id,
        service_name: "🎁 Surprise: " + formatText(surpriseService.service_name),
        price: 100,
        mrp_price: Number(surpriseService.service_price || surpriseService.basic_price || 500),
        basic_price: Number(surpriseService.basic_price || surpriseService.service_price || 500),
        vip_price: 100,
        qty: 1,
        service_type: "surprise_package",
        labs: surpriseService.labs || "",
        selected_lab_id: chosenLab.lab_id,
        selected_lab_name: chosenLab.raw_label,
        fulfillment: canHome ? "home" : "center",
        lab_cost: Number(surpriseService.lab_cost) || 0
    });

    localStorage.setItem("bhavyaCart", JSON.stringify(cart));
    document.getElementById("scratchSuccessMsg").style.display = "block";
    showToast("Surprise Test added for ₹100!", "success");

    setTimeout(() => {
        document.getElementById("scratchModal").classList.remove("active");
        updateCartUI();
        refreshCheckoutUI();
    }, 1100);
}
