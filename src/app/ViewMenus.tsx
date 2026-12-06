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
import type { Build } from '../core/model/types';
import { instanceBounds } from '../core/model/bounds';
import { meshes } from '../geometry/client';

const TRIGGER = 'h-7 gap-1.5 rounded-md px-2 text-xs font-medium text-vp-ink hover:bg-vp-line hover:text-white data-[state=open]:bg-vp-line';

/** A colour source's swatch: the picture of what that colour mode paints (menus, and the buttons that switch to it). */
export function Swatch({ bg }: { bg: string }) {
  return <i className="vp-swatch" aria-hidden="true" style={{ '--swatch': bg } as React.CSSProperties} />;
}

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
      icon={<Swatch bg={c.swatch} />}
      items={COLOUR_SOURCES.map((x) => ({ id: x.id, label: x.label, hint: x.hint, icon: <Swatch bg={x.swatch} /> }))}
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

/**
 * The key for the current colour source, docked under the view menus (top right, under Colour by): it explains
 * that choice, so it sits next to it, never over the parts at the bottom. It lists only colours on screen now,
 * and scales carry their numbers. Selection is an outline in every mode, so it is not a legend colour.
 */
export function ColourLegend() {
  const colour = useIssues((s) => s.colour);
  const minWall = useIssues((s) => s.minWall);
  const measuring = useIssues((s) => s.measuring > 0);
  const counts = useIssues((s) => s.counts);
  // highlighted triangles: every issue's while none is focused, else the focused one's (viewport/bind.ts)
  const focusedArea = useIssues((s) => s.issues.some((i) => !!i.location?.triangles?.length && (!s.focused || s.focused === i.id)));
  const top = useScene((s) => buildTop(s.build));
  useSettings((s) => s.displayUnits); // lengths follow the mm/inch setting
  let entries: React.ReactNode[] = [];
  if (colour === 'issues') {
    entries = [
      counts.error > 0 && <Key key="e" swatch="var(--vp-error-tint)">Error</Key>,
      counts.warning > 0 && <Key key="w" swatch="var(--vp-warning-tint)">Warning</Key>,
      focusedArea && <Key key="a" swatch="var(--vp-affected)">Affected area</Key>,
    ].filter(Boolean);
  } else if (colour === 'thickness') {
    entries = [
      <Key key="t" swatch={HEAT_LEGEND.thin}>Under {fmtLength(minWall, 2)}</Key>,
      <Key key="r" ramp={`linear-gradient(90deg, ${HEAT_LEGEND.lo}, ${HEAT_LEGEND.hi})`}>{fmtLen(minWall, 2)}–{fmtLength(minWall * 3, 2)}</Key>,
      <Key key="k" swatch={HEAT_LEGEND.hi}>Thicker</Key>,
      measuring && <Key key="m" swatch={HEAT_LEGEND.unknown}>Measuring…</Key>,
    ].filter(Boolean);
  } else if (colour === 'height') {
    entries = [<Key key="h" ramp={`linear-gradient(90deg, ${HEIGHT_RAMP.join(',')})`} before={fmtLen(0, 0)}>{fmtLength(top, 0)}</Key>];
  }
  if (!entries.length) return null;
  return <div className="vp-legend" role="note" aria-label={`${colourSource(colour).label} key`}>{entries}</div>;
}

function Key({ swatch, ramp, before, children }: { swatch?: string; ramp?: string; before?: React.ReactNode; children: React.ReactNode }) {
  return <span>{before}<i className={ramp ? 'ramp' : undefined} style={{ background: ramp ?? swatch }} />{children}</span>;
}

/** Top of the build (highest copy), as the height colouring uses it (viewport/bind.ts). */
function buildTop(build: Readonly<Build>): number {
  let top = 0;
  for (const i of Object.values(build.instances)) {
    const b = instanceBounds(meshes.info(build.parts[i.partId]?.meshId ?? ''), i.transform);
    if (b) top = Math.max(top, b.max[2]);
  }
  return Math.max(top, 1);
}
