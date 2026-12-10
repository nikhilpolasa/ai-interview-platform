"""Offline, append-only review ledger. Reviewer identity/attestation needs operational oversight."""
import argparse
from datetime import datetime,timezone
import hashlib
import json
import os
from pathlib import Path

def digest(value):return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def read_ledger(path):
    entries=[];previous='0'*64
    if not path.exists():return entries
    for line in path.read_text(encoding='utf-8').splitlines():
        e=json.loads(line);body={k:v for k,v in e.items() if k!='entry_hash'}
        if e.get('previous_hash')!=previous or digest(body)!=e.get('entry_hash'):raise ValueError('Review ledger integrity failed')
        entries.append(e);previous=e['entry_hash']
    return entries

def record(path,case,reviewer,scores,rationale,errors,adjudicate=False,attest=False,prediction_hash=None):
    if not attest or not reviewer.strip() or len(reviewer)>100 or len(rationale.strip())<20 or len(rationale)>2000:raise ValueError('Explicit human attestation, reviewer ID and substantive rationale are required')
    if prediction_hash is not None and (len(prediction_hash)!=64 or any(c not in '0123456789abcdef' for c in prediction_hash)):raise ValueError('Invalid prediction hash')
    if not isinstance(errors,list) or len(errors)>20 or any(not isinstance(e,str) or not 1<=len(e)<=500 for e in errors):raise ValueError('Invalid grounding review')
    bounds={'technical_accuracy':4,'completeness':3,'reasoning':2,'clarity':1}
    if set(scores)!=set(bounds) or any(type(scores[k]) is not int or not 0<=scores[k]<=v for k,v in bounds.items()):raise ValueError('Invalid rubric scores')
    path=path.resolve();path.parent.mkdir(parents=True,exist_ok=True);lock=path.with_suffix(path.suffix+'.lock')
    fd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    try:
        entries=read_ledger(path);related=[e for e in entries if e['case_id']==case['id'] and e['case_hash']==digest(case) and e.get('prediction_hash')==prediction_hash]
        if any(e['reviewer_id']==reviewer for e in related):raise ValueError('A reviewer cannot vote twice or adjudicate their own review')
        voters=[e for e in related if e['role']=='REVIEWER']
        if adjudicate and (len(voters)<2 or voters[-1]['scores']==voters[-2]['scores'] and voters[-1]['grounding_errors']==voters[-2]['grounding_errors']):raise ValueError('Adjudication requires two independent disagreeing reviews')
        if not adjudicate and len(voters)>=2:raise ValueError('Use independent adjudication to resolve disagreement')
        e={'case_id':case['id'],'case_hash':digest(case),'prediction_hash':prediction_hash,'reviewer_id':reviewer,'role':'ADJUDICATOR' if adjudicate else 'REVIEWER','scores':scores,'grounding_errors':errors,'rationale':rationale,'attestation':'HUMAN_REVIEW','created_at':datetime.now(timezone.utc).isoformat(),'previous_hash':entries[-1]['entry_hash'] if entries else '0'*64}
        e['entry_hash']=digest(e)
        with path.open('a',encoding='utf-8') as output:output.write(json.dumps(e,sort_keys=True)+'\n');output.flush();os.fsync(output.fileno())
        return e
    finally:
        os.close(fd);lock.unlink()

def resolved(entries,case,prediction_hash=None):
    rows=[e for e in entries if e['case_id']==case['id'] and e['case_hash']==digest(case) and e.get('prediction_hash')==prediction_hash]
    adjudicated=[e for e in rows if e['role']=='ADJUDICATOR']
    if adjudicated:return adjudicated[-1]
    votes=[e for e in rows if e['role']=='REVIEWER']
    return votes[-1] if len(votes)==2 and votes[0]['scores']==votes[1]['scores'] and votes[0]['grounding_errors']==votes[1]['grounding_errors'] else None

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--cases',default=str(Path(__file__).with_name('cases-v1.json')));p.add_argument('--ledger',required=True);p.add_argument('--case',required=True);p.add_argument('--reviewer',required=True);p.add_argument('--scores',required=True,help='JSON dimension-to-integer object');p.add_argument('--rationale',required=True);p.add_argument('--grounding-error',action='append',default=[]);p.add_argument('--adjudicate',action='store_true');p.add_argument('--prediction-hash');p.add_argument('--attest-human',action='store_true');a=p.parse_args();case=next(c for c in json.loads(Path(a.cases).read_text())['cases'] if c['id']==a.case);e=record(Path(a.ledger),case,a.reviewer,json.loads(a.scores),a.rationale,a.grounding_error,a.adjudicate,a.attest_human,a.prediction_hash);print(json.dumps({'case_id':e['case_id'],'entry_hash':e['entry_hash'],'role':e['role']}))
