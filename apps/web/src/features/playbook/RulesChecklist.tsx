'use client';
import { useEffect, useState } from 'react';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { Button, Checkbox, IconButton, Input, Panel, toast } from '@/components/ui';

/**
 * The trader's own rules. Read mode = a pre-trade checklist (ticks are per trading day, kept on this
 * device). Edit mode = add / reword / reorder / delete; saved to settings.ui.playbookRules.
 */
export function RulesChecklist({ rules, day, onSave }: { rules: string[]; day: string; onSave: (rules: string[]) => Promise<unknown> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>(rules);
  const [adding, setAdding] = useState('');
  const [saving, setSaving] = useState(false);
  const [checked, setChecked] = useLocalStorage<number[]>(`kz-playbook-checks:${day}`, []);

  useEffect(() => {
    if (!editing) setDraft(rules);
  }, [rules, editing]);

  const done = rules.filter((_, i) => checked.includes(i)).length;

  const save = async () => {
    const clean = draft.map((r) => r.trim()).filter(Boolean);
    setSaving(true);
    try {
      await onSave(clean);
      setChecked([]);
      setEditing(false);
      toast({ title: 'Rules saved' });
    } finally {
      setSaving(false);
    }
  };

  const move = (i: number, d: -1 | 1) =>
    setDraft((xs) => {
      const j = i + d;
      if (j < 0 || j >= xs.length) return xs;
      const n = xs.slice();
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  return (
    <Panel
      title="My rules"
      meta={editing ? `${draft.length}` : `${done}/${rules.length} today`}
      flush
      actions={
        editing ? (
          <>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={save} loading={saving}>
              Save rules
            </Button>
          </>
        ) : (
          <>
            {done ? (
              <Button size="sm" variant="ghost" onClick={() => setChecked([])}>
                Clear
              </Button>
            ) : null}
            <IconButton size="sm" icon="edit" label="Edit rules" onClick={() => setEditing(true)} />
          </>
        )
      }
    >
      {editing ? (
        <div className="flex flex-col">
          <ol className="flex flex-col">
            {draft.map((r, i) => (
              <li key={i} className="flex items-center gap-1 px-3 py-1 hairline-b">
                <span className="num w-5 shrink-0 text-11 text-faint">{i + 1}</span>
                <Input size="sm" className="min-w-0 flex-1" aria-label={`Rule ${i + 1}`} value={r} onChange={(e) => setDraft((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))} />
                <IconButton size="sm" icon="chevron-up" label="Move up" disabled={i === 0} onClick={() => move(i, -1)} />
                <IconButton size="sm" icon="chevron-down" label="Move down" disabled={i === draft.length - 1} onClick={() => move(i, 1)} />
                <IconButton size="sm" icon="trash" label={`Delete rule ${i + 1}`} onClick={() => setDraft((xs) => xs.filter((_, j) => j !== i))} />
              </li>
            ))}
          </ol>
          <form
            className="flex gap-2 px-3 py-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!adding.trim()) return;
              setDraft((xs) => [...xs, adding.trim()]);
              setAdding('');
            }}
          >
            <Input size="sm" className="min-w-0 flex-1" placeholder="Add a rule" value={adding} onChange={(e) => setAdding(e.target.value)} />
            <Button size="sm" type="submit" icon="plus" disabled={!adding.trim()}>
              Add
            </Button>
          </form>
        </div>
      ) : rules.length ? (
        <ol className="flex flex-col">
          {rules.map((r, i) => (
            <li key={`${i}-${r}`} className="px-3 py-1.5 hairline-b last:shadow-none">
              <Checkbox
                className="items-start text-13 [&>span:first-child]:mt-[3px]"
                checked={checked.includes(i)}
                onChange={(on) => setChecked((c) => (on ? [...new Set([...c, i])] : c.filter((x) => x !== i)))}
                label={<span className={checked.includes(i) ? 'text-muted' : 'text-text'}>{r}</span>}
              />
            </li>
          ))}
        </ol>
      ) : (
        <div className="px-3 py-4">
          <p className="text-13 font-medium">No rules yet.</p>
          <p className="text-12 text-muted">Write the rules you trade by. They show here as a checklist you tick before each session.</p>
          <Button size="sm" className="mt-2" icon="plus" onClick={() => setEditing(true)}>
            Add rules
          </Button>
        </div>
      )}
      {!editing && rules.length ? <p className="px-3 py-2 text-11 text-faint hairline-t">Tick before the session. Ticks reset each trading day.</p> : null}
    </Panel>
  );
}
