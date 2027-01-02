import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';
import {request} from './transport';
import {Board} from './Board';
import {SupportCenter} from './Center';

const catalog=[
    ['helpdesk','Helpdesk for X','Give your project members a private helpdesk. Project managers handle tickets.'],
    ['feedback','Feedback & Roadmap for X','Review ideas, group duplicates and follow product decisions.'],
    ['knowledge','Knowledge Base for X','Publish reviewed guidance for your project members.'],
];
export function matchingKits(query:string){
    return catalog.filter(([,name,description])=>(name+' '+description+' template').toLowerCase().includes(query.trim().toLowerCase()));
}
export function Kits({admin,query}:{admin:boolean;query:string}){
    const [installed,show]=useState<string[]>(),[error,warn]=useState(''),[busy,wait]=useState(false);
    async function load(kit?:string){
        wait(true);warn('');
        try{show((await request<{installed:string[]}>(kit?'install':'modules',kit)).installed);}
        catch(e){warn((e as Error).message);}finally{wait(false);}
    }
    useEffect(()=>{void load()},[]);
    const items=matchingKits(query);
    return !items.length?null:<section aria-label="Project templates" className="space-y-3">
        {error&&<p role="alert">{error} <button onClick={()=>load()}>Refresh</button></p>}
        <div className="grid gap-4 md:grid-cols-3">{items.map(([id,name,description])=>
            <article key={id} className="flex flex-col items-start gap-3 rounded-lg border bg-card p-5">
                <h3 className="font-semibold">{name}</h3><p className="flex-1 text-sm text-muted-foreground">{description}</p>
                {installed?.includes(id)?<Link to={'/project-tools/'+id} className="underline">Installed · Open</Link>:
                admin&&<details><summary className="cursor-pointer">Review template</summary>
                    <p className="my-2 text-sm">Creates an empty tool in the selected project. No records are imported or published.</p>
                    <Button disabled={!installed||busy} onClick={()=>load(id)}>Install in this project</Button></details>}
            </article>)}</div>
    </section>;
}
export function ProjectTool({kit,admin}:{kit:string;admin:boolean}){
    if(kit==='helpdesk')return <SupportCenter kit={kit}/>;
    return <main className="space-y-4 p-5">
        <h1 className="text-xl font-semibold">{catalog.find(x=>x[0]===kit)?.[1]}</h1>
        <p>Shared only within this project.</p>
        <Board view={kit==='knowledge'?'help':'board'} kit={kit} staff={admin}/>
    </main>;
}
