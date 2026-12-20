"""No gradient updates. Test a rank <= 12 projection from historical operation
examples. Insert a fixed residual projection into a disposable ONNX graph and
verify the pooled-vector shortcut. No change to the application encoder."""
from routing2 import *
from check import blind,digest
def projection(names,x):
    # Span of centered class centroids. No answer key in inference data.
    a=unit(x)
    c=np.stack([a[np.equal(names,n)].mean(0) for n in NAMES])
    u,s,v=np.linalg.svd(c-c.mean(0),full_matrices=False)
    basis=v[:12].copy()
    return basis.T@basis
def apply(matrix):
    g=onnx.load_from_string(model)
    output=g.graph.output[0].name
    assert output=='last_hidden_state' and g.graph.node[-1].output[0]==output
    g.graph.node[-1].output[0]='original_last_hidden'
    g.graph.initializer.append(nh.from_array(matrix.astype('f'),'operation_projection'))
    g.graph.node.append(onnx.helper.make_node('MatMul',['original_last_hidden','operation_projection'],[output]))
    onnx.checker.check_model(g)
    return g.SerializeToString()
def corpus():
    support=sum((data[k] for k in ['probe','exam','confirm','contrasts']),[])
    return [k for k,v in desc]+[r['key'] for r in support],[v for k,v in desc]+[r['norm'] for r in support]
def variants():
    dev=data['tune']
    names,prototype=corpus();m=len(names)
    assert len(set(r['norm'] for r in dev)&set(prototype))==0
    text=prototype+[r['norm'] for r in dev]
    z,ms=run(model,text);x=z[:,0]
    proj=projection(names,x[:m])
    # Verify the real ONNX graph, including token-level projection before mean pooling.
    table={};totals=[]
    for mag in [.5,1,2,4]:
        w=np.eye(384,dtype='f')+mag*proj
        blob=apply(w)
        x2,_=run(blob,text)
        assert np.allclose(x2[:,0],x@w,atol=.00005)
        y=unit(x2[:,0]);sim=y[m:]@y[:m].T
        for k in [1,3,5]:
            rows=neighbors(sim,names,dev,k)
            label=f'proj-{mag}-{k}'
            report(label,rows,dev)
            table[label]=rows
    Path('routing3-tune.json').write_text(json.dumps(table))
    np.save('directions.npy',proj)
    for modelname in ['stock','balance']:
        print(modelname,assess(dev,table,trial(modelname,'tune','matched'))[:4])
def rank_projection(records,mag,k):
    names,prototype=corpus()
    w=np.eye(384,dtype='f')+mag*np.load('directions.npy')
    blob=apply(w)
    z,ms=run(blob,prototype+[r['norm'] for r in records])
    y=unit(z[:,0]);m=len(names)
    return neighbors(y[m:]@y[:m].T,names,records,k),ms[m:]
if __name__=='__main__':variants()
