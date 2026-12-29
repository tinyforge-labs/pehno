// Free try-on on Cloudflare Workers AI (FLUX.2 klein, about 10,000 free "neurons" a day = roughly 80 try-ons).
// The app sends: your photo, the top and/or bottom photo (each already shrunk to 512px), and your login token.
const SUPA = 'https://dkapzgyoswptsmnyhich.supabase.co';
const KEY = 'sb_publishable_BogfYupgVwmptPRxFn7MFQ_JVMgPTTk';
const MODELS = { fast: '@cf/black-forest-labs/flux-2-klein-4b', hd: '@cf/black-forest-labs/flux-2-klein-9b' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });

export async function onRequestPost({ request, env }) {
  // only logged-in Pehno users can spend the free allowance
  const auth = request.headers.get('authorization') || '';
  const me = await fetch(SUPA + '/auth/v1/user', { headers: { apikey: KEY, authorization: auth } });
  if (!me.ok) return json({ error: 'Please log in again.' }, 401);

  const f = await request.formData();
  const person = f.get('person'), top = f.get('top'), bottom = f.get('bottom');
  if (!person || (!top && !bottom)) return json({ error: 'Need your photo and at least one piece.' }, 400);
  const w = Math.min(1024, Math.max(256, +f.get('width') || 768)), h = Math.min(1280, Math.max(256, +f.get('height') || 1024));
  const topDesc = f.get('top_desc') || 'shirt', botDesc = f.get('bottom_desc') || 'trousers';

  const form = new FormData();
  form.append('input_image_0', person);
  let n = 1, wear = [];
  if (top) { form.append('input_image_' + n, top); wear.push(`the ${topDesc} from image ${n}`); n++; }
  if (bottom) { form.append('input_image_' + n, bottom); wear.push(`the ${botDesc} from image ${n}`); n++; }
  form.append('prompt',
    `Image 0 is a photo of a man. Show this exact same man, with the same face, hair, skin tone, body shape, pose and background, ` +
    `now wearing ${wear.join(' and ')}. Copy each garment exactly: same colour, pattern, fabric, collar, buttons and fit. ` +
    `${top && !bottom ? 'Keep his original trousers. ' : ''}${bottom && !top ? 'Keep his original top. ' : ''}` +
    `Natural photorealistic full-length photo, realistic folds and lighting.`);
  form.append('width', String(w)); form.append('height', String(h));
  const r = new Response(form);
  try {
    const out = await env.AI.run(MODELS[f.get('quality')] || MODELS.fast, { multipart: { body: r.body, contentType: r.headers.get('content-type') } });
    if (!out || !out.image) return json({ error: 'No picture came back. Try again.' }, 502);
    return json({ image: 'data:image/jpeg;base64,' + out.image });
  } catch (e) {
    const m = String(e && e.message || e);
    return json({ error: /neuron|quota|limit|429/i.test(m) ? 'Today’s free try-ons are used up. Try again tomorrow.' : m.slice(0, 200) }, /neuron|quota|limit|429/i.test(m) ? 429 : 500);
  }
}
