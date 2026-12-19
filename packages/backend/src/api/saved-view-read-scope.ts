import type {DbRunner} from '@frontbase/edge-infra';
import type {PublishedLiveQuery} from './publication-list-source.js';
import type {DatasourceRecord} from './sync-store.js';

// Only the renderer's private source Request and its nested API calls have
// this identity. Nothing in a header or request body can supply a scope.
interface Scope {
    db:DbRunner;
    owner:string;
    sourceId:string;
    source?:{ciphertext:string;record:DatasourceRecord};
    filters:Map<string,{raw:unknown;parsed:unknown[]|null}>;
    pending:Map<string,ReturnType<PublishedLiveQuery>>;
}
const scopes=new WeakMap<Request,Scope>();

export function beginViewReads(request:Request,db:DbRunner,owner:string,sourceId:string){
    if(request.method!=='GET'||request.headers.has('cookie')||request.headers.has('authorization'))return;
    scopes.set(request,{db,owner,sourceId,filters:new Map(),pending:new Map()});
}

export function viewReads(request:Request|undefined,db:DbRunner,owner:string,sourceId?:string){
    const scope=request&&scopes.get(request);
    if(scope&&scope.db===db&&scope.owner===owner&&(sourceId===undefined||scope.sourceId===sourceId))return scope;
}

export function forwardViewReads(parent:Request,nested:Request,owner:string,sourceId:string){
    const scope=scopes.get(parent);
    if(scope&&scope.owner===owner&&scope.sourceId===sourceId&&!nested.headers.has('cookie')&&!nested.headers.has('authorization')){
        scopes.set(nested,scope);
    }
}

export function pendingViewReads(request:Request){
    return scopes.get(request)?.pending;
}
