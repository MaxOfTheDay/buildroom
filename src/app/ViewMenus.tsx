import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useIssues, setDraw, setColour } from '../core/issues/store';
import { DRAW_STYLES, COLOUR_SOURCES, drawStyle, colourSource, HEIGHT_RAMP } from '../viewport/view-modes';
import { Icon } from '../ui/icons';
import { Button } from '../ui/components/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { HEAT_LEGEND } from '../viewport/heatmap';
import { useSettings } from '../core/settings';
import { fmtLen, fmtLength } from '../core/units';

const TRIGGER = 'h-7 gap-1.5 rounded-md px-2 text-[12px] font-medium text-vp-ink hover:bg-vp-line hover:text-white data-[state=open]:bg-vp-line';

/** Display (draw style) and Colour by (colour source), each showing its current choice. Both read the view-mode registry. */
export function ViewMenus() {
  const draw = useIssues((s) => s.draw);
  const colour = useIssues((s) => s.colour);
  const d = drawStyle(draw), c = colourSource(colour);
  return <>
    <Menu label="Display" value={d.label}
      icon={<Icon name={d.icon} />}
      items={DRAW_STYLES.map((x) => ({ id: x.id, label: x.label, hint: x.hint, icon: <Icon name={x.icon} /> }))}
      current={draw} onPick={(id) => setDraw(id as typeof draw)} />
    <Menu label="Colour by" value={c.label}
      icon={<i className="vp-swatch" style={{ background: c.swatch }} />}
      items={COLOUR_SOURCES.map((x) => ({ id: x.id, label: x.label, hint: x.hint, icon: <i className="vp-swatch" style={{ background: x.swatch }} /> }))}
      current={colour} onPick={(id) => setColour(id as typeof colour)} />
  </>;
}

function Menu({ label, value, icon, items, current, onPick }: {
  label: string; value: string; icon: React.ReactNode; current: string; onPick(id: string): void;
  items: { id: string; label: string; hint: string; icon: React.ReactNode }[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" aria-label={`${label}: ${value}`} className={TRIGGER}>{icon}<span>{value}</span><ChevronDown className="size-3 opacity-70" /></Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" side="bottom" sideOffset={6} className="w-60 p-1.5">
        <div className="menu" role="menu" aria-label={label}>
          <div className="menu-label">{label}</div>
          {items.map((it) => (
            <button key={it.id} role="menuitemradio" aria-checked={it.id === current} title={it.hint} onClick={() => { setOpen(false); onPick(it.id); }}>
              {it.icon}{it.label}{it.id === current && <Check className="ml-auto size-3.5" />}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** The legend for the current colour source, bottom left of the viewport. */
export function ColourLegend() {
  const colour = useIssues((s) => s.colour);
  const minWall = useIssues((s) => s.minWall);
  const measuring = useIssues((s) => s.measuring);
  useSettings((s) => s.displayUnits); // lengths follow the mm/inch setting
  if (colour === 'issues') return <div className="vp-legend"><span><i style={{ background: 'var(--vp-error)' }} />Error</span><span><i style={{ background: 'var(--vp-warning)' }} />Warning</span><span><i style={{ background: 'var(--vp-problem)' }} />Problem area</span><span><i style={{ background: 'var(--vp-selected)' }} />Selected</span></div>;
  if (colour === 'thickness') return (
    <div className="vp-legend">
      <span><i style={{ background: HEAT_LEGEND.thin }} />Below {fmtLength(minWall, 2)}</span>
      <span><i style={{ width: 60, background: `linear-gradient(90deg, ${HEAT_LEGEND.lo}, ${HEAT_LEGEND.hi})` }} />{fmtLen(minWall, 2)} to {fmtLength(minWall * 3, 2)} and thicker</span>
      <span><i style={{ background: HEAT_LEGEND.unknown }} />{measuring ? 'Measuring…' : 'Not measured'}</span>
    </div>
  );
  if (colour === 'height') return <div className="vp-legend"><span>Plate<i style={{ width: 80, background: `linear-gradient(90deg, ${HEIGHT_RAMP.join(',')})` }} />Top of the build</span></div>;
  return null;
}
