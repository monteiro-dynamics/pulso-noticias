// Diagnóstico temporário: resolve algumas notícias reais e mostra o resultado.
import { parse } from './fetch-news.mjs';
import { makeResolver } from './images.mjs';
const rss = await (await fetch('https://news.google.com/rss?hl=pt-BR&gl=BR&ceid=BR:pt-419')).text();
const links = parse(rss).slice(0, 12).map(x => x.l);
const t = Date.now();
const res = await makeResolver().resolve(links);
for (const [l, v] of Object.entries(res)) console.log(v.u ? v.u.slice(0, 80) : '(sem endereço)', '->', v.i || '(sem imagem)');
console.log('achadas', Object.values(res).filter(v => v.i).length, 'de', links.length, 'em', Date.now() - t, 'ms');
