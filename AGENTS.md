# Medical Sleep Control Center

This repository is an Arabic RTL interactive demonstration with synthetic business data. Never include real customer details, API credentials, or claim live integrations. All demo mutations are browser-local only.

- React + TypeScript + Vite. `src/data.ts` is deterministic demo data; `src/types.ts` defines page contracts; `src/ui.tsx` contains shared accessible controls.
- Keep demo and future production security distinct. A browser demo session is not authentication.
- All filters must change the displayed data; download buttons export actual files; expose unavailable integrations accurately.
- Existing brand assets are owned by Medical Sleep. Preserve product details.
- Run `npm run build`, `npm test`, and browser workflow checks before publishing.
- Hash-based navigation and relative assets support GitHub Pages and a future subdomain.
