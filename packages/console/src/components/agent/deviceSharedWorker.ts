import { createDeviceBroker } from './deviceSharedBroker';
import { createDeviceHost } from './deviceSharedHost';
import type { DeviceRuntime } from './deviceRuntimeSessions';

// Some browsers expose an isolated shared worker with subworkers. Chrome currently
// isolates the inference frame but does not provide Worker or SAB inside a SharedWorker.
const localHost = globalThis.crossOriginIsolated && typeof Worker === 'function'
    && typeof SharedArrayBuffer === 'function' ? (engine: DeviceRuntime, port: MessagePort) => {
        const host = createDeviceHost(engine, message => port.postMessage(message));
        port.onmessage = e => host.receive(e.data);
        return () => host.close();
    } : undefined;
const broker = createDeviceBroker(location.origin, (lock, leave) => {
    // The connecting client already owns this unique lock. Its release marks both
    // intentional disconnects and abrupt document/process termination.
    if (navigator.locks) void navigator.locks.request(lock, leave).catch(() => {});
}, localHost);
self.addEventListener('connect', event => {
    const port = (event as MessageEvent).ports[0];
    if (port) broker.connect(port);
});
