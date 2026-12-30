"""Assemble the public client from a strict allowlist. No desktop state or API."""
from pathlib import Path
import shutil
import sys

root = Path(__file__).resolve().parents[1]
ui = root / "harbor" / "ui"
dst = Path(sys.argv[1] if len(sys.argv) > 1 else "dist")
dst.mkdir(parents=True, exist_ok=True)
(dst / "fonts").mkdir(exist_ok=True)
for name in ("index.html", "explorer.js", "explorer.css", "sample.json", "mark.svg", "cloud.js", "cloud.css"):
    shutil.copyfile(root / "web" / name, dst / name)
for name in ("world.js", "world.css", "fonts/pressstart2p.ttf", "fonts/rajdhani.ttf",
             "fonts/pressstart2p-OFL.txt", "fonts/rajdhani-OFL.txt"):
    shutil.copyfile(ui / name, dst / name)
