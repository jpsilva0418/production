#!/usr/bin/env bash
# Sass by Kass — second media batch (Dec 2026): the "bridal best" selection from her Instagram.
#   bash scripts/media/import-bridal-best.sh <folder with photos/ and videos/>
# Photos -> src/assets/plates/<name>.jpg (EXIF stripped, ≤1400px long edge, q86).
# Videos -> public/media/<name>.{mp4,webm,jpg}, no audio. Three clips carry a caption burned into
# the lower part of the frame, so they are cropped to the upper 4:5 where the hair is.
# Not imported (already on the site): photo 05 (= bride-mother), photo 08 (= prosecco),
# video 04 (= reel-bride). Usage of each file is recorded in docs/MEDIA.md.
set -euo pipefail
UP="${1:?folder}"
HERE="$(cd "$(dirname "$0")/../.." && pwd)"
PL="$HERE/src/assets/plates"; MD="$HERE/public/media"

photo() { # photo <NN> <name>
  local src=""; for c in "$UP"/photos/$1-*.jpg; do src="$c"; break; done
  [ -f "$src" ] || { echo "missing photo $1" >&2; exit 1; }
  python3 -I - "$src" "$PL/$2.jpg" <<'PY'
import sys; from PIL import Image, ImageOps
im = ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGB')
im.thumbnail((1400, 1400), Image.LANCZOS)
im.save(sys.argv[2], 'JPEG', quality=86, optimize=True, progressive=True)
print(sys.argv[2].split('/')[-1], im.size)
PY
}
film() { # film <NN> <name> <ffmpeg crop+scale filter> <poster-seconds>
  local src=""; for c in "$UP"/videos/$1-*.mp4; do src="$c"; break; done
  [ -f "$src" ] || { echo "missing video $1" >&2; exit 1; }
  local vf="$3,fps=30,format=yuv420p"
  ffmpeg -v error -y -i "$src" -an -vf "$vf" -c:v libx264 -preset slow -crf 25 -profile:v high -level 4.0 -movflags +faststart "$MD/$2.mp4"
  ffmpeg -v error -y -i "$src" -an -vf "$vf" -c:v libvpx-vp9 -b:v 0 -crf 36 -row-mt 1 -deadline good -cpu-used 2 "$MD/$2.webm"
  ffmpeg -v error -y -ss "$4" -i "$MD/$2.mp4" -frames:v 1 -q:v 3 "$MD/$2.jpg"
  echo "$2: $(du -h "$MD/$2.mp4" | cut -f1) mp4, $(du -h "$MD/$2.webm" | cut -f1) webm"
}

photo 01 bw-updo           # black-and-white editorial, sculpted high updo (styled shoot, Dec 2026)
photo 02 gown-seated       # same shoot: seated in the gown, soft high updo with tendrils
photo 03 holiday-street    # same shoot: bride outside the hotel, holiday florals
photo 04 bouquet-bride     # blonde bride with bouquet, soft low updo
photo 06 blonde-bun        # blonde textured high bun, profile
photo 07 soft-waves-robe   # bride in her robe, soft waves, wedding morning
photo 09 veil-kiss         # bride and groom kiss, sleek low updo and long veil
photo 10 dark-updo         # dark textured twisted updo from behind

film 01 fitting-film "scale=720:960:flags=lanczos" 5.0                                   # 3:4, Kass finishing the updo at the gown shoot
film 02 reel-bun     "crop=720:900:0:60" 3.4                                             # 4:5, caption cropped away
film 03 reel-lowbun  "crop=616:770:30:0" 2.6                                             # 4:5, caption cropped away
film 05 reel-waves   "crop=720:900:0:0" 11.0                                             # 4:5, caption cropped away
echo done
