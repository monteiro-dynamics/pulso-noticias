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

// Endereços que costumam ser logotipo ou imagem padrão do site, não foto da notícia.
const GENERIC_FILE = /^(logo|logotipo|favicon|icon|icone|sprite|placeholder|avatar|default|og[-_]?default|share[-_]?default|no[-_]?image|sem[-_]?imagem)([-_.]|$)/i;
const GENERIC_DIR = /^(logo|logos|logotipos|icons?|icones|favicons?|avatars?|sprites?)$/i;
export const looksGeneric = u => {
  try {
    const parts = new URL(u).pathname.split('/').filter(Boolean), file = parts.pop() || '';
    return /\.svg$/i.test(file) || GENERIC_FILE.test(file) || parts.some(p => GENERIC_DIR.test(p));
  } catch { return true; }
};

// Procura "image" num JSON-LD (schema.org), dando preferência a matérias (NewsArticle, Article...).
function ldImage(html) {
  const found = [];
  for (const m of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const walk = (o, art) => {
      if (!o || typeof o !== 'object' || found.length > 20) return;
      if (Array.isArray(o)) return o.forEach(x => walk(x, art));
      const isArt = art || /Article|Posting|Report/i.test([].concat(o['@type'] || []).join(' '));
      const im = o.image || o.thumbnailUrl;
      for (const v of [].concat(im || [])) {
        const u = typeof v === 'string' ? v : v?.url || v?.contentUrl;
        if (typeof u === 'string') found.push([isArt ? 0 : 1, u]);
      }
      for (const [k, v] of Object.entries(o)) if (k !== 'image' && k !== 'logo' && k !== 'publisher' && k !== 'author') walk(v, isArt);
    };
    walk(j, false);
  }
  return found.sort((a, b) => a[0] - b[0]).map(x => x[1]);
}

// Primeira imagem grande dentro do corpo da matéria.
function bodyImage(html) {
  const body = html.match(/<article\b[\s\S]*?<\/article>/i)?.[0] || html.match(/<main\b[\s\S]*?<\/main>/i)?.[0] || '';
  const out = [];
  for (const [t] of body.matchAll(/<img\b[^>]*>/gi)) {
    const w = +attr(t, 'width') || 0;
    if (w && w < 300) continue;
    const src = attr(t, 'data-src') || attr(t, 'data-lazy-src') || attr(t, 'src') || (attr(t, 'srcset') || attr(t, 'data-srcset')).split(/\s+/)[0];
    if (src && !src.startsWith('data:')) out.push(src);
    if (out.length > 3) break;
  }
  return out;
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
  const head = [metas['og:image:secure_url'], metas['og:image'], metas['og:image:url'], metas['twitter:image'],
    metas['twitter:image:src'], metas['image'], metas['thumbnail'], link && attr(link[0], 'href')];
  for (const c of [...head, ...ldImage(html), ...bodyImage(html)]) {
    const u = cleanImg(c, base);
    if (u && !looksGeneric(u)) return u;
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
  // Quando o Google pede para ir devagar (429), espera 15 s, 30 s, 60 s, 120 s; na quinta vez, desiste nesta execução.
  let pauseUntil = 0, backoffs = 0;
  const limited = () => { if (Date.now() < pauseUntil) return; backoffs++; pauseUntil = Date.now() + 15000 * 2 ** (backoffs - 1); };
  const waitGoogle = async () => { const w = pauseUntil - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w)); };
  // Motivos de falha, para o log mostrar onde as fotos se perdem.
  const why = {};
  const miss = (k, extra) => { why[k] = (why[k] || 0) + 1; if (trace) trace(k, extra); return ''; };

  const googleOk = () => backoffs <= 4;
  const get = (url, opt = {}) => fetchImpl(url, {
    ...opt, redirect: 'follow', signal: AbortSignal.timeout(opt.timeout || 12000),
    headers: { 'user-agent': UA, 'accept-language': 'pt-BR,pt;q=0.9', ...opt.headers },
  });

  // Assinatura que o Google pede para revelar o endereço real de um link novo.
  async function params(link) {
    await waitGoogle();
    if (!googleOk()) return null;
    try {
      const r = await get(`https://news.google.com/rss/articles/${articleId(link)}`);
      if (!r.ok) { if (r.status === 429 || r.status === 403) limited(); miss('google página ' + r.status, link); return null; }
      const html = await readText(r, 3_000_000); // a assinatura fica no fim de uma página de ~600 KB
      const sg = html.match(/data-n-a-sg="([^"]+)"/), ts = html.match(/data-n-a-ts="([^"]+)"/);
      if (!sg || !ts) { miss('google sem assinatura', r.url); return null; }
      return { id: articleId(link), sg: sg[1], ts: +ts[1] };
    } catch (e) { miss('google erro ' + e.name, link); return null; }
  }

  async function batchDecode(arts) {
    await waitGoogle();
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
      if (!r.ok) { if (r.status === 429 || r.status === 403) limited(); miss('google decodificação ' + r.status); return []; }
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

  const refused = {};
  async function imageOf(url) {
    const host = new URL(url).hostname;
    if (refused[host] >= 2) return miss('site recusou antes nesta execução', url);
    try {
      const r = await get(url, { headers: { accept: 'text/html,application/xhtml+xml' } });
      if (r.status === 403 || r.status === 429 || r.status === 401) refused[host] = (refused[host] || 0) + 1;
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
    await pool(links, 8, async l => { res[l] = { u: real[l] || '', i: real[l] ? await imageOf(real[l]) : miss('link do Google não decodificado', l) }; });
    return res;
  }

  return { resolve, googleOk, why };
}

// Preenche x.i em cada notícia (na ordem de prioridade dada), usando e atualizando o cache.
export async function addImages(items, cache, { budget = 900, deadline = Date.now() + 8 * 60e3, resolver = makeResolver(), log = console.log } = {}) {
  const now = Date.now();
  const todo = new Set();
  for (const x of items) {
    if (x.i) { cache[x.l] = { ...cache[x.l], i: x.i, t: now }; continue; }
    const c = cache[x.l];
    if (c && (c.i || now - c.t < RETRY_FAILED_MS)) continue;
    todo.add(x.l);
  }
  // Notícias que já têm foto mas foram guardadas antes de o cache ter o endereço real: completa aos poucos, depois das novas.
  const backfill = new Set();
  for (const x of items) { const c = cache[x.l]; if (c?.i && !c.u && !todo.has(x.l) && isGoogle(x.l)) backfill.add(x.l); }
  let tried = 0, found = 0;
  const queue = [...todo, ...[...backfill].slice(0, 200)].slice(0, budget);
  for (let k = 0; k < queue.length && Date.now() < deadline && resolver.googleOk(); k += 30) {
    if (k) await new Promise(r => setTimeout(r, 500));
    const res = await resolver.resolve(queue.slice(k, k + 30));
    for (const [l, v] of Object.entries(res)) {
      tried++;
      if (v.i) found++;
      // Só guarda "sem imagem" quando chegamos à notícia de verdade; falha no Google tenta de novo na próxima execução.
      // Guarda também o endereço real, para o app abrir a notícia direto no site do veículo.
      if (v.u) cache[l] = { i: (backfill.has(l) && cache[l]?.i) || v.i, t: now, u: v.u };
    }
  }
  // A mesma imagem em 3 ou mais notícias diferentes é logotipo ou imagem padrão do site.
  const uses = {};
  for (const v of Object.values(cache)) if (v.i) uses[v.i] = (uses[v.i] || 0) + 1;
  const generic = new Set(Object.keys(uses).filter(i => uses[i] >= 3));
  for (const x of items) {
    if (x.i && generic.has(x.i)) delete x.i;
    if (!x.i && cache[x.l]?.i && !generic.has(cache[x.l].i)) x.i = cache[x.l].i;
  }
  log(`imagens: ${tried} consultadas agora (${found} achadas), ${Math.max(0, todo.size - tried)} ficam para a próxima` + (generic.size ? `; ${generic.size} imagens repetidas descartadas` : ''));
  if (resolver.why && Object.keys(resolver.why).length) log('imagens sem foto, por motivo:', JSON.stringify(resolver.why));
}

// Mantém no cache só o que ainda aparece nas notícias.
export function pruneCache(cache, links) {
  const keep = new Set(links), out = {};
  for (const [l, v] of Object.entries(cache)) if (keep.has(l)) out[l] = v;
  return out;
}
