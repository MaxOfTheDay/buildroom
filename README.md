# Buildroom

Browser-native build preparation for industrial additive manufacturing: from a pile of parts to a validated, packed build, without a toolbox to learn. Working concept; version 1 targets polymer powder bed fusion (SLS, MJF).

- **Architecture and working rules:** [`CLAUDE.md`](CLAUDE.md)
- **Spike results (viewport, geometry, nesting):** [`SPIKES.md`](SPIKES.md)
- **Concept brief:** https://claude.ai/artifact/5X1fBGy7RAZ5yCgJQsnYhF
- **UX mockups:** https://claude.ai/artifact/C85Wgeqqj11ZBUJn3UDjY3
- **Viewport test page:** https://claude.ai/artifact/NnZu6jWSEPUTMeJUpfBrYf

The links are private Claude artifacts; share them from claude.ai to give others access.

## Getting started

```
npm install
npm run dev        # the app: http://localhost:5173 (add ?stats for the viewport overlay, ?bench for the benchmark)
npm test
npx tsc --noEmit
npm run samples    # regenerate the built-in sample parts in public/samples/
```

Press Ctrl+K (⌘K on a Mac) for the command palette: every command, stage, view and machine.

No files at hand? The empty viewport offers a Christmas sample build, and a set of parts with planted issues to try Inspect.

Requires Node 22+.
