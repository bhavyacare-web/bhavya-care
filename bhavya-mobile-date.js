(function () {
    "use strict";
    if (window.__bhvMobileDateFixInit) return;
    window.__bhvMobileDateFixInit = true;

    const CAL_SVG = '<svg class="bhv-date-ph-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>';
    const CLK_SVG = '<svg class="bhv-date-ph-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>';

    function injectCss() {
        if (document.getElementById("bhvMobileDateFixCss")) return;
        const st = document.createElement("style");
        st.id = "bhvMobileDateFixCss";
        st.textContent = `
            .bhv-date-wrap {
                position: relative;
                display: inline-flex;
                align-items: center;
                min-width: 148px;
                max-width: 100%;
                vertical-align: middle;
                box-sizing: border-box;
            }
            .bhv-date-wrap.bhv-date-full {
                display: flex;
                width: 100%;
                flex: 1 1 auto;
            }
            .bhv-date-wrap > input[type="date"],
            .bhv-date-wrap > input[type="time"],
            .bhv-date-wrap > input[type="datetime-local"] {
                width: 100% !important;
                min-width: 0 !important;
                margin: 0 !important;
                box-sizing: border-box;
            }
            .bhv-date-wrap.is-empty > input[type="date"],
            .bhv-date-wrap.is-empty > input[type="time"],
            .bhv-date-wrap.is-empty > input[type="datetime-local"] {
                color: transparent !important;
                -webkit-text-fill-color: transparent !important;
            }
            .bhv-date-wrap.is-empty > input::-webkit-datetime-edit,
            .bhv-date-wrap.is-empty > input::-webkit-datetime-edit-fields-wrapper,
            .bhv-date-wrap.is-empty > input::-webkit-datetime-edit-text,
            .bhv-date-wrap.is-empty > input::-webkit-datetime-edit-month-field,
            .bhv-date-wrap.is-empty > input::-webkit-datetime-edit-day-field,
            .bhv-date-wrap.is-empty > input::-webkit-datetime-edit-year-field,
            .bhv-date-wrap.is-empty > input::-webkit-datetime-edit-hour-field,
            .bhv-date-wrap.is-empty > input::-webkit-datetime-edit-minute-field,
            .bhv-date-wrap.is-empty > input::-webkit-datetime-edit-ampm-field {
                color: transparent !important;
                -webkit-text-fill-color: transparent !important;
            }
            .bhv-date-wrap.is-empty > input::-webkit-calendar-picker-indicator {
                opacity: 0.7;
            }
            .bhv-date-ph {
                position: absolute;
                left: 10px;
                right: 28px;
                top: 50%;
                transform: translateY(-50%);
                pointer-events: none;
                display: none;
                align-items: center;
                gap: 6px;
                color: #64748b;
                font-size: 13px;
                font-weight: 700;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                line-height: 1.25;
                z-index: 2;
                user-select: none;
            }
            .bhv-date-wrap.is-empty > .bhv-date-ph {
                display: flex;
            }
            .bhv-date-ph-ico {
                flex-shrink: 0;
                color: #0759b8;
            }
            @media (max-width: 768px) {
                .toolbar > .bhv-date-wrap,
                .filter-actions > .bhv-date-wrap {
                    display: flex;
                    width: 100%;
                    flex: 1 1 160px;
                }
                .bhv-date-ph {
                    font-size: 13px;
                }
            }
        `;
        (document.head || document.documentElement).appendChild(st);
    }

    function computeDateLabel(inp) {
        const type = String(inp.type || "date").toLowerCase();
        const explicit = String(
            inp.getAttribute("data-date-placeholder") ||
            inp.getAttribute("placeholder") ||
            ""
        ).trim();
        if (explicit) return explicit;

        const aria = String(inp.getAttribute("aria-label") || "").trim();
        if (aria && aria.length <= 28) {
            return aria.replace(/\band\b/i, "&");
        }

        const key = (String(inp.id || "") + " " + String(inp.name || "") + " " + String(inp.className || "")).toLowerCase();
        if (type === "time") return "Select Time";
        if (type === "datetime-local") return "Select Date & Time";
        if (/dob|birth/.test(key)) return "Date of Birth";
        if (/from|start/.test(key)) return "From Date";
        if (/to|end|expir/.test(key)) return "To Date";
        if (/camp/.test(key)) return "Camp Date";
        if (/filter|search|regdate/.test(key)) return "Select Date & Time";
        if (/report/.test(key)) return "Select Date";
        if (/collect|slot|resched|claim|book/.test(key)) return "Select Date";
        return "Select Date";
    }

    function shouldFullWidth(inp) {
        const cls = String(inp.className || "");
        if (/\b(full-input|form-input|input-box|pmr-m-inp|filter-input|date-input|input-ctrl)\b/.test(cls)) return true;
        if (inp.style && (inp.style.width === "100%" || inp.style.minWidth === "100%")) return true;
        if (inp.closest && inp.closest(".filter-date-card, .dob-easy-card, .form-group, .two-col-grid, .grid-2, .grid-2-col")) return true;
        return false;
    }

    function shouldSkipInput(inp) {
        if (!inp || inp.dataset.noDateWrap === "1") return true;
        if (inp.style && (inp.style.opacity === "0" || inp.style.position === "absolute" || inp.style.pointerEvents === "none")) return true;
        if (inp.classList && (inp.classList.contains("sr-only") || inp.classList.contains("visually-hidden"))) return true;
        return false;
    }

    function syncOne(inp) {
        if (!inp) return;
        const wrap = inp.parentElement;
        if (!wrap || !wrap.classList || !wrap.classList.contains("bhv-date-wrap")) return;
        const isEmpty = !String(inp.value || "").trim();
        wrap.classList.toggle("is-empty", isEmpty);
        if (inp.hidden || inp.style.display === "none") {
            wrap.style.display = "none";
        } else if (wrap.style.display === "none") {
            wrap.style.display = "";
        }
    }

    function enhanceOne(inp) {
        if (!inp || !inp.parentNode || shouldSkipInput(inp)) return;
        if (inp.parentElement && inp.parentElement.classList && inp.parentElement.classList.contains("bhv-date-wrap")) {
            syncOne(inp);
            return;
        }

        const wrap = document.createElement("span");
        wrap.className = "bhv-date-wrap" + (shouldFullWidth(inp) ? " bhv-date-full" : "");
        if (inp.style) {
            if (inp.style.marginTop) wrap.style.marginTop = inp.style.marginTop;
            if (inp.style.marginBottom) wrap.style.marginBottom = inp.style.marginBottom;
            if (inp.style.marginLeft) wrap.style.marginLeft = inp.style.marginLeft;
            if (inp.style.marginRight) wrap.style.marginRight = inp.style.marginRight;
            if (inp.style.flex) wrap.style.flex = inp.style.flex;
        }

        const ph = document.createElement("span");
        ph.className = "bhv-date-ph";
        const ico = String(inp.type || "").toLowerCase() === "time" ? CLK_SVG : CAL_SVG;
        const lbl = computeDateLabel(inp);
        ph.innerHTML = ico + "<span></span>";
        ph.lastChild.textContent = lbl;

        inp.parentNode.insertBefore(wrap, inp);
        wrap.appendChild(inp);
        wrap.appendChild(ph);

        inp.addEventListener("input", () => syncOne(inp));
        inp.addEventListener("change", () => syncOne(inp));
        inp.addEventListener("blur", () => syncOne(inp));
        syncOne(inp);
    }

    function scanAll() {
        const list = document.querySelectorAll('input[type="date"], input[type="time"], input[type="datetime-local"]');
        for (let i = 0; i < list.length; i++) enhanceOne(list[i]);
    }

    function init() {
        injectCss();
        scanAll();

        if (typeof MutationObserver !== "undefined" && document.body) {
            let queued = false;
            const obs = new MutationObserver(() => {
                if (queued) return;
                queued = true;
                setTimeout(() => { queued = false; scanAll(); }, 60);
            });
            obs.observe(document.body, { childList: true, subtree: true });
        }

        document.addEventListener("click", () => setTimeout(scanAll, 70), true);
        setInterval(scanAll, 800);
    }

    window.__bhvComputeDateLabel = computeDateLabel;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
