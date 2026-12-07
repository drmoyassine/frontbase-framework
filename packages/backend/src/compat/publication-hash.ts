import { stableStringify } from '@frontbase/compiler/manifest';
const hex = '0123456789abcdef';
export async function publicationHash(value: unknown): Promise<string> {
    return publicationBytesHash(new TextEncoder().encode(stableStringify(value)));
}
export async function publicationBytesHash(value: Uint8Array<ArrayBuffer>): Promise<string> {
    let digest = '';
    for (const byte of new Uint8Array(await crypto.subtle.digest('SHA-256', value))) {
        digest += hex[byte >>> 4]! + hex[byte & 15]!;
    }
    return digest;
}
