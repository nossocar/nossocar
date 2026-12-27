#!/usr/bin/env bash
# Guarda o estado completo de cada UF como arquivo de uma "release" do GitHub, com a data no nome.
# Nunca apaga antes de gravar: o arquivo novo sobe primeiro, e só depois saem os mais antigos.
#   cofre.sh buscar  UF PASTA      recupera a versão mais nova para PASTA (nada, se for a primeira vez)
#   cofre.sh leitura UF PASTA      baixa a leitura mais nova do coletor, se houver
#   cofre.sh guardar UF PASTA SITE sobe PASTA e a versão comprimida que vai para o site
#   cofre.sh sites   DESTINO [UF…] monta em DESTINO a versão mais nova de cada estado, ou só dos estados pedidos
set -euo pipefail
R="${GH_REPO:?}" T=estado MANTER=6
nomes() { gh release view "$T" -R "$R" --json assets --jq '.assets[].name' 2>/dev/null | grep -E "^$1-[A-Z]{2}-" | sort || true; }
limpa() { nomes "$1" | grep -E "^$1-$2-" | head -n "-$3" | while read -r n; do gh release delete-asset "$T" "$n" -R "$R" -y; done; }
# Arquivo mais novo entregue em partes por git, no ramo "leituras": ramo PREFIXO SUFIXO DESTINO. Imprime o nome, ou nada.
ramo() {
  local t n; t=$(mktemp -d)
  git clone -q --depth 1 --filter=blob:none --no-checkout -b leituras "https://github.com/$R" "$t" 2>/dev/null || return 0
  n=$(git -C "$t" ls-tree --name-only HEAD | sed -n "s/^\($1[0-9-]*\.$2\)\.[0-9]*$/\1/p" | sort -u | tail -1)
  if [ -n "$n" ]; then git -C "$t" checkout -q HEAD -- "$n.*"; cat "$t/$n".* > "$3/$n"; echo "$n"; fi
  rm -rf "$t"
}
case "$1" in
buscar)
  mkdir -p "$3"
  n=$(nomes estado | grep -E "^estado-$2-" | tail -1 || true)
  [ -z "${RECOMECAR:-}" ] || n=       # refaz a história a partir do que foi entregue por git; as versões antigas continuam guardadas
  if [ -n "$n" ]; then gh release download "$T" -R "$R" -p "$n" -O - | tar xz -C "$3"
  else                        # a história trazida de fora da nuvem, só na primeira vez
    t=$(mktemp -d); n=$(ramo "estado-$2-" 'tar\.gz' "$t")
    if [ -z "$n" ]; then echo "$2: primeira vez"; exit 0; fi
    tar xzf "$t/$n" -C "$3"; rm -rf "$t"
  fi
  echo "$2: recuperado $n" ;;
leitura)
  mkdir -p "$3"
  n=$(gh release view leituras -R "$R" --json assets --jq '.assets[].name' 2>/dev/null | grep -E "^$2-[0-9-]+\.leitura\.gz$" | sort | tail -1 || true)
  if [ -n "$n" ]; then
    gh release download leituras -R "$R" -p "$n" -O "$3/$n"
  else
    n=$(ramo "$2-" 'leitura\.gz' "$3")
    if [ -z "$n" ]; then echo "$2: nenhuma leitura entregue"; exit 0; fi
  fi
  echo "$2: leitura $n" ;;
guardar)
  gh release view "$T" -R "$R" >/dev/null 2>&1 || gh release create "$T" -R "$R" --title "Bases publicadas" --notes "Cada arquivo é a publicação completa de um estado, com o diário e as provas. Confira com: python -m nossocar verificar PASTA"
  d=$(date -u +%Y%m%d-%H%M) w=$(mktemp -d)
  tar czf "$w/estado-$2-$d.tar.gz" -C "$3" v1
  tar cf "$w/site-$2-$d.tar" -C "$4" "${2,,}"
  gh release upload "$T" -R "$R" "$w"/*
  limpa estado "$2" "$MANTER"; limpa site "$2" 1
  # Uma base completa por mês fica para sempre: é o documento que o selo daquele dia comprova.
  m="mes-$2-$(date -u +%Y%m).tar.gz"
  gh release view mensal -R "$R" >/dev/null 2>&1 || gh release create mensal -R "$R" --latest=false --title "Uma base por mês" --notes "A primeira publicação completa de cada estado em cada mês. Nunca é apagada."
  if ! gh release view mensal -R "$R" --json assets --jq '.assets[].name' | grep -qx "$m"; then mv "$w/estado-$2-$d.tar.gz" "$w/$m" && gh release upload mensal -R "$R" "$w/$m"; fi ;;
sites)
  mkdir -p "$2"; so=" ${*:3} "
  for uf in $(nomes site | cut -d- -f2 | sort -u); do
    [ -z "${so// }" ] || [[ "$so" == *" $uf "* ]] || { echo "$uf: não é desta região"; continue; }
    n=$(nomes site | grep -E "^site-$uf-" | tail -1)
    gh release download "$T" -R "$R" -p "$n" -O - | tar x -C "$2"
    echo "$n"
  done ;;
esac
