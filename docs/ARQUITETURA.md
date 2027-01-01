# Arquitetura

```
Sicar (WFS público)
   |  só o que mudou, um pedido por vez, com pausa
   v
Leitor, uma função em São Paulo: quatro pedidos fixos, diário de consultas, para se houver recusa
   |  responde só à rotina deste repositório, provada pela assinatura do GitHub
   v
Leitura do dia e repasso (leitura.yml): respostas como vieram, com SHA-256 de cada uma, no ramo mudancas
   |
   v
GitHub Actions, um estado por vez
   conferir a leitura -> disjuntor -> regras -> comparar -> cruzar com o INPE -> crédito rural -> dividir -> carimbar -> auditar -> assinar -> publicar
   |                                                                                                    |
   | falhou: grava no diário, abre aviso, mantém a versão anterior                                      v
   +----------------------------------------------------------------->  cinco sites de dados, arquivos estáticos (CDN)
                                                                                                        |
                         Vigia diário confere por fora <------------------------------------------------+---> portal, QGIS, bancos, pesquisadores
```

O que o público acessa são arquivos prontos: o acesso não gera carga no Sicar, e a consulta não depende de um servidor nosso no ar.
A exceção são a reserva legal e as APP, que vêm da Consulta Pública na hora em que alguém olha (ver abaixo). Se essa parte parar, o resto continua igual.
A API (pasta `api/`) é só uma porta a mais para os mesmos arquivos: se ela parar, nada do que está acima muda.
O leitor não atende o público. Se ele parar, o site continua no ar com a última leitura, e a próxima rodada recomeça de onde a anterior parou.

## Por que é auditável

| Pergunta de auditoria | Onde está a resposta |
|---|---|
| Que versão do programa gerou este dado? | `software.codigo` e `software.commit` no manifesto |
| A leitura foi completa? | `fonte.anunciado` contra `fonte.lidos` |
| O que veio da fonte? | `fonte.raiz_dos_lotes`, hash de cada resposta recebida |
| Quem recusou linhas, e por quê? | `quarentena`, contagem por motivo |
| Alguém mexeu num arquivo? | `-arquivos.json`, SHA-256 de cada um |
| Alguém mexeu num registro? | árvore de Merkle: registro, partição, município, publicação |
| Alguém reescreveu o passado? | `diario.txt`: cada linha contém o hash da anterior |
| E se reescreverem o diário inteiro? | assinatura da execução, guardada pelo GitHub fora do repositório |
| E se os donos do repositório combinarem de reescrever tudo? | `carimbos/{linha}.tsr`: uma autoridade externa assinou a hora de cada linha (RFC 3161) |
| E a resposta sobre embargo e derrubada, que vem depois da leitura? | `selos.txt`: um elo por publicação cobre os registros, a conferência com as listas públicas e o diário. A hora de cada elo está em `selos/{n}.tsr` |
| E se alguém com a senha do GitHub refizer tudo? | duas vezes por dia, `testemunha/` guarda os selos novos em um banco à parte, em São Paulo, que não aceita mudar nem apagar. Se um elo antigo aparecer diferente, avisa e não grava |
| E daqui a um ano, sem este site? | o comprovante e o relatório em PDF levam dentro o registro, a conferência do município e o selo: `python -m nossocar comprovante arquivo.pdf` (ou `.html`). Uma base completa por mês fica para sempre na *release* `mensal` de cada região |
| Um código que "não aparece" está mesmo fora da base? | prova de ausência, abaixo |
| O que mudou neste imóvel? | `historico/{ibge}.json` |

Falhas também ficam no diário. Um registro só de acertos não serve para auditoria.

## Só o que mudou

A cópia de um estado é a última leitura completa com as leituras seguintes por cima (`mudancas.FonteAcompanhada`). Cada publicação diz de quais leituras ela é feita
(`fonte.composicao` no manifesto).

- **Sobra de um dia.** Cada leitura pede desde a véspera da anterior. Imóvel repetido não faz diferença: a comparação descarta o que não mudou. No Acre, 11.264 de 11.268 datas novas
  de 23/12/2026 não traziam nenhuma mudança.
- **Repasso.** O GitHub manda ao leitor seis bytes por imóvel, o resumo do que temos. O leitor pede a lista ao Sicar, uma página de 10 mil por vez, e devolve só o que difere.
  Em 23/12/2026, Santa Catarina: 438.620 imóveis conferidos em menos de 5 minutos, 17 MB lidos do Sicar, 3 diferenças que a data não tinha avisado, e o total igual ao anunciado.
- **Segunda chance.** Cada região tem um dia da semana. O estado que perdeu a vez, porque o Sicar estava em manutenção ou a conta não fechou, entra junto com a região do dia
  assim que a última conferência completa faz nove dias, do mais antigo ao mais novo. Com o Sicar em manutenção, o repasso nem é tentado.
- **A história, copiada uma vez só.** `historia.yml` copia os envios anteriores de cada cadastro, que o Sicar publica em uma camada por estado, em ordem de código e continuando de onde
  parou. Depois da cópia, não pergunta mais: cada publicação de um estado guarda em `trocas/` os envios que deixaram de valer naquele dia, e a história cresce deles
  (`nossocar/historia.py`). O objetivo é que abrir o site não gere nenhum pedido ao Sicar.
- **A conta tem de fechar.** Se a soma não bater com o que o Sicar mostrou, ou se imóveis demais sumirem de uma vez, o repasso é jogado fora.
- **Cifra antiga.** O servidor do Sicar só aceita AES256-GCM com troca de chave RSA, que os ambientes novos já não trazem. `leitor/tls.ts` fala essa cifra e confere nome, validade,
  assinatura e autoridade do certificado. Os casos bons e os que têm de falhar estão em `leitor/prova.mjs`.

## O disjuntor

Automação sem freio publica erro rápido. Antes de publicar, o ciclo compara a leitura com a versão no ar e para se:
a base encolher mais de 5%, um município perder mais de 20%, mais de 2% das linhas forem recusadas, ou o total lido
for diferente do anunciado. Também para se mais de 5% dos registros mudarem de situação de uma vez, porque isso costuma ser
troca de regra na fonte. Uma pessoa pode liberar, e o motivo que ela escrever fica no diário. Os limites ficam em `config/nossocar.toml`.

O freio já pegou um caso real: um arquivo de terceiros com Santa Catarina trazia 10.000 imóveis no lugar de 436 mil. O ciclo
recusou com o motivo "a base encolheu de 436177 para 10000 registros".

## Película do imóvel

Quando o contorno muda, o desenho antigo vai para `contornos/{ibge}.json` com a área que saiu e a que entrou, medidas por 400
linhas de corte. Diferenças de escrita (ordem dos pontos, última casa decimal) são ignoradas, para trocar de formato de arquivo
não virar notícia: sem isso, 5.501 mudanças falsas apareceriam em 8 municípios. O mesmo vale para a grafia da condição, que circula
sem acento em algumas cópias.

Conferência independente, em Santa Catarina inteira: dos 14.371 contornos que mudaram entre 02/08 e 17/12/2026, 14.361 têm
retificação posterior a 1º de agosto no arquivo oficial.

## Película e satélite

`python -m nossocar prodes UF` baixa os polígonos do PRODES (INPE, TerraBrasilis). A cada publicação, `cruzamento.py` mede, com as mesmas linhas
de corte da película, quanto da terra que saiu ou entrou em cada contorno tem desmatamento de 2009 em diante. O ano do PRODES vai de agosto a
julho, então 2009 começa logo depois de 22/07/2008, o marco do Código Florestal. Menos de 0,1 ha é ignorado. O resultado vai para
`cruzamentos/{ibge}.json`, entra na lista de impressões digitais, e o manifesto guarda o SHA-256 do arquivo do INPE usado.

## A entrada

`web/index.html` é a porta para quem nunca viu o CAR. Um arquivo para cada assunto, todos lidos direto pelo navegador, sem etapa de montagem:

- `globo.js`: o planeta à noite e as torres de luz (three.js, em `tres.js`, só com as partes usadas; `ferramentas/tres.sh` refaz).
- `chao.js`: as fotos de satélite de 2018 e 2025 em duas telas, para comparar arrastando.
- `resposta.js`: escolhe o que dizer primeiro e em que palavras. Os fatos continuam vindo de `credito.js`.
- `entrada.js`: a busca, a viagem do mapa e as quatro respostas (imóvel, município, estado e lista).

**O diário.** Sai no mesmo passo do crédito rural, porque usa a lista de embargos já aberta na memória. `nossocar/novidades.py` lê o histórico e os contornos
antigos de cada publicação e grava `novidades.json` no estado. O site da região junta os estados dela em `novidades/AAAA-MM-DD.json`, e a página lê cinco arquivos por dia.
A área é medida por varredura em 400 linhas, com o contorno de antes, o de agora e as peças de embargo. Uma conta independente, pintando os mesmos desenhos em uma
imagem de 6.000 pontos de lado, deu 224,2 hectares onde o diário diz 223,8. Entram pedaços a partir de meio hectare. O dia calculado fica congelado: vale a lista do Ibama daquele dia.

**As luzes.** Cada estado publica `problemas.json`: por município, quantos imóveis têm algo para conferir já, quantos vão precisar de documento e quantos
têm embargo do Ibama; e, por quadrado de 0,25 grau, quantos embargados o Sicar ainda não marca (menos de 0,1 ha). O portal soma os seis repositórios de dados em
`luzes.json` uma vez por dia. `testes/grupos.json` é conferido em Python e em JavaScript: a contagem de um município e a resposta de um imóvel não podem discordar.

**A prova.** Ao abrir um imóvel, o aparelho refaz a conta do registro até o diário público. A frase "Dado original, sem alteração ✓" só aparece se ela fechar.

**O que sai do aparelho.** A lista colada nunca é enviada: são pedidos os arquivos inteiros dos municípios. Ao abrir um imóvel ou um município, o servidor
das fotos fica sabendo que pedaço do mapa foi visto. Quem não quer isso usa a carteira do painel, que só pede a foto se a pessoa mandar.

## A ficha sobre a foto de satélite

`web/satelite.js` desenha o contorno sobre dois mosaicos Sentinel-2 sem nuvens da EOX, com 10 m por ponto: 2018 (imagens de 2017 e 2018,
antes do marco de 31/07/2019) e 2025. Os mosaicos têm licença CC BY-NC-SA 4.0: uso sem fins comerciais, com o crédito na tela. Quem for usar
o código em um produto pago precisa trocar a fonte, que fica em uma linha só (`FOTO` e `ladrilho`).

As manchas em laranja não vêm de um serviço de mapas: são os mesmos polígonos do PRODES que entram na conta do crédito rural.
`python -m nossocar portal DESTINO --prodes PASTA` separa os 1,5 milhão de polígonos posteriores ao marco em quadrados de 0,25 grau
(`desmate/{i}_{j}.json.gz`, 9.803 arquivos, 4 KB no caso típico), e a ficha baixa só os que o imóvel toca. `desmate/fonte.json` guarda o SHA-256
de cada arquivo do INPE usado. O portal é refeito quando a rotina mensal do PRODES termina.

O servidor da foto fica sabendo que área a pessoa olhou. Por isso, quando a ficha é aberta pela Carteira, a foto só é pedida se a pessoa tocar no botão.

## Embargos do Ibama e florestas públicas

O Sicar marca embargos, mas pode estar atrás da lista que a regra do crédito cita, a do Ibama. Por isso `restricoes.py` lê as fontes diretas:

- **Termos de embargo**, dados abertos do Ibama, renovados todo dia. O arquivo tem nome e CPF: o programa lê só catorze colunas, nenhuma delas pessoal,
  numa máquina temporária do GitHub que é apagada em seguida. Saem os termos cancelados, os substituídos e os desembargados.
  Dos 92.360 vigentes em 23/12/2026, 40.253 não têm desenho. A página avisa disso.
- **Embargos que são só um ponto.** Muitos dos que não têm desenho trazem a coordenada do termo. Ela costuma ser a do lugar embargado, mas pode ser a de onde o fiscal
  estava. Por isso o ponto vira aviso, nunca impedimento, e só quando cai dentro de um imóvel do município que o termo declara. Coordenada usada em mais de um município,
  ou em dez termos ou mais, fica de fora. `restricoes.json` diz quantos pontos valeram, quantos foram descartados e, nos embargos com desenho, quantas coordenadas caem a
  menos de 5 km dele (`prova_do_ponto`).
- **Cadastro Nacional de Florestas Públicas 2025/2**, do Serviço Florestal Brasileiro: só o tipo B, sem destinação.

A rotina roda aos domingos e às quartas e guarda o resultado no ramo `prodes`. Cada região refaz a conferência de crédito toda semana, mesmo sem
leitura nova do Sicar.

Dois mapas feitos por órgãos diferentes não coincidem na linha da divisa. Uma sobreposição só conta se passar de 1% do imóvel (nunca menos de
0,1 ha nem mais de 1 ha) e entrar mais de 60 m, a mesma faixa da nota técnica do INPE. Conta sempre se metade do embargo, ou metade do imóvel,
estiver na sobreposição. O que passa de 0,1 ha e só encosta fica registrado à parte e aparece como aviso. Quando dois termos cobrem o mesmo lugar, a área é somada uma vez só.

A medida é feita em faixas de uns 12 m, também no imóvel de 50 km de altura. Até 31/12/2026 havia um teto de 240 faixas por imóvel, e um embargo
pequeno podia passar entre duas delas: em Mato Grosso, 13 imóveis em 207 mil mudaram de resposta com a correção.

### Cadastro cancelado

O embargo é da terra, não do cadastro: ele continua valendo quando o cadastro é cancelado, e outro cadastro no mesmo lugar não o tira. Por isso a terra do
cadastro cancelado é medida como a dos outros (embargo, floresta pública, áreas protegidas e derrubada), e a ficha diz as duas coisas no título.

- O resultado fica em `ca`, no arquivo do município, separado de `x`. Os totais do estado continuam contando só quem vale; os cancelados têm a conta
  deles em `total.cancelados`: todos, os que deu para medir, com embargo, só com um ponto, com derrubada acima do limite e em área protegida.
- O Sicar não publica os cruzamentos de quase nenhum cancelado. As áreas protegidas saem da nossa medida, com os mapas oficiais; em terras da União e no embargo
  marcado pelo Sicar, a ficha diz que o Sicar não informa.
- `sem` lista os imóveis, em qualquer situação, sem um desenho que sirva para a conta. A ficha diz "Não medimos", e os arquivos vêm com o campo vazio.

**Falta de medida nunca vira "não".** Um "não" só aparece quando alguém mediu e não achou.

## Módulos fiscais em assentamentos

Em assentamentos, o Sicar costuma informar os módulos do lote médio de uma família, não os da área toda: um de 43.560 ha em Boa Vista (RR) consta
com 0,96 módulo. Em territórios tradicionais extensos, o número é sempre 4, qualquer que seja a área. Até a publicação de 22/12/2026 a regra R6 tratava isso como dado que não bate. Era falso
alarme, e foi corrigido: `qualidade.por_familia` tira o alerta quando o número é menor do que a área pediria. O alerta faz parte do registro
selado, então as publicações antigas continuam como saíram e os totais mudam na próxima; até lá, a ficha e as listas já não mostram esse alerta.

## Memória das datas

No arquivo oficial, a data de criação de um cadastro retificado é a da última retificação, o que encurta a espera aparente. A data
do primeiro envio não anda para a frente: se uma publicação anterior já a tinha, ela é mantida, e a data da fonte vai para
`atualizado`. O manifesto informa quantos registros usam essa memória em `datas_lembradas`.

## Troca de fonte

A mesma base circula em formatos diferentes (serviço, arquivo do portal, cópias de terceiros), e um campo pode estar mais atrasado em
um deles. Quando a publicação anterior veio de outro formato, uma mudança de situação ou de etapa só entra no histórico se a fonte
trouxer data oficial no período. As outras são contadas em `sem_data` e ditas na tela. Em Santa Catarina, foram 1.004: sem essa regra,
a publicação anunciaria 1.081 mudanças de situação no lugar de 120.

## Prova de ausência

O código decide o bloco em que o imóvel estaria. Para provar que ele não está na publicação, basta entregar esse bloco inteiro e o
caminho dele até a raiz: quem confere refaz a impressão digital do bloco, vê que é o publicado e que o código não está lá. A quantidade
de blocos do município não pode ser trocada sem mudar o caminho.

## Mapa do Brasil

`indice.json`, em cada site de região, traz os totais de cada estado e um resumo por quadrado de 0,25 grau: imóveis, situação mais comum e
espera média. O mapa nacional desenha um bloco por quadrado e pesa poucas dezenas de KB por região. Os dados do estado só são lidos quando a pessoa entra nele.

## O que o Sicar já cruzou, e o que falta

A Consulta Pública do CAR (consulta.car.gov.br) informa quando o governo recarregou os dados dela. `consulta.yml` pergunta isso algumas vezes por dia e só lê
de novo quando a resposta muda. Lê a área de cada imóvel em terra indígena, unidade de conservação, quilombo, embargo e terra da União, a APP a recompor e os
mapas das áreas protegidas; o de quilombos vem do IBGE. Tudo passa pelo leitor de São Paulo, com o mesmo diário e as mesmas pausas.

Imóvel criado ou alterado depois da carga ainda não tem cruzamento no Sicar. Para ele, `credito.py` mede no contorno de hoje com os mesmos mapas, e a ficha
diz de quem é a conta. A mesma medida é feita em imóveis que o Sicar já cruzou, só para comparar: o resultado fica em `credito.json`, em `prova_areas`,
com exemplos do que diverge em `divergem_areas`.

Quando o mapa oficial mostra uma área dentro do imóvel e o Sicar mostra zero, a área entra na resposta com essa frase ao lado. Só conta o que passa do corte
usado nos embargos: metade do imóvel ou da área, ou mais de 60 m para dentro da divisa. O total por estado fica em `total.alem`.

Na APP a recompor, trechos de rio e de nascente podem se sobrepor: a soma nunca passa do tamanho do imóvel. Há também desenhos virados do avesso na
fonte, com a área do planeta inteiro (três em São Paulo). Quando a conta passa de quatro vezes o imóvel, ela é descartada e a ficha não diz nem sim nem não.

## Do ponto ao imóvel

`onde.json` divide o estado em quadrados de um décimo de grau e diz que municípios têm imóvel em cada um. Um ponto abre só os municípios do quadrado dele, passa
pelo desenho simplificado, com 60 m de folga, e a resposta final sai do contorno completo. O programa é o mesmo na página e na API (`web/lugar.js`).

## API

Uma função no Supabase, em São Paulo, que lê os arquivos públicos das regiões, confere a impressão digital de cada um e responde com as mesmas regras da página:
importa `web/nucleo.js`, `credito.js`, `resposta.js`, `lugar.js` e `formatos.js`, sem cópia. Não tem banco de dados próprio e não pergunta nada ao Sicar.
Aceita só leitura. Cada pessoa tem até 60 pedidos por minuto e 25 MB por hora; somando todos, são até 150 MB por dia, para ninguém gastar sozinho o mês, e 1 GB por mês; acima disso, manda usar os arquivos abertos. Guarda o total de pedidos e de bytes por dia, e nada
sobre quem pediu ou o que pediu. O que está no ar é o código deste repositório, preso a um commit.

## Funcionamento

`leituras.jsonl`, no ramo `mudancas`, ganha uma linha por estado a cada leitura do Sicar. O portal junta isso ao diário de cada estado e escreve
`funcionamento.json`, que a página `funcionamento.html` mostra dia por dia. Um dia sem leitura aparece como dia sem leitura.

A mesma página diz o que a leitura do dia não pega. O Sicar nem sempre dá data nova a quem trocou de situação ou de etapa, nem a quem saiu da base; isso só aparece na conferência
completa, uma vez por semana. O `indice.json` do ramo guarda a última de cada estado e quantos imóveis estavam diferentes. A tabela mostra a data do estado mais antigo de cada região,
para que um atraso não se esconda atrás dos outros. Acima de nove dias a linha fica vermelha e o Vigia abre um aviso.

## O relógio

O GitHub atrasa ou pula agendamentos sem avisar: já vimos sete horas. Quem dá a hora é o `pg_cron` do banco em São Paulo (pasta `relogio/`). Na hora certa ele grava um bilhete
e chama a função `relogio`, que pede ao GitHub para começar a rotina. O bilhete vale uma vez, por cinco minutos, e só escolhe uma tarefa de uma lista fixa. Quem está de fora
não consegue criar um. A chave do GitHub usada ali só liga e desliga rotinas dos repositórios do NossoCAR; não lê nem escreve arquivos. Vence em junho de 2027.
Cada toque fica registrado com a resposta do GitHub. Os agendamentos do próprio GitHub continuam ligados como reserva: quem já fez o trabalho termina em segundos.

| Hora de Brasília | O que começa |
|---|---|
| 1h30 | Mais alguns milhares de imóveis no acervo da reserva legal e das APP |
| 3h10 | A leitura do dia, em todos os estados |
| 3h35 | A publicação, nos seis repositórios de dados. De novo às 7h35 e às 13h35, se houver leitura nova |
| 7h10 e 13h10 | O reforço: só os estados que ficaram para trás |

## Reserva legal e APP

Baixar os desenhos do país inteiro levaria semanas. Por isso são três níveis, e nada é pedido antes da hora (`web/verde.js`, `verde/` e `nossocar/verde.py`):

1. **De longe**, nada.
2. **De perto**, a imagem pronta do Sicar, só dos pedaços de 512 pontos que estão na tela, direto do navegador para a Consulta Pública. São no máximo dois pedaços por vez,
   e só depois que a pessoa para de mexer no mapa. As cores são trocadas no aparelho.
3. **Em um imóvel aberto**, o desenho completo: 3 camadas de reserva legal e 17 de APP em uma pergunta só. O navegador procura primeiro no acervo, em arquivos estáticos.
   Se o imóvel não está lá, pede à função `verde`, que responde da cópia guardada ou pergunta ao Sicar, uma pergunta por vez no país inteiro e com 1,2 segundo de pausa.
   Se a função não responder, vale a imagem do Sicar, só daquele imóvel e sem medidas.

A função guarda o imóvel e o dia da recarga do Sicar, nunca quem pediu. Uma cópia vale até a Consulta Pública ser recarregada. Se o Sicar recusar um pedido, ela para por 24 horas,
sem afetar a leitura diária. Há teto por pessoa (30 por minuto), por mês (700 MB em visitas) e para o projeto inteiro (3,5 GB, de uma franquia de 5 GB).

O acervo cresce no repositório `dados-ambientais`. Toda noite, a rotina pega a fila que cada região publica em `verde.txt.gz` (primeiro os imóveis com embargo do Ibama, depois os
que tiveram derrubada após julho de 2019), pede de 60 em 60 e guarda um arquivo por estado em uma *release*. O site do acervo recebe os mesmos dados em pedaços de cerca de 40 imóveis.

## Pacotes

Hospedagens com limite de arquivos recebem `d/{i}.json` (um município inteiro) e `l/{k}.json` (resumo e histórico de vários
municípios, para buscas no estado). O conteúdo dos blocos é o mesmo, então as provas continuam valendo. Os sites das
regiões usam os mesmos pacotes comprimidos, e `verificar`, `carteira` e `amostra` leem os dois formatos.

## Carteira confidencial

Uma API comum exige enviar os códigos, e a lista de imóveis de um banco revela seus clientes. Aqui o aparelho calcula em
que bloco cada código estaria (`últimos 4 dígitos hexadecimais módulo número de blocos`), pede o bloco inteiro e procura
nele localmente. O servidor vê pedidos de blocos com dezenas de imóveis. O relatório traz a prova de cada registro e pode
ser conferido sem internet com `python -m nossocar comprovante relatorio.json`.

## Amostra que ninguém escolhe

    semente = SHA-256("nossocar/amostra/1|" + raiz da publicação + "|" + definição da população)
    ordem   = SHA-256(semente + ":" + código do imóvel), da menor para a maior

O auditor não controla a raiz nem consegue sortear de novo: para mudar o resultado, teria de mudar a população, e ela fica
escrita no papel de trabalho. Aumentar a amostra acrescenta itens sem trocar os anteriores. Tamanho calculado para proporção,
pior caso de 50%, com correção para população finita.

## Mapa em três dimensões

Cada imóvel é um bloco com o contorno dele, e a altura são os anos de espera por análise. O desenho é feito na placa gráfica
com cerca de 160 linhas próprias, sem biblioteca. O estado carrega `panorama.json`, com os maiores imóveis de cada município;
ao entrar num município, `mapas/{ibge}.json` completa o conjunto. A busca não espera pelo mapa. Quando poucos municípios estão
na base, os conjuntos são ampliados para dar leitura, e a posição do centro de cada um continua correta.

## Decisões

- **Arquivos estáticos em vez de API com banco.** Custo quase zero, sem ponto único de falha. O filtro roda no aparelho de quem consulta.
- **JSON dividido em vez de GeoParquet no navegador.** GeoParquet com DuckDB é ótimo para análise pesada, mas exige baixar um motor grande no celular. Pode ser acrescentado como segundo formato.
- **Só a biblioteca padrão do Python.** Nenhuma dependência para atualizar ou que possa ser comprometida.
- **Números inteiros nos registros.** Área em m² e módulos x 10.000, para Python e navegador chegarem ao mesmo hash.
- **Pergunta por regras fixas, sem IA externa.** A mesma frase dá sempre o mesmo filtro, a pessoa vê o que foi entendido e nada digitado sai do aparelho.
- **Arquivo sem mudança fica idêntico.** O Git guarda só a diferença entre publicações.

## Proteção de dados

A entrada usa lista de permissão: só passam os campos públicos de `CAMPOS_FONTE`. Nome, CPF ou qualquer campo novo
são descartados, e um teste garante isso. O site não usa cookies nem registra quem consulta.
Conta visitas e consultas em somas por hora (`visita/`), com Brasil ou exterior, tipo de aparelho e tipo de site de origem, sem endereço de internet e sem o imóvel.
Um teste garante que nada além dessas listas passa. As letras são servidas pelo próprio site. Abrir um imóvel mostra ao servidor da foto (EOX) e à função da reserva legal que área foi olhada; de uma lista ou da carteira, isso só acontece se a pessoa pedir.

## Dicionário do registro

| Posição | Campo | Conteúdo |
|---|---|---|
| 0 | cod_imovel | código no Sicar |
| 1 | situacao | AT ativo, PE pendente, SU suspenso, CA cancelado |
| 2 | tipo | IRU imóvel rural, AST assentamento, PCT território tradicional |
| 3 | condicao | etapa da análise, como veio da fonte |
| 4, 5 | criado, atualizado | datas AAAA-MM-DD |
| 6 | area_m2 | área declarada |
| 7 | modulos_e4 | módulos fiscais x 10.000 |
| 8 | geometria | polilinha codificada, 6 casas, SIRGAS 2000 |
| 9 | area_desenho_m2 | área calculada pelo desenho, no elipsoide GRS80 |
| 10 | alertas | regras R1 a R7 |
| 11 | retificacoes | número de retificações, quando a fonte informa |

Porte segundo a Lei 8.629/1993: pequeno até 4 módulos fiscais, médio até 15; abaixo de 1 mostramos como minifúndio.
