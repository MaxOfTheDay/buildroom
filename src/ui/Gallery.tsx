import { PlaneHandle } from './components/plane-handle';
import { AXIS_COLOR } from '../viewport/section';
import { PointerChip } from './components/pointer-chip';
import { ExternalLink } from './components/external-link';
import * as React from 'react';
import { ChevronDown, Moon, Redo2, Sun, Undo2 } from 'lucide-react';
import { Badge } from '@/ui/components/badge';
import { Button } from '@/ui/components/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/ui/components/collapsible';
import { Input } from '@/ui/components/input';
import { Kbd } from '@/ui/components/kbd';
import { Label } from '@/ui/components/label';
import { NumberField } from '@/ui/components/number-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select';
import { Separator } from '@/ui/components/separator';
import { IssueNote, SeverityCount, SeverityIcon } from '@/ui/components/severity';
import { ToggleGroup, ToggleGroupItem } from '@/ui/components/toggle-group';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/ui/components/tooltip';
import { ViewCube } from '@/ui/components/view-cube';
import { useTheme } from '@/ui/theme';
import { ToolPanel } from '@/ui/components/tool-panel';
import { ListRow, RowList } from '@/ui/components/list-row';
import { IssueGroup, IssueList, IssueRow } from '@/ui/components/issue-row';
import { Actions, AxisFields, CheckField, Disclosure, Field, Note, Section as PanelSection } from '@/ui/components/panel';

const SWATCHES = ['bg', 'panel', 'hover', 'field', 'line', 'line-strong', 'ink', 'muted', 'accent', 'accent-soft', 'accent-faint', 'accent-text', 'good', 'warn', 'bad', 'info', 'vp-bg', 'vp-panel'];

// the cube's camera turn for iso, front and top, as ViewCube.tsx computes it
const CUBE_VIEWS: [string, string][] = [
  ['iso', 'matrix3d(0.806,0.280,0.521,0,-0.591,0.382,0.710,0,0,-0.881,0.474,0,0,0,0,1)'],
  ['front', 'rotateX(90deg)'],
  ['top', 'none'],
];

/** Design-system gallery (open the app with ?ui). Every core component, with its states, in the current theme. */
export function Gallery() {
  const [theme, setTheme] = useTheme();
  const [x, setX] = React.useState(10);
  const [mode, setMode] = React.useState('move');
  const [open, setOpen] = React.useState(true);
  return (
    <TooltipProvider>
      <div className="min-h-full bg-background p-8 text-foreground">
        <div className="mb-8 flex items-start gap-4">
          <div className="flex-1">
            <h1 className="mb-1 text-xl font-semibold">Buildroom UI</h1>
            <p className="text-sm text-muted-foreground">Core components and their states. Rules in <code>docs/design-system.md</code>, tokens in <code>src/ui/tokens.css</code>.</p>
          </div>
          <Button variant="outline" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun /> : <Moon />}{theme === 'dark' ? 'Light' : 'Dark'} theme
          </Button>
        </div>

        <Section title="Tokens">
          {SWATCHES.map((t) => (
            <div key={t} className="flex w-24 flex-col gap-1 text-xs">
              <div className="h-10 rounded-md border" style={{ background: `var(--${t})` }} />
              <code className="text-muted-foreground">--{t}</code>
            </div>
          ))}
        </Section>

        <Section title="Button" note="Default 32 px; sm 28 px for dense rows. Outline is the default; primary is opt-in, one in view.">
          <Button variant="primary">Primary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <span className="muted">Copy 3 of 12 · <Button variant="quiet" size="inline">Select all copies</Button></span>
          <Button variant="destructive">Delete</Button>
          <Button variant="outline" aria-pressed="true">Pressed</Button>
          <Button variant="primary" disabled>Disabled</Button>
          <Button size="sm" variant="outline">Small</Button>
          <Tooltip>
            <TooltipTrigger asChild><Button size="icon" variant="outline" aria-label="Undo"><Undo2 /></Button></TooltipTrigger>
            <TooltipContent>Undo move <Kbd>Ctrl+Z</Kbd></TooltipContent>
          </Tooltip>
          <Button size="icon" variant="outline" aria-label="Redo" disabled><Redo2 /></Button>
        </Section>

        <Section title="Input states" note="One look for every field (.ui-control): quiet fill at rest, border on hover, sunken + accent while editing, red when invalid, bare value when read-only, no fill when disabled. Drag sideways on X to scrub.">
          <div className="grid w-[520px] grid-cols-3 items-center gap-1.5 text-xs text-muted-foreground">
            <span>Rest</span><span>Invalid</span><span>Read-only</span>
            <NumberField label="State rest" prefix="X" value={12.5} onCommit={() => {}} />
            <Input aria-label="State invalid" aria-invalid="true" defaultValue="12,5,1" />
            <NumberField label="State read-only" unit="mm" value={340} readOnly onCommit={() => {}} />
            <span>Mixed</span><span>Disabled</span><span>Text</span>
            <NumberField label="State mixed" unit="mm" value={NaN} placeholder="Mixed" onCommit={() => {}} />
            <NumberField label="State disabled" unit="%" value={100} disabled onCommit={() => {}} />
            <Input aria-label="State text" defaultValue="SN-001" />
          </div>
        </Section>

        <Section title="Number field" note="Commit on Enter or blur, Esc reverts, ↑/↓ steps (Shift ×10, Alt ×0.1), arithmetic like 120/3. Hover an invalid field for its message.">
          <div className="grid w-[520px] grid-cols-[64px_repeat(3,1fr)] items-center gap-1.5 text-xs text-muted-foreground">
            <span />
            <span className="text-center">X</span><span className="text-center">Y</span><span className="text-center">Z</span>
            <span>Centre</span>
            <NumberField label="Centre X" unit="mm" value={x} onCommit={setX} />
            <NumberField label="Centre Y" unit="mm" value={NaN} placeholder="Mixed" onCommit={() => {}} />
            <NumberField label="Centre Z" unit="mm" value={0} min={0} max={600} onCommit={() => {}} />
            <span>Scale</span>
            <NumberField label="Scale X" unit="%" value={100} min={1} onCommit={() => {}} />
            <NumberField label="Scale Y" unit="%" value={100} onCommit={() => {}} disabled />
            <span />
          </div>
          <p className="w-full text-xs text-muted-foreground">Committed X: {x}</p>
        </Section>

        <Section title="Input and select">
          <div className="flex w-64 flex-col gap-1.5">
            <Label htmlFor="g-name">Build name</Label>
            <Input id="g-name" placeholder="Untitled build" />
          </div>
          <div className="flex w-64 flex-col gap-1.5">
            <Label htmlFor="g-bad">Label text</Label>
            <Input id="g-bad" aria-invalid="true" defaultValue="Too long for the part" />
          </div>
          <div className="flex w-64 flex-col gap-1.5">
            <Label>Machine</Label>
            <Select defaultValue="generic">
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="generic">Generic SLS</SelectItem>
                <SelectItem value="p396">EOS P 396</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </Section>

        <Section title="Toggle group" note="Mutually exclusive modes (gizmo, view). Pressed = selected fill, not primary fill.">
          <ToggleGroup type="single" variant="outline" value={mode} onValueChange={(v) => v && setMode(v)}>
            <ToggleGroupItem value="move">Move <Kbd>W</Kbd></ToggleGroupItem>
            <ToggleGroupItem value="rotate">Rotate <Kbd>E</Kbd></ToggleGroupItem>
            <ToggleGroupItem value="scale">Scale <Kbd>R</Kbd></ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup type="single" size="sm" defaultValue="solid">
            <ToggleGroupItem value="solid">Solid</ToggleGroupItem>
            <ToggleGroupItem value="issues">Issues</ToggleGroupItem>
            <ToggleGroupItem value="thickness">Thickness</ToggleGroupItem>
          </ToggleGroup>
        </Section>

        <Section title="Issue states" note="Shape + colour per severity (Carbon status indicators). Errors block Validate; warnings and info do not.">
          <div className="flex basis-full items-center gap-3 text-sm">
            <SeverityIcon severity="error" /> Error <SeverityIcon severity="warning" /> Warning <SeverityIcon severity="info" /> Info
          </div>
          <div className="flex basis-full items-center gap-2">
            <SeverityCount severity="error" count={3} /><SeverityCount severity="warning" count={12} /><SeverityCount severity="info" count={1} />
          </div>
          <div className="flex w-full max-w-xl flex-col gap-2">
            <IssueNote severity="error" title="Open edges on Bracket_L_v3" action={<Button size="sm">Repair</Button>} onDismiss={() => {}}>
              24 edges are not closed. The part cannot be printed until they are.
            </IssueNote>
            <IssueNote severity="warning" title="Thin wall on Clip_A">0.6 mm at the tab; the material minimum is 0.8 mm.</IssueNote>
            <IssueNote severity="info">Build volume unknown for this machine. Set it in the Machine stage.</IssueNote>
          </div>
        </Section>

        <Section title="Rows" note="ListRow / RowList: the hover fill means the whole row is the target; chevron, ⓘ and fix are their own buttons. One Tab stop per list, arrows inside, Right/Left open and close. Rows at rest, hovered elsewhere, partly selected, selected, a fact (no fill).">
          <div className="flex w-full max-w-xl flex-col gap-3">
            <RowList aria-label="Row states">
              <ListRow className="issue-row" onActivate={() => {}}><button type="button" data-row-main className="issue-row-title">At rest</button></ListRow>
              <ListRow className="issue-row" hovered onActivate={() => {}}><button type="button" data-row-main className="issue-row-title">Hovered in the 3D view</button></ListRow>
              <ListRow className="issue-row" partly onActivate={() => {}}><button type="button" data-row-main className="issue-row-title">Partly selected</button></ListRow>
              <ListRow className="issue-row" selected onActivate={() => {}}><button type="button" data-row-main className="issue-row-title">Selected</button></ListRow>
              <ListRow className="issue-row"><span className="issue-row-title">A fact: no fill, no click</span></ListRow>
            </RowList>
            <IssueList aria-label="Issue rows">
              <IssueRow severity="error" title="Open edges" part="Bracket" detail="8 edges · 1 hole" hint="Why it matters." onShow={() => {}} action={<Button variant="outline" size="xs">Repair</Button>} />
              <IssueGroup severity="warning" title="Thin walls" summary="2 parts" hint="Why it matters." open={false} onOpenChange={() => {}}>{null}</IssueGroup>
            </IssueList>
          </div>
        </Section>
        <Section title="Panel layout" note="Section, Field, AxisFields, CheckField, Disclosure, Actions, Note (src/ui/components/panel.tsx). Every pane is built from these; at 240 px the axis label sits above its fields.">
          {[240, 340].map((w) => (
            <div key={w} className="flex flex-col gap-3 rounded-md border bg-card p-3" style={{ width: w }}>
              <PanelSection title="Transform" hint="Numeric input for the gizmo.">
                <AxisFields label="Position" unit="mm">{['X', 'Y', 'Z'].map((a, k) => <NumberField key={a} prefix={a} label={`Position ${a}`} value={[84.77, -55, 0][k]} onCommit={() => {}} />)}</AxisFields>
                <Disclosure label="Scale this copy only"><CheckField id={`g-uniform-${w}`} label="Uniform scale" checked onCheckedChange={() => {}} /></Disclosure>
                <Actions><Button size="sm">Drop to plate</Button></Actions>
              </PanelSection>
              <PanelSection title="Wall thickness">
                <Field label="Minimum wall" htmlFor={`g-wall-${w}`} hint="A starting point."><NumberField id={`g-wall-${w}`} label="Minimum wall" unit="mm" value={0.8} onCommit={() => {}} /></Field>
                <Field label="Size" wide>59.5 × 60 × 74.6 mm</Field>
                <Note>Measuring walls…</Note>
              </PanelSection>
            </div>
          ))}
        </Section>

        <Section title="Tool panel" note="Every operation with parameters (Cut, Scale part, Label): settings scroll, the live preview's one line and Cancel / Apply stay pinned. Enter applies, Esc cancels. Shown ready, computing and blocked.">
          {([['Cutting Knob at Z = 12.5 mm into bottom and top (highlighted). Every copy is cut.', false, false], [undefined, true, false], ['Enter a percentage to see the result.', false, true]] as const).map(([status, busy, off], k) => (
            <div key={k} className="flex h-64 w-64 flex-col rounded-md border bg-card p-3">
              <ToolPanel status={status} busy={busy} applyDisabled={off} onApply={() => {}} onCancel={() => {}}>
                <PanelSection title="Cut part" titleHidden>
                  <Field label="Plane at Z"><NumberField label="Plane" unit="mm" value={12.5} onCommit={() => {}} /></Field>
                  <Field label="Bottom" wide>40 × 40 × 12.5 mm</Field>
                  <Field label="Top" wide>40 × 40 × 12.5 mm</Field>
                </PanelSection>
              </ToolPanel>
            </div>
          ))}
        </Section>

        <Section title="Badge and separator">
          <Badge>New</Badge><Badge variant="secondary">3MF</Badge><Badge variant="outline">Unverified</Badge>
          <Separator orientation="vertical" className="h-6" />
          <span className="text-sm text-muted-foreground">Shortcut <Kbd>⌘K</Kbd></span>
        </Section>

        <Section title="External link" note="The only link in the app (ExternalLink): opens beside Buildroom, never in its window; the arrow says so before the click. Lint: br/no-raw-link.">
          <span className="text-sm text-muted-foreground">Build volume from <ExternalLink href="https://www.eos.info/">EOS datasheet</ExternalLink>.</span>
        </Section>

        <Section title="Collapsible" note="Issues tray, advanced parameters.">
          <Collapsible open={open} onOpenChange={setOpen} className="w-full max-w-xl rounded-lg border bg-card">
            <CollapsibleTrigger className="flex w-full items-center gap-2 px-4 py-2.5 text-left">
              <span className="text-sm font-semibold">Issues</span>
              <SeverityCount severity="error" count={3} />
              <ChevronDown className={`ml-auto size-4 text-muted-foreground transition-transform ${open ? '' : '-rotate-90'}`} />
            </CollapsibleTrigger>
            <CollapsibleContent className="border-t px-4 py-3 text-sm text-muted-foreground">Click an issue to frame it in the viewport.</CollapsibleContent>
          </Collapsible>
        </Section>

        <Section title="View cube" note="Viewport corner. Turns with the camera; a face picks that view, a drag turns the camera. Shown here from three standard views.">
          {CUBE_VIEWS.map(([name, m]) => (
            <div key={name} className="rounded-md bg-vp p-6"><ViewCube rotation={m} onFace={() => {}} /></div>
          ))}
        </Section>

        <Section title="Pointer chip" note="Pick tools (Lay flat, Label): what a click does where the pointer is. Warning tone when the click works but the result is poor.">
          {([['Goes down', '5.1 cm²'], ['Click to place', '7.3 × 5 mm'], ['May tip over', 'its weight is not over this face', 'warn'], ['Crosses an edge', 'the text would break up', 'warn']] as const).map(([t, d, tone]) => (
            <div key={t} className="relative h-16 w-72 rounded-md bg-vp"><PointerChip x={0} y={0} text={t} detail={d} tone={tone} /></div>
          ))}
        </Section>

        <Section title="Plane handle" note="Section view and Cut: the knob drags the plane, the tag takes a typed value; dashed when the plane is off screen and the handle waits at the edge.">
          {([['Z', '23 mm', false, AXIS_COLOR.z], ['X', '41.5', false, AXIS_COLOR.x], ['Y', '-12', true, AXIS_COLOR.y]] as const).map(([a, v, pinned, color]) => (
            <div key={a} className="relative h-12 w-72 rounded-md bg-vp">
              <PlaneHandle x={24} y={24} color={color} axis={a} value={v} pinned={pinned} label={`${a} plane position`} now={0} onPress={() => {}} editor={(done) => <Button size="sm" onClick={done}>Done</Button>} />
            </div>
          ))}
        </Section>
      </div>
    </TooltipProvider>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mb-8 rounded-lg border bg-card p-5">
      <h2 className="mb-1 text-sm font-semibold">{title}</h2>
      {note && <p className="mb-3 text-xs text-muted-foreground">{note}</p>}
      <div className={`flex flex-wrap items-center gap-3 ${note ? '' : 'mt-3'}`}>{children}</div>
    </section>
  );
}
