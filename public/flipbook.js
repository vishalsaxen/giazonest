// The premium e-Brochure as a flip book: pages turn like an eBook.
// Wide screens show two pages side by side (an open book); phones show one page at a time.
// Tap or click the right side (or swipe left, or press →) to turn forward, the left side to go back.
import { rupees, sellingPrice } from "./product-fields.js?v=dev";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// The brochure's pages: a cover, one page per photo, and a back cover.
function pageHtml(page, i, total, b) {
  if (page.kind === "cover") return `<div class="fb-page fb-cover">
      <img class="fb-logo" src="logo.png" alt="GiaZoNest">
      <span class="fb-kicker">e-Brochure</span>
      <h3 class="fb-title">${esc(b.title || b.shopName || "e-Brochure")}</h3>
      ${b.shopName && b.shopName !== b.title ? `<p class="fb-shop">${esc(b.shopName)}</p>` : ""}
      ${page.img ? `<img class="fb-cover-photo" src="${page.img}" alt="">` : ""}
      <span class="fb-hint">${b.pages.length} page${b.pages.length === 1 ? "" : "s"} · turn the page →</span>
    </div>`;
  if (page.kind === "back") return `<div class="fb-page fb-cover fb-back-cover">
      <img class="fb-logo" src="logo.png" alt="GiaZoNest">
      <h3 class="fb-title">Thank you</h3>
      <p class="fb-shop">${esc(b.shopName || "")}</p>
      <p class="fb-shop">Where selling meets shopping</p>
      <span class="fb-hint">WhatsApp: +91-9284524383</span>
      <span class="fb-hint">Email: gizee@giazonest.com</span>
    </div>`;
  if (page.kind === "blank") return `<div class="fb-page fb-blank"></div>`;
  const p = page.item, sp = sellingPrice(p);
  return `<div class="fb-page fb-item">
      <div class="fb-photo">${page.img ? `<img src="${page.img}" alt="${esc(p.desc || `Page ${page.n + 1}`)}" loading="lazy">` : `<span>Photo loading…</span>`}</div>
      <div class="fb-caption">
        ${p.desc ? `<p class="fb-desc">${esc(p.desc)}</p>` : ""}
        ${p.price ? `<p class="fb-price"><b>${rupees(sp)}</b>${p.discount ? ` <s>${rupees(p.price)}</s> <span class="fb-off">${rupees(p.discount)} off</span>` : ""}</p>` : ""}
      </div>
      <span class="fb-folio">${i} / ${total}</span>
    </div>`;
}

// host: an element to fill. brochure: { title, shopName, pages: [{ desc, price, discount }] }.
// images: data URLs in page order (missing ones can be added later with setImage).
export function flipbook(host, brochure, images = []) {
  let imgs = [...images], spread = false, leaves = [], at = 0;
  host.classList.add("fb");
  host.innerHTML = `<div class="fb-stage"><div class="fb-book" aria-live="polite"></div></div>
    <div class="fb-controls">
      <button type="button" class="btn ghost small" data-fb="prev" aria-label="Previous page">← Back</button>
      <span class="fb-at"></span>
      <button type="button" class="btn small" data-fb="next" aria-label="Next page">Next →</button>
    </div>`;
  const book = host.querySelector(".fb-book"), stage = host.querySelector(".fb-stage");

  const pages = () => {
    const list = [{ kind: "cover", img: imgs[0] }];
    brochure.pages.forEach((item, n) => list.push({ kind: "item", item, n, img: imgs[n] }));
    list.push({ kind: "back" });
    return list;
  };

  function build() {
    const w = host.clientWidth || window.innerWidth;
    spread = w >= 760;
    const list = pages(), total = brochure.pages.length;
    // A leaf is one sheet of paper. In an open book each sheet carries two pages (front and
    // back); on a phone each sheet carries one page, and its back is plain paper.
    const faces = spread ? list : list.flatMap((p) => [p, { kind: "blank" }]);
    // The back cover must land on the back of the last sheet, so it shows when the book is closed:
    // with an odd number of faces, a blank page goes just before it.
    if (faces.length % 2) faces.splice(faces.length - 1, 0, { kind: "blank" });
    const html = (p) => pageHtml(p, p.kind === "item" ? p.n + 1 : 0, total, brochure);
    leaves = [];
    for (let i = 0; i < faces.length; i += 2) leaves.push([faces[i], faces[i + 1]]);
    book.classList.toggle("spread", spread);
    // Page size: 7 × 5 inch photos with a caption under them.
    const pw = Math.floor(Math.min(spread ? (w - 8) / 2 : w, 640));
    host.style.setProperty("--pw", pw + "px");
    host.style.setProperty("--ph", Math.round(pw * 0.98) + "px");
    book.innerHTML = leaves.map(([front, back], i) => `<div class="fb-leaf" data-leaf="${i}">
        <div class="fb-face fb-front">${html(front)}</div>
        <div class="fb-face fb-back">${html(back)}</div>
      </div>`).join("");
    at = Math.min(at, leaves.length - (spread ? 1 : 1));
    paint(false);
  }

  function paint(animate = true) {
    book.classList.toggle("still", !animate);
    [...book.children].forEach((leaf, i) => {
      const flipped = i < at;
      // Turned sheets stack on the left, the newest on top; the rest stack on the right.
      const rest = () => { leaf.style.zIndex = leaf.classList.contains("flipped") ? i + 1 : leaves.length - i; };
      if (animate && leaf.classList.contains("flipped") !== flipped) {
        // The sheet being turned stays above both stacks until it lands, so it never slips behind the next page.
        leaf.style.zIndex = leaves.length + 1;
        leaf.addEventListener("transitionend", function done(e) {
          if (e.target !== leaf || e.propertyName !== "transform") return;
          leaf.removeEventListener("transitionend", done);
          rest();
        });
        leaf.classList.toggle("flipped", flipped);
      } else {
        leaf.classList.toggle("flipped", flipped);
        rest();
      }
    });
    // An open book with the cover closed sits to the right; at the back cover, to the left.
    book.classList.toggle("closed-front", spread && at === 0);
    book.classList.toggle("closed-back", spread && at === leaves.length);
    const last = spread ? leaves.length : leaves.length - 1;
    host.querySelector('[data-fb="prev"]').disabled = at === 0;
    host.querySelector('[data-fb="next"]').disabled = at >= last;
    const n = brochure.pages.length;
    host.querySelector(".fb-at").textContent = at === 0 ? "Cover"
      : at >= last ? "Back cover"
      : spread ? (at * 2 - 1 >= n ? `Page ${n} of ${n}` : `Pages ${at * 2 - 1}–${Math.min(n, at * 2)} of ${n}`)
      : `Page ${at} of ${n}`;
    if (!animate) requestAnimationFrame(() => book.classList.remove("still"));
  }

  const go = (d) => {
    const last = spread ? leaves.length : leaves.length - 1;
    const next = Math.max(0, Math.min(last, at + d));
    if (next !== at) { at = next; paint(); }
  };
  host.querySelector('[data-fb="prev"]').onclick = () => go(-1);
  host.querySelector('[data-fb="next"]').onclick = () => go(1);
  stage.addEventListener("click", (e) => {
    const r = stage.getBoundingClientRect();
    go(e.clientX - r.left > r.width / 2 ? 1 : -1);
  });
  let x0 = null;
  stage.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener("touchend", (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 40) { e.preventDefault(); go(dx < 0 ? 1 : -1); }
  });
  host.tabIndex = 0;
  host.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") go(1);
    if (e.key === "ArrowLeft") go(-1);
  });
  const ro = new ResizeObserver(() => {
    const wide = (host.clientWidth || window.innerWidth) >= 760;
    if (wide !== spread) { at = 0; build(); } else build();
  });
  build();
  ro.observe(host);

  return {
    setImage(n, src) { imgs[n] = src; build(); },
    setImages(list) { imgs = [...list]; build(); },
    destroy() { ro.disconnect(); host.innerHTML = ""; host.classList.remove("fb"); }
  };
}

// The flip book in a full-screen window, for previews in the seller page and admin console.
export function openFlipbook(brochure, images = []) {
  const ov = document.createElement("div");
  ov.className = "overlay fb-overlay";
  ov.innerHTML = `<div class="fb-window" role="dialog" aria-modal="true" aria-label="e-Brochure">
      <div class="row"><h2 style="font-size:1.15rem">${esc(brochure.title || "e-Brochure")}</h2>
      <button type="button" class="btn ghost small" data-fb-close>Close</button></div>
      <div class="fb-host"></div>
    </div>`;
  document.body.append(ov);
  const fb = flipbook(ov.querySelector(".fb-host"), brochure, images);
  const close = () => { fb.destroy(); ov.remove(); };
  ov.querySelector("[data-fb-close]").onclick = close;
  ov.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
  ov.querySelector(".fb-host").focus();
  return { ...fb, close };
}
