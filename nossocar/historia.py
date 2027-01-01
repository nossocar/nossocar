"""A história dos cadastros: os envios que o Sicar guarda de antes do de hoje, copiados uma vez só, para ninguém mais precisar perguntar a ele.

Depois da cópia, a história cresce sozinha. Quando a leitura do dia traz um envio novo, a publicação do estado ainda tem o anterior na mão e o guarda
em trocas/NNNNNN.json.gz (ver nossocar/publicar.py). Aqui as trocas entram no acervo sem nenhum pedido ao Sicar.

O acervo tem um arquivo por estado, historia-UF.jsonl.gz, em ordem de código, com uma linha por imóvel: [código, [[dia, m², desenho], ...]]
e, para quem trocou de envio depois da cópia, o dia do envio que vale hoje.
Desenho vazio é o mesmo do envio de antes. Os desenhos têm 5 casas decimais (cerca de 1 m). Ao lado, historia-UF.json diz até onde a cópia foi."""
import gzip
import json
import os
import shutil
import time
from collections import Counter, deque

from . import geo
from .coletor import REGIOES
from .fonte import FonteIndisponivel

UFS = " ".join(REGIOES.values()).split()
PAGINA = 5000
POR_PEDACO = 40                # imóveis por arquivo do site
FOLEGO, LENTO = 12, 25         # se a média das últimas 12 páginas passa de 25 segundos, para: quem trabalha no Sicar vem primeiro
FOLGA = 0.002                  # enquanto copiamos, donos enviam cadastros: a conta final pode variar 0,2%
_json = lambda x: json.dumps(x, ensure_ascii=False, separators=(",", ":"))


def _ficha(pasta, nome, **nova):
    p = os.path.join(pasta, nome + ".json")
    if nova:
        with open(p + ".parte", "w", encoding="utf-8") as f:
            f.write(_json(nova) + "\n")
        os.replace(p + ".parte", p)
        return nova
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {}


def contar(leitor, camadas):
    """Quantos registros cada camada tem hoje: uma pergunta por camada, sem trazer nada. Serve para saber se cabe antes de copiar."""
    r = {"envios": {}, "declarado": {}}
    for uf in UFS:
        r["envios"][uf] = json.loads(leitor.pede(pedido="versoes", uf=uf, so_total=True))["total"]
    for c in camadas:
        r["declarado"][c] = json.loads(leitor.pede(pedido="declarado", camada=c, so_total=True))["total"]
    return r


def _copia(leitor, pasta, nome, pedido, escreve, fim, relogio, agora):
    """Lê uma camada do começo ao fim, em ordem de código, e continua de onde parou. Devolve (terminou, ficha)."""
    os.makedirs(pasta, exist_ok=True)
    arq, f, ritmo = os.path.join(pasta, nome + (".jsonl.gz" if "uf" in pedido else ".txt.gz")), _ficha(pasta, nome), deque(maxlen=FOLEGO)
    if f.get("fim"):
        return True, f
    if not f:
        f = {"de": agora(), "anunciado": None, "linhas": 0, "imoveis": 0, "bytes": 0, "apos": None, "fim": False}
        open(arq, "wb").close()
    with open(arq, "r+b") as s:            # o que passou da última ficha gravada ficou pela metade: fora
        s.truncate(f["bytes"])
    while True:
        if relogio() > fim:
            return False, f
        t, apos = relogio(), {"apos": f["apos"]} if f["apos"] else {}
        j = json.loads(leitor.pede(**pedido, **apos))
        if f["anunciado"] is None:
            f["anunciado"] = j["total"]
        if j["itens"]:
            if f["apos"] and j["ultimo"] <= f["apos"]:
                raise FonteIndisponivel(f"{nome}: a paginação não avançou")
            with open(arq, "ab") as s:
                s.write(gzip.compress("".join(escreve(x) + "\n" for x in j["itens"]).encode(), 9, mtime=0))
            f.update(linhas=f["linhas"] + j["n"], imoveis=f["imoveis"] + len(j["itens"]), bytes=os.path.getsize(arq), apos=j["ultimo"])
        if not j["cheia"]:
            if abs(f["linhas"] - f["anunciado"]) > max(20, FOLGA * f["anunciado"]):
                raise FonteIndisponivel(f"{nome}: vieram {f['linhas']} linhas de {f['anunciado']} anunciadas")
            return True, _ficha(pasta, nome, **{**f, "fim": True, "ate": agora()})
        _ficha(pasta, nome, **f)
        ritmo.append(relogio() - t)
        if len(ritmo) == FOLEGO and sum(ritmo) > LENTO * FOLEGO:
            return False, {**f, "lento": True}


def copiar(leitor, pasta, uf, minutos=60, n=PAGINA, relogio=time.monotonic, agora=None):
    from .mudancas import agora as agora_
    return _copia(leitor, pasta, "historia-" + uf, {"pedido": "versoes", "uf": uf, "n": n}, _json, relogio() + minutos * 60, relogio, agora or agora_)


def copiar_declarado(leitor, pasta, camada, minutos=60, relogio=time.monotonic, agora=None):
    from .mudancas import agora as agora_
    return _copia(leitor, pasta, "declarado-" + camada, {"pedido": "declarado", "camada": camada}, str, relogio() + minutos * 60, relogio, agora or agora_)


def trocas(antes, regs, mexidos, enviado, hoje):
    """Os envios que deixaram de valer hoje: [código, criado, atualizado, m², desenho, dia do envio novo]. `mexidos` são os códigos em que o contorno
    mudou (ver nossocar/diferencas.py); nos outros, o dono enviou de novo o mesmo desenho, e isso também é história. `enviado` é a data que a fonte
    deu hoje: a coluna "criado" guarda a do primeiro envio que vimos (ver lembrar_data em nossocar/publicar.py)."""
    from .modelo import AREA, ATU, CRI, GEOM
    r = []
    for c in sorted(set(antes) & set(regs)):
        a, e = antes[c], enviado.get(c) or ""
        if a[GEOM] and (c in mexidos or e > max(a[CRI] or "", a[ATU] or "")):
            r.append([c, a[CRI], a[ATU], a[AREA], geo.codificar(geo.decodificar(a[GEOM]), 5), e if e > (a[CRI] or "") else hoje])
    return r


def _juntar(linha, troca):
    """Põe um envio trocado no fim da história de um imóvel: linha é [código, envios, dia do envio de hoje, se já o vimos trocar]."""
    v, (_, criado, atualizado, m2, desenho, novo) = linha[1], troca
    dia = linha[2] if len(linha) > 2 else criado if criado and (not v or criado > v[-1][0]) else None
    if not dia and not any(x[0] == criado and x[1] == m2 for x in v):      # a data "criado" é de um envio mais velho: a mais perto que temos é a da atualização
        dia = max(atualizado or "", v[-1][0] if v else "")
    if dia and not any(x[0] == dia and x[1] == m2 for x in v):             # o que a cópia do Sicar já trouxe não entra de novo
        v.append([dia, m2, "" if desenho == next((x[2] for x in reversed(v) if x[2]), None) else desenho])
    linha[2:] = [novo]


def crescer(pasta, uf, arquivos):
    """Junta ao acervo as trocas das publicações que ele ainda não tem. `arquivos` é {número da publicação: caminho}. Devolve quantos imóveis mudaram."""
    f = _ficha(pasta, "historia-" + uf)
    novas = sorted(n for n in arquivos if n > f.get("trocas", 0)) if f.get("fim") else []
    por = {}
    for n in novas:
        for x in json.loads(gzip.open(arquivos[n]).read()):
            por.setdefault(x[0], []).append(x)
    if not novas:
        return 0
    p, fila, k = os.path.join(pasta, f"historia-{uf}.jsonl.gz"), sorted(por), 0
    with gzip.open(p, "rt", encoding="utf-8") as e, open(p + ".parte", "wb") as b, gzip.GzipFile(fileobj=b, mode="wb", compresslevel=6, mtime=0) as s:
        def grava(linha):
            for x in por[linha[0]]:
                _juntar(linha, x)
            s.write((_json(linha) + "\n").encode())
        for linha in e:                        # os dois lados estão em ordem de código
            c = linha[2:45]
            while k < len(fila) and fila[k] < c:
                grava([fila[k], []])
                k += 1
            if k < len(fila) and fila[k] == c:
                grava(json.loads(linha))
                k += 1
            else:
                s.write(linha.encode())
        for c in fila[k:]:
            grava([c, []])
    os.replace(p + ".parte", p)
    _ficha(pasta, "historia-" + uf, **{**f, "trocas": novas[-1], "bytes": os.path.getsize(p)})
    return len(por)


def montar(pasta, destino, ufs=UFS):
    """O site da história: UF/IBGE-H.json.gz, em pedaços de uns 40 imóveis, e UF/indice.json. Devolve o tamanho em bytes."""
    shutil.rmtree(destino, ignore_errors=True)
    os.makedirs(destino)
    total, situacao = 0, {}
    for uf in ufs:
        f, p = _ficha(pasta, "historia-" + uf), os.path.join(pasta, f"historia-{uf}.jsonl.gz")
        if not f.get("fim"):
            continue
        with gzip.open(p, "rt", encoding="utf-8") as e:
            por = Counter(x[5:12] for x in e)
        b = os.path.join(destino, uf.lower())
        os.makedirs(b)
        nivel = {i: 0 if n <= POR_PEDACO else 1 if n <= POR_PEDACO * 16 else 2 if n <= POR_PEDACO * 256 else 3 for i, n in por.items()}
        chave, l, n = None, [], 0

        def solta():
            z = gzip.compress(("[" + ",\n".join(l) + "]").encode(), 9, mtime=0)
            with open(os.path.join(b, f"{chave[0]}-{chave[1]}.json.gz"), "wb") as s:
                s.write(z)
            return len(z)
        with gzip.open(p, "rt", encoding="utf-8") as e:      # já vem em ordem de código: cada pedaço é um trecho seguido do arquivo
            for x in e:
                i = x[5:12]
                k = (i, x[13:13 + nivel[i]])
                if k != chave and l:
                    total += solta()
                    l = []
                chave = k
                l.append(x.rstrip("\n"))
                n += 1
        if l:
            total += solta()
        situacao[uf] = {"imoveis": n, "copiado": f["ate"], "trocas": f.get("trocas", 0)}
        with open(os.path.join(b, "indice.json"), "w") as s:
            s.write(_json({**situacao[uf], "nivel": nivel}))
    with open(os.path.join(destino, "situacao.json"), "w", encoding="utf-8") as s:
        s.write(_json({"ufs": situacao, "bytes": total}))
    open(os.path.join(destino, ".nojekyll"), "w").close()
    return total
