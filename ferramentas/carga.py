"""Quanta gente cabe no site ao mesmo tempo? Prova pequena, com teto de tráfego, para não pesar no serviço gratuito que hospeda a página.

    python ferramentas/carga.py > carga.json

Cada pessoa simulada faz o que a página faz ao abrir um imóvel: descobre a publicação do estado, lê o resumo dela e baixa o município.
Depois lê a resposta por 10 a 20 segundos, como gente de verdade, e abre outro.
Os municípios são sorteados nos 27 estados, com semente fixa: quem repetir pede os mesmos. Ninguém reaproveita nada do que já baixou,
o que é pior do que acontece com um navegador de verdade. A API tem limite de 60 pedidos por minuto, então ali só o tempo é medido.

Todas as pessoas saem do mesmo endereço de internet, e quem hospeda a página corta um endereço que pede demais (resposta 429). Quando isso acontece a
prova para na hora: insistir não mede nada e incomoda o serviço. Na primeira tentativa, sem a pausa entre as consultas, o corte veio depois de uns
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
REGIOES = {"norte": "ac am ap pa ro rr to", "nordeste": "al ba ce ma pb pe pi rn se", "centro-oeste": "df go ms mt", "sudeste": "es mg rj sp", "sul": "pr rs sc"}
DEGRAUS, SEGUNDOS, PAUSA, TETO = (25, 50, 100), 45, (10, 20), 600e6        # pessoas ao mesmo tempo, duração de cada degrau, leitura entre uma consulta e outra, bytes no total
AGENTE = {"User-Agent": "NossoCAR-prova-de-carga (+https://github.com/nossocar/nossocar)", "Accept-Encoding": "gzip"}


class Pessoa:
    def __init__(self, base):
        self.u, self.c = urlparse(base), None

    def pega(self, caminho):
        for vez in (0, 1):
            try:
                self.c = self.c or http.client.HTTPSConnection(self.u.netloc, timeout=30)
                self.c.request("GET", self.u.path + caminho, headers=AGENTE)
                r = self.c.getresponse()
                b = r.read()
                return r.status, b, gzip.decompress(b) if r.headers.get("Content-Encoding") == "gzip" else b
            except (OSError, http.client.HTTPException):
                self.c = None
                if vez:
                    return 0, b"", b""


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


def main():
    sorte, p, alvos = random.Random(299), Pessoa(SITE), []
    for r, ufs in REGIOES.items():
        for uf in ufs.split():
            raiz = f"/dados-{r}/{uf}/"
            n = len(json.loads(p.pega(raiz + f"publicacoes/{json.loads(p.pega(raiz + 'atual.json')[2])['publicacao']:06d}.json")[2])["municipios"])
            alvos += [(raiz, sorte.randrange(n)) for _ in range(20)]
    sorte.shuffle(alvos)
    total, degraus = 0, []
    for quantas in DEGRAUS:
        if total > TETO * .6 or degraus and degraus[-1]["erros"]:
            break
        trava, feitos, bytes_, erros, vez = threading.Lock(), [], [0], [], [0]
        fim = time.time() + SEGUNDOS

        def vive(k):
            eu, meu = Pessoa(SITE), random.Random(k)
            time.sleep(meu.uniform(0, PAUSA[1]))            # ninguém chega junto
            while time.time() < fim and total + bytes_[0] < TETO and 429 not in erros:
                with trava:
                    alvo = alvos[vez[0] % len(alvos)]
                    vez[0] += 1
                t = time.time()
                ok, b, e = imovel(eu, alvo)
                with trava:
                    feitos.append((time.time() - t, ok))
                    bytes_[0] += b
                    erros.extend(e)
                time.sleep(max(0, min(meu.uniform(*PAUSA), fim - time.time())))
        inicio = time.time()
        fs = [threading.Thread(target=vive, args=(k,)) for k in range(quantas)]
        [f.start() for f in fs]
        [f.join() for f in fs]
        durou = time.time() - inicio
        total += bytes_[0]
        degraus.append({"pessoas": quantas, "consultas": len(feitos), "certas": sum(ok for _, ok in feitos), "por_minuto": round(len(feitos) / durou * 60),
                        **resumo([t for t, ok in feitos if ok]), "mb": round(bytes_[0] / 1e6), "erros": {str(k): erros.count(k) for k in sorted(set(erros))}})
        print(degraus[-1], file=sys.stderr)
        time.sleep(10)
    time.sleep(20)
    p, tempos, falhas = Pessoa(API), [], 0
    cods = [c for uf, r in (("sc", "sul"), ("pa", "norte"), ("mg", "sudeste"), ("ba", "nordeste"), ("mt", "centro-oeste"))
            for c in json.loads(Pessoa(SITE).pega(f"/dados-{r}/{uf}/credito.json")[2])["exemplos"][:8]]
    for c in cods:
        t = time.time()
        s, _, _ = p.pega("/imovel/" + c)
        tempos.append(time.time() - t)
        falhas += s != 200
        time.sleep(1.2)                 # abaixo do limite de 60 por minuto
    print(json.dumps({"formato": 1, "feito": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "de": "um computador do GitHub nos Estados Unidos", "segundos": SEGUNDOS, "pausa": PAUSA, "site": degraus,
                      "api": {"consultas": len(tempos), "certas": len(tempos) - falhas, **resumo(tempos)}, "mb": round(total / 1e6)}, ensure_ascii=False, indent=1))


main()
