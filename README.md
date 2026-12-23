# NossoCAR

Consulta aberta, automática e verificável dos dados públicos do Cadastro Ambiental Rural.
Protótipo para o InovaCAR (Edital Enap nº 299/2026), Desafio 3.

> **O país inteiro está no ar: [nossocar.github.io/nossocar](https://nossocar.github.io/nossocar/).** 8.606.908 imóveis dos 26 estados e do Distrito Federal,
> em 5.564 municípios, lidos do Sicar em 22/12/2026, conferidos, carimbados e publicados no mesmo dia.
> Santa Catarina tem três datas (02/08, 17/12 e 22/12/2026) e já mostra o que mudou. Os outros estados ganham a película na próxima leitura.
> O Sicar respondeu a um computador no Brasil (10 mil imóveis em cerca de 3 segundos) e não respondeu às máquinas do GitHub, fora do país.
> Por isso a leitura é feita por um coletor.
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
   indígena, unidade de conservação, quilombo, embargo e, a partir de 04/01/2027, desmatamento depois de julho de 2019. O INPE publica essa última
   lista para imóveis acima de 15 módulos fiscais. Aqui a mesma conta é feita para todos os tamanhos, porque os médios entram em julho de 2027
   e os pequenos em janeiro de 2028. No país, 398.109 imóveis passam do limite: 33.221 acima de 15 módulos,
   61.499 de 4 a 15, 294.308 até 4 e 9.081 em assentamentos e comunidades. A lista oficial serve de prova: nos imóveis acima de 15 módulos,
   97,6% dos resultados coincidem (32.427 iguais, 196 só no INPE, 594 só aqui). As divergências estão em `credito.json`, em cada estado.
   **Vai além do Sicar.** Mede também a lista de embargos do Ibama (52 mil termos vigentes com desenho, lida toda semana sem nenhum nome ou CPF)
   e as florestas públicas sem destinação, do Serviço Florestal. Com isso cobre sete dos oito impedimentos da regra; o oitavo, a lista de
   trabalho escravo, é por pessoa.
   **Mostra onde.** A ficha abre o imóvel sobre a foto de satélite de 2018 e a de 2025, com os polígonos do INPE por cima, e lista
   tudo o que foi conferido, inclusive o que deu "não".
3. **Comprovante com QR.** O produtor leva uma folha; quem recebe aponta o celular e descobre se ela bate com a base.
4. **Carteira confidencial.** Um banco ou órgão acompanha a lista de imóveis que lhe interessa sem enviar a lista a ninguém.
5. **Amostra que ninguém escolhe.** O sorteio nasce da impressão digital da publicação. Qualquer pessoa refaz e chega à mesma lista.
6. **Mapa em três dimensões.** Cada imóvel é um bloco, e a altura mostra há quantos anos ele espera por análise. O mapa do painel não usa biblioteca externa; o globo da entrada usa a three.js.
7. **Responde sem baixar a base.** Pergunta em linguagem comum, mapa, lista e ficha, lendo só os arquivos necessários.
8. **Mostra o que mudou e onde a fila parou.** Cada publicação é comparada com a anterior, imóvel por imóvel.
9. **Prova que o dado não foi alterado, e também que um código não existe na base.** Qualquer pessoa confere no próprio aparelho.
   Uma autoridade externa carimba a hora de cada publicação.
10. **Trabalha sozinho.** A cada leitura confere, compara, publica, carimba e assina, sem ninguém tocar. Se algo parece errado, não publica e avisa.

## Ver funcionando (sem instalar nada além do Python 3.11+)

```bash
python -m simulador.demo                 # oito semanas simuladas, com uma falha e uma leitura truncada
cp -r web/* publico/ && python -m http.server -d publico 8000    # abra http://localhost:8000
```

No painel, **Ver demonstração** percorre o sistema sozinho em cerca de um minuto e meio, com pausa. Serve para apresentar ou gravar.
Depois da primeira visita, o site abre sem internet com a última publicação vista. Sem placa 3D, a busca funciona do mesmo jeito.

## O país inteiro, sem servidor e sem computador ligado

A hospedagem gratuita aceita 1 GB por site, então o Brasil fica em seis repositórios da organização `nossocar`:

| Repositório | O que guarda | Quando roda |
|---|---|---|
| `nossocar` | código, regras, página e o Vigia diário | a cada mudança |
| `dados-norte`, `dados-nordeste`, `dados-centro-oeste`, `dados-sudeste`, `dados-sul` | a base de cada estado, o diário e o site de dados | um dia da semana por região, um estado por vez |

Os cinco de dados só chamam `.github/workflows/regiao.yml`, então a regra é uma só. A versão completa de cada publicação fica guardada como
arquivo de uma *release*, com as seis mais novas por estado, e o diário também entra no histórico do Git.

Para montar uma cópia: crie os seis repositórios públicos, ponha em cada um de dados o conteúdo de `regioes/`, escolha
**GitHub Actions** em *Settings > Pages* e rode **Atualizar** uma vez. Trocar `nossocar` pelo nome da sua organização nos arquivos de `.github/workflows` basta.

Um estado só, no seu computador: `python -m nossocar atualizar --uf PR`.

### O coletor

```bash
python -m nossocar ler                   # o país inteiro, de um computador no Brasil; se cair, continua de onde parou
python -m nossocar ler PR SC --enviar    # lê, entrega ao repositório da região e pede a publicação (precisa do gh conectado)
```

Cada resposta do Sicar é guardada como veio, com a impressão digital dela na primeira linha do arquivo. A nuvem recusa a leitura se
alguma resposta tiver sido trocada ou se o total for diferente do anunciado.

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

| | Hoje, no protótipo | Operação sem computador de ninguém |
|---|---|---|
| Processar, assinar e publicar | US$ 0, repositórios públicos no GitHub | US$ 0, igual |
| Ler o Sicar de dentro do Brasil | um computador, cerca de duas horas por leitura completa | máquina pequena em São Paulo, US$ 5 a 12 por mês |
| Guardar e entregar os dados | US$ 0, GitHub Pages | US$ 0 até 10 GB no Cloudflare R2; depois US$ 0,015 por GB ao mês, sem cobrar tráfego |

O país ocupa cerca de 2 GB publicados. A máquina precisa de pouca memória: o maior pico medido foi de 165 MB para um estado de 436 mil imóveis.
Preços consultados em 22/12/2026: [Lightsail](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-bundles.html) e
[R2](https://developers.cloudflare.com/r2/pricing/). Se a base oficial passar a oferecer só as mudanças, a leitura cai para minutos.

## Limites conhecidos

- **Acesso ao Sicar.** Em 22/12/2026 o serviço respondeu do Brasil e não respondeu às máquinas do GitHub, em duas tentativas. Outra equipe relata
  que isso varia de um dia para o outro. Hoje um computador no país roda o coletor, e a nuvem faz o
  resto. Com uma máquina hospedada no Brasil, a variável `EXECUTOR` liga a leitura automática sem computador de ninguém.
- **Autorização.** Uma leitura semanal completa deve ser combinada com quem opera o Sicar. O ideal é receber só as mudanças.
- **Reserva Legal e APP ainda não entram.** A consulta pública do CAR também oferece esses desenhos. O NossoCAR lê dela só os cruzamentos.
- **Crédito rural mostra fatos, não decide.** Cada item tem exceções. Ficam de fora a lista de trabalho escravo, que é por pessoa, e o cadastro de
  florestas públicas. Na Amazônia, 2026 cobre só as áreas prioritárias que o
  INPE já publicou. Acima de 15 módulos, a lista oficial prevalece.
- **Tamanho.** O GitHub Pages aceita até 1 GB por site e cerca de 100 GB de tráfego por mês. Por isso o país fica dividido
  em cinco sites de dados. Uso oficial com muito acesso pede armazenamento de objetos com CDN; os arquivos são os mesmos.
- **Sobreposição (R7) é estimada.** Usa até 25 pontos dentro do imóvel e alerta quando metade ou mais cai em outros imóveis
  particulares. No município real testado, 42% dos imóveis ficaram nessa condição: é um retrato da base, não uma acusação.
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
- **O que a prova garante.** Que o registro é igual ao que foi publicado naquela data. Não garante que o cadastro original esteja certo.

Detalhes em [docs/ARQUITETURA.md](docs/ARQUITETURA.md). Licença MIT.
