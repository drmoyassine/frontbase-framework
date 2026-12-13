import { BASE_PATH, isCloud } from './edition';

// A tab stays on its own project while another tab edits a different draft.
// Leave the previous picker key readable until the first explicit selection.
export const storedProject = () => sessionStorage.getItem('frontbase.project') ||
    localStorage.getItem('activeProjectId');
export const projectChoice = () => storedProject() || 'default';

export function openProject(id:string) {
    sessionStorage.setItem('frontbase.project',id);
    window.location.assign(BASE_PATH+'/dashboard');
}

export function projectRequest(input: RequestInfo|URL, init?:RequestInit) {
    if (!isCloud()) return init;
    const value=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    const url=new URL(value,window.location.href);
    if(url.origin!==window.location.origin || !/^\/(api|builder)\//.test(url.pathname) || /^\/api\/(auth|account|public|app-users|system|admin|tenants|billing|plans|projects)(\/|$)/.test(url.pathname)) return init;
    const headers=new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if(!headers.has('X-Project-Id')) headers.set('X-Project-Id',projectChoice());
    return {...init,headers};
}
