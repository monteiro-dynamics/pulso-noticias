// Baixa os feeds do Google Notícias (pt-BR) por tema e período e grava site/data/<período>.json
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { decode, feedImage, addImages, pruneCache } from './images.mjs';

export const TOPICS = [
  ['brasil', 'Brasil'],
  ['mundo', 'internacional OR mundo'],
  ['politica', 'política Brasília OR Congresso OR STF'],
  ['economia', 'economia OR mercado OR inflação'],
  ['geopolitica', 'geopolítica OR guerra OR diplomacia'],
  ['saude', 'saúde OR medicina'],
  ['esporte', 'esporte OR futebol'],
  ['tecnologia', 'tecnologia'],
  ['automoveis', 'carros OR automóveis OR montadora'],
  ['ciencia', 'ciência OR pesquisa científica'],
  ['ambiente', 'meio ambiente OR clima'],
  ['cultura', 'cultura OR cinema OR música'],
];
const PERIODS = ['1d', '7d', '30d', '1y'];
const BASE = 'hl=pt-BR&gl=BR&ceid=BR:pt-419';
const OUT = new URL('../site/data/', import.meta.url);

const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1]) : ''; };

export function parse(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const s = tag(it, 'source');
    let t = tag(it, 'title');
    if (s && t.endsWith(' - ' + s)) t = t.slice(0, -(s.length + 3));
    const x = { t, l: tag(it, 'link'), s, d: Date.parse(tag(it, 'pubDate')) || null };
    const i = feedImage(it);
    if (i) x.i = i;
    return x;
  }).filter(x => x.t && x.l.startsWith('https://'));
}

async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (PulsoNoticias)' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return parse(await r.text());
    } catch (e) {
      if (i >= tries) { console.error('falhou', url, e.message); return null; }
      await new Promise(r => setTimeout(r, 1500 * i));
    }
  }
}
const search = (q, per) => `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:' + per)}&${BASE}`;

// Cache de imagens: o arquivo local (se houver) ou o publicado na última execução.
async function loadCache() {
  try { return JSON.parse(await readFile(new URL('images.json', OUT), 'utf8')); } catch {}
  const site = (process.env.PAGES_URL || 'https://monteiro-dynamics.github.io/pulso-noticias/').replace(/\/?$/, '/');
  try {
    const r = await fetch(site + 'data/images.json', { signal: AbortSignal.timeout(20000) });
    if (r.ok) return await r.json();
  } catch {}
  return {};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await mkdir(OUT, { recursive: true });
  let ok = 0, fail = 0;
  const top = await get(`https://news.google.com/rss?${BASE}`);
  const all = {};
  for (const per of PERIODS) {
    const topics = {};
    for (const [id, q] of TOPICS) {
      const items = await get(search(q, per));
      if (items) { topics[id] = items.slice(0, 50); ok++; } else { topics[id] = []; fail++; }
      await new Promise(r => setTimeout(r, 400));
    }
    all[per] = { at: Date.now(), per, top: per === '1d' ? (top || []).slice(0, 30) : null, topics };
  }
  console.log(`feeds ok: ${ok}, falhas: ${fail}`);
  if (ok === 0) process.exit(1);

  // Prioridade das imagens: o que aparece primeiro na tela (manchetes de hoje, topo de cada tema).
  const first = (per, n) => Object.values(all[per].topics).flatMap(a => a.slice(0, n));
  const ranked = [...(all['1d'].top || []).slice(0, 12), ...first('1d', 12), ...first('7d', 6), ...first('30d', 6), ...first('1y', 6)];
  const every = Object.values(all).flatMap(d => [...(d.top || []), ...Object.values(d.topics).flat()]);
  let cache = await loadCache();
  try { await addImages([...ranked, ...every], cache); } catch (e) { console.error('imagens: erro', e.message); }
  for (const x of every) if (!x.i && cache[x.l]?.i) x.i = cache[x.l].i;
  cache = pruneCache(cache, every.map(x => x.l));

  for (const per of PERIODS) await writeFile(new URL(per + '.json', OUT), JSON.stringify(all[per]));
  await writeFile(new URL('images.json', OUT), JSON.stringify(cache));
}
