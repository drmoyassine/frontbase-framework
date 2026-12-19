const frozenPlainData = new WeakSet<object>();

/** Frozen plain data can share derived values across requests. Mutable drafts
 * and accessor-backed objects continue through the ordinary path. */
export function isFrozenPlainData(value: unknown): boolean {
    if (!value || typeof value !== 'object' || !Object.isFrozen(value)) return false;
    if (frozenPlainData.has(value)) return true;
    const checking = new WeakSet<object>();
    function check(input: unknown, depth: number): boolean {
        if (input === null || typeof input === 'string' || typeof input === 'number' || typeof input === 'boolean' || input === undefined) return true;
        if (typeof input !== 'object' || depth > 32 || !Object.isFrozen(input)) return false;
        if (frozenPlainData.has(input)) return true;
        if (checking.has(input)) return false;
        const prototype = Object.getPrototypeOf(input);
        if (prototype !== Object.prototype && prototype !== null && !(Array.isArray(input) && prototype === Array.prototype)) return false;
        checking.add(input);
        const descriptors = Object.values(Object.getOwnPropertyDescriptors(input));
        if (Object.getOwnPropertySymbols(input).length ||
            !descriptors.every(descriptor => Object.hasOwn(descriptor, 'value') && check(descriptor.value, depth + 1))) return false;
        checking.delete(input);
        frozenPlainData.add(input);
        return true;
    }
    return check(value, 0);
}
