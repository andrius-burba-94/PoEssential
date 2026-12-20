#!/usr/bin/env bash
# Linux: builds lua-utf8.so, the one native Lua module PoEssential brings for the installed Path
# of Building's LuaJIT (the Rusty Path of Building Flatpak's `luajit`, see src/main/pob/flatpak.ts).
# PoB needs require("lua-utf8"); on Windows that's PoB's own lua-utf8.dll.
#
#   npm run build:lua-utf8        ->  resources/lua-runtime/linux-x64/lua-utf8.so
#
# Sources are the commits PathOfBuilding-SimpleGraphic pins (its libs/luautf8 submodule, and its
# vcpkg LuaJIT port for the headers), checked against their SHA-256. The module is NOT linked to
# libluajit: it gets the lua_* functions from the `luajit` executable that loads it. For a build
# that runs on older distributions, run this in an old-glibc image (see docs/linux-port.md).
set -euo pipefail

LUAJIT_COMMIT=2460b3ff93a1c955de3d62cfc825de7d68dc272e
LUAJIT_SHA256=5c52d06876d86aa199f9b8cdc65f6f9ac086fdfa8a4489ebf8dc4516e194550b
LUAUTF8_COMMIT=d65ebfa4a00d6e582970ab729013bb2a629e74c9
LUAUTF8_SHA256=ce34bfb032a57448f77386ed43d082c3a215aad1b19f6bf4c1583f6a2fe856c3

overlay="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64) arch=arm64 ;;
  *) echo "Unsupported CPU: $(uname -m)" >&2; exit 1 ;;
esac
out="$overlay/resources/lua-runtime/linux-$arch"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

fetch() { # url sha256 dest-dir
  curl -fsSL --retry 3 -o "$work/src.tar.gz" "$1"
  echo "$2  $work/src.tar.gz" | sha256sum -c --quiet -
  mkdir -p "$3"
  tar xzf "$work/src.tar.gz" -C "$3" --strip-components=1
  rm "$work/src.tar.gz"
}

echo "» LuaJIT headers ($LUAJIT_COMMIT)"
fetch "https://github.com/LuaJIT/LuaJIT/archive/$LUAJIT_COMMIT.tar.gz" "$LUAJIT_SHA256" "$work/luajit"
echo "» luautf8 ($LUAUTF8_COMMIT)"
fetch "https://github.com/starwing/luautf8/archive/$LUAUTF8_COMMIT.tar.gz" "$LUAUTF8_SHA256" "$work/luautf8"

mkdir -p "$out"
${CC:-cc} -O2 -fPIC -shared -s -I"$work/luajit/src" "$work/luautf8/lutf8lib.c" -o "$out/lua-utf8.so"
cp "$work/luautf8/LICENSE" "$out/lua-utf8-LICENSE.txt"
(cd "$out" && sha256sum lua-utf8.so > lua-utf8.so.sha256)
echo "» $out/lua-utf8.so ($(cut -c1-16 "$out/lua-utf8.so.sha256")…)"
