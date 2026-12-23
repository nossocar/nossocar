"""Leitura do serviço público WFS do Sicar, uma página por vez e com pausa.

Paginação por chave (cod_imovel > último lido): o custo não cresce com a página e
nenhum registro é pulado se a base mudar durante a leitura.
"""
import base64
import csv
import gzip
import hashlib
import json
import os
import sqlite3
import ssl
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

from .modelo import CAMPOS_FONTE, sha


class FonteIndisponivel(Exception):
    pass


class FonteWFS:
    def __init__(self, cfg, uf):
        self.url = os.environ.get("NOSSOCAR_FONTE_URL") or cfg["url"]
        self.camada = cfg["camada"].format(uf=uf.lower())
        self.pagina = cfg["registros_por_pagina"]
        self.pausa = cfg["pausa_segundos"]
        self.tentativas = cfg["tentativas"]
        self.espera = cfg["espera_inicial_segundos"]
        self.limite = cfg["tempo_limite_segundos"]
        self.agente = cfg["identificacao"]
        self.lotes = []
        ctx = ssl.create_default_context(cafile=os.environ.get("NOSSOCAR_CA") or None)
        # O servidor usa cifras antigas; o certificado continua sendo verificado.
        ctx.set_ciphers("DEFAULT@SECLEVEL=1")
        self.abre = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx)).open

    formato = "wfs"

    def _pede(self, **p):
        q = {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": self.camada,
             "srsName": "EPSG:4674", "outputFormat": "application/json", **p}
        req = urllib.request.Request(self.url + "?" + urllib.parse.urlencode(q), headers={"User-Agent": self.agente})
        erro = None
        for t in range(self.tentativas):
            try:
                with self.abre(req, timeout=self.limite) as r:
                    bruto = r.read()
                return bruto, json.loads(bruto)
            except (urllib.error.URLError, OSError, ValueError) as e:
                erro = e
                if t + 1 < self.tentativas:
                    time.sleep(self.espera * 2 ** t)
        raise FonteIndisponivel(f"{type(erro).__name__}: {erro}")

    def total(self):
        """Total anunciado pela fonte, usado depois para provar que a leitura foi completa."""
        _, j = self._pede(count=1)
        n = j.get("numberMatched", j.get("totalFeatures"))
        return n if isinstance(n, int) else None

    def paginas(self, ultimo=None):
        """Respostas inteiras, a partir do último código já lido."""
        while True:
            p = {"count": self.pagina, "sortBy": "cod_imovel"}
            if ultimo:
                p["cql_filter"] = "cod_imovel>'%s'" % ultimo.replace("'", "''")
            bruto, j = self._pede(**p)
            itens = j.get("features")
            if itens is None:
                raise FonteIndisponivel("resposta sem a lista 'features'")
            yield bruto, j
            if len(itens) < self.pagina:
                return
            novo = (itens[-1].get("properties") or {}).get("cod_imovel")
            if not novo or novo == ultimo:
                raise FonteIndisponivel("a paginação não avançou")
            ultimo = novo
            time.sleep(self.pausa)

    def ler(self):
        for bruto, j in self.paginas():
            self.lotes.append(sha(bruto))
            yield from _registros(j)


def _registros(j):
    for f in j["features"]:
        pr = f.get("properties") or {}
        yield {c: pr.get(c) for c in CAMPOS_FONTE}, f.get("geometry")


class FonteLeitura:
    """Leitura feita pelo coletor (coletor.py) em um computador no Brasil e guardada como veio, uma resposta por linha.

    A primeira linha é a ficha: total anunciado, horários e o SHA-256 de cada resposta. Uma resposta trocada interrompe a leitura."""
    formato = "wfs"

    def __init__(self, caminho, formato="nossocar/leitura/1"):
        self.caminho, self.lotes = caminho, []
        with gzip.open(caminho, "rt", encoding="utf-8") as f:
            self.ficha = json.loads(f.readline())
        if self.ficha.get("formato") != formato:
            raise SystemExit(f"{caminho} não é uma leitura do coletor")

    def total(self):
        return self.ficha["anunciado"]

    def ler(self):
        with gzip.open(self.caminho, "rb") as f:
            f.readline()
            for n, h in self.ficha["lotes"]:
                bruto = f.readline()
                if sha(bruto) != h:
                    raise FonteIndisponivel(f"a resposta {len(self.lotes) + 1} foi alterada ou está incompleta")
                j = json.loads(bruto)
                if len(j["features"]) != n:
                    raise FonteIndisponivel(f"a resposta {len(self.lotes) + 1} tem quantidade diferente da ficha")
                self.lotes.append(h)
                yield from _registros(j)


# --- arquivos oficiais baixados em consulta.car.gov.br (GPKG), respostas WFS salvas (GeoJSON) ou cópias em CSV (Base dos Dados) ---

NOVO = {"status_imo": "status_imovel", "tipo_imove": "tipo_imovel", "cod_munici": "cod_municipio_ibge", "num_modulo": "m_fiscal",
        "ind_status": "status_imovel", "ind_tipo": "tipo_imovel", "des_condic": "condicao", "dat_criaca": "dat_criacao",
        "dat_atuali": "data_atualizacao", "num_area": "area", "mod_fiscal": "m_fiscal", "cod_estado": "uf"}


def _wkb(b, i=0):
    """WKB -> lista de polígonos. Aceita as duas ordens de bytes e ignora altitude."""
    def le(fmt):
        nonlocal i
        v = struct.unpack_from(ordem + fmt, b, i)
        i += struct.calcsize(ordem + fmt)
        return v
    ordem = "<" if b[i] else ">"
    i += 1
    tipo, = le("I")
    dim = 3 if tipo // 1000 in (1, 2) or tipo & 0xC0000000 else 2
    dim = 4 if tipo // 1000 == 3 else dim
    base = (tipo & 0xFFFFFFF) % 1000
    if base == 1:
        return [], i + 8 * dim
    n, = le("I")
    if base == 2:
        return [], i + 8 * dim * n
    if base == 3:
        pol = []
        for _ in range(n):
            k, = le("I")
            v = le(f"{k * dim}d")
            pol.append([[v[j], v[j + 1]] for j in range(0, k * dim, dim)])
        return [pol], i
    if base in (4, 5, 6, 7):      # coleções: ficam os polígonos; pontos e linhas soltas não têm área
        r = []
        for _ in range(n):
            p, i = _wkb(b, i)
            r += p
        return r, i
    raise ValueError(f"geometria do tipo {tipo} não esperada")


class FonteArquivo:
    """Lê um arquivo ou uma pasta. Serve para quando o serviço oficial só puder ser usado por uma pessoa."""
    def __init__(self, caminho, municipios=()):
        self.so = set(municipios)
        if os.path.isdir(caminho):
            self.arquivos = sorted(os.path.join(caminho, n) for n in os.listdir(caminho)
                                   if n.lower().endswith((".gpkg", ".geojson", ".json", ".zip", ".csv")))
        else:
            self.arquivos = [caminho]
        if not self.arquivos:
            raise SystemExit(f"Nenhum .gpkg, .geojson, .csv ou .zip em {caminho}")
        self.lotes = []
        self.formato = os.path.splitext(self.arquivos[0])[1].lstrip(".").lower()

    def _gpkg(self, p):
        c = sqlite3.connect(f"file:{urllib.parse.quote(os.path.abspath(p))}?mode=ro", uri=True)
        try:
            tabela, coluna = c.execute("SELECT table_name, column_name FROM gpkg_geometry_columns").fetchone()
            nomes = [x[1] for x in c.execute(f'PRAGMA table_info("{tabela}")')]
            for linha in c.execute(f'SELECT * FROM "{tabela}"'):
                d = dict(zip(nomes, linha))
                g, geom = d.pop(coluna, None), None
                if g and not g[3] & 0x10:
                    env = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[g[3] >> 1 & 7]
                    geom = {"type": "MultiPolygon", "coordinates": _wkb(g, 8 + env)[0]}
                yield d, geom
        finally:
            c.close()

    def _shp(self, p, quer=None):
        """Shapefile compactado (.zip), o formato em que o Sicar publicava até 2026. O índice .shx diz onde começa cada desenho:
        arquivos editados podem ter sobras no meio. quer(campos) = False pula o registro sem abrir o desenho."""
        with zipfile.ZipFile(p) as z:
            nomes = {n[-4:].lower(): n for n in z.namelist()}
            dbf, shp, shx = z.read(nomes[".dbf"]), z.read(nomes[".shp"]), z.read(nomes[".shx"]) if ".shx" in nomes else None
        n, cab, larg = struct.unpack("<IHH", dbf[4:12])
        campos, o = [], 32
        while dbf[o] != 13:
            campos.append((dbf[o:o + 11].split(b"\0")[0].decode(), chr(dbf[o + 11]), dbf[o + 16]))
            o += 32
        pos = 100
        for i in range(n):
            q, d = cab + i * larg + 1, {}
            for nome, tipo, tam in campos:
                b, q = dbf[q:q + tam], q + tam
                try:
                    v = b.decode("utf-8").strip()
                except UnicodeDecodeError:
                    v = b.decode("latin-1").strip()
                d[nome] = f"{v[:4]}-{v[4:6]}-{v[6:]}" if tipo == "D" and len(v) == 8 else v or None
            if shx:
                pos = struct.unpack(">I", shx[100 + 8 * i:104 + 8 * i])[0] * 2
            tam = struct.unpack(">I", shp[pos + 4:pos + 8])[0] * 2
            if quer and not quer(d):
                pos += 8 + tam
                continue
            b, pos = shp[pos + 8:pos + 8 + tam], pos + 8 + tam
            geom = None
            if struct.unpack("<I", b[:4])[0] in (5, 15, 25):       # polígono simples, com altitude ou com medida: o começo é igual
                partes, pontos = struct.unpack("<II", b[36:44])
                ini = [*struct.unpack(f"<{partes}I", b[44:44 + 4 * partes]), pontos]
                xy = struct.unpack(f"<{2 * pontos}d", b[44 + 4 * partes:44 + 4 * partes + 16 * pontos])
                pols = []
                for j in range(partes):
                    anel = [[xy[2 * k], xy[2 * k + 1]] for k in range(ini[j], ini[j + 1])]
                    # No shapefile, contorno externo gira no sentido horário; buraco, no contrário.
                    horario = sum((b2[0] - a2[0]) * (b2[1] + a2[1]) for a2, b2 in zip(anel, anel[1:])) >= 0
                    if horario or not pols:
                        pols.append([anel])
                    else:
                        pols[-1].append(anel)
                geom = {"type": "MultiPolygon", "coordinates": pols}
            yield d, geom

    def _csv(self, p):
        """Cópia em CSV com o desenho em WKB (base64), como a consulta à Base dos Dados devolve."""
        csv.field_size_limit(sys.maxsize)
        with open(p, encoding="utf-8-sig", newline="") as f:
            for d in csv.DictReader(f):
                w = d.pop("wkb", None)
                yield {k: v or None for k, v in d.items()}, (
                    {"type": "MultiPolygon", "coordinates": _wkb(base64.b64decode(w))[0]} if w else None)

    def total(self):
        if self.so:
            return sum(1 for _ in self._itens())
        n = 0
        for p in self.arquivos:
            if p.lower().endswith(".zip"):
                n += sum(1 for _ in self._shp(p))
            elif p.lower().endswith(".csv"):
                csv.field_size_limit(sys.maxsize)
                with open(p, encoding="utf-8-sig", newline="") as f:
                    n += sum(1 for _ in csv.reader(f)) - 1
            elif p.lower().endswith(".gpkg"):
                c = sqlite3.connect(f"file:{urllib.parse.quote(os.path.abspath(p))}?mode=ro", uri=True)
                n += c.execute('SELECT count(*) FROM "%s"' % c.execute("SELECT table_name FROM gpkg_geometry_columns").fetchone()[0]).fetchone()[0]
                c.close()
            else:
                n += len(json.load(open(p, encoding="utf-8"))["features"])
        return n

    def _itens(self):
        for p in self.arquivos:
            q = p.lower()
            itens = self._gpkg(p) if q.endswith(".gpkg") else self._shp(p) if q.endswith(".zip") else self._csv(p) if q.endswith(".csv") else (
                (f["properties"], f.get("geometry")) for f in json.load(open(p, encoding="utf-8"))["features"])
            for d, g in itens:
                if not self.so or str(d.get("cod_imovel") or "")[3:10] in self.so:
                    yield d, g

    def ler(self):
        for p in self.arquivos:
            with open(p, "rb") as f:
                self.lotes.append(hashlib.file_digest(f, "sha256").hexdigest())
        for d, g in self._itens():
            yield {**dict.fromkeys(CAMPOS_FONTE), **{NOVO.get(k, k): v for k, v in d.items() if NOVO.get(k, k) in CAMPOS_FONTE}}, g
