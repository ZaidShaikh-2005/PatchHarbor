from pathlib import Path
import sys
import os
os.environ.setdefault("HARBOR_PROFILE","public")

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from harbor.winservice import run

run(Path(sys.argv[1]))
