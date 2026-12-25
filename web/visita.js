/* Conta a visita sem saber de quem é: a página, o tipo de site de onde veio, se é do Brasil ou de fora e se é a primeira vez no dia. Sem cookie, sem endereço e sem o imóvel consultado.
   No aparelho fica só o dia da última visita. Com ?naocontar no endereço, este aparelho sai da conta; com ?naocontar=0, volta. */
const Visita = (() => {
  const FUNCAO = "https://ilkkcruizmtrihkhbbyy.supabase.co/functions/v1/visita", CONVITES = ["convite", "linkedin", "whatsapp", "qr", "email"];
  const pagina = c => /([a-z-]+)\.html$/.exec(c)?.[1].replace(/^index$/, "inicio") || "inicio";
  const origem = (ref, de) => {
    if (CONVITES.includes(de)) return de; if (!ref) return "direto"; let h; try { h = new URL(ref).hostname } catch { return "outra" }
    return h === "nossocar.github.io" ? "interno" : /(^|\.)google\./.test(h) ? "google" : /linkedin|^lnkd\.in$/.test(h) ? "linkedin" : /whatsapp|^wa\.me$|(^|\.)wl\.co$/.test(h) ? "whatsapp" : /(^|\.)github\.com$/.test(h) ? "github" : "outra";
  };
  const brasil = z => +(/^Brazil\/|^America\/(Sao_Paulo|Araguaina|Bahia|Belem|Boa_Vista|Campo_Grande|Cuiaba|Eirunepe|Fortaleza|Maceio|Manaus|Noronha|Porto_Acre|Porto_Velho|Recife|Rio_Branco|Santarem)$/.test(z || ""));      /* pelo fuso do aparelho, que não sai dele */
  if (typeof document === "undefined") return { origem, pagina, brasil };
  let fora = location.hostname !== "nossocar.github.io" || navigator.webdriver || navigator.globalPrivacyControl || navigator.doNotTrack === "1", novo = 0; const q = new URLSearchParams(location.search);
  try {
    if (q.has("naocontar")) { if (q.get("naocontar") === "0") localStorage.removeItem("nossocar-naocontar"); else localStorage.setItem("nossocar-naocontar", "1") }
    if (localStorage.getItem("nossocar-naocontar")) fora = true;
    else if (!fora) { const hoje = new Date().toLocaleDateString("sv"); novo = +(localStorage.getItem("nossocar-visita") !== hoje); localStorage.setItem("nossocar-visita", hoje) }
  } catch { }
  const manda = (p, n = 0) => { if (!fora) try { navigator.sendBeacon(FUNCAO, JSON.stringify({ p, o: origem(document.referrer, q.get("de")), n, b: brasil(Intl.DateTimeFormat().resolvedOptions().timeZone) })) } catch { } };
  const visto = () => manda(pagina(location.pathname), novo); document.visibilityState === "visible" ? setTimeout(visto, 1500) : document.addEventListener("visibilitychange", visto, { once: true });
  return { origem, pagina, consulta: () => manda("consulta"), fora };
})();
if (typeof module !== "undefined") module.exports = Visita;
