# UX Contract

## Product context

- Audience: Marketplace operators managing Amazon A+ catalog content.
- Primary jobs: Load real listings, search and filter them, audit live status, prepare assets, publish selected/all listings, and configure database/SP-API connections.
- Target market(s): Multiple Amazon marketplaces; India is the documented default.
- Active locales: English UI; catalog values follow the source system.
- Language/content register: Plain English, sentence case, action-first labels.
- Timezone/calendar policy: No date-entry workflow. API timestamps are display/audit metadata.
- Accessibility target: WCAG 2.2 AA intent; browser-level checks are required for changed interactions.

## Business-context sources

| Domain / scope | Authoritative source | Source type | Reviewed date |
|---|---|---|---|
| Product capabilities and marketplace defaults | `README.md` | Product documentation | 2026-11-16 |
| Catalog, publication, and audit behavior | `server.js`, `db.js`, `spapi_client.js` | API and implementation evidence | 2026-11-16 |
| Permission, retention, and legal policy | No maintained policy found | Unresolved project documentation | 2026-11-16 |

## Visual contract

- Project `DESIGN.md`: `DESIGN.md`.
- Token ownership model: Existing runtime CSS remains canonical.
- Runtime design-system/token source: `public/style.css` root variables.
- Mapping/export/adapters: `DESIGN.md` mirrors the root variables; no generated adapter.
- Token drift gate: Compare root variables with `DESIGN.md` during UI changes.
- Supported themes: Off-white workspace with a near-black navigation rail, restrained navy gradient actions, and a green-pearl success surface.
- Design-context owner/review policy: Update the guide and CSS together for durable system changes.

## Canonical UI Map

| Capability | Canonical owner | Source of truth | Allowed variants | Verification |
|---|---|---|---|---|
| Table Selection | `public/app.js` catalog table | This contract | Current page | Keyboard and browser interaction |
| Select/Listbox | Native `<select>` controls in `public/index.html` | Browser + this contract | Native | Keyboard and browser interaction |
| Date | Not used | N/A | N/A | N/A |
| Form | Native forms in `public/index.html`, handlers in `public/app.js` | API behavior | Settings / import | Browser interaction and API response |
| Scrollbar | `public/style.css` | `DESIGN.md` | Horizontal table overflow | Computed styles and narrow viewport |
| Toast | `showToast` in `public/app.js` | This contract | Success / warning / info / error | Live-region behavior |
| CRUD | Import, clear, audit, and publish handlers | `server.js` endpoints | Catalog operations | API/browser flow; clear requires confirmation |

## Component behavior

| Component | Default | Hover | Focus | Active | Disabled | Busy | Error |
|---|---|---|---|---|---|---|---|
| Button | Consistent 40px control with intent-based color | Subtle surface change | Visible navy-blue outline | Pressed surface | Legible and inactive | Stable label area | Persistent callout or toast |
| Icon button | Not used for primary actions | N/A | Visible navy-blue outline | N/A | N/A | N/A | N/A |
| Input | White, labeled | Border strengthens | Visible navy-blue outline | N/A | Legible and inactive | N/A | Text callout |
| Secret input | Masked, not stored in browser | Border strengthens | Visible navy-blue outline | N/A | N/A | N/A | Server response in callout |
| Search | Clear label and debounced filtering | Border strengthens | Visible navy-blue outline | N/A | N/A | Results count updates | No-results state with reset action |
| Textarea | Native resize behavior unless explicitly constrained | Border strengthens | Visible navy-blue outline | N/A | N/A | N/A | Text callout |
| Table/list | Current catalog page | Row tint | Native keyboard focus | Checkbox selection | N/A | Separate refresh state | Empty, stale, load error, or no results |

## Dataset navigation

- Admin tables: Catalog listings.
- Exploratory lists: None.
- URL state: Search, filters, page, and selection are transient in this single-page app.
- Page size: 50.
- Empty/no-results/error/loading treatment: Loading is named, empty data offers settings/import guidance, no-results offers filter reset, API failure offers retry, and stale cached data is labeled.
- Back/scroll restoration: Tabs do not change routes; keep the current tab and table scroll unless the user changes it.
- Selection scope: Checkboxes and header checkbox select the current page only. Clear selection after search/filter/page changes. Show exact selected count. Bulk operations name their count before starting.

## Flow ledger

| Operation | Trigger | Pending | Success destination | Success feedback | Failure recovery | Focus outcome | Source ref |
|---|---|---|---|---|---|---|---|
| Search | Search input | Debounced local filter | Same table | Result count | Clear search | Keep search input focus | `public/app.js` |
| Bulk action | Push selected / catalog update | Queue progress | Queue tab | API job result | Keep queue details and report failures | Queue heading or progress | `/api/start-bulk-batch`, `/api/batch-status` |
| Upload | Import listings | Disabled submit button | Catalog tab | Imported count | Keep form values and show error | Import action | `/api/upload-sku-asin` |
| Clear catalog | Clear action + confirmation | Wait for API response | Empty catalog | Explicit success message | Preserve current data and show error | Catalog heading | `/api/clear-listings` |
| Audit | Audit selected / row | Per-ASIN status | Same table | Verified live result or unavailable/error | Keep prior status when verification fails | Audit trigger | `/api/audit-asin` |

## Navigation and responsive behavior

- Route document title policy: Keep a descriptive product title.
- Route error / 403 page behavior: API failure is shown inline or by toast; do not convert failure into empty or offline status.
- Breadcrumb/tab/route-state policy: Four workspace destinations with a single active destination and a matching page title.
- Sidebar/drawer/bottom-sheet transformation: Desktop near-black sidebar; horizontal destination strip on narrow screens.
- Motion policy: Short transitions and one-shot entrance cues; no ambient decoration; honor `prefers-reduced-motion`.
- Responsive table strategy: Horizontal scrolling below the table's natural width; do not hide required columns.
- Truncation/full-value access: Product titles use a title attribute; identifiers remain monospaced and readable.
- Focus restoration and sticky-obstruction policy: Return focus to the triggering control when closing overlays where practical.

## Overlays and feedback

- Dialog primitive: Existing modal overlay implementation.
- Destructive confirmation levels: Confirm before clearing catalog; publication confirmation names the item count.
- Toast placement/duration/deduplication: One bottom-right live region, short plain-text messages.
- Alert/banner scope and persistence: Connection and upload failures remain in the owning settings/form area.
- Tooltip delay/dismissal: Native title only for supplemental short labels.
- Unsaved-changes behavior: No in-app navigation guard currently; settings are submitted explicitly.
- Layer/z-index contract: Dialog above page; toasts above dialogs.

## Async and resilience

- Mutation default: Pessimistic for API-backed actions; queue progress is server-reported.
- Idempotency and duplicate-submit policy: Disable the active action while submitting.
- Auto-save/draft recovery: Non-secret connection preferences may persist in local storage; secrets do not.
- Offline/read-stale/write behavior: Show labeled cached catalog after a failed refresh; do not let cached data replace a successful empty response.
- Retry/backoff/timeout behavior: User-triggered catalog refresh/retry; queue status polling during a running job.
- Version conflict and multi-tab behavior: Not defined by the API.
- Session expiry/re-authentication: No app session flow documented.
- Long-running progress and return path: Queue reports processed, successful, failed, and server status.
- Stale-request cancellation/invalidation and pending-state ownership: Catalog server response is canonical; refresh overwrites local cache.
- Dialog/form preservation and retry after mutation failure: Keep entered settings and report API errors.

## Validation

- Schema/validation layer: API endpoint validation and client-side asset preflight.
- Trigger timing: On explicit preflight or form action.
- Error summary/inline policy: Show per-slide state or form callout.
- Server error mapping: Display safe plain-text API messages.
- Sensitive-value handling: Secrets remain in server configuration; do not write secrets to local/session storage or logs.
- `noValidate`, first-invalid focus, duplicate-submit prevention, unsaved changes, and submit recovery: Native validation; disable pending controls and retain non-sensitive field values.

## Permission and clipboard

- Permission UI strategy: Show endpoint access errors in the owning panel.
- Clipboard copy policy: No clipboard behavior.
- Disabled-state explanation: Explain selection/connection prerequisites in visible text.

## Verification

- Required static commands: `node --check public/app.js`, `node --check server.js`.
- Browser/device/locale/theme matrix: Chromium desktop and narrow viewport; English; off-white, near-black, navy, and green-pearl palette.
- Accessibility checks: Keyboard focus, labels, status announcements, reduced motion.
- Canonical sibling flow used for comparison: Catalog row audit and selected audit.
- Project audit command/result: Not configured.
- CRUD full-flow evidence: Import, catalog refresh, clear confirmation, and queue start should be exercised without invoking live publication during UI verification.
- Failure-path evidence: API unavailable and asset missing states should remain distinguishable from verified failures/success.
