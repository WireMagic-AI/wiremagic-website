#!/usr/bin/env python3
"""Cut the hand font down to the characters the home page sets in it.

    python3 scripts/site/subset-hand-font.py <path to LXGWWenKaiLite-Regular.ttf>

Needs fontTools and brotli (`pip install fonttools brotli`); nothing else on the site does. The
full font is 13 MB and lives in the app repository. The home page uses it for the labels in its
drawings, for the inscription and the signature sample, and for Chinese and Japanese headings,
which have no italic and no glyphs in the serif. Run this again when `home.mjs` reports a
character the font does not hold.

Which characters those are is decided in one place, `handText` in `home.mjs`; this script asks it.
Writes `assets/fonts/LXGWWenKaiLite-subset.woff2` and `scripts/site/hand-font-chars.txt`, the list
`home.mjs` checks the copy against.
"""
import subprocess
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]


def wanted():
    chars = {chr(code) for code in range(0x20, 0x7F)}
    chars.update('→·…—–‘’“”«»，。、：；！？「」（）')
    asked = subprocess.run(['node', 'scripts/site/home.mjs', '--hand-chars'], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    chars.update(asked)
    chars.discard('\n')
    return chars


def main():
    source = Path(sys.argv[1])
    chars = wanted()
    font = TTFont(source)
    held = set(font.getBestCmap())
    missing = sorted(char for char in chars if ord(char) not in held)
    if missing:
        sys.exit(f'The font has no glyph for: {"".join(missing)}')
    options = subset.Options()
    options.flavor = 'woff2'
    options.layout_features = ['kern', 'liga', 'locl']
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    options.hinting = False
    options.desubroutinize = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=[ord(char) for char in chars])
    subsetter.subset(font)
    out = ROOT / 'assets' / 'fonts' / 'LXGWWenKaiLite-subset.woff2'
    font.flavor = 'woff2'
    font.save(out)
    listing = ''.join(sorted(chars))
    (ROOT / 'scripts' / 'site' / 'hand-font-chars.txt').write_text(listing + '\n', encoding='utf8')
    print(f'{out.relative_to(ROOT)}: {out.stat().st_size} bytes, {len(chars)} characters')


if __name__ == '__main__':
    main()
