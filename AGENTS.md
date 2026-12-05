# Medical Sleep Control Center

This repository contains an Arabic RTL interactive demonstration and a separately authenticated live read-only workspace. Never commit real customer details, tokens, credentials, or financial account snapshots. Demo mutations remain browser-local. Claim a live integration only after a verified authenticated round trip to its source.

- React + TypeScript + Vite. `src/data.ts` is deterministic demo data; `src/types.ts` defines page contracts; `src/ui.tsx` contains shared accessible controls.
- Keep demo and future production security distinct. A browser demo session is not authentication.
- All filters must change the displayed data; download buttons export actual files; expose unavailable integrations accurately.
- Existing brand assets are owned by Medical Sleep. Preserve product details.
- Run `npm run build`, `npm test`, and browser workflow checks before publishing.
- Hash-based navigation and relative assets support GitHub Pages and a future subdomain.
- Live code is under `src/live/`; the WordPress read-only bridge is under `server/wordpress/medical-sleep-bridge/`. Demo credentials never authorize live endpoints.
- Live access uses short-lived, server-validated scopes. Tokens stay in memory and private responses are not cached. No shop or advertising writes are enabled in this pilot.
