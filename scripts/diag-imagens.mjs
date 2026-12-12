// Diagnóstico temporário: refaz notícias publicadas sem foto e mostra o motivo de cada falha.
import { makeResolver, pageImage } from './images.mjs';
const site = 'https://monteiro-dynamics.github.io/pulso-noticias/data/';
const cache = await (await fetch(site + 'fotos.json')).json();
const d = await (await fetch(site + '1d.json')).json();
const all = [...(d.top || []), ...Object.values(d.topics).flat()];
const sem = [...new Set(all.filter(x => !x.i).map(x => x.l))];
console.log('1d: total', all.length, 'sem foto', sem.length, '| cache', Object.keys(cache).length, 'falhas no cache', Object.values(cache).filter(v => !v.i).length);
// imagens repetidas (possível logotipo)
const cnt = {}; for (const v of Object.values(cache)) if (v.i) cnt[v.i] = (cnt[v.i] || 0) + 1;
console.log('repetidas:', Object.entries(cnt).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 15));
const src = {}; for (const x of all) if (!x.i) src[x.s] = (src[x.s] || 0) + 1;
console.log('fontes sem foto:', Object.entries(src).sort((a, b) => b[1] - a[1]).slice(0, 20));
const r = makeResolver({ trace: (k, u) => console.log('  ', k, String(u).slice(0, 110)) });
const res = await r.resolve(sem.slice(0, 40));
console.log('refeitas', Object.keys(res).length, 'achadas agora', Object.values(res).filter(v => v.i).length, JSON.stringify(r.why));
// Para as páginas sem foto, olhar o que existe no HTML
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
for (const v of Object.values(res).filter(v => v.u && !v.i).slice(0, 8)) {
  try {
    const p = await fetch(v.u, { headers: { 'user-agent': UA } }); const h = await p.text();
    console.log('PÁGINA', p.status, v.u.slice(0, 90), 'len', h.length, 'og', /og:image/.test(h), 'ld', /"image"/.test(h), 'imgs', (h.match(/<img\b/gi) || []).length, 'title', (h.match(/<title>([^<]{0,60})/) || [])[1]);
  } catch (e) { console.log('PÁGINA erro', v.u, e.message); }
}
