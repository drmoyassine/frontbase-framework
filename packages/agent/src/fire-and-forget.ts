/**
 * Host-agnostic fire-and-forget (DEC-093 dual-target constraint).
 *
 * On Supabase Edge, background promises must be registered with
 * `EdgeRuntime.waitUntil` or the isolate dies and drops them. On the Docker
 * service (DEC-093 phase 2) there is no EdgeRuntime — the process is
 * long-lived, so simply starting the promise and logging failures is correct.
 *
 * ALL kernel background work (failure capture, assistant-row persistence)
 * routes through here so the kernel stays host-agnostic. On the edge this is
 * exactly `EdgeRuntime.waitUntil`; in Docker it is detached-with-logging.
 */
export function fireAndForget(p: Promise<unknown>, label = "background task"): void {
  const tagged = p.catch((err) => {
    console.error(`[${label}] background task failed`, err);
  });
  const edge = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (edge && typeof edge.waitUntil === "function") {
    edge.waitUntil(tagged);
  } else {
    // Docker/long-lived host: the detached promise keeps running; `tagged`
    // already logs its own failures so nothing is silently swallowed.
    void tagged;
  }
}
