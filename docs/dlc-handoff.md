# DLC work: handoff (on hold)

Status: paused on 2026-12-07. Return to the base game first. Pick this up when DLC work resumes.

## Design (agreed)

- **The Warden's Treasure** is a DLC series. Each part is a bonus set of levels that ends in a Warden. Each part adds weapons, ores, and enemies.
- **Part 1 is The Frozen Abyss**, ending with the Warden of Frost.
- **All DLCs are free.** The base game is free too.
- Content ships in the base game and stays hidden until its DLC is on the account and turned on in a run.
- **Accounts:** DLC ownership lives on the existing accounts. A new site should use the same accounts, since it needs to link to them.
- **Owning:** a DLC is added to an account and cannot be removed.
- **Activating in a run:** a DLC can be turned off until its area is entered. After entering, it is locked on.
- **Entry prompt:** before entering a DLC area, the game asks whether to proceed.
- **Saves:** a save records its active DLCs. Loading it on an account without one of those DLCs is refused, with a message that names the missing DLC.
- **Signing:** account DLC files are signed with ECDSA P-256 / SHA-256. The private key stays out of the repo. The game holds only the public key.

## What is built (branch `arena/7f67921f-cuddly-train`)

- `601802c`: DLC system with a mock Frozen Abyss entrance. Minecart in the Cave Entrance (stage1). Signed-file import, per-run activation, entry prompt, save and load checks, 8 DLC tests.
- `3f69a38`: rotated the test public key in `js/game.js`. The previous signing key was lost when the sandbox reset.
- `tools/make-dlc-file.mjs`: makes a signed test file for an account. Usage: `node tools/make-dlc-file.mjs frozen-abyss <username>`. It reads the private key from `~/.cuddly-train-dlc-test-key.pem` or from `DLC_PRIVATE_KEY`. Output goes to `generated-dlc/` (git-ignored).
- The full suite passed (465 tests) before the key rotation. The DLC tests pass after it.

## Known gaps and cautions

- **Test key:** the test private key is not in the repo and was lost several times when the sandbox reset. Any new test file needs a new key pair and a matching public key in `js/game.js`. The shipped key must be replaced before release.
- **Local `js/game.js`:** the workspace copy had an older key and was not updated. The committed branch is correct.
- **Mock area:** the Frozen Abyss is a placeholder room with no enemies, ores, or weapons.
- **Site not built.** The planned site needs:
  1. A `dlcs` table in the existing D1 database (`server/schema.sql`) to record ownership.
  2. A signed-in route on the account Worker (`server/worker.mjs`), such as `POST /dlc/claim`, that adds a free DLC to the logged-in account.
  3. The signing key stored as a Worker secret, set by the project owner in the Cloudflare dashboard, never in the repo or browser code.
  4. A "Get" button in the profile menu for each free DLC. The "Add DLC file" option can stay as a fallback.

## Open questions (before building the site)

1. Should the DLC pages live in the account Worker in this repo, or in a separate site that calls the Worker?
2. Who creates and stores the signing key secret in Cloudflare? The project owner, not the agent.

## Paused items from earlier (still open)

- The DLC design questions above.
- The save-slot bug.
- Stage 21 tests.
- Patch 28 Warden and Beast tests.
- Placeholder reach tuning: Smashing 80 reach and 40 half-width; Piercing 110 reach and 10 half-width.

## Standing constraints (from the user)

- Cooldown scaling: Slashing = original (0.36 s), Smashing = 2x, Piercing = 0.5x.
- Different weapon classes need different sprites, including inventory textures.
- Do not investigate matchups as a bug source. The user says there are no weakness or resistance bugs.
- The artist brief must not claim assets are premade, except the two title-screen images.
- Each item has one texture, used for its inventory icon, its drop icon, and (for ores) the spawn texture inside the ore block. The stone base texture is tinted per ore.
- Particles, UI, lighting, vignette, and swing effects stay procedural.
- What's New card: about four items. Photos cropped to 365:271, with the user naming the focal part.
