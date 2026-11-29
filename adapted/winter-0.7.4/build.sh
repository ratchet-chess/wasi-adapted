#!/bin/sh
# Builds Winter 0.7.4: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# The Makefile's old target, its build without -Ofast, compiled into the named file on x86-64 with SSE4.2, a fixed
# architecture whatever the compiler's default is. Its net is float math compiled into the engine; neither build
# contracts a multiply and an add into one rounding, so both compute the same evaluations.
src=$tree/src
sources="$src/general/*.cc $src/learning/*.cc $src/*.cc"
# types.h calls std::max without including <algorithm>, which libstdc++ includes through other headers and libc++
# does not, so both builds include it first. C++14 in place of the Makefile's C++11: board.cc reads a constexpr
# std::array in a constant expression, which libstdc++ allows in C++11 and libc++ only from C++14.
flags="-DNDEBUG -O3 -Wall -Wno-sign-compare -std=c++14 -ffp-contract=off -include algorithm -I$src -I$src/general
  -I$src/learning"
if [ "$kind" = native ]; then
  g++ $flags -DNO_BMI -march=x86-64 -msse4.2 $sources -lpthread -o "$out"
else
  # The stack is 8 MiB, the native search thread's.
  $CXX_WASI $flags -fno-exceptions -I"$HELPER" $sources "$HELPER_O" -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
