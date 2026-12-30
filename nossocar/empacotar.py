"""Junta a publicação em poucos arquivos, para hospedagens que limitam a quantidade deles.

O conteúdo de cada bloco é o mesmo, byte a byte, então as provas e as impressões digitais continuam valendo.
  d/{i}.json   tudo de um município (i = posição dele no manifesto)
  l/{k}.json   resumo e histórico de vários municípios, para buscas no estado inteiro
"""
import base64
import gzip
import hashlib
import json
import os
import re
import shutil
import time
import urllib.request
from datetime import date, timedelta

from . import geo, novidades
from .modelo import SIGLA, etapa, na_fila

LOTE = 4_000_000


def _grava(caminho, txt, gz):
    b = txt.encode()
    with open(caminho + (".gz" if gz else ""), "wb") as f:
        f.write(gzip.compress(b, 9, mtime=0) if gz else b)      # mtime=0: mesmo conteúdo, mesmo arquivo


def dados(origem, b, gz=False):
    """Pacotes de um estado na pasta b. Devolve a lista que diz em que lote está cada município."""
    v1 = os.path.join(origem, "v1")
    for d in ("d", "l", "publicacoes"):
        os.makedirs(os.path.join(b, d))
    atual = json.load(open(os.path.join(v1, "atual.json"), encoding="utf-8"))
    man = f"publicacoes/{atual['publicacao']:06d}.json"
    for n in ("atual.json", "diario.txt", "panorama.json", man):
        shutil.copy(os.path.join(v1, n), os.path.join(b, n))
    if gz:                                  # a lista de impressões digitais, para a conferência por fora
        lista = man.replace(".json", "-arquivos.json")
        _grava(os.path.join(b, lista), open(os.path.join(v1, lista), encoding="utf-8").read(), True)
    for n in ("selo.json", "selos.txt"):
        if os.path.exists(os.path.join(v1, n)):
            shutil.copy(os.path.join(v1, n), os.path.join(b, n))
    for d in ("mudancas", "carimbos", "selos"):
        if os.path.isdir(os.path.join(v1, d)):
            shutil.copytree(os.path.join(v1, d), os.path.join(b, d))
    lotes, lote, peso, onde = [], [], 0, []
    for i, m in enumerate(json.load(open(os.path.join(v1, man), encoding="utf-8"))["municipios"]):
        c = m["ibge"]
        nomes = [f"municipios/{c}.json", f"historico/{c}.json", f"mapas/{c}.json"]
        nomes += [f"{p}/{c}.json" for p in ("contornos", "cruzamentos") if os.path.exists(os.path.join(v1, p, c + ".json"))]
        nomes += [f"imoveis/{c}/{n}" for n in sorted(os.listdir(os.path.join(v1, "imoveis", c)))]
        _grava(os.path.join(b, "d", f"{i}.json"), _junta(v1, nomes), gz)
        t = sum(os.path.getsize(os.path.join(v1, n)) for n in nomes[:2])
        if lote and peso + t > LOTE:
            lotes.append(lote)
            lote, peso = [], 0
        lote += nomes[:2]
        peso += t
        onde.append(len(lotes))
    for k, nomes in enumerate(lotes + [lote]):
        _grava(os.path.join(b, "l", f"{k}.json"), _junta(v1, nomes), gz)
    return onde


def quadros(v1, muns, hoje):
    """Quadrados de 0,25 grau: quantos imóveis há, a situação mais comum e os anos de espera (em décimos).
    Devolve também quantos imóveis dependem do órgão, do dono ou de ninguém (modelo.etapa)."""
    base = (date.fromisoformat(hoje) - date(2012, 1, 1)).days
    q, etapas = {}, [0] * 5
    for m in muns:
        r = json.load(open(os.path.join(v1, "municipios", m["ibge"] + ".json"), encoding="utf-8"))
        fila, passo = [na_fila(c) for c in r["condicoes"]], [etapa(c) for c in r["condicoes"]]
        for c in r["cond"]:
            etapas[passo[c]] += 1
        for x, y, s, c, dia in zip(r["x"], r["y"], r["sit"], r["cond"], r["criado"]):
            if x is None or not (geo.BRASIL[0] <= x / 1e5 <= geo.BRASIL[2] and geo.BRASIL[1] <= y / 1e5 <= geo.BRASIL[3]):
                continue
            k = q.setdefault((x // 25000, y // 25000), [0, 0, 0, 0, 0, 0])
            k[s] += 1
            if s != 3 and fila[c] and dia is not None:
                k[4] += 1
                k[5] += max(0, base - dia)
    return [[x, y, sum(k[:4]), k.index(max(k[:4])), round(k[5] / k[4] * 10 / 365) if k[4] else -1]
            for (x, y), k in sorted(q.items())], etapas


def grupo(sit, x, ibama):
    """Em que grupo o imóvel cai, com as mesmas regras de web/credito.js: 0 impede ou precisa conferir já, 1 vai precisar de documento,
    2 bom saber, 3 nada consta. `x` é o registro do arquivo de crédito do município."""
    temas, _, lim, oficial = x[:4]
    temas, e = temas or [0] * 5, ((x[4] if len(x) > 4 else 0) or []) + [0] * 7
    emb = e[3] and any(t[2] != "o" for t in e[1])
    so_sicar = temas[3] > 0 and (not ibama or not e[3] and not e[4])
    if sit in "23" or emb or e[2] or any(v > 0 for v in temas[:3]) or so_sicar:
        return 0
    return 1 if lim or oficial else 2 if e[3] or e[4] or e[5] or e[6] or temas[4] > 0 else 3


def recentes(v1, hoje, dias=30):
    """As publicações que só trazem mudanças dos últimos `dias`: a leitura anterior a elas também precisa ser recente. Igual a recentes em web/nucleo.js.
    Devolve os números e o dia da leitura mais antiga, a partir do qual dá para dizer o que mudou."""
    corte = (date.fromisoformat(hoje) - timedelta(days=dias)).isoformat()
    with open(os.path.join(v1, "diario.txt"), encoding="utf-8") as f:
        linhas = [x for x in map(json.loads, f) if x["resultado"] in ("publicada", "sem_mudanca")]
    r, antes, desde = set(), None, None
    for x in linhas:
        if x["resultado"] == "publicada" and antes and antes >= corte:
            r.add(x["publicacao"])
            desde = desde or antes
        antes = x["data"]
    return r, desde or max(corte, linhas[-1]["data"] if linhas else hoje)


def analisados(hist, pubs):
    """Os códigos que o órgão ambiental analisou nestas publicações: esperavam e passaram a ter um resultado."""
    return {e[1] for e in hist if e[0] in pubs and e[2] == "condicao" and etapa(e[3]) == 0 and etapa(e[4]) in (1, 2)}


def problemas(v1, c, muns):
    """O estado de um lugar numa olhada: por município, quantos imóveis em cada grupo, com embargo do Ibama, com área a recompor e
    quantos foram analisados no último mês.
    `luzes` são os quadrados de 0,25 grau com imóveis embargados que o Sicar ainda não marca (ver a entrada do site)."""
    ibama, linhas, luz, sem_marca = bool(c["total"].get("ibama_em")), [], {}, 0
    pubs, desde = recentes(v1, c["data"])
    for i, m in enumerate(muns):
        le = lambda p: json.load(open(os.path.join(v1, p, m["ibge"] + ".json"), encoding="utf-8"))
        a, r, g, n = le("credito"), le("municipios"), [0] * 4, 0
        onde = {v[:a["k"]]: k for k, v in enumerate(r["cod"])}
        for k, s in enumerate(a["sit"]):
            cod = a["cod"][k * a["k"]:(k + 1) * a["k"]]
            x = a["x"].get(cod) or [0, 0, 0, 0]
            g[grupo(s, x, ibama)] += 1
            if len(x) < 5 or not x[4] or not x[4][3]:
                continue
            n += 1
            if not x[0] or x[0][3] < 1000:
                sem_marca += 1
                j = onde[cod]
                if r["x"][j] is not None:
                    q = luz.setdefault((r["x"][j] // 25000, r["y"][j] // 25000), {})
                    q[i] = q.get(i, 0) + 1
        linhas.append(g[:3] + [n, sum(len(x) > 6 and x[6] > 0 for x in a["x"].values()), len(analisados(le("historico") if os.path.exists(os.path.join(v1, "historico", m["ibge"] + ".json")) else [], pubs))])
    return {"raiz": c["raiz"], "desde": desde, "ibama": c["total"].get("ibama_em"), "municipios": linhas, "sem_marca": sem_marca,
            "luzes": [[x, y, sum(q.values()), max(q, key=lambda i: (q[i], -i))] for (x, y), q in sorted(luz.items())]}


def luzes(partes):
    """Junta as luzes de vários estados: quadrado repetido na divisa vira um só, com o nome do município que mais aparece."""
    q, nomes = {}, {}
    for uf, muns, p in partes:
        for x, y, n, i in p["luzes"]:
            v = q.setdefault((x, y), [0, 0, None])
            v[0] += n
            if n > v[1]:
                v[1:] = n, f"{muns[i]} {uf}"
    for v in q.values():
        nomes.setdefault(v[2], len(nomes))
    return {"total": sum(p["sem_marca"] for _, _, p in partes), "ibama": min(p["ibama"] or "" for _, _, p in partes), "passo": .25, "nomes": list(nomes), "cel": [k for (x, y), v in sorted(q.items()) for k in (x, y, v[0], nomes[v[2]])]}


def resumo(origem):
    """O que o mapa do Brasil precisa saber de um estado: totais, mudanças e a espera em cada pedaço do território."""
    v1 = os.path.join(origem, "v1")
    le = lambda p: json.load(open(os.path.join(v1, p), encoding="utf-8"))
    atual = le("atual.json")
    m, d = le(f"publicacoes/{atual['publicacao']:06d}.json"), le(f"mudancas/{atual['publicacao']:06d}.json")
    muns = m["municipios"]
    soma = lambda f: sum(f(x) for x in muns)
    pedacos, etapas = quadros(v1, muns, m["data"])
    return {"uf": m["uf"], "publicacao": m["publicacao"], "data": m["data"], "lido": atual.get("lido"), "total": m["total"], "area_m2": m["area_m2"],
            "municipios": len(muns), "ibges": [int(x["ibge"]) for x in muns], "nomes": [x["nome"] for x in muns], "fila": [soma(lambda x: x["fila"][k]) for k in range(5)], "com_alerta": soma(lambda x: x["com_alerta"]),
            "matriz": [soma(lambda x: x["matriz"][k]) for k in range(16)], "mudancas": m["mudancas"], "fluxo": d.get("fluxo"),
            "contornos": {k: v for k, v in d.get("contornos", {}).items() if k != "maiores"}, "raiz": m["raiz"],
            "manifesto": atual["manifesto"], "carimbos": len(atual.get("carimbos", [])),
            "x": round(sum(x["x"] * x["n"] for x in muns if x["x"]) / max(1, sum(x["n"] for x in muns if x["x"])), 3),
            "y": round(sum(x["y"] * x["n"] for x in muns if x["y"]) / max(1, sum(x["n"] for x in muns if x["y"])), 3),
            "fora": [f"{SIGLA[x['ibge'][:2]]}-{x['ibge']}-{c}" for x in muns if SIGLA[x["ibge"][:2]] != m["uf"]
                     for c in le(f"municipios/{x['ibge']}.json")["cod"]],     # código de um estado, imóvel hoje na base de outro
            "etapas": etapas, "quadros": pedacos}


def estado(origem, destino):
    """Um estado pronto para o site da região: destino/{uf}/ comprimido e destino/{uf}/resumo.json."""
    r = resumo(origem)
    b = os.path.join(destino, r["uf"].lower())
    shutil.rmtree(b, ignore_errors=True)
    os.makedirs(b)
    _grava(os.path.join(b, "lotes.json"), json.dumps({"lotes": dados(origem, b, True)}, separators=(",", ":")), False)
    v1, p = os.path.join(origem, "v1"), os.path.join(origem, "v1", "credito.json")
    c = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None
    if c and c["raiz"] == r["raiz"]:            # só entra se foi calculado sobre esta mesma publicação
        os.makedirs(os.path.join(b, "c"))
        shutil.copyfile(p, os.path.join(b, "credito.json"))
        cel = json.load(open(os.path.join(v1, "onde.json"), encoding="utf-8"))["cel"]
        shutil.copyfile(os.path.join(v1, "onde.json"), os.path.join(b, "onde.json"))
        if os.path.exists(os.path.join(v1, "novidades.json")):
            shutil.copyfile(os.path.join(v1, "novidades.json"), os.path.join(b, "novidades.json"))
        if cel:             # a caixa do estado, em quadrados de 0,1 grau: diz se vale a pena procurar um ponto aqui
            r["onde"] = [min(q[0] for q in cel), min(q[1] for q in cel), max(q[0] for q in cel), max(q[1] for q in cel)]
        for i, m in enumerate(c["municipios"]):
            with open(os.path.join(v1, "credito", m[0] + ".json"), encoding="utf-8") as f:
                _grava(os.path.join(b, "c", f"{i}.json"), f.read(), True)
        if os.path.exists(os.path.join(v1, "verde.txt")):
            with open(os.path.join(v1, "verde.txt"), encoding="utf-8") as f:
                _grava(os.path.join(b, "verde.txt"), f.read(), True)
        muns = json.load(open(os.path.join(v1, f"publicacoes/{r['publicacao']:06d}.json"), encoding="utf-8"))["municipios"]
        _grava(os.path.join(b, "problemas.json"), json.dumps(problemas(v1, c, muns), separators=(",", ":")), False)
        r["credito"] = {**c["total"], "conferencia": c["conferencia"], "lista": c["fontes"]["lista_inpe"][0]}
    _grava(os.path.join(b, "resumo.json"), json.dumps(r, ensure_ascii=False, separators=(",", ":")), False)
    return b


def regiao(destino):
    """Junta os resumos dos estados que estão na pasta em indice.json, lido pelo mapa do Brasil, e as luzes em luzes.json, lido pela entrada."""
    r = [json.load(open(os.path.join(destino, u, "resumo.json"), encoding="utf-8")) for u in sorted(os.listdir(destino))
         if os.path.exists(os.path.join(destino, u, "resumo.json"))]
    _grava(os.path.join(destino, "indice.json"), json.dumps(r, ensure_ascii=False, separators=(",", ":")), False)
    tem = [(x, os.path.join(destino, x["uf"].lower(), "problemas.json")) for x in r]
    if r and all(os.path.exists(p) for _, p in tem):
        l = luzes([(x["uf"], x["nomes"], json.load(open(p, encoding="utf-8"))) for x, p in tem])
        l["lido"] = min(x.get("lido") or x["data"] for x in r)         # a leitura mais antiga entre os estados: a promessa vale para todos
        _grava(os.path.join(destino, "luzes.json"), json.dumps(l, ensure_ascii=False, separators=(",", ":")), False)
    novidades.juntar(destino, [x["uf"] for x in r])
    open(os.path.join(destino, ".nojekyll"), "w").close()
    peso = sum(os.path.getsize(os.path.join(p, f)) for p, _, fs in os.walk(destino) for f in fs)
    return [x["uf"] for x in r], peso


def _junta(v1, nomes):
    partes = []
    for n in nomes:
        with open(os.path.join(v1, n), encoding="utf-8") as f:
            partes.append(f'"{n}":{f.read().strip()}')
    return "{\n" + ",\n".join(partes) + "\n}\n"


PAGINAS = ("index.html", "painel.html", "diario.html", "o-que-faz.html", "funcionamento.html", "dados.html")


def _marcar(destino, marca):
    """Avisa as páginas de onde vêm os dados."""
    for n in PAGINAS:
        p = os.path.join(destino, n)
        if os.path.exists(p):
            s = open(p, encoding="utf-8").read()
            open(p, "w", encoding="utf-8").write(s.replace("</title>", "</title>\n" + marca, 1))


# A página só roda os programas dela, só fala com o nosso serviço de consulta e só mostra imagens daqui, do satélite e do Sicar.
# É a segunda barreira: se um texto de fora escapar do filtro das telas, o navegador se recusa a executá-lo.
POLITICA = {"default-src": "'self'", "script-src": "'self'", "style-src": "'self' 'unsafe-inline'", "img-src": "'self' data: blob: https://tiles.maps.eox.at https://consulta.car.gov.br",
            "connect-src": "'self' https://ilkkcruizmtrihkhbbyy.supabase.co", "object-src": "'none'", "base-uri": "'none'", "form-action": "'self'"}


def proteger(destino):
    """Escreve a política de segurança em cada página. O programa escrito dentro da própria página entra pela impressão digital: qualquer outro é recusado."""
    for n in PAGINAS:
        p = os.path.join(destino, n)
        if os.path.exists(p):
            s = open(p, encoding="utf-8").read()
            dentro = [base64.b64encode(hashlib.sha256(x.encode()).digest()).decode() for x in re.findall(r"<script>(.*?)</script>", s, re.S)]
            regra = {**POLITICA, "script-src": " ".join([POLITICA["script-src"], *(f"'sha256-{x}'" for x in dentro)])}
            meta = f'<meta http-equiv="Content-Security-Policy" content="{"; ".join(f"{k} {v}" for k, v in regra.items())}">'
            open(p, "w", encoding="utf-8").write(s.replace('<meta charset="utf-8">', '<meta charset="utf-8">' + meta, 1))


def versionar(destino):
    """Põe a impressão digital de cada programa no endereço dele: quem já visitou o site nunca mistura página nova com programa velho."""
    def versao(n):
        return f'{n}?v={hashlib.sha256(open(os.path.join(destino, n), "rb").read()).hexdigest()[:10]}'
    s = ""
    for n in PAGINAS:
        p = os.path.join(destino, n)
        if os.path.exists(p):
            t = re.sub(r'<script src="([a-z0-9]+\.js)"( defer)?>', lambda m: f'<script src="{versao(m[1])}"{m[2] or ""}>', open(p, encoding="utf-8").read())
            t = re.sub(r'data-depois="([a-z0-9. ]+)"', lambda m: f'data-depois="{" ".join(map(versao, m[1].split()))}"', t)      # os que a página só baixa depois
            open(p, "w", encoding="utf-8").write(t)
            s += t
    sw = os.path.join(destino, "sw.js")
    if os.path.exists(sw):
        t = open(sw, encoding="utf-8").read()
        open(sw, "w", encoding="utf-8").write(re.sub(r'const CASCA = "[^"]+"', f'const CASCA = "casca-{hashlib.sha256((s + t).encode()).hexdigest()[:10]}"', t, count=1))


def empacotar(origem, web, destino, base="dados"):
    shutil.rmtree(destino, ignore_errors=True)
    shutil.copytree(web, destino)
    b = os.path.join(destino, base)
    os.makedirs(b)
    onde = dados(origem, b)
    _marcar(destino, f'<meta name="nossocar-pacotes" content="{base}" data-lotes="{" ".join(map(str, onde))}">')
    versionar(destino)
    return sum(len(f) for _, _, f in os.walk(destino))


REGIOES = ("norte", "nordeste", "bahia", "centro-oeste", "sudeste", "sul")


def somar_luzes(partes):
    """As luzes de todas as regiões num arquivo só, que é o primeiro que a entrada do site abre."""
    q, total = {}, 0
    for p in partes:
        total += p["total"]
        for k in range(0, len(p["cel"]), 4):
            x, y, n, i = p["cel"][k:k + 4]
            v = q.setdefault((x, y), [0, 0, None])
            v[0] += n
            if n > v[1]:
                v[1:] = n, p["nomes"][i]
    nomes = {}
    for v in q.values():
        nomes.setdefault(v[2], len(nomes))
    return {"total": total, "ibama": min(p["ibama"] for p in partes), "lido": min(p.get("lido") or "" for p in partes), "passo": .25, "nomes": list(nomes),
            "cel": [k for (x, y), v in sorted(q.items()) for k in (x, y, v[0], nomes[v[2]])]}


def _pede(url, vezes=3, espera=5):
    for i in range(vezes):
        try:
            return urllib.request.urlopen(url, timeout=60).read()
        except OSError:
            if i == vezes - 1:
                raise
            time.sleep(espera * (i + 1))


FECHADA = '<meta name="robots" content="noindex, nofollow, noarchive">\n'       # a página pede para ficar fora dos buscadores


def abrir(destino):
    """Tira das páginas o pedido para ficar fora do Google e dos outros buscadores."""
    for n in sorted(os.listdir(destino)):
        if n.endswith(".html"):
            p = os.path.join(destino, n)
            s = open(p, encoding="utf-8").read()
            open(p, "w", encoding="utf-8").write(s.replace(FECHADA, ""))


def portal(web, destino, dados=None, buscadores=False):
    """O site principal: as mesmas páginas, avisadas de que os dados estão nos sites das regiões. Só abre aos buscadores quando a configuração manda.
    `dados` é o endereço das regiões, para acender o mapa com os números de hoje. Se alguma não responder, valem os que vieram com o código."""
    shutil.rmtree(destino, ignore_errors=True)
    shutil.copytree(web, destino)
    if buscadores:
        abrir(destino)
    if dados:
        try:
            ufs = [e["uf"] for r in REGIOES for e in json.loads(_pede(f"{dados}/dados-{r}/indice.json"))]
            if len(ufs) != len(set(ufs)):              # um estado mudando de repositório aparece nos dois por alguns minutos
                raise ValueError("estado repetido em duas regiões")
            partes = [json.loads(_pede(f"{dados}/dados-{r}/luzes.json")) for r in REGIOES]
            _grava(os.path.join(destino, "luzes.json"), json.dumps(somar_luzes(partes), ensure_ascii=False, separators=(",", ":")), False)
        except (OSError, ValueError, KeyError) as e:
            print("luzes de antes:", e)
    _marcar(destino, '<meta name="nossocar-brasil" content="1">')
    proteger(destino)
    versionar(destino)
    open(os.path.join(destino, ".nojekyll"), "w").close()
