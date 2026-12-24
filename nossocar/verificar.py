"""Auditoria independente: recalcula tudo a partir dos arquivos publicados, por pasta ou por endereço."""
import base64
import gzip
import json
import os
import random
import re
import time
import urllib.request
import zlib

from . import carimbo, merkle, selo
from .modelo import canonico, sha
from .pipeline import ZERO
from .publicar import folha_municipio, particao, raiz_municipio, raiz_particao


def baixar(url, vezes=4, espera=3):
    """Um tropeço da rede não é adulteração: tenta de novo antes de dizer que falta. Só o 404 é resposta definitiva."""
    for n in range(vezes):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return r.read()
        except OSError as e:
            if getattr(e, "code", None) == 404 or n == vezes - 1:
                raise
            time.sleep(espera * (n + 1))


def leitor(origem):
    """Lê uma publicação de uma pasta ou de um endereço, solta (v1/) ou em pacotes por município (sites das regiões)."""
    if origem.startswith("http"):
        def cru(p):
            return baixar(origem.rstrip("/") + "/" + p)
    else:
        def cru(p):
            with open(os.path.join(origem, p), "rb") as f:
                return f.read()
    try:
        cru("lotes.json")
    except OSError:
        ler = lambda p: cru("v1/" + p)
        ler.pacotes = False
        return ler
    ordem, guardado = {}, {}

    def ler(p):
        if p.startswith("credito/"):
            i = [m[0] for m in json.loads(cru("credito.json"))["municipios"]].index(p[8:15])
            return gzip.decompress(cru(f"c/{i}.json.gz"))
        ibge = p.split("/")[1][:7] if re.match(r"(imoveis|municipios|mapas|historico|contornos|cruzamentos)/\d{7}", p) else None
        if not ibge:
            return gzip.decompress(cru(p + ".gz")) if p.endswith("-arquivos.json") else cru(p)
        if not ordem:
            n = json.loads(cru("atual.json"))["publicacao"]
            ordem.update({m["ibge"]: i for i, m in enumerate(json.loads(cru(f"publicacoes/{n:06d}.json"))["municipios"])})
        if ibge not in ordem:
            raise FileNotFoundError(p)
        if ibge not in guardado:
            guardado.clear()                        # um município por vez na memória
            guardado[ibge] = _abre(gzip.decompress(cru(f"d/{ordem[ibge]}.json.gz")))
        if p not in guardado[ibge]:
            raise FileNotFoundError(p)
        return guardado[ibge][p]
    ler.pacotes = True
    return ler


def _abre(b):
    """Separa os arquivos de um pacote sem mudar nenhum byte deles."""
    r = {}
    for parte in re.split(rb',\n(?="(?:imoveis|municipios|mapas|historico|contornos|cruzamentos)/)', b[2:-3]):
        nome, conteudo = parte.split(b":", 1)
        r[json.loads(nome)] = conteudo + b"\n"
    return r


def verificar(origem, amostra=None):
    """Devolve (erros, resumo). amostra=N confere só N municípios sorteados (para sites grandes)."""
    ler, erros = leitor(origem), []
    atual = json.loads(ler("atual.json"))
    linhas = ler("diario.txt").decode().splitlines()
    ant, ultimo = ZERO, None
    for i, l in enumerate(linhas):
        e = json.loads(l)
        if e["anterior"] != ant or e["seq"] != i + 1:
            erros.append(f"diário: a linha {i + 1} não continua a anterior")
        ant = sha(l)
        if e["resultado"] == "publicada":
            ultimo = e
            if ler.pacotes and e["publicacao"] != atual["publicacao"]:
                continue            # o site da região só mostra a mais nova; as anteriores ficam na base completa
            if sha(ler(f"publicacoes/{e['publicacao']:06d}.json")) != e["manifesto"]:
                erros.append(f"publicação {e['publicacao']}: o manifesto foi alterado")
    for n, quando in atual.get("carimbos", []):
        try:
            if carimbo.ler(ler(f"carimbos/{n:06d}.tsr"), sha(linhas[n - 1])) != quando:
                erros.append(f"carimbo {n}: não é desta linha do diário")
        except (OSError, IndexError) as e:
            erros.append(f"carimbo {n}: ausente ({e})")
    if ant != atual["diario"]:
        erros.append("atual.json não aponta para o fim do diário")
    try:
        selos = ler("selos.txt").decode().splitlines()
    except OSError:
        selos = []              # publicações de antes do selo
    erros += selo.conferir(selos, lambda n: ler(f"selos/{n:06d}.tsr"))
    if not ultimo or ultimo["manifesto"] != atual["manifesto"]:
        erros.append("atual.json não aponta para a última publicação")
    man = json.loads(ler(f"publicacoes/{atual['publicacao']:06d}.json"))
    lista = ler(f"publicacoes/{atual['publicacao']:06d}-arquivos.json")
    if sha(lista) != man["arquivos"]["lista"]:
        erros.append("a lista de arquivos foi alterada")
    if merkle.raiz([folha_municipio(m["ibge"], m["raiz"]) for m in man["municipios"]]).hex() != man["raiz"]:
        erros.append("a raiz da publicação não confere")
    muns = man["municipios"]
    if amostra and amostra < len(muns):
        muns = random.sample(muns, amostra)
    escolhidos = {m["ibge"] for m in muns}
    n_arq = n_reg = 0
    dono = lambda p: p.split("/")[1][:7] if "/" in p else ""

    def registros(m):
        nonlocal n_reg
        raizes = []
        for i in range(json.loads(ler(f"municipios/{m['ibge']}.json"))["particoes"]):
            regs = json.loads(ler(f"imoveis/{m['ibge']}/{i:03x}.json"))
            n_reg += len(regs)
            raizes.append(raiz_particao(regs))
        if raiz_municipio(raizes).hex() != m["raiz"]:
            erros.append(f"{m['nome']}: os registros não batem com a raiz publicada")

    vez, falta = None, {m["ibge"]: m for m in muns}         # um município inteiro por vez: baixa cada pacote uma só vez
    for p, (h, tam) in sorted(json.loads(lista).items(), key=lambda x: (dono(x[0]), x[0])):
        if amostra and "/" in p and p.split("/")[0] != "mudancas" and p.split("/")[1][:7] not in escolhidos:
            continue
        if dono(p) != vez:
            if vez in falta:
                registros(falta.pop(vez))
            vez = dono(p)
        n_arq += 1
        try:
            b = ler(p)
        except OSError as e:
            erros.append(f"{p}: {e}")
            continue
        if len(b) != tam or sha(b) != h:
            erros.append(f"{p}: conteúdo diferente do publicado")
    for m in falta.values():
        registros(m)
    try:
        c = json.loads(ler("credito.json"))
    except OSError:
        c = None
    s = json.loads(selos[-1]) if selos else None
    if c and s and c["raiz"] == man["raiz"] and s["publicacao"] == atual["publicacao"] and (s["raiz"], s["credito"]) != (man["raiz"], selo.raiz_credito(c)):
        erros.append("o último selo não é do que está publicado")
    if c and c["raiz"] == man["raiz"]:          # o cruzamento com o crédito rural, se foi feito sobre esta publicação
        for i, h, _ in c["municipios"]:
            if i in escolhidos and sha(ler(f"credito/{i}.json")) != h:
                erros.append(f"credito/{i}.json: conteúdo diferente do publicado")
    return erros, {"execucoes": len(linhas), "publicacao": atual["publicacao"], "ultima_execucao": atual["ultima_execucao"],
                   "arquivos": n_arq, "registros": n_reg}


def abrir_comprovante(caminho):
    """A prova que vai dentro do comprovante (.html), do relatório (.pdf, como anexo) ou do arquivo .json."""
    b = open(caminho, "rb").read()
    if b.startswith(b"%PDF"):
        m = re.search(rb"/NossoCAR/Comprovante[^>]*?/Length (\d+)>>\r?\nstream\r?\n", b)
        if not m:
            raise SystemExit("Este PDF não é um relatório do NossoCAR.")
        return json.loads(zlib.decompress(b[m.end():m.end() + int(m[1])]))
    t = b.decode("utf-8")
    return json.loads(t if t.lstrip().startswith("{") else re.search(r'<script type="application/json" id="comprovante">(.*?)</script>', t, re.S)[1])


def comprovante_ok(c):
    """Confere um comprovante guardado do site, sem internet e sem confiar no site. O de formato 2 traz também o selo e a conferência do município."""
    if c.get("formato") == "nossocar/comprovante/2" and not _selo_ok(c):
        return False
    h = merkle.aplicar(merkle.folha(canonico(c["registro"])), c["no_municipio"])
    h = merkle.aplicar(folha_municipio(c["registro"][0][3:10], h.hex()), c["na_publicacao"])
    return h.hex() == c["raiz"]


def _selo_ok(c):
    """O registro, a conferência com as listas públicas e a hora são os que o selo cobre."""
    s = json.loads(c["selo"]["linha"])
    texto = gzip.decompress(base64.b64decode(c["credito"]["arquivo"])).decode()
    h = merkle.aplicar(folha_municipio(c["registro"][0][3:10], sha(texto)), c["credito"]["caminho"]).hex()
    hora = c["selo"]["tsr"] is None or carimbo.ler(base64.b64decode(c["selo"]["tsr"]), sha(c["selo"]["linha"])) == c["selo"]["quando"] != None
    return s["raiz"] == c["raiz"] and s["credito"] == h and hora


def ausencia_ok(c):
    """Confere que um código não estava na publicação: o único bloco onde caberia é autêntico e não o contém.

    A quantidade de blocos do município entra na conta pelo tamanho do caminho e pela posição de cada registro."""
    regs, n = c["bloco"], c["particoes"]
    p = particao(c["codigo"], n)
    if any(r[0] == c["codigo"] or particao(r[0], n) != p or r[0][3:10] != c["codigo"][3:10] for r in regs):
        return False
    lados = []                      # o caminho de provas tem de ser o da posição p entre n blocos
    i, m = p, n
    while m > 1:
        if (i ^ 1) < m:
            lados.append("e" if i & 1 else "d")
        i, m = i // 2, (m + 1) // 2
    if [x[0] for x in c["no_municipio"]] != lados:
        return False
    h = merkle.aplicar(raiz_particao(regs), c["no_municipio"])
    return merkle.aplicar(folha_municipio(c["codigo"][3:10], h.hex()), c["na_publicacao"]).hex() == c["raiz"]
