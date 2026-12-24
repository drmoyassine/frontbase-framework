export const PACKAGE = '@frontbase/ui-components' as const;
export const GENERATIVE_VIEW_COMPONENTS = Object.freeze({Card:'Card',Metric:'KPICard',Table:'DataTable',BarChart:'Chart'} as const);
export type GenerativeViewKind = keyof typeof GENERATIVE_VIEW_COMPONENTS;
export type GenerativeDisplayRows = {kind:'Table';headers:string[];rows:string[][]}|{kind:'BarChart';bars:{label:string;value:string}[];maximum:number};
export interface GenerativeViewPreferences {subtitle?:string;sortColumn?:number;sortDir?:'asc'|'desc';filter?:string;displayAs?:'Table'|'BarChart';}
const K=new Set(['subtitle','sortColumn','sortDir','filter','displayAs']);
const B=/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const N=/^(?:0|[1-9]\d{0,8})(?:\.\d{1,6})?$/;
export function sanitizeViewPreferences(x:unknown):GenerativeViewPreferences|undefined{
 if(!x||typeof x!=='object'||Array.isArray(x))return;
 const r=x as Record<string,unknown>,o:GenerativeViewPreferences={};
 for(const k of Object.keys(r))if(!K.has(k))return;
 for(const [k,m] of [['subtitle',120],['filter',60]] as const){
  const v=r[k];if(v===undefined)continue;if(typeof v!=='string')return;
  const t=v.trim();if(t){if(t.length>m||B.test(t))return;o[k]=t;}
 }
 if(r.sortColumn!==undefined){if(typeof r.sortColumn!=='number'||!Number.isInteger(r.sortColumn)||r.sortColumn<0||r.sortColumn>3)return;o.sortColumn=r.sortColumn;}
 if(r.sortDir!==undefined){if(r.sortDir!=='asc'&&r.sortDir!=='desc')return;if(o.sortColumn!==undefined)o.sortDir=r.sortDir;}
 if(r.displayAs!==undefined){if(r.displayAs!=='Table'&&r.displayAs!=='BarChart')return;o.displayAs=r.displayAs;}
 return Object.keys(o).length?o:undefined;
}
export function projectGenerativeTable(headers:string[],rows:string[][],prefs?:GenerativeViewPreferences){
 const q=prefs?.filter?.toLowerCase()??'',f=q?rows.filter(r=>r.some(c=>c.toLowerCase().includes(q))):rows,col=prefs?.sortColumn;
 if(col===undefined||col<0||col>=headers.length)return{headers,rows:f,matchedCount:f.length,totalCount:rows.length};
 const d=prefs?.sortDir==='desc'?-1:1;
 const s=f.map((row,i)=>({row,i})).sort((a,b)=>{
  const u=a.row[col]??'',v=b.row[col]??'',ul=u.toLowerCase(),vl=v.toLowerCase();
  const c=N.test(u)&&N.test(v)?Number(u)-Number(v):ul<vl?-1:ul>vl?1:0;
  return c?c*d:a.i-b.i;
 }).map(z=>z.row);
 return{headers,rows:s,matchedCount:s.length,totalCount:rows.length};
}
export function canProjectAsBarChart(headers:string[],rows:string[][]){
 if(headers.length!==2||!rows.length||rows.length>10)return;
 const seen=new Set<string>(),bars:{label:string;value:string}[]=[];
 for(const row of rows){
  const [label,value]=row;if(row.length!==2||label===undefined||value===undefined||!N.test(value))return;
  const n=label.normalize('NFKC').toLowerCase();if(seen.has(n))return;seen.add(n);bars.push({label,value});
 }
 return{bars,maximum:Math.max(...bars.map(b=>Number(b.value)))||1};
}
