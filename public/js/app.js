/* Pehno · screens: Today, Closet, Plans, Wash, Settings */
'use strict';
const TABS = [['today', '👕', 'Today'], ['closet', '🗂️', 'Closet'], ['plans', '📅', 'Plans'], ['wash', '🧺', 'Wash']];
function shell(tab, title, body, o) {
  o = o || {};
  return `<div class="shell"><header class="top">${o.back ? `<a class="back" href="${o.back}" aria-label="Back">←</a>` : '<span class="logo">👕</span>'}<h1>${esc(title)}</h1>
    ${o.action || '<a class="gear" href="#/settings" aria-label="Settings">⚙️</a>'}</header><main class="wrap">${body}</main>
    <nav class="tabs">${TABS.map(([k, i, n]) => `<a href="#/${k}" ${k === tab ? 'aria-current="page"' : ''}><span>${i}</span>${n}</a>`).join('')}</nav></div>`;
}
const loading = msg => `<div class="loading"><span class="spin dark"></span>${esc(msg || 'Loading…')}</div>`;
const pic = (it, cls) => it ? `<img class="${cls || ''}" src="${esc(it.thumb_url || it.photo_url)}" alt="${esc(it.name || it.type || '')}" loading="lazy">` : '';
const label = it => esc(it.name || [it.color, it.type].filter(Boolean).join(' '));

// ---------- sign in ----------
function viewAuth(mode) {
  const up = mode === 'signup';
  app.innerHTML = `<div class="solo"><div class="hello">👕</div><h1>Pehno</h1><p class="mut">Aaj kya pehnu? Sorted.</p>
  <form class="card" id="f"><label class="field"><span>Email</span><input type="email" id="em" autocomplete="email" required></label>
  <label class="field"><span>Password</span><input type="password" id="pw" minlength="6" autocomplete="${up ? 'new-password' : 'current-password'}" required></label>
  <p class="err" id="er" hidden></p><button class="btn big wide" id="go">${up ? 'Create account' : 'Log in'}</button></form>
  <p class="center">${up ? 'Have an account? <a href="#/login">Log in</a>' : 'New? <a href="#/signup">Create account</a> · <a href="#" id="fg">Forgot password</a>'}</p></div>`;
  const err = m => { $('#er').hidden = !m; $('#er').textContent = m || ''; };
  $('#f').onsubmit = async e => {
    e.preventDefault(); err(''); const email = $('#em').value.trim(), password = $('#pw').value; busy($('#go'), true);
    const r = up ? await sb.auth.signUp({ email, password }) : await sb.auth.signInWithPassword({ email, password }); busy($('#go'), false);
    if (r.error) return err(/Invalid login/.test(r.error.message) ? 'Email or password is wrong.' : r.error.message);
    S.session = r.data.session; await syncKeys(); location.hash = '#/today'; route();
  };
  const fg = $('#fg'); if (fg) fg.onclick = async e => { e.preventDefault(); const email = $('#em').value.trim(); if (!email) return err('Type your email first.'); const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/' }); error ? err(error.message) : toast('Reset link sent to your email.'); };
}
function viewReset() {
  app.innerHTML = `<div class="solo"><h1>New password</h1><form class="card" id="f"><label class="field"><span>New password</span><input type="password" id="pw" minlength="6"></label><button class="btn big wide" id="go">Save</button></form></div>`;
  $('#f').onsubmit = async e => { e.preventDefault(); busy($('#go'), true); const { error } = await sb.auth.updateUser({ password: $('#pw').value }); busy($('#go'), false); if (error) return toast(error.message); location.hash = '#/today'; };
}

// ---------- today ----------
async function viewToday() {
  app.innerHTML = shell('today', 'Today', loading('Picking your fit…'));
  await loadAll();
  const d = today(), worn = (S.wears || []).find(w => w.day === d), plan = (S.plans || []).find(p => p.day === d && !p.done);
  const w = await weatherFor(d).catch(() => null);
  const hour = new Date().getHours(), hi = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const wx = w ? `<span class="chip wx">${w.icon} ${w.now ?? w.max}° · ${w.desc}${w.rain >= 40 ? ` · ☔ ${w.rain}%` : ''}</span>` : '';
  // heads-up: a planned outfit in the next 3 days has something in the wash
  const warn = (S.plans || []).filter(p => !p.done && p.day > d && daysBetween(d, p.day) <= 3).map(p => {
    const dirty = [p.top_id, p.bottom_id, p.layer_id].map(item).filter(x => x && x.status === 'laundry');
    return dirty.length ? `<a class="alert" href="#/plans">🧺 ${esc(dirty.map(label).join(' & '))} is in the wash. You need it ${niceDay(p.day).toLowerCase()} for “${esc(p.title)}”.</a>` : '';
  }).join('');
  if (!S.items.length) {
    app.innerHTML = shell('today', 'Today', `<p class="hi">${hi} 👋 ${wx}</p><div class="card empty"><div class="em">🧥</div><h2>Your closet is empty</h2><p class="mut">Add photos of your clothes. AI fills in the details.</p><a class="btn big" href="#/add">+ Add clothes</a></div>`);
    return;
  }
  if (worn) return drawOutfit({ top_id: worn.top_id, bottom_id: worn.bottom_id, layer_id: worn.layer_id, reason: '' }, { hi, wx, warn, worn: true });
  if (plan && plan.top_id) return drawOutfit({ top_id: plan.top_id, bottom_id: plan.bottom_id, layer_id: plan.layer_id, reason: plan.reason, plan_id: plan.id, occasion: plan.title }, { hi, wx, warn });
  let pick = null; try { pick = JSON.parse(sessionStorage.getItem('pehno_pick') || 'null'); } catch (e) { }
  const ok = p => p && p.day === d && item(p.top_id) && item(p.bottom_id) && item(p.top_id).status !== 'laundry' && item(p.bottom_id).status !== 'laundry';
  if (!ok(pick)) {
    try { pick = await pickOutfit(d, null); sessionStorage.setItem('pehno_pick', JSON.stringify(pick)); }
    catch (e) { app.innerHTML = shell('today', 'Today', `<p class="hi">${hi} 👋 ${wx}</p>${warn}<div class="card empty"><div class="em">🤷</div><h2>${esc(errMsg(e))}</h2><a class="btn" href="#/wash">Open Wash</a></div>`); return; }
  }
  drawOutfit(pick, { hi, wx, warn });
}
function outfitCard(o) {
  const t = item(o.top_id), b = item(o.bottom_id), l = item(o.layer_id);
  return `<div class="fit">${l ? `<button class="piece layer" data-swap="layer">${pic(l)}<span>${label(l)}</span></button>` : ''}
    <button class="piece" data-swap="top">${pic(t)}<span>${t ? label(t) : ''}${t && t.status === 'worn' ? ' <em>2nd wear</em>' : ''}</span></button>
    <button class="piece" data-swap="bottom">${pic(b)}<span>${b ? label(b) : ''}${b ? ` <em>${wearsLeft(b)} wear${wearsLeft(b) === 1 ? '' : 's'} left</em>` : ''}</span></button></div>`;
}
function drawOutfit(o, ctx) {
  const t = item(o.top_id);
  app.innerHTML = shell('today', 'Today', `<p class="hi">${ctx.hi} 👋 ${ctx.wx}</p>${ctx.warn}
    ${o.occasion ? `<p class="occ">📅 ${esc(o.occasion)}</p>` : ''}
    <section class="card stage">${ctx.worn ? '<p class="badge ok">✅ You’re wearing this today</p>' : ''}${outfitCard(o)}
      ${o.reason ? `<p class="why">“${esc(o.reason)}”</p>` : ''}<p class="tip">Tap a piece to swap it.</p></section>
    ${ctx.worn ? `<div class="row"><a class="btn ghost" href="#/plans">📅 Plan an outing</a></div>` : `<div class="row"><button class="btn big wide" id="wear">Wearing this ✅</button></div>
    <div class="row"><button class="btn ghost" id="shuffle">🔀 Another one</button>${(t || o.bottom_id) && S.profile.person_photo ? '<button class="btn ghost" id="try">✨ Show on me</button>' : ''}</div>`}
    ${S.aiError ? `<p class="mut small center">AI note: ${esc(S.aiError)}</p>` : ''}`);
  S.aiError = null;
  app.onclick = e => { const s = e.target.closest('[data-swap]'); if (s && !ctx.worn) swapPiece(o, s.dataset.swap, ctx); };
  const sh = $('#shuffle'); if (sh) sh.onclick = async () => { busy(sh, true); try { const n = await pickOutfit(today(), o.occasion, [{ top: o.top_id, bottom: o.bottom_id }]); sessionStorage.setItem('pehno_pick', JSON.stringify(n)); drawOutfit(n, ctx); } catch (e) { toast(errMsg(e)); busy(sh, false); } };
  const wr = $('#wear'); if (wr) wr.onclick = () => wearIt(o, wr);
  const tr = $('#try'); if (tr) tr.onclick = () => showOnMe(t, item(o.bottom_id));
}
function swapPiece(o, kind, ctx) {
  const d = today(), list = available(d, {}).concat(o.occasion ? available(d, { formal: true }) : []).filter((x, i, a) => x.kind === kind && a.findIndex(y => y.id === x.id) === i);
  const el = sheet(`<h2>Pick a ${kind === 'top' ? 'top' : kind === 'bottom' ? 'bottom' : 'layer'}</h2><div class="grid">${kind === 'layer' ? '<button class="tile none" data-id="">No layer</button>' : ''}${list.map(it => `<button class="tile ${it.id === o[kind + '_id'] ? 'on' : ''}" data-id="${it.id}">${pic(it)}<span>${label(it)}</span></button>`).join('') || '<p class="mut">Nothing clean.</p>'}</div>`);
  el.onclick = e => { const b = e.target.closest('[data-id]'); if (!b) return; closeSheet(); const n = { ...o, [kind + '_id']: b.dataset.id || null, reason: 'Your pick 😎' }; if (!n.plan_id) sessionStorage.setItem('pehno_pick', JSON.stringify(n)); drawOutfit(n, ctx); };
}
async function wearIt(o, btn) {
  busy(btn, true);
  const { error } = await sb.rpc('wd_wear', { p_top: o.top_id, p_bottom: o.bottom_id, p_layer: o.layer_id, p_plan: o.plan_id || null, p_day: today() });
  if (error) { busy(btn, false); return toast(errMsg(error)); }
  sessionStorage.removeItem('pehno_pick'); confetti(); await loadAll(true);
  const t = item(o.top_id);
  if (t && t.status === 'worn') {
    // one more wear left: owner decides when
    const el = sheet(`<div class="ask">${pic(t, 'askpic')}<h2>Nice! 😎</h2><p>${label(t)} has 1 more wear before the wash. When?</p></div>
      <button class="btn big wide" data-n="1">Wear again tomorrow</button><button class="btn ghost wide" data-n="3">Later, in 3–4 days</button><button class="btn plain wide" data-n="wash">Send to wash 🧺</button>`);
    el.onclick = async e => {
      const b = e.target.closest('[data-n]'); if (!b) return; closeSheet();
      const patch = b.dataset.n === 'wash' ? { status: 'laundry', next_on: null } : { next_on: addDays(today(), +b.dataset.n) };
      await sb.from('wd_items').update(patch).eq('id', t.id); await loadAll(true); viewToday();
    };
  } else { if (t) toast(`${label(t)} went to the wash 🧺`); viewToday(); }
}
async function showOnMe(top, bottom) {
  const msgs = ['Steaming the shirt… 🧺', 'Finding your best angle… 📸', 'Almost there, looking sharp… ✨', 'Free GPUs are a bit slow, hang on… ⏳'];
  const el = sheet(`<h2>✨ Show on me</h2><div class="tryon" id="to"><span class="spin dark"></span><p id="tm">Dressing you up… 👕</p></div><div id="more"></div><p class="mut small">Free try-on. It’s AI, so it shows the look, not the exact fit.</p>`);
  const show = (url, alt) => { const to = $('#to', el); if (to) to.innerHTML = `<img src="${esc(url)}" alt="${esc(alt)}">`; };
  const fail = e => { const to = $('#to', el); if (to) to.innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; };
  const second = () => { const m = $('#more', el); if (!m || !keys.hf) return;
    m.innerHTML = '<button class="btn ghost wide" id="alt">🎯 Try the other model (slower, sharper clothes)</button>';
    $('#alt', el).onclick = async () => { m.innerHTML = ''; const to = $('#to', el); if (to) to.innerHTML = `<span class="spin dark"></span><p id="tm">${msgs[0]}</p>`;
      let k = 0; const timer = setInterval(() => { const t = $('#tm'); if (t) t.textContent = msgs[++k % msgs.length]; }, 6000);
      try { const url = await tryOnFashn(top, bottom, () => { clearInterval(timer); const t = $('#tm'); if (t) t.textContent = 'Shirt done, now the jeans… 👖'; }); clearInterval(timer); show(url, 'You wearing this outfit'); }
      catch (e) { clearInterval(timer); fail(/quota|limit|exceeded/i.test(e.message) ? new Error('Today’s free try-ons on this model are used up. Try again tomorrow.') : e); } };
  };
  try { show(await tryOnFast(top, bottom), 'You wearing this outfit'); second(); }
  catch (e) { fail(e); second(); }
}

// ---------- closet ----------
async function viewCloset(qs) {
  app.innerHTML = shell('closet', 'Closet', loading()); await loadAll();
  let f = qs.get('f') || 'all';
  const cut = addDays(today(), -30);
  const draw = () => {
    const list = S.items.filter(it => f === 'all' || (f === 'tops' && it.kind === 'top') || (f === 'bottoms' && it.kind === 'bottom') || (f === 'layers' && it.kind === 'layer') || (f === 'formal' && it.style !== 'casual') || (f === 'idle' && (!it.last_worn || it.last_worn < cut)));
    const idle = S.items.filter(it => !it.last_worn || it.last_worn < cut).length;
    app.innerHTML = shell('closet', 'Closet', `<div class="chips">${[['all', 'All'], ['tops', 'Tops'], ['bottoms', 'Bottoms'], ['layers', 'Layers'], ['formal', 'Formal'], ['idle', `😴 Not worn 30 days (${idle})`]].map(([k, n]) => `<button data-f="${k}" aria-pressed="${k === f}">${n}</button>`).join('')}</div>
      <div class="grid">${list.map(it => `<a class="tile" href="#/item/${it.id}">${pic(it)}<span>${label(it)}</span><i class="dot ${it.status}"></i></a>`).join('') || '<p class="mut">Nothing here.</p>'}</div>`,
      { action: '<a class="btn sm" href="#/add">+ Add</a>' });
    $('.chips').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { f = b.dataset.f; draw(); } };
  };
  draw();
}

// add clothes: pick many photos, AI reads each, you confirm
async function viewAdd() {
  await loadAll();
  if (!keys.gemini) { location.hash = '#/settings?need=gemini'; return; }
  app.innerHTML = shell('closet', 'Add clothes', `<label class="drop"><input type="file" id="pf" accept="image/*" multiple hidden><div class="em">📸</div><b>Choose photos</b><span class="mut">One item per photo. Pick many at once.</span></label><div id="q"></div>`, { back: '#/closet', action: '' });
  $('#pf').onchange = async e => {
    const files = [...e.target.files]; if (!files.length) return;
    const q = $('#q'); q.innerHTML = files.map((_, i) => `<div class="card add" id="a${i}"><span class="spin dark"></span> Reading photo ${i + 1}…</div>`).join('');
    for (let i = 0; i < files.length; i++) {
      const box = $('#a' + i);
      try {
        const im = await readImage(files[i]); const [big, small] = await Promise.all([toBlob(im, 1200, .82), toBlob(im, 420, .74)]);
        const [photo_url, thumb_url] = await Promise.all([upload(big), upload(small)]);
        let ai = {}; try { ai = await analyzeCloth(small); } catch (er) { ai = { kind: 'top', name: '' }; toast('AI could not read one photo. Fill it in yourself.'); }
        const kind = ['top', 'bottom', 'layer'].includes(ai.kind) ? ai.kind : 'top';
        const row = { photo_url, thumb_url, kind, type: ai.type || '', name: ai.name || '', color: ai.color || '', color_hex: ai.color_hex || null, pattern: ai.pattern || '', fit: ai.fit || '', style: ['casual', 'formal', 'both'].includes(ai.style) ? ai.style : 'casual', max_wears: defaultWears(kind, ai.type) };
        const { data, error } = await sb.from('wd_items').insert(row).select().single(); if (error) throw error;
        S.items.unshift(data);
        box.outerHTML = `<a class="card add done" href="#/item/${data.id}">${pic(data)}<div><b>${label(data)}</b><span class="mut">${esc([data.fit, data.style, `${data.max_wears} wears/wash`].filter(Boolean).join(' · '))}</span><small>Tap to fix anything</small></div></a>`;
      } catch (er) { box.innerHTML = `<p class="err">${esc(errMsg(er))}</p>`; }
    }
    q.insertAdjacentHTML('beforeend', '<div class="row"><a class="btn big wide" href="#/closet">Done 👍</a></div>');
  };
}

async function viewItem(id) {
  await loadAll(); const it = item(id); if (!it) { location.hash = '#/closet'; return; }
  const opt = (name, list, v) => `<select id="${name}">${list.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
  app.innerHTML = shell('closet', label(it), `<img class="hero" src="${esc(it.photo_url)}" alt="">
    <div class="card"><label class="field"><span>Name</span><input id="nm" value="${esc(it.name || '')}"></label>
    <div class="two"><label class="field"><span>Kind</span>${opt('kd', ['top', 'bottom', 'layer'], it.kind)}</label><label class="field"><span>Style</span>${opt('st', ['casual', 'formal', 'both'], it.style)}</label></div>
    <div class="two"><label class="field"><span>Type</span><input id="tp" value="${esc(it.type || '')}"></label><label class="field"><span>Fit</span><input id="ft" value="${esc(it.fit || '')}"></label></div>
    <div class="two"><label class="field"><span>Colour</span><input id="cl" value="${esc(it.color || '')}"></label><label class="field"><span>Wears before wash</span><input id="mw" type="number" min="1" max="30" inputmode="numeric" value="${it.max_wears}"></label></div>
    <p class="mut small">Worn ${it.total_wears} time${it.total_wears === 1 ? '' : 's'}${it.last_worn ? ', last ' + niceDay(it.last_worn).toLowerCase() : ''} · ${it.status === 'laundry' ? 'in the wash 🧺' : it.status === 'worn' ? `${wearsLeft(it)} wear left` : 'fresh ✨'}</p>
    <button class="btn big wide" id="sv">Save</button></div><button class="btn plain wide danger" id="dl">Delete this item</button>`, { back: '#/closet', action: '' });
  $('#sv').onclick = async () => {
    const patch = { name: $('#nm').value.trim(), kind: $('#kd').value, style: $('#st').value, type: $('#tp').value.trim(), fit: $('#ft').value.trim(), color: $('#cl').value.trim(), max_wears: Math.max(1, +$('#mw').value || 2) };
    const { error } = await sb.from('wd_items').update(patch).eq('id', it.id); if (error) return toast(errMsg(error));
    await loadAll(true); toast('Saved'); location.hash = '#/closet';
  };
  $('#dl').onclick = async () => { if (!confirm('Delete this item?')) return; await sb.from('wd_items').delete().eq('id', it.id); await loadAll(true); location.hash = '#/closet'; };
}

// ---------- plans ----------
async function viewPlans() {
  app.innerHTML = shell('plans', 'Plans', loading()); await loadAll();
  const up = S.plans.filter(p => !p.done && p.day >= today());
  app.innerHTML = shell('plans', 'Plans', `<form class="card plan" id="pf"><h2>Going somewhere? 🎉</h2>
    <label class="field"><span>What’s the plan?</span><input id="pt" placeholder="e.g. Cousin’s wedding, client meeting, dinner date" required></label>
    <label class="field"><span>When?</span><input type="date" id="pd" min="${today()}" value="${addDays(today(), 1)}" required></label>
    <button class="btn big wide" id="pgo">Plan my outfit ✨</button></form>
    ${up.map(p => `<section class="card"><div class="ph"><b>${esc(p.title)}</b><span class="chip">${niceDay(p.day)}</span></div>${p.top_id ? outfitCard(p) : ''}${p.reason ? `<p class="why">“${esc(p.reason)}”</p>` : ''}
      <div class="row"><button class="btn ghost sm" data-re="${p.id}">🔀 Another</button><button class="btn plain sm" data-del="${p.id}">Remove</button></div></section>`).join('') || '<p class="mut center">No plans yet. Add one above and the outfit is kept aside for that day.</p>'}`);
  $('#pf').onsubmit = async e => {
    e.preventDefault(); const b = $('#pgo'); busy(b, true, 'Styling…');
    try {
      const day = $('#pd').value, title = $('#pt').value.trim(), o = await pickOutfit(day, title);
      const { error } = await sb.from('wd_plans').insert({ day, title, top_id: o.top_id, bottom_id: o.bottom_id, layer_id: o.layer_id, reason: o.reason }); if (error) throw error;
      await loadAll(true); toast('Planned! Those clothes are kept aside 👌'); viewPlans();
    } catch (er) { busy(b, false); toast(errMsg(er)); }
  };
  app.onclick = async e => {
    const re = e.target.closest('[data-re]'), del = e.target.closest('[data-del]');
    if (del) { await sb.from('wd_plans').delete().eq('id', del.dataset.del); await loadAll(true); viewPlans(); }
    if (re) {
      busy(re, true); const p = S.plans.find(x => x.id === re.dataset.re);
      // free this plan's clothes for the new pick
      S.plans = S.plans.filter(x => x.id !== p.id);
      try { const o = await pickOutfit(p.day, p.title, [{ top: p.top_id, bottom: p.bottom_id }]); await sb.from('wd_plans').update({ top_id: o.top_id, bottom_id: o.bottom_id, layer_id: o.layer_id, reason: o.reason }).eq('id', p.id); }
      catch (er) { toast(errMsg(er)); }
      await loadAll(true); viewPlans();
    }
  };
}

// ---------- wash ----------
async function viewWash() {
  app.innerHTML = shell('wash', 'Wash', loading()); await loadAll();
  const dirty = S.items.filter(i => i.status === 'laundry'), worn = S.items.filter(i => i.status === 'worn');
  app.innerHTML = shell('wash', 'Wash', `<section class="card"><div class="ph"><h2>In the wash 🧺</h2>${dirty.length ? '<button class="btn sm" id="all">All washed ✨</button>' : ''}</div>
    <div class="list">${dirty.map(it => `<div class="li">${pic(it)}<span>${label(it)}</span><button class="btn ghost sm" data-w="${it.id}">Washed</button></div>`).join('') || '<p class="mut">Nothing to wash. Fresh closet! ✨</p>'}</div></section>
    ${worn.length ? `<section class="card"><h2>Worn, still wearable</h2><div class="list">${worn.map(it => `<div class="li">${pic(it)}<span>${label(it)}<small>${wearsLeft(it)} wear${wearsLeft(it) === 1 ? '' : 's'} left${it.next_on ? ' · again ' + niceDay(it.next_on).toLowerCase() : ''}</small></span><button class="btn plain sm" data-d="${it.id}">To wash</button></div>`).join('')}</div></section>` : ''}`);
  const washed = async ids => { await sb.from('wd_items').update({ status: 'clean', wears: 0, next_on: null }).in('id', ids); await loadAll(true); toast('Fresh again ✨'); viewWash(); };
  const all = $('#all'); if (all) all.onclick = () => washed(dirty.map(i => i.id));
  app.onclick = async e => {
    const w = e.target.closest('[data-w]'), d = e.target.closest('[data-d]');
    if (w) washed([w.dataset.w]);
    if (d) { await sb.from('wd_items').update({ status: 'laundry', next_on: null }).eq('id', d.dataset.d); await loadAll(true); viewWash(); }
  };
}

// ---------- settings ----------
async function viewSettings(qs) {
  await loadAll(); const p = S.profile;
  app.innerHTML = shell('', 'Settings', `${qs.get('need') ? '<p class="alert">First, add your free Gemini key so AI can read your clothes.</p>' : ''}
    <section class="card"><h2>🤖 Gemini key (free)</h2><p class="mut small">aistudio.google.com → <b>Get API key</b> → <b>Create API key</b> → copy it here. Saved to your account, so all your devices get it.</p>
      <input id="gk" type="password" placeholder="Paste key" value="${esc(keys.gemini)}"><button class="btn wide" id="gs">Save key</button></section>
    <section class="card"><h2>✨ Try-on (optional, free)</h2><p class="mut small">1. Add a full-length photo of you: standing straight, plain background, plain clothes. That’s all you need.<br>2. Optional, for the second try-on model: huggingface.co → Settings → <b>Access Tokens</b> → <b>Create new token</b> (type: Read) → paste below.</p>
      <input id="hk" type="password" placeholder="Hugging Face token (hf_…)" value="${esc(keys.hf)}"><button class="btn ghost wide" id="hs">Save token</button>
      <label class="drop small">${p.person_photo ? `<img src="${esc(p.person_photo)}" alt="You">` : '<div class="em">🧍</div>'}<b>${p.person_photo ? 'Change my photo' : 'Add my photo'}</b><input type="file" id="me" accept="image/*" hidden></label></section>
    <section class="card"><h2>📍 City for weather</h2><div class="two"><input id="ct" value="${esc(p.city || 'Surat')}"><button class="btn ghost" id="cs">Save</button></div></section>
    <p class="mut small center">${esc(S.session.user.email)}</p><button class="btn plain wide" id="lo">Log out</button>`, { back: '#/today', action: '' });
  $('#gs').onclick = () => { keys.gemini = $('#gk').value; syncKeys(); toast('Gemini key saved'); if (qs.get('need')) location.hash = '#/add'; };
  $('#hs').onclick = () => { keys.hf = $('#hk').value; syncKeys(); toast('Token saved'); };
  $('#me').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; toast('Uploading…');
    try { const url = await upload(await toBlob(await readImage(f), 1024, .88)); await sb.from('wd_profile').update({ person_photo: url }).eq('owner', S.session.user.id); await loadAll(true); viewSettings(qs); }
    catch (er) { toast(errMsg(er)); }
  };
  $('#cs').onclick = async () => {
    const city = $('#ct').value.trim(); if (!city) return;
    try {
      const g = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`).then(r => r.json());
      const r = g.results && g.results[0]; if (!r) return toast('City not found');
      await sb.from('wd_profile').update({ city: r.name, lat: r.latitude, lon: r.longitude }).eq('owner', S.session.user.id); wxCache = null; await loadAll(true); toast('City saved: ' + r.name);
    } catch (er) { toast(errMsg(er)); }
  };
  $('#lo').onclick = async () => { await sb.auth.signOut(); location.hash = '#/login'; };
}

// ---------- router ----------
let routing = false, again = false;
async function route() {
  if (routing) { again = true; return; } routing = true; closeSheet(); app.onclick = null;
  try {
    const h = location.hash.replace(/^#\/?/, ''), [path, query] = h.split('?'), [a, b] = path.split('/'), qs = new URLSearchParams(query || '');
    if (a === 'reset') return viewReset();
    if (!S.session) return viewAuth(a === 'signup' ? 'signup' : 'login');
    window.scrollTo(0, 0);
    if (a === 'closet') return await viewCloset(qs);
    if (a === 'add') return await viewAdd();
    if (a === 'item') return await viewItem(b);
    if (a === 'plans') return await viewPlans();
    if (a === 'wash') return await viewWash();
    if (a === 'settings') return await viewSettings(qs);
    if (!keys.gemini) { history.replaceState(null, '', '#/settings?need=gemini'); return await viewSettings(new URLSearchParams('need=1')); }
    return await viewToday();
  } catch (e) { app.innerHTML = `<div class="solo"><p class="err">${esc(errMsg(e))}</p><button class="btn" onclick="location.reload()">Try again</button></div>`; }
  finally { routing = false; if (again) { again = false; route(); } }
}
addEventListener('hashchange', route);
sb.auth.onAuthStateChange((ev, s) => { if (ev === 'PASSWORD_RECOVERY') { S.session = s; location.hash = '#/reset'; } if (ev === 'SIGNED_OUT') { S.session = null; S.items = null; } });
(async () => {
  app.innerHTML = loading('Opening your closet…');
  const rec = /type=recovery/.test(location.hash);
  const { data } = await sb.auth.getSession(); S.session = data.session; await syncKeys();
  if (rec && S.session) history.replaceState(null, '', '#/reset');
  route();
})();

// ---- install as an app ----
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
let installEvt = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; installBar(); });
addEventListener('appinstalled', () => { installEvt = null; document.getElementById('inst')?.remove(); toast('Pehno is on your home screen 🎉'); });
function installBar() {
  if (installed() || localStorage.getItem('pehno_noinstall') || document.getElementById('inst') || !S.session) return;
  if (!installEvt && !isIOS) return;
  const b = document.createElement('div'); b.id = 'inst'; b.className = 'inst';
  b.innerHTML = `<img src="/img/icon-192.png" alt=""><div><b>Get Pehno on your home screen</b><small>${installEvt ? 'Opens like a normal app.' : 'Tap <b>Share</b> ⬆️ then <b>Add to Home Screen</b>.'}</small></div>${installEvt ? '<button class="btn sm" id="instgo">Install</button>' : ''}<button class="x" id="instno" aria-label="Not now">✕</button>`;
  document.body.appendChild(b);
  $('#instno').onclick = () => { localStorage.setItem('pehno_noinstall', '1'); b.remove(); };
  const go = $('#instgo'); if (go) go.onclick = async () => { installEvt.prompt(); const r = await installEvt.userChoice; if (r.outcome === 'accepted') b.remove(); installEvt = null; };
}
addEventListener('hashchange', () => setTimeout(installBar, 800)); setTimeout(installBar, 1500);
addEventListener('offline', () => toast('You’re offline. Showing what was saved.')); addEventListener('online', () => toast('Back online ✅'));
