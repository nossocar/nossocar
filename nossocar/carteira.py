"""Acompanha uma lista de imóveis sem contar a ninguém qual é a lista.

Só são pedidos blocos inteiros, com dezenas de imóveis cada. O servidor vê blocos, nunca códigos.
"""
import json
import re

from . import merkle
from .modelo import ALERTAS, AREA, COD, COND, SIT, canonico
from .publicar import folha_municipio, particao

RE = re.compile(r"[A-Z]{2}-\d{7}-[0-9A-F]{32}")


def ler_lista(texto):
    """Extrai códigos de qualquer texto ou planilha. Aceita minúsculas e pontos dentro do código."""
    limpo = re.sub(r"(?<=[0-9A-Fa-f])\.(?=[0-9A-Fa-f])", "", texto).upper()
    return list(dict.fromkeys(RE.findall(limpo)))


def acompanhar(codigos, ler, desde=0):
    """ler(caminho) -> bytes. Devolve o relatório com prova de cada imóvel encontrado."""
    atual = json.loads(ler("atual.json"))
    man = json.loads(ler(f"publicacoes/{atual['publicacao']:06d}.json"))
    ordem = [m["ibge"] for m in man["municipios"]]
    topo = [folha_municipio(m["ibge"], m["raiz"]) for m in man["municipios"]]
    grupos, itens, blocos = {}, [], []
    for c in codigos:
        grupos.setdefault(c[3:10], []).append(c)
    for ibge in sorted(grupos):
        if ibge not in ordem:
            itens += [{"codigo": c, "resultado": "não encontrado", "eventos": []} for c in grupos[ibge]]
            continue
        resumo = json.loads(ler(f"municipios/{ibge}.json"))
        hist = json.loads(ler(f"historico/{ibge}.json"))
        no_topo = merkle.prova(topo, ordem.index(ibge))
        partes = {}
        for c in grupos[ibge]:
            partes.setdefault(particao(c, resumo["particoes"]), []).append(c)
        for p in sorted(partes):
            regs = json.loads(ler(f"imoveis/{ibge}/{p:03x}.json"))
            blocos.append(len(regs))
            onde = {r[COD]: i for i, r in enumerate(regs)}
            folhas = [merkle.folha(canonico(r)) for r in regs]
            no_mun = merkle.prova([bytes.fromhex(x) for x in resumo["raizes"]], p)
            for c in partes[p]:
                ev = [e for e in hist if e[1] == c and e[0] > desde]
                if c not in onde:
                    # O código só poderia estar neste bloco. Com o bloco inteiro e o caminho até a raiz, a falta é prova.
                    itens.append({"codigo": c, "resultado": "saiu da base" if ev else "não encontrado", "eventos": ev,
                                  "ausencia": {"formato": "nossocar/ausencia/1", "codigo": c, "particoes": resumo["particoes"],
                                               "bloco": regs, "no_municipio": no_mun, "na_publicacao": no_topo, "raiz": man["raiz"]}})
                    continue
                r = regs[onde[c]]
                itens.append({
                    "codigo": c, "resultado": "mudou" if ev else "sem mudança", "eventos": ev, "situacao": r[SIT],
                    "condicao": r[COND], "area_m2": r[AREA], "alertas": r[ALERTAS],
                    "comprovante": {"registro": r, "no_municipio": merkle.prova(folhas, onde[c]) + no_mun,
                                    "na_publicacao": no_topo, "raiz": man["raiz"]}})
    pos = {c: i for i, c in enumerate(codigos)}
    itens.sort(key=lambda x: pos[x["codigo"]])
    return {"formato": "nossocar/carteira/1", "simulado": man["simulado"], "publicacao": man["publicacao"],
            "data": man["data"], "raiz": man["raiz"], "manifesto": atual["manifesto"], "desde": desde,
            "blocos": len(blocos), "menor_bloco": min(blocos, default=0), "itens": itens}
