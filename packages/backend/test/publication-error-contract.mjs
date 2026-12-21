import assert from 'node:assert/strict';
import { PublicationRequestError, resolvePublicationVersionPage } from '../dist/api/site-publication-runtime.js';
import { renderReviewedSitePublication } from '../dist/api/site-publication-serving.js';
import { PublicationRequestError as SharedRequestError } from '../dist/api/publication-request-error.js';

assert.equal(PublicationRequestError, SharedRequestError);

// Exercise the same public contract with the real v1 and v2 fixtures.
export async function assertPublicationErrors(db, owner, publication, hash) {
    const invalid = new Request('https://usa.test/explore/?q=one&q=two');
    await assert.rejects(resolvePublicationVersionPage(publication, hash, owner, db, invalid), error => {
        assert.equal(error.constructor, PublicationRequestError);
        assert.equal(error.name, 'PublicationRequestError');
        assert.equal(error.message, 'publication_params_invalid');
        return true;
    });
    await assertPublicationFailure(db, owner, invalid.url, 400, 'Invalid request');
    await assertPublicationFailure(db, owner, '/missing/?page=0', 404, 'Not found');
}

export async function assertPublicationFailure(db, owner, path, status, body) {
    for (const method of ['GET', 'HEAD']) {
        const request = new Request(new URL(path, 'https://usa.test'), { method });
        const response = await renderReviewedSitePublication(db, owner, request);
        assert.equal(response.status, status);
        assert.equal(response.headers.get('Cache-Control'), 'no-store');
        assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
        assert.equal(response.headers.get('X-Site-Version'), null);
        assert.equal(await response.text(), method === 'HEAD' ? '' : body);
    }
}
