/* app.js: login, navigation shell, routing, start-up */
function logout() {
  state.token = null; state.user = null;
  localStorage.removeItem('tt_token');
  destroyChart();
  history.replaceState(null, '', location.pathname);
  renderLogin();
}

function renderLogin(message = '') {
  document.title = 'Log in · TalaTinda';
  $('#app').innerHTML = `<main id="main" class="auth">
    <section class="auth-brand" aria-label="About TalaTinda">
      <div class="auth-awning" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span></div>
      <div class="auth-brand-head"><span class="logo-mark"><img src="/images/logo.png" alt=""></span>
        <div><p class="auth-name">TalaTinda</p><p class="auth-tag">Bawat Tinda, May Tala.</p></div></div>
      <p class="auth-lead">A simple companion for your sari-sari store: stock, sales and utang, all in one place.</p>
      <ul class="auth-points">
        <li><span class="kpi-icon">${ic('package')}</span>Always know what is in stock</li>
        <li><span class="kpi-icon">${ic('shopping-cart')}</span>Record sales in seconds</li>
        <li><span class="kpi-icon">${ic('book-open')}</span>Keep every utang accounted for</li></ul></section>
    <section class="auth-form"><form id="lf" class="auth-box" novalidate>
      <h1 class="page-title">Welcome back</h1><p class="text-mute mt-1 mb-6">Log in to manage your store.</p>
      ${message ? `<p class="form-error" role="alert" style="margin-bottom:1rem">${ic('circle-alert')}<span>${esc(message)}</span></p>` : ''}
      ${field('Email', (id, a) => `<input class="input" id="${id}" name="email" type="email" required autocomplete="username" autofocus ${a}>`)}
      <div class="mt-4">${field('Password', (id, a) => `<div class="input-wrap"><input class="input" style="padding-left:.9rem;padding-right:3.2rem" id="${id}" name="password" type="password" required autocomplete="current-password" ${a}>
        <button type="button" class="btn btn-light btn-icon btn-sm input-btn" id="eye" aria-label="Show password" aria-pressed="false">${ic('eye')}</button></div>`)}</div>
      <p class="form-error" role="alert"></p>
      <button class="btn btn-lg w-full mt-6" type="submit" data-busy="Logging in…">Log in</button>
      <p class="auth-foot">New store? <button type="button" class="link-btn" id="goreg">Create a store account</button><br>Forgot your password? Ask the store owner to reset it.</p></form>
      <nav class="auth-resource-links" aria-label="Project information"><a href="/architecture">System architecture</a><a href="/compare.html">AI slop vs engineered</a></nav></section></main>`;
  $('#goreg').onclick = () => renderRegister();
  $('#eye').onclick = () => {
    const i = $('[name=password]'), show = i.type === 'password';
    i.type = show ? 'text' : 'password';
    $('#eye').setAttribute('aria-pressed', show); $('#eye').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    $('#eye').innerHTML = ic(show ? 'eye-off' : 'eye');
  };
  onSubmit($('#lf'), async (fd) => {
    const email = String(fd.get('email') || '').trim(), password = String(fd.get('password') || '');
    if (!email || !password) throw new Error('Enter your email and password.');
    const r = await api('/auth/login', { method: 'POST', body: { email, password } });
    state.token = r.token; state.user = r.user;
    localStorage.setItem('tt_token', r.token);
    location.hash = '#/dashboard';
    renderShell();
  });
}

function renderRegister() {
  document.title = 'Create a store · TalaTinda';
  $('#app').innerHTML = `<main id="main" class="auth">
    <section class="auth-brand" aria-label="About TalaTinda"><div class="auth-awning" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span></div>
      <div class="auth-brand-head"><span class="logo-mark"><img src="/images/logo.png" alt=""></span>
      <div><p class="auth-name">TalaTinda</p><p class="auth-tag">Bawat Tinda, May Tala.</p></div></div>
      <p class="auth-lead">Create your store in a minute. You become the owner and can add helpers later.</p></section>
    <section class="auth-form"><form id="rf" class="auth-box" novalidate>
      <h1 class="page-title">Create a store account</h1><p class="text-mute mt-1 mb-6">Free to try. Your data stays in your own store.</p>
      ${field('Store name', (id, a) => `<input class="input" id="${id}" name="storeName" required maxlength="80" autocomplete="organization" autofocus ${a}>`)}
      <div class="mt-4">${field('Your name', (id, a) => `<input class="input" id="${id}" name="name" required maxlength="120" autocomplete="name" ${a}>`)}</div>
      <div class="mt-4">${field('Email', (id, a) => `<input class="input" id="${id}" name="email" type="email" required autocomplete="username" ${a}>`)}</div>
      <div class="mt-4">${field('Password', (id, a) => `<input class="input" id="${id}" name="password" type="password" required minlength="8" autocomplete="new-password" ${a}>`, 'At least 8 characters.')}</div>
      <p class="form-error" role="alert"></p>
      <button class="btn btn-lg w-full mt-6" type="submit" data-busy="Creating…">Create store</button>
      <p class="auth-foot">Already have an account? <button type="button" class="link-btn" id="goback">Log in</button></p></form></section></main>`;
  $('#goback').onclick = () => renderLogin();
  onSubmit($('#rf'), async (fd) => {
    const r = await api('/auth/register', { method: 'POST', body: Object.fromEntries(fd) });
    state.token = r.token; state.user = r.user;
    localStorage.setItem('tt_token', r.token);
    location.hash = '#/dashboard';
    renderShell();
    toast('Store created. Welcome to TalaTinda!');
  });
}

const routes = {
  dashboard: { label: 'Dashboard', icon: 'layout-dashboard', view: viewDashboard },
  sales: { label: 'New sale', icon: 'shopping-cart', view: viewSale },
  history: { label: 'Sales', icon: 'receipt', view: viewHistory },
  products: { label: 'Products', icon: 'package', view: viewProducts },
  customers: { label: 'Utang', icon: 'book-open', view: viewCustomers },
  stock: { label: 'Stock', icon: 'boxes', owner: true, view: viewStock },
  reports: { label: 'Reports', icon: 'chart-column', owner: true, view: viewReports },
  users: { label: 'Users', icon: 'users', owner: true, view: viewUsers },
};

const initials = (n) => n.replace(/\s*\(.*\)\s*/, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

function renderShell() {
  const items = Object.entries(routes).filter(([, r]) => !r.owner || isOwner());
  $('#app').innerHTML = `<header class="topbar ${items.length > 6 ? 'dense' : ''}"><div class="topbar-in">
      <a href="#/dashboard" class="brand" aria-label="TalaTinda home"><span class="logo-mark sm"><img src="/images/logo.png" alt=""></span><span>TalaTinda</span></a>
      <nav class="nav" id="nav" aria-label="Main">${items.map(([k, r]) => `<a href="#/${k}" data-k="${k}" class="nav-link">${ic(r.icon)}<span>${r.label}</span></a>`).join('')}</nav>
      <div class="topbar-user"><span class="avatar" title="${esc(state.user.name)} (${state.user.role})" aria-hidden="true">${esc(initials(state.user.name))}</span><span class="badge badge-gray role-badge">${state.user.role === 'owner' ? 'Owner' : 'Helper'}</span>
        <button class="btn btn-light btn-sm" id="lo" type="button" aria-label="Log out ${esc(state.user.name)}">${ic('log-out')}<span class="lo-text">Log out</span></button>
        <button class="btn btn-light btn-icon btn-sm burger" id="bg" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="nav">${ic('menu')}</button></div></div></header>
    <main id="main" class="page" tabindex="-1"></main>
    <footer class="site-foot"><span>${esc(state.user.store_name || 'TalaTinda')}</span></footer>`;
  $('#lo').onclick = logout;
  $('#bg').onclick = () => {
    const open = $('#nav').classList.toggle('open');
    $('#bg').setAttribute('aria-expanded', open); $('#bg').setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  };
  route();
}

async function route() {
  if (!state.user) return;
  closeLayer('dialog-root'); closeLayer('modal-root');
  let key = location.hash.replace('#/', '') || 'dashboard';
  if (!routes[key] || (routes[key].owner && !isOwner())) key = 'dashboard';
  $$('#nav a').forEach((a) => { const on = a.dataset.k === key; a.classList.toggle('active', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  $('#nav').classList.remove('open'); $('#bg').setAttribute('aria-expanded', 'false');
  document.title = `${routes[key].label} · TalaTinda`;
  destroyChart();
  const main = $('#main');
  main.innerHTML = skeleton();
  try {
    await routes[key].view(main);
    window.scrollTo(0, 0);
    const h = $('#page-h'); if (h) h.focus({ preventScroll: true });
  } catch (e) {
    main.innerHTML = `<div class="card">${empty('circle-alert', 'Could not load this page', e.message, `<button class="btn mt-2" type="button" id="retry">${ic('refresh-cw')}Try again</button>`)}</div>`;
    $('#retry').onclick = route;
  }
}
window.addEventListener('hashchange', route);

(async function init() {
  if (!state.token) return renderLogin();
  try { state.user = (await api('/auth/me')).user; renderShell(); } catch (_) { if (!state.user) renderLogin(); }
})();
