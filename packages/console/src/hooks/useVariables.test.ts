import { describe, it, expect } from 'vitest';
import { getDefaultVariables, FilterCategory } from './useVariables';

import { REGISTRY } from '../../../backend/src/compat/template-registry';

// Check the independently curated list alongside the actual API registry.
const CANONICAL_FILTER_NAMES = [
    // Text
    'upcase', 'downcase', 'capitalize', 'strip', 'strip_html', 'newline_to_br',
    'truncate', 'truncate_words', 'replace', 'remove', 'append', 'prepend',
    'slugify', 'escape_html', 'url_encode',
    // Numbers
    'plus', 'minus', 'times', 'divided_by', 'modulo', 'round', 'ceil', 'floor',
    'abs', 'at_least', 'at_most', 'size',
    // Lists
    'split', 'join', 'first', 'last', 'map', 'where', 'sort', 'sort_natural',
    'reverse', 'uniq', 'compact', 'slice',
    // Dates
    'date', 'date_format', 'time_ago', 'timezone',
    // Format
    'default', 'json', 'money', 'number', 'percent', 'pluralize',
] as const;

const VALID_CATEGORIES: FilterCategory[] = ['Text', 'Numbers', 'Lists', 'Dates', 'Format'];

describe('filter surface parity guard', () => {
    const filters = getDefaultVariables().filters;
    const names = filters.map(f => f.name);

    it('offers the same filters offline as the framework registry', () => {
        expect([...names].sort()).toEqual(REGISTRY.filters.map(filter => filter.name).sort());
    });

    it('has no duplicate filter names', () => {
        const dupes = names.filter((n, i) => names.indexOf(n) !== i);
        expect(dupes, `duplicate filter names: ${dupes.join(', ')}`).toEqual([]);
    });

    it('every filter has a valid category', () => {
        for (const f of filters) {
            expect(VALID_CATEGORIES, `${f.name} has bad category "${f.category}"`).toContain(f.category);
        }
    });

    it('exposes exactly the curated canonical set', () => {
        expect(new Set(names).size).toBe(CANONICAL_FILTER_NAMES.length);
        for (const name of CANONICAL_FILTER_NAMES) {
            expect(names, `missing filter: ${name}`).toContain(name);
        }
    });

    it('every category is non-empty', () => {
        for (const cat of VALID_CATEGORIES) {
            expect(filters.some(f => f.category === cat), `empty category: ${cat}`).toBe(true);
        }
    });
});
