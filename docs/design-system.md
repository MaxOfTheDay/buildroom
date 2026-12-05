# Buildroom design system

One page. Layout comes from the UX mockups (design canvas linked in the README); this page covers how things look and behave.
See it live: open the app with `?ui` (gallery of every component and state, both themes).

## Stack

- **shadcn/ui** components, copied into `src/ui/components/` (we own the code; edit freely). Built on **Radix UI** primitives, styled with **Tailwind v4**.
- **IBM Carbon** is the reference for dense panels, numeric input and status/issue states. We borrow patterns, not the Carbon library.
- New shadcn component: copy it from the shadcn registry into `src/ui/components/`, then apply the density rules below. `components.json` holds the aliases.

## Tokens

All values live in `src/ui/tokens.css`. `src/ui/theme.css` only maps them onto shadcn/Tailwind names; never put a colour there or in a component.

| Token | Use | Tailwind |
|---|---|---|
| `--bg` | App background, gaps between panels | `bg-background` |
| `--panel` | Top bar, rail, context panel, tray, cards, popovers | `bg-card` |
| `--hover` | Hover fill for rows, ghost/outline controls | `bg-accent` |
| `--field` / `--field-border` | Input fill (sunken) and border (≥ 3:1) | `bg-field` / `border-input` |
| `--line` / `--line-soft` / `--line-strong` | Panel borders / dividers inside a panel / emphasis | `border-border` |
| `--ink` / `--muted` | Primary / secondary text (labels, units, hints) | `text-foreground` / `text-muted-foreground` |
| `--accent` / `--on-accent` | Primary action fill and its text | `bg-primary text-primary-foreground` |
| `--accent-soft` / `--accent-ink` | Selected or pressed fill and its text | `bg-selected text-selected-foreground` |
| `--accent-text` | Accent used as text or icon on a panel (links, active stage) | `text-accent-text` |
| `--bad`, `--warn`, `--info`, `--good` (+ `-soft`/`-bg`) | Issue states, results | `text-bad`, `bg-bad-soft`, … |
| `--vp-*` | Viewport and its overlays; identical in both themes | `bg-vp`, `text-vp-ink`, … |

- **Themes:** dark is the default; light is the original mockup look. The toggle sits in the top bar and is remembered (`src/ui/theme.ts`). Dark follows Carbon g100 layering: background < panel < hover; borders get lighter, never darker.
- **Contrast is tested:** `test/ui/contrast.test.ts` checks every text pair at ≥ 4.5:1 and control borders at ≥ 3:1, in both themes. A new token pair in use gets a line in that test.
- **Type:** Inter 14 px base, 12–13 px in dense panels, 15 px section headings. Tabular figures everywhere numbers appear.
- **Radius:** 6 px controls (`rounded-md`), 8–10 px cards and panels.

## Core components

| Component | File | Use |
|---|---|---|
| Button | `button.tsx` | `default` = the one primary action in a panel. `outline` for other actions, `ghost` in toolbars, `destructive` only where nothing can be undone. `aria-pressed` for on/off buttons. |
| NumberField | `number-field.tsx` | Every numeric parameter. Commits on Enter/blur (one command per edit), Esc reverts, ↑/↓ steps (Shift ×10, Alt ×0.1), accepts `12,5` and `120/3`. Unit inside the field. `NaN` + `placeholder="Mixed"` for multi-selections. |
| Input, Label | `input.tsx`, `label.tsx` | Text entry. Always labelled (visible label or `aria-label`). |
| Select | `select.tsx` | Choosing one of a short list (machine, material). |
| ToggleGroup | `toggle-group.tsx` | Mutually exclusive modes (gizmo W/E, viewport overlays). Pressed = selected fill, not primary fill. Joined (default `spacing={0}`): items overlap by 1px and the pressed one is raised, so its frame is whole; never style item borders per use. A group that may wrap uses `spacing={1}` (a joined row cannot wrap cleanly). |
| Checkbox | `checkbox.tsx` | Independent on/off options (uniform scale). |
| Tooltip, Kbd | `tooltip.tsx`, `kbd.tsx` | Icon buttons always get a tooltip naming the action and its shortcut. Wrap disabled buttons in a span so the tooltip still explains why. Tooltips let the pointer through and close when it leaves the trigger (only `Hint` stays open under the pointer). `TruncatedTooltip` repeats a label only when it is cut off. See rule 10. |
| Command, Dialog | `command.tsx` (cmdk), `dialog.tsx` | The command palette only (`src/app/CommandPalette.tsx`). Operations never open a dialog: their parameters live in the context panel. |
| Collapsible | `collapsible.tsx` | Issues tray, advanced parameter groups. |
| Popover | `popover.tsx` | Small anchored menus that are not operations: history list, machine picker. |
| Hint | `hint.tsx` | ⓘ with a tooltip for the why behind a control. Panels show labels, numbers and buttons; explanations go here, not in paragraphs. `corner` pins it to a section's top right. |
| Tabs | `tabs.tsx` | Switching views inside a panel section. Active tab = selected fill, not primary. Part tools are not tabs: they sit in the floating part toolbar. |
| SeverityIcon, SeverityCount, IssueNote | `severity.tsx` | Issue states (below). |
| Action | `src/app/Action.tsx` | Panel action: leading lucide icon + verb, tooltip with the explanation and the key chip. Shortcuts are shown this way only (and in the palette), never as `(L)` in a label or a `title`. |
| Result toast | `src/app/ResultToast.tsx` | Confirms an announced command with Undo; it is the polite live region for results. |
| Badge, Separator | `badge.tsx`, `separator.tsx` | Metadata tags (format, unverified), dividers. |

## Icon buttons, toolbars and menus

- Every icon-only control is `IconButton` (`src/ui/components/icon-button.tsx`): `label` (name + tooltip), `icon`, `keys`, `pressed` (toggle) or `checked` (one of a radio group), `disabledReason` (shown in the tooltip; the button stays hoverable). `surface="viewport"` over the 3D view (pressed = filled accent), `"panel"` on cards and panels (pressed = soft accent with an accent border), `"ghost"` for quiet panel headers.
- Groups of controls sit in a `Toolbar` (one tab stop, arrow keys move inside it; `surface="viewport"` gives the floating cluster).
- Every menu is `DropdownMenu` (Radix): items with an icon on the left and the key on the right (`DropdownMenuShortcut`), one choice of several as `DropdownMenuRadioGroup` (check on the right), a menu at the pointer by anchoring the trigger there (see `ActionMenu` in `src/app/PartMenu.tsx`). Popovers are for small forms (Settings, the machine picker), not for lists of commands.

## Usage rules

1. **Density (Carbon compact).** Controls are 32 px (`default`), 28 px (`sm`) in dense rows such as the transform grid, 24 px (`xs`) inline in lists. Panel padding 20 px, 8–10 px between controls, 18–22 px between sections. Don't add larger sizes for chrome.
2. **Numbers.** Right-aligned, tabular, unit shown, sensible digits (mm 1–2, degrees 0–1, % 0–1). Invalid input is marked in place (red border, message on hover) and never committed; out-of-range values are rejected, not clamped silently. X/Y/Z fields share one column header row instead of repeating labels.
3. **Issue states.** Three severities, each with its own shape *and* colour, never colour alone: error = octagon (blocks Validate), warning = triangle, info = circle. `IssueNote` is the inline notification (left bar, icon, one-sentence message, optional fix button); `SeverityCount` goes on the stage rail and tray header. Messages are plain language and name the part.
4. **One primary per panel.** Everything else is outline or ghost. Destructive actions are undoable commands, so they use outline, not red.
5. **Selected vs primary.** Selection, pressed toggles and the active stage use `--accent-soft`; full `--accent` fill is reserved for the primary action (and the active tool on the dark viewport).
6. **Viewport overlays** use the `--vp-*` tokens so they look the same in both themes. **Colour in the viewport means state** (selected, error, warning, problem area, added by a preview); parts are neutral greys. The values live in `src/viewport/colors.ts` and are mirrored by the `--vp-*` tokens the legends use (`test/ui/vp-colors.test.ts`).
7. **Keyboard.** Every control is reachable by Tab with a visible focus ring. Global shortcuts (`src/app/shortcuts.ts`) are ignored while typing or while a popup is open.
8. **One verb per action.** Repair (mesh fixes), Remove (copies), Arrange (flat layout on the plate), Auto-nest (pack the whole volume): the same word in the tray, panel, palette, toast and history. History labels name what changed (`Command.describe`).
9. **Layout stays cheap to change.** Layout lives in `src/app/app.css` and the mockups; components carry no page layout. Restyle through tokens, never per component.
10. **Hover shows, it doesn't rearrange.** Hovering never adds, removes or resizes anything in a row or toolbar: a control that appears on hover shrinks its neighbour, which moves that neighbour's tooltip on top of the new control (the parts-list stepper bug). List rows show facts (name, status, ×count); secondary edits go on the part card or the right-click menu. A tooltip never repeats text that is fully visible, and never holds controls.

## Calm: steady, layered, quick

Review: https://claude.ai/artifact/SPKbLhEb9nGPpCkG9NhTMk. These hold for every screen and every new feature.

1. **Regions are fixed.** Top bar, rail, parts pane, viewport, right panel, issues tray and status line exist in every stage, state and selection (the tray leaves out only Machine, which has no parts). Only their contents change, in place: a new section never appears above an existing one.
2. **Three levels of detail.** *Always*: where you are and what's next (rail, stage header with its one next step, parts list, status line). *On selection*: the part (inspector, strip tools, gizmo on W/E). *On demand*: detail and explanation (ⓘ, menus, palette, history, heatmaps, full issue text). Nothing climbs a level by itself: background results update counts and badges, they never open a pane or a tray; hover never adds controls (rule 10 above).
3. **One place says "working".** Background checks (inspecting parts, measuring walls, checking placement) report only in the status line (`useActivity` in `src/app/StatusLine.tsx`); commands over 200 ms use the job strip with progress and Cancel. Don't add "Checking…" lines to panels or the tray; a panel shows its last counts.
4. **Latency budgets.** Direct manipulation (drag, hover highlight, gizmo) answers within one frame. Any click or key gets visible acknowledgement (pressed, selected, stage switched) within 100 ms; derived content may follow. Over 200 ms: job strip. Over 1 s: result toast. The thing you touched reacts first.
5. **Motion only for things that pass over the layout.** Menus, tooltips and toasts may fade or slide in ≤ 160 ms. Pane sizes, the tray, panel sections and the camera never animate; the camera moves only on an explicit framing (F, a view, load). `prefers-reduced-motion` turns motion off (tokens.css).
6. **Measured.** `scripts/smoke/steady.ts` replays everyday actions and reports layout shift and input-to-paint per action. Run it before and after a layout change.

## Lint

`npm run lint` (also in CI) enforces the parts of these rules a machine can check: no raw colours outside `tokens.css` and `src/viewport/colors.ts`; font size, radius, shadow and z-index from tokens in CSS; no raw `<button>`, `<input>`, `<select>` or `title=` in `src/app`; no Tailwind arbitrary values (`text-[13px]`) in `src/app`; inline `style` only for positions, sizes and CSS variables. Our rules live in `scripts/lint/plugin.mjs` and `stylelint.config.mjs`. Problems that existed when the rules arrived are baselined (`scripts/lint/baseline.json`) and shown as a count; new code must pass.
