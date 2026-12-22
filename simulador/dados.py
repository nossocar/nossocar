"""Base SIMULADA: imóveis, áreas e situações inventados. Só os nomes e códigos dos municípios são reais.

Todo código de imóvel simulado começa com zeros, para nunca ser confundido com um cadastro verdadeiro.
"""
import hashlib
import math
import random

from nossocar import geo

# ibge, nome, lon e lat aproximadas, módulo fiscal fictício (ha), imóveis, área média (ha)
MUNICIPIOS = [
    ("4201307", "Araquari", -48.72, -26.37, 12, 95, 26), ("4201406", "Araranguá", -49.49, -28.93, 18, 150, 14),
    ("4202404", "Blumenau", -49.07, -26.92, 12, 130, 12), ("4203006", "Caçador", -51.01, -26.77, 20, 160, 48),
    ("4203600", "Campos Novos", -51.22, -27.40, 20, 210, 74), ("4203808", "Canoinhas", -50.39, -26.18, 16, 230, 30),
    ("4204202", "Chapecó", -52.62, -27.10, 20, 250, 17), ("4204301", "Concórdia", -52.03, -27.23, 18, 240, 18),
    ("4204608", "Criciúma", -49.37, -28.68, 14, 90, 11), ("4204806", "Curitibanos", -50.58, -27.28, 20, 140, 82),
    ("4205407", "Florianópolis", -48.50, -27.60, 12, 48, 9), ("4205803", "Garuva", -48.85, -26.03, 12, 85, 38),
    ("4208203", "Itajaí", -48.70, -26.95, 12, 60, 15), ("4208906", "Jaraguá do Sul", -49.10, -26.45, 12, 150, 13),
    ("4209003", "Joaçaba", -51.50, -27.17, 18, 110, 20), ("4209102", "Joinville", -48.90, -26.27, 12, 260, 16),
    ("4209300", "Lages", -50.33, -27.82, 20, 260, 118), ("4210100", "Mafra", -49.80, -26.12, 16, 220, 34),
    ("4214805", "Rio do Sul", -49.64, -27.21, 18, 120, 14), ("4215802", "São Bento do Sul", -49.38, -26.25, 12, 130, 24),
    ("4216206", "São Francisco do Sul", -48.62, -26.24, 12, 55, 21), ("4216503", "São Joaquim", -49.93, -28.29, 20, 240, 96),
    ("4217204", "São Miguel do Oeste", -53.52, -26.73, 20, 170, 13), ("4218707", "Tubarão", -49.01, -28.47, 14, 110, 15),
    ("4219309", "Videira", -51.15, -27.01, 18, 140, 21), ("4219507", "Xanxerê", -52.40, -26.88, 20, 150, 27),
]
CONDICOES = ["Aguardando análise", "Analisado, aguardando retificação ou documentos",
             "Analisado, em conformidade", "Analisado, aguardando regularização ambiental"]


def _corta(p, px, py, ang):
    nx, ny = math.cos(ang), math.sin(ang)
    lados = [], []
    for (x1, y1), (x2, y2) in zip(p, p[1:] + p[:1]):
        d1, d2 = (x1 - px) * nx + (y1 - py) * ny, (x2 - px) * nx + (y2 - py) * ny
        lados[d1 < 0].append((x1, y1))
        if d1 * d2 < 0:
            t = d1 / (d1 - d2)
            m = (x1 + t * (x2 - x1), y1 + t * (y2 - y1))
            lados[0].append(m)
            lados[1].append(m)
    return lados


def _area(p):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))) / 2


def lotes(rng, n, media_ha):
    """Divide uma região em terrenos vizinhos, sem buracos nem sobreposição (em metros)."""
    media_ha *= 1.9
    lado = math.sqrt(n * 1.12 * media_ha * 1e4)
    fila, prontos = [[(lado / 2 * math.cos(a) * r, lado / 2 * math.sin(a) * r)
                      for a, r in ((k * math.tau / 11, rng.uniform(1.0, 1.35)) for k in range(11))]], []
    while fila:
        p = fila.pop()
        if _area(p) < media_ha * 1e4 * math.exp(rng.gauss(0.15, 0.75)) or len(p) < 3:
            prontos.append(p)
            continue
        cx, cy = sum(v[0] for v in p) / len(p), sum(v[1] for v in p) / len(p)
        sxx = sum((v[0] - cx) ** 2 for v in p)
        syy = sum((v[1] - cy) ** 2 for v in p)
        sxy = sum((v[0] - cx) * (v[1] - cy) for v in p)
        eixo = 0.5 * math.atan2(2 * sxy, sxx - syy) + rng.gauss(0, 0.28)
        f = rng.gauss(0, 0.13) * math.sqrt(_area(p))
        a, b = _corta(p, cx + f * math.cos(eixo), cy + f * math.sin(eixo), eixo)
        fila += [q for q in (a, b) if len(q) >= 3 and _area(q) > 500]
    rng.shuffle(prontos)
    return prontos[:n]


def _curva(p, fase, passo):
    """Curva os limites como rios e estradas. A mesma função para todos: vizinhos continuam encaixados."""
    r = []
    for (x1, y1), (x2, y2) in zip(p, p[1:] + p[:1]):
        k = max(1, int(math.hypot(x2 - x1, y2 - y1) / passo))
        r += [(x1 + (x2 - x1) * i / k, y1 + (y2 - y1) * i / k) for i in range(k)]
    return [(x + passo * .55 * (math.sin(y / (passo * 2.3) + fase) + .5 * math.sin(y / (passo * .9) + 2 * fase)),
             y + passo * .55 * (math.sin(x / (passo * 2.7) + 1.7 * fase) + .5 * math.sin(x / (passo * 1.1)))) for x, y in r]


def _codigo(ibge, i):
    return f"SC-{ibge}-" + "0" * 12 + hashlib.sha256(f"simulado:{ibge}:{i}".encode()).hexdigest()[:20].upper()


def base(municipios=MUNICIPIOS, semente=299, reserva=0.06, divisor=9):
    """Lista de imóveis; 'reserva' fica guardada para entrar como cadastro novo nas semanas seguintes."""
    imoveis, guardados = [], []
    for ibge, nome, lon, lat, mf, n, media in municipios:
        rng = random.Random(f"{semente}:{ibge}")
        kx, ky = 111320 * math.cos(math.radians(lat)), 110800
        fase, passo = rng.uniform(0, 6), math.sqrt(media * 1e4) / divisor * 3
        for i, p in enumerate(lotes(rng, int(n * (1 + reserva)), media)):
            anel = [[round(lon + x / kx, 7), round(lat + y / ky, 7)] for x, y in _curva(p, fase, passo)]
            anel.append(anel[0])
            ha = geo.area([[[tuple(v) for v in anel]]]) / 1e4 * rng.uniform(0.985, 1.015)
            sit = rng.choices(["AT", "PE", "SU", "CA"], [80, 14, 2, 4])[0]
            cond = {"AT": rng.choices(CONDICOES, [62, 12, 16, 10])[0], "PE": CONDICOES[1]}.get(sit, CONDICOES[0])
            ano = rng.choices(range(2014, 2027), [8, 14, 18, 14, 9, 8, 7, 6, 5, 4, 3, 2, 2])[0]
            f = {"cod_imovel": _codigo(ibge, i), "status_imovel": sit, "condicao": cond, "uf": "SC",
                 "tipo_imovel": rng.choices(["IRU", "AST", "PCT"], [970, 24, 6])[0],
                 "dat_criacao": f"{ano}-{rng.randint(1, 10):02d}-{rng.randint(1, 28):02d}T10:00:00Z",
                 "data_atualizacao": f"2026-{rng.randint(1, 10):02d}-{rng.randint(1, 28):02d}T10:00:00Z" if rng.random() < .3 else None,
                 "area": round(ha, 4), "m_fiscal": round(ha / mf, 4), "municipio": nome,
                 "cod_municipio_ibge": int(ibge), "geom": anel, "mf": mf}
            d = rng.random()          # defeitos de propósito, para as regras terem o que encontrar
            if d < .020:
                f["area"] = round(ha * rng.choice([.55, .7, 1.4, 2.1]), 4)
                f["m_fiscal"] = round(f["area"] / mf, 4)
            elif d < .028:
                f["geom"] = None
            elif d < .034 and len(anel) > 8:
                a = anel[:-1]
                a[1], a[len(a) // 2] = a[len(a) // 2], a[1]
                f["geom"] = a + [a[0]]
            elif d < .044:
                f["dat_criacao"] = rng.choice([None, "2009-03-12T10:00:00Z", "2031-01-05T10:00:00Z"])
            elif d < .054:
                f["m_fiscal"] = round(f["m_fiscal"] * 10, 4)
            elif d < .060:
                f["cod_municipio_ibge"] = 4205407 if ibge != "4205407" else 4209102
            elif d < .085 and imoveis and imoveis[-1]["municipio"] == nome and imoveis[-1]["geom"]:
                v = imoveis[-1]["geom"]           # cobre boa parte do anterior
                cx, cy = sum(q[0] for q in v) / len(v), sum(q[1] for q in v) / len(v)
                f["geom"] = [[round(cx + (x - cx) * .8, 7), round(cy + (y - cy) * .8, 7)] for x, y in v]
                ha = geo.area([[[tuple(q) for q in f["geom"]]]]) / 1e4
                f["area"], f["m_fiscal"] = round(ha, 4), round(ha / mf, 4)
            (imoveis if i < n else guardados).append(f)
    return imoveis, guardados


def semana(imoveis, guardados, dia, semente):
    """Aplica uma semana de vida real à base: novos, retificações, análises, cancelamentos."""
    rng = random.Random(f"semana:{semente}")
    saida = []
    for f in imoveis:
        f, d = dict(f), rng.random()
        if d < .0008:
            continue
        if d < .006:
            f["area"] = round(f["area"] * rng.choice([.62, .93, .97, 1.04, 1.09, 1.58]), 4)
            f["m_fiscal"] = round(f["area"] / f["mf"], 4)
        elif d < .011:
            f["status_imovel"] = {"AT": "PE", "PE": "AT", "SU": "AT", "CA": "AT"}[f["status_imovel"]]
        elif d < .013:
            f["status_imovel"] = "CA"
        elif d < .030:
            f["condicao"] = rng.choice(CONDICOES[1:])
        else:
            saida.append(f)
            continue
        f["data_atualizacao"] = dia + "T09:00:00Z"
        saida.append(f)
    k = min(len(guardados), rng.randint(18, 44))
    novos = [dict(guardados.pop(), dat_criacao=dia + "T09:00:00Z", status_imovel="AT", condicao=CONDICOES[0],
                  data_atualizacao=None) for _ in range(k)]
    return saida + novos


def feature(f):
    p = {k: v for k, v in f.items() if k not in ("geom", "mf")}
    g = {"type": "MultiPolygon", "coordinates": [[f["geom"]]]} if f["geom"] else None
    return {"type": "Feature", "id": "sicar_imoveis_sc." + f["cod_imovel"][-8:], "properties": p, "geometry": g}
