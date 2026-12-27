# Fusely design

Direction: **Obsidian Glass**. Calm black solids for data, liquid glass for
floating chrome, one prism spectrum for moving bytes. This file is the short
version. The full spec is `Source Code/5.3.2/docs/design-system.md`, and the
values are `Source Code/5.3.2/app/src/design/tokens.css`. Use the tokens; do not
write raw colour values in components.

## 1. Colour

### Surfaces and text (dark theme, the default)

| Token | Value | Use |
|---|---|---|
| `--bg-canvas` | `#000000` | window behind the glass |
| `--surface-base` | `#000000` | content sheet, the download table |
| `--surface-raised` | `#000000` | cards, settings groups |
| `--text-primary` | `#eceef4` | names, values, titles |
| `--text-secondary` | `#a3a7b5` | labels, toolbar icons |
| `--text-tertiary` | `#888da1` | meta, captions, counts |
| `--text-disabled` | `#555a68` | disabled only |
| `--border-subtle / default / strong` | white 6 / 10 / 16 % | hairlines |
| `--divider` | white 5.5 % | row separators |
| `--state-hover` | white 4.5 % | hover layer |
| `--state-selected` | accent 14 % | selected row |

Light theme "Porcelain": canvas `#e6e8ee`, base `#fbfbfd`, primary text
`#111318`, secondary `#4a4f5c`, tertiary `#5e6373`.

### Accent

Default `prism` (Fusely red): `--accent #ff5263`, `--accent-solid #dc1931`,
text on solid `#ffffff`. Other accents: cyan, emerald, amber, rose, graphite.
Every accent also gives `--accent-soft` (14 %), `--accent-border` (35 %),
`--accent-glow`, `--focus-ring` and `--progress-fill`.

### Status colours (fixed, never follow the accent)

| Status | Dark | Light |
|---|---|---|
| completed | `#3dd68c` | `#0a7d50` |
| paused, waiting | `#f5b544` | `#9a5800` |
| failed | `#ff6b6b` | `#c42f35` |
| scheduled, verifying | `#5cc8f0` | `#0a70a0` |
| queued | `#8a8fa0` | `#646979` |

A status always has an icon and a word, never colour alone.

### Spectrum

`--spectrum-1 … 8`: `#8b7bff #6a8cff #46a8ff #2fcbe6 #2ed3a9 #7ad66a #f2c14e
#ff7f8f`. Only for connection lanes, the logo and the completion burst.

## 2. Type

Inter Variable, mono JetBrains Mono. Sizes: `10 / 11 / 12 / 13 / 14 / 16 / 20 /
26 / 34` px. 13 px is the default UI size. Weights 400, 500, 600, 680. Tracking:
`-0.006em` normal, `-0.014em` for 16–20 px, `-0.024em` for 24 px and up,
`0.06em` for UPPERCASE captions. Numbers use tabular figures.

## 3. Space, radius, size

- Space: 4 px grid — 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64.
- Radius: 4 badges, 6 small buttons, 8 controls and rows, 12 panels, 16 dialogs,
  22 app icon tile, 999 pills.
- Controls: 22 / 26 / 30 / 36 px high; default 30. Icon 14 / 16 / 18 / 20 / 24.
- Layout: title bar 40, toolbar 52, sidebar 236, status bar 30, table header 32,
  row 44 (30 in compact density).

## 4. Materials and elevation

Glass is five layers: backdrop blur and saturate, a translucent tint, a
top-down sheen, a 1 px gradient rim, and a top highlight with a soft shadow.
Blur is only on large, mostly static chrome: sidebar, toolbar, status bar,
dialogs, menus, tooltips. Never on rows, badges or repeated items.
Blur is off with `no-blur`, weak GPU, remote desktop, or reduced transparency.

Shadows: `--shadow-1 … 4`, from a hairline to a floating window. Solid surfaces
add `--highlight-top` as a 1 px inner top line.

## 5. Motion

Durations 80 / 140 / 200 / 320 / 480 ms; progress 250 ms, shimmer 1.8 s, status
pulse 2.4 s. Easings: standard `cubic-bezier(.2,0,0,1)`, out
`cubic-bezier(.16,1,.3,1)`, in-out `cubic-bezier(.65,0,.35,1)`, spring
`cubic-bezier(.34,1.36,.64,1)`. Reduced motion removes transforms and loops,
never the state change itself.

## 6. Components

- Button: 30 px high, 8 px radius, `--control-bg` fill, 1 px `--control-border`.
  Primary uses `--accent-solid` with `--accent-contrast` text.
- Icon button: 34 × 34, no border, tooltip carries the label.
- Menu: 210 px minimum, 4 px padding, 24 px rows, 12 px text, 1 px separators
  with 2 px margins. Hover fills with `--accent-solid`.
- Tooltip: 12 px medium text, 5 × 8 px padding, 7 px radius, black background
  with `--text-primary` text in dark mode.
- Status: icon + word + colour. Progress bars use `--progress-fill`.
- Focus: a 2 px accent ring, offset 2 px, always visible for keyboard use.

## 7. Rules

1. Components use semantic tokens, never hex values.
2. Colour never carries meaning alone: pair it with an icon or a word.
3. Contrast: body text at least 4.5:1, large text 3:1, on the glass values.
4. Blur only on large, static chrome.
5. Motion explains a change; it does not decorate.
6. One accent per window; the spectrum stays for data.

## 8. The Windows setup

The installer is part of the product, so it follows the same look.

- Dark mode: black window, `WizardStyle=modern dark` with the title bar
  included, `WizardBackColor` and `WizardImageBackColor` black.
- Text: `--text-primary` on black, in the wizard's own Segoe UI, which keeps
  the text the right size at 100 %, 125 % and 150 %. The setup sets no font size
  of its own.
- Accent: the Fusely red `#dc1931` (`--accent-solid`) for the parts the wizard
  controls; the rest is black and white, as in the app.
- Images: the Fusely app icon on black — `wizard-image.bmp` (164 × 314) beside
  the welcome and finish pages, `wizard-small.bmp` (55 × 55) in the header.
- Words: short, no jargon. "Ready to Install", "Choose Install to continue.
  Your downloads, settings and history will be kept.", "Fusely is ready". The
  button says Install on a new PC and Update over an existing Fusely.
- One setup for install and update. When Microsoft Edge WebView2 is missing,
  the wizard says so, downloads it on a page with a progress bar, and shows a
  second page while it installs.
- Buttons keep the size and weight of the app: one primary action per page.
