"""Carimbo de tempo de terceiros (RFC 3161), sem biblioteca externa.

O diário já prova que o passado não foi editado. O carimbo prova QUANDO ele existia: uma autoridade externa
assina o hash da última linha com a hora dela. Nem quem publica consegue criar um carimbo com data antiga.
A assinatura completa é conferida com o OpenSSL (o comando está em docs/ARQUITETURA.md); aqui conferimos que o
carimbo é deste diário e lemos a data."""
import hashlib
import json
import os
import re
import secrets
import time
import urllib.request

AUTORIDADE = os.environ.get("NOSSOCAR_CARIMBO_URL", "https://freetsa.org/tsr")
_SHA256 = bytes.fromhex("300d06096086480165030402010500")      # AlgorithmIdentifier de SHA-256


def _der(tag, corpo):
    n = len(corpo)
    tam = bytes([n]) if n < 128 else (lambda b: bytes([0x80 | len(b)]) + b)(n.to_bytes((n.bit_length() + 7) // 8, "big"))
    return bytes([tag]) + tam + corpo


def pedido(hash_hex, nonce=None):
    nonce = secrets.randbits(63) if nonce is None else nonce
    marca = _der(0x30, _SHA256 + _der(0x04, bytes.fromhex(hash_hex)))
    return _der(0x30, _der(0x02, b"\x01") + marca + _der(0x02, nonce.to_bytes(9, "big").lstrip(b"\0") or b"\0")
                + _der(0x01, b"\xff"))


def ler(resposta, hash_hex):
    """Data do carimbo (texto ISO, UTC) se ele for mesmo deste hash; senão, None."""
    marca = _SHA256 + _der(0x04, bytes.fromhex(hash_hex))
    i = resposta.find(marca)
    m = re.search(rb"\x18[\x0f-\x17](\d{14})(?:\.\d+)?Z", resposta[i:i + 200]) if i >= 0 else None
    if not m:
        return None
    t = m[1].decode()
    return f"{t[:4]}-{t[4:6]}-{t[6:8]}T{t[8:10]}:{t[10:12]}:{t[12:]}Z"


def pedir(h, url=AUTORIDADE, vezes=3, espera=5):
    """Pede à autoridade que assine a hora deste hash. Devolve (hora, resposta), ou (None, None) se ela não respondeu."""
    req = urllib.request.Request(url, pedido(h), {"Content-Type": "application/timestamp-query"})
    for n in range(vezes):
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                resposta = r.read()
            quando = ler(resposta, h)
            if quando:
                return quando, resposta
        except OSError:
            pass
        if n < vezes - 1:
            time.sleep(espera * (n + 1))
    return None, None


def carimbar(v1, url=AUTORIDADE, vezes=3, espera=5):
    """Carimba a última linha do diário. Tenta `vezes`. Sem rede ou sem resposta válida, devolve None: a publicação não depende disso, e o carimbo
    da linha seguinte cobre esta também, porque cada linha carrega a impressão digital da anterior."""
    linhas = open(os.path.join(v1, "diario.txt"), encoding="utf-8").read().splitlines()
    pa = os.path.join(v1, "atual.json")
    atual = json.load(open(pa, encoding="utf-8"))
    if any(c[0] == len(linhas) for c in atual.get("carimbos", [])):
        return dict(atual["carimbos"])[len(linhas)]
    quando, resposta = pedir(hashlib.sha256(linhas[-1].encode()).hexdigest(), url, vezes, espera)
    if quando:
        os.makedirs(os.path.join(v1, "carimbos"), exist_ok=True)
        with open(os.path.join(v1, "carimbos", f"{len(linhas):06d}.tsr"), "wb") as f:
            f.write(resposta)
        atual["carimbos"] = atual.get("carimbos", []) + [[len(linhas), quando]]
        with open(pa, "w", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps(atual, ensure_ascii=False, separators=(",", ":")) + "\n")
    return quando
