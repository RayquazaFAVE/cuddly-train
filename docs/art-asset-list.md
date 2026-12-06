# Art asset list and migration plan

The game is drawn in code with canvas calls (`fillRect`, `arc`, `moveTo`/`lineTo`,
gradients) in `js/game.js`. The only premade graphics today are the two
title-screen images in `assets/`.

This brief lists what the artist will draw, and how each asset moves from code
to a premade texture without breaking the game.

**Decided scope:**

- Particles, UI, lighting and the vignette stay procedural.
- Artwork covers: the player, enemies and creatures, weapons, terrain and ores,
  and item textures (drops and inventory icons).

Base unit: one tile is `TS = 32` px. Collision radii stay in code
(`BALANCE.*Radius`), so art is sized against those radii.

## 1. Player

| Asset | Current code | Notes |
| --- | --- | --- |
| Player body, 4 facing directions, idle and walk frames | `drawPlayer` (~l.9032) | Head, face dots, body, feet, facing offset. |
| Empty-hands pose | `drawPlayer` | Shown when no tool is equipped. |
| Transform fists | `drawFistSwing` (~l.6138) | Alternate attack while transformed. |

## 2. Enemies and creatures

| Family | Variants | Draw function |
| --- | --- | --- |
| Slime | Slime, Large Slime, Tiny Slime, Purple Slime (and minis), Tropical Slime (and minis) | `drawSlimes` (~l.8453) |
| Drill Mole | Drill Mole | `drawMoles` (~l.8840) |
| Prospector | Prospector, Skeleton Prospector, Charred Skeleton Prospector | `drawProspectors` (~l.8946) |
| Golem | Golem, Mercury Golem, Ancient Golem, Magma Golem, shrine guardian | `drawGolems` (~l.8611) |
| Spider | Spider, Venom Spider, Crabock, Cinder Scorpion | `drawSpiders` (~l.8742), `drawCrabock` (~l.8806) |
| Ghost | Ghost | `drawGhosts` (~l.8300) |
| Grave Digger | Grave Digger | `drawGraveDiggers` (~l.8339) |
| Skeleton | Skeleton, Infected Skeleton | `drawInfectedSkeletons` (~l.8383) |
| Magma Serpent | Magma Serpent | `drawSerpents` (~l.8568) |
| Warden | Warden of Darkness, Warden of Magma | `drawWarden` (~l.8221), `drawMagmaWarden` (~l.5702) |
| Magma Beast | Magma Beast body | `drawMagmaBeastBody` (~l.6106) |
| Axolotl (trader creature) | Axolotl | Drawn with the trade station. |

Projectiles that need art:

- Bone projectile: `drawBoneProjectiles` (~l.8438)
- Dynamite (thrown by Prospectors): `drawDynamites` (~l.9355)

Telegraphs and attack effects (`drawMagmaTelegraph`, `drawMagmaFx`,
`drawWardenEffects`, `drawBeastAura`) can stay procedural, like other effects.

## 3. Weapons and tools

Held weapons are drawn in `drawPlayer`. The sprite is picked by class and material.

| Asset | Count | Current code |
| --- | --- | --- |
| Slashing blade, per material | 7 (Stone, Copper, Iron, Silver, Titanium, Bone dagger, Vulcanite) | `drawPlayer` sword branch |
| Smashing hammer, per material | 6 (Bone Mace included) | `drawPlayer` smashing branch |
| Piercing spear, per material | 6 (Bone Stiletto included) | `drawPlayer` piercing branch |
| Pickaxe, per material | 7 (Stone, Copper, Iron, Silver, Titanium, Obsidian, Vulcanite) | `drawPlayer` pickaxe branch |

The swing effects (`drawSmashOrThrust`, `drawSwing`) are feedback effects, so
they stay procedural.

Materials and names: `TOOL_MATERIALS` (~l.173). Weapon classes: `WEAPON_CLASSES` (~l.195).

## 4. Ores and terrain

Ores are built from two parts.

**Base stone texture.** One grey stone texture is the body of every ore block.
Each ore tints it with its own colour, from `TILES[t].base`. Rock shading
(`drawRock`, ~l.7564) stays in code.

**Ore item texture.** Each ore's item texture (section 5) is also the texture
that spawns randomly inside that ore's block, placed with the per-tile hash
as the ore shapes are now. So one texture per ore covers the block, the drop,
and the inventory icon.

| Asset | Count | Current code |
| --- | --- | --- |
| Base stone texture (tinted per ore) | 1 (plus 1–2 variants, to avoid repetition) | `drawRock` (~l.7564) |
| Floor, with variants | 2–3 | `drawFloor` (~l.7445) |
| Wet floor | 1 | `drawWetFloor` (~l.7495) |
| Wall | 1–2 | `drawWall` (~l.7550) |
| Stalagmite | 1–2 | `drawStalagmite` (~l.7508) |
| Magma pool | 1 (animated) | `drawMagmaPool` (~l.7434) |
| Stairs down, stairs up | 2 | `drawStairs` (~l.7781) |
| Elevator | 1 | `drawElevators` (~l.7807) |
| Vault door | 1 | `drawVaultDoor` (~l.7401) |
| Decor | several | `drawDecor` (~l.8011) |

Ore item textures are listed in section 5. Tiles are picked by the per-tile
hash, so variants do not repeat visibly.

## 5. Item textures

**Each item gets one texture.** That texture is used in three places:

1. the **inventory icon** for the item,
2. the **drop icon** on the ground and in flight, and
3. for ores, the **spawn texture** placed inside the ore block (section 4).

| Asset | Count | Current code |
| --- | --- | --- |
| Item textures (one per item, including ores) | about 46 item definitions | `drawPickups` (~l.9471) draws a coloured shape from `ITEMS[item].color`. The inventory uses `paintSlot` (~l.2334). |

Ore textures are included in this count. Ores appear in the inventory and as
drops, and they spawn inside their blocks.

Tools are not in this group. Their textures are the weapon and pickaxe sprites
in section 3.

## 6. Stations and UI icons

| Asset | Count | Current code |
| --- | --- | --- |
| Crafting and trade stations (Forge, trader, and others) | several | `drawStations` (~l.7840) |
| Golem shrine | 1 | `drawGolemShrine` (~l.8171) |
| Warden pedestal | 1 | `drawWardenPedestal` (~l.8193) |
| Inventory icon, per item | one per item (the item texture, section 5) | `paintSlot` (~l.2334) |
| Inventory tool icons (pickaxe and per-class sword) | 3 classes + pickaxe | `toolIconMarkup` (~l.2334) |
| Home title logo and screenshot | 2 | **Already premade**: `assets/logo.png`, `assets/screenshot.png` |

The inventory `.gem` colour dot is replaced by the item's texture once textures are in place.

## 7. Stays procedural

Not part of the art pass:

- Particles (`drawParticles`), floating damage text (`drawFloaters`)
- Darkness, glow and light (`drawDarkness`, `drawGlow`), vignette (`drawVignette`)
- Poison overlay (`drawPoisonEffects`), melter bursts (`drawMelterBursts`)
- UI panels, the crosshair (`drawReticle`), and swing effects (`drawSwing`, `drawSmashOrThrust`)

## How to move from code to premade art

### One sprite atlas, with code fallback

1. **One atlas.** The artist delivers PNG sheets and a JSON file that maps each
   name to a rectangle and a pivot:

   ```json
   { "slime_walk_0": { "x": 0, "y": 0, "w": 32, "h": 32, "pivotX": 16, "pivotY": 28 } }
   ```

2. **Loader and helper** in `js/game.js`. It loads the atlas once, and exposes
   `drawSprite(name, x, y, options)`, which returns `false` if the atlas is not
   ready. It must also tolerate a missing `Image` constructor, because the test
   harness runs game code in a stripped-down environment.

3. **Replace one draw function at a time, keeping the fallback.**

   ```js
   function drawSlime(s, ox, oy) {
     if (drawSprite(slimeFrame(s), s.x + ox, s.y + oy, { pivot: 'feet', flip: s.face < 0 })) return;
     // ...existing shape-drawing code stays until the art ships...
   }
   ```

   This matches how the title screen shows a placeholder until its image exists.
   The game stays playable while art arrives, and each asset can ship on its own.

4. **Game logic stays in code.** Hitboxes, health bars, shadows and hit flashes
   stay in code. For a hit flash, draw the sprite, then fill the same shape with
   white using `globalCompositeOperation = 'source-atop'`.

5. **Pixel-art scaling.** Use `ctx.imageSmoothingEnabled = false`, and draw at an
   integer multiple of the 32 px tile.

6. **Animation.** Name frames `<asset>_<state>_<n>`, for example
   `slime_walk_0`…`slime_walk_3`. Pick the frame from `state.time` and the entity's state.

### Ores and items

- Load the base stone texture once. For each ore, draw it, then tint it with the
  ore's `TILES[t].base` colour (for example a `source-atop` fill at partial alpha).
- Draw the ore's item texture inside its block, at a position from the tile
  hash, as the ore shapes are placed now.
- In `drawPickups`, draw the item's texture instead of the coloured shape.
- In `paintSlot`, draw the same texture as the inventory icon. Replace the `.gem`
  dot and the SVG markup with an `<img>` or CSS `background-image` from the atlas.
  The `.slot-tool-icon` CSS already sizes and centres its child.

### Weapons

- Give each material and class one sprite with its pivot at the handle.
  `drawPlayer` replaces its three weapon branches with one `drawSprite` call,
  rotated by `player.aim`, as it is now.

## Suggested order

1. Atlas loader and fallback helper. No visible change.
2. Stone base texture, tinting, and a few ore item textures (this tests the ore
   pipeline, with the same texture for block, drop and icon).
3. Player and the slime family.
4. Held weapons and tool icons.
5. Remaining ores and item textures.
6. Other enemies, one family per pass.
7. Stations, shrines, doors and decor.

## Notes for the artist

- The game uses a 32 px tile grid. Give sizes as multiples of 32 px, or state the scale.
- Use PNG with transparency, and keep one palette across the set.
- The stone base texture should be neutral grey, so the per-ore tint reads
  correctly.
- Each item needs exactly one texture. It must read well at inventory size
  and at drop size, since both use it.
- Deliver each atlas with its JSON, and keep the names exactly as listed.
