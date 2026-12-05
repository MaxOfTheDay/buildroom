import { useEffect, useState } from 'react';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { ChevronLeft, FileUp, Gift, LayoutGrid, Plus } from 'lucide-react';
import { loadSampleManifest, sampleUrl, type SampleEntry } from '../io/samples';
import { addSampleBuild, addSamples } from './samples';
import { fmtLength } from '../core/units';
import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { SeverityIcon } from '../ui/components/severity';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/popover';
import { Separator } from '../ui/components/separator';
import { Toggle } from '../ui/components/toggle';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { formatShortcut } from './palette-format';

/** Which view of the Add menu is open: closed, the three actions, or the sample parts gallery. */
type AddView = false | 'menu' | 'samples';
const addMenuStore = createStore<{ view: AddView }>()(() => ({ view: false }));
/** Open the Add menu (or straight into the sample gallery) from anywhere: the empty viewport, the palette. */
export const openAddMenu = (view: Exclude<AddView, false> = 'menu') => addMenuStore.setState({ view });
export const useAddMenuOpen = () => useStore(addMenuStore, (s) => s.view !== false);

/**
 * "Add" in the parts column: three actions (Import files…, Add sample build, Browse sample parts…).
 * Browsing swaps the menu for a compact thumbnail gallery in the same popover; Back returns.
 */
export function AddMenu({ openFiles }: { openFiles: () => void }) {
  const view = useStore(addMenuStore, (s) => s.view);
  const close = () => addMenuStore.setState({ view: false });
  const pick = (f: () => void) => () => { close(); f(); };
  return (
    <Popover open={view !== false} onOpenChange={(o) => addMenuStore.setState({ view: o ? 'menu' : false })}>
      <PopoverTrigger asChild>
        <Button size="xs" className="ml-auto"><Plus />Add</Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="bottom" className={view === 'samples' ? 'sample-popover p-0' : 'w-60 p-1.5'}>
        {view === 'samples' ? <SampleGallery onBack={() => addMenuStore.setState({ view: 'menu' })} onDone={close} /> : (
          <div className="add-menu" role="menu" aria-label="Add parts">
            <Button variant="ghost" size="sm" role="menuitem" onClick={pick(openFiles)}><FileUp />Import files…<Kbd className="ml-auto">{formatShortcut('Mod+O')}</Kbd></Button>
            <Separator className="my-1" />
            <Button variant="ghost" size="sm" role="menuitem" onClick={pick(() => void addSampleBuild())}><Gift />Add sample build</Button>
            <Button variant="ghost" size="sm" role="menuitem" onClick={() => addMenuStore.setState({ view: 'samples' })}><LayoutGrid />Browse sample parts…</Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Thumbnail cards, clean parts first, then parts with one planted issue each. Click cards to pick, then add them. */
function SampleGallery({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const [samples, setSamples] = useState<SampleEntry[]>();
  const [failed, setFailed] = useState<string>();
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => { loadSampleManifest().then((m) => setSamples(m.samples), (e: unknown) => setFailed(e instanceof Error ? e.message : String(e))); }, []);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const add = () => { const ids = samples!.filter((s) => picked.includes(s.id)).map((s) => s.id); onDone(); void addSamples(ids); };
  return (
    <div className="sample-gallery" aria-label="Sample parts">
      <header>
        <Button variant="ghost" size="icon-xs" aria-label="Back" onClick={onBack}><ChevronLeft /></Button>
        <h3 className="text-sm font-semibold">Sample parts</h3>
      </header>
      {failed && <p className="text-sm text-muted-foreground">{failed}</p>}
      <div className="sample-scroll">
      {samples && ([['clean', 'Ready to print'], ['issues', 'With an issue to fix']] as const).map(([g, title]) => (
        <section key={g} aria-label={title}>
          <h4 className="text-xs text-muted-foreground">{title}</h4>
          <div className="sample-grid">
            {samples.filter((s) => s.group === g).map((s) => (
              <Tooltip key={s.id}>
                <TooltipTrigger asChild>
                  <Toggle className="sample-card" pressed={picked.includes(s.id)} onPressedChange={() => toggle(s.id)} aria-label={s.name}
                    onDoubleClick={() => { onDone(); void addSamples([s.id]); }}>
                    <span className="thumb"><img src={sampleUrl(s.thumb)} alt="" loading="lazy" />{s.severity && <SeverityIcon severity={s.severity} className="badge" />}</span>
                    <span className="name text-xs">{s.name}</span>
                    <span className="meta text-xs text-muted-foreground">{s.format} · {fmtLength(Math.max(...s.size), 0)}</span>
                  </Toggle>
                </TooltipTrigger>
                <TooltipContent side="bottom">{s.description}</TooltipContent>
              </Tooltip>
            ))}
          </div>
        </section>
      ))}
      </div>
      <footer>
        <span className="text-xs text-muted-foreground">{picked.length ? `${picked.length} selected` : 'Pick one or more'}</span>
        <Button size="sm" disabled={!picked.length} onClick={add}>{picked.length > 1 ? `Add ${picked.length} parts` : 'Add part'}</Button>
      </footer>
    </div>
  );
}
