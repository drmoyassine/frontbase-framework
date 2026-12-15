import type { OfflineStore } from './store';

const identifier = /^[a-zA-Z0-9_-]{1,80}$/;
export function ordinaryFields(fields: Record<string, string>) {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields))
        throw Error('Invalid offline fields.');
    const entries = Object.entries(fields);
    if (entries.length < 1 || entries.length > 64 || entries.some(([name, value]) =>
        !/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(name) || typeof value !== 'string' || value.length > 8192
        || /pass(word|code)?|token|cookie|secret|authorization|csrf|api[-_]?key|credential|card(number)?|cvv|otp|constructor|prototype/i.test(name)))
        throw Error('Only ordinary text fields can be saved offline.');
    return Object.fromEntries(entries.sort(([a],[b]) => a.localeCompare(b)));
}

/** Personal app state only. Collections are names, never SQL identifiers or authorization boundaries. */
export function offlineCollection(db: OfflineStore, name: string) {
    if (!identifier.test(name)) throw Error('Invalid offline collection.');
    const prefix = name + ':';
    const key = (id: string) => {
        if (!identifier.test(id)) throw Error('Invalid offline record id.');
        return prefix + id;
    };
    const belongs = (value: string) => value.startsWith(prefix) && identifier.test(value.slice(prefix.length));
    type Fields = Record<string, string>;
    return {
        async get(id: string) {
            const value = await db.get<Fields>('record', key(id));
            return value === undefined ? undefined : ordinaryFields(value);
        },
        async list() {
            return (await db.list<Fields>('record')).filter(row => belongs(row.key))
                .map(row => ({id:row.key.slice(prefix.length), fields:ordinaryFields(row.value)}));
        },
        async put(id: string, fields: Fields) {
            await db.put('record', key(id), ordinaryFields(fields));
        },
        async pending(id: string) { return db.recordPending(key(id)); },
        async remove(id: string) { await db.remove('record', key(id)); },
        async sync() { await db.sync(); },
        async conflicts() {
            return (await db.conflicts()).filter(row => row.kind === 'record' && belongs(row.key))
                .map(row => ({id:row.key.slice(prefix.length), op:row.op,
                    local:row.deleted ? null : ordinaryFields(row.value as Fields)}));
        },
        async resolve(op: string, choice:'keep-local'|'keep-server') {
            if (!['keep-local','keep-server'].includes(choice)
                || !(await db.conflicts()).some(row => row.op === op && row.kind === 'record' && belongs(row.key)))
                throw Error('Invalid offline record conflict.');
            await db.resolve(op, choice);
        },
    };
}
