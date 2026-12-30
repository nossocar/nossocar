"""Cruza a película com o desmatamento medido por satélite (PRODES/INPE).

Para cada contorno que mudou: quanto da terra que saiu, ou entrou, tem desmatamento registrado depois de julho de 2008,
a data que o Código Florestal usa como marco. É um dado para conferir. Sair do contorno pode ser venda, divisão ou correção."""
import gzip
import json
import math
import os

from . import geo
from .modelo import GEOM
from .prodes import DESDE
from .publicar import ler_particoes

CELULA = 0.02           # graus; tamanho do quadrado do índice
_indice = None


def abrir(caminho):
    """Índice por quadrado: polígonos do satélite que tocam cada pedaço do mapa."""
    global _indice
    ind, pols = {}, []
    with gzip.open(caminho, "rt", encoding="utf-8") as f:
        for linha in f:
            ano, _, desenho = json.loads(linha)[:3]
            if not ano or ano < DESDE:
                continue
            p = geo.decodificar(desenho, 5)
            x0, y0, x1, y1 = geo.limites(p)
            pols.append((ano, x0, y0, x1, y1, [a for q in p for a in q]))
            for i in range(math.floor(x0 / CELULA), math.floor(x1 / CELULA) + 1):
                for j in range(math.floor(y0 / CELULA), math.floor(y1 / CELULA) + 1):
                    ind.setdefault((i, j), []).append(len(pols) - 1)
    _indice = ind, pols
    return len(pols)


def _trechos(aneis, y):
    x = []
    for anel in aneis:
        for (xa, ya), (xb, yb) in zip(anel, anel[1:]):
            if (ya > y) != (yb > y):
                x.append(xa + (y - ya) * (xb - xa) / (yb - ya))
    x.sort()
    return list(zip(x[::2], x[1::2]))


def _une(t):
    r = []
    for a, b in sorted(t):
        if r and a <= r[-1][1]:
            r[-1][1] = max(r[-1][1], b)
        else:
            r.append([a, b])
    return r


def _tira(t, u):
    """Trechos de t que não estão em u (os dois ordenados e sem repetição)."""
    r = []
    for a, b in t:
        for c, d in u:
            if d <= a:
                continue
            if c >= b:
                break
            if c > a:
                r.append((a, c))
            a = max(a, d)
        if a < b:
            r.append((a, b))
    return r


def _comum(t, u):
    return sum(max(0.0, min(b, d) - max(a, c)) for a, b in t for c, d in u)


def cruzar(antes, depois, linhas=400):
    """Devolve (m² desmatados na terra que saiu, m² na que entrou, anos vistos)."""
    ind, pols = _indice
    x0, y0, x1, y1 = geo.limites(antes + depois)
    perto = {k for i in range(math.floor(x0 / CELULA), math.floor(x1 / CELULA) + 1)
             for j in range(math.floor(y0 / CELULA), math.floor(y1 / CELULA) + 1) for k in ind.get((i, j), ())}
    return medir(antes, depois, [pols[k] for k in sorted(perto) if pols[k][1] <= x1 and pols[k][3] >= x0 and pols[k][2] <= y1 and pols[k][4] >= y0], linhas)[:3]


def medir(antes, depois, perto, linhas=400):
    """A conta, por varredura: `perto` são peças (ano ou termo, x0, y0, x1, y1, anéis). Devolve os m² das peças na terra que saiu do contorno, na que
    entrou, o que apareceu na terra que saiu e os m² que continuam dentro."""
    if not perto:
        return 0, 0, [], 0
    x0, y0, x1, y1 = geo.limites(antes + depois)
    a, d = ([anel for p in q for anel in p] for q in (antes, depois))
    passo, fora, dentro, ficou, anos = (y1 - y0) / linhas, 0.0, 0.0, 0.0, {}
    for i in range(linhas):
        y = y0 + (i + .5) * passo
        s = [(p[0], t) for p in perto if p[2] <= y <= p[4] for t in [_trechos(p[5], y)] if t]
        if not s:
            continue
        ta, td = _une(_trechos(a, y)), _une(_trechos(d, y))
        saiu, entrou = _tira(ta, td), _tira(td, ta)
        w = 1 - geo._E2 * math.sin(math.radians(y)) ** 2         # no elipsoide, como em geo.py: a esfera dava 0,4% a mais perto do Equador
        k = passo * math.radians(1) ** 2 * geo._A ** 2 * (1 - geo._E2) / w ** 2 * math.cos(math.radians(y))
        junto = _une([t for _, v in s for t in v])
        fora += k * _comum(saiu, junto)
        dentro += k * _comum(entrou, junto)
        ficou += k * _comum(td, junto)
        for ano, t in s:
            v = k * _comum(saiu, t)
            if v:
                anos[ano] = anos.get(ano, 0) + v
    return round(fora), round(dentro), sorted(x for x, v in anos.items() if v > 100), round(ficou)


MINIMO = 1000           # m²: abaixo de 0,1 ha a diferença pode ser só de escala entre os mapas


def municipio(tarefa):
    """Cruza toda a película de um município. Devolve (ibge, [[código, publicação, m² na terra que saiu, na que entrou, anos, terra que saiu]])."""
    ibge, preparo = tarefa
    with open(os.path.join(preparo, "contornos", ibge + ".json"), encoding="utf-8") as f:
        velhos = json.load(f)
    regs, r = ler_particoes(os.path.join(preparo, "imoveis", ibge)), []
    for c in sorted(velhos):
        desenhos = [e[1] for e in velhos[c]] + [regs[c][GEOM] if c in regs else None]
        for e, a, d in zip(velhos[c], desenhos, desenhos[1:]):
            if a and d:
                fora, dentro, anos = cruzar(geo.decodificar(a), geo.decodificar(d))
                if max(fora, dentro) >= MINIMO:
                    r.append([c, e[0], fora, dentro, anos, e[3]])
    return ibge, r
