"""O diário do CAR: o que mudou no cadastro de um dia para o outro, em cada estado.

Sai junto com o crédito rural, porque usa os mesmos mapas já abertos na memória. Para cada publicação conta o que entrou, o que saiu,
o que mudou de situação, o que andou na análise e o que foi redesenhado. E responde a uma pergunta que ninguém publica: a terra que
ficou de fora do contorno novo tem embargo do Ibama ou derrubada vista pelo INPE?

É uma lista do que conferir, não uma acusação. O contorno pode encolher por venda, divisão, correção de erro ou acordo com o órgão ambiental.

O dia que já foi calculado não muda mais: vale a lista de embargos daquele dia."""
import json
import math
import os

from . import cruzamento, geo
from .modelo import DESENHO, GEOM, etapa
from .publicar import gravar, ler_particoes

FORMATO, DIAS, LISTA = 2, 90, 15       # versão do cálculo, publicações guardadas e imóveis citados em cada lista
DESENHOS = 6                           # quantos imóveis da lista levam o contorno de antes e o de agora, em miniatura
MINIMO = 5000                          # m²: menos de meio hectare pode ser só diferença de escala entre os mapas


def _le(p, falta=None):
    if not os.path.exists(p):
        return falta
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def embargos_perto(aneis, ind, lado):
    """As peças de embargo que passam perto do contorno, no formato que cruzamento.medir espera."""
    x0, y0, x1, y1 = geo.limites(aneis)
    if max(x1 - x0, y1 - y0) > 4:       # desenho com vírgula errada, do tamanho de um estado
        return []
    pecas = {id(p): p for i in range(math.floor(x0 / lado), math.floor(x1 / lado) + 1)
             for j in range(math.floor(y0 / lado), math.floor(y1 / lado) + 1) for p in ind.get((i, j), ())}
    return [(k, *cx, a) for k, cx, a in pecas.values() if cx[0] <= x1 and cx[2] >= x0 and cx[1] <= y1 and cx[3] >= y0]


def miniatura(aneis, passo):
    """O contorno com poucos pontos, para um desenho do tamanho de um selo."""
    p = [[a for a in (geo.simplificar(a, passo) for a in q) if len(a) >= 4] for q in aneis]
    return geo.codificar([q for q in p if q], 5)


def _publicacao(num, man, de, eventos, contornos, satelite, nomes, ind, lado, grupo_de):
    """Um dia de um estado. `eventos` e `contornos` já vêm só com o que é desta publicação."""
    r = {"formato": FORMATO, "publicacao": num, "raiz": man["raiz"], "uf": man["uf"], "data": man["data"], "de": de, "total": man["total"],
         "novo": [0, 0], "saiu": [0, 0], "cancelado": [0, 0], "situacao": {}, "analisados": 0, "sem_pendencia": 0, "voltaram": 0}
    muns, novos, parados = {}, [], []
    for ibge, c, tipo, a, d in eventos:
        muns[ibge] = muns.get(ibge, 0) + 1
        if tipo in ("novo", "saiu", "cancelado"):
            r[tipo][0] += 1
            r[tipo][1] += (d if tipo == "novo" else a) or 0
            if tipo == "novo":
                novos.append((ibge, c, d or 0))
        elif tipo == "situacao":
            k = f"{a}>{d}"
            r["situacao"][k] = r["situacao"].get(k, 0) + 1
            if d in ("SU", "CA"):
                parados.append([c, nomes.get(ibge, ibge), a, d])
        elif tipo == "condicao":
            x, y = etapa(a), etapa(d)
            r["analisados"] += x == 0 and y in (1, 2)
            r["sem_pendencia"] += x == 0 and y == 2
            r["voltaram"] += x in (1, 2) and y == 0
    # O cadastro novo que já nasce com alguma coisa para conferir, pelas mesmas regras da resposta do site.
    g = [(m2, ibge, c, grupo_de(ibge, c)) for ibge, c, m2 in novos]
    r["novos"] = {"conferir": sum(x[3] == 0 for x in g), "documento": sum(x[3] == 1 for x in g),
                  "lista": [[c, nomes.get(i, i), m2] for m2, i, c, k in sorted(g, key=lambda x: (-x[0], x[2])) if k == 0][:LISTA]}
    r["parados"] = sorted(parados)[:LISTA]
    # Contornos: quanto saiu, quanto entrou, e o que havia na terra que saiu. [código, município, embargo que saiu, embargo que ficou, derrubada que saiu,
    # anos da derrubada, área antes, área depois, terra que saiu, [contorno de antes, de agora]]
    r["redesenho"] = [len(contornos), sum(x[6] for x in contornos), sum(x[7] for x in contornos)]
    emb, der, entrou, fora = [0, 0], [0, 0], [0, 0], {}
    for ibge, c, antes, depois, a0, a1, saiu, _ in contornos:
        fora[c] = [c, nomes.get(ibge, ibge), 0, 0, 0, [], a0, a1, saiu]
        if ind and antes and depois:
            a, d = geo.decodificar(antes), geo.decodificar(depois)
            x, y, _, ficou = cruzamento.medir(a, d, embargos_perto(a + d, ind, lado))
            if x >= MINIMO:
                fora[c][2:4] = x, ficou
                emb = [emb[0] + 1, emb[1] + x]
            if y >= MINIMO:
                entrou = [entrou[0] + 1, entrou[1] + y]
    for _, c, _, m2, _, anos, _ in satelite:
        if m2 >= MINIMO and c in fora:
            fora[c][4:6] = m2, anos
            der = [der[0] + 1, der[1] + m2]
    r["embargo"], r["embargo_entrou"], r["derrubada"] = emb if ind else None, entrou if ind else None, der
    r["fora"] = sorted((x for x in fora.values() if x[2] or x[4]), key=lambda x: (-x[2], -x[4], x[0]))
    r["fora_n"], r["fora"] = len(r["fora"]), r["fora"][:LISTA]
    par = {x[1]: x[2:4] for x in contornos}
    for x in r["fora"][:DESENHOS]:
        a, d = (geo.decodificar(v) if v else [] for v in par[x[0]])
        x0, y0, x1, y1 = geo.limites(a + d)
        x.append([miniatura(v, max(x1 - x0, y1 - y0) / 150) for v in (a, d)])
    r["municipios"] = [[nomes.get(i, i), i, n] for i, n in sorted(muns.items(), key=lambda x: (-x[1], x[0]))[:LISTA]]
    return r


def gerar(v1, ind=None, lado=1.0, grupo_de=lambda ibge, cod: None):
    """Grava v1/novidades.json: do dia mais novo para o mais antigo. O que já estava calculado fica como está."""
    ultimo = _le(os.path.join(v1, "atual.json"))["publicacao"]
    feitos = {x["publicacao"]: x for x in _le(os.path.join(v1, "novidades.json"), {}).get("dias", []) if x.get("formato") == FORMATO}
    man = lambda n: _le(os.path.join(v1, "publicacoes", f"{n:06d}.json"))
    r, faltam = {}, {}
    for n in range(max(2, ultimo - DIAS + 1), ultimo + 1):
        m, a = man(n), man(n - 1)
        if not m or not a:
            continue
        if n in feitos and feitos[n]["raiz"] == m["raiz"]:
            r[n] = feitos[n]
        else:
            faltam[n] = (m, a["data"], [], [], [])
    if faltam:
        nomes = {x["ibge"]: x["nome"] for n in faltam for x in faltam[n][0]["municipios"]}
        for arq in sorted(os.listdir(os.path.join(v1, "historico"))):
            ibge = arq[:-5]
            for e in _le(os.path.join(v1, "historico", arq)):
                if e[0] in faltam:
                    faltam[e[0]][2].append((ibge, *e[1:5]))
            velhos = {c: d for c, d in _le(os.path.join(v1, "contornos", arq), {}).items() if any(x[0] in faltam for x in d)}
            if velhos:
                regs = ler_particoes(os.path.join(v1, "imoveis", ibge))
                for c, d in velhos.items():
                    hoje = [None, regs[c][GEOM], regs[c][DESENHO]] if c in regs else [None, None, None]
                    for x, seguinte in zip(d, d[1:] + [hoje]):
                        if x[0] in faltam:
                            faltam[x[0]][3].append((ibge, c, x[1], seguinte[1], x[2], seguinte[2], x[3], x[4]))
            for x in _le(os.path.join(v1, "cruzamentos", arq), []):
                if x[1] in faltam:
                    faltam[x[1]][4].append((ibge, *x))
        for n, (m, de, eventos, contornos, satelite) in faltam.items():
            r[n] = _publicacao(n, m, de, eventos, contornos, satelite, nomes, ind, lado, grupo_de)
    dias = [r[n] for n in sorted(r, reverse=True)]
    gravar(os.path.join(v1, "novidades.json"), json.dumps({"formato": FORMATO, "dias": dias}, ensure_ascii=False, separators=(",", ":")) + "\n")
    return dias


def juntar(destino, ufs):
    """No site da região: um arquivo por dia, com todos os estados dela, e o índice com os totais de cada dia."""
    por_dia = {}
    for u in ufs:
        for x in _le(os.path.join(destino, u.lower(), "novidades.json"), {}).get("dias", []):
            por_dia.setdefault(x["data"], []).append({k: v for k, v in x.items() if k not in ("formato", "raiz")})
    if not por_dia:
        return []
    os.makedirs(os.path.join(destino, "novidades"), exist_ok=True)
    indice = []
    for d in sorted(por_dia, reverse=True):
        x = por_dia[d]
        with open(os.path.join(destino, "novidades", d + ".json"), "w", encoding="utf-8") as f:
            json.dump(x, f, ensure_ascii=False, separators=(",", ":"))
        indice.append({"data": d, "ufs": sorted({e["uf"] for e in x}), "novo": sum(e["novo"][0] for e in x), "redesenho": sum(e["redesenho"][0] for e in x),
                       "embargo": sum(e["embargo"][0] for e in x if e["embargo"]), "derrubada": sum(e["derrubada"][0] for e in x)})
    with open(os.path.join(destino, "novidades.json"), "w", encoding="utf-8") as f:
        json.dump(indice, f, ensure_ascii=False, separators=(",", ":"))
    return indice
