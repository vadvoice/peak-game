# UI kit adoption

Goal: every game surface (strip, lab, title shell, HUD, toasts, help, devtools, co-op panel) reads as one interface, in the style of the OWL Studio UI-KIT reference.

- **Reference:** [refs/inspiration/art/ui_kit.png](../../refs/inspiration/art/ui_kit.png). Inspiration only. Per [ADR-002](../decisions/ADR-002-play-feel-reference.md), reference images are never runtime assets and are never cropped into `apps/game/`.
- **Method:** the runtime look is rebuilt as CSS (gradients, borders, box-shadows) and, where a shape is too complex, as original SVG. No pixels from the reference ship.
- **Tokens:** every colour and surface lives in the `:root` block at the top of [apps/game/src/styles/main.css](../../apps/game/src/styles/main.css). Components use `var(--ui-*)`. Do not add new raw hex values to component rules.

## 1. Palette (sampled from the reference, approximate)

Sampled by quantising the 1138×1600 reference, so values are close, not exact. Tune by eye in-game, then update the token, never the component.

| Token role | Approx. hex | Where it appears in the kit |
| --- | --- | --- |
| Ink background | `#22222a` / `#2b2931` | Page background, plate interiors |
| Slate panel | `#35333b` | Lightest dark panel tone |
| Bronze plate | `#53403e` | Framed plates, ring buttons |
| Deep brown well | `#332826` | Inset slots, bar tracks |
| Parchment | `#fbe3bf` / `#f9deb8` | Scroll and parchment panels |
| Parchment shade | `#e3c597` | Parchment edges, dividers |
| Gold | `#e7be6f` / `#e5b47a` | Trim, title type, active highlights |
| Ribbon purple | `#4b456b` | Primary ribbon banner |
| Ribbon green | `#3e4945` | Secondary ribbon banner |
| Water blue | `#296cb0` | Blue progress bar, mana-style meters |

Text rules: primary text on dark is parchment (`--ui-text`). Gold is for emphasis and active states, not body copy. Blood red stays for HP damage fill only.

## 2. Component inventory and where each lands

| Kit component | Game surface | Status |
| --- | --- | --- |
| Gold-trimmed framed plate | Action bar tray, interact prompt, objective HUD | Token pass planned |
| Ring / medallion button | Action slots (`.action-slot`) | Token pass planned |
| Ribbon banner (purple / green) | Order toast (purple), death title (purple), help toast (green) | Built in CSS as clipped swallow-tails, with an original diamond-and-rule ornament (`--ui-ornament`, inline SVG) |
| Parchment scroll panel | `.ui-parchment` class; death hint card | Built in CSS; applied to the death hint only |
| Gold progress bar | HP fill and title progress (gold) | Done |
| Blue progress bar | Revenge meter | Text colours on tokens; bar still red |
| Gold line-art icons | Action slot icons (`ui/icons.ts`) | Existing set; check style match |
| Title wordmark | `.title-brand` (Monomakh) | Keep |

## 3. Typography

- Primary: Arsenal SC (Regular, Bold). Default for every new string.
- Accent: Monomakh. Titles and short flavour lines only.
- Gap: the reference headings look like a carved display serif with a gold gradient fill. See the findings in section 5.

## 4. Gaps and how they are closed

| Gap | Reason | Closure |
| --- | --- | --- |
| Ribbon banner shape | Kit ribbon is an illustration, not a reusable frame | Built as clipped CSS swallow-tail; gold trim is a 2px inset stripe, not the kit's filigree |
| Parchment panel | Needs paper grain and torn-edge read | CSS gradient only; no grain or torn edge yet |
| Medallion bezel | Multi-ring gold bezel | CSS `border` stack and `box-shadow` rings |
| Corner notches on plates | Small gold chevrons | Not built; plates use a gold border instead |
| Display heading face | Kit title is a carved serif | Open: see section 5 |
| Ornate frame assets | Kit art not shippable | Open: see section 5 |

## 5. Research findings

(Results recorded below; the ribbon and parchment components in section 2 are built as CSS, see `main.css`.)

**Display font (done):** keep Monomakh for headings and Arsenal SC for body. No new font is shipped yet. Forum (OFL-1.1, Cyrillic subset declared) is the only candidate with a Roman-proportioned look; it is optional and only worth adding if Monomakh titles read too thin next to the kit's gold type. Its Cyrillic coverage is taken from the Fontsource subset ranges, not a glyph check, and has not been visually verified. Source: https://fontsource.org/fonts/forum. Cinzel was rejected (Latin only).

**Ornate frames (decided):** no pack is shipped. The OWL Studio UI-KIT has no verifiable store listing or licence, so it stays out. No free pack checked covers ribbons, gold bezels, bars and parchment together. Kenney Fantasy UI Borders (CC0, https://kenney-assets.itch.io/fantasy-ui-borders) and Golden UI (CC0 per listing, unverified, https://opengameart.org/content/golden-ui) are the fallback for a frame base if the CSS/SVG originals fall short. Any pack used later needs an asset-manifest row and its licence text beside it.

**Open question for the owner:** the exact store URL or creator name for the OWL Studio UI-KIT, if it was bought, so its licence can be checked.

## 6. Update requirements

When you change the UI:

1. **Colours:** change the `--ui-*` token in `main.css`, never a raw hex in a component rule. Add a new token only if no existing one fits.
2. **Fonts:** new files go under `apps/game/public/fonts/` and get a row in [docs/art/asset-manifest.json](asset-manifest.json) with the OFL text beside them.
3. **Shipped art:** every new SVG or texture under `apps/game/` needs an asset-manifest row (AGENTS rule 2). Hand-built CSS/SVG still needs a row if it is a bitmap.
4. **Surfaces:** a new panel uses the shared plate or parchment class. Do not hand-roll a new border.
5. **Reduced motion:** any new animation respects `prefers-reduced-motion`.
6. **Status:** when a surface reaches the kit look, update its row in the AGENTS "Current state" table and log it in [phase-log](../log/phase-log.md). Playtest status stays "pending" until a host machine confirms it.
7. **Reference change:** if `refs/inspiration/art/ui_kit.png` is replaced, re-sample section 1 and update the table.

## 7. Checklist before merging a UI change

- [ ] Only `var(--ui-*)` colours in the changed rules
- [ ] Arsenal SC for new body text
- [ ] Keyboard focus visible on every control (gold ring)
- [ ] Contrast of parchment text on dark plates is readable at 13px
- [ ] Checked at 375px width and at 1920px width
- [ ] Reduced-motion path present for any animation
- [ ] Asset-manifest row added for any new shipped file

## 8. Design tokens (system)

All values live in the `:root` block of `apps/game/src/styles/main.css`. Docs name the tokens; they do not copy values.

- **Primary (key colours, golden hour):** `--ui-primary`, `--ui-primary-deep`, `--ui-gold`, `--ui-gold-soft`. Kept from the existing game. Used for trim, titles and emphasis.
- **Secondary:** `--ui-secondary` (ribbon purple), `--ui-secondary-green`, `--ui-bronze`, `--ui-well`, `--ui-slate`, `--ui-ink`.
- **Accent (active, hover, selected, command highlight):** `--ui-accent`, `--ui-accent-glow`. Only for the active state. Do not use it for decoration.
- **Status:** `--ui-ember` (damage and warnings), `--ui-blood`, `--ui-water`.
- **Text:** `--ui-text`, `--ui-text-dim`; surfaces `--ui-parchment`, `--ui-parchment-shade`.
- **Indents (spacing):** `--space-1` to `--space-6`, one 4px-based scale. New rules use these, not raw px.
- **Radii:** `--radius-sm`, `--radius-md`, `--radius-pill` (bars and tags use pill).
- **Measurement:** `--size-bar-lg` (HP, revenge), `--size-bar-md` (title progress), `--size-slot` and `--size-slot-sm` (action medallion), `--size-stroke` (gold trim).
- **Type:** `--font-sm`, `--font-md`, `--font-lg`.
- **Ribbon:** one recipe for the order toast, death title and help toast. Its tone is set by `--ribbon-top` and `--ribbon-bottom`; the help toast overrides them to green.

Rules:
1. Add a token before adding a literal value to a component.
2. Active states use `--ui-accent`. A gold key colour is not an active state.
3. Bars are pill-shaped and sized from the measurement tokens.
4. Do not change the key colours without a design decision logged in the phase log.

Remaining raw values (deliberate, by type): `em` letter-spacing and min-widths that must scale with their element's font; `clamp()` title sizes in the help toast (shrinking to a token would make the title small); `min(560px, 92vw)` for the devtools dialog; `blur(0.4px)` on ember sprites; the 640px media query breakpoint. Everything else in the `:root`-consuming rules uses a token.
