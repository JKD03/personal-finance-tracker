import { useEffect, useState } from 'react';
import { GlassDialog } from './ui/dialog';
import { Button, Field, Input, Segmented, Select } from './ui/primitives';
import { errorMessage, useApp } from '../lib/store';
import { createCategory, createInvestment, updateInvestment } from '../lib/db/repo';
import type { Currency, Investment, UnitType } from '../lib/types';
import { isValidISODate } from '../lib/format';

const PALETTE = ['#0071E3', '#5E5CE6', '#34C759', '#FF9F0A', '#FF375F', '#30B0C7', '#AF52DE', '#C9A227', '#64D2FF', '#8E8E93'];

export function AddInvestmentDialog({ open, onOpenChange, onCreated, editing }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated?: (id: number) => void; editing?: Investment | null }) {
  const { dataset, mutate, toast } = useApp();
  const cats = dataset.categories.filter((c) => !c.archived || c.id === editing?.categoryId);
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [newCat, setNewCat] = useState('');
  const [newCatKind, setNewCatKind] = useState<'market' | 'fixed'>('market');
  const [currency, setCurrency] = useState<Currency>('INR');
  const [unitType, setUnitType] = useState<UnitType>('currency');
  const [inception, setInception] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? '');
    setCategoryId(String(editing?.categoryId ?? cats.find((c) => c.name === 'Other Assets')?.id ?? cats[0]?.id ?? ''));
    setCurrency(editing?.currency ?? 'INR');
    setUnitType(editing?.unitType ?? 'currency');
    setInception(editing?.inceptionDate ?? '');
    setNotes(editing?.notes ?? '');
    setNewCat('');
  }, [open, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    if (!name.trim()) return toast({ tone: 'error', title: 'Enter an investment name' });
    if (inception && !isValidISODate(inception)) return toast({ tone: 'error', title: 'Start date is not valid' });
    setBusy(true);
    try {
      const id = await mutate(editing ? 'before-edit-investment' : null, async (p) => {
        let cat = Number(categoryId);
        if (categoryId === 'new') {
          if (!newCat.trim()) throw new Error('Enter a name for the new category.');
          cat = await createCategory(p.db, { name: newCat.trim(), color: PALETTE[dataset.categories.length % PALETTE.length], kind: newCatKind });
        }
        const input = { name, categoryId: cat, currency, unitType: currency === 'USD' ? 'currency' : unitType, inceptionDate: inception || null, notes: notes || null } as const;
        if (editing) {
          await updateInvestment(p.db, editing.id, input);
          return editing.id;
        }
        return createInvestment(p.db, input);
      });
      toast({ tone: 'success', title: editing ? `${name.trim()} updated` : `${name.trim()} added`, detail: editing ? undefined : 'It now appears in the Entry Sheet and every future snapshot.' });
      onCreated?.(id);
      onOpenChange(false);
    } catch (e) {
      toast({ tone: 'error', title: 'Could not save investment', detail: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassDialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? 'Edit investment' : 'Add investment'}
      description={editing ? 'Changes apply to how this holding is shown everywhere. Recorded values are not altered.' : 'New investments become available in every future snapshot.'}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Add investment'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-1">
        <Field label="Investment name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Index Fund" autoFocus onKeyDown={(e) => e.key === 'Enter' && submit()} />
        </Field>
        <Field label="Category">
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="new">+ New category…</option>
          </Select>
        </Field>
        {categoryId === 'new' && (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
            <Field label="New category name">
              <Input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="e.g. Real Estate" />
            </Field>
            <Segmented size="sm" value={newCatKind} onChange={setNewCatKind} options={[{ value: 'market', label: 'Market-linked' }, { value: 'fixed', label: 'Fixed return' }]} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-4">
          <Field label="Currency">
            <Segmented value={currency} onChange={setCurrency} options={[{ value: 'INR', label: '₹ INR' }, { value: 'USD', label: '$ USD' }]} />
          </Field>
          <Field label="Tracked as">
            <Segmented
              value={currency === 'USD' ? 'currency' : unitType}
              onChange={(v) => currency !== 'USD' && setUnitType(v)}
              options={[
                { value: 'currency', label: 'Amount' },
                { value: 'grams', label: 'Grams' },
                { value: 'units', label: 'Units' },
              ]}
            />
          </Field>
        </div>
        <Field label="Estimated start date (optional)" hint="Used only for the estimated since-inception XIRR. Leave blank if unknown.">
          <Input type="date" value={inception} onChange={(e) => setInception(e.target.value)} />
        </Field>
        <Field label="Notes (optional)">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Folio, account, SIP date…" />
        </Field>
      </div>
    </GlassDialog>
  );
}
