# Regenerates docs/assets/codeql-shipped-targets.png.
# Needs Pillow (pip install pillow). Run from anywhere: python3 docs/flows/codeql-shipped-targets.py
import os
from PIL import Image, ImageDraw, ImageFont

W, H = 1500, 820
im = Image.new("RGB", (W, H), "#0f1420")
d = ImageDraw.Draw(im)


def font(names, size):
    for n in names:
        try:
            return ImageFont.truetype(n, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


REG = ["DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "Arial.ttf"]
BOLD = ["DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "Arial Bold.ttf"]
t = font(BOLD, 32)
h = font(BOLD, 21)
b = font(BOLD, 19)
s = font(REG, 17)
G = "#9fb0cc"

d.text((40, 22), "How it works: CodeQL scans what the pull request touches", font=t, fill="#ffffff")
d.text((40, 64), "One detect job classifies the diff with the same classifier ci.yaml uses "
                 "(.github/actions/detect-changes).", font=s, fill=G)
d.text((40, 88), "Each language below runs only when the diff touches it. No configuration "
                 "leaves the workflow.", font=s, fill=G)


def box(x, y, w, hh, title, lines, col):
    d.rounded_rectangle((x, y, x + w, y + hh), radius=16, fill="#18202f", outline=col, width=3)
    d.text((x + 18, y + 12), title, font=b, fill=col)
    for i, line in enumerate(lines):
        d.text((x + 18, y + 42 + i * 24), line, font=s, fill="#dbe4f5")


d.text((40, 128), "THE GATE:  diff -> classifier lane -> configuration", font=h, fill="#6ea8ff")
box(40, 164, 690, 300, "detect  (codeql.yml)", [
    "actions                <- workflows   (.github/**)",
    "javascript-typescript  <- javascript  (.ts .tsx .js .mjs .cjs .jsx)",
    "python                 <- python_prod (Python outside tests/)",
    "cpp                    <- cpp         (.c .cc .cpp .h .hpp ...)",
    "csharp                 <- csharp      (.cs)",
    "rust / rust-windows / rust-macos <- rust (.rs, Cargo.*)",
    "",
    "renames count under both names; a deleted file still",
    "counts; a new file counts by its extension",
], "#6ea8ff")

box(760, 164, 700, 300, "what runs per pull request", [
    "docs-only PR ............ 0 scans (detect only)",
    "js/ts PR ................ 1 scan  (javascript-typescript)",
    "python PR ............... 1 scan  (python)",
    "cpp or csharp PR ........ 1 scan  (that language)",
    "rust PR ................. 3 scans (rust, windows, macos)",
    "",
    "push to main, dispatch .. all 8",
    "   (no diff -> classifier fails open)",
], "#ffd36e")

d.text((40, 492), "FAIL OPEN:  an unknown answer is never read as \"touches nothing\"", font=h, fill="#ff8a8a")
box(40, 528, 690, 150, "when every scan runs", [
    "detect job failed or was cancelled",
    "classifier could not read the diff (compare API failed)",
    "file list reached GitHub's 300-file cap",
    "a canary run (it tests the setup, not the change)",
], "#ff8a8a")

box(760, 528, 700, 150, "what never changes", [
    "all 8 configurations stay in the workflow",
    "each keeps its category, query suite and severity",
    "a .github/ change fails open: every scan runs",
    "results still land in the Security tab",
], "#7ee0a1")

d.text((40, 700), "The scan body lives in codeql-scan.yml, called once per language; "
                  "codeql-canaries.yml calls it with canaries: true and scans all 8.", font=s, fill=G)
d.text((40, 726), "codeql-canaries.yml is triggered by the CodeQL paths themselves "
                  "(.github/codeql/**, codeql.yml, codeql-scan.yml), so a setup change is always canaried.", font=s, fill=G)

out = os.path.join(os.path.dirname(__file__), "..", "assets", "codeql-shipped-targets.png")
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
im.save(os.path.abspath(out))
print(os.path.abspath(out))
