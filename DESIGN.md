---
version: alpha
name: A+ Content Operations
description: A calm, off-white workspace for marketplace operators.
colors:
  primary: "#263c60"
  navy: "#355780"
  background: "#f3f4f2"
  surface: "#ffffff"
  surface-soft: "#f8f9f8"
  green-pearl-start: "#f8fbf8"
  green-pearl-end: "#e3efe7"
  rail: "#171c22"
  border: "#dfe4e2"
  focus: "#5075a8"
  text: "#171b20"
  text-secondary: "#303943"
  text-muted: "#64707a"
  success: "#23684e"
  warning: "#835600"
  danger: "#a33232"
  info: "#365a78"
typography:
  sans:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
rounded:
  sm: "6px"
  md: "9px"
  lg: "12px"
spacing:
  sidebar-width: "232px"
  page-inset: "34px"
  section-gap: "18px"
motion:
  fast: "120ms"
  normal: "180ms"
  easing: "cubic-bezier(.2, .7, .2, 1)"
components:
  button:
    primary: "Restrained navy gradient with a white label"
    secondary: "White surface with a fine cool-gray border"
    focus: "Visible 3px navy-blue focus ring"
  card:
    surface: "White with a fine gray-green border"
    elevation: "Subtle shadow for separation; no blur or glow"
  table:
    density: "Comfortable rows, compact headings, horizontal overflow on narrow screens"
  status:
    success: "Green text with a soft green-pearl surface"
    warning: "Ochre text on a pale warm surface"
    error: "Red text on a pale red surface"
---

# A+ Content Operations Design System

## Direction

The workspace uses the operator's requested palette: off-white work surfaces, near-black navigation and text, navy for primary actions, and a subtle green-pearl treatment for positive catalog status. Gradients are limited to the navy action/navigation accent and positive-status surface. Operational content stays flat and readable.

The product is a marketplace operations tool. Catalog review, slide preparation, publication monitoring, and connection settings should be easy to scan and use without fighting crowded controls. System fonts keep the application fast and independent of external font services.

## Product context

- **Audience and primary job:** Marketplace operators loading a real catalog, auditing A+ status, preparing slide assets, and publishing content in batches.
- **Target market(s):** Amazon marketplaces, with India as the documented default in `README.md`.
- **Language:** English interface; marketplace and catalog values follow the selected source.
- **Usage:** Desktop-first catalog work with responsive review on smaller screens.
- **Register:** Professional product utility. Use direct labels and sentence case.
- **Memorable signature:** Black workspace rail, clear off-white content canvas, navy actions, and a restrained pearl-green success surface.
- **Anti-references:** Crowded action rows, inconsistent button sizing, glass effects, glow, decorative icons, and invented sample data.
- **Token ownership:** `public/style.css` owns runtime values. Keep this guide synchronized with its `:root` tokens.

## Colors and type

Use near-black for the navigation rail and main text. Off-white separates the workspace from its white working panels. Navy gradient is reserved for the primary action and selected navigation/filter states. The green-pearl gradient is reserved for approved/live status surfaces. Warning and error colors remain pale and legible.

Use system sans-serif for headings, controls, and tables, with system monospace only for identifiers, paths, and execution output. Avoid remote font dependencies. Use clear text labels and native controls; no decorative emoji or unlabeled icon buttons.

## Layout and interaction

At desktop widths, the 232px left rail spans the workspace, while page heading, metrics, and active content align on a shared main column. Keep page insets consistent. The catalog uses a distinct search/action row and a separate, wrapping status-filter row. Maintain common button heights and align action groups by their baseline.

At narrower widths, navigation becomes a horizontal strip, metrics reflow to two or three columns, and the listing table scrolls within its own container. Forms and actions stack before they become cramped. Never introduce page-wide horizontal overflow.

Controls need visible keyboard focus, readable disabled states, and a clear pending state. Respect reduced-motion preferences. Confirm destructive catalog operations and publication work. Display values from the API; unknown or not-yet-loaded values remain unknown rather than becoming sample metrics.

## Motion

Use short, eased feedback for tab changes, button presses, slide previews, and validation results. Stagger small groups only by a few milliseconds so the interface feels responsive without delaying work. Avoid ambient or looping decoration; honor `prefers-reduced-motion` by removing movement and shortening transitions.

## Surfaces and status

Use one-pixel borders and restrained elevation to distinguish white panels from the off-white canvas. Do not add glow or blur. Approved state may use a pale green-pearl background; other state colors stay as text plus a pale surface. Keep data tables readable and identifiers monospaced.

## Data integrity

Show the source and freshness of catalog data. Metrics, validation, and queue progress use actual server responses. Distinguish a verified live status from an unavailable or unverified status. Templates may contain example headers only; sample product rows must not appear as loaded catalog data.
