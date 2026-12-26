"""Explicit local setup. No code is downloaded by jobs or model replies."""
from pathlib import Path
import hashlib
import json
import os
import platform
import shutil
import tempfile
import tarfile
import urllib.request
import zipfile
from .policy import require

MODEL='qwen2.5-coder:1.5b'
WEIGHTS=('https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/f86cb2c1fa58255f8052cc32aeede1b7482d4361/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf','cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046',1117320768)
RELEASE='https://github.com/ggml-org/llama.cpp/releases/download/b13718/llama-b13718-bin-'
ASSETS={'Windows':('win-cpu-x64.zip','ca89c205048e38ec40f2408b8b9d1b5092db20c12e1ad4c71596c2c6f96a5c78',27791604),
        'Linux':('ubuntu-x64.tar.gz','0aeb71e7a2227da4e52ce64b9af50a5eb7d232730f846cd3d586392cbd50e0ff',24831735)}

def sha(file):
    with file.open('rb') as fp:
        return hashlib.file_digest(fp,'sha256').hexdigest()

def safe_download(url,path,expected,size,local=None):
    if path.is_file() and not path.is_symlink() and path.stat().st_size==size and sha(path)==expected:
        return
    require(not path.exists(),'Move an incompatible asset out of the runtime directory first')
    with tempfile.TemporaryDirectory(dir=path.parent) as folder:
        temp=Path(folder)/'asset'
        with (Path(local).open('rb') if local else urllib.request.urlopen(url,timeout=120)) as src,temp.open('wb') as out:
            while block:=src.read(1024*1024):
                out.write(block)
                require(out.tell()<=size,'Unexpected asset size')
        require(temp.stat().st_size==size and sha(temp)==expected,'Runtime download verification failed')
        temp.rename(path)

def runtime_paths(root):
    directory=root/'runtime'
    exe='llama-server.exe' if os.name=='nt' else 'llama-server'
    return dict(exe=directory/'bin'/exe,model=directory/'coder.gguf',manifest=directory/'files.json')

def validated_assets(root):
    paths=runtime_paths(root)
    directory=paths['exe'].parent
    if not paths['manifest'].is_file() or not paths['exe'].is_file() or not paths['model'].is_file():
        return False
    files=json.loads(paths['manifest'].read_text())
    return (not paths['model'].is_symlink() and sha(paths['model'])==WEIGHTS[1] and
            files=={p.name:sha(p) for p in directory.iterdir() if p.is_file() and not p.is_symlink()}
            and all(p.is_file() and not p.is_symlink() for p in directory.iterdir()))

def provision(db,local_archive=None,local_weights=None):
    require(platform.system() in ASSETS and platform.machine().lower() in ('amd64','x86_64'),'Managed inference needs x64 Windows or Linux')
    paths=runtime_paths(db.root)
    folder=paths['manifest'].parent
    folder.mkdir(exist_ok=True,mode=0o700)
    if not validated_assets(db.root):
        require(shutil.disk_usage(folder).free>1600000000,'Need 1.6 GB free')
        asset,expected,size=ASSETS[platform.system()]
        archive=folder/asset
        safe_download(RELEASE+asset,archive,expected,size,local_archive)
        safe_download(WEIGHTS[0],paths['model'],WEIGHTS[1],WEIGHTS[2],local_weights)
        bins=folder/'bin'
        require(not bins.exists(),'Existing runtime failed verification. Move it to a safe location and retry.')
        with tempfile.TemporaryDirectory(dir=folder) as staging:
            directory=Path(staging)/'bin'
            directory.mkdir()
            if os.name=='nt':
                with zipfile.ZipFile(archive) as z:
                    for name in z.namelist():
                        base=Path(name).name
                        if base.lower().endswith('.dll') or base.lower()=='llama-server.exe':
                            with (directory/base).open('xb') as dst,z.open(name) as src:
                                shutil.copyfileobj(src,dst)
            else:
                with tarfile.open(archive,'r:gz') as z:
                    for member in z.getmembers():
                        base=Path(member.name).name
                        if (member.isfile() or member.issym()) and (base=='llama-server' or '.so' in base):
                            with (directory/base).open('xb') as dst,z.extractfile(member) as src:
                                shutil.copyfileobj(src,dst)
                            (directory/base).chmod(0o700)
            require((directory/paths['exe'].name).is_file(),'Missing llama-server executable')
            directory.rename(bins)
        paths['manifest'].write_text(json.dumps({p.name:sha(p) for p in bins.iterdir()}))
    require(validated_assets(db.root),'Runtime failed integrity check')
    db.put('managed_model',{'model':MODEL})
    db.configure({'allow_inference':True,'large':MODEL,'small':MODEL,'provider':'llama.cpp','context':4096,'max_tokens':1000})
