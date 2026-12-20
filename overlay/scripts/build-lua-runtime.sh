#!/usr/bin/env bash
# Linux: builds the Lua runtime PoEssential brings to run Path of Building's code. On Windows,
# PoB's own lua51.dll and lua-utf8.dll do this; on Linux PoEssential ships its own:
#
#   npm run build:lua-runtime   ->  resources/lua-runtime/linux-x64/
#     libluajit-5.1.so.2   LuaJIT at the commit Path of Building's Windows release uses, for
#                          PoEssential's own copy of PoB (src/main/pob/luaHost.ts, loaded with
#                          global symbols)
#     lua-utf8.so          PoB's require("lua-utf8"). Not linked to libluajit: it takes the lua_*
#                          functions from whatever LuaJIT loads it, ours or the Path of Building
#                          Flatpak's `luajit` (src/main/pob/flatpak.ts)
#
# Sources are the commits PathOfBuilding-SimpleGraphic pins (its vcpkg LuaJIT port and its
# libs/luautf8 submodule), checked against their SHA-256. When PoB moves to a newer LuaJIT, update
# LUAJIT_COMMIT and LUAJIT_SHA256 (the PoB engine check on Linux fails until then).
#
# Built on a new distribution, LuaJIT needs that distribution's glibc. Releases build it in an
# old-glibc container (AlmaLinux 8, glibc 2.28; see .github/workflows/release.yml) so the
# AppImage keeps running on older distributions.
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

echo "» LuaJIT ($LUAJIT_COMMIT)"
fetch "https://github.com/LuaJIT/LuaJIT/archive/$LUAJIT_COMMIT.tar.gz" "$LUAJIT_SHA256" "$work/luajit"
make -s -C "$work/luajit/src" -j"$(nproc)" BUILDMODE=dynamic CC="${CC:-cc}" libluajit.so >/dev/null

echo "» luautf8 ($LUAUTF8_COMMIT)"
fetch "https://github.com/starwing/luautf8/archive/$LUAUTF8_COMMIT.tar.gz" "$LUAUTF8_SHA256" "$work/luautf8"

mkdir -p "$out"
rm -f "$out/libluajit-5.1.so.2" "$out/lua-utf8.so"
cp "$work/luajit/src/libluajit.so" "$out/libluajit-5.1.so.2"
strip --strip-unneeded "$out/libluajit-5.1.so.2"
${CC:-cc} -O2 -fPIC -shared -s -I"$work/luajit/src" "$work/luautf8/lutf8lib.c" -o "$out/lua-utf8.so"
cp "$work/luautf8/LICENSE" "$out/lua-utf8-LICENSE.txt"
cp "$work/luajit/COPYRIGHT" "$out/luajit-COPYRIGHT.txt"
(cd "$out" && sha256sum libluajit-5.1.so.2 lua-utf8.so > SHA256SUMS && rm -f lua-utf8.so.sha256)
glibc() { objdump -T "$1" 2>/dev/null | grep -o 'GLIBC_[0-9.]*' | sort -Vu | tail -1; }
echo "» $out: libluajit-5.1.so.2 (needs $(glibc "$out/libluajit-5.1.so.2")), lua-utf8.so (needs $(glibc "$out/lua-utf8.so"))"
