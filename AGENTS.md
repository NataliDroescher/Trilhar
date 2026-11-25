## Project rules (Roteirizador de Notas)

- Source data is read only from the user's Excel files in the browser (SheetJS, `src/lib/excel/`); never import spreadsheet rows into the database — the database stores only saved schedules (programacoes, equipes, atribuicoes). Why: the spec keeps Excel as the single source of truth.
- Routing rules live as pure, tested functions in `src/lib/routing/` (distance, metrics, optimize, autoAssign, manual) and take a `DistanciaFn`; UI and store must call them instead of re-implementing math. Why: lets us swap straight-line distance for OSRM without touching UI.
- Working state (teams, routes, locks, settings) lives in the zustand store `src/store/useAppStore.ts`, persisted to localStorage with `skipHydration` and rehydrated in `Workspace` after mount. Why: avoids SSR hydration mismatch and keeps the draft across reloads/sign-in.
- The workspace renders inside `<ClientOnly>` and Leaflet + markercluster load via dynamic import inside `MapaNotas` (lazy). Why: Leaflet touches `window` at import time and breaks SSR.
- Map marker/route colors use CSS tokens (`--priority-N`, `--team-N`); SVG polylines resolve them at runtime with `resolverCor`. Why: SVG attributes can't read `var()`.
- Layering: the map is an isolated stacking context (`.mapa-root` z-index 0 + isolation) and every overlay is portaled to body above Leaflet’s 400–1000 range (dialogs/sheets 1100, popovers/menus/selects/tooltips 1200, toasts 1300). Why: Leaflet panes otherwise paint over modals.
- The project no longer uses Lovable (removed 2026-11-25). The build is a plain `vite.config.ts` (TanStack Start + nitro, default preset `node-server`, override with `NITRO_PRESET`). Database migrations in `supabase/migrations/` are now owned by this repo.
- Keep the map (`MapaNotas`) and the priority-colored markers (`--priority-N`) as they are; the user explicitly wants them preserved through the rewrite.
- Before changing routing behavior, run `npx vitest run src/test/lib/legado.snapshot.test.ts`; the profiles "prioridade" and "menor_roteiro" must keep matching those snapshots.
