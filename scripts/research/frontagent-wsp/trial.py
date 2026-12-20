from score import *
def trial(name,test='probe',mode='controlled'):
    bank=json.load(open('data.json'))[test] if test!='hold' else json.load(open('hold.json'))
    lines=Path(f'{name}-{test}-{mode}.log').read_text(encoding='utf-8-sig').splitlines()
    assert sum(l.startswith('Done ') for l in lines)==1 and lines[-1].startswith('Minimum')
    rows=[json.loads(l[6:]) for l in lines if l.startswith('Trial ')]
    assert len(rows)==len(bank) and all(r['i']==i and r['source']==bank[i]['source'] and r['low']>=2304 for i,r in enumerate(rows))
    pred=[r['pick'] for r in rows]
    print(name,test,mode,scores(bank,pred),'invalid',pred.count('invalid'),'abstain',pred.count('unknown'),'cap',sum(r['cap'] for r in rows),'median',st.median(r['elapsed'] for r in rows))
    return pred
if __name__=='__main__':
 for x in sys.argv[1:]:trial(*x.split(':'))
