"""Offline synthetic contract oracle. No TrueForge, model, or banking integration."""
import json,re,sys,argparse
from datetime import date
from pathlib import Path
ROOT=Path(__file__).resolve().parent
class Stop(Exception): pass
def require(ok,reason='FORMAT'):
    if not ok: raise Stop(reason)
def unique(items):
    require(len(dict(items))==len(items))
    return dict(items)
def exact(x,keys):
    require(type(x)==dict and set(x)==set(keys.split()))
def when(x):
    require(type(x)==str and re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}',x))
    return date.fromisoformat(x)
def money(x,lo=0,hi=1000000):
    require(type(x)==int and lo<=x<=hi)
def token(x):
    require(type(x)==str and re.fullmatch('[A-Z0-9_-]{1,16}',x))
def solve(x):
    exact(x,'invoice cutoff rate part claims proofs credited paid bank_net')
    token(x['invoice']);cutoff=when(x['cutoff'])
    money(x['rate'],1,30);require(type(x['part'])==bool)
    if x['bank_net'] is not None:money(x['bank_net'],0,25000000)
    for key in ['paid','credited']:
        if x[key]!=None:money(x[key],0,7500000)
    for key in ['claims','proofs']:
        require(type(x[key])==list and int(key=='claims')<=len(x[key])<=25)
    for q in x['claims']:
        exact(q,'id ref amount note');token(q['id']);token(q['ref']);money(q['amount'],1)
        require(type(q['note'])==str and len(q['note'])<=200)
    for p in x['proofs']:
        exact(p,'ref assigned received settled reversed pending')
        token(p['ref'])
        for k in ['assigned','received']:
            if p[k]!=None:when(p[k])
        for k in ['settled','reversed','pending']:money(p[k])
    for a,k in [('claims','id'),('proofs','ref')]:
        require(len({row[k] for row in x[a]})==len(x[a]),'KEYS')
    index={p['ref']:p for p in x['proofs']}
    groups={}
    for q in x['claims']:groups.setdefault(q['ref'],[]).append(q)
    require(all(len({q['amount'] for q in g})==1 for g in groups.values()),'DUP_CONFLICT')
    require(x['paid']!=None and x['credited']!=None,'HISTORY')
    fee=lambda a:(a*x['rate']+50)//100
    gross=sum(fee(q['amount']) for q in x['claims'])
    rows={};earned=0
    for ref,g in sorted(groups.items()):
        p=index.get(ref);amount=g[0]['amount']
        require(p and p['assigned'] and p['received'],'PROOF')
        require(p['settled']+p['pending']==amount and p['reversed']<=p['settled'],'CONFLICT')
        net=p['settled']-p['reversed']
        reason=('EARLY' if when(p['received'])<when(p['assigned']) else
                'LATE' if when(p['received'])>cutoff else
                'PENDING' if not p['settled'] else
                'REVERSED' if not net else
                'PARTIAL' if net<amount else 'FULL')
        eligible=net if reason in ['PARTIAL','FULL'] else 0
        earned+=fee(eligible)
        rows[ref]=[reason,eligible,fee(eligible),len(g)-1]
    require(x['bank_net'] is not None,'BANK_UNKNOWN')
    require(sum(index[r]['settled']-index[r]['reversed'] for r in groups)==x['bank_net'],'BANK_GAP')
    require(x['credited']<=gross,'CREDIT')
    net_bill=gross-x['credited']
    require(x['paid']<=min(earned,net_bill),'PAID')
    due=min(earned,net_bill)-x['paid']
    dispute=max(0,net_bill-earned)
    action='HOLD' if dispute and due and not x['part'] else 'REVIEW' if due else 'NO_PAY'
    return dict(rows=rows,gross=gross,earned=earned,net_bill=net_bill,due=due,dispute=dispute,action=action)
def evaluate(path):
    try:
        raw=path.read_bytes();require(len(raw)<=32768)
        return solve(json.loads(raw.decode('utf-8-sig'),object_pairs_hook=unique))
    except Stop as e:return {'stop':str(e)}
    except (ValueError,RecursionError):return {'stop':'FORMAT'}
def run():
    parser=argparse.ArgumentParser()
    parser.add_argument('--case',type=Path)
    parser.add_argument('--actual',type=Path)
    a=parser.parse_args()
    if a.case:print(json.dumps(evaluate(a.case),indent=2));return
    gold=json.loads((ROOT/'expected.json').read_text())
    hits=0
    for n,w in gold.items():
        try:
            got=json.loads((a.actual/n).read_text(encoding='utf-8-sig'),object_pairs_hook=unique) if a.actual else evaluate(ROOT/'cases'/n)
            if json.dumps(got,sort_keys=True)==json.dumps(w,sort_keys=True):hits+=1
            else:print(n,'wanted',w,'got',got)
        except Exception as e:print(n,e)
    print('Captured projections' if a.actual else 'Offline reference',hits,'/',len(gold))
    sys.exit(int(hits!=len(gold)))
if __name__=='__main__':run()
