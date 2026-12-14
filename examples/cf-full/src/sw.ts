/** Use the shared network-first service worker. The offline installer only
 * prepares public versioned pages and static client assets. Never bake a
 * renderer, server manifest or account data into this script. */
/// <reference lib="webworker" />
import { attachServiceWorker } from '@frontbase/edge-core/browser/service-worker';

attachServiceWorker(self as unknown as Parameters<typeof attachServiceWorker>[0]);
