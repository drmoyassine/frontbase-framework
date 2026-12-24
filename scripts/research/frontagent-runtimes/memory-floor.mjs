// Free-memory floors for the local FrontAgent qualification scripts.
//
// One default floor: 2,048 MiB of free system memory. No script that uses this
// helper stops below it. A script whose own threshold was higher keeps that
// higher threshold. One environment setting lowers the floor explicitly, for a
// host whose owner has allowed a smaller reserve: it can only lower, never
// raise, and it is refused below a safe minimum. The first script to ask for a
// floor prints the floor in force once on stderr, so a run under a lower floor
// cannot pass unnoticed. Scripts also print the lowest free memory they
// observed. Unset, every floor is at least 2,048 MiB.
export const DEFAULT_FLOOR_MIB = 2048;
export const MIN_OVERRIDE_MIB = 512;
function setting(name, minimum) {
    const raw = process.env[name];
    if (raw === undefined || raw === '') return null;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < minimum) {
        throw new RangeError(name + ' must be a whole number of MiB of at least ' + minimum + '.');
    }
    return value;
}
const requested = setting('FRONTAGENT_TEST_MIN_FREE_MIB', MIN_OVERRIDE_MIB);
const reserveRequested = setting('FRONTBASE_TEST_BROWSER_RESERVE_MIB', DEFAULT_FLOOR_MIB);
let announced = false;

/** The floor to use for a script whose own threshold was `original` MiB. */
export function memoryFloor(original) {
    const own = Math.max(DEFAULT_FLOOR_MIB, original);
    const floor = requested !== null && requested < own ? requested : own;
    if (!announced) {
        announced = true;
        console.error('[memory-floor] stop floor for this run: ' + floor + ' MiB free (' + memoryFloorNote + ')' +
            (floor < DEFAULT_FLOOR_MIB ? ' -- BELOW the ' + DEFAULT_FLOOR_MIB + ' MiB default, allowed only by that setting' : ''));
    }
    return floor;
}

/** The free memory the browser harness needs before it starts. It loads
 *  Chrome and a model, so this never drops below 2 GiB. */
export function browserReserve(original) {
    return reserveRequested !== null && reserveRequested < original ? reserveRequested : original;
}

/** A short note for a run log: the overrides in force, or "default". */
export const memoryFloorNote = [requested === null ? null : 'FRONTAGENT_TEST_MIN_FREE_MIB=' + requested,
    reserveRequested === null ? null : 'FRONTBASE_TEST_BROWSER_RESERVE_MIB=' + reserveRequested].filter(Boolean).join(' ') || 'default';
