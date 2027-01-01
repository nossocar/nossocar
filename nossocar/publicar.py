"""Transforma um município em arquivos estáticos pequenos e verificáveis."""
import json
import os
import statistics
from datetime import date

from . import geo, historia, merkle
from .diferencas import comparar, contornos
from .modelo import (ALERTAS, AREA, ATU, COD, COND, CRI, GEOM, MOD, SIT, SITUACOES, TIPO, canonico,
                     espera_dono, faixa_fila, na_fila, porte, texto)
from .qualidade import REGRAS, ao_lado, avaliar, normalizar

LISTA_SIT = list(SITUACOES)
LISTA_REGRAS = list(REGRAS)
DIA0 = date(2012, 1, 1).toordinal()


def particao(cod, n):
    return int(cod[-4:], 16) % n


def quantas(total, alvo, anterior):
    """Mantém a divisão anterior enquanto couber: arquivo sem mudança fica idêntico byte a byte."""
    if anterior and alvo / 4 <= total / anterior <= alvo * 2:
        return anterior
    n = 1
    while total / n > alvo:
        n *= 2
    return n


def ler_particoes(pasta):
    regs = {}
    if os.path.isdir(pasta):
        for nome in sorted(os.listdir(pasta)):
            with open(os.path.join(pasta, nome), encoding="utf-8") as f:
                for r in json.load(f):
                    regs[r[COD]] = r
    return regs


def gravar(caminho, txt):
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    with open(caminho, "w", encoding="utf-8", newline="\n") as f:
        f.write(txt)


def raiz_particao(regs):
    return merkle.raiz([merkle.folha(canonico(r)) for r in regs])


def raiz_municipio(raizes):
    return merkle.raiz(raizes)


def folha_municipio(ibge, raiz_hex):
    return merkle.folha(f"{ibge}:{raiz_hex}")


def lembrar_data(r, antes):
    """A data do primeiro cadastro não anda para a frente.

    No arquivo oficial, a data de criação de um cadastro retificado é a da última retificação. Quando uma publicação
    anterior já tinha a data do primeiro envio, ela é mantida e a data da fonte vai para a coluna "atualizado"."""
    if not antes[CRI] or r[CRI] and r[CRI] <= antes[CRI]:
        return False
    r[ATU] = max(r[ATU] or "", r[CRI] or "") or None
    r[CRI] = antes[CRI]
    return True


def processar(tarefa):
    """Um município do começo ao fim. Roda em processo separado; dos outros só usa os desenhos que passam da divisa."""
    ibge, nome, bruto, v1, preparo, alvo, hoje, primeira, limite_pan, desde, divisas = tarefa
    regs, informado, repetidos, quarentena = {}, {}, set(), {}
    with open(bruto, encoding="utf-8") as f:
        for linha in f:
            props, geom = json.loads(linha)
            r, extra = normalizar(props, geom)
            if r is None:
                quarentena[extra] = quarentena.get(extra, 0) + 1
                continue
            velho = regs.get(r[COD])
            if velho:
                repetidos.add(r[COD])
                if (velho[ATU] or velho[CRI] or "", canonico(velho)) >= (r[ATU] or r[CRI] or "", canonico(r)):
                    continue
            regs[r[COD]] = r
            informado[r[COD]] = texto(props["municipio"])
    lista = [regs[c] for c in sorted(regs)]
    if not lista:
        return {"ibge": ibge, "nome": nome, "n": 0, "quarentena": quarentena}
    pasta_ant = os.path.join(v1, "imoveis", ibge)
    antes = {} if primeira else ler_particoes(pasta_ant)
    enviado = {r[COD]: r[CRI] for r in lista}          # a data de hoje na fonte, antes de lembrar a do primeiro envio
    lembradas = sum(lembrar_data(r, antes[r[COD]]) for r in lista if r[COD] in antes)
    pols, mf = avaliar(lista, informado, nome, repetidos, hoje, ao_lado(ibge, divisas))
    n_ant = len(os.listdir(pasta_ant)) if os.path.isdir(pasta_ant) else 0
    n = quantas(len(lista), alvo, n_ant)
    partes = [[] for _ in range(n)]
    for r in lista:
        partes[particao(r[COD], n)].append(r)
    raizes = []
    for i, p in enumerate(partes):
        raizes.append(raiz_particao(p))
        gravar(os.path.join(preparo, "imoveis", ibge, f"{i:03x}.json"),
               "[\n" + ",\n".join(canonico(r) for r in p) + "\n]\n")
    raiz = raiz_municipio(raizes).hex()

    condicoes = sorted({r[COND] or "" for r in lista})
    tipos = sorted({r[TIPO] or "" for r in lista})
    centros = [geo.ponto_interno(pols[r[COD]]) if r[COD] in pols else None for r in lista]
    mascara = [sum(1 << LISTA_REGRAS.index(a) for a in r[ALERTAS].split()) for r in lista]
    resumo = {
        "ibge": ibge, "nome": nome, "particoes": n, "raizes": [x.hex() for x in raizes],
        "situacoes": LISTA_SIT, "tipos": tipos, "condicoes": condicoes,
        "cod": [r[COD][11:] for r in lista],
        "sit": [LISTA_SIT.index(r[SIT]) for r in lista],
        "tipo": [tipos.index(r[TIPO] or "") for r in lista],
        "cond": [condicoes.index(r[COND] or "") for r in lista],
        "criado": [date.fromisoformat(r[CRI]).toordinal() - DIA0 if r[CRI] else None for r in lista],
        "area_m2": [r[AREA] for r in lista], "mod_e4": [r[MOD] for r in lista], "alertas": mascara,
        "x": [round(c[0] * 1e5) if c else None for c in centros],
        "y": [round(c[1] * 1e5) if c else None for c in centros],
    }
    gravar(os.path.join(preparo, "municipios", ibge + ".json"), canonico(resumo) + "\n")
    desenho = [geo.codificar([[geo.simplificar(p[0], 1e-4)] for p in pols[r[COD]]], 5) if r[COD] in pols else ""
               for r in lista]
    gravar(os.path.join(preparo, "mapas", ibge + ".json"), canonico(desenho) + "\n")

    # Para o panorama do estado: os maiores imóveis, com desenho leve e anos de espera em décimos.
    maiores = sorted((i for i, r in enumerate(lista) if r[COD] in pols), key=lambda i: (-lista[i][AREA], i))[:limite_pan]
    pan = []
    for i in sorted(maiores):
        r = lista[i]
        anel = geo.simplificar(max(pols[r[COD]], key=lambda p: abs(geo.area_anel(p[0])))[0], 2e-4)
        espera = -1
        if na_fila(r[COND]) and r[SIT] != "CA":
            espera = max(0, (date.fromisoformat(hoje) - date.fromisoformat(r[CRI])).days * 10 // 365) if r[CRI] else 0
        pan.append([geo.codificar([[anel]], 4), LISTA_SIT.index(r[SIT]) + 4 * porte(r[MOD]), espera, r[COD], i])

    matriz = [0] * 16
    regras = dict.fromkeys(LISTA_REGRAS, 0)
    for r in lista:
        matriz[LISTA_SIT.index(r[SIT]) * 4 + porte(r[MOD])] += 1
        for a in r[ALERTAS].split():
            regras[a] += 1
    fila = [0] * 5
    for r in lista:
        if na_fila(r[COND]) and r[SIT] != "CA":
            fila[faixa_fila(r[CRI], hoje)] += 1
    mexidos = [] if primeira else contornos(antes, regs)
    esperava = {c for c, r in antes.items() if na_fila(r[COND])}
    espera = {c for c, r in regs.items() if na_fila(r[COND])}
    com_dono, com_dono_antes = ({c for c, r in d.items() if espera_dono(r[SIT], r[COND])} for d in (regs, antes))
    dono = [0, 0, 0] if primeira else [sum(1 for c in com_dono_antes - com_dono if c in regs and regs[c][SIT] != "CA"), len(com_dono - com_dono_antes),
                                       sum(1 for c in com_dono_antes if c in regs and regs[c][SIT] == "CA")]
    cs = [c for c in centros if c]
    areas = sorted(r[AREA] for r in lista)
    return {"ibge": ibge, "nome": nome, "n": len(lista), "raiz": raiz, "area_m2": sum(areas),
            "area_max": areas[-1], "mediana": areas[len(areas) // 2], "matriz": matriz,
            "com_alerta": sum(1 for m in mascara if m), "regras": regras, "quarentena": quarentena,
            "x": round(statistics.median(c[0] for c in cs), 4) if cs else None,
            "y": round(statistics.median(c[1] for c in cs), 4) if cs else None,
            "mf_ha": round(mf, 2), "fila": fila, "pan": pan,
            "saidas": 0 if primeira else len(esperava - espera), "entradas": 0 if primeira else len(espera - esperava), "dono": dono, "eventos": [] if primeira else comparar(antes, regs, {c[0] for c in mexidos}, desde),
            "contornos": mexidos, "lembradas": lembradas,
            "trocas": [] if primeira or desde else historia.trocas(antes, regs, {c[0] for c in mexidos}, enviado, hoje)}
