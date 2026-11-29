---
name: Poultrix
description: Remote watch over a small broiler house — climate, feeding and growth stage at a glance.
colors:
  night-navy: "oklch(0.17 0.091 265)"
  night-navy-foreground: "oklch(0.97 0.01 265)"
  watch-sidebar: "oklch(0.22 0.07 265)"
  watch-sidebar-accent: "oklch(0.3 0.07 265)"
  lamplight-periwinkle: "oklch(0.78 0.09 265)"
  focus-ring: "oklch(0.45 0.11 265)"
  dawn-mist: "oklch(0.975 0.006 265)"
  surface-mist: "oklch(0.955 0.009 265)"
  card-white: "oklch(1 0 0)"
  ink: "oklch(0.24 0.04 265)"
  muted-ink: "oklch(0.5 0.03 265)"
  muted-fill: "oklch(0.95 0.008 265)"
  hairline: "oklch(0.9 0.012 265)"
  secondary-fill: "oklch(0.93 0.025 265)"
  ok-green: "oklch(0.55 0.14 150)"
  ok-soft: "oklch(0.95 0.045 150)"
  warn-amber: "oklch(0.68 0.15 70)"
  warn-soft: "oklch(0.96 0.05 85)"
  danger-red: "oklch(0.56 0.2 27)"
  danger-soft: "oklch(0.95 0.035 27)"
  info-blue: "oklch(0.52 0.1 230)"
  info-soft: "oklch(0.95 0.025 230)"
  ok-text: "oklch(0.47 0.12 150)"
  warn-text: "oklch(0.5 0.11 65)"
  danger-text: "oklch(0.5 0.19 27)"
  info-text: "oklch(0.47 0.1 230)"
  starter-gold: "oklch(0.72 0.14 85)"
  starter-soft: "oklch(0.96 0.05 90)"
  grower-green: "oklch(0.52 0.13 150)"
  grower-soft: "oklch(0.95 0.045 150)"
  finisher-copper: "oklch(0.55 0.11 50)"
  finisher-soft: "oklch(0.95 0.03 55)"
  compartment-1: "oklch(0.77 0.18 130)"
  compartment-1-text: "oklch(0.5 0.13 135)"
  compartment-2: "oklch(0.76 0.16 62)"
  compartment-2-text: "oklch(0.53 0.14 50)"
  dark-background: "oklch(0.16 0.04 265)"
  dark-card: "oklch(0.21 0.05 265)"
  dark-ink: "oklch(0.94 0.015 265)"
typography:
  display:
    fontFamily: "Bricolage Grotesque, Figtree, ui-sans-serif, sans-serif"
    fontSize: "3rem"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "tnum"
  headline:
    fontFamily: "Bricolage Grotesque, Figtree, ui-sans-serif, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Figtree, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.43
  body:
    fontFamily: "Figtree, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  label:
    fontFamily: "Figtree, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.33
    letterSpacing: "0.05em"
  label-small:
    fontFamily: "Figtree, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1.25
  badge-count:
    fontFamily: "Figtree, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.625rem"
    fontWeight: 700
    lineHeight: 1
rounded:
  sm: "10px"
  md: "12px"
  lg: "14px"
  xl: "18px"
  2xl: "22px"
  full: "9999px"
spacing:
  1: "4px"
  2: "8px"
  3: "12px"
  4: "16px"
  5: "20px"
  6: "24px"
  8: "32px"
components:
  button-primary:
    backgroundColor: "{colors.night-navy}"
    textColor: "{colors.night-navy-foreground}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
    height: "36px"
  button-primary-large:
    backgroundColor: "{colors.night-navy}"
    textColor: "{colors.night-navy-foreground}"
    rounded: "{rounded.lg}"
    padding: "0 32px"
    height: "48px"
  button-outline:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  card:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "20px"
  input:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "4px 12px"
    height: "36px"
  pill-ok:
    backgroundColor: "{colors.ok-soft}"
    textColor: "{colors.ok-green}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
  pill-warn:
    backgroundColor: "{colors.warn-soft}"
    textColor: "{colors.warn-amber}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
  pill-danger:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger-red}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
  stage-badge-grower:
    backgroundColor: "{colors.grower-soft}"
    textColor: "{colors.grower-green}"
    rounded: "{rounded.full}"
    padding: "2px 10px"
  nav-sidebar:
    backgroundColor: "{colors.watch-sidebar}"
    textColor: "{colors.dawn-mist}"
    width: "260px"
  nav-sidebar-item-active:
    backgroundColor: "{colors.watch-sidebar-accent}"
    textColor: "{colors.night-navy-foreground}"
    rounded: "{rounded.lg}"
    padding: "10px 12px"
---

# Design System: Poultrix

## Overview

**Creative North Star: "The Night Watch"**

Poultrix is a calm control room that keeps an eye on the flock around the clock. The frame is deep night navy (the desktop sidebar, the primary buttons, the logo's world); the working area is a cool, barely tinted mist with white cards resting on it. Almost everything at rest is navy, ink and mist. Color is a signal, not a decoration: green, amber and red appear only to say how something is doing, and the three stage colors (Starter gold, Grower green, Finisher copper) appear only to say where the batch is.

The surfaces are operational and dense in the useful way: one card per concern, a big tabular number when a reading matters, a short muted line of context under it. Controls are sturdy and deliberate: the owner's actions (Feed now, switching automatic feeding, restart) are clear, generous targets and are confirmed in place, never by browser pop-ups. The whole system has a full dark theme that keeps the same roles, so a check at night is as legible as one at noon.

**Key Characteristics:**
- Navy frame, mist page, white cards with a soft lift.
- Status color only for state; stage color only for stage.
- Big Bricolage Grotesque numbers with tabular figures; Figtree for everything else.
- Generous rounding (14–18px) on containers, full pills for status.
- Phone first: a five-item bottom bar below `lg`, a 260px navy sidebar above it.
- Light and dark themes with identical roles.

## Colors

A single cool hue (265°, navy-indigo) carries the neutrals and the brand; semantic hues are held back for state.

### Primary
- **Night Navy** (`night-navy`): primary buttons, the selected feeding-session chip, card-title icons, active text in the mobile bar. In dark mode it flips to **Lamplight Periwinkle** (`lamplight-periwinkle`) so it stays the brightest accent on a dark ground.
- **Watch Sidebar** (`watch-sidebar`) and **Sidebar Accent** (`watch-sidebar-accent`): the desktop navigation column and its active item; the active icon and the alert count use Lamplight Periwinkle.
- **Focus Ring** (`focus-ring`): keyboard focus on buttons and inputs.

### Neutral
- **Dawn Mist** (`dawn-mist`): the page background.
- **Surface Mist** (`surface-mist`): inset areas inside cards (an inactive device tile, an unselected session chip).
- **Card White** (`card-white`): cards, popovers, the mobile bottom bar, the header pills.
- **Ink** (`ink`): body text and headings. **Muted Ink** (`muted-ink`): card titles, secondary lines, units, timestamps.
- **Muted Fill** (`muted-fill`) and **Secondary Fill** (`secondary-fill`): meter tracks, neutral pills, quiet buttons.
- **Hairline** (`hairline`): every border and divider, and input strokes.

### Status (semantic)
- **OK Green** / **OK Soft**: running, within range, ON.
- **Warn Amber** / **Warn Soft**: needs a look soon (connecting, low stock, near a limit).
- **Danger Red** / **Danger Soft**: fault, offline, out of range, the alert count badge. Destructive buttons use the same red.
- **Info Blue** / **Info Soft**: neutral notices (leftover feed adjusted, explanations).

Each status is used as a pair: the soft tint is the fill, the strong color is the dot, bar or border. Status **text** uses the matching `*-text` shade (`text-ok-text`, `text-warn-text`, `text-danger-text`, `text-info-text`): darker in light mode and lighter in dark mode, so it reads at 4.5:1 or better on the tint, cards and surfaces in both themes.

### Stage
- **Starter Gold**, **Grower Green**, **Finisher Copper**, each with a soft tint. Used in stage badges, the batch timeline and stage bars. Starter's badge uses copper text on the gold tint, because gold text on gold is too faint.

### Compartment
- **Compartment 1 Green** (`compartment-1`) and **Compartment 2 Orange** (`compartment-2`): identify the two feed compartments wherever they appear (Dashboard, Feeding page, planner): dots, card borders and a 7% tint of the same color. They are identity colors, not status.
- **Compartment text** (`compartment-1-text`, `compartment-2-text`): the darker shades for a compartment name set in its color, at 4.5:1 or better on cards; dark mode switches to light shades. Never set compartment names in the bright fill color.

### Named Rules
**The Signal-Only Rule.** Status and stage colors appear only where they report a state. A card is never green because it looks nice; it is green because something is ON or OK.

**The One-Hue Neutral Rule.** Every neutral is tinted toward 265°. Pure grays, and Tailwind's own `amber-*`, `red-*`, `green-*` or a raw hex like `#010736`, are drift: use the tokens (`warn`, `danger`, `ok`, `primary`).

## Typography

**Display Font:** Bricolage Grotesque (with Figtree, ui-sans-serif)
**Body Font:** Figtree (with ui-sans-serif, system-ui)

**Character:** Bricolage's slightly quirky grotesque gives headings and readings a confident, characterful voice; Figtree keeps the surrounding text friendly and quiet. Both are loaded from Google Fonts (Bricolage 500/700/800 with optical sizing, Figtree 400–700).

### Hierarchy
- **Display** (800, 36–48px, line-height 1, tabular, −0.03em): the key reading on a card (temperature, next feeding time, trough grams). Applied with the `num` utility.
- **Headline** (700, 24px on phones / 30px from `sm`, −0.015em): page titles in the page header.
- **Title** (600, 14px, Muted Ink): card titles, with a 16px icon in Night Navy.
- **Body** (400–500, 14px): most text; 12px for the muted context line under a reading.
- **Label** (600–700, 12px, uppercase, wider tracking): small section labels ("GROWER · 4 SESSIONS A DAY").
- **Label small** (600–700, 11px): stage badges, the bottom-bar labels (not uppercase), secondary lines in tight tiles.
- **Badge count** (700, 10px, tabular): the alert count on the bell only.

### Named Rules
**The Reading-First Rule.** A number that matters is the largest thing in its card, set in Display with tabular figures, with its unit and context in smaller Muted Ink beside or below it.

## Layout

- **Shell:** below `lg` (1024px), a sticky header (farm name, batch/stage line, alert bell, system-status pill) and a fixed five-item bottom bar (Home, Feed, Climate, AI Stage, More); content keeps 96px bottom padding so the bar never covers it. From `lg`, a 260px sticky navy sidebar with the logo, ten nav items and the profile card, and a two-column grid.
- **Content:** centered, max width 1280px (`max-w-7xl`), 16px side padding on phones and 24px from `sm`; 24px top padding, 32px from `sm`.
- **Rhythm:** a 4px base. Cards pad 20px; gaps between cards are 12–20px; inside a card, 8–12px between related items and 16px below the card title.
- **Grids:** cards stack in one column on phones and spread to two or three columns on wider screens; the page header stacks title and actions on phones and puts them in a row from `sm`.

## Elevation & Depth

Soft lift. Cards are white on the tinted mist and rest on a faint two-layer navy shadow plus a hairline border; that small separation is the whole depth system. Inside a card everything is flat, separated by tinted fills (Surface Mist, the soft status tints) rather than further shadows. The sticky header is translucent background (90%) with a backdrop blur.

### Shadow Vocabulary
- **Card lift** (`box-shadow: 0 1px 2px oklch(0.25 0.05 265 / 0.06), 0 4px 16px -8px oklch(0.25 0.05 265 / 0.14)`; dark: `0 1px 2px oklch(0 0 0 / 0.3), 0 4px 16px -8px oklch(0 0 0 / 0.5)`): every card, via the `card-surface` utility.
- **Button shadow** (Tailwind `shadow` / `shadow-sm`): primary and outline buttons only.

### Named Rules
**The One-Lift Rule.** Only the card lifts. Nested containers inside a card are tinted, bordered tiles, never a second shadowed card.

## Shapes

Generously rounded and friendly, built from one 14px base radius: cards 18px, tiles and buttons 14px, inputs 12px. Status pills, stage badges, the header pills, the alert bell, the session chips, meters and dots are fully round. Borders are always a 1px hairline; a dashed border marks the legacy "Demo data" tag.

## Components

### Buttons
Sturdy and deliberate.
- **Shape:** gently rounded (12px on the shared Button component, 14px on the hand-built card buttons), or full round for icon buttons that sit on an avatar.
- **Primary:** Night Navy fill, mist text, 14px medium text, 36px tall; owner actions and forms use the large size (48px tall, full width on phones).
- **Outline:** card background with a hairline border; hover fills with the accent tint.
- **Ghost / Link:** for low-weight actions inside cards ("Declare stock"), in Night Navy text.
- **Destructive:** Danger Red fill, for restart/power-off style actions, always confirmed in place.
- **Hover / Focus:** a 10% fade on hover; a 1px Focus Ring on keyboard focus; disabled at 50% opacity.

### Status pills and dots
- **Pill:** full round, 12px semibold, soft status tint with strong status text ("ON", "Scheduled", "ON HOLD"); neutral pills use Muted Fill.
- **Dot:** a 10px round dot in the status color; it may pulse (a soft expanding ring) for live states, and the pulse stops under reduced motion.

### Stage badge
Full-round, uppercase, bold, wide tracking, soft stage tint with stage text and a faint stage-colored border; 11px in lists, 14px for the large badge.

### Cards / Containers
- **Corner Style:** 18px.
- **Background:** Card White (Dark Card in dark mode).
- **Shadow Strategy:** Card lift (see Elevation & Depth).
- **Border:** 1px hairline.
- **Internal Padding:** 20px; title row with icon and an optional right-side pill.
- **Tiles inside cards:** 14px-rounded bordered tiles on Surface Mist, or on a status soft tint when active (the device ON/OFF tiles with segment bars).

### Inputs / Fields
- **Style:** 36px tall, 12px rounded, hairline stroke, transparent fill, 14px text.
- **Focus:** a 1px Focus Ring.
- **Disabled:** 50% opacity, not-allowed cursor.

### Navigation
- **Desktop sidebar:** Watch Sidebar navy, 14px medium items with 18px icons, 10px × 12px padding, 14px rounded. Inactive items sit at 80% opacity; the active item gets the Sidebar Accent fill and a periwinkle icon. The alert count is a periwinkle pill.
- **Mobile bottom bar:** five equal columns on Card White with a top hairline; 20px icons over 11px semibold labels; active in Night Navy, inactive in Muted Ink.
- **Header:** the alert bell (40px round, rings gently while alerts are active and stays still under reduced motion) and the system-status pill (dot + Online / Connecting / Arduino offline / Pi offline).

### Status line (Dashboard)
The first thing on the Dashboard: one sentence that answers "is the flock fine?". A full-width, 18px-rounded strip with a hairline border in the status color and the matching soft tint; a 24px status icon and a display-font headline (24px, 30px from `sm`) in the `*-text` shade, then one line of plain detail in Ink. It is the largest text on the page: the answer outranks the readings.
- **Flock is fine** (ok): "Flock is fine · Day 12, Grower", then the temperature and the next feed time (or "automatic feeding off"). Only when the controller is connected and the temperature is live and inside its target.
- **Alert** (warn / danger / info by severity): the most severe active alert in farm language, with a "View alert(s)" button (44px tall).
- **Acknowledged** (neutral): "Acknowledged: <alert>" while an acknowledged warning or critical alert is still happening. Never "fine". Acknowledged good news (info) doesn't block "fine"; it shows as a quiet "Noted: …" line.
- **Reconnecting** (warn) after one missed update, **Can't reach the farm** (danger) after repeated misses; **Not approved** / **Signed out** (warn) for account problems; **Checking** and **Waiting for a temperature reading** (neutral).
Only the headline is announced to screen readers. The header pill and the status line share one online check (`system-status.ts`), so "Flock is fine" only appears when the pill says Online. Built only from the shared snapshot and alerts, never from extra requests.

### Meter
A 10px full-round track in Muted Fill with a status-colored fill that animates its width.

## Do's and Don'ts

### Do:
- **Do** use the tokens (`bg-primary`, `text-muted-foreground`, `bg-ok-soft text-ok`, `card-surface`) for every color, so light and dark themes stay matched.
- **Do** put the key reading in Display (`num`, 800, tabular) and the unit and context in 12–14px Muted Ink.
- **Do** pair each status color with its soft tint: tint for the fill, strong color for the dot or bar, the `*-text` shade for words.
- **Do** keep owner actions large (48px) and confirm them inside the card.
- **Do** show a missing or disagreeing value as "—" in the same type style as the real value.
- **Do** stop pulsing, ringing and theme transitions under `prefers-reduced-motion`.

### Don't:
- **Don't** use raw Tailwind palette colors (`bg-amber-500`, `bg-red-500`, `bg-green-500`) or raw hex (`#010736`) in place of `warn`, `danger`, `ok` and `primary`.
- **Don't** color a card or icon green, amber, red or a stage color unless it is reporting that state.
- **Don't** stack shadowed cards inside cards; use a tinted, bordered tile.
- **Don't** use browser `alert()`/`confirm()` pop-ups for owner decisions.
- **Don't** label anything "manual", "maintenance" or "simulated" in the main app, or style a simulated value differently from a live one.
