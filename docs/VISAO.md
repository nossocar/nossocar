# NossoCAR

Consulta aberta, automática e verificável dos dados públicos do Cadastro Ambiental Rural.

> **O país inteiro está no ar: [nossocar.github.io/nossocar](https://nossocar.github.io/nossocar/).** 8,6 milhões de imóveis dos 26 estados e do Distrito Federal,
> em 5.564 municípios, conferidos, carimbados e publicados.
> **Atualiza sozinho, todo dia.** Uma função pequena em São Paulo pergunta ao Sicar só o que mudou; o GitHub confere, compara e publica. Nenhum computador fica ligado.
> Na primeira rodada, em 23/12/2026, os 27 estados foram lidos em menos de 5 minutos: cerca de 28 mil imóveis e 10 MB, no lugar de 8,6 milhões e 2,5 GB, os dois compactados.
> Santa Catarina tem quatro datas (02/08, 17/12, 22/12 e 23/12/2026). Os outros estados começam a película em 22/12/2026.
> `python -m simulador.demo` gera uma demonstração separada, com imóveis inventados.

## Duas portas

**A entrada** (`web/index.html`) faz uma pergunta: *este imóvel rural tem problema?* Quem chega cola um código, escreve um município ou um estado,
ou cola uma lista inteira. O mapa mostra o Brasil à noite, com uma luz em cada lugar onde há embargo do Ibama que o Sicar ainda não marca
(29.487 imóveis em 23/12/2026), e desce até o lugar. A resposta vem em palavras comuns: o que foi achado, o que isso muda e quem precisa agir.

| O que se escreve | O que aparece |
|---|---|
| Um código do CAR | O imóvel sobre a foto de satélite, antes e depois, com o embargo e a derrubada desenhados |
| Um município | Todos os imóveis dele de uma vez, cada um na cor do que foi achado, com filtro e lista em CSV |
| Um estado | A situação de cada município, lado a lado |
| Uma lista de códigos | A situação de todos ao mesmo tempo. A lista não sai do aparelho |

**O painel** (`web/painel.html`) tem todas as funções: mapa 3D com filtros, crédito rural, carteira, amostra, mudanças e auditoria.
Os endereços antigos e os comprovantes com QR já impressos continuam abrindo. A versão anterior do site está na branch `versao-anterior`.

## O que ele faz

1. **Película do imóvel.** Guarda cada versão do contorno e mostra a terra que saiu ou entrou, com a área e as datas.
   Em Santa Catarina, entre 02/08 e 17/12/2026, 14.371 imóveis mudaram de contorno e 84.389 ha ficaram de fora.
   Em 14.361 deles (99,9%), o arquivo oficial registra retificação depois de 1º de agosto.
   **Cruza com o satélite.** O INPE mede o desmatamento (PRODES). Em 929 imóveis catarinenses, 2.137 ha da terra que saiu têm desmatamento
   registrado depois de julho de 2008. É uma ordem para conferir, não uma acusação: na soma do estado, a proporção (2,5% da terra que
   saiu) é parecida com a do território em geral, então os números não mostram intenção.
2. **Crédito rural.** Diz o que o banco vai olhar em cada imóvel, item por item do Manual de Crédito Rural (MCR 2-9): cadastro suspenso, terra
   indígena, unidade de conservação, quilombo, embargo e, a partir de 06/04/2027, desmatamento depois de julho de 2019. O INPE publica essa última
   lista para imóveis acima de 15 módulos fiscais. Aqui a mesma conta é feita para todos os tamanhos, porque os médios entram em julho de 2027
   e os pequenos em janeiro de 2028. No país, 398.109 imóveis passam do limite: 33.221 acima de 15 módulos,
   61.499 de 4 a 15, 294.308 até 4 e 9.081 em assentamentos e comunidades. A lista oficial serve de prova: nos imóveis acima de 15 módulos,
   97,6% dos resultados coincidem com a lista de 21/12/2026 (32.381 iguais, 193 só no INPE, 612 só aqui). O INPE trocou a lista
   em 25/12, com 1.512 imóveis a menos, e a coincidência com ela é de 95,5%. As divergências estão em `credito.json`, em cada estado.
   **Vai além do Sicar.** Mede também a lista de embargos do Ibama (52 mil termos vigentes com desenho, lida toda semana sem nenhum nome ou CPF)
   e as florestas públicas sem destinação, do Serviço Florestal. Com isso cobre sete dos oito impedimentos da regra; o oitavo, a lista de
   trabalho escravo, é por pessoa.
   **Mostra onde.** A ficha abre o imóvel sobre a foto de satélite de 2018 e a de 2025, com os polígonos do INPE por cima, e lista
   tudo o que foi conferido, inclusive o que deu "não".
3. **Comprovante com QR.** O produtor leva uma folha; quem recebe aponta o celular e descobre se ela bate com a base.
4. **Carteira confidencial.** Um banco ou órgão acompanha a lista de imóveis que lhe interessa sem enviar a lista a ninguém.
5. **Amostra que ninguém escolhe.** O sorteio nasce da impressão digital da publicação. Qualquer pessoa refaz e chega à mesma lista.
6. **Mapa em três dimensões.** Cada imóvel é um bloco, e a altura mostra há quantos anos ele espera por análise. O mapa do painel não usa biblioteca externa; o globo da entrada usa a three.js.
7. **Responde sem baixar a base.** Pergunta em linguagem comum, código do CAR, município, lista, coordenada em qualquer escrita, link do
   Google Maps ou a localização do aparelho. O ponto é conferido no contorno completo de cada imóvel, e a localização não sai do aparelho.
   O que está na tela vira GeoPackage, Shapefile, KML, GeoJSON ou planilha, montado no próprio aparelho e só com o que foi filtrado.
   **API de leitura**, sem cadastro nem chave: um imóvel, um ponto ou um município com filtros. Ver `web/dados.html`.
8. **O diário do CAR.** Todo dia, em cada estado e no país: o que entrou, saiu, mudou de situação, andou na análise ou teve o contorno refeito.
   E o que havia na terra que ficou de fora do contorno novo: embargo do Ibama ou derrubada vista pelo INPE. Em 23/12/2026, 473 contornos foram refeitos
   e 64 deixaram terra assim de fora, somando 230 hectares embargados. A página mostra o antes e o agora de cada caso, e a ficha do imóvel desenha
   o contorno antigo tracejado sobre a foto. É uma lista do que conferir: um contorno pode encolher por venda, divisão ou correção.
   Ver `nossocar/novidades.py` e `web/diario.html`.
   **Mostra onde a fila parou** e junta os municípios de perfil parecido, em cada estado.
9. **Prova que o dado não foi alterado, e também que um código não existe na base.** Qualquer pessoa confere no próprio aparelho.
   Uma autoridade externa carimba a hora de cada publicação.
10. **Cobre o que o Sicar ainda não calculou.** O governo recarrega os cruzamentos com terra indígena, unidade de conservação e quilombo de
   tempos em tempos (a última carga é de 17/12/2026). O imóvel que entrou ou mudou depois disso é medido aqui, no contorno de hoje e com os mesmos mapas,
   com o nome da área: 49.684 imóveis em 23/12/2026. A mesma conta, feita também em quem o Sicar já cruzou, serve de prova: em unidade de conservação
   coincide em 560.241 imóveis e só 14 aparecem no Sicar e não aqui; em terra indígena, 13.965 e 30.
   **Acha o que ficou para trás.** Em 9.071 imóveis há unidade de conservação no mapa oficial e o Sicar mostra zero; em 142, terra indígena.
   Em território quilombola são 9.886, com o mapa do IBGE, que não é o mesmo que o Sicar usa.
   Também diz quanto de beira de rio, nascente ou vereda o imóvel precisa recuperar (APP a recompor), pelo cálculo do próprio Sicar: 1,86 milhão de imóveis
   e 3,38 milhões de hectares, sem a Bahia, onde o Sicar quase não fez essa conta.
11. **Reserva legal e APP em qualquer imóvel do país.** Quem abre um imóvel vê a reserva legal e as áreas de preservação permanente sobre a foto de satélite, com a área e o tipo
   (rio, nascente, vereda, encosta), e baixa os desenhos. No município, um botão mostra as de todos os vizinhos quando se chega perto.
   Baixar o país inteiro levaria semanas, então nada é carregado antes da hora: de perto vem só a imagem do pedaço que está na tela, direto do Sicar; ao abrir um imóvel, o
   desenho completo, que o Sicar entrega em cerca de um décimo de segundo. O que foi pedido fica guardado, sem dizer por quem, e toda noite uma rotina acrescenta mais alguns milhares de
   imóveis ao [acervo](https://github.com/nossocar/dados-ambientais), começando por quem tem embargo.
12. **Mostra o que já faz e se confere na hora.** A página "O que já funciona" traz quinze necessidades de quem usa o CAR, a situação de cada uma, o que falta e
   um botão que refaz cinco conferências no aparelho de quem abriu.
   **Mostra se está funcionando.** Uma página pública traz, por estado e por dia, o que foi lido e publicado, inclusive os dias que falharam.
13. **Trabalha sozinho.** Um relógio no banco de dados em São Paulo dá a hora de cada rotina, porque o agendamento do GitHub atrasa. Lê todo dia só o que mudou e, uma vez por semana, compara o estado inteiro com a nossa cópia. A cada leitura confere, compara, publica, carimba e assina, sem ninguém tocar. Se algo parece errado, não publica e avisa.

## Ver funcionando (sem instalar nada além do Python 3.11+)

```bash
python -m simulador.demo                 # oito semanas simuladas, com uma falha e uma leitura truncada
cp -r web/* publico/ && python -m http.server -d publico 8000    # abra http://localhost:8000
```

No painel, **Ver demonstração** percorre o sistema sozinho em cerca de um minuto e meio, com pausa. Serve para apresentar ou gravar.
Depois da primeira visita, o site abre sem internet com a última publicação vista. Sem placa 3D, a busca funciona do mesmo jeito.

## O país inteiro, sem servidor e sem computador ligado

A hospedagem gratuita aceita 1 GB por site, então o Brasil fica em sete repositórios da organização `nossocar`:

| Repositório | O que guarda | Quando roda |
|---|---|---|
| `nossocar` | código, regras, página, a leitura do Sicar (ramo `mudancas`) e o Vigia | todo dia |
| `dados-norte`, `dados-nordeste` (sem a Bahia), `dados-bahia`, `dados-centro-oeste`, `dados-sudeste`, `dados-sul` | a base de cada estado, o diário e o site de dados | todo dia, quando há leitura nova; um estado por vez |

A Bahia tem repositório próprio porque sozinha ocupa mais que o Centro-Oeste inteiro. Os seis de dados só chamam `.github/workflows/regiao.yml`, então a regra é uma só. A versão completa de cada publicação fica guardada como
arquivo de uma *release*, com as seis mais novas por estado, e o diário também entra no histórico do Git.

Para montar uma cópia: crie os sete repositórios públicos, ponha em cada um de dados o conteúdo de `regioes/`, escolha
**GitHub Actions** em *Settings > Pages* e rode **Atualizar** uma vez. Trocar `nossocar` pelo nome da sua organização nos arquivos de `.github/workflows` basta.

Um estado só, no seu computador: `python -m nossocar atualizar --uf PR`.

### A leitura do Sicar

| | O que pede | Quando |
|---|---|---|
| Leitura do dia | os imóveis com data de atualização desde a última leitura. Em 12 estados o Sicar não informa essa data, e vale a de criação, que muda quando o contorno é refeito | todo dia, o país inteiro |
| Repasso | a lista do estado, sem desenhos, comparada imóvel por imóvel com a nossa cópia. Acha o que a data não avisa: situação trocada, imóvel que saiu da base. A página [funcionamento](https://nossocar.github.io/nossocar/funcionamento.html#demora) mostra a última de cada região e quantos imóveis estavam diferentes | uma região por dia, de segunda a sábado. Se o Sicar estiver fora do ar no dia dela, a vez volta sozinha quando a última conferência faz nove dias |
| Leitura completa | tudo, com desenhos | só para começar, ou para refazer a base |

O Sicar atende máquinas no Brasil e não respondeu às do GitHub, fora do país. Por isso quem pergunta é o **leitor** (pasta `leitor/`), uma função no Supabase, em São Paulo.
Ele só sabe fazer quatro pedidos, um por vez e com pausa, sempre identificado como NossoCAR. Só atende a rotina deste repositório, provada pela assinatura
do próprio GitHub: não há senha guardada. Anota cada consulta num diário, para por 24 horas se o Sicar recusar e tem um teto de consumo por mês.
O que está no ar é o código deste repositório, preso a um commit.

```bash
python -m nossocar ler                   # leitura completa, de um computador no Brasil; se cair, continua de onde parou
python -m nossocar ler PR SC --enviar    # lê, entrega ao repositório da região e pede a publicação (precisa do gh conectado)
gh workflow run leitura.yml -f repasso=sul       # repasso de uma região fora do dia dela
```

Cada resposta do Sicar é guardada como veio, com a impressão digital dela na primeira linha do arquivo. A nuvem recusa a leitura se
alguma resposta tiver sido trocada ou se o total for diferente do anunciado. O repasso só vale se a conta fechar: o que tínhamos, mais o que entrou, menos o que saiu, tem de dar
o que o Sicar mostrou.

Sem acesso automático à fonte, baixe em consulta.car.gov.br/geoservices o tema "Perímetros dos Imóveis" (GPKG) e rode
`python -m nossocar atualizar --arquivo SC_AREA_IMOVEL.gpkg --data 2026-12-17`. O resto do ciclo é igual.
Também lê shapefile compactado e CSV com o desenho em WKB (base64), como o da Base dos Dados. `--municipios` faz um recorte.

Hospedagem com limite de arquivos: `python -m nossocar empacotar DESTINO` junta site e dados. Santa Catarina passa de 7.823 arquivos para 322.

## Carteira e amostra pela linha de comando

```bash
python -m nossocar carteira clientes.csv --origem https://nossocar.github.io/dados-sul/sc --desde 5 --saida relatorio.json
python -m nossocar amostra --municipio 4209300 --situacao PE --confianca 95 --margem 0.05
```

`carteira` termina com código 3 quando há novidade, para o sistema que a chamou decidir o que fazer.

## Crédito rural pela linha de comando

```bash
python -m nossocar prodes SC SC.gz       # desmatamento medido pelo INPE
python -m nossocar credito publico --prodes SC.gz --temas temas-sicar.gz --lista mcr-inpe.csv.gz
```

O método é o da nota técnica do INPE: polígonos do PRODES com imagem depois de 31/07/2019 dentro do contorno, sem os que só encostam numa faixa
de 60 m na borda, com o limite de cada bioma (6,25 ha na Amazônia, 5 ha no Cerrado e no Pantanal, 2 ha nos outros). As fontes ficam no ramo
`prodes` deste repositório: o PRODES, a vegetação não florestal da Amazônia, a lista oficial como veio e os cruzamentos que o Sicar calcula, com a impressão digital de cada resposta.

## Conferir por conta própria

```bash
python -m nossocar verificar https://nossocar.github.io/dados-sul/sc   # refaz todos os hashes, raízes e o diário
python -m nossocar comprovante comprovante.json            # confere um comprovante copiado do site, sem internet
gh attestation verify diario.txt -R nossocar/dados-sul     # assinatura da execução
openssl ts -reply -in 000002.tsr -text                     # carimbo de tempo da autoridade externa (RFC 3161)
python -m nossocar exportar 4209102 --formato geojson > joinville.geojson   # abre no QGIS
```

## Testes

```bash
pip install pytest && python -m simulador.demo && python -m pytest -q && node --test testes/web.test.cjs
node --experimental-strip-types leitor/prova.mjs && node --experimental-strip-types leitor/prova_leitor.mjs     # o leitor, contra um Sicar de mentira
python -m simulador.escala     # mede com um estado inteiro (cerca de 7 minutos)
```

## Desempenho medido

398.903 imóveis simulados, 295 municípios, 66 vértices por imóvel em média, computador com 2 núcleos.
Dados brutos em `docs/desempenho-bruto.json`.

| Medida | Resultado |
|---|---|
| Comparar o estado inteiro com a versão anterior e publicar | 148 s, média de três medições (137 a 156 s) |
| Refazer a auditoria completa | 4 s |
| Abrir o site (dados) | 32 KB |
| Desenhar o mapa 3D do estado | 654 KB, depois que a busca já responde |
| Listar todos os imóveis de um município típico | 40 KB |
| Ver um imóvel com desenho e prova | 62 KB |
| Baixar a base inteira em GeoJSON compactado, para comparar | 226 MB |
| Tamanho do site | 241 MB em 7.062 arquivos |

No site do país os arquivos de cada município viajam juntos e comprimidos: ver um imóvel baixa 230 KB na mediana de Santa Catarina, contra 250 MB do
arquivo oficial do estado. Não inclui a leitura do servidor oficial: cerca de 45 páginas de 10 mil imóveis para Santa Catarina, com 1,5 segundo de pausa entre elas.

## Quanto custa manter o país inteiro

Hoje, nada: as rotinas rodam em repositórios públicos do GitHub, os arquivos ficam no GitHub Pages e a leitura do Sicar cabe no plano gratuito do Supabase.
Isso serve para um piloto. O GitHub Pages pede até cerca de 100 GB de tráfego por mês e não é feito para serviço comercial, então com mais gente a conta muda:

| Visitas por mês | Custo estimado por mês | O que paga |
|---|---|---|
| Até 50 mil | US$ 0 | Os planos gratuitos |
| 100 mil | US$ 25 | Supabase Pro, com backup e sem pausa. Os arquivos passam para o Cloudflare R2 e ainda cabem na parte gratuita |
| 1 milhão | US$ 36 | O mesmo, mais as leituras do R2 |
| 10 milhões | US$ 166 | O mesmo |

**Como a conta foi feita.** Cada visita baixa 1,5 MB em 40 pedidos: a primeira página (870 KB) e três imóveis (230 KB cada). O R2 cobra US$ 0,0185 por GB guardado ao mês
depois dos primeiros 10 GB, cobra por milhão de leituras e não cobra tráfego. É uma estimativa, sem teste de carga. Ficam de fora o domínio, uma foto de satélite com licença
comercial, impostos e o trabalho das pessoas.

O país ocupa cerca de 2 GB publicados. A máquina precisa de pouca memória: o maior pico medido foi de 165 MB para um estado de 436 mil imóveis.
Preços consultados em 23/12/2026: [R2](https://developers.cloudflare.com/r2/pricing/) e [Supabase](https://supabase.com/pricing).

## Limites conhecidos

- **Acesso ao Sicar.** Em 22/12/2026 o serviço não respondeu às máquinas do GitHub; em 23/12/2026 respondeu a São Paulo em milésimos de segundo. O motivo não é
  conhecido. Se um dia ele recusar o leitor, a rotina para, avisa, e a leitura volta a ser feita com `python -m nossocar ler`, de um computador no país.
- **A data não avisa tudo.** Em Santa Catarina, entre agosto e dezembro de 2026, a data de criação acusou todos os imóveis novos, quase todos os contornos refeitos e 96% das
  mudanças de análise, mas só 11% das trocas de situação. Essas esperam o repasso, até uma semana.
- **Autorização.** O ideal é que quem opera o Sicar conheça e aprove a rotina, ou entregue só as mudanças.
- **Reserva legal e APP são o que o dono declarou e o Sicar calculou.** Não provam que a mata está lá. Aparecem em qualquer imóvel que a Consulta Pública já mostra, mas o
  acervo próprio, para baixar tudo de uma vez, ainda está crescendo. Um cadastro mais novo que a última recarga da Consulta Pública fica sem esses desenhos até a próxima.
  Quando há mais de um tipo de APP, a área total é medida nos pontos da tela, com erro de cerca de 1%, porque o Sicar soma os tipos em separado e eles se cobrem.
- **Crédito rural mostra fatos, não decide.** Cada item tem exceções. Ficam de fora a lista de trabalho escravo, que é por pessoa, e os
  embargos que o Ibama registrou sem dizer onde. Quando há só um ponto, sem a área, a ficha avisa e manda conferir. O embargo aparece também no cadastro cancelado, porque ele é
  da terra. Na Amazônia, 2026 cobre só as áreas prioritárias que o
  INPE já publicou. Acima de 15 módulos, a lista oficial prevalece.
- **Tamanho.** O GitHub Pages aceita até 1 GB por site e cerca de 100 GB de tráfego por mês. Por isso o país fica dividido
  em cinco sites de dados. Uso oficial com muito acesso pede armazenamento de objetos com CDN; os arquivos são os mesmos.
- **Sobreposição (R7).** Mede, em faixas de uns 12 m, quanto do imóvel cai em outros imóveis particulares ativos, também nos registrados no
  município ao lado, e alerta a partir da metade. Não compara com outro estado e não conta assentamento nem território tradicional.
  É um retrato da base, não uma acusação.
- **O que a carteira esconde.** O servidor não recebe códigos, só pedidos de blocos com dezenas de imóveis. Ele ainda sabe quais
  municípios e blocos foram pedidos. Para esconder até isso, baixe todos os blocos.
- **Contorno que muda não é irregularidade.** Pode ser venda, divisão ou correção. O histórico começa na primeira publicação guardada.
- **O QR confere com a base atual.** Se o cadastro mudou depois, ele avisa; para provar a versão antiga é preciso a prova completa (JSON).
- **O que a prova de ausência diz.** Que o código não estava naquela publicação. Não diz por quê, nem que ele nunca existiu.
- **Tempo de fila é aproximado.** A base pública não informa a entrada em cada etapa. No arquivo oficial, a data de criação de um
  cadastro retificado é a da última retificação. A do primeiro envio só aparece quando uma versão guardada a trouxe (147.665 casos em SC).
- **A etapa é a da base nacional.** A Bahia usa cadastro próprio, o CEFIR, e aparece quase inteira na fila. A análise feita no estado pode
  estar mais adiantada do que o Sicar mostra. O mesmo pode valer para outros estados com sistema próprio.
- **O código guarda o primeiro cadastro.** Em 29 imóveis o código é de um estado e o registro está na base do vizinho. A busca nacional leva ao lugar certo.
- **Cancelados.** O serviço ao vivo traz os cadastros cancelados; o arquivo do portal, não. Um cancelado que reaparece quando a fonte muda
  não é contado como cadastro novo. Os 2.835 que existiam em agosto e não vieram no arquivo de dezembro aparecem como "Cancelado, fora da base".
  Em dezembro de 2026 o arquivo oficial mudou de formato e de regra. Conferimos em Goiás, em 24/12: a nossa leitura já segue a regra nova
  (242.092 ativos e 1.400 pendentes) e ainda traz 2.920 cancelados que o arquivo não tem.
- **O que a prova garante.** Que o registro é igual ao que foi publicado naquela data. Não garante que o cadastro original esteja certo.

Detalhes em [docs/ARQUITETURA.md](ARQUITETURA.md). Licença AGPL-3.0.
