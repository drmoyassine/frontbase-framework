/** Read-only projections of builder components. Model output is never builder
 * configuration, a query, an event handler or a reference to a data source. */
export const viewComponents = Object.freeze({
    Card:'Card', Metric:'KPICard', Table:'DataTable', BarChart:'Chart',
} as const);
export type DisplayRows =
    | {kind:'Table'; headers:string[]; rows:string[][]}
    | {kind:'BarChart'; bars:{label:string; value:string}[]; maximum:number};

const plain = (s:string) => !!s.trim() && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(s);
const unique = (values:string[]) =>
    new Set(values.map(v=>v.normalize('NFKC').toLowerCase())).size===values.length;

export function displayRows(kind:'Table'|'BarChart',value:string):DisplayRows|undefined {
    if(value.length>2048 || !plain(value))return;
    const rows=value.split(';').map(line=>line.split('|').map(cell=>cell.trim()));
    if(rows.some(row=>row.some(cell=>!cell || cell.length>80)))return;
    if(kind==='Table'){
        const headers=rows.shift()!;
        if(!rows.length || rows.length>10 || headers.length<2 || headers.length>4 ||
            !unique(headers) || rows.some(row=>row.length!==headers.length))return;
        return {kind,headers,rows};
    }
    if(rows.length>10 || !unique(rows.map(row=>row[0])) ||
        rows.some(row=>row.length!==2 || !/^(?:0|[1-9]\d{0,8})(?:\.\d{1,6})?$/.test(row[1])))return;
    const bars=rows.map(([label,value])=>({label,value}));
    return {kind,bars,maximum:Math.max(...bars.map(bar=>Number(bar.value))) || 1};
}

/** Explicit formatting requests only. Preserve literal cell contents. Never
 * supplement a malformed row with remembered, inferred or workspace data. */
export function suppliedView(question:string) {
    const match=/^(?:please +)?(?:(?:show|display|render|make|create)(?: +(?:this|these))?(?: +as)? +)?(?:a +)?(table|bar chart) *:([\s\S]*)$/i.exec(question.trim());
    if(!match)return;
    const kind=match[1].toLowerCase()==='table'?'Table':'BarChart';
    const title=kind==='Table'?'Table':'Bar chart';
    const value=match[2].trim().replace(/\r?\n/g,';');
    const display=displayRows(kind,value);
    const raw='root = '+kind+'("'+title+'",'+JSON.stringify(value)+')';
    if(!display || raw.length>4096)return {error:kind==='Table'?
        'Supply headers and up to ten matching rows. Example: Table: Item|Count; Pens|5':
        'Supply up to ten distinct labels and nonnegative amounts. Example: Bar chart: Pens|5; Books|3'} as const;
    return {display,raw,title,value} as const;
}

/** A self-contained visual request may drop tools but can never acquire one. */
export function inlineVisualKind(query:string) {
    if(!/\b\d+(?:\.\d+)?\b[\s\S]+\b\d+(?:\.\d+)?\b/.test(query) ||
        /\b(?:fetch|search|look up|load|retrieve|workspace|my|database|pages?|tools?|saved|update|delete)\b/i.test(query))return;
    if(!/\b(?:plot|show|display|draw|make|create|render|generate|format|use|present|build|visualize|as a)\b/i.test(query))return;
    const table=/\btable\b/i.test(query);
    const bars=/\bbar chart\b/i.test(query);
    return table!==bars ? (table?'Table':'BarChart') : undefined;
}

// Keep scaffolding free of example numbers. A small model may copy them.
export const visualInstructions={
    Table:'Format the supplied data. Return only root = Table("title","header|header;label|amount;label|amount") using the actual title, headers and rows in order.',
    BarChart:'Format the supplied data. Return only root = BarChart("title","label|amount;label|amount") using the actual title, labels and numbers in order.',
};
export const retryRows='I couldn’t verify those rows. Send the data as “Table: Item|Count; Label|Amount” or “Bar chart: Label|Amount; Label|Amount”.';

/** Closed numeric projections only. Keep the pairing and order, not merely
 * membership of the set of values. Reject a copied example or dropped row. */
export function checkVisualReply(system:string,question?:string){
    const kind=system===visualInstructions.Table?'Table':system===visualInstructions.BarChart?'BarChart':undefined;
    if(!kind || !question)return;
    const words=(s:string)=>s.toLowerCase().replace(/\s+/g,' ').trim();
    const source=words(question);
    const amounts=[...source.matchAll(/[-+]?\d+(?:\.\d+)?/g)];
    return (reply:string)=>{
        const match=/^root[ \t]*=[ \t]*(Table|BarChart)\([ \t]*("(?:[^"\\\r\n]|\\.)*")[ \t]*,[ \t]*("(?:[^"\\\r\n]|\\.)*")[ \t]*\)$/.exec(reply.trim());
        if(!match || match[1]!==kind)return retryRows;
        try{
            const title:string=JSON.parse(match[2]), value:string=JSON.parse(match[3]);
            const display=displayRows(kind,value);
            if(!display || !plain(title) || title.length>120 || !source.includes(words(title)))return retryRows;
            if(display.kind==='Table' && (display.headers.length!==2 || display.headers.some(h=>!source.includes(words(h)))))return retryRows;
            const pairs=display.kind==='Table'?display.rows:display.bars.map(b=>[b.label,b.value]);
            if(pairs.length!==amounts.length || !unique(pairs.map(row=>row[0])))return retryRows;
            let start=0;
            for(const [i,[label,number]] of pairs.entries()){
                const amount=amounts[i];
                const before=source.slice(start,amount.index);
                const name=words(label);
                const pos=before.lastIndexOf(name);
                if(number!==amount[0] || pos<0 || (pos>0 && /[\p{L}\p{N}_]/u.test(before[pos-1])) ||
                    !/^(?:\s*(?:has|with(?: value)?|is|=|:|,|-|of|at))?\s*$/.test(before.slice(pos+name.length)))return retryRows;
                start=amount.index!+number.length;
            }
            return reply.trim();
        }catch{return retryRows;}
    };
}
