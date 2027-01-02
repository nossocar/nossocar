const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const N = require("../web/nucleo.js"), P = require("../web/pergunta.js");
const V1 = path.join(process.env.NOSSOCAR_PUBLICO || path.join(__dirname, "..", "publico"), "v1");
const txt = p => fs.readFileSync(path.join(V1, p), "utf8"), le = p => JSON.parse(txt(p));
const atual = le("atual.json"), man = le(`publicacoes/${String(atual.publicacao).padStart(6, "0")}.json`);
const deHex = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));

test("navegador recalcula a mesma raiz que o Python publicou", async () => {
  for (const m of man.municipios) {
    const r = le(`municipios/${m.ibge}.json`), raizes = [];
    for (let i = 0; i < r.particoes; i++) raizes.push(await N.raizParticao(le(`imoveis/${m.ibge}/${i.toString(16).padStart(3, "0")}.json`)));
    assert.equal(N.hex(await N.raiz(raizes)), m.raiz, m.nome);
    assert.deepEqual(raizes.map(N.hex), r.raizes);
  }
  const f = await Promise.all(man.municipios.map(m => N.folhaMunicipio(m.ibge, m.raiz)));
  assert.equal(N.hex(await N.raiz(f)), man.raiz);
});
test("comprovante vale para qualquer imóvel e falha com um só número trocado", async () => {
  let n = 0;
  for (const m of man.municipios.slice(0, 6)) {
    const r = le(`municipios/${m.ibge}.json`), regs = le(`imoveis/${m.ibge}/000.json`);
    for (const reg of [regs[0], regs[regs.length >> 1], regs.at(-1)]) {
      const c = await N.comprovante(reg, regs, r, man, atual.manifesto);
      assert.ok(await N.conferir(c));
      const falso = structuredClone(c); falso.registro[6] += 1;
      assert.equal(await N.conferir(falso), false); n++;
    }
    fs.writeFileSync(path.join(require("os").tmpdir(), "comprovante.json"), JSON.stringify(await N.comprovante(regs[0], regs, r, man, atual.manifesto)));
  }
  assert.equal(n, 18);
});
test("diário encadeado: mexer numa linha quebra a seguinte", async () => {
  const l = txt("diario.txt").trim().split("\n");
  let r = await N.conferirDiario(l);
  assert.ok(r.ok.every(Boolean)); assert.equal(r.fim, atual.diario);
  l[2] = l[2].replace('"publicada"', '"bloqueada"'); r = await N.conferirDiario(l);
  assert.equal(r.ok[3], false);
});
test("filtros do navegador batem com a contagem direta nos registros", () => {
  const m = man.municipios.find(x => x.nome === "Lages"), r = le(`municipios/${m.ibge}.json`);
  let regs = []; for (let i = 0; i < r.particoes; i++) regs = regs.concat(le(`imoveis/${m.ibge}/${i.toString(16).padStart(3, "0")}.json`));
  const R = Object.keys(man.regras);
  assert.equal(N.filtrar(r, { sit: ["PE"], min: 1000000 }, R).length, regs.filter(x => x[1] === "PE" && x[6] >= 1000000).length);
  assert.equal(N.filtrar(r, { alerta: "R7" }, R).length, regs.filter(x => x[10].includes("R7")).length);
  assert.equal(N.contaMatriz(m, { sit: ["PE"], porte: [3] }), regs.filter(x => x[1] === "PE" && N.porte(x[7]) === 3).length);
});
test("perguntas em português e espanhol", () => {
  const cod = n => man.municipios.find(m => m.nome === n).ibge, e = s => P.entender(s, man.municipios);
  let q = e("Imóveis pendentes acima de 100 ha em Lages");
  assert.deepEqual([q.municipio, q.sit, q.min, q.ignorado], [cod("Lages"), ["PE"], 1000000, []]);
  q = e("quantos imóveis pequenos têm sobreposição em São Joaquim?");
  assert.deepEqual([q.municipio, q.porte, q.alerta], [cod("São Joaquim"), [0, 1], "R7"]);
  q = e("fincas entre 1.500 y 2,5 mil hectáreas"); assert.deepEqual([q.min, q.max], [15000000, 25000000]);
  q = e("o que mudou em São Francisco do Sul"); assert.deepEqual([q.municipio, q.mudou], [cod("São Francisco do Sul"), true]);
  q = e("menores que 1,5 ha em Joinville"); assert.deepEqual([q.max, q.ordem, q.municipio], [15000, null, cod("Joinville")]);
  q = e("assentamentos ativos com piscina"); assert.deepEqual([q.tipo, q.sit, q.ignorado], ["AST", ["AT"], ["piscina"]]);
  q = e("SC-4209102-000000000000001E76FF65F555778140"); assert.equal(q.codigo, "SC-4209102-000000000000001E76FF65F555778140");
  q = e("maiores imóveis suspensos de Mafra"); assert.deepEqual([q.ordem, q.sit, q.municipio], ["maior", ["SU"], cod("Mafra")]);
});
test("todos os desenhos decodificam dentro de Santa Catarina", () => {
  for (const m of man.municipios) for (const p of le(`mapas/${m.ibge}.json`)) if (p)
    for (const [x, y] of N.decodificar(p, 5)[0][0]) assert.ok(x > -54.5 && x < -48 && y > -29.6 && y < -25.8);
});

test("SHA-256 rápido é idêntico ao do navegador", async () => {
  for (const t of ["", "abc", "ção", "x".repeat(55), "x".repeat(56), "x".repeat(64), "y".repeat(1000)]) assert.equal(N.sha256(t), N.hex(await N.sha(t)));
});
test("amostra no navegador é a mesma do programa em Python", () => {
  const m = man.municipios.find(x => x.nome === "Lages"), r = le(`municipios/${m.ibge}.json`), R = Object.keys(man.regras), q = { municipio: m.ibge, sit: ["PE"], porte: [], min: 200000 };
  const cods = N.filtrar(r, q, R).map(i => `SC-${m.ibge}-${r.cod[i]}`), n = N.tamanho(cods.length, 90, .1), sem = N.semente(man.raiz, N.filtroCanonico(q));
  const py = require("child_process").execFileSync("python3", ["-m", "nossocar", "amostra", "--origem", path.dirname(V1), "--municipio", m.ibge, "--situacao", "PE", "--area-min", "20", "--confianca", "90", "--margem", "0.1"], { cwd: path.join(__dirname, ".."), encoding: "utf8" }).trim().split("\n");
  assert.ok(py[1].includes(sem) && py[1].includes(`populacao ${cods.length} amostra ${n} `)); assert.deepEqual(py.slice(2), N.sortear(cods, sem, n));
});
test("carteira no navegador: mesmos resultados do Python, provas válidas, nenhum código nos pedidos", async () => {
  const h = le("historico/4209300.json"), cods = [...new Set(h.map(e => e[1]))].slice(0, 12).concat("SC-4209102-000000000000001E76FF65F555778140", "SC-4209102-" + "F".repeat(32));
  const pedidos = [], rel = await N.acompanhar(N.lerLista(cods.join("\n")), async p => { pedidos.push(p); return le(p) }, man, atual, 0);
  const tmp = path.join(require("os").tmpdir(), "lista.txt"), sai = tmp + ".json"; fs.writeFileSync(tmp, cods.join("\n"));
  require("child_process").spawnSync("python3", ["-m", "nossocar", "carteira", tmp, "--origem", path.dirname(V1), "--saida", sai], { cwd: path.join(__dirname, "..") });
  const py = JSON.parse(fs.readFileSync(sai)); assert.deepEqual(rel.itens, py.itens);
  for (const i of rel.itens) if (i.comprovante) assert.ok(await N.conferir(i.comprovante));
  assert.ok(!pedidos.some(p => cods.some(c => p.includes(c.slice(11)))));
});

test("mapa 3D: cada bloco aponta para o imóvel certo", () => {
  const pan = le("panorama.json"); let n = 0;
  for (const m of man.municipios) { const r = le(`municipios/${m.ibge}.json`); for (const [poly, s, , , i] of pan[m.ibge]) { n++; assert.equal(s % 4, r.sit[i]); assert.equal(s >> 2, N.porte(r.mod_e4[i])); const [x, y] = N.decodificar(poly, 4)[0][0][0]; assert.ok(x > -54 && x < -48 && y > -30 && y < -25) } }
  assert.ok(n > man.total * .9);
});
test("site fica pronto sem internet: o cache lista todos os arquivos da tela", () => {
  const sw = fs.readFileSync(path.join(__dirname, "../web/sw.js"), "utf8"), html = ["index.html", "painel.html"].map(n => fs.readFileSync(path.join(__dirname, "../web", n), "utf8")).join("");
  for (const [, f] of html.matchAll(/(?:<script src="|url\()([^")]+\.(?:js|woff|jpg))/g)) assert.ok(sw.includes(`"${f}"`), f); assert.ok(sw.includes('"painel.html"'));
});
test("QR do comprovante: tamanho, marcas de canto e texto longo recusado", () => {
  const QR = require("../web/qr.js"), m = QR.gerar("https://exemplo/#c=" + "A".repeat(100)); assert.equal((m.length - 17) % 4, 0);
  for (const [x, y] of [[0, 0], [m.length - 7, 0], [0, m.length - 7]]) { assert.equal(m[y][x], 1); assert.equal(m[y + 1][x + 1], 0); assert.equal(m[y + 3][x + 3], 1) } assert.throws(() => QR.gerar("x".repeat(500)));
});
test("ausência provada: o bloco inteiro mostra que o código não está lá", async () => {
  const falta = `SC-${man.municipios[0].ibge}-${"0".repeat(28)}BEEF`, r = await N.acompanhar([falta], async p => le(p), man, atual), a = r.itens[0].ausencia;
  assert.ok(await N.conferirAusencia(a));
  assert.equal(await N.conferirAusencia({ ...a, bloco: a.bloco.slice(1) }), false);
  assert.equal(await N.conferirAusencia({ ...a, codigo: a.bloco[0][0] }), false);
});
test("carimbo externo: o navegador lê a mesma data e recusa outra linha", async () => {
  const [linha, tsr, quando] = JSON.parse(fs.readFileSync(path.join(__dirname, "carimbo.json"), "utf8"));
  assert.equal(await N.lerCarimbo(deHex(tsr), linha), quando); assert.equal(await N.lerCarimbo(deHex(tsr), linha + " "), null);
});

test("comprovante com selo: confere o registro, a conferência do dia e a hora, e recusa qualquer troca", async () => {
  const c = JSON.parse(fs.readFileSync(path.join(__dirname, "comprovante2.json"), "utf8")), v = await N.conferirSelado(c); assert.equal(v.ok, true); assert.equal(v.hora, c.selo.quando); assert.equal(JSON.parse(v.texto).ibge, c.registro[0].slice(3, 10));
  const troca = async f => { const x = structuredClone(c); f(x); try { return (await N.conferirSelado(x)).ok } catch { return false } };
  assert.equal(await troca(x => x.registro[6]++), false); assert.equal(await troca(x => x.selo.quando = "2020-01-01T00:00:00Z"), false); assert.equal(await troca(x => x.selo.linha = x.selo.linha.replace('"seq":1', '"seq":2')), false); assert.equal(await troca(x => x.credito.caminho = []), false);
  /* outro município, outra conferência: o selo não aceita a de um vizinho */
  const outro = await N.selar(c, [["4200000", "a".repeat(64)], [c.registro[0].slice(3, 10), "b".repeat(64)]], "{}", c.selo); assert.equal((await N.conferirSelado(outro)).ok, false);
});

test("código do imóvel usa o estado do primeiro cadastro, não o da base", () => {
  assert.equal(N.codigo("2602100", "ABC"), "PE-2602100-ABC"); assert.equal(N.codigo(4209102, "ABC"), "SC-4209102-ABC");
});

test("crédito rural: acha o imóvel, explica cada ponto e diz a partir de quando", () => {
  const C = require("../web/credito.js"), cod = i => `PA-1505064-${i}${"0".repeat(32 - i.length)}`;
  const a = { k: 10, cod: "AAAAAAAAAA" + "BBBBBBBBBB" + "CCCCCCCCCC", sit: "030", porte: "021", x: { AAAAAAAAAA: [[125000, 0, 0, 0, 0], [[0, [2020, 40000], [2021, 30000]]], 1, 0], CCCCCCCCCC: [0, [[2, [2022, 30000]]], 0, 0] } };
  const x = C.achar(a, cod("AAAAAAAAAA")), p = C.pontos(x);
  assert.deepEqual(p.map(y => [y.item, y.quando]), [[7, "agora"], [17, "2027-04-06"]]); assert.match(p[1].titulo, /7 ha/); assert.match(p[1].texto, /6,25 ha \(Amazônia\)/);
  assert.deepEqual(C.pontos(C.achar(a, cod("BBBBBBBBBB"))).map(y => y.item), [3, 10]);          // cancelado num arquivo que ainda não o media: diz que não mediu
  assert.equal(C.grupo(C.achar(a, cod("CCCCCCCCCC"))), "nada"); assert.equal(C.pontos(C.achar(a, cod("CCCCCCCCCC")))[0].quando, null);
  const u = { ...x, temas: [0, 0, 0, 0, 90000], prodes: [], acima: false }; assert.equal(C.grupo(u), "saber"); assert.equal(C.csv([{ codigo: u.codigo, r: u }]).split("\r\n")[1].split(";")[1], "bom saber");
  assert.equal(C.achar(a, cod("DDDDDDDDDD")), null); assert.equal(C.grupo(null), "fora");
  assert.equal(C.csv([{ codigo: cod("AAAAAAAAAA"), r: x }]).split("\r\n")[1].split(";")[4], "06/04/2027");
});

test("crédito rural: a lista do que foi conferido mostra também o que deu não, e o assentamento tem o motivo certo", () => {
  const C = require("../web/credito.js"), r = { codigo: "RR", sit: "AT", porte: 3, temas: [0, 0, 0, 39600, 800], prodes: [[0, [2020, 90000]]], acima: true, oficial: 0 }, l = C.conferidos(r);
  assert.deepEqual(l.map(x => x[2]), [true, true, true, true, false, null, false]); assert.equal(l[1][1], "Não"); assert.equal(l[4][1], "3,96 ha");
  assert.match(C.pontos(r).at(-1).texto, /03\/01\/2028, por ser assentamento ou comunidade/); assert.match(C.pontos({ ...r, porte: 2 }).at(-1).texto, /para este tamanho de imóvel/);
  assert.deepEqual(C.conferidos({ ...r, prodes: [], acima: false, naoMedimos: true }).at(-1).slice(1), ["Não medimos", null]);
  assert.match(C.conferidos({ ...r, acima: false, prodes: [[0, [2020, 9000]]] }).at(-1)[1], /abaixo do limite/);
});

test("módulos de assentamento: média por família só quando o número é pequeno demais para a área", () => {
  assert.equal(N.porFamilia("AST", 435595737, 9558, 80), true); assert.equal(N.porFamilia("IRU", 435595737, 9558, 80), false);
  assert.equal(N.porFamilia("AST", 627793, 7847, 80), false); assert.equal(N.porFamilia("PCT", 435595737, null, 80), false);
});

test("satélite: enquadra o imóvel, cobre a tela e pede só os quadrados que ele toca", () => {
  const S = require("../web/satelite.js"), cx = [-60.98531, 2.89824, -60.77508, 3.14234], v = S.enquadrar(cx, 1360, 910, [0, 60]), e = 256 * 2 ** v.z;
  for (const [lon, lat] of [[cx[0], cx[1]], [cx[2], cx[3]]]) { const x = (S.X(lon) - v.x) * e + 680, y = (S.Y(lat) - v.y) * e + 455; assert.ok(x > 40 && x < 1320 && y > 30 && y < 850, `${x} ${y}`) }
  const l = S.ladrilhos(v, 1360, 910), n = 2 ** l[0][0], xs = l.map(t => t[1]), ys = l.map(t => t[2]);
  assert.ok(Math.min(...xs) / n <= v.x - 680 / e && (Math.max(...xs) + 1) / n >= v.x + 680 / e && Math.min(...ys) / n <= v.y - 455 / e && (Math.max(...ys) + 1) / n >= v.y + 455 / e); assert.ok(l.length < 80);
  assert.deepEqual(S.quadros(cx), ["-244_11", "-244_12"]); assert.equal(S.FOTO[0].ano, 2018);
  const p = S.enquadrar([-60.8, 3, -60.7999, 3.0001], 800, 600); assert.ok(p.z < 16);      /* imóvel minúsculo: não passa do que a foto mostra */
});

test("crédito rural: lista do Ibama e floresta pública, com o que muda quando só o Sicar marca o embargo", () => {
  const C = require("../web/credito.js"), cod = i => `RR-1400100-${i}${"0".repeat(32 - i.length)}`;
  const a = { ibama: "2026-12-23", k: 10, cod: "AAAAAAAAAA" + "BBBBBBBBBB" + "CCCCCCCCCC" + "DDDDDDDDDD", sit: "0000", porte: "3022", x: {
    AAAAAAAAAA: [[0, 0, 0, 39626, 0], 0, 0, 0, [130086, [["4970-E", "2015-07-21", "d", 44174], ["CP511Y3Y", "2022-09-28", "", 81786]], 0, 2]],
    BBBBBBBBBB: [[0, 0, 0, 0, 90000], 0, 0, 0, [0, [], 1210000, 0]], CCCCCCCCCC: [[0, 0, 0, 5000, 700], 0, 0, 0], DDDDDDDDDD: [0, 0, 0, 0, [20000, [["7-E", null, "o", 20000]], 0, 1]] } };
  const p = i => C.pontos(C.achar(a, cod(i)));
  assert.deepEqual(p("AAAAAAAAAA").map(x => [x.item, x.quando]), [[10, "agora"]]); assert.match(p("AAAAAAAAAA")[0].texto, /Termo 4970-E, de 21\/07\/2015, por desmatamento: 4,42 ha\..*sem motivo informado/);
  assert.deepEqual(p("BBBBBBBBBB").map(x => [x.item, x.quando]), [[14, "agora"], [14, "saber"]]); assert.doesNotMatch(p("BBBBBBBBBB")[0].texto, /15 módulos/); assert.match(p("BBBBBBBBBB")[1].texto, /outro ponto desta lista/);
  assert.match(p("CCCCCCCCCC")[0].titulo, /só no Sicar/); assert.match(p("CCCCCCCCCC")[1].texto, /não cai em nenhuma.*encontro de limites/);
  assert.equal(C.grupo(C.achar(a, cod("DDDDDDDDDD"))), "saber"); assert.equal(C.conferidos(C.achar(a, cod("AAAAAAAAAA"))).length, 9);
  a.x.DDDDDDDDDD = [0, 0, 0, 0, [0, [], 0, 0, 2400, 1500]]; assert.deepEqual(p("DDDDDDDDDD").map(x => [x.item, x.quando]), [[10, "saber"], [14, "saber"]]); assert.equal(C.conferidos(C.achar(a, cod("DDDDDDDDDD")))[4][1], "Só encosta na divisa");
  delete a.ibama; assert.match(p("CCCCCCCCCC")[0].titulo, /^Área embargada: /);      /* base ainda sem a lista do Ibama: vale o texto antigo */
});

test("contagem por região usa os mesmos grupos da resposta de um imóvel", () => {
  const C = require("../web/credito.js");
  const casos = JSON.parse(fs.readFileSync("testes/grupos.json")), nomes = ["agora", "documento", "saber", "nada"];
  for (const [sit, x, ibama, certo] of casos) assert.equal(C.grupo(C.achar({ ibge: "4209102", k: 10, cod: "AAAAAAAAAA", sit, porte: "1", x: { AAAAAAAAAA: x }, ibama: ibama && "2026-12-23" }, "SC-4209102-" + "A".repeat(32))), nomes[certo], JSON.stringify([sit, x, ibama]));
});

test("a resposta de um imóvel diz uma coisa de cada vez, sem acusar", () => {
  const C = require("../web/credito.js"), R = require("../web/resposta.js"), cod = "MT-5106190-" + "A".repeat(32), dado = (x, sit = "0", porte = "0") => C.achar({ ibge: "5106190", k: 10, cod: "AAAAAAAAAA", sit, porte, x: x ? { AAAAAAAAAA: x } : {}, ibama: "2026-12-23" }, cod);
  const reg = (sit = "AT", cond = "Aguardando análise", area = 1e6) => [cod, sit, "IRU", cond, "2020-01-01", null, area, 100000, null, area, ""];
  let r = R.montar(reg(), dado([0, [[0, [2021, 4e5], [2022, 5e5]]], 1, 0, [980000, [["ABC123", "2023-09-06", "d", 980000]], 0, 1]]));
  assert.equal(r.titulo, "Atenção:\ntem embargo"); assert.match(r.resumo, /a propriedade inteira em setembro de 2023.*Há mais um ponto/); assert.match(r.quem, /ABC123/); assert.match(r.achados[0][2], /^98 dos 100 hectares\. Ainda não aparece/);
  r = R.montar(reg(), dado([[0, 0, 0, 9e5, 0], 0, 0, 0, [9e5, [["A", "2005-02-01", "d", 5e5], ["B", "2019-05-01", "", 4e5]], 0, 2]])); assert.match(r.resumo, /mais da metade da propriedade, com 2 embargos desde fevereiro de 2005/); assert.match(r.achados[0][2], /também mostra/);
  r = R.montar(reg(), dado([0, [[2, [2022, 503177], [2023, 158396]]], 1, 0])); assert.equal(r.titulo, "Atenção:\nderrubada recente"); assert.match(r.resumo, /66,2 dos 100 hectares perderem.*em 2022 e 2023.*Pode ter sido autorizado/); assert.match(r.muda, /6 de abril de 2027/);
  assert.match(R.montar(reg(), dado([0, [[2, [2022, 503177]]], 1, 0], "0", "1")).muda, /1º de julho de 2027/);
  r = R.montar(reg(), dado()); assert.deepEqual([r.tom, r.titulo], ["certo", "Nenhum problema\nencontrado"]); assert.match(r.quem, /órgão ambiental/); assert.match(R.montar(reg("AT", "Analisado, em conformidade com a Lei nº 12.651/2012"), dado()).quem, /^Ninguém/);
  r = R.montar(reg("SU", "Analisado, aguardando atendimento a notificação"), dado(null, "2")); assert.match(r.titulo, /suspenso/); r = R.montar(reg("CA", "Cancelado por decisão administrativa"), dado(null, "3")); assert.match(r.titulo, /cancelado/); assert.ok(!r.achados.some(a => /Sem embargo/.test(a[1])));      // arquivo antigo, sem a medida do cancelado: nada de "sem embargo"
  r = R.montar(reg(), dado([[300, 0, 0, 0, 0], 0, 0, 0])); assert.equal(r.titulo, "Confira a divisa"); assert.match(r.resumo, /0,03 hectare,.*dois mapas/); r = R.montar(reg(), dado([[0, 0, 0, 0, 5e5], 0, 0, 0])); assert.equal(r.tom, "certo"); assert.ok(r.achados.some(a => a[1] === "Terra da União"));
  assert.equal(R.montar(reg(), null).tom, "neutro"); assert.deepEqual(R.curta(null), ["nao", "Não está na base publicada"]); assert.deepEqual(R.curta(dado()), ["ok", "Nada encontrado"]); assert.equal(R.curta(dado([0, 0, 0, 0, [9e5, [["A", "2020-01-01", "d", 9e5]], 5e5, 1]]))[1], "Embargo do Ibama, Floresta pública");
  /* embargo por outro motivo não trava o crédito, mas ninguém pode ler "nenhum problema" com terra embargada; vale também para cadastro novo */
  r = R.montar(reg("AT", "Aguardando análise", 746000), dado([0, 0, 0, 0, [325000, [["XYZ9", "2021-03-02", "o", 325000]], 0, 1]])); assert.equal(r.titulo, "Tem embargo\npor outro motivo"); assert.match(r.resumo, /^O Ibama embargou 32,5 hectares da propriedade por um motivo que não é desmatamento/); assert.match(r.muda, /Sozinho, este não impede o crédito/); assert.match(r.quem, /XYZ9/);
  assert.ok(r.achados.some(a => /^Embargo do Ibama por outro/.test(a[1])) && r.achados.some(a => /^Sem derrubada/.test(a[1])) && !r.achados.some(a => a[1] === "Sem embargo do Ibama"));
  r = R.montar(reg(), C.achar({ ibge: "5106190", k: 10, cod: "AAAAAAAAAA", sit: "0", porte: "0", ibama: "2026-12-23", novos: ["AAAAAAAAAA"], x: { AAAAAAAAAA: [0, 0, 0, 0, [325000, [["XYZ9", "2021-03-02", "o", 325000]], 0, 1]] } }, cod)); assert.match(r.titulo, /^Tem embargo/); assert.ok(r.achados.some(a => /^Falta conferir/.test(a[1])));
  /* uma área menor que 50 m² não vira "0 hectare" */
  r = R.montar(reg(), dado([0, 0, 0, 0, 0, 0, 12])); assert.ok(!JSON.stringify(r).includes('"0 hect')); assert.ok(r.achados.some(a => /^Menos de 0,01 hectare.*arredondamento/.test(a[2]))); assert.ok(C.conferidos(dado([0, 0, 0, 0, 0, 0, 12])).some(l => l[1] === "menos de 0,01 ha"));
  assert.ok(R.montar(reg(), dado([0, 0, 0, 0, 0, 0, 3800])).achados.some(a => /^0,38 hectare, segundo/.test(a[2])));
  /* sem problema nas listas, mas com cadastro estranho: ninguém lê só "nenhum problema" */
  r = R.montar(reg(), dado(), ["R7"]); assert.deepEqual([r.tom, r.titulo], ["aviso", "Sem embargo,\nmas confira o cadastro"]); assert.match(r.resumo, /cai dentro de outros imóveis.*divisa mal desenhada/); assert.ok(r.achados.some(a => a[1] === "Metade ou mais cai dentro de outros imóveis") && r.achados.some(a => a[1] === "Sem embargo do Ibama"));
  r = R.montar(reg(), dado([0, [[0, [2021, 4e5], [2022, 5e5]]], 1, 0, [980000, [["ABC123", "2023-09-06", "d", 980000]], 0, 1]]), ["R3"]); assert.equal(r.titulo, "Atenção:\ntem embargo"); assert.ok(r.achados.some(a => a[1] === "A área não bate com o desenho" && a[2]));
  assert.equal(R.montar(reg(), dado([0, 0, 0, 0, [0, [], 0, 0, 900, 0]]), ["R4"]).titulo, "Confira\no cadastro"); assert.deepEqual(R.estranhos(["R6", "R1", "X"]), ["R1", "R6"]);
  /* a cor da lista e o tom da resposta concordam com a contagem por município */
  for (const [sit, x] of JSON.parse(fs.readFileSync("testes/grupos.json"))) { const d = dado(x || null, sit), g = C.grupo(d), t = R.montar(reg(["AT", "PE", "SU", "CA"][+sit]), d); const outro = d.embargo && g === "saber"; assert.equal(t.tom === "certo" || !!outro, g === "saber" || g === "nada", JSON.stringify([sit, x, g, t.titulo])); if (outro) assert.deepEqual([t.tom, t.titulo], ["neutro", "Tem embargo\npor outro motivo"]); assert.equal(R.curta(d)[0], { agora: "brasa", documento: "sol" }[g] || "ok") }
});

test("fotos do chão: conta de ladrilhos e de metros", () => {
  const Chao = require("../web/chao.js"), x = Chao.X(-54.8), y = Chao.Y(-11.2); assert.ok(Math.abs(Chao.LON(x) + 54.8) < 1e-9 && Math.abs(Chao.LAT(y) + 11.2) < 1e-9); assert.equal(Chao.nivel(1200), 7); assert.equal(Chao.nivel(1), 14);
  const l = Chao.cobertura({ x, y, mpp: 10, cx: 400, cy: 300 }, 800, 600, 14); assert.ok(l.length >= 12 && l.length <= 30); const lado = Chao.MUNDO / 2 ** 14; assert.ok(l.some(([, i, j]) => i === Math.floor((x + Chao.MUNDO / 2) / lado) && j === Math.floor((Chao.MUNDO / 2 - y) / lado)));
});

test("a hora da leitura aparece como a pessoa fala, no horário de Brasília", () => {
  const agora = Date.parse("2026-12-23T16:00:00Z"), q = x => N.quando(x, agora);
  assert.equal(q("2026-12-23T14:57:47Z"), "hoje, às 11h57"); assert.equal(q("2026-12-23T02:30:00Z"), "ontem, às 23h30"); assert.equal(q("2026-12-20T12:05:00Z"), "em 20/12/2026, às 09h05"); assert.equal(q("2026-12-22"), "em 22/12/2026"); assert.equal(q(undefined), null);
});

test("cadastro novo não ganha um 'não' que ninguém conferiu", () => {
  const C = require("../web/credito.js"); global.Credito = C; const R = require("../web/resposta.js"), arq = { k: 2, cod: "AABB", sit: "00", porte: "00", ibama: "2026-12-23", x: {}, novos: ["BB"] }, cod = k => "SC-4200606-" + k + "0".repeat(30);
  const reg = k => [cod(k), "AT", "IRU", "Aguardando análise", "2026-12-23", null, 21651, 1200, null, null, "", null], velho = C.achar(arq, cod("AA")), novo = C.achar(arq, cod("BB"));
  assert.equal(velho.semTemas, false); assert.ok(R.montar(reg("AA"), velho).achados.some(a => /^Fora de terra ind/.test(a[1])));
  const r = R.montar(reg("BB"), novo); assert.equal(r.titulo, "Nenhum problema\naté agora"); assert.ok(!r.achados.some(a => /^Fora de terra/.test(a[1]))); assert.ok(r.achados.some(a => /^Falta conferir terra ind/.test(a[1])));
  assert.deepEqual(C.conferidos(novo).find(l => l[0] === "Terra indígena"), ["Terra indígena", "Ainda não conferido", null]); assert.equal(R.curta(novo)[1], "Nada até agora, falta uma lista"); assert.match(C.csv([{ codigo: "x", r: novo }]), /ainda não conferidos/);
});

test("coordenada em qualquer escrita vira o mesmo ponto, e texto comum não vira coordenada", () => {
  const L = require("../web/lugar.js"), q = (t, la, lo) => { const r = L.entender(t); if (la === null) return assert.equal(r, null, t); assert.ok(r && Math.abs(r[1] - la) < 2e-3 && Math.abs(r[0] - lo) < 2e-3, `${t} → ${r}`) };
  for (const t of ["-26.3045, -48.8487", "-26,3045 -48,8487", "-26,3045; -48,8487", "-48.8487 -26.3045", "26.3045 S 48.8487 W", "26° 18' 16,2\" S, 48° 50' 55,3\" O", "https://www.google.com/maps/@-26.3045,-48.8487,15z", "https://maps.google.com/?q=-26.3045,-48.8487"]) q(t, -26.3045, -48.8487);
  q("2.82°N 60.67°W", 2.82, -60.67); for (const t of ["Santarém PA", "SC-4200606-1231035B6AF549D687DE7A1B9CF7774F", "48.85, 2.35", "15 30", "Km 26", ""]) q(t, null);
  const furo = [[[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]]]; assert.ok(L.dentro(furo, 1, 1) && !L.dentro(furo, 5, 5) && !L.dentro(furo, 11, 5));
  assert.deepEqual(L.municipios({ passo: .1, cel: [[-489, -264, 3, 5], [-488, -264, 7]] }, -48.85, -26.35), [3, 5]);
});

test("os arquivos de mapa abrem: GeoPackage é um SQLite válido, Shapefile e KML trazem os mesmos imóveis", async () => {
  const F = require("../web/formatos.js"), campos = [["codigo", "texto"], ["area_ha", "numero"], ["unidade_conservacao_ha", "numero", "conserv_ha"]], quadrado = (x, y) => [[[[x, y], [x + .01, y], [x + .01, y + .01], [x, y + .01], [x, y]]]];
  const itens = Array.from({ length: 700 }, (_, i) => ({ pols: i === 3 ? null : quadrado(-50 + i * .02, -20), p: { codigo: `SC-${i}-ção & <b>`, area_ha: i / 3, unidade_conservacao_ha: null } })), faz = async t => (await F.montar(t, itens, campos, "teste", "nota"))[1];
  const g = Buffer.from(await faz("gpkg")); assert.equal(g.subarray(0, 15).toString(), "SQLite format 3"); assert.equal(g.length % 4096, 0);
  try { const { DatabaseSync } = require("node:sqlite"), arq = path.join(require("os").tmpdir(), `t${process.pid}.gpkg`); fs.writeFileSync(arq, g); const db = new DatabaseSync(arq, { readOnly: true }); assert.equal(db.prepare("pragma integrity_check").get().integrity_check, "ok"); const { n, s } = db.prepare("select count(*) n, sum(area_ha) s from imoveis").get(); assert.equal(n, 700); assert.ok(Math.abs(s - 699 * 700 / 6) < 1e-6); db.close(); fs.unlinkSync(arq) } catch (e) { if (e.code !== "ERR_UNKNOWN_BUILTIN_MODULE") throw e }
  const z = Buffer.from(await faz("shp")).toString("latin1"); for (const x of [".shp", ".shx", ".dbf", ".prj"]) assert.ok(z.includes("teste" + x) || z.includes(x), x);
  const k = Buffer.from(await faz("kml")).toString(); assert.equal(k.match(/<Placemark/g).length, 700); assert.ok(k.includes("ção &#38; &#60;b&#62;") && !k.includes("<b>"));
  const ge = Buffer.from(require("../web/formatos.js").kmlPintado([{ nome: "APP", cor: "38bdf8", cheio: .4, itens: [{ nome: "rio & <lago>", texto: "x", pols: quadrado(-50, -20) }] }, { nome: "Vazia", cor: "ff0000", itens: [] }, { nome: "Contorno", cor: "ffffff", largura: 3, itens: [{ nome: "c", texto: "", pols: quadrado(-50, -20) }] }], "Um", "Dois")).toString();
  assert.equal(ge.match(/<Folder>/g).length, 2); assert.ok(ge.includes("<color>66f8bd38</color><fill>1</fill>") && ge.includes("<color>00ffffff</color><fill>0</fill>") && !ge.includes("Vazia") && ge.includes("rio &#38; &#60;lago&#62;") && /<range>\d+<\/range>/.test(ge));
  const j = JSON.parse(Buffer.from(await faz("geojson"))); assert.equal(j.features.length, 700); assert.equal(j.features[3].geometry, null); assert.match(Buffer.from(await faz("csv")).toString(), /233/);
});

test("a marca de origem só muda o ponto em que o contorno começa, e o crédito vai dentro de cada arquivo", async () => {
  const F = require("../web/formatos.js"), cod = "SC-4209102-0123456789ABCDEF0123456789ABCDEF", roda = (n, r, cx, cy, sentido = 1) => { const a = Array.from({ length: n }, (_, i) => { const t = sentido * 2 * Math.PI * i / n; return [+(cx + r * Math.cos(t)).toFixed(6), +(cy + r * Math.sin(t) * .8).toFixed(6)] }); return [...a, a[0]] };
  const pols = [[roda(40, .02, -48.9, -26.3), roda(9, .004, -48.9, -26.3, -1)], [roda(25, .01, -48.8, -26.3, -1)]], area = a => { let s = 0; for (let i = 0; i + 1 < a.length; i++) s += a[i][0] * a[i + 1][1] - a[i + 1][0] * a[i][1]; return s }, gira = (a, k) => { const b = a.slice(0, -1); return [...b.slice(k), ...b.slice(0, k), b[k]] };
  const m = F.marcar(pols, cod); m.forEach((q, i) => q.forEach((a, j) => { const o = pols[i][j], k = o.findIndex(p => p.join() === a[0].join()); assert.deepEqual(a, gira(o, k)); assert.ok(Math.abs(area(a) - area(o)) < 1e-9) }));
  assert.deepEqual(m.flat().map(a => a[0]), [[-48.885858, -26.288686], [-48.899305, -26.303151], [-48.79271, -26.294524]]);      // os mesmos três pontos que testes/test_nossocar.py confere em Python
  assert.deepEqual(F.marcar(pols.map(q => q.map(a => gira([...a].reverse(), 3))), cod).flat().map(a => a[0]), m.flat().map(a => a[0]), "não depende de onde começava nem do sentido");
  assert.deepEqual(F.marcar(pols, cod, null), pols); assert.deepEqual(F.marcar(pols, null), pols); assert.equal(F.marcar(null, cod), null); assert.notDeepEqual(F.marcar(pols, cod, "outra"), m);
  const tri = [[[[0, 0], [1, 0], [0, 1], [0, 0]]]]; assert.deepEqual(F.marcar(tri, cod), tri); const laco = [[[[0, 0], [1, 1], [0, 2], [0, 0], [2, -1], [0, 0]]]]; assert.deepEqual(F.marcar(laco, cod), laco);
  const campos = [["codigo", "texto"]], faz = async (t, o) => Buffer.from((await F.montar(t, [{ pols, p: { codigo: cod } }], campos, "teste", "Nota.", o))[1]), credito = "Fonte: Sicar, Ibama e Inpe, via NossoCAR (https://nossocar.github.io/nossocar/)";
  const g = JSON.parse(await faz("geojson")); assert.equal(g.description, credito + ". Nota."); assert.deepEqual(g.features[0].geometry.coordinates.flat().map(a => a[0]), m.flat().map(a => a[0]));
  assert.ok((await faz("kml")).toString().includes(`<description>${credito}. Nota.</description>`)); assert.ok((await faz("gpkg")).includes(credito)); assert.ok((await faz("shp")).includes("LEIA-ME.txt")); assert.equal((await faz("csv")).toString(), `\ufeffcodigo\r\n${cod}\r\n`);
  assert.match(JSON.parse(await faz("geojson", { credito: F.CREDITO_SICAR })).description, /^Fonte: Sicar, via NossoCAR/); assert.deepEqual(JSON.parse(await faz("geojson", { chave: null })).features[0].geometry.coordinates[0][0][0], pols[0][0][0]);
});

test("quem mudou depois da carga do Sicar é medido por nós, com o nome da área e a origem à vista", () => {
  const C = require("../web/credito.js"), R = require("../web/resposta.js"), arq = { ibge: "4200606", k: 2, cod: "AABB", sit: "00", porte: "00", ibama: "2026-12-23", medido: true, app: true, areas: [["uc", "Parque Estadual da Serra", "PES"], ["ti", "Morro Alto", ""]], novos: ["BB"],
    x: { AA: [[0, 25000, 0, 0, 0], 0, 0, 0, 0, [[0, 25000]], 12000], BB: [[0, 40000, 0, 0, 0], 0, 0, 0, 0, [[0, 40000]]] } }, cod = k => "SC-4200606-" + k + "0".repeat(30), a = C.achar(arq, cod("AA")), b = C.achar(arq, cod("BB"));
  assert.deepEqual([a.semTemas, a.medimos, b.semTemas, b.medimos], [false, false, false, true]); assert.equal(C.nomes(a, 1), "Parque Estadual da Serra"); assert.equal(a.recompor, 12000);
  assert.match(C.pontos(b).find(p => p.item === 5).texto, /Parque Estadual da Serra.*Medido pelo NossoCAR/); assert.doesNotMatch(C.pontos(a).find(p => p.item === 5).texto, /Medido pelo NossoCAR/);
  assert.equal(a.semApp, false); arq.x.AA[6] = -1; assert.deepEqual([C.achar(arq, cod("AA")).recompor, C.achar(arq, cod("AA")).semApp], [0, true]); arq.x.AA[6] = 12000;
  arq.x.AA[7] = 2; const v = C.achar(arq, cod("AA")); assert.match(C.pontos(v).find(p => p.item === 5).texto, /o Sicar ainda mostra zero/); assert.match(C.conferidos(v).find(l => l[0] === "Unidade de conservação")[1], /Sicar ainda não mostra/); assert.equal(C.grupo(v), "agora");
  const reg = [cod("AA"), "AT", "IRU", "Aguardando análise", "2020-01-01", null, 1e6, 1e5, null, null, "", null], l = R.linha(reg, a, { municipio: "Águas Mornas", uf: "sc", dia: "2026-12-23", analisado: true });
  assert.deepEqual([l.unidade_conservacao_ha, l.area_protegida, l.app_a_recompor_ha, l.analisado_no_mes, l.uf], [2.5, "Parque Estadual da Serra", 1.2, "sim", "SC"]); assert.ok(R.CAMPOS.every(([c]) => c in l)); assert.equal(R.linha(reg, b, { municipio: "x", uf: "sc" }).app_a_recompor_ha, null); assert.equal(new Set(R.CAMPOS.map(([c, , curto]) => curto || c.slice(0, 10))).size, R.CAMPOS.length);
});

/* Caso real de 31/12/2026, em Brasília: um cadastro cancelado com 9,2 ha embargados respondia "Não" em tudo. O embargo é da terra, não do papel. */
test("cadastro cancelado mostra o embargo da terra, e o que não foi medido nunca vira não", () => {
  const C = require("../web/credito.js"), R = require("../web/resposta.js"), cod = "DF-5300108-" + "A".repeat(32), base = { ibge: "5300108", k: 4, cod: "AAAA", sit: "3", porte: "3", x: {}, ibama: "2026-12-31", medido: true, app: true, cego: 16, areas: [["uc", "Parque Nacional de Brasília", "Parque"]] };
  const le = (ca, mais) => C.achar({ ...base, ca, ...mais }, cod), reg = [cod, "CA", "IRU", "Cancelado por decisão administrativa", "2020-01-01", null, 1e9, 1e6, null, 1e9, ""], linhas = r => Object.fromEntries(C.conferidos(r).map(([a, b, ok]) => [a, [b, ok]])), termos = [["707859-E", "2017-02-22", "", 39984], ["463314-C", "2009-04-02", "", 31092]];
  let r = le({ AAAA: [[0, 4e8, 0], [[2, [2021, 582478]]], 1, 0, [91983, termos, 0, 2], [[0, 4e8]]] }), s = R.montar(reg, r), l = linhas(r);
  assert.equal(s.titulo, "Cadastro cancelado,\nterra embargada"); assert.equal(s.tom, "atencao"); assert.match(s.resumo, /o embargo é da terra e continua\. O Ibama embargou 9,2 hectares da propriedade, com 2 embargos desde abril de 2009/); assert.match(s.muda, /fazer outro cadastro não tira o embargo/); assert.match(s.quem, /707859-E e 463314-C.*órgão ambiental do estado/);
  assert.deepEqual(s.achados[0], ["brasa", "2 embargos do Ibama", "9,2 dos 100.000 hectares. Continua valendo, mesmo com o cadastro cancelado."]); assert.ok(s.achados.some(a => a[1] === "Cadastro cancelado")); assert.deepEqual(R.curta(r), ["brasa", "Cadastro cancelado, Embargo do Ibama, Unidade de conservação, Derrubada depois de 2019"]);
  assert.deepEqual(l["Embargo na lista do Ibama"], ["2 termos, 9,2 ha", false]); assert.deepEqual(l["Área embargada, no Sicar"], ["O Sicar não informa", null]); assert.deepEqual(l["Terras da União"], ["O Sicar não informa", null]); assert.deepEqual(l["Terra indígena"], ["Não", true]); assert.deepEqual(l["Unidade de conservação"], ["40.000 ha, Parque Nacional de Brasília", false]); assert.match(l["Derrubada depois de julho de 2019"][0], /58,2 ha/);
  assert.equal(C.origem("Terra indígena", {}, r), "NossoCAR, com o mapa oficial"); assert.doesNotMatch(C.pontos(r).find(p => p.item === 5).texto, /ainda não recalculou/); const d = R.linha(reg, r, { municipio: "Brasília", uf: "df" }); assert.deepEqual([d.embargo_ibama_ha, d.terra_indigena_ha, d.terra_da_uniao_ha], [9.1983, 0, null]);
  /* embargo por outro motivo também é da terra */
  r = le({ AAAA: [0, 0, 0, 0, [325000, [["XYZ9", "2021-03-02", "o", 325000]], 0, 1]] }); s = R.montar(reg, r); assert.equal(s.titulo, "Cadastro cancelado,\nterra embargada"); assert.match(s.resumo, /por um motivo que não é desmatamento em março de 2021/); assert.equal(R.curta(r)[1], "Cadastro cancelado, Embargo do Ibama");
  /* só um ponto */
  r = le({ AAAA: [0, 0, 0, 0, [0, [], 0, 0, 0, 0, [["P1", "2020-01-02", "d"]]]] }); s = R.montar(reg, r); assert.equal(s.titulo, "Cadastro cancelado,\npode ter embargo"); assert.match(s.quem, /termo P1/);
  /* medido e sem nada */
  r = le({}); s = R.montar(reg, r); assert.equal(s.titulo, "Atenção:\ncadastro cancelado"); assert.match(s.resumo, /Medimos a terra mesmo assim: não há embargo do Ibama desenhado nela.*cerca de 16 em cada 100/); assert.deepEqual(s.achados.filter(a => a[0] === "ok").map(a => a[1]), ["Sem embargo do Ibama", "Sem derrubada depois de julho de 2019", "Fora de terra indígena, quilombo e área de proteção"]); assert.deepEqual(linhas(r)["Embargo na lista do Ibama"], ["Não", true]);
  /* não medido: por falta de desenho, ou porque o arquivo é de antes desta regra */
  for (const q of [le({}, { sem: ["AAAA"] }), le(undefined)]) { s = R.montar(reg, q); assert.match(s.resumo, /Não deu para medir.*Se houver embargo nesta terra, ele continua valendo/); assert.ok(!s.achados.some(a => a[0] === "ok")); assert.deepEqual(C.conferidos(q).filter(x => x[1] === "Não"), []); assert.deepEqual(C.conferidos(q).filter(x => x[2] === true), []); const v = R.linha(reg, q, { municipio: "x", uf: "df" }); assert.ok(["embargo_ibama_ha", "derrubada_apos_2019_ha", "terra_indigena_ha", "unidade_conservacao_ha", "quilombo_ha", "floresta_publica_ha", "terra_da_uniao_ha"].every(k => v[k] === null)) }
  assert.match(R.montar(reg, null).resumo, /Se houver embargo nesta terra, ele continua valendo/);
  /* o cadastro que vale, mas sem desenho que sirva, também não ganha "nenhum problema" */
  const ativo = ["AT", "Aguardando análise"], vivo = C.achar({ ...base, sit: "0", ca: {}, sem: ["AAAA"] }, cod); s = R.montar([cod, ativo[0], "IRU", ativo[1], "2020-01-01", null, 1e6, 1e5, null, null, ""], vivo); assert.deepEqual([s.tom, s.titulo], ["aviso", "Não deu\npara medir"]); assert.ok(!s.achados.some(a => /Sem embargo|Sem derrubada/.test(a[1]))); assert.equal(C.grupo(vivo), "saber"); assert.equal(R.curta(vivo)[1], "Embargo não medido"); assert.deepEqual(linhas(vivo)["Embargo na lista do Ibama"], ["Não medimos", null]);
});

test("analisados: só conta a mudança publicada dentro da janela", () => {
  const l = (publicacao, data, resultado = "publicada") => JSON.stringify({ publicacao, data, resultado }), d = [l(1, "2026-10-01"), l(2, "2026-12-01"), l(3, "2026-12-20"), l(3, "2026-12-21", "sem_mudanca")].join("\n"), r = N.recentes(d, "2026-12-23");
  assert.ok(r.pubs.has(3) && !r.pubs.has(1) && !r.pubs.has(2)); assert.equal(r.desde, "2026-12-01");
});
test("reserva legal e APP: as mesmas camadas na página e no servidor, e os pedaços do mapa cobrem a tela", async () => {
  const V = require("../web/verde.js"), S = await import("../verde/verde.mjs"), Chao = require("../web/chao.js");
  assert.deepEqual(V.CAMADAS, S.CAMADAS); assert.deepEqual(Object.keys(V.APP), Object.keys(S.APP));
  const v = { x: Chao.X(-48.84), y: Chao.Y(-26.3), mpp: 12, cx: 375, cy: 410 }, p = V.pedacos(v, 750, 820), lado = Chao.MUNDO / 2 ** p[0][0];
  for (const [x, y] of [[0, 0], [749, 0], [0, 819], [749, 819]]) { const X = v.x + (x - v.cx) * v.mpp, Y = v.y - (y - v.cy) * v.mpp; assert.ok(p.some(([, i, j]) => X >= i * lado - Chao.MUNDO / 2 && X < (i + 1) * lado - Chao.MUNDO / 2 && Y <= Chao.MUNDO / 2 - j * lado && Y > Chao.MUNDO / 2 - (j + 1) * lado)) }
  assert.ok(p.length <= 9); assert.deepEqual(V.pedacos({ ...v, mpp: 40 }, 750, 820), [], "de longe, nada é pedido");
  const q = S.codificar([[[[-48.84, -26.3], [-48.83, -26.3], [-48.83, -26.31], [-48.84, -26.3]]]]), g = V.grupos({ camadas: [["arl_proposta", 5000, q], ["app_vereda", 100, q], ["app_banhado", 100, q]] }, N.decodificar, () => 150);
  assert.deepEqual([g.reserva.m2, g.reserva.cerca, g.app.m2, g.app.cerca, V.lista(g.app.tipos)], [5000, false, 150, true, "vereda e banhado"]); assert.equal(V.grupos({ camadas: [] }, N.decodificar).reserva, null);
  const u = new URL(V.figura("app", [0, 0, 1, 1], 512, 512, "SC-4209102-0123456789ABCDEF0123456789ABCDEF")); assert.equal(u.searchParams.get("cql_filter").split(";").length, u.searchParams.get("layers").split(",").length);
});
test("o que mudou num cadastro: junta o dia, diz a derrubada na terra que saiu e não repete a área", () => {
  const R = require("../web/resposta.js"), c = "SC-4209102-A", dias = new Map([[2, "2026-12-22"], [3, "2026-12-23"]]);
  const h = R.historia(c, [[2, c, "situacao", "PE", "AT"], [3, c, "area", 5e6, 2e6], [3, c, "condicao", "Em análise", "Aguardando análise"], [3, "SC-4209102-B", "novo", null, 1]], [[3, "x", 5e6, 3e6, 50]], [[c, 3, 2e6, 0, [2010, 2022], 3e6]], dias);
  assert.deepEqual(h.map(x => x.dia), ["2026-12-23", "2026-12-22"]); assert.equal(h[0].textos.length, 2);
  assert.equal(h[0].textos[0], "O contorno mudou: saíram 300 hectares. Na terra que saiu, o satélite viu 200 hectares de derrubada entre 2010 e 2022."); assert.equal(h[1].textos[0], "A situação passou de Pendente para Ativo.");
  assert.deepEqual(R.historia(c, [], [[1, "x", 1, 1, 1]], [], dias), [], "sem dia conhecido, não aparece");
});
test("diário: soma os estados, põe o embargo na frente e desenha os dois contornos", () => {
  const D = require("../web/diario.js"), e = (uf, fora, mais) => ({ uf, data: "2027-01-05", de: "2026-12-22", novo: [2, 3e4], saiu: [0, 0], cancelado: [0, 0], situacao: { "PE>AT": 3 }, analisados: 1, sem_pendencia: 0, voltaram: 2, novos: { conferir: 1, documento: 0, lista: [] }, redesenho: [1, 5, 6], embargo: [0, 0], derrubada: [0, 0], fora_n: fora.length, fora, municipios: [["X", "1", 4]], ...mais });
  const q = "_seK_seK_seK?_seK_seK~reQ~reQ", t = D.somar([e("PA", [["PA-1", "Portel", 0, 0, 9e5, [2010], 2e6, 1e6, 1e6]]), e("MT", [["MT-1", "Juína", 6e4, 0, 0, [], 3e6, 1e6, 2e6, [q, q]]], { de: "2026-12-20" }), e("PA", [])]);
  assert.deepEqual([t.ufs.size, t.novo[0], t.mudaram, t.fora_n, t.de, t.fora[0].cod], [2, 6, 9, 2, "2026-12-20", "MT-1"]); assert.match(D.frase(t), /^6 cadastros novos, 3 contornos refeitos, 9 mudanças de situação e 3 cadastros analisados\.$/);
  assert.equal(D.historia(t.fora[0]), "O imóvel passou de 300 hectares para 100 hectares. Na terra que saiu há 6 hectares com embargo do Ibama."); assert.match(D.selo(t.fora[0]), /class="emb"[^>]+M/); assert.equal(D.selo(t.fora[1]), "");
  const tres = new Set(["PA", "MT", "SC"]), vinteESeis = new Set(Array.from({ length: 26 }, (_, i) => "U" + i));
  assert.equal(D.alcance(tres, ["PA"], {}), "Até agora, 3 estados de 27"); assert.equal(D.alcance(vinteESeis, ["BA"], { BA: "Bahia" }), "Os 27 estados, um sem mudança (Bahia)");
  assert.equal(D.alcance(tres, ["BA", "AC"], { BA: "Bahia", AC: "Acre" }), "Até agora, 5 estados de 27, 2 sem mudança (Bahia, Acre)");
});

test("cada fato diz de onde vem e de quando é, sem inventar data que falta", () => {
  const C = require("../web/credito.js"), F = C.datas({ total: { ibama_em: "2026-12-23", carga: "2026-12-17" }, fontes: { florestas: ["2025/2", "x"], lista_inpe: ["2026-12-21", "x"] } }, { lido: "2026-12-24T01:30:00Z" }, { data: "2026-12-24" });
  assert.equal(C.origem("Embargo do Ibama", F), "Ibama, lista de 23/12/2026"); assert.equal(C.origem("Embargo na lista do Ibama", F), "Ibama, lista de 23/12/2026"); assert.equal(C.origem("Um embargo encosta na divisa", F), "Ibama, lista de 23/12/2026");
  for (const t of ["Terra indígena", "Área embargada, no Sicar", "Embargo, só no cadastro do CAR", "Terras da União", "Beira de rio ou nascente para recuperar"]) assert.equal(C.origem(t, F), "Sicar, cruzamento de 17/12/2026");
  assert.equal(C.origem("Floresta pública sem destinação", F), "Serviço Florestal Brasileiro, cadastro de 2025/2"); assert.equal(C.origem("Vegetação derrubada", F), "Inpe, lista de 21/12/2026"); assert.equal(C.origem("Situação no cadastro", F), "Sicar, lido em 23/12/2026");
  const S = C.datas(null, null, null); assert.equal(C.origem("Embargo do Ibama", S), "Ibama, lista"); assert.equal(C.origem("Situação no cadastro", S), "Sicar, base");
  // todo item que a ficha mostra tem uma fonte com data
  const R = require("../web/resposta.js"), r = { codigo: "RR", sit: "AT", porte: 3, ibama: "2026-12-23", temas: [5e4, 5e4, 5e4, 39600, 800], prodes: [[0, [2020, 90000]]], acima: true, oficial: 0, areas: [], alem: 0, floresta: 9e4, recompor: 900, semApp: false };
  for (const [t] of C.conferidos(r)) assert.match(C.origem(t, F), /\d{4}/, t); for (const k in R.ESTRANHO) assert.equal(C.origem(R.ESTRANHO[k][0], F), "Sicar, lido em 23/12/2026");
});

test("arquivo que o servidor falhou em entregar é pedido mais uma vez, e só uma", async () => {
  const faz = (respostas, rede = false) => { const pedidos = []; return [pedidos, N.segundaChance(async u => { pedidos.push(u); const x = respostas[pedidos.length - 1]; if (x === 0) throw TypeError("rede"); return { status: x } }, "https://a.io", 1, () => rede)] };
  for (const [respostas, fim, quantos, u = "d/1.json", o] of [[[200], 200, 1], [[503, 200], 200, 2], [[0, 200], 200, 2], [[503, 503, 200], 503, 2], [[404], 404, 1], [[429], 429, 1],
    [[503], 503, 1, "https://b.io/x"], [[503, 200], 200, 2, "https://a.io/x"], [[503], 503, 1, "x", { method: "POST" }], [[503], 503, 1, "x", { signal: 1 }]]) {
    const [p, busca] = faz(respostas); assert.equal((await busca(u, o)).status, fim); assert.equal(p.length, quantos, JSON.stringify([respostas, u, o]));
  }
  const [p, busca] = faz([0, 200], true); await assert.rejects(busca("x"), /rede/); assert.equal(p.length, 1);        // sem internet não espera
});

test("relatório em PDF: abre, leva a prova dentro e não perde nenhum texto", async () => {
  const Rel = require("../web/relatorio.js"), S = require("../web/satelite.js"), QR = require("../web/qr.js"), zlib = require("node:zlib"), le_ = n => { const b = fs.readFileSync(path.join(__dirname, `../web/fontes/${n}.woff`)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
  const quadra = [[[[-50, -27], [-49.99, -27], [-49.99, -26.99], [-50, -26.99], [-50, -27]]]], linhas = n => Array.from({ length: n }, (_, i) => [`Conferência número ${i}`, "Não, “ação” em 1.234,5 ha", [true, false, null, "info"][i % 4], "Fonte de 1º de março"]);
  const base = { nome: "Relatório", criado: "20261224210000Z", feito: "24/12/2026, às 18h45, hora do aparelho", tom: "atencao", titulo: "Atenção:\ntem embargo", resumo: "Um resumo com ç, ã e é.", muda: "Muda isto.", quem: "O dono.", pols: quadra, velho: quadra, formas: { embargo: [["x", quadra]], app: quadra }, credito: "Foto", dados: [["Código do CAR", "SC-0000000-" + "A".repeat(32)]], achados: [["ruim", "Embargo do Ibama", "2 hectares", "Ibama"]], conferidos: linhas(11), pontos: [["Título", "Texto."]], historia: [["1º de março", "Mudou."]], tempo: { datas: [["Março de 2016", "O Ibama embarga esta terra.", "O embargo proíbe usar a área."]], nota: "Não entra na prova." }, fora: [["Trabalho escravo.", "A lista é por CPF."]], prova: { dados: { registro: ["SC", "ação"], n: 1 }, url: "https://nossocar.github.io/nossocar/painel.html?uf=sc#c=x", itens: [["Em papel:", "aponte a câmera."]] }, rodape: "Informativo.", final: "Imóvel AAAAAA" };
  const letras = { titulo: le_("titulo"), texto: le_("texto"), forte: le_("forte") };
  for (const [d, folhas] of [[base, 2], [{ ...base, pols: null, velho: null, formas: {}, conferidos: linhas(60) }, 4]]) {
    const b = Buffer.from(await Rel.montar(d, { letras, satelite: S, qr: QR })), s = b.toString("latin1"); assert.ok(s.startsWith("%PDF-1.7") && s.trimEnd().endsWith("%%EOF"));
    assert.deepEqual(JSON.parse(await Rel.prova(new Uint8Array(b))), d.prova.dados); assert.equal((s.match(/\/Type\/Page\//g) || []).length, folhas);
    const ini = +/startxref\n(\d+)/.exec(s)[1]; assert.equal(s.slice(ini, ini + 4), "xref"); for (const [i, l] of [...s.slice(ini).matchAll(/^(\d{10}) 00000 n/gm)].entries()) assert.ok(s.startsWith(`${i + 1} 0 obj`, +l[1]));
    /* o texto das páginas, lido de volta pela tabela que os leitores usam para copiar */
    const fluxos = [...s.matchAll(/<<([^>]*)\/Length (\d+)>>\nstream\n/g)].filter(m => /FlateDecode/.test(m[1])).map(m => zlib.inflateSync(b.subarray(m.index + m[0].length, m.index + m[0].length + +m[2])).toString("latin1")), mapas = fluxos.filter(t => t.includes("beginbfchar")).map(t => new Map([...t.matchAll(/<(\w{4})> <(\w{4})>/g)].map(m => [m[1], String.fromCharCode(parseInt(m[2], 16))]))), tudo = fluxos.filter(t => t.includes(" Tj ET")).join("\n");
    const lido = [...tudo.matchAll(/BT \/([TNC]) .*?<(\w*)> Tj/g)].map(m => m[2].match(/.{4}/g)?.map(g => mapas["TNC".indexOf(m[1])].get(g)).join("")).join(" "); for (const t of ["Atenção: tem embargo", "“ação”", "1º de março", "Março de 2016.", "O Ibama embarga esta terra.", "Não entra na prova.", `Conferência número ${d.conferidos.length - 1}`, `página ${folhas} de ${folhas}`]) assert.ok(lido.includes(t), t);
  }
  assert.equal(await Rel.prova(new TextEncoder().encode("%PDF-1.4 outro")), null);
});

test("sem as listas públicas, a linha do imóvel não diz que ele sumiu da base", () => {
  const R = require("../web/resposta.js"); assert.deepEqual(R.curta(null, true), ["nao", "Listas públicas ainda não conferidas"]); assert.deepEqual(R.curta(null), ["nao", "Não está na base publicada"]);
  const t = R.montar(["AL-2700300-" + "0".repeat(32), "AT", "IRU", "Aguardando análise", "", "", 100000, 1, null], null, []); assert.equal(t.tom, "neutro"); assert.match(t.resumo, /ainda não estão prontas/);
});

test("o caminho para o calendário das leituras está sempre na entrada", () => {
  const h = fs.readFileSync(path.join(__dirname, "../web/index.html"), "utf8"), a = h.match(/<a id="fresco"[^>]*>[^<]+<\/a>/); assert.ok(a && !/hidden/.test(a[0]) && a[0].includes("funcionamento.html"));
});

test("embargo diz as exceções da regra, e assentamento não é tratado como dono único", () => {
  const C = require("../web/credito.js"), R = require("../web/resposta.js"), cod = "RO-1100015-" + "A".repeat(32), reg = tipo => [cod, "AT", tipo, "Aguardando análise", 0, 0, 1e6, 1e4, 1];
  const r = (porte, mais = {}) => ({ ibama: "2026-12-23", areas: [], recompor: 0, alem: 0, embargo: null, floresta: 0, beira: [0, 0], codigo: cod, sit: "AT", porte, temas: [0, 0, 0, 0, 0], prodes: [], acima: false, oficial: 0, ...mais }), emb = { embargo: { m2: 4e4, n: 1, termos: [{ termo: "X1", dia: "2020-01-01", tipo: "d", m2: 4e4 }] } };
  const um = R.montar(reg("IRU"), r(0, emb)), col = R.montar(reg("AST"), r(3, emb)), limpo = R.montar(reg("IRU"), r(0));
  assert.match(um.muda, /não pode dar crédito rural\. Há exceções.*30\/06\/2027.*5%/); assert.match(col.muda, /só na área embargada e para quem causou/); assert.doesNotMatch(col.muda, /o banco não pode/); assert.doesNotMatch(col.resumo + col.quem, /propriedade|[Oo] dono/);
  assert.equal(limpo.tom, "certo"); assert.match(limpo.resumo, /sem desenho, cerca de 4 em cada 10/);
  assert.match(C.pontos(r(3, emb))[0].texto, /item 13/); assert.match(C.pontos(r(0, emb))[0].texto, /item 12/);
});

test("embargo que é só um ponto pede para conferir, e nunca vira impedimento nem 'nenhum problema'", () => {
  const C = require("../web/credito.js"), R = require("../web/resposta.js"), cod = "AC-1200104-" + "A".repeat(32), x = [0, 0, 0, 0, [0, [], 0, 0, 0, 0, [["X1-E", "2020-01-02", "d"]]]];
  const arq = (linha, mais = {}) => ({ ibge: "1200104", k: 10, cod: "A".repeat(10), sit: "0", porte: "0", x: linha ? { AAAAAAAAAA: linha } : {}, ibama: "2026-12-23", ...mais }), reg = [cod, "AT", "IRU", "Aguardando análise", 0, 0, 1e6, 1e4, 1];
  const r = C.achar(arq(x, { cego: 17 }), cod), s = R.montar(reg, r); assert.equal(C.grupo(r), "saber"); assert.equal(s.tom, "aviso"); assert.match(s.titulo, /pode ter embargo/); assert.match(s.quem, /X1-E/); assert.ok(!s.achados.some(a => a[1] === "Sem embargo do Ibama"));
  assert.ok(C.conferidos(r).some(l => l[1] === "Só um ponto, sem a área" && l[2] === null)); assert.match(C.csv([{ codigo: cod, r }]), /bom saber/);
  const limpo = R.montar(reg, C.achar(arq(0, { cego: 17 }), cod)); assert.equal(limpo.tom, "certo"); assert.match(limpo.resumo, /sem dizer onde, cerca de 17 em cada 100/); assert.match(R.montar(reg, C.achar(arq(0), cod)).resumo, /cerca de 4 em cada 10/);
  assert.match(R.montar(["AC-1200104-" + "A".repeat(32), "AT", "AST", "Aguardando análise", 0, 0, 1e6, 1e4, 1], C.achar(arq(x, { porte: "3" }), cod)).muda, /só na área embargada/);
});

test("o véu azulado da foto de 2018 sai sem esconder derrubada", () => {
  const Chao = require("../web/chao.js"), px = (n, f) => Uint8ClampedArray.from({ length: n * 4 }, (_, i) => i % 4 === 3 ? 255 : f(Math.floor(i / 4))[i % 4]), mata = [20, 45, 25], azul = [30, 60, 55], pasto = [150, 130, 120];
  const campo = i => i % 10 < 5 ? azul : pasto, limpa = i => i % 10 < 5 ? mata : pasto, r = Chao.veu(px(7000, campo), px(7000, limpa)), passa = c => c.map((x, i) => Math.round(x * r[i][0] + r[i][1]));
  assert.deepEqual(passa(azul), mata); assert.deepEqual(passa(pasto), pasto);      // some o véu, e o que era claro continua igual
  assert.equal(Chao.veu(px(7000, () => mata), px(7000, i => i % 10 < 8 ? pasto : mata)), null);      // 80% derrubado: nada a descontar
});

test("história: cada envio, embargo e derrubada na sua data, com frases pelas mesmas regras", () => {
  const H = require("../web/historia.js"), q = (x, y, l, a = l) => [[[[x, y], [x + l, y], [x + l, y + a], [x, y + a], [x, y]]]], hec = m => `${Math.round(m / 1e4)} ha`, hoje = "2026-12-29";
  const antes = q(-50, -3, .02), agora = q(-50, -3, .02, .01), topo = q(-50, -2.99, .02, .01), m = H.area(antes), base = { atual: { criado: "2021-09-25", atualizado: "2026-12-22", m2: m / 2, pols: agora }, hoje };
  assert.ok(Math.abs(m / 1e4 - 492.4) < 1, "20 milésimos de grau no equador dão uns 492 ha: " + m / 1e4);
  /* a terra embargada e a derrubada recente ficam na metade que saiu */
  const r = H.montar({ versoes: [["2018-09-27", m, antes], ["2020-09-23", m, antes], ["2021-09-25", m, antes]], ...base, embargos: [["A", topo, "2016-03-28"], ["B", topo, "2925-09-25"], ["C", q(-49, -3, .01), "2019-01-01"]], desmate: [[2022, q(-50, -2.985, .0005)], [2023, q(-50, -2.985, .002)]] }, hec), p = r.passos;
  assert.deepEqual(p.map(x => [x.curto, x.tipo]), [["2016", "embargo"], ["2018", "primeiro"], ["2020", "igual"], ["2021", "igual"], ["2023", "derrubada"], ["2026", "mudou"]]); assert.equal(r.envios, 4);
  assert.equal(p[0].contorno, null); assert.equal(p[0].numeros[0], null); assert.match(p[0].texto, /Ainda não havia cadastro/); assert.match(p[1].texto, /Já havia cerca de 246 ha com embargo dentro dele/); assert.equal(p[5].titulo, "O contorno encolhe");
  assert.match(p[5].texto, /^O cadastro passa de 492 ha para 246 ha\. Na terra que saiu há cerca de 246 ha com embargo e cerca de 5 ha de derrubada depois de julho de 2019\.$/); assert.ok(p[5].numeros[1] < 1000 && p[5].numeros[2] < 1000); assert.deepEqual(p.map(x => x.foto), [2016, 2018, 2020, 2021, 2023, 2025]);
  assert.deepEqual(p[5].nomes.map(n => n[0]), ["Saiu do cadastro", "Cadastro de hoje"]); assert.ok(p[5].nomes[0][2] > -2.99 && p[5].nomes[1][2] < -2.99, "cada nome cai no seu pedaço");
  /* sem as listas, nada se diz sobre a terra que saiu; com elas vazias, diz que não havia nada */
  const v = [["2018-09-27", m, antes]]; assert.doesNotMatch(H.montar({ versoes: v, ...base, embargos: null, desmate: [] }, hec).passos.at(-1).texto, /embargo/); assert.match(H.montar({ versoes: v, ...base, embargos: [], desmate: [] }, hec).passos.at(-1).texto, /não há embargo nem derrubada recente nas listas/);
  /* um embargo sem dia certo só conta no cadastro de hoje */
  const s = H.montar({ versoes: v, ...base, embargos: [["B", antes, ""]], desmate: [] }, hec).passos; assert.deepEqual(s.map(x => x.tipo), ["primeiro", "mudou"]); assert.equal(s[0].numeros[1], 0); assert.ok(s[1].numeros[1] > 2e6);
  /* o Sicar já guardou o envio que a base ainda chama de atual; e um cadastro que nunca mudou */
  assert.deepEqual(H.montar({ versoes: [["2018-09-27", m / 2, agora]], atual: { criado: "2018-09-27", atualizado: null, m2: m / 2, pols: agora }, hoje }, hec).passos.map(x => x.dia), ["2018-09-27"]);
  const so = H.montar({ versoes: [], atual: { criado: "2019-02-01", atualizado: null, m2: m, pols: antes }, hoje }, hec).passos; assert.equal(so.length, 1); assert.equal(so[0].rotulo, "1º de fevereiro de 2019"); assert.equal(so[0].titulo, "Chega o cadastro");
  /* embargo depois do cadastro, dois termos perto um do outro contam juntos; muitos envios iguais viram um passo */
  const t = H.montar({ versoes: Array.from({ length: 9 }, (_, i) => [`201${i}-05-05`.replace("2010", "2010"), m, antes]), atual: { criado: "2020-01-01", atualizado: null, m2: m, pols: antes }, embargos: [["A", topo, "2020-03-01"], ["B", topo, "2020-04-01"]], desmate: [], hoje }, hec).passos;
  assert.deepEqual(t.map(x => x.tipo), ["primeiro", "igual", "embargo"]); assert.match(t[1].titulo, /9 vezes, igual/); assert.match(t[2].texto, /^Os 2 embargos cobrem 246 ha, 50% do cadastro/); assert.equal(t[2].rotulo, "De março a abril de 2020");
  assert.equal(H.montar({ versoes: [["2018-01-01", m, q(-40, -3, .02)]], ...base, embargos: [], desmate: [] }, hec).passos.at(-1).titulo, "O desenho muda de lugar");
});

test("história: a data é a do embargo que pega o imóvel, o ano de 2019 não se contradiz e o vizinho não entra na conta de um imóvel grande", () => {
  const H = require("../web/historia.js"), q = (x, y, l, a = l) => [[[[x, y], [x + l, y], [x + l, y + a], [x, y + a], [x, y]]]], hec = m => `${(m / 1e4).toFixed(1)} ha`, hoje = "2026-12-29";
  /* o imóvel encolheu em 2023: o embargo de dezembro de 2026 só pega a terra que já tinha saído */
  const antes = q(-50, -3, .02), agora = q(-50, -3, .02, .01), base = { versoes: [["2018-09-27", H.area(antes), antes]], atual: { criado: "2023-05-01", atualizado: null, m2: H.area(agora), pols: agora }, hoje };
  const e = H.montar({ ...base, embargos: [["DENTRO", q(-50, -3, .002), "2026-07-14"], ["FORA", q(-50, -2.985, .002), "2026-09-29"], ["FORA2", q(-50, -2.984, .002), "2026-12-04"]], desmate: [] }, hec).passos.filter(x => x.tipo === "embargo");
  assert.deepEqual(e.map(x => [x.dia, x.rotulo]), [["2026-07-14", "14 de julho de 2026"]]); assert.match(e[0].texto, /^O embargo cobre 4\.9 ha/);
  /* a derrubada do ano de 2019 que está na lista é de agosto em diante */
  const d = H.montar({ ...base, embargos: [], desmate: [[2019, q(-50, -3, .002)], [2022, q(-50, -2.997, .002)]] }, hec).passos.filter(x => x.tipo === "derrubada");
  assert.deepEqual(d.map(x => [x.dia, x.rotulo]), [["2019-08-01", "Ano de 2019"], ["2022-07-31", "Ano de 2022"]]); for (const x of d) assert.doesNotMatch(x.texto, /até julho/); assert.match(d[0].texto, /no levantamento de 2019/);
  /* 22 km de altura: uma mancha de 40 m encostada por fora não vira derrubada, e a de dentro sai com a área certa */
  const g = q(-68, -9.8, .2), m = H.montar({ versoes: [], atual: { criado: "2018-01-01", atualizado: null, m2: H.area(g), pols: g }, embargos: [], desmate: [[2026, q(-67.99, -9.80036, .004, .00036)], [2025, q(-67.9, -9.7, .003)]], hoje }, hec).passos;
  assert.deepEqual(m.map(x => x.curto), ["2018", "2025"]); assert.ok(Math.abs(m[1].numeros[2] / H.area(q(-67.9, -9.7, .003)) - 1) < .03);
});

test("o cartão do mapa cabe na tela do telefone, com o Abrir à vista", () => {
  const h = fs.readFileSync(path.join(__dirname, "../web/index.html"), "utf8"), r = h.match(/#dica\{position[^}]*\}/)[0]; assert.match(r, /max-width:min\(\d+px,calc\(100vw - 24px\)\)/); assert.doesNotMatch(r, /nowrap/);
});

test("a lista de códigos aceita o código sem hífens, com espaços ou com os pontos do recibo", () => {
  const h = "CC1D6B6ECF574001A0DC3230821ECCFC", certo = `PA-1505809-${h}`, ponto = h.match(/.{4}/g).join(".");
  for (const t of [certo, certo.toLowerCase(), `PA1505809${h}`, `pa1505809${h.toLowerCase()}`, `PA 1505809 ${h}`, `PA - 1505809 - ${h}`, `PA–1505809–${h}`, `PA-1505809-${ponto}`, `PA.1505809.${ponto}`, `PA\t1505809\t${h}`, `Recibo: PA1505809${h}.`]) assert.deepEqual(N.lerLista(t), [certo], t);
  const outro = `SC-4209102-${"0A".repeat(16)}`; assert.deepEqual(N.lerLista(`PA1505809${h}\n${outro}\r\n${certo};lixo`), [certo, outro]);
  assert.deepEqual(N.lerLista(`SC1505809${h}`), [], "a sigla não é a do número"); assert.deepEqual(N.lerLista(`PA1505809${h}00AA`), [], "comprido demais"); assert.deepEqual(N.lerLista(`PA1505809${h.slice(1)}`), [], "falta uma letra"); assert.deepEqual(N.lerLista("ab".repeat(64)), []);
});

test("a busca explica o que fazer com CPF, CNPJ, outro número e nome de propriedade, sem confundir com coordenada", () => {
  const L = require("../web/lugar.js");
  for (const t of ["123.456.789-00", "12345678900", "CPF 123.456.789-00", "123 456 789 00", "CPF: 12345678900"]) { assert.match(L.numero(t), /um CPF/, t); assert.equal(L.entender(t), null, t) }
  for (const t of ["12.345.678/0001-90", "12345678000190"]) { assert.match(L.numero(t), /um CNPJ/, t); assert.equal(L.entender(t), null, t) }
  assert.match(L.numero("950.123.456.789-0"), /não é o código/); assert.match(L.numero("1505809"), /não é o código/);
  for (const t of ["", "Santarém PA", "Sorriso", "-26.3045, -48.8487", "26°18'16\"S 48°50'55\"W", "1000", "acima de 1000 ha em Sorriso", "PA-1505809-CC1D6B6E", "PA1505809CC1D6B6ECF574001A0DC"]) assert.equal(L.numero(t), "", t);
  for (const t of ["fazenda santa maria", "faz. boa vista", "sitio sao jose", "a fazenda do lago"]) assert.ok(L.fazenda(t), t);
  for (const t of ["fazendas em sorriso", "fazenda em sorriso", "fazenda acima de 500 ha em sorriso", "santa maria", "sorriso"]) assert.ok(!L.fazenda(t), t);
});

test("a floresta pública que impede o crédito não aparece em verde", () => {
  const R = require("../web/resposta.js"), h = fs.readFileSync(path.join(__dirname, "../web/index.html"), "utf8"), e = fs.readFileSync(path.join(__dirname, "../web/entrada.js"), "utf8");
  assert.match(h, /i\.floresta\{[^}]*#c01f3c/); assert.match(e, /\["floresta", "rgba\(206,32,64,"/); assert.match(fs.readFileSync(path.join(__dirname, "../web/resposta.js"), "utf8"), /\["floresta", "Floresta pública sem destinação"/); assert.ok(R);
});

test("no celular, cada página do painel tem a volta à vista, e a aba diz onde a pessoa está", () => {
  const p = fs.readFileSync(path.join(__dirname, "../web/painel.html"), "utf8"), a = fs.readFileSync(path.join(__dirname, "../web/app.js"), "utf8");
  assert.match(p, /<a id="topo" href="\.\/" hidden>/); assert.match(p, /Voltar ao NossoCAR<\/a>/); assert.match(a, /\$\("topo"\)\.hidden = aba === "mapa"/);
  assert.match(a, /document\.title = /); for (const f of ["diario", "dados", "funcionamento", "o-que-faz"]) assert.match(fs.readFileSync(path.join(__dirname, `../web/${f}.html`), "utf8"), /<title>[^<|]+ \| NossoCAR<\/title>/, f);
});

test("o mapa leve desenha o mesmo: triângulos certos, desenho cruzado não trava, e de longe só somem vértices que a tela não mostra", () => {
  const m = fs.readFileSync(path.join(__dirname, "../web/mapa3d.js"), "utf8"), e = fs.readFileSync(path.join(__dirname, "../web/entrada.js"), "utf8");
  const tri = new Function(m.match(/function triangular\(p\) \{[\s\S]*?\n  \}\n/)[0] + "return triangular")(), area = (p, r) => { let s = 0; for (let i = 0; i < r.length; i += 3) { const [a, b, c] = [p[r[i]], p[r[i + 1]], p[r[i + 2]]]; s += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2 } return s };
  assert.equal(area([[0, 0], [4, 0], [4, 4], [0, 4]], tri([[0, 0], [4, 0], [4, 4], [0, 4]])), 16); const L = [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]]; assert.equal(tri(L).length, 12); assert.equal(area(L, tri(L)), 7);
  const no = Array.from({ length: 600 }, (_, i) => [Math.sin(i * 2.4) * (1 + i % 7), Math.cos(i * 1.7) * (1 + i % 5)]), t0 = performance.now(); tri(no); assert.ok(performance.now() - t0 < 1500, "um desenho que cruza a si mesmo não pode prender a tela");
  const leve = new Function(e.match(/const viaLeve = [\s\S]*?\n\};\n/)[0] + "return viaLeve")(), p = () => { const l = []; return { l, moveTo: (x, y) => l.push([x, y]), lineTo: (x, y) => l.push([x, y]), closePath: () => l.push("z") } };
  const roda = Array.from({ length: 361 }, (_, i) => [1000 * Math.cos(i * Math.PI / 180), 1000 * Math.sin(i * Math.PI / 180)]), a = p(); leve(a, [[roda]], 100); assert.ok(a.l.length < 70 && a.l.length > 40); assert.equal(a.l.at(-1), "z");
  const caixa = [[0, 0], [9, 0], [9, 9], [0, 9], [0, 0]], b = p(); leve(b, [[caixa]], 100); assert.equal(b.l.length, 6, "quem tem poucos vértices fica inteiro"); const mini = p(); leve(mini, [[roda.map(([x, y]) => [x / 1e3, y / 1e3])]], 100); assert.ok(mini.l.length >= 3, "o muito pequeno não some");
});

test("reserva, APP e beira de rio de antes da mudança do contorno são ditas como de antes", () => {
  const V = require("../web/verde.js"), C = require("../web/credito.js"); global.Credito = C; const R = require("../web/resposta.js");
  /* Caso real de 30/12/2026: 2.250 ha de reserva, da versão de 17/12, num imóvel que passou de 11.250 para 1.032 ha. A página dizia 218% do imóvel. */
  const h = R.historia("X", [], [[8, "", 0, 102180000, 28200]], [], new Map([[8, "2026-12-30"]])); assert.equal(h[0].contorno, 102180000);
  assert.equal(V.doAnterior(h, "2026-12-17"), true); assert.equal(V.doAnterior(h, "2027-01-10"), false, "quando o Sicar recalcular, volta a porcentagem"); assert.equal(V.doAnterior([], "2026-12-17"), false); assert.equal(V.doAnterior(h, null), false);
  assert.equal(V.doAnterior([{ dia: "2026-12-30", textos: ["A situação passou"] }], "2026-12-17"), false, "só a situação mudou");
  const arq = { k: 2, cod: "AABB", sit: "00", porte: "00", ibama: "2026-12-30", medido: true, app: true, novos: ["BB"], x: { AA: [0, 0, 0, 0, 0, 0, 44400], BB: [0, 0, 0, 0, 0, 0, 44400] } }, r = k => C.achar(arq, "SC-4200000-" + k + "0".repeat(30));
  const linha = x => C.conferidos(x).find(l => /Beira de rio/.test(l[0]))[1]; assert.doesNotMatch(linha(r("AA")), /antes/); assert.match(linha(r("BB")), /4,44 ha, antes da última mudança/);
  for (const f of ["entrada.js", "app.js"]) assert.match(fs.readFileSync(path.join(__dirname, "../web/" + f), "utf8"), /Verde\.doAnterior\(/, f);
});
test("a terra que saiu é dita na mesma medida no diário, na ficha e na linha do tempo, sem mexer no arquivo do dia", () => {
  const R = require("../web/resposta.js"), H = require("../web/historia.js"), D = require("../web/diario.js"), q = (x, y, l) => [[[[x, y], [x + l, y], [x + l, y + l], [x, y + l], [x, y]]]];
  /* o que a conta antiga dava, na esfera, contra a da linha do tempo, no elipsoide */
  for (const [uf, lat] of [["PA", -2], ["MT", -13], ["RS", -30]]) { const p = q(-52, lat, .02), esfera = .0004 * (Math.PI / 180) ** 2 * 6371008.8 ** 2 * Math.cos((lat + .01) * Math.PI / 180), certo = H.area(p); assert.ok(Math.abs(R.noElipsoide(esfera, uf, "2026-12-23") / certo - 1) < 4e-4, uf) }
  assert.equal(R.noElipsoide(1e6, "PA", "2026-12-31"), 1e6, "depois do conserto, nada muda"); assert.equal(R.noElipsoide(0, "PA", "2026-12-23"), 0);
  const dia = data => D.somar([{ uf: "PA", data, de: "2026-12-22", novo: [0, 0], saiu: [0, 0], cancelado: [0, 0], situacao: {}, analisados: 0, sem_pendencia: 0, voltaram: 0, novos: { conferir: 0, documento: 0, lista: [] }, redesenho: [1, 3e6, 0], embargo: [1, 2241000], derrubada: [0, 0], fora_n: 1, fora: [["PA-1", "Portel", 2241000, 0, 0, [], 5470000, 2290000, 3180000]], municipios: [] }]);
  assert.match(D.historia(dia("2026-12-23").fora[0]), /^O imóvel passou de 547 hectares para 229 hectares\. Na terra que saiu há 223 hectares/); assert.equal(R.hec(dia("2026-12-23").embargo[1]), "223 hectares"); assert.equal(dia("2026-12-23").embargo[0], 1);
  assert.match(D.historia(dia("2026-12-31").fora[0]), /há 224 hectares/);
});
test("terra da União maior que o imóvel é dita como número do Sicar, não como fato", () => {
  const R = require("../web/resposta.js"), reg = a => ["SC-4209102-A", "AT", "IRU", "Aguardando análise", "2015-01-01", null, a, 1, null], r = { sit: "AT", porte: 0, temas: [0, 0, 0, 0, 103000], prodes: [], oficial: 0, acima: false, embargo: null, floresta: 0, beira: [0, 0], pontos: [], areas: [], recompor: 0, ibama: "2026-12-30", alem: 0 };
  const t = a => R.montar(reg(a), r).achados.find(x => x[1] === "Terra da União")[2]; assert.equal(t(500), "O Sicar anota 10,3 hectares, mais do que a área do imóvel, e não explica a diferença. Vale confirmar no órgão ambiental. Sozinho, isso não impede o crédito.");
  assert.equal(t(2e6), "10,3 hectares, segundo o cadastro do CAR. Sozinho, isso não impede o crédito.");
});
