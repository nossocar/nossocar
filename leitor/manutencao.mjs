// Quando o governo põe o Sicar em manutenção, toda pergunta é desviada para um aviso com a volta prevista. Isto não é uma recusa:
// ninguém pediu para pararmos, então não vale a pausa de 24 horas. Usado pelo leitor/ e por verde/.
// O aviso só vem com a data para quem pede uma página (text/html); quem pede dados recebe outra resposta, sem ela.
export const AVISO = "https://consulta.car.gov.br/manutencao";
export const desviou = (http, destino) => http >= 300 && http < 400 && /\/?manutencao\b/i.test(destino || "");
/** O texto do aviso vira {ate: "2026-12-26T07:00"}, no horário de Brasília. Sem data no aviso, ate é nulo. Outro texto qualquer devolve nulo. */
export function aviso(texto) {
  const t = String(texto || "").slice(0, 200000).replace(/<[^>]*>/g, " ");
  if (!/manuten/i.test(t) || !/indispon|tempor/i.test(t)) return null;
  const m = /(\d{1,2})\s*(?:h|:)\s*([0-5]\d)?\D{0,30}(\d{2})\/(\d{2})\/(\d{4})/i.exec(t);
  return { ate: m && +m[1] < 24 && +m[3] <= 31 && +m[4] <= 12 ? `${m[5]}-${m[4]}-${m[3]}T${m[1].padStart(2, "0")}:${m[2] || "00"}` : null };
}
/** r: {http, destino, texto}. le(url) lê o aviso, uma vez, para saber a volta. */
export async function emManutencao(r, le) {
  const direto = aviso(r.texto);
  if (direto || !desviou(r.http, r.destino)) return direto;
  try { return aviso(await le(AVISO)) || { ate: null } } catch { return { ate: null } }
}
