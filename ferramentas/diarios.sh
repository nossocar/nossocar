#!/usr/bin/env bash
# Junta em /tmp os registros que a página de funcionamento conta: as leituras e o diário de cada um dos 27 estados.
# Uso: diarios.sh <dono> <destino> <estados, "regiao UF" por linha, na entrada padrão>
# Se faltar um estado que seja, sai com erro: contar 20 onde foram 27 é pior que deixar no ar a página de antes.
set -uo pipefail
dono=$1 d=$2; base=${ORIGEM:-https://github.com/$dono}; mkdir -p "$d/r" "$d/diarios"
traz() { for t in 1 2 3; do rm -rf "$2"; git clone -q --depth 1 ${3:+-b "$3"} "$base/$1" "$2" 2>/dev/null && return 0; sleep "${ESPERA:-10}"; done; echo "$1: não veio" >&2; return 1; }
traz nossocar "$d/m" mudancas || exit 1
while read -r r u; do
  [ -d "$d/r/$r" ] || traz "dados-$r" "$d/r/$r" || exit 1
  cp "$d/r/$r/diarios/$u/diario.txt" "$d/diarios/$u.txt" || { echo "$u: sem diário" >&2; exit 1; }
done
