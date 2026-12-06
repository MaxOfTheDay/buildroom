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
| `--field-rest` / `--field` / `--field-border` | Input fill at rest (quiet, raised), while editing (sunken), and the hover/invalid border (≥ 3:1 on panel, field and field-rest) | `.ui-control` (see Inputs) |
| `--line` / `--line-soft` / `--line-strong` | Panel borders / dividers inside a panel / emphasis | `border-border` |
| `--ink` / `--muted` | Primary / secondary text (labels, units, hints) | `text-foreground` / `text-muted-foreground` |
| `--accent` / `--on-accent` | Primary action fill and its text | `bg-primary text-primary-foreground` |
| `--accent-soft` / `--accent-ink` | Selected or pressed fill and its text | `bg-selected text-selected-foreground` |
| `--accent-text` | Accent used as text or icon on a panel (links, active stage) | `text-accent-text` |
| `--bad`, `--warn`, `--info`, `--good` (+ `-soft`/`-bg`) | Issue states, results | `text-bad`, `bg-bad-soft`, … |
| `--vp-*` | Viewport and its overlays; identical in both themes | `bg-vp`, `text-vp-ink`, … |

- **Themes:** dark is the default; light is the original mockup look. The toggle sits in the top bar and is remembered (`src/ui/theme.ts`). Dark follows Carbon g100 layering: background < panel < hover; borders get lighter, never darker.
- **Contrast is tested:** `test/ui/contrast.test.ts` checks every text pair at ≥ 4.5:1 and control borders at ≥ 3:1, in both themes. A new token pair in use gets a line in that test.
- **Type:** four sizes (`--type-xs/sm/md/lg`: 11/12/13/15 px); their roles in panels are under "Panel layout". Tabular figures everywhere numbers appear.
- **Radius:** 6 px controls (`rounded-md`), 8–10 px cards and panels.

## Core components

| Component | File | Use |
|---|---|---|
| Button | `button.tsx` | `outline` is the default; `primary` is opt-in for the one action in view (the stage's next step, Apply in a preview, an empty state's action). Other actions stay outline, `ghost` in toolbars, `destructive` only where nothing can be undone. `aria-pressed` for on/off buttons. |
| NumberField | `number-field.tsx` | Every numeric parameter. Commits on Enter/blur (one command per edit), Esc reverts, ↑/↓ steps (Shift ×10, Alt ×0.1), accepts `12,5` and `120/3`, clamps to `min`/`max`. Unit inside the field. `NaN` + `placeholder="Mixed"` for multi-selections. `readOnly` shows a bare value. Dragging sideways on the `prefix` scrubs. |
| Input, Label | `input.tsx`, `label.tsx` | Text entry. Always labelled (visible label or `aria-label`). |
| Select | `select.tsx` | Choosing one of a short list (machine, material). |
| ToggleGroup | `toggle-group.tsx` | Mutually exclusive modes (gizmo W/E, viewport overlays). Pressed = selected fill, not primary fill. Joined (default `spacing={0}`): items overlap by 1px and the pressed one is raised, so its frame is whole; never style item borders per use. A group that may wrap uses `spacing={1}` (a joined row cannot wrap cleanly). |
| Checkbox | `checkbox.tsx` | Independent on/off options (uniform scale). |
| Tooltip, Kbd | `tooltip.tsx`, `kbd.tsx` | Icon buttons always get a tooltip naming the action and its shortcut. Wrap disabled buttons in a span so the tooltip still explains why. Tooltips let the pointer through and close when it leaves the trigger (only `Hint` stays open under the pointer). `TruncatedTooltip` repeats a label only when it is cut off. They open on pointer hover or keyboard focus only (rule 14). See rule 10. |
| Command, Dialog | `command.tsx` (cmdk), `dialog.tsx` | The command palette (`src/app/CommandPalette.tsx`) and About Buildroom (`src/app/AboutDialog.tsx`, from the Settings menu's foot) only. Operations never open a dialog: their parameters live in the context panel. |
| Collapsible | `collapsible.tsx` | Issues tray. Advanced parameters use `Disclosure` (Panel layout). |
| Popover | `popover.tsx` | Small anchored menus that are not operations: history list, machine picker. |
| Hint | `hint.tsx` | The why behind a control, as a tooltip on the words it explains: `HintText` (faint dotted underline, a focusable button) on a field label, section title or check title; `HintOn` on a title that is already a button (issue rows). The ⓘ button (`Hint`) is only for jargon worth flagging (Minimum spacing: `Field hintIcon`) and for a tool whose title is hidden. Panels show labels, numbers and buttons; explanations go here, not in paragraphs. |
| Tabs | `tabs.tsx` | Switching views inside a panel section. Active tab = selected fill, not primary. Part tools are not tabs: they sit in the floating part toolbar. |
| SeverityIcon, SeverityCount, SeverityMark, IssueNote | `severity.tsx` | Issue states (below). `SeverityMark` is the clickable mark on an object (rule 15). |
| Action | `src/app/Action.tsx` | Panel action: leading lucide icon + verb, tooltip with the explanation and the key chip. Shortcuts are shown this way only (and in the palette), never as `(L)` in a label or a `title`. |
| Result toast | `src/app/ResultToast.tsx` | Confirms an announced command with Undo; it is the polite live region for results. |
| Badge, Separator | `badge.tsx`, `separator.tsx` | Metadata tags (format, unverified), dividers. |

## Icon buttons, toolbars and menus

- Every icon-only control is `IconButton` (`src/ui/components/icon-button.tsx`): `label` (name + tooltip), `icon`, `keys`, `pressed` (toggle) or `checked` (one of a radio group), `disabledReason` (shown in the tooltip; the button stays hoverable). `surface="viewport"` over the 3D view (pressed = filled accent), `"panel"` on cards and panels (pressed = soft accent with an accent border), `"ghost"` for quiet panel headers.
- Groups of controls sit in a `Toolbar` (one tab stop, arrow keys move inside it; `surface="viewport"` gives the floating cluster).
- Every menu is `DropdownMenu` (Radix): items with an icon on the left and the key on the right (`DropdownMenuShortcut`), one choice of several as `DropdownMenuRadioGroup` (check on the right), a menu at the pointer by anchoring the trigger there (see `ActionMenu` in `src/app/PartMenu.tsx`). Popovers are for small forms (Settings, the machine picker), not for lists of commands.

## Usage rules

1. **Density (Carbon compact).** Controls are 32 px (`default`) in bars and empty states, 28 px (`sm`, `--size-row`) in panels, 24 px (`xs`) inline in lists and notes. Spacing follows "Panel layout" below. Don't add larger sizes for chrome.
2. **Numbers.** Right-aligned, tabular, unit shown, sensible digits (mm 1–2, degrees 0–1, % 0–1). Text that is not a number is marked in place (red border, message on hover) and never committed; a number out of range is clamped to the field's range and committed, so the field always shows the value in use (the command checks the same limit, e.g. `SCALE_PCT`). X/Y/Z fields carry the axis letter inside and the unit once on the row (`AxisFields`).
3. **Issue states.** Colour goes on the status icon and the problem geometry only; labels and note text stay ink, notes have a left bar and no tinted fill. Issue counts appear in the Issues tray only; the rail carries the severity shape of a stage that needs attention (no number, never a tick: readiness is said once, in the Export header), and stage headers state their own facts ("7 parts · 24 copies"), not issue counts. Three severities, each with its own shape *and* colour, never colour alone: error = octagon (blocks Validate), warning = triangle, info = circle. `IssueNote` is the inline notification (left bar, icon, one-sentence message, optional fix button); `SeverityCount` goes on the tray header. Messages are plain language and name the part.
4. **One primary in view, opt-in.** `Button` defaults to outline, so a new button never becomes a primary by accident. Clickable rows replace "Show" links. Everything else is outline or ghost. Destructive actions are undoable commands, so they use outline, not red.
5. **Selected vs primary.** Selection, pressed toggles and the active stage use `--accent-soft`; full `--accent` fill is reserved for the primary action (and the active tool on the dark viewport).
6. **Viewport overlays** use the `--vp-*` tokens so they look the same in both themes. **Colour in the viewport means state** (selected, error, warning, problem area, added by a preview); parts are neutral greys. In the Issues view a copy with a problem gets a muted tint (`VP.errorTint`/`warningTint`); full colour is for the affected triangles. The legend lists only the colours on screen now. The values live in `src/viewport/colors.ts` and are mirrored by the `--vp-*` tokens the legends use (`test/ui/vp-colors.test.ts`).
7. **Keyboard.** Every control is reachable by Tab with a visible focus ring (drawn only for keyboard focus: a press never frames what it focused, also on SVG and `[tabindex]` surfaces, by one base rule in tokens.css; never put an outline on plain `:focus`; guard `test/ui/focus-ring.test.ts`), except inside a list of rows: a `RowList` is one Tab stop with the arrow keys inside, and its rows' small controls are reached through keys and the row's menu ("Rows"). Global shortcuts (`src/app/shortcuts.ts`) are ignored while typing or while a popup is open.
8. **One verb per action.** Repair (mesh fixes), Remove (copies), Arrange (flat layout on the plate), Auto-nest (pack the whole volume): the same word in the tray, panel, palette, toast and history. History labels name what changed (`Command.describe`).
9. **Layout stays cheap to change.** Layout lives in `src/app/app.css` and the mockups; components carry no page layout. Restyle through tokens, never per component.
10. **Hover shows, it doesn't rearrange.** Hovering never adds, removes or resizes anything in a row or toolbar: a control that appears on hover shrinks its neighbour, which moves that neighbour's tooltip on top of the new control (the parts-list stepper bug). List rows show facts (name, status, ×count); secondary edits go on the part card or the right-click menu. A tooltip never repeats text that is fully visible, and never holds controls.
11. **Panes crop, never rescale.** Every docked pane (parts column, panel, issues tray, any new one) sizes through `usePane` + `PaneHandle` in `src/app/Pane.tsx`: handle on the edge facing the viewport, drag / arrow keys / double-click resets / Enter hides, size remembered and independent of content (lists scroll). The viewport keeps the scene where it is on screen when a pane changes (`src/viewport/lens.ts`); only explicit framing re-fits. **Folding is one control:** each pane has one `PaneToggle` (28 px ghost IconButton, the bare PanelLeft / PanelRight / PanelBottom glyph, the same open and folded: the pane on screen shows the state, the tooltip says Hide or Show) pinned to the pane's outer top corner; folded, a side pane becomes a 40 px `PaneRail` with the same toggle on the same pixel, the whole rail clickable and highlighting the toggle on hover. The bottom tray folds to its header row (the toggle keeps its x and leads the row). No other hide buttons in pane headers, no animation on fold.
12. **Presses and drags.** Anything that follows a press (a handle, a pane edge, the viewport's clicks and box select, a graph you can drag along such as the cross-section height) calls `startDrag` from `src/ui/pointer-drag.ts` in its `onPointerDown`, never its own `pointermove`/`pointerup` listeners. It captures the pointer, ends exactly once (release, or cancelled on pointercancel, lost capture, window blur and Esc, where a drag puts its value back), tells a click from a drag (`dragged` after 4 px, sticky) and from a press that only closed a menu (`dismissed`), and keeps text unselected while it lasts. The shell itself is `user-select: none`; fields stay editable and text worth copying (issue messages, errors) gets `.selectable`.
13. **One active tool; view toggles are states.** The part strip's modes (Select, Move, Rotate) and part tools (Scale, Cut, Label) are one radio group: exactly one is active (`checked`, filled accent on the viewport). Opening a part tool makes it the active tool and hides the gizmo; closing it (Esc, ‹, the same button again) brings back the mode that was active before; picking a mode closes the tool. The registry decides this once (`activeTool()`, `EXCLUSIVE_GROUPS` in `src/app/actions.ts`; guarded by `test/actions.test.ts`). View toggles (Section, and later Focus, Measure overlays) are independent on/off states: `pressed`, drawn as a soft accent with an accent ring, never the filled tool look. Menus show the current choice with a check, not a fill. This is the pattern of CAD and DCC apps (Fusion, SolidWorks, Blender: one active tool, view options toggled separately).
14. **Tooltips answer the user, not the code.** A tooltip opens only when the pointer rests on its trigger or keyboard focus (`:focus-visible`) lands on it. Focus moved by code (a menu returning focus to its trigger, a panel focusing a field, a selection changing) never opens one; `TooltipTrigger` enforces this, so never open a tooltip with `open`/`defaultOpen` from app state. Guard: `scripts/smoke/tooltips.ts` (in CI).
15. **A status mark you can see, you can follow.** Every severity mark that sits on an object (a part's row, a copy) is a `SeverityMark` (`severity.tsx`): no button chrome, the arrow cursor and a soft hover ring; hover says what it is in words (the issue's message, "+N more"), click shows it (selects the part, frames it, highlights the issue; the tray does not open). Summary marks belong to the thing they summarise and follow its click: a stage's count is on the stage button (click = go to the stage). An issue you can show is an `IssueRow` (part checks, Validate, the Issues panel), which is itself the link ("Rows"): clicking it shows the issue and there is no separate "Show" button; an `IssueNote` only states. Pure facts (lock, ×count) get a tooltip, no click. Never a bare `SeverityIcon` where the user will expect to act. Guard: `scripts/smoke/status-marks.ts` (in CI).
16. **Handles are deliberate.** The viewport's own drag is the camera. A handle (gizmo arrow or ring, plane handle) takes a press only on its thin visible shape, never on a zone around the pivot; in Move mode the selected part itself is the move handle. Handles use the axis tokens, quiet at rest, the selection colour while hovered or dragged (`src/viewport/gizmo-style.ts`).
17. **Overlays pinned to the scene follow state.** A badge, tag or handle drawn over a point in the scene (lock badges, …) is computed from the current build in an effect and placed with `followAnchors` (`src/viewport/anchors.ts`), which reports every new set at once, also an empty one, and then follows the camera. Never keep a "last drawn" key that can match the empty set: the badge outlives the state (the lock that stayed after unlocking).
18. **Names edit in place, one way.** Every editable name (a part in the parts list, the part card heading, the build name in the top bar, any new one) is an `EditableName` (`src/ui/components/editable-name.tsx`), never its own input. Double-click the name or press F2 while it has focus to edit; the ✎ button (`pencil`; shown while the pointer is over the name's row, on keyboard focus and always on touch screens) and Rename in menus and the palette open the same field. A single click edits only where clicking the name has no other job and the name is the document's title (the build name, `editOnClick`); in rows a click selects. Enter or leaving the field keeps the name as one undo step (empty or unchanged commits nothing), Esc puts it back, typing never triggers shortcuts. Which name is being edited lives in one store (`renameStore` in `src/app/drawer.ts`), so starting one edit ends any other. Guarded by `test/editable-name.test.ts`, smoke `scripts/smoke/rename.ts`.
19. **Hiding is a view, not an edit.** Hide (H), Isolate (Shift+H) and Show all (Alt+H) come from the action registry (`view.hide`, `view.isolate`, `view.showAll`) and change only `src/core/model/visibility.ts`: no command, no undo, not saved, never read by checks or export. A hidden copy is not drawn, picked, box-selected, framed or badged, and it leaves the selection. A list row's visibility toggle sits in a reserved column at the row's right end: invisible at rest, shown on hover, selection or keyboard focus, and kept shown (eye-off, muted name) while the part is hidden, so it never moves the name (rule 10). While anything is hidden the viewport shows "N hidden · Show all" at the top centre; showing an issue on a hidden part shows the part again.
20. **Links open beside the app.** Every link is `ExternalLink` (`src/ui/components/external-link.tsx`): it opens its page in a new tab, or in the browser when Buildroom is installed, and never in Buildroom's own window, where a navigation would replace the build view (and the installed window). A small ↗ after the text says so before the click, and screen readers hear "opens in a new window". Link only where leaving is the point (a machine's datasheet, the licence notice); release notes, versions and commits are plain text, since GitHub pages are for developers. No `window.open`, no setting `location`; downloads use an anchor made in code with `download`. Guards: lint rule `br/no-raw-link`, `scripts/smoke/whats-new.ts` (`linksOpenBeside`).

## Calm: steady, layered, quick

Review: https://claude.ai/artifact/SPKbLhEb9nGPpCkG9NhTMk. These hold for every screen and every new feature.

1. **Regions are fixed.** Top bar, rail, parts pane, viewport, right panel, issues tray and status line exist in every stage, state and selection (Machine details are a dialog, not a stage). Only their contents change, in place: a new section never appears above an existing one.
2. **Three levels of detail.** *Always*: where you are and what's next (rail, stage header with its one next step, parts list, status line). *On selection*: the part (inspector, strip tools, gizmo on W/E). *On demand*: detail and explanation (ⓘ, menus, palette, history, heatmaps, full issue text). Nothing climbs a level by itself: background results update counts and badges, they never open a pane or a tray; hover never adds controls (rule 10 above).
3. **One place says "working".** Background checks (inspecting parts, measuring walls, checking placement) report only in the status line (`useActivity` in `src/app/StatusLine.tsx`); commands over 200 ms use the job strip with progress and Cancel. Don't add "Checking…" lines to panels or the tray; a panel shows its last counts.
4. **Latency budgets.** Direct manipulation (drag, hover highlight, gizmo) answers in the next frame drawn: no extra frame between input and the frame it changes, and no redraws that change nothing (they queue GPU work ahead of the input; `?bench` budget 33 ms input to GPU-done). Any click or key gets visible acknowledgement (pressed, selected, stage switched) within 100 ms; derived content may follow. Over 200 ms: job strip. Over 1 s: result toast. The thing you touched reacts first.
5. **Motion only for things that pass over the layout.** Menus, tooltips and toasts may fade or slide in ≤ 160 ms. Pane sizes, the tray, panel sections and the camera never animate; the camera moves only on an explicit framing (F, a view, load). `prefers-reduced-motion` turns motion off (tokens.css).
6. **Measured.** `scripts/smoke/steady.ts` replays everyday actions and reports layout shift and input-to-paint per action. Run it before and after a layout change. `scripts/smoke/hover-latency.ts` (CI) counts frames from a pointer move or click to the outline it causes: at most 3.

## Issues panel

The build's issue list, docked under the viewport (`src/app/IssuesTray.tsx`). Users call it **Issues**; never "tray", "problems" or "pane" in the UI.

- **Where:** every stage but Machine, always the same place. Its header line has one height whether the build is empty, clean or broken.
- **Header, always visible:** chevron, "Issues" (a status-bar label, not a pane title: 12 px, regular weight, muted; ink while hovered or open, never larger or bolder than the status line), then one count per severity: status icon + number ("✕ 0  ⚠ 1"), the way an editor's status bar does it. A zero stays, greyed, so the line never changes shape and a clean build reads as zeros, not as a sentence. Notes appear only when there are any. The words ("1 warning", "0 errors", "2 warnings so far" while checks run) are in each count's tooltip and accessible name. No "No issues" / "No parts yet" text; with nothing to list the header is not a button. Nothing else at rest: no buttons, no filter chips.
- **Opening:** closed on a first visit. Opens only when asked: a click on the header, or on a count (which also filters to that severity; a second click shows all). It then stays as the user left it, across stages and reloads. New issues change the counts, never the panel: no auto-open, no flash, no colour pulse.
- **Open:** a resizable list (`Pane` handle on its top edge); list-wide actions (Repair N parts, Preview) appear in the header only while open. Rows follow "Issue rows and copy" below; a click shows the issue on the part. Pre-flight and the part inspector link to the same issues; they never open the panel for you.
- **Words:** an *issue* is anything a check found; an *error* blocks export, a *warning* doesn't, a *note* is information. Counts are "N errors", never "Errors N". "Checking…" is never shown here: running checks are in the status line.
- Guard: `scripts/smoke/issues-panel.ts` (CI) checks the header is in every stage at the same place and height, closed by default, still closed after a new error, and that a count opens the list filtered.

## Rows

One pattern for every clickable row, in every list now and later: the Issues panel, the part's checks, Validate, the parts list and its copies, and any new list. Build them from `ListRow` / `RowList` (`src/ui/components/list-row.tsx`), never from a hand-made `<li onClick>`. Menus, the history list, the command palette and pickers are Radix/cmdk items and follow the same rule by themselves.

1. **The hover fill means the whole row is the target.** A click anywhere on a lit row runs its one job. If a strip of a row would do nothing, the row gets no fill. A row that only states a fact (a Validate check) has no `onActivate`: no fill, no click.
2. **One job per row click.** Issue: show it. Issue group: open or close. Part: select all its copies. Copy: select that copy. Stage: go there. Menu item: run it. Shift or Ctrl/Cmd adds to the selection wherever rows select. Double-click renames where the row is a name (rule 18).
3. **Small controls are their own buttons.** Chevron, status mark, eye, ⓘ, a fix button: own hover ring, own job, the click never reaches the row (`fromOwnControl`). They sit in reserved columns, so showing them never moves the name (rule 10). The row's name or title is its main button (`data-row-main`, no click handler of its own): the keyboard path to the row's job.
4. **Open and close.** The chevron (`data-row-toggle`) always. The row itself only when grouping is its only job (an issue group, as VS Code's Problems). A row whose click selects (a part with copies) opens from the chevron and the Right key, as in Figma's layers and Finder's list view.
5. **States, one token each, stacking.** Hover `--hover` (also when the same thing is hovered elsewhere: `hovered`). Selected and the shown issue (`current`) `--accent-soft`; under the pointer `--accent-soft-hover`. Partly selected `--accent-faint`. Keyboard focus: a 2 px inset accent ring round the whole row, from the keyboard only. All drawn by `.list-row` in theme.css; app CSS adds no row fills.
6. **A list is one Tab stop** (`RowList`, roving focus; a RowList inside another leaves it to the outer one). Up/Down move, Home/End jump, Right opens or steps in, Left closes or steps out to the parent row, Enter/Space run the row's job, F2 renames, Shift+F10 or the Menu key open the row's menu. Small controls leave the Tab order; their actions are on keys (H hides) and in the menu.
7. **Right-click opens the row's own menu**: the row's job and its small controls' actions first (an issue's fix), then the selection's actions (`ActionMenu` with `lead`).
8. **A row that names a part lights it in the 3D view on hover** (`setHover`), in whichever list it is.
9. **The arrow cursor everywhere** (rows, buttons, items, marks), as in VS Code, Figma and macOS; the hover fill says what is clickable. Only links (`a[href]`) show the hand.

Guards: `test/ui/rows.test.ts` (no click handler on a non-interactive element outside ListRow and the listed whole surfaces, no row fills in app CSS, no `cursor: pointer` but links) and `scripts/smoke/rows.ts` in CI (every lit row in the parts list, the Issues panel and Validate has no dead strip, nothing else lights up, one Tab stop per list, the tree keys, the ×N click, the issue menu and hover). Review: https://claude.ai/artifact/YWa9jDuHM1LVZfNBQktDJU

## Issue rows and copy

Every list of issues (the Issues panel, the part inspector, anything new) uses `IssueRow` / `IssueGroup` / `IssueList` from `src/ui/components/issue-row.tsx` and groups with `groupIssues` (`src/core/issues/group.ts`). Never lay out an issue by hand.

- **Three levels:** the row says *what* (title) and *how much* (detail); the tooltip on its title says *why it matters and what to do*; the part in the viewport says *where*. Nothing longer sits in a row.
- **Title:** a noun phrase from the glossary, sentence case, at most three words, no full stop ("Open edges", "Outside build volume", "Too close"). The same kind always has the same title.
- **Detail:** the measured fact only, about 40 characters, no advice and no sentence ("8 edges · 1 hole", "2.1 mm from Star (min 3 mm)", "31 mm over"). Lengths go through `fmtLength`, so they follow the display units.
- **Hint:** one or two sentences per kind (`ISSUE_HINTS` in `src/core/issues/copy.ts`): why it matters for the print, then what fixes it.
- **One fix:** at most one button per row or group. A row names its one part, so its fix is the bare verb (Repair, Set file units); a group's fix names its target ("Repair 3 parts") and acts on every issue in it (`fixAll`). See "Fix buttons".
- **Grouped:** issues of one kind and severity are one row ("Outside build volume · 4 copies") that the user can open to a row per part; copies of one part with the same detail are one row (×n). A group of one is a plain row. Groups never open by themselves.
- **Rows are links:** issue rows are `ListRow`s ("Rows"): a click anywhere but their fix shows the issue (select, frame, highlight; a ×3 row selects all three copies), a group head opens and closes from anywhere on it, right-click shows the issue and opens a menu that leads with its fix, hover lights the part in the 3D view. No "Show" buttons. The focused issue gets the soft selected fill.
- **Count once:** the Issues tray header carries the counts; rows carry no severity words.
- **Accepted warnings:** a warning that can be part of a design (`ACCEPTABLE` in `src/core/issues/mesh-issues.ts`: thin walls) has Accept as its row's one action when it has no fix. Accepting is a command on the part (`parts.acceptIssue`, undoable, saved): the issue stays listed as "Thin walls, accepted" (severity info) with Reopen, and counts nowhere (rail, header, Issues bar, list marks, release). Export's check says "N accepted" and the job summary names them.
- **Validate's checks** use the same rows: a check is an `IssueRow` with its state icon (short label, the counted fact, the why in the title's tooltip), and its issues are listed under it with `IssueGroups`. The stage header says ready or blocked; the list adds no sentence.
- Guard: `test/issue-copy.test.ts` runs every check on fixtures and fails on a title, detail or hint that breaks these rules (`issueCopyProblems`).

## Fix buttons

A fix button changes things for the user, often several at once: the stage header's next step, a group or row fix, the Issues panel's Repair, the part card's Repair. It says what it touches before it is pressed. Build it with `FixButton` (`src/app/FixButton.tsx`) and a `FixTarget` (`src/core/issues/fix-target.ts`).

1. **The label names the target.** One part by name ("Repair Cracked bauble", like "Set units of "Bell""), several by count in scope words ("Repair 3 parts"). A row that already names its one part keeps the bare verb.
2. **Pointing shows the target.** Hover or keyboard focus lights every copy it will change in the 3D view and their rows in the parts list (`Hover.targets`, the hovered-row look); its card lists each part, its copies and what it gets ("Cracked bauble ×3 close open edges (8 edges · 1 hole)").
3. **It touches only what it names.** A fix on a row or a group moves only that row's or group's copies (an overlap's other copy too), never the rest of the build: "Nest 2 copies apart", "Nest Snowflake inside", "Drop Star topper to plate", "Fix 3 copies" for a mix (`placementTarget`). A row keeps the verb ("Nest apart", "Drop to plate"). Whole-build actions say "all": the Place panel's "Nest all 10", "Arrange all 10", next to "Nest 3 selected", "Arrange 3 selected"; they light their copies too (`lights`). A fix never replaces the selection to do its work (`instances.dropCopies`, `build.autoNest` with `ids`). In Place, the next step offers the stage's own fix before a mesh error only the source can fix.
4. **A shape fix says its reach.** On one picked copy of several, "all 3 copies" sits beside it (Repair changes the part).
5. **The result names what was done**, past tense: the toast says "Repaired Cracked bauble (3 copies) and Inside-out star" (`Command.result`); history uses the same names in the command's verb ("Repair Cracked bauble and Inside-out star"). Nest and drop say "Nested 2 copies of Ornament hook", "Dropped Star topper to the plate"; a nest of some copies says how many move and which stay outside, never "Everything fits" for the build.
6. **The preview lists what changes, part by part.** A fix of several parts lists them in the preview bar, each with its own change ("Cracked bauble closes 1 hole", "Ornament hook moves 1 copy"); pointing at a row lights that part's copies; unticking one runs the preview again without it and leaves it as it is ("left as it is"); nothing ticked turns Apply off. A command lists its parts with `setPreviewItems` (`src/core/commands/preview.ts`). The bar wraps rather than clip, and an earlier toast steps aside while it is up. In the 3D view the copies a preview leaves alone step back while it is up: their shade fades towards the background (`VP_STATE.previewDim`) and their issue areas are not drawn, so what changes stands out.
7. **One entry per screen.** The Issues panel offers Repair only while the stage header doesn't. No ellipsis on fixes: every fix opens a preview or asks on the card, and that is the confirmation.

Review: https://claude.ai/artifact/WUBghMeuQ7ExFWS7EiLRec

## History list

The clock next to Undo and Redo opens the history (`src/app/HistoryMenu.tsx`, also `Mod+Alt+Z` and History in the palette). It is a menu, not a docked panel: history is occasional, and regions stay fixed.

- Newest first. Each row: the step's icon (the one its action wears elsewhere), its name from `Command.describe`, the time (date for older days).
- The current state is the selected row with "Now". Steps after it are dimmed under "Undone: Redo brings these back", never struck through (a strike-through reads as deleted). The rest sit under "Done" once anything is undone.
- The bottom row says what it is: "Empty build", "Restored from this browser" (a restore starts a new session with no history), or "Oldest kept state" once the 200-step limit has dropped steps. Every kept step is listed; the list scrolls.
- Choosing a row goes to the state just after that step and keeps the list open; ↑/↓ step the build one state at a time; Enter or Esc closes. Pointing at a row or focusing it lights the copies that step added or changed (`Hover.targets`, as fix buttons do).
- When the list closes more than one step from where it opened, an info toast says where the build is ("Back to “Star topper × 2 → 3”, 5 steps undone") with the way back ("Redo 5 steps"), and the copies those steps changed get the result highlight. One step stays silent, like Undo.
- Changes to one part's copies merge into one row until another step comes (`Command.mergeWindowMs`).

## Panel layout

Every pane (context panel, part inspector, part tools, settings) is built from the primitives in `src/ui/components/panel.tsx`, so spacing and alignment are decided once. Values live in `tokens.css`.

| Piece | Use |
|---|---|
| `Section` | A titled group: title 13 px semibold, its `hint` as a tooltip on the title, trailing `actions` on the title row. Sections are separated by a soft rule. A tool whose pane header already names it uses `titleHidden`: its ⓘ moves next to the header (`SectionHintSlot`). |
| `Field` | One property: 12 px muted label left, control in the value column (`--width-value`, 104 px) right, so every field in a pane lines up. `wide` lets a segmented control or a plain value take its own width; `stacked` puts a long control under its label; `note` is a short line under the control (a range, what text will read). |
| `AxisFields` | X/Y/Z values: label and unit once ("Position (mm)"), the axis letter inside each field (`NumberField prefix`), never a separate X/Y/Z header row or a unit per field. The three fields share one row wherever a value like −158.25 fits (container 232 px and up: every default parts pane width): label above them under 300 px, beside them from 300 (container queries). Only a pane dragged near its minimum falls back to one axis per row, so values never clip. |
| `CheckField` | An on/off option: box, clickable label, optional ⓘ. |
| `Field` `hint` | The why on the label's own words (`HintText`); `hintIcon` keeps an ⓘ for jargon. One control per choice: a field is never doubled by a button that sets it (an issue row on the card points at the field). |
| `Disclosure` | Advanced or rare settings, closed by default (one level down; it never opens by itself). |
| `Actions` | The section's buttons, after its fields: left aligned, 8 px apart, wrapping. `size="sm"` (28 px). |
| `Note` | A short muted line (a state, a reason). Explanations go in a Hint. |
| `ToolPanel` | An operation with parameters (Cut, Scale part, Label; `src/ui/components/tool-panel.tsx`): its sections scroll, and one status line (what the live preview shows, or why Apply is off) with Cancel and Apply (the pane's one primary) stays pinned at the bottom. The preview starts when the tool opens and follows every change: no "Preview" button. Enter applies, Esc cancels and goes back to the part. While a tool owns the preview the floating preview bar stays away. |

- **Rhythm:** 4 px grid (`--space-1…5`: 4, 8, 12, 16, 24). 8 px between rows in a section, 12 px and a rule between sections, `--inset-pane` (12 px) from a pane's edges. Rows are `--size-row` (28 px): fields are that high by default, buttons in panels use `size="sm"`.
- **Type:** pane title and the part's name 15 px semibold · section title 13 px semibold · field label 12 px muted · values and body 13 px · notes 12 px muted · status bars (status line, folded Issues header) 12 px, muted labels. Nothing else.
- **Icons:** 16 px in buttons and toolbars, 14 px inline in text rows and status lines, 12 px only in `xs` buttons, 22 px on the stage rail and the logo. Every line icon draws the same 4/3 px line at any size (`LucideProvider strokeWidth={ICON_STROKE} nonScalingStroke` in main.tsx; `svg[data-icon]` for `src/ui/icons.tsx`); never pass `strokeWidth` to make one icon heavier or lighter. One shape, one meaning: the cube is Buildroom and the Display modes, a house is Home view, a colour swatch is a Colour by mode (also on buttons that switch to one), Layers is not used. Keep a glyph to two or three strokes at 16 px; a detail that is smaller than about 4 px on screen blurs and is left out.
- **Order in a pane: attention first.** Title → what needs attention (each problem as an `IssueNote` with its one fix, only while there is one; no heading, no "all clear" block) → properties (`Field` rows) → the subject's actions → sections for the current mode (Transform while Move/Rotate) → `Disclosure` for advanced. A clean subject shows no attention block at all, so the properties never move for it.
- **Problems on a part:** the note is the link (`IssueNote onShow`: shows the problem on the part); the one button is its fix (`Repair…` opens the preview). The fix is not repeated among the card's actions.
- A new panel needs no CSS: compose these. If one doesn't fit, change the primitive (UI rule 11), not the panel.

## Inputs

One look for every field (`.ui-control` in `src/ui/theme.css`), used by `Input`, `NumberField`, `LengthField` and `SelectTrigger`. Never style a field in app code; a new kind of field uses `.ui-control` too. Checkbox and toggles are not fields and keep their own border.

| State | Look | Why |
|---|---|---|
| Rest | `--field-rest` fill (a step above the panel), no border | Ten fields in an inspector read as aligned values, not a grid of boxes. The fill marks them as fields (contrast test keeps it ≥ 1.1:1 on the panel and quiet, < 1.5:1). |
| Hover | `--field-border` (≥ 3:1) | Says "you can edit this" where the pointer is. |
| Editing (focus, open select) | `--field` (sunken) fill, accent border + 1 px ring, text selected | One field is clearly the one taking keys. |
| Invalid | Red border at all times; message on hover; Enter keeps the text, Esc or blur reverts | Visible without hovering, never committed. |
| Read-only | No fill, no border: just the value (focusable, selectable) | Not mistaken for an input. |
| Disabled | No fill, `--line` border, muted text | Present but out of reach; the reason goes in a Hint. |

- **Numbers:** right-aligned tabular figures; unit as a muted 12 px suffix, or the axis letter as a muted prefix with the unit once on the row (`AxisFields`).
- **Size:** `--size-row` (28 px) everywhere; `size="lg"` (32 px) only in dialogs. No other sizes, no per-field colours.
- **Keyboard:** Tab to focus (the text is selected), Enter commits, Esc reverts, ↑/↓ step (Shift ×10, Alt ×0.1).
- **Scrubbing:** a sideways drag on a field's prefix (the axis letter) changes the value by one step per 4 px (Shift ×10, Alt ×0.1) through `startDrag`, shows it live and commits one command on release; Esc puts it back. A click on the prefix just focuses the field. Guard: `scripts/smoke/inputs.ts` (in CI).

## Status line

The line at the bottom of the viewport (`src/app/StatusLine.tsx`) holds **state, not a manual**.

- What it shows: what is hovered, else what is selected ("Bauble selected", "3 copies selected"), and the one running background check (`useActivity`). Nothing when nothing is hovered or selected.
- At most one hint, only for the gesture that is not visible on screen (Select and Move: "Drag the part to slide it · Ctrl snaps 10 mm"; Rotate: "Drag a ring to turn"). No key lists.
- Keys live where the command is: the button's tooltip, the menu item, the palette. The status line never lists them.
- Guard: `scripts/smoke/status-line.ts` (CI).
1. **One scroll region per area, never one inside another.** The scroll regions are the context panel body (`.panel-body`), the parts list (`.parts-col-list`), the part inspector body (`.inspector-body`) and the Issues list (`.tray-list`); one rule in `app.css` gives them `overflow-y: auto` and a stable scrollbar lane taken from the pane's right inset, so nothing shifts when a scrollbar appears. Sections, cards, notes and fields never scroll or get a `max-height`; menus and popovers scroll on their own because they float. A new scrolling area joins that rule instead of setting its own overflow.
2. **Stacked regions split by content.** Where two regions share one column (parts list over the selected part), each takes what it needs and the remaining height stays empty at the bottom, not between them. Only when both need more than there is do they share the free height evenly and scroll, the list keeping at least four rows (CSS grid tracks `minmax(min, max-content)`, no measuring script). Dragging the split line gives the lower region a height of the user's (still capped so the list keeps its rows); a double-click goes back to content. Docked panes (parts column width, panel width, tray height) stay sized by the user (rule 11).
3. **Text keeps a readable width; actions wrap, not text.** A label or status never becomes a narrow column beside a button: give it its own line (the stage header puts the status under the name, across the full width) or let the actions wrap below (`flex-wrap` on headers and action rows, `Actions`). Rows that can't fit their columns stack instead of squeezing (a narrow Issues tray puts the message under severity, part and fix, with a `@container` query on the pane, not a window breakpoint). Lists show one line per item and keep both ends of long names; the full text is in a tooltip only when cut off.
4. **Narrow viewport.** Corner overlays never overlap: metrics wrap upward and never break inside a value; below 600 px of viewport width the status line gives way and the legend stacks in its corner (`@container viewport`).
5. **Scrollbars** are styled once, globally (`tokens.css`, base layer): thin, rounded, muted thumb (`--scrollbar-thumb`) on a transparent track, no arrow buttons, brighter and slightly wider while the pointer is over the scroller or focus is inside it (`--scrollbar-thumb-hover`). Chrome and Safari use `::-webkit-scrollbar`, Firefox `scrollbar-width`/`scrollbar-color`; forced-colours mode keeps the system scrollbars. Scrolling itself stays native (wheel, keys, touch). No scrollbar library and no per-component scrollbar CSS.
6. **Validation and issue text is short.** A message names the measured fact in a few words; the why goes in a `Hint` and the fix in its button. Long sentences are what turn a row into a wrapped block.

## Parts and copies

A part is the shape; a copy is where one sits. Every surface uses `selectionScope()` (`src/core/model/scope.ts`), so they say the same thing.
- Parts list: a part row is none / some / all selected. "Some" is the selection fill at half strength (`--accent-faint`), like the parent of a selected layer in Figma or Blender's outliner; no edge bar, and the count stays ×12 (how many are selected is on the card's scope line and in the open copy rows). "All" is the filled selected row. Its copies ("Copy 1…n", in the order they were added) open from the chevron only, never on their own. The chevron's column is always kept, but like the eye it is drawn only on hover, keyboard focus, while open or while some copies are selected, so rows at rest show nothing before the name but the status mark. A part row's status mark is about the shape (mesh issues); a copy row's is about where that copy sits (overlap, spacing, outside the volume). A part with one copy has no copy rows, so its row shows both. Placement problems also show in the viewport and the Issues panel. A copy row selects that copy; its eye and lock are that copy's own. The part row's eye and lock act on every copy.
- Part card: the title is the part's name only, and a scope line follows ("Copy 3 of 12 · Select all copies", "All 12 copies"). Size is one copy as it sits.
- Words: the status line, history and toasts say "copy 3 of Hook", "Hook (12 copies)" or "5 copies". Remove and Lock say whether they mean a copy or the part. Scale part and Cut say "· all 12 copies" in their header.
- Viewport: with some copies selected, the part's other copies get the faintest outline (`VP_STATE.siblingFade`, fainter than hover): they are what a shape tool also changes.
- Right-click menu: copy actions first (Frame, Hide, Duplicate, Lock copy, Label, Remove copy…), then a heading "Hook · all 12 copies" over the part's actions (Rename, Select all copies, Scale part, Cut, Repair): `MENU_COPY_ACTIONS` / `MENU_PART_ACTIONS` in actions.ts.
- Names on add: a part identical to one already in the build (same name, same mesh bit for bit, same units) joins it as more copies, and the toast offers "Add as new parts". A different shape under a taken name gets a number ("Bauble 2"). No two rows read the same.
- Esc steps up: from some copies to all copies of the part, then to nothing. An Esc that closed a menu or popover does nothing else.

## Space and scrolling
Space follows content; a pane's frame doesn't. Guard: `scripts/smoke/overflow.ts` (in CI).

## Lint

`npm run lint` (also in CI) enforces the parts of these rules a machine can check: no raw colours outside `tokens.css` and `src/viewport/colors.ts`; font size, radius, shadow and z-index from tokens in CSS; no raw `<button>`, `<input>`, `<select>` or `title=` in `src/app`; no Tailwind arbitrary values (`text-[13px]`) in `src/app`; inline `style` only for positions, sizes and CSS variables; no hand-written `pointerup`/`pointercancel`/`mouseup` listeners, `setPointerCapture` or `onPointerUp`/`onMouseDown` props outside `startDrag`; no raw `<a>`, `window.open` or `location` changes anywhere in `src` (`br/no-raw-link`: use `ExternalLink`). Our rules live in `scripts/lint/plugin.mjs` and `stylelint.config.mjs`. Problems that existed when the rules arrived are baselined (`scripts/lint/baseline.json`) and shown as a count; new code must pass.

## Viewport visual rules

What the 3D view draws follows one rule per meaning, so a look never has to be learned twice. Values live in `src/viewport/colors.ts` (mirrored by the `--vp-*` tokens for legends).

1. **Parts are neutral.** Plain parts are greys that differ only in lightness. Anything with a hue means something.
2. **One hue, one meaning.**

   | Hue | Means | Where |
   |---|---|---|
   | Red (`error`, `affected`) | Error, or the triangles a problem affects | Issue marks and highlights, the out-of-volume hatch and wall line, thin walls. Never a whole-part fill outside Colour by Issues |
   | Yellow (`warning`) | Warning | Issue tints |
   | Blue (`selected`) | Selected (hover = a faded step of it: what a click would select) | Selection outline (hover outline faded), box and footprint while dragging, box select |
   | Green (`added`) | Changed by a preview or the last command | Repair preview, result flash |
   | Axis red/green/blue | X/Y/Z | Lines and small marks only: triad, gizmo, section plane outlines and knobs. Never a fill, so the Z blue can't read as selected |

   Labels, cut faces and measurements carry no hue: they are geometry, not state (labels are dark neutral, they read as engraved).
3. **Data ramps replace part colour, they don't mix with it.** Wall thickness and height colour the whole surface and come with a legend; the legend lists only colours on screen. Their low end avoids the selection blue's meaning where it can; red in a ramp means the same as red elsewhere (too thin).
4. **Hatching means you are looking into material.** Fine neutral hatch (the part's own grey, darker) = a section cut face. Fine red hatch on the part's own shade, a step darker = material outside the build volume, with a thin red line where the surface crosses the wall. Both hatches are in screen pixels, so they keep their density at any zoom. Nothing else is hatched.
5. **Overlays are lines, not sheets.** Planes, the build volume, box select and measure are thin lines (box select may have a faint fill while dragging). A filled translucent sheet over the build hides the parts and is not used.
6. **Handles sit on something.** A handle lives on the geometry it moves (a section knob on the build-volume outline, the gizmo on the part), never floating in empty space. Its tag is neutral (`--vp-panel`) with the axis letter in the axis colour.
7. **Draw styles change geometry, not meaning.** Solid, Wireframe and X-ray keep the same colours. Section caps show only in Solid (Wireframe and X-ray already show the inside). X-ray is one uniform opacity; no extra fills are layered under it.
8. **Layering (back to front):** plate (writes no depth, so outlines pass its edge) and grid → build volume lines → parts (with caps, out-of-volume hatch) → issue highlights and preview geometry (drawn on top) → plane outlines and handles → HTML overlays (tags, legend, status line).
9. **Handles stay reachable.** Every handle drawn over the viewport (section knobs, gizmo, measure points, label placement and whatever comes next) places itself through `reachableSpot` (`src/viewport/handles.ts`): the first candidate spot on its geometry that is on screen and clear of the toolbars (`HANDLE_INSET`), else the preferred spot pinned to the nearest edge (dashed knob: the geometry is off screen, dragging still works). And every handle has a fixed equivalent that never depends on the camera: keyboard nudging from its toolbar or panel counts (the section strip: ↑/↓ on a plane's chip move that plane 1 mm, Shift 10 mm), as do arrow keys on the focused handle; a visible field is only added where typing an exact value is the job (Transform), not to every handle. `test/viewport-handles.test.ts` guards the placement.
10. **Section planes combine.** Every active plane cuts: it hides its side (the flip arrow picks which), so two or three planes keep the box they enclose, like a section box in CAD. A corner cut-away (remove only where all planes' sides meet) is an explicit mode in the strip, and Slice keeps a thin band around one plane. A plane that is on always visibly cuts. `test/section-clip.test.ts` guards the combination.

### States on parts

How selection, hover and problems show on a part, in every colour mode. Values: `VP_STATE` and `VP_SCENE` in `src/viewport/colors.ts`; outline `src/viewport/outline.ts`; drag box `src/viewport/selection-marks.ts`; marks `src/app/IssueMarkers.tsx`.

- **Selection is an outline, never a fill.** A selected copy gets a thin (2 px) blue line around its silhouette; the surface keeps its own shade, data colours and issue highlights in every colour mode. With several copies selected, the active one (last picked) is a lighter blue. The outline is hidden where another part is in front, like the part itself; Alt+click and the parts list reach a copy that is covered. In X-ray the selected copies read as a light blue body, in Wireframe as blue wires.
- **Hover is the same line, faded** towards the background: what a click would select. It is shared with the parts list: a copy under the pointer lights its row, a row under the pointer outlines the part's copies. Nothing else changes on hover.
- **Boxes and handles only where they do something.** The copy's box, its plate footprint and the gizmo appear while a drag moves the selection (size and position are what you judge then) and go on release. At rest nothing but the outline marks a selection.
- **Cost.** The outline draws the outlined copies once more at their own detail level, slightly enlarged, back faces only (one draw per part and level, no extra pass, no copy of the mesh; smooth normals come from the geometry worker once per mesh). Selected copies stay at full detail while the selection is under `OUTLINE_BUDGET` (1.5M triangles), past that they follow the normal detail levels.
- **Mark the region, not the part.** A problem shows where it is, not by painting the whole copy:

  | Problem | Plain (and every mode) | Colour by Issues |
  |---|---|---|
  | Out of volume | Material outside: darker shade, fine red hatch, red wall line | + muted error tint on the copy, mark |
  | Open edges, flipped, non-manifold | Nothing (the parts list and tray carry it) | Affected triangles in `affected` red, muted tint, mark |
  | Thin walls | Nothing | Affected area, muted tint, mark; Wall thickness shows the measured walls |
  | Overlap, spacing | Nothing | Muted tint on the part's copies, mark at the copy that has it |

  Out of volume is the one problem drawn in every mode: it changes while you move a part, so it has to show while you move it.
  The check and the drawing answer the same question: does any of the surface leave the volume, with one tolerance (`VOLUME_TOL`, 0.01 mm: a face on the plate or against a wall is inside). The check uses the copy's exact extent (`src/geometry/extent.ts`: turned vertices' Z range and outline from above, cached per mesh and orientation), never its turned box corners, so a turned or round part is flagged only when the hatch shows on it; a cylinder machine checks the outline against the radius. While an extent is measured the copy is "checking" (pre-flight waits), not guessed. During a drag only the hatch follows the pointer; the issue, the parts-list mark and pre-flight follow on release.
- **The key sits with the choice it explains.** The Colour by key is docked under the view menus (top right), never over the parts at the bottom: one compact row, only colours on screen now (Issues: Error / Warning / Affected area as they occur; Wall thickness: under the minimum, the amber ramp to 3× it with both numbers, Thicker, and Measuring… only while measuring), scales with their numbers (Height: 0 to the top of the build). Selection is an outline in every mode, so it is never a key entry. Plain has no key.
- **Data colours only where they matter.** Wall thickness paints red under the minimum and amber near it, fading to the plain part shade at 3× the minimum, so sound parts read as plain parts.
- **Colour by is the person's choice.** Every build opens in the same mode: Issues by default, or Plain when that was the last of the two chosen on this device (`colourBy` in `src/core/settings.ts`; data views such as Height are for a look and not kept). Nothing else changes it: showing an issue marks its area in any mode except Wall thickness.
- **Severity comes from a mark, not from fill.** With Colour by Issues, each part with a problem gets one mark above it: the severity icon of its worst issue, the same as its row in the parts list. Hover names the issue, click selects the part and shows the issue (as the row mark). Errors before warnings; past 24 parts only errors get marks; marks closer than ~26 px merge into one with a count. Marks are status, not handles: a part off screen gets none (the tray counts it).
- **Scene look lives in one table.** Backdrop (a CSS gradient behind a transparent canvas, no draw call), plate, grid (minor < major < plate outline), volume walls (fainter than the plate outline), part shades and lights (sky along +Z, a key light that follows the camera; no shadows, no post-processing) come from `VP_SCENE`. Restyling the scene is an edit there; `test/ui/vp-colors.test.ts` keeps it neutral and the line hierarchy in order.

### Picking in the view

A tool that asks you to point at something on a part (Lay flat's face, Label's spot, Cut's plane; later Measure) shows what a click will do before it happens. Shared pieces: `src/viewport/pick-marks.ts` (a fill and a set of lines in the selection blue, placed with the copy's matrix, inside the parts' clipping group, never picked), `PointerChip` (`src/ui/components/pointer-chip.tsx`, one chip per viewport through `src/app/pick-chip.ts`, which also gives `onAim`: one pointer update per frame, none while a button is down).

1. **Hover shows the exact target, not the copy.** Lay flat fills the face that will touch the plate: the triangles facing that way at the part's extreme along it (`src/geometry/contact.ts`), so a recess or a face behind a rib never lights up when the rib is what touches. The copy's own hover outline pauses while the tool is on. Label draws the label's strokes, filled and wrapped onto the surface as they will be engraved (`src/geometry/label-surface.ts`), where the pointer is.
2. **A chip at the pointer says what a click does**: a verb of a few words and one fact ("Goes down · 5.1 cm²", "Click to place · 7.3 × 5 mm"). The warning tone when the click works but gives a poor result: "May tip over" (the centre of mass is not over the contact outline), "Rests on an edge" (only an edge or a point touches), "Crosses an edge" (part of the label would fall off the part or over a step) and "Bends too much" (the surface under it turns more than ~60°), both from the grid that wraps the label onto the surface. "Already down" for the face on the plate; a click there says so on an info toast instead of doing nothing. The status line keeps only the tool's name and Esc.
3. **The crosshair only where a click picks.** Lay flat: over the view; Label: over a selected copy (elsewhere a click selects, so the normal pointer).
4. **Cheap enough for every frame.** Faces are picked through the same BVH as selection; the contact is measured once per mesh and face direction (main thread up to 20k vertices, else the geometry worker) and cached; a slow answer that arrives after the pointer moved on is dropped.
5. **Esc, leaving the view or a drag clears** the fill, the lines and the chip. The right-click menu's "Lay flat on this face" fills its face while the menu is open.
6. **A tool shows what it defines in the view.** Cut draws its plane on the copy it opened on (a faint sheet with an outline in the build axis's colour, `src/viewport/tool-marks.ts`) and a `PlaneHandle` (`src/ui/components/plane-handle.tsx`, the same knob and tag as Section view's) on the plane's edge: dragging it moves the plane at once and the cut once the pointer rests; the tag takes a typed value; hovering or dragging the knob brightens the plane; keeping one side ghosts the piece that goes (unless the kept piece drops to the base). Scale part keeps each copy's size before the change as thin boxes drawn over the part, and a chip at the copy says "Now 120 × 80 × 40 → 180 × 120 × 60 mm". The panel publishes these through `src/app/tool-marks.ts`; handles and chips live in `src/app/ToolHandles.tsx`.
7. **Drags snap the same way everywhere.** Ctrl (⌘ on a Mac) takes the coarse step, Shift the fine one: moves 10 mm / 1 mm, turns 15° / 1° (`SNAP` in `src/viewport/interaction.ts`), the cut plane 1 mm and 0.1 mm with Shift, and to the part's middle when close. While a move or turn drags (gizmo or the part itself), the pointer chip reads the distance or angle since the press and the step ("ΔX +20 mm · ΔY +10 mm · 10 mm steps", "Z 90° · 15° steps", or which key snaps) (`src/app/drag-readout.ts`).
8. **A preview out of view says so; the camera moves only when asked.** When what a preview changes (moved copies, a part's new mesh: `previewTargets` in `src/core/commands/preview.ts`) is partly or wholly out of view, the preview bar or the tool panel shows "Off screen" or "Partly off screen" with Show (`OffscreenShow`, `src/app/preview-view.ts`), and F frames the preview instead of the selection while that holds.

