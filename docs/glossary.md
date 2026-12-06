# Glossary: one name per thing

Words in the UI come from here (CLAUDE.md §8a rule 6). Each row is the one term to use and the synonyms not to use.
`test/glossary.test.ts` fails when a banned word appears in a user-facing string in `src/app` (string literals and JSX text;
palette `keywords` are exempt, so search still finds the old words).

| Use | Not | Meaning |
|---|---|---|
| issue | problem | Something a check found on a part or the build (error, warning or info) |
| affected area | problem area | The triangles or point an issue is about, highlighted in the viewport |
| Checks | pre-flight, preflight, build health | The list of release checks in Validate; "Mesh checks" in Inspect |
| Frame | Frame all, Frame build | Fit the camera to the selection, or to all parts when nothing is selected (the tooltip says which) |
| Solid | Shaded | The default draw style |
| Lock / Unlock | Lock in place | Keep copies where they are during arrange and auto-nest |
| Auto-nest (the command); on buttons Nest all 10 · Nest 3 selected · Nest 2 copies apart · Nest 2 copies inside | Auto-nest build, Fix placement, Only 3 selected | Pack copies automatically (3D); a button says which copies it moves |
| Repair Bauble · Repair 3 parts | Repair… · Repair 1 part | Close holes, turn inside-out faces, remove empty triangles; a button names its parts |
| Rotation: Free · Z only · Fixed | Any, On Z, Turn on Z, Keep | How far auto-nest may turn parts |
| Remove | — | Take copies out of the build (key: Delete); says "Remove copy", "Remove 3 copies" or "Remove part" (every copy) |
| Import files… | Add parts… | Open files from disk; the parts list button is "Add" |
| part | object, model, body | One source geometry (it can have several copies) |
| copy | instance | One placed copy of a part; named "Copy 2 of 12" by the order copies were added (src/core/model/scope.ts) |

Issue titles (one per kind, used in rows, tooltips and the job sheet):

| Title | Kind | Not |
|---|---|---|
| Open edges | open-edges | holes, not watertight |
| Non-manifold edges | non-manifold | — |
| Inside-out faces | flipped-normals | flipped normals |
| Empty triangles | degenerate | degenerate faces |
| Thin walls | thin-wall | wall too thin |
| Possibly wrong units | units | — |
| Outside build volume | out-of-volume | out of volume |
| In keep-out zone | keep-out | — |
| Overlap | collision | collision, intersect |
| Too close | spacing | spacing problem |
| Check failed | check-failed, placement-check-failed | crash, failure |
