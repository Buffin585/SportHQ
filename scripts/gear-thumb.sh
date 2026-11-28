#!/bin/zsh
# Gör en liten thumbnail av en bild på en sko/cykel och sparar den i public/gear/.
#
# Användning:
#   scripts/gear-thumb.sh "bilder-skor/Ocean 860 v15.jpeg" g31674536
#
# Det andra argumentet är utrustningens id från Strava (se data/gear.json).
# Bilden:
#   - görs 240 px bred (visas i halva storleken, skarpt på Retina-skärmar)
#   - räknas om till sRGB-färger så att den ser likadan ut i alla webbläsare
#   - rensas från all dold information, t.ex. GPS-position

set -e
src="$1"
id="$2"
if [[ -z "$src" || -z "$id" ]]; then
  echo "Användning: scripts/gear-thumb.sh <bild> <gear-id>"
  exit 1
fi

mkdir -p public/gear
out="public/gear/$id.jpg"

sips -m "/System/Library/ColorSync/Profiles/sRGB Profile.icc" \
     --resampleWidth 240 -s format jpeg -s formatOptions 75 \
     "$src" --out "$out" > /dev/null

# Ta bort metadata-block (EXIF/GPS m.m.) ur JPEG-filen
python3 -I - "$out" <<'EOF'
import sys
p = sys.argv[1]
d = open(p, "rb").read()
out = bytearray(b"\xff\xd8")
i = 2
while i < len(d):
    marker = d[i + 1]
    if marker == 0xDA:  # här börjar själva bilden
        out += d[i:]
        break
    length = int.from_bytes(d[i + 2:i + 4], "big")
    if not (0xE1 <= marker <= 0xEF):  # hoppa över metadata
        out += d[i:i + 2 + length]
    i += 2 + length
open(p, "wb").write(out)
EOF

echo "✅ $out ($(( $(stat -f%z "$out") / 1024 )) KB)"
