import type { PageComponent, PageLayoutData } from '../ssr/types.js';
import {createApplicationForm,createConsultationForm} from '../forms/public-form.js';

type DetailRole = 'institution' | 'program';
interface Destinations { application?: string; consultation?: string }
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
export function bookingActionsRow(role: DetailRole, browse?: PageComponent): PageComponent {
    const id = 'bfx-' + role + '-actions';
    const styles = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
        flex: '0 0 auto', whiteSpace: 'nowrap', width: 'auto', minHeight: '44px', boxSizing: 'border-box',
        padding: '8px 16px', borderRadius: '999px', border: 'none', color: '#ffffff',
        backgroundColor: 'var(--fb-template-primary, #123052)', fontWeight: '600', fontSize: '1rem' };
    const buttons = choices.map(c => ({
        id: id + '-' + c.key, type: 'Button', styles: { ...styles }, props: {
            _layerName: c.action, text: c.action, buttonIcon: c.icon, variant: 'primary',
            actionBindings: [{id: id + '-' + c.key + '-click', ...choose(role, c.key, true)}],
        },
    }));
    const [inquiry, application, consultation] = buttons;
    const programs: PageComponent = { ...browse, id: 'bfx-institution-browse-programs', type: 'Link',
        props: {text:'Browse Programs', href:'#bfx-institution-related', directoryResultsFor:'bfx-institution-related',
            underline:false, ...browse?.props, icon:'GraduationCap'}, styles:{...styles} };
    return { id, type:'Container', props:{_layerName:'Actions row', bookingActionsVersion:2},
        styles:{display:'flex', flexWrap:'nowrap', overflowX:'auto', justifyContent:'safe center',
            alignItems:'center', maxWidth:'100%', minWidth:'0', gap:'10px', paddingBlock:'4px'},
        children: role === 'institution' ? [inquiry!, programs, consultation!] : [application!, inquiry!, consultation!] };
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
                : c.key==='consultation'||role==='program'
                    ? {id:id+'-'+c.key+'-form',type:'Form',props:{publicFormDraft:c.key==='consultation'?createConsultationForm():createApplicationForm()}}
                    : {id:id+'-'+c.key+'-notice',type:'Text',props:{text:'Choose a program to start an application.'}};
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
    if (!parent || !sections || parent.versions?.length || !parent.children?.includes(sections)) return;
    const previous = nodes.get(prefix + 'actions');
    if (previous?.props?.bookingActionsVersion === 2) return;
    const existingTabs = nodes.get(prefix + 'contact-tabs');
    const forms = [...nodes.values()].filter(n => n.type === 'Form' && n.props?.publicFormDraft);
    if (!existingTabs && forms.length !== 1) return;
    const browse = nodes.get(prefix + 'browse-programs');
    const founded = nodes.get(prefix + 'fact-founded');
    const header = nodes.get(prefix + 'header-facts');
    const moveFounded = role === 'institution' && !!founded && !!browse && !!header?.children?.includes(browse);
    const row = bookingActionsRow(role, browse);
    const newTabs = existingTabs || bookingContactTabs(role, forms[0]!, urls);
    function insert(n: PageComponent): PageComponent {
        if (!existingTabs && n === forms[0]) return newTabs;
        if (n === previous) return row;
        if (moveFounded && n === browse) return founded!;
        if (n.id === prefix + 'map' && n.type === 'Embed') return {...n,props:{...n.props,expandOnClick:true}};
        if (!n.children) return n;
        return { ...n, children: n.children.flatMap(c => {
            if (moveFounded && c === founded) return [];
            return n === parent && c === sections && !previous ? [row, insert(c)] : [insert(c)];
        }) };
    }
    return { ...layout, content: layout.content.map(insert) };
}
