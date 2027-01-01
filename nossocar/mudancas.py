"""Mantém a nossa cópia igual à do Sicar lendo só o que mudou.

Todo dia: os imóveis com data de atualização a partir da última leitura (nos estados que não informam essa data, a de criação).
Toda semana, o repasso: a lista do estado inteiro, sem desenhos, comparada imóvel por imóvel com a nossa cópia. Pega o que a data não avisa:
situação trocada, imóvel que saiu da base. Cada leitura vira um arquivo com as respostas como vieram, a impressão digital de cada uma e a ficha.

Quem fala com o Sicar é o leitor (pasta leitor/), em São Paulo. A rotina do GitHub prova quem é com a assinatura do próprio GitHub.
"""
import base64
import bisect
import collections
import gzip
import hashlib
import json
import math
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

from .fonte import FonteIndisponivel, FonteLeitura
from .modelo import sha

FORMATO = "nossocar/mudancas/1"
CAMPOS = ("cod_imovel", "status_imovel", "condicao", "tipo_imovel", "area", "m_fiscal", "dat_criacao")
NOMES = dict(zip(CAMPOS, ("codigo", "situacao", "condicao", "tipo", "area", "modulos", "criacao")))
JANELA = 10600          # quantos imóveis nossos vão junto com cada página de 10 mil: sobra para os que entraram ou saíram
LOTE = 200              # códigos por pedido de desenho
PAGINA_DIA = 1000


class FonteRecusou(FonteIndisponivel):
    """O Sicar ou o leitor pediu para parar: a rodada inteira termina aqui."""


class SicarEmManutencao(FonteRecusou):
    """O governo tirou o Sicar do ar, com aviso. Não é falha nossa nem recusa: a próxima rodada tenta de novo."""
    def __init__(self, ate):
        super().__init__("o Sicar está em manutenção" + (f", com volta prevista para {ate}" if ate else ""))
        self.ate = ate


def agora():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def dia_brasilia(instante):
    return (datetime.strptime(instante, "%Y-%m-%dT%H:%M:%SZ") - timedelta(hours=3)).strftime("%Y-%m-%d")


def resumo(p):
    """Seis bytes que resumem o que o Sicar informa de um imóvel, sem o desenho. Igual em leitor/leitor.ts."""
    n = lambda v: "" if v is None else str(math.floor(v * 10000 + 0.5))
    v = [p.get("cod_imovel"), p.get("status_imovel"), p.get("condicao"), p.get("tipo_imovel"), n(p.get("area")), n(p.get("m_fiscal")), p.get("dat_criacao")]
    return hashlib.sha256("|".join("" if x is None else x for x in v).encode()).digest()[:6]


def assinatura_do_github(audiencia="nossocar-leitor"):
    """Bilhete de poucos minutos, assinado pelo GitHub, que diz qual repositório está rodando. Nenhuma senha é guardada."""
    guarda = {"t": 0, "v": None}

    def pega():
        if time.time() - guarda["t"] > 180:
            req = urllib.request.Request(os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=" + audiencia,
                                         headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
            with urllib.request.urlopen(req, timeout=30) as r:
                guarda.update(t=time.time(), v=json.load(r)["value"])
        return guarda["v"]
    return pega


class Leitor:
    def __init__(self, url, bilhete, pausa=1.5, tentativas=4, espera=10):
        self.url, self.bilhete, self.pausa, self.tentativas, self.espera = url, bilhete, pausa, tentativas, espera
        self.pedidos = self.bytes = 0

    def pede(self, **q):
        """Devolve o corpo da resposta, já sem compressão."""
        erro = None
        for t in range(self.tentativas):
            if self.pedidos:
                time.sleep(self.pausa if not t else self.espera * 2 ** (t - 1))
            self.pedidos += 1
            req = urllib.request.Request(self.url, json.dumps(q).encode(), {"Authorization": "Bearer " + self.bilhete(), "Content-Type": "application/json",
                                                                               "x-region": "sa-east-1"})      # sem isto, a função rodaria perto do GitHub, fora do país
            try:
                with urllib.request.urlopen(req, timeout=180) as r:
                    b = r.read()
                    self.bytes += len(b)
                    return gzip.decompress(b) if r.headers.get("x-comprimido") == "gzip" else b
            except urllib.error.HTTPError as e:
                texto = e.read(500).decode("utf-8", "replace")
                if e.code == 503 and '"manutencao":{' in texto:
                    raise SicarEmManutencao((json.loads(texto)["manutencao"] or {}).get("ate")) from None
                if e.code in (400, 401, 403, 405, 503) or '"http":403' in texto or '"http":429' in texto or '"http":401' in texto:
                    raise FonteRecusou(f"{e.code}: {texto}") from None
                erro = f"{e.code}: {texto}"
            except (urllib.error.URLError, OSError, EOFError) as e:
                erro = f"{type(e).__name__}: {e}"
        raise FonteIndisponivel(str(erro)[:400])


def _linha(bruto):
    """A resposta como veio, em uma linha só. Quebras de linha em JSON são só espaço entre os elementos."""
    j = json.loads(bruto)
    if not isinstance(j.get("features"), list):
        raise FonteIndisponivel("resposta sem a lista 'features'")
    return bruto.replace(b"\r", b" ").replace(b"\n", b" ") + b"\n", j


def _grava(pasta, ficha, linhas):
    """PASTA/UF/AAAA-MM-DDTHHMMSSZ-tipo.gz, com a hora em que a leitura terminou."""
    os.makedirs(os.path.join(pasta, ficha["uf"]), exist_ok=True)
    p = os.path.join(pasta, ficha["uf"], f"{ficha['ate'].replace(':', '')}-{ficha['tipo']}.gz")
    with open(p + ".parte", "wb") as f:
        f.write(gzip.compress(json.dumps(ficha, ensure_ascii=False, separators=(",", ":")).encode() + b"\n" + b"".join(linhas), 9, mtime=0))
    os.replace(p + ".parte", p)
    return p


def _ficha(uf, tipo, de, anunciado, linhas, lotes, **mais):
    return {"formato": FORMATO, "uf": uf, "tipo": tipo, "de": de, "ate": agora(), "data": dia_brasilia(agora()), "anunciado": anunciado,
            "lidos": sum(n for n, _ in lotes), "lotes": lotes, **mais}


def dia(leitor, uf, campo, desde, pasta):
    """Os imóveis com data a partir de `desde`. Devolve o arquivo gravado e a ficha."""
    de = agora()
    anunciado = json.loads(leitor.pede(pedido="total", uf=uf))["total"]
    linhas, lotes, apos = [], [], None
    while True:
        linha, j = _linha(leitor.pede(pedido="mudancas", uf=uf, campo=campo, desde=desde, n=PAGINA_DIA, **({"apos": apos} if apos else {})))
        itens = j["features"]
        if itens:
            linhas.append(linha)
            lotes.append([len(itens), sha(linha)])
        if len(itens) < PAGINA_DIA:
            break
        novo = itens[-1]["properties"]["cod_imovel"]
        if novo == apos:
            raise FonteIndisponivel("a paginação não avançou")
        apos = novo
    f = _ficha(uf, "dia", de, anunciado, linhas, lotes, campo=campo, desde=desde)
    return _grava(pasta, f, linhas), f


class FonteAcompanhada:
    """A última leitura completa de um estado com as mudanças lidas depois dela por cima."""
    formato = "wfs"

    def __init__(self, base, mudancas=()):
        self.base = FonteLeitura(base)
        partes = sorted((FonteLeitura(p, FORMATO) for p in mudancas), key=lambda f: f.ficha["ate"])
        self.partes = [f for f in partes if f.ficha["ate"] > self.base.ficha["ate"]]
        if any(f.ficha["uf"] != self.base.ficha["uf"] for f in self.partes):
            raise SystemExit("mudanças de outro estado")
        ult = self.partes[-1].ficha if self.partes else self.base.ficha
        self.ficha = {**self.base.ficha, "data": ult["data"], "ate": ult["ate"], "anunciado": ult["anunciado"]}
        self.lotes = []

    def total(self):
        return self.ficha["anunciado"]

    def composicao(self):
        return {"base": self.base.ficha["ate"], "leituras": [{k: f.ficha.get(k) for k in ("tipo", "ate", "lidos")} | {"saiu": len(f.ficha.get("removidos", []))}
                                                            for f in self.partes]}

    def ler(self):
        dono = {}                       # código -> última leitura em que apareceu; None quando saiu da base
        for i, f in enumerate(self.partes):
            dono.update(dict.fromkeys(f.ficha.get("removidos", ())))
            for p, _ in f.ler():
                dono[p["cod_imovel"]] = i
            f.lotes.clear()
        for p, g in self.base.ler():
            if p["cod_imovel"] not in dono:
                yield p, g
        for i, f in enumerate(self.partes):
            for p, g in f.ler():
                if dono[p["cod_imovel"]] == i:
                    yield p, g
        self.lotes = self.base.lotes + [x for f in self.partes for x in f.lotes]


def repasso(leitor, fonte, pasta, avisa=print, pagina=10000):
    """Compara o estado inteiro com a nossa cópia, sem baixar desenhos, e busca o desenho só do que difere."""
    uf, de = fonte.ficha["uf"], agora()
    nossos = {}
    for p, _ in fonte.ler():
        nossos[p["cod_imovel"]] = p
    cods = sorted(nossos)
    hs = [resumo(nossos[c]) for c in cods]
    apos, vistos, sumiu, novos, paginas = "", 0, set(), {}, []
    while True:
        i = bisect.bisect_right(cods, apos)
        r = json.loads(leitor.pede(pedido="repasso", uf=uf, esperados=base64.b64encode(b"".join(hs[i:i + JANELA])).decode(), **({"apos": apos} if apos else {})))
        ultima = r["n"] < pagina
        if r["ultimo"] and r["ultimo"] <= apos:
            raise FonteIndisponivel("a paginação não avançou")
        fim = len(cods) if ultima else bisect.bisect_right(cods, r["ultimo"])
        sumiu.update(cods[i + k] for k in r["faltam"] if i + k < fim)
        sumiu.update(cods[i + JANELA:fim])
        for p in r["novos"]:
            novos[p["cod_imovel"]] = p
        vistos += r["n"]
        paginas.append([r["n"], r["sha256"]])
        if len(paginas) % 20 == 0:
            avisa(f"{uf}: {vistos} conferidos, {len(novos)} diferentes")
        if ultima:
            break
        apos = r["ultimo"]
    alvo, linhas, lotes, achados = sorted(sumiu | set(novos)), [], [], {}
    for k in range(0, len(alvo), LOTE):
        linha, j = _linha(leitor.pede(pedido="imoveis", uf=uf, codigos=alvo[k:k + LOTE]))
        for x in j["features"]:
            achados[x["properties"]["cod_imovel"]] = x["properties"]
        if j["features"]:
            linhas.append(linha)
            lotes.append([len(j["features"]), sha(linha)])
    removidos = sorted(sumiu - set(achados))
    entraram = [c for c in achados if c not in nossos]
    ficaria = len(nossos) - len(removidos) + len(entraram)
    if abs(ficaria - vistos) > 20 + vistos * 0.0005 or len(removidos) > 50 + 0.01 * len(nossos):
        raise FonteIndisponivel(f"{uf}: o repasso não fecha: {vistos} vistos, {ficaria} depois de juntar, {len(removidos)} removidos")
    # O que a data não avisou: a medida de quanto se pode confiar nela.
    difere = collections.Counter(NOMES[c] for cod, p in achados.items() if cod in nossos for c in CAMPOS[1:] if p.get(c) != nossos[cod].get(c))
    f = _ficha(uf, "repasso", de, vistos, linhas, lotes, removidos=removidos, paginas=paginas, conferidos=vistos,
               medida={"mudaram": sum(1 for c, p in achados.items() if c in nossos and resumo(p) != resumo(nossos[c])),
                       "entraram": len(entraram), "sairam": len(removidos), "campos": dict(sorted(difere.items()))})
    return _grava(pasta, f, linhas), f


def anota(pasta, f):
    """O índice das leituras: última de cada tipo por estado, para saber de onde continuar e o que mostrar no site."""
    p = os.path.join(pasta, "indice.json")
    ind = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {"formato": 1, "ufs": {}}
    curta = {k: f[k] for k in ("de", "ate", "data", "anunciado", "lidos", "campo", "desde", "conferidos", "medida") if k in f}
    ind["ufs"].setdefault(f["uf"], {})[f["tipo"]] = curta
    ind["ate"] = f["ate"]
    # Uma linha por leitura, para sempre: é o que a página de funcionamento mostra.
    q, novas = os.path.join(pasta, "leituras.jsonl"), [f]
    if not os.path.exists(q):
        novas = [FonteLeitura(a, FORMATO).ficha for uf in sorted(ind["ufs"]) for a in arquivos(pasta, uf)]
        novas = sorted([x for x in novas if x["ate"] != f["ate"] or x["uf"] != f["uf"]] + [f], key=lambda x: x["ate"])
    with open(q, "a", encoding="utf-8") as s:
        for x in novas:
            s.write(json.dumps({"uf": x["uf"], "tipo": x["tipo"], "ate": x["ate"], "dia": x["data"], "lidos": x["lidos"], "total": x["anunciado"]}, separators=(",", ":")) + "\n")
    with open(p, "w", encoding="utf-8") as s:
        json.dump(ind, s, ensure_ascii=False, indent=1, sort_keys=True)
        s.write("\n")
    return ind


def anota_manutencao(pasta, ate, instante=None):
    """Uma linha por dia (ou por aviso novo) em que o Sicar estava fora do ar quando fomos ler. A página de funcionamento mostra."""
    p, instante = os.path.join(pasta, "manutencoes.jsonl"), instante or agora()
    x = {"dia": dia_brasilia(instante), "visto": instante, "ate": ate}
    feitas = [json.loads(v) for v in open(p, encoding="utf-8") if v.strip()] if os.path.exists(p) else []
    if not any(f["dia"] == x["dia"] and f["ate"] == ate for f in feitas):
        with open(p, "a", encoding="utf-8") as s:
            s.write(json.dumps(x, separators=(",", ":")) + "\n")


def desde_quando(ind, uf, base):
    """Um dia antes do começo da última leitura do dia: a sobra garante que nada caia entre uma leitura e outra."""
    ult = ind.get("ufs", {}).get(uf, {}).get("dia", {}).get("de") or base
    return (datetime.strptime(ult[:10], "%Y-%m-%d") - timedelta(days=1)).strftime("%Y-%m-%d")


def arquivos(pasta, uf):
    return sorted(os.path.join(pasta, uf, n) for n in os.listdir(os.path.join(pasta, uf)) if n.endswith(".gz")) if os.path.isdir(os.path.join(pasta, uf)) else []


def em_dia(ate, atraso, tipo, instante=None):
    """Se o estado já foi lido há pouco e pode esperar. As chances de reserva (12 horas ou mais) só leem o estado que ainda não foi lido hoje, no dia de Brasília.
    Contar só as horas não serve: uma reserva que o GitHub atrasou até as 22h lia de novo, e a leitura das 3h10 do dia seguinte ficava para o fim da tarde."""
    instante = instante or agora()
    h = (datetime.strptime(instante, "%Y-%m-%dT%H:%M:%SZ") - datetime.strptime(ate, "%Y-%m-%dT%H:%M:%SZ")).total_seconds() / 3600
    if tipo == "dia" and atraso >= 12:
        return h < 4 or dia_brasilia(ate) == dia_brasilia(instante)
    return h < atraso


def rodada(leitor, cfg, pasta, ufs=(), atraso=0, bases=None, avisa=print):
    """Lê os estados um por vez. Um estado com problema não segura os outros; uma recusa do Sicar encerra tudo. Código 3 quando algo ficou para trás."""
    from .coletor import REGIOES
    p = os.path.join(pasta, "indice.json")
    ind = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {}
    faltou = 0
    for uf in ufs or sorted(" ".join(REGIOES.values()).split()):
        tipo = "repasso" if bases else "dia"
        ult = ind.get("ufs", {}).get(uf, {}).get(tipo)
        if atraso and ult and em_dia(ult["ate"], atraso, tipo):
            continue
        t, n, b = time.time(), leitor.pedidos, leitor.bytes
        try:
            if bases:
                base = max(x for x in os.listdir(bases) if x.startswith(uf + "-") and x.endswith(".leitura.gz"))
                _, f = repasso(leitor, FonteAcompanhada(os.path.join(bases, base), arquivos(pasta, uf)), pasta, avisa)
            else:
                _, f = dia(leitor, uf, "data_atualizacao" if uf in cfg["com_data"] else "dat_criacao", desde_quando(ind, uf, cfg["base"]), pasta)
        except SicarEmManutencao as e:
            anota_manutencao(pasta, e.ate)
            avisa(f"{uf}: {e}. A próxima rodada começa de onde a última leitura parou.")
            break
        except FonteRecusou as e:
            avisa(f"{uf}: PARADA. {e}")
            return 3
        except FonteIndisponivel as e:
            avisa(f"{uf}: ficou para a próxima. {e}")
            faltou += 1
            continue
        ind = anota(pasta, f)
        avisa(f"{uf}: {f['lidos']} imóveis lidos de {f['anunciado']}, {leitor.pedidos - n} pedidos, {(leitor.bytes - b) / 1e6:.1f} MB, {time.time() - t:.0f} s"
              + (f". {json.dumps(f['medida'], ensure_ascii=False)}" if bases else f", desde {f['desde']}"))
    return 3 if faltou else 0


def vencidos(indice, base, hoje=None, dias=9):
    """Estados que perderam a vez no repasso semanal, do mais antigo ao mais novo. Quem perde a vez (o Sicar fora do ar, por exemplo) não espera
    uma semana inteira: entra junto com a região do dia assim que a última conferência completa fizer `dias` dias. `base` é o dia da leitura inicial."""
    from .coletor import REGIOES
    ind = json.load(open(indice, encoding="utf-8")) if os.path.exists(indice) else {}
    hoje = datetime.strptime(hoje or dia_brasilia(agora()), "%Y-%m-%d")
    feito = {uf: (ind.get("ufs", {}).get(uf, {}).get("repasso") or {}).get("data") or base for uf in " ".join(REGIOES.values()).split()}
    return sorted((uf for uf, d in feito.items() if (hoje - datetime.strptime(d, "%Y-%m-%d")).days >= dias), key=lambda uf: (feito[uf], uf))


def pendentes(indice, diarios, ufs, hoje=None):
    """Estados com leitura mais nova que a última execução. Sem leitura há uma semana, roda assim mesmo: as listas do Ibama e do INPE mudam sozinhas."""
    ind = json.load(open(indice, encoding="utf-8")) if os.path.exists(indice) else {"ufs": {}}
    hoje, r = hoje or dia_brasilia(agora()), []
    for uf in ufs:
        p = os.path.join(diarios, uf, "atual.json")
        ult = json.load(open(p, encoding="utf-8"))["ultima_execucao"] if os.path.exists(p) else ""
        lido = max((f["data"] for f in ind["ufs"].get(uf, {}).values()), default="")
        parado = not ult or (datetime.strptime(hoje, "%Y-%m-%d") - datetime.strptime(ult, "%Y-%m-%d")).days >= 7
        if lido > ult or parado:
            r.append(uf)
    return r
