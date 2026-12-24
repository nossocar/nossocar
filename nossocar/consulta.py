"""O que o próprio Sicar calcula ou guarda na Consulta Pública do CAR, e os mapas de referência que ele usa.

    python -m nossocar consulta pasta

A Consulta Pública não muda todo dia: o governo recarrega tudo de tempos em tempos e informa quando foi. Este programa pergunta a data da última
recarga e só lê de novo quando ela mudou. Grava na pasta:
- temas-sicar.gz   imóveis em que o Sicar achou terra indígena, unidade de conservação, quilombo, embargo ou terra da União, com a área
- recompor.gz      área de preservação permanente a recompor de cada imóvel, somada por tipo (rio, nascente, lago, vereda)
- protegidas.gz    os mapas: terras indígenas e unidades de conservação da Consulta Pública e territórios quilombolas do IBGE, em pedaços
- consulta.json    data da recarga, quando foi lida e contagens

Quem fala com os serviços é o leitor (pasta leitor/), em São Paulo."""
import gzip
import hashlib
import json
import os
import re

from . import geo
from .fonte import FonteIndisponivel
from .modelo import sha
from .mudancas import FonteRecusou, SicarEmManutencao, agora, dia_brasilia
from .restricoes import fatiar

CAMADAS = ("iru", "ast", "pct")
RECOMPOR = ("rio_ate_10", "rio_10_a_50", "rio_50_a_200", "rio_200_a_600", "rio_acima_600", "nascente_olho_dagua", "lago_natural", "vereda")
MAPAS = (("terra_indigena", 40), ("unidade_conservacao", 12), ("quilombo", 1000))        # mapa e quantas áreas por pedido
SIGLA = ("ti", "uc", "qui")


def _grava(caminho, linhas):
    with open(caminho + ".parte", "wb") as f:
        f.write(gzip.compress(b"".join(linhas), 9, mtime=0))
    os.replace(caminho + ".parte", caminho)


def _linha(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":")).encode() + b"\n"


def _paginas(leitor, pedido, camada, avisa, acabou):
    """Todas as páginas de uma camada, pelo código do imóvel. Cada uma vira [quantos, impressão da resposta, linha com os itens]."""
    r, apos, total, lidos = [], None, None, 0
    while True:
        j = json.loads(leitor.pede(pedido=pedido, camada=camada, **({"apos": apos} if apos else {})))
        total = j["total"] if total is None else total
        lidos += j["n"]
        if j["itens"]:
            r.append((j["n"], j["sha256"], _linha(j["itens"])))
        if acabou(j):
            break
        if not j["ultimo"] or (apos and j["ultimo"] <= apos):
            raise FonteIndisponivel(f"{pedido} {camada}: a paginação não avançou")
        apos = j["ultimo"]
        if len(r) % 25 == 0:
            avisa(f"{pedido} {camada}: {lidos} de {total}")
    if abs(lidos - total) > 5 + total * 0.0005:
        raise FonteIndisponivel(f"{pedido} {camada}: anunciou {total} e entregou {lidos}")
    avisa(f"{pedido} {camada}: {lidos}")
    return total, r


def _tabela(leitor, pedido, camadas, caminho, formato, carga, avisa, acabou):
    de, lotes, linhas, total = agora(), [], [], {}
    for c in camadas:
        total[c], pags = _paginas(leitor, pedido, c, avisa, acabou)
        for n, resposta, linha in pags:
            lotes.append([c, n, resposta, sha(linha)])
            linhas.append(linha)
    ficha = {"formato": formato, "data": carga[:10], "carga": carga, "inicio": de, "fim": agora(), "anunciado": total, "lotes": lotes}
    _grava(caminho, [_linha(ficha), *linhas])
    return total


def tabela(caminho):
    """Lê temas-sicar.gz ou recompor.gz: devolve a ficha e um gerador (camada, [código, números...]), conferindo cada linha."""
    f = gzip.open(caminho, "rb")
    ficha = json.loads(f.readline())

    def itens():
        with f:
            for lote in ficha["lotes"]:
                linha = f.readline()
                if hashlib.sha256(linha).hexdigest() != lote[-1]:
                    raise ValueError(f"{os.path.basename(caminho)}: a resposta de {lote[0]} foi alterada")
                for x in json.loads(linha):
                    p = x.split(";")
                    yield lote[0], [p[0], *map(int, p[1:])]
    return ficha, itens()


MIUDAS = {"de", "da", "do", "das", "dos", "e", "a", "o", "em"}


def nome_proprio(s):
    """PARQUE ESTADUAL DA SERRA DO TABULEIRO -> Parque Estadual da Serra do Tabuleiro. Nome que já vem com minúsculas fica como está."""
    s = " ".join((s or "").split())
    if s != s.upper():
        return s
    r = [w.lower() if i and w.lower() in MIUDAS else w if re.fullmatch(r"[IVXLCDM]+", w) else "-".join(q.capitalize() for q in w.split("-")) for i, w in enumerate(s.split(" "))]
    return re.sub(r"(['’(/])(\w)", lambda m: m[1] + m[2].upper(), " ".join(r))


def _mapa(leitor, camada, n, avisa):
    """Um mapa de referência inteiro: [(nome, categoria, uf, polígonos)]."""
    vistos, r, i, total, digest = set(), [], 0, None, hashlib.sha256()
    while total is None or i < total:
        try:
            b = leitor.pede(pedido="areas", camada=camada, inicio=i, n=n)
        except FonteRecusou:
            raise
        except FonteIndisponivel:
            if n == 1:
                raise
            n = max(1, n // 3)          # áreas muito grandes juntas: pede menos por vez
            continue
        j = json.loads(b)
        digest.update(b)
        total = j.get("numberMatched") or j.get("totalFeatures") if total is None else total
        if not j["features"]:
            break
        for f in j["features"]:
            i += 1
            if f["id"] in vistos:
                raise FonteIndisponivel(f"{camada}: a mesma área veio duas vezes")
            vistos.add(f["id"])
            p, g = f["properties"], geo.poligonos(f["geometry"])
            if g:
                r.append((nome_proprio(p.get("nome") or p.get("nm_tq")), p.get("categoria") or p.get("status") or "", p.get("uf") or p.get("sg_uf") or "", g))
        if i % (n * 20) < n:
            avisa(f"{camada}: {i} de {total}")
    if len(vistos) != total:
        raise FonteIndisponivel(f"{camada}: anunciou {total} e entregou {len(vistos)}")
    return r, total, digest.hexdigest()


def mapas(leitor, caminho, avisa=print):
    areas, pedacos, ficha = [], [], {}
    for (camada, n), sigla in zip(MAPAS, SIGLA):
        lista, total, digest = _mapa(leitor, camada, n, avisa)
        for nome, cat, uf, g in lista:
            k = len(areas)
            areas.append([sigla, nome, cat, uf, geo.area(g)])
            for q in g:
                for p in fatiar([[tuple(v) for v in a] for a in q]):
                    pedacos.append(_linha([k, geo.codificar([p], 5)]))
        ficha[sigla] = {"areas": total, "sha256": digest}
        avisa(f"{camada}: {total} áreas")
    _grava(caminho, [_linha({"formato": "nossocar/protegidas/1", "lido": agora(), "mapas": ficha, "areas": areas}), *pedacos])
    return ficha


def rodada(leitor, pasta, forcar=False, avisa=print):
    """0: em dia. 3: algo ficou para a próxima."""
    p = os.path.join(pasta, "consulta.json")
    antes = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {}
    try:
        carga = json.loads(leitor.pede(pedido="carga"))["carga"]
        falta = [k for k in ("temas", "recompor", "mapas") if forcar or (antes.get(k) or {}).get("carga") != carga]
        avisa(f"última recarga da Consulta Pública: {carga}" + ("" if falta else ", já lida"))
        novo = dict(antes)

        def guarda(k, o):
            if json.loads(leitor.pede(pedido="carga"))["carga"] != carga:
                raise FonteIndisponivel("a Consulta Pública foi recarregada no meio da leitura")
            novo[k] = {"carga": carga, "lido": agora(), "dia": dia_brasilia(agora()), **o}
            with open(p, "w", encoding="utf-8") as f:
                json.dump(novo, f, ensure_ascii=False, indent=1, sort_keys=True)
                f.write("\n")
        # Do mais usado ao mais lento. Um que falhe não derruba os outros: o que faltar fica para a próxima rodada.
        trabalho = {
            "temas": lambda: {"imoveis": _tabela(leitor, "cruzados", CAMADAS, os.path.join(pasta, "temas-sicar.gz"), "nossocar/temas/2", carga, avisa, lambda j: j["n"] < 10000)},
            "mapas": lambda: {"areas": mapas(leitor, os.path.join(pasta, "protegidas.gz"), avisa)},
            "recompor": lambda: {"trechos": _tabela(leitor, "recompor", RECOMPOR, os.path.join(pasta, "recompor.gz"), "nossocar/recompor/1", carga, avisa, lambda j: not j["cheia"])}}
        ruim = 0
        for k in trabalho:
            if k in falta:
                try:
                    guarda(k, trabalho[k]())
                except FonteRecusou:
                    raise
                except FonteIndisponivel as e:
                    ruim = 3
                    avisa(f"PARADA em {k}. {e}")
        return ruim
    except SicarEmManutencao as e:
        avisa(f"{e}. Fica para a próxima rodada.")
        return 0
    except FonteIndisponivel as e:
        avisa(f"PARADA. {e}")
        return 3
