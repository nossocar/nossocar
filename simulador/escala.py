"""Mede o sistema num estado inteiro simulado (400 mil imóveis) e grava web/desempenho.json."""
import gzip
import json
import os
import shutil
import statistics
import sys
import tempfile
import time
import tomllib

from nossocar.modelo import CAMPOS_FONTE, sha
from nossocar.pipeline import atualizar
from nossocar.verificar import verificar

from .dados import base, feature


class FonteLocal:
    """Mesma interface do leitor WFS, sem rede: mede o processamento, não a internet."""
    def __init__(self, feats):
        self.f, self.lotes = feats, [sha("escala")]

    def total(self):
        return len(self.f)

    def ler(self):
        for f in self.f:
            yield {c: f["properties"].get(c) for c in CAMPOS_FONTE}, f["geometry"]


def municipios(n_mun, total):
    r = []
    for i in range(n_mun):
        c = f"42{i:04d}"
        s = sum((p := int(d) * (1 + k % 2)) // 10 + p % 10 for k, d in enumerate(c))
        r.append((c + str((10 - s % 10) % 10), f"Município {i + 1}", -53.5 + (i % 20) * .26, -29 + (i // 20) * .2, 18,
                  int(total / n_mun * (0.3 + 1.4 * i / n_mun)), 12 + i % 60))
    return r


def main(total=400_000, n_mun=295):
    pasta = tempfile.mkdtemp(prefix="escala-")
    cfg = tomllib.load(open("config/nossocar.toml", "rb"))
    print("gerando…", flush=True)
    im, _ = base(municipios(n_mun, total), reserva=0, divisor=40)
    feats = [feature(f) for f in im]
    vert = statistics.mean(len(f["geom"]) for f in im[:20000] if f["geom"])
    t = time.time()
    e = atualizar(cfg, pasta, FonteLocal(feats), "2026-12-14", True)
    t1 = time.time() - t
    for f in feats[::97]:
        f["properties"]["status_imovel"] = "PE" if f["properties"]["status_imovel"] == "AT" else "AT"
    t = time.time()
    e2 = atualizar(cfg, pasta, FonteLocal(feats), "2026-12-21", True)
    t2 = time.time() - t
    assert (e["resultado"], e2["resultado"]) == ("publicada", "publicada"), (e, e2)
    t = time.time()
    erros, r = verificar(pasta)
    t3 = time.time() - t
    assert not erros, erros[:3]
    v1 = os.path.join(pasta, "v1")
    gz = lambda p: len(gzip.compress(open(os.path.join(v1, p), "rb").read(), 6))
    man = json.load(open(os.path.join(v1, "publicacoes/000002.json")))
    meio = sorted(man["municipios"], key=lambda m: m["n"])[len(man["municipios"]) // 2]["ibge"]
    mapa = gz("panorama.json")
    if os.environ.get("GUARDAR_PANORAMA"):
        for p in ("panorama.json", "publicacoes/000002.json", "atual.json", "diario.txt"):
            os.makedirs(os.path.dirname(d := os.path.join(os.environ["GUARDAR_PANORAMA"], p)), exist_ok=True)
            shutil.copy(os.path.join(v1, p), d)
    partes = os.listdir(os.path.join(v1, "imoveis", meio))
    inicio = gz("atual.json") + gz("diario.txt") + gz("publicacoes/000002.json")
    lista = gz(f"municipios/{meio}.json")
    ficha = lista + int(statistics.mean(gz(f"imoveis/{meio}/{p}") for p in partes))
    completo = sum(len(gzip.compress(json.dumps(feats[i:i + 5000], ensure_ascii=False, separators=(",", ":")).encode(), 6))
                   for i in range(0, len(feats), 50000)) * len(feats) / sum(len(feats[i:i + 5000]) for i in range(0, len(feats), 50000))
    n_arq = sum(len(fs) for _, _, fs in os.walk(v1))
    disco = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(v1) for f in fs)
    d = {"registros": man["total"], "municipios": len(man["municipios"]), "vertices_por_imovel": round(vert, 1),
         "primeira_carga_s": round(t1, 1), "atualizacao_s": round(t2, 1), "auditoria_total_s": round(t3, 1),
         "nucleos": os.cpu_count(), "bytes_inicio_gz": inicio, "bytes_mapa_gz": mapa, "bytes_lista_municipio_gz": lista,
         "bytes_ficha_imovel_gz": ficha, "bytes_base_completa_geojson_gz": round(completo), "arquivos": n_arq, "disco_bytes": disco}
    print(json.dumps(d, indent=1))
    json.dump(d, open("docs/desempenho-bruto.json", "w"), indent=1)
    pt = lambda v, c=0: f"{v:,.{c}f}".replace(",", "X").replace(".", ",").replace("X", ".")
    json.dump({"titulo": "Teste de carga com um estado inteiro simulado",
               "nota": f"{pt(man['total'])} imóveis em {len(man['municipios'])} municípios, num computador com {os.cpu_count()} núcleos. Não inclui o tempo de leitura do servidor oficial.",
               "medidas": [[f"{pt(t2)} s", "para comparar tudo com a versão anterior e publicar"],
                           [f"{pt(lista / 1e3)} KB", "para listar todos os imóveis de um município típico"],
                           [f"{pt(mapa / 1e3)} KB", "para desenhar o mapa 3D do estado"],
                           [f"{pt(ficha / 1e3)} KB", "para ver um imóvel completo, com desenho e prova"],
                           [f"{pt(completo / ficha)}×", f"menos dados que baixar a base inteira ({pt(completo / 1e6)} MB)"]]},
              open("web/desempenho.json", "w"), ensure_ascii=False, indent=1)
    shutil.rmtree(pasta)


if __name__ == "__main__":
    main(*map(int, sys.argv[1:]))
