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

// State
let currentUser = null;
let currentPatient = null;
let sheetRules = {};
let campConfig = { active: false, area_name: "", camp_date: "", vip_1_price: 0, vip_2_price: 0 };

let regularPrice1 = 2000;
let regularPrice2 = 3600;
let selectedMemberCount = 1;
let selectedPayMode = "online_upi";
let isPincodeVerified = false;

let appliedPromo = null;    // { code, discount_type, discount_value, min_order }
let appliedReferral = null; // { code, referrer_uid, referrer_user_id, discount }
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

// Keep lightweight referral_codes/{CODE} synced (DPDP-safe cross-user lookup)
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

// =======================================================
// 2. INITIALIZATION & AUTH CHECK
// =======================================================
document.addEventListener("DOMContentLoaded", () => {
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
        const pPin = currentPatient.pincode || "";
        const pAddr = currentPatient.address || "";

        const shortId = generateCustomUserId(pName, pMobile);
        const pUserId = (currentPatient.user_id && currentPatient.user_id.length <= 12) ? currentPatient.user_id : shortId;
        const pRefCode = (currentPatient.referral_code && currentPatient.referral_code.length <= 12) ? currentPatient.referral_code : pUserId;
        syncPublicReferralCode(pRefCode, user.uid, pUserId);

        // Prefill form fields cleanly (without overriding if user is typing)
        const m1El = document.getElementById("member1Name");
        if (m1El && !m1El.value) m1El.value = pName;
        const mobEl = document.getElementById("vipMobile");
        if (mobEl) mobEl.value = pMobile;
        const emailEl = document.getElementById("vipEmail");
        if (emailEl && !emailEl.value && pEmail) emailEl.value = pEmail;
        const pinEl = document.getElementById("vipPincode");
        if (pinEl && !pinEl.value && pPin) {
            pinEl.value = pPin;
            verifyVipPincode(true);
        }
        const addrEl = document.getElementById("vipAddress");
        if (addrEl && !addrEl.value && pAddr) addrEl.value = pAddr;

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

    if (plan === "vip") {
        iconBox.style.background = "var(--success-soft)";
        iconBox.style.color = "#059669";
        iconBox.innerHTML = '<i class="fas fa-crown"></i>';
        titleEl.innerText = "Your Bhavya VIP Membership is ACTIVE!";
        msgEl.innerText = "You can claim your complimentary Blood Package, ECG/PFT/50+ Body Parameters, and download your Official VIP ID Card from your Patient Dashboard.";
        detailsBox.innerHTML = `
            <div><strong>Covered Members:</strong> ${escapeHtml(members)}</div>
            <div><strong>Valid From:</strong> ${escapeHtml(vd.start_date || "Active")}</div>
            <div><strong>Valid Till:</strong> ${escapeHtml(vd.end_date || "1 Year")}</div>
        `;
    } else {
        iconBox.style.background = "var(--gold-soft)";
        iconBox.style.color = "#d97706";
        iconBox.innerHTML = '<i class="fas fa-hourglass-half"></i>';
        titleEl.innerText = "VIP Application Pending Verification";
        msgEl.innerText = "Your VIP application has been received! Once our team verifies your payment (or you pay at the Camp / Center), your VIP card and free packages will unlock immediately.";
        detailsBox.innerHTML = `
            <div><strong>Covered Members:</strong> ${escapeHtml(members)}</div>
            <div><strong>Status:</strong> <span style="color:#d97706; font-weight:800;">Pending Admin Approval</span></div>
            <div style="margin-top:6px; font-size:12px; color:#92400e;">Need instant activation? Call/WhatsApp <strong>89501 12467</strong>.</div>
        `;
    }
}

// =======================================================
// 3. LIVE HEALTH CAMP LISTENER (settings/camp_mode)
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
        applyCampVipPricingUI();
    }, (err) => console.warn("Camp VIP listener:", err.message));
}

function isCampVipOfferActiveForPlan(memberCount) {
    if (!campConfig || campConfig.active !== true) return false;
    const campVal = memberCount === 2 ? Number(campConfig.vip_2_price || 0) : Number(campConfig.vip_1_price || 0);
    return campVal > 0;
}

function isAnyCampVipActive() {
    if (!campConfig || campConfig.active !== true) return false;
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

    const anyCampOn = campConfig && campConfig.active === true;
    const anyCampVipPrice = isAnyCampVipActive();
    const area = String(campConfig.area_name || "Bahadurgarh").trim();
    const timing = String(campConfig.camp_date || "").trim();

    if (campBanner) {
        if (anyCampOn && anyCampVipPrice) {
            campBanner.style.display = "block";
            if (campTitle) campTitle.innerText = `Health Camp Live at ${area} — Special VIP Rates!`;
            if (campSub) campSub.innerText = timing ? `${timing} • Instant Camp Discount Applied` : "Exclusive Health Camp VIP Membership Pricing Active";
        } else {
            campBanner.style.display = "none";
        }
    }

    if (payOptCamp) {
        payOptCamp.style.display = anyCampOn ? "flex" : "none";
        if (payCampDesc && anyCampOn) {
            payCampDesc.innerText = `Pay directly at Bhavya Diagnostics Health Camp Desk (${area}) via Cash or UPI for instant activation.`;
        }
        if (!anyCampOn && selectedPayMode === "camp_desk") {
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
        : "1 Year Full Benefits";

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

    // Handle Camp Rate Promo Lock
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
// 4. PINCODE CHECK & DPDP-SAFE PROMO / REFERRAL CODE
// =======================================================
function verifyVipPincode(silent = false) {
    const pin = document.getElementById("vipPincode").value.trim().replace(/\D/g, "");
    const msg = document.getElementById("pinStatusMsg");

    if (pin.length !== 6) {
        isPincodeVerified = false;
        if (!silent) {
            msg.style.color = "var(--danger)";
            msg.innerText = "Please enter a valid 6-digit pincode.";
        }
        return false;
    }

    const rawPins = String(sheetRules.vip_available_pincodes || sheetRules.serviceable_pincodes || "").trim();
    if (!rawPins) {
        isPincodeVerified = true;
        msg.style.color = "var(--success)";
        msg.innerHTML = `<i class="fas fa-check-circle"></i> Bhavya VIP Service is available in ${pin}!`;
        return true;
    }

    const allowed = rawPins.split(",").map(p => p.trim()).filter(Boolean);
    if (allowed.includes(pin)) {
        isPincodeVerified = true;
        msg.style.color = "var(--success)";
        msg.innerHTML = `<i class="fas fa-check-circle"></i> Bhavya VIP Service is available in ${pin}!`;
        return true;
    } else {
        isPincodeVerified = false;
        msg.style.color = "var(--danger)";
        msg.innerHTML = `<i class="fas fa-times-circle"></i> Currently VIP home service is not active in ${pin}. Call 89501 12467 for help.`;
        return false;
    }
}

async function applyVipPromoOrRef() {
    if (isCampVipOfferActiveForPlan(selectedMemberCount)) {
        return;
    }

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
            msg.style.color = "var(--success)";
            msg.innerHTML = `<i class="fas fa-check-circle"></i> Promo Code Applied! ${label} discount added.`;
            input.readOnly = true;
            btnApply.style.display = "none";
            btnRemove.style.display = "inline-block";
            updateVipBillSummary();
            return;
        }

        // 2. Check Referral Code via lightweight referral_codes/{CODE} collection (DPDP-safe)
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
            const refDisc = Number(sheetRules.vip_referral_discount || 200);

            appliedReferral = {
                code: code,
                referrer_uid: refData.uid || "",
                referrer_user_id: refData.user_id || code,
                discount: refDisc
            };
            appliedPromo = null;

            msg.style.color = "var(--success)";
            msg.innerHTML = `<i class="fas fa-check-circle"></i> Referral Code Applied! ₹${refDisc} instant discount.`;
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
// 5. BILL CALCULATION & SCREENSHOT COMPRESSION
// =======================================================
function getComputedVipBill() {
    const baseFee = selectedMemberCount === 2 ? regularPrice2 : regularPrice1;
    const campRate = selectedMemberCount === 2 ? Number(campConfig.vip_2_price || 0) : Number(campConfig.vip_1_price || 0);
    const hasCampRate = campConfig && campConfig.active === true && campRate > 0;

    let discount = 0;
    let discountLabel = "";

    if (hasCampRate) {
        discount = Math.max(0, baseFee - campRate);
        discountLabel = `Health Camp Discount (${campConfig.area_name || "Camp"})`;
        return { baseFee, discount, discountLabel, finalPayable: campRate, isCampRateApplied: true };
    }

    if (appliedPromo) {
        discount = appliedPromo.discount_type === "percent"
            ? Math.round((baseFee * appliedPromo.discount_value) / 100)
            : appliedPromo.discount_value;
        discount = Math.min(discount, baseFee);
        discountLabel = `Promo Code (${appliedPromo.code})`;
    } else if (appliedReferral) {
        discount = Math.min(appliedReferral.discount, baseFee);
        discountLabel = `Referral Discount (${appliedReferral.code})`;
    }

    const finalPayable = Math.max(0, baseFee - discount);
    return { baseFee, discount, discountLabel, finalPayable, isCampRateApplied: false };
}

function updateVipBillSummary() {
    const bill = getComputedVipBill();
    document.getElementById("sumPlanLabel").innerText = selectedMemberCount === 2 ? "2 Members Family VIP Plan" : "1 Member Individual VIP Plan";
    document.getElementById("sumBasePrice").innerText = `₹${bill.baseFee.toLocaleString("en-IN")}`;

    const discRow = document.getElementById("sumDiscountRow");
    if (bill.discount > 0) {
        discRow.style.display = "flex";
        document.getElementById("sumDiscountLabel").innerText = bill.discountLabel + ":";
        document.getElementById("sumDiscountVal").innerText = `-₹${bill.discount.toLocaleString("en-IN")}`;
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
// 6. SUBMIT VIP APPLICATION
// =======================================================
async function submitVipApplication() {
    if (!db || !currentUser) {
        return showMsg("Please login again to submit your VIP application.", "Login Required");
    }

    const pinValid = verifyVipPincode(false);
    if (!pinValid) return;

    const m1 = document.getElementById("member1Name").value.trim();
    const m2 = document.getElementById("member2Name").value.trim();
    const mobile = document.getElementById("vipMobile").value.trim();
    const email = document.getElementById("vipEmail").value.trim().toLowerCase();
    const address = document.getElementById("vipAddress").value.trim();
    const pincode = document.getElementById("vipPincode").value.trim().replace(/\D/g, "");
    const utr = document.getElementById("vipUtrInput").value.trim();

    if (!m1) return showMsg("Please enter Member 1 Full Name.", "Name Required");
    if (selectedMemberCount === 2 && !m2) return showMsg("Please enter Member 2 Full Name for the 2-Member Family Plan.", "Member 2 Required");
    if (!address) return showMsg("Please enter your complete address.", "Address Required");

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
            camp_mode_applied: bill.isCampRateApplied,
            camp_area: bill.isCampRateApplied ? (campConfig.area_name || "") : ""
        };

        // 1. Save VIP Request Document (Read directly by admin.js)
        await db.collection("vip_requests").doc(currentUser.uid).set({
            uid: currentUser.uid,
            user_id: userId,
            patient_name: m1,
            mobile: mobile,
            email: email,
            address: address,
            pincode: pincode,
            members: membersArray,
            member_count: selectedMemberCount,
            regular_price: bill.baseFee,
            discount_amount: bill.discount,
            amount_paid: bill.finalPayable,
            camp_mode_applied: bill.isCampRateApplied,
            camp_area: bill.isCampRateApplied ? (campConfig.area_name || "") : "",
            promo_code_used: (!bill.isCampRateApplied && appliedPromo) ? appliedPromo.code : "",
            referrer_uid: (!bill.isCampRateApplied && appliedReferral) ? appliedReferral.referrer_uid : "",
            referrer_user_id: (!bill.isCampRateApplied && appliedReferral) ? appliedReferral.referrer_user_id : "",
            payment_mode: selectedPayMode,
            payment_mode_label: payModeLabels[selectedPayMode] || selectedPayMode,
            payment_id: selectedPayMode === "online_upi" ? (utr || "Screenshot Attached") : payModeLabels[selectedPayMode],
            payment_screenshot: selectedPayMode === "online_upi" ? uploadedScreenshotBase64 : "",
            status: "pending",
            admin_remarks: "",
            created_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        // 2. Update Patient Document (Member-Wise Lock arrays initialized!)
        await db.collection("patients").doc(currentUser.uid).set({
            user_id: userId,
            referral_code: (currentPatient && currentPatient.referral_code) || userId,
            name: m1,
            patient_name: m1,
            email: email || (currentPatient && currentPatient.email) || "",
            address: address,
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
        }, { merge: true });

        syncPublicReferralCode((currentPatient && currentPatient.referral_code) || userId, currentUser.uid, userId);

        // 3. Increment Promo Code usage if applied
        if (!bill.isCampRateApplied && appliedPromo && appliedPromo.code) {
            db.collection("promo_codes").doc(appliedPromo.code).update({
                used_count: firebase.firestore.FieldValue.increment(1)
            }).catch(() => {});
        }

        // 4. Send Admin + Patient Auto-Emails
        const summaryHtml = `
            <div style="font-family:Arial,sans-serif;max-width:580px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                <div style="background:#0f172a;color:#facc15;padding:18px 22px;">
                    <h2 style="margin:0;font-size:19px;">👑 Bhavya VIP Membership Application</h2>
                    <p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">Applicant: <b>${escapeHtml(m1)}</b> (${escapeHtml(userId)})</p>
                </div>
                <div style="padding:18px 22px;color:#1e293b;font-size:13.5px;line-height:1.6;">
                    <ul style="padding-left:18px;">
                        <li><b>Plan:</b> ${selectedMemberCount} Member${selectedMemberCount > 1 ? "s" : ""} VIP Plan ${bill.isCampRateApplied ? `(Health Camp: ${escapeHtml(campConfig.area_name || "Camp")})` : ""}</li>
                        <li><b>Covered Members:</b> ${escapeHtml(membersArray.join(", "))}</li>
                        <li><b>Mobile:</b> ${escapeHtml(mobile)}</li>
                        <li><b>Address:</b> ${escapeHtml(address)} - ${escapeHtml(pincode)}</li>
                        <li><b>Payable Amount:</b> ₹${bill.finalPayable}</li>
                        <li><b>Payment Mode:</b> ${escapeHtml(payModeLabels[selectedPayMode])} ${utr ? `(UTR: ${escapeHtml(utr)})` : ""}</li>
                    </ul>
                    <p style="font-size:12px;color:#64748b;">Bhavya Diagnostics Bahadurgarh • Helpline: 89501 12467</p>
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

        localStorage.setItem("bhavya_plan_cache", "pending");
        await showMsg(
            `Application submitted for ${selectedMemberCount} Member VIP Plan (₹${bill.finalPayable})!\n\nOnce payment is verified by Admin, your VIP ID Card and complimentary packages will be unlocked.`,
            "🎉 VIP Application Submitted"
        );
        window.location.href = "../patient_dashboard/patient_dashboard.html";
    } catch (err) {
        console.error("VIP submit error:", err);
        showMsg("Could not submit VIP application: " + err.message, "Submission Error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-crown"></i> Submit VIP Membership Application';
    }
}
