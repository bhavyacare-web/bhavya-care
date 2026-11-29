(function () {
    if (window.__bhavyaCustomAlertLoaded) return;
    window.__bhavyaCustomAlertLoaded = true;

    const alertQueue = [];
    let isShowing = false;

    function injectAlertUI() {
        if (document.getElementById("bhavyaAlertOverlay")) return;

        const style = document.createElement("style");
        style.id = "bhavyaAlertStyles";
        style.textContent = `
            #bhavyaAlertOverlay {
                position: fixed;
                inset: 0;
                background: rgba(15, 23, 42, 0.58);
                backdrop-filter: blur(3px);
                -webkit-backdrop-filter: blur(3px);
                z-index: 999999;
                display: none;
                align-items: center;
                justify-content: center;
                padding: 16px;
                font-family: 'Inter', 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
            }
            #bhavyaAlertOverlay.show {
                display: flex;
            }
            .ba-box {
                background: #ffffff;
                width: 100%;
                max-width: 380px;
                border-radius: 20px;
                padding: 24px 22px 20px;
                text-align: center;
                box-shadow: 0 22px 50px rgba(15, 23, 42, 0.28);
                border: 1px solid #e2e8f0;
                animation: baPop 0.2s ease-out;
            }
            @keyframes baPop {
                from { transform: scale(0.92); opacity: 0; }
                to { transform: scale(1); opacity: 1; }
            }
            .ba-icon {
                width: 54px;
                height: 54px;
                border-radius: 50%;
                margin: 0 auto 12px;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 24px;
                font-weight: 800;
            }
            .ba-icon.info { background: #e6f0fa; color: #0056b3; }
            .ba-icon.success { background: #d1fae5; color: #059669; }
            .ba-icon.error { background: #fee2e2; color: #dc2626; }
            .ba-title {
                font-size: 16.5px;
                font-weight: 800;
                color: #0f172a;
                margin: 0 0 8px;
            }
            .ba-msg {
                font-size: 13.5px;
                color: #475569;
                line-height: 1.55;
                margin: 0 0 20px;
                white-space: pre-line;
                word-break: break-word;
            }
            .ba-btn {
                width: 100%;
                padding: 12px 16px;
                border: none;
                border-radius: 12px;
                background: #0056b3;
                color: #ffffff;
                font-size: 14.5px;
                font-weight: 800;
                cursor: pointer;
                transition: background 0.2s ease;
            }
            .ba-btn:hover { background: #004494; }
            .ba-btn.success { background: #10b981; }
            .ba-btn.success:hover { background: #059669; }
            .ba-btn.error { background: #ef4444; }
            .ba-btn.error:hover { background: #dc2626; }
        `;
        document.head.appendChild(style);

        const overlay = document.createElement("div");
        overlay.id = "bhavyaAlertOverlay";
        overlay.innerHTML = `
            <div class="ba-box" role="alertdialog" aria-modal="true" aria-labelledby="baTitle" aria-describedby="baMsg">
                <div id="baIcon" class="ba-icon info">i</div>
                <h4 id="baTitle" class="ba-title">Bhavya Diagnostics</h4>
                <p id="baMsg" class="ba-msg"></p>
                <button id="baOkBtn" class="ba-btn" type="button">OK</button>
            </div>
        `;
        document.body.appendChild(overlay);
    }

    function sanitizeMessage(raw) {
        return String(raw ?? "")
            .replace(/firebase\s*error\s*:\s*/gi, "")
            .replace(/firebase\s*:\s*/gi, "")
            .trim();
    }

    function processQueue() {
        if (isShowing || alertQueue.length === 0) return;

        if (!document.body) {
            document.addEventListener("DOMContentLoaded", processQueue, { once: true });
            return;
        }

        isShowing = true;
        const item = alertQueue.shift();
        injectAlertUI();

        const cleanText = sanitizeMessage(item.message);
        const lower = cleanText.toLowerCase();

        const overlay = document.getElementById("bhavyaAlertOverlay");
        const iconEl = document.getElementById("baIcon");
        const titleEl = document.getElementById("baTitle");
        const msgEl = document.getElementById("baMsg");
        const okBtn = document.getElementById("baOkBtn");

        iconEl.className = "ba-icon";
        okBtn.className = "ba-btn";

        if (
            lower.includes("error") ||
            lower.includes("failed") ||
            lower.includes("denied") ||
            lower.includes("invalid") ||
            lower.includes("insufficient") ||
            lower.includes("not matched") ||
            lower.includes("expired") ||
            lower.includes("unavailable")
        ) {
            iconEl.classList.add("error");
            okBtn.classList.add("error");
            iconEl.textContent = "!";
            titleEl.textContent = item.title || "Attention";
        } else if (
            lower.includes("success") ||
            lower.includes("saved") ||
            lower.includes("approved") ||
            lower.includes("submitted") ||
            lower.includes("copied") ||
            lower.includes("🎉") ||
            lower.includes("✅")
        ) {
            iconEl.classList.add("success");
            okBtn.classList.add("success");
            iconEl.textContent = "✓";
            titleEl.textContent = item.title || "Success";
        } else {
            iconEl.classList.add("info");
            iconEl.textContent = "i";
            titleEl.textContent = item.title || "Bhavya Diagnostics";
        }

        msgEl.textContent = cleanText;
        overlay.classList.add("show");
        okBtn.focus();

        function closePopup() {
            overlay.classList.remove("show");
            document.removeEventListener("keydown", onKeyDown);
            isShowing = false;
            item.resolve();
            processQueue();
        }

        function onKeyDown(e) {
            if (e.key === "Escape" || e.key === "Enter") {
                e.preventDefault();
                closePopup();
            }
        }

        okBtn.onclick = closePopup;
        document.addEventListener("keydown", onKeyDown);
    }

    function showCustomAlert(message, title) {
        return new Promise((resolve) => {
            alertQueue.push({ message, title, resolve });
            processQueue();
        });
    }

    // Promise-based call (jahan OK dabane ke baad redirect/reload karna ho)
    window.bhavyaAlert = showCustomAlert;

    // Purane sabhi alert() calls ko automatic branded popup mein convert karega
    window.alert = function (msg) {
        showCustomAlert(msg);
    };
})();
