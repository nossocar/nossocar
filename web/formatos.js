"use strict";
/* Transforma o que está na tela em arquivo de mapa, sem servidor: tudo é montado neste aparelho.
   itens: [{ pols: [[[ [lon, lat], ... ], buraco...], ...], p: { campo: valor } }]   campos: [[nome, "texto" ou "numero", nome curto para o Shapefile]]
   GeoPackage é um banco SQLite: aqui ele é escrito página por página, conforme o formato publicado em sqlite.org/fileformat2.html. */
const Formatos = (() => {
  const T = new TextEncoder(), utf = s => T.encode(String(s)), SRS = 4674;
  const WKT = 'GEOGCS["SIRGAS 2000",DATUM["Sistema_de_Referencia_Geocentrico_para_las_AmericaS_2000",SPHEROID["GRS 1980",6378137,298.257222101,AUTHORITY["EPSG","7019"]],TOWGS84[0,0,0,0,0,0,0],AUTHORITY["EPSG","6674"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4674"]]';
  const ESRI = 'GEOGCS["GCS_SIRGAS_2000",DATUM["D_SIRGAS_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
  const W84 = 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4326"]]';
  const area2 = a => { let s = 0; for (let i = 0; i + 1 < a.length; i++) s += a[i][0] * a[i + 1][1] - a[i + 1][0] * a[i][1]; return s };
  const fecha = a => a[0][0] === a.at(-1)[0] && a[0][1] === a.at(-1)[1] ? a : [...a, a[0]];
  const vira = (a, horario) => (area2(a) < 0) === horario ? a : [...a].reverse();
  const caixa = pols => { const c = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of pols) for (const [x, y] of p[0]) { if (x < c[0]) c[0] = x; if (y < c[1]) c[1] = y; if (x > c[2]) c[2] = x; if (y > c[3]) c[3] = y } return c };
  const uniao = l => l.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const junta = l => { const r = new Uint8Array(l.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of l) { r.set(x, i); i += x.length } return r };
  const xml = s => String(s ?? "").replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

  /* ---------- de onde veio o arquivo ---------- */
  const SITIO = "https://nossocar.github.io/nossocar/", CREDITO = `Fonte: Sicar, Ibama e Inpe, via NossoCAR (${SITIO})`, CREDITO_SICAR = `Fonte: Sicar, via NossoCAR (${SITIO})`;
  /* A marca de origem é o ponto em que cada contorno começa a ser escrito. Um contorno fechado pode começar em qualquer um dos seus pontos:
     escolhemos qual pela conta sha256(chave|código|número do contorno). Os pontos, a ordem, o sentido e a área não mudam, e a marca é a mesma
     para todo mundo: diz de onde o arquivo saiu, nunca quem baixou. Quem lê a marca é nossocar/origem.py. */
  const CHAVE = "NossoCAR";
  function comeco(a, sorte) {
    const n = a.length, [x0, y0] = a[0]; if (n < 4) return 0; let s = 0, k = 0, vezes = 1;
    for (let i = 0; i < n; i++) { const p = a[i], q = a[(i + 1) % n]; s += (p[0] - x0) * (q[1] - y0) - (q[0] - x0) * (p[1] - y0); if (!i) continue; const d = p[0] - a[k][0] || p[1] - a[k][1]; if (d < 0) { k = i; vezes = 1 } else if (!d) vezes++ }
    if (!s || vezes > 1) return 0; const c = sorte() % n; return (k + (s > 0 ? c : n - c)) % n;
  }
  function marcar(pols, codigo, chave = CHAVE) {
    if (!pols || !codigo || !chave) return pols; const N = typeof module !== "undefined" ? require("./nucleo.js") : Nucleo; let n = -1;
    return pols.map(q => q.map(a => { n++; if (a.length < 4) return a; const f = a[0][0] === a.at(-1)[0] && a[0][1] === a.at(-1)[1], b = f ? a.slice(0, -1) : a, i = comeco(b, () => parseInt(N.sha256(`${chave}|${codigo}|${n}`).slice(0, 8), 16)); if (!i) return a; const r = [...b.slice(i), ...b.slice(0, i)]; if (f) r.push(r[0]); return r }));
  }

  const geojson = (itens, campos, nome, texto) => utf(JSON.stringify({ type: "FeatureCollection", name: nome, ...(texto ? { description: texto } : {}), crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::4674" } },
    features: itens.map(({ pols, p }) => ({ type: "Feature", properties: Object.fromEntries(campos.map(([c]) => [c, p[c] ?? null])), geometry: pols ? { type: "MultiPolygon", coordinates: pols.map(q => q.map((a, i) => vira(fecha(a), i > 0))) } : null })) }));

  const kml = (itens, campos, nome, texto = "") => utf(`<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(nome)}</name>${texto ? `<description>${xml(texto)}</description>` : ""}<Style id="i"><LineStyle><color>ff48b8f4</color><width>1.5</width></LineStyle><PolyStyle><color>3348b8f4</color></PolyStyle></Style>\n` +
    itens.map(({ pols, p }) => `<Placemark><name>${xml(p[campos[0][0]])}</name><styleUrl>#i</styleUrl><ExtendedData>${campos.slice(1).map(([c]) => `<Data name="${xml(c)}"><value>${xml(p[c])}</value></Data>`).join("")}</ExtendedData>${pols ? `<MultiGeometry>${pols.map(q => `<Polygon>${q.map((a, i) => { const t = i ? "innerBoundaryIs" : "outerBoundaryIs"; return `<${t}><LinearRing><coordinates>${fecha(a).map(v => v[0] + "," + v[1]).join(" ")}</coordinates></LinearRing></${t}>` }).join("")}</Polygon>`).join("")}</MultiGeometry>` : ""}</Placemark>`).join("\n") + "\n</Document></kml>\n");

  /* KML com uma pasta por assunto, cada uma na sua cor. camadas: [{ nome, cor: "rrggbb", cheio: 0 a 1, largura, itens: [{ nome, texto, pols }] }] */
  const aneisKml = pols => `<MultiGeometry>${pols.map(q => `<Polygon><tessellate>1</tessellate>${q.map((a, i) => { const t = i ? "innerBoundaryIs" : "outerBoundaryIs"; return `<${t}><LinearRing><coordinates>${vira(fecha(a), i > 0).map(v => v[0] + "," + v[1]).join(" ")}</coordinates></LinearRing></${t}>` }).join("")}</Polygon>`).join("")}</MultiGeometry>`;
  function kmlPintado(camadas, nome, descricao = "") {
    const com = camadas.map(c => ({ ...c, itens: c.itens.filter(t => t.pols?.length) })).filter(c => c.itens.length), abgr = (c, a) => Math.round(a * 255).toString(16).padStart(2, "0") + c.slice(4) + c.slice(2, 4) + c.slice(0, 2);
    const cx = uniao(com.at(-1)?.itens.map(t => caixa(t.pols)) || [[0, 0, 0, 0]]), la = (cx[1] + cx[3]) / 2, longe = Math.max((cx[2] - cx[0]) * Math.cos(la * Math.PI / 180), cx[3] - cx[1]) * 111320 * 1.9;
    return utf(`<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(nome)}</name><open>1</open><description>${xml(descricao)}</description><LookAt><longitude>${(cx[0] + cx[2]) / 2}</longitude><latitude>${la}</latitude><altitude>0</altitude><heading>0</heading><tilt>0</tilt><range>${Math.max(400, Math.round(longe))}</range></LookAt>\n` +
      com.map((c, i) => `<Style id="c${i}"><LineStyle><color>${abgr(c.cor, 1)}</color><width>${c.largura || 2}</width></LineStyle><PolyStyle><color>${abgr(c.cor, c.cheio || 0)}</color><fill>${c.cheio ? 1 : 0}</fill></PolyStyle></Style>`).join("\n") + "\n" +
      com.map((c, i) => `<Folder><name>${xml(c.nome)}</name>${c.itens.map(t => `<Placemark><name>${xml(t.nome)}</name><description>${xml(t.texto)}</description><styleUrl>#c${i}</styleUrl>${aneisKml(t.pols)}</Placemark>`).join("\n")}</Folder>`).join("\n") + "\n</Document></kml>\n");
  }

  /* ---------- ZIP ---------- */
  let tab = null;
  const crc = b => { if (!tab) tab = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n }); let c = ~0; for (let i = 0; i < b.length; i++) c = tab[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0 };
  async function zip(arquivos, quando = new Date()) {
    const partes = [], indice = [], hora = quando.getHours() << 11 | quando.getMinutes() << 5 | quando.getSeconds() >> 1, dia = quando.getFullYear() - 1980 << 9 | quando.getMonth() + 1 << 5 | quando.getDate(); let pos = 0;
    for (const [nome, b] of arquivos) {
      let z = b, modo = 0; try { z = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()); modo = 8 } catch { z = b }
      const n = utf(nome), c = new DataView(new ArrayBuffer(30)), d = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x04034b50, true); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true);
      for (const [v, k] of [[c, 4], [d, 6]]) { v.setUint16(k, 20, true); v.setUint16(k + 2, 0x800, true); v.setUint16(k + 4, modo, true); v.setUint16(k + 6, hora, true); v.setUint16(k + 8, dia, true); v.setUint32(k + 10, crc(b), true); v.setUint32(k + 14, z.length, true); v.setUint32(k + 18, b.length, true); v.setUint16(k + 22, n.length, true) }
      d.setUint32(42, pos, true); partes.push(new Uint8Array(c.buffer), n, z); indice.push(new Uint8Array(d.buffer), n); pos += 30 + n.length + z.length;
    }
    const f = new DataView(new ArrayBuffer(22)), t = indice.reduce((s, x) => s + x.length, 0); f.setUint32(0, 0x06054b50, true); f.setUint16(8, arquivos.length, true); f.setUint16(10, arquivos.length, true); f.setUint32(12, t, true); f.setUint32(16, pos, true);
    return junta([...partes, ...indice, new Uint8Array(f.buffer)]);
  }

  /* ---------- Shapefile ---------- */
  function shapefile(itens, campos, nome) {
    itens = itens.filter(t => t.pols?.length); const partes = itens.map(({ pols }) => pols.flatMap(q => q.map((a, i) => vira(fecha(a), i === 0)))), caixas = itens.map(t => caixa(t.pols)), tudo = itens.length ? uniao(caixas) : [0, 0, 0, 0];
    const cab = n => { const v = new DataView(new ArrayBuffer(100)); v.setInt32(0, 9994); v.setInt32(24, n / 2); v.setInt32(28, 1000, true); v.setInt32(32, 5, true); tudo.forEach((x, i) => v.setFloat64(36 + 8 * i, x, true)); return new Uint8Array(v.buffer) };
    const shp = [], shx = []; let pos = 100;
    partes.forEach((aneis, k) => {
      const pts = aneis.reduce((s, a) => s + a.length, 0), tam = 44 + 4 * aneis.length + 16 * pts, v = new DataView(new ArrayBuffer(8 + tam)), x = new DataView(new ArrayBuffer(8)); v.setInt32(0, k + 1); v.setInt32(4, tam / 2); x.setInt32(0, pos / 2); x.setInt32(4, tam / 2); v.setInt32(8, 5, true); caixas[k].forEach((c, i) => v.setFloat64(12 + 8 * i, c, true)); v.setInt32(44, aneis.length, true); v.setInt32(48, pts, true);
      let i = 0, o = 52 + 4 * aneis.length; aneis.forEach((a, j) => { v.setInt32(52 + 4 * j, i, true); i += a.length; for (const [x, y] of a) { v.setFloat64(o, x, true); v.setFloat64(o + 8, y, true); o += 16 } }); shp.push(new Uint8Array(v.buffer)); shx.push(new Uint8Array(x.buffer)); pos += 8 + tam;
    });
    /* dBase III: texto em UTF-8 (avisado no .cpg) com até 254 bytes, número com 4 casas */
    const larg = campos.map(([c, tipo]) => tipo === "numero" ? 18 : Math.max(1, Math.min(254, itens.reduce((m, t) => Math.max(m, utf(t.p[c] ?? "").length), 1)))), linha = 1 + larg.reduce((a, b) => a + b, 0), h = new DataView(new ArrayBuffer(33 + 32 * campos.length)), d = new Date();
    h.setUint8(0, 3); h.setUint8(1, d.getFullYear() - 1900); h.setUint8(2, d.getMonth() + 1); h.setUint8(3, d.getDate()); h.setUint32(4, itens.length, true); h.setUint16(8, 33 + 32 * campos.length, true); h.setUint16(10, linha, true);
    campos.forEach(([c, tipo, curto], i) => { utf(curto || c).slice(0, 10).forEach((b, k) => h.setUint8(32 + 32 * i + k, b)); h.setUint8(43 + 32 * i, tipo === "numero" ? 78 : 67); h.setUint8(48 + 32 * i, larg[i]); h.setUint8(49 + 32 * i, tipo === "numero" ? 4 : 0) }); h.setUint8(32 + 32 * campos.length, 13);
    const corpo = new Uint8Array(linha * itens.length + 1).fill(32); let o = 0;
    for (const t of itens) { o++; campos.forEach(([c, tipo], i) => { const v = t.p[c]; let b = utf(v == null ? "" : tipo === "numero" ? Number(v).toFixed(4).padStart(18) : v); if (b.length > larg[i]) { let n = larg[i]; while (n && (b[n] & 192) === 128) n--; b = b.slice(0, n) } corpo.set(b, o); o += larg[i] }) } corpo[o] = 26;
    return [[nome + ".shp", junta([cab(pos), ...shp])], [nome + ".shx", junta([cab(100 + 8 * itens.length), ...shx])], [nome + ".dbf", junta([new Uint8Array(h.buffer), corpo])], [nome + ".prj", utf(ESRI)], [nome + ".cpg", utf("UTF-8")]];
  }

  /* ---------- SQLite ---------- */
  const varint = n => { if (n < 0) return [255, 255, 255, 255, 255, 255, 255, 255, 256 + n]; const r = [n % 128]; n = Math.floor(n / 128); while (n) { r.unshift(n % 128 | 128); n = Math.floor(n / 128) } return r };      // até 2^53: sobra para o que se escreve aqui
  function registro(vals) {
    const tipos = [], corpo = [];
    for (const v of vals) {
      if (v == null) tipos.push(0);
      else if (v instanceof Uint8Array) { tipos.push(...varint(12 + 2 * v.length)); corpo.push(v) }
      else if (typeof v === "string") { const b = utf(v); tipos.push(...varint(13 + 2 * b.length)); corpo.push(b) }
      else if (Number.isInteger(v) && Math.abs(v) < 2 ** 31) { const d = new DataView(new ArrayBuffer(4)); d.setInt32(0, v); tipos.push(4); corpo.push(new Uint8Array(d.buffer)) }
      else { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, v); tipos.push(7); corpo.push(new Uint8Array(d.buffer)) }
    }
    let n = tipos.length + 1; if (n > 127) n++; return junta([Uint8Array.from([...varint(n), ...tipos]), ...corpo]);
  }
  /* tabelas: [{ nome, sql, linhas: [[rowid, valores]], indices: [[posições das colunas]] }] */
  function sqlite(tabelas, aplicativo = 0, versao = 0) {
    const P = 4096, pags = [null], nova = () => { pags.push(new Uint8Array(P)); return pags.length - 1 }, dv = i => new DataView(pags[i].buffer);
    const transborda = b => { const ps = []; for (let i = 0; i < b.length; i += P - 4) ps.push([nova(), b.subarray(i, i + P - 4)]); ps.forEach(([p, x], i) => { pags[p].set(x, 4); dv(p).setUint32(0, ps[i + 1]?.[0] ?? 0) }); return ps[0][0] };
    const corta = (b, maximo) => { if (b.length <= maximo) return [b]; const M = Math.floor((P - 12) * 32 / 255) - 23, K = M + (b.length - M) % (P - 4), n = K <= maximo ? K : M, d = new DataView(new ArrayBuffer(4)); d.setUint32(0, transborda(b.subarray(n))); return [b.subarray(0, n), new Uint8Array(d.buffer)] };
    const pagina = (i, tipo, celulas, direita, ini = 0) => { const v = dv(i), c = tipo === 5 ? 12 : 8; let fim = P; v.setUint8(ini, tipo); v.setUint16(ini + 3, celulas.length); celulas.forEach((x, k) => { fim -= x.length; pags[i].set(x, fim); v.setUint16(ini + c + 2 * k, fim) }); v.setUint16(ini + 5, fim); if (tipo === 5) v.setUint32(ini + 8, direita) };
    const cabem = (celulas, c) => { const g = [[]]; let u = c; for (const x of celulas) { if (u + x.b.length + 2 > P) { g.push([]); u = c } g.at(-1).push(x); u += x.b.length + 2 } return g };
    function arvore(linhas, raiz) {        // folhas cheias da esquerda para a direita, e níveis acima até sobrar uma página
      let nivel = cabem(linhas.map(([id, vals]) => { const r = registro(vals); return { id, b: junta([Uint8Array.from([...varint(r.length), ...varint(id)]), ...corta(r, P - 35)]) } }), 8), tipo = 13;
      for (;;) {
        if (nivel.length === 1) { pagina(raiz, tipo, tipo === 5 ? nivel[0].slice(0, -1).map(x => x.b) : nivel[0].map(x => x.b), tipo === 5 ? nivel[0].at(-1).p : 0); return }
        const acima = nivel.map(g => { const p = nova(); pagina(p, tipo, (tipo === 5 ? g.slice(0, -1) : g).map(x => x.b), tipo === 5 ? g.at(-1).p : 0); const id = g.at(-1).id, d = new DataView(new ArrayBuffer(4)); d.setUint32(0, p); return { id, p, b: junta([new Uint8Array(d.buffer), Uint8Array.from(varint(id))]) } }); nivel = cabem(acima, 12); tipo = 5;
      }
    }
    nova(); const mestre = [];
    for (const t of tabelas) {
      const raiz = nova(); arvore(t.linhas, raiz); mestre.push(["table", t.nome, t.nome, raiz, t.sql]);
      (t.indices || []).forEach((cols, k) => { const r = nova(), cel = t.linhas.map(([id, v]) => [cols.map(c => v[c]), id]).sort((a, b) => a[0].join("\0") < b[0].join("\0") ? -1 : 1).map(([v, id]) => { const x = registro([...v, id]); return junta([Uint8Array.from(varint(x.length)), x]) }); pagina(r, 10, cel); mestre.push(["index", `sqlite_autoindex_${t.nome}_${k + 1}`, t.nome, r, null]) });
    }
    pagina(1, 13, mestre.map((v, i) => { const r = registro(v); return junta([Uint8Array.from([...varint(r.length), ...varint(i + 1)]), r]) }), 0, 100);
    const h = dv(1); pags[1].set(utf("SQLite format 3\0")); h.setUint16(16, P); pags[1].set([1, 1, 0, 64, 32, 32], 18); h.setUint32(24, 1); h.setUint32(28, pags.length - 1); h.setUint32(40, 1); h.setUint32(44, 4); h.setUint32(56, 1); h.setUint32(60, versao); h.setUint32(68, aplicativo); h.setUint32(92, 1); h.setUint32(96, 3045000);
    return junta(pags.slice(1));
  }

  /* ---------- GeoPackage ---------- */
  function forma(pols) {
    const c = caixa(pols), aneis = pols.map(q => q.map((a, i) => vira(fecha(a), i > 0))), tam = 40 + 9 + aneis.reduce((s, q) => s + 9 + q.reduce((t, a) => t + 4 + 16 * a.length, 0), 0), v = new DataView(new ArrayBuffer(tam)); let o = 49;
    v.setUint8(0, 71); v.setUint8(1, 80); v.setUint8(3, 3); v.setInt32(4, SRS, true); [c[0], c[2], c[1], c[3]].forEach((x, i) => v.setFloat64(8 + 8 * i, x, true)); v.setUint8(40, 1); v.setUint32(41, 6, true); v.setUint32(45, aneis.length, true);
    for (const q of aneis) { v.setUint8(o, 1); v.setUint32(o + 1, 3, true); v.setUint32(o + 5, q.length, true); o += 9; for (const a of q) { v.setUint32(o, a.length, true); o += 4; for (const [x, y] of a) { v.setFloat64(o, x, true); v.setFloat64(o + 8, y, true); o += 16 } } } return new Uint8Array(v.buffer);
  }
  function geopackage(itens, campos, nome, descricao = "", quando = new Date()) {
    const com = itens.filter(t => t.pols?.length), c = com.length ? uniao(com.map(t => caixa(t.pols))) : [null, null, null, null], tab = "imoveis";
    return sqlite([
      { nome: "gpkg_spatial_ref_sys", sql: "CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL,srs_id INTEGER NOT NULL PRIMARY KEY,organization TEXT NOT NULL,organization_coordsys_id INTEGER NOT NULL,definition TEXT NOT NULL,description TEXT)",
        linhas: [[-1, ["Undefined cartesian SRS", null, "NONE", -1, "undefined", null]], [0, ["Undefined geographic SRS", null, "NONE", 0, "undefined", null]], [4326, ["WGS 84 geodetic", null, "EPSG", 4326, W84, null]], [SRS, ["SIRGAS 2000", null, "EPSG", SRS, WKT, null]]] },
      { nome: "gpkg_contents", sql: "CREATE TABLE gpkg_contents (table_name TEXT NOT NULL PRIMARY KEY,data_type TEXT NOT NULL,identifier TEXT UNIQUE,description TEXT DEFAULT '',last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),min_x DOUBLE,min_y DOUBLE,max_x DOUBLE,max_y DOUBLE,srs_id INTEGER,CONSTRAINT fk_gc_r_srs_id FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id))",
        linhas: [[1, [tab, "features", nome, descricao, quando.toISOString(), ...c, SRS]]], indices: [[0], [2]] },
      { nome: "gpkg_geometry_columns", sql: "CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL,column_name TEXT NOT NULL,geometry_type_name TEXT NOT NULL,srs_id INTEGER NOT NULL,z TINYINT NOT NULL,m TINYINT NOT NULL,CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name),CONSTRAINT uk_gc_table_name UNIQUE (table_name),CONSTRAINT fk_gc_tn FOREIGN KEY (table_name) REFERENCES gpkg_contents(table_name),CONSTRAINT fk_gc_srs FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys (srs_id))",
        linhas: [[1, [tab, "geom", "MULTIPOLYGON", SRS, 0, 0]]], indices: [[0, 1], [0]] },
      { nome: tab, sql: `CREATE TABLE ${tab} (fid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,geom MULTIPOLYGON,${campos.map(([n, t]) => `"${n}" ${t === "numero" ? "REAL" : "TEXT"}`).join(",")})`,
        linhas: itens.map(({ pols, p }, i) => [i + 1, [null, pols?.length ? forma(pols) : null, ...campos.map(([n, t]) => p[n] == null || p[n] === "" ? null : t === "numero" ? Number(p[n]) : String(p[n]))]]) },
      { nome: "sqlite_sequence", sql: "CREATE TABLE sqlite_sequence(name,seq)", linhas: [[1, [tab, itens.length]]] },
    ], 0x47504b47, 10300);
  }

  /* CSV que o Excel em português abre direto: ponto e vírgula, vírgula decimal e marca de UTF-8. */
  const csv = (itens, campos) => utf("\ufeff" + [campos.map(c => c[0]).join(";"), ...itens.map(({ p }) => campos.map(([c, t]) => p[c] == null ? "" : t === "numero" ? String(p[c]).replace(".", ",") : /[;"\n]/.test(p[c]) ? `"${String(p[c]).replace(/"/g, '""')}"` : p[c]).join(";"))].join("\r\n") + "\r\n");
  const TIPOS = { gpkg: ["GeoPackage", "application/geopackage+sqlite3"], shp: ["Shapefile", "application/zip"], kml: ["KML, para o Google Earth", "application/vnd.google-earth.kml+xml"], geojson: ["GeoJSON", "application/geo+json"], csv: ["Planilha CSV, sem desenho", "text/csv"] };
  /* Devolve [nome do arquivo, bytes, tipo]. O crédito vai dentro de cada arquivo com desenho; a planilha fica só com as colunas. */
  async function montar(tipo, itens, campos, nome, descricao = "", { credito = CREDITO, chave = CHAVE } = {}) {
    const texto = [credito, descricao].filter(Boolean).join(". "); if (tipo !== "csv") itens = itens.map(t => ({ ...t, pols: marcar(t.pols, t.p.codigo, chave) }));
    const b = tipo === "gpkg" ? geopackage(itens, campos, nome, texto) : tipo === "shp" ? await zip([...shapefile(itens, campos, nome), ["LEIA-ME.txt", utf([credito, descricao, "Coordenadas em SIRGAS 2000 (EPSG:4674)."].filter(Boolean).join("\r\n") + "\r\n")]]) : tipo === "kml" ? kml(itens, campos, nome, texto) : tipo === "geojson" ? geojson(itens, campos, nome, texto) : csv(itens, campos); return [`${nome}.${tipo === "shp" ? "zip" : tipo}`, b, TIPOS[tipo][1]];
  }
  return { TIPOS, CREDITO, CREDITO_SICAR, marcar, montar, geojson, kml, kmlPintado, shapefile, zip, geopackage, sqlite, csv };
})();
if (typeof module !== "undefined") module.exports = Formatos; else if (typeof Deno !== "undefined") globalThis.Formatos = Formatos;
