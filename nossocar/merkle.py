"""Árvore de Merkle (RFC 6962: prefixo 00 na folha, 01 no nó).

registro -> partição -> município -> publicação. Quem tem um registro e o caminho
de provas recalcula a raiz publicada; se um só caractere mudou, a raiz não bate.
"""
import hashlib


def folha(dado):
    return hashlib.sha256(b"\x00" + (dado if isinstance(dado, bytes) else dado.encode())).digest()


def no(a, b):
    return hashlib.sha256(b"\x01" + a + b).digest()


def raiz(folhas):
    if not folhas:
        return hashlib.sha256(b"").digest()
    n = list(folhas)
    while len(n) > 1:
        n = [no(n[i], n[i + 1]) if i + 1 < len(n) else n[i] for i in range(0, len(n), 2)]
    return n[0]


def prova(folhas, i):
    """Lista de [lado, hash]; lado 'e' = o vizinho entra à esquerda."""
    n, p = list(folhas), []
    while len(n) > 1:
        j = i ^ 1
        if j < len(n):
            p.append(["e" if j < i else "d", n[j].hex()])
        n = [no(n[k], n[k + 1]) if k + 1 < len(n) else n[k] for k in range(0, len(n), 2)]
        i //= 2
    return p


def aplicar(h, caminho):
    for lado, v in caminho:
        v = bytes.fromhex(v)
        h = no(v, h) if lado == "e" else no(h, v)
    return h
