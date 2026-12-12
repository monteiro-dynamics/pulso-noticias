// Diagnóstico temporário (2): velocidade e se a página do próprio Google Notícias traz a foto.
import { makeResolver, pageImage } from './images.mjs';
const site = 'https://monteiro-dynamics.github.io/pulso-noticias/data/';
const d = await (await fetch(site + '1d.json')).json();
const all = [...(d.top || []), ...Object.values(d.topics).flat()];
const sem = [...new Set(all.filter(x => !x.i).map(x => x.l))];
const fails = [];
const r = makeResolver({ trace: (k, u) => fails.push([k, u]) });
const t = Date.now();
const res = await r.resolve(sem.slice(0, 150));
console.log('150 em', Date.now() - t, 'ms; achadas', Object.values(res).filter(v => v.i).length, JSON.stringify(r.why));
const byU = Object.fromEntries(Object.entries(res).map(([l, v]) => [v.u, l]));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
for (const [k, u] of fails.filter(f => f[0] !== 'link do Google não decodificado').slice(0, 12)) {
  const gl = byU[u]; let g = '-';
  if (gl) {
    try {
      const p = await fetch('https://news.google.com/articles/' + new URL(gl).pathname.split('/').pop() + '?hl=pt-BR&gl=BR&ceid=BR:pt-419', { headers: { 'user-agent': UA } });
      const h = await p.text();
      const lh = [...new Set(h.match(/https:\/\/lh3\.googleusercontent\.com\/[\w\-=\/]+/g) || [])];
      g = `og=${pageImage(h, p.url).slice(0, 80)} lh3=${lh.length} ${lh.slice(0, 2).join(' ').slice(0, 160)}`;
    } catch (e) { g = 'erro ' + e.message; }
  }
  console.log(k, u.slice(0, 70), '| google:', g);
}
