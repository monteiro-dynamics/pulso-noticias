// Diagnóstico temporário: mostra o que o Google devolve ao decodificar um link.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const rss = await (await fetch('https://news.google.com/rss?hl=pt-BR&gl=BR&ceid=BR:pt-419', { headers: { 'user-agent': UA } })).text();
const links = [...rss.matchAll(/<link>(https:\/\/news\.google\.com\/[^<]+)<\/link>/g)].map(m => m[1]).slice(0, 2);
console.log('links', links);
for (const l of links) {
  const id = new URL(l).pathname.split('/').pop();
  for (const u of [`https://news.google.com/rss/articles/${id}`, `https://news.google.com/articles/${id}`]) {
    const r = await fetch(u, { headers: { 'user-agent': UA, 'accept-language': 'pt-BR' }, redirect: 'follow' });
    const h = await r.text();
    console.log('GET', u.slice(0, 60), r.status, r.url.slice(0, 100), h.length);
    console.log('  sg?', /data-n-a-sg/.test(h), 'ts?', /data-n-a-ts/.test(h), 'consent?', /consent/.test(r.url));
    const i = h.indexOf('data-n-a-sg'); console.log('  ', i >= 0 ? h.slice(i - 200, i + 200) : h.slice(0, 600).replace(/\s+/g, ' '));
    const sg = h.match(/data-n-a-sg="([^"]+)"/), ts = h.match(/data-n-a-ts="([^"]+)"/);
    if (sg && ts) {
      const req = [['Fbv4je', JSON.stringify(['garturlreq', [['X', 'X', ['X', 'X'], null, null, 1, 1, 'US:en', null, 1, null, null, null, null, null, 0, 1], 'X', 'X', 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, +ts[1], sg[1]]), null, '1']];
      const b = await fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute', { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: 'f.req=' + encodeURIComponent(JSON.stringify([req])) });
      console.log('  POST', b.status, (await b.text()).slice(0, 700));
    }
  }
}
