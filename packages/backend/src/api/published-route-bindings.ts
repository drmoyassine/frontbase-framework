type DetailRole = 'institution'|'program'|'article'|'editorial';
type Source = {
    staticPages: ReadonlyArray<{originalPath: string}>;
    templates: ReadonlyArray<{role: string}>;
    redirects: ReadonlyArray<{from:string;to:string}>;
};
export type PublishedRouteBindings = {
    version: 1;
    staticPaths: Array<[string,number]>;
    templateRoles: Array<[string,number]>;
    detailQueries: Array<[DetailRole,string]>;
    redirects: Array<[string,string]>;
};
const queryIds: Record<DetailRole,string> = {
    institution:'directory.institution.detail',program:'directory.program.detail',
    article:'directory.article.detail',editorial:'directory.page.detail',
};
export function compilePublishedRoutes(layout:Source):PublishedRouteBindings{
    return {
        version:1,
        staticPaths:layout.staticPages.map((page,index)=>[page.originalPath,index]),
        templateRoles:layout.templates.map((page,index)=>[page.role,index]),
        detailQueries:layout.templates.flatMap(page=>Object.hasOwn(queryIds,page.role)
            ?[[page.role as DetailRole,queryIds[page.role as DetailRole]]]:[]),
        redirects:layout.redirects.map(({from,to})=>[from,to]),
    };
}
const indexes=new WeakMap<PublishedRouteBindings,{staticPaths:Map<string,number>;templateRoles:Map<string,number>;redirects:Map<string,string>;detailQueries:PublishedRouteBindings['detailQueries']}>();
export function routeBindings(layout:Source&{routeBindings?:PublishedRouteBindings}){
    const plan=layout.routeBindings;
    if(!plan)return;
    let result=indexes.get(plan);
    if(!result){
        result={staticPaths:new Map(plan.staticPaths),templateRoles:new Map(plan.templateRoles),redirects:new Map(plan.redirects),detailQueries:plan.detailQueries};
        indexes.set(plan,result);
    }
    return result;
}
