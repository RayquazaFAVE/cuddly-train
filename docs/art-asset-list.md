# Art asset list and migration plan

Almost everything in the game world is currently drawn in code with canvas
calls (`fillRect`, `arc`, `moveTo`/`lineTo`, gradients) in `js/game.js`. The
only premade graphics are the two title-screen images in `assets/`. This
document lists every asset that should eventually become artwork, and how to
switch each one from code-drawn to premade without breaking the game.

Base unit: one tile is `TS = 32` px. Collision radii stay in code
(`BALANCE.*Radius`), so art should be sized against those radii, not the other
way round.

## 1. Player

| Asset | Current code | Notes |
| --- | --- | --- |
| Player body, 4 facing directions, idle and walk frames | `drawPlayer` (~l.9032) | Head, face dots, body, feet, facing offset. |
| Empty-hands pose | `drawPlayer` | Shown when no tool is equipped. |
| Transform fists | `drawFistSwing` (~l.6138) | Alternate attack while transformed. |
| Pickaxe swing arc | `drawSwing` (~l.9167) | Brown/orange wedge. |

## 2. Enemies and creatures

Each enemy has its own draw function, and each also has variants that share
it. The variant list is taken from the `make*` functions and the matchup table.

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
| Magma Beast | Magma Beast body and aura | `drawMagmaBeastBody` (~l.6106), `drawBeastAura` (~l.6095) |
| Axolotl (trader creature) | Axolotl | Drawn with the trade station. |

Projectiles and hazards that need art too:

- Bone projectile: `drawBoneProjectiles` (~l.8438)
- Dynamite (thrown by Prospectors): `drawDynamites` (~l.9355)
- Magma telegraphs and attack effects: `drawMagmaTelegraph` (~l.5730), `drawMagmaFx` (~l.5784), `drawWardenEffects` (~l.8254)

## 3. Weapons and tools

Held weapons are drawn in `drawPlayer` and differ by class and material.

| Asset | Count | Current code |
| --- | --- | --- |
| Slashing blade, per material (Stone, Copper, Iron, Silver, Titanium, Bone dagger, Vulcanite) | 7 | `drawPlayer` sword branch: a coloured line with a crossguard. |
| Smashing hammer, per material | 6 (Bone Mace included) | `drawPlayer` smashing branch: a shaft and a coloured box head. |
| Piercing spear, per material | 6 (Bone Stiletto included) | `drawPlayer` piercing branch: a shaft and a point. |
| Pickaxe, per material (Stone, Copper, Iron, Silver, Titanium, Obsidian, Vulcanite) | 7 | `drawPlayer` pickaxe branch. |
| Swing effects: smashing area, piercing thrust, slashing arc | 3 | `drawSmashOrThrust` (~l.9148), `drawSwing` (~l.9167). These can stay as code effects or become short animations. |

The weapon materials and names are in `TOOL_MATERIALS` (~l.173). The class
table is `WEAPON_CLASSES` (~l.195).

## 4. Ore, rock and terrain

| Asset | Count | Current code |
| --- | --- | --- |
| Ore and rock tiles (Stone, Coal, Copper, Iron, Gold, Silver, Bauxite, Cobalt, Quartz, Iridium, Titanium, Mercury, Ruby, Sapphire, Darkstone, Black Amethyst, Amethyst, Mossy Stone, Diamond, Basalt, Obsidian, Bone, Nickel) | about 23 | `drawRock` (~l.7564) draws a shaded body and cracks; the colour comes from `TILES[t].base`. |
| Floor, with variants | 2-3 | `drawFloor` (~l.7445) |
| Wet floor | 1 | `drawWetFloor` (~l.7495) |
| Wall | 1-2 | `drawWall` (~l.7550) |
| Stalagmite | 1-2 | `drawStalagmite` (~l.7508) |
| Magma pool | 1 (animated) | `drawMagmaPool` (~l.7434) |
| Stairs down, stairs up | 2 | `drawStairs` (~l.7781) |
| Elevator | 1 | `drawElevators` (~l.7807) |
| Vault door | 1 | `drawVaultDoor` (~l.7401) |
| Decor | several | `drawDecor` (~l.8011) |

Tiles are picked by a per-tile hash, so variants will avoid visible repetition.

## 5. Pickups, ores and coins

| Asset | Count | Current code |
| --- | --- | --- |
| Ground and flying pickups, one per item | about 46 item definitions | `drawPickups` (~l.9471) draws a coloured shape using `ITEMS[item].color`. |
| Coins: Copper, Silver, Gold, Aluminum | 4 | Same function, `isCoin` items. |
| Ingots: Liquid Iron, Aluminum | 2 | `isIngot` items. |
| Polished gems | 7 | `isPolished` items. |
| Creature: Axolotl | 1 | `isCreature` item. |

## 6. Stations and UI icons

| Asset | Count | Current code |
| --- | --- | --- |
| Crafting and trade stations (Forge, trader, and others) | several | `drawStations` (~l.7840) |
| Golem shrine | 1 | `drawGolemShrine` (~l.8171) |
| Warden pedestal | 1 | `drawWardenPedestal` (~l.8193) |
| Inventory slot tool icons (pickaxe glyph, and sword icons per class) | 3 classes + pickaxe | `toolIconMarkup` and `paintSlot` (~l.2334). Sword icons are SVG strings. |
| Inventory gem marks (a tinted dot per item) | all items | `.gem` element, coloured with `--gem` in `paintSlot`. |
| Crosshair | 1 | `drawReticle` (~l.9551) |
| Home title logo and screenshot | 2 | **Already premade**: `assets/logo.png`, `assets/screenshot.png`. |

## 7. Effects that can stay in code

These are feedback effects, not art. They can stay procedural unless the
artist wants animated versions:

- Particles (`drawParticles`), floating damage text (`drawFloaters`)
- Darkness, glow and light (`drawDarkness`, `drawGlow`), vignette (`drawVignette`)
- Poison overlay (`drawPoisonEffects`), melter bursts (`drawMelterBursts`)

## How to move from code to premade art

### Recommended approach: one sprite atlas, with code fallback

1. **Use a sprite atlas.** The artist delivers one or more PNG sheets, and a
   JSON file maps each name to a rectangle and a pivot:

   ```json
   { "slime_walk_0": { "x": 0, "y": 0, "w": 32, "h": 32, "pivotX": 16, "pivotY": 28 } }
   ```

   One image load is cheaper than dozens, and a single file is easier to
   version than many.

2. **Add a small loader and a draw helper** in `js/game.js`, next to the
   canvas setup. It should:
   - load the atlas and its JSON once,
   - expose `drawSprite(name, x, y, options)` that returns `false` when the
     atlas is not loaded yet,
   - guard against a missing `Image` constructor, because the test harness
     runs game code in a stripped-down environment.

3. **Replace one draw function at a time, with the fallback kept.** For
   example:

   ```js
   function drawSlime(s, ox, oy) {
     if (drawSprite(slimeFrame(s), s.x + ox, s.y + oy, { pivot: 'feet', flip: s.face < 0 })) return;
     // ...existing shape-drawing code stays here until the art ships...
   }
   ```

   This is the same pattern as the title-screen artwork, which shows a
   placeholder until the image file exists. The game stays playable while art
   arrives, and each asset can be swapped on its own.

4. **Keep the game logic in code.** Hit flashes, health bars, shadows and
   hitboxes stay in code. For hit flashes, draw the sprite and then fill the
   same shape with white using `globalCompositeOperation = 'source-atop'`, so
   no extra frame is needed.

5. **Set scaling for pixel art.** Use `ctx.imageSmoothingEnabled = false` for
   sprites, and draw at an integer scale of the 32 px tile (for example 1x or
   2x) so the pixels stay sharp.

6. **Animation.** Name the frames `<asset>_<state>_<n>` (for example
   `slime_walk_0`…`slime_walk_3`), and pick the frame from `state.time` and
   the entity's state.

### Inventory icons

- Replace the SVG and glyph markup in `toolIconMarkup` (~l.2334) with an
  `<img>` or a CSS `background-image` taken from the icon sheet. The
  `.slot-tool-icon` CSS already sizes and centres its child.
- Decide whether the `.gem` tint stays. Full-colour art does not need it.

### Held weapons

- Give each material and class one sprite with its pivot at the handle. Then
  `drawPlayer` can replace its three weapon branches with a single
  `drawSprite` call that uses `player.aim`. The sprite is rotated with the
  same angle the code uses now.

### Tiles

- Store each ore as a set of 2-3 variants in the atlas. `drawRock` (or its
  replacement) picks one using the existing per-tile hash.
- Walls and floors can use autotile sheets later, if the artist wants edges
  that blend.

## Suggested order

1. Add the atlas loader and fallback helper. No visible change.
2. Player and the slime family, to prove the pipeline.
3. Held weapons and inventory icons, since they are small and visible.
4. Ore tiles and pickups.
5. Other enemies, one family per pass.
6. Stations, shrines, doors and decor.

## Notes for the artist

- The game works on a 32 px tile grid. Give sizes in multiples of 32 px, or
  tell us the scale you want.
- PNG with transparency. Keep a consistent palette across the set.
- Deliver the atlas and its JSON together, and keep names exactly as listed
  above.
