import { useEffect, useState } from 'react';
import { Bell, CandyCane, CircleDot, Cookie, Gift, Snowflake, Star, TreePine, type LucideIcon } from 'lucide-react';
import { loadSampleManifest, type SampleEntry, type SampleIcon } from '../io/samples';
import { loadSamples } from './samples';
import { Button } from '../ui/components/button';
import { Checkbox } from '../ui/components/checkbox';

const ICONS: Record<SampleIcon, LucideIcon> = { bauble: CircleDot, star: Star, tree: TreePine, snowflake: Snowflake, gingerbread: Cookie, bell: Bell, 'candy-cane': CandyCane, gift: Gift };

/** Import stage: built-in sample parts, clean and with planted issues, added through the normal import. */
export function SamplesSection({ compact = false }: { compact?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [samples, setSamples] = useState<SampleEntry[]>();
  const [failed, setFailed] = useState<string>();
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadSampleManifest().then((m) => setSamples(m.samples), (e: unknown) => setFailed(e instanceof Error ? e.message : String(e))); }, []);

  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
  const add = async () => {
    setBusy(true);
    const ok = await loadSamples(picked);
    setBusy(false);
    if (ok) setPicked([]);
  };
  const group = (g: SampleEntry['group']) => samples?.filter((s) => s.group === g) ?? [];

  // once real parts are in, the list folds into one button (the palette still offers every sample)
  if (compact && !expanded) {
    return (
      <section aria-label="Samples">
        <div className="toolrow"><Button variant="ghost" size="sm" onClick={() => setExpanded(true)}><Gift />Add samples…</Button></div>
      </section>
    );
  }

  return (
    <section>
      <div className="flex items-baseline justify-between gap-2">
        <h2>Samples</h2>
        {compact && <Button variant="ghost" size="xs" onClick={() => setExpanded(false)}>Hide</Button>}
      </div>
      <p className="muted">No files at hand? Add some Christmas parts. The ones with issues show what Inspect finds and repairs.</p>
      {failed && <p className="muted">{failed}</p>}
      {samples && ([['clean', 'Clean'], ['issues', 'With issues']] as const).map(([g, title]) => (
        <div key={g} className="samples">
          <h3>{title}</h3>
          <ul>
            {group(g).map((s) => {
              const Icon = ICONS[s.icon];
              return (
                <li key={s.id}>
                  <Checkbox id={`sample-${s.id}`} checked={picked.includes(s.id)} onCheckedChange={(v) => toggle(s.id, v === true)} />
                  <label htmlFor={`sample-${s.id}`}>
                    <span className="name"><Icon size={14} aria-hidden="true" />{s.name}</span>
                    <span className="desc">{s.description}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {samples && (
        <div className="toolrow">
          <Button variant="outline" disabled={!picked.length || busy} onClick={() => void add()}>
            {busy ? 'Adding…' : picked.length ? `Add ${picked.length} selected` : 'Add selected'}
          </Button>
          {picked.length > 0 && <Button variant="ghost" onClick={() => setPicked([])}>Clear</Button>}
        </div>
      )}
    </section>
  );
}
