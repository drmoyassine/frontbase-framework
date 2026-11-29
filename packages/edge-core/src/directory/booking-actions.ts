import type { PageComponent, PageLayoutData } from '../ssr/types.js';

type DetailRole = 'institution' | 'program';
interface Destinations { application?: string; consultation?: string; report?: string }
const choices = [
    { key:'inquiry', label:'Inquiry', action:'Submit Inquiry', icon:'MessageSquare' },
    { key:'application', label:'Application', action:'Start Application', icon:'ClipboardCheck' },
    { key:'consultation', label:'Consultation', action:'Book Consultation', icon:'Calendar' },
];
function choose(role: DetailRole, key: string, scroll: boolean) {
    return { trigger:'onClick', actionType:'setVariable', workflowId:null, parameterMappings:{},
        config:{variableScope:'local', variableName: role + 'ContactTab', variableValue:key,
            ...(scroll ? {sectionId:'#bfx-' + role + '-contact-tabs'} : {})} };
}

/** Ordinary Builder links and buttons. Destinations are supplied by the site. */
export function bookingActionsRow(role: DetailRole, urls: Destinations = {}): PageComponent {
    const id = 'bfx-' + role + '-actions';
    const styles = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
        width: 'auto', minHeight: '44px', boxSizing: 'border-box', padding: '8px 16px', borderRadius: '999px',
        border: '1px solid #cbd5e1', color: 'inherit', backgroundColor: 'transparent', fontWeight: '500', fontSize: '1rem' };
    const link = (key: string, text: string, icon: string, href = ''): PageComponent => ({
        id: id + '-' + key, type: 'Link', styles: { ...styles },
        props: { _layerName: text, text, icon, href, underline: false, hideWithoutHref: true },
    });
    const button = (key: string, text: string, icon: string, actionType: string): PageComponent => ({
        id: id + '-' + key, type: 'Button', styles: { ...styles },
        props: { _layerName: text, text, buttonIcon: icon, variant: 'outline', actionBindings: [
            { id: id + '-' + key + '-click', trigger: 'onClick', actionType, config: {}, workflowId: null, parameterMappings: {} },
        ] },
    });
    return { id, type: 'Container', props: { _layerName: 'Actions row' },
        styles: { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: '10px' },
        children: [
            ...choices.map(c => {
                const item = button(c.key,c.action,c.icon,'setVariable');
                item.props!.actionBindings = [{id:item.id+'-click', ...choose(role,c.key,true)}];
                return item;
            }),
            button('share', 'Share', 'Share2', 'sharePage'),
            button('bookmark', 'Bookmark', 'Heart', 'bookmarkPage'),
            link('report', 'Report', 'AlertCircle', urls.report),
        ] };
}

export function bookingContactTabs(role: DetailRole, form: PageComponent, urls: Destinations = {}): PageComponent {
    const id = 'bfx-' + role + '-contact-tabs';
    const headers: PageComponent = {id:id+'-list', type:'Container', props:{_layerName:'Tab labels', tabList:true},
        styles:{display:'flex', flexWrap:'wrap', gap:'4px'}, children:choices.map(c => ({
            id:id+'-tab-'+c.key, type:'Button', styles:{flex:'1 1 auto',minHeight:'44px'}, props:{text:c.label,variant:'ghost',
                tabPanelId:id+'-'+c.key, tabDefault:c.key==='inquiry',
                actionBindings:[{id:id+'-select-'+c.key,...choose(role,c.key,false)}]},
        }))};
    return { id, type:'Tabs', props:{_layerName:'Inquiry, application and consultation', stateVariable:role+'ContactTab'},
        children:[headers,...choices.map(c => {
            const target = c.key === 'application' ? urls.application : urls.consultation;
            const content: PageComponent = target
                ? {id:id+'-'+c.key+'-link',type:'Link',props:{text:c.key==='consultation'?'Choose a time':'Continue application',href:target}}
                : {id:id+'-'+c.key+'-notice',type:'Text',props:{text:c.key==='consultation'?'Online booking is currently unavailable.':'Online applications are currently unavailable.'}};
            return {id:id+'-'+c.key,type:'Container',props:{_layerName:c.label+' panel',tabKey:c.key,tabLabelledBy:id+'-tab-'+c.key,tabDefault:c.key==='inquiry'},
                styles:{minWidth:'0',paddingBlock:'8px'},children:[c.key==='inquiry'?form:content]};
        })]};
}

export function addBookingDetailActions(layout: PageLayoutData, urls: Destinations = {}): PageLayoutData | undefined {
    const role = (layout.root?.bookingForX as {role?: string} | undefined)?.role;
    if (role !== 'institution' && role !== 'program') return;
    const nodes = new Map<string, PageComponent>();
    function collect(n: PageComponent) { nodes.set(n.id, n); n.children?.forEach(collect); }
    layout.content.forEach(collect);
    const prefix = 'bfx-' + role + '-';
    const parent = nodes.get(prefix + '2'), sections = nodes.get(prefix + 'sections');
    if (!parent || !sections || parent.versions?.length || !parent.children?.includes(sections) || nodes.has(prefix + 'contact-tabs')) return;
    const forms = [...nodes.values()].filter(n => n.type === 'Form' && n.props?.publicFormDraft);
    if(forms.length !== 1) return;
    const row = bookingActionsRow(role, urls);
    const tabs = bookingContactTabs(role,forms[0]!,urls);
    const previous = nodes.get(row.id);
    function insert(n: PageComponent): PageComponent {
        if(n === forms[0]) return tabs;
        if(n === previous) return row;
        if (!n.children) return n;
        return { ...n, children: n.children.flatMap(c => n === parent && c === sections && !previous ? [row,insert(c)] : [insert(c)]) };
    }
    return { ...layout, content: layout.content.map(insert) };
}
