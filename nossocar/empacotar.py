"""Junta a publicação em poucos arquivos, para hospedagens que limitam a quantidade deles.

O conteúdo de cada bloco é o mesmo, byte a byte, então as provas e as impressões digitais continuam valendo.
  d/{i}.json   tudo de um município (i = posição dele no manifesto)
  l/{k}.json   resumo e histórico de vários municípios, para buscas no estado inteiro
"""
import gzip
import hashlib
import json
import os
import re
import shutil
from datetime import date

from . import geo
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
    for d in ("mudancas", "carimbos"):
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


def resumo(origem):
    """O que o mapa do Brasil precisa saber de um estado: totais, mudanças e a espera em cada pedaço do território."""
    v1 = os.path.join(origem, "v1")
    le = lambda p: json.load(open(os.path.join(v1, p), encoding="utf-8"))
    atual = le("atual.json")
    m, d = le(f"publicacoes/{atual['publicacao']:06d}.json"), le(f"mudancas/{atual['publicacao']:06d}.json")
    muns = m["municipios"]
    soma = lambda f: sum(f(x) for x in muns)
    pedacos, etapas = quadros(v1, muns, m["data"])
    return {"uf": m["uf"], "publicacao": m["publicacao"], "data": m["data"], "total": m["total"], "area_m2": m["area_m2"],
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
        for i, m in enumerate(c["municipios"]):
            with open(os.path.join(v1, "credito", m[0] + ".json"), encoding="utf-8") as f:
                _grava(os.path.join(b, "c", f"{i}.json"), f.read(), True)
        r["credito"] = {**c["total"], "conferencia": c["conferencia"], "lista": c["fontes"]["lista_inpe"][0]}
    _grava(os.path.join(b, "resumo.json"), json.dumps(r, ensure_ascii=False, separators=(",", ":")), False)
    return b


def regiao(destino):
    """Junta os resumos dos estados que estão na pasta em indice.json, lido pelo mapa do Brasil."""
    r = [json.load(open(os.path.join(destino, u, "resumo.json"), encoding="utf-8")) for u in sorted(os.listdir(destino))
         if os.path.exists(os.path.join(destino, u, "resumo.json"))]
    _grava(os.path.join(destino, "indice.json"), json.dumps(r, ensure_ascii=False, separators=(",", ":")), False)
    open(os.path.join(destino, ".nojekyll"), "w").close()
    peso = sum(os.path.getsize(os.path.join(p, f)) for p, _, fs in os.walk(destino) for f in fs)
    return [x["uf"] for x in r], peso


def _junta(v1, nomes):
    partes = []
    for n in nomes:
        with open(os.path.join(v1, n), encoding="utf-8") as f:
            partes.append(f'"{n}":{f.read().strip()}')
    return "{\n" + ",\n".join(partes) + "\n}\n"


def versionar(destino):
    """Põe a impressão digital de cada programa no endereço dele: quem já visitou o site nunca mistura página nova com programa velho."""
    p = os.path.join(destino, "index.html")
    s = open(p, encoding="utf-8").read()
    def marca(m):
        return f'<script src="{m[1]}?v={hashlib.sha256(open(os.path.join(destino, m[1]), "rb").read()).hexdigest()[:10]}">'
    s = re.sub(r'<script src="([a-z0-9]+\.js)">', marca, s)
    open(p, "w", encoding="utf-8").write(s)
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
    p = os.path.join(destino, "index.html")
    s = open(p, encoding="utf-8").read()
    marca = f'<meta name="nossocar-pacotes" content="{base}" data-lotes="{" ".join(map(str, onde))}">'
    open(p, "w", encoding="utf-8").write(s.replace("<title>NossoCAR</title>", "<title>NossoCAR</title>\n" + marca, 1))
    versionar(destino)
    return sum(len(f) for _, _, f in os.walk(destino))


def portal(web, destino):
    """O site principal: a mesma página, avisada de que os dados estão nos sites das regiões."""
    shutil.rmtree(destino, ignore_errors=True)
    shutil.copytree(web, destino)
    p = os.path.join(destino, "index.html")
    s = open(p, encoding="utf-8").read()
    open(p, "w", encoding="utf-8").write(s.replace("<title>NossoCAR</title>", '<title>NossoCAR</title>\n<meta name="nossocar-brasil" content="1">', 1))
    versionar(destino)
    open(os.path.join(destino, ".nojekyll"), "w").close()
