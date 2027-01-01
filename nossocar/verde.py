"""O acervo da reserva legal e das APP: a cada noite, pergunta à Consulta Pública mais alguns milhares de imóveis e guarda os desenhos.

Começa por quem tem embargo do Ibama, segue por quem teve vegetação derrubada depois de julho de 2019 e, com a fila vazia, refaz as cópias de antes
da última recarga do Sicar. Quem faz a pergunta é a função verde/ em São Paulo, uma por vez e com pausa. Roda no repositório dados-ambientais.

O acervo tem um arquivo por estado, verde-UF.jsonl.gz, com uma linha por imóvel: [código, recarga do Sicar, dia da versão, [[camada, m², desenho], ...]].
O site recebe os mesmos dados em pedaços pequenos: UF/IBGE-H.json.gz, onde H são os primeiros dígitos do código (nenhum, um ou dois)."""
import gzip
import json
import os
import shutil
import time
import urllib.error
import urllib.request
from collections import Counter, deque

from .coletor import REGIOES
from .fonte import FonteIndisponivel
from .mudancas import FonteRecusou

LOTE, POR_PEDACO = 60, 40
FOLEGO, LENTO = 12, 10  # se a média dos últimos 12 lotes passa de 10 segundos (o normal é 2), para até a noite seguinte
CHEIO = 900e6           # a hospedagem gratuita aceita 1 GB por site: antes disso, o acervo para de crescer e avisa
UFS = " ".join(REGIOES.values()).split()
# As camadas da Consulta Pública, com os mesmos nomes de verde/verde.mjs.
CAMADAS = ("arl_averbada arl_aprovada_nao_averbada arl_proposta app_rio_ate_10 app_rio_10_a_50 app_rio_50_a_200 app_rio_200_a_600 app_rio_acima_600 app_nascente_olho_dagua "
           "app_lago_natural app_vereda app_banhado app_manguezal app_restinga app_reservatorio_artificial_decorrente_barramento app_reservatorio_geracao_energia_ate_24_08_2001 "
           "app_area_topo_morro app_area_declividade_maior_45 app_area_altitude_superior_1800 app_borda_chapada").split()


def _baixa(url):
    for t in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "NossoCAR"}), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
        except OSError:
            pass
        time.sleep(3 * 2 ** t)
    raise FonteIndisponivel(url)


def fila(dados, ufs=UFS):
    """[(prioridade, código), ...] publicado por cada região ao conferir o crédito. Estado sem a lista fica para a próxima noite."""
    r = {}
    for reg, us in REGIOES.items():
        for uf in us.split():
            if uf in ufs:
                b = _baixa(f"{dados}/dados-{reg}/{uf.lower()}/verde.txt.gz")
                r[uf] = [(int(p), c) for p, c in (x.split() for x in gzip.decompress(b).decode().splitlines())] if b else []
    return r


def abrir(pasta, uf):
    """{código: linha}. A linha fica como texto: são centenas de milhares, e quase nenhuma muda numa noite."""
    p = os.path.join(pasta, f"verde-{uf}.jsonl.gz")
    if not os.path.exists(p):
        return {}
    with gzip.open(p, "rt", encoding="utf-8") as f:
        return {x[2:45]: x.rstrip("\n") for x in f}


def gravar(pasta, uf, d):
    p = os.path.join(pasta, f"verde-{uf}.jsonl.gz")
    with open(p + ".parte", "wb") as b, gzip.GzipFile(fileobj=b, mode="wb", compresslevel=6, mtime=0) as f:
        for c in sorted(d):
            f.write(d[c].encode() + b"\n")
    os.replace(p + ".parte", p)


def _carga(linha):
    return linha[48:58]          # ["CÓDIGO","AAAA-MM-DD",...


def ordem(filas, acervos, carga="", vez=0):
    """O que perguntar hoje, em lotes de um estado só. Dentro de cada prioridade os estados se revezam, e a cada noite começa um diferente."""
    grupos = ({}, {}, {})
    for uf, l in filas.items():
        tem = acervos[uf]
        for p, c in l:
            if c not in tem:
                grupos[min(p, 1)].setdefault(uf, []).append(c)
            elif carga and _carga(tem[c]) < carga:
                grupos[2].setdefault(uf, []).append(c)
    for i, g in enumerate(grupos):
        ufs = sorted(g)
        ufs = ufs[vez % max(1, len(ufs)):] + ufs[:vez % max(1, len(ufs))]
        lotes = {u: [g[u][k:k + LOTE] for k in range(0, len(g[u]), LOTE)] for u in ufs}
        for k in range(max(map(len, lotes.values()), default=0)):
            yield from ((i, u, lotes[u][k]) for u in ufs if k < len(lotes[u]))


def _pede(leitor, codigos):
    """Um lote que não passa é dividido até achar o imóvel difícil, que fica para outra noite."""
    try:
        j = json.loads(leitor.pede(codigos=codigos))
        return j["carga"], j["imoveis"], []
    except FonteRecusou:
        raise
    except (FonteIndisponivel, ValueError, KeyError):
        if len(codigos) == 1:
            return None, {}, codigos
        m = len(codigos) // 2
        (a, x, f), (b, y, g) = _pede(leitor, codigos[:m]), _pede(leitor, codigos[m:])
        return a or b, {**x, **y}, f + g


def rodada(leitor, dados, pasta, minutos=50, megas=35, avisa=print, relogio=time.monotonic, vez=None):
    """Uma pergunta por vez, sempre. Se o Sicar começa a demorar, a noite acaba ali: quem trabalha nele vem primeiro."""
    os.makedirs(pasta, exist_ok=True)
    fim, filas = relogio() + minutos * 60, fila(dados)
    acervos = {uf: abrir(pasta, uf) for uf in filas}
    carga = max((_carga(x) for d in acervos.values() for x in d.values()), default="")
    novos, dificeis, seguidos, parou, mexeu = Counter(), [], 0, "a fila acabou", set()
    ritmo = deque(maxlen=FOLEGO)       # quanto demoraram os últimos lotes
    ja = sum(os.path.getsize(os.path.join(pasta, x)) for x in os.listdir(pasta) if x.startswith("verde-"))
    for grupo, uf, cods in ordem(filas, acervos, carga, int(time.time() // 86400) if vez is None else vez):
        if relogio() > fim or leitor.bytes > megas * 1e6:
            parou = "acabou o tempo da noite" if relogio() > fim else "acabou o limite da noite"
            break
        if grupo < 2 and ja + leitor.bytes > CHEIO:
            parou = "o acervo chegou ao tamanho máximo do site"
            break
        t = relogio()
        try:
            c, x, f = _pede(leitor, cods)
        except FonteRecusou as e:
            parou = f"pediram para parar: {e}"
            break
        dificeis += f
        ritmo.append(relogio() - t)
        seguidos = seguidos + 1 if not x else 0
        if seguidos == 3:
            parou = "três lotes seguidos sem resposta"
            break
        for cod, v in x.items():
            acervos[uf][cod] = json.dumps([cod, c or time.strftime("%Y-%m-%d"), v["em"], v["c"]], ensure_ascii=False, separators=(",", ":"))
        novos[grupo] += len(x)
        mexeu.add(uf)
        if len(ritmo) == FOLEGO and sum(ritmo) > LENTO * FOLEGO:
            parou = "o Sicar estava lento"
            break
    for uf in sorted(mexeu):
        gravar(pasta, uf, acervos[uf])
    r = {"em": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "novos": [novos[k] for k in range(3)], "pedidos": leitor.pedidos, "bytes": leitor.bytes, "dificeis": dificeis[:50], "parou": parou, "mexeu": sorted(mexeu),
         "acervo": sum(map(len, acervos.values())), "fila": sum(len(l) for l in filas.values()), "ufs": {uf: [sum(c in acervos[uf] for _, c in l), len(l)] for uf, l in filas.items()}}
    avisa(json.dumps(r, ensure_ascii=False))
    return r


def montar(pasta, destino, situacao=None):
    """O site do acervo. Devolve o tamanho em bytes."""
    shutil.rmtree(destino, ignore_errors=True)
    os.makedirs(destino)
    total = 0
    for uf in UFS:
        d = abrir(pasta, uf)
        if not d:
            continue
        b = os.path.join(destino, uf.lower())
        os.makedirs(b)
        por, nivel = Counter(c[3:10] for c in d), {}
        pedacos = {}
        for c in sorted(d):
            i = c[3:10]
            n = nivel.setdefault(i, 0 if por[i] <= POR_PEDACO else 1 if por[i] <= POR_PEDACO * 16 else 2)
            pedacos.setdefault((i, c[11:11 + n]), []).append(d[c])
        for (i, h), l in pedacos.items():
            z = gzip.compress(("[" + ",\n".join(l) + "]").encode(), 9, mtime=0)
            total += len(z)
            with open(os.path.join(b, f"{i}-{h}.json.gz"), "wb") as f:
                f.write(z)
        with open(os.path.join(b, "indice.json"), "w") as f:
            json.dump(nivel, f, separators=(",", ":"))
    with open(os.path.join(destino, "situacao.json"), "w", encoding="utf-8") as f:
        json.dump({**(situacao or {}), "site_bytes": total}, f, ensure_ascii=False, separators=(",", ":"))
    open(os.path.join(destino, ".nojekyll"), "w").close()
    return total
