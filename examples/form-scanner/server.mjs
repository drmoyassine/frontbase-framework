import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { connect } from 'node:net';

const maxBytes = 8 * 1024 * 1024;
const token = process.env.SCANNER_TOKEN;
const clamdHost = process.env.CLAMD_HOST || 'clamav';
const clamdPort = Number(process.env.CLAMD_PORT || 3310);

export function scanWithClamd(bytes, host = clamdHost, port = clamdPort) {
    return new Promise((resolve, reject) => {
        const socket = connect({ host, port });
        const timer = setTimeout(() => socket.destroy(Error('scan_timeout')), 8000);
        let reply = '';
        socket.once('connect', () => {
            const length = Buffer.alloc(4);
            length.writeUInt32BE(bytes.length);
            socket.write('zINSTREAM\0');
            socket.write(length);
            socket.write(bytes);
            socket.write(Buffer.alloc(4));
        });
        socket.on('data', part => {
            reply += part.toString('utf8');
            if (reply.length > 1024) return socket.destroy(Error('invalid_scan_reply'));
            if (!reply.endsWith('\0')) return;
            if (reply === 'stream: OK\0') resolve('clean');
            else if (/^stream: [^\r\n\0]+ FOUND\0$/.test(reply)) resolve('infected');
            else reject(Error('invalid_scan_reply'));
            socket.destroy();
        });
        socket.once('error', reject);
        socket.once('close', () => {
            clearTimeout(timer);
            reject(Error('incomplete_scan_reply'));
        });
    });
}

export function createScannerServer(secret, scan = scanWithClamd) {
    if (!secret || secret.length < 32) throw Error('strong_scanner_token_required');
    const expected = Buffer.from('Bearer ' + secret);
    let running = 0;
    return createServer({ requestTimeout: 10_000, headersTimeout: 5000 }, async (request, response) => {
        response.setHeader('Cache-Control', 'no-store');
        const finish = code => { response.statusCode = code; response.end(); };
        const auth = Buffer.from(request.headers.authorization || '');
        if (request.method !== 'POST' || request.url !== '/scan') return finish(404);
        if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
            response.setHeader('Connection', 'close');
            return finish(401);
        }
        if (request.headers['content-type'] !== 'application/octet-stream') return finish(415);
        const size = Number(request.headers['content-length']);
        if (!Number.isSafeInteger(size) || size < 1 || size > maxBytes) return finish(413);
        if (running >= 4) return finish(503);
        running++;
        request.setTimeout(8000, () => request.destroy());
        try {
            const bytes = Buffer.allocUnsafe(size);
            let received = 0;
            for await (const part of request) {
                if (received + part.length > size) return finish(413);
                part.copy(bytes, received);
                received += part.length;
            }
            if (received !== size) return finish(400);
            const result = await scan(bytes);
            finish(result === 'clean' ? 204 : result === 'infected' ? 422 : 503);
        } catch {
            finish(503);
        } finally {
            running--;
        }
    });
}

if (process.env.SCANNER_PORT) createScannerServer(token).listen(Number(process.env.SCANNER_PORT), '0.0.0.0');
