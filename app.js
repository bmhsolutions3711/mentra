// Mentra Review — GitHub Pages shell.
// Triage captures from the Mentra glasses. Talks to the loopback Flask core
// (bik/mentra/server.py :8540) over Tailscale Serve. Backend URL + optional token
// live in localStorage; first run shows a setup screen.

const $ = (id) => document.getElementById(id);

const LS_BACKEND = "mt_backend_url";
const LS_TOKEN = "mt_token";

const KIND = {
  general:   { ico: "👁", label: "Capture" },
  bol:       { ico: "📄", label: "BOL" },
  pod:       { ico: "✅", label: "POD" },
  dash:      { ico: "🛞", label: "Dash" },
  voice:     { ico: "🎙", label: "Voice" },
  dictation: { ico: "📝", label: "Dictation" },
  talk:      { ico: "💬", label: "Talk" },
  analysis:  { ico: "🧠", label: "Analysis" },
};
const ROUTABLE = new Set(["bol", "pod", "dash"]);

let allCaptures = [];
let currentFilter = "new";

// ── Config ──────────────────────────────────────────────────────
function getConfig() {
  return {
    backend: (localStorage.getItem(LS_BACKEND) || "").replace(/\/$/, ""),
    token: localStorage.getItem(LS_TOKEN) || "",
  };
}
function saveConfig(backend, token) {
  localStorage.setItem(LS_BACKEND, backend.replace(/\/$/, ""));
  localStorage.setItem(LS_TOKEN, token || "");
}
function clearConfig() {
  localStorage.removeItem(LS_BACKEND);
  localStorage.removeItem(LS_TOKEN);
}
function authHeaders(extra) {
  const { token } = getConfig();
  const h = Object.assign({}, extra || {});
  if (token) h["Authorization"] = "Bearer " + token;
  return h;
}

// ── API ─────────────────────────────────────────────────────────
async function api(path, opts) {
  const { backend } = getConfig();
  if (!backend) throw new Error("Not configured");
  opts = opts || {};
  const r = await fetch(backend + path, {
    method: opts.method || "GET",
    cache: "no-cache",
    headers: authHeaders(opts.headers),
    body: opts.body,
  });
  if (r.status === 401 || r.status === 403) throw new Error("Auth failed (token wrong?)");
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

async function fetchCaptures() {
  const data = await api("/api/captures?limit=100");
  return data;
}

// ── Small DOM helpers (textContent everywhere for untrusted Vision/STT text) ──
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function relTime(iso) {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return s + "s ago";
  const m = Math.floor(s / 60); if (m < 60) return m + "m ago";
  const h = Math.floor(m / 60); if (h < 24) return h + "h ago";
  const d = Math.floor(h / 24); if (d < 7) return d + "d ago";
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
}

// ── Buckets ─────────────────────────────────────────────────────
function bucket(cap) {
  const s = cap.status;
  if (s === "raw" || s === "processed") return "new";
  if (s === "promoted") return "promoted";
  if (s === "archived") return "archived";
  return "other"; // routed / anything else → only under "All"
}
function inFilter(cap, filter) {
  if (filter === "all") return true;
  return bucket(cap) === filter;
}

// ── Render ──────────────────────────────────────────────────────
function renderCounts() {
  const c = { new: 0, promoted: 0, archived: 0 };
  allCaptures.forEach(cap => { const b = bucket(cap); if (b in c) c[b]++; });
  const host = $("counts");
  host.textContent = `${c.new} new · ${c.promoted} promoted`;
}

function visionFields(cap) {
  // Parse vision_raw JSON → array of [label, value] for non-empty fields.
  if (!cap.vision_raw) return [];
  let v;
  try { v = JSON.parse(cap.vision_raw); } catch { return []; }
  const out = [];
  for (const [k, val] of Object.entries(v)) {
    if (val == null || val === "" || val === false) continue;
    let s;
    if (Array.isArray(val)) { if (!val.length) continue; s = val.join(", "); }
    else s = String(val);
    out.push([k.replace(/_/g, " "), s]);
  }
  return out;
}

function makeCard(cap) {
  const k = KIND[cap.kind] || KIND.general;
  const card = el("article", "cap card-" + bucket(cap));
  card.dataset.id = cap.id;

  // Header row: kind badge + time + status pill
  const head = el("div", "cap-head");
  const badge = el("span", "cap-kind");
  badge.append(el("span", "k-ico", k.ico), el("span", "k-label", k.label));
  head.append(badge);
  head.append(el("span", "cap-time", relTime(cap.captured_at)));
  if (cap.status === "promoted") head.append(el("span", "pill ok", "✓ promoted"));
  else if (cap.status === "routed") head.append(el("span", "pill ok", "✓ filed"));
  else if (cap.status === "archived") head.append(el("span", "pill mute", "archived"));
  else if (cap.status === "raw" && cap.media_path) head.append(el("span", "pill warn", "needs vision"));
  card.append(head);

  // Photo (lazy)
  if (cap.media_path) {
    const wrap = el("div", "cap-photo");
    const img = el("img");
    img.alt = k.label + " capture";
    img.dataset.capId = cap.id;
    wrap.append(img);
    card.append(wrap);
  }

  // Summary — dictations & conversations keep their line breaks so they read like a transcript
  const summary = cap.extracted_text || cap.transcript || "(no text yet)";
  const asConvo = !cap.media_path && summary.includes("\n");
  card.append(el("p", asConvo ? "cap-summary cap-convo" : "cap-summary", summary));

  if (cap.vision_error) {
    card.append(el("p", "cap-err", "Vision failed: " + cap.vision_error));
  }

  // Expandable detail (vision fields + transcript + notes)
  const fields = visionFields(cap);
  const hasDetail = fields.length || (cap.transcript && cap.transcript !== summary) || cap.notes;
  if (hasDetail) {
    const det = el("div", "cap-detail");
    det.hidden = true;
    if (cap.transcript && cap.transcript !== summary) {
      const t = el("div", "det-block");
      t.append(el("span", "det-label", "transcript"), el("p", "det-text", cap.transcript));
      det.append(t);
    }
    if (fields.length) {
      const dl = el("div", "det-grid");
      fields.forEach(([label, val]) => {
        dl.append(el("span", "det-k", label), el("span", "det-v", val));
      });
      det.append(dl);
    }
    if (cap.notes) {
      const n = el("div", "det-block");
      n.append(el("span", "det-label", "notes"), el("p", "det-text", cap.notes));
      det.append(n);
    }
    card.append(det);

    const toggle = el("button", "cap-toggle", "Details ▾");
    toggle.addEventListener("click", () => {
      det.hidden = !det.hidden;
      toggle.textContent = det.hidden ? "Details ▾" : "Details ▴";
    });
    card.append(toggle);
  }

  // Actions
  const actions = el("div", "cap-actions");
  const b = bucket(cap);
  if (b === "new") {
    actions.append(actionBtn("Promote", "act-promote", () => doPromote(cap)));
    if (ROUTABLE.has(cap.kind)) actions.append(actionBtn("File →", "act-file", () => doFile(cap)));
    actions.append(actionBtn("Archive", "act-archive ghost", () => doArchive(cap)));
  } else if (b === "promoted") {
    actions.append(actionBtn("Unpromote", "act-unpromote ghost", () => doUnpromote(cap)));
    actions.append(actionBtn("Archive", "act-archive ghost", () => doArchive(cap)));
  } else if (b === "archived") {
    actions.append(actionBtn("Restore", "act-restore", () => doRestore(cap)));
  } else if (cap.status === "routed") {
    actions.append(actionBtn("Promote", "act-promote ghost", () => doPromote(cap)));
    actions.append(actionBtn("Archive", "act-archive ghost", () => doArchive(cap)));
  }
  if (actions.children.length) card.append(actions);

  return card;
}

function actionBtn(label, cls, fn) {
  const btn = el("button", "act " + cls, label);
  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    btn.disabled = true;
    try { await fn(); } finally { btn.disabled = false; }
  });
  return btn;
}

function renderFeed() {
  const feed = $("feed");
  // Each img owns its blob URL (data-objurl); revoke only the ones we're about to
  // destroy. A shared revoke-all list races with async loadPhoto — it would revoke a
  // blob a just-resolved fetch had assigned, leaving a live img pointed at a dead URL.
  feed.querySelectorAll("img[data-objurl]").forEach(img => {
    try { URL.revokeObjectURL(img.dataset.objurl); } catch {}
  });
  feed.innerHTML = "";
  const list = allCaptures.filter(c => inFilter(c, currentFilter));

  if (!list.length) {
    $("empty").hidden = false;
    $("empty").textContent = {
      new: "Inbox zero — nothing waiting to review. Snap something with the glasses.",
      promoted: "Nothing promoted to Atlas yet.",
      archived: "Archive is empty.",
      all: "No captures yet.",
    }[currentFilter] || "Nothing here.";
  } else {
    $("empty").hidden = true;
    list.forEach(cap => feed.append(makeCard(cap)));
    // Photos need the Bearer token, so an <img src> can't fetch them — load each as
    // an authed blob. Eager (not lazy) for reliability: a review queue is small, and
    // IntersectionObserver proved flaky to depend on for the actual image bytes.
    feed.querySelectorAll("img[data-cap-id]").forEach(img => loadPhoto(img, img.dataset.capId));
  }

  renderCounts();
}

async function loadPhoto(img, capId) {
  try {
    const { backend } = getConfig();
    const r = await fetch(backend + "/api/capture/" + capId + "/photo", {
      cache: "no-cache", headers: authHeaders(),
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    if (!img.isConnected) { URL.revokeObjectURL(url); return; }  // stale render — don't leak
    img.dataset.objurl = url;
    img.src = url;
  } catch (e) {
    const wrap = img.closest(".cap-photo");
    if (wrap) { wrap.classList.add("noimg"); wrap.textContent = "📷 photo unavailable"; }
  }
}

// ── Actions ─────────────────────────────────────────────────────
function updateLocal(id, status) {
  const cap = allCaptures.find(c => c.id === id);
  if (cap) cap.status = status;
  renderFeed();
}

async function doPromote(cap) {
  try {
    const r = await api("/api/capture/" + cap.id + "/promote", { method: "POST" });
    updateLocal(cap.id, "promoted");
    toast(r.already_promoted ? "Already promoted" : "Promoted to Atlas ✓", "ok");
  } catch (e) { toast("Promote failed: " + e.message, "err"); }
}
async function doUnpromote(cap) {
  try {
    const r = await api("/api/capture/" + cap.id + "/unpromote", { method: "POST" });
    updateLocal(cap.id, r.status || "processed");
    const kept = r.pair_action && r.pair_action.indexOf("rejected") === 0;
    toast("Unpromoted — pulled from Atlas" + (kept ? " (pair kept, rejected)" : ""), "ok");
  } catch (e) { toast("Unpromote failed: " + e.message, "err"); }
}
async function doArchive(cap) {
  try {
    await api("/api/capture/" + cap.id + "/archive", { method: "POST" });
    updateLocal(cap.id, "archived");
    toast("Archived", "ok");
  } catch (e) { toast("Archive failed: " + e.message, "err"); }
}
async function doRestore(cap) {
  try {
    const r = await api("/api/capture/" + cap.id + "/restore", { method: "POST" });
    updateLocal(cap.id, r.status || "raw");
    toast("Restored", "ok");
  } catch (e) { toast("Restore failed: " + e.message, "err"); }
}
async function doFile(cap) {
  try {
    const r = await api("/api/capture/" + cap.id + "/route", { method: "POST" });
    if (r.routed) {
      updateLocal(cap.id, "routed");
      toast("Filed → " + (r.destination || "destination") + " ✓", "ok");
    } else {
      toast("Not filed: " + (r.reason || "no destination"), "err");
    }
  } catch (e) { toast("File failed: " + e.message, "err"); }
}

// ── Load / refresh ──────────────────────────────────────────────
async function load() {
  try {
    const data = await fetchCaptures();
    allCaptures = (data.captures || []);
    $("foot-status").textContent = `${allCaptures.length} of ${data.total} loaded`;
    renderFeed();
  } catch (e) {
    $("foot-status").textContent = String(e.message || e);
    if (String(e).includes("Auth failed")) showSetup("Auth failed — token may be wrong. Re-enter below.");
  }
}

async function refreshWithFeedback() {
  const btn = $("refresh-btn");
  const original = btn.textContent;
  btn.disabled = true; btn.textContent = "…";
  try { await load(); btn.textContent = "✓"; } catch { btn.textContent = "✗"; }
  setTimeout(() => { btn.textContent = original; btn.disabled = false; }, 900);
}

// ── Toast ───────────────────────────────────────────────────────
let toastTimer = null;
function toast(msg, kind) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show " + (kind || "");
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = "toast"; t.hidden = true; }, 2600);
}

// ── Setup screen ────────────────────────────────────────────────
function showSetup(errorMsg) {
  $("app").hidden = true;
  $("setup").hidden = false;
  const cfg = getConfig();
  if (cfg.backend) $("setup-url").value = cfg.backend;
  if (errorMsg) { const e = $("setup-error"); e.textContent = errorMsg; e.hidden = false; }
}
function hideSetup() {
  $("setup").hidden = true;
  $("app").hidden = false;
}
async function attemptConnect() {
  const url = $("setup-url").value.trim().replace(/\/$/, "");
  const token = $("setup-token").value.trim();
  const errEl = $("setup-error");
  errEl.hidden = true;
  if (!url) { errEl.textContent = "Backend URL is required."; errEl.hidden = false; return; }
  const btn = $("setup-go");
  btn.disabled = true; btn.textContent = "Connecting…";
  try {
    const r = await fetch(url + "/health", { cache: "no-cache", headers: token ? { Authorization: "Bearer " + token } : {} });
    if (r.status === 401 || r.status === 403) throw new Error("Auth failed (token rejected)");
    if (!r.ok) throw new Error("Backend returned HTTP " + r.status);
    saveConfig(url, token);
    hideSetup();
    await load();
  } catch (e) {
    errEl.textContent = String(e.message || e);
    errEl.hidden = false;
  } finally {
    btn.disabled = false; btn.textContent = "Connect";
  }
}

// ── PWA install ─────────────────────────────────────────────────
let deferredInstall = null;
function wireInstall() {
  const btn = $("install-btn");
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); deferredInstall = e; btn.hidden = false;
  });
  btn.addEventListener("click", async () => {
    if (!deferredInstall) {
      alert("Use Chrome ⋮ menu → Install app / Add to Home screen.");
      return;
    }
    btn.disabled = true;
    deferredInstall.prompt();
    const { outcome } = await deferredInstall.userChoice;
    deferredInstall = null;
    if (outcome === "accepted") btn.hidden = true; else btn.disabled = false;
  });
  window.addEventListener("appinstalled", () => { btn.hidden = true; });
  if (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) {
    btn.hidden = true;
  }
}

// ── Boot ────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  $("setup-go").addEventListener("click", attemptConnect);
  $("setup-token").addEventListener("keydown", (e) => { if (e.key === "Enter") attemptConnect(); });
  $("setup-url").addEventListener("keydown", (e) => { if (e.key === "Enter") attemptConnect(); });
  $("refresh-btn").addEventListener("click", refreshWithFeedback);
  $("reset-btn").addEventListener("click", () => {
    if (confirm("Re-enter backend URL and token?")) { clearConfig(); showSetup(); }
  });
  $("install-btn") && wireInstall();

  $("filters").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    currentFilter = chip.dataset.filter;
    document.querySelectorAll(".chip").forEach(c => c.classList.toggle("active", c === chip));
    renderFeed();
  });

  // Resume — refetch data when the page comes back from bfcache/background.
  // Standalone PWAs reopened from the app switcher restore from bfcache: the JS
  // never re-runs, so data goes stale until a manual reload.
  window.addEventListener('pageshow', (e) => { if (e.persisted) load(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });

  const cfg = getConfig();
  if (!cfg.backend) {
    showSetup();
  } else {
    hideSetup();
    load();
    setInterval(load, 2 * 60 * 1000);
  }
});
