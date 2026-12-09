/* ui.js: shared helpers (API client, dialogs, toasts, form helpers) */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = (n) => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ic = (name, cls = '') => `<i data-lucide="${name}" class="${cls}" aria-hidden="true"></i>`;
const fmtDate = (s) => {
  if (!s) return '';
  const d = new Date(String(s).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};
const manilaToday = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

const state = { user: null, token: localStorage.getItem('tt_token'), lowOnly: false, openAdd: false };
const isOwner = () => !!state.user && state.user.role === 'owner';

// ---------- API ----------
async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  let res;
  try {
    res = await fetch('/api' + path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  } catch (_) {
    throw new Error('Cannot reach the server. Check your connection and try again.');
  }
  if (res.status === 401 && state.token) { if (typeof logout === 'function') logout(); throw new Error('Your session expired. Please log in again.'); }
  let data = null;
  try { data = await res.json(); } catch (_) { /* no body */ }
  if (!res.ok) throw new Error((data && data.error) || 'Something went wrong. Please try again.');
  return data;
}

// ---------- Icons ----------
let iconQueued = false;
new MutationObserver(() => {
  if (iconQueued || !window.lucide) return;
  iconQueued = true;
  requestAnimationFrame(() => { iconQueued = false; if (document.querySelector('[data-lucide]')) lucide.createIcons(); });
}).observe(document.documentElement, { childList: true, subtree: true });
window.addEventListener('load', () => {
  if (window.lucide) lucide.createIcons();
  if (window.Chart) { Chart.defaults.font.family = "'Plus Jakarta Sans', Inter, sans-serif"; Chart.defaults.color = '#536171'; }
});

// ---------- Toasts ----------
function toast(msg, type = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast ' + (type === 'ok' ? 'toast-ok' : 'toast-err');
  el.innerHTML = ic(type === 'ok' ? 'circle-check' : 'circle-alert') + `<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), type === 'ok' ? 3500 : 6500);
}
const fail = (e) => toast(e.message, 'err');

// ---------- Dialog layers (modal-root for pages, dialog-root for confirms above them) ----------
const layers = { 'modal-root': { opener: null, onClose: null }, 'dialog-root': { opener: null, onClose: null } };
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]):not(.sr-only),select:not([disabled]),textarea:not([disabled])';

function openLayer(rootId, title, html, { size = '', onClose = null } = {}) {
  const root = $('#' + rootId), L = layers[rootId];
  if (!root.firstChild) L.opener = document.activeElement;
  L.onClose = onClose;
  const p = rootId === 'modal-root' ? 'm' : 'd';
  root.innerHTML = `<div class="overlay" id="${p}-ov"><div class="card modal-card ${size}" role="dialog" aria-modal="true" aria-labelledby="${p}-t">
    <div class="row between nowrap mb-4"><h2 class="section-title" id="${p}-t">${esc(title)}</h2>
    <button type="button" class="btn btn-light btn-icon" id="${p}-x" aria-label="Close dialog">${ic('x')}</button></div><div id="${p}-b">${html}</div></div></div>`;
  document.body.classList.add('modal-open');
  $('#' + p + '-x').onclick = () => closeLayer(rootId);
  $('#' + p + '-ov').addEventListener('mousedown', (e) => { if (e.target.id === p + '-ov') closeLayer(rootId); });
  const body = $('#' + p + '-b');
  (body.querySelector('[autofocus]') || body.querySelector(FOCUSABLE) || $('#' + p + '-x')).focus();
  return body;
}
function closeLayer(rootId) {
  const root = $('#' + rootId), L = layers[rootId];
  if (!root.firstChild) return;
  root.innerHTML = '';
  const cb = L.onClose; L.onClose = null;
  if (!$('#modal-root').firstChild && !$('#dialog-root').firstChild) document.body.classList.remove('modal-open');
  if (L.opener && document.contains(L.opener)) L.opener.focus();
  L.opener = null;
  if (cb) cb();
}
const modal = (title, html, opts) => openLayer('modal-root', title, html, opts);
const closeModal = () => closeLayer('modal-root');

document.addEventListener('keydown', (e) => {
  const top = $('#dialog-root').firstChild ? 'dialog-root' : $('#modal-root').firstChild ? 'modal-root' : null;
  if (!top) return;
  if (e.key === 'Escape') { e.preventDefault(); closeLayer(top); return; }
  if (e.key === 'Tab') {
    const items = $$(FOCUSABLE, $('#' + top)).filter((n) => n.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const body = openLayer('dialog-root', title,
      `<p class="text-mute">${esc(message)}</p><div class="form-actions"><button class="btn btn-light" type="button" id="c-no">Cancel</button>
       <button class="btn ${danger ? 'btn-red' : ''}" type="button" id="c-yes">${esc(confirmLabel)}</button></div>`,
      { size: 'small', onClose: () => resolve(false) });
    $('#c-yes', body).onclick = () => { resolve(true); closeLayer('dialog-root'); };
    $('#c-no', body).onclick = () => closeLayer('dialog-root');
    $('#c-no', body).focus();
  });
}

function promptDialog({ title, label, confirmLabel = 'Save', type = 'text', help = '', minlength = 0 }) {
  return new Promise((resolve) => {
    const body = openLayer('dialog-root', title,
      `<form id="p-form">${field(label, (id, a) => `<input class="input" id="${id}" name="v" type="${type}" required minlength="${minlength}" autocomplete="off" ${a}>`, help)}
       <div class="form-actions"><button class="btn btn-light" type="button" id="p-no">Cancel</button><button class="btn" type="submit">${esc(confirmLabel)}</button></div></form>`,
      { size: 'small', onClose: () => resolve(null) });
    $('#p-no', body).onclick = () => closeLayer('dialog-root');
    $('#p-form', body).onsubmit = (e) => { e.preventDefault(); resolve(new FormData(e.target).get('v').trim()); closeLayer('dialog-root'); };
  });
}

// ---------- Forms ----------
let uid = 0;
// field('Label', (id, aria) => '<input id=.. >', 'optional help text')
function field(label, control, help = '', cls = '') {
  const id = 'f' + ++uid;
  return `<div class="field ${cls}"><label class="lbl" for="${id}">${label}</label>${control(id, help ? `aria-describedby="${id}-h"` : '')}${help ? `<p class="help" id="${id}-h">${help}</p>` : ''}</div>`;
}

// Wraps a form submit: disables the button, shows progress, shows errors next to the button.
function onSubmit(form, handler) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('[type=submit]', form), err = $('.form-error', form);
    if (err) err.innerHTML = '';
    const label = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = ic('loader-circle', 'spin') + ' ' + esc(btn.dataset.busy || 'Saving…');
    try { await handler(new FormData(form)); }
    catch (ex) { if (err) err.innerHTML = ic('circle-alert') + `<span>${esc(ex.message)}</span>`; else toast(ex.message, 'err'); }
    finally { if (document.contains(btn)) { btn.disabled = false; btn.innerHTML = label; } }
  });
}

// ---------- Small components ----------
const skeleton = () => `<div aria-busy="true" aria-label="Loading"><div class="skeleton mb-6" style="height:36px;width:220px"></div>
  <div class="grid-kpi">${'<div class="skeleton" style="height:118px"></div>'.repeat(4)}</div><div class="skeleton" style="height:260px"></div></div>`;
const empty = (icon, title, text, action = '') => `<div class="empty">${ic(icon)}<p class="strong">${esc(title)}</p><p>${esc(text)}</p>${action}</div>`;
const pageHead = (title, actions = '', sub = '') => `<div class="page-head"><div><h1 class="page-title" id="page-h" tabindex="-1">${esc(title)}</h1>${sub ? `<p class="text-mute mt-1">${esc(sub)}</p>` : ''}</div>${actions ? `<div class="row">${actions}</div>` : ''}</div>`;
const kpi = (icon, label, value, sub = '') => `<div class="kpi"><div class="kpi-top"><span class="kpi-icon">${ic(icon)}</span><span class="kpi-label">${label}</span></div><div class="kpi-value">${value}</div><div class="kpi-sub">${sub}</div></div>`;
const thumb = (p, cls = '') => p.image_url
  ? `<img class="thumb ${cls}" src="${esc(p.image_url)}" alt="" loading="lazy" width="96" height="96">`
  : `<span class="thumb ph ${cls}" aria-hidden="true">${ic('package')}</span>`;
const stockBadge = (p) => p.stock < 1 ? `<span class="badge badge-red">${ic('circle-x')}Out of stock</span>`
  : p.low_stock ? `<span class="badge badge-amber">${ic('triangle-alert')}Low · ${p.stock} left</span>`
  : `<span class="badge badge-green">${ic('circle-check')}In stock</span>`;

// Shrinks a photo in the browser so uploads stay small (max 480px, JPEG).
async function imageToDataUrl(file, max = 480) {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > 15 * 1024 * 1024) throw new Error('That photo is too large (max 15 MB).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('Could not read that image. Try a JPEG or PNG.')); i.src = url; });
    const s = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}
