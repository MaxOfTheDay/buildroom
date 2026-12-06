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
| Auto-nest | Auto-nest build | Pack the build automatically (3D) |
| Rotation: Free · Z only · Fixed | Any, On Z, Turn on Z, Keep | How far auto-nest may turn parts |
| Remove | — | Take copies out of the build (key: Delete) |
| Import files… | Add parts… | Open files from disk; the parts list button is "Add" |
| part | object, model, body | One source geometry (it can have several copies) |
| copy | instance | One placed copy of a part |
