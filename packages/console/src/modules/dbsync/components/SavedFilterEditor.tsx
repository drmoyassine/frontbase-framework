import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { SavedFilter } from '@frontbase/edge-core/saved-view-filters';

type Leaf = Extract<SavedFilter, { field: string }>;
type Group = Extract<SavedFilter, { logic: string }>;
const operators: Record<string, { symbol: string; label: string }> = {
    eq:          { symbol: '=',   label: 'Equals' },
    neq:         { symbol: '≠',   label: 'Does not equal' },
    gt:          { symbol: '>',   label: 'Greater than' },
    gte:         { symbol: '≥',   label: 'Greater than or equal to' },
    lt:          { symbol: '<',   label: 'Less than' },
    lte:         { symbol: '≤',   label: 'Less than or equal to' },
    in:          { symbol: '∈',   label: 'In list' },
    contains:    { symbol: '∋',   label: 'Contains' },
    starts_with: { symbol: 'a…',  label: 'Starts with' },
    ends_with:   { symbol: '…a',  label: 'Ends with' },
    is_null:     { symbol: '∅',   label: 'Is null' },
    not_null:    { symbol: '≠ ∅', label: 'Is not null' },
};
const leaf = (): Leaf => ({ field: '', operator: 'eq', value: '' });
const needsValue = (operator: string) => operator !== 'is_null' && operator !== 'not_null';
const control = 'min-w-0 rounded-md border border-input bg-background px-2 py-1.5 text-sm';

type EditorProps = { rules: SavedFilter[]; fields: string[]; onChange(rules: SavedFilter[]): void; depth?: number; compact?: boolean };

function ruleLabel(rule: SavedFilter) {
    if ('logic' in rule) {
        const count = rule.conditions.length;
        return `${rule.label || 'Filter group'} · Match ${rule.logic === 'and' ? 'all' : 'any'} · ${count} ${count === 1 ? 'rule' : 'rules'}`;
    }
    if (!rule.field) return 'New filter';
    const value = Array.isArray(rule.value) ? `${rule.value.length} values` : JSON.stringify(rule.value);
    return [rule.field, operators[rule.operator]?.symbol, needsValue(rule.operator) ? value : ''].filter(Boolean).join(' ');
}

function TypedValue({ value, onChange }: { value: unknown; onChange(value: unknown): void }) {
    const [text, setText] = useState(JSON.stringify(value));
    useEffect(() => setText(JSON.stringify(value)), [value]);
    return <textarea aria-label="Filter value as JSON" className={control+' w-full font-mono text-xs'} rows={Array.isArray(value) ? 3 : 1}
        value={text} onChange={event => {
            setText(event.target.value);
            try {
                const parsed = JSON.parse(event.target.value);
                event.target.setCustomValidity('');
                onChange(parsed);
            } catch {
                event.target.setCustomValidity('Enter valid JSON. Put text in quotes and use an array for an in-list filter.');
            }
        }}/>;
}

function LeafEditor({ rule, fields, onChange }: { rule: Leaf; fields: string[]; onChange(rule: Leaf): void }) {
    const choices = [...new Set([...fields, rule.field].filter(Boolean))];
    return <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
        <select aria-label="Filter field" value={rule.field} className={control} onChange={event => onChange({ ...rule, field: event.target.value })}>
            <option value="">Select field</option>
            {choices.map(field => <option key={field}>{field}</option>)}
        </select>
        <select aria-label="Filter operator" value={rule.operator} className={control} onChange={event => {
            const operator = event.target.value;
            onChange({ ...rule, operator, value: needsValue(operator) ? (needsValue(rule.operator) ? rule.value : '') : null });
        }}>
            {Object.entries(operators).map(([key, { symbol, label }]) => <option key={key} value={key}>{symbol} · {label}</option>)}
        </select>
        {needsValue(rule.operator) && <div className="sm:col-span-2">
            <TypedValue value={rule.value} onChange={value => onChange({ ...rule, value })}/>
        </div>}
    </div>;
}

function GroupFields({ rule, fields, depth, compact, onChange }: {
    rule: Group; fields: string[]; depth: number; compact: boolean; onChange(rule: Group): void;
}) {
    return <div className="space-y-3">
        <select aria-label="Group matching" className={control} value={rule.logic}
            onChange={event => onChange({ ...rule, logic: event.target.value as Group['logic'] })}>
            <option value="and">Match all (AND)</option>
            <option value="or">Match any (OR)</option>
        </select>
        <SavedFilterEditor rules={rule.conditions} fields={fields} depth={depth+1} compact={compact}
            onChange={conditions => onChange({ ...rule, conditions })}/>
    </div>;
}

export function SavedFilterEditor({ rules, fields, onChange, depth = 0, compact = false }: EditorProps) {
    const [editing, setEditing] = useState<number | null>(null);
    const update = (index: number, rule: SavedFilter) => onChange(rules.map((current, i) => i === index ? rule : current));
    const add = (rule: SavedFilter) => {
        setEditing(rules.length);
        onChange([...rules, rule]);
    };
    const remove = (index: number) => {
        setEditing(null);
        onChange(rules.filter((_, i) => i !== index));
    };
    const editor = (rule: SavedFilter, index: number) => 'logic' in rule
        ? <GroupFields rule={rule} fields={fields} depth={depth} compact={compact} onChange={value => update(index,value)}/>
        : <LeafEditor rule={rule} fields={fields} onChange={value => update(index,value)}/>;
    const buttons = <>
        <Button type="button" variant="outline" size="sm" onClick={() => add(leaf())}>
            <Plus className="size-3.5" aria-hidden="true"/> Add filter
        </Button>
        {depth < 6 && <Button type="button" variant="ghost" size="sm" onClick={() => add({ logic: 'or', conditions: [leaf()] })}>Add group</Button>}
    </>;

    if (compact) return <div className="min-w-0 space-y-2">
        <div role="group" className="flex flex-wrap items-center gap-2" aria-label="Active filters">
            {rules.map((rule, index) => {
                const label = ruleLabel(rule);
                return <div key={index} className="inline-flex max-w-full min-w-0 items-center rounded-full border border-border bg-muted">
                    <button type="button" aria-expanded={editing === index} title={label} onClick={() => setEditing(editing === index ? null : index)}
                        className="min-w-0 truncate rounded-s-full px-3 py-1.5 text-sm hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                        {label}
                    </button>
                    <button type="button" aria-label={'Remove '+label} onClick={() => remove(index)}
                        className="shrink-0 rounded-e-full p-2 text-muted-foreground hover:bg-accent hover:text-destructive focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                        <X className="size-3.5" aria-hidden="true"/>
                    </button>
                </div>;
            })}
            {buttons}
        </div>
        {editing !== null && rules[editing] && <div key={editing} className="max-w-lg rounded-lg border border-border bg-background p-3">
            {editor(rules[editing], editing)}
        </div>}
    </div>;

    return <div className="space-y-3">
        {rules.map((rule, index) => <div key={index} className="flex items-start gap-2 rounded-md border border-border p-3">
            {'logic' in rule ? <details className="min-w-0 flex-1" onToggle={({currentTarget})=>{
                if(!currentTarget.open && currentTarget.querySelector(':invalid')) currentTarget.open=true;
            }}>
                <summary className="cursor-pointer">{ruleLabel(rule)}</summary>
                <div className="mt-3">{editor(rule,index)}</div>
            </details> : editor(rule,index)}
            <Button type="button" aria-label="Remove filter" variant="ghost" size="sm" onClick={() => remove(index)}>Remove</Button>
        </div>)}
        <div className="flex flex-wrap gap-2">{buttons}</div>
    </div>;
}
