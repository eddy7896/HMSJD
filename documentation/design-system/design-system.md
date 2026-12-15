# Design system: Hamari Masjid

Purpose: how the staff app and public page look and behave.
Status: 2026-12-15, version 0.2.0, **proposed**: the warm sand and gold direction (ADR-0022) waits for the owner's review of the boards. Version 0.1.1 (Masjid Green) was approved on 2026-11-30. The staff app and public page still use 0.1.1 until a separate pull request applies the new tokens.

Decision: [ADR-0022](../decisions/ADR-0022-design-direction-warm-gold.md) (proposed; supersedes ADR-0017 if approved), building on [ADR-0010](../decisions/ADR-0010-design-foundation.md). Rules: [guardrails](guardrails.md). Values: [tokens.json](tokens.json), the only source; [tokens.css](tokens.css) and [tokens.js](tokens.js) are generated. Boards: [artboards](artboards/index.html).

**Ownership:** agents maintain these files by pull request. If the owner writes a brand guide, it wins; agents never edit it.

## Direction: warm sand and gold
Proposed 2026-12-15 from the owner's UI kit image, in [ADR-0022](../decisions/ADR-0022-design-direction-warm-gold.md); replaces Masjid Green (ADR-0017) if the owner approves. Calm, warm and plain: white canvas, alabaster cards, one gold action per view, dark text, pill buttons, soft shadows. No offers, banners or decoration.

## Colour
| Token | Value | Use |
|---|---|---|
| `bg` | `#ffffff` | Page canvas |
| `surface`, `surface-raised` | `#fbf9f4`, `#ffffff` | Cards and lists; dialogs |
| `surface-sunken`, `border` | `#e8e2d3` | Secondary elements, subtle badges, hairlines |
| `primary` | `#c5a862` | The one filled action and the active-tab bar. **Fill only**; text on it is `on-primary` `#2b2b2b` |
| `primary-hover`, `primary-soft` | `#b8994f`, `#f5eedb` | Hover; tint behind selected items |
| `primary-pressed` | `#7a5f14` | Gold as text, outline, link or focus: the only gold that may be read |
| `text`, `text-secondary`, `text-tertiary` | `#2b2b2b`, `#5c584e`, `#8a8577` | Content; supporting text; disabled and decoration only |
| `success` | `#3f6b4b` | Synced, approved, confirmed (text and outline) |
| `warning`, `danger`, `info` | unchanged | Waiting or flagged; rejected or reversal; neutral notice |

**Risks:** the kit's gold (`#c5a862`) and sage (`#6e8b75`) fail contrast as text on white, so they are not used as text. Gold and warning (amber) are close in hue: a status always has an icon and a word (rule HM-1).

**Dark theme:** none in the first release.

## Typography
- **Typeface:** Plus Jakarta Sans for English and numbers (OFL, read at google/fonts 2026-12-15); Noto Nastaliq Urdu for Urdu, in one font stack. The web font file has the rupee sign and tabular figures; Flutter and PDF are unverified. Fallback: system sans.
- Scale in pixels: display 32 bold, h1 24 semibold, h2 18 medium, h3 16 semibold, body 16, small 14, caption 13 medium, button 14 semibold. Body stays 16 (the kit uses 14) for older readers.
- Money and table columns use tabular figures. Indian grouping and Western digits in both languages ([ADR-0009](../decisions/ADR-0009-languages-direction.md)). Never truncate an amount or a name.
- **Urdu (proposed, unverified until task P0-7):** line height 2.2 times the size, no letter spacing, no uppercase, no text under 16px, buttons at least 64px high. Values in the `script-urdu` group, which the design check does not read.

## Layout and shape
8px grid. Radius: 8 (small chips), 12 (inputs, lists), 20 (cards, sheets, dialogs), full (buttons and badges: pills). Touch targets at least 48 by 48 dp ([ADR-0010](../decisions/ADR-0010-design-foundation.md)). Mobile first at 360px. Layouts use start and end.

## Illustration and screen pattern (ADR-0022)
- **Art** in [art/](art/): `pattern.svg` (eight-point star tile, gold lines at low opacity), `arch.svg` (mihrab arch outline) and `skyline.svg` (mosque skyline line drawing). Drawn for this project. Used only as quiet backgrounds: the arch and pattern behind the mosque name in the header, the skyline in a corner of the Today card and at the foot of the public page. Never behind text that must be read at small size, and never animated.
- **Staff app:** a header (arch on Home, a compact bar on inner screens), a bottom bar of four items (Home, Collect, Spend, Funds), a segmented control for the views inside an item, six service tiles on Home, soft cards, pill buttons, status chips with icon and word. Home shows no combined total across funds (HM-3).
- **Public page:** the same header, a summary card with "Approved and published" and the date, one card per fund with the closing balance first, a "totals only" note and the skyline.

## Icons
One outlined SVG set at 24px, 1.5px strokes, round caps, drawn for this project (so no licence to check): home, collect, spend, funds, household, cash, voucher, transfer, report, settings, bell, check, clock, alert, send, globe, back, qr, mosque, calendar, shield. In code: `apps/staff-web/src/components/Icon.tsx` and `apps/public-web/src/app/Icon.tsx`. An icon never replaces the word for a status or a main action.

## Components
All states: default, hover (pointer only), focus, active, disabled, loading, error, empty. The Components board does **not** yet show active, loading or empty, or radio, switch, select, navigation bar, dialog, toast and table row. Rule TOK-5 therefore blocks their use until they are added.

| Component | When and parts | Tokens | Keyboard and name |
|---|---|---|---|
| Button: primary, secondary, ghost, danger | One primary per view; verb and noun; pill. Primary is gold with dark text; secondary is outlined in `primary-pressed` | `primary`, `primary-pressed`, `danger`, radius `full` | Enter or Space; name is the label |
| Text input | Label above, hint and error below | `border-strong`, `danger`, radius `md` | Tab; named by its label, error linked to it |
| Amount input | Text input with rupee sign, number keypad, tabular figures; stored as paise | as above | Named with currency |
| Checkbox, radio, switch | Whole row is the target | `primary` | Space; named by the row label |
| Select | Fund, category, payment mode; no default fund for money | as input | Arrows and Enter |
| Status badge | Icon plus word | status colours, radius `full` | Read as its word |
| Alert | Notice that stays on screen; title and one sentence | status colour on the start edge | Errors are announced |
| Card and list row | Fund, household, voucher | `surface`, `border`, radius `md` | A tappable row is one control |
| Tabs | Views of one record | `primary` underline | Arrows; selected state announced |
| Navigation bar | Four items, bottom | `surface`, `primary` | Current item announced |
| Dialog and sheet | Confirm one action; steps get a page | radius `lg`, `shadow-lg` | Focus trapped and restored |
| Toast | Confirmation only, 5 seconds or more | `surface-raised` | Announced |
| Table row | Ledger and report; cards on narrow screens | `border` | Headers named |
| Empty state | What is missing and the next action | `text-secondary` | Heading first |

**Sync status** on every offline entry: Waiting, Synced or Needs attention, with the reason for the last (product rule S-3).

## Logo
Not final artwork, drawn as simple SVG with live text. A designer should convert the wordmark to outlines. **The owner must check the name and both marks for trademark conflicts before use.** No claim is made that either is free to use.

The owner chose **concept B** on 2026-11-30: three columns under one arched roof, separate funds in one mosque (file names `logo-*`). This does not approve the Logo board.

- Not chosen: **A** (`concept-a-*`), a pointed arch holding ledger lines. The assistant had recommended it as simpler at small sizes; neither mark is tested at 16px.

Clear space: a quarter of the mark's height. Smallest: mark 24px, full logo 120px wide. There is no Urdu wordmark yet.

## Voice
Sentence case, short and specific. "Record chanda", not "Submit". Errors say what happened and what to do; they do not blame the person. All Urdu is unreviewed until a person who reads Urdu approves it.

## Platforms
`tokens.css` serves the public page. A Flutter theme generated from the same JSON is not built; it belongs to task P0-6. The A4 report has no design yet.

## Changing the design
Edit the tokens, raise `meta.version`, set the status to proposed, run `node tools/checks/design-check.mjs build` and then the check, and ask the owner to review the changed boards.
