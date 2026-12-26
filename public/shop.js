import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updateProfile, signOut, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, getDocs, getDoc, doc, writeBatch, updateDoc, setDoc, deleteDoc, serverTimestamp, query, where
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, SUPER_ADMIN_EMAIL } from "./firebase-config.js?v=dev";
import "./formats.js?v=dev";
import { PINS } from "./pincodes.js?v=dev";
import { CATEGORIES, subsOf, typesOf } from "./categories.js?v=dev";
import { fieldsFor, itemWord, sellingPrice, rupees } from "./product-fields.js?v=dev";
import { termsGate, wireTermsLink, TERMS_VERSION } from "./terms.js?v=dev";
import { ratingOf, ratingText, starString } from "./ratings.js?v=dev";
import { STATES, stateFromPin } from "./places.js?v=dev";
import { shortCode, shareControls, wireShare, imgUrl } from "./share-link.js?v=dev";
import { mapPicker, locationDialog, placeName, fillPlace, pinLocation } from "./location-map.js?v=dev";
import { swapPrice, DEALS } from "./eswap-view.js?v=dev";

const $ = (s) => document.querySelector(s);
if (firebaseConfig.apiKey.startsWith("PASTE")) {
  $("#setup-dialog").hidden = false;
  throw new Error("Fill in public/firebase-config.js");
}
// A separately named app keeps the shopper's sign-in apart from the admin console's,
// so signing in on one page never signs the other out (even in another tab).
const app = initializeApp(firebaseConfig, "shop");
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- Helpers
const show = (el, text, kind) => { el.textContent = text; el.className = "msg " + (kind || ""); el.hidden = false; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const RULES = [
  ["At least 8 characters", (p) => p.length >= 8],
  ["One uppercase letter", (p) => /[A-Z]/.test(p)],
  ["One number", (p) => /\d/.test(p)],
  ["One symbol", (p) => /[^A-Za-z0-9]/.test(p)]
];
document.querySelectorAll(".rules").forEach((ul) => {
  ul.innerHTML = RULES.map(([t]) => `<li>${t}</li>`).join("");
  const input = document.getElementById(ul.dataset.for);
  input.addEventListener("input", () =>
    [...ul.children].forEach((li, i) => li.classList.toggle("met", RULES[i][1](input.value))));
});
const authError = (e) => ({
  "auth/invalid-credential": "That email and password don't match. Check them or reset your password.",
  "auth/email-already-in-use": "An account with this email already exists. Sign in instead.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes or reset your password.",
  "auth/network-request-failed": "Can't reach the server. Check your connection and try again.",
  "auth/user-not-found": "No account uses that email.",
  "auth/invalid-email": "That email doesn't look right. Check for typos.",
  "auth/missing-email": "Enter the email on your account."
}[e.code] || e.message);
const km = (a, b) => {
  if (!a || !b || a.lat == null || b.lat == null) return Infinity;
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};
const fmt = (d) => d === Infinity ? "" : d < 1 ? "< 1 km" : `${Math.round(d).toLocaleString("en-IN")} km`;

// ---------- Sign in, create account, reset
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const steps = ["step-signin", "step-signup", "step-forgot"];
const signupMap = mapPicker($("#su-map"), { onPlace: (place) => fillPlace(place, { pin: $("#su-pin") }) });
const step = (id) => {
  steps.forEach((s) => (document.getElementById(s).hidden = s !== id));
  // A new shopper's location is found for them; they can drag the pin to correct it.
  if (id === "step-signup" && !signupMap.get()) signupMap.detect();
};
$("#su-pin").addEventListener("input", () => {
  const loc = PINS[$("#su-pin").value.trim()], cur = signupMap.get();
  if (loc && (!cur || cur.source === "pin")) signupMap.set(loc, "pin", 14);
});
$("#go-signup").onclick = () => step("step-signup");

// Anyone can window-shop. Signing in (after the buyer terms) is needed only to contact sellers.
async function openAuth(id = "step-signin", why = "") {
  $("#shop-view").hidden = true;
  await termsGate("buyer");
  $("#auth-view").hidden = false;
  step(id);
  const w = $("#auth-why");
  w.hidden = !why; w.textContent = why; w.className = "msg";
  window.scrollTo(0, 0);
}
function showShop() { $("#auth-view").hidden = true; $("#terms-view").hidden = true; $("#shop-view").hidden = false; }
$("#back-shop").onclick = showShop;
$("#guest-signin").onclick = () => openAuth("step-signin");
$("#guest-signup").onclick = () => openAuth("step-signup");
const CONTACT_WHY = "Sign in, or create a free shopper account, to see the seller's contact details and contact them.";
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-login]");
  if (!btn) return;
  closeView();
  openAuth(btn.dataset.login === "signup" ? "step-signup" : "step-signin", CONTACT_WHY);
});
$("#go-forgot").onclick = () => { const v = $("#si-id").value.trim(); $("#fg-email").value = v.includes("@") ? v : ""; step("step-forgot"); };
document.querySelectorAll(".back").forEach((b) => (b.onclick = () => step("step-signin")));
$("#si-show").onchange = (e) => ($("#si-pass").type = e.target.checked ? "text" : "password");

$("#signin-form").onsubmit = async (e) => {
  e.preventDefault();
  const id = $("#si-id").value.trim().toLowerCase(), pw = $("#si-pass").value, m = $("#si-msg");
  if (!id || !pw) return show(m, "Enter your email and password.", "bad");
  try {
    let email = id;
    if (id.includes("@") && !EMAIL.test(id)) return show(m, "That email doesn't look right. Check for typos.", "bad");
    // Accounts made before user IDs were dropped can still sign in with theirs.
    if (!id.includes("@")) {
      const u = await getDoc(doc(db, "usernames", id));
      if (!u.exists()) return show(m, "Sign in with the email on your account.", "bad");
      email = u.data().email;
    }
    await signInWithEmailAndPassword(auth, email, pw);
    $("#si-pass").value = ""; m.hidden = true; $("#auth-why").hidden = true;
  } catch (err) { show(m, authError(err), "bad"); }
};

$("#signup-form").onsubmit = async (e) => {
  e.preventDefault();
  const m = $("#su-msg");
  const name = $("#su-name").value.trim();
  const phone = $("#su-phone").value.trim(), email = $("#su-email").value.trim().toLowerCase();
  const pin = $("#su-pin").value.trim(), pw = $("#su-pass").value;
  if (!name) return show(m, "Enter your full name.", "bad");
  if (!/^[6-9]\d{9}$/.test(phone)) return show(m, "Mobile number should be 10 digits, like 9876543210.", "bad");
  if (!EMAIL.test(email)) return show(m, "That email doesn't look right.", "bad");
  if (email === SUPER_ADMIN_EMAIL.toLowerCase()) return show(m, "This email belongs to the admin account. Use a different email.", "bad");
  if (!/^[1-9]\d{5}$/.test(pin)) return show(m, "Enter your 6-digit pin code.", "bad");
  if (!RULES.every(([, f]) => f(pw))) return show(m, "Your password doesn't meet every rule above.", "bad");
  if (pw !== $("#su-confirm").value) return show(m, "The two passwords don't match.", "bad");
  try {
    creating = true;
    const cred = await createUserWithEmailAndPassword(auth, email, pw);
    await updateProfile(cred.user, { displayName: name });
    const loc = signupMap.get() || PINS[pin];
    const batch = writeBatch(db);
    batch.set(doc(db, "buyers", cred.user.uid), {
      name, email, phone, pin,
      lat: loc ? loc.lat : null, lng: loc ? loc.lng : null,
      orders: 0, status: "New", createdAt: serverTimestamp(),
      termsVersion: TERMS_VERSION, termsAcceptedAt: serverTimestamp()
    });
    await batch.commit();
    creating = false;
    enter(cred.user);
  } catch (err) {
    creating = false;
    show(m, authError(err), "bad");
  }
};

$("#forgot-form").onsubmit = async (e) => {
  e.preventDefault();
  const email = $("#fg-email").value.trim().toLowerCase(), m = $("#fg-msg");
  if (!email) return show(m, "Enter the email on your account.", "bad");
  if (!EMAIL.test(email)) return show(m, "That email doesn't look right. Check for typos.", "bad");
  try {
    await sendPasswordResetEmail(auth, email);
    step("step-signin");
    show($("#si-msg"), `If ${email} has an account, a reset link is on its way.`, "ok");
  } catch (err) { show(m, authError(err), "bad"); }
};
$("#sign-out").onclick = () => signOut(auth);

// ---------- Search
let me = null, here = null, sellers = [], products = [], reviews = [];
let swaps = [], kind = ""; // e-Swap items, and which kind of product shows: "" all, "shops" or "swap"
let guest = true; // window-shopping without an account: no contact details
const catSel = $("#f-cat"), subSel = $("#f-sub"), typeSel = $("#f-type");
const opt = (v, label = v) => { const o = document.createElement("option"); o.value = v; o.textContent = label; return o; };
Object.keys(CATEGORIES).forEach((c) => catSel.append(opt(c)));
catSel.onchange = () => {
  const subs = subsOf(catSel.value);
  subSel.replaceChildren(opt("", "All"), ...subs.map((x) => opt(x)));
  subSel.disabled = !subs.length;
  subSel.onchange();
};
subSel.onchange = () => {
  const types = typesOf(catSel.value, subSel.value);
  typeSel.replaceChildren(opt("", "All"), ...types.map((x) => opt(x)));
  $("#f-type-label").hidden = !types.length;
  render();
};
["#f-type", "#f-radius"].forEach((s) => ($(s).onchange = render));
$("#f-text").oninput = render;
$("#filter-form").onsubmit = (e) => e.preventDefault();

// ---------- Place search: state, then city, then pin code. All start blank, which shows every seller.
// Typing part of a name is enough ("maha" finds Maharashtra); suggestions narrow to the level above.
const norm = (v) => String(v || "").toLowerCase().replace(/\band\b/g, "&").replace(/\s+/g, " ").trim();
const stateOf = (r) => r.state || stateFromPin(r.pin) || "";
const place = () => ({ state: norm($("#place-state").value), city: norm($("#place-city").value), pin: $("#place-pin").value.replace(/\D/g, "") });
const inPlace = (r, f = place()) =>
  (!f.state || norm(stateOf(r)).startsWith(f.state)) &&
  (!f.city || norm(r.city).startsWith(f.city)) &&
  (!f.pin || String(r.pin || "").startsWith(f.pin));
function fillPlaceOptions() {
  const f = place();
  const list = (id, values) => $(id).replaceChildren(...[...new Set(values.filter(Boolean))].sort().map((v) => opt(v)));
  list("#state-options", [...STATES]);
  list("#city-options", sellers.filter((r) => inPlace(r, { ...f, city: "", pin: "" })).map((r) => r.city));
  list("#pin-options", sellers.filter((r) => inPlace(r, { ...f, pin: "" })).map((r) => r.pin));
  // Names the place in full once the typed letters point to just one state or city.
  const named = (typed, f, names) => { if (!f) return ""; const hits = [...new Set(names.filter((n) => n && norm(n).startsWith(f)))]; return hits.length === 1 ? hits[0] : typed; };
  const parts = [named($("#place-state").value.trim(), f.state, STATES), named($("#place-city").value.trim(), f.city, sellers.filter((r) => inPlace(r, { ...f, city: "", pin: "" })).map((r) => r.city)), f.pin && `Pin ${f.pin}`].filter(Boolean);
  if (nearPinMode(f)) { $("#where").textContent = `No sellers in pin ${f.pin} yet. Showing sellers near it, nearest first`; return; }
  $("#where").textContent = here && liveLocation && !parts.length ? `Showing sellers near ${hereName?.city || "your location"}` + (parts.length ? `, in ${parts.join(" › ")}` : "")
    : parts.length ? `Showing sellers in ${parts.join(" › ")}` : "Showing sellers in every state";
}
["#place-state", "#place-city", "#place-pin"].forEach((s) => ($(s).oninput = () => { $("#loc-msg").textContent = ""; fillPlaceOptions(); render(); findPinSpot(); }));
// Enter (or Go on a phone keyboard) shows the results: the keyboard closes and the list scrolls into view.
$("#place-form").onsubmit = (e) => {
  e.preventDefault();
  fillPlaceOptions(); render(); findPinSpot();
  document.activeElement?.blur?.();
  $("#product-results").closest("section, .card, div")?.scrollIntoView({ behavior: "smooth", block: "start" });
};
// A full pin code with no sellers of its own shows the sellers nearest to it instead,
// within the chosen distance (25 km if none). Its centre comes from PINS or OpenStreetMap.
let pinSpot = null; // { pin, loc } once looked up; loc is null when the pin can't be found
async function findPinSpot() {
  const pin = place().pin;
  if (!/^[1-9]\d{5}$/.test(pin) || pinSpot?.pin === pin || sellers.some((r) => String(r.pin) === pin)) return;
  pinSpot = { pin, loc: PINS[pin] || null };
  if (!pinSpot.loc) {
    const loc = await pinLocation(pin);
    if (pinSpot?.pin !== pin) return;
    pinSpot = { pin, loc };
  }
  fillPlaceOptions(); render();
}
const nearPinMode = (f) => f.pin.length === 6 && pinSpot?.pin === f.pin && pinSpot.loc && !sellers.some((r) => inPlace(r, f));
$("#place-clear").onclick = () => {
  $("#place-form").reset();
  liveLocation = false; here = savedHere;
  $("#f-radius-label").hidden = true;
  $("#here-box").hidden = true;
  $("#loc-msg").textContent = "";
  fillPlaceOptions(); render();
};
let liveLocation = false, savedHere = null, hereName = null;

// Shows sellers near a location: within the chosen distance (25 km to start), with the place
// named in a box, like "📍 You're in Pune, Maharashtra 412207".
async function setHere(loc) {
  here = { lat: loc.lat, lng: loc.lng }; liveLocation = true; hereName = null;
  $("#f-radius-label").hidden = false;
  const box = $("#here-box");
  box.hidden = false;
  $("#here-name").textContent = "📍 Finding where you are…";
  fillPlaceOptions(); render();
  const place = await placeName(here);
  if (here.lat !== loc.lat || here.lng !== loc.lng) return;
  hereName = place;
  $("#here-name").textContent = place ? `📍 You're in ${place.label}` : "📍 Using your location";
  fillPlaceOptions(); render();
}
$("#here-change").onclick = () => locationDialog({
  title: "Where are you?", note: "Drag the pin, or tap the map, to your place. Sellers near it show first.", start: here,
  save: async (loc) => {
    if (!guest) {
      await updateDoc(doc(db, "buyers", auth.currentUser.uid), { lat: loc.lat, lng: loc.lng });
      Object.assign(me, { lat: loc.lat, lng: loc.lng });
      savedHere = { lat: loc.lat, lng: loc.lng };
    }
    setHere(loc);
  }
});

// Distance to a seller. A pin code spans at most about 5 km, so a seller in the shopper's
// own pin code always counts as within 5 km, even without an exact map location.
const away = (s) => {
  const d = km(here, s);
  return hereName?.pin && s.pin === hereName.pin ? Math.min(d, 5) : d;
};
const awayText = (s) => (hereName?.pin && s.pin === hereName.pin && !(km(here, s) <= 5) ? "in your pin code" : fmt(away(s)));
// A guest's view of a seller's contact: "📞 +91 98765 43♥♥♥ · ✉ riy•••@shop.in".
const hearts = `<span class="hearts" aria-hidden="true">♥♥♥</span>`;
const guestContact = (r) => {
  const phone = r.phone7 ? `📞 +91 ${esc(r.phone7.slice(0, 5))} ${esc(r.phone7.slice(5))}${hearts}` : "📞 +91 ••••• ••" + hearts;
  return `<span class="masked" aria-label="Contact partly hidden until you sign in">${phone}${r.emailHint ? ` · ✉ ${esc(r.emailHint)}` : ""}</span>`;
};
const directionsLink = (r) => `https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`;
const whatsappLink = (r, text) => `https://wa.me/91${encodeURIComponent(r.whatsapp)}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

// ---------- Short share links. Only the product's own seller (signed in to shop) gets
// "Generate URL" here; the admin console and the Sellers page have it too.
wireShare($("#product-results"), (id) => products.find((x) => x.id === id && x.sellerId === auth.currentUser?.uid));
// A visit through a short link opens that product once, as soon as the products load.
let linkCode = new URLSearchParams(location.search).get("d");
function openLinked() {
  if (!linkCode) return;
  const p = products.find((x) => shortCode(x.id) === linkCode);
  linkCode = null;
  if (p) openProduct(p);
  else {
    const m = document.createElement("p");
    $("#product-results").before(m);
    show(m, "That product link no longer works: the product is sold or no longer listed. Have a look at what's here instead.", "bad");
  }
}

// A seller can have more than one shop. Shop 1 is listed under the seller's uid, the others under
// uid~shopId; products of those shops carry the shopId.
const listingOf = (p) => p.shopId ? `${p.sellerId}~${p.shopId}` : p.sellerId;
const ownerOf = (listingId) => String(listingId).split("~")[0];
let brochureIds = new Set();
const brochureBtn = (r) => brochureIds.has(r.id) ? `<a class="btn ghost small" href="brochure.html?b=${encodeURIComponent(r.id)}">📖 e-Brochure</a>` : "";

function render() {
  const text = $("#f-text").value.trim().toLowerCase();
  const radius = Number($("#f-radius").value) || Infinity, f = place();
  // A typed state, city or pin code shows every seller there, however far from the shopper.
  // The distance limit applies only to "near me", or around a pin code that has no sellers.
  const typed = Boolean(f.state || f.city || f.pin), nearPin = nearPinMode(f);
  const pinKm = (s) => (s.lat != null ? km(pinSpot.loc, s) : Infinity);
  const shown = (s, d) => nearPin ? pinKm(s) <= (radius === Infinity ? 25 : radius)
    : inPlace(s, f) && (typed || !liveLocation || radius === Infinity || d <= radius);
  const order = (a, b) => (nearPin ? pinKm(a.s || a.r) - pinKm(b.s || b.r) : a.d - b.d);
  const byId = new Map(sellers.map((r) => [r.id, r]));
  const shopItems = kind === "swap" ? [] : products
    // A live product's seller is verified. If their listing isn't synced yet, the product
    // still shows, with the seller name saved on it.
    .map((p) => ({ p, s: byId.get(listingOf(p)) || { ...(byId.get(p.sellerId) || {}), id: listingOf(p), name: p.sellerName || "GiaZoNest seller" } }))
    .map(({ p, s }) => ({ p, s, d: away(s) }))
    .filter(({ p, s, d }) =>
      (!catSel.value || p.category === catSel.value) &&
      (!subSel.value || p.subCategory === subSel.value) &&
      (!typeSel.value || p.type === typeSel.value) &&
      (!text || [p.name, p.description, p.subCategory, p.type, s.name, ...Object.values(p.details || {})].join(" ").toLowerCase().includes(text)) &&
      shown(s, d))
    ;
  // e-Swap items: people selling or swapping their own things. The item carries its own place.
  const swapItems = kind === "shops" ? [] : swaps
    .map((p) => ({ p, s: p, d: away(p), swap: true }))
    .filter(({ p, d }) =>
      (!catSel.value || p.category === catSel.value) &&
      (!subSel.value || p.subCategory === subSel.value) &&
      !typeSel.value &&
      (!text || [p.name, p.description, p.subCategory, p.swapFor, "e-swap"].join(" ").toLowerCase().includes(text)) &&
      shown(p, d));
  const items = [...shopItems, ...swapItems]
    .sort((a, b) => (b.swap || b.p.stock > 0) - (a.swap || a.p.stock > 0) || order(a, b) || a.p.name.localeCompare(b.p.name));
  $("#product-count").textContent = items.length;
  $("#product-note").textContent = items.length ? "In stock first, then nearest" : "";
  $("#product-results").innerHTML = items.length ? items.map(({ p, s, d, swap }) => swap ? `
    <li class="product-tile"><button type="button" class="product-card" data-swap="${esc(p.id)}">
      <span class="thumb-wrap">${p.thumb ? `<img src="${p.thumb}" alt="${esc(p.name)}" loading="lazy">` : `<span class="empty-thumb">No photo</span>`}<span class="chip swap swap-tag">e-Swap</span></span>
      <span class="name">${esc(p.name)}</span>
      <span class="price">${esc(swapPrice(p))}</span>
      <span class="meta"><span class="cond">${esc(p.condition)}</span>${p.deal !== "cash" && p.swapFor ? ` Swap for: ${esc(p.swapFor)}` : ""}</span>
      <span class="meta">Posted by ${esc(p.ownerName || "a GiaZoNest user")}${p.city ? ` · ${esc(p.city)}` : ""}${awayText(p) ? " · " + awayText(p) : ""}</span>
    </button></li>` : `
    <li class="product-tile"><button type="button" class="product-card" data-product="${esc(p.id)}">
      ${p.thumb ? `<img src="${imgUrl(p)}" data-fallback="${p.thumb}" alt="${esc(p.name)}" loading="lazy">` : `<span class="empty-thumb">No photo</span>`}
      <span class="name">${esc(p.name)}</span>
      <span class="price">${rupees(sellingPrice(p))}${p.discount ? ` <s>${rupees(p.price)}</s>` : ""}</span>
      <span class="meta">${p.stock > 0 ? (p.stock <= 5 ? `Only ${p.stock} left` : "In stock") : `<b class="out">Out of stock</b>`}</span>
      <span class="meta">${esc(s.name)}${awayText(s) ? " · " + awayText(s) : ""}</span>
    </button>${!guest && p.sellerId === auth.currentUser?.uid ? shareControls(p) : ""}</li>`).join("")
    : `<li class="empty">${nearPin ? `No products within ${radius === Infinity ? 25 : radius} km of pin ${esc(f.pin)} yet.` : liveLocation && radius !== Infinity && !typed ? `No products within ${radius} km of ${esc(hereName?.city || "you")} yet. Choose a bigger distance, or Clear to see every state.` : "No products match yet. Try another state, city, pin code or category."}</li>`;
  const rows = sellers
    .map((r) => ({ r, d: away(r) }))
    .filter(({ r, d }) =>
      (!catSel.value || r.category === catSel.value) &&
      (!subSel.value || r.subCategory === subSel.value) &&
      (!typeSel.value || r.type === typeSel.value) &&
      (!text || [r.name, r.category, r.subCategory, r.type].join(" ").toLowerCase().includes(text)) &&
      shown(r, d))
    .sort((a, b) => order(a, b) || a.r.name.localeCompare(b.r.name));
  $("#result-count").textContent = rows.length;
  $("#result-note").textContent = here ? "Nearest first" : "";
  $("#results").innerHTML = rows.length ? rows.map(({ r, d }) => `
    <li class="result">
      <div class="result-main">
        <span class="name">${esc(r.name)}</span>
        ${r.owner ? `<span class="meta">Owner: ${esc(r.owner)}</span>` : ""}
        <span class="meta">${esc(r.category)}${r.subCategory ? " › " + esc(r.subCategory) : ""}${r.type ? " › " + esc(r.type) : ""}</span>
        <span class="meta">${[r.city, stateOf(r)].filter(Boolean).map(esc).join(", ")}${r.city || stateOf(r) ? " · " : ""}Pin ${esc(r.pin)}${awayText(r) ? " · " + awayText(r).replace(/km$/, "km away") : ""} · <span class="chip ok">KYC verified</span></span>
        <span class="meta rating">${ratingText(ratingOf(reviews, r.id))}</span>
      </div>
      <div class="result-actions">${brochureBtn(r)}${guest ? `
        ${guestContact(r)}
        <button type="button" class="btn small" data-login>Sign in to contact</button>` : `
        ${ownerOf(r.id) === auth.currentUser?.uid ? `<span class="chip">Your shop</span>` : `<button type="button" class="btn ghost small" data-rate="${esc(r.id)}">${reviews.some((x) => x.sellerId === r.id && x.uid === auth.currentUser?.uid) ? "Edit my rating" : "Rate"}</button>`}
        ${r.whatsapp ? `<a class="btn small" href="${whatsappLink(r)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
        ${r.email ? `<a class="btn ghost small" href="mailto:${esc(r.email)}">Email</a>` : ""}
        ${r.website ? `<a class="btn ghost small" href="${esc(r.website)}" target="_blank" rel="noopener">Website</a>` : ""}
        ${r.lat != null ? `<a class="btn ghost small" href="${directionsLink(r)}" target="_blank" rel="noopener">Directions</a>` : ""}`}
      </div>
    </li>`).join("")
    : `<li class="empty">${nearPin ? `No verified sellers within ${radius === Infinity ? 25 : radius} km of pin ${esc(f.pin)} yet.` : liveLocation && radius !== Infinity && !typed ? `No verified sellers within ${radius} km of ${esc(hereName?.city || "you")} yet. Choose a bigger distance, or Clear to see every state.` : "No verified sellers match. Try another state, city, pin code or category."}</li>`;
}

async function savePlace(fields) {
  if (guest || !auth.currentUser) return;
  try { await updateDoc(doc(db, "buyers", auth.currentUser.uid), fields); } catch { /* the search still works without saving */ }
}

// Live location: the 📍 button, and automatically when the shop opens without a saved location.
function useLiveLocation(auto = false) {
  const msg = $("#loc-msg");
  if (!navigator.geolocation) { msg.textContent = "This browser can't share location. Type your state, city or pin code instead."; return; }
  msg.textContent = "Finding your location…";
  navigator.geolocation.getCurrentPosition((pos) => {
    const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    msg.textContent = "Showing sellers near you. Choose a distance below to see more.";
    setHere(loc);
    savePlace({ lat: loc.lat, lng: loc.lng });
  }, () => { msg.textContent = auto ? "Allow location for this site to see sellers near you first, or type your state, city or pin code."
      : "Location access was blocked. Allow location for this site, or type your state, city or pin code."; },
  { enableHighAccuracy: true, timeout: 10000 });
}
$("#geo-btn").onclick = () => useLiveLocation();
let autoLocated = false;

// Loads what the shop shows. Guests get seller listings without contact details;
// signed-in shoppers get the full public seller records.
let loads = 0; // only the newest load fills the page (a guest load can finish after sign-in)
async function loadShop() {
  const n = ++loads, asGuest = guest;
  $("#guest-actions").hidden = !guest;
  $("#user-actions").hidden = guest;
  $("#guest-note").hidden = !guest;
  $("#results").innerHTML = `<li class="empty">Loading sellers…</li>`;
  try {
    const [pub, prods] = await Promise.all([getDocs(collection(db, asGuest ? "sellerListings" : "publicSellers")),
      getDocs(query(collection(db, "products"), where("live", "==", true)))]);
    const revs = await getDocs(collection(db, "reviews")).catch(() => ({ docs: [] }));
    // Shops with an approved premium e-Brochure get a button to open it.
    const ebs = await getDocs(query(collection(db, "brochures"), where("live", "==", true))).catch(() => ({ docs: [] }));
    // Approved e-Swap items, open to everyone.
    const sw = await getDocs(query(collection(db, "swaps"), where("live", "==", true))).catch(() => ({ docs: [] }));
    brochureIds = new Set(ebs.docs.map((d) => d.id));
    if (n !== loads) return;
    reviews = revs.docs.map((d) => ({ id: d.id, ...d.data() }));
    sellers = pub.docs.map((d) => ({ id: d.id, ...d.data() }));
    products = prods.docs.map((d) => ({ id: d.id, ...d.data() }));
    swaps = sw.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    if (n === loads) $("#results").innerHTML = `<li class="empty">Couldn't load sellers: ${esc(err.message)}</li>`;
    return;
  }
  // The search starts blank; the shopper's saved location only orders results, nearest first.
  const saved = me?.lat != null ? me : PINS[me?.pin];
  savedHere = saved ? { lat: saved.lat, lng: saved.lng } : null;
  if (!liveLocation) here = savedHere;
  fillPlaceOptions();
  render();
  // A signed-in shopper's saved location shows sellers near it, like a detected one.
  if (savedHere && !liveLocation) setHere(savedHere);
  if (!liveLocation && !savedHere && !autoLocated) { autoLocated = true; useLiveLocation(true); }
  openLinked();
}

async function enter(user) {
  try {
    // Only shoppers (accounts with a buyers profile) can sign in here. Seller and partner
    // accounts are turned away, so sellers never see other sellers' contact details.
    const mine = await getDoc(doc(db, "buyers", user.uid));
    if (!mine.exists()) {
      const isSeller = await getDoc(doc(db, "sellers", user.uid)).then((d) => d.exists()).catch(() => false);
      await openAuth("step-signin");
      show($("#si-msg"), isSeller
        ? "This is a seller account. To shop with it too, sign in on the Sellers page, tick \"I also want to shop as a buyer\" and save. Or create a shopper account with a different email."
        : "This account isn't a shopper account. Create a shopper account to contact sellers.", "bad");
      await signOut(auth);
      return;
    }
    me = mine.data();
  } catch (err) {
    // The shop stays open as a guest; the shopper can try signing in again.
    showShop();
    show($("#loc-msg"), `Couldn't load your account (${err.message}). You're browsing as a guest.`, "bad");
    return;
  }
  // Signed-in shoppers have accepted the buyer terms on this device.
  $("#shop-view").hidden = true;
  await termsGate("buyer");
  if (me.termsVersion !== TERMS_VERSION)
    updateDoc(doc(db, "buyers", user.uid), { termsVersion: TERMS_VERSION, termsAcceptedAt: serverTimestamp() }).catch(() => {});
  guest = false;
  $("#who-name").textContent = `Hello, ${user.displayName || user.email}`;
  showShop();
  await loadShop();
}

$("#my-location").onclick = () => locationDialog({
  title: "Your location", note: "Sellers nearest to you show first. Drag the pin, or tap the map, to correct it.", start: me,
  save: async (loc) => {
    await updateDoc(doc(db, "buyers", auth.currentUser.uid), { lat: loc.lat, lng: loc.lng });
    Object.assign(me, { lat: loc.lat, lng: loc.lng });
    savedHere = { lat: loc.lat, lng: loc.lng };
    setHere(savedHere);
  }
});

// ---------- Session
let creating = false, guestLoaded = false;
wireTermsLink("buyer");
// Guests see the shop at once, without waiting for the sign-in check.
loadShop().then(() => (guestLoaded = true));

onAuthStateChanged(auth, (user) => {
  if (creating) return; // the sign-up handler enters once the profile is saved
  if (user && user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
    openAuth("step-signin").then(() => show($("#si-msg"), "That's the admin account. Use the admin console instead.", "bad"));
    signOut(auth);
    return;
  }
  if (user) return enter(user);
  // Signed out: window-shop as a guest. A sign-in screen that is open stays open.
  const wasGuest = guest;
  guest = true; me = null;
  if ($("#auth-view").hidden && $("#terms-view").hidden) showShop();
  if (!wasGuest || !guestLoaded) loadShop();
});

// ---------- Product details
const pv = $("#product-dialog");
let viewing = null;
const closeView = () => { pv.hidden = true; viewing = null; };
$("#pv-close").onclick = closeView;
pv.addEventListener("keydown", (e) => { if (e.key === "Escape") closeView(); });
pv.addEventListener("click", (e) => { if (e.target === pv) closeView(); });
$("#pv-strip").addEventListener("click", (e) => {
  const b = e.target.closest("[data-src]");
  if (!b) return;
  const photo = $("#pv-photo");
  photo.dataset.fallback = b.dataset.alt; photo.src = b.dataset.src;
});

$("#product-results").addEventListener("click", (e) => {
  const id = e.target.closest("[data-product]")?.dataset.product;
  const p = products.find((x) => x.id === id);
  if (p) openProduct(p);
});
// ---------- e-Swap item details
$("#kind-tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-kind]");
  if (!b) return;
  kind = b.dataset.kind;
  $("#kind-tabs").querySelectorAll("[data-kind]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  render();
});
$("#product-results").addEventListener("click", (e) => {
  const id = e.target.closest("[data-swap]")?.dataset.swap;
  const x = swaps.find((y) => y.id === id);
  if (x) openSwap(x);
});
async function openSwap(x) {
  viewing = x;
  $("#pv-name").textContent = x.name;
  $("#pv-price").textContent = swapPrice(x);
  $("#pv-stock").innerHTML = `<span class="chip swap">e-Swap</span> <span class="cond">${esc(x.condition)}</span>`;
  $("#pv-desc").textContent = x.description || "";
  $("#pv-details").innerHTML = [["Category", [x.category, x.subCategory].filter(Boolean).join(" › ")], ["Condition", x.condition],
    ["Deal", DEALS[x.deal]], ["Swap for", x.deal !== "cash" ? x.swapFor : ""]]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  $("#pv-seller").innerHTML = `Posted by <b>${esc(x.ownerName || "a GiaZoNest user")}</b> · ${esc([x.city, stateOf(x)].filter(Boolean).join(", "))} · Pin ${esc(x.pin)}${awayText(x) ? ` · about ${awayText(x).replace(/km$/, "km away")}` : ""}`;
  $("#pv-actions").innerHTML = guest
    ? `<span class="masked">📞 +91 ••••• •••${hearts}</span> <button type="button" class="btn" data-login>Sign in to contact the owner</button>`
    : `<span class="hint">Loading contact…</span>`;
  const photo = $("#pv-photo");
  photo.hidden = !x.thumb; photo.dataset.fallback = ""; photo.src = x.thumb || ""; photo.alt = x.name;
  $("#pv-strip").innerHTML = "";
  pv.hidden = false;
  $("#pv-close").focus();
  const [c, snap] = await Promise.all([
    guest ? null : getDoc(doc(db, "swapContacts", x.id)).catch(() => null),
    getDocs(query(collection(db, "swapPhotos"), where("swapId", "==", x.id))).catch(() => null)]);
  if (viewing !== x) return;
  if (!guest) {
    const wa = c?.exists() ? c.data().whatsapp : "";
    const mine = x.ownerUid === auth.currentUser?.uid;
    $("#pv-actions").innerHTML = mine ? `<span class="chip">Your e-Swap item</span>` : wa
      ? `<a class="btn" href="${whatsappLink({ whatsapp: wa }, `Hi ${x.ownerName || ""}, I saw your ${x.name} (${swapPrice(x)}) on GiaZoNest e-Swap. Is it still available?`)}" target="_blank" rel="noopener">${x.deal === "swap" ? "Offer a swap on WhatsApp" : "Contact on WhatsApp"}</a>`
      : `<span class="hint">Couldn't load the owner's contact. Try again in a moment.</span>`;
  }
  const srcs = snap ? snap.docs.map((d) => d.data()).sort((a, b) => a.n - b.n).map((p) => p.data) : [];
  if (srcs[0]) photo.src = srcs[0];
  $("#pv-strip").innerHTML = srcs.length > 1 ? srcs.map((src, i) => `<li><button type="button" data-src="${src}" data-alt="${src}" aria-label="Photo ${i + 1}"><img src="${src}" alt=""></button></li>`).join("") : "";
}

async function openProduct(p) {
  const s = sellers.find((r) => r.id === listingOf(p)) || sellers.find((r) => r.id === p.sellerId) || {};
  viewing = p;
  const word = itemWord(p.category, p.subCategory);
  $("#pv-name").textContent = p.name;
  $("#pv-price").innerHTML = `${rupees(sellingPrice(p))}${p.discount ? ` <s>${rupees(p.price)}</s> <span class="off">${rupees(p.discount)} off</span>` : ""}`;
  $("#pv-stock").innerHTML = p.stock > 0 ? `${p.stock} ${word}${p.stock === 1 ? "" : "s"} available` : `<b class="out">Out of stock</b>`;
  $("#pv-desc").textContent = p.description || "";
  const labels = Object.fromEntries(fieldsFor(p.category, p.subCategory).map((f) => [f.key, f.label]));
  $("#pv-details").innerHTML = [["Category", [p.subCategory, p.type].filter(Boolean).join(" › ")], ...Object.entries(p.details || {}).map(([k, v]) => [labels[k] || k, v])]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  $("#pv-seller").innerHTML = `Sold by <b>${esc(s.name || p.sellerName)}</b>${s.owner ? ` (${esc(s.owner)})` : ""} · ${ratingText(ratingOf(reviews, s.id || listingOf(p)))}${s.pin ? ` · Pin ${esc(s.pin)}` : ""}${awayText(s) ? ` · ${awayText(s).replace(/km$/, "km away")}` : ""} · <span class="chip ok">KYC verified</span>`;
  $("#pv-actions").innerHTML = guest ? `${guestContact(s)}
    <button type="button" class="btn" data-login>Sign in to buy or contact the seller</button>` : [
    s.whatsapp && p.stock > 0 ? `<a class="btn" href="${whatsappLink(s, `Hi ${s.name}, I'd like to buy ${p.name} (${rupees(sellingPrice(p))}) that I saw on GiaZoNest.`)}" target="_blank" rel="noopener">Buy on WhatsApp</a>` : "",
    s.whatsapp && p.stock <= 0 ? `<a class="btn ghost" href="${whatsappLink(s, `Hi ${s.name}, will ${p.name} be back in stock?`)}" target="_blank" rel="noopener">Ask on WhatsApp</a>` : "",
    s.email ? `<a class="btn ghost" href="mailto:${esc(s.email)}?subject=${encodeURIComponent(p.name + " on GiaZoNest")}">Email seller</a>` : ""
  ].join("");
  const photo = $("#pv-photo");
  // Photos show from their https:// address (so "Copy image address" gives a real link),
  // or from the saved copy until the site has published them.
  photo.hidden = !p.thumb; photo.dataset.fallback = p.thumb || ""; photo.src = p.thumb ? imgUrl(p) : ""; photo.alt = p.name;
  $("#pv-strip").innerHTML = "";
  pv.hidden = false;
  $("#pv-close").focus();
  if (!p.photoCount) return;
  try {
    const snap = await getDocs(query(collection(db, "productImages"), where("productId", "==", p.id)));
    if (viewing !== p) return;
    const srcs = snap.docs.map((d) => d.data()).sort((a, b) => a.n - b.n).map((x) => x.data);
    // The full-size saved photo replaces the small cover if the https:// one isn't published yet.
    if (srcs[0]) { if (photo.src.startsWith("data:")) photo.src = srcs[0]; else photo.dataset.fallback = srcs[0]; }
    $("#pv-strip").innerHTML = srcs.length > 1 ? srcs.map((src, i) => `<li><button type="button" data-src="${imgUrl(p, i)}" data-alt="${src}" aria-label="Photo ${i + 1}"><img src="${imgUrl(p, i)}" data-fallback="${src}" alt=""></button></li>`).join("") : "";
  } catch { /* the cover thumbnail is still shown */ }
}

// ---------- Ratings and feedback
const rd = $("#rate-dialog");
let rating = null; // the seller being rated
const myReview = (sellerId) => reviews.find((x) => x.sellerId === sellerId && x.uid === auth.currentUser?.uid);
function renderReviews() {
  const list = reviews.filter((x) => x.sellerId === rating.id)
    .sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
  $("#rate-summary").textContent = ratingText(ratingOf(reviews, rating.id));
  $("#rate-list").innerHTML = list.length ? list.map((x) => `<li>
      <span class="stars-static" aria-label="${x.stars} out of 5">${starString(x.stars)}</span>
      <b>${esc(x.name || "Shopper")}</b>${x.uid === auth.currentUser?.uid ? " <span class=\"hint\">(you)</span>" : ""}
      ${x.text ? `<p>${esc(x.text)}</p>` : ""}
    </li>`).join("") : `<li class="empty">No reviews yet. Be the first.</li>`;
}
const closeRate = () => { rd.hidden = true; rating = null; };
$("#results").addEventListener("click", (e) => {
  const id = e.target.closest("[data-rate]")?.dataset.rate;
  rating = sellers.find((r) => r.id === id);
  if (!rating) return;
  const mine = myReview(id);
  $("#rate-form").reset();
  $("#rate-msg").hidden = true;
  $("#rate-title").textContent = `Rate ${rating.name}`;
  if (mine) { $(`#star-${mine.stars}`).checked = true; $("#rate-text").value = mine.text || ""; }
  $("#rate-delete").hidden = !mine;
  $("#rate-save").textContent = mine ? "Update review" : "Post review";
  renderReviews();
  rd.hidden = false;
  $(`#star-${mine?.stars || 5}`).focus();
});
$("#rate-cancel").onclick = closeRate;
rd.addEventListener("keydown", (e) => { if (e.key === "Escape") closeRate(); });

$("#rate-form").onsubmit = async (e) => {
  e.preventDefault();
  const m = $("#rate-msg"), stars = Number(document.querySelector("#rate-form [name=stars]:checked")?.value || 0);
  if (!stars) return show(m, "Tap a star to rate this seller.", "bad");
  const uid = auth.currentUser.uid, mine = myReview(rating.id);
  const data = { sellerId: rating.id, uid, name: (me?.name || auth.currentUser.displayName || "Shopper").slice(0, 60),
    stars, text: $("#rate-text").value.trim(), updatedAt: serverTimestamp(), createdAt: mine?.createdAt || serverTimestamp() };
  $("#rate-save").disabled = true;
  try {
    await setDoc(doc(db, "reviews", `${rating.id}_${uid}`), data);
    reviews = reviews.filter((x) => x !== mine).concat({ id: `${rating.id}_${uid}`, ...data, updatedAt: { seconds: Date.now() / 1000 } });
    show(m, "Thanks! Your review is posted.", "ok");
    $("#rate-delete").hidden = false;
    $("#rate-save").textContent = "Update review";
    renderReviews();
    render();
  } catch (err) { show(m, `Couldn't post your review: ${err.message}`, "bad"); }
  finally { $("#rate-save").disabled = false; }
};
$("#rate-delete").onclick = async () => {
  const mine = myReview(rating.id);
  if (!mine || !confirm("Delete your review of this seller?")) return;
  try {
    await deleteDoc(doc(db, "reviews", mine.id));
    reviews = reviews.filter((x) => x !== mine);
    closeRate();
    render();
  } catch (err) { show($("#rate-msg"), `Couldn't delete: ${err.message}`, "bad"); }
};
