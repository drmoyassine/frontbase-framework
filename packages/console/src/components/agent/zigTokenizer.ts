export type ZigTurn = { role: 'system' | 'user' | 'assistant'; content: string; thinking?: boolean };
const encoder = new TextEncoder();
const splitQwen = /'[sStTmMdD]|'[rR][eE]|'[vV][eE]|'[lL][lL]|[^\r\n\p{L}\p{N}]?[\p{L}\p{M}]+|\p{N}| ?[^\s\p{L}\p{M}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/gu;

function byteAlphabet() {
    let next = 256;
    return Array.from({ length: 256 }, (_, byte) => {
        const printable = (byte >= 33 && byte <= 126) || (byte >= 161 && byte <= 172) || byte >= 174;
        return String.fromCodePoint(printable ? byte : next++);
    });
}

// Rank candidate merges in a heap to bound cost on long identifiers and base64.
type Pair = { rank: number; left: number; right: number; text: string };
function earlier(a: Pair, b: Pair) {
    return a.rank < b.rank || (a.rank === b.rank && a.left < b.left);
}
function pushPair(heap: Pair[], item: Pair) {
    let index = heap.length;
    heap.push(item);
    while (index > 0) {
        const parent = (index - 1) >> 1;
        if (!earlier(item, heap[parent])) break;
        heap[index] = heap[parent];
        index = parent;
    }
    heap[index] = item;
}
function popPair(heap: Pair[]) {
    const first = heap[0];
    const last = heap.pop()!;
    if (!heap.length) return first;
    let i = 0;
    while (2 * i + 1 < heap.length) {
        let child = 2 * i + 1;
        if (child + 1 < heap.length && earlier(heap[child + 1], heap[child])) child++;
        if (!earlier(heap[child], last)) break;
        heap[i] = heap[child];
        i = child;
    }
    heap[i] = last;
    return first;
}

export class QwenTokenizer {
    private readonly alphabet = byteAlphabet();
    private readonly bytes = new Map(this.alphabet.map((c, i) => [c, i]));
    private readonly vocab: Map<string, number>;
    private readonly ranks: Map<string, number>;
    readonly endTokens: Set<number>;
    private readonly tokens: string[];
    constructor(tokens: string[], merges: string[]) {
        this.tokens = tokens;
        this.vocab = new Map(tokens.map((token, id) => [token, id]));
        this.ranks = new Map(merges.map((pair, rank) => [pair, rank]));
        this.endTokens = new Set([this.id('<|im_end|>'), this.id('<|endoftext|>')]);
    }
    private id(piece: string) {
        const id = this.vocab.get(piece);
        if (id === undefined) throw new Error('Missing token in Qwen vocabulary.');
        return id;
    }
    private encodeWord(word: string): number[] {
        const symbols = Array.from(encoder.encode(word), b => this.alphabet[b]);
        const next = symbols.map((_, index) => index + 1);
        const prev = symbols.map((_, index) => index - 1);
        const heap: Pair[] = [];
        const queue = (left: number) => {
            if (left < 0 || !symbols[left]) return;
            const right = next[left];
            if (right >= symbols.length) return;
            const rank = this.ranks.get(symbols[left] + ' ' + symbols[right]);
            if (rank !== undefined) pushPair(heap, { rank, left, right, text: symbols[left] + symbols[right] });
        };
        for (let i = 0; i < symbols.length - 1; i++) queue(i);
        while (heap.length) {
            const { left, right, text } = popPair(heap);
            if (!symbols[left] || !symbols[right] || next[left] !== right || symbols[left] + symbols[right] !== text) continue;
            symbols[left] = text;
            symbols[right] = '';
            next[left] = next[right];
            if (next[right] < symbols.length) prev[next[right]] = left;
            queue(prev[left]);
            queue(left);
        }
        return symbols.filter(Boolean).map(s => this.id(s));
    }
    encode(text: string) {
        const result: number[] = [];
        const cache = new Map<string, number[]>();
        for (const [word] of text.normalize('NFC').matchAll(splitQwen)) {
            let encoded = cache.get(word);
            if (!encoded) {
                encoded = this.encodeWord(word);
                if (cache.size < 8192) cache.set(word, encoded);
            }
            for (const token of encoded) result.push(token);
        }
        return result;
    }
    // Exact text-only, no-thinking path of the model's Qwen3.5 chat template.
    // Special tokens are injected by the template, never by workspace inventory text.
    chat(messages: ZigTurn[], thinking = messages[0]?.thinking === true) {
        const start = this.id('<|im_start|>');
        const end = this.id('<|im_end|>');
        const line = this.encode('\n');
        const ids: number[] = [];
        for (const message of messages) {
            ids.push(start);
            for (const token of this.encode(message.role + '\n' + message.content.trim())) ids.push(token);
            ids.push(end, ...line);
        }
        ids.push(start, ...this.encode('assistant\n'), this.id('<think>'));
        if (thinking) ids.push(...this.encode('\n'));
        else ids.push(...this.encode('\n\n'), this.id('</think>'), ...this.encode('\n\n'));
        return ids;
    }
    tokenBytes(id: number) {
        const piece = this.tokens[id];
        if (piece === undefined) throw new Error('Invalid generated Qwen token.');
        return Uint8Array.from(piece, char => {
            const byte = this.bytes.get(char);
            if (byte === undefined) throw new Error('Invalid generated Qwen byte.');
            return byte;
        });
    }
    reasoningEndTokens() { return [this.id('</think>'), ...this.encode('\n\n')]; }
}
