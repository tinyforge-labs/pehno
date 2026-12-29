/* Pehno · AI (Gemini, free tier), weather (Open-Meteo, free) and try-on (Hugging Face demo, free) */
'use strict';

// ---------- Gemini ----------
async function gemini(parts, schemaHint) {
  if (!keys.gemini) throw new Error('Add your free Gemini key in Settings first.');
  let lastErr;
  for (const model of P.geminiModels) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(keys.gemini)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: .7 } })
      });
      const j = await r.json();
      if (!r.ok) { lastErr = new Error((j.error && j.error.message) || 'Gemini error ' + r.status); if (r.status === 400 && /API key/i.test(lastErr.message)) throw new Error('Your Gemini key looks wrong. Check it in Settings.'); continue; }
      const txt = j.candidates && j.candidates[0] && j.candidates[0].content.parts.map(p => p.text || '').join('');
      return JSON.parse(txt.replace(/^```json|```$/g, '').trim());
    } catch (e) { lastErr = e; if (/key looks wrong/.test(e.message)) throw e; }
  }
  throw lastErr || new Error('AI is busy. Try again in a minute.');
}

// read one clothes photo
async function analyzeCloth(blob) {
  const b64 = await blobToB64(blob);
  const prompt = `You catalogue a man's wardrobe. Look at this ONE clothing item and reply with JSON only:
{"kind":"top|bottom|layer","type":"t-shirt|shirt|polo|kurta|sweatshirt|hoodie|jeans|chinos|trousers|joggers|shorts|jacket|blazer|other",
"name":"short friendly name, e.g. Navy oxford shirt","color":"main colour in plain English","color_hex":"#rrggbb",
"pattern":"solid|striped|checked|printed|textured","fit":"slim|regular|relaxed|baggy|oversized|straight|skinny|tapered",
"style":"casual|formal|both"}
kind: top = shirts/t-shirts/polos/kurtas/sweatshirts, bottom = anything worn on legs, layer = jackets/blazers worn over a top.
Formal = office/wedding wear like formal shirts and formal trousers. Jeans are never formal.`;
  return gemini([{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: b64 } }]);
}

// what can be worn on a given day
function available(day, opts) {
  const o = opts || {}, held = new Set();
  (S.plans || []).filter(p => !p.done && p.day > day).forEach(p => [p.top_id, p.bottom_id, p.layer_id].forEach(x => x && held.add(x)));
  return (S.items || []).filter(it => it.status !== 'laundry' && !held.has(it.id) && (o.formal ? it.style !== 'casual' : it.style !== 'formal'));
}
function catalogue(list, day) {
  return list.map(it => ({ id: it.id, kind: it.kind, type: it.type, name: it.name, color: it.color, pattern: it.pattern, fit: it.fit, style: it.style,
    wears_left: wearsLeft(it), days_since_worn: it.last_worn ? daysBetween(it.last_worn, day) : null,
    hint: it.next_on ? (it.next_on <= day ? 'owner wants this re-worn now' : 'owner wants this re-worn later, not today') : null }));
}

// pick an outfit. occasion = null for a normal day
async function pickOutfit(day, occasion, avoid) {
  const formal = !!(occasion && /formal|office|meeting|wedding|interview|reception|function|client|ceremony|puja|party/i.test(occasion));
  let list = available(day, { formal });
  if (formal && !list.some(i => i.kind === 'top' && i.style !== 'casual')) list = available(day, {});
  const tops = list.filter(i => i.kind === 'top'), bottoms = list.filter(i => i.kind === 'bottom');
  if (!tops.length || !bottoms.length) throw new Error(!S.items.length ? 'Add some clothes first.' : 'Nothing clean to pair. Time for laundry? 🧺');
  const w = await weatherFor(day).catch(() => null);
  const recent = (S.wears || []).slice(0, 7).map(x => ({ day: x.day, top: item(x.top_id)?.name, bottom: item(x.bottom_id)?.name }));
  const prompt = `You are a friendly men's stylist in India. Choose ONE outfit for ${niceDay(day)} (${day}) from the items below (use their ids exactly).
${occasion ? `Occasion: "${occasion}". Dress right for it. Formal = shirt tucked in with formal trousers.` : 'A normal day: smart casual, comfortable.'}
${w ? `Weather in ${S.profile.city}: ${w.min}-${w.max}°C, ${w.desc}, rain chance ${w.rain}%.` : ''}
Rules: colours must go well together; use items marked "owner wants this re-worn now" first; avoid items marked "re-worn later";
prefer items not worn recently and spread wear across the wardrobe; avoid repeating the last few days; add a layer only if it is cool (under 20°C) or the occasion needs it.
${avoid && avoid.length ? 'Do NOT choose this exact combo again: ' + JSON.stringify(avoid) : ''}
Recent outfits: ${JSON.stringify(recent)}
Items: ${JSON.stringify(catalogue(list, day))}
Reply JSON only: {"top_id":"...","bottom_id":"...","layer_id":null,"reason":"one fun, short line (max 14 words) on why it works, can use 1 emoji"}`;
  let r;
  try { r = await gemini([{ text: prompt }]); } catch (e) { r = null; S.aiError = errMsg(e); }
  const valid = (id, k) => id && list.some(i => i.id === id && i.kind === k);
  if (!r || !valid(r.top_id, 'top') || !valid(r.bottom_id, 'bottom')) {
    // offline fallback: least-recently-worn top and bottom
    const score = i => (i.next_on && i.next_on <= day ? -999 : 0) + (i.last_worn ? -daysBetween(i.last_worn, day) : -400) + Math.random() * 3;
    const t = tops.slice().sort((a, b) => score(a) - score(b))[0], b = bottoms.slice().sort((a, b) => score(a) - score(b))[0];
    r = { top_id: t.id, bottom_id: b.id, layer_id: null, reason: S.aiError ? 'Quick pick (AI is resting): least-worn first 👌' : 'Fresh combo 👌' };
  }
  if (r.layer_id && !valid(r.layer_id, 'layer')) r.layer_id = null;
  return { top_id: r.top_id, bottom_id: r.bottom_id, layer_id: r.layer_id || null, reason: r.reason || '', occasion: occasion || null, day };
}

// ---------- weather (Open-Meteo, free, no key) ----------
const WX = { 0: ['Clear', '☀️'], 1: ['Mostly clear', '🌤️'], 2: ['Partly cloudy', '⛅'], 3: ['Cloudy', '☁️'], 45: ['Foggy', '🌫️'], 48: ['Foggy', '🌫️'], 51: ['Drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Drizzle', '🌦️'], 61: ['Rain', '🌧️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'], 80: ['Showers', '🌦️'], 81: ['Showers', '🌧️'], 82: ['Heavy showers', '⛈️'], 95: ['Thunderstorm', '⛈️'], 96: ['Thunderstorm', '⛈️'], 99: ['Thunderstorm', '⛈️'] };
let wxCache = null;
async function weatherFor(day) {
  if (!wxCache) {
    const p = S.profile, u = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&current=temperature_2m&timezone=auto&forecast_days=16`;
    wxCache = fetch(u).then(r => r.json());
  }
  const j = await wxCache, i = j.daily.time.indexOf(day); if (i < 0) return null;
  const c = WX[j.daily.weather_code[i]] || ['Fair', '🌤️'];
  return { max: Math.round(j.daily.temperature_2m_max[i]), min: Math.round(j.daily.temperature_2m_min[i]), rain: j.daily.precipitation_probability_max[i] || 0, desc: c[0], icon: c[1], now: day === today() && j.current ? Math.round(j.current.temperature_2m) : null };
}

// ---------- try-on (free Hugging Face demo, tops only) ----------
// Try-on #2, free on Hugging Face (a few a day, 1–2 min). FASHN VTON 1.5 dresses you in the top, then the bottom (full outfit).
// If FASHN is busy, falls back to IDM-VTON (tops only).
async function tryOnFashn(top, bottom, onStep) {
  if (!S.profile.person_photo) throw new Error('Add your full-length photo in Settings first.');
  if (!keys.hf) throw new Error('Add your free Hugging Face token in Settings first.');
  const { Client, handle_file } = await import('https://cdn.jsdelivr.net/npm/@gradio/client@2/dist/index.min.js');
  const blob = u => fetch(u).then(r => { if (!r.ok) throw new Error('Could not load a photo.'); return r.blob(); });
  const pic = res => { const o = res && res.data && res.data[0]; return o && (o.url || o.path || (typeof o === 'string' ? o : null)); };
  const me = await blob(S.profile.person_photo);
  try {
    const c = await Client.connect(P.tryonSpace, { hf_token: keys.hf });
    const run = async (person, item, category) => pic(await c.predict('/try_on', {
      person_image: handle_file(person), garment_image: handle_file(await blob(item.photo_url)),
      category, garment_photo_type: 'flat-lay', num_timesteps: 20, guidance_scale: 1.5, seed: 42, segmentation_free: true }));
    let url = top ? await run(me, top, 'tops') : null;
    if (bottom) { onStep && onStep(2); url = await run(url ? await blob(url) : me, bottom, 'bottoms'); }
    if (url) return url;
  } catch (e) { if (/quota|exceeded|limit/i.test(e.message || '')) throw e; console.warn('FASHN failed, trying backup', e); }
  if (!top) throw new Error('Try-on did not return a picture. Try again later.');
  const c2 = await Client.connect(P.tryonBackup, { hf_token: keys.hf });
  const url = pic(await c2.predict('/tryon', {
    dict: { background: handle_file(me), layers: [], composite: null }, garm_img: handle_file(await blob(top.photo_url)),
    garment_des: top.name || top.type || 'shirt', is_checked: true, is_checked_crop: true, denoise_steps: 30, seed: 42 }));
  if (!url) throw new Error('Try-on did not return a picture. Try again later.');
  return url;
}

// Try-on #1: Cloudflare FLUX.2 klein through our own /api/tryon (free, about 80 a day, a few seconds, whole outfit at once).
async function shrink512(url) {
  const b = await fetch(url).then(r => { if (!r.ok) throw new Error('Could not load a photo.'); return r.blob(); });
  const im = await createImageBitmap(b); const k = Math.min(1, 512 / Math.max(im.width, im.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
  cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
  return { blob: await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.9)), w: cv.width, h: cv.height };
}
async function tryOnFast(top, bottom) {
  if (!S.profile.person_photo) throw new Error('Add your full-length photo in Settings first.');
  const me = await shrink512(S.profile.person_photo);
  const fd = new FormData(); fd.append('person', me.blob, 'me.jpg');
  const desc = i => [i.color, i.fit, i.type].filter(Boolean).join(' ') || (i.kind === 'bottom' ? 'trousers' : 'shirt');
  if (top) { fd.append('top', (await shrink512(top.photo_url)).blob, 'top.jpg'); fd.append('top_desc', desc(top)); }
  if (bottom) { fd.append('bottom', (await shrink512(bottom.photo_url)).blob, 'bottom.jpg'); fd.append('bottom_desc', desc(bottom)); }
  fd.append('height', '1024'); fd.append('width', String(Math.max(256, Math.round(1024 * me.w / me.h / 16) * 16)));
  const tok = (await sb.auth.getSession()).data.session?.access_token;
  const r = await fetch('/api/tryon', { method: 'POST', headers: { authorization: 'Bearer ' + tok }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.image) throw new Error(j.error || 'Try-on did not return a picture. Try again.');
  return j.image;
}
