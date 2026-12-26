// e-Swap on the Sellers page: anyone with a seller-page login who ticks "e-Swap" can post their own
// things to sell for cash or swap, like OLX. No shop, KYC or fee. Each new or edited item waits for
// GiaZoNest's approval (review "Pending"), then buyers see it on the shop under e-Swap.
//
// swaps/{id}          the item: owner, name, category, condition, deal, price, place, cover photo.
//                     Anyone can read it once it is approved (live). Its location is rounded to
//                     about a kilometre, because it is often someone's home.
// swapContacts/{id}   the owner's WhatsApp number, read only by signed-in shoppers.
// swapPhotos/{id}_{n} photo n, one per document (the Spark plan has no Storage).
import {
  collection, getDocs, getDoc, doc, writeBatch, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { CATEGORIES, subsOf } from "./categories.js?v=dev";
import { PINS } from "./pincodes.js?v=dev";
import { mapPicker, fillPlace } from "./location-map.js?v=dev";
import { fillStates, autofillFromPin } from "./places.js?v=dev";
import { shrink, thumb } from "./photos.js?v=dev";
import { swapPrice } from "./eswap-view.js?v=dev";

export const MAX_SWAP_PHOTOS = 10;

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const show = (el, text, kind) => { el.textContent = text; el.className = "msg " + (kind || ""); el.hidden = false; };
const opt = (v, label = v) => new Option(label, v);
const near = (n) => Math.round(n * 100) / 100; // about a kilometre
const statusChip = { Pending: ["warn", "Waiting for approval"], Approved: ["ok", "Live"], Rejected: ["bad", "Not approved"] };

let db = null, me = null, items = [], editing = null, photos = [], wired = false, map = null;

const catSel = () => $("#es-cat"), subSel = () => $("#es-sub");
function fillSubs(sub = "") {
  const subs = subsOf(catSel().value);
  subSel().replaceChildren(opt("", subs.length ? "Select sub-category" : "Select a category first"), ...subs.map((x) => opt(x)));
  subSel().disabled = !subs.length;
  subSel().value = sub;
}
const radio = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value || "";
const setRadio = (name, v) => document.querySelectorAll(`input[name="${name}"]`).forEach((r) => (r.checked = r.value === v));
function syncDeal() {
  const deal = radio("es-deal");
  $("#es-swapfor-label").hidden = !(deal === "swap" || deal === "both");
  $("#es-price-label").hidden = deal === "swap";
}

function wire() {
  if (wired) return;
  wired = true;
  Object.keys(CATEGORIES).forEach((c) => catSel().append(opt(c)));
  catSel().onchange = () => fillSubs();
  document.querySelectorAll('input[name="es-deal"]').forEach((r) => (r.onchange = syncDeal));
  fillStates($("#es-state"));
  autofillFromPin($("#es-pin"), $("#es-state"), $("#es-city"), (t) => ($("#es-city-note").textContent = t));
  map = mapPicker($("#es-map"), { hint: "Helps buyers nearby find it. Drag the pin, or tap the map, to correct it.",
    onPlace: (place) => fillPlace(place, { pin: $("#es-pin"), state: $("#es-state"), city: $("#es-city") }) });
  $("#es-pin").addEventListener("input", () => {
    const loc = PINS[$("#es-pin").value.trim()], cur = map.get();
    if (loc && (!cur || cur.source === "pin")) map.set(loc, "pin", 14);
  });
  $("#es-add").onclick = () => { $("#es-note").hidden = true; openForm(); };
  $("#es-cancel").onclick = closeForm;
  $("#es-list").addEventListener("click", (e) => {
    const li = e.target.closest("[data-swap]"), x = li && items.find((y) => y.id === li.dataset.swap);
    if (!x) return;
    if (e.target.closest("[data-edit]")) openForm(x);
    if (e.target.closest("[data-remove]")) removeItem(x, li);
  });
  $("#es-previews").addEventListener("click", (e) => {
    const rm = e.target.dataset.remove, cover = e.target.dataset.cover;
    if (rm !== undefined) photos.splice(Number(rm), 1);
    if (cover !== undefined) photos.unshift(...photos.splice(Number(cover), 1));
    renderPhotos();
  });
  $("#es-photos").onchange = async (e) => {
    const files = [...e.target.files].slice(0, MAX_SWAP_PHOTOS - photos.length), m = $("#es-msg");
    if (e.target.files.length > files.length) show(m, `Up to ${MAX_SWAP_PHOTOS} photos per item. The extra ones were skipped.`, "");
    for (const f of files) {
      try { photos.push(await shrink(f)); renderPhotos(); }
      catch (err) { show(m, err.message, "bad"); }
    }
    e.target.value = "";
  };
  $("#es-form").onsubmit = save;
}

async function load() {
  const snap = await getDocs(query(collection(db, "swaps"), where("ownerUid", "==", me.uid)));
  items = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
  render();
}

function render() {
  $("#es-count").textContent = items.length;
  $("#es-list").innerHTML = items.length ? items.map((x) => {
    const [k, t] = statusChip[x.review] || statusChip.Pending;
    return `<li class="product" data-swap="${esc(x.id)}">
      ${x.thumb ? `<img src="${x.thumb}" alt="" class="product-thumb">` : `<div class="product-thumb empty-thumb">No photo</div>`}
      <div class="product-main">
        <span class="name">${esc(x.name)}</span>
        <span class="meta"><b>${esc(swapPrice(x))}</b> · <span class="cond">${esc(x.condition)}</span>${x.swapFor && x.deal !== "cash" ? ` · Swap for: ${esc(x.swapFor)}` : ""}</span>
        <span class="meta">${esc([x.city, x.state].filter(Boolean).join(", "))} · Pin ${esc(x.pin)} · <span class="chip ${k}">${t}</span></span>
        ${x.review === "Rejected" && x.reviewNote ? `<span class="meta out">GiaZoNest: ${esc(x.reviewNote)}. Edit it and post again.</span>` : ""}
        <span class="msg" hidden></span>
      </div>
      <div class="product-actions">
        <button type="button" class="btn ghost small" data-edit>Edit</button>
        <button type="button" class="btn ghost small danger" data-remove>Sold or remove</button>
      </div>
    </li>`;
  }).join("") : `<li class="empty">Nothing posted yet. Tap "🔁 Post an item" to sell or swap something.</li>`;
}

function renderPhotos() {
  $("#es-photo-count").textContent = `${photos.length} of ${MAX_SWAP_PHOTOS}`;
  $("#es-photo-btn").hidden = photos.length >= MAX_SWAP_PHOTOS;
  $("#es-previews").innerHTML = photos.map((src, i) => `<li>
    ${src ? `<img src="${src}" alt="Photo ${i + 1}">` : `<span class="hint">Loading…</span>`}
    ${i === 0 ? `<span class="cover">Cover</span>` : `<button type="button" class="photo-btn" data-cover="${i}" title="Make cover">★</button>`}
    <button type="button" class="photo-btn remove" data-remove="${i}" aria-label="Remove photo ${i + 1}">×</button>
  </li>`).join("");
}

async function openForm(x = null) {
  editing = x;
  $("#es-form-h").textContent = x ? "Edit your e-Swap item" : "Post an item on e-Swap";
  $("#es-save").textContent = x ? "🔁 Save and send for approval" : "🔁 Post on e-Swap";
  $("#es-msg").hidden = true;
  $("#es-name").value = x?.name || "";
  catSel().value = x?.category || "";
  fillSubs(x?.subCategory || "");
  setRadio("es-cond", x?.condition || "");
  setRadio("es-deal", x?.deal || "");
  syncDeal();
  $("#es-swapfor").value = x?.swapFor || "";
  $("#es-desc").value = x?.description || "";
  $("#es-price").value = x?.price ?? "";
  $("#es-pin").value = x?.pin || "";
  $("#es-state").value = x?.state || "";
  delete $("#es-state").dataset.touched;
  $("#es-city").value = x?.city || "";
  $("#es-city-note").textContent = "";
  $("#es-whatsapp").value = x ? "" : (localStorage.getItem("gz-eswap-wa") || "");
  photos = [];
  renderPhotos();
  $("#es-list-panel").hidden = true;
  $("#es-form-panel").hidden = false;
  window.scrollTo(0, 0);
  map.clear();
  if (x?.lat != null) map.set(x, "saved", 14);
  else { if (PINS[x?.pin]) map.set(PINS[x.pin], "pin", 14); map.detect(); }
  if (!x) return $("#es-name").focus();
  // An item being edited: fetch its WhatsApp number and photos.
  photos = Array(x.photoCount || 0).fill(null);
  renderPhotos();
  try {
    const [c, snap] = await Promise.all([
      getDoc(doc(db, "swapContacts", x.id)),
      getDocs(query(collection(db, "swapPhotos"), where("ownerUid", "==", me.uid), where("swapId", "==", x.id)))]);
    if (editing !== x) return;
    $("#es-whatsapp").value = c.exists() ? c.data().whatsapp || "" : "";
    photos = snap.docs.map((d) => d.data()).sort((a, b) => a.n - b.n).map((p) => p.data);
    renderPhotos();
  } catch (err) { show($("#es-msg"), `Couldn't load the photos: ${err.message}`, "bad"); }
}

function closeForm() {
  editing = null;
  $("#es-form-panel").hidden = true;
  $("#es-list-panel").hidden = false;
}

async function save(e) {
  e.preventDefault();
  const m = $("#es-msg");
  const name = $("#es-name").value.trim(), category = catSel().value, subCategory = subSel().value;
  const condition = radio("es-cond"), deal = radio("es-deal");
  const swapFor = deal === "cash" ? "" : $("#es-swapfor").value.trim();
  const price = deal === "swap" ? null : $("#es-price").value === "" ? NaN : Math.round(Number($("#es-price").value));
  const pin = $("#es-pin").value.trim(), state = $("#es-state").value, city = $("#es-city").value.trim();
  const whatsapp = $("#es-whatsapp").value.trim();
  if (!name) return show(m, "Say what you're selling.", "bad");
  if (!category || !subCategory) return show(m, "Choose a category and a sub-category.", "bad");
  if (!condition) return show(m, "Choose the condition: New, Like new or Used.", "bad");
  if (!deal) return show(m, "Choose Sell for cash, Swap only, or Cash or swap.", "bad");
  if (deal !== "cash" && !swapFor) return show(m, "Say what you'd take in exchange.", "bad");
  if (deal !== "swap" && !(price >= 0)) return show(m, "Enter the price in rupees.", "bad");
  if (!/^[6-9]\d{9}$/.test(whatsapp)) return show(m, "WhatsApp number should be a 10-digit Indian mobile number, like 9876543210.", "bad");
  if (!/^[1-9]\d{5}$/.test(pin)) return show(m, "Enter the 6-digit pin code where buyers can pick it up.", "bad");
  if (!state) return show(m, "Choose your state.", "bad");
  if (!city) return show(m, "Enter your city.", "bad");
  const loc = map.get() || PINS[pin] || null;
  if (!loc) return show(m, "Set the location: tap \"Detect my location\" or tap the map to place the pin.", "bad");
  if (!photos.length) return show(m, "Add at least one photo.", "bad");
  if (photos.some((p) => !p)) return show(m, "The photos are still loading. Try again in a moment.", "bad");
  $("#es-save").disabled = true;
  show(m, "Posting…", "");
  try {
    const ref = editing ? doc(db, "swaps", editing.id) : doc(collection(db, "swaps"));
    const data = { ownerUid: me.uid, ownerName: me.displayName || "", name, category, subCategory, condition, deal, swapFor,
      price, description: $("#es-desc").value.trim(), pin, state, city, lat: near(loc.lat), lng: near(loc.lng),
      photoCount: photos.length, thumb: await thumb(photos[0]), review: "Pending", live: false, updatedAt: serverTimestamp() };
    const batch = writeBatch(db);
    if (editing) batch.update(ref, data); else batch.set(ref, { ...data, createdAt: serverTimestamp() });
    batch.set(doc(db, "swapContacts", ref.id), { ownerUid: me.uid, whatsapp });
    photos.forEach((src, n) => batch.set(doc(db, "swapPhotos", `${ref.id}_${n}`), { swapId: ref.id, ownerUid: me.uid, n, data: src }));
    for (let n = photos.length; n < (editing?.photoCount || 0); n++) batch.delete(doc(db, "swapPhotos", `${ref.id}_${n}`));
    await batch.commit();
    try { localStorage.setItem("gz-eswap-wa", whatsapp); } catch { /* not needed */ }
    closeForm();
    await load();
    show($("#es-note"), "Posted. GiaZoNest will check it, then buyers can see it on the shop under e-Swap.", "ok");
  } catch (err) { show(m, `Couldn't post: ${err.message}`, "bad"); }
  finally { $("#es-save").disabled = false; }
}

async function removeItem(x, li) {
  if (!confirm(`Remove "${x.name}" from e-Swap? Buyers won't see it any more. This can't be undone.`)) return;
  try {
    const batch = writeBatch(db);
    for (let n = 0; n < (x.photoCount || 0); n++) batch.delete(doc(db, "swapPhotos", `${x.id}_${n}`));
    batch.delete(doc(db, "swapContacts", x.id));
    batch.delete(doc(db, "swaps", x.id));
    await batch.commit();
    await load();
  } catch (err) { show(li.querySelector(".msg"), `Couldn't remove: ${err.message}`, "bad"); }
}

// Opens e-Swap for a signed-in user instead of the seller dashboard.
export async function openEswap(firestore, user) {
  db = firestore; me = user;
  wire();
  $("#es-who").textContent = user.displayName ? `${user.displayName} · ${user.email}` : user.email;
  $("#eswap-view").hidden = false;
  closeForm();
  $("#es-list").innerHTML = `<li class="empty">Loading your items…</li>`;
  try { await load(); }
  catch (err) { $("#es-list").innerHTML = `<li class="empty">Couldn't load your items: ${esc(err.message)}</li>`; }
}
export function closeEswap() {
  me = null; items = []; editing = null; photos = [];
  $("#eswap-view").hidden = true;
}
