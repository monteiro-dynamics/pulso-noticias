# Pulso Notícias

App de notícias em português, por tema (Brasil, Mundo, Política, Economia, Geopolítica, Saúde, Esporte, Tecnologia, Automóveis, Ciência, Meio ambiente, Cultura) e por período (hoje, semana, mês, ano).

- `scripts/fetch-news.mjs` baixa os feeds RSS do Google Notícias e grava `site/data/<período>.json`.
- `.github/workflows/publicar.yml` roda o script a cada 30 minutos e publica a pasta `site/` no GitHub Pages.
- `site/` é o app (PWA): pode ser instalado na tela inicial do celular.

Para testar localmente: `node scripts/fetch-news.mjs && npx http-server site`.

Site publicado: https://monteiro-dynamics.github.io/pulso-noticias/
