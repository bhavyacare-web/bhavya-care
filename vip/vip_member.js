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

// State
let currentUser = null;
let currentPatient = null;
let sheetRules = {};
let campConfig = { active: false, area_name: "", camp_date: "", vip_1_price: 0, vip_2_price: 0 };
let isCampVipMode = false;

let regularPrice1 = 2000;
let regularPrice2 = 3600;
let selectedMemberCount = 1;
let selectedPayMode = "online_upi";
let isPincodeVerified = false;
let isPincodeHomeEligible = true;
let vipCenterVisitConfirmed = false;

let vipGeoData = { lat: "", lng: "", map_link: "" };

let appliedPromo = null;    // { code, discount_type, discount_value, min_order }
let appliedReferral = null; // { code, referrer_uid, referrer_user_id } (₹0 instant discount; ₹100+₹100 wallet on activation)
let uploadedScreenshotBase64 = "";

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

function generateCustomUserId(name, mobile) {
    const cleanName = String(name || "USR").replace(/[^a-zA-Z]/g, "").toUpperCase();
    const prefix = (cleanName + "XXX").slice(0, 3);
    const digits = String(mobile || "").replace(/\D/g, "").slice(-4) || Math.floor(1000 + Math.random() * 9000);
    return prefix + digits;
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

// =======================================================
// 2. INITIALIZATION & AUTH CHECK
// =======================================================
document.addEventListener("DOMContentLoaded", () => {
    const urlParams = new URLSearchParams(window.location.search);
    const modeParam = String(urlParams.get("mode") || "").toLowerCase();
    if (modeParam === "camp" || sessionStorage.getItem("bhavya_vip_camp_mode") === "true") {
        isCampVipMode = true;
    }

    bindScreenshotInput();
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

function startPatientAndRequestListeners(user) {
    if (!db || !user) return;

    db.collection("patients").doc(user.uid).onSnapshot((doc) => {
        if (!doc.exists) return;
        currentPatient = doc.data();

        const plan = String(currentPatient.current_plan_status || currentPatient.plan || "basic").toLowerCase().trim();
        const pName = currentPatient.name || currentPatient.patient_name || localStorage.getItem("bhavya_name") || "";
        const pMobile = String(currentPatient.mobile || currentPatient.mobile_number || user.phoneNumber || "").replace(/^\+91/, "");
        const pEmail = currentPatient.email || "";

        // Separate Address fields from Patient Profile
        const pArea = currentPatient.area || "";
        const pAddr = currentPatient.address || "";
        const pCity = currentPatient.city || currentPatient.city_village || "";
        const pDistrict = currentPatient.district || "";
        const pState = currentPatient.state || "";
        const pPin = String(currentPatient.pincode || "").replace(/\D/g, "").slice(0, 6);

        vipGeoData = {
            lat: currentPatient.location_lat || "",
            lng: currentPatient.location_lng || "",
            map_link: currentPatient.map_link || ""
        };

        const shortId = generateCustomUserId(pName, pMobile);
        const pUserId = (currentPatient.user_id && currentPatient.user_id.length <= 12) ? currentPatient.user_id : shortId;
        const pRefCode = (currentPatient.referral_code && currentPatient.referral_code.length <= 12) ? currentPatient.referral_code : pUserId;
        syncPublicReferralCode(pRefCode, user.uid, pUserId);

        const m1El = document.getElementById("member1Name");
        if (m1El && !m1El.value) m1El.value = pName;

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

        if (plan === "vip" || plan === "pending") {
            showExistingVipStatus(plan, currentPatient);
        } else {
            document.getElementById("vipStatusScreen").style.display = "none";
            document.getElementById("vipFormContainer").style.display = "block";
        }
    });
}

function showExistingVipStatus(plan, patient) {
    document.getElementById("vipFormContainer").style.display = "none";
    const screen = document.getElementById("vipStatusScreen");
    screen.style.display = "block";

    const iconBox = document.getElementById("vsIconCircle");
    const titleEl = document.getElementById("vsTitle");
    const msgEl = document.getElementById("vsMessage");
    const detailsBox = document.getElementById("vsDetailsBox");

    const vd = patient.vip_details || {};
    const members = Array.isArray(patient.vipMembers) && patient.vipMembers.length > 0
        ? patient.vipMembers.join(", ")
        : (patient.name || "Member");
    const centerOnlyNote = vd.fulfillment_mode === "center_only"
        ? `<div><strong>Service Mode:</strong> Center Visit Only (Bhavya Diagnostics, Main Jhajjar Road, Bahadurgarh)</div>`
        : "";
    const campPendingNote = vd.camp_mode_applied
        ? `<div style="margin-top:8px; background:#fffbeb; border:1px solid #f59e0b; color:#92400e; padding:9px 11px; border-radius:9px; font-size:12px; font-weight:700;">Payment must be made at the camp only. Home collection will not be available. VIP membership will be activated only after visiting the camp.</div>`
        : "";

    if (plan === "vip") {
        iconBox.style.background = "var(--success-soft)";
        iconBox.style.color = "#059669";
        iconBox.innerHTML = '<i class="fas fa-crown"></i>';
        titleEl.innerText = "Your Bhavya VIP Membership is ACTIVE!";
        msgEl.innerText = "You can claim your complimentary Blood Package, ECG/PFT/50+ Body Parameters, and download your Official VIP ID Card from your dashboard.";
        detailsBox.innerHTML = `
            <div><strong>Covered Members:</strong> ${escapeHtml(members)}</div>
            <div><strong>Valid From:</strong> ${escapeHtml(vd.start_date || "Active")}</div>
            <div><strong>Valid Till:</strong> ${escapeHtml(vd.end_date || "1 Year")}</div>
            ${centerOnlyNote}
        `;
    } else {
        iconBox.style.background = "var(--gold-soft)";
        iconBox.style.color = "#d97706";
        iconBox.innerHTML = '<i class="fas fa-hourglass-half"></i>';
        titleEl.innerText = "VIP Application Pending Verification";
        msgEl.innerText = "Your VIP application has been received! Once our team verifies your payment (or after your visit at the Camp / Center), your VIP card and free packages will unlock immediately.";
        detailsBox.innerHTML = `
            <div><strong>Covered Members:</strong> ${escapeHtml(members)}</div>
            <div><strong>Status:</strong> <span style="color:#d97706; font-weight:800;">Pending Admin Approval</span></div>
            ${centerOnlyNote}
            ${campPendingNote}
            <div style="margin-top:6px; font-size:12px; color:#92400e;">Need instant activation? Call/WhatsApp <strong>89501 12467</strong>.</div>
        `;
    }
}

// =======================================================
// 3. GPS LOCATION DETECTOR (ENGLISH ONLY — SAME AS PROFILE)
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
// 4. LIVE HEALTH CAMP LISTENER (APPLIES ONLY IN CAMP VIP MODE)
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
            : { active: false, area_name: "", camp_date: "", vip_1_price: 0, vip_2_price: 0 };
        try { localStorage.setItem("bhavya_camp_mode_cache", JSON.stringify(campConfig)); } catch (e) {}
        if (!campConfig.active) {
            isCampVipMode = false;
            sessionStorage.removeItem("bhavya_vip_camp_mode");
        }
        applyCampVipPricingUI();
    }, (err) => console.warn("Camp VIP listener:", err.message));
}

function isCampVipOfferActiveForPlan(memberCount) {
    if (!isCampVipMode || !campConfig || campConfig.active !== true) return false;
    const campVal = memberCount === 2 ? Number(campConfig.vip_2_price || 0) : Number(campConfig.vip_1_price || 0);
    return campVal > 0;
}

function isAnyCampVipActive() {
    if (!isCampVipMode || !campConfig || campConfig.active !== true) return false;
    return Number(campConfig.vip_1_price || 0) > 0 || Number(campConfig.vip_2_price || 0) > 0;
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
                if (p1 > 0) regularPrice1 = p1;
                if (p2 > 0) regularPrice2 = p2;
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
    const payOptCamp = document.getElementById("payOptCamp");
    const payCampDesc = document.getElementById("payCampDeskDesc");

    const anyCampOn = isCampVipMode && campConfig && campConfig.active === true;
    const anyCampVipPrice = isAnyCampVipActive();
    const area = String(campConfig.area_name || "Bahadurgarh").trim();
    const timing = String(campConfig.camp_date || "").trim();

    if (campBanner) {
        if (anyCampOn && anyCampVipPrice) {
            campBanner.style.display = "block";
            if (campTitle) campTitle.innerText = `Health Camp Live at ${area} — Special VIP Rates!`;
            if (campSub) campSub.innerText = timing
                ? `${timing} • Payment must be made at the camp only. VIP membership will be activated only after visiting the camp.`
                : "Payment must be made at the camp only. Home collection will not be available. VIP membership will be activated only after visiting the camp.";
        } else {
            campBanner.style.display = "none";
        }
    }

    if (payOptCamp) {
        payOptCamp.style.display = anyCampOn ? "flex" : "none";
        if (anyCampOn) {
            if (payCampDesc) {
                payCampDesc.innerText = `Payment must be made at the Health Camp (${area}) only. VIP membership will be activated only after visiting the camp.`;
            }
            selectPayMode("camp_desk");
        } else if (selectedPayMode === "camp_desk") {
            selectPayMode("online_upi");
        }
    }

    // Update Plan 1 Card
    const card1 = document.getElementById("planCard1");
    const tag1 = document.getElementById("planTag1");
    const camp1 = Number(campConfig.vip_1_price || 0);
    const hasCamp1 = anyCampOn && camp1 > 0;

    if (card1) card1.classList.toggle("camp-active", hasCamp1);
    if (tag1) {
        tag1.className = hasCamp1 ? "plan-tag camp" : "plan-tag";
        tag1.innerText = hasCamp1 ? "Camp Rate" : "Individual";
    }
    document.getElementById("plan1Mrp").innerText = (hasCamp1 && regularPrice1 > camp1) ? `Regular: ₹${regularPrice1.toLocaleString("en-IN")}` : "";
    document.getElementById("plan1Price").innerText = `₹${(hasCamp1 ? camp1 : regularPrice1).toLocaleString("en-IN")}`;
    document.getElementById("plan1Save").innerText = (hasCamp1 && regularPrice1 > camp1)
        ? `Save ₹${(regularPrice1 - camp1).toLocaleString("en-IN")} at Health Camp!`
        : "1 Year Full VIP Benefits";

    // Update Plan 2 Card
    const card2 = document.getElementById("planCard2");
    const tag2 = document.getElementById("planTag2");
    const camp2 = Number(campConfig.vip_2_price || 0);
    const hasCamp2 = anyCampOn && camp2 > 0;

    if (card2) card2.classList.toggle("camp-active", hasCamp2);
    if (tag2) {
        tag2.className = hasCamp2 ? "plan-tag camp" : "plan-tag";
        tag2.innerText = hasCamp2 ? "Camp Rate" : "Best Value";
    }
    document.getElementById("plan2Mrp").innerText = (hasCamp2 && regularPrice2 > camp2) ? `Regular: ₹${regularPrice2.toLocaleString("en-IN")}` : "";
    document.getElementById("plan2Price").innerText = `₹${(hasCamp2 ? camp2 : regularPrice2).toLocaleString("en-IN")}`;
    document.getElementById("plan2Save").innerText = (hasCamp2 && regularPrice2 > camp2)
        ? `Save ₹${(regularPrice2 - camp2).toLocaleString("en-IN")} at Health Camp!`
        : "Ideal for Couples / Parents";

    const currentPlanHasCamp = isCampVipOfferActiveForPlan(selectedMemberCount);
    if (campBadgeSmall) campBadgeSmall.style.display = currentPlanHasCamp ? "inline-block" : "none";

    const noStackNote = document.getElementById("campNoStackNote");
    const codeWrap = document.getElementById("vipCodeInputWrap");
    if (noStackNote && codeWrap) {
        noStackNote.style.display = currentPlanHasCamp ? "block" : "none";
        codeWrap.style.display = currentPlanHasCamp ? "none" : "block";
    }

    if (currentPlanHasCamp) {
        appliedPromo = null;
        appliedReferral = null;
    }

    updateVipBillSummary();
}

function selectVipPlan(memberCount) {
    selectedMemberCount = memberCount;
    document.getElementById("planCard1").classList.toggle("selected", memberCount === 1);
    document.getElementById("planCard2").classList.toggle("selected", memberCount === 2);
    document.getElementById("member2Wrap").style.display = memberCount === 2 ? "block" : "none";
    applyCampVipPricingUI();
}

function selectPayMode(mode) {
    selectedPayMode = mode;
    const map = {
        camp_desk: { el: "payOptCamp", radio: "radioCampDesk" },
        online_upi: { el: "payOptOnline", radio: "radioOnlineUpi" },
        center_cash: { el: "payOptCenter", radio: "radioCenterCash" }
    };

    Object.keys(map).forEach(k => {
        const opt = document.getElementById(map[k].el);
        const rad = document.getElementById(map[k].radio);
        if (opt) opt.classList.toggle("selected", k === mode);
        if (rad) rad.checked = (k === mode);
    });

    const upiBox = document.getElementById("onlineUpiBox");
    if (upiBox) upiBox.style.display = mode === "online_upi" ? "block" : "none";
}

// =======================================================
// 5. PINCODE CHECK (CENTER VISIT FALLBACK + BAHADURGARH ADDRESS)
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
// 6. PROMO CODE & VIP REFERRAL (₹0 DISCOUNT -> ₹100 + ₹100 WALLET REWARD)
// =======================================================
async function applyVipPromoOrRef() {
    if (isCampVipOfferActiveForPlan(selectedMemberCount)) return;

    const input = document.getElementById("vipCodeInput");
    const code = input.value.trim().toUpperCase();
    const msg = document.getElementById("vipCodeMsg");
    const btnApply = document.getElementById("btnApplyVipCode");
    const btnRemove = document.getElementById("btnRemoveVipCode");

    if (!code) {
        msg.style.color = "var(--danger)";
        msg.innerText = "Please enter a Promo or Referral Code.";
        return;
    }

    btnApply.disabled = true;
    btnApply.innerText = "Checking...";

    try {
        if (!db) throw new Error("Service unavailable");
        const basePrice = selectedMemberCount === 2 ? regularPrice2 : regularPrice1;

        // 1. Check Promo Codes collection
        const promoDoc = await db.collection("promo_codes").doc(code).get();
        if (promoDoc.exists) {
            const p = promoDoc.data();
            const st = String(p.status || "inactive").toLowerCase();
            const applyOn = String(p.apply_on || "all").toLowerCase();
            const minOrder = Number(p.min_order || 0);

            if (st !== "active" || (applyOn !== "vip" && applyOn !== "all")) {
                msg.style.color = "var(--danger)";
                msg.innerText = "This promo code is expired or not valid for VIP Membership.";
                return;
            }
            if (basePrice < minOrder) {
                msg.style.color = "var(--danger)";
                msg.innerText = `Minimum plan value ₹${minOrder} required for this code.`;
                return;
            }

            appliedPromo = {
                code: code,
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

        // 2. Check Referral Code (₹100 Self Wallet + ₹100 Referrer Wallet on VIP Completion)
        const allowSelf = String(sheetRules.allow_self_referral || "FALSE").toUpperCase() === "TRUE";
        const myId = String((currentPatient && (currentPatient.referral_code || currentPatient.user_id)) || localStorage.getItem("bhavya_user_id") || "").toUpperCase();
        if (!allowSelf && myId && code === myId) {
            msg.style.color = "var(--danger)";
            msg.innerText = "You cannot use your own referral code.";
            return;
        }

        const refDocSnap = await db.collection("referral_codes").doc(code).get();
        if (refDocSnap.exists) {
            const refData = refDocSnap.data();
            if (!allowSelf && currentUser && refData.uid === currentUser.uid) {
                msg.style.color = "var(--danger)";
                msg.innerText = "You cannot use your own referral code.";
                return;
            }

            appliedReferral = {
                code: code,
                referrer_uid: refData.uid || "",
                referrer_user_id: refData.user_id || code
            };
            appliedPromo = null;

            msg.style.color = "var(--success-dark)";
            msg.innerHTML = `<i class="fas fa-check-circle"></i> Referral Code Applied! ₹${VIP_REFERRAL_SELF_REWARD} will be added to your wallet &amp; ₹${VIP_REFERRAL_REFERRER_REWARD} to your referrer's wallet once VIP membership is activated.`;
            input.readOnly = true;
            btnApply.style.display = "none";
            btnRemove.style.display = "inline-block";
            updateVipBillSummary();
            return;
        }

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
// 7. BILL CALCULATION & SCREENSHOT COMPRESSION
// =======================================================
function getComputedVipBill() {
    const baseFee = selectedMemberCount === 2 ? regularPrice2 : regularPrice1;
    const campRate = selectedMemberCount === 2 ? Number(campConfig.vip_2_price || 0) : Number(campConfig.vip_1_price || 0);
    const hasCampRate = isCampVipMode && campConfig && campConfig.active === true && campRate > 0;

    let discount = 0;
    let discountLabel = "";

    if (hasCampRate) {
        discount = Math.max(0, baseFee - campRate);
        discountLabel = `Health Camp Offer (${campConfig.area_name || "Camp"})`;
        return { baseFee, discount, discountLabel, finalPayable: campRate, isCampRateApplied: true };
    }

    if (appliedPromo) {
        discount = appliedPromo.discount_type === "percent"
            ? Math.round((baseFee * appliedPromo.discount_value) / 100)
            : appliedPromo.discount_value;
        discount = Math.min(discount, baseFee);
        discountLabel = `Promo Code (${appliedPromo.code})`;
    }

    const finalPayable = Math.max(0, baseFee - discount);
    return { baseFee, discount, discountLabel, finalPayable, isCampRateApplied: false };
}

function updateVipBillSummary() {
    const bill = getComputedVipBill();
    document.getElementById("sumPlanLabel").innerText = selectedMemberCount === 2 ? "2 Members Family VIP Plan" : "1 Member Individual VIP Plan";
    document.getElementById("sumBasePrice").innerText = `₹${bill.baseFee.toLocaleString("en-IN")}`;

    const modeEl = document.getElementById("sumCollectionMode");
    if (modeEl) {
        if (bill.isCampRateApplied) {
            modeEl.innerText = `Camp Visit Only (${campConfig.area_name || "Camp"})`;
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
    if (bill.discount > 0) {
        discRow.style.display = "flex";
        document.getElementById("sumDiscountLabel").innerText = bill.discountLabel + ":";
        document.getElementById("sumDiscountVal").innerText = `-₹${bill.discount.toLocaleString("en-IN")}`;
    } else if (appliedReferral) {
        discRow.style.display = "flex";
        document.getElementById("sumDiscountLabel").innerText = `Referral Bonus (${appliedReferral.code}):`;
        document.getElementById("sumDiscountVal").innerText = `+₹${VIP_REFERRAL_SELF_REWARD} Wallet on Activation`;
    } else {
        discRow.style.display = "none";
    }

    document.getElementById("sumFinalPayable").innerText = bill.finalPayable.toLocaleString("en-IN");
}

function bindScreenshotInput() {
    const fileEl = document.getElementById("vipSsFile");
    if (!fileEl) return;
    fileEl.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) { uploadedScreenshotBase64 = ""; return; }
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (ev) => {
            const img = new Image();
            img.src = ev.target.result;
            img.onload = () => {
                const canvas = document.createElement("canvas");
                const maxW = 700;
                const scale = img.width > maxW ? (maxW / img.width) : 1;
                canvas.width = img.width * scale;
                canvas.height = img.height * scale;
                canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
                uploadedScreenshotBase64 = canvas.toDataURL("image/jpeg", 0.68);
            };
        };
    });
}

// =======================================================
// 8. SUBMIT VIP APPLICATION (SAVES SEPARATE ADDRESS FIELDS)
// =======================================================
async function submitVipApplication() {
    if (!db || !currentUser) {
        return showMsg("Please login again to submit your VIP application.", "Login Required");
    }

    const m1 = document.getElementById("member1Name").value.trim();
    const m2 = document.getElementById("member2Name").value.trim();
    const mobile = document.getElementById("vipMobile").value.trim();
    const email = document.getElementById("vipEmail").value.trim().toLowerCase();

    const area = document.getElementById("vipArea").value.trim();
    const addressLine = document.getElementById("vipAddress").value.trim();
    const city = document.getElementById("vipCity").value.trim();
    const district = document.getElementById("vipDistrict").value.trim();
    const state = document.getElementById("vipState").value.trim();
    const pincode = document.getElementById("vipPincode").value.trim().replace(/\D/g, "");
    const utr = document.getElementById("vipUtrInput").value.trim();

    if (!m1) return showMsg("Please enter Member 1 Full Name.", "Name Required");
    if (selectedMemberCount === 2 && !m2) return showMsg("Please enter Member 2 Full Name for the 2-Member Family Plan.", "Member 2 Required");
    if (!area) return showMsg("Please enter your Sector / Colony / Local Area.", "Area Required");
    if (!addressLine) return showMsg("Please enter your House No, Street & Landmark.", "Address Required");
    if (!city) return showMsg("Please enter your City / Town.", "City Required");

    const pinValid = verifyVipPincode(false);
    if (!pinValid) {
        return showMsg("Please enter a valid 6-digit pincode (or confirm Center Visit if your pincode is outside home collection area).", "Pincode / Mode Required");
    }

    if (selectedPayMode === "online_upi" && !utr && !uploadedScreenshotBase64) {
        return showMsg("Please enter the UPI Transaction ID / UTR or upload your payment screenshot.", "Payment Proof Required");
    }

    const btn = document.getElementById("btnSubmitVipApp");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting Application...';

    try {
        const bill = getComputedVipBill();
        const userId = (currentPatient && currentPatient.user_id) || localStorage.getItem("bhavya_user_id") || generateCustomUserId(m1, mobile);
        const membersArray = selectedMemberCount === 2 ? [m1, m2] : [m1];
        const fulfillmentMode = bill.isCampRateApplied
            ? "camp_only"
            : (isPincodeHomeEligible ? "home_or_center" : "center_only");

        const fullFormattedAddress = [addressLine, area, city, district, state].filter(Boolean).join(", ");

        const payModeLabels = {
            camp_desk: `Pay at Health Camp (${campConfig.area_name || "Camp Desk"})`,
            online_upi: "Online UPI Transfer",
            center_cash: "Pay at Center / Collection"
        };

        const vipDetailsObj = {
            member_count: selectedMemberCount,
            member1_name: m1,
            member1_id: `${userId}_M1`,
            member2_name: selectedMemberCount === 2 ? m2 : "",
            member2_id: selectedMemberCount === 2 ? `${userId}_M2` : "",
            vip_status: "pending",
            fulfillment_mode: fulfillmentMode,
            camp_mode_applied: bill.isCampRateApplied,
            camp_area: bill.isCampRateApplied ? (campConfig.area_name || "") : ""
        };

        // 1. Save VIP Request Document
        const reqPayload = {
            uid: currentUser.uid,
            user_id: userId,
            patient_name: m1,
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
            members: membersArray,
            member_count: selectedMemberCount,
            regular_price: bill.baseFee,
            discount_amount: bill.discount,
            amount_paid: bill.finalPayable,
            booking_source: bill.isCampRateApplied ? "camp" : "online",
            camp_mode_applied: bill.isCampRateApplied,
            camp_area: bill.isCampRateApplied ? (campConfig.area_name || "") : "",
            promo_code_used: (!bill.isCampRateApplied && appliedPromo) ? appliedPromo.code : "",
            referral_code_used: (!bill.isCampRateApplied && appliedReferral) ? appliedReferral.code : "",
            referrer_uid: (!bill.isCampRateApplied && appliedReferral) ? appliedReferral.referrer_uid : "",
            referrer_user_id: (!bill.isCampRateApplied && appliedReferral) ? appliedReferral.referrer_user_id : "",
            vip_ref_self_bonus: (!bill.isCampRateApplied && appliedReferral) ? VIP_REFERRAL_SELF_REWARD : 0,
            vip_ref_referrer_bonus: (!bill.isCampRateApplied && appliedReferral) ? VIP_REFERRAL_REFERRER_REWARD : 0,
            vip_referral_credited: false,
            payment_mode: selectedPayMode,
            payment_mode_label: payModeLabels[selectedPayMode] || selectedPayMode,
            payment_id: selectedPayMode === "online_upi" ? (utr || "Screenshot Attached") : payModeLabels[selectedPayMode],
            payment_screenshot: selectedPayMode === "online_upi" ? uploadedScreenshotBase64 : "",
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

        // 2. Sync Separate Address Fields & Pending VIP Status on Patient Profile
        const patientUpdate = {
            user_id: userId,
            referral_code: (currentPatient && currentPatient.referral_code) || userId,
            name: m1,
            patient_name: m1,
            email: email || (currentPatient && currentPatient.email) || "",
            area: area,
            address: addressLine,
            city: city,
            city_village: city,
            district: district,
            state: state,
            pincode: pincode,
            current_plan_status: "pending",
            plan: "pending",
            vipMembers: membersArray,
            vip_member_count: selectedMemberCount,
            vip_blood_claimed_by: [],
            vip_ecg_pft_claimed_by: [],
            vip_blood_pkg_remaining: selectedMemberCount,
            vip_ecg_pft_pkg_remaining: selectedMemberCount,
            vip_details: vipDetailsObj,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };

        if (vipGeoData.lat && vipGeoData.lng) {
            patientUpdate.location_lat = vipGeoData.lat;
            patientUpdate.location_lng = vipGeoData.lng;
            patientUpdate.map_link = vipGeoData.map_link;
        }

        await db.collection("patients").doc(currentUser.uid).set(patientUpdate, { merge: true });

        syncPublicReferralCode((currentPatient && currentPatient.referral_code) || userId, currentUser.uid, userId);

        if (!bill.isCampRateApplied && appliedPromo && appliedPromo.code) {
            db.collection("promo_codes").doc(appliedPromo.code).update({
                used_count: firebase.firestore.FieldValue.increment(1)
            }).catch(() => {});
        }

        const campWarningHtml = bill.isCampRateApplied
            ? `<p style="background:#fffbeb;border:1px solid #f59e0b;color:#92400e;padding:10px;border-radius:8px;font-size:12.5px;"><b>Important Camp Policy:</b> Payment must be made at the camp only. Home collection will not be available. VIP membership will be activated only after visiting the camp.</p>`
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
                    <h2 style="margin:0;font-size:19px;">👑 Bhavya VIP Membership Application</h2>
                    <p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">Applicant: <b>${escapeHtml(m1)}</b> (${escapeHtml(userId)})</p>
                </div>
                <div style="padding:18px 22px;color:#1e293b;font-size:13.5px;line-height:1.6;">
                    ${campWarningHtml}
                    ${centerNoteHtml}
                    <ul style="padding-left:18px;">
                        <li><b>Plan:</b> ${selectedMemberCount} Member${selectedMemberCount > 1 ? "s" : ""} VIP Plan ${bill.isCampRateApplied ? `(Health Camp: ${escapeHtml(campConfig.area_name || "Camp")})` : ""}</li>
                        <li><b>Covered Members:</b> ${escapeHtml(membersArray.join(", "))}</li>
                        <li><b>Mobile:</b> ${escapeHtml(mobile)}</li>
                        <li><b>Address:</b> ${escapeHtml(fullFormattedAddress)} - ${escapeHtml(pincode)}</li>
                        <li><b>Payable Amount:</b> ₹${bill.finalPayable}</li>
                        <li><b>Payment Mode:</b> ${escapeHtml(payModeLabels[selectedPayMode])} ${utr ? `(UTR: ${escapeHtml(utr)})` : ""}</li>
                        ${refRewardHtml}
                    </ul>
                    <p style="font-size:12px;color:#64748b;">Bhavya Diagnostics • Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh – 124507 • Helpline: 89501 12467</p>
                </div>
            </div>`;

        await sendAutoEmail({
            to: "contact@bhavyadiagnostics.com",
            subject: `👑 New VIP Application: ${m1} (${selectedMemberCount}M — ₹${bill.finalPayable})${bill.isCampRateApplied ? " [CAMP]" : ""}`,
            html: summaryHtml
        });

        if (email && email.includes("@")) {
            await sendAutoEmail({
                to: email,
                subject: "Bhavya VIP Application Received - Bhavya Diagnostics",
                html: summaryHtml
            });
        }

        queuePushNotification({
            uid: currentUser.uid,
            mobile: mobile,
            title: "VIP Application Received 👑",
            body: bill.isCampRateApplied
                ? "Your Camp VIP application is submitted. Visit the Health Camp desk to complete payment & activation."
                : "Your Bhavya VIP application is pending verification. Your VIP Card will unlock once approved.",
            url: "/patient_dashboard/patient_dashboard.html",
            type: "vip"
        });

        localStorage.setItem("bhavya_plan_cache", "pending");
        sessionStorage.removeItem("bhavya_vip_camp_mode");

        const finalAlertMsg = bill.isCampRateApplied
            ? `Camp VIP Application submitted for ${selectedMemberCount} Member Plan (₹${bill.finalPayable})!\n\nPayment must be made at the camp only. Home collection will not be available. VIP membership will be activated only after visiting the camp.`
            : `Application submitted for ${selectedMemberCount} Member VIP Plan (₹${bill.finalPayable})!\n\nOnce payment is verified by Admin, your VIP ID Card and complimentary packages will be unlocked.`;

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
