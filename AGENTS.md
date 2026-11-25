<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules (Roteirizador de Notas)

- Source data is read only from the user's Excel files in the browser (SheetJS, `src/lib/excel/`); never import spreadsheet rows into the database — the database stores only saved schedules (programacoes, equipes, atribuicoes). Why: the spec keeps Excel as the single source of truth.
- Routing rules live as pure, tested functions in `src/lib/routing/` (distance, metrics, optimize, autoAssign, manual) and take a `DistanciaFn`; UI and store must call them instead of re-implementing math. Why: lets us swap straight-line distance for OSRM without touching UI.
- Working state (teams, routes, locks, settings) lives in the zustand store `src/store/useAppStore.ts`, persisted to localStorage with `skipHydration` and rehydrated in `Workspace` after mount. Why: avoids SSR hydration mismatch and keeps the draft across reloads/sign-in.
- The workspace renders inside `<ClientOnly>` and Leaflet + markercluster load via dynamic import inside `MapaNotas` (lazy). Why: Leaflet touches `window` at import time and breaks SSR.
- Map marker/route colors use CSS tokens (`--priority-N`, `--team-N`); SVG polylines resolve them at runtime with `resolverCor`. Why: SVG attributes can't read `var()`.
- Layering: the map is an isolated stacking context (`.mapa-root` z-index 0 + isolation) and every overlay is portaled to body above Leaflet’s 400–1000 range (dialogs/sheets 1100, popovers/menus/selects/tooltips 1200, toasts 1300). Why: Leaflet panes otherwise paint over modals.
