# Infralert app: design system

The source of truth for every screen in `app/`. Read it before touching UI.

## Direction

The world is road signage, not "tech dashboard". Screen titles sit on a
**guide-sign panel**: highway green with a white inset rule, like a US exit
sign. Hazards are drawn as **round badges with a pictogram of the hazard type** (pothole, crack, debris, signal, animal, other). Everything else is quiet
iOS-style chrome: a tab bar, grouped lists, plain buttons. The boldness is spent
on those two motifs only.

Mode: Operate (task UI). Phone first (390 x 844), works on desktop.

## Tokens (`src/styles/tokens.css`)

Use the variables, never raw hex in screens.

Light theme only (no dark mode, no black or near-black surfaces). Palette: soft flag
red, white and blue, plus the guide-sign green.

| Token | Value | Use |
|---|---|---|
| `--bg` | #F5F7FA | page (cool off-white) |
| `--surface` | #FFFFFF | grouped lists, sheets, the one card per section |
| `--ink` | #16212E | text (15.2:1 on bg) |
| `--muted` | #5A6675 | secondary text (5.5:1 on bg) |
| `--line` | #E1E6ED | hairlines between rows |
| `--blue` / `--accent` | #2B5A9B | primary buttons, links, selected tab and segment |
| `--blue-soft` | #E9EFF8 | selected backgrounds, info banners |
| `--green` / `--sign` | #2F7A57 | guide-sign panels, drive mode, confirmed status |
| `--green-soft` | #E8F3ED | success banners, confirmed chips |
| `--red` / `--danger` | #B4373F | high severity, destructive actions, failed states |
| `--red-soft` | #FBECED | error banners |
| `--amber` / `--amber-soft` | #9A6200 / #FDF3DC | medium-severity hazard badge |
| `--warn` | #F2B705 | the YOLO detection box and its tag on photos only. Never text |

One color means one thing: blue = act, green = sign and confirmed, red = danger.
Surfaces are flat white on the off-white page with hairline separators. No shadows
except a soft one on floating map controls and sheets.
Type: Overpass (400/600/800), self-hosted via `@fontsource/overpass`.
`--t-large` 32/800 page title, `--t-title` 22/800, `--t-headline` 17/800,
`--t-body` 17/400, `--t-sub` 15/400, `--t-foot` 13/400, `--t-cap` 12/600 (minimum).
Numbers use `font-variant-numeric: tabular-nums`. No monospace except model
output labels drawn on images (`pothole 0.82`).

Spacing (4 pt): `--s1` 4, `--s2` 8, `--s3` 12, `--s4` 16, `--s5` 24, `--s6` 32.
Page inset 16. Card padding 16. Gap between groups 24. More space above a
section heading than below.

Radius: `--r-card` 12, `--r-btn` 12 (large buttons), `--r-sm` 8 (small
buttons, chips), pills only for the map search field and round map buttons.

Icons: Material Symbols Rounded via the `<Icon name="..."/>` component, one
weight (400), filled only for the active tab. No emoji, no unicode glyph icons.

Motion: `--ease` cubic-bezier(.2,.8,.2,1), `--d-fast` 140ms, `--d-mid` 240ms.
One authored moment: the drive-mode hazard alert (diamond slides in, needle
sweeps). Everything else is a plain state change. `prefers-reduced-motion`
turns all of it off.

## Components (`src/components`)

`AppBar` (back, title, trailing actions), `TabBar`, `SignPanel`, `Button`
(variants: primary, secondary, plain, destructive; sizes: lg, sm),
`Group` + `Row` (iOS grouped list), `HazardGlyph` (type pictogram; severity sets color: high red, medium amber, low gray; ring: solid confirmed, dashed pending, faded possibly fixed),
, `ArcGauge`, `Trace` (IMU line), `Skeleton`, `EmptyState`,
`Banner` (offline / info), `Segmented`, `Toggle`, `Icon`.

Reuse them. Do not restyle them per screen.

## Banned in this project

Gradients, glass and blur over content, glows, pulsing dots, corner brackets,
eyebrow labels over headings, uppercase tracked labels, 01/02/03 markers,
big-number stat rows that repeat a headline, colored side borders, emoji,
monospace as decoration, cards inside cards, centered body text (except the
drive-mode readout), sparkle icons, invented statistics or testimonials.

## Copy

All user-facing strings live in `src/strings.ts`. Sentence case. Buttons name
their action ("Upload 2 events", not "Submit"). Calm wording: no "danger", no
exclamation marks. Never claim a report was sent to a city or agency.

## States every screen supports

Default, loading (skeleton, never a bare spinner), empty (says what to do next),
error (names the problem and the recovery), offline where data is remote.
For review, each screen reads `?state=loading|empty|error` and renders that
state with mock data (`src/lib/demoState.ts`).

## Accessibility

Touch targets 44 x 44 minimum. Severity and status always have a text label,
never color alone. Every icon-only control has `aria-label`. Map has a list
alternative. Drive status is announced through a live region. Text scales to
200% without clipping.
