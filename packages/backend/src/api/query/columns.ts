/** SQL identifiers are accepted only when the datasource itself reports them. */
export function validateIdentifier(id: string, validList: string[]): string {
    if (validList.includes(id)) return id;
    throw new Error(`invalid_identifier:${id}`);
}

export interface ColumnInfo {
    name: string;
    type: string;
    nullable: boolean;
    primary_key: boolean;
    default_value: unknown;
}
