#!/usr/bin/env bash
# Reproduce the host (x86) side: reference data (Node) -> C build (gcc) ->
# agreement and throughput -> check of the JavaScript frequency-domain version.
# The records are written to out/x86_<time>/.
#
#   ./run_x86.sh              # core experiments (a few minutes)
#   FULL=1 ./run_x86.sh       # also synthesis timings and the fix-impact comparison
#
# Settings: CC (gcc), INSTANCES (4096), BLOCK (64), REPS (3), OUT,
#           CBLAS_LIBS (e.g. "-lopenblas": use a CBLAS library for the DFT)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here"

die() { echo "ERROR: $*" >&2; exit 1; }
CC=${CC:-gcc}
command -v node >/dev/null 2>&1 || die "node が見つかりません"
command -v "$CC" >/dev/null 2>&1 || die "$CC が見つかりません"
INSTANCES=${INSTANCES:-4096}
BLOCK=${BLOCK:-64}
REPS=${REPS:-3}
out=${OUT:-out/x86_$(date +%Y%m%d_%H%M%S)}
mkdir -p "$out" build

changed=""
if [ -n "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]; then
  changed=" (with local changes)"
fi
{
  echo "date    : $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "commit  : $(git rev-parse HEAD 2>/dev/null || echo unknown)$changed"
  echo "os      : $(uname -srm)"
  echo "cpu     : $( { lscpu 2>/dev/null || true; } | sed -n 's/^Model name: *//p' | head -n 1)"
  echo "threads : $(nproc)"
  echo "node    : $(node --version)"
  echo "cc      : $("$CC" --version | sed -n 1p)"
  echo "run     : instances=$INSTANCES block=$BLOCK reps=$REPS cblas=${CBLAS_LIBS:-none}"
} | tee "$out/env.txt"

echo "== 1. reference data from the JavaScript original"
node js/export_reference.js build/ref.bin 512 1 | tee "$out/1_export_reference.txt"

echo "== 2. build the C kernels"
flags=(-O3 -march=native -ffp-contract=off -fopenmp -std=c11 -Wno-unused-function)
libs=()
if [ -n "${CBLAS_LIBS:-}" ]; then
  flags+=(-DUSE_CBLAS)
  read -r -a libs <<<"$CBLAS_LIBS"
fi
"$CC" "${flags[@]}" c/ve_tube_batch.c -o build/ve_tube_batch ${libs[@]+"${libs[@]}"} -lm

echo "== 3. agreement and throughput, 1 thread"
OMP_NUM_THREADS=1 build/ve_tube_batch build/ref.bin "$INSTANCES" "$BLOCK" "$REPS" |
  tee "$out/2_c_1thread.txt"
if [ "$(nproc)" -gt 1 ]; then
  echo "== 3b. all $(nproc) threads"
  OMP_NUM_THREADS=$(nproc) build/ve_tube_batch build/ref.bin "$INSTANCES" "$BLOCK" "$REPS" |
    tee "$out/3_c_all_threads.txt"
fi

echo "== 4. JavaScript: frequency domain against the original"
node js/check_static_tube.js build/ref.bin | tee "$out/4_js_static_tube.txt"

if [ "${FULL:-0}" = 1 ]; then
  echo "== 5. synthesis timings"
  node js/bench_synthesis.js | tee "$out/5_bench_synthesis.txt"
  echo "== 6. effect of the interpolation fix"
  node js/fix_impact.js | tee "$out/6_fix_impact.txt"
fi
echo "== done: $out"
