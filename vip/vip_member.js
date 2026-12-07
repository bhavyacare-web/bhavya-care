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
const CAMP_DEFAULT_EXTRA_MEMBER_PRICE = 1600;
const VIP_MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MAX_EXTRA_MEMBERS = 8; // Base 2 + 8 Extra = Up to 10 Family Members

// State
let currentUser = null;
let currentPatient = null;
let sheetRules = {};
let campConfig = { active: false, area_name: "", camp_date: "", vip_1_price: 0, vip_2_price: 0, vip_extra_member_price: CAMP_DEFAULT_EXTRA_MEMBER_PRICE };
let isCampVipMode = false;

let regularPrice1 = 2000;
let regularPrice2 = 3600;
let regularExtraMemberPrice = 1800;

let selectedBasePlan = 1; // 1 or 2
let extraMemberCount = 0; // 0, 1, 2... (3rd member onwards)
let vipMembersDraft = [{ name: "", dob: "", gender: "" }];

let selectedPayMode = "online_upi";
let isPincodeVerified = false;
let isPincodeHomeEligible = true;
let vipCenterVisitConfirmed = false;

let vipGeoData = { lat: "", lng: "", map_link: "" };

let appliedPromo = null;    // { code, discount_type, discount_value, min_order }
let appliedReferral = null; // { code, referrer_uid, referrer_user_id }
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

function getTotalSelectedMembers() {
    return selectedBasePlan + extraMemberCount;
}

function isCampVipActiveNow() {
    if (!isCampVipMode || !campConfig || campConfig.active !== true) return false;
    return Number(campConfig.vip_1_price || 0) > 0 || Number(campConfig.vip_2_price || 0) > 0;
}

function isCampVipOfferActiveForPlan(basePlanCount) {
    if (!isCampVipMode || !campConfig || campConfig.active !== true) return false;
    const campVal = basePlanCount === 2 ? Number(campConfig.vip_2_price || 0) : Number(campConfig.vip_1_price || 0);
    return campVal > 0;
}

function getActiveExtraMemberPrice() {
    if (isCampVipActiveNow()) {
        const customCampExtra = Number(campConfig.vip_extra_member_price || 0);
        return customCampExtra > 0 ? customCampExtra : CAMP_DEFAULT_EXTRA_MEMBER_PRICE;
    }
    return regularExtraMemberPrice;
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

    renderVipMembersFields();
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
        const pDob = currentPatient.dob || "";
        const pGender = currentPatient.gender || "";
        const pMobile = String(currentPatient.mobile || currentPatient.mobile_number || user.phoneNumber || "").replace(/^\+91/, "");
        const pEmail = currentPatient.email || "";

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
        ? `<div style="margin-top:8px; background:#fffbeb; border:1px solid #f59e0b; color:#92400e; padding:9px 11px; border-radius:9px; font-size:12px; font-weight:700;">Payment must be made at the camp desk only. VIP membership will be activated immediately after visiting the camp.</div>`
        : "";

    if (plan === "vip") {
        iconBox.style.background = "var(--success-soft)";
        iconBox.style.color = "#059669";
        iconBox.innerHTML = '<i class="fas fa-crown"></i>';
        titleEl.innerText = "Your Bhavya VIP Membership is ACTIVE!";
        msgEl.innerText = "Your VIP benefits and Official VIP ID Card are live in your dashboard. Registered VIP members are locked to protect your family membership.";
        detailsBox.innerHTML = `
            <div><strong>Plan:</strong> ${mCount} Member${mCount > 1 ? "s" : ""} VIP Plan</div>
            <div><strong>Covered Members (Locked):</strong> ${escapeHtml(members)}</div>
            <div><strong>Active Benefits:</strong> ${escapeHtml(benefitsList.join(" • ") || "VIP Member Discounts")}</div>
            <div><strong>Valid From:</strong> ${escapeHtml(vd.start_date || "Active")}</div>
            <div><strong>Valid Till:</strong> ${escapeHtml(vd.end_date || "1 Year")}</div>
            ${centerOnlyNote}
        `;
    } else {
        iconBox.style.background = "var(--gold-soft)";
        iconBox.style.color = "#d97706";
        iconBox.innerHTML = '<i class="fas fa-hourglass-half"></i>';
        titleEl.innerText = "VIP Application Pending Verification";
        msgEl.innerText = "Your VIP application has been received! Once our team verifies your payment (or after your visit at the Camp / Center), your VIP card and benefits will unlock immediately.";
        detailsBox.innerHTML = `
            <div><strong>Plan:</strong> ${mCount} Member${mCount > 1 ? "s" : ""} VIP Plan</div>
            <div><strong>Covered Members:</strong> ${escapeHtml(members)}</div>
            <div><strong>Status:</strong> <span style="color:#d97706; font-weight:800;">Pending Admin Approval</span></div>
            ${centerOnlyNote}
            ${campPendingNote}
            <div style="margin-top:6px; font-size:12px; color:#92400e;">Need instant activation? Call/WhatsApp <strong>89501 12467</strong>.</div>
        `;
    }
}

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
// 5. LIVE HEALTH CAMP LISTENER & CAMP-ONLY PRICING / PAYMENT UI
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
            sessionStorage.removeItem("bhavya_vip_camp_mode");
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
            if (campTitle) campTitle.innerText = `Health Camp Live at ${area} — Special Camp VIP Offer`;
            if (campSub) campSub.innerText = timing
                ? `${timing} • Payment at Health Camp desk only. Full 1-Year VIP benefits unlocked after visiting the camp.`
                : "Payment at Health Camp desk only. Full 1-Year VIP benefits unlocked after visiting the camp.";
        } else {
            campBanner.style.display = "none";
        }
    }

    if (heroBadge) {
        heroBadge.innerHTML = campVipActive
            ? `<i class="fas fa-campground"></i> Special Health Camp VIP Membership`
            : `<i class="fas fa-crown"></i> Bhavya VIP Privilege Membership`;
    }

    if (step1Heading) {
        step1Heading.innerText = campVipActive ? "Choose Your Camp VIP Plan" : "Choose Your VIP Plan";
    }

    if (extraBox) {
        extraBox.classList.toggle("camp-extra", campVipActive);
    }
    if (extraRateLbl) {
        extraRateLbl.innerText = campVipActive
            ? `+₹${activeExtraRate.toLocaleString("en-IN")} per extra person (3rd member onwards) • Full VIP benefits & free packages included`
            : `+₹${activeExtraRate.toLocaleString("en-IN")} per extra person • Full VIP benefits & free packages included`;
    }

    // PAYMENT OPTIONS: In Camp VIP Mode -> ONLY Pay at Health Camp Desk (Hide Online UPI & Center Cash)
    if (campVipActive) {
        if (payOptCamp) payOptCamp.style.display = "flex";
        if (payCampDesc) {
            payCampDesc.innerText = `Payment must be made at the Health Camp (${area}) desk only (Cash / UPI). VIP membership will be activated after visiting the camp.`;
        }
        if (payOptOnline) payOptOnline.style.display = "none";
        if (onlineUpiBox) onlineUpiBox.style.display = "none";
        if (payOptCenter) payOptCenter.style.display = "none";
        selectPayMode("camp_desk");

        if (policyNote) {
            policyNote.innerHTML = `<strong>Camp VIP Policy:</strong> Payment must be made at the <b>Health Camp Desk (${escapeHtml(area)})</b> only. Online payment is not required. Once activated at the camp, you enjoy all standard 1-year VIP benefits (up to 50% OFF, free Blood Package, ECG + PFT + 50+ Body Scan &amp; Free Home Collection on future bookings).`;
        }
    } else {
        if (payOptCamp) payOptCamp.style.display = "none";
        if (payOptOnline) payOptOnline.style.display = "flex";
        if (payOptCenter) payOptCenter.style.display = "flex";
        if (selectedPayMode === "camp_desk") {
            selectPayMode("online_upi");
        } else {
            selectPayMode(selectedPayMode);
        }

        if (policyNote) {
            policyNote.innerHTML = `<strong>Important:</strong> After submitting, your account status becomes <b>VIP Pending</b> until payment is verified by Admin. If you book tests before VIP activation and payment is not confirmed, booking prices revert to Standard Basic rates.`;
        }
    }

    // PLAN 1 CARD (IN CAMP MODE -> SHOW ONLY CAMP VIP PRICE)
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
        ? `Special Camp Rate • 1 Year Full VIP Benefits`
        : "1 Year Full VIP Benefits";

    // PLAN 2 CARD (IN CAMP MODE -> SHOW ONLY CAMP VIP PRICE)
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
        : "Ideal for Couples / Parents";

    // If only Plan 2 has a camp rate (and Plan 1 is 0), auto-select Plan 2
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
        codeWrap.style.display = campVipActive ? "none" : "block";
    }

    if (campVipActive) {
        appliedPromo = null;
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
    // Strictly lock Camp VIP mode to Pay at Camp Desk only
    if (isCampVipActiveNow()) {
        mode = "camp_desk";
    }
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
    if (upiBox) {
        upiBox.style.display = (!isCampVipActiveNow() && mode === "online_upi") ? "block" : "none";
    }
}

// =======================================================
// 6. PINCODE CHECK (CAMP MODE ACCEPTS ANY 6-DIGIT PINCODE)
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

    // In Camp VIP mode, enrollment happens at the Health Camp desk (any 6-digit pincode allowed)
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
    if (isCampVipActiveNow()) return;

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
        const billPreview = getComputedVipBill();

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
            if (billPreview.grossFee < minOrder) {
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
// 8. BILL CALCULATION (ONLY CAMP RATES SHOWN IN CAMP MODE)
// =======================================================
function getComputedVipBill() {
    const campVipActive = isCampVipActiveNow();
    const activeExtraRate = getActiveExtraMemberPrice();
    const campRate = selectedBasePlan === 2 ? Number(campConfig.vip_2_price || 0) : Number(campConfig.vip_1_price || 0);
    const hasCampRate = campVipActive && campRate > 0;

    if (hasCampRate) {
        // In Camp Mode, display & charge strictly Camp Base Price + (extra * ₹1,600)
        const baseFee = campRate;
        const extraFee = extraMemberCount * activeExtraRate;
        const finalPayable = baseFee + extraFee;
        const regularRefGross = (selectedBasePlan === 2 ? regularPrice2 : regularPrice1) + (extraMemberCount * regularExtraMemberPrice);

        return {
            baseFee,
            extraFee,
            extraRate: activeExtraRate,
            grossFee: finalPayable,
            regularRefGross,
            discount: 0,
            discountLabel: "",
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
        ? (bill.isCampRateApplied ? "1 Member Camp VIP Plan" : "1 Member Individual VIP Plan")
        : (bill.isCampRateApplied ? `${totalMembers} Members Camp Family VIP Plan` : `${totalMembers} Members Family VIP Plan`);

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
// 9. SUBMIT VIP APPLICATION (ALL NORMAL BENEFITS IN CAMP VIP TOO)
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
    const utr = document.getElementById("vipUtrInput").value.trim();

    if (!area) return showMsg("Please enter your Sector / Colony / Local Area.", "Area Required");
    if (!addressLine) return showMsg("Please enter your House No, Street & Landmark.", "Address Required");
    if (!city) return showMsg("Please enter your City / Town.", "City Required");

    const pinValid = verifyVipPincode(false);
    if (!pinValid) {
        return showMsg("Please enter a valid 6-digit pincode (or confirm Center Visit if your pincode is outside home collection area).", "Pincode / Mode Required");
    }

    const bill = getComputedVipBill();
    const effectivePayMode = bill.isCampRateApplied ? "camp_desk" : selectedPayMode;

    if (effectivePayMode === "online_upi" && !utr && !uploadedScreenshotBase64) {
        return showMsg("Please enter the UPI Transaction ID / UTR or upload your payment screenshot.", "Payment Proof Required");
    }

    const btn = document.getElementById("btnSubmitVipApp");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting Application...';

    try {
        const primaryMember = collectedMembers[0];
        const userId = (currentPatient && currentPatient.user_id) || localStorage.getItem("bhavya_user_id") || generateCustomUserId(primaryMember.name, mobile);
        const membersNamesArray = collectedMembers.map(m => m.name);

        // Camp VIP enjoys same home/center benefits post-activation; enrollment payment is at Camp Desk
        const fulfillmentMode = bill.isCampRateApplied
            ? "home_or_center"
            : (isPincodeHomeEligible ? "home_or_center" : "center_only");

        const fullFormattedAddress = [addressLine, area, city, district, state].filter(Boolean).join(", ");

        const payModeLabels = {
            camp_desk: `Pay at Health Camp (${campConfig.area_name || "Camp Desk"})`,
            online_upi: "Online UPI Transfer",
            center_cash: "Pay at Center / Collection"
        };

        const vipDetailsObj = {
            member_count: totalMembers,
            base_plan_count: selectedBasePlan,
            extra_member_count: extraMemberCount,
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

        // Exact same full VIP benefits for Camp VIP as Normal VIP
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
            referral_code_used: (!bill.isCampRateApplied && appliedReferral) ? appliedReferral.code : "",
            referrer_uid: (!bill.isCampRateApplied && appliedReferral) ? appliedReferral.referrer_uid : "",
            referrer_user_id: (!bill.isCampRateApplied && appliedReferral) ? appliedReferral.referrer_user_id : "",
            vip_ref_self_bonus: (!bill.isCampRateApplied && appliedReferral) ? VIP_REFERRAL_SELF_REWARD : 0,
            vip_ref_referrer_bonus: (!bill.isCampRateApplied && appliedReferral) ? VIP_REFERRAL_REFERRER_REWARD : 0,
            vip_referral_credited: false,
            payment_mode: effectivePayMode,
            payment_mode_label: payModeLabels[effectivePayMode] || effectivePayMode,
            payment_id: effectivePayMode === "online_upi" ? (utr || "Screenshot Attached") : payModeLabels[effectivePayMode],
            payment_screenshot: effectivePayMode === "online_upi" ? uploadedScreenshotBase64 : "",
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
            vipMembers: membersNamesArray,
            vip_member_count: totalMembers,
            vip_entitlements: defaultEntitlements,
            vip_blood_claimed_by: [],
            vip_ecg_pft_claimed_by: [],
            vip_blood_pkg_remaining: totalMembers,
            vip_ecg_pft_pkg_remaining: totalMembers,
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
            ? `<p style="background:#fffbeb;border:1px solid #f59e0b;color:#92400e;padding:10px;border-radius:8px;font-size:12.5px;"><b>Important Camp Policy:</b> Payment must be made at the camp desk only. VIP membership will be activated after visiting the camp, unlocking all full 1-year VIP benefits.</p>`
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
                    <p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">Applicant: <b>${escapeHtml(primaryMember.name)}</b> (${escapeHtml(userId)})</p>
                </div>
                <div style="padding:18px 22px;color:#1e293b;font-size:13.5px;line-height:1.6;">
                    ${campWarningHtml}
                    ${centerNoteHtml}
                    <ul style="padding-left:18px;">
                        <li><b>Plan:</b> ${totalMembers} Member${totalMembers > 1 ? "s" : ""} VIP Plan ${bill.isCampRateApplied ? `(Health Camp: ${escapeHtml(campConfig.area_name || "Camp")})` : ""}</li>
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

        await sendAutoEmail({
            to: "contact@bhavyadiagnostics.com",
            subject: `👑 New VIP Application: ${primaryMember.name} (${totalMembers}M — ₹${bill.finalPayable})${bill.isCampRateApplied ? " [CAMP]" : ""}`,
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
            ? `Camp VIP Application submitted for ${totalMembers} Member Plan (₹${bill.finalPayable})!\n\nPayment must be made at the Health Camp desk only. VIP membership & full benefits will be activated after visiting the camp.`
            : `Application submitted for ${totalMembers} Member VIP Plan (₹${bill.finalPayable})!\n\nYour VIP members have been saved & locked in your profile. Once payment is verified by Admin, your VIP ID Card and benefits will unlock.`;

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
