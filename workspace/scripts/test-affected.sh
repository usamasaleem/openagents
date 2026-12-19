#!/usr/bin/env bash
# Muzmesh: run only the tests affected by changes against a base ref.
#
#   workspace/scripts/test-affected.sh              base = merge-base with origin/develop
#   workspace/scripts/test-affected.sh HEAD~1       any ref
#   FULL=1 workspace/scripts/test-affected.sh       whole backend + frontend suites (parallel)
#   UPDATE_BASELINE=1 FULL=1 ...                    record today's failures as the known baseline
#   RAW=1 ...                                       plain pass/fail, no baseline comparison
#
# Exit status: 0 unless a test fails that is not in muzmesh/test-baseline.json
# (every suite has pre-existing upstream failures; see muzmesh/BENCHMARKS.md).
#
# Frontend: `vitest related` follows the import graph from the changed files.
# Backend: changed test files, plus tests whose name matches a changed app module,
# run in parallel with pytest-xdist (--dist loadfile: some upstream tests rely on
# state left by others in the same file, and a per-test split breaks them). Shared modules (conftest, database, models,
# main, config, alembic) fall back to the full backend suite.
# Agent connector: test files that require a changed file (muzmesh/scripts/affected-node-tests.js);
# the whole package when a change can't be traced (package.json, fixtures).
set -o pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
# Upstream develop is `origin` in a fork checkout and `upstream` in CI; fall back to HEAD (FULL runs need no base).
BASE="${1:-$(git merge-base HEAD origin/develop 2>/dev/null || git merge-base HEAD upstream/develop 2>/dev/null || echo HEAD)}"
CHANGED=()
while IFS= read -r line; do CHANGED+=("$line"); done < <( { git diff --name-only "$BASE"; git ls-files --others --exclude-standard; } | sort -u)
status=0
REPORTS="$(mktemp -d)"; trap 'rm -rf "$REPORTS"' EXIT
GATE="$ROOT/muzmesh/scripts/regression.py"
# Node 25+ has its own global localStorage that shadows jsdom's and breaks browser-storage tests.
if (( $(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0) >= 25 )); then
  export NODE_OPTIONS="${NODE_OPTIONS:-} --no-experimental-webstorage"
fi

# check <suite> <runner exit code>: without RAW, only failures outside the baseline count.
check() {
  if [[ -n "${RAW:-}" ]]; then (($2)) && status=1; return; fi
  if [[ -n "${UPDATE_BASELINE:-}" ]]; then python3 "$GATE" update "$1" "$REPORTS/$1.xml"; return; fi
  python3 "$GATE" compare "$1" "$REPORTS/$1.xml" || status=1
}

fe=() be_tests=() be_full=0 connector=0 connector_files=()
for f in "${CHANGED[@]}"; do
  # A deleted connector file can't be traced: the selector answers ALL for it.
  [[ -e "$f" ]] || { [[ "$f" == packages/agent-connector/* ]] && connector=1 && connector_files+=("$f"); continue; }
  case "$f" in
    # Message dictionaries are plain strings imported by nearly every component: the typecheck covers their
    # keys, so only the translation tests run instead of ~140 related files.
    workspace/frontend/muzmesh/messages/*.ts|workspace/frontend/lib/i18n/messages/*.ts) fe+=("lib/i18n/translate.test.ts") ;;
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
    packages/agent-connector/*) connector=1; connector_files+=("$f") ;;
  esac
done

if [[ -n "${FULL:-}" ]]; then be_full=1; fe=(--all); connector=1; fi
if [[ -n "${UPDATE_BASELINE:-}" && -z "${FULL:-}" ]]; then echo "UPDATE_BASELINE needs FULL=1"; exit 2; fi

if ((${#fe[@]})); then
  echo "== frontend: vitest ${fe[*]:0:5}$( ((${#fe[@]}>5)) && echo ' ...')"
  junit=(--pool=threads --reporter=default --reporter=junit "--outputFile.junit=$REPORTS/frontend.xml")
  if [[ "${fe[0]}" == "--all" ]]; then (cd workspace/frontend && npx vitest run "${junit[@]}"); rc=$?
  else (cd workspace/frontend && npx vitest related --run --passWithNoTests "${junit[@]}" "${fe[@]}"); rc=$?; fi
  check frontend $rc
fi

PY="$ROOT/workspace/backend/.venv/bin/python"
[[ -x "$PY" ]] || PY=python3
if ((be_full)); then
  echo "== backend: full suite (parallel)"
  (cd workspace/backend && "$PY" -m pytest tests -q -n auto --dist loadfile "--junitxml=$REPORTS/backend.xml"); check backend $?
elif ((${#be_tests[@]})); then
  uniq_tests=(); while IFS= read -r line; do uniq_tests+=("$line"); done < <(printf '%s\n' "${be_tests[@]}" | sort -u); be_tests=("${uniq_tests[@]}")
  echo "== backend: ${be_tests[*]}"
  # Parallel workers cost more than they save for a handful of files.
  par=(); ((${#be_tests[@]} > 8)) && par=(-n auto --dist loadfile)
  (cd workspace/backend && "$PY" -m pytest -q -p no:cacheprovider "${par[@]}" "--junitxml=$REPORTS/backend.xml" "${be_tests[@]}"); check backend $?
fi

if ((connector)); then
  tests=()
  if [[ -z "${FULL:-}" ]]; then
    rel=(); for f in "${connector_files[@]}"; do rel+=("${f#packages/agent-connector/}"); done
    while IFS= read -r line; do tests+=("$line"); done < <(node muzmesh/scripts/affected-node-tests.js packages/agent-connector "${rel[@]}")
  fi
  # "test/*.test.js" stays quoted here and expands inside the package dir below.
  if [[ -n "${FULL:-}" || "${tests[0]}" == "ALL" ]]; then tests=("test/*.test.js"); label="all"; else label="${#tests[@]} affected files"; fi
  if ((${#tests[@]} == 0)); then
    echo "== agent-connector: no test file depends on the change"
  else
    echo "== agent-connector: node --test ($label)"
    (cd packages/agent-connector && node --test --test-reporter=dot --test-reporter-destination=stdout \
       --test-reporter=junit "--test-reporter-destination=$REPORTS/connector.xml" ${tests[@]}); check connector $?
  fi
fi

((${#fe[@]} + ${#be_tests[@]} + be_full + connector)) || echo "test-affected: nothing to test since $BASE"
exit $status
