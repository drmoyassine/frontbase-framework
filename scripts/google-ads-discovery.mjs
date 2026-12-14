// Generate offline from https://googleads.googleapis.com/$discovery/rest?version=v26
import { readFileSync, writeFileSync } from 'node:fs';
const doc = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (doc.name !== 'googleads' || doc.version !== 'v26') throw Error('Unexpected API');
const methods = {}, schemas = {};
function visit(node) {
    for (const m of Object.values(node.methods ?? {})) {
        if (!m.path.startsWith('v26') || methods[m.id]) throw Error(m.id);
        const parameters = Object.fromEntries(Object.entries(m.parameters).sort().map(([k,v]) =>
            [k, { location:v.location, pattern:v.pattern, required:v.required, type:v.type }]));
        methods[m.id] = { verb:m.httpMethod, path:m.path, parameters, request:m.request?.$ref, response:m.response?.$ref };
    }
    Object.values(node.resources ?? {}).forEach(visit);
}
visit(doc);
function field(p) {
    if (p.items) return [field(p.items)];
    if (p.enum) return { enum:p.enum };
    return p.$ref ?? p.format ?? p.type ?? 'unknown';
}
for(const [key,s] of Object.entries(doc.schemas)) {
    schemas[key] = Object.fromEntries(Object.entries(s.properties ?? {}).sort().map(([k,p]) => [k,field(p)]));
}
function table(name, type, data) {
    return 'export const '+name+': Record<string, '+type+'> = {\n'+Object.keys(data).sort().map(k =>
        '    '+JSON.stringify(k)+': '+JSON.stringify(data[k])+',').join('\n')+'\n};\n';
}
writeFileSync('packages/backend/src/api/ads-v26.ts',
    '// Generated with scripts/google-ads-discovery.mjs from Google Ads REST v26 revision '+doc.revision+'\n'+
    'export const revision = '+JSON.stringify(doc.revision)+';\n'+
    table('methods', '{ verb:string; path:string; parameters: Record<string,{location:string;pattern?:string;required?:boolean;type:string}>; request?:string; response?:string }', methods)+
    table('schemas','Record<string, unknown>',schemas));
console.log(Object.keys(methods).length, Object.keys(schemas).length);
