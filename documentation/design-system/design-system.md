# Design system: Hamari Masjid

Purpose: how the staff app and public page look and behave.
Status: 2026-11-30, version 0.1.1, **boards approved** by the owner on 2026-11-30, including the Urdu size fixes on the sample screen. ADR-0017 is still proposed. No screen is built.

Decision: [ADR-0017](../decisions/ADR-0017-design-direction.md), building on [ADR-0010](../decisions/ADR-0010-design-foundation.md). Rules: [guardrails](guardrails.md). Values: [tokens.json](tokens.json), the only source; [tokens.css](tokens.css) and [tokens.js](tokens.js) are generated. Boards: [artboards](artboards/index.html).

**Ownership:** agents maintain these files by pull request. If the owner writes a brand guide, it wins; agents never edit it.

## Direction: Masjid Green
Chosen by the owner on 2026-11-30: trustworthy, clear and calm; the plainness of a payments app; light theme only. Large amounts, obvious actions, large rows. No offers, banners or decoration.

Rejected: Clear Blue (recommended by the assistant) and Ink Teal.

## Colour
| Token | Use |
|---|---|
| `primary` `#0b6b50` | The one filled action, the active tab, focus |
| `bg`, `surface`, `surface-raised` | Page, cards and lists, dialogs |
| `text`, `text-secondary`, `text-tertiary` | Content; supporting text; disabled and decoration only |
| `success` | Synced, approved |
| `warning` | Waiting to sync, awaiting approval, flagged |
| `danger` | Rejected, needs attention, reversal |
| `info` | Neutral notices |

**Main risk of this direction:** `primary` and `success` are both green. So `success` appears only as an outlined or tinted badge with an icon and a word, never as a filled button, and `primary` is never used to mean a status (rule HM-1).

**Dark theme:** none in the first release. The dark shadow values in the tokens exist because the check requires them; they are not generated into the CSS.

## Typography
- **Typeface:** Inter for English and numbers; Noto Nastaliq Urdu for Urdu. They share one font stack, so each script gets one face. Rejected: Noto Sans (the assistant's pairing for another direction) and Gulzar (regular weight only).
- Scale in pixels: display 40, h1 32, h2 24, h3 20, body 16, small 14, label 12.
- Money and table columns use tabular figures. Indian grouping and Western digits in both languages ([ADR-0009](../decisions/ADR-0009-languages-direction.md)). Never truncate an amount or a name.
- **Urdu (proposed, unverified until task P0-7):** line height 2.2 times the size, no letter spacing, no uppercase, no text under 16px, and buttons at least 64px high with extra room above the text so letters stay inside the outline (badges get extra top padding too). These values are in the `script-urdu` group of the tokens, which the design check does not read. The size and height values are applied on the sample screen only.
- Whether Inter's rupee sign and tabular figures work in Flutter and in PDF is unverified.

## Layout and shape
8px grid. Radius: 8 (inputs), 12 (buttons, cards, lists), 20 (sheets, dialogs), full (badges). Touch targets at least 48 by 48 dp ([ADR-0010](../decisions/ADR-0010-design-foundation.md)). Mobile first at 360px. Layouts use start and end.

## Icons
One outlined SVG set at 24px. Proposed: Material Symbols (licence unverified). The text symbols on the boards are placeholders. An icon never replaces the word for a status or a main action.

## Components
All states: default, hover (pointer only), focus, active, disabled, loading, error, empty. The Components board does **not** yet show active, loading or empty, or radio, switch, select, navigation bar, dialog, toast and table row. Rule TOK-5 therefore blocks their use until they are added.

| Component | When and parts | Tokens | Keyboard and name |
|---|---|---|---|
| Button: primary, secondary, ghost, danger | One primary per view; verb and noun | `primary`, `danger`, radius `md` | Enter or Space; name is the label |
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
