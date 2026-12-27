"""Quanta gente cabe no site ao mesmo tempo? Prova pequena, com teto de tráfego, para não pesar no serviço gratuito que hospeda a página.

    python ferramentas/carga.py > carga.json                          uma máquina só
    python ferramentas/carga.py parte 2 1798140000 > parte-2.json     a máquina 2 de várias, que começam juntas nessa hora (segundos desde 1970)
    python ferramentas/carga.py junta parte-*.json > carga.json       soma as partes, com os tempos de todas

Cada pessoa simulada faz o que a página faz ao abrir um imóvel: descobre a publicação do estado, lê o resumo dela e baixa o município.
Depois lê a resposta por 10 a 20 segundos, como gente de verdade, e abre outro.
Os municípios são sorteados nos 27 estados, com semente fixa: quem repetir pede os mesmos. Ninguém reaproveita nada do que já baixou,
o que é pior do que acontece com um navegador de verdade. A API tem limite de 60 pedidos por minuto, então ali só o tempo é medido.

As pessoas de uma máquina saem do mesmo endereço de internet, e quem hospeda a página corta um endereço que pede demais (resposta 429). Quando isso
acontece a máquina para na hora: insistir não mede nada e incomoda o serviço. Com várias máquinas, cada uma pede o mesmo que pedia sozinha. Na primeira tentativa, sem a pausa entre as consultas, o corte veio depois de uns
8 mil arquivos em 40 segundos, pedidos por um computador só."""
import gzip
import http.client
import json
import random
import sys
import threading
import time
from datetime import datetime, timezone
from urllib.parse import urlparse

SITE, API = "https://nossocar.github.io", "https://ilkkcruizmtrihkhbbyy.supabase.co/functions/v1/api"
REGIOES = {"norte": "ac am ap pa ro rr to", "nordeste": "al ce ma pb pe pi rn se", "bahia": "ba", "centro-oeste": "df go ms mt", "sudeste": "es mg rj sp", "sul": "pr rs sc"}
DEGRAUS, SEGUNDOS, PAUSA, TETO = (25, 50, 100), 45, (10, 20), 400e6        # pessoas ao mesmo tempo, duração de cada degrau, leitura entre uma consulta e outra, bytes por máquina
PASSO = SEGUNDOS + 45             # com várias máquinas, um degrau começa em todas ao mesmo tempo, a cada tantos segundos
AGENTE = {"User-Agent": "NossoCAR-prova-de-carga (+https://github.com/nossocar/nossocar)", "Accept-Encoding": "gzip"}


class Pessoa:
    def __init__(self, base):
        self.u, self.c, self.pontos, self.repetidas = urlparse(base), None, set(), []

    def pega(self, caminho):
        """Como a página: se o servidor falhar, pede mais uma vez meio segundo depois. O corte por excesso (429) não se repete."""
        for vez in (0, 1):
            if vez:
                time.sleep(.5)
            try:
                self.c = self.c or http.client.HTTPSConnection(self.u.netloc, timeout=30)
                self.c.request("GET", self.u.path + caminho, headers=AGENTE)
                r = self.c.getresponse()
                b = r.read()
                self.pontos.add((r.headers.get("X-Served-By") or "").split(",")[-1].strip()[-3:])       # a cidade da rede de entrega que respondeu
                if r.status >= 500 and not vez:
                    self.repetidas.append(r.status)
                    continue
                return r.status, b, gzip.decompress(b) if r.headers.get("Content-Encoding") == "gzip" else b
            except (OSError, http.client.HTTPException):
                self.c = None
                if vez:
                    return 0, b"", b""
                self.repetidas.append(0)


def imovel(p, alvo):
    """Os mesmos pedidos de web/entrada.js. Devolve (deu certo, bytes, códigos de erro)."""
    raiz, i = alvo
    s, b, t = p.pega(raiz + "atual.json")
    if s != 200:
        return False, len(b), [s]
    n, soma, erros = json.loads(t)["publicacao"], len(b), []
    for c in (f"publicacoes/{n:06d}.json", "credito.json", "problemas.json", "diario.txt", f"d/{i}.json.gz", f"c/{i}.json.gz"):
        s, b, _ = p.pega(raiz + c)
        soma += len(b)
        if s != 200:
            erros.append(s)
    return not erros, soma, erros


def resumo(tempos):
    t = sorted(tempos)
    q = lambda p: round(t[min(len(t) - 1, int(len(t) * p))] * 1000) if t else None
    return {"metade_ms": q(.5), "95_de_100_ms": q(.95), "pior_ms": q(1)}


def degrau(feitos, erros, bytes_, quantas, durou):
    return {"pessoas": quantas, "consultas": len(feitos), "certas": sum(ok for _, ok in feitos), "por_minuto": round(len(feitos) / durou * 60),
            **resumo([t for t, ok in feitos if ok]), "mb": round(bytes_ / 1e6), "erros": {str(k): erros.count(k) for k in sorted(set(erros))}}


def alvos_de(maquina):
    sorte, p, alvos = random.Random(299 + maquina), Pessoa(SITE), []
    for r, ufs in REGIOES.items():
        for uf in ufs.split():
            raiz = f"/dados-{r}/{uf}/"
            n = len(json.loads(p.pega(raiz + f"publicacoes/{json.loads(p.pega(raiz + 'atual.json')[2])['publicacao']:06d}.json")[2])["municipios"])
            alvos += [(raiz, sorte.randrange(n)) for _ in range(20)]
    sorte.shuffle(alvos)
    return alvos


def roda(maquina=0, inicio=None):
    """Um degrau por vez. Com hora marcada, espera por ela; o degrau que já passou fica de fora, para não contar como junto o que não foi."""
    alvos, total, cru = alvos_de(maquina), 0, []
    for d, quantas in enumerate(DEGRAUS):
        if total > TETO * .6 or cru and (429 in cru[-1]["erros"] or len(cru[-1]["erros"]) > .02 * len(cru[-1]["feitos"])):
            break
        if inicio:
            falta = inicio + d * PASSO - time.time()
            if falta < 0:
                continue
            time.sleep(falta)
        trava, feitos, bytes_, erros, vez, pontos, de_novo, comeco = threading.Lock(), [], [0], [], [0], set(), [], time.time()
        fim = comeco + SEGUNDOS

        def vive(k):
            eu, meu = Pessoa(SITE), random.Random(k + 1000 * maquina)
            time.sleep(meu.uniform(0, PAUSA[1]))            # ninguém chega junto
            while time.time() < fim and total + bytes_[0] < TETO and 429 not in erros:
                with trava:
                    alvo = alvos[vez[0] % len(alvos)]
                    vez[0] += 1
                t = time.time()
                ok, b, e = imovel(eu, alvo)
                with trava:
                    feitos.append((round(time.time() - t, 3), ok))
                    bytes_[0] += b
                    erros.extend(e)
                    pontos.update(eu.pontos)
                    de_novo.extend(eu.repetidas)
                    eu.repetidas.clear()
                time.sleep(max(0, min(meu.uniform(*PAUSA), fim - time.time())))
        fs = [threading.Thread(target=vive, args=(k,)) for k in range(quantas)]
        [f.start() for f in fs]
        [f.join() for f in fs]
        total += bytes_[0]
        cru.append({"pessoas": quantas, "feitos": feitos, "erros": erros, "bytes": bytes_[0], "comeco": comeco, "fim": time.time(), "pontos": sorted(pontos - {""}), "de_novo": de_novo})
        print({k: v for k, v in degrau(feitos, erros, bytes_[0], quantas, cru[-1]["fim"] - comeco).items()}, cru[-1]["pontos"], "de novo", de_novo, file=sys.stderr)
        if not inicio:
            time.sleep(10)
    return cru


def mede_api():
    p, tempos, falhas = Pessoa(API), [], 0
    cods = [c for uf, r in (("sc", "sul"), ("pa", "norte"), ("mg", "sudeste"), ("ba", "bahia"), ("mt", "centro-oeste"))
            for c in json.loads(Pessoa(SITE).pega(f"/dados-{r}/{uf}/credito.json")[2])["exemplos"][:8]]
    for c in cods:
        t = time.time()
        s, _, _ = p.pega("/imovel/" + c)
        tempos.append(time.time() - t)
        falhas += s != 200
        time.sleep(1.2)                 # abaixo do limite de 60 por minuto
    return {"consultas": len(tempos), "certas": len(tempos) - falhas, **resumo(tempos)}


def junta(partes):
    """Soma o que cada máquina mediu. Só entra o degrau que todas fizeram ao mesmo tempo; os tempos são recalculados com todas as consultas."""
    site = []
    for quantas in DEGRAUS:
        d = [c for p in partes for c in p["cru"] if c["pessoas"] == quantas]
        comeco, fim = max((c["comeco"] for c in d), default=0), min((c["fim"] for c in d), default=0)
        if len(d) < len(partes) or fim - comeco < SEGUNDOS * .9:
            print(f"{quantas} por máquina ficou de fora: {len(d)} de {len(partes)} máquinas", file=sys.stderr)
            continue
        site.append({**degrau([f for c in d for f in c["feitos"]], [e for c in d for e in c["erros"]], sum(c["bytes"] for c in d), quantas * len(d),
                              max(c["fim"] for c in d) - min(c["comeco"] for c in d)), "maquinas": len(d), "de_novo": sum(len(c["de_novo"]) for c in d)})
    return {"formato": 2, "feito": max(p["feito"] for p in partes), "maquinas": len(partes), "pontos": sorted({x for p in partes for c in p["cru"] for x in c["pontos"]}), "segundos": SEGUNDOS, "pausa": PAUSA,
            "site": site, "api": next((p["api"] for p in partes if p.get("api")), None), "mb": round(sum(c["bytes"] for p in partes for c in p["cru"]) / 1e6)}


def main(args):
    if args[:1] == ["junta"]:
        partes = [json.load(open(a, encoding="utf-8")) for a in args[1:]]
        return print(json.dumps(junta(partes), ensure_ascii=False, indent=1))
    maquina, inicio = (int(args[1]), float(args[2])) if args[:1] == ["parte"] else (0, None)
    cru = roda(maquina, inicio)
    time.sleep(20)
    p = {"feito": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "cru": cru, "api": mede_api() if maquina < 2 else None}
    print(json.dumps(p) if inicio else json.dumps(junta([p]), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1:])
