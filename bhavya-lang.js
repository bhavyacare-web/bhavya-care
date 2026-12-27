// =======================================================
// BHAVYA DIAGNOSTICS - CUSTOM ENGLISH | हिंदी ENGINE (ZERO GOOGLE TRANSLATE)
// Preserves test names, prices (₹), Order IDs, mobile numbers & brand names cleanly.
// =======================================================
(function (root) {
    "use strict";

    // Never run on internal staff pages
    if (typeof window !== "undefined" && /\/(?:admin|wa_desk)\.html$/i.test(window.location.pathname || "")) {
        return;
    }

    const STORAGE_KEY = "bhavya_lang";

    // Curated natural colloquial Hindi UI dictionary (exact lowercase normalized match)
    const EXACT_HI = Object.freeze({
        // Navigation & Common Actions
        "home": "होम",
        "book test": "टेस्ट बुक करें",
        "book tests": "टेस्ट बुक करें",
        "book now": "अभी बुक करें",
        "book lab tests": "लैब टेस्ट बुक करें",
        "book lab tests & packages": "लैब टेस्ट और हेल्थ पैकेज बुक करें",
        "book a test": "टेस्ट बुक करें",
        "health packages": "हेल्थ पैकेज",
        "popular packages": "लोकप्रिय पैकेज",
        "popular health packages": "लोकप्रिय हेल्थ पैकेज",
        "view all packages": "सभी पैकेज देखें",
        "view all tests": "सभी टेस्ट देखें",
        "view details": "विवरण देखें",
        "see details": "विवरण देखें",
        "included tests": "शामिल टेस्ट",
        "upload prescription": "पर्ची (प्रिस्क्रिप्शन) अपलोड करें",
        "whatsapp prescription": "व्हाट्सएप पर पर्ची भेजें",
        "vip membership": "VIP मेंबरशिप",
        "vip plan": "VIP प्लान",
        "6-month vip plan": "6-माह VIP प्लान",
        "join vip": "VIP बनें",
        "join vip now": "अभी VIP बनें",
        "dashboard": "डैशबोर्ड",
        "my dashboard": "मेरा डैशबोर्ड",
        "back to dashboard": "डैशबोर्ड पर वापस जाएँ",
        "back to my dashboard": "मेरे डैशबोर्ड पर वापस जाएँ",
        "patient dashboard": "पेशेंट डैशबोर्ड",
        "login": "लॉगिन",
        "login / signup": "लॉगिन / रजिस्टर",
        "sign in": "लॉगिन करें",
        "logout": "लॉगआउट",
        "sign out": "लॉगआउट",
        "about us": "हमारे बारे में",
        "contact us": "संपर्क करें",
        "call us": "कॉल करें",
        "call now": "अभी कॉल करें",
        "close": "बंद करें",
        "cancel": "रद्द करें",
        "confirm": "कन्फ़र्म करें",
        "continue": "आगे बढ़ें",
        "proceed": "आगे बढ़ें",
        "next": "आगे",
        "back": "पीछे",
        "save": "सेव करें",
        "submit": "सबमिट करें",
        "refresh": "रिफ़्रेश करें",
        "search": "खोजें",
        "apply": "लागू करें",
        "remove": "हटाएँ",
        "edit": "बदलें",
        "change": "बदलें",
        "add": "जोड़ें",
        "+ add": "+ जोड़ें",
        "added": "जुड़ गया",
        "✓ added": "✓ जुड़ गया",
        "select": "चुनें",
        "selected": "चुना गया",
        "clear": "साफ़ करें",
        "clear all": "सब हटाएँ",
        "get app": "ऐप डाउनलोड करें",
        "open app": "ऐप खोलें",
        "enable alerts": "अलर्ट चालू करें",

        // Home & Trust Highlights
        "home collection": "घर से सैंपल कलेक्शन",
        "home sample collection": "घर से सैंपल कलेक्शन",
        "free home collection": "मुफ़्त होम कलेक्शन",
        "centre visit": "सेंटर विज़िट",
        "center visit": "सेंटर विज़िट",
        "visit our centre": "हमारे सेंटर पर आएँ",
        "same day reports": "उसी दिन रिपोर्ट",
        "nabl accredited partner labs": "NABL मान्यता प्राप्त पार्टनर लैब्स",
        "triple protection": "ट्रिपल प्रोटेक्शन",
        "how it works": "यह कैसे काम करता है",
        "frequently asked questions": "अक्सर पूछे जाने वाले सवाल",
        "patient reviews": "मरीज़ों के रिव्यू",
        "our timings": "हमारा समय",
        "privacy policy": "प्राइवेसी पॉलिसी",
        "terms & conditions": "नियम व शर्तें",
        "terms and conditions": "नियम व शर्तें",
        "refund policy": "रिफ़ंड पॉलिसी",
        "refund & cancellation policy": "रिफ़ंड व कैंसिलेशन पॉलिसी",

        // Health Chips & Categories
        "all tests": "सभी टेस्ट",
        "full body": "फुल बॉडी",
        "full body checkup": "फुल बॉडी चेकअप",
        "fever": "बुख़ार",
        "thyroid": "थायरॉइड",
        "diabetes": "शुगर / डायबिटीज़",
        "vitamin": "विटामिन",
        "vitamins": "विटामिन",
        "heart & lipid": "दिल और कोलेस्ट्रॉल",
        "liver": "लिवर",
        "kidney": "किडनी",

        // Booking & Checkout Flow
        "view cart": "कार्ट देखें",
        "your cart": "आपका कार्ट",
        "cart": "कार्ट",
        "proceed to checkout": "बुकिंग के लिए आगे बढ़ें",
        "confirm booking": "बुकिंग कन्फ़र्म करें",
        "confirm & book now": "कन्फ़र्म करें और बुक करें",
        "confirm & pay now": "कन्फ़र्म करें और पेमेंट करें",
        "pay now": "अभी पेमेंट करें",
        "pay online": "ऑनलाइन पेमेंट करें",
        "pay on collection": "सैंपल कलेक्शन पर भुगतान",
        "cash / upi on collection": "सैंपल कलेक्शन पर कैश / UPI",
        "select patient": "मरीज़ चुनें",
        "add family member": "परिवार का सदस्य जोड़ें",
        "add new member": "नया सदस्य जोड़ें",
        "select member": "सदस्य चुनें",
        "select address": "पता चुनें",
        "add new address": "नया पता जोड़ें",
        "collection address": "सैंपल कलेक्शन का पता",
        "collection date": "सैंपल कलेक्शन की तारीख़",
        "collection time": "सैंपल कलेक्शन का समय",
        "collection time slot": "सैंपल कलेक्शन का समय स्लॉट",
        "today": "आज",
        "tomorrow": "कल",
        "check pincode": "पिनकोड जाँचें",
        "your pincode": "आपका पिनकोड",
        "use current location": "मौजूदा लोकेशन लें",
        "fasting": "खाली पेट (फ़ास्टिंग)",
        "fasting required": "खाली पेट (फ़ास्टिंग) ज़रूरी",
        "not required": "ज़रूरी नहीं",
        "no fasting required": "खाली पेट ज़रूरी नहीं",
        "reporting time": "रिपोर्ट मिलने का समय",
        "estimated report time": "अनुमानित रिपोर्ट समय",
        "bill summary": "बिल का विवरण",
        "total mrp": "कुल MRP",
        "tests subtotal": "टेस्ट का कुल मूल्य",
        "collection charge": "कलेक्शन चार्ज",
        "home collection charge": "होम कलेक्शन चार्ज",
        "total payable": "कुल देय राशि",
        "estimated total payable": "अनुमानित कुल राशि",
        "total savings": "कुल बचत",
        "promo code": "प्रोमो कोड",
        "referral code": "रेफ़रल कोड",
        "apply promo code": "प्रोमो कोड लागू करें",
        "use wallet balance": "वॉलेट बैलेंस इस्तेमाल करें",
        "hard copy report": "प्रिंटेड (हार्ड कॉपी) रिपोर्ट",
        "whatsapp updates": "व्हाट्सएप अपडेट्स",

        // Form Labels & Gender/OTP
        "patient name": "मरीज़ का नाम",
        "full name": "पूरा नाम",
        "mobile number": "मोबाइल नंबर",
        "enter mobile number": "मोबाइल नंबर डालें",
        "send otp": "OTP भेजें",
        "verify otp": "OTP सत्यापित करें",
        "resend otp": "OTP दोबारा भेजें",
        "date of birth": "जन्म तिथि",
        "age": "उम्र",
        "years": "वर्ष",
        "months": "महीने",
        "days": "दिन",
        "gender": "लिंग",
        "select gender": "लिंग चुनें",
        "male": "पुरुष",
        "female": "महिला",
        "other": "अन्य",
        "email": "ईमेल",
        "pincode": "पिनकोड",
        "house no, street, landmark": "मकान नं., गली, लैंडमार्क",
        "sector / local area": "सेक्टर / एरिया",

        // Patient Dashboard Tabs & Sections
        "overview": "सारांश",
        "my bookings": "मेरी बुकिंग्स",
        "bookings": "बुकिंग्स",
        "my reports": "मेरी रिपोर्ट्स",
        "reports": "रिपोर्ट्स",
        "report pdf": "रिपोर्ट PDF",
        "download report": "रिपोर्ट डाउनलोड करें",
        "download report pdf": "रिपोर्ट PDF डाउनलोड करें",
        "view report": "रिपोर्ट देखें",
        "my wallet": "मेरा वॉलेट",
        "wallet": "वॉलेट",
        "wallet & referrals": "वॉलेट और रेफ़रल",
        "wallet balance": "वॉलेट बैलेंस",
        "total wallet balance": "कुल वॉलेट बैलेंस",
        "withdrawable balance": "निकालने योग्य बैलेंस (Withdrawable)",
        "booking-only balance": "सिर्फ़ बुकिंग बैलेंस (Bonus)",
        "withdraw money": "पैसे निकालें (UPI)",
        "withdraw to upi": "UPI में पैसे निकालें",
        "my family": "मेरा परिवार",
        "family members": "परिवार के सदस्य",
        "saved addresses": "सेव किए गए पते",
        "my profile": "मेरी प्रोफ़ाइल",
        "profile": "प्रोफ़ाइल",
        "help & support": "मदद और सहायता",
        "support": "सहायता",
        "refer & earn": "रेफ़र करें और कमाएँ",
        "share & earn": "शेयर करें और कमाएँ",
        "my joined members (qr / invite)": "मेरे जुड़े हुए सदस्य (QR / लिंक)",
        "view joined members": "जुड़े हुए सदस्य देखें",
        "partner milestone free rewards": "पार्टनर माइलस्टोन मुफ़्त पैकेज",
        "withdrawal & commission partner program": "विड्रॉल और कमीशन पार्टनर प्रोग्राम",
        "apply for partner kyc →": "पार्टनर KYC के लिए आवेदन करें →",
        "cancel booking": "बुकिंग रद्द करें",
        "confirm cancellation": "बुकिंग रद्द कन्फ़र्म करें",
        "reschedule": "समय बदलें",
        "reschedule slot": "स्लॉट बदलें",
        "rate your experience": "अपना अनुभव रेट करें",
        "pending": "पेंडिंग",
        "confirmed": "कन्फ़र्म",
        "sample collected": "सैंपल कलेक्ट हो गया",
        "completed": "पूर्ण",
        "cancelled": "रद्द",
        "paid": "भुगतान हो गया",
        "due": "भुगतान बाकी",

        // Retest / Same-Sample Re-check
        "same-sample re-check request": "उसी सैंपल से री-चेक रिक्वेस्ट",
        "submit re-check request": "री-चेक रिक्वेस्ट सबमिट करें",
        "reason for re-check": "री-चेक कराने का कारण",
        "-- select reason --": "-- कारण चुनें --",
        "value much higher/lower than expected": "रिजल्ट उम्मीद से बहुत ज़्यादा या कम आया है",
        "doctor advised re-verification": "डॉक्टर ने दोबारा जाँच की सलाह दी है",
        "mismatch with recent report": "हाल की पिछली रिपोर्ट से मेल नहीं खा रहा",
        "symptoms do not match report": "लक्षण रिपोर्ट से मेल नहीं खा रहे",
        "other (explain below)": "अन्य (नीचे लिखें)",
        "same-sample re-check approved": "उसी सैंपल से री-चेक स्वीकृत",
        "re-check request under quality review": "री-चेक रिक्वेस्ट क्वालिटी टीम की जाँच में है",
        "re-check request rejected": "री-चेक रिक्वेस्ट अस्वीकृत",
        "same-sample re-check completed": "री-चेक रिपोर्ट तैयार है",
        "download verified re-test pdf": "वेरिफ़ाइड री-टेस्ट PDF डाउनलोड करें",
        "direct request": "सीधी रिक्वेस्ट (बिना पर्ची)",
        "optional": "वैकल्पिक",
        "mandatory": "अनिवार्य",
        "eligible": "योग्य (Eligible)",

        // VIP Membership
        "vip member": "VIP मेंबर",
        "basic member": "बेसिक मेंबर",
        "vip pending": "VIP वेरिफ़िकेशन पेंडिंग",
        "pending verification": "वेरिफ़िकेशन पेंडिंग",
        "free blood package": "मुफ़्त ब्लड पैकेज",
        "claim free package": "मुफ़्त पैकेज बुक करें",
        "renew vip plan": "VIP प्लान रिन्यू करें",
        "open in google maps": "Google Maps में खोलें",
        "open in maps": "Maps में खोलें",
        "view on google maps": "Google Maps पर देखें",
        "get directions": "रास्ता देखें (Directions)",
        "rate us on google": "Google पर रिव्यू दें",
        "write a google review": "Google पर रिव्यू लिखें",
        "share feedback on google": "Google पर फ़ीडबैक दें",
        "find us on google maps": "Google Maps पर हमारा सेंटर खोजें",
        "centre visit selected ✓": "सेंटर विज़िट चुना गया ✓",
        "view map": "नक्शा देखें",
        "view full re-check terms & conditions →": "पूरे री-चेक नियम व शर्तें देखें →",
        "full t&c": "पूरे नियम व शर्तें",
        "not eligible for re-test": "री-टेस्ट के लिए योग्य नहीं",
        "doctor's prescription mandatory": "डॉक्टर की पर्ची अनिवार्य",
        "quality team approval": "क्वालिटी टीम अप्रूवल"
    });

    // Safe regex templates for dynamic text (preserving numbers, ₹ prices, test names & Order IDs)
    const REGEX_HI = [
        [/^Request Same-Sample Re-check \((\d+h left)\)$/i, (_, t) => `उसी सैंपल से री-चेक रिक्वेस्ट (${t.replace("h left", " घंटे बाकी")})`],
        [/^Selected:\s*(\d+)\s*\/\s*(\d+)$/i, (_, a, b) => `चुने गए: ${a} / ${b}`],
        [/^Selected\s*\((\d+)\/(\d+)\):\s*(₹[\d,]+)$/i, (_, a, b, p) => `चुने गए (${a}/${b}): ${p}`],
        [/^Total:\s*(₹[\d,]+)$/i, (_, p) => `कुल: ${p}`],
        [/^(\d+)h left \(Same Sample\)$/i, (_, h) => `${h} घंटे बाकी (उसी सैंपल पर)`],
        [/^(\d+)h (\d+)m left$/i, (_, h, m) => `${h} घंटे ${m} मिनट बाकी`],
        [/^(\d+)\s+tests inside$/i, (_, n) => `अंदर ${n} टेस्ट शामिल`],
        [/^Above (₹[\d,]+) — Not eligible$/i, (_, p) => `${p} से ऊपर — री-रन योग्य नहीं`],
        [/^Exceeds (₹[\d,]+) limit$/i, (_, p) => `${p} की सीमा से अधिक`],
        [/^MANDATORY \((₹[\d,]+–₹[\d,]+)\)$/i, (_, r) => `अनिवार्य (${r})`],
        [/^Order\s+(#[A-Za-z0-9-]+)$/i, (_, id) => `ऑर्डर ${id}`],
        [/^Order ID:\s*(#[A-Za-z0-9-]+)$/i, (_, id) => `ऑर्डर नं.: ${id}`],
        [/^Welcome,\s+(.+)$/i, (_, n) => `नमस्ते, ${n}`],
        [/^Hi,\s+(.+)$/i, (_, n) => `नमस्ते, ${n}`],
        [/^48-hour same-sample re-check window closed.*$/i, () => "सैंपल कलेक्शन से 48 घंटे की री-चेक विंडो बंद हो चुकी है।"],
        [/^Same-sample re-check is available on paid completed orders\.$/i, () => "उसी सैंपल से री-चेक केवल पेड और पूर्ण ऑर्डर्स पर उपलब्ध है।"],
        [/^Doctor's Prescription \(Optional for < ₹500\)$/i, () => "डॉक्टर की पर्ची (₹500 से नीचे वैकल्पिक)"],
        [/^Upload Doctor's Prescription$/i, () => "डॉक्टर की पर्ची अपलोड करें"],
        [/^No tests added yet\.$/i, () => "अभी कोई टेस्ट नहीं जोड़ा गया है।"]
    ];

    const PLACEHOLDER_HI = Object.freeze({
        "search tests, packages...": "टेस्ट या पैकेज खोजें (जैसे CBC, Thyroid, Vitamin D)...",
        "search for tests, health packages (e.g. cbc, thyroid, vitamin d)...": "टेस्ट या हेल्थ पैकेज खोजें (जैसे CBC, Thyroid, Vitamin D)...",
        "search blood tests, packages...": "ब्लड टेस्ट या पैकेज खोजें...",
        "enter 10-digit mobile number": "10 अंकों का मोबाइल नंबर डालें",
        "enter 6-digit pincode": "6 अंकों का पिनकोड डालें",
        "enter promo or referral code": "प्रोमो या रेफ़रल कोड डालें",
        "full name": "पूरा नाम लिखें",
        "house no, street, landmark": "मकान नं., गली, लैंडमार्क लिखें",
        "additional details / doctor's note (optional unless other)...": "अतिरिक्त जानकारी / डॉक्टर का नोट (वैकल्पिक)...",
        "reason for cancellation...": "बुकिंग रद्द करने का कारण लिखें..."
    });

    function clearStaleGoogleTranslateCookies() {
        if (typeof document === "undefined") return;
        try {
            if (!document.cookie || !document.cookie.includes("googtrans=")) return;
            const host = (window.location && window.location.hostname) || "";
            document.cookie = "googtrans=;path=/;expires=Thu, 01 Jan 1970 00:00:00 GMT";
            if (host && host.includes(".")) {
                document.cookie = `googtrans=;path=/;domain=.${host.replace(/^www\./, "")};expires=Thu, 01 Jan 1970 00:00:00 GMT`;
                document.cookie = `googtrans=;path=/;domain=${host};expires=Thu, 01 Jan 1970 00:00:00 GMT`;
            }
        } catch (e) {}
    }

    function translateTextToHindi(rawStr) {
        if (typeof rawStr !== "string") return rawStr;
        const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(rawStr);
        if (!m || !m[2]) return rawStr;
        const lead = m[1], core = m[2], trail = m[3];
        const norm = core.replace(/\s+/g, " ").trim();
        if (!norm || norm.length > 180) return rawStr;
        // Skip pure numbers, prices, codes, emails, phone numbers
        if (/^[₹\d\s.,:%+\-/#()]+$/.test(norm)) return rawStr;
        if (/@|https?:\/\//i.test(norm)) return rawStr;

        const key = norm.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(EXACT_HI, key)) {
            return lead + EXACT_HI[key] + trail;
        }
        // Try without trailing colon
        if (key.endsWith(":")) {
            const baseKey = key.slice(0, -1).trim();
            if (Object.prototype.hasOwnProperty.call(EXACT_HI, baseKey)) {
                return lead + EXACT_HI[baseKey] + ":" + trail;
            }
        }
        for (let i = 0; i < REGEX_HI.length; i++) {
            const [re, fn] = REGEX_HI[i];
            if (re.test(norm)) {
                return lead + norm.replace(re, fn) + trail;
            }
        }
        return rawStr;
    }

    function translatePlaceholderToHindi(rawStr) {
        const key = String(rawStr || "").replace(/\s+/g, " ").trim().toLowerCase();
        if (!key) return rawStr;
        if (Object.prototype.hasOwnProperty.call(PLACEHOLDER_HI, key)) return PLACEHOLDER_HI[key];
        if (Object.prototype.hasOwnProperty.call(EXACT_HI, key)) return EXACT_HI[key];
        return rawStr;
    }

    // Export pure helpers for Node unit tests
    if (typeof module !== "undefined" && module.exports) {
        module.exports = { translateTextToHindi, translatePlaceholderToHindi, EXACT_HI };
        return;
    }

    const origTextMap = new WeakMap();
    const origPlaceholderMap = new WeakMap();
    const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "CODE", "PRE", "SVG"]);
    let currentLang = "en";
    let isApplying = false;
    let observer = null;
    let mutTimer = null;

    function readSavedLang() {
        try {
            const v = localStorage.getItem(STORAGE_KEY);
            return v === "hi" ? "hi" : "en";
        } catch (e) {
            return "en";
        }
    }

    function isProtectedNode(el) {
        if (!el || el.nodeType !== 1) return false;
        if (SKIP_TAGS.has(el.tagName)) return true;
        if (el.id === "bhvLangFab" || el.id === "bhavyaTopUtilityBar") return true;
        if (el.classList && (el.classList.contains("notranslate") || el.classList.contains("bhv-hdr-lang-pill"))) return true;
        if (el.getAttribute && el.getAttribute("data-no-hi") === "1") return true;
        if (el.isContentEditable) return true;
        return false;
    }

    function applyLanguageToSubtree(rootEl, lang) {
        if (!rootEl || typeof document === "undefined") return;
        const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                if (!node || !node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
                let p = node.parentElement;
                while (p && p !== document.body) {
                    if (isProtectedNode(p)) return NodeFilter.FILTER_REJECT;
                    p = p.parentElement;
                }
                return NodeFilter.FILTER_ACCEPT;
            }
        });

        let node;
        while ((node = walker.nextNode())) {
            if (lang === "hi") {
                const orig = origTextMap.has(node) ? origTextMap.get(node) : node.nodeValue;
                const translated = translateTextToHindi(orig);
                if (translated !== orig) {
                    if (!origTextMap.has(node)) origTextMap.set(node, orig);
                    if (node.nodeValue !== translated) node.nodeValue = translated;
                }
            } else {
                if (origTextMap.has(node)) {
                    const orig = origTextMap.get(node);
                    if (node.nodeValue !== orig) node.nodeValue = orig;
                }
            }
        }

        // Translate input/textarea placeholders
        const inputs = rootEl.querySelectorAll ? rootEl.querySelectorAll("input[placeholder], textarea[placeholder]") : [];
        inputs.forEach((inp) => {
            if (inp.closest(".notranslate") || inp.getAttribute("data-no-hi") === "1") return;
            if (lang === "hi") {
                const origPh = origPlaceholderMap.has(inp) ? origPlaceholderMap.get(inp) : inp.getAttribute("placeholder");
                const trPh = translatePlaceholderToHindi(origPh);
                if (trPh !== origPh) {
                    if (!origPlaceholderMap.has(inp)) origPlaceholderMap.set(inp, origPh);
                    if (inp.getAttribute("placeholder") !== trPh) inp.setAttribute("placeholder", trPh);
                }
            } else if (origPlaceholderMap.has(inp)) {
                const origPh = origPlaceholderMap.get(inp);
                if (inp.getAttribute("placeholder") !== origPh) inp.setAttribute("placeholder", origPh);
            }
        });
    }

    function syncWithdrawLangSelect(lang) {
        const sel = document.getElementById("langSelect");
        if (!sel) return;
        if (sel.value !== lang) {
            sel.value = lang;
            if (typeof window.changeLanguage === "function") {
                try { window.changeLanguage(); } catch (e) {}
            }
        }
    }

    function syncToggleButtonsUI(lang) {
        const isHi = lang === "hi";
        document.documentElement.lang = isHi ? "hi" : "en";
        document.querySelectorAll('#bhvLangFab [data-bhv-lang], .bhv-hdr-lang-pill [data-bhv-lang]').forEach((btn) => {
            btn.classList.toggle("active", btn.getAttribute("data-bhv-lang") === lang);
        });
        document.querySelectorAll(".bu-btn-lang, #menuLangBtn, .dash-top-lang-btn").forEach((btn) => {
            btn.textContent = isHi ? "🇬🇧 English" : "🇮🇳 हिंदी";
        });
        const mobDash = document.getElementById("mobileHeaderLangBtn");
        if (mobDash) {
            mobDash.textContent = isHi ? "EN" : "हिं";
            mobDash.setAttribute("aria-label", isHi ? "Switch to English" : "हिंदी में बदलें");
        }
    }

    function applyLanguage(lang, opts) {
        const target = lang === "hi" ? "hi" : "en";
        currentLang = target;
        try { localStorage.setItem(STORAGE_KEY, target); } catch (e) {}
        if (!document.body) return;
        isApplying = true;
        try {
            applyLanguageToSubtree(document.body, target);
            syncToggleButtonsUI(target);
            if (!opts || !opts.fromWithdrawSelect) {
                syncWithdrawLangSelect(target);
            }
        } finally {
            isApplying = false;
        }
    }

    function injectFloatingLangPill() {
        if (!document.body) return;
        if (!document.getElementById("bhvLangHeaderStyle")) {
            const st = document.createElement("style");
            st.id = "bhvLangHeaderStyle";
            st.textContent = `
                .bhv-hdr-lang-pill {
                    display: inline-flex;
                    align-items: center;
                    background: #0f172a;
                    border: 1.5px solid #cbd5e1;
                    border-radius: 999px;
                    padding: 2px;
                    gap: 2px;
                    flex-shrink: 0;
                    line-height: 1;
                    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.14);
                }
                .bhv-hdr-lang-pill button {
                    border: none;
                    background: transparent;
                    color: #cbd5e1;
                    font-family: 'Inter', system-ui, sans-serif;
                    font-size: 11px;
                    font-weight: 800;
                    padding: 4px 8px;
                    border-radius: 999px;
                    cursor: pointer;
                    line-height: 1.1;
                    min-height: 24px;
                    white-space: nowrap;
                    transition: background 0.15s, color 0.15s;
                }
                .bhv-hdr-lang-pill button.active {
                    background: #2563eb;
                    color: #ffffff;
                }
                .bhv-hdr-right {
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    flex-shrink: 0;
                }
                #bhvLangFab {
                    position: fixed;
                    top: 10px;
                    right: 10px;
                    left: auto;
                    bottom: auto;
                    z-index: 9450;
                    display: inline-flex;
                    align-items: center;
                    background: rgba(15, 23, 42, 0.94);
                    border: 1.5px solid rgba(255, 255, 255, 0.35);
                    border-radius: 999px;
                    padding: 2px;
                    gap: 2px;
                    box-shadow: 0 4px 14px rgba(15, 23, 42, 0.25);
                    backdrop-filter: blur(6px);
                    font-family: 'Inter', system-ui, sans-serif;
                }
                #bhvLangFab button {
                    border: none;
                    background: transparent;
                    color: #cbd5e1;
                    font-size: 11px;
                    font-weight: 800;
                    padding: 4px 9px;
                    border-radius: 999px;
                    cursor: pointer;
                    line-height: 1.1;
                    min-height: 24px;
                }
                #bhvLangFab button.active {
                    background: #2563eb;
                    color: #ffffff;
                }
                @media (max-width: 480px) {
                    .bhv-hdr-lang-pill button { font-size: 10px; padding: 4px 6px; min-height: 22px; }
                    .bhv-hdr-right { gap: 5px; }
                    #bhvLangFab { top: 8px; right: 8px; }
                    #bhvLangFab button { font-size: 10.5px; padding: 4px 7px; min-height: 22px; }
                }
            `;
            document.head.appendChild(st);
        }

        // Remove any legacy bottom pill if present
        const hasHeaderToggle = !!document.querySelector('[data-bhv-lang-pill], #mobileHeaderLangBtn, .dash-top-lang-btn, #langSelect');
        const oldFab = document.getElementById("bhvLangFab");
        if (hasHeaderToggle) {
            if (oldFab) oldFab.remove();
            return;
        }
        if (oldFab) return;

        const pill = document.createElement("div");
        pill.id = "bhvLangFab";
        pill.className = "notranslate";
        pill.setAttribute("role", "group");
        pill.setAttribute("aria-label", "Language Switcher");
        pill.innerHTML =
            '<button type="button" data-bhv-lang="en">EN</button>' +
            '<button type="button" data-bhv-lang="hi">हिंदी</button>';
        document.body.appendChild(pill);
    }

    function startObserver() {
        if (observer || !document.body || typeof MutationObserver === "undefined") return;
        observer = new MutationObserver(() => {
            if (isApplying || currentLang !== "hi") return;
            clearTimeout(mutTimer);
            mutTimer = setTimeout(() => {
                if (isApplying || currentLang !== "hi") return;
                isApplying = true;
                try { applyLanguageToSubtree(document.body, "hi"); } finally { isApplying = false; }
            }, 85);
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }

    window.bhavyaGetLanguage = function () {
        return currentLang;
    };

    window.bhavyaSetLanguage = function (lang) {
        applyLanguage(lang === "hi" ? "hi" : "en");
    };

    window.bhavyaToggleLanguage = function () {
        applyLanguage(currentLang === "hi" ? "en" : "hi");
    };

    function boot() {
        clearStaleGoogleTranslateCookies();
        if (!window.__bhvLangClickDelegated) {
            window.__bhvLangClickDelegated = true;
            document.addEventListener("click", (e) => {
                const btn = e.target && e.target.closest ? e.target.closest("[data-bhv-lang]") : null;
                if (!btn) return;
                e.preventDefault();
                window.bhavyaSetLanguage(btn.getAttribute("data-bhv-lang"));
            });
        }
        injectFloatingLangPill();
        const saved = readSavedLang();
        const wdSel = document.getElementById("langSelect");
        if (wdSel && !wdSel.__bhvLangHooked) {
            wdSel.__bhvLangHooked = true;
            wdSel.addEventListener("change", () => {
                applyLanguage(wdSel.value === "hi" ? "hi" : "en", { fromWithdrawSelect: true });
            });
        }
        applyLanguage(saved);
        startObserver();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }
})(typeof window !== "undefined" ? window : globalThis);
