// =======================================================
// BHAVYA DIAGNOSTICS - SHARED UTILITIES, PWA, AUTO-FIT & PUSH ENGINE
// Features:
// 1. Smart Mobile Auto-Fit + System Font-Inflation Lock + Senior Citizen Zoom (A / A+ / A++)
// 2. 1-Touch English / Hindi Toggle
// 3. Smart "Get App" <-> "Open App" + Post-Install & QR (?install=1) Popups
// 4. Closed-App & Foreground Rich-Image FCM Push Notifications
// 5. DOB -> Age, Pure English GPS Sector/Area, Smart Search & Health Chips
// =======================================================

const BHAVYA_FCM_VAPID_KEY = "BB2D0jF63Tawg6qaqG8GkFmTpN2N-o30cGk6tt2-RpZHqL8CkRKT2LbvR_GehaFCRiSDaSNmII5b7Hi4RbFy2Zo";
const BHAVYA_APP_LOGO = "/image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg";

(function () {
    "use strict";

    // Skip utility bar & mobile auto-zoom on Admin Panel
    const isAdminPage = /\/admin\.html$/i.test(window.location.pathname || "");

    // =======================================================
    // 1. STANDALONE PWA CHECK, INSTALLED DETECTION & SW REGISTER
    // =======================================================
    let deferredInstallPrompt = null;
    let isInstalledOnDevice = false;

    try {
        isInstalledOnDevice = localStorage.getItem("bhavya_pwa_installed") === "1";
    } catch (e) {
        isInstalledOnDevice = false;
    }

    function isAppInstalledStandalone() {
        return (
            window.matchMedia("(display-mode: standalone)").matches ||
            window.matchMedia("(display-mode: fullscreen)").matches ||
            window.navigator.standalone === true ||
            document.referrer.includes("android-app://")
        );
    }

    async function detectInstalledRelatedApps() {
        if (isAppInstalledStandalone()) {
            isInstalledOnDevice = true;
            try { localStorage.setItem("bhavya_pwa_installed", "1"); } catch (e) {}
            if (document.body) document.body.classList.add("bhavya-app-installed");
            updateInstallButtonsVisibility();
            return;
        }
        if ("getInstalledRelatedApps" in navigator) {
            try {
                const relatedApps = await navigator.getInstalledRelatedApps();
                if (Array.isArray(relatedApps) && relatedApps.length > 0) {
                    isInstalledOnDevice = true;
                    try { localStorage.setItem("bhavya_pwa_installed", "1"); } catch (e) {}
                    updateInstallButtonsVisibility();
                }
            } catch (e) {
                // Ignore if unsupported
            }
        }
    }

    function updateInstallButtonsVisibility() {
        const inStandaloneApp = isAppInstalledStandalone();

        if (inStandaloneApp) {
            if (document.body) document.body.classList.add("bhavya-app-installed");
            document.querySelectorAll(".bhavya-app-only-hide").forEach((el) => {
                el.style.setProperty("display", "none", "important");
            });
            return;
        }

        const showOpenMode = isInstalledOnDevice && !deferredInstallPrompt;

        document.querySelectorAll(".bhavya-get-app-btn").forEach((btn) => {
            if (!btn.dataset.origHtml) {
                btn.dataset.origHtml = btn.innerHTML;
            }
            if (showOpenMode) {
                btn.innerHTML = btn.id === "bhavyaTopAppBtn"
                    ? "↗ Open App"
                    : '<i class="fas fa-external-link-alt"></i> Open App';
                btn.title = "Open Bhavya Diagnostics App";
            } else {
                btn.innerHTML = btn.dataset.origHtml;
                btn.title = "Install Bhavya Diagnostics App";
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
        isInstalledOnDevice = false;
        try { localStorage.removeItem("bhavya_pwa_installed"); } catch (err) {}
        updateInstallButtonsVisibility();
    });

    window.addEventListener("appinstalled", () => {
        deferredInstallPrompt = null;
        isInstalledOnDevice = true;
        try { localStorage.setItem("bhavya_pwa_installed", "1"); } catch (err) {}

        const qrModal = document.getElementById("qrInstallOverlay");
        if (qrModal) qrModal.remove();

        updateInstallButtonsVisibility();
        showUtilToast("Bhavya Diagnostics App Installed!", "success");
        showAppInstalledSuccessModal();
    });

    // =======================================================
    // 2. SMART MOBILE AUTO-FIT & SENIOR CITIZEN ZOOM ENGINE
    // =======================================================
    let originalBodyHeightMode = null;

    function injectResponsiveAutoFitCSS() {
        if (document.getElementById("bhavyaAutoFitStyle")) return;
        const st = document.createElement("style");
        st.id = "bhavyaAutoFitStyle";
        st.textContent = `
            html {
                -webkit-text-size-adjust: 100% !important;
                text-size-adjust: 100% !important;
                overflow-x: clip;
                max-width: 100%;
            }
            body {
                -webkit-text-size-adjust: 100% !important;
                text-size-adjust: 100% !important;
                max-width: 100%;
            }
            img, svg, video, canvas {
                max-width: 100%;
            }
        `;
        document.head.appendChild(st);
    }

    function computeDeviceBaseScale() {
        if (isAdminPage) return 1;
        const w = Math.min(window.innerWidth || screen.width || 390, screen.width || window.innerWidth || 390);
        // Only auto-compact very narrow screens / Android "Large Display" mode (< 380px)
        if (w > 0 && w < 380) {
            return parseFloat(Math.max(0.84, Math.min(1, w / 390)).toFixed(3));
        }
        return 1;
    }

    function applySmartViewportScale(manualLevel) {
        if (isAdminPage) return;

        const userMultipliers = { normal: 1.0, large: 1.08, xlarge: 1.15 };
        const chosen = userMultipliers[manualLevel]
            ? manualLevel
            : (localStorage.getItem("bhavya_font_scale") || "normal");

        const validLevel = userMultipliers[chosen] ? chosen : "normal";
        try { localStorage.setItem("bhavya_font_scale", validLevel); } catch (e) {}

        const baseScale = computeDeviceBaseScale();
        const combinedScale = parseFloat(
            Math.max(0.84, Math.min(1.18, baseScale * userMultipliers[validLevel])).toFixed(3)
        );

        const root = document.documentElement;
        root.style.setProperty("--bhavya-scale", String(combinedScale));

        const supportsZoom = typeof root.style.zoom !== "undefined";
        if (supportsZoom) {
            root.style.zoom = combinedScale === 1 ? "" : String(combinedScale);
            root.style.fontSize = "100%";
        } else {
            // Fallback for browsers without CSS zoom
            root.style.fontSize = `${Math.round(combinedScale * 100)}%`;
        }

        // Preserve exact full-viewport height on fixed-shell pages (e.g. patient_dashboard.html)
        if (document.body) {
            if (originalBodyHeightMode === null) {
                const cs = window.getComputedStyle(document.body);
                originalBodyHeightMode = (cs.overflow === "hidden" || cs.overflowY === "hidden") ? "fixed" : "flow";
            }
            if (originalBodyHeightMode === "fixed") {
                document.body.style.height = combinedScale === 1
                    ? "100dvh"
                    : `calc(100dvh / ${combinedScale})`;
            }
        }

        // Sync zoom button active states cleanly for both dark bar and light menu panels
        document.querySelectorAll(".bhavya-zoom-btn").forEach((btn) => {
            const active = btn.getAttribute("data-zoom") === validLevel;
            const isLightMenuBtn = btn.classList.contains("menu-zoom-btn");
            btn.classList.toggle("active", active);

            if (isLightMenuBtn) {
                btn.style.background = active ? "#2563eb" : "#ffffff";
                btn.style.color = active ? "#ffffff" : "#0f172a";
                btn.style.borderColor = active ? "#2563eb" : "#cbd5e1";
            } else {
                btn.style.background = active ? "#38bdf8" : "rgba(255,255,255,0.12)";
                btn.style.color = active ? "#0f172a" : "#ffffff";
            }
        });
    }

    window.bhavyaSetFontScale = applySmartViewportScale;
    window.bhavyaApplyAutoFit = () => applySmartViewportScale();

    let resizeTimer = null;
    window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => applySmartViewportScale(), 180);
    });
    window.addEventListener("orientationchange", () => {
        setTimeout(() => applySmartViewportScale(), 250);
    });

    // =======================================================
    // 3. SHARED IN-APP TOAST & FOREGROUND RICH IMAGE PUSH BANNER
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

    function escapeUtilHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function showForegroundPushBanner({ title, body, imageUrl = "", targetUrl = "" }) {
        const old = document.getElementById("bhavyaRichPushBanner");
        if (old) old.remove();

        const card = document.createElement("div");
        card.id = "bhavyaRichPushBanner";
        card.className = "notranslate";
        card.style.cssText =
            "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:100002;width:calc(100% - 24px);max-width:410px;background:#ffffff;border:1.5px solid #93c5fd;border-radius:16px;box-shadow:0 16px 40px rgba(15,23,42,0.26);overflow:hidden;font-family:Inter,sans-serif;";

        const safeTitle = escapeUtilHtml(title || "Bhavya Diagnostics");
        const safeBody = escapeUtilHtml(body || "");
        const hasImg = imageUrl && String(imageUrl).startsWith("http");

        card.innerHTML = `
            <div style="display:flex;align-items:flex-start;gap:10px;padding:12px 13px;">
                <img src="${BHAVYA_APP_LOGO}" alt="Bhavya Diagnostics" style="width:36px;height:36px;border-radius:9px;object-fit:cover;border:1px solid #dbeafe;flex-shrink:0;">
                <div style="flex:1;min-width:0;cursor:${targetUrl ? "pointer" : "default"};" id="bhavyaRichPushBody">
                    <div style="font-size:13.5px;font-weight:800;color:#0f172a;line-height:1.3;">${safeTitle}</div>
                    ${safeBody ? `<div style="font-size:12px;color:#475569;margin-top:3px;line-height:1.45;">${safeBody}</div>` : ""}
                </div>
                <button type="button" id="bhavyaRichPushClose" style="border:none;background:#f1f5f9;color:#64748b;width:26px;height:26px;border-radius:50%;font-size:13px;font-weight:800;cursor:pointer;flex-shrink:0;">✖</button>
            </div>
            ${hasImg ? `<div style="padding:0 12px 12px;cursor:${targetUrl ? "pointer" : "default"};" id="bhavyaRichPushImgWrap"><img src="${escapeUtilHtml(imageUrl)}" alt="Offer Banner" style="width:100%;max-height:175px;object-fit:cover;border-radius:11px;display:block;border:1px solid #e2e8f0;"></div>` : ""}
        `;

        document.body.appendChild(card);

        const closeBtn = document.getElementById("bhavyaRichPushClose");
        if (closeBtn) closeBtn.onclick = () => card.remove();

        if (targetUrl) {
            const go = () => {
                card.remove();
                window.location.href = targetUrl;
            };
            const bodyEl = document.getElementById("bhavyaRichPushBody");
            const imgEl = document.getElementById("bhavyaRichPushImgWrap");
            if (bodyEl) bodyEl.onclick = go;
            if (imgEl) imgEl.onclick = go;
        }

        setTimeout(() => {
            if (card && card.parentNode) card.remove();
        }, 7500);
    }

    // =======================================================
    // 4. PWA INSTALL, POST-INSTALL & "OPEN APP" MODALS
    // =======================================================
    function getAppLaunchUrl() {
        const isLoggedIn = !!(localStorage.getItem("bhavya_uid") || localStorage.getItem("bhavya_user_id"));
        return isLoggedIn
            ? "https://www.bhavyadiagnostics.com/patient_dashboard/patient_dashboard.html"
            : "https://www.bhavyadiagnostics.com/index.html";
    }

    function showAppInstalledSuccessModal() {
        const old = document.getElementById("bhavyaOpenAppModal");
        if (old) old.remove();

        const launchUrl = getAppLaunchUrl();
        const modal = document.createElement("div");
        modal.id = "bhavyaOpenAppModal";
        modal.className = "notranslate";
        modal.style.cssText =
            "position:fixed;inset:0;background:rgba(15,23,42,0.74);z-index:100000;display:flex;align-items:center;justify-content:center;padding:18px;backdrop-filter:blur(4px);";
        modal.innerHTML = `
            <div style="background:#fff;max-width:365px;width:100%;border-radius:20px;padding:24px 20px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.32);font-family:Inter,sans-serif;">
                <div style="width:66px;height:66px;border-radius:16px;margin:0 auto 12px;position:relative;">
                    <img src="${BHAVYA_APP_LOGO}" alt="Bhavya Diagnostics" style="width:66px;height:66px;border-radius:16px;object-fit:cover;border:2px solid #86efac;">
                    <span style="position:absolute;right:-6px;bottom:-6px;background:#059669;color:#fff;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:900;border:2px solid #fff;">✓</span>
                </div>
                <h3 style="margin:0 0 6px;font-size:19px;font-weight:800;color:#0f172a;">App Installed Successfully!</h3>
                <p style="margin:0 0 16px;font-size:13px;color:#475569;line-height:1.5;">
                    <strong>Bhavya Diagnostics</strong> aapke phone ki Home Screen par add ho gaya hai.
                </p>
                <a href="${launchUrl}" target="_blank" rel="noopener noreferrer" onclick="document.getElementById('bhavyaOpenAppModal').remove()" style="display:block;width:100%;background:#059669;color:#fff;text-decoration:none;padding:13px;border-radius:12px;font-size:15px;font-weight:800;margin-bottom:10px;">
                    ↗ Open App
                </a>
                <p style="margin:0 0 12px;font-size:11.5px;color:#64748b;line-height:1.45;">
                    Tip: Phone ki Home Screen par <strong>Bhavya Diagnostics</strong> icon tap karke direct app khol sakte hain.
                </p>
                <button type="button" onclick="document.getElementById('bhavyaOpenAppModal').remove()" style="width:100%;background:#f1f5f9;color:#475569;border:none;padding:10px;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;">
                    Close
                </button>
            </div>`;
        document.body.appendChild(modal);
    }

    function showOpenInstalledAppModal() {
        const old = document.getElementById("bhavyaOpenAppModal");
        if (old) old.remove();

        const launchUrl = getAppLaunchUrl();
        const modal = document.createElement("div");
        modal.id = "bhavyaOpenAppModal";
        modal.className = "notranslate";
        modal.style.cssText =
            "position:fixed;inset:0;background:rgba(15,23,42,0.74);z-index:100000;display:flex;align-items:center;justify-content:center;padding:18px;backdrop-filter:blur(4px);";
        modal.innerHTML = `
            <div style="background:#fff;max-width:365px;width:100%;border-radius:20px;padding:24px 20px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.32);font-family:Inter,sans-serif;">
                <img src="${BHAVYA_APP_LOGO}" alt="Bhavya Diagnostics" style="width:66px;height:66px;border-radius:16px;object-fit:cover;border:2px solid #bfdbfe;margin-bottom:10px;">
                <h3 style="margin:0 0 6px;font-size:18.5px;font-weight:800;color:#0f172a;">Open Bhavya Diagnostics App</h3>
                <p style="margin:0 0 16px;font-size:13px;color:#475569;line-height:1.5;">
                    App aapke phone mein installed hai. Direct kholne ke liye neeche tap karein ya apni <strong>Home Screen</strong> se Bhavya Diagnostics icon open karein.
                </p>
                <a href="${launchUrl}" target="_blank" rel="noopener noreferrer" onclick="document.getElementById('bhavyaOpenAppModal').remove()" style="display:block;width:100%;background:#0056b3;color:#fff;text-decoration:none;padding:13px;border-radius:12px;font-size:15px;font-weight:800;margin-bottom:10px;">
                    ↗ Open App Now
                </a>
                <button type="button" onclick="document.getElementById('bhavyaOpenAppModal').remove()" style="width:100%;background:#f1f5f9;color:#475569;border:none;padding:10px;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;margin-bottom:10px;">
                    Continue in Browser
                </button>
                <div style="font-size:11.5px;color:#64748b;">
                    App uninstall ho gaya hai?
                    <button type="button" id="bhavyaForceReinstallBtn" style="background:none;border:none;color:#059669;font-weight:800;cursor:pointer;text-decoration:underline;padding:0;font-size:11.5px;">Re-install App</button>
                </div>
            </div>`;
        document.body.appendChild(modal);

        document.getElementById("bhavyaForceReinstallBtn").addEventListener("click", () => {
            modal.remove();
            isInstalledOnDevice = false;
            try { localStorage.removeItem("bhavya_pwa_installed"); } catch (e) {}
            updateInstallButtonsVisibility();
            showManualInstallModal();
        });
    }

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
            showUtilToast("You are already using the Bhavya Diagnostics App!", "success");
            return;
        }

        if (isInstalledOnDevice && !deferredInstallPrompt) {
            showOpenInstalledAppModal();
            return;
        }

        if (deferredInstallPrompt) {
            try {
                deferredInstallPrompt.prompt();
                const choice = await deferredInstallPrompt.userChoice;
                if (choice && choice.outcome === "accepted") {
                    deferredInstallPrompt = null;
                    showUtilToast("Installing Bhavya Diagnostics App...", "info");
                }
                return;
            } catch (err) {
                console.warn("Install prompt error:", err);
            }
        }

        showManualInstallModal();
    };

    // =======================================================
    // 5. CLOSED-APP & FOREGROUND FCM PUSH NOTIFICATIONS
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
            const notif = (payload && payload.notification) || {};
            const data = (payload && payload.data) || {};
            const title = notif.title || data.title || "Bhavya Diagnostics";
            const body = notif.body || data.body || "";
            const imageUrl = notif.image || data.image || data.image_url || "";
            const targetUrl = data.url || "";

            if (imageUrl || targetUrl) {
                showForegroundPushBanner({ title, body, imageUrl, targetUrl });
            } else {
                showUtilToast(body ? `${title}: ${body}` : title, "info");
            }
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
    // 6. 1-TOUCH CUSTOM ENGLISH / HINDI ENGINE (REPLACES GOOGLE TRANSLATE)
    // =======================================================
    function getActiveLang() {
        try {
            return localStorage.getItem("bhavya_lang") === "hi" ? "hi" : "en";
        } catch (e) {
            return "en";
        }
    }

    function clearGoogTransCookie() {
        try {
            if (!document.cookie || !document.cookie.includes("googtrans=")) return;
            const host = window.location.hostname;
            document.cookie = "googtrans=;path=/;expires=Thu, 01 Jan 1970 00:00:00 GMT";
            if (host && host.includes(".")) {
                document.cookie = `googtrans=;path=/;domain=.${host.replace(/^www\./, "")};expires=Thu, 01 Jan 1970 00:00:00 GMT`;
                document.cookie = `googtrans=;path=/;domain=${host};expires=Thu, 01 Jan 1970 00:00:00 GMT`;
            }
        } catch (e) {}
    }

    function ensureCustomLangEngine() {
        if (isAdminPage) return;
        clearGoogTransCookie();
        if (typeof window.bhavyaSetLanguage === "function") return;
        if (document.getElementById("bhavyaCustomLangScript")) return;
        const s = document.createElement("script");
        s.id = "bhavyaCustomLangScript";
        s.src = "/bhavya-lang.js?v=2";
        s.async = true;
        document.head.appendChild(s);
    }

    if (typeof window.bhavyaToggleLanguage !== "function") {
        window.bhavyaToggleLanguage = function () {
            const next = getActiveLang() === "hi" ? "en" : "hi";
            try { localStorage.setItem("bhavya_lang", next); } catch (e) {}
            if (typeof window.bhavyaSetLanguage === "function") {
                window.bhavyaSetLanguage(next);
            } else {
                ensureCustomLangEngine();
            }
        };
    }

    // =======================================================
    // 7. INJECT TOP ACCESSIBILITY & ACTION BAR
    // =======================================================
    function injectGlobalUtilityBar() {
        if (isAdminPage || document.getElementById("bhavyaTopUtilityBar")) return;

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
                <button type="button" id="bhavyaTopAppBtn" class="bu-btn bu-btn-app bhavya-app-only-hide bhavya-get-app-btn" onclick="bhavyaTriggerAppInstall(event)" title="Install Bhavya Diagnostics App">
                    ⬇ Get App
                </button>
            </div>
        `;

        document.body.insertBefore(bar, document.body.firstChild);

        applySmartViewportScale();
        updateInstallButtonsVisibility();
        updatePushButtonsVisibility();
    }

    // =======================================================
    // 8. QR CODE AUTO-INSTALL / OPEN POPUP (?install=1)
    // =======================================================
    function checkQrInstallPopup() {
        const params = new URLSearchParams(window.location.search);
        if (params.get("install") !== "1" || isAppInstalledStandalone()) return;

        setTimeout(() => {
            if (isInstalledOnDevice && !deferredInstallPrompt) {
                showOpenInstalledAppModal();
                return;
            }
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
        const normSpace = (v) => String(v || "").toLowerCase().replace(/[\-_/(),.&+]+/g, " ").replace(/\s+/g, " ").trim();
        const normCompact = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
        const qSpace = normSpace(rawQuery);
        const qCompact = normCompact(rawQuery);
        if (!Array.isArray(services) || (!qSpace && !qCompact)) return [];
        const qTokens = qSpace.split(" ").filter(Boolean);

        const isPkgSvc = (s) => {
            const t = String(s.service_type || "").toLowerCase().trim();
            return t === "profile" || t === "package" || t === "discount_profile" || t === "health_package" || t === "health package";
        };

        const scored = [];
        services.forEach((s) => {
            const sid = String(s.service_id || "").toUpperCase();
            const stype = String(s.service_type || "").toLowerCase().trim();
            if (sid === "VIP-FREE-001" || sid === "VIP-FREE-002" || sid.startsWith("SURP-") || stype === "surprise_package" || stype === "surprise package") return;

            const rawName = String(s.service_name || "").toLowerCase().trim();
            const nameSpace = normSpace(rawName);
            const nameCompact = normCompact(rawName);
            const nameWords = nameSpace.split(" ").filter(Boolean);

            const rawSec = String(s.second_name || "").toLowerCase().trim();
            const secAliases = rawSec.split(/[,/|;]+/).map(normSpace).filter(Boolean);
            const secAliasesComp = rawSec.split(/[,/|;]+/).map(normCompact).filter(Boolean);
            const secSpace = normSpace(rawSec);
            const secCompact = normCompact(rawSec);
            const secWords = secSpace.split(" ").filter(Boolean);
            const catSpace = normSpace(s.service_category || "");

            let score = 0;
            if (nameSpace === qSpace || (qCompact.length >= 2 && nameCompact === qCompact)) {
                score = 160;
            } else if (secAliases.some(a => a === qSpace) || (qCompact.length >= 2 && secAliasesComp.some(a => a === qCompact))) {
                score = 148;
            } else if (nameSpace.startsWith(qSpace) || (qCompact.length >= 2 && nameCompact.startsWith(qCompact))) {
                score = 128;
            } else if (qTokens.length > 0 && qTokens.every(qt => nameWords.some(w => w.startsWith(qt)))) {
                score = 112;
            } else if (secAliases.some(a => a.startsWith(qSpace)) || (qCompact.length >= 2 && secAliasesComp.some(a => a.startsWith(qCompact)))) {
                score = 100;
            } else if (qTokens.length > 0 && qTokens.every(qt => nameWords.some(w => w.startsWith(qt)) || secWords.some(w => w.startsWith(qt)))) {
                score = 86;
            } else if (qCompact.length >= 2 && (nameCompact.includes(qCompact) || secCompact.includes(qCompact))) {
                score = 72;
            } else if (qTokens.length > 0 && qTokens.every(qt => nameSpace.includes(qt) || secSpace.includes(qt))) {
                score = 64;
            } else if (qSpace.length >= 3 && catSpace.startsWith(qSpace)) {
                score = 45;
            }

            if (score > 0) {
                const pkg = isPkgSvc(s);
                // Main individual tests rank above packages for equivalent match quality
                if (!pkg && score >= 64) score += 14;
                scored.push({ s, score, pkg, len: nameSpace.length, name: nameSpace });
            }
        });

        scored.sort((a, b) => (b.score - a.score) || (a.len - b.len) || a.name.localeCompare(b.name));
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
        injectResponsiveAutoFitCSS();
        injectGlobalUtilityBar();
        applySmartViewportScale();
        detectInstalledRelatedApps();
        ensureCustomLangEngine();
        checkQrInstallPopup();
        setupAutoPushSync();
    });
})();


// =======================================================
// UNIFIED SITE-WIDE ADDRESS HELPER (Booking, Dashboard, VIP, Withdrawal)
// =======================================================
window.bhvNormalizeUnifiedAddress = function (src) {
    if (!src || typeof src !== "object") return { pincode: "", area: "", city: "", address_line: "", district: "", state: "" };
    const list = Array.isArray(src.saved_addresses) ? src.saved_addresses : [];
    const primary = list[0] && typeof list[0] === "object" ? list[0] : {};
    const pick = (...vals) => {
        for (const v of vals) {
            const s = String(v || "").trim();
            if (s) return s;
        }
        return "";
    };
    const pincode = pick(primary.pincode, src.pincode).replace(/\D/g, "").slice(0, 6);
    const area = pick(primary.area, src.area);
    const city = pick(primary.city, primary.city_village, src.city, src.city_village);
    const address_line = pick(primary.address_line, primary.address, src.address, src.address_line, primary.full_address);
    const district = pick(primary.district, src.district);
    const state = pick(primary.state, src.state);
    return { pincode, area, city, address_line, district, state };
};

window.bhvCacheUnifiedAddress = function (addrObj) {
    try {
        const clean = window.bhvNormalizeUnifiedAddress(addrObj || {});
        if (clean.pincode || clean.area || clean.city || clean.address_line) {
            localStorage.setItem("bhv_unified_address_v1", JSON.stringify(clean));
        }
    } catch (e) {}
};

window.bhvReadCachedUnifiedAddress = function () {
    try {
        const raw = localStorage.getItem("bhv_unified_address_v1");
        return raw ? window.bhvNormalizeUnifiedAddress(JSON.parse(raw)) : { pincode: "", area: "", city: "", address_line: "", district: "", state: "" };
    } catch (e) {
        return { pincode: "", area: "", city: "", address_line: "", district: "", state: "" };
    }
};
