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

// Última versão publicada de um arquivo de dados (para não deixar um tema vazio se o feed falhar).
async function published(name) {
  const site = (process.env.PAGES_URL || 'https://monteiro-dynamics.github.io/pulso-noticias/').replace(/\/?$/, '/');
  try {
    const r = await fetch(site + 'data/' + name, { signal: AbortSignal.timeout(20000) });
    if (r.ok) return await r.json();
  } catch {}
  return null;
}

// Só o que o app usa, com o link direto para o site do veículo quando já sabemos qual é.
export function slim(x, cache) {
  const u = cache[x.l]?.u;
  const o = { t: x.t, l: u && /^https:\/\//.test(u) ? u : x.l, s: x.s };
  if (x.d) o.d = x.d;
  if (x.i) o.i = x.i;
  return o;
}

// Cache de imagens: o arquivo local (se houver) ou o publicado na última execução.
async function loadCache() {
  try { return JSON.parse(await readFile(new URL('fotos.json', OUT), 'utf8')); } catch {}
  return (await published('fotos.json')) || {};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await mkdir(OUT, { recursive: true });
  let ok = 0, fail = 0, streak = 0;
  const top = (await get(`https://news.google.com/rss?${BASE}`)) || (await published('1d.json'))?.top || null;
  const all = {};
  for (const per of PERIODS) {
    const topics = {};
    let prev;
    for (const [id, q] of TOPICS) {
      // Se o Google recusou 6 feeds seguidos (503/429), para de insistir nesta execução: os temas restantes
      // ficam com a última publicação (ou, se nada deu certo, o site continua como está).
      let items = null;
      if (streak < 6) { await new Promise(r => setTimeout(r, 400)); items = await get(search(q, per)); }
      if (items?.length) { topics[id] = items.slice(0, 50); ok++; streak = 0; continue; }
      streak++;
      if (streak === 6) console.error('Google recusou 6 feeds seguidos; usando a última publicação no resto');
      // Feed falhou ou veio vazio: mantém as notícias da última publicação desse tema.
      fail++;
      prev ??= (await published(per + '.json')) || {};
      topics[id] = (prev.topics?.[id] || []).filter(x => x && x.t && /^https:\/\//.test(x.l));
    }
    all[per] = { at: Date.now(), per, top: per === '1d' ? (top || []).slice(0, 30) : null, topics };
  }
  console.log(`feeds ok: ${ok}, falhas: ${fail}`);
  if (ok === 0) { console.error('nenhum feed respondeu; o site publicado continua como está'); process.exit(1); }

  // Prioridade das imagens: o que aparece primeiro na tela (manchetes de hoje, topo de cada tema).
  const first = (per, n) => Object.values(all[per].topics).flatMap(a => a.slice(0, n));
  const ranked = [...(all['1d'].top || []).slice(0, 12), ...first('1d', 12), ...first('7d', 6), ...first('30d', 6), ...first('1y', 6)];
  const every = Object.values(all).flatMap(d => [...(d.top || []), ...Object.values(d.topics).flat()]);
  let cache = await loadCache();
  try { await addImages([...ranked, ...every], cache); } catch (e) { console.error('imagens: erro', e.message); }
  cache = pruneCache(cache, every.map(x => x.l));

  for (const per of PERIODS) {
    const d = all[per], out = { at: d.at, per, topics: {} };
    if (d.top) out.top = d.top.map(x => slim(x, cache));
    for (const [id, a] of Object.entries(d.topics)) out.topics[id] = a.map(x => slim(x, cache));
    await writeFile(new URL(per + '.json', OUT), JSON.stringify(out));
  }
  await writeFile(new URL('fotos.json', OUT), JSON.stringify(cache));
}
