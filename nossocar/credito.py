"""Crédito rural: os fatos públicos que o banco precisa olhar em cada imóvel, segundo o Manual de Crédito Rural (MCR 2-9).

    python -m nossocar credito publico --prodes SC.gz --temas temas.gz --lista mcr-inpe.csv.gz --restricoes pasta

- Cruzamentos que o próprio Sicar calcula (terra indígena, unidade de conservação, quilombo, embargo, terras da União), na última recarga da
  Consulta Pública. Como ela não é diária, os três primeiros também são medidos aqui, em todo imóvel, com os mesmos mapas (ver consulta.py):
  a nossa medida vale para quem entrou ou mudou depois da recarga e diz o nome da área; nos outros, serve de prova contra a do Sicar.
- Itens 10 e 14: lista de embargos do Ibama e florestas públicas sem destinação, medidas aqui contra o contorno (ver restricoes.py).
- Item 17: vegetação nativa derrubada depois de 31/07/2019, medida pelo PRODES (INPE) dentro do contorno de cada imóvel.
  O INPE publica essa lista para imóveis acima de 15 módulos fiscais. Aqui a mesma conta é feita para todos os tamanhos, e a
  lista oficial serve de prova: `conferencia` diz em quantos imóveis os dois resultados concordam.

Mostra fatos e a data em que a regra passa a valer. Não decide se o crédito sai, e sobreposição não prova irregularidade."""
import csv
import gzip
import hashlib
import json
import math
import multiprocessing
import os
import shutil
from concurrent.futures import ProcessPoolExecutor

from . import geo, novidades
from .geo import linhas
from .consulta import tabela
from .modelo import AREA, ATU, COD, CRI, DESENHO, GEOM, MOD, SIT, TIPO, sha
from .prodes import ORDEM
from .restricoes import fatiar
from .publicar import LISTA_SIT, gravar, ler_particoes

DEPOIS = "2019-07-31"
LIMITE = {"amazonia": 62500, "cerrado": 50000, "pantanal": 50000, "mata-atlantica": 20000, "pampa": 20000, "caatinga": 20000}      # m²
FAIXA = 60.0            # m: desmatamento que só encosta na borda, por dentro, não conta (nota técnica do INPE)
TEMAS = ["area_indigena", "unidade_conservacao", "quilombo", "area_embargada", "terras_da_uniao"]
PRAZOS = [["acima de 15 módulos", "2027-04-06"], ["de 4 a 15 módulos", "2027-07-01"], ["até 4 módulos", "2028-01-03"],
          ["assentamento ou comunidade", "2028-01-03"]]
CELULA = 0.02
csv.field_size_limit(10 ** 8)     # a lista traz os códigos de todos os polígonos numa coluna só
LADO = 0.05             # grau: quadrados do índice de embargos e florestas
MINIMO = 1000           # m²: abaixo de 0,1 ha pode ser só encontro de limites, e não entra na conta (ver relevante)
_ind = _pol = _temas = _lista = _ate = _emb = _flo = _termo = None
_depois = frozenset()      # publicações feitas depois da leitura dos cruzamentos do Sicar
_prot, _area, _carga, _rec = {}, [], "", {}      # mapas de áreas protegidas, a lista delas, o dia da recarga do Sicar e a APP a recompor
_ultimo = (None, None)
ONDE = 0.1              # grau: quadrados do índice que diz em que municípios procurar quando a pessoa dá um ponto no mapa
SIGLAS = ("ti", "uc", "qui")                     # na ordem dos três primeiros TEMAS


def desenho_de(r):
    """O contorno do imóvel. As várias medidas do mesmo imóvel vêm em seguida: guarda o último."""
    global _ultimo
    if _ultimo[0] != r[GEOM]:
        _ultimo = (r[GEOM], geo.decodificar(r[GEOM]) if r[GEOM] else None)
    return _ultimo[1]


def mede(r):
    """O desenho serve para a conta? Sem desenho, ou com ele fora do Brasil, ninguém sabe se há embargo ali: a ficha diz que não mediu, nunca "não"."""
    p = desenho_de(r)
    if not p:
        return False
    a, b, c, d = geo.limites(p)
    return geo.BRASIL[0] <= a and geo.BRASIL[1] <= b and c <= geo.BRASIL[2] and d <= geo.BRASIL[3]


def classe(tipo, mod):
    """Posição em PRAZOS: quando o item 17 passa a valer para este imóvel."""
    return 3 if tipo in ("AST", "PCT") else 0 if (mod or 0) > 150000 else 1 if (mod or 0) > 40000 else 2


def ler_temas(caminho, uf):
    """Leitura dos cruzamentos do Sicar, do comando consulta. Devolve {código: [m² por tema]} e o dia em que o governo recarregou esses dados."""
    r = {}
    with gzip.open(caminho, "rb") as f:
        novo = json.loads(f.readline()).get("formato") == "nossocar/temas/2"
    if novo:
        ficha, itens = tabela(caminho)
        for _, x in itens:
            if x[0][:2] == uf:
                r[x[0]] = x[1:]
        return r, ficha["data"]
    # Formato antigo: cada resposta como veio.
    with gzip.open(caminho, "rb") as f:
        ficha = json.loads(f.readline())
        for nome, n, h in ficha["lotes"]:
            linha = f.readline()
            if hashlib.sha256(linha).hexdigest() != h:
                raise ValueError(f"cruzamentos do Sicar: a resposta de {nome} foi alterada")
            t = nome.split(":")[1]
            for x in json.loads(linha)["features"]:
                p = x["properties"]
                c = p["cod_imovel"]
                if c[:2] == uf:
                    r.setdefault(c, [0] * len(TEMAS))[TEMAS.index(t)] = round((p["sobreposicao_" + t] or 0) * 1e4)
    return r, ficha["data"]


def ler_lista(caminho, uf):
    """Lista oficial do INPE para imóveis acima de 15 módulos: {código: {bioma: {ano: m²}}}. Guarda também a área que o INPE mediu."""
    r, quando = {}, ""
    with gzip.open(caminho, "rt", encoding="utf-8-sig", newline="") as f:
        for x in csv.DictReader(f, delimiter=";"):
            x = {k.strip(): (v or "").strip() for k, v in x.items() if k}
            quando = max(quando, x["data_processamento"][:10])
            if x["cod_imovel"][:2] == uf:
                b = x["bioma"].lower().replace("ô", "o").replace("â", "a").replace(" ", "-")
                r.setdefault(x["cod_imovel"], {})[b] = {int(k[7:11]): round(float(v.replace(",", ".")) * 1e4)
                                                       for k, v in x.items() if k.startswith("prodes_") and v and float(v.replace(",", "."))}
                r[x["cod_imovel"]].setdefault("area", round(float((x.get("area_imovel_ha") or "0").replace(",", ".")) * 1e4))
    return r, quando


def da_lista(c, area):
    """O que a lista do INPE diz deste imóvel. Se o contorno mudou depois dela, o número é de outra terra: não vale para a de hoje."""
    x = _lista.get(c)
    if not x:
        return {}
    antes = x.get("area") or 0
    return {} if antes and abs((area or 0) - antes) > max(1e4, .005 * antes) else {b: a for b, a in x.items() if b != "area"}


def _linhas_do_prodes(prodes, extra, uf):
    with gzip.open(prodes, "rt", encoding="utf-8") as f:
        ate = 0
        for linha in f:
            x = json.loads(linha)
            ate = max(ate, x[0] or 0) if x[3] == 0 else ate
            yield x
    if extra:
        with gzip.open(extra, "rt", encoding="utf-8") as f:
            for linha in f:
                x = json.loads(linha)
                if x[4] == uf and (x[5] == "nf" or x[0] > ate):     # o ano corrente só entra enquanto a camada anual não o tiver
                    yield x[:4]


def abrir_protegidas(caminho, caixa=None):
    """Terras indígenas, unidades de conservação e quilombos que passam perto da caixa, por quadrado."""
    global _prot, _area
    _prot, _area = {}, []
    if not caminho:
        return
    x0, y0, x1, y1 = caixa or geo.BRASIL
    with gzip.open(caminho, "rt", encoding="utf-8") as f:
        _area = json.loads(f.readline())["areas"]
        for linha in f:
            k, desenho = json.loads(linha)
            p = geo.decodificar(desenho, 5)[0]
            c = geo.limites([p])
            if c[0] < x1 and c[2] > x0 and c[1] < y1 and c[3] > y0:
                _guarda(_prot, k, p)


def ler_recompor(caminho, uf):
    """APP a recompor de cada imóvel, somando os tipos: {código: m²}."""
    r = {}
    for _, (c, m2) in tabela(caminho)[1]:
        if c[:2] == uf and m2:
            r[c] = r.get(c, 0) + m2
    return r


def protege(r):
    """Áreas protegidas dentro do imóvel, medidas aqui: m² de cada tema, [[área, m²], ...] com a maior primeiro, e os temas em que alguma área
    entra de verdade, sem contar o que só encosta na divisa. Por último, a terra coberta por tema, contada uma vez só: fica None onde há no
    máximo uma área do tema, porque aí a soma já é essa. None se não há desenho para medir."""
    p = desenho_de(r)
    if not p:
        return None
    cx = geo.limites(p)
    if cx[0] < geo.BRASIL[0] or cx[1] < geo.BRASIL[1] or cx[2] > geo.BRASIL[2] or cx[3] > geo.BRASIL[3]:
        return None
    aneis = [a for q in p for a in q]
    por, _ = coberto(aneis, cx, _prot)
    if not por:
        return [0, 0, 0], [], set(), [None] * 3
    # Duas áreas do mesmo tipo podem se sobrepor: a soma nunca passa do tamanho do imóvel.
    m, teto, cy, dentro = [0.0, 0.0, 0.0], geo.area(p), (cx[1] + cx[3]) / 2, set()
    for k, (v, largos) in por.items():
        i = SIGLAS.index(_area[k][0])
        m[i] += v
        if i not in dentro and entra(aneis, v, teto, _area[k][4], largos, cy):
            dentro.add(i)
    uma = [None] * 3        # uma área de proteção ambiental e um parque podem cobrir a mesma terra
    for i, s in enumerate(SIGLAS):
        if sum(_area[k][0] == s for k in por) > 1:
            uma[i] = round(min(coberto(aneis, cx, _prot, lambda k: _area[k][0] == s)[1], teto))
    return [round(min(v, teto)) for v in m], sorted(([k, round(v)] for k, (v, _) in por.items() if v >= 1), key=lambda t: (-t[1], t[0]))[:6], dentro, uma


def abrir(prodes, extra, uf, temas, lista, restricoes=None, caixa=None, depois=frozenset(), protegidas=None, carga="", recompor=None):
    """Prepara cada processo: polígonos do PRODES depois do marco, por quadrado do mapa."""
    abrir_restricoes(restricoes, caixa)
    abrir_protegidas(protegidas, caixa)
    global _ind, _pol, _temas, _lista, _ate, _depois, _carga, _rec
    _depois, _carga, _rec = depois, carga, recompor or {}
    _ind, _pol, _temas, _lista, _ate = {}, [], temas, lista, {}
    for ano, dia, desenho, bioma in _linhas_do_prodes(prodes, extra, uf):
        if not ano or ano < 2019 or (dia or f"{ano}-01-01") <= DEPOIS:
            continue
        _ate[ORDEM[bioma]] = max(_ate.get(ORDEM[bioma], 0), ano)          # até que ano o INPE já publicou
        p = geo.decodificar(desenho, 5)
        cx = geo.limites(p)
        for i in range(math.floor(cx[0] / CELULA), math.floor(cx[2] / CELULA) + 1):
            for j in range(math.floor(cx[1] / CELULA), math.floor(cx[3] / CELULA) + 1):
                _ind.setdefault((i, j), []).append(len(_pol))
        _pol.append((ano, bioma, cx, [a for q in p for a in q]))


def _guarda(ind, chave, aneis):
    cx = geo.limites([aneis])
    peca = (chave, cx, aneis)
    for i in range(math.floor(cx[0] / LADO), math.floor(cx[2] / LADO) + 1):
        for j in range(math.floor(cx[1] / LADO), math.floor(cx[3] / LADO) + 1):
            ind.setdefault((i, j), []).append(peca)


def abrir_restricoes(pasta, caixa=None):
    """Embargos vigentes com desenho e florestas públicas sem destinação, por quadrado. Só o que passa perto da caixa."""
    global _emb, _flo, _termo, _pts, _cego
    _emb, _flo, _termo, _pts, _cego = {}, {}, [], {}, None
    if not pasta:
        return
    if os.path.exists(p := os.path.join(pasta, "pontos.gz")):
        _cego = json.load(open(os.path.join(pasta, "restricoes.json"), encoding="utf-8"))["embargos"]["cego"]
        with gzip.open(p, "rt", encoding="utf-8") as f:
            for termo, dia, tipo, ibge, x, y in map(json.loads, f):
                _pts.setdefault(ibge, []).append((x, y, [termo, dia, tipo]))
    x0, y0, x1, y1 = caixa or geo.BRASIL
    perto = lambda c: c[0] < x1 and c[2] > x0 and c[1] < y1 and c[3] > y0
    with gzip.open(os.path.join(pasta, "embargos.gz"), "rt", encoding="utf-8") as f:
        for linha in f:
            termo, dia, tipo, _, desenho = json.loads(linha)
            pols = geo.decodificar(desenho, 5)
            if perto(geo.limites(pols)):
                _termo.append((termo, dia, tipo, geo.area(pols)))
                for p in pols:
                    for q in fatiar(p):
                        _guarda(_emb, len(_termo) - 1, q)
    with gzip.open(os.path.join(pasta, "florestas.gz"), "rt", encoding="utf-8") as f:
        for linha in f:
            k, desenho = json.loads(linha)
            p = geo.decodificar(desenho, 5)[0]
            if perto(geo.limites([p])):
                _guarda(_flo, k, p)


def coberto(aneis, cx, ind, serve=None):
    """Quanto do imóvel cai nas peças do índice: {chave: [m², trechos mais largos]} e o m² sem contar duas vezes o que se repete.
    Mede em faixas de uns 12 m, também no imóvel de 50 km de altura: com faixas mais largas, um embargo pequeno passa entre duas delas.
    serve: só as peças com estas chaves."""
    pecas = {}
    for i in range(math.floor(cx[0] / LADO), math.floor(cx[2] / LADO) + 1):
        for j in range(math.floor(cx[1] / LADO), math.floor(cx[3] / LADO) + 1):
            for p in ind.get((i, j), ()):
                c = p[1]
                if c[0] < cx[2] and c[2] > cx[0] and c[1] < cx[3] and c[3] > cx[1] and (serve is None or serve(p[0])):
                    pecas[id(p)] = p
    if not pecas or cx[3] <= cx[1]:
        return {}, 0
    n = max(24, math.ceil((cx[3] - cx[1]) * 111000 / 12))
    passo = (cx[3] - cx[1]) / n
    imovel = linhas(aneis, cx[1], passo, n)
    por, total, trechos = {}, 0.0, [[] for _ in range(n)]
    largura = [0.0] * n
    for chave, c, p in pecas.values():
        m, largos = 0.0, []
        de, ate = max(0, math.floor((c[1] - cx[1]) / passo) - 1), min(n, math.ceil((c[3] - cx[1]) / passo) + 1)
        for k, d in enumerate(linhas(p, cx[1], passo, ate, de), de):
            u = imovel[k]
            if not d or not u:
                continue
            i = j = 0
            while i + 1 < len(u) and j + 1 < len(d):
                e, s = max(u[i], d[j]), min(u[i + 1], d[j + 1])
                if e < s:
                    kx, ky = largura[k] or _metros(cx[1] + (k + .5) * passo)
                    largura[k] = (kx, ky)
                    m += (s - e) * kx * ky * passo
                    trechos[k].append((e, s))
                    largos.append((s - e, e, cx[1] + (k + .5) * passo))
                if u[i + 1] < d[j + 1]:
                    i += 2
                else:
                    j += 2
        if m:
            x = por.setdefault(chave, [0, []])
            x[0] += m
            x[1] = sorted(x[1] + largos, reverse=True)[:12]
    for k, t in enumerate(trechos):
        if not t:
            continue
        t.sort()
        fim = -999.0
        soma = 0.0
        for e, s in t:
            if s > fim:
                soma += s - max(e, fim)
                fim = s
        if soma:
            total += soma * largura[k][0] * largura[k][1] * passo
    return por, total


def relevante(area_imovel):
    """O menor toque que conta: 1% do imóvel, nunca menos de 0,1 ha nem mais de 1 ha."""
    return max(MINIMO, min(10 * MINIMO, area_imovel / 100))


def entra(aneis, m2, area_imovel, area_dele, largos, cy):
    """A área cai mesmo dentro do imóvel, ou os dois mapas só não coincidem na linha da divisa?
    Conta se metade dela, ou metade do imóvel, está na sobreposição; se não, precisa passar do corte e entrar mais de 60 m, como na conta do INPE."""
    if m2 >= 100 and area_dele and m2 >= area_dele / 2 or m2 >= max(MINIMO, area_imovel / 2):
        return True
    if m2 < relevante(area_imovel):
        return False
    kx, ky = _metros(cy)
    for larg, e, y in largos:
        k = max(1, min(12, int(larg * kx / 40)))
        if _fundo(aneis, [(e + larg * (q + .5) / k, y) for q in range(k)], kx, ky):
            return True
    return False


def restringe(r):
    """[m² embargado, [[termo, data, tipo, m²], ...], m² em floresta pública sem destinação, quantos termos, m² de embargo e m² de floresta
    que só encostam na divisa, [[termo, data, tipo], ...] dos embargos sem desenho com o ponto dentro], ou None; e se algum embargo toca."""
    p = desenho_de(r)
    if not p or not (_emb or _flo or _pts):
        return None, False
    cx = geo.limites(p)
    if cx[0] < geo.BRASIL[0] or cx[1] < geo.BRASIL[1] or cx[2] > geo.BRASIL[2] or cx[3] > geo.BRASIL[3]:
        return None, False
    aneis = [a for q in p for a in q]
    cy = (cx[1] + cx[3]) / 2
    por, emb = coberto(aneis, cx, _emb)
    toca, todos = bool(por), por
    por = {k: v for k, (v, largos) in por.items() if entra(aneis, v, r[AREA], _termo[k][3], largos, cy)}
    glebas, flo = coberto(aneis, cx, _flo)
    dentro = entra(aneis, flo, r[AREA], 0, sorted((t for g in glebas.values() for t in g[1]), reverse=True)[:12], cy)
    beira = [0 if por else round(max((v for v, _ in todos.values()), default=0)), 0 if dentro else round(flo)]
    beira = [v if v >= MINIMO else 0 for v in beira]
    flo = round(flo) if dentro else 0
    # O ponto vale como aviso, e só no município que o termo declara: a coordenada pode ser a de onde o fiscal estava.
    pts = sorted((t for x, y, t in _pts.get(r[COD][3:10], ()) if cx[0] <= x <= cx[2] and cx[1] <= y <= cx[3] and geo.contem(p, x, y)), key=lambda t: (t[1] or "", t[0]), reverse=True)
    if not por and not flo and not any(beira) and not pts:
        return None, toca
    termos = sorted(([*_termo[k][:3], round(v)] for k, v in por.items()), key=lambda t: (t[2] != "d", -t[3], t[0]))
    return [round(emb) if por else 0, termos[:12], flo, len(termos)] + (beira if any(beira) or pts else []) + ([pts[:12]] if pts else []), toca


def _metros(y):
    """Metros por grau de longitude e de latitude, no elipsoide."""
    s = math.sin(math.radians(y))
    w = 1 - geo._E2 * s * s
    return math.radians(1) * geo._A / math.sqrt(w) * math.cos(math.radians(y)), math.radians(1) * geo._A * (1 - geo._E2) / w ** 1.5


def _fundo(aneis, pontos, kx, ky):
    """Algum destes pontos está a mais de 60 m da borda do imóvel?"""
    for x, y in pontos:
        perto = False
        for anel in aneis:
            xa, ya = (anel[0][0] - x) * kx, (anel[0][1] - y) * ky
            for xb, yb in anel[1:]:
                xb, yb = (xb - x) * kx, (yb - y) * ky
                if not (min(xa, xb) > FAIXA or max(xa, xb) < -FAIXA or min(ya, yb) > FAIXA or max(ya, yb) < -FAIXA):
                    dx, dy = xb - xa, yb - ya
                    d = dx * dx + dy * dy
                    t = 0 if not d else max(0, min(1, -(xa * dx + ya * dy) / d))
                    if (xa + t * dx) ** 2 + (ya + t * dy) ** 2 <= FAIXA * FAIXA:
                        perto = True
                        break
                xa, ya = xb, yb
            if perto:
                break
        if not perto:
            return True
    return False


def comum(imovel, cx, pol, cp):
    """Área em m² do desmatamento dentro do imóvel; 0 se só encosta na borda."""
    y0, y1 = max(cx[1], cp[1]), min(cx[3], cp[3])
    if y1 <= y0:
        return 0
    n = max(24, min(240, math.ceil((y1 - y0) * 111000 / 6)))
    passo = (y1 - y0) / n
    a, d = linhas(imovel, y0, passo, n), linhas(pol, y0, passo, n)
    soma, trechos = 0.0, []
    for k in range(n):
        u, v = a[k], d[k]
        if not u or not v:
            continue
        i = j = 0
        larg = 0.0
        while i + 1 < len(u) and j + 1 < len(v):
            e, s = max(u[i], v[j]), min(u[i + 1], v[j + 1])
            if e < s:
                larg += s - e
                trechos.append((s - e, e, y0 + (k + .5) * passo))
            if u[i + 1] < v[j + 1]:
                i += 2
            else:
                j += 2
        if larg:
            kx, ky = _metros(y0 + (k + .5) * passo)
            soma += larg * kx * ky * passo
    if soma < 1:
        return 0
    kx, ky = _metros((y0 + y1) / 2)
    trechos.sort(reverse=True)
    passa = max(1, len(trechos) // 40)
    for larg, e, y in trechos[:8] + trechos[8::passa]:
        m = max(1, min(12, int(larg * kx / 40)))
        if _fundo(imovel, [(e + larg * (q + .5) / m, y) for q in range(m)], kx, ky):
            return soma
    return 0


def imovel(r):
    """Desmatamento depois do marco dentro de um imóvel: {bioma: {ano: m²}}."""
    p = desenho_de(r)
    if not p:
        return {}
    cx, perto = geo.limites(p), set()       # contorno que se cruza também é medido, como faz o INPE
    if cx[0] < geo.BRASIL[0] or cx[1] < geo.BRASIL[1] or cx[2] > geo.BRASIL[2] or cx[3] > geo.BRASIL[3]:
        return {}
    for i in range(math.floor(cx[0] / CELULA), math.floor(cx[2] / CELULA) + 1):
        for j in range(math.floor(cx[1] / CELULA), math.floor(cx[3] / CELULA) + 1):
            perto.update(_ind.get((i, j), ()))
    if not perto:
        return {}
    aneis, soma = [a for q in p for a in q], {}
    for k in sorted(perto):
        ano, bioma, cp, pol = _pol[k]
        if cp[0] < cx[2] and cp[2] > cx[0] and cp[1] < cx[3] and cp[3] > cx[1]:
            m = comum(aneis, cx, pol, cp)
            if m:
                b = soma.setdefault(bioma, {})
                b[ano] = b.get(ano, 0) + m
    return {b: {a: round(v) for a, v in sorted(x.items())} for b, x in sorted(soma.items())}


def acima(soma):
    """O desmatamento passa do limite que faz o banco pedir documento, em algum bioma?"""
    return any(sum(a.values()) > LIMITE[ORDEM[b]] for b, a in soma.items())


def uma_vez(tema, medida, area):
    """O Sicar soma as áreas do mesmo tema: a terra que está num parque e numa área de proteção ao mesmo tempo entra duas vezes. Aqui ela conta uma.
    E nenhum tema cobre mais terra do que o imóvel tem: quando o número é maior, o Sicar mediu outro contorno, e vale a nossa conta."""
    return [*(u if u is not None and v > u + MINIMO else m if v > area + MINIMO else v for v, m, u in zip(tema, medida[0], medida[3])), *tema[3:]]


def cancelado(r, recompor, t, nome_de):
    """O cadastro foi cancelado, mas a terra continua lá, com o embargo e a derrubada dela. Mede o mesmo que nos outros e devolve a linha do imóvel,
    ou None se nada apareceu. As áreas protegidas são sempre as medidas aqui. O Sicar não publica os cruzamentos de quase nenhum cancelado: sem
    eles, os temas são três, e não cinco, e a ficha diz que o Sicar não informa o resto. As somas ficam em `cancelados`, fora das de quem vale."""
    c, s = r[COD], imovel(r)
    tema, medida, (rest, _) = _temas.get(c), protege(r) if _prot else None, restringe(r)
    if medida:
        tema = [*uma_vez([v if v >= 100 else 0 for v in medida[0]], medida, max(r[AREA] or 0, r[DESENHO] or 0)), *(tema or ())[3:]]
    prot = [[nome_de(k), v] for k, v in medida[1] if tema[SIGLAS.index(_area[k][0])] > 0] if medida else []
    lim, oficial = acima(s), sum(sum(a.values()) for a in da_lista(c, r[AREA]).values())
    for i, v in enumerate((True, bool(rest and rest[3]), bool(rest and len(rest) > 6 and not rest[3]), bool(lim or oficial), bool(tema and any(tema[:3])))):
        t["cancelados"][i + 1] += v
    linha = [tema if tema and any(tema) else 0, [[b, *[[a, v] for a, v in y.items()]] for b, y in s.items()] or 0, int(lim), oficial, rest or 0, prot or 0, recompor]
    while len(linha) > 4 and not linha[-1]:
        linha.pop()
    return linha if any(linha) else None


def municipio(tarefa):
    """Um arquivo por município, com todos os imóveis: quem não tem nada também aparece, para a resposta "nada consta" ter prova.
    Cada código entra só com o começo (`k` letras, o bastante para não se repetir no município): o arquivo fica pequeno.
    `ca` traz o que há nos cadastros cancelados, na mesma forma de `x`; `sem`, quem não tem desenho que sirva, e por isso não foi medido."""
    ibge, v1 = tarefa
    regs = sorted(ler_particoes(os.path.join(v1, "imoveis", ibge)).items())
    n = 10
    while len({c[11:11 + n] for c, _ in regs}) < len(regs):
        n += 2
    x, sit, cls = {}, [], []
    t = {"temas": [0] * len(TEMAS), "acima": [0] * 4, "acima_m2": [0] * 4, "situacao": 0, "conferencia": [0] * 4, "fora": [], "ha": [], "ex": {}, "verde": [],
         # imóveis: embargo do Ibama, dos quais por desmatamento, floresta; embargo nas duas fontes, só Ibama, só Sicar;
         # com todos os embargos de 2017 em diante, e quantos destes o Sicar também marca
         "restricoes": [0] * 8,
         # imóveis com um embargo que é só um ponto; e os que não têm nenhum embargo desenhado
         "pontos": [0, 0],
         # cadastros cancelados; destes, os que deu para medir, com embargo, só com um ponto de embargo, com derrubada acima do limite e em área protegida
         "cancelados": [0] * 6,
         # nossa medida contra a do Sicar, por tema: os dois acham, só o Sicar, só nós; e quantos valem pela nossa medida
         "prova": [[0] * 3 for _ in SIGLAS], "divergem": [], "nossa": 0, "alem": [0, 0, 0], "recompor": [0, 0], "onde": set()}
    # Quem entrou na base ou mudou de contorno depois da recarga dos cruzamentos do Sicar ainda não foi conferido por ele.
    ph = os.path.join(v1, "historico", ibge + ".json")
    hist = json.load(open(ph, encoding="utf-8")) if _depois and os.path.exists(ph) else []
    mexeu = {e[1] for e in hist if e[0] in _depois and e[2] in ("novo", "area", "desenho")}
    novos, onde, areas, ca, sem = [], {}, [], {}, []

    def nome_de(k):
        if k not in onde:
            onde[k] = len(areas)
            areas.append(_area[k][:3])
        return onde[k]
    for c, r in regs:
        q, tema, vale = classe(r[TIPO], r[MOD]), _temas.get(c), r[SIT] != "CA"
        alem, fresco, prot, recompor = 0, c in mexeu or bool(_carga) and max(r[ATU] or "", r[CRI] or "") >= _carga, [], _rec.get(c, 0)
        if recompor > (r[AREA] or 0):       # trechos de rio e de nascente se sobrepõem; e o Sicar traz alguns desenhos virados, do tamanho do planeta
            recompor = r[AREA] if r[AREA] and recompor <= 4 * r[AREA] else -1      # -1: a conta da fonte não serve, e a ficha não diz nem sim nem não
        medida = protege(r) if vale and _prot else None
        p = desenho_de(r) if vale else None
        if p:
            a, b, d, e = geo.limites(p)
            if geo.BRASIL[0] <= a and geo.BRASIL[1] <= b and d <= geo.BRASIL[2] and e <= geo.BRASIL[3] and max(d - a, e - b) < 4:
                t["onde"].update((i, j) for i in range(math.floor(a / ONDE), math.floor(d / ONDE) + 1) for j in range(math.floor(b / ONDE), math.floor(e / ONDE) + 1))
        if fresco:
            novos.append(c)
            if medida:                      # o Sicar mediu o contorno antigo, ou nem conhecia o imóvel: vale a nossa conta com o contorno de hoje
                tema = [*(v if v >= 100 else 0 for v in medida[0]), *(tema or (0,) * 5)[3:]]
                tema = tema if any(tema) else None
                t["nossa"] += 1
        elif medida:
            for i, v in enumerate(medida[0]):
                dele = tema[i] if tema else 0
                if max(v, dele) >= MINIMO:
                    k = 0 if min(v, dele) >= MINIMO / 2 else 1 if dele > v else 2
                    t["prova"][i][k] += 1
                    if k and len(t["divergem"]) < 20:
                        t["divergem"].append([c, SIGLAS[i], dele, v])
            for i in medida[2]:             # está no mapa oficial e o Sicar mostra zero: entra na resposta, com a origem à vista
                if not tema or tema[i] < 100:
                    tema = [*(tema or (0,) * 5)]
                    tema[i] = medida[0][i]
                    alem |= 1 << i
                    t["alem"][i] += 1
        if medida and tema:
            tema = uma_vez(tema, medida, max(r[AREA], r[DESENHO] or 0))
        if medida and medida[1]:
            prot += [[nome_de(k), v] for k, v in medida[1] if tema and tema[SIGLAS.index(_area[k][0])] > 0]
        if not mede(r):
            sem.append(c[11:11 + n])
        if not vale:
            t["cancelados"][0] += 1
            if mede(r) and (linha := cancelado(r, recompor, t, nome_de)):
                ca[c[11:11 + n]] = linha
        if recompor > 0 and vale:
            t["recompor"][0] += 1
            t["recompor"][1] += recompor
        s = imovel(r) if vale else {}
        rest, toca = restringe(r) if vale else (None, False)
        if rest and len(rest) > 6:
            t["pontos"][0] += 1
            t["pontos"][1] += not rest[3]
        if (_emb or _flo) and vale:
            ib, sic = bool(rest and rest[3]), bool(tema and tema[3] >= MINIMO)
            novo = ib and all((x[1] or "")[:4] >= "2017" for x in rest[1])
            for i, v in enumerate((ib, ib and any(x[2] == "d" for x in rest[1]), bool(rest and rest[2]), toca and sic, ib and not sic, sic and not toca, novo, novo and sic)):
                t["restricoes"][i] += v
        lim, lista = acima(s), da_lista(c, r[AREA])
        nosso, oficial = sum(sum(a.values()) for a in s.values()), sum(sum(a.values()) for a in lista.values())
        sit.append(str(LISTA_SIT.index(r[SIT])))
        cls.append(str(q))
        t["situacao"] += r[SIT] in ("CA", "SU")     # item 3: sem crédito enquanto o cadastro estiver cancelado ou suspenso
        if q == 0 and vale and r[TIPO] == "IRU" and (lim or oficial):    # a mesma população da lista do INPE, e os mesmos anos
            iguais = {b: sum(v for a, v in x.items() if a <= _ate.get(b, 0)) for b, x in lista.items()}
            deles = any(v > LIMITE[b] for b, v in iguais.items())
            k = 0 if lim and deles else 1 if deles else 2 if lim else 3
            t["conferencia"][k] += 1
            if k == 0:
                t["ha"].append([nosso, sum(iguais.values())])
            elif k < 3 and len(t["fora"]) < 20:
                t["fora"].append([c, nosso, sum(iguais.values())])
        if tema or s or oficial or rest or recompor:
            linha = [tema or 0, [[b, *[[a, v] for a, v in y.items()]] for b, y in s.items()] or 0, int(lim), oficial, rest or 0, prot or 0, recompor, alem]
            while len(linha) > 4 and not linha[-1]:
                linha.pop()
            x[c[11:11 + n]] = linha
        for i, v in enumerate(tema or ()):
            t["temas"][i] += v > 0
        tipo = "3" if r[SIT] in ("CA", "SU") else "ibama" if rest and rest[3] and rest[1][0][2] == "d" else "floresta" if rest and rest[2] >= 1e5 else f"t{max(range(5), key=lambda i: tema[i])}" if tema and max(tema) >= 1000 else f"d{q}" if lim or oficial else "nada"
        t["ex"].setdefault(tipo, c)
        if r[GEOM] and (rest and rest[3] or lim or oficial and vale):    # quem mais precisa do desenho da reserva e da APP: ver verde.py
            t["verde"].append((0 if rest and rest[3] else 1, c))
        if lim or oficial and vale:
            t["acima"][q] += 1
            t["acima_m2"][q] += max(nosso, oficial)
    t["sem_temas"] = len(novos)
    txt = json.dumps({"ibge": ibge, "k": n, **({"cego": _cego} if _cego is not None else {}), **({"novos": [c[11:11 + n] for c in novos]} if novos else {}), **({"areas": areas} if areas else {}), "ca": ca, **({"sem": sem} if sem else {}), "cod": "".join(c[11:11 + n] for c, _ in regs), "sit": "".join(sit), "porte": "".join(cls), "x": x},
                     ensure_ascii=False, separators=(",", ":")) + "\n"
    gravar(os.path.join(v1, "credito", ibge + ".json"), txt)
    return ibge, sha(txt), t


QUADRO = 0.25       # grau: um arquivo por pedaço do mapa, para a ficha mostrar onde o satélite viu a derrubada


def _manchas(tarefa):
    uf, ramo, preparo = tarefa
    q, n = {}, 0
    extra = os.path.join(ramo, "amazonia-extra.gz")
    for ano, dia, desenho, _ in _linhas_do_prodes(os.path.join(ramo, uf + ".gz"), extra if os.path.exists(extra) else None, uf):
        if not ano or ano < 2019 or (dia or f"{ano}-01-01") <= DEPOIS:
            continue
        cx, n = geo.limites(geo.decodificar(desenho, 5)), n + 1
        for i in range(math.floor(cx[0] / QUADRO), math.floor(cx[2] / QUADRO) + 1):
            for j in range(math.floor(cx[1] / QUADRO), math.floor(cx[3] / QUADRO) + 1):
                q.setdefault((i, j), []).append([ano, desenho])
    for (i, j), v in q.items():
        with open(os.path.join(preparo, f"{i}_{j}.{uf}"), "w", encoding="utf-8") as f:
            json.dump(v, f, separators=(",", ":"))
    return n


def manchas(ramo, destino, processos=None):
    """Os mesmos polígonos que entram na conta, em quadrados de 0,25 grau: destino/{i}_{j}.json.gz com [[ano, desenho], ...]."""
    ufs = sorted(f[:2] for f in os.listdir(ramo) if len(f) == 5 and f.endswith(".gz"))
    preparo = destino.rstrip("/") + ".preparo"
    for d in (preparo, destino):
        shutil.rmtree(d, ignore_errors=True)
        os.makedirs(d)
    with ProcessPoolExecutor(processos) as ex:
        n = sum(ex.map(_manchas, [(u, ramo, preparo) for u in ufs]))
    partes = {}
    for f in sorted(os.listdir(preparo)):
        partes.setdefault(f[:-3], []).append(f)
    for nome, fs in partes.items():
        v = [x for f in fs for x in json.load(open(os.path.join(preparo, f), encoding="utf-8"))]
        with open(os.path.join(destino, nome + ".json.gz"), "wb") as f:
            f.write(gzip.compress(json.dumps(v, separators=(",", ":")).encode(), 9, mtime=0))
    shutil.rmtree(preparo)
    gravar(os.path.join(destino, "fonte.json"), json.dumps({"depois_de": DEPOIS, "grau": QUADRO, "poligonos": n, "fontes":
           {f: hashlib.sha256(open(os.path.join(ramo, f), "rb").read()).hexdigest() for f in [u + ".gz" for u in ufs] + ["amazonia-extra.gz"] if os.path.exists(os.path.join(ramo, f))}}, separators=(",", ":")) + "\n")
    return n, len(partes)


def quadros_restricoes(pasta, destino):
    """Os desenhos dos embargos (com o termo e o dia) e das florestas, nos mesmos quadrados das manchas: destino/embargos e destino/florestas."""
    n = {}
    for nome, le in (("embargos", lambda x: (x[0], x[4], x[1])), ("florestas", lambda x: (0, x[1]))):
        q = {}
        with gzip.open(os.path.join(pasta, nome + ".gz"), "rt", encoding="utf-8") as f:
            for linha in f:
                registro = le(json.loads(linha))
                cx = geo.limites(geo.decodificar(registro[1], 5))
                for i in range(math.floor(cx[0] / QUADRO), math.floor(cx[2] / QUADRO) + 1):
                    for j in range(math.floor(cx[1] / QUADRO), math.floor(cx[3] / QUADRO) + 1):
                        q.setdefault((i, j), []).append(registro)
        d = os.path.join(destino, nome)
        shutil.rmtree(d, ignore_errors=True)
        os.makedirs(d)
        for (i, j), v in q.items():
            with open(os.path.join(d, f"{i}_{j}.json.gz"), "wb") as f:
                f.write(gzip.compress(json.dumps(v, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))
        n[nome] = len(q)
    shutil.copyfile(os.path.join(pasta, "restricoes.json"), os.path.join(destino, "embargos", "fonte.json"))
    return n


def exemplos(res, ordem):
    """Até dois imóveis de cada caso, de municípios diferentes, para quem quiser experimentar sem ter uma lista."""
    r, usados = {}, set()
    for i in ordem[len(ordem) // 3:] + ordem[:len(ordem) // 3]:
        for tipo, c in sorted(res[i][1]["ex"].items()):
            if len(r.setdefault(tipo, [])) < 2 and i not in usados:
                r[tipo].append(c)
                usados.add(i)
    return [c for t in sorted(r) for c in r[t]]


def cruzar(pasta, prodes, temas, lista, processos=None, extra=None, restricoes=None, protegidas=None, recompor=None):
    v1 = os.path.join(pasta, "v1")
    atual = json.load(open(os.path.join(v1, "atual.json"), encoding="utf-8"))
    man = json.load(open(os.path.join(v1, f"publicacoes/{atual['publicacao']:06d}.json"), encoding="utf-8"))
    dt, dia_temas = ler_temas(temas, man["uf"])
    dl, dia_lista = ler_lista(lista, man["uf"])
    shutil.rmtree(os.path.join(v1, "credito"), ignore_errors=True)
    ordem = [m["ibge"] for m in man["municipios"]]
    # Um município brasileiro não passa de 6 graus de ponta a ponta: folga para o imóvel que está longe do meio.
    xs, ys = [m["x"] for m in man["municipios"] if m["x"]], [m["y"] for m in man["municipios"] if m["y"]]
    caixa = (min(xs) - 6, min(ys) - 6, max(xs) + 6, max(ys) + 6) if xs else None
    pd = os.path.join(v1, "diario.txt")
    linhas = [json.loads(x) for x in open(pd, encoding="utf-8")] if os.path.exists(pd) else []
    depois = frozenset(x["publicacao"] for x in linhas if x["resultado"] == "publicada" and x["data"] > dia_temas)
    carga = dia_temas if tabela(temas)[0].get("carga") else ""          # no formato antigo só se sabia o dia da leitura
    rec = ler_recompor(recompor, man["uf"]) if recompor else None
    # Os mapas são abertos uma vez só, antes de dividir o trabalho: os processos nascem com eles na memória.
    abrir(prodes, extra, man["uf"], dt, dl, restricoes, caixa, depois, protegidas, carga, rec)
    with ProcessPoolExecutor(processos, mp_context=multiprocessing.get_context("fork")) as ex:
        res = {i: (h, t) for i, h, t in ex.map(municipio, [(i, v1) for i in sorted(ordem, key=lambda i: -next(m["n"] for m in man["municipios"] if m["ibge"] == i))])}
    soma = lambda c: [sum(v) for v in zip(*(res[i][1][c] for i in ordem))]
    digest = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()
    fr = json.load(open(os.path.join(restricoes, "restricoes.json"), encoding="utf-8")) if restricoes else None
    erro = sorted(abs(a - b) / b for i in ordem for a, b in res[i][1]["ha"])
    c = {"formato": 1, "uf": man["uf"], "publicacao": man["publicacao"], "data": man["data"], "raiz": man["raiz"], "temas": TEMAS, "biomas": ORDEM,
         "limites_m2": LIMITE, "prazos": PRAZOS, "depois_de": DEPOIS,
         "fontes": {"prodes": digest(prodes), "prodes_amazonia": digest(extra) if extra else None, "sicar": [dia_temas, digest(temas)], "lista_inpe": [dia_lista, digest(lista)],
                    **({"ibama": [fr["embargos"]["data"], fr["embargos"]["sha256"]], "florestas": [fr["florestas"]["versao"], fr["florestas"]["sha256"]]} if fr else {}),
                    **({"protegidas": digest(protegidas)} if protegidas else {}), **({"recompor": digest(recompor)} if recompor else {})},
         "total": {"situacao": sum(res[i][1]["situacao"] for i in ordem), "sem_temas": sum(res[i][1]["sem_temas"] for i in ordem), **{k: soma(k) for k in ("temas", "acima", "acima_m2")}, **({"restricoes": soma("restricoes"), "ibama_em": fr["embargos"]["data"]} if fr else {}), **({"pontos": soma("pontos"), "cego": _cego} if _cego is not None else {}), "cancelados": soma("cancelados"),
                   **({"medido": True, "nossa": sum(res[i][1]["nossa"] for i in ordem), "alem": soma("alem")} if protegidas else {}), **({"recompor": soma("recompor")} if recompor else {}), "carga": dia_temas},
         **({"prova_areas": {k: dict(zip(("iguais", "so_sicar", "so_nossocar"), [sum(res[i][1]["prova"][j][n] for i in ordem) for n in range(3)])) for j, k in enumerate(SIGLAS)},
             "divergem_areas": [x for i in ordem for x in res[i][1]["divergem"]][:200]} if protegidas else {}),
         "conferencia": {**dict(zip(("iguais", "so_inpe", "so_nossocar", "ano_que_falta"), soma("conferencia"))), "diferenca_mediana": round(erro[len(erro) // 2], 5) if erro else None},
         "divergencias": [x for i in ordem for x in res[i][1]["fora"]][:200],
         "exemplos": exemplos(res, ordem),
         "municipios": [[i, res[i][0], sum(res[i][1]["acima"])] for i in ordem]}
    # A Bahia tem sistema próprio, e o Sicar só calculou a APP de 0,02% dos imóveis de lá: onde não houve conta, a ficha não pode dizer "não".
    if recompor and c["total"]["recompor"][0] < man["total"] / 200:
        c["total"]["recompor_parcial"] = c["total"].pop("recompor")
    onde = {}
    for k, i in enumerate(ordem):
        for q in res[i][1]["onde"]:
            onde.setdefault(q, []).append(k)
    gravar(os.path.join(v1, "onde.json"), json.dumps({"raiz": man["raiz"], "passo": ONDE, "cel": [[x, y, *v] for (x, y), v in sorted(onde.items())]}, separators=(",", ":")) + "\n")
    gravar(os.path.join(v1, "verde.txt"), "".join(f"{k} {c}\n" for k, c in sorted(x for i in ordem for x in res[i][1]["verde"])))
    gravar(os.path.join(v1, "credito.json"), json.dumps(c, ensure_ascii=False, separators=(",", ":")) + "\n")
    novidades.gerar(v1, _emb, LADO, em_que_grupo(v1, bool(fr)))        # o diário do CAR, com os mesmos mapas ainda na memória
    return c


def em_que_grupo(v1, ibama):
    """Diz o grupo (empacotar.grupo) de um imóvel pelo arquivo do município, lido uma vez só. None se ele não está na base."""
    from .empacotar import grupo
    lidos = {}

    def f(ibge, cod):
        if ibge not in lidos:
            p = os.path.join(v1, "credito", ibge + ".json")
            m = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {"k": 10, "cod": "", "sit": "", "x": {}}
            lidos[ibge] = m["k"], {m["cod"][i * m["k"]:(i + 1) * m["k"]]: s for i, s in enumerate(m["sit"])}, m["x"]
        k, sit, x = lidos[ibge]
        c = cod[11:11 + k]
        return grupo(sit[c], x.get(c) or [0, 0, 0, 0], ibama) if c in sit else None
    return f
