# ADR-0022: Design direction, warm sand and gold

- **Status:** Proposed
- **Plan / module:** Phase 3 (staff-web and public page)
- **Builds on:** ADR-0009, ADR-0010. If accepted, it supersedes ADR-0017 (Masjid Green).
- **Origin:** The owner supplied a light-first UI kit image on 2026-12-15 and asked for a simple, minimalist redesign of the staff app and the public page. Values below were chosen by the assistant from that image; the owner answered four questions (gold use, text size, typeface, scope).

## Context
ADR-0017 chose Masjid Green on 2026-11-30. The owner now wants the look of the supplied kit: white canvas, warm alabaster cards, soft sand, champagne gold, muted sage, warm charcoal text, geometric sans, pill buttons, rounded cards. The kit's gold (`#c5a862`) has 2.3:1 contrast with white and its sage (`#6e8b75`) 3.7:1, so neither passes as text on white (ADR-0010 floor 4.5:1).

## Decision
1. Colours follow the kit: canvas `#ffffff`, surface `#fbf9f4`, sunken/secondary `#e8e2d3`, primary gold `#c5a862`, text `#2b2b2b`.
2. **Gold is a fill, never text.** Text on gold is Warm Charcoal (6.2:1). Wherever gold must be read as text, a border or focus, the darker `primary-pressed` `#7a5f14` is used (6.0:1 on white). Focus uses the same dark gold.
3. **Success is a darker sage** `#3f6b4b` (text and outline, 6.2:1); the kit's lighter sage `#6e8b75` is not used because it fails contrast. A status is still an icon plus a word.
4. Type: Plus Jakarta Sans for English and numbers (OFL, checked at google/fonts 2026-12-15; the web font file has the rupee sign and tabular figures); Noto Nastaliq Urdu stays for Urdu (ADR-0009). Scale: display 32, h1 24, h2 18 medium, body **16** (not the kit's 14), small 14, caption 13, button 14 semibold. Touch targets stay 48px and Urdu stays at 16px or more.
5. Shape: pill buttons and badges (`radius-full`), inputs 12, cards 20; soft low shadows.
6. The logo is unchanged (green, concept B). It does not match the new palette; recolouring it is an open decision.

## Alternatives considered
- **Exact kit values for text and borders:** fails ADR-0010 contrast; would need an exception.
- **Kit type sizes (14px body, 44px controls):** relaxes ADR-0010's 48px target and the readable-size floor for older readers and low-cost phones.
- **Keep Inter:** known to work, less geometric than the kit.

## Consequences
- All screens change appearance when the apps adopt the tokens (a separate pull request after the owner approves the boards).
- Token names are unchanged, so code that uses tokens keeps working; `primary` as a text or border colour must move to `primary-pressed`.
- The Flutter theme (P0-6) must follow the same tokens.
- Plus Jakarta Sans rupee sign and figures in Flutter and in PDF are unverified.
- Inter's other uses in the repository (documents, boards) follow the tokens.

## Enforcement
| Rule | Check |
|---|---|
| Token contrast, sizes and generated files | E-DS |
| Raw values and listed breaches in web code | E-DS scan |
| Gold never used as text colour | Review (HM-1) |

## Open decisions
- Owner approval of the boards (nothing is approved yet).
- Recolour the logo and the app icons to match the palette?
- Urdu text on gold fills and in the new typeface stack is unverified until P0-7.
