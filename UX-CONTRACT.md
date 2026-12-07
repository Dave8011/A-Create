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
- Supported themes: Royal black navigation rail and terminal, royal blue gradient actions, azure-blue mist sync panels, and gold-and-white gradient live/featured surfaces on a bright ice-pearl workspace.
- Design-context owner/review policy: Update the guide and CSS together for durable system changes.

## Canonical UI Map

| Capability | Canonical owner | Source of truth | Allowed variants | Verification |
|---|---|---|---|---|
| Table Selection | `public/app.js` catalog table | This contract | Current page | Keyboard and browser interaction |
| Folder Sync & Flagging | `public/app.js` + `/api/check-folder-status` | This contract | Browser folder (`webkitdirectory`) or host directory | Sync check and missing-ASIN flagging |
| Select/Listbox | Native `<select>` controls in `public/index.html` | Browser + this contract | Native | Keyboard and browser interaction |
| Date | Not used | N/A | N/A | N/A |
| Form | Native forms in `public/index.html`, handlers in `public/app.js` | API behavior | Settings / import | Browser interaction and API response |
| Scrollbar | `public/style.css` | `DESIGN.md` | Horizontal table overflow on tablet | Computed styles and narrow viewport |
| Toast | `showToast` in `public/app.js` | This contract | Success / info / error | Live-region behavior |
| Confirmation Dialog | `showConfirmDialog` in `public/app.js` | `#confirmActionModal` | Action summary + metadata grid | Keyboard Escape/Tab and click confirmation |
| CRUD | Import, clear, audit, folder sync, and publish handlers | `server.js` endpoints | Catalog operations | API/browser flow; clear and publish require confirmation |

## Component behavior

| Component | Default | Hover | Focus | Active | Disabled | Busy | Error |
|---|---|---|---|---|---|---|---|
| Button | Consistent 36–40px control with royal gradient intent | Elevated lift + hover sheen | Visible royal-blue outline | Pressed scale | Legible and inactive | Stable label + spinner | Persistent callout or toast |
| Input | White, labeled | Border strengthens | Visible royal-blue outline | N/A | Legible and inactive | N/A | Text callout |
| Secret input | Masked, not stored in browser | Border strengthens | Visible royal-blue outline | N/A | N/A | N/A | Server response in callout |
| Search | Clear label and debounced filtering | Border strengthens | Visible royal-blue outline | N/A | N/A | Results count updates | No-results state with reset action |
| Table/list | Current catalog page | Row tint | Native keyboard focus | Checkbox selection | N/A | Separate refresh state | Empty, stale, load error, or no results |

## Dataset navigation

- Admin tables: Catalog listings.
- Exploratory lists: Extra folder ASINs modal (`#extraFoldersModal`).
- URL state: Search, filters, page, and selection are transient in this single-page app.
- Page size: 50.
- Empty/no-results/error/loading treatment: Loading is named, empty data offers settings/import guidance, no-results offers filter reset, API failure offers retry, and stale cached data is labeled.
- Back/scroll restoration: Tabs do not change routes; keep the current tab and table scroll unless the user changes it.
- Selection scope: Checkboxes and header checkbox select the current page only. Clear selection after search/filter/page changes. Show exact selected count. Bulk operations name their count before starting.

## Flow ledger

| Operation | Trigger | Pending | Success destination | Success feedback | Failure recovery | Focus outcome | Source ref |
|---|---|---|---|---|---|---|---|
| Search | Search input | Debounced local filter | Same table | Result count | Clear search | Keep search input focus | `public/app.js` |
| Folder Sync | Select A+ Folder / Sync & Check All | Animated scanner bar | Catalog sync summary + table flags | Ready / Incomplete / Flagged counts | Report missing folder or guide folder selection | Sync summary | `public/app.js`, `/api/check-folder-status` |
| Bulk action | Publish All Ready / Push selected / Publish full catalog | Confirmation modal -> Queue progress | Queue tab | API job result | Keep queue details and report failures; Retry Failed shortcut | Queue heading or progress | `/api/publish-asin`, `/api/start-bulk-batch`, `/api/batch-status` |
| Upload | Import listings | Disabled submit button | Catalog tab | Imported count | Keep form values and show error | Import action | `/api/upload-sku-asin` |
| Clear catalog | Clear action + confirmation | Wait for API response | Empty catalog | Explicit success message | Preserve current data and show error | Catalog heading | `/api/clear-listings` |
| Audit | Audit selected / row | Per-ASIN status | Same table | Verified live result or unavailable/error | Keep prior status when verification fails | Audit trigger | `/api/audit-asin` |

## Navigation and responsive behavior

- Route document title policy: Keep a descriptive product title.
- Route error / 403 page behavior: API failure is shown inline or by toast; do not convert failure into empty or offline status.
- Breadcrumb/tab/route-state policy: Four workspace destinations with a single active destination and a matching page title.
- Sidebar/drawer/bottom-sheet transformation: Desktop royal-black sidebar; sticky compact top bar with 4-destination grid on mobile.
- Motion policy: Short transitions, button hover sheen, and scanner feedback; honor `prefers-reduced-motion`.
- Responsive table strategy: Horizontal scrolling on intermediate screens; responsive labeled card layout at `<= 768px` keeping all columns and action buttons directly reachable.
- Truncation/full-value access: Product titles use a title attribute; identifiers remain monospaced and readable.
- Focus restoration and sticky-obstruction policy: Return focus to the triggering control when closing overlays.

## Overlays and feedback

- Dialog primitive: Accessible modal overlay implementation with focus trapping.
- Destructive confirmation levels: Custom confirmation modal before clearing catalog or publishing single/bulk listings.
- Toast placement/duration/deduplication: One bottom-right live region (full-width bottom on mobile), short plain-text messages.
- Alert/banner scope and persistence: Connection, folder-flag, and upload feedback remain in the owning panel.
- Layer/z-index contract: Dialog above page; toasts above dialogs.

## Verification

- Required static commands: `node --check public/app.js`, `node --check server.js`, `node --check spapi_client.js`.
- Browser/device/locale/theme matrix: Chromium desktop (`1440x900`) and mobile (`390x844`); English; royal-black, royal-blue, azure-mist, and gold-and-white palette.
- Accessibility checks: Keyboard focus, labels, status announcements, reduced motion.
- CRUD full-flow evidence: Import, folder sync & flagging, clear confirmation, and queue validation exercised in sandbox/test mode.
