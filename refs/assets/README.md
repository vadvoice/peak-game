# Vendor kits (`refs/assets/`)

CC0/OFL source libraries, organized by **role**. Kit payloads are **gitignored** — keep them on disk for local work; restore from the URLs below when cloning a slim repo. Copy **selected** glTFs into `apps/game/` when needed; never wholesale-import.

Provenance: `docs/art/asset-manifest.json`  
Sourcing policy: `docs/art/asset-sourcing.md`  
Rebuild brick tiers (shipped / reserve / forbidden ground): `docs/art/asset-sourcing.md`

## Role map

| Role folder | Kit (local path) | Restore from |
| --- | --- | --- |
| `characters/` | `KayKit_Adventurers_2.0_FREE/` | https://kaylousberg.itch.io/kaykit-adventurers |
| `animations/` | `KayKit_Character_Animations_1.1/` | https://kaylousberg.itch.io/kaykit-animations |
| `environment/` | `KayKit_Medieval_Builder_Pack_1.0/` | https://opengameart.org/content/kaykit-medieval-builder-pack-10 |
| `environment/` | `KayKit_Medieval_Hexagon_Pack_1.0/` | https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0 |
| `environment/` | `Quaternius_Medieval_Village_MegaKit_glTF/` | https://github.com/J-Ponzo/gltf-medieval-village-megakit (upstream: Quaternius itch) |
| `environment/` | `Kenney_Castle_Kit/` | https://kenney.nl/assets/castle-kit |
| `nature/` | `Kenney_Nature_Kit/` | https://kenney.nl/assets/nature-kit |
| `props/` | `Quaternius_Fantasy_Props_MegaKit_Standard/` | https://quaternius.itch.io/fantasy-props-megakit — loot: `Exports/glTF/Chest_Wood.gltf` (ship as iron); prefer `Chest_Legendary` when present; weapons `Sword_Bronze` / `Axe_Bronze` |
| `audio/` | `rpg-audio/`, `impact-sounds/`, `interface-sounds/`, `voiceover-pack/`, `voiceover-fighter/`, `music-jingles/` | https://kenney.nl/assets/category:Audio — bake via `apps/game/scripts/bake-audio-from-refs.sh` |
| `characters/` | `Quaternius_Ultimate_Animated_Animals/` | https://quaternius.com/packs/ultimateanimatedanimals.html — shipped: `gltf/Deer.gltf`, `Stag.gltf`, `Fox.gltf`, `Wolf.gltf`, `Husky.gltf`, `ShibaInu.gltf`, `Cow.gltf`, `Horse.gltf`, `Alpaca.gltf`, `Donkey.gltf` (Idle/Walk/Eating/Gallop) |

Staging downloads: `_downloads/` (also gitignored).

## Restore

1. Download the kit from its URL.
2. Unpack into the matching role folder with the kit directory name above.
3. Remove any nested `.git` inside vendor trees before committing other work.
4. Prefer `Exports/glTF` (or equivalent) when copying into `apps/game/`.
