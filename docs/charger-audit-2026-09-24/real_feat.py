import sys, importlib.util, subprocess, pathlib, collections, tempfile, re
S=pathlib.Path(sys.argv[1]); ROOT=S/'mn'
tmp=pathlib.Path(tempfile.mkdtemp())
(tmp/'usage_rating_evidence.py').write_text(subprocess.run(['git','-C',str(ROOT),'show','a6f710d:usage_rating_evidence.py'],capture_output=True,text=True).stdout)
sys.path.insert(0,str(tmp))
def load(n,p):
    s=importlib.util.spec_from_file_location(n,p); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
old=load('old',S/'live-opt/usage-meter.py'); new=load('new',ROOT/'patches/meter-dial-normalise/usage-meter.py')
def mask(d):
    out,seen=[],0
    for ch in d:
        if ch.isdecimal():
            seen+=1; out.append(ch if seen<=3 else 'N')
        else: out.append(ch)
    return ''.join(out)
shape=collections.defaultdict(lambda:[0,0,set(),None])
for l in open(S/'extract-all/ch.tsv'):
    db,cid,hx,fwd,bs,st=l.rstrip('\n').split('\t')
    d=bytes.fromhex(hx).decode('utf8','replace') if hx else ''
    if not re.search(r'[*#,;\\/]',d) and old.normalise(d)==new.carrier_number(d): continue
    k=(mask(d), str(old.normalise(d) is not None), str(new.carrier_number(d) is not None))
    e=shape[k]; e[0]+=1; e[1]+= int(bs or 0)>0; e[2].add(db); e[3]=st[:10] if (e[3] is None or st[:10]>e[3]) else e[3]
print("masked dial | old reads number | new reads number | rows | answered | tenants | latest")
for k,e in sorted(shape.items(), key=lambda kv:-kv[1][0]):
    print(f"{k[0]!r:34} {k[1]:5} {k[2]:5} {e[0]:5} {e[1]:5} {len(e[2]):3} {e[3]}")
