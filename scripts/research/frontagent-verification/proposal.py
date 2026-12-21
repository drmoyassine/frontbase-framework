# Sprint 3F. Independent model proposal, using original quantities only.
import json, sys, re, hashlib
from native import lab, model, pin, serve, sha, stream, chat

def prompt(query,version):
    assert version in ('v2','v3','v4')
    if version=='v4':
        return (query+'\nAfter multiplying the first two numbers, do we add or subtract the last number? '
                'Answer PLUS if adding, MINUS if subtracting, or OTHER if neither is valid.\nAnswer:')
    if version=='v3':
        return ('The draft needs verification. Independently classify the change AFTER counting equal groups. '
                'Use PLUS for additions, extra items or a fee. Use MINUS for removing, using, giving away or setting aside items. '
                'Use OTHER if units differ, a fact is missing or these operations do not fit.\n'
                'Problem: 4 bags with 3 pins each, and 2 more pins. Total?\nLabel: PLUS\n'
                'Problem: 6 packs with 8 stamps each. We gave away 3 stamps. How many remain?\nLabel: MINUS\n'
                'Problem: 5 packs of 8 cards plus 2 books. How many cards?\nLabel: OTHER\n'
                'Problem: '+query+'\nLabel:')
    return ('Read the word problem. A, B and C are the first, second and third quantities in order. '
            'Choose the operation on groups of equal size. PLUS means A times B plus C. '
            'MINUS means A times B minus C. OTHER means neither, missing or ambiguous. '
            'Choose one label only.\nProblem: '+query+'\nLabel:')

def proposal(req,query,version,left):
    grammar='root ::= "PLUS" | "MINUS" | "OTHER"'
    def request(route,body,consume):
        return req(route,dict(body,grammar=grammar),consume)
    return stream(request,prompt(query,version),12,0,-1,left/1000,False)

def compare(bank,v):
    assert sha(model)==pin
    jobs=json.loads((lab/(bank+'.json')).read_text())
    with (lab/(bank+'-proposal-'+v+'.jsonl')).open('x') as f, serve(model,4096) as (req,low):
        chat(req,'Say ready.',False,-1,8)
        for job in jobs:
            r=proposal(req,job['query'],v,25000)
            assert r['answer'] in ['PLUS','MINUS','OTHER']
            sig=hashlib.sha256(prompt(job['query'],v).encode()).hexdigest()
            print(job['id'],r['answer'],r['ms'],low[0],flush=True)
            f.write(json.dumps(dict(id=job['id'],signature=sig,low=low[0],**r))+'\n')
            f.flush()
if __name__=='__main__':compare(*sys.argv[1:])
