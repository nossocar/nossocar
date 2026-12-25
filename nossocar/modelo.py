"""Formato do registro publicado. Só entram campos desta lista (LGPD: lista de permissão)."""
import hashlib
import json
import re
import unicodedata
from datetime import date, datetime
from zoneinfo import ZoneInfo
from decimal import Decimal, InvalidOperation

COLUNAS = ["cod_imovel", "situacao", "tipo", "condicao", "criado", "atualizado",
           "area_m2", "modulos_e4", "geometria", "area_desenho_m2", "alertas", "retificacoes"]
COD, SIT, TIPO, COND, CRI, ATU, AREA, MOD, GEOM, DESENHO, ALERTAS, RETIF = range(len(COLUNAS))

# Campos lidos do serviço público do Sicar. Qualquer outro é descartado na entrada.
CAMPOS_FONTE = ("cod_imovel", "status_imovel", "tipo_imovel", "condicao", "dat_criacao",
                "data_atualizacao", "area", "m_fiscal", "municipio", "cod_municipio_ibge", "uf", "num_retific")

BRASILIA = ZoneInfo("America/Sao_Paulo")
SITUACOES = {"AT": "Ativo", "PE": "Pendente", "SU": "Suspenso", "CA": "Cancelado"}
FAIXAS_FILA = ["menos de 1 ano", "1 a 2 anos", "2 a 5 anos", "5 a 10 anos", "10 anos ou mais"]
PORTES = ["Minifúndio", "Pequeno", "Médio", "Grande"]
SIGLA = dict(zip("11 12 13 14 15 16 17 21 22 23 24 25 26 27 28 29 31 32 33 35 41 42 43 50 51 52 53".split(),
                 "RO AC AM RR PA AP TO MA PI CE RN PB PE AL SE BA MG ES RJ SP PR SC RS MS MT GO DF".split()))       # dois primeiros números do IBGE
RE_CODIGO = re.compile(r"^([A-Z]{2})-(\d{7})-([0-9A-F]{32})$")


def codigo_ibge_do(cod):
    return cod[3:10]


def texto(v):
    if v is None:
        return None
    s = " ".join(unicodedata.normalize("NFC", str(v)).split())
    return s or None


# Grafia oficial da condição. Cópias da base circulam sem acento, e isso não pode virar mudança.
CONDICOES = ("Aguardando análise", "Em análise", "Analisado sem pendências", "Analisado pelo Filtro Automático",
             "Analisado, aguardando atendimento a notificação",
             "Analisado, aguardando regularização ambiental (Lei nº 12.651/2012)",
             "Analisado, em conformidade com a Lei nº 12.651/2012", "Cancelado por decisão administrativa",
             "Cancelado por decisão judicial", "Cancelado por duplicidade")


def _simples(s):
    return unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().lower()


_OFICIAL = {_simples(c): c for c in CONDICOES}


def condicao(v):
    s = texto(v)
    return _OFICIAL.get(_simples(s), s) if s else None


def inteiro(v, escala):
    """Decimal -> inteiro escalado. Inteiros evitam diferença de arredondamento entre linguagens."""
    try:
        return int((Decimal(str(v)) * escala).to_integral_value())
    except (InvalidOperation, ValueError, OverflowError):
        return None


def data(v):
    """Dia em que aconteceu, no horário de Brasília. O serviço do Sicar informa a hora em UTC: sem converter, um em cada
    cinco cadastros ganharia a data do dia seguinte (conferido com o arquivo oficial, 435.721 de 436.180 iguais)."""
    s = texto(v)
    if not s or not re.match(r"^\d{4}-\d{2}-\d{2}", s):
        return None
    if s[10:11] == "T" and s.endswith("Z"):
        return datetime.fromisoformat(s[:19] + "+00:00").astimezone(BRASILIA).date().isoformat()
    return s[:10]


def canonico(registro):
    """Texto idêntico ao JSON.stringify do navegador (só há texto, inteiro e nulo)."""
    return json.dumps(registro, ensure_ascii=False, separators=(",", ":"))


def porte(modulos_e4):
    """Lei 8.629/1993: pequena até 4 módulos fiscais, média até 15; abaixo de 1, minifúndio."""
    if modulos_e4 is None:
        return 0
    m = modulos_e4 / 10000
    return 0 if m < 1 else 1 if m <= 4 else 2 if m <= 15 else 3


def na_fila(condicao):
    return bool(condicao) and condicao.lower().startswith("aguardando an")


def espera_dono(situacao, condicao):
    """O cadastro só anda se o dono fizer alguma coisa: responder a um pedido, combinar a recuperação ou tirar da suspensão."""
    c = (condicao or "").lower()
    if situacao == "CA" or c.startswith("cancelado") or "em regulariza" in c:
        return False
    return situacao == "SU" or "aguardando regulariza" in c or "notifica" in c and not c.startswith("aguardando an")


def etapa(condicao):
    """Quem precisa agir agora: 0 o órgão, 1 o dono, 2 ninguém (análise concluída), 3 cancelado, 4 sem informação."""
    c = (condicao or "").lower()
    if not c:
        return 4
    if c.startswith("cancelado"):
        return 3
    if c.startswith(("aguardando an", "em an")):
        return 0
    if "notifica" in c or "regulariza" in c:
        return 1
    return 2 if c.startswith("analisado") else 4


def faixa_fila(criado, hoje):
    """Tempo desde o envio do cadastro. A base pública não informa a entrada em cada etapa."""
    if not criado:
        return 0
    anos = (date.fromisoformat(hoje) - date.fromisoformat(criado)).days / 365.25
    return 0 if anos < 1 else 1 if anos < 2 else 2 if anos < 5 else 3 if anos < 10 else 4


def digito_ibge_ok(cod):
    s = 0
    for i, c in enumerate(cod[:6]):
        p = int(c) * (1 + i % 2)
        s += p // 10 + p % 10
    return (10 - s % 10) % 10 == int(cod[6])


def sha(b):
    return hashlib.sha256(b if isinstance(b, bytes) else b.encode()).hexdigest()
