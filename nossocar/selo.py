"""O selo: uma corrente curta, um elo por publicação, com a hora de cada elo assinada por uma autoridade externa.

O diário anota a leitura do Sicar. O selo vem depois, quando a conferência com as listas públicas (credito.py) termina, e cobre tudo o que a página
responde sobre um imóvel: o registro (raiz), a conferência do município dele (credito) e o próprio diário. É o que vai dentro do comprovante: com ele,
o arquivo se confere sozinho, mesmo que este site não exista mais.

Arquivos em v1/: selos.txt (um elo por linha, cada um com o hash do anterior), selos/{n}.tsr (a resposta da autoridade) e selo.json (o último, pronto
para a página)."""
import base64
import json
import os
from datetime import datetime, timezone

from . import carimbo, merkle
from .modelo import sha
from .publicar import folha_municipio


def raiz_credito(c):
    """A raiz da conferência com as listas públicas: uma folha por município, com o hash do arquivo dele."""
    return merkle.raiz([folha_municipio(m[0], m[1]) for m in c["municipios"]]).hex()


def _ler(v1, nome, padrao=None):
    p = os.path.join(v1, nome)
    if not os.path.exists(p):
        return padrao
    with open(p, encoding="utf-8") as f:
        return f.read()


def selar(v1, agora=None, **rede):
    """Acrescenta um elo, se algo mudou desde o último, e pede o carimbo. Sem resposta da autoridade, o elo fica sem hora própria e o seguinte cobre este.
    Devolve o que foi para selo.json, ou None se a conferência não é desta publicação."""
    atual, c = json.loads(_ler(v1, "atual.json")), json.loads(_ler(v1, "credito.json", "null"))
    man = json.loads(_ler(v1, f"publicacoes/{atual['publicacao']:06d}.json"))
    if not c or c["raiz"] != man["raiz"]:
        return None
    linhas = (_ler(v1, "selos.txt", "") or "").splitlines()
    novo = {"publicacao": atual["publicacao"], "data": man["data"], "uf": man["uf"], "raiz": man["raiz"], "credito": raiz_credito(c),
            "ibama_em": c["total"].get("ibama_em"), "medido": bool(c["total"].get("medido")), "app": bool(c["total"].get("recompor")), "diario": atual["diario"]}
    ultimo = json.loads(linhas[-1]) if linhas else None
    if not ultimo or any(ultimo.get(k) != v for k, v in novo.items()):
        em = (agora or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ")
        linhas.append(json.dumps({"seq": len(linhas) + 1, "em": em, **novo, "anterior": sha(linhas[-1]) if linhas else "0" * 64}, ensure_ascii=False, separators=(",", ":")))
        with open(os.path.join(v1, "selos.txt"), "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(linhas) + "\n")
    p = os.path.join(v1, "selos", f"{len(linhas):06d}.tsr")
    if os.path.exists(p):
        with open(p, "rb") as f:
            resposta = f.read()
        quando = carimbo.ler(resposta, sha(linhas[-1]))
    else:
        quando, resposta = carimbo.pedir(sha(linhas[-1]), **rede)
        if quando:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "wb") as f:
                f.write(resposta)
    s = {"n": len(linhas), "linha": linhas[-1], "quando": quando, "tsr": base64.b64encode(resposta).decode() if quando else None}
    with open(os.path.join(v1, "selo.json"), "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(s, ensure_ascii=False, separators=(",", ":")) + "\n")
    return s


def conferir(linhas, tsr):
    """Erros na corrente. tsr(n) devolve os bytes do carimbo n ou levanta OSError se ele não existe."""
    erros, ant = [], "0" * 64
    for n, l in enumerate(linhas, 1):
        e = json.loads(l)
        if e["seq"] != n or e["anterior"] != ant:
            erros.append(f"selo {n}: a corrente está quebrada")
        ant = sha(l)
        try:
            b = tsr(n)
        except OSError:
            continue            # a autoridade não respondeu nesse dia: o elo seguinte cobre este
        if not carimbo.ler(b, ant):
            erros.append(f"selo {n}: o carimbo não é deste elo")
    return erros
