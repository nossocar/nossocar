"""Geometria sem bibliotecas externas. Coordenadas em graus, SIRGAS 2000 (EPSG:4674)."""
import math

_E2 = 0.00669438002290          # GRS80
_E = math.sqrt(_E2)
_A = 6378137.0


def _q(seno):
    es = _E * seno
    return (1 - _E2) * (seno / (1 - es * es) - math.log((1 - es) / (1 + es)) / (2 * _E))


_K = _A * _A / 4 * math.pi / 180


def area_anel(anel):
    """Área em m² na projeção cilíndrica equivalente do elipsoide (com sinal)."""
    lon0 = anel[0][0]
    p = [(x - lon0, _q(math.sin(math.radians(y)))) for x, y in anel]
    return _K * sum(p[i][0] * p[i + 1][1] - p[i + 1][0] * p[i][1] for i in range(len(p) - 1))


def area(poligonos):
    return round(sum(abs(area_anel(p[0])) - sum(abs(area_anel(b)) for b in p[1:]) for p in poligonos if p))


def poligonos(geom):
    """GeoJSON -> lista de polígonos; None se não houver polígono."""
    if not geom or not geom.get("coordinates"):
        return None
    t, c = geom.get("type"), geom["coordinates"]
    if t == "Polygon":
        c = [c]
    elif t != "MultiPolygon":
        return None
    r = [[[(float(v[0]), float(v[1])) for v in anel] for anel in pol] for pol in c]
    return r or None


def limites(pols):
    xs = [v[0] for p in pols for v in p[0]]
    ys = [v[1] for p in pols for v in p[0]]
    return min(xs), min(ys), max(xs), max(ys)


def _dentro_anel(x, y, anel):
    d = False
    j = len(anel) - 1
    for i in range(len(anel)):
        xi, yi = anel[i]
        xj, yj = anel[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            d = not d
        j = i
    return d


def contem(pols, x, y):
    return any(_dentro_anel(x, y, p[0]) and not any(_dentro_anel(x, y, b) for b in p[1:]) for p in pols)


def ponto_interno(pols):
    """Ponto garantidamente dentro do maior polígono (meio do maior trecho numa linha horizontal)."""
    p = max(pols, key=lambda q: abs(area_anel(q[0])))
    ys = sorted({v[1] for v in p[0]})
    m = len(ys) // 2
    y = (ys[m - 1] + ys[m]) / 2 if len(ys) > 1 else ys[0]
    xs = []
    for anel in p:
        for (x1, y1), (x2, y2) in zip(anel, anel[1:]):
            if (y1 > y) != (y2 > y):
                xs.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
    xs.sort()
    trechos = list(zip(xs[::2], xs[1::2]))
    if not trechos:
        return p[0][0]
    a, b = max(trechos, key=lambda t: t[1] - t[0])
    return (a + b) / 2, y


def pontos_internos(pols, n=5):
    """Até n x n pontos espalhados dentro do desenho, sempre os mesmos para o mesmo desenho."""
    x0, y0, x1, y1 = limites(pols)
    return [(x, y) for i in range(n) for j in range(n)
            for x, y in [(x0 + (x1 - x0) * (i + .5) / n, y0 + (y1 - y0) * (j + .5) / n)] if contem(pols, x, y)]


def linhas(aneis, y0, passo, n, de=0):
    """Onde cada linha horizontal cruza os contornos, já em pares de entrada e saída. Só as linhas de `de` a `n`."""
    r = [[] for _ in range(n - de)]
    for anel in aneis:
        xa, ya = anel[0]
        for xb, yb in anel[1:]:
            if ya != yb:
                (x1, y1, x2, y2) = (xa, ya, xb, yb) if ya < yb else (xb, yb, xa, ya)
                a, b = max(de, math.ceil((y1 - y0) / passo - .5)), min(n, math.ceil((y2 - y0) / passo - .5))
                if a < b:
                    m = (x2 - x1) / (y2 - y1)
                    x = x1 + (y0 + (a + .5) * passo - y1) * m
                    for k in range(a - de, b - de):
                        r[k].append(x)
                        x += m * passo
            xa, ya = xb, yb
    for v in r:
        v.sort()
    return r


def parcela_coberta(pols, vizinhos):
    """Que parte do desenho (0 a 1) cai em pelo menos um dos vizinhos. Mede em faixas de uns 12 m, sem contar duas vezes o que se repete."""
    x0, y0, x1, y1 = limites(pols)
    if not vizinhos or y1 <= y0:
        return 0.0
    n = max(24, min(120, math.ceil((y1 - y0) * 111000 / 12)))
    passo = (y1 - y0) / n
    meu = linhas([a for p in pols for a in p], y0, passo, n)
    deles = [linhas([a for p in v for a in p], y0, passo, n) for v in vizinhos]
    total = coberto = 0.0
    for k, u in enumerate(meu):
        trechos = sorted((d[k][j], d[k][j + 1]) for d in deles for j in range(0, len(d[k]) - 1, 2))
        for i in range(0, len(u) - 1, 2):
            fim, b = u[i], u[i + 1]
            total += b - fim
            for e, s in trechos:
                if s <= fim:
                    continue
                if e >= b or fim >= b:
                    break
                coberto += min(s, b) - max(e, fim)
                fim = min(s, b)
    return coberto / total if total else 0.0


def _cruza(a, b, c, d):
    def o(p, q, r):
        v = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
        return (v > 1e-18) - (v < -1e-18)
    return o(a, b, c) * o(a, b, d) < 0 and o(c, d, a) * o(c, d, b) < 0


def anel_valido(anel):
    if len(anel) < 4 or anel[0] != anel[-1] or abs(area_anel(anel)) < 1:
        return False
    segs = sorted(((min(a[0], b[0]), max(a[0], b[0]), a, b) for a, b in zip(anel, anel[1:])), key=lambda s: s[0])
    for i, (_, mx, a, b) in enumerate(segs):
        for mn2, _, c, d in segs[i + 1:]:
            if mn2 > mx:
                break
            if _cruza(a, b, c, d):
                return False
    return True


BRASIL = (-74.5, -34.5, -28.0, 6.0)


def valido(pols):
    """Contorno que dá para usar: fechado, sem se cruzar e dentro do Brasil. A base oficial tem ao menos um imóvel do Maranhão
    com latitude de 236 milhões de graus; sem este limite, o índice de vizinhos esgotaria a memória."""
    if not pols or not all(p and all(anel_valido(a) for a in p) for p in pols):
        return False
    x0, y0, x1, y1 = limites(pols)
    return x0 >= BRASIL[0] and y0 >= BRASIL[1] and x1 <= BRASIL[2] and y1 <= BRASIL[3]


# --- codificação compacta: diferenças inteiras em texto (mesmo algoritmo "encoded polyline") ---

def _num(v, saida):
    v = ~(v << 1) if v < 0 else v << 1
    while v >= 0x20:
        saida.append(chr((0x20 | (v & 0x1F)) + 63))
        v >>= 5
    saida.append(chr(v + 63))


def codificar(pols, casas=6):
    """Anéis separados por espaço, polígonos por '!'. 6 casas decimais = cerca de 11 cm."""
    f = 10 ** casas
    r = []
    for pol in pols:
        aneis = []
        for anel in pol:
            s, px, py = [], 0, 0
            for x, y in anel:
                xi, yi = round(x * f), round(y * f)
                _num(yi - py, s)
                _num(xi - px, s)
                px, py = xi, yi
            aneis.append("".join(s))
        r.append(" ".join(aneis))
    return "!".join(r)


def decodificar(txt, casas=6):
    f = 10 ** casas
    r = []
    for pol in txt.split("!"):
        aneis = []
        for a in pol.split(" "):
            pts, i, x, y = [], 0, 0, 0
            while i < len(a):
                par = []
                for _ in range(2):
                    v = d = 0
                    while True:
                        b = ord(a[i]) - 63
                        i += 1
                        v |= (b & 0x1F) << d
                        d += 5
                        if b < 0x20:
                            break
                    par.append(~(v >> 1) if v & 1 else v >> 1)
                y += par[0]
                x += par[1]
                pts.append((x / f, y / f))
            aneis.append(pts)
        r.append(aneis)
    return r


def simplificar(anel, tol):
    """Douglas-Peucker iterativo, só para o desenho do mapa geral."""
    if len(anel) < 6:
        return anel
    meio = max(range(len(anel)), key=lambda i: (anel[i][0] - anel[0][0]) ** 2 + (anel[i][1] - anel[0][1]) ** 2)
    fica = {0, meio, len(anel) - 1}
    pilha = [(0, meio), (meio, len(anel) - 1)]
    while pilha:
        a, b = pilha.pop()
        (x1, y1), (x2, y2) = anel[a], anel[b]
        dx, dy = x2 - x1, y2 - y1
        n = math.hypot(dx, dy) or 1e-12
        pior, k = 0, None
        for i in range(a + 1, b):
            d = abs(dx * (anel[i][1] - y1) - dy * (anel[i][0] - x1)) / n
            if d > pior:
                pior, k = d, i
        if pior > tol:
            fica.add(k)
            pilha += [(a, k), (k, b)]
    r = [anel[i] for i in sorted(fica)]
    return r if len(r) >= 4 else anel


def comparar_contornos(antes, depois, linhas=400):
    """Que parte de cada desenho não está no outro. Devolve (fração que saiu, fração que entrou).

    Corta os dois desenhos com linhas horizontais e mede os trechos (regra par-ímpar).
    A primeira fração é relativa ao desenho antigo; a segunda, ao novo."""
    a, d = ([[(x, y) for x, y in anel] for pol in pols for anel in pol] for pols in (antes, depois))
    ys = [y for anel in a + d for _, y in anel]
    base, passo = min(ys), (max(ys) - min(ys)) / linhas

    def trechos(aneis, y):
        x = []
        for anel in aneis:
            for (xa, ya), (xb, yb) in zip(anel, anel[1:]):
                if (ya > y) != (yb > y):
                    x.append(xa + (y - ya) * (xb - xa) / (yb - ya))
        x.sort()
        return list(zip(x[::2], x[1::2]))
    sa = sd = comum = 0.0
    for i in range(linhas):
        y = base + (i + 0.5) * passo
        k = math.cos(math.radians(y))
        ta, td = trechos(a, y), trechos(d, y)
        sa += k * sum(q - p for p, q in ta)
        sd += k * sum(q - p for p, q in td)
        comum += k * sum(max(0.0, min(q, s) - max(p, r)) for p, q in ta for r, s in td)
    return (1 - comum / sa if sa else 0.0), (1 - comum / sd if sd else 0.0)
