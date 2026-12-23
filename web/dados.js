"use strict";
/* A página de dados e API: o teste ao vivo e o dicionário das colunas, tirado da mesma lista que monta os arquivos. */
{
const $ = s => document.querySelector(s), API = "https://ilkkcruizmtrihkhbbyy.supabase.co/functions/v1/api";
const DIC = {
  codigo: ["Código do imóvel no CAR", "Sicar"], municipio: ["Município", "Sicar"], uf: ["Estado em que o imóvel está hoje. O código guarda o do primeiro cadastro", "Sicar"], situacao: ["Ativo, Pendente, Suspenso ou Cancelado", "Sicar"], etapa: ["Em que ponto da análise o cadastro está", "Sicar"],
  tipo: ["Imóvel rural, assentamento ou território tradicional", "Sicar"], area_ha: ["Área declarada, em hectares", "Sicar"], modulos_fiscais: ["Tamanho em módulos fiscais do município", "Sicar"], enviado_em: ["Dia do primeiro envio", "Sicar"], atualizado_em: ["Dia da última atualização. Doze estados não informam", "Sicar"],
  resultado: ["O que achamos, em poucas palavras", "NossoCAR"], embargo_ibama_ha: ["Área do imóvel dentro de embargo vigente com desenho", "Lista do Ibama, medida pelo NossoCAR"], embargo_termos: ["Números dos termos de embargo", "Ibama"], derrubada_apos_2019_ha: ["Vegetação nativa derrubada depois de 31 de julho de 2019. O satélite não mostra se havia licença", "Prodes, do Inpe, medido pelo NossoCAR"], derrubada_anos: ["Anos em que o satélite viu a derrubada", "Prodes, do Inpe"],
  terra_indigena_ha: ["Área em terra indígena. Vazio quando ainda não foi conferida", "Sicar, ou medida pelo NossoCAR se o cadastro é mais novo que os cruzamentos do Sicar"], unidade_conservacao_ha: ["Área em unidade de conservação de qualquer categoria, inclusive APA e reserva particular", "Igual à coluna anterior"], quilombo_ha: ["Área em território quilombola", "Sicar, ou medida com o mapa do IBGE de 2022"], area_protegida: ["Nomes das áreas protegidas em que o imóvel cai", "Mapas da Consulta Pública do CAR e do IBGE"],
  floresta_publica_ha: ["Área em floresta pública que o governo ainda não destinou", "Cadastro Nacional de Florestas Públicas, medida pelo NossoCAR"], terra_da_uniao_ha: ["Área em terra da União. Sozinha, não impede o crédito", "Sicar"], app_a_recompor_ha: ["Beira de rio, nascente, lago ou vereda em que a mata precisa voltar. Vazio em cadastro que o Sicar ainda não calculou", "Consulta Pública do CAR"], analisado_no_mes: ["“sim” se o órgão ambiental analisou o cadastro nos últimos 30 dias", "Comparação entre as nossas leituras diárias"], publicado_em: ["Dia da publicação do NossoCAR", "NossoCAR"] };
$("#colunas").insertAdjacentHTML("beforeend", Resposta.CAMPOS.map(([c]) => `<tr><td><code>${c}</code></td><td>${DIC[c]?.[0] || ""}</td><td>${DIC[c]?.[1] || ""}</td></tr>`).join(""));
$("#codigo").textContent = `# Python: imóveis de Águas Mornas (SC) com beira de rio a recuperar
import urllib.request
api = "${API}"
filtro = "/municipio/4200606?com=recompor&formato=gpkg"
urllib.request.urlretrieve(api + filtro, "aguas-mornas.gpkg")

# R, com o mesmo endereço
library(sf)
imoveis <- st_read(paste0(api, "/municipio/4200606?com=recompor&formato=geojson"))`;
let vez = 0; async function consulta() {
  const eu = ++vez, u = $("#url").value.trim(), s = $("#saida"), e = $("#estado"); if (!u.startsWith(API)) { e.textContent = "O endereço precisa começar com " + API; return } e.textContent = "Consultando…"; const t = performance.now();
  try { const r = await fetch(u), tipo = r.headers.get("content-type") || "", b = await r.arrayBuffer(); if (eu !== vez) return; const ms = Math.round(performance.now() - t); e.textContent = `${r.ok ? "Resposta" : "Erro " + r.status} em ${ms.toLocaleString("pt-BR")} ms, ${Math.max(1, Math.round(b.byteLength / 1024)).toLocaleString("pt-BR")} KB.`; s.hidden = false; const x = /json/.test(tipo) ? JSON.stringify(JSON.parse(new TextDecoder().decode(b)), (k, v) => k === "coordinates" ? "[…]" : v, 1) : `Arquivo ${tipo}. Abra o endereço no navegador para baixar.`; s.textContent = x.length > 12000 ? x.slice(0, 12000) + "\n…" : x; s.scrollTop = 0 }
  catch { if (eu === vez) { e.textContent = "A API não respondeu agora. Confira a internet e tente de novo."; s.hidden = true } }
}
$("#teste").addEventListener("submit", e => { e.preventDefault(); consulta() }); for (const b of document.querySelectorAll("[data-u]")) b.onclick = () => { $("#url").value = API + b.dataset.u; consulta() }; $("#url").value = API + $("[data-u]").dataset.u;
}
