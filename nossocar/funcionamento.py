"""O que aconteceu em cada dia: quais estados foram lidos no Sicar e quais foram publicados.

    python -m nossocar funcionamento destino.json --leituras leituras.jsonl --diarios pasta

Junta o registro das leituras (ramo mudancas) com o diário público de cada estado (repositórios dados-*). Um dia só ganha o sinal de completo
se os 27 estados foram lidos naquele dia, no horário de Brasília. Dia sem leitura também aparece: a página não esconde falha."""
import json
import os
from datetime import date, datetime, timedelta

from .coletor import REGIOES
from .mudancas import agora, dia_brasilia

UFS = sorted(" ".join(REGIOES.values()).split())


def _hora(instante):
    return (datetime.strptime(instante[:19], "%Y-%m-%dT%H:%M:%S") - timedelta(hours=3)).strftime("%H:%M")


def montar(leituras, diarios, hoje=None):
    """leituras: linhas de leituras.jsonl. diarios: {uf: linhas do diário}. Devolve o que a página lê."""
    hoje, dias = hoje or dia_brasilia(agora()), {}
    do_dia = lambda d: dias.setdefault(d, {"lidos": {}, "imoveis": 0, "conferidos": {}, "publicados": {}, "base": 0})
    for x in leituras:
        d = do_dia(x["dia"])
        if x["tipo"] == "repasso":
            d["conferidos"][x["uf"]] = x["total"]
        else:
            d["lidos"][x["uf"]] = _hora(x["ate"])
            d["imoveis"] += x["lidos"]
    for uf, linhas in diarios.items():
        for x in linhas:
            if x["resultado"] == "publicada":
                do_dia(x["data"])["publicados"][uf] = x["publicacao"]
    inicio = min((x["dia"] for x in leituras), default=hoje)
    r, n = [], date.fromisoformat(inicio)
    while n.isoformat() <= hoje:
        k = n.isoformat()
        d = dias.get(k, {"lidos": {}, "imoveis": 0, "conferidos": {}, "publicados": {}})
        r.append({"dia": k, "completo": len(d["lidos"]) == len(UFS), "lidos": dict(sorted(d["lidos"].items())), "imoveis": d["imoveis"],
                  "conferidos": dict(sorted(d["conferidos"].items())), "publicados": dict(sorted(d["publicados"].items()))})
        n += timedelta(days=1)
    seguidos = 0
    for x in reversed(r):
        if x["completo"]:
            seguidos += 1
        elif x["dia"] != hoje:              # o dia de hoje ainda pode terminar completo
            break
    return {"formato": 1, "feito": agora(), "estados": UFS, "seguidos": seguidos, "completos": sum(x["completo"] for x in r), "dias": r}


def gerar(destino, leituras, diarios):
    linhas = lambda p: [json.loads(x) for x in open(p, encoding="utf-8") if x.strip()] if os.path.exists(p) else []
    r = montar(linhas(leituras), {uf: linhas(os.path.join(diarios, uf + ".txt")) for uf in UFS})
    with open(destino, "w", encoding="utf-8") as f:
        json.dump(r, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    return r
