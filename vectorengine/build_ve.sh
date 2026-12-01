#!/usr/bin/env bash
# Build the batch kernels for VectorEngine 1.0 with NEC ncc.
#
#   ./build_ve.sh               # DFT through NLC CBLAS
#   NO_BLAS=1 ./build_ve.sh     # without NLC (DFT as plain loops)
#
# Settings (all optional):
#   NCC           compiler, or its install directory (default /opt/nec/ve/ncc/5.4.1/bin/ncc)
#   NLC_DIR       NLC version directory (default: newest under
#                 ~/ve-nlc/root/opt/nec/ve/nlc, then /opt/nec/ve/nlc)
#   AURLIC_DIR    directory holding libaurlic.so.1, if ncc needs it to start
#   NCC_LIB       VE runtime libraries of the compiler (default: ../lib next to ncc)
#   EXTRA_CFLAGS  extra compiler options, e.g. "-ftrace"
#
# Output: build/ve_tube_batch_ve, build/ve_tube_batch.L (compiler report),
#         build/ve_env.sh (read by run_ve.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
build=$here/build
die() { echo "ERROR: $*" >&2; exit 1; }
newest() { sort -V | tail -n 1; }

# ---- compiler
NCC=${NCC:-}
if [ -z "$NCC" ]; then
  if [ -x /opt/nec/ve/ncc/5.4.1/bin/ncc ]; then
    NCC=/opt/nec/ve/ncc/5.4.1/bin/ncc
  else
    NCC=$(command -v ncc || true)
    [ -n "$NCC" ] || NCC=$( { ls -d /opt/nec/ve/ncc/*/bin/ncc 2>/dev/null || true; } | newest)
  fi
elif [ -d "$NCC" ]; then
  if [ -x "$NCC/bin/ncc" ]; then
    NCC=$NCC/bin/ncc
  else
    NCC=$( { ls -d "$NCC"/*/bin/ncc 2>/dev/null || true; } | newest)
  fi
fi
[ -n "$NCC" ] && [ -x "$NCC" ] || die "ncc が見つかりません。NCC=/そのパス/ncc で指定してください"
NCC=$(readlink -f "$NCC")
mkdir -p "$build"

# ncc runs on the host and may need NEC's license client library
if [ -n "${AURLIC_DIR:-}" ]; then
  export LD_LIBRARY_PATH="$AURLIC_DIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi
if ! "$NCC" --version >/dev/null 2>&1; then
  lib=$( { find "$HOME/ve-nlc" -name 'libaurlic.so.1*' 2>/dev/null || true; } | newest)
  if [ -n "$lib" ]; then
    mkdir -p "$build/hostlib"
    ln -sfn "$lib" "$build/hostlib/libaurlic.so.1"
    export LD_LIBRARY_PATH="$build/hostlib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  fi
fi
if ! version=$("$NCC" --version 2>&1); then
  printf '%s\n' "$version" >&2
  die "ncc を起動できません (libaurlic.so.1 が原因なら AURLIC_DIR を指定してください)"
fi
version=${version%%$'\n'*}
echo "ncc : $NCC"
echo "      $version"

# ---- libraries
flags=(-O3 -fopenmp -report-all)
libs=()
ve_dirs=()
if [ "${NO_BLAS:-0}" = 1 ]; then
  flags+=(-DNO_BLAS)
  echo "NLC : 使いません (DFT は素朴なループ)"
else
  NLC_DIR=${NLC_DIR:-}
  if [ -z "$NLC_DIR" ]; then
    for root in "$HOME/ve-nlc/root/opt/nec/ve/nlc" /opt/nec/ve/nlc; do
      NLC_DIR=$( { ls -d "$root"/[0-9]* 2>/dev/null || true; } | newest)
      if [ -n "$NLC_DIR" ]; then break; fi
    done
  fi
  [ -n "$NLC_DIR" ] && [ -d "$NLC_DIR/lib" ] ||
    die "NLC が見つかりません。NLC_DIR=... で指定するか、NO_BLAS=1 を付けてください"
  NLC_DIR=$(cd "$NLC_DIR" && pwd)
  # 32-bit integer interface only: skip the *_i64 header directories
  headers=$( { find "$NLC_DIR/include" -name cblas.h 2>/dev/null || true; } |
             { grep -v 'i64/cblas\.h$' || true; } | sort -V)
  header=$(printf '%s\n' "$headers" | { grep -v 'mpi[^/]*/cblas\.h$' || true; } | tail -n 1)
  [ -n "$header" ] || header=$(printf '%s\n' "$headers" | tail -n 1)
  [ -n "$header" ] || die "cblas.h が見つかりません ($NLC_DIR/include)"
  libs+=(-I"$(dirname "$header")" -L"$NLC_DIR/lib" -lcblas -lblas_openmp)
  ve_dirs+=("$NLC_DIR/lib")
  echo "NLC : $NLC_DIR"
  echo "      $header"
fi
NCC_LIB=${NCC_LIB:-$(dirname "$(dirname "$NCC")")/lib}
if [ -d "$NCC_LIB" ]; then ve_dirs+=("$NCC_LIB"); fi

# ---- compile (the report file lands in the current directory)
cd "$build"
read -r -a extra <<<"${EXTRA_CFLAGS:-}"
cmd=("$NCC" "${flags[@]}" ${extra[@]+"${extra[@]}"} "$here/c/ve_tube_batch.c"
     -o ve_tube_batch_ve ${libs[@]+"${libs[@]}"} -lm)
echo "${cmd[*]}"
"${cmd[@]}"

{
  echo '# written by build_ve.sh'
  printf 'VE_LIB_DIRS=%q\n' "$(IFS=:; echo "${ve_dirs[*]-}")"
  printf 'BUILD_NCC=%q\n' "$version"
  printf 'BUILD_FLAGS=%q\n' "${flags[*]} ${EXTRA_CFLAGS:-}"
} >ve_env.sh
echo "== できました: $build/ve_tube_batch_ve  (次は ./run_ve.sh)"
