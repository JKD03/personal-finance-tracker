import { Archive, ArchiveRestore, ArrowDown, ArrowUp, DatabaseBackup, FolderOpen, Pencil, Plus, RotateCcw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { errorMessage, useApp } from '../lib/store';
import { navigate } from '../lib/router';
import { reorderInvestments, setInvestmentArchived, setSnapshotRates, updateCategory } from '../lib/db/repo';
import { formatDate, formatGrams, formatUSD, parseNumberInput } from '../lib/format';
import type { AppInfo, BackupInfo } from '../lib/platform';
import type { Category, Investment } from '../lib/types';
import { Badge, Button, Card, Field, Input, Notice, PageHeader, Segmented, SectionTitle, Select, Switch } from '../components/ui/primitives';
import { ConfirmDialog, GlassDialog } from '../components/ui/dialog';
import { AddInvestmentDialog } from '../components/AddInvestmentDialog';
import { NewCategoryDialog } from './Portfolio';
import { ImportHistoryButton } from '../components/TrackerImport';
import { Dot } from '../components/shared';
import { buildHistoryWorkbook } from '../lib/export/xlsx';
import { cn } from '../components/ui/cn';

type Section = 'profile' | 'investments' | 'categories' | 'rates' | 'appearance' | 'backup' | 'data' | 'about';

export default function Settings({ param }: { param: string | null }) {
  const valid: Section[] = ['profile', 'investments', 'categories', 'rates', 'appearance', 'backup', 'data', 'about'];
  const [section, setSection] = useState<Section>(valid.includes(param as Section) ? (param as Section) : 'profile');
  useEffect(() => { if (valid.includes(param as Section)) setSection(param as Section); }, [param]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mx-auto max-w-[1100px]">
      <PageHeader eyebrow="Settings" title="Settings" />
      <div className="mb-6 overflow-x-auto">
        <Segmented
          value={section}
          onChange={(s) => { setSection(s); navigate('settings', s); }}
          options={[
            { value: 'profile', label: 'Profile & lock' },
            { value: 'investments', label: 'Investments' },
            { value: 'categories', label: 'Categories' },
            { value: 'rates', label: 'Exchange rates & valuation' },
            { value: 'appearance', label: 'Appearance' },
            { value: 'backup', label: 'Backup & restore' },
            { value: 'data', label: 'Import & export' },
            { value: 'about', label: 'About' },
          ]}
        />
      </div>
      {section === 'profile' && <ProfileSection />}
      {section === 'investments' && <InvestmentsSection />}
      {section === 'categories' && <CategoriesSection />}
      {section === 'rates' && <RatesSection />}
      {section === 'appearance' && <AppearanceSection />}
      {section === 'backup' && <BackupSection />}
      {section === 'data' && <DataSection />}
      {section === 'about' && <AboutSection />}
    </div>
  );
}

function InvestmentsSection() {
  const { dataset, mutate, toast, model } = useApp();
  const [editing, setEditing] = useState<Investment | null>(null);
  const [adding, setAdding] = useState(false);
  const list = dataset.investments;
  const move = async (idx: number, dir: -1 | 1) => {
    const ids = list.map((i) => i.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    await mutate(null, (p) => reorderInvestments(p.db, ids));
  };
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between p-6 pb-4">
        <SectionTitle className="mb-0" title="Investments" subtitle="The order here is the row order of the Entry Sheet. Archived investments keep their history." />
        <Button variant="primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add</Button>
      </div>
      <table className="w-full text-[13.5px]">
        <tbody>
          {list.map((inv, idx) => {
            const cat = model.categoryById.get(inv.categoryId);
            return (
              <tr key={inv.id} className={cn('border-t border-line/60', inv.archived && 'opacity-55')}>
                <td className="w-16 pl-4">
                  <div className="flex">
                    <button aria-label="Move up" onClick={() => move(idx, -1)} disabled={idx === 0} className="rounded p-1 text-ink3 hover:text-ink disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button aria-label="Move down" onClick={() => move(idx, 1)} disabled={idx === list.length - 1} className="rounded p-1 text-ink3 hover:text-ink disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                  </div>
                </td>
                <td className="h-12 px-3 font-medium"><span className="flex items-center gap-2.5"><Dot color={cat?.color ?? '#8E8E93'} />{inv.name}</span></td>
                <td className="px-3 text-ink2">{cat?.name}</td>
                <td className="px-3 text-ink2">{inv.currency}{inv.unitType !== 'currency' ? ` · ${inv.unitType}` : ''}</td>
                <td className="px-3">{inv.archived ? <Badge>Archived</Badge> : <Badge tone="pos">Active</Badge>}</td>
                <td className="px-4 text-right">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(inv)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      try {
                        await mutate(inv.archived ? null : 'before-archive', (p) => setInvestmentArchived(p.db, inv.id, !inv.archived));
                        toast({ tone: 'success', title: `${inv.name} ${inv.archived ? 'restored' : 'archived'}` });
                      } catch (e) {
                        toast({ tone: 'error', title: 'Failed', detail: errorMessage(e) });
                      }
                    }}
                  >
                    {inv.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />} {inv.archived ? 'Restore' : 'Archive'}
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <AddInvestmentDialog open={adding || !!editing} editing={editing} onOpenChange={(o) => { if (!o) { setAdding(false); setEditing(null); } }} />
    </Card>
  );
}

function CategoriesSection() {
  const { dataset, mutate, toast } = useApp();
  const [edit, setEdit] = useState<Category | null>(null);
  const [form, setForm] = useState({ name: '', color: '', kind: 'market' as 'market' | 'fixed' });
  const [creating, setCreating] = useState(false);
  const counts = new Map<number, number>();
  for (const i of dataset.investments) counts.set(i.categoryId, (counts.get(i.categoryId) ?? 0) + 1);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between p-6 pb-4">
        <SectionTitle className="mb-0" title="Categories" subtitle="Used for asset allocation. Fixed-return categories are checked for unexpected value drops." />
        <Button variant="primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New category</Button>
      </div>
      <table className="w-full text-[13.5px]">
        <tbody>
          {dataset.categories.map((c) => (
            <tr key={c.id} className={cn('border-t border-line/60', c.archived && 'opacity-55')}>
              <td className="h-12 px-6 font-medium"><span className="flex items-center gap-2.5"><Dot color={c.color} />{c.name}</span></td>
              <td className="px-3 text-ink2">{c.kind === 'fixed' ? 'Fixed return' : 'Market-linked'}</td>
              <td className="px-3 text-ink2">{counts.get(c.id) ?? 0} investments</td>
              <td className="px-3">{c.archived && <Badge>Archived</Badge>}</td>
              <td className="px-4 text-right">
                <Button size="sm" variant="ghost" onClick={() => { setEdit(c); setForm({ name: c.name, color: c.color, kind: c.kind }); }}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                <Button size="sm" variant="ghost" disabled={!c.archived && (counts.get(c.id) ?? 0) > 0} onClick={async () => { await mutate(null, (p) => updateCategory(p.db, c.id, { ...c, archived: !c.archived })); }}>
                  {c.archived ? 'Restore' : 'Archive'}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <GlassDialog
        open={!!edit}
        onOpenChange={(o) => !o && setEdit(null)}
        title="Edit category"
        width={420}
        footer={
          <>
            <Button onClick={() => setEdit(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={async () => {
                if (!edit) return;
                try {
                  await mutate(null, (p) => updateCategory(p.db, edit.id, { ...edit, ...form }));
                  setEdit(null);
                } catch (e) {
                  toast({ tone: 'error', title: 'Could not save', detail: errorMessage(e) });
                }
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Colour"><Input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="h-10 w-20 p-1" /></Field>
          <Field label="Type"><Segmented value={form.kind} onChange={(k) => setForm({ ...form, kind: k })} options={[{ value: 'market', label: 'Market-linked' }, { value: 'fixed', label: 'Fixed return' }]} /></Field>
        </div>
      </GlassDialog>
      <NewCategoryDialog open={creating} onOpenChange={setCreating} />
    </Card>
  );
}

function RatesSection() {
  const { model, mutate, toast } = useApp();
  const [edits, setEdits] = useState<Record<number, { usd: string; gold: string }>>({});
  const rows = [...model.totals].reverse();
  const val = (id: number, k: 'usd' | 'gold', fallback: number | null) => edits[id]?.[k] ?? (fallback === null ? '' : String(fallback));
  const save = async (snapId: number, usdRaw: string, goldRaw: string) => {
    const usd = usdRaw.trim() ? parseNumberInput(usdRaw) : null;
    const gold = goldRaw.trim() ? parseNumberInput(goldRaw) : null;
    if ((usdRaw.trim() && !(usd && usd > 0)) || (goldRaw.trim() && !(gold && gold > 0))) return toast({ tone: 'error', title: 'Rates must be positive numbers' });
    try {
      await mutate('before-rate-change', (p) => setSnapshotRates(p.db, snapId, usd, gold));
      setEdits((e) => { const n = { ...e }; delete n[snapId]; return n; });
      toast({ tone: 'success', title: 'Rates saved', detail: 'Totals and returns were recalculated.' });
    } catch (e) {
      toast({ tone: 'error', title: 'Could not save', detail: errorMessage(e) });
    }
  };
  return (
    <div className="space-y-4">
      <Notice title="Rates are never invented">
        Enter the USD→INR rate you want to use for each valuation date (for example from your broker statement). Snapshots without a rate keep USD holdings out of INR totals. A gold price per gram values gram holdings that have no INR value entered; gram holdings also need an INR cost to show profit.
      </Notice>
      <Card className="overflow-hidden">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="border-b border-line bg-bg3 text-[12px] text-ink2">
              <th className="h-10 px-5 text-left font-medium">Valuation date</th>
              <th className="px-3 text-right font-medium">USD holdings</th>
              <th className="px-3 text-right font-medium">USD → INR</th>
              <th className="px-3 text-right font-medium">Gold held</th>
              <th className="px-3 text-right font-medium">Gold ₹ / gram</th>
              <th className="px-5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const s = t.snapshot;
              const usd = val(s.id, 'usd', s.usdInr);
              const gold = val(s.id, 'gold', s.goldPerGram);
              const dirty = !!edits[s.id];
              return (
                <tr key={s.id} className="border-b border-line/60">
                  <td className="num h-12 px-5 font-medium">{formatDate(s.date)}</td>
                  <td className="num px-3 text-right text-ink2">{t.usdCurrent ? formatUSD(t.usdCurrent) : '—'}</td>
                  <td className="px-3 text-right"><Input value={usd} onChange={(e) => setEdits({ ...edits, [s.id]: { usd: e.target.value, gold } })} placeholder="not set" className="num ml-auto h-8 w-[110px] text-right" /></td>
                  <td className="num px-3 text-right text-ink2">{t.grams ? formatGrams(t.grams) : '—'}</td>
                  <td className="px-3 text-right"><Input value={gold} onChange={(e) => setEdits({ ...edits, [s.id]: { usd, gold: e.target.value } })} placeholder="not set" className="num ml-auto h-8 w-[110px] text-right" /></td>
                  <td className="px-5 text-right">{dirty && <Button size="sm" variant="primary" onClick={() => save(s.id, usd, gold)}>Save</Button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function AppearanceSection() {
  const { settings, updateSettings } = useApp();
  return (
    <Card className="divide-y divide-line/70 px-6 py-2">
      <div className="flex items-center justify-between gap-6 py-3">
        <div>
          <div className="text-[14px]">Theme</div>
          <div className="mt-0.5 text-[12.5px] text-ink2">Light is the default. Dark is optional.</div>
        </div>
        <Segmented value={settings.theme} onChange={(t) => updateSettings({ theme: t })} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
      </div>
      <Switch
        checked={settings.liquidGlass}
        onCheckedChange={(v) => updateSettings({ liquidGlass: v })}
        label="Liquid Glass effects"
        description="Live refraction, translucent panels and the moving wallpaper. Turn off for plain, solid surfaces."
      />
      <Switch checked={settings.reduceMotion} onCheckedChange={(v) => updateSettings({ reduceMotion: v })} label="Reduce motion" description="Turns off animations. Your Windows “Animation effects” setting is also respected." />
      <Switch checked={settings.showDecimals} onCheckedChange={(v) => updateSettings({ showDecimals: v })} label="Show paise in the Entry Sheet" description="Display two decimal places for every amount." />
    </Card>
  );
}

function BackupSection() {
  const { platform, settings, updateSettings, toast, reload, integrity } = useApp();
  const [list, setList] = useState<BackupInfo[]>([]);
  const [restore, setRestore] = useState<BackupInfo | null>(null);
  const [fileRestore, setFileRestore] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [del, setDel] = useState<BackupInfo | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = async () => platform && setList(await platform.backupList());
  useEffect(() => { refresh(); }, [platform]); // eslint-disable-line react-hooks/exhaustive-deps

  const backupNow = async () => {
    try {
      const b = await platform!.backupCreate('manual', false, settings.backupRetention);
      toast({ tone: 'success', title: 'Backup created', detail: b.name });
      refresh();
    } catch (e) {
      toast({ tone: 'error', title: 'Backup failed', detail: errorMessage(e) });
    }
  };

  return (
    <div className="space-y-6">
      <Card className="px-6 py-2">
        <div className="flex items-center gap-3 border-b border-line/70 py-4">
          <ShieldCheck className={cn('h-5 w-5', integrity?.ok ? 'text-pos' : 'text-warn')} />
          <div className="text-[14px]">{integrity?.ok ? 'Database integrity check passed at startup.' : `Integrity check: ${integrity?.integrity ?? 'not run'} · ${integrity?.foreignKeyViolations ?? 0} reference problems`}</div>
        </div>
        <Switch checked={settings.autoBackup} onCheckedChange={(v) => updateSettings({ autoBackup: v })} label="Automatic backups" description="A copy of the database is saved before every snapshot, import, correction, deletion or restore." />
        <div className="flex items-center justify-between gap-6 border-t border-line/70 py-3">
          <div>
            <div className="text-[14px]">Keep automatic backups</div>
            <div className="mt-0.5 text-[12.5px] text-ink2">Older automatic backups are removed. Manual backups are always kept.</div>
          </div>
          <Select value={String(settings.backupRetention)} onChange={(e) => updateSettings({ backupRetention: Number(e.target.value) })} className="w-[140px]">
            {[5, 10, 20, 30, 50, 100].map((n) => <option key={n} value={n}>{n} most recent</option>)}
          </Select>
        </div>
      </Card>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-6 pb-4">
          <SectionTitle className="mb-0" title="Backups" subtitle={`${list.length} saved on this computer`} />
          <div className="flex gap-2">
            {platform?.kind === 'desktop' && <Button onClick={async () => platform.reveal((await platform.info()).backupsDir)}><FolderOpen className="h-4 w-4" /> Open folder</Button>}
            <Button onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /> Restore from file…</Button>
            <Button variant="primary" onClick={backupNow}><DatabaseBackup className="h-4 w-4" /> Back up now</Button>
          </div>
        </div>
        <input ref={fileRef} type="file" accept=".db,.sqlite" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setFileRestore({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); e.target.value = ''; }} />
        <table className="w-full text-[13px]">
          <tbody>
            {list.length === 0 && <tr><td className="px-6 py-8 text-center text-ink2">No backups yet.</td></tr>}
            {list.map((b) => (
              <tr key={b.name} className="border-t border-line/60">
                <td className="num h-11 px-6">{b.created || b.name}</td>
                <td className="px-3 capitalize text-ink2">{b.reason.replace(/^before /, 'before ')}</td>
                <td className="px-3">{b.automatic ? <Badge>Automatic</Badge> : <Badge tone="accent">Manual</Badge>}</td>
                <td className="num px-3 text-right text-ink2">{(b.size / 1024).toFixed(0)} KB</td>
                <td className="px-4 text-right">
                  <Button size="sm" variant="ghost" onClick={() => setRestore(b)}><RotateCcw className="h-3.5 w-3.5" /> Restore</Button>
                  <Button size="sm" variant="ghost" onClick={() => setDel(b)}><Trash2 className="h-3.5 w-3.5" /></Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <ConfirmDialog
        open={!!restore || !!fileRestore}
        onOpenChange={(o) => { if (!o) { setRestore(null); setFileRestore(null); } }}
        title="Restore this backup?"
        description={<>Your current data will be replaced with {restore ? `the backup from ${restore.created}` : `“${fileRestore?.name}”`}. A safety backup of your current data is taken first, so this can be undone.</>}
        confirmLabel="Restore"
        onConfirm={async () => {
          try {
            const safety = restore ? await platform!.backupRestore(restore.name, settings.backupRetention) : await platform!.backupRestoreBytes(fileRestore!.bytes, settings.backupRetention);
            await reload();
            refresh();
            toast({ tone: 'success', title: 'Backup restored', detail: `Your previous data was saved as ${safety.name}.` });
          } catch (e) {
            toast({ tone: 'error', title: 'Restore failed — your data was not changed', detail: errorMessage(e) });
          }
        }}
      />
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title="Delete this backup file?"
        description={`${del?.name} will be permanently deleted from the backups folder. This cannot be undone.`}
        confirmLabel="Delete backup"
        destructive
        onConfirm={async () => { await platform!.backupDelete(del!.name); refresh(); }}
      />
    </div>
  );
}

function DataSection() {
  const { model, platform, toast } = useApp();
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card className="p-6">
        <SectionTitle title="Import" subtitle="Bring in historical snapshots from your Excel tracker (dates above Invested | Amount columns). Existing dates are never overwritten." />
        <ImportHistoryButton variant="primary" />
        <p className="mt-3 text-[12.5px] text-ink3">To fill only the current Entry Sheet from a workbook, use Import Excel on the Entry Sheet.</p>
      </Card>
      <Card className="p-6">
        <SectionTitle title="Export" subtitle="Complete valuation history in spreadsheet layout. It re-imports without loss." />
        <Button
          variant="primary"
          onClick={async () => {
            try {
              const wb = await buildHistoryWorkbook(model);
              const path = await platform!.saveExport('Valuation_History.xlsx', new Uint8Array(await wb.xlsx.writeBuffer()));
              toast({ tone: 'success', title: 'Exported', detail: path ?? 'Downloaded' });
            } catch (e) {
              toast({ tone: 'error', title: 'Export failed', detail: errorMessage(e) });
            }
          }}
        >
          Export valuation history (.xlsx)
        </Button>
        <p className="mt-3 text-[12.5px] text-ink3">More formats are under Reports. For a full copy of the database, use Backup & restore → Back up now.</p>
      </Card>
    </div>
  );
}

function AboutSection() {
  const { platform } = useApp();
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => { platform?.info().then(setInfo); }, [platform]);
  return (
    <div className="space-y-6">
      <Card className="p-6">
        <div className="text-[22px] font-semibold tracking-[-0.02em]">finance_tracker</div>
        <div className="text-[14px] text-ink2">Personal Wealth & Investment Analytics Platform · version {info?.version}</div>
        <dl className="mt-5 grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-[160px_minmax(0,1fr)]">
          <dt className="text-ink2">Data folder</dt><dd className="num break-all">{info?.dataDir}</dd>
          <dt className="text-ink2">Database</dt><dd className="num break-all">{info?.dbPath} {info ? `(${(info.dbSize / 1024).toFixed(0)} KB)` : ''}</dd>
          <dt className="text-ink2">Backups</dt><dd className="num break-all">{info?.backupsDir}</dd>
          <dt className="text-ink2">Exports</dt><dd className="num break-all">{info?.exportsDir}</dd>
        </dl>
        {platform?.kind === 'desktop' && info && (
          <Button className="mt-5" onClick={() => platform.reveal(info.dataDir)}>
            <FolderOpen className="h-4 w-4" /> Open data folder
          </Button>
        )}
      </Card>
      <Card className="p-6">
        <SectionTitle title="Privacy" />
        <ul className="space-y-1.5 text-[13.5px] text-ink2">
          <li>• All data stays on this computer, in the folder above. Nothing is uploaded.</li>
          <li>• No telemetry, analytics, accounts or connections to financial institutions.</li>
          <li>• Works fully offline. Financial data is never stored in browser storage.</li>
          <li>• finance_tracker runs only while its window is open — closing it ends the process.</li>
        </ul>
      </Card>
    </div>
  );
}

function ProfileSection() {
  const { auth, platform, refreshAuth, toast } = useApp();
  const [name, setName] = useState(auth?.name ?? '');
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const act = async (title: string, fn: () => Promise<void>) => {
    try {
      await fn();
      await refreshAuth();
      setCur('');
      setPw('');
      setAgain('');
      toast({ tone: 'success', title });
    } catch (e) {
      toast({ tone: 'error', title: 'Nothing was changed', detail: errorMessage(e) });
    }
  };
  const savePassword = () => {
    if (pw.length < 4) return toast({ tone: 'error', title: 'Use at least 4 characters' });
    if (pw !== again) return toast({ tone: 'error', title: 'The two passwords do not match' });
    act(auth?.protected ? 'Password changed' : 'Password lock is on', () => platform!.auth.setPassword(cur, pw));
  };
  return (
    <div className="grid items-start gap-6 md:grid-cols-2">
      <Card className="p-6">
        <SectionTitle title="Your name" subtitle="Used for the greeting." />
        <form className="flex gap-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) act('Name saved', () => platform!.auth.setName(name)); }}>
          <Input aria-label="Your name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <Button variant="primary" type="submit" disabled={!name.trim() || name.trim() === auth?.name}>Save name</Button>
        </form>
      </Card>
      <Card className="p-6">
        <SectionTitle title="Password lock" subtitle={auth?.protected ? 'On. finance_tracker asks for your password when it opens.' : 'Off. Set a password to lock finance_tracker when it opens.'} />
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); savePassword(); }}>
          {auth?.protected && <Field label="Current password"><Input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>}
          <Field label="New password" hint="There is no way to recover a forgotten password yet, so keep it somewhere safe."><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <Field label="New password again"><Input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" type="submit" disabled={!pw}>{auth?.protected ? 'Change password' : 'Turn on lock'}</Button>
            {auth?.protected && <Button type="button" disabled={!cur} onClick={() => act('Password lock is off', () => platform!.auth.setPassword(cur, null))}>Turn off lock</Button>}
          </div>
        </form>
      </Card>
    </div>
  );
}
