# Design guardrails: Hamari Masjid

Purpose: which design rules apply here.
Status: 2026-12-15, proposed with [ADR-0022](../decisions/ADR-0022-design-direction-warm-gold.md) (replaces ADR-0017 if approved).

**Check:** the design check proves it from the tokens. **Scan:** pattern matching on CSS and web markup; **it does not read Dart**, so the Flutter app relies on review until a Dart rule exists. **Review:** a person or reviewing agent. Exceptions need an ADR or an `unslop-allow ID: reason` comment. Limits are never loosened quietly.

## Tokens and assets
| ID | Rule | Decision | Reason or change | Enforced by |
|---|---|---|---|---|
| TOK-1 | Values come from tokens or components | Adopted | ADR-0010; Flutter theme generated from the tokens | Scan, review |
| TOK-2 | One source; generated files not edited | Adopted | Standard practice; no project change | Check |
| TOK-3 | Complete themes | Adapted | Light theme only for now | Check |
| TOK-4 | Font fallbacks and recorded licences | Adopted | Standard practice; no project change | Check, review |
| TOK-5 | All states shown before use | Adopted | Some states are still missing from the boards | Review |
| TOK-6 | Logo files used unchanged | Adopted | Standard practice; no project change | Review |

## Radius, space, grid
| ID | Rule | Decision | Reason or change | Enforced by |
|---|---|---|---|---|
| RAD-1 | Concentric corners | Adopted | Standard practice; no project change | Review |
| RAD-2 | Four radius tokens | Adopted | 8, 12, 20, full | Check, scan |
| SPC-1 | 8px grid | Adopted | Standard practice; no project change | Check, scan |
| SPC-2 | Related things sit closer | Adopted | Standard practice; no project change | Check, review |
| SPC-3 | Touch and pointer target sizes | Adapted | 48 dp, stricter than 44 (ADR-0010) | Check, review |
| SPC-4 | Prose and container widths | Adopted | Public page | Check, review |
| GRD-1 | Left-aligned by default | Adapted | Start-aligned, so Urdu aligns right | Review |
| GRD-2 | 12 and 4 column grids | Adopted | Standard practice; no project change | Check, review |
| GRD-3 | Baseline alignment | Adopted | Amounts beside labels | Review |
| GRD-4 | Optical nudges | Adopted | Standard practice; no project change | Review |

## Type
| ID | Rule | Decision | Reason or change | Enforced by |
|---|---|---|---|---|
| TYP-1 | Readable sizes | Adopted | Urdu floor 16px, proposed | Check |
| TYP-2 | Tracking by size | Adapted | Never in Urdu: it breaks joined letters | Check, review |
| TYP-3 | Line heights by role | Adapted | English as stated; Urdu 2.2, unverified (P0-7) | Check (English), review |
| TYP-4 | Tabular numbers | Adopted | All money and dates | Review |
| TYP-5 | Three text tiers | Adopted | Standard practice; no project change | Check |
| TYP-6 | Two families at most | Adapted | One face per script, in one stack, because ADR-0009 needs Nastaliq. The check counts the stack as one family. A system monospace is for the boards only | Check, review |
| TYP-7 | No thin or justified text | Adapted | Also no uppercase in Urdu | Check, scan, review |

## Colour and depth
| ID | Rule | Decision | Reason or change | Enforced by |
|---|---|---|---|---|
| SRF-1 | Listed contrast pairs pass | Adopted | WCAG AA | Check |
| SRF-2 | Neutral surface stack | Adopted | Standard practice; no project change | Check, review |
| SRF-3 | One accent, no gradients or glows | Adapted | Accent is gold, close to warning: see HM-1 | Check, scan, review |
| SRF-4 | Realistic elevation | Adapted | Light only; dark values unused | Check |
| SRF-5 | Blur only on floating chrome | Adopted | Avoid on low-cost phones | Check, review |
| SRF-6 | No pure black in dark mode | Not applicable | No dark theme | Check when added |

## Hierarchy and layout
| ID | Rule | Decision | Reason or change | Enforced by |
|---|---|---|---|---|
| HIE-1 | One primary action per view | Adopted | Standard practice; no project change | Review |
| HIE-2 | Progressive disclosure | Adopted | Corrections and reversals are not on the home screen | Review |
| HIE-3 | Signal over noise | Adopted | Standard practice; no project change | Review |
| HIE-4 | Clear affordances | Adopted | Standard practice; no project change | Review |
| HIE-5 | Right container | Adopted | Cash counts and vouchers get pages | Review |
| RSP-1 | Mobile first | Adopted | 360px | Review |
| RSP-2 | Container queries | Adapted | Web only; Flutter uses layout constraints | Review |
| RSP-3 | Thumb zones | Adopted | Standard practice; no project change | Review |
| RSP-4 | Safe viewports | Adapted | Web as stated; Flutter safe areas | Scan, review |
| RSP-5 | No sideways scroll; 200% text | Adopted | Also right to left | Review |

## Motion, forms, access
| ID | Rule | Decision | Reason or change | Enforced by |
|---|---|---|---|---|
| MOT-1 | Perceptual speed | Adopted | Standard practice; no project change | Check, scan |
| MOT-2 | No linear easing | Adopted | Standard practice; no project change | Check, scan |
| MOT-3 | Cheap, interruptible motion | Adopted | Standard practice; no project change | Scan, review |
| MOT-4 | Reduced motion | Adopted | Also Android remove-animations setting | Check, review |
| FRM-1 | Single-column forms | Adopted | Standard practice; no project change | Review |
| FRM-2 | Validate on leaving a field | Adopted | Offline input is never lost | Review, test |
| FRM-3 | Verb and noun labels | Adopted | Standard practice; no project change | Scan, review |
| FRM-4 | Complete async states | Adopted | Includes offline and sync states | Review |
| FRM-5 | Capped choices | Adapted | Four navigation items | Review |
| A11Y-1 | Not colour alone | Adopted | ADR-0010 | Review |
| A11Y-2 | Visible focus | Adopted | Standard practice; no project change | Check, review |

Semantic HTML, dialog focus, AA contrast and screen reader use also apply (ADR-0010).

## Added rules (each decided)
| ID | Rule | Decision | Reason or change | Enforced by |
|---|---|---|---|---|
| LAY-1 | Layer scale | Adopted | Standard practice; no project change | Check, review |
| ICN-1 | One icon set, no emoji | Adopted | Set not final | Scan, review |
| CNT-1 | Plain copy | Adopted | Standard practice; no project change | Scan, review |
| CNT-2 | Locale-aware, never cut | Adapted | Indian grouping and Western digits in both languages (ADR-0009) | Review, test |
| FBK-1 | Safe destruction | Adapted | Saved money entries cannot be deleted or undone; a reversal states amount, fund and reason before confirming | Review |
| FBK-2 | Readable toasts | Adopted | Standard practice; no project change | Review |
| LDG-1 | Calm loading | Adopted | Standard practice; no project change | Review |
| INT-1 | Nothing hover-only | Adopted | Standard practice; no project change | Review |
| INT-2 | Native behaviour intact | Adopted | One-time-code paste; Android Back | Scan, review |
| DAT-1 | Charts from tokens | Not applicable | No charts in the first release; no chart colours defined | Review |
| PRF-1 | Font budget | Adopted | Nastaliq size on public page unverified (ADR-0009) | Review |

## Scroll, pointer, zoom, pages
| ID | Rule | Decision | Reason or change | Enforced by |
|---|---|---|---|---|
| SCR-1 | Native scrolling | Adopted | Standard practice; no project change | Scan, review |
| SCR-2 | Contained nested scroll | Adopted | Standard practice; no project change | Review |
| SCR-3 | Clear of sticky headers | Adopted | Public page | Review |
| SCR-4 | No lost place or endless list | Adopted | Long ledger and household lists | Review, test |
| SCR-5 | CSS scroll-driven motion | Not applicable | No scroll-driven motion planned | Review |
| PTR-1 | Distinct pointer states | Adapted | Mostly touch; hover on web only | Review |
| PTR-2 | Hover intent | Not applicable | No hover menus | Review |
| PTR-3 | Instant touch | Adopted | Standard practice; no project change | Review |
| GES-1 | Every gesture has a button | Adopted | Standard practice; no project change | Review, test |
| ZOM-1 | Zoom to focal point | Adapted | Bill photo viewer only | Review, test |
| ZOM-2 | Zoom controls and bounds | Adapted | Bill photo viewer only | Review |
| ZOM-3 | No scroll trap | Not applicable | No embedded map or canvas | Review |
| ZOM-4 | Browser zoom stays on | Adopted | Standard practice; no project change | Scan |
| CVR-1 | Clear in five seconds | Not applicable | The public page shows reports; it sells nothing | Review |
| CVR-2 | Honest trust | Not applicable | Same; no claims or logos are invented anywhere | Review |
| CVR-3 | Minimal friction | Not applicable | No public sign-up | Review |
| PRF-2 | Core Web Vitals | Adopted | Public page on mobile networks | Test, review |

## Project rules (new, proposed)
| ID | Rule | Decision | Reason or change | Enforced by |
|---|---|---|---|---|
| HM-1 | Gold is a fill only; gold text, outlines and focus use `primary-pressed`; success is never a filled button; every status has an icon and a word | Proposed | Gold fails contrast as text; gold and amber warning are close in hue (ADR-0022) | Check (pairs), review |
| HM-2 | Every amount shows its fund; restricted funds are labelled in words | Proposed | Separate funds are the product | Review |
| HM-3 | The home screen shows no combined total across funds | Proposed | A total can suggest restricted money is spendable | Review |
| HM-4 | Samples and screenshots use made-up data | Proposed | The repository is public | Review |
