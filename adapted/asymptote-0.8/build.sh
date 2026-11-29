#!/bin/sh
# Builds Asymptote 0.8: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# the crates that fetch.sh left
export CARGO_HOME="$PWD/cargo"
cd "$tree"
if [ "$kind" = native ]; then
  # Cargo's release build, for x86-64-v2, a fixed architecture
  RUSTFLAGS="-C target-cpu=x86-64-v2" cargo build --offline --locked --release -j"$JOBS"
  cp target/release/asymptote "$out"
else
  cp "$HELPER/uci_wasi.rs" src/uci_wasi.rs
  # The stack is 8 MiB, the native search thread's. Cargo.toml's release profile keeps debug information, which
  # would be nine tenths of the module; the module goes without it.
  RUSTFLAGS="-C link-arg=-zstack-size=8388608" CARGO_PROFILE_RELEASE_DEBUG=false \
    cargo build --offline --locked --release -j"$JOBS" --target wasm32-wasip1
  cp target/wasm32-wasip1/release/asymptote.wasm "$out"
fi
