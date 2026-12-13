/* views.js: one function per page. Each receives the <main> element. */
let charts = [], extraCharts = [];
function destroyChart() {
  [...charts, ...extraCharts].forEach((instance) => instance.destroy());
  charts = []; extraCharts = [];
}
function destroyReportCharts() { charts.forEach((instance) => instance.destroy()); charts = []; }
const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

const payBadge = (t) => t === 'credit' ? `<span class="badge badge-amber">${ic('book-open')}Utang</span>`
  : t === 'gcash' ? `<span class="badge badge-green">${ic('qr-code')}GCash / QR Ph</span>`
    : `<span class="badge badge-green">${ic('banknote')}Cash</span>`;

function salesTable(rows) {
  if (!rows.length) return empty('receipt', 'No sales yet', 'Sales you record will show up here.');
  return `<div class="table-wrap"><table class="tbl"><caption class="sr-only">Sales</caption><thead><tr><th scope="col">Date</th><th scope="col">Items</th><th scope="col">Payment</th><th scope="col">Customer</th><th scope="col">Recorded by</th><th scope="col" class="num">Total</th></tr></thead><tbody>
    ${rows.map((s) => `<tr><td class="sm">${fmtDate(s.created_at)}<div class="text-mute">#${s.id}</div></td><td>${esc(s.items_summary || '')}</td><td>${payBadge(s.payment_method || s.payment_type)}</td>
    <td>${esc(s.customer_name || '')}</td><td>${esc(s.cashier)}</td><td class="num strong">${peso(s.total)}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- Dashboard ----------
async function viewDashboard(el) {
  const d = await api('/dashboard'), owner = isOwner();
  const h = new Date().getHours();
  const hi = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const name = state.user.name.replace(/\s*\(.*\)\s*/, '');
  el.innerHTML = pageHead(`${hi}, ${name}`,
    `<a class="btn" href="#/sales">${ic('shopping-cart')}New sale</a>${owner ? `<a class="btn btn-light" href="#/products" id="qa-add">${ic('plus')}Add product</a>` : ''}`,
    `Here is how ${state.user.store_name || 'your store'} is doing.`) +
    `<div class="grid-kpi">
      ${kpi('package', 'Products', d.product_count, 'active items')}
      ${owner ? kpi('wallet', 'Inventory value', peso(d.inventory_value), 'at cost price') : ''}
      ${owner ? kpi('banknote', "Today's sales", peso(d.today.total_sales), `${d.today.transactions} transaction${d.today.transactions === 1 ? '' : 's'}`) : ''}
      ${owner ? kpi('book-open', 'Outstanding utang', peso(d.outstanding_credit), 'to be collected') : kpi('triangle-alert', 'Low-stock items', d.low_stock.length, 'need restocking')}
    </div>
    <div class="grid-2">
      ${owner ? `<section class="card" aria-labelledby="c7-h"><h2 class="section-title mb-4" id="c7-h">Sales, last 7 days</h2><div class="chart-box"><canvas id="c7" role="img" aria-label="Bar chart of daily sales for the last 7 days: ${d.last7.map((x) => `${x.day.slice(5)} ${peso(x.total)}`).join(', ')}"></canvas></div></section>` : ''}
      <section class="card" aria-labelledby="ls-h"><div class="row between mb-4"><h2 class="section-title" id="ls-h">Low stock</h2>
        ${d.low_stock.length ? `<a class="btn btn-light btn-sm" href="#/products" id="vlow">View products</a>` : ''}</div>
        ${d.low_stock.length ? `<ul style="list-style:none;margin:0;padding:0">${d.low_stock.slice(0, 6).map((p) => `<li class="row between nowrap" style="padding:.6rem 0;border-bottom:1px solid #f1f3f5">
          <span class="cell-prod">${thumb(p)}<span class="strong">${esc(p.name)}</span></span>
          <span class="badge ${p.stock < 1 ? 'badge-red' : 'badge-amber'}">${ic(p.stock < 1 ? 'circle-x' : 'triangle-alert')}${p.stock < 1 ? 'Out of stock' : p.stock + ' left'}</span></li>`).join('')}</ul>
          ${d.low_stock.length > 6 ? `<p class="text-mute sm mt-2">and ${d.low_stock.length - 6} more</p>` : ''}`
        : empty('circle-check', 'All stocked up', 'No product is running low right now.')}</section>
    </div>
    <section class="card mt-6" aria-labelledby="rt-h"><h2 class="section-title mb-4" id="rt-h">Recent transactions</h2>${salesTable(d.recent_sales)}</section>`;
  const qa = $('#qa-add'); if (qa) qa.onclick = () => { state.openAdd = true; };
  const vl = $('#vlow'); if (vl) vl.onclick = () => { state.lowOnly = true; };
  if (owner && window.Chart) {
    charts.push(new Chart($('#c7'), { type: 'bar',
      data: { labels: d.last7.map((x) => x.day.slice(5)), datasets: [{ label: 'Sales (₱)', data: d.last7.map((x) => x.total), backgroundColor: '#19365B', borderRadius: 6, maxBarThickness: 40 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, grid: { color: '#E5E8EC' } }, x: { grid: { display: false } } } } }));
  }
}

// ---------- New sale ----------
async function viewSale(el) {
  const [products, customers, cats] = await Promise.all([api('/products'), api('/customers'), api('/categories')]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const cart = new Map();
  let cat = '', pay = 'cash', busy = false;
  let cameraStream = null, scanTimer = null, scanning = false, cameraStarting = false, cameraAttempt = 0;
  const usedCats = cats.filter((c) => products.some((p) => p.category_id === c.id));
  const custOption = (c) => `<option value="${c.id}">${esc(c.name)}${c.balance > 0 ? ` (owes ${peso(c.balance)})` : ''}</option>`;

  el.innerHTML = pageHead('New sale', '', 'Tap a product to add it to the cart.') + `<div class="pos-layout">
    <section aria-label="Products">
      <div class="sale-search mb-4"><div class="input-wrap"><label class="sr-only" for="q">Search products</label>${ic('search')}<input id="q" class="input" type="search" placeholder="Search by name or type a barcode, then press Enter" autocomplete="off"></div>
        <button class="btn btn-light" id="sale-camera" type="button">${ic('camera')}Scan barcode</button></div>
      <div class="camera-scanner hidden mb-4" id="sale-scanner"><video id="sale-video" muted playsinline aria-label="Live camera view for barcode scanning"></video>
        <div class="row between"><p class="help" id="sale-cam-status" role="status" aria-live="polite">Point the camera at a product barcode.</p><button class="btn btn-light btn-sm" id="sale-stop" type="button">${ic('x')}Stop camera</button></div></div>
      <div class="chips mb-4" id="chips" role="group" aria-label="Filter by category"></div>
      <div class="pgrid" id="plist"></div></section>
    <section class="card sticky-card" id="cartp" aria-labelledby="cart-h">
      <div class="row between nowrap mb-2"><h2 class="section-title" id="cart-h">Cart <span class="badge badge-gray" id="cc">0</span></h2><button class="link-btn hidden" id="clr" type="button">Clear cart</button></div>
      <div id="cart"></div>
      <div class="totalrow"><span>Total</span><span id="tot">${peso(0)}</span></div>
      <div class="seg full pay-options" role="radiogroup" aria-label="Payment type">
        <label class="seg-opt"><input type="radio" name="pay" value="cash" checked><span>${ic('banknote')}Cash</span></label>
        <label class="seg-opt"><input type="radio" name="pay" value="gcash"><span>${ic('qr-code')}GCash / QR Ph</span></label>
        <label class="seg-opt"><input type="radio" name="pay" value="credit"><span>${ic('book-open')}Utang</span></label></div>
      <div id="cashbox" class="mt-4">${field('Cash received (optional)', (id, a) => `<input class="input" id="${id}" name="rcv" inputmode="decimal" type="number" min="0" step="0.01" ${a}>`, 'Enter the amount handed over to see the change.')}<p class="hint-line" id="chg" aria-live="polite"></p></div>
      <div id="gcashbox" class="mt-4 hidden"><p class="help">A GCash / QR Ph checkout link will open. The sale is recorded after payment is confirmed.</p></div>
      <div id="creditbox" class="mt-4 hidden"><div class="field"><label class="lbl" for="cust">Customer</label><div class="row nowrap"><select class="input" id="cust"><option value="">Choose a customer</option>${customers.map(custOption).join('')}</select>
        <button class="btn btn-light btn-icon" id="newc" type="button" aria-label="Add new customer">${ic('user-plus')}</button></div></div></div>
      <button class="btn btn-lg w-full mt-4" id="go" type="button" disabled>Record sale</button>
      <p class="form-error" id="serr" role="alert"></p><p class="hint-line" id="hint"></p></section></div>
    <div class="mobilebar" id="mbar"><button class="btn btn-lg w-full" id="mgo" type="button"></button></div>`;

  const drawChips = () => {
    $('#chips').innerHTML = [['', 'All'], ...usedCats.map((c) => [String(c.id), c.name])]
      .map(([v, n]) => `<button type="button" class="chip" data-cat="${v}" aria-pressed="${cat === v}">${esc(n)}</button>`).join('');
  };
  const matches = () => {
    const q = $('#q').value.trim().toLowerCase();
    return products.filter((p) => p.name.toLowerCase().includes(q) && (!cat || String(p.category_id) === cat));
  };
  const drawProducts = (focusId) => {
    const list = matches();
    $('#plist').innerHTML = list.map((p) => {
      const n = cart.get(p.id) || 0;
      const tag = p.stock < 1 ? `<span class="badge badge-red">Out</span>` : p.low_stock ? `<span class="badge badge-amber">${ic('triangle-alert')}${p.stock} left</span>` : `<span class="sm text-mute">${p.stock} left</span>`;
      return `<button type="button" class="ptile" data-id="${p.id}" ${p.stock < 1 ? 'disabled' : ''} aria-label="Add ${esc(p.name)}, ${peso(p.selling_price)}, ${p.stock} in stock${n ? `, ${n} in cart` : ''}">
        ${thumb(p)}${n ? `<span class="ptile-qty" aria-hidden="true">${n}</span>` : ''}<span class="ptile-name">${esc(p.name)}</span>
        <span class="ptile-row"><strong>${peso(p.selling_price)}</strong>${tag}</span></button>`;
    }).join('') || `<div style="grid-column:1/-1">${empty('search-x', 'No products found', 'Try a different search or category.')}</div>`;
    if (focusId) { const b = $(`[data-id="${focusId}"]`, $('#plist')); if (b) b.focus(); }
  };
  const total = () => Math.round([...cart].reduce((a, [id, q]) => a + byId.get(id).selling_price * q, 0) * 100) / 100;

  function refresh() {
    const t = total(), count = [...cart.values()].reduce((a, b) => a + b, 0);
    $('#tot').textContent = peso(t);
    $('#cc').textContent = count;
    $('#clr').classList.toggle('hidden', !cart.size);
    const needCust = pay === 'credit' && !$('#cust').value;
    $('#go').disabled = busy || !cart.size || needCust;
    $('#go').textContent = cart.size ? `${pay === 'gcash' ? 'Continue to checkout' : 'Record sale'} · ${peso(t)}` : 'Record sale';
    $('#hint').innerHTML = !cart.size ? 'Add at least one product to continue.' : needCust ? `${ic('info')}Choose who this utang is for.` : '';
    const rcv = Number($('[name=rcv]').value);
    $('#chg').innerHTML = pay === 'cash' && rcv > 0 && t > 0
      ? (rcv >= t ? `${ic('coins')}Change: <strong class="pos">${peso(rcv - t)}</strong>` : `${ic('triangle-alert')}<span class="neg">Short by ${peso(t - rcv)}</span>`) : '';
    $('#mbar').classList.toggle('show', cart.size > 0);
    $('#mgo').innerHTML = `${ic('shopping-cart')}View cart · ${count} item${count === 1 ? '' : 's'} · ${peso(t)}`;
  }
  function drawCart(focusSel) {
    $('#cart').innerHTML = cart.size ? [...cart].map(([id, qty]) => {
      const p = byId.get(id);
      return `<div class="crow">${thumb(p)}<div class="min-0"><div class="strong truncate">${esc(p.name)}</div><div class="sm text-mute">${peso(p.selling_price)} each</div></div>
        <button type="button" class="btn btn-light btn-icon btn-sm" data-rm="${id}" aria-label="Remove ${esc(p.name)} from cart">${ic('trash-2')}</button>
        <div class="crow-line"><div class="stepper"><button type="button" data-dec="${id}" aria-label="Decrease quantity of ${esc(p.name)}">${ic('minus')}</button>
          <input type="number" inputmode="numeric" min="1" max="${p.stock}" value="${qty}" data-qty="${id}" aria-label="Quantity of ${esc(p.name)}">
          <button type="button" data-inc="${id}" aria-label="Increase quantity of ${esc(p.name)}">${ic('plus')}</button></div>
          <strong>${peso(p.selling_price * qty)}</strong></div></div>`;
    }).join('') : empty('shopping-basket', 'Cart is empty', 'Tap a product on the left to add it.');
    refresh();
    if (focusSel) { const n = $(focusSel, $('#cart')); if (n) n.focus(); }
  }
  function setQty(id, q, focusSel) {
    const p = byId.get(id);
    if (q > p.stock) { q = p.stock; toast(`Only ${p.stock} of ${p.name} in stock.`, 'err'); }
    if (q < 1) cart.delete(id); else cart.set(id, q);
    drawCart(q < 1 ? null : focusSel);
    drawProducts();
  }
  const addToCart = (id, focusTile) => {
    const p = byId.get(id), cur = cart.get(id) || 0;
    if (cur + 1 > p.stock) return toast(`Only ${p.stock} of ${p.name} in stock.`, 'err');
    cart.set(id, cur + 1); drawCart(); drawProducts(focusTile ? id : null);
  };

  const stopSaleCamera = () => {
    cameraAttempt++;
    cameraStarting = false;
    scanning = false;
    clearTimeout(scanTimer);
    scanTimer = null;
    if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    const video = $('#sale-video');
    if (video) video.srcObject = null;
  };
  const saleScanStatus = (message, error = false) => {
    const status = $('#sale-cam-status');
    status.className = error ? 'help neg' : 'help';
    status.textContent = message;
  };
  const addScannedProduct = (barcode) => {
    const product = products.find((p) => p.barcode === barcode);
    if (!product) {
      saleScanStatus(`No product matches barcode ${barcode}. Add it to Products first.`, true);
      return;
    }
    if (product.stock < 1) {
      saleScanStatus(`${product.name} is out of stock.`, true);
      return;
    }
    if ((cart.get(product.id) || 0) >= product.stock) {
      saleScanStatus(`Only ${product.stock} ${product.name} in stock; the cart already has that many.`, true);
      return;
    }
    addToCart(product.id, false);
    saleScanStatus(`Added ${product.name} to the cart.`);
  };
  const startSaleCamera = async () => {
    const scanner = $('#sale-scanner'), video = $('#sale-video');
    if (cameraStarting || cameraStream || scanning) return;
    scanner.classList.remove('hidden');
    if (!window.BarcodeDetector) {
      saleScanStatus('Camera barcode scanning is not supported in this browser. You can type the barcode instead.', true);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      saleScanStatus('Camera access is unavailable. Open this site over HTTPS or use a supported browser.', true);
      return;
    }
    const attempt = ++cameraAttempt;
    cameraStarting = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
      if (attempt !== cameraAttempt || !document.contains(video)) {
        stream.getTracks().forEach((track) => track.stop());
        if (attempt === cameraAttempt) cameraStarting = false;
        return;
      }
      cameraStarting = false;
      cameraStream = stream;
      video.srcObject = stream;
      await video.play();
      if (!document.contains(video)) { stopSaleCamera(); return; }
      const detector = new window.BarcodeDetector();
      scanning = true;
      saleScanStatus('Point the camera at a product barcode.');
      const scan = async () => {
        if (!scanning) return;
        if (!document.contains(video)) { stopSaleCamera(); return; }
        try {
          const codes = await detector.detect(video);
          const found = codes.find((code) => /^\d{8,14}$/.test(code.rawValue || ''));
          if (found) {
            stopSaleCamera();
            addScannedProduct(found.rawValue);
            return;
          }
          if (scanning) scanTimer = setTimeout(scan, 180);
        } catch (error) {
          stopSaleCamera();
          saleScanStatus(`Could not scan this barcode: ${error.message}`, true);
        }
      };
      scan();
    } catch (error) {
      if (attempt !== cameraAttempt) return;
      cameraStarting = false;
      stopSaleCamera();
      saleScanStatus(error.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access or type the barcode instead.'
        : `Could not start the camera: ${error.message}`, true);
    }
  };

  $('#sale-camera').onclick = startSaleCamera;
  $('#sale-stop').onclick = () => { stopSaleCamera(); $('#sale-scanner').classList.add('hidden'); };
  $('#q').oninput = () => drawProducts();
  $('#q').onkeydown = (e) => { if (e.key === 'Enter') { const code = $('#q').value.trim(); const m = products.find((p) => p.barcode && p.barcode === code && p.stock > 0) || matches().find((p) => p.stock > 0); if (m) { addToCart(m.id, false); $('#q').select(); } } };
  $('#chips').onclick = (e) => { const b = e.target.closest('[data-cat]'); if (b) { cat = b.dataset.cat; drawChips(); drawProducts(); } };
  $('#plist').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) addToCart(Number(b.dataset.id), true); };
  $('#cart').onclick = (e) => {
    const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]'), rm = e.target.closest('[data-rm]');
    if (inc) setQty(Number(inc.dataset.inc), (cart.get(Number(inc.dataset.inc)) || 0) + 1, `[data-inc="${inc.dataset.inc}"]`);
    else if (dec) setQty(Number(dec.dataset.dec), (cart.get(Number(dec.dataset.dec)) || 0) - 1, `[data-dec="${dec.dataset.dec}"]`);
    else if (rm) { cart.delete(Number(rm.dataset.rm)); drawCart(); drawProducts(); }
  };
  $('#cart').onchange = (e) => { const id = Number(e.target.dataset.qty); if (id) setQty(id, Math.max(0, Math.floor(Number(e.target.value)) || 1), `[data-qty="${id}"]`); };
  $('#clr').onclick = async () => {
    if (await confirmDialog({ title: 'Clear the cart?', message: 'All items in the cart will be removed.', confirmLabel: 'Clear cart', danger: true })) { cart.clear(); drawCart(); drawProducts(); }
  };
  $$('[name=pay]', el).forEach((r) => (r.onchange = () => {
    pay = r.value;
    $('#cashbox').classList.toggle('hidden', pay !== 'cash');
    $('#gcashbox').classList.toggle('hidden', pay !== 'gcash');
    $('#creditbox').classList.toggle('hidden', pay !== 'credit');
    refresh();
  }));
  $('[name=rcv]').oninput = refresh;
  $('#cust').onchange = refresh;
  $('#newc').onclick = () => customerForm({ onSaved: (c) => {
    customers.push({ ...c, balance: 0 });
    $('#cust').insertAdjacentHTML('beforeend', custOption({ ...c, balance: 0 }));
    $('#cust').value = c.id; refresh();
  } });
  $('#mgo').onclick = () => $('#cartp').scrollIntoView({ behavior: smooth(), block: 'start' });

  $('#go').onclick = async () => {
    stopSaleCamera();
    busy = true; refresh();
    const btn = $('#go'); btn.innerHTML = `${ic('loader-circle', 'spin')} Recording…`; $('#serr').innerHTML = '';
    const received = Number($('[name=rcv]').value) || 0;
    try {
      if (pay === 'gcash') {
        const checkout = await api('/payments/sales', { method: 'POST', body: {
          items: [...cart].map(([product_id, quantity]) => ({ product_id, quantity })),
        } });
        cart.clear(); drawCart(); drawProducts();
        modal('GCash / QR Ph checkout', `<p class="text-mute mb-4">Complete payment to record this sale. The total is ${peso(checkout.amount)}.</p>
          <a class="btn btn-lg w-full" href="${esc(checkout.invoice_url)}" target="_blank" rel="noopener">${ic('qr-code')}Open secure checkout</a>
          <p class="hint-line mt-4">Once payment is confirmed, the sale will appear in Sales history and inventory will be updated.</p>`,
          { size: 'small', onClose: () => viewSale(el) });
        busy = false; refresh();
        return;
      }
      const s = await api('/sales', { method: 'POST', body: { payment_type: pay, customer_id: pay === 'credit' ? $('#cust').value : null,
        items: [...cart].map(([product_id, quantity]) => ({ product_id, quantity })) } });
      const change = pay === 'cash' && received >= s.total ? received - s.total : null;
      modal('Sale recorded', `<p class="text-mute mb-4">Sale #${s.id}${s.customer_name ? ' for ' + esc(s.customer_name) : ''} · ${payBadge(s.payment_method || s.payment_type)}</p>
        <ul class="receipt-list">${s.items.map((i) => `<li><span>${esc(i.product_name)} <span class="text-mute">× ${i.quantity}</span></span><span>${peso(i.subtotal)}</span></li>`).join('')}</ul>
        <div class="receipt-sum big"><span>Total</span><span>${peso(s.total)}</span></div>
        ${change !== null ? `<div class="receipt-sum"><span>Cash received</span><span>${peso(received)}</span></div><div class="receipt-sum strong pos"><span>Change</span><span>${peso(change)}</span></div>` : ''}
        ${s.payment_type === 'credit' ? `<p class="hint-line">${ic('book-open')}Added to the customer's utang ledger.</p>` : ''}
        <div class="form-actions"><button class="btn btn-lg" type="button" id="nx" autofocus>Start new sale</button></div>`,
        { size: 'small', onClose: () => viewSale(el) });
      $('#nx').onclick = closeModal;
    } catch (err) {
      busy = false; refresh();
      $('#serr').innerHTML = ic('circle-alert') + `<span>${esc(err.message)}</span>`;
    }
  };
  drawChips(); drawProducts(); drawCart();
}

// ---------- Sales history ----------
async function viewHistory(el) {
  const today = manilaToday();
  let pay = '', rows = [];
  el.innerHTML = pageHead('Sales', '', 'Every sale recorded in the store.') + `<section class="card" aria-label="Sales list">
    <div class="row between mb-4" style="align-items:flex-end"><div class="row" style="align-items:flex-end">
      ${field('Date', (id) => `<input class="input" type="date" id="${id}" name="hd" max="${today}">`)}
      <div class="chips" id="chips" role="group" aria-label="Filter by payment type"></div></div>
      <p class="text-mute" id="sum" aria-live="polite"></p></div><div id="t"></div></section>`;
  const draw = () => {
    $('#chips').innerHTML = [['', 'All'], ['cash', 'Cash'], ['gcash', 'GCash / QR Ph'], ['credit', 'Utang']].map(([v, n]) => `<button type="button" class="chip" data-p="${v}" aria-pressed="${pay === v}">${n}</button>`).join('');
    const list = rows.filter((s) => !pay || (s.payment_method || s.payment_type) === pay);
    const sum = list.reduce((a, s) => a + s.total, 0);
    $('#sum').innerHTML = `${list.length} sale${list.length === 1 ? '' : 's'} · <strong class="text-navy">${peso(sum)}</strong>`;
    $('#t').innerHTML = salesTable(list);
  };
  const load = async () => { const d = $('[name=hd]').value; rows = await api('/sales?limit=300' + (d ? '&date=' + d : '')); draw(); };
  $('#chips').onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) { pay = b.dataset.p; draw(); } };
  $('[name=hd]').onchange = () => load().catch(fail);
  await load();
}

// ---------- Products ----------
function productForm(p, cats, onSaved) {
  let imageData; // undefined = unchanged, string = new photo, null = remove
  let cameraStream = null, scanTimer = null, scanning = false;
  const stopCamera = () => {
    scanning = false;
    clearTimeout(scanTimer);
    if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    const video = $('#bcvideo', body);
    if (video) video.srcObject = null;
    $('#bcscan', body)?.classList.add('hidden');
  };
  const body = modal(p ? 'Edit product' : 'Add product', `<form id="pf">
    <div class="photo-row mb-6"><div class="photo-prev" id="pprev"></div><div>
      <div class="photo-actions"><input type="file" id="pfile" class="sr-only" accept="image/*"><label for="pfile" class="btn btn-light">${ic('image-plus')}<span id="plabel">Add photo</span></label>
      <button type="button" class="btn btn-light hidden" id="prm">${ic('trash-2')}Remove</button></div>
      <p class="help mt-2">Optional. Photos are resized automatically, so any phone picture works.</p></div></div>
    <div class="grid-form">
      <div class="field span-2"><label class="lbl" for="pbar">Barcode (optional)</label><div class="row barcode-row"><input class="input" id="pbar" name="barcode" inputmode="numeric" maxlength="14" value="${esc(p?.barcode)}" aria-describedby="bcres">
        <button class="btn btn-light" id="blook" type="button">${ic('scan-search')}Look up</button><button class="btn btn-light" id="bcamera" type="button">${ic('camera')}Scan with camera</button></div>
        <p class="help" id="bcres" aria-live="polite">Scan a barcode with your camera, or look up a typed code using Open Food Facts.</p>
        <div class="camera-scanner hidden" id="bcscan"><video id="bcvideo" muted playsinline aria-label="Live camera view for barcode scanning"></video>
          <div class="row between"><p class="help" id="camstatus" role="status" aria-live="polite">Point the camera at a product barcode.</p><button class="btn btn-light btn-sm" id="bcstop" type="button">${ic('x')}Stop camera</button></div></div></div>
      ${field('Product name', (id, a) => `<input class="input" id="${id}" name="name" required maxlength="120" value="${esc(p?.name)}" ${a}>`, '', 'span-2')}
      <div class="field span-2"><label class="lbl" for="pcat">Category</label><div class="row nowrap"><select class="input" id="pcat" name="category_id"><option value="">No category</option>
        ${cats.map((c) => `<option value="${c.id}" ${p && p.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <button class="btn btn-light btn-icon" id="nc" type="button" aria-label="Add new category">${ic('folder-plus')}</button></div></div>
      ${field('Cost price (₱)', (id, a) => `<input class="input" id="${id}" name="cost_price" type="number" inputmode="decimal" step="0.01" min="0" required value="${p ? p.cost_price : ''}" ${a}>`, 'What you pay to buy one.')}
      ${field('Selling price (₱)', (id, a) => `<input class="input" id="${id}" name="selling_price" type="number" inputmode="decimal" step="0.01" min="0" required value="${p ? p.selling_price : ''}" ${a}>`, 'What the customer pays.')}
      <p class="hint-line span-2" id="margin" aria-live="polite"></p>
      ${field('Low-stock alert at', (id, a) => `<input class="input" id="${id}" name="low_stock_threshold" type="number" inputmode="numeric" min="0" step="1" required value="${p ? p.low_stock_threshold : 5}" ${a}>`, 'You will be warned at or below this number.')}
      ${p ? '' : field('Starting stock', (id, a) => `<input class="input" id="${id}" name="initial_stock" type="number" inputmode="numeric" min="0" step="1" value="0" ${a}>`, 'How many you have right now.')}
    </div><p class="form-error" role="alert"></p>
    <div class="form-actions"><button class="btn btn-light" type="button" id="cx">Cancel</button><button class="btn" type="submit" data-busy="Saving product…">Save product</button></div></form>`, { onClose: stopCamera });
  body.closest('.modal-card').classList.add('product-modal');
  body.closest('.overlay').classList.add('overlay-product');
  const f = $('#pf', body);
  const prev = () => {
    const url = imageData === undefined ? p?.image_url : imageData;
    $('#pprev', body).innerHTML = url ? `<img class="thumb" src="${esc(url)}" alt="Product photo preview">` : `<span class="thumb ph" aria-hidden="true">${ic('package')}</span>`;
    $('#prm', body).classList.toggle('hidden', !url);
    $('#plabel', body).textContent = url ? 'Change photo' : 'Add photo';
  };
  const margin = () => {
    const c = Number(f.cost_price.value), s = Number(f.selling_price.value);
    $('#margin', body).innerHTML = !(s > 0) ? '' : s < c ? `${ic('triangle-alert')}<span class="neg">Selling below cost. You would lose ${peso(c - s)} on each item.</span>`
      : `${ic('trending-up')}Profit per item: <strong>${peso(s - c)}</strong> (${Math.round(((s - c) / s) * 100)}% margin)`;
  };
  $('#pfile', body).onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { imageData = await imageToDataUrl(file); prev(); } catch (err) { $('.form-error', f).innerHTML = ic('circle-alert') + `<span>${esc(err.message)}</span>`; }
    e.target.value = '';
  };
  $('#prm', body).onclick = () => { imageData = p?.image_url ? null : undefined; prev(); };
  $('#cx', body).onclick = closeModal;
  $('#blook', body).onclick = async () => {
    const code = f.barcode.value.trim(), out = $('#bcres', body), btn = $('#blook', body);
    if (!/^\d{8,14}$/.test(code)) { out.className = 'help neg'; out.textContent = 'Enter 8 to 14 digits first.'; return; }
    btn.disabled = true; btn.innerHTML = ic('loader-circle', 'spin') + 'Looking up…';
    try {
      const r = await api(`/lookup/barcode/${code}`);
      out.className = 'help'; out.innerHTML = `Found: <strong>${esc(r.name)}</strong>${r.brand ? ' by ' + esc(r.brand) : ''}${r.quantity ? ' (' + esc(r.quantity) + ')' : ''}. <button type="button" class="link-btn" id="usename">Use this name</button>`;
      $('#usename', body).onclick = () => { f.name.value = r.name; f.name.focus(); };
      if (!f.name.value.trim()) f.name.value = r.name;
    } catch (err) { out.className = 'help neg'; out.textContent = err.message; }
    finally { btn.disabled = false; btn.innerHTML = ic('scan-search') + 'Look up'; }
  };
  $('#bcstop', body).onclick = stopCamera;
  $('#bcamera', body).onclick = async () => {
    const status = $('#camstatus', body), scanner = $('#bcscan', body), video = $('#bcvideo', body);
    if (!window.BarcodeDetector) {
      status.className = 'help neg'; status.textContent = 'Camera barcode scanning is not supported in this browser. You can type the barcode instead.';
      scanner.classList.remove('hidden'); return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      status.className = 'help neg'; status.textContent = 'Camera access is unavailable. Open this site over HTTPS or use a supported browser.';
      scanner.classList.remove('hidden'); return;
    }
    stopCamera();
    scanner.classList.remove('hidden');
    status.className = 'help'; status.textContent = 'Requesting camera access…';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
      if (!document.contains(body)) { stream.getTracks().forEach((track) => track.stop()); return; }
      cameraStream = stream;
      video.srcObject = cameraStream;
      await video.play();
      if (!document.contains(body)) { stopCamera(); return; }
      const detector = new window.BarcodeDetector();
      scanning = true;
      status.textContent = 'Point the camera at a product barcode.';
      const scan = async () => {
        if (!scanning) return;
        try {
          const codes = await detector.detect(video);
          const found = codes.find((code) => /^\d{8,14}$/.test(code.rawValue || ''));
          if (found) {
            f.barcode.value = found.rawValue;
            stopCamera();
            status.className = 'help'; status.textContent = 'Barcode scanned. Looking up the product…';
            $('#blook', body).click();
            return;
          }
          scanTimer = setTimeout(scan, 180);
        } catch (error) {
          stopCamera();
          status.className = 'help neg'; status.textContent = `Could not scan this barcode: ${error.message}`;
        }
      };
      scan();
    } catch (error) {
      stopCamera();
      status.className = 'help neg';
      status.textContent = error.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access or type the barcode instead.'
        : `Could not start the camera: ${error.message}`;
      scanner.classList.remove('hidden');
    }
  };
  f.cost_price.oninput = f.selling_price.oninput = margin;
  $('#nc', body).onclick = async () => {
    const name = await promptDialog({ title: 'New category', label: 'Category name', confirmLabel: 'Add category' });
    if (!name) return;
    try { const c = await api('/categories', { method: 'POST', body: { name } }); cats.push(c);
      $('#pcat', body).insertAdjacentHTML('beforeend', `<option value="${c.id}">${esc(c.name)}</option>`); $('#pcat', body).value = c.id; toast('Category added'); } catch (err) { fail(err); }
  };
  onSubmit(f, async (fd) => {
    const b = Object.fromEntries(fd); if (b.category_id === '') b.category_id = null;
    if (imageData) b.image = imageData; else if (imageData === null) b.remove_image = true;
    await api(p ? `/products/${p.id}` : '/products', { method: p ? 'PUT' : 'POST', body: b });
    closeModal(); toast('Product saved'); onSaved();
  });
  prev(); margin();
}

function stockForm(p, onSaved) {
  const body = modal(`Update stock: ${p.name}`, `<form id="sf"><p class="text-mute mb-4">Currently <strong class="text-navy">${p.stock}</strong> in stock.</p>
    <div class="seg full mb-4" role="radiogroup" aria-label="Type of change"><label class="seg-opt"><input type="radio" name="type" value="stock_in" checked><span>${ic('package-plus')}Received stock</span></label>
      <label class="seg-opt"><input type="radio" name="type" value="adjustment"><span>${ic('wrench')}Correction</span></label></div>
    ${field('Quantity', (id, a) => `<input class="input" id="${id}" name="quantity" type="number" inputmode="numeric" step="1" min="1" required ${a}>`, 'How many were delivered.', '')}
    <div class="mt-4">${field('Note', (id, a) => `<input class="input" id="${id}" name="note" maxlength="200" ${a}>`, 'Optional for deliveries.')}</div>
    <p class="hint-line" id="npv" aria-live="polite"></p><p class="form-error" role="alert"></p>
    <div class="form-actions"><button class="btn btn-light" type="button" id="cx">Cancel</button><button class="btn" type="submit" data-busy="Updating…">Update stock</button></div></form>`, { size: 'small' });
  const f = $('#sf', body);
  const prevw = () => {
    const q = Number(f.quantity.value), after = p.stock + q;
    $('#npv', body).innerHTML = !f.quantity.value || Number.isNaN(q) ? '' : after < 0 ? `${ic('triangle-alert')}<span class="neg">Stock cannot go below zero.</span>` : `${ic('arrow-right')}New stock: <strong>${after}</strong>`;
  };
  const mode = () => {
    const corr = f.type.value === 'adjustment';
    f.quantity.min = corr ? '' : '1';
    f.note.required = corr;
    $$('.help', f)[0].textContent = corr ? 'Use a minus sign to remove stock, for example -2 for damaged items.' : 'How many were delivered.';
    $$('.help', f)[1].textContent = corr ? 'Required: say why the count changed.' : 'Optional for deliveries.';
    prevw();
  };
  $$('[name=type]', f).forEach((r) => (r.onchange = mode));
  f.quantity.oninput = prevw;
  $('#cx', body).onclick = closeModal;
  onSubmit(f, async (fd) => {
    await api(`/products/${p.id}/stock`, { method: 'POST', body: Object.fromEntries(fd) });
    closeModal(); toast('Stock updated'); onSaved();
  });
}

async function viewProducts(el, keep = false) {
  const owner = isOwner();
  const [cats, products] = await Promise.all([api('/categories'), api('/products' + (owner ? '?include_archived=1' : ''))]);
  if (!keep || !viewProducts.f) viewProducts.f = { q: '', cat: '', low: false, arch: false };
  const F = viewProducts.f;
  if (state.lowOnly) { F.low = true; state.lowOnly = false; }
  const reload = () => viewProducts(el, true);

  el.innerHTML = pageHead('Products', owner ? `<button class="btn" id="add" type="button">${ic('plus')}Add product</button>` : '', owner ? 'Manage your items, prices and stock.' : 'Browse items and check stock.') +
    `<section class="card" aria-label="Product list"><div class="row mb-4">
      <div class="input-wrap grow" style="max-width:340px;min-width:200px"><label class="sr-only" for="q">Search products</label>${ic('search')}<input id="q" class="input" type="search" placeholder="Search products" autocomplete="off" value="${esc(F.q)}"></div>
      <div style="min-width:180px"><label class="sr-only" for="cf">Filter by category</label><select id="cf" class="input"><option value="">All categories</option>${cats.map((c) => `<option value="${c.id}" ${String(c.id) === F.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <button class="chip" id="lowchip" type="button" aria-pressed="${F.low}">${ic('triangle-alert')}Low stock</button>
      ${owner ? `<label class="check"><input type="checkbox" id="arch" ${F.arch ? 'checked' : ''}> Show archived</label>` : ''}</div>
      <p id="count" class="text-mute sm mb-2" aria-live="polite"></p><div id="t"></div></section>`;

  const draw = () => {
    const q = F.q.trim().toLowerCase();
    const rows = products.filter((p) => p.name.toLowerCase().includes(q) && (!F.cat || String(p.category_id) === F.cat) && (!F.low || (!p.archived && p.low_stock)) && (F.arch || !p.archived));
    const lows = products.filter((p) => !p.archived && p.low_stock).length;
    $('#lowchip').setAttribute('aria-pressed', F.low);
    $('#lowchip').innerHTML = `${ic('triangle-alert')}Low stock${lows ? ` (${lows})` : ''}`;
    $('#count').textContent = `${rows.length} product${rows.length === 1 ? '' : 's'}`;
    if (!rows.length) {
      const filtered = F.q || F.cat || F.low;
      $('#t').innerHTML = filtered ? empty('search-x', 'No products match', 'Try clearing the search or filters.', `<button class="btn btn-light mt-2" id="clrf" type="button">Clear filters</button>`)
        : empty('package-open', 'No products yet', owner ? 'Add your first product to start tracking stock.' : 'The owner has not added products yet.', owner ? `<button class="btn mt-2" id="add2" type="button">${ic('plus')}Add product</button>` : '');
      const c = $('#clrf'); if (c) c.onclick = () => { Object.assign(F, { q: '', cat: '', low: false }); $('#q').value = ''; $('#cf').value = ''; draw(); };
      const a = $('#add2'); if (a) a.onclick = () => productForm(null, cats, reload);
      return;
    }
    $('#t').innerHTML = `<div class="table-wrap products-table-wrap"><table class="tbl tbl-products"><caption class="sr-only">Products</caption><thead><tr><th scope="col">Product</th>${owner ? '<th scope="col" class="num">Cost</th>' : ''}<th scope="col" class="num">Price</th><th scope="col" class="num">Stock</th><th scope="col">Status</th>${owner ? '<th scope="col"><span class="sr-only">Actions</span></th>' : ''}</tr></thead><tbody>
      ${rows.map((p) => `<tr ${p.archived ? 'style="opacity:.65"' : ''}><td><div class="cell-prod">${thumb(p)}<div class="min-0"><div class="strong">${esc(p.name)}</div><div class="sm text-mute">${esc(p.category_name || 'No category')}${p.barcode ? ' · ' + esc(p.barcode) : ''}</div></div></div></td>
      ${owner ? `<td class="num">${peso(p.cost_price)}</td>` : ''}<td class="num">${peso(p.selling_price)}</td><td class="num strong">${p.stock}</td>
      <td>${p.archived ? `<span class="badge badge-gray">${ic('archive')}Archived</span>` : stockBadge(p)}</td>
      ${owner ? `<td class="actions">${p.archived ? `<button class="btn btn-light btn-sm" data-act="restore" data-id="${p.id}" type="button">${ic('archive-restore')}Restore</button>`
        : `<button class="btn btn-sm" data-act="stock" data-id="${p.id}" type="button">${ic('package-plus')}Restock</button><button class="btn btn-light btn-sm" data-act="edit" data-id="${p.id}" type="button">${ic('pencil')}Edit</button><button class="btn btn-light btn-sm btn-icon" data-act="del" data-id="${p.id}" type="button" aria-label="Archive ${esc(p.name)}">${ic('archive')}</button>`}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
  };
  $('#q').oninput = (e) => { F.q = e.target.value; draw(); };
  $('#cf').onchange = (e) => { F.cat = e.target.value; draw(); };
  $('#lowchip').onclick = () => { F.low = !F.low; draw(); };
  if (owner) {
    $('#arch').onchange = (e) => { F.arch = e.target.checked; draw(); };
    $('#add').onclick = () => productForm(null, cats, reload);
    $('#t').onclick = async (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const p = products.find((x) => x.id === Number(b.dataset.id));
      try {
        if (b.dataset.act === 'edit') productForm(p, cats, reload);
        else if (b.dataset.act === 'stock') stockForm(p, reload);
        else if (b.dataset.act === 'restore') { await api(`/products/${p.id}`, { method: 'PUT', body: { archived: false } }); toast('Product restored'); reload(); }
        else if (b.dataset.act === 'del' && await confirmDialog({ title: `Archive ${p.name}?`, message: 'It will no longer appear in new sales. Past sales and reports keep their history. You can restore it later.', confirmLabel: 'Archive', danger: true })) {
          const r = await api(`/products/${p.id}`, { method: 'DELETE' }); toast(r.archived ? 'Product archived' : 'Product deleted'); reload();
        }
      } catch (err) { fail(err); }
    };
    if (state.openAdd) { state.openAdd = false; productForm(null, cats, reload); }
  }
  draw();
}

// ---------- Stock history ----------
async function viewStock(el) {
  const rows = await api('/stock-movements?limit=400');
  el.innerHTML = pageHead('Stock history', '', 'Every delivery, correction and sale that changed your stock.') + `<section class="card" aria-label="Stock movements">
    <div class="input-wrap mb-4" style="max-width:340px"><label class="sr-only" for="q">Search by product</label>${ic('search')}<input id="q" class="input" type="search" placeholder="Search by product" autocomplete="off"></div><div id="t"></div></section>`;
  const label = { stock_in: 'Received', adjustment: 'Correction', sale: 'Sale' };
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const list = rows.filter((m) => m.product_name.toLowerCase().includes(q));
    $('#t').innerHTML = list.length ? `<div class="table-wrap"><table class="tbl"><caption class="sr-only">Stock movements</caption><thead><tr><th scope="col">Date</th><th scope="col">Product</th><th scope="col">Type</th><th scope="col" class="num">Change</th><th scope="col" class="num">Stock after</th><th scope="col">Note</th><th scope="col">By</th></tr></thead><tbody>
      ${list.map((m) => `<tr><td class="sm">${fmtDate(m.created_at)}</td><td class="strong">${esc(m.product_name)}</td><td><span class="badge badge-gray">${label[m.type] || m.type}</span></td>
      <td class="num strong ${m.quantity_change < 0 ? 'neg' : 'pos'}"><span class="row nowrap end" style="gap:.25rem">${ic(m.quantity_change < 0 ? 'arrow-down' : 'arrow-up')}${m.quantity_change > 0 ? '+' : ''}${m.quantity_change}</span></td>
      <td class="num">${m.stock_after}</td><td>${esc(m.note || '')}</td><td>${esc(m.user_name || '')}</td></tr>`).join('')}</tbody></table></div>`
      : empty('boxes', 'No stock activity', rows.length ? 'No product matches your search.' : 'Deliveries, corrections and sales will be listed here.');
  };
  $('#q').oninput = draw; draw();
}

// ---------- Customers & utang ----------
function customerForm({ customer, onSaved }) {
  const c = customer;
  const body = modal(c ? 'Edit customer' : 'Add customer', `<form id="cf">
    ${field('Name', (id, a) => `<input class="input" id="${id}" name="name" required maxlength="120" value="${esc(c?.name)}" autocomplete="off" ${a}>`)}
    <div class="grid-form mt-4">${field('Phone (optional)', (id, a) => `<input class="input" id="${id}" name="phone" type="tel" maxlength="30" value="${esc(c?.phone)}" ${a}>`)}
      ${field('Address (optional)', (id, a) => `<input class="input" id="${id}" name="address" maxlength="200" value="${esc(c?.address)}" ${a}>`)}</div>
    <p class="form-error" role="alert"></p>
    <div class="form-actions">${c ? `<button class="btn btn-light" type="button" id="ar" style="margin-right:auto">${ic('archive')}Archive</button>` : ''}<button class="btn btn-light" type="button" id="cx">Cancel</button><button class="btn" type="submit">Save customer</button></div></form>`, { size: 'small' });
  $('#cx', body).onclick = closeModal;
  const ar = $('#ar', body);
  if (ar) ar.onclick = async () => {
    if (!(await confirmDialog({ title: `Archive ${c.name}?`, message: 'They will be hidden from the customer list. This is only possible when they owe nothing.', confirmLabel: 'Archive', danger: true }))) return;
    try { await api(`/customers/${c.id}`, { method: 'PUT', body: { archived: true } }); closeModal(); toast('Customer archived'); onSaved(); } catch (err) { fail(err); }
  };
  onSubmit($('#cf', body), async (fd) => {
    const saved = await api(c ? `/customers/${c.id}` : '/customers', { method: c ? 'PUT' : 'POST', body: Object.fromEntries(fd) });
    closeModal(); toast(c ? 'Customer saved' : 'Customer added'); onSaved(saved);
  });
}

async function openLedger(id, onChange) {
  const L = await api(`/customers/${id}/ledger`);
  const c = L.customer;
  const body = modal(`${c.name}'s utang`, `<div class="row between mb-4"><div class="text-mute">${esc([c.phone, c.address].filter(Boolean).join(' · ') || 'No contact details')}</div>
    <div class="right"><div class="sm text-mute">Outstanding balance</div><div class="kpi-value" style="margin:0">${peso(L.balance)}</div></div></div>
    ${L.balance > 0 ? `<form id="pf" class="card mb-4" style="background:var(--cream);box-shadow:none"><h3 class="strong mb-2">Record a payment</h3><div class="row" style="align-items:flex-start">
      ${field('Amount (₱)', (id, a) => `<input class="input" id="${id}" name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" max="${L.balance}" required ${a}>`, `Up to ${peso(L.balance)}`, 'grow')}
      ${field('Note (optional)', (id, a) => `<input class="input" id="${id}" name="note" maxlength="200" ${a}>`, 'For example: partial, GCash, paid by Lola.', 'grow')}</div>
      <p class="form-error" role="alert"></p>
      <div class="form-actions"><button class="btn btn-light" type="button" id="full">Pay full balance</button><button class="btn" type="submit" data-busy="Recording…">Record payment</button></div></form>`
      : `<p class="hint-line mb-4 pos">${ic('circle-check')}Fully paid. Nothing owed.</p>`}
    ${L.balance > 0 ? `<div class="card mb-4" style="box-shadow:none"><div class="row between mb-2"><h3 class="strong">Collect online (GCash / QR Ph)</h3><span class="badge badge-amber">${ic('flask-conical')}Test mode</span></div>
      <p class="help mb-2">Creates a checkout link for the customer. No real money is used. The ledger updates when the payment is confirmed.</p>
      <div class="row nowrap" style="align-items:flex-end"><div class="field grow"><label class="lbl" for="oamt">Amount (₱)</label><input class="input" id="oamt" type="number" step="0.01" min="1" max="${L.balance}" value="${L.balance}"></div>
      <button class="btn" id="opay" type="button">${ic('qr-code')}Create payment</button></div><p class="form-error" id="oerr" role="alert"></p>
      ${L.payments.length ? `<ul class="receipt-list mt-4" aria-label="Online payments">${L.payments.slice(0, 4).map((x) => `<li><span>${fmtDate(x.created_at)} · ${peso(x.amount)}</span><span><span class="badge ${x.status === 'paid' ? 'badge-green' : x.status === 'pending' ? 'badge-amber' : 'badge-gray'}">${x.status}</span>${x.status === 'pending' && x.invoice_url ? ` <a href="${esc(x.invoice_url)}" target="_blank" rel="noopener">Open</a>` : ''}</span></li>`).join('')}</ul><button class="btn btn-light btn-sm" id="orefresh" type="button">${ic('refresh-cw')}Refresh status</button>` : ''}</div>` : ''}
    <h3 class="strong mb-2">History</h3>
    ${L.transactions.length ? `<div class="table-wrap" style="max-height:300px;overflow:auto"><table class="tbl"><caption class="sr-only">Ledger history</caption><thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Note</th><th scope="col" class="num">Amount</th><th scope="col" class="num">Balance</th></tr></thead><tbody>
      ${L.transactions.map((t) => `<tr><td class="sm">${fmtDate(t.created_at)}</td><td>${t.type === 'charge' ? `<span class="badge badge-amber">${ic('book-open')}Utang</span>` : `<span class="badge badge-green">${ic('banknote')}Payment</span>`}</td>
      <td>${esc(t.note || '')}</td><td class="num ${t.type === 'payment' ? 'pos' : ''}">${t.type === 'charge' ? '' : '−'}${peso(t.amount)}</td><td class="num strong">${peso(t.balance_after)}</td></tr>`).join('')}</tbody></table></div>`
      : empty('book-open', 'No utang yet', 'Credit sales for this customer will appear here.')}
    ${isOwner() ? `<div class="form-actions" style="justify-content:flex-start"><button class="btn btn-light btn-sm" id="ec" type="button">${ic('pencil')}Edit customer</button></div>` : ''}`, { size: 'wide' });
  const pf = $('#pf', body);
  if (pf) {
    $('#full', body).onclick = () => { pf.amount.value = L.balance; pf.amount.focus(); };
    onSubmit(pf, async (fd) => {
      await api('/credits/payment', { method: 'POST', body: { customer_id: id, amount: fd.get('amount'), note: fd.get('note') } });
      toast('Payment recorded'); onChange(); openLedger(id, onChange);
    });
  }
  const op = $('#opay', body);
  if (op) op.onclick = async () => {
    const err = $('#oerr', body); err.innerHTML = ''; op.disabled = true;
    try {
      const pay = await api('/payments', { method: 'POST', body: { customer_id: id, amount: $('#oamt', body).value } });
      window.open(pay.invoice_url, '_blank', 'noopener');
      toast('Payment link created'); openLedger(id, onChange);
    } catch (ex) { err.innerHTML = ic('circle-alert') + `<span>${esc(ex.message)}</span>`; op.disabled = false; }
  };
  const orf = $('#orefresh', body);
  if (orf) orf.onclick = () => { onChange(); openLedger(id, onChange); };
  const ec = $('#ec', body);
  if (ec) ec.onclick = () => customerForm({ customer: c, onSaved: () => { onChange(); } });
}

async function viewCustomers(el) {
  const customers = await api('/customers');
  let q = '', owing = false;
  const reload = () => viewCustomers(el);
  const totalOwed = customers.reduce((a, c) => a + Math.max(c.balance, 0), 0), nOwing = customers.filter((c) => c.balance > 0).length;
  el.innerHTML = pageHead('Utang', `<button class="btn" id="add" type="button">${ic('user-plus')}Add customer</button>`, 'Customers, what they owe and their payment history.') +
    `<div class="grid-kpi" style="max-width:620px">${kpi('book-open', 'Total outstanding', peso(totalOwed), 'to be collected')}${kpi('users', 'Customers with utang', nOwing, `of ${customers.length} customers`)}</div>
    <section class="card" aria-label="Customer list"><div class="row mb-4"><div class="input-wrap grow" style="max-width:340px;min-width:200px"><label class="sr-only" for="q">Search customers</label>${ic('search')}<input id="q" class="input" type="search" placeholder="Search name or phone" autocomplete="off"></div>
      <button class="chip" id="owe" type="button" aria-pressed="false">${ic('book-open')}Owing only</button></div><div id="t"></div></section>`;
  const draw = () => {
    const s = q.trim().toLowerCase();
    const list = customers.filter((c) => (c.name.toLowerCase().includes(s) || (c.phone || '').includes(s)) && (!owing || c.balance > 0));
    $('#owe').setAttribute('aria-pressed', owing);
    $('#t').innerHTML = list.length ? `<div class="table-wrap"><table class="tbl"><caption class="sr-only">Customers</caption><thead><tr><th scope="col">Customer</th><th scope="col">Address</th><th scope="col">Status</th><th scope="col" class="num">Balance</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>
      ${list.map((c) => `<tr><td><div class="strong">${esc(c.name)}</div><div class="sm text-mute">${esc(c.phone || '')}</div></td><td>${esc(c.address || '')}</td>
      <td>${c.balance > 0 ? `<span class="badge badge-amber">${ic('book-open')}Owes</span>` : `<span class="badge badge-green">${ic('circle-check')}Settled</span>`}</td>
      <td class="num strong">${peso(c.balance)}</td><td class="actions"><button class="btn ${c.balance > 0 ? '' : 'btn-light'} btn-sm" data-id="${c.id}" type="button">${ic(c.balance > 0 ? 'hand-coins' : 'notebook-text')}${c.balance > 0 ? 'Collect' : 'Ledger'}<span class="sr-only"> for ${esc(c.name)}</span></button></td></tr>`).join('')}</tbody></table></div>`
      : empty('users', customers.length ? 'No customers match' : 'No customers yet', customers.length ? 'Try a different search.' : 'Add a customer to start tracking their utang.');
  };
  $('#q').oninput = (e) => { q = e.target.value; draw(); };
  $('#owe').onclick = () => { owing = !owing; draw(); };
  $('#t').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) openLedger(Number(b.dataset.id), reload); };
  $('#add').onclick = () => customerForm({ onSaved: reload });
  draw();
}

// ---------- Reports ----------
async function viewReports(el) {
  const today = manilaToday();
  let mode = 'daily';
  el.innerHTML = pageHead('Reports', '', 'Sales, profit and what customers owe.') + `<section class="card mb-6" aria-label="Report settings"><div class="row between" style="align-items:flex-end">
    <div class="row" style="align-items:flex-end"><div class="seg" role="radiogroup" aria-label="Report period">
      <label class="seg-opt"><input type="radio" name="mode" value="daily" checked><span>Daily</span></label><label class="seg-opt"><input type="radio" name="mode" value="monthly"><span>Monthly</span></label></div>
      <div class="field" id="dwrap"><label class="lbl" for="rd">Date</label><input class="input" type="date" id="rd" value="${today}" max="${today}"></div>
      <div class="field hidden" id="mwrap"><label class="lbl" for="rm">Month</label><input class="input" type="month" id="rm" value="${today.slice(0, 7)}" max="${today.slice(0, 7)}"></div></div>
    <div class="row"><label class="sr-only" for="exfmt">Download format</label><select class="input export-format" id="exfmt"><option value="xlsx">Excel workbook (.xlsx)</option><option value="csv">CSV (.csv)</option></select>
      <button class="btn btn-light btn-sm" data-x="sales" type="button">${ic('download')}Sales</button><button class="btn btn-light btn-sm" data-x="inventory" type="button">${ic('download')}Inventory</button><button class="btn btn-light btn-sm" data-x="credit" type="button">${ic('download')}Utang</button></div></div></section>
    <div id="rep-summary" aria-live="polite"></div>
    <div class="reports-grid" id="report-grid"><div class="reports-column">
      <div id="payment-chart" class="report-payment"></div><div id="best-products" class="report-best"></div><div id="inventory-info" class="report-inventory"></div>
    </div><div class="reports-column">
      <div id="products-chart" class="report-products"></div><div id="sales-details" class="report-transactions"></div><div id="credit-info" class="report-credit"></div>
    </div></div>`;
  const load = async () => {
    destroyReportCharts();
    $('#rep-summary').innerHTML = '<div class="skeleton mb-6" style="height:140px" aria-busy="true"></div>';
    $('#payment-chart').innerHTML = $('#products-chart').innerHTML = $('#best-products').innerHTML = $('#sales-details').innerHTML = '';
    const r = await api(mode === 'daily' ? `/reports/daily?date=${$('#rd').value || today}` : `/reports/monthly?month=${$('#rm').value || today.slice(0, 7)}`);
    const s = r.summary;
    const hasPayments = s.payment_breakdown.some((payment) => payment.amount > 0);
    const topProducts = r.best_sellers.slice(0, 5);
    const best = r.best_sellers.length ? `<div class="table-wrap"><table class="tbl"><caption class="sr-only">Best sellers</caption><thead><tr><th scope="col">Product</th><th scope="col" class="num">Qty</th><th scope="col" class="num">Revenue</th></tr></thead><tbody>${r.best_sellers.map((b) => `<tr><td class="strong">${esc(b.name)}</td><td class="num">${b.quantity}</td><td class="num">${peso(b.revenue)}</td></tr>`).join('')}</tbody></table></div>` : empty('trophy', 'No sales in this period', 'Best sellers will appear once you record sales.');
    $('#rep-summary').innerHTML = `<div class="grid-kpi">${kpi('banknote', 'Total sales', peso(s.total_sales), `${s.transactions} transaction${s.transactions === 1 ? '' : 's'}`)}${kpi('coins', 'Cash', peso(s.cash_sales))}${kpi('qr-code', 'GCash / QR Ph', peso(s.gcash_sales))}${kpi('book-open', 'Utang', peso(s.credit_sales))}${kpi('trending-up', 'Profit', peso(s.profit), 'sales minus cost')}${kpi('shopping-basket', 'Items sold', s.items_sold)}</div>
      ${mode === 'monthly' && r.days.length ? `<section class="card mb-6" aria-labelledby="mc-h"><h2 class="section-title mb-4" id="mc-h">Sales per day</h2><div class="chart-box"><canvas id="mc" role="img" aria-label="Bar chart of sales per day this month"></canvas></div></section>` : ''}`;
    $('#payment-chart').innerHTML = `<section class="card" aria-labelledby="pm-h"><h2 class="section-title mb-4" id="pm-h">Sales by payment type</h2>
      ${hasPayments ? `<div class="chart-box"><canvas id="pm" role="img" aria-label="Doughnut chart of sales by payment type"></canvas></div>` : empty('chart-pie', 'No payment activity', 'Payment types will appear after sales are recorded.')}</section>`;
    $('#products-chart').innerHTML = `<section class="card" aria-labelledby="bp-h"><h2 class="section-title mb-4" id="bp-h">Top products by revenue</h2>
      ${topProducts.length ? `<div class="chart-box"><canvas id="bp" role="img" aria-label="Bar chart of top products by revenue"></canvas></div>` : empty('chart-no-axes-column-increasing', 'No product sales', 'Top products will appear after sales are recorded.')}</section>`;
    $('#best-products').innerHTML = `<section class="card" aria-labelledby="bs-h"><h2 class="section-title mb-4" id="bs-h">Best-selling products</h2>${best}</section>`;
    $('#sales-details').innerHTML = `<section class="card" aria-labelledby="tx-h"><h2 class="section-title mb-4" id="tx-h">${mode === 'daily' ? 'Transactions' : 'Daily totals'}</h2>${mode === 'daily' ? salesTable(r.sales)
      : r.days.length ? `<div class="table-wrap"><table class="tbl"><caption class="sr-only">Daily totals</caption><thead><tr><th scope="col">Day</th><th scope="col" class="num">Sales</th><th scope="col" class="num">Total</th></tr></thead><tbody>${r.days.map((d) => `<tr><td>${d.day}</td><td class="num">${d.transactions}</td><td class="num strong">${peso(d.total)}</td></tr>`).join('')}</tbody></table></div>` : empty('calendar', 'No sales this month', 'Daily totals will appear here.')}</section>`;
    if (mode === 'monthly' && r.days.length && window.Chart) {
      charts.push(new Chart($('#mc'), { type: 'bar', data: { labels: r.days.map((d) => d.day.slice(8)), datasets: [{ label: 'Sales (₱)', data: r.days.map((d) => d.total), backgroundColor: '#19365B', borderRadius: 6, maxBarThickness: 36 }] },
        options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, grid: { color: '#E5E8EC' } }, x: { grid: { display: false } } } } }));
    }
    if (window.Chart && hasPayments) {
      charts.push(new Chart($('#pm'), {
        type: 'doughnut',
        data: { labels: s.payment_breakdown.map((payment) => ({ cash: 'Cash', gcash: 'GCash / QR Ph', credit: 'Utang' }[payment.method] || payment.method)),
          datasets: [{ data: s.payment_breakdown.map((payment) => payment.amount), backgroundColor: ['#19365B', '#4D8B65', '#F5C542'], borderColor: '#fff', borderWidth: 3 }] },
        options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${peso(ctx.raw)}` } } } },
      }));
    }
    if (window.Chart && topProducts.length) {
      charts.push(new Chart($('#bp'), {
        type: 'bar',
        data: { labels: topProducts.map((product) => product.name), datasets: [{ label: 'Revenue (₱)', data: topProducts.map((product) => product.revenue), backgroundColor: '#4D8B65', borderRadius: 6 }] },
        options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => peso(ctx.raw) } } },
          scales: { x: { beginAtZero: true, grid: { color: '#E5E8EC' } }, y: { grid: { display: false } } } },
      }));
    }
  };
  const loadExtra = async () => {
    const [inv, cr] = await Promise.all([api('/reports/inventory'), api('/reports/credit')]);
    const debtors = cr.customers.slice(0, 8);
    $('#inventory-info').innerHTML = `<section class="card" aria-labelledby="iv-h"><h2 class="section-title mb-4" id="iv-h">Inventory value</h2><div class="table-wrap"><table class="tbl"><tbody>
      <tr><td>Products</td><td class="num strong">${inv.products}</td></tr><tr><td>Units in stock</td><td class="num strong">${inv.units}</td></tr>
      <tr><td>Value at cost</td><td class="num strong">${peso(inv.cost_value)}</td></tr><tr><td>Value at selling price</td><td class="num strong">${peso(inv.retail_value)}</td></tr></tbody></table></div></section>`;
    $('#credit-info').innerHTML = `<section class="card" aria-labelledby="ou-h"><h2 class="section-title mb-2" id="ou-h">Outstanding utang: ${peso(cr.total)}</h2>
        ${cr.customers.length ? `<p class="text-mute sm mb-4">Top ${debtors.length} customers by balance</p><div class="chart-box"><canvas id="cc" role="img" aria-label="Bar chart of outstanding balances: ${esc(debtors.map((c) => `${c.name}, ${peso(c.balance)}`).join('; '))}"></canvas></div>
          <div class="table-wrap mt-4"><table class="tbl"><caption class="sr-only">Customer outstanding balances</caption><thead><tr><th scope="col">Customer</th><th scope="col" class="num">Balance</th></tr></thead><tbody>${cr.customers.map((c) => `<tr><td>${esc(c.name)}</td><td class="num strong">${peso(c.balance)}</td></tr>`).join('')}</tbody></table></div>`
          : empty('circle-check', 'Nobody owes anything', 'All utang has been collected.')}</section>`;
    if (window.Chart && debtors.length) {
      extraCharts.push(new Chart($('#cc'), {
        type: 'bar',
        data: { labels: debtors.map((customer) => customer.name), datasets: [{ label: 'Outstanding (₱)', data: debtors.map((customer) => customer.balance), backgroundColor: '#D96B55', borderRadius: 6 }] },
        options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => peso(ctx.raw) } } },
          scales: { x: { beginAtZero: true, ticks: { callback: (value) => peso(value) }, grid: { color: '#E5E8EC' } }, y: { grid: { display: false } } } },
      }));
    }
  };
  $$('[name=mode]', el).forEach((r) => (r.onchange = () => {
    mode = r.value;
    $('#dwrap').classList.toggle('hidden', mode !== 'daily'); $('#mwrap').classList.toggle('hidden', mode !== 'monthly');
    load().catch(fail);
  }));
  $('#rd').onchange = $('#rm').onchange = () => load().catch(fail);
  $$('[data-x]', el).forEach((b) => (b.onclick = async () => {
    const type = b.dataset.x, html = b.innerHTML;
    b.disabled = true; b.innerHTML = ic('loader-circle', 'spin') + ' Preparing…';
    try {
      let q = '';
      if (type === 'sales') {
        if (mode === 'daily') q = `&from=${$('#rd').value}&to=${$('#rd').value}`;
        else { const m = $('#rm').value, [y, mo] = m.split('-').map(Number); q = `&from=${m}-01&to=${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`; }
      }
      const format = $('#exfmt').value;
      const res = await fetch(`/api/reports/export?type=${type}&format=${format}${q}`, { headers: { Authorization: 'Bearer ' + state.token } });
      if (!res.ok) throw new Error((await res.json()).error || 'Export failed');
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: `${type}-report.${format}` });
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(`${format === 'xlsx' ? 'Excel workbook' : 'CSV'} downloaded`);
    } catch (err) { fail(err); } finally { b.disabled = false; b.innerHTML = html; }
  }));
  await Promise.all([load(), loadExtra()]);
}

// ---------- Users ----------
async function viewUsers(el) {
  const users = await api('/users');
  const reload = () => viewUsers(el);
  el.innerHTML = pageHead('Users', `<button class="btn" id="add" type="button">${ic('user-plus')}Add helper</button>`, 'Owner and helper accounts. Helpers can sell but cannot see costs, reports or settings.') +
    `<section class="card" aria-label="User accounts"><div class="table-wrap"><table class="tbl"><caption class="sr-only">Users</caption><thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${users.map((u) => `<tr><td class="strong">${esc(u.name)}</td><td>${esc(u.email)}</td><td><span class="badge badge-gray">${u.role === 'owner' ? 'Owner' : 'Helper'}</span></td>
    <td>${u.active ? `<span class="badge badge-green">${ic('circle-check')}Active</span>` : `<span class="badge badge-gray">${ic('circle-slash')}Inactive</span>`}</td>
    <td class="actions"><button class="btn btn-light btn-sm" data-a="pw" data-id="${u.id}" type="button">${ic('key-round')}Reset password<span class="sr-only"> for ${esc(u.name)}</span></button>
    ${u.id !== state.user.id ? `<button class="btn btn-light btn-sm" data-a="toggle" data-id="${u.id}" type="button">${u.active ? 'Deactivate' : 'Activate'}<span class="sr-only"> ${esc(u.name)}</span></button>` : ''}</td></tr>`).join('')}</tbody></table></div></section>`;
  $('#add').onclick = () => {
    const body = modal('Add helper account', `<form id="uf">${field('Name', (id, a) => `<input class="input" id="${id}" name="name" required maxlength="120" autocomplete="off" ${a}>`)}
      <div class="mt-4">${field('Email', (id, a) => `<input class="input" id="${id}" name="email" type="email" required autocomplete="off" ${a}>`)}</div>
      <div class="mt-4">${field('Password', (id, a) => `<input class="input" id="${id}" name="password" type="password" minlength="8" required autocomplete="new-password" ${a}>`, 'At least 8 characters.')}</div>
      <p class="form-error" role="alert"></p><div class="form-actions"><button class="btn btn-light" type="button" id="cx">Cancel</button><button class="btn" type="submit" data-busy="Creating…">Create account</button></div></form>`, { size: 'small' });
    $('#cx', body).onclick = closeModal;
    onSubmit($('#uf', body), async (fd) => { await api('/users', { method: 'POST', body: Object.fromEntries(fd) }); closeModal(); toast('Helper account created'); reload(); });
  };
  $('tbody', el).onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const u = users.find((x) => x.id === Number(b.dataset.id));
    try {
      if (b.dataset.a === 'toggle') {
        if (u.active && !(await confirmDialog({ title: `Deactivate ${u.name}?`, message: 'They will be logged out and will not be able to sign in until you activate the account again.', confirmLabel: 'Deactivate', danger: true }))) return;
        await api(`/users/${u.id}`, { method: 'PUT', body: { active: !u.active } }); toast(u.active ? 'Account deactivated' : 'Account activated'); reload();
      } else {
        const pw = await promptDialog({ title: `New password for ${u.name}`, label: 'New password', type: 'password', help: 'At least 8 characters.', minlength: 8, confirmLabel: 'Update password' });
        if (!pw) return;
        await api(`/users/${u.id}`, { method: 'PUT', body: { password: pw } }); toast('Password updated');
      }
    } catch (err) { fail(err); }
  };
}
