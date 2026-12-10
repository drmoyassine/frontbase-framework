import { createReadStream } from 'node:fs';
import { createServer } from 'node:http';

export async function startPreviewRegistry(packages) {
    const manifests = new Map(packages.map(entry => [entry.published.name, entry]));
    const archives = new Map(packages.map(entry => [entry.packed.filename, entry]));
    const server = createServer((request, response) => {
        const path = decodeURIComponent(request.url.split('?')[0].slice(1));
        const entry = manifests.get(path);
        if (request.method === 'GET' && entry) {
            const { published, packed } = entry;
            const dist = { integrity: packed.integrity, shasum: packed.shasum, tarball: origin + '/tarballs/' + packed.filename };
            response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
            response.end(JSON.stringify({
                name: published.name, 'dist-tags': { [published.publishConfig.tag]: published.version },
                versions: { [published.version]: { ...published, dist } },
            }));
            return;
        }

        const archive = path.startsWith('tarballs/') ? archives.get(path.slice(9)) : undefined;
        if (request.method === 'GET' && archive) {
            response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': archive.packed.size });
            createReadStream(archive.archive).on('error', error => response.destroy(error)).pipe(response);
            return;
        }
        response.writeHead(404, { 'content-type': 'application/json' });
        response.end('{"error":"not found"}');
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const origin = 'http://127.0.0.1:' + server.address().port;
    return { url: origin + '/', close: () => new Promise(resolve => server.close(resolve)) };
}
