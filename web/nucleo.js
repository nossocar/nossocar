/* Cálculo e verificação no navegador. Mesmas regras de nossocar/merkle.py, geo.py e modelo.py. */
const Nucleo = (() => {
  const SIT = ["AT", "PE", "SU", "CA"];
  const NOME_SIT = { AT: "Ativo", PE: "Pendente", SU: "Suspenso", CA: "Cancelado" };
  const PORTES = ["Minifúndio", "Pequeno", "Médio", "Grande"];
  const TIPOS = { IRU: "Imóvel rural", AST: "Assentamento", PCT: "Território tradicional" };
  const enc = new TextEncoder();
  const hex = b => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
  const deHex = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));
  const sha = async b => new Uint8Array(await crypto.subtle.digest("SHA-256", typeof b === "string" ? enc.encode(b) : b));
  const junta = (...p) => { const r = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { r.set(x, i); i += x.length } return r };
  const folha = t => sha(junta([0], enc.encode(t)));
  const no = (a, b) => sha(junta([1], a, b));
  const canonico = r => JSON.stringify(r);

  async function subir(n) { const r = []; for (let i = 0; i < n.length; i += 2) r.push(i + 1 < n.length ? await no(n[i], n[i + 1]) : n[i]); return r }
  async function raiz(n) { if (!n.length) return sha(new Uint8Array(0)); while (n.length > 1) n = await subir(n); return n[0] }
  async function prova(n, i) {
    const p = [];
    while (n.length > 1) { const j = i ^ 1; if (j < n.length) p.push([j < i ? "e" : "d", hex(n[j])]); n = await subir(n); i >>= 1 }
    return p;
  }
  async function aplicar(h, caminho) { for (const [l, v] of caminho) h = l === "e" ? await no(deHex(v), h) : await no(h, deHex(v)); return h }
  const raizParticao = async regs => raiz(await Promise.all(regs.map(r => folha(canonico(r)))));
  /* O código guarda o estado do primeiro cadastro. Se o limite foi corrigido, o imóvel pode estar hoje na base do vizinho. */
  const SIGLA = { 11: "RO", 12: "AC", 13: "AM", 14: "RR", 15: "PA", 16: "AP", 17: "TO", 21: "MA", 22: "PI", 23: "CE", 24: "RN", 25: "PB", 26: "PE", 27: "AL", 28: "SE", 29: "BA", 31: "MG", 32: "ES", 33: "RJ", 35: "SP", 41: "PR", 42: "SC", 43: "RS", 50: "MS", 51: "MT", 52: "GO", 53: "DF" };
  const codigo = (ibge, resto) => `${SIGLA[String(ibge).slice(0, 2)]}-${ibge}-${resto}`;
  const particao = (cod, n) => parseInt(cod.slice(-4), 16) % n;
  const folhaMunicipio = (ibge, r) => folha(ibge + ":" + r);

  /* Comprovante: registro + caminhos até a raiz. Confere sozinho, sem este site. */
  async function comprovante(reg, regs, resumo, man, manSha) {
    const i = regs.findIndex(r => r[0] === reg[0]), folhas = await Promise.all(regs.map(r => folha(canonico(r))));
    const no_municipio = [...await prova(folhas, i), ...await prova(resumo.raizes.map(deHex), particao(reg[0], resumo.particoes))];
    const fm = await Promise.all(man.municipios.map(m => folhaMunicipio(m.ibge, m.raiz)));
    const na_publicacao = await prova(fm, man.municipios.findIndex(m => m.ibge === resumo.ibge));
    return { formato: "nossocar/comprovante/1", simulado: man.simulado, publicacao: man.publicacao, data: man.data, registro: reg, no_municipio, na_publicacao, raiz: man.raiz, manifesto: manSha };
  }
  async function conferir(c) {
    const h = await aplicar(await folha(canonico(c.registro)), c.no_municipio);
    return hex(await aplicar(await folhaMunicipio(c.registro[0].slice(3, 10), hex(h)), c.na_publicacao)) === c.raiz;
  }
  /* Prova de que um código NÃO está na publicação: ver ausencia_ok em nossocar/verificar.py. */
  async function conferirAusencia(c) {
    const n = c.particoes, p = particao(c.codigo, n), lados = [];
    if (c.bloco.some(r => r[0] === c.codigo || particao(r[0], n) !== p || r[0].slice(3, 10) !== c.codigo.slice(3, 10))) return false;
    for (let i = p, m = n; m > 1; i >>= 1, m = m + 1 >> 1) if ((i ^ 1) < m) lados.push(i & 1 ? "e" : "d");
    if (c.no_municipio.map(x => x[0]).join() !== lados.join()) return false;
    const h = await aplicar(await raizParticao(c.bloco), c.no_municipio);
    return hex(await aplicar(await folhaMunicipio(c.codigo.slice(3, 10), hex(h)), c.na_publicacao)) === c.raiz;
  }
  /* Carimbo RFC 3161: ver nossocar/carimbo.py. Devolve a data se o carimbo for desta linha do diário. */
  async function lerCarimbo(bytes, linha) {
    const marca = junta(deHex("300d060960864801650304020105000420"), await sha(linha)), b = bytes;
    for (let i = 0; i + marca.length < b.length; i++) if (marca.every((v, k) => b[i + k] === v)) {
      const t = String.fromCharCode(...b.subarray(i + marca.length, i + 200)).match(/\x18[\x0f-\x17](\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/);
      return t ? `${t[1]}-${t[2]}-${t[3]}T${t[4]}:${t[5]}:${t[6]}Z` : null;
    }
    return null;
  }
  /* O selo (nossocar/selo.py): um elo por publicação, que cobre os registros, a conferência com as listas públicas e o diário, com a hora assinada por uma
     autoridade externa. O comprovante de formato 2 leva tudo o que é preciso para se conferir sozinho, mesmo sem este site.
     muns: a lista de municípios de credito.json. texto: o arquivo de conferência do município. selo: o selo.json do estado. */
  const para64 = b => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s) }, de64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const passa = async (b, fluxo) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(fluxo)).arrayBuffer());
  const folhasCredito = muns => Promise.all(muns.map(m => folhaMunicipio(m[0], m[1]))), raizCredito = async muns => hex(await raiz(await folhasCredito(muns)));
  async function selar(c, muns, texto, selo) {
    const i = muns.findIndex(m => m[0] === c.registro[0].slice(3, 10));
    return { ...c, formato: "nossocar/comprovante/2", credito: { arquivo: para64(await passa(enc.encode(texto), new CompressionStream("gzip"))), caminho: await prova(await folhasCredito(muns), i) }, selo: { linha: selo.linha, quando: selo.quando, tsr: selo.tsr, autoridade: "freetsa.org" } };
  }
  /* Refaz todas as contas de um comprovante. Devolve { ok, hora, elo, texto }: a hora assinada, ou null, e o arquivo de conferência daquele dia. */
  async function conferirSelado(c) {
    if (!await conferir(c)) return { ok: false }; if (c.formato !== "nossocar/comprovante/2") return { ok: true, hora: null, elo: null, texto: null };
    const elo = JSON.parse(c.selo.linha), texto = new TextDecoder().decode(await passa(de64(c.credito.arquivo), new DecompressionStream("gzip")));
    const cred = hex(await aplicar(await folhaMunicipio(c.registro[0].slice(3, 10), hex(await sha(texto))), c.credito.caminho)), hora = c.selo.tsr ? await lerCarimbo(de64(c.selo.tsr), c.selo.linha) : null;
    return { ok: elo.raiz === c.raiz && elo.credito === cred && hora === c.selo.quando, hora, elo, texto };
  }
  async function conferirDiario(linhas) {
    let ant = "0".repeat(64); const r = [];
    for (const l of linhas) { const e = JSON.parse(l); r.push(e.anterior === ant); ant = hex(await sha(l)) }
    return { ok: r, fim: ant };
  }

  function decodificar(t, casas = 6) {
    const f = 10 ** casas;
    return t.split("!").map(p => p.split(" ").map(a => {
      const r = []; let i = 0, x = 0, y = 0;
      const le = () => { let v = 0, d = 0, b; do { b = a.charCodeAt(i++) - 63; v += (b & 31) * 2 ** d; d += 5 } while (b >= 32); return v % 2 ? -(v + 1) / 2 : v / 2 };
      while (i < a.length) { y += le(); x += le(); r.push([x / f, y / f]) }
      return r;
    }));
  }
  /* Assentamento e território tradicional: o Sicar costuma informar os módulos do lote médio de uma família, não os da área toda.
     Ver por_familia em nossocar/qualidade.py. As publicações até 22/12/2026 ainda trazem o alerta R6 nesses casos. */
  const porFamilia = (tipo, area, mod, mf) => tipo !== "IRU" && !!mod && !!mf && area / mod > mf * 1.05;
  const porte = m => m == null || m < 1e4 ? 0 : m <= 4e4 ? 1 : m <= 15e4 ? 2 : 3;

  /* Filtro sobre o resumo de um município. Devolve os índices que atendem. */
  function filtrar(m, q, regras, mudou) {
    const r = [], tipo = q.tipo ? m.tipos.indexOf(q.tipo) : -1;
    const mascara = q.alerta === "*" ? -1 : q.alerta ? 1 << regras.indexOf(q.alerta) : 0;
    for (let i = 0; i < m.cod.length; i++) {
      if (q.sit?.length && !q.sit.includes(SIT[m.sit[i]])) continue;
      if (q.porte?.length && !q.porte.includes(porte(m.mod_e4[i]))) continue;
      if (q.tipo && m.tipo[i] !== tipo) continue;
      if (q.min != null && m.area_m2[i] < q.min) continue;
      if (q.max != null && m.area_m2[i] > q.max) continue;
      if (mascara && !(m.alertas[i] & mascara)) continue;
      if (q.mudou && !mudou?.has(m.cod[i])) continue;
      r.push(i);
    }
    return r;
  }
  /* Situação e porte saem do manifesto, sem baixar nenhum município. */
  const soManifesto = q => !q.tipo && q.min == null && q.max == null && !q.alerta && !q.mudou;
  const contaMatriz = (mun, q) => mun.matriz.reduce((s, n, k) => s + ((!q.sit?.length || q.sit.includes(SIT[k >> 2])) && (!q.porte?.length || q.porte.includes(k % 4)) ? n : 0), 0);

  /* SHA-256 direto, para sortear entre centenas de milhares de códigos sem esperar. Conferido com crypto.subtle nos testes. */
  const K = [], H0 = [];
  for (let n = 2, i = 0; i < 64; n++) { let p = true; for (let j = 2; j * j <= n; j++) if (n % j === 0) { p = false; break } if (!p) continue; const f = x => (x - Math.floor(x)) * 2 ** 32 | 0; if (i < 8) H0.push(f(Math.sqrt(n))); K.push(f(Math.cbrt(n))); i++ }
  function sha256(t) {
    const m = enc.encode(t), n = (m.length + 9 + 63 >> 6) * 16, w = new Int32Array(64), b = new Int32Array(n), h = H0.slice();
    for (let i = 0; i < m.length; i++) b[i >> 2] |= m[i] << 24 - i % 4 * 8;
    b[m.length >> 2] |= 128 << 24 - m.length % 4 * 8; b[n - 1] = m.length * 8;
    const r = (x, k) => x >>> k | x << 32 - k;
    for (let o = 0; o < n; o += 16) {
      let [A, B, C, D, E, F, G, Z] = h;
      for (let i = 0; i < 64; i++) {
        if (i < 16) w[i] = b[o + i]; else { const x = w[i - 15], y = w[i - 2]; w[i] = w[i - 16] + (r(x, 7) ^ r(x, 18) ^ x >>> 3) + w[i - 7] + (r(y, 17) ^ r(y, 19) ^ y >>> 10) | 0 }
        const t1 = Z + (r(E, 6) ^ r(E, 11) ^ r(E, 25)) + (E & F ^ ~E & G) + K[i] + w[i] | 0, t2 = (r(A, 2) ^ r(A, 13) ^ r(A, 22)) + (A & B ^ A & C ^ B & C) | 0;
        Z = G; G = F; F = E; E = D + t1 | 0; D = C; C = B; B = A; A = t1 + t2 | 0;
      }
      [A, B, C, D, E, F, G, Z].forEach((v, i) => h[i] = h[i] + v | 0);
    }
    return h.map(v => (v >>> 0).toString(16).padStart(8, "0")).join("");
  }

  /* Amostra que ninguém escolhe: ver nossocar/amostra.py. */
  const Z = { 90: 1.645, 95: 1.96, 99: 2.576 };
  const filtroCanonico = q => [q.municipio ?? null, [...q.sit || []].sort(), [...q.porte || []].sort(), q.tipo ?? null, q.min ?? null, q.max ?? null, q.alerta ?? null, !!q.mudou];
  const semente = (raiz, f) => sha256(`nossocar/amostra/1|${raiz}|${JSON.stringify(f)}`);
  const sortear = (cods, sem, n) => cods.map(c => [sha256(sem + ":" + c), c]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1).slice(0, n).map(x => x[1]);
  const tamanho = (N, conf = 95, margem = .05) => { if (!N) return 0; const n0 = Z[conf] ** 2 * .25 / margem ** 2; return Math.min(N, Math.ceil(n0 / (1 + (n0 - 1) / N) - 1e-9)) };

  /* "2026-12-23T14:57:47Z" vira "hoje, às 11h57", no horário de Brasília. */
  const quando = (iso, agora = Date.now()) => {
    if (!iso) return null; if (!iso.includes("T")) return `em ${iso.split("-").reverse().join("/")}`;
    const f = d => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(d), [d, h] = f(new Date(iso)).split(" "), dia = t => f(new Date(t)).slice(0, 10);
    return `${d === dia(agora) ? "hoje" : d === dia(agora - 864e5) ? "ontem" : `em ${d.split("-").reverse().join("/")}`}, às ${h.replace(":", "h")}`;
  };
  /* Carteira: ver nossocar/carteira.py. Só pede blocos inteiros; os códigos não saem do aparelho. */
  /* O recibo traz pontos, e quem copia às vezes perde os hífens ou ganha espaços. Sem os hífens, a sigla tem que ser a do estado do número: um texto qualquer não vira código. */
  const lerLista = t => [...new Set(t.replace(/([0-9A-Fa-f])\.(?=[0-9A-Fa-f])/g, "$1").toUpperCase().replace(/([A-Z]{2})[\s\-\u2010-\u2014]{0,3}(\d{7})[\s\-\u2010-\u2014]{0,3}([0-9A-F]{32})(?![0-9A-F])/g, (tudo, uf, ibge, resto) => SIGLA[ibge.slice(0, 2)] === uf ? codigo(ibge, resto) : tudo).match(/[A-Z]{2}-\d{7}-[0-9A-F]{32}/g) || [])];
  async function acompanhar(cods, pega, man, atual, desde = 0, avisa) {
    const topo = await Promise.all(man.municipios.map(m => folhaMunicipio(m.ibge, m.raiz))), itens = [], blocos = [], pedidos = [], grupos = {};
    for (const c of cods) (grupos[c.slice(3, 10)] ??= []).push(c);
    const chaves = Object.keys(grupos).sort(); let feitos = 0;
    for (const ibge of chaves) {
      const im = man.municipios.findIndex(m => m.ibge === ibge); avisa?.(++feitos, chaves.length);
      if (im < 0) { for (const c of grupos[ibge]) itens.push({ codigo: c, resultado: "não encontrado", eventos: [] }); continue }
      const [resumo, hist] = await Promise.all([pega(`municipios/${ibge}.json`), pega(`historico/${ibge}.json`)]), partes = {};
      for (const c of grupos[ibge]) (partes[particao(c, resumo.particoes)] ??= []).push(c);
      const na_publicacao = await prova(topo, im);
      for (const p of Object.keys(partes).map(Number).sort((a, b) => a - b)) {
        const nome = `imoveis/${ibge}/${p.toString(16).padStart(3, "0")}.json`, regs = await pega(nome); blocos.push(regs.length); pedidos.push(nome);
        const folhas = await Promise.all(regs.map(r => folha(canonico(r)))), noMun = await prova(resumo.raizes.map(deHex), p);
        for (const c of partes[p]) {
          const i = regs.findIndex(r => r[0] === c), ev = hist.filter(e => e[1] === c && e[0] > desde);
          if (i < 0) { itens.push({ codigo: c, resultado: ev.length ? "saiu da base" : "não encontrado", eventos: ev, ausencia: { formato: "nossocar/ausencia/1", codigo: c, particoes: resumo.particoes, bloco: regs, no_municipio: noMun, na_publicacao, raiz: man.raiz } }); continue }
          const r = regs[i];
          itens.push({ codigo: c, resultado: ev.length ? "mudou" : "sem mudança", eventos: ev, situacao: r[1], condicao: r[3], area_m2: r[6], alertas: r[10], comprovante: { registro: r, no_municipio: [...await prova(folhas, i), ...noMun], na_publicacao, raiz: man.raiz } });
        }
      }
    }
    const pos = new Map(cods.map((c, i) => [c, i])); itens.sort((a, b) => pos.get(a.codigo) - pos.get(b.codigo));
    return { formato: "nossocar/carteira/1", simulado: man.simulado, publicacao: man.publicacao, data: man.data, raiz: man.raiz, manifesto: atual.manifesto, desde, blocos: blocos.length, menor_bloco: blocos.length ? Math.min(...blocos) : 0, imoveis_nos_blocos: blocos.reduce((a, b) => a + b, 0), pedidos, itens };
  }

  /* As publicações que só trazem mudanças dos últimos dias, e desde quando. Igual a recentes em nossocar/empacotar.py. */
  function recentes(diario, hoje, dias = 30) {
    const corte = new Date(Date.parse(hoje) - dias * 864e5).toISOString().slice(0, 10), pubs = new Set(); let antes = null, desde = null, ultima = null;
    for (const l of diario.split("\n")) { if (!l) continue; const x = JSON.parse(l); if (x.resultado !== "publicada" && x.resultado !== "sem_mudanca") continue; if (x.resultado === "publicada" && antes && antes >= corte) { pubs.add(x.publicacao); desde ||= antes } antes = ultima = x.data }
    return { pubs, desde: desde || (ultima && ultima > corte ? ultima : corte) };
  }
  /* Um arquivo do site que o servidor falhou em entregar é pedido mais uma vez, meio segundo depois. Sem internet, com prazo ou em outro endereço, vale o pedido como veio. */
  const segundaChance = (busca, casa, espera = 500, semRede = () => navigator.onLine === false) => async (r, o) => {
    const u = String(r?.url || r), so = o?.signal || (o?.method || r?.method || "GET") !== "GET" || /^\w+:/.test(u) && !u.startsWith(casa + "/");
    if (so) return busca(r, o);
    try { const x = await busca(r, o); if (x.status < 500) return x } catch (e) { if (semRede()) throw e }
    await new Promise(f => setTimeout(f, espera)); return busca(r, o);
  };
  return { segundaChance, recentes, codigo, sha256, filtroCanonico, semente, sortear, tamanho, lerLista, acompanhar, quando, SIT, NOME_SIT, PORTES, TIPOS, hex, sha, folha, raiz, prova, aplicar, canonico, raizParticao, particao, folhaMunicipio, comprovante, conferir, selar, conferirSelado, raizCredito, de64, conferirAusencia, lerCarimbo, conferirDiario, decodificar, porte, porFamilia, filtrar, soManifesto, contaMatriz };
})();
if (typeof document !== "undefined") window.fetch = Nucleo.segundaChance(window.fetch.bind(window), location.origin);
if (typeof module !== "undefined") module.exports = Nucleo; else if (typeof Deno !== "undefined") globalThis.Nucleo = Nucleo;
