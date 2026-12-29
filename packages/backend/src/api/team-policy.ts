// Limited dashboard roles have an explicit allowlist. Never infer a grant from a tab.
const presets:Record<string,string> = {
    team_viewer:'r', team_contributor:'rw', team_editor:'rwp', team_analyst:'a',
};
export function teamGrants(role:unknown):string {
    if(typeof role!=='string'||!role.startsWith('team_'))return '';
    if(role in presets)return presets[role]!;
    const custom=/^team_custom_(r(wp?)?a?|a)$/.exec(role);
    return custom?.[1]??'';
}
export function limitedTeam(role:unknown):boolean {
    return typeof role==='string' && role.startsWith('team_');
}

export function teamAllows(role:unknown,method:string,path:string) {
    if(!limitedTeam(role))return true;
    const grants=teamGrants(role);
    if(!grants)return false;
    if(method==='GET') {
        if(['/api/auth/me','/api/auth/me/','/api/account/','/api/account/authenticator/','/api/team/access'].includes(path))return true;
        if(path==='/api/visitors/summary')return grants.includes('a');
        if(path==='/api/team/pages')return grants.includes('r');
        if(path==='/api/project/live-layout/'||path==='/api/project/live-layout/render/')return grants.includes('p');
        return grants.includes('w') && /^\/builder\/(edit\/[a-zA-Z0-9_-]+|client\.js|api\/registry)$/.test(path);
    }
    if(method!=='POST')return false;
    if(path==='/api/auth/logout'||path==='/api/account/password/'||path.startsWith('/api/account/authenticator/'))return true;
    if(/^\/api\/project\/live-layout\/(prepare|publish)\/$/.test(path))return grants.includes('p');
    return grants.includes('w') && (path==='/api/team/pages'||/^\/builder\/api\/(components|render|reRender|validate)$/.test(path));
}
