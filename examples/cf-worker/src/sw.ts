/// <reference lib="webworker" />
import { attachServiceWorker } from '@frontbase/edge-core/browser/service-worker';

declare const self: ServiceWorkerGlobalScope;

// Published pages come from the host. Only install and activate the current worker.
attachServiceWorker(self);
