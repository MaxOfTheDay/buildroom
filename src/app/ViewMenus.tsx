import { ChevronDown } from 'lucide-react';
import { useIssues, setDraw, setColour } from '../core/issues/store';
import { DRAW_STYLES, COLOUR_SOURCES, drawStyle, colourSource, HEIGHT_RAMP } from '../viewport/view-modes';
import { Icon } from '../ui/icons';
import { Button } from '../ui/components/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../ui/components/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { HEAT_LEGEND } from '../viewport/heatmap';
import { useSettings } from '../core/settings';
import { useScene } from '../core/model/store';
import { fmtLen, fmtLength } from '../core/units';

const TRIGGER = 'h-7 gap-1.5 rounded-md px-2 text-xs font-medium text-vp-ink hover:bg-vp-line hover:text-white data-[state=open]:bg-vp-line';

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
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" aria-label={`${label}: ${value}`} className={TRIGGER}>{icon}<span>{value}</span><ChevronDown className="size-3 opacity-70" /></Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" side="bottom" sideOffset={6} className="w-56" aria-label={label}>
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={current} onValueChange={onPick}>
          {items.map((it) => (
            <DropdownMenuRadioItem key={it.id} value={it.id} aria-description={it.hint}>{it.icon}{it.label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The legend for the current colour source, bottom left of the viewport. */
export function ColourLegend() {
  const colour = useIssues((s) => s.colour);
  const minWall = useIssues((s) => s.minWall);
  const measuring = useIssues((s) => s.measuring);
  const counts = useIssues((s) => s.counts);
  // highlighted triangles: every issue's while none is focused, else the focused one's (viewport/bind.ts)
  const focusedArea = useIssues((s) => s.issues.some((i) => !!i.location?.triangles?.length && (!s.focused || s.focused === i.id)));
  const selected = useScene((s) => s.selection.length > 0);
  useSettings((s) => s.displayUnits); // lengths follow the mm/inch setting
  if (colour === 'issues') {
    // only the colours on screen now: a legend entry for a colour nobody can see is one more thing to read
    const shown = [
      counts.error > 0 && ['var(--vp-error-tint)', 'Error'],
      counts.warning > 0 && ['var(--vp-warning-tint)', 'Warning'],
      focusedArea && ['var(--vp-affected)', 'Affected area'],
      selected && ['var(--vp-selected)', 'Selected'],
    ].filter((e): e is [string, string] => !!e);
    return shown.length ? <div className="vp-legend">{shown.map(([c, t]) => <span key={t}><i style={{ background: c }} />{t}</span>)}</div> : null;
  }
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
