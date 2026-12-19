#!/usr/bin/env bash
# Checks the Unity AR app's C# WITHOUT Unity (needs the Mono compiler `mcs`, e.g. `apt install mono-mcs`):
#   1. the Unity-free helpers (WordText, WordMessage) are compiled and their tests run for real;
#   2. every script, the editor menu too, is compiled against unity/tests/UnityStubs.cs, a small stand-in for the parts
#      of the Unity API it uses. That catches syntax and type mistakes only: open the project in Unity to know it works.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
src="$here/unity/SignScribeAR/Assets/SignScribe"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
if ! command -v mcs >/dev/null; then
  echo "SKIP: mcs (Mono C# compiler) is not installed"; exit 0
fi
echo "== 1. helpers + tests"
mcs -nologo -langversion:Latest -out:"$out/tests.exe" \
  "$src/Scripts/WordText.cs" "$src/Scripts/WordMessage.cs" "$here/unity/tests/WordTextTests.cs"
(cd "$here" && mono "$out/tests.exe")
echo "== 2. all scripts against the Unity stand-in (compile only)"
mcs -nologo -langversion:Latest -target:library -warnaserror+ -nowarn:618 -out:"$out/all.dll" \
  "$here/unity/tests/UnityStubs.cs" "$src"/Scripts/*.cs "$src"/Editor/*.cs
echo "compiled: $(ls "$src"/Scripts/*.cs "$src"/Editor/*.cs | wc -l) files"
