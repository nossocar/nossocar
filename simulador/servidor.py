"""Imita o WFS do Sicar (paginação, ordenação, filtro, falhas) para testar o leitor de verdade."""
import bisect
import json
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from .dados import feature


class Servidor:
    def __init__(self, imoveis=(), repetidos=()):
        self.falhas = 0            # próximas N respostas dão erro 503
        self.fora = False          # tudo dá erro
        self.corta = None          # finge que a base acabou depois de N registros, sem avisar
        self.pedidos = 0
        self.usar(imoveis, repetidos)
        dono = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                dono.pedidos += 1
                if dono.fora or dono.falhas > 0:
                    dono.falhas -= 1
                    self.send_response(503)
                    self.end_headers()
                    return
                b = dono.responder(parse_qs(urlparse(self.path).query))
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                self.wfile.write(b)

        self.http = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.http.server_port}/geoserver/sicar/ows"
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    def usar(self, imoveis, repetidos=()):
        self.itens = sorted([*imoveis, *repetidos], key=lambda f: f["cod_imovel"])
        self.chaves = [f["cod_imovel"] for f in self.itens]

    def responder(self, q):
        m = re.search(r"cod_imovel ?> ?'([^']+)'", q.get("cql_filter", [""])[0])
        i = bisect.bisect_right(self.chaves, m.group(1)) if m else 0
        lim = self.corta if self.corta is not None else len(self.itens)
        pag = self.itens[i:min(i + int(q["count"][0]), lim)] if i < lim else []
        return json.dumps({"type": "FeatureCollection", "features": [feature(f) for f in pag],
                           "numberMatched": len(self.itens), "numberReturned": len(pag)}).encode()

    def fechar(self):
        self.http.shutdown()
