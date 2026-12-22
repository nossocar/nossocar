"""Agrupa municípios parecidos (k-médias determinístico: mesma entrada, mesmo resultado)."""
import math
from bisect import bisect_left, bisect_right


NOMES = ["área mediana", "imóveis de até 4 módulos", "cadastros pendentes ou suspensos", "registros com alerta"]


def agrupar(linhas, k=4):
    """linhas: {ibge: [v1, v2, ...]}. Devolve ({ibge: grupo}, [descrição por grupo])."""
    ids = sorted(linhas)
    if len(ids) < k * 2:
        return {i: 0 for i in ids}, ["Poucos municípios para comparar"]
    n = len(NOMES)
    # Posição no ranking em vez do valor: um município fora da curva não forma um grupo só dele.
    postos = {i: [0] * n for i in ids}
    for j in range(n):
        ordem = sorted(linhas[i][j] for i in ids)
        for i in ids:
            v = linhas[i][j]
            postos[i][j] = bisect_left(ordem, v) + bisect_right(ordem, v)
    linhas = postos
    med = [sum(linhas[i][j] for i in ids) / len(ids) for j in range(n)]
    dp = [math.sqrt(sum((linhas[i][j] - med[j]) ** 2 for i in ids) / len(ids)) or 1 for j in range(n)]
    z = {i: [(linhas[i][j] - med[j]) / dp[j] for j in range(n)] for i in ids}

    def dist(a, b):
        return sum((x - y) ** 2 for x, y in zip(a, b))
    centros = [min(z.values(), key=lambda v: (dist(v, [0] * n), v))]
    while len(centros) < k:
        centros.append(max(z.values(), key=lambda v: (min(dist(v, c) for c in centros), v)))
    grupo = {}
    for _ in range(100):
        novo = {i: min(range(k), key=lambda g: (dist(z[i], centros[g]), g)) for i in ids}
        if novo == grupo:
            break
        grupo = novo
        for g in range(k):
            m = [z[i] for i in ids if grupo[i] == g]
            if m:
                centros[g] = [sum(v[j] for v in m) / len(m) for j in range(n)]
    desc = []
    for c in centros:
        j = max(range(n), key=lambda j: abs(c[j]))
        desc.append(f"{'Mais' if c[j] > 0 else 'Menos'} {NOMES[j]}" if j else
                    ("Imóveis maiores que a média" if c[0] > 0 else "Imóveis menores que a média"))
        if abs(c[j]) < 0.5:
            desc[-1] = "Perto da média do estado"
    return grupo, desc
