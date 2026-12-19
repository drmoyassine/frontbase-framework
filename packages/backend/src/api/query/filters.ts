import { validateIdentifier, type ColumnInfo } from './columns.js';

export function parseFilterList(raw: unknown): Record<string, unknown>[] {
    if (!raw) return [];
    const parsed = typeof raw === 'string' ? JSON.parse(raw) as unknown : raw;
    if (!Array.isArray(parsed)) throw new Error('filters_must_be_an_array');
    if (parsed.length > 50) throw new Error('too_many_filters');
    return parsed.filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && !Array.isArray(item)));
}

export function buildWhere(
    dialect: 'sqlite' | 'postgres',
    columns: ColumnInfo[],
    filters: Record<string, unknown>[],
    search?: string | null,
    requestedSearchColumns?: string[] | null,
    qualifier?: string,
): { sql: string; params: unknown[] } {
    const columnNames = columns.map((column) => column.name);
    const clauses: string[] = [];
    const params: unknown[] = [];
    const bind = (value: unknown): string => {
        params.push(value !== null && typeof value === 'object' ? JSON.stringify(value) : value);
        return dialect === 'sqlite' ? '?' : `$${params.length}`;
    };
    for (const filter of filters) {
        const field = validateIdentifier(String(filter.field ?? filter.column ?? ''), columnNames);
        const operator = String(filter.operator ?? filter.op ?? 'eq').toLowerCase();
        const value = filter.value;
        const quoted = (qualifier ? `"${qualifier.replace(/"/g,'""')}".` : '') + `"${field.replace(/"/g,'""')}"`;
        if (operator === 'is_null' || operator === 'not_null') {
            clauses.push(`${quoted} IS ${operator === 'not_null' || value === false ? 'NOT ' : ''}NULL`);
        } else if (operator === 'in') {
            if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
                throw new Error('invalid_in_filter');
            }
            clauses.push(`${quoted} IN (${value.map((item) => bind(item)).join(', ')})`);
        } else if (operator === 'contains' || operator === 'starts_with' || operator === 'ends_with') {
            const needle = operator === 'contains' ? `%${String(value ?? '')}%`
                : operator === 'starts_with' ? `${String(value ?? '')}%`
                    : `%${String(value ?? '')}`;
            clauses.push(
                dialect === 'sqlite'
                    ? `LOWER(CAST(${quoted} AS TEXT)) LIKE LOWER(${bind(needle)})`
                    : `CAST(${quoted} AS TEXT) ILIKE ${bind(needle)}`,
            );
        } else {
            const sqlOperator: Record<string, string> = {
                eq: '=',
                '==': '=',
                neq: '<>',
                '!=': '<>',
                gt: '>',
                gte: '>=',
                lt: '<',
                lte: '<=',
            };
            const token = sqlOperator[operator];
            if (!token) throw new Error('invalid_filter_operator');
            clauses.push(`${quoted} ${token} ${bind(value)}`);
        }
    }
    if (search) {
        const searchColumns = (requestedSearchColumns?.length
            ? requestedSearchColumns.map((name) => validateIdentifier(name, columnNames))
            : columns
                .filter((column) => /char|text|json|uuid|date|time|int|real|numeric|decimal/i.test(column.type))
                .map((column) => column.name));
        if (searchColumns.length > 0) {
            const searchClauses = searchColumns.map((column) =>
                dialect === 'sqlite'
                    ? `LOWER(CAST("${column}" AS TEXT)) LIKE LOWER(${bind(`%${search}%`)})`
                    : `CAST("${column}" AS TEXT) ILIKE ${bind(`%${search}%`)}`,
            );
            clauses.push(`(${searchClauses.join(' OR ')})`);
        }
    }
    return { sql: clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '', params };
}
