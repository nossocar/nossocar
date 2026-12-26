"""Regras automáticas. Um alerta é um ponto de atenção no dado, não uma acusação de irregularidade."""
import json
import math
import os
from statistics import median

from . import geo
from .modelo import (ALERTAS, AREA, COD, CRI, DESENHO, GEOM, MOD, RE_CODIGO, SIT, SITUACOES, TIPO,
                     condicao, data, inteiro, texto)

REGRAS = {
    "R1": ["Município não confere", "O município informado é diferente do município do código do imóvel, ou o desenho cai longe dos outros imóveis do município."],
    "R2": ["Código repetido na fonte", "O mesmo código veio mais de uma vez. Publicamos a versão mais recente."],
    "R3": ["Área não bate com o desenho", "A área declarada difere mais de 10% da área calculada pelo desenho."],
    "R4": ["Desenho ausente ou inválido", "O contorno não foi enviado, está aberto, se cruza ou cai fora do Brasil."],
    "R5": ["Data estranha", "Falta a data de cadastro, ela está no futuro ou é anterior à criação do CAR (2012)."],
    "R6": ["Módulos fiscais não batem", "O número de módulos fiscais não combina com a área e o município."],     # ver por_familia
    "R7": ["Sobreposição grande", "Metade ou mais deste imóvel cai dentro de outros imóveis particulares cadastrados."],
}


def normalizar(props, geom):
    """Linha da fonte -> registro. Devolve (registro, pols) ou (None, motivo) para a quarentena."""
    cod = (texto(props["cod_imovel"]) or "").upper()
    if not RE_CODIGO.match(cod):
        return None, "código fora do padrão"
    pols = geo.poligonos(geom)
    r = [cod, texto(props["status_imovel"]), texto(props["tipo_imovel"]), condicao(props["condicao"]),
         data(props["dat_criacao"]), data(props["data_atualizacao"]), inteiro(props["area"], 10000),
         inteiro(props["m_fiscal"], 10000), geo.codificar(pols) if pols else None, None, "",
         inteiro(props["num_retific"], 1)]
    if r[SIT] not in SITUACOES:
        return None, "situação desconhecida"
    if not r[AREA] or r[AREA] < 0:
        return None, "área ausente ou negativa"
    return r, pols


def avaliar(registros, municipio_informado, nome, repetidos, hoje, de_fora=None):
    """Aplica as regras a um município inteiro. Altera os registros no lugar.
    de_fora: recebe as caixas dos imóveis daqui e devolve os desenhos que chegam perto, dos municípios ao lado (ver espalhar)."""
    pols, alertas = {}, {r[COD]: set() for r in registros}
    for r in registros:
        a = alertas[r[COD]]
        if (municipio_informado.get(r[COD]) or nome) != nome:
            a.add("R1")
        if r[COD] in repetidos:
            a.add("R2")
        p = geo.decodificar(r[GEOM]) if r[GEOM] else None
        if geo.valido(p):
            pols[r[COD]] = p
            r[DESENHO] = geo.area(p)
            if abs(r[DESENHO] - r[AREA]) > 0.10 * r[AREA]:
                a.add("R3")
        else:
            a.add("R4")
        if not r[CRI] or not "2012-05-01" <= r[CRI] <= hoje:
            a.add("R5")
    razoes = [r[AREA] / r[MOD] for r in registros if r[MOD] and r[TIPO] == "IRU"] or [r[AREA] / r[MOD] for r in registros if r[MOD]]
    mf = median(razoes) if razoes else None
    for r in registros:
        if mf and (not r[MOD] or abs(r[AREA] / r[MOD] - mf) > 0.05 * mf + 1 / r[MOD] * mf) and not por_familia(r, mf):
            alertas[r[COD]].add("R6")
    for c in _longe(pols):
        alertas[c].add("R1")
    _sobrepostos(registros, pols, alertas, de_fora)
    for r in registros:
        r[ALERTAS] = " ".join(sorted(alertas[r[COD]]))
    return pols, (mf or 0)


def por_familia(r, mf):
    """Em assentamento, o Sicar costuma informar os módulos do lote médio de uma família, não os da área toda; em território tradicional, 4.
    Achado real: um assentamento de 43.560 ha em Boa Vista (RR) aparece com 0,96 módulo. A média por família é a "fração ideal média"
    do art. 54 da Instrução Normativa MMA 2/2014. Só vale quando o número é menor do que a área pediria."""
    return r[TIPO] in ("AST", "PCT") and bool(r[MOD]) and r[AREA] / r[MOD] > mf


def _longe(pols, minimo=10, piso=50.0):
    """Desenhos muito longe do meio do município: mais de 50 km e mais de três vezes a distância que abrange 95% dos vizinhos.
    Achado real: um imóvel de Simonésia (MG) desenhado no Oceano Atlântico."""
    if len(pols) < minimo:
        return []
    meio = {c: ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) for c, b in ((c, geo.limites(p)) for c, p in pols.items())}
    x0, y0 = median(p[0] for p in meio.values()), median(p[1] for p in meio.values())
    k = math.cos(math.radians(y0))
    dist = {c: 111.2 * math.sqrt(((x - x0) * k) ** 2 + (y - y0) ** 2) for c, (x, y) in meio.items()}
    limite = max(piso, 3 * sorted(dist.values())[int(len(dist) * .95)])
    return [c for c, d in dist.items() if d > limite]


QUADRO = 0.1        # grau: tamanho do quadro que reúne os imóveis de municípios diferentes


def quadros(b, lado):
    return ((i, j) for i in range(math.floor(b[0] / lado), math.floor(b[2] / lado) + 1) for j in range(math.floor(b[1] / lado), math.floor(b[3] / lado) + 1))


def conta_na_sobreposicao(r):
    """Lote dentro de assentamento ou de território tradicional é o esperado, e cancelado não vale: só imóvel particular ativo conta."""
    return r[SIT] != "CA" and r[TIPO] == "IRU"


def espalhar(tarefa):
    """Guarda os imóveis de um município por quadro do mapa, para os municípios ao lado enxergarem o que passa da divisa."""
    ibge, bruto, pasta = tarefa
    por, vistos = {}, {}
    with open(bruto, encoding="utf-8") as f:
        for linha in f:
            r, pols = normalizar(*json.loads(linha))
            if r and pols and conta_na_sobreposicao(r):
                vistos[r[COD]] = (geo.limites(pols), r[GEOM])
    for cod, (b, desenho) in vistos.items():
        if max(b[2] - b[0], b[3] - b[1]) < 2:       # desenho do tamanho de um estado é erro, não vizinho
            for q in quadros(b, QUADRO):
                por.setdefault(q, []).append(json.dumps([cod, desenho]) + "\n")
    for (i, j), linhas in por.items():
        d = os.path.join(pasta, f"{i}_{j}")
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, ibge), "w", encoding="utf-8") as f:
            f.writelines(linhas)


def ao_lado(ibge, pasta):
    """Leitor dos desenhos dos outros municípios, só nos quadros em que há imóvel daqui e só o que encosta em alguma caixa."""
    def ler(caixas):
        aqui, r = {}, {}
        for b in caixas.values():
            for q in quadros(b, QUADRO):
                aqui.setdefault(q, []).append(b)
        for (i, j), bs in aqui.items():
            d = os.path.join(pasta, f"{i}_{j}")
            for nome in sorted(os.listdir(d)) if os.path.isdir(d) else ():
                if nome == ibge:
                    continue
                with open(os.path.join(d, nome), encoding="utf-8") as f:
                    for linha in f:
                        cod, desenho = json.loads(linha)
                        if cod not in r:
                            p = geo.decodificar(desenho)
                            c = geo.limites(p)
                            if any(c[0] < b[2] and c[2] > b[0] and c[1] < b[3] and c[3] > b[1] for b in bs):
                                r[cod] = p
        return r
    return ler


def _sobrepostos(registros, pols, alertas, de_fora=None):
    """Grade espacial: compara só com vizinhos, custo quase linear."""
    ativos = {r[COD] for r in registros if conta_na_sobreposicao(r)}
    daqui = {c: geo.limites(p) for c, p in pols.items() if c in ativos}
    if not daqui:
        return
    fora = de_fora(daqui) if de_fora else {}
    todos = {**fora, **{c: pols[c] for c in daqui}}
    caixas = {**{c: geo.limites(p) for c, p in fora.items()}, **daqui}
    lados = sorted(max(b[2] - b[0], b[3] - b[1]) for b in daqui.values())
    lado = max(lados[len(lados) // 2] * 2, 1e-3)
    grade = {}
    for c, b in caixas.items():
        for q in quadros(b, lado):
            grade.setdefault(q, []).append(c)
    for c, b in daqui.items():
        perto = {o for q in quadros(b, lado) for o in grade[q] if o != c
                 and caixas[o][0] < b[2] and caixas[o][2] > b[0] and caixas[o][1] < b[3] and caixas[o][3] > b[1]}
        if geo.parcela_coberta(pols[c], [todos[o] for o in sorted(perto)]) >= .5:
            alertas[c].add("R7")
