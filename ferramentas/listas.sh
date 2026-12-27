#!/usr/bin/env bash
# Traz as listas públicas do cruzamento de um estado: desmatamento (INPE), embargos (Ibama), florestas públicas, crédito rural e os cruzamentos do Sicar.
# Ou vêm todas, inteiras, ou para com erro. Um estado sem as listas não vai ao ar: a versão anterior continua lá e a próxima rodada tenta de novo.
#   listas.sh UF PASTA
set -euo pipefail
uf=$1 d=$2 origem=${ORIGEM:-https://github.com/nossocar/nossocar} espera=${ESPERA:-15}
mkdir -p "$d/restricoes" "$d/consulta"
# Tenta quatro vezes, cada vez com mais intervalo.
insiste() { local i; for i in 1 2 3 4; do if "$@"; then return 0; fi; echo "tentativa $i falhou: $*" >&2; [ "$i" = 4 ] || sleep $((i * espera)); done; return 1; }
# O git sabe quais partes existem e confere cada uma: parte que falta é erro, não fim de arquivo.
ramo() {
  rm -rf "$d/.prodes"
  git clone -q --depth 1 --filter=blob:none --no-checkout -b prodes "$origem" "$d/.prodes" &&
    git -C "$d/.prodes" checkout -q HEAD -- "$uf.gz" restricoes.json 'mcr-inpe.csv.gz.*' 'temas-sicar.gz.*' 'amazonia-extra.gz.*' 'embargos.gz.*' 'florestas.gz.*' &&
    { ! grep -q '"cego"' "$d/.prodes/restricoes.json" || git -C "$d/.prodes" checkout -q HEAD -- pontos.gz; }
}
insiste ramo || { echo "$uf: as listas públicas não vieram inteiras" >&2; exit 1; }
p="$d/.prodes"
cp "$p/$uf.gz" "$d/prodes.gz"; cp "$p/restricoes.json" "$d/restricoes/restricoes.json"
cat "$p"/mcr-inpe.csv.gz.* > "$d/mcr.csv.gz"; cat "$p"/temas-sicar.gz.* > "$d/temas.gz"; cat "$p"/amazonia-extra.gz.* > "$d/extra.gz"
cat "$p"/embargos.gz.* > "$d/restricoes/embargos.gz"; cat "$p"/florestas.gz.* > "$d/restricoes/florestas.gz"
if [ -f "$p/pontos.gz" ]; then cp "$p/pontos.gz" "$d/restricoes/pontos.gz"; gzip -t "$d/restricoes/pontos.gz" || { echo "$uf: pontos veio cortado" >&2; exit 1; }; fi      # só existe depois que a rotina dos embargos roda com os pontos
rm -rf "$p"
# O que a Consulta Pública do CAR respondeu por último (consulta.yml).
for f in temas-sicar protegidas recompor; do
  insiste curl -sSfL "${CONSULTA:-$origem/releases/download/consulta}/$f.gz" -o "$d/consulta/$f.gz" || { echo "$uf: faltou a consulta $f" >&2; exit 1; }
done
cp "$d/consulta/temas-sicar.gz" "$d/temas.gz"
for f in prodes.gz mcr.csv.gz temas.gz extra.gz restricoes/embargos.gz restricoes/florestas.gz consulta/protegidas.gz consulta/recompor.gz; do
  gzip -t "$d/$f" || { echo "$uf: $f veio cortado" >&2; exit 1; }
done
echo "$uf: listas inteiras"
