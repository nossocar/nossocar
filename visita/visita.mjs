/* Conta as visitas sem saber de quem são. Recebe a página, de que tipo de site a pessoa veio e se é a primeira vez no dia.
   Não lê nem guarda o endereço de internet, e não aceita nenhum outro texto: o que não está nestas listas vira "outra" ou é recusado. */
export const PAGINAS = ["inicio", "consulta", "painel", "dados", "diario", "funcionamento", "o-que-faz"];
export const ORIGENS = ["direto", "interno", "google", "linkedin", "whatsapp", "github", "convite", "qr", "email", "outra"];
const SITE = "https://nossocar.github.io", ROBO = /bot|crawl|spider|headless|preview|lighthouse|monitor|curl|python/i;
const CAB = { "access-control-allow-origin": SITE, "access-control-allow-methods": "POST", "cache-control": "no-store", vary: "origin" };

export function criar({ conta, erro }) {
  return async req => {
    const vazio = s => new Response(null, { status: s, headers: CAB });
    if (req.method === "OPTIONS") return vazio(204);
    if (req.method !== "POST") return vazio(405);
    if (req.headers.get("origin") !== SITE) return vazio(403);
    const agente = req.headers.get("user-agent") || ""; if (!agente || ROBO.test(agente)) return vazio(204);
    let v; try { const t = await req.text(); if (t.length > 200) return vazio(413); v = JSON.parse(t); } catch { return vazio(400); }
    if (!v || !PAGINAS.includes(v.p)) return vazio(400);
    const pais = (req.headers.get("cf-ipcountry") || "").toUpperCase();
    try { await conta({ pagina_: v.p, origem_: ORIGENS.includes(v.o) ? v.o : "outra", pais_: /^[A-Z]{2}$/.test(pais) ? pais : "??", aparelho_: /Mobi|Android|iPhone|iPad/i.test(agente) ? "celular" : "computador", novo_: v.n === 1 }); }
    catch (e) { erro(e); }
    return vazio(204);
  };
}
