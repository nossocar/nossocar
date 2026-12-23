"""Confere, de onde este programa roda, quais fontes públicas respondem e com que velocidade. Só pedidos pequenos e espaçados."""
import json, ssl, sys, time, urllib.parse, urllib.request

CTX = ssl.create_default_context(); CTX.set_ciphers("DEFAULT:AES256-GCM-SHA384")
AGENTE = {"User-Agent": "NossoCAR/1.0 (projeto aberto; https://github.com/nossocar/nossocar)"}
OWS = "https://geoserver.car.gov.br/geoserver/sicar/ows?"


def pede(nome, url, limite=400_000, prazo=60, metodo="GET", dados=None, extra=None):
    t = time.time()
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, dados, {**AGENTE, **(extra or {})}, method=metodo), timeout=prazo, context=CTX)
        b = r.read(limite) if limite else r.read()
        d = {"ok": True, "http": r.status, "tipo": r.headers.get("Content-Type"), "tamanho": r.headers.get("Content-Length"), "bytes": len(b)}
    except Exception as e:
        b, d = b"", {"ok": False, "erro": f"{type(e).__name__}: {e}"[:300]}
        if hasattr(e, "read"):
            d["corpo"] = e.read(300).decode("utf-8", "replace")
    d["segundos"] = round(time.time() - t, 2)
    S[nome] = d
    print(nome, d, flush=True)
    time.sleep(3)
    return b


S = {}
wfs = lambda **p: OWS + urllib.parse.urlencode({"service": "WFS", "version": "2.0.0", **p})
CONSULTA = "https://consulta.car.gov.br/geoserver/consulta_publica/wfs?"
b = pede("consulta_publica", CONSULTA + urllib.parse.urlencode({"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": "consulta_publica:iru",
         "outputFormat": "application/json", "count": 1, "propertyName": "cod_imovel,bioma,situacao_analise,sobreposicao_area_indigena,sobreposicao_area_embargada"}), prazo=60)
S["consulta_publica"]["amostra"] = b[:1500].decode("utf-8", "replace")
b = pede("campos", wfs(request="DescribeFeatureType", typeNames="sicar:sicar_imoveis_sc", outputFormat="application/json"))
S["campos"]["amostra"] = b[:2500].decode("utf-8", "replace")
b = pede("um_registro", wfs(request="GetFeature", typeNames="sicar:sicar_imoveis_ac", outputFormat="application/json", count=1))
S["um_registro"]["amostra"] = b[:1800].decode("utf-8", "replace")
b = pede("pagina_2000", wfs(request="GetFeature", typeNames="sicar:sicar_imoveis_ac", outputFormat="application/json", count=2000, sortBy="cod_imovel", srsName="EPSG:4674"), limite=None, prazo=180)
try:
    j = json.loads(b); S["pagina_2000"].update(n=len(j["features"]), total=j.get("numberMatched"), cod=[j["features"][i]["properties"]["cod_imovel"] for i in (0, -1)])
except Exception as e:
    S["pagina_2000"]["json"] = str(e)[:200]
b = pede("pagina_10000", wfs(request="GetFeature", typeNames="sicar:sicar_imoveis_ac", outputFormat="application/json", count=10000, sortBy="cod_imovel", srsName="EPSG:4674"), limite=None, prazo=300)
try:
    S["pagina_10000"]["n"] = len(json.loads(b)["features"])
except Exception as e:
    S["pagina_10000"]["json"] = str(e)[:200]
S["totais"] = {}
if S["um_registro"]["ok"]:
    for uf in "ac al ap am ba ce df es go ma mt ms mg pa pb pr pe pi rj rn rs ro rr sc sp se to".split():
        b = pede("total_" + uf, wfs(request="GetFeature", typeNames="sicar:sicar_imoveis_" + uf, outputFormat="application/json", count=1, propertyName="cod_imovel"))
        try:
            S["totais"][uf] = json.loads(b)["numberMatched"]
        except Exception as e:
            S["totais"][uf] = str(e)[:80]
        S.pop("total_" + uf)
pede("freetsa", "https://freetsa.org/files/cacert.pem")
b = pede("ibama_zip", "https://ftp-pamgia.ibama.gov.br/dados/adm_embargos_ibama_a.zip", limite=2000)
b = pede("ibama_servicos", "https://pamgia.ibama.gov.br/server/rest/services/01_Publicacoes_Bases?f=json")
S["ibama_servicos"]["amostra"] = b[:1500].decode("utf-8", "replace")
b = pede("ibama_camada", "https://pamgia.ibama.gov.br/server/rest/services/01_Publicacoes_Bases/adm_embargos_ibama_a/FeatureServer/0/query?where=uf%3D%27SC%27&returnCountOnly=true&f=json")
S["ibama_camada"]["amostra"] = b[:600].decode("utf-8", "replace")
b = pede("prodes", "https://terrabrasilis.dpi.inpe.br/geoserver/prodes-mata-atlantica-nb/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=prodes-mata-atlantica-nb:yearly_deforestation&count=1&outputFormat=application/json&cql_filter=state%3D%27SC%27")
S["prodes"]["amostra"] = b[:1200].decode("utf-8", "replace")
json.dump(S, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
