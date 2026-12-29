"use strict";
/* A história de um cadastro, em datas: cada envio que o Sicar guarda, os embargos do Ibama e a derrubada vista pelo Inpe.
   Aqui só há contas e frases, sempre pelas mesmas regras. Quem desenha é entrada.js. O sistema diz o que mudou, nunca o motivo. */
const Historia = (() => {
  const RAIO = 6378137, E2 = .0066943800229, G = Math.PI / 180, LINHAS = 400, FINO = 10 / 110574, POUCO = 1000, IGUAL = .005, FOTOS = [2016, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
  const MESES = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(" ");
  const longa = d => `${+d.slice(8, 10) === 1 ? "1º" : +d.slice(8, 10)} de ${MESES[+d.slice(5, 7) - 1]} de ${d.slice(0, 4)}`, mesAno = d => `${MESES[+d.slice(5, 7) - 1]} de ${d.slice(0, 4)}`, doMes = d => { const m = mesAno(d); return m[0].toUpperCase() + m.slice(1) };

  /* ---- áreas: linhas horizontais, como em nossocar/cruzamento.py, na medida do elipsoide, como em nossocar/geo.py ---- */
  function caixa(pols) { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of pols) for (const [x, y] of p[0]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y) } return [a, b, c, d] }
  /* Num imóvel grande, uma linha a cada 10 metros: com menos, um pedaço pequeno do vizinho parecia estar dentro. */
  const grade = ([, y0, , y1]) => { const n = Math.min(3000, Math.max(LINHAS, Math.ceil((y1 - y0) / FINO))), passo = (y1 - y0) / n; return { y0: y0 + passo / 2, passo, n } };
  function une(l) { l.sort((a, b) => a[0] - b[0]); const r = []; for (const [a, b] of l) { const u = r.at(-1); if (u && a <= u[1]) u[1] = Math.max(u[1], b); else if (b > a) r.push([a, b]) } return r }
  /* Os trechos de cada linha que caem dentro dos desenhos. Desenhos que se cobrem contam uma vez. */
  function faixas(pols, g) {
    const r = Array.from({ length: g.n }, () => []); for (const pol of pols) {
      const x = new Map(); for (const anel of pol) for (let i = 1; i < anel.length; i++) {
        let [ax, ay] = anel[i - 1], [bx, by] = anel[i]; if (ay === by) continue; if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
        for (let k = Math.max(0, Math.ceil((ay - g.y0) / g.passo)); k < g.n; k++) { const y = g.y0 + k * g.passo; if (y >= by) break; if (!x.has(k)) x.set(k, []); x.get(k).push(ax + (bx - ax) * (y - ay) / (by - ay)) }
      }
      for (const [k, l] of x) { l.sort((a, b) => a - b); for (let i = 1; i < l.length; i += 2) r[k].push([l[i - 1], l[i]]) }
    }
    return r.map(une);
  }
  const cruza = (A, B) => A.map((a, k) => { const b = B[k], r = []; let i = 0, j = 0; while (i < a.length && j < b.length) { const x = Math.max(a[i][0], b[j][0]), y = Math.min(a[i][1], b[j][1]); if (y > x) r.push([x, y]); a[i][1] < b[j][1] ? i++ : j++ } return r });
  const tira = (A, B) => A.map((a, k) => { const r = []; for (const [x, y] of a) { let p = x; for (const [u, v] of B[k]) { if (v <= p) continue; if (u >= y) break; if (u > p) r.push([p, u]); p = Math.max(p, v) } if (p < y) r.push([p, y]) } return r });
  const largura = lat => { const s = Math.sin(lat * G); return Math.cos(lat * G) * (1 - E2) / (1 - E2 * s * s) ** 2 };
  const area = (F, g) => F.reduce((s, l, k) => l.length ? s + l.reduce((q, [a, b]) => q + b - a, 0) * largura(g.y0 + k * g.passo) : s, 0) * g.passo * G * G * RAIO * RAIO;
  /* A derrubada C, já cortada pelo imóvel, chega a mais de 60 metros da borda dele? A que só encosta pode ser do vizinho, e não conta: é a regra do Inpe, a mesma de nossocar/credito.py. */
  function fundo(C, pols, g) {
    const l = C.flatMap((f, k) => f.map(([a, b]) => [b - a, a, g.y0 + k * g.passo])).sort((a, b) => b[0] - a[0]), passa = Math.max(1, Math.floor(l.length / 40)), kx = 111320 * Math.cos(g.y0 * G), ky = 110574, FAIXA = 60;
    const longe = (x, y) => { for (const pol of pols) for (const anel of pol) for (let i = 1, xa = (anel[0][0] - x) * kx, ya = (anel[0][1] - y) * ky; i < anel.length; i++) {
      const xb = (anel[i][0] - x) * kx, yb = (anel[i][1] - y) * ky; if (!(Math.min(xa, xb) > FAIXA || Math.max(xa, xb) < -FAIXA || Math.min(ya, yb) > FAIXA || Math.max(ya, yb) < -FAIXA)) { const dx = xb - xa, dy = yb - ya, d = dx * dx + dy * dy, u = d ? Math.max(0, Math.min(1, -(xa * dx + ya * dy) / d)) : 0; if ((xa + u * dx) ** 2 + (ya + u * dy) ** 2 <= FAIXA * FAIXA) return false }
      xa = xb; ya = yb } return true };
    return l.some(([w, x, y], i) => { if (i >= 8 && (i - 8) % passa) return false; const m = Math.max(1, Math.min(12, Math.floor(w * kx / 40))); for (let q = 0; q < m; q++) if (longe(x + w * (q + .5) / m, y)) return true; return false });
  }
  /* Um lugar folgado para escrever o nome: o meio do trecho mais largo, longe da borda de cima e da de baixo. */
  function meio(F, g) { const l = F.map((f, k) => [k, f]).filter(x => x[1].length); if (!l.length) return null; let m = null; l.forEach(([k, f], i) => { const t = (i + .5) / l.length, peso = Math.sin(Math.PI * t) ** .7; for (const [a, b] of f) if (!m || (b - a) * peso > m[0]) m = [(b - a) * peso, (a + b) / 2, g.y0 + k * g.passo] }); return m && [m[1], m[2]] }

  const foto = ano => FOTOS.findLast(a => a <= ano) ?? FOTOS[0];
  /* versoes: [[dia, m², desenho], …] dos envios trocados. atual: { criado, atualizado, m2, pols }, como está na base. embargos: [[termo, desenho, dia], …]. desmate: [[ano, desenho], …], já só depois de julho de 2019.
     Uma lista que não chegou vem nula, e então nada se diz sobre o que havia na terra. Devolve { passos, envios }. Cada passo: { dia, rotulo, curto, tipo, titulo, texto, numeros: [cadastro, embargo, derrubada], contorno, velho, embargos, desmate, foto, nomes }. */
  function montar({ versoes, atual, embargos, desmate, hoje }, hec) {
    const listas = !!embargos && !!desmate; embargos ||= []; desmate ||= [];
    /* de um dia com vários envios vale o último */
    let env = versoes.filter(v => v[2].length).map(([dia, m2, pols]) => ({ dia, m2, pols })); env = env.filter((e, i) => env[i + 1]?.dia !== e.dia);
    const g = grade(caixa([...atual.pols, ...env.flatMap(e => e.pols)])), F = p => faixas(p, g), A = F(atual.pols), aA = area(A, g); for (const e of env) { e.F = F(e.pols); e.a = area(e.F, g); e.conta = new Map() }
    const igual = (x, ax, y, ay) => { const c = area(cruza(x, y), g); return Math.min(ax, ay) > 0 && (ax - c) / ax < IGUAL && (ay - c) / ay < IGUAL };
    /* O dia do cadastro de hoje. Quando o Sicar já guardou um envio com o mesmo desenho e a data que a base conhece, é ele mesmo. */
    const u = env.at(-1); let dia = atual.criado; if (u && u.dia >= atual.criado) { if (atual.atualizado > u.dia) dia = atual.atualizado; else if (igual(u.F, u.a, A, aA)) { dia = u.dia; env.pop() } else dia = null }
    env.push({ dia, m2: atual.m2, pols: atual.pols, F: A, a: aA, hoje: true, conta: new Map() }); const vale = d => /^\d{4}-\d{2}-\d{2}$/.test(d || "") && d >= "1989-01-01" && d <= hoje;
    const tudo = caixa(env.flatMap(e => e.pols)), perto = pols => { const c = caixa(pols); return c[0] < tudo[2] && c[2] > tudo[0] && c[1] < tudo[3] && c[3] > tudo[1] };      // o que nem chega perto não entra na conta
    /* a lista só traz derrubada vista depois de 31 de julho de 2019: a que o Inpe pôs no ano de 2019 é de agosto em diante */
    const E = embargos.filter(e => perto(e[1])).map(([termo, pols, d]) => ({ termo, pols, dia: vale(d) ? d : null, F: F(pols) })), D = desmate.filter(x => perto(x[1])).map(([ano, pols]) => ({ ano: +ano, dia: +ano === 2019 ? "2019-08-01" : `${ano}-07-31`, pols, F: F(pols) }));
    const junta = l => l.length ? l[0].F.map((_, k) => une(l.flatMap(e => e.F[k].map(t => [...t])))) : A.map(() => []), ultimo = env.at(-1).dia, ate = (l, d) => l.filter(e => e.dia ? !d || e.dia <= d : !d || d === ultimo)      /* um embargo sem dia só conta no cadastro de hoje */, dentro = (f, l) => l.length ? area(cruza(f, junta(l)), g) : 0;
    /* a derrubada que conta para um contorno */
    const valem = (e, l) => l.filter(x => { if (!e.conta.has(x)) { const c = cruza(e.F, x.F); e.conta.set(x, c.some(q => q.length) && fundo(c, e.pols, g)) } return e.conta.get(x) });

    const passos = [], p0 = env[0], poe = (dia, tipo, rotulo, titulo, texto, e, velho = null, extra = {}) => passos.push({ dia, tipo, rotulo, titulo, texto, e, velho, ...extra });
    env.forEach((e, i) => {
      const a = env[i - 1], d = e.dia, r = d ? longa(d) : "Cadastro de hoje", em = ate(E, d), de = ate(D, d); if (!a) { const m = dentro(e.F, em); poe(d, "primeiro", r, env.length > 1 ? "Chega o primeiro cadastro" : "Chega o cadastro", `O desenho enviado tem ${hec(e.m2)}.${m >= POUCO ? ` Já havia cerca de ${hec(m)} com embargo dentro dele.` : ""}`, e); return }
      if (igual(a.F, a.a, e.F, e.a)) { e.conta = a.conta; poe(d, "igual", r, "Enviado de novo, igual", "O cadastro voltou ao Sicar com o mesmo desenho.", e); return }
      const saiu = tira(a.F, e.F), entrou = tira(e.F, a.F), s = area(saiu, g), n = area(entrou, g), se = dentro(saiu, em), sd = dentro(saiu, valem(a, de)), ne = dentro(entrou, em), muda = (e.a - a.a) / a.a, longe = area(cruza(a.F, e.F), g) < Math.min(a.a, e.a) * .02;
      const havia = [se >= POUCO && `cerca de ${hec(se)} com embargo`, sd >= POUCO && `cerca de ${hec(sd)} de derrubada depois de julho de 2019`].filter(Boolean).join(" e ");
      poe(d, "mudou", r, longe ? "O desenho muda de lugar" : muda < -.02 ? "O contorno encolhe" : muda > .02 ? "O contorno cresce" : "O contorno é ajustado", `${Math.abs(e.m2 - a.m2) < 50 ? `O cadastro continua com ${hec(e.m2)}.` : `O cadastro passa de ${hec(a.m2)} para ${hec(e.m2)}.`}${havia ? ` Na terra que saiu há ${havia}.` : listas && s >= a.a * .02 ? " Na terra que saiu não há embargo nem derrubada recente nas listas." : ""}${ne >= POUCO ? ` Na terra que entrou há cerca de ${hec(ne)} com embargo.` : ""}`, e, a, { saiu: s, entrou: n, fora: [se, sd], alerta: havia !== "" });
    });
    /* quem estava valendo num dia */
    const em = d => env.findLast(e => e.dia && e.dia <= d) || null, seta = (d, f) => { const e = em(d); return e ? [e, dentro(e.F, f)] : [null, dentro(p0.F, f)] };
    /* embargos: só os que pegam terra do contorno que valia no dia do termo. Os de antes do cadastro contam juntos; depois dele, os que saem até 90 dias depois do primeiro. */
    const comDia = E.filter(e => e.dia && seta(e.dia, [e])[1] >= POUCO).sort((a, b) => a.dia < b.dia ? -1 : 1), grupos = []; for (const e of comDia) { const q = grupos.at(-1), antes = p0.dia && e.dia < p0.dia; if (q && (antes ? q.antes : !q.antes && Date.parse(e.dia) - Date.parse(q.de) < 90 * 864e5)) { q.l.push(e); q.dia = e.dia } else grupos.push({ de: e.dia, dia: e.dia, antes, l: [e] }) }
    for (const { de, dia: d, antes, l } of grupos) { const [e, m] = seta(d, l); if (m < POUCO) continue; const pc = e ? Math.round(m / e.a * 100) : 0, n = new Set(l.map(x => x.termo)).size;
      poe(d, "embargo", de.slice(0, 7) !== d.slice(0, 7) ? `De ${mesAno(de).replace(` de ${d.slice(0, 4)}`, "")} a ${mesAno(d)}` : antes || de !== d ? doMes(d) : longa(d), antes ? "O Ibama embarga esta terra" : pc >= 80 ? "O Ibama embarga quase todo o imóvel" : "O Ibama embarga parte do imóvel", antes ? `${n > 1 ? `São ${n} embargos, que proíbem` : "O embargo proíbe"} usar a área. Ainda não havia cadastro deste imóvel.` : `${n > 1 ? `Os ${n} embargos cobrem` : "O embargo cobre"} ${hec(m)}, ${pc < 1 ? "menos de 1" : pc}% do cadastro, e ${n > 1 ? "proíbem" : "proíbe"} usar essa área.`, e, null, { alerta: true }) }
    /* derrubada: um passo por ano; o ano com menos de 1 hectare espera o seguinte */
    let guarda = []; const anos = [...new Set(D.map(x => x.ano))].sort(); anos.forEach((ano, i) => { guarda.push(...D.filter(x => x.ano === ano)); const d = D.find(x => x.ano === ano).dia, e = em(d); guarda = valem(e || p0, guarda); const m = dentro((e || p0).F, guarda); if (m < 1e4 && i < anos.length - 1 || m < POUCO) return; const soma = guarda.some(x => x.ano !== ano); guarda = [];
      poe(d, "derrubada", `Ano de ${ano}`, "O satélite vê nova derrubada", `O Inpe registrou ${hec(m)} ${soma ? "até o" : "no"} levantamento de ${ano}. É depois de julho de 2019, a data que o banco olha para dar crédito.`, e) });

    const ORDEM = { embargo: 0, derrubada: 1, primeiro: 2, igual: 3, mudou: 3 }; passos.sort((a, b) => (a.dia || "9") < (b.dia || "9") ? -1 : (a.dia || "9") > (b.dia || "9") ? 1 : ORDEM[a.tipo] - ORDEM[b.tipo]);
    /* muitos envios iguais seguidos viram um passo só */
    if (passos.length > 7) for (let i = passos.length - 1; i > 0; i--) if (passos[i].tipo === "igual" && passos[i - 1].tipo === "igual") { const n = (passos[i].vezes || 1) + 1; passos[i] = { ...passos[i], vezes: n, titulo: `Enviado de novo ${n} vezes, igual`, texto: "Em todos esses envios, o desenho foi o mesmo." }; passos.splice(i - 1, 1) }
    return { envios: env.length, passos: passos.map(p => {
      const e = p.e, eE = ate(E, p.dia), dD = valem(e || p0, ate(D, p.dia)), f = e?.F, v = p.velho, nomes = [], poeNome = (F, t, c) => { const m = meio(F, g); if (m) nomes.push([t, ...m, c]) };
      if (!e) poeNome(junta(eE), "Área embargada", "embargo"); else if (v) { if (p.saiu >= v.a * .04) poeNome(tira(v.F, f), "Saiu do cadastro", "saiu"); poeNome(f, e.hoje ? "Cadastro de hoje" : "Novo contorno", "") } else if (p.tipo === "primeiro") poeNome(f, "Contorno declarado", ""); else if (p.tipo === "derrubada") poeNome(cruza(f, junta(dD)), "Derrubada", "derrubada"); else if (p.tipo === "embargo") poeNome(cruza(f, junta(eE)), "Área embargada", "embargo");
      const ano = p.dia ? +p.dia.slice(0, 4) : +hoje.slice(0, 4); return { dia: p.dia, rotulo: p.rotulo, curto: String(ano), vezes: p.vezes || 1, tipo: p.tipo, titulo: p.titulo, texto: p.texto, alerta: !!p.alerta, fora: p.fora || null, numeros: [e ? e.m2 : null, dentro(f || p0.F, eE), dentro(f || p0.F, dD)], contorno: e ? e.pols : null, velho: v ? v.pols : null, embargos: eE.flatMap(x => x.pols), desmate: dD.flatMap(x => x.pols), foto: foto(ano), nomes };
    }) };
  }
  return { montar, foto, FOTOS, area: (pols, g = grade(caixa(pols))) => area(faixas(pols, g), g), longa };
})();
if (typeof module !== "undefined") module.exports = Historia;
