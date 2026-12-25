(function () {
    "use strict";
    if (window.__bhvIosPwaInit) return;
    window.__bhvIosPwaInit = true;

    const ua = navigator.userAgent || "";
    const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone = window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
    const isInAppWebView = /WhatsApp|FBAN|FBAV|Instagram|Line/i.test(ua);
    const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua) && !isInAppWebView;

    if (!isIos || isStandalone) return;

    const KEY = "bhv_ios_pwa_dismissed_at";
    try {
        const last = Number(localStorage.getItem(KEY) || 0);
        if (last && (Date.now() - last) < 7 * 24 * 60 * 60 * 1000) return;
    } catch (e) {}

    function showBanner() {
        if (document.getElementById("bhvIosInstallBar")) return;
        const isAdmin = /admin\.html/i.test(window.location.pathname || "");
        const appName = isAdmin ? "Bhavya Admin App" : "Bhavya Diagnostics App";

        const st = document.createElement("style");
        st.id = "bhvIosInstallCss";
        st.textContent = `
            #bhvIosInstallBar {
                position: fixed;
                left: 12px;
                right: 12px;
                bottom: calc(74px + env(safe-area-inset-bottom, 0px));
                z-index: 9500;
                background: #0f172a;
                color: #ffffff;
                border: 1px solid rgba(148, 163, 184, 0.35);
                border-radius: 14px;
                padding: 11px 13px;
                box-shadow: 0 12px 30px rgba(15, 23, 42, 0.35);
                display: flex;
                align-items: center;
                gap: 10px;
                font-family: system-ui, -apple-system, sans-serif;
                font-size: 12.5px;
                line-height: 1.4;
            }
            #bhvIosInstallBar .bhv-ios-ico {
                width: 34px;
                height: 34px;
                border-radius: 9px;
                background: #0056b3;
                display: flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
            }
            #bhvIosInstallBar .bhv-ios-txt { flex: 1; min-width: 0; }
            #bhvIosInstallBar .bhv-ios-txt b { color: #38bdf8; }
            #bhvIosInstallBar .bhv-ios-close {
                background: rgba(255,255,255,0.14);
                border: none;
                color: #ffffff;
                width: 28px;
                height: 28px;
                border-radius: 50%;
                font-size: 16px;
                font-weight: 800;
                cursor: pointer;
                flex-shrink: 0;
                line-height: 1;
            }
        `;
        (document.head || document.documentElement).appendChild(st);

        const shareSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin:0 2px;"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>';
        const msg = isSafari
            ? `<b>${appName} (iPhone):</b> नीचे <b>Share</b> ${shareSvg} दबाएँ → <b>Add to Home Screen</b> चुनें`
            : `<b>${appName} (iPhone):</b> इंस्टॉल करने के लिए इसे <b>Safari</b> में खोलें → <b>Share</b> ${shareSvg} → <b>Add to Home Screen</b>`;

        const bar = document.createElement("div");
        bar.id = "bhvIosInstallBar";
        bar.innerHTML = `
            <div class="bhv-ios-ico" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
            </div>
            <div class="bhv-ios-txt">${msg}</div>
            <button type="button" class="bhv-ios-close" aria-label="Close">&times;</button>
        `;
        bar.querySelector(".bhv-ios-close").addEventListener("click", () => {
            bar.remove();
            try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {}
        });
        document.body.appendChild(bar);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => setTimeout(showBanner, 2200));
    } else {
        setTimeout(showBanner, 2200);
    }
})();
