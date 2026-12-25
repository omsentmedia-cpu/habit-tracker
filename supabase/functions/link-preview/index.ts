// Returns the title, preview image and icon of a web page. Signed-in people only.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// Public web addresses only: no IP addresses, odd ports, logins or internal names.
function publicUrl(raw: string, base?: string): URL | null {
  try {
    const u = new URL(raw, base);
    const h = u.hostname.toLowerCase().replace(/\.$/, '');
    if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password) return null;
    if (!h.includes('.') || h.startsWith('[') || /^[\d.]+$/.test(h)) return null;
    if (/\.(local|localhost|internal|intranet|lan|home|corp|arpa|test|invalid)$/.test(h)) return null;
    return u;
  } catch { return null; }
}
const isPrivate = (ip: string) =>
  /^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^(22[4-9]|2[3-5]\d)\./.test(ip) ||
  /^(::|fc|fd|fe[89ab]|ff)/i.test(ip);
async function resolvesPublic(host: string) {
  for (const type of ['A', 'AAAA'] as const) {
    let ips: string[] = [];
    try { ips = await Deno.resolveDns(host, type); } catch { /* no record of this type */ }
    if (ips.some(isPrivate)) return false;
  }
  return true;
}

async function load(start: URL) {
  const signal = AbortSignal.timeout(8000);
  let url = start;
  for (let hop = 0; hop < 6; hop++) {
    if (!(await resolvesPublic(url.hostname))) return null;
    const res = await fetch(url, {
      redirect: 'manual', signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en' },
    });
    const next = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && next) {
      await res.body?.cancel();
      const to = publicUrl(next, url.href);
      if (!to) return null;
      url = to;
      continue;
    }
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !/html/i.test(type) || !res.body) { await res.body?.cancel(); return { url, html: '' }; }
    const parts: Uint8Array[] = [];
    let size = 0;
    const reader = res.body.getReader();
    while (size < 600_000) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); size += value.length;
    }
    reader.cancel().catch(() => {});
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    let decoder = new TextDecoder();
    try { decoder = new TextDecoder(/charset=["']?([\w-]+)/i.exec(type)?.[1] || 'utf-8'); } catch { /* unknown charset */ }
    return { url, html: decoder.decode(all) };
  }
  return null;
}

const point = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const decode = (s: string) => s
  .replace(/&#x([0-9a-f]{1,6});/gi, (_, n) => point(parseInt(n, 16))).replace(/&#(\d{1,7});/g, (_, n) => point(+n))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
function attrs(tag: string) {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) out[m[1].toLowerCase()] ??= decode(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}
function read(html: string, page: URL) {
  const meta: Record<string, string> = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]{0,3000}>/gi)) {
    const a = attrs(tag), k = (a.property || a.name || '').toLowerCase();
    if (k && a.content) meta[k] ??= a.content.trim();
  }
  let icon = '', best = -1;
  for (const [tag] of html.matchAll(/<link\b[^>]{0,3000}>/gi)) {
    const a = attrs(tag), rel = (a.rel || '').toLowerCase();
    if (!a.href || !/\bicon\b|apple-touch-icon/.test(rel) || /mask-icon/.test(rel)) continue;
    const score = rel.includes('apple') ? 180 : /svg/.test(a.type || a.href) ? 150 : parseInt(a.sizes || '') || 16;
    if (score > best) { best = score; icon = a.href; }
  }
  const secure = (v?: string) => {
    const u = v ? publicUrl(v, page.href) : null;
    if (!u) return '';
    u.protocol = 'https:';
    return u.href.length <= 2000 ? u.href : '';
  };
  const title = meta['og:title'] || decode(/<title[^>]*>([^<]{0,500})/i.exec(html)?.[1] || '');
  return {
    title: title.replace(/\s+/g, ' ').trim().slice(0, 120),
    image: secure(meta['og:image:secure_url'] || meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || meta['twitter:image:src']),
    icon: secure(icon || '/favicon.ico'),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  // The public key alone must not be enough, so check there is a real person behind the token.
  const who = await fetch(Deno.env.get('SUPABASE_URL') + '/auth/v1/user', {
    headers: { Authorization: req.headers.get('Authorization') || '', apikey: Deno.env.get('SUPABASE_ANON_KEY') || '' },
  });
  await who.body?.cancel();
  if (!who.ok) return json({ error: 'sign in' }, 401);
  const body = await req.json().catch(() => null);
  const url = typeof body?.url === 'string' && body.url.length <= 2000 ? publicUrl(body.url) : null;
  if (!url) return json({ error: 'address' }, 400);
  try {
    const page = await load(url);
    return json(page ? read(page.html, page.url) : { title: '', image: '', icon: '' });
  } catch {
    return json({ title: '', image: '', icon: '' });
  }
});
