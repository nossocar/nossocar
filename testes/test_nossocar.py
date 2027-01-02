import base64
import gzip
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import tomllib
from pathlib import Path

import pytest

from simulador.dados import MUNICIPIOS, base, semana
from simulador.servidor import Servidor
from nossocar import amostra, carimbo, credito, geo, merkle, modelo, mudancas, origem, qualidade, restricoes
from nossocar.carteira import acompanhar, ler_lista
from nossocar.diferencas import comparar, merece_atencao
from nossocar.fonte import FonteArquivo, FonteWFS
from nossocar.modelo import ATU, COND, CRI, espera_dono
from nossocar.pipeline import atualizar
from nossocar.publicar import lembrar_data
from nossocar.qualidade import normalizar
from nossocar.verificar import ausencia_ok, comprovante_ok, leitor, verificar

RAIZ = Path(__file__).parent.parent
QUAD = [(-50.0, -27.0), (-49.99, -27.0), (-49.99, -26.99), (-50.0, -26.99), (-50.0, -27.0)]


@pytest.fixture
def amb(tmp_path, monkeypatch):
    cfg = tomllib.load(open(RAIZ / "config/nossocar.toml", "rb"))
    cfg["fonte"].update(registros_por_pagina=200, pausa_segundos=0, espera_inicial_segundos=0, tentativas=3)
    im, g = base([m for m in MUNICIPIOS if m[0] in ("4209102", "4205803", "4204202")])
    s = Servidor(im)
    monkeypatch.setenv("NOSSOCAR_FONTE_URL", s.url)
    monkeypatch.setattr("time.sleep", lambda *_: None)

    def roda(dia="2026-11-02", saida=tmp_path / "a", **k):
        return atualizar(cfg, str(saida), FonteWFS(cfg["fonte"], "SC"), dia, True, 2, **k)
    yield s, im, g, roda, tmp_path, cfg
    s.fechar()


def arquivos(p):
    return {str(f.relative_to(p)): f.read_bytes() for f in p.rglob("*") if f.is_file()}


def test_area_no_elipsoide():
    # conferida com a fórmula dos raios de curvatura M e N do GRS80
    import math
    la, e2, a = math.radians(-26.995), 0.00669438002290, 6378137
    m = a * (1 - e2) / (1 - e2 * math.sin(la) ** 2) ** 1.5
    n = a / math.sqrt(1 - e2 * math.sin(la) ** 2)
    assert abs(geo.area([[QUAD]]) / (math.radians(.01) ** 2 * m * n * math.cos(la)) - 1) < 1e-5


def test_furo_desconta_area_e_ponto_fica_dentro():
    furo = [(-49.997, -26.997), (-49.993, -26.997), (-49.993, -26.993), (-49.997, -26.993), (-49.997, -26.997)]
    assert geo.area([[QUAD, furo]]) == pytest.approx(geo.area([[QUAD]]) * .84, rel=1e-3)
    assert geo.contem([[QUAD, furo]], *geo.ponto_interno([[QUAD, furo]]))


def test_codificacao_ida_e_volta():
    p = [[[(round(x + 1e-6 * i, 6), y) for i, (x, y) in enumerate(QUAD)]], [QUAD, QUAD]]
    assert geo.decodificar(geo.codificar(p)) == p


def test_desenho_cruzado_e_aberto_sao_invalidos():
    x = [QUAD[0], QUAD[2], QUAD[1], QUAD[3], QUAD[0]]
    assert geo.valido([[QUAD]]) and not geo.valido([[x]]) and not geo.valido([[QUAD[:-1]]]) and not geo.valido(None)


@pytest.mark.parametrize("n", [1, 2, 3, 5, 8, 13])
def test_provas_de_merkle(n):
    f = [merkle.folha(str(i)) for i in range(n)]
    for i in range(n):
        assert merkle.aplicar(f[i], merkle.prova(f, i)) == merkle.raiz(f)


def test_lgpd_campo_desconhecido_nunca_e_publicado(amb):
    s, im, *_, roda, tmp, cfg = amb
    s.usar([dict(f, nome_proprietario="FULANO DE TAL", cpf="12345678909") for f in im])
    assert roda()["resultado"] == "publicada"
    for nome, b in arquivos(tmp / "a").items():
        assert b"FULANO" not in b and b"12345678909" not in b, nome


def test_reprodutivel_e_independente_do_tamanho_da_pagina(amb):
    s, im, g, roda, tmp, cfg = amb
    roda()
    cfg["fonte"]["registros_por_pagina"] = 77
    roda(saida=tmp / "b")
    pega = lambda p: json.loads((tmp / p / "v1/publicacoes/000001.json").read_text())["raiz"]
    assert pega("a") == pega("b")


def test_sem_mudanca_nao_publica_e_nao_mexe_nos_dados(amb):
    *_, roda, tmp, cfg = amb
    roda()
    antes = arquivos(tmp / "a")
    e = roda("2026-11-09")
    depois = arquivos(tmp / "a")
    assert e["resultado"] == "sem_mudanca"
    assert {k for k in depois if antes.get(k) != depois[k]} == {"v1/atual.json", "v1/diario.txt"}


def test_mudanca_aparece_no_historico(amb):
    s, im, g, roda, tmp, cfg = amb
    roda()
    novo = [dict(f) for f in im]
    alvo = next(f for f in novo if f["status_imovel"] == "AT" and f["geom"])
    alvo["status_imovel"] = "SU"
    alvo["area"] = round(alvo["area"] * 2, 4)
    fora = novo.pop()
    s.usar(novo + [g[0]])
    assert roda("2026-11-09")["publicacao"] == 2
    ev = [e for f in (tmp / "a/v1/historico").iterdir() for e in json.loads(f.read_text())]
    assert [2, alvo["cod_imovel"], "situacao", "AT", "SU"] in ev
    assert any(e[1] == alvo["cod_imovel"] and e[2] == "area" for e in ev)
    assert any(e[1] == fora["cod_imovel"] and e[2] == "saiu" for e in ev)
    assert any(e[1] == g[0]["cod_imovel"] and e[2] == "novo" for e in ev) and len(ev) == 4
    assert not verificar(str(tmp / "a"))[0]


def test_quem_espera_o_dono():
    n = "Analisado, aguardando atendimento a notificação"
    assert espera_dono("AT", n) and espera_dono("PE", n) and espera_dono("SU", "") and espera_dono("AT", "Analisado sem pendências, aguardando regularização ambiental (Lei nº 12.651/2012)")
    assert not any(espera_dono(*x) for x in (("CA", n), ("AT", "Aguardando análise, após atendimento da notificação"), ("AT", "Aguardando análise"), ("AT", None), ("SU", "Analisado, em regularização ambiental")))


def test_marcador_conta_quem_saiu_da_espera_do_dono(amb):
    s, im, _, roda, tmp, _ = amb
    pede, foi = "Analisado, aguardando atendimento a notificação", "Aguardando análise, após atendimento da notificação"
    antes = [dict(f) for f in im]
    a, b, c, d = [f for f in antes if f["status_imovel"] == "AT" and f["cod_imovel"][3:10] == "4209102"][:4]
    a["condicao"] = b["condicao"] = pede
    c["condicao"] = d["condicao"] = foi
    s.usar(antes)
    roda()
    depois = [dict(f) for f in antes]
    por = {f["cod_imovel"]: f for f in depois}
    por[a["cod_imovel"]]["condicao"] = foi                    # respondeu
    por[b["cod_imovel"]]["status_imovel"] = "CA"              # cancelado não conta como resposta
    por[c["cod_imovel"]]["condicao"] = pede                   # recebeu um pedido novo
    s.usar(depois)
    roda("2026-11-09")
    ler = lambda n: json.loads((tmp / f"a/v1/mudancas/{n:06d}.json").read_text())["dono"]
    assert ler(1) == {} and ler(2) == {"4209102": [1, 1, 1]}


def test_disjuntor_segura_leitura_truncada(amb):
    s, im, *_, roda, tmp, cfg = amb
    roda()
    antes = arquivos(tmp / "a")
    s.corta = 200
    e = roda("2026-11-09")
    assert e["resultado"] == "bloqueada" and "incompleta" in e["motivos"][0]
    depois = arquivos(tmp / "a")
    assert all(depois[k] == antes[k] for k in antes if k not in ("v1/atual.json", "v1/diario.txt"))


def test_falha_passageira_e_repetida_e_queda_total_e_registrada(amb):
    s, *_, roda, tmp, cfg = amb
    s.falhas = 2
    assert roda()["resultado"] == "publicada"
    s.fora = True
    assert roda("2026-11-09")["resultado"] == "fonte_indisponivel"
    assert not verificar(str(tmp / "a"))[0]


def test_repetido_fica_com_a_versao_mais_recente(amb):
    s, im, *_, roda, tmp, cfg = amb
    velho = dict(im[0], data_atualizacao="2013-01-01T00:00:00Z", area=1.0)
    novo = dict(im[0], data_atualizacao="2026-10-30T00:00:00Z")
    s.usar([novo] + im[1:], [velho])
    roda()
    regs = [r for f in (tmp / "a/v1/imoveis").rglob("*.json") for r in json.loads(f.read_text())]
    r = next(r for r in regs if r[0] == im[0]["cod_imovel"])
    assert r[6] == round(im[0]["area"] * 1e4) and "R2" in r[10] and len(regs) == len(im)


@pytest.mark.parametrize("arq", ["imoveis/4209102/000.json", "municipios/4204202.json", "diario.txt",
                                 "publicacoes/000001.json", "publicacoes/000001-arquivos.json"])
def test_verificador_pega_qualquer_adulteracao(amb, arq):
    *_, roda, tmp, cfg = amb
    roda()
    p = tmp / "a/v1" / arq
    t = p.read_text()
    i = next(i for i in range(len(t) // 2, len(t)) if t[i] in "12345678")
    p.write_text(t[:i] + str(int(t[i]) + 1) + t[i + 1:])
    erros, _ = verificar(str(tmp / "a"))
    assert erros


def test_regras_encontram_os_defeitos_plantados():
    def reg(i, area, geom=QUAD, criado="2015-01-01", mod=None, ibge="4209102"):
        c = f"SC-{ibge}-{i:032X}"
        a = round(area * 1e4)
        return [c, "AT", "IRU", None, criado, None, a, mod if mod is not None else round(a / 12e4 * 1e4),
                geo.codificar([[geom]]) if geom else None, None, "", 0]
    ha = geo.area([[QUAD]]) / 1e4
    longe = [[(x + .1 * k, y) for x, y in QUAD] for k in range(9)]
    rs = [reg(1, ha, longe[1]), reg(2, ha * 1.5, longe[2]), reg(3, ha, None), reg(4, ha, longe[4], criado="2031-01-01"),
          reg(5, ha, longe[5], mod=1), reg(6, ha, longe[6]), reg(7, ha, longe[6]), reg(8, ha, longe[7])]
    inf = {r[0]: "Joinville" for r in rs}
    inf[rs[7][0]] = "Garuva"
    qualidade.avaliar(rs, inf, "Joinville", set(), "2026-12-22")
    assert [r[10] for r in rs] == ["", "R3", "R4", "R5", "R6", "R7", "R7", "R1"]


def test_assentamento_informa_o_lote_medio_e_nao_vira_alerta():
    """Boa Vista (RR), 22/12/2026: assentamento de 43.559,57 ha com 0,9558 módulo; o módulo fiscal do município é de 80 ha."""
    def reg(i, area, mod, tipo="IRU"):
        c = [[(x + .1 * i, y) for x, y in QUAD]]
        return [f"RR-1400100-{i:032X}", "AT", tipo, None, "2015-01-01", None, round(area * 1e4), round(mod * 1e4), geo.codificar([c]), None, "", 0]
    ha = geo.area([[QUAD]]) / 1e4
    rs = [reg(i, ha, ha / 80) for i in range(5)] + [reg(6, ha, .003, "AST"), reg(7, ha, .003, "PCT"), reg(8, ha, .003), reg(9, ha, ha / 20, "AST")]
    _, mf = qualidade.avaliar(rs, {r[0]: "Boa Vista" for r in rs}, "Boa Vista", set(), "2026-12-22")
    assert round(mf) == 80
    assert ["R6" in r[10] for r in rs[5:]] == [False, False, True, True]      # módulos demais para a área continuam sendo alerta


def test_manchas_guardam_so_o_que_veio_depois_do_marco(tmp_path):
    ramo, d = tmp_path / "ramo", [geo.codificar([[[(x + k, y) for x, y in QUAD]]], 5) for k in range(4)]
    ramo.mkdir()
    linhas = [[2019, "2019-07-31", d[0], 3], [2019, "2019-08-01", d[1], 3], [2018, "2018-08-01", d[2], 3], [2025, None, d[3], 3], [2025, "2025-09-01", d[1], 3]]
    with gzip.open(ramo / "SC.gz", "wt", encoding="utf-8") as f:
        f.writelines(json.dumps(x) + "\n" for x in linhas)
    n, quadros = credito.manchas(str(ramo), str(tmp_path / "desmate"), 1)
    achados = [x for a in (tmp_path / "desmate").glob("*.gz") for x in json.loads(gzip.decompress(a.read_bytes()))]
    assert n == 3 and quadros == len(list((tmp_path / "desmate").glob("*.gz")))
    assert {tuple(x) for x in achados} == {(2019, d[1]), (2025, d[3]), (2025, d[1])}
    assert json.loads((tmp_path / "desmate" / "fonte.json").read_text())["depois_de"] == "2019-07-31"


def _quadro(x, y, lado):
    return [(x, y), (x + lado, y), (x + lado, y + lado), (x, y + lado), (x, y)]


def test_embargos_saem_sem_dado_pessoal_e_so_os_vigentes(tmp_path):
    w = "MULTIPOLYGON (((-50 -27, -49.99 -27, -49.99 -26.99, -50 -26.99, -50 -27), (-49.998 -26.998, -49.996 -26.998, -49.996 -26.996, -49.998 -26.998)))"
    cab = ["SEQ_TAD", "NOME_EMBARGADO", "CPF_CNPJ_EMBARGADO", "DES_TAD", *restricoes.CAMPOS]
    linha = lambda n, **k: ["1", "FULANO DE TAL", "12345678900", "texto com FULANO", *({"NUM_TAD": n, "SER_TAD": "E", "DAT_EMBARGO": "2020-01-02 00:00:00", "TIPO_AREA": "Desmatamento",
             "QTD_AREA_EMBARGADA": "10", "GEOM_AREA_EMBARGADA": w, "SIT_CANCELADO": "N", "ULTIMA_ATUALIZACAO_RELATORIO": "2026-12-22 00:48:16", **k}.get(c, "") for c in restricoes.CAMPOS)]
    with open(tmp_path / "e.csv", "w", encoding="utf-8-sig", newline="") as f:
        import csv
        csv.writer(f, delimiter=";").writerows([cab, linha("1"), linha("2", SIT_CANCELADO="S"), linha("3", SIT_DESEMBARGO="S"), linha("4", GEOM_AREA_EMBARGADA=""),
                                                linha("5", TIPO_AREA="Atividade"), linha("6", TIPO_AREA=""), linha("7", DES_STATUS_FORMULARIO_AIE="Excluído")])
    r = restricoes.embargos(str(tmp_path / "e.csv"), str(tmp_path / "e.gz"))
    txt = gzip.decompress((tmp_path / "e.gz").read_bytes()).decode()
    assert "FULANO" not in txt and "12345678900" not in txt
    assert [json.loads(x)[:3] for x in txt.splitlines()] == [["1-E", "2020-01-02", "d"], ["5-E", "2020-01-02", "o"], ["6-E", "2020-01-02", ""]]
    assert (r["cancelados"], r["desembargados"], r["sem_desenho"], r["vigentes_com_desenho"], r["data"]) == (2, 1, 1, 3, "2026-12-22")


def test_fatiar_nao_muda_a_area():
    import math
    anel = lambda r, n, s: [(-60 + r * math.cos(s * t * 2 * math.pi / n), -5 + r * math.sin(s * t * 2 * math.pi / n)) for t in range(n)] + [(-60 + r, -5.0)]
    g = [anel(1, 900, 1), anel(.2, 60, -1)]
    pedacos = restricoes.fatiar(g)
    soma = lambda q: abs(sum(geo.area_anel(a) for a in q))
    assert len(pedacos) > 50 and abs(sum(map(soma, pedacos)) / soma(g) - 1) < 1e-6
    assert restricoes.wkt("POINT (1 2)") is None


def test_embargo_e_floresta_dentro_do_imovel(tmp_path):
    grava = lambda n, ls: (tmp_path / n).write_bytes(gzip.compress("\n".join(json.dumps(x) for x in ls).encode() + b"\n"))
    x, y = -60.0, -5.0
    grava("embargos.gz", [["A", "2020-01-01", "d", None, geo.codificar([[_quadro(x, y, .02)]], 5)],          # um quarto do imóvel
                          ["B", "2021-01-01", "", None, geo.codificar([[_quadro(x + .01, y, .02)]], 5)],      # metade repete o A
                          ["C", "2022-01-01", "d", None, geo.codificar([[_quadro(x + .03, y + .03, .0003)]], 5)],    # 0,1 ha, mas inteiro lá dentro
                          ["D", "2022-01-01", "d", None, geo.codificar([[_quadro(x - .05, y, .05005)]], 5)]])         # vizinho que só encosta
    grava("florestas.gz", [[0, geo.codificar([_q], 5)] for _q in restricoes.fatiar([_quadro(x + .02, y + .02, .3)])])
    credito.abrir_restricoes(str(tmp_path))
    c = [[_quadro(x, y, .04)]]
    m2 = geo.area(c)
    reg = ["AM-1300029-" + "A" * 32, "AT", "IRU", None, None, None, m2, 1, geo.codificar(c), m2, "", 0]
    (emb, termos, flo, n), toca = credito.restringe(reg)[0][:4], credito.restringe(reg)[1]
    assert [t[0] for t in termos] == ["A", "C", "B"] and n == 3 and toca
    assert abs(termos[0][3] / m2 - .25) < .01 and abs(termos[2][3] / m2 - .25) < .01 and abs(emb / m2 - .375) < .02 and abs(flo / m2 - .25) < .01
    longe = reg[:8] + [geo.codificar([[_quadro(x + 5, y, .04)]])] + reg[9:]
    assert credito.restringe(longe) == (None, False)
    beira = reg[:8] + [geo.codificar([[_quadro(x - .0500001 - .04 + .00005, y, .04)]])] + reg[9:]      # a faixa de 5 m do vizinho D
    r, toca = credito.restringe(beira)
    assert r[:4] == [0, [], 0, 0] and r[4] > 10000 and r[5] == 0 and toca
    assert [credito.relevante(a) for a in (5e4, 5e5, 1e9)] == [1000, 5000, 10000]
    credito.abrir_restricoes(None)
    (tmp_path / "restricoes.json").write_text("{}")
    n = credito.quadros_restricoes(str(tmp_path), str(tmp_path / "site"))
    quadro = json.loads(gzip.decompress((tmp_path / "site/embargos/-240_-20.json.gz").read_bytes()))[0]
    assert n["embargos"] >= 1 and quadro[0] == "A" and len(quadro) == 3      # termo, desenho e dia


def test_embargo_que_e_so_um_ponto_vira_aviso_com_filtro(tmp_path):
    """O ponto é a coordenada do termo: às vezes a do lugar embargado, às vezes a do escritório. Só vale o que passa pelos filtros."""
    cab = ["NOME_EMBARGADO", *restricoes.CAMPOS]
    p = lambda n, mun, lon, lat, **k: ["FULANO DE TAL", *({"NUM_TAD": n, "SER_TAD": "E", "DAT_EMBARGO": "2020-01-02 00:00:00", "TIPO_AREA": "Desmatamento", "SIT_CANCELADO": "N",
         "ULTIMA_ATUALIZACAO_RELATORIO": "2026-12-22", "COD_MUNICIPIO": mun, "NUM_LONGITUDE_TAD": lon, "NUM_LATITUDE_TAD": lat, **k}.get(c, "") for c in restricoes.CAMPOS)]
    q = "POLYGON ((-60.5 -5.5, -60.49 -5.5, -60.49 -5.49, -60.5 -5.49, -60.5 -5.5))"
    linhas = [p("1", "1300029", "-59.98", "-4.98"), p("2", "1300029", "-59,97", "-4,97"),       # valem: com ponto e com vírgula
              p("3", "1300029", "-60.1", "-5.1"), p("4", "1300060", "-60.1", "-5.1"),           # a mesma coordenada em dois municípios
              *[p(f"5{i}", "1300029", "-60.2", "-5.2") for i in range(10)],                     # um escritório com dez termos
              p("6", "1300029", "0", "0"), p("7", "1300029", "", "-5"), p("8", "1300029", "-59.98", "4980"), p("9", "", "-59.96", "-4.96"),
              p("A", "1300060", "-59.981", "-4.981"),                                             # cai no imóvel, mas o termo é de outro município
              p("B", "1300029", "-60.495", "-5.495", GEOM_AREA_EMBARGADA=q), p("C", "1300029", "-62", "-5.495", GEOM_AREA_EMBARGADA=q)]
    with open(tmp_path / "e.csv", "w", encoding="utf-8-sig", newline="") as f:
        import csv
        csv.writer(f, delimiter=";").writerows([cab, *linhas])
    r = restricoes.embargos(str(tmp_path / "e.csv"), str(tmp_path / "embargos.gz"), str(tmp_path / "pontos.gz"))
    txt = gzip.decompress((tmp_path / "pontos.gz").read_bytes()).decode()
    assert "FULANO" not in txt and [json.loads(x)[0] for x in txt.splitlines()] == ["1-E", "2-E", "A-E"]
    assert (r["sem_desenho"], r["pontos"], r["pontos_descartados"], r["cego"], r["prova_do_ponto"]) == (19, 3, 12, 76, {"com_desenho_e_ponto": 2, "a_menos_de_5_km": 1})
    (tmp_path / "florestas.gz").write_bytes(gzip.compress(b""))
    (tmp_path / "restricoes.json").write_text(json.dumps({"embargos": r}))
    credito.abrir_restricoes(str(tmp_path))
    c = [[_quadro(-60.0, -5.0, .04)]]
    reg = ["AM-1300029-" + "A" * 32, "AT", "IRU", None, None, None, geo.area(c), 1, geo.codificar(c), geo.area(c), "", 0]
    x, toca = credito.restringe(reg)
    assert x == [0, [], 0, 0, 0, 0, [["2-E", "2020-01-02", "d"], ["1-E", "2020-01-02", "d"]]] and not toca
    assert credito.restringe(reg[:8] + [geo.codificar([[_quadro(-59.0, -5.0, .04)]])] + reg[9:]) == (None, False)
    from nossocar.empacotar import grupo
    assert grupo("0", [0, 0, 0, 0, x], "2026-12-23") == 2          # bom saber: nunca impedimento
    credito.abrir_restricoes(None)


def test_porte_segue_a_lei():
    assert [modelo.porte(m) for m in (None, 9999, 10000, 40000, 40001, 150000, 150001)] == [0, 0, 1, 1, 2, 2, 3]


def test_codigos_ibge_da_simulacao():
    assert all(modelo.digito_ibge_ok(m[0]) for m in MUNICIPIOS)


def test_lote_dentro_de_assentamento_nao_e_alerta():
    def reg(i, tipo, geom):
        ha = geo.area([[geom]])
        return [f"SC-4209102-{i:032X}", "AT", tipo, None, "2015-01-01", None, ha, round(ha / 12), geo.codificar([[geom]]), None, "", 0]
    dentro = [(-49.997, -26.997), (-49.996, -26.997), (-49.996, -26.996), (-49.997, -26.996), (-49.997, -26.997)]
    for tipo, esperado in (("AST", ""), ("IRU", "R7")):
        rs = [reg(1, tipo, QUAD), reg(2, "IRU", dentro)]
        qualidade.avaliar(rs, {}, "Joinville", set(), "2026-12-22")
        assert [r[10] for r in rs] == ["", esperado]


def test_sobreposicao_exata_e_do_municipio_ao_lado(tmp_path):
    caixa = lambda x0, y0, x1, y1: [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]
    eu = [[caixa(-49.01, -27.01, -49.0, -27.0)]]
    assert geo.parcela_coberta(eu, []) == 0
    assert abs(geo.parcela_coberta(eu, [[[caixa(-49.01, -27.01, -49.006, -27.0)]]]) - .4) < 1e-6
    dois = [[[caixa(-49.01, -27.01, -49.006, -27.0)]], [[caixa(-49.008, -27.01, -49.004, -27.0)]]]        # o que se repete conta uma vez
    assert abs(geo.parcela_coberta(eu, dois) - .6) < 1e-6
    # os dois lados cobertos e o meio livre: o atalho antigo, que olhava primeiro o ponto do meio, deixava passar
    lados = [[[caixa(-49.01, -27.01, -49.0064, -27.0)]], [[caixa(-49.0036, -27.01, -49.0, -27.0)]]]
    def reg(cod, pols, sit="AT", tipo="IRU"):
        return [cod, sit, tipo, None, "2015-01-01", None, geo.area(pols), 1, geo.codificar(pols), None, "", 0]
    a, b, c = (f"SC-4209102-{i:032X}" for i in (1, 2, 3))
    rs = [reg(a, eu), reg(b, lados[0]), reg(c, lados[1])]
    qualidade.avaliar(rs, {}, "Joinville", set(), "2026-12-22")
    assert "R7" in rs[0][10]
    # o mesmo vizinho, só que registrado no município ao lado
    linha = lambda cod, pols, sit: json.dumps([{"cod_imovel": cod, "status_imovel": sit, "tipo_imovel": "IRU", "condicao": None, "dat_criacao": "2015-01-01", "data_atualizacao": None,
                                               "area": 60, "m_fiscal": 5, "municipio": "Garuva", "num_retific": 0}, {"type": "MultiPolygon", "coordinates": pols}]) + "\n"
    for sit, esperado in (("AT", True), ("CA", False)):
        bruto, pasta = tmp_path / f"{sit}.jsonl", tmp_path / f"d{sit}"
        bruto.write_text(linha("SC-4205803-" + "A" * 32, [[caixa(-49.01, -27.01, -49.003, -27.0)]], sit), encoding="utf-8")
        qualidade.espalhar(("4205803", str(bruto), str(pasta)))
        r = reg(a, eu)
        qualidade.avaliar([r], {}, "Joinville", set(), "2026-12-22", qualidade.ao_lado("4209102", str(pasta)))
        assert ("R7" in r[10]) is esperado


def test_mudanca_em_massa_pede_confirmacao_e_o_motivo_fica_no_diario(amb):
    s, im, *_, roda, tmp, cfg = amb
    roda()
    s.usar([dict(f, status_imovel="AT" if f["status_imovel"] == "PE" else f["status_imovel"]) for f in im])
    e = roda("2026-11-09")
    assert e["resultado"] == "bloqueada" and "de uma vez" in e["motivos"][0]
    e = roda("2026-11-10", aceitar="Regra nova na fonte oficial")
    assert e["resultado"] == "publicada" and e["aceite"] == "Regra nova na fonte oficial"
    assert not verificar(str(tmp / "a"))[0]


def test_carteira_so_pede_blocos_e_prova_cada_imovel(amb):
    s, im, g, roda, tmp, cfg = amb
    roda()
    novo = [dict(f) for f in im]
    novo[5]["area"] = round(novo[5]["area"] * 1.1, 4)
    fora = novo.pop(50)
    s.usar(novo)
    roda("2026-11-09")
    ler, pedidos = leitor(str(tmp / "a")), []
    def espia(p):
        pedidos.append(p)
        return ler(p)
    alvo = [im[5]["cod_imovel"], im[9]["cod_imovel"], fora["cod_imovel"], "SC-4209102-" + "F" * 32, "SC-9999999-" + "0" * 32]
    r = acompanhar(alvo, espia, 1)
    assert [i["resultado"] for i in r["itens"]] == ["mudou", "sem mudança", "saiu da base", "não encontrado", "não encontrado"]
    assert all(comprovante_ok(i["comprovante"]) for i in r["itens"] if "comprovante" in i)
    assert not any(c[11:] in p for c in alvo for p in pedidos) and r["menor_bloco"] >= 20


def test_lista_aceita_planilha_baguncada():
    c = "SC-4209102-" + "0123456789ABCDEF" * 2
    pontuado = "SC-4209102-" + ".".join(["0123", "4567", "89AB", "CDEF"] * 2)
    assert ler_lista(f"cliente;car\nA;{c.lower()}\nB;{pontuado}\nC;SC-42-XYZ") == [c]


def test_amostra_reproduzivel_e_crescente(amb):
    *_, roda, tmp, cfg = amb
    roda()
    regs = [r for f in sorted((tmp / "a/v1/imoveis").rglob("*.json")) for r in json.loads(f.read_text())]
    raiz = json.loads((tmp / "a/v1/publicacoes/000001.json").read_text())["raiz"]
    f = amostra.filtro_canonico("4209102", ["PE", "AT"])
    cods = [r[0] for r in regs if amostra.atende(r, f)]
    s = amostra.semente(raiz, f)
    assert amostra.sortear(cods, s, 10) == amostra.sortear(cods[::-1], s, 40)[:10]
    assert s != amostra.semente(raiz, amostra.filtro_canonico("4209102", ["PE"]))
    assert s == amostra.semente(raiz, amostra.filtro_canonico("4209102", ["AT", "PE"]))


def test_tamanho_da_amostra_confere_com_tabelas_usuais():
    assert [amostra.tamanho(n) for n in (0, 100, 1000, 10000, 10 ** 7)] == [0, 80, 278, 370, 385]


def test_geopackage_oficial(tmp_path, amb):
    import sqlite3
    import struct
    *_, tmp, cfg = amb
    wkb = b"\x00" + struct.pack(">II", 6, 1) + b"\x00" + struct.pack(">III", 3, 1, len(QUAD)) + b"".join(struct.pack(">2d", *v) for v in QUAD)
    p = tmp_path / "SC_AREA_IMOVEL.gpkg"
    c = sqlite3.connect(p)
    c.executescript("CREATE TABLE gpkg_geometry_columns(table_name, column_name);INSERT INTO gpkg_geometry_columns VALUES('AREA_IMOVEL','the_geom');"
                    "CREATE TABLE AREA_IMOVEL(id INTEGER, the_geom BLOB, cod_imovel, cod_estado, municipio, nom_tema, des_condic, ind_status, num_area, dat_criaca, dat_atuali, num_retific, mod_fiscal, ind_tipo, cpf)")
    for i, env in enumerate((b"", struct.pack(">4d", 0, 0, 0, 0))):
        cab = b"GP\x00" + bytes([2 if env else 0]) + struct.pack(">I", 4326) + env
        c.execute("INSERT INTO AREA_IMOVEL VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (i, cab + wkb, f"SC-4209102-{i:032X}", "SC", "Joinville", "Área do imóvel",
                  "Aguardando análise", "AT", 110.4, "2019-05-02", "2026-04-17", 3, 9.2, "IRU", "12345678909"))
    c.commit()
    c.close()
    e = atualizar(cfg, str(tmp / "g"), FonteArquivo(str(p)), "2026-12-22")
    r = json.loads((tmp / "g/v1/imoveis/4209102/000.json").read_text())
    assert e["resultado"] == "publicada" and len(r) == 2 and r[0][11] == 3 and r[0][9] == geo.area([[QUAD]])
    assert b"12345678909" not in b"".join(arquivos(tmp / "g").values())


def test_mapa_3d_bate_com_os_registros_e_marca_o_que_mudou(amb):
    s, im, g, roda, tmp, cfg = amb
    roda()
    novo = [dict(f) for f in im]
    alvo = next(f for f in novo if f["status_imovel"] == "AT" and f["geom"])
    alvo["status_imovel"] = "SU"
    s.usar(novo)
    roda("2026-11-09")
    v1, vistos, achou = tmp / "a/v1", 0, False
    for ibge, itens in json.loads((v1 / "panorama.json").read_text()).items():
        lista = json.loads((v1 / f"municipios/{ibge}.json").read_text())
        for desenho, situacao_porte, espera, mudou, i in itens:
            assert situacao_porte % 4 == lista["sit"][i] and situacao_porte // 4 == modelo.porte(lista["mod_e4"][i])
            assert desenho and espera >= -1
            if f"SC-{ibge}-{lista['cod'][i]}" == alvo["cod_imovel"]:
                achou = True
                assert mudou & 1 and situacao_porte % 4 == list(modelo.SITUACOES).index("SU")
            else:
                assert mudou & 1 == 0
            vistos += 1
    assert achou and vistos > 50


def test_pelicula_mede_a_terra_que_saiu(amb):
    s, im, g, roda, tmp, cfg = amb
    roda()
    novo = [dict(f) for f in im]
    alvo = next(f for f in novo if f["geom"] and f["area"] > 5)
    lados = alvo["geom"]
    while not isinstance(lados[0][0], (int, float)):      # desce até o primeiro anel
        lados = lados[0]
    lados = [tuple(p) for p in lados[:-1]]
    xs = sorted(x for x, _ in lados)
    corte = (xs[0] + xs[-1]) / 2

    def recorta(anel):                       # guarda só o lado oeste do desenho
        r = []
        for (xa, ya), (xb, yb) in zip(anel, anel[1:] + anel[:1]):
            if xa <= corte:
                r.append((xa, ya))
            if (xa <= corte) != (xb <= corte):
                r.append((corte, ya + (corte - xa) * (yb - ya) / (xb - xa)))
        return r + r[:1]
    antes = geo.area([[lados + lados[:1]]])
    metade = [recorta(lados)]
    depois = geo.area([metade])
    saiu, entrou = geo.comparar_contornos([[lados + lados[:1]]], [metade])
    assert abs(saiu - (antes - depois) / antes) < 0.01 and abs(entrou) < 0.005


def test_comparar_contornos_casos_simples():
    q = lambda x0, x1: [[[(x0, -27.0), (x1, -27.0), (x1, -26.99), (x0, -26.99), (x0, -27.0)]]]
    assert geo.comparar_contornos(q(-50, -49.99), q(-50, -49.99)) == pytest.approx((0, 0), abs=1e-9)
    assert geo.comparar_contornos(q(-50, -49.98), q(-50, -49.99)) == pytest.approx((0.5, 0), abs=1e-6)
    assert geo.comparar_contornos(q(-50, -49.99), q(-49.99, -49.98)) == pytest.approx((1, 1), abs=1e-6)


def test_mesmo_desenho_em_outro_formato_nao_e_mudanca():
    from nossocar.diferencas import contornos
    a = [None] * 12
    a[modelo.GEOM], a[modelo.DESENHO] = geo.codificar([[QUAD]]), round(geo.area([[QUAD]]))
    d = list(a)
    girado = QUAD[2:-1] + QUAD[:3]           # mesmo quadrado, começando em outro canto
    d[modelo.GEOM] = geo.codificar([[girado]])
    assert a[modelo.GEOM] != d[modelo.GEOM] and contornos({"x": a}, {"x": d}) == []


def test_csv_com_desenho_em_wkb(tmp_path):
    """Cópia da Base dos Dados: CSV sem acento, com o desenho em WKB e base64."""
    anel = [[-49.0, -27.0], [-49.0, -26.99], [-48.99, -26.99], [-48.99, -27.0], [-49.0, -27.0]]
    linha = struct.pack("<BII4d", 1, 2, 2, -49, -27, -48, -27)
    wkb = struct.pack("<BII", 1, 7, 2) + linha + struct.pack("<BIII", 1, 3, 1, 5) + b"".join(struct.pack("<2d", *p) for p in anel)
    p = tmp_path / "c.csv"
    p.write_text("cod_imovel,cod_munici,ind_status,des_condic,ind_tipo,num_area,mod_fiscal,dat_criaca,dat_atuali,wkb\n"
                 f"SC-4209102-{'A' * 32},4209102,AT,\"Analisado, em conformidade com a Lei n 12.651/2012\",IRU,110.5,5.5,2015-04-10,,"
                 f"{base64.b64encode(wkb).decode()}\n", encoding="utf-8")
    f = FonteArquivo(str(p))
    (props, geom), = f.ler()
    r, pols = normalizar(props, geom)
    assert f.total() == 1 and [[[list(p) for p in a] for a in q] for q in pols] == [[anel]]
    assert r[COND] == "Analisado, em conformidade com a Lei nº 12.651/2012" and r[CRI] == "2015-04-10" and r[ATU] is None


def test_data_do_primeiro_cadastro_nao_anda_para_a_frente():
    velho, novo = [None] * 12, [None] * 12
    velho[CRI], novo[CRI] = "2015-04-10", "2024-08-16"
    assert lembrar_data(novo, velho) and (novo[CRI], novo[ATU]) == ("2015-04-10", "2024-08-16")
    assert not lembrar_data(novo, velho)
    vazio = [None] * 12
    vazio[CRI] = "2020-01-01"
    assert not lembrar_data(vazio, [None] * 12) and vazio[CRI] == "2020-01-01"


def test_cancelado_que_deixa_de_vir_nao_e_cadastro_sumido():
    r = lambda sit: [None, sit, "IRU", None, None, None, 5, None, None, None, "", 0]
    ev = comparar({"a": r("CA"), "b": r("AT")}, {})
    assert ev == [["a", "cancelado", 5, None], ["b", "saiu", 5, None]]
    assert [merece_atencao(e) for e in ev] == [False, True]


def test_troca_de_fonte_nao_vira_fato_novo():
    a, d = ["c", "PE", "IRU", "Em análise", "2015-01-01", None, 5, 1, None, None, "", 0], None
    d = [*a[:1], "AT", *a[2:]]
    assert comparar({"c": a}, {"c": d}) == [["c", "situacao", "PE", "AT"]]
    assert comparar({"c": a}, {"c": d}, desde="2026-08-02") == [["c", "sem_data", "PE", "AT"]]
    d[ATU] = "2026-09-01"
    assert comparar({"c": a}, {"c": d}, desde="2026-08-02") == [["c", "situacao", "PE", "AT"]]


def test_ausencia_se_prova_com_o_bloco_inteiro(amb):
    _, im, _, roda, tmp, _ = amb
    roda()
    falta = im[0]["cod_imovel"][:11] + "0" * 28 + "BEEF"
    ausente = acompanhar([falta], leitor(str(tmp / "a")))["itens"][0]["ausencia"]
    assert ausencia_ok(ausente)
    (tmp / "aus.json").write_text(json.dumps(ausente))
    menos = {**ausente, "bloco": ausente["bloco"][1:]}                       # esconder um registro quebra a prova
    outro = {**ausente, "codigo": falta[:-1] + "0"}                          # não vale para um código de outro bloco
    assert not ausencia_ok(menos) and not ausencia_ok(outro)
    assert not ausencia_ok({**ausente, "codigo": ausente["bloco"][0][0]})    # nem para quem está na base


@pytest.mark.skipif(not shutil.which("openssl"), reason="precisa do openssl")
def test_carimbo_de_autoridade_externa(amb, monkeypatch):
    """Uma autoridade de verdade, feita com o OpenSSL, assina a última linha do diário."""
    *_, roda, tmp, _ = amb
    roda()
    ssl = lambda *a: subprocess.run(["openssl", *a], cwd=tmp, check=True, capture_output=True)
    ssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "k.pem", "-out", "c.pem", "-days", "2", "-subj", "/CN=TSA",
        "-addext", "extendedKeyUsage=critical,timeStamping")
    (tmp / "tsa.cnf").write_text("[tsa]\ndefault_tsa=t\n[t]\nserial=s\ncrypto_device=builtin\nsigner_cert=c.pem\nsigner_key=k.pem\n"
                                 "default_policy=1.2.3.4\ndigests=sha256\nsigner_digest=sha256\nordering=no\ntsa_name=no\ness_cert_id_chain=no\n")
    (tmp / "s").write_text("01\n")

    vezes = []

    def responde(req, timeout):
        vezes.append(1)
        if len(vezes) == 1:
            raise OSError("a rede tropeçou")
        (tmp / "q.tsq").write_bytes(req.data)
        ssl("ts", "-reply", "-config", "tsa.cnf", "-queryfile", "q.tsq", "-out", "r.tsr")
        return open(tmp / "r.tsr", "rb")
    monkeypatch.setattr("nossocar.carimbo.urllib.request.urlopen", responde)
    v1 = tmp / "a" / "v1"
    quando = carimbo.carimbar(str(v1), espera=0)
    assert len(vezes) == 2
    linha = (v1 / "diario.txt").read_text().splitlines()[-1]
    assert quando and quando[:2] == "20" and carimbo.ler((v1 / "carimbos/000001.tsr").read_bytes(), modelo.sha(linha)) == quando
    ssl("ts", "-verify", "-digest", modelo.sha(linha), "-in", str(v1 / "carimbos/000001.tsr"), "-CAfile", "c.pem")
    assert verificar(str(tmp / "a"))[0] == []
    (tmp / "carimbo.json").write_text(json.dumps([linha, (v1 / "carimbos/000001.tsr").read_bytes().hex(), quando]))
    (v1 / "carimbos/000001.tsr").write_bytes(b"x" * 900)
    assert any("carimbo" in e for e in verificar(str(tmp / "a"))[0])


def test_site_da_regiao(tmp_path):
    """Comprimido e em pacotes, o estado continua conferível byte a byte, e uma troca aparece."""
    from nossocar.empacotar import estado, portal, regiao
    v1 = Path("publico/v1")
    b = tmp_path / "dados-sul"
    pasta = Path(estado("publico", str(b)))
    ufs, peso = regiao(str(b))
    assert ufs == ["SC"] and peso > 0
    r = json.loads((b / "indice.json").read_text())[0]
    man = json.loads((v1 / f"publicacoes/{r['publicacao']:06d}.json").read_text())
    assert r["total"] == man["total"] and sum(q[2] for q in r["quadros"]) <= man["total"] and r["nomes"][0] == man["municipios"][0]["nome"]
    erros, res = verificar(str(pasta))
    assert erros == [] and res["registros"] == man["total"]
    p = pasta / "d" / "0.json.gz"
    p.write_bytes(gzip.compress(gzip.decompress(p.read_bytes()).replace(b'"AT"', b'"PE"', 1)))
    assert any("diferente do publicado" in e for e in verificar(str(pasta))[0])
    portal("web", str(tmp_path / "site"))
    casca = (tmp_path / "site/sw.js").read_text()
    for nome, quantos in (("index.html", 12), ("painel.html", 11), ("dados.html", 5), ("diario.html", 5), ("o-que-faz.html", 3)):
        pagina = (tmp_path / "site" / nome).read_text()
        versoes = re.findall(r'<script src="([a-z0-9]+\.js)\?v=([0-9a-f]{10})"(?: defer)?>', pagina)
        assert len(versoes) == quantos == len(re.findall(r"<script src=", pagina)) and "nossocar-brasil" in pagina
        if nome == "index.html":            # o globo é baixado depois da página, também pela versão certa
            depois = re.findall(r"([a-z0-9]+\.js)\?v=([0-9a-f]{10})", re.search(r'data-depois="([^"]+)"', pagina)[1])
            assert [n for n, _ in depois] == ["tres.js", "globo.js"]
            versoes += depois
        assert all(hashlib.sha256((tmp_path / "site" / n).read_bytes()).hexdigest().startswith(v) for n, v in versoes)
    for nome in ("index.html", "painel.html", "dados.html", "diario.html", "o-que-faz.html", "funcionamento.html"):      # a política de segurança: só roda o que é nosso
        pagina = (tmp_path / "site" / nome).read_text()
        regra = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]+)">', pagina)
        assert pagina.index(regra[0]) < pagina.index("<script") and "unsafe-inline" not in re.search(r"script-src [^;]+", regra[1])[0]
        for dentro in re.findall(r"<script>(.*?)</script>", pagina, re.S):
            assert f"'sha256-{base64.b64encode(hashlib.sha256(dentro.encode()).digest()).decode()}'" in regra[1]
        assert not re.search(r"\son[a-z]+=[\"']", pagina)
    assert json.loads((tmp_path / "site/luzes.json").read_text())["total"] > 20000
    assert re.search(r'const CASCA = "casca-[0-9a-f]{10}"', casca)


def test_coletor(amb):
    """Leitura guardada como veio: retoma se cair, dá a mesma base que a leitura direta e recusa resposta trocada."""
    from nossocar import coletor
    from nossocar.fonte import FonteLeitura
    *_, tmp, cfg = amb
    avisos = []

    def cai(m):
        avisos.append(m)
        if len(avisos) == 2:
            raise KeyboardInterrupt
    with pytest.raises(KeyboardInterrupt):
        coletor.ler(cfg, "SC", str(tmp / "l"), cai)
    p = coletor.ler(cfg, "SC", str(tmp / "l"), avisos.append)
    direto = list(FonteWFS(cfg["fonte"], "SC").ler())
    f = FonteLeitura(p)
    assert f.total() == f.ficha["lidos"] == len(direto) and list(f.ler()) == direto
    e = atualizar(cfg, str(tmp / "c"), FonteLeitura(p), "2026-11-02", True, 2)
    assert e["resultado"] == "publicada" and verificar(str(tmp / "c"))[0] == []
    b = gzip.decompress(Path(p).read_bytes())
    Path(p).write_bytes(gzip.compress(b.replace(b'"AT"', b'"PE"', 1)))
    with pytest.raises(Exception, match="alterada"):
        list(FonteLeitura(p).ler())


def test_regioes_cobrem_o_pais():
    from nossocar.coletor import REGIOES
    ufs = " ".join(REGIOES.values()).split()
    assert len(ufs) == len(set(ufs)) == 27
    for r, u in REGIOES.items():
        assert all(f'"{x}"' in (RAIZ / f"regioes/dados-{r}/.github/workflows/atualizar.yml").read_text() for x in u.split())


def test_dia_no_horario_de_brasilia():
    assert modelo.data("2016-05-19T01:11:55.185Z") == "2016-05-18"       # 22h11 do dia 18
    assert modelo.data("2016-12-10T01:30:00Z") == "2016-12-09"           # 23h30, no horário de verão
    assert modelo.data("2016-05-19T13:11:55.185Z") == modelo.data("2016-05-19") == "2016-05-19"
    assert modelo.data("19/05") is None


def test_cruzamento_com_satelite(tmp_path):
    """Metade da terra que saiu está desmatada: o corte por linhas acha a metade, sem contar o que ficou nem anos antigos."""
    from nossocar import cruzamento
    ret = lambda x0, x1: [[[(x0, -27.0), (x1, -27.0), (x1, -26.99), (x0, -26.99), (x0, -27.0)]]]
    f = tmp_path / "p.gz"
    with gzip.open(f, "wt") as g:
        for ano, x0, x1 in ((2015, -49.995, -49.985), (2016, -49.995, -49.985), (2006, -50.0, -49.98)):   # dois anos no mesmo lugar contam uma vez
            g.write(json.dumps([ano, None, geo.codificar(ret(x0, x1), 5)]) + "\n")
    assert cruzamento.abrir(str(f)) == 2
    fora, dentro, anos = cruzamento.cruzar(ret(-50.0, -49.98), ret(-50.0, -49.99))
    assert fora == pytest.approx(geo.area(ret(-49.99, -49.985)), rel=.01) and dentro == 0 and anos == [2015, 2016]
    assert cruzamento.cruzar(ret(-50.0, -49.99), ret(-50.0, -49.98))[1] == pytest.approx(fora, rel=.01)
    assert cruzamento.cruzar(ret(-51.0, -50.9), ret(-51.0, -50.95)) == (0, 0, [])


def test_cancelado_que_reaparece_nao_e_novo():
    base_ = ["SC-4209102-" + "A" * 32, "CA", "IRU", "x", "2016-01-01", None, 100, 100, None, None, "", None]
    ativo = [*base_[:1], "AT", *base_[2:]]
    recente = [*ativo[:4], "2026-12-18", *ativo[5:]]
    c = base_[0]
    assert comparar({}, {c: base_})[0][1] == "sem_data"
    assert comparar({}, {c: ativo})[0][1] == "novo"
    assert comparar({}, {c: ativo}, desde="2026-12-17")[0][1] == "sem_data"      # já existia: só o outro arquivo não trazia
    assert comparar({}, {c: recente}, desde="2026-12-17")[0][1] == "novo"


def test_com_quem_esta_a_bola():
    e = modelo.etapa
    assert [e("Aguardando análise"), e("Em análise"), e("Aguardando análise, após revisão ou atendimento da notificação")] == [0, 0, 0]
    assert [e("Analisado, aguardando atendimento a notificação"), e("Analisado, em regularização ambiental (Lei nº 12.651/2012)")] == [1, 1]
    assert [e("Analisado, em conformidade com a Lei nº 12.651/2012"), e("Analisado sem pendências"), e("Cancelado por decisão judicial"), e(None)] == [2, 2, 3, 4]


def test_coordenada_fora_do_brasil_e_desenho_invalido():
    assert geo.valido([[QUAD]])
    assert not geo.valido([[[(x, 236420472.0 if i == 2 else y) for i, (x, y) in enumerate(QUAD)]]])


def test_prodes_aceita_sigla_e_nome_do_estado(tmp_path, monkeypatch):
    """O Cerrado e o Pampa gravam o estado por extenso. Só com a sigla, quase todo o bioma ficava de fora."""
    import io
    import urllib.parse
    from nossocar import prodes
    pedidos = []

    def responde(req, timeout):
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(req.full_url).query))
        pedidos.append(q["cql_filter"])
        x = {"properties": {"year": 2012, "image_date": "2012-08-01"},
             "geometry": {"type": "Polygon", "coordinates": [[[-50, -15], [-49.9, -15], [-49.9, -14.9], [-50, -15]]]}}
        return io.BytesIO(json.dumps({"features": [x], "numberMatched": anunciado}).encode())
    monkeypatch.setattr(prodes.urllib.request, "urlopen", responde)
    anunciado = 1
    assert prodes.baixar("GO", str(tmp_path / "GO.gz"), avisa=lambda *_: None) == 2
    assert all("'GO'" in p and "'GOIÁS'" in p and "2009" in p for p in pedidos)
    assert set(prodes.NOMES) == set(prodes.BIOMAS) and len(prodes.NOMES) == 27
    anunciado = 7                       # entrega incompleta não passa em silêncio
    with pytest.raises(ValueError):
        prodes.baixar("GO", str(tmp_path / "GO2.gz"), avisa=lambda *_: None)


def test_imovel_com_codigo_de_outro_estado(tmp_path):
    """Achado real: 29 imóveis têm código de um estado e hoje estão na base do vizinho. O resumo avisa, e o município não conta duas vezes."""
    from nossocar.empacotar import resumo
    from nossocar.modelo import SIGLA
    v1 = tmp_path / "v1"
    shutil.copytree("publico/v1", v1)
    r = resumo(str(tmp_path))
    assert r["fora"] == [] and len(set(r["ibges"])) == r["municipios"] and len(SIGLA) == 27
    n = json.loads((v1 / "atual.json").read_text())["publicacao"]
    p = v1 / f"publicacoes/{n:06d}.json"
    p.write_text(p.read_text().replace('"uf": "SC"', '"uf": "PR"').replace('"uf":"SC"', '"uf":"PR"'))
    r = resumo(str(tmp_path))
    assert len(r["fora"]) == r["total"] and r["fora"][0].startswith("SC-42")


def test_desenho_longe_do_municipio_ganha_alerta():
    from nossocar.qualidade import _longe
    quadra = lambda x, y: [[[(x, y), (x + .01, y), (x + .01, y + .01), (x, y + .01), (x, y)]]]
    pols = {f"i{k}": quadra(-42 + k % 7 * .03, -20.1 + k // 7 * .03) for k in range(40)}
    assert _longe(pols) == []
    pols["mar"] = quadra(-36.03, -20.04)
    assert _longe(pols) == ["mar"]
    assert _longe({k: pols[k] for k in ("i0", "i1", "mar")}) == []        # com poucos imóveis não há como dizer


def _fontes_credito(d, uf, cod, temas=0.0, lista_ha=0.0, polis=(), area_ha=""):
    """Arquivos pequenos no formato das três fontes do crédito rural."""
    import hashlib
    from nossocar import geo
    with gzip.open(d / "prodes.gz", "wt") as f:
        for ano, dia, pol, bioma in polis:
            f.write(json.dumps([ano, dia, geo.codificar(pol, 5), bioma]) + "\n")
    linha = json.dumps({"features": [{"properties": {"cod_imovel": cod, "sobreposicao_area_indigena": temas}}]}).encode() + b"\n"
    with gzip.open(d / "temas.gz", "wb") as f:
        f.write(json.dumps({"data": "2026-12-22", "lotes": [["iru:area_indigena", 1, hashlib.sha256(linha).hexdigest()]]}).encode() + b"\n" + linha)
    with gzip.open(d / "lista.gz", "wt", encoding="utf-8-sig") as f:
        f.write("cod_imovel;area_imovel_ha;bioma;prodes_2019_ha;prodes_2021_ha;prodes_2026_ha;total_prodes_2019_2026;data_processamento\n")
        f.write(f"{cod};{area_ha};Mata Atlântica;0.00;{lista_ha};1.00;{lista_ha + 1};2026-12-21 03:00:00\n")
    return [str(d / x) for x in ("prodes.gz", "temas.gz", "lista.gz")]


def test_credito_rural_mede_o_desmatamento_dentro_do_imovel():
    from nossocar import credito, geo
    ret = lambda x0, y0, x1, y1: [[(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]]
    im = ret(-50.0, -27.0, -49.98, -26.98)                                     # cerca de 2 km de lado
    mede = lambda p: credito.comum(im, geo.limites([im]), p, geo.limites([p]))
    dentro = ret(-49.995, -26.995, -49.99, -26.99)
    assert mede(dentro) == pytest.approx(geo.area([dentro]), rel=.002)
    metade = ret(-50.005, -26.995, -49.995, -26.99)                            # só metade está dentro
    assert mede(metade) == pytest.approx(geo.area([metade]) / 2, rel=.005)
    assert mede(ret(-50.01, -26.995, -50.001, -26.99)) == 0                    # ao lado
    assert mede(ret(-50.01, -26.995, -49.9996, -26.99)) == 0                   # entra só 40 m: fica na faixa de tolerância
    assert mede(ret(-50.01, -26.995, -49.9985, -26.99)) > 0                    # entra 150 m: conta


def test_lista_do_inpe_medida_no_contorno_antigo_nao_vale(tmp_path, monkeypatch):
    """Caso real de 30/12/2026: o imóvel foi de 11.250 para 1.032 ha, e a lista ainda trazia 4.523 ha de derrubada, mais do que a terra inteira."""
    from nossocar import credito
    cod = "MA-2103000-" + "A" * 32
    fontes = _fontes_credito(tmp_path, "MA", cod, lista_ha=4522.79, area_ha=11249.6663)
    lista, dia = credito.ler_lista(fontes[2], "MA")
    monkeypatch.setattr(credito, "_lista", lista)
    assert dia == "2026-12-21"
    assert credito.da_lista(cod, 1032.0362e4) == {}                                                     # outra terra: a conta é a nossa
    assert credito.da_lista(cod, 11249.67e4) == {"mata-atlantica": {2021: 45227900, 2026: 10000}}       # a mesma: a lista vale
    assert credito.da_lista("MA-2103000-" + "B" * 32, 1e4) == {}
    assert credito.ler_lista(_fontes_credito(tmp_path, "MA", cod, lista_ha=5.0)[2], "MA")[0][cod]["area"] == 0      # sem a área na lista, ela vale como antes
    monkeypatch.setattr(credito, "_lista", {cod: {"mata-atlantica": {2021: 50000}, "area": 0}})
    assert credito.da_lista(cod, 1e4) == {"mata-atlantica": {2021: 50000}}


def test_credito_rural_do_calculo_ao_site(tmp_path):
    from nossocar import credito, empacotar, geo
    from nossocar.modelo import AREA, GEOM, MOD, SIT, TIPO
    from nossocar.publicar import ler_particoes
    shutil.copytree("publico/v1", tmp_path / "v1")
    alvo = max((r for m in MUNICIPIOS for r in ler_particoes(f"publico/v1/imoveis/{m[0]}").values()
                if r[SIT] == "AT" and r[TIPO] == "IRU" and r[GEOM] and geo.valido(geo.decodificar(r[GEOM])) and (r[MOD] or 0) > 150000), key=lambda r: r[AREA])
    x0, y0, x1, y1 = geo.limites(geo.decodificar(alvo[GEOM]))
    tudo = [[[(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]]]
    area = geo.area(geo.decodificar(alvo[GEOM])) / 1e4
    fontes = _fontes_credito(tmp_path, "SC", alvo[0], temas=12.5, lista_ha=round(area, 2),
                             polis=[(2021, "2021-08-01", tudo, 3), (2019, "2019-07-20", tudo, 3)])      # o de julho de 2019 não conta
    c = credito.cruzar(str(tmp_path), *fontes, processos=2)
    assert c["total"]["temas"][0] == 1 and c["conferencia"]["iguais"] == 1 and c["conferencia"]["so_inpe"] == 0
    assert c["conferencia"]["diferenca_mediana"] < .01
    a = json.loads((tmp_path / "v1" / "credito" / f"{alvo[0][3:10]}.json").read_text())
    temas, prodes, lim, oficial = a["x"][alvo[0][11:11 + a["k"]]]
    assert temas[0] == 125000 and lim == 1 and prodes[0][0] == 3 and [x[0] for x in prodes[0][1:]] == [2021]
    assert len(a["cod"]) == a["k"] * len(a["sit"]) == a["k"] * len(a["porte"])
    b = empacotar.estado(str(tmp_path), str(tmp_path / "site"))
    r = json.loads(open(os.path.join(b, "resumo.json")).read())
    assert r["credito"]["acima"] == c["total"]["acima"] and verificar(b)[0] == []
    assert f"1 {alvo[0]}" in gzip.open(os.path.join(b, "verde.txt.gz"), "rt").read().splitlines()          # entra na fila do acervo da reserva e da APP
    q = json.loads(open(os.path.join(b, "problemas.json")).read())
    assert len(q["municipios"]) == r["municipios"] and sum(m[0] for m in q["municipios"]) >= 1 and q["raiz"] == r["raiz"]
    empacotar.regiao(str(tmp_path / "site"))
    assert json.loads((tmp_path / "site/luzes.json").read_text())["cel"] == []          # sem embargos nesta base de teste
    # Quem mudou depois da leitura dos cruzamentos aparece como ainda não conferido.
    num = json.loads((tmp_path / "v1/atual.json").read_text())["publicacao"]
    muda = {e[1] for f in (tmp_path / "v1/historico").glob("*.json") for e in json.loads(f.read_text()) if e[0] == num and e[2] in ("novo", "area", "desenho")}
    linhas = [json.loads(x) for x in (tmp_path / "v1/diario.txt").read_text().splitlines()]
    antes = max(x["data"] for x in linhas if x["resultado"] == "publicada" and x["publicacao"] < num)
    f = Path(fontes[1])
    f.write_bytes(gzip.compress(re.sub(rb'"data": ?"[0-9-]+"', b'"data":"' + antes.encode() + b'"', gzip.decompress(f.read_bytes()), count=1)))
    c = credito.cruzar(str(tmp_path), *fontes, processos=2)
    achou = {x for f in (tmp_path / "v1/credito").glob("*.json") for a in [json.loads(f.read_text())] for x in a.get("novos", [])}
    assert 0 < c["total"]["sem_temas"] <= len(muda) and achou and all(any(m[11:].startswith(x) for m in muda) for x in achou)
    p = next(tmp_path.glob("site/sc/c/*.json.gz"))
    p.write_bytes(gzip.compress(gzip.decompress(p.read_bytes()).replace(b'"sit":"', b'"sit":"0', 1)))
    assert any("credito/" in e for e in verificar(b)[0])                       # um número trocado aparece na auditoria


def test_grupo_de_credito_igual_ao_da_pagina():
    """A mesma tabela é conferida em web.test.cjs: a contagem por região e a resposta de um imóvel não podem discordar."""
    from nossocar.empacotar import grupo
    for sit, x, ibama, certo in json.loads(Path("testes/grupos.json").read_text()):
        assert grupo(sit, x, ibama) == certo, (sit, x, ibama)


def test_luzes_somam_o_que_falta_no_sicar():
    from nossocar.empacotar import luzes, somar_luzes
    p = lambda n, l: {"sem_marca": n, "ibama": "2026-12-23", "luzes": l}
    a = luzes([("PR", ["Rio Negro"], p(6, [[1, 2, 5, 0]]))])
    b = luzes([("SC", ["Mafra", "Itaiópolis"], p(4, [[1, 2, 3, 0], [1, 3, 1, 1]]))])
    s = somar_luzes([a, b])
    assert s["total"] == 10 and s["cel"] == [1, 2, 8, 0, 1, 3, 1, 1] and s["nomes"] == ["Rio Negro PR", "Itaiópolis SC"]     # um imóvel sem posição conta, mas não acende


def test_cruzamentos_do_sicar_alterados_sao_recusados(tmp_path):
    from nossocar import credito
    fontes = _fontes_credito(tmp_path, "SC", "SC-4209102-" + "A" * 32, temas=1.0)
    assert credito.ler_temas(fontes[1], "SC")[0]
    b = gzip.decompress(open(fontes[1], "rb").read()).replace(b"1.0", b"0.0")
    open(fontes[1], "wb").write(gzip.compress(b))
    with pytest.raises(ValueError):
        credito.ler_temas(fontes[1], "SC")


class SicarDeMentira:
    """Responde como o leitor de São Paulo, a partir de uma lista de imóveis em memória."""
    def __init__(self, itens, pagina=10000):
        self.itens, self.pagina, self.pedidos, self.bytes, self.feitos, self.apaga = itens, pagina, 0, 0, [], False

    def pede(self, **q):
        self.pedidos += 1
        self.feitos.append(q)
        i = sorted(self.itens, key=lambda p: p["cod_imovel"])
        apos = q.get("apos", "")
        if q["pedido"] == "total":
            return json.dumps({"total": len(i)}).encode()
        if q["pedido"] == "mudancas":
            r = [p for p in i if (p.get(q["campo"]) or "") >= q["desde"] and p["cod_imovel"] > apos][:q["n"]]
        elif q["pedido"] == "imoveis":
            r = [] if self.apaga else [p for p in i if p["cod_imovel"] in q["codigos"]]
        else:
            import base64
            e = base64.b64decode(q["esperados"])
            e = {e[k:k + 6]: k // 6 for k in range(0, len(e), 6)}
            r = [p for p in i if p["cod_imovel"] > apos][:self.pagina]
            hs = [mudancas.resumo(p) for p in r]
            return json.dumps({"n": len(r), "ultimo": r[-1]["cod_imovel"] if r else None, "sha256": "0", "novos": [p for p, h in zip(r, hs) if h not in e],
                               "faltam": sorted(set(e.values()) - {e.get(h) for h in hs})}).encode()
        return json.dumps({"features": [{"properties": p, "geometry": {"type": "MultiPolygon", "coordinates": [[[[p["v"], 1], [2, 2], [3, 1], [p["v"], 1]]]]}} for p in r]}, indent=1).encode()


@pytest.fixture
def copia(tmp_path):
    """Uma leitura completa de 700 imóveis, do dia 22, e o Sicar de mentira que vai mudar depois."""
    p = lambda i, **k: {"cod_imovel": f"SC-4200051-{i:032X}", "status_imovel": "AT", "dat_criacao": "2020-01-01T10:00:00Z", "area": i + .1234, "condicao": "Aguardando análise",
                        "m_fiscal": .5, "tipo_imovel": "IRU", "municipio": "Abdon Batista", "cod_municipio_ibge": 4200051, "v": 1, **k}
    s = SicarDeMentira([p(i) for i in range(0, 1400, 2)], 100)
    linha = mudancas._linha(s.pede(pedido="mudancas", campo="dat_criacao", desde="2000-01-01", n=9999))[0]
    base = tmp_path / "SC-2026-12-22.leitura.gz"
    base.write_bytes(gzip.compress(json.dumps({"formato": "nossocar/leitura/1", "uf": "SC", "anunciado": 700, "lidos": 700, "data": "2026-12-22", "de": "2026-12-22T20:00:00Z", "ate": "2026-12-22T20:10:00Z",
                                               "lotes": [[700, modelo.sha(linha)]]}).encode() + b"\n" + linha))
    return s, p, str(base), str(tmp_path / "ramo")


def _igual(fonte, s):
    chave = lambda p: (p["cod_imovel"], p["status_imovel"], p["area"], p["condicao"])
    assert sorted((chave(p), g["coordinates"][0][0][0][0]) for p, g in fonte.ler()) == sorted((chave(p), p["v"]) for p in s.itens)


class HistoriaDeMentira:
    """Responde como o leitor: a página cheia deixa o último imóvel, que pode estar cortado, para a próxima."""
    def __init__(self, linhas):
        self.linhas, self.pedidos, self.extra = sorted(linhas), [], 0

    def pede(self, **q):
        self.pedidos.append(q)
        if q.get("so_total"):
            return json.dumps({"total": len(self.linhas)}).encode()
        resto = [x for x in self.linhas if x[0] > q.get("apos", "")]
        pagina, n = resto[:q.get("n", 9999)], q.get("n", 9999)
        cheia = len(pagina) == n
        if cheia:
            pagina = [x for x in pagina if x[0] != pagina[-1][0]]
        por = {}
        for c, *v in pagina:
            por.setdefault(c, []).append(v)
        return json.dumps({"total": len(resto) + self.extra, "n": len(pagina), "cheia": cheia, "ultimo": max(por, default=None), "itens": [[c, v] for c, v in por.items()]}).encode()


def test_a_copia_da_historia_para_e_continua(tmp_path):
    from nossocar import historia
    cod = lambda i: f"SC-4200051-{i:032X}"
    linhas = [(cod(i), f"20{15 + k}-01-02", 1000 * k, f"d{i}-{k}") for i in range(0, 400, 2) for k in range(1 + i % 3)]
    s, t, p = HistoriaDeMentira(linhas), [0], str(tmp_path)
    def relogio():
        t[0] += 1
        return t[0]
    fim, f = historia.copiar(s, p, "SC", minutos=.2, n=50, relogio=relogio)             # o tempo acaba no meio
    assert not fim and 0 < f["linhas"] < len(linhas)
    with open(tmp_path / "historia-SC.jsonl.gz", "ab") as a:
        a.write(b"meia pagina perdida")                                                   # a máquina caiu no meio de uma gravação
    while not fim:
        fim, f = historia.copiar(s, p, "SC", minutos=.2, n=50, relogio=relogio)
    assert f["linhas"] == len(linhas) == f["anunciado"] and f["imoveis"] == 200
    lidas = [json.loads(x) for x in gzip.open(tmp_path / "historia-SC.jsonl.gz", "rt")]
    assert [(c, *v) for c, l in lidas for v in l] == s.linhas                            # nada repetido, nada faltando, em ordem
    n = len(s.pedidos)
    assert historia.copiar(s, p, "SC")[0] and len(s.pedidos) == n                         # já copiado: nenhum pedido
    lento = HistoriaDeMentira(linhas)
    fim, f = historia.copiar(lento, str(tmp_path / "b"), "SC", minutos=99, n=10, relogio=lambda: t.append(t[-1] + 40) or t[-1])
    assert not fim and f["lento"] and len(lento.pedidos) == historia.FOLEGO               # o Sicar demorou: para
    falta = HistoriaDeMentira(linhas)
    falta.extra = 50
    with pytest.raises(historia.FonteIndisponivel, match="anunciadas"):
        historia.copiar(falta, str(tmp_path / "c"), "SC")
    r = historia.contar(s, ["arl_proposta"])
    assert len(r["envios"]) == 27 and r["declarado"] == {"arl_proposta": len(linhas)}


def test_a_historia_cresce_sem_perguntar_ao_sicar(tmp_path):
    from nossocar import historia
    cod, p = lambda i: f"SC-4200051-{i:032X}", str(tmp_path)
    with gzip.open(tmp_path / "historia-SC.jsonl.gz", "wt") as f:
        f.write("".join(historia._json(x) + "\n" for x in ([cod(2), [["2018-01-01", 50, "A"]]], [cod(4), [["2018-01-01", 50, "A"], ["2021-01-01", 60, "B"]]])))
    def publica(n, *l):
        with gzip.open(tmp_path / f"{n}.json.gz", "wt") as f:
            json.dump(l, f)
        return {n: str(tmp_path / f"{n}.json.gz")}
    le = lambda: {c: resto for c, *resto in (json.loads(x) for x in gzip.open(tmp_path / "historia-SC.jsonl.gz", "rt"))}
    dia1 = publica(7, [cod(1), "2020-05-05", None, 10, "X", "2027-01-05"], [cod(2), "2022-02-02", None, 50, "A", "2027-01-05"], [cod(4), "2021-01-01", "2026-12-30", 60, "B", "2027-01-05"], [cod(9), "2019-09-09", None, 5, "N", "2027-01-05"])
    assert historia.crescer(p, "SC", dia1) == 0                                           # a cópia ainda não terminou
    historia._ficha(p, "historia-SC", fim=True, ate="2027-01-03T05:00:00Z")
    assert historia.crescer(p, "SC", dia1) == 4 and historia.crescer(p, "SC", dia1) == 0  # a mesma publicação não entra duas vezes
    r = le()
    assert list(r) == [cod(1), cod(2), cod(4), cod(9)]
    assert r[cod(1)] == [[["2020-05-05", 10, "X"]], "2027-01-05"]                         # nunca tinha trocado
    assert r[cod(2)] == [[["2018-01-01", 50, "A"], ["2022-02-02", 50, ""]], "2027-01-05"]  # mesmo desenho: guarda só a data
    assert r[cod(4)] == [[["2018-01-01", 50, "A"], ["2021-01-01", 60, "B"]], "2027-01-05"]  # a cópia do Sicar já tinha este envio
    historia.crescer(p, "SC", {**dia1, **publica(8, [cod(1), "2020-05-05", "2027-01-20", 12, "Y", "2027-02-01"])})
    assert le()[cod(1)] == [[["2020-05-05", 10, "X"], ["2027-01-05", 12, "Y"]], "2027-02-01"]  # a data é a do envio, não a da última atualização
    total = historia.montar(p, str(tmp_path / "site"), ["SC", "RS"])
    ind = json.loads((tmp_path / "site/sc/indice.json").read_text())
    assert ind["imoveis"] == 4 and ind["trocas"] == 8 and ind["nivel"] == {"4200051": 0} and total > 0 and not (tmp_path / "site/rs").exists()
    assert [x[0] for x in json.loads(gzip.open(tmp_path / "site/sc/4200051-.json.gz").read())] == [cod(1), cod(2), cod(4), cod(9)]


def test_o_site_da_historia_vem_em_pedacos(tmp_path):
    from nossocar import historia
    cods = sorted(f"SC-4200051-{hashlib.md5(str(i).encode()).hexdigest().upper()}" for i in range(900))
    with gzip.open(tmp_path / "historia-SC.jsonl.gz", "wt") as f:
        f.write("".join(historia._json([c, [["2018-01-01", 50, "A"]]]) + "\n" for c in cods))
    historia._ficha(str(tmp_path), "historia-SC", fim=True, ate="x")
    historia.montar(str(tmp_path), str(tmp_path / "site"), ["SC"])
    n = json.loads((tmp_path / "site/sc/indice.json").read_text())["nivel"]["4200051"]
    assert n == 2
    for c in cods[::97]:
        assert c in [x[0] for x in json.loads(gzip.open(tmp_path / f"site/sc/4200051-{c[11:11 + n]}.json.gz").read())]


def test_a_publicacao_guarda_os_envios_que_deixaram_de_valer(amb):
    s, im, g, roda, tmp, cfg = amb
    from nossocar.modelo import COD, GEOM, AREA
    from nossocar.publicar import ler_particoes
    roda("2026-11-02")
    le = lambda: {r[COD]: r for i in ("4209102", "4205803", "4204202") for r in ler_particoes(str(tmp / "a/v1/imoveis" / i)).values()}
    antes = le()
    assert json.loads(gzip.open(tmp / "a/trocas/000001.json.gz").read()) == []
    a, b, c = [x for x in im if x["cod_imovel"] in antes and antes[x["cod_imovel"]][GEOM]][:3]
    a["dat_criacao"] = "2026-11-03T12:00:00Z"                                              # enviado de novo, igual
    b["condicao"] = "Em análise"                                                          # só andou na análise: não é envio novo
    roda("2026-11-03")
    l = json.loads(gzip.open(tmp / "a/trocas/000002.json.gz").read())
    assert [x[0] for x in l] == [a["cod_imovel"]] and l[0][3] == antes[a["cod_imovel"]][AREA] and l[0][5] == "2026-11-03" and l[0][4]
    assert not any("trocas" in str(f) for f in (tmp / "a/v1").rglob("*"))                 # não vai para o site nem muda o que é assinado


def test_reserva_atrasada_nao_empurra_a_leitura_do_dia_seguinte():
    lido, em = "2026-12-28T06:10:25Z", mudancas.em_dia                                                # 3h10 em Brasília
    assert em(lido, 18, "dia", "2026-12-29T01:09:42Z")                                                # 22h09 do mesmo dia: 19 horas depois, e já foi lido hoje
    assert not em(lido, 8, "dia", "2026-12-29T06:10:00Z")                                             # 3h10 do dia seguinte: lê
    assert not em(lido, 18, "dia", "2026-12-29T10:10:00Z")                                            # a das 3h10 falhou: a reserva das 7h10 lê
    assert not em("2026-12-29T01:10:01Z", 18, "dia", "2026-12-29T10:10:00Z")                          # lido às 22h10 da véspera: hoje ainda não foi
    assert em("2026-12-29T02:50:00Z", 18, "dia", "2026-12-29T03:30:00Z")                              # virou o dia há pouco: não pede duas vezes seguidas
    assert em("2026-12-27T00:00:00Z", 72, "repasso", "2026-12-29T10:00:00Z") and not em("2026-12-25T00:00:00Z", 72, "repasso", "2026-12-29T10:00:00Z")


def test_leitura_do_dia_junta_so_o_que_mudou(copia, monkeypatch):
    monkeypatch.setattr(mudancas, "PAGINA_DIA", 3)
    s, p, base, ramo = copia
    cfg = {"com_data": [], "base": "2026-12-22"}
    s.itens[10] = p(20, dat_criacao="2026-12-23T12:00:00Z", area=99, v=5)                             # contorno refeito
    s.itens += [p(i, dat_criacao="2026-12-23T13:00:00Z", v=7) for i in (1, 3, 5, 7)]                   # novos
    assert mudancas.rodada(s, cfg, ramo, ["SC"], avisa=lambda m: None) == 0
    assert s.feitos[-1]["campo"] == "dat_criacao" and s.feitos[-1]["desde"] == "2026-12-21"
    f = mudancas.FonteAcompanhada(base, mudancas.arquivos(ramo, "SC"))
    assert f.total() == 704 and f.composicao()["leituras"][0]["lidos"] == 5
    _igual(f, s)
    assert len(f.lotes) == 3                                                                          # a completa e duas páginas
    n = s.pedidos                                                                                     # lido agora há pouco: a segunda chance do dia não pede nada
    assert mudancas.rodada(s, cfg, ramo, ["SC"], atraso=10) == 0 and s.pedidos == n
    p0 = mudancas.arquivos(ramo, "SC")[0]
    Path(p0).write_bytes(gzip.compress(gzip.decompress(Path(p0).read_bytes()).replace(b'"AT"', b'"CA"', 1)))
    with pytest.raises(Exception, match="alterada"):
        list(mudancas.FonteAcompanhada(base, [p0]).ler())


def test_repasso_acha_o_que_a_data_nao_avisa(copia, monkeypatch):
    monkeypatch.setattr(mudancas, "JANELA", 105)
    s, p, base, ramo = copia
    s.itens[30] = p(60, status_imovel="CA", condicao="Cancelado por duplicidade", v=2)                 # situação trocada, data velha
    s.itens[31] = p(62, area=5, v=3)
    del s.itens[100:112]                                                                              # saíram da base
    s.itens += [p(i, v=9) for i in range(501, 541, 2)] + [p(9001, v=9)]                                 # entraram sem data nova, inclusive depois do último
    fonte = mudancas.FonteAcompanhada(base)
    c, f = mudancas.repasso(s, fonte, ramo, pagina=100)
    assert f["medida"] == {"mudaram": 2, "entraram": 21, "sairam": 12, "campos": {"area": 1, "condicao": 1, "situacao": 1}}
    assert f["conferidos"] == f["anunciado"] == len(s.itens) == 709
    _igual(mudancas.FonteAcompanhada(base, [c]), s)
    c2, f2 = mudancas.repasso(s, mudancas.FonteAcompanhada(base, [c]), ramo, pagina=100)           # sem mudança nova, nada é pedido além da lista
    assert f2["medida"]["mudaram"] == f2["lidos"] == 0 and s.feitos[-1]["pedido"] == "repasso"
    voltou = p(202, dat_criacao="2026-12-24T00:00:00Z", v=4)                                           # um que tinha saído volta depois
    s.itens.append(voltou)
    _, f3 = mudancas.repasso(s, mudancas.FonteAcompanhada(base, [c]), ramo, pagina=100)
    _igual(mudancas.FonteAcompanhada(base, mudancas.arquivos(ramo, "SC")), s)


def test_repasso_que_nao_fecha_nao_e_guardado(copia):
    s, p, base, ramo = copia
    for i in range(100):
        s.itens[i] = {**s.itens[i], "status_imovel": "PE"}
    s.apaga = True                      # a fonte deixa de devolver os imóveis pedidos: pareceriam 100 removidos
    with pytest.raises(Exception, match="não fecha"):
        mudancas.repasso(s, mudancas.FonteAcompanhada(base), ramo, pagina=100)
    assert mudancas.arquivos(ramo, "SC") == []


def test_rodada_para_quando_a_fonte_recusa(copia):
    s, p, base, ramo = copia
    vistos = []

    def pede(**q):
        vistos.append(q["uf"])
        raise (mudancas.FonteRecusou if q["uf"] == "AL" else mudancas.FonteIndisponivel)("x")
    s.pede = pede
    assert mudancas.rodada(s, {"com_data": ["AL"], "base": "2026-12-22"}, ramo, ["AC", "AL", "AM"], avisa=lambda m: None) == 3
    assert vistos == ["AC", "AL"]


def test_resumo_igual_nas_duas_linguagens():
    for f in json.loads((RAIZ / "testes/resumos.json").read_text()):
        assert int.from_bytes(mudancas.resumo(f["p"]), "big") == f["r"]


def test_quem_perde_a_vez_no_repasso_tem_segunda_chance(tmp_path):
    from nossocar.coletor import REGIOES
    ind = tmp_path / "indice.json"
    todos = " ".join(REGIOES.values()).split()
    ind.write_text(json.dumps({"ufs": {uf: {"repasso": {"data": "2027-01-08"}} for uf in todos if uf != "BA"} | {"PR": {"repasso": {"data": "2027-01-01"}}, "RS": {"dia": {"data": "2027-01-09"}}}}))
    ve = lambda hoje, base="2026-12-22": mudancas.vencidos(str(ind), base, hoje)
    assert ve("2027-01-09") == ["BA", "RS"]                     # nunca conferidos: conta desde a leitura inicial; PR, com oito dias, espera
    assert ve("2027-01-10") == ["BA", "RS", "PR"]               # a sexta perdida volta no domingo, e o mais antigo vai primeiro
    assert ve("2027-01-16", "2027-01-08") == ["PR"]
    assert len(ve("2027-01-17")) == 27                          # ninguém fica esquecido
    assert mudancas.vencidos(str(tmp_path / "nada.json"), "2027-01-01", "2027-01-09") == []


def test_pendentes(tmp_path):
    (tmp_path / "SC").mkdir()
    (tmp_path / "SC/atual.json").write_text('{"ultima_execucao":"2026-12-23"}')
    ind = tmp_path / "indice.json"
    ind.write_text('{"ufs":{"SC":{"dia":{"data":"2026-12-23"}}}}')
    ve = lambda hoje: mudancas.pendentes(str(ind), str(tmp_path), ["SC", "PR"], hoje)
    assert ve("2026-12-24") == ["PR"] and ve("2026-12-30") == ["SC", "PR"]      # PR nunca publicou; SC parado há uma semana
    ind.write_text('{"ufs":{"SC":{"dia":{"data":"2026-12-24"}},"PR":{}}}')
    assert ve("2026-12-24") == ["SC", "PR"]


def test_publicacao_diz_a_hora_da_leitura(amb):
    """A hora em que o Sicar foi lido segue para o site; quando a leitura não vale, fica a hora anterior."""
    from nossocar import coletor
    *_, tmp, cfg = amb
    p = coletor.ler(cfg, "SC", str(tmp / "l"), lambda m: None)
    f = mudancas.FonteAcompanhada(p)
    atualizar(cfg, str(tmp / "c"), f, "2026-11-02", True, 2)
    at = lambda: json.loads((tmp / "c/v1/atual.json").read_text())
    lido = at()["lido"]
    man = json.loads((tmp / "c/v1/publicacoes/000001.json").read_text())
    assert lido == f.ficha["ate"] and man["fonte"]["composicao"]["leituras"] == [] and verificar(str(tmp / "c"))[0] == []
    f = mudancas.FonteAcompanhada(p)
    f.ficha.update(ate="2027-01-01T00:00:00Z", anunciado=10 ** 6)
    assert atualizar(cfg, str(tmp / "c"), f, "2026-11-09", True, 2)["resultado"] == "bloqueada" and at()["lido"] == lido


class ConsultaDeMentira:
    """A Consulta Pública do CAR em memória, respondendo como o leitor de São Paulo."""
    def __init__(self, pagina=10000):
        self.carga, self.pagina, self.pedidos, self.estraga = "2026-12-17 01:05:05", pagina, [], None
        cod = lambda i: f"SC-4200051-{i:032X}"
        self.cruzados = {"iru": [f"{cod(i)};0;{i};0;0;0" for i in range(1, 24001)], "ast": [], "pct": [f"{cod(99999)};5;0;7;0;0"]}
        q = lambda x, y, t: {"type": "MultiPolygon", "coordinates": [[[[x, y], [x + t, y], [x + t, y + t], [x, y + t], [x, y]]]]}
        self.mapas = {"terra_indigena": [{"id": f"t{i}", "properties": {"nome": f"Terra  {i}", "uf": "SC"}, "geometry": q(-50 + i, -27, .3)} for i in range(3)],
                      "unidade_conservacao": [{"id": f"u{i}", "properties": {"nome": f"UC {i}", "uf": "SC", "categoria": "Parque"}, "geometry": q(-50, -28 + i, .1)} for i in range(25)],
                      "quilombo": [{"id": "q", "properties": {"nm_tq": "Quilombo", "sg_uf": "SC", "status": "TITULADO"}, "geometry": q(-49, -28, .02)}]}

    def pede(self, pedido, camada=None, apos=None, inicio=0, n=0):
        from nossocar.fonte import FonteIndisponivel
        self.pedidos.append((pedido, camada))
        if self.estraga == (pedido, camada):
            raise FonteIndisponivel("fora do ar")
        if pedido == "carga":
            return json.dumps({"carga": self.carga}).encode()
        if pedido == "areas":
            if camada == "unidade_conservacao" and n > 5:
                raise FonteIndisponivel("resposta grande demais")
            fs = self.mapas[camada]
            return json.dumps({"numberMatched": len(fs), "features": fs[inicio:inicio + n]}).encode()
        todos = self.cruzados[camada] if pedido == "cruzados" else [";".join(x.split(";")[::2][:2]) for x in self.cruzados["iru"][:10] if camada == "vereda"]
        itens = [x for x in todos if x.split(";")[0] > (apos or "")][:self.pagina]
        return json.dumps({"total": len(todos), "n": len(itens), "cheia": len(itens) == self.pagina, "ultimo": itens[-1].split(";")[0] if itens else None, "itens": itens, "sha256": "x"}).encode()


def test_consulta_publica_so_e_lida_quando_o_governo_recarrega(tmp_path):
    from nossocar import consulta, credito, geo
    c = ConsultaDeMentira()
    assert consulta.rodada(c, str(tmp_path), avisa=lambda _: 0) == 0
    f, itens = consulta.tabela(str(tmp_path / "temas-sicar.gz"))
    itens = list(itens)
    assert len(itens) == 24001 and f["data"] == "2026-12-17" and f["anunciado"] == {"iru": 24000, "ast": 0, "pct": 1} and itens[-1] == ("pct", [f"SC-4200051-{99999:032X}", 5, 0, 7, 0, 0])
    t, dia = credito.ler_temas(str(tmp_path / "temas-sicar.gz"), "SC")
    assert dia == "2026-12-17" and t[f"SC-4200051-{8:032X}"] == [0, 8, 0, 0, 0] and credito.ler_temas(str(tmp_path / "temas-sicar.gz"), "PR")[0] == {}
    with gzip.open(tmp_path / "protegidas.gz") as g:
        ficha = json.loads(g.readline())
        ped = [json.loads(x) for x in g]
    assert [a[0] for a in ficha["areas"]] == ["ti"] * 3 + ["uc"] * 25 + ["qui"] and ficha["areas"][0][1] == "Terra 0" and ficha["areas"][-1][1:4] == ["Quilombo", "TITULADO", "SC"]
    soma = sum(geo.area(geo.decodificar(d, 5)) for k, d in ped if k == 0)
    assert soma == pytest.approx(ficha["areas"][0][4], rel=1e-4)              # os pedaços somam a área inteira
    n = len(c.pedidos)
    assert consulta.rodada(c, str(tmp_path), avisa=lambda _: 0) == 0 and c.pedidos[n:] == [("carga", None)]        # sem recarga, uma pergunta só
    c.carga, c.estraga = "2026-12-24 01:00:00", ("areas", "quilombo")
    assert consulta.rodada(c, str(tmp_path), avisa=lambda _: 0) == 3
    e = json.loads((tmp_path / "consulta.json").read_text())
    assert e["temas"]["carga"] == c.carga and e["mapas"]["carga"] == "2026-12-17 01:05:05"
    c.estraga, n = None, len(c.pedidos)
    assert consulta.rodada(c, str(tmp_path), avisa=lambda _: 0) == 0 and not any(p[0] == "cruzados" for p in c.pedidos[n:])            # continua de onde parou


def test_nome_das_areas_protegidas():
    from nossocar.consulta import nome_proprio as n
    assert n("PARQUE ESTADUAL DA SERRA DO TABULEIRO") == "Parque Estadual da Serra do Tabuleiro"
    assert n("RESERVA PARTICULAR DO PATRIMÔNIO NATURAL OLHO D'ÁGUA II") == "Reserva Particular do Patrimônio Natural Olho D'Água II"
    assert n("Amaral/Tekoá  Kuriy") == "Amaral/Tekoá Kuriy" and n(None) == ""


def test_area_protegida_medida_aqui_vale_para_quem_mudou_depois_da_recarga(tmp_path):
    """O Sicar mediu numa data. Quem não mudou desde então fica com a medida dele; quem mudou, com a nossa, feita no contorno de hoje."""
    from nossocar import consulta, credito, geo
    from nossocar.modelo import ATU, CRI, GEOM, SIT, sha
    from nossocar.publicar import ler_particoes
    shutil.copytree("publico/v1", tmp_path / "v1")
    regs = [r for m in MUNICIPIOS for r in ler_particoes(f"publico/v1/imoveis/{m[0]}").values() if r[SIT] != "CA" and r[GEOM] and geo.valido(geo.decodificar(r[GEOM]))]
    dia = lambda r: max(r[ATU] or "", r[CRI] or "")
    carga = sorted(map(dia, regs))[len(regs) // 2]
    atual = json.loads((tmp_path / "v1/atual.json").read_text())["publicacao"]
    velho = next(r for r in regs if dia(r) < carga and not any(e[1] == r[0] for e in json.loads((tmp_path / f"v1/historico/{r[0][3:10]}.json").read_text())))
    novo = next(r for r in regs if dia(r) >= carga and r[0][3:10] != velho[0][3:10])
    cx = lambda r: geo.limites(geo.decodificar(r[GEOM]))
    ret = lambda c: [[[c[0], c[1]], [c[2], c[1]], [c[2], c[3]], [c[0], c[3]], [c[0], c[1]]]]
    with gzip.open(tmp_path / "prot.gz", "wt") as f:
        f.write(json.dumps({"areas": [["ti", "Terra A", "", "SC", 1], ["uc", "Parque B", "Parque", "SC", 1]]}) + "\n")
        f.write(json.dumps([0, geo.codificar([ret(cx(novo))], 5)]) + "\n" + json.dumps([1, geo.codificar([ret(cx(velho))], 5)]) + "\n")
    grava = lambda nome, formato, itens: consulta._grava(str(tmp_path / nome), [l := consulta._linha(itens)] and [consulta._linha({"formato": formato, "carga": carga + " 01:00:00", "data": carga, "lotes": [["iru", len(itens), "x", sha(l)]]}), l])
    grava("cruzados.gz", "nossocar/temas/2", [f"{velho[0]};0;5000;0;0;0", f"{novo[0]};0;0;0;0;70000"])
    grava("rec.gz", "nossocar/recompor/1", [f"{velho[0]};300", f"{velho[0]};200"])
    fontes = _fontes_credito(tmp_path, "SC", velho[0])
    c = credito.cruzar(str(tmp_path), fontes[0], str(tmp_path / "cruzados.gz"), fontes[2], processos=2, protegidas=str(tmp_path / "prot.gz"), recompor=str(tmp_path / "rec.gz"))
    le = lambda r: (lambda a: (a, a["x"][r[0][11:11 + a["k"]]]))(json.loads((tmp_path / f"v1/credito/{r[0][3:10]}.json").read_text()))
    a, x = le(velho)
    assert x[0] == [0, 5000, 0, 0, 0] and x[6] == 500 and a["areas"][x[5][0][0]][:2] == ["uc", "Parque B"]          # vale o número do Sicar, com o nome que achamos
    a, y = le(novo)
    m2 = geo.area(geo.decodificar(novo[GEOM]))
    assert y[0][0] == pytest.approx(m2, rel=.02) and y[0][4] == 70000 and a["areas"][y[5][0][0]][1] == "Terra A" and novo[0][11:11 + a["k"]] in a["novos"]
    assert c["total"]["medido"] and c["total"]["recompor_parcial"] == [1, 500] and "recompor" not in c["total"] and c["total"]["nossa"] >= 1 and c["total"]["carga"] == carga
    assert c["prova_areas"]["uc"]["iguais"] + c["prova_areas"]["uc"]["so_nossocar"] >= 1


def test_cadastro_cancelado_tem_a_terra_medida(tmp_path):
    """Caso real de 31/12/2026, em Brasília: o cadastro foi cancelado, o embargo de 9,2 ha continuava na terra e a ficha não dizia. Mede como nos outros, sem mexer nas contas de quem vale."""
    from nossocar import credito, empacotar, geo
    from nossocar.modelo import GEOM, SIT
    from nossocar.publicar import ler_particoes
    shutil.copytree("publico/v1", tmp_path / "v1")
    todos = [r for m in MUNICIPIOS for r in ler_particoes(f"publico/v1/imoveis/{m[0]}").values()]
    ca = max((r for r in todos if r[SIT] == "CA" and r[GEOM] and geo.valido(geo.decodificar(r[GEOM]))), key=lambda r: geo.area(geo.decodificar(r[GEOM])))
    p = geo.decodificar(ca[GEOM])
    fontes = _fontes_credito(tmp_path, "SC", "SC-0000000-" + "0" * 32, polis=[(2021, "2021-08-01", p, 3)])
    pasta = tmp_path / "restricoes"
    pasta.mkdir()
    grava = lambda n, ls: (pasta / n).write_bytes(gzip.compress("".join(json.dumps(x) + "\n" for x in ls).encode()))
    grava("embargos.gz", [])
    grava("florestas.gz", [])
    grava("pontos.gz", [])
    (pasta / "restricoes.json").write_text(json.dumps({"embargos": {"cego": 16, "data": "2026-12-31", "sha256": "0"}, "florestas": {"versao": "2025", "sha256": "0"}}))
    with gzip.open(tmp_path / "prot.gz", "wt") as f:
        f.write(json.dumps({"areas": [["uc", "Parque B", "Parque", "SC", 1e9]]}) + "\n")
    faz = lambda: credito.cruzar(str(tmp_path), *fontes, processos=1, restricoes=str(pasta), protegidas=str(tmp_path / "prot.gz"))
    antes, le = faz()["total"], lambda: json.loads((tmp_path / f"v1/credito/{ca[0][3:10]}.json").read_text())
    vazio = le()["ca"].get(ca[0][11:11 + le()["k"]])
    assert vazio[:2] and not (len(vazio) > 4 and vazio[4])                      # só a derrubada
    x0, y0, x1, y1 = geo.limites(p)
    grava("embargos.gz", [["E1", "2017-02-22", "d", None, geo.codificar(p, 5)]])
    with gzip.open(tmp_path / "prot.gz", "at") as f:
        f.write(json.dumps([0, geo.codificar([[[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]], 5)]) + "\n")
    depois, a = faz()["total"], le()
    m2, linha = geo.area(p), a["ca"][ca[0][11:11 + a["k"]]]
    assert len(linha[0]) == 3 and linha[0][1] == pytest.approx(m2, rel=.03) and linha[2] == 1             # três temas: o Sicar não informa os outros dois
    assert linha[4][0] == pytest.approx(m2, rel=.03) and linha[4][1][0][:3] == ["E1", "2017-02-22", "d"] and a["areas"][linha[5][0][0]][1] == "Parque B"
    assert depois["cancelados"][0] == sum(r[SIT] == "CA" for r in todos) and depois["cancelados"][2] == antes["cancelados"][2] + sum(
        1 for f in (tmp_path / "v1/credito").glob("*.json") for x in json.loads(f.read_text())["ca"].values() if len(x) > 4 and x[4] and x[4][3])
    vivos = [r for r in todos if r[SIT] != "CA"]
    n = [sum(1 for f in (tmp_path / "v1/credito").glob("*.json") for x in json.loads(f.read_text())["x"].values() if len(x) > 4 and x[4] and x[4][3])]
    assert depois["restricoes"][0] == n[0] <= len(vivos)                        # quem foi cancelado não entra na conta de quem vale
    b = empacotar.estado(str(tmp_path), str(tmp_path / "site"))
    assert verificar(b)[0] == []


def test_embargo_pequeno_em_imovel_muito_alto_nao_escapa(tmp_path):
    """Com no máximo 240 faixas, num imóvel de 50 km cada uma tinha mais de 200 m de altura, e um embargo de 1,5 ha passava entre duas delas."""
    from nossocar import credito, geo
    q = lambda x, y, l, a: [[(x, y), (x + l, y), (x + l, y + a), (x, y + a), (x, y)]]
    c = [q(-60.0, -5.0, .1, .5)]
    pequenos = [[q(-59.95, -4.9 + k * .0317, .0011, .0011)] for k in range(8)]
    (tmp_path / "embargos.gz").write_bytes(gzip.compress("".join(json.dumps([f"T{k}", "2020-01-01", "d", None, geo.codificar(p, 5)]) + "\n" for k, p in enumerate(pequenos)).encode()))
    (tmp_path / "florestas.gz").write_bytes(gzip.compress(b""))
    credito.abrir_restricoes(str(tmp_path))
    r, _ = credito.restringe(["AM-1300029-" + "A" * 32, "AT", "IRU", None, None, None, geo.area(c), 1, geo.codificar(c), geo.area(c), "", 0])
    assert r[3] == 8 and all(t[3] == pytest.approx(geo.area([q(-59.95, -4.9, .0011, .0011)]), rel=.15) for t in r[1])
    credito.abrir_restricoes(None)


def test_terra_em_duas_areas_protegidas_conta_uma_vez(tmp_path):
    """Caso real de 30/12/2026, no Distrito Federal: 46,7 ha dentro de um parque e de uma APA apareciam como 96 ha de unidade de conservação."""
    from nossocar import consulta, credito, geo
    from nossocar.modelo import AREA, GEOM, SIT, sha
    from nossocar.publicar import ler_particoes
    shutil.copytree("publico/v1", tmp_path / "v1")
    a, b, d = [r for r in ler_particoes(f"publico/v1/imoveis/{MUNICIPIOS[0][0]}").values() if r[SIT] != "CA" and (r[AREA] or 0) > 5e4 and r[GEOM] and geo.valido(geo.decodificar(r[GEOM]))][:3]
    m2 = lambda r: round(geo.area(geo.decodificar(r[GEOM])))

    def quadro(r, folga):
        x0, y0, x1, y1 = geo.limites(geo.decodificar(r[GEOM]))
        return json.dumps([folga, geo.codificar([[[[x0 - folga * .001, y0], [x1, y0], [x1, y1 + folga * .001], [x0 - folga * .001, y1 + folga * .001], [x0 - folga * .001, y0]]]], 5)]) + "\n"
    with gzip.open(tmp_path / "prot.gz", "wt") as f:
        f.write(json.dumps({"areas": [["uc", "Parque B", "Parque", "SC", 1e9], ["uc", "APA C", "Área de Proteção Ambiental", "SC", 1e9]]}) + "\n" + quadro(a, 0) + quadro(a, 1))
    itens = [f"{a[0]};0;{2 * m2(a)};0;0;0", f"{b[0]};0;{50 * m2(b)};0;0;0", f"{d[0]};0;{m2(d) // 2};0;0;0"]
    l = consulta._linha(itens)
    consulta._grava(str(tmp_path / "cruzados.gz"), [consulta._linha({"formato": "nossocar/temas/2", "carga": "2099-01-01 01:00:00", "data": "2099-01-01", "lotes": [["iru", len(itens), "x", sha(l)]]}), l])
    fontes = _fontes_credito(tmp_path, "SC", a[0])
    credito.cruzar(str(tmp_path), fontes[0], str(tmp_path / "cruzados.gz"), fontes[2], processos=1, protegidas=str(tmp_path / "prot.gz"))
    c = json.loads((tmp_path / f"v1/credito/{MUNICIPIOS[0][0]}.json").read_text())
    uc = lambda r: ((c["x"].get(r[0][11:11 + c["k"]]) or [0])[0] or [0, 0])[1]
    assert uc(a) == pytest.approx(m2(a), rel=.01)               # duas áreas na mesma terra: conta uma
    assert uc(b) <= m2(b) * 1.01                                # cinquenta vezes o imóvel: o Sicar mediu outro contorno
    assert uc(d) == m2(d) // 2                                  # uma medida possível fica como o Sicar deu


def test_funcionamento_nao_esconde_dia_que_falhou():
    from nossocar.funcionamento import UFS, montar
    le = lambda dia, ufs, tipo="dia": [{"uf": u, "tipo": tipo, "ate": f"{dia}T09:05:00Z", "dia": dia, "lidos": 10, "total": 1000} for u in ufs]
    l = le("2026-12-23", UFS) + le("2026-12-24", UFS[:26]) + le("2026-12-26", UFS) + le("2026-12-26", ["SC"], "repasso") + le("2026-12-27", UFS) + le("2026-12-28", UFS[:3])
    r = montar(l, {"SC": [{"resultado": "publicada", "data": "2026-12-26", "publicacao": 7}, {"resultado": "bloqueada", "data": "2026-12-27"}]}, "2026-12-28")
    assert [d["completo"] for d in r["dias"]] == [True, False, False, True, True, False] and r["seguidos"] == 2 and r["completos"] == 3
    assert r["dias"][2]["lidos"] == {} and r["dias"][3]["publicados"] == {"SC": 7} and r["dias"][3]["conferidos"] == {"SC": 1000} and r["dias"][0]["lidos"]["SC"] == "06:05" and r["dias"][0]["imoveis"] == 270
    assert montar(l, {}, "2026-12-29")["seguidos"] == 0                       # o dia 28 terminou incompleto


def test_sicar_fora_do_ar_e_dito_como_e(tmp_path, monkeypatch):
    """O governo tirou o Sicar do ar, com aviso: uma pergunta só, nenhum alarme, e o calendário mostra o motivo sem contar o dia como lido."""
    import io
    import urllib.error
    from nossocar import consulta, mudancas
    from nossocar.funcionamento import UFS, montar
    vezes = []

    def fora(req, timeout):
        vezes.append(1)
        raise urllib.error.HTTPError("x", 503, "", {}, io.BytesIO('{"erro":"o Sicar está em manutenção","manutencao":{"ate":"2026-12-26T07:00"}}'.encode()))
    monkeypatch.setattr(mudancas.urllib.request, "urlopen", fora)
    monkeypatch.setattr(mudancas, "agora", lambda: "2026-12-25T06:10:09Z")
    leitor, cfg, diz = mudancas.Leitor("https://x/leitor", lambda: "b", pausa=0, espera=0), {"com_data": UFS, "base": "2026-12-22"}, []
    assert mudancas.rodada(leitor, cfg, str(tmp_path), avisa=diz.append) == 0 and len(vezes) == 1 and "manutenção" in diz[0]
    assert mudancas.rodada(leitor, cfg, str(tmp_path), avisa=diz.append) == 0 and consulta.rodada(leitor, str(tmp_path), avisa=diz.append) == 0
    m = [json.loads(x) for x in open(tmp_path / "manutencoes.jsonl")]
    assert m == [{"dia": "2026-12-25", "visto": "2026-12-25T06:10:09Z", "ate": "2026-12-26T07:00"}]            # a segunda rodada não repete a linha
    le = lambda dia: [{"uf": u, "tipo": "dia", "ate": f"{dia}T10:12:00Z", "dia": dia, "lidos": 10, "total": 1000} for u in UFS]
    r = montar(le("2026-12-23") + le("2026-12-24"), {}, "2026-12-25", manutencoes=m)
    assert r["dias"][2]["manutencao"] == {"visto": "03:10", "ate": "2026-12-26T07:00"} and not r["dias"][2]["completo"] and r["completos"] == 2
    r = montar(le("2026-12-23") + le("2026-12-24") + le("2026-12-26"), {}, "2026-12-26", manutencoes=m + [{**m[0], "dia": "2026-12-26"}])
    assert r["seguidos"] == 3 and r["fora"] == ["2026-12-25"] and "manutencao" not in r["dias"][3]             # voltou no mesmo dia e foi lido: dia completo


def test_tropeco_da_rede_nao_vira_acusacao(monkeypatch):
    """Um arquivo que não veio na primeira vez é pedido de novo. O que não existe continua faltando, sem insistir."""
    import io
    import urllib.error
    from nossocar import verificar as v
    pedidos, respostas = [], [OSError("caiu"), urllib.error.HTTPError("x", 503, "ocupado", {}, None), io.BytesIO(b"chegou")]

    def abre(url, timeout):
        pedidos.append(url)
        r = respostas.pop(0)
        if isinstance(r, Exception):
            raise r
        return r
    monkeypatch.setattr(v.urllib.request, "urlopen", abre)
    assert v.baixar("a", espera=0) == b"chegou" and len(pedidos) == 3
    respostas[:] = [urllib.error.HTTPError("x", 404, "não há", {}, None)]
    with pytest.raises(OSError):
        v.baixar("b", espera=0)
    assert pedidos.count("b") == 1


def test_estado_lido_sem_mudanca_nao_parece_atraso():
    from nossocar.funcionamento import montar
    d = montar([{"uf": "BA", "tipo": "dia", "ate": "2026-12-24T06:11:26Z", "dia": "2026-12-24", "lidos": 1, "total": 9}],
               {"BA": [{"resultado": "sem_mudanca", "data": "2026-12-24", "publicacao": 2}], "SC": [{"resultado": "publicada", "data": "2026-12-24", "publicacao": 5}]}, "2026-12-24")["dias"][0]
    assert d["iguais"] == ["BA"] and d["publicados"] == {"SC": 5}


def test_a_pagina_diz_o_que_espera_a_conferencia_da_semana():
    """Cada estado com a data dele, o dia da semana igual ao da rotina que roda, e a lista dos estados em que o Sicar não informa a atualização."""
    import tomllib
    from nossocar.funcionamento import DIA_DA_CONFERENCIA, UFS, conferencias
    raiz = os.path.join(os.path.dirname(__file__), "..")
    cfg = tomllib.load(open(os.path.join(raiz, "config", "nossocar.toml"), "rb"))["leitor"]
    c = conferencias({"ufs": {"SC": {"repasso": {"data": "2026-12-25", "conferidos": 1000, "medida": {"mudaram": 3, "entraram": 1, "sairam": 2, "campos": {"situacao": 3}}}}, "PR": {"dia": {}}}}, cfg)
    sul = next(r for r in c["regioes"] if r["regiao"] == "sul")
    assert sul["ufs"] == {"PR": {"dia": cfg["base"]}, "RS": {"dia": cfg["base"]}, "SC": {"dia": "2026-12-25", "total": 1000, "diferentes": 6}}
    assert sorted(u for r in c["regioes"] for u in r["ufs"]) == UFS and len(c["sem_data"]) == 12 and not set(c["sem_data"]) & set(cfg["com_data"])
    rotina = open(os.path.join(raiz, ".github", "workflows", "leitura.yml"), encoding="utf-8").read()
    semana = dict(zip("123456", ("segunda", "terça", "quarta", "quinta", "sexta", "sábado")))
    assert {r: semana[n] for n, r in re.findall(r"([1-6])\) r=([a-z-]+);;", rotina)} == DIA_DA_CONFERENCIA


def test_acervo_da_reserva_legal(tmp_path, monkeypatch):
    """A noite começa por quem tem embargo, divide o lote que não passa, respeita quem pede para parar e o site acha cada imóvel."""
    from nossocar import verde
    from nossocar.fonte import FonteIndisponivel
    from nossocar.mudancas import FonteRecusou
    cod = lambda uf, n: f"{uf}-{ {'SC': '4209102', 'PA': '1500602'}[uf]}-{hashlib.sha256(f'{uf}{n}'.encode()).hexdigest()[:32].upper()}"
    filas = {"SC": [(0, cod("SC", n)) for n in range(70)] + [(1, cod("SC", n)) for n in range(70, 900)], "PA": [(0, cod("PA", 1)), (1, cod("PA", 2))]}
    monkeypatch.setattr(verde, "fila", lambda dados: filas)
    ruim = cod("SC", 300)

    class Leitor:
        def __init__(self, para=10**9, carga="2026-12-17"):
            self.pedidos = self.bytes = 0
            self.para, self.carga, self.lotes = para, carga, []

        def pede(self, codigos):
            self.pedidos += 1
            if self.pedidos > self.para:
                raise FonteRecusou("503: o limite do mês acabou")
            if ruim in codigos:
                raise FonteIndisponivel("504")
            assert len(codigos) <= 60 and len({c[:2] for c in codigos}) == 1
            self.lotes.append(codigos)
            self.bytes += 100
            return json.dumps({"carga": self.carga, "imoveis": {c: {"em": None, "c": [["arl_proposta", 10000, "abc"]]} for c in codigos}})
    a, s = str(tmp_path / "acervo"), str(tmp_path / "site")
    r = verde.rodada(Leitor(para=3), "", a, vez=0, avisa=lambda t: None)
    assert r["novos"] == [71, 0, 0] and r["parou"].startswith("pediram") and r["acervo"] == 71
    r = verde.rodada(Leitor(), "", a, vez=0, avisa=lambda t: None)
    assert r["novos"] == [0, 830, 0] and r["dificeis"] == [ruim] and r["ufs"] == {"SC": [899, 900], "PA": [2, 2]}
    l = Leitor()
    r = verde.rodada(l, "", a, vez=0, avisa=lambda t: None)
    assert r["novos"] == [0, 0, 0] and not l.lotes            # sem recarga e sem nada novo, só tenta o que faltou
    verde.montar(a, s, r)
    for uf, n in (("SC", 900), ("PA", 3)):
        niveis = json.load(open(f"{s}/{uf.lower()}/indice.json"))
        for _, c in filas[uf]:
            if c != ruim:
                m = c[3:10]
                assert any(x[0] == c for x in json.loads(gzip.open(f"{s}/{uf.lower()}/{m}-{c[11:11 + niveis[m]]}.json.gz", "rt").read()))
    assert json.load(open(f"{s}/situacao.json"))["acervo"] == 901
    filas["SC"].append((0, cod("SC", 1000)))                   # o Sicar recarregou: primeiro o que falta, depois as cópias velhas
    r = verde.rodada(Leitor(carga="2026-12-30"), "", a, vez=0, avisa=lambda t: None)
    assert r["novos"][0] == 1 and r["novos"][2] == 0
    r = verde.rodada(Leitor(carga="2026-12-30"), "", a, vez=0, avisa=lambda t: None)
    assert r["novos"][2] == 901
    r = verde.rodada(Leitor(), "", str(tmp_path / "outro"), vez=0, megas=.00015, avisa=lambda t: None)
    assert r["parou"] == "acabou o limite da noite" and sum(r["novos"]) == 61
    hora = [0.0]

    class Lento(Leitor):
        def pede(self, codigos):
            hora[0] += 2 if self.pedidos < 6 else 15          # começa bem e depois o Sicar pesa
            return super().pede(codigos)
    r = verde.rodada(Lento(), "", str(tmp_path / "lento"), vez=0, minutos=999, relogio=lambda: hora[0], avisa=lambda t: None)
    assert r["parou"] == "o Sicar estava lento" and 300 < r["acervo"] < 840      # para antes do fim, e o que já veio fica guardado


def test_diario_diz_o_que_havia_na_terra_que_saiu(amb):
    """Um contorno encolhe pela metade; um embargo cobre só a parte leste. O diário precisa dizer quanto do embargo ficou de fora, e não mudar mais aquele dia."""
    from nossocar import novidades
    s, im, g, roda, tmp, cfg = amb
    roda()
    novo = [dict(f) for f in im]
    alvo = next(f for f in novo if f["geom"] and f["area"] > 5)
    x0, y0, x1, y1 = -50.0, -27.0, -49.99, -26.99
    caixa = lambda a, b: [[(a, y0), (b, y0), (b, y1), (a, y1), (a, y0)]]
    alvo["geom"] = [list(p) for p in caixa(x0, x1)[0]]
    s.usar(novo)
    roda("2026-11-09")
    depois = [dict(f) for f in novo]
    a = next(f for f in depois if f["cod_imovel"] == alvo["cod_imovel"])
    a["geom"] = [list(p) for p in caixa(x0, (x0 + x1) / 2)[0]]
    s.usar(depois)
    roda("2026-11-10")
    v1 = str(tmp / "a" / "v1")
    peca = caixa(x0 + .004, x1)
    ind = {}
    credito._guarda(ind, 0, peca)
    dias = novidades.gerar(v1, ind, credito.LADO)
    hoje, area = dias[0], geo.area([caixa(x0, x1)])
    assert [d["data"] for d in dias] == ["2026-11-10", "2026-11-09"] and hoje["de"] == "2026-11-09"
    linha = next(x for x in hoje["fora"] if x[0] == alvo["cod_imovel"])
    assert abs(linha[2] / area - .5) < .01 and abs(linha[3] / area - .1) < .01 and abs(linha[8] / area - .5) < .01        # saiu metade, toda embargada; ficou um décimo
    assert hoje["embargo"][0] == 1 and hoje["redesenho"][0] >= 1 and hoje["embargo_entrou"] == [0, 0]
    # A lista do Ibama muda amanhã, mas o que o diário disse hoje continua igual.
    assert novidades.gerar(v1, {}, credito.LADO) == dias


def _autoridade(tmp, monkeypatch, falha=()):
    """Uma autoridade de tempo de verdade, feita com o OpenSSL."""
    ssl = lambda *a: subprocess.run(["openssl", *a], cwd=tmp, check=True, capture_output=True)
    ssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "k.pem", "-out", "c.pem", "-days", "2", "-subj", "/CN=TSA", "-addext", "extendedKeyUsage=critical,timeStamping")
    (tmp / "tsa.cnf").write_text("[tsa]\ndefault_tsa=t\n[t]\nserial=s\ncrypto_device=builtin\nsigner_cert=c.pem\nsigner_key=k.pem\n"
                                 "default_policy=1.2.3.4\ndigests=sha256\nsigner_digest=sha256\nordering=no\ntsa_name=no\ness_cert_id_chain=no\n")
    (tmp / "s").write_text("01\n")
    fora = set(falha)

    def responde(req, timeout):
        if fora:
            fora.pop()
            raise OSError("a autoridade não respondeu")
        (tmp / "q.tsq").write_bytes(req.data)
        ssl("ts", "-reply", "-config", "tsa.cnf", "-queryfile", "q.tsq", "-out", "r.tsr")
        return open(tmp / "r.tsr", "rb")
    monkeypatch.setattr("nossocar.carimbo.urllib.request.urlopen", responde)
    return ssl


def test_selo_cobre_o_registro_a_conferencia_e_a_hora(tmp_path, monkeypatch):
    from nossocar import credito, empacotar, selo
    ssl = _autoridade(tmp_path, monkeypatch, falha=[1])
    shutil.copytree("publico/v1", tmp_path / "v1")
    v1 = tmp_path / "v1"
    assert selo.selar(str(v1)) is None                                # sem a conferência, não há o que selar
    cod = json.loads((v1 / f"imoveis/{MUNICIPIOS[0][0]}/000.json").read_text())[0][0]
    fontes = _fontes_credito(tmp_path, "SC", cod, temas=12.5, lista_ha=1, polis=[])
    credito.cruzar(str(tmp_path), *fontes, processos=2)
    um = selo.selar(str(v1), vezes=1, espera=0)
    assert um["n"] == 1 and um["quando"] is None and um["tsr"] is None        # a autoridade falhou: o elo existe, sem hora
    dois = selo.selar(str(v1), espera=0)                                    # nada mudou: é o mesmo elo, agora com hora
    assert dois["n"] == 1 and dois["quando"][:2] == "20" and dois["linha"] == um["linha"]
    ssl("ts", "-verify", "-digest", modelo.sha(dois["linha"]), "-in", str(v1 / "selos/000001.tsr"), "-CAfile", "c.pem")
    fontes = _fontes_credito(tmp_path, "SC", cod, temas=20, lista_ha=1, polis=[])
    credito.cruzar(str(tmp_path), *fontes, processos=2)
    tres = selo.selar(str(v1), espera=0)
    assert tres["n"] == 2 and json.loads(tres["linha"])["anterior"] == modelo.sha(dois["linha"]) and verificar(str(tmp_path))[0] == []
    b = Path(empacotar.estado(str(tmp_path), str(tmp_path / "site")))
    assert json.loads((b / "selo.json").read_text()) == tres and verificar(str(b))[0] == []
    linhas = (v1 / "selos.txt").read_text().splitlines()
    (v1 / "selos.txt").write_text("\n".join([linhas[0].replace('"SC"', '"PR"'), linhas[1]]) + "\n")
    erros = verificar(str(tmp_path))[0]
    assert any("corrente" in e for e in erros) and any("carimbo não é deste elo" in e for e in erros)


def test_comprovante_selado_se_confere_sozinho():
    """O arquivo foi feito pela página (ver web.test.cjs) e se confere aqui, sem ela: registro, conferência com as listas públicas e hora."""
    c = json.loads(Path("testes/comprovante2.json").read_text())
    assert comprovante_ok(c) and c["selo"]["quando"]
    for muda in (lambda x: x["registro"].__setitem__(6, 1), lambda x: x["selo"].__setitem__("quando", "2020-01-01T00:00:00Z"),
                 lambda x: x["selo"].__setitem__("linha", x["selo"]["linha"].replace('"seq":1', '"seq":9')), lambda x: x["credito"]["caminho"].pop()):
        x = json.loads(json.dumps(c))
        muda(x)
        assert not comprovante_ok(x)


def test_prova_de_carga_so_soma_o_degrau_que_todas_as_maquinas_fizeram_juntas():
    import importlib.util
    s = importlib.util.spec_from_file_location("carga", os.path.join(os.path.dirname(__file__), "..", "ferramentas", "carga.py"))
    c = importlib.util.module_from_spec(s)
    s.loader.exec_module(c)
    um = lambda q, t0, ts, erros=(): {"pessoas": q, "feitos": [[t, True] for t in ts], "erros": list(erros), "bytes": 5e6, "comeco": t0, "fim": t0 + c.SEGUNDOS + 1, "pontos": ["IAD"], "de_novo": [503]}
    a = {"feito": "2026-12-24T21:00:00Z", "api": None, "cru": [um(25, 0, [.1, .2]), um(50, 90, [.1, .2]), um(100, 180, [.1])]}
    b = {"feito": "2026-12-24T21:00:09Z", "api": {"consultas": 40}, "cru": [um(25, 0, [.3, .9]), um(50, 120, [.3]), um(100, 180, [.5], [429])]}
    r = c.junta([a, b])
    assert [(x["pessoas"], x["consultas"], x["metade_ms"], x["pior_ms"]) for x in r["site"]] == [(50, 4, 300, 900), (200, 2, 500, 500)]     # o do meio começou meio minuto depois na segunda
    assert r["site"][1]["erros"] == {"429": 1} and r["site"][1]["de_novo"] == 2 and r["maquinas"] == 2 and r["feito"].endswith("09Z") and r["api"] == {"consultas": 40}


def test_comprovante_abre_do_html_do_json_e_do_pdf(tmp_path):
    from nossocar.verificar import abrir_comprovante
    import zlib
    c = {"registro": ["SC-1", "ação"], "raiz": "ab"}
    t = json.dumps(c, ensure_ascii=False)
    z = zlib.compress(t.encode())
    casos = {"a.json": t.encode(), "a.html": f'<p>x</p><script type="application/json" id="comprovante">{t}</script>'.encode(),
             "a.pdf": b"%%PDF-1.7\n7 0 obj\n<</Type/EmbeddedFile/Subtype/application#2Fjson/NossoCAR/Comprovante/Filter/FlateDecode/Length %d>>\nstream\n" % len(z) + z + b"\nendstream\nendobj\n"}
    for nome, b in casos.items():
        (tmp_path / nome).write_bytes(b)
        assert abrir_comprovante(tmp_path / nome) == c
    (tmp_path / "outro.pdf").write_bytes(b"%PDF-1.4 outro")
    with pytest.raises(SystemExit):
        abrir_comprovante(tmp_path / "outro.pdf")


def _listas(tmp_path, tira=(), corta=(), tira_consulta=(), resumo="{}", pontos=False):
    """Monta um ramo prodes de mentira e roda ferramentas/listas.sh, a que traz as listas públicas de um estado."""
    import subprocess
    o, c, d = tmp_path / "origem", tmp_path / "consulta", tmp_path / "destino"
    for p in (o, c, d):
        p.mkdir()
    cheio = gzip.compress(os.urandom(4000))
    for n in ("AL.gz", "mcr-inpe.csv.gz.00", "amazonia-extra.gz.00", "embargos.gz.00", "florestas.gz.00"):
        if n not in tira:
            (o / n).write_bytes(cheio[:900] if n in corta else cheio)
    (o / "temas-sicar.gz.00").write_bytes(cheio[:2000])
    (o / "temas-sicar.gz.01").write_bytes(cheio[2000:])
    (o / "restricoes.json").write_text(resumo)
    if pontos:
        (o / "pontos.gz").write_bytes(cheio)
    for n in ("temas-sicar", "protegidas", "recompor"):
        if n not in tira_consulta:
            (c / f"{n}.gz").write_bytes(cheio)
    git = ["git", "-C", str(o), "-c", "user.name=t", "-c", "user.email=t@t"]
    for x in (["init", "-q", "-b", "prodes"], ["add", "."], ["commit", "-qm", "x"]):
        subprocess.run(git + x, check=True)
    r = subprocess.run(["bash", "ferramentas/listas.sh", "AL", str(d)], capture_output=True, text=True,
                       env={**os.environ, "ORIGEM": f"file://{o}", "CONSULTA": f"file://{c}", "ESPERA": "0"})
    return r, d


def test_listas_vem_todas_ou_o_estado_para(tmp_path):
    """Em 26/12/2026 uma lista de Alagoas falhou calada e o estado foi ao ar sem o cruzamento."""
    for i, (caso, certo) in enumerate([({}, True), ({"tira": ("embargos.gz.00",)}, False), ({"tira": ("AL.gz",)}, False),
                                       ({"corta": ("embargos.gz.00",)}, False), ({"tira_consulta": ("protegidas",)}, False)]):
        (p := tmp_path / str(i)).mkdir()
        r, d = _listas(p, **caso)
        assert (r.returncode == 0) is certo, (caso, r.stderr)
        assert not (d / "restricoes/pontos.gz").exists()
        if certo:
            assert len(gzip.decompress((d / "temas.gz").read_bytes())) == 4000 and (d / "restricoes/embargos.gz").exists() and not (d / ".prodes").exists()


def test_pontos_dos_embargos_vem_quando_a_rotina_ja_os_fez(tmp_path):
    for i, (pontos, certo) in enumerate([(True, True), (False, False)]):       # o resumo diz que existem: se faltam, o estado para
        (p := tmp_path / str(i)).mkdir()
        r, d = _listas(p, resumo='{"embargos": {"cego": 17}}', pontos=pontos)
        assert (r.returncode == 0) is certo and (d / "restricoes/pontos.gz").exists() is certo, r.stderr


def test_calendario_nao_conta_com_estado_faltando(tmp_path):
    """Em 27/12/2026 sete diários não baixaram e a página disse que 20 estados tinham publicação nova, quando foram 27."""
    import subprocess
    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    g = lambda d, *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-C", str(d), *a], check=True, capture_output=True)
    def repo(nome, ramo, arquivos):
        (d := tmp_path / "o" / nome).mkdir(parents=True)
        g(d, "init", "-q", "-b", ramo)
        for n, t in arquivos.items():
            (d / n).parent.mkdir(parents=True, exist_ok=True)
            (d / n).write_text(t)
        g(d, "add", "-A"), g(d, "commit", "-qm", "x")
    repo("nossocar", "mudancas", {"leituras.jsonl": "{}"})
    repo("dados-sul", "main", {"diarios/SC/diario.txt": "a", "diarios/PR/diario.txt": "b"})
    roda = lambda dest, l: subprocess.run(["bash", f"{raiz}/ferramentas/diarios.sh", "nossocar", str(tmp_path / dest)], input=l, text=True, capture_output=True,
                                          env={**os.environ, "ORIGEM": f"file://{tmp_path}/o", "ESPERA": "0"})
    assert roda("d1", "sul SC\nsul PR\n").returncode == 0 and (tmp_path / "d1/diarios/PR.txt").read_text() == "b"
    assert (r := roda("d2", "sul SC\nsul RS\n")).returncode == 1 and "RS" in r.stderr           # o estado não tem diário
    assert (r := roda("d3", "sul SC\nnorte AM\n")).returncode == 1 and "dados-norte" in r.stderr   # a região não veio


def test_portal_insiste_antes_de_usar_luzes_antigas(monkeypatch):
    from nossocar import empacotar
    vezes = []

    class R:
        def read(self): return b"ok"

    def abre(url, timeout):
        vezes.append(url)
        if len(vezes) < 3:
            raise OSError("caiu")
        return R()
    monkeypatch.setattr(empacotar.urllib.request, "urlopen", abre)
    assert empacotar._pede("x", espera=0) == b"ok" and len(vezes) == 3


def test_portal_nao_soma_duas_vezes_o_estado_que_mudou_de_repositorio(tmp_path, monkeypatch):
    from nossocar import empacotar
    (tmp_path / "web").mkdir()
    (tmp_path / "web/index.html").write_text("<html><head></head><body></body></html>")
    (tmp_path / "web/luzes.json").write_text('{"total": 1}')
    luzes = {"total": 10, "ibama": "2026-12-27", "lido": "2026-12-27", "nomes": ["X"], "cel": [1, 2, 3, 0]}
    casa = {"nordeste": ["SE"], "bahia": ["BA"]}

    def pede(url):
        regiao = re.search(r"/dados-([a-z-]+)/", url)[1]
        return json.dumps(luzes if url.endswith("luzes.json") else [{"uf": u} for u in casa.get(regiao, [])]).encode()
    monkeypatch.setattr(empacotar, "_pede", pede)
    total = lambda: json.loads((tmp_path / "site/luzes.json").read_text())["total"]
    empacotar.portal(str(tmp_path / "web"), str(tmp_path / "site"), "https://x")
    assert total() == 60
    casa["nordeste"] = ["BA", "SE"]                    # por alguns minutos, a Bahia está nos dois
    empacotar.portal(str(tmp_path / "web"), str(tmp_path / "site"), "https://x")
    assert total() == 1


def test_a_divisao_do_pais_e_a_mesma_em_todo_lugar():
    """O país está dividido em arquivos de cinco linguagens; um estado fora do lugar em um deles sumiria só ali."""
    from nossocar.coletor import REGIOES
    from nossocar import empacotar
    raiz = os.path.join(os.path.dirname(__file__), "..")
    le = lambda p: open(os.path.join(raiz, p), encoding="utf-8").read()
    certo = {r: u.lower() for r, u in REGIOES.items()}
    assert len(" ".join(certo.values()).split()) == 27 and set(empacotar.REGIOES) == set(certo)
    for p in ("web/app.js", "web/entrada.js", "web/faz.js", "api/api.mjs", "testemunha/testemunha.mjs", "ferramentas/carga.py"):
        assert dict(re.findall(r'"?([a-z-]+)"?: "((?:[a-z]{2} ?)+)"', re.search(r"REGIOES = \{(.+?)\}", le(p))[1])) == certo, p
    for p in ("web/diario.js", "relogio/relogio.mjs"):
        assert set(re.search(r'\["norte"[^\]]+\]', le(p))[0].strip("[]").replace('"', "").split(", ")) == set(certo), p
    for r, u in certo.items():
        assert json.loads(re.search(r"inputs.ufs \|\| '(\[.+?\])'", le(f"regioes/dados-{r}/.github/workflows/atualizar.yml"))[1]) == u.upper().split(), r


def test_cada_pagina_leva_so_os_estados_dela(tmp_path):
    """A Bahia mudou de repositório; a base antiga continua guardada no Nordeste, mas não pode voltar para a página dele."""
    gh = tmp_path / "gh"
    gh.write_text("""#!/usr/bin/env bash
if [ "$2" = view ]; then printf 'site-BA-20261227-0650.tar\\nsite-SE-20261226-0101.tar\\nsite-SE-20261227-0722.tar\\n'; exit; fi
while [ $# -gt 0 ]; do [ "$1" = -p ] && n=$2; shift; done
d=$(mktemp -d); u=$(echo "$n" | cut -d- -f2 | tr A-Z a-z); mkdir "$d/$u"; echo "$n" > "$d/$u/x"; tar c -C "$d" "$u"
""")
    gh.chmod(0o755)
    amb = {**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}", "GH_REPO": "nossocar/dados-nordeste"}
    cofre = os.path.join(os.path.dirname(__file__), "..", "ferramentas", "cofre.sh")
    subprocess.run(["bash", cofre, "sites", str(tmp_path / "so"), "SE", "AL"], env=amb, check=True)
    subprocess.run(["bash", cofre, "sites", str(tmp_path / "todos")], env=amb, check=True)
    assert os.listdir(tmp_path / "so") == ["se"] and (tmp_path / "so/se/x").read_text() == "site-SE-20261227-0722.tar\n"
    assert sorted(os.listdir(tmp_path / "todos")) == ["ba", "se"]


def test_rotinas_do_github():
    """Uma rotina que o GitHub não consegue ler para em silêncio, e um programa de fora sem versão presa pode mudar sem a gente ver."""
    yaml = pytest.importorskip("yaml")
    for f in sorted(Path(".github/workflows").glob("*.yml")):
        r = yaml.safe_load(f.read_text())
        assert r["jobs"], f
        for uso in re.findall(r"uses: (\S+)", f.read_text()):
            assert uso.startswith("./") or re.search(r"@[0-9a-f]{40}$", uso), f"{f.name}: {uso}"


def test_a_pagina_so_abre_aos_buscadores_quando_a_configuracao_manda(tmp_path):
    from nossocar.empacotar import portal
    for abre, sobra in ((False, True), (True, False)):
        d = tmp_path / str(abre)
        portal("web", str(d), buscadores=abre)
        paginas = [f for f in os.listdir(d) if f.endswith(".html")]
        assert len(paginas) >= 6
        for f in paginas:
            t = (d / f).read_text(encoding="utf-8")
            assert ("noindex" in t) is sobra, f
            assert "<title>" in t


def test_a_marca_de_origem_diz_de_onde_o_arquivo_saiu(tmp_path):
    """O contorno é o mesmo, só começa em outro ponto. Os três começos são os que testes/web.test.cjs confere no site."""
    import math
    cod = "SC-4209102-0123456789ABCDEF0123456789ABCDEF"

    def roda(n, r, cx, cy, s=1):
        return [[round(cx + r * math.cos(s * 2 * math.pi * i / n), 6), round(cy + r * math.sin(s * 2 * math.pi * i / n) * .8, 6)] for i in range(n)]

    def comeca(a, p):
        k = a.index(p)
        return a[k:] + a[:k] + [p]
    rodas = [roda(40, .02, -48.9, -26.3), roda(9, .004, -48.9, -26.3, -1), roda(25, .01, -48.8, -26.3, -1)]
    marcados = [comeca(a, p) for a, p in zip(rodas, [[-48.885858, -26.288686], [-48.899305, -26.303151], [-48.79271, -26.294524]])]

    def arquivo(aneis, **k):
        d = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"codigo": cod, **k}, "geometry": {"type": "MultiPolygon", "coordinates": [aneis[:2], aneis[2:]]}}]}
        (tmp_path / "a.geojson").write_text(json.dumps(d))
        return origem.ler(tmp_path / "a.geojson")
    assert origem.conferir(arquivo(marcados))["na_marca"] == 3
    assert origem.conferir(arquivo([a[::-1] for a in marcados]))["na_marca"] == 3, "o sentido não importa"
    assert origem.conferir(arquivo([comeca(a, a[0]) for a in rodas]))["na_marca"] == 0
    assert origem.conferir(arquivo(marcados), "outra chave")["na_marca"] < 3
    assert origem.medir([[0, 0], [1, 0], [0, 1], [0, 0]]) is None and origem.medir([[0, 0], [1, 1], [0, 2], [0, 0], [2, -1], [0, 0]]) is None

    # com poucos contornos não se afirma nada; com muitos, a diferença para o acaso é enorme
    assert not origem.conferir(arquivo(marcados))["do_nossocar"]
    muitos = [[cod, k, 30, origem.lugar(origem.CHAVE, cod, k, 30)] for k in range(60)]
    assert origem.conferir(muitos)["do_nossocar"] and not origem.conferir(muitos, "outra chave")["do_nossocar"]
