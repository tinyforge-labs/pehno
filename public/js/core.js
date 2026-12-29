/* Pehno · core: database, state, small helpers */
'use strict';
const P = window.PEHNO;
const sb = window.supabase.createClient(P.supabaseUrl, P.anonKey);
const S = { session: null, profile: null, items: null, plans: null, wears: null, pick: null };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// dates as YYYY-MM-DD in the phone's own time zone
const ymd = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const today = () => ymd(new Date());
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
const niceDay = s => { const n = daysBetween(today(), s); if (n === 0) return 'Today'; if (n === 1) return 'Tomorrow'; return new Date(s + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); };

// keys live only on this phone
const keys = {
  get gemini() { return localStorage.getItem('pehno_gemini') || ''; }, set gemini(v) { localStorage.setItem('pehno_gemini', v.trim()); },
  get hf() { return localStorage.getItem('pehno_hf') || ''; }, set hf(v) { localStorage.setItem('pehno_hf', v.trim()); }
};

function toast(msg, ms) {
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms || 2600);
}
function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.l = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spin"></span>${label ? ' ' + esc(label) : ''}`; }
  else { btn.disabled = false; if (btn.dataset.l) btn.innerHTML = btn.dataset.l; }
}
const errMsg = e => { const m = (e && e.message) || String(e || ''); if (/Failed to fetch|NetworkError/i.test(m)) return 'No internet. Check your connection.'; return m || 'Something went wrong.'; };
function sheet(html) {
  closeSheet(); const w = document.createElement('div'); w.className = 'sheetwrap';
  w.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><span class="grab"></span>${html}</div>`; document.body.appendChild(w);
  w.addEventListener('click', e => { if (e.target === w || e.target.closest('[data-close]')) closeSheet(); });
  return w.firstChild;
}
function closeSheet() { $$('.sheetwrap').forEach(x => x.remove()); }
function confetti() {
  const c = document.createElement('div'); c.className = 'confetti';
  c.innerHTML = Array.from({ length: 28 }, (_, i) => `<i style="left:${Math.random() * 100}%;animation-delay:${Math.random() * .3}s;background:${['#FFC83D', '#2F5BEA', '#FF6B5A', '#2BB673'][i % 4]}"></i>`).join('');
  document.body.appendChild(c); setTimeout(() => c.remove(), 1800);
}

// ---------- data ----------
// keys live on the device AND in your private account data, so a new phone or laptop picks them up after login
async function syncKeys() {
  if (!S.session) return;
  try {
    const { data } = await sb.auth.getUser(); const md = (data && data.user && data.user.user_metadata) || {}; const up = {};
    for (const [k, m] of [['gemini', 'gemini_key'], ['hf', 'hf_token']]) {
      if (!keys[k] && md[m]) keys[k] = md[m]; else if (keys[k] && md[m] !== keys[k]) up[m] = keys[k];
    }
    if (Object.keys(up).length) await sb.auth.updateUser({ data: up });
  } catch (e) { console.warn('key sync', e); }
}
async function loadAll(force) {
  if (S.items && !force) return;
  const uidv = S.session.user.id;
  const [p, i, pl, w] = await Promise.all([
    sb.from('wd_profile').select('*').eq('owner', uidv).maybeSingle(),
    sb.from('wd_items').select('*').eq('owner', uidv).order('created_at', { ascending: false }).range(0, 999),
    sb.from('wd_plans').select('*').eq('owner', uidv).gte('day', addDays(today(), -1)).order('day').range(0, 199),
    sb.from('wd_wears').select('*').eq('owner', uidv).gte('day', addDays(today(), -60)).order('day', { ascending: false }).range(0, 199)]);
  for (const r of [p, i, pl, w]) if (r.error) throw r.error;
  S.profile = p.data; S.items = i.data; S.plans = pl.data; S.wears = w.data;
  if (!S.profile) { const r = await sb.from('wd_profile').insert({}).select().single(); if (r.error) throw r.error; S.profile = r.data; }
}
const item = id => (S.items || []).find(x => x.id === id);
const wearsLeft = it => Math.max(0, it.max_wears - it.wears);

// photo: resize in the phone, upload to the wardrobe bucket
function readImage(file) {
  return new Promise((res, rej) => { const url = URL.createObjectURL(file), im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Could not read this photo. Try a JPG or PNG.')); im.src = url; });
}
function toBlob(im, maxSide, q) {
  const sc = Math.min(1, maxSide / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas');
  cv.width = Math.round(im.naturalWidth * sc); cv.height = Math.round(im.naturalHeight * sc);
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, cv.width, cv.height);
  return new Promise(r => cv.toBlob(r, 'image/jpeg', q || .82));
}
async function upload(blob) {
  const path = `${S.session.user.id}/${uid()}.jpg`;
  const { error } = await sb.storage.from('wardrobe').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) throw new Error('Upload failed: ' + error.message);
  return sb.storage.from('wardrobe').getPublicUrl(path).data.publicUrl;
}
const blobToB64 = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(b); });

// the default wear limits, by type
function defaultWears(kind, type) {
  const t = (type || '').toLowerCase();
  if (/jean|denim/.test(t)) return 7;
  if (kind === 'bottom') return 3;
  if (kind === 'layer') return 5;
  return 2;
}
