"""Static TTFs of the landing fonts (Tektur, Golos Text) for PowerPoint.

PowerPoint handles variable fonts poorly, so we cut Regular and Bold instances from the
Google Fonts sources and give them plain RIBBI names ("Tektur" + Bold, etc.).
Usage (from presentation/): uv run --no-project --with fonttools python scripts/fonts.py
"""

import urllib.request
from io import BytesIO
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

BASE = "https://raw.githubusercontent.com/google/fonts/main/ofl"
SOURCES: dict[str, tuple[str, dict[str, float]]] = {
    "Tektur": (f"{BASE}/tektur/Tektur%5Bwdth%2Cwght%5D.ttf", {"wdth": 100}),
    "Golos Text": (f"{BASE}/golostext/GolosText%5Bwght%5D.ttf", {}),
}
LICENSE = f"{BASE}/tektur/OFL.txt"
OUT = Path(__file__).resolve().parent.parent / "fonts"


def rename(font: TTFont, family: str, bold: bool) -> None:
    style = "Bold" if bold else "Regular"
    ps = f"{family.replace(' ', '')}-{style}"
    names = font["name"]
    for rec in list(names.names):
        if rec.nameID in (16, 17, 21, 22, 25) or rec.nameID >= 256:
            names.removeNames(nameID=rec.nameID)
    for name_id, text in ((1, family), (2, style), (3, ps), (4, f"{family} {style}"), (6, ps)):
        names.setName(text, name_id, 3, 1, 0x409)
        names.setName(text, name_id, 1, 0, 0)
    os2 = font["OS/2"]
    os2.usWeightClass = 700 if bold else 400
    # fsSelection: bit 0 italic, bit 5 bold, bit 6 regular.
    os2.fsSelection = (os2.fsSelection & ~0b1100001) | (1 << 5 if bold else 1 << 6)
    font["head"].macStyle = 1 if bold else 0


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for family, (url, axes) in SOURCES.items():
        data = urllib.request.urlopen(url).read()
        for bold in (False, True):
            font = TTFont(BytesIO(data))
            static = instantiateVariableFont(font, {**axes, "wght": 700 if bold else 400})
            rename(static, family, bold)
            path = OUT / f"{family.replace(' ', '')}-{'Bold' if bold else 'Regular'}.ttf"
            static.save(path)
            print(path.name)
    (OUT / "OFL.txt").write_bytes(urllib.request.urlopen(LICENSE).read())


if __name__ == "__main__":
    main()
