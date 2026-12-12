// Encontra uma imagem para cada notícia.
// 1) Se o próprio feed trouxer imagem (media:content, media:thumbnail, enclosure, <img> na descrição), usa essa.
// 2) Senão, descobre o endereço real da notícia (os links do Google Notícias são codificados)
//    e lê a imagem de capa da página (og:image / twitter:image).
// Os resultados ficam em site/data/fotos.json e são reaproveitados na execução seguinte,
// então cada notícia só é consultada uma vez.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const RETRY_FAILED_MS = 12 * 3600e3;

export const decode = s => String(s ?? '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&').trim();

// Valor de um atributo dentro de uma tag, aceitando aspas simples ou duplas.
export function attr(tagStr, name) {
  const m = tagStr.match(new RegExp(`(?:^|[\\s<])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? decode(m[1] ?? m[2] ?? m[3]) : '';
}

// Só aceita endereços http(s) absolutos que pareçam imagem de verdade (não pixel de rastreio).
export function cleanImg(u, base) {
  if (!u) return '';
  try {
    const url = new URL(u.trim().replace(/^\/\//, 'https://'), base);
    if (!/^https?:$/.test(url.protocol)) return '';
    if (/(^|[\W_])(1x1|pixel|spacer|blank)\.(gif|png)/i.test(url.pathname)) return '';
    if (url.protocol === 'http:') url.protocol = 'https:';
    return url.href;
  } catch { return ''; }
}

// Imagem que vem dentro do <item> do feed.
export function feedImage(itemXml) {
  for (const m of itemXml.matchAll(/<(media:content|media:thumbnail|enclosure)\b[^>]*>/gi)) {
    const kind = m[1].toLowerCase(), type = attr(m[0], 'type'), medium = attr(m[0], 'medium');
    if (type && !/^image\//i.test(type)) continue;
    if (medium && medium !== 'image') continue;
    if (kind === 'enclosure' && !type && !/\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(attr(m[0], 'url'))) continue;
    const u = cleanImg(attr(m[0], 'url'));
    if (u) return u;
  }
  const desc = itemXml.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i);
  const img = desc && decode(desc[1]).match(/<img\b[^>]*>/i);
  return img ? cleanImg(attr(img[0], 'src')) : '';
}

// Imagem de capa de uma página HTML.
export function pageImage(html, base) {
  const metas = {};
  for (const [t] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const k = (attr(t, 'property') || attr(t, 'name') || attr(t, 'itemprop')).toLowerCase();
    const c = attr(t, 'content');
    if (k && c && !(k in metas)) metas[k] = c;
  }
  const link = html.match(/<link\b[^>]*\brel\s*=\s*["']?image_src[^>]*>/i);
  for (const c of [metas['og:image:secure_url'], metas['og:image'], metas['og:image:url'], metas['twitter:image'],
    metas['twitter:image:src'], metas['image'], link && attr(link[0], 'href')]) {
    const u = cleanImg(c, base);
    if (u) return u;
  }
  return '';
}

const isGoogle = l => /^https:\/\/news\.google\.com\/(rss\/)?articles\//.test(l);
const articleId = l => new URL(l).pathname.split('/').pop();

// Links antigos do Google Notícias tinham o endereço real em base64 dentro do próprio link.
export function decodeOldStyle(link) {
  try {
    const bin = Buffer.from(articleId(link).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('latin1');
    if (bin.includes('AU_yqL')) return '';
    const m = bin.match(/https?:\/\/[\x21-\x7e]+/);
    return m ? m[0] : '';
  } catch { return ''; }
}

async function readText(r, max = 400_000) {
  if (!r.body) return '';
  const reader = r.body.getReader(), parts = [];
  let size = 0;
  try {
    while (size < max) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); size += value.length;
    }
  } finally { reader.cancel().catch(() => {}); }
  return Buffer.concat(parts).toString('utf8');
}

async function pool(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const k = i++; await fn(list[k], k); }
  }));
}

export function makeResolver({ fetchImpl = fetch, trace } = {}) {
  let googleErrors = 0;
  // Motivos de falha, para o log mostrar onde as fotos se perdem.
  const why = {};
  const miss = (k, extra) => { why[k] = (why[k] || 0) + 1; if (trace) trace(k, extra); return ''; };

  const googleOk = () => googleErrors < 5;
  const get = (url, opt = {}) => fetchImpl(url, {
    ...opt, redirect: 'follow', signal: AbortSignal.timeout(opt.timeout || 12000),
    headers: { 'user-agent': UA, 'accept-language': 'pt-BR,pt;q=0.9', ...opt.headers },
  });

  // Assinatura que o Google pede para revelar o endereço real de um link novo.
  async function params(link) {
    if (!googleOk()) return null;
    try {
      const r = await get(`https://news.google.com/rss/articles/${articleId(link)}`);
      if (!r.ok) { if (r.status === 429 || r.status === 403) googleErrors++; miss('google página ' + r.status, link); return null; }
      const html = await readText(r, 3_000_000); // a assinatura fica no fim de uma página de ~600 KB
      const sg = html.match(/data-n-a-sg="([^"]+)"/), ts = html.match(/data-n-a-ts="([^"]+)"/);
      if (!sg || !ts) { miss('google sem assinatura', r.url); return null; }
      return { id: articleId(link), sg: sg[1], ts: +ts[1] };
    } catch (e) { miss('google erro ' + e.name, link); return null; }
  }

  async function batchDecode(arts) {
    if (!arts.length || !googleOk()) return [];
    const reqs = arts.map((a, k) => ['Fbv4je', JSON.stringify(['garturlreq',
      [['X', 'X', ['X', 'X'], null, null, 1, 1, 'US:en', null, 1, null, null, null, null, null, 0, 1], 'X', 'X', 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0],
      a.id, a.ts, a.sg]), null, String(k + 1)]);
    try {
      const r = await get('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
        method: 'POST', timeout: 20000,
        headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'f.req=' + encodeURIComponent(JSON.stringify([reqs])),
      });
      if (!r.ok) { if (r.status === 429 || r.status === 403) googleErrors++; miss('google decodificação ' + r.status); return []; }
      const out = [];
      let order = 0;
      for (const line of (await r.text()).split('\n')) {
        if (!line.startsWith('[')) continue;
        let rows; try { rows = JSON.parse(line); } catch { continue; }
        for (const e of rows) {
          if (!Array.isArray(e) || e[0] !== 'wrb.fr' || e[1] !== 'Fbv4je') continue;
          const k = /^\d+$/.test(e[6] ?? '') ? +e[6] - 1 : order;
          order++;
          try { const v = JSON.parse(e[2]); if (typeof v?.[1] === 'string' && /^https?:\/\//.test(v[1])) out[k] = v[1]; } catch {}
        }
      }
      return out;
    } catch { return []; }
  }

  async function imageOf(url) {
    try {
      const r = await get(url, { headers: { accept: 'text/html,application/xhtml+xml' } });
      if (!r.ok) return miss('http ' + r.status, url);
      if (!/html/i.test(r.headers.get('content-type') || 'text/html')) return miss('não é página', url);
      const i = pageImage(await readText(r), r.url || url);
      return i || miss('página sem foto', url);
    } catch (e) { return miss(e.name === 'TimeoutError' ? 'tempo esgotado' : 'erro de rede', url); }
  }

  // Resolve um lote de links: devolve { link: { u, i } } (i vazio se não achou imagem).
  async function resolve(links) {
    const res = {};
    const real = {};
    for (const l of links) real[l] = isGoogle(l) ? decodeOldStyle(l) : l;
    const pending = links.filter(l => !real[l]);
    const ps = [];
    await pool(pending, 4, async (l, k) => { ps[k] = await params(l); });
    const arts = pending.map((l, k) => ps[k] && { l, ...ps[k] }).filter(Boolean);
    for (let k = 0; k < arts.length; k += 10) {
      const chunk = arts.slice(k, k + 10);
      const urls = await batchDecode(chunk);
      chunk.forEach((a, j) => { if (urls[j]) real[a.l] = urls[j]; });
    }
    await pool(links, 6, async l => { res[l] = { u: real[l] || '', i: real[l] ? await imageOf(real[l]) : miss('link do Google não decodificado', l) }; });
    return res;
  }

  return { resolve, googleOk, why };
}

// Preenche x.i em cada notícia (na ordem de prioridade dada), usando e atualizando o cache.
export async function addImages(items, cache, { budget = 300, deadline = Date.now() + 7 * 60e3, resolver = makeResolver(), log = console.log } = {}) {
  const now = Date.now();
  const todo = [];
  for (const x of items) {
    if (x.i) { cache[x.l] = { i: x.i, t: now }; continue; }
    const c = cache[x.l];
    if (c && (c.i || now - c.t < RETRY_FAILED_MS)) continue;
    if (!todo.includes(x.l)) todo.push(x.l);
  }
  let tried = 0, found = 0;
  const queue = todo.slice(0, budget);
  for (let k = 0; k < queue.length && Date.now() < deadline && resolver.googleOk(); k += 30) {
    const res = await resolver.resolve(queue.slice(k, k + 30));
    for (const [l, v] of Object.entries(res)) {
      tried++;
      if (v.i) found++;
      // Só guarda "sem imagem" quando chegamos à notícia de verdade; falha no Google tenta de novo na próxima execução.
      if (v.u) cache[l] = { i: v.i, t: now };
    }
  }
  for (const x of items) if (!x.i && cache[x.l]?.i) x.i = cache[x.l].i;
  log(`imagens: ${tried} consultadas agora (${found} achadas), ${todo.length - tried} ficam para a próxima`);
  if (resolver.why && Object.keys(resolver.why).length) log('imagens sem foto, por motivo:', JSON.stringify(resolver.why));
}

// Mantém no cache só o que ainda aparece nas notícias.
export function pruneCache(cache, links) {
  const keep = new Set(links), out = {};
  for (const [l, v] of Object.entries(cache)) if (keep.has(l)) out[l] = v;
  return out;
}
