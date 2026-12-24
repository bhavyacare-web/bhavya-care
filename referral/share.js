const firebaseConfig = {
            apiKey: "AIzaSyC2nYH22wkYDhh-BWfHvkT-bQvdKLCxask",
            authDomain: "bhavya-care.firebaseapp.com",
            projectId: "bhavya-care",
            storageBucket: "bhavya-care.firebasestorage.app",
            messagingSenderId: "979254809111",
            appId: "1:979254809111:web:0181e0c97277a5d0d9c252",
            measurementId: "G-G82G4VWGGT"
        };
if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

const WALLET_OPS_URL = "https://asia-south1-bhavya-care.cloudfunctions.net/walletOps";
let shareState = {
  code: "",
  ownerName: "Member",
  inviteUrl: "",
  withdrawApproved: false
};

function showShareToast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.innerText = msg;
  t.style.display = "block";
  clearTimeout(window.__bhvShareToastTimer);
  window.__bhvShareToastTimer = setTimeout(() => { t.style.display = "none"; }, 3000);
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function renderBrandedQrPoster(code, ownerName, inviteUrl) {
  const canvas = document.getElementById("qrPosterCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0b2545");
  bg.addColorStop(0.55, "#0f4c81");
  bg.addColorStop(1, "#0f766e");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.beginPath(); ctx.arc(980, 120, 210, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(90, 1240, 240, 0, Math.PI * 2); ctx.fill();

  ctx.textAlign = "center";
  ctx.fillStyle = "#fde047";
  ctx.font = "800 28px Inter, Arial, sans-serif";
  ctx.fillText("NABL ACCREDITED PARTNER LABS  •  BAHADURGARH", W / 2, 92);

  ctx.fillStyle = "#ffffff";
  ctx.font = "900 62px Inter, Arial, sans-serif";
  ctx.fillText("BHAVYA DIAGNOSTICS", W / 2, 168);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "600 28px Inter, Arial, sans-serif";
  ctx.fillText("Accurate Blood Tests  •  Transparent Pricing  •  Home Collection", W / 2, 218);

  drawRoundedRect(ctx, 90, 268, W - 180, 772, 42);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.fillStyle = "#0f172a";
  ctx.font = "900 40px Inter, Arial, sans-serif";
  ctx.fillText("SCAN TO BOOK LAB TESTS", W / 2, 344);

  ctx.fillStyle = "#0f766e";
  ctx.font = "700 26px Inter, Arial, sans-serif";
  ctx.fillText("Instant Online Booking  •  Digital Reports on WhatsApp", W / 2, 390);

  const qr = window.qrcode(0, "M");
  qr.addData(inviteUrl);
  qr.make();
  const count = qr.getModuleCount();
  const qrBoxSize = 440;
  const qrX = Math.round((W - qrBoxSize) / 2);
  const qrY = 432;

  drawRoundedRect(ctx, qrX - 24, qrY - 24, qrBoxSize + 48, qrBoxSize + 48, 28);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#cbd5e1";
  ctx.stroke();

  const cell = qrBoxSize / count;
  ctx.fillStyle = "#0f172a";
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect(Math.floor(qrX + c * cell), Math.floor(qrY + r * cell), Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  const safeName = String(ownerName || "Bhavya Member").trim().slice(0, 32);
  drawRoundedRect(ctx, 180, 926, W - 360, 78, 20);
  ctx.fillStyle = "#eff6ff";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#93c5fd";
  ctx.stroke();

  ctx.fillStyle = "#1e3a8a";
  ctx.font = "800 28px Inter, Arial, sans-serif";
  ctx.fillText("Invited By: " + safeName + "  |  ID: " + code, W / 2, 975);

  ctx.fillStyle = "#ffffff";
  ctx.font = "800 32px Inter, Arial, sans-serif";
  ctx.fillText("Point Phone Camera or Google Lens to Scan", W / 2, 1118);

  ctx.fillStyle = "#a7f3d0";
  ctx.font = "800 34px Inter, Arial, sans-serif";
  ctx.fillText("Helpline: 89501 12467   •   bhavyadiagnostics.com", W / 2, 1184);

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 24px Inter, Arial, sans-serif";
  ctx.fillText("Main Jhajjar Road, Opp. Narendra Farm, Bahadurgarh, Haryana", W / 2, 1242);

  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = "600 22px Inter, Arial, sans-serif";
  const bonusAmt = shareState.withdrawApproved ? 200 : 100;
  const qrTag = shareState.withdrawApproved ? "Official Verified Partner QR" : "Official Verified Booking QR";
  ctx.fillText(qrTag + " • ₹" + bonusAmt + " Welcome Wallet Bonus for New Logins", W / 2, 1296);
}

window.downloadQrPosterPng = function () {
  const canvas = document.getElementById("qrPosterCanvas");
  if (!canvas || !shareState.code) return;
  const link = document.createElement("a");
  link.download = "Bhavya-Diagnostics-QR-" + shareState.code + ".png";
  link.href = canvas.toDataURL("image/png");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  showShareToast("QR Poster PNG downloaded!");
};

window.copyInviteLink = async function () {
  if (!shareState.inviteUrl) return;
  try {
    await navigator.clipboard.writeText(shareState.inviteUrl);
    showShareToast("Invite link copied!");
  } catch {
    prompt("Copy your invite link:", shareState.inviteUrl);
  }
};

window.shareQrPosterInvite = async function () {
  const canvas = document.getElementById("qrPosterCanvas");
  if (!canvas || !shareState.inviteUrl) return;
  const shareText =
    "Book trusted NABL lab tests & full body health packages with Bhavya Diagnostics, Bahadurgarh (Home Collection available).\n\n" +
    "Tap the invite link below to login & get ₹" + (shareState.withdrawApproved ? 200 : 100) + " Welcome Bonus on your first login:\n" +
    shareState.inviteUrl;

  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob && navigator.canShare) {
      const file = new File([blob], "Bhavya-QR-" + shareState.code + ".png", { type: "image/png" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: "Bhavya Diagnostics — Book Lab Tests",
          text: shareText,
          files: [file]
        });
        return;
      }
    }
    if (navigator.share) {
      await navigator.share({
        title: "Bhavya Diagnostics — Book Lab Tests",
        text: shareText,
        url: shareState.inviteUrl
      });
      return;
    }
  } catch (err) {
    if (err && err.name === "AbortError") return;
  }

  window.open("https://wa.me/?text=" + encodeURIComponent(shareText), "_blank", "noopener,noreferrer");
};

async function initSharePage(user) {
  try {
    const token = await user.getIdToken(true);
    const res = await fetch(WALLET_OPS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token
      },
      body: JSON.stringify({ action: "get_or_create_referral_code" }),
      cache: "no-store"
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.message || data.error || "Could not load referral profile.");
    }

    shareState.code = data.code;
    shareState.ownerName = data.ownerName || "Member";
    shareState.inviteUrl = "https://bhavyadiagnostics.com/r/?c=" + encodeURIComponent(data.code);
    shareState.withdrawApproved = data.withdrawApproved === true;

    document.getElementById("uiRefCode").innerText = data.code;
    document.getElementById("uiWithdrawable").innerText = "₹" + Number(data.withdrawableBalance || 0).toLocaleString("en-IN");
    document.getElementById("uiNonWithdrawable").innerText = "₹" + Number(data.nonWithdrawableBalance || 0).toLocaleString("en-IN");
    document.getElementById("uiTotalWallet").innerText = "₹" + Number(data.totalWallet || 0).toLocaleString("en-IN");
    document.getElementById("uiRefCount").innerText = String(Number(data.referredCount || 0));
    document.getElementById("uiTotalEarned").innerText = "₹" + Number(data.totalEarned || 0).toLocaleString("en-IN");

    const badge = document.getElementById("uiWithdrawBadge");
    if (shareState.withdrawApproved) {
      badge.className = "status-pill pill-ok";
      badge.innerHTML = '<i class="fas fa-check-circle"></i> Withdrawal Approved';
    } else {
      badge.className = "status-pill pill-lock";
      badge.innerHTML = '<i class="fas fa-wallet"></i> Booking-Only Wallet';
    }

    renderBrandedQrPoster(shareState.code, shareState.ownerName, shareState.inviteUrl);
    document.getElementById("loaderBox").style.display = "none";
    document.getElementById("mainContent").style.display = "block";
  } catch (err) {
    document.getElementById("loaderBox").innerHTML =
      '<div style="color:#b91c1c; font-weight:700; font-size:14px;">' + (err.message || "Unable to load QR Poster.") + '</div>' +
      '<p style="font-size:12.5px; color:#64748b;">Please login from Patient Dashboard first and try again.</p>' +
      '<a href="../patient_dashboard/patient_dashboard.html" class="back-link" style="margin-top:8px;">Go to Dashboard</a>';
  }
}

firebase.auth().onAuthStateChanged((user) => {
  if (!user) {
    window.location.replace("../patient_dashboard/patient_dashboard.html");
    return;
  }
  initSharePage(user);
});
