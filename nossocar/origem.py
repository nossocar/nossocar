"""Lê a marca de origem: diz se os contornos de um arquivo saíram do NossoCAR.

Um contorno fechado pode começar em qualquer um dos seus pontos. O NossoCAR escolhe qual, pela conta
sha256(chave|código|número do contorno), e só nisso o arquivo dele é diferente (ver web/formatos.js).
Num arquivo de outra origem, um contorno de 30 pontos cai no lugar certo uma vez em 30, por acaso.
A marca é a mesma para todo mundo: diz de onde o arquivo saiu, nunca quem baixou.
"""
import hashlib
import json
import math
import re

CHAVE = "NossoCAR"      # a dos arquivos montados no site. A da API fica dentro do banco: ver confere_marca em api/banco.sql
CODIGO = re.compile(r"^[A-Z]{2}-\d{7}-[0-9A-F]{32}$")


def medir(anel):
    """(pontos, em que posição o contorno começa), ou None se este contorno não leva marca."""
    a = [tuple(p[:2]) for p in anel]
    if len(a) > 1 and a[0] == a[-1]:
        a = a[:-1]
    n = len(a)
    if n < 4:
        return None
    menor = min(a)
    if a.count(menor) > 1:
        return None
    x0, y0 = a[0]
    s = sum((a[i][0] - x0) * (a[(i + 1) % n][1] - y0) - (a[(i + 1) % n][0] - x0) * (a[i][1] - y0) for i in range(n))
    if not s:
        return None
    k = a.index(menor)
    return n, (-k if s > 0 else k) % n


def lugar(chave, codigo, k, n):
    return int(hashlib.sha256(f"{chave}|{codigo}|{k}".encode()).hexdigest()[:8], 16) % n


def _imoveis(d):
    """(código, desenho) de um GeoJSON ou de uma resposta da API."""
    if d.get("type") == "FeatureCollection":
        for f in d.get("features") or []:
            p = f.get("properties") or {}
            yield next((v for v in [p.get("codigo"), *p.values()] if isinstance(v, str) and CODIGO.match(v)), None), f.get("geometry")
    elif isinstance(d.get("imovel"), dict):
        yield d["imovel"].get("codigo"), d.get("desenho")
    else:
        for i in d.get("imoveis") or []:
            yield i.get("codigo"), i.get("desenho")


def medidas(d):
    """[código, número do contorno, pontos, posição] de cada contorno que pode levar marca."""
    r = []
    for cod, g in _imoveis(d):
        if not cod or not g or g.get("type") not in ("Polygon", "MultiPolygon"):
            continue
        pols = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for k, anel in enumerate(a for p in pols for a in p):
            m = medir(anel)
            if m:
                r.append([cod, k, *m])
    return r


def conferir(ms, chave=CHAVE):
    """Quantos contornos começam no lugar da marca, quantos seriam por acaso, e se dá para afirmar a origem."""
    certos = sum(pos == lugar(chave, cod, k, n) for cod, k, n, pos in ms)
    acaso = sum(1 / n for _, _, n, _ in ms)
    folga = math.sqrt(sum((1 - 1 / n) / n for _, _, n, _ in ms))
    return {"contornos": len(ms), "na_marca": certos, "ao_acaso": round(acaso, 1), "do_nossocar": certos >= 5 and certos > acaso + 8 * folga}


def ler(arquivo):
    with open(arquivo, encoding="utf-8-sig") as f:
        return medidas(json.load(f))
