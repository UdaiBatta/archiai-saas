# Roadmap

At most three things are "now". Finished items are deleted, not archived.

## Now

1. **Remaining stretched rooms (6.7% of rooms in the home quality suite, down
   from 13.5%; passages excluded).** Mostly in the largest homes (`4bhk_15x24_west`,
   `villa_from_app`): bathrooms stacked back to back in one slot, and long
   utility strips. Next: split the shared wet slot along its depth, and give
   service strips a depth cap. Measure with `scripts/home_quality.py`.
2. **Fit robustness.** The 3BHK and 4BHK fixtures now fit all four facings
   since the building-footprint change. Still to do: try the other archetypes
   and the rotated band order before refusing tight plots.
3. **Editor page split.** `pages/Project/index.tsx` (~930 lines, 39 `useState`
   calls) and `store/canvasStore.ts` (~1.2k lines): a stage router
   (brief / review / edit) and a document store separate from UI state.

## Next

- Multi-storey homes: lay the upper floor so its bathrooms sit over the ground
  floor's wet rooms. Putting the foyer on the street side (as the brief's
  facing says) cost three templates their stacking (score 100/97/95 -> 91).
- Polygon plots try the original room order and up to 63 single swaps; broader
  order search is still deferred, so some valid arrangements may be missed.
- A Playwright test of the core loop: brief → generate → drag a room → save → reload.
- Front-door placement as a user connection (today only interior pairs can be overridden).
- Draw the building footprint / yard in the 2D editor (the data is already in `mvpFootprint`).
- Payments, after the free beta: wire `/api/billing` to the pricing page and set the free plan's limits.
- ESLint rule against hex colour literals in components (tokens live in `tailwind.config.ts`).

## Later

- Workspaces, sharing and billing stay as they are until the core loop is solid.
