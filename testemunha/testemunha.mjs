// A testemunha: uma segunda cópia dos selos, fora do GitHub, em São Paulo. Uma vez por dia lê a corrente publicada de cada estado e guarda só o que é novo.
// Se um elo antigo tiver mudado, não guarda nada por cima: avisa. Assim, nem quem controla os repositórios consegue refazer o passado sem deixar rastro.
export const REGIOES = { norte: "ac am ap pa ro rr to", nordeste: "al ce ma pb pe pi rn se", bahia: "ba", "centro-oeste": "df go ms mt", sudeste: "es mg rj sp", sul: "pr rs sc" };
const BILHETE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, SITE = "https://nossocar.github.io/", ZERO = "0".repeat(64), MAIOR = 4_000_000;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const sha = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (x) => x.toString(16).padStart(2, "0")).join("");
const para64 = (b) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };

/** Confere a corrente publicada contra o último elo guardado. ultimo: { seq, linha } ou null. Devolve { novos: [[seq, linha]] } ou { erro }. */
export async function compara(texto, ultimo) {
  const linhas = texto.split("\n").filter(Boolean);
  if (ultimo && linhas[ultimo.seq - 1] !== ultimo.linha) return { erro: linhas.length < ultimo.seq ? "a corrente publicada ficou mais curta" : `o elo ${ultimo.seq} publicado é diferente do guardado` };
  let ant = ultimo ? await sha(ultimo.linha) : ZERO;
  const novos = [];
  for (let i = ultimo?.seq ?? 0; i < linhas.length; i++) {
    let e;
    try { e = JSON.parse(linhas[i]); } catch { return { erro: `o elo ${i + 1} não é legível` }; }
    if (e.seq !== i + 1 || e.anterior !== ant) return { erro: `a corrente quebra no elo ${i + 1}` };
    novos.push([e.seq, linhas[i]]);
    ant = await sha(linhas[i]);
  }
  return { novos };
}

/** amb: usa(bilhete), anota(bilhete, resultado), ultimos() -> [{ uf, seq, linha }], guarda(uf, seq, linha, tsr), pede(url) -> Response, espera(ms) */
export async function atende(req, amb) {
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  const { bilhete } = await req.json().catch(() => ({}));
  if (!BILHETE.test(String(bilhete ?? ""))) return json({ erro: "sem bilhete" }, 401);
  if (await amb.usa(bilhete) !== "testemunha") return json({ erro: "bilhete vencido, usado ou de outra tarefa" }, 401);
  const tem = new Map((await amb.ultimos()).map((x) => [x.uf, x])), r = {}, erros = {};
  for (const [regiao, ufs] of Object.entries(REGIOES)) for (const uf of ufs.split(" ")) {
    const base = `${SITE}dados-${regiao}/${uf}/`;
    try {
      const x = await amb.pede(base + "selos.txt");
      if (x.status === 404) { await x.body?.cancel(); erros[uf] = "sem selos publicados"; continue; }
      if (!x.ok) throw Error(`selos.txt: ${x.status}`);
      const t = await x.text();
      if (t.length > MAIOR) throw Error("arquivo grande demais");
      const { novos, erro } = await compara(t, tem.get(uf) ?? null);
      if (erro) { erros[uf] = erro; continue; }
      for (const [seq, linha] of novos) {
        const c = await amb.pede(`${base}selos/${String(seq).padStart(6, "0")}.tsr`), b = c.ok ? new Uint8Array(await c.arrayBuffer()) : (await c.body?.cancel(), null);
        await amb.guarda(uf, seq, linha, b && b.length < 40_000 ? para64(b) : null);
      }
      r[uf] = novos.length;
    } catch (e) { erros[uf] = String(e?.message ?? e).slice(0, 120); }
    await amb.espera(150);
  }
  const certo = !Object.keys(erros).length;
  await amb.anota(bilhete, { certo, novos: r, erros });
  return json({ certo, novos: r, erros }, certo ? 200 : 502);
}
