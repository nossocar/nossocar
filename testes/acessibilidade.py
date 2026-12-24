"""Acessibilidade medida numa tela de verdade: o axe-core (WCAG 2.2 A e AA) em cada tela, e o que ele não mede: teclado, tela estreita e texto espaçado.

python testes/acessibilidade.py ENDEREÇO --axe axe.min.js [--saida resultado.json]     sem --axe, só as provas próprias
O eMAG, modelo do governo brasileiro, segue as WCAG: por isso a régua é a mesma. Ferramenta automática não vê tudo; falta a prova com quem usa leitor de tela.
"""
import argparse, json, re, sys
from datetime import datetime, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

REGRAS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]
EMBARGO, LISTA = "MG-3128907-3081978F23F84A3DB5D85577162C8CF3", "MG-3128907-3081978F23F84A3DB5D85577162C8CF3\nMG-3128907-0000000000000000000000000000AAAA\n"
PRONTO = "() => { const h = document.querySelector('#veredito'); return h && h.offsetParent && h.textContent.trim().length > 3 && !/…$/.test(h.textContent) }"


def ficha(g): g.wait_for_function(PRONTO, timeout=90_000); g.wait_for_timeout(5000)
def menu(g): g.click("#abre-menu"); g.wait_for_timeout(700)
def abre_tudo(g): ficha(g); g.evaluate("document.querySelectorAll('#folha details').forEach(d => d.open = true)"); g.wait_for_timeout(400)
def lista(g):
    g.set_input_files("#planilha", {"name": "lista.csv", "mimeType": "text/csv", "buffer": LISTA.encode()}); g.wait_for_timeout(6000)
def nada(g):
    g.fill("#cod", "xyzxyz qwerty"); g.press("#cod", "Enter"); g.wait_for_timeout(3500)


TELAS = [("Entrada", "", None), ("Menu aberto", "", menu), ("Busca que não acha", "", nada), ("Imóvel com embargo", "#" + EMBARGO, abre_tudo), ("Município", "#mg-3128907", ficha), ("Lista de imóveis", "", lista),
         ("O que já faz", "o-que-faz.html", None), ("Diário", "diario.html", None), ("Dados abertos", "dados.html", None), ("Funcionamento", "funcionamento.html", None), ("Painel de auditoria", "painel.html", None)]
LARGURA = "() => document.scrollingElement.scrollWidth - innerWidth"
ESPACO = "*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}"      # WCAG 1.4.12
# Um texto cortado: a caixa esconde o que sobra e o texto não cabe nela.
CORTADO = """() => [...document.querySelectorAll('button,a,h1,h2,h3,p,li,label,summary')].filter(e => { const c = getComputedStyle(e); return e.offsetParent && e.textContent.trim() && /hidden|clip/.test(c.overflowX + c.overflowY) && c.clip === 'auto' && c.clipPath === 'none' && (e.scrollHeight > e.clientHeight + 4 || e.scrollWidth > e.clientWidth + 4) }).map(e => (e.id ? '#' + e.id : e.tagName) + ': ' + e.textContent.trim().slice(0, 40)).slice(0, 5)"""
FOCO = """() => { const e = document.activeElement, r = e.getBoundingClientRect(), dentro = r.width && r.height && r.bottom > 0 && r.top < innerHeight; const cima = dentro && document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2)));
 return { quem: (e.id ? '#' + e.id : e.tagName.toLowerCase()) + ' ' + (e.getAttribute('aria-label') || e.textContent || e.placeholder || '').trim().slice(0, 30), corpo: e === document.body, dentro: !!dentro, tapado: !!cima && !(e.contains(cima) || cima.contains(e) || e.labels && [...e.labels].some(l => l.contains(cima))), visivel: [e, e.parentElement].some(q => { const c = getComputedStyle(q); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2 || c.boxShadow !== 'none' }) } }"""


def teclado(g, base):
    """Do começo ao veredito sem tocar no mouse. Devolve a lista do que falhou."""
    e = []
    g.goto("about:blank"); g.goto(base); g.wait_for_function("window.nossoCAR"); g.wait_for_timeout(1500)
    vistos = []
    for _ in range(40):
        g.keyboard.press("Tab"); g.wait_for_timeout(60); f = g.evaluate(FOCO)
        if f["corpo"]: break
        if f["quem"] in vistos: break
        vistos.append(f["quem"])
        if not f["dentro"]: e.append(f"o foco sai da tela em {f['quem']}")
        elif f["tapado"]: e.append(f"o foco fica tapado em {f['quem']}")
        if not f["visivel"]: e.append(f"não dá para ver o foco em {f['quem']}")
    if not any(v.startswith("#cod ") for v in vistos): e.append("a busca não recebe o foco pelo teclado")
    g.focus("#cod"); g.keyboard.type(EMBARGO, delay=2); g.keyboard.press("Enter")
    try: ficha(g)
    except Exception: return e + ["a busca pelo teclado não abre o imóvel"], vistos
    if g.evaluate("document.activeElement.id") != "veredito": e.append(f"ao abrir o imóvel, o foco não vai para a resposta (está em {g.evaluate(FOCO)['quem']})")
    n, dentro = 0, []
    for _ in range(60):
        g.keyboard.press("Tab"); g.wait_for_timeout(40); f = g.evaluate(FOCO)
        if f["corpo"] or f["quem"] in dentro[:-1]: break
        dentro.append(f["quem"]); n += 1
        if not f["dentro"]: e.append(f"na ficha, o foco sai da tela em {f['quem']}")
        if not f["visivel"]: e.append(f"na ficha, não dá para ver o foco em {f['quem']}")
    g.keyboard.press("Escape"); g.wait_for_timeout(1500)
    if g.evaluate("(document.querySelector('#folha') || {}).offsetParent && !document.querySelector('#folha').hidden && document.querySelector('#folha').getBoundingClientRect().top < innerHeight"): e.append("Esc não fecha a ficha")
    return e, vistos + dentro


def main(a):
    axe, r, proprias = Path(a.axe).read_text() if a.axe else None, [], {}
    with sync_playwright() as p:
        b = p.chromium.launch(channel=a.navegador or None, args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
        novo = lambda l, h, **o: b.new_context(viewport={"width": l, "height": h}, locale="pt-BR", service_workers="block", bypass_csp=True, **o)
        for aparelho, l, h in (("celular", 390, 844), ("computador", 1280, 800)):
            c = novo(l, h, reduced_motion="reduce")
            for nome, cam, faz in TELAS:
                g = c.new_page()
                if a.rota: a.rota(g)
                x = {"tela": nome, "aparelho": aparelho}
                try:
                    g.goto(a.base + cam); g.wait_for_load_state("load"); g.wait_for_timeout(3000)
                    if faz: faz(g)
                    if axe:
                        g.evaluate(axe + ";0")
                        v = g.evaluate("(tags) => axe.run(document, { runOnly: tags, resultTypes: ['violations', 'incomplete'] }).then(r => ({ versao: r.testEngine.version, passou: r.passes.length, violacoes: r.violations.map(v => ({ regra: v.id, peso: v.impact, wcag: v.tags.filter(t => /^wcag\\d{3}/.test(t)), n: v.nodes.length, onde: v.nodes.slice(0, 4).map(n => n.target.join(' ') + ' | ' + (n.failureSummary || '').split('\\n').slice(1).join(' ').slice(0, 170)) })), olhar: r.incomplete.map(v => v.id + ' ×' + v.nodes.length) }))", REGRAS)
                        x |= v
                    sobra = g.evaluate(LARGURA)
                    if sobra > 1: x["sobra"] = sobra
                    g.add_style_tag(content=ESPACO); g.wait_for_timeout(300)
                    if (k := g.evaluate(CORTADO)): x["cortado"] = k
                except Exception as erro: x["erro"] = str(erro).split("\n")[0][:200]
                r.append(x); g.close(); print(json.dumps(x, ensure_ascii=False), flush=True)
            c.close()
        # 1.4.10: a 320 pixels de largura (o mesmo que ampliar 400% num computador), nada pede rolagem para o lado
        c = novo(320, 640); g = c.new_page(); a.rota and a.rota(g); ruim = []
        for nome, cam, faz in TELAS:
            g.goto("about:blank"); g.goto(a.base + cam); g.wait_for_timeout(2500)
            try: faz and faz(g)
            except Exception as erro: ruim.append(f"{nome}: {str(erro)[:80]}"); continue
            if (s := g.evaluate(LARGURA)) > 1: ruim.append(f"{nome}: sobram {s} pixels")
        proprias["Tela de 320 pixels sem rolagem para o lado"] = ruim; c.close()
        for aparelho, l, h in (("computador", 1280, 800), ("celular", 390, 844)):
            c = novo(l, h, reduced_motion="reduce"); g = c.new_page(); a.rota and a.rota(g)
            e, ordem = teclado(g, a.base); proprias[f"Do começo ao veredito só pelo teclado, no {aparelho}"] = e; print(" > ".join(ordem)); c.close()
        b.close()
    s = {"quando": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "regua": "WCAG 2.2, níveis A e AA", "ferramenta": f"axe-core {next((x['versao'] for x in r if 'versao' in x), 'não usado')}",
         "telas": len(r), "violacoes": sum(v["n"] for x in r for v in x.get("violacoes", []) if v["wcag"]), "recomendacoes": sum(v["n"] for x in r for v in x.get("violacoes", []) if not v["wcag"]),
         "proprias": {k: v or "certo" for k, v in proprias.items()}, "erros": [f"{x['tela']} ({x['aparelho']}): {x['erro']}" for x in r if "erro" in x], "sobras": [f"{x['tela']} ({x['aparelho']}): {x.get('sobra', '')} {x.get('cortado', '')}" for x in r if "sobra" in x or "cortado" in x]}
    print("RESUMO " + json.dumps(s, ensure_ascii=False))
    if a.saida: Path(a.saida).write_text(json.dumps(s | {"detalhe": r}, ensure_ascii=False, indent=1))
    return 1 if s["violacoes"] or s["erros"] or s["sobras"] or any(proprias.values()) else 0


if __name__ == "__main__":
    a = argparse.ArgumentParser(); a.add_argument("base"); a.add_argument("--axe"); a.add_argument("--saida"); a.add_argument("--navegador", default=""); a.add_argument("--dados", help="de onde vêm os dados das regiões, quando o endereço é uma cópia local"); a = a.parse_args()
    a.rota = (lambda g: g.route(re.compile(r"^https?://[^/]+/dados-"), lambda r: r.fulfill(response=r.fetch(url=a.dados + r.request.url.split("/", 3)[3].join(["/", ""]))))) if a.dados else None
    sys.exit(main(a))
