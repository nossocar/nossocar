"""Amostra que ninguém escolhe.

A semente vem da raiz da publicação e da definição da população. Quem audita não controla nenhuma das duas:
para mudar o sorteio teria de mudar a população, e isso fica escrito no papel de trabalho. Qualquer pessoa
refaz o sorteio e chega à mesma lista. Aumentar a amostra só acrescenta itens, nunca troca os anteriores.
"""
import math

from .modelo import ALERTAS, AREA, COD, MOD, SIT, TIPO, canonico, codigo_ibge_do, porte, sha

Z = {90: 1.645, 95: 1.96, 99: 2.576}


def filtro_canonico(municipio=None, sit=(), portes=(), tipo=None, minimo=None, maximo=None, alerta=None, mudou=False):
    return [municipio, sorted(sit), sorted(portes), tipo, minimo, maximo, alerta, bool(mudou)]


def atende(r, f, mudaram=frozenset()):
    mun, sit, portes, tipo, mi, ma, alerta, mudou = f
    return ((mun is None or codigo_ibge_do(r[COD]) == mun) and (not sit or r[SIT] in sit)
            and (not portes or porte(r[MOD]) in portes) and (tipo is None or r[TIPO] == tipo)
            and (mi is None or r[AREA] >= mi) and (ma is None or r[AREA] <= ma)
            and (alerta is None or (bool(r[ALERTAS]) if alerta == "*" else alerta in r[ALERTAS].split()))
            and (not mudou or r[COD] in mudaram))


def semente(raiz, filtro):
    return sha(f"nossocar/amostra/1|{raiz}|{canonico(filtro)}")


def sortear(codigos, sem, n):
    return sorted(codigos, key=lambda c: (sha(f"{sem}:{c}"), c))[:n]


def tamanho(populacao, confianca=95, margem=0.05):
    """Estimativa de proporção, pior caso (50%), com correção para população finita."""
    if not populacao:
        return 0
    n0 = Z[confianca] ** 2 * 0.25 / margem ** 2
    return min(populacao, math.ceil(n0 / (1 + (n0 - 1) / populacao) - 1e-9))
