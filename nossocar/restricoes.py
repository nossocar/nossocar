"""Embargos do Ibama e florestas públicas sem destinação: o que o banco confere e o Sicar não traz (MCR 2-9, itens 10 e 14).

    python -m nossocar restricoes termo_de_embargo.csv cnfp.zip pasta

As duas fontes são abertas. O arquivo do Ibama tem nome e CPF de pessoas: este programa lê só as colunas de CAMPOS e nada mais é guardado.
Grava pasta/embargos.gz, pasta/pontos.gz, pasta/florestas.gz (uma linha por pedaço) e pasta/restricoes.json, com datas, contagens e o que ficou de fora.

Quatro em cada dez embargos vigentes não têm o desenho da área. Muitos trazem a coordenada do termo, que às vezes é a do lugar embargado e às vezes a de
onde o fiscal estava: por isso o ponto vira aviso, nunca impedimento, e só vale com os filtros de `pontos`."""
import csv
import gzip
import hashlib
import json
import os
import re

from . import geo
from .fonte import FonteArquivo

CAMPOS = ("NUM_TAD", "SER_TAD", "DAT_EMBARGO", "TIPO_AREA", "QTD_AREA_EMBARGADA", "GEOM_AREA_EMBARGADA", "SIT_CANCELADO", "SIT_DESEMBARGO",
          "DES_STATUS_FORMULARIO", "DES_STATUS_FORMULARIO_AIE", "ULTIMA_ATUALIZACAO_RELATORIO", "COD_MUNICIPIO", "NUM_LONGITUDE_TAD", "NUM_LATITUDE_TAD")
REPETE = 10             # a mesma coordenada em tantos termos é escritório, não lugar embargado
FATIA, VERTICES = 0.1, 40       # grau e pontos: desenho grande vira pedaços, para cada imóvel ler só o que está perto


def wkt(t):
    """POLYGON ou MULTIPOLYGON em texto -> lista de polígonos; None se não for um deles."""
    t = re.sub(r"\s*([(),])\s*", r"\1", t.strip())
    nome, _, corpo = t.partition("(")
    nome = nome.strip().upper().split(" ")[0]
    if nome == "POLYGON":
        partes = [corpo[1:-2]]
    elif nome == "MULTIPOLYGON":
        partes = corpo[2:-3].split(")),((")
    else:
        return None
    try:
        pols = [[[tuple(map(float, p.split()[:2])) for p in a.split(",")] for a in q.split("),(")] for q in partes]
    except ValueError:
        return None
    pols = [[a if a[0] == a[-1] else a + [a[0]] for a in q if len(a) >= 3] for q in pols]
    return [q for q in pols if q] or None


def _metade(anel, eixo, v, maior):
    """Parte do anel de um lado de uma linha reta (Sutherland-Hodgman)."""
    r = []
    for p, q in zip(anel, anel[1:]):
        a, b = (p[eixo] >= v) == maior, (q[eixo] >= v) == maior
        if a:
            r.append(p)
        if a != b:
            t = (v - p[eixo]) / (q[eixo] - p[eixo])
            r.append((v, p[1] + t * (q[1] - p[1])) if eixo == 0 else (p[0] + t * (q[0] - p[0]), v))
    return r + [r[0]] if len(r) >= 3 else None


def fatiar(aneis, passo=FATIA, vertices=VERTICES):
    """Corta anéis em pedaços pequenos ou simples. A soma dos pedaços, pela regra par-ímpar, é o desenho inteiro."""
    pilha, r = [aneis], []
    while pilha:
        g = pilha.pop()
        xs, ys = [p[0] for a in g for p in a], [p[1] for a in g for p in a]
        lx, ly = max(xs) - min(xs), max(ys) - min(ys)
        if len(xs) <= vertices or max(lx, ly) <= passo:
            r.append(g)
            continue
        eixo = 0 if lx >= ly else 1
        v = (min(xs) + max(xs)) / 2 if eixo == 0 else (min(ys) + max(ys)) / 2
        for maior in (False, True):
            m = [x for x in (_metade(a, eixo, v, maior) for a in g) if x]
            if m:
                pilha.append(m)
    return r


def _lugar(x):
    """A coordenada do termo, ou None se falta ou cai fora do Brasil."""
    try:
        lon, lat = (round(float(x[k].replace(",", ".")), 5) for k in ("NUM_LONGITUDE_TAD", "NUM_LATITUDE_TAD"))
    except ValueError:
        return None
    return (lon, lat) if geo.BRASIL[0] <= lon <= geo.BRASIL[2] and geo.BRASIL[1] <= lat <= geo.BRASIL[3] and (lon or lat) else None


def pontos(candidatos, usos):
    """Dos embargos sem desenho, os que têm um ponto que serve: [termo, data, tipo, município, lon, lat].
    Fica de fora a coordenada usada em municípios diferentes ou em muitos termos. Quem cruza ainda exige que o imóvel seja do município do termo."""
    return [c for c in candidatos if len(usos[tuple(c[4:])][0]) == 1 and usos[tuple(c[4:])][1] < REPETE]


def embargos(origem, destino, destino_pontos=None):
    csv.field_size_limit(2 ** 31 - 1)
    c = dict.fromkeys(("termos", "cancelados", "desembargados", "sem_desenho", "desenho_ruim", "vigentes_com_desenho"), 0)
    tipos, data, candidatos, usos, prova = {}, "", [], {}, [0, 0]
    with open(origem, encoding="utf-8-sig", errors="replace", newline="") as f, gzip.open(destino, "wt", encoding="utf-8", compresslevel=9) as s:
        leitor = csv.reader(f, delimiter=";")
        cab = next(leitor)
        onde = {k: cab.index(k) for k in CAMPOS}
        for linha in leitor:
            if len(linha) != len(cab):
                continue
            x = {k: linha[i].strip() for k, i in onde.items()}
            c["termos"] += 1
            data = max(data, x["ULTIMA_ATUALIZACAO_RELATORIO"][:10])
            if x["SIT_CANCELADO"] == "S" or x["DES_STATUS_FORMULARIO"] in ("Cancelado", "Excluído", "Substituído por outro") or x["DES_STATUS_FORMULARIO_AIE"] == "Excluído":
                c["cancelados"] += 1
                continue
            if x["SIT_DESEMBARGO"] == "S":
                c["desembargados"] += 1
                continue
            lugar, t = _lugar(x), x["TIPO_AREA"].lower()
            tipo = "d" if "desmatamento" in t else "o" if t and not t.startswith("não se") else ""
            termo, dia = x["NUM_TAD"] + (f"-{x['SER_TAD']}" if x["SER_TAD"] else ""), x["DAT_EMBARGO"][:10] or None
            if lugar:
                u = usos.setdefault(lugar, [set(), 0])
                u[0].add(x["COD_MUNICIPIO"])
                u[1] += 1
            if not x["GEOM_AREA_EMBARGADA"]:
                c["sem_desenho"] += 1
                if lugar and x["COD_MUNICIPIO"]:
                    candidatos.append([termo, dia, tipo, x["COD_MUNICIPIO"], *lugar])
                continue
            pols = wkt(x["GEOM_AREA_EMBARGADA"])
            cx = geo.limites(pols) if pols else None
            if not cx or cx[0] < geo.BRASIL[0] or cx[1] < geo.BRASIL[1] or cx[2] > geo.BRASIL[2] or cx[3] > geo.BRASIL[3]:
                c["desenho_ruim"] += 1
                continue
            if lugar:       # onde há desenho dá para medir se a coordenada do termo costuma cair no lugar certo
                prova[0] += 1
                prova[1] += cx[0] - .045 <= lugar[0] <= cx[2] + .045 and cx[1] - .045 <= lugar[1] <= cx[3] + .045
            tipos[tipo] = tipos.get(tipo, 0) + 1
            c["vigentes_com_desenho"] += 1
            s.write(json.dumps([termo, dia, tipo, x["QTD_AREA_EMBARGADA"] or None, geo.codificar(pols, 5)], ensure_ascii=False, separators=(",", ":")) + "\n")
    bons = pontos(candidatos, usos)
    if destino_pontos:
        with gzip.open(destino_pontos, "wt", encoding="utf-8", compresslevel=9) as s:
            s.writelines(json.dumps(p, ensure_ascii=False, separators=(",", ":")) + "\n" for p in bons)
        # quantos por cento dos vigentes ninguém consegue ver aqui: nem desenho, nem ponto que sirva
        sem = c["sem_desenho"] + c["desenho_ruim"]
        c.update(pontos=len(bons), pontos_descartados=len(candidatos) - len(bons), cego=round(100 * (sem - len(bons)) / max(1, sem + c["vigentes_com_desenho"])),
                 prova_do_ponto={"com_desenho_e_ponto": prova[0], "a_menos_de_5_km": prova[1]})
    return {**c, "por_tipo": {"desmatamento": tipos.get("d", 0), "outro": tipos.get("o", 0), "nao_informado": tipos.get("", 0)}, "data": data}


def florestas(origem, destino):
    n = pedacos = 0
    m2, deles = 0, 0.0
    with gzip.open(destino, "wt", encoding="utf-8", compresslevel=9) as s:
        for d, g in FonteArquivo(origem)._shp(origem, lambda d: (d.get("tipo") or "").upper() == "TIPO B"):
            if not g:           # registro sem desenho
                continue
            m2 += geo.area(g["coordinates"])
            deles += float(d.get("area_ha") or 0)
            for q in g["coordinates"]:
                for p in fatiar([[tuple(v) for v in a] for a in q]):
                    s.write(json.dumps([n, geo.codificar([p], 5)], separators=(",", ":")) + "\n")
                    pedacos += 1
            n += 1
    return {"glebas": n, "pedacos": pedacos, "area_ha": round(m2 / 1e4), "area_informada_ha": round(deles)}


def preparar(arquivo_embargos, arquivo_florestas, pasta, versao_florestas="2025/2"):
    os.makedirs(pasta, exist_ok=True)
    def digest(p):
        h = hashlib.sha256()
        with open(p, "rb") as f:
            for b in iter(lambda: f.read(1 << 20), b""):
                h.update(b)
        return h.hexdigest()
    r = {"embargos": {**embargos(arquivo_embargos, os.path.join(pasta, "embargos.gz"), os.path.join(pasta, "pontos.gz")), "sha256": digest(arquivo_embargos)},
         "florestas": {**florestas(arquivo_florestas, os.path.join(pasta, "florestas.gz")), "versao": versao_florestas, "sha256": digest(arquivo_florestas)}}
    with open(os.path.join(pasta, "restricoes.json"), "w", encoding="utf-8") as f:
        json.dump(r, f, ensure_ascii=False, indent=1)
    return r
