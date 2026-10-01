import sys, importlib.util, subprocess, pathlib, collections, tempfile
S=pathlib.Path(sys.argv[1]); ROOT=S/'mn'
tmp=pathlib.Path(tempfile.mkdtemp())
(tmp/'usage_rating_evidence.py').write_text(subprocess.run(['git','-C',str(ROOT),'show','a6f710d:usage_rating_evidence.py'],capture_output=True,text=True).stdout)
sys.path.insert(0,str(tmp))
def load(n,p):
    s=importlib.util.spec_from_file_location(n,p); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
old=load('old',S/'live-opt/usage-meter.py'); new=load('new',ROOT/'patches/meter-dial-normalise/usage-meter.py'); rt=load('rt',S/'admission-d51467d.py')
# pick the most used plan's rate card
comp=[l.rstrip('\n').split('\t') for l in open(S/'extract/companies.tsv')]
plans={l.split('\t')[0]:l.rstrip('\n').split('\t') for l in open(S/'extract/plans.tsv')}
pc=collections.Counter(c[1] for c in comp); pu=pc.most_common(1)[0][0]; p=plans[pu]
card=p[2]; plan={'uuid':pu,'plan_name':p[1],'outbound_ratecard_uuid':card,'call_countries':bytes.fromhex(p[3]).decode() if p[3] else None,'intl_pool_countries':bytes.fromhex(p[5]).decode() if len(p)>5 and p[5] else None}
rates=[]
for l in open(S/'extract/rates.tsv'):
    f=l.rstrip('\n').split('\t')
    if f[1]==card and f[6]=='A': rates.append({'dialprefix':f[2],'alpha2code':f[3],'type':f[4],'rate':f[5],'billingblock':f[7] or None,'progressiveblock':f[8] or None})
rates.sort(key=lambda r:-len(r['dialprefix']))
cases=["sip:+447700900123@carrier.example","tel:+447700900123","sip:447700900123@10.0.0.1","tel:+1-212-555-0100",
 "  +447700900123","\t00447700900123"," 919876543210","447700900123 ",
 "44a7700900123","ext9199876543210","91x9876543210","A919876543210","919876543210abc","0x919876543210",
 "00123456","0012345","001234567","00683400","0068340","006834001",
 "01114155550123","011441234567890","0114155550123","011919876543210","01191987654321",
 "+683400","+6834001","+12125550100","2125550100","+2125550100",
 "*#978123456#","#*1234567*#","*97","*72 2125550100","*67 2125550100","*67+12125550100","**2125550100","#31#2125550100",
 "2125550100;ext=1","2125550100,,123","919876543210#","\\919876543210","\uff19\uff11\uff19\uff18\uff17\uff16\uff15\uff14\uff13\uff12\uff11\uff10",
 "1001","12345678","+1 (212) 555-0100"]
print(f"plan {p[1]} (most common, {pc[pu]} companies), card rows {len(rates)}")
print(f"{'dial':36} {'old':>15} {'new':>15} {'router==new':>11}  old_class -> new_class")
for d in cases:
    o=old.normalise(d); n=new.carrier_number(d); g=rt.gate_number(d)
    row={'destination_number':d,'billsec':60,'forward_type':''}
    co=old.classify(row,{},plan,rates); cn=new.classify(row,{},plan,rates)
    print(f"{d!r:36} {str(o):>15} {str(n):>15} {str(g==n):>11}  {co['klass']}/{co['iso2']} -> {cn['klass']}/{cn['iso2']}{'   CHANGED' if (co['klass'],co['iso2'])!=(cn['klass'],cn['iso2']) else ''}")
