/* Simulated checkout page (used when no Xendit key is set). It plays the role of the payment provider. */
const ref = new URLSearchParams(location.search).get('ref');
const box = document.getElementById('box');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = (n) => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2 });

async function load() {
  try {
    const res = await fetch(`/api/payments/simulated/${encodeURIComponent(ref)}`);
    const p = await res.json();
    if (!res.ok) throw new Error(p.error);
    const description = p.kind === 'sale' ? 'TalaTinda purchase' : `Utang payment for <strong>${esc(p.customer_name)}</strong>`;
    const status = p.status === 'paid'
      ? `<p class="hint-line pos mt-4">${p.kind === 'sale' ? 'Payment received. The sale has been recorded.' : 'Payment received. You can close this page.'}</p>${p.kind === 'sale' ? '<a class="btn btn-light w-full mt-4" href="/#/sales">Return to TalaTinda</a>' : ''}`
      : p.status === 'pending'
        ? '<button class="btn btn-lg w-full mt-6" id="pay" type="button">Pay now (test)</button><p class="form-error" id="err" role="alert"></p>'
        : `<p class="form-error mt-4" role="alert">This checkout is ${esc(p.status)}. Please create a new checkout.</p>`;
    box.innerHTML = `<p class="text-mute">${esc(p.store_name)}</p><p class="kpi-value" style="margin:.25rem 0 1rem">${peso(p.amount)}</p>
      <p>${description}</p>
      ${status}`;
    const b = document.getElementById('pay');
    if (b) b.onclick = async () => {
      b.disabled = true; b.textContent = 'Paying…';
      const r = await fetch(`/api/payments/simulated/${encodeURIComponent(ref)}/pay`, { method: 'POST' });
      if (r.ok) load(); else { document.getElementById('err').textContent = (await r.json()).error; b.disabled = false; b.textContent = 'Pay now (test)'; }
    };
  } catch (e) { box.innerHTML = `<p class="form-error" role="alert">${esc(e.message || 'Payment not found')}</p>`; }
}
load();
