"""Ciclo completo: ler, conferir, comparar, publicar e registrar. Sem nenhuma etapa manual."""
import gzip
import hashlib
import json
import math
import os
import re
import shutil
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor

from . import VERSAO, cruzamento, merkle
from .diferencas import comparar, merece_atencao
from .fonte import FonteIndisponivel
from .modelo import CAMPOS_FONTE, canonico, codigo_ibge_do, sha, texto
from .perfis import agrupar
from .qualidade import espalhar
from .publicar import folha_municipio, gravar, ler_particoes, processar

ZERO = "0" * 64
LIMITE_ATENCAO = 300


def assinatura_do_codigo():
    aqui = os.path.dirname(__file__)
    return sha("".join(sha(open(os.path.join(aqui, n), "rb").read()) for n in sorted(os.listdir(aqui))
                       if n.endswith(".py")))


def ler_json(caminho):
    with open(caminho, encoding="utf-8") as f:
        return json.load(f)


def ler_diario(v1):
    p = os.path.join(v1, "diario.txt")
    return open(p, encoding="utf-8").read().splitlines() if os.path.exists(p) else []


def registrar(v1, entrada, atual):
    """Acrescenta uma linha ao diário. Cada linha carrega o hash da anterior."""
    linhas = ler_diario(v1)
    linha = canonico({"seq": len(linhas) + 1, **entrada, "anterior": sha(linhas[-1]) if linhas else ZERO})
    linhas.append(linha)
    gravar(os.path.join(v1, "diario.txt"), "\n".join(linhas) + "\n")
    atual = {**atual, "diario": sha(linha), "execucoes": len(linhas), "ultima_execucao": entrada["data"],
             "ultimo_resultado": entrada["resultado"]}
    tmp = os.path.join(v1, "atual.json.tmp")
    gravar(tmp, canonico(atual) + "\n")
    os.replace(tmp, os.path.join(v1, "atual.json"))
    return json.loads(linha)


def disjuntor(cfg, contagem, lidos, anunciado, anterior):
    m = []
    if not lidos:
        return ["a fonte respondeu sem nenhum registro"]
    if anunciado is not None and abs(anunciado - lidos) > cfg["leitura_incompleta"] * anunciado:
        m.append(f"leitura incompleta: a fonte anunciou {anunciado} registros e entregou {lidos}")
    if anterior:
        if lidos < anterior["total"] * (1 - cfg["queda_total"]):
            m.append(f"a base encolheu de {anterior['total']} para {lidos} registros")
        for i in anterior["municipios"]:
            novo = contagem.get(i["ibge"], 0)
            if i["n"] >= cfg["minimo_municipio"] and novo < i["n"] * (1 - cfg["queda_municipio"]):
                m.append(f"{i['nome']} caiu de {i['n']} para {novo} registros")
    return m[:8]


def atualizar(cfg, saida, fonte, hoje, simulado=False, processos=None, aceitar=None, nota=None, prodes=None):
    inicio = time.time()
    v1 = os.path.join(saida, "v1")
    os.makedirs(v1, exist_ok=True)
    pa = os.path.join(v1, "atual.json")
    atual = ler_json(pa) if os.path.exists(pa) else {"formato": 1, "uf": cfg["uf"], "simulado": simulado,
                                                     "publicacao": 0, "manifesto": None}
    num, lido_antes = atual["publicacao"], atual.get("lido")
    anterior = ler_json(os.path.join(v1, "publicacoes", f"{num:06d}.json")) if num else None
    execucao = os.environ.get("NOSSOCAR_EXECUCAO")

    ficha = getattr(fonte, "ficha", None) or {}
    if ficha.get("ate"):        # a que horas o Sicar foi lido: é o que o site mostra
        atual = {**atual, "lido": ficha["ate"]}

    def fim(resultado, motivos=(), lidos=0, at=None, **mais):
        at = atual if at is None else at
        if resultado in ("fonte_indisponivel", "bloqueada"):
            at = {k: v for k, v in at.items() if k != "lido"} | ({"lido": lido_antes} if lido_antes else {})
        return registrar(v1, {"data": hoje, "resultado": resultado, "lidos": lidos, "motivos": list(motivos),
                              "segundos": round(time.time() - inicio), "execucao": execucao, **mais}, at)

    with tempfile.TemporaryDirectory(prefix="nossocar-") as tmp:
        # 1. Ler tudo para o disco, separado por município, só com os campos permitidos.
        nomes, contagem, lidos, sem_codigo = {}, {}, 0, 0      # nomes: votos por município
        abertos = {}
        try:
            anunciado = fonte.total()
            for props, geom in fonte.ler():
                lidos += 1
                props = {c: props.get(c) for c in CAMPOS_FONTE}
                ibge = codigo_ibge_do(str(props["cod_imovel"] or ""))
                if not re.fullmatch(r"\d{7}", ibge):
                    sem_codigo += 1
                    continue
                contagem[ibge] = contagem.get(ibge, 0) + 1
                # O nome vem do código IBGE quando a fonte o informa; senão, da maioria dos registros.
                nome = texto(props["municipio"]) or ibge
                peso = 10 ** 9 if str(props["cod_municipio_ibge"]) == ibge else 1
                votos = nomes.setdefault(ibge, {})
                votos[nome] = votos.get(nome, 0) + peso
                abertos.setdefault(ibge, []).append(json.dumps([props, geom], ensure_ascii=False))
                if len(abertos[ibge]) >= 500:
                    _descarregar(tmp, ibge, abertos)
        except FonteIndisponivel as e:
            return fim("fonte_indisponivel", [str(e)[:300]], lidos)
        nomes = {i: max(sorted(v), key=v.get) for i, v in nomes.items()}
        for ibge in list(abertos):
            _descarregar(tmp, ibge, abertos)

        # 2. Disjuntor: na dúvida, não publica.
        motivos = disjuntor(cfg["disjuntor"], contagem, lidos, anunciado, anterior)
        if motivos and not aceitar:
            return fim("bloqueada", motivos, lidos)

        # 3. Processar municípios em paralelo. Se a fonte mudou de formato, só conta o que tem data oficial.
        formato = getattr(fonte, "formato", None)
        trocou = bool(anterior) and anterior["fonte"].get("formato") not in (None, formato)
        desde = anterior["data"] if trocou else None
        preparo = os.path.join(tmp, "preparo")
        tarefas = [(i, nomes.get(i, i), os.path.join(tmp, i + ".jsonl"), v1, preparo,
                    cfg["particao"]["registros_por_arquivo"], hoje, anterior is None,
                    max(20, cfg["particao"]["imoveis_no_panorama"] // len(contagem)), desde, os.path.join(tmp, "divisas")) for i in sorted(contagem)]
        tarefas.sort(key=lambda t: -contagem[t[0]])
        with ProcessPoolExecutor(processos) as ex:
            list(ex.map(espalhar, [(t[0], t[2], t[10]) for t in tarefas]))
            res = sorted(ex.map(processar, tarefas), key=lambda r: r["ibge"])
        quarentena = {"código fora do padrão": sem_codigo} if sem_codigo else {}
        for r in res:
            for k, v in r["quarentena"].items():
                quarentena[k] = quarentena.get(k, 0) + v
        if sum(quarentena.values()) > cfg["disjuntor"]["quarentena"] * lidos:
            return fim("bloqueada", [f"{sum(quarentena.values())} linhas recusadas de {lidos}"], lidos)
        res = [r for r in res if r["n"]]
        raiz = merkle.raiz([folha_municipio(r["ibge"], r["raiz"]) for r in res]).hex()
        if anterior and raiz == anterior["raiz"]:
            return fim("sem_mudanca", (), lidos, publicacao=num)

        # Mudança em massa costuma ser troca de regra na fonte, não vida real: pede confirmação de uma pessoa.
        trocas = sum(1 for r in res for e in r["eventos"] if e[1] == "situacao")
        if trocas > cfg["disjuntor"]["mudanca_em_massa"] * lidos and not aceitar:
            return fim("bloqueada", [f"{trocas} de {lidos} registros mudaram de situação de uma vez"], lidos)

        # 4. Montar a publicação.
        num += 1
        grupo, grupos = agrupar({r["ibge"]: [_log(r["mediana"]), sum(r["matriz"][s * 4 + p] for s in range(4) for p in (0, 1)) / r["n"],
                                             sum(r["matriz"][4:12]) / r["n"], r["com_alerta"] / r["n"]] for r in res})
        saiu = {i["ibge"]: i for i in anterior["municipios"]} if anterior else {}
        for r in res:
            saiu.pop(r["ibge"], None)
        sem_data = 0
        for r in res:
            sem_data += sum(e[1] == "sem_data" for e in r["eventos"])
            r["eventos"] = [e for e in r["eventos"] if e[1] != "sem_data"]
        contas, atencao, panorama, recortes = {}, [], {}, []
        somem = [{"ibge": i, "eventos": comparar(ler_particoes(os.path.join(v1, "imoveis", i)), {})} for i in saiu]
        for r in res + somem:
            ph = os.path.join(v1, "historico", r["ibge"] + ".json")
            hist = ler_json(ph) if os.path.exists(ph) else []
            for e in r["eventos"]:
                contas[e[1]] = contas.get(e[1], 0) + 1
                hist.append([num, *e])
                if merece_atencao(e):
                    atencao.append(e)
            pc = os.path.join(v1, "contornos", r["ibge"] + ".json")      # desenhos antigos, para a película do imóvel
            antigos = ler_json(pc) if os.path.exists(pc) else {}
            for c, desenho, a0, a1, fora, dentro in r.get("contornos", []):
                antigos.setdefault(c, []).append([num, desenho, a0, fora, dentro])
                recortes.append([c, fora, dentro, a0, a1])
            r["n_contornos"] = len(antigos)
            if antigos:
                gravar(os.path.join(preparo, "contornos", r["ibge"] + ".json"),
                       "{\n" + ",\n".join(f'"{c}":{canonico(antigos[c])}' for c in sorted(antigos)) + "\n}\n")
            if "pan" in r:          # máscara: bit k ligado = mudou há k publicações
                mascara = {}
                for h in hist:
                    if num - h[0] < 24:
                        mascara[h[1]] = mascara.get(h[1], 0) | 1 << num - h[0]
                panorama[r["ibge"]] = [[p, s, e, mascara.get(c, 0), i] for p, s, e, c, i in r["pan"]]
            gravar(os.path.join(preparo, "historico", r["ibge"] + ".json"),
                   "[\n" + ",\n".join(canonico(h) for h in hist) + "\n]\n" if hist else "[]\n")
        gravar(os.path.join(preparo, "panorama.json"), "{\n" + ",\n".join(f'"{k}":{canonico(v)}' for k, v in sorted(panorama.items())) + "\n}\n")
        satelite, vistos = None, []
        if prodes:              # a terra que saiu ou entrou, desde a primeira publicação, contra o desmatamento visto pelo INPE
            alvos = [(r["ibge"], preparo) for r in res if r["n_contornos"]]
            por = {}
            with ProcessPoolExecutor(processos, initializer=cruzamento.abrir, initargs=(prodes,)) as ex:
                for ibge, linhas in ex.map(cruzamento.municipio, alvos, chunksize=2):
                    por[ibge] = len(linhas)
                    vistos += linhas
                    if linhas:
                        gravar(os.path.join(preparo, "cruzamentos", ibge + ".json"), "[\n" + ",\n".join(canonico(x) for x in linhas) + "\n]\n")
            for r in res:
                r["n_satelite"] = por.get(r["ibge"], 0)
            vistos.sort(key=lambda x: (-x[2], x[0], x[1]))
            fora = [x for x in vistos if x[2] >= cruzamento.MINIMO]
            with open(prodes, "rb") as f:
                satelite = {"fonte": "PRODES/INPE", "arquivo": hashlib.file_digest(f, "sha256").hexdigest(), "desde": cruzamento.DESDE,
                            "n": len(fora), "fora_m2": sum(x[2] for x in fora), "saiu_m2": sum(x[5] for x in fora)}
        recortes.sort(key=lambda c: (-c[1], c[0]))
        atencao.sort(key=lambda e: (-abs((e[3] or 0) - (e[2] or 0)) if e[1] in ("area", "saiu") else 0, e[0]))
        gravar(os.path.join(preparo, "mudancas", f"{num:06d}.json"), canonico({
            "publicacao": num, "data": hoje, "contas": contas,
            "fluxo": [sum(r["saidas"] for r in res), sum(r["entradas"] for r in res)], "atencao_total": len(atencao),
            "saidas": {r["ibge"]: r["saidas"] for r in res if r["saidas"]},
            "dono": {r["ibge"]: r["dono"] for r in res if any(r["dono"])},          # esperavam o dono: [saíram, entraram, foram cancelados]
            "atencao": atencao[:LIMITE_ATENCAO],
            "contornos": {"n": len(recortes), "saiu_m2": sum(c[1] for c in recortes), "entrou_m2": sum(c[2] for c in recortes),
                          "maiores": recortes[:LIMITE_ATENCAO]},
            **({"satelite": {**satelite, "maiores": vistos[:LIMITE_ATENCAO]}} if satelite else {}),
            "municipios": {r["ibge"]: len(r["eventos"]) for r in res if r["eventos"]}}) + "\n")

        arquivos = {}
        for pasta, _, fs in os.walk(preparo):
            for f in fs:
                p = os.path.join(pasta, f)
                b = open(p, "rb").read()
                arquivos[os.path.relpath(p, preparo).replace(os.sep, "/")] = [sha(b), len(b)]
        lista = "{\n" + ",\n".join(f"{canonico(k)}:{canonico(arquivos[k])}" for k in sorted(arquivos)) + "\n}\n"
        gravar(os.path.join(preparo, "publicacoes", f"{num:06d}-arquivos.json"), lista)
        regras = {}
        for r in res:
            for k, v in r["regras"].items():
                regras[k] = regras.get(k, 0) + v
        manifesto = canonico({
            "publicacao": num, "data": hoje, "uf": cfg["uf"], "simulado": simulado, "nota": nota,
            "recorte": len(getattr(fonte, "so", ())), "raiz": raiz,
            "total": sum(r["n"] for r in res), "area_m2": sum(r["area_m2"] for r in res),
            "fonte": {"formato": formato, "trocou": trocou, "anunciado": anunciado, "lidos": lidos, "lotes": len(fonte.lotes),
                      "raiz_dos_lotes": merkle.raiz([merkle.folha(x) for x in fonte.lotes]).hex(),
                      **({"composicao": fonte.composicao()} if hasattr(fonte, "composicao") else {})},
            "software": {"versao": VERSAO, "codigo": assinatura_do_codigo(), "commit": os.environ.get("GITHUB_SHA")},
            "quarentena": quarentena, "datas_lembradas": sum(r["lembradas"] for r in res), "sem_data": sem_data, "regras": regras, "mudancas": contas, "atencao": len(atencao),
            "arquivos": {"n": len(arquivos), "bytes": sum(a[1] for a in arquivos.values()), "lista": sha(lista)},
            "grupos": grupos, **({"satelite": satelite} if satelite else {}),
            "municipios": [{**{k: r[k] for k in ("ibge", "nome", "n", "raiz", "area_m2", "area_max", "matriz",
                                                 "com_alerta", "x", "y", "mf_ha", "fila")}, "grupo": grupo[r["ibge"]], "contornos": r["n_contornos"],
                            **({"satelite": r["n_satelite"]} if satelite else {})}
                           for r in res]}) + "\n"
        gravar(os.path.join(preparo, "publicacoes", f"{num:06d}.json"), manifesto)

        # 5. Trocar a versão no ar. O ponteiro atual.json é o último a mudar.
        for r in res:
            shutil.rmtree(os.path.join(v1, "imoveis", r["ibge"]), ignore_errors=True)
        for i in saiu:
            shutil.rmtree(os.path.join(v1, "imoveis", i), ignore_errors=True)
            for d in ("municipios", "mapas"):
                p = os.path.join(v1, d, i + ".json")
                if os.path.exists(p):
                    os.remove(p)
        shutil.rmtree(os.path.join(v1, "cruzamentos"), ignore_errors=True)     # refeito inteiro a cada publicação
        shutil.copytree(preparo, v1, dirs_exist_ok=True)
        _guardar_trocas(os.path.join(saida, "trocas"), num, [x for r in res for x in r["trocas"]])
        novo = {**atual, "publicacao": num, "manifesto": sha(manifesto), "data": hoje}
        mais = {"aceite": aceitar} if aceitar else {}
        return fim("publicada", motivos, lidos, novo, publicacao=num, manifesto=sha(manifesto), **mais)


def _guardar_trocas(pasta, num, l):
    """Os envios que deixaram de valer nesta publicação, para a história crescer sem perguntar ao Sicar (ver nossocar/historia.py). Não vai para o site."""
    os.makedirs(pasta, exist_ok=True)
    with open(os.path.join(pasta, f"{num:06d}.json.gz"), "wb") as f:
        f.write(gzip.compress(("[\n" + ",\n".join(canonico(x) for x in sorted(l)) + "\n]\n").encode(), 9, mtime=0))


def _descarregar(tmp, ibge, abertos):
    with open(os.path.join(tmp, ibge + ".jsonl"), "a", encoding="utf-8") as f:
        f.write("\n".join(abertos.pop(ibge)) + "\n")


def _log(v):
    return math.log(max(v, 1))
