#!/bin/bash
# Builds public/arisr.wasm from the C sources of the protocol. Needs Zig (pip install ziglang, or ZIG=/path/to/zig)
set -e
cd "$(dirname "$0")/.."
LIB=${LIB:-../lib-protoarisr-c}; ZIG=${ZIG:-python3 -m ziglang}
SYMS=$(grep -ohE '\b(sim|web)_[a-z_]+\(' "$LIB/sim/arisr_sim.h" wasm/web.c | tr -d '(' | sort -u | grep -v '^sim_step_')
$ZIG cc -target wasm32-wasi -mexec-model=reactor -Oz -flto -s -Wall -Wextra -DARISR_MAX_PEERS=128 \
    -I "$LIB/include" -I "$LIB/sim" wasm/web.c "$LIB"/sim/arisr_sim.c "$LIB"/source/*.c \
    $(for s in $SYMS; do printf -- '-Wl,--export=%s ' $s; done) -o public/arisr.wasm
ls -l public/arisr.wasm
