"""Lê um estado no serviço público do Sicar e guarda cada resposta como veio.

O serviço só responde a conexões feitas do Brasil (conferido em 22/12/2026: de um computador em Santa Catarina responde em
segundos; das máquinas do GitHub, fora do país, a conexão nem abre). Por isso a leitura roda em qualquer computador no
Brasil e o resto, conferir, comparar, assinar e publicar, continua automático na nuvem.

Uma página por vez, com pausa. Se cair no meio, a próxima execução continua de onde parou.
"""
import gzip
import json
import os
import re
import shutil
import subprocess
from datetime import datetime, timedelta, timezone

from .fonte import FonteWFS
from .modelo import sha

REGIOES = {"norte": "AC AM AP PA RO RR TO", "nordeste": "AL BA CE MA PB PE PI RN SE", "centro-oeste": "DF GO MS MT",
           "sudeste": "ES MG RJ SP", "sul": "PR RS SC"}


def regiao_de(uf):
    return next(r for r, u in REGIOES.items() if uf in u.split())


def _agora():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ler(cfg, uf, pasta, avisa=print):
    """Devolve o caminho da leitura pronta: PASTA/UF-AAAA-MM-DD.leitura.gz"""
    uf = uf.upper()
    tmp = os.path.join(pasta, "em-andamento", uf)
    os.makedirs(tmp, exist_ok=True)
    guia = os.path.join(tmp, "guia.json")
    g = json.load(open(guia, encoding="utf-8")) if os.path.exists(guia) else None
    fonte = FonteWFS(cfg["fonte"], uf)
    if not g:
        g = {"uf": uf, "de": _agora(), "anunciado": fonte.total(), "lidos": 0, "ultimo": None, "lotes": []}
    for bruto, j in fonte.paginas(g["ultimo"]):
        itens = j["features"]
        if itens:
            linha = bruto.replace(b"\r", b" ").replace(b"\n", b" ") + b"\n"
            with gzip.open(os.path.join(tmp, f"{len(g['lotes']):05d}.gz"), "wb", 6) as f:
                f.write(linha)
            g["lotes"].append([len(itens), sha(linha)])
            g["lidos"] += len(itens)
            g["ultimo"] = itens[-1]["properties"]["cod_imovel"]
        with open(guia + ".novo", "w", encoding="utf-8") as f:
            json.dump(g, f)
        os.replace(guia + ".novo", guia)
        avisa(f"{uf}: {g['lidos']} de {g['anunciado']}")
    ficha = {"formato": "nossocar/leitura/1", "uf": uf, "fonte": fonte.url, "camada": fonte.camada, "anunciado": g["anunciado"],
             "lidos": g["lidos"], "data": (datetime.now(timezone.utc) - timedelta(hours=3)).strftime("%Y-%m-%d"), "de": g["de"], "ate": _agora(), "lotes": g["lotes"]}
    destino = os.path.join(pasta, f"{uf}-{ficha['data']}.leitura.gz")
    with open(destino + ".parte", "wb") as s:        # arquivos gzip emendados formam um gzip válido
        s.write(gzip.compress(json.dumps(ficha, separators=(",", ":")).encode() + b"\n"))
        for i in range(len(g["lotes"])):
            with open(os.path.join(tmp, f"{i:05d}.gz"), "rb") as f:
                shutil.copyfileobj(f, s)
    os.replace(destino + ".parte", destino)
    shutil.rmtree(tmp)
    return destino


def enviar(caminho, dono="nossocar"):
    """Entrega a leitura ao repositório da região e pede a publicação. Usa o programa oficial do GitHub (gh), já conectado."""
    uf = re.match(r"([A-Z]{2})-", os.path.basename(caminho)).group(1)
    repo = f"{dono}/dados-{regiao_de(uf)}"
    gh = lambda *a, **k: subprocess.run(["gh", *a, "-R", repo], check=k.get("exige", True), capture_output=not k.get("exige", True))
    if gh("release", "view", "leituras", exige=False).returncode:
        gh("release", "create", "leituras", "--title", "Leituras do Sicar", "--notes", "Respostas do serviço público, como vieram.")
    gh("release", "upload", "leituras", caminho, "--clobber")
    gh("workflow", "run", "atualizar.yml", "-f", f'ufs=["{uf}"]')
