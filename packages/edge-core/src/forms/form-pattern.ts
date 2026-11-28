/** Whole-value masks with character classes, literal separators and bounded
 * repetition. A single variable-width token keeps evaluation linear. */
export function formPattern(source: string): RegExp | undefined {
    if (!source || source.length > 160) return;
    const token = /(?:\[(?:[A-Za-z0-9]-[A-Za-z0-9]|[A-Za-z0-9 ])+\]|\\[dw]|[A-Za-z0-9 _-])(?:\{(\d{1,3})(?:,(\d{1,3}))?\}|([+?*]))?/gy;
    let variable = false;
    let offset = 0;
    while (offset < source.length) {
        const match = token.exec(source);
        if (!match) return;
        const [, low, high, symbol] = match;
        if ((high && Number(high) < Number(low)) || Number(high ?? low ?? 0) > 254) return;
        if (symbol || high && high !== low) {
            if (variable) return;
            variable = true;
        }
        offset = token.lastIndex;
    }
    try { return new RegExp('^(?:' + source + ')$', 'u'); } catch { return; }
}
