"""Decide which read-only retrieval and model candidates to freeze without using test labels."""
from check import *
from trial import trial
def choose():
    results=load('router-tune.json')
    dev=load('valid.json')['tune']
    candidates=['center','half','diagonal','both','attenuate']
    def quality(k):
        sc=scores(dev,[r[0][0] for r in results[k]])
        return min(sc[:4]),sc[-1],sum(r['key'] in [p[0] for p in row[:2]] for row,r in zip(results[k],dev))
    print('MiniLM development',[(k,quality(k)) for k in candidates])
    return max(candidates,key=quality)
def decoder():
    bank=load('valid.json')['tune']
    candidates=['stock','u2','u4','un15','operator','balance']
    def quality(name):
        picks,timing=measurements(name+'-tune-matched.log',bank)
        sc=scores(bank,picks)
        return min(sc[:4]),sc[-1],sc[-2],-candidates.index(name)
    print('decoder tune',[(k,quality(k)) for k in candidates])
    return max(candidates,key=quality)
if __name__=='__main__':
    print(decoder(),choose())
