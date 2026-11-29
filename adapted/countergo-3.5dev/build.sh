#!/bin/sh
# Builds Counter 3.5dev: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# The engine needs only the standard library, so the build is offline. Its caches go in the folder it is run in.
# GOFLAGS keeps the -trimpath that tools/adapted.sh sets. The native build is amd64 at GOAMD64=v1, a fixed
# architecture. The version is set as the engine's own build.sh sets it, without its date and commit.
export GOPROXY=off GOTOOLCHAIN=local GOENV=off GOCACHE="$PWD/gocache" GOPATH="$PWD/gopath"
cd "$tree"
# the engine is older than Go modules
go mod init github.com/ChizhovVadim/CounterGo
if [ "$kind" = module ]; then
  export GOOS=wasip1 GOARCH=wasm
  mkdir -p internal/uciwasi
  cp "$HELPER/uci_wasi.go" internal/uciwasi/uci_wasi.go
else
  export GOOS=linux GOARCH=amd64 GOAMD64=v1
fi
go build -p "$JOBS" -ldflags "-X main.versionName=3.5dev" -o "$out" ./counter
