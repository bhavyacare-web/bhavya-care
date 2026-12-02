// =======================================================
// BHAVYA DIAGNOSTICS - SHARED UTILITIES, PWA & PUSH ENGINE
// Features:
// 1. 1-Touch English / Hindi Toggle
// 2. Senior Citizen Smart Zoom (A / A+ / A++)
// 3. Auto-Hide "Get App" + QR Code (?install=1) Install Popup
// 4. Closed-App FCM Push Notifications + Top Bar "Alerts" Button
// 5. DOB -> Age, Pure English GPS Sector/Area, Smart Search & Health Chips
// =======================================================

const BHAVYA_FCM_VAPID_KEY = "BB2D0jF63Tawg6qaqG8GkFmTpN2N-o30cGk6tt2-RpZHqL8CkRKT2LbvR_GehaFCRiSDaSNmII5b7Hi4RbFy2Zo";
const BHAVYA_APP_LOGO = "/image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg";

(function () {
    "use strict";

    // Skip utility bar injection on Admin Panel
    const isAdminPage = /\/admin\.html$/i.test(window.location.pathname || "");

    // =======================================================
    // 1. STANDALONE PWA CHECK & SERVICE WORKER REGISTRATION
    // =======================================================
    let deferredInstallPrompt = null;

    function isAppInstalledStandalone() {
        return (
            window.matchMedia("(display-mode: standalone)").matches ||
            window.matchMedia("(display-mode: fullscreen)").matches ||
            window.navigator.standalone === true ||
            document.referrer.includes("android-app://")
        );
    }

    function updateInstallButtonsVisibility() {
        const installed = isAppInstalledStandalone();
        document.querySelectorAll(".bhavya-app-only-hide").forEach((el) => {
            if (installed) {
                el.style.setProperty("display", "none", "important");
            }
        });
    }

    if ("serviceWorker" in navigator) {
        window.addEventListener("load", () => {
            navigator.serviceWorker.register("/sw.js").catch((err) => {
                console.warn("SW registration skipped:", err.message);
            });
        });
    }

    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        updateInstallButtonsVisibility();
    });

    window.addEventListener("appinstalled", () => {
        deferredInstallPrompt = null;
        document.querySelectorAll(".bhavya-app-only-hide").forEach((el) => {
            el.style.setProperty("display", "none", "important");
        });
        const qrModal = document.getElementById("qrInstallOverlay");
        if (qrModal) qrModal.remove();
        showUtilToast("Bhavya Diagnostics App installed!", "success");
    });

    // =======================================================
    // 2. SHARED IN-APP TOAST HELPER
    // =======================================================
    function showUtilToast(message, type = "info") {
        let wrap = document.getElementById("bhavyaUtilToastWrap");
        if (!wrap) {
            wrap = document.createElement("div");
            wrap.id = "bhavyaUtilToastWrap";
            wrap.className = "notranslate";
            wrap.style.cssText =
                "position:fixed;bottom:86px;left:50%;transform:translateX(-50%);z-index:100001;display:flex;flex-direction:column;gap:8px;width:92%;max-width:390px;pointer-events:none;";
            document.body.appendChild(wrap);
        }
        const bg = type === "success" ? "#059669" : (type === "error" ? "#dc2626" : "#0f172a");
        const toast = document.createElement("div");
        toast.style.cssText = `background:${bg};color:#fff;padding:12px 16px;border-radius:12px;font-family:Inter,sans-serif;font-size:13px;font-weight:700;box-shadow:0 10px 25px rgba(0,0,0,0.22);text-align:center;`;
        toast.textContent = message;
        wrap.appendChild(toast);
        setTimeout(() => toast.remove(), 3500);
    }

    // =======================================================
    // 3. PWA INSTALL TRIGGER (ANDROID + iOS INSTRUCTIONS)
    // =======================================================
    function showManualInstallModal() {
        const old = document.getElementById("bhavyaManualInstallModal");
        if (old) old.remove();

        const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || "");
        const stepsHtml = isIos
            ? `<ol style="text-align:left;font-size:13px;color:#334155;line-height:1.65;padding-left:18px;margin:0 0 16px;">
                 <li>Safari mein neeche <strong>Share</strong> icon (box with arrow) par tap karein.</li>
                 <li>Neeche scroll karke <strong>"Add to Home Screen"</strong> select karein.</li>
                 <li>Top-right par <strong>"Add"</strong> dabakar app install karein.</li>
               </ol>`
            : `<ol style="text-align:left;font-size:13px;color:#334155;line-height:1.65;padding-left:18px;margin:0 0 16px;">
                 <li>Chrome browser mein upar right corner par <strong>3 dots (⋮)</strong> tap karein.</li>
                 <li><strong>"Install app"</strong> ya <strong>"Add to Home screen"</strong> select karein.</li>
                 <li><strong>"Install"</strong> par tap karein — icon home screen par aa jayega.</li>
               </ol>`;

        const modal = document.createElement("div");
        modal.id = "bhavyaManualInstallModal";
        modal.className = "notranslate";
        modal.style.cssText =
            "position:fixed;inset:0;background:rgba(15,23,42,0.72);z-index:100000;display:flex;align-items:center;justify-content:center;padding:18px;backdrop-filter:blur(4px);";
        modal.innerHTML = `
            <div style="background:#fff;max-width:360px;width:100%;border-radius:20px;padding:22px 20px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.3);font-family:Inter,sans-serif;">
                <img src="${BHAVYA_APP_LOGO}" alt="Bhavya Diagnostics" style="width:64px;height:64px;border-radius:14px;object-fit:cover;border:2px solid #e2e8f0;margin-bottom:10px;">
                <h3 style="margin:0 0 8px;font-size:18px;font-weight:800;color:#0f172a;">Install Bhavya Diagnostics App</h3>
                ${stepsHtml}
                <button type="button" onclick="document.getElementById('bhavyaManualInstallModal').remove()" style="width:100%;background:#0056b3;color:#fff;border:none;padding:12px;border-radius:11px;font-size:14px;font-weight:800;cursor:pointer;">
                    Got It
                </button>
            </div>`;
        document.body.appendChild(modal);
    }

    window.bhavyaTriggerAppInstall = async function (event) {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        if (isAppInstalledStandalone()) {
            updateInstallButtonsVisibility();
            showUtilToast("App is already installed!", "success");
            return;
        }
        if (deferredInstallPrompt) {
            try {
                deferredInstallPrompt.prompt();
                const choice = await deferredInstallPrompt.userChoice;
                if (choice && choice.outcome === "accepted") {
                    deferredInstallPrompt = null;
                }
                return;
            } catch (err) {
                console.warn("Install prompt error:", err);
            }
        }
        showManualInstallModal();
    };

    // =======================================================
    // 4. CLOSED-APP FCM PUSH NOTIFICATIONS
    // =======================================================
    function updatePushButtonsVisibility() {
        const isGranted = typeof Notification !== "undefined" && Notification.permission === "granted";
        const topPushBtn = document.getElementById("bhavyaTopPushBtn");
        if (topPushBtn) {
            topPushBtn.style.display = isGranted ? "none" : "inline-flex";
        }
        const bookingPushBtn = document.getElementById("bsEnablePushBtn");
        if (bookingPushBtn && isGranted) {
            bookingPushBtn.style.display = "none";
        }
    }

    async function saveFcmTokenToFirestore(token) {
        if (!token || typeof firebase === "undefined" || !firebase.firestore) return;
        const db = firebase.firestore();
        const authUser = firebase.auth ? firebase.auth().currentUser : null;
        const uid = authUser ? authUser.uid : (localStorage.getItem("bhavya_uid") || "");
        const rawMob = (authUser && authUser.phoneNumber) || localStorage.getItem("bhavya_mobile") || "";
        const cleanMob = String(rawMob).replace(/\D/g, "").slice(-10);
        const userId = localStorage.getItem("bhavya_user_id") || "";

        const docId = uid || ("guest_" + token.replace(/[^a-zA-Z0-9]/g, "").slice(0, 32));
        await db.collection("fcm_tokens").doc(docId).set({
            token: token,
            uid: uid,
            user_id: userId,
            mobile: cleanMob,
            platform: /iphone|ipad|ipod/i.test(navigator.userAgent || "") ? "ios_pwa" : "android_web",
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        if (uid) {
            db.collection("patients").doc(uid).set({
                fcm_token: token,
                push_enabled: true
            }, { merge: true }).catch(() => {});
        }
    }

    let foregroundListenerAttached = false;
    function attachForegroundMessageHandler(messaging) {
        if (foregroundListenerAttached || !messaging || typeof messaging.onMessage !== "function") return;
        foregroundListenerAttached = true;
        messaging.onMessage((payload) => {
            const title = (payload && payload.notification && payload.notification.title) || (payload && payload.data && payload.data.title) || "Bhavya Diagnostics";
            const body = (payload && payload.notification && payload.notification.body) || (payload && payload.data && payload.data.body) || "";
            showUtilToast(body ? `${title}: ${body}` : title, "info");
        });
    }

    window.bhavyaEnablePushNotifications = async function (silent = false) {
        try {
            if (typeof Notification === "undefined" || !("serviceWorker" in navigator)) {
                if (!silent) showUtilToast("Push alerts are not supported on this browser.", "error");
                return false;
            }

            if (typeof firebase === "undefined" || typeof firebase.messaging !== "function") {
                if (!silent) showUtilToast("Push service loading... please try again.", "error");
                return false;
            }

            if (!BHAVYA_FCM_VAPID_KEY || BHAVYA_FCM_VAPID_KEY === "PASTE_YOUR_FIREBASE_VAPID_KEY_HERE") {
                if (!silent) showUtilToast("Push key is not configured yet.", "error");
                return false;
            }

            let permission = Notification.permission;
            if (permission === "default") {
                if (silent) return false;
                permission = await Notification.requestPermission();
            }

            if (permission !== "granted") {
                if (!silent) {
                    showUtilToast("Notifications blocked. Please enable them in browser settings.", "error");
                }
                return false;
            }

            const swReg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
            await navigator.serviceWorker.ready;

            const messaging = firebase.messaging();
            attachForegroundMessageHandler(messaging);

            const token = await messaging.getToken({
                vapidKey: BHAVYA_FCM_VAPID_KEY,
                serviceWorkerRegistration: swReg
            });

            if (token) {
                localStorage.setItem("bhavya_fcm_token", token);
                await saveFcmTokenToFirestore(token);
                updatePushButtonsVisibility();
                if (!silent) showUtilToast("Report & Offer Alerts Enabled!", "success");
                return true;
            }
            return false;
        } catch (err) {
            console.warn("FCM Push enable error:", err);
            if (!silent) showUtilToast("Could not enable alerts right now. Please try on Chrome/Installed App.", "error");
            return false;
        }
    };

    // Silently refresh token when already granted or after login
    function setupAutoPushSync() {
        if (typeof firebase !== "undefined" && firebase.auth) {
            firebase.auth().onAuthStateChanged((user) => {
                if (user && typeof Notification !== "undefined" && Notification.permission === "granted") {
                    window.bhavyaEnablePushNotifications(true);
                }
            });
        }
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            setTimeout(() => window.bhavyaEnablePushNotifications(true), 1500);
        }
    }

    // =======================================================
    // 5. SENIOR CITIZEN SMART ZOOM (A / A+ / A++)
    // =======================================================
    function applyFontScale(level) {
        const scales = { normal: "100%", large: "112%", xlarge: "122%" };
        const chosen = scales[level] ? level : "normal";
        document.documentElement.style.fontSize = scales[chosen];
        try { localStorage.setItem("bhavya_font_scale", chosen); } catch (e) {}

        document.querySelectorAll(".bhavya-zoom-btn").forEach((btn) => {
            const active = btn.getAttribute("data-zoom") === chosen;
            btn.style.background = active ? "#38bdf8" : "rgba(255,255,255,0.12)";
            btn.style.color = active ? "#0f172a" : "#ffffff";
        });
    }

    window.bhavyaSetFontScale = applyFontScale;

    // =======================================================
    // 6. 1-TOUCH ENGLISH / HINDI TRANSLATION (GOOGLE TRANSLATE)
    // =======================================================
    function getActiveLang() {
        const match = document.cookie.match(/(?:^|;\s*)googtrans=([^;]+)/);
        if (match && decodeURIComponent(match[1]).includes("/hi")) return "hi";
        return "en";
    }

    function setGoogTransCookie(val) {
        const host = window.location.hostname;
        document.cookie = `googtrans=${val};path=/;max-age=31536000`;
        if (host && host.includes(".")) {
            document.cookie = `googtrans=${val};path=/;domain=.${host.replace(/^www\./, "")};max-age=31536000`;
            document.cookie = `googtrans=${val};path=/;domain=${host};max-age=31536000`;
        }
    }

    function clearGoogTransCookie() {
        const host = window.location.hostname;
        document.cookie = "googtrans=;path=/;expires=Thu, 01 Jan 1970 00:00:00 GMT";
        if (host && host.includes(".")) {
            document.cookie = `googtrans=;path=/;domain=.${host.replace(/^www\./, "")};expires=Thu, 01 Jan 1970 00:00:00 GMT`;
            document.cookie = `googtrans=;path=/;domain=${host};expires=Thu, 01 Jan 1970 00:00:00 GMT`;
        }
    }

    window.bhavyaToggleLanguage = function () {
        const cur = getActiveLang();
        if (cur === "hi") {
            clearGoogTransCookie();
            setGoogTransCookie("/en/en");
            try { localStorage.setItem("bhavya_lang", "en"); } catch (e) {}
        } else {
            setGoogTransCookie("/en/hi");
            try { localStorage.setItem("bhavya_lang", "hi"); } catch (e) {}
        }
        window.location.reload();
    };

    window.googleTranslateElementInit = function () {
        if (typeof google === "undefined" || !google.translate) return;
        new google.translate.TranslateElement(
            { pageLanguage: "en", includedLanguages: "en,hi", autoDisplay: false },
            "google_translate_element"
        );
    };

    function loadGoogleTranslateIfNeeded() {
        if (getActiveLang() !== "hi") return;
        if (!document.getElementById("google_translate_element")) {
            const div = document.createElement("div");
            div.id = "google_translate_element";
            div.style.display = "none";
            document.body.appendChild(div);
        }
        if (!document.getElementById("bhavyaGTransScript")) {
            const s = document.createElement("script");
            s.id = "bhavyaGTransScript";
            s.src = "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
            s.async = true;
            document.body.appendChild(s);
        }
    }

    // =======================================================
    // 7. INJECT TOP ACCESSIBILITY & ACTION BAR
    // =======================================================
    function injectGlobalUtilityBar() {
        if (isAdminPage || document.getElementById("bhavyaTopUtilityBar")) return;

        // Global CSS fixes for Google Translate banner hiding & overflow safety
        const style = document.createElement("style");
        style.textContent = `
            body { top: 0 !important; position: static !important; }
            .goog-te-banner-frame, .skiptranslate > iframe.goog-te-banner-frame, #goog-gt-tt, .goog-te-balloon-frame { display: none !important; visibility: hidden !important; }
            #bhavyaTopUtilityBar {
                background: #0f172a;
                color: #ffffff;
                padding: 6px 12px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                flex-wrap: nowrap;
                font-family: 'Inter', sans-serif;
                font-size: 11.5px;
                border-bottom: 1px solid rgba(255,255,255,0.12);
                position: relative;
                z-index: 1100;
            }
            .bu-group { display: flex; align-items: center; gap: 5px; flex-shrink: 0; }
            .bu-btn {
                border: 1px solid rgba(255,255,255,0.22);
                background: rgba(255,255,255,0.12);
                color: #ffffff;
                padding: 4px 9px;
                border-radius: 7px;
                font-size: 11.5px;
                font-weight: 800;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                gap: 4px;
                white-space: nowrap;
                line-height: 1.2;
            }
            .bu-btn-lang { background: #2563eb; border-color: #60a5fa; }
            .bu-btn-push { background: #f59e0b; border-color: #fde047; color: #0f172a; }
            .bu-btn-app  { background: #059669; border-color: #34d399; }
            @media (max-width: 420px) {
                #bhavyaTopUtilityBar { padding: 6px 8px; gap: 5px; }
                .bu-btn { padding: 4px 7px; font-size: 11px; }
            }
        `;
        document.head.appendChild(style);

        const isHindi = getActiveLang() === "hi";
        const bar = document.createElement("div");
        bar.id = "bhavyaTopUtilityBar";
        bar.className = "notranslate";
        bar.innerHTML = `
            <div class="bu-group">
                <button type="button" class="bu-btn bu-btn-lang" onclick="bhavyaToggleLanguage()" title="Switch Language">
                    ${isHindi ? "🇬🇧 English" : "🇮🇳 हिंदी"}
                </button>
                <button type="button" class="bu-btn bhavya-zoom-btn" data-zoom="normal" onclick="bhavyaSetFontScale('normal')" title="Normal Text">A</button>
                <button type="button" class="bu-btn bhavya-zoom-btn" data-zoom="large" onclick="bhavyaSetFontScale('large')" title="Large Text">A+</button>
                <button type="button" class="bu-btn bhavya-zoom-btn" data-zoom="xlarge" onclick="bhavyaSetFontScale('xlarge')" title="Extra Large Text">A++</button>
            </div>
            <div class="bu-group">
                <button type="button" id="bhavyaTopPushBtn" class="bu-btn bu-btn-push" onclick="bhavyaEnablePushNotifications(false)" title="Enable Report & Offer Alerts">
                    🔔 Alerts
                </button>
                <button type="button" class="bu-btn bu-btn-app bhavya-app-only-hide bhavya-get-app-btn" onclick="bhavyaTriggerAppInstall(event)" title="Install Bhavya Diagnostics App">
                    ⬇ Get App
                </button>
            </div>
        `;

        document.body.insertBefore(bar, document.body.firstChild);

        const savedScale = localStorage.getItem("bhavya_font_scale") || "normal";
        applyFontScale(savedScale);
        updateInstallButtonsVisibility();
        updatePushButtonsVisibility();
    }

    // =======================================================
    // 8. QR CODE AUTO-INSTALL POPUP (?install=1)
    // =======================================================
    function checkQrInstallPopup() {
        const params = new URLSearchParams(window.location.search);
        if (params.get("install") !== "1" || isAppInstalledStandalone()) return;

        setTimeout(() => {
            if (document.getElementById("qrInstallOverlay")) return;
            const overlay = document.createElement("div");
            overlay.id = "qrInstallOverlay";
            overlay.className = "notranslate";
            overlay.style.cssText =
                "position:fixed;inset:0;background:rgba(15,23,42,0.75);z-index:99999;display:flex;align-items:center;justify-content:center;padding:18px;backdrop-filter:blur(4px);";
            overlay.innerHTML = `
                <div style="background:#fff;max-width:360px;width:100%;border-radius:20px;padding:24px 20px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.32);font-family:Inter,sans-serif;">
                    <img src="${BHAVYA_APP_LOGO}" alt="Bhavya Diagnostics" style="width:72px;height:72px;border-radius:16px;object-fit:cover;border:2px solid #e2e8f0;margin-bottom:12px;">
                    <h3 style="margin:0 0 6px;font-size:19px;font-weight:800;color:#0f172a;">Install Bhavya Diagnostics App</h3>
                    <p style="margin:0 0 18px;font-size:13px;color:#475569;line-height:1.5;">Book blood tests, track home sample collection &amp; download reports in 1 tap.</p>
                    <button id="qrInstallNowBtn" type="button" style="width:100%;background:#059669;color:#fff;border:none;padding:13px;border-radius:12px;font-size:15px;font-weight:800;cursor:pointer;margin-bottom:10px;">
                        Install App Now
                    </button>
                    <button type="button" onclick="document.getElementById('qrInstallOverlay').remove()" style="width:100%;background:#f1f5f9;color:#475569;border:none;padding:10px;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;">
                        Continue on Website
                    </button>
                </div>`;
            document.body.appendChild(overlay);
            document.getElementById("qrInstallNowBtn").addEventListener("click", (e) => {
                overlay.remove();
                window.bhavyaTriggerAppInstall(e);
            });
        }, 550);
    }

    // =======================================================
    // 9. SHARED DATA & LOCATION HELPERS
    // =======================================================
    window.bhavyaCalcAgeFromDob = function (dobStr) {
        if (!dobStr) return "";
        const dob = new Date(dobStr);
        if (isNaN(dob.getTime())) return "";
        const today = new Date();
        let age = today.getFullYear() - dob.getFullYear();
        const m = today.getMonth() - dob.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
        return (age >= 0 && age <= 120) ? age : "";
    };

    function cleanEnglishText(val) {
        return String(val || "")
            .replace(/[^\x20-\x7E]/g, "")
            .replace(/\s+/g, " ")
            .trim();
    }

    window.bhavyaReverseGeocodeEnglish = async function (lat, lng) {
        try {
            const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&accept-language=en&addressdetails=1`;
            const res = await fetch(url, {
                headers: { "Accept-Language": "en-US,en;q=0.9" }
            });
            if (!res.ok) return null;
            const data = await res.json();
            const a = data && data.address ? data.address : {};

            const area = cleanEnglishText(
                a.neighbourhood || a.suburb || a.residential || a.quarter || a.city_district || a.road || a.hamlet || ""
            );
            const city = cleanEnglishText(
                a.city || a.town || a.village || a.municipality || a.county || ""
            );
            const district = cleanEnglishText(a.state_district || a.county || "");
            const state = cleanEnglishText(a.state || "");
            const pincode = String(a.postcode || "").replace(/\D/g, "").slice(0, 6);

            const addrParts = [
                cleanEnglishText(a.house_number),
                cleanEnglishText(a.building || a.amenity),
                cleanEnglishText(a.road)
            ].filter(Boolean);
            const fullAddress = addrParts.join(", ") || area || cleanEnglishText((data.display_name || "").split(",").slice(0, 2).join(", "));

            return { area, city, district, state, pincode, fullAddress };
        } catch (err) {
            console.warn("Reverse geocode error:", err);
            return null;
        }
    };

    // First-Letter Prefix Smart Search (exact starting tests & packages rank first)
    window.bhavyaSmartSearch = function (services, rawQuery) {
        const q = String(rawQuery || "").toLowerCase().trim();
        if (!Array.isArray(services) || !q) return [];

        const scored = [];
        services.forEach((s) => {
            const sid = String(s.service_id || "").toUpperCase();
            const stype = String(s.service_type || "").toLowerCase().trim();
            if (sid === "VIP-FREE-001" || sid === "VIP-FREE-002" || sid.startsWith("SURP-") || stype === "surprise_package" || stype === "surprise package") {
                return;
            }

            const name = String(s.service_name || "").toLowerCase().trim();
            const second = String(s.second_name || "").toLowerCase().trim();
            const cat = String(s.service_category || "").toLowerCase().trim();
            const nameWords = name.split(/[\s\-_/(),]+/).filter(Boolean);
            const secondAliases = second.split(/[,/|;]+/).map((x) => x.trim()).filter(Boolean);
            const secondWords = second.split(/[\s\-_/(),]+/).filter(Boolean);

            let score = 0;
            if (name.startsWith(q)) {
                score = 100;
            } else if (nameWords.some((w) => w.startsWith(q))) {
                score = 85;
            } else if (secondAliases.some((a) => a.startsWith(q))) {
                score = 75;
            } else if (secondWords.some((w) => w.startsWith(q))) {
                score = 65;
            } else if (q.length >= 3 && cat.startsWith(q)) {
                score = 50;
            } else if (q.length >= 4 && (name.includes(q) || second.includes(q))) {
                score = 35;
            }

            if (score > 0) {
                scored.push({ s, score, name });
            }
        });

        scored.sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name));
        return scored.map((x) => x.s);
    };

    // Health Condition Quick Filter Chips
    const HEALTH_CHIP_KEYWORDS = {
        fullbody: ["full body", "arogya", "health checkup", "complete body", "master", "platinum", "gold", "silver", "executive", "preventive", "whole body", "basic health"],
        fever: ["fever", "malaria", "dengue", "typhoid", "widal", "mp ", "cbc", "crp", "chikungunya", "viral", "infection"],
        thyroid: ["thyroid", "tsh", "t3", "t4", "ft3", "ft4", "anti tpo"],
        diabetes: ["diabetes", "diabetic", "hba1c", "sugar", "glucose", "fbs", "ppbs", "rbs", "insulin"],
        vitamin: ["vitamin", "vit d", "vit b12", "d3", "b12", "folate", "calcium", "iron", "ferritin", "deficiency"],
        lipid: ["lipid", "cholesterol", "heart", "cardiac", "ecg", "triglyceride", "hdl", "ldl", "troponin", "homocysteine"],
        liver: ["liver", "lft", "sgpt", "sgot", "bilirubin", "alt", "ast", "ggt", "hepatitis", "hbsag", "hcv", "jaundice"],
        kidney: ["kidney", "kft", "rft", "renal", "creatinine", "urea", "uric acid", "electrolyte", "urine", "microalbumin", "egfr"]
    };

    window.bhavyaFilterByHealthChip = function (services, chipKey) {
        const key = String(chipKey || "").toLowerCase().trim();
        const keywords = HEALTH_CHIP_KEYWORDS[key];
        if (!Array.isArray(services) || !keywords) return services || [];

        const matched = [];
        services.forEach((s) => {
            const sid = String(s.service_id || "").toUpperCase();
            const stype = String(s.service_type || "").toLowerCase().trim();
            if (sid === "VIP-FREE-001" || sid === "VIP-FREE-002" || sid.startsWith("SURP-") || stype === "surprise_package") {
                return;
            }

            const name = String(s.service_name || "").toLowerCase();
            const second = String(s.second_name || "").toLowerCase();
            const cat = String(s.service_category || "").toLowerCase();
            const desc = String(s.description || "").toLowerCase();

            let score = 0;
            keywords.forEach((kw) => {
                if (name.includes(kw)) score += 10;
                if (second.includes(kw)) score += 7;
                if (cat.includes(kw)) score += 6;
                if (desc.includes(kw)) score += 2;
            });

            if (key === "fullbody" && (stype === "profile" || stype === "package")) {
                score += 4;
            }

            if (score > 0) matched.push({ s, score });
        });

        matched.sort((a, b) => b.score - a.score);
        return matched.map((x) => x.s);
    };

    // =======================================================
    // 10. BOOT ON DOM READY
    // =======================================================
    document.addEventListener("DOMContentLoaded", () => {
        injectGlobalUtilityBar();
        loadGoogleTranslateIfNeeded();
        checkQrInstallPopup();
        setupAutoPushSync();
    });
})();
