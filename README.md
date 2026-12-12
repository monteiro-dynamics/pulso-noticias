# Pulso Notícias

App de notícias em português, por tema (Brasil, Mundo, Política, Economia, Geopolítica, Saúde, Esporte, Tecnologia, Automóveis, Ciência, Meio ambiente, Cultura) e por período (hoje, semana, mês, ano).

- `scripts/fetch-news.mjs` baixa os feeds RSS do Google Notícias e grava `site/data/<período>.json`.
- `scripts/images.mjs` acha uma foto para cada notícia: usa a do feed, se houver; senão abre a notícia original e procura a foto de capa (`og:image`, `twitter:image`, JSON-LD ou a primeira foto grande da matéria), descartando logotipos e imagens que se repetem em várias notícias. O resultado fica em `site/data/fotos.json` e é reaproveitado, então cada notícia só é consultada uma vez (até 900 novas por execução, as manchetes primeiro; se o Google pedir calma, o script espera e continua).
- No app, as fotos chegam redimensionadas pelo [wsrv.nl](https://wsrv.nl) (miniaturas de ~10 KB), carregam só quando aparecem na tela e não carregam no modo economia de dados. Notícia sem foto mostra um quadro na cor do tema com a inicial do veículo.
- `.github/workflows/publicar.yml` roda o script a cada 30 minutos e publica a pasta `site/` no GitHub Pages.
- `site/` é o app (PWA): pode ser instalado na tela inicial do celular.

Para testar localmente: `node scripts/fetch-news.mjs && npx http-server site`.

Site publicado: https://monteiro-dynamics.github.io/pulso-noticias/
