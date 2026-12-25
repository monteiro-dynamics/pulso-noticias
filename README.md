# Pulso Notícias

App de notícias em português, por tema (Brasil, Mundo, Política, Economia, Geopolítica, Saúde, Esporte, Tecnologia, Automóveis, Ciência, Meio ambiente, Cultura) e por período (hoje, semana, mês, ano).

- `scripts/fetch-news.mjs` baixa os feeds RSS do Google Notícias e grava `site/data/<período>.json`.
- `scripts/images.mjs` acha uma foto para cada notícia: usa a do feed, se houver; senão abre a notícia original e procura a foto de capa (`og:image`, `twitter:image`, JSON-LD ou a primeira foto grande da matéria), descartando logotipos e imagens que se repetem em várias notícias. O resultado fica em `site/data/fotos.json` e é reaproveitado, então cada notícia só é consultada uma vez (até 900 novas por execução, as manchetes primeiro; se o Google pedir calma, o script espera e continua).
- No app, as fotos chegam redimensionadas pelo [wsrv.nl](https://wsrv.nl) (miniaturas de ~10 KB), carregam só quando aparecem na tela e não carregam no modo economia de dados. Notícia sem foto mostra um quadro na cor do tema com a inicial do veículo.
- Quando já se sabe o endereço real da notícia, o app abre direto no site do veículo (sem passar pelo redirecionamento do Google). Se o feed de um tema falhar, o tema mantém as notícias da última publicação em vez de ficar vazio.
- O app abre na hora com a última cópia guardada no aparelho e confere as novidades em seguida; se você estiver lendo mais abaixo, aparece o botão "Novas notícias" em vez de a página pular. Depois de abrir, os outros períodos baixam em segundo plano, e tudo (notícias, fontes e as últimas 300 miniaturas) fica disponível sem internet.
- As fontes (Inter e Newsreader, licença SIL Open Font License) ficam em `site/fonts/`, sem depender do Google Fonts.
- `.github/workflows/publicar.yml` roda o script a cada 30 minutos (nos minutos 13 e 43; o GitHub pode atrasar) e publica a pasta `site/` no GitHub Pages.
- `site/` é o app (PWA): pode ser instalado na tela inicial do celular.

Para testar localmente: `node scripts/fetch-news.mjs && npx http-server site`.

Site publicado: https://monteiro-dynamics.github.io/pulso-noticias/
