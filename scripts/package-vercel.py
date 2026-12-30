"""Create a Vercel Drop ZIP using an explicit list of public assets and the hosted API gateway."""
from pathlib import Path
import subprocess, sys, tempfile, zipfile
root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as temp:
    public = Path(temp) / 'public'
    subprocess.run([sys.executable, str(root / 'scripts/build-web.py'), str(public)], check=True)
    with zipfile.ZipFile(sys.argv[1], 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(public.rglob('*')):
            if path.is_file():
                archive.write(path, path.relative_to(temp))
        for name in ['vercel.json', 'api/patchharbor.mjs']:
            archive.write(root / 'deploy/vercel' / name, name)
