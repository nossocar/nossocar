"""O que mudou de uma publicação para a outra, imóvel por imóvel."""
from . import geo
from .modelo import AREA, ATU, COD, COND, CRI, DESENHO, GEOM, SIT

TIPOS = {"novo": "Cadastro novo", "saiu": "Saiu da base", "cancelado": "Cancelado, fora da base", "situacao": "Mudou a situação",
         "area": "Mudou a área", "desenho": "Mudou o desenho", "condicao": "Andou na análise"}


def comparar(antes, depois, mexeu=(), desde=None):
    """Recebe {codigo: registro} e os códigos com contorno realmente alterado. Devolve [codigo, tipo, valor_antes, valor_depois].

    Com `desde` (a fonte mudou de formato entre as duas publicações), cadastro novo e mudança de situação ou de etapa só valem se o
    cadastro tiver data oficial a partir desse dia: arquivos diferentes do mesmo órgão podem trazer códigos diferentes
    para o mesmo estado, e isso não é um fato novo. O que ficou de fora volta marcado como "sem_data"."""
    ev = []
    for c in sorted(set(antes) | set(depois)):
        a, d = antes.get(c), depois.get(c)
        datado = desde is None or (d is not None and max(d[ATU] or "", d[CRI] or "") >= desde)
        if a is None:
            # O serviço ao vivo traz os cancelados e o arquivo do portal não: aparecer já cancelado não é cadastro novo.
            ev.append([c, "novo" if datado and d[SIT] != "CA" else "sem_data", None, d[AREA]])
        elif d is None:
            # O arquivo oficial baixado do portal não traz os cancelados: não é um cadastro que sumiu.
            ev.append([c, "cancelado" if a[SIT] == "CA" else "saiu", a[AREA], None])
        elif a != d:
            if a[SIT] != d[SIT]:
                ev.append([c, "situacao" if datado else "sem_data", a[SIT], d[SIT]])
            if a[AREA] != d[AREA]:
                ev.append([c, "area", a[AREA], d[AREA]])
            elif c in mexeu or (a[DESENHO] is None) != (d[DESENHO] is None):
                ev.append([c, "desenho", None, None])
            if a[COND] != d[COND]:
                ev.append([c, "condicao" if datado else "sem_data", a[COND], d[COND]])
    return ev


def _igual(a, d):
    """Mesmo desenho escrito de outro jeito: outra ordem de pontos ou arredondamento da última casa."""
    if abs(a[DESENHO] - d[DESENHO]) > max(2, a[DESENHO] // 10000):
        return False
    la, ld = geo.limites(geo.decodificar(a[GEOM])), geo.limites(geo.decodificar(d[GEOM]))
    return all(abs(p - q) < 3e-6 for p, q in zip(la, ld))


def contornos(antes, depois):
    """Imóveis cujo desenho mudou: [codigo, desenho antigo, área antiga, área nova, m² que saíram, m² que entraram].

    Mudanças menores que 0,1% da área e 100 m² são ajuste de digitação e ficam de fora."""
    r = []
    for c in sorted(set(antes) & set(depois)):
        a, d = antes[c], depois[c]
        if a[DESENHO] and d[DESENHO] and a[GEOM] != d[GEOM] and not _igual(a, d):      # desenho inválido não tem área para comparar
            saiu, entrou = geo.comparar_contornos(geo.decodificar(a[GEOM]), geo.decodificar(d[GEOM]))
            saiu, entrou = round(saiu * a[DESENHO]), round(entrou * d[DESENHO])
            if saiu + entrou > max(100, a[DESENHO] // 1000):
                r.append([c, a[GEOM], a[DESENHO], d[DESENHO], saiu, entrou])
    return r


def merece_atencao(e):
    """Mudanças que uma pessoa deveria olhar primeiro."""
    _, tipo, a, d = e
    if tipo == "area":
        return abs(d - a) > 0.25 * a
    if tipo == "situacao":
        return a == "CA" or (a in ("SU", "PE") and d == "AT")
    return tipo == "saiu"
