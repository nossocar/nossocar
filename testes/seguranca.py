"""Um texto de fora pode virar programa na nossa página? Põe código dentro de cada nome que vem dos dados e em tudo o que uma pessoa pode escrever,
abre as telas num navegador de verdade e confere que nada foi executado. No fim, prova a segunda barreira sozinha: a política de segurança da página.

python testes/seguranca.py     monta o site com a base que vem no repositório e testa aqui mesmo, sem falar com ninguém de fora
"""
import functools, http.server, json, os, re, subprocess, sys, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

MAU = "<img src=x onerror=\"(window.__rodou=window.__rodou||[]).push(1)\">'\"><svg/onload=1>"
# Suja todo texto livre no momento em que a página lê os dados. As impressões digitais já foram conferidas, então o que chega às telas é o pior caso.
SUJA = """(() => { const MAU = %s, le = JSON.parse; addEventListener('securitypolicyviolation', e => (window.__barrou = window.__barrou || []).push(e.effectiveDirective)); if (!%%s) return; window.__sujos = 0;
const livre = v => v.length < 140 && !/^https?:|^[A-Z]{2}-\\d{7}|^\\d|^[0-9a-f]{8,}$/i.test(v) && (/ /.test(v) && /[a-zà-ú]{3}/.test(v) && !/[`~|{}[\\]^@\\\\]/.test(v) || /^[A-ZÀ-Ú][a-zà-ú]{3,}$/.test(v));
JSON.parse = (t, r) => le(t, (k, v) => { if (typeof v === 'string' && livre(v)) { window.__sujos++; v += MAU } return r ? r(k, v) : v }); Response.prototype.json = function () { return this.text().then(t => JSON.parse(t)) } })()""" % json.dumps(MAU)
RODOU = "() => (window.__rodou || []).length + document.querySelectorAll('img[src=\"x\"], svg[onload]').length"


class Quieto(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def main():
    erros, sujos = [], 0
    with tempfile.TemporaryDirectory() as d, sync_playwright() as p:
        for c in (["regiao", f"{d}/dados-sul", "publico"], ["portal", f"{d}/nossocar"]):
            subprocess.run([sys.executable, "-m", "nossocar", *c], check=True, stdout=subprocess.DEVNULL)
        for r in ("norte", "nordeste", "bahia", "centro-oeste", "sudeste"):
            Path(d, f"dados-{r}").mkdir(); Path(d, f"dados-{r}/indice.json").write_text("[]")
        s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quieto, directory=d)); threading.Thread(target=s.serve_forever, daemon=True).start()
        base, b = f"http://127.0.0.1:{s.server_port}/nossocar/", p.chromium.launch(channel=os.environ.get("NAVEGADOR") or None)
        e = json.loads(Path(d, "dados-sul/indice.json").read_text())[0]; ibge = e["ibges"][0]
        cod = json.loads(next(Path("publico/v1/imoveis", str(ibge)).glob("*.json")).read_text())[0][0]

        def abre(caminho, suja, faz=None):
            nonlocal sujos
            g = b.new_page(); g.add_init_script(SUJA % json.dumps(suja)); g.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: r.abort())
            g.on("pageerror", lambda x: erros.append(f"{caminho[:40]}: a página quebrou: {x}"))
            g.goto(base + caminho); g.wait_for_timeout(3500)
            if faz: faz(g); g.wait_for_timeout(2500)
            g.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
            n, barrou = g.evaluate(RODOU), g.evaluate("window.__barrou || []"); sujos += g.evaluate("window.__sujos || 0"); g.close()
            if n or barrou: erros.append(f"{caminho[:40]}: {n} trechos de fora viraram página; barrados: {barrou}")

        for c in ("", "#sc", f"#sc-{ibge}", f"#{cod}", "painel.html", "painel.html?uf=sc", "painel.html?uf=sc#credito", "painel.html?uf=sc#mudancas", "painel.html?uf=sc#auditoria", "diario.html", "dados.html", "o-que-faz.html"):
            abre(c, True)
        for c in ("#" + MAU, "?q=" + MAU, "painel.html?uf=sc&q=" + MAU, "painel.html?uf=" + MAU, "painel.html#c=" + MAU, "#%E0%A4%A", "painel.html?uf=sc#c=%E0%A4%A"):
            abre(c, False)
        abre("", False, lambda g: (g.fill("#cod", MAU), g.press("#cod", "Enter")))
        abre("", False, lambda g: g.set_input_files("#planilha", {"name": "lista<img src=x>.csv", "mimeType": "text/csv", "buffer": f"{cod};{MAU}\n{MAU}\n".encode()}))
        # e se um texto escapasse do filtro das telas?
        g = b.new_page(); g.add_init_script(SUJA % "false"); g.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: r.abort()); g.goto(base); g.wait_for_timeout(1000)
        g.evaluate("m => { const d = document.createElement('div'); d.innerHTML = m; document.body.append(d); for (const x of [{ textContent: 'window.__rodou = [1]' }, { src: 'https://exemplo.invalido/x.js' }]) document.body.append(Object.assign(document.createElement('script'), x)) }", MAU); g.wait_for_timeout(1000)
        if g.evaluate("window.__rodou") or len(g.evaluate("window.__barrou || []")) < 3: erros.append("a política de segurança deixou passar")
        b.close(); s.shutdown()
    if sujos < 50: erros.append(f"só {sujos} textos foram sujados: a prova não chegou aos dados")
    print("\n".join(erros) or f"segurança: {sujos} textos com código dentro, nenhum executado; a segunda barreira segurou sozinha"); return bool(erros)


if __name__ == "__main__":
    sys.exit(main())
