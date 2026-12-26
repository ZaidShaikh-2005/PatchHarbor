#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
command -v git >/dev/null
python3 -c 'import sys; sys.exit(sys.version_info < (3,11))'
python3 -m venv .venv
.venv/bin/python -m pip install --disable-pip-version-check -r requirements.txt
.venv/bin/python -m harbor doctor
