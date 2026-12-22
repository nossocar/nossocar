"""Gera a demonstração: oito segundas-feiras seguidas, com uma leitura truncada e uma queda da fonte."""
import os
import shutil
import sys
import tomllib

from nossocar.fonte import FonteWFS
from nossocar.pipeline import atualizar
from nossocar.verificar import verificar

from .dados import base, semana
from .servidor import Servidor

DIAS = ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]


def main(saida="publico"):
    shutil.rmtree(saida, ignore_errors=True)
    cfg = tomllib.load(open("config/nossocar.toml", "rb"))
    cfg["fonte"].update(registros_por_pagina=500, pausa_segundos=0, espera_inicial_segundos=0, tentativas=2)
    imoveis, guardados = base()
    s = Servidor()
    os.environ["NOSSOCAR_FONTE_URL"] = s.url
    for i, dia in enumerate(DIAS):
        if i:
            imoveis = semana(imoveis, guardados, dia, i)
        s.usar(imoveis, [dict(f, area=round(f["area"] * .9, 4)) for f in imoveis[::900]])
        s.corta = int(len(imoveis) * .62) if dia == "2026-11-30" else None
        s.fora = dia == "2026-12-07"
        e = atualizar(cfg, saida, FonteWFS(cfg["fonte"], cfg["uf"]), dia, simulado=True)
        print(dia, e["resultado"], e["lidos"], e["motivos"])
    s.fechar()
    erros, r = verificar(saida)
    print(r, "TUDO CONFERE" if not erros else erros)
    return 1 if erros else 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
