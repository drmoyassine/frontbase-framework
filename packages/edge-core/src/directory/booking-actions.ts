import type { PageComponent, PageLayoutData } from '../ssr/types.js';

type DetailRole = 'institution' | 'program';
interface Destinations { inquiry?: string; application?: string; consultation?: string; report?: string }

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
            link('inquiry', 'Submit Inquiry', 'MessageSquare', urls.inquiry),
            link('application', 'Start Application', 'ClipboardCheck', urls.application ?? (role === 'institution' ? '#bfx-institution-related' : '')),
            link('consultation', 'Book Consultation', 'Calendar', urls.consultation),
            button('share', 'Share', 'Share2', 'sharePage'),
            button('bookmark', 'Bookmark', 'Heart', 'bookmarkPage'),
            link('report', 'Report', 'AlertCircle', urls.report),
        ] };
}

export function addBookingDetailActions(layout: PageLayoutData, urls: Destinations = {}): PageLayoutData | undefined {
    const role = (layout.root?.bookingForX as {role?: string} | undefined)?.role;
    if (role !== 'institution' && role !== 'program') return;
    const nodes = new Map<string, PageComponent>();
    function collect(n: PageComponent) { nodes.set(n.id, n); n.children?.forEach(collect); }
    layout.content.forEach(collect);
    const prefix = 'bfx-' + role + '-';
    const parent = nodes.get(prefix + '2'), sections = nodes.get(prefix + 'sections');
    if (!parent || !sections || parent.versions?.length || !parent.children?.includes(sections) || nodes.has(prefix + 'actions')) return;
    const forms = [...nodes.values()].filter(n => n.type === 'Form' && n.props?.publicFormDraft);
    const row = bookingActionsRow(role, { inquiry: forms.length === 1 ? '#' + forms[0]!.id : undefined, ...urls });
    function insert(n: PageComponent): PageComponent {
        if (!n.children) return n;
        return { ...n, children: n === parent ? n.children.flatMap(c => c === sections ? [row, c] : [c]) : n.children.map(insert) };
    }
    return { ...layout, content: layout.content.map(insert) };
}
