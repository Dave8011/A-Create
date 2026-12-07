---
version: beta
name: A+ Content Studio
description: A royal-black, royal-blue, azure-mist, and gold-and-white workspace for Amazon A+ operations.
colors:
  primary: "#1d4ed8"
  royal-blue-start: "#102a6e"
  royal-blue-end: "#2563eb"
  royal-black-start: "#060912"
  royal-black-end: "#15223e"
  blue-mist-start: "#f8fbff"
  blue-mist-end: "#e1ecff"
  gold-white-start: "#ffffff"
  gold-white-end: "#f8e8b6"
  gold-accent: "#e5be53"
  background: "#eef3fb"
  surface: "#ffffff"
  surface-soft: "#f6f9ff"
  rail: "#090d16"
  border: "#dce4f2"
  focus: "#2563eb"
  text: "#0f172a"
  text-secondary: "#263248"
  text-muted: "#5a687d"
  success: "#156d4c"
  warning: "#925b00"
  danger: "#b42336"
  info: "#1d4b94"
typography:
  sans:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
spacing:
  sidebar-width: "248px"
  page-inset: "28px"
  section-gap: "18px"
motion:
  fast: "140ms"
  normal: "220ms"
  easing: "cubic-bezier(.16, 1, .3, 1)"
components:
  button:
    primary: "Royal blue gradient with white label and gold-accent hover sheen"
    dark: "Royal black gradient for primary folder selection"
    secondary: "White or azure-mist surface with crisp blue-tinted border"
    focus: "Visible 3px royal-blue focus ring"
  card:
    surface: "White or blue-mist gradient with hairline border and subtle royal elevation"
    featured: "Gold-and-white gradient surface for live Amazon KPI and active ASIN context"
  table:
    density: "Comfortable desktop rows with sticky header; stacked responsive card layout on mobile"
  status:
    success: "Emerald text on soft mint gradient"
    warning: "Amber text on ivory-gold surface"
    error: "Crimson text on soft rose surface with flag indicators"
---

# A+ Content Studio Design System

## Direction

The workspace pairs a **Royal Black gradient** navigation rail and execution terminal with a luminous **Azure Blue mist** sync studio, **Royal Blue gradient** primary actions, and refined **Gold & White gradient** highlights for live marketplace status and executive callouts.

## Product context

- **Audience and primary job:** Marketplace operators selecting a local A+ asset folder, verifying every catalog ASIN against that folder, flagging missing or incomplete ASINs, auditing live Amazon status, and publishing in bulk or per ASIN.
- **Target market(s):** Amazon marketplaces, with India as the documented default in `README.md`.
- **Token ownership:** `public/style.css` owns runtime `:root` tokens; keep this guide aligned with `public/style.css`.

## Layout and interaction

- Desktop displays a fixed `248px` Royal Black left rail (`position: fixed` with internal scroll when needed) alongside the `.app-workspace` canvas, keeping navigation and live Ready/Missing counts accessible while scrolling long ASIN lists.
- The 5 KPI cards remain focused on the **Catalog** tab (`data-active-tab="listings-tab"`), paired with a compact Royal Black → Royal Blue **Folder Sync** hero, Gold & White / Azure Blue action controls, configurable rows-per-page (`25`/`50`/`100`), a floating bottom bulk-action bar when rows are selected, and a scroll-to-top button.
- Tablet and mobile reflow navigation into a sticky top bar + 4-destination grid, stack controls cleanly at full width (`>= 38–44px` tap targets), and transform catalog rows into labeled responsive cards so every column and action button remains immediately accessible without awkward horizontal hunting.
- Custom confirmation modals replace browser `confirm()` prompts, and `prefers-reduced-motion: reduce` disables movement and animations cleanly.
