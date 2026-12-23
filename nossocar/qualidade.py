"""Regras automáticas. Um alerta é um ponto de atenção no dado, não uma acusação de irregularidade."""
import math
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


def avaliar(registros, municipio_informado, nome, repetidos, hoje):
    """Aplica as regras a um município inteiro. Altera os registros no lugar."""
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
    _sobrepostos(registros, pols, alertas)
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


def _sobrepostos(registros, pols, alertas):
    """Grade espacial: compara só com vizinhos, custo quase linear. Ignora cancelados.

    Lote dentro de assentamento ou de território tradicional é o esperado, então só imóveis IRU contam.
    """
    ativos = {r[COD] for r in registros if r[SIT] != "CA" and r[TIPO] == "IRU"}
    caixas = {c: geo.limites(p) for c, p in pols.items() if c in ativos}
    if not caixas:
        return
    lados = sorted(max(b[2] - b[0], b[3] - b[1]) for b in caixas.values())
    t = max(lados[len(lados) // 2] * 2, 1e-4)
    grade = {}
    for c, b in caixas.items():
        for i in range(int(b[0] // t), int(b[2] // t) + 1):
            for j in range(int(b[1] // t), int(b[3] // t) + 1):
                grade.setdefault((i, j), []).append(c)
    for c in caixas:
        x, y = geo.ponto_interno(pols[c])
        if not _coberto(c, x, y, t, grade, caixas, pols):
            continue
        ps = geo.pontos_internos(pols[c]) or [(x, y)]
        if sum(_coberto(c, px, py, t, grade, caixas, pols) for px, py in ps) * 2 >= len(ps):
            alertas[c].add("R7")


def _coberto(c, x, y, t, grade, caixas, pols):
    for o in grade.get((int(x // t), int(y // t)), ()):
        b = caixas[o]
        if o != c and b[0] <= x <= b[2] and b[1] <= y <= b[3] and geo.contem(pols[o], x, y):
            return True
    return False
