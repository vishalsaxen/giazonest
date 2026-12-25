import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, getDocs, getDoc, doc, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js?v=dev";
import { flipbook } from "./flipbook.js?v=dev";
import { rupees, sellingPrice } from "./product-fields.js?v=dev";

const $ = (s) => document.querySelector(s);
if (firebaseConfig.apiKey.startsWith("PASTE")) {
  $("#setup-dialog").hidden = false;
  throw new Error("Fill in public/firebase-config.js");
}
// Guests only: this page never signs in, so it gets its own named app.
const db = getFirestore(initializeApp(firebaseConfig, "brochure"));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const show = (text, kind) => { const m = $("#msg"); m.textContent = text; m.className = "msg " + (kind || ""); m.hidden = false; };
const params = new URLSearchParams(location.search), id = params.get("b");
// ?embed=1: shown inside another site (Comparezo's Sellers Catalog), so only the flip book, and links open a new tab.
if (params.get("embed") === "1") {
  document.body.classList.add("embed");
  document.querySelectorAll("a[href]").forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
}

async function showOne() {
  $("#one").hidden = false;
  let b;
  try { b = (await getDoc(doc(db, "brochures", id))).data(); }
  catch { b = null; }
  if (!b) {
    $("#one").hidden = true;
    show("This e-Brochure isn't available any more. Have a look at the others.", "bad");
    return showAll();
  }
  document.title = `${b.title} · GiaZoNest e-Brochure`;
  $("#eb-title").textContent = b.title;
  $("#eb-sub").textContent = `${b.shopName || "GiaZoNest seller"} · ${b.pageCount} page${b.pageCount === 1 ? "" : "s"}`;
  const book = flipbook($("#eb-book"), b);
  const snap = await getDocs(query(collection(db, "brochurePages"), where("brochureId", "==", id)));
  const imgs = [];
  snap.docs.forEach((d) => { const x = d.data(); imgs[x.n] = x.data; });
  book.setImages(imgs);
}

async function showAll() {
  $("#all").hidden = false;
  const snap = await getDocs(query(collection(db, "brochures"), where("live", "==", true)));
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
  $("#all-count").textContent = list.length;
  $("#all-list").innerHTML = list.length ? list.map((x) => `<li><a class="catalog-card" href="brochure.html?b=${encodeURIComponent(x.id)}">
      ${x.cover ? `<img src="${x.cover}" alt="">` : ""}
      <span class="name">${esc(x.title)}</span>
      <span class="hint">${esc(x.shopName || "")}</span>
      <span class="hint">${x.pageCount} page${x.pageCount === 1 ? "" : "s"}${x.pages?.length ? ` · from ${rupees(Math.min(...x.pages.map(sellingPrice)))}` : ""}</span>
    </a></li>`).join("") : `<li class="empty">No e-Brochures yet.</li>`;
}

(id ? showOne() : showAll()).catch((err) => show(`Couldn't load: ${err.message}`, "bad"));
