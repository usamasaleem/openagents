#!/usr/bin/env bash
# Muzmesh: run only the tests affected by changes against a base ref.
#
#   workspace/scripts/test-affected.sh              base = merge-base with origin/develop
#   workspace/scripts/test-affected.sh HEAD~1       any ref
#   FULL=1 workspace/scripts/test-affected.sh       whole backend + frontend suites (parallel)
#
# Frontend: `vitest related` follows the import graph from the changed files.
# Backend: changed test files, plus tests whose name matches a changed app module,
# run in parallel with pytest-xdist (--dist loadfile: some upstream tests rely on
# state left by others in the same file, and a per-test split breaks them). Shared modules (conftest, database, models,
# main, config, alembic) fall back to the full backend suite.
# Agent connector: node --test on the package when anything under it changed.
set -o pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
BASE="${1:-$(git merge-base HEAD origin/develop)}"
CHANGED=()
while IFS= read -r line; do CHANGED+=("$line"); done < <( { git diff --name-only "$BASE"; git ls-files --others --exclude-standard; } | sort -u)
status=0

fe=() be_tests=() be_full=0 connector=0
for f in "${CHANGED[@]}"; do
  [[ -e "$f" ]] || continue
  case "$f" in
    workspace/frontend/*.ts|workspace/frontend/*.tsx) fe+=("${f#workspace/frontend/}") ;;
    workspace/backend/tests/conftest.py|workspace/backend/app/database.py|workspace/backend/app/models.py|\
    workspace/backend/app/main.py|workspace/backend/app/config.py|workspace/backend/alembic/*|workspace/backend/requirements*.txt)
      be_full=1 ;;
    workspace/backend/tests/test_*.py) be_tests+=("${f#workspace/backend/}") ;;
    workspace/backend/app/muzmesh/*)
      # Muzmesh extension: its own tests (tests/test_muzmesh_<ext>*.py) plus the registry tests.
      ext="${f#workspace/backend/app/muzmesh/}"; ext="${ext%%/*}"; ext="${ext%.py}"
      be_tests+=("tests/test_muzmesh_extensions.py")
      for t in workspace/backend/tests/test_muzmesh_"$ext"*.py; do [[ -e "$t" ]] && be_tests+=("${t#workspace/backend/}"); done ;;
    workspace/backend/app/*.py)
      mod="$(basename "$f" .py)"
      for t in workspace/backend/tests/test_*"$mod"*.py; do [[ -e "$t" ]] && be_tests+=("${t#workspace/backend/}"); done ;;
    packages/agent-connector/*) connector=1 ;;
  esac
done

if [[ -n "${FULL:-}" ]]; then be_full=1; fe=(--all); connector=1; fi

if ((${#fe[@]})); then
  echo "== frontend: vitest ${fe[*]:0:5}$( ((${#fe[@]}>5)) && echo ' ...')"
  if [[ "${fe[0]}" == "--all" ]]; then (cd workspace/frontend && npx vitest run) || status=1
  else (cd workspace/frontend && npx vitest related --run --passWithNoTests "${fe[@]}") || status=1; fi
fi

PY="$ROOT/workspace/backend/.venv/bin/python"
[[ -x "$PY" ]] || PY=python3
if ((be_full)); then
  echo "== backend: full suite (parallel)"
  (cd workspace/backend && "$PY" -m pytest tests -q -n auto --dist loadfile) || status=1
elif ((${#be_tests[@]})); then
  uniq_tests=(); while IFS= read -r line; do uniq_tests+=("$line"); done < <(printf '%s\n' "${be_tests[@]}" | sort -u); be_tests=("${uniq_tests[@]}")
  echo "== backend: ${be_tests[*]}"
  (cd workspace/backend && "$PY" -m pytest -q -n auto --dist loadfile "${be_tests[@]}") || status=1
fi

if ((connector)); then
  echo "== agent-connector: node --test"
  (cd packages/agent-connector && npm test --silent) || status=1
fi

((${#fe[@]} + ${#be_tests[@]} + be_full + connector)) || echo "test-affected: nothing to test since $BASE"
exit $status
