---
version: alpha
name: CareUI
description: >-
  The design system of CARE, the open-source EMR and hospital management
  system built by Open Healthcare Network and verified as a Digital Public
  Good. CareUI components (ohcnetwork/careui) on Tailwind CSS v4 and Base UI,
  themed by src/style/careui.css.
---

# CARE design system

## Overview

CARE is the record a hospital runs on. Doctors on rounds, nurses at the
station, front-desk staff registering patients, pharmacists dispensing,
lab and billing staff, and the administrators who set facilities up all
work in it, most of a shift, every shift. They use it on shared
workstations with dated monitors, on tablets carried to the bedside, and on
phones over a ward's patchy mobile data. The room is usually lit by tube
lights, and the work is usually interrupted. The product's stated goal is
to improve the quality and accessibility of public healthcare. The
interface serves that goal by being dependable.

**The reference is a well-kept ward register on the nursing station's
terminal,** not a SaaS dashboard. It has the clarity of a printed clinical
form. Every field is labelled and every value sits where the eye expects
it, in the same place on every patient. Nothing has to be learned twice,
and nothing performs. A nurse at 3 a.m. should be able to find the value,
act on it, and trust that the click took, without hunting or guessing.

This is an **Operate** surface: people come to finish a task. Ambition shows
as precision and restraint. Scanability, consistency across modules
(patients, encounters, pharmacy, billing, scheduling) and the real usage
scene decide every trade-off. Familiar patterns earn their place; novelty
has to justify itself in saved seconds or avoided errors.

Principles, in priority order:

1. **The data is the interface.** Values, names and statuses carry the
   weight; chrome recedes. Typography and alignment do the work that boxes,
   colour and decoration would do elsewhere.
2. **Calm until it matters.** The norm is quiet. Colour and weight are
   spent where the reader must act: a cancelled payment, an abnormal vital,
   an overdue dose. Where almost every row shares a status, the shared one
   is plain text and only the others get a badge.
3. **Built for the worst device in the building.** Phone-sized touch targets
   (44–48px), layouts that hold at 320px and at a 125% font size, and pages
   that keep the last good data on screen over a slow connection instead of
   flashing to a skeleton.
4. **Accessible by configuration, not by exception.** Users choose their
   font size (87.5–125%), high contrast, a colour-vision theme
   (protanopia/deuteranopia, tritanopia) and reduced motion
   (`src/context/AppearanceContext.tsx`). Every screen must work under every
   combination of these.
5. **Written for translation.** English is the source; Hindi, Kannada,
   Malayalam, Marathi and Tamil ship alongside it, and Malayalam and Tamil
   strings run much longer. No layout may depend on the length of an English
   label.

## Colors

```yaml
# Each role token has the name of its CSS variable in src/style/careui.css
# (`muted-foreground` is `--muted-foreground`, used as `text-muted-foreground`)
# and points to the Tailwind colour that variable uses. Only the Tailwind
# palette below holds literal values: Tailwind's own, from tailwindcss/theme.css.
colors:
  # Brand: careui.css --primary-50 … --primary-950 (emerald in the default
  # theme; blue or rose under the colour-vision themes).
  primary-50: "{colors.emerald.50}"
  primary-100: "{colors.emerald.100}"
  primary-200: "{colors.emerald.200}"
  primary-300: "{colors.emerald.300}"
  primary-400: "{colors.emerald.400}"
  primary-500: "{colors.emerald.500}"
  primary-600: "{colors.emerald.600}"
  primary-700: "{colors.emerald.700}"
  primary-800: "{colors.emerald.800}"
  primary-900: "{colors.emerald.900}"
  primary-950: "{colors.emerald.950}"
  primary: "{colors.primary-800}"
  primary-foreground: "{colors.primary-50}"

  # Surfaces, lightest to strongest
  background: "{colors.white}"
  soft-background: "{colors.neutral.50}"
  muted-background: "{colors.neutral.100}"
  strong-background: "{colors.neutral.200}"
  muted: "{colors.neutral.100}"
  card: "{colors.white}"
  card-foreground: "{colors.neutral.950}"
  popover: "{colors.white}"
  popover-foreground: "{colors.neutral.950}"
  accent: "{colors.neutral.100}"
  accent-foreground: "{colors.neutral.900}"
  sidebar: "{colors.neutral.100}"
  sidebar-foreground: "{colors.neutral.950}"
  sidebar-primary: "{colors.primary-800}"
  sidebar-accent: "{colors.neutral.200}"

  # Text, strongest to quietest
  foreground: "{colors.neutral.950}"
  muted-foreground: "{colors.neutral.700}"
  soft-foreground: "{colors.neutral.600}"
  placeholder-foreground: "{colors.neutral.500}"
  disabled-foreground: "{colors.neutral.300}"
  inverse-foreground: "{colors.white}"

  # Lines and focus
  soft-border: "{colors.neutral.100}"
  border: "{colors.neutral.200}"
  strong-border: "{colors.neutral.300}"
  stronger-border: "{colors.neutral.400}"
  input: "{colors.neutral.300}"
  ring: "{colors.primary-600}"

  # Danger
  destructive: "{colors.red.600}"
  destructive-foreground: "{colors.red.50}"

  # Observation charts: index.css --plot-*. Set as literal values there, so
  # the colour-vision themes (which remap red and green) leave them alone.
  plot-abnormal: "{colors.amber.600}"
  plot-abnormal-text: "{colors.amber.800}"
  plot-abnormal-surface: "{colors.amber.50}"
  plot-critical: "{colors.red.800}"
  plot-critical-text: "{colors.red.800}"
  plot-critical-surface: "{colors.red.50}"

  # Charts, in series order: careui.css --chart-1 … --chart-5
  chart-1: "{colors.orange.600}"
  chart-2: "{colors.primary-600}"
  chart-3: "{colors.cyan.900}"
  chart-4: "{colors.amber.400}"
  chart-5: "{colors.yellow.500}"

  # Tailwind palette: the steps the roles and Badge variants use.
  white: "#FFFFFF"
  emerald:
    "50": "oklch(97.9% 0.021 166.113)"
    "100": "oklch(95% 0.052 163.051)"
    "200": "oklch(90.5% 0.093 164.15)"
    "300": "oklch(84.5% 0.143 164.978)"
    "400": "oklch(76.5% 0.177 163.223)"
    "500": "oklch(69.6% 0.17 162.48)"
    "600": "oklch(59.6% 0.145 163.225)"
    "700": "oklch(50.8% 0.118 165.612)"
    "800": "oklch(43.2% 0.095 166.913)"
    "900": "oklch(37.8% 0.077 168.94)"
    "950": "oklch(26.2% 0.051 172.552)"
  neutral:
    "50": "oklch(98.5% 0 0)"
    "100": "oklch(97% 0 0)"
    "200": "oklch(92.2% 0 0)"
    "300": "oklch(87% 0 0)"
    "400": "oklch(70.8% 0 0)"
    "500": "oklch(55.6% 0 0)"
    "600": "oklch(43.9% 0 0)"
    "700": "oklch(37.1% 0 0)"
    "900": "oklch(20.5% 0 0)"
    "950": "oklch(14.5% 0 0)"
  red:
    "50": "oklch(97.1% 0.013 17.38)"
    "100": "oklch(93.6% 0.032 17.717)"
    "600": "oklch(57.7% 0.245 27.325)"
    "700": "oklch(50.5% 0.213 27.518)"
    "800": "oklch(44.4% 0.177 26.899)"
    "900": "oklch(39.6% 0.141 25.723)"
  amber:
    "50": "oklch(98.7% 0.022 95.277)"
    "400": "oklch(82.8% 0.189 84.429)"
    "600": "oklch(66.6% 0.179 58.318)"
    "800": "oklch(47.3% 0.137 46.201)"
  orange:
    "100": "oklch(95.4% 0.038 75.164)"
    "600": "oklch(64.6% 0.222 41.116)"
    "900": "oklch(40.8% 0.123 38.172)"
  green:
    "100": "oklch(96.2% 0.044 156.743)"
    "900": "oklch(39.3% 0.095 152.535)"
  indigo:
    "100": "oklch(93% 0.034 272.788)"
    "900": "oklch(35.9% 0.144 278.697)"
  cyan:
    "900": "oklch(39.8% 0.07 227.392)"
  yellow:
    "100": "oklch(97.3% 0.071 103.193)"
    "500": "oklch(79.5% 0.184 86.047)"
    "900": "oklch(42.1% 0.095 57.708)"
  blue:
    "100": "oklch(93.2% 0.032 255.585)"
    "900": "oklch(37.9% 0.146 265.522)"
```

Colour comes from one brand hue on a field of neutral greys.

- **In code, use the variable, not the colour.** Write `bg-primary`,
  `text-muted-foreground`, `border-border` (or `var(--primary)` in CSS),
  never `bg-emerald-800` or a hex value. The palette is listed so you know
  what a role resolves to, not so you can bypass it. The one exception is
  Badge variants and charts, which name Tailwind hues on purpose.
- **Emerald** ({colors.primary}, `--primary` → `--primary-800` →
  `emerald-800`) is the only brand colour. It marks the
  main action in a region, the current place in navigation, links, focus
  ({colors.ring}) and selection. It is deep (the 800 step) so that white
  text on it and it on white both pass AA by a wide margin. The lighter
  steps are for containers and hover states, never for text on white.
- **Neutrals carry everything else.** Text has four steps, each with one
  job:
  - {colors.foreground} (`text-foreground`) for content;
  - {colors.muted-foreground} (`text-muted-foreground`, 10:1 on white) for
    secondary text in rows and cards;
  - {colors.soft-foreground} (`text-soft-foreground`, 7.8:1) for
    descriptions and labels inside overlays, as CareUI's
    `DialogDescription` and `DropdownMenuLabel` use it;
  - {colors.placeholder-foreground} (4.7:1) for placeholders only.

  {colors.disabled-foreground} is for disabled controls, never for
  content.

- **Which grey fill.** CareUI has several names for the same light grey.
  Each name says what the fill is for, so use the name that matches:
  - `bg-muted-background` for a static region (table header, group header,
    `tertiary` button);
  - `bg-muted` for an interactive state (hover, pressed, expanded);
  - `bg-accent` (with `text-accent-foreground`) for the focused item in a
    menu or list;
  - `bg-soft-background` for the faintest panel on a page;
  - `bg-strong-background` for a selected-but-neutral fill.

  `background`, `card` and `popover` are all white. Use the one that
  matches the surface: CareUI's Card and Popover already apply theirs.

- **Status colours are reserved for status**, and come only through
  Badge variants: a light Tailwind step (100) behind a dark one (900).
  Which status gets which variant is set per record type in its
  `*_STATUS_COLORS` map (see Components → Badges), never per screen.
- **Clinical severity is its own scale** (`--plot-*` in `index.css`).
  Abnormal is amber ({colors.plot-abnormal}) and critical is a dark red
  ({colors.plot-critical}). Critical stays darker than abnormal, so the two
  also differ in greyscale, in print and for every type of colour blindness.
  These are literal values, which the colour-vision themes don't remap.
  `index.css` registers them as utilities (`bg-plot-abnormal-surface`,
  `text-plot-critical-text`…), and they flag values everywhere, in tables
  and lists as well as in charts (see Components → Clinical flags).
- **Themes remap hues.** Under protanopia/deuteranopia, primary becomes
  blue, green becomes teal and red becomes yellow. Under tritanopia,
  primary becomes rose and green becomes amber. Code must therefore name
  roles (`bg-primary`, `text-destructive`, a Badge `variant`), never a hue
  that has to stay that hue. Meaning never rests on colour alone: a status
  always has its word, an abnormal value its flag or icon.
- **Named hues** (`blue`, `green`, `yellow`, `orange`, `sky`, `violet`…)
  exist only as Badge `variant` values, never as classes you write. The
  `*_STATUS_COLORS` maps use them (with `primary`, `secondary` and
  `destructive`), and so can categorical tags where any distinct colour
  will do. The `badge-*` tokens in Components are named by role
  (`badge-success`); in code, the variant you pass is the one the map
  gives.
- **Links** are {colors.primary} and underlined, darkening to
  {colors.primary-900} on hover (CareUI's `link` variant). Use
  `variant="link"` and add no colour or underline classes. Hand-written `text-blue-*` links in older code are legacy: never copy
  them.
- **Light only, for now.** `careui.css` defines dark-mode values for every
  role, but the app forces light mode. Design and review in light, and use
  roles so dark mode works when it ships.

## Typography

```yaml
# Fonts: careui.css --font-sans ("Figtree Variable") and --font-mono
# ("Geist Mono Variable"). Sizes: Tailwind's type scale (text-xs … text-2xl)
# in rem, with Tailwind's paired line heights. CareUI adds no sizes of its
# own. Weighted tokens are named after the classes the components combine.
typography:
  text-xs:
    fontFamily: Figtree Variable
    fontSize: 0.75rem
    fontWeight: 400
    lineHeight: 1rem
  text-sm:
    fontFamily: Figtree Variable
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.25rem
  text-base:
    fontFamily: Figtree Variable
    fontSize: 1rem
    fontWeight: 400
    lineHeight: 1.5rem
  text-lg:
    fontFamily: Figtree Variable
    fontSize: 1.125rem
    fontWeight: 400
    lineHeight: 1.75rem
  text-xl:
    fontFamily: Figtree Variable
    fontSize: 1.25rem
    fontWeight: 400
    lineHeight: 1.75rem
  text-2xl:
    fontFamily: Figtree Variable
    fontSize: 1.5rem
    fontWeight: 400
    lineHeight: 2rem
  # Badge, DropdownMenuLabel, Tooltip (text-xs font-medium)
  text-xs-medium:
    fontFamily: Figtree Variable
    fontSize: 0.75rem
    fontWeight: 500
    lineHeight: 1rem
  # TableHead, row labels (text-sm font-medium)
  text-sm-medium:
    fontFamily: Figtree Variable
    fontSize: 0.875rem
    fontWeight: 500
    lineHeight: 1.25rem
  # Label only (text-sm leading-none font-medium)
  text-sm-medium-tight:
    fontFamily: Figtree Variable
    fontSize: 0.875rem
    fontWeight: 500
    lineHeight: 1
  # Button (text-sm font-semibold tracking-wide)
  text-sm-semibold-wide:
    fontFamily: Figtree Variable
    fontSize: 0.875rem
    fontWeight: 600
    lineHeight: 1.25rem
    letterSpacing: 0.025em
  # CardTitle (text-base font-semibold)
  text-base-semibold:
    fontFamily: Figtree Variable
    fontSize: 1rem
    fontWeight: 600
    lineHeight: 1.5rem
  # Amounts, doses, readings (text-base font-semibold tabular-nums)
  text-base-semibold-tabular:
    fontFamily: Figtree Variable
    fontSize: 1rem
    fontWeight: 600
    lineHeight: 1.5rem
    fontFeature: '"tnum"'
  # Section headings (text-lg font-semibold)
  text-lg-semibold:
    fontFamily: Figtree Variable
    fontSize: 1.125rem
    fontWeight: 600
    lineHeight: 1.75rem
  # AlertDialogTitle (text-lg font-medium)
  text-lg-medium:
    fontFamily: Figtree Variable
    fontSize: 1.125rem
    fontWeight: 500
    lineHeight: 1.75rem
  # DialogTitle (text-lg leading-none font-semibold)
  text-lg-semibold-tight:
    fontFamily: Figtree Variable
    fontSize: 1.125rem
    fontWeight: 600
    lineHeight: 1
  # Page titles (text-2xl leading-tight, bold heading)
  text-2xl-bold:
    fontFamily: Figtree Variable
    fontSize: 1.5rem
    fontWeight: 700
    lineHeight: 1.25
  # Identifiers (font-mono text-sm)
  font-mono-sm:
    fontFamily: Geist Mono Variable
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.25rem
```

One family, **Figtree** (`font-sans`): a friendly, open geometric sans with
clear numerals and generous apertures, legible at 14px on a poor monitor.
**Geist Mono** (`font-mono`) is used only for identifiers. Figtree covers
Latin only: Devanagari, Kannada, Malayalam and Tamil fall back to the
system's fonts, which run taller. Never fix a height to fit one line of
English. The one fixed-height text is the table header (`h-10
whitespace-nowrap`, from `TableHead`): keep header labels to one or two
words, and let the table scroll sideways (it does by itself) rather than
wrap them.

- **Sizes are Tailwind's, in rem.** `html` sets
  `font-size: calc(100% * var(--font-size-scale))`, and the user's font-size
  setting (87.5–125%) changes `--font-size-scale`, so every rem-based size
  scales with it. Never set text in px.
- **`text-sm` ({typography.text-sm}) is the working size.** CareUI's Card,
  Table, Dialog, DropdownMenu, Label and Button all set at `text-sm`. A row
  has two `text-base` items: the record's name (`font-medium`), and its key
  value (`font-semibold tabular-nums`) when it has one, such as an amount or
  a reading. Everything else in the row is `text-sm`. Inputs are `text-base` below `md` (so iOS
  doesn't zoom into the field) and `md:text-sm` above.
- **Hierarchy is modest.** Page title `text-2xl` bold
  ({typography.text-2xl-bold}, applied by `Page`; don't restyle it), section heading `text-lg` semibold
  ({typography.text-lg-semibold}), card title `text-base` semibold
  ({typography.text-base-semibold}), dialog title `text-lg` semibold
  ({typography.text-lg-semibold-tight}); the components apply the last two.
  Weight and colour do more than size.
- **Four weights:** `font-normal` for reading, `font-medium` for labels,
  badges and the names of records, `font-semibold` for titles, buttons and
  key values, `font-bold` for page titles only.
- **Numbers align.** Amounts, doses, vitals and counts use `tabular-nums`
  ({typography.text-base-semibold-tabular}) and right-align in tables.
  Money goes through `MonetaryDisplay`.
- **Void values are struck through** (`line-through text-muted-foreground`)
  when a record is cancelled, entered in error or not counted. A word always
  says why (the status badge, or "Not counted"). A void value shows no
  clinical flag.
- **Identifiers are mono.** UUIDs and codes ({typography.font-mono-sm}) are
  shortened to their first 8 characters, with the full value in a tooltip
  and a copy action.
- **Nothing functional is set below `text-xs`** ({typography.text-xs}, 12px
  at the default scale).
- **Wrapping:** CareUI sets `text-balance` on h1–h4 and `text-pretty` on
  paragraphs. Names wrap to two lines (`line-clamp-2`) rather than
  truncate. Patient and account names share long prefixes, and one line can
  hide whose record it is.

## Layout

```yaml
# Tailwind's spacing scale: one step is --spacing (0.25rem); `p-4` is
# 4 × 0.25rem. Keys are the Tailwind step numbers. Half steps (0.5, 1.5,
# 2.5, 3.5, 4.5) exist in Tailwind too and are used inside components.
spacing:
  base: 0.25rem
  "1": 0.25rem
  "1.5": 0.375rem
  "2": 0.5rem
  "3": 0.75rem
  "4": 1rem
  "5": 1.25rem
  "6": 1.5rem
  "8": 2rem
  "9": 2.25rem
  "10": 2.5rem
  "11": 2.75rem
  "12": 3rem
  "14": 3.5rem
  "16": 4rem
  # CareUI Sidebar (SIDEBAR_WIDTH, SIDEBAR_WIDTH_MOBILE, SIDEBAR_WIDTH_ICON)
  sidebar-width: 16rem
  sidebar-width-mobile: 18rem
  sidebar-width-icon: 3rem
  # Tailwind v4 breakpoints (sm, md, lg, xl, 2xl)
  breakpoint:
    sm: 40rem
    md: 48rem
    lg: 64rem
    xl: 80rem
    2xl: 96rem
```

Tailwind's spacing scale, in `--spacing` steps (0.25rem), with an app
shell: CareUI's Sidebar ({spacing.sidebar-width}, {colors.sidebar}) beside
a content panel. The steps above are the ones the system leans on; any
Tailwind step class (`gap-5`, `ps-9`, `max-w-80`) is fine. What's banned is
an arbitrary value in brackets (`w-[20%]`, `mt-[7px]`).

- **Page regions.** `Page` pads the page (`py-4`) and spaces its header.
  Under the header comes the toolbar: one `flex flex-wrap gap-2` row of
  search, filters and sort, which wraps at 320px rather than scrolling.
  Then `my-4` and the content. Regions are separated with `gap-4`;
  controls inside a group with `gap-2`.
- **Control height follows viewport width.** CareUI's Button (`default`,
  `icon`), Input, Select and Tabs are `h-12` ({spacing.12}, 48px) below
  `md` and `h-10` ({spacing.10}, 40px) from `md` up. Width stands in for
  "touch or mouse", so a tablet at `md` and above gets 40px controls. That
  is above WCAG's 24px minimum. Touch-first parts (list rows, drawer
  actions, the ⋮ on a list row) keep at least `min-h-11` (44px) at every
  width. Menu items are `min-h-11` and `md:min-h-10`. Button sizes `sm`
  and `xs` are for dense desktop tables and toolbars only.
- **Hit areas can exceed the visible box.** CareUI's `hit-area-*`
  utilities extend a small control's target without changing how it
  looks:
  - `hit-area-{n}` on all four sides;
  - `hit-area-x-{n}` and `hit-area-y-{n}` on two sides;
  - `hit-area-t-{n}`, `-b-`, `-l-`, `-r-` on one side.

  `{n}` is a spacing step, so `hit-area-y-2` adds 0.5rem above and below,
  turning a 24px copy button into a 40px target.

- **Tables are for wide content; lists are for narrow content.** Switch
  with a container query, not a media query. Put `@container` on the
  wrapper around the records. Render the table in `hidden @3xl:block` and
  the list in `@3xl:hidden`; `@3xl` is 48rem, which is `lg` (64rem) minus
  the 16rem sidebar. A container query's rem follows `html`'s font size,
  and so CARE's font-size setting. `lg:` media queries and
  `useBreakpoints` (pixels) don't, so with enlarged text they keep a table
  too wide for its columns.
- **Container queries over viewport queries** for anything that lives in
  panels of varying width (`@container`, `@3xl:` …).
- **Forms are a single column** of labelled fields, one decision per row,
  with related fields (dose + unit + frequency) grouped on one line where
  they're read together. Form actions sit at the end: the primary action
  first, left-aligned, in the page; rightmost in a dialog footer.
- **Card and dialog padding** come from the components (cards `p-6`, or
  `p-4` at `size="sm"`; dialogs `p-4`, `md:px-6 md:py-5`). Don't re-pad
  them. Separate rows in a list with
  a divider (`divide-y`), not with gaps between cards.
- **Logical properties** (`ps-`, `me-`, `start-`) for anything directional.
  Layouts must not assume left-to-right.

## Elevation & Depth

Depth comes from **tonal surfaces and hairlines, not shadows.** The page is
{colors.background}; the sidebar and table headers sit a step down on
{colors.sidebar} / {colors.muted-background}; cards are {colors.card} with
a 1px {colors.border} line and the faintest shadow (`shadow-xs`). A grouped
panel is one bordered container with dividers inside it, never cards inside
cards.

Shadows are reserved for two jobs:

- **Pressability.** Solid and outline buttons carry `shadow-md` and an
  inset highlight. On press the shadow drops and an inset shadow appears,
  so the button visibly goes down. Ghost, tertiary and link buttons are
  flat.
- **Overlays.** Every floating surface has a 1px `ring-foreground/10` edge.
  Menus and select lists sit just above the page (`shadow-md`). Popovers
  and dialogs sit higher (`shadow-xl`), over a dimmed backdrop where they're
  modal.

No glows, no blur-glass surfaces, no coloured shadows (except the primary
button's own shadow), and no gradients on surfaces or text.

## Shapes

```yaml
# careui.css: --radius is 0.625rem and the scale is computed from it
# (--radius-sm = --radius − 4px … --radius-4xl = --radius + 16px).
rounded:
  sm: 0.375rem
  md: 0.5rem
  lg: 0.625rem
  xl: 0.875rem
  2xl: 1.125rem
  3xl: 1.375rem
  4xl: 1.625rem
  full: 9999px
```

Soft, but not friendly-bubbly. Everything derives from `--radius`
({rounded.lg}), so changing that one variable reshapes the whole system.

- **Cards and alerts** `rounded-lg`; **dialogs** `rounded-xl`; **buttons,
  inputs, popovers, menus, table frames and list containers** `rounded-md`
  (rows inside a divided container stay square);
  **badges and menu items** `rounded-sm`; **avatars and status dots**
  `rounded-full`. Checkboxes use CareUI's own 4px corner.
- **Squircles where supported.** CareUI's components already apply its
  `rounded-squircle-*` utilities (`-sm`, `-md`, `-lg`, `-xl`, `-2xl`,
  `-3xl`, `-full`), which switch to `corner-shape: superellipse(1.6)` where
  the browser supports it and fall back to the plain radius elsewhere.
  Don't add them to components; use them only on a new custom surface.
- **Nested radii shrink.** An element inside a rounded container uses a
  smaller step than its parent, so the corners stay concentric. Buttons
  inside a ButtonGroup lose their own rounding.
- Badges, counters included, are soft rectangles (`rounded-sm`), not pills.

## Motion & Micro-interaction

```yaml
# What the CareUI components use today. Durations are Tailwind's
# (duration-*); `ease` is tw-animate-css's default for animate-in/out.
motion:
  # `transition` class: Tailwind's --default-transition-*
  default-transition:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.4, 0, 0.2, 1)
  # Dialog, Popover, DropdownMenu, Select: animate-in fade-in zoom-in-95
  overlay-enter:
    duration: 100ms
    delay: 0ms
    timingFunction: ease
  # DropdownMenu closing
  menu-exit:
    duration: 75ms
    delay: 0ms
    timingFunction: ease-in
  # Sheet sliding in from its side
  sheet:
    duration: 200ms
    delay: 0ms
    timingFunction: ease-in-out
  # Accordion and Collapsible height
  collapsible:
    duration: 200ms
    delay: 0ms
    timingFunction: ease-out
  # Drawer settling after a swipe
  drawer:
    duration: 450ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
  # careui.css reduced-motion rules: opacity crossfade
  reduced-motion:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.16, 1, 0.3, 1)
  # careui.css named curves (--ease-out, --ease-in-out, --ease-drawer):
  # use these for new motion instead of inventing a curve.
  ease-out:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.23, 1, 0.32, 1)
  ease-in-out:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.77, 0, 0.175, 1)
  ease-drawer:
    duration: 450ms
    delay: 0ms
    timingFunction: cubic-bezier(0.32, 0.72, 0, 1)
```

Motion confirms; it never decorates. Feedback lands within a frame or two
({motion.default-transition}). Menus, popovers, selects and dialogs fade
and scale in from 95% in a tenth of a second ({motion.overlay-enter}), and
menus leave even faster ({motion.menu-exit}). Sheets slide
({motion.sheet}). Only the mobile drawer moves like a physical object
({motion.drawer}): it tracks the finger and settles with a long,
decelerating curve.

- Animate `opacity` and `transform` only. Never animate layout properties.
- For new motion, use CareUI's named curves (`--ease-out`, `--ease-in-out`,
  `--ease-drawer`) and Tailwind's `duration-*` steps.
- Nothing loops except progress (Spinner, `shimmer` on text that is still
  loading).
- **Reduced motion is a setting, not only a media query.** CareUI's rules
  apply when the OS asks for it (unless the user chose "Allow motion" in
  CARE) or when the user turns it on in CARE (`data-reduced-motion="true"`
  on `html`). Then movement is replaced by a 150ms opacity crossfade
  ({motion.reduced-motion}), and slides, zooms and the drawer sweep become
  fades. State changes still show; they just stop moving.
- While a list's next page loads, keep the current one on screen, dimmed
  after a short delay so a fast load never flickers, and inert so no stale
  row is clicked.

## Voice & Content Strategy

- **Tone: plain, clinical, calm.** Write like a careful colleague's
  handover note: short, specific, no exclamation marks, no jokes, no blame.
  "Couldn't copy the payment ID", not "Oops! Something went wrong..!".
- **Capitalization: sentence case** for every new heading, button, label,
  menu item and message ("Open payment", "Save prescription"). Many existing
  strings are Title Case ("Create Encounter"). Don't mass-convert them;
  convert a string when you touch it.
- **Terminology:** one word per concept, the data model's word: Patient,
  Encounter, Facility, Location, Questionnaire, Service request, Medication
  request, Dispense, Account, Invoice, Payment, Charge item. Use the same
  word in a heading, its button and its empty state.
- **Actions are verb + object** naming the outcome: "Discharge patient",
  "Change account", "Add location". Never "OK", "Yes" or "Submit" alone.
  Cancel, Back and Close mean exactly that. When the domain action is
  itself a cancellation, dismiss with "Keep [thing]" or "Go back", never a
  second "Cancel" (see Components → Buttons).
- **Empty states** say what would be here and, when the user can create it,
  offer the one action that does.
- **Errors** say what failed and what to do next, near where it failed:
  field errors under the field, page errors in an alert, and a failed action
  in an error toast. Never report success that didn't happen.
- **Dates are never ambiguous.** Show a month name, never a bare
  `11/12/2026`, which reads as two different days depending on who reads
  it. Format with the shared helper and an explicit format string:
  `formatDateTime(date, "D MMM YYYY")` → "11 Dec 2026",
  `formatDateTime(date, "D MMM YYYY, h:mm A")` → "11 Dec 2026, 8:42 AM",
  `formatDateTime(date, "ddd, D MMM")` → "Fri, 11 Dec" (from
  `@/Utils/utils`). Called without a format string, it still produces
  `DD/MM/YYYY`, so always pass one. Times are 12-hour with AM/PM. Use
  relative time ("3 min ago") only for recency, never for clinical times.
- **Numbers:** money uses `en-IN` grouping and the currency symbol
  (₹12,34,567.89), through `MonetaryDisplay`. Money out (credit notes,
  refunds) is signed with a minus. Units follow the value after a space, in
  their clinical form ("120/80 mmHg", "500 mg").
- **Every string goes through i18next** (`public/locale/en.json`; other
  languages through Crowdin). Never build a sentence from fragments. Use
  interpolation and plurals: keys `payments_selected_one` and
  `payments_selected_other` holding `{{count}}`, called as
  `t("payments_selected", { count })`. The repo's ESLint warns about any
  key missing from `en.json`, so add each one. Expect every string to be
  40% longer in translation.

## Components

```yaml
# Names follow the CareUI component and variant (`button-outline` is
# <Button variant="outline">). Values are the component's own classes,
# expressed through the tokens above.
components:
  # Button: h-12 px-4.5 below md, md:h-10 md:px-3.5; text-sm semibold wide
  button-default:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.text-sm-semibold-wide}"
    rounded: "{rounded.md}"
    height: "{spacing.10}"
    padding: 0.875rem
  button-default-touch:
    height: "{spacing.12}"
    padding: 1.125rem
  button-secondary:
    backgroundColor: "{colors.background}"
    textColor: "{colors.primary-900}"
    typography: "{typography.text-sm-semibold-wide}"
    rounded: "{rounded.md}"
    height: "{spacing.10}"
  button-outline:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.text-sm-semibold-wide}"
    rounded: "{rounded.md}"
    height: "{spacing.10}"
  button-outline-hover:
    backgroundColor: "{colors.muted}"
  button-tertiary:
    backgroundColor: "{colors.muted-background}"
    textColor: "{colors.foreground}"
    typography: "{typography.text-sm-semibold-wide}"
    rounded: "{rounded.md}"
    height: "{spacing.10}"
  button-ghost:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    size: "{spacing.10}"
  button-ghost-hover:
    backgroundColor: "{colors.muted-background}"
  button-link:
    backgroundColor: "{colors.background}"
    textColor: "{colors.primary}"
  button-link-hover:
    textColor: "{colors.primary-900}"
  button-link-active:
    textColor: "{colors.primary-950}"
  button-destructive:
    backgroundColor: "{colors.red.100}"
    textColor: "{colors.red.700}"
    typography: "{typography.text-sm-semibold-wide}"
    rounded: "{rounded.md}"
  button-destructive-solid:
    backgroundColor: "{colors.destructive}"
    textColor: "{colors.white}"
    typography: "{typography.text-sm-semibold-wide}"
    rounded: "{rounded.md}"
  button-sm:
    height: "{spacing.9}"
    padding: "{spacing.3}"
  button-xs:
    height: "{spacing.8}"
    typography: "{typography.text-xs-medium}"
  # Input: h-12 px-3 text-base below md, md:h-10 md:px-2.5 md:text-sm
  input:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.text-sm}"
    rounded: "{rounded.md}"
    height: "{spacing.10}"
    padding: 0.625rem
  input-touch:
    typography: "{typography.text-base}"
    height: "{spacing.12}"
    padding: "{spacing.3}"
  input-placeholder:
    backgroundColor: "{colors.background}"
    textColor: "{colors.placeholder-foreground}"
  label:
    textColor: "{colors.foreground}"
    typography: "{typography.text-sm-medium-tight}"
  # Card: rounded-lg ring-1 ring-foreground/10 text-sm shadow-xs; p-6, or
  # p-4 at size="sm"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.card-foreground}"
    typography: "{typography.text-sm}"
    rounded: "{rounded.lg}"
    padding: "{spacing.6}"
  card-sm:
    padding: "{spacing.4}"
  card-title:
    typography: "{typography.text-base-semibold}"
  card-description:
    textColor: "{colors.muted-foreground}"
    typography: "{typography.text-sm}"
  # Table (CareUI): the Table draws its own rounded-md border frame and
  # scrolls sideways; head bg-muted-background h-10 px-2 whitespace-nowrap.
  # All of this comes from the components: set none of it. (care_fe's copy
  # still has bg-soft-background until it re-syncs from CareUI.)
  table-head:
    backgroundColor: "{colors.muted-background}"
    textColor: "{colors.foreground}"
    typography: "{typography.text-sm-medium}"
    height: "{spacing.10}"
    padding: "{spacing.2}"
  table-cell:
    textColor: "{colors.foreground}"
    typography: "{typography.text-sm}"
    padding: "{spacing.2}"
  table-cell-secondary:
    textColor: "{colors.muted-foreground}"
  # TableRow hovers on bg-muted/50 by itself
  table-row-hover:
    backgroundColor: "{colors.muted}"
  # Badge: rounded-sm border font-medium; sm is h-5 px-2, md h-6 px-2.
  # Each entry is named after the `variant` value you pass. The status
  # maps use these; the other named hues (indigo, purple, sky…) follow
  # the same 100 / 900 pattern.
  badge-primary:
    backgroundColor: "{colors.primary-100}"
    textColor: "{colors.primary-900}"
    typography: "{typography.text-xs-medium}"
    rounded: "{rounded.sm}"
  # `neutral` in CareUI; care_fe's copy also accepts `secondary`, the same
  # grey, which the existing status maps use.
  badge-neutral:
    backgroundColor: "{colors.muted-background}"
    textColor: "{colors.accent-foreground}"
    typography: "{typography.text-xs-medium}"
    rounded: "{rounded.sm}"
  badge-blue:
    backgroundColor: "{colors.blue.100}"
    textColor: "{colors.blue.900}"
    typography: "{typography.text-xs-medium}"
    rounded: "{rounded.sm}"
  badge-yellow:
    backgroundColor: "{colors.yellow.100}"
    textColor: "{colors.yellow.900}"
    typography: "{typography.text-xs-medium}"
    rounded: "{rounded.sm}"
  badge-orange:
    backgroundColor: "{colors.orange.100}"
    textColor: "{colors.orange.900}"
    typography: "{typography.text-xs-medium}"
    rounded: "{rounded.sm}"
  badge-green:
    backgroundColor: "{colors.green.100}"
    textColor: "{colors.green.900}"
    typography: "{typography.text-xs-medium}"
    rounded: "{rounded.sm}"
  badge-indigo:
    backgroundColor: "{colors.indigo.100}"
    textColor: "{colors.indigo.900}"
    typography: "{typography.text-xs-medium}"
    rounded: "{rounded.sm}"
  badge-destructive:
    backgroundColor: "{colors.red.100}"
    textColor: "{colors.red.900}"
    typography: "{typography.text-xs-medium}"
    rounded: "{rounded.sm}"
  # Tooltip: bg-foreground text-background rounded-md px-3 py-1.5 text-xs
  tooltip:
    backgroundColor: "{colors.foreground}"
    textColor: "{colors.background}"
    typography: "{typography.text-xs-medium}"
    rounded: "{rounded.md}"
  # DropdownMenu: popover panel rounded-md p-1; items rounded-sm,
  # min-h-11 below md, md:min-h-10
  dropdown-menu:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    rounded: "{rounded.md}"
    padding: "{spacing.1}"
  dropdown-menu-item:
    typography: "{typography.text-sm}"
    rounded: "{rounded.sm}"
    height: "{spacing.10}"
  dropdown-menu-item-touch:
    height: "{spacing.11}"
  dropdown-menu-item-focus:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
  dropdown-menu-label:
    textColor: "{colors.soft-foreground}"
    typography: "{typography.text-xs-medium}"
  popover:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    rounded: "{rounded.md}"
    padding: "{spacing.4}"
  # Dialog: an outer frame (bg-foreground/10 rounded-xl p-1.5 shadow-xl,
  # sm:max-w-md) around the panel below (bg-background rounded-lg p-4,
  # md:px-6 md:py-5). Header border-b pb-4; footer border-t pt-4.
  dialog:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.text-sm}"
    rounded: "{rounded.lg}"
    padding: "{spacing.4}"
    width: 28rem
  dialog-frame:
    rounded: "{rounded.xl}"
    padding: "{spacing.1.5}"
  dialog-title:
    typography: "{typography.text-lg-semibold-tight}"
  dialog-description:
    textColor: "{colors.soft-foreground}"
    typography: "{typography.text-sm}"
  sidebar:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sidebar-foreground}"
    width: "{spacing.sidebar-width}"
  sidebar-item-active:
    backgroundColor: "{colors.sidebar-accent}"
    textColor: "{colors.sidebar-foreground}"
  page-title:
    textColor: "{colors.foreground}"
    typography: "{typography.text-2xl-bold}"
  section-title:
    textColor: "{colors.foreground}"
    typography: "{typography.text-lg-semibold}"
  id:
    textColor: "{colors.muted-foreground}"
    typography: "{typography.font-mono-sm}"
  amount:
    textColor: "{colors.foreground}"
    typography: "{typography.text-base-semibold-tabular}"
  plot-abnormal-flag:
    backgroundColor: "{colors.plot-abnormal-surface}"
    textColor: "{colors.plot-abnormal-text}"
  plot-critical-flag:
    backgroundColor: "{colors.plot-critical-surface}"
    textColor: "{colors.plot-critical-text}"
  focus-ring:
    backgroundColor: "{colors.ring}"
  # Item (list row): rounded-md border text-sm; size="sm" is px-3 py-2.5.
  # In a list, rows are square and borderless inside a divided container.
  list-row:
    textColor: "{colors.foreground}"
    typography: "{typography.text-sm}"
    padding: "{spacing.3}"
    height: "{spacing.11}"
  list-row-hover:
    backgroundColor: "{colors.muted}"
  # Drawer (bottom sheet): bg-popover, rounded top; action rows min-h-14
  drawer:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    rounded: "{rounded.xl}"
  drawer-action:
    textColor: "{colors.foreground}"
    typography: "{typography.text-base}"
    padding: "{spacing.4}"
    height: "{spacing.14}"
  drawer-action-destructive:
    textColor: "{colors.destructive}"
  # AlertDialog: bg-background rounded-xl ring-1 ring-foreground/10, body
  # p-4; footer bg-muted/50 border-t p-4
  alert-dialog:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.xl}"
    padding: "{spacing.4}"
  alert-dialog-title:
    typography: "{typography.text-lg-medium}"
  # Empty (CareUI): rounded-lg border-dashed p-12, on the page background;
  # media size-10 bg-muted rounded-lg. EmptyState is care_fe's wrapper.
  empty-state:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    padding: "{spacing.12}"
  empty-state-media:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    size: "{spacing.10}"
  # Skeleton: bg-muted animate-pulse rounded-md
  skeleton:
    backgroundColor: "{colors.muted}"
    rounded: "{rounded.md}"
  # InputGroup: the Input's border, height and focus ring around an addon
  input-group:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.text-sm}"
    rounded: "{rounded.md}"
    height: "{spacing.10}"
  input-group-addon:
    textColor: "{colors.muted-foreground}"
  # Spinner: size-4, animate-spin, inherits the text colour
  spinner:
    size: "{spacing.4}"
```

Shared components come from the CareUI registry (ohcnetwork/careui) into
`src/components/ui/`. They're imported source: change them upstream in
CareUI, never in place. Healthcare-specific pieces live in `src/CAREUI/`.
Icons are `lucide-react`; `CareIcon` only where a clinical glyph has no
Lucide equivalent.

**Base UI, with `asChild`.** CareUI is built on Base UI (`@base-ui/react`);
no Radix is left in `src/`. care_fe's wrappers still take `asChild`
(Button, Item, and every `*Trigger`: Tooltip, DropdownMenu, Drawer,
AlertDialog), which is what existing code uses: follow it. A menu
trigger takes no Tooltip: its `aria-label` names it, and the menu shows
its labels as soon as it opens.

- **Handlers.** A menu item takes `onClick` (the Radix-style `onSelect`
  still works). `Select`, `RadioGroup` and `DropdownMenuRadioGroup` take
  `onValueChange={(value) => …}`. Dialogs, drawers and menus take `open`
  and `onOpenChange={(open) => …}`.
- **A menu item that navigates** wraps the link:
  `<DropdownMenuItem asChild><Link to params>…</Link></DropdownMenuItem>`.
- **Opening a confirm or a dialog from a menu item or a drawer row:** keep
  the record in state at the list level (`const [toCancel, setToCancel] =
useState<Order>()`), and render one controlled `AlertDialog` or `Dialog`
  outside the rows with `open={Boolean(toCancel)}`. Don't nest a dialog
  inside a menu item.

**Imports.** Code imports with the `@/` alias (`@/` is `src/`). Paths in
this document that start with `@src` are design.md references to the
source files, not import paths. Everything in `@/components/ui/<name>` is
a named export; the few default exports are marked below.

| What                  | Import                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primitives            | `{ Button }`, `{ Badge }`, `{ Skeleton }`, `{ Spinner }`… from `@/components/ui/<file>`                                                                                                                                                                                                                                                                                          |
| Common components     | `{ EmptyState }` from `@/components/Common/EmptyState`                                                                                                                                                                                                                                                                                                                           |
| Table                 | `{ Table, TableHeader, TableBody, TableRow, TableHead, TableCell }` from `@/components/ui/table` (`@/components/Common/Table` re-exports the same)                                                                                                                                                                                                                               |
| List rows             | `{ Item, ItemContent, ItemTitle, ItemDescription, ItemActions }` from `@/components/ui/item`                                                                                                                                                                                                                                                                                     |
| Menus                 | `{ DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem }` from `@/components/ui/dropdown-menu`                                                                                                                                                                                            |
| Confirm               | `{ AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction }` from `@/components/ui/alert-dialog`                                                                                                                                                              |
| Tooltip               | `{ Tooltip, TooltipTrigger, TooltipContent }` from `@/components/ui/tooltip`                                                                                                                                                                                                                                                                                                     |
| Search field          | `{ InputGroup, InputGroupAddon, InputGroupInput }` from `@/components/ui/input-group`                                                                                                                                                                                                                                                                                            |
| Page                  | `Page` (default) from `@/components/Common/Page`                                                                                                                                                                                                                                                                                                                                 |
| URL filters and pages | `useFilters` (default) from `@/hooks/useFilters`                                                                                                                                                                                                                                                                                                                                 |
| Requests              | `query` (default) from `@/Utils/request/query`; `mutate` (default) from `@/Utils/request/mutate`                                                                                                                                                                                                                                                                                 |
| Strings               | `{ useTranslation }` from `react-i18next`; `{ toast }` from `sonner`                                                                                                                                                                                                                                                                                                             |
| Dates                 | `{ formatDateTime }` from `@/Utils/utils`                                                                                                                                                                                                                                                                                                                                        |
| Dialog                | `{ Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose }` from `@/components/ui/dialog`                                                                                                                                                                                                                                |
| Drawer                | `{ Drawer, DrawerTrigger, DrawerContent, DrawerHeader, DrawerTitle, DrawerDescription, DrawerBody, DrawerFooter, DrawerClose }` from `@/components/ui/drawer`                                                                                                                                                                                                                    |
| Forms                 | `{ Form, FormField, FormItem, FormLabel, FormControl, FormMessage }` from `@/components/ui/form`; `{ Input }`, `{ Textarea }`, `{ Select, SelectTrigger, SelectValue, SelectContent, SelectItem }` from `@/components/ui/<file>`                                                                                                                                                 |
| Page alerts           | `{ Alert, AlertTitle, AlertDescription }` from `@/components/ui/alert`                                                                                                                                                                                                                                                                                                           |
| Filters               | `MultiFilter` (default) from `@/components/ui/multi-filter/MultiFilter`; `useMultiFilterState` (default) from `@/components/ui/multi-filter/utils/useMultiFilterState`; `{ createFilterConfig }` from `@/components/ui/multi-filter/utils/Utils`; ready-made configs (`dateFilter`, `createdByFilter`, `paymentStatusFilter`…) from `@/components/ui/multi-filter/filterConfigs` |
| Skeletons             | `{ TableSkeleton, CardListSkeleton }` from `@/components/Common/SkeletonLoading`                                                                                                                                                                                                                                                                                                 |
| Clinical flags        | `{ PlotFlagChip }` from `@/components/Plots/PlotFlagChip`; `type ReadingFlag` from `@/components/Plots/referenceRange`                                                                                                                                                                                                                                                           |
| Search schemas        | `{ paginationSearch, searchString, searchEnum, searchDate }` from `@/lib/router/search/fields`; `searchEnum` takes a string array or a TS enum                                                                                                                                                                                                                                   |
| Class names           | `{ cn }` from `@/lib/utils`                                                                                                                                                                                                                                                                                                                                                      |

**Routing.** Navigation is always a real link, to a route that exists:
TypeScript checks `to` and `params` against `src/routeTree.gen.ts`, so a
made-up path fails `tsc`. Don't invent routes; find the page's route in
`src/routes/`. A new page needs a route file there: see "Routing" in
`AGENTS.md` for the file naming and `validateSearch`.

**API routes** are objects in `src/types/<domain>/<domain>Api.ts`
(`path`, `method`, `TRes: Type<…>()`, and `TBody` when it takes one), next
to the domain's types and `*_STATUS_COLORS` maps. Look for the existing
route before adding one. Call it through `query(route, { pathParams,
queryParams })` in `useQuery`, or `mutate(route, { pathParams })` in
`useMutation`: `mutate` returns a function that takes the request body
(pass `undefined` when there is none).

| Need                              | Use                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| A link to a known page            | `<Link to="/facility/$facilityId/…" params={…}>` from `@tanstack/react-router`                                |
| A link that looks like a button   | `<ButtonLink variant to params>` (named) from `@/components/Common/ButtonLink`                                |
| A link to a URL built at runtime  | `<HrefLink href>` (`@/lib/router/HrefLink`) or `<ButtonHrefLink href>` (`@/components/Common/ButtonHrefLink`) |
| Navigating in an event handler    | `navigate({ to, params })` from `@/lib/router/navigate`                                                       |
| Filters, sort and page in the URL | `useFilters({ schema })`, below                                                                               |
| Other query-string state          | `useQueryParams()` from `@/lib/router/queryParams`                                                            |

**URL state** → `@src/hooks/useFilters.tsx`. `useFilters({ schema, limit })`
needs a zod search schema. Define it in `src/lib/router/search/` from the
helpers in `fields.ts` (`...paginationSearch`, `searchString()`,
`searchEnum([…])`, `searchDate()`), and pass the same schema to the
route's `validateSearch`. It returns:

- `qParams`: the parsed query string;
- `updateQuery({ key: value })`: sets values and goes back to page 1 (pass
  `undefined` to clear a key);
- `resultsPerPage`: send it as `limit`, with
  `offset: ((qParams.page ?? 1) - 1) * resultsPerPage`;
- `Pagination`: render `<Pagination totalCount={data?.count ?? 0} />` once,
  after the content. It hides itself when everything fits on one page.

**Page** → `@src/components/Common/Page.tsx`. Every page is
`<Page title={t("…")} options={…}>`. `Page` renders the title and the
page's own actions (`options`, at the header's end); it has no description
prop, so a page that needs one puts a `text-sm text-muted-foreground`
paragraph first in its children. Don't style page titles yourself.
"Add [thing]" goes in `options`. Below the header, a toolbar row holds
search, filters and sort, in that order. You wrap the content in `my-4`
yourself; `Page` doesn't.

**Search** → `@src/components/ui/input-group.tsx`. `InputGroup` with an
`InputGroupAddon` holding a lucide `Search` icon, and `InputGroupInput`
with an `aria-label` (a toolbar search has no visible label). Keep the
term in the URL with `updateQuery`. `query.debounced(route, options)` takes
the same arguments as `query`, plus an optional `debounceInterval`
(default 500ms).

**Filters** → `@src/components/ui/multi-filter/MultiFilter.tsx` (default
export). A toolbar's filters are one `MultiFilter`, not a row of Selects;
copy its setup from a page that has it (`AppointmentsPage`,
`MedicationDispenseHistory`). A single choice inside a form is a `Select`.
Select and DropdownMenu share the same panel style, so both are fine
together. What you must not mix in is a flush, edge-to-edge list.

**Buttons** → `@src/components/ui/button.tsx`. Pick the variant by how
important the action is:

| Level | Variant             | For                                                                  | Per region |
| ----- | ------------------- | -------------------------------------------------------------------- | ---------- |
| 1     | `default`           | The main action                                                      | 1          |
| 2     | `secondary`         | An alternative that also completes the task (Save draft)             | 1–2        |
| 2     | `outline`           | Ordinary supporting actions: Cancel, Back, Edit, Export              | ≤3 visible |
| 3     | `tertiary`          | Minor actions that still look like buttons: Clear filters, Show more | any        |
| 4     | `ghost`             | Icon-only, or repeated on every row or toolbar                       | any        |
| –     | `link`              | Navigation only                                                      | any        |
| –     | `destructive`       | Starts a destructive flow (opens the confirm)                        | 1          |
| –     | `destructive-solid` | The final irreversible confirm, inside an AlertDialog only           | 1          |

- **Sizes:** `default` for actions; `sm` (`h-9`) and `xs` (`h-8`) only in
  dense desktop tables and toolbars; `lg` and `xl` for a single prominent
  action. Icon-only buttons use `icon` (48/40px), or `icon-sm` (`size-9`)
  and `icon-xs` (`size-8`) in dense desktop rows. They always have an
  `aria-label` naming the action and, in a row, the record ("View order for
  Asha Rao", "More actions for Asha Rao"). The self-evident icons (⋮, ×,
  the row chevron) need nothing more. Any other icon-only button also gets
  a Tooltip with the same text, for pointer users. Tooltips don't show on
  touch, so on phones such a button gets a visible label instead.
- **Hover and pressed fills come from the variant.** Don't add `hover:`
  classes to a Button. The greys differ a little by variant (`ghost`
  hovers on `muted-background`, `outline` and `tertiary` on `muted`); that's
  the component's call, not yours.
- **Fixed pairings.** A dialog footer is `outline` dismiss · `default`
  [Verb object], with the primary rightmost. A destructive confirm is an
  AlertDialog: `AlertDialogCancel` · `destructive-solid` [Verb object]. An
  in-page form is `default` Save · `outline` Cancel, left-aligned with the
  primary first. Page header `options` are `outline` Export · `default`
  Add [thing]. An empty state has one `default`.
- **When the action itself is "cancel"** (cancel a result, an appointment,
  an order), the dismiss button must not also say Cancel. Use
  "Keep [thing]" or "Go back" to dismiss, and "Cancel [thing]" to confirm.
- **Running actions:** keep the label, add `<Spinner data-icon="inline-start" />`
  (`@/components/ui/spinner`), and set `disabled` with
  `focusableWhenDisabled`. Button has no `loading` prop. For an async
  confirm, use a plain `Button` in the AlertDialog footer, not
  `AlertDialogAction`: `AlertDialogAction` closes the dialog on click,
  before the request finishes. Close it yourself on success.
- **Never navigate with a `<Button onClick>`.** Use a link from the table
  above.

**Forms** → `@src/components/ui/form.tsx`, `@src/components/ui/input.tsx`.
react-hook-form + zod. Labels sit above fields, required fields say so,
and errors appear under the field. Don't silently disable a submit button.
Keep it enabled and show what's missing, or say why it's disabled.

**Tables** → `@src/components/ui/table.tsx`. The components draw the
table: `Table` brings its own `rounded-md border` frame and sideways
scroll, and `TableHead` its {colors.muted-background} fill, height and
padding. Don't wrap a Table in another border or restyle its head. No
vertical rules; one horizontal line per row.

- **Opening a record.** The row's last cell holds the real link: a `ghost`
  `icon-sm` `ButtonLink` with a `ChevronRight` and an `aria-label` naming
  the record ("View result CBC"). The rest of the row is a larger target
  for the pointer only. `TableRow` (which already hovers on `bg-muted/50`) gets
  `cursor-pointer` and an `onClick` that calls `navigate` (and does nothing if the user has
  selected text). This is the one place an `onClick` navigates, because
  the link it duplicates is there for keyboard and screen-reader users.
- **Stop propagation on the whole actions cell**
  (`<TableCell onClick={(e) => e.stopPropagation()}>`), not on each button.
  A menu's items render in a portal, but React still bubbles their clicks
  up through the component tree to the row, so a menu item would also
  open the record. Do the same on any cell with a link or a checkbox.
- **The actions cell**, in order: the row's main action if it has one (an
  `outline` `sm` button with a label, such as "Add result"), then one
  `ghost` ⋮ DropdownMenu (`EllipsisVertical`) for the secondary actions,
  then the chevron. Show only the actions the row's status allows; when
  none apply, leave the ⋮ out rather than showing an empty menu. On phones
  the main action is the first row of the Drawer.
- **Cells** hold at most two lines: the value, then a muted detail
  (`text-sm text-muted-foreground`). Text starts at the start edge.
  Numeric values (amounts, quantities, readings), and their header,
  right-align with `text-end tabular-nums`. A link inside a cell (an
  account, an invoice) is underlined.
- The header row of the actions column is empty for sight but labelled:
  `<span className="sr-only">{t("actions")}</span>`.

**Lists** (phone) → `@src/components/ui/item.tsx`. Rows sit in one
`rounded-md border` container with `divide-y`; the rows themselves are
square (`className="rounded-none"` on each `Item`). Each row is
`<Item asChild size="sm"><Link …><ItemContent>…`, at least `min-h-11`,
hovering on {colors.muted}. Line 1 is the record's name (`ItemTitle`,
`text-base`), with its key value at the end. Line 2 holds the supporting
details in `text-sm text-muted-foreground`, with the status at the end.
Group rows under a header (a day, a ward) when that helps the reader find
a record. A trailing `ghost` `icon` ⋮ button (`EllipsisVertical`), a
sibling of the link and never inside it, opens a Drawer with the record's
other actions and details. Put the link and the ⋮ in a `flex` row so the
⋮ sits at the end.

**Drawer** → `@src/components/ui/drawer.tsx`. `Drawer` › `DrawerContent` ›
`DrawerHeader` (`DrawerTitle`, `DrawerDescription`) › `DrawerBody` (the
scrolling part, so actions stay reachable in landscape) › optional
`DrawerFooter`. The actions sit in one `divide-y` group. Each is a real
element: a `<Link>` (or `HrefLink`) to open something, or a `<button
type="button">` to act, classed `flex min-h-14 w-full items-center gap-3
px-4 text-start text-base hover:bg-muted`, with a lucide icon at `size-5
text-muted-foreground` first. A destructive action is last, adds
`text-destructive` (its icon too), and opens an AlertDialog rather than
acting at once.

**Badges** → `@src/components/ui/badge.tsx`. Props: `variant`, `size`
(`xs`, `sm`, `md`, `lg`), `dot`. Status badges use `dot`, so the badge
carries a dot, a word and a colour. Use `size="sm"` in table and list rows
and `md` elsewhere; never `xs` for anything a user must read.

- **Which variant: use the domain's map, exactly.** Every record type has
  a `*_STATUS_COLORS` map in `src/types/…` (`SERVICE_REQUEST_STATUS_COLORS`,
  `ENCOUNTER_STATUS_COLORS`…), and some have a `*_PRIORITY_COLORS` map.
  Pass the map's value as `variant`; never pick or remap colours per
  screen. The variant names are the ones in Components → `badge-*`:
  `primary`, `neutral` (the existing maps write it `secondary`; same grey),
  `destructive`, and the named hues. `success`, `warning` and `info` are
  not for statuses. A new map follows the existing ones:
  - draft, registered, unknown, not done, ended → `neutral`
  - planned, preliminary, preparation → `blue`
  - active → `primary`
  - in progress, partial, on hold → `yellow`
  - modified, needs review → `orange`
  - completed, final → `green`
  - cancelled, revoked, stopped, entered in error → `destructive`
- **When to badge: decide per screen, not per record type.** If one status
  is what this screen is for, so that nearly every row has it (a queue of
  active orders, final results, posted payments), show that status as
  plain `text-muted-foreground` text and badge every other status. Anywhere
  else, badge every row. Never leave a status cell empty.
- **Priority** takes its map's variant without `dot`, so it doesn't read as
  a status. The same rule applies: if most rows are routine, routine is
  plain text and only the others get a badge.

**Clinical flags** → `@src/components/Plots/PlotFlagChip.tsx`. An abnormal
or critical value always carries a flag: the value, then a chip with a
glyph and a word ("High", "Critically low"). Use `<PlotFlagChip flag={…} />`
everywhere, not only for observations: its one prop is a `ReadingFlag`,
`{ severity: "normal" | "abnormal" | "critical", direction?: "high" |
"low" }`, which you can build from any comparison with a reference range.
It renders nothing for a normal value. It draws the glyph (▲ high, ▼ low,
◆ direction unknown, doubled for critical) and the word, on the
`plot-abnormal-*` or `plot-critical-*` surface. Never flag with colour
alone or with an arrow alone.

**Menus and pickers** → `@src/components/ui/dropdown-menu.tsx`. Every list
popup (action menus, sort, column pickers, select-like choices) uses the
CareUI DropdownMenu style: rounded panel, 4px inset, rounded items, group
labels. Don't mix it with flush, edge-to-edge Select lists in the same
product area. A destructive item is `<DropdownMenuItem variant="destructive">`,
last in the menu.

**Sort** is a toolbar DropdownMenu: an `outline` trigger with an
`ArrowUpDown` icon (`data-icon="inline-start"`) and the current sort as
its label, holding a `DropdownMenuRadioGroup` of the options. The value is
the API's `ordering` (`-created_date` for newest first), kept in the URL
through `useFilters`.

**Overlays.** A _Dialog_ asks one question or holds one short form. A
_Sheet_ (side panel) holds a longer task beside its context, such as moving
payments or editing a record. A _Drawer_ (bottom, phones) holds a record's
secondary actions and details. An _AlertDialog_ confirms an irreversible
step and names the thing being destroyed.

**Feedback.**

- **Errors toast by themselves.** Every query and mutation error goes
  through one global handler (`src/Utils/request/errorHandler.ts`): it
  shows a toast, shows server validation errors, and handles an expired
  session. Never call `toast.error` in `onError`, or the user sees it
  twice. Pass `silent: true` to `query` or `mutate` only when the page
  shows that error itself. Validate in zod first, so server validation
  errors stay rare.
- **Toasts for success** (`toast.success(t("…"))` from `sonner`) report the
  result of an action the user just took. After a mutation: toast,
  invalidate the list's query key, then close the dialog.
- **A list that fails to load** shows `<Alert variant="destructive">` in
  place of the content, with a "Try again" button (`outline` `sm`) that
  calls `refetch`. Never fall through to the empty state.
- **Loading the first time:** `TableSkeleton` and `CardListSkeleton`
  (`count` rows), each inside the same `@3xl` switch as the table and the
  list. Use `Skeleton` for anything else, in the shape of what's coming.
- **Loading the next page, sort or filter:** keep the current data. Use
  TanStack Query's `placeholderData: keepPreviousData`, and while
  `isPlaceholderData` is true, set `aria-busy` and `inert` on the content
  wrapper, classed `transition-opacity aria-busy:opacity-50
aria-busy:delay-300`. The delay is only on the way out, so a fast load
  doesn't flicker and new data appears at once.
- **`query.debounced`** delays every request by 500ms, page and sort
  included. The repo's list pages use it throughout for their search
  field; keep to that.

**Empty states** → `@src/components/Common/EmptyState.tsx`.
`<EmptyState icon title description action />`. The icon is a lucide icon
at `size-6 text-primary`. The title names what's missing; the description
gives one line of context. The action is at most one button. When filters
caused the emptiness, the action is "Clear filters" (`tertiary`), not
"Add".

### Worked example: a list page

A whole list page in this system, built on the repo's real service-request
API, maps and route. It passes `tsc` and the repo's ESLint as written (its
only warnings are the new translation keys, which a real page adds to
`en.json`). It shows:

- a URL-backed search, one `MultiFilter` and a sort menu, in a wrapping
  toolbar;
- the error alert, the first-load skeletons, the dimmed reload and both
  empty states;
- the table and the list, switched by container width;
- status and priority badges from the domain's maps;
- the row link, the actions cell with its ⋮ menu, and a single `stopPropagation`;
- the phone Drawer, and a controlled async confirm opened from either;
- the pagination.

Swap the API, the route and the columns; keep the shape.

```tsx
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpDown,
  ChevronRight,
  CircleDashed,
  EllipsisVertical,
  ExternalLink,
  FlaskConical,
  Search,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/Common/EmptyState";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Item, ItemContent, ItemTitle } from "@/components/ui/item";
import MultiFilter from "@/components/ui/multi-filter/MultiFilter";
import { createFilterConfig } from "@/components/ui/multi-filter/utils/Utils";
import useMultiFilterState from "@/components/ui/multi-filter/utils/useMultiFilterState";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { ButtonLink } from "@/components/Common/ButtonLink";
import Page from "@/components/Common/Page";
import {
  CardListSkeleton,
  TableSkeleton,
} from "@/components/Common/SkeletonLoading";

import useFilters from "@/hooks/useFilters";

import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { formatDateTime } from "@/Utils/utils";
import { navigate } from "@/lib/router/navigate";
import { searchEnum } from "@/lib/router/search/fields";
import { serviceRequestListSearch } from "@/lib/router/search/services";
import {
  SERVICE_REQUEST_PRIORITY_COLORS,
  SERVICE_REQUEST_STATUS_COLORS,
  ServiceRequestReadSpec,
  Status,
} from "@/types/emr/serviceRequest/serviceRequest";
import serviceRequestApi from "@/types/emr/serviceRequest/serviceRequestApi";

// In a real page the schema lives in src/lib/router/search/ and the route
// passes it to validateSearch. Here the existing one gains a sort key.
const SORTS = ["-created_date", "created_date"] as const;
const ordersSearch = serviceRequestListSearch.extend({
  ordering: searchEnum(SORTS),
});

const DETAIL =
  "/facility/$facilityId/service_requests/$serviceRequestId" as const;

export function OrderList({ facilityId }: { facilityId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { qParams, updateQuery, Pagination, resultsPerPage } = useFilters({
    schema: ordersSearch,
  });
  const [toCancel, setToCancel] = useState<ServiceRequestReadSpec>();
  const [inDrawer, setInDrawer] = useState<ServiceRequestReadSpec>();

  // Filters: one MultiFilter. A status filter is a "command" config whose
  // options come from the record's status enum.
  const filters = [
    createFilterConfig(
      "status",
      t("status"),
      "command",
      Object.values(Status).map((value) => ({ value, label: t(value) })),
      {
        mode: "single",
        getOperations: () => [{ label: "is" }],
        icon: <CircleDashed className="size-4" />,
      },
    ),
  ];
  const {
    selectedFilters,
    handleFilterChange,
    handleOperationChange,
    handleClearAll,
    handleClearFilter,
  } = useMultiFilterState(filters, updateQuery, {
    ...qParams,
    status: qParams.status ? [qParams.status] : undefined,
  });
  const filtered = Boolean(qParams.search || qParams.status);

  const { data, isLoading, isError, isPlaceholderData, refetch } = useQuery({
    queryKey: ["serviceRequests", facilityId, qParams],
    queryFn: query.debounced(serviceRequestApi.listServiceRequest, {
      pathParams: { facilityId },
      queryParams: {
        patient_name: qParams.search,
        status: qParams.status,
        ordering: qParams.ordering ?? "-created_date",
        limit: resultsPerPage,
        offset: ((qParams.page ?? 1) - 1) * resultsPerPage,
      },
    }),
    placeholderData: keepPreviousData,
  });

  // Errors toast globally: only report success here.
  const { mutate: cancelOrder, isPending: cancelling } = useMutation({
    mutationFn: (order: ServiceRequestReadSpec) =>
      mutate(serviceRequestApi.cancelServiceRequest, {
        pathParams: { facilityId, serviceRequestId: order.id },
      })(undefined),
    onSuccess: () => {
      toast.success(t("order_cancelled"));
      setToCancel(undefined);
      queryClient.invalidateQueries({ queryKey: ["serviceRequests"] });
    },
  });

  const nameOf = (order: ServiceRequestReadSpec) =>
    order.encounter.patient.name;
  const paramsOf = (order: ServiceRequestReadSpec) => ({
    facilityId,
    serviceRequestId: order.id,
  });
  const canCancel = (order: ServiceRequestReadSpec) =>
    order.status === Status.draft || order.status === Status.active;

  const statusBadge = (order: ServiceRequestReadSpec) => (
    <Badge size="sm" dot variant={SERVICE_REQUEST_STATUS_COLORS[order.status]}>
      {t(order.status)}
    </Badge>
  );
  const priorityBadge = (order: ServiceRequestReadSpec) => (
    <Badge size="sm" variant={SERVICE_REQUEST_PRIORITY_COLORS[order.priority]}>
      {t(order.priority)}
    </Badge>
  );

  return (
    <Page title={t("service_requests")}>
      {/* Toolbar: search, filters, sort. Wraps; no viewport queries. */}
      <div className="flex flex-wrap items-start gap-2">
        <InputGroup className="w-full max-w-80">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            aria-label={t("search_by_patient_name")}
            placeholder={t("search_by_patient_name")}
            value={qParams.search ?? ""}
            onChange={(e) =>
              updateQuery({ search: e.target.value || undefined })
            }
          />
        </InputGroup>
        <MultiFilter
          selectedFilters={selectedFilters}
          onFilterChange={handleFilterChange}
          onOperationChange={handleOperationChange}
          onClearAll={handleClearAll}
          onClearFilter={handleClearFilter}
          facilityId={facilityId}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">
              <ArrowUpDown data-icon="inline-start" />
              {t(`sort_${qParams.ordering ?? "-created_date"}`)}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={qParams.ordering ?? "-created_date"}
              onValueChange={(value) =>
                updateQuery({ ordering: value as string })
              }
            >
              {SORTS.map((value) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  {t(`sort_${value}`)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div
        className="@container my-4 transition-opacity aria-busy:opacity-50 aria-busy:delay-300"
        aria-busy={isPlaceholderData}
        inert={isPlaceholderData}
      >
        {isError ? (
          <Alert variant="destructive">
            <XCircle />
            <AlertTitle>{t("could_not_load_orders")}</AlertTitle>
            <AlertDescription>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                {t("try_again")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : isLoading ? (
          <>
            <div className="hidden @3xl:block">
              <TableSkeleton count={8} />
            </div>
            <div className="@3xl:hidden">
              <CardListSkeleton count={6} />
            </div>
          </>
        ) : !data?.results.length ? (
          <EmptyState
            icon={<FlaskConical className="size-6 text-primary" />}
            title={t(filtered ? "no_matching_orders" : "no_orders_yet")}
            description={t(
              filtered
                ? "no_matching_orders_description"
                : "no_orders_yet_description",
            )}
            action={
              filtered ? (
                <Button
                  variant="tertiary"
                  onClick={() =>
                    updateQuery({ search: undefined, status: undefined })
                  }
                >
                  {t("clear_filters")}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="hidden @3xl:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("patient")}</TableHead>
                    <TableHead>{t("priority")}</TableHead>
                    <TableHead>{t("status")}</TableHead>
                    <TableHead>{t("ordered_on")}</TableHead>
                    <TableHead>
                      <span className="sr-only">{t("actions")}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.results.map((order) => (
                    <TableRow
                      key={order.id}
                      className="cursor-pointer"
                      onClick={() => {
                        if (window.getSelection()?.toString()) return;
                        navigate({ to: DETAIL, params: paramsOf(order) });
                      }}
                    >
                      <TableCell>
                        <div className="text-base font-medium">
                          {nameOf(order)}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {order.title}
                        </div>
                      </TableCell>
                      <TableCell>{priorityBadge(order)}</TableCell>
                      <TableCell>{statusBadge(order)}</TableCell>
                      <TableCell>
                        {formatDateTime(
                          order.created_date,
                          "D MMM YYYY, h:mm A",
                        )}
                      </TableCell>
                      {/* One stopPropagation for the whole cell: menu items
                          render in a portal but still bubble to the row. */}
                      <TableCell
                        className="text-end"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex justify-end gap-1">
                          {canCancel(order) && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={t("more_actions_for", {
                                    name: nameOf(order),
                                  })}
                                >
                                  <EllipsisVertical />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                  variant="destructive"
                                  onClick={() => setToCancel(order)}
                                >
                                  <XCircle />
                                  {t("cancel_order")}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                          <ButtonLink
                            variant="ghost"
                            size="icon-sm"
                            to={DETAIL}
                            params={paramsOf(order)}
                            aria-label={t("view_order_of", {
                              name: nameOf(order),
                            })}
                          >
                            <ChevronRight />
                          </ButtonLink>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="divide-y rounded-md border @3xl:hidden">
              {data.results.map((order) => (
                <div key={order.id} className="flex items-center">
                  <Item asChild size="sm" className="min-h-11 rounded-none">
                    <Link to={DETAIL} params={paramsOf(order)}>
                      <ItemContent>
                        <ItemTitle className="text-base">
                          {nameOf(order)}
                        </ItemTitle>
                        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                          {order.title}
                          {statusBadge(order)}
                        </div>
                      </ItemContent>
                    </Link>
                  </Item>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0"
                    aria-label={t("more_actions_for", { name: nameOf(order) })}
                    onClick={() => setInDrawer(order)}
                  >
                    <EllipsisVertical />
                  </Button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <Pagination totalCount={data?.count ?? 0} />

      {/* Phone: the row's ⋮ opens its actions in a Drawer. */}
      <Drawer
        open={Boolean(inDrawer)}
        onOpenChange={(open) => !open && setInDrawer(undefined)}
      >
        <DrawerContent>
          {inDrawer && (
            <>
              <DrawerHeader>
                <DrawerTitle>{nameOf(inDrawer)}</DrawerTitle>
              </DrawerHeader>
              <DrawerBody>
                <div className="divide-y">
                  <Link
                    to={DETAIL}
                    params={paramsOf(inDrawer)}
                    className="flex min-h-14 w-full items-center gap-3 px-4 text-start text-base hover:bg-muted"
                  >
                    <ExternalLink className="size-5 text-muted-foreground" />
                    {t("open_order")}
                  </Link>
                  {canCancel(inDrawer) && (
                    <button
                      type="button"
                      className="flex min-h-14 w-full items-center gap-3 px-4 text-start text-base text-destructive hover:bg-muted"
                      onClick={() => {
                        setToCancel(inDrawer);
                        setInDrawer(undefined);
                      }}
                    >
                      <XCircle className="size-5" />
                      {t("cancel_order")}
                    </button>
                  )}
                </div>
              </DrawerBody>
            </>
          )}
        </DrawerContent>
      </Drawer>

      {/* The confirm is controlled, so a menu item or a drawer row can open
          it. Its confirm is a plain Button: AlertDialogAction would close
          the dialog before the request finishes. */}
      <AlertDialog
        open={Boolean(toCancel)}
        onOpenChange={(open) => !open && !cancelling && setToCancel(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("cancel_order_title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("cancel_order_description", {
                name: toCancel && nameOf(toCancel),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelling}>
              {t("keep_order")}
            </AlertDialogCancel>
            <Button
              variant="destructive-solid"
              disabled={cancelling}
              focusableWhenDisabled
              onClick={() => toCancel && cancelOrder(toCancel)}
            >
              {cancelling && <Spinner data-icon="inline-start" />}
              {t("cancel_order")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}
```

## Do's and Don'ts

- **Do** use the semantic tokens (`bg-primary`, `text-muted-foreground`,
  `border-border`, Badge variants). **Don't** use raw palette classes
  (`text-blue-600`, `bg-green-100`) or hex values for anything with meaning.
  The colour-vision themes can't remap them.
- **Don't** use arbitrary Tailwind values (`text-[15px]`, `w-[20%]`,
  `mt-[7px]`). Use the type, size and spacing scale. If the scale is
  missing a step, the design is probably wrong, not the scale.
- **Do** keep one `default` button per region. **Don't** put `default` and
  `destructive-solid` side by side, or make Cancel a `default` or
  `secondary`.
- **Don't** add colour, background, border or underline classes to a
  Button. Pick a variant. Only `link` is underlined.
- **Don't** paste `npx @google/design.md export` output into the app's
  CSS. It flattens every role to a fixed colour and renames tokens
  (`--text-text-sm`), which breaks the colour-vision and high-contrast
  themes. `src/style/careui.css` is the source; this file describes it.
- **Don't** edit `src/components/ui/` in place. Change CareUI upstream and
  re-import from the registry.
- **Do** take a status's badge colour from its record type's
  `*_STATUS_COLORS` map. Where nearly every row shares one status, show
  that status as plain text and badge only the rest. Never leave a status
  cell empty.
- **Don't** let meaning depend on colour alone. Add the word, the icon or
  the flag.
- **Don't** set functional text below `text-xs`. Keep each text step to
  its job: `muted-foreground` for secondary text, `soft-foreground` for
  overlay descriptions and labels, `placeholder-foreground` for
  placeholders, and nothing lighter for content.
- **Do** give every touch target `min-h-11` (44px) or more on phones, or a `hit-area-*`
  extension when the visual must stay small.
- **Don't** nest cards in cards, add glows, gradients, glass or decorative
  shadows, or animate for delight in a clinical workflow.
- **Don't** blank a list to a skeleton when the user pages, sorts or
  filters. Keep the last good data on screen.
- **Don't** reset what the user chose. Sort, filters and page live in the
  URL (`useFilters`) and survive reloads and Back. Don't overwrite them on
  mount.
- **Do** write every string through i18next in sentence case, with plurals
  and interpolation. **Don't** concatenate translated fragments.
- **Don't** call `formatDateTime` without a format string (that yields
  `DD/MM/YYYY`). Pass `"D MMM YYYY"` or `"D MMM YYYY, h:mm A"`.
- **Do** test every new screen at 320px, at `lg` (1024px) with the sidebar open,
  at a 125% font size, under high contrast and a colour-vision theme, and
  with reduced motion.
