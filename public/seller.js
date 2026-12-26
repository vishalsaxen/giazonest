import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updateProfile, signOut, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, getDocs, getDoc, doc, setDoc, updateDoc, deleteDoc, writeBatch, query, where,
  serverTimestamp, increment
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, SUPER_ADMIN_EMAIL } from "./firebase-config.js?v=dev";
import "./formats.js?v=dev";
import { PINS } from "./pincodes.js?v=dev";
import { mapPicker, fillPlace } from "./location-map.js?v=dev";
import { CATEGORIES, subsOf, typesOf } from "./categories.js?v=dev";
import { checkContact } from "./contacts.js?v=dev";
import { checkKyc, readKyc, fillKyc, wireKycSkips } from "./kyc.js?v=dev";
import { fieldsFor, stockLabel, itemWord, sellingPrice, rupees, reviewOf } from "./product-fields.js?v=dev";
import { shrink, thumb, shrinkPage } from "./photos.js?v=dev";
import { openFlipbook } from "./flipbook.js?v=dev";
import { shareControls, wireShare } from "./share-link.js?v=dev";
import { fillStates, autofillFromPin, stateFromPin } from "./places.js?v=dev";
import { termsGate, wireTermsLink, TERMS_VERSION } from "./terms.js?v=dev";
import { ratingOf, ratingText, starString } from "./ratings.js?v=dev";
import { openEswap, closeEswap } from "./eswap.js?v=dev";

const $ = (s) => document.querySelector(s);
if (firebaseConfig.apiKey.startsWith("PASTE")) {
  $("#setup-dialog").hidden = false;
  throw new Error("Fill in public/firebase-config.js");
}
// Its own named app, so the seller's sign-in never mixes with the admin's or a shopper's.
const app = initializeApp(firebaseConfig, "seller");
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- Helpers
const show = (el, text, kind) => { el.textContent = text; el.className = "msg " + (kind || ""); el.hidden = false; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const opt = (v, label = v) => { const o = document.createElement("option"); o.value = v; o.textContent = label; return o; };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PHOTOS = 20;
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
  "auth/invalid-email": "That email doesn't look right. Check for typos.",
  "auth/email-already-in-use": "An account with this email already exists. Sign in instead.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes or reset your password.",
  "auth/network-request-failed": "Can't reach the server. Check your connection and try again."
}[e.code] || e.message);

// ---------- Sign in, create account, reset
const steps = ["step-signin", "step-signup", "step-forgot"];
const step = (id) => steps.forEach((s) => (document.getElementById(s).hidden = s !== id));
$("#go-signup").onclick = () => step("step-signup");
$("#go-forgot").onclick = () => { $("#fg-email").value = $("#si-email").value.trim(); step("step-forgot"); };
document.querySelectorAll(".back").forEach((b) => (b.onclick = () => step("step-signin")));
$("#si-show").onchange = (e) => ($("#si-pass").type = e.target.checked ? "text" : "password");

$("#signin-form").onsubmit = async (e) => {
  e.preventDefault();
  const email = $("#si-email").value.trim().toLowerCase(), pw = $("#si-pass").value, m = $("#si-msg");
  if (!email || !pw) return show(m, "Enter your email and password.", "bad");
  if (!EMAIL.test(email)) return show(m, "That email doesn't look right. Check for typos.", "bad");
  try { await signInWithEmailAndPassword(auth, email, pw); $("#si-pass").value = ""; m.hidden = true; }
  catch (err) { show(m, authError(err), "bad"); }
};

$("#signup-form").onsubmit = async (e) => {
  e.preventDefault();
  const m = $("#su-msg"), owner = $("#su-owner").value.trim();
  const email = $("#su-email").value.trim().toLowerCase(), pw = $("#su-pass").value;
  if (!owner) return show(m, "Enter your name.", "bad");
  if (!EMAIL.test(email)) return show(m, "That email doesn't look right.", "bad");
  if (email === SUPER_ADMIN_EMAIL.toLowerCase()) return show(m, "This email belongs to the admin account. Use a different email.", "bad");
  if (!RULES.every(([, f]) => f(pw))) return show(m, "Your password doesn't meet every rule above.", "bad");
  if (pw !== $("#su-confirm").value) return show(m, "The two passwords don't match.", "bad");
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pw);
    await updateProfile(cred.user, { displayName: owner });
    $("#who-name").textContent = `${owner} · ${email}`;
  } catch (err) { show(m, authError(err), "bad"); }
};

$("#forgot-form").onsubmit = async (e) => {
  e.preventDefault();
  const email = $("#fg-email").value.trim().toLowerCase(), m = $("#fg-msg");
  if (!EMAIL.test(email)) return show(m, "Enter the email on your account.", "bad");
  try {
    await sendPasswordResetEmail(auth, email);
    step("step-signin");
    show($("#si-msg"), `If ${email} has an account, a reset link is on its way.`, "ok");
  } catch (err) { show(m, authError(err), "bad"); }
};
$("#sign-out").onclick = () => signOut(auth);

// ---------- e-Swap: a ticked box opens e-Swap (sell or swap your own things) instead of the
// seller dashboard. Unticked, everything works as before. Remembered on this device.
const esCheck = $("#es-check");
const syncEswapLabels = () => {
  $("#si-btn").textContent = esCheck.checked ? "Sign in to e-Swap" : "Sign in";
  $("#su-btn").textContent = esCheck.checked ? "Create account for e-Swap" : "Create account";
};
try { esCheck.checked = localStorage.getItem("gz-eswap") === "1"; } catch { /* default unticked */ }
esCheck.onchange = () => {
  try { localStorage.setItem("gz-eswap", esCheck.checked ? "1" : "0"); } catch { /* still works for this visit */ }
  syncEswapLabels();
};
syncEswapLabels();
$("#es-sign-out").onclick = () => signOut(auth);

// ---------- Shop details
// `shop` is the seller's record at sellers/{uid}. It holds the seller's own details (name, KYC,
// status) once, plus their first shop in its top-level fields (so sellers from before
// multi-shop keep working as shop 1). Any more shops are in its `shops` list, each with its own
// name, category, address and contact. Products carry a shopId for those extra shops.
let me = null, shop = null, buyer = null, products = [];
let curId = "main"; // the shop being shown: "main" (shop 1), an extra shop's id, or "new"
const MAX_SHOPS = 10;
const SHOP_KEYS = ["name", "category", "subCategory", "type", "pin", "state", "city", "email", "whatsapp", "website", "lat", "lng", "locSource"];
const pickShop = (r) => Object.fromEntries(SHOP_KEYS.filter((k) => r[k] !== undefined).map((k) => [k, r[k]]));
const allShops = () => shop ? [{ id: "main", ...pickShop(shop) }, ...(shop.shops || [])] : [];
const curShop = () => allShops().find((x) => x.id === curId) || null;
const shopOf = (p) => p.shopId || "main";
// The ids shoppers' ratings are saved under: the seller's uid for shop 1, uid~shopId for the others.
const listingIds = () => allShops().map((x) => x.id === "main" ? me.uid : `${me.uid}~${x.id}`);
const chip = { "Verified": "ok", "Pending KYC": "warn", "Suspended": "bad", "KYC Rejected": "bad" };
const catSel = $("#sh-cat"), subSel = $("#sh-sub"), typeSel = $("#sh-type");
Object.keys(CATEGORIES).forEach((c) => catSel.append(opt(c)));
const fillTypes = (value = "") => {
  const types = typesOf(catSel.value, subSel.value);
  typeSel.replaceChildren(opt("", "Select type"), ...types.map((x) => opt(x)));
  typeSel.value = value;
  $("#sh-type-label").hidden = !types.length;
};
const fillSubs = (sub = "", type = "") => {
  const subs = subsOf(catSel.value);
  subSel.replaceChildren(opt("", subs.length ? "Select sub-category" : "Select a category first"), ...subs.map((x) => opt(x)));
  subSel.disabled = !subs.length;
  subSel.value = sub;
  fillTypes(type);
};
catSel.onchange = () => fillSubs();
subSel.onchange = () => fillTypes();
wireKycSkips("sk-");
fillStates($("#sh-state"));
autofillFromPin($("#sh-pin"), $("#sh-state"), $("#sh-city"), (t) => ($("#sh-city-note").textContent = t));

// The shop's place on the map: found by the browser, and the seller can drag the pin to correct it.
const shopMap = mapPicker($("#sh-map"), { hint: "Helps shoppers nearby find you. Drag the pin, or tap the map, to correct it.",
  onPlace: (place) => fillPlace(place, { pin: $("#sh-pin"), state: $("#sh-state"), city: $("#sh-city") }) });
$("#sh-pin").addEventListener("input", () => {
  // Until the seller has a detected or hand-placed location, the map follows the pin code.
  const loc = PINS[$("#sh-pin").value.trim()], cur = shopMap.get();
  if (loc && (!cur || cur.source === "pin")) shopMap.set(loc, "pin", 14);
});

function showStatus() {
  const s = shop?.status, b = $("#status-banner");
  $("#shop-status").textContent = s || "Not set up";
  $("#shop-status").className = "chip " + (chip[s] || "warn");
  const text = !shop ? "Fill in your shop details and save them. Then you can add products."
    : s === "Verified" ? "Your KYC is verified. Your shop and approved products are visible on the GiaZoNest shop. New or edited products wait for GiaZoNest to approve them; adding or changing photos of an approved product doesn't."
    : s === "KYC Rejected" ? `GiaZoNest couldn't verify your KYC${shop.kycNote ? `: ${shop.kycNote}` : "."} Fix the details below and save to send them again.`
    : s === "Suspended" ? "Your shop is suspended. Contact GiaZoNest to find out why."
    : "GiaZoNest is checking your KYC. You can add products now; shoppers will see them once you're verified.";
  show(b, text, s === "Verified" ? "ok" : s === "KYC Rejected" || s === "Suspended" ? "bad" : "");
  // Verified KYC numbers are locked; changing them needs a fresh check by GiaZoNest.
  const locked = s === "Verified" || s === "Suspended";
  $("#kyc-box").disabled = locked;
  $("#kyc-help").textContent = locked
    ? "Your KYC details are locked after verification. To change them, contact GiaZoNest."
    : "GiaZoNest checks these before your shop goes live. If you don't have one, tick \"Not available\".";
  $("#products-panel").hidden = !shop || curId === "new";
  $("#ratings-panel").hidden = !shop;
  $("#kyc-shared").hidden = !(allShops().length > 1 || curId === "new");
}

function renderTabs() {
  const list = allShops(), tabs = $("#shop-tabs");
  tabs.hidden = !shop;
  if (!shop) return;
  tabs.innerHTML = list.map((x, i) => `<button type="button" class="tab" role="tab" data-shop="${esc(x.id)}" aria-selected="${x.id === curId}">
      ${esc(x.name || `Shop ${i + 1}`)} <small>${esc(x.category || "")}</small></button>`).join("")
    + (list.length < MAX_SHOPS ? `<button type="button" class="tab add" role="tab" data-shop="new" aria-selected="${curId === "new"}">+ Add another shop</button>` : "");
  const i = list.findIndex((x) => x.id === curId);
  $("#shop-form-h").textContent = curId === "new" ? `New shop (shop ${list.length + 1})`
    : list.length > 1 ? `Shop ${i + 1} details` : "Shop details";
  $("#sh-cancel").hidden = curId !== "new";
  $("#sh-remove").hidden = curId === "main" || curId === "new";
  $("#sh-save").textContent = curId === "new" ? "Add this shop" : "Save shop details";
  const cs = curShop();
  $("#products-title").textContent = cs && list.length > 1 ? `Products in ${cs.name}` : "Products";
}

function pickTab(id) {
  if (id === curId) return;
  curId = id;
  $("#sh-msg").hidden = true;
  fillShop();
  renderTabs();
  showStatus();
  renderProducts();
  if (id === "new") {
    show($("#sh-msg"), "Fill in this shop's name, category, address and contact. Your KYC details below are already filled in from before, so you don't need to type them again.", "");
    $("#sh-name").focus();
  }
}
$("#shop-tabs").addEventListener("click", (e) => {
  const id = e.target.closest("[data-shop]")?.dataset.shop;
  if (id) pickTab(id);
});
$("#sh-cancel").onclick = () => pickTab("main");
$("#sh-remove").onclick = async () => {
  const cs = curShop(), m = $("#sh-msg");
  if (!cs || cs.id === "main") return;
  const n = products.filter((p) => shopOf(p) === cs.id).length;
  if (n) return show(m, `${cs.name} still has ${n} product${n === 1 ? "" : "s"}. Delete ${n === 1 ? "it" : "them"} first, then remove the shop.`, "bad");
  if (!confirm(`Remove ${cs.name}? Your other shops and your KYC details stay as they are.`)) return;
  try {
    const ref = doc(db, "sellers", me.uid);
    await updateDoc(ref, { shops: (shop.shops || []).filter((x) => x.id !== cs.id), updatedAt: serverTimestamp() });
    shop = (await getDoc(ref)).data();
    curId = "main";
    fillShop(); renderTabs(); showStatus(); renderProducts();
    show($("#sh-msg"), `${cs.name} is removed.`, "ok");
  } catch (err) { show(m, `Couldn't remove the shop: ${err.message}`, "bad"); }
};

function fillShop() {
  // A new shop starts blank, except the contact details, which are often the same.
  const first = shop || {};
  const r = curId === "new" ? { email: first.email, whatsapp: first.whatsapp, website: first.website } : curShop() || {};
  $("#sh-name").value = r.name || "";
  catSel.value = r.category || "";
  fillSubs(r.subCategory || "", r.type || "");
  $("#sh-pin").value = r.pin || "";
  $("#sh-state").value = r.state || stateFromPin(r.pin) || "";
  $("#sh-city").value = r.city || "";
  $("#sh-email").value = r.email || me.email || "";
  $("#sh-whatsapp").value = r.whatsapp || "";
  $("#sh-website").value = r.website || "";
  fillKyc("sk-", first.kyc || {});
  $("#sh-buyer").checked = !!buyer;
  // A location the seller detected or placed is shown as saved. Shops saved before the map
  // (or only with a pin code's centre) get their location detected now.
  if (r.lat != null && (r.locSource === "gps" || r.locSource === "map")) shopMap.set(r, "saved");
  else { shopMap.clear(); if (PINS[r.pin]) shopMap.set(PINS[r.pin], "pin", 14); shopMap.detect(); }
}

// ---------- Shopping as a buyer too
// Only when the seller ticks the box: a buyers/{uid} profile lets this same login (which the
// seller may share with family) into the shop. Unticking removes it again.
async function syncBuyer(data) {
  const ref = doc(db, "buyers", me.uid);
  if ($("#sh-buyer").checked && !buyer) {
    const phone = String(data.whatsapp || shop?.whatsapp || "").replace(/\D/g, "").slice(-10);
    await setDoc(ref, {
      name: data.owner || shop?.name || "", email: me.email, phone: /^[6-9]\d{9}$/.test(phone) ? phone : "",
      pin: data.pin ?? shop?.pin, lat: data.lat ?? shop?.lat ?? null, lng: data.lng ?? shop?.lng ?? null,
      orders: 0, status: "New", fromSeller: true, createdAt: serverTimestamp()
    });
    buyer = (await getDoc(ref)).data();
  } else if (!$("#sh-buyer").checked && buyer) {
    await deleteDoc(ref);
    buyer = null;
  }
}

$("#shop-form").onsubmit = async (e) => {
  e.preventDefault();
  const m = $("#sh-msg");
  const name = $("#sh-name").value.trim(), category = catSel.value, subCategory = subSel.value, type = typeSel.value;
  const pin = $("#sh-pin").value.trim();
  if (!name) return show(m, "Enter your shop name.", "bad");
  if (!category || !subCategory) return show(m, "Choose a category and a sub-category.", "bad");
  if (typesOf(category, subCategory).length && !type) return show(m, "Choose a type.", "bad");
  if (!/^[1-9]\d{5}$/.test(pin)) return show(m, "Enter your shop's 6-digit pin code.", "bad");
  const state = $("#sh-state").value, city = $("#sh-city").value.trim();
  if (!state) return show(m, "Choose your state.", "bad");
  if (!city) return show(m, "Enter your city.", "bad");
  const contact = { email: $("#sh-email").value.trim().toLowerCase(), whatsapp: $("#sh-whatsapp").value.trim(), website: $("#sh-website").value.trim() };
  const badContact = checkContact(contact);
  if (badContact) return show(m, badContact.replace("the seller's", "your"), "bad");
  const picked = shopMap.get();
  const loc = picked || PINS[pin] || null;
  if (!loc) return show(m, "Set your shop's location: tap \"Detect my location\" or tap the map to place the pin.", "bad");
  const locSource = !picked ? "pin" : picked.source === "saved" ? curShop()?.locSource || "map" : picked.source;
  const shopData = { name, category, subCategory, type: type || null, pin, state, city, ...contact,
    lat: loc.lat, lng: loc.lng, locSource };
  // The seller's own details, kept once for all their shops.
  const data = { owner: me.displayName || "", loginEmail: me.email,
    alsoBuyer: $("#sh-buyer").checked, updatedAt: serverTimestamp() };
  let newId = null;
  if (!shop || curId === "main") Object.assign(data, shopData);
  else {
    const shops = [...(shop.shops || [])];
    if (curId === "new") {
      if (allShops().length >= MAX_SHOPS) return show(m, `You can have up to ${MAX_SHOPS} shops.`, "bad");
      newId = "s" + Date.now().toString(36);
      shops.push({ id: newId, ...shopData });
    } else {
      const i = shops.findIndex((x) => x.id === curId);
      if (i < 0) return show(m, "This shop was removed. Reload the page.", "bad");
      shops[i] = { id: curId, ...shopData };
    }
    data.shops = shops;
  }
  if (shop?.termsVersion !== TERMS_VERSION) Object.assign(data, { termsVersion: TERMS_VERSION, termsAcceptedAt: serverTimestamp() });
  const locked = shop && (shop.status === "Verified" || shop.status === "Suspended");
  if (!locked) {
    const kyc = readKyc("sk-");
    const badKyc = checkKyc(kyc, false, "sk-");
    if (badKyc) return show(m, badKyc, "bad");
    data.kyc = kyc;
    if (shop?.status === "KYC Rejected") data.status = "Pending KYC";
  }
  $("#sh-save").disabled = true;
  try {
    const ref = doc(db, "sellers", me.uid);
    if (shop) await updateDoc(ref, data);
    else await setDoc(ref, { ...data, status: "Pending KYC", ownerUid: me.uid, createdAt: serverTimestamp() });
    const first = !shop;
    shop = (await getDoc(ref)).data();
    if (newId) curId = newId;
    if (!locked) fillKyc("sk-", shop.kyc || {});
    renderTabs();
    showStatus();
    renderProducts();
    show(m, newId ? `${name} is added. Now add its products below.` : "Saved.", "ok");
    if (first) {
      await loadProducts().catch(() => {});
      loadReviews().catch(() => {});
      loadBrochures().catch(() => {});
    }
  } catch (err) { $("#sh-save").disabled = false; return show(m, `Couldn't save: ${err.message}`, "bad"); }
  const wasBuyer = !!buyer;
  try {
    await syncBuyer(data);
    if (!!buyer !== wasBuyer) show(m, buyer
      ? "Saved. You can now also sign in on the GiaZoNest shop with this email and password to buy."
      : "Saved. This is a seller-only account again, so it can't sign in on the shop.", "ok");
  } catch (err) {
    $("#sh-buyer").checked = wasBuyer;
    show(m, `Your shop is saved, but the buyer setting couldn't be changed: ${err.message}`, "bad");
  } finally { $("#sh-save").disabled = false; }
};

// ---------- Ratings from shoppers
async function loadReviews() {
  const names = new Map(allShops().map((x, i) => [listingIds()[i], x.name]));
  const snap = await getDocs(query(collection(db, "reviews"), where("sellerId", "in", [...names.keys()])));
  const many = names.size > 1;
  const list = snap.docs.map((d) => d.data()).sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
  $("#rating-count").textContent = list.length;
  $("#rating-avg").textContent = list.length ? ratingText(ratingOf(list.map((x) => ({ ...x, sellerId: me.uid })), me.uid)) : "";
  $("#rating-list").innerHTML = list.length ? list.map((x) => `<li>
      <span class="stars-static" aria-label="${x.stars} out of 5">${starString(x.stars)}</span> <b>${esc(x.name || "Shopper")}</b>${many ? ` <span class="hint">for ${esc(names.get(x.sellerId) || "")}</span>` : ""}
      ${x.text ? `<p>${esc(x.text)}</p>` : ""}
    </li>`).join("") : `<li class="empty">No ratings yet. Shoppers can rate you once your shop is verified.</li>`;
}

// ---------- Products
// Products show on the shop only while the seller is verified (publicSellers has their listing)
// and GiaZoNest has approved the product.
const isLive = async (p) => reviewOf(p) === "Approved" && (await getDoc(doc(db, "publicSellers", me.uid))).exists();
const reviewChip = (p) => {
  const r = reviewOf(p);
  if (r === "Pending") return `<span class="chip warn">KYC Pending</span>`;
  if (r === "Rejected") return `<span class="chip bad">Not approved</span>`;
  return shop?.status === "Verified" ? `<span class="chip ok">Live</span>` : "";
};

async function loadProducts() {
  const snap = await getDocs(query(collection(db, "products"), where("sellerId", "==", me.uid)));
  products = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
  renderProducts();
}

function renderProducts() {
  renderBrochure();
  const mine = products.filter((p) => shopOf(p) === curId);
  $("#product-count").textContent = mine.length;
  const waiting = mine.some((p) => reviewOf(p) !== "Approved");
  $("#products-note").textContent = !mine.length ? "No products yet. Add your first one with photos, price and stock."
    : (waiting ? "GiaZoNest checks every new or edited product. Shoppers can't see items marked KYC Pending until they're approved. " : "")
      + "Tap \"Sold 1\" when you sell an item, so your stock stays right.";
  $("#product-list").innerHTML = mine.map((p) => {
    const sp = sellingPrice(p), word = itemWord(p.category, p.subCategory);
    return `<li class="product">
      ${p.thumb ? `<img src="${p.thumb}" alt="" class="product-thumb">` : `<div class="product-thumb empty-thumb">No photo</div>`}
      <div class="product-main">
        <span class="name">${esc(p.name)}</span> ${reviewChip(p)}
        <span class="price">${rupees(sp)}${p.discount ? ` <s>${rupees(p.price)}</s> <span class="off">${rupees(p.discount)} off</span>` : ""}</span>
        <span class="meta">${p.stock > 0 ? `${p.stock} ${word}${p.stock === 1 ? "" : "s"} left` : `<b class="out">Out of stock</b>`} · ${p.sold || 0} sold · ${p.photoCount || 0} photo${p.photoCount === 1 ? "" : "s"}</span>
        ${reviewOf(p) === "Rejected" ? `<span class="meta out">GiaZoNest didn't approve this${p.reviewNote ? `: ${esc(p.reviewNote)}` : "."} Edit and save it to send it again.</span>` : ""}
      </div>
      <div class="product-actions">
        <button type="button" class="btn small" data-sold="${esc(p.id)}"${p.stock > 0 ? "" : " disabled"}>Sold 1</button>
        <button type="button" class="btn ghost small" data-edit="${esc(p.id)}">Edit</button>
      </div>
      ${shareControls(p)}
    </li>`;
  }).join("");
}

wireShare($("#product-list"), (id) => products.find((p) => p.id === id));
$("#product-list").addEventListener("click", async (e) => {
  const sold = e.target.closest("[data-sold]")?.dataset.sold;
  const edit = e.target.closest("[data-edit]")?.dataset.edit;
  if (edit) return openProduct(products.find((p) => p.id === edit));
  if (!sold) return;
  const p = products.find((x) => x.id === sold);
  if (!p || p.stock < 1) return;
  e.target.disabled = true;
  try {
    await updateDoc(doc(db, "products", p.id), { stock: increment(-1), sold: increment(1), live: await isLive(p), updatedAt: serverTimestamp() });
    p.stock -= 1; p.sold = (p.sold || 0) + 1;
    renderProducts();
  } catch (err) { e.target.disabled = false; alert(`Couldn't update stock: ${err.message}`); }
});

// Product dialog
const pd = $("#product-dialog");
const pSub = $("#pd-sub"), pType = $("#pd-type");
// photos: data URLs, first is the cover. pShop: the shop the product is in.
let editing = null, photos = [], pShop = null;

function fillProductTypes(value = "") {
  const types = typesOf(pShop.category, pSub.value);
  pType.replaceChildren(opt("", "Select type"), ...types.map((x) => opt(x)));
  pType.value = value;
  $("#pd-type-label").hidden = !types.length;
}
function fillProductFields(details = {}) {
  const fields = fieldsFor(pShop.category, pSub.value);
  $("#pd-fields").innerHTML = fields.map((f) => f.options
    ? `<label for="pf-${f.key}">${esc(f.label)}<select id="pf-${f.key}" data-field="${f.key}"><option value="">Choose</option>${f.options.map((o) => `<option${details[f.key] === o ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`
    : `<label for="pf-${f.key}">${esc(f.label)}<input id="pf-${f.key}" type="text" maxlength="${f.maxlength || 80}"${f.format ? ` data-format="${f.format}" inputmode="numeric"` : ""} data-field="${f.key}" placeholder="${esc(f.hint || "")}" value="${esc(details[f.key] || "")}"></label>`).join("");
  $("#pd-stock-label").textContent = stockLabel(pShop.category, pSub.value);
}
pSub.onchange = () => { fillProductTypes(); fillProductFields(readFields()); };
const readFields = () => Object.fromEntries([...document.querySelectorAll("#pd-fields [data-field]")]
  .map((el) => [el.dataset.field, el.value.trim()]).filter(([, v]) => v));

const updateSp = () => {
  const price = Number($("#pd-price").value) || 0, discount = Number($("#pd-discount").value) || 0;
  $("#pd-sp").textContent = rupees(Math.max(0, price - discount));
};
$("#pd-price").oninput = updateSp;
$("#pd-discount").oninput = updateSp;
$("#pd-desc").oninput = () => ($("#pd-desc-count").textContent = $("#pd-desc").value.length);

function renderPhotos() {
  $("#pd-photo-count").textContent = `${photos.length} of ${MAX_PHOTOS}`;
  $("#pd-photo-btn").hidden = photos.length >= MAX_PHOTOS;
  $("#pd-previews").innerHTML = photos.map((src, i) => `<li>
    <img src="${src}" alt="Photo ${i + 1}">
    ${i === 0 ? `<span class="cover">Cover</span>` : `<button type="button" class="photo-btn" data-cover="${i}" title="Make cover">★</button>`}
    <button type="button" class="photo-btn remove" data-remove="${i}" aria-label="Remove photo ${i + 1}">×</button>
  </li>`).join("");
}
$("#pd-previews").addEventListener("click", (e) => {
  const rm = e.target.dataset.remove, cover = e.target.dataset.cover;
  if (rm !== undefined) photos.splice(Number(rm), 1);
  if (cover !== undefined) photos.unshift(...photos.splice(Number(cover), 1));
  renderPhotos();
});
$("#pd-photos").onchange = async (e) => {
  const files = [...e.target.files].slice(0, MAX_PHOTOS - photos.length), m = $("#pd-msg");
  if (e.target.files.length > files.length) show(m, `Only ${MAX_PHOTOS} photos per product. The extra ones were skipped.`, "");
  for (const f of files) {
    try { photos.push(await shrink(f)); renderPhotos(); }
    catch (err) { show(m, err.message, "bad"); }
  }
  e.target.value = "";
};

async function openProduct(p = null) {
  editing = p;
  pShop = allShops().find((x) => x.id === (p ? shopOf(p) : curId)) || allShops()[0];
  photos = [];
  $("#product-form").reset();
  $("#pd-msg").hidden = true;
  $("#pd-title").textContent = p ? `Edit ${p.name}` : "Add a product";
  $("#pd-delete").hidden = !p;
  pSub.replaceChildren(opt("", "Select sub-category"), ...subsOf(pShop.category).map((x) => opt(x)));
  pSub.value = p?.subCategory || pShop.subCategory || "";
  fillProductTypes(p?.type || (pSub.value === pShop.subCategory ? pShop.type || "" : ""));
  fillProductFields(p?.details || {});
  $("#pd-name").value = p?.name || "";
  $("#pd-desc").value = p?.description || "";
  $("#pd-desc-count").textContent = $("#pd-desc").value.length;
  $("#pd-price").value = p ? p.price : "";
  $("#pd-discount").value = p?.discount || "";
  $("#pd-stock").value = p ? p.stock : "";
  $("#pd-sold").textContent = p?.sold || 0;
  updateSp();
  renderPhotos();
  pd.hidden = false;
  $("#pd-name").focus();
  if (p?.photoCount) {
    $("#pd-photo-count").textContent = "Loading photos…";
    const snap = await getDocs(query(collection(db, "productImages"), where("sellerId", "==", me.uid), where("productId", "==", p.id)));
    if (editing !== p) return;
    photos = snap.docs.map((d) => d.data()).sort((a, b) => a.n - b.n).map((x) => x.data);
    renderPhotos();
  }
}
const sameDetails = (a = {}, b = {}) => {
  const ka = Object.keys(a || {}).filter((k) => a[k]), kb = Object.keys(b || {}).filter((k) => b[k]);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
};
const closeProduct = () => { pd.hidden = true; editing = null; photos = []; };
$("#add-product").onclick = () => openProduct();
$("#pd-cancel").onclick = closeProduct;
pd.addEventListener("keydown", (e) => { if (e.key === "Escape") closeProduct(); });

$("#product-form").onsubmit = async (e) => {
  e.preventDefault();
  const m = $("#pd-msg");
  const name = $("#pd-name").value.trim(), subCategory = pSub.value, type = pType.value;
  const price = Number($("#pd-price").value), discount = Number($("#pd-discount").value || 0), stock = Number($("#pd-stock").value);
  if (!name) return show(m, "Enter the product name.", "bad");
  if (!subCategory) return show(m, "Choose a sub-category.", "bad");
  if (typesOf(pShop.category, subCategory).length && !type) return show(m, "Choose a type.", "bad");
  if ($("#pd-price").value === "" || !(price >= 0)) return show(m, "Enter the price in rupees.", "bad");
  if (!(discount >= 0) || discount > price) return show(m, "Discount can't be more than the price.", "bad");
  if ($("#pd-stock").value === "" || !Number.isInteger(stock) || stock < 0) return show(m, `Enter how many ${itemWord(pShop.category, subCategory)}s you have, as a whole number.`, "bad");
  const details = readFields();
  const badField = fieldsFor(pShop.category, subCategory).find((f) => f.pattern && details[f.key] && !f.pattern.test(details[f.key]));
  if (badField) return show(m, badField.error, "bad");
  $("#pd-save").disabled = true;
  show(m, "Saving…", "");
  try {
    const ref = editing ? doc(db, "products", editing.id) : doc(collection(db, "products"));
    const data = {
      sellerId: me.uid, sellerName: pShop.name, name, category: pShop.category, subCategory, type: type || null,
      details, description: $("#pd-desc").value.trim(),
      price: Math.round(price * 100) / 100, discount: Math.round(discount * 100) / 100, stock,
      photoCount: photos.length, thumb: photos[0] ? await thumb(photos[0]) : null,
      // Every save goes back to GiaZoNest for review and stays hidden from shoppers until approved.
      review: "Pending", live: false, updatedAt: serverTimestamp()
    };
    // Products of a seller's second, third... shop say which shop they're in.
    if (pShop.id !== "main") data.shopId = pShop.id;
    // Once GiaZoNest has verified the seller's KYC, changing only the photos (or stock)
    // of an approved product keeps it approved and live, with no second review.
    // The shop's name isn't compared: renaming a shop shouldn't send its approved products back
    // for review. Such a save keeps the name the product already has.
    const photosOnly = editing && shop.status === "Verified" && reviewOf(editing) === "Approved"
      && ["category", "name", "subCategory", "type", "description", "price", "discount"].every((k) => (editing[k] ?? null) === (data[k] ?? null))
      && sameDetails(editing.details, details);
    if (photosOnly) {
      delete data.review;
      if (editing.sellerName !== undefined) data.sellerName = editing.sellerName; else delete data.sellerName;
      data.live = await isLive(editing);
    }
    if (!editing) Object.assign(data, { sold: 0, createdAt: serverTimestamp() });
    // Each photo is its own document (productImages/{product}_{n}); the first is the cover.
    // The product is written first in the batch, so the photo rules see it waiting for review
    // (or approved, for a verified seller changing only photos).
    const batch = writeBatch(db);
    if (editing) {
      // Photos beyond the new count are removed; the rest are overwritten below.
      const old = await getDocs(query(collection(db, "productImages"), where("sellerId", "==", me.uid), where("productId", "==", ref.id)));
      old.docs.filter((d) => d.data().n >= photos.length).forEach((d) => batch.delete(d.ref));
      batch.update(ref, data);
    } else batch.set(ref, data);
    photos.forEach((src, n) => batch.set(doc(db, "productImages", `${ref.id}_${n}`), { productId: ref.id, sellerId: me.uid, n, data: src }));
    await batch.commit();
    closeProduct();
    await loadProducts();
    if (photosOnly) show($("#status-banner"), `${name} is saved. Your photo changes are on the shop now.`, "ok");
    else if (shop.status === "Verified") show($("#status-banner"), `${name} is saved and waiting for GiaZoNest to approve it. Shoppers will see it once it's approved.`, "");
  } catch (err) { show(m, `Couldn't save: ${err.message}`, "bad"); }
  finally { $("#pd-save").disabled = false; }
};

$("#pd-delete").onclick = async () => {
  if (!editing || !confirm(`Delete ${editing.name}? This can't be undone.`)) return;
  try {
    const batch = writeBatch(db);
    const imgs = await getDocs(query(collection(db, "productImages"), where("sellerId", "==", me.uid), where("productId", "==", editing.id)));
    imgs.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, "products", editing.id));
    await batch.commit();
    closeProduct();
    await loadProducts();
  } catch (err) { show($("#pd-msg"), `Couldn't delete: ${err.message}`, "bad"); }
};

// ---------- Premium e-Brochure (a flip book of 1 to 10 big photos, one per shop)
// brochures/{listing id} holds the title and each page's description, price and discount;
// brochurePages/{listing id}_{n} holds page n's photo. Every save waits for GiaZoNest's approval.
const MAX_PAGES = 10;
let brochures = new Map(), ebPages = [], ebFor = null, ebOpen = false;
const ebId = () => curId === "main" ? me.uid : `${me.uid}~${curId}`;
const ebChip = { Pending: ["warn", "Waiting for approval"], Approved: ["ok", "Live"], Rejected: ["bad", "Not approved"] };
const brochureUrl = (id) => new URL(`brochure.html?b=${encodeURIComponent(id)}`, location.href).href;

async function loadBrochures() {
  const snap = await getDocs(query(collection(db, "brochures"), where("sellerId", "==", me.uid)));
  brochures = new Map(snap.docs.map((d) => [d.id, d.data()]));
  ebFor = null;
  renderBrochure();
}

function renderBrochure() {
  const panel = $("#brochure-panel");
  panel.hidden = !shop || curId === "new";
  if (panel.hidden) return;
  const id = ebId(), b = brochures.get(id);
  if (ebFor !== id) {
    // Another shop's tab, or freshly loaded: start from what's saved for this shop.
    ebFor = id;
    ebOpen = !!b;
    ebPages = (b?.pages || []).map((x, n) => ({ ...x, src: null, n0: n }));
    $("#eb-title").value = b?.title || curShop()?.name || "";
    $("#eb-msg").hidden = true;
    if (b) loadBrochurePhotos(id);
  }
  $("#eb-ask").hidden = ebOpen;
  $("#eb-later").hidden = true;
  $("#eb-form").hidden = !ebOpen;
  $("#eb-delete").hidden = !b;
  const st = $("#eb-status");
  st.hidden = !b;
  if (b) {
    const [k, t] = b.review === "Approved" && !b.live ? ["warn", "Approved, live once KYC is verified"] : ebChip[b.review] || ebChip.Pending;
    st.className = `chip ${k}`; st.textContent = t;
  }
  const note = b?.review === "Rejected" ? `GiaZoNest didn't approve this e-Brochure${b.reviewNote ? `: ${b.reviewNote}` : "."} Change it and send it again.` : "";
  if (note && $("#eb-msg").hidden) show($("#eb-msg"), note, "bad");
  const link = $("#eb-link");
  link.hidden = !b?.live;
  if (b?.live) link.innerHTML = `Your e-Brochure is live: <a href="${esc(brochureUrl(id))}" target="_blank" rel="noopener">${esc(brochureUrl(id))}</a> <button type="button" class="link" id="eb-copy">Copy link</button>`;
  renderPages();
}

async function loadBrochurePhotos(id) {
  try {
    const snap = await getDocs(query(collection(db, "brochurePages"), where("sellerId", "==", me.uid), where("brochureId", "==", id)));
    if (ebFor !== id) return;
    snap.docs.map((d) => d.data()).forEach((x) => { const pg = ebPages.find((p) => p.n0 === x.n); if (pg && !pg.src) pg.src = x.data; });
    renderPages();
  } catch (err) { show($("#eb-msg"), `Couldn't load the photos: ${err.message}`, "bad"); }
}

function renderPages() {
  $("#eb-count").textContent = `${ebPages.length} of ${MAX_PAGES}`;
  $("#eb-photo-btn").hidden = ebPages.length >= MAX_PAGES;
  $("#eb-pages").innerHTML = ebPages.length ? ebPages.map((p, i) => `<li class="eb-page" data-page="${i}">
      ${p.src ? `<img src="${p.src}" alt="Page ${i + 1}">` : `<div class="product-thumb empty-thumb" style="width:100%;height:auto;aspect-ratio:7/5">Loading…</div>`}
      <div class="stack">
        <b>Page ${i + 1}</b>
        <label>Description
          <textarea rows="2" maxlength="300" data-k="desc" placeholder="What it is, sizes, colours, anything special">${esc(p.desc || "")}</textarea>
        </label>
        <div class="kyc-grid">
          <label>Price (₹)<input type="number" inputmode="decimal" min="0" step="0.01" data-k="price" value="${p.price ?? ""}" placeholder="999"></label>
          <label>Discount (₹)<input type="number" inputmode="decimal" min="0" step="0.01" data-k="discount" value="${p.discount || ""}" placeholder="100"></label>
        </div>
        <div class="eb-tools">
          <button type="button" class="btn ghost small" data-move="-1"${i ? "" : " disabled"}>↑ Move up</button>
          <button type="button" class="btn ghost small" data-move="1"${i < ebPages.length - 1 ? "" : " disabled"}>↓ Move down</button>
          <button type="button" class="btn ghost small danger" data-drop>Remove page</button>
        </div>
      </div>
    </li>`).join("") : `<li class="empty">No pages yet. Tap "+ Add big photos" to choose 1 to 10 photos.</li>`;
}
$("#eb-yes").onclick = () => { ebOpen = true; renderBrochure(); $("#eb-title").focus(); };
$("#eb-no").onclick = () => { $("#eb-ask").hidden = true; $("#eb-later").hidden = false; };
$("#eb-again").onclick = () => { ebOpen = true; renderBrochure(); };
$("#eb-pages").addEventListener("input", (e) => {
  const k = e.target.dataset.k, i = Number(e.target.closest("[data-page]")?.dataset.page);
  if (k && ebPages[i]) ebPages[i][k] = k === "desc" ? e.target.value : e.target.value === "" ? null : Number(e.target.value);
});
$("#eb-pages").addEventListener("click", (e) => {
  const li = e.target.closest("[data-page]"); if (!li) return;
  const i = Number(li.dataset.page), mv = e.target.closest("[data-move]")?.dataset.move;
  if (e.target.closest("[data-drop]")) ebPages.splice(i, 1);
  else if (mv) { const j = i + Number(mv); [ebPages[i], ebPages[j]] = [ebPages[j], ebPages[i]]; }
  else return;
  renderPages();
});
$("#eb-photos").onchange = async (e) => {
  const files = [...e.target.files].slice(0, MAX_PAGES - ebPages.length), m = $("#eb-msg");
  if (e.target.files.length > files.length) show(m, `An e-Brochure has up to ${MAX_PAGES} pages. The extra photos were skipped.`, "");
  for (const f of files) {
    try { ebPages.push({ src: await shrinkPage(f), n0: null, desc: "", price: null, discount: null }); renderPages(); }
    catch (err) { show(m, err.message, "bad"); }
  }
  e.target.value = "";
};
$("#eb-form").addEventListener("click", (e) => {
  if (e.target.id !== "eb-copy") return;
  navigator.clipboard?.writeText(brochureUrl(ebId())).then(() => (e.target.textContent = "Copied"));
});
const ebData = () => ({ title: $("#eb-title").value.trim(), shopName: curShop()?.name || "",
  pages: ebPages.map((p) => ({ desc: String(p.desc || "").trim(), price: p.price ?? null, discount: p.discount || 0 })) });
$("#eb-preview").onclick = () => {
  if (!ebPages.length) return show($("#eb-msg"), "Add at least one photo to see the flip book.", "bad");
  openFlipbook(ebData(), ebPages.map((p) => p.src));
};

$("#eb-form").onsubmit = async (e) => {
  e.preventDefault();
  const m = $("#eb-msg"), d = ebData(), id = ebId(), had = brochures.get(id);
  if (!d.title) return show(m, "Give your e-Brochure a title.", "bad");
  if (!ebPages.length) return show(m, "Add at least one photo (up to 10).", "bad");
  if (ebPages.some((p) => !p.src)) return show(m, "The photos are still loading. Try again in a moment.", "bad");
  for (const [i, p] of d.pages.entries()) {
    if (!p.desc) return show(m, `Write a description for page ${i + 1}.`, "bad");
    if (p.price == null || !(p.price >= 0)) return show(m, `Enter the price for page ${i + 1}.`, "bad");
    if (!(p.discount >= 0) || p.discount > p.price) return show(m, `On page ${i + 1}, the discount can't be more than the price.`, "bad");
    p.price = Math.round(p.price * 100) / 100; p.discount = Math.round(p.discount * 100) / 100;
  }
  $("#eb-save").disabled = true;
  show(m, "Saving your e-Brochure…", "");
  try {
    const ref = doc(db, "brochures", id);
    const data = { ...d, sellerId: me.uid, shopId: curId === "main" ? null : curId, pageCount: d.pages.length,
      cover: await thumb(ebPages[0].src, 480), premium: true, review: "Pending", live: false, updatedAt: serverTimestamp() };
    const batch = writeBatch(db);
    if (had) batch.update(ref, data); else batch.set(ref, { ...data, createdAt: serverTimestamp() });
    // Only photos that are new or moved are uploaded again; pages past the end are removed.
    ebPages.forEach((p, n) => { if (p.n0 !== n) batch.set(doc(db, "brochurePages", `${id}_${n}`), { brochureId: id, sellerId: me.uid, n, data: p.src }); });
    for (let n = ebPages.length; n < (had?.pageCount || 0); n++) batch.delete(doc(db, "brochurePages", `${id}_${n}`));
    await batch.commit();
    await loadBrochures();
    show($("#eb-msg"), "Sent. GiaZoNest will check your e-Brochure and your ₹500 premium payment, then shoppers can flip through it.", "ok");
  } catch (err) { show(m, `Couldn't save: ${err.message}`, "bad"); }
  finally { $("#eb-save").disabled = false; }
};

$("#eb-delete").onclick = async () => {
  const id = ebId(), b = brochures.get(id);
  if (!b || !confirm("Delete this e-Brochure? Shoppers won't see it any more. This can't be undone.")) return;
  try {
    const batch = writeBatch(db);
    for (let n = 0; n < Math.max(b.pageCount || 0, MAX_PAGES); n++) batch.delete(doc(db, "brochurePages", `${id}_${n}`));
    batch.delete(doc(db, "brochures", id));
    await batch.commit();
    await loadBrochures();
    ebOpen = false; renderBrochure();
  } catch (err) { show($("#eb-msg"), `Couldn't delete: ${err.message}`, "bad"); }
};

// ---------- Session
async function enter(user) {
  me = user;
  $("#auth-view").hidden = true;
  if (esCheck.checked) return openEswap(db, user);
  $("#seller-view").hidden = false;
  $("#who-name").textContent = user.displayName ? `${user.displayName} · ${user.email}` : user.email;
  try {
    const [snap, b] = await Promise.all([getDoc(doc(db, "sellers", user.uid)), getDoc(doc(db, "buyers", user.uid))]);
    shop = snap.exists() ? snap.data() : null;
    buyer = b.exists() ? b.data() : null;
  } catch (err) {
    show($("#status-banner"), `Couldn't load your shop: ${err.message}`, "bad");
    return;
  }
  // Records that this seller accepted the current terms (they accepted on the terms screen to get here).
  if (shop && shop.termsVersion !== TERMS_VERSION) {
    updateDoc(doc(db, "sellers", user.uid), { termsVersion: TERMS_VERSION, termsAcceptedAt: serverTimestamp() })
      .then(() => (shop.termsVersion = TERMS_VERSION)).catch(() => {});
  }
  curId = "main";
  fillShop();
  renderTabs();
  showStatus();
  if (shop) {
    await loadProducts().catch((err) => ($("#products-note").textContent = `Couldn't load products: ${err.message}`));
    loadReviews().catch(() => ($("#rating-list").innerHTML = `<li class="empty">Couldn't load ratings.</li>`));
    loadBrochures().catch((err) => show($("#eb-msg"), `Couldn't load your e-Brochure: ${err.message}`, "bad"));
  }
}

// The seller terms must be accepted on this device before anything else opens.
wireTermsLink("seller");
await termsGate("seller");

onAuthStateChanged(auth, (user) => {
  if (user && user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
    signOut(auth);
    show($("#si-msg"), "That's the admin account. Use the admin console instead.", "bad");
    return;
  }
  if (user) { if (me?.uid !== user.uid) enter(user); }
  else { me = null; shop = null; buyer = null; products = []; brochures = new Map(); ebFor = null; curId = "main"; closeEswap(); $("#seller-view").hidden = true; $("#auth-view").hidden = false; step("step-signin"); }
});
