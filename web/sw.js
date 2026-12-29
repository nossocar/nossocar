/* Depois da primeira visita, o site abre sem internet com a última publicação vista. */
const CASCA = "casca-19";
/* Cada base (v1/ solta ou um estado de um site de região) tem a própria gaveta. */
const gaveta = p => { const m = /\/(dados-[a-z-]+\/[a-z]{2}|v1)\/(.+)$/.exec(p); return m && ["base:" + m[1], m[2]] };
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CASCA).then(c => c.addAll(["./", "painel.html", "funcionamento.html", "dados.html", "diario.html", "o-que-faz.html", "carga.json", "visita.js", "nucleo.js", "qr.js", "pergunta.js", "mapa3d.js", "credito.js", "satelite.js", "app.js", "resposta.js", "historia.js", "lugar.js", "verde.js", "formatos.js", "dados.js", "diario.js", "faz.js", "chao.js", "tres.js", "globo.js", "entrada.js", "relatorio.js", "luzes.json", "contorno.json", "img/terra.webp", "img/brasil-m.webp", "fontes/titulo.woff", "fontes/texto.woff", "fontes/forte.woff", "desempenho.json", "acessibilidade.json", "app.webmanifest", "icone.svg"].map(x => new Request(x, /^(?:img|fontes)\//.test(x) ? {} : { cache: "reload" }))))) });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CASCA && !n.startsWith("base:")).map(n => caches.delete(n)))).then(() => self.clients.claim())));
const guarda = async (nome, req, res) => { if (res.ok) await (await caches.open(nome)).put(req, res.clone()); return res };
const rede = (nome, req) => fetch(req, { cache: "no-store" }).then(r => guarda(nome, req, r)).catch(async () => (await caches.match(req)) || Response.error());
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.includes("/dados-ambientais/")) return e.respondWith(rede("base:ambientais", e.request));      /* cresce toda noite: primeiro a rede */
  const g = gaveta(u.pathname);
  if (g && g[1] === "atual.json") e.respondWith((async () => {
    try {
      const r = await fetch(e.request, { cache: "no-store" }), novo = await r.clone().json(), v = await caches.match(e.request);
      if (v && (await v.json()).manifesto !== novo.manifesto) await caches.delete(g[0]);      /* publicação nova: descarta tudo da anterior */
      return guarda(g[0], e.request, r);
    } catch { return (await caches.match(e.request)) || Response.error() }
  })());
  else if (g && /^(?:diario\.txt|credito\.json|selo\.json|problemas\.json|onde\.json|novidades\.json)$/.test(g[1]) || /\/(?:indice|luzes|funcionamento|novidades)\.json$/.test(u.pathname)) e.respondWith(rede(g ? g[0] : CASCA, e.request));
  else if (g) e.respondWith((async () => (await caches.match(e.request)) || guarda(g[0], e.request, await fetch(e.request)))());
  else e.respondWith(fetch(e.request, e.request.mode === "navigate" ? { cache: "no-cache" } : undefined).then(r => guarda(CASCA, e.request, r)).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || (e.request.mode === "navigate" ? caches.match(/(painel|funcionamento|dados|diario|o-que-faz)\.html$/.exec(u.pathname)?.[0] || "./") : Response.error())));
});
