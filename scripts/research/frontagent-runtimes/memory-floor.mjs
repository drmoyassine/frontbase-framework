// Free-memory floors for the local FrontAgent qualification scripts.
//
// Each script keeps the floor it always had. Two environment settings lower a
// floor explicitly for a host whose owner has allowed a smaller reserve. Both
// can only lower, never raise, and both are refused below a safe minimum.
// Scripts print the lowest free memory they observed, so a run under a lower
// floor is visible in its results. Unset, nothing changes.
function setting(name, minimum) {
    const raw = process.env[name];
    if (raw === undefined || raw === '') return null;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < minimum) {
        throw new RangeError(name + ' must be a whole number of MiB of at least ' + minimum + '.');
    }
    return value;
}
const requested = setting('FRONTAGENT_TEST_MIN_FREE_MIB', 512);
const reserveRequested = setting('FRONTBASE_TEST_BROWSER_RESERVE_MIB', 2048);

/** The floor to use for a script whose original floor was `original` MiB. */
export function memoryFloor(original) {
    return requested !== null && requested < original ? requested : original;
}

/** The free memory the browser harness needs before it starts. It loads
 *  Chrome and a model, so this stays at 2 GiB even under a lower floor. */
export function browserReserve(original) {
    return reserveRequested !== null && reserveRequested < original ? reserveRequested : original;
}

/** A short note for a run log: the overrides in force, or "default". */
export const memoryFloorNote = [requested === null ? null : 'FRONTAGENT_TEST_MIN_FREE_MIB=' + requested,
    reserveRequested === null ? null : 'FRONTBASE_TEST_BROWSER_RESERVE_MIB=' + reserveRequested].filter(Boolean).join(' ') || 'default';
