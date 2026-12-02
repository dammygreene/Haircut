# 03. Visual Design System

## 1. Design character

**Modern institutional fintech, not generic cyberpunk.** Use a restrained dark interface with crisp typography, generous spacing and careful data visualisation. The product should feel expensive, considered and readable.

Avoid:

- Neon glow around every card.
- Excessive gradients or glassmorphism.
- Huge dashboard tiles with little information.
- Random decorative charts.
- Multiple competing accent colours.
- Tiny grey labels that are impossible to read.

## 2. Colour tokens

Use CSS variables so themes can be adjusted centrally.

| Token | Suggested value | Use |
|---|---|---|
| `--bg` | `#0B1015` | Main application background |
| `--surface-1` | `#111922` | Sidebar and primary surface |
| `--surface-2` | `#17212C` | Cards and raised panels |
| `--surface-3` | `#1D2935` | Hover and selected surfaces |
| `--border` | `#263442` | Dividers and outlines |
| `--text-primary` | `#F3F6F8` | Headings and primary values |
| `--text-secondary` | `#A6B2BF` | Supporting copy |
| `--text-muted` | `#7F8C99` | Metadata; not for critical values |
| `--accent` | `#65D6B0` | Primary actions and positive/neutral highlights |
| `--info` | `#72A7E8` | Informational state |
| `--warning` | `#E9B86C` | Caution and incomplete data |
| `--danger` | `#E47D7D` | High risk and errors |

Do not rely on these sample values without checking actual contrast. Adjust tokens where needed to meet WCAG AA.

## 3. Typography

Use Geist Sans or Inter for UI. Use a tabular-numeric font feature for prices, percentages and counts. Use a restrained monospace face such as Geist Mono for mint addresses, transaction signatures, IDs and raw values.

Recommended hierarchy:

- Page title: 28-32 px desktop, 24-28 px mobile, semibold.
- Section title: 18-20 px, semibold.
- Card title: 14-16 px, medium.
- Body: 14-16 px, regular.
- Supporting label: 12-13 px, medium. Never shrink key data below 12 px.
- Numeric hero value: 32-40 px desktop, responsive down to 28 px mobile.

Use sentence case. Avoid all-caps except for short status tags.

## 4. Layout and spacing

- Use an 8 px spacing scale: 4, 8, 12, 16, 24, 32, 40, 48, 64.
- Desktop sidebar: approximately 224 px wide, collapsible only if needed.
- Main content max width: 1440 px.
- Standard page gutters: 32 px desktop, 20 px tablet, 16 px mobile.
- Main content top spacing: 28-36 px.
- Cards: 12-16 px radius, 1 px border, minimal shadow.
- Keep charts and tables aligned to the same content grid.

## 5. Components

### Buttons

- Primary: filled accent background, dark readable text, clear hover/focus.
- Secondary: surface background with border.
- Tertiary: text-only for low-priority actions.
- Destructive actions are not part of the main MVP.

### Badges

Use text labels with a subtle background and border. Required labels include `LIVE DATA`, `QUOTE-BASED`, `SIMULATED`, `STALE`, `VERIFIED COLLATERAL`, `WATCHLIST`, `ONCHAIN VERIFIED`.

### Data values

Use tabular numerals, consistent decimal precision and aligned right edges in tables. Add currency and unit labels. Avoid ambiguous abbreviations for small or high-value numbers.

### Tables

Use compact but comfortable rows (56-64 px). Sticky header on desktop if the table is long. Provide an empty state that explains how to change filters.

### Charts

Use line/area charts only when they communicate a time trend. Use comparison bars for scenario recovery. Add units, axis labels and tooltip values. Do not use 3D charts or decorative donut charts.

### Inputs

Visible labels above fields. Use helper text for token units and allowed ranges. Keep sliders paired with numeric inputs for stress percentages.

### Toasts

Use short, specific copy: "Mint address copied", "Assessment saved", "Attestation confirmed". Errors must say what failed and what the user can do next.

## 6. Motion

Motion should clarify state, not decorate. Use 120-180 ms transitions for hover/focus and 180-240 ms for panel transitions. Respect reduced-motion preferences. Do not animate market values continuously or imply streaming data if values update on a polling interval.

## 7. Responsive breakpoints

Use the framework defaults consistently. Suggested breakpoints:

- Small: below 640 px.
- Medium: 640-1023 px.
- Large: 1024-1279 px.
- Wide: 1280 px and above.

At small widths, collapse the sidebar into bottom navigation, reduce chart complexity and use stacked data sections. Do not merely shrink the desktop table until it becomes unreadable.
