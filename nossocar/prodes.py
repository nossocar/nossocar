"""Desmatamento medido por satélite (PRODES, do INPE), para cruzar com a terra que saiu ou entrou nos contornos do CAR.

    python -m nossocar prodes SC prodes/SC.gz

Guarda uma linha por polígono: [ano, dia da imagem, contorno codificado, bioma]. A fonte é o serviço público TerraBrasilis."""
import gzip
import json
import os
import time
import urllib.parse
import urllib.request

from . import geo

DESDE = 2009            # o ano do PRODES vai de agosto a julho: 2009 começa depois de 22/07/2008, o marco do Código Florestal
BASE = "https://terrabrasilis.dpi.inpe.br/geoserver/"
CAMADAS = {"mata-atlantica": "prodes-mata-atlantica-nb:yearly_deforestation", "cerrado": "prodes-cerrado-nb:yearly_deforestation",
           "caatinga": "prodes-caatinga-nb:yearly_deforestation", "pampa": "prodes-pampa-nb:yearly_deforestation",
           "pantanal": "prodes-pantanal-nb:yearly_deforestation", "amazonia": "prodes-amazon-nb:yearly_deforestation_biome"}
ORDEM = ["amazonia", "caatinga", "cerrado", "mata-atlantica", "pampa", "pantanal"]      # o número do bioma no arquivo
BIOMAS = {"SC": ["mata-atlantica"], "PR": ["mata-atlantica", "cerrado"], "RS": ["mata-atlantica", "pampa"], "SP": ["mata-atlantica", "cerrado"],
          "RJ": ["mata-atlantica"], "ES": ["mata-atlantica"], "MG": ["mata-atlantica", "cerrado", "caatinga"], "GO": ["cerrado", "mata-atlantica"],
          "DF": ["cerrado"], "MS": ["cerrado", "mata-atlantica", "pantanal"], "MT": ["amazonia", "cerrado", "pantanal"],
          "BA": ["mata-atlantica", "cerrado", "caatinga"], "SE": ["mata-atlantica", "caatinga"], "AL": ["mata-atlantica", "caatinga"],
          "PE": ["mata-atlantica", "caatinga"], "PB": ["mata-atlantica", "caatinga"], "RN": ["mata-atlantica", "caatinga"], "CE": ["caatinga"],
          "PI": ["caatinga", "cerrado"], "MA": ["amazonia", "cerrado", "caatinga"], "TO": ["cerrado", "amazonia"], "PA": ["amazonia", "cerrado"],
          "AM": ["amazonia"], "AC": ["amazonia"], "RO": ["amazonia", "cerrado"], "RR": ["amazonia"], "AP": ["amazonia"]}
# Cada camada escreve o estado do seu jeito: "GO" na Mata Atlântica, "GOIÁS" no Cerrado. O filtro aceita os dois.
NOMES = {"AC": "ACRE", "AL": "ALAGOAS", "AM": "AMAZONAS", "AP": "AMAPÁ", "BA": "BAHIA", "CE": "CEARÁ", "DF": "DISTRITO FEDERAL",
         "ES": "ESPÍRITO SANTO", "GO": "GOIÁS", "MA": "MARANHÃO", "MG": "MINAS GERAIS", "MS": "MATO GROSSO DO SUL", "MT": "MATO GROSSO",
         "PA": "PARÁ", "PB": "PARAÍBA", "PE": "PERNAMBUCO", "PI": "PIAUÍ", "PR": "PARANÁ", "RJ": "RIO DE JANEIRO",
         "RN": "RIO GRANDE DO NORTE", "RO": "RONDÔNIA", "RR": "RORAIMA", "RS": "RIO GRANDE DO SUL", "SC": "SANTA CATARINA",
         "SE": "SERGIPE", "SP": "SÃO PAULO", "TO": "TOCANTINS"}


def baixar(uf, destino, pagina=5000, pausa=2, avisa=print):
    os.makedirs(os.path.dirname(destino) or ".", exist_ok=True)
    total = 0
    with gzip.open(destino, "wt", encoding="utf-8", compresslevel=9) as f:
        for bioma in BIOMAS[uf]:
            camada, i = CAMADAS[bioma], 0
            while True:
                q = {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": camada, "outputFormat": "application/json",
                     "srsName": "EPSG:4674", "sortBy": "uuid", "count": pagina, "startIndex": i, "cql_filter": f"state IN ('{uf}','{NOMES[uf]}') AND year>={DESDE}"}
                url = BASE + camada.split(":")[0] + "/ows?" + urllib.parse.urlencode(q)
                for t in range(6):
                    try:
                        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "NossoCAR/1.0 (github.com/nossocar)"}), timeout=300) as r:
                            j = json.loads(r.read())
                        break
                    except (OSError, ValueError) as e:
                        if t == 5:
                            raise
                        avisa(f"{bioma} {i}: {e}; nova tentativa")
                        time.sleep(10 * 2 ** t)
                for x in j["features"]:
                    p, pols = x["properties"], geo.poligonos(x.get("geometry"))
                    if pols:
                        f.write(json.dumps([p.get("year"), (p.get("image_date") or "")[:10] or None, geo.codificar(pols, 5), ORDEM.index(bioma)], separators=(",", ":")) + "\n")
                        total += 1
                i += len(j["features"])
                avisa(f"{uf} {bioma}: {i} de {j.get('numberMatched')}")
                if len(j["features"]) < pagina:
                    if i != j.get("numberMatched"):
                        raise ValueError(f"{uf} {bioma}: a fonte anunciou {j.get('numberMatched')} polígonos e entregou {i}")
                    break
                time.sleep(pausa)
    return total
