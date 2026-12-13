import {afterEach,expect,it,vi} from 'vitest';
import {projectRequest} from './cloudProject';

const config=vi.hoisted(()=>({cloud:true}));
vi.mock('./edition',()=>({isCloud:()=>config.cloud,BASE_PATH:'/admin'}));

afterEach(()=>{vi.unstubAllGlobals();config.cloud=true;});

it('sends the tab selection on all project surfaces while preserving existing headers',()=>{
    vi.stubGlobal('window',{location:new URL('https://app.example.test/admin')});
    vi.stubGlobal('sessionStorage',{getItem:()=> 'draft'});
    for (const path of ['storage/files','actions/drafts','edge-engines/','agent/settings','sync/datasources/','project/templates/status/','data/execute','themes/']) {
        const init=projectRequest('/api/'+path,{headers:{'Content-Type':'application/json'}});
        expect(new Headers(init?.headers).get('X-Project-Id')).toBe('draft');
        expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    }
    expect(new Headers(projectRequest('/builder/api/reRender')?.headers).get('X-Project-Id')).toBe('draft');
    const explicit=new Request('https://app.example.test/api/pages/',{headers:{'X-Project-Id':'default'}});
    expect(new Headers(projectRequest(explicit)?.headers).get('X-Project-Id')).toBe('default');
});

it('keeps project selection out of third-party requests, public forms, identity and self-hosted requests',()=>{
    vi.stubGlobal('window',{location:new URL('https://app.example.test/admin')});
    for (const path of ['https://other.example.test/api/storage/files','/api/auth/me','/api/tenants/me','/api/public/inquiries','/api/system/queue/receive','/static/assets/a']) {
        expect(projectRequest(path)).toBeUndefined();
    }
    config.cloud=false;
    expect(projectRequest('/api/agent/settings')).toBeUndefined();
});
