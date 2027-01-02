import argparse
import csv
import json
import os
import sys
import tomllib
from datetime import date, datetime

from . import amostra as am
from . import geo
from . import coletor, consulta, credito, funcionamento, historia, mudancas, origem, prodes, restricoes, verde
from .carimbo import carimbar
from .selo import selar
from .carteira import acompanhar, ler_lista
from .empacotar import empacotar, estado, portal, regiao
from .fonte import FonteArquivo, FonteLeitura, FonteWFS
from .modelo import COLUNAS, GEOM, porte, PORTES, MOD
from .pipeline import atualizar
from .verificar import abrir_comprovante, ausencia_ok, comprovante_ok, leitor, verificar


LIMITE_SITE = 950_000_000     # a hospedagem gratuita aceita até 1 GB por site


def main():
    p = argparse.ArgumentParser(prog="nossocar", description="NossoCAR")
    s = p.add_subparsers(dest="cmd", required=True)
    a = s.add_parser("atualizar", help="lê a fonte e publica uma nova versão se algo mudou")
    a.add_argument("--config", default="config/nossocar.toml")
    a.add_argument("--prodes", help="arquivo do comando prodes, para cruzar a terra que saiu com o desmatamento visto por satélite")
    a.add_argument("--uf", help="estado a ler, no lugar do que está na configuração")
    a.add_argument("--saida", default="publico")
    a.add_argument("--data", default=date.today().isoformat())
    a.add_argument("--arquivo", help="GPKG ou GeoJSON oficial, ou pasta com vários, no lugar do serviço")
    a.add_argument("--mudancas", nargs="*", default=[], help="leituras do dia e repassos feitos depois da leitura completa dada em --arquivo")
    a.add_argument("--nota", help="origem dos dados, mostrada no site")
    a.add_argument("--municipios", nargs="*", default=[], help="só estes códigos do IBGE (recorte de um arquivo maior)")
    a.add_argument("--aceitar", metavar="MOTIVO", help="publica apesar do disjuntor; o motivo fica no diário")
    a = s.add_parser("verificar", help="confere hashes, raízes e diário")
    a.add_argument("origem", nargs="?", default="publico")
    a.add_argument("--amostra", type=int)
    a.add_argument("--maximo-dias", type=int, help="falha se a última execução for mais antiga que isso")
    a = s.add_parser("comprovante", help="confere um comprovante ou um relatório em PDF (arquivo .html, .json ou .pdf)")
    a.add_argument("arquivo")
    a = s.add_parser("origem", help="diz se os contornos de um GeoJSON saíram do site do NossoCAR, pela marca de origem")
    a.add_argument("arquivo")
    a.add_argument("--medidas", metavar="SAIDA", help="grava as medidas de cada contorno, para conferir no banco a marca da API")
    a = s.add_parser("carimbar", help="pede a uma autoridade externa um carimbo de tempo da última linha do diário")
    a.add_argument("origem", nargs="?", default="publico")
    a = s.add_parser("selar", help="acrescenta um elo à corrente dos selos, com a hora assinada por uma autoridade externa (ver selo.py)")
    a.add_argument("origem")
    a = s.add_parser("empacotar", help="junta site e dados em poucos arquivos, para hospedagem com limite de quantidade")
    a.add_argument("destino")
    a.add_argument("--origem", default="publico")
    a.add_argument("--web", default="web")
    a = s.add_parser("ler", help="lê estados no Sicar, de um computador no Brasil, e guarda as respostas para a nuvem processar")
    a.add_argument("ufs", nargs="*", help="siglas; sem nenhuma, o país inteiro")
    a.add_argument("--config", default="config/nossocar.toml")
    a.add_argument("--pasta", default="leituras")
    a.add_argument("--enviar", action="store_true", help="entrega ao repositório da região e pede a publicação (precisa do gh conectado)")
    a = s.add_parser("acompanhar", help="lê só o que mudou no Sicar desde a última vez (roda no GitHub, que assina o pedido)")
    a.add_argument("pasta", help="onde ficam as leituras: o ramo mudancas")
    a.add_argument("ufs", nargs="*", help="siglas; sem nenhuma, o país inteiro")
    a.add_argument("--config", default="config/nossocar.toml")
    a.add_argument("--atraso", type=float, default=0, help="pula o estado lido há menos horas que isso")
    a.add_argument("--repasso", metavar="BASES", help="em vez da leitura do dia, compara o estado inteiro com a nossa cópia; BASES tem as leituras completas")
    a = s.add_parser("consulta", help="lê na Consulta Pública do CAR os cruzamentos, a APP a recompor e os mapas de referência, se o governo recarregou os dados")
    a.add_argument("pasta")
    a.add_argument("--config", default="config/nossocar.toml")
    a.add_argument("--forcar", action="store_true", help="lê de novo mesmo sem recarga")
    a = s.add_parser("pendentes", help="diz quais estados têm leitura mais nova que a publicação, em JSON")
    a.add_argument("indice")
    a.add_argument("diarios")
    a.add_argument("ufs", help="lista em JSON")
    a = s.add_parser("vencidos", help="diz quais estados perderam a vez na conferência completa da semana, do mais antigo ao mais novo")
    a.add_argument("indice")
    a.add_argument("--config", default="config/nossocar.toml")
    a = s.add_parser("historia", help="os envios anteriores de cada cadastro: conta, copia uma vez só, junta os do dia e monta o site")
    a.add_argument("passo", choices=["contar", "copiar", "declarado", "crescer", "site"])
    a.add_argument("pasta")
    a.add_argument("o_que", nargs="*", help="copiar: um estado. declarado: uma camada. crescer: um estado e a pasta das trocas. site: o destino e os estados")
    a.add_argument("--minutos", type=float, default=60)
    a.add_argument("--n", type=int, default=historia.PAGINA)
    a.add_argument("--config", default="config/nossocar.toml")
    a = s.add_parser("prodes", help="baixa o desmatamento medido por satélite (INPE) de um estado")
    a.add_argument("uf")
    a.add_argument("destino")
    a = s.add_parser("prodes-extra", help="junta a vegetação não florestal e o ano corrente da Amazônia, dos arquivos de download do INPE")
    a.add_argument("destino")
    a.add_argument("arquivos", nargs="+")
    a = s.add_parser("credito", help="confere cada imóvel contra os itens públicos do Manual de Crédito Rural (MCR 2-9)")
    a.add_argument("origem", nargs="?", default="publico")
    a.add_argument("--prodes", required=True)
    a.add_argument("--temas", required=True, help="leitura dos cruzamentos que o Sicar calcula")
    a.add_argument("--lista", required=True, help="lista oficial do INPE, em CSV comprimido")
    a.add_argument("--extra", help="arquivo do comando prodes-extra, para os estados da Amazônia")
    a.add_argument("--restricoes", help="pasta do comando restricoes: embargos do Ibama e florestas públicas")
    a.add_argument("--protegidas", help="mapas do comando consulta: terras indígenas, unidades de conservação e quilombos")
    a.add_argument("--recompor", help="APP a recompor, do comando consulta")
    a = s.add_parser("restricoes", help="prepara os embargos do Ibama e as florestas públicas, sem dado pessoal")
    a.add_argument("embargos")
    a.add_argument("florestas")
    a.add_argument("pasta")
    a = s.add_parser("portal", help="monta o site principal, que lê os sites das regiões")
    a.add_argument("destino")
    a.add_argument("--web", default="web")
    a.add_argument("--config", default="config/nossocar.toml")
    a.add_argument("--dados", help="endereço das regiões, por exemplo https://nossocar.github.io: a entrada acende com os números de hoje")
    a.add_argument("--prodes", help="pasta com os arquivos do comando prodes: a ficha passa a mostrar onde o satélite viu a derrubada")
    a = s.add_parser("funcionamento", help="monta o calendário das leituras e publicações, para a página que mostra se tudo rodou")
    a.add_argument("destino")
    a.add_argument("--leituras", required=True, help="leituras.jsonl do ramo mudancas")
    a.add_argument("--diarios", required=True, help="pasta com UF.txt, o diário de cada estado")
    a.add_argument("--indice", help="indice.json do ramo mudancas: a última conferência completa de cada estado")
    a.add_argument("--manutencoes", help="manutencoes.jsonl do ramo mudancas: os dias em que o governo tirou o Sicar do ar")
    a.add_argument("--config", default="config/nossocar.toml")
    a = s.add_parser("regiao", help="monta o site de dados de uma região a partir das publicações de vários estados")
    a.add_argument("destino")
    a.add_argument("origens", nargs="*", help="publicações a incluir ou renovar; sem nenhuma, só refaz o índice")
    a = s.add_parser("exportar", help="exporta um município em GeoJSON ou CSV")
    a.add_argument("ibge")
    a.add_argument("--origem", default="publico")
    a.add_argument("--formato", choices=["geojson", "csv"], default="geojson")
    a = s.add_parser("carteira", help="acompanha uma lista de imóveis pedindo só blocos, nunca os códigos")
    a.add_argument("lista", help="arquivo de texto ou CSV com os códigos")
    a.add_argument("--origem", default="publico")
    a.add_argument("--desde", type=int, default=0, help="número da última publicação já revisada")
    a.add_argument("--saida", help="grava o relatório completo com as provas")
    a = s.add_parser("amostra", help="sorteia uma amostra que qualquer pessoa consegue refazer")
    a.add_argument("--origem", default="publico")
    a.add_argument("--municipio")
    a.add_argument("--situacao", nargs="*", default=[])
    a.add_argument("--porte", nargs="*", type=int, default=[])
    a.add_argument("--alerta")
    a.add_argument("--area-min", type=float)
    a.add_argument("--area-max", type=float)
    a.add_argument("--n", type=int)
    a.add_argument("--confianca", type=int, choices=[90, 95, 99], default=95)
    a.add_argument("--margem", type=float, default=0.05)
    a = s.add_parser("verde", help="guarda a reserva legal e as APP de mais alguns imóveis e monta o site do acervo (roda no repositório dados-ambientais)")
    a.add_argument("acervo")
    a.add_argument("site")
    a.add_argument("--config", default="config/nossocar.toml")
    a.add_argument("--dados", default="https://nossocar.github.io")
    a.add_argument("--minutos", type=float, default=50)
    a.add_argument("--megas", type=float, default=35, help="quanto a função pode entregar nesta noite")
    o = p.parse_args()

    if o.cmd == "origem":
        ms = origem.ler(o.arquivo)
        if o.medidas:
            with open(o.medidas, "w", encoding="utf-8") as f:
                json.dump(ms, f, separators=(",", ":"))
        r = origem.conferir(ms)
        print(f"{r['contornos']} contornos lidos. {r['na_marca']} começam no lugar da marca do site; por acaso seriam cerca de {r['ao_acaso']}.")
        print("O arquivo saiu do site do NossoCAR." if r["do_nossocar"] else "Não dá para dizer que saiu do site.")
        return 0 if r["do_nossocar"] else 1
    if o.cmd == "verde":
        cfg = tomllib.load(open(o.config, "rb"))["leitor"]
        r = verde.rodada(mudancas.Leitor(cfg["url"].rsplit("/", 1)[0] + "/verde/lote", mudancas.assinatura_do_github(), pausa=.1, tentativas=2, espera=6), o.dados, o.acervo, o.minutos, o.megas)
        n = verde.montar(o.acervo, o.site, {k: v for k, v in r.items() if k not in ("dificeis", "mexeu")})
        print(f"site: {n / 1e6:.1f} MB")
        with open(os.path.join(o.acervo, "noite.json"), "w", encoding="utf-8") as f:
            json.dump(r, f, ensure_ascii=False)
        return 1 if n > LIMITE_SITE else 0
    if o.cmd == "atualizar":
        cfg = tomllib.load(open(o.config, "rb"))
        cfg["uf"] = (o.uf or cfg["uf"]).upper()
        if o.arquivo and o.arquivo.endswith(".leitura.gz"):
            fonte = mudancas.FonteAcompanhada(o.arquivo, o.mudancas) if o.mudancas else FonteLeitura(o.arquivo)
            cfg["uf"], o.data = fonte.ficha["uf"], fonte.ficha["data"]
        else:
            fonte = FonteArquivo(o.arquivo, o.municipios) if o.arquivo else FonteWFS(cfg["fonte"], cfg["uf"])
        e = atualizar(cfg, o.saida, fonte, o.data, aceitar=o.aceitar, nota=o.nota, prodes=o.prodes)
        print(json.dumps(e, ensure_ascii=False, indent=1))
        # Bloqueio e fonte fora do ar terminam com código 3: o agendador abre um aviso.
        return 0 if e["resultado"] in ("publicada", "sem_mudanca") else 3
    if o.cmd == "ler":
        cfg = tomllib.load(open(o.config, "rb"))
        for uf in o.ufs or " ".join(coletor.REGIOES.values()).split():
            p = coletor.ler(cfg, uf, o.pasta)
            print(p)
            if o.enviar:
                coletor.enviar(p)
        return 0
    if o.cmd == "acompanhar":
        cfg = tomllib.load(open(o.config, "rb"))["leitor"]
        return mudancas.rodada(mudancas.Leitor(cfg["url"], mudancas.assinatura_do_github()), cfg, o.pasta, o.ufs, o.atraso, o.repasso)
    if o.cmd == "consulta":
        os.makedirs(o.pasta, exist_ok=True)
        cfg = tomllib.load(open(o.config, "rb"))["leitor"]
        return consulta.rodada(mudancas.Leitor(cfg["url"], mudancas.assinatura_do_github()), o.pasta, o.forcar)
    if o.cmd == "pendentes":
        print(json.dumps(mudancas.pendentes(o.indice, o.diarios, json.loads(o.ufs))))
        return 0
    if o.cmd == "vencidos":
        print(*mudancas.vencidos(o.indice, tomllib.load(open(o.config, "rb"))["leitor"]["base"]))
        return 0
    if o.cmd == "historia":
        from .verde import CAMADAS
        sicar = lambda: mudancas.Leitor(tomllib.load(open(o.config, "rb"))["leitor"]["url"], mudancas.assinatura_do_github())
        if o.passo == "contar":
            os.makedirs(o.pasta, exist_ok=True)
            r = {"em": mudancas.agora(), **historia.contar(sicar(), CAMADAS)}
            json.dump(r, open(os.path.join(o.pasta, "contagem.json"), "w"), separators=(",", ":"))
            print(json.dumps(r, indent=1))
            print("envios:", sum(r["envios"].values()), "declarado:", sum(r["declarado"].values()))
        elif o.passo in ("copiar", "declarado"):
            fim, f = (historia.copiar(sicar(), o.pasta, o.o_que[0], o.minutos, o.n) if o.passo == "copiar" else historia.copiar_declarado(sicar(), o.pasta, o.o_que[0], o.minutos))
            print(o.o_que[0], "pronto" if fim else "o Sicar estava lento" if f.get("lento") else "continua depois", f"{f['linhas']} linhas de {f['anunciado']}, {f['imoveis']} imóveis, {f['bytes'] / 1e6:.1f} MB")
            return 0 if fim else 5 if f.get("lento") else 4
        elif o.passo == "crescer":
            uf, trocas = o.o_que
            l = {int(x[:6]): os.path.join(trocas, x) for x in os.listdir(trocas)} if os.path.isdir(trocas) else {}
            print(uf, historia.crescer(o.pasta, uf, l), "imóveis com envio novo")
        else:
            print(f"{historia.montar(o.pasta, o.o_que[0], o.o_que[1:] or historia.UFS) / 1e6:.1f} MB")
        return 0
    if o.cmd == "verificar":
        erros, r = verificar(o.origem, o.amostra)
        if o.maximo_dias is not None:
            dias = (date.today() - datetime.strptime(r["ultima_execucao"], "%Y-%m-%d").date()).days
            if dias > o.maximo_dias:
                erros.append(f"última execução há {dias} dias")
        print(json.dumps(r, ensure_ascii=False))
        print("\n".join(["FALHOU"] + erros) if erros else "TUDO CONFERE")
        return 1 if erros else 0
    if o.cmd == "comprovante":
        c = abrir_comprovante(o.arquivo)
        lote = [i.get("comprovante") or i.get("ausencia") for i in c["itens"]] if "itens" in c else [c]
        lote = [x for x in lote if x]
        ok = bool(lote) and all((ausencia_ok if "bloco" in x else comprovante_ok)(x) and x["raiz"] == c["raiz"] for x in lote)
        faltas = sum("bloco" in x for x in lote)
        print(f"{len(lote) - faltas} registro(s) presente(s) e {faltas} ausência(s) provada(s), raiz {c['raiz'][:16]}")
        if ok and c.get("selo", {}).get("quando"):
            print(f"Hora assinada por uma autoridade externa: {c['selo']['quando']} (UTC)")
        print("COMPROVANTE VÁLIDO" if ok else "COMPROVANTE INVÁLIDO")
        return 0 if ok else 1
    if o.cmd == "selar":
        r = selar(os.path.join(o.origem, "v1"))
        print("A conferência não é desta publicação: nada a selar" if not r else f"Selo {r['n']}, " + (f"hora assinada {r['quando']}" if r["quando"] else "sem hora: a autoridade não respondeu"))
        return 0
    if o.cmd == "carimbar":
        quando = carimbar(os.path.join(o.origem, "v1"))
        print(f"Carimbo externo de {quando}" if quando else "Sem carimbo desta vez: a autoridade não respondeu")
        return 0
    if o.cmd == "prodes":
        print(prodes.baixar(o.uf.upper(), o.destino), "polígonos")
        return 0
    if o.cmd == "prodes-extra":
        print({f"{t} {a}": n for (t, a), n in sorted(prodes.extras(o.destino, o.arquivos).items())})
        return 0
    if o.cmd == "credito":
        c = credito.cruzar(o.origem, o.prodes, o.temas, o.lista, extra=o.extra, restricoes=o.restricoes, protegidas=o.protegidas, recompor=o.recompor)
        print(json.dumps({"uf": c["uf"], **c["total"], "conferencia": c["conferencia"], **({"prova_areas": c["prova_areas"]} if "prova_areas" in c else {})}, ensure_ascii=False))
        return 0
    if o.cmd == "restricoes":
        print(json.dumps(restricoes.preparar(o.embargos, o.florestas, o.pasta), ensure_ascii=False))
        return 0
    if o.cmd == "portal":
        portal(o.web, o.destino, o.dados, tomllib.load(open(o.config, "rb")).get("pagina", {}).get("buscadores") is True)
        if o.prodes:
            print("%d polígonos em %d quadrados" % credito.manchas(o.prodes, os.path.join(o.destino, "desmate")))
            if os.path.exists(os.path.join(o.prodes, "embargos.gz")):
                print("quadrados:", credito.quadros_restricoes(o.prodes, o.destino))
        return 0
    if o.cmd == "funcionamento":
        r = funcionamento.gerar(o.destino, o.leituras, o.diarios, o.indice, tomllib.load(open(o.config, "rb"))["leitor"], o.manutencoes)
        print(f"{len(r['dias'])} dias, {r['completos']} completos, {r['seguidos']} seguidos")
        return 0
    if o.cmd == "regiao":
        for x in o.origens:
            estado(x, o.destino)
        ufs, peso = regiao(o.destino)
        print(f"{' '.join(ufs)}: {peso / 1e6:.0f} MB em {o.destino}")
        return 0 if peso < LIMITE_SITE else 3
    if o.cmd == "empacotar":
        print(empacotar(o.origem, o.web, o.destino), "arquivos em", o.destino)
        return 0
    ler = leitor(o.origem)
    if o.cmd == "carteira":
        r = acompanhar(ler_lista(open(o.lista, encoding="utf-8", errors="replace").read()), ler, o.desde)
        if o.saida:
            json.dump(r, open(o.saida, "w", encoding="utf-8"), ensure_ascii=False)
        w = csv.writer(sys.stdout)
        w.writerow(["codigo", "resultado", "situacao", "condicao", "alertas", "mudancas"])
        for i in r["itens"]:
            w.writerow([i["codigo"], i["resultado"], i.get("situacao", ""), i.get("condicao", ""), i.get("alertas", ""),
                        "; ".join(f"{e[0]}:{e[2]}" for e in i["eventos"])])
        return 3 if any(i["resultado"] != "sem mudança" for i in r["itens"]) else 0
    if o.cmd == "amostra":
        man = json.loads(ler(f"publicacoes/{json.loads(ler('atual.json'))['publicacao']:06d}.json"))
        ha = lambda v: None if v is None else round(v * 10000)
        f = am.filtro_canonico(o.municipio, o.situacao, o.porte, None, ha(o.area_min), ha(o.area_max), o.alerta)
        cods = []
        for m in man["municipios"]:
            if o.municipio in (None, m["ibge"]):
                for i in range(json.loads(ler(f"municipios/{m['ibge']}.json"))["particoes"]):
                    cods += [r[0] for r in json.loads(ler(f"imoveis/{m['ibge']}/{i:03x}.json")) if am.atende(r, f)]
        sem = am.semente(man["raiz"], f)
        n = o.n or am.tamanho(len(cods), o.confianca, o.margem)
        print(f"# publicacao {man['publicacao']} raiz {man['raiz']}\n# populacao {len(cods)} amostra {min(n, len(cods))} semente {sem}")
        print("\n".join(am.sortear(cods, sem, n)))
        return 0
    n = json.loads(ler(f"municipios/{o.ibge}.json"))["particoes"]
    regs = [r for i in range(n) for r in json.loads(ler(f"imoveis/{o.ibge}/{i:03x}.json"))]
    if o.formato == "csv":
        w = csv.writer(sys.stdout)
        w.writerow([c for i, c in enumerate(COLUNAS) if i != GEOM] + ["porte"])
        w.writerows([[v for i, v in enumerate(r) if i != GEOM] + [PORTES[porte(r[MOD])]] for r in regs])
    else:
        json.dump({"type": "FeatureCollection", "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:EPSG::4674"}},
                   "features": [{"type": "Feature", "id": r[0],
                                 "properties": {c: v for i, (c, v) in enumerate(zip(COLUNAS, r)) if i != GEOM},
                                 "geometry": {"type": "MultiPolygon", "coordinates": geo.decodificar(r[GEOM])} if r[GEOM] else None}
                                for r in regs]}, sys.stdout, ensure_ascii=False)
    return 0


if __name__ == "__main__":
    os.environ.setdefault("PYTHONUTF8", "1")
    sys.exit(main())
