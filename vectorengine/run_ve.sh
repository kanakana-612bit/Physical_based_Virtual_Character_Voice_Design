#!/usr/bin/env bash
# Run the VE build and keep the records in out/ve_<time>/.
#
#   ./run_ve.sh
#   THREADS="1 2 4 8" BLOCKS="64 128 256 512" ./run_ve.sh
#
# For every THREADS x BLOCKS combination all kernels run once (agreement and
# throughput). Then each kernel runs alone with the last THREADS value, so that
# VE_PROGINF (vector length, vector operation ratio) describes that kernel.
#
# Settings: REF (build/ref.bin), INSTANCES (16384), REPS (3), THREADS ("1 8"),
#   BLOCKS ("256"), PER_KERNEL (1; 0 skips the single-kernel runs),
#   VE_EXEC (/opt/nec/ve/bin/ve_exec), VE_EXEC_OPTS (e.g. "-N 0"),
#   VE_PROGINF (DETAIL), OUT
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
die() { echo "ERROR: $*" >&2; exit 1; }

bin=$here/build/ve_tube_batch_ve
ref=${REF:-$here/build/ref.bin}
[ -x "$bin" ] || die "先に ./build_ve.sh を実行してください"
[ -f "$ref" ] || die "$ref がありません。node js/export_reference.js で作るか、別のPCで作ってコピーしてください"
. "$here/build/ve_env.sh"

VE_EXEC=${VE_EXEC:-/opt/nec/ve/bin/ve_exec}
[ -x "$VE_EXEC" ] || VE_EXEC=$(command -v "$VE_EXEC" || command -v ve_exec || true)
[ -n "$VE_EXEC" ] && [ -x "$VE_EXEC" ] || die "ve_exec が見つかりません。VE_EXEC=/そのパス/ve_exec で指定してください"
export VE_LD_LIBRARY_PATH="$VE_LIB_DIRS${VE_LD_LIBRARY_PATH:+:$VE_LD_LIBRARY_PATH}"
export VE_PROGINF=${VE_PROGINF:-DETAIL}
read -r -a exec_opts <<<"${VE_EXEC_OPTS:-}"
read -r -a threads <<<"${THREADS:-1 8}"
read -r -a blocks <<<"${BLOCKS:-256}"
INSTANCES=${INSTANCES:-16384}
REPS=${REPS:-3}
out=${OUT:-$here/out/ve_$(date +%Y%m%d_%H%M%S)}
mkdir -p "$out"

{
  echo "date    : $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "commit  : $(git -C "$here" rev-parse HEAD 2>/dev/null || echo unknown)"
  echo "host    : $(uname -srm)"
  echo "ncc     : $BUILD_NCC"
  echo "flags   : $BUILD_FLAGS"
  echo "ve libs : $VE_LIB_DIRS"
  echo "ve_exec : $VE_EXEC ${VE_EXEC_OPTS:-}"
  echo "ref.bin : $(sha256sum "$ref" | cut -d' ' -f1)"
  echo "run     : instances=$INSTANCES reps=$REPS threads=${threads[*]} blocks=${blocks[*]}"
} | tee "$out/env.txt"

run_one() {            # threads block kernel
  local file=$out/$3_t$1_b$2.txt
  echo
  echo "== kernel $3, threads $1, block $2"
  OMP_NUM_THREADS=$1 VE_OMP_NUM_THREADS=$1 "$VE_EXEC" ${exec_opts[@]+"${exec_opts[@]}"} \
    "$bin" "$ref" "$INSTANCES" "$2" "$REPS" "$3" 2>&1 | tee "$file"
}

for t in "${threads[@]}"; do
  for b in "${blocks[@]}"; do run_one "$t" "$b" all; done
done
if [ "${PER_KERNEL:-1}" = 1 ]; then
  t=${threads[${#threads[@]}-1]}
  for b in "${blocks[@]}"; do
    for k in time_js time_f64 time_f32 freq_f64 freq_f64a freq_f32; do run_one "$t" "$b" "$k"; done
  done
fi
echo
echo "== 記録: $out"
