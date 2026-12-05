import { useEffect, useState } from 'react';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { ChevronLeft, Plus } from 'lucide-react';
import { loadSampleManifest, sampleUrl, type SampleEntry } from '../io/samples';
import { addSamples } from './samples';
import { fmtLength } from '../core/units';
import { Button } from '../ui/components/button';
import { SeverityIcon } from '../ui/components/severity';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '../ui/components/dropdown-menu';
import { Popover, PopoverAnchor, PopoverContent } from '../ui/components/popover';
import { Toggle } from '../ui/components/toggle';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { actionContext, actionIcon, actionState, actionsIn, labelOf, runAction } from './actions';
import { formatShortcut } from './palette-format';

/** Which view of the Add menu is open: closed, the menu of add actions, or the sample parts gallery. */
type AddView = false | 'menu' | 'samples';
const addMenuStore = createStore<{ view: AddView }>()(() => ({ view: false }));
/** Open the Add menu (or straight into the sample gallery) from anywhere: the empty viewport, the palette. */
export const openAddMenu = (view: Exclude<AddView, false> = 'menu') => addMenuStore.setState({ view });
export const useAddMenuOpen = () => useStore(addMenuStore, (s) => s.view !== false);

/**
 * "Add" in the parts column: the registry's 'add' actions (Import files…, Add sample build, Browse sample parts…).
 * Browsing opens a compact thumbnail gallery anchored to the same button; Back returns to the menu.
 */
export function AddMenu() {
  const view = useStore(addMenuStore, (s) => s.view);
  const set = (v: AddView) => addMenuStore.setState({ view: v });
  const c = actionContext();
  const items = view === 'menu' ? actionsIn('add').filter((a) => actionState(a.id, c).ok) : [];
  return (
    <Popover open={view === 'samples'} onOpenChange={(o) => { if (!o) set(false); }}>
      <DropdownMenu open={view === 'menu'} onOpenChange={(o) => { if (o) set('menu'); else if (addMenuStore.getState().view === 'menu') set(false); }} modal={false}>
        <PopoverAnchor asChild>
          <DropdownMenuTrigger asChild>
            <Button size="xs" variant="outline" className="ml-auto"><Plus />Add</Button>
          </DropdownMenuTrigger>
        </PopoverAnchor>
        {/* the gallery takes focus when Browse opens it; don't pull focus back to the button */}
        <DropdownMenuContent align="start" side="bottom" className="w-60" aria-label="Add parts" onCloseAutoFocus={(e) => { if (addMenuStore.getState().view === 'samples') e.preventDefault(); }}>
          {items.map((a, k) => [
            k === 1 && <DropdownMenuSeparator key="sep" />,
            <DropdownMenuItem key={a.id} onSelect={() => { if (a.id !== 'samples.browse') set(false); runAction(a.id, c); }}>
              {actionIcon(a, c)}{labelOf(a, c)}{a.keys && <DropdownMenuShortcut>{formatShortcut(a.keys)}</DropdownMenuShortcut>}
            </DropdownMenuItem>,
          ])}
        </DropdownMenuContent>
      </DropdownMenu>
      <PopoverContent align="start" side="bottom" className="sample-popover p-0">
        <SampleGallery onBack={() => set('menu')} onDone={() => set(false)} />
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
