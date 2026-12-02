// ============================================================================
// BHAVYA DIAGNOSTICS - SHARED UTILITIES (bhavya-utils.js)
// 1-Touch EN/HI • Senior Smart Zoom • Auto-Hide PWA Get App • First-Letter Search
// DOB-to-Age • English-Only GPS Sector/Area • FCM Web Push Notifications
// ============================================================================
(function () {
  if (window.__bhavyaUtilsLoaded) return;
  window.__bhavyaUtilsLoaded = true;

  // PASTE YOUR FIREBASE WEB PUSH VAPID KEY HERE (Firebase Console > Project Settings > Cloud Messaging > Web Push Certificates)
  const BHAVYA_FCM_VAPID_KEY = window.BHAVYA_FCM_VAPID_KEY || "";

  let deferredInstallPrompt = null;

  // Detect if running inside Installed PWA / TWA App OR already installed on this device
  window.bhavyaIsAppRunningStandalone = function () {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.matchMedia("(display-mode: minimal-ui)").matches ||
      window.navigator.standalone === true ||
      document.referrer.includes("android-app://")
    );
  };

  window.bhavyaIsAppInstalled = function () {
    return window.bhavyaIsAppRunningStandalone() || localStorage.getItem("bhavya_pwa_installed") === "1";
  };

  function syncAppInstallVisibility() {
    const installed = window.bhavyaIsAppInstalled();
    if (document.body) {
      document.body.classList.toggle("bhavya-app-installed", installed);
    }
    document.querySelectorAll(".bhavya-app-only-hide, .bhavya-get-app-btn, .get-app-home-banner").forEach((el) => {
      el.style.display = installed ? "none" : "";
    });
  }

  // ==========================================================================
  // 1. GLOBAL UTILITY CSS (SENIOR ZOOM + TRANSLATE CLEANUP + INSTALL MODAL)
  // ==========================================================================
  function injectGlobalStyles() {
    if (document.getElementById("bhavyaUtilsStyles")) return;
    const style = document.createElement("style");
    style.id = "bhavyaUtilsStyles";
    style.textContent = `
      /* Hide Google Translate Top Banner */
      .goog-te-banner-frame.skiptranslate,
      iframe.goog-te-banner-frame,
      #goog-gt-tt,
      .goog-te-balloon-frame,
      .VIpgJd-ZVi9od-ORHb-OEVmcd,
      .VIpgJd-ZVi9od-aZ2wEe-wOHMyf {
        display: none !important;
        visibility: hidden !important;
      }
      body { top: 0px !important; }
      #google_translate_element { display: none !important; }

      /* Auto-hide all Get App buttons/banners inside installed App */
      @media (display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui) {
        .bhavya-app-only-hide, .bhavya-get-app-btn, .get-app-home-banner {
          display: none !important;
        }
      }
      body.bhavya-app-installed .bhavya-app-only-hide,
      body.bhavya-app-installed .bhavya-get-app-btn,
      body.bhavya-app-installed .get-app-home-banner {
        display: none !important;
      }

      /* Compact Accessibility Bar */
      .bhavya-access-bar {
        background: #0f172a;
        color: #f8fafc;
        padding: 6px 14px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        font-family: 'Inter', 'Plus Jakarta Sans', sans-serif;
        font-size: 12px;
        border-bottom: 1px solid #1e293b;
        z-index: 1200;
      }
      .bhavya-access-left, .bhavya-access-right {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .ba-pill-btn {
        background: rgba(255, 255, 255, 0.12);
        color: #ffffff;
        border: 1px solid rgba(255, 255, 255, 0.25);
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        transition: 0.2s;
        line-height: 1.2;
      }
      .ba-pill-btn:hover { background: rgba(255, 255, 255, 0.22); }
      .ba-pill-btn.active {
        background: #2563eb;
        border-color: #60a5fa;
        color: #ffffff;
      }
      .ba-pill-btn.app-btn {
        background: linear-gradient(135deg, #10b981 0%, #059669 100%);
        border-color: #34d399;
        color: #ffffff;
        font-weight: 800;
      }
      .ba-zoom-group {
        display: inline-flex;
        align-items: center;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 999px;
        padding: 2px;
        gap: 2px;
      }
      .ba-zoom-btn {
        background: transparent;
        color: #e2e8f0;
        border: none;
        padding: 3px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
        cursor: pointer;
      }
      .ba-zoom-btn.active {
        background: #f59e0b;
        color: #0f172a;
      }

      /* Senior Smart Zoom Levels (Mobile-Friendly, Zero Horizontal Scroll) */
      body.bhavya-zoom-1 { font-size: 115% !important; }
      body.bhavya-zoom-1 p, body.bhavya-zoom-1 span, body.bhavya-zoom-1 li,
      body.bhavya-zoom-1 a, body.bhavya-zoom-1 label, body.bhavya-zoom-1 td,
      body.bhavya-zoom-1 input, body.bhavya-zoom-1 select, body.bhavya-zoom-1 textarea,
      body.bhavya-zoom-1 button {
        font-size: max(15px, 1.05em) !important;
        line-height: 1.5 !important;
      }
      body.bhavya-zoom-1 h1, body.bhavya-zoom-1 h2 { font-size: 1.45em !important; line-height: 1.3 !important; }
      body.bhavya-zoom-1 h3, body.bhavya-zoom-1 h4 { font-size: 1.2em !important; line-height: 1.35 !important; }

      body.bhavya-zoom-2 { font-size: 130% !important; }
      body.bhavya-zoom-2 p, body.bhavya-zoom-2 span, body.bhavya-zoom-2 li,
      body.bhavya-zoom-2 a, body.bhavya-zoom-2 label, body.bhavya-zoom-2 td,
      body.bhavya-zoom-2 input, body.bhavya-zoom-2 select, body.bhavya-zoom-2 textarea,
      body.bhavya-zoom-2 button {
        font-size: max(17px, 1.15em) !important;
        line-height: 1.55 !important;
        word-break: break-word;
      }
      body.bhavya-zoom-2 h1, body.bhavya-zoom-2 h2 { font-size: 1.6em !important; line-height: 1.3 !important; }
      body.bhavya-zoom-2 h3, body.bhavya-zoom-2 h4 { font-size: 1.32em !important; line-height: 1.35 !important; }
      body.bhavya-zoom-1 .bhavya-access-bar *,
      body.bhavya-zoom-2 .bhavya-access-bar * {
        font-size: 12px !important;
        line-height: 1.2 !important;
      }
      body.bhavya-zoom-1 .bottom-nav span,
      body.bhavya-zoom-2 .bottom-nav span {
        font-size: 11.5px !important;
      }
      body.bhavya-zoom-1 .pkg-card,
      body.bhavya-zoom-2 .pkg-card,
      body.bhavya-zoom-1 .btn-quick,
      body.bhavya-zoom-2 .btn-quick {
        white-space: normal !important;
      }

      /* Install App Help Modal */
      #bhavyaInstallModal {
        display: none;
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.72);
        backdrop-filter: blur(4px);
        z-index: 999998;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      #bhavyaInstallModal.active { display: flex; }
      .bi-card {
        background: #ffffff;
        width: 100%;
        max-width: 390px;
        border-radius: 20px;
        padding: 22px 20px;
        text-align: center;
        box-shadow: 0 24px 55px rgba(0, 0, 0, 0.3);
        position: relative;
      }
      .bi-close {
        position: absolute;
        top: 12px;
        right: 12px;
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: #f1f5f9;
        color: #475569;
        font-size: 16px;
        cursor: pointer;
      }
      @media (max-width: 768px) {
        .bhavya-access-bar { padding: 6px 10px; }
        .ba-pill-btn { padding: 4px 8px; font-size: 11px; }
      }
    `;
    document.head.appendChild(style);
  }

  // ==========================================================================
  // 2. ONE-TOUCH ENGLISH <-> HINDI TRANSLATOR
  // ==========================================================================
  function getCurrentLang() {
    const match = document.cookie.match(/(?:^|;\s*)googtrans=([^;]+)/);
    if (match && match[1].includes("/hi")) return "hi";
    return localStorage.getItem("bhavya_lang") === "hi" ? "hi" : "en";
  }

  function setGoogTransCookie(val) {
    const host = window.location.hostname;
    document.cookie = `googtrans=${val}; path=/; max-age=31536000`;
    if (host && host.includes(".")) {
      document.cookie = `googtrans=${val}; domain=.${host.replace(/^www\./, "")}; path=/; max-age=31536000`;
    }
  }

  function loadGoogleTranslateScript() {
    if (!document.getElementById("google_translate_element")) {
      const div = document.createElement("div");
      div.id = "google_translate_element";
      document.body.appendChild(div);
    }
    window.googleTranslateElementInit = function () {
      if (window.google && window.google.translate) {
        new window.google.translate.TranslateElement(
          { pageLanguage: "en", includedLanguages: "en,hi", autoDisplay: false },
          "google_translate_element"
        );
      }
    };
    if (!document.getElementById("bhavyaGoogleTranslateScript")) {
      const s = document.createElement("script");
      s.id = "bhavyaGoogleTranslateScript";
      s.src = "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
      s.async = true;
      document.head.appendChild(s);
    }
  }

  window.bhavyaToggleLanguage = function () {
    const nextLang = getCurrentLang() === "hi" ? "en" : "hi";
    localStorage.setItem("bhavya_lang", nextLang);
    setGoogTransCookie(nextLang === "hi" ? "/en/hi" : "/en/en");

    const combo = document.querySelector(".goog-te-combo");
    if (combo) {
      combo.value = nextLang;
      combo.dispatchEvent(new Event("change"));
      updateLangButtonUI();
    } else {
      window.location.reload();
    }
  };

  function updateLangButtonUI() {
    const isHi = getCurrentLang() === "hi";
    document.querySelectorAll(".bhavya-lang-toggle-btn").forEach((btn) => {
      btn.classList.toggle("active", isHi);
      btn.innerHTML = isHi
        ? '<i class="fas fa-language"></i> English'
        : '<i class="fas fa-language"></i> हिंदी';
    });
  }

  // ==========================================================================
  // 3. SENIOR CITIZEN SMART ZOOM
  // ==========================================================================
  window.bhavyaSetZoomLevel = function (level) {
    const safeLevel = [0, 1, 2].includes(Number(level)) ? Number(level) : 0;
    document.body.classList.remove("bhavya-zoom-1", "bhavya-zoom-2");
    if (safeLevel === 1) document.body.classList.add("bhavya-zoom-1");
    if (safeLevel === 2) document.body.classList.add("bhavya-zoom-2");
    localStorage.setItem("bhavya_font_zoom", String(safeLevel));

    document.querySelectorAll(".ba-zoom-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.getAttribute("data-zoom")) === safeLevel);
    });
  };

  // ==========================================================================
  // 4. PWA SERVICE WORKER + AUTO-HIDE "GET APP"
  // ==========================================================================
  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("/sw.js").catch(() => {});
      });
    }
  }

  // If browser offers install prompt, user doesn't currently have the app installed -> show Get App again
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (!window.bhavyaIsAppRunningStandalone()) {
      localStorage.removeItem("bhavya_pwa_installed");
      syncAppInstallVisibility();
    }
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    localStorage.setItem("bhavya_pwa_installed", "1");
    syncAppInstallVisibility();
  });

  function ensureInstallModal() {
    if (document.getElementById("bhavyaInstallModal")) return;
    const modal = document.createElement("div");
    modal.id = "bhavyaInstallModal";
    modal.innerHTML = `
      <div class="bi-card">
        <button class="bi-close" onclick="document.getElementById('bhavyaInstallModal').classList.remove('active')">&times;</button>
        <img src="/image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg" alt="Bhavya Diagnostics App" style="width:68px; height:68px; border-radius:16px; object-fit:cover; border:2px solid #bfdbfe; margin-bottom:10px;">
        <h3 style="margin:0 0 6px; font-size:18px; color:#0f172a; font-weight:800;">Install Bhavya Diagnostics App</h3>
        <p id="bhavyaInstallGuideText" style="font-size:13px; color:#475569; line-height:1.55; margin:0 0 16px; text-align:left; background:#f8fafc; padding:12px; border-radius:12px; border:1px solid #e2e8f0;"></p>
        <button onclick="document.getElementById('bhavyaInstallModal').classList.remove('active')" style="width:100%; background:#0056b3; color:#fff; border:none; padding:12px; border-radius:11px; font-weight:800; font-size:14px; cursor:pointer;">Got It</button>
      </div>
    `;
    document.body.appendChild(modal);
  }

  window.bhavyaTriggerAppInstall = async function (e) {
    if (e && typeof e.preventDefault === "function") e.preventDefault();

    if (window.bhavyaIsAppRunningStandalone()) {
      syncAppInstallVisibility();
      return;
    }

    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === "accepted") {
        deferredInstallPrompt = null;
        localStorage.setItem("bhavya_pwa_installed", "1");
        syncAppInstallVisibility();
      }
      return;
    }

    ensureInstallModal();
    const guide = document.getElementById("bhavyaInstallGuideText");
    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (guide) {
      guide.innerHTML = isIOS
        ? `<strong>On iPhone / Safari:</strong><br>1. Tap the <strong>Share</strong> icon (<i class="fas fa-share-square"></i>) at the bottom of Safari.<br>2. Scroll down and tap <strong>"Add to Home Screen"</strong>.<br>3. Tap <strong>Add</strong> — the Bhavya Diagnostics app icon will appear on your home screen!`
        : `<strong>On Android Chrome:</strong><br>1. Tap the <strong>3-dot Menu (⋮)</strong> at the top-right corner of Chrome.<br>2. Tap <strong>"Install app"</strong> or <strong>"Add to Home screen"</strong>.<br>3. Tap <strong>Install</strong> to add Bhavya Diagnostics to your mobile home screen!`;
    }
    document.getElementById("bhavyaInstallModal").classList.add("active");
  };

  // ==========================================================================
  // 5. DOB -> AGE CALCULATOR (YEARS)
  // ==========================================================================
  window.bhavyaCalcAgeFromDob = function (dobStr) {
    if (!dobStr) return "";
    const dob = new Date(dobStr);
    if (isNaN(dob.getTime())) return "";
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const m = today.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
    if (age < 0 || age > 120) return "";
    return age;
  };

  // ==========================================================================
  // 6. ENGLISH-ONLY GPS REVERSE GEOCODER (WITH SECTOR / LOCAL AREA)
  // ==========================================================================
  window.bhavyaReverseGeocodeEnglish = async function (lat, lng) {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&addressdetails=1&accept-language=en`;
    const res = await fetch(url, {
      headers: { "Accept-Language": "en-US,en;q=0.9" }
    });
    const data = await res.json();
    const addr = data.address || {};

    const cleanAscii = (val) => String(val || "").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();

    const localAreaParts = [
      addr.neighbourhood,
      addr.suburb,
      addr.quarter,
      addr.residential,
      addr.city_district,
      addr.road
    ].map(cleanAscii).filter(Boolean);

    const uniqueArea = [...new Set(localAreaParts)].slice(0, 2).join(", ");
    const city = cleanAscii(addr.city || addr.town || addr.village || addr.municipality || "Bahadurgarh");
    const district = cleanAscii(addr.state_district || addr.county || "Jhajjar");
    const state = cleanAscii(addr.state || "Haryana");
    const pincode = String(addr.postcode || "").replace(/\D/g, "").slice(0, 6);

    const houseRoad = [addr.house_number, addr.building, addr.road].map(cleanAscii).filter(Boolean).join(", ");
    const fallbackDisplay = cleanAscii(data.display_name || "");

    return {
      area: uniqueArea || city,
      houseRoad: houseRoad,
      city: city,
      district: district,
      state: state,
      pincode: pincode,
      fullAddress: houseRoad || uniqueArea || fallbackDisplay
    };
  };

  // ==========================================================================
  //
