import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function ColumnProportionsControl({value, onChange}: {
  value?: number | null;
  onChange: (value: number | null) => void;
}) {
  const id = useId();
  const original = value == null ? '' : String(value);
  const [draft, setDraft] = useState(original);
  const first = Number(draft);
  const valid = draft !== '' && Number.isInteger(first) && first > 0 && first < 100;

  function commit() {
    if (draft === original) return;
    if (draft === '' || valid) onChange(draft === '' ? null : first);
    else setDraft(original);
  }

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Column proportions</legend>
      <div className="flex items-center gap-2">
        <Label htmlFor={id}>First column (%)</Label>
        <Input id={id} type="number" min={1} max={99} step={1} placeholder="Auto"
          className="w-20" value={draft} aria-describedby={id + '-help'}
          onChange={event => setDraft(event.target.value)} onBlur={commit}
          onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
        {valid && <output htmlFor={id} className="text-xs">Second: {100 - first}%</output>}
      </div>
      <p id={id + '-help'} className="text-xs text-muted-foreground">
        Columns stack below 1024 px. Clear the percentage to use the original layout.
      </p>
    </fieldset>
  );
}
