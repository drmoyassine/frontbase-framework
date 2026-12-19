type Row = Record<string, unknown>;

/**
 * A registered query can return driver buffers, manifest data or reused result
 * objects. Each output row owns its values, even when two inputs share data.
 * Keep the common scalar case to one plain row copy and no identity map.
 */
export function copyRows(rows: Row[]): Row[] {
    return rows.map(row => {
        const copy = { ...row };
        let seen: Map<object, unknown> | undefined;
        for (const key in copy) {
            if (!Object.hasOwn(copy, key)) continue;
            const value = copy[key];
            if (value !== null && typeof value === 'object') {
                seen ??= new Map([[row, copy]]);
                copy[key] = copyValue(value, seen);
            } else if (typeof value === 'function') {
                throw new Error('invalid_query_value');
            }
        }
        return copy;
    });
}

function copyValue(value: unknown, seen: Map<object, unknown>): unknown {
    if (typeof value === 'function') throw new Error('invalid_query_value');
    if (value === null || typeof value !== 'object') return value;
    if (seen.has(value)) return seen.get(value);

    if (Array.isArray(value)) {
        const result: unknown[] = new Array(value.length);
        seen.set(value, result);
        value.forEach((item, i) => { result[i] = copyValue(item, seen); });
        return result;
    }
    // Buffer.slice() aliases its backing store. Use the typed-array copy
    // operation to retain the runtime byte type without importing Node.
    if (value instanceof Uint8Array) return Uint8Array.prototype.slice.call(value);
    if (value instanceof Date || value instanceof ArrayBuffer) return structuredClone(value);
    if (ArrayBuffer.isView(value)) {
        // structuredClone preserves shared memory. Only ordinary database
        // buffers can be cloned this way.
        if (!(value.buffer instanceof ArrayBuffer)) throw new Error('invalid_query_value');
        return structuredClone(value);
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new Error('invalid_query_value');
    // Spread first so even a JSON column named "__proto__" is an own property.
    const result: Row = { ...value };
    seen.set(value, result);
    for (const key of Object.keys(result)) result[key] = copyValue(result[key], seen);
    return result;
}
