// =======================================================
// BHAVYA DIAGNOSTICS - TRIPLE PROTECTION RE-CHECK ENGINE
// 4-Stage Workflow + Max 3 Package Params + 3-Category Classifier + ₹1000+ Rule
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
    console.error("Firebase init error:", e);
}

const GAS_URL = "https://script.google.com/macros/s/AKfycbwIxSjlD6oVAGi4InT6Lb8RPg6NWrl7vpptoYrEG5HKPzPaadUp_0pVnN_1OZfJ7X_r/exec";
const MAX_PACKAGE_PARAMS = 2;
const RX_MANDATORY_THRESHOLD = 500;
const MAX_RETEST_TOTAL_CAP = 1500;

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

const FRESH_KIT_COLLECTION_CHARGE = 100;
const RETEST_WINDOW_HOURS = 48;

// State
let currentUser = null;
let currentPatient = null;
let allServicesCatalog = [];
let activeOrderId = "";
let activeBooking = null;
let activeRetestDocId = "";
let activeRetestData = null;

let parameterGroups = []; // [{ groupKey, title, isPackage, basePrice, params: [...] }]
let selectedParamMap = new Map(); // paramUid -> paramObj
let isWindowExpired = false;
let windowTimerInterval = null;
let unsubRetestLive = null;

let stage3SelectedDecision = "";
let payScreenshotBase64 = "";

// =======================================================
// 1. HELPERS & 3-CATEGORY SMART AUTO-CLASSIFIER
// =======================================================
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

function normalizeOrderId(id) {
    return String(id || "").replace(/^#/, "").trim().toUpperCase();
}

function formatTextClean(text) {
    if (!text) return "";
    let formatted = String(text).replace(/_/g, " ").trim().toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    const acronyms = /\b(cbc|esr|usg|mri|ecg|echo|ct|lft|kft|hba1c|tsh|t3|t4|ana|psa|hiv|hcv|bun|aptt|sgpt|sgot|vdrl|rbc|wbc|tlc|dlc|bchg|aec|anc|amh|ada|hbsag|crp|pft|nabl|nabh|bca|fbs|ppbs|rbs|ogtt|inr|pt|ldh|hdl|ldl|vldl|igE|igg|igm)\b/gi;
    return formatted.replace(acronyms, m => m.toUpperCase());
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

function parseScheduledSlotMillis(bk) {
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
    const tMatch = tStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (tMatch) {
        hrs = parseInt(tMatch[1], 10);
        mins = parseInt(tMatch[2], 10);
        const ap = tMatch[3].toUpperCase();
        if (ap === "PM" && hrs < 12) hrs += 12;
        if (ap === "AM" && hrs === 12) hrs = 0;
    }
    const dt = new Date(yyyy, mm - 1, dd, hrs, mins, 0, 0);
    return isNaN(dt.getTime()) ? 0 : dt.getTime();
}

function getSampleCollectionBaseMillis(bk) {
    if (!bk) return 0;
    // Priority 1: Explicit sample_collected_at timestamp set by Admin/Phlebo
    const scMs = getTimestampMillis(bk.sample_collected_at);
    if (scMs > 0) return scMs;
    // Priority 2: Scheduled collection date & time
    const slotMs = parseScheduledSlotMillis(bk);
    if (slotMs > 0) return slotMs;
    // Priority 3: Fallback to created_at / completed_at
    return getTimestampMillis(bk.completed_at || bk.created_at || bk.date);
}

/**
 * 3-Category Smart Auto-Classifier:
 * - 'non_storable' (Category C): Machine / Slide Proof Only
 * - 'fluctuating'  (Category B): Machine Proof + Stored Sample Only (no Fresh ±15% refund)
 * - 'stable'       (Category A): Full Triple Protection (Machine Proof + Stored + Fresh ±15% refund)
 */
function classifyParameter(name, sheetCategoryOverride = "") {
    return bhvClassifyRetestTest(name, sheetCategoryOverride);
}

function lookupIndividualParamPrice(paramName, fallbackPrice = 200) {
    return bhvLookupRetestSinglePrice(paramName, allServicesCatalog, fallbackPrice);
}

async function sendAutoEmail({ to, subject, html }) {
    if (!db || !to) return;
    const recipients = (Array.isArray(to) ? to : [to]).filter(e => e && String(e).includes("@"));
    if (recipients.length === 0) return;

    return db.collection("mail").add({
        from: "Bhavya Diagnostics Reports <report@bhavyadiagnostics.com>",
        replyTo: "contact@bhavyadiagnostics.com",
        to: recipients,
        message: { subject, html }
    }).catch(err => console.error("Mail error:", err));
}

function queuePushNotification({ uid = "", mobile = "", title, body, url = "/patient_dashboard/patient_dashboard.html", type = "retest" }) {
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

function compressImageToBase64(file, maxW = 780) {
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
                resolve(canvas.toDataURL("image/jpeg", 0.7));
            };
            img.onerror = reject;
        };
        reader.onerror = reject;
    });
}

// =======================================================
// 2. INITIALIZATION & AUTH
// =======================================================
document.addEventListener("DOMContentLoaded", () => {
    const params = new URLSearchParams(window.location.search);
    activeOrderId = normalizeOrderId(params.get("order") || params.get("order_id") || "");

    bindPaymentScreenshotInput();
    loadCatalogInBackground();
    initRetestAuth();
});

function loadCatalogInBackground() {
    try {
        const cached = localStorage.getItem("bhavya_services_cache") || localStorage.getItem("bhavyaServicesCache");
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) allServicesCatalog = parsed;
        }
    } catch (e) {}

    fetch(GAS_URL, {
        method: "POST",
        body: JSON.stringify({ action: "getBookingData", user_id: localStorage.getItem("bhavya_user_id") || "" })
    })
        .then(r => r.json())
        .then(res => {
            if (res.status === "success" && res.data && Array.isArray(res.data.services)) {
                allServicesCatalog = res.data.services;
                try { localStorage.setItem("bhavya_services_cache", JSON.stringify(allServicesCatalog)); } catch (e) {}
                // Re-render Stage 1 parameters if currently on Stage 1 and not yet submitted
                if (activeBooking && !activeRetestData) {
                    buildParameterGroups(activeBooking);
                    renderStage1Parameters();
                }
            }
        })
        .catch(() => {});
}

function initRetestAuth() {
    if (typeof firebase === "undefined" || !firebase.auth) return;

    firebase.auth().onAuthStateChanged(async (user) => {
        if (!user) {
            await showMsg("Please login first to access the Triple Protection Re-check Portal.", "Login Required");
            window.location.replace("../index.html");
            return;
        }
        currentUser = user;
        try {
            const pSnap = await db.collection("patients").doc(user.uid).get();
            if (pSnap.exists) currentPatient = pSnap.data();
        } catch (e) {}

        if (activeOrderId) {
            loadSpecificOrderForRetest(activeOrderId);
        } else {
            loadEligibleOrdersPicker();
        }
    });
}

// =======================================================
// 3. LOAD ORDER PICKER OR SPECIFIC BOOKING
// =======================================================
async function loadEligibleOrdersPicker() {
    const loadEl = document.getElementById("loadingCard");
    const pickerSec = document.getElementById("orderPickerSection");
    const listEl = document.getElementById("orderPickerList");

    try {
        const snap = await db.collection("bookings").where("uid", "==", currentUser.uid).get();
        const bookings = [];
        snap.forEach(doc => {
            const d = doc.data();
            const hasRep = !!(d.report_pdf || d.report_url || d.report_urls || String(d.status || "").toLowerCase().includes("complete"));
            if (hasRep) {
                bookings.push({ id: doc.id, ...d, ts: getTimestampMillis(d.created_at || d.date) });
            }
        });
        bookings.sort((a, b) => b.ts - a.ts);

        loadEl.classList.add("hidden");
        pickerSec.classList.remove("hidden");

        if (bookings.length === 0) {
            listEl.innerHTML = `<div style="text-align:center; padding:26px; color:var(--text-muted); font-weight:600;">No completed reports found yet. Once your report is uploaded, you can request a Triple Protection verification here.</div>`;
            return;
        }

        listEl.innerHTML = bookings.slice(0, 12).map(bk => {
            const oid = bk.order_id || bk.id;
            const baseMs = getSampleCollectionBaseMillis(bk);
            const hrsLeft = baseMs > 0 ? Math.max(0, RETEST_WINDOW_HOURS - ((Date.now() - baseMs) / 3600000)) : 0;
            const tests = (Array.isArray(bk.cart_items) ? bk.cart_items : []).map(i => i.service_name || "Test").join(", ");
            const badge = hrsLeft > 0
                ? `<span class="cat-badge cat-stable">${Math.floor(hrsLeft)}h left</span>`
                : `<span class="cat-badge cat-nonstorable">48h closed (View status)</span>`;

            return `
                <div class="order-pick-card" onclick="window.location.href='retest.html?order=${encodeURIComponent(oid)}'">
                    <div style="flex:1; min-width:200px;">
                        <div style="font-size:13.5px; font-weight:800; color:var(--text-main);" class="notranslate">Order #${escapeHtml(oid)}</div>
                        <div style="font-size:12px; color:var(--text-muted); font-weight:600; margin-top:2px;">${escapeHtml(tests.slice(0, 85))}</div>
                        <div style="font-size:11px; color:#475569; margin-top:3px;">Patient: <strong>${escapeHtml(bk.patient_name || "Patient")}</strong></div>
                    </div>
                    <div>${badge}</div>
                </div>`;
        }).join("");
    } catch (err) {
        loadEl.innerHTML = `<div style="color:var(--danger); font-weight:700;">Could not load bookings: ${escapeHtml(err.message)}</div>`;
    }
}

async function loadSpecificOrderForRetest(orderId) {
    const loadEl = document.getElementById("loadingCard");

    try {
        // Fetch booking doc
        let bkSnap = await db.collection("bookings").doc(orderId).get();
        if (!bkSnap.exists) {
            const altSnap = await db.collection("bookings").where("uid", "==", currentUser.uid).get();
            altSnap.forEach(d => {
                if (normalizeOrderId(d.data().order_id || d.id) === orderId) bkSnap = d;
            });
        }

        if (!bkSnap || !bkSnap.exists) {
            loadEl.innerHTML = `<div style="color:var(--danger); font-weight:800;">Booking #${escapeHtml(orderId)} not found or access denied.</div>
                <a href="../patient_dashboard/patient_dashboard.html" class="btn-primary" style="text-decoration:none; max-width:240px; margin:14px auto 0;">Back to Dashboard</a>`;
            return;
        }

        activeBooking = { id: bkSnap.id, ...bkSnap.data() };
        activeOrderId = normalizeOrderId(activeBooking.order_id || bkSnap.id);

        renderOrderHeaderAndTimer(activeBooking);
        loadEl.classList.add("hidden");
        document.getElementById("retestStepperCard").classList.remove("hidden");
        document.getElementById("orderHeaderCard").classList.remove("hidden");

        // Start real-time listener on patient's retest_requests for this order
        if (unsubRetestLive) unsubRetestLive();
        unsubRetestLive = db.collection("retest_requests")
            .where("uid", "==", currentUser.uid)
            .onSnapshot((snap) => {
                let matchedDoc = null;
                snap.forEach(doc => {
                    const d = doc.data();
                    if (normalizeOrderId(d.order_id || doc.id) === activeOrderId) {
                        const ts = getTimestampMillis(d.created_at);
                        if (!matchedDoc || ts >= matchedDoc.ts) {
                            matchedDoc = { docId: doc.id, data: d, ts };
                        }
                    }
                });

                if (matchedDoc) {
                    activeRetestDocId = matchedDoc.docId;
                    activeRetestData = matchedDoc.data;
                    renderActiveRetestStage(activeRetestData);
                } else {
                    activeRetestDocId = "";
                    activeRetestData = null;
                    renderStage1FreshView();
                }
            }, (err) => {
                console.error("Retest live listener error:", err);
                renderStage1FreshView();
            });
    } catch (err) {
        loadEl.innerHTML = `<div style="color:var(--danger); font-weight:700;">Error loading order: ${escapeHtml(err.message)}</div>`;
    }
}

function renderOrderHeaderAndTimer(bk) {
    const grid = document.getElementById("orderMetaGrid");
    const items = Array.isArray(bk.cart_items) ? bk.cart_items : [];
    const labNames = [...new Set(items.map(i => i.selected_lab_name || i.lab_name).filter(Boolean))];
    const labStr = bk.lab_id || (labNames.length > 0 ? labNames.join(", ") : "Bhavya Diagnostics");

    if (grid) {
        grid.innerHTML = `
            <div>
                <div><strong>Order ID:</strong> <span class="notranslate">#${escapeHtml(activeOrderId)}</span></div>
                <div><strong>Patient:</strong> ${escapeHtml(bk.patient_name || "Patient")}</div>
            </div>
            <div>
                <div><strong>Partner Lab:</strong> ${escapeHtml(labStr)}</div>
                <div><strong>Collection Slot:</strong> ${escapeHtml((bk.collection_date && bk.collection_time) ? `${bk.collection_date} ${bk.collection_time}` : (bk.slot || "Completed"))}</div>
            </div>`;
    }

    const baseMs = getSampleCollectionBaseMillis(bk);
    const deadlineMs = baseMs > 0 ? (baseMs + (RETEST_WINDOW_HOURS * 3600 * 1000)) : 0;

    const updateTimer = () => {
        const banner = document.getElementById("windowTimerBanner");
        const txt = document.getElementById("windowTimerText");
        const pill = document.getElementById("windowTimerPill");
        if (!banner || !txt || !pill) return;

        if (!deadlineMs) {
            isWindowExpired = false;
            banner.classList.remove("expired");
            txt.innerHTML = `<i class="fas fa-check-circle"></i> Eligible for Triple Protection Verification`;
            pill.innerText = "48h Policy Active";
            return;
        }

        const remMs = deadlineMs - Date.now();
        if (remMs <= 0) {
            isWindowExpired = true;
            banner.classList.add("expired");
            txt.innerHTML = `<i class="fas fa-lock"></i> 48-hour re-check window from sample collection has closed.`;
            pill.innerText = "Window Closed";
        } else {
            isWindowExpired = false;
            const hrs = Math.floor(remMs / 3600000);
            const mins = Math.floor((remMs % 3600000) / 60000);
            banner.classList.remove("expired");
            txt.innerHTML = `<i class="fas fa-clock"></i> 48-Hour Re-check Window Active (from Sample Collection)`;
            pill.innerText = `${hrs}h ${mins}m left`;
        }
    };

    updateTimer();
    if (windowTimerInterval) clearInterval(windowTimerInterval);
    windowTimerInterval = setInterval(updateTimer, 30000);
}

function updateStepperUI(activeStepNum) {
    for (let i = 1; i <= 4; i++) {
        const node = document.getElementById(`stepNode${i}`);
        if (!node) continue;
        node.classList.remove("active", "done");
        if (i < activeStepNum) node.classList.add("done");
        else if (i === activeStepNum) node.classList.add("active");
    }
}

function hideAllStages() {
    ["stage1Section", "stage2Section", "stage3Section", "stage4Section"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add("hidden");
    });
}

// =======================================================
// 4. STAGE 1: UNPACK PACKAGES, MAX 3 CAP & ₹1,000+ RULE
// =======================================================
function renderStage1FreshView() {
    hideAllStages();
    updateStepperUI(1);

    const sec = document.getElementById("stage1Section");
    if (!sec) return;
    sec.classList.remove("hidden");

    if (isWindowExpired) {
        sec.innerHTML = `
            <div style="text-align:center; padding:22px 10px;">
                <i class="fas fa-lock" style="font-size:34px; color:var(--danger); margin-bottom:10px;"></i>
                <h3 style="margin:0 0 6px; font-size:18px; font-weight:900; color:#991b1b;">48-Hour Re-check Window Expired</h3>
                <p style="margin:0 0 16px; font-size:13px; color:var(--text-muted); line-height:1.55;">
                    Triple Protection re-check requests can only be submitted within <strong>48 hours of sample collection</strong> so lab samples remain clinically valid. For help, call <strong>89501 12467</strong>.
                </p>
                <a href="../patient_dashboard/patient_dashboard.html" class="btn-primary" style="text-decoration:none; max-width:250px; margin:0 auto;">Back to Dashboard</a>
            </div>`;
        return;
    }

    buildParameterGroups(activeBooking);
    renderStage1Parameters();
}

function buildParameterGroups(bk) {
    parameterGroups = [];
    const items = Array.isArray(bk && bk.cart_items) ? bk.cart_items : [];

    items.forEach((item, idx) => {
        const sid = String(item.service_id || "").trim();
        const itemName = formatTextClean(item.service_name || item.test_name || `Test ${idx + 1}`);
        const itemPrice = Number(item.basic_price || item.price || item.mrp_price || 0);
        const itemType = String(item.service_type || "").toLowerCase();

        const liveSvc = allServicesCatalog.find(s => String(s.service_id || "").toUpperCase() === sid.toUpperCase());
        const rawDesc = String((liveSvc && liveSvc.description) || item.description || "").trim();
        const sheetCat = (liveSvc && liveSvc.retest_category) || "";

        const isPackageType =
            itemType === "package" || itemType === "profile" || itemType === "discount_profile" ||
            sid.toUpperCase() === "VIP-FREE-001" ||
            (rawDesc.includes("<br") || rawDesc.includes("\n") || (rawDesc.split(",").length >= 3));

        let extractedNames = [];
        if (isPackageType && rawDesc) {
            let parts = rawDesc.split(/<br\s*\/?>|\n/i).map(s => s.replace(/<[^>]+>/g, "").trim()).filter(Boolean);
            if (parts.length <= 1 && rawDesc.includes(",")) {
                parts = rawDesc.split(",").map(s => s.trim()).filter(Boolean);
            }
            extractedNames = [...new Set(parts.map(formatTextClean))];
        }

        const groupKey = `grp_${idx}`;
        if (extractedNames.length > 1) {
            const perParamFallback = Math.max(150, Math.round((itemPrice || 1000) / Math.min(extractedNames.length, 6)));
            const params = extractedNames.map((pName, pIdx) => {
                const cat = classifyParameter(pName, "");
                const estPrice = lookupIndividualParamPrice(pName, perParamFallback);
                return {
                    uid: `${groupKey}_p_${pIdx}`,
                    groupKey,
                    isFromPackage: true,
                    packageName: itemName,
                    name: pName,
                    estimatedPrice: estPrice,
                    category: cat
                };
            });
            parameterGroups.push({
                groupKey,
                title: itemName,
                isPackage: true,
                basePrice: itemPrice,
                params
            });
        } else {
            const cat = classifyParameter(itemName, sheetCat);
            parameterGroups.push({
                groupKey,
                title: itemName,
                isPackage: false,
                basePrice: itemPrice,
                params: [{
                    uid: `${groupKey}_single`,
                    groupKey,
                    isFromPackage: false,
                    packageName: "",
                    name: itemName,
                    estimatedPrice: itemPrice > 0 ? itemPrice : lookupIndividualParamPrice(itemName, 250),
                    category: cat
                }]
            });
        }
    });
}

function getSelectedCountInGroup(groupKey) {
    let cnt = 0;
    selectedParamMap.forEach(p => { if (p.groupKey === groupKey) cnt++; });
    return cnt;
}

function renderStage1Parameters() {
    const container = document.getElementById("parametersContainer");
    if (!container) return;

    const stLow = String((activeBooking && activeBooking.status) || "").toLowerCase();
    const payUp = String((activeBooking && activeBooking.payment_status) || "DUE").toUpperCase();
    const isPaid = payUp.startsWith("PAID") || Number((activeBooking && activeBooking.final_total) || 0) <= 0;
    const hasRep = !!(activeBooking && (activeBooking.report_pdf || activeBooking.report_url || (Array.isArray(activeBooking.report_urls) && activeBooking.report_urls.length > 0)));
    if (stLow === "cancelled" || !hasRep || !isPaid) {
        container.innerHTML = `<div class="notice-box notice-danger"><i class="fas fa-lock"></i> Same-sample re-check is only eligible on <strong>Paid &amp; Completed</strong> orders after report upload.</div>`;
        const btn = document.getElementById("btnSubmitStage1");
        if (btn) btn.disabled = true;
        return;
    }

    if (parameterGroups.length === 0) {
        container.innerHTML = `<div class="notice-box notice-warn">No test items found in this booking.</div>`;
        return;
    }

    const evalRes = getSelectionEvaluation();
    const atMaxCount = evalRes.count >= BHV_RETEST_MAX_TESTS;

    let html = "";
    parameterGroups.forEach(grp => {
        html += `<div class="pkg-group-card">
            <div class="pkg-group-head">
                <div>
                    <div style="font-size:13.5px; font-weight:800; color:var(--text-main);">
                        <i class="fas ${grp.isPackage ? "fa-box-open" : "fa-flask"}" style="color:var(--primary);"></i>
                        ${escapeHtml(grp.title)}
                    </div>
                    <div style="font-size:11px; color:var(--text-muted); font-weight:600; margin-top:2px;">
                        ${grp.isPackage ? `Health Package (${grp.params.length} Included Tests) • Select up to 2 eligible tests total (≤ ₹1,500)` : `Individual Test`}
                    </div>
                </div>
                <span class="pkg-limit-badge">${evalRes.count} / ${BHV_RETEST_MAX_TESTS} Selected</span>
            </div>`;

        grp.params.forEach(p => {
            const isChecked = selectedParamMap.has(p.uid);
            const notElig = !p.category || !p.category.eligible;
            const tooExp = Number(p.estimatedPrice || 0) > BHV_RETEST_MAX_TOTAL;
            const wouldExceed = !isChecked && (evalRes.totalValue + Number(p.estimatedPrice || 0) > BHV_RETEST_MAX_TOTAL);
            const isDisabled = !isChecked && (notElig || tooExp || atMaxCount || wouldExceed);

            let badgeHtml = `<span class="cat-badge ${p.category.css}"><i class="fas ${p.category.icon}"></i> ${escapeHtml(p.category.label)}</span>`;
            if (tooExp) {
                badgeHtml = `<span class="cat-badge cat-nonstorable"><i class="fas fa-ban"></i> Above ₹${BHV_RETEST_MAX_TOTAL} — Not eligible for re-run</span>`;
            } else if (wouldExceed) {
                badgeHtml = `<span class="cat-badge cat-nonstorable"><i class="fas fa-ban"></i> Exceeds ₹${BHV_RETEST_MAX_TOTAL} combined limit</span>`;
            }

            html += `
                <label class="param-row ${isChecked ? "selected" : ""} ${isDisabled ? "disabled-row" : ""}">
                    <input type="checkbox" ${isChecked ? "checked" : ""} ${isDisabled ? "disabled" : ""} onchange="toggleParameterSelection('${p.uid}')">
                    <div class="param-main">
                        <div class="param-name">${escapeHtml(p.name)}</div>
                        <div class="param-sub">
                            ${badgeHtml}
                            ${p.estimatedPrice > 0 ? `<span class="price-tag-mini">Ref. Rate: ₹${p.estimatedPrice.toLocaleString("en-IN")}</span>` : ""}
                        </div>
                    </div>
                </label>`;
        });

        html += `</div>`;
    });

    container.innerHTML = html;
    evaluateSelectionRulesUI();
}

window.toggleParameterSelection = function (paramUid) {
    if (selectedParamMap.has(paramUid)) {
        selectedParamMap.delete(paramUid);
        renderStage1Parameters();
        return;
    }

    let foundParam = null;
    for (const grp of parameterGroups) {
        const hit = grp.params.find(p => p.uid === paramUid);
        if (hit) { foundParam = hit; break; }
    }
    if (!foundParam) return;

    if (!foundParam.category || !foundParam.category.eligible) {
        showMsg("Rapidly fluctuating or non-storable tests cannot be selected for same-sample re-run.", "Test Not Eligible");
        renderStage1Parameters();
        return;
    }
    if (Number(foundParam.estimatedPrice || 0) > BHV_RETEST_MAX_TOTAL) {
        showMsg(`Tests above ₹${BHV_RETEST_MAX_TOTAL} are not eligible for re-run.`, "Price Limit Exceeded");
        renderStage1Parameters();
        return;
    }
    if (selectedParamMap.size >= BHV_RETEST_MAX_TESTS) {
        showMsg(`Maximum ${BHV_RETEST_MAX_TESTS} tests can be selected per booking. Deselect one to pick another.`, "Max 2 Tests Limit");
        renderStage1Parameters();
        return;
    }
    const cur = getSelectionEvaluation();
    if (cur.totalValue + Number(foundParam.estimatedPrice || 0) > BHV_RETEST_MAX_TOTAL) {
        showMsg(`Combined selected test total cannot exceed ₹${BHV_RETEST_MAX_TOTAL}.`, "₹1,500 Combined Limit");
        renderStage1Parameters();
        return;
    }

    selectedParamMap.set(paramUid, foundParam);
    renderStage1Parameters();
};

function getSelectionEvaluation() {
    const r = bhvEvaluateRetestSelection(Array.from(selectedParamMap.values()));
    return { ...r, hasStable: r.count > 0 && !r.hasExcluded, hasFluctuating: false, hasEdta: false, hasNonStorable: false };
}

function evaluateSelectionRulesUI() {
    const evalRes = getSelectionEvaluation();

    const priceBadge = document.getElementById("selectedTotalPriceBadge");
    if (priceBadge) {
        priceBadge.innerText = `Selected (${evalRes.count}/2): ₹${evalRes.totalValue.toLocaleString("en-IN")}`;
        priceBadge.classList.toggle("maxed", evalRes.isRxMandatory || evalRes.overMaxTotal);
    }

    const rxBox = document.getElementById("doctorRxSection");
    const rxTitle = document.getElementById("rxSectionTitle");
    const rxPill = document.getElementById("rxMandatoryPill");
    const rxDesc = document.getElementById("rxSectionDesc");
    const noteStar = document.getElementById("docNoteStar");
    const fileStar = document.getElementById("docFileStar");

    if (rxBox && rxTitle && rxPill) {
        if (evalRes.isRxMandatory) {
            rxBox.className = "notice-box notice-danger";
            rxTitle.innerHTML = `<i class="fas fa-user-md"></i> Doctor Prescription Mandatory (₹500 – ₹1,500 Rule)`;
            rxPill.className = "cat-badge cat-nonstorable";
            rxPill.style.background = "#fee2e2";
            rxPill.style.color = "#991b1b";
            rxPill.style.borderColor = "#fca5a5";
            rxPill.innerText = "MANDATORY";
            if (rxDesc) rxDesc.innerHTML = `Your combined selected value is <strong>₹${evalRes.totalValue.toLocaleString("en-IN")}</strong> (₹500 – ₹1,500). Uploading a doctor's written prescription is mandatory for Quality Team approval.`;
            if (noteStar) noteStar.style.display = "none";
            if (fileStar) fileStar.style.display = "inline";
        } else {
            rxBox.className = "notice-box notice-green";
            rxTitle.innerHTML = `<i class="fas fa-user-md"></i> Doctor Prescription (Optional for &lt; ₹500)`;
            rxPill.className = "cat-badge cat-stable";
            rxPill.style = "";
            rxPill.innerText = "Direct Request";
            if (rxDesc) rxDesc.innerHTML = `Combined total below ₹500: direct same-sample re-check request allowed without prescription (requires Quality Team approval).`;
            if (noteStar) noteStar.style.display = "none";
            if (fileStar) fileStar.style.display = "none";
        }
    }
}

async function submitStage1RetestRequest() {
    if (!db || !currentUser || !activeBooking) return;
    if (isWindowExpired) {
        return showMsg("48-hour same-sample re-check window from sample collection has expired.", "Window Closed");
    }

    const evalRes = getSelectionEvaluation();
    if (evalRes.count === 0) {
        return showMsg("Please select at least 1 eligible test from your booking.", "Select Test");
    }
    if (evalRes.overMaxCount) {
        return showMsg(`Maximum ${BHV_RETEST_MAX_TESTS} tests can be selected per booking.`, "Max 2 Tests");
    }
    if (evalRes.hasExcluded || evalRes.overMaxTotal) {
        return showMsg("Selected tests do not meet same-sample / ₹1,500 eligibility rules.", "Not Eligible");
    }

    const doctorNote = String(document.getElementById("rtDoctorName")?.value || "").trim();
    const rxFileInput = document.getElementById("rtRxFileInput");
    const reasonCat = String(document.getElementById("rtReasonSelect")?.value || "").trim();
    const reasonExtra = String(document.getElementById("rtPatientReason")?.value || "").trim();
    const agreed = document.getElementById("rtPolicyAgree")?.checked;

    const hasRxFile = !!(rxFileInput && rxFileInput.files && rxFileInput.files.length > 0);
    if (evalRes.isRxMandatory && !hasRxFile) {
        return showMsg("For combined test value ₹500 – ₹1,500, uploading a doctor's written prescription is mandatory.", "Prescription Required");
    }
    if (!reasonCat) {
        return showMsg("Please select a reason for re-check.", "Reason Required");
    }
    if (reasonCat === "Other" && !reasonExtra) {
        return showMsg("Please explain your reason in the details box.", "Details Required");
    }
    if (!agreed) {
        return showMsg("Please accept the 48-hour same-sample re-check policy checkbox.", "Consent Required");
    }

    const reason = reasonExtra ? `${reasonCat} — ${reasonExtra}` : reasonCat;
    const btn = document.getElementById("btnSubmitStage1");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting Request...';

    try {
        let doctorRxUrl = "";
        let doctorRxBase64 = "";

        if (hasRxFile) {
            const file = rxFileInput.files[0];
            if (storage) {
                try {
                    const safeFile = `retest_rx_${activeOrderId}_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
                    const snap = await storage.ref().child(`prescriptions/${safeFile}`).put(file);
                    doctorRxUrl = await snap.ref.getDownloadURL();
                } catch (stErr) {
                    console.warn("Storage upload fallback:", stErr.message);
                }
            }
            if (!doctorRxUrl) {
                if (file.type && file.type.startsWith("image/")) {
                    doctorRxBase64 = await compressImageToBase64(file, 800);
                } else if (evalRes.isRxMandatory) {
                    throw new Error("Could not upload PDF. Please upload a clear photo (JPG/PNG) of the prescription.");
                }
            }
        }

        const pName = (currentPatient && (currentPatient.name || currentPatient.patient_name)) || activeBooking.patient_name || "Patient";
        const pMobile = (currentPatient && (currentPatient.mobile || currentPatient.mobile_number)) || activeBooking.mobile || currentUser.phoneNumber || "";
        const pEmail = (currentPatient && currentPatient.email) || activeBooking.email || "";
        const pUserId = (currentPatient && currentPatient.user_id) || localStorage.getItem("bhavya_user_id") || currentUser.uid;

        const cleanParamsPayload = evalRes.selected.map(p => ({
            name: p.name,
            package_name: p.packageName || "",
            is_from_package: !!p.isFromPackage,
            estimated_price: Number(p.estimatedPrice || 0),
            category: p.category.code,
            category_label: p.category.label
        }));
        const testNameSummary = cleanParamsPayload.map(p => p.name).join(", ");

        const payload = {
            order_id: activeOrderId,
            uid: currentUser.uid,
            user_id: pUserId,
            patient_name: pName,
            mobile: pMobile,
            email: pEmail,
            lab_id: activeBooking.lab_id || "Bhavya Diagnostics",
            test_name: testNameSummary,
            selected_parameters: cleanParamsPayload,
            selected_total_value: evalRes.totalValue,
            rx_mandatory_applied: evalRes.isRxMandatory,
            same_sample_only: true,
            super_admin_approval_required: true,
            doctor_consultation_note: doctorNote,
            doctor_rx_url: doctorRxUrl,
            doctor_rx_base64: doctorRxBase64,
            reason_category: reasonCat,
            reason: reason,
            policy_accepted: true,
            status: "Pending",
            admin_remarks: "",
            retest_report_url: "",
            created_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };

        await db.collection("retest_requests").doc(activeOrderId).set(payload);

        await sendAutoEmail({
            to: ["report@bhavyadiagnostics.com", "contact@bhavyadiagnostics.com"],
            subject: `🛡️ Same-Sample Re-check Request (Super Admin Review) (#${activeOrderId}) — ${pName}`,
            html: `<div style="font-family:Arial,sans-serif;padding:16px;border:1px solid #e2e8f0;border-radius:10px;">
                    <h3 style="color:#0056b3;margin-top:0;">Same-Sample Re-check Request (Super Admin Approval Required)</h3>
                    <ul>
                        <li><b>Order ID:</b> #${escapeHtml(activeOrderId)}</li>
                        <li><b>Patient:</b> ${escapeHtml(pName)} (${escapeHtml(pMobile)})</li>
                        <li><b>Selected Tests (${cleanParamsPayload.length}/2):</b> ${escapeHtml(testNameSummary)}</li>
                        <li><b>Combined Value:</b> ₹${evalRes.totalValue} (${evalRes.isRxMandatory ? "₹500–₹1,500 Rx Mandatory" : "Direct Request < ₹500"})</li>
                        <li><b>Doctor Note:</b> ${escapeHtml(doctorNote || "N/A")}</li>
                        <li><b>Reason:</b> ${escapeHtml(reason)}</li>
                        ${doctorRxUrl ? `<li><b>Prescription:</b> <a href="${escapeHtml(doctorRxUrl)}">View Uploaded Rx</a></li>` : ""}
                    </ul>
                   </div>`
        });

        await showMsg("Same-Sample Re-check request submitted! Currently under Quality Team review.", "🛡️ Request Submitted");
    } catch (err) {
        console.error("Stage 1 submit error:", err);
        showMsg("Submission failed: " + err.message, "Error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-paper-plane"></i> Submit Re-check Request';
    }
}

// =======================================================
// 5. STAGE ROUTER FOR EXISTING REQUESTS (STAGE 2 / 3 / 4)
// =======================================================
function renderActiveRetestStage(rt) {
    hideAllStages();
    const st = String(rt.status || "pending_call_proof").toLowerCase();

    if (st === "pending" || st === "pending_call_proof") {
        renderStage2Waiting(rt);
    } else if (st === "proof_shared") {
        renderStage3ProofAndDecision(rt);
    } else {
        renderStage4StatusAndVerdict(rt);
    }
}

function buildSelectedParamsBadgesHtml(rt) {
    const arr = Array.isArray(rt.selected_parameters) ? rt.selected_parameters : [];
    if (arr.length === 0) {
        return `<div><strong>Selected Test:</strong> ${escapeHtml(rt.test_name || "-")}</div>`;
    }
    return `
        <div style="font-weight:800; color:var(--text-main); margin-bottom:6px;">Selected Doubtful Parameters (${arr.length}):</div>
        ${arr.map(p => {
            const cat = classifyParameter(p.name, p.category);
            return `<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; padding:5px 0; border-bottom:1px dashed #e2e8f0;">
                <span><strong>${escapeHtml(p.name)}</strong>${p.package_name ? ` <small style="color:#64748b;">(${escapeHtml(p.package_name)})</small>` : ""}</span>
                <span class="cat-badge ${cat.css}">${escapeHtml(cat.label)}</span>
            </div>`;
        }).join("")}`;
}

function renderStage2Waiting(rt) {
    updateStepperUI(2);
    const sec = document.getElementById("stage2Section");
    const box = document.getElementById("stage2RequestSummary");
    if (!sec || !box) return;

    box.innerHTML = `
        ${buildSelectedParamsBadgesHtml(rt)}
        <div style="margin-top:8px;"><strong>Your Reason:</strong> ${escapeHtml(rt.reason || "-")}</div>
        ${rt.doctor_consultation_note ? `<div><strong>Doctor Consultation Note:</strong> ${escapeHtml(rt.doctor_consultation_note)}</div>` : ""}
        <div style="margin-top:8px; color:#b45309; font-weight:700;">
            <i class="fas fa-info-circle"></i> Next: Our Quality Team will call you, verify details &amp; upload the Lab Machine Run Proof. Need urgent help? Call <b>89501 12467</b>.
        </div>`;
    sec.classList.remove("hidden");
}

// =======================================================
// 6. STAGE 3: MACHINE PROOF VIEWER + STORED/FRESH + UPI
// =======================================================
function getStage3OptionRules(rt) {
    const b2b = Math.max(0, Number(rt.admin_b2b_cost || 0));
    const waivedFree = rt.admin_waived_free === true;
    const override = String(rt.admin_mode_override || "auto").toLowerCase();

    const params = Array.isArray(rt.selected_parameters) ? rt.selected_parameters : [];
    const hasStable = rt.has_stable === true || params.some(p => p.category === "stable");
    const hasFluctuating = rt.has_fluctuating === true || params.some(p => p.category === "fluctuating");
    const allNonStorable = params.length > 0 && params.every(p => p.category === "non_storable");

    let allowStored = true;
    let allowFresh = false; // Same-Sample Only policy
    let lockReason = "";

    if (override === "proof_only") {
        allowStored = false;
        allowFresh = false;
        lockReason = "Our Quality Team noted that the stored sample is unstable/insufficient or this parameter only qualifies for Machine/Slide verification.";
    } else if (override === "stored_only") {
        allowStored = true;
        allowFresh = false;
        lockReason = "Only Stored Sample Re-check is enabled for these parameters.";
    } else if (override === "allow_both") {
        allowStored = true;
        allowFresh = false;
    } else {
        // Automatic 3-category enforcement
        if (allNonStorable) {
            allowStored = false;
            allowFresh = false;
            lockReason = "Selected parameters are Non-Storable (Urine/Stool/ESR/Culture/ECG/PFT) — eligible for Lab Machine / Slide Verification Proof only.";
        } else if (!hasStable && hasFluctuating) {
            allowStored = true;
            allowFresh = false;
            lockReason = "Selected parameters are biologically fluctuating (Sugar/Platelets/Electrolytes etc.) — only Stored Sample Re-check is eligible under Triple Protection (Fresh Sample ±15% refund does not apply).";
        }
    }

    const storedFee = waivedFree ? 0 : b2b;
    const freshFee = waivedFree ? 0 : (b2b + FRESH_KIT_COLLECTION_CHARGE);

    return { allowStored, allowFresh, storedFee, freshFee, waivedFree, b2b, lockReason };
}

function renderStage3ProofAndDecision(rt) {
    updateStepperUI(3);
    const sec = document.getElementById("stage3Section");
    if (!sec) return;
    sec.classList.remove("hidden");

    document.getElementById("stage3SelectedParamsSummary").innerHTML = buildSelectedParamsBadgesHtml(rt);

    // Render Machine Proof (Image or PDF)
    const mediaWrap = document.getElementById("machineProofMediaWrap");
    const proofUrl = String(rt.machine_proof_url || "").trim();
    const proofB64 = String(rt.machine_proof_base64 || "").trim();
    const finalSrc = proofUrl || proofB64;

    if (finalSrc) {
        const isPdf = proofUrl.toLowerCase().includes(".pdf") || finalSrc.startsWith("data:application/pdf");
        if (isPdf) {
            mediaWrap.innerHTML = `<a href="${escapeHtml(finalSrc)}" target="_blank" rel="noopener noreferrer" class="btn-primary" style="text-decoration:none; max-width:300px; margin:6px auto;"><i class="fas fa-file-pdf"></i> Open Machine Proof PDF</a>`;
        } else {
            mediaWrap.innerHTML = `
                <img src="${escapeHtml(finalSrc)}" alt="Lab Machine Run Proof">
                <a href="${escapeHtml(finalSrc)}" target="_blank" rel="noopener noreferrer" style="font-size:12px; font-weight:800; color:var(--primary); text-decoration:none;">
                    <i class="fas fa-external-link-alt"></i> View Full Size Proof
                </a>`;
        }
    } else {
        mediaWrap.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted); padding:10px;">Lab QC &amp; machine values verified by partner lab (see Lab Remarks below).</div>`;
    }

    document.getElementById("adminCallRemarksBox").innerHTML = `
        <strong><i class="fas fa-comment-medical" style="color:var(--primary);"></i> Quality Team / Lab Remarks:</strong><br>
        ${escapeHtml(rt.admin_call_remarks || rt.admin_remarks || "Verification call completed and machine run data checked with partner NABL laboratory.")}`;

    // Configure Options & Fees
    const rules = getStage3OptionRules(rt);

    const optStored = document.getElementById("decOptStored");
    const radStored = document.getElementById("radStored");
    const storedPill = document.getElementById("storedFeePill");
    const storedDesc = document.getElementById("storedOptDesc");

    const optFresh = document.getElementById("decOptFresh");
    const radFresh = document.getElementById("radFresh");
    const freshPill = document.getElementById("freshFeePill");
    const freshDesc = document.getElementById("freshOptDesc");

    storedPill.innerText = rules.storedFee === 0 ? "FREE (₹0)" : `₹${rules.storedFee.toLocaleString("en-IN")} Security`;
    storedPill.classList.toggle("free", rules.storedFee === 0);
    storedDesc.innerText = rules.storedFee === 0
        ? "Our Quality Team has waived the B2B security fee! Free re-run on your preserved lab sample."
        : `Refundable B2B Security Deposit (₹${rules.storedFee}). 100% refunded if variation exceeds ±15%; adjusted in lab cost if within ±15%.`;

    freshPill.innerText = rules.freshFee === 0 ? "FREE (₹0)" : `₹${rules.freshFee.toLocaleString("en-IN")} Security`;
    freshPill.classList.toggle("free", rules.freshFee === 0);
    freshDesc.innerText = rules.freshFee === 0
        ? "Our Quality Team has waived the Fresh Sample re-check fee! Free fresh home collection & re-test."
        : `B2B Security (₹${rules.b2b}) + ₹${FRESH_KIT_COLLECTION_CHARGE} Home Collection & Kit Charge = ₹${rules.freshFee}. 100% refunded if verified lab error (> ±15%).`;

    optStored.classList.toggle("locked", !rules.allowStored);
    radStored.disabled = !rules.allowStored;

    optFresh.classList.toggle("locked", !rules.allowFresh);
    radFresh.disabled = !rules.allowFresh;

    const lockWarn = document.getElementById("stage3LockWarning");
    if (rules.lockReason) {
        lockWarn.innerHTML = `<i class="fas fa-info-circle"></i> ${escapeHtml(rules.lockReason)}`;
        lockWarn.classList.remove("hidden");
    } else {
        lockWarn.classList.add("hidden");
    }

    // Default select Satisfied if nothing chosen yet
    if (!stage3SelectedDecision) {
        selectStage3Decision("satisfied");
    } else {
        selectStage3Decision(stage3SelectedDecision);
    }
}

window.selectStage3Decision = function (choice) {
    if (!activeRetestData) return;
    const rules = getStage3OptionRules(activeRetestData);

    if (choice === "stored_sample" && !rules.allowStored) return;
    if (choice === "fresh_sample" && !rules.allowFresh) return;

    stage3SelectedDecision = choice;

    const map = {
        satisfied: { el: "decOptSatisfied", rad: "radSatisfied" },
        stored_sample: { el: "decOptStored", rad: "radStored" },
        fresh_sample: { el: "decOptFresh", rad: "radFresh" }
    };
    Object.keys(map).forEach(k => {
        const card = document.getElementById(map[k].el);
        const rad = document.getElementById(map[k].rad);
        if (card) card.classList.toggle("selected", k === choice);
        if (rad) rad.checked = (k === choice);
    });

    const upiBox = document.getElementById("stage3UpiBox");
    const amtEl = document.getElementById("upiPayableAmt");
    const submitBtn = document.getElementById("btnSubmitStage3");

    let payable = 0;
    if (choice === "stored_sample") payable = rules.storedFee;
    else if (choice === "fresh_sample") payable = rules.freshFee;

    if (payable > 0) {
        upiBox.style.display = "block";
        if (amtEl) amtEl.innerText = payable.toLocaleString("en-IN");
        submitBtn.className = "btn-primary";
        submitBtn.innerHTML = `<i class="fas fa-shield-alt"></i> Submit Security Fee (₹${payable.toLocaleString("en-IN")}) &amp; Confirm Re-check`;
    } else {
        upiBox.style.display = "none";
        if (choice === "satisfied") {
            submitBtn.className = "btn-primary btn-success";
            submitBtn.innerHTML = `<i class="fas fa-check-circle"></i> Mark Satisfied &amp; Close Request`;
        } else {
            submitBtn.className = "btn-primary btn-success";
            submitBtn.innerHTML = `<i class="fas fa-check"></i> Confirm Free Re-check (₹0)`;
        }
    }
};

function bindPaymentScreenshotInput() {
    const fileEl = document.getElementById("rtPaySsInput");
    if (!fileEl) return;
    fileEl.addEventListener("change", async (e) => {
        const file = e.target.files[0];
        const prev = document.getElementById("rtPaySsPreview");
        if (!file) {
            payScreenshotBase64 = "";
            if (prev) prev.innerHTML = "";
            return;
        }
        try {
            payScreenshotBase64 = await compressImageToBase64(file, 720);
            if (prev) {
                prev.innerHTML = `<img src="${payScreenshotBase64}" alt="Payment Screenshot Preview" style="max-height:140px; border-radius:8px; border:1px solid #93c5fd;">`;
            }
        } catch (err) {
            showMsg("Could not read screenshot image.", "Image Error");
        }
    });
}

async function submitStage3Decision() {
    if (!db || !currentUser || !activeRetestDocId || !activeRetestData) return;
    if (!stage3SelectedDecision) {
        return showMsg("Please choose an option first.", "Selection Required");
    }

    const rules = getStage3OptionRules(activeRetestData);
    let payable = 0;
    if (stage3SelectedDecision === "stored_sample") payable = rules.storedFee;
    else if (stage3SelectedDecision === "fresh_sample") payable = rules.freshFee;

    const utr = String(document.getElementById("rtPayUtrInput")?.value || "").trim();

    if (payable > 0 && !utr && !payScreenshotBase64) {
        return showMsg("Please enter the UPI Transaction ID / UTR Number or upload your payment screenshot to confirm re-check.", "Security Payment Proof Required");
    }

    const btn = document.getElementById("btnSubmitStage3");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';

    try {
        let nextStatus = "closed_satisfied";
        let payStatus = "not_required";
        let bookingBadge = "Closed (Satisfied)";

        if (stage3SelectedDecision === "stored_sample" || stage3SelectedDecision === "fresh_sample") {
            if (payable > 0) {
                nextStatus = "payment_submitted";
                payStatus = "pending_verification";
                bookingBadge = "Security Paid — Re-check Pending";
            } else {
                nextStatus = "recheck_in_progress";
                payStatus = "waived_free";
                bookingBadge = "Free Re-check In Progress";
            }
        }

        await db.collection("retest_requests").doc(activeRetestDocId).update({
            patient_decision: stage3SelectedDecision,
            recheck_mode: stage3SelectedDecision === "satisfied" ? "none" : stage3SelectedDecision,
            security_fee_payable: payable,
            payment_utr: payable > 0 ? utr : "",
            payment_screenshot: payable > 0 ? payScreenshotBase64 : "",
            payment_status: payStatus,
            status: nextStatus,
            workflow_stage: 4,
            patient_decided_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        if (activeBooking && activeBooking.id) {
            db.collection("bookings").doc(activeBooking.id).set({
                retest_status: bookingBadge
            }, { merge: true }).catch(() => {});
        }

        const modeTxt = stage3SelectedDecision === "satisfied"
            ? "Patient Satisfied — Case Closed"
            : (stage3SelectedDecision === "stored_sample" ? "Stored Sample Re-check" : "Fresh Sample / Different Lab Re-check");

        await sendAutoEmail({
            to: ["report@bhavyadiagnostics.com", "contact@bhavyadiagnostics.com"],
            subject: `🛡️ Re-check Decision (#${activeOrderId}): ${modeTxt}`,
            html: `<div style="font-family:Arial,sans-serif;padding:16px;border:1px solid #e2e8f0;border-radius:10px;">
                    <h3 style="color:#0056b3;margin-top:0;">Patient Re-check Decision Received</h3>
                    <ul>
                        <li><b>Order ID:</b> #${escapeHtml(activeOrderId)}</li>
                        <li><b>Patient:</b> ${escapeHtml(activeRetestData.patient_name || "")} (${escapeHtml(activeRetestData.mobile || "")})</li>
                        <li><b>Decision:</b> ${escapeHtml(modeTxt)}</li>
                        <li><b>Security Fee:</b> ₹${payable} ${utr ? `(UTR: ${escapeHtml(utr)})` : ""}</li>
                    </ul>
                   </div>`
        });

        await showMsg(
            stage3SelectedDecision === "satisfied"
                ? "Thank you! Your verification request is now closed."
                : (payable > 0
                    ? `Security deposit proof (₹${payable}) submitted! Our team will verify your payment and process the ${modeTxt}.`
                    : `Free ${modeTxt} confirmed! Our lab team is processing your re-check now.`),
            "Decision Saved"
        );
    } catch (err) {
        console.error("Stage 3 error:", err);
        showMsg("Could not save your decision: " + err.message, "Error");
    } finally {
        btn.disabled = false;
    }
}

// =======================================================
// 7. STAGE 4: FINAL VERDICT, ±15% REFUND & REPORT DOWNLOAD
// =======================================================
function renderStage4StatusAndVerdict(rt) {
    updateStepperUI(4);
    const sec = document.getElementById("stage4Section");
    const iconCircle = document.getElementById("st4IconCircle");
    const titleEl = document.getElementById("st4Title");
    const subEl = document.getElementById("st4Subtitle");
    const detailsEl = document.getElementById("st4DetailsBox");
    const actionWrap = document.getElementById("st4ActionWrap");
    if (!sec) return;

    sec.classList.remove("hidden");

    const st = String(rt.status || "").toLowerCase();
    const modeLabel = rt.recheck_mode === "fresh_sample"
        ? "Fresh Sample / Different Lab"
        : (rt.recheck_mode === "stored_sample" ? "Stored Sample (Same Lab)" : "Machine Proof Verification");
    const feePaid = Number(rt.security_fee_payable || 0);

    let extraHtml = "";
    let btnHtml = `<a href="../patient_dashboard/patient_dashboard.html" class="btn-primary" style="text-decoration:none;"><i class="fas fa-home"></i> Back to My Dashboard</a>`;

    if (st === "closed_satisfied") {
        iconCircle.style.background = "var(--success-soft)";
        iconCircle.style.color = "var(--success-dark)";
        iconCircle.innerHTML = '<i class="fas fa-check-circle"></i>';
        titleEl.innerText = "Verification Closed — Patient Satisfied";
        subEl.innerText = "You reviewed the Lab Machine Run Proof and confirmed satisfaction with the original report.";
    } else if (st === "payment_submitted") {
        iconCircle.style.background = "var(--warning-soft)";
        iconCircle.style.color = "#d97706";
        iconCircle.innerHTML = '<i class="fas fa-hourglass-half"></i>';
        titleEl.innerText = "Security Deposit Verification Pending";
        subEl.innerText = "We received your security deposit details. Once verified by our team, your re-check will begin immediately.";
        extraHtml = `<div><strong>Security Deposit:</strong> ₹${feePaid} ${rt.payment_utr ? `(UTR: ${escapeHtml(rt.payment_utr)})` : "(Screenshot Attached)"}</div>`;
    } else if (st === "approved" || st === "recheck_in_progress") {
        iconCircle.style.background = "var(--primary-light)";
        iconCircle.style.color = "var(--primary)";
        iconCircle.innerHTML = '<i class="fas fa-sync-alt fa-spin"></i>';
        titleEl.innerText = "Re-check In Progress";
        subEl.innerText = "Your re-check is approved and being processed by our NABL partner lab. The verified report will appear right here.";
        extraHtml = `<div><strong>Security Fee:</strong> ${feePaid > 0 ? "₹" + feePaid + " (Verified)" : "Waived Free (₹0)"}</div>`;
    } else if (st === "rejected") {
        iconCircle.style.background = "var(--danger-soft)";
        iconCircle.style.color = "var(--danger)";
        iconCircle.innerHTML = '<i class="fas fa-times-circle"></i>';
        titleEl.innerText = "Re-check Request Closed / Rejected";
        subEl.innerText = rt.admin_remarks || "This request could not be processed under Triple Protection criteria.";
    } else if (st === "completed") {
        const isLabError = String(rt.verdict_range || "").toLowerCase() === "above_15_lab_error";
        iconCircle.style.background = isLabError ? "var(--success-soft)" : "var(--primary-light)";
        iconCircle.style.color = isLabError ? "var(--success-dark)" : "var(--primary)";
        iconCircle.innerHTML = isLabError ? '<i class="fas fa-undo"></i>' : '<i class="fas fa-check-double"></i>';
        titleEl.innerText = isLabError
            ? "Lab Variation (> ±15%) Confirmed — 100% Refund Approved"
            : "Re-check Completed — Report Matched (Within ±15%)";
        subEl.innerText = isLabError
            ? "Verified variation exceeded ±15%. Your updated verified report is ready and 100% of your security deposit is refunded."
            : "Re-checked values matched within the clinical ±15% range, confirming your original report was accurate.";

        extraHtml = `
            <div style="margin-top:8px; padding:10px 12px; border-radius:9px; background:${isLabError ? "#ecfdf5" : "#eff6ff"}; border:1px solid ${isLabError ? "#6ee7b7" : "#93c5fd"}; color:${isLabError ? "#065f46" : "#1e3a8a"}; font-weight:700;">
                <strong>±15% Clinical Verdict:</strong> ${isLabError ? "Variation > 15% — Security Fee 100% Refunded" : "Within ±15% Clinical Range — Original Report Accurate"}
                ${rt.refund_status ? `<br><strong>Refund Note:</strong> ${escapeHtml(rt.refund_status)}` : ""}
            </div>`;

        if (rt.retest_report_url) {
            btnHtml = `
                <a href="${escapeHtml(rt.retest_report_url)}" target="_blank" rel="noopener noreferrer" class="btn-primary btn-success" style="text-decoration:none; margin-bottom:10px;">
                    <i class="fas fa-file-download"></i> Download Verified Re-check Report PDF
                </a>` + btnHtml;
        }
    }

    detailsEl.innerHTML = `
        ${buildSelectedParamsBadgesHtml(rt)}
        <div style="margin-top:9px;"><strong>Re-check Mode:</strong> ${escapeHtml(modeLabel)}</div>
        ${extraHtml}
        ${rt.admin_remarks ? `<div style="margin-top:8px;"><strong>Lab / Quality Team Remarks:</strong> ${escapeHtml(rt.admin_remarks)}</div>` : ""}`;

    actionWrap.innerHTML = btnHtml;
}
