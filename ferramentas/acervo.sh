#!/usr/bin/env bash
# Guarda o acervo da reserva legal e das APP como arquivos de uma "release", um por estado, com a data no nome (ver nossocar/verde.py).
# Como em cofre.sh: o arquivo novo sobe primeiro, e só depois sai o antigo.
#   acervo.sh buscar  PASTA
#   acervo.sh guardar PASTA     sobe só os estados que mudaram nesta noite, lidos de PASTA/noite.json
set -euo pipefail
R="${GH_REPO:?}" T=acervo MANTER=2
nomes() { gh release view "$T" -R "$R" --json assets --jq '.assets[].name' 2>/dev/null | grep -E "^verde-$1-" | sort || true; }
mkdir -p "$2"
case "$1" in
buscar)
  for uf in $(nomes '[A-Z]{2}' | cut -d- -f2 | sort -u); do
    n=$(nomes "$uf" | tail -1)
    gh release download "$T" -R "$R" -p "$n" -O "$2/verde-$uf.jsonl.gz"
    gzip -t "$2/verde-$uf.jsonl.gz"
  done
  ls "$2" | wc -l ;;
guardar)
  gh release view "$T" -R "$R" >/dev/null 2>&1 || gh release create "$T" -R "$R" --title "Acervo" --notes "Reserva legal e áreas de preservação permanente dos imóveis já lidos na Consulta Pública do CAR, um arquivo por estado. Cada linha: código, recarga do Sicar, dia da versão e desenhos."
  d=$(date -u +%Y%m%d-%H%M) w=$(mktemp -d)
  for uf in $(python3 -c "import json,sys; print(*json.load(open(sys.argv[1]))['mexeu'])" "$2/noite.json"); do
    cp "$2/verde-$uf.jsonl.gz" "$w/verde-$uf-$d.jsonl.gz"
    gh release upload "$T" -R "$R" "$w/verde-$uf-$d.jsonl.gz"
    nomes "$uf" | head -n "-$MANTER" | while read -r n; do gh release delete-asset "$T" "$n" -R "$R" -y; done
  done ;;
esac
