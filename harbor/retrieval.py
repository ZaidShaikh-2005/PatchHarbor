"""Optional loopback embedding search over locally selected notes."""
import math
from .models import exchange, comfortable, hardware
from .policy import clean, require

def semantic(db,query,repo='',transport=exchange):
    s=db.settings()
    require(s['allow_inference'] and s['semantic'],'Local embeddings are disabled')
    require(comfortable(s,hardware(db.root)),'Resource limit reached')
    rows=db.recall('',repo,limit=48)
    if not rows:
        return []
    prompts=clean([query[:400]]+[r['text'][:600] for r in rows])
    answer=transport('http://127.0.0.1:11434/api/embed','POST',
                     {'model':s['embedding'],'input':prompts,'keep_alive':'0s'},timeout=45,limit=5_000_000)
    vectors=answer['embeddings']
    require(len(vectors)==len(prompts) and 0<len(vectors[0])<=8192,'Unexpected embedding size')
    def unit(x):
        require(len(x)==len(vectors[0]) and all(math.isfinite(v) for v in x),'Corrupt vector')
        norm=math.sqrt(sum(v*v for v in x)) or 1
        return [v/norm for v in x]
    q=unit(vectors[0])
    ranked=[]
    for v,r in zip(vectors[1:],rows):
        ranked.append(r|{'similarity':round(sum(a*b for a,b in zip(unit(v),q)),4)})
    return sorted(ranked,key=lambda r:-r['similarity'])
