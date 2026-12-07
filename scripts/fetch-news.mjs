// Baixa os feeds do Google Notícias (pt-BR) por tema e período e grava site/data/<período>.json
import { writeFile, mkdir } from 'node:fs/promises';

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

const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&').trim();
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1]) : ''; };

export function parse(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const s = tag(it, 'source');
    let t = tag(it, 'title');
    if (s && t.endsWith(' - ' + s)) t = t.slice(0, -(s.length + 3));
    return { t, l: tag(it, 'link'), s, d: Date.parse(tag(it, 'pubDate')) || null };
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

if (import.meta.url === `file://${process.argv[1]}`) {
  await mkdir(OUT, { recursive: true });
  let ok = 0, fail = 0;
  const top = await get(`https://news.google.com/rss?${BASE}`);
  for (const per of PERIODS) {
    const topics = {};
    for (const [id, q] of TOPICS) {
      const items = await get(search(q, per));
      if (items) { topics[id] = items.slice(0, 50); ok++; } else { topics[id] = []; fail++; }
      await new Promise(r => setTimeout(r, 400));
    }
    const data = { at: Date.now(), per, top: per === '1d' ? (top || []).slice(0, 30) : null, topics };
    await writeFile(new URL(per + '.json', OUT), JSON.stringify(data));
  }
  console.log(`feeds ok: ${ok}, falhas: ${fail}`);
  if (ok === 0) process.exit(1);
}
