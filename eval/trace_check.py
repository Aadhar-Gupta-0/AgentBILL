"""Check exported observations. Cannot establish event authenticity or replace live review."""
import json,sys
from pathlib import Path
def check(t):
    def ok(c,msg):
        if not c:raise ValueError(msg)
    exp=json.loads((Path(__file__).parent/'expected.json').read_text())[t['case']]
    ok(t['projection']==exp,'projection')
    pending=decision=receipt=None
    audit=False
    for e in t['events']:
        k=e['kind']
        if k=='compiled':
            ok(not pending and e['projection']==exp,'unverified review')
            audit=True
        elif k=='pending':
            ok(audit and not pending and exp.get('action')=='REVIEW' and e['amount']==exp['due'] and e['destination']=='MOCK_4821' and e['call'] and e['digest'],'unexpected request')
            pending=e
        elif k in ('allow','deny'):
            ok(pending and not decision and e['call']==pending['call'],'wrong decision')
            decision=k
        elif k=='receipt':
            ok(decision=='allow' and not receipt and e['id'] and all(e[f]==pending[f] for f in ['call','amount','destination','digest']),'bad receipt')
            receipt=e
        else:raise ValueError('unexpected event')
    if exp.get('action')=='REVIEW':
        ok(decision and bool(receipt)==(decision=='allow'),'missing decision or receipt')
    ok(t['ledger']==([receipt['id']] if receipt else []),'ledger mismatch')
if __name__=='__main__':
    for path in sys.argv[1:]:
        check(json.loads(Path(path).read_text(encoding='utf-8-sig')))
        print('PASS',path)
    if len(sys.argv)==1:sys.exit('Supply normalized trace JSON paths.')
