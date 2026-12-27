"""O que aconteceu em cada dia: quais estados foram lidos no Sicar e quais foram publicados.

    python -m nossocar funcionamento destino.json --leituras leituras.jsonl --diarios pasta --indice indice.json --manutencoes manutencoes.jsonl

Junta o registro das leituras (ramo mudancas) com o diário público de cada estado (repositórios dados-*). Um dia só ganha o sinal de completo
se os 27 estados foram lidos naquele dia, no horário de Brasília. Dia sem leitura também aparece: a página não esconde falha.

Quando o governo tira o Sicar do ar, com aviso, o dia aparece como "Sicar fora do ar". Ele não conta como dia lido. Também não quebra a sequência,
que é a dos dias em que havia o que ler, e a página diz quais foram os dias de fora.

A leitura do dia segue a data que o Sicar informa. O que muda sem data nova só aparece na conferência completa, uma vez por semana. A página diz
quando foi a última de cada estado e quantos imóveis estavam diferentes, para ninguém achar que os 27 estão no mesmo ponto."""
import json
import os
from datetime import date, datetime, timedelta

from .coletor import REGIOES
from .mudancas import agora, dia_brasilia

UFS = sorted(" ".join(REGIOES.values()).split())
# O dia da conferência completa de cada região. Quem manda é .github/workflows/leitura.yml; um teste confere se os dois dizem o mesmo.
DIA_DA_CONFERENCIA = {"norte": "segunda", "nordeste": "terça", "centro-oeste": "quarta", "sudeste": "quinta", "sul": "sexta", "bahia": "sábado"}


def _hora(instante):
    return (datetime.strptime(instante[:19], "%Y-%m-%dT%H:%M:%S") - timedelta(hours=3)).strftime("%H:%M")


def conferencias(indice, cfg):
    """A última conferência completa de cada estado. Sem nenhuma ainda, vale o dia da leitura completa que deu origem à base."""
    r = []
    for reg, ufs in REGIOES.items():
        e = {}
        for uf in ufs.split():
            x = (indice.get("ufs", {}).get(uf) or {}).get("repasso")
            m = (x or {}).get("medida") or {}
            e[uf] = {"dia": x["data"], "total": x["conferidos"], "diferentes": sum(m.get(k, 0) for k in ("mudaram", "entraram", "sairam"))} if x else {"dia": cfg["base"]}
        r.append({"regiao": reg, "quando": DIA_DA_CONFERENCIA[reg], "ufs": e})
    return {"regioes": r, "sem_data": [u for u in UFS if u not in cfg["com_data"]]}


def montar(leituras, diarios, hoje=None, conferencia=None, manutencoes=()):
    """leituras: linhas de leituras.jsonl. diarios: {uf: linhas do diário}. Devolve o que a página lê."""
    hoje, dias = hoje or dia_brasilia(agora()), {}
    do_dia = lambda d: dias.setdefault(d, {"lidos": {}, "imoveis": 0, "conferidos": {}, "publicados": {}, "iguais": []})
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
            elif x["resultado"] == "sem_mudanca":           # lido e comparado, sem nada para publicar: não é atraso
                do_dia(x["data"])["iguais"].append(uf)
    paradas = {}
    for x in manutencoes:                                   # do dia, valem a primeira hora em que vimos e o aviso mais novo
        paradas[x["dia"]] = {"visto": paradas.get(x["dia"], {}).get("visto") or _hora(x["visto"]), "ate": x["ate"]}
    inicio = min((x["dia"] for x in leituras), default=hoje)
    r, n = [], date.fromisoformat(inicio)
    while n.isoformat() <= hoje:
        k = n.isoformat()
        d = dias.get(k, {"lidos": {}, "imoveis": 0, "conferidos": {}, "publicados": {}, "iguais": []})
        r.append({"dia": k, "completo": len(d["lidos"]) == len(UFS), "lidos": dict(sorted(d["lidos"].items())), "imoveis": d["imoveis"],
                  "conferidos": dict(sorted(d["conferidos"].items())), "publicados": dict(sorted(d["publicados"].items())), "iguais": sorted(set(d["iguais"]) - set(d["publicados"])),
                  **({"manutencao": paradas[k]} if k in paradas and len(d["lidos"]) < len(UFS) else {})})
        n += timedelta(days=1)
    seguidos, fora = 0, []
    for x in reversed(r):
        if x["completo"]:
            seguidos += 1
        elif "manutencao" in x:
            fora.append(x["dia"])
        elif x["dia"] != hoje:              # o dia de hoje ainda pode terminar completo
            break
    return {"formato": 1, "feito": agora(), "estados": UFS, "seguidos": seguidos, "fora": sorted(fora), "completos": sum(x["completo"] for x in r),
            **({"conferencia": conferencia} if conferencia else {}), "dias": r}


def gerar(destino, leituras, diarios, indice=None, cfg=None, manutencoes=None):
    linhas = lambda p: [json.loads(x) for x in open(p, encoding="utf-8") if x.strip()] if os.path.exists(p) else []
    r = montar(linhas(leituras), {uf: linhas(os.path.join(diarios, uf + ".txt")) for uf in UFS},
               conferencia=conferencias(json.load(open(indice, encoding="utf-8")), cfg) if indice and os.path.exists(indice) else None,
               manutencoes=linhas(manutencoes) if manutencoes else ())
    with open(destino, "w", encoding="utf-8") as f:
        json.dump(r, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    return r
