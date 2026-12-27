#!/usr/bin/env bash
# Fecha os avisos que uma rodada ruim abriu, quando a seguinte dá certo. Só mexe nos que a própria rotina abriu, nunca nos de uma pessoa.
#   avisos.sh "COMEÇO DO TÍTULO"
set -euo pipefail
r=${GH_REPO:-$GITHUB_REPOSITORY}
gh api "repos/$r/issues?state=open&per_page=100" --jq '.[] | select(.pull_request | not) | select(.user.login == "github-actions[bot]") | [.number, .title] | @tsv' | while IFS=$'\t' read -r n t; do
  [[ "$t" == "$1"* ]] || continue
  gh api "repos/$r/issues/$n/comments" -f body="Resolvido: esta rodada deu certo. $GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" >/dev/null
  gh api -X PATCH "repos/$r/issues/$n" -f state=closed -f state_reason=completed >/dev/null
  echo "aviso $n fechado: $t"
done
