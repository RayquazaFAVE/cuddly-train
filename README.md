# Mining Simulator ⛏️

A top-down dungeon mining game. Start safe in **Home Base**, explore **Cave Entrance**,
then descend through **Dreadful Tunnels**, **Auag Cavern**, **Stalag Cavern**,
**Alumina Cave**, **Luscious Cave**, **Spiral Cavern**, **Haunted Descent** and
**Pitch-Black Depths**, **Warden’s Core**, **Amethyst Cavern**, **Ancient Temple**,
**Ancient Mine**, **Steaming Stones** and **Journey to the Core**.

No dependencies, no build step. Open `index.html` and play, or serve the folder:

```bash
python3 serve.py          # http://localhost:8000
```

`serve.py` sends `Cache-Control: no-store` on purpose. Plain `python3 -m http.server`
sends no cache headers, so browsers happily cache `js/game.js` and you end up running
yesterday's script against today's HTML — which looks exactly like a dead start button.
If you ever do see the page without a working start button, it is almost always a cached
copy: hard-reload with `Ctrl+Shift+R` (`Cmd+Shift+R` on macOS).

## Deploy to Render

Use a **Static Site**, connected to this GitHub repository. No server or build tools are
needed. In Render's build settings:

- **Branch:** select the branch containing the version you want to publish.
- **Root Directory:** leave empty (the repository root).
- **Build Command:** leave empty; if Render requires a command, use `true`.
- **Publish Directory:** `.`

Save the settings and deploy the latest commit. With auto-deploy enabled, future pushes to
that branch are deployed automatically. If the site looks old, check the branch and commit
shown in Render's deploy log, wait for the deploy to go live, then hard-refresh the page.
`serve.py` is only for local previews and is not needed for a Render Static Site.

## Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` (or arrows) | Move |
| `Q` | Select your equipped **pickaxe** |
| `E` | Select your equipped **sword** |
| Left click / `Space` | Swing the equipped tool toward the cursor |
| `Shift` / inventory button | Open the inventory to rearrange, equip or discard items |
| `−` / page button | Switch between the two ten-slot inventory bars |
| Touch | Drag the **MOVE** stick to move; tap the field to aim and swing, and tap the tool belt to change tools |
| `F`, or click / tap a nearby elevator, pedestal or shrine | Use the elevator, awaken the Warden or summon the shrine guardian |
| `X` or tap **VOID POWER** | Activate the Core of Darkness after defeating the Warden |
| Left click a station | Open the Melter, Storage Chest, Forge, Coin Press, Coin Trader or Gem Polisher (in Home Base) |
| `Esc` / pause button (top-right) | Pause, save or load · `M` mute |

## Saving and loading

Saving is **manual**. Pause with `Esc` or the top-right pause button, then choose:

- **Save and Exit** stores the run on your account (signed in with a server account) and
  returns to the title screen. Choose **Continue saved game** there to pick it up on any
  device you sign into. Each account has one cloud save slot; saving again replaces it. A
  browser-only account saves to this browser instead. Signed out, the button asks you to
  sign in first and the run stays paused.
- **Download save file** creates `mining-simulator-save.json` as a portable backup. Keep
  the file somewhere safe or move it to another device.
- **Load save file** on the title or pause screen restores a downloaded backup. Loading
  while a run is paused asks for confirmation before replacing unsaved progress. The
  imported file is not saved anywhere until you choose **Save and Exit**.

A loaded game starts paused. The save includes inventory, individual tools and durability,
health, storage, Melter contents, trades, elevator power, visited floors, uncovered exits,
cave layouts and mining damage, ground loot, Prospectors, enemies and projectiles. Natural
healing, active encounters, the Core, shrine cooldowns and poison timers are saved too.
Leaving and returning still resets ordinary terrain and stalagmites, **except that an
uncovered downward staircase stays open**. An unfinished Warden fight resets when you
leave the arena or die.

Version 1 through 13 saves still load. Version 1–9 tools become equipped crafted tools with
full durability, retaining existing enhancements; later tools retain their individual
wear. Old Copper and Iron Ingots become Liquid Copper and Liquid Iron one for one.
Previously visited destinations keep their stairs open; other cavern exits gain covers
where doing so would not trap a saved character, enemy or pickup. The old Home Base rock
is removed and its staircase is opened without changing saved items or loot. Covered exits
in older caves gain the surrounding terrain when safe; otherwise their saved layout is left
intact. In an older Ancient Mine, the new exit retains its existing ore and mining damage;
if that spot was already mined, it opens without moving any player or loot standing there.
Injured Prospectors in old saves remember that they were provoked.
Earlier balance and area migrations still preserve enemy health percentages, ground loot
and progress, including those for the expanded Home Base and the redesigned Ancient Mine.

Browser saves stay on this device and are tied to the browser and site address; clearing
site data, private browsing, or switching browsers can remove or hide them. Browser storage
can also be blocked or full. Download a save file for a backup, especially before clearing
browser data or moving devices. No save is sent to a server.

## Accounts

The title screen has an **account button** in its top-right corner. It opens a sign-in
sheet with **Sign in** and **Create account** tabs; once signed in, the button shows your
avatar and username and opens your **profile**, where you can rename yourself, manage save
files, sign out or delete the account. Creation asks for a username, a password (8+
characters) and a confirmation — no email address at any point.

The game runs in one of two account modes, chosen by `js/cloud-config.js`:

### Local mode (default)

With `window.MINING_CLOUD = { url: '' }`, accounts live only in this browser:
`cuddly-train.accounts.v1` holds the records, `cuddly-train.session.v1` remembers the
signed-in account, and passwords are salted PBKDF2-HMAC-SHA256 hashes (5,000 iterations).
Nothing leaves the device, accounts do not follow the player to another browser, and
clearing site data removes them. Forgotten passwords can only be resolved by deleting the
account (which needs the password) or creating a new one.

### Server mode (real, cross-device accounts)

Put a deployed Worker URL in `js/cloud-config.js` and the game switches over:

- Sign-up and sign-in are checked **on the server**, against a Cloudflare D1 database.
- Sessions are 32-byte tokens; the database stores only their SHA-256 hashes. Signing in on
  another device works with the same username and password.
- The server hashes passwords with PBKDF2-HMAC-SHA256 at 100,000 iterations and applies
  per-account lockout (8 failures, 5 minutes) and per-network rate limits.
- Errors never reveal whether a username exists, request bodies are capped, and responses
  are never cached.
- The browser keeps only the session token (`cuddly-train.cloud-session.v1`). A cached
  profile is shown when the server cannot be reached, and signing out clears it.

The full setup — ten minutes, entirely in a browser, on Cloudflare's free plan — is in
[`server/README.md`](server/README.md). The game keeps working while the server is
unreachable: it falls back to the cached session, and everything else (playing, saving,
loading) is unaffected.

**Not built yet:** password recovery (there is no email on file, so the next step is a
recovery code shown once at sign-up) and cloud saves — the profile still lists the browser
save, not one stored on the server.

The profile's **Save files** section lists the browser save with its area, save time and
playtime, and offers **Continue** (loads it exactly like the title screen), **Download**
(a portable JSON copy) and **Delete** (two clicks to confirm).

## How a run works

You begin in a lantern-lit Home Base with no tools and **six Stone in Storage**. Take the
Stone from the chest, use the Forge to craft a Stone Pickaxe and Stone Club, and equip
them from the inventory. Home Base's staircase is already open: step onto it to enter
Cave Entrance. Continue downward through the other floors; each has stairs back up.

Outside Home Base, each downward exit remains at its original location, hidden in the
surrounding rock or wall. Mine its covering rock to reveal the stairs. Once you uncover it, **it stays open**
on return, after death and in saves. Other tiles and stalagmites reset when you re-enter an
area: mined ore returns and cracks disappear.
Uncollected drops and Prospector hauls stay safe. On arrival, the stage title briefly appears
at the top of the screen, then shrinks into a small area bubble.

### Elevator

An elevator stands next to Home Base's staircase and beside each floor's up staircase.
After reaching **Stage 7 · Spiral Cavern**, approach its elevator or return to Home Base,
then click or tap the elevator (or press **F**) to reactivate the network. You can travel
between Home Base and previously visited Stage 1–14 floors; unvisited destinations stay
locked. You arrive at the destination's elevator.

Elevator travel follows the usual area-reset and loot rules. Reactivation and visited floors
survive death and are included in saves; a new run starts with the elevators offline again.

### Stage 1 · Cave Entrance

The cave layout is preset — seven rooms joined by corridors — but the rock seeded into its
walls is randomised on every run, so no two digs are the same. Three things live in the
rock:

| Rock | Pickaxe hits (Stone) | Yields |
| --- | --- | --- |
| Stone | 1 | Stone ×1–2 |
| Coal | 1 | Coal ×1 |
| Copper | 2 | Copper ×1 |

Copper becomes more common the further you get from the entrance, so pushing away from the
stairs pays better. A half-mined vein stays cracked while you're in the area, but leaving
and returning restores it.

### Stage 2 · Dreadful Tunnels

Descend from the far room of Cave Entrance to a network of **long, straight tunnels** with
a few larger openings. It contains Stone, Coal, Copper and the new **Iron** ore. The
layout is fixed, while ore is re-seeded on each new run. Slimes still live here, and the
new Drill Moles can reach you through solid rock.

| Rock | Stone pickaxe | Copper pickaxe | Iron/Silver pickaxe | Yields |
| --- | --- | --- | --- | --- |
| Stone | 1 hit | 1 hit | 1 hit | Stone ×1–2 |
| Coal | 1 hit | 1 hit | 1 hit | Coal ×1 |
| Copper | 2 hits | 1 hit | 1 hit | Copper ×1 |
| Iron | 5 hits | 3 hits | 2 hits | Iron ×1 |

The arrival subtitle is “Moles have carved these tunnels”.

### Stage 3 · Auag Cavern

The rounded chambers of Auag Cavern contain **Stone, Gold and Silver**. Its arrival subtitle
is “The abundant riches have attracted the greedy”. The layout is fixed and the ore is
randomised for each new run. Gold and Silver currently have the same mining requirements as
Iron: **5 / 3 / 2 hits** with a Stone / Copper / Iron/Silver pickaxe. Each ore block yields one piece.
They can be kept in the Home Base Storage Chest or pressed into coins.

### Stage 4 · Stalag Cavern

The subtitle is “The calcium grows into spikes here”. The cavern's rock contains **Stone,
Iron and Gold**. Pale **Stalagmites** grow on open ground, some beside walls and others
freestanding; they never generate inside walls or ore. Mine a stalagmite to get **1 Calcite**.
It takes **2 hits with a Stone pickaxe** or **1 hit with Copper or Iron/Silver**. Like other terrain,
stalagmites grow back when you leave the area and return. Store Calcite in the Home Base
chest. Prospectors, Large Slimes and Spiders inhabit this stage.

### Stage 5 · Alumina Cave

Beyond Stalag Cavern lies **Alumina Cave**, with broad galleries containing **Stone, Iron
and Bauxite**. Bauxite yields one piece and takes **5 / 3 / 2 hits** with a Stone / Copper / Iron/Silver
pickaxe. Melt one Bauxite with one Coal at Home Base to produce **Aluminum**. Large Slimes,
Spiders and Golems spawn here; the area's tiles reset when you leave and return.

### Stage 6 · Luscious Cave

“A peaceful break from the monsters” is a broad, open oasis with scattered small clumps of
mineable **Stone, Gold, Cobalt and Quartz**. Walk into the shallow wet spots to collect pink
**Axolotls**; the Coin Trader buys each one for **1 Gold Coin**. Uncollected Axolotls stay in
this cave if you leave. Blue, sunglasses-wearing **Tropical Slimes** tend to spawn and wander
near the water without forming tight crowds. They are peaceful until you hit them, and each
new offspring is peaceful until attacked itself. There are no other enemies in this area.

### Stage 7 · Spiral Cavern

“The pinnacle of circles” is a winding spiral containing **Gold, Cobalt, Iridium and
Titanium**. Spiders, Prospectors, Drill Moles and regular Golems patrol it. Titanium can be
melted and forged into Titanium tools; Cobalt, Quartz and Iridium can be polished at Home
Base. The downward staircase leads to Stage 8.

### Stage 8 · Haunted Descent

“ooOOOOooo!! spoooOOOOoooky ghosts!” welcomes you to a long, winding passage lined
with gravestones. Mine **Stone, Silver, Quartz and Ruby**, and watch for Ghosts and Grave
Diggers. The stairs at the far end descend to Stage 9. After visiting, the elevator
network can take you back here once it has been reactivated.

### Stage 9 · Pitch-Black Depths

“Its eerie in the darkness of this cave” is a much darker cavern full of graves. Mine
**Ruby, Sapphire and Darkstone**; Darkstone takes one hit and drops one or two pieces,
like ordinary Stone. Ghosts and Grave Diggers share the depths with **Infected Skeletons**.
Look for gravestones coated in infected goop: the skeletons emerge when you approach.
Once you've visited and restored power, the elevator network can bring you here. The far
staircase leads to Warden’s Core.

### Stage 10 · Warden’s Core

A single, large circular arena holds a central pedestal. Mine **Darkstone and Black
Amethyst** around its edge; polish the Amethyst at Home Base and sell each polished piece
for **2 Gold Coins**. Walk up to the pedestal and press **F**, or click or tap it, to awaken
the **Warden of Darkness**. After you visit, the elevator network can bring you back;
the north stairs lead onward to Stage 11.

The Warden has **3,500 HP**—exactly **100 hits from an unenhanced Titanium sword**; bring a
spare because one lasts 80 enemy-hitting swings. In phase 1 it slowly follows you, warning in red before
charging or slamming its sword. In phase 2
it stays in the center and telegraphs erupting, slowly sinking void spikes and a returning
sword. In phase 3 the spikes emerge and the sword travels faster, and it adds a void beam.
Charge deals **40**, the sword slam **45**, the returning sword **30** and the beam
**50 damage**. Lingering spikes deal **12 damage every 0.65 seconds** while you remain
in their lane. Move out of the marked lanes before attacks land. If you leave or die, an unfinished
encounter starts fresh the next time you activate the pedestal; you can save and reload
the fight while still inside.

Victory permanently grants the **Core of Darkness** for this run; it is not a bag item,
and the Warden will not return. Press **X** or tap the **VOID POWER** button to gain
**50% more sword damage for 8 seconds**. Its **20-second cooldown starts when activated**;
it also works against Ghosts. The Core survives death and is recorded in saves.

### Stage 11 · Amethyst Cavern

“The shimmering purple crystals line the walls” describes three large chambers joined by
tunnels. Mine **Stone, Quartz and Amethyst**; each polished Amethyst sells for **2 Gold
Coins**. Purple Slimes and Crabocks patrol the cavern. The Purple Slime has **90 HP**,
1.5 times a regular slime’s health, and splits into two **45-HP** Purple Tiny Slimes;
each tiny has a 50% chance of dropping one Amethyst. Crabocks chase and bite like Spiders,
but are slower and have **90 HP**. The ordinary stairs lead onward to Stage 12.

### Stage 12 · Ancient Temple

“This ancient place is strangely deep beneath the surface” begins in rocky caves and
opens into straight ruin halls. Mine **Gold, Titanium, Diamond and Mossy Stone**; Mossy
Stone is cosmetic and drops normal Stone, while each polished Diamond sells for **1
Aluminum Coin**. Spiders, Prospectors and Golems roam the temple.

Walk up to the **Golem shrine** and press **F**, or click or tap it, to summon a larger
Shrine Golem. It has **three times the full health of an ordinary Golem**, including its
spawn-time armour. Its defeat drops exactly **2 Diamonds and 5 Stone**. Once awakened, it
respawns 20 seconds after defeat while the temple is active; the cooldown pauses when you
leave and is saved with your progress. Leaving with a living guardian resets that encounter
on re-entry, like other ordinary enemies. Drops remain on the ground if your bag is full.
The lower hall has stairs down to Stage 13.

### Stage 13 · Ancient Mine

“The ancient people appeared to be miners, but something stopped them” is an abandoned
network of mine galleries, old rails and supports. Mine **Gold, Diamond, Mossy Stone, Iron
and Basalt**. Basalt takes one pickaxe hit and yields **1–2 Basalt**, like Stone; it can be
used alongside Stone or Darkstone to craft Stone tools. Mossy Stone still yields ordinary
Stone. Its stairs lead back to the Ancient Temple and down to Steaming Stones; once visited,
this floor is also reachable through the elevator network.

- **Ancient Golems** are moss-covered and have **490 HP**: 14 hits from an unenhanced Titanium
  sword. They deal the same **45 damage** as ordinary Golems, but only shut down after
  **20 tiles of actual travel**, for the usual three seconds.
- **Skeleton Prospectors** mine and carry Gold like other Prospectors, but move faster and
  have **420 HP** (12 unenhanced Titanium hits). Their bombs have a smaller two-tile blast radius
  but deal **100%, 90% or 75%** of maximum HP at distances 0, 1 and 2 tiles respectively.
  They still wait **8 seconds** between throws.
- **Venom Spiders** have **315 HP** (9 Titanium hits). A successful bite applies **Poisoned**
  for 10 seconds: every tile of actual movement deals **5 damage**. The top-left status
  shows the remaining time. Standing still is safe; blocked movement and knockback do not
  count. Poison damage bypasses contact invulnerability but causes no knockback.
- **Skeletons** also have **315 HP**. They are never hidden under gravestones: they move
  unpredictably side to side, keep their distance, and throw bone projectiles.

### Stage 14 · Steaming Stones

“The walls here are warmed by an unseen source.” Explore the connected warm caverns,
where steam drifts above the stone. Mine **Basalt, Gold, Obsidian and Bone** and watch for
**Skeleton Prospectors**, with the same health, mining and dynamite behavior described
above. Stairs lead back to the Ancient Mine, and the arrival elevator joins the network
once this floor has been visited. Stairs lead down to Journey to the Core.

### Stage 15 · Journey to the Core

“The Core is within reach.” A hot red cave lit by glowing cracks in the rock. Mine **Nickel,
Obsidian, Basalt and Bone**; Nickel has no use yet. Watch for **Skeletons**, and for
**Magma Golems**: they move at the same speed and hit as ordinary Golems, but need sixteen
Titanium Sword hits. Every 30 tiles they walk, they stop for a few seconds, then carry on.
Defeated Magma Golems drop Nickel and Stone.

Obsidian and Bone each yield one piece per block. Bring **3 Obsidian** to the Forge for an
**Obsidian Pickaxe**, or **3 Bone** for a **Bone Dagger**. There is no Obsidian Sword or
Bone Pickaxe. Mining requirements are:

| Ore | Stone | Copper | Iron/Silver | Titanium | Obsidian |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cobalt | 7 | 5 | 4 | 2 | 1 |
| Quartz | 5 | 4 | 3 | 1 | 1 |
| Iridium | 8 | 6 | 4 | 2 | 1 |
| Titanium | 9 | 7 | 5 | 3 | 2 |
| Ruby | 8 | 6 | 4 | 2 | 1 |
| Sapphire | 8 | 6 | 4 | 2 | 1 |
| Black Amethyst | 9 | 7 | 5 | 3 | 2 |
| Amethyst | 9 | 7 | 5 | 3 | 2 |
| Diamond | 10 | 8 | 6 | 4 | 3 |
| Obsidian | 10 | 8 | 6 | 4 | 3 |
| Bone | 3 | 2 | 1 | 1 | 1 |

### Prospectors

Prospectors appear in Auag Cavern, Stalag Cavern, Spiral Cavern and Ancient Temple. They wander at the same
speed as wandering slimes. They search within **4 tiles** for Gold or Silver, walk around
obstacles (or mine intervening stone), and collect the ore they
mine. If defeated, a Prospector drops **all** the Gold and Silver it collected. Their haul
and any uncollected drops remain in their cavern if you leave and come back.

A Prospector chases when you carry Gold or Silver **in your bag**, or when you have
attacked it, as long as you are within **4 tiles**. A provoked Prospector stays hostile even
if you have no treasure. It chases at a normal slime's speed, swings its pickaxe for **20 damage**
up close, and throws dynamite from farther away. Prospectors have **90 HP** and wait
**8 seconds between throws**. Dynamite lands on the tile you were standing on when it was
thrown and explodes **2 seconds after landing**, so move away from the red warning. Damage
is a percentage of maximum HP, measured in tile rings
(including diagonals):

| Distance from dynamite | Damage |
| --- | --- |
| Same tile | Instant death |
| 1 tile | 70% |
| 2 tiles | 60% |
| 3 tiles | 50% |
| 4 tiles | 25% |
| 5 or more tiles | None |

Explosions bypass the brief contact-hit invulnerability, so a same-tile blast is always fatal.
Skeleton Prospectors in Stages 13 and 14 use the stronger, shorter-range bombs described above.

### Slimes

Slimes spawn around the cave and chase you. A normal slime:

- has **60 HP** and dies to **6 Stone Club hits** (10 damage each)
- bites for **20 damage**
- **splits into two Tiny Slimes** when killed

Tiny Slimes have **half the HP and damage**: **30 HP** (3 Stone Club hits) and **10 damage**.
They move faster and are smaller, so they are easier to underestimate.

**They have short sight.** A normal slime notices you within **4 tiles**, a Tiny Slime only
within **2**. Outside that radius a slime loses interest and wanders in a random direction
at **half speed**, picking a new heading whenever it walks into a wall. Slimes hop as they
move — quick little bounces while chasing, a slower amble when wandering.

**Large Slimes** in Stalag Cavern and Alumina Cave have **120 HP** and deal **40 damage**:
double a regular slime. They spot you from **6 tiles** away but move at **half a regular slime's speed**.
Defeating one splits it into **two regular slimes**, which can then split into tiny slimes.
Amethyst Cavern has Purple Slimes and their Amethyst-dropping tinies instead.

### Spiders

Spiders skitter quickly through Stalag Cavern, Alumina Cave, Spiral Cavern and Ancient
Temple and navigate around
obstacles. They have **30 HP**, deal **5 damage** per bite, and can attack every
**0.4 seconds**. Spider bites give a shorter **0.3-second** recovery window, so their
quick attacks can land repeatedly. Crabocks in Amethyst Cavern use the same behavior
and bite damage, but are slower and have **90 HP**. Ancient Mine's green Venom Spiders
have **315 HP** and apply movement-based poison on a successful bite.

### Golems

Golems are bulky stone guardians found in Alumina Cave, Spiral Cavern and Ancient Temple.
They deal **45 damage** and chase at **42 pixels per second**.

Newly spawned regular Golems have **200 base HP plus twice one hit of your current
sword's base damage**. Temporary Void Power does not change newly spawned armour. Maximum HP
is set on spawning and persists while they live; older saves preserve their historical armour.
Living Golems in versions 1–5 migrate with both maximum and remaining HP doubled.

After every **10 tiles of actual travel**, a regular Golem is **disabled for 3 seconds**:
it cannot move or deal contact damage, even if you stand next to it. A blue ring and label
show when it is safe to attack. Hitting a disabled Golem does not push it; attempted
movement into walls does not count toward its distance. Ancient Golems instead have a fixed
**490 HP** and deactivate after **20 tiles**.

A defeated regular Golem drops **2 Stone and 3 Bauxite**, with a **1% chance of 1
Titanium** as well. Drops remain in their cave if your bag is full, just like other ground
loot. The Temple’s shrine Golem instead drops
exactly **2 Diamonds and 5 Stone**, as described above.

### Drill Moles

Drill Moles appear in Dreadful Tunnels and Spiral Cavern. Like normal slimes they have **60 HP** and deal
**20 damage**, but they do not split. They chase from up to **5 tiles** away, and can
burrow straight through solid blocks. Each time a mole enters a block, it has a **1 in 10**
chance of destroying it. Blocks destroyed by moles drop nothing; the outer map boundary
remains intact.

### Ghosts and Grave Diggers

**Ghosts** drift slowly near gravestones, pass through walls and chase quickly when they
spot you within **4 tiles**. They can dash in a straight line for **3 tiles at twice their
chase speed**, then recharge for **7 seconds**. A Ghost deals **10 damage** on contact and
has **175 HP**: five hits from a Titanium sword.

**Grave Diggers** tend graves and occasionally dig to summon **three Ghosts** at once.
They notice you within **4 tiles** and flee until you attack them; once provoked, they
chase and fight. Their ordinary shovel attack deals **16 damage**, while a clearly marked
wind-up precedes a **60-damage spin** affecting anything on their tile or the eight
adjacent tiles, including other creatures but not the Digger itself. They have **210 HP**
and fall in six hits from an unenhanced Titanium sword. Both enemies appear in Haunted
Descent and Pitch-Black Depths.

### Infected Skeletons

In the Pitch-Black Depths, these creatures hide as **goop-covered gravestones** until you
come within **4 tiles**. After emerging, they try to keep their distance and throw bones
that deal **15 damage**; bones are stopped by walls. A skeleton has **210 HP**, so six
hits with an unenhanced Titanium sword defeat it.

### Home Base stations

Click a workstation or the chest to open its menu; `Esc` or **Close** to leave. The game
pauses while a menu is open.

**The Storage Chest** keeps all resources, polished gems, Axolotls and coins safe at home. Each row shows
how many are in your bag and how many are stored. Click **Store** or **Take** to move
one item; Shift-click either button to move as many as possible. **Deposit all** and
**Take all** work across every resource. Stored resources survive cave deaths, and anything
that doesn't fit in your bag stays in the chest. Storage is included in saves and resets
when starting a new run.

**Starting out:** A new run begins with **no equipped tools** and **6 Stone in Storage**.
Take the Stone from the chest, visit the Forge, and craft a Stone Pickaxe and Stone Club
for **3 Stone each**. Press **Shift** (or tap the inventory button), select each tool and
choose **Equip**. The two equipment slots are separate from the 20-slot bag.

**The Melter** uses **1 ore and 1 Coal** to make one matching liquid metal. Choose Copper,
Iron, Silver or Titanium, load ore in the top slot and Coal in the bottom, and click **Melt**. One click melts everything
loaded, up to the room in your bag; unmatched ore stays in the Melter.
The output flies into the bag. Bauxite still melts into Aluminum for the Coin Press. The top
slot holds one kind of ore at a time; Shift-click to return it before changing ore. A full
bag cannot consume a melt without room for its output.

**The Forge** crafts individual, non-stackable tools; there are no sequential upgrades.
Open it and click **3** of one material from your bag into the slots (Stone, Darkstone and
Basalt mix for Stone tools; melt each metal before crafting its tools). Choose a tool, then
press **FORGE**. Stone tools carve along the dotted line. Metal tools pour into the mold:
release in the small green bar for full durability, in the wider bar for a tool 5 durability
lower. Releasing outside the wider bar, or spilling, fails: one material is lost and two come
back to your bag. Closing the forge returns anything still in its slots to your bag, but leaving mid-craft (Close or Escape) counts as a failed craft: one material is lost. There is no retry without spending materials.

| Material | Cost per tool | Uses | Sword damage | Mining strength |
| --- | --- | ---: | ---: | --- |
| Stone | 3 Stone, Darkstone or Basalt | 25 | Stone Club: 10 | Stone |
| Copper | 3 Liquid Copper | 40 | Copper Sword: 15 | Copper |
| Iron | 3 Liquid Iron | 55 | Iron Rapier: 30 | Iron |
| Silver | 3 Liquid Silver | 60 | Silver Saber: 30; **45 vs Ghosts and Grave Diggers** | Same as Iron |
| Titanium | 3 Liquid Titanium | 80 | Titanium Sword: 35 | Two fewer hits than Iron, minimum one |
| Obsidian | 3 Obsidian | 75 | No sword | One fewer hit than Titanium, minimum one |
| Bone | 3 Bone | 55 | Bone Dagger: two hits of 30 | No pickaxe |

A pickaxe consumes **one use per block broken**, not per partial hit. A sword consumes
**one use only when a swing hits an enemy**; misses cost nothing, and hitting multiple
enemies still costs only one use. The Bone Dagger strikes twice per click or Space press,
with each hit as strong as an Iron Rapier, but the pair consumes only one use when it hits.
The final use works before the tool breaks. Remaining uses
appear on the tool belt and individual tools keep their own durability. Craft a spare and
equip it from the inventory. Tool items and equipped tools survive death; resources in the
bag still follow the usual death penalty.

**The Coin Press** turns **1 raw Copper, Silver or Gold** into its matching coin. It also
turns **1 Aluminum** into an Aluminum Coin; Bauxite must first be melted into Aluminum.
The station uses materials in your bag. Pressing the first Silver, Gold or Aluminum Coin
unlocks that coin's trade at the Coin Trader.

**The Gem Polisher** converts **one raw Cobalt, Quartz, Iridium, Ruby, Calcite, Sapphire,
Black Amethyst, Amethyst or Diamond**
into one matching polished gem. Polished gems are separate inventory items: keep them,
store them, or sell them for coins.

**The Coin Trader** exchanges coins in your bag for Coal and buys Axolotls and polished gems:

| Trade | Availability |
| --- | --- |
| 2 Copper Coins → 1 Coal | Available from the start |
| 1 Silver Coin → 1 Coal | Unlock by pressing a Silver Coin |
| 1 Gold Coin → 2 Coal | Unlock by pressing a Gold Coin |
| 1 Aluminum Coin → 4 Coal | Unlock by pressing an Aluminum Coin |
| 1 Axolotl → 1 Gold Coin | Available from the start |
| 1 polished Cobalt, Quartz, Iridium, Ruby, Calcite or Sapphire → 1 Gold Coin | Available from the start |
| 1 polished Black Amethyst or Amethyst → 2 Gold Coins | Available from the start |
| 1 polished Diamond → 1 Aluminum Coin | Available from the start |

Unlocked trades remain available through death, but reset on a new run. Pressing or trading
never consumes ingredients unless the complete result fits in the bag; a stack used up by
the exchange can free a slot for its output. Polishing and selling gems use the same atomic
rule, and selling gems does not unlock the separate Gold or Aluminum Coin → Coal trade.

### Dying

When your health runs out you wake up in **Home Base** at full health, keeping **half of
each resource's total** in your bag, rounded to the nearest whole item (`round(7/2)` is 4,
`round(5/2)` is 3). Crafted tools, unlocked coin trades, the Storage Chest, and the Melter's
currently loaded coal and ore are untouched. Coins, Aluminum and polished gems in the bag
are halved like other resources.

### Health

The player has **100 HP**. A normal slime or Drill Mole kills you in **5 hits** exactly
(100 ÷ 20), and a Tiny Slime takes 10 of them. Most hits grant 0.9 seconds of
invulnerability; a spider bite grants 0.3 seconds, making its fast attacks dangerous.
Use the reach of your sword rather than standing still and trading blows. After **4 seconds
without taking damage**, health naturally recovers **1 HP every 0.2 seconds** (5 HP per
second) up to 100. Taking damage restarts the wait; hits blocked by invulnerability do not.
Healing pauses while menus are open, and the health bar brightens when recovery begins.
Venom Spider poison deals damage only while you move, and each poison tick restarts the
healing delay.

## The interface

The **home screen** is the title screen: the logo, **Enter the base**, **Continue saved
game** when a browser save exists, and **Load save file**. **How to play** opens the
controls sheet; `Esc`, `Enter` or `Space` closes it without starting a run. The
**account button** sits in the top-right; see [Accounts](#accounts). The **What's New** card
shows a screenshot and the latest additions. Artwork lives in `assets/`:
`logo.png` and `screenshot.png` are picked up automatically — see `assets/README.md`.
If either file is missing, the slot falls back to a built-in placeholder rather than a
broken image.

Health is top-left and the current area is top-centre. The **tool belt** is bottom-centre
with the pickaxe (`Q`) and sword (`E` — clicking either one works too), and the
**inventory** sits just below it.

The bag has **20 slots**, with one ten-slot bar shown at a time. Press **−** or tap the
page button to switch bars. Press **Shift** or tap the inventory button to see both bars,
then click or tap two slots to swap them (drag-and-drop also works). Select a tool and
choose **Equip**, or use its equipment slot to swap it in; click an equipped slot with no
selection to unequip. Select an unwanted item and confirm **Discard** to destroy the entire
stack or tool. Resource stacks hold up to 99; each tool occupies its own slot and records
its remaining durability. Tools cannot be put in the resource-only Storage Chest.

There are no 1–0 slot hotkeys. Collected items fly to the player; resources that do not fit
remain on the ground until there is room.

## How it is built

```
index.html            canvas, HUD, tool belt, inventory, station and game screens
css/style.css         all styling
js/game.js            levels, mining, storage, combat, physics, renderer, audio
js/cloud-config.js    points the game at an account server (empty = local accounts)
assets/               home-screen artwork (logo.png, screenshot.png)
server/               Cloudflare Worker + D1 account server, schema and setup guide
tests/game.test.js    dependency-free integration tests (Node.js)
tests/worker.test.js  account-server tests against real SQLite
tests/support/        shared test doubles (in-memory D1, in-process Worker fetch)
```

To run the tests with Node.js 22 or newer:

```bash
node --test tests/*.test.js
```

The game tests need no browser (they stub the DOM and canvas); the account-server
tests run the real Worker against Node's built-in SQLite.

Notes on the implementation:

- **Levels** are tile grids (32 px tiles). Stage 1 connects rooms, Stage 2 combines straight
  galleries and openings, Stages 3–5 connect broad chambers, Stage 6 is an open cavern with
  small rock clumps, Stage 7 forms three coils, Stage 8 winds
  through grave-lined passages, Stage 9 connects dark chambers, and Stage 10 is a circular
  arena with a central pedestal. Stage 11 joins three large chambers, Stage 12 transitions
  from rocky caves to straight temple halls and a summonable shrine, Stage 13 is an
  abandoned network of mine galleries, and Stage 14 joins warm, steaming caverns.
- **Ore seeding** converts walls near walkable tiles into each area's rock resources; Stage 6's
  clumps are completely mineable. The outer boundary stays intact. Stage 4's stalagmites are
  separate objects placed only on floor tiles, with routes kept open for players and Large Slimes.
- **Mining** is hit-based rather than time-based. Iron, Gold, Silver and Bauxite have
  per-material hit tables, and partial damage is remembered per tile until you leave and return.
  Ordinary exit covers become stairs when mined and stay open thereafter.
- **Area resets** restore the original terrain, ore and stalagmites generated for the current
  run on each return, except for uncovered ordinary exits. Stored items, tools, machines
  and uncollected loot are preserved; drops or Prospectors trapped by restored obstacles
  are moved onto reachable floor.
- **Save files** are versioned JSON. A complete file is validated before any active state is
  replaced; loading reconstructs the visited areas without triggering their re-entry reset.
  Version-1 through version-13 saves migrate to version 14 without changing the browser-slot
  key; old Home coordinates, ground loot, cracks, enhancements and historic Golem armour are
  preserved. The old Home rock is removed, its stair stays open, and arrival elevators are
  restored. Version 1–9 tools become full-durability equipped tools; later saves retain
  individual tool wear. Old copper/iron ingots become the corresponding liquid metal. In
  version-8 Ancient Mine terrain, Titanium, Quartz and Stone deposits become Diamond, Iron
  and Basalt respectively, including in the reset snapshot. The new Stage 13 exit keeps any
  existing cover ore and cracks, or opens if already mined. Items already mined or stored,
  including uncollected drops, stay unchanged. Poison timers and
  partial ticks, the Warden encounter, Core unlock, Void timers, enemy variants, projectile
  types and shrine cooldown are included, with version-6 Warden health scaled proportionally
  to its new maximum.
- **The elevator network** uses visited area records and a saved reactivation flag. Each
  floor has a lift beside its arrival stair; a trip uses the usual terrain and loot rules.
- **Moles** ignore interior collisions and roll once when entering a solid tile. Their
  break chance is not repeatedly applied each frame, and destroyed blocks drop nothing.
- **Prospectors** pathfind to reachable ore, carry what they mine, and switch to combat when
  the nearby player has treasure or has attacked them. Dynamite targets a fixed tile, with
  an eight-second throw cooldown and a two-second fuse after it lands.
- **Combat** is an arc test: a swing hits everything inside the sword's range whose angle
  is within the arc of your aim (overlapping enemies can always be struck). Golems count
  actual movement and pause without contact damage after ten tiles, or twenty for Ancient
  Golems. Player poison counts actual voluntary travel. The Warden has three telegraphed attack patterns, repeating
  spike damage and a boss HUD. Natural enemy caps and spawn rates are higher across
  eligible floors.
  Damage numbers and enemy health bars are drawn in world space.
- **Coins and gems** are exchanged atomically against a copy of the bag, then committed only
  if the output fits. Unlocks live for the current run and are not lost on death; Axolotl
  sales use the same rule. Ghost dash state, Grave Digger wind-ups, Skeleton emergence
  and bone projectiles are saved as well.
- **Splitting** makes two regular slimes from a Large Slime, and two tinies from a regular
  slime. A swing snapshots the enemy list first, so newly spawned slimes cannot be damaged
  by the blow that made them.
- **Lighting** is an offscreen darkness layer punched through with radial gradients at the
  player and each lantern. Home Base is lit softly; the Pitch-Black Depths have a tighter
  player light and less ambient light than the other caves.
- **Audio** is synthesised with Web Audio, so there are no asset files.

## Where to take it next

- **Password recovery** — server accounts collect no email, so a recovery code shown once
  at sign-up is the natural next step.
- **Cloud saves** — `server/` already owns a database; adding a `saves` table and wiring
  the profile's Save files card to it is the obvious follow-on.
- **More stages** — add another level, its stair targets and new ores or enemies.
- **More trades** — extend the Coin Trader with additional recipes or rewards; the total
  resources gathered by mining are already tracked in `state.oreHauled`.
- **More enemies** — `makeSlime()` plus `updateSlimes()` is a compact template; a new
  enemy type is a new factory and a branch in the update loop.
- **More stations** — `level.stations` is just data (`{ kind, x, y }`); `openStation()`
  swaps which panel is visible, so a shop could be a new panel and a branch on `kind`.
- **Crafted tools** — `TOOL_MATERIALS` defines uses, mining strength and sword damage.
  Each inventory or equipment item records its own durability and enhancements.

## Poking at it

```js
MiningSim.state            // mode, hp, tool, counts
MiningSim.level            // the current level, its tiles and stairs
MiningSim.slimes           // live slime list
MiningSim.moles            // live Drill Moles
MiningSim.spiders          // live Spiders, Crabocks and Venom Spiders
MiningSim.golems           // live Golems, including Ancient Golems
MiningSim.ghosts           // live Ghosts
MiningSim.graveDiggers     // live Grave Diggers
MiningSim.infectedSkeletons // live Infected Skeletons and normal Skeletons
MiningSim.boneProjectiles  // active bones in the current area
MiningSim.warden           // current Warden encounter, or null
MiningSim.activateVoidPower() // activate the unlocked Core
MiningSim.useGolemShrine() // summon the nearby Temple guardian
MiningSim.prospectors      // Prospectors in the current area
MiningSim.dynamites        // active dynamite in the current area
MiningSim.BALANCE          // all the tuning numbers in one object
MiningSim.addItem('gold', 5)
MiningSim.enterLevel('stage5', 'debug')
MiningSim.melter           // what is loaded into the Melter
MiningSim.traderUnlocked   // coin trade unlocks for this run
MiningSim.storage          // resources safe in the Storage Chest
MiningSim.pickups          // items flying or waiting on the current floor
MiningSim.melt()           // start a melt at Home Base
MiningSim.pressCoin('silver') // press one Silver Coin at Home Base
MiningSim.tradeCoin('silver') // trade a Silver Coin for Coal
MiningSim.polishGem('ruby')  // polish one Ruby at Home Base
MiningSim.sellPolishedGem('ruby') // sell it for one Gold Coin
MiningSim.craftTool('stone', 'pickaxe') // at the Forge
MiningSim.halveResources() // the death penalty, on demand
```
