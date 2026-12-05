# Verification record — 5 December 2026

This record covers the interactive synthetic-data prototype, not production integrations.

## Automated

- `npm test`: 14 data-contract tests passed, including inclusive date ranges, empty periods, paid/unpaid/cancelled/refunded totals, platform spend and attribution separation.
- `npm run build`: TypeScript and Vite production build passed.
- `npm install`: zero reported dependency vulnerabilities at initial installation.

## Browser workflows observed

- Demo entry; overview period changes from 30 to 7 days alter totals from 90 to 21 orders.
- TikTok + messages objective filter isolates one campaign and changes its spend/metrics.
- Campaign budget saved to browser-local state and reflected in campaign detail.
- Order MS-10481 changed from preparing to shipped; payment remains paid; note and shipping state persist.
- Added scheduled content with title/caption; saved to upcoming schedule without publishing.
- Product stock changed locally with preview and change history.
- Finance expense added; ledger and estimated contribution updated.
- Recommendation converted to persisted task.
- Demo assistant returns period-specific spend matching platform totals.
- Automation run and connector sync produce explicit simulation logs.
- Executive report preview and actual UTF-8 CSV download confirmed. Seven-day report: 21 orders, 24,741 gross paid value, 2,198 refunds, 22,543 net, 5,888 ad spend.
- All main routes reviewed at 390px width; no document horizontal overflow or broken product images observed.
- Browser error/warning log empty during integrated workflow review.

## Boundaries

- Browser-local session is a demonstration and does not protect private data.
- No ad account, order system, email, payment, logistics or AI service is connected.
- Financial figures are illustrative operational measures, not accounting statements.
- Future production requirements are recorded in `production-handoff.md`.
