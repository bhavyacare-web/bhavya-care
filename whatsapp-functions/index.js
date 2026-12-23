const { onDocumentCreated, onDocumentWritten, onDocumentUpdated } = require("firebase-functions/v2/firestore");
const admin = require("firebase-admin");
if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();

const SITE_ORIGIN = "https://www.bhavyadiagnostics.com";
const APP_ICON = SITE_ORIGIN + "/image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg";
const APP_BADGE = SITE_ORIGIN + "/image/badge-icon.png";
const SUPER_ADMIN_EMAILS = new Set([
  "admin@bhavyadiagnostics.com",
  "contact@bhavyadiagnostics.com",
  "diagnosticsbhavya@gmail.com"
]);
const ACTOR_PREFIX = {
  patient: "By Patient",
  staff: "By Staff",
  admin: "By Admin",
  system: "By System"
};
const DEFAULT_ALERT_SETTINGS = {
  enabled: true,
  selfMuteStaff: true,
  actors: { patient: true, staff: true, system: true, admin: false },
  activities: {
    new_booking_online: true, new_booking_walkin_camp: true,
    payment_received: true, sample_collected: true, report_uploaded: true,
    booking_rescheduled: true, booking_cancelled: true,
    vip_request: true, vip_edit_request: true, prescription: true,
    review_rating: true, support_query: true, retest_request: true,
    wallet_withdrawal: true, patient_details_edited: true, whatsapp_incoming: true,
    new_patient_signup: true
  },
  staffRolesEnabled: { booking_staff: true, report_staff: true, phlebo_staff: true, vip_staff: true }
};

function mergeAlertSettings(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    enabled: r.enabled !== false,
    selfMuteStaff: r.selfMuteStaff !== false,
    actors: Object.assign({}, DEFAULT_ALERT_SETTINGS.actors, r.actors || {}),
    activities: Object.assign({}, DEFAULT_ALERT_SETTINGS.activities, r.activities || {}),
    staffRolesEnabled: Object.assign({}, DEFAULT_ALERT_SETTINGS.staffRolesEnabled, r.staffRolesEnabled || {})
  };
}

function normalizeIndianVariants(mobile) {
  const digits = String(mobile || "").replace(/\D/g, "").slice(-10);
  return digits.length === 10 ? [digits, "+91" + digits, "91" + digits] : [];
}

function sanitizeNotificationText(rawText) {
  return String(rawText || "")
    .replace(/\s+by\s+(super\s*admin|admin|booking\s*admin|administrator|staff)\b/gi, "")
    .replace(/\s{2,}/g, " ").trim();
}

function toMs(val) {
  if (!val) return 0;
  if (typeof val.toMillis === "function") return val.toMillis();
  if (typeof val._seconds === "number") return val._seconds * 1000;
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : 0;
}

function countReports(doc) {
  const d = doc || {};
  const arr = Array.isArray(d.report_pdf) ? d.report_pdf.filter(Boolean).length : 0;
  const single = String(d.report_url || "").trim() ? 1 : 0;
  return Math.max(arr, single);
}

function buildRoleDirectory(roleDocs) {
  const byEmail = new Map();
  const byName = new Map();
  for (const em of SUPER_ADMIN_EMAILS) {
    byEmail.set(em, { email: em, role: "super_admin", status: "active", name: "Super Admin" });
  }
  for (const doc of (roleDocs || [])) {
    const d = typeof doc.data === "function" ? (doc.data() || {}) : (doc || {});
    const em = String((doc.id || d.email || "")).toLowerCase().trim();
    if (!em) continue;
    const st = String(d.status || "active").toLowerCase().trim();
    const role = SUPER_ADMIN_EMAILS.has(em) ? "super_admin" : String(d.role || "").toLowerCase().trim();
    const nm = String(d.name || "").trim();
    const rec = { email: em, role: role, status: st, name: nm };
    byEmail.set(em, rec);
    if (nm) byName.set(nm.toLowerCase(), rec);
  }
  return { byEmail, byName };
}

function extractEmailFromText(raw) {
  const m = String(raw || "").toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/);
  return m ? m[0] : "";
}

function resolveActor(hints, dir, fallbackActor) {
  const roleHint = String(hints.role || "").toLowerCase().trim();
  const rawEmail = String(hints.email || "").toLowerCase().trim() || extractEmailFromText(hints.label);
  const rawName = String(hints.name || hints.label || "").trim();
  const cleanName = rawName.replace(/\s*\([^)]*\)/g, "").replace(/\s*\[[^\]]*\]/g, "").trim();

  if (roleHint === "patient" || cleanName.toLowerCase() === "patient") {
    return { actor: "patient", actorEmail: "", actorName: "Patient" };
  }
  if (roleHint === "system") {
    return { actor: "system", actorEmail: "", actorName: "System" };
  }
  if (roleHint === "super_admin") {
    return { actor: "admin", actorEmail: rawEmail, actorName: cleanName || "Super Admin" };
  }
  if (rawEmail && SUPER_ADMIN_EMAILS.has(rawEmail)) {
    return { actor: "admin", actorEmail: rawEmail, actorName: cleanName || "Super Admin" };
  }
  if (rawEmail && dir.byEmail.has(rawEmail)) {
    const rec = dir.byEmail.get(rawEmail);
    return { actor: rec.role === "super_admin" ? "admin" : "staff", actorEmail: rec.email, actorName: rec.name || cleanName || "Staff" };
  }
  if (cleanName && dir.byName.has(cleanName.toLowerCase())) {
    const rec = dir.byName.get(cleanName.toLowerCase());
    return { actor: rec.role === "super_admin" ? "admin" : "staff", actorEmail: rec.email, actorName: rec.name || cleanName };
  }
  if (/^(super\s*admin|admin)$/i.test(cleanName)) {
    return { actor: "admin", actorEmail: rawEmail, actorName: cleanName };
  }
  if (roleHint && roleHint !== "patient") {
    return { actor: "staff", actorEmail: rawEmail, actorName: cleanName || "Staff" };
  }
  return { actor: fallbackActor || "staff", actorEmail: rawEmail, actorName: cleanName || "" };
}

function filterAdminRecipients(tokenDocs, dir, settings, opts) {
  const allowedSet = new Set((opts.roles || ["super_admin"]).map(function (r) { return String(r || "").toLowerCase(); }));
  allowedSet.add("super_admin");
  const actor = opts.actor || "patient";
  const activityKey = opts.activityKey || "";
  const actorEmail = String(opts.actorEmail || "").toLowerCase().trim();

  if (!settings.enabled) return [];
  if (activityKey && settings.activities[activityKey] === false) return [];

  const chosen = new Map();
  for (const doc of (tokenDocs || [])) {
    const d = typeof doc.data === "function" ? (doc.data() || {}) : (doc || {});
    const token = String(d.token || "").trim();
    const tokStatus = String(d.status || "active").toLowerCase().trim();
    if (!token || tokStatus === "inactive") continue;

    const email = String(d.email || "").toLowerCase().trim();
    const rec = email ? dir.byEmail.get(email) : null;
    if (rec && rec.status === "inactive") continue;

    const effRole = SUPER_ADMIN_EMAILS.has(email)
      ? "super_admin"
      : (rec && rec.role ? rec.role : String(d.role || "").toLowerCase().trim());

    if (!allowedSet.has(effRole)) continue;

    if (effRole === "super_admin") {
      if (settings.actors[actor] === false) continue;
    } else {
      if (settings.staffRolesEnabled[effRole] === false) continue;
      if ((actor === "patient" && settings.actors.patient === false) || (actor === "system" && settings.actors.system === false)) continue;
      if (settings.selfMuteStaff && actorEmail && email && email === actorEmail) continue;
    }
    chosen.set(token, doc.ref || null);
  }
  return Array.from(chosen.entries());
}

function formatPrefixedTitle(actor, rawTitle) {
  const prefix = ACTOR_PREFIX[actor] || "By System";
  const clean = String(rawTitle || "Admin Alert").replace(/^By\s+(Patient|Staff|Admin|System)\s*:\s*/i, "").trim();
  return prefix + ": " + clean;
}

async function resolvePatientUidByMobile(rawMobile) {
  const variants = normalizeIndianVariants(rawMobile);
  if (!variants.length) return "";
  try {
    const s1 = await db.collection("patients").where("mobile", "in", variants).limit(1).get();
    if (!s1.empty) return s1.docs[0].id;
    const s2 = await db.collection("patients").where("mobile_number", "in", variants).limit(1).get();
    if (!s2.empty) return s2.docs[0].id;
  } catch (err) { console.warn("UID lookup failed:", err.message); }
  return "";
}

async function sendAdminRolePush(opts) {
  try {
    const actor = opts.actor || "patient";
    const [tokSnap, roleSnap, setSnap] = await Promise.all([
      db.collection("admin_fcm_tokens").get(),
      db.collection("admin_roles").get().catch(function () { return null; }),
      db.collection("settings").doc("admin_alert_settings").get().catch(function () { return null; })
    ]);
    const settings = mergeAlertSettings(setSnap && setSnap.exists ? setSnap.data() : null);
    const dir = buildRoleDirectory(roleSnap ? roleSnap.docs : []);
    const pairs = filterAdminRecipients(tokSnap.docs, dir, settings, opts);
    if (!pairs.length) return null;

    const tokenDocMap = new Map(pairs);
    const tokens = Array.from(tokenDocMap.keys());
    const finalTitle = formatPrefixedTitle(actor, opts.title || "Admin Alert");
    const finalBody = String(opts.body || "New activity in Admin Panel.");
    const url = String(opts.url || "/admin.html");
    const fullUrl = url.startsWith("http") ? url : (SITE_ORIGIN + (url.startsWith("/") ? "" : "/") + url);
    const tag = String(opts.tag || "bhavya-admin");
    const type = String(opts.type || "admin_alert");

    for (let i = 0; i < tokens.length; i += 500) {
      const chunk = tokens.slice(i, i + 500);
      const response = await admin.messaging().sendEachForMulticast({
        tokens: chunk,
        notification: { title: finalTitle, body: finalBody },
        data: { title: finalTitle, body: finalBody, url: url, type: type, tag: tag, audience: "admin", actor: actor },
        webpush: {
          headers: { Urgency: "high" },
          notification: { title: finalTitle, body: finalBody, icon: APP_ICON, badge: APP_BADGE, tag: tag, renotify: true },
          fcmOptions: { link: fullUrl }
        }
      });
      const cleanup = [];
      response.responses.forEach(function (res, idx) {
        if (!res.success && res.error) {
          const code = res.error.code || "";
          if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token") {
            const ref = tokenDocMap.get(chunk[idx]);
            if (ref) cleanup.push(ref.delete().catch(function () {}));
          }
        }
      });
      if (cleanup.length) await Promise.all(cleanup);
    }
  } catch (err) { console.error("Admin role push error:", err); }
  return null;
}

// 1. PATIENT PUSH QUEUE (UNCHANGED CLEAN PATIENT BEHAVIOR)
exports.sendBhavyaPushNotification = onDocumentCreated(
  { document: "push_notifications/{notifId}", region: "asia-south1" },
  async (event) => {
    const snap = event.data;
    if (!snap) return null;
    const data = snap.data() || {};
    const title = sanitizeNotificationText(data.title || "Bhavya Diagnostics") || "Bhavya Diagnostics";
    const body = sanitizeNotificationText(data.body || "You have a new health update.") || "You have a new health update.";
    const rawUrl = String(data.url || "/patient_dashboard/patient_dashboard.html").trim();
    const fullUrl = rawUrl.startsWith("http") ? rawUrl : (SITE_ORIGIN + (rawUrl.startsWith("/") ? "" : "/") + rawUrl);
    const rawImage = String(data.image_url || data.image || "").trim();
    const imageUrl = rawImage.startsWith("http") ? rawImage : "";
    const target = String(data.target || "user").toLowerCase();
    const type = String(data.type || "general");
    const notifTag = type + "-" + event.params.notifId;

    let resolvedUid = String(data.uid || "").trim();
    if (target !== "all" && !resolvedUid && data.mobile) resolvedUid = await resolvePatientUidByMobile(data.mobile);

    const basePatch = {
      title: title, body: body,
      processed_at: admin.firestore.FieldValue.serverTimestamp(),
      sent_at: admin.firestore.FieldValue.serverTimestamp()
    };
    if (resolvedUid && resolvedUid !== String(data.uid || "").trim()) basePatch.uid = resolvedUid;

    const tokenDocMap = new Map();
    try {
      if (target === "all") {
        const allSnap = await db.collection("fcm_tokens").get();
        allSnap.forEach(function (doc) { const t = doc.data() && doc.data().token; if (t) tokenDocMap.set(t, doc.ref); });
      } else {
        if (resolvedUid) {
          const d1 = await db.collection("fcm_tokens").doc(resolvedUid).get();
          if (d1.exists && d1.data().token) tokenDocMap.set(d1.data().token, d1.ref);
          const sUid = await db.collection("fcm_tokens").where("uid", "==", resolvedUid).get();
          sUid.forEach(function (d) { const t = d.data() && d.data().token; if (t) tokenDocMap.set(t, d.ref); });
          const pDoc = await db.collection("patients").doc(resolvedUid).get();
          if (pDoc.exists && pDoc.data().fcm_token) tokenDocMap.set(pDoc.data().fcm_token, null);
        }
        if (data.mobile) {
          const variants = normalizeIndianVariants(data.mobile);
          if (variants.length) {
            const mSnap = await db.collection("fcm_tokens").where("mobile", "in", variants).get();
            mSnap.forEach(function (doc) { const t = doc.data() && doc.data().token; if (t) tokenDocMap.set(t, doc.ref); });
          }
        }
      }
      const tokens = Array.from(tokenDocMap.keys());
      if (!tokens.length) {
        await snap.ref.update(Object.assign({}, basePatch, { status: "no_tokens", sent_count: 0, failed_count: 0 }));
        return null;
      }
      let ok = 0, fail = 0;
      for (let i = 0; i < tokens.length; i += 500) {
        const chunk = tokens.slice(i, i + 500);
        const notifObj = imageUrl ? { title: title, body: body, imageUrl: imageUrl } : { title: title, body: body };
        const webNotif = imageUrl
          ? { title: title, body: body, icon: APP_ICON, badge: APP_BADGE, tag: notifTag, renotify: true, image: imageUrl }
          : { title: title, body: body, icon: APP_ICON, badge: APP_BADGE, tag: notifTag, renotify: true };
        const res = await admin.messaging().sendEachForMulticast({
          tokens: chunk, notification: notifObj,
          data: { title: title, body: body, url: rawUrl, type: type, image_url: imageUrl, tag: notifTag, audience: "patient" },
          webpush: { headers: { Urgency: "high" }, notification: webNotif, fcmOptions: { link: fullUrl } }
        });
        ok += res.successCount; fail += res.failureCount;
        const clean = [];
        res.responses.forEach(function (r, idx) {
          if (!r.success && r.error && (r.error.code === "messaging/registration-token-not-registered" || r.error.code === "messaging/invalid-registration-token")) {
            const ref = tokenDocMap.get(chunk[idx]);
            if (ref) clean.push(ref.delete().catch(function () {}));
          }
        });
        if (clean.length) await Promise.all(clean);
      }
      await snap.ref.update(Object.assign({}, basePatch, { status: "sent", sent_count: ok, failed_count: fail }));
    } catch (err) {
      await snap.ref.update(Object.assign({}, basePatch, { status: "error", error_message: String(err.message || err) }));
    }
    return null;
  }
);

// 2. NEW BOOKING (ONLINE / WALK-IN / CAMP)
exports.onNewBookingAdminPush = onDocumentCreated(
  { document: "bookings/{orderId}", region: "asia-south1" },
  async (event) => {
    const snap = event.data;
    if (!snap) return null;
    const d = snap.data() || {};
    const orderId = String(d.order_id || event.params.orderId);
    const source = String(d.booking_source || "online").toLowerCase().trim();
    const patientName = String(d.patient_name || "Patient").trim();
    const amount = Number(d.final_total || 0);
    const items = Array.isArray(d.cart_items) ? d.cart_items : [];
    const summary = items.map(function (i) { return i.service_name || "Test"; }).slice(0, 2).join(", ");
    const more = items.length > 2 ? (" +" + (items.length - 2) + " more") : "";
    const isHome = String(d.fulfillment || "home").toLowerCase() === "home";
    const modeTxt = source === "camp" ? ("Camp (" + (d.camp_area || "Health Camp") + ")") : (isHome ? "Home Collection" : "Centre Visit");
    const clubTag = d.is_clubbed_visit && d.clubbed_with_order_id ? (" [Clubbed #" + d.clubbed_with_order_id + "]") : "";

    let actorInfo = { actor: "patient", actorEmail: "", actorName: "" };
    if (source === "walkin" || source === "camp") {
      const roleSnap = await db.collection("admin_roles").get().catch(function () { return null; });
      const dir = buildRoleDirectory(roleSnap ? roleSnap.docs : []);
      actorInfo = resolveActor({
        role: d.created_by_role || d.booked_by_role,
        email: d.created_by_email || d.booked_by_email,
        label: d.created_by || d.booked_by || d.confirmed_by || d.updated_by
      }, dir, "staff");
    }
    const roles = (isHome || source === "camp") ? ["super_admin", "booking_staff", "phlebo_staff"] : ["super_admin", "booking_staff"];
    const title = source === "camp" ? ("New Camp Booking (#" + orderId + ")")
      : (source === "walkin" ? ("Walk-in Booking (#" + orderId + ")") : ("New Booking (#" + orderId + ")" + clubTag));
    const url = source === "camp" ? "/admin.html?tab=camp" : (source === "walkin" ? "/admin.html?tab=walkin" : "/admin.html?tab=bookings");
    const body = patientName + " • ₹" + amount + " (" + modeTxt + ")" + (summary ? (" • " + summary + more) : "");

    return sendAdminRolePush({
      roles: roles, actor: actorInfo.actor, actorEmail: actorInfo.actorEmail,
      activityKey: source === "online" ? "new_booking_online" : "new_booking_walkin_camp",
      title: title, body: body, url: url, type: "admin_booking", tag: "booking-" + orderId
    });
  }
);

// 2B. ALL BOOKING UPDATES (PAYMENT, SAMPLE, REPORT, CANCEL, RESCHEDULE, REVIEW, EDIT)
exports.onBookingRescheduledAdminPush = onDocumentUpdated(
  { document: "bookings/{orderId}", region: "asia-south1" },
  async (event) => {
    const before = event.data && event.data.before ? event.data.before.data() : null;
    const after = event.data && event.data.after ? event.data.after.data() : null;
    if (!before || !after) return null;

    const orderId = String(after.order_id || event.params.orderId);
    const patientName = String(after.patient_name || "Patient").trim();
    const source = String(after.booking_source || "online").toLowerCase().trim();
    const bkUrl = source === "camp" ? "/admin.html?tab=camp" : (source === "walkin" ? "/admin.html?tab=walkin" : "/admin.html?tab=bookings");
    const bSt = String(before.status || "").toLowerCase().trim();
    const aSt = String(after.status || "").toLowerCase().trim();
    const bPay = String(before.payment_status || "").toLowerCase().trim();
    const aPay = String(after.payment_status || "").toLowerCase().trim();

    const jobs = [];
    const roleSnap = await db.collection("admin_roles").get().catch(function () { return null; });
    const dir = buildRoleDirectory(roleSnap ? roleSnap.docs : []);

    // A) Payment Received (Cashfree / UPI / Cash)
    if (bPay !== "paid" && aPay === "paid") {
      const isCashfree = String(after.payment_gateway || "").toLowerCase() === "cashfree" || (!before.cf_payment_id && !!after.cf_payment_id);
      const act = isCashfree
        ? { actor: "system", actorEmail: "", actorName: "Cashfree" }
        : resolveActor({ role: after.paid_marked_by_role, email: after.paid_marked_by_email, label: after.paid_marked_by || after.updated_by }, dir, "staff");
      const amt = Number(after.cashfree_paid_inr || after.wa_payment_amount || after.final_total || 0);
      const mode = String(after.cashfree_method || after.payment_method || after.payment_mode || (isCashfree ? "Cashfree" : "UPI/Cash")).trim();
      const byTxt = !isCashfree && act.actorName ? (" • by " + act.actorName) : "";
      jobs.push(sendAdminRolePush({
        roles: ["super_admin", "booking_staff"], actor: act.actor, actorEmail: act.actorEmail,
        activityKey: "payment_received",
        title: "Payment Received ₹" + amt + " (#" + orderId + ")",
        body: patientName + " • Mode: " + mode + byTxt,
        url: bkUrl, type: "admin_payment", tag: "pay-" + orderId
      }));
    }

    // B) Sample Collected
    const sampleAdded = (!before.sample_collected_at && !!after.sample_collected_at) || (bSt !== "sample collected" && aSt === "sample collected");
    if (sampleAdded) {
      const act = resolveActor({
        role: after.sample_marked_by_role,
        email: after.sample_marked_by,
        name: after.sample_marked_by_name,
        label: after.sample_collected_by || after.updated_by
      }, dir, "staff");
      const who = act.actorName || String(after.sample_marked_by_name || after.sample_collected_by || "Staff");
      jobs.push(sendAdminRolePush({
        roles: ["super_admin", "report_staff", "booking_staff"], actor: act.actor, actorEmail: act.actorEmail,
        activityKey: "sample_collected",
        title: "Sample Collected (#" + orderId + ")",
        body: patientName + " • Collected by " + who + ". Ready for report processing.",
        url: bkUrl, type: "admin_sample", tag: "sample-" + orderId
      }));
    }

    // C) Report Uploaded
    const bRep = countReports(before);
    const aRep = countReports(after);
    const reportAdded = (aRep > bRep) || (!before.report_uploaded_at && !!after.report_uploaded_at);
    if (reportAdded && aRep > 0) {
      const act = resolveActor({
        role: after.report_uploaded_by_role,
        name: after.report_uploaded_by_name,
        label: after.report_uploaded_by || after.updated_by
      }, dir, "staff");
      const who = act.actorName || String(after.report_uploaded_by_name || "Lab Staff");
      jobs.push(sendAdminRolePush({
        roles: ["super_admin", "booking_staff"], actor: act.actor, actorEmail: act.actorEmail,
        activityKey: "report_uploaded",
        title: "Report Uploaded (#" + orderId + ")",
        body: patientName + " • " + aRep + " PDF report(s) uploaded by " + who + ".",
        url: bkUrl, type: "admin_report", tag: "report-" + orderId
      }));
    }

    // D) Booking Cancelled
    if (bSt !== "cancelled" && aSt === "cancelled") {
      const rawCanc = String(after.cancelled_by || "").trim();
      const act = (!rawCanc || rawCanc.toLowerCase() === "patient")
        ? { actor: "patient", actorEmail: "", actorName: "Patient" }
        : resolveActor({ role: after.cancelled_by_role, label: rawCanc }, dir, "staff");
      const reason = String(after.cancel_reason || "").trim();
      jobs.push(sendAdminRolePush({
        roles: ["super_admin", "booking_staff", "phlebo_staff"], actor: act.actor, actorEmail: act.actorEmail,
        activityKey: "booking_cancelled",
        title: "Booking Cancelled (#" + orderId + ")",
        body: patientName + (reason ? (" • Reason: " + reason.slice(0, 90)) : " • Order marked Cancelled."),
        url: bkUrl, type: "admin_cancel", tag: "cancel-" + orderId
      }));
    }

    // E) Slot Rescheduled
    const slotChanged = String(before.collection_date || "") !== String(after.collection_date || "") ||
      String(before.collection_time || "") !== String(after.collection_time || "");
    if (slotChanged) {
      const isPat = String(after.rescheduled_by || "").toLowerCase() === "patient";
      const act = isPat
        ? { actor: "patient", actorEmail: "", actorName: "Patient" }
        : resolveActor({ role: after.rescheduled_by_role, label: after.rescheduled_by || after.updated_by }, dir, "staff");
      const newSlot = (String(after.collection_date || "") + " " + String(after.collection_time || "")).trim() || "Updated";
      jobs.push(sendAdminRolePush({
        roles: ["super_admin", "booking_staff", "phlebo_staff"], actor: act.actor, actorEmail: act.actorEmail,
        activityKey: "booking_rescheduled",
        title: "Collection Time Changed (#" + orderId + ")",
        body: patientName + " • New slot: " + newSlot,
        url: bkUrl, type: "admin_reschedule", tag: "resched-" + orderId
      }));
    }

    // F) Review & Rating Submitted
    const bRate = Number(before.rating || 0);
    const aRate = Number(after.rating || 0);
    if (bRate <= 0 && aRate > 0) {
      const fb = String(after.feedback || "").trim().slice(0, 100);
      const lowTag = aRate <= 3 ? " [Low Rating Alert]" : "";
      jobs.push(sendAdminRolePush({
        roles: ["super_admin"], actor: "patient", actorEmail: "",
        activityKey: "review_rating",
        title: "New Review " + aRate + "★ (#" + orderId + ")" + lowTag,
        body: patientName + (fb ? (": " + fb) : " submitted a star rating."),
        url: "/admin.html?tab=support&sub=reviews", type: "admin_review", tag: "review-" + orderId
      }));
    }

    // G) Patient Details Edited
    const bEd = toMs(before.patient_details_edited_at);
    const aEd = toMs(after.patient_details_edited_at);
    if (aEd > 0 && aEd !== bEd) {
      const act = resolveActor({
        role: after.patient_details_edited_by_role,
        label: after.patient_details_edited_by
      }, dir, "staff");
      const note = String(after.patient_details_edit_note || "").trim().slice(0, 90);
      jobs.push(sendAdminRolePush({
        roles: ["super_admin"], actor: act.actor, actorEmail: act.actorEmail,
        activityKey: "patient_details_edited",
        title: "Patient Details Edited (#" + orderId + ")",
        body: patientName + (note ? (" • " + note) : " • Patient details updated."),
        url: bkUrl, type: "admin_edit", tag: "edit-" + orderId
      }));
    }

    if (jobs.length) await Promise.all(jobs);
    return null;
  }
);

// 3. VIP APPLICATION
exports.onNewVipRequestAdminPush = onDocumentWritten(
  { document: "vip_requests/{uid}", region: "asia-south1" },
  async (event) => {
    const afterSnap = event.data && event.data.after;
    const beforeSnap = event.data && event.data.before;
    if (!afterSnap || !afterSnap.exists) return null;
    const after = afterSnap.data() || {};
    const before = (beforeSnap && beforeSnap.exists) ? (beforeSnap.data() || {}) : null;
    if (String(after.status || "").toLowerCase() !== "pending" || (before && String(before.status || "").toLowerCase() === "pending")) return null;
    const name = String(after.patient_name || "Patient").trim();
    const mCount = Number(after.member_count || (Array.isArray(after.members) ? after.members.length : 1) || 1);
    const amount = Number(after.amount_paid || 0);
    const modeTag = after.camp_mode_applied ? (" [CAMP: " + (after.camp_area || "Camp") + "]") : (after.fulfillment_mode === "center_only" ? " [Center Only]" : "");
    return sendAdminRolePush({
      roles: ["super_admin", "vip_staff"], actor: "patient", actorEmail: "",
      activityKey: "vip_request",
      title: "New VIP Application (" + mCount + "M — ₹" + amount + ")" + modeTag,
      body: name + " (" + (after.mobile || "-") + ") applied for " + mCount + "-Member VIP Plan.",
      url: "/admin.html?tab=patients&sub=vip", type: "admin_vip", tag: "vip-" + event.params.uid
    });
  }
);

// 4. VIP EDIT REQUEST
exports.onNewVipEditRequestAdminPush = onDocumentCreated(
  { document: "vip_edit_requests/{reqId}", region: "asia-south1" },
  async (event) => {
    const snap = event.data;
    if (!snap) return null;
    const d = snap.data() || {};
    const oldName = String(d.old_name || "VIP Member").trim();
    const newName = String(d.new_name || oldName).trim();
    return sendAdminRolePush({
      roles: ["super_admin", "vip_staff"], actor: "patient", actorEmail: "",
      activityKey: "vip_edit_request",
      title: "VIP Member Edit Request",
      body: oldName + " → " + newName + " (" + (d.mobile || "-") + "). Review in Patients & VIP tab.",
      url: "/admin.html?tab=patients&sub=vipedits", type: "admin_vip_edit", tag: "vip-edit-" + event.params.reqId
    });
  }
);

// 5. RE-TEST REQUEST
exports.onNewRetestRequestAdminPush = onDocumentCreated(
  { document: "retest_requests/{docId}", region: "asia-south1" },
  async (event) => {
    const snap = event.data;
    if (!snap) return null;
    const d = snap.data() || {};
    const orderId = String(d.order_id || "-");
    return sendAdminRolePush({
      roles: ["super_admin", "booking_staff", "report_staff"], actor: "patient", actorEmail: "",
      activityKey: "retest_request",
      title: "Re-test Request (#" + orderId + ")",
      body: String(d.patient_name || "Patient").trim() + " requested re-test for " + String(d.test_name || "Test").trim() + ".",
      url: "/admin.html?tab=retests", type: "admin_retest", tag: "retest-" + event.params.docId
    });
  }
);

// 6. PRESCRIPTION UPLOADED
exports.onNewPrescriptionAdminPush = onDocumentCreated(
  { document: "prescriptions/{docId}", region: "asia-south1" },
  async (event) => {
    const snap = event.data;
    if (!snap) return null;
    const d = snap.data() || {};
    const name = String(d.patient_name || d.user_id || "Guest Patient").trim();
    const mob = String(d.mobile || d.mobile_number || "-").trim();
    return sendAdminRolePush({
      roles: ["super_admin", "booking_staff"], actor: "patient", actorEmail: "",
      activityKey: "prescription",
      title: "New Prescription Uploaded",
      body: name + " (" + mob + ") uploaded a prescription. Check Prescriptions tab.",
      url: "/admin.html?tab=support&sub=rx", type: "admin_rx", tag: "rx-" + event.params.docId
    });
  }
);

// 7. SUPPORT TICKET
exports.onNewSupportQueryAdminPush = onDocumentCreated(
  { document: "support_queries/{docId}", region: "asia-south1" },
  async (event) => {
    const snap = event.data;
    if (!snap) return null;
    const d = snap.data() || {};
    const name = String(d.name || "Patient").trim();
    const issue = String(d.issue_type || "Support Query").trim();
    return sendAdminRolePush({
      roles: ["super_admin", "booking_staff"], actor: "patient", actorEmail: "",
      activityKey: "support_query",
      title: "New Support Ticket: " + issue,
      body: name + " (" + (d.mobile || "-") + "): " + String(d.message || "").slice(0, 90),
      url: "/admin.html?tab=support&sub=tickets", type: "admin_support", tag: "ticket-" + event.params.docId
    });
  }
);

// 8. NEW: WALLET WITHDRAWAL / PAYOUT REQUEST (SUPER ADMIN ONLY)
exports.onNewPayoutRequestAdminPush = onDocumentCreated(
  { document: "payout_requests/{docId}", region: "asia-south1" },
  async (event) => {
    const snap = event.data;
    if (!snap) return null;
    const d = snap.data() || {};
    const name = String(d.patient_name || d.name || d.account_holder_name || "Patient").trim();
    const amt = Number(d.amount || d.requested_amount || 0);
    return sendAdminRolePush({
      roles: ["super_admin"], actor: "patient", actorEmail: "",
      activityKey: "wallet_withdrawal",
      title: "Wallet Withdrawal Request (₹" + amt + ")",
      body: name + " (" + (d.mobile || "-") + ") requested a wallet payout.",
      url: "/admin.html?tab=withdrawals&sub=payouts", type: "admin_payout", tag: "payout-" + event.params.docId
    });
  }
);

// 9. NEW PATIENT REGISTRATION ONLY (FIRESTORE CREATE; NEVER ON LOGIN OR UPDATES)
function firstNonEmptyText(vals, fallback) {
  for (let i = 0; i < vals.length; i++) {
    const s = String(vals[i] == null ? "" : vals[i]).trim();
    if (s) return s;
  }
  return fallback;
}

exports.onNewPatientAdminPush = onDocumentCreated(
  { document: "patients/{uid}", region: "asia-south1" },
  async (event) => {
    const snap = event.data;
    if (!snap) return null;
    const d = snap.data() ? snap.data() : {};
    const name = firstNonEmptyText([d.name, d.patient_name], "New Patient");
    const mob = firstNonEmptyText([d.mobile, d.mobile_number], "");
    const loc = firstNonEmptyText([d.area, d.city_village, d.city], "");
    const email = firstNonEmptyText([d.email], "");
    const contact = mob ? mob : email;
    const who = contact ? (name + " (" + contact + ")") : name;
    const body = who + (loc ? (" • " + loc) : "") + " registered a new account.";
    return sendAdminRolePush({
      roles: ["super_admin"],
      actor: "patient",
      actorEmail: "",
      activityKey: "new_patient_signup",
      title: "New Patient Registered",
      body: body,
      url: "/admin.html?tab=patients&sub=allpatients",
      type: "admin_new_patient",
      tag: "new-patient-" + event.params.uid
    });
  }
);

exports.__test = { mergeAlertSettings, buildRoleDirectory, resolveActor, filterAdminRecipients, formatPrefixedTitle };
