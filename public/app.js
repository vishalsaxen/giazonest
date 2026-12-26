import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  sendPasswordResetEmail, EmailAuthProvider, reauthenticateWithCredential, updatePassword
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, getDocs, addDoc, updateDoc, deleteDoc, writeBatch, doc, serverTimestamp, query, where
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, SUPER_ADMIN_EMAIL } from "./firebase-config.js?v=dev";
import "./formats.js?v=dev";
import { PINS, EXAMPLE_SELLERS, EXAMPLE_BUYERS } from "./pincodes.js?v=dev";
import { CATEGORIES, subsOf, typesOf } from "./categories.js?v=dev";
import { checkContact, publicSeller, sellerListing } from "./contacts.js?v=dev";
import { checkKyc, readKyc, fillKyc, wireKycSkips } from "./kyc.js?v=dev";
import { sellingPrice, rupees, itemWord, fieldsFor, reviewOf } from "./product-fields.js?v=dev";
import { fillStates, autofillFromPin, stateFromPin, lookupPin } from "./places.js?v=dev";
import { ratingOf, ratingText, starString } from "./ratings.js?v=dev";
import { partnerRows, partnerStats, wirePartnerReview } from "./partner-review.js?v=dev";
import { pinLocation } from "./location-map.js?v=dev";
import { shareControls, wireShare } from "./share-link.js?v=dev";
import { openFlipbook } from "./flipbook.js?v=dev";
import { swapPrice, DEALS } from "./eswap-view.js?v=dev";

const $ = (s) => document.querySelector(s);
const ADMIN = SUPER_ADMIN_EMAIL.toLowerCase();

if (firebaseConfig.apiKey.startsWith("PASTE")) {
  $("#setup-dialog").hidden = false;
  throw new Error("Fill in public/firebase-config.js");
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- Helpers
const show = (el, text, kind) => { el.textContent = text; el.className = "msg " + (kind || ""); el.hidden = false; };
const RULES = [
  ["At least 8 characters", (p) => p.length >= 8],
  ["One uppercase letter", (p) => /[A-Z]/.test(p)],
  ["One number", (p) => /\d/.test(p)],
  ["One symbol", (p) => /[^A-Za-z0-9]/.test(p)]
];
const strong = (p) => RULES.every(([, f]) => f(p));
document.querySelectorAll(".rules").forEach((ul) => {
  ul.innerHTML = RULES.map(([t]) => `<li>${t}</li>`).join("");
  const input = document.getElementById(ul.dataset.for);
  input.addEventListener("input", () =>
    [...ul.children].forEach((li, i) => li.classList.toggle("met", RULES[i][1](input.value))));
});
const authError = (e) => ({
  "auth/invalid-credential": "That email and password don't match. Check them or reset your password.",
  "auth/wrong-password": "That password is wrong.",
  "auth/invalid-email": "That email doesn't look right. Check for typos.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes or reset your password.",
  "auth/network-request-failed": "Can't reach the server. Check your connection and try again.",
  "auth/requires-recent-login": "For security, sign out and sign in again, then change your password."
}[e.code] || e.message);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- Login, reset
const steps = ["step-signin", "step-forgot"];
const step = (id) => steps.forEach((s) => (document.getElementById(s).hidden = s !== id));
$("#go-forgot").onclick = () => { $("#fg-email").value = $("#si-email").value; step("step-forgot"); };
document.querySelectorAll(".back").forEach((b) => (b.onclick = () => step("step-signin")));
$("#si-show").onchange = (e) => ($("#si-pass").type = e.target.checked ? "text" : "password");

$("#signin-form").onsubmit = async (e) => {
  e.preventDefault();
  const email = $("#si-email").value.trim().toLowerCase(), pw = $("#si-pass").value, m = $("#si-msg");
  if (!email || !pw) return show(m, "Enter your email and password.", "bad");
  if (email !== ADMIN) return show(m, "Only the super admin account can sign in here.", "bad");
  try { await signInWithEmailAndPassword(auth, email, pw); $("#si-pass").value = ""; m.hidden = true; }
  catch (err) { show(m, authError(err), "bad"); }
};

$("#forgot-form").onsubmit = async (e) => {
  e.preventDefault();
  const email = $("#fg-email").value.trim().toLowerCase(), m = $("#fg-msg");
  if (email !== ADMIN) return show(m, "Only the super admin email can reset this password.", "bad");
  try {
    await sendPasswordResetEmail(auth, email);
    step("step-signin");
    show($("#si-msg"), `Reset link sent to ${email}. Open it, choose a new password, then sign in.`, "ok");
  } catch (err) { show(m, authError(err), "bad"); }
};

// ---------- Change password
const dlg = $("#change-dialog");
const closeChange = () => { dlg.hidden = true; $("#change-form").reset(); $("#cp-msg").hidden = true;
  document.querySelectorAll("#change-form .rules li").forEach((li) => li.classList.remove("met")); };
$("#open-change").onclick = () => { dlg.hidden = false; $("#cp-current").focus(); };
$("#cp-cancel").onclick = closeChange;
dlg.addEventListener("keydown", (e) => { if (e.key === "Escape") closeChange(); });
$("#change-form").onsubmit = async (e) => {
  e.preventDefault();
  const m = $("#cp-msg"), cur = $("#cp-current").value, nw = $("#cp-new").value;
  if (!strong(nw)) return show(m, "The new password doesn't meet every rule above.", "bad");
  if (nw === cur) return show(m, "Choose a password different from the current one.", "bad");
  if (nw !== $("#cp-confirm").value) return show(m, "The two passwords don't match.", "bad");
  try {
    const user = auth.currentUser;
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, cur));
    await updatePassword(user, nw);
    show(m, "Password updated.", "ok");
    setTimeout(closeChange, 1200);
  } catch (err) {
    show(m, err.code === "auth/invalid-credential" || err.code === "auth/wrong-password" ? "Your current password is wrong." : authError(err), "bad");
  }
};

$("#sign-out").onclick = () => signOut(auth);

// ---------- Sellers and buyers
// No location until the admin types a pin code or uses GPS; until then every record shows.
let sellers = [], buyers = [], products = [], reviews = [], partners = [], brochures = [], swaps = [], current = { origin: null, label: "", pin: "" };
const RADIUS = 50; // km counted as "near"
const chip = { "Verified": "ok", "Active": "ok", "Pending KYC": "warn", "New": "warn", "Suspended": "bad", "Flagged": "bad", "KYC Rejected": "bad" };
const km = (a, b) => {
  if (!a || !b || b.lat == null) return Infinity;
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};
const fmt = (d) => d === Infinity ? "distance unknown" : d < 1 ? "< 1 km" : `${Math.round(d).toLocaleString("en-IN")} km`;
const stat = (n, t) => `<div class="stat"><b>${n.toLocaleString("en-IN")}</b><span>${t}</span></div>`;

async function load() {
  $("#data-note").textContent = "Loading sellers and buyers…";
  try {
    const [s, b, p, v, pa, eb] = await Promise.all([getDocs(collection(db, "sellers")), getDocs(collection(db, "buyers")), getDocs(collection(db, "products")),
      getDocs(collection(db, "reviews")).catch(() => null), getDocs(collection(db, "partners")).catch(() => null),
      getDocs(collection(db, "brochures")).catch(() => null)]);
    const sw = await getDocs(collection(db, "swaps")).catch(() => null);
    swaps = sw ? sw.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
    sellers = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    buyers = b.docs.map((d) => ({ id: d.id, ...d.data() }));
    products = p.docs.map((d) => ({ id: d.id, ...d.data() }));
    reviews = v ? v.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
    partners = pa ? pa.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
    brochures = eb ? eb.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
    const hasExamples = [...sellers, ...buyers].some((r) => r.example);
    $("#seed-btn").hidden = !(hasExamples || sellers.length + buyers.length === 0);
    $("#seed-btn").textContent = hasExamples ? "Refresh example data" : "Load example data";
    $("#data-note").textContent = sellers.length + buyers.length
      ? `${sellers.length} sellers and ${buyers.length} buyers in the database.`
      : "The database is empty. Add a seller, or load the example data.";
    render();
    fillPlaces();
  } catch (err) {
    $("#data-note").textContent = `Couldn't load data: ${err.message}. Check firestore.rules and the super admin email.`;
    return;
  }
  // Show the lists first, so a failed shop sync can't hide the whole directory.
  try {
    await syncPublic();
    render();
  } catch (err) {
    $("#data-note").textContent += ` Couldn't update the shop listings: ${err.message}. Publish the latest firestore.rules.`;
  }
}

// Writes in batches of up to 400, since one Firestore batch holds at most 500 writes.
async function commitAll(ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    ops.slice(i, i + 400).forEach((op) => op(batch));
    await batch.commit();
  }
}

// Signed-in shoppers see the publicSellers collection (Verified sellers, without KYC details).
// Guests window-shopping see sellerListings: the same sellers without contact details.
// Both show only products marked live: approved products of Verified sellers.
async function syncPublic() {
  const stable = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  const ops = [], verified = new Set(sellers.filter((r) => r.status === "Verified").map((r) => r.id));
  for (const [name, shape] of [["publicSellers", publicSeller], ["sellerListings", sellerListing]]) {
    const pub = await getDocs(collection(db, name));
    const have = new Map(pub.docs.map((d) => [d.id, stable(d.data())]));
    for (const r of sellers) {
      if (!verified.has(r.id)) continue;
      // A seller's first shop is listed under their uid; any more shops under uid~shopId,
      // each with its own name, category and address, and the seller's owner name.
      for (const [id, s] of shopsOf(r)) {
        const data = shape(s);
        if (have.get(id) !== stable(data)) ops.push((b) => b.set(doc(db, name, id), data));
        have.delete(id);
      }
    }
    for (const id of have.keys()) ops.push((b) => b.delete(doc(db, name, id)));
  }
  for (const p of products) {
    const live = verified.has(p.sellerId) && reviewOf(p) === "Approved";
    if (p.live !== live) { ops.push((b) => b.update(doc(db, "products", p.id), { live })); p.live = live; }
  }
  // e-Brochures are live like products: approved, and their seller verified.
  for (const x of brochures) {
    const live = verified.has(x.sellerId) && x.review === "Approved";
    if (x.live !== live) { ops.push((b) => b.update(doc(db, "brochures", x.id), { live })); x.live = live; }
  }
  await commitAll(ops);
}

// [listing id, shop record] for each of a seller's shops: shop 1 is the seller record itself.
const shopsOf = (r) => [[r.id, r], ...(r.shops || []).map((x) => [`${r.id}~${x.id}`, { ...x, owner: r.owner }])];
const moreShops = (r) => r.shops?.length ? ` · ${r.shops.length} more shop${r.shops.length === 1 ? "" : "s"}: ${r.shops.map((x) => esc(`${x.name} (${x.category})`)).join(", ")}` : "";
const fieldLabel = (p, key) => fieldsFor(p.category, p.subCategory).find((f) => f.key === key)?.label || key;
const countProducts = (sellerId) => products.filter((p) => p.sellerId === sellerId).length;

function render() {
  const { origin, label, pin } = current;
  const anywhere = !origin && !pin;
  $("#where").hidden = anywhere;
  $("#cur-pin").textContent = pin || "GPS";
  $("#cur-place").textContent = label;
  const byName = (a, b) => String(a.r.name).localeCompare(String(b.r.name));
  const s = sellers.map((r) => ({ r, d: km(origin, r) })).sort((a, b) => a.d - b.d || byName(a, b));
  const b = buyers.map((r) => ({ r, d: km(origin, r) })).sort((a, b) => a.d - b.d || byName(a, b));
  const near = (x) => anywhere || x.d <= RADIUS || x.r.pin === pin;
  const sNear = s.filter(near), bNear = b.filter(near);
  const scope = anywhere ? "in total" : `within ${RADIUS} km`;
  $("#sellers-count").textContent = sNear.length;
  $("#buyers-count").textContent = bNear.length;
  $("#seller-stats").innerHTML = stat(sNear.length, scope) + stat(sNear.filter((x) => x.r.status === "Verified").length, "verified") + stat(sNear.filter((x) => x.r.status !== "Verified").length, "need review");
  $("#buyer-stats").innerHTML = stat(bNear.length, scope) + stat(bNear.reduce((n, x) => n + (x.r.orders || 0), 0), "orders placed") + stat(bNear.filter((x) => x.r.status === "New").length, "new");
  const list = (all, few, html) => few.length ? few.map(html).join("")
    : anywhere ? `<li class="empty" style="display:block">None yet.</li>`
    : `<li class="empty" style="display:block">None within ${RADIUS} km.${all[0] && all[0].d !== Infinity ? ` The nearest is ${esc(all[0].r.name)}, ${fmt(all[0].d)} away.` : ""}</li>`;
  const dist = (d) => anywhere ? "" : fmt(d);
  const rated = (id) => { const x = ratingOf(reviews, id); return x.n ? ` · ${ratingText(x)}` : ""; };
  $("#sellers-list").innerHTML = list(s, sNear, ({ r, d }) =>
    `<li class="pick"><input type="checkbox" class="pick-box" data-pick="${esc(r.id)}" aria-label="Select ${esc(r.name)}"${sellerPicks.picked.has(r.id) ? " checked" : ""}><button type="button" class="name link-name" data-seller="${esc(r.id)}">${esc(r.name)}</button><span class="chip ${chip[r.status] || "warn"}">${esc(r.status)}</span><span class="meta">${esc(r.category)}${r.subCategory ? " › " + esc(r.subCategory) : ""}${r.type ? " › " + esc(r.type) : ""} · ${placeOf(r)}${moreShops(r)}${countProducts(r.id) ? ` · ${countProducts(r.id)} products` : ""}${rated(r.id)}${r.ownerUid ? " · signed up" : ""}${viaPartner(r)}</span><span class="dist">${dist(d)}</span><span class="row-actions"><button type="button" class="btn ghost small kyc-btn" data-seller="${esc(r.id)}">Review KYC</button></span></li>`);
  sellerPicks.sync(sNear.map((x) => x.r.id));
  $("#buyers-list").innerHTML = list(b, bNear, ({ r, d }) =>
    `<li class="pick"><input type="checkbox" class="pick-box" data-pick="${esc(r.id)}" aria-label="Select ${esc(r.name)}"${buyerPicks.picked.has(r.id) ? " checked" : ""}><span class="name">${esc(r.name)}</span><span class="chip ${chip[r.status] || "warn"}">${esc(r.status)}</span><span class="meta">${r.orders || 0} orders · Pin ${esc(r.pin || "not set")}${r.phone ? " · " + esc(r.phone) : ""}</span><span class="dist">${dist(d)}</span></li>`);
  buyerPicks.sync(bNear.map((x) => x.r.id));
  renderKycList();
  renderPartners();
  renderProductReview();
  renderBrochures();
  renderSwaps();
}

// " · via partner VIS-1234-051026, ₹20 off fee" for sellers a partner enrolled.
const viaPartner = (r) => r.partnerId ? ` · via partner ${esc(r.partnerId)}${r.feeDiscount ? `, ₹${r.feeDiscount} off fee` : ""}` : "";

// "New Delhi, Delhi · Pin 110001", with the state guessed from the pin when it isn't saved.
const stateOf = (r) => r.state || stateFromPin(r.pin) || "";
const placeOf = (r) => [r.city, stateOf(r)].filter(Boolean).map(esc).join(", ") + `${r.city || stateOf(r) ? " · " : ""}Pin ${esc(r.pin || "not set")}`;

// ---------- Partners KYC
const partnerSellers = (uid) => sellers.filter((r) => r.partnerUid === uid);
function renderPartners() {
  $("#partner-pending-count").textContent = partners.filter((p) => p.status === "Pending KYC").length;
  $("#partners-count").textContent = partners.length;
  $("#partner-stats").innerHTML = partnerStats(partners, sellers.filter((r) => r.partnerUid).length);
  $("#partners-list").innerHTML = partnerRows(partners, partnerSellers, "No partners yet. Partners sign up on the Partners page.");
}
const partnerReview = wirePartnerReview({ db, auth, partners: () => partners, sellersOf: partnerSellers, onSaved: () => load() });
$("#partners-list").addEventListener("click", (e) => {
  const id = e.target.closest("[data-partner]")?.dataset.partner;
  if (id) partnerReview.open(id);
});

// ---------- Product review: approve or reject new and edited products
const reviewChip = { Approved: ["ok", "Approved"], Pending: ["warn", "KYC Pending"], Rejected: ["bad", "Not approved"] };
const productChip = (p) => { const [k, t] = reviewChip[reviewOf(p)] || reviewChip.Pending; return `<span class="chip ${k}">${t}</span>`; };
function renderProductReview() {
  const byId = new Map(sellers.map((r) => [r.id, r]));
  const waiting = products.filter((p) => reviewOf(p) === "Pending")
    .sort((a, b) => (a.updatedAt?.seconds || 0) - (b.updatedAt?.seconds || 0));
  $("#product-pending-count").textContent = waiting.length;
  $("#pr-count").textContent = waiting.length;
  $("#pr-list").innerHTML = waiting.length ? waiting.map((p) => {
    const s = byId.get(p.sellerId) || {};
    // A product of a seller's second, third... shop shows that shop's current name.
    const shopName = p.shopId ? (s.shops || []).find((x) => x.id === p.shopId)?.name : s.name;
    return `<li class="product" data-review="${esc(p.id)}">
      ${p.thumb ? `<img src="${p.thumb}" alt="" class="product-thumb">` : `<div class="product-thumb empty-thumb">No photo</div>`}
      <div class="product-main">
        <span class="name">${esc(p.name)}</span>
        <span class="meta">Seller: ${esc(shopName || p.sellerName || "Unknown")} <span class="chip ${chip[s.status] || "warn"}">${esc(s.status || "No shop")}</span></span>
        <span class="price">${rupees(sellingPrice(p))}${p.discount ? ` <s>${rupees(p.price)}</s> <span class="off">${rupees(p.discount)} off</span>` : ""}</span>
        <span class="meta">${esc(p.subCategory || "")}${p.type ? " › " + esc(p.type) : ""} · ${p.stock} ${itemWord(p.category, p.subCategory)}s · ${p.photoCount || 0} photos${p.updatedAt?.toDate ? ` · saved ${p.updatedAt.toDate().toLocaleString("en-IN")}` : ""}</span>
        ${p.description ? `<span class="meta">${esc(p.description)}</span>` : ""}
        ${Object.keys(p.details || {}).length ? `<span class="meta">${Object.entries(p.details).map(([k, v]) => `${esc(fieldLabel(p, k))}: ${esc(v)}`).join(" · ")}</span>` : ""}
        <ul class="photo-grid" data-photos="${esc(p.id)}" hidden></ul>
        <input type="text" maxlength="300" class="pr-note" placeholder="Reason, if you don't approve it" aria-label="Reason for ${esc(p.name)}">
        <span class="msg" hidden></span>
      </div>
      <div class="product-actions">
        ${p.photoCount ? `<button type="button" class="btn ghost small" data-pr="photos">Photos</button>` : ""}
        <button type="button" class="btn small" data-pr="approve">Approve</button>
        <button type="button" class="btn ghost small danger" data-pr="reject">Reject</button>
      </div>
    </li>`;
  }).join("") : `<li class="empty">Nothing waiting. New or edited products from sellers show up here.</li>`;
}
$("#pr-list").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-pr]"), li = e.target.closest("[data-review]");
  if (!btn || !li) return;
  const p = products.find((x) => x.id === li.dataset.review), m = li.querySelector(".msg");
  if (!p) return;
  if (btn.dataset.pr === "photos") {
    const ul = li.querySelector("[data-photos]");
    if (!ul.hidden) { ul.hidden = true; return; }
    try {
      const snap = await getDocs(query(collection(db, "productImages"), where("productId", "==", p.id)));
      ul.innerHTML = snap.docs.map((d) => d.data()).sort((a, b) => a.n - b.n)
        .map((x, i) => `<li><img src="${x.data}" alt="Photo ${i + 1} of ${esc(p.name)}"></li>`).join("");
      ul.hidden = false;
    } catch (err) { show(m, `Couldn't load photos: ${err.message}`, "bad"); }
    return;
  }
  const approve = btn.dataset.pr === "approve", note = li.querySelector(".pr-note").value.trim();
  if (!approve && !note) return show(m, "Write a reason so the seller knows what to fix.", "bad");
  li.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try {
    const seller = sellers.find((r) => r.id === p.sellerId);
    await updateDoc(doc(db, "products", p.id), {
      review: approve ? "Approved" : "Rejected", reviewNote: approve ? "" : note,
      live: approve && seller?.status === "Verified",
      reviewedAt: serverTimestamp(), reviewedBy: auth.currentUser.email
    });
    await load();
  } catch (err) {
    li.querySelectorAll("button").forEach((b) => (b.disabled = false));
    show(m, `Couldn't save: ${err.message}`, "bad");
  }
});

// ---------- e-Brochures: approve or reject premium sellers' flip books
function renderBrochures() {
  const byId = new Map(sellers.map((r) => [r.id, r]));
  const waiting = brochures.filter((x) => x.review === "Pending")
    .sort((a, b) => (a.updatedAt?.seconds || 0) - (b.updatedAt?.seconds || 0));
  const live = brochures.filter((x) => x.live).length;
  $("#brochure-pending-count").textContent = waiting.length;
  $("#eb-count").textContent = waiting.length;
  $("#eb-live-note").textContent = `${live} live`;
  $("#eb-list").innerHTML = waiting.length ? waiting.map((x) => {
    const s = byId.get(x.sellerId) || {};
    const shopName = x.shopId ? (s.shops || []).find((y) => y.id === x.shopId)?.name : s.name;
    const pages = x.pages || [];
    return `<li class="product" data-eb="${esc(x.id)}">
      ${x.cover ? `<img src="${x.cover}" alt="" class="product-thumb" style="aspect-ratio:7/5;object-fit:cover">` : `<div class="product-thumb empty-thumb">No photo</div>`}
      <div class="product-main">
        <span class="name">${esc(x.title)}</span>
        <span class="meta">Seller: ${esc(shopName || x.shopName || "Unknown")}${s.owner ? ` (${esc(s.owner)})` : ""} <span class="chip ${chip[s.status] || "warn"}">${esc(s.status || "No shop")}</span> <span class="chip premium">Premium</span></span>
        <span class="meta">${pages.length} page${pages.length === 1 ? "" : "s"}${pages.length ? ` · from ${rupees(Math.min(...pages.map(sellingPrice)))}` : ""}${x.updatedAt?.toDate ? ` · saved ${x.updatedAt.toDate().toLocaleString("en-IN")}` : ""}</span>
        <input type="text" maxlength="300" class="pr-note" placeholder="Reason, if you don't approve it" aria-label="Reason for ${esc(x.title)}">
        <span class="msg" hidden></span>
      </div>
      <div class="product-actions">
        <button type="button" class="btn ghost small" data-ebr="open">Open flip book</button>
        <button type="button" class="btn small" data-ebr="approve">Approve</button>
        <button type="button" class="btn ghost small danger" data-ebr="reject">Reject</button>
      </div>
    </li>`;
  }).join("") : `<li class="empty">Nothing waiting. New or changed e-Brochures from premium sellers show up here.</li>`;
}
$("#eb-list").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-ebr]"), li = e.target.closest("[data-eb]");
  if (!btn || !li) return;
  const x = brochures.find((y) => y.id === li.dataset.eb), m = li.querySelector(".msg");
  if (!x) return;
  if (btn.dataset.ebr === "open") {
    try {
      const snap = await getDocs(query(collection(db, "brochurePages"), where("brochureId", "==", x.id)));
      const imgs = [];
      snap.docs.forEach((d) => { const v = d.data(); imgs[v.n] = v.data; });
      openFlipbook(x, imgs);
    } catch (err) { show(m, `Couldn't load the pages: ${err.message}`, "bad"); }
    return;
  }
  const approve = btn.dataset.ebr === "approve", note = li.querySelector(".pr-note").value.trim();
  if (!approve && !note) return show(m, "Write a reason so the seller knows what to fix.", "bad");
  li.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try {
    const seller = sellers.find((r) => r.id === x.sellerId);
    await updateDoc(doc(db, "brochures", x.id), {
      review: approve ? "Approved" : "Rejected", reviewNote: approve ? "" : note,
      live: approve && seller?.status === "Verified",
      reviewedAt: serverTimestamp(), reviewedBy: auth.currentUser.email
    });
    await load();
  } catch (err) {
    li.querySelectorAll("button").forEach((b) => (b.disabled = false));
    show(m, `Couldn't save: ${err.message}`, "bad");
  }
});

// ---------- e-Swap: approve or reject items people post to sell or swap (no shop, KYC or fee)
function renderSwaps() {
  const waiting = swaps.filter((x) => x.review === "Pending")
    .sort((a, b) => (a.updatedAt?.seconds || 0) - (b.updatedAt?.seconds || 0));
  $("#swap-pending-count").textContent = waiting.length;
  $("#sw-count").textContent = waiting.length;
  $("#sw-live-note").textContent = `${swaps.filter((x) => x.live).length} live`;
  $("#sw-list").innerHTML = waiting.length ? waiting.map((x) => `<li class="product" data-sw="${esc(x.id)}">
      ${x.thumb ? `<img src="${x.thumb}" alt="" class="product-thumb">` : `<div class="product-thumb empty-thumb">No photo</div>`}
      <div class="product-main">
        <span class="name">${esc(x.name)} <span class="chip swap">e-Swap</span></span>
        <span class="meta"><b>${esc(swapPrice(x))}</b> · ${esc(x.condition)} · ${esc(DEALS[x.deal] || "")}${x.deal !== "cash" && x.swapFor ? ` · Swap for: ${esc(x.swapFor)}` : ""}</span>
        <span class="meta">${esc(x.category)}${x.subCategory ? " › " + esc(x.subCategory) : ""} · Posted by ${esc(x.ownerName || "Unknown")} · ${esc([x.city, x.state].filter(Boolean).join(", "))} · Pin ${esc(x.pin)}${x.updatedAt?.toDate ? ` · saved ${x.updatedAt.toDate().toLocaleString("en-IN")}` : ""}</span>
        ${x.description ? `<span class="meta">${esc(x.description)}</span>` : ""}
        <ul class="photo-grid" data-sw-photos hidden></ul>
        <input type="text" maxlength="300" class="pr-note" placeholder="Reason, if you don't approve it" aria-label="Reason for ${esc(x.name)}">
        <span class="msg" hidden></span>
      </div>
      <div class="product-actions">
        <button type="button" class="btn ghost small" data-swr="photos">Show photos (${x.photoCount || 0})</button>
        <button type="button" class="btn small" data-swr="approve">Approve</button>
        <button type="button" class="btn ghost small danger" data-swr="reject">Reject</button>
      </div>
    </li>`).join("") : `<li class="empty">Nothing waiting. New or changed e-Swap items show up here.</li>`;
}
$("#sw-list").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-swr]"), li = e.target.closest("[data-sw]");
  if (!btn || !li) return;
  const x = swaps.find((y) => y.id === li.dataset.sw), m = li.querySelector(".msg");
  if (!x) return;
  if (btn.dataset.swr === "photos") {
    try {
      const snap = await getDocs(query(collection(db, "swapPhotos"), where("swapId", "==", x.id)));
      const box = li.querySelector("[data-sw-photos]");
      box.innerHTML = snap.docs.map((d) => d.data()).sort((a, b) => a.n - b.n)
        .map((p) => `<li><a href="${p.data}" target="_blank" rel="noopener"><img src="${p.data}" alt="Photo ${p.n + 1}"></a></li>`).join("");
      box.hidden = false;
    } catch (err) { show(m, `Couldn't load the photos: ${err.message}`, "bad"); }
    return;
  }
  const approve = btn.dataset.swr === "approve", note = li.querySelector(".pr-note").value.trim();
  if (!approve && !note) return show(m, "Write a reason so the owner knows what to fix.", "bad");
  li.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try {
    await updateDoc(doc(db, "swaps", x.id), {
      review: approve ? "Approved" : "Rejected", reviewNote: approve ? "" : note, live: approve,
      reviewedAt: serverTimestamp(), reviewedBy: auth.currentUser.email
    });
    await load();
  } catch (err) {
    li.querySelectorAll("button").forEach((b) => (b.disabled = false));
    show(m, `Couldn't save: ${err.message}`, "bad");
  }
});

// ---------- Tabs
document.querySelectorAll("[data-tab]").forEach((t) => (t.onclick = () => {
  document.querySelectorAll("[data-tab]").forEach((x) => {
    const on = x === t;
    x.setAttribute("aria-selected", on);
    $("#tab-" + x.dataset.tab).hidden = !on;
  });
}));

// ---------- KYC list: approved and pending sellers by state, city and pin code
const kycGroup = (r) => r.status === "Verified" ? "approved" : r.status === "KYC Rejected" ? "rejected" : r.status === "Pending KYC" ? "pending" : "other";
const UNKNOWN = "Not set";
function renderKycList() {
  const fState = $("#kl-state").value, fCity = $("#kl-city").value, fPin = $("#kl-pin").value.trim(), fStatus = $("#kl-status").value;
  const rows = sellers.map((r) => ({ r, state: stateOf(r) || UNKNOWN, city: r.city || UNKNOWN, group: kycGroup(r) }));
  $("#kyc-pending-count").textContent = rows.filter((x) => x.group === "pending").length;

  // Filter choices: every state on file, and the cities in the chosen state.
  const keep = (sel, values, all) => {
    const v = sel.value;
    sel.replaceChildren(opt("", all), ...[...new Set(values)].sort().map((x) => opt(x)));
    sel.value = values.includes(v) ? v : "";
  };
  keep($("#kl-state"), rows.map((x) => x.state), "All states");
  keep($("#kl-city"), rows.filter((x) => !fState || x.state === fState).map((x) => x.city), "All cities");

  const placeOk = (x) => (!fState || x.state === fState) && (!$("#kl-city").value || x.city === $("#kl-city").value) && (!fPin || String(x.r.pin || "").startsWith(fPin));
  const inPlace = rows.filter(placeOk);
  const shown = inPlace.filter((x) => !fStatus || x.group === fStatus)
    .sort((a, b) => a.state.localeCompare(b.state) || a.city.localeCompare(b.city) || String(a.r.pin).localeCompare(String(b.r.pin)) || String(a.r.name).localeCompare(String(b.r.name)));
  const count = (g) => inPlace.filter((x) => x.group === g).length;
  $("#kl-count").textContent = shown.length;
  $("#kl-stats").innerHTML = stat(count("approved"), "approved KYC") + stat(count("pending"), "pending KYC") + stat(count("rejected"), "rejected")
    + stat(new Set(inPlace.map((x) => x.state)).size, "states") + stat(new Set(inPlace.map((x) => x.city)).size, "cities");

  const states = new Map();
  for (const x of inPlace) {
    const t = states.get(x.state) || { approved: 0, pending: 0, rejected: 0, other: 0 };
    t[x.group]++; states.set(x.state, t);
  }
  $("#kl-by-state tbody").innerHTML = states.size ? [...states].sort((a, b) => a[0].localeCompare(b[0])).map(([st, t]) =>
    `<tr><th scope="row"><button type="button" class="link" data-state="${esc(st)}">${esc(st)}</button></th><td>${t.approved}</td><td>${t.pending}</td><td>${t.rejected}</td><td>${t.approved + t.pending + t.rejected + t.other}</td></tr>`).join("")
    : `<tr><td colspan="5" class="empty">No sellers match.</td></tr>`;
  $("#kl-table tbody").innerHTML = shown.length ? shown.map(({ r, state, city }) =>
    `<tr><th scope="row">${esc(r.name)}</th><td>${esc(state)}</td><td>${esc(city)}</td><td>${esc(r.pin || UNKNOWN)}</td><td><span class="chip ${chip[r.status] || "warn"}">${esc(r.status)}</span></td><td><button type="button" class="btn ghost small" data-seller="${esc(r.id)}">Review KYC</button></td></tr>`).join("")
    : `<tr><td colspan="6" class="empty">No sellers match these filters.</td></tr>`;
}
["#kl-state", "#kl-city", "#kl-status"].forEach((s) => ($(s).onchange = renderKycList));
$("#kl-pin").oninput = renderKycList;
$("#kl-filters").onsubmit = (e) => e.preventDefault();
$("#kl-by-state").addEventListener("click", (e) => {
  const st = e.target.closest("[data-state]")?.dataset.state;
  if (st) { $("#kl-state").value = st; $("#kl-city").value = ""; renderKycList(); }
});

// Saves the state and the city (from the India Post lookup) on sellers that don't have them yet,
// and a map location (the pin code's centre) on sellers saved before the location map.
let filling = false;
async function fillPlaces() {
  if (filling) return;
  filling = true;
  try {
    const todo = sellers.filter((r) => /^[1-9]\d{5}$/.test(r.pin || "") && (!r.city || !r.state || r.lat == null));
    if (!todo.length) return;
    $("#kl-note").textContent = `Looking up the city and map location for ${todo.length} seller${todo.length === 1 ? "" : "s"}…`;
    const ops = [], centres = new Map();
    for (const r of todo) {
      const update = {};
      if (!r.city || !r.state) {
        const found = await lookupPin(r.pin);
        if (!r.state && (found?.state || stateFromPin(r.pin))) update.state = found?.state || stateFromPin(r.pin);
        if (!r.city && found?.city) update.city = found.city;
      }
      if (r.lat == null) {
        // One lookup per pin code, a second apart, as the free OpenStreetMap service asks.
        if (!centres.has(r.pin)) {
          if (centres.size) await new Promise((ok) => setTimeout(ok, 1100));
          centres.set(r.pin, PINS[r.pin] || await pinLocation(r.pin));
        }
        const c = centres.get(r.pin);
        if (c) Object.assign(update, { lat: c.lat, lng: c.lng, locSource: "pin" });
      }
      if (Object.keys(update).length) { Object.assign(r, update); ops.push((b) => b.update(doc(db, "sellers", r.id), update)); }
    }
    await commitAll(ops);
    if (ops.length) await syncPublic();
    const left = sellers.filter((r) => !r.city).length;
    $("#kl-note").textContent = left ? `City not found for ${left} seller${left === 1 ? "" : "s"}. Open Review KYC to type it.` : "";
    render();
  } catch (err) {
    $("#kl-note").textContent = `Couldn't fill in cities: ${err.message}`;
  } finally { filling = false; }
}

// ---------- Select and delete sellers
// Checkboxes, "Select all shown" and "Delete selected" for a list. rows() is every record of that list.
function picker(kind, rows) {
  const picked = new Set(), list = $(`#${kind}-list`), all = $(`#pick-all${kind === "buyers" ? "-buyers" : ""}`),
    btn = $(`#delete-picked${kind === "buyers" ? "-buyers" : ""}`);
  let shown = [];
  function sync(ids = shown) {
    shown = ids;
    for (const id of [...picked]) if (!rows().some((r) => r.id === id)) picked.delete(id);
    const n = picked.size, shownPicked = shown.filter((id) => picked.has(id)).length;
    btn.disabled = !n;
    btn.textContent = n ? `Delete selected (${n})` : "Delete selected";
    all.checked = shown.length > 0 && shownPicked === shown.length;
    all.indeterminate = shownPicked > 0 && shownPicked < shown.length;
    all.disabled = !shown.length;
  }
  list.addEventListener("change", (e) => {
    const id = e.target.dataset?.pick;
    if (!id) return;
    e.target.checked ? picked.add(id) : picked.delete(id);
    sync();
  });
  all.onchange = (e) => {
    shown.forEach((id) => (e.target.checked ? picked.add(id) : picked.delete(id)));
    list.querySelectorAll("[data-pick]").forEach((b) => (b.checked = e.target.checked));
    sync();
  };
  btn.onclick = () => openDelete(kind);
  return { picked, sync };
}
const sellerPicks = picker("sellers", () => sellers), buyerPicks = picker("buyers", () => buyers);

const dd = $("#delete-dialog");
let delKind = "sellers";
const DELETE_NOTE = {
  sellers: "This removes them, their products and their photos from the database and the shop for good. It can't be undone.",
  buyers: "This removes their profile, user ID and ratings from the database for good. It can't be undone. Their sign-in stays in Firebase Authentication; delete it there too if you want to block them."
};
const closeDelete = () => { dd.hidden = true; $("#del-msg").hidden = true; $("#del-yes").disabled = false; };
function openDelete(kind) {
  delKind = kind;
  const isBuyers = kind === "buyers", picks = isBuyers ? buyerPicks : sellerPicks;
  const rows = (isBuyers ? buyers : sellers).filter((r) => picks.picked.has(r.id));
  if (!rows.length) return;
  const word = isBuyers ? "buyer" : "seller";
  $("#del-title").textContent = `Are you sure you want to delete ${rows.length} ${word}${rows.length === 1 ? "" : "s"}?`;
  $("#del-sub").textContent = DELETE_NOTE[kind];
  $("#del-names").innerHTML = rows.map((r) => `<li>${esc(r.name)} <span class="hint">${isBuyers && r.email ? esc(r.email) + " · " : ""}Pin ${esc(r.pin || "not set")}</span></li>`).join("");
  dd.hidden = false; $("#del-no").focus();
}
$("#del-no").onclick = closeDelete;
dd.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDelete(); });
$("#del-yes").onclick = async () => {
  const isBuyers = delKind === "buyers", picks = isBuyers ? buyerPicks : sellerPicks;
  const ids = [...picks.picked], m = $("#del-msg"), word = isBuyers ? "buyer" : "seller";
  $("#del-yes").disabled = true;
  show(m, `Deleting ${ids.length}…`, "");
  try {
    const ops = [];
    for (const id of ids) {
      if (isBuyers) {
        // The buyer's profile, their user ID (so it can be used again) and their ratings.
        const r = buyers.find((x) => x.id === id);
        ops.push((b) => b.delete(doc(db, "buyers", id)));
        if (r?.userId) ops.push((b) => b.delete(doc(db, "usernames", r.userId)));
        reviews.filter((v) => v.uid === id).forEach((v) => ops.push((b) => b.delete(doc(db, "reviews", v.id))));
        continue;
      }
      // Each seller's record, shop listing, products and product photos all go.
      ops.push((b) => b.delete(doc(db, "sellers", id)), (b) => b.delete(doc(db, "publicSellers", id)), (b) => b.delete(doc(db, "sellerListings", id)));
      products.filter((p) => p.sellerId === id).forEach((p) => ops.push((b) => b.delete(doc(db, "products", p.id))));
      const imgs = await getDocs(query(collection(db, "productImages"), where("sellerId", "==", id)));
      imgs.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      // and their e-Brochures with the brochure photos.
      brochures.filter((x) => x.sellerId === id).forEach((x) => ops.push((b) => b.delete(doc(db, "brochures", x.id))));
      const pages = await getDocs(query(collection(db, "brochurePages"), where("sellerId", "==", id)));
      pages.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    }
    await commitAll(ops);
    picks.picked.clear();
    closeDelete();
    await load();
    $("#data-note").textContent = `Deleted ${ids.length} ${word}${ids.length === 1 ? "" : "s"}. ` + $("#data-note").textContent;
  } catch (err) { $("#del-yes").disabled = false; show(m, `Couldn't delete: ${err.message}`, "bad"); }
};

// Pin code search: use the known pin table, else the first record with that pin
$("#pin-form").onsubmit = (e) => {
  e.preventDefault();
  const pin = $("#pin-input").value.trim(), msg = $("#loc-msg");
  if (!/^[1-9]\d{5}$/.test(pin)) { msg.textContent = "Enter a 6-digit Indian pin code, like 400001."; return; }
  const known = PINS[pin] || [...sellers, ...buyers].find((r) => r.pin === pin && r.lat != null);
  msg.textContent = known ? "" : `No location on file for ${pin}. Showing only records with that exact pin code.`;
  current = { origin: known ? { lat: known.lat, lng: known.lng } : null, label: PINS[pin]?.place || `Pin code ${pin}`, pin };
  render();
};

$("#geo-btn").onclick = () => {
  const msg = $("#loc-msg");
  if (!navigator.geolocation) { msg.textContent = "This browser can't share location. Enter a pin code instead."; return; }
  msg.textContent = "Finding your location…";
  navigator.geolocation.getCurrentPosition((pos) => {
    const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    const [pin, p] = Object.entries(PINS).sort((a, b) => km(here, a[1]) - km(here, b[1]))[0];
    $("#pin-input").value = pin;
    msg.textContent = `Located at ${here.lat.toFixed(4)}, ${here.lng.toFixed(4)}.`;
    current = { origin: here, label: `Your location, near ${p.place}`, pin };
    render();
  }, () => { msg.textContent = "Location access was blocked. Allow location for this site, or enter a pin code."; },
  { enableHighAccuracy: true, timeout: 10000 });
};

// Add seller
const sd = $("#seller-dialog");
const catSel = $("#as-cat"), subSel = $("#as-sub"), typeSel = $("#as-type");
const opt = (v, label = v) => { const o = document.createElement("option"); o.value = v; o.textContent = label; return o; };
Object.keys(CATEGORIES).forEach((c) => catSel.append(opt(c)));
const fillTypes = () => {
  const types = typesOf(catSel.value, subSel.value);
  typeSel.replaceChildren(opt("", "Select type"), ...types.map((x) => opt(x)));
  $("#as-type-label").hidden = !types.length;
};
const fillSubs = () => {
  const subs = subsOf(catSel.value);
  subSel.replaceChildren(opt("", subs.length ? "Select sub-category" : "Select a category first"), ...subs.map((x) => opt(x)));
  subSel.disabled = !subs.length;
  fillTypes();
};
catSel.onchange = fillSubs;
subSel.onchange = fillTypes;
fillStates($("#as-state"));
autofillFromPin($("#as-pin"), $("#as-state"), $("#as-city"), (t) => ($("#as-city-note").textContent = t));
const closeSeller = () => { sd.hidden = true; $("#seller-form").reset(); fillSubs(); $("#as-msg").hidden = true; $("#as-city-note").textContent = ""; delete $("#as-state").dataset.touched; };
$("#add-seller").onclick = () => {
  sd.hidden = false;
  $("#as-pin").value = current.pin || "";
  if (current.pin) $("#as-pin").dispatchEvent(new Event("change"));
  $("#as-name").focus();
};
$("#as-cancel").onclick = closeSeller;
sd.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSeller(); });
$("#seller-form").onsubmit = async (e) => {
  e.preventDefault();
  const name = $("#as-name").value.trim(), category = catSel.value, subCategory = subSel.value, pin = $("#as-pin").value.trim(), m = $("#as-msg");
  if (!name) return show(m, "Enter the shop name.", "bad");
  if (!category || !subCategory) return show(m, "Choose a category and a sub-category.", "bad");
  const type = typeSel.value;
  if (typesOf(category, subCategory).length && !type) return show(m, "Choose a type.", "bad");
  if (!/^[1-9]\d{5}$/.test(pin)) return show(m, "Enter a 6-digit pin code.", "bad");
  const state = $("#as-state").value, city = $("#as-city").value.trim();
  if (!state) return show(m, "Choose the state.", "bad");
  if (!city) return show(m, "Enter the city.", "bad");
  const contact = { email: $("#as-email").value.trim().toLowerCase(), whatsapp: $("#as-whatsapp").value.trim(), website: $("#as-website").value.trim() };
  const bad = checkContact(contact);
  if (bad) return show(m, bad, "bad");
  const loc = PINS[pin] || [...sellers, ...buyers].find((r) => r.pin === pin && r.lat != null);
  try {
    await addDoc(collection(db, "sellers"), { name, category, subCategory, ...(type && { type }), pin, state, city, ...contact, status: "Pending KYC",
      lat: loc ? loc.lat : null, lng: loc ? loc.lng : null, createdAt: serverTimestamp() });
    closeSeller();
    await load();
  } catch (err) { show(m, `Couldn't save: ${err.message}`, "bad"); }
};

// ---------- Seller KYC
const kd = $("#kyc-dialog");
let kycSeller = null;
wireKycSkips("kyc-");
fillStates($("#kyc-state"));
const closeKyc = () => { kd.hidden = true; $("#kyc-form").reset(); $("#kyc-msg").hidden = true; kycSeller = null; };
const openKycFrom = (e) => openKyc(e.target.closest("[data-seller]")?.dataset.seller);
$("#sellers-list").addEventListener("click", openKycFrom);
$("#kl-table").addEventListener("click", openKycFrom);

function renderKycReviews() {
  const mine = reviews.filter((x) => x.sellerId === kycSeller.id)
    .sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
  $("#kyc-rating-count").textContent = mine.length;
  $("#kyc-rating-avg").textContent = mine.length ? ratingText(ratingOf(reviews, kycSeller.id)) : "";
  $("#kyc-reviews").innerHTML = mine.length ? mine.map((x) => `<li>
      <span class="stars-static" aria-label="${x.stars} out of 5">${starString(x.stars)}</span> <b>${esc(x.name || "Shopper")}</b>
      <button type="button" class="link danger" data-review="${esc(x.id)}">Remove</button>
      ${x.text ? `<p>${esc(x.text)}</p>` : ""}
    </li>`).join("") : `<li class="empty">No ratings yet.</li>`;
}
$("#kyc-reviews").addEventListener("click", async (e) => {
  const id = e.target.dataset?.review;
  if (!id || !confirm("Remove this rating and feedback?")) return;
  try {
    await deleteDoc(doc(db, "reviews", id));
    reviews = reviews.filter((x) => x.id !== id);
    renderKycReviews();
    render();
  } catch (err) { show($("#kyc-msg"), `Couldn't remove it: ${err.message}`, "bad"); }
});

function openKyc(id) {
  kycSeller = sellers.find((r) => r.id === id);
  if (!kycSeller) return;
  const k = kycSeller.kyc || {};
  $("#kyc-title").textContent = kycSeller.name;
  $("#kyc-sub").textContent = `${kycSeller.category || ""}${kycSeller.subCategory ? " › " + kycSeller.subCategory : ""}${kycSeller.type ? " › " + kycSeller.type : ""} · Pin ${kycSeller.pin}`
    + (kycSeller.partnerId ? ` · Enrolled by partner ${kycSeller.partnerId} with ₹${kycSeller.feeDiscount || 0} off the monthly fee` : "");
  $("#kyc-status").textContent = kycSeller.status;
  $("#kyc-status").className = "chip " + (chip[kycSeller.status] || "warn");
  fillKyc("kyc-", k); $("#kyc-note").value = kycSeller.kycNote || "";
  $("#kyc-email").value = kycSeller.email || ""; $("#kyc-whatsapp").value = kycSeller.whatsapp || ""; $("#kyc-website").value = kycSeller.website || "";
  $("#kyc-state").value = stateOf(kycSeller); $("#kyc-city").value = kycSeller.city || "";
  renderKycReviews();
  const when = kycSeller.kycReviewedAt?.toDate?.();
  $("#kyc-review").textContent = when ? `Last reviewed ${when.toLocaleString("en-IN")} by ${kycSeller.kycReviewedBy}.` : "Not reviewed yet.";
  const mine = products.filter((p) => p.sellerId === kycSeller.id);
  $("#kyc-product-count").textContent = mine.length;
  $("#kyc-products").innerHTML = mine.length ? mine.map((p) => `<li class="product">
      ${p.thumb ? `<img src="${p.thumb}" alt="" class="product-thumb">` : `<div class="product-thumb empty-thumb">No photo</div>`}
      <div class="product-main">
        <span class="name">${esc(p.name)}</span> ${productChip(p)}
        <span class="price">${rupees(sellingPrice(p))}${p.discount ? ` <s>${rupees(p.price)}</s> <span class="off">${rupees(p.discount)} off</span>` : ""}</span>
        <span class="meta">${esc(p.subCategory || "")}${p.type ? " › " + esc(p.type) : ""} · ${p.stock} ${itemWord(p.category, p.subCategory)}s left · ${p.sold || 0} sold · ${p.photoCount || 0} photos</span>
        ${p.description ? `<span class="meta">${esc(p.description)}</span>` : ""}
        ${Object.keys(p.details || {}).length ? `<span class="meta">${Object.entries(p.details).map(([k, v]) => `${esc(fieldLabel(p, k))}: ${esc(v)}`).join(" · ")}</span>` : ""}
      </div>
      ${shareControls(p)}
    </li>`).join("") : `<li class="empty">${kycSeller.ownerUid ? "No products added yet." : `This seller was added by ${kycSeller.partnerId ? "a partner" : "you"}, so they can't sign in to add products.`}</li>`;
  kd.hidden = false; $("#kyc-pan").focus();
}
$("#kyc-cancel").onclick = closeKyc;
wireShare($("#kyc-products"), (id) => products.find((p) => p.id === id));
kd.addEventListener("keydown", (e) => { if (e.key === "Escape") closeKyc(); });

async function saveKyc(action) {
  const m = $("#kyc-msg");
  const kyc = readKyc("kyc-");
  const badKyc = checkKyc(kyc, action === "approve", "kyc-");
  if (badKyc) return show(m, action === "approve" ? `To approve: ${badKyc[0].toLowerCase()}${badKyc.slice(1)}` : badKyc, "bad");
  const contact = { email: $("#kyc-email").value.trim().toLowerCase(), whatsapp: $("#kyc-whatsapp").value.trim(), website: $("#kyc-website").value.trim() };
  const badContact = checkContact(contact, action !== "approve");
  if (badContact) return show(m, badContact, "bad");
  const note = $("#kyc-note").value.trim();
  if (action === "reject" && !note) return show(m, "Write a reason in the note so the seller knows what to fix.", "bad");
  const state = $("#kyc-state").value, city = $("#kyc-city").value.trim();
  const update = { kyc, kycNote: note, ...contact, ...(state && { state }), ...(city && { city }) };
  if (action !== "save") Object.assign(update, {
    status: action === "approve" ? "Verified" : "KYC Rejected",
    kycReviewedAt: serverTimestamp(), kycReviewedBy: auth.currentUser.email
  });
  try {
    await updateDoc(doc(db, "sellers", kycSeller.id), update);
    // Approving KYC also approves the products the seller added before it (they're listed in this window).
    // Anything added or edited after approval waits in Product review.
    if (action === "approve") {
      const ops = products.filter((p) => p.sellerId === kycSeller.id && reviewOf(p) === "Pending").map((p) => (b) => b.update(doc(db, "products", p.id),
        { review: "Approved", reviewNote: "", reviewedAt: serverTimestamp(), reviewedBy: auth.currentUser.email }));
      await commitAll(ops);
    }
    closeKyc();
    await load();
  } catch (err) { show(m, `Couldn't save: ${err.message}`, "bad"); }
}
$("#kyc-form").onsubmit = (e) => { e.preventDefault(); saveKyc("save"); };
$("#kyc-approve").onclick = () => saveKyc("approve");
$("#kyc-reject").onclick = () => saveKyc("reject");

// Example data: replaces any earlier example rows; real sellers and buyers are never touched
$("#seed-btn").onclick = async () => {
  const batch = writeBatch(db);
  sellers.filter((r) => r.example).forEach((r) => batch.delete(doc(db, "sellers", r.id)));
  buyers.filter((r) => r.example).forEach((r) => batch.delete(doc(db, "buyers", r.id)));
  const put = (col, rows) => rows.forEach((r) => batch.set(doc(collection(db, col)),
    { ...r, lat: PINS[r.pin].lat, lng: PINS[r.pin].lng, example: true, createdAt: serverTimestamp() }));
  put("sellers", EXAMPLE_SELLERS);
  put("buyers", EXAMPLE_BUYERS);
  try { await batch.commit(); await load(); }
  catch (err) { $("#data-note").textContent = `Couldn't load example data: ${err.message}`; }
};

// ---------- Session
onAuthStateChanged(auth, (user) => {
  const isAdmin = user && user.email && user.email.toLowerCase() === ADMIN;
  if (user && !isAdmin) { signOut(auth); return; }
  $("#login-view").hidden = !!isAdmin;
  $("#home-view").hidden = !isAdmin;
  if (isAdmin) { $("#who-email").textContent = user.email; load(); }
  else step("step-signin");
});
