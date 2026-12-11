/* =============================================================================
   Mining Simulator
   A top-down dungeon mining game.

   Controls
     W A S D / arrows   move
     Q                  equip the pickaxe
     E                  equip the sword
     Left click / Space swing the equipped tool

   Begin in Home Base, then descend through dungeon-themed caves and ruins.
   Smelt ore, forge tools, polish gems and trade with the Coin Trader;
   beware cave creatures, haunted graves, the Warden and ancient guardians.

   No dependencies, no build step.
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------ util */

  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const randInt = (lo, hi) => Math.floor(rand(lo, hi + 1));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const freshEnemyPoison = () => ({ poisonTime: 0, poisonProgress: 0 });
  const poisonSpeed = (enemy) => enemy.poisonTime > 0 ? BALANCE.enemyPoisonSpeedMultiplier : 1;

  function hash2(x, y, seed) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  /* ------------------------------------------------------------------ tiles */

  const TS = 32;

  const FLOOR = 0;
  const WALL = 1;
  const STONE = 2;
  const COAL = 3;
  const COPPER = 4;
  const STAIRS_DOWN = 5;
  const STAIRS_UP = 6;
  const IRON = 7;
  const GOLD = 8;
  const SILVER = 9;
  // Stalagmites are separate, mineable objects on FLOOR tiles, not wall tiles.
  const STALAGMITE = 10;
  const BAUXITE = 11;
  const WET = 12;
  const COBALT = 13;
  const QUARTZ = 14;
  const IRIDIUM = 15;
  const TITANIUM = 16;
  const MERCURY = 17;
  const RUBY = 18;
  const SAPPHIRE = 19;
  const DARKSTONE = 20;
  const BLACK_AMETHYST = 21;
  const AMETHYST = 22;
  const MOSSY_STONE = 23;
  const DIAMOND = 24;
  const BASALT = 25;
  const OBSIDIAN = 26;
  const BONE = 27;
  const NICKEL = 28;
  // Magma pools are walkable, hurt on wade, and are collected with an obsidian pickaxe.
  const MAGMA = 29;
  // Vulcanite is rare ore that only an obsidian pickaxe can break.
  const VULCANITE = 30;
  // Stage 19's locked Vulcanite door, which the Master Key opens.
  const VAULT_DOOR = 31;
  // Magma-hardened rock that no pickaxe can dig out.
  const MAGMA_ROCK = 32;
  // Rock hiding the Master Key. Breaking it is permanent.
  const KEY_ROCK = 33;

  // hits = pickaxe hits needed with the T1 pickaxe; null means indestructible
  const TILES = {
    [FLOOR]: { solid: false },
    [WALL]: { solid: true, hits: null, base: '#171b23' },
    [STONE]: { solid: true, hits: 1, drop: 'stone', base: '#4a525e' },
    [COAL]: { solid: true, hits: 1, drop: 'coal', base: '#3c434e' },
    [COPPER]: { solid: true, hits: 2, drop: 'copper', base: '#4d4a4a' },
    [IRON]: { solid: true, hits: 5, hitsByTier: [5, 3, 2], drop: 'iron', base: '#4a5660' },
    [GOLD]: { solid: true, hits: 5, hitsByTier: [5, 3, 2], drop: 'gold', base: '#5b5344' },
    [SILVER]: { solid: true, hits: 5, hitsByTier: [5, 3, 2], drop: 'silver', base: '#4d535a' },
    [STALAGMITE]: { solid: true, hits: 2, drop: 'calcite', base: '#b5c3b7' },
    [BAUXITE]: { solid: true, hits: 5, hitsByTier: [5, 3, 2], drop: 'bauxite', base: '#69564e' },
    [WET]: { solid: false },
    [COBALT]: { solid: true, hits: 7, hitsByTier: [7, 5, 4], drop: 'cobalt', base: '#38485f' },
    [QUARTZ]: { solid: true, hits: 5, hitsByTier: [5, 4, 3], drop: 'quartz', base: '#56505e' },
    [IRIDIUM]: { solid: true, hits: 8, hitsByTier: [8, 6, 4], drop: 'iridium', base: '#504563' },
    [TITANIUM]: { solid: true, hits: 9, hitsByTier: [9, 7, 5], drop: 'titanium', base: '#485a60' },
    [MERCURY]: { solid: true, hits: 8, hitsByTier: [8, 6, 4], drop: 'mercury', base: '#46585b' },
    [RUBY]: { solid: true, hits: 8, hitsByTier: [8, 6, 4], drop: 'ruby', base: '#573c49' },
    [SAPPHIRE]: { solid: true, hits: 8, hitsByTier: [8, 6, 4], drop: 'sapphire', base: '#303e56' },
    [DARKSTONE]: { solid: true, hits: 1, drop: 'darkstone', base: '#303a3c' },
    [BLACK_AMETHYST]: { solid: true, hits: 9, hitsByTier: [9, 7, 5], drop: 'blackAmethyst', base: '#332a3d' },
    [AMETHYST]: { solid: true, hits: 9, hitsByTier: [9, 7, 5], drop: 'amethyst', base: '#4b385b' },
    [MOSSY_STONE]: { solid: true, hits: 1, drop: 'stone', base: '#59655c' },
    [DIAMOND]: { solid: true, hits: 10, hitsByTier: [10, 8, 6], drop: 'diamond', base: '#435962' },
    [BASALT]: { solid: true, hits: 1, drop: 'basalt', base: '#39404a' },
    [OBSIDIAN]: { solid: true, hits: 10, hitsByTier: [10, 8, 6], drop: 'obsidian', base: '#312d39' },
    [BONE]: { solid: true, hits: 3, hitsByTier: [3, 2, 1], drop: 'bone', base: '#554b45' },
    [NICKEL]: { solid: true, hits: 6, hitsByTier: [6, 5, 4], drop: 'nickel', base: '#4f5458' },
    [MAGMA]: { solid: false, magma: true, hits: 3, drop: 'magma', base: '#ff6a1a' },
    [VULCANITE]: { solid: true, hits: 5, vulcanite: true, drop: 'vulcanite', base: '#6a3428' },
    [VAULT_DOOR]: { solid: true, hits: null, door: true, base: '#4a1a12' },
    [MAGMA_ROCK]: { solid: true, hits: null, base: '#7a2a16' },
    [KEY_ROCK]: { solid: true, hits: 4, drop: 'masterKey', permanentMine: true, base: '#6e5a38' },
    [STAIRS_DOWN]: { solid: false },
    [STAIRS_UP]: { solid: false },
  };

  const ITEMS = {
    stone: { name: 'Stone', color: '#98a4b2' },
    coal: { name: 'Coal', color: '#5d6675' },
    copper: { name: 'Copper', color: '#d58a4d' },
    iron: { name: 'Iron', color: '#a9c4d1' },
    gold: { name: 'Gold', color: '#f5c650' },
    silver: { name: 'Silver', color: '#e1e8ee' },
    ingot: { name: 'Liquid Copper', color: '#e8a86a', isIngot: true },
    ironIngot: { name: 'Liquid Iron', color: '#d4e7ef', isIngot: true },
    calcite: { name: 'Calcite', color: '#d9e4c9' },
    bauxite: { name: 'Bauxite', color: '#d78f75' },
    aluminum: { name: 'Aluminum', color: '#e0e6ea', isIngot: true },
    cobalt: { name: 'Cobalt', color: '#5f92f2' },
    quartz: { name: 'Quartz', color: '#edddf3' },
    iridium: { name: 'Iridium', color: '#b798ef' },
    titanium: { name: 'Titanium', color: '#b8dde2' },
    mercury: { name: 'Mercury', color: '#c6eceb' },
    axolotl: { name: 'Axolotl', color: '#f4a8bd', isCreature: true },
    copperCoin: { name: 'Copper Coin', color: '#d99558', isCoin: true },
    silverCoin: { name: 'Silver Coin', color: '#d8e2eb', isCoin: true },
    goldCoin: { name: 'Gold Coin', color: '#f5c650', isCoin: true },
    aluminumCoin: { name: 'Aluminum Coin', color: '#edf4f6', isCoin: true },
    ruby: { name: 'Ruby', color: '#e85678' },
    polishedCobalt: { name: 'Polished Cobalt', color: '#80b7ff', isPolished: true },
    polishedQuartz: { name: 'Polished Quartz', color: '#f6eaff', isPolished: true },
    polishedIridium: { name: 'Polished Iridium', color: '#d0b5ff', isPolished: true },
    polishedRuby: { name: 'Polished Ruby', color: '#ff7895', isPolished: true },
    polishedCalcite: { name: 'Polished Calcite', color: '#edffe1', isPolished: true },
    sapphire: { name: 'Sapphire', color: '#568ff0' },
    darkstone: { name: 'Darkstone', color: '#667879' },
    polishedSapphire: { name: 'Polished Sapphire', color: '#89bbff', isPolished: true },
    blackAmethyst: { name: 'Black Amethyst', color: '#9670bd' },
    polishedBlackAmethyst: { name: 'Polished Black Amethyst', color: '#c29bed', isPolished: true },
    amethyst: { name: 'Amethyst', color: '#b57bee' },
    polishedAmethyst: { name: 'Polished Amethyst', color: '#e0b6ff', isPolished: true },
    diamond: { name: 'Diamond', color: '#a5e8f4' },
    polishedDiamond: { name: 'Polished Diamond', color: '#e7ffff', isPolished: true },
    basalt: { name: 'Basalt', color: '#7d8791' },
    obsidian: { name: 'Obsidian', color: '#8e7a9a' },
    bone: { name: 'Bone', color: '#e6d8bc' },
    nickel: { name: 'Nickel', color: '#b4babf' },
    magma: { name: 'Magma', color: '#ff7a2e' },
    vulcanite: { name: 'Vulcanite', color: '#8a4636' },
    masterKey: { name: 'Master Key', color: '#ffd27a' },
    bossKey: { name: 'Boss Key', color: '#ff9a4d' },
    liquidSilver: { name: 'Liquid Silver', color: '#e1e8ee', isIngot: true },
    liquidTitanium: { name: 'Liquid Titanium', color: '#b8dde2', isIngot: true },
  };

  // Tools are individual, non-stackable items. Equipped tools live outside
  // the twenty-slot bag and retain their own remaining durability.
  const TOOL_MATERIALS = {
    stone: { name: 'Stone', uses: 25, mining: 1, damage: 10, color: '#aeb9c4', ingredient: null,
      weapons: { smashing: 'Stone Club', slashing: 'Stone Knife', piercing: 'Stone Spear' } },
    copper: { name: 'Copper', uses: 40, mining: 2, damage: 15, color: '#dc9c68', ingredient: 'ingot',
      weapons: { smashing: 'Copper Hammer', slashing: 'Copper Blade', piercing: 'Copper Spear' } },
    iron: { name: 'Iron', uses: 55, mining: 3, damage: 30, color: '#d5e4ec', ingredient: 'ironIngot',
      weapons: { smashing: 'Iron Sledge', slashing: 'Iron Sword', piercing: 'Iron Rapier' } },
    silver: { name: 'Silver', uses: 60, mining: 3, damage: 30, color: '#f0f4fb', ingredient: 'liquidSilver',
      weapons: { smashing: 'Silver Baton', slashing: 'Silver Scimitar', piercing: 'Silver Pike' } },
    titanium: { name: 'Titanium', uses: 80, mining: 4, damage: 35, color: '#a8e4e7', ingredient: 'liquidTitanium',
      weapons: { smashing: 'Titanium Warhammer', slashing: 'Titanium Halberd', piercing: 'Titanium Estoc' } },
    obsidian: { name: 'Obsidian', uses: 75, mining: 5, color: '#927f9b', ingredient: 'obsidian', kinds: ['pickaxe'],
      description: 'One fewer hit than Titanium, minimum one' },
    bone: { name: 'Bone', uses: 55, damage: 30, color: '#e6d8bc', ingredient: 'bone', kinds: ['sword'],
      weapons: { smashing: 'Bone Mace', slashing: 'Bone Dagger', piercing: 'Bone Stiletto' }, swordKey: 'boneDagger',
      description: 'Two Iron-strength hits for one use' },
    vulcanite: { name: 'Vulcanite', uses: 100, mining: 4, damage: 45, color: '#8a4636', ingredient: 'vulcanite',
      weapons: { smashing: 'Vulcanite Morningstar', slashing: 'Vulcanite Greatsword', piercing: 'Vulcanite Javelin' },
      description: 'Pickaxe mines at Titanium speed and every ore takes two fewer hits, minimum one' },
  };
  // Weapon classes. Slashing is the base: its damage and durability are the material's.
  // Smashing adds 5 to both and swings slowly; Piercing takes 5 from both and swings fast.
  const WEAPON_CLASSES = {
    // Cooldown is a multiple of the sword's base swing cooldown (BALANCE.swordCooldown).
    slashing: { label: 'Slashing', cooldownScale: 1, damage: 0, uses: 0 },
    smashing: { label: 'Smashing', cooldownScale: 2, damage: 5, uses: 5 },
    piercing: { label: 'Piercing', cooldownScale: 0.5, damage: -5, uses: -5 },
  };
  function weaponCooldown(weaponClass) { return BALANCE.swordCooldown * WEAPON_CLASSES[weaponClass].cooldownScale; }
  const FORGE_OPTIONS = ['pickaxe', 'smashing', 'piercing', 'slashing'];
  function forgeOptionSpec(option) { return option === 'pickaxe' ? ['pickaxe', 'slashing'] : ['sword', option]; }
  function weaponClassOf(tool) { return (tool && ITEMS[tool.item].weaponClass) || 'slashing'; }
  // Items that exist only from save version 19 on.
  const V19_ITEMS = ['vulcanite', 'masterKey', 'vulcanitePickaxe', 'vulcaniteSword'];
  const V20_ITEMS = ['bossKey'];
  const RESOURCE_ITEMS = Object.keys(ITEMS);
  function toolKey(material, kind, weaponClass = 'slashing') {
    const spec = Object.hasOwn(TOOL_MATERIALS, material) && TOOL_MATERIALS[material];
    if (!spec || !['pickaxe', 'sword'].includes(kind) || (spec.kinds && !spec.kinds.includes(kind))) return null;
    if (kind === 'pickaxe') return material + 'Pickaxe';
    if (!Object.hasOwn(WEAPON_CLASSES, weaponClass)) return null;
    if (weaponClass === 'slashing') return spec.swordKey || material + 'Sword';
    return material + (weaponClass === 'smashing' ? 'Smashing' : 'Piercing');
  }
  for (const [material, spec] of Object.entries(TOOL_MATERIALS)) {
    for (const kind of ['pickaxe', 'sword']) {
      for (const weaponClass of kind === 'sword' ? Object.keys(WEAPON_CLASSES) : ['slashing']) {
        const key = toolKey(material, kind, weaponClass);
        if (!key) continue;
        const name = kind === 'pickaxe' ? `${spec.name} Pickaxe` : spec.weapons[weaponClass];
        ITEMS[key] = { name, color: spec.color, isTool: true, kind, material,
          ...(kind === 'sword' ? { weaponClass } : {}) };
      }
    }
  }
  const STONE_MATERIALS = ['stone', 'darkstone', 'basalt'];
  function maxToolUses(tool) {
    const item = tool && ITEMS[tool.item];
    const spec = item && TOOL_MATERIALS[item.material];
    if (!spec) return 0;
    return spec.uses + (item.weaponClass ? WEAPON_CLASSES[item.weaponClass].uses : 0) + (tool.mercury ? 10 : 0);
  }
  function makeTool(material, kind, mercury = false, weaponClass = 'slashing') {
    const item = toolKey(material, kind, weaponClass);
    if (!item || (mercury && kind !== 'sword')) return null;
    const tool = { item, count: 1, durability: 0, mercury: !!mercury };
    tool.durability = maxToolUses(tool);
    return tool;
  }
  function toolLabel(tool) {
    return tool ? `${ITEMS[tool.item].name}${tool.mercury ? ' · Mercury' : ''} · ${tool.durability}/${maxToolUses(tool)}` : 'Empty';
  }

  const MELT_COAL = 1; // coal burned per melt
  const MELT_ORE = 1;
  const INGOT_FOR_ORE = { copper: 'ingot', iron: 'ironIngot', silver: 'liquidSilver', titanium: 'liquidTitanium', bauxite: 'aluminum' };
  const COINS = {
    copper: { input: 'copper', coin: 'copperCoin', cost: 2, coal: 1 },
    silver: { input: 'silver', coin: 'silverCoin', cost: 1, coal: 1 },
    gold: { input: 'gold', coin: 'goldCoin', cost: 1, coal: 2 },
    aluminum: { input: 'aluminum', coin: 'aluminumCoin', cost: 1, coal: 4 },
  };
  const GEM_RECIPES = {
    cobalt: 'polishedCobalt', quartz: 'polishedQuartz', iridium: 'polishedIridium',
    ruby: 'polishedRuby', calcite: 'polishedCalcite', sapphire: 'polishedSapphire',
    blackAmethyst: 'polishedBlackAmethyst', amethyst: 'polishedAmethyst', diamond: 'polishedDiamond',
  };
  const GEM_SALES = {
    blackAmethyst: { item: 'goldCoin', count: 2 },
    amethyst: { item: 'goldCoin', count: 2 },
    diamond: { item: 'aluminumCoin', count: 1 },
  };
  const gemSale = (kind) => GEM_SALES[kind] || { item: 'goldCoin', count: 1 };
  const MAX_TIER = 4; // only used when validating pre-crafting save files
  // Only ordinary floors are destinations; the unlisted area stays unadvertised.
  const ELEVATOR_FLOORS = [
    { id: 'home', number: '00', name: 'Home Base' },
    { id: 'stage1', number: '01', name: 'Cave Entrance' },
    { id: 'stage2', number: '02', name: 'Dreadful Tunnels' },
    { id: 'stage3', number: '03', name: 'Auag Cavern' },
    { id: 'stage4', number: '04', name: 'Stalag Cavern' },
    { id: 'stage5', number: '05', name: 'Alumina Cave' },
    { id: 'stage6', number: '06', name: 'Luscious Cave' },
    { id: 'stage7', number: '07', name: 'Spiral Cavern' },
    { id: 'stage8', number: '08', name: 'Haunted Descent' },
    { id: 'stage9', number: '09', name: 'Pitch-Black Depths' },
    { id: 'stage10', number: '10', name: "Warden's Core" },
    { id: 'stage11', number: '11', name: 'Amethyst Cavern' },
    { id: 'stage12', number: '12', name: 'Ancient Temple' },
    { id: 'stage13', number: '13', name: 'Ancient Mine' },
    { id: 'stage14', number: '14', name: 'Steaming Stones' },
    { id: 'stage15', number: '15', name: 'Journey to the Core' },
    { id: 'stage16', number: '16', name: 'Emberstone Descent' },
    { id: 'stage17', number: '17', name: 'Melting Sands' },
    { id: 'stage18', number: '18', name: 'Volcanic Central' },
    { id: 'stage19', number: '19', name: "Warden's Approach" },
  ];

  /* ------------------------------------------------------------------ DLC
     The Warden's Treasure. All DLC content ships in the base game and stays
     hidden until its file is added to an account (profile menu) and turned on
     in a run (pause menu). The file is signed with ECDSA P-256 over its payload
     text, so an edited or copied file fails the check. DLC_TEST_PUBLIC_KEY is a
     TEST key: replace it with the release public key before shipping. Its
     private key is never stored in the repository. */
  const DLC_CATALOG = {
    'frozen-abyss': { name: 'The Frozen Abyss', series: "The Warden's Treasure", area: 'frozenAbyss', entrance: 'stage1' },
  };
  const DLC_FORMAT = 'cuddly-train-dlc';
  const DLC_VERSION = 1;
  const DLC_STORE_KEY = 'cuddly-train.dlc.v1';
  const DLC_MAX_FILE = 4096;
  const DLC_KEY_ID = 'test-2026';
  const DLC_TEST_PUBLIC_KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE2mYevIPLXegHigA+TeStCsM+Z25LC8a/DvBMpExTsiBoioimqS6ob3wWoKHbMyF7Ythcj7dZ8Or+luS9xKxBjw==';
  const DLC_PUBLIC_KEYS = [{ id: DLC_KEY_ID, spki: DLC_TEST_PUBLIC_KEY }];

  function dlcCatalogEntry(id) { return Object.hasOwn(DLC_CATALOG, id) ? DLC_CATALOG[id] : null; }

  function readDlcStore() {
    try {
      const raw = window.localStorage.getItem(DLC_STORE_KEY);
      const data = raw ? JSON.parse(raw) : {};
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch (err) { return {}; }
  }

  function writeDlcStore(data) {
    if (!storageAvailable()) throw new Error('Browser storage is unavailable, so DLCs cannot be saved.');
    window.localStorage.setItem(DLC_STORE_KEY, JSON.stringify(data));
  }

  // DLCs on the signed-in account. Nothing in the game removes an entry.
  function ownedDlcs() {
    if (!account) return [];
    const mine = readDlcStore()[account.id];
    if (!mine || typeof mine !== 'object') return [];
    return Object.keys(DLC_CATALOG).filter((id) => Object.hasOwn(mine, id));
  }
  function ownsDlc(id) { return ownedDlcs().includes(id); }

  function base64Bytes(text) {
    const binary = window.atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function verifyDlcPayload(payload, signature, keyId) {
    const key = DLC_PUBLIC_KEYS.find((entry) => entry.id === keyId);
    const subtle = window.crypto && window.crypto.subtle;
    if (!key || !subtle) return false;
    try {
      const publicKey = await subtle.importKey('spki', base64Bytes(key.spki),
        { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      return await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey,
        base64Bytes(signature), utf8Bytes(payload));
    } catch (err) { return false; }
  }

  // Adds a signed DLC file to the signed-in account: { ok, dlc? } or { ok: false, error }.
  async function addDlcFile(text) {
    if (!account) return { ok: false, error: 'Sign in to add a DLC to your account.' };
    const notDlc = { ok: false, error: 'That is not a DLC file for this game.' };
    if (typeof text !== 'string' || text.length > DLC_MAX_FILE) return notDlc;
    let file, payload;
    try { file = JSON.parse(text); payload = JSON.parse(file.payload); } catch (err) { return notDlc; }
    if (!file || typeof file !== 'object' || file.format !== DLC_FORMAT || file.version !== DLC_VERSION ||
        typeof file.signature !== 'string' || !payload || typeof payload !== 'object' ||
        !dlcCatalogEntry(payload.dlc)) return notDlc;
    const accountId = account.id;
    if (!(await verifyDlcPayload(file.payload, file.signature, payload.keyId))) {
      return { ok: false, error: 'That DLC file failed its check, so it was not added.' };
    }
    if (!account || account.id !== accountId) return { ok: false, error: 'The account changed while the file was checked. Try again.' };
    if (payload.account !== account.username) return { ok: false, error: 'That DLC file was made for a different account.' };
    const store = readDlcStore();
    const mine = store[accountId] && typeof store[accountId] === 'object' ? store[accountId] : {};
    if (Object.hasOwn(mine, payload.dlc)) return { ok: false, error: `${dlcCatalogEntry(payload.dlc).name} is already on this account.` };
    store[accountId] = { ...mine, [payload.dlc]: { addedAt: new Date().toISOString() } };
    try { writeDlcStore(store); } catch (err) { return { ok: false, error: err.message }; }
    refreshDlcUI();
    return { ok: true, dlc: payload.dlc };
  }

  // Per run: state.dlcs[id] = { active, entered }. Turning a DLC on needs it on the account.
  function dlcActive(id) { return !!(state.dlcs && state.dlcs[id] && state.dlcs[id].active); }
  function dlcEntered(id) { return !!(state.dlcs && state.dlcs[id] && state.dlcs[id].entered); }
  function dlcAvailable(id) { return dlcActive(id) && ownsDlc(id); }

  // Turns a DLC on or off for this run. Turning it off is refused once it has been entered.
  function setDlcActive(id, active) {
    const entry = dlcCatalogEntry(id);
    if (!entry || !level || !['playing', 'paused'].includes(state.mode)) return { ok: false, error: 'Start or resume a run first.' };
    if (!ownsDlc(id)) return { ok: false, error: `${entry.name} is not on this account.` };
    if (!active && dlcEntered(id)) return { ok: false, error: `${entry.name} is locked on: you have entered it.` };
    state.dlcs = state.dlcs || {};
    state.dlcs[id] = { active: !!active, entered: dlcEntered(id) };
    refreshDlcUI();
    return { ok: true };
  }

  function markDlcEntered(areaId) {
    for (const [id, entry] of Object.entries(DLC_CATALOG)) {
      if (entry.area === areaId && dlcActive(id)) state.dlcs[id] = { active: true, entered: true };
    }
  }

  // Saves record only the DLCs that are on, with whether each has been entered.
  function saveDlcState() {
    const out = {};
    for (const id of Object.keys(DLC_CATALOG)) {
      if (dlcActive(id)) out[id] = { active: true, entered: dlcEntered(id) };
    }
    return out;
  }

  function refreshPauseDlcs() {
    if (!el.pauseDlcs) return;
    el.pauseDlcs.innerHTML = '';
    for (const id of ownedDlcs()) {
      const entry = DLC_CATALOG[id], active = dlcActive(id), entered = dlcEntered(id);
      const row = document.createElement('div'); row.className = 'dlc-row';
      const label = document.createElement('span');
      label.textContent = `${entry.name}: ${entered ? 'entered, locked on' : active ? 'on' : 'off'}`;
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'btn btn-quiet';
      button.textContent = entered ? 'Locked' : active ? 'Deactivate' : 'Activate';
      button.disabled = entered;
      button.addEventListener('click', () => {
        const result = setDlcActive(id, !active);
        if (result.ok) setSaveStatus(el.pauseSaveStatus, active ? `${entry.name} is off for this run.`
          : `${entry.name} is on. Its minecart is in the Cave Entrance.`);
        else setSaveStatus(el.pauseSaveStatus, result.error, true);
      });
      row.appendChild(label); row.appendChild(button); el.pauseDlcs.appendChild(row);
    }
  }

  function refreshProfileDlcs() {
    if (!el.profileDlcs) return;
    el.profileDlcs.innerHTML = '';
    const owned = ownedDlcs();
    for (const id of Object.keys(DLC_CATALOG)) {
      const row = document.createElement('div'); row.className = 'dlc-row';
      const label = document.createElement('span');
      label.textContent = `${DLC_CATALOG[id].name}: ${owned.includes(id) ? 'on this account' : 'not added'}`;
      row.appendChild(label); el.profileDlcs.appendChild(row);
    }
  }

  function refreshDlcUI() { refreshProfileDlcs(); refreshPauseDlcs(); }

  async function handleDlcFile() {
    const file = el.profileDlcFile && el.profileDlcFile.files && el.profileDlcFile.files[0];
    if (!file) return;
    el.profileDlcFile.value = '';
    if (file.size > DLC_MAX_FILE) { setProfileMessage('That is not a DLC file for this game.', true); return; }
    const result = await addDlcFile(await file.text());
    if (result.ok) setProfileMessage(`${DLC_CATALOG[result.dlc].name} is on this account. Turn it on during a run from the pause menu.`);
    else setProfileMessage(result.error, true);
  }

  // The Cave Entrance minecart leads into the Frozen Abyss. It is hidden until the DLC is on.
  function minecartHere() { return !!(level && level.minecart && level.id === DLC_CATALOG['frozen-abyss'].entrance); }

  function useMinecart() {
    const id = 'frozen-abyss', entry = DLC_CATALOG[id];
    if (state.mode !== 'playing' || !minecartHere() || !dlcAvailable(id)) return false;
    if (Math.hypot(player.x - level.minecart.x, player.y - level.minecart.y) > 2.5 * TS) {
      showToast('Walk closer to the minecart.');
      return false;
    }
    pauseGame(true);
    requestSaveConfirmation('Ride the minecart?',
      `${entry.name} is a DLC area. Once you enter it, you cannot turn it off for this run. Proceed?`,
      'Proceed',
      () => { resumeGame(); enterLevel(entry.area, `Riding the minecart into ${entry.name}.`); },
      null, () => resumeGame());
    return true;
  }

  function drawMinecart(ox, oy) {
    if (!minecartHere() || !dlcAvailable('frozen-abyss')) return;
    const x = level.minecart.x + ox, y = level.minecart.y + oy;
    ctx.save();
    ctx.strokeStyle = '#7d8a98'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 18, y + 9); ctx.lineTo(x + 18, y + 3);
    ctx.moveTo(x - 18, y + 14); ctx.lineTo(x + 18, y + 8);
    ctx.stroke();
    ctx.fillStyle = '#9fb7c9'; ctx.strokeStyle = '#e6f4ff'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 12, y - 6); ctx.lineTo(x + 12, y - 6); ctx.lineTo(x + 9, y + 6); ctx.lineTo(x - 9, y + 6);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e6f8ff'; ctx.fillRect(x - 6, y - 3, 4, 2);
    ctx.restore();
    if (Math.hypot(player.x - level.minecart.x, player.y - level.minecart.y) <= 4 * TS) {
      ctx.save();
      ctx.textAlign = 'center'; ctx.font = '800 11px ui-rounded, system-ui, sans-serif';
      ctx.fillStyle = '#e6f8ff'; ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
      ctx.fillText('F / tap · ride to the Frozen Abyss', x, y - 22);
      ctx.restore();
    }
  }

  /* ------------------------------------------------------------ achievements
     Achievements unlock cosmetics. Progress belongs to the account: on the
     server for cloud accounts, otherwise in the account record on this device.
     Progress only grows: unlocks and cosmetics are never removed. Run counters
     (pickaxes broken, enemies defeated on this stage) reset on a new run, a stage
     change, a death or leaving the game. A save records them, so reloading a save
     cannot reset them. */
  const ACHIEVEMENTS = [
    { id: 'first-pickaxe', name: 'I yearned for the mines...', trigger: 'Craft your first pickaxe' },
    { id: 'yeehaw', name: 'YEEEEHAW!', trigger: 'Defeat a Prospector', reward: 'cowboy-hat' },
    { id: 'kablooie', name: 'Kablooie!', trigger: "Die to a Prospector's Dynamite" },
    { id: 'hammer-time', name: 'Hammer Time!', trigger: 'Craft a smashing weapon' },
    { id: 'round-table', name: 'Knight of the Round Table', trigger: 'Craft a slashing weapon' },
    { id: 'kabob', name: 'Kabob', trigger: 'Craft a piercing weapon' },
    { id: 'getting-dizzy', name: 'Getting Dizzy?', trigger: 'Reach Stage 7' },
    { id: 'hardcore-miner', name: 'Hardcore Miner', trigger: 'Break 5 pickaxes in one run', reward: 'miner-hat' },
    { id: 'notoriety', name: 'Notoriety', trigger: 'Defeat 10 enemies on one stage without leaving or dying', reward: 'mafia-shades' },
    { id: 'dep-dark', name: 'Dep Dark', trigger: 'Defeat the Warden of Darkness' },
    { id: 'who-you-gonna-call', name: 'Who you gonna call?', trigger: 'Defeat a Ghost less than 30 seconds after it spawns', hidden: true, reward: 'ghostbuster-uniform' },
    { id: 'kick-while-down', name: "Way to kick a man while he's down", trigger: 'Defeat a Golem or any of its variants while it is deactivated' },
    { id: 'hot-feet', name: 'Hot Feet', trigger: 'Die to a Magma Puddle' },
    { id: 'ultimate-transformation', name: 'Ultimate Transformation', trigger: 'Defeat the Warden of Magma and unlock the Scorching Evolution ability' },
    { id: 'down-with-the-beast', name: 'Down with the Beast', trigger: 'Kill a Magma Serpent', reward: 'magma-serpent-hat' },
  ];
  const COSMETICS = {
    'cowboy-hat': { name: 'Cowboy Hat', slot: 'head' },
    'miner-hat': { name: 'Special Miner Hat', slot: 'head' },
    'magma-serpent-hat': { name: 'Magma Serpent Hat', slot: 'head' },
    'mafia-shades': { name: 'Mafia Shades', slot: 'face' },
    'ghostbuster-uniform': { name: 'Ghostbuster Uniform', slot: 'outfit' },
  };
  const COSMETIC_SLOTS = ['head', 'face', 'outfit'];

  function emptyAchievementProgress() { return { unlocked: {}, cosmetics: [], equipped: {} }; }
  function freshAchRun() { return { pickaxesBroken: 0, stageKills: 0 }; }

  let achProgress = emptyAchievementProgress(); // the signed-in account's, or this session's while signed out
  let achAccountKey = null;                     // which account achProgress belongs to (null = signed out)
  let achRun = freshAchRun();
  let achSaveCount = 0;                         // newest save wins; older replies never clear a newer on-device copy
  let achDeathCause = null;                     // set around a hit that can kill: 'dynamite' or 'magmaPuddle'

  // Reads a progress record defensively: a damaged record should not break the game.
  function normalizeAchievementProgress(p) {
    const source = p && typeof p === 'object' ? p : {};
    return {
      unlocked: source.unlocked && typeof source.unlocked === 'object' ? source.unlocked : {},
      cosmetics: Array.isArray(source.cosmetics) ? source.cosmetics : [],
      equipped: source.equipped && typeof source.equipped === 'object' ? source.equipped : {},
    };
  }

  // Combines two records. Unlocks keep their earliest time. An item worn must still be owned and in its slot.
  function mergeAchievementProgress(base, extra) {
    const a = normalizeAchievementProgress(base), b = normalizeAchievementProgress(extra);
    const unlocked = { ...a.unlocked };
    for (const [id, when] of Object.entries(b.unlocked)) {
      if (!unlocked[id] || Date.parse(when) < Date.parse(unlocked[id])) unlocked[id] = when;
    }
    const cosmetics = [...new Set([...a.cosmetics, ...b.cosmetics])].filter((id) => Object.hasOwn(COSMETICS, id));
    const equipped = {};
    for (const slot of COSMETIC_SLOTS) {
      const pick = Object.hasOwn(b.equipped, slot) ? b.equipped[slot] : a.equipped[slot];
      if (pick && cosmetics.includes(pick) && COSMETICS[pick].slot === slot) equipped[slot] = pick;
    }
    return { unlocked, cosmetics, equipped };
  }

  // A copy kept on this device until the server confirms it, so an unlock survives a failed save.
  // The cache holds the last progress the account server confirmed, so the panel still shows it when the server cannot answer.
  const PENDING_ACHIEVEMENTS_KEY = 'cuddly-train.achievements-pending.v1';
  const CACHED_ACHIEVEMENTS_KEY = 'cuddly-train.achievements-cache.v1';
  function writeAchievementCopy(storageKey, id, progress) {
    try {
      if (storageAvailable()) window.localStorage.setItem(storageKey, JSON.stringify({ id, progress }));
    } catch (err) { /* storage full or blocked: the server copy is still tried */ }
  }
  function readAchievementCopy(storageKey, id) {
    try {
      if (!storageAvailable()) return null;
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return null;
      const entry = JSON.parse(raw);
      return entry && entry.id === id ? normalizeAchievementProgress(entry.progress) : null;
    } catch (err) { return null; }
  }
  // Clears a copy only when it still holds exactly what the server just confirmed, so a newer unlock is never lost.
  function clearAchievementCopy(storageKey, id, confirmedJson) {
    try {
      const raw = storageAvailable() ? window.localStorage.getItem(storageKey) : null;
      if (!raw) return;
      const entry = JSON.parse(raw);
      if (entry.id === id && JSON.stringify(entry.progress) === confirmedJson) window.localStorage.removeItem(storageKey);
    } catch (err) { /* nothing to clear */ }
  }
  const writePendingAchievements = (id, progress) => writeAchievementCopy(PENDING_ACHIEVEMENTS_KEY, id, progress);
  const readPendingAchievements = (id) => readAchievementCopy(PENDING_ACHIEVEMENTS_KEY, id);
  const clearPendingAchievements = (id, json) => clearAchievementCopy(PENDING_ACHIEVEMENTS_KEY, id, json);

  function persistAchievements() {
    if (!account) return;
    if (account.cloud) {
      const key = account.id;
      writePendingAchievements(key, achProgress);
      if (!cloudToken) return;
      const save = ++achSaveCount;
      const sentJson = JSON.stringify(achProgress);
      cloudRequest('/progress', { method: 'PUT', body: { progress: JSON.parse(sentJson) } })
        .then((data) => {
          if (save === achSaveCount) clearPendingAchievements(key, sentJson);
          if (achAccountKey !== key) return;
          achProgress = mergeAchievementProgress(achProgress, data.progress);
          writeAchievementCopy(CACHED_ACHIEVEMENTS_KEY, key, data.progress);
          refreshAchievementUI();
        })
        .catch((err) => {
          if (achAccountKey !== key) return;
          showToast(`Achievements are only saved on this device for now: ${err.message}`, 5);
        });
      return;
    }
    try {
      const list = readAccountStore();
      const record = list.find((entry) => entry.id === account.id);
      if (!record) return;
      record.progress = achProgress;
      writeAccountStore(list);
    } catch (err) {
      // Blocked or full storage: the unlock still holds for this session.
    }
  }

  // Runs whenever the signed-in account changes. An account loads its own progress.
  // Progress made while signed out joins the first account that signs in.
  function syncAchievementAccount() {
    const key = account ? account.id : null;
    if (key === achAccountKey) return;
    const carry = achAccountKey === null ? achProgress : emptyAchievementProgress();
    achAccountKey = key;
    if (!account) {
      achProgress = emptyAchievementProgress();
      refreshAchievementUI();
      return;
    }
    if (account.cloud) {
      achProgress = mergeAchievementProgress(emptyAchievementProgress(), carry);
      refreshAchievementUI();
      if (!cloudToken) return;
      cloudRequest('/progress')
        .then((data) => {
          if (achAccountKey !== key) return;
          const pending = readPendingAchievements(key);
          achProgress = mergeAchievementProgress(mergeAchievementProgress(data.progress, carry), pending || emptyAchievementProgress());
          writeAchievementCopy(CACHED_ACHIEVEMENTS_KEY, key, data.progress);
          refreshAchievementUI();
          if (pending || (carry.unlocked && Object.keys(carry.unlocked).length)) persistAchievements();
        })
        .catch((err) => {
          if (achAccountKey !== key) return;
          // Show what this device last knew, plus anything not yet sent, instead of an empty panel.
          const cached = readAchievementCopy(CACHED_ACHIEVEMENTS_KEY, key);
          const pending = readPendingAchievements(key);
          achProgress = mergeAchievementProgress(mergeAchievementProgress(achProgress, cached || emptyAchievementProgress()), pending || emptyAchievementProgress());
          refreshAchievementUI();
          showToast(`Could not load your achievements from the account server: ${err.message}`, 5);
        });
      return;
    }
    const record = readAccountStore().find((entry) => entry.id === key);
    achProgress = mergeAchievementProgress(record ? record.progress : null, carry);
    refreshAchievementUI();
    persistAchievements();
  }

  function unlockAchievement(id) {
    const def = ACHIEVEMENTS.find((entry) => entry.id === id);
    if (!def || achProgress.unlocked[id]) return false;
    achProgress.unlocked[id] = new Date().toISOString();
    if (def.reward && !achProgress.cosmetics.includes(def.reward)) {
      achProgress.cosmetics.push(def.reward);
      const slot = COSMETICS[def.reward].slot;
      if (!achProgress.equipped[slot]) achProgress.equipped[slot] = def.reward;
    }
    const reward = def.reward ? ` · ${COSMETICS[def.reward].name} unlocked` : '';
    showToast(`Achievement: ${def.name}${reward}${account ? '' : ' · sign in to keep it'}`, 4);
    persistAchievements();
    refreshAchievementUI();
    return true;
  }

  // Wears an unlocked cosmetic in its slot, or takes the slot's item off with null.
  function equipCosmetic(slot, id) {
    if (!COSMETIC_SLOTS.includes(slot)) return { ok: false, error: 'Unknown slot.' };
    if (id === null) {
      achProgress.equipped[slot] = null; // null tells the server to clear the slot, not keep the old item
    } else {
      if (!achProgress.cosmetics.includes(id) || COSMETICS[id].slot !== slot) return { ok: false, error: 'You have not unlocked that.' };
      achProgress.equipped[slot] = id;
    }
    persistAchievements();
    refreshAchievementUI();
    return { ok: true };
  }

  // Every enemy defeated on the current stage counts toward Notoriety.
  function countStageKill() {
    achRun.stageKills += 1;
    if (achRun.stageKills >= 10) unlockAchievement('notoriety');
  }

  function countPickaxeBreak() {
    achRun.pickaxesBroken += 1;
    if (achRun.pickaxesBroken >= 5) unlockAchievement('hardcore-miner');
  }

  function achievementsForCraft(job) {
    if (job.kind === 'pickaxe') unlockAchievement('first-pickaxe');
    else if (job.weaponClass === 'smashing') unlockAchievement('hammer-time');
    else if (job.weaponClass === 'slashing') unlockAchievement('round-table');
    else if (job.weaponClass === 'piercing') unlockAchievement('kabob');
  }

  function achievementRunForSave() {
    return achRun.pickaxesBroken || achRun.stageKills
      ? { pickaxesBroken: achRun.pickaxesBroken, stageKills: achRun.stageKills } : null;
  }

  function refreshAchievementUI() {
    if (!el.profileAchievements) return;
    el.profileAchievements.innerHTML = '';
    for (const def of ACHIEVEMENTS) {
      const when = achProgress.unlocked[def.id];
      const hidden = def.hidden && !when;
      const row = document.createElement('div');
      row.className = `dlc-row${when ? ' is-unlocked' : ''}`;
      const label = document.createElement('span');
      const reward = def.reward ? ` · Reward: ${COSMETICS[def.reward].name}` : '';
      label.textContent = `${when ? '✓ ' : ''}${hidden ? '???' : def.name} — ${hidden ? 'Hidden achievement' : def.trigger}${reward}`;
      row.appendChild(label);
      el.profileAchievements.appendChild(row);
    }
    const selects = { head: el.cosmeticHead, face: el.cosmeticFace, outfit: el.cosmeticOutfit };
    for (const slot of COSMETIC_SLOTS) {
      const select = selects[slot];
      if (!select) continue;
      select.innerHTML = '';
      const none = document.createElement('option');
      none.value = ''; none.textContent = 'None';
      select.appendChild(none);
      for (const id of achProgress.cosmetics) {
        if (COSMETICS[id].slot !== slot) continue;
        const option = document.createElement('option');
        option.value = id; option.textContent = COSMETICS[id].name;
        select.appendChild(option);
      }
      select.value = achProgress.equipped[slot] || '';
    }
  }

  // Cosmetics are drawn procedurally on the miner. The outfit is drawn under the head.
  function drawOutfitOverlay() {
    if (achProgress.equipped.outfit !== 'ghostbuster-uniform') return;
    ctx.fillStyle = '#c9c2a4';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-9, -7, 18, 15, 5);
    else ctx.rect(-9, -7, 18, 15);
    ctx.fill();
    ctx.fillStyle = '#7a1f1f'; ctx.fillRect(-9, -7, 18, 2.5);
    ctx.fillStyle = '#5c6b73'; ctx.fillRect(-2.5, -2, 5, 4);
  }

  function drawCosmeticHats() {
    const hat = achProgress.equipped.head;
    if (!hat) return;
    ctx.save();
    if (hat === 'cowboy-hat') {
      ctx.fillStyle = '#8b5a2b';
      ctx.beginPath(); ctx.ellipse(0, -14, 13, 3.4, 0, 0, TAU); ctx.fill();
      ctx.fillRect(-6, -24, 12, 10);
      ctx.fillStyle = '#3d2412'; ctx.fillRect(-6, -17, 12, 2.5);
    } else if (hat === 'miner-hat') {
      ctx.fillStyle = '#d7412f';
      ctx.beginPath(); ctx.arc(0, -13, 8.6, Math.PI, TAU); ctx.fill();
      ctx.fillRect(-8.6, -13, 17.2, 2.2);
      ctx.fillStyle = '#fff6d5'; ctx.beginPath(); ctx.arc(0, -17, 1.8, 0, TAU); ctx.fill();
    } else if (hat === 'magma-serpent-hat') {
      ctx.fillStyle = '#3a1a10'; ctx.fillRect(-7.5, -17, 15, 3);
      ctx.fillStyle = '#ff7a2a';
      ctx.beginPath(); ctx.moveTo(-7, -17); ctx.quadraticCurveTo(-14, -26, -9, -29); ctx.quadraticCurveTo(-8, -23, -4, -17); ctx.fill();
      ctx.beginPath(); ctx.moveTo(7, -17); ctx.quadraticCurveTo(14, -26, 9, -29); ctx.quadraticCurveTo(8, -23, 4, -17); ctx.fill();
    }
    ctx.restore();
  }

  function drawCosmeticFace() {
    if (achProgress.equipped.face !== 'mafia-shades') return;
    ctx.fillStyle = '#0d0d10';
    ctx.fillRect(-6.5, -12, 13, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)'; ctx.fillRect(-5, -11.2, 3, 1);
  }

  /* -------------------------------------------------------------- balance */

  const BALANCE = {
    playerMaxHp: 100,
    healingDelay: 4,
    healingInterval: 0.2, // one HP every fifth of a second after the delay
    healingAmount: 1,
    // A normal slime hits for 20, so five of them finish the player off.
    swordDamage: 10, // T1 sword damage
    swordDamageT2: 15,
    swordDamageT3: 30,
    swordDamageT4: 35,
    // Old saves can contain Golems armoured against the former 15% bonus.
    legacyMercuryMultiplier: 1.15,
    enemyPoisonMinDuration: 4, enemyPoisonMaxDuration: 8,
    enemyPoisonDamageFraction: 0.05, enemyPoisonSpeedMultiplier: 0.75,
    playerPoisonDuration: 10, playerPoisonTileDamage: 5,
    pickaxeReach: 2.2 * TS,
    swordCooldown: 0.36, // Slashing; Smashing takes double and Piercing half
    pickaxeCooldown: 0.3,
    swordRange: 72,
    swordArc: 1.15, // radians either side of the aim direction
    smashReach: 80, smashHalfWidth: 40, // Smashing: a square in front of the player
    pierceReach: 110, pierceHalfWidth: 10, // Piercing: a thin forward thrust
    playerSpeed: 170,
    playerRadius: 10,
    invulnerableTime: 0.9,
    slimeHp: 60,
    slimeDamage: 20,
    slimeSpeed: 54,
    slimeDetect: 4 * TS, // slimes notice you from 4 tiles away
    tinyDetect: 2 * TS, // tiny slimes are much shorter sighted
    slimeRadius: 14,
    tinyHp: 30,
    tinyDamage: 10,
    tinySpeed: 82,
    tinyRadius: 9,
    largeSlimeHp: 120,
    largeSlimeDamage: 40,
    largeSlimeSpeed: 27,
    largeSlimeDetect: 6 * TS,
    largeSlimeRadius: 20,
    maxSlimes: 11,
    slimeSpawnEvery: 2.2,
    maxLargeSlimes: 5,
    largeSlimeSpawnEvery: 3.8,
    spiderHp: 30,
    spiderDamage: 5,
    spiderSpeed: 120,
    spiderDetect: 5 * TS,
    spiderRadius: 10,
    spiderAttackEvery: 0.4,
    spiderHitInvulnerability: 0.3,
    crabockHp: 90, crabockSpeed: 72, crabockRadius: 13,
    venomSpiderHp: 315,
    maxSpiders: 8,
    spiderSpawnEvery: 2.8,
    golemHp: 200, // doubled base; armour is doubled too
    golemDamage: 45,
    golemSpeed: 42,
    mercuryGolemHp: 160,
    mercuryGolemDamage: 55,
    mercuryGolemSpeed: 60,
    golemDetect: 6 * TS,
    golemRadius: 21,
    golemMoveLimit: 10 * TS,
    ancientGolemHp: 490, ancientGolemMoveLimit: 20 * TS,
    // Magma Golem: sixteen Titanium Sword hits (35 each). It rests after 30 tiles.
    magmaGolemHp: 540, magmaGolemMoveLimit: 30 * TS,
    // Magma pools: three obsidian-pickaxe hits to collect; wading costs 25 HP per second.
    magmaPoolHits: 3, magmaWadeDamage: 25,
    // Charred Skeleton Prospector: a fire bomb hits for 10 on landing, leaves a 3x3 fire
    // zone for 5 seconds that burns 5 HP per second, and is thrown at disabled Magma Golems within 8 tiles.
    fireBombDamage: 10, fireTickDamage: 5, fireZoneDuration: 5, charredGolemThrowRange: 8 * TS,
    // Magma Serpent: a fifteen-tile, two-tile-wide roamer that phases through walls.
    // Its roaming speed is an assumption (the spec gives none).
    // The body is 15 tiles long, split into pieces, and bends as the head turns.
    serpentLength: 15 * TS, serpentHalfWidth: TS, serpentSpeed: 2 * TS, serpentTouchDamage: 100,
    serpentHp: 150, transformMax: 100, transformMineGain: 1, transformHitGain: 4,
    transformDrain: 5, dashDistance: 200, dashSpeed: 1000, dashHitRadius: 28, dashCooldown: 0.6,
    dashMeterCost: 10, bossDashDamage: 75, fistHookCooldown: 0.35, fistSlamCooldown: 0.7, fistSlamRadius: 90,
    igniteChance: 0.25, igniteFraction: 0.1, igniteMin: 3, igniteMax: 10,
    serpentTurnRate: 2.4, serpentRetargetMin: 1.2, serpentRetargetMax: 2.5,
    serpentPieces: 5, serpentTrailSpacing: TS / 2,
    // A Magma Golem a serpent runs into is reactivated into a frenzy: twice as fast,
    // unable to deactivate. When it ends the golem is disabled for twice the usual time.
    golemFrenzyTime: 15, golemFrenzySpeed: 2, golemFrenzyDisabledMultiplier: 2,
    // Cinder Scorpion: thirteen Titanium Sword hits (35 each). Pincers hit
    // hard but slowly; the tail is lighter, quicker, and reaches three tiles.
    scorpionHp: 455, scorpionSpeed: 100, scorpionRadius: 12, scorpionDetect: 5 * TS,
    scorpionPincerDamage: 20, scorpionPincerEvery: 1.1,
    scorpionTailDamage: 8, scorpionTailEvery: 0.6, scorpionTailRange: 3 * TS, scorpionTailArc: 0.9,
    scorpionHitInvulnerability: 0.3, maxScorpions: 6, scorpionSpawnEvery: 4.2,
    golemDisabledTime: 3,
    maxGolems: 5,
    golemSpawnEvery: 4.8,
    moleHp: 60,
    moleDamage: 20,
    moleSpeed: 63,
    moleDetect: 5 * TS,
    moleRadius: 13,
    maxMoles: 5,
    moleSpawnEvery: 4,
    moleBreakChance: 0.1,
    prospectorHp: 90,
    skeletonProspectorHp: 420, skeletonProspectorSpeed: 90,
    prospectorRadius: 11,
    prospectorDetect: 4 * TS,
    prospectorMineTime: 1.1,
    prospectorMeleeRange: 32,
    maxProspectors: 6,
    prospectorSpawnEvery: 4,
    dynamiteFuse: 2, // seconds on the ground before detonation
    dynamiteFlight: 0.38,
    dynamiteThrowCooldown: 8,
    ghostHp: 175, // five T4 sword hits; immune to Mercury poison
    ghostDamage: 10,
    ghostWanderSpeed: 26,
    ghostChaseSpeed: 112,
    ghostDetect: 4 * TS,
    ghostRadius: 13,
    ghostDashDistance: 3 * TS,
    ghostDashCooldown: 7,
    ghostSpawnEvery: 6,
    maxNaturalGhosts: 8,
    maxGhosts: 18,
    graveDiggerHp: 210, // six unenhanced T4 sword hits
    graveDiggerDamage: 16,
    graveDiggerSpinDamage: 60,
    graveDiggerSpeed: 84,
    graveDiggerDetect: 4 * TS,
    graveDiggerRadius: 12,
    graveDiggerSpinWindup: 0.7,
    graveDiggerSpinCooldown: 8,
    graveDiggerDigWindup: 1.2,
    graveDiggerDigCooldown: 15,
    maxGraveDiggers: 5,
    graveDiggerSpawnEvery: 8,
    infectedSkeletonHp: 210, // six unenhanced T4 sword hits
    skeletonHp: 315, // nine unenhanced T4 hits
    infectedSkeletonRadius: 11,
    infectedSkeletonSpeed: 70,
    infectedSkeletonDetect: 4 * TS,
    infectedSkeletonPreferredDistance: 2.7 * TS,
    infectedSkeletonEmergeTime: 0.7,
    infectedSkeletonThrowCooldown: 2.4,
    infectedSkeletonSpawnEvery: 7,
    maxInfectedSkeletons: 8,
    boneDamage: 15,
    boneSpeed: 190,
    boneRadius: 4,
    boneLifetime: 2.5,
    wardenHp: 3500, // 100 unenhanced T4 sword hits
    wardenRadius: 28, wardenWalkSpeed: 50, wardenChargeSpeed: 290,
    wardenChargeLength: 9 * TS, wardenChargeWidth: 64, wardenChargeDamage: 40,
    wardenSlamLength: 126, wardenSlamWidth: 122, wardenSlamDamage: 45,
    wardenSpikeLength: 11 * TS, wardenSpikeWidth: 64,
    wardenSpikeDamage: 12, wardenSpikeTick: 0.65,
    wardenSwordRange: 10 * TS, wardenSwordSpeed: 220, wardenSwordSpeedPhase3: 340, wardenSwordDamage: 30,
    wardenBeamLength: 29 * TS, wardenBeamWidth: 50, wardenBeamDamage: 50,
    shrineGolemMultiplier: 3, shrineGolemRadius: 32, shrineRespawnTime: 20,
    voidPowerDuration: 8, voidPowerCooldown: 20, voidPowerMultiplier: 1.5,
  };

  /* ------------------------------------------------------------- elements */

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const stage = document.getElementById('stage');

  const el = {
    hud: document.getElementById('hud'),
    hpFill: document.getElementById('hp-fill'),
    hpText: document.getElementById('hp-text'),
    poisonStatus: document.getElementById('poison-status'),
    wardenHud: document.getElementById('warden-hud'),
    wardenHpFill: document.getElementById('warden-hp-fill'),
    wardenPhase: document.getElementById('warden-phase'),
    wardenName: document.getElementById('warden-name'),
    transformHud: document.getElementById('transform-hud'),
    transformFill: document.getElementById('transform-fill'),
    transformStatus: document.getElementById('transform-status'),
    voidPower: document.getElementById('void-power'),
    voidStatus: document.getElementById('void-status'),
    stageName: document.getElementById('stage-name'),
    areaBanner: document.getElementById('area-banner'),
    areaKicker: document.getElementById('area-kicker'),
    areaSubtitle: document.getElementById('area-subtitle'),
    dock: document.getElementById('dock'),
    toolbelt: document.getElementById('toolbelt'),
    bag: document.getElementById('bag'),
    bagPage: document.getElementById('bag-page'),
    bagPageLabel: document.getElementById('bag-page-label'),
    inventoryOpen: document.getElementById('inventory-open'),
    inventoryMenu: document.getElementById('inventory-menu'),
    inventoryClose: document.getElementById('inventory-close'),
    inventoryGrid: document.getElementById('inventory-grid'),
    inventoryDetail: document.getElementById('inventory-detail'),
    inventoryEquip: document.getElementById('inventory-equip'),
    inventoryDiscard: document.getElementById('inventory-discard'),
    inventoryCancelDiscard: document.getElementById('inventory-cancel-discard'),
    equipPickaxe: document.getElementById('equip-pickaxe'),
    equipSword: document.getElementById('equip-sword'),
    toast: document.getElementById('toast'),
    pauseBtn: document.getElementById('pause-btn'),
    mute: document.getElementById('mute'),
    menu: document.getElementById('menu'),
    howto: document.getElementById('howto'),
    howtoOpen: document.getElementById('howto-open'),
    howtoClose: document.getElementById('howto-close'),
    accountOpen: document.getElementById('account-open'),
    accountAvatar: document.getElementById('account-avatar'),
    accountLabel: document.getElementById('account-label'),
    accountPanel: document.getElementById('account'),
    accountTitle: document.getElementById('account-title'),
    accountForm: document.getElementById('account-form'),
    accountUsername: document.getElementById('account-username'),
    accountPassword: document.getElementById('account-password'),
    accountConfirm: document.getElementById('account-confirm'),
    accountConfirmRow: document.getElementById('account-confirm-row'),
    accountMessage: document.getElementById('account-message'),
    accountSubmit: document.getElementById('account-submit'),
    accountCancel: document.getElementById('account-cancel'),
    accountTabSignin: document.getElementById('account-tab-signin'),
    accountTabCreate: document.getElementById('account-tab-create'),
    profilePanel: document.getElementById('profile'),
    profileAvatar: document.getElementById('profile-avatar'),
    profileName: document.getElementById('profile-name'),
    profileSince: document.getElementById('profile-since'),
    profileUsername: document.getElementById('profile-username'),
    profileSaveName: document.getElementById('profile-save-name'),
    profileMessage: document.getElementById('profile-message'),
    profileSaves: document.getElementById('profile-saves'),
    profileSignout: document.getElementById('profile-signout'),
    profileDlcs: document.getElementById('profile-dlcs'),
    profileDlcAdd: document.getElementById('profile-dlc-add'),
    profileDlcFile: document.getElementById('profile-dlc-file'),
    pauseDlcs: document.getElementById('pause-dlcs'),
    profileDelete: document.getElementById('profile-delete'),
    profileDeleteRow: document.getElementById('profile-delete-row'),
    profileDeletePassword: document.getElementById('profile-delete-password'),
    profileDeleteConfirm: document.getElementById('profile-delete-confirm'),
    profileDeleteCancel: document.getElementById('profile-delete-cancel'),
    accountTagline: document.getElementById('account-tagline'),
    profileDone: document.getElementById('profile-done'),
    homeLogo: document.getElementById('home-logo'),
    homeShot: document.getElementById('home-shot'),
    pause: document.getElementById('pause'),
    station: document.getElementById('station'),
    stationPanel: document.getElementById('station-panel'),
    viewMelter: document.getElementById('view-melter'),
    viewForge: document.getElementById('view-forge'),
    viewStorage: document.getElementById('view-storage'),
    viewPress: document.getElementById('view-press'),
    viewTrader: document.getElementById('view-trader'),
    viewPolisher: document.getElementById('view-polisher'),
    polisherGems: document.getElementById('polisher-gems'),
    polisherHint: document.getElementById('polisher-hint'),
    traderGems: document.getElementById('trader-gems'),
    viewElevator: document.getElementById('view-elevator'),
    elevatorStatus: document.getElementById('elevator-status'),
    elevatorActivate: document.getElementById('elevator-activate'),
    elevatorFloors: document.getElementById('elevator-floors'),
    pressHint: document.getElementById('press-hint'),
    traderHint: document.getElementById('trader-hint'),
    tradeAxolotl: document.getElementById('trade-axolotl'),
    tradeAxolotlStatus: document.getElementById('trade-axolotl-status'),
    storageRows: document.getElementById('storage-rows'),
    storageHint: document.getElementById('storage-hint'),
    depositAll: document.getElementById('deposit-all'),
    withdrawAll: document.getElementById('withdraw-all'),
    slotFuel: document.getElementById('slot-fuel'),
    slotInput: document.getElementById('slot-input'),
    inputLabel: document.getElementById('input-label'),
    oreCopper: document.getElementById('ore-copper'),
    oreIron: document.getElementById('ore-iron'),
    oreSilver: document.getElementById('ore-silver'),
    oreTitanium: document.getElementById('ore-titanium'),
    oreBauxite: document.getElementById('ore-bauxite'),
    fuelGem: document.getElementById('fuel-gem'),
    fuelCount: document.getElementById('fuel-count'),
    inputGem: document.getElementById('input-gem'),
    inputCount: document.getElementById('input-count'),
    meltBtn: document.getElementById('melt-btn'),
    melterHint: document.getElementById('melter-hint'),
    forgePlace: document.getElementById('forge-place'),
    forgeJob: document.getElementById('forge-job'),
    forgeSlots: document.getElementById('forge-slots'),
    forgeMaterials: document.getElementById('forge-materials'),
    forgeTools: document.getElementById('forge-tools'),
    forgeGo: document.getElementById('forge-go'),
    forgeJobHint: document.getElementById('forge-job-hint'),
    forgeCanvas: document.getElementById('forge-canvas'),
    forgeResult: document.getElementById('forge-result'),
    forgeResultIcon: document.getElementById('forge-result-icon'),
    forgeResultTitle: document.getElementById('forge-result-title'),
    forgeResultNote: document.getElementById('forge-result-note'),
    profileAchievements: document.getElementById('profile-achievements'),
    cosmeticHead: document.getElementById('cosmetic-head'),
    cosmeticFace: document.getElementById('cosmetic-face'),
    cosmeticOutfit: document.getElementById('cosmetic-outfit'),
    forgeMercury: document.getElementById('forge-mercury'),
    forgeMercuryCount: document.getElementById('forge-mercury-count'),
    upgradeMercury: document.getElementById('upgrade-mercury'),
    forgeHint: document.getElementById('forge-hint'),
    pickTier: document.getElementById('pickaxe-tier'),
    swordTier: document.getElementById('sword-tier'),
    over: document.getElementById('over'),
    overLine: document.getElementById('over-line'),
    overOre: document.getElementById('over-ore'),
    overSlimes: document.getElementById('over-slimes'),
    overMoles: document.getElementById('over-moles'),
    overProspectors: document.getElementById('over-prospectors'),
    overSpiders: document.getElementById('over-spiders'),
    overCrabocks: document.getElementById('over-crabocks'),
    overScorpions: document.getElementById('over-scorpions'),
    overGolems: document.getElementById('over-golems'),
    overGhosts: document.getElementById('over-ghosts'),
    overGraveDiggers: document.getElementById('over-grave-diggers'),
    overInfectedSkeletons: document.getElementById('over-infected-skeletons'),
    overSkeletons: document.getElementById('over-skeletons'),
    play: document.getElementById('play'),
    continueSave: document.getElementById('continue-save'),
    importSaveMenu: document.getElementById('import-save-menu'),
    importSavePause: document.getElementById('import-save-pause'),
    saveExit: document.getElementById('save-exit'),
    saveSlots: document.getElementById('save-slots'),
    pauseSlot: document.getElementById('pause-slot'),
    exportSave: document.getElementById('export-save'),
    saveFile: document.getElementById('save-file'),
    menuSaveStatus: document.getElementById('menu-save-status'),
    pauseSaveStatus: document.getElementById('pause-save-status'),
    saveConfirm: document.getElementById('save-confirm'),
    saveConfirmTitle: document.getElementById('save-confirm-title'),
    saveConfirmMessage: document.getElementById('save-confirm-message'),
    saveConfirmCancel: document.getElementById('save-confirm-cancel'),
    saveConfirmAccept: document.getElementById('save-confirm-accept'),
    resume: document.getElementById('resume'),
    again: document.getElementById('again'),
  };

  const coinUi = Object.fromEntries(Object.keys(COINS).map((kind) => [kind, {
    press: document.getElementById(`press-${kind}`),
    count: document.getElementById(`press-${kind}-count`),
    trade: document.getElementById(`trade-${kind}`),
    status: document.getElementById(`trade-${kind}-status`),
  }]));

  /* ---------------------------------------------------------------- audio */

  const Sound = {
    ctx: null,
    master: null,
    muted: false,

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.4;
        this.master.connect(this.ctx.destination);
      } catch (err) {
        // No audio available (blocked, sandboxed, or out of contexts). The game
        // carries on silently rather than refusing to start.
        this.ctx = null;
        this.master = null;
      }
    },

    setMuted(muted) {
      this.muted = muted;
      if (this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.4, this.ctx.currentTime, 0.02);
    },

    blip(freq, dur, { type = 'sine', gain = 0.1, to = null, delay = 0 } = {}) {
      if (!this.ctx || this.muted) return;
      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (to !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), t0 + dur);
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(env);
      env.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    },

    pickHit() { this.blip(rand(170, 230), 0.06, { type: 'square', gain: 0.05, to: 100 }); },
    rockBreak() { this.blip(115, 0.14, { type: 'sawtooth', gain: 0.07, to: 50 }); },
    oreBreak() {
      this.blip(520, 0.09, { type: 'triangle', gain: 0.07 });
      this.blip(780, 0.1, { type: 'sine', gain: 0.04, delay: 0.04 });
    },
    swing() { this.blip(320, 0.07, { type: 'triangle', gain: 0.045, to: 180 }); },
    swordHit() { this.blip(240, 0.09, { type: 'square', gain: 0.06, to: 120 }); },
    slimeDie() {
      this.blip(300, 0.16, { type: 'sine', gain: 0.07, to: 90 });
      this.blip(180, 0.2, { type: 'triangle', gain: 0.05, to: 70, delay: 0.03 });
    },
    moleDie() { this.blip(180, 0.18, { type: 'triangle', gain: 0.07, to: 65 }); },
    throwDynamite() { this.blip(430, 0.12, { type: 'triangle', gain: 0.045, to: 230 }); },
    explosion() {
      this.blip(110, 0.35, { type: 'sawtooth', gain: 0.13, to: 40 });
      this.blip(70, 0.3, { type: 'square', gain: 0.07, to: 35 });
    },
    hurt() {
      this.blip(200, 0.22, { type: 'sawtooth', gain: 0.1, to: 70 });
      this.blip(95, 0.18, { type: 'square', gain: 0.05, to: 50 });
    },
    stairs() { this.blip(400, 0.12, { type: 'triangle', gain: 0.06, to: 600 }); },
    pickup() { this.blip(680, 0.1, { type: 'sine', gain: 0.035, to: 920 }); },
    melt() {
      this.blip(220, 0.3, { type: 'sawtooth', gain: 0.06, to: 120 });
      this.blip(620, 0.18, { type: 'triangle', gain: 0.07, delay: 0.16, to: 880 });
    },
    forge() {
      [392, 523.25, 659.25, 880].forEach((f, i) =>
        this.blip(f, 0.2, { type: 'triangle', gain: 0.085, delay: i * 0.07 })
      );
      this.blip(140, 0.24, { type: 'square', gain: 0.05, to: 90 });
    },
  };

  /* ---------------------------------------------------------------- state */

  const state = {
    mode: 'menu', // menu | playing | paused | station | dead
    time: 0,
    areaIntro: 0,
    tool: 'pickaxe', // pickaxe | sword
    bagPage: 0, // which ten-slot bar is visible
    mercuryDiscovered: false, // revealed only after receiving the item
    elevatorUnlocked: false, // reactivated at Stage 7 or Home after reaching Stage 7
    wardenDefeated: false, // the Core is permanent for the current run
    magmaWardenDefeated: false, // the Warden of Magma falls once; its Boss Key is spawned then
    transformMeter: 0, transformTime: 0, // Scorching Evolution: the meter, and whether the Beast is out (1) or not (0)
    fistCombo: 0, fistKind: null, fistTotal: 1, dashCooldown: 0,
    voidPowerTime: 0,
    voidPowerCooldown: 0,
    dlcs: {}, // per run: { [dlcId]: { active, entered } }
    hp: BALANCE.playerMaxHp,
    healDelay: 0, // seconds remaining after the most recent damaging hit
    healProgress: 0, // progress toward the next one-HP tick
    poisonTime: 0, // Venom Spider poison remaining
    poisonDistance: 0, // actual distance travelled toward the next tile tick
    invuln: 0,
    cooldown: 0,
    shack: 0,
    oreHauled: 0,
    slimesSlain: 0,
    molesSlain: 0,
    prospectorsSlain: 0,
    spidersSlain: 0,
    crabocksSlain: 0,
    scorpionsSlain: 0,
    golemsSlain: 0,
    ghostsSlain: 0,
    graveDiggersSlain: 0,
    infectedSkeletonsSlain: 0,
    skeletonsSlain: 0,
    transitionLock: 0,
    swingDir: 0,
    swingDouble: false, // visual trail for the dagger's paired strikes
  };

  const player = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    faceX: 0,
    faceY: 1,
    aim: Math.PI / 2,
    walk: 0,
    hurtFlash: 0,
  };

  const camera = { x: 0, y: 0 };
  const pointer = { x: 0, y: 0, down: false, inside: false };
  const keys = new Set();

  const inventory = new Array(20).fill(null); // resource stacks or individual tools
  const equipment = { pickaxe: null, sword: null };
  // Chest holds resources, never individual tools with durability.
  const storage = Object.fromEntries(RESOURCE_ITEMS.map((item) => [item, 0]));
  const slimes = [];
  const moles = [];
  const spiders = [];
  const scorpions = [];
  const golems = [];
  const ghosts = [];
  const graveDiggers = [];
  const infectedSkeletons = [];
  let warden = null; // active only while the Stage 10 encounter is in progress
  let magmaWarden = null; // the Stage 20 boss; never saved, so an unfinished fight restarts
  let magmaFx = { shots: [], pools: [], blobs: [] };
  let transformSword = null; // the sword put away while Scorching Evolution lasts
  const particles = [];
  const floaters = [];
  const melterBursts = [];

  const levels = {};
  let level = null;
  // Loading on Stage 13's newly revealed stair must not immediately move the
  // player to another floor. Require them to step off and onto it again.
  let resumedStage13Exit = false;

  // The top slot holds one ore type at a time; the bottom slot holds coal.
  const melter = { coal: 0, copper: 0, iron: 0, silver: 0, titanium: 0, bauxite: 0, selectedOre: 'copper' };
  // Copper is always accepted; other denominations unlock only when pressed.
  const traderUnlocked = { copper: true, silver: false, gold: false, aluminum: false };

  let W = 0;
  let H = 0;

  /* ---------------------------------------------------------------- levels */

  function makeLevel(id, name, w, h, isBase) {
    return {
      id,
      name,
      w,
      h,
      isBase,
      tiles: new Uint8Array(w * h).fill(WALL),
      stalagmites: new Set(), // "x,y" -> a mineable formation on a FLOOR tile
      damage: new Map(), // "x,y" -> hits already taken
      decor: [],
      graves: [], // non-blocking gravestones used by the haunted enemies
      elevators: [], // floor-level lift entrances beside the stairs
      pickups: [], // uncollected drops stay in their own level
      prospectors: [], // their collected ore remains with them between visits
      serpents: [], // Magma Serpents roam their own level and never chase the player
      dynamites: [],
      explosions: [],
      boneProjectiles: [],
      spawn: { x: 0, y: 0 },
      stairsDown: null,
      stairsUp: null,
      downTarget: null,
      upTarget: null,
      slimeTimer: 0,
      moleTimer: 0,
      spiderTimer: 0,
      scorpionTimer: 0,
      golemTimer: 0,
      prospectorTimer: 0,
      ghostTimer: 0,
      graveDiggerTimer: 0,
      infectedSkeletonTimer: 0,
      shrineActivated: false,
      shrineCooldown: 0,
    };
  }

  // One lift beside the arrival stairs on each floor; Home has only down stairs.
  // Elevators are fixtures, not solid tiles, so they never replace saved ore.
  function placeElevators(lv) {
    lv.elevators = [];
    const stairs = lv.isBase ? lv.stairsDown : lv.stairsUp;
    if (!stairs) return;
    // The spiral's entrance is approached from the west; its western side
    // keeps the lift within reach of that area's regular arrival position.
    const sides = lv.id === 'stage7' ? [[-1, 0], [1, 0], [0, -1], [0, 1]] :
      [[1, 0], [-1, 0], [0, -1], [0, 1]];
    const avoidsProps = (tx, ty) => {
      const x = (tx + 0.5) * TS, y = (ty + 0.5) * TS;
      return !lv.decor.some((d) => Math.hypot(x - d.x, y - d.y) < 23) &&
        !(lv.stations || []).some((s) => Math.hypot(x - s.x, y - s.y) < 40) &&
        (!lv.pedestal || Math.hypot(x - lv.pedestal.x, y - lv.pedestal.y) >= 40) &&
        (!lv.golemShrine || Math.hypot(x - lv.golemShrine.x, y - lv.golemShrine.y) >= 40);
    };
    const usable = (tx, ty, requireReset, avoidProps) => {
      if (tx <= 0 || ty <= 0 || tx >= lv.w - 1 || ty >= lv.h - 1 || isSolidInLevel(lv, tx, ty)) return false;
      const at = idx(lv, tx, ty);
      if ([STAIRS_UP, STAIRS_DOWN].includes(lv.tiles[at]) || (avoidProps && !avoidsProps(tx, ty))) return false;
      if (requireReset && lv.originalTiles && (TILES[lv.originalTiles[at]].solid ||
          [STAIRS_UP, STAIRS_DOWN].includes(lv.originalTiles[at]) ||
          (lv.originalStalagmites && lv.originalStalagmites.has(tileKey(tx, ty))))) return false;
      return true;
    };
    const reachable = reachableOnEntry(lv);
    const resetView = lv.originalTiles ? { ...lv, tiles: lv.originalTiles,
      stalagmites: lv.originalStalagmites || new Set() } : lv;
    const resetReachable = resetView === lv ? reachable : reachableOnEntry(resetView);
    let spot = sides.map(([dx, dy]) => ({ tx: stairs.tx + dx, ty: stairs.ty + dy }))
      .find(({ tx, ty }) => usable(tx, ty, true, true) &&
        reachable[idx(lv, tx, ty)] && resetReachable[idx(lv, tx, ty)]);
    if (!spot) {
      // Unusual old saves may have blocked or isolated neighbors. Find the
      // nearest safe floor without altering terrain or rejecting the save.
      for (const [requireReset, avoidProps, requireRoute] of
          [[true, true, true], [true, false, true], [false, false, true], [false, false, false]]) {
        let bestDistance = Infinity;
        for (let ty = 1; ty < lv.h - 1; ty++) for (let tx = 1; tx < lv.w - 1; tx++) {
          const at = idx(lv, tx, ty), distance = Math.abs(tx - stairs.tx) + Math.abs(ty - stairs.ty);
          if (distance >= bestDistance || (requireRoute && !reachable[at]) ||
              (requireReset && !resetReachable[at]) || !usable(tx, ty, requireReset, avoidProps)) continue;
          bestDistance = distance; spot = { tx, ty };
        }
        if (spot) break;
      }
    }
    // A completely sealed legacy layout can still use F at its stair; a normal
    // map always has an unobstructed neighboring tile.
    if (!spot) spot = { tx: stairs.tx, ty: stairs.ty };
    lv.elevators.push({ ...spot, x: (spot.tx + 0.5) * TS, y: (spot.ty + 0.5) * TS });
  }

  // Exit covers blend in with the ordinary rock of their floor. The original
  // snapshot is updated when a cover is mined, so that particular tile never
  // returns on re-entry while all the surrounding terrain still resets.
  function exitCoverTile(lv) {
    if (lv.id === 'stage9' || lv.id === 'stage10') return DARKSTONE;
    if (lv.id === 'stage12') return MOSSY_STONE;
    if (lv.id === 'stage13' || lv.id === 'stage16' || lv.id === 'stage18') return BASALT;
    return STONE;
  }

  // Older Ancient Mine saves can have any naturally generated ore in the
  // new exit position. Keep that ore (and its mining damage) as the cover.
  function isMineableExitCover(tile) {
    return !!(TILES[tile] && TILES[tile].solid && TILES[tile].hits);
  }

  function isCoveredExit(lv, tx, ty) {
    return !!(lv.stairsDown && lv.originalTiles && tx === lv.stairsDown.tx && ty === lv.stairsDown.ty &&
      lv.originalTiles[idx(lv, tx, ty)] !== STAIRS_DOWN);
  }

  // Each exit is worked into its own room: a rock face, tunnel end, masonry
  // pier, or natural outcrop. Rows are [y offset, first x offset, last x offset]
  // from the existing stair position. The north side stays open for arrivals.
  const EXIT_OUTCROPS = {
    stage1: [[0, -1, -1], [0, 1, 1], [1, -2, 2], [2, -2, 2], [3, -1, 1]],
    stage2: [[-1, 1, 2], [0, 1, 3], [1, 0, 3]],
    stage3: [[0, -1, -1], [0, 1, 1], [1, -1, 1], [2, -2, 2], [3, -2, 2], [4, -2, 2]],
    stage4: [[0, -1, -1], [0, 1, 1], [1, -1, 1], [2, -1, 1], [3, -1, 1], [4, -2, 2], [5, -2, 2]],
    stage5: [[0, -1, -1], [0, 1, 1], [1, -1, 1], [2, -1, 1], [3, -1, 1], [4, -2, 2], [5, -2, 2]],
    stage6: [[-1, 1, 3], [0, 1, 3], [1, 0, 3], [2, 1, 3]],
    stage7: [[-1, 1, 2], [0, 1, 2], [1, 1, 2]],
    stage8: [[-1, 1, 2], [0, 1, 3], [1, 0, 3]],
    stage9: [[-1, 1, 3], [0, 1, 5], [1, 0, 5], [2, 2, 4]],
    stage10: [[-3, -1, 2], [-2, -1, 2], [-1, 1, 2], [0, 1, 2]],
    stage11: [[-2, 6, 6], [-1, 2, 7], [0, 1, 7], [1, 1, 7], [2, 4, 6]],
    stage12: [[-2, 2, 6], [-1, 1, 6], [0, 1, 6], [1, 0, 0]],
    // The Ancient Mine's southern gallery already ends in a natural rock wall.
    stage13: [[0, -2, -1], [0, 1, 2], [1, -2, 2], [2, -1, 1]],
  };
  const SPIRAL_SEAM_OUTCROP = [{ tx: 36, ty: 35 }, { tx: 36, ty: 36 }];

  function exitOutcropCells(lv) {
    if (!lv.stairsDown || !EXIT_OUTCROPS[lv.id]) return [];
    const result = [];
    for (const [dy, left, right] of EXIT_OUTCROPS[lv.id]) {
      for (let dx = left; dx <= right; dx++) {
        const tx = lv.stairsDown.tx + dx, ty = lv.stairsDown.ty + dy;
        if (tx > 0 && ty > 0 && tx < lv.w - 1 && ty < lv.h - 1) result.push({ tx, ty });
      }
    }
    return result;
  }

  function shapeExitOutcrop(lv) {
    lv.exitOutcropAdded = new Set();
    for (const { tx, ty } of exitOutcropCells(lv)) {
      const cell = idx(lv, tx, ty);
      if (lv.tiles[cell] !== FLOOR) continue;
      lv.tiles[cell] = WALL;
      lv.exitOutcropAdded.add(cell);
    }
  }

  function captureOriginalTiles(lv) {
    // Neighboring face tiles use the same ordinary rock as the cover. Deeper
    // tiles retain the area's naturally seeded ore and wall materials.
    if (lv.stairsDown && lv.exitOutcropAdded) {
      const { tx, ty } = lv.stairsDown;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const cell = idx(lv, tx + dx, ty + dy);
        if (lv.exitOutcropAdded.has(cell)) lv.tiles[cell] = exitCoverTile(lv);
      }
    }
    placeElevators(lv);
    if (lv.stairsDown && !lv.isBase) lv.tiles[idx(lv, lv.stairsDown.tx, lv.stairsDown.ty)] = exitCoverTile(lv);
    lv.originalTiles = lv.tiles.slice();
    lv.originalStalagmites = new Set(lv.stalagmites);
    return lv;
  }

  const idx = (lv, tx, ty) => ty * lv.w + tx;
  const inBounds = (lv, tx, ty) => tx >= 0 && ty >= 0 && tx < lv.w && ty < lv.h;

  function getTile(tx, ty) {
    if (!inBounds(level, tx, ty)) return WALL;
    return level.tiles[idx(level, tx, ty)];
  }

  function setTile(tx, ty, id) {
    if (!inBounds(level, tx, ty)) return;
    level.tiles[idx(level, tx, ty)] = id;
  }

  const tileKey = (tx, ty) => `${tx},${ty}`;

  function isSolidInLevel(lv, tx, ty) {
    if (!inBounds(lv, tx, ty)) return true;
    return !!TILES[lv.tiles[idx(lv, tx, ty)]].solid || lv.stalagmites.has(tileKey(tx, ty));
  }

  function isSolid(tx, ty) {
    return isSolidInLevel(level, tx, ty);
  }

  function carveRect(lv, x, y, w, h, id = FLOOR) {
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        if (tx > 0 && ty > 0 && tx < lv.w - 1 && ty < lv.h - 1) {
          lv.tiles[idx(lv, tx, ty)] = id;
        }
      }
    }
  }

  function carveCorridor(lv, x1, y1, x2, y2) {
    const loX = Math.min(x1, x2);
    const hiX = Math.max(x1, x2);
    const loY = Math.min(y1, y2);
    const hiY = Math.max(y1, y2);
    carveRect(lv, loX, loY, hiX - loX + 1, 2, FLOOR);
    carveRect(lv, loX, loY, 2, hiY - loY + 2, FLOOR);
  }

  // ---- Home Base -----------------------------------------------------------

  function buildHome() {
    // Expand east and south while keeping the old stairs and spawn in place,
    // so a player loaded from an earlier Home Base is never displaced.
    const lv = makeLevel('home', 'Home Base', 27, 17, true);
    carveRect(lv, 2, 2, 23, 13, FLOOR);

    lv.stairsDown = { tx: 9, ty: 9 };
    lv.downTarget = 'stage1';
    lv.tiles[idx(lv, 9, 9)] = STAIRS_DOWN;
    lv.spawn = { x: 9.5 * TS, y: 6.5 * TS };

    lv.stations = [
      { kind: 'melter', x: 4.2 * TS, y: 4.4 * TS },
      { kind: 'storage', x: 9.5 * TS, y: 4.4 * TS },
      { kind: 'forge', x: 14.8 * TS, y: 4.4 * TS },
      { kind: 'press', x: 4.8 * TS, y: 8 * TS },
      { kind: 'trader', x: 20.5 * TS, y: 9.5 * TS },
      { kind: 'polisher', x: 20.5 * TS, y: 4.4 * TS },
    ];

    lv.decor.push({ kind: 'lantern', x: 3.2 * TS, y: 3.1 * TS, phase: 0 });
    lv.decor.push({ kind: 'lantern', x: 15.8 * TS, y: 3.1 * TS, phase: 1.6 });
    lv.decor.push({ kind: 'crate', x: 3.6 * TS, y: 11.7 * TS });
    lv.decor.push({ kind: 'crate', x: 5.3 * TS, y: 12.1 * TS });
    lv.decor.push({ kind: 'bedroll', x: 15.2 * TS, y: 12.3 * TS });
    lv.decor.push({ kind: 'lantern', x: 16 * TS, y: 8 * TS, phase: 3.1 });
    lv.decor.push({ kind: 'lantern', x: 23 * TS, y: 7.2 * TS, phase: 2.1 });
    lv.decor.push({ kind: 'lantern', x: 22 * TS, y: 13 * TS, phase: 0.7 });
    lv.decor.push({ kind: 'crate', x: 7 * TS, y: 12.8 * TS });
    return captureOriginalTiles(lv);
  }

  // ---- Stage 1 -------------------------------------------------------------

  // The cave shape is fixed; only the rock seeded into its walls changes.
  const STAGE1_ROOMS = [
    { name: 'entry', x: 3, y: 4, w: 10, h: 7 },
    { name: 'b', x: 18, y: 2, w: 11, h: 8 },
    { name: 'c', x: 35, y: 5, w: 8, h: 8 },
    { name: 'd', x: 4, y: 16, w: 12, h: 8 },
    { name: 'e', x: 21, y: 14, w: 12, h: 10 },
    { name: 'f', x: 36, y: 23, w: 9, h: 8 },
    { name: 'g', x: 7, y: 27, w: 11, h: 6 },
  ];

  function buildStage1() {
    const lv = makeLevel('stage1', 'Cave Entrance', 48, 36, false);

    for (const r of STAGE1_ROOMS) carveRect(lv, r.x, r.y, r.w, r.h, FLOOR);

    // connect each room to the next, so the cave is always one connected space
    for (let i = 1; i < STAGE1_ROOMS.length; i++) {
      const a = STAGE1_ROOMS[i - 1];
      const b = STAGE1_ROOMS[i];
      const ax = Math.floor(a.x + a.w / 2);
      const ay = Math.floor(a.y + a.h / 2);
      const bx = Math.floor(b.x + b.w / 2);
      const by = Math.floor(b.y + b.h / 2);
      carveCorridor(lv, ax, ay, bx, by);
    }

    const entry = STAGE1_ROOMS[0];
    const sax = Math.floor(entry.x + entry.w / 2);
    const say = Math.floor(entry.y + entry.h / 2);
    lv.stairsUp = { tx: sax, ty: say };
    lv.upTarget = 'home';
    lv.tiles[idx(lv, sax, say)] = STAIRS_UP;
    lv.spawn = { x: (sax + 0.5) * TS, y: (say + 1.6) * TS };

    // The far chamber contains the way down to the next stage.
    const exit = STAGE1_ROOMS[STAGE1_ROOMS.length - 1];
    const exitX = Math.floor(exit.x + exit.w / 2);
    const exitY = Math.floor(exit.y + exit.h / 2);
    lv.stairsDown = { tx: exitX, ty: exitY };
    lv.downTarget = 'stage2';
    lv.tiles[idx(lv, exitX, exitY)] = STAIRS_DOWN;

    seedOre(lv, sax, say);

    lv.decor.push({ kind: 'lantern', x: (sax - 3) * TS, y: (say - 2) * TS, phase: 0.4 });
    lv.decor.push({ kind: 'lantern', x: (sax + 3) * TS, y: (say - 2) * TS, phase: 2.2 });
    lv.decor.push({ kind: 'bones', x: (sax + 5) * TS, y: (say + 1) * TS, phase: 1.1 });

    // The Frozen Abyss minecart (a DLC entrance, hidden until the DLC is on).
    // Seed ore may have landed here, so clear the tile before placing it.
    const cartTx = sax - 4, cartTy = say + 2;
    lv.tiles[idx(lv, cartTx, cartTy)] = FLOOR;
    lv.minecart = { x: (cartTx + 0.5) * TS, y: (cartTy + 0.5) * TS };

    return captureOriginalTiles(lv);
  }

  // ---- Frozen Abyss (DLC mock) -----------------------------------------------

  // A placeholder chamber for the first DLC. Its stairs return to the Cave Entrance.
  function buildFrozenAbyss() {
    const lv = makeLevel('frozenAbyss', 'Frozen Abyss', 40, 28, false);
    carveRect(lv, 4, 5, 26, 16, FLOOR);
    const up = { tx: 8, ty: 12 };
    lv.stairsUp = up;
    lv.upTarget = 'stage1';
    lv.tiles[idx(lv, up.tx, up.ty)] = STAIRS_UP;
    lv.spawn = { x: (up.tx + 0.5) * TS, y: (up.ty + 1.6) * TS };
    return captureOriginalTiles(lv);
  }

  // ---- Stage 2 -------------------------------------------------------------

  // Long, straight galleries intersect at a few wider chambers. The outline is
  // fixed, while the ore around it is freshly seeded for each run.
  const STAGE2_HALLS = [
    { x: 4, y: 6, w: 48, h: 3 },
    { x: 12, y: 6, w: 3, h: 28 },
    { x: 28, y: 6, w: 3, h: 33 },
    { x: 47, y: 6, w: 3, h: 28 },
    { x: 10, y: 19, w: 40, h: 3 },
    { x: 5, y: 31, w: 47, h: 3 },
    { x: 28, y: 36, w: 13, h: 3 },
  ];
  const STAGE2_OPENINGS = [
    { x: 3, y: 3, w: 8, h: 9 },
    { x: 24, y: 16, w: 9, h: 9 },
    { x: 43, y: 27, w: 10, h: 9 },
    { x: 7, y: 28, w: 8, h: 9 },
  ];

  function buildStage2() {
    const lv = makeLevel('stage2', 'Dreadful Tunnels', 58, 42, false);
    for (const area of [...STAGE2_HALLS, ...STAGE2_OPENINGS]) {
      carveRect(lv, area.x, area.y, area.w, area.h, FLOOR);
    }
    const sax = 6;
    const say = 6;
    lv.stairsUp = { tx: sax, ty: say };
    lv.upTarget = 'stage1';
    lv.tiles[idx(lv, sax, say)] = STAIRS_UP;
    lv.spawn = { x: (sax + 0.5) * TS, y: (say + 1.6) * TS };
    lv.stairsDown = { tx: 38, ty: 37 };
    lv.downTarget = 'stage3';
    lv.tiles[idx(lv, 38, 37)] = STAIRS_DOWN;
    seedOre(lv, sax, say);

    lv.decor.push({ kind: 'lantern', x: 4.3 * TS, y: 4.5 * TS, phase: 0.8 });
    lv.decor.push({ kind: 'lantern', x: 9.4 * TS, y: 5 * TS, phase: 2.3 });
    lv.decor.push({ kind: 'lantern', x: 25.5 * TS, y: 18 * TS, phase: 1.3 });
    lv.decor.push({ kind: 'lantern', x: 48 * TS, y: 30 * TS, phase: 3.2 });
    lv.decor.push({ kind: 'bones', x: 14.5 * TS, y: 31.7 * TS, phase: 0 });
    return captureOriginalTiles(lv);
  }

  // ---- Stage 3 -------------------------------------------------------------

  // Broad, rounded chambers and connecting galleries make the mineral-rich
  // cavern feel distinct from Stage 2's long, straight tunnels.
  const STAGE3_CAVERNS = [
    { x: 8, y: 8, rx: 6, ry: 5 },
    { x: 23, y: 8, rx: 7, ry: 5 },
    { x: 42, y: 9, rx: 8, ry: 6 },
    { x: 50, y: 24, rx: 6, ry: 6 },
    { x: 31, y: 23, rx: 9, ry: 7 },
    { x: 12, y: 23, rx: 7, ry: 6 },
    { x: 19, y: 36, rx: 7, ry: 5 },
    { x: 39, y: 36, rx: 8, ry: 5 },
  ];

  function buildStage3() {
    const lv = makeLevel('stage3', 'Auag Cavern', 60, 44, false);
    for (const room of STAGE3_CAVERNS) {
      for (let ty = Math.floor(room.y - room.ry); ty <= room.y + room.ry; ty++) {
        for (let tx = Math.floor(room.x - room.rx); tx <= room.x + room.rx; tx++) {
          const dx = (tx + 0.5 - room.x) / room.rx;
          const dy = (ty + 0.5 - room.y) / room.ry;
          if (dx * dx + dy * dy <= 1) carveRect(lv, tx, ty, 1, 1);
        }
      }
    }
    const links = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 3]];
    for (const [from, to] of links) {
      const a = STAGE3_CAVERNS[from];
      const b = STAGE3_CAVERNS[to];
      carveRect(lv, Math.min(a.x, b.x), a.y - 1, Math.abs(b.x - a.x) + 1, 3);
      carveRect(lv, b.x - 1, Math.min(a.y, b.y), 3, Math.abs(b.y - a.y) + 1);
    }

    const sx = 6;
    const sy = 8;
    lv.stairsUp = { tx: sx, ty: sy };
    lv.upTarget = 'stage2';
    lv.tiles[idx(lv, sx, sy)] = STAIRS_UP;
    lv.spawn = { x: (sx + 0.5) * TS, y: (sy + 1.6) * TS };
    // The far cavern leads down to Stalag Cavern.
    lv.stairsDown = { tx: 39, ty: 36 };
    lv.downTarget = 'stage4';
    lv.tiles[idx(lv, lv.stairsDown.tx, lv.stairsDown.ty)] = STAIRS_DOWN;
    seedOre(lv, sx, sy);
    lv.decor.push({ kind: 'lantern', x: 4.7 * TS, y: 6.1 * TS, phase: 0.5 });
    lv.decor.push({ kind: 'lantern', x: 11 * TS, y: 6.8 * TS, phase: 2.1 });
    lv.decor.push({ kind: 'lantern', x: 22 * TS, y: 6 * TS, phase: 1.4 });
    lv.decor.push({ kind: 'lantern', x: 42 * TS, y: 8 * TS, phase: 2.8 });
    lv.decor.push({ kind: 'lantern', x: 30 * TS, y: 20 * TS, phase: 0.8 });
    lv.decor.push({ kind: 'lantern', x: 19 * TS, y: 34 * TS, phase: 1.9 });
    lv.decor.push({ kind: 'bones', x: 45.5 * TS, y: 35.5 * TS, phase: 0 });
    return captureOriginalTiles(lv);
  }

  // ---- Stage 4 -------------------------------------------------------------

  const STAGE4_CHAMBERS = [
    { x: 8, y: 8, rx: 6, ry: 5 },
    { x: 24, y: 8, rx: 7, ry: 6 },
    { x: 44, y: 10, rx: 8, ry: 6 },
    { x: 51, y: 23, rx: 7, ry: 7 },
    { x: 32, y: 22, rx: 9, ry: 7 },
    { x: 13, y: 23, rx: 8, ry: 7 },
    { x: 18, y: 37, rx: 8, ry: 6 },
    { x: 40, y: 36, rx: 9, ry: 6 },
  ];

  function buildStage4() {
    const lv = makeLevel('stage4', 'Stalag Cavern', 64, 46, false);
    for (const room of STAGE4_CHAMBERS) {
      for (let ty = Math.floor(room.y - room.ry); ty <= room.y + room.ry; ty++) {
        for (let tx = Math.floor(room.x - room.rx); tx <= room.x + room.rx; tx++) {
          const dx = (tx + 0.5 - room.x) / room.rx;
          const dy = (ty + 0.5 - room.y) / room.ry;
          if (dx * dx + dy * dy <= 1) carveRect(lv, tx, ty, 1, 1);
        }
      }
    }
    // Broad galleries leave room to dodge even the larger slimes.
    const links = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 3], [1, 4]];
    for (const [from, to] of links) {
      const a = STAGE4_CHAMBERS[from];
      const b = STAGE4_CHAMBERS[to];
      carveRect(lv, Math.min(a.x, b.x) - 1, a.y - 2, Math.abs(b.x - a.x) + 3, 5);
      carveRect(lv, b.x - 2, Math.min(a.y, b.y) - 1, 5, Math.abs(b.y - a.y) + 3);
    }
    const sx = 6, sy = 8;
    lv.stairsUp = { tx: sx, ty: sy };
    lv.upTarget = 'stage3';
    lv.tiles[idx(lv, sx, sy)] = STAIRS_UP;
    lv.spawn = { x: (sx + 0.5) * TS, y: (sy + 1.6) * TS };
    lv.stairsDown = { tx: 42, ty: 36 };
    lv.downTarget = 'stage5';
    lv.tiles[idx(lv, 42, 36)] = STAIRS_DOWN;
    seedOre(lv, sx, sy);
    lv.decor.push({ kind: 'lantern', x: 4.8 * TS, y: 6.2 * TS, phase: 0.6 });
    lv.decor.push({ kind: 'lantern', x: 11 * TS, y: 6.6 * TS, phase: 2.1 });
    lv.decor.push({ kind: 'lantern', x: 24 * TS, y: 8 * TS, phase: 1.1 });
    lv.decor.push({ kind: 'lantern', x: 42 * TS, y: 10 * TS, phase: 2.6 });
    lv.decor.push({ kind: 'lantern', x: 31 * TS, y: 22 * TS, phase: 0.9 });
    lv.decor.push({ kind: 'lantern', x: 19 * TS, y: 37 * TS, phase: 1.8 });
    lv.decor.push({ kind: 'lantern', x: 40 * TS, y: 36 * TS, phase: 3.2 });
    lv.decor.push({ kind: 'bones', x: 48.5 * TS, y: 24.5 * TS, phase: 0 });
    placeStalagmites(lv);
    return captureOriginalTiles(lv);
  }

  // ---- Stage 5 -------------------------------------------------------------

  // Spacious caverns and wide galleries give bulky Golems room to roam.
  const STAGE5_CHAMBERS = [
    { x: 8, y: 8, rx: 6, ry: 5 },
    { x: 24, y: 9, rx: 8, ry: 6 },
    { x: 45, y: 9, rx: 8, ry: 6 },
    { x: 51, y: 23, rx: 8, ry: 7 },
    { x: 31, y: 22, rx: 9, ry: 7 },
    { x: 12, y: 23, rx: 8, ry: 7 },
    { x: 19, y: 37, rx: 8, ry: 6 },
    { x: 40, y: 36, rx: 9, ry: 6 },
  ];

  function buildStage5() {
    const lv = makeLevel('stage5', 'Alumina Cave', 64, 46, false);
    for (const room of STAGE5_CHAMBERS) {
      for (let ty = Math.floor(room.y - room.ry); ty <= room.y + room.ry; ty++) {
        for (let tx = Math.floor(room.x - room.rx); tx <= room.x + room.rx; tx++) {
          const dx = (tx + 0.5 - room.x) / room.rx;
          const dy = (ty + 0.5 - room.y) / room.ry;
          if (dx * dx + dy * dy <= 1) carveRect(lv, tx, ty, 1, 1);
        }
      }
    }
    const links = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 3], [1, 4]];
    for (const [from, to] of links) {
      const a = STAGE5_CHAMBERS[from], b = STAGE5_CHAMBERS[to];
      carveRect(lv, Math.min(a.x, b.x) - 1, a.y - 2, Math.abs(b.x - a.x) + 3, 5);
      carveRect(lv, b.x - 2, Math.min(a.y, b.y) - 1, 5, Math.abs(b.y - a.y) + 3);
    }
    const sx = 6, sy = 8;
    lv.stairsUp = { tx: sx, ty: sy };
    lv.upTarget = 'stage4';
    lv.tiles[idx(lv, sx, sy)] = STAIRS_UP;
    lv.spawn = { x: (sx + 0.5) * TS, y: (sy + 1.6) * TS };
    lv.stairsDown = { tx: 42, ty: 36 };
    lv.downTarget = 'stage6';
    lv.tiles[idx(lv, lv.stairsDown.tx, lv.stairsDown.ty)] = STAIRS_DOWN;
    seedOre(lv, sx, sy);
    for (const [x, y, phase] of [[4.8, 6.2, 0.5], [11, 6.7, 2], [24, 9, 1.2],
      [45, 9, 2.8], [31, 22, 0.9], [19, 37, 1.9], [40, 36, 3]]) {
      lv.decor.push({ kind: 'lantern', x: x * TS, y: y * TS, phase });
    }
    lv.decor.push({ kind: 'bones', x: 48.5 * TS, y: 24.5 * TS, phase: 0 });
    return captureOriginalTiles(lv);
  }

  // Stage 6 is an open oasis. The pool centers stay stable for migrated saves,
  // so old uncollected Axolotls remain in their familiar wet spots.
  const LUSCIOUS_POOLS = [
    [11, 8], [24, 10], [43, 9], [50, 23], [31, 21], [13, 24], [19, 36], [39, 35],
  ];

  function carveCaverns(lv, chambers, links) {
    for (const room of chambers) {
      for (let ty = Math.floor(room.y - room.ry); ty <= room.y + room.ry; ty++) {
        for (let tx = Math.floor(room.x - room.rx); tx <= room.x + room.rx; tx++) {
          const dx = (tx + 0.5 - room.x) / room.rx;
          const dy = (ty + 0.5 - room.y) / room.ry;
          if (dx * dx + dy * dy <= 1) carveRect(lv, tx, ty, 1, 1);
        }
      }
    }
    for (const [from, to] of links) {
      const a = chambers[from], b = chambers[to];
      carveRect(lv, Math.min(a.x, b.x) - 1, a.y - 2, Math.abs(b.x - a.x) + 3, 5);
      carveRect(lv, b.x - 2, Math.min(a.y, b.y) - 1, 5, Math.abs(b.y - a.y) + 3);
    }
  }

  function buildStage6() {
    const lv = makeLevel('stage6', 'Luscious Cave', 64, 46, false);
    // A single broad cavern, dotted with small, separate islands of mineable
    // rock instead of walls that divide the area into rooms.
    carveRect(lv, 1, 1, lv.w - 2, lv.h - 2, FLOOR);
    lv.stairsUp = { tx: 6, ty: 8 };
    lv.upTarget = 'stage5';
    lv.tiles[idx(lv, 6, 8)] = STAIRS_UP;
    lv.spawn = { x: 6.5 * TS, y: 9.6 * TS };
    lv.stairsDown = { tx: 42, ty: 36 };
    lv.downTarget = 'stage7';
    lv.tiles[idx(lv, 42, 36)] = STAIRS_DOWN;
    lv.wetSpots = LUSCIOUS_POOLS.map(([tx, ty]) => ({ tx, ty }));

    const lanterns = [[5, 6, 0.5], [12, 7, 2], [24, 8, 1], [44, 9, 2.8],
      [31, 22, 0.9], [19, 37, 1.8], [40, 36, 3], [54, 34, 1.4], [17, 16, 0.8]];
    const ferns = [[4, 9], [14, 10], [22, 12], [27, 6], [47, 12], [34, 25],
      [10, 21], [17, 35], [54, 19], [29, 39], [48, 30], [9, 39]];
    const protectedPoints = [
      ...LUSCIOUS_POOLS.map(([x, y]) => ({ x, y, radius: 3.1 })),
      { x: 6, y: 8, radius: 3 }, { x: 6, y: 10, radius: 2 },
      { x: 42, y: 36, radius: 3 },
      ...lanterns.map(([x, y]) => ({ x, y, radius: 1.5 })),
      ...ferns.map(([x, y]) => ({ x, y, radius: 1.5 })),
    ];
    const clumps = [
      [17, 5, 2.6, 1.8], [32, 5, 3.2, 1.9], [54, 5, 2.8, 2.1],
      [8, 15, 2.4, 1.8], [22, 16, 2.8, 2], [39, 15, 3, 1.8], [57, 15, 2.6, 2],
      [23, 26, 2.8, 2], [40, 26, 3.1, 2], [58, 29, 2.8, 2],
      [7, 33, 2.8, 1.8], [29, 32, 2.7, 2], [48, 37, 3.4, 2.2],
      [33, 40, 2.6, 1.7], [21, 41, 2.5, 1.6], [47, 31, 2.8, 1.8],
    ];
    for (const [cx, cy, rx, ry] of clumps) {
      for (let ty = Math.floor(cy - ry); ty <= Math.ceil(cy + ry); ty++) {
        for (let tx = Math.floor(cx - rx); tx <= Math.ceil(cx + rx); tx++) {
          if (!inBounds(lv, tx, ty) || lv.tiles[idx(lv, tx, ty)] !== FLOOR) continue;
          const shape = ((tx - cx) / rx) ** 2 + ((ty - cy) / ry) ** 2;
          if (shape > 0.9 + hash2(tx, ty, 533) * 0.18) continue;
          if (protectedPoints.some((p) => Math.hypot(tx - p.x, ty - p.y) < p.radius)) continue;
          lv.tiles[idx(lv, tx, ty)] = WALL;
        }
      }
    }
    seedOre(lv, 6, 8);
    // Even the center of a large clump is mineable, not an indestructible wall.
    for (let ty = 1; ty < lv.h - 1; ty++) for (let tx = 1; tx < lv.w - 1; tx++) {
      if (lv.tiles[idx(lv, tx, ty)] === WALL) lv.tiles[idx(lv, tx, ty)] = STONE;
    }

    for (const [cx, cy] of LUSCIOUS_POOLS) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
        const tx = cx + dx, ty = cy + dy;
        if (dx * dx / 4 + dy * dy > 1.2 || !inBounds(lv, tx, ty)) continue;
        if (lv.tiles[idx(lv, tx, ty)] === FLOOR) lv.tiles[idx(lv, tx, ty)] = WET;
      }
      const x = (cx + 0.5) * TS, y = (cy + 0.5) * TS;
      lv.pickups.push({ item: 'axolotl', count: 1, x, y, originX: x, originY: y,
        phase: 'ground', age: 0, delay: 0, rise: 20, source: 'other', alreadyCollected: false });
    }
    for (const [x, y, phase] of lanterns) lv.decor.push({ kind: 'lantern', x: x * TS, y: y * TS, phase });
    for (const [x, y] of ferns) lv.decor.push({ kind: 'fern', x: x * TS, y: y * TS });
    return captureOriginalTiles(lv);
  }

  function buildStage7() {
    const lv = makeLevel('stage7', 'Spiral Cavern', 72, 72, false);
    const center = 36, turns = TAU * 3;
    // An Archimedean spiral with a five-tile-wide corridor: the separated
    // coils remain visibly circular and roomy enough for a Golem to navigate.
    for (let n = 0; n <= 1000; n++) {
      const angle = turns * n / 1000;
      const radius = 3 + 27 * n / 1000;
      const px = center + radius * Math.cos(angle), py = center + radius * Math.sin(angle);
      for (let ty = Math.floor(py - 3); ty <= Math.ceil(py + 3); ty++) {
        for (let tx = Math.floor(px - 3); tx <= Math.ceil(px + 3); tx++) {
          if (Math.hypot(tx + 0.5 - px, ty + 0.5 - py) <= 2.6) carveRect(lv, tx, ty, 1, 1);
        }
      }
    }
    lv.stairsUp = { tx: 66, ty: 36 };
    lv.upTarget = 'stage6';
    lv.tiles[idx(lv, 66, 36)] = STAIRS_UP;
    lv.spawn = { x: 65.5 * TS, y: 34.5 * TS };
    lv.stairsDown = { tx: 40, ty: 36 };
    lv.downTarget = 'stage8';
    lv.tiles[idx(lv, 40, 36)] = STAIRS_DOWN;
    // Extend the existing spiral wall before seeding its ore. Its exposed tip
    // becomes a small Titanium vein, rather than an isolated, conspicuous block.
    for (const { tx, ty } of SPIRAL_SEAM_OUTCROP) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) lv.tiles[idx(lv, tx, ty)] = WALL;
    }
    seedOre(lv, 66, 36);
    lv.secretTile = { tx: 37, ty: 36 };
    lv.tiles[idx(lv, 36, 36)] = TITANIUM;
    lv.tiles[idx(lv, lv.secretTile.tx, lv.secretTile.ty)] = TITANIUM;
    for (const [x, y, phase] of [[65, 34, 0.5], [56, 15, 1.2], [21, 11, 2],
      [12, 41, 2.6], [39, 57, 0.7], [55, 32, 2.1], [36, 18, 1.6], [28, 39, 3], [39, 37, 0.4]]) {
      lv.decor.push({ kind: 'lantern', x: x * TS, y: y * TS, phase });
    }
    return captureOriginalTiles(lv);
  }

  function buildStage8() {
    const lv = makeLevel('stage8', 'Haunted Descent', 70, 50, false);
    // One readable, winding route, with enough width to dodge a ghost's dash.
    // The small alcoves hold graves without blocking the main passage.
    const path = [[6, 6], [23, 6], [23, 15], [8, 15], [8, 24],
      [43, 24], [43, 33], [23, 33], [23, 42], [61, 42]];
    for (let i = 0; i < path.length - 1; i++) {
      const [x1, y1] = path[i], [x2, y2] = path[i + 1];
      carveRect(lv, Math.min(x1, x2) - 2, Math.min(y1, y2) - 2,
        Math.abs(x2 - x1) + 5, Math.abs(y2 - y1) + 5);
    }
    for (const [x, y, w, h] of [[14, 2, 5, 4], [18, 16, 5, 4], [11, 25, 5, 4],
      [31, 20, 5, 4], [44, 28, 4, 5], [31, 34, 5, 4], [26, 38, 5, 4], [49, 43, 5, 4]]) {
      carveRect(lv, x, y, w, h);
    }
    lv.stairsUp = { tx: 6, ty: 6 };
    lv.upTarget = 'stage7';
    lv.tiles[idx(lv, 6, 6)] = STAIRS_UP;
    lv.spawn = { x: 6.5 * TS, y: 7.6 * TS };
    lv.stairsDown = { tx: 61, ty: 42 };
    lv.downTarget = 'stage9';
    lv.tiles[idx(lv, 61, 42)] = STAIRS_DOWN;
    seedOre(lv, 6, 6);

    for (const [tx, ty] of [[16, 4], [22, 9], [19, 17], [10, 16], [8, 21],
      [13, 26], [25, 24], [33, 22], [41, 23], [45, 30], [34, 35],
      [25, 32], [24, 39], [29, 40], [40, 42], [51, 44], [59, 42]]) {
      const grave = { kind: 'grave', tx, ty, x: (tx + 0.5) * TS, y: (ty + 0.5) * TS };
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) { lv.graves.push(grave); lv.decor.push(grave); }
    }
    for (const [x, y, phase] of [[5, 5, 0.3], [23, 7, 1.1], [8, 15, 2.2],
      [8, 24, 0.8], [29, 24, 1.9], [43, 25, 2.7], [23, 33, 1.4], [23, 42, 0.4], [57, 42, 2.4]]) {
      lv.decor.push({ kind: 'lantern', x: x * TS, y: y * TS, phase });
    }
    return captureOriginalTiles(lv);
  }

  function buildStage9() {
    const lv = makeLevel('stage9', 'Pitch-Black Depths', 72, 52, false);
    // Broad, connected pockets disappear into blackness between occasional
    // sickly patches and graves. The entrance and every grave stay walkable.
    const chambers = [
      { x: 8, y: 8, rx: 6, ry: 5 }, { x: 24, y: 8, rx: 7, ry: 5 },
      { x: 44, y: 9, rx: 7, ry: 6 }, { x: 61, y: 14, rx: 6, ry: 6 },
      { x: 52, y: 28, rx: 8, ry: 6 }, { x: 30, y: 26, rx: 7, ry: 6 },
      { x: 11, y: 30, rx: 7, ry: 6 }, { x: 20, y: 44, rx: 7, ry: 5 },
      { x: 42, y: 43, rx: 7, ry: 5 }, { x: 61, y: 41, rx: 6, ry: 6 },
    ];
    carveCaverns(lv, chambers, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5],
      [5, 6], [6, 7], [7, 8], [8, 9], [5, 8]]);
    lv.stairsUp = { tx: 6, ty: 8 };
    lv.upTarget = 'stage8';
    lv.tiles[idx(lv, 6, 8)] = STAIRS_UP;
    lv.spawn = { x: 6.5 * TS, y: 9.6 * TS };
    lv.stairsDown = { tx: 61, ty: 41 };
    lv.downTarget = 'stage10';
    lv.tiles[idx(lv, 61, 41)] = STAIRS_DOWN;
    seedOre(lv, 6, 8);
    for (const [tx, ty] of [[15, 8], [25, 6], [29, 9], [41, 7], [47, 10],
      [60, 13], [62, 17], [53, 26], [49, 30], [30, 24], [33, 28],
      [12, 27], [10, 32], [20, 42], [22, 46], [42, 42], [45, 45], [60, 39], [62, 44]]) {
      const grave = { kind: 'grave', tx, ty, x: (tx + 0.5) * TS, y: (ty + 0.5) * TS };
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) { lv.graves.push(grave); lv.decor.push(grave); }
    }
    for (const [tx, ty] of [[20, 9], [42, 12], [59, 18], [51, 27], [32, 25],
      [13, 31], [21, 43], [43, 41], [60, 42]]) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) {
        lv.decor.push({ kind: 'taint', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS });
      }
    }
    return captureOriginalTiles(lv);
  }

  function buildStage10() {
    const lv = makeLevel('stage10', "Warden's Core", 59, 59, false);
    const center = 29;
    // One large circular arena, with ore around its edge and an open central
    // fighting floor. The northern rock face incorporates the far exit.
    for (let ty = 1; ty < lv.h - 1; ty++) for (let tx = 1; tx < lv.w - 1; tx++) {
      if (Math.hypot(tx - center, ty - center) <= 24.3) lv.tiles[idx(lv, tx, ty)] = FLOOR;
    }
    lv.stairsUp = { tx: center, ty: 51 };
    lv.upTarget = 'stage9';
    lv.tiles[idx(lv, center, 51)] = STAIRS_UP;
    lv.stairsDown = { tx: center, ty: 7 };
    lv.downTarget = 'stage11';
    lv.tiles[idx(lv, center, 7)] = STAIRS_DOWN;
    lv.spawn = { x: (center + 0.5) * TS, y: 49.5 * TS };
    lv.pedestal = { x: (center + 0.5) * TS, y: (center + 0.5) * TS };
    seedOre(lv, center, 51);
    return captureOriginalTiles(lv);
  }

  function buildStage11() {
    const lv = makeLevel('stage11', 'Amethyst Cavern', 80, 50, false);
    // Exactly three spacious chambers, joined by long five-tile-wide tunnels.
    const rooms = [
      { x: 13, y: 13, rx: 10, ry: 9 },
      { x: 39, y: 33, rx: 10, ry: 9 },
      { x: 66, y: 13, rx: 10, ry: 9 },
    ];
    carveCaverns(lv, rooms, [[0, 1], [1, 2]]);
    lv.stairsUp = { tx: 10, ty: 13 }; lv.upTarget = 'stage10';
    lv.tiles[idx(lv, 10, 13)] = STAIRS_UP;
    lv.spawn = { x: 10.5 * TS, y: 14.6 * TS };
    lv.stairsDown = { tx: 68, ty: 13 }; lv.downTarget = 'stage12';
    lv.tiles[idx(lv, 68, 13)] = STAIRS_DOWN;
    seedOre(lv, 10, 13);
    // Crystal clusters sit on the chamber floors near their walls; the ore
    // itself forms a continuous glittering ring around the three rooms.
    for (const [tx, ty] of [[7, 8], [14, 5], [21, 12], [6, 17], [18, 20],
      [32, 28], [39, 25], [47, 31], [33, 39], [43, 40],
      [60, 8], [67, 5], [73, 11], [59, 17], [71, 20]]) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) {
        lv.decor.push({ kind: 'crystal', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS, phase: hash2(tx, ty, 63) * TAU });
      }
    }
    return captureOriginalTiles(lv);
  }

  function buildStage12() {
    const lv = makeLevel('stage12', 'Ancient Temple', 80, 56, false);
    // The entrance winds through rough caves; the eastern half is a deliberate
    // ruin with rectangular rooms and straight, wide hallways.
    const rocky = [
      { x: 9, y: 9, rx: 7, ry: 7 }, { x: 22, y: 18, rx: 8, ry: 7 },
      { x: 12, y: 37, rx: 7, ry: 7 }, { x: 31, y: 34, rx: 7, ry: 6 },
    ];
    carveCaverns(lv, rocky, [[0, 1], [1, 2], [2, 3]]);
    carveRect(lv, 28, 32, 18, 5);
    carveRect(lv, 43, 26, 13, 15); // entrance hall
    carveRect(lv, 60, 6, 15, 15); // shrine chamber
    carveRect(lv, 60, 31, 15, 14);
    carveRect(lv, 49, 12, 4, 23);
    carveRect(lv, 49, 11, 20, 4);
    carveRect(lv, 51, 34, 18, 4);
    lv.stairsUp = { tx: 7, ty: 8 }; lv.upTarget = 'stage11';
    lv.tiles[idx(lv, 7, 8)] = STAIRS_UP;
    lv.spawn = { x: 7.5 * TS, y: 9.6 * TS };
    lv.stairsDown = { tx: 68, ty: 37 }; lv.downTarget = 'stage13';
    lv.tiles[idx(lv, 68, 37)] = STAIRS_DOWN;
    lv.golemShrine = { x: 67.5 * TS, y: 13.5 * TS };
    seedOre(lv, 7, 8);
    for (const [tx, ty] of [[45, 28], [53, 28], [45, 38], [53, 38],
      [61, 8], [73, 8], [61, 19], [73, 19], [61, 33], [73, 33], [61, 42], [73, 42]]) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) lv.decor.push({ kind: 'ruinPillar', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS });
    }
    for (const [tx, ty] of [[47, 30], [55, 34], [63, 16], [71, 38], [65, 41]]) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) lv.decor.push({ kind: 'ruinDebris', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS });
    }
    return captureOriginalTiles(lv);
  }

  function buildStage13() {
    const lv = makeLevel('stage13', 'Ancient Mine', 82, 58, false);
    // Broad excavated galleries, straight shafts and old mine workings. Every
    // route is wide enough for the Ancient Golems as well as the player.
    for (const [x, y, w, h] of [
      [4, 5, 17, 12], [18, 9, 25, 5], [36, 5, 17, 14],
      [42, 16, 5, 18], [33, 29, 19, 13], [49, 33, 21, 5],
      [65, 25, 13, 18], [13, 15, 5, 25], [6, 36, 19, 14], [23, 40, 14, 5],
    ]) carveRect(lv, x, y, w, h);
    lv.stairsUp = { tx: 8, ty: 10 }; lv.upTarget = 'stage12';
    lv.tiles[idx(lv, 8, 10)] = STAIRS_UP;
    lv.spawn = { x: 8.5 * TS, y: 11.6 * TS };
    lv.stairsDown = { tx: 73, ty: 43 }; lv.downTarget = 'stage14';
    lv.tiles[idx(lv, 73, 43)] = STAIRS_DOWN;
    seedOre(lv, 8, 10);
    // Keep the covered stair in a small Basalt vein within the existing wall,
    // rather than making it the gallery's only block of that material.
    lv.tiles[idx(lv, 72, 43)] = lv.tiles[idx(lv, 74, 43)] = BASALT;
    for (const [tx, ty] of [[7, 7], [18, 7], [38, 7], [50, 7], [35, 31],
      [49, 31], [67, 27], [75, 27], [8, 38], [22, 38], [8, 47], [22, 47]]) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) lv.decor.push({ kind: 'mineSupport', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS });
    }
    for (const [tx, ty, vertical] of [[22, 11, false], [27, 11, false], [32, 11, false],
      [44, 22, true], [44, 27, true], [55, 35, false], [60, 35, false],
      [15, 21, true], [15, 26, true], [15, 31, true], [28, 42, false]]) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) lv.decor.push({ kind: 'mineRail', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS, vertical });
    }
    for (const [tx, ty, phase] of [[10, 7, 0.3], [39, 8, 1.5], [48, 37, 2.2], [70, 29, 0.8], [10, 42, 2.7]]) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) lv.decor.push({ kind: 'lantern', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS, phase });
    }
    return captureOriginalTiles(lv);
  }

  function buildStage14() {
    const lv = makeLevel('stage14', 'Steaming Stones', 82, 58, false);
    // Wide, connected caverns: warm stone and drifting vapour, with no
    // visible source for the heat.
    const chambers = [
      { x: 8, y: 9, rx: 7, ry: 6 }, { x: 27, y: 10, rx: 9, ry: 7 },
      { x: 48, y: 8, rx: 8, ry: 6 }, { x: 68, y: 13, rx: 8, ry: 7 },
      { x: 64, y: 30, rx: 9, ry: 7 }, { x: 43, y: 27, rx: 9, ry: 7 },
      { x: 23, y: 28, rx: 9, ry: 7 }, { x: 10, y: 43, rx: 7, ry: 7 },
      { x: 31, y: 45, rx: 9, ry: 7 }, { x: 53, y: 45, rx: 8, ry: 7 },
      { x: 72, y: 46, rx: 6, ry: 6 },
    ];
    carveCaverns(lv, chambers, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5],
      [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [1, 6], [5, 9], [4, 10]]);
    lv.stairsUp = { tx: 7, ty: 9 }; lv.upTarget = 'stage13';
    lv.tiles[idx(lv, 7, 9)] = STAIRS_UP;
    lv.spawn = { x: 7.5 * TS, y: 10.6 * TS };
    seedOre(lv, 7, 9);
    for (const [tx, ty, phase] of [[12, 11, 0.2], [25, 8, 1.1], [34, 12, 2.2],
      [48, 10, 0.8], [67, 15, 1.7], [60, 31, 2.4], [43, 28, 0.4],
      [23, 30, 1.4], [10, 44, 2.6], [31, 46, 0.9], [53, 46, 2], [71, 45, 1.3]]) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) {
        lv.decor.push({ kind: 'steam', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS, phase });
      }
    }
    // The way down is a covered stair in the wall beside the far chamber:
    // mine the cover from the floor to reveal it, like the other exits.
    const exit = findWallExit(lv, 66, 46);
    lv.stairsDown = exit; lv.downTarget = 'stage15';
    lv.tiles[idx(lv, exit.tx, exit.ty)] = STAIRS_DOWN;
    return captureOriginalTiles(lv);
  }

  // First solid tile on row ty, from fromTx eastward, that has open floor on
  // its western side. Used to hide a way down in a chamber's wall.
  function findWallExit(lv, fromTx, ty) {
    for (let tx = fromTx; tx < lv.w - 1; tx++) {
      if (isSolidInLevel(lv, tx, ty) && lv.tiles[idx(lv, tx - 1, ty)] === FLOOR) return { tx, ty };
    }
    throw new Error(`no exit wall on row ${ty}`);
  }

  function buildStage16() {
    const lv = makeLevel('stage16', 'Emberstone Descent', 82, 58, false);
    // A large central hall with a round wall of solid rock in its middle, two
    // side rooms, and an arrival room in the north-west. The way down is
    // hidden in the east room's wall, under Basalt.
    carveRect(lv, 24, 14, 34, 26);     // central hall
    carveRect(lv, 4, 20, 14, 12);      // west room
    carveRect(lv, 17, 24, 7, 4);       // west passage
    carveRect(lv, 60, 18, 16, 16);     // east room
    carveRect(lv, 57, 24, 3, 4);       // east passage
    carveRect(lv, 4, 4, 12, 9);        // arrival room
    carveRect(lv, 9, 13, 4, 7);        // passage from the arrival room
    // The round wall: an unbroken disc of rock left standing in the hall.
    const cx = 41, cy = 27, radius = 5;
    for (let ty = cy - radius; ty <= cy + radius; ty++) {
      for (let tx = cx - radius; tx <= cx + radius; tx++) {
        if (Math.hypot(tx - cx, ty - cy) <= radius) lv.tiles[idx(lv, tx, ty)] = WALL;
      }
    }
    lv.stairsUp = { tx: 6, ty: 6 }; lv.upTarget = 'stage15';
    lv.tiles[idx(lv, 6, 6)] = STAIRS_UP;
    lv.spawn = { x: 6.5 * TS, y: 7.6 * TS };
    lv.stairsDown = { tx: 76, ty: 25 }; lv.downTarget = 'stage17';
    lv.tiles[idx(lv, 76, 25)] = STAIRS_DOWN;
    seedOre(lv, 6, 6);
    for (const [tx, ty, phase] of [[12, 9, 0.4], [32, 17, 1.2], [52, 16, 2.0], [30, 38, 0.8],
      [50, 37, 2.4], [67, 22, 1.6], [70, 30, 2.8], [14, 27, 1.0], [8, 37, 2.2]]) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) lv.decor.push({ kind: 'magmaCrack', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS, phase });
    }
    return captureOriginalTiles(lv);
  }

  // Melting Sands: a reddish-brown cavern of magma pools. Wading in a pool burns;
  // an obsidian pickaxe collects one in three hits. Pools never block a path.
  function buildStage17() {
    const lv = makeLevel('stage17', 'Melting Sands', 82, 58, false);
    carveRect(lv, 4, 4, 12, 9);        // arrival room
    carveRect(lv, 9, 13, 4, 7);        // passage south from the arrival room
    carveRect(lv, 4, 20, 16, 14);      // west sand hall
    carveRect(lv, 20, 22, 8, 4);       // connector
    carveRect(lv, 28, 12, 26, 22);     // central cavern
    carveRect(lv, 54, 18, 4, 4);       // east connector
    carveRect(lv, 58, 14, 18, 20);     // east chamber, with the way down
    carveRect(lv, 36, 34, 4, 6);       // connector south
    carveRect(lv, 30, 40, 20, 12);     // south basin
    lv.stairsUp = { tx: 6, ty: 6 }; lv.upTarget = 'stage16';
    lv.tiles[idx(lv, 6, 6)] = STAIRS_UP;
    lv.spawn = { x: 6.5 * TS, y: 7.6 * TS };
    lv.stairsDown = { tx: 74, ty: 28 }; lv.downTarget = 'stage18';
    lv.tiles[idx(lv, 74, 28)] = STAIRS_DOWN;
    seedOre(lv, 6, 6);
    // Two-by-two magma pools, placed only on open floor.
    for (const [px, py] of [[7, 23], [11, 27], [15, 22], [31, 15], [36, 21], [41, 30], [46, 15],
      [48, 27], [62, 20], [68, 31], [23, 23], [33, 38], [40, 44], [52, 42], [64, 37], [8, 33]]) {
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const at = idx(lv, px + dx, py + dy);
        if (lv.tiles[at] === FLOOR) lv.tiles[at] = MAGMA;
      }
    }
    for (const [tx, ty, phase] of [[13, 10, 0.3], [30, 25, 1.1], [56, 22, 2.2], [44, 36, 0.6],
      [60, 40, 1.9], [24, 46, 2.7], [6, 30, 1.4]]) {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) lv.decor.push({ kind: 'magmaCrack', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS, phase });
    }
    return captureOriginalTiles(lv);
  }

  // The Hearth of Magma: a labyrinth of three-wide tunnels cut through rock,
  // reddish ground, more magma pools that never block a path, and two segmented
  // Magma Serpents roaming through the maze.
  // Carves a labyrinth of three-wide tunnels into solid rock. Returns the cell
  // helpers and how many passages each cell has, so dead ends can be found.
  function carveVolcanicMaze(lv) {
    const cols = 16, rows = 11, pitch = 5, cellSize = 3;
    const cellX = (i) => 2 + pitch * i, cellY = (j) => 2 + pitch * j;
    const degree = new Array(cols * rows).fill(0);
    // Recursive backtracker: every cell is reachable, and there are no loops to shortcut the maze.
    const seen = new Set([0]), stack = [[0, 0]];
    carveRect(lv, cellX(0), cellY(0), cellSize, cellSize);
    while (stack.length) {
      const [i, j] = stack[stack.length - 1];
      const options = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .map(([di, dj]) => [i + di, j + dj, di, dj])
        .filter(([ni, nj]) => ni >= 0 && nj >= 0 && ni < cols && nj < rows && !seen.has(nj * cols + ni));
      if (!options.length) { stack.pop(); continue; }
      const [ni, nj, di, dj] = options[randInt(0, options.length - 1)];
      seen.add(nj * cols + ni);
      carveRect(lv, cellX(ni), cellY(nj), cellSize, cellSize);
      // Knock out the two-tile wall between the two cells.
      if (di === 1) carveRect(lv, cellX(i) + 3, cellY(j), 2, cellSize);
      else if (di === -1) carveRect(lv, cellX(ni) + 3, cellY(nj), 2, cellSize);
      else if (dj === 1) carveRect(lv, cellX(i), cellY(j) + 3, cellSize, 2);
      else carveRect(lv, cellX(ni), cellY(nj) + 3, cellSize, 2);
      degree[j * cols + i]++; degree[nj * cols + ni]++;
      stack.push([ni, nj]);
    }
    return { cols, rows, cellX, cellY, degree };
  }

  // Warden's Approach: a labyrinth with five Magma Serpents, rare Vulcanite,
  // abundant magma pools, and a locked Vulcanite door in the upper right corner.
  // The Master Key is hidden in the rock of the farthest dead end.
  function buildStage19() {
    const lv = makeLevel('stage19', "Warden's Approach", 82, 58, false);
    const { cols, rows, cellX, cellY, degree } = carveVolcanicMaze(lv);
    lv.stairsUp = { tx: 3, ty: 3 }; lv.upTarget = 'stage18';
    lv.tiles[idx(lv, 3, 3)] = STAIRS_UP;
    lv.spawn = { x: 3.5 * TS, y: 4.6 * TS };
    seedOre(lv, 6, 6);
    // Magma pools: abundant, walkable, and collected with an obsidian pickaxe.
    // Each sits in a corner of its cell, so a lane always stays open.
    let pools = 0;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if (pools >= 110 || (i === 0 && j === 0) || rand(0, 1) < 0.4) continue;
      const px = cellX(i) + 1, py = cellY(j) + 1;
      let open = true;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        if (lv.tiles[idx(lv, px + dx, py + dy)] !== FLOOR) open = false;
      }
      if (!open) continue;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) lv.tiles[idx(lv, px + dx, py + dy)] = MAGMA;
      pools++;
    }
    // The Master Key sits in the rock beside the dead end furthest from the arrival.
    const deadEnds = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if ((i === 0 && j === 0) || degree[j * cols + i] !== 1) continue;
      deadEnds.push({ i, j, far: i + j });
    }
    deadEnds.sort((a, b) => b.far - a.far);
    let keyTile = null;
    for (const d of deadEnds) {
      const x0 = cellX(d.i), y0 = cellY(d.j);
      for (const [x, y] of [[x0 - 1, y0 + 1], [x0 + 3, y0 + 1], [x0 + 1, y0 - 1], [x0 + 1, y0 + 3]]) {
        if (x < 2 || y < 2 || x > lv.w - 3 || y > lv.h - 3) continue;
        if (!TILES[lv.tiles[idx(lv, x, y)]].solid) continue;
        keyTile = { tx: x, ty: y };
        break;
      }
      if (keyTile) break;
    }
    if (keyTile) lv.tiles[idx(lv, keyTile.tx, keyTile.ty)] = KEY_ROCK;
    // Rock hardened by magma: scattered through the walls, and no pickaxe can dig it.
    for (let y = 1; y < lv.h - 1; y++) for (let x = 1; x < lv.w - 1; x++) {
      const at = idx(lv, x, y), t = lv.tiles[at];
      if (t === WALL || !TILES[t].solid || TILES[t].hits === null || t === KEY_ROCK) continue;
      if (rand(0, 1) < 0.07) lv.tiles[at] = MAGMA_ROCK;
    }
    // The Vulcanite door fills three tiles of the far right wall, in the upper right corner.
    lv.vaultDoor = [{ tx: 80, ty: 2 }, { tx: 80, ty: 3 }, { tx: 80, ty: 4 }];
    for (const d of lv.vaultDoor) lv.tiles[idx(lv, d.tx, d.ty)] = VAULT_DOOR;
    lv.downTarget = 'stage20';
    // Five Magma Serpents. Each one's whole body must start inside the map.
    lv.serpents = [];
    for (let attempt = 0; attempt < 600 && lv.serpents.length < 5; attempt++) {
      const i = randInt(1, cols - 1), j = randInt(0, rows - 1);
      if (i + j < 3) continue;
      const s = makeSerpent((cellX(i) + 1.5) * TS, (cellY(j) + 1.5) * TS, rand(0, TAU));
      const inside = [s, ...s.trail].every((p) => p.x >= 2 * TS && p.y >= 2 * TS &&
        p.x <= (lv.w - 2) * TS && p.y <= (lv.h - 2) * TS);
      if (!inside) continue;
      pickSerpentTarget(s, lv);
      lv.serpents.push(s);
    }
    return captureOriginalTiles(lv);
  }

  function buildStage18() {
    const lv = makeLevel('stage18', 'Volcanic Central', 82, 58, false);
    const { cols, rows, cellX, cellY } = carveVolcanicMaze(lv);
    lv.stairsUp = { tx: 3, ty: 3 }; lv.upTarget = 'stage17';
    lv.tiles[idx(lv, 3, 3)] = STAIRS_UP;
    lv.spawn = { x: 3.5 * TS, y: 4.6 * TS };
    lv.stairsDown = { tx: 73, ty: 28 }; lv.downTarget = 'stage19';
    lv.tiles[idx(lv, 73, 28)] = STAIRS_DOWN;
    seedOre(lv, 6, 6);
    // Magma pools: two by two, placed in a corridor cell's centre so a lane always stays open.
    let pools = 0;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if (pools >= 60 || rand(0, 1) < 0.55) continue;
      const px = cellX(i) + 1, py = cellY(j) + 1;
      if (px < 6 || py < 6 || (px === 73 && py === 28)) continue;
      let open = true;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        if (lv.tiles[idx(lv, px + dx, py + dy)] !== FLOOR) open = false;
      }
      if (!open) continue;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) lv.tiles[idx(lv, px + dx, py + dy)] = MAGMA;
      pools++;
    }
    for (let k = 0; k < 40; k++) {
      const tx = randInt(3, lv.w - 4), ty = randInt(3, lv.h - 4);
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) lv.decor.push({ kind: 'magmaCrack', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS, phase: rand(0, 3) });
    }
    lv.serpents = [makeSerpent((cellX(7) + 1.5) * TS, (cellY(5) + 1.5) * TS, 0), makeSerpent((cellX(12) + 1.5) * TS, (cellY(8) + 1.5) * TS, Math.PI)];
    for (const serpent of lv.serpents) pickSerpentTarget(serpent, lv);
    return captureOriginalTiles(lv);
  }

  function buildStage15() {
    const lv = makeLevel('stage15', 'Journey to the Core', 82, 58, false);
    // Hot red rock with glowing fissures. Wide chambers, a long spine of
    // passages, and side galleries where the Magma Golems roam.
    const chambers = [
      { x: 8, y: 10, rx: 7, ry: 6 }, { x: 24, y: 9, rx: 8, ry: 6 },
      { x: 41, y: 12, rx: 7, ry: 7 }, { x: 58, y: 9, rx: 7, ry: 6 },
      { x: 73, y: 12, rx: 6, ry: 7 }, { x: 66, y: 29, rx: 8, ry: 7 },
      { x: 45, y: 31, rx: 8, ry: 7 }, { x: 25, y: 32, rx: 9, ry: 7 },
      { x: 9, y: 33, rx: 7, ry: 7 }, { x: 12, y: 47, rx: 7, ry: 6 },
      { x: 35, y: 47, rx: 9, ry: 6 }, { x: 59, y: 47, rx: 9, ry: 6 },
      { x: 75, y: 46, rx: 5, ry: 5 },
    ];
    carveCaverns(lv, chambers, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7],
      [7, 8], [8, 9], [9, 10], [10, 11], [11, 12], [0, 8], [3, 5], [6, 11], [2, 6], [4, 12]]);
    lv.stairsUp = { tx: 7, ty: 10 }; lv.upTarget = 'stage14';
    lv.tiles[idx(lv, 7, 10)] = STAIRS_UP;
    lv.spawn = { x: 7.5 * TS, y: 11.6 * TS };
    seedOre(lv, 7, 10);
    // The way down sits in the solid rock at the far east end, under the usual
    // cover, as on the floor above.
    const exit = findWallExit(lv, 76, 46);
    lv.stairsDown = exit; lv.downTarget = 'stage16';
    lv.tiles[idx(lv, exit.tx, exit.ty)] = STAIRS_DOWN;
    // Glowing fissures along the floor, spread across every chamber.
    const cracks = [[12, 8], [18, 12], [30, 7], [36, 13], [46, 9], [52, 14], [63, 8], [70, 15],
      [77, 15], [17, 28], [29, 26], [40, 27], [52, 28], [70, 27], [13, 40], [22, 42], [41, 42],
      [50, 41], [66, 44], [77, 44], [33, 52], [62, 52]];
    cracks.forEach(([tx, ty], i) => {
      if (lv.tiles[idx(lv, tx, ty)] === FLOOR) {
        lv.decor.push({ kind: 'magmaCrack', x: (tx + 0.5) * TS, y: (ty + 0.5) * TS, phase: i * 0.7 });
      }
    });
    return captureOriginalTiles(lv);
  }

  function buildSpecialCave() {
    const lv = makeLevel('special', 'Special Cave', 50, 40, false);
    const chambers = [
      { x: 8, y: 9, rx: 6, ry: 6 }, { x: 23, y: 8, rx: 8, ry: 6 },
      { x: 39, y: 12, rx: 7, ry: 6 }, { x: 34, y: 28, rx: 8, ry: 7 },
      { x: 13, y: 29, rx: 8, ry: 7 }, { x: 24, y: 20, rx: 8, ry: 6 },
    ];
    carveCaverns(lv, chambers, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [1, 5], [5, 3]]);
    lv.stairsUp = { tx: 6, ty: 8 };
    lv.upTarget = 'stage7';
    lv.tiles[idx(lv, 6, 8)] = STAIRS_UP;
    lv.spawn = { x: 6.5 * TS, y: 9.6 * TS };
    seedOre(lv, 6, 8);
    for (const [x, y, phase] of [[5, 6, 0.5], [12, 7, 2], [23, 8, 1.1], [38, 12, 2.6],
      [24, 20, 0.9], [14, 29, 1.8], [34, 28, 3]]) {
      lv.decor.push({ kind: 'lantern', x: x * TS, y: y * TS, phase });
    }
    return captureOriginalTiles(lv);
  }

  function placeStalagmites(lv) {
    const byWall = [], inOpen = [];
    for (let ty = 1; ty < lv.h - 1; ty++) {
      for (let tx = 1; tx < lv.w - 1; tx++) {
        // Only put formations on existing floor, never replace a rock or wall.
        if (lv.tiles[idx(lv, tx, ty)] !== FLOOR) continue;
        if (Math.hypot(tx - lv.stairsUp.tx, ty - lv.stairsUp.ty) < 4) continue;
        // Keep the exit and the space used when returning upstairs clear.
        if (lv.stairsDown && Math.hypot(tx - lv.stairsDown.tx, ty - lv.stairsDown.ty) < 4) continue;
        if (lv.decor.some((d) => Math.hypot(tx + 0.5 - d.x / TS, ty + 0.5 - d.y / TS) < 0.9)) continue;
        const openSides = FOUR_WAYS.filter(([dx, dy]) => !TILES[lv.tiles[idx(lv, tx + dx, ty + dy)]].solid).length;
        if (openSides < 3) continue; // leave narrow passages clear
        if (openSides === 4 && FOUR_WAYS.some(([dx, dy]) => {
          const nx = tx + dx * 3, ny = ty + dy * 3;
          return !inBounds(lv, nx, ny) || TILES[lv.tiles[idx(lv, nx, ny)]].solid;
        })) continue; // a free-standing spike needs room on every side
        (openSides < 4 ? byWall : inOpen).push({ tx, ty });
      }
    }

    // Seed a mix of wall-side and free-standing spikes without closing off
    // any floor. Formations are spaced apart so the passages stay navigable.
    for (const candidates of [byWall, inOpen]) {
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = randInt(0, i);
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
      let placed = 0;
      for (const { tx, ty } of candidates) {
        let tooClose = false;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (lv.stalagmites.has(tileKey(tx + dx, ty + dy))) tooClose = true;
        }
        if (tooClose) continue;
        const key = tileKey(tx, ty);
        lv.stalagmites.add(key);
        const reachable = reachableOnEntry(lv);
        let connected = true;
        for (let y = 0; y < lv.h && connected; y++) {
          for (let x = 0; x < lv.w; x++) {
            if (!isSolidInLevel(lv, x, y) && !reachable[idx(lv, x, y)]) { connected = false; break; }
          }
        }
        if (!connected || !largeSlimeRoutesOpen(lv)) lv.stalagmites.delete(key);
        else if (++placed >= 24) break;
      }
    }
  }

  // A large slime's collision box is wider than a single tile. Keep a route
  // between chambers that accommodates its full body, not just its centre.
  function largeSlimeRoutesOpen(lv) {
    const radius = BALANCE.largeSlimeRadius;
    const fits = (tx, ty) => {
      const x = (tx + 0.5) * TS, y = (ty + 0.5) * TS;
      const x0 = Math.floor((x - radius) / TS), x1 = Math.floor((x + radius - 0.001) / TS);
      const y0 = Math.floor((y - radius) / TS), y1 = Math.floor((y + radius - 0.001) / TS);
      for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
        if (isSolidInLevel(lv, xx, yy)) return false;
      }
      return true;
    };
    const sx = Math.floor(lv.spawn.x / TS), sy = Math.floor(lv.spawn.y / TS);
    if (!fits(sx, sy)) return false;
    const seen = new Uint8Array(lv.w * lv.h);
    const start = idx(lv, sx, sy), queue = [start];
    seen[start] = 1;
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head], tx = current % lv.w, ty = Math.floor(current / lv.w);
      for (const [dx, dy] of FOUR_WAYS) {
        const nx = tx + dx, ny = ty + dy;
        if (!inBounds(lv, nx, ny)) continue;
        const next = idx(lv, nx, ny);
        if (seen[next] || !fits(nx, ny)) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    return STAGE4_CHAMBERS.every((room) => {
      for (let y = room.y - 3; y <= room.y + 3; y++) {
        for (let x = room.x - 4; x <= room.x + 4; x++) {
          if (inBounds(lv, x, y) && seen[idx(lv, x, y)]) return true;
        }
      }
      return false;
    });
  }

  // Seed walls within two tiles of open floor. Each stage has its own ores.
  function seedOre(lv, spawnTx, spawnTy) {
    // Build the altered wall before ore seeding, so its surface acquires the
    // same materials as the rest of this floor instead of looking pasted on.
    shapeExitOutcrop(lv);
    const dist = new Int16Array(lv.w * lv.h).fill(-1);
    const queue = [];

    for (let ty = 0; ty < lv.h; ty++) {
      for (let tx = 0; tx < lv.w; tx++) {
        if (!TILES[lv.tiles[idx(lv, tx, ty)]].solid) {
          dist[idx(lv, tx, ty)] = 0;
          queue.push([tx, ty]);
        }
      }
    }

    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let qi = 0; qi < queue.length; qi++) {
      const [tx, ty] = queue[qi];
      const d = dist[idx(lv, tx, ty)];
      if (d >= 2) continue;
      for (const [dx, dy] of dirs) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (!inBounds(lv, nx, ny)) continue;
        const ni = idx(lv, nx, ny);
        if (dist[ni] !== -1) continue;
        dist[ni] = d + 1;
        queue.push([nx, ny]);
      }
    }

    for (let ty = 1; ty < lv.h - 1; ty++) {
      for (let tx = 1; tx < lv.w - 1; tx++) {
        const i = idx(lv, tx, ty);
        if (lv.tiles[i] !== WALL) continue;
        if (dist[i] < 1 || dist[i] > 2) continue;

        const away = Math.hypot(tx - spawnTx, ty - spawnTy);
        const r = Math.random();
        if (lv.id === 'stage16') {
          if (r < 0.3) lv.tiles[i] = BASALT;
          else if (r < 0.5) lv.tiles[i] = OBSIDIAN;
          else if (r < 0.7) lv.tiles[i] = NICKEL;
          else lv.tiles[i] = BONE;
        } else if (lv.id === 'stage19') {
          // Warden's Approach: Vulcanite is rare, with nickel and basalt around it.
          if (r < 0.03) lv.tiles[i] = VULCANITE;
          else if (r < 0.6) lv.tiles[i] = NICKEL;
          else lv.tiles[i] = BASALT;
        } else if (lv.id === 'stage18') {
          // The Hearth of Magma: nickel and iron veins in basalt.
          if (r < 0.35) lv.tiles[i] = NICKEL;
          else if (r < 0.7) lv.tiles[i] = IRON;
          else lv.tiles[i] = BASALT;
        } else if (lv.id === 'stage17') {
          // Melting Sands: obsidian, nickel and iron veins in basalt. No stone.
          if (r < 0.3) lv.tiles[i] = OBSIDIAN;
          else if (r < 0.55) lv.tiles[i] = NICKEL;
          else if (r < 0.8) lv.tiles[i] = IRON;
          else lv.tiles[i] = BASALT;
        } else if (lv.id === 'stage15') {
          if (r < 0.3) lv.tiles[i] = NICKEL;
          else if (r < 0.5) lv.tiles[i] = OBSIDIAN;
          else if (r < 0.7) lv.tiles[i] = BASALT;
          else lv.tiles[i] = BONE;
        } else if (lv.id === 'stage14') {
          if (r < 0.27) lv.tiles[i] = BASALT;
          else if (r < 0.48) lv.tiles[i] = GOLD;
          else if (r < 0.75) lv.tiles[i] = OBSIDIAN;
          else lv.tiles[i] = BONE;
        } else if (lv.id === 'stage13') {
          if (r < 0.31) lv.tiles[i] = GOLD;
          else if (r < 0.48) lv.tiles[i] = DIAMOND;
          else if (r < 0.61) lv.tiles[i] = IRON;
          else if (r < 0.81) lv.tiles[i] = MOSSY_STONE;
          else lv.tiles[i] = BASALT;
        } else if (lv.id === 'stage12') {
          if (r < 0.2) lv.tiles[i] = DIAMOND;
          else if (r < 0.4) lv.tiles[i] = TITANIUM;
          else if (r < 0.62) lv.tiles[i] = GOLD;
          else lv.tiles[i] = MOSSY_STONE;
        } else if (lv.id === 'stage11') {
          if (r < 0.4) lv.tiles[i] = AMETHYST;
          else if (r < 0.65) lv.tiles[i] = QUARTZ;
          else lv.tiles[i] = STONE;
        } else if (lv.id === 'stage10') {
          lv.tiles[i] = r < 0.28 ? BLACK_AMETHYST : DARKSTONE;
        } else if (lv.id === 'stage9') {
          if (r < 0.22) lv.tiles[i] = SAPPHIRE;
          else if (r < 0.43) lv.tiles[i] = RUBY;
          else lv.tiles[i] = DARKSTONE;
        } else if (lv.id === 'stage8') {
          if (r < 0.2) lv.tiles[i] = RUBY;
          else if (r < 0.46) lv.tiles[i] = QUARTZ;
          else if (r < 0.72) lv.tiles[i] = SILVER;
          else lv.tiles[i] = STONE;
        } else if (lv.id === 'special') {
          if (r < 0.24) lv.tiles[i] = MERCURY;
          else if (r < 0.47) lv.tiles[i] = TITANIUM;
          else if (r < 0.69) lv.tiles[i] = IRIDIUM;
          else if (r < 0.86) lv.tiles[i] = QUARTZ;
          else lv.tiles[i] = STONE;
        } else if (lv.id === 'stage7') {
          if (r < 0.23) lv.tiles[i] = TITANIUM;
          else if (r < 0.46) lv.tiles[i] = IRIDIUM;
          else if (r < 0.66) lv.tiles[i] = COBALT;
          else if (r < 0.84) lv.tiles[i] = GOLD;
          else lv.tiles[i] = STONE;
        } else if (lv.id === 'stage6') {
          if (r < 0.27) lv.tiles[i] = GOLD;
          else if (r < 0.53) lv.tiles[i] = COBALT;
          else if (r < 0.79) lv.tiles[i] = QUARTZ;
          else lv.tiles[i] = STONE;
        } else if (lv.id === 'stage5') {
          if (r < 0.3) lv.tiles[i] = BAUXITE;
          else if (r < 0.58) lv.tiles[i] = IRON;
          else lv.tiles[i] = STONE;
        } else if (lv.id === 'stage4') {
          if (r < 0.22) lv.tiles[i] = GOLD;
          else if (r < 0.53) lv.tiles[i] = IRON;
          else lv.tiles[i] = STONE;
        } else if (lv.id === 'stage3') {
          if (r < 0.32) lv.tiles[i] = GOLD;
          else if (r < 0.68) lv.tiles[i] = SILVER;
          else lv.tiles[i] = STONE;
        } else if (lv.id === 'stage2') {
          const ironChance = clamp(0.13 + away / 400, 0.13, 0.24);
          const copperChance = clamp(0.12 + away / 300, 0.12, 0.26);
          if (r < ironChance) lv.tiles[i] = IRON;
          else if (r < ironChance + copperChance) lv.tiles[i] = COPPER;
          else if (r < ironChance + copperChance + 0.28) lv.tiles[i] = COAL;
          else lv.tiles[i] = STONE;
        } else {
          const copperChance = clamp(0.08 + away / 220, 0.08, 0.26);
          if (r < copperChance) lv.tiles[i] = COPPER;
          else if (r < copperChance + 0.3) lv.tiles[i] = COAL;
          else lv.tiles[i] = STONE;
        }
      }
    }

    const guaranteedOres = {
      stage4: [STONE, IRON, GOLD], stage5: [STONE, IRON, BAUXITE],
      stage6: [STONE, GOLD, COBALT, QUARTZ],
      stage7: [STONE, GOLD, COBALT, IRIDIUM, TITANIUM],
      stage8: [STONE, SILVER, QUARTZ, RUBY],
      stage9: [DARKSTONE, RUBY, SAPPHIRE],
      stage10: [DARKSTONE, BLACK_AMETHYST],
      stage11: [STONE, QUARTZ, AMETHYST],
      stage12: [GOLD, TITANIUM, MOSSY_STONE, DIAMOND],
      stage13: [GOLD, DIAMOND, MOSSY_STONE, IRON, BASALT],
      stage14: [BASALT, GOLD, OBSIDIAN, BONE],
      stage15: [BASALT, OBSIDIAN, NICKEL, BONE],
      stage16: [BASALT, OBSIDIAN, NICKEL, BONE],
      stage17: [OBSIDIAN, NICKEL, IRON, BASALT],
      stage18: [NICKEL, IRON, BASALT],
      stage19: [NICKEL, BASALT, VULCANITE],
      special: [STONE, TITANIUM, IRIDIUM, QUARTZ, MERCURY],
    };
    if (guaranteedOres[lv.id]) {
      // Even an unlucky random seed leaves at least one accessible vein of
      // each requested rock. Only edge rock can be selected for the fallback.
      const ores = guaranteedOres[lv.id];
      for (const wanted of ores) {
        if (lv.tiles.includes(wanted)) continue;
        for (let i = 0; i < lv.tiles.length; i++) {
          const current = lv.tiles[i];
          if (dist[i] !== 1 || !ores.includes(current)) continue;
          if (lv.tiles.filter((tile) => tile === current).length <= 1) continue;
          lv.tiles[i] = wanted;
          break;
        }
      }
      if (lv.id === 'stage14') {
        // Even with an extreme random seed, there are enough directly reachable
        // deposits of each material to make more than one of the new tools.
        const counts = Object.fromEntries(ores.map((ore) => [ore, 0]));
        for (let i = 0; i < lv.tiles.length; i++) if (dist[i] === 1 && Object.hasOwn(counts, lv.tiles[i])) counts[lv.tiles[i]]++;
        for (const wanted of ores) {
          for (let i = 0; counts[wanted] < 6 && i < lv.tiles.length; i++) {
            const current = lv.tiles[i];
            if (dist[i] !== 1 || current === wanted || !Object.hasOwn(counts, current) || counts[current] <= 6) continue;
            lv.tiles[i] = wanted; counts[current]--; counts[wanted]++;
          }
        }
      }
    }
  }

  /* ------------------------------------------------------------- inventory */

  const STACK_MAX = 99;

  function addItem(itemKey, count) {
    if (!Object.hasOwn(ITEMS, itemKey) || count <= 0) return count;
    let left = count;
    const toolDef = ITEMS[itemKey].isTool ? ITEMS[itemKey] : null;
    for (let i = 0; i < inventory.length && left > 0; i++) {
      const cell = inventory[i];
      if (!toolDef && cell && cell.item === itemKey && cell.count < STACK_MAX) {
        const move = Math.min(STACK_MAX - cell.count, left);
        cell.count += move;
        left -= move;
      }
    }
    for (let i = 0; i < inventory.length && left > 0; i++) {
      if (!inventory[i]) {
        const move = Math.min(toolDef ? 1 : STACK_MAX, left);
        inventory[i] = toolDef ? makeTool(toolDef.material, toolDef.kind) : { item: itemKey, count: move };
        left -= move;
      }
    }
    if (left !== count) {
      if (itemKey === 'mercury') state.mercuryDiscovered = true;
      syncBag();
      refreshStation(); // the open Melter/Forge should see new stock immediately
    }
    return left;
  }

  function countItem(itemKey) {
    let n = 0;
    for (const cell of inventory) if (cell && cell.item === itemKey) n += cell.count;
    return n;
  }

  function inventorySpace(itemKey) {
    let space = 0;
    for (const cell of inventory) {
      if (!cell) space += ITEMS[itemKey] && ITEMS[itemKey].isTool ? 1 : STACK_MAX;
      else if (cell.item === itemKey && !ITEMS[itemKey].isTool) space += Math.max(0, STACK_MAX - cell.count);
    }
    return space;
  }

  // Remove up to `n` of an item; returns how many were actually taken.
  function removeItem(itemKey, n) {
    let left = n;
    for (let i = inventory.length - 1; i >= 0 && left > 0; i--) {
      const cell = inventory[i];
      if (!cell || cell.item !== itemKey) continue;
      const take = Math.min(cell.count, left);
      cell.count -= take;
      left -= take;
      if (cell.count <= 0) inventory[i] = null;
    }
    if (left !== n) {
      syncBag();
      refreshStation();
    }
    return n - left;
  }

  // Plan an exchange on a copy first. Taking the smallest input stacks first
  // can free a slot even in a full bag; no ingredient is lost if output will
  // not fit. The original bag is changed only after the whole plan succeeds.
  function planExchange(input, inputCount, output, outputCount) {
    if (countItem(input) < inputCount) return null;
    const bag = inventory.map((cell) => cell ? { ...cell } : null);
    const sources = bag.map((cell, index) => ({ cell, index }))
      .filter(({ cell }) => cell && cell.item === input)
      .sort((a, b) => a.cell.count - b.cell.count);
    let remaining = inputCount;
    for (const { index } of sources) {
      const take = Math.min(bag[index].count, remaining);
      bag[index].count -= take;
      remaining -= take;
      if (bag[index].count === 0) bag[index] = null;
      if (!remaining) break;
    }
    let left = outputCount;
    for (const cell of bag) {
      if (!cell || cell.item !== output || cell.count >= STACK_MAX) continue;
      const amount = Math.min(STACK_MAX - cell.count, left);
      cell.count += amount;
      left -= amount;
      if (!left) break;
    }
    for (let i = 0; i < bag.length && left > 0; i++) {
      if (bag[i]) continue;
      const amount = Math.min(STACK_MAX, left);
      bag[i] = { item: output, count: amount };
      left -= amount;
    }
    return left ? null : bag;
  }

  function commitExchange(plan) {
    for (let i = 0; i < inventory.length; i++) inventory[i] = plan[i];
    syncBag();
  }

  // Halve each resource's total, not each stack independently. The chest and
  // the Melter are separate from the bag and are never part of the penalty.
  function halveResources() {
    const totals = new Map();
    for (const cell of inventory) {
      if (cell && !ITEMS[cell.item].isTool) totals.set(cell.item, (totals.get(cell.item) || 0) + cell.count);
    }
    let lost = 0;
    for (const [item, total] of totals) {
      lost += removeItem(item, total - Math.round(total / 2));
    }
    syncBag();
    refreshStation();
    return lost;
  }

  const bagSlots = [];
  const inventorySlots = [];
  let selectedInventory = null;
  let discardArmed = false;

  function makeSlot(tag = 'div') {
    const slot = document.createElement(tag); slot.className = 'slot';
    if (tag === 'button') slot.type = 'button';
    const gem = document.createElement('span'); gem.className = 'gem';
    const icon = document.createElement('span'); icon.className = 'slot-tool-icon';
    const count = document.createElement('span'); count.className = 'slot-count';
    slot.appendChild(gem); slot.appendChild(icon); slot.appendChild(count);
    return { slot, gem, icon, count };
  }

  // Inventory icons, one per weapon class. Static markup only; colour comes from the slot's --tool-color.
  const WEAPON_ICON_PATHS = {
    slashing: '<path d="M5 19 L19 5" /><path d="M4 12 L12 20" />',
    smashing: '<path d="M7 17 L13 11" /><rect x="11" y="3" width="10" height="7" rx="1.5" transform="rotate(45 16 6.5)" />',
    piercing: '<path d="M12 2 L15.5 8 L8.5 8 Z" fill="currentColor" /><path d="M12 8 L12 22" />',
  };
  function toolIconMarkup(def) {
    if (def.kind === 'pickaxe') return '⛏';
    const paths = WEAPON_ICON_PATHS[def.weaponClass || 'slashing'];
    return `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  }

  function paintSlot(cell, item) {
    const def = item && ITEMS[item.item];
    cell.slot.classList.toggle('has-item', !!def);
    cell.slot.classList.toggle('is-tool', !!(def && def.isTool));
    cell.slot.classList.toggle('is-ingot', !!(def && def.isIngot));
    cell.slot.classList.toggle('is-coin', !!(def && def.isCoin));
    cell.slot.classList.toggle('is-creature', !!(def && def.isCreature));
    cell.slot.classList.toggle('is-polished', !!(def && def.isPolished));
    if (def) {
      cell.gem.style.setProperty('--gem', def.color);
      cell.icon.style.setProperty('--tool-color', def.color);
      cell.icon.innerHTML = def.isTool ? toolIconMarkup(def) : '';
      cell.count.textContent = def.isTool ? String(item.durability) : item.count > 1 ? String(item.count) : '';
      cell.slot.title = def.isTool ? toolLabel(item) : `${def.name} ×${item.count}`;
    } else {
      cell.icon.textContent = cell.count.textContent = '';
      cell.slot.removeAttribute('title');
    }
  }

  function buildBag() {
    el.bag.innerHTML = ''; bagSlots.length = 0;
    for (let i = 0; i < 10; i++) {
      const cell = makeSlot(); el.bag.appendChild(cell.slot); bagSlots.push(cell);
    }
    syncBag();
  }

  function buildInventory() {
    el.inventoryGrid.innerHTML = ''; inventorySlots.length = 0;
    for (let i = 0; i < inventory.length; i++) {
      const cell = makeSlot('button');
      cell.slot.addEventListener('click', () => selectInventorySlot(i));
      cell.slot.addEventListener('dragstart', (event) => {
        if (inventory[i] && event.dataTransfer) event.dataTransfer.setData('text/plain', String(i));
      });
      cell.slot.addEventListener('dragover', (event) => event.preventDefault());
      cell.slot.addEventListener('drop', (event) => {
        event.preventDefault();
        const from = event.dataTransfer ? Number(event.dataTransfer.getData('text/plain')) : -1;
        if (Number.isInteger(from) && from >= 0 && from < inventory.length && inventory[from]) moveInventoryItem(from, i);
      });
      el.inventoryGrid.appendChild(cell.slot); inventorySlots.push(cell);
    }
    syncBag();
  }

  function syncBag() {
    for (let i = 0; i < bagSlots.length; i++) paintSlot(bagSlots[i], inventory[state.bagPage * 10 + i]);
    if (el.bagPageLabel) el.bagPageLabel.textContent = `${state.bagPage + 1}/2`;
    for (let i = 0; i < inventorySlots.length; i++) {
      const cell = inventorySlots[i], item = inventory[i];
      paintSlot(cell, item);
      cell.slot.classList.toggle('is-selected', selectedInventory === i);
      cell.slot.draggable = !!item;
      cell.slot.setAttribute('aria-label', `Slot ${i + 1}: ${item ? (ITEMS[item.item].isTool ? toolLabel(item) : ITEMS[item.item].name + ' ×' + item.count) : 'empty'}`);
    }
    if (el.equipPickaxe) el.equipPickaxe.textContent = `Pickaxe · Q\n${toolLabel(equipment.pickaxe)}`;
    if (el.equipSword) el.equipSword.textContent = `Sword · E\n${toolLabel(equipment.sword)}`;
    const selected = selectedInventory === null ? null : inventory[selectedInventory];
    if (el.inventoryEquip) el.inventoryEquip.disabled = !(selected && ITEMS[selected.item].isTool);
    if (el.inventoryDiscard) {
      el.inventoryDiscard.disabled = !selected;
      el.inventoryDiscard.textContent = discardArmed ? 'Confirm discard' : 'Discard selected';
    }
    if (el.inventoryCancelDiscard) el.inventoryCancelDiscard.classList.toggle('is-hidden', !discardArmed);
    if (el.inventoryDetail) el.inventoryDetail.textContent = selected
      ? (discardArmed ? `Discard all of ${ITEMS[selected.item].name}? This cannot be undone.`
        : ITEMS[selected.item].isTool ? toolLabel(selected) : `${ITEMS[selected.item].name} ×${selected.count}`)
      : 'Select an item to move, equip or discard it.';
    refreshTierBadges();
  }

  function switchBagPage() {
    if (state.mode !== 'playing') return false;
    state.bagPage = 1 - state.bagPage; syncBag(); return true;
  }

  function moveInventoryItem(from, to) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 ||
        from >= inventory.length || to >= inventory.length || !inventory[from]) return false;
    [inventory[from], inventory[to]] = [inventory[to], inventory[from]];
    selectedInventory = null; discardArmed = false; syncBag(); refreshStation(); return true;
  }

  function selectInventorySlot(index) {
    if (state.mode !== 'inventory' || index < 0 || index >= inventory.length) return false;
    if (selectedInventory !== null && selectedInventory !== index) return moveInventoryItem(selectedInventory, index);
    selectedInventory = selectedInventory === index ? null : (inventory[index] ? index : null);
    discardArmed = false; syncBag(); return true;
  }

  function equipInventoryTool(index) {
    if (!Number.isInteger(index) || index < 0 || index >= inventory.length) return false;
    const tool = inventory[index], def = tool && ITEMS[tool.item];
    if (!def || !def.isTool) return false;
    if (transformActive()) { showToast('Your tools wait until the Beast fades.'); return false; }
    inventory[index] = equipment[def.kind]; equipment[def.kind] = tool;
    selectedInventory = null; discardArmed = false;
    syncBag(); refreshStation(); return true;
  }

  function unequipTool(kind) {
    if (!['pickaxe', 'sword'].includes(kind) || !equipment[kind]) return false;
    const free = inventory.indexOf(null);
    if (free < 0) { el.inventoryDetail.textContent = 'Your bag is full. Make room before unequipping.'; return false; }
    inventory[free] = equipment[kind]; equipment[kind] = null;
    selectedInventory = null; discardArmed = false; syncBag(); refreshStation(); return true;
  }

  function useEquipmentSlot(kind) {
    const item = selectedInventory === null ? null : inventory[selectedInventory];
    if (item && ITEMS[item.item].isTool && ITEMS[item.item].kind === kind) return equipInventoryTool(selectedInventory);
    if (item) { el.inventoryDetail.textContent = `Select a ${kind} for this slot, or deselect to unequip.`; return false; }
    return unequipTool(kind);
  }

  function discardSelectedItem() {
    if (state.mode !== 'inventory' || selectedInventory === null || !inventory[selectedInventory]) return false;
    if (!discardArmed) { discardArmed = true; syncBag(); return false; }
    inventory[selectedInventory] = null; selectedInventory = null; discardArmed = false;
    syncBag(); refreshStation(); return true;
  }

  function openInventory() {
    if (state.mode !== 'playing') return false;
    state.mode = 'inventory'; selectedInventory = null; discardArmed = false;
    keys.clear(); clearTouchMove(); pointer.down = false;
    stage.classList.remove('is-playing'); el.inventoryMenu.classList.remove('is-hidden'); syncBag();
    return true;
  }

  function closeInventory() {
    if (state.mode !== 'inventory') return false;
    state.mode = 'playing'; selectedInventory = null; discardArmed = false; keys.clear();
    el.inventoryMenu.classList.add('is-hidden'); stage.classList.add('is-playing'); syncBag(); last = 0;
    return true;
  }

  /* ------------------------------------------------------------ storage */

  const storageRows = {};

  function buildStorage() {
    if (!el.storageRows) return;
    el.storageRows.innerHTML = '';
    for (const item of RESOURCE_ITEMS) {
      const def = ITEMS[item];
      const row = document.createElement('div');
      row.className = 'storage-row';
      const resource = document.createElement('span');
      resource.className = 'storage-resource';
      const gem = document.createElement('span');
      gem.className = def.isIngot ? 'gem is-ingot' : def.isCoin ? 'gem is-coin' :
        def.isCreature ? 'gem is-creature' : def.isPolished ? 'gem is-polished' : 'gem';
      gem.setAttribute('aria-hidden', 'true');
      gem.style.setProperty('--gem', def.color);
      const name = document.createElement('span');
      name.className = 'storage-resource-name';
      name.textContent = def.name;
      resource.appendChild(gem);
      resource.appendChild(name);

      const bag = document.createElement('span');
      bag.className = 'storage-amount';
      const stored = document.createElement('span');
      stored.className = 'storage-amount is-stored';
      const actions = document.createElement('span');
      actions.className = 'storage-actions';
      const deposit = document.createElement('button');
      deposit.type = 'button';
      deposit.className = 'storage-action';
      deposit.textContent = 'Store';
      deposit.setAttribute('aria-label', 'Store ' + def.name);
      deposit.title = 'Store one; Shift-click to store all';
      deposit.addEventListener('click', (e) => depositToStorage(item, e.shiftKey ? countItem(item) : 1));
      const withdraw = document.createElement('button');
      withdraw.type = 'button';
      withdraw.className = 'storage-action is-take';
      withdraw.textContent = 'Take';
      withdraw.setAttribute('aria-label', 'Take ' + def.name);
      withdraw.title = 'Take one; Shift-click to take all';
      withdraw.addEventListener('click', (e) => withdrawFromStorage(item, e.shiftKey ? storage[item] : 1));
      actions.appendChild(deposit);
      actions.appendChild(withdraw);
      row.appendChild(resource);
      row.appendChild(bag);
      row.appendChild(stored);
      row.appendChild(actions);
      el.storageRows.appendChild(row);
      storageRows[item] = { row, bag, stored, deposit, withdraw };
    }
  }

  function refreshStorage() {
    if (!el.storageRows) return;
    let canDeposit = false;
    let canWithdraw = false;
    let hasStored = false;
    for (const [item, row] of Object.entries(storageRows)) {
      const inBag = countItem(item);
      const inStorage = storage[item];
      row.row.classList.toggle('is-hidden', item === 'mercury' && !state.mercuryDiscovered);
      const space = inventorySpace(item);
      row.bag.textContent = String(inBag);
      row.stored.textContent = String(inStorage);
      row.row.setAttribute('aria-label', `${ITEMS[item].name}: ${inBag} in bag, ${inStorage} stored`);
      row.deposit.disabled = inBag === 0;
      row.withdraw.disabled = inStorage === 0 || space === 0;
      canDeposit ||= inBag > 0;
      canWithdraw ||= inStorage > 0 && space > 0;
      hasStored ||= inStorage > 0;
    }
    el.depositAll.disabled = !canDeposit;
    el.withdrawAll.disabled = !canWithdraw;
    el.storageHint.textContent = hasStored && !canWithdraw
      ? 'Your bag is full. Stored resources will stay safe here.'
      : 'Store or take one at a time · Shift-click for all.';
  }

  // Every transfer only removes what the other side can actually hold.
  function depositToStorage(item, amount) {
    if (!Object.hasOwn(storage, item) || amount <= 0) return 0;
    const moved = removeItem(item, amount);
    storage[item] += moved;
    refreshStation();
    return moved;
  }

  function withdrawFromStorage(item, amount) {
    if (!Object.hasOwn(storage, item) || amount <= 0) return 0;
    const wanted = Math.min(storage[item], amount);
    const left = addItem(item, wanted);
    const moved = wanted - left;
    storage[item] -= moved;
    if (moved > 0) {
      const chest = level.stations && level.stations.find((st) => st.kind === 'storage');
      if (chest) spawnPickup(item, moved, chest.x, chest.y - 12, { alreadyCollected: true });
    }
    refreshStation();
    return moved;
  }

  function depositEverything() {
    for (const item of Object.keys(storage)) depositToStorage(item, countItem(item));
  }

  function withdrawEverything() {
    for (const item of Object.keys(storage)) withdrawFromStorage(item, storage[item]);
  }

  /* ------------------------------------------------------------- tool belt */

  const toolButtons = {};

  function buildToolbelt() {
    for (const btn of el.toolbelt.querySelectorAll('.tool')) {
      const tool = btn.dataset.tool;
      toolButtons[tool] = btn;
      btn.addEventListener('click', () => selectTool(tool));
    }
    selectTool('pickaxe');
  }

  function selectTool(tool) {
    if (tool !== 'pickaxe' && tool !== 'sword') return;
    if (tool === 'pickaxe' && transformActive()) { showToast('The Beast has no pickaxe. Its fists do the work.'); return; }
    state.tool = tool;
    for (const [name, btn] of Object.entries(toolButtons)) {
      btn.classList.toggle('is-active', name === tool);
      btn.setAttribute('aria-pressed', name === tool ? 'true' : 'false');
    }
  }

  /* ------------------------------------------------ Home Base stations */

  const STATION_LABELS = { melter: 'Melter', forge: 'Forge', storage: 'Storage',
    press: 'Coin Press', trader: 'Coin Trader', polisher: 'Gem Polisher', elevator: 'Elevator' };

  function swordDamageFor(tier) {
    return tier >= 4 ? BALANCE.swordDamageT4 : tier >= 3 ? BALANCE.swordDamageT3 :
      tier >= 2 ? BALANCE.swordDamageT2 : BALANCE.swordDamage;
  }

  // Existing living Golems retain armour from the old Mercury damage bonus.
  function legacySwordDamageFor(tier, mercurySword) {
    return swordDamageFor(tier) * (mercurySword ? BALANCE.legacyMercuryMultiplier : 1);
  }

  function tierDamage() {
    const sword = equipment.sword;
    return sword ? TOOL_MATERIALS[ITEMS[sword.item].material].damage : BALANCE.swordDamage;
  }

  // Which weapon classes an enemy is weak or resistant to. Unlisted enemies take normal damage.
  function weaponMatchup(enemy) {
    if (!enemy) return null;
    // Slimes carry no kind of their own; any enemy without one is a slime.
    switch (enemy.kind || 'slime') {
      case 'slime': return enemy.purple ? { weak: ['slashing'], resist: ['piercing'] } : { weak: ['slashing'], resist: ['smashing'] };
      case 'mole': return { weak: ['smashing'], resist: ['piercing'] };
      case 'prospector': return enemy.skeleton ? { weak: ['slashing'], resist: ['piercing'] } : { weak: ['slashing'], resist: ['smashing'] };
      case 'golem': return enemy.mercury ? { weak: ['slashing'], resist: ['smashing'] } : { weak: ['smashing'], resist: ['piercing'] };
      case 'spider': case 'scorpion': return { weak: ['smashing'], resist: ['slashing'] };
      case 'crabock': return { weak: ['smashing'], resist: ['piercing', 'slashing'] };
      case 'ghost': case 'graveDigger': return { weak: ['piercing', 'slashing'], resist: ['smashing'] };
      case 'skeleton': case 'infectedSkeleton': return { weak: ['smashing'], resist: ['piercing'] };
      default: return null; // Magma Serpents and the Wardens have no matchups
    }
  }

  // Weakness doubles the damage dealt, and resistance halves it.
  function matchupMultiplier(enemy, weaponClass) {
    const m = weaponMatchup(enemy);
    if (!m) return 1;
    if (m.weak.includes(weaponClass)) return 2;
    if (m.resist.includes(weaponClass)) return 0.5;
    return 1;
  }

  function playerSwordDamage(enemy) {
    const weaponClass = weaponClassOf(equipment.sword);
    const silverBonus = equipment.sword && ITEMS[equipment.sword.item].material === 'silver' &&
      enemy && (enemy.kind === 'ghost' || enemy.kind === 'graveDigger') ? 1.5 : 1;
    const base = tierDamage() + WEAPON_CLASSES[weaponClass].damage;
    return base * silverBonus * (state.voidPowerTime > 0 ? BALANCE.voidPowerMultiplier : 1) *
      matchupMultiplier(enemy, weaponClass);
  }

  function pickaxeHits(def) {
    if (!def.hits || !equipment.pickaxe) return null;
    const material = ITEMS[equipment.pickaxe.item].material;
    // Vulcanite yields only to an obsidian pickaxe, at its full hit count.
    if (def.vulcanite) {
      if (material !== 'obsidian' && material !== 'vulcanite') return null;
      // A Vulcanite pickaxe takes two hits off Vulcanite too (see below).
      return material === 'vulcanite' ? Math.max(1, def.hits - 2) : def.hits;
    }
    const power = TOOL_MATERIALS[material].mining;
    const t3 = def.hitsByTier ? def.hitsByTier[2] : 1;
    let hits;
    if (power >= 4) hits = Math.max(1, t3 - (power - 2));
    else if (def.hitsByTier) hits = def.hitsByTier[power - 1];
    else hits = power >= 2 ? 1 : def.hits;
    // A Vulcanite pickaxe takes two fewer hits from every ore, never below one.
    if (material === 'vulcanite') hits = Math.max(1, hits - 2);
    return hits;
  }

  function refreshTierBadges() {
    for (const [kind, node] of [['pickaxe', el.pickTier], ['sword', el.swordTier]]) {
      if (!node) continue;
      const tool = equipment[kind];
      node.textContent = tool ? `${tool.durability}/${maxToolUses(tool)}` : 'EMPTY';
      if (toolButtons[kind]) {
        toolButtons[kind].classList.toggle('is-empty', !tool);
        toolButtons[kind].title = toolLabel(tool);
        toolButtons[kind].setAttribute('aria-label', `${kind}: ${toolLabel(tool)}`);
      }
    }
  }

  function useTool(kind) {
    const tool = equipment[kind];
    if (!tool) return;
    // Swords do not wear down while the Warden of Magma is being fought.
    if (kind === 'sword' && magmaWardenActive()) return;
    tool.durability -= 1;
    if (tool.durability <= 0) {
      if (kind === 'pickaxe') countPickaxeBreak();
      equipment[kind] = null;
      showToast(`${ITEMS[tool.item].name} broke. Equip another in your inventory.`);
    }
    syncBag();
  }

  function stationAt(wx, wy) {
    if (!level || !level.stations) return null;
    for (const st of level.stations) {
      if (Math.hypot(wx - st.x, wy - st.y) <= 34) return st;
    }
    return null;
  }

  function elevatorAt(wx, wy) {
    return level && level.elevators.find((lift) => Math.hypot(wx - lift.x, wy - lift.y) <= 24);
  }

  function useElevator(lift) {
    if (!lift || !level || !level.elevators.includes(lift) || state.mode !== 'playing') return false;
    if (Math.hypot(player.x - lift.x, player.y - lift.y) > 2.5 * TS) {
      showToast('Walk closer to the elevator.');
      return false;
    }
    openStation('elevator');
    return true;
  }

  function openStation(kind) {
    if (!el.station || !Object.hasOwn(STATION_LABELS, kind)) return;
    if (kind === 'elevator' && (!level || !level.elevators.length)) return;
    state.mode = 'station';
    state.openStation = kind;
    keys.clear();
    clearTouchMove();
    pointer.down = false;
    stage.classList.remove('is-playing');

    el.viewMelter.classList.toggle('is-hidden', kind !== 'melter');
    el.viewForge.classList.toggle('is-hidden', kind !== 'forge');
    el.viewStorage.classList.toggle('is-hidden', kind !== 'storage');
    el.viewPress.classList.toggle('is-hidden', kind !== 'press');
    el.viewTrader.classList.toggle('is-hidden', kind !== 'trader');
    el.viewPolisher.classList.toggle('is-hidden', kind !== 'polisher');
    el.viewElevator.classList.toggle('is-hidden', kind !== 'elevator');
    el.stationPanel.classList.toggle('is-storage', kind === 'storage');
    el.station.setAttribute('aria-label', STATION_LABELS[kind]);
    el.station.classList.remove('is-hidden');
    if (kind === 'press') el.pressHint.textContent = 'Melt Bauxite first to make Aluminum.';
    if (kind === 'trader') el.traderHint.textContent = 'Press each new coin to unlock its coal exchange.';
    if (kind === 'polisher') el.polisherHint.textContent = 'One raw gem makes one polished gem.';
    refreshStation();
  }

  function closeStation() {
    if (state.mode !== 'station') return;
    if (state.openStation === 'forge') leaveForge();
    state.mode = 'playing';
    state.openStation = null;
    el.station.classList.add('is-hidden');
    stage.classList.add('is-playing');
    last = 0; // avoid a huge dt from the paused frames
  }

  const elevatorButtons = [];

  function buildElevatorUI() {
    el.elevatorFloors.innerHTML = '';
    elevatorButtons.length = 0;
    for (const floor of ELEVATOR_FLOORS) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'elevator-floor';
      const number = document.createElement('span');
      number.className = 'elevator-floor-number'; number.textContent = floor.number;
      const labels = document.createElement('span'); labels.className = 'elevator-floor-name';
      const name = document.createElement('strong'), status = document.createElement('small');
      labels.appendChild(name); labels.appendChild(status);
      button.appendChild(number); button.appendChild(labels);
      button.addEventListener('click', () => travelByElevator(floor.id));
      el.elevatorFloors.appendChild(button);
      elevatorButtons.push({ floor, button, name, status });
    }
  }

  function refreshElevator() {
    const readyToReactivate = !state.elevatorUnlocked && level && !!levels.stage7 &&
      (level.id === 'stage7' || level.id === 'home');
    el.elevatorStatus.textContent = state.elevatorUnlocked
      ? 'Power restored. Travel between floors you have visited.'
      : readyToReactivate ? 'Reactivate the elevator network to travel between visited floors.'
        : levels.stage7 ? 'Offline. Reactivate an elevator at Stage 7 or Home Base.'
          : 'Offline. Reach Stage 7 to reactivate the elevator network.';
    el.elevatorActivate.classList.toggle('is-hidden', !readyToReactivate);
    el.elevatorActivate.disabled = !readyToReactivate;
    for (const { floor, button, name, status } of elevatorButtons) {
      const visited = !!levels[floor.id];
      const here = level && floor.id === level.id;
      name.textContent = visited ? floor.name : 'Undiscovered';
      status.textContent = !visited ? 'Not visited' : here ? 'You are here' : state.elevatorUnlocked ? 'Travel' : 'Offline';
      button.disabled = !state.elevatorUnlocked || !visited || here;
      button.classList.toggle('is-current', !!here);
      button.setAttribute('aria-label', `Floor ${floor.number}: ${name.textContent} · ${status.textContent}`);
    }
  }

  function activateElevator() {
    if (state.mode !== 'station' || state.openStation !== 'elevator' || !level ||
        !['home', 'stage7'].includes(level.id) || !levels.stage7 || state.elevatorUnlocked) return false;
    state.elevatorUnlocked = true;
    Sound.forge();
    showToast('Elevator network reactivated!');
    refreshElevator();
    return true;
  }

  function travelByElevator(id) {
    if (state.mode !== 'station' || state.openStation !== 'elevator' || !state.elevatorUnlocked ||
        !ELEVATOR_FLOORS.some((floor) => floor.id === id) || !levels[id] || id === level.id) return false;
    const destination = ELEVATOR_FLOORS.find((floor) => floor.id === id);
    closeStation();
    enterLevel(id, `Elevator: ${destination.name}`); // normal area resets and loot handling still apply
    // Arrive beside the staircase at the destination's elevator, not on a stair.
    const landing = level.elevators[0];
    player.x = camera.x = landing ? landing.x : level.spawn.x;
    player.y = camera.y = landing ? landing.y : level.spawn.y;
    state.transitionLock = 0.6;
    return true;
  }

  const gemUi = {};

  function buildGemUI() {
    el.polisherGems.innerHTML = '';
    el.traderGems.innerHTML = '';
    function makeRow(container, kind, polished, selling) {
      const row = document.createElement('div'); row.className = 'coin-row';
      const icon = document.createElement('span'); icon.className = 'coin-icon gem-mark';
      icon.style.setProperty('--gem', ITEMS[selling ? polished : kind].color);
      icon.textContent = '◆'; icon.setAttribute('aria-hidden', 'true');
      const detail = document.createElement('span'); detail.className = 'coin-details';
      const title = document.createElement('strong');
      const sale = gemSale(kind), reward = `${sale.count} ${ITEMS[sale.item].name}${sale.count === 1 ? '' : 's'}`;
      title.textContent = selling ? `${ITEMS[polished].name} → ${reward}`
        : `${ITEMS[kind].name} → ${ITEMS[polished].name}`;
      const status = document.createElement('small');
      detail.appendChild(title); detail.appendChild(status);
      const button = document.createElement('button'); button.type = 'button';
      button.id = `${selling ? 'sell' : 'polish'}-${kind}`;
      button.className = 'coin-action gem-action'; button.textContent = selling ? 'Sell' : 'Polish';
      button.setAttribute('aria-label', selling ? `Sell ${ITEMS[polished].name} for ${reward}`
        : `Polish ${ITEMS[kind].name}`);
      button.addEventListener('click', () => selling ? sellPolishedGem(kind) : polishGem(kind));
      row.appendChild(icon); row.appendChild(detail); row.appendChild(button); container.appendChild(row);
      return { button, status };
    }
    for (const [kind, polished] of Object.entries(GEM_RECIPES)) {
      gemUi[kind] = { polish: makeRow(el.polisherGems, kind, polished, false),
        sell: makeRow(el.traderGems, kind, polished, true) };
    }
  }

  function refreshGems() {
    for (const [kind, polished] of Object.entries(GEM_RECIPES)) {
      const ui = gemUi[kind];
      if (!ui) continue;
      const raw = countItem(kind), finished = countItem(polished);
      const canPolish = !!planExchange(kind, 1, polished, 1);
      const sale = gemSale(kind);
      const canSell = !!planExchange(polished, 1, sale.item, sale.count);
      ui.polish.button.disabled = !canPolish;
      ui.polish.status.textContent = `${raw} raw in bag${raw && !canPolish ? ' · bag full' : ''}`;
      ui.sell.button.disabled = !canSell;
      ui.sell.status.textContent = `${finished} polished in bag${finished && !canSell ? ' · bag full' : ''}`;
    }
  }

  function polishGem(kind) {
    if (!Object.hasOwn(GEM_RECIPES, kind) || !level || !level.isBase) return false;
    const polished = GEM_RECIPES[kind], plan = planExchange(kind, 1, polished, 1);
    if (!plan) {
      refreshStation();
      el.polisherHint.textContent = countItem(kind) ? 'Your bag is full. Make room for the polished gem.'
        : `No ${ITEMS[kind].name} in your bag.`;
      return false;
    }
    commitExchange(plan); refreshStation();
    el.polisherHint.textContent = `Polished one ${ITEMS[kind].name}!`;
    const station = level.stations.find((st) => st.kind === 'polisher');
    if (station) spawnPickup(polished, 1, station.x, station.y - 12, { alreadyCollected: true });
    Sound.pickup();
    return true;
  }

  function sellPolishedGem(kind) {
    if (!Object.hasOwn(GEM_RECIPES, kind) || !level || !level.isBase) return false;
    const polished = GEM_RECIPES[kind], sale = gemSale(kind);
    const reward = `${sale.count} ${ITEMS[sale.item].name}${sale.count === 1 ? '' : 's'}`;
    const plan = planExchange(polished, 1, sale.item, sale.count);
    if (!plan) {
      refreshStation();
      el.traderHint.textContent = countItem(polished) ? `Your bag is full. Make room for ${reward}.`
        : `No ${ITEMS[polished].name} in your bag.`;
      return false;
    }
    commitExchange(plan); refreshStation();
    el.traderHint.textContent = `Sold ${ITEMS[polished].name} for ${reward}.`;
    const station = level.stations.find((st) => st.kind === 'trader');
    if (station) spawnPickup(sale.item, sale.count, station.x, station.y - 12, { alreadyCollected: true });
    Sound.pickup();
    return true;
  }

  // Keep the open menu's numbers in step with the bag.
  function refreshStation() {
    if (!el.viewMelter) return;

    // --- melter ---
    const ore = melter.selectedOre;
    const result = INGOT_FOR_ORE[ore];
    const fuelReady = melter.coal > 0;
    const inputReady = melter[ore] > 0;
    el.slotFuel.classList.toggle('is-filled', fuelReady);
    el.slotInput.classList.toggle('is-filled', inputReady);
    el.inputLabel.textContent = `Top · ${ITEMS[ore].name} ore`;
    el.fuelGem.style.setProperty('--gem', ITEMS.coal.color);
    el.inputGem.style.setProperty('--gem', ITEMS[ore].color);
    el.fuelGem.style.display = fuelReady ? 'block' : 'none';
    el.inputGem.style.display = inputReady ? 'block' : 'none';
    el.fuelCount.textContent = fuelReady ? String(melter.coal) : '';
    el.inputCount.textContent = inputReady ? String(melter[ore]) : '';
    for (const [kind, button] of [['copper', el.oreCopper], ['iron', el.oreIron], ['silver', el.oreSilver], ['titanium', el.oreTitanium], ['bauxite', el.oreBauxite]]) {
      button.classList.toggle('is-active', kind === ore);
      button.setAttribute('aria-pressed', kind === ore ? 'true' : 'false');
    }

    const ingredientsReady = melter.coal >= MELT_COAL && melter[ore] >= MELT_ORE;
    const roomForIngot = inventorySpace(result) > 0;
    el.meltBtn.disabled = !ingredientsReady || !roomForIngot;
    if (ingredientsReady && !roomForIngot) {
      el.melterHint.textContent = 'Your bag is full. Make room for the output first.';
    } else if (ingredientsReady) {
      el.melterHint.textContent = `Ready! Melts all at once: ${meltCount()} ${ITEMS[result].name} (one coal and one ${ore} each).`;
    } else if (!fuelReady && !inputReady) {
      el.melterHint.textContent = 'Choose an ore, then click a slot to load it · Shift-click to return items.';
    } else if (!fuelReady) {
      el.melterHint.textContent = 'Needs coal in the bottom fuel slot.';
    } else {
      el.melterHint.textContent = `Needs ${ore} ore in the top slot.`;
    }

    // --- forge ---
    el.forgeMercury.classList.toggle('is-hidden', !state.mercuryDiscovered);
    refreshForgeBench();
    el.forgeMercuryCount.textContent = `${countItem('mercury')} Mercury in bag`;
    el.upgradeMercury.disabled = !equipment.sword || equipment.sword.mercury || countItem('mercury') < 3;
    el.upgradeMercury.textContent = equipment.sword && equipment.sword.mercury ? 'Applied' : '3 Mercury';

    refreshTierBadges();
    refreshStorage();
    refreshCoins();
    refreshGems();
    refreshElevator();
  }

  function selectMelterOre(ore) {
    if (!Object.hasOwn(INGOT_FOR_ORE, ore)) return false;
    const other = Object.keys(INGOT_FOR_ORE).find((kind) => kind !== ore && melter[kind] > 0);
    if (other) {
      el.melterHint.textContent = `Shift-click the top slot to return its ${other} before switching.`;
      return false;
    }
    melter.selectedOre = ore;
    refreshStation();
    return true;
  }

  function loadSlot(kind) {
    // Clicking a slot loads one item from the bag; clicking again adds more.
    if (kind !== 'coal' && !Object.hasOwn(INGOT_FOR_ORE, kind)) return;
    if (kind !== 'coal' && kind !== melter.selectedOre && !selectMelterOre(kind)) return;
    const loaded = removeItem(kind, 1) === 1;
    if (loaded) melter[kind] += 1;
    refreshStation();
    if (!loaded) el.melterHint.textContent = `No ${kind} in your bag.`;
  }

  function emptySlot(kind) {
    // Shift-click returns what fits. Anything else stays safely in the slot.
    if ((kind !== 'coal' && !Object.hasOwn(INGOT_FOR_ORE, kind)) || melter[kind] <= 0) return;
    const loaded = melter[kind];
    const left = addItem(kind, loaded);
    const returned = loaded - left;
    melter[kind] = left;
    if (returned > 0) {
      const furnace = level.stations && level.stations.find((st) => st.kind === 'melter');
      if (furnace) spawnPickup(kind, returned, furnace.x, furnace.y - 20, { alreadyCollected: true });
    }
    refreshStation();
    if (left > 0) el.melterHint.textContent = 'Your bag is full. The rest stays in the Melter.';
  }

  // One coal and one ore make one ingot. A click melts all that is loaded, up to the room in the bag.
  function meltCount() {
    const ore = melter.selectedOre, result = INGOT_FOR_ORE[ore];
    return Math.max(0, Math.min(Math.floor(melter.coal / MELT_COAL), Math.floor(melter[ore] / MELT_ORE), inventorySpace(result)));
  }

  function melt() {
    const ore = melter.selectedOre;
    const result = INGOT_FOR_ORE[ore];
    const count = meltCount();
    if (count < 1) {
      refreshStation();
      return false;
    }
    const furnace = level.stations && level.stations.find((st) => st.kind === 'melter');
    if (!furnace) return false;

    melter.coal -= count * MELT_COAL;
    melter[ore] -= count * MELT_ORE;
    refreshStation();
    closeStation();

    // The menu closes first, so the flame and the flying ingots are visible.
    const mouthX = furnace.x + 8.5;
    const mouthY = furnace.y - 32;
    melterBursts.push({ x: mouthX, y: mouthY, age: 0, duration: 1.25 });
    spawnPickup(result, count, mouthX, mouthY, { delay: 0.16, rise: 46, source: 'melter' });
    Sound.melt();
    return true;
  }

  function refreshCoins() {
    for (const [kind, recipe] of Object.entries(COINS)) {
      const ui = coinUi[kind];
      const material = countItem(recipe.input);
      const coins = countItem(recipe.coin);
      const canPress = !!planExchange(recipe.input, 1, recipe.coin, 1);
      const canTrade = traderUnlocked[kind] && !!planExchange(recipe.coin, recipe.cost, 'coal', recipe.coal);
      ui.count.textContent = `${material} in bag${material && !canPress ? ' · bag full' : ''}`;
      ui.press.disabled = !canPress;
      ui.press.title = material ? (canPress ? 'Press one coin' : 'Make room in your bag first') : `Needs ${ITEMS[recipe.input].name} in your bag`;
      ui.trade.disabled = !canTrade;
      ui.trade.textContent = traderUnlocked[kind] ? 'Trade' : 'Locked';
      ui.status.textContent = traderUnlocked[kind]
        ? `Available · ${coins} in bag${coins >= recipe.cost && !canTrade ? ' · bag full' : ''}`
        : `Locked · press ${kind === 'aluminum' ? 'an' : 'a'} ${ITEMS[recipe.coin].name}`;
    }
    const axolotls = countItem('axolotl');
    const canSell = !!planExchange('axolotl', 1, 'goldCoin', 1);
    el.tradeAxolotl.disabled = !canSell;
    el.tradeAxolotlStatus.textContent = `${axolotls} in bag${axolotls && !canSell ? ' · bag full' : ''}`;
  }

  function pressCoin(kind) {
    if (!Object.hasOwn(COINS, kind) || !level || !level.isBase) return false;
    const recipe = COINS[kind];
    const plan = planExchange(recipe.input, 1, recipe.coin, 1);
    if (!plan) {
      refreshStation();
      el.pressHint.textContent = countItem(recipe.input) ? 'Your bag is full. Make room for the coin first.' : `Needs ${ITEMS[recipe.input].name} in your bag.`;
      return false;
    }
    commitExchange(plan);
    const unlockedNow = !traderUnlocked[kind];
    traderUnlocked[kind] = true;
    refreshStation();
    el.pressHint.textContent = unlockedNow
      ? `${ITEMS[recipe.coin].name} pressed! Its coal trade is now unlocked.`
      : `${ITEMS[recipe.coin].name} pressed.`;
    const station = level.stations.find((st) => st.kind === 'press');
    if (station) spawnPickup(recipe.coin, 1, station.x, station.y - 12, { alreadyCollected: true });
    Sound.pickup();
    return true;
  }

  function tradeCoin(kind) {
    if (!Object.hasOwn(COINS, kind) || !level || !level.isBase || !traderUnlocked[kind]) return false;
    const recipe = COINS[kind];
    const plan = planExchange(recipe.coin, recipe.cost, 'coal', recipe.coal);
    if (!plan) {
      refreshStation();
      el.traderHint.textContent = countItem(recipe.coin) < recipe.cost
        ? `Needs ${recipe.cost} ${ITEMS[recipe.coin].name}${recipe.cost === 1 ? '' : 's'} in your bag.`
        : 'Your bag is full. Make room for the coal first.';
      return false;
    }
    commitExchange(plan);
    refreshStation();
    el.traderHint.textContent = `Traded for ${recipe.coal} Coal.`;
    const station = level.stations.find((st) => st.kind === 'trader');
    if (station) spawnPickup('coal', recipe.coal, station.x, station.y - 12, { alreadyCollected: true });
    Sound.pickup();
    return true;
  }

  function sellAxolotl() {
    if (!level || !level.isBase) return false;
    const plan = planExchange('axolotl', 1, 'goldCoin', 1);
    if (!plan) {
      refreshStation();
      el.traderHint.textContent = countItem('axolotl') ? 'Your bag is full. Make room for the Gold Coin.' : 'No Axolotls in your bag.';
      return false;
    }
    commitExchange(plan);
    refreshStation();
    el.traderHint.textContent = 'Sold an Axolotl for 1 Gold Coin.';
    const station = level.stations.find((st) => st.kind === 'trader');
    if (station) spawnPickup('goldCoin', 1, station.x, station.y - 12, { alreadyCollected: true });
    Sound.pickup();
    return true;
  }

  /* ------------------------------------------------------------------ forge
     The forge holds up to three matching materials in its slots. Pick a tool,
     then press FORGE to start a short job. Stone tools carve along the dotted
     line; metal tools pour into a mold and release in the green band. While a
     job runs the materials belong to the forge. Closing the forge returns them to
     the bag, and Back or a spilled pour returns them to the slots. */
  const FORGE_CARVE_PATH = [[36, 150], [92, 52], [146, 138], [200, 46], [256, 140], [290, 84]];
  const FORGE_CARVE_RADIUS = 16;
  const FORGE_CARVE_DONE = 0.9;
  const FORGE_POUR_RATE = 0.5; // share of the mold per second while held
  const FORGE_POUR_INNER = [0.65, 0.8]; // green bar: full durability
  const FORGE_POUR_OUTER = [0.5, 0.95]; // wider bar: the tool is 5 durability lower
  const FORGE_WORN_DURABILITY = 5;
  const FORGE_MOLD = [[108, 62], [212, 62], [236, 100], [212, 138], [108, 138]];
  const FORGE_GAUGE = { x: 262, top: 30, bottom: 170, width: 20 };
  const forgeSamplePoints = [];
  (function sampleCarvePath() {
    for (let i = 1; i < FORGE_CARVE_PATH.length; i++) {
      const [x0, y0] = FORGE_CARVE_PATH[i - 1], [x1, y1] = FORGE_CARVE_PATH[i];
      const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 10);
      for (let s = 0; s < steps; s++) forgeSamplePoints.push([x0 + (x1 - x0) * s / steps, y0 + (y1 - y0) * s / steps]);
    }
    forgeSamplePoints.push(FORGE_CARVE_PATH[FORGE_CARVE_PATH.length - 1]);
  })();
  const forgeBench = { items: [], option: null, job: null, drawing: false, lastCarve: null, carved: [], level: 0, pouring: false, running: false, last: 0, result: null, shownResult: null };

  function forgeOpen() { return !!level && level.isBase && state.mode === 'station' && state.openStation === 'forge'; }

  // Stone (any of the three) is one family; each metal is its own.
  function forgeFamily(itemKey) {
    if (STONE_MATERIALS.includes(itemKey)) return 'stone';
    return Object.keys(TOOL_MATERIALS).find((material) => TOOL_MATERIALS[material].ingredient === itemKey) || null;
  }

  function forgeBagMaterials() {
    const counts = new Map();
    for (const cell of inventory) {
      if (cell && !ITEMS[cell.item].isTool && forgeFamily(cell.item)) counts.set(cell.item, (counts.get(cell.item) || 0) + cell.count);
    }
    return [...counts];
  }

  function forgeToolOptions(family) {
    if (!family) return [];
    return FORGE_OPTIONS.filter((option) => {
      const [kind, weaponClass] = forgeOptionSpec(option);
      return !!toolKey(family, kind, weaponClass);
    });
  }

  function forgeJobText(family) {
    return family === 'stone' ? 'Drag along the dotted line to carve the stone head. Leaving now loses a material.'
      : 'Hold on the mold to pour. Release in the green bar for full durability; the wider bar costs 5. Leaving now loses a material.';
  }

  // Moves one bag item into the next free forge slot.
  function placeForgeItem(itemKey) {
    if (!forgeOpen() || forgeBench.job || forgeBench.items.length >= 3) return false;
    const family = forgeFamily(itemKey);
    if (!family || countItem(itemKey) < 1) return false;
    if (forgeBench.items.length && forgeFamily(forgeBench.items[0]) !== family) return false;
    removeItem(itemKey, 1); forgeBench.items.push(itemKey); forgeBench.result = null; syncBag(); refreshStation();
    return true;
  }

  // Takes a slotted item back into the bag. A full bag keeps it in the slot.
  function takeForgeItem(index) {
    if (!forgeOpen() || forgeBench.job || !forgeBench.items[index]) return false;
    if (addItem(forgeBench.items[index], 1)) return false;
    forgeBench.items.splice(index, 1); forgeBench.result = null; syncBag(); refreshStation();
    return true;
  }

  function returnForgeItems() {
    forgeBench.items = forgeBench.items.filter((item) => addItem(item, 1) > 0);
    syncBag();
  }

  function selectForgeTool(option) {
    if (!forgeOpen() || forgeBench.job || !forgeToolOptions(forgeFamily(forgeBench.items[0])).includes(option)) return false;
    forgeBench.option = option; forgeBench.result = null; refreshStation();
    return true;
  }

  function forgeCarvedShare() { return forgeBench.carved.filter(Boolean).length / forgeSamplePoints.length; }

  // Carving counts only where the pointer passes near the dotted path.
  function forgeCarveAt(x, y) {
    const job = forgeBench.job;
    if (!job || job.family !== 'stone') return false;
    let hit = false;
    forgeSamplePoints.forEach(([px, py], i) => {
      if (!forgeBench.carved[i] && Math.hypot(px - x, py - y) <= FORGE_CARVE_RADIUS) { forgeBench.carved[i] = true; hit = true; }
    });
    if (hit && forgeCarvedShare() >= FORGE_CARVE_DONE) forgeFinish('made');
    return hit;
  }

  // Fills in the path between pointer samples so fast strokes still count.
  function forgeCarveTo(x, y) {
    const from = forgeBench.lastCarve || [x, y];
    const steps = Math.max(1, Math.ceil(Math.hypot(x - from[0], y - from[1]) / 4));
    for (let s = 1; s <= steps; s++) forgeCarveAt(from[0] + (x - from[0]) * s / steps, from[1] + (y - from[1]) * s / steps);
    forgeBench.lastCarve = [x, y];
  }

  function forgePourStart() {
    const job = forgeBench.job;
    if (!job || job.family === 'stone') return false;
    forgeBench.pouring = true;
    el.forgeJobHint.textContent = 'Pouring… release in the green band.';
    return true;
  }

  // Advances the pour by dt seconds. Holding past the mold's edge spills it.
  function forgeStep(dt) {
    if (!forgeBench.job || forgeBench.job.family === 'stone' || !forgeBench.pouring) return;
    forgeBench.level = Math.min(1, forgeBench.level + FORGE_POUR_RATE * dt);
    if (forgeBench.level >= 1) forgeFinish('failed', 'The metal spilled over the mold.');
  }

  // Releasing ends the pour: the inner bar makes the tool, the outer bar makes it 5 durability
  // lower, and anywhere else the craft fails.
  function forgePourRelease() {
    const job = forgeBench.job;
    if (!job || !forgeBench.pouring) return false;
    forgeBench.pouring = false;
    const amount = forgeBench.level;
    const inRange = (range) => amount >= range[0] && amount <= range[1];
    if (inRange(FORGE_POUR_INNER)) forgeFinish('made');
    else if (inRange(FORGE_POUR_OUTER)) forgeFinish('worn');
    else forgeFinish('failed', amount > FORGE_POUR_OUTER[1] ? 'Too much metal spilled over.' : 'Not enough metal reached the mold.');
    return true;
  }

  function startForgeJob() {
    if (!forgeOpen() || forgeBench.job || forgeBench.items.length !== 3 || !forgeBench.option) return false;
    const family = forgeFamily(forgeBench.items[0]);
    const [kind, weaponClass] = forgeOptionSpec(forgeBench.option);
    if (!toolKey(family, kind, weaponClass)) return false;
    if (inventory.indexOf(null) < 0) { el.forgeHint.textContent = 'Make room in your bag for the tool first.'; refreshStation(); return false; }
    forgeBench.job = { family, kind, weaponClass, items: forgeBench.items };
    forgeBench.result = null;
    forgeBench.items = [];
    forgeBench.carved = forgeSamplePoints.map(() => false);
    forgeBench.level = 0; forgeBench.pouring = false; forgeBench.drawing = false; forgeBench.lastCarve = null;
    el.forgeJobHint.textContent = forgeJobText(family);
    el.forgeHint.textContent = '';
    forgeStartLoop();
    refreshStation();
    return true;
  }

  // Ends a job. 'made' and 'worn' add the tool to the bag ('worn' has less durability).
  // 'failed' loses one material and returns the other two. 'back' keeps everything in the forge.
  // Each outcome sets the result banner, which shows until the next action.
  function forgeFinish(outcome, message = '') {
    const job = forgeBench.job;
    if (!job) return false;
    forgeBench.job = null; forgeBench.drawing = false; forgeBench.pouring = false; forgeBench.lastCarve = null;
    forgeBench.result = null;
    const free = inventory.indexOf(null);
    const key = toolKey(job.family, job.kind, job.weaponClass);
    if (outcome === 'made' || outcome === 'worn') {
      if (free >= 0) {
        const worn = outcome === 'worn';
        const tool = makeTool(job.family, job.kind, false, job.weaponClass);
        if (worn) tool.durability = Math.max(1, tool.durability - FORGE_WORN_DURABILITY);
        inventory[free] = tool;
        syncBag(); Sound.forge();
        achievementsForCraft(job);
        forgeBench.result = {
          tone: worn ? 'worn' : 'made', def: ITEMS[key], title: `${ITEMS[key].name} crafted!`,
          note: worn ? `The pour missed the green bar, so it has ${FORGE_WORN_DURABILITY} durability less.` : 'Open your inventory to equip it.',
        };
        el.forgeHint.textContent = worn
          ? `Crafted ${ITEMS[key].name}, but the pour missed the green bar: ${FORGE_WORN_DURABILITY} durability lower.`
          : `Crafted ${ITEMS[key].name}. Open your inventory to equip it.`;
        refreshStation();
        return true;
      }
      forgeBench.items = job.items;
      el.forgeHint.textContent = 'Make room in your bag for the tool. Your materials are back in the forge.';
    } else if (outcome === 'failed') {
      // One material is lost. Two go back to the bag, or stay in the forge if the bag is full.
      forgeBench.items = job.items.slice(0, 2).filter((item) => addItem(item, 1) > 0);
      syncBag();
      forgeBench.result = {
        tone: 'failed', def: null, title: 'Craft failed',
        note: 'One material was lost. The other two are back in your bag (or the forge, if the bag is full).',
      };
      el.forgeHint.textContent = `${message} The craft failed and one material was lost.`;
    } else {
      forgeBench.items = job.items;
      el.forgeHint.textContent = message;
    }
    refreshStation();
    return false;
  }

  // Leaving the forge mid-craft (Close, Escape or the station button) is a failed craft:
  // one material is lost and the rest return to the bag. There is no free retry.
  function leaveForge() {
    if (forgeBench.job) forgeFinish('failed', 'You left the forge mid-craft.');
    returnForgeItems();
    forgeBench.option = null; forgeBench.result = null;
  }

  // For run ends that discard the inventory: nothing goes back to the bag.
  function clearForgeBench() {
    forgeBench.items = []; forgeBench.job = null; forgeBench.option = null; forgeBench.result = null; forgeBench.shownResult = null;
    forgeBench.drawing = false; forgeBench.pouring = false;
  }

  function forgeStartLoop() {
    if (forgeBench.running) return;
    forgeBench.running = true; forgeBench.last = 0;
    requestAnimationFrame(forgeFrame);
  }

  function forgeFrame(now) {
    if (!forgeBench.job) { forgeBench.running = false; return; }
    const dt = forgeBench.last ? Math.min(0.1, (now - forgeBench.last) / 1000) : 0;
    forgeBench.last = now;
    forgeStep(dt);
    drawForgeJob();
    requestAnimationFrame(forgeFrame);
  }

  function forgeCanvasPoint(e) {
    const rect = el.forgeCanvas.getBoundingClientRect();
    return [(e.clientX - rect.left) * el.forgeCanvas.width / rect.width, (e.clientY - rect.top) * el.forgeCanvas.height / rect.height];
  }

  function drawForgeJob() {
    const canvasEl = el.forgeCanvas, ctx2 = canvasEl && canvasEl.getContext && canvasEl.getContext('2d');
    const job = forgeBench.job;
    if (!ctx2 || !job) return;
    const W = canvasEl.width, H = canvasEl.height;
    ctx2.clearRect(0, 0, W, H);
    if (job.family === 'stone') {
      ctx2.fillStyle = '#56616b'; ctx2.fillRect(0, 0, W, H);
      ctx2.setLineDash([4, 7]); ctx2.strokeStyle = '#f5e1bb'; ctx2.lineWidth = 3;
      ctx2.beginPath();
      FORGE_CARVE_PATH.forEach(([x, y], i) => (i ? ctx2.lineTo(x, y) : ctx2.moveTo(x, y)));
      ctx2.stroke(); ctx2.setLineDash([]);
      ctx2.fillStyle = '#ffd46b';
      forgeSamplePoints.forEach(([x, y], i) => {
        if (forgeBench.carved[i]) { ctx2.beginPath(); ctx2.arc(x, y, 5, 0, Math.PI * 2); ctx2.fill(); }
      });
      return;
    }
    const moldPath = () => {
      ctx2.beginPath();
      FORGE_MOLD.forEach(([x, y], i) => (i ? ctx2.lineTo(x, y) : ctx2.moveTo(x, y)));
      ctx2.closePath();
    };
    moldPath(); ctx2.fillStyle = '#3a424c'; ctx2.fill();
    ctx2.save(); moldPath(); ctx2.clip();
    const fillTop = 138 - 76 * forgeBench.level;
    ctx2.fillStyle = '#ffb347'; ctx2.fillRect(0, fillTop, W, H - fillTop);
    ctx2.restore();
    moldPath(); ctx2.strokeStyle = '#9aa7b2'; ctx2.lineWidth = 2; ctx2.stroke();
    const g = FORGE_GAUGE, yOf = (share) => g.bottom - (g.bottom - g.top) * share;
    ctx2.strokeStyle = '#9aa7b2'; ctx2.lineWidth = 1; ctx2.strokeRect(g.x, g.top, g.width, g.bottom - g.top);
    ctx2.fillStyle = 'rgba(255, 179, 71, 0.22)';
    ctx2.fillRect(g.x, yOf(FORGE_POUR_OUTER[1]), g.width, yOf(FORGE_POUR_OUTER[0]) - yOf(FORGE_POUR_OUTER[1]));
    ctx2.fillStyle = 'rgba(140, 224, 154, 0.5)';
    ctx2.fillRect(g.x, yOf(FORGE_POUR_INNER[1]), g.width, yOf(FORGE_POUR_INNER[0]) - yOf(FORGE_POUR_INNER[1]));
    ctx2.fillStyle = '#ffb347'; ctx2.fillRect(g.x, yOf(forgeBench.level), g.width, g.bottom - yOf(forgeBench.level));
  }

  // The finished tool rises out of the forge under a clear banner. The icon and text are
  // only rebuilt when a new result appears, so the rise plays once.
  function renderForgeResult() {
    const result = forgeBench.result;
    el.forgeResult.classList.toggle('is-hidden', !result);
    if (!result) { forgeBench.shownResult = null; return; }
    if (forgeBench.shownResult === result) return;
    forgeBench.shownResult = result;
    el.forgeResult.className = `forge-result is-${result.tone}`;
    el.forgeResultIcon.innerHTML = result.def ? toolIconMarkup(result.def) : '✕';
    el.forgeResultTitle.textContent = result.title;
    el.forgeResultNote.textContent = result.note;
  }

  function refreshForgeBench() {
    if (!el.forgeSlots) return;
    const onJob = !!forgeBench.job;
    const family = forgeFamily(forgeBench.items[0]);
    const options = forgeToolOptions(family);
    if (!options.includes(forgeBench.option)) forgeBench.option = null;
    el.forgePlace.classList.toggle('is-hidden', onJob);
    renderForgeResult();
    el.forgeJob.classList.toggle('is-hidden', !onJob);

    el.forgeSlots.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const item = forgeBench.items[i];
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = `forge-slot${item ? ' is-filled' : ''}`;
      slot.textContent = item ? ITEMS[item].name : 'Empty';
      slot.disabled = !item || onJob;
      slot.setAttribute('aria-label', item ? `Take ${ITEMS[item].name} out of the forge` : 'Empty forge slot');
      slot.addEventListener('click', () => takeForgeItem(i));
      el.forgeSlots.appendChild(slot);
    }

    el.forgeMaterials.innerHTML = '';
    for (const [item, count] of forgeBagMaterials()) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'coin-action forge-choice';
      button.textContent = `${ITEMS[item].name} ×${count}`;
      button.disabled = onJob || forgeBench.items.length >= 3 || !!(family && forgeFamily(item) !== family);
      button.addEventListener('click', () => placeForgeItem(item));
      el.forgeMaterials.appendChild(button);
    }

    el.forgeTools.innerHTML = '';
    for (const option of options) {
      const [kind, weaponClass] = forgeOptionSpec(option);
      const button = document.createElement('button');
      const selected = forgeBench.option === option;
      button.type = 'button';
      button.className = `coin-action forge-choice${selected ? ' is-selected' : ''}`;
      button.textContent = ITEMS[toolKey(family, kind, weaponClass)].name;
      button.setAttribute('aria-pressed', String(selected));
      button.disabled = onJob;
      button.addEventListener('click', () => selectForgeTool(option));
      el.forgeTools.appendChild(button);
    }

    const description = family && TOOL_MATERIALS[family].description;
    if (description) {
      const note = document.createElement('small');
      note.className = 'forge-note';
      note.textContent = description;
      el.forgeTools.appendChild(note);
    }

    el.forgeGo.disabled = onJob || forgeBench.items.length !== 3 || !forgeBench.option;
    if (onJob) drawForgeJob();
  }

  // Plan on a copy: a full bag can craft if spending ingredients opens a slot,
  // but never consumes ingredients if the finished tool has nowhere to go.
  function planToolCraft(material, kind, weaponClass = 'slashing') {
    if (!toolKey(material, kind, weaponClass)) return null;
    const bag = inventory.map((cell) => cell ? { ...cell } : null);
    const ingredients = material === 'stone' ? STONE_MATERIALS : [TOOL_MATERIALS[material].ingredient];
    let remaining = 3;
    const sources = bag.map((cell, index) => ({cell, index}))
      .filter(({cell}) => cell && ingredients.includes(cell.item)).sort((a, b) => a.cell.count - b.cell.count);
    for (const {index} of sources) {
      const amount = Math.min(remaining, bag[index].count);
      bag[index].count -= amount; remaining -= amount;
      if (!bag[index].count) bag[index] = null;
      if (!remaining) break;
    }
    if (remaining) return null;
    const free = bag.indexOf(null);
    if (free < 0) return null;
    bag[free] = makeTool(material, kind, false, weaponClass);
    return bag;
  }

  function craftTool(material, kind, weaponClass = 'slashing') {
    if (!level || !level.isBase || state.mode !== 'station' || state.openStation !== 'forge') return false;
    const plan = planToolCraft(material, kind, weaponClass);
    if (!plan) { el.forgeHint.textContent = 'Need 3 matching materials and room for the tool.'; return false; }
    commitExchange(plan); refreshStation(); Sound.forge();
    el.forgeHint.textContent = `Crafted ${ITEMS[toolKey(material, kind, weaponClass)].name}. Open your inventory to equip it.`;
    return true;
  }

  function upgradeMercurySword() {
    const sword = equipment.sword;
    if (!level || !level.isBase || state.mode !== 'station' || state.openStation !== 'forge' ||
        !sword || sword.mercury || countItem('mercury') < 3) return false;
    removeItem('mercury', 3);
    sword.mercury = true; sword.durability = maxToolUses(sword);
    Sound.forge(); showToast('Mercury edge applied: +10 uses and fully repaired!');
    syncBag(); refreshStation(); return true;
  }

  /* ---------------------------------------------------------------- input */

  const MOVE_KEYS = {
    KeyW: [0, -1], ArrowUp: [0, -1],
    KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0],
    KeyD: [1, 0], ArrowRight: [1, 0],
  };

  // A captured pointer controls only movement. A second touch can still aim
  // and swing on the canvas without either finger stealing the other's input.
  const touchMove = { id: null, x: 0, y: 0 };
  const touchNode = document.getElementById('touch-move');
  const touchKnob = document.getElementById('touch-knob');
  function clearTouchMove() {
    touchMove.id = null; touchMove.x = touchMove.y = 0;
    if (touchKnob) touchKnob.style.transform = 'translate(-50%, -50%)';
  }
  function moveTouchStick(e) {
    if (e.pointerId !== touchMove.id || state.mode !== 'playing') return;
    const box = touchNode.getBoundingClientRect();
    const dx = e.clientX - (box.left + box.width / 2), dy = e.clientY - (box.top + box.height / 2);
    const distance = Math.hypot(dx, dy), radius = Math.max(1, Math.min(box.width, box.height) * 0.32);
    if (distance < 6) touchMove.x = touchMove.y = 0;
    else { touchMove.x = dx / distance; touchMove.y = dy / distance; }
    const visual = Math.min(distance, radius);
    if (touchKnob) touchKnob.style.transform = `translate(calc(-50% + ${touchMove.x * visual}px), calc(-50% + ${touchMove.y * visual}px))`;
    e.preventDefault();
  }
  if (touchNode) {
    touchNode.addEventListener('pointerdown', (e) => {
      if (state.mode !== 'playing' || touchMove.id !== null || e.button !== 0) return;
      touchMove.id = e.pointerId;
      if (touchNode.setPointerCapture) {
        try { touchNode.setPointerCapture(e.pointerId); } catch (err) { /* capture is optional */ }
      }
      moveTouchStick(e);
    });
    touchNode.addEventListener('pointermove', moveTouchStick);
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      touchNode.addEventListener(event, (e) => { if (e.pointerId === touchMove.id) clearTouchMove(); });
    }
  }

  window.addEventListener('keydown', (e) => {
    if (pendingSaveConfirmation) {
      if (e.code === 'Tab') {
        e.preventDefault();
        const next = document.activeElement === el.saveConfirmAccept ? el.saveConfirmCancel : el.saveConfirmAccept;
        if (next.focus) next.focus();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        cancelSaveConfirmation();
      } else if (MOVE_KEYS[e.code] || (e.code === 'Space' && (!e.target || e.target.tagName !== 'BUTTON'))) {
        e.preventDefault();
      }
      return; // do not change the run underneath the confirmation
    }
    // Title-screen overlays (controls sheet, sign-in, profile) swallow game
    // shortcuts; Escape dismisses whichever one is on top.
    const overlay = howtoVisible() ? 'howto' : profileVisible() ? 'profile' : accountPanelVisible() ? 'account' : null;
    if (overlay) {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (overlay === 'howto') closeHowto();
        else if (overlay === 'profile') closeProfile();
        else closeAccountPanel();
      } else if (overlay === 'howto' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        closeHowto();
      }
      return;
    }
    // Let focused menu buttons keep their normal keyboard activation; Space is
    // still the equipped-tool shortcut whenever the game is being played.
    if (e.code === 'Space' && state.mode !== 'playing' && e.target &&
        (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT')) return;
    if (MOVE_KEYS[e.code] || e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);

    switch (e.code) {
      case 'ShiftLeft':
      case 'ShiftRight':
        if (state.mode === 'playing') { e.preventDefault(); openInventory(); }
        else if (state.mode === 'inventory') { e.preventDefault(); closeInventory(); }
        break;
      case 'Minus':
      case 'NumpadSubtract':
        if (state.mode === 'playing') { e.preventDefault(); switchBagPage(); }
        break;
      case 'KeyQ': selectTool('pickaxe'); break;
      case 'KeyE': selectTool('sword'); break;
      case 'KeyF':
        if (state.mode === 'playing' && level) {
          const lift = level.elevators.find((entry) => Math.hypot(player.x - entry.x, player.y - entry.y) <= 2.5 * TS);
          if (lift) useElevator(lift);
          else if (level.pedestal && Math.hypot(player.x - level.pedestal.x, player.y - level.pedestal.y) <= 2.5 * TS) useWardenPedestal();
          else if (level.golemShrine && Math.hypot(player.x - level.golemShrine.x, player.y - level.golemShrine.y) <= 2.5 * TS) useGolemShrine();
          else useMinecart();
        }
        break;
      case 'KeyC':
        activateScorchingEvolution();
        break;
      case 'KeyX':
        activateVoidPower();
        break;
      case 'Space':
        if (state.mode === 'playing') swing();
        else if (state.mode === 'menu') {
          if (!el.continueSave.classList.contains('is-hidden') && !el.continueSave.disabled) continueSave();
          else startGame();
        }
        else if (state.mode === 'paused') resumeGame();
        break;
      case 'Escape':
        if (state.mode === 'station') closeStation();
        else if (state.mode === 'inventory') closeInventory();
        else if (state.mode === 'playing') pauseGame(true);
        else if (state.mode === 'paused') resumeGame();
        break;
      case 'KeyM':
        toggleMute();
        break;
      default:
        break;
    }
  });

  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => {
    keys.clear();
    clearTouchMove();
    pointer.down = false;
    if (state.mode === 'playing') pauseGame();
  });

  function setPointer(clientX, clientY) {
    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0 };
    pointer.x = clientX - (rect.left || 0);
    pointer.y = clientY - (rect.top || 0);
    pointer.inside = true;
  }

  canvas.addEventListener('pointermove', (e) => setPointer(e.clientX, e.clientY));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    setPointer(e.clientX, e.clientY);
    pointer.down = true;
    Sound.init();
    if (state.mode === 'playing' && e.button === 2) {
      if (transformActive()) magmaDash();
      return;
    }
    if (state.mode !== 'playing' || e.button !== 0) return;

    const w = screenToWorld(pointer.x, pointer.y);
    // Lifts can overlap the edge of neighboring rock visually. A click on a
    // reachable mineable tile should still swing, rather than open the lift.
    if (state.tool === 'pickaxe' && pickaxeTarget()) {
      swing();
      return;
    }
    const lift = elevatorAt(w.x, w.y);
    // If an enemy is standing in front of a lift, clicking that enemy should
    // attack it. Clicking the unoccupied lift (or pressing F) still opens it.
    if (lift && state.tool === 'sword' && swordTargetAt(w.x, w.y)) {
      swing();
      return;
    }
    if (lift && useElevator(lift)) return;
    if (level.pedestal && Math.hypot(w.x - level.pedestal.x, w.y - level.pedestal.y) <= 34 && useWardenPedestal()) return;
    if (level.golemShrine && Math.hypot(w.x - level.golemShrine.x, w.y - level.golemShrine.y) <= 36 && useGolemShrine()) return;
    if (level.minecart && Math.hypot(w.x - level.minecart.x, w.y - level.minecart.y) <= 34 && useMinecart()) return;
    const st = stationAt(w.x, w.y);
    if (st) {
      openStation(st.kind);
      return;
    }
    swing();
  });
  window.addEventListener('pointerup', () => { pointer.down = false; });
  canvas.addEventListener('pointerleave', () => { pointer.inside = false; });

  /* ------------------------------------------------------------ world <-> screen */

  const worldToScreen = (wx, wy) => ({ x: wx - camera.x + W / 2, y: wy - camera.y + H / 2 });
  const screenToWorld = (sx, sy) => ({ x: sx + camera.x - W / 2, y: sy + camera.y - H / 2 });

  function aimAngle() {
    if (pointer.inside) {
      const w = screenToWorld(pointer.x, pointer.y);
      const dx = w.x - player.x;
      const dy = w.y - player.y;
      if (Math.hypot(dx, dy) > 0.5) return Math.atan2(dy, dx);
    }
    return Math.atan2(player.faceY, player.faceX);
  }

  /* ---------------------------------------------------------------- mining */

  // The magma-hardened rock last aimed at, within reach, so hitTile can explain why nothing happens.
  let blockedRock = null;

  function pickaxeTarget() {
    blockedRock = null;
    const w = pointer.inside ? screenToWorld(pointer.x, pointer.y) : null;
    let tx;
    let ty;
    if (w) {
      tx = Math.floor(w.x / TS);
      ty = Math.floor(w.y / TS);
    } else {
      const p = playerTile();
      tx = p.tx + Math.round(player.faceX);
      ty = p.ty + Math.round(player.faceY);
    }
    if (!inBounds(level, tx, ty)) return null;
    const t = level.stalagmites.has(tileKey(tx, ty)) ? STALAGMITE : getTile(tx, ty);
    // Magma pools are not solid, but an obsidian pickaxe can still collect them.
    if (TILES[t].magma) {
      if (!equipment.pickaxe || ITEMS[equipment.pickaxe.item].material !== 'obsidian') return null;
    } else if (!TILES[t].solid || TILES[t].hits === null) {
      const cx0 = (tx + 0.5) * TS, cy0 = (ty + 0.5) * TS;
      if (t === MAGMA_ROCK && Math.hypot(cx0 - player.x, cy0 - player.y) <= BALANCE.pickaxeReach) blockedRock = { tx, ty };
      return null;
    }

    const cx = (tx + 0.5) * TS;
    const cy = (ty + 0.5) * TS;
    if (Math.hypot(cx - player.x, cy - player.y) > BALANCE.pickaxeReach) return null;
    return { tx, ty };
  }

  function swing() {
    if (state.cooldown > 0 || state.mode !== 'playing') return;
    if (state.tool === 'sword' && transformActive()) { Sound.init(); magmaFistSwing(); return; }
    if (!equipment[state.tool]) { showToast(`Equip a ${state.tool} in your inventory first.`); return; }
    Sound.init();

    if (state.tool === 'pickaxe') {
      state.swingDouble = false;
      state.cooldown = BALANCE.pickaxeCooldown;
      state.swingDir = aimAngle();
      hitTile();
    } else {
      state.cooldown = weaponCooldown(weaponClassOf(equipment.sword));
      state.swingDir = aimAngle();
      Sound.swing();
      // A dagger activation consists of two complete strikes, but the pair
      // consumes only one use, and a miss still costs nothing.
      const dagger = ITEMS[equipment.sword.item].material === 'bone' && weaponClassOf(equipment.sword) === 'slashing';
      state.swingDouble = dagger;
      let hit = swordSweep();
      if (dagger) hit = swordSweep() || hit;
      if (hit) useTool('sword');
    }
  }

  function playerTile() {
    return { tx: Math.floor(player.x / TS), ty: Math.floor(player.y / TS) };
  }

  // Continuous burning, such as wading in magma or standing in fire, per second.
  function burnPlayer(amount) {
    if (state.mode !== 'playing' || amount <= 0) return;
    state.hp = Math.max(0, state.hp - amount);
    state.healDelay = BALANCE.healingDelay; state.healProgress = 0;
    syncVitals();
    if (state.hp <= 0) die();
  }

  // Standing in a magma pool burns the player continuously, per second.
  function updateMagmaWade(dt) {
    if (state.mode !== 'playing') return;
    const p = playerTile();
    if (!inBounds(level, p.tx, p.ty) || getTile(p.tx, p.ty) !== MAGMA) return;
    burnPlayer(BALANCE.magmaWadeDamage * dt);
  }

  // Fire zones from Charred Skeleton Prospector bombs burn for their duration.
  function updateFireZones(dt) {
    if (!level.fireZones || !level.fireZones.length) return;
    for (let i = level.fireZones.length - 1; i >= 0; i--) {
      const zone = level.fireZones[i];
      zone.age += dt;
      if (zone.age >= zone.duration) level.fireZones.splice(i, 1);
    }
    const px = Math.floor(player.x / TS), py = Math.floor(player.y / TS);
    if (level.fireZones.some((z) => Math.abs(px - z.tx) <= 1 && Math.abs(py - z.ty) <= 1)) {
      burnPlayer(BALANCE.fireTickDamage * dt);
    }
  }

  function hitTile() {
    const target = pickaxeTarget();
    if (!target) {
      if (blockedRock) showToast('Magma-hardened rock. No pickaxe can dig it.');
      return;
    }

    const { tx, ty } = target;
    const key = tileKey(tx, ty);
    const stalagmite = level.stalagmites.has(key);
    const t = stalagmite ? STALAGMITE : getTile(tx, ty);
    const def = TILES[t];
    const pickMaterial = equipment.pickaxe ? ITEMS[equipment.pickaxe.item].material : null;
    if (def.vulcanite && pickMaterial !== 'obsidian' && pickMaterial !== 'vulcanite') {
      // Only an obsidian pickaxe can break Vulcanite. Any other pickaxe sparks
      // off the rock and loses one durability instead.
      if (!equipment.pickaxe) return;
      shake(0.45);
      burst((tx + 0.5) * TS, (ty + 0.5) * TS, 10, ['#ffd27a', '#ff9a3c', '#fff3c4'], 140, 0.35, 0.07);
      Sound.pickHit();
      showToast('Vulcanite only yields to an obsidian pickaxe. Sparks cost durability.');
      useTool('pickaxe');
      return;
    }
    const needed = def.magma ? BALANCE.magmaPoolHits : pickaxeHits(def);
    const taken = (level.damage.get(key) || 0) + 1;

    shake(0.45);
    hitParticles((tx + 0.5) * TS, (ty + 0.5) * TS, def.base);

    if (taken < needed) {
      level.damage.set(key, taken);
      Sound.pickHit();
      return;
    }

    level.damage.delete(key);
    const secretSeam = level.secretTile && tx === level.secretTile.tx && ty === level.secretTile.ty && t === TITANIUM;
    if (stalagmite) level.stalagmites.delete(key);
    else if (isCoveredExit(level, tx, ty)) {
      setTile(tx, ty, STAIRS_DOWN);
      level.originalTiles[idx(level, tx, ty)] = STAIRS_DOWN;
    } else setTile(tx, ty, secretSeam ? STAIRS_DOWN : FLOOR);
    if (def.permanentMine) level.originalTiles[idx(level, tx, ty)] = FLOOR;
    useTool('pickaxe');
    addTransformCharge(BALANCE.transformMineGain);

    if (def.drop) {
      const amount = ['stone', 'darkstone', 'basalt'].includes(def.drop) ? randInt(1, 2) : 1;
      spawnPickup(def.drop, amount, (tx + 0.5) * TS, (ty + 0.5) * TS, { source: 'mining' });
      Sound.oreBreak();
    } else {
      Sound.rockBreak();
    }
  }

  /* ---------------------------------------------------------------- combat */

  function swordTargets() {
    return [...slimes, ...moles, ...spiders, ...scorpions, ...golems, ...level.prospectors,
      ...ghosts, ...graveDiggers, ...infectedSkeletons, ...(warden ? [warden] : []), ...(magmaWarden ? [magmaWarden] : [])];
  }

  function swordTargetAt(x, y) {
    return swordTargets().some((enemy) => !enemy.dead &&
      Math.hypot(enemy.x - x, enemy.y - y) <= enemy.r &&
      Math.hypot(enemy.x - player.x, enemy.y - player.y) <= BALANCE.swordRange + enemy.r);
  }

  // Whether an enemy is inside a weapon's reach. Slashing is the arc; Smashing is a square in
  // front of the player; Piercing is a thin thrust. The overlapping case stays in contact for slashes.
  function weaponReaches(s, weaponClass, aim) {
    const dx = s.x - player.x, dy = s.y - player.y, dist = Math.hypot(dx, dy);
    if (weaponClass === 'slashing') {
      if (dist > BALANCE.swordRange + s.r) return false;
      let diff = Math.abs(Math.atan2(dy, dx) - aim);
      if (diff > Math.PI) diff = TAU - diff;
      // An enemy overlapping the player is in contact whichever way they point.
      return !(diff > BALANCE.swordArc && dist > 6);
    }
    const along = dx * Math.cos(aim) + dy * Math.sin(aim);
    const across = Math.abs(-dx * Math.sin(aim) + dy * Math.cos(aim));
    if (weaponClass === 'smashing') {
      return along >= -s.r && along <= BALANCE.smashReach + s.r && across <= BALANCE.smashHalfWidth + s.r;
    }
    return along >= -s.r && along <= BALANCE.pierceReach + s.r && across <= BALANCE.pierceHalfWidth + s.r;
  }

  function swordSweep() {
    const aim = state.swingDir;
    let hitAny = false;

    // Snapshot all enemies: a slime's newly split children cannot be hit by
    // the same swing, and a prospector's loot is dropped exactly once.
    for (const s of swordTargets()) {
      if (s.dead) continue;
      const dx = s.x - player.x;
      const dy = s.y - player.y;
      const ang = Math.atan2(dy, dx);
      if (!weaponReaches(s, weaponClassOf(equipment.sword), aim)) continue;

      hitAny = true;
      addTransformCharge(BALANCE.transformHitGain);
      const damage = playerSwordDamage(s);
      if (s.kind === 'mole') damageMole(s, damage, ang);
      else if (s.kind === 'spider' || s.kind === 'crabock') damageSpider(s, damage, ang);
      else if (s.kind === 'scorpion') damageScorpion(s, damage, ang);
      else if (s.kind === 'golem') damageGolem(s, damage, ang);
      else if (s.kind === 'prospector') damageProspector(s, damage, ang);
      else if (s.kind === 'ghost') damageGhost(s, damage, ang);
      else if (s.kind === 'graveDigger') damageGraveDigger(s, damage, ang, true);
      else if (s.kind === 'infectedSkeleton' || s.kind === 'skeleton') damageInfectedSkeleton(s, damage, ang);
      else if (s.kind === 'warden') damageWarden(s, damage);
      else if (s.kind === 'magmaWarden') damageMagmaWarden(s, damage);
      else damageSlime(s, damage, ang);
      if (equipment.sword && equipment.sword.mercury && !s.dead) inflictEnemyPoison(s);
    }

    if (hitAny) Sound.swordHit();
    return hitAny;
  }

  function damageSlime(s, amount, angle, poison = false) {
    if (s.tropical && !poison) s.provoked = true;
    s.hp -= amount;
    s.flash = 0.16;
    if (!poison) {
      s.knockX += Math.cos(angle) * 150;
      s.knockY += Math.sin(angle) * 150;
      shake(0.3);
    }

    floaters.push({
      x: s.x,
      y: s.y - s.r - 4,
      text: String(amount),
      color: '#fff0c0',
      life: 0.7,
      maxLife: 0.7,
      vy: -52,
    });

    if (s.hp <= 0) killSlime(s);
  }

  function damageMole(mole, amount, angle, poison = false) {
    mole.hp -= amount;
    mole.flash = 0.16;
    if (!poison) {
      mole.knockX += Math.cos(angle) * 150;
      mole.knockY += Math.sin(angle) * 150;
      shake(0.3);
    }
    floaters.push({
      x: mole.x, y: mole.y - mole.r - 4, text: String(amount),
      color: '#fff0c0', life: 0.7, maxLife: 0.7, vy: -52,
    });
    if (mole.hp <= 0) {
      mole.dead = true;
      state.molesSlain += 1; countStageKill();
      Sound.moleDie();
      burst(mole.x, mole.y, 14, ['#9b765d', '#d8bc96', '#d2e2e7'], 150, 0.5, 0.12);
    }
  }

  function damageSpider(spider, amount, angle, poison = false) {
    if (spider.dead) return;
    spider.hp -= amount;
    spider.flash = 0.16;
    if (!poison) {
      spider.knockX += Math.cos(angle) * 150;
      spider.knockY += Math.sin(angle) * 150;
      shake(0.3);
    }
    floaters.push({
      x: spider.x, y: spider.y - spider.r - 8, text: String(amount),
      color: '#fff0c0', life: 0.7, maxLife: 0.7, vy: -52,
    });
    if (spider.hp > 0) return;
    spider.dead = true;
    if (spider.crabock) state.crabocksSlain += 1;
    else state.spidersSlain += 1; countStageKill();
    Sound.slimeDie();
    burst(spider.x, spider.y, 12, spider.crabock ? ['#514a5b', '#8b718d', '#d0b6d1'] : ['#59465f', '#a88192', '#dfc9c0'], 140, 0.45, 0.1);
  }

  function damageGhost(ghost, amount, angle) {
    if (ghost.dead) return;
    ghost.hp -= amount; ghost.flash = 0.16;
    ghost.knockX += Math.cos(angle) * 80; ghost.knockY += Math.sin(angle) * 80;
    floaters.push({ x: ghost.x, y: ghost.y - ghost.r - 12, text: String(amount),
      color: '#d9fbff', life: 0.7, maxLife: 0.7, vy: -52 });
    if (ghost.hp > 0) return;
    ghost.dead = true; state.ghostsSlain += 1; if (ghost.born !== undefined && state.time - ghost.born < 30) unlockAchievement('who-you-gonna-call'); countStageKill();
    Sound.slimeDie();
    burst(ghost.x, ghost.y, 14, ['#b5eff0', '#dffbff', '#94bfcb'], 105, 0.6, 0.1);
  }

  function damageGraveDigger(digger, amount, angle, byPlayer = false, poison = false) {
    if (digger.dead) return;
    if (byPlayer) digger.provoked = true;
    digger.hp -= amount; digger.flash = 0.16;
    if (!poison) { digger.knockX += Math.cos(angle) * 110; digger.knockY += Math.sin(angle) * 110; }
    // A surprise sword hit interrupts digging, but not an already wound-up spin.
    if (byPlayer && digger.digWindup > 0) { digger.digWindup = 0; digger.digCooldown = 3; }
    floaters.push({ x: digger.x, y: digger.y - digger.r - 15, text: String(amount),
      color: '#fff0c0', life: 0.7, maxLife: 0.7, vy: -52 });
    if (digger.hp > 0) return;
    digger.dead = true; state.graveDiggersSlain += 1; countStageKill();
    Sound.moleDie();
    burst(digger.x, digger.y, 14, ['#716956', '#b3a687', '#e0d9c0'], 120, 0.5, 0.1);
  }

  function damageInfectedSkeleton(skeleton, amount, angle, poison = false) {
    if (skeleton.dead) return;
    if (skeleton.hidden) revealInfectedSkeleton(skeleton);
    skeleton.hp -= amount; skeleton.flash = 0.16;
    if (!poison) { skeleton.knockX += Math.cos(angle) * 95; skeleton.knockY += Math.sin(angle) * 95; }
    floaters.push({ x: skeleton.x, y: skeleton.y - skeleton.r - 15, text: String(amount),
      color: '#d7ffd2', life: 0.7, maxLife: 0.7, vy: -52 });
    if (skeleton.hp > 0) return;
    skeleton.dead = true;
    if (skeleton.kind === 'skeleton') state.skeletonsSlain += 1;
    else state.infectedSkeletonsSlain += 1; countStageKill();
    Sound.moleDie();
    burst(skeleton.x, skeleton.y, 14, ['#d2dcc0', '#8ba289', '#7dcb86'], 120, 0.5, 0.1);
  }

  function damageGolem(golem, amount, angle, poison = false) {
    if (golem.dead) return;
    golem.hp -= amount;
    golem.flash = 0.16;
    // A disabled Golem stays completely still, even when struck.
    if (!poison && golem.disabled <= 0) {
      golem.knockX += Math.cos(angle) * 70;
      golem.knockY += Math.sin(angle) * 70;
    }
    if (!poison) shake(0.3);
    floaters.push({
      x: golem.x, y: golem.y - golem.r - 12, text: String(amount),
      color: '#fff0c0', life: 0.7, maxLife: 0.7, vy: -52,
    });
    if (golem.hp > 0) return;
    golem.dead = true;
    state.golemsSlain += 1; if (golem.disabled > 0) unlockAchievement('kick-while-down'); countStageKill();
    Sound.moleDie();
    burst(golem.x, golem.y, 16, golem.mercury ? ['#79a9b0', '#bce9e9', '#f4ffff'] : ['#766e65', '#b6a99a', '#e4b285'], 150, 0.55, 0.14);
    // Ground loot belongs to the current area, survives a full bag, and is
    // never duplicated by another swing against the same defeated Golem.
    if (golem.shrine) {
      level.shrineCooldown = BALANCE.shrineRespawnTime;
      spawnPickup('diamond', 2, golem.x - 8, golem.y, { startOnGround: true, source: 'golem' });
      spawnPickup('stone', 5, golem.x + 8, golem.y, { startOnGround: true, source: 'golem' });
      showToast('The shrine guardian will return.');
    } else if (golem.magma) {
      spawnPickup('nickel', randInt(2, 4), golem.x, golem.y, { startOnGround: true, source: 'golem' });
      spawnPickup('stone', 2, golem.x - 6, golem.y, { startOnGround: true, source: 'golem' });
    } else if (golem.mercury) {
      spawnPickup('mercury', randInt(2, 4), golem.x, golem.y, { startOnGround: true, source: 'golem' });
    } else {
      spawnPickup('stone', 2, golem.x - 6, golem.y, { startOnGround: true, source: 'golem' });
      spawnPickup('bauxite', 3, golem.x + 6, golem.y, { startOnGround: true, source: 'golem' });
      if (Math.random() < 0.01) spawnPickup('titanium', 1, golem.x, golem.y + 6, { startOnGround: true, source: 'golem' });
    }
  }

  function damageProspector(prospector, amount, angle, poison = false) {
    if (prospector.dead) return;
    if (!poison) prospector.provoked = true;
    prospector.hp -= amount;
    prospector.flash = 0.16;
    if (!poison) {
      prospector.knockX += Math.cos(angle) * 150;
      prospector.knockY += Math.sin(angle) * 150;
      shake(0.3);
    }
    floaters.push({
      x: prospector.x, y: prospector.y - prospector.r - 12, text: String(amount),
      color: '#fff0c0', life: 0.7, maxLife: 0.7, vy: -52,
    });
    if (prospector.hp > 0) return;

    prospector.dead = true;
    state.prospectorsSlain += 1; unlockAchievement('yeehaw'); countStageKill();
    Sound.moleDie();
    burst(prospector.x, prospector.y, 14, ['#d4a465', '#f5cf61', '#d9e2e7'], 150, 0.5, 0.12);
    // The haul is not credited directly: it becomes level-owned ground loot,
    // so full bags and level transitions cannot erase or duplicate it.
    for (const [item, offset] of [['gold', -6], ['silver', 6]]) {
      const amountHeld = prospector.haul[item];
      if (amountHeld > 0) spawnPickup(item, amountHeld, prospector.x + offset, prospector.y, { startOnGround: true, source: 'prospector' });
      prospector.haul[item] = 0;
    }
  }

  function killSlime(s) {
    s.dead = true;
    state.slimesSlain += 1; countStageKill();
    Sound.slimeDie();
    burst(s.x, s.y, 14, [s.color, shade(s.color, 1.25), '#ffffff'], 170, 0.55, 0.14);

    if (s.purple && s.tiny && Math.random() < 0.5) {
      spawnPickup('amethyst', 1, s.x, s.y, { startOnGround: true, source: 'other' });
    }
    if (!s.tiny) {
      // Large slimes split into two regular slimes; regulars split into tinies.
      for (let i = 0; i < 2; i++) {
        const a = rand(0, TAU);
        const tiny = !s.large;
        const radius = tiny ? BALANCE.tinyRadius : BALANCE.slimeRadius;
        let x = s.x + Math.cos(a) * 10;
        let y = s.y + Math.sin(a) * 10;
        if (collidesAt(x, y, radius)) { x = s.x; y = s.y; }
        // Each tropical offspring is peaceful until that individual is hit.
        slimes.push(makeSlime(x, y, tiny, false, s.tropical, s.purple));
      }
      floaters.push({
        x: s.x,
        y: s.y - 24,
        text: 'Split!',
        color: '#b8f5a0',
        life: 1,
        maxLife: 1,
        vy: -30,
      });
    }
  }

  // Mercury poison uses a continuous timer and whole one-second damage ticks.
  // Re-hitting refreshes its duration without discarding a partially earned tick.
  function inflictEnemyPoison(enemy) {
    if (enemy.dead || enemy.kind === 'ghost' || enemy.venom || enemy.kind === 'magmaWarden') return false;
    if (!(enemy.poisonTime > 0)) enemy.poisonProgress = 0;
    enemy.poisonTime = Math.max(enemy.poisonTime, randInt(BALANCE.enemyPoisonMinDuration, BALANCE.enemyPoisonMaxDuration));
    return true;
  }

  function updateEnemyPoisons(dt) {
    const enemies = [...slimes, ...moles, ...spiders, ...scorpions, ...golems, ...level.prospectors,
      ...ghosts, ...graveDiggers, ...infectedSkeletons, ...(warden ? [warden] : []), ...(magmaWarden ? [magmaWarden] : [])];
    for (const enemy of enemies) {
      if (enemy.dead || !(enemy.poisonTime > 0)) continue;
      const elapsed = Math.min(dt, enemy.poisonTime);
      enemy.poisonProgress += elapsed;
      enemy.poisonTime = Math.max(0, enemy.poisonTime - elapsed);
      while (enemy.poisonProgress >= 1 - 1e-9 && !enemy.dead) {
        enemy.poisonProgress = Math.max(0, enemy.poisonProgress - 1);
        const damage = enemy.maxHp * BALANCE.enemyPoisonDamageFraction;
        if (enemy.kind === 'mole') damageMole(enemy, damage, 0, true);
        else if (enemy.kind === 'spider' || enemy.kind === 'crabock') damageSpider(enemy, damage, 0, true);
        else if (enemy.kind === 'scorpion') damageScorpion(enemy, damage, 0, true);
        else if (enemy.kind === 'golem') damageGolem(enemy, damage, 0, true);
        else if (enemy.kind === 'prospector') damageProspector(enemy, damage, 0, true);
        else if (enemy.kind === 'graveDigger') damageGraveDigger(enemy, damage, 0, false, true);
        else if (enemy.kind === 'infectedSkeleton' || enemy.kind === 'skeleton') damageInfectedSkeleton(enemy, damage, 0, true);
        else if (enemy.kind === 'warden') damageWarden(enemy, damage);
        else if (enemy.kind !== 'ghost') damageSlime(enemy, damage, 0, true);
      }
      if (enemy.poisonTime <= 1e-9) { enemy.poisonTime = 0; enemy.poisonProgress = 0; }
    }
  }

  function inflictPlayerPoison() {
    if (!(state.poisonTime > 0)) state.poisonDistance = 0;
    state.poisonTime = BALANCE.playerPoisonDuration;
    syncPoisonUI();
    showToast('Poisoned! Moving costs 5 HP per tile.');
  }

  function applyPlayerPoisonDistance(distance) {
    state.poisonDistance += distance;
    while (state.poisonDistance >= TS - 1e-9 && state.mode === 'playing') {
      state.poisonDistance = Math.max(0, state.poisonDistance - TS);
      // Poison damage is not a physical hit: it ignores existing invulnerability,
      // causes no knockback and does not grant or shorten invulnerability.
      state.hp = Math.max(0, state.hp - BALANCE.playerPoisonTileDamage);
      state.healDelay = BALANCE.healingDelay; state.healProgress = 0;
      player.hurtFlash = 0.25;
      floaters.push({ x: player.x, y: player.y - 24, text: '-5', color: '#b6ef84', life: 0.9, maxLife: 0.9, vy: -46 });
      Sound.hurt(); syncVitals();
      if (state.hp <= 0) die();
    }
  }

  function hurtPlayer(amount, fromAngle, ignoreInvulnerability = false, invulnerabilityTime = BALANCE.invulnerableTime) {
    if (state.mode !== 'playing' || (state.invuln > 0 && !ignoreInvulnerability)) return false;
    state.hp = Math.max(0, state.hp - amount);
    // Only real damage restarts natural healing; an invulnerable hit did not
    // reduce HP and therefore must not postpone recovery.
    if (amount > 0) { state.healDelay = BALANCE.healingDelay; state.healProgress = 0; }
    state.invuln = invulnerabilityTime;
    player.hurtFlash = 0.35;
    shake(0.8);
    Sound.hurt();

    player.x += Math.cos(fromAngle) * 10;
    player.y += Math.sin(fromAngle) * 10;
    if (collides(player.x, player.y)) {
      player.x -= Math.cos(fromAngle) * 10;
      player.y -= Math.sin(fromAngle) * 10;
    }

    floaters.push({
      x: player.x,
      y: player.y - 20,
      text: '-' + amount,
      color: '#ff8b8b',
      life: 0.9,
      maxLife: 0.9,
      vy: -46,
    });

    syncVitals();
    if (state.hp <= 0) die();
    return true;
  }

  /* ---------------------------------------------------------------- slimes */

  function makeSlime(x, y, tiny, large = false, tropical = false, purple = false) {
    const baseHp = large ? BALANCE.largeSlimeHp : tiny ? BALANCE.tinyHp : BALANCE.slimeHp;
    const hp = purple && !large && !tropical ? baseHp * 1.5 : baseHp;
    return {
      ...freshEnemyPoison(), x,
      y,
      r: large ? BALANCE.largeSlimeRadius : tiny ? BALANCE.tinyRadius : BALANCE.slimeRadius,
      hp,
      maxHp: hp,
      dmg: large ? BALANCE.largeSlimeDamage : tiny ? BALANCE.tinyDamage : BALANCE.slimeDamage,
      speed: large ? BALANCE.largeSlimeSpeed : tiny ? BALANCE.tinySpeed : BALANCE.slimeSpeed,
      detect: large ? BALANCE.largeSlimeDetect : tiny ? BALANCE.tinyDetect : BALANCE.slimeDetect,
      tiny: !!tiny && !large,
      large: !!large,
      tropical: !!tropical && !large,
      purple: !!purple && !large && !tropical,
      provoked: false,
      color: purple && !large && !tropical ? (tiny ? '#ddb4f6' : '#a25ad2')
        : tropical && !large ? (tiny ? '#84d9ee' : '#3badd3') : large ? '#419b78' : tiny ? '#a8e88b' : '#5fbf6e',
      dead: false,
      flash: 0,
      attackCd: 0,
      knockX: 0,
      knockY: 0,
      hop: rand(0, TAU), // hop cycle for the bounce animation
      face: 1,
      chasing: false,
      wanderAngle: rand(0, TAU),
      wanderTimer: rand(0.4, 2),
      hopGround: 0, // 0..1, how far off the ground the hop is
    };
  }

  function spawnSlimeAwayFromPlayer() {
    if (!['stage1', 'stage2', 'stage4', 'stage5', 'stage6', 'stage11'].includes(level.id)) return null;
    const p = playerTile();
    const tropical = level.id === 'stage6', purple = level.id === 'stage11';
    // Prefer different pools, not a crowd at a single one. Some slimes still
    // spawn throughout the cavern, and the existing global cap stays intact.
    const preferWater = tropical && Math.random() < 0.7;
    for (let attempt = 0; attempt < 60; attempt++) {
      let tx, ty;
      if (preferWater && attempt < 40 && level.wetSpots && level.wetSpots.length) {
        const available = level.wetSpots.filter((pool) => slimes.filter((s) => !s.dead && s.tropical &&
          Math.hypot(s.x - (pool.tx + 0.5) * TS, s.y - (pool.ty + 0.5) * TS) < 4 * TS).length < 2);
        if (!available.length) continue;
        const pool = pick(available);
        tx = pool.tx + randInt(-3, 3); ty = pool.ty + randInt(-3, 3);
        if (Math.hypot(tx - pool.tx, ty - pool.ty) > 3.5) continue;
      } else {
        tx = randInt(1, level.w - 2); ty = randInt(1, level.h - 2);
      }
      if (!inBounds(level, tx, ty) || isSolid(tx, ty)) continue;
      if (getTile(tx, ty) === STAIRS_UP || getTile(tx, ty) === STAIRS_DOWN) continue;
      if (Math.hypot(tx - p.tx, ty - p.ty) < 7) continue;

      const large = level.id === 'stage4' || level.id === 'stage5';
      const x = (tx + 0.5) * TS, y = (ty + 0.5) * TS;
      if (collidesAt(x, y, large ? BALANCE.largeSlimeRadius : BALANCE.slimeRadius)) continue;
      if (tropical && slimes.some((s) => !s.dead && Math.hypot(s.x - x, s.y - y) < 2 * TS)) continue;
      const s = makeSlime(x, y, false, large, tropical, purple);
      slimes.push(s);
      burst(s.x, s.y, 8, s.purple ? ['#e8c5ff', '#a560d4'] : s.tropical ? ['#9feefa', '#48add7'] : ['#8ce09a', '#4f9e5c'], 90, 0.45, 0.1);
      return s;
    }
    return null;
  }

  function slimeWanderAngle(s) {
    if (s.tropical && !s.provoked && level.wetSpots && Math.random() < 0.5) {
      let closest = null, distance = Infinity;
      for (const pool of level.wetSpots) {
        const dx = (pool.tx + 0.5) * TS - s.x, dy = (pool.ty + 0.5) * TS - s.y;
        const d = Math.hypot(dx, dy);
        if (d < distance) { closest = { dx, dy }; distance = d; }
      }
      // In the neighborhood, wander normally; outside it, gently drift back.
      if (closest && distance > 3 * TS) return Math.atan2(closest.dy, closest.dx) + rand(-1, 1);
    }
    return rand(0, TAU);
  }

  function updateSlimes(dt) {
    if (!['stage1', 'stage2', 'stage4', 'stage5', 'stage6', 'stage11'].includes(level.id)) return;

    const alive = slimes.filter((s) => !s.dead).length;
    const largeStage = level.id === 'stage4' || level.id === 'stage5';
    if (alive < (largeStage ? BALANCE.maxLargeSlimes : BALANCE.maxSlimes)) {
      level.slimeTimer -= dt;
      if (level.slimeTimer <= 0) {
        level.slimeTimer = largeStage ? BALANCE.largeSlimeSpawnEvery : BALANCE.slimeSpawnEvery;
        spawnSlimeAwayFromPlayer();
      }
    }

    for (let i = slimes.length - 1; i >= 0; i--) {
      const s = slimes[i];
      if (s.dead) {
        slimes.splice(i, 1);
        continue;
      }

      if (s.flash > 0) s.flash -= dt;
      if (s.attackCd > 0) s.attackCd -= dt;

      const dx = player.x - s.x;
      const dy = player.y - s.y;
      const dist = Math.hypot(dx, dy) || 1;
      s.face = dx >= 0 ? 1 : -1;

      // Large slimes see 6 tiles, regulars 4, and tiny slimes 2.
      s.chasing = (!s.tropical || s.provoked) && dist <= s.detect;

      let moveX = 0;
      let moveY = 0;

      if (s.chasing) {
        moveX = (dx / dist) * s.speed;
        moveY = (dy / dist) * s.speed;
        s.wanderTimer = 0;
      } else {
        // Out of sight they potter about at half speed in a random direction.
        s.wanderTimer -= dt;
        if (s.wanderTimer <= 0) {
          s.wanderTimer = rand(1.1, 2.8);
          s.wanderAngle = slimeWanderAngle(s);
        }
        const amble = s.speed * 0.5;
        moveX = Math.cos(s.wanderAngle) * amble;
        moveY = Math.sin(s.wanderAngle) * amble;
      }

      moveX *= poisonSpeed(s); moveY *= poisonSpeed(s);
      const kx = s.knockX;
      const ky = s.knockY;
      s.knockX *= 1 - 8 * dt;
      s.knockY *= 1 - 8 * dt;

      const nx = s.x + (moveX + kx) * dt;
      const ny = s.y + (moveY + ky) * dt;

      const beforeX = s.x;
      const beforeY = s.y;
      if (!collidesAt(nx, s.y, s.r)) s.x = nx;
      if (!collidesAt(s.x, ny, s.r)) s.y = ny;

      // If a wanderer walks into a wall, pick a fresh direction instead of
      // grinding along it forever.
      if (!s.chasing) {
        const blocked = Math.abs(s.x - beforeX) < 0.05 && Math.abs(s.y - beforeY) < 0.05;
        if (blocked) {
          s.wanderAngle = rand(0, TAU);
          s.wanderTimer = rand(0.6, 1.6);
        }
      }

      // Hopping: fast little hops when chasing, gentle ones when ambling.
      const moving = Math.abs(s.x - beforeX) + Math.abs(s.y - beforeY) > 0.01;
      const cadence = s.chasing ? (s.tiny ? 5.2 : 4.3) : 2.3;
      s.hop += dt * cadence * (moving ? 1 : 0.45);
      s.hopGround = Math.abs(Math.sin(s.hop));

      // contact damage
      if ((!s.tropical || s.provoked) && dist < s.r + BALANCE.playerRadius + 1 && s.attackCd <= 0) {
        s.attackCd = 1;
        hurtPlayer(s.dmg, Math.atan2(s.y - player.y, s.x - player.x));
      }
    }
  }

  /* ------------------------------------------------------------ Drill Moles */

  function makeMole(x, y) {
    return {
      ...freshEnemyPoison(), kind: 'mole', x, y,
      r: BALANCE.moleRadius,
      hp: BALANCE.moleHp, maxHp: BALANCE.moleHp,
      dmg: BALANCE.moleDamage, speed: BALANCE.moleSpeed,
      dead: false, flash: 0, attackCd: 0, knockX: 0, knockY: 0,
      angle: 0, drillSpin: 0, chasing: false, inWall: false,
      wanderAngle: rand(0, TAU), wanderTimer: rand(0.5, 2),
      lastTile: `${Math.floor(x / TS)},${Math.floor(y / TS)}`,
    };
  }

  function spawnMoleAwayFromPlayer() {
    if (level.id !== 'stage2' && level.id !== 'stage7') return null;
    const p = playerTile();
    for (let attempt = 0; attempt < 90; attempt++) {
      const tx = randInt(1, level.w - 2);
      const ty = randInt(1, level.h - 2);
      if (isSolid(tx, ty) || getTile(tx, ty) === STAIRS_UP) continue;
      if (Math.hypot(tx - p.tx, ty - p.ty) < 7) continue;
      const mole = makeMole((tx + 0.5) * TS, (ty + 0.5) * TS);
      moles.push(mole);
      burst(mole.x, mole.y, 8, ['#a08269', '#d3b493', '#c9dbe1'], 85, 0.4, 0.08);
      return mole;
    }
    return null;
  }

  function moleEnteredTile(mole) {
    const tx = Math.floor(mole.x / TS);
    const ty = Math.floor(mole.y / TS);
    const key = `${tx},${ty}`;
    if (key === mole.lastTile) return;
    mole.lastTile = key;
    const tile = getTile(tx, ty);
    if (!TILES[tile].solid || tx <= 0 || ty <= 0 || tx >= level.w - 1 || ty >= level.h - 1) return;
    // Only the player's pickaxe can uncover the special cave's entrance.
    if ((level.secretTile && tx === level.secretTile.tx && ty === level.secretTile.ty) ||
        isCoveredExit(level, tx, ty)) return;

    // Roll once per entered block, not once per frame spent inside it. The
    // outer boundary is always protected, but interior rock and walls can break.
    if (Math.random() >= BALANCE.moleBreakChance) return;
    const def = TILES[tile];
    level.damage.delete(key);
    setTile(tx, ty, FLOOR);
    const x = (tx + 0.5) * TS;
    const y = (ty + 0.5) * TS;
    // A mole destroys the block outright; only player-mined blocks drop items.
    hitParticles(x, y, def.base);
    if (Math.hypot(player.x - x, player.y - y) < 8 * TS) Sound.rockBreak();
  }

  function updateMoles(dt) {
    if (level.id !== 'stage2' && level.id !== 'stage7') return;
    const alive = moles.filter((mole) => !mole.dead).length;
    if (alive < BALANCE.maxMoles) {
      level.moleTimer -= dt;
      if (level.moleTimer <= 0) {
        level.moleTimer = BALANCE.moleSpawnEvery;
        spawnMoleAwayFromPlayer();
      }
    }

    for (let i = moles.length - 1; i >= 0; i--) {
      const mole = moles[i];
      if (mole.dead) {
        moles.splice(i, 1);
        continue;
      }
      mole.flash = Math.max(0, mole.flash - dt);
      mole.attackCd = Math.max(0, mole.attackCd - dt);
      const dx = player.x - mole.x;
      const dy = player.y - mole.y;
      const dist = Math.hypot(dx, dy) || 1;
      mole.chasing = dist <= BALANCE.moleDetect;
      let moveX;
      let moveY;
      if (mole.chasing) {
        moveX = dx / dist * mole.speed;
        moveY = dy / dist * mole.speed;
        mole.wanderTimer = 0;
      } else {
        mole.wanderTimer -= dt;
        if (mole.wanderTimer <= 0) {
          mole.wanderTimer = rand(1.1, 2.8);
          mole.wanderAngle = rand(0, TAU);
        }
        moveX = Math.cos(mole.wanderAngle) * mole.speed * 0.5;
        moveY = Math.sin(mole.wanderAngle) * mole.speed * 0.5;
      }
      moveX *= poisonSpeed(mole); moveY *= poisonSpeed(mole);
      if (Math.hypot(moveX, moveY) > 0.01) mole.angle = Math.atan2(moveY, moveX);
      mole.drillSpin += dt * 18;

      // Unlike slimes and the player, moles ignore interior tile collisions.
      const nx = mole.x + (moveX + mole.knockX) * dt;
      const ny = mole.y + (moveY + mole.knockY) * dt;
      mole.knockX *= Math.max(0, 1 - 8 * dt);
      mole.knockY *= Math.max(0, 1 - 8 * dt);
      mole.x = clamp(nx, TS + mole.r, (level.w - 1) * TS - mole.r);
      mole.y = clamp(ny, TS + mole.r, (level.h - 1) * TS - mole.r);
      if (!mole.chasing && (mole.x !== nx || mole.y !== ny)) mole.wanderTimer = 0;
      moleEnteredTile(mole);
      mole.inWall = isSolid(Math.floor(mole.x / TS), Math.floor(mole.y / TS));

      if (Math.hypot(player.x - mole.x, player.y - mole.y) < mole.r + BALANCE.playerRadius + 1 && mole.attackCd <= 0) {
        mole.attackCd = 1;
        hurtPlayer(mole.dmg, Math.atan2(mole.y - player.y, mole.x - player.x));
      }
    }
  }

  /* ---------------------------------------------------------------- spiders */

  function makeSpider(x, y, crabock = false, venom = false) {
    const hp = venom ? BALANCE.venomSpiderHp : crabock ? BALANCE.crabockHp : BALANCE.spiderHp;
    return {
      ...freshEnemyPoison(), kind: crabock ? 'crabock' : 'spider', crabock: !!crabock, venom: !!venom, x, y,
      r: crabock ? BALANCE.crabockRadius : BALANCE.spiderRadius,
      hp, maxHp: hp,
      dmg: BALANCE.spiderDamage, speed: crabock ? BALANCE.crabockSpeed : BALANCE.spiderSpeed,
      detect: BALANCE.spiderDetect, dead: false, flash: 0,
      attackCd: 0, bite: 0, knockX: 0, knockY: 0,
      facing: 0, walk: 0, chasing: false,
      wanderAngle: rand(0, TAU), wanderTimer: rand(0.6, 1.8),
      chaseRoute: [], chaseRouteIndex: 0, chaseGoal: '', chasePathTimer: 0,
      stuckTime: 0,
    };
  }

  function spawnSpiderAwayFromPlayer() {
    if (!['stage4', 'stage5', 'stage7', 'stage11', 'stage12', 'stage13'].includes(level.id)) return null;
    const p = playerTile(), crabock = level.id === 'stage11', venom = level.id === 'stage13';
    for (let attempt = 0; attempt < 90; attempt++) {
      const tx = randInt(1, level.w - 2), ty = randInt(1, level.h - 2);
      const tile = getTile(tx, ty);
      if (isSolid(tx, ty) || tile === STAIRS_UP || tile === STAIRS_DOWN) continue;
      if (Math.hypot(tx - p.tx, ty - p.ty) < 7) continue;
      const x = (tx + 0.5) * TS, y = (ty + 0.5) * TS;
      if (collidesAt(x, y, crabock ? BALANCE.crabockRadius : BALANCE.spiderRadius)) continue;
      const spider = makeSpider(x, y, crabock, venom);
      spiders.push(spider);
      burst(x, y, 7, ['#58465f', '#a78191', '#d6c6b6'], 65, 0.35, 0.07);
      return spider;
    }
    return null;
  }

  function updateSpiders(dt) {
    if (!['stage4', 'stage5', 'stage7', 'stage11', 'stage12', 'stage13'].includes(level.id)) return;
    if (spiders.filter((spider) => !spider.dead).length < BALANCE.maxSpiders) {
      level.spiderTimer -= dt;
      if (level.spiderTimer <= 0) {
        level.spiderTimer = BALANCE.spiderSpawnEvery;
        spawnSpiderAwayFromPlayer();
      }
    }

    for (let i = spiders.length - 1; i >= 0; i--) {
      const spider = spiders[i];
      if (spider.dead) { spiders.splice(i, 1); continue; }
      spider.flash = Math.max(0, spider.flash - dt);
      spider.attackCd = Math.max(0, spider.attackCd - dt);
      spider.bite = Math.max(0, spider.bite - dt);
      const dx = player.x - spider.x, dy = player.y - spider.y;
      const dist = Math.hypot(dx, dy);
      spider.chasing = dist <= spider.detect;
      let direction;
      let speed = spider.speed * poisonSpeed(spider);
      if (spider.chasing) {
        direction = chaseDirection(spider, dt);
        spider.wanderTimer = 0;
      } else {
        spider.wanderTimer -= dt;
        if (spider.wanderTimer <= 0) {
          spider.wanderTimer = rand(0.8, 1.8);
          spider.wanderAngle = rand(0, TAU);
        }
        direction = { x: Math.cos(spider.wanderAngle), y: Math.sin(spider.wanderAngle) };
        speed *= 0.5;
      }
      if (direction) spider.facing = Math.atan2(direction.y, direction.x);
      const vx = (direction ? direction.x * speed : 0) + spider.knockX;
      const vy = (direction ? direction.y * speed : 0) + spider.knockY;
      spider.knockX *= Math.max(0, 1 - 8 * dt);
      spider.knockY *= Math.max(0, 1 - 8 * dt);
      const oldX = spider.x, oldY = spider.y;
      if (!collidesAt(spider.x + vx * dt, spider.y, spider.r)) spider.x += vx * dt;
      if (!collidesAt(spider.x, spider.y + vy * dt, spider.r)) spider.y += vy * dt;
      if (Math.hypot(spider.x - oldX, spider.y - oldY) > 0.01) {
        spider.walk += dt * 18;
        spider.stuckTime = 0;
      } else {
        spider.stuckTime += dt;
        if (spider.stuckTime > 0.5) {
          spider.stuckTime = 0;
          spider.wanderTimer = 0;
          spider.chasePathTimer = 0;
        }
      }
      if (Math.hypot(player.x - spider.x, player.y - spider.y) <= spider.r + BALANCE.playerRadius + 1 && spider.attackCd <= 1e-9) {
        spider.attackCd = BALANCE.spiderAttackEvery;
        spider.bite = 0.18;
        // A short recovery from a spider bite lets its rapid, low-damage
        // attacks land while retaining normal protection after other enemies.
        const hit = hurtPlayer(spider.dmg, Math.atan2(player.y - spider.y, player.x - spider.x), false, BALANCE.spiderHitInvulnerability);
        if (hit && spider.venom && state.mode === 'playing') inflictPlayerPoison();
        if (state.mode !== 'playing') return;
      }
    }
  }

  /* ------------------------------------------------------------- scorpions */

  function makeScorpion(x, y) {
    const hp = BALANCE.scorpionHp;
    return {
      ...freshEnemyPoison(), kind: 'scorpion', x, y,
      r: BALANCE.scorpionRadius, hp, maxHp: hp,
      speed: BALANCE.scorpionSpeed, detect: BALANCE.scorpionDetect, dead: false, flash: 0,
      attackCd: 0, tailCd: 0, pincer: 0, tail: 0, knockX: 0, knockY: 0,
      facing: 0, walk: 0, chasing: false,
      wanderAngle: rand(0, TAU), wanderTimer: rand(0.6, 1.8),
      chaseRoute: [], chaseRouteIndex: 0, chaseGoal: '', chasePathTimer: 0,
      stuckTime: 0,
    };
  }

  function spawnScorpionAwayFromPlayer() {
    if (level.id !== 'stage16' && level.id !== 'stage17') return null;
    const p = playerTile();
    for (let attempt = 0; attempt < 90; attempt++) {
      const tx = randInt(1, level.w - 2), ty = randInt(1, level.h - 2);
      const tile = getTile(tx, ty);
      if (isSolid(tx, ty) || tile === STAIRS_UP || tile === STAIRS_DOWN) continue;
      if (Math.hypot(tx - p.tx, ty - p.ty) < 7) continue;
      const x = (tx + 0.5) * TS, y = (ty + 0.5) * TS;
      if (collidesAt(x, y, BALANCE.scorpionRadius)) continue;
      const scorpion = makeScorpion(x, y);
      scorpions.push(scorpion);
      burst(x, y, 8, ['#7a2e1c', '#ff8a3d', '#2b1a16'], 70, 0.35, 0.07);
      return scorpion;
    }
    return null;
  }

  // A tail strike reaches up to three tiles, but only in front of the scorpion.
  function inTailReach(scorpion, target) {
    const dx = target.x - scorpion.x, dy = target.y - scorpion.y;
    if (Math.hypot(dx, dy) > BALANCE.scorpionTailRange + (target.r || BALANCE.playerRadius)) return false;
    const aim = Math.atan2(dy, dx);
    return Math.abs(Math.atan2(Math.sin(aim - scorpion.facing), Math.cos(aim - scorpion.facing))) <= BALANCE.scorpionTailArc;
  }

  function scorpionTailStrike(scorpion) {
    const aim = (target) => Math.atan2(target.y - scorpion.y, target.x - scorpion.x);
    // The player comes first. A disabled Magma Golem in reach is struck instead,
    // which reinvigorates it: its rest ends and it walks again straight away.
    if (state.mode === 'playing' && inTailReach(scorpion, player)) {
      scorpion.tailCd = BALANCE.scorpionTailEvery; scorpion.tail = 0.3;
      hurtPlayer(BALANCE.scorpionTailDamage, aim(player), false, BALANCE.scorpionHitInvulnerability);
      return;
    }
    const golem = golems.find((g) => g.magma && !g.dead && g.disabled > 0 && inTailReach(scorpion, g));
    if (!golem) return;
    scorpion.tailCd = BALANCE.scorpionTailEvery; scorpion.tail = 0.3;
    damageGolem(golem, BALANCE.scorpionTailDamage, aim(golem));
    if (golem.dead) return;
    golem.disabled = 0; golem.moved = 0;
    burst(golem.x, golem.y, 6, ['#ffb347', '#ff6a3d'], 90, 0.3, 0.08);
  }

  function damageScorpion(scorpion, amount, angle, poison = false) {
    if (scorpion.dead) return;
    scorpion.hp -= amount;
    scorpion.flash = 0.16;
    if (!poison) {
      scorpion.knockX += Math.cos(angle) * 110;
      scorpion.knockY += Math.sin(angle) * 110;
      shake(0.3);
    }
    floaters.push({
      x: scorpion.x, y: scorpion.y - scorpion.r - 8, text: String(amount),
      color: '#ffd7a0', life: 0.7, maxLife: 0.7, vy: -52,
    });
    if (scorpion.hp > 0) return;
    scorpion.dead = true;
    state.scorpionsSlain += 1; countStageKill();
    Sound.slimeDie();
    burst(scorpion.x, scorpion.y, 12, ['#3b2118', '#ff7a3d', '#ffd08a'], 140, 0.45, 0.1);
  }

  function updateScorpions(dt) {
    if (level.id !== 'stage16' && level.id !== 'stage17') return;
    if (scorpions.filter((s) => !s.dead).length < BALANCE.maxScorpions) {
      level.scorpionTimer -= dt;
      if (level.scorpionTimer <= 0) {
        level.scorpionTimer = BALANCE.scorpionSpawnEvery;
        spawnScorpionAwayFromPlayer();
      }
    }

    for (let i = scorpions.length - 1; i >= 0; i--) {
      const scorpion = scorpions[i];
      if (scorpion.dead) { scorpions.splice(i, 1); continue; }
      scorpion.flash = Math.max(0, scorpion.flash - dt);
      scorpion.attackCd = Math.max(0, scorpion.attackCd - dt);
      scorpion.tailCd = Math.max(0, scorpion.tailCd - dt);
      scorpion.pincer = Math.max(0, scorpion.pincer - dt);
      scorpion.tail = Math.max(0, scorpion.tail - dt);
      const dx = player.x - scorpion.x, dy = player.y - scorpion.y;
      const dist = Math.hypot(dx, dy) || 1;
      scorpion.chasing = dist <= scorpion.detect;
      let direction = null;
      const speed = scorpion.speed * poisonSpeed(scorpion);
      if (scorpion.chasing) {
        direction = chaseDirection(scorpion, dt);
        scorpion.wanderTimer = 0;
      } else {
        scorpion.wanderTimer -= dt;
        if (scorpion.wanderTimer <= 0) {
          scorpion.wanderTimer = rand(0.8, 1.8);
          scorpion.wanderAngle = rand(0, TAU);
        }
        direction = { x: Math.cos(scorpion.wanderAngle), y: Math.sin(scorpion.wanderAngle) };
      }
      if (direction) scorpion.facing = Math.atan2(direction.y, direction.x);
      const vx = (direction ? direction.x * speed : 0) + scorpion.knockX;
      const vy = (direction ? direction.y * speed : 0) + scorpion.knockY;
      scorpion.knockX *= Math.max(0, 1 - 8 * dt);
      scorpion.knockY *= Math.max(0, 1 - 8 * dt);
      const oldX = scorpion.x, oldY = scorpion.y;
      if (!collidesAt(scorpion.x + vx * dt, scorpion.y, scorpion.r)) scorpion.x += vx * dt;
      if (!collidesAt(scorpion.x, scorpion.y + vy * dt, scorpion.r)) scorpion.y += vy * dt;
      if (Math.hypot(scorpion.x - oldX, scorpion.y - oldY) > 0.01) {
        scorpion.walk += dt * 16;
        scorpion.stuckTime = 0;
      } else {
        scorpion.stuckTime += dt;
        if (scorpion.stuckTime > 0.5) {
          scorpion.stuckTime = 0;
          scorpion.wanderTimer = 0;
          scorpion.chasePathTimer = 0;
        }
      }

      // Pincers: slow, heavy melee against the player.
      if (dist <= scorpion.r + BALANCE.playerRadius + 1 && scorpion.attackCd <= 1e-9) {
        scorpion.attackCd = BALANCE.scorpionPincerEvery;
        scorpion.pincer = 0.25;
        hurtPlayer(BALANCE.scorpionPincerDamage, Math.atan2(dy, dx), false, BALANCE.scorpionHitInvulnerability);
        if (state.mode !== 'playing') return;
      }
      // Tail: quicker and lighter, with three tiles of reach.
      if (scorpion.tailCd <= 1e-9) {
        scorpionTailStrike(scorpion);
        if (state.mode !== 'playing') return;
      }
    }
  }

  /* ---------------------------------------------------------------- Golems */

  function makeGolem(x, y, mercury = false, armour = tierDamage(), shrine = false, ancient = false, magma = false) {
    // Ancient Golems have a fixed fourteen T4-hit health pool. The shrine
    // guardian instead triples an ordinary Golem's spawn-time armour too.
    // Magma Golems have a fixed health pool and no armour.
    const hp = magma ? BALANCE.magmaGolemHp : ancient ? BALANCE.ancientGolemHp :
      ((mercury ? BALANCE.mercuryGolemHp : BALANCE.golemHp) + armour * 2) *
      (shrine ? BALANCE.shrineGolemMultiplier : 1);
    return {
      ...freshEnemyPoison(), kind: 'golem', mercury: !!mercury, shrine: !!shrine, ancient: !!ancient, magma: !!magma, x, y,
      r: shrine ? BALANCE.shrineGolemRadius : BALANCE.golemRadius,
      hp, maxHp: hp,
      dmg: mercury ? BALANCE.mercuryGolemDamage : BALANCE.golemDamage,
      speed: mercury ? BALANCE.mercuryGolemSpeed : BALANCE.golemSpeed,
      moveLimit: magma ? BALANCE.magmaGolemMoveLimit : ancient ? BALANCE.ancientGolemMoveLimit : BALANCE.golemMoveLimit,
      detect: BALANCE.golemDetect, dead: false, flash: 0,
      attackCd: 0, knockX: 0, knockY: 0,
      facing: 0, walk: 0, chasing: false, moved: 0, disabled: 0, frenzy: 0,
      wanderAngle: rand(0, TAU), wanderTimer: rand(0.8, 2.4),
      chaseRoute: [], chaseRouteIndex: 0, chaseGoal: '', chasePathTimer: 0,
      stuckTime: 0,
    };
  }

  function spawnGolemAwayFromPlayer() {
    if (!['stage5', 'stage7', 'stage12', 'stage13', 'stage15', 'stage16', 'stage17', 'stage18', 'special'].includes(level.id)) return null;
    const p = playerTile();
    for (let attempt = 0; attempt < 90; attempt++) {
      const tx = randInt(1, level.w - 2), ty = randInt(1, level.h - 2);
      const tile = getTile(tx, ty);
      if (isSolid(tx, ty) || tile === STAIRS_UP || tile === STAIRS_DOWN) continue;
      if (Math.hypot(tx - p.tx, ty - p.ty) < 7) continue;
      const x = (tx + 0.5) * TS, y = (ty + 0.5) * TS;
      if (collidesAt(x, y, BALANCE.golemRadius)) continue;
      const golem = makeGolem(x, y, level.id === 'special', tierDamage(), false, level.id === 'stage13',
        level.id === 'stage15' || level.id === 'stage16' || level.id === 'stage17' || level.id === 'stage18');
      golems.push(golem);
      burst(x, y, 9, golem.magma ? ['#7a2e22', '#ff8a3d', '#ffd08a'] : golem.mercury ? ['#8cb7bb', '#daf6ed', '#73c8d1'] : ['#766d63', '#b5a696', '#d4b290'], 65, 0.4, 0.08);
      return golem;
    }
    return null;
  }

  // Magma Serpents roam the level, phasing through walls. Their heads turn
  // smoothly and pick a new wander point every 1.2 to 2.5 seconds, so they never
  // run straight for long. The body is a trail of past head positions, which
  // makes it bend and follow the head. Touching any part deals 100 damage, and a
  // Magma Golem that the body touches (active or deactivated) reactivates.
  function makeSerpent(x, y, angle = 0) {
    const spacing = BALANCE.serpentTrailSpacing;
    const trail = [];
    const count = Math.round(BALANCE.serpentLength / spacing);
    for (let i = 1; i <= count; i++) trail.push({ x: x - Math.cos(angle) * spacing * i, y: y - Math.sin(angle) * spacing * i });
    return { kind: 'serpent', x, y, angle, targetX: x, targetY: y, retarget: 0, trail };
  }

  function pickSerpentTarget(s, area = level) {
    s.retarget = rand(BALANCE.serpentRetargetMin, BALANCE.serpentRetargetMax);
    const margin = 3 * TS;
    for (let attempt = 0; attempt < 30; attempt++) {
      const r = rand(6, 14) * TS, a = rand(0, TAU);
      const x = s.x + Math.cos(a) * r, y = s.y + Math.sin(a) * r;
      if (x < margin || y < margin || x > area.w * TS - margin || y > area.h * TS - margin) continue;
      s.targetX = x; s.targetY = y;
      return;
    }
    s.targetX = area.w * TS / 2; s.targetY = area.h * TS / 2;
  }

  // Closest distance from a point to any part of the serpent's body.
  function serpentDistance(s, px, py) {
    let best = Math.hypot(px - s.x, py - s.y);
    for (const p of s.trail) best = Math.min(best, Math.hypot(px - p.x, py - p.y));
    return best;
  }

  function reactivateGolemBySerpent(golem) {
    if (golem.frenzy > 0) return; // already in a frenzy: nothing to restart
    golem.disabled = 0; golem.moved = 0; golem.knockX = golem.knockY = 0;
    golem.frenzy = BALANCE.golemFrenzyTime;
    burst(golem.x, golem.y, 6, ['#ffb347', '#ff6a3d'], 90, 0.3, 0.08);
    floaters.push({ x: golem.x, y: golem.y - golem.r - 16, text: 'Reactivated!',
      color: '#ffb347', life: 1, maxLife: 1, vy: -28 });
  }

  function updateSerpents(dt) {
    if (!level.serpents || !level.serpents.length) return;
    const margin = 2 * TS;
    for (const s of level.serpents) {
      s.retarget -= dt;
      if (s.retarget <= 0 || Math.hypot(s.targetX - s.x, s.targetY - s.y) < TS) pickSerpentTarget(s);
      // Turn toward the target at a limited rate, so the path curves instead of snapping.
      const desired = Math.atan2(s.targetY - s.y, s.targetX - s.x);
      let diff = desired - s.angle;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const maxTurn = BALANCE.serpentTurnRate * dt;
      s.angle += clamp(diff, -maxTurn, maxTurn);
      // Keep the heading in -PI..PI; an ever-growing angle makes the save unreadable after a few turns.
      s.angle = Math.atan2(Math.sin(s.angle), Math.cos(s.angle));
      const step = BALANCE.serpentSpeed * dt;
      s.x = clamp(s.x + Math.cos(s.angle) * step, margin, level.w * TS - margin);
      s.y = clamp(s.y + Math.sin(s.angle) * step, margin, level.h * TS - margin);
      // Record the head's path so the body follows it.
      const last = s.trail[0];
      if (!last || Math.hypot(s.x - last.x, s.y - last.y) >= BALANCE.serpentTrailSpacing) {
        s.trail.unshift({ x: s.x, y: s.y });
        if (s.trail.length > Math.round(BALANCE.serpentLength / BALANCE.serpentTrailSpacing)) s.trail.length = Math.round(BALANCE.serpentLength / BALANCE.serpentTrailSpacing);
      }
      for (const golem of golems) {
        if (!golem.magma || golem.dead) continue;
        if (serpentDistance(s, golem.x, golem.y) > BALANCE.golemRadius + BALANCE.serpentHalfWidth) continue;
        reactivateGolemBySerpent(golem);
      }
      if (state.mode === 'playing' && serpentDistance(s, player.x, player.y) < BALANCE.playerRadius + BALANCE.serpentHalfWidth) {
        hurtPlayer(BALANCE.serpentTouchDamage, Math.atan2(player.y - s.y, player.x - s.x));
      }
    }
  }

  function updateGolems(dt) {
    if (!['stage5', 'stage7', 'stage12', 'stage13', 'stage15', 'stage16', 'stage17', 'stage18', 'special'].includes(level.id)) return;
    if (golems.filter((golem) => !golem.dead && !golem.shrine).length < BALANCE.maxGolems) {
      level.golemTimer -= dt;
      if (level.golemTimer <= 0) {
        level.golemTimer = BALANCE.golemSpawnEvery;
        spawnGolemAwayFromPlayer();
      }
    }

    for (let i = golems.length - 1; i >= 0; i--) {
      const golem = golems[i];
      if (golem.dead) { golems.splice(i, 1); continue; }
      golem.flash = Math.max(0, golem.flash - dt);
      golem.attackCd = Math.max(0, golem.attackCd - dt);
      if (golem.frenzy > 0) {
        // Frenzy: cannot deactivate, so the travel limit is kept clear every frame.
        golem.frenzy = Math.max(0, golem.frenzy - dt);
        golem.moved = 0;
        if (golem.frenzy <= 0) {
          golem.frenzy = 0;
          golem.disabled = BALANCE.golemDisabledTime * BALANCE.golemFrenzyDisabledMultiplier;
          golem.knockX = golem.knockY = 0;
          floaters.push({ x: golem.x, y: golem.y - golem.r - 16, text: 'Disabled!',
            color: '#d9ecf2', life: 1, maxLife: 1, vy: -28 });
          continue;
        }
      }
      if (golem.disabled > 0) {
        golem.disabled = Math.max(0, golem.disabled - dt);
        if (golem.disabled < 1e-9) golem.disabled = 0;
        golem.knockX = golem.knockY = 0;
        continue; // no movement or contact damage, including while overlapping
      }

      const dx = player.x - golem.x, dy = player.y - golem.y;
      const distance = Math.hypot(dx, dy);
      golem.chasing = distance <= golem.detect;
      let direction, speed = golem.speed * poisonSpeed(golem) * (golem.frenzy > 0 ? BALANCE.golemFrenzySpeed : 1);
      if (golem.chasing) {
        direction = chaseDirection(golem, dt);
        golem.wanderTimer = 0;
      } else {
        golem.wanderTimer -= dt;
        if (golem.wanderTimer <= 0) {
          golem.wanderTimer = rand(1.1, 2.8);
          golem.wanderAngle = rand(0, TAU);
        }
        direction = { x: Math.cos(golem.wanderAngle), y: Math.sin(golem.wanderAngle) };
        speed *= 0.5;
      }
      if (direction) golem.facing = Math.atan2(direction.y, direction.x);
      let stepX = ((direction ? direction.x * speed : 0) + golem.knockX) * dt;
      let stepY = ((direction ? direction.y * speed : 0) + golem.knockY) * dt;
      golem.knockX *= Math.max(0, 1 - 8 * dt);
      golem.knockY *= Math.max(0, 1 - 8 * dt);

      // Ordinary Golems stop after ten tiles; Ancient ones after twenty.
      // Only actual travel counts, including sword knockback, not blocked steps.
      const remaining = Math.max(0, golem.moveLimit - golem.moved);
      const intended = Math.hypot(stepX, stepY);
      if (intended > remaining && intended > 0) {
        stepX *= remaining / intended;
        stepY *= remaining / intended;
      }
      const oldX = golem.x, oldY = golem.y;
      if (!collidesAt(golem.x + stepX, golem.y, golem.r)) golem.x += stepX;
      if (!collidesAt(golem.x, golem.y + stepY, golem.r)) golem.y += stepY;
      const moved = Math.hypot(golem.x - oldX, golem.y - oldY);
      golem.moved += moved;
      if (moved > 0.01) {
        golem.walk += moved / 8;
        golem.stuckTime = 0;
      } else {
        golem.stuckTime += dt;
        if (golem.stuckTime > 0.8) {
          golem.stuckTime = 0;
          golem.wanderTimer = 0;
          golem.chasePathTimer = 0;
        }
      }
      if (golem.moved >= golem.moveLimit - 1e-7 && golem.ignite) {
        // Ignited: the step limit is held until the fire goes out.
        golem.moved = 0; golem.igniteHold = true;
      } else if (golem.moved >= golem.moveLimit - 1e-7) {
        golem.moved = 0;
        golem.disabled = BALANCE.golemDisabledTime;
        golem.knockX = golem.knockY = 0;
        floaters.push({ x: golem.x, y: golem.y - golem.r - 16, text: 'Disabled!',
          color: '#d9ecf2', life: 1, maxLife: 1, vy: -28 });
        continue;
      }
      if (Math.hypot(player.x - golem.x, player.y - golem.y) <= golem.r + BALANCE.playerRadius + 1 && golem.attackCd <= 1e-9) {
        golem.attackCd = 1;
        hurtPlayer(golem.dmg, Math.atan2(player.y - golem.y, player.x - golem.x));
        if (state.mode !== 'playing') return;
      }
    }
  }

  /* --------------------------------------------------- temple golem shrine */

  function spawnShrineGolem() {
    if (!level || level.id !== 'stage12' || !level.golemShrine ||
        golems.some((g) => g.shrine && !g.dead)) return false;
    const shrine = level.golemShrine;
    let x = shrine.x, y = shrine.y;
    const dx = player.x - x, dy = player.y - y, distance = Math.hypot(dx, dy);
    if (distance < BALANCE.shrineGolemRadius + BALANCE.playerRadius + 18) {
      // Never materialise directly on the player: rise on the opposite side.
      const length = distance || 1;
      x -= (distance ? dx / length : -1) * 2 * TS;
      y -= (distance ? dy / length : 0) * 2 * TS;
    }
    if (collidesAt(x, y, BALANCE.shrineGolemRadius)) return false;
    const guardian = makeGolem(x, y, false, tierDamage(), true);
    golems.push(guardian);
    level.shrineActivated = true; level.shrineCooldown = 0;
    burst(x, y, 20, ['#a9bca3', '#d9d0a3', '#96d4db'], 120, 0.7, 0.1);
    if (Math.hypot(player.x - x, player.y - y) < 10 * TS) showToast('The shrine guardian awakens!');
    Sound.rockBreak();
    return true;
  }

  function useGolemShrine() {
    if (state.mode !== 'playing' || !level || level.id !== 'stage12' || !level.golemShrine) return false;
    if (Math.hypot(player.x - level.golemShrine.x, player.y - level.golemShrine.y) > 2.5 * TS) {
      showToast('Walk closer to the golem shrine.'); return false;
    }
    if (golems.some((g) => g.shrine && !g.dead)) return false; // let a click attack the guardian
    if (level.shrineCooldown > 0) {
      showToast(`The shrine reawakens in ${Math.ceil(level.shrineCooldown)} seconds.`); return true;
    }
    return spawnShrineGolem();
  }

  function updateGolemShrine(dt) {
    if (level.id !== 'stage12' || !level.shrineActivated || golems.some((g) => g.shrine && !g.dead)) return;
    level.shrineCooldown = Math.max(0, level.shrineCooldown - dt);
    if (level.shrineCooldown <= 1e-9) { level.shrineCooldown = 0; spawnShrineGolem(); }
  }

  /* ----------------------------------------------- ghosts & grave diggers */

  function makeGhost(x, y) {
    return { ...freshEnemyPoison(), kind: 'ghost', x, y, r: BALANCE.ghostRadius,
      born: state.time, hp: BALANCE.ghostHp, maxHp: BALANCE.ghostHp, dmg: BALANCE.ghostDamage,
      speed: BALANCE.ghostChaseSpeed, detect: BALANCE.ghostDetect,
      dead: false, flash: 0, attackCd: 0, knockX: 0, knockY: 0,
      wanderAngle: rand(0, TAU), wanderTimer: rand(0.5, 2), bob: rand(0, TAU),
      dashCooldown: 0, dashRemaining: 0, dashX: 0, dashY: 0, chasing: false };
  }

  function makeGraveDigger(x, y, graveIndex = 0) {
    return { ...freshEnemyPoison(), kind: 'graveDigger', x, y, r: BALANCE.graveDiggerRadius,
      hp: BALANCE.graveDiggerHp, maxHp: BALANCE.graveDiggerHp,
      dmg: BALANCE.graveDiggerDamage, speed: BALANCE.graveDiggerSpeed,
      detect: BALANCE.graveDiggerDetect, graveIndex,
      dead: false, flash: 0, attackCd: 0, knockX: 0, knockY: 0,
      wanderAngle: rand(0, TAU), wanderTimer: rand(0.5, 2), facing: 0, walk: 0,
      provoked: false, fleeing: false, chasing: false,
      digCooldown: rand(6, 10), digWindup: 0,
      spinCooldown: 0, spinWindup: 0, spinFlash: 0,
      chaseRoute: [], chaseRouteIndex: 0, chaseGoal: '', chasePathTimer: 0 };
  }

  function closestGrave(x, y) {
    let found = null, distance = Infinity;
    for (const grave of level.graves) {
      const d = Math.hypot(grave.x - x, grave.y - y);
      if (d < distance) { found = grave; distance = d; }
    }
    return { grave: found, distance };
  }

  function spawnGhostAwayFromPlayer() {
    if (!['stage8', 'stage9'].includes(level.id)) return null;
    const spots = level.graves.filter((g) => Math.hypot(g.x - player.x, g.y - player.y) >= 7 * TS);
    if (!spots.length) return null;
    const grave = pick(spots), angle = rand(0, TAU), radius = rand(15, 35);
    const ghost = makeGhost(grave.x + Math.cos(angle) * radius, grave.y + Math.sin(angle) * radius);
    ghosts.push(ghost);
    burst(ghost.x, ghost.y, 7, ['#b3ebef', '#e1ffff'], 65, 0.5, 0.08);
    return ghost;
  }

  function spawnGraveDiggerAwayFromPlayer() {
    if (!['stage8', 'stage9'].includes(level.id)) return null;
    const available = level.graves.map((grave, index) => ({ grave, index })).filter(({ grave }) =>
      Math.hypot(grave.x - player.x, grave.y - player.y) >= 7 * TS &&
      graveDiggers.every((d) => d.dead || Math.hypot(d.x - grave.x, d.y - grave.y) >= 3 * TS));
    if (!available.length) return null;
    const { grave, index } = pick(available);
    const digger = makeGraveDigger(grave.x, grave.y, index);
    graveDiggers.push(digger);
    burst(digger.x, digger.y, 7, ['#857961', '#b0a58f'], 65, 0.5, 0.08);
    return digger;
  }

  function updateGhosts(dt) {
    if (!['stage8', 'stage9'].includes(level.id)) return;
    const alive = ghosts.filter((g) => !g.dead).length;
    const reservations = graveDiggers.filter((d) => !d.dead && d.digWindup > 0).length * 3;
    if (alive < BALANCE.maxNaturalGhosts && alive + reservations < BALANCE.maxGhosts) {
      level.ghostTimer -= dt;
      if (level.ghostTimer <= 0) { level.ghostTimer = BALANCE.ghostSpawnEvery; spawnGhostAwayFromPlayer(); }
    }
    for (let i = ghosts.length - 1; i >= 0; i--) {
      const ghost = ghosts[i];
      if (ghost.dead) { ghosts.splice(i, 1); continue; }
      ghost.flash = Math.max(0, ghost.flash - dt);
      ghost.attackCd = Math.max(0, ghost.attackCd - dt);
      ghost.dashCooldown = Math.max(0, ghost.dashCooldown - dt);
      ghost.bob += dt * 3;
      const dx = player.x - ghost.x, dy = player.y - ghost.y;
      const distance = Math.hypot(dx, dy) || 1;
      ghost.chasing = distance <= ghost.detect;
      if (ghost.dashRemaining <= 0 && ghost.chasing && distance > TS && ghost.dashCooldown <= 0) {
        ghost.dashX = dx / distance; ghost.dashY = dy / distance;
        ghost.dashRemaining = BALANCE.ghostDashDistance;
        ghost.dashCooldown = BALANCE.ghostDashCooldown;
      }
      let stepX, stepY;
      const dashing = ghost.dashRemaining > 0;
      if (dashing) {
        const distanceStep = Math.min(ghost.dashRemaining, ghost.speed * 2 * dt);
        stepX = ghost.dashX * distanceStep; stepY = ghost.dashY * distanceStep;
        ghost.dashRemaining = Math.max(0, ghost.dashRemaining - distanceStep);
      } else if (ghost.chasing) {
        stepX = dx / distance * ghost.speed * dt; stepY = dy / distance * ghost.speed * dt;
        ghost.wanderTimer = 0;
      } else {
        ghost.wanderTimer -= dt;
        if (ghost.wanderTimer <= 0) {
          const nearest = closestGrave(ghost.x, ghost.y);
          ghost.wanderAngle = nearest.grave && nearest.distance > 2.5 * TS && Math.random() < 0.75
            ? Math.atan2(nearest.grave.y - ghost.y, nearest.grave.x - ghost.x) + rand(-0.8, 0.8)
            : rand(0, TAU);
          ghost.wanderTimer = rand(1.2, 2.8);
        }
        stepX = Math.cos(ghost.wanderAngle) * BALANCE.ghostWanderSpeed * dt;
        stepY = Math.sin(ghost.wanderAngle) * BALANCE.ghostWanderSpeed * dt;
      }
      // Ghosts ignore interior walls and ore, but stay inside the outer boundary.
      ghost.x = clamp(ghost.x + stepX + (dashing ? 0 : ghost.knockX * dt), TS + ghost.r, (level.w - 1) * TS - ghost.r);
      ghost.y = clamp(ghost.y + stepY + (dashing ? 0 : ghost.knockY * dt), TS + ghost.r, (level.h - 1) * TS - ghost.r);
      ghost.knockX *= Math.max(0, 1 - 8 * dt); ghost.knockY *= Math.max(0, 1 - 8 * dt);
      if (Math.hypot(player.x - ghost.x, player.y - ghost.y) < ghost.r + BALANCE.playerRadius && ghost.attackCd <= 0) {
        ghost.attackCd = 1;
        hurtPlayer(ghost.dmg, Math.atan2(ghost.y - player.y, ghost.x - player.x));
        if (state.mode !== 'playing') return;
      }
    }
  }

  function moveGraveDigger(digger, direction, speed, dt) {
    speed *= poisonSpeed(digger);
    const beforeX = digger.x, beforeY = digger.y;
    const dx = ((direction ? direction.x * speed : 0) + digger.knockX) * dt;
    const dy = ((direction ? direction.y * speed : 0) + digger.knockY) * dt;
    if (!collidesAt(digger.x + dx, digger.y, digger.r)) digger.x += dx;
    if (!collidesAt(digger.x, digger.y + dy, digger.r)) digger.y += dy;
    digger.knockX *= Math.max(0, 1 - 8 * dt); digger.knockY *= Math.max(0, 1 - 8 * dt);
    // When fleeing into a wall, try a sideways escape rather than freezing.
    if (direction && digger.fleeing && Math.hypot(digger.x - beforeX, digger.y - beforeY) < 0.05) {
      for (const sign of [1, -1]) {
        const sx = -direction.y * sign * speed * dt, sy = direction.x * sign * speed * dt;
        if (!collidesAt(digger.x + sx, digger.y + sy, digger.r)) { digger.x += sx; digger.y += sy; break; }
      }
    }
    digger.walk += Math.hypot(digger.x - beforeX, digger.y - beforeY) * 0.12;
    if (direction) digger.facing = Math.atan2(direction.y, direction.x);
  }

  function shovelSpin(digger) {
    const tx = Math.floor(digger.x / TS), ty = Math.floor(digger.y / TS);
    const inRing = (x, y) => Math.abs(Math.floor(x / TS) - tx) <= 1 && Math.abs(Math.floor(y / TS) - ty) <= 1;
    const damage = BALANCE.graveDiggerSpinDamage;
    // The shovel can hit any creature in the surrounding eight tiles (or on
    // the same tile), including other ghosts and Grave Diggers, but not itself.
    for (const target of [...ghosts, ...graveDiggers, ...infectedSkeletons, ...slimes, ...moles, ...spiders, ...scorpions, ...golems, ...level.prospectors]) {
      if (target === digger || target.dead || !inRing(target.x, target.y)) continue;
      const angle = Math.atan2(target.y - digger.y, target.x - digger.x);
      if (target.kind === 'ghost') damageGhost(target, damage, angle);
      else if (target.kind === 'graveDigger') damageGraveDigger(target, damage, angle, false);
      else if (target.kind === 'infectedSkeleton' || target.kind === 'skeleton') damageInfectedSkeleton(target, damage, angle);
      else if (target.kind === 'mole') damageMole(target, damage, angle);
      else if (target.kind === 'spider' || target.kind === 'crabock') damageSpider(target, damage, angle);
      else if (target.kind === 'scorpion') damageScorpion(target, damage, angle);
      else if (target.kind === 'golem') damageGolem(target, damage, angle);
      else if (target.kind === 'prospector') damageProspector(target, damage, angle);
      else damageSlime(target, damage, angle);
    }
    if (inRing(player.x, player.y)) hurtPlayer(damage, Math.atan2(digger.y - player.y, digger.x - player.x));
    digger.spinFlash = 0.3;
    burst(digger.x, digger.y, 10, ['#e5d5a1', '#c4ba9d', '#9ea6a7'], 110, 0.35, 0.08);
  }

  function summonGraveGhosts(digger, grave) {
    for (let i = 0; i < 3; i++) {
      const angle = i * TAU / 3 - Math.PI / 2;
      const ghost = makeGhost(grave.x + Math.cos(angle) * 24, grave.y + Math.sin(angle) * 24);
      ghost.dashCooldown = 1.5; // a short warning before the new ghosts can dash
      ghosts.push(ghost);
      burst(ghost.x, ghost.y, 5, ['#c9f7f4', '#95cdd5'], 60, 0.4, 0.08);
    }
    digger.digCooldown = BALANCE.graveDiggerDigCooldown;
    Sound.oreBreak();
  }

  function updateGraveDiggers(dt) {
    if (!['stage8', 'stage9'].includes(level.id)) return;
    if (graveDiggers.filter((d) => !d.dead).length < BALANCE.maxGraveDiggers) {
      level.graveDiggerTimer -= dt;
      if (level.graveDiggerTimer <= 0) {
        level.graveDiggerTimer = BALANCE.graveDiggerSpawnEvery; spawnGraveDiggerAwayFromPlayer();
      }
    }
    for (let i = graveDiggers.length - 1; i >= 0; i--) {
      const digger = graveDiggers[i];
      if (digger.dead) { graveDiggers.splice(i, 1); continue; }
      digger.flash = Math.max(0, digger.flash - dt);
      digger.attackCd = Math.max(0, digger.attackCd - dt);
      digger.spinCooldown = Math.max(0, digger.spinCooldown - dt);
      digger.spinFlash = Math.max(0, digger.spinFlash - dt);
      digger.digCooldown = Math.max(0, digger.digCooldown - dt);
      const dx = player.x - digger.x, dy = player.y - digger.y, distance = Math.hypot(dx, dy) || 1;
      const inSight = distance <= digger.detect;
      digger.fleeing = !digger.provoked && inSight;
      digger.chasing = digger.provoked && inSight;
      const grave = level.graves[digger.graveIndex] || closestGrave(digger.x, digger.y).grave;

      if (digger.spinWindup > 0) {
        digger.spinWindup = Math.max(0, digger.spinWindup - dt);
        if (digger.spinWindup <= 1e-9) { digger.spinWindup = 0; shovelSpin(digger); }
        if (state.mode !== 'playing') return;
        continue;
      }
      if (digger.fleeing) {
        if (digger.digWindup > 0) { digger.digWindup = 0; digger.digCooldown = 3; }
        moveGraveDigger(digger, { x: -dx / distance, y: -dy / distance }, digger.speed, dt);
        continue;
      }
      if (digger.digWindup > 0) {
        digger.digWindup = Math.max(0, digger.digWindup - dt);
        if (digger.digWindup <= 1e-9 && grave) { digger.digWindup = 0; summonGraveGhosts(digger, grave); }
        continue;
      }
      if (digger.chasing) {
        digger.facing = Math.atan2(dy, dx);
        if (distance <= 1.5 * TS && digger.spinCooldown <= 0) {
          digger.spinWindup = BALANCE.graveDiggerSpinWindup;
          digger.spinCooldown = BALANCE.graveDiggerSpinCooldown;
          Sound.throwDynamite();
        } else {
          const direction = distance > digger.r + BALANCE.playerRadius ? chaseDirection(digger, dt) : null;
          moveGraveDigger(digger, direction, digger.speed, dt);
          if (distance < digger.r + BALANCE.playerRadius + 8 && digger.attackCd <= 0) {
            digger.attackCd = 1;
            hurtPlayer(digger.dmg, Math.atan2(digger.y - player.y, digger.x - player.x));
            if (state.mode !== 'playing') return;
          }
        }
        continue;
      }
      // Idle Grave Diggers stay near their own grave and occasionally dig.
      const graveDistance = grave ? Math.hypot(grave.x - digger.x, grave.y - digger.y) : Infinity;
      const reserved = graveDiggers.filter((d) => !d.dead && d.digWindup > 0).length * 3;
      if (grave && graveDistance <= 1.25 * TS && digger.digCooldown <= 0 &&
          ghosts.filter((g) => !g.dead).length + reserved + 3 <= BALANCE.maxGhosts) {
        digger.digWindup = BALANCE.graveDiggerDigWindup;
        continue;
      }
      let direction = null;
      if (grave && graveDistance > 1.5 * TS) {
        direction = { x: (grave.x - digger.x) / graveDistance, y: (grave.y - digger.y) / graveDistance };
      } else {
        digger.wanderTimer -= dt;
        if (digger.wanderTimer <= 0) { digger.wanderTimer = rand(1.3, 3); digger.wanderAngle = rand(0, TAU); }
        direction = { x: Math.cos(digger.wanderAngle), y: Math.sin(digger.wanderAngle) };
      }
      moveGraveDigger(digger, direction, digger.speed * 0.35, dt);
    }
  }

  /* ---------------------------------------------------- infected skeletons */

  function makeInfectedSkeleton(x, y, graveIndex = 0, normal = false) {
    const hp = normal ? BALANCE.skeletonHp : BALANCE.infectedSkeletonHp;
    return { ...freshEnemyPoison(), kind: normal ? 'skeleton' : 'infectedSkeleton', x, y, graveIndex: normal ? -1 : graveIndex,
      r: BALANCE.infectedSkeletonRadius, hp,
      maxHp: hp, speed: BALANCE.infectedSkeletonSpeed,
      detect: BALANCE.infectedSkeletonDetect, dead: false, flash: 0, attackCd: 0,
      knockX: 0, knockY: 0, wanderAngle: 0, wanderTimer: 0, facing: 0, walk: 0,
      hidden: !normal, emergeTimer: 0, throwCooldown: 0, strafeTimer: 0, strafeSign: 1,
      chasing: false, chaseRoute: [], chaseRouteIndex: 0, chaseGoal: '', chasePathTimer: 0 };
  }

  function spawnInfectedSkeletonAwayFromPlayer() {
    if (level.id === 'stage13' || level.id === 'stage15') {
      const p = playerTile();
      for (let attempt = 0; attempt < 90; attempt++) {
        const tx = randInt(1, level.w - 2), ty = randInt(1, level.h - 2);
        const tile = getTile(tx, ty), x = (tx + 0.5) * TS, y = (ty + 0.5) * TS;
        if (isSolid(tx, ty) || tile === STAIRS_UP || tile === STAIRS_DOWN ||
            Math.hypot(tx - p.tx, ty - p.ty) < 7 || collidesAt(x, y, BALANCE.infectedSkeletonRadius)) continue;
        const skeleton = makeInfectedSkeleton(x, y, -1, true);
        infectedSkeletons.push(skeleton);
        burst(x, y, 8, ['#e4dbbf', '#a8a08b', '#c8c8ae'], 60, 0.35, 0.06);
        return skeleton;
      }
      return null;
    }
    if (level.id !== 'stage9') return null;
    const available = level.graves.map((grave, index) => ({ grave, index })).filter(({ grave, index }) =>
      Math.hypot(grave.x - player.x, grave.y - player.y) >= 7 * TS &&
      infectedSkeletons.every((s) => s.dead || s.graveIndex !== index));
    if (!available.length) return null;
    const { grave, index } = pick(available);
    const skeleton = makeInfectedSkeleton(grave.x, grave.y, index);
    infectedSkeletons.push(skeleton);
    return skeleton; // no burst: it looks like a goop-covered grave until approached
  }

  function revealInfectedSkeleton(skeleton) {
    if (!skeleton.hidden) return;
    skeleton.hidden = false;
    skeleton.emergeTimer = BALANCE.infectedSkeletonEmergeTime;
    skeleton.throwCooldown = BALANCE.infectedSkeletonEmergeTime + 0.3;
    burst(skeleton.x, skeleton.y, 9, ['#67ae72', '#a0dc96', '#7e9487'], 70, 0.5, 0.08);
    Sound.rockBreak();
  }

  function moveInfectedSkeleton(skeleton, direction, speed, dt, retreating) {
    speed *= poisonSpeed(skeleton);
    const oldX = skeleton.x, oldY = skeleton.y;
    const dx = ((direction ? direction.x * speed : 0) + skeleton.knockX) * dt;
    const dy = ((direction ? direction.y * speed : 0) + skeleton.knockY) * dt;
    if (!collidesAt(skeleton.x + dx, skeleton.y, skeleton.r)) skeleton.x += dx;
    if (!collidesAt(skeleton.x, skeleton.y + dy, skeleton.r)) skeleton.y += dy;
    skeleton.knockX *= Math.max(0, 1 - 8 * dt);
    skeleton.knockY *= Math.max(0, 1 - 8 * dt);
    if (direction && retreating && Math.hypot(skeleton.x - oldX, skeleton.y - oldY) < 0.05) {
      // Try a diagonal around an obstacle without turning back toward danger.
      for (const side of [1, -1]) {
        const sx = (direction.x - side * direction.y) * speed * dt * 0.707;
        const sy = (direction.y + side * direction.x) * speed * dt * 0.707;
        if (!collidesAt(skeleton.x + sx, skeleton.y + sy, skeleton.r)) {
          skeleton.x += sx; skeleton.y += sy; break;
        }
      }
    }
    skeleton.walk += Math.hypot(skeleton.x - oldX, skeleton.y - oldY) * 0.12;
  }

  function throwBone(skeleton, dx, dy, distance) {
    const nx = dx / distance, ny = dy / distance;
    level.boneProjectiles.push({ x: skeleton.x + nx * (skeleton.r + 4),
      y: skeleton.y + ny * (skeleton.r + 4), vx: nx * BALANCE.boneSpeed,
      vy: ny * BALANCE.boneSpeed, age: 0 });
    skeleton.throwCooldown = BALANCE.infectedSkeletonThrowCooldown;
    Sound.throwDynamite();
  }

  function updateInfectedSkeletons(dt) {
    if (!['stage9', 'stage13', 'stage15'].includes(level.id)) return;
    if (infectedSkeletons.filter((s) => !s.dead).length < BALANCE.maxInfectedSkeletons) {
      level.infectedSkeletonTimer -= dt;
      if (level.infectedSkeletonTimer <= 0) {
        level.infectedSkeletonTimer = BALANCE.infectedSkeletonSpawnEvery;
        spawnInfectedSkeletonAwayFromPlayer();
      }
    }
    for (let i = infectedSkeletons.length - 1; i >= 0; i--) {
      const skeleton = infectedSkeletons[i];
      if (skeleton.dead) { infectedSkeletons.splice(i, 1); continue; }
      skeleton.flash = Math.max(0, skeleton.flash - dt);
      const dx = player.x - skeleton.x, dy = player.y - skeleton.y;
      const distance = Math.hypot(dx, dy) || 1;
      skeleton.chasing = distance <= skeleton.detect;
      if (skeleton.hidden) {
        if (!skeleton.chasing) continue;
        revealInfectedSkeleton(skeleton);
      }
      skeleton.throwCooldown = Math.max(0, skeleton.throwCooldown - dt);
      if (skeleton.emergeTimer > 0) {
        skeleton.emergeTimer = Math.max(0, skeleton.emergeTimer - dt);
        continue;
      }
      let direction = null, speed = skeleton.speed, retreating = false;
      if (skeleton.chasing) {
        skeleton.facing = Math.atan2(dy, dx);
        if (skeleton.kind === 'skeleton') {
          // Uninfected skeletons weave unpredictably even while approaching
          // or retreating, rather than waiting at a fixed standoff distance.
          skeleton.strafeTimer -= dt;
          if (skeleton.strafeTimer <= 0) {
            skeleton.strafeTimer = rand(0.3, 1.1);
            skeleton.strafeSign = Math.random() < 0.5 ? -1 : 1;
          }
          const radial = distance < BALANCE.infectedSkeletonPreferredDistance - 0.4 * TS ? -1 :
            distance > BALANCE.infectedSkeletonPreferredDistance + 0.6 * TS ? 0.7 : 0;
          const lateral = skeleton.strafeSign * (radial === 0 ? 1 : 0.65);
          const vx = dx / distance * radial - dy / distance * lateral;
          const vy = dy / distance * radial + dx / distance * lateral;
          const len = Math.hypot(vx, vy) || 1;
          direction = { x: vx / len, y: vy / len };
          retreating = radial < 0;
          if (radial === 0) speed *= 0.7;
        } else if (distance < BALANCE.infectedSkeletonPreferredDistance - 0.4 * TS) {
          direction = { x: -dx / distance, y: -dy / distance };
          retreating = true;
        } else if (distance > BALANCE.infectedSkeletonPreferredDistance + 0.6 * TS) {
          direction = chaseDirection(skeleton, dt);
          speed *= 0.65;
        } else {
          skeleton.strafeTimer -= dt;
          if (skeleton.strafeTimer <= 0) {
            skeleton.strafeTimer = rand(1.5, 3);
            skeleton.strafeSign = Math.random() < 0.5 ? -1 : 1;
          }
          direction = { x: -dy / distance * skeleton.strafeSign, y: dx / distance * skeleton.strafeSign };
          speed *= 0.35;
        }
        if (skeleton.throwCooldown <= 0) throwBone(skeleton, dx, dy, distance);
      } else if (skeleton.kind === 'skeleton') {
        skeleton.wanderTimer -= dt;
        if (skeleton.wanderTimer <= 0) {
          skeleton.wanderTimer = rand(0.5, 1.8);
          skeleton.wanderAngle = rand(0, TAU);
        }
        direction = { x: Math.cos(skeleton.wanderAngle), y: Math.sin(skeleton.wanderAngle) };
        skeleton.facing = skeleton.wanderAngle;
        speed *= 0.35;
      }
      moveInfectedSkeleton(skeleton, direction, speed, dt, retreating);
    }
  }

  function updateBoneProjectiles(dt) {
    for (let i = level.boneProjectiles.length - 1; i >= 0; i--) {
      const bone = level.boneProjectiles[i];
      bone.age += dt;
      if (bone.age >= BALANCE.boneLifetime) { level.boneProjectiles.splice(i, 1); continue; }
      // Small collision steps prevent a fast bone from tunnelling through a
      // wall or a player even during the largest simulation frame.
      const steps = Math.max(1, Math.ceil(Math.hypot(bone.vx, bone.vy) * dt / 4));
      let hit = false;
      for (let n = 0; n < steps; n++) {
        bone.x += bone.vx * dt / steps;
        bone.y += bone.vy * dt / steps;
        if (collidesAt(bone.x, bone.y, BALANCE.boneRadius)) { hit = true; break; }
        if (Math.hypot(bone.x - player.x, bone.y - player.y) <= BALANCE.boneRadius + BALANCE.playerRadius) {
          hurtPlayer(BALANCE.boneDamage, Math.atan2(-bone.vy, -bone.vx));
          hit = true; break;
        }
      }
      if (hit) {
        level.boneProjectiles.splice(i, 1);
        burst(bone.x, bone.y, 5, ['#dce7cd', '#b6cbb0'], 50, 0.25, 0.05);
      }
      if (state.mode !== 'playing') return;
    }
  }

  /* ------------------------------------------------------ Warden encounter */

  const WARDEN_ACTIONS = ['approach', 'idle', 'chargeWarning', 'charge', 'slamWarning',
    'slamImpact', 'spikeWarning', 'spikes', 'swordWarning', 'sword', 'beamWarning', 'beam'];

  function makeWarden(x, y) {
    return { ...freshEnemyPoison(), kind: 'warden', x, y, r: BALANCE.wardenRadius, hp: BALANCE.wardenHp,
      maxHp: BALANCE.wardenHp, dead: false, flash: 0, phase: 1,
      action: 'approach', timer: 2.2, attackIndex: 0, angle: 0,
      originX: x, originY: y, travel: 0, hit: false, spikeCooldown: 0,
      swordX: x, swordY: y, swordReturning: false };
  }

  function wardenPhaseFor(hp) {
    return hp <= BALANCE.wardenHp / 3 ? 3 : hp <= BALANCE.wardenHp * 2 / 3 ? 2 : 1;
  }

  function syncWardenUI() {
    const boss = level && level.id === 'stage10' ? warden : level && level.id === 'stage20' ? magmaWarden : null;
    const visible = !!boss && !boss.dead;
    el.wardenHud.classList.toggle('is-hidden', !visible);
    el.areaBanner.classList.toggle('has-warden', visible);
    if (!visible) return;
    state.areaIntro = 0;
    el.areaBanner.classList.remove('is-arriving');
    el.wardenHpFill.style.width = `${clamp(boss.hp / boss.maxHp, 0, 1) * 100}%`;
    el.wardenPhase.textContent = `PHASE ${boss.phase}`;
    el.wardenName.textContent = boss.kind === 'magmaWarden' ? 'WARDEN OF MAGMA' : 'WARDEN OF DARKNESS';
  }

  function syncVoidUI() {
    el.voidPower.classList.toggle('is-hidden', !state.wardenDefeated);
    el.voidPower.classList.toggle('is-active', state.voidPowerTime > 0);
    el.voidPower.disabled = state.voidPowerCooldown > 0;
    el.voidStatus.textContent = state.voidPowerTime > 0 ? `${state.voidPowerTime.toFixed(1)}s ACTIVE`
      : state.voidPowerCooldown > 0 ? `${Math.ceil(state.voidPowerCooldown)}s RECHARGE` : 'READY';
  }

  function activateVoidPower() {
    if (state.mode !== 'playing' || !state.wardenDefeated || state.voidPowerCooldown > 0) return false;
    state.voidPowerTime = BALANCE.voidPowerDuration;
    state.voidPowerCooldown = BALANCE.voidPowerCooldown;
    syncVoidUI();
    showToast('Void Power: +50% sword damage for 8 seconds!');
    Sound.forge();
    return true;
  }

  function useWardenPedestal() {
    if (level && level.id === 'stage20') return useMagmaPedestal();
    if (state.mode !== 'playing' || !level || level.id !== 'stage10' || !level.pedestal) return false;
    if (Math.hypot(player.x - level.pedestal.x, player.y - level.pedestal.y) > 2.5 * TS) {
      showToast('Walk closer to the pedestal.');
      return false;
    }
    if (state.wardenDefeated) { showToast('The Core of Darkness is already yours.'); return true; }
    if (warden) return false; // a click through the active boss still swings
    warden = makeWarden(level.pedestal.x, level.pedestal.y);
    syncWardenUI();
    showToast('The Warden of Darkness awakens!');
    burst(warden.x, warden.y, 20, ['#c08ff1', '#6c3c92', '#ead6ff'], 110, 0.8, 0.1);
    Sound.rockBreak();
    return true;
  }

  function damageWarden(boss, amount) {
    if (boss.dead || boss !== warden) return;
    boss.hp = Math.max(0, boss.hp - amount);
    boss.flash = 0.15;
    floaters.push({ x: boss.x, y: boss.y - boss.r - 20, text: String(amount),
      color: '#f1d5ff', life: 0.7, maxLife: 0.7, vy: -52 });
    if (boss.hp <= 0) {
      boss.dead = true;
      state.wardenDefeated = true; unlockAchievement('dep-dark'); countStageKill();
      state.voidPowerTime = state.voidPowerCooldown = 0;
      burst(boss.x, boss.y, 36, ['#be80ed', '#8c4bb9', '#f4d4ff'], 180, 1, 0.12);
      warden = null;
      syncWardenUI(); syncVoidUI();
      showToast('Core of Darkness obtained! Press X or tap VOID POWER.');
      Sound.forge();
      return;
    }
    const phase = wardenPhaseFor(boss.hp);
    if (phase > boss.phase) {
      boss.phase = phase;
      // In the later phases the Warden returns to the central pedestal and
      // remains there; any old attack is canceled before its new pattern.
      boss.x = level.pedestal.x; boss.y = level.pedestal.y;
      boss.originX = boss.x; boss.originY = boss.y;
      boss.action = 'idle'; boss.timer = 1.1; boss.attackIndex = 0;
      boss.travel = 0; boss.hit = false; boss.spikeCooldown = 0; boss.swordReturning = false;
      boss.swordX = boss.x; boss.swordY = boss.y;
      burst(boss.x, boss.y, 18, ['#b477ec', '#e5c0ff'], 120, 0.6, 0.08);
      showToast(`Warden · Phase ${phase}`);
    }
    syncWardenUI();
  }

  // Project a point onto a frozen attack direction. The player radius is
  // included so the visible rectangle and its actual hit area agree.
  function wardenRectHitsPlayer(boss, length, width) {
    const dx = player.x - boss.originX, dy = player.y - boss.originY;
    const c = Math.cos(boss.angle), s = Math.sin(boss.angle);
    const along = dx * c + dy * s, side = -dx * s + dy * c;
    return along >= -BALANCE.playerRadius && along <= length + BALANCE.playerRadius &&
      Math.abs(side) <= width / 2 + BALANCE.playerRadius;
  }

  function wardenHitPlayer(boss, damage, sourceX = boss.x, sourceY = boss.y) {
    if (boss.hit) return;
    // A blocked hit should not consume the attack: it may still connect once
    // invulnerability ends while a long-lasting hazard is under the player.
    if (state.invuln > 0) return;
    boss.hit = true;
    hurtPlayer(damage, Math.atan2(player.y - sourceY, player.x - sourceX));
  }

  function beginWardenAttack(boss, action, warning) {
    boss.action = action;
    boss.timer = warning;
    boss.originX = boss.x; boss.originY = boss.y;
    boss.angle = Math.atan2(player.y - boss.y, player.x - boss.x);
    boss.travel = 0; boss.hit = false; boss.spikeCooldown = 0;
  }

  function finishWardenAttack(boss) {
    boss.action = boss.phase === 1 ? 'approach' : 'idle';
    boss.timer = boss.phase === 1 ? 1.35 : 0.85;
    boss.hit = false; boss.travel = 0; boss.spikeCooldown = 0; boss.swordReturning = false;
  }

  function updateWarden(dt) {
    if (!warden || !level || level.id !== 'stage10') return;
    const boss = warden;
    boss.flash = Math.max(0, boss.flash - dt);
    if (boss.action === 'approach' || boss.action === 'idle') {
      if (boss.phase === 1 && boss.action === 'approach') {
        const dx = player.x - boss.x, dy = player.y - boss.y, dist = Math.hypot(dx, dy) || 1;
        if (dist > boss.r + BALANCE.playerRadius + 12) {
          const vx = dx / dist * BALANCE.wardenWalkSpeed * poisonSpeed(boss) * dt, vy = dy / dist * BALANCE.wardenWalkSpeed * poisonSpeed(boss) * dt;
          if (!collidesAt(boss.x + vx, boss.y, boss.r)) boss.x += vx;
          if (!collidesAt(boss.x, boss.y + vy, boss.r)) boss.y += vy;
        }
      }
      boss.timer = Math.max(0, boss.timer - dt);
      if (boss.timer > 0) return;
      if (boss.phase === 1) {
        const charge = boss.attackIndex++ % 2 === 0;
        beginWardenAttack(boss, charge ? 'chargeWarning' : 'slamWarning', charge ? 1.15 : 1.05);
      } else if (boss.phase === 2) {
        const spikes = boss.attackIndex++ % 2 === 0;
        beginWardenAttack(boss, spikes ? 'spikeWarning' : 'swordWarning', spikes ? 1.05 : 0.75);
      } else {
        const index = boss.attackIndex++ % 3;
        beginWardenAttack(boss, ['spikeWarning', 'swordWarning', 'beamWarning'][index], [0.55, 0.6, 1.2][index]);
      }
      return;
    }
    if (['chargeWarning', 'slamWarning', 'spikeWarning', 'swordWarning', 'beamWarning'].includes(boss.action)) {
      boss.timer = Math.max(0, boss.timer - dt);
      if (boss.timer > 0) return;
      if (boss.action === 'chargeWarning') { boss.action = 'charge'; boss.timer = 2; }
      else if (boss.action === 'slamWarning') {
        if (wardenRectHitsPlayer(boss, BALANCE.wardenSlamLength, BALANCE.wardenSlamWidth)) wardenHitPlayer(boss, BALANCE.wardenSlamDamage);
        boss.action = 'slamImpact'; boss.timer = 0.35;
        shake(1); Sound.rockBreak();
      } else if (boss.action === 'spikeWarning') {
        boss.action = 'spikes'; boss.timer = (boss.phase === 3 ? 0.3 : 0.65) + 2 + 1.2;
        Sound.rockBreak();
      } else if (boss.action === 'swordWarning') {
        boss.action = 'sword'; boss.swordX = boss.x; boss.swordY = boss.y;
        boss.travel = 0; boss.swordReturning = false; boss.timer = 8;
        Sound.throwDynamite();
      } else { boss.action = 'beam'; boss.timer = 1.15; Sound.oreBreak(); }
      return;
    }
    if (boss.action === 'charge') {
      const amount = Math.min(BALANCE.wardenChargeSpeed * poisonSpeed(boss) * dt, BALANCE.wardenChargeLength - boss.travel);
      const steps = Math.max(1, Math.ceil(amount / 4));
      for (let i = 0; i < steps; i++) {
        const nx = boss.x + Math.cos(boss.angle) * amount / steps;
        const ny = boss.y + Math.sin(boss.angle) * amount / steps;
        if (collidesAt(nx, ny, boss.r)) { finishWardenAttack(boss); break; }
        boss.x = nx; boss.y = ny; boss.travel += amount / steps;
        if (Math.hypot(player.x - boss.x, player.y - boss.y) <= boss.r + BALANCE.playerRadius) {
          wardenHitPlayer(boss, BALANCE.wardenChargeDamage);
          if (state.mode !== 'playing') return;
        }
      }
      if (boss.action === 'charge' && boss.travel >= BALANCE.wardenChargeLength - 1e-7) finishWardenAttack(boss);
      return;
    }
    if (boss.action === 'slamImpact') {
      boss.timer = Math.max(0, boss.timer - dt);
      if (boss.timer <= 0) finishWardenAttack(boss);
      return;
    }
    if (boss.action === 'spikes') {
      boss.timer = Math.max(0, boss.timer - dt);
      boss.spikeCooldown = Math.max(0, boss.spikeCooldown - dt);
      // Spikes remain dangerous while they rise, hold and sink. Each tick has
      // its own recovery window, rather than the other attacks' one-hit flag.
      if (boss.timer > 0 && boss.spikeCooldown <= 1e-9 && state.invuln <= 0 &&
          wardenRectHitsPlayer(boss, BALANCE.wardenSpikeLength, BALANCE.wardenSpikeWidth)) {
        boss.spikeCooldown = BALANCE.wardenSpikeTick;
        hurtPlayer(BALANCE.wardenSpikeDamage, Math.atan2(player.y - boss.originY, player.x - boss.originX),
          false, BALANCE.wardenSpikeTick);
        if (state.mode !== 'playing') return;
      }
      if (boss.timer <= 0) finishWardenAttack(boss);
      return;
    }
    if (boss.action === 'sword') {
      const speed = boss.phase === 3 ? BALANCE.wardenSwordSpeedPhase3 : BALANCE.wardenSwordSpeed;
      const steps = Math.max(1, Math.ceil(speed * dt / 4)), step = speed * dt / steps;
      boss.timer = Math.max(0, boss.timer - dt);
      for (let i = 0; i < steps; i++) {
        let dx = Math.cos(boss.angle), dy = Math.sin(boss.angle);
        if (boss.swordReturning) {
          const vx = boss.x - boss.swordX, vy = boss.y - boss.swordY, distance = Math.hypot(vx, vy);
          if (distance <= step + 2) { finishWardenAttack(boss); break; }
          dx = vx / distance; dy = vy / distance;
        }
        const nx = boss.swordX + dx * step, ny = boss.swordY + dy * step;
        if (!boss.swordReturning && collidesAt(nx, ny, 5)) { boss.swordReturning = true; continue; }
        boss.swordX = nx; boss.swordY = ny;
        if (!boss.swordReturning) {
          boss.travel += step;
          if (boss.travel >= BALANCE.wardenSwordRange) boss.swordReturning = true;
        }
        if (Math.hypot(player.x - boss.swordX, player.y - boss.swordY) <= BALANCE.playerRadius + 9) {
          wardenHitPlayer(boss, BALANCE.wardenSwordDamage, boss.swordX, boss.swordY);
          if (state.mode !== 'playing') return;
        }
      }
      if (boss.action === 'sword' && boss.timer <= 0) finishWardenAttack(boss);
      return;
    }
    if (boss.action === 'beam') {
      boss.timer = Math.max(0, boss.timer - dt);
      if (boss.timer > 0 && wardenRectHitsPlayer(boss, BALANCE.wardenBeamLength, BALANCE.wardenBeamWidth)) {
        wardenHitPlayer(boss, BALANCE.wardenBeamDamage, boss.originX, boss.originY);
        if (state.mode !== 'playing') return;
      }
      if (boss.timer <= 0) finishWardenAttack(boss);
    }
  }

  /* ------------------------------------------------ Warden of Magma (Stage 20) */

  // Every attack is drawn at random from its phase's set, with no fixed order.
  // Times are in seconds and distances in pixels.
  const MAGMA_HP = Math.round(BALANCE.wardenHp * 1.5);
  const MAGMA_ATTACKS = { 1: ['breath', 'slash'], 2: ['incinerate', 'slash'], 3: ['downfall', 'evolve'] };
  const MAGMA_ATTACK_NAMES = { breath: "DRAGON'S BREATH", slash: 'MAGMA SLASH', incinerate: 'INCINERATE',
    downfall: 'MAGMA DOWNFALL', evolve: 'SCORCHING EVOLUTION' };
  const MAGMA_TUNING = {
    breathWarn: 0.9, breathShots: 3, breathGap: 0.3, breathSpeed: 240, breathDamage: 15,
    incinerateWarn: 1.0, incinerateSpeed: 110, incinerateDamage: 50, incinerateRadius: 14,
    slashWarn: 1.0, slashTime: 0.35, slashArc: 1.2, slashDamage: { 1: 25, 2: 35 }, slashReach: { 1: 90, 2: 120 },
    followSpeed: { 1: 60, 2: 85, 3: 110 }, followStop: 75,
    downfallSpeed: 170, downfallTime: 10, blobInterval: 0.6, blobFall: 0.9, blobRadius: 20, blobDamage: 50,
    blobNearChance: 0.75, blobNearRadius: 110,
    poolRadius: 62, poolDps: 25, poolTime: [2, 3],
    evolveCharge: 2, evolveSpeed: 430, evolveLength: 400, evolveDamage: 50,
    arenaReach: 21,
    rematchCost: 10, // Magma from the pack to fight the Warden again
  };

  function makeMagmaWarden(x, y) {
    return { ...freshEnemyPoison(), kind: 'magmaWarden', x, y, r: BALANCE.wardenRadius, hp: MAGMA_HP,
      maxHp: MAGMA_HP, dead: false, flash: 0, phase: 1, action: 'idle', timer: 2, angle: 0,
      shotsLeft: 0, blobTimer: 0, dashAngle: 0, dashTravel: 0, hit: false, glow: 0,
      attackAngle: 0, targetX: x, targetY: y, attackName: '' };
  }

  function magmaPhaseFor(hp) {
    return hp <= MAGMA_HP / 3 ? 3 : hp <= MAGMA_HP * 2 / 3 ? 2 : 1;
  }

  function magmaWardenActive() {
    return !!magmaWarden && !magmaWarden.dead && !!level && level.id === 'stage20';
  }

  function clearMagmaFx() {
    magmaFx = { shots: [], pools: [], blobs: [] };
  }

  function useMagmaPedestal() {
    if (state.mode !== 'playing' || !level || level.id !== 'stage20' || !level.pedestal) return false;
    if (Math.hypot(player.x - level.pedestal.x, player.y - level.pedestal.y) > 2.5 * TS) {
      showToast('Walk closer to the pedestal.');
      return false;
    }
    if (magmaWarden) return false; // a click through the active boss still swings
    if (state.magmaWardenDefeated) {
      // A rematch: the Warden rises again for Magma from the pack. It drops no second Boss Key.
      const cost = MAGMA_TUNING.rematchCost, carried = countItem('magma');
      if (carried < cost) {
        showToast(`A rematch costs ${cost} Magma. You carry ${carried}.`);
        return true;
      }
      removeItem('magma', cost);
    }
    magmaWarden = makeMagmaWarden(level.pedestal.x, level.pedestal.y);
    clearMagmaFx();
    syncWardenUI();
    showToast(state.magmaWardenDefeated ? 'The Warden of Magma rises again!' : 'The Warden of Magma stirs!');
    burst(magmaWarden.x, magmaWarden.y, 20, ['#ffb070', '#ff5a1f', '#fff0c8'], 110, 0.8, 0.1);
    Sound.rockBreak();
    return true;
  }

  function damageMagmaWarden(boss, amount) {
    if (boss.dead || boss !== magmaWarden) return;
    if (boss.action === 'downfallMove' || boss.action === 'downfall') {
      // Magma Downfall: the Warden is untouchable until the attack ends.
      floaters.push({ x: boss.x, y: boss.y - boss.r - 20, text: 'Immune',
        color: '#ffe08a', life: 0.7, maxLife: 0.7, vy: -40 });
      return;
    }
    boss.hp = Math.max(0, boss.hp - amount);
    boss.flash = 0.15;
    floaters.push({ x: boss.x, y: boss.y - boss.r - 20, text: String(amount),
      color: '#ffd9a8', life: 0.7, maxLife: 0.7, vy: -52 });
    if (boss.hp <= 0) { defeatMagmaWarden(boss); return; }
    const phase = magmaPhaseFor(boss.hp);
    if (phase > boss.phase) enterMagmaPhase(boss, phase);
    syncWardenUI();
  }

  function enterMagmaPhase(boss, phase) {
    boss.phase = phase;
    boss.action = 'idle'; boss.timer = 1.2; boss.hit = false; boss.shotsLeft = 0; boss.glow = 0;
    burst(boss.x, boss.y, 18, ['#ffb070', '#ff6a2a'], 120, 0.6, 0.08);
    showToast(`Warden of Magma · Phase ${phase}`);
  }

  function defeatMagmaWarden(boss) {
    const rematch = state.magmaWardenDefeated;
    boss.dead = true;
    state.magmaWardenDefeated = true; unlockAchievement('ultimate-transformation'); countStageKill();
    magmaWarden = null;
    clearMagmaFx();
    burst(boss.x, boss.y, 40, ['#ffb070', '#ff5a1f', '#fff0c8'], 200, 1, 0.12);
    // Only the first victory places the Boss Key; a rematch drops nothing new.
    const spot = rematch ? null : spawnBossKey();
    syncWardenUI();
    showToast(spot ? "The Warden of Magma falls! A Boss Key has appeared on Warden's Approach." : 'The Warden of Magma falls!');
    Sound.forge();
  }

  // The Boss Key lies on the floor near the middle of Warden's Approach. It is
  // placed once, at the moment of victory.
  function spawnBossKey() {
    const lv = levels.stage19 || (levels.stage19 = buildStage19());
    const cx = Math.floor(lv.w / 2), cy = Math.floor(lv.h / 2);
    let spot = null;
    for (let r = 0; r < 30 && !spot; r++) {
      for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) {
        const tx = cx + dx, ty = cy + dy;
        if (tx < 2 || ty < 2 || tx > lv.w - 3 || ty > lv.h - 3) continue;
        if (lv.tiles[idx(lv, tx, ty)] === FLOOR) spot = { tx, ty };
      }
    }
    if (!spot) return null;
    const x = (spot.tx + 0.5) * TS, y = (spot.ty + 0.5) * TS;
    lv.pickups.push({ item: 'bossKey', count: 1, x, y, originX: x, originY: y, phase: 'ground', age: 0,
      delay: 0, rise: 30, source: 'other', alreadyCollected: false });
    return spot;
  }

  function startMagmaAttack(boss, kind) {
    const T = MAGMA_TUNING, dx = player.x - boss.x, dy = player.y - boss.y;
    boss.attackName = MAGMA_ATTACK_NAMES[kind];
    if (kind === 'breath') { boss.action = 'breathWarn'; boss.timer = T.breathWarn; }
    else if (kind === 'slash') { boss.action = 'slashWarn'; boss.timer = T.slashWarn; boss.attackAngle = Math.atan2(dy, dx); }
    else if (kind === 'incinerate') { boss.action = 'incinerateWarn'; boss.timer = T.incinerateWarn; boss.targetX = player.x; boss.targetY = player.y; }
    else if (kind === 'downfall') { boss.action = 'downfallMove'; boss.timer = 0; }
    else { boss.action = 'evolveCharge'; boss.timer = T.evolveCharge; boss.glow = 1; boss.attackAngle = Math.atan2(dy, dx); }
  }

  function fireMagmaShot(boss, speed, damage, radius, tx = player.x, ty = player.y) {
    const dx = tx - boss.x, dy = ty - boss.y, dist = Math.hypot(dx, dy) || 1;
    magmaFx.shots.push({ x: boss.x, y: boss.y, vx: dx / dist * speed, vy: dy / dist * speed,
      damage, r: radius, life: 4 });
    Sound.throwDynamite();
  }

  // The swing is judged once, at release, against the way the boss faced.
  function magmaSlash(boss) {
    const T = MAGMA_TUNING, reach = T.slashReach[boss.phase] + BALANCE.playerRadius;
    const dx = player.x - boss.x, dy = player.y - boss.y, dist = Math.hypot(dx, dy);
    let diff = Math.abs(Math.atan2(dy, dx) - boss.attackAngle);
    if (diff > Math.PI) diff = TAU - diff;
    if (dist <= reach && diff <= T.slashArc) hurtPlayer(T.slashDamage[boss.phase], Math.atan2(dy, dx));
    shake(1); Sound.rockBreak();
  }

  function spawnMagmaBlob() {
    const T = MAGMA_TUNING;
    let x, y;
    if (rand(0, 1) < T.blobNearChance) {
      // Most blobs fall around the player, so the pools land where they must move.
      const a = rand(0, TAU), d = Math.sqrt(rand(0, 1)) * T.blobNearRadius;
      x = player.x + Math.cos(a) * d; y = player.y + Math.sin(a) * d;
    } else {
      const cx = level.pedestal.x, cy = level.pedestal.y;
      const a = rand(0, TAU), d = Math.sqrt(rand(0, 1)) * T.arenaReach * TS;
      x = cx + Math.cos(a) * d; y = cy + Math.sin(a) * d;
    }
    if (collidesAt(x, y, 6)) return;
    magmaFx.blobs.push({ x, y, t: T.blobFall, landed: false });
  }

  function updateMagmaFx(dt) {
    const T = MAGMA_TUNING, fx = magmaFx;
    for (const b of fx.blobs) {
      b.t -= dt;
      if (b.t > 0) continue;
      b.landed = true;
      if (Math.hypot(player.x - b.x, player.y - b.y) <= T.blobRadius + BALANCE.playerRadius) {
        hurtPlayer(T.blobDamage, Math.atan2(player.y - b.y, player.x - b.x));
      }
      fx.pools.push({ x: b.x, y: b.y, time: rand(T.poolTime[0], T.poolTime[1]) });
      burst(b.x, b.y, 10, ['#ff7a2a', '#ffd08a'], 90, 0.5, 0.06);
    }
    fx.blobs = fx.blobs.filter((b) => !b.landed);
    for (const p of fx.pools) {
      p.time -= dt;
      if (state.mode === 'playing' && Math.hypot(player.x - p.x, player.y - p.y) <= T.poolRadius) {
        state.hp = Math.max(0, state.hp - T.poolDps * dt);
        if (state.hp <= 0) { achDeathCause = 'magmaPuddle'; die(); achDeathCause = null; }
      }
    }
    fx.pools = fx.pools.filter((p) => p.time > 0);
    for (const s of fx.shots) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      if (s.life <= 0 || collidesAt(s.x, s.y, s.r * 0.5)) { s.life = 0; continue; }
      if (Math.hypot(player.x - s.x, player.y - s.y) <= s.r + BALANCE.playerRadius) {
        hurtPlayer(s.damage, Math.atan2(s.vy, s.vx));
        s.life = 0;
      }
    }
    fx.shots = fx.shots.filter((s) => s.life > 0);
  }

  // Between attacks the Warden drifts after the player and stops at a set distance.
  function followPlayer(boss, dt) {
    const T = MAGMA_TUNING, dx = player.x - boss.x, dy = player.y - boss.y, dist = Math.hypot(dx, dy) || 1;
    boss.angle = Math.atan2(dy, dx);
    if (dist <= T.followStop) return;
    const step = Math.min(T.followSpeed[boss.phase] * dt, dist - T.followStop);
    const nx = boss.x + dx / dist * step, ny = boss.y + dy / dist * step;
    if (collidesAt(nx, ny, boss.r)) return;
    if (Math.hypot(nx - level.pedestal.x, ny - level.pedestal.y) > T.arenaReach * TS) return;
    boss.x = nx; boss.y = ny;
  }

  function updateMagmaWarden(dt) {
    if (!level || level.id !== 'stage20' || state.mode !== 'playing') return;
    updateMagmaFx(dt);
    const boss = magmaWarden;
    if (!boss || boss.dead) return;
    const T = MAGMA_TUNING;
    boss.flash = Math.max(0, boss.flash - dt);
    const dx = player.x - boss.x, dy = player.y - boss.y;
    if (boss.action === 'idle' || boss.action === 'recover') {
      followPlayer(boss, dt);
      boss.timer -= dt;
      if (boss.timer > 0) return;
      const list = MAGMA_ATTACKS[boss.phase];
      startMagmaAttack(boss, list[randInt(0, list.length - 1)]);
      return;
    }
    if (boss.action === 'breathWarn' || boss.action === 'slashWarn' || boss.action === 'incinerateWarn' || boss.action === 'evolveCharge') {
      // Breath and incinerate track the player; slash and evolve keep the direction set at the start.
      if (boss.action === 'breathWarn') boss.angle = Math.atan2(dy, dx);
      boss.timer -= dt;
      if (boss.timer > 0) return;
      if (boss.action === 'breathWarn') { boss.action = 'breath'; boss.shotsLeft = T.breathShots; boss.timer = 0; }
      else if (boss.action === 'incinerateWarn') { fireMagmaShot(boss, T.incinerateSpeed, T.incinerateDamage, T.incinerateRadius, boss.targetX, boss.targetY); boss.action = 'recover'; boss.timer = 1.4; }
      else if (boss.action === 'slashWarn') { magmaSlash(boss); boss.action = 'slash'; boss.timer = T.slashTime; }
      else { boss.action = 'evolveDash'; boss.dashAngle = boss.attackAngle; boss.dashTravel = 0; boss.hit = false; }
      return;
    }
    if (boss.action === 'breath') {
      boss.timer -= dt;
      if (boss.timer > 0) return;
      if (boss.shotsLeft > 0) {
        boss.shotsLeft -= 1;
        fireMagmaShot(boss, T.breathSpeed, T.breathDamage, 10);
        boss.timer += T.breathGap;
      } else { boss.action = 'recover'; boss.timer = 1.4; }
      return;
    }
    if (boss.action === 'slash') {
      boss.timer -= dt;
      if (boss.timer <= 0) { boss.action = 'recover'; boss.timer = 1.0; }
      return;
    }
    if (boss.action === 'downfallMove') {
      const cx = level.pedestal.x, cy = level.pedestal.y;
      const dist = Math.hypot(cx - boss.x, cy - boss.y), step = T.downfallSpeed * dt;
      if (dist <= step) { boss.x = cx; boss.y = cy; boss.action = 'downfall'; boss.timer = T.downfallTime; boss.blobTimer = 0; }
      else { boss.x += (cx - boss.x) / dist * step; boss.y += (cy - boss.y) / dist * step; }
      return;
    }
    if (boss.action === 'downfall') {
      boss.timer -= dt; boss.blobTimer -= dt;
      if (boss.blobTimer <= 0) { boss.blobTimer += T.blobInterval; spawnMagmaBlob(); }
      if (boss.timer <= 0) { boss.action = 'recover'; boss.timer = 1.5; }
      return;
    }
    if (boss.action === 'evolveDash') {
      const step = T.evolveSpeed * dt;
      const nx = boss.x + Math.cos(boss.dashAngle) * step, ny = boss.y + Math.sin(boss.dashAngle) * step;
      if (collidesAt(nx, ny, boss.r) || boss.dashTravel >= T.evolveLength) {
        boss.action = 'recover'; boss.timer = 1.5; boss.glow = 0; return;
      }
      boss.x = nx; boss.y = ny; boss.dashTravel += step;
      if (!boss.hit && Math.hypot(player.x - boss.x, player.y - boss.y) <= boss.r + BALANCE.playerRadius) {
        boss.hit = true;
        hurtPlayer(T.evolveDamage, Math.atan2(player.y - boss.y, player.x - boss.x));
      }
    }
  }

  // Volcanic-rock arena: one round floor, the pedestal at its heart, the way
  // back up at the south, and a Vulcanite door on the rim at the upper right.
  /* ------------------------------------------------------- Warden's Treasury (Stage 21) */

  // Every ore type except Magma and Mercury, and no Axolotls (they are not ore).
  // Each type gets a three-by-three chunk, set in a square room with no enemies.
  const TREASURE_ORES = [STONE, COAL, COPPER, IRON, GOLD, SILVER, STALAGMITE, BAUXITE, COBALT, QUARTZ,
    IRIDIUM, TITANIUM, RUBY, SAPPHIRE, DARKSTONE, BLACK_AMETHYST, AMETHYST, MOSSY_STONE, DIAMOND,
    BASALT, OBSIDIAN, BONE, NICKEL, VULCANITE];

  function buildStage21() {
    const lv = makeLevel('stage21', "Warden's Treasury", 41, 41, false);
    for (let ty = 1; ty < lv.h - 1; ty++) for (let tx = 1; tx < lv.w - 1; tx++) lv.tiles[idx(lv, tx, ty)] = FLOOR;
    lv.stairsUp = { tx: 20, ty: 39 }; lv.upTarget = 'stage20';
    lv.tiles[idx(lv, 20, 39)] = STAIRS_UP;
    lv.spawn = { x: 20.5 * TS, y: 37.5 * TS };
    TREASURE_ORES.forEach((ore, k) => {
      const x0 = 3 + (k % 5) * 7, y0 = 3 + Math.floor(k / 5) * 7;
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
        const tx = x0 + dx, ty = y0 + dy;
        if (ore === STALAGMITE) lv.stalagmites.add(`${tx},${ty}`);
        else lv.tiles[idx(lv, tx, ty)] = ore;
      }
    });
    return captureOriginalTiles(lv);
  }

  function buildStage20() {
    const lv = makeLevel('stage20', 'The Center', 59, 59, false);
    const center = 29;
    for (let ty = 1; ty < lv.h - 1; ty++) for (let tx = 1; tx < lv.w - 1; tx++) {
      if (Math.hypot(tx - center, ty - center) <= 24.3) lv.tiles[idx(lv, tx, ty)] = FLOOR;
    }
    const doorArc = (tx, ty) => {
      const a = Math.atan2(center - ty, tx - center);
      return a >= 0.7 && a <= 0.85;
    };
    // The outer rim behind the door is solid rock, so the door is the only way out.
    for (let ty = 1; ty < lv.h - 1; ty++) for (let tx = 1; tx < lv.w - 1; tx++) {
      const d = Math.hypot(tx - center, ty - center);
      if (d >= 23 && d <= 24.3 && doorArc(tx, ty)) lv.tiles[idx(lv, tx, ty)] = WALL;
    }
    lv.vaultDoor = [];
    for (let ty = 1; ty < lv.h - 1; ty++) for (let tx = 1; tx < lv.w - 1; tx++) {
      const d = Math.hypot(tx - center, ty - center);
      if (d >= 22 && d < 23 && doorArc(tx, ty)) lv.vaultDoor.push({ tx, ty });
    }
    for (const d of lv.vaultDoor) lv.tiles[idx(lv, d.tx, d.ty)] = VAULT_DOOR;
    lv.vaultKey = 'bossKey';
    lv.downTarget = 'stage21';
    lv.stairsUp = { tx: center, ty: 51 }; lv.upTarget = 'stage19';
    lv.tiles[idx(lv, center, 51)] = STAIRS_UP;
    lv.spawn = { x: (center + 0.5) * TS, y: 49.5 * TS };
    lv.pedestal = { x: (center + 0.5) * TS, y: (center + 0.5) * TS };
    return captureOriginalTiles(lv);
  }

  function drawMagmaWarden(ox, oy) {
    if (!magmaWarden || magmaWarden.dead || !level || level.id !== 'stage20') return;
    const boss = magmaWarden, x = boss.x + ox, y = boss.y + oy;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.58)'; ctx.beginPath(); ctx.ellipse(0, 22, 36, 12, 0, 0, TAU); ctx.fill();
    ctx.shadowColor = boss.glow > 0 || boss.phase === 3 ? '#ff7a2a' : '#c4481e';
    ctx.shadowBlur = boss.glow > 0 ? 26 : 16;
    ctx.fillStyle = boss.flash > 0 ? '#ffe2c4' : '#2e1208';
    ctx.beginPath(); ctx.moveTo(-22, -22); ctx.lineTo(-36, 24); ctx.lineTo(36, 24); ctx.lineTo(22, -22); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = boss.flash > 0 ? '#fff0dc' : '#6a2c12';
    ctx.beginPath(); ctx.moveTo(-18, -26); ctx.lineTo(0, -40); ctx.lineTo(18, -26); ctx.lineTo(14, 6);
    ctx.lineTo(0, 14); ctx.lineTo(-14, 6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3a170b'; ctx.beginPath(); ctx.arc(0, -42, 15, 0, TAU); ctx.fill();
    ctx.fillStyle = '#4a1d0c'; ctx.beginPath(); ctx.moveTo(-15, -50); ctx.lineTo(-24, -68); ctx.lineTo(-9, -56);
    ctx.lineTo(0, -66); ctx.lineTo(9, -56); ctx.lineTo(24, -68); ctx.lineTo(15, -50); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffb35a'; ctx.shadowColor = '#ff8a2a'; ctx.shadowBlur = 10;
    ctx.fillRect(-10, -45, 7, 3); ctx.fillRect(3, -45, 7, 3); ctx.shadowBlur = 0;
    // The magma staff, with its orb glowing at the top.
    ctx.save(); ctx.translate(30, -4); ctx.rotate(-0.25);
    ctx.fillStyle = '#4a2a1a'; ctx.fillRect(-3, -50, 6, 74);
    ctx.shadowColor = '#ff6a1a'; ctx.shadowBlur = 18; ctx.fillStyle = '#ff8c3a';
    ctx.beginPath(); ctx.arc(0, -58, 10, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  // Each attack has its own shape, so the player can tell what is coming.
  function drawMagmaTelegraph(boss, ox, oy) {
    const T = MAGMA_TUNING, x = boss.x + ox, y = boss.y + oy, a = boss.action;
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 14);
    ctx.save();
    if (a === 'breathWarn') {
      ctx.strokeStyle = pulse > 0.5 ? 'rgba(255, 150, 60, 0.95)' : 'rgba(255, 110, 40, 0.55)';
      ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(boss.angle) * 170, y + Math.sin(boss.angle) * 170); ctx.stroke();
      ctx.setLineDash([]);
    } else if (a === 'slashWarn' || a === 'slash') {
      const reach = T.slashReach[boss.phase] + BALANCE.playerRadius;
      const armed = a === 'slashWarn';
      const from = boss.attackAngle - T.slashArc, to = boss.attackAngle + T.slashArc;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, reach, from, to); ctx.closePath();
      ctx.fillStyle = armed ? `rgba(255, 40, 40, ${(0.2 + 0.14 * pulse).toFixed(3)})` : 'rgba(255, 220, 190, 0.3)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 60, 60, 0.9)'; ctx.lineWidth = 2; ctx.stroke();
      if (!armed) {
        // The blade sweeps across the wedge as it lands.
        const edge = from + (to - from) * clamp(1 - boss.timer / T.slashTime, 0, 1);
        ctx.strokeStyle = 'rgba(255, 245, 225, 0.95)'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(x, y, reach, edge - 0.3, edge); ctx.stroke();
      }
    } else if (a === 'incinerateWarn') {
      const tx = boss.targetX + ox, ty = boss.targetY + oy;
      ctx.strokeStyle = 'rgba(200, 120, 255, 0.85)'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = pulse > 0.5 ? 'rgba(220, 150, 255, 1)' : 'rgba(170, 90, 230, 0.7)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(tx, ty, T.incinerateRadius + 14, 0, TAU); ctx.stroke();
    } else if (a === 'downfallMove' || a === 'downfall') {
      const cx = level.pedestal.x + ox, cy = level.pedestal.y + oy;
      ctx.strokeStyle = 'rgba(255, 220, 90, 0.8)'; ctx.lineWidth = 3; ctx.setLineDash([14, 10]);
      ctx.beginPath(); ctx.arc(cx, cy, 90, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    } else if (a === 'evolveCharge') {
      const k = clamp(1 - boss.timer / T.evolveCharge, 0, 1);
      ctx.strokeStyle = 'rgba(255, 60, 40, 0.9)'; ctx.lineWidth = 3; ctx.setLineDash([12, 8]);
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(boss.attackAngle) * T.evolveLength, y + Math.sin(boss.attackAngle) * T.evolveLength);
      ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255, 150, 60, 0.9)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y, boss.r + 10 + k * 26, 0, TAU); ctx.stroke();
    }
    if (boss.attackName && a !== 'idle' && a !== 'recover') {
      ctx.textAlign = 'center'; ctx.font = '800 13px ui-rounded, system-ui, sans-serif';
      ctx.fillStyle = '#ffe3c2'; ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
      ctx.fillText(boss.attackName, x, y - 80);
      if (a === 'downfallMove' || a === 'downfall') {
        ctx.font = '800 11px ui-rounded, system-ui, sans-serif'; ctx.fillStyle = '#ffe08a';
        ctx.fillText('INVULNERABLE', x, y - 64);
      }
    }
    ctx.restore();
  }

  function drawMagmaFx(ox, oy) {
    if (!level || level.id !== 'stage20') return;
    const boss = magmaWarden, T = MAGMA_TUNING;
    ctx.save();
    if (boss && !boss.dead) drawMagmaTelegraph(boss, ox, oy);
    for (const p of magmaFx.pools) {
      ctx.fillStyle = `rgba(255, 90, 30, ${(0.45 + 0.15 * Math.sin(state.time * 8 + p.x)).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(p.x + ox, p.y + oy, T.poolRadius, T.poolRadius * 0.7, 0, 0, TAU); ctx.fill();
    }
    for (const b of magmaFx.blobs) {
      const k = clamp(1 - b.t / T.blobFall, 0, 1), size = 6 + 14 * k;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath(); ctx.ellipse(b.x + ox, b.y + oy, size, size * 0.6, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff7a2a'; ctx.shadowColor = '#ff5a1a'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(b.x + ox, b.y + oy - (1 - k) * 160, 9, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
    }
    for (const s of magmaFx.shots) {
      ctx.fillStyle = '#ff8c3a'; ctx.shadowColor = '#ff5a1a'; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(s.x + ox, s.y + oy, s.r, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }

  /* ------------------------------------------ Scorching Evolution (Magma Beast) */

  // The Transformation Meter starts full when the Beast is called. It drains while the
  // Beast lasts, and hits refill it. When it empties, the Beast fades.
  function transformActive() {
    return state.transformTime > 0;
  }

  // Magma Fists hit for twice the stored sword's damage plus ten.
  function magmaFistDamage() {
    const base = transformSword ? TOOL_MATERIALS[ITEMS[transformSword.item].material].damage : BALANCE.swordDamage;
    return 2 * (base + 10);
  }

  function addTransformCharge(amount) {
    if (!state.magmaWardenDefeated) return;
    state.transformMeter = Math.min(BALANCE.transformMax, state.transformMeter + amount);
    syncTransformUI();
  }

  function syncTransformUI() {
    const shown = !!state.magmaWardenDefeated && !!level && state.mode !== 'menu';
    el.transformHud.classList.toggle('is-hidden', !shown);
    if (!shown) return;
    const pct = clamp(state.transformMeter / BALANCE.transformMax, 0, 1);
    el.transformFill.style.width = `${pct * 100}%`;
    el.transformStatus.textContent = transformActive() ? `BEAST · ${Math.floor(state.transformMeter)}%`
      : state.transformMeter >= BALANCE.transformMax ? 'READY · press C'
        : `${Math.floor(state.transformMeter)}%`;
  }

  function activateScorchingEvolution() {
    if (state.mode !== 'playing' || !state.magmaWardenDefeated || transformActive()) return false;
    if (state.transformMeter < BALANCE.transformMax) {
      showToast('The Transformation Meter is not full yet.');
      return false;
    }
    transformSword = equipment.sword;
    equipment.sword = null;
    selectTool('sword'); // the fists take the weapon slot, so the pickaxe is put away
    state.transformTime = 1;
    // No poison carries over into the Beast.
    state.poisonTime = 0; state.poisonDistance = 0; syncPoisonUI();
    syncBag(); syncTransformUI();
    showToast('Scorching Evolution! Your meter drains as the Beast fights.');
    Sound.forge();
    return true;
  }

  // Ends the Beast and gives the sword back. Saving and dying call this too,
  // so the sword is never lost from the save or the equipment slot.
  function endScorchingEvolution() {
    // The meter may already be empty when this runs, so test what is still held.
    if (!transformSword && !transformActive()) return;
    state.transformTime = 0;
    beastDash = null;
    if (transformSword && !equipment.sword) equipment.sword = transformSword;
    transformSword = null;
    syncBag(); syncTransformUI();
  }

  function updateScorchingEvolution(dt) {
    if (transformActive() && state.mode === 'playing') {
      state.transformMeter = Math.max(0, state.transformMeter - BALANCE.transformDrain * dt);
      if (state.transformMeter <= 0) {
        endScorchingEvolution();
        showToast('The Beast fades. Your sword is back in hand.');
      }
    }
    syncTransformUI();
  }

  // Enemies the Beast can reach, whatever kind they are.
  function beastTargets() {
    if (!level) return [];
    return [...slimes, ...moles, ...spiders, ...scorpions, ...golems, ...(level.prospectors || []),
      ...ghosts, ...graveDiggers, ...infectedSkeletons, ...(warden ? [warden] : []),
      ...(magmaWarden ? [magmaWarden] : []), ...(level.serpents || [])];
  }

  // Routes damage to the right enemy routine. Serpents, bosses and every ordinary enemy are covered.
  function dealDamage(s, amount, ang, byPlayer = true) {
    if (s.kind === 'mole') damageMole(s, amount, ang);
    else if (s.kind === 'spider' || s.kind === 'crabock') damageSpider(s, amount, ang);
    else if (s.kind === 'scorpion') damageScorpion(s, amount, ang);
    else if (s.kind === 'golem') damageGolem(s, amount, ang);
    else if (s.kind === 'prospector') damageProspector(s, amount, ang);
    else if (s.kind === 'ghost') damageGhost(s, amount, ang);
    else if (s.kind === 'graveDigger') damageGraveDigger(s, amount, ang, byPlayer);
    else if (s.kind === 'infectedSkeleton' || s.kind === 'skeleton') damageInfectedSkeleton(s, amount, ang);
    else if (s.kind === 'warden') damageWarden(s, amount);
    else if (s.kind === 'magmaWarden') damageMagmaWarden(s, amount);
    else if (s.kind === 'serpent') damageSerpent(s, amount);
    else damageSlime(s, amount, ang);
  }

  // Each fist attack alternates: left hook, right hook, then a slam that hits everything close by.
  const FIST_ATTACKS = ['hookLeft', 'hookRight', 'slam'];

  function magmaFistSwing() {
    const kind = FIST_ATTACKS[state.fistCombo % FIST_ATTACKS.length];
    state.fistCombo = (state.fistCombo + 1) % FIST_ATTACKS.length;
    state.fistKind = kind;
    state.fistTotal = kind === 'slam' ? BALANCE.fistSlamCooldown : BALANCE.fistHookCooldown;
    state.cooldown = state.fistTotal;
    state.swingDir = aimAngle();
    state.swingDouble = false;
    Sound.swing();
    return fistStrike(kind);
  }

  // Hooks reach what is in front, as the sword does. The slam reaches everything close around the player.
  function fistStrike(kind) {
    const aim = state.swingDir;
    let hit = false;
    for (const s of beastTargets()) {
      if (s.dead) continue;
      const dx = s.x - player.x, dy = s.y - player.y, dist = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
      if (kind === 'slam') {
        if (dist > BALANCE.fistSlamRadius + s.r) continue;
      } else {
        if (dist > BALANCE.swordRange + s.r) continue;
        let diff = Math.abs(ang - aim);
        if (diff > Math.PI) diff = TAU - diff;
        if (diff > BALANCE.swordArc && dist > 6) continue;
      }
      hit = true;
      rollIgnite(s);
      addTransformCharge(BALANCE.transformHitGain);
      dealDamage(s, magmaFistDamage(), ang);
    }
    if (hit) Sound.swordHit();
    return hit;
  }

  // Magma Dash (right click): a rush forward. Each enemy it touches loses half its current
  // health. Bosses take a flat amount instead. The dash costs part of the meter.
  let beastDash = null;

  function magmaDash() {
    if (state.mode !== 'playing' || !transformActive() || state.dashCooldown > 0) return false;
    if (state.transformMeter < BALANCE.dashMeterCost) { showToast('Not enough Beast meter to dash.'); return false; }
    state.dashCooldown = BALANCE.dashCooldown;
    state.transformMeter = Math.max(0, state.transformMeter - BALANCE.dashMeterCost);
    beastDash = { angle: aimAngle(), travel: 0, hit: new Set() };
    Sound.swing();
    burst(player.x, player.y, 12, ['#ff9a4d', '#ffd08a'], 140, 0.4, 0.08);
    syncTransformUI();
    return true;
  }

  function dashDamageFor(enemy) {
    if (enemy.kind === 'warden' || enemy.kind === 'magmaWarden') return BALANCE.bossDashDamage;
    const hp = enemy.hp !== undefined ? enemy.hp : (enemy.maxHp || 10);
    return Math.max(1, hp / 2);
  }

  function updateBeastDash(dt) {
    state.dashCooldown = Math.max(0, state.dashCooldown - dt);
    if (!beastDash || state.mode !== 'playing') return;
    const step = BALANCE.dashSpeed * dt;
    const nx = player.x + Math.cos(beastDash.angle) * step, ny = player.y + Math.sin(beastDash.angle) * step;
    if (collidesInLevel(level, nx, ny, BALANCE.playerRadius) || beastDash.travel >= BALANCE.dashDistance) {
      beastDash = null;
      return;
    }
    player.x = nx; player.y = ny; beastDash.travel += step;
    for (const s of beastTargets()) {
      if (s.dead || beastDash.hit.has(s)) continue;
      if (Math.hypot(s.x - player.x, s.y - player.y) > (s.r || 0) + BALANCE.dashHitRadius) continue;
      beastDash.hit.add(s);
      rollIgnite(s);
      dealDamage(s, dashDamageFor(s), beastDash.angle, false);
    }
  }

  function damageSerpent(serpent, amount) {
    if (serpent.dead) return;
    serpent.hp = (serpent.hp === undefined ? BALANCE.serpentHp : serpent.hp) - amount;
    serpent.flash = 0.16;
    floaters.push({ x: serpent.x, y: serpent.y - TS, text: String(amount),
      color: '#ffd9a8', life: 0.7, maxLife: 0.7, vy: -52 });
    if (serpent.hp > 0) return;
    serpent.dead = true; unlockAchievement('down-with-the-beast'); countStageKill();
    level.serpents = level.serpents.filter((s) => s !== serpent);
    burst(serpent.x, serpent.y, 18, ['#ff7a2a', '#ffd08a'], 140, 0.6, 0.1);
    Sound.rockBreak();
  }

  // Magma Serpents per Volcanic Central stage. On entry a stage short of its count gets new
  // serpents at random open tiles, so a killed serpent returns the next time you enter the stage.
  const SERPENT_TARGETS = { stage18: 2, stage19: 5 };
  const SERPENT_KEEP_AWAY = 6; // tiles from the entrance, the exits and the arrival point

  function randomSerpentSpot(lv) {
    const anchors = [lv.spawn && { tx: lv.spawn.x / TS, ty: lv.spawn.y / TS }, lv.stairsUp, lv.stairsDown].filter(Boolean);
    for (let attempt = 0; attempt < 600; attempt++) {
      const tx = randInt(2, lv.w - 3), ty = randInt(2, lv.h - 3);
      if (isSolidInLevel(lv, tx, ty)) continue;
      if (anchors.some((a) => Math.hypot(tx - a.tx, ty - a.ty) < SERPENT_KEEP_AWAY)) continue;
      const s = makeSerpent((tx + 0.5) * TS, (ty + 0.5) * TS, rand(0, TAU));
      const inside = [s, ...s.trail].every((p) => p.x >= 2 * TS && p.y >= 2 * TS &&
        p.x <= (lv.w - 2) * TS && p.y <= (lv.h - 2) * TS);
      if (!inside) continue;
      if ((lv.serpents || []).some((o) => Math.hypot(o.x - s.x, o.y - s.y) < 4 * TS)) continue;
      pickSerpentTarget(s, lv);
      return s;
    }
    return null;
  }

  function topUpSerpents(lv) {
    const target = SERPENT_TARGETS[lv.id];
    if (!target) return;
    if (!lv.serpents) lv.serpents = [];
    while (lv.serpents.length < target) {
      const s = randomSerpentSpot(lv);
      if (!s) break;
      lv.serpents.push(s);
    }
  }

  function isFireEnemy(enemy) {
    return (enemy.kind === 'golem' && !!enemy.magma) || enemy.kind === 'scorpion' ||
      (enemy.kind === 'prospector' && !!enemy.charred) || enemy.kind === 'serpent';
  }

  function rollIgnite(enemy) {
    if (enemy.dead || rand(0, 1) >= BALANCE.igniteChance) return;
    igniteEnemy(enemy, rand(BALANCE.igniteMin, BALANCE.igniteMax));
  }

  function igniteEnemy(enemy, seconds) {
    if (enemy.dead) return;
    const ig = enemy.ignite || { time: 0, progress: 0 };
    ig.time = Math.max(ig.time, seconds);
    enemy.ignite = ig;
    // A Magma Golem that is deactivated wakes when it is set alight.
    if (enemy.kind === 'golem' && enemy.magma && enemy.disabled > 0) {
      enemy.disabled = 0; enemy.moved = 0; enemy.knockX = enemy.knockY = 0;
      floaters.push({ x: enemy.x, y: enemy.y - enemy.r - 16, text: 'Reactivated!',
        color: '#ffd08a', life: 1, maxLife: 1, vy: -28 });
    }
    floaters.push({ x: enemy.x, y: enemy.y - enemy.r - 12, text: 'Ignited!',
      color: '#ff9a4d', life: 0.8, maxLife: 0.8, vy: -30 });
  }

  // Burning ticks are the same damage routine as the fists, without a direction or a poison.
  function damageOverTime(enemy, damage) {
    dealDamage(enemy, damage, 0, false);
  }

  // Ignition burns for ten percent of maximum health per second, in whole-second ticks.
  function updateIgnitions(dt) {
    if (state.mode !== 'playing' || !level) return;
    const enemies = [...slimes, ...moles, ...spiders, ...scorpions, ...golems, ...level.prospectors,
      ...ghosts, ...graveDiggers, ...infectedSkeletons, ...(warden ? [warden] : []),
      ...(magmaWarden ? [magmaWarden] : []), ...(level.serpents || [])];
    for (const enemy of enemies) {
      const ig = enemy.ignite;
      if (!ig) continue;
      if (enemy.dead) { enemy.ignite = null; continue; }
      const remaining = ig.time, elapsed = Math.max(0, Math.min(dt, remaining));
      ig.time = remaining - dt;
      if (!isFireEnemy(enemy) && enemy.maxHp) {
        ig.progress += elapsed;
        while (ig.progress >= 1 - 1e-9 && !enemy.dead) {
          ig.progress = Math.max(0, ig.progress - 1);
          damageOverTime(enemy, enemy.maxHp * BALANCE.igniteFraction);
        }
      }
      if (ig.time <= 1e-9) {
        enemy.ignite = null;
        // A Magma Golem that reached its step limit while burning stays active
        // until the fire is out, and deactivates only then.
        if (enemy.igniteHold && !enemy.dead) {
          enemy.igniteHold = false;
          enemy.disabled = BALANCE.golemDisabledTime; enemy.moved = 0;
          enemy.knockX = enemy.knockY = 0;
          floaters.push({ x: enemy.x, y: enemy.y - enemy.r - 16, text: 'Disabled!',
            color: '#d9ecf2', life: 1, maxLife: 1, vy: -28 });
        }
      }
    }
  }

  function drawBeastAura(ox, oy) {
    if (!transformActive() || !player) return;
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 9);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 120, 40, ${(0.45 + 0.35 * pulse).toFixed(3)})`;
    ctx.lineWidth = 3; ctx.shadowColor = '#ff6a1a'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(player.x + ox, player.y + oy, 20 + 4 * pulse, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  // The Beast is drawn larger than the miner: a molten body with horns, glowing eyes and two fists.
  function drawMagmaBeastBody(x, y) {
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 6);
    const fx = player.faceX, fy = player.faceY;
    ctx.save();
    ctx.translate(x, y + Math.sin(player.walk) * 2);
    ctx.scale(1.9, 1.9);
    ctx.fillStyle = '#3a1409';
    ctx.fillRect(-7, 8, 6, 9); ctx.fillRect(1, 8, 6, 9);
    ctx.shadowColor = '#ff6a1a'; ctx.shadowBlur = 14 + 6 * pulse;
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 16);
    g.addColorStop(0, '#ffb35a'); g.addColorStop(0.5, '#8a2a12'); g.addColorStop(1, '#3a1208');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, 0, 13, 15, 0, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = `rgba(255, 170, 70, ${(0.6 + 0.3 * pulse).toFixed(3)})`; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-6, -6); ctx.lineTo(-2, 0); ctx.lineTo(-7, 6);
    ctx.moveTo(5, -8); ctx.lineTo(2, -2); ctx.lineTo(7, 4);
    ctx.stroke();
    ctx.fillStyle = '#2a0e06';
    ctx.beginPath(); ctx.moveTo(-8, -10); ctx.lineTo(-14, -22); ctx.lineTo(-4, -13); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(8, -10); ctx.lineTo(14, -22); ctx.lineTo(4, -13); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffe08a'; ctx.shadowColor = '#ffb020'; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(-4 + fx * 2, -6 + fy * 2, 2.2, 0, TAU); ctx.arc(4 + fx * 2, -6 + fy * 2, 2.2, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#5a1d0c'; ctx.shadowColor = '#ff6a1a'; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(-15, 4, 5, 0, TAU); ctx.arc(15, 4, 5, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  // The fist attack shows its own shape: an arc for hooks, an expanding ring for the slam.
  function drawFistSwing(ox, oy) {
    if (state.cooldown <= 0 || !state.fistKind) return;
    const x = player.x + ox, y = player.y + oy;
    const t = clamp(1 - state.cooldown / state.fistTotal, 0, 1);
    ctx.save();
    if (state.fistKind === 'slam') {
      ctx.strokeStyle = `rgba(255, 140, 60, ${(1 - t).toFixed(3)})`; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(x, y, Math.max(4, BALANCE.fistSlamRadius * t), 0, TAU); ctx.stroke();
    } else {
      const arc = BALANCE.swordArc;
      const sweep = state.fistKind === 'hookLeft' ? lerp(arc, -arc, t) : lerp(-arc, arc, t);
      const a = state.swingDir + sweep;
      ctx.strokeStyle = 'rgba(255, 150, 70, 0.9)'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(x, y, BALANCE.swordRange, a - 0.35, a); ctx.stroke();
    }
    ctx.restore();
  }

  /* ------------------------------------------------------------ Prospectors */

  const FOUR_WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function makeProspector(x, y, skeleton = false, charred = false) {
    const hp = skeleton ? BALANCE.skeletonProspectorHp : BALANCE.prospectorHp;
    return {
      ...freshEnemyPoison(), kind: 'prospector', skeleton: !!skeleton, charred: !!charred, x, y, r: BALANCE.prospectorRadius,
      hp, maxHp: hp,
      dmg: BALANCE.slimeDamage, speed: skeleton ? BALANCE.skeletonProspectorSpeed : BALANCE.slimeSpeed,
      haul: { gold: 0, silver: 0 },
      dead: false, flash: 0, attackCd: 0, throwCd: 0,
      knockX: 0, knockY: 0, facing: 0, walk: 0, swingTime: 0,
      provoked: false, chasing: false, mining: false, mineProgress: 0, mineTick: 0,
      oreTarget: null, scanTimer: 0, stuckTime: 0,
      wanderAngle: rand(0, TAU), wanderTimer: rand(0.8, 2.8),
      chaseRoute: [], chaseRouteIndex: 0, chaseGoal: '', chasePathTimer: 0,
    };
  }

  function spawnProspectorAwayFromPlayer() {
    if (!['stage3', 'stage4', 'stage7', 'stage12', 'stage13', 'stage14', 'stage17'].includes(level.id)) return null;
    const p = playerTile();
    for (let attempt = 0; attempt < 90; attempt++) {
      const tx = randInt(1, level.w - 2);
      const ty = randInt(1, level.h - 2);
      if (isSolid(tx, ty) || getTile(tx, ty) === STAIRS_UP || getTile(tx, ty) === STAIRS_DOWN) continue;
      if (Math.hypot(tx - p.tx, ty - p.ty) < 7) continue;
      const x = (tx + 0.5) * TS;
      const y = (ty + 0.5) * TS;
      if (collidesAt(x, y, BALANCE.prospectorRadius)) continue;
      const charred = level.id === 'stage17';
      const prospector = makeProspector(x, y, charred || level.id === 'stage13' || level.id === 'stage14', charred);
      level.prospectors.push(prospector);
      burst(x, y, 8, ['#9b876a', '#d4b980', '#f8dc85'], 75, 0.4, 0.08);
      return prospector;
    }
    return null;
  }

  // A breadth-first walk tree lets Prospectors reach a vein around corners
  // rather than trying to walk through stone. Ore itself remains solid until
  // the prospector reaches a walkable tile next to it.
  function walkTree(tx, ty, radius = 0) {
    if (!inBounds(level, tx, ty) || isSolid(tx, ty)) return null;
    const size = level.w * level.h;
    const previous = new Int32Array(size).fill(-1);
    const distance = new Int16Array(size).fill(-1);
    const queue = new Int32Array(size);
    const start = idx(level, tx, ty);
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    previous[start] = start;
    distance[start] = 0;
    while (head < tail) {
      const current = queue[head++];
      const x = current % level.w;
      const y = Math.floor(current / level.w);
      for (const [dx, dy] of FOUR_WAYS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(level, nx, ny) || isSolid(nx, ny)) continue;
        if (radius && collidesAt((nx + 0.5) * TS, (ny + 0.5) * TS, radius)) continue;
        const next = idx(level, nx, ny);
        if (previous[next] !== -1) continue;
        previous[next] = current;
        distance[next] = distance[current] + 1;
        queue[tail++] = next;
      }
    }
    return { previous, distance, start };
  }

  function routeTo(tree, tx, ty) {
    if (!tree || !inBounds(level, tx, ty)) return null;
    let cursor = idx(level, tx, ty);
    if (tree.previous[cursor] < 0) return null;
    const route = [];
    while (cursor !== tree.start) {
      route.push({ tx: cursor % level.w, ty: Math.floor(cursor / level.w) });
      cursor = tree.previous[cursor];
    }
    route.reverse();
    return route;
  }

  function findProspectorOre(prospector) {
    const sx = Math.floor(prospector.x / TS);
    const sy = Math.floor(prospector.y / TS);
    const ores = [];
    for (let ty = sy - 4; ty <= sy + 4; ty++) {
      for (let tx = sx - 4; tx <= sx + 4; tx++) {
        const tile = getTile(tx, ty);
        if ((tile !== GOLD && tile !== SILVER) || isCoveredExit(level, tx, ty)) continue;
        const distance = Math.hypot((tx + 0.5) * TS - prospector.x, (ty + 0.5) * TS - prospector.y);
        if (distance <= BALANCE.prospectorDetect) ores.push({ tx, ty, tile, distance });
      }
    }
    if (!ores.length) return null;
    ores.sort((a, b) => a.distance - b.distance);
    const tree = walkTree(sx, sy);
    if (!tree) return null;
    function accessibleSide(tx, ty) {
      let best = null;
      for (const [dx, dy] of FOUR_WAYS) {
        const sideX = tx + dx;
        const sideY = ty + dy;
        if (!inBounds(level, sideX, sideY) || isSolid(sideX, sideY)) continue;
        const distance = tree.distance[idx(level, sideX, sideY)];
        if (distance < 0) continue;
        if (!best || distance < best.distance) best = { tx: sideX, ty: sideY, distance };
      }
      return best;
    }
    const approach = (tile, best) => ({
      ...tile, goalTx: best.tx, goalTy: best.ty,
      route: routeTo(tree, best.tx, best.ty), routeIndex: 0,
    });
    for (const ore of ores) {
      const best = accessibleSide(ore.tx, ore.ty);
      if (best) return approach(ore, best);
    }
    // A vein can sit one layer behind the visible rock. Clear an accessible
    // obstruction first instead of giving up on nearby buried ore.
    let obstruction = null;
    for (const ore of ores) {
      for (const [dx, dy] of FOUR_WAYS) {
        const tx = ore.tx + dx;
        const ty = ore.ty + dy;
        const tile = getTile(tx, ty);
        if (tile !== STONE && tile !== MOSSY_STONE && tile !== BASALT && tile !== GOLD && tile !== SILVER) continue;
        if (isCoveredExit(level, tx, ty)) continue;
        const best = accessibleSide(tx, ty);
        if (best && (!obstruction || best.distance < obstruction.best.distance)) {
          obstruction = { tile: { tx, ty, tile }, best };
        }
      }
    }
    return obstruction ? approach(obstruction.tile, obstruction.best) : null;
  }

  function followRoute(prospector, target, reach = 2) {
    while (target.routeIndex < target.route.length) {
      const next = target.route[target.routeIndex];
      const dx = (next.tx + 0.5) * TS - prospector.x;
      const dy = (next.ty + 0.5) * TS - prospector.y;
      const distance = Math.hypot(dx, dy);
      if (distance < reach) { target.routeIndex++; continue; }
      return { x: dx / distance, y: dy / distance };
    }
    return null;
  }

  function clearWalkTo(prospector, x, y) {
    const distance = Math.hypot(x - prospector.x, y - prospector.y);
    const steps = Math.max(1, Math.ceil(distance / 8));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (collidesAt(lerp(prospector.x, x, t), lerp(prospector.y, y, t), prospector.r)) return false;
    }
    return true;
  }

  function chaseDirection(prospector, dt) {
    const dx = player.x - prospector.x;
    const dy = player.y - prospector.y;
    const distance = Math.hypot(dx, dy) || 1;
    if (clearWalkTo(prospector, player.x, player.y)) {
      prospector.chaseRoute.length = 0;
      return { x: dx / distance, y: dy / distance };
    }
    const tx = Math.floor(player.x / TS);
    const ty = Math.floor(player.y / TS);
    const goal = `${tx},${ty}`;
    prospector.chasePathTimer -= dt;
    if (prospector.chasePathTimer <= 0 || prospector.chaseGoal !== goal) {
      // A Golem needs a route that fits its whole body, not just its centre.
      const radius = prospector.kind === 'golem' ? prospector.r : 0;
      const tree = walkTree(Math.floor(prospector.x / TS), Math.floor(prospector.y / TS), radius);
      let route = routeTo(tree, tx, ty);
      if (!route && radius && tree) {
        // The player may stand against a wall where a Golem cannot fit. Head
        // to the closest reachable wide tile instead of abandoning the chase.
        let best = -1, bestDistance = Infinity;
        for (let i = 0; i < tree.distance.length; i++) {
          if (tree.distance[i] < 0) continue;
          const x = (i % level.w + 0.5) * TS, y = (Math.floor(i / level.w) + 0.5) * TS;
          const d = Math.hypot(player.x - x, player.y - y);
          if (d < bestDistance) { bestDistance = d; best = i; }
        }
        if (best >= 0) route = routeTo(tree, best % level.w, Math.floor(best / level.w));
      }
      prospector.chaseRoute = route || [];
      prospector.chaseRouteIndex = 0;
      prospector.chaseGoal = goal;
      prospector.chasePathTimer = 0.6;
    }
    const route = { route: prospector.chaseRoute, routeIndex: prospector.chaseRouteIndex };
    const direction = followRoute(prospector, route, Math.max(2, prospector.speed * dt));
    prospector.chaseRouteIndex = route.routeIndex;
    return direction || { x: dx / distance, y: dy / distance };
  }

  // The nearest disabled Magma Golem that a Charred Prospector can reach with a bomb.
  function bombableGolem(prospector) {
    let best = null, bestDistance = BALANCE.charredGolemThrowRange;
    for (const golem of golems) {
      if (!golem.magma || golem.dead || !(golem.disabled > 0)) continue;
      const distance = Math.hypot(golem.x - prospector.x, golem.y - prospector.y);
      if (distance <= bestDistance) { best = golem; bestDistance = distance; }
    }
    return best;
  }

  function throwDynamite(prospector) {
    const tx = Math.floor(player.x / TS);
    const ty = Math.floor(player.y / TS);
    const golem = prospector.charred ? bombableGolem(prospector) : null;
    const dynamite = {
      fromX: prospector.x, fromY: prospector.y,
      x: prospector.x, y: prospector.y,
      targetX: golem ? golem.x : (tx + 0.5) * TS, targetY: golem ? golem.y : (ty + 0.5) * TS,
      skeleton: !!prospector.skeleton, fire: !!prospector.charred, golemShot: !!golem, age: 0,
    };
    level.dynamites.push(dynamite);
    prospector.throwCd = BALANCE.dynamiteThrowCooldown;
    prospector.swingTime = 0.3;
    Sound.throwDynamite();
    return dynamite;
  }

  function updateProspectors(dt) {
    if (!['stage3', 'stage4', 'stage7', 'stage12', 'stage13', 'stage14', 'stage17'].includes(level.id)) return;
    const alive = level.prospectors.filter((prospector) => !prospector.dead).length;
    if (alive < BALANCE.maxProspectors) {
      level.prospectorTimer -= dt;
      if (level.prospectorTimer <= 0) {
        level.prospectorTimer = BALANCE.prospectorSpawnEvery;
        spawnProspectorAwayFromPlayer();
      }
    }

    const carriesTreasure = countItem('gold') > 0 || countItem('silver') > 0;
    for (let i = level.prospectors.length - 1; i >= 0; i--) {
      const prospector = level.prospectors[i];
      if (prospector.dead) { level.prospectors.splice(i, 1); continue; }
      prospector.flash = Math.max(0, prospector.flash - dt);
      prospector.attackCd = Math.max(0, prospector.attackCd - dt);
      prospector.throwCd = Math.max(0, prospector.throwCd - dt);
      prospector.swingTime = Math.max(0, prospector.swingTime - dt);
      prospector.mineTick = Math.max(0, prospector.mineTick - dt);
      prospector.mining = false;

      const dx = player.x - prospector.x;
      const dy = player.y - prospector.y;
      const distance = Math.hypot(dx, dy);
      prospector.chasing = (carriesTreasure || prospector.provoked) && distance <= BALANCE.prospectorDetect;
      // A Charred Prospector bombs a disabled Magma Golem in range, even when it is not chasing.
      if (prospector.charred && prospector.throwCd <= 1e-9 && bombableGolem(prospector)) throwDynamite(prospector);
      let direction = null;
      let speed = prospector.speed * 0.5; // the same amble as a wandering slime

      if (prospector.chasing) {
        // Treasure or a direct attack makes this Prospector hostile.
        prospector.oreTarget = null;
        prospector.mineProgress = 0;
        prospector.scanTimer = 0;
        prospector.facing = Math.atan2(dy, dx);
        speed = prospector.speed;
        if (distance > BALANCE.prospectorMeleeRange) {
          if (prospector.throwCd <= 1e-9) throwDynamite(prospector);
          direction = chaseDirection(prospector, dt);
        } else if (distance > prospector.r + BALANCE.playerRadius - 2) {
          direction = { x: dx / (distance || 1), y: dy / (distance || 1) };
        }
      } else {
        const target = prospector.oreTarget;
        if (target && (isCoveredExit(level, target.tx, target.ty) || getTile(target.tx, target.ty) !== target.tile)) {
          // A restored or stale route must never let an NPC remove an exit cover.
          prospector.oreTarget = null;
          prospector.mineProgress = 0;
          prospector.scanTimer = 0;
        }
        prospector.scanTimer -= dt;
        if (!prospector.oreTarget && prospector.scanTimer <= 0) {
          prospector.oreTarget = findProspectorOre(prospector);
          prospector.scanTimer = 0.6;
        }
        if (prospector.oreTarget) {
          const ore = prospector.oreTarget;
          const px = Math.floor(prospector.x / TS);
          const py = Math.floor(prospector.y / TS);
          const oreX = (ore.tx + 0.5) * TS;
          const oreY = (ore.ty + 0.5) * TS;
          const adjacent = Math.abs(px - ore.tx) + Math.abs(py - ore.ty) === 1;
          if (adjacent && Math.hypot(oreX - prospector.x, oreY - prospector.y) <= TS * 1.6) {
            prospector.mining = true;
            prospector.facing = Math.atan2(oreY - prospector.y, oreX - prospector.x);
            prospector.mineProgress += dt;
            if (prospector.mineTick <= 0) {
              prospector.mineTick = 0.35;
              prospector.swingTime = 0.24;
              hitParticles(oreX, oreY, TILES[ore.tile].base);
              if (Math.hypot(player.x - prospector.x, player.y - prospector.y) < 8 * TS) Sound.pickHit();
            }
            if (prospector.mineProgress >= BALANCE.prospectorMineTime && getTile(ore.tx, ore.ty) === ore.tile) {
              const item = ore.tile === GOLD ? 'gold' : ore.tile === SILVER ? 'silver' : null;
              level.damage.delete(`${ore.tx},${ore.ty}`);
              setTile(ore.tx, ore.ty, FLOOR);
              hitParticles(oreX, oreY, TILES[ore.tile].base);
              if (item) {
                prospector.haul[item] += 1;
                if (Math.hypot(player.x - prospector.x, player.y - prospector.y) < 8 * TS) Sound.oreBreak();
                floaters.push({ x: prospector.x, y: prospector.y - 25, text: '+1 ' + ITEMS[item].name,
                  color: ITEMS[item].color, life: 0.8, maxLife: 0.8, vy: -35 });
              } else if (Math.hypot(player.x - prospector.x, player.y - prospector.y) < 8 * TS) {
                Sound.rockBreak();
              }
              prospector.oreTarget = null;
              prospector.mineProgress = 0;
              prospector.scanTimer = 0;
            }
          } else {
            direction = followRoute(prospector, ore);
            if (!direction) {
              const gx = (ore.goalTx + 0.5) * TS - prospector.x;
              const gy = (ore.goalTy + 0.5) * TS - prospector.y;
              const length = Math.hypot(gx, gy);
              if (length > 1) direction = { x: gx / length, y: gy / length };
            }
          }
        } else {
          prospector.wanderTimer -= dt;
          if (prospector.wanderTimer <= 0) {
            prospector.wanderTimer = rand(1.1, 2.8);
            prospector.wanderAngle = rand(0, TAU);
          }
          direction = { x: Math.cos(prospector.wanderAngle), y: Math.sin(prospector.wanderAngle) };
        }
      }

      if (direction && !prospector.mining) prospector.facing = Math.atan2(direction.y, direction.x);
      speed *= poisonSpeed(prospector);
      const vx = (direction ? direction.x * speed : 0) + prospector.knockX;
      const vy = (direction ? direction.y * speed : 0) + prospector.knockY;
      prospector.knockX *= Math.max(0, 1 - 8 * dt);
      prospector.knockY *= Math.max(0, 1 - 8 * dt);
      const oldX = prospector.x;
      const oldY = prospector.y;
      if (!collidesAt(prospector.x + vx * dt, prospector.y, prospector.r)) prospector.x += vx * dt;
      if (!collidesAt(prospector.x, prospector.y + vy * dt, prospector.r)) prospector.y += vy * dt;
      const moved = Math.hypot(prospector.x - oldX, prospector.y - oldY);
      if (moved > 0.01) {
        prospector.walk += dt * 9;
        prospector.stuckTime = 0;
      } else if (direction) {
        prospector.stuckTime += dt;
        if (prospector.stuckTime > 0.8) {
          prospector.stuckTime = 0;
          prospector.wanderTimer = 0;
          prospector.chasePathTimer = 0;
          if (!prospector.chasing) { prospector.oreTarget = null; prospector.scanTimer = 0; prospector.mineProgress = 0; }
        }
      }

      if (prospector.chasing && prospector.attackCd <= 0 &&
          Math.hypot(player.x - prospector.x, player.y - prospector.y) <= BALANCE.prospectorMeleeRange) {
        prospector.attackCd = 1;
        prospector.swingTime = 0.3;
        hurtPlayer(prospector.dmg, Math.atan2(player.y - prospector.y, player.x - prospector.x));
        if (state.mode !== 'playing') return;
      }
    }
  }

  function updateDynamites(dt) {
    for (let i = level.explosions.length - 1; i >= 0; i--) {
      level.explosions[i].age += dt;
      if (level.explosions[i].age >= level.explosions[i].duration) level.explosions.splice(i, 1);
    }
    for (let i = level.dynamites.length - 1; i >= 0; i--) {
      const dynamite = level.dynamites[i];
      dynamite.age += dt;
      const flight = clamp(dynamite.age / BALANCE.dynamiteFlight, 0, 1);
      dynamite.x = lerp(dynamite.fromX, dynamite.targetX, flight);
      dynamite.y = lerp(dynamite.fromY, dynamite.targetY, flight);
      // The two-second fuse starts when the projectile reaches the ground,
      // not when the prospector releases it.
      if (dynamite.age + 1e-9 < BALANCE.dynamiteFlight + BALANCE.dynamiteFuse) continue;
      level.dynamites.splice(i, 1);
      const x = dynamite.targetX;
      const y = dynamite.targetY;
      if (dynamite.golemShot) {
        // A bomb aimed at a disabled Magma Golem reactivates it without exploding.
        const golem = golems.find((g) => g.magma && !g.dead && g.disabled > 0 && Math.hypot(g.x - x, g.y - y) < TS);
        if (golem) {
          golem.disabled = 0; golem.moved = 0;
          burst(golem.x, golem.y, 6, ['#ffb347', '#ff6a3d'], 90, 0.3, 0.08);
          continue;
        }
      }
      if (dynamite.fire) {
        // Fire bombs leave a 3x3 fire zone and hit anyone caught in it once.
        const fx = Math.floor(x / TS), fy = Math.floor(y / TS);
        if (!level.fireZones) level.fireZones = [];
        level.fireZones.push({ tx: fx, ty: fy, age: 0, duration: BALANCE.fireZoneDuration });
        level.explosions.push({ x, y, age: 0, duration: 0.5, skeleton: true });
        burst(x, y, 24, ['#ff9b3d', '#ff5a1f', '#ffd27a'], 180, 0.5, 0.16);
        shake(0.8);
        const px = Math.floor(player.x / TS), py = Math.floor(player.y / TS);
        if (Math.abs(px - fx) <= 1 && Math.abs(py - fy) <= 1) {
          achDeathCause = 'dynamite'; hurtPlayer(BALANCE.fireBombDamage, Math.atan2(player.y - y, player.x - x), true); achDeathCause = null;
          if (state.mode !== 'playing') return;
        }
        continue;
      }
      level.explosions.push({ x, y, age: 0, duration: 0.5, skeleton: !!dynamite.skeleton });
      burst(x, y, 32, ['#ffdd7d', '#ff873b', '#e74d32', '#75665a'], 210, 0.55, 0.18);
      if (Math.hypot(player.x - x, player.y - y) < 9 * TS) Sound.explosion();
      shake(1.1);

      // Distance is measured in tile rings: every adjacent tile is one block
      // away, including diagonals. Percentages are of maximum player HP.
      const px = Math.floor(player.x / TS);
      const py = Math.floor(player.y / TS);
      const tx = Math.floor(x / TS);
      const ty = Math.floor(y / TS);
      const ring = Math.max(Math.abs(px - tx), Math.abs(py - ty));
      // Skeleton Prospectors throw a stronger but half-radius bomb.
      const damageFraction = (dynamite.skeleton ? [1, 0.9, 0.75] : [1, 0.7, 0.6, 0.5, 0.25])[ring] || 0;
      if (damageFraction > 0) {
        // Blasts bypass ordinary contact invulnerability; the same-tile hit
        // must always be fatal, even immediately after another attack.
        const amount = Math.round(BALANCE.playerMaxHp * damageFraction);
        achDeathCause = 'dynamite'; hurtPlayer(amount, Math.atan2(player.y - y, player.x - x), true); achDeathCause = null;
        if (state.mode !== 'playing') return;
      }
    }
  }

  /* --------------------------------------------------------------- physics */

  function collidesInLevel(lv, x, y, r) {
    const x0 = Math.floor((x - r) / TS);
    const x1 = Math.floor((x + r - 0.001) / TS);
    const y0 = Math.floor((y - r) / TS);
    const y1 = Math.floor((y + r - 0.001) / TS);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (isSolidInLevel(lv, tx, ty)) return true;
      }
    }
    return false;
  }

  const collidesAt = (x, y, r) => collidesInLevel(level, x, y, r);
  const collides = (x, y) => collidesAt(x, y, BALANCE.playerRadius);

  function updatePlayer(dt) {
    let ix = touchMove.x;
    let iy = touchMove.y;
    for (const code of keys) {
      const dir = MOVE_KEYS[code];
      if (dir) {
        ix += dir[0];
        iy += dir[1];
      }
    }

    const len = Math.hypot(ix, iy);
    if (len > 0) {
      ix /= len;
      iy /= len;
      player.faceX = ix;
      player.faceY = iy;
      player.walk += dt * 11;
    } else {
      player.walk = lerp(player.walk, player.walk % TAU, 1 - Math.pow(0.002, dt));
    }

    const moveFor = (seconds) => {
      const oldX = player.x, oldY = player.y;
      const stepX = ix * BALANCE.playerSpeed * seconds;
      const stepY = iy * BALANCE.playerSpeed * seconds;
      if (stepX !== 0 && !collides(player.x + stepX, player.y)) player.x += stepX;
      if (stepY !== 0 && !collides(player.x, player.y + stepY)) player.y += stepY;
      player.x = clamp(player.x, TS, (level.w - 1) * TS);
      player.y = clamp(player.y, TS, (level.h - 1) * TS);
      return Math.hypot(player.x - oldX, player.y - oldY);
    };
    // Split the last frame at expiry, counting only voluntary travel that
    // actually occurred before poison wore off (never walls or knockback).
    const poisonedSeconds = Math.min(dt, state.poisonTime);
    if (poisonedSeconds > 0) {
      applyPlayerPoisonDistance(moveFor(poisonedSeconds));
      state.poisonTime = Math.max(0, state.poisonTime - poisonedSeconds);
      if (state.poisonTime <= 1e-9) { state.poisonTime = 0; state.poisonDistance = 0; }
      syncPoisonUI();
      if (state.mode !== 'playing') return;
    }
    if (dt > poisonedSeconds) moveFor(dt - poisonedSeconds);

    if (len > 0 && Math.random() < 0.16) {
      particles.push({
        x: player.x + rand(-5, 5),
        y: player.y + 9,
        vx: rand(-8, 8),
        vy: rand(-6, 3),
        life: rand(0.25, 0.5),
        maxLife: 0.5,
        size: rand(1, 2.2),
        color: 'rgba(160, 170, 185, 0.35)',
        drag: 2,
        grav: 0,
        grow: 0,
      });
    }
  }

  /* ---------------------------------------------------------- transitions */

  function stairsUnderPlayer() {
    const p = playerTile();
    const t = getTile(p.tx, p.ty);
    if (t === STAIRS_DOWN) {
      if (level.secretTile && p.tx === level.secretTile.tx && p.ty === level.secretTile.ty) return 'special';
      return level.downTarget;
    }
    if (t === STAIRS_UP) return level.upTarget;
    return null;
  }

  let vaultHintTimer = 0;
  // Standing beside Stage 19's Vulcanite door with the Master Key opens it for
  // good, using up the key. Without the key the door only explains itself.
  function updateVaultDoor(dt) {
    if (!level || !level.vaultDoor || state.mode !== 'playing') return;
    vaultHintTimer = Math.max(0, vaultHintTimer - dt);
    const doors = level.vaultDoor;
    if (!doors.some((d) => getTile(d.tx, d.ty) === VAULT_DOOR)) return;
    const p = playerTile();
    if (!doors.some((d) => Math.hypot(p.tx - d.tx, p.ty - d.ty) <= 1.5)) return;
    const key = level.vaultKey || 'masterKey';
    if (countItem(key) > 0) {
      removeItem(key, 1);
      for (const d of doors) {
        setTile(d.tx, d.ty, STAIRS_DOWN);
        level.originalTiles[idx(level, d.tx, d.ty)] = STAIRS_DOWN;
      }
      showToast(key === 'bossKey' ? 'The Boss Key turns. The Vulcanite door grinds open.' : 'The Master Key turns. The Vulcanite door grinds open.');
      Sound.stairs();
      return;
    }
    if (vaultHintTimer <= 0) {
      vaultHintTimer = 4;
      showToast(`A Vulcanite door. Only the ${key === 'bossKey' ? 'Boss Key' : 'Master Key'} can open it.`);
    }
  }

  function updateTransition(dt) {
    if (resumedStage13Exit) {
      const p = playerTile();
      if (level.id === 'stage13' && p.tx === level.stairsDown.tx && p.ty === level.stairsDown.ty) return;
      resumedStage13Exit = false;
    }
    if (state.transitionLock > 0) {
      state.transitionLock -= dt;
      return;
    }
    const target = stairsUnderPlayer();
    if (!target) return;
    if (target === 'stage21' && !state.magmaWardenDefeated) {
      // The Treasury stays sealed until the Warden of Magma has fallen.
      state.transitionLock = 2;
      showToast('The Warden of Magma must fall before this door opens.');
      return;
    }

    enterLevel(target, target === 'home' ? 'Back at Home Base.' : undefined);
  }

  function showAreaName(lv) {
    const descriptions = {
      stage1: { kicker: 'Stage 01', subtitle: 'The start of an epic journey!' },
      stage2: { kicker: 'Stage 02', subtitle: 'Moles have carved these tunnels' },
      stage3: { kicker: 'Stage 03', subtitle: 'The abundant riches have attracted the greedy' },
      stage4: { kicker: 'Stage 04', subtitle: 'The calcium grows into spikes here' },
      stage5: { kicker: 'Stage 05', subtitle: 'Ancient stone guardians roam among the Bauxite' },
      stage6: { kicker: 'Stage 06', subtitle: 'A peaceful break from the monsters' },
      stage7: { kicker: 'Stage 07', subtitle: 'The pinnacle of circles' },
      stage8: { kicker: 'Stage 08', subtitle: 'ooOOOOooo!! spoooOOOOoooky ghosts!' },
      stage9: { kicker: 'Stage 09', subtitle: 'Its eerie in the darkness of this cave' },
      stage10: { kicker: 'Stage 10', subtitle: 'The darkness waits at the heart of the cave' },
      stage11: { kicker: 'Stage 11', subtitle: 'The shimmering purple crystals line the walls' },
      stage12: { kicker: 'Stage 12', subtitle: 'This ancient place is strangely deep beneath the surface' },
      stage13: { kicker: 'Stage 13', subtitle: 'The ancient people appeared to be miners, but something stopped them' },
      stage14: { kicker: 'Stage 14', subtitle: 'The walls here are warmed by an unseen source' },
      stage15: { kicker: 'Stage 15', subtitle: 'The Core is within reach' },
      stage16: { kicker: 'Stage 16', subtitle: "Don't look up. Keep your eyes on deadly arachnids" },
      stage17: { kicker: 'Stage 17', subtitle: 'The ground has begun to soften.' },
      stage18: { kicker: 'Stage 18', subtitle: 'The hearth of magma' },
      stage19: { kicker: 'Stage 19', subtitle: "The Warden's pulse can be felt from here" },
      stage20: { kicker: 'Stage 20', subtitle: 'The Warden of Magma waits at the centre' },
      stage21: { kicker: 'Stage 21', subtitle: "The Warden's vault holds the riches of the deep" },
      special: { kicker: 'Secret Area', subtitle: 'A secluded mercury paradise' },
    };
    const area = descriptions[lv.id];
    el.stageName.textContent = lv.name;
    el.areaKicker.textContent = area ? area.kicker : '';
    el.areaSubtitle.textContent = area ? area.subtitle : '';
    state.areaIntro = area ? 3.5 : 0;
    el.areaBanner.classList.toggle('is-arriving', !!area);
  }

  function updateAreaName(dt) {
    if (state.areaIntro <= 0) return;
    state.areaIntro = Math.max(0, state.areaIntro - dt);
    if (state.areaIntro === 0) el.areaBanner.classList.remove('is-arriving');
  }

  // Tiles restored around a previously mined tunnel can otherwise bury a
  // ground pickup or trap a prospector carrying ore. Find safe, reachable
  // floor tiles without deleting either of them.
  function reachableOnEntry(lv) {
    const reachable = new Uint8Array(lv.w * lv.h);
    const sx = Math.floor(lv.spawn.x / TS);
    const sy = Math.floor(lv.spawn.y / TS);
    if (isSolidInLevel(lv, sx, sy)) return reachable;
    const queue = [idx(lv, sx, sy)];
    reachable[queue[0]] = 1;
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      const x = current % lv.w;
      const y = Math.floor(current / lv.w);
      for (const [dx, dy] of FOUR_WAYS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(lv, nx, ny)) continue;
        const next = idx(lv, nx, ny);
        if (reachable[next] || isSolidInLevel(lv, nx, ny)) continue;
        reachable[next] = 1;
        queue.push(next);
      }
    }
    return reachable;
  }

  function nearestReachableFloor(lv, x, y, reachable) {
    const sx = clamp(Math.floor(x / TS), 0, lv.w - 1);
    const sy = clamp(Math.floor(y / TS), 0, lv.h - 1);
    const seen = new Uint8Array(lv.w * lv.h);
    const queue = [idx(lv, sx, sy)];
    seen[queue[0]] = 1;
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      const tx = current % lv.w;
      const ty = Math.floor(current / lv.w);
      if (reachable[current] && lv.tiles[current] === FLOOR) {
        return { x: (tx + 0.5) * TS, y: (ty + 0.5) * TS };
      }
      for (const [dx, dy] of FOUR_WAYS) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (!inBounds(lv, nx, ny)) continue;
        const next = idx(lv, nx, ny);
        if (seen[next]) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    return { x: lv.spawn.x, y: lv.spawn.y };
  }

  // Melting Sands walls hold only obsidian, nickel, iron and basalt, with stone
  // only over the way down. Older saves kept the Stage 1 ore mix, so each
  // load and entry rewrites any other solid wall tile, in both the live and
  // the original layout. Tiles already in the allowed set are never changed.
  function refreshMeltingSandsOres(lv) {
    if (!lv || lv.id !== 'stage17' || !lv.originalTiles) return;
    const allowed = new Set([FLOOR, WALL, MAGMA, STAIRS_DOWN, STAIRS_UP, OBSIDIAN, NICKEL, IRON, BASALT]);
    const exitAt = lv.stairsDown ? idx(lv, lv.stairsDown.tx, lv.stairsDown.ty) : -1;
    const pick = () => {
      const r = Math.random();
      return r < 0.3 ? OBSIDIAN : r < 0.55 ? NICKEL : r < 0.8 ? IRON : BASALT;
    };
    for (let i = 0; i < lv.tiles.length; i++) {
      if (i === exitAt) continue;
      const current = lv.tiles[i], original = lv.originalTiles[i];
      const currentBad = TILES[current].solid && !allowed.has(current);
      const originalBad = TILES[original].solid && !allowed.has(original);
      if (!currentBad && !originalBad) continue;
      const ore = pick();
      if (currentBad) lv.tiles[i] = ore;
      if (originalBad) lv.originalTiles[i] = ore;
    }
  }

  function restoreTilesOnEntry(lv) {
    lv.tiles.set(lv.originalTiles);
    lv.stalagmites.clear();
    for (const key of lv.originalStalagmites) lv.stalagmites.add(key);
    lv.damage.clear();
    placeElevators(lv); // saved or mined surroundings may have changed
    const reachable = reachableOnEntry(lv);
    const isReachable = (x, y) => {
      const tx = Math.floor(x / TS);
      const ty = Math.floor(y / TS);
      return inBounds(lv, tx, ty) && reachable[idx(lv, tx, ty)] === 1;
    };

    for (const pickup of lv.pickups) {
      if (pickup.phase !== 'ground' || isReachable(pickup.x, pickup.y)) continue;
      const safe = nearestReachableFloor(lv, pickup.x, pickup.y, reachable);
      pickup.x = pickup.originX = safe.x;
      pickup.y = pickup.originY = safe.y;
    }
    for (const prospector of lv.prospectors) {
      if (prospector.dead) continue;
      if (!isReachable(prospector.x, prospector.y) || collidesAt(prospector.x, prospector.y, prospector.r)) {
        const safe = nearestReachableFloor(lv, prospector.x, prospector.y, reachable);
        prospector.x = safe.x;
        prospector.y = safe.y;
        prospector.knockX = prospector.knockY = 0;
      }
      // Routes and partial NPC mining progress refer to the old terrain.
      prospector.oreTarget = null;
      prospector.mineProgress = 0;
      prospector.mineTick = 0;
      prospector.mining = false;
      prospector.scanTimer = 0;
      prospector.chasing = false;
      prospector.chaseRoute.length = 0;
      prospector.chaseRouteIndex = 0;
      prospector.chaseGoal = '';
      prospector.chasePathTimer = 0;
      prospector.stuckTime = 0;
    }
  }

  function enterLevel(id, message) {
    if (!level || level.id !== id) achRun.stageKills = 0;
    if (id === 'stage7') unlockAchievement('getting-dizzy');
    const prev = level;
    if (id === 'stage1' && !levels.stage1) levels.stage1 = buildStage1();
    if (id === 'stage2' && !levels.stage2) levels.stage2 = buildStage2();
    if (id === 'stage3' && !levels.stage3) levels.stage3 = buildStage3();
    if (id === 'stage4' && !levels.stage4) levels.stage4 = buildStage4();
    if (id === 'stage5' && !levels.stage5) levels.stage5 = buildStage5();
    if (id === 'stage6' && !levels.stage6) levels.stage6 = buildStage6();
    if (id === 'stage7' && !levels.stage7) levels.stage7 = buildStage7();
    if (id === 'stage8' && !levels.stage8) levels.stage8 = buildStage8();
    if (id === 'stage9' && !levels.stage9) levels.stage9 = buildStage9();
    if (id === 'stage10' && !levels.stage10) levels.stage10 = buildStage10();
    if (id === 'stage11' && !levels.stage11) levels.stage11 = buildStage11();
    if (id === 'stage12' && !levels.stage12) levels.stage12 = buildStage12();
    if (id === 'stage13' && !levels.stage13) levels.stage13 = buildStage13();
    if (id === 'stage14' && !levels.stage14) levels.stage14 = buildStage14();
    if (id === 'stage15' && !levels.stage15) levels.stage15 = buildStage15();
    if (id === 'stage16' && !levels.stage16) levels.stage16 = buildStage16();
    if (id === 'stage17' && !levels.stage17) levels.stage17 = buildStage17();
    if (id === 'stage17') refreshMeltingSandsOres(levels.stage17);
    if (id === 'stage18' && !levels.stage18) levels.stage18 = buildStage18();
    if (id === 'stage19' && !levels.stage19) levels.stage19 = buildStage19();
    if (id === 'stage20' && !levels.stage20) levels.stage20 = buildStage20();
    if (id === 'stage21' && !levels.stage21) levels.stage21 = buildStage21();
    if (id === 'frozenAbyss' && !levels.frozenAbyss) levels.frozenAbyss = buildFrozenAbyss();
    const dlcArea = Object.keys(DLC_CATALOG).find((key) => DLC_CATALOG[key].area === id);
    if (dlcArea && !dlcAvailable(dlcArea)) return; // a DLC area opens only while its DLC is on
    if (id === 'special' && !levels.special) levels.special = buildSpecialCave();
    if (!levels[id]) return;
    if (!prev || id !== prev.id) resumedStage13Exit = false;
    if (prev && id !== prev.id) {
      // Finish items already flying toward the player before changing maps.
      // Anything that won't fit remains on its original floor, never deleted.
      settleFlyingPickups(prev);
      particles.length = 0;
      floaters.length = 0;
      melterBursts.length = 0;
      // Live projectiles cannot follow the player to another level.
      prev.dynamites.length = 0;
      prev.explosions.length = 0;
      prev.boneProjectiles.length = 0;
      if (prev.id === 'stage10') warden = null; // an unfinished fight can be retried
      if (prev.id === 'stage20') { magmaWarden = null; clearMagmaFx(); }
    }
    level = levels[id];
    markDlcEntered(id);
    syncWardenUI();

    if (!prev || id !== prev.id) {
      restoreTilesOnEntry(level);
      topUpSerpents(level);
      slimes.length = 0;
      moles.length = 0;
      spiders.length = 0;
      scorpions.length = 0;
      golems.length = 0;
      ghosts.length = 0;
      graveDiggers.length = 0;
      infectedSkeletons.length = 0;
      level.slimeTimer = 2.5;
      level.moleTimer = 1.8;
      level.spiderTimer = 1.8;
      level.golemTimer = 2;
      level.ghostTimer = 3;
      level.graveDiggerTimer = 5;
      level.infectedSkeletonTimer = 1.5;
      if (!level.prospectorTimer) level.prospectorTimer = 2.5;
    }

    let spawnX = level.spawn.x;
    let spawnY = level.spawn.y;

    // Coming upstairs places you beside the downward stairs you just used.
    // The secret seam closes again on re-entry, so return beside that seam.
    const exit = prev && prev.id === 'special' && level.secretTile ? level.secretTile : level.stairsDown;
    if (exit && (id === 'home' || (prev && prev.upTarget === id))) {
      spawnX = (exit.tx + 0.5) * TS;
      spawnY = (exit.ty - 0.6) * TS;
      // Emberstone Descent's way down is covered by basalt, so arriving from
      // Melting Sands places you one tile to the left of the stairs instead.
      if (prev && ((prev.id === 'stage17' && id === 'stage16') || (prev.id === 'stage18' && id === 'stage17') ||
          (prev.id === 'stage19' && id === 'stage18'))) {
        spawnX = (exit.tx - 1 + 0.5) * TS;
        spawnY = (exit.ty + 0.5) * TS;
      }
    }

    // Coming back up from the Center puts you beside the Vulcanite door.
    if (prev && prev.id === 'stage20' && id === 'stage19') { spawnX = 78.5 * TS; spawnY = 3.5 * TS; }

    player.x = spawnX;
    player.y = spawnY;
    camera.x = player.x;
    camera.y = player.y;
    state.transitionLock = 0.6;

    showAreaName(level);
    if (message) showToast(message);
    else clearToast();
    Sound.stairs();
  }

  /* ------------------------------------------------------- item collection */

  const PICKUP_RISE_TIME = 0.38;
  const PICKUP_FLIGHT_TIME = 0.55;

  // A pickup first pops upward, then arcs toward the moving player. Real drops
  // enter the bag on arrival; menu transfers have already been credited and
  // play the same visual once the menu is closed.
  function spawnPickup(item, count, x, y, options = {}) {
    if (!level || !ITEMS[item] || count <= 0) return null;
    if (options.alreadyCollected && state.mode === 'station') {
      const queued = level.pickups.find((p) => p.alreadyCollected && p.item === item &&
        p.phase === 'flying' && p.age === 0 && p.originX === x && p.originY === y);
      if (queued) {
        queued.count += count;
        return queued;
      }
    }
    const pickup = {
      item, count, x, y, originX: x, originY: y,
      phase: options.startOnGround ? 'ground' : 'flying', age: 0,
      delay: options.delay || 0,
      rise: options.rise || 30,
      source: options.source || 'other',
      alreadyCollected: !!options.alreadyCollected,
    };
    level.pickups.push(pickup);
    return pickup;
  }

  function finishPickup(pickup, quiet = false) {
    const left = pickup.alreadyCollected ? 0 : addItem(pickup.item, pickup.count);
    const received = pickup.count - left;
    if (pickup.source === 'mining') state.oreHauled += received;
    if (received > 0 && !quiet) {
      floaters.push({
        x: player.x,
        y: player.y - 30,
        text: '+' + received + ' ' + ITEMS[pickup.item].name,
        color: ITEMS[pickup.item].color,
        life: 0.95,
        maxLife: 0.95,
        vy: -34,
      });
      burst(player.x, player.y - 10, 6, [ITEMS[pickup.item].color, '#fff2ce'], 65, 0.38, 0.07);
      Sound.pickup();
    }
    if (left <= 0) return true;

    // If the bag fills before the animation ends, leave the remainder on the
    // ground. It will fly to the player again once there is room nearby.
    pickup.count = left;
    pickup.phase = 'ground';
    pickup.x = pickup.originX;
    pickup.y = pickup.originY;
    pickup.age = 0;
    pickup.delay = 0;
    if (!quiet) showToast('Bag full! Make room at the Storage Chest.');
    return false;
  }

  function settleFlyingPickups(lv) {
    if (!lv) return;
    for (let i = lv.pickups.length - 1; i >= 0; i--) {
      const pickup = lv.pickups[i];
      if (pickup.phase === 'flying' && finishPickup(pickup, true)) lv.pickups.splice(i, 1);
    }
  }

  function updatePickups(dt) {
    for (let i = level.pickups.length - 1; i >= 0; i--) {
      const p = level.pickups[i];
      if (p.phase === 'ground') {
        p.age += dt;
        if (inventorySpace(p.item) > 0 && Math.hypot(player.x - p.x, player.y - p.y) < 2.5 * TS) {
          p.phase = 'flying';
          p.originX = p.x;
          p.originY = p.y;
          p.rise = 20;
          p.age = 0;
        }
        continue;
      }

      p.age += dt;
      const elapsed = p.age - p.delay;
      if (elapsed < 0) continue;
      if (elapsed < PICKUP_RISE_TIME) {
        const t = elapsed / PICKUP_RISE_TIME;
        const easeOut = 1 - Math.pow(1 - t, 3);
        p.x = p.originX + Math.sin(t * Math.PI) * 3;
        p.y = p.originY - p.rise * easeOut;
      } else {
        const t = clamp((elapsed - PICKUP_RISE_TIME) / PICKUP_FLIGHT_TIME, 0, 1);
        const ease = t * t * (3 - 2 * t);
        p.x = lerp(p.originX, player.x, ease);
        p.y = lerp(p.originY - p.rise, player.y - 10, ease) - Math.sin(t * Math.PI) * 6;
        if (t >= 1 && finishPickup(p)) level.pickups.splice(i, 1);
      }
    }
  }

  function updateMelterBursts(dt) {
    for (let i = melterBursts.length - 1; i >= 0; i--) {
      melterBursts[i].age += dt;
      if (melterBursts[i].age >= melterBursts[i].duration) melterBursts.splice(i, 1);
    }
  }

  /* ------------------------------------------------------------ particles */

  function burst(x, y, count, colors, speed, life, size) {
    for (let i = 0; i < count; i++) {
      if (particles.length > 420) break;
      const a = rand(0, TAU);
      const v = rand(0.3, 1) * speed;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: rand(0.6, 1) * life,
        maxLife: life,
        size: rand(0.6, 1.4) * size * TS,
        color: pick(colors),
        drag: 3,
        grav: 0,
        grow: -0.05 * TS,
      });
    }
  }

  function hitParticles(x, y, baseColor) {
    burst(x, y, 7, [shade(baseColor, 1.4), shade(baseColor, 0.8), '#ffffff'], 130, 0.4, 0.1);
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - p.drag * dt;
      p.vy *= 1 - p.drag * dt;
      if (p.grow) p.size = Math.max(0.3, p.size + p.grow * dt);
    }

    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.life -= dt;
      if (f.life <= 0) {
        floaters.splice(i, 1);
        continue;
      }
      f.y += f.vy * dt;
      f.vy *= 1 - 1.5 * dt;
    }
  }

  /* --------------------------------------------------------------- update */

  function shake(amount) {
    state.shack = Math.max(state.shack, amount);
  }

  function updateNaturalHealing(dt) {
    const before = state.healDelay;
    state.healDelay = Math.max(0, before - dt);
    if (state.healDelay < 1e-9) state.healDelay = 0;
    const activeTime = Math.max(0, dt - before);
    if (state.hp >= BALANCE.playerMaxHp) {
      state.healProgress = 0; // never bank healing while already at full health
    } else if (activeTime > 0) {
      state.healProgress += activeTime;
      const ticks = Math.floor((state.healProgress + 1e-9) / BALANCE.healingInterval);
      if (ticks > 0) {
        state.healProgress = Math.max(0, state.healProgress - ticks * BALANCE.healingInterval);
        state.hp = Math.min(BALANCE.playerMaxHp, state.hp + ticks * BALANCE.healingAmount);
        if (state.hp >= BALANCE.playerMaxHp) state.healProgress = 0;
        syncVitals();
      }
    }
    if (before > 0 && state.healDelay === 0) syncVitals();
  }

  function update(dt) {
    // Run recovery before enemy attacks so a hit later in this frame starts a
    // full four-second wait, rather than immediately subtracting this frame.
    updateNaturalHealing(dt);
    updateMagmaWade(dt);
    updateFireZones(dt);
    if (state.voidPowerTime > 0 || state.voidPowerCooldown > 0) {
      state.voidPowerTime = Math.max(0, state.voidPowerTime - dt);
      state.voidPowerCooldown = Math.max(0, state.voidPowerCooldown - dt);
      if (state.voidPowerTime < 1e-9) state.voidPowerTime = 0;
      if (state.voidPowerCooldown < 1e-9) state.voidPowerCooldown = 0;
      syncVoidUI();
    }
    state.time += dt;
    if (state.cooldown > 0) state.cooldown = Math.max(0, state.cooldown - dt);
    if (state.invuln > 0) state.invuln = Math.max(0, state.invuln - dt);
    if (player.hurtFlash > 0) player.hurtFlash = Math.max(0, player.hurtFlash - dt);
    if (state.shack > 0) state.shack = Math.max(0, state.shack - dt * 3);

    updatePlayer(dt);
    if (state.mode !== 'playing') return;
    updateSlimes(dt);
    if (state.mode !== 'playing') return;
    updateMoles(dt);
    if (state.mode !== 'playing') return;
    updateSpiders(dt);
    if (state.mode !== 'playing') return;
    updateScorpions(dt);
    if (state.mode !== 'playing') return;
    updateGolemShrine(dt);
    updateGolems(dt);
    updateSerpents(dt);
    if (state.mode !== 'playing') return;
    updateGhosts(dt);
    if (state.mode !== 'playing') return;
    updateGraveDiggers(dt);
    if (state.mode !== 'playing') return;
    updateInfectedSkeletons(dt);
    if (state.mode !== 'playing') return;
    updateBoneProjectiles(dt);
    if (state.mode !== 'playing') return;
    updateWarden(dt);
    updateMagmaWarden(dt);
    updateScorchingEvolution(dt);
    updateBeastDash(dt);
    updateIgnitions(dt);
    if (state.mode !== 'playing') return;
    updateProspectors(dt);
    if (state.mode !== 'playing') return;
    updateDynamites(dt);
    if (state.mode !== 'playing') return; // an enemy or explosion may end the run
    updateEnemyPoisons(dt);
    updatePickups(dt);
    updateMelterBursts(dt);
    updateParticles(dt);
    updateTransition(dt);
    updateVaultDoor(dt);
    updateAreaName(dt);
    updateToast(dt);

    if (pointer.inside) player.aim = aimAngle();
    else player.aim = Math.atan2(player.faceY, player.faceX);

    const k = 1 - Math.pow(0.0006, dt);
    camera.x = lerp(camera.x, player.x, k);
    camera.y = lerp(camera.y, player.y, k);

    // hold the camera inside the level so you never see the void
    const halfW = W / 2;
    const halfH = H / 2;
    const maxX = level.w * TS;
    const maxY = level.h * TS;
    if (maxX > W) camera.x = clamp(camera.x, halfW, maxX - halfW);
    else camera.x = maxX / 2;
    if (maxY > H) camera.y = clamp(camera.y, halfH, maxY - halfH);
    else camera.y = maxY / 2;
  }

  /* --------------------------------------------------------------- HUD */

  function syncVitals() {
    const pct = clamp(state.hp / BALANCE.playerMaxHp, 0, 1);
    el.hpFill.style.width = (pct * 100).toFixed(1) + '%';
    el.hpFill.classList.toggle('is-low', pct <= 0.3);
    el.hpFill.classList.toggle('is-healing', state.hp < BALANCE.playerMaxHp && state.healDelay <= 0);
    el.hpText.textContent = String(Math.ceil(state.hp));
  }

  function syncPoisonUI() {
    const active = state.poisonTime > 0;
    el.poisonStatus.classList.toggle('is-hidden', !active);
    if (active) el.poisonStatus.textContent = `POISONED · ${Math.ceil(state.poisonTime)}s`;
  }

  let toastTimer = 0;
  function showToast(text, duration = 2) {
    toastTimer = duration;
    el.toast.textContent = text;
    el.toast.classList.add('is-on');
  }
  function clearToast() {
    toastTimer = 0;
    el.toast.classList.remove('is-on');
  }
  function updateToast(dt) {
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) el.toast.classList.remove('is-on');
    }
  }

  /* -------------------------------------------------------------- drawing */

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = clamp(Math.round(((n >> 16) & 255) * amt), 0, 255);
    const g = clamp(Math.round(((n >> 8) & 255) * amt), 0, 255);
    const b = clamp(Math.round((n & 255) * amt), 0, 255);
    return `rgb(${r}, ${g}, ${b})`;
  }

  let lightCanvas = null;
  let lctx = null;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    lightCanvas = document.createElement('canvas');
    lightCanvas.width = Math.max(1, W);
    lightCanvas.height = Math.max(1, H);
    lctx = lightCanvas.getContext('2d');
  }

  function draw() {
    const sh = state.shack > 0 ? state.shack * 6 : 0;
    const ox = W / 2 - camera.x + (sh ? rand(-sh, sh) : 0);
    const oy = H / 2 - camera.y + (sh ? rand(-sh, sh) : 0);

    ctx.fillStyle = '#04060a';
    ctx.fillRect(0, 0, W, H);

    const tx0 = Math.max(0, Math.floor((camera.x - W / 2) / TS) - 1);
    const ty0 = Math.max(0, Math.floor((camera.y - H / 2) / TS) - 1);
    const tx1 = Math.min(level.w - 1, Math.ceil((camera.x + W / 2) / TS) + 1);
    const ty1 = Math.min(level.h - 1, Math.ceil((camera.y + H / 2) / TS) + 1);

    drawTiles(tx0, ty0, tx1, ty1, ox, oy);
    drawElevators(ox, oy);
    drawMinecart(ox, oy);
    drawStations(ox, oy);
    drawDecor(ox, oy);
    drawGolemShrine(ox, oy);
    drawWardenPedestal(ox, oy);
    drawSlimes(ox, oy);
    drawMoles(ox, oy);
    drawSpiders(ox, oy);
    drawGolems(ox, oy);
    drawSerpents(ox, oy);
    drawProspectors(ox, oy);
    drawGhosts(ox, oy);
    drawGraveDiggers(ox, oy);
    drawInfectedSkeletons(ox, oy);
    drawWarden(ox, oy);
    drawMagmaWarden(ox, oy);
    drawPlayer(ox, oy);
    drawParticles(ox, oy);
    drawFloaters(ox, oy);
    drawSwing(ox, oy);
    drawDarkness(ox, oy);
    drawGlow(ox, oy);
    drawPoisonEffects(ox, oy);
    drawWardenEffects(ox, oy); // danger indicators remain legible in the dark
    drawMagmaFx(ox, oy);
    drawBeastAura(ox, oy);
    drawBoneProjectiles(ox, oy);
    drawDynamites(ox, oy);
    drawMelterBursts(ox, oy);
    drawPickups(ox, oy);
    drawReticle();
    drawVignette();
  }

  function drawTiles(tx0, ty0, tx1, ty1, ox, oy) {
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = getTile(tx, ty);
        const x = Math.round(tx * TS + ox);
        const y = Math.round(ty * TS + oy);
        const h = hash2(tx, ty, 21);

        if (t === FLOOR || t === WET) {
          drawFloor(x, y, tx, ty, h);
          if (t === WET) drawWetFloor(x, y, tx, ty, h);
          if (level.stalagmites.has(tileKey(tx, ty))) drawStalagmite(x, y, tx, ty);
        } else if (t === MAGMA) {
          drawMagmaPool(x, y, h);
        } else if (t === VAULT_DOOR) {
          drawVaultDoor(x, y);
        } else if (t === STAIRS_DOWN || t === STAIRS_UP) {
          drawFloor(x, y, tx, ty, h);
          drawStairs(x, y, t === STAIRS_DOWN);
          drawStairCaption(x, y, tx, ty, t === STAIRS_DOWN);
        } else if (t === WALL) {
          drawWall(x, y, h);
        } else {
          drawRock(x, y, tx, ty, t, h);
        }
      }
    }
  }

  // The locked Vulcanite door: dark plates, a glowing seam, and a lock.
  function drawVaultDoor(x, y) {
    ctx.save();
    ctx.fillStyle = '#2a0d08'; ctx.fillRect(x, y, TS + 1, TS + 1);
    ctx.fillStyle = '#7a2a1c'; ctx.fillRect(x + 3, y + 2, TS - 5, TS - 4);
    ctx.fillStyle = 'rgba(255, 106, 26, 0.55)'; ctx.fillRect(x + TS / 2 - 1.5, y + 2, 3, TS - 4);
    ctx.fillStyle = '#ffd27a';
    ctx.beginPath(); ctx.arc(x + TS / 2, y + TS / 2, 3.5, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawStairCaption(x, y, tx, ty, down) {
    if (Math.hypot(player.x - (tx + 0.5) * TS, player.y - (ty + 0.5) * TS) > 110) return;
    const hidden = down && level.secretTile && tx === level.secretTile.tx && ty === level.secretTile.ty;
    if (hidden) return; // do not advertise the destination outside it
    const target = down ? level.downTarget : level.upTarget;
    const name = { home: 'Home Base', stage1: 'Cave Entrance', stage2: 'Dreadful Tunnels',
      stage3: 'Auag Cavern', stage4: 'Stalag Cavern', stage5: 'Alumina Cave',
      stage6: 'Luscious Cave', stage7: 'Spiral Cavern', stage8: 'Haunted Descent',
      stage9: 'Pitch-Black Depths', stage10: "Warden's Core", stage11: 'Amethyst Cavern',
      stage12: 'Ancient Temple', stage13: 'Ancient Mine', stage14: 'Steaming Stones', stage15: 'Journey to the Core',
      stage16: 'Emberstone Descent', stage17: 'Melting Sands', stage18: 'Volcanic Central', stage19: "Warden's Approach" }[target];
    if (!name) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '800 10px ui-rounded, system-ui, sans-serif';
    ctx.fillStyle = down ? '#ffd28a' : '#bfe8f7';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 5;
    ctx.fillText(name, x + TS / 2, y + TS + 13);
    ctx.restore();
  }

  // A glowing pool of molten rock with a dark crust that breaks along the edges.
  function drawMagmaPool(x, y, h) {
    ctx.save();
    ctx.fillStyle = '#7a2412'; ctx.fillRect(x, y, TS, TS);
    ctx.fillStyle = '#ff6a1a'; ctx.fillRect(x + 2, y + 2, TS - 4, TS - 4);
    ctx.fillStyle = '#ffb347';
    ctx.beginPath(); ctx.arc(x + 10 + (h * 9) % 10, y + 12 + (h * 7) % 8, 4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffe2a0';
    ctx.beginPath(); ctx.arc(x + 9 + (h * 9) % 10, y + 11 + (h * 7) % 8, 1.6, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawFloor(x, y, tx, ty, h) {
    if (level.isBase) {
      // warm wooden boards at home
      ctx.fillStyle = h > 0.5 ? '#3b2e24' : '#372a21';
      ctx.fillRect(x, y, TS + 1, TS + 1);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.fillRect(x, y + TS - 2, TS + 1, 2);
      ctx.fillRect(x + ((h * 29) % TS), y, 1.5, TS);
      ctx.fillStyle = 'rgba(255, 210, 150, 0.045)';
      ctx.fillRect(x + 3, y + 4 + (h * 12) % 14, 6, 2);
    } else {
      ctx.fillStyle = (level.id === 'stage18' || level.id === 'stage19') ? (h > 0.5 ? '#6e3024' : '#5c271d')
        : level.id === 'stage17' ? (h > 0.5 ? '#5a3224' : '#4a291d')
        : level.id === 'stage16' ? (h > 0.5 ? '#3c1f19' : '#301813')
        : level.id === 'stage15' ? (h > 0.5 ? '#4a2a27' : '#3d2321')
        : level.id === 'stage14' ? (h > 0.5 ? '#413936' : '#37312f')
        : level.id === 'stage13' ? (h > 0.5 ? '#3b3b30' : '#30342a')
        : level.id === 'stage12' && tx >= 40 ? (h > 0.5 ? '#4a4438' : '#403d34')
        : level.id === 'stage12' ? (h > 0.5 ? '#303832' : '#29312d')
        : level.id === 'stage11' ? (h > 0.5 ? '#382d47' : '#30263e')
        : level.id === 'stage10' ? (h > 0.5 ? '#30283b' : '#282132')
        : level.id === 'stage9' ? (h > 0.5 ? '#202c2b' : '#192322')
        : level.id === 'stage8' ? (h > 0.5 ? '#282b37' : '#20232e')
        : level.id === 'stage6' ? (h > 0.5 ? '#294438' : '#21382f')
        : level.id === 'stage7' ? (h > 0.5 ? '#292737' : '#242333')
        : level.id === 'special' ? (h > 0.5 ? '#294149' : '#22363e')
        : level.id === 'stage5' ? (h > 0.5 ? '#302824' : '#292320')
        : level.id === 'stage4' ? (h > 0.5 ? '#202b2b' : '#1b2525')
        : (h > 0.5 ? '#1b2029' : '#191d25');
      ctx.fillRect(x, y, TS + 1, TS + 1);
      // subtle flagstones
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.fillRect(x, y + TS - 2, TS + 1, 2);
      ctx.fillRect(x + TS - 2, y, 2, TS + 1);
      if (h > 0.72) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
        ctx.fillRect(x + (h * 21) % (TS - 5), y + ((h * 47) % (TS - 5)), 4, 3);
      }
      if (h < 0.2) {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 6, y + 8);
        ctx.lineTo(x + 14, y + 15);
        ctx.lineTo(x + 11, y + 24);
        ctx.stroke();
      }
    }
  }

  function drawWetFloor(x, y, tx, ty, h) {
    ctx.fillStyle = h > 0.5 ? '#27696b' : '#225e62';
    ctx.fillRect(x + 1, y + 1, TS - 2, TS - 2);
    ctx.fillStyle = 'rgba(116, 210, 202, 0.19)';
    ctx.fillRect(x + 3, y + 3, TS - 6, 2);
    ctx.strokeStyle = 'rgba(171, 241, 221, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const ripple = Math.sin(state.time * 1.5 + hash2(tx, ty, 419) * TAU) * 2;
    ctx.ellipse(x + 16, y + 16, 6 + ripple, 2.5, 0, 0, Math.PI);
    ctx.stroke();
  }

  function drawStalagmite(x, y, tx, ty) {
    ctx.save();
    const variation = hash2(tx, ty, 231);
    const tip = y + 3 + variation * 3;
    // A shadow and three mineral spires, entirely on top of their floor tile.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.ellipse(x + 16, y + 26, 13, 4.5, 0, 0, TAU);
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = '#46554f';
    ctx.fillStyle = '#879c8f';
    ctx.beginPath();
    ctx.moveTo(x + 3, y + 26); ctx.lineTo(x + 8, y + 12); ctx.lineTo(x + 13, y + 26);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + 20, y + 27); ctx.lineTo(x + 25, y + 14); ctx.lineTo(x + 29, y + 26);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#c4d3c4';
    ctx.beginPath();
    ctx.moveTo(x + 8, y + 27); ctx.lineTo(x + 16, tip); ctx.lineTo(x + 24, y + 27);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#eaf0de';
    ctx.beginPath();
    ctx.moveTo(x + 16, tip); ctx.lineTo(x + 13, y + 24); ctx.lineTo(x + 16, y + 19);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(77, 105, 94, 0.48)';
    ctx.beginPath();
    ctx.moveTo(x + 16, tip); ctx.lineTo(x + 16, y + 25); ctx.lineTo(x + 23, y + 27);
    ctx.closePath(); ctx.fill();

    if (level.damage.get(tileKey(tx, ty))) {
      ctx.strokeStyle = '#4b6059';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x + 15, y + 15); ctx.lineTo(x + 18, y + 19); ctx.lineTo(x + 15, y + 23);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawWall(x, y, h) {
    // indestructible cave wall: very dark with a lit upper lip
    ctx.fillStyle = h > 0.5 ? '#141821' : '#11151d';
    ctx.fillRect(x, y, TS + 1, TS + 1);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
    ctx.fillRect(x, y, TS + 1, 3);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.fillRect(x, y + TS - 3, TS + 1, 3);
    if (h > 0.6) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
      ctx.fillRect(x + (h * 19) % (TS - 6), y + ((h * 33) % (TS - 6)), 5, 4);
    }
  }

  function drawRock(x, y, tx, ty, t, h) {
    const def = TILES[t];
    const base = def.base;

    // body
    const v = h > 0.66 ? 1.06 : h > 0.33 ? 1 : 0.92;
    ctx.fillStyle = shade(base, v);
    ctx.fillRect(x, y, TS + 1, TS + 1);

    // bevel + seam, so the tile grid is legible
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(x, y, TS + 1, 2.5);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.fillRect(x, y + TS - 3, TS + 1, 3);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.fillRect(x + TS - 1.5, y, 1.5, TS + 1);

    // grain
    ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
    ctx.fillRect(x + (h * TS) % (TS - 6), y + ((h * 53) % (TS - 6)), 5, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(x + ((h * 87) % (TS - 5)), y + ((h * 17) % (TS - 5)), 4, 3);

    if (t === COAL) {
      for (let i = 0; i < 3; i++) {
        const a = hash2(tx * 3 + i, ty * 5 + i, 61);
        const b = hash2(tx * 7 + i, ty * 3 + i, 71);
        const nx = x + 6 + a * (TS - 12);
        const ny = y + 6 + b * (TS - 12);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.beginPath();
        ctx.arc(nx, ny, 3.4, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(150, 165, 185, 0.5)';
        ctx.beginPath();
        ctx.arc(nx - 1, ny - 1.2, 1.1, 0, TAU);
        ctx.fill();
      }
    } else if (t === COPPER) {
      for (let i = 0; i < 3; i++) {
        const a = hash2(tx * 5 + i, ty * 7 + i, 83);
        const b = hash2(tx * 11 + i, ty * 2 + i, 97);
        const nx = x + 6 + a * (TS - 12);
        const ny = y + 6 + b * (TS - 12);
        const r = 3.2 + a * 2;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.beginPath();
        ctx.arc(nx + 0.8, ny + 1, r * 1.1, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#a9622f';
        ctx.beginPath();
        ctx.arc(nx, ny, r, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#e79a54';
        ctx.beginPath();
        ctx.arc(nx - r * 0.15, ny - r * 0.18, r * 0.75, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 240, 210, 0.9)';
        ctx.beginPath();
        ctx.arc(nx - r * 0.35, ny - r * 0.38, r * 0.28, 0, TAU);
        ctx.fill();
      }
    } else if ([COBALT, QUARTZ, IRIDIUM, TITANIUM, MERCURY, RUBY, SAPPHIRE, BLACK_AMETHYST, AMETHYST, DIAMOND, OBSIDIAN, NICKEL].includes(t)) {
      const palette = t === NICKEL ? ['#3f4448', '#b7bcc0', '#f2f5f7'] : t === OBSIDIAN ? ['#211923', '#786383', '#c9b5ce']
        : t === DIAMOND ? ['#38626e', '#a4e9f1', '#ffffff']
        : t === AMETHYST ? ['#593384', '#bd82ec', '#f7ddff']
        : t === BLACK_AMETHYST ? ['#241235', '#78469c', '#d6b2f4']
        : t === SAPPHIRE ? ['#163b87', '#4385e6', '#c9edff']
        : t === RUBY ? ['#792d4a', '#de5276', '#ffd1df']
        : t === COBALT ? ['#244c9a', '#588de4', '#c7e5ff']
        : t === QUARTZ ? ['#a58eaf', '#dfcce9', '#fff8ff']
        : t === IRIDIUM ? ['#5c408d', '#a37cda', '#e1c9ff']
        : t === TITANIUM ? ['#526f79', '#a2c8d0', '#efffff']
        : ['#668e95', '#bedfe0', '#f7ffff'];
      for (let i = 0; i < 3; i++) {
        const a = hash2(tx * 7 + i, ty * 5 + i, 197);
        const b = hash2(tx * 5 + i, ty * 9 + i, 211);
        const nx = x + 7 + a * (TS - 14), ny = y + 7 + b * (TS - 14);
        const r = 3.7 + a * 1.7;
        ctx.fillStyle = palette[0];
        ctx.beginPath(); ctx.ellipse(nx + 0.5, ny + 1, r + 1, r * 0.8 + 1, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = palette[1];
        ctx.beginPath();
        if (t === MERCURY) ctx.ellipse(nx, ny, r, r * 0.72, 0, 0, TAU);
        else {
          ctx.moveTo(nx, ny - r - 1); ctx.lineTo(nx + r, ny - r * 0.1);
          ctx.lineTo(nx + r * 0.45, ny + r); ctx.lineTo(nx - r, ny + r * 0.45); ctx.closePath();
        }
        ctx.fill();
        ctx.fillStyle = palette[2];
        ctx.beginPath(); ctx.ellipse(nx - r * 0.3, ny - r * 0.35, r * 0.35, r * 0.22, -0.4, 0, TAU); ctx.fill();
      }
    } else if (t === BONE) {
      // Pale fossil fragments stand out against the warm, dark stone.
      ctx.save(); ctx.lineCap = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = '#e0ceb0';
      ctx.beginPath(); ctx.moveTo(x + 7, y + 11); ctx.lineTo(x + 21, y + 19);
      ctx.moveTo(x + 12, y + 24); ctx.lineTo(x + 23, y + 9); ctx.stroke();
      ctx.fillStyle = '#f0e4cf'; ctx.beginPath();
      for (const [dx, dy] of [[7, 10], [21, 20], [12, 24], [23, 9]]) ctx.arc(x + dx, y + dy, 2.2, 0, TAU);
      ctx.fill(); ctx.restore();
    } else if (t === MOSSY_STONE) {
      // The green covering is cosmetic: mining it yields ordinary Stone.
      ctx.fillStyle = '#4e8054'; ctx.fillRect(x + 3, y + 5, 13, 4); ctx.fillRect(x + 17, y + 18, 11, 5);
      ctx.fillStyle = '#82a96d'; ctx.fillRect(x + 6, y + 4, 5, 2); ctx.fillRect(x + 21, y + 17, 5, 2);
    } else if (t === BASALT) {
      // Dense blue-grey volcanic rock, with angular column-like fractures.
      ctx.strokeStyle = '#798995'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x + 5, y + 7); ctx.lineTo(x + 12, y + 4);
      ctx.lineTo(x + 18, y + 9); ctx.lineTo(x + 17, y + 16);
      ctx.lineTo(x + 10, y + 21); ctx.lineTo(x + 4, y + 16); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 18, y + 9); ctx.lineTo(x + 27, y + 6);
      ctx.moveTo(x + 17, y + 16); ctx.lineTo(x + 26, y + 24); ctx.stroke();
      ctx.fillStyle = 'rgba(196, 211, 219, 0.16)'; ctx.fillRect(x + 10, y + 7, 3, 2);
    } else if (t === DARKSTONE) {
      // Darkstone has dim cool-green seams, unlike ordinary grey stone.
      ctx.strokeStyle = 'rgba(132, 174, 157, 0.3)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(x + 6, y + 8); ctx.lineTo(x + 13, y + 13);
      ctx.lineTo(x + 10, y + 21); ctx.moveTo(x + 20, y + 5); ctx.lineTo(x + 24, y + 12);
      ctx.lineTo(x + 19, y + 19); ctx.stroke();
    } else if (t === BAUXITE) {
      // Reddish clay-like clusters are distinct from copper and iron.
      for (let i = 0; i < 3; i++) {
        const a = hash2(tx * 5 + i, ty * 7 + i, 173);
        const b = hash2(tx * 9 + i, ty * 3 + i, 179);
        const nx = x + 7 + a * (TS - 14), ny = y + 7 + b * (TS - 14);
        ctx.fillStyle = '#6d372f';
        ctx.beginPath(); ctx.ellipse(nx + 0.5, ny + 1, 5.5, 4.5, a, 0, TAU); ctx.fill();
        ctx.fillStyle = '#c97559';
        ctx.beginPath(); ctx.ellipse(nx, ny, 4.4, 3.5, a, 0, TAU); ctx.fill();
        ctx.fillStyle = '#efb194';
        ctx.beginPath(); ctx.arc(nx - 1.2, ny - 1.2, 1.4, 0, TAU); ctx.fill();
      }
    } else if (t === GOLD || t === SILVER) {
      // Large bright metal facets: warm gold and almost-white silver are easy
      // to tell apart from copper's round nuggets and iron's blue diamonds.
      const dark = t === GOLD ? '#8a6322' : '#6e7983';
      const mid = t === GOLD ? '#e2a82e' : '#c5d1da';
      const light = t === GOLD ? '#ffed95' : '#f7fcff';
      for (let i = 0; i < 3; i++) {
        const a = hash2(tx * 7 + i, ty * 3 + i, 127);
        const b = hash2(tx * 5 + i, ty * 11 + i, 131);
        const nx = x + 7 + a * (TS - 14);
        const ny = y + 7 + b * (TS - 14);
        const r = 4 + b * 2;
        ctx.fillStyle = dark;
        ctx.beginPath();
        ctx.moveTo(nx - r, ny); ctx.lineTo(nx - r * 0.4, ny - r);
        ctx.lineTo(nx + r * 0.6, ny - r * 0.7); ctx.lineTo(nx + r, ny + r * 0.3);
        ctx.lineTo(nx, ny + r); ctx.closePath(); ctx.fill();
        ctx.fillStyle = mid;
        ctx.beginPath();
        ctx.moveTo(nx - r * 0.75, ny); ctx.lineTo(nx - r * 0.25, ny - r * 0.78);
        ctx.lineTo(nx + r * 0.55, ny - r * 0.5); ctx.lineTo(nx + r * 0.7, ny + r * 0.24);
        ctx.lineTo(nx, ny + r * 0.7); ctx.closePath(); ctx.fill();
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.moveTo(nx - r * 0.55, ny - r * 0.1); ctx.lineTo(nx - r * 0.18, ny - r * 0.65);
        ctx.lineTo(nx + r * 0.4, ny - r * 0.35); ctx.lineTo(nx - r * 0.05, ny);
        ctx.closePath(); ctx.fill();
      }
    } else if (t === IRON) {
      // Cool silver-blue, faceted deposits distinguish iron from grey stone.
      for (let i = 0; i < 3; i++) {
        const a = hash2(tx * 7 + i, ty * 5 + i, 103);
        const b = hash2(tx * 3 + i, ty * 11 + i, 109);
        const nx = x + 7 + a * (TS - 14);
        const ny = y + 7 + b * (TS - 14);
        const r = 3.6 + a * 1.8;
        ctx.fillStyle = '#202b34';
        ctx.beginPath();
        ctx.moveTo(nx, ny - r - 1); ctx.lineTo(nx + r + 1, ny);
        ctx.lineTo(nx + 1, ny + r + 1); ctx.lineTo(nx - r - 1, ny + 1);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#91b0be';
        ctx.beginPath();
        ctx.moveTo(nx, ny - r); ctx.lineTo(nx + r, ny);
        ctx.lineTo(nx, ny + r); ctx.lineTo(nx - r, ny);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#e3f4f7';
        ctx.beginPath();
        ctx.moveTo(nx, ny - r); ctx.lineTo(nx + r * 0.7, ny - r * 0.05);
        ctx.lineTo(nx - r * 0.2, ny - r * 0.15);
        ctx.closePath(); ctx.fill();
      }
    } else {
      // plain stone: a couple of pebbles
      for (let i = 0; i < 2; i++) {
        const a = hash2(tx * 2 + i, ty * 9 + i, 53);
        const b = hash2(tx * 6 + i, ty * 4 + i, 59);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.beginPath();
        ctx.arc(x + 7 + a * (TS - 14), y + 7 + b * (TS - 14), 2.6, 0, TAU);
        ctx.fill();
      }
    }

    // cracks from a pickaxe hit that did not finish the job
    const taken = level.damage.get(tx + ',' + ty) || 0;
    if (taken > 0 && def.hits > 1) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x + 8, y + 6);
      ctx.lineTo(x + 15, y + 15);
      ctx.lineTo(x + 12, y + 25);
      ctx.moveTo(x + 15, y + 15);
      ctx.lineTo(x + 24, y + 19);
      if (taken >= 2) {
        ctx.moveTo(x + 24, y + 4); ctx.lineTo(x + 19, y + 12); ctx.lineTo(x + 23, y + 24);
      }
      if (taken >= 4) {
        ctx.moveTo(x + 5, y + 24); ctx.lineTo(x + 12, y + 18); ctx.lineTo(x + 7, y + 14);
      }
      ctx.stroke();
    }
  }

  function drawStairs(x, y, down) {
    ctx.save();
    for (let i = 0; i < 4; i++) {
      const inset = 3 + i * 3.2;
      const shadeAmt = down ? 1 - i * 0.14 : 0.55 + i * 0.12;
      ctx.fillStyle = shade(down ? '#3a4250' : '#4b5464', shadeAmt);
      ctx.fillRect(x + inset, y + 5 + i * 5.6, TS - inset * 2, 4.6);
    }
    // chevron showing which way the stairs go
    ctx.strokeStyle = down ? 'rgba(255, 200, 97, 0.85)' : 'rgba(150, 220, 255, 0.85)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (down) {
      ctx.moveTo(x + 10, y + 11);
      ctx.lineTo(x + 16, y + 17);
      ctx.lineTo(x + 22, y + 11);
    } else {
      ctx.moveTo(x + 10, y + 17);
      ctx.lineTo(x + 16, y + 11);
      ctx.lineTo(x + 22, y + 17);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawElevators(ox, oy) {
    for (const lift of level.elevators) {
      const x = lift.x + ox, y = lift.y + oy;
      if (x < -70 || y < -90 || x > W + 70 || y > H + 70) continue;
      const powered = state.elevatorUnlocked;
      const ready = !powered && !!levels.stage7 && (level.id === 'stage7' || level.id === 'home');
      const near = Math.hypot(player.x - lift.x, player.y - lift.y) <= 2.5 * TS;
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath(); ctx.ellipse(x, y + 16, 21, 6, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#29353b'; ctx.fillRect(x - 19, y - 25, 38, 42);
      ctx.fillStyle = '#647a7b'; ctx.fillRect(x - 17, y - 23, 34, 36);
      ctx.fillStyle = powered ? '#345e5b' : '#39494b'; ctx.fillRect(x - 14, y - 20, 28, 32);
      ctx.fillStyle = powered ? '#4d8179' : '#4b5a5b';
      ctx.fillRect(x - 12, y - 18, 11, 28); ctx.fillRect(x + 1, y - 18, 11, 28);
      ctx.fillStyle = 'rgba(231, 245, 224, 0.24)'; ctx.fillRect(x - 10, y - 16, 2, 24); ctx.fillRect(x + 3, y - 16, 2, 24);
      ctx.fillStyle = '#18272b'; ctx.fillRect(x - 18, y - 29, 36, 7);
      ctx.fillStyle = powered ? '#8cedbd' : ready ? '#ffc861' : '#a97956';
      ctx.fillRect(x - 5, y - 27, 10, 3);
      ctx.fillStyle = '#b8b5a1'; ctx.fillRect(x - 18, y + 11, 36, 4);
      ctx.strokeStyle = powered ? '#c8fff0' : '#d4bd90'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x - 3, y - 3); ctx.lineTo(x, y - 6); ctx.lineTo(x + 3, y - 3);
      ctx.moveTo(x - 3, y + 2); ctx.lineTo(x, y + 5); ctx.lineTo(x + 3, y + 2); ctx.stroke();
      ctx.textAlign = 'center'; ctx.font = '800 10px ui-rounded, system-ui, sans-serif';
      ctx.shadowColor = '#000'; ctx.shadowBlur = 5;
      ctx.fillStyle = powered ? '#b8f5dc' : ready ? '#ffda97' : '#cbb8a0';
      const label = near ? (ready ? 'Reactivate · click / F' : powered ? 'Elevator · click / F' : 'Elevator offline · click')
        : powered ? 'Elevator' : 'Elevator · offline';
      ctx.fillText(label, x, y - 35);
      ctx.restore();
    }
  }

  function drawStations(ox, oy) {
    if (!level.stations) return;

    for (const st of level.stations) {
      const x = st.x + ox;
      const y = st.y + oy;
      const near = Math.hypot(player.x - st.x, player.y - st.y) < 100;
      const pulse = 0.75 + Math.sin(state.time * 3) * 0.25;

      // shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.beginPath();
      ctx.ellipse(x + 2, y + 16, 20, 7, 0, 0, TAU);
      ctx.fill();

      if (st.kind === 'melter') {
        // squat furnace with a glowing mouth
        const body = ctx.createLinearGradient(0, y - 24, 0, y + 16);
        body.addColorStop(0, '#6b6259');
        body.addColorStop(1, '#3b3630');
        ctx.fillStyle = body;
        if (ctx.roundRect) {
          ctx.beginPath();
          ctx.roundRect(x - 17, y - 22, 34, 38, 7);
          ctx.fill();
        } else {
          ctx.fillRect(x - 17, y - 22, 34, 38);
        }

        // brick lines
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.lineWidth = 1;
        for (let i = 1; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(x - 17, y - 22 + i * 13);
          ctx.lineTo(x + 17, y - 22 + i * 13);
          ctx.stroke();
        }

        // chimney
        ctx.fillStyle = '#4a443d';
        ctx.fillRect(x + 4, y - 32, 9, 12);

        // molten mouth
        const mouth = ctx.createRadialGradient(x, y + 2, 1, x, y + 2, 13);
        mouth.addColorStop(0, `rgba(255, 224, 150, ${pulse})`);
        mouth.addColorStop(0.5, 'rgba(255, 150, 45, 0.85)');
        mouth.addColorStop(1, 'rgba(150, 50, 10, 0.25)');
        ctx.fillStyle = mouth;
        ctx.beginPath();
        ctx.ellipse(x, y + 2, 11, 8, 0, 0, TAU);
        ctx.fill();

        // copper spout
        ctx.fillStyle = '#c98a52';
        ctx.fillRect(x + 13, y - 4, 8, 4);
      } else if (st.kind === 'forge') {
        // forge: anvil over a fire
        ctx.fillStyle = '#3a3630';
        ctx.fillRect(x - 14, y + 8, 28, 8); // base
        ctx.fillRect(x - 8, y + 2, 16, 7); // waist
        ctx.fillStyle = '#565049';
        if (ctx.roundRect) {
          ctx.beginPath();
          ctx.roundRect(x - 18, y - 8, 36, 11, 4);
          ctx.fill();
        } else {
          ctx.fillRect(x - 18, y - 8, 36, 11);
        }

        // fire beneath
        for (let i = 0; i < 3; i++) {
          const fl = Math.sin(state.time * 7 + i * 1.7) * 0.3 + 0.7;
          ctx.fillStyle = i === 1 ? `rgba(255, 210, 110, ${0.85 * fl})` : `rgba(255, 130, 40, ${0.7 * fl})`;
          ctx.beginPath();
          ctx.moveTo(x - 9 + i * 9, y + 15);
          ctx.quadraticCurveTo(x - 5 + i * 9, y + 2 - fl * 5, x + 18 - i * 9 - 9, y + 15);
          ctx.fill();
        }

        // sparks
        for (let i = 0; i < 2; i++) {
          const t = (state.time * 0.9 + i * 0.5) % 1;
          ctx.fillStyle = `rgba(255, 200, 120, ${(1 - t) * 0.8})`;
          ctx.fillRect(x - 6 + i * 12 + Math.sin(t * 9) * 4, y - t * 22, 2, 2);
        }
      } else if (st.kind === 'storage') {
        // A banded wooden chest, distinct from the decorative crates.
        const wood = ctx.createLinearGradient(0, y - 15, 0, y + 15);
        wood.addColorStop(0, '#9b6737');
        wood.addColorStop(1, '#50331f');
        ctx.fillStyle = wood;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - 21, y - 13, 42, 28, 5);
        else ctx.rect(x - 21, y - 13, 42, 28);
        ctx.fill();
        ctx.fillStyle = '#b28048';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - 22, y - 18, 44, 15, 5);
        else ctx.rect(x - 22, y - 18, 44, 15);
        ctx.fill();
        ctx.fillStyle = 'rgba(45, 26, 15, 0.75)';
        ctx.fillRect(x - 21, y - 4, 42, 3);
        ctx.fillStyle = '#624b36';
        ctx.fillRect(x - 14, y - 17, 4, 31);
        ctx.fillRect(x + 10, y - 17, 4, 31);
        ctx.fillStyle = '#d9ae67';
        ctx.fillRect(x - 4, y - 5, 8, 8);
        ctx.fillStyle = '#634425';
        ctx.fillRect(x - 1, y - 2, 2, 3);
        ctx.fillStyle = 'rgba(255, 221, 163, 0.34)';
        ctx.fillRect(x - 18, y - 15, 7, 2);
      } else if (st.kind === 'press') {
        // A compact iron screw press, with a coin waiting on its bed.
        ctx.fillStyle = '#4c4540';
        ctx.fillRect(x - 20, y + 9, 40, 8);
        ctx.fillStyle = '#77746c';
        ctx.fillRect(x - 18, y - 19, 6, 28);
        ctx.fillRect(x + 12, y - 19, 6, 28);
        ctx.fillStyle = '#a19b8a';
        ctx.fillRect(x - 20, y - 23, 40, 6);
        ctx.fillStyle = '#c1b395';
        ctx.fillRect(x - 2, y - 30, 4, 18);
        ctx.fillRect(x - 11, y - 31, 22, 3);
        ctx.fillStyle = '#696e6b';
        ctx.fillRect(x - 10, y - 13, 20, 6);
        ctx.fillStyle = '#e5b357';
        ctx.beginPath(); ctx.ellipse(x, y + 5, 9, 4, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#ffe4a2'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(x, y + 4, 6, 2.5, 0, 0, TAU); ctx.stroke();
      } else if (st.kind === 'polisher') {
        // A bright spinning lap and a faceted stone distinguish the gem table.
        ctx.fillStyle = '#514151'; ctx.fillRect(x - 22, y + 5, 44, 12);
        ctx.fillStyle = '#92778a'; ctx.fillRect(x - 24, y + 2, 48, 5);
        ctx.fillStyle = '#3e4f5b'; ctx.fillRect(x - 17, y - 17, 34, 19);
        ctx.fillStyle = '#768f99';
        ctx.beginPath(); ctx.ellipse(x - 4, y - 7, 12, 8, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#d1edf2'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(x - 4, y - 7, 8, 5, state.time * 1.8, 0, TAU); ctx.stroke();
        ctx.fillStyle = '#e8a9eb';
        ctx.beginPath(); ctx.moveTo(x + 8, y - 21); ctx.lineTo(x + 16, y - 15);
        ctx.lineTo(x + 10, y - 7); ctx.lineTo(x + 4, y - 15); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff5ff'; ctx.fillRect(x + 9, y - 19, 2, 3);
      } else if (st.kind === 'trader') {
        // The trader stands behind a little coin-covered market counter.
        ctx.fillStyle = '#554535';
        ctx.beginPath(); ctx.arc(x, y - 12, 14, Math.PI, 0); ctx.lineTo(x + 14, y + 6); ctx.lineTo(x - 14, y + 6); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#d4ac83';
        ctx.beginPath(); ctx.arc(x, y - 11, 8, 0, TAU); ctx.fill();
        ctx.fillStyle = '#35302d';
        ctx.beginPath(); ctx.arc(x - 3, y - 12, 1, 0, TAU); ctx.arc(x + 3, y - 12, 1, 0, TAU); ctx.fill();
        ctx.fillStyle = '#825b38'; ctx.fillRect(x - 21, y + 2, 42, 14);
        ctx.fillStyle = '#bd8951'; ctx.fillRect(x - 22, y, 44, 5);
        ctx.fillStyle = '#ebbd5d';
        ctx.beginPath(); ctx.ellipse(x - 10, y + 1, 5, 2.6, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#cfdbe0';
        ctx.beginPath(); ctx.ellipse(x + 10, y + 1, 5, 2.6, 0, 0, TAU); ctx.fill();
      }

      // label, brightening as you get close
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '800 10px ui-rounded, "Segoe UI Rounded", system-ui, sans-serif';
      ctx.fillStyle = near ? `rgba(255, 210, 130, ${0.75 + pulse * 0.25})` : 'rgba(180, 195, 210, 0.5)';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      ctx.shadowBlur = 6;
      ctx.fillText(near ? STATION_LABELS[st.kind] + ' — click' : STATION_LABELS[st.kind], x, y + 34);
      ctx.restore();
    }
  }

  function drawDecor(ox, oy) {
    for (const d of level.decor) {
      const x = d.x + ox;
      const y = d.y + oy;

      if (d.kind === 'lantern') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.ellipse(x + 3, y + 13, 9, 4, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#4a4038';
        ctx.fillRect(x - 1.5, y - 3, 3, 16);
        const flicker = 0.85 + Math.sin(state.time * 5.5 + (d.phase || 0)) * 0.15;
        ctx.fillStyle = '#2a2620';
        ctx.beginPath();
        ctx.arc(x, y - 7, 6.5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 196, 92, ${flicker})`;
        ctx.beginPath();
        ctx.arc(x, y - 7, 4.3, 0, TAU);
        ctx.fill();
      } else if (d.kind === 'crate') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.ellipse(x + 2, y + 13, 12, 5, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#5a4330';
        ctx.fillRect(x - 11, y - 8, 22, 21);
        ctx.fillStyle = '#6e5238';
        ctx.fillRect(x - 9, y - 6, 18, 17);
        ctx.strokeStyle = 'rgba(40, 28, 18, 0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - 9, y + 1);
        ctx.lineTo(x + 9, y + 1);
        ctx.moveTo(x, y - 6);
        ctx.lineTo(x, y + 11);
        ctx.stroke();
      } else if (d.kind === 'bedroll') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.beginPath();
        ctx.ellipse(x, y + 8, 16, 6, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#5b6b7d';
        ctx.beginPath();
        ctx.ellipse(x, y, 14, 8, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#7d8fa3';
        ctx.beginPath();
        ctx.ellipse(x - 4, y - 2, 8, 5, 0, 0, TAU);
        ctx.fill();
      } else if (d.kind === 'fern') {
        ctx.strokeStyle = '#5e9b76'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, y + 9); ctx.lineTo(x, y - 8); ctx.stroke();
        for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
          ctx.fillStyle = i === 1 ? '#79b68a' : '#4f916d';
          ctx.beginPath(); ctx.ellipse(x + side * (4 + i), y + 3 - i * 5, 5, 2.2, side * 0.5, 0, TAU); ctx.fill();
        }
      } else if (d.kind === 'crystal') {
        ctx.fillStyle = 'rgba(9, 3, 20, 0.5)';
        ctx.beginPath(); ctx.ellipse(x, y + 8, 15, 5, 0, 0, TAU); ctx.fill();
        for (const [dx, width, height, color] of [[-7, 6, 14, '#a369d0'], [0, 8, 25, '#bb80ed'], [8, 5, 12, '#7954aa']]) {
          ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x + dx - width, y + 7);
          ctx.lineTo(x + dx, y - height); ctx.lineTo(x + dx + width, y + 7); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#e7c8ff'; ctx.lineWidth = 1; ctx.stroke();
        }
        const sparkle = 0.35 + 0.55 * Math.abs(Math.sin(state.time * 1.4 + d.phase));
        ctx.fillStyle = `rgba(255, 237, 255, ${sparkle})`; ctx.fillRect(x + 2, y - 20, 2, 4);
      } else if (d.kind === 'mineRail') {
        ctx.save(); ctx.translate(x, y); if (d.vertical) ctx.rotate(Math.PI / 2);
        ctx.strokeStyle = '#594834'; ctx.lineWidth = 4;
        for (const dx of [-10, 0, 10]) { ctx.beginPath(); ctx.moveTo(dx, -9); ctx.lineTo(dx, 9); ctx.stroke(); }
        ctx.strokeStyle = '#9d9784'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-16, -6); ctx.lineTo(16, -6); ctx.moveTo(-16, 6); ctx.lineTo(16, 6); ctx.stroke();
        ctx.restore();
      } else if (d.kind === 'mineSupport') {
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, y + 10, 18, 5, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#5a4633'; ctx.fillRect(x - 15, y - 12, 5, 22); ctx.fillRect(x + 10, y - 12, 5, 22);
        ctx.fillStyle = '#8e7350'; ctx.fillRect(x - 18, y - 16, 36, 6);
        ctx.fillStyle = '#b8a27a'; ctx.fillRect(x - 13, y - 15, 3, 3); ctx.fillRect(x + 10, y - 15, 3, 3);
      } else if (d.kind === 'ruinPillar') {
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(x, y + 10, 13, 5, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#777063'; ctx.fillRect(x - 10, y - 13, 20, 24);
        ctx.fillStyle = '#a99e86'; ctx.fillRect(x - 11, y - 15, 22, 5); ctx.fillRect(x - 11, y + 7, 22, 4);
        ctx.fillStyle = '#647451'; ctx.fillRect(x - 8, y - 12, 6, 3);
        ctx.strokeStyle = '#514e43'; ctx.lineWidth = 1.5; ctx.beginPath();
        ctx.moveTo(x + 4, y - 9); ctx.lineTo(x + 1, y - 3); ctx.lineTo(x + 5, y + 3); ctx.stroke();
      } else if (d.kind === 'ruinDebris') {
        ctx.fillStyle = '#756d5d'; ctx.fillRect(x - 12, y + 2, 10, 6); ctx.fillRect(x + 1, y - 2, 8, 9);
        ctx.fillStyle = '#a39a81'; ctx.fillRect(x - 10, y + 1, 6, 2); ctx.fillRect(x + 2, y - 3, 6, 2);
      } else if (d.kind === 'taint') {
        ctx.fillStyle = 'rgba(45, 102, 69, 0.5)';
        ctx.beginPath(); ctx.ellipse(x, y + 5, 14, 6, 0.2, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(116, 180, 104, 0.55)';
        ctx.beginPath(); ctx.arc(x - 5, y + 3, 2, 0, TAU); ctx.arc(x + 4, y + 6, 1.5, 0, TAU); ctx.fill();
      } else if (d.kind === 'grave') {
        // Gravestones are decorative, walkable, and visible against the floor.
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.beginPath(); ctx.ellipse(x, y + 12, 15, 5, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#666e78';
        ctx.beginPath(); ctx.moveTo(x - 11, y + 10); ctx.lineTo(x - 11, y - 7);
        ctx.quadraticCurveTo(x - 11, y - 19, x, y - 19);
        ctx.quadraticCurveTo(x + 11, y - 19, x + 11, y - 7);
        ctx.lineTo(x + 11, y + 10); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#a8b3b7'; ctx.lineWidth = 1.3; ctx.stroke();
        ctx.fillStyle = '#8c989b'; ctx.fillRect(x - 2, y - 13, 4, 15); ctx.fillRect(x - 6, y - 8, 12, 3);
        ctx.strokeStyle = '#414b55'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(x + 7, y - 5); ctx.lineTo(x + 4, y - 1); ctx.lineTo(x + 6, y + 5); ctx.stroke();
        ctx.fillStyle = '#526e60'; ctx.fillRect(x - 12, y + 7, 7, 3); ctx.fillRect(x + 6, y + 8, 6, 2);
        if (infectedSkeletons.some((s) => !s.dead && s.hidden && level.graves[s.graveIndex] === d)) {
          // This infected goop is the telltale disguise, not a visible body.
          ctx.fillStyle = '#4f9b5a';
          ctx.beginPath(); ctx.ellipse(x, y - 13, 12, 5, 0, 0, TAU); ctx.fill();
          ctx.fillRect(x - 10, y - 12, 5, 10); ctx.fillRect(x + 3, y - 11, 5, 14);
          ctx.fillStyle = '#9bd983';
          ctx.beginPath(); ctx.arc(x - 4, y - 15, 2, 0, TAU); ctx.arc(x + 6, y - 11, 1.5, 0, TAU); ctx.fill();
          ctx.fillStyle = 'rgba(81, 158, 90, 0.65)';
          ctx.beginPath(); ctx.ellipse(x, y + 10, 15, 4, 0, 0, TAU); ctx.fill();
        }
      } else if (d.kind === 'magmaCrack') {
        // A glowing fissure that breathes in and out.
        const pulse = 0.5 + 0.5 * Math.sin(state.time * 2.2 + (d.phase || 0));
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(255, 110, 40, ${(0.3 + 0.5 * pulse).toFixed(3)})`; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(x - 12, y - 6); ctx.lineTo(x - 3, y - 1); ctx.lineTo(x + 2, y - 7); ctx.lineTo(x + 11, y + 2); ctx.lineTo(x + 6, y + 8); ctx.stroke();
        ctx.strokeStyle = `rgba(255, 220, 150, ${(0.2 + 0.4 * pulse).toFixed(3)})`; ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      } else if (d.kind === 'steam') {
        ctx.save();
        ctx.fillStyle = 'rgba(22, 15, 16, 0.45)';
        ctx.beginPath(); ctx.ellipse(x, y + 9, 12, 3.5, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(224, 210, 196, 0.3)'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
          const drift = Math.sin(state.time * 1.5 + (d.phase || 0) + i) * 3;
          const sx = x - 6 + i * 6;
          ctx.beginPath(); ctx.moveTo(sx, y + 7);
          ctx.bezierCurveTo(sx + drift, y + 1, sx - drift, y - 4, sx + drift, y - 11 - i * 2);
          ctx.stroke();
        }
        ctx.restore();
      } else if (d.kind === 'bones') {
        ctx.strokeStyle = 'rgba(214, 208, 190, 0.55)';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x - 10, y + 4);
        ctx.lineTo(x + 2, y - 3);
        ctx.moveTo(x + 1, y + 6);
        ctx.lineTo(x + 11, y - 1);
        ctx.stroke();
        ctx.fillStyle = 'rgba(224, 218, 200, 0.6)';
        ctx.beginPath();
        ctx.arc(x - 2, y + 9, 4, 0, TAU);
        ctx.fill();
      }
    }
  }

  function drawGolemShrine(ox, oy) {
    if (!level.golemShrine) return;
    const x = level.golemShrine.x + ox, y = level.golemShrine.y + oy;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.ellipse(x, y + 15, 39, 12, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#645f52'; ctx.fillRect(x - 31, y - 8, 62, 24);
    ctx.fillStyle = '#a59b80'; ctx.fillRect(x - 34, y + 11, 68, 6); ctx.fillRect(x - 27, y - 15, 54, 7);
    ctx.fillStyle = '#454c42'; ctx.fillRect(x - 20, y - 28, 40, 16);
    ctx.strokeStyle = '#bed0b2'; ctx.lineWidth = 2; ctx.strokeRect(x - 20, y - 28, 40, 16);
    ctx.fillStyle = '#9be2dc'; ctx.shadowColor = '#75c3be'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.moveTo(x, y - 26); ctx.lineTo(x + 7, y - 20); ctx.lineTo(x, y - 14); ctx.lineTo(x - 7, y - 20); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    const nearby = Math.hypot(player.x - level.golemShrine.x, player.y - level.golemShrine.y) <= 4 * TS;
    if (nearby && !golems.some((g) => g.shrine && !g.dead)) {
      ctx.textAlign = 'center'; ctx.font = '800 10px ui-rounded, system-ui, sans-serif';
      ctx.fillStyle = '#e3f4dc'; ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
      ctx.fillText(level.shrineCooldown > 0 ? `Guardian returns in ${Math.ceil(level.shrineCooldown)}s`
        : 'F / tap · summon the shrine guardian', x, y - 39);
    }
    ctx.restore();
  }

  function drawWardenPedestal(ox, oy) {
    if (!level.pedestal) return;
    const x = level.pedestal.x + ox, y = level.pedestal.y + oy;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.ellipse(x, y + 15, 39, 14, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#40364e'; ctx.beginPath(); ctx.ellipse(x, y + 7, 34, 13, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#9876bb'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#25202e'; ctx.fillRect(x - 19, y - 12, 38, 19);
    ctx.fillStyle = '#675274'; ctx.beginPath(); ctx.ellipse(x, y - 12, 22, 9, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#c0a0d4'; ctx.lineWidth = 1.5; ctx.stroke();
    // Stage 10 and Stage 20 share this pedestal: each reads its own boss's flag.
    const center = level.id === 'stage20';
    const claimed = center ? state.magmaWardenDefeated : state.wardenDefeated;
    const bossHere = center ? magmaWarden : warden;
    const glow = claimed ? '#78647f' : '#d1a0ff';
    ctx.shadowColor = glow; ctx.shadowBlur = 16; ctx.fillStyle = glow;
    ctx.beginPath(); ctx.moveTo(x, y - 34); ctx.lineTo(x + 9, y - 22);
    ctx.lineTo(x, y - 13); ctx.lineTo(x - 9, y - 22); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    if (!bossHere && Math.hypot(player.x - level.pedestal.x, player.y - level.pedestal.y) <= 4 * TS) {
      ctx.textAlign = 'center'; ctx.font = '800 11px ui-rounded, system-ui, sans-serif';
      ctx.fillStyle = '#f0defc'; ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
      ctx.fillText(claimed ? 'Core claimed' : 'F / tap · awaken the Warden', x, y - 49);
      if (claimed && center) ctx.fillText(`F / tap · rematch: ${MAGMA_TUNING.rematchCost} Magma`, x, y - 63);
    }
    ctx.restore();
  }

  function drawWarden(ox, oy) {
    if (!warden || warden.dead) return;
    const x = warden.x + ox, y = warden.y + oy;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.58)'; ctx.beginPath(); ctx.ellipse(0, 22, 34, 12, 0, 0, TAU); ctx.fill();
    ctx.shadowColor = warden.phase === 3 ? '#de70ff' : '#9563e8'; ctx.shadowBlur = 16;
    ctx.fillStyle = warden.flash > 0 ? '#e8d8fa' : '#21182e';
    ctx.beginPath(); ctx.moveTo(-20, -24); ctx.lineTo(-31, 22); ctx.lineTo(0, 16);
    ctx.lineTo(31, 22); ctx.lineTo(20, -24); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = warden.flash > 0 ? '#f2e4ff' : '#554467';
    ctx.beginPath(); ctx.moveTo(-18, -27); ctx.lineTo(0, -38); ctx.lineTo(18, -27);
    ctx.lineTo(16, 7); ctx.lineTo(0, 16); ctx.lineTo(-16, 7); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#ad81d2'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#281f36'; ctx.fillRect(-16, -19, 32, 7); ctx.fillRect(-14, -7, 28, 5);
    ctx.fillStyle = '#382c48'; ctx.fillRect(-18, 8, 12, 20); ctx.fillRect(6, 8, 12, 20);
    ctx.fillStyle = '#2a2038'; ctx.beginPath(); ctx.arc(0, -39, 15, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#b29ac7'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#3d2b50'; ctx.beginPath(); ctx.moveTo(-15, -48); ctx.lineTo(-25, -65);
    ctx.lineTo(-10, -53); ctx.lineTo(0, -62); ctx.lineTo(10, -53); ctx.lineTo(25, -65);
    ctx.lineTo(15, -48); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#edc4ff'; ctx.shadowColor = '#df8cff'; ctx.shadowBlur = 10;
    ctx.fillRect(-10, -42, 7, 3); ctx.fillRect(3, -42, 7, 3); ctx.shadowBlur = 0;
    if (warden.action !== 'sword') {
      ctx.save(); ctx.translate(25, -6); ctx.rotate(-0.5);
      ctx.fillStyle = '#8d6ca8'; ctx.fillRect(-3, -2, 6, 20);
      ctx.fillStyle = '#c4acd3'; ctx.fillRect(-9, -6, 18, 4);
      ctx.fillStyle = '#c8c5d2'; ctx.beginPath(); ctx.moveTo(-5, -6); ctx.lineTo(0, -51);
      ctx.lineTo(5, -6); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }

  function drawWardenEffects(ox, oy) {
    if (!warden) return;
    const boss = warden, warning = boss.action.endsWith('Warning');
    let length = 0, width = 0;
    if (boss.action === 'chargeWarning') { length = BALANCE.wardenChargeLength; width = BALANCE.wardenChargeWidth; }
    else if (boss.action === 'slamWarning' || boss.action === 'slamImpact') { length = BALANCE.wardenSlamLength; width = BALANCE.wardenSlamWidth; }
    else if (boss.action === 'spikeWarning' || boss.action === 'spikes') { length = BALANCE.wardenSpikeLength; width = BALANCE.wardenSpikeWidth; }
    else if (boss.action === 'swordWarning') { length = BALANCE.wardenSwordRange; width = 28; }
    else if (boss.action === 'beamWarning' || boss.action === 'beam') { length = BALANCE.wardenBeamLength; width = BALANCE.wardenBeamWidth; }
    if (length) {
      ctx.save(); ctx.translate(boss.originX + ox, boss.originY + oy); ctx.rotate(boss.angle);
      if (warning) {
        const flash = Math.sin(state.time * 19) > 0;
        ctx.fillStyle = flash ? 'rgba(255, 42, 54, 0.42)' : 'rgba(179, 20, 37, 0.22)';
        ctx.strokeStyle = 'rgba(255, 112, 112, 0.95)'; ctx.lineWidth = 2;
        ctx.fillRect(0, -width / 2, length, width); ctx.strokeRect(0, -width / 2, length, width);
      } else if (boss.action === 'slamImpact') {
        ctx.fillStyle = 'rgba(255, 76, 72, 0.52)'; ctx.fillRect(0, -width / 2, length, width);
        ctx.strokeStyle = '#ffc4ae'; ctx.lineWidth = 3; ctx.strokeRect(0, -width / 2, length, width);
      } else if (boss.action === 'spikes') {
        const rise = boss.phase === 3 ? 0.3 : 0.65, total = rise + 3.2, elapsed = total - boss.timer;
        const height = clamp(Math.min(elapsed / rise, boss.timer / 1.2), 0, 1);
        ctx.fillStyle = 'rgba(99, 30, 129, 0.38)'; ctx.fillRect(0, -width / 2, length, width);
        for (let x = 18; x < length; x += 28) {
          const side = Math.sin(x * 0.1) * 14;
          ctx.fillStyle = x % 56 < 28 ? '#ab6bd3' : '#694088';
          ctx.beginPath(); ctx.moveTo(x - 9, side + 10); ctx.lineTo(x, side - 26 * height);
          ctx.lineTo(x + 9, side + 10); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(238,190,255,0.65)'; ctx.lineWidth = 1; ctx.stroke();
        }
      } else if (boss.action === 'beam') {
        ctx.shadowColor = '#e394ff'; ctx.shadowBlur = 20;
        ctx.fillStyle = 'rgba(146, 54, 213, 0.7)'; ctx.fillRect(0, -width / 2, length, width);
        ctx.fillStyle = 'rgba(250, 221, 255, 0.92)'; ctx.fillRect(0, -width / 7, length, width * 2 / 7);
      }
      ctx.restore();
    }
    if (boss.action === 'sword') {
      ctx.save(); ctx.translate(boss.swordX + ox, boss.swordY + oy); ctx.rotate(state.time * 11);
      ctx.shadowColor = '#d293ff'; ctx.shadowBlur = 12;
      ctx.fillStyle = '#eee4f5'; ctx.beginPath(); ctx.moveTo(-20, 0); ctx.lineTo(8, -5);
      ctx.lineTo(18, 0); ctx.lineTo(8, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#8553a5'; ctx.fillRect(-16, -9, 4, 18); ctx.fillRect(-25, -2, 11, 4); ctx.restore();
    }
  }

  function drawGhosts(ox, oy) {
    for (const ghost of ghosts) {
      if (ghost.dead) continue;
      const x = ghost.x + ox, y = ghost.y + oy, bob = Math.sin(ghost.bob) * 3;
      if (x < -65 || y < -80 || x > W + 65 || y > H + 80) continue;
      ctx.save();
      ctx.fillStyle = 'rgba(4, 12, 18, 0.35)';
      ctx.beginPath(); ctx.ellipse(x, y + 13, 13, 4, 0, 0, TAU); ctx.fill();
      if (ghost.dashRemaining > 0) {
        ctx.strokeStyle = 'rgba(156, 235, 239, 0.45)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(x - ghost.dashX * 19, y - ghost.dashY * 19 + bob);
        ctx.lineTo(x - ghost.dashX * 36, y - ghost.dashY * 36 + bob); ctx.stroke();
      }
      ctx.globalAlpha = ghost.flash > 0 ? 1 : 0.86;
      ctx.fillStyle = ghost.flash > 0 ? '#ffffff' : '#b9e8ed';
      ctx.beginPath(); ctx.moveTo(x - 13, y + 7 + bob); ctx.lineTo(x - 13, y - 7 + bob);
      ctx.quadraticCurveTo(x - 12, y - 21 + bob, x, y - 21 + bob);
      ctx.quadraticCurveTo(x + 12, y - 21 + bob, x + 13, y - 7 + bob);
      ctx.lineTo(x + 13, y + 7 + bob); ctx.lineTo(x + 8, y + 3 + bob);
      ctx.lineTo(x + 3, y + 8 + bob); ctx.lineTo(x - 2, y + 3 + bob);
      ctx.lineTo(x - 7, y + 8 + bob); ctx.lineTo(x - 13, y + 7 + bob); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#355866';
      ctx.beginPath(); ctx.ellipse(x - 4.5, y - 9 + bob, 2, 3, 0, 0, TAU);
      ctx.ellipse(x + 4.5, y - 9 + bob, 2, 3, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x, y - 3 + bob, 2.3, 3, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      if (ghost.hp < ghost.maxHp) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'; ctx.fillRect(x - 18, y - 31 + bob, 36, 5);
        ctx.fillStyle = '#9de5e7'; ctx.fillRect(x - 17, y - 30 + bob, 34 * clamp(ghost.hp / ghost.maxHp, 0, 1), 3);
      }
      if (Math.hypot(player.x - ghost.x, player.y - ghost.y) < 150) {
        ctx.textAlign = 'center'; ctx.font = '800 10px ui-rounded, system-ui, sans-serif';
        ctx.shadowColor = '#000'; ctx.shadowBlur = 5; ctx.fillStyle = '#d2f9f5';
        ctx.fillText('Ghost', x, y - (ghost.hp < ghost.maxHp ? 38 : 29) + bob);
      }
      ctx.restore();
    }
  }

  function drawGraveDiggers(ox, oy) {
    for (const digger of graveDiggers) {
      if (digger.dead) continue;
      const x = digger.x + ox, y = digger.y + oy;
      if (x < -90 || y < -100 || x > W + 90 || y > H + 100) continue;
      ctx.save();
      if (digger.spinWindup > 0 || digger.spinFlash > 0) {
        const tx = Math.floor(digger.x / TS), ty = Math.floor(digger.y / TS);
        ctx.fillStyle = digger.spinFlash > 0 ? 'rgba(255, 194, 108, 0.26)' : 'rgba(218, 124, 94, 0.16)';
        ctx.fillRect((tx - 1) * TS + ox, (ty - 1) * TS + oy, TS * 3, TS * 3);
        ctx.strokeStyle = digger.spinFlash > 0 ? '#ffe1a8' : 'rgba(255, 156, 113, 0.8)';
        ctx.lineWidth = 2; ctx.strokeRect((tx - 1) * TS + ox, (ty - 1) * TS + oy, TS * 3, TS * 3);
      }
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath(); ctx.ellipse(x, y + 13, 15, 5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = digger.flash > 0 ? '#fff3d2' : '#66594d';
      ctx.beginPath(); ctx.ellipse(x, y + 2, 11, 13, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#d2b393';
      ctx.beginPath(); ctx.arc(x, y - 9, 8, 0, TAU); ctx.fill();
      ctx.fillStyle = '#363b3b';
      ctx.fillRect(x - 13, y - 18, 26, 4); ctx.fillRect(x - 8, y - 25, 16, 9);
      ctx.fillStyle = '#bba775'; ctx.fillRect(x - 8, y - 18, 16, 2);
      ctx.fillStyle = digger.provoked ? '#e86459' : '#4b4843';
      ctx.beginPath(); ctx.arc(x - 3, y - 10, 1.2, 0, TAU); ctx.arc(x + 3, y - 10, 1.2, 0, TAU); ctx.fill();
      ctx.save(); ctx.translate(x + 10, y + 2);
      const shovelAngle = digger.spinWindup > 0 ? state.time * 15 : digger.digWindup > 0 ? Math.sin(state.time * 10) * 0.7 : digger.facing * 0.2 - 0.5;
      ctx.rotate(shovelAngle);
      ctx.strokeStyle = '#b28b64'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(0, 14); ctx.stroke();
      ctx.fillStyle = '#a5a8a3'; ctx.beginPath(); ctx.moveTo(-5, 12); ctx.lineTo(5, 12); ctx.lineTo(3, 19); ctx.lineTo(0, 22); ctx.lineTo(-3, 19); ctx.closePath(); ctx.fill();
      ctx.restore();
      if (digger.hp < digger.maxHp) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'; ctx.fillRect(x - 19, y - 34, 38, 5);
        ctx.fillStyle = '#e9b47d'; ctx.fillRect(x - 18, y - 33, 36 * clamp(digger.hp / digger.maxHp, 0, 1), 3);
      }
      if (Math.hypot(player.x - digger.x, player.y - digger.y) < 160) {
        ctx.textAlign = 'center'; ctx.font = '800 10px ui-rounded, system-ui, sans-serif';
        ctx.shadowColor = '#000'; ctx.shadowBlur = 5; ctx.fillStyle = digger.provoked ? '#ffc7ae' : '#e4dcc4';
        const action = digger.digWindup > 0 ? ' · digging' : digger.spinWindup > 0 ? ' · spin!' : digger.fleeing ? ' · fleeing' : '';
        ctx.fillText('Grave Digger' + action, x, y - (digger.hp < digger.maxHp ? 41 : 31));
      }
      ctx.restore();
    }
  }

  function drawInfectedSkeletons(ox, oy) {
    for (const skeleton of infectedSkeletons) {
      if (skeleton.dead || skeleton.hidden) continue;
      const x = skeleton.x + ox, y = skeleton.y + oy;
      if (x < -70 || y < -80 || x > W + 70 || y > H + 80) continue;
      const emerged = 1 - clamp(skeleton.emergeTimer / BALANCE.infectedSkeletonEmergeTime, 0, 1);
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.beginPath(); ctx.ellipse(x, y + 13, 14, 4, 0, 0, TAU); ctx.fill();
      ctx.translate(x, y + (1 - emerged) * 14);
      ctx.globalAlpha = 0.35 + emerged * 0.65;
      ctx.strokeStyle = skeleton.flash > 0 ? '#ffffff' : '#d4dfc9';
      ctx.lineWidth = 3; ctx.lineCap = 'round';
      const stride = Math.sin(skeleton.walk) * 3;
      ctx.beginPath();
      ctx.moveTo(-3, 4); ctx.lineTo(-7 + stride, 13);
      ctx.moveTo(3, 4); ctx.lineTo(7 - stride, 13);
      ctx.moveTo(-7, -7); ctx.lineTo(-12, 1);
      ctx.moveTo(7, -7); ctx.lineTo(12, 0); ctx.stroke();
      ctx.fillStyle = skeleton.flash > 0 ? '#ffffff' : '#d6dfcd';
      ctx.fillRect(-6, -10, 12, 15);
      ctx.fillStyle = '#40564a';
      ctx.fillRect(-4, -7, 8, 2); ctx.fillRect(-4, -3, 8, 2); ctx.fillRect(-4, 1, 8, 2);
      ctx.fillStyle = skeleton.flash > 0 ? '#ffffff' : '#e0ead8';
      ctx.beginPath(); ctx.arc(0, -18, 9, 0, TAU); ctx.fill();
      ctx.fillStyle = '#273d31';
      ctx.beginPath(); ctx.ellipse(-3.5, -19, 2.2, 2.8, 0, 0, TAU);
      ctx.ellipse(3.5, -19, 2.2, 2.8, 0, 0, TAU); ctx.fill();
      ctx.fillRect(-4, -13, 8, 2);
      if (skeleton.kind === 'infectedSkeleton') {
        ctx.fillStyle = '#68b76e';
        ctx.beginPath(); ctx.ellipse(0, -25, 9, 3.8, 0, 0, TAU); ctx.fill();
        ctx.fillRect(-8, -24, 4, 8); ctx.fillRect(4, -23, 3, 7);
        ctx.fillStyle = '#b1ee9b'; ctx.fillRect(-2, -26, 3, 2);
      }
      // The little bone in its hand hints at the ranged attack.
      ctx.strokeStyle = '#f2f0dc'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(10, -4); ctx.lineTo(17, -10); ctx.stroke();
      ctx.fillStyle = '#f2f0dc'; ctx.beginPath(); ctx.arc(18, -11, 2.5, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.save();
      if (skeleton.hp < skeleton.maxHp) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'; ctx.fillRect(x - 19, y - 38, 38, 5);
        ctx.fillStyle = '#9edb9d'; ctx.fillRect(x - 18, y - 37, 36 * clamp(skeleton.hp / skeleton.maxHp, 0, 1), 3);
      }
      if (Math.hypot(player.x - skeleton.x, player.y - skeleton.y) < 165) {
        ctx.textAlign = 'center'; ctx.font = '800 10px ui-rounded, system-ui, sans-serif';
        ctx.shadowColor = '#000'; ctx.shadowBlur = 5; ctx.fillStyle = '#d6f4cb';
        ctx.fillText((skeleton.kind === 'skeleton' ? 'Skeleton' : 'Infected Skeleton') + (skeleton.emergeTimer > 0 ? ' · emerging' : ''),
          x, y - (skeleton.hp < skeleton.maxHp ? 45 : 34));
      }
      ctx.restore();
    }
  }

  function drawBoneProjectiles(ox, oy) {
    for (const bone of level.boneProjectiles) {
      const x = bone.x + ox, y = bone.y + oy;
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(bone.vy, bone.vx) + bone.age * 8);
      ctx.shadowColor = 'rgba(191, 246, 176, 0.65)'; ctx.shadowBlur = 7;
      ctx.strokeStyle = '#eef4dd'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(6, 0); ctx.stroke();
      ctx.fillStyle = '#eef4dd'; ctx.beginPath();
      ctx.arc(-6, -2, 2.3, 0, TAU); ctx.arc(-6, 2, 2.3, 0, TAU);
      ctx.arc(6, -2, 2.3, 0, TAU); ctx.arc(6, 2, 2.3, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  function drawSlimes(ox, oy) {
    // Snapshot the list: killing a slime spawns two more, and those must not be
    // hit by the very swing that created them.
    for (const s of slimes.slice()) {
      if (s.dead) continue;
      const x = s.x + ox;
      const y = s.y + oy;
      if (x < -60 || x > W + 60 || y < -60 || y > H + 60) continue;

      // Hop: lift off the ground, stretching up as it leaves and squashing
      // as it lands. The shadow stays put and shrinks, which sells the bounce.
      const lift = s.hopGround;
      const rx = s.r * (1 - 0.13 * lift);
      const ry = s.r * (1 + 0.16 * lift);
      const hopY = y - lift * s.r * 0.62;

      ctx.fillStyle = `rgba(0, 0, 0, ${0.42 - 0.2 * lift})`;
      ctx.beginPath();
      ctx.ellipse(x + 1, y + s.r * 0.78, s.r * (0.85 - 0.3 * lift), s.r * (0.3 - 0.08 * lift), 0, 0, TAU);
      ctx.fill();

      // body
      const g = ctx.createRadialGradient(x - rx * 0.3, hopY - ry * 0.4, rx * 0.15, x, hopY, rx * 1.2);
      g.addColorStop(0, shade(s.color, 1.45));
      g.addColorStop(0.6, s.color);
      g.addColorStop(1, shade(s.color, 0.6));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, hopY, rx, ry, 0, 0, TAU);
      ctx.fill();

      // a little pair of nubs for feet, tucked up while airborne
      ctx.fillStyle = shade(s.color, 0.75);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(
          x + side * rx * 0.4,
          y + s.r * 0.6 - lift * s.r * 0.25,
          s.r * 0.16,
          s.r * 0.1,
          0, 0, TAU
        );
        ctx.fill();
      }

      // gel highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.beginPath();
      ctx.ellipse(x - rx * 0.3, hopY - ry * 0.45, rx * 0.22, ry * 0.16, -0.5, 0, TAU);
      ctx.fill();

      // eyes
      const ex = rx * 0.3;
      ctx.fillStyle = '#1a2418';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(x + side * ex, hopY - ry * 0.12, rx * 0.12, ry * 0.17, 0, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(x + side * ex + rx * 0.04, hopY - ry * 0.2, rx * 0.045, 0, TAU);
        ctx.fill();
      }

      if (s.tropical) {
        // Dark sunglasses with a tiny glint make the peaceful blue slimes
        // recognizable even when they split into smaller offspring.
        ctx.fillStyle = '#132737';
        ctx.beginPath(); ctx.ellipse(x - rx * 0.32, hopY - ry * 0.12, rx * 0.27, ry * 0.2, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.ellipse(x + rx * 0.32, hopY - ry * 0.12, rx * 0.27, ry * 0.2, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#223c49'; ctx.lineWidth = Math.max(1, s.r * 0.1);
        ctx.beginPath(); ctx.moveTo(x - rx * 0.07, hopY - ry * 0.13); ctx.lineTo(x + rx * 0.07, hopY - ry * 0.13); ctx.stroke();
        ctx.fillStyle = 'rgba(200, 244, 255, 0.75)';
        ctx.fillRect(x - rx * 0.43, hopY - ry * 0.22, rx * 0.12, ry * 0.05);
        ctx.fillRect(x + rx * 0.22, hopY - ry * 0.22, rx * 0.12, ry * 0.05);
      }

      // hit flash
      if (s.flash > 0) {
        ctx.globalAlpha = clamp(s.flash / 0.16, 0, 1) * 0.75;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(x, hopY, rx, ry, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // damage taken
      if (s.hp < s.maxHp) {
        const w = s.r * 1.8;
        const pct = clamp(s.hp / s.maxHp, 0, 1);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(x - w / 2, hopY - s.r - 11, w, 3.4);
        ctx.fillStyle = pct > 0.5 ? '#8ce09a' : pct > 0.25 ? '#ffd166' : '#ff7a7a';
        ctx.fillRect(x - w / 2, hopY - s.r - 11, w * pct, 3.4);
      }
    }
  }

  // Draws a smooth curve through points, using midpoints so bends look round.
  function strokeSmoothPath(points) {
    if (points.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i++) {
      const mx = (points[i].x + points[i + 1].x) / 2, my = (points[i].y + points[i + 1].y) / 2;
      ctx.quadraticCurveTo(points[i].x, points[i].y, mx, my);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }

  function drawSerpents(ox, oy) {
    if (!level.serpents) return;
    for (const s of level.serpents) {
      // Body points run from the head (index 0) back along the trail.
      const body = [{ x: s.x + ox, y: s.y + oy }, ...s.trail.map((p) => ({ x: p.x + ox, y: p.y + oy }))];
      const pieces = BALANCE.serpentPieces, span = (body.length - 1) / pieces;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Each piece is drawn on its own, so the body reads as separate segments.
      for (let k = 0; k < pieces; k++) {
        const from = Math.floor(k * span), to = Math.min(body.length - 1, Math.floor((k + 1) * span) + 1);
        const piece = body.slice(from, to + 1);
        ctx.strokeStyle = '#5c1a0e';
        ctx.lineWidth = 2 * TS;
        strokeSmoothPath(piece);
        ctx.strokeStyle = '#ff6a1a';
        ctx.lineWidth = TS * 0.9;
        strokeSmoothPath(piece);
        ctx.strokeStyle = '#ffb347';
        ctx.lineWidth = TS * 0.2;
        strokeSmoothPath(piece);
      }
      // Joints between pieces.
      ctx.fillStyle = '#3a0f08';
      for (let k = 1; k < pieces; k++) {
        const j = body[Math.round(k * span)];
        ctx.beginPath(); ctx.arc(j.x, j.y, TS * 0.45, 0, TAU); ctx.fill();
      }
      // Head with two eyes, facing the direction of travel.
      const x = body[0].x, y = body[0].y;
      ctx.fillStyle = '#8a2a14';
      ctx.beginPath(); ctx.arc(x, y, TS * 1.05, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe08a';
      for (const side of [-0.45, 0.45]) {
        const ex = x + Math.cos(s.angle) * TS * 0.5 - Math.sin(s.angle) * TS * side;
        const ey = y + Math.sin(s.angle) * TS * 0.5 + Math.cos(s.angle) * TS * side;
        ctx.beginPath(); ctx.arc(ex, ey, 3, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawGolems(ox, oy) {
    for (const scorpion of scorpions) {
      if (scorpion.dead) continue;
      const x = scorpion.x + ox, y = scorpion.y + oy;
      if (x < -60 || y < -60 || x > W + 60 || y > H + 60) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.46)';
      ctx.beginPath(); ctx.ellipse(x + 2, y + 10, 15, 5, 0, 0, TAU); ctx.fill();
      if (scorpion.tail > 0) {
        // A tail strike shows its three-tile reach ahead of the scorpion.
        ctx.save();
        ctx.globalAlpha = Math.min(1, scorpion.tail / 0.3) * 0.35;
        ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(scorpion.facing) * 3 * TS, y + Math.sin(scorpion.facing) * 3 * TS);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(scorpion.facing + Math.PI / 2);
      const step = Math.sin(scorpion.walk) * 1.5;
      // Eight legs, alternating as it walks.
      ctx.strokeStyle = '#3d2319'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const ly = -4 + i * 4 + step * (i % 2 ? side : -side);
          ctx.beginPath(); ctx.moveTo(side * 6, ly); ctx.lineTo(side * 15, ly + 2); ctx.lineTo(side * 18, ly + 8); ctx.stroke();
        }
      }
      // Tail arches over the back and ends in a stinger that flicks on a strike.
      const flick = scorpion.tail > 0 ? 4 : 0;
      ctx.strokeStyle = '#5b2a1d'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(0, 8); ctx.quadraticCurveTo(16, 10, 12, 20 + flick); ctx.stroke();
      ctx.fillStyle = '#ffb347';
      ctx.beginPath(); ctx.arc(12, 20 + flick, 2.5, 0, TAU); ctx.fill();
      // Body and glowing segments.
      ctx.fillStyle = scorpion.flash > 0 ? '#ffd6a0' : '#4b2419';
      ctx.beginPath(); ctx.ellipse(0, 2, 9, 12, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 120, 50, 0.9)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-6, -2); ctx.lineTo(6, -2); ctx.moveTo(-6, 5); ctx.lineTo(6, 5); ctx.stroke();
      // Pincers at the front, raised when they strike.
      const raise = scorpion.pincer > 0 ? -4 : 0;
      ctx.fillStyle = '#6a3024';
      ctx.beginPath(); ctx.ellipse(-12, -14 + raise, 5, 4, -0.5, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(12, -14 + raise, 5, 4, 0.5, 0, TAU); ctx.fill();
      ctx.restore();
      if (scorpion.hp < scorpion.maxHp) {
        const width = 36, pct = clamp(scorpion.hp / scorpion.maxHp, 0, 1), barY = y - 30;
        ctx.fillStyle = 'rgba(0,0,0,0.72)'; ctx.fillRect(x - width / 2, barY, width, 4);
        ctx.fillStyle = '#ff8a4c'; ctx.fillRect(x - width / 2, barY, width * pct, 4);
      }
      if (Math.hypot(player.x - scorpion.x, player.y - scorpion.y) < 150) {
        ctx.save(); ctx.textAlign = 'center';
        ctx.font = '800 10px ui-rounded, system-ui, sans-serif';
        ctx.shadowColor = '#000'; ctx.shadowBlur = 5;
        ctx.fillStyle = '#ffd7a0';
        ctx.fillText('Cinder Scorpion', x, y - (scorpion.hp < scorpion.maxHp ? 38 : 30));
        ctx.restore();
      }
    }
    for (const golem of golems) {
      if (golem.dead) continue;
      const x = golem.x + ox, y = golem.y + oy;
      if (x < -80 || y < -80 || x > W + 80 || y > H + 80) continue;
      const disabled = golem.disabled > 0, scale = golem.shrine ? 1.5 : 1;
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.beginPath(); ctx.ellipse(x + 2, y + 18 * scale, 24 * scale, 9 * scale, 0, 0, TAU); ctx.fill();
      if (disabled) {
        ctx.strokeStyle = 'rgba(163, 214, 232, 0.7)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, y + 15 * scale, 27 * scale, 12 * scale, 0, 0, TAU); ctx.stroke();
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(golem.facing + Math.PI / 2); ctx.scale(scale, scale);
      const stride = disabled ? 0 : Math.sin(golem.walk) * 2;
      // Arms and feet are separate rounded boulders around a wide torso.
      ctx.fillStyle = golem.ancient ? '#3a4d37' : golem.magma ? '#4a1f1b' : golem.mercury ? '#405c63' : '#514c49';
      ctx.beginPath(); ctx.ellipse(-13, 16 + stride, 9, 8, -0.2, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(13, 16 - stride, 9, 8, 0.2, 0, TAU); ctx.fill();
      ctx.fillStyle = golem.ancient ? (disabled ? '#7b8870' : '#70856a') : golem.magma ? (disabled ? '#6a3a33' : '#7d3b30') : golem.mercury ? (disabled ? '#78949a' : '#82afb5') : disabled ? '#777e7e' : '#86776a';
      ctx.beginPath(); ctx.ellipse(-20, 1 + stride, 9, 14, -0.2, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(20, 1 - stride, 9, 14, 0.2, 0, TAU); ctx.fill();
      ctx.fillStyle = golem.flash > 0 ? (golem.magma ? '#ffc08a' : golem.mercury ? '#f2ffff' : '#e4d9ca') : golem.ancient ? (disabled ? '#9ca992' : '#a0ae91') : golem.magma ? (disabled ? '#8b4a3c' : '#9c4f3f') : golem.mercury ? (disabled ? '#a7bdc1' : '#b6d9db') : disabled ? '#929b9a' : '#aa9987';
      ctx.beginPath();
      ctx.moveTo(-17, -13); ctx.lineTo(-11, -20); ctx.lineTo(12, -20);
      ctx.lineTo(18, -11); ctx.lineTo(16, 13); ctx.lineTo(9, 19);
      ctx.lineTo(-12, 18); ctx.lineTo(-18, 10); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = golem.mercury ? '#6296a0' : '#554f4a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-13, -10); ctx.lineTo(-6, -4); ctx.lineTo(-9, 4);
      ctx.moveTo(11, -14); ctx.lineTo(6, -7); ctx.lineTo(10, 0); ctx.stroke();
      if (golem.ancient) {
        // Moss, vines and little ancient-gold runes distinguish this stone.
        ctx.fillStyle = '#4c7441'; ctx.fillRect(-17, -19, 14, 5); ctx.fillRect(7, 7, 9, 5);
        ctx.fillStyle = '#7ca85d'; ctx.fillRect(-14, -20, 7, 3); ctx.fillRect(9, 6, 5, 3);
        ctx.strokeStyle = '#547b48'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-13, -15); ctx.quadraticCurveTo(-9, -7, -14, 3); ctx.stroke();
        ctx.fillStyle = '#e2c979'; ctx.fillRect(-2, 3, 4, 2); ctx.fillRect(-1, 5, 2, 5);
      }
      if (golem.magma) {
        // Glowing cracks: brighter while it is active, dim while it rests.
        ctx.strokeStyle = disabled ? 'rgba(255, 120, 60, 0.35)' : 'rgba(255, 140, 60, 0.9)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-10, -4); ctx.lineTo(-3, 2); ctx.lineTo(-6, 9);
        ctx.moveTo(8, -6); ctx.lineTo(4, 1); ctx.lineTo(10, 6); ctx.stroke();
      }
      if (golem.mercury) {
        ctx.strokeStyle = 'rgba(247,255,255,0.65)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(-13, 7); ctx.quadraticCurveTo(0, 3, 13, 7); ctx.stroke();
      }
      ctx.fillStyle = golem.ancient ? '#50634a' : golem.magma ? '#5c2420' : golem.mercury ? '#5e878e' : '#615b56';
      ctx.beginPath(); ctx.ellipse(0, -13, 12, 9, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = disabled ? '#bac9c9' : golem.magma ? '#ffb347' : golem.mercury ? '#a5f4fa' : '#ffbf79';
      ctx.fillRect(-8, -15, 5, 2.5); ctx.fillRect(3, -15, 5, 2.5);
      ctx.restore();
      if (golem.hp < golem.maxHp) {
        const width = 42 * scale, pct = clamp(golem.hp / golem.maxHp, 0, 1), barY = y - 36 * scale;
        ctx.fillStyle = 'rgba(0,0,0,0.72)'; ctx.fillRect(x - width / 2, barY, width, 4);
        ctx.fillStyle = golem.shrine ? '#9bd9cb' : golem.magma ? '#ff8a4c' : golem.mercury ? '#9bdfe4' : '#df9b6e';
        ctx.fillRect(x - width / 2, barY, width * pct, 4);
      }
      if (Math.hypot(player.x - golem.x, player.y - golem.y) < 150 || disabled) {
        ctx.save(); ctx.textAlign = 'center';
        ctx.font = '800 10px ui-rounded, system-ui, sans-serif';
        ctx.shadowColor = '#000'; ctx.shadowBlur = 5;
        ctx.fillStyle = disabled ? '#c9ecf6' : golem.mercury ? '#cbf6f4' : '#ead0b4';
        const name = golem.ancient ? 'Ancient Golem' : golem.shrine ? 'Shrine Golem' : golem.magma ? 'Magma Golem' : golem.mercury ? 'Mercury Golem' : 'Golem';
        ctx.fillText(disabled ? `${name} · disabled` : name, x, y - (golem.hp < golem.maxHp ? 42 : 34) * scale);
        ctx.restore();
      }
    }
  }

  function drawSpiders(ox, oy) {
    for (const spider of spiders) {
      if (spider.dead) continue;
      const x = spider.x + ox, y = spider.y + oy;
      if (x < -50 || x > W + 50 || y < -50 || y > H + 50) continue;
      if (spider.crabock) { drawCrabock(spider, x, y); continue; }
      ctx.fillStyle = 'rgba(0, 0, 0, 0.46)';
      ctx.beginPath();
      ctx.ellipse(x, y + 9, 14, 4.5, 0, 0, TAU);
      ctx.fill();
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(spider.facing + Math.PI / 2);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Four pairs of jointed legs scuttle alternately as the spider moves.
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const sy = -6 + i * 4;
          const twitch = Math.sin(spider.walk + i * 1.8 + (side < 0 ? Math.PI : 0)) * 2.5;
          ctx.strokeStyle = spider.venom ? '#293c25' : '#241b2a';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(side * 4, sy);
          ctx.lineTo(side * (11 + twitch * 0.4), sy - 3 + twitch);
          ctx.lineTo(side * 16, sy + 3 + twitch);
          ctx.stroke();
          ctx.strokeStyle = spider.venom ? '#9dcc76' : '#8d6b79';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
      ctx.fillStyle = spider.venom ? '#344f2f' : '#392b3d';
      ctx.beginPath(); ctx.ellipse(0, 3, 8.5, 10, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = spider.venom ? '#83b95a' : '#6d5065';
      ctx.beginPath(); ctx.ellipse(-1.5, 1, 5.8, 7.2, -0.2, 0, TAU); ctx.fill();
      if (spider.venom) {
        ctx.fillStyle = '#daf5a1'; ctx.beginPath(); ctx.arc(-2, 1, 2, 0, TAU); ctx.arc(2, 5, 2.4, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = spider.venom ? '#263b26' : '#312438';
      ctx.beginPath(); ctx.ellipse(0, -6, 6, 5.5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = spider.bite > 0 ? '#ffedaa' : spider.venom ? '#d5ff9a' : '#f49b86';
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.arc(side * 2.8, -8, 1.35, 0, TAU); ctx.fill();
      }
      if (spider.flash > 0) {
        ctx.globalAlpha = clamp(spider.flash / 0.16, 0, 1) * 0.7;
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.ellipse(0, 1, 8.5, 11, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
      if (spider.hp < spider.maxHp) {
        const width = 25, pct = clamp(spider.hp / spider.maxHp, 0, 1);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillRect(x - width / 2, y - 19, width, 3);
        ctx.fillStyle = pct > 0.5 ? '#8ce09a' : '#ff9a7d'; ctx.fillRect(x - width / 2, y - 19, width * pct, 3);
      }
      if (spider.venom && Math.hypot(player.x - spider.x, player.y - spider.y) < 140) {
        ctx.save(); ctx.textAlign = 'center'; ctx.font = '800 9px ui-rounded, system-ui, sans-serif';
        ctx.shadowColor = '#000'; ctx.shadowBlur = 5; ctx.fillStyle = '#c8f3a1';
        ctx.fillText('Venom Spider', x, y - (spider.hp < spider.maxHp ? 27 : 20)); ctx.restore();
      }
    }
  }

  function drawCrabock(crabock, x, y) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(x, y + 11, 19, 6, 0, 0, TAU); ctx.fill();
    ctx.translate(x, y); ctx.rotate(crabock.facing + Math.PI / 2);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const twitch = Math.sin(crabock.walk + i * 1.8 + side) * 2;
        ctx.strokeStyle = '#51465a'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(side * 9, -3 + i * 5);
        ctx.lineTo(side * 17, -5 + i * 5 + twitch); ctx.lineTo(side * 20, i * 5 + twitch); ctx.stroke();
      }
      ctx.fillStyle = '#76617c'; ctx.beginPath(); ctx.ellipse(side * 18, -8, 6, 5, side * 0.35, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ccb0cb'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.fillStyle = crabock.flash > 0 ? '#f5ecf7' : '#716b78';
    ctx.beginPath(); ctx.moveTo(-14, 7); ctx.lineTo(-12, -7); ctx.lineTo(-5, -13);
    ctx.lineTo(7, -12); ctx.lineTo(14, -5); ctx.lineTo(13, 8); ctx.lineTo(0, 12); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#c0a8bf'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.strokeStyle = '#4d4654'; ctx.beginPath(); ctx.moveTo(-7, -8); ctx.lineTo(-2, -3);
    ctx.lineTo(-5, 3); ctx.moveTo(7, -8); ctx.lineTo(3, -2); ctx.lineTo(8, 4); ctx.stroke();
    ctx.fillStyle = '#efbfea'; ctx.fillRect(-7, -10, 3, 2); ctx.fillRect(4, -10, 3, 2);
    ctx.restore();
    if (crabock.hp < crabock.maxHp) {
      ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(x - 18, y - 24, 36, 4);
      ctx.fillStyle = '#ce9fe3'; ctx.fillRect(x - 18, y - 24, 36 * clamp(crabock.hp / crabock.maxHp, 0, 1), 4);
    }
    if (Math.hypot(player.x - crabock.x, player.y - crabock.y) < 130) {
      ctx.save(); ctx.textAlign = 'center'; ctx.font = '800 9px ui-rounded, system-ui, sans-serif';
      ctx.fillStyle = '#efd8f4'; ctx.shadowColor = '#000'; ctx.shadowBlur = 5;
      ctx.fillText('Crabock', x, y - (crabock.hp < crabock.maxHp ? 31 : 22)); ctx.restore();
    }
  }

  function drawMoles(ox, oy) {
    for (const mole of moles) {
      if (mole.dead) continue;
      const x = mole.x + ox;
      const y = mole.y + oy;
      if (x < -70 || x > W + 70 || y < -70 || y > H + 70) continue;

      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.beginPath();
      ctx.ellipse(x + 1, y + 11, 15, 5, 0, 0, TAU);
      ctx.fill();
      if (mole.inWall) {
        // A dusty ring makes it clear that the mole is burrowing through rock.
        ctx.strokeStyle = 'rgba(206, 187, 154, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.ellipse(x, y, 19, 15, mole.drillSpin * 0.1, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.translate(x, y + Math.sin(mole.drillSpin * 0.4) * 1.2);
      ctx.rotate(mole.angle);

      // Little ears and digging paws around a rounded, brown body.
      ctx.fillStyle = '#70503f';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(-8, side * 8, 5, 4.5, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#c99b89';
        ctx.beginPath();
        ctx.ellipse(-8, side * 8, 2.4, 2.2, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#70503f';
      }
      ctx.fillStyle = '#c39b7d';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(2, side * 10, 5.5, 3.2, side * 0.35, 0, TAU);
        ctx.fill();
      }
      const fur = ctx.createRadialGradient(-5, -4, 1, -2, 0, 17);
      fur.addColorStop(0, '#c7a081');
      fur.addColorStop(0.58, '#916d55');
      fur.addColorStop(1, '#5a4034');
      ctx.fillStyle = fur;
      ctx.beginPath();
      ctx.ellipse(-2, 0, 15, 11, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#1c1716';
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.arc(5, side * 5, 1.7, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.arc(5.4, side * 5 - 0.5, 0.55, 0, TAU); ctx.fill();
      }

      // A rotating silver drill for a snout, visible even inside a block.
      const metal = ctx.createLinearGradient(9, -7, 9, 7);
      metal.addColorStop(0, '#f1fafb');
      metal.addColorStop(0.45, '#a8c5cf');
      metal.addColorStop(1, '#506b79');
      ctx.fillStyle = metal;
      ctx.strokeStyle = '#31434a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(10, -7); ctx.lineTo(26, 0); ctx.lineTo(10, 7);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(64, 91, 102, 0.75)';
      ctx.lineWidth = 1.2;
      const shift = (mole.drillSpin * 1.4) % 4;
      for (let i = 0; i < 3; i++) {
        const sx = 11 + i * 4 + shift;
        const half = Math.max(0.5, 6 * (26 - sx) / 16);
        ctx.beginPath(); ctx.moveTo(sx, -half); ctx.lineTo(sx + 2, half * 0.8); ctx.stroke();
      }
      if (mole.flash > 0) {
        ctx.globalAlpha = clamp(mole.flash / 0.16, 0, 1) * 0.7;
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.ellipse(-2, 0, 15, 11, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();

      if (mole.hp < mole.maxHp) {
        const w = mole.r * 1.9;
        const pct = clamp(mole.hp / mole.maxHp, 0, 1);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.fillRect(x - w / 2, y - mole.r - 11, w, 3.4);
        ctx.fillStyle = pct > 0.5 ? '#8ce09a' : pct > 0.25 ? '#ffd166' : '#ff7a7a';
        ctx.fillRect(x - w / 2, y - mole.r - 11, w * pct, 3.4);
      }
      if (Math.hypot(player.x - mole.x, player.y - mole.y) < 110) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = '800 9px ui-rounded, system-ui, sans-serif';
        ctx.fillStyle = '#e4c6aa';
        ctx.shadowColor = '#000'; ctx.shadowBlur = 5;
        ctx.fillText('Drill Mole', x, y - mole.r - (mole.hp < mole.maxHp ? 17 : 9));
        ctx.restore();
      }
    }
  }

  function drawProspectors(ox, oy) {
    for (const prospector of level.prospectors) {
      if (prospector.dead) continue;
      const x = prospector.x + ox;
      const y = prospector.y + oy;
      if (x < -70 || x > W + 70 || y < -70 || y > H + 70) continue;
      const stride = Math.sin(prospector.walk) * 1.7;

      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath(); ctx.ellipse(x + 1, y + 11, 13, 5, 0, 0, TAU); ctx.fill();
      ctx.translate(x, y);

      // Pack and boots give this miner a distinct silhouette from the player.
      ctx.fillStyle = '#59402b';
      ctx.fillRect(-13, -7, 10, 15);
      ctx.strokeStyle = '#a67b46'; ctx.lineWidth = 1.2;
      ctx.strokeRect(-12, -6, 8, 13);
      ctx.fillStyle = '#443329';
      ctx.fillRect(-7, 7 + stride, 5, 6);
      ctx.fillRect(2, 7 - stride, 5, 6);
      ctx.fillStyle = prospector.flash > 0 ? '#f7dfbc' : '#806447';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-8, -7, 16, 17, 5);
      else ctx.rect(-8, -7, 16, 17);
      ctx.fill();
      ctx.fillStyle = '#503d31'; ctx.fillRect(-7, 3, 14, 3);
      ctx.fillStyle = '#e7c16c'; ctx.fillRect(-1, 3, 3, 3);

      // A skeletal miner keeps the hat and pickaxe but has a skull for a face.
      ctx.fillStyle = prospector.charred ? '#5b4b44' : prospector.skeleton ? '#e4dfc7' : '#dfb18c';
      ctx.beginPath(); ctx.arc(0, -10, 7.4, 0, TAU); ctx.fill();
      if (!prospector.skeleton) {
        ctx.fillStyle = '#684a35';
        ctx.beginPath(); ctx.arc(0, -7.8, 5.1, 0.1, Math.PI - 0.1); ctx.fill();
      } else {
        ctx.fillStyle = '#e4dfc7'; ctx.fillRect(-4.5, -7, 9, 4);
        ctx.fillStyle = '#746c58'; ctx.fillRect(-3, -4, 1, 2); ctx.fillRect(0, -4, 1, 2); ctx.fillRect(3, -4, 1, 2);
      }
      ctx.fillStyle = '#241c19';
      ctx.beginPath(); ctx.arc(-2.7, -10.3, prospector.skeleton ? 1.7 : 0.8, 0, TAU); ctx.arc(2.7, -10.3, prospector.skeleton ? 1.7 : 0.8, 0, TAU); ctx.fill();
      ctx.fillStyle = '#563929'; ctx.fillRect(-9.5, -17, 19, 3.4);
      ctx.fillStyle = '#82603d';
      ctx.beginPath();
      ctx.moveTo(-6.5, -17); ctx.lineTo(-5, -22); ctx.lineTo(5, -22); ctx.lineTo(6.5, -17);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#d9ab60'; ctx.fillRect(-5.8, -17.8, 11.6, 1.8);

      // The pickaxe follows the target and swings while mining or attacking.
      const swing = prospector.swingTime > 0 ? Math.sin((1 - prospector.swingTime / 0.3) * Math.PI) * 0.8 : 0;
      ctx.save();
      ctx.translate(3, 0);
      ctx.rotate(prospector.facing + 0.35 - swing);
      ctx.strokeStyle = '#9f7246'; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(17, 0); ctx.stroke();
      ctx.strokeStyle = '#d7e2e8'; ctx.lineWidth = 2.7;
      ctx.beginPath(); ctx.moveTo(16, -7); ctx.quadraticCurveTo(22, 0, 16, 7); ctx.stroke();
      ctx.restore();

      if (prospector.haul.gold + prospector.haul.silver > 0) {
        ctx.fillStyle = prospector.haul.gold ? '#ffdc6a' : '#e9f3f7';
        ctx.beginPath(); ctx.arc(-9, -3, 2, 0, TAU); ctx.fill();
      }
      ctx.restore();

      if (prospector.hp < prospector.maxHp) {
        const width = 25;
        const percent = clamp(prospector.hp / prospector.maxHp, 0, 1);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(x - width / 2, y - 30, width, 3.5);
        ctx.fillStyle = percent > 0.5 ? '#8ce09a' : percent > 0.25 ? '#ffd166' : '#ff7a7a';
        ctx.fillRect(x - width / 2, y - 30, width * percent, 3.5);
      }
      if (Math.hypot(player.x - prospector.x, player.y - prospector.y) < 140) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = '800 9px ui-rounded, system-ui, sans-serif';
        ctx.shadowColor = '#000'; ctx.shadowBlur = 5;
        ctx.fillStyle = prospector.chasing ? '#ff9d85' : '#ead4a8';
        const name = prospector.charred ? 'Charred Skeleton Prospector' : prospector.skeleton ? 'Skeleton Prospector' : 'Prospector';
        ctx.fillText(prospector.chasing ? `${name} !` : name, x, y - (prospector.hp < prospector.maxHp ? 36 : 28));
        ctx.restore();
      }
    }
  }

  function drawPlayer(ox, oy) {
    const x = player.x + ox;
    const y = player.y + oy;
    const blink = state.invuln > 0 && Math.floor(state.invuln * 16) % 2 === 0;

    ctx.save();
    if (blink) ctx.globalAlpha = 0.45;

    // shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 11, 11, 4.6, 0, 0, TAU);
    ctx.fill();

    if (transformActive()) {
      // The Beast is a larger monster, not the miner in a costume.
      drawMagmaBeastBody(x, y);
      ctx.restore();
      return;
    }

    const bob = Math.sin(player.walk) * 1.5;

    ctx.save();
    ctx.translate(x, y + bob);

    // legs
    const legSwing = Math.sin(player.walk) * 3;
    ctx.fillStyle = '#2c3a52';
    ctx.fillRect(-6.5, 4, 4.5, 8 + legSwing * 0.3);
    ctx.fillRect(2, 4, 4.5, 8 - legSwing * 0.3);

    // body
    const body = ctx.createLinearGradient(0, -6, 0, 10);
    body.addColorStop(0, '#6b95d2');
    body.addColorStop(1, '#34507c');
    ctx.fillStyle = body;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-9, -7, 18, 15, 5);
    else ctx.rect(-9, -7, 18, 15);
    ctx.fill();

    drawOutfitOverlay();

    // head
    ctx.fillStyle = player.hurtFlash > 0 ? '#ffb3b3' : '#e9b58d';
    ctx.beginPath();
    ctx.arc(0, -11, 7.5, 0, TAU);
    ctx.fill();

    // helmet
    ctx.fillStyle = '#ffc247';
    ctx.beginPath();
    ctx.arc(0, -12, 8.2, Math.PI, TAU);
    ctx.fill();
    ctx.fillRect(-8.2, -12, 16.4, 3);

    // helmet lamp
    ctx.fillStyle = '#fff6d5';
    ctx.beginPath();
    ctx.arc(player.faceX * 5.5, -10 + player.faceY * 2, 2.6, 0, TAU);
    ctx.fill();

    drawCosmeticHats();
    drawCosmeticFace();

    // Only draw a held tool when one is actually equipped.
    ctx.save();
    ctx.rotate(player.aim + Math.PI / 2);
    if (!equipment[state.tool]) {
      // Empty hands.
    } else if (state.tool === 'sword' && weaponClassOf(equipment.sword) === 'smashing') {
      // Hammer: a short haft capped by a heavy head.
      ctx.strokeStyle = '#8a6a44'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(0, -15); ctx.stroke();
      ctx.fillStyle = ITEMS[equipment.sword.item].color; ctx.strokeStyle = 'rgba(20, 14, 8, 0.85)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.rect(-6.5, -23, 13, 10); ctx.fill(); ctx.stroke();
    } else if (state.tool === 'sword' && weaponClassOf(equipment.sword) === 'piercing') {
      // Spear: a long, slim shaft ending in a point.
      ctx.strokeStyle = '#8a6a44'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(0, -24); ctx.stroke();
      ctx.fillStyle = ITEMS[equipment.sword.item].color; ctx.strokeStyle = 'rgba(20, 14, 8, 0.85)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, -31); ctx.lineTo(-3.4, -23); ctx.lineTo(3.4, -23); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (state.tool === 'sword') {
      const material = ITEMS[equipment.sword.item].material;
      ctx.strokeStyle = ITEMS[equipment.sword.item].color;
      ctx.lineWidth = material === 'stone' ? 5 : 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(0, material === 'bone' ? -13 : -17);
      ctx.stroke();
      ctx.strokeStyle = '#a5763f';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(material === 'stone' ? -1.5 : -3.4, -4);
      ctx.lineTo(material === 'stone' ? 1.5 : 3.4, -4);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#8a6a44';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(0, -15);
      ctx.stroke();
      ctx.strokeStyle = ITEMS[equipment.pickaxe.item].color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-5.5, -16);
      ctx.lineTo(5.5, -16);
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
    ctx.restore();
  }

  // The swing arc, thrown out in the aim direction.
  // Smashing: a square that slams out in front of the player. Piercing: a thin thrust.
  function drawSmashOrThrust(ox, oy, weaponClass, t) {
    ctx.save();
    ctx.translate(player.x + ox, player.y + oy);
    ctx.rotate(state.swingDir);
    ctx.globalAlpha = (1 - t) * 0.85;
    if (weaponClass === 'smashing') {
      const grow = lerp(0.6, 1, Math.min(1, t * 1.6));
      const w = BALANCE.smashReach * grow, h = BALANCE.smashHalfWidth * 2 * grow;
      ctx.fillStyle = 'rgba(255, 200, 120, 0.35)';
      ctx.fillRect(0, -h / 2, w, h);
      ctx.strokeStyle = 'rgba(255, 220, 160, 0.95)'; ctx.lineWidth = 3;
      ctx.strokeRect(0, -h / 2, w, h);
    } else {
      ctx.strokeStyle = 'rgba(235, 246, 255, 0.95)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(BALANCE.pierceReach * Math.min(1, t * 2.2), 0); ctx.stroke();
    }
    ctx.restore();
  }

  function drawSwing(ox, oy) {
    if (state.cooldown <= 0) return;
    if (transformActive()) { drawFistSwing(ox, oy); return; }
    const total = state.tool === 'pickaxe' ? BALANCE.pickaxeCooldown : weaponCooldown(weaponClassOf(equipment.sword));
    const t = 1 - state.cooldown / total;
    if (state.tool === 'sword' && weaponClassOf(equipment.sword) !== 'slashing') {
      drawSmashOrThrust(ox, oy, weaponClassOf(equipment.sword), t);
      return;
    }

    const x = player.x + ox;
    const y = player.y + oy;
    const isSword = state.tool === 'sword';
    const reach = isSword ? BALANCE.swordRange : BALANCE.pickaxeReach;
    const arc = isSword ? BALANCE.swordArc : 0.7;
    const sweep = lerp(-arc, arc, Math.min(1, t * 1.6));

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(state.swingDir + sweep);

    // a bright wedge that fades as the swing lands
    const fade = (1 - t) * 0.8;
    ctx.globalAlpha = fade;
    const grad = ctx.createRadialGradient(0, 0, reach * 0.25, 0, 0, reach);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    grad.addColorStop(0.75, isSword ? 'rgba(214, 236, 255, 0.45)' : 'rgba(255, 205, 120, 0.45)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, reach, -arc * 0.85, arc * 0.85);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = isSword ? 'rgba(235, 246, 255, 0.95)' : 'rgba(255, 215, 140, 0.95)';
    ctx.lineWidth = isSword ? 3.6 : 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, reach * 0.86, -arc * 0.7, arc * 0.7);
    ctx.stroke();
    if (isSword && state.swingDouble) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 237, 209, 0.8)';
      ctx.beginPath(); ctx.arc(0, 0, reach * 0.7, -arc * 0.6, arc * 0.6); ctx.stroke();
    }
    ctx.restore();
  }

  function drawParticles(ox, oy) {
    for (const p of particles) {
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x + ox - p.size / 2, p.y + oy - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  function drawFloaters(ox, oy) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of floaters) {
      const a = clamp(f.life / f.maxLife, 0, 1);
      ctx.globalAlpha = a * a;
      ctx.fillStyle = f.color;
      ctx.font = '800 13px ui-rounded, "Segoe UI Rounded", system-ui, sans-serif';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      ctx.shadowBlur = 5;
      ctx.fillText(f.text, f.x + ox, f.y + oy);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawDarkness(ox, oy) {
    if (!lctx) return;
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.clearRect(0, 0, W, H);

    // The lush oasis and mercury grotto have a little more ambient light,
    // while keeping the same dungeon atmosphere and player lantern.
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = level.isBase ? 'rgba(4, 7, 12, 0.5)'
      : level.id === 'stage9' ? 'rgba(0, 2, 4, 0.97)'
      : level.id === 'stage10' ? 'rgba(7, 3, 14, 0.72)'
      : level.id === 'stage11' ? 'rgba(10, 4, 18, 0.76)'
      : level.id === 'stage12' ? 'rgba(7, 10, 8, 0.78)'
      : level.id === 'stage13' ? 'rgba(8, 11, 6, 0.82)'
      : level.id === 'stage14' ? 'rgba(15, 8, 8, 0.78)'
      : level.id === 'stage15' ? 'rgba(30, 6, 5, 0.8)'
      : level.id === 'stage16' ? 'rgba(24, 6, 3, 0.84)'
      : level.id === 'stage19' ? 'rgba(10, 6, 6, 0.25)'
      : level.id === 'stage20' ? 'rgba(12, 6, 6, 0.3)'
      : level.id === 'stage21' ? 'rgba(8, 6, 4, 0.35)'
      : level.id === 'stage18' ? 'rgba(48, 16, 10, 0.7)'
      : level.id === 'stage17' ? 'rgba(38, 16, 8, 0.82)'
      : level.id === 'stage6' ? 'rgba(3, 12, 10, 0.7)'
      : level.id === 'special' ? 'rgba(3, 9, 13, 0.76)'
      : 'rgba(3, 5, 10, 0.88)';
    lctx.fillRect(0, 0, W, H);

    lctx.globalCompositeOperation = 'destination-out';
    punch(player.x + ox, player.y + oy, level.id === 'stage9' ? 245 : 320, 0.95);
    if (level.pedestal) punch(level.pedestal.x + ox, level.pedestal.y + oy, 210, 0.5);
    if (magmaWarden && !magmaWarden.dead && level.id === 'stage20') punch(magmaWarden.x + ox, magmaWarden.y + oy, 300, 0.85);
    if (level.golemShrine) punch(level.golemShrine.x + ox, level.golemShrine.y + oy, 180, 0.48);
    for (const d of level.decor) {
      if (d.kind === 'lantern') punch(d.x + ox, d.y - 7 + oy, 165, 0.72);
      else if (d.kind === 'crystal') punch(d.x + ox, d.y - 8 + oy, 90, 0.3);
    }
    for (const ghost of ghosts) if (!ghost.dead) punch(ghost.x + ox, ghost.y + oy, 85, 0.4);
    for (const lift of level.elevators) {
      const ready = !!levels.stage7 && (level.id === 'stage7' || level.id === 'home');
      punch(lift.x + ox, lift.y - 8 + oy, 110, state.elevatorUnlocked || ready ? 0.55 : 0.3);
    }
    if (level.stairsDown && !isCoveredExit(level, level.stairsDown.tx, level.stairsDown.ty))
      punch((level.stairsDown.tx + 0.5) * TS + ox, (level.stairsDown.ty + 0.5) * TS + oy, 130, 0.6);

    ctx.drawImage(lightCanvas, 0, 0);
  }

  function punch(cx, cy, radius, strength) {
    if (cx + radius < 0 || cy + radius < 0 || cx - radius > W || cy - radius > H) return;
    const g = lctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    g.addColorStop(0, `rgba(0, 0, 0, ${strength})`);
    g.addColorStop(0.35, `rgba(0, 0, 0, ${strength * 0.9})`);
    g.addColorStop(0.62, `rgba(0, 0, 0, ${strength * 0.5})`);
    g.addColorStop(0.85, `rgba(0, 0, 0, ${strength * 0.15})`);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    lctx.fillStyle = g;
    lctx.beginPath();
    lctx.arc(cx, cy, radius, 0, TAU);
    lctx.fill();
  }

  function drawGlow(ox, oy) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const px = player.x + ox;
    const py = player.y + oy;
    const g = ctx.createRadialGradient(px, py, 8, px, py, 250);
    g.addColorStop(0, 'rgba(255, 200, 115, 0.16)');
    g.addColorStop(0.5, 'rgba(255, 175, 85, 0.055)');
    g.addColorStop(1, 'rgba(255, 175, 85, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, 250, 0, TAU);
    ctx.fill();

    for (const d of level.decor) {
      if (d.kind !== 'lantern') continue;
      const x = d.x + ox;
      const y = d.y - 7 + oy;
      if (x + 110 < 0 || y + 110 < 0 || x - 110 > W || y - 110 > H) continue;
      const flicker = 0.85 + Math.sin(state.time * 5.5 + (d.phase || 0)) * 0.15;
      const pg = ctx.createRadialGradient(x, y, 2, x, y, 110);
      pg.addColorStop(0, `rgba(255, 190, 100, ${0.2 * flicker})`);
      pg.addColorStop(1, 'rgba(255, 190, 100, 0)');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(x, y, 110, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPoisonEffects(ox, oy) {
    const marked = [...slimes, ...moles, ...spiders, ...golems, ...level.prospectors,
      ...graveDiggers, ...infectedSkeletons, ...(warden ? [warden] : []), ...(magmaWarden ? [magmaWarden] : [])];
    if (state.poisonTime > 0) marked.push({ x: player.x, y: player.y, r: BALANCE.playerRadius, poisonTime: state.poisonTime });
    ctx.save();
    for (const enemy of marked) {
      if (enemy.dead || !(enemy.poisonTime > 0)) continue;
      const x = enemy.x + ox, y = enemy.y + oy, r = enemy.r;
      if (x < -70 || y < -80 || x > W + 70 || y > H + 80) continue;
      ctx.strokeStyle = 'rgba(170, 229, 108, 0.7)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(x, y + r * 0.55, r + 5, (r + 5) * 0.38, 0, 0, TAU); ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const phase = (state.time * 0.8 + i / 3) % 1;
        ctx.fillStyle = `rgba(189, 249, 131, ${0.7 * (1 - phase)})`;
        ctx.beginPath(); ctx.arc(x + Math.sin(i * 2.6 + state.time * 2) * (r * 0.7), y - r * 0.4 - phase * (r + 17), 2.1, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawDynamites(ox, oy) {
    for (const dynamite of level.dynamites) {
      const progress = clamp((dynamite.age - BALANCE.dynamiteFlight) / BALANCE.dynamiteFuse, 0, 1);
      const tx = Math.floor(dynamite.targetX / TS);
      const ty = Math.floor(dynamite.targetY / TS);
      const targetX = tx * TS + ox;
      const targetY = ty * TS + oy;
      const pulse = 0.16 + 0.12 * Math.abs(Math.sin(dynamite.age * 12));
      ctx.save();
      // The dashed outline shows each bomb's actual tile-ring blast radius.
      ctx.fillStyle = `rgba(255, 55, 34, ${pulse})`;
      ctx.fillRect(targetX, targetY, TS, TS);
      ctx.strokeStyle = 'rgba(255, 111, 74, 0.9)'; ctx.lineWidth = 1.6;
      ctx.strokeRect(targetX + 1, targetY + 1, TS - 2, TS - 2);
      ctx.strokeStyle = 'rgba(255, 111, 74, 0.28)'; ctx.lineWidth = 1;
      ctx.setLineDash([5, 7]);
      const rings = dynamite.skeleton ? 2 : 4;
      ctx.strokeRect(targetX - rings * TS, targetY - rings * TS, (rings * 2 + 1) * TS, (rings * 2 + 1) * TS);
      ctx.setLineDash([]);

      const flight = clamp(dynamite.age / BALANCE.dynamiteFlight, 0, 1);
      const x = dynamite.x + ox;
      const y = dynamite.y + oy - Math.sin(flight * Math.PI) * 20;
      ctx.translate(x, y);
      ctx.rotate(-0.3 + flight * 0.8);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath(); ctx.ellipse(1, 6, 7, 3, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#a62625';
      ctx.fillRect(-7, -5, 14, 9);
      ctx.fillStyle = '#e64b36'; ctx.fillRect(-6, -4, 12, 3);
      ctx.fillStyle = '#75201c'; ctx.fillRect(-2, -5, 3, 9);
      ctx.strokeStyle = '#c4a579'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(6, -4); ctx.quadraticCurveTo(9, -9, 11, -9); ctx.stroke();
      ctx.fillStyle = progress > 0.65 ? '#fff5b3' : '#ffd15f';
      ctx.beginPath(); ctx.arc(11, -9, 2 + progress, 0, TAU); ctx.fill();
      ctx.restore();
    }

    for (const zone of level.fireZones || []) {
      const flicker = 0.7 + 0.3 * Math.sin((zone.age || 0) * 14);
      const fade = clamp((zone.duration - zone.age) / 0.6, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.55 * fade * flicker;
      ctx.fillStyle = '#ff6a1a';
      ctx.fillRect((zone.tx - 1) * TS + ox, (zone.ty - 1) * TS + oy, 3 * TS, 3 * TS);
      ctx.restore();
    }
    for (const explosion of level.explosions) {
      const t = clamp(explosion.age / explosion.duration, 0, 1);
      const x = explosion.x + ox;
      const y = explosion.y + oy;
      const radius = 18 + t * (explosion.skeleton ? 56 : 100);
      ctx.save();
      ctx.globalAlpha = Math.pow(1 - t, 1.4);
      const glow = ctx.createRadialGradient(x, y, 1, x, y, radius);
      glow.addColorStop(0, '#fff8d0');
      glow.addColorStop(0.28, '#ffd06b');
      glow.addColorStop(0.62, '#fa6b35');
      glow.addColorStop(1, 'rgba(212, 60, 30, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(x, y, radius, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ffe8a1'; ctx.lineWidth = 3 * (1 - t) + 1;
      ctx.beginPath(); ctx.arc(x, y, radius * 0.8, 0, TAU); ctx.stroke();
      ctx.restore();
    }
  }

  function drawMelterBursts(ox, oy) {
    for (const fire of melterBursts) {
      const t = clamp(fire.age / fire.duration, 0, 1);
      const envelope = t < 0.16 ? t / 0.16 : Math.pow((1 - t) / 0.84, 0.6);
      if (envelope <= 0) continue;
      const x = fire.x + ox;
      const y = fire.y + oy;
      const height = 96 * envelope * (0.94 + Math.sin(fire.age * 30) * 0.06);
      const width = 36 * (0.45 + envelope * 0.55);
      const lean = Math.sin(fire.age * 18) * width * 0.15;

      ctx.save();
      ctx.globalAlpha = envelope;
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(x, y - height * 0.4, 0, x, y - height * 0.4, Math.max(1, height * 1.15));
      glow.addColorStop(0, 'rgba(255, 167, 42, 0.38)');
      glow.addColorStop(1, 'rgba(255, 75, 12, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y - height * 0.4, Math.max(1, height * 1.15), 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';

      // Three curved tongues make the burst feel like flame, not a flat flash.
      const tongue = (w, h, color, sway) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x - w * 0.48, y + 2);
        ctx.bezierCurveTo(x - w * 0.72, y - h * 0.28, x - w * 0.44, y - h * 0.57, x + sway, y - h);
        ctx.bezierCurveTo(x + w * 0.16, y - h * 0.6, x + w * 0.72, y - h * 0.4, x + w * 0.47, y + 2);
        ctx.quadraticCurveTo(x, y + 7, x - w * 0.48, y + 2);
        ctx.fill();
      };
      tongue(width, height, '#e84b1b', lean);
      tongue(width * 0.74, height * 0.76, '#ff9a26', -lean * 0.6);
      tongue(width * 0.4, height * 0.48, '#fff0a0', lean * 0.3);

      for (let i = 0; i < 9; i++) {
        const s = (fire.age * 0.85 + i / 9) % 1;
        const sx = x + (i - 4) * 5 + Math.sin(s * 8 + i) * 5;
        const sy = y - s * (height + 20);
        ctx.globalAlpha = envelope * (1 - s);
        ctx.fillStyle = i % 2 ? '#ffd76d' : '#ff8c33';
        ctx.fillRect(sx, sy, 2.5, 2.5);
      }
      ctx.restore();
    }
  }

  function drawPickups(ox, oy) {
    for (const p of level.pickups) {
      if (p.phase === 'flying' && p.age < p.delay) continue;
      const x = p.x + ox;
      const y = p.y + oy + (p.phase === 'ground' ? Math.sin(state.time * 4) * 2 : 0);
      const end = p.phase === 'flying'
        ? clamp((p.age - p.delay - PICKUP_RISE_TIME) / PICKUP_FLIGHT_TIME, 0, 1) : 0;
      const scale = 1 - end * 0.2;
      const color = ITEMS[p.item].color;

      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.globalAlpha = 0.48;
      const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 19);
      glow.addColorStop(0, color);
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 5;
      ctx.strokeStyle = 'rgba(26, 25, 27, 0.85)';
      ctx.lineWidth = 1.5;
      if (ITEMS[p.item].isCreature) {
        // A small pink axolotl with feathery gills, not an ore-shaped gem.
        ctx.strokeStyle = '#d77595'; ctx.lineWidth = 2;
        for (const side of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(side * 7, -1); ctx.lineTo(side * 13, -6);
          ctx.moveTo(side * 8, 1); ctx.lineTo(side * 14, 1);
          ctx.moveTo(side * 7, 3); ctx.lineTo(side * 12, 7); ctx.stroke();
        }
        ctx.fillStyle = '#f4a8bd';
        ctx.beginPath(); ctx.ellipse(0, 0, 9, 7, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#8c536b'; ctx.lineWidth = 1; ctx.stroke();
        ctx.shadowBlur = 0; ctx.fillStyle = '#4e3442';
        ctx.beginPath(); ctx.arc(-3.5, -1, 1, 0, TAU); ctx.arc(3.5, -1, 1, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#b96d88'; ctx.beginPath(); ctx.moveTo(-2, 3); ctx.quadraticCurveTo(0, 4.5, 2, 3); ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.beginPath();
        if (ITEMS[p.item].isIngot) {
          ctx.moveTo(-9, 5); ctx.lineTo(-6, -4); ctx.lineTo(6, -4); ctx.lineTo(9, 5);
        } else if (ITEMS[p.item].isCoin) {
          ctx.arc(0, 0, 8, 0, TAU);
        } else if (ITEMS[p.item].isPolished) {
          ctx.moveTo(-9, -3); ctx.lineTo(-5, -8); ctx.lineTo(5, -8);
          ctx.lineTo(9, -3); ctx.lineTo(0, 9); ctx.closePath();
        } else {
          ctx.moveTo(0, -9); ctx.lineTo(8, -4); ctx.lineTo(7, 4);
          ctx.lineTo(1, 8); ctx.lineTo(-7, 5); ctx.lineTo(-8, -3);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0;
        if (ITEMS[p.item].isPolished) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(-9, -3); ctx.lineTo(9, -3); ctx.moveTo(-4, -8); ctx.lineTo(0, 9); ctx.lineTo(4, -8); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        if (ITEMS[p.item].isIngot) ctx.fillRect(-5, -3, 10, 2);
        else {
          ctx.beginPath();
          ctx.moveTo(-4, -4); ctx.lineTo(0, -7); ctx.lineTo(3, -4); ctx.lineTo(-1, -2);
          ctx.closePath(); ctx.fill();
        }
      }
      if (p.count > 1) {
        ctx.font = '800 10px ui-rounded, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#fff5df';
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 4;
        ctx.fillText('×' + p.count, 9, 8);
      }
      ctx.restore();
    }
  }

  function drawReticle() {
    if (!pointer.inside || state.mode !== 'playing') return;
    const x = pointer.x;
    const y = pointer.y;
    const ok = state.tool === 'pickaxe' && equipment.pickaxe ? !!pickaxeTarget() : false;
    ctx.save();
    ctx.strokeStyle = ok ? 'rgba(255, 205, 110, 0.9)' : 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 12, y); ctx.lineTo(x - 8, y);
    ctx.moveTo(x + 8, y); ctx.lineTo(x + 12, y);
    ctx.moveTo(x, y - 12); ctx.lineTo(x, y - 8);
    ctx.moveTo(x, y + 8); ctx.lineTo(x, y + 12);
    ctx.stroke();
    ctx.restore();
  }

  function drawVignette() {
    const v = ctx.createRadialGradient(
      W / 2, H / 2, Math.min(W, H) * 0.34,
      W / 2, H / 2, Math.max(W, H) * 0.78
    );
    v.addColorStop(0, 'rgba(0, 0, 0, 0)');
    v.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }

  /* ------------------------------------------------------------ game flow */

  /* ------------------------------------------------------- home screen */

  function howtoVisible() {
    return !!el.howto && !el.howto.classList.contains('is-hidden');
  }

  function openHowto() {
    if (!el.howto) return;
    el.howto.classList.remove('is-hidden');
    if (el.howtoClose && el.howtoClose.focus) el.howtoClose.focus({ preventScroll: true });
  }

  function closeHowto() {
    if (!howtoVisible()) return;
    el.howto.classList.add('is-hidden');
    if (el.howtoOpen && el.howtoOpen.focus) el.howtoOpen.focus({ preventScroll: true });
  }

  // The logo and screenshot live in assets/. Until those files are dropped in,
  // the slot marks itself missing and the CSS-drawn placeholder shows instead,
  // so the title screen never displays a broken image.
  function watchArtwork(img) {
    if (!img || !img.addEventListener) return;
    const markMissing = () => {
      if (img.parentElement) img.parentElement.classList.add('is-missing');
    };
    img.addEventListener('error', markMissing);
    if (img.complete === true && img.naturalWidth === 0) markMissing();
  }

  function primeHomeArtwork() {
    watchArtwork(el.homeLogo);
    watchArtwork(el.homeShot);
  }

  /* ----------------------------------------------------------- accounts
     A local-only account: a username, a salted PBKDF2 password hash and the
     date it was made, kept in localStorage on this device. There is no server,
     so nothing is verified anywhere else and two devices keep separate books. */

  const ACCOUNT_STORE_KEY = 'cuddly-train.accounts.v1';
  const ACCOUNT_SESSION_KEY = 'cuddly-train.session.v1';
  const ACCOUNT_ITERATIONS = 5000;
  const ACCOUNT_NAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
  const ACCOUNT_MIN_PASSWORD = 8;

  // Set js/cloud-config.js to switch from browser-only accounts to the real
  // server (server/worker.mjs). Empty url = local accounts, exactly as before.
  const cloudConfig = (typeof window !== 'undefined' && window.MINING_CLOUD) || {};
  const CLOUD_URL = String(cloudConfig.url || '').replace(/\/+$/, '');
  const CLOUD_SESSION_KEY = 'cuddly-train.cloud-session.v1';

  let account = null;          // { id, username, createdAt } while signed in
  // Cloud save cache for the signed-in account: { text, savedAt } or null.
  // cloudSaveOwner records whose save it is, so a sign-out or a different
  // account never shows the previous player's save.
  let cloudSlots = [null, null, null]; // per slot: { text, savedAt } or null
  let cloudSaveOwner = null;
  let continueBusy = false;
  let saveExitBusy = false;
  let accountMode = 'signin';  // 'signin' | 'create'
  let saveDeleteArmed = false;
  let cloudToken = null;
  let accountBusy = false;
  let profileBusy = false;

  function cloudEnabled() {
    return !!CLOUD_URL;
  }

  const ROTR = (value, bits) => (value >>> bits) | (value << (32 - bits));

  function utf8Bytes(text) {
    const source = String(text);
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(source);
    const out = [];
    for (let i = 0; i < source.length; i++) {
      let code = source.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff && i + 1 < source.length) {
        const next = source.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
          i++;
        }
      }
      if (code < 0x80) out.push(code);
      else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
    return new Uint8Array(out);
  }

  const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  function sha256(bytes) {
    const state = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    const padded = new Uint8Array((((bytes.length + 9) + 63) >> 6) << 6);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const paddedView = new DataView(padded.buffer);
    const bitLength = bytes.length * 8;
    paddedView.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000));
    paddedView.setUint32(padded.length - 4, bitLength >>> 0);

    const w = new Uint32Array(64);
    for (let offset = 0; offset < padded.length; offset += 64) {
      for (let i = 0; i < 16; i++) w[i] = paddedView.getUint32(offset + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = ROTR(w[i - 15], 7) ^ ROTR(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = ROTR(w[i - 2], 17) ^ ROTR(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = state[0], b = state[1], c = state[2], d = state[3];
      let e = state[4], f = state[5], g = state[6], h = state[7];
      for (let i = 0; i < 64; i++) {
        const s1 = ROTR(e, 6) ^ ROTR(e, 11) ^ ROTR(e, 25);
        const choose = (e & f) ^ (~e & g);
        const t1 = (h + s1 + choose + SHA256_K[i] + w[i]) >>> 0;
        const s0 = ROTR(a, 2) ^ ROTR(a, 13) ^ ROTR(a, 22);
        const majority = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (s0 + majority) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      state[0] = (state[0] + a) >>> 0; state[1] = (state[1] + b) >>> 0;
      state[2] = (state[2] + c) >>> 0; state[3] = (state[3] + d) >>> 0;
      state[4] = (state[4] + e) >>> 0; state[5] = (state[5] + f) >>> 0;
      state[6] = (state[6] + g) >>> 0; state[7] = (state[7] + h) >>> 0;
    }
    const digest = new Uint8Array(32);
    const digestView = new DataView(digest.buffer);
    for (let i = 0; i < 8; i++) digestView.setUint32(i * 4, state[i]);
    return digest;
  }

  function hmacSha256(key, message) {
    let block = key.length > 64 ? sha256(key) : key;
    const inner = new Uint8Array(64 + message.length);
    const outer = new Uint8Array(64 + 32);
    for (let i = 0; i < 64; i++) {
      const byte = i < block.length ? block[i] : 0;
      inner[i] = byte ^ 0x36;
      outer[i] = byte ^ 0x5c;
    }
    inner.set(message, 64);
    outer.set(sha256(inner), 64);
    return sha256(outer);
  }

  function pbkdf2Sha256(password, salt, iterations) {
    const salted = new Uint8Array(salt.length + 4);
    salted.set(salt);
    new DataView(salted.buffer).setUint32(salt.length, 1); // single 32-byte block
    let u = hmacSha256(password, salted);
    const result = u.slice();
    for (let round = 1; round < iterations; round++) {
      u = hmacSha256(password, u);
      for (let i = 0; i < 32; i++) result[i] ^= u[i];
    }
    return result;
  }

  function bytesToHex(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }

  function hexToBytes(text) {
    const clean = String(text).replace(/[^0-9a-f]/gi, '');
    const out = new Uint8Array(Math.floor(clean.length / 2));
    for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    return out;
  }

  function randomSaltHex() {
    const bytes = new Uint8Array(16);
    const provider = typeof window !== 'undefined' && window.crypto;
    if (provider && provider.getRandomValues) provider.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return bytesToHex(bytes);
  }

  function hashPassword(password, saltHex) {
    return bytesToHex(pbkdf2Sha256(utf8Bytes(password), hexToBytes(saltHex), ACCOUNT_ITERATIONS));
  }

  function storageAvailable() {
    return !!window.localStorage;
  }

  function readAccountStore() {
    if (!storageAvailable()) return [];
    try {
      const raw = window.localStorage.getItem(ACCOUNT_STORE_KEY);
      if (!raw) return [];
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) return [];
      return list.filter((entry) => entry && typeof entry.username === 'string' &&
        typeof entry.salt === 'string' && typeof entry.hash === 'string');
    } catch (err) {
      return [];
    }
  }

  function writeAccountStore(list) {
    if (!storageAvailable()) throw new Error('Browser storage is unavailable, so accounts cannot be saved.');
    window.localStorage.setItem(ACCOUNT_STORE_KEY, JSON.stringify(list));
  }

  function findAccountRecord(list, username) {
    const wanted = String(username).toLowerCase();
    return list.find((entry) => entry.username.toLowerCase() === wanted) || null;
  }

  function publicAccount(record) {
    return { id: record.id, username: record.username, createdAt: record.createdAt };
  }

  function rememberSession() {
    try {
      if (!storageAvailable()) return;
      if (account) window.localStorage.setItem(ACCOUNT_SESSION_KEY, JSON.stringify({ id: account.id }));
      else window.localStorage.removeItem(ACCOUNT_SESSION_KEY);
    } catch (err) { /* a forgotten session just means signing in again */ }
  }

  function restoreAccountSession() {
    if (cloudEnabled()) {
      const saved = readCloudSession();
      if (saved) {
        cloudToken = saved.token;
        account = { ...saved.user, cloud: true };
        refreshAccountUI();
        validateCloudSession();
      }
      return;
    }
    try {
      if (!storageAvailable()) return;
      const raw = window.localStorage.getItem(ACCOUNT_SESSION_KEY);
      if (!raw) return;
      const session = JSON.parse(raw);
      const record = readAccountStore().find((entry) => entry.id === session.id);
      if (record) account = publicAccount(record);
      else window.localStorage.removeItem(ACCOUNT_SESSION_KEY);
    } catch (err) {
      try { window.localStorage.removeItem(ACCOUNT_SESSION_KEY); } catch (ignored) { /* stay signed out */ }
    }
  }

  function validateNewCredentials(username, password, confirmation) {
    if (!ACCOUNT_NAME_PATTERN.test(username)) return 'Use 3–16 letters, numbers or underscores for the username.';
    if (String(password).length < ACCOUNT_MIN_PASSWORD) return `Passwords need at least ${ACCOUNT_MIN_PASSWORD} characters.`;
    if (confirmation !== undefined && password !== confirmation) return 'The two passwords do not match.';
    return '';
  }

  function createAccount(username, password, confirmation) {
    const name = String(username || '').trim();
    const problem = validateNewCredentials(name, String(password || ''), String(confirmation || ''));
    if (problem) return { ok: false, error: problem };
    const list = readAccountStore();
    if (findAccountRecord(list, name)) return { ok: false, error: 'That username is already taken on this device.' };
    const salt = randomSaltHex();
    const record = {
      id: `acct_${Date.now().toString(36)}_${salt.slice(0, 8)}`,
      username: name,
      salt,
      hash: hashPassword(String(password), salt),
      iterations: ACCOUNT_ITERATIONS,
      createdAt: new Date().toISOString(),
    };
    try {
      writeAccountStore([...list, record]);
    } catch (err) {
      return { ok: false, error: err.message };
    }
    account = publicAccount(record);
    rememberSession();
    refreshAccountUI();
    return { ok: true, account: publicAccount(record) };
  }

  function signIn(username, password) {
    const name = String(username || '').trim();
    if (!name || !password) return { ok: false, error: 'Enter your username and password.' };
    const list = readAccountStore();
    const record = findAccountRecord(list, name);
    if (!record) return { ok: false, error: 'No account with that username on this device.' };
    if (hashPassword(String(password), record.salt) !== record.hash) {
      return { ok: false, error: 'That password does not match.' };
    }
    account = publicAccount(record);
    rememberSession();
    refreshAccountUI();
    return { ok: true, account: publicAccount(record) };
  }

  async function signOutAccount() {
    if (cloudEnabled() && cloudToken) {
      try {
        await cloudRequest('/logout', { method: 'POST' });
      } catch (err) {
        // The local session is dropped either way; a dead server should not
        // trap the player in a signed-in state.
      }
      cloudToken = null;
      saveCloudSession(null);
    }
    account = null;
    rememberSession();
    closeProfile();
    refreshAccountUI();
    return true;
  }

  function renameAccount(username) {
    if (!account) return { ok: false, error: 'Sign in first.' };
    const name = String(username || '').trim();
    if (!ACCOUNT_NAME_PATTERN.test(name)) return { ok: false, error: 'Use 3–16 letters, numbers or underscores.' };
    const list = readAccountStore();
    const clash = findAccountRecord(list, name);
    if (clash && clash.id !== account.id) return { ok: false, error: 'That username is already taken on this device.' };
    const record = list.find((entry) => entry.id === account.id);
    if (!record) return { ok: false, error: 'That account is no longer stored here.' };
    record.username = name;
    try {
      writeAccountStore(list);
    } catch (err) {
      return { ok: false, error: err.message };
    }
    account.username = name;
    refreshAccountUI();
    return { ok: true };
  }

  function deleteAccount(password) {
    if (!account) return { ok: false, error: 'Sign in first.' };
    const list = readAccountStore();
    const record = list.find((entry) => entry.id === account.id);
    if (!record) return { ok: false, error: 'That account is no longer stored here.' };
    if (hashPassword(String(password || ''), record.salt) !== record.hash) {
      return { ok: false, error: 'That password does not match.' };
    }
    try {
      writeAccountStore(list.filter((entry) => entry.id !== account.id));
    } catch (err) {
      return { ok: false, error: err.message };
    }
    account = null;
    rememberSession();
    refreshAccountUI();
    closeProfile();
    return { ok: true };
  }


  /* ------------------------------------------------- cloud accounts
     Real, server-side accounts. Everything below is dormant until
     js/cloud-config.js holds a Worker URL; the local system above keeps
     working as the offline fallback. */

  function readCloudSession() {
    try {
      if (!storageAvailable()) return null;
      const raw = window.localStorage.getItem(CLOUD_SESSION_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved.token !== 'string' || !saved.user || typeof saved.user.username !== 'string') return null;
      return saved;
    } catch (err) {
      return null;
    }
  }

  function saveCloudSession(token, user) {
    try {
      if (!storageAvailable()) return;
      if (token && user) window.localStorage.setItem(CLOUD_SESSION_KEY, JSON.stringify({ token, user }));
      else window.localStorage.removeItem(CLOUD_SESSION_KEY);
    } catch (err) { /* the session simply will not survive a refresh */ }
  }

  async function cloudRequest(path, options = {}) {
    const send = typeof window !== 'undefined' && window.fetch ? window.fetch.bind(window) : null;
    if (!send) throw new Error('This browser cannot reach the account server.');
    let response;
    try {
      response = await send(`${CLOUD_URL}${path}`, {
        method: options.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(cloudToken ? { Authorization: `Bearer ${cloudToken}` } : {}),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch (err) {
      throw new Error('Could not reach the account server. Check your connection and try again.');
    }
    let data = null;
    try {
      data = await response.json();
    } catch (err) {
      data = null;
    }
    if (!response.ok) {
      const error = new Error((data && data.error) || `The account server answered ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async function cloudSignUp(username, password) {
    const data = await cloudRequest('/signup', { method: 'POST', body: { username, password } });
    cloudToken = data.token;
    saveCloudSession(data.token, data.user);
    account = { ...data.user, cloud: true };
    refreshAccountUI();
    return { ok: true, account };
  }

  async function cloudSignIn(username, password) {
    const data = await cloudRequest('/login', { method: 'POST', body: { username, password } });
    cloudToken = data.token;
    saveCloudSession(data.token, data.user);
    account = { ...data.user, cloud: true };
    refreshAccountUI();
    return { ok: true, account };
  }

  async function cloudRename(username) {
    const data = await cloudRequest('/me', { method: 'PATCH', body: { username } });
    account = { ...account, username: data.user.username };
    saveCloudSession(cloudToken, data.user);
    refreshAccountUI();
    return data.user;
  }

  async function cloudDelete(password) {
    await cloudRequest('/me', { method: 'DELETE', body: { password } });
    cloudToken = null;
    saveCloudSession(null);
    account = null;
    refreshAccountUI();
    closeProfile();
  }

  async function validateCloudSession() {
    try {
      const data = await cloudRequest('/me');
      account = { ...data.user, cloud: true };
      saveCloudSession(cloudToken, data.user);
      refreshAccountUI();
      if (profileVisible()) refreshProfile();
    } catch (err) {
      if (err.status === 401) {
        cloudToken = null;
        saveCloudSession(null);
        account = null;
        refreshAccountUI();
      }
      // Any other failure (offline, server down) keeps the cached profile.
    }
  }

  function refreshAccountCopy() {
    if (!el.accountTagline) return;
    el.accountTagline.textContent = cloudEnabled()
      ? 'Your account works on any device. Just a username and password — no email, no personal details.'
      : 'A username is all we ask for. Accounts stay in this browser — no email, no personal details, nothing sent anywhere.';
  }

  function setAccountBusy(busy) {
    accountBusy = !!busy;
    if (!el.accountSubmit) return;
    el.accountSubmit.disabled = !!busy;
    el.accountSubmit.textContent = busy
      ? 'Working…'
      : accountMode === 'create' ? 'Create account' : 'Sign in';
  }

  function setProfileBusy(busy) {
    profileBusy = !!busy;
    for (const node of [el.profileSaveName, el.profileDeleteConfirm, el.profileSignout, el.profileDeleteCancel]) {
      if (node) node.disabled = !!busy;
    }
    if (el.profileSaveName) el.profileSaveName.textContent = busy ? 'Working…' : 'Save';
  }

  /* --------------------------------------------------- account screens */

  function accountPanelVisible() {
    return !!el.accountPanel && !el.accountPanel.classList.contains('is-hidden');
  }

  function profileVisible() {
    return !!el.profilePanel && !el.profilePanel.classList.contains('is-hidden');
  }

  function setAccountMessage(message, isError) {
    if (!el.accountMessage) return;
    el.accountMessage.textContent = message || '';
    el.accountMessage.classList.toggle('is-error', !!isError);
  }

  function setProfileMessage(message, isError) {
    if (!el.profileMessage) return;
    el.profileMessage.textContent = message || '';
    el.profileMessage.classList.toggle('is-error', !!isError);
  }

  function refreshAccountUI() {
    syncAchievementAccount();
    syncCloudSaveCache();
    if (!el.accountOpen) return;
    const signedIn = !!account;
    el.accountOpen.classList.toggle('is-signed-out', !signedIn);
    el.accountOpen.setAttribute('aria-label', signedIn ? 'Open your profile' : 'Sign in or create an account');
    if (el.accountLabel) el.accountLabel.textContent = signedIn ? account.username : 'Sign in';
    if (el.accountAvatar) el.accountAvatar.textContent = signedIn ? account.username.charAt(0).toUpperCase() : '?';
  }

  function applyAccountMode() {
    const creating = accountMode === 'create';
    if (el.accountTitle) el.accountTitle.textContent = creating ? 'Create account' : 'Sign in';
    if (el.accountSubmit) el.accountSubmit.textContent = creating ? 'Create account' : 'Sign in';
    if (el.accountConfirmRow) el.accountConfirmRow.classList.toggle('is-hidden', !creating);
    if (el.accountPassword) el.accountPassword.setAttribute('autocomplete', creating ? 'new-password' : 'current-password');
    if (el.accountTabSignin) {
      el.accountTabSignin.classList.toggle('is-active', !creating);
      el.accountTabSignin.setAttribute('aria-selected', String(!creating));
    }
    if (el.accountTabCreate) {
      el.accountTabCreate.classList.toggle('is-active', creating);
      el.accountTabCreate.setAttribute('aria-selected', String(creating));
    }
  }

  function openAccountPanel() {
    if (account) return openProfile();
    if (!el.accountPanel) return;
    accountMode = 'signin';
    applyAccountMode();
    refreshAccountCopy();
    setAccountMessage('', false);
    if (el.accountUsername) el.accountUsername.value = '';
    if (el.accountPassword) el.accountPassword.value = '';
    if (el.accountConfirm) el.accountConfirm.value = '';
    el.accountPanel.classList.remove('is-hidden');
    if (el.accountUsername && el.accountUsername.focus) el.accountUsername.focus({ preventScroll: true });
  }

  function closeAccountPanel() {
    if (!accountPanelVisible()) return;
    el.accountPanel.classList.add('is-hidden');
    if (el.accountOpen && el.accountOpen.focus) el.accountOpen.focus({ preventScroll: true });
  }

  async function submitAccountForm(event) {
    if (event && event.preventDefault) event.preventDefault();
    if (accountBusy) return { ok: false, error: 'Still working on the last attempt.' };
    const username = el.accountUsername ? el.accountUsername.value : '';
    const password = el.accountPassword ? el.accountPassword.value : '';
    const confirmation = el.accountConfirm ? el.accountConfirm.value : '';
    if (accountMode === 'create') {
      const problem = validateNewCredentials(
        String(username || '').trim(), String(password || ''), String(confirmation || ''),
      );
      if (problem) {
        setAccountMessage(problem, true);
        return { ok: false, error: problem };
      }
    }
    setAccountBusy(true);
    try {
      const result = cloudEnabled()
        ? (accountMode === 'create'
          ? await cloudSignUp(username, password)
          : await cloudSignIn(username, password))
        : (accountMode === 'create'
          ? createAccount(username, password, confirmation)
          : signIn(username, password));
      if (!result.ok) {
        setAccountMessage(result.error, true);
        if (el.accountPassword) el.accountPassword.value = '';
        return result;
      }
      setAccountMessage('', false);
      closeAccountPanel();
      openProfile();
      return result;
    } catch (err) {
      const result = { ok: false, error: err.message || 'Could not reach the account server.' };
      setAccountMessage(result.error, true);
      if (el.accountPassword) el.accountPassword.value = '';
      return result;
    } finally {
      setAccountBusy(false);
    }
  }

  function formatPlaytime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    if (hours) return `${hours}h ${minutes}m`;
    if (minutes) return `${minutes}m`;
    return `${total}s`;
  }

  function usesCloudSaves() {
    return !!(account && account.cloud);
  }

  // What a slot holds for the player right now: the account's cached cloud slot
  // when signed in with a cloud account, otherwise this browser's slot.
  function slotText(slot) {
    if (usesCloudSaves()) {
      const entry = cloudSlots[slot - 1];
      return entry ? entry.text : null;
    }
    try {
      return browserSlotText(slot);
    } catch (err) {
      return null;
    }
  }

  function slotSummary(slot) {
    return summarizeSaveText(slotText(slot));
  }

  function summarizeSaveText(text) {
    if (!text) return { exists: false };
    try {
      const data = JSON.parse(text);
      const area = data && AREA_NAMES[data.currentLevel];
      const savedAt = data ? Date.parse(data.savedAt) : NaN;
      return {
        exists: true, text, area: area || 'Unreadable save', damaged: !area,
        savedAt: Number.isFinite(savedAt) ? savedAt : null,
        seconds: (data && data.state && Number(data.state.time)) || 0,
      };
    } catch (err) {
      return { exists: true, text, area: 'Unreadable save', damaged: true, savedAt: null, seconds: 0 };
    }
  }

  function saveCardButton(label, action, variant) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `coin-action${variant ? ' ' + variant : ''}`;
    button.textContent = label;
    button.dataset.saveAction = action;
    return button;
  }

  // One card per slot. The title screen (mode 'title') also turns each slot
  // into a target while a save file is waiting to be stored.
  function renderSaveSlots(host, mode) {
    if (!host) return;
    host.innerHTML = '';
    const importing = mode === 'title' && pendingImport !== null;
    const report = (message, isError = false) => (mode === 'profile'
      ? setProfileMessage(message, isError)
      : setSaveStatus(el.menuSaveStatus, message, isError));
    for (let slot = 1; slot <= SAVE_SLOT_COUNT; slot++) {
      const summary = slotSummary(slot);
      const card = document.createElement('div');
      card.className = 'save-card save-slot';
      if (!summary.exists && !importing) {
        // An empty slot is one line of text: nothing to continue or download.
        card.classList.add('is-empty');
        card.textContent = `Slot ${slot} · No save file yet. Pause a run and choose Save and Exit to fill it.`;
        host.appendChild(card);
        continue;
      }
      const info = document.createElement('div');
      info.className = 'save-card-info';
      const title = document.createElement('strong');
      title.textContent = summary.exists ? `Slot ${slot} · ${summary.area}` : `Slot ${slot} · Empty`;
      const meta = document.createElement('span');
      meta.className = 'save-card-meta';
      if (summary.damaged) meta.textContent = 'This save cannot be read here.';
      else meta.textContent = `${summary.savedAt ? new Date(summary.savedAt).toLocaleString() : 'Unknown date'} · ${formatPlaytime(summary.seconds)} played`;
      info.appendChild(title);
      info.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'save-card-actions';
      if (importing) {
        const put = saveCardButton(summary.exists ? 'Replace with file' : 'Put file here', 'put');
        put.addEventListener('click', () => putPendingImport(slot));
        actions.appendChild(put);
      } else if (summary.exists) {
        const load = saveCardButton('Continue', 'load');
        load.disabled = summary.damaged;
        load.addEventListener('click', () => {
          if (mode === 'profile') closeProfile();
          continueSave(slot);
        });
        const download = saveCardButton('Download', 'download');
        download.disabled = summary.damaged;
        download.addEventListener('click', () => {
          try {
            downloadSaveText(summary.text);
            report('Save file download started.');
          } catch (err) {
            report(`Could not download the save. ${err.message}`, true);
          }
        });
        const remove = saveCardButton('Delete', 'delete', 'save-card-danger');
        if (slotDeleteArmed === slot) {
          remove.textContent = 'Confirm delete';
          remove.classList.add('is-armed');
        }
        remove.addEventListener('click', () => {
          if (slotDeleteArmed !== slot) {
            // Arm in place. Another slot's armed button cannot delete anything,
            // because the armed slot is checked on every click.
            slotDeleteArmed = slot;
            remove.textContent = 'Confirm delete';
            remove.classList.add('is-armed');
            report(`Click again to delete Slot ${slot}.`);
            return;
          }
          slotDeleteArmed = null;
          const finish = () => {
            refreshSaveMenu();
            if (profileVisible()) renderProfileSaves();
            report(`Slot ${slot} deleted.`);
          };
          try {
            const pending = deleteSlot(slot);
            if (pending) pending.then(finish, (err) => report(`Could not delete the save. ${err.message}`, true));
            else finish();
          } catch (err) {
            report(`Could not delete the save. ${err.message}`, true);
          }
        });
        actions.appendChild(load);
        actions.appendChild(download);
        actions.appendChild(remove);
      }
      card.appendChild(info);
      card.appendChild(actions);
      host.appendChild(card);
    }
    if (importing) {
      const cancel = saveCardButton('Cancel file', 'cancel', 'btn-quiet');
      cancel.addEventListener('click', () => {
        pendingImport = null;
        refreshSaveMenu();
        setSaveStatus(el.menuSaveStatus, 'The save file was not stored.');
      });
      host.appendChild(cancel);
    }
  }

  function renderProfileSaves() {
    renderSaveSlots(el.profileSaves, 'profile');
  }

  function refreshProfile() {
    if (!account) return;
    if (el.profileName) el.profileName.textContent = account.username;
    if (el.profileAvatar) el.profileAvatar.textContent = account.username.charAt(0).toUpperCase();
    if (el.profileSince) {
      const created = Date.parse(account.createdAt);
      const since = Number.isFinite(created)
        ? `Member since ${new Date(created).toLocaleDateString()}`
        : 'Account';
      el.profileSince.textContent = `${since} · ${account.cloud ? 'synced account' : 'this browser only'}`;
    }
    if (el.profileUsername) el.profileUsername.value = account.username;
    cancelDeleteAccount();
    setProfileMessage('', false);
    renderProfileSaves();
    refreshProfileDlcs();
    refreshAchievementUI();
  }

  function openProfile() {
    if (!account || !el.profilePanel) return;
    closeAccountPanel();
    refreshProfile();
    el.profilePanel.classList.remove('is-hidden');
    if (el.profileDone && el.profileDone.focus) el.profileDone.focus({ preventScroll: true });
  }

  function closeProfile() {
    if (!profileVisible()) return;
    el.profilePanel.classList.add('is-hidden');
    if (el.accountOpen && el.accountOpen.focus) el.accountOpen.focus({ preventScroll: true });
  }

  function showDeleteAccount() {
    if (!account) return;
    if (el.profileDeleteRow) el.profileDeleteRow.classList.remove('is-hidden');
    if (el.profileDelete) el.profileDelete.classList.add('is-hidden');
    setProfileMessage('Enter your password to delete this account. Your game save is kept.', false);
    if (el.profileDeletePassword && el.profileDeletePassword.focus) {
      el.profileDeletePassword.focus({ preventScroll: true });
    }
  }

  function cancelDeleteAccount() {
    if (el.profileDeleteRow) el.profileDeleteRow.classList.add('is-hidden');
    if (el.profileDelete) el.profileDelete.classList.remove('is-hidden');
    if (el.profileDeletePassword) el.profileDeletePassword.value = '';
  }

  async function confirmDeleteAccount() {
    if (profileBusy) return;
    const password = el.profileDeletePassword ? el.profileDeletePassword.value : '';
    if (!password) {
      setProfileMessage('Enter your password first.', true);
      return;
    }
    setProfileBusy(true);
    try {
      if (cloudEnabled()) {
        await cloudDelete(password);
      } else {
        const result = deleteAccount(password);
        if (!result.ok) {
          setProfileMessage(result.error, true);
          return;
        }
      }
      cancelDeleteAccount();
      setProfileMessage('', false);
    } catch (err) {
      setProfileMessage(err.message, true);
    } finally {
      setProfileBusy(false);
    }
  }

  async function saveProfileName() {
    if (profileBusy) return { ok: false, error: 'Still working on the last change.' };
    const name = String(el.profileUsername ? el.profileUsername.value : '').trim();
    if (!ACCOUNT_NAME_PATTERN.test(name)) {
      setProfileMessage('Use 3–16 letters, numbers or underscores.', true);
      return { ok: false, error: 'Use 3–16 letters, numbers or underscores.' };
    }
    if (cloudEnabled()) {
      setProfileBusy(true);
      try {
        await cloudRename(name);
        refreshProfile();
        setProfileMessage('Username updated.', false);
        return { ok: true };
      } catch (err) {
        setProfileMessage(err.message, true);
        return { ok: false, error: err.message };
      } finally {
        setProfileBusy(false);
      }
    }
    const result = renameAccount(name);
    if (!result.ok) {
      setProfileMessage(result.error, true);
      return result;
    }
    refreshProfile();
    setProfileMessage('Username updated.', false);
    return result;
  }

  function closeHomeOverlays() {
    closeHowto();
    closeProfile();
    closeAccountPanel();
  }

  function startGame() {
    achRun = freshAchRun();
    cancelSaveConfirmation(false);
    clearTouchMove();
    resumedStage13Exit = false;
    saveLoadRevision++;
    runSave = null;
    pendingImport = null;
    state.dlcs = {};
    Sound.init();

    levels.home = buildHome();
    levels.stage1 = null; // caves regenerate with fresh ore on a new run
    levels.stage2 = null;
    levels.stage3 = null;
    levels.stage4 = null;
    levels.stage5 = null;
    levels.stage6 = null;
    levels.stage7 = null;
    levels.stage8 = null;
    levels.stage9 = null;
    levels.stage10 = null;
    levels.stage11 = null;
    levels.stage12 = null;
    levels.stage13 = null;
    levels.stage14 = null;
    levels.stage15 = null;
    levels.stage16 = null;
    levels.stage17 = null;
    levels.stage18 = null;
    levels.stage19 = null;
    levels.special = null;

    for (let i = 0; i < inventory.length; i++) inventory[i] = null;
    syncBag();

    equipment.pickaxe = equipment.sword = null;
    state.bagPage = 0; state.mercuryDiscovered = false; selectedInventory = null; discardArmed = false;
    el.inventoryMenu.classList.add('is-hidden');
    state.elevatorUnlocked = false;
    state.wardenDefeated = false;
    state.magmaWardenDefeated = false;
    transformSword = null; state.transformTime = 0; state.transformMeter = 0;
    state.voidPowerTime = state.voidPowerCooldown = 0;
    warden = null;
    syncWardenUI(); syncVoidUI();
    melter.coal = 0;
    melter.copper = 0;
    melter.iron = 0;
    melter.silver = melter.titanium = 0;
    melter.bauxite = 0;
    melter.selectedOre = 'copper';
    for (const kind of Object.keys(traderUnlocked)) traderUnlocked[kind] = kind === 'copper';
    for (const item of Object.keys(storage)) storage[item] = 0;
    storage.stone = 6;
    clearForgeBench();
    state.openStation = null;
    if (el.station) el.station.classList.add('is-hidden');
    syncBag();
    refreshStation();

    slimes.length = 0;
    moles.length = 0;
    spiders.length = 0;
    scorpions.length = 0;
    golems.length = 0;
    ghosts.length = 0;
    graveDiggers.length = 0;
    infectedSkeletons.length = 0;
    particles.length = 0;
    floaters.length = 0;
    melterBursts.length = 0;

    state.hp = BALANCE.playerMaxHp;
    state.healDelay = 0;
    state.healProgress = 0;
    state.poisonTime = state.poisonDistance = 0;
    syncPoisonUI();
    state.invuln = 0;
    state.cooldown = 0;
    state.shack = 0;
    state.oreHauled = 0;
    state.slimesSlain = 0;
    state.molesSlain = 0;
    state.prospectorsSlain = 0;
    state.spidersSlain = 0;
    state.crabocksSlain = 0;
    state.scorpionsSlain = 0;
    state.golemsSlain = 0;
    state.ghostsSlain = 0;
    state.graveDiggersSlain = 0;
    state.infectedSkeletonsSlain = 0;
    state.skeletonsSlain = 0;
    state.time = 0;
    state.swingDouble = false;
    state.transitionLock = 0.3;

    level = levels.home;
    player.x = level.spawn.x;
    player.y = level.spawn.y;
    camera.x = player.x;
    camera.y = player.y;
    showAreaName(level);
    selectTool('pickaxe');
    syncVitals();

    state.mode = 'playing';
    showToast('Take 6 Stone from Storage, craft at the Forge, then equip in Inventory.', 8);
    stage.classList.add('is-playing');
    el.menu.classList.add('is-hidden');
    closeHomeOverlays();
    el.pause.classList.add('is-hidden');
    el.over.classList.add('is-hidden');
    el.hud.classList.remove('is-hidden');
    el.dock.classList.remove('is-hidden');
    keys.clear();
  }

  function pauseGame(force = false) {
    if (state.mode !== 'playing') return;
    // Ignore focus blips in the first moment of a run, but allow a deliberate
    // pause from the button or Escape immediately.
    if (!force && state.time < 1) return;
    state.mode = 'paused'; refreshPauseSlotOptions(true); refreshPauseDlcs();
    keys.clear();
    clearTouchMove();
    stage.classList.remove('is-playing');
    el.pause.classList.remove('is-hidden');
    setSaveStatus(el.pauseSaveStatus, pauseSaveHint());
    if (el.resume.focus) el.resume.focus({ preventScroll: true });
  }

  function resumeGame() {
    if (state.mode !== 'paused') return;
    cancelSaveConfirmation(false);
    saveLoadRevision++;
    state.mode = 'playing';
    stage.classList.add('is-playing');
    el.pause.classList.add('is-hidden');
    Sound.init();
  }

  function die() {
    if (achDeathCause === 'dynamite') unlockAchievement('kablooie');
    if (achDeathCause === 'magmaPuddle') unlockAchievement('hot-feet');
    achDeathCause = null;
    achRun.stageKills = 0;
    endScorchingEvolution();
    // Credit items already on their way before the death penalty is applied.
    settleFlyingPickups(level);
    state.mode = 'dead';
    state.cooldown = 0;
    keys.clear();
    clearTouchMove();
    pointer.down = false;
    stage.classList.remove('is-playing');
    el.overOre.textContent = String(state.oreHauled);
    el.overSlimes.textContent = String(state.slimesSlain);
    el.overMoles.textContent = String(state.molesSlain);
    el.overProspectors.textContent = String(state.prospectorsSlain);
    if (el.overSpiders) el.overSpiders.textContent = String(state.spidersSlain);
    if (el.overCrabocks) el.overCrabocks.textContent = String(state.crabocksSlain);
    if (el.overScorpions) el.overScorpions.textContent = String(state.scorpionsSlain);
    if (el.overGolems) el.overGolems.textContent = String(state.golemsSlain);
    if (el.overGhosts) el.overGhosts.textContent = String(state.ghostsSlain);
    if (el.overGraveDiggers) el.overGraveDiggers.textContent = String(state.graveDiggersSlain);
    if (el.overInfectedSkeletons) el.overInfectedSkeletons.textContent = String(state.infectedSkeletonsSlain);
    if (el.overSkeletons) el.overSkeletons.textContent = String(state.skeletonsSlain);
    const enemies = state.slimesSlain + state.molesSlain + state.prospectorsSlain + state.spidersSlain +
      state.crabocksSlain + state.scorpionsSlain + state.golemsSlain + state.ghostsSlain + state.graveDiggersSlain + state.infectedSkeletonsSlain + state.skeletonsSlain;
    el.overLine.textContent = enemies === 0
      ? 'The cave creatures got you before you could fight back.'
      : `You defeated ${enemies} cave creature${enemies === 1 ? '' : 's'} before they got you.`;
    el.over.classList.remove('is-hidden');
  }

  // Wake up in Home Base: half of each resource in the bag is gone; stored
  // resources and the tools you earned are not.
  function respawnAtBase() {
    saveLoadRevision++;
    settleFlyingPickups(level);
    halveResources();
    slimes.length = 0;
    moles.length = 0;
    spiders.length = 0;
    scorpions.length = 0;
    golems.length = 0;
    ghosts.length = 0;
    graveDiggers.length = 0;
    infectedSkeletons.length = 0;
    particles.length = 0;
    floaters.length = 0;
    melterBursts.length = 0;
    state.hp = BALANCE.playerMaxHp;
    state.healDelay = 0;
    state.healProgress = 0;
    state.poisonTime = state.poisonDistance = 0;
    syncPoisonUI();
    state.voidPowerTime = 0; // the Core remains unlocked after death
    state.invuln = 0;
    state.cooldown = 0;
    state.shack = 0;
    syncVitals(); syncVoidUI();

    el.over.classList.add('is-hidden');
    el.hud.classList.remove('is-hidden');
    el.dock.classList.remove('is-hidden');
    stage.classList.add('is-playing');
    state.mode = 'playing';
    state.transitionLock = 0.3;
    enterLevel('home', 'You wake up at Home Base. Half your haul is gone.');
    last = 0;
  }

  function toggleMute() {
    Sound.init();
    Sound.setMuted(!Sound.muted);
    el.mute.classList.toggle('is-off', Sound.muted);
    el.mute.setAttribute('aria-pressed', Sound.muted ? 'true' : 'false');
  }

  /* ------------------------------------------------------------- save files */

  // One deliberate browser save, plus portable JSON files. A new run never
  // overwrites the browser slot until the player explicitly saves again.
  const SAVE_FORMAT = 'mining-simulator-save';
  const SAVE_VERSION = 20;
  // Every version from 1 up to the current one loads. A hand-written list dropped 19 when 20 arrived.
  const SUPPORTED_SAVE_VERSIONS = Array.from({ length: SAVE_VERSION }, (_, i) => i + 1);
  // Keep the original browser key so existing manual slots remain visible.
  const SAVE_KEY = 'cuddly-train.mining-simulator.save.v1';
  const SAVE_SLOT_COUNT = 3;
  const LEGACY_NEW_ITEMS = new Set(['cobalt', 'quartz', 'iridium', 'titanium', 'mercury', 'axolotl']);
  const STAGE8_ITEMS = new Set(['ruby', 'polishedCobalt', 'polishedQuartz', 'polishedIridium', 'polishedRuby', 'polishedCalcite']);
  const STAGE9_ITEMS = new Set(['sapphire', 'darkstone', 'polishedSapphire']);
  const STAGE10_ITEMS = new Set(['blackAmethyst', 'polishedBlackAmethyst']);
  const CAVERN_TEMPLE_ITEMS = new Set(['amethyst', 'polishedAmethyst', 'diamond', 'polishedDiamond']);
  const MAX_SAVE_SIZE = 2 * 1024 * 1024;
  const MAX_SAVED_COUNT = 1000000000;
  let saveLoadRevision = 0; // invalidate file reads if the player resumes or starts another run
  let runSave = null; // { slot, text }: the slot this run was loaded from or last saved to
  let pendingImport = null; // save file text waiting for a slot on the title screen
  let slotDeleteArmed = null;
  let pendingSaveConfirmation = null;
  let pendingFileSelection = null;
  const AREA_BUILDERS = {
    home: buildHome, stage1: buildStage1, stage2: buildStage2,
    stage3: buildStage3, stage4: buildStage4, stage5: buildStage5,
    stage6: buildStage6, stage7: buildStage7, stage8: buildStage8, stage9: buildStage9,
    stage10: buildStage10, stage11: buildStage11, stage12: buildStage12, stage13: buildStage13,
    stage14: buildStage14, stage15: buildStage15, stage16: buildStage16, stage17: buildStage17, stage18: buildStage18, stage19: buildStage19, stage20: buildStage20, stage21: buildStage21, frozenAbyss: buildFrozenAbyss, special: buildSpecialCave,
  };
  const AREA_NAMES = {
    frozenAbyss: 'Frozen Abyss',
    home: 'Home Base', stage1: 'Cave Entrance', stage2: 'Dreadful Tunnels',
    stage3: 'Auag Cavern', stage4: 'Stalag Cavern', stage5: 'Alumina Cave',
    stage6: 'Luscious Cave', stage7: 'Spiral Cavern', stage8: 'Haunted Descent',
    stage9: 'Pitch-Black Depths', stage10: "Warden's Core", stage11: 'Amethyst Cavern',
    stage12: 'Ancient Temple', stage13: 'Ancient Mine', stage14: 'Steaming Stones', stage15: 'Journey to the Core', stage16: 'Emberstone Descent', stage17: 'Melting Sands', stage18: 'Volcanic Central', stage19: "Warden's Approach", stage20: 'The Center', stage21: "Warden's Treasury", special: 'your current location',
  };
  const WARDEN_SAVE_FIELDS = ['x', 'y', 'hp', 'flash', 'phase', 'action', 'timer', 'attackIndex',
    'angle', 'originX', 'originY', 'travel', 'hit', 'spikeCooldown', 'swordX', 'swordY', 'swordReturning',
    'poisonTime', 'poisonProgress'];
  const AREA_TIMERS = ['slimeTimer', 'moleTimer', 'spiderTimer', 'golemTimer', 'prospectorTimer',
    'ghostTimer', 'graveDiggerTimer', 'infectedSkeletonTimer'];
  const SAVE_STATS = ['oreHauled', 'slimesSlain', 'molesSlain', 'prospectorsSlain', 'spidersSlain', 'crabocksSlain', 'scorpionsSlain', 'golemsSlain',
    'ghostsSlain', 'graveDiggersSlain', 'infectedSkeletonsSlain', 'skeletonsSlain'];
  const ENEMY_COMMON = ['x', 'y', 'hp', 'flash', 'attackCd', 'knockX', 'knockY', 'wanderAngle', 'wanderTimer'];
  const ENEMY_FIELDS = {
    slime: [...ENEMY_COMMON, 'hop', 'face', 'hopGround'],
    mole: [...ENEMY_COMMON, 'angle', 'drillSpin'],
    spider: [...ENEMY_COMMON, 'bite', 'facing', 'walk', 'stuckTime'],
    scorpion: [...ENEMY_COMMON, 'facing', 'walk', 'stuckTime', 'tailCd', 'pincer', 'tail'],
    golem: [...ENEMY_COMMON, 'facing', 'walk', 'stuckTime', 'moved', 'disabled'],
    ghost: [...ENEMY_COMMON, 'bob', 'dashCooldown', 'dashRemaining', 'dashX', 'dashY'],
    graveDigger: [...ENEMY_COMMON, 'facing', 'walk', 'digCooldown', 'digWindup',
      'spinCooldown', 'spinWindup', 'spinFlash'],
    infectedSkeleton: [...ENEMY_COMMON, 'facing', 'walk', 'emergeTimer', 'throwCooldown', 'strafeTimer', 'strafeSign'],
    prospector: [...ENEMY_COMMON, 'throwCd', 'facing', 'walk', 'swingTime', 'mineProgress', 'mineTick', 'scanTimer', 'stuckTime'],
  };

  function setSaveStatus(node, message, isError = false) {
    if (!node) return;
    node.textContent = message;
    node.classList.toggle('is-error', isError);
  }

  // An in-game confirmation also works in embedded previews where browser
  // modal dialogs may be blocked. Keep focus inside until it is dismissed.
  function requestSaveConfirmation(title, message, acceptLabel, onAccept, returnFocus, onCancel) {
    pendingSaveConfirmation = { onAccept, returnFocus, onCancel };
    el.saveConfirmTitle.textContent = title;
    el.saveConfirmMessage.textContent = message;
    el.saveConfirmAccept.textContent = acceptLabel;
    el.saveConfirm.classList.remove('is-hidden');
    if (el.saveConfirmCancel.focus) el.saveConfirmCancel.focus();
  }

  function cancelSaveConfirmation(restoreFocus = true) {
    const pending = pendingSaveConfirmation;
    pendingSaveConfirmation = null;
    el.saveConfirm.classList.add('is-hidden');
    if (pending && restoreFocus) {
      if (pending.onCancel) pending.onCancel();
      if (pending.returnFocus && pending.returnFocus.focus) pending.returnFocus.focus();
    }
  }

  function acceptSaveConfirmation() {
    const pending = pendingSaveConfirmation;
    if (!pending) return;
    cancelSaveConfirmation(false);
    pending.onAccept();
  }

  function snapshotEnemy(enemy, kind) {
    const saved = Object.fromEntries(ENEMY_FIELDS[kind].map((field) => [field, enemy[field]]));
    saved.poisonTime = enemy.poisonTime; saved.poisonProgress = enemy.poisonProgress;
    if (kind === 'slime') {
      saved.tiny = enemy.tiny; saved.large = enemy.large;
      saved.tropical = enemy.tropical; saved.provoked = enemy.provoked; saved.purple = enemy.purple;
    }
    if (kind === 'spider') { saved.crabock = enemy.crabock; saved.venom = enemy.venom; }
    if (kind === 'golem') { saved.mercury = enemy.mercury; saved.shrine = enemy.shrine; saved.ancient = enemy.ancient; saved.maxHp = enemy.maxHp; }
    if (kind === 'golem' && enemy.magma) saved.magma = true;
    if (kind === 'golem' && enemy.magma && enemy.frenzy > 0) saved.frenzy = enemy.frenzy;
    if (kind === 'graveDigger') { saved.graveIndex = enemy.graveIndex; saved.provoked = enemy.provoked; }
    if (kind === 'infectedSkeleton') { saved.graveIndex = enemy.graveIndex; saved.hidden = enemy.hidden; saved.normal = enemy.kind === 'skeleton'; }
    if (kind === 'mole') { saved.lastTile = enemy.lastTile; saved.inWall = enemy.inWall; }
    if (kind === 'prospector') {
      saved.skeleton = enemy.skeleton; saved.provoked = enemy.provoked;
      if (enemy.charred) saved.charred = true;
      saved.haul = { gold: enemy.haul.gold, silver: enemy.haul.silver };
      const target = enemy.oreTarget;
      saved.oreTarget = target ? {
        tx: target.tx, ty: target.ty, tile: target.tile,
        goalTx: target.goalTx, goalTy: target.goalTy,
        route: target.route.map((point) => ({ tx: point.tx, ty: point.ty })),
        routeIndex: target.routeIndex,
      } : null;
    }
    return saved;
  }

  function snapshotArea(lv) {
    return {
      tiles: Array.from(lv.tiles),
      originalTiles: Array.from(lv.originalTiles),
      stalagmites: Array.from(lv.stalagmites),
      originalStalagmites: Array.from(lv.originalStalagmites),
      damage: Array.from(lv.damage),
      pickups: lv.pickups.map((p) => ({
        item: p.item, count: p.count, x: p.x, y: p.y, originX: p.originX, originY: p.originY,
        phase: p.phase, age: p.age, delay: p.delay, rise: p.rise,
        source: p.source, alreadyCollected: p.alreadyCollected,
      })),
      prospectors: lv.prospectors.filter((p) => !p.dead).map((p) => snapshotEnemy(p, 'prospector')),
      dynamites: lv.dynamites.map((d) => ({ fromX: d.fromX, fromY: d.fromY, x: d.x, y: d.y,
        targetX: d.targetX, targetY: d.targetY, age: d.age, skeleton: !!d.skeleton, ...(d.fire ? { fire: true } : {}), ...(d.golemShot ? { golemShot: true } : {}) })),
      explosions: lv.explosions.map((e) => ({ x: e.x, y: e.y, age: e.age, duration: e.duration, skeleton: !!e.skeleton })),
      ...(lv.serpents && lv.serpents.length ? { serpents: lv.serpents.map((s) => ({ x: s.x, y: s.y, angle: s.angle,
        targetX: s.targetX, targetY: s.targetY, retarget: s.retarget,
        trail: s.trail.map((p) => ({ x: p.x, y: p.y })) })) } : {}),
      boneProjectiles: lv.boneProjectiles.map((b) => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, age: b.age })),
      shrine: lv.golemShrine ? { activated: lv.shrineActivated, cooldown: lv.shrineCooldown } : null,
      timers: Object.fromEntries(AREA_TIMERS.map((name) => [name, lv[name]])),
    };
  }

  function createSaveText() {
    endScorchingEvolution(); // the sword goes back into its slot before anything is written
    if (!level || !['playing', 'paused', 'station'].includes(state.mode)) {
      throw new Error('Start or resume a run before saving.');
    }
    const areas = {};
    for (const id of Object.keys(AREA_BUILDERS)) {
      if (levels[id]) areas[id] = snapshotArea(levels[id]);
    }
    const save = {
      format: SAVE_FORMAT, version: SAVE_VERSION, savedAt: new Date().toISOString(),
      currentLevel: level.id,
      state: {
        hp: state.hp, healDelay: state.healDelay, healProgress: state.healProgress,
        poisonTime: state.poisonTime, poisonDistance: state.poisonDistance,
        time: state.time, tool: state.tool, bagPage: state.bagPage,
        mercuryDiscovered: state.mercuryDiscovered,
        elevatorUnlocked: state.elevatorUnlocked,
        wardenDefeated: state.wardenDefeated, magmaWardenDefeated: state.magmaWardenDefeated, voidPowerTime: state.voidPowerTime,
        voidPowerCooldown: state.voidPowerCooldown,
        invuln: state.invuln, cooldown: state.cooldown, transitionLock: state.transitionLock,
        swingDir: state.swingDir,
        stats: Object.fromEntries(SAVE_STATS.map((name) => [name, state[name]])),
      },
      player: { x: player.x, y: player.y, faceX: player.faceX, faceY: player.faceY,
        aim: player.aim, walk: player.walk },
      inventory: inventory.map((cell) => cell ? { ...cell } : null),
      equipment: { pickaxe: equipment.pickaxe ? { ...equipment.pickaxe } : null,
        sword: equipment.sword ? { ...equipment.sword } : null },
      storage: Object.fromEntries(RESOURCE_ITEMS.map((item) => [item, storage[item]])),
      melter: { coal: melter.coal, copper: melter.copper, iron: melter.iron,
        silver: melter.silver, titanium: melter.titanium, bauxite: melter.bauxite, selectedOre: melter.selectedOre },
      traderUnlocked: { copper: traderUnlocked.copper, silver: traderUnlocked.silver,
        gold: traderUnlocked.gold, aluminum: traderUnlocked.aluminum },
      areas,
      ...(Object.keys(saveDlcState()).length ? { dlcs: saveDlcState() } : {}),
      ...(achievementRunForSave() ? { achievementRun: achievementRunForSave() } : {}),
      warden: warden ? Object.fromEntries(WARDEN_SAVE_FIELDS.map((field) => [field, warden[field]])) : null,
      enemies: {
        slimes: slimes.filter((e) => !e.dead).map((e) => snapshotEnemy(e, 'slime')),
        moles: moles.filter((e) => !e.dead).map((e) => snapshotEnemy(e, 'mole')),
        spiders: spiders.filter((e) => !e.dead).map((e) => snapshotEnemy(e, 'spider')),
        scorpions: scorpions.filter((e) => !e.dead).map((e) => snapshotEnemy(e, 'scorpion')),
        golems: golems.filter((e) => !e.dead).map((e) => snapshotEnemy(e, 'golem')),
        ghosts: ghosts.filter((e) => !e.dead).map((e) => snapshotEnemy(e, 'ghost')),
        graveDiggers: graveDiggers.filter((e) => !e.dead).map((e) => snapshotEnemy(e, 'graveDigger')),
        infectedSkeletons: infectedSkeletons.filter((e) => !e.dead).map((e) => snapshotEnemy(e, 'infectedSkeleton')),
      },
    };
    const text = JSON.stringify(save);
    if (text.length > MAX_SAVE_SIZE) throw new Error('This save is too large to store or export.');
    return text;
  }

  // Treat imported files as untrusted: validate and construct an independent
  // game first. No current progress is modified if any part of the file fails.
  function saveError(message = 'The save is incomplete or damaged.') { throw new Error(message); }
  function saveObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) saveError();
    return value;
  }
  function saveNumber(value, min = -1e9, max = 1e9) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) saveError();
    return value;
  }
  function saveInteger(value, min, max) {
    if (!Number.isSafeInteger(value) || value < min || value > max) saveError();
    return value;
  }
  function saveBoolean(value) {
    if (typeof value !== 'boolean') saveError();
    return value;
  }
  function saveArray(value, maxLength) {
    if (!Array.isArray(value) || value.length > maxLength) saveError();
    return value;
  }
  function saveTileKey(key, lv) {
    if (typeof key !== 'string' || !/^(0|[1-9]\d*),(0|[1-9]\d*)$/.test(key)) saveError();
    const [tx, ty] = key.split(',').map(Number);
    if (!Number.isSafeInteger(tx) || !Number.isSafeInteger(ty) || !inBounds(lv, tx, ty)) saveError();
    return { tx, ty };
  }
  function savePosition(value, size) { return saveNumber(value, -256, size + 256); }

  function restoreEnemyPoison(raw, enemy) {
    enemy.poisonTime = saveNumber(raw.poisonTime, 0, BALANCE.enemyPoisonMaxDuration);
    enemy.poisonProgress = saveNumber(raw.poisonProgress, 0, 1);
    if (enemy.poisonProgress >= 1 || (enemy.poisonTime === 0 && enemy.poisonProgress !== 0) ||
        ((enemy.kind === 'ghost' || enemy.venom) && (enemy.poisonTime > 0 || enemy.poisonProgress > 0))) saveError();
  }

  function restoreEnemy(raw, kind, lv, version, legacyArmour = BALANCE.swordDamage) {
    saveObject(raw);
    const x = saveNumber(raw.x, 0, lv.w * TS), y = saveNumber(raw.y, 0, lv.h * TS);
    let enemy;
    if (kind === 'slime') {
      const tiny = saveBoolean(raw.tiny), large = saveBoolean(raw.large);
      const tropical = version >= 2 ? saveBoolean(raw.tropical) : false;
      const provoked = version >= 2 ? saveBoolean(raw.provoked) : false;
      const purple = version >= 7 ? saveBoolean(raw.purple) : false;
      if ((tiny && large) || (tropical && large) || (!tropical && provoked) ||
          (purple && (large || tropical || lv.id !== 'stage11'))) saveError();
      enemy = makeSlime(x, y, tiny, large, tropical, purple);
      enemy.provoked = provoked;
    } else if (kind === 'mole') enemy = makeMole(x, y);
    else if (kind === 'spider') {
      const crabock = version >= 7 ? saveBoolean(raw.crabock) : false;
      const venom = version >= 8 ? saveBoolean(raw.venom) : false;
      if ((crabock && lv.id !== 'stage11') || (venom && (lv.id !== 'stage13' || crabock))) saveError();
      enemy = makeSpider(x, y, crabock, venom);
    } else if (kind === 'scorpion') {
      if (!['stage16', 'stage17'].includes(lv.id) || version < 16) saveError();
      enemy = makeScorpion(x, y);
    } else if (kind === 'ghost') enemy = makeGhost(x, y);
    else if (kind === 'graveDigger') {
      if (!['stage8', 'stage9'].includes(lv.id) || !lv.graves.length) saveError();
      enemy = makeGraveDigger(x, y, saveInteger(raw.graveIndex, 0, lv.graves.length - 1));
      enemy.provoked = saveBoolean(raw.provoked);
    } else if (kind === 'infectedSkeleton') {
      const normal = version >= 8 ? saveBoolean(raw.normal) : false;
      if (normal) {
        if (!['stage13', 'stage15'].includes(lv.id) || raw.graveIndex !== -1 || raw.hidden !== false) saveError();
        enemy = makeInfectedSkeleton(x, y, -1, true);
      } else {
        if (lv.id !== 'stage9' || !lv.graves.length) saveError();
        enemy = makeInfectedSkeleton(x, y, saveInteger(raw.graveIndex, 0, lv.graves.length - 1));
        enemy.hidden = saveBoolean(raw.hidden);
      }
    } else if (kind === 'golem') {
      const mercury = version >= 2 ? saveBoolean(raw.mercury) : false;
      const shrine = version >= 7 ? saveBoolean(raw.shrine) : false;
      const ancient = version >= 8 ? saveBoolean(raw.ancient) : false;
      // Only Magma Golems carry the flag, so older golem saves are unchanged.
      const magma = raw.magma === undefined ? false : saveBoolean(raw.magma);
      if (magma && version < 15) saveError();
      if ((shrine && (mercury || lv.id !== 'stage12' || !lv.golemShrine)) ||
          (ancient && (lv.id !== 'stage13' || mercury || shrine || magma)) ||
          (magma && (!['stage15', 'stage16', 'stage17', 'stage18'].includes(lv.id) || mercury || shrine || ancient))) saveError();
      const base = mercury ? BALANCE.mercuryGolemHp : BALANCE.golemHp;
      const multiplier = shrine ? BALANCE.shrineGolemMultiplier : 1;
      let armour = legacyArmour;
      if (ancient || magma) {
        if (saveNumber(raw.maxHp) !== (magma ? BALANCE.magmaGolemHp : BALANCE.ancientGolemHp)) saveError();
      } else if (version >= 3) {
        const oldBase = version < 6 ? base / 2 : base;
        const maxHp = saveNumber(raw.maxHp, oldBase * multiplier,
          (oldBase + (version < 6 ? 100 : 200)) * multiplier);
        // A v7 Mercury upgrade added 15% to the armour at spawn. Continue
        // accepting those historical values even after resaving them as v8.
        const allowed = [1, 2, 3, 4].flatMap((tier) => [swordDamageFor(tier), legacySwordDamageFor(tier, true)]);
        armour = (maxHp / multiplier - oldBase) / (version < 6 ? 1 : 2);
        if (!allowed.some((amount) => Math.abs(amount - armour) < 1e-8)) saveError();
      } else if (saveNumber(raw.hp) > base / 2) saveError();
      enemy = makeGolem(x, y, mercury, armour, shrine, ancient, magma);
      if (raw.frenzy !== undefined) {
        if (!magma || version < 18) saveError();
        enemy.frenzy = saveNumber(raw.frenzy, 0, BALANCE.golemFrenzyTime);
      }
    } else {
      const skeleton = version >= 8 ? saveBoolean(raw.skeleton) : false;
      const charred = version >= 17 && raw.charred !== undefined ? saveBoolean(raw.charred) : false;
      if ((skeleton && !['stage13', 'stage14', 'stage17'].includes(lv.id)) || (lv.id === 'stage14' && !skeleton)) saveError();
      if ((charred && (!skeleton || lv.id !== 'stage17')) || (lv.id === 'stage17' && !charred)) saveError();
      enemy = makeProspector(x, y, skeleton, charred);
    }
    for (const field of ENEMY_FIELDS[kind]) enemy[field] = saveNumber(raw[field]);
    if (version >= 8) restoreEnemyPoison(raw, enemy);
    // Keep the same fraction of remaining health in old runs while applying
    // the doubled balance, including inactive Prospectors and both Golems.
    if (version < 6 && !['ghost', 'graveDigger', 'infectedSkeleton'].includes(kind)) enemy.hp *= 2;
    if (enemy.hp <= 0 || enemy.hp > enemy.maxHp) saveError();
    if (kind === 'golem' && (enemy.moved < 0 || enemy.moved > enemy.moveLimit ||
        enemy.disabled < 0 || enemy.disabled > BALANCE.golemDisabledTime * BALANCE.golemFrenzyDisabledMultiplier)) saveError();
    if (kind === 'ghost' && (!['stage8', 'stage9'].includes(lv.id) || enemy.dashRemaining < 0 ||
        enemy.dashRemaining > BALANCE.ghostDashDistance || enemy.dashCooldown < 0 ||
        enemy.dashCooldown > BALANCE.ghostDashCooldown || Math.abs(enemy.dashX) > 1 || Math.abs(enemy.dashY) > 1 ||
        (enemy.dashRemaining > 0 && Math.abs(Math.hypot(enemy.dashX, enemy.dashY) - 1) > 1e-6))) saveError();
    if (kind === 'graveDigger' && (enemy.digCooldown < 0 || enemy.digCooldown > BALANCE.graveDiggerDigCooldown ||
        enemy.digWindup < 0 || enemy.digWindup > BALANCE.graveDiggerDigWindup ||
        enemy.spinCooldown < 0 || enemy.spinCooldown > BALANCE.graveDiggerSpinCooldown ||
        enemy.spinWindup < 0 || enemy.spinWindup > BALANCE.graveDiggerSpinWindup ||
        enemy.spinFlash < 0 || enemy.spinFlash > 0.3 || (enemy.digWindup > 0 && enemy.spinWindup > 0))) saveError();
    if (kind === 'infectedSkeleton' && (enemy.emergeTimer < 0 ||
        enemy.emergeTimer > BALANCE.infectedSkeletonEmergeTime || enemy.throwCooldown < 0 ||
        enemy.throwCooldown > BALANCE.infectedSkeletonThrowCooldown || enemy.strafeTimer < 0 ||
        enemy.strafeTimer > 3 || ![-1, 1].includes(enemy.strafeSign) ||
        (enemy.hidden && (enemy.emergeTimer > 0 || enemy.throwCooldown > 0 ||
          Math.hypot(enemy.x - lv.graves[enemy.graveIndex].x, enemy.y - lv.graves[enemy.graveIndex].y) > 1e-6)))) saveError();
    if (kind === 'mole') {
      saveTileKey(raw.lastTile, lv);
      enemy.lastTile = raw.lastTile;
      enemy.inWall = saveBoolean(raw.inWall);
    }
    if (kind === 'prospector') {
      enemy.provoked = version >= 11 ? saveBoolean(raw.provoked) : enemy.hp < enemy.maxHp;
      saveObject(raw.haul);
      enemy.haul = { gold: saveInteger(raw.haul.gold, 0, MAX_SAVED_COUNT),
        silver: saveInteger(raw.haul.silver, 0, MAX_SAVED_COUNT) };
      if (raw.oreTarget !== null) {
        const target = saveObject(raw.oreTarget);
        const tx = saveInteger(target.tx, 0, lv.w - 1), ty = saveInteger(target.ty, 0, lv.h - 1);
        const goalTx = saveInteger(target.goalTx, 0, lv.w - 1), goalTy = saveInteger(target.goalTy, 0, lv.h - 1);
        if (version < 9 && target.tile === BASALT) saveError();
        const targetTile = version === 8 && lv.id === 'stage13' && target.tile === STONE ? BASALT : target.tile;
        if (![STONE, MOSSY_STONE, BASALT, GOLD, SILVER].includes(targetTile)) saveError();
        const route = saveArray(target.route, lv.w * lv.h).map((point) => {
          saveObject(point);
          return { tx: saveInteger(point.tx, 0, lv.w - 1), ty: saveInteger(point.ty, 0, lv.h - 1) };
        });
        enemy.oreTarget = { tx, ty, tile: targetTile, goalTx, goalTy, route,
          routeIndex: saveInteger(target.routeIndex, 0, route.length) };
      }
    }
    // Chase routes are recomputed for the restored terrain on the next frame.
    return enemy;
  }

  function restorePickup(raw, lv, version) {
    saveObject(raw);
    if (typeof raw.item !== 'string' || !Object.hasOwn(ITEMS, raw.item) || ITEMS[raw.item].isTool ||
        (version < 14 && ['obsidian', 'bone'].includes(raw.item)) || (version < 15 && raw.item === 'nickel') || (version < 17 && raw.item === 'magma') ||
        (version < 19 && V19_ITEMS.includes(raw.item)) || (version < 20 && V20_ITEMS.includes(raw.item))) saveError();
    if (!['ground', 'flying'].includes(raw.phase) || !['other', 'mining', 'melter', 'prospector', 'golem'].includes(raw.source)) saveError();
    const p = {
      item: raw.item, count: saveInteger(raw.count, 1, MAX_SAVED_COUNT),
      x: savePosition(raw.x, lv.w * TS), y: savePosition(raw.y, lv.h * TS),
      originX: savePosition(raw.originX, lv.w * TS), originY: savePosition(raw.originY, lv.h * TS),
      phase: raw.phase, age: saveNumber(raw.age, 0), delay: saveNumber(raw.delay, 0),
      rise: saveNumber(raw.rise, 0, 1000), source: raw.source,
      alreadyCollected: saveBoolean(raw.alreadyCollected),
    };
    if (p.phase === 'ground' && p.alreadyCollected) saveError();
    return p;
  }

  function restoreArea(raw, id, version, exitLayouts) {
    saveObject(raw);
    const lv = AREA_BUILDERS[id]();
    // Keep the freshly generated formation only as a migration template; the
    // saved terrain below remains authoritative until a safe upgrade is proven.
    if (version < 12 && lv.stairsDown) exitLayouts[id] = lv.originalTiles.slice();
    const size = lv.w * lv.h;
    // Version 2's chamber layout remains playable until the player leaves.
    // The fresh open-cavern baseline will be applied on the next re-entry.
    const redesignedStage6 = version < 3 && id === 'stage6' ? lv.originalTiles.slice() : null;
    const legacyHome = version < 4 && id === 'home';
    const expandedHome = legacyHome ? lv.originalTiles.slice() : null;
    function tiles(values) {
      const oldW = 19, oldH = 13;
      if (!Array.isArray(values) || values.length !== (legacyHome ? oldW * oldH : size)) saveError();
      for (const t of values) {
        if (!Number.isInteger(t) || !Object.hasOwn(TILES, t) || t === STALAGMITE ||
            (version < 9 && t === BASALT) || (version < 14 && (t === OBSIDIAN || t === BONE)) ||
            (version < 15 && t === NICKEL) || (version < 17 && t === MAGMA) ||
            (version < 19 && [VULCANITE, VAULT_DOOR, MAGMA_ROCK, KEY_ROCK].includes(t))) saveError();
      }
      if (!legacyHome) return Uint8Array.from(values);
      // Expand an authentic old Home without scaling coordinates. Its old
      // interior (including the stairs) is retained; the old enclosing walls
      // disappear so the larger room and new stations are accessible.
      for (let x = 0; x < oldW; x++) {
        if (values[x] !== WALL || values[(oldH - 1) * oldW + x] !== WALL) saveError();
      }
      for (let y = 0; y < oldH; y++) {
        if (values[y * oldW] !== WALL || values[y * oldW + oldW - 1] !== WALL) saveError();
      }
      if (values[9 * oldW + 9] !== STAIRS_DOWN) saveError();
      const expanded = expandedHome.slice();
      for (let y = 2; y <= 10; y++) for (let x = 2; x <= 16; x++) {
        expanded[idx(lv, x, y)] = values[y * oldW + x];
      }
      return expanded;
    }
    lv.tiles = tiles(raw.tiles);
    lv.originalTiles = tiles(raw.originalTiles);
    // Versions 15 and 16 gave Steaming Stones and Journey to the Core their
    // ways down. Older saves have none there, so add one: a solid tile becomes
    // a covered stair (mined like the other exits), and open floor, or a tile
    // already mined, becomes a plain stair. Nothing standing in the open is
    // ever buried.
    if (((version < 15 && id === 'stage14') || (version < 16 && id === 'stage15')) && lv.stairsDown) {
      const exit = idx(lv, lv.stairsDown.tx, lv.stairsDown.ty);
      const cover = TILES[lv.tiles[exit]].solid ? exitCoverTile(lv) : STAIRS_DOWN;
      lv.tiles[exit] = lv.originalTiles[exit] = cover;
    }
    // Version 8 generated the Ancient Mine before its intended resources were
    // specified. Replace only its old ore types in both terrain snapshots:
    // Stone becomes Basalt, Titanium becomes Diamond, and Quartz becomes Iron.
    // Mined floor, cracks, Gold, Mossy Stone, loot and all other areas stay put.
    if (version === 8 && id === 'stage13') {
      for (const map of [lv.tiles, lv.originalTiles]) {
        for (let i = 0; i < map.length; i++) {
          if (map[i] === STONE) map[i] = BASALT;
          else if (map[i] === TITANIUM) map[i] = DIAMOND;
          else if (map[i] === QUARTZ) map[i] = IRON;
        }
      }
    }
    // Version 1 predates the Stage 5 exit. Add it to both the current terrain
    // and its reset snapshot, preserving every other tile and all progress.
    if (version === 1 && id === 'stage5') {
      const exit = idx(lv, lv.stairsDown.tx, lv.stairsDown.ty);
      if (lv.tiles[exit] !== FLOOR || lv.originalTiles[exit] !== FLOOR) saveError();
      lv.tiles[exit] = lv.originalTiles[exit] = STAIRS_DOWN;
    }
    // Before version 4 the ordinary Stage 8 stair was an empty floor tile;
    // the separate Titanium seam and any revealed secret entrance are untouched.
    if (version < 4 && id === 'stage7') {
      const exit = idx(lv, lv.stairsDown.tx, lv.stairsDown.ty);
      if (lv.tiles[exit] !== FLOOR || lv.originalTiles[exit] !== FLOOR) saveError();
      lv.tiles[exit] = lv.originalTiles[exit] = STAIRS_DOWN;
    }
    // Version 4's Haunted Descent ended on open floor. Keep its original
    // terrain, cracks, enemies and loot while adding the new downward stair.
    if (version < 5 && id === 'stage8') {
      const exit = idx(lv, lv.stairsDown.tx, lv.stairsDown.ty);
      if (lv.tiles[exit] !== FLOOR || lv.originalTiles[exit] !== FLOOR) saveError();
      lv.tiles[exit] = lv.originalTiles[exit] = STAIRS_DOWN;
    }
    // Pitch-Black Depths ended on open floor before Stage 10 existed. Add the
    // stairs to both snapshots without changing mining damage or pickups.
    if (version < 6 && id === 'stage9') {
      const exit = idx(lv, lv.stairsDown.tx, lv.stairsDown.ty);
      if (lv.tiles[exit] !== FLOOR || lv.originalTiles[exit] !== FLOOR) saveError();
      lv.tiles[exit] = lv.originalTiles[exit] = STAIRS_DOWN;
    }
    // Version 6 ended the Warden arena at an open floor tile. Preserve its
    // current encounter and terrain while adding the new Stage 11 exit.
    if (version < 7 && id === 'stage10') {
      const exit = idx(lv, lv.stairsDown.tx, lv.stairsDown.ty);
      if (lv.tiles[exit] !== FLOOR || lv.originalTiles[exit] !== FLOOR) saveError();
      lv.tiles[exit] = lv.originalTiles[exit] = STAIRS_DOWN;
    }
    // Stage 12's old lower hall was open floor. Add the exit in both the
    // live and reset terrain without rebuilding or losing a single ore tile.
    if (version < 8 && id === 'stage12') {
      const exit = idx(lv, lv.stairsDown.tx, lv.stairsDown.ty);
      if (lv.tiles[exit] !== FLOOR || lv.originalTiles[exit] !== FLOOR) saveError();
      lv.tiles[exit] = lv.originalTiles[exit] = STAIRS_DOWN;
    }
    if (lv.secretTile) {
      const seam = idx(lv, lv.secretTile.tx, lv.secretTile.ty);
      if (lv.originalTiles[seam] !== TITANIUM || ![TITANIUM, STAIRS_DOWN].includes(lv.tiles[seam])) saveError();
    }
    for (const map of [lv.tiles, lv.originalTiles]) {
      for (let x = 0; x < lv.w; x++) {
        if (map[idx(lv, x, 0)] !== WALL || map[idx(lv, x, lv.h - 1)] !== WALL) saveError();
      }
      for (let y = 0; y < lv.h; y++) {
        if (map[idx(lv, 0, y)] !== WALL || map[idx(lv, lv.w - 1, y)] !== WALL) saveError();
      }
      if (lv.stairsUp && map[idx(lv, lv.stairsUp.tx, lv.stairsUp.ty)] !== STAIRS_UP) saveError();
      if (lv.stairsDown && !(id === 'stage13' && version < 14)) {
        const exit = idx(lv, lv.stairsDown.tx, lv.stairsDown.ty);
        const tile = map[exit];
        if (id === 'stage13') {
          if (tile !== STAIRS_DOWN && !isMineableExitCover(tile)) saveError();
        } else if ((version < 11 || (lv.isBase && version >= 13)) ? tile !== STAIRS_DOWN :
            ![STAIRS_DOWN, exitCoverTile(lv)].includes(tile)) saveError();
      }
    }
    if (lv.vaultDoor) {
      const live = new Set(lv.vaultDoor.map((d) => lv.tiles[idx(lv, d.tx, d.ty)]));
      const original = new Set(lv.vaultDoor.map((d) => lv.originalTiles[idx(lv, d.tx, d.ty)]));
      const ok = (set) => set.size === 1 && [VAULT_DOOR, STAIRS_DOWN].includes([...set][0]);
      if (!ok(live) || !ok(original) || [...live][0] !== [...original][0]) saveError();
    }
    if (lv.stairsDown && version >= 11 && !(id === 'stage13' && version < 14)) {
      const exit = idx(lv, lv.stairsDown.tx, lv.stairsDown.ty);
      // In a migrated Stage 13, live and reset ore can legitimately differ;
      // the discovered stair itself must always agree in both snapshots.
      if (id === 'stage13' ? (lv.tiles[exit] === STAIRS_DOWN) !== (lv.originalTiles[exit] === STAIRS_DOWN)
          : lv.tiles[exit] !== lv.originalTiles[exit]) saveError();
    }
    function formations(values, map) {
      const result = new Set();
      for (const key of saveArray(values, size)) {
        const { tx, ty } = saveTileKey(key, lv);
        if (result.has(key) || map[idx(lv, tx, ty)] !== FLOOR) saveError();
        result.add(key);
      }
      return result;
    }
    lv.stalagmites = formations(raw.stalagmites, lv.tiles);
    lv.originalStalagmites = formations(raw.originalStalagmites, lv.originalTiles);
    lv.damage = new Map();
    for (const entry of saveArray(raw.damage, size)) {
      if (!Array.isArray(entry) || entry.length !== 2) saveError();
      const { tx, ty } = saveTileKey(entry[0], lv);
      const def = lv.stalagmites.has(entry[0]) ? TILES[STALAGMITE] : TILES[lv.tiles[idx(lv, tx, ty)]];
      if (lv.damage.has(entry[0]) || !def.hits || def.hits <= 1) saveError();
      lv.damage.set(entry[0], saveInteger(entry[1], 1, 1000));
    }
    if (isSolidInLevel(lv, Math.floor(lv.spawn.x / TS), Math.floor(lv.spawn.y / TS))) saveError();
    lv.pickups = saveArray(raw.pickups, 10000).map((p) => restorePickup(p, lv, version));
    // Magma Serpents exist only in Volcanic Central, from version 18 saves on.
    lv.serpents = raw.serpents === undefined ? [] : saveArray(raw.serpents, 8).map((s) => {
      saveObject(s);
      if (!['stage18', 'stage19'].includes(lv.id) || version < 18 || (lv.id === 'stage19' && version < 19)) saveError();
      const x = savePosition(s.x, lv.w * TS), y = savePosition(s.y, lv.h * TS);
      const angle = saveNumber(s.angle, -10, 10);
      const retarget = saveNumber(s.retarget, -10, 60);
      const targetX = savePosition(s.targetX, lv.w * TS), targetY = savePosition(s.targetY, lv.h * TS);
      const maxTrail = Math.round(BALANCE.serpentLength / BALANCE.serpentTrailSpacing);
      // Saves from before the body trail existed rebuild it behind the head.
      const trail = s.trail === undefined ? makeSerpent(x, y, angle).trail
        : saveArray(s.trail, maxTrail).map((p) => {
          saveObject(p);
          return { x: savePosition(p.x, lv.w * TS), y: savePosition(p.y, lv.h * TS) };
        });
      return { kind: 'serpent', x, y, angle, targetX, targetY, retarget, trail };
    });
    lv.prospectors = saveArray(raw.prospectors, 1024).map((p) => restoreEnemy(p, 'prospector', lv, version));
    lv.dynamites = saveArray(raw.dynamites, 1024).map((d) => {
      saveObject(d);
      const skeleton = version >= 8 ? saveBoolean(d.skeleton) : false;
      const fire = version >= 17 && d.fire !== undefined ? saveBoolean(d.fire) : false;
      const golemShot = version >= 17 && d.golemShot !== undefined ? saveBoolean(d.golemShot) : false;
      if ((skeleton && !['stage13', 'stage14', 'stage17'].includes(lv.id)) || (lv.id === 'stage14' && !skeleton)) saveError();
      if ((fire || golemShot) && (lv.id !== 'stage17' || !skeleton)) saveError();
      return { fromX: savePosition(d.fromX, lv.w * TS), fromY: savePosition(d.fromY, lv.h * TS),
        x: savePosition(d.x, lv.w * TS), y: savePosition(d.y, lv.h * TS),
        targetX: savePosition(d.targetX, lv.w * TS), targetY: savePosition(d.targetY, lv.h * TS),
        age: saveNumber(d.age, 0), skeleton, fire, golemShot };
    });
    lv.explosions = saveArray(raw.explosions, 1024).map((e) => {
      saveObject(e);
      const skeleton = version >= 8 ? saveBoolean(e.skeleton) : false;
      if ((skeleton && !['stage13', 'stage14'].includes(lv.id)) || (lv.id === 'stage14' && !skeleton)) saveError();
      return { x: savePosition(e.x, lv.w * TS), y: savePosition(e.y, lv.h * TS),
        age: saveNumber(e.age, 0), duration: saveNumber(e.duration, 0.001, 1000), skeleton };
    });
    if (version >= 5) {
      lv.boneProjectiles = saveArray(raw.boneProjectiles, 1024).map((b) => {
        saveObject(b);
        const bone = { x: saveNumber(b.x, 0, lv.w * TS), y: saveNumber(b.y, 0, lv.h * TS),
          vx: saveNumber(b.vx, -BALANCE.boneSpeed, BALANCE.boneSpeed),
          vy: saveNumber(b.vy, -BALANCE.boneSpeed, BALANCE.boneSpeed),
          age: saveNumber(b.age, 0, BALANCE.boneLifetime) };
        if (!['stage9', 'stage13'].includes(lv.id) || Math.abs(Math.hypot(bone.vx, bone.vy) - BALANCE.boneSpeed) > 1e-6 ||
            bone.age >= BALANCE.boneLifetime) saveError();
        return bone;
      });
    }
    saveObject(raw.timers);
    for (const name of AREA_TIMERS) {
      if (version < 4 && (name === 'ghostTimer' || name === 'graveDiggerTimer')) continue;
      if (version < 5 && name === 'infectedSkeletonTimer') continue;
      lv[name] = saveNumber(raw.timers[name]);
    }
    if (version >= 7) {
      if (lv.golemShrine) {
        const shrine = saveObject(raw.shrine);
        lv.shrineActivated = saveBoolean(shrine.activated);
        lv.shrineCooldown = saveNumber(shrine.cooldown, 0, BALANCE.shrineRespawnTime);
        if (!lv.shrineActivated && lv.shrineCooldown > 0) saveError();
      } else if (raw.shrine !== null) saveError();
    }
    if (redesignedStage6) {
      // Old saves started with visible stairs even though fresh areas now have a cover.
      if (lv.stairsDown) redesignedStage6[idx(lv, lv.stairsDown.tx, lv.stairsDown.ty)] = STAIRS_DOWN;
      lv.originalTiles = redesignedStage6;
      lv.originalStalagmites = new Set();
    }
    placeElevators(lv);
    return lv;
  }

  function restoreWarden(raw, lv, version) {
    if (raw === null) return null;
    saveObject(raw);
    if (lv.id !== 'stage10' || !lv.pedestal || !WARDEN_ACTIONS.includes(raw.action)) saveError();
    const boss = makeWarden(saveNumber(raw.x, 0, lv.w * TS), saveNumber(raw.y, 0, lv.h * TS));
    const oldMax = version < 7 ? BALANCE.wardenHp / 2 : BALANCE.wardenHp;
    boss.hp = saveNumber(raw.hp, 0.000001, oldMax) * (version < 7 ? 2 : 1);
    boss.flash = saveNumber(raw.flash, 0, 0.15);
    boss.phase = saveInteger(raw.phase, 1, 3);
    boss.action = raw.action;
    boss.timer = saveNumber(raw.timer, 0, 8);
    boss.attackIndex = saveInteger(raw.attackIndex, 0, MAX_SAVED_COUNT);
    boss.angle = saveNumber(raw.angle, -Math.PI, Math.PI);
    boss.originX = saveNumber(raw.originX, 0, lv.w * TS);
    boss.originY = saveNumber(raw.originY, 0, lv.h * TS);
    boss.travel = saveNumber(raw.travel, 0, BALANCE.wardenSwordRange + 4);
    boss.hit = saveBoolean(raw.hit);
    boss.spikeCooldown = version >= 7 ? saveNumber(raw.spikeCooldown, 0, BALANCE.wardenSpikeTick)
      : (boss.action === 'spikes' && boss.hit ? BALANCE.wardenSpikeTick : 0);
    boss.swordX = saveNumber(raw.swordX, 0, lv.w * TS);
    boss.swordY = saveNumber(raw.swordY, 0, lv.h * TS);
    boss.swordReturning = saveBoolean(raw.swordReturning);
    if (version >= 8) restoreEnemyPoison(raw, boss);
    const phaseOne = ['approach', 'chargeWarning', 'charge', 'slamWarning', 'slamImpact'];
    const later = ['idle', 'spikeWarning', 'spikes', 'swordWarning', 'sword', 'beamWarning', 'beam'];
    if (boss.phase !== wardenPhaseFor(boss.hp) ||
        (boss.phase === 1 ? !phaseOne.includes(boss.action) : !later.includes(boss.action)) ||
        (boss.phase < 3 && ['beamWarning', 'beam'].includes(boss.action)) ||
        (boss.phase > 1 && Math.hypot(boss.x - lv.pedestal.x, boss.y - lv.pedestal.y) > 1e-6) ||
        collidesInLevel(lv, boss.x, boss.y, boss.r)) saveError();
    return boss;
  }

  // Upgrade an older formation transactionally. Existing mined terrain,
  // cracked rocks, creatures, loot, formations and NPC routes all take
  // precedence. Both the current map and its reset map must stay safe.
  function tryUpgradeExitOutcrop(area, template, cells, active) {
    // Do not change collision geometry halfway through a saved encounter or a
    // projectile's flight, even if the actors are currently far from the exit.
    if (active && (active.warden || area.dynamites.length || area.explosions.length || area.boneProjectiles.length)) return false;
    const changes = [];
    for (const { tx, ty } of cells) {
      const at = idx(area, tx, ty), generated = template[at];
      if (!TILES[generated].solid) continue;
      const live = area.tiles[at], original = area.originalTiles[at];
      if (TILES[live].solid && TILES[original].solid) continue; // leave existing ore and damage alone
      if (live !== FLOOR || original !== FLOOR || area.stalagmites.has(tileKey(tx, ty)) ||
          area.originalStalagmites.has(tileKey(tx, ty))) return false;
      changes.push({ tx, ty, at, generated });
    }
    if (!changes.length) return false;

    const touches = (entity, radius, cell) => entity && Number.isFinite(entity.x) && Number.isFinite(entity.y) &&
      entity.x + radius > cell.tx * TS && entity.x - radius < (cell.tx + 1) * TS &&
      entity.y + radius > cell.ty * TS && entity.y - radius < (cell.ty + 1) * TS;
    const targetUses = (target, cell) => target && (
      (target.tx === cell.tx && target.ty === cell.ty) ||
      (target.goalTx === cell.tx && target.goalTy === cell.ty) ||
      target.route.some((point) => point.tx === cell.tx && point.ty === cell.ty));
    for (const cell of changes) {
      if (area.prospectors.some((p) => touches(p, p.r, cell) || targetUses(p.oreTarget, cell)) ||
          area.pickups.some((p) => !p.alreadyCollected && (touches(p, 4, cell) ||
            touches({ x: p.originX, y: p.originY }, 4, cell))) ||
          area.decor.some((d) => touches(d, 4, cell)) ||
          area.graves.some((g) => g.tx === cell.tx && g.ty === cell.ty) ||
          area.elevators.some((lift) => touches(lift, 6, cell)) ||
          (area.stations || []).some((station) => touches(station, 6, cell)) ||
          touches(area.pedestal, 8, cell) || touches(area.golemShrine, 8, cell) ||
          (active && (touches(active.player, BALANCE.playerRadius, cell) ||
            touches(active.warden, active.warden ? active.warden.r : 0, cell) ||
            Object.values(active.enemies).some((list) => list.some((enemy) => touches(enemy, enemy.r, cell)))))) return false;
    }

    const originalView = { ...area, tiles: area.originalTiles, stalagmites: area.originalStalagmites };
    const beforeLive = reachableOnEntry(area), beforeReset = reachableOnEntry(originalView);
    const wideLive = area.id === 'stage4' && largeSlimeRoutesOpen(area);
    const wideReset = area.id === 'stage4' && largeSlimeRoutesOpen(originalView);
    for (const { at, generated } of changes) area.tiles[at] = area.originalTiles[at] = generated;
    const afterLive = reachableOnEntry(area), afterReset = reachableOnEntry(originalView);
    const keepsRoutes = (before, after, map, formations) => {
      for (let at = 0; at < before.length; at++) {
        if (before[at] && !after[at] && !TILES[map[at]].solid &&
            !formations.has(tileKey(at % area.w, Math.floor(at / area.w)))) return false;
      }
      return true;
    };
    if (!keepsRoutes(beforeLive, afterLive, area.tiles, area.stalagmites) ||
        !keepsRoutes(beforeReset, afterReset, area.originalTiles, area.originalStalagmites) ||
        (wideLive && !largeSlimeRoutesOpen(area)) || (wideReset && !largeSlimeRoutesOpen(originalView))) {
      for (const { at } of changes) area.tiles[at] = area.originalTiles[at] = FLOOR;
      return false;
    }
    return true;
  }

  function prepareSaveText(text) {
    if (typeof text !== 'string' || text.length > MAX_SAVE_SIZE) saveError('The save file is too large or unreadable.');
    let data;
    try { data = JSON.parse(text); } catch (err) { saveError('The save file is not valid JSON.'); }
    saveObject(data);
    if (data.format !== SAVE_FORMAT) saveError('This is not a Mining Simulator save file.');
    if (!SUPPORTED_SAVE_VERSIONS.includes(data.version)) saveError('This save was made for an unsupported version of the game.');
    if (typeof data.savedAt !== 'string' || data.savedAt.length > 40 || !Number.isFinite(Date.parse(data.savedAt))) saveError();
    if (typeof data.currentLevel !== 'string' || !Object.hasOwn(AREA_BUILDERS, data.currentLevel)) saveError();

    const savedState = saveObject(data.state), stats = saveObject(savedState.stats);
    // Saves record the DLCs they were played with. The account must own each one.
    // Run counters from the save. A save without them starts the counts at zero.
    const savedRun = data.achievementRun === undefined ? null : saveObject(data.achievementRun);
    const checkCount = (value) => { if (!Number.isInteger(value) || value < 0 || value > 100000) saveError(); return value; };
    const nextAchRun = savedRun
      ? { pickaxesBroken: checkCount(savedRun.pickaxesBroken), stageKills: checkCount(savedRun.stageKills) } : freshAchRun();
    const savedDlcs = data.dlcs === undefined ? {} : saveObject(data.dlcs), nextDlcs = {};
    for (const id of Object.keys(savedDlcs)) {
      const entry = dlcCatalogEntry(id);
      if (!entry) saveError('This save uses a DLC this game does not have.');
      const flags = saveObject(savedDlcs[id]);
      if (saveBoolean(flags.active) !== true) saveError();
      if (!ownsDlc(id)) saveError(`This save needs ${entry.name}, which is not on this account.`);
      nextDlcs[id] = { active: true, entered: saveBoolean(flags.entered) };
    }
    const oldTools = data.version < 10 ? saveObject(savedState.tools) : null;
    const oldPick = oldTools ? saveInteger(oldTools.pickaxe, 1, data.version === 1 ? 3 : MAX_TIER) : null;
    const oldSword = oldTools ? saveInteger(oldTools.sword, 1, data.version === 1 ? 3 : MAX_TIER) : null;
    const oldMercury = data.version < 10 && data.version >= 2 ? saveBoolean(savedState.mercurySword) : false;
    if (!['pickaxe', 'sword'].includes(savedState.tool)) saveError();
    const nextState = {
      hp: saveNumber(savedState.hp, 0.000001, BALANCE.playerMaxHp),
      // Old saves have no history of the last hit; start a fresh safe wait.
      healDelay: data.version >= 5 ? saveNumber(savedState.healDelay, 0, BALANCE.healingDelay)
        : (savedState.hp < BALANCE.playerMaxHp ? BALANCE.healingDelay : 0),
      healProgress: data.version >= 5 ? saveNumber(savedState.healProgress, 0, BALANCE.healingInterval) : 0,
      poisonTime: data.version >= 8 ? saveNumber(savedState.poisonTime, 0, BALANCE.playerPoisonDuration) : 0,
      poisonDistance: data.version >= 8 ? saveNumber(savedState.poisonDistance, 0, TS) : 0,
      time: saveNumber(savedState.time, 0), tool: savedState.tool,
      bagPage: data.version >= 10 ? saveInteger(savedState.bagPage, 0, 1) : 0,
      elevatorUnlocked: data.version >= 3 ? saveBoolean(savedState.elevatorUnlocked) : false,
      wardenDefeated: data.version >= 6 ? saveBoolean(savedState.wardenDefeated) : false,
      magmaWardenDefeated: data.version >= 20 ? saveBoolean(savedState.magmaWardenDefeated) : false,
      dlcs: nextDlcs,
      achievementRun: nextAchRun,
      voidPowerTime: data.version >= 6 ? saveNumber(savedState.voidPowerTime, 0, BALANCE.voidPowerDuration) : 0,
      voidPowerCooldown: data.version >= 6 ? saveNumber(savedState.voidPowerCooldown, 0, BALANCE.voidPowerCooldown) : 0,
      invuln: saveNumber(savedState.invuln, 0), cooldown: saveNumber(savedState.cooldown, 0),
      transitionLock: saveNumber(savedState.transitionLock, -1, 1000), swingDir: saveNumber(savedState.swingDir),
      stats: Object.fromEntries(SAVE_STATS.map((name) => [name,
        ((data.version < 4 && (name === 'ghostsSlain' || name === 'graveDiggersSlain')) ||
          (data.version < 5 && name === 'infectedSkeletonsSlain') ||
          (data.version < 7 && name === 'crabocksSlain') ||
          (data.version < 16 && name === 'scorpionsSlain') ||
          (data.version < 8 && name === 'skeletonsSlain'))
          ? 0 : saveInteger(stats[name], 0, MAX_SAVED_COUNT)])),
    };
    if (nextState.healProgress >= BALANCE.healingInterval ||
        nextState.poisonDistance >= TS || (nextState.poisonTime === 0 && nextState.poisonDistance !== 0) ||
        (nextState.healDelay > 0 && nextState.healProgress > 0) ||
        (!nextState.wardenDefeated && (nextState.voidPowerTime > 0 || nextState.voidPowerCooldown > 0)) ||
        nextState.voidPowerTime > nextState.voidPowerCooldown + 1e-7) saveError();
    const rawPlayer = saveObject(data.player);
    const nextPlayer = { x: saveNumber(rawPlayer.x, 0), y: saveNumber(rawPlayer.y, 0),
      faceX: saveNumber(rawPlayer.faceX, -1, 1), faceY: saveNumber(rawPlayer.faceY, -1, 1),
      aim: saveNumber(rawPlayer.aim), walk: saveNumber(rawPlayer.walk) };
    function restoreCell(cell, expectedKind = null) {
      if (cell === null) return null;
      saveObject(cell);
      if (typeof cell.item !== 'string' || !Object.hasOwn(ITEMS, cell.item) ||
          (data.version < 14 && ['obsidian', 'bone', 'obsidianPickaxe', 'boneDagger'].includes(cell.item)) ||
          (data.version < 15 && cell.item === 'nickel') || (data.version < 17 && cell.item === 'magma') ||
          (data.version < 19 && V19_ITEMS.includes(cell.item)) || (data.version < 20 && V20_ITEMS.includes(cell.item))) saveError();
      const def = ITEMS[cell.item];
      if (def.isTool) {
        if (data.version < 10 || (expectedKind && def.kind !== expectedKind) || saveInteger(cell.count, 1, 1) !== 1) saveError();
        const mercury = saveBoolean(cell.mercury);
        if (mercury && def.kind !== 'sword') saveError();
        const tool = { item: cell.item, count: 1, durability: 0, mercury };
        tool.durability = saveInteger(cell.durability, 1, maxToolUses(tool));
        return tool;
      }
      if (expectedKind) saveError();
      return { item: cell.item, count: saveInteger(cell.count, 1, STACK_MAX) };
    }
    if (!Array.isArray(data.inventory) || data.inventory.length !== (data.version < 10 ? 10 : 20)) saveError();
    const nextInventory = data.inventory.map((cell) => restoreCell(cell));
    while (nextInventory.length < 20) nextInventory.push(null);
    let nextEquipment;
    if (data.version < 10) {
      const oldMaterial = [null, 'stone', 'copper', 'iron', 'titanium'];
      nextEquipment = { pickaxe: makeTool(oldMaterial[oldPick], 'pickaxe'),
        sword: makeTool(oldMaterial[oldSword], 'sword', oldMercury) };
    } else {
      const rawEquipment = saveObject(data.equipment);
      nextEquipment = { pickaxe: restoreCell(rawEquipment.pickaxe, 'pickaxe'), sword: restoreCell(rawEquipment.sword, 'sword') };
    }
    const rawStorage = saveObject(data.storage);
    const nextStorage = Object.fromEntries(RESOURCE_ITEMS.map((item) =>
      [item, ((data.version === 1 && LEGACY_NEW_ITEMS.has(item)) || (data.version < 4 && STAGE8_ITEMS.has(item)) ||
        (data.version < 5 && STAGE9_ITEMS.has(item)) || (data.version < 6 && STAGE10_ITEMS.has(item)) ||
        (data.version < 7 && CAVERN_TEMPLE_ITEMS.has(item)) || (data.version < 9 && item === 'basalt') ||
        (data.version < 10 && ['liquidSilver', 'liquidTitanium'].includes(item)) ||
        (data.version < 14 && ['obsidian', 'bone'].includes(item)) || (data.version < 15 && item === 'nickel') || (data.version < 17 && item === 'magma') || (data.version < 19 && V19_ITEMS.includes(item)) || (data.version < 20 && V20_ITEMS.includes(item))) && !Object.hasOwn(rawStorage, item)
        ? 0 : saveInteger(rawStorage[item], 0, MAX_SAVED_COUNT)]));
    const hasMercury = nextStorage.mercury > 0 || nextInventory.some((cell) =>
      cell && (cell.item === 'mercury' || (ITEMS[cell.item].isTool && cell.mercury))) ||
      !!(nextEquipment.sword && nextEquipment.sword.mercury);
    nextState.mercuryDiscovered = data.version >= 11 ? saveBoolean(savedState.mercuryDiscovered) : hasMercury;
    if (hasMercury && !nextState.mercuryDiscovered) saveError();
    const rawMelter = saveObject(data.melter);
    if (typeof rawMelter.selectedOre !== 'string' || !Object.hasOwn(INGOT_FOR_ORE, rawMelter.selectedOre)) saveError();
    const nextMelter = { coal: saveInteger(rawMelter.coal, 0, MAX_SAVED_COUNT),
      copper: saveInteger(rawMelter.copper, 0, MAX_SAVED_COUNT),
      iron: saveInteger(rawMelter.iron, 0, MAX_SAVED_COUNT),
      silver: data.version < 10 ? 0 : saveInteger(rawMelter.silver, 0, MAX_SAVED_COUNT),
      titanium: data.version < 10 ? 0 : saveInteger(rawMelter.titanium, 0, MAX_SAVED_COUNT),
      bauxite: saveInteger(rawMelter.bauxite, 0, MAX_SAVED_COUNT), selectedOre: rawMelter.selectedOre };
    for (const ore of Object.keys(INGOT_FOR_ORE)) if (ore !== nextMelter.selectedOre && nextMelter[ore] > 0) saveError();
    const rawUnlocks = saveObject(data.traderUnlocked);
    const nextUnlocks = Object.fromEntries(Object.keys(COINS).map((kind) => [kind, saveBoolean(rawUnlocks[kind])]));
    if (!nextUnlocks.copper) saveError();

    const savedAreas = saveObject(data.areas), nextLevels = {}, exitLayouts = {};
    if ((data.version < 8 && Object.hasOwn(savedAreas, 'stage13')) ||
        (data.version < 14 && Object.hasOwn(savedAreas, 'stage14')) ||
        (data.version < 15 && Object.hasOwn(savedAreas, 'stage15')) ||
        (data.version < 16 && Object.hasOwn(savedAreas, 'stage16')) ||
        (data.version < 17 && Object.hasOwn(savedAreas, 'stage17')) ||
        (data.version < 18 && Object.hasOwn(savedAreas, 'stage18')) ||
        (data.version < 19 && Object.hasOwn(savedAreas, 'stage19')) ||
        (data.version < 20 && Object.hasOwn(savedAreas, 'stage20'))) saveError();
    for (const id of Object.keys(AREA_BUILDERS)) {
      nextLevels[id] = Object.hasOwn(savedAreas, id) ? restoreArea(savedAreas[id], id, data.version, exitLayouts) : null;
    }
    refreshMeltingSandsOres(nextLevels.stage17);
    if (!nextLevels.home || !nextLevels[data.currentLevel] || (nextState.elevatorUnlocked && !nextLevels.stage7) ||
        (nextState.wardenDefeated && !nextLevels.stage10)) saveError();
    const lv = nextLevels[data.currentLevel];
    const nextWarden = data.version >= 6 ? restoreWarden(data.warden, lv, data.version) : null;
    if (nextState.wardenDefeated && nextWarden) saveError();
    if (nextPlayer.x > lv.w * TS || nextPlayer.y > lv.h * TS ||
        collidesInLevel(lv, nextPlayer.x, nextPlayer.y, BALANCE.playerRadius)) saveError('The saved player position is invalid.');
    const rawEnemies = saveObject(data.enemies);
    const nextEnemies = {};
    const legacyArmour = data.version < 10 ? legacySwordDamageFor(oldSword, oldMercury) :
      (nextEquipment.sword ? TOOL_MATERIALS[ITEMS[nextEquipment.sword.item].material].damage : BALANCE.swordDamage);
    for (const [list, kind] of [['slimes', 'slime'], ['moles', 'mole'], ['spiders', 'spider'],
      ['scorpions', 'scorpion'], ['golems', 'golem'], ['ghosts', 'ghost'], ['graveDiggers', 'graveDigger'],
      ['infectedSkeletons', 'infectedSkeleton']]) {
      if ((data.version < 4 && (list === 'ghosts' || list === 'graveDiggers')) ||
          (data.version < 5 && list === 'infectedSkeletons') || (data.version < 16 && list === 'scorpions')) nextEnemies[list] = [];
      else nextEnemies[list] = saveArray(rawEnemies[list], 1024).map((enemy) => restoreEnemy(enemy, kind, lv, data.version, legacyArmour));
    }
    if (nextEnemies.ghosts.length > BALANCE.maxGhosts || nextEnemies.graveDiggers.length > BALANCE.maxGraveDiggers ||
        nextEnemies.infectedSkeletons.length > BALANCE.maxInfectedSkeletons) saveError();
    const guardians = nextEnemies.golems.filter((g) => g.shrine);
    if (guardians.length > 1 || (guardians.length && (!lv.shrineActivated || lv.shrineCooldown > 0))) saveError();

    if (data.version < 14 && nextLevels.stage13) {
      // The former terminal floor had ordinary terrain here, not a stair.
      // Preserve a mineable live ore, its cracks, and the reset ore separately.
      // If the tile was already mined, reveal the stair without burying anyone
      // or moving any pickup. Only an indestructible wall needs a new cover.
      const mine = nextLevels.stage13;
      const exit = idx(mine, mine.stairsDown.tx, mine.stairsDown.ty);
      if (!TILES[mine.tiles[exit]].solid) {
        mine.tiles[exit] = mine.originalTiles[exit] = STAIRS_DOWN;
      } else {
        if (!isMineableExitCover(mine.tiles[exit])) mine.tiles[exit] = BASALT;
        if (!isMineableExitCover(mine.originalTiles[exit])) mine.originalTiles[exit] = mine.tiles[exit];
      }
    }

    if (data.version < 13) {
      // Validate the old player and terrain first. Then remove the former Home
      // outcrop from both snapshots, without touching inventory, loot or actors.
      const home = nextLevels.home;
      for (const map of [home.tiles, home.originalTiles]) {
        for (let i = 0; i < map.length; i++) if (map[i] === STONE) map[i] = FLOOR;
        map[idx(home, home.stairsDown.tx, home.stairsDown.ty)] = STAIRS_DOWN;
      }
      placeElevators(home);
    }

    // Previously visited destinations stay accessible. If a destination has not
    // been reached, old uncovered stairs gain a cover unless something is
    // currently occupying the tile; never bury a saved player, enemy, or loot.
    if (data.version < 11) {
      for (const area of Object.values(nextLevels)) {
        if (!area || area.isBase || !area.stairsDown || nextLevels[area.downTarget] || area.id === 'stage13') continue;
        const { tx, ty } = area.stairsDown;
        const intersects = (entity, radius = 0) => entity && Number.isFinite(entity.x) && Number.isFinite(entity.y) &&
          entity.x + radius > tx * TS && entity.x - radius < (tx + 1) * TS &&
          entity.y + radius > ty * TS && entity.y - radius < (ty + 1) * TS;
        const occupied = area.prospectors.some((p) => intersects(p, p.r) || (p.oreTarget &&
          (p.oreTarget.goalTx === tx && p.oreTarget.goalTy === ty ||
            p.oreTarget.route.some((point) => point.tx === tx && point.ty === ty)))) ||
          area.pickups.some((pickup) => !pickup.alreadyCollected && (intersects(pickup) ||
            (pickup.phase === 'flying' && intersects({ x: pickup.originX, y: pickup.originY }))));
        const activeOccupied = area === lv && (intersects(nextPlayer, BALANCE.playerRadius) ||
          intersects(nextWarden, nextWarden ? nextWarden.r : 0) ||
          Object.values(nextEnemies).some((list) => list.some((enemy) => intersects(enemy, enemy.r))));
        if (!occupied && !activeOccupied) {
          const exit = idx(area, tx, ty);
          area.tiles[exit] = area.originalTiles[exit] = exitCoverTile(area);
        }
      }
    }
    if (data.version < 12) {
      for (const area of Object.values(nextLevels)) {
        if (!area || !area.stairsDown || area.id === 'stage13') continue;
        const template = exitLayouts[area.id];
        const active = area === lv ? { player: nextPlayer, enemies: nextEnemies, warden: nextWarden } : null;
        const exit = idx(area, area.stairsDown.tx, area.stairsDown.ty);
        // Never re-cover or alter the surroundings of an already discovered exit.
        if (area.originalTiles[exit] !== STAIRS_DOWN) {
          tryUpgradeExitOutcrop(area, template, exitOutcropCells(area), active);
        }
        // The adjoining vein can be upgraded even while the seam is open; its
        // own saved tile is never changed and still resets by its usual rules.
        if (area.secretTile) tryUpgradeExitOutcrop(area, template, SPIRAL_SEAM_OUTCROP, active);
      }
    }
    return { currentLevel: data.currentLevel, state: nextState, player: nextPlayer,
      inventory: nextInventory, equipment: nextEquipment, storage: nextStorage, melter: nextMelter,
      traderUnlocked: nextUnlocks, levels: nextLevels, enemies: nextEnemies, warden: nextWarden };
  }

  function applyPreparedSave(saved) {
    cancelSaveConfirmation(false);
    clearTouchMove();
    saveLoadRevision++;
    runSave = null;
    for (const id of Object.keys(AREA_BUILDERS)) levels[id] = saved.levels[id];
    level = levels[saved.currentLevel];
    warden = saved.warden;
    magmaWarden = null; clearMagmaFx(); // an unfinished Magma fight restarts whole
    transformSword = null; state.transformTime = 0; state.transformMeter = 0;
    for (let i = 0; i < inventory.length; i++) inventory[i] = saved.inventory[i];
    for (const item of RESOURCE_ITEMS) storage[item] = saved.storage[item];
    equipment.pickaxe = saved.equipment.pickaxe; equipment.sword = saved.equipment.sword;
    for (const key of ['coal', 'copper', 'iron', 'silver', 'titanium', 'bauxite', 'selectedOre']) melter[key] = saved.melter[key];
    for (const kind of Object.keys(COINS)) traderUnlocked[kind] = saved.traderUnlocked[kind];
    for (const [list, values] of [[slimes, saved.enemies.slimes], [moles, saved.enemies.moles],
      [spiders, saved.enemies.spiders], [scorpions, saved.enemies.scorpions], [golems, saved.enemies.golems],
      [ghosts, saved.enemies.ghosts], [graveDiggers, saved.enemies.graveDiggers],
      [infectedSkeletons, saved.enemies.infectedSkeletons]]) {
      list.length = 0;
      list.push(...values);
    }
    particles.length = floaters.length = melterBursts.length = 0;
    state.hp = saved.state.hp;
    state.healDelay = saved.state.healDelay;
    state.healProgress = saved.state.healProgress;
    state.poisonTime = saved.state.poisonTime;
    state.poisonDistance = saved.state.poisonDistance;
    state.time = saved.state.time;
    state.bagPage = saved.state.bagPage; state.mercuryDiscovered = saved.state.mercuryDiscovered;
    selectedInventory = null; discardArmed = false;
    state.elevatorUnlocked = saved.state.elevatorUnlocked;
    state.wardenDefeated = saved.state.wardenDefeated;
    // Saves made before achievements existed still record the victory, so the achievement is granted here.
    if (saved.state.wardenDefeated) unlockAchievement('dep-dark');
    state.magmaWardenDefeated = saved.state.magmaWardenDefeated;
    state.dlcs = saved.state.dlcs;
    achRun = saved.state.achievementRun;
    state.voidPowerTime = saved.state.voidPowerTime;
    state.voidPowerCooldown = saved.state.voidPowerCooldown;
    state.invuln = saved.state.invuln;
    state.cooldown = saved.state.cooldown;
    state.swingDouble = saved.state.tool === 'sword' && !!saved.equipment.sword &&
      ITEMS[saved.equipment.sword.item].material === 'bone';
    state.transitionLock = saved.state.transitionLock;
    state.swingDir = saved.state.swingDir;
    state.shack = 0;
    for (const name of SAVE_STATS) state[name] = saved.state.stats[name];
    for (const name of ['x', 'y', 'faceX', 'faceY', 'aim', 'walk']) player[name] = saved.player[name];
    const loadedTile = playerTile();
    resumedStage13Exit = level.id === 'stage13' && loadedTile.tx === level.stairsDown.tx &&
      loadedTile.ty === level.stairsDown.ty && getTile(loadedTile.tx, loadedTile.ty) === STAIRS_DOWN;
    player.vx = player.vy = player.hurtFlash = 0;
    const worldWidth = level.w * TS, worldHeight = level.h * TS;
    camera.x = worldWidth > W ? clamp(player.x, W / 2, worldWidth - W / 2) : worldWidth / 2;
    camera.y = worldHeight > H ? clamp(player.y, H / 2, worldHeight - H / 2) : worldHeight / 2;
    pointer.down = false; pointer.inside = false;
    keys.clear();
    state.mode = 'paused'; refreshPauseSlotOptions(true);
    clearForgeBench();
    state.openStation = null;
    el.menu.classList.add('is-hidden');
    closeHomeOverlays();
    el.over.classList.add('is-hidden');
    el.station.classList.add('is-hidden');
    el.inventoryMenu.classList.add('is-hidden');
    el.pause.classList.remove('is-hidden');
    el.hud.classList.remove('is-hidden');
    el.dock.classList.remove('is-hidden');
    stage.classList.remove('is-playing');
    showAreaName(level);
    selectTool(saved.state.tool);
    syncBag(); syncVitals(); syncPoisonUI(); syncWardenUI(); syncVoidUI(); refreshStation(); clearToast();
    if (el.resume.focus) el.resume.focus({ preventScroll: true });
    last = 0;
  }

  function loadSaveText(text) {
    const prepared = prepareSaveText(text);
    applyPreparedSave(prepared);
    return true;
  }

  // Browser slots: slot 1 keeps the original storage key, so existing saves stay put.
  function slotKey(slot) {
    return slot === 1 ? SAVE_KEY : `${SAVE_KEY}.slot${slot}`;
  }

  function browserSlotText(slot) {
    if (!window.localStorage) throw new Error('Browser storage is unavailable. Download a save file instead.');
    return window.localStorage.getItem(slotKey(slot));
  }

  // The slot a new Save and Exit should use: the one this run came from, else
  // the first empty slot.
  function defaultSaveSlot() {
    if (runSave) return runSave.slot;
    for (let slot = 1; slot <= SAVE_SLOT_COUNT; slot++) {
      if (!slotSummary(slot).exists) return slot;
    }
    return 1;
  }

  function refreshPauseSlotOptions(reset = false) {
    const select = el.pauseSlot;
    if (!select) return;
    const keep = reset ? defaultSaveSlot() : (Number(select.value) || defaultSaveSlot());
    select.innerHTML = '';
    for (let slot = 1; slot <= SAVE_SLOT_COUNT; slot++) {
      const summary = slotSummary(slot);
      const option = document.createElement('option');
      option.value = String(slot);
      if (summary.damaged) option.textContent = `Slot ${slot} · unreadable (replaces)`;
      else if (summary.exists) option.textContent = `Slot ${slot} · ${summary.area} (replaces)`;
      else option.textContent = `Slot ${slot} · empty`;
      select.appendChild(option);
    }
    select.value = String(keep);
  }

  function refreshSaveMenu() {
    const cloud = usesCloudSaves();
    let latest = null, damaged = false, filled = false;
    for (let slot = 1; slot <= SAVE_SLOT_COUNT; slot++) {
      const summary = slotSummary(slot);
      if (!summary.exists) continue;
      filled = true;
      if (summary.damaged) { damaged = true; continue; }
      if (!latest || (summary.savedAt || 0) > (latest.summary.savedAt || 0)) latest = { slot, summary };
    }
    let message = 'Pause your game to save your progress.', error = false;
    if (latest) {
      const when = `${latest.summary.area} · Slot ${latest.slot} · ${latest.summary.savedAt ? new Date(latest.summary.savedAt).toLocaleString() : 'Unknown date'}`;
      message = cloud ? `Saved on your account in ${when}` : `Saved in ${when}`;
    } else if (damaged) {
      message = cloud
        ? 'Your account save could not be read. Start a new game or load a backup file.'
        : 'Browser save unavailable or damaged. Load a backup file or start a new game.';
      error = true;
    }
    el.continueSave.dataset.slot = latest ? String(latest.slot) : '';
    el.continueSave.classList.toggle('is-hidden', !latest);
    el.continueSave.disabled = !latest;
    el.play.classList.toggle('btn-quiet', !!latest);
    el.play.textContent = latest ? 'New game' : 'Enter the base';
    setSaveStatus(el.menuSaveStatus, message, error);
    if (el.saveSlots) el.saveSlots.classList.toggle('is-hidden', !(filled || pendingImport !== null));
    renderSaveSlots(el.saveSlots, 'title');
    refreshPauseSlotOptions();
  }

  // Writes one slot: a cloud slot on the account, or a browser slot.
  async function writeSlot(slot, text) {
    if (usesCloudSaves()) {
      const saved = await cloudRequest('/save', { method: 'PUT', body: { text, slot } });
      cloudSlots[slot - 1] = { text, savedAt: saved.save.savedAt };
      return;
    }
    if (!window.localStorage) throw new Error('Storage unavailable.');
    window.localStorage.setItem(slotKey(slot), text);
  }

  function applyCloudSlots(saves) {
    cloudSlots = Array.from({ length: SAVE_SLOT_COUNT }, (_, i) => {
      const entry = Array.isArray(saves) ? saves[i] : null;
      return entry && typeof entry.text === 'string' ? { text: entry.text, savedAt: entry.savedAt } : null;
    });
  }

  // The slot's current text, read fresh from the server for cloud accounts so a
  // save made on another device is never replaced without asking.
  async function freshSlotText(slot) {
    if (!usesCloudSaves()) return slotText(slot);
    const data = await cloudRequest('/saves');
    applyCloudSlots(data.saves);
    return cloudSlots[slot - 1] ? cloudSlots[slot - 1].text : null;
  }

  // Stores text in a slot. A different save already there is replaced only
  // after the player confirms. Resolves true once the slot holds the text.
  async function putInSlot(slot, text, status, returnFocus) {
    const write = async () => {
      try {
        await writeSlot(slot, text);
        return true;
      } catch (err) {
        const reason = err.status === 401
          ? 'Your sign-in on this device has expired. Sign in again; your run is still here.'
          : err.message;
        const who = usesCloudSaves() ? 'Could not save to your account.' : `Could not save to Slot ${slot}.`;
        setSaveStatus(status, `${who} ${reason} The old save was kept.`, true);
        return false;
      }
    };
    let existing;
    try {
      existing = await freshSlotText(slot);
    } catch (err) {
      const who = usesCloudSaves() ? 'Could not save to your account.' : `Could not check Slot ${slot}.`;
      setSaveStatus(status, `${who} ${err.message} Your run is still here, so try again.`, true);
      return false;
    }
    if (!existing || (runSave && runSave.slot === slot && runSave.text === existing)) return write();
    return new Promise((resolve) => {
      requestSaveConfirmation(`Replace Slot ${slot}?`,
        `Slot ${slot} already holds a different save. Replacing it cannot be undone.`, 'Replace save',
        () => { write().then(resolve); }, returnFocus,
        () => { setSaveStatus(status, `Slot ${slot} was not changed.`); resolve(false); });
    });
  }

  // Browser slots are removed at once (returns null). Cloud slots return a promise.
  function deleteSlot(slot) {
    const forget = () => { if (runSave && runSave.slot === slot) runSave = null; };
    if (usesCloudSaves()) {
      return cloudRequest(`/save?slot=${slot}`, { method: 'DELETE' }).then(() => {
        cloudSlots[slot - 1] = null;
        forget();
      });
    }
    if (!window.localStorage) throw new Error('Browser storage is unavailable.');
    window.localStorage.removeItem(slotKey(slot));
    forget();
    return null;
  }

  // Keep the cached cloud slots in step with whoever is signed in right now.
  function syncCloudSaveCache() {
    const owner = usesCloudSaves() ? account.id : null;
    if (owner === cloudSaveOwner) return;
    cloudSaveOwner = owner;
    cloudSlots = [null, null, null];
    refreshSaveMenu();
    if (owner) loadCloudSaveCache(owner);
  }

  async function loadCloudSaveCache(owner) {
    try {
      const data = await cloudRequest('/saves');
      if (cloudSaveOwner !== owner) return; // signed out or switched while waiting
      applyCloudSlots(data.saves);
    } catch (err) {
      // Offline: leave the cache empty and try again on the next account refresh.
      if (cloudSaveOwner === owner) cloudSaveOwner = null;
    }
    refreshSaveMenu();
    if (profileVisible()) refreshProfile();
  }

  function loadBrowserSlot(slot) {
    try {
      const text = browserSlotText(slot);
      if (!text) throw new Error(`Slot ${slot} is empty.`);
      loadSaveText(text);
      runSave = { slot, text };
      setSaveStatus(el.pauseSaveStatus, 'Browser save loaded. Press Keep going when ready.');
      return true;
    } catch (err) {
      setSaveStatus(el.menuSaveStatus, `Could not load the browser save. ${err.message}`, true);
      return false;
    }
  }

  // Continue a slot on the title screen. Cloud accounts fetch every slot first,
  // so a save made on another device shows up here.
  async function continueSave(slot) {
    const chosen = Number(slot) || Number(el.continueSave.dataset.slot) || 1;
    pendingImport = null;
    if (!usesCloudSaves()) return loadBrowserSlot(chosen);
    if (continueBusy) return false;
    continueBusy = true;
    try {
      const data = await cloudRequest('/saves');
      if (state.mode !== 'menu') return false; // the player moved on while waiting
      applyCloudSlots(data.saves);
      const entry = cloudSlots[chosen - 1];
      if (!entry) {
        refreshSaveMenu();
        setSaveStatus(el.menuSaveStatus, `Slot ${chosen} is empty.`, true);
        return false;
      }
      loadSaveText(entry.text);
      runSave = { slot: chosen, text: entry.text };
      setSaveStatus(el.pauseSaveStatus, 'Save loaded. Press Keep going when ready.');
      return true;
    } catch (err) {
      setSaveStatus(el.menuSaveStatus, `Could not load your account save. ${err.message}`, true);
      return false;
    } finally {
      continueBusy = false;
    }
  }

  // A file chosen on the title screen goes into the slot the player picks.
  async function putPendingImport(slot) {
    const text = pendingImport;
    if (!text) return false;
    if (!account) {
      setSaveStatus(el.menuSaveStatus, 'Sign in first to store a save file in a slot.', true);
      return false;
    }
    if (saveExitBusy) return false;
    setSaveExitBusy(true);
    let stored = false;
    try {
      stored = await putInSlot(slot, text, el.menuSaveStatus, null);
    } finally {
      setSaveExitBusy(false);
    }
    if (stored) {
      pendingImport = null;
      refreshSaveMenu();
      setSaveStatus(el.menuSaveStatus, `Save file stored in Slot ${slot}. Choose Continue to play it.`);
    } else {
      renderSaveSlots(el.saveSlots, 'title');
    }
    return stored;
  }

  // A signed-in cloud session can be missing from memory (for example before the
  // sign-in check finishes after a refresh). If it is still stored on this device,
  // use it instead of asking the player to sign in again.
  function restoreStoredCloudSession() {
    if (!cloudEnabled()) return false;
    const saved = readCloudSession();
    if (!saved) return false;
    cloudToken = saved.token;
    account = { ...saved.user, cloud: true };
    refreshAccountUI();
    return true;
  }

  // Browser slots are written synchronously, so browser-only accounts never wait.
  // Replacing a different save asks first; onStored runs once the slot holds it.
  function writeBrowserSlot(slot, text, revision, mode, status, onStored) {
    if (saveLoadRevision !== revision || state.mode !== mode) {
      setSaveStatus(status, 'The run changed; pause and save again.', true);
      return false;
    }
    try {
      window.localStorage.setItem(slotKey(slot), text);
    } catch (err) {
      setSaveStatus(status, 'Could not save in this browser. The previous save was kept; download a save file instead.', true);
      return false;
    }
    runSave = { slot, text };
    refreshSaveMenu();
    if (onStored) onStored();
    return true;
  }

  function saveToBrowser(slot = 1, status = el.pauseSaveStatus, returnFocus = el.saveExit, onStored = null) {
    let text;
    try {
      text = createSaveText();
      prepareSaveText(text); // never replace a good save with an unreadable one
    } catch (err) {
      setSaveStatus(status, `Could not save: ${err.message} Your previous browser save was kept.`, true);
      return false;
    }
    let existing;
    try {
      existing = browserSlotText(slot);
    } catch (err) {
      setSaveStatus(status, 'Could not save in this browser. The previous save was kept; download a save file instead.', true);
      return false;
    }
    const revision = saveLoadRevision, mode = state.mode;
    const write = () => writeBrowserSlot(slot, text, revision, mode, status, onStored);
    if (existing && !(runSave && runSave.slot === slot && runSave.text === existing)) {
      requestSaveConfirmation(slot === 1 ? 'Replace browser save?' : `Replace browser save in Slot ${slot}?`,
        'This will replace the existing browser save with your current run.', 'Replace save',
        write, returnFocus, () => setSaveStatus(status, 'Browser save unchanged.'));
      return false;
    }
    return write();
  }

  // Save and Exit: store the run in the chosen slot, then return to the title.
  function finishSaveAndExit(mode, revision) {
    if (state.mode !== mode || saveLoadRevision !== revision) {
      // The player pressed Keep going while the save was in flight.
      setSaveStatus(el.pauseSaveStatus, 'Saved. You kept playing, so choose Save and Exit again to save what you have now.');
      return true;
    }
    returnToTitle();
    return true;
  }

  async function saveAndExit() {
    if (state.mode !== 'paused' || saveExitBusy) return false;
    let text;
    try {
      text = createSaveText();
      prepareSaveText(text); // never store a save we could not read back
    } catch (err) {
      setSaveStatus(el.pauseSaveStatus, `Could not save: ${err.message} Your run is still here.`, true);
      return false;
    }
    if (!account && !restoreStoredCloudSession()) {
      setSaveStatus(el.pauseSaveStatus, 'Sign in first. Save and Exit keeps your run on your account.', true);
      return false;
    }
    if (usesCloudSaves() && !cloudToken) restoreStoredCloudSession();
    const slot = Number(el.pauseSlot && el.pauseSlot.value) || defaultSaveSlot();
    const revision = saveLoadRevision, mode = state.mode;
    if (!usesCloudSaves()) {
      return saveToBrowser(slot, el.pauseSaveStatus, el.saveExit, () => finishSaveAndExit(mode, revision));
    }
    setSaveExitBusy(true);
    setSaveStatus(el.pauseSaveStatus, `Saving to Slot ${slot}…`);
    let stored = false;
    try {
      stored = await putInSlot(slot, text, el.pauseSaveStatus, el.saveExit);
    } finally {
      setSaveExitBusy(false);
    }
    if (!stored) return false;
    runSave = { slot, text };
    refreshSaveMenu();
    return finishSaveAndExit(mode, revision);
  }

  function pauseSaveHint() {
    if (usesCloudSaves()) return 'Save and Exit keeps this run on your account. Download a backup file anytime.';
    if (account) return 'Save and Exit keeps this run for your account on this device. Download a backup file anytime.';
    return 'Sign in, then Save and Exit keeps this run on your account. Download a backup file anytime.';
  }

  function setSaveExitBusy(busy) {
    saveExitBusy = !!busy;
    if (el.saveExit) el.saveExit.disabled = !!busy;
  }

  function returnToTitle() {
    cancelSaveConfirmation(false);
    saveLoadRevision++;
    runSave = null;
    state.mode = 'menu';
    clearForgeBench();
    state.openStation = null;
    keys.clear();
    clearTouchMove();
    stage.classList.remove('is-playing');
    el.pause.classList.add('is-hidden');
    el.over.classList.add('is-hidden');
    el.station.classList.add('is-hidden');
    el.inventoryMenu.classList.add('is-hidden');
    el.hud.classList.add('is-hidden');
    el.dock.classList.add('is-hidden');
    closeHomeOverlays();
    el.menu.classList.remove('is-hidden');
    refreshSaveMenu();
    if (el.play && el.play.focus) el.play.focus({ preventScroll: true });
  }

  function downloadSaveText(text) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mining-simulator-save.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 60000);
  }

  function downloadSaveFile() {
    try {
      const text = createSaveText();
      prepareSaveText(text);
      downloadSaveText(text);
      setSaveStatus(el.pauseSaveStatus, 'Save file download started. Keep it as a backup.');
      return true;
    } catch (err) {
      setSaveStatus(el.pauseSaveStatus, `Could not download the save. ${err.message}`, true);
      return false;
    }
  }

  function openSaveFilePicker() {
    pendingFileSelection = { mode: state.mode, revision: saveLoadRevision };
    el.saveFile.value = '';
    el.saveFile.click();
  }

  function chooseSaveFile() {
    if (state.mode === 'menu') { openSaveFilePicker(); return; }
    if (state.mode !== 'paused') return;
    const revision = saveLoadRevision;
    requestSaveConfirmation('Load a save file?',
      'Loading a file replaces your current unsaved progress.', 'Choose file',
      () => { if (state.mode === 'paused' && saveLoadRevision === revision) openSaveFilePicker(); },
      el.importSavePause, () => setSaveStatus(el.pauseSaveStatus, 'Load canceled. Your current run is unchanged.'));
  }

  async function importSaveFile() {
    const file = el.saveFile.files && el.saveFile.files[0];
    const selection = pendingFileSelection;
    pendingFileSelection = null;
    el.saveFile.value = '';
    if (!file) return;
    const startMode = state.mode;
    const startRevision = saveLoadRevision;
    const status = startMode === 'menu' ? el.menuSaveStatus : el.pauseSaveStatus;
    try {
      if (selection && (selection.mode !== startMode || selection.revision !== startRevision)) {
        throw new Error('The run changed while choosing a file; try loading it again.');
      }
      if (file.size > MAX_SAVE_SIZE) throw new Error('The save file is too large.');
      const text = await file.text();
      if (state.mode !== startMode || saveLoadRevision !== startRevision || !['menu', 'paused'].includes(startMode)) {
        throw new Error('The run changed while the file was being read; try loading it again.');
      }
      if (startMode === 'menu' && account) {
        prepareSaveText(text); // reject unreadable files before offering slots
        pendingImport = text;
        refreshSaveMenu();
        setSaveStatus(el.menuSaveStatus, 'Save file ready. Choose a slot for it below.');
        return;
      }
      loadSaveText(text);
      setSaveStatus(el.pauseSaveStatus, 'Save file loaded. Choose Save and Exit to keep it on your account.');
    } catch (err) {
      if (state.mode === 'playing') showToast('Save not loaded. Pause and try again.');
      else setSaveStatus(status, `Could not load the save file. ${err.message}`, true);
    }
  }

  // Wire the station menu. Null-guarded on purpose: a missing element should
  // never be able to stop the whole game from booting.
  const bind = (node, event, handler) => {
    if (node && node.addEventListener) node.addEventListener(event, handler);
  };
  bind(el.slotFuel, 'click', (e) => { (e.shiftKey ? emptySlot : loadSlot)('coal'); });
  bind(el.slotInput, 'click', (e) => { (e.shiftKey ? emptySlot : loadSlot)(melter.selectedOre); });
  bind(el.oreCopper, 'click', () => selectMelterOre('copper'));
  bind(el.oreIron, 'click', () => selectMelterOre('iron'));
  bind(el.oreSilver, 'click', () => selectMelterOre('silver'));
  bind(el.oreTitanium, 'click', () => selectMelterOre('titanium'));
  bind(el.oreBauxite, 'click', () => selectMelterOre('bauxite'));
  for (const kind of Object.keys(COINS)) {
    bind(coinUi[kind].press, 'click', () => pressCoin(kind));
    bind(coinUi[kind].trade, 'click', () => tradeCoin(kind));
  }
  bind(el.meltBtn, 'click', melt);
  bind(el.bagPage, 'click', switchBagPage);
  bind(el.inventoryOpen, 'click', openInventory);
  bind(el.inventoryClose, 'click', closeInventory);
  bind(el.inventoryEquip, 'click', () => equipInventoryTool(selectedInventory));
  bind(el.inventoryDiscard, 'click', discardSelectedItem);
  bind(el.inventoryCancelDiscard, 'click', () => { discardArmed = false; syncBag(); });
  bind(el.equipPickaxe, 'click', () => useEquipmentSlot('pickaxe'));
  bind(el.equipSword, 'click', () => useEquipmentSlot('sword'));
  bind(el.upgradeMercury, 'click', upgradeMercurySword);
  bind(el.forgeGo, 'click', startForgeJob);
  bind(el.cosmeticHead, 'change', () => equipCosmetic('head', el.cosmeticHead.value || null));
  bind(el.cosmeticFace, 'change', () => equipCosmetic('face', el.cosmeticFace.value || null));
  bind(el.cosmeticOutfit, 'change', () => equipCosmetic('outfit', el.cosmeticOutfit.value || null));
  bind(el.forgeCanvas, 'pointerdown', (e) => {
    const job = forgeBench.job;
    if (!job) return;
    if (e && e.target && e.target.setPointerCapture && e.pointerId !== undefined) e.target.setPointerCapture(e.pointerId);
    const [x, y] = forgeCanvasPoint(e);
    if (job.family === 'stone') { forgeBench.drawing = true; forgeBench.lastCarve = null; forgeCarveTo(x, y); }
    else forgePourStart();
  });
  bind(el.forgeCanvas, 'pointermove', (e) => {
    if (!forgeBench.drawing || !forgeBench.job) return;
    const [x, y] = forgeCanvasPoint(e);
    forgeCarveTo(x, y);
  });
  // Only letting go ends a pour or a carve. Leaving the canvas does not.
  for (const type of ['pointerup', 'pointercancel']) {
    bind(el.forgeCanvas, type, () => { forgeBench.drawing = false; forgePourRelease(); });
  }
  bind(el.tradeAxolotl, 'click', sellAxolotl);
  bind(el.elevatorActivate, 'click', activateElevator);
  bind(el.voidPower, 'click', activateVoidPower);
  bind(el.depositAll, 'click', depositEverything);
  bind(el.withdrawAll, 'click', withdrawEverything);
  if (document.querySelectorAll) {
    for (const btn of document.querySelectorAll('[data-close-station]')) {
      bind(btn, 'click', closeStation);
    }
  }

  el.play.addEventListener('click', startGame);
  bind(el.howtoOpen, 'click', openHowto);
  bind(el.howtoClose, 'click', closeHowto);
  bind(el.accountOpen, 'click', openAccountPanel);
  bind(el.accountCancel, 'click', closeAccountPanel);
  bind(el.accountForm, 'submit', submitAccountForm);
  bind(el.accountTabSignin, 'click', () => { accountMode = 'signin'; applyAccountMode(); });
  bind(el.accountTabCreate, 'click', () => { accountMode = 'create'; applyAccountMode(); });
  bind(el.profileDone, 'click', closeProfile);
  bind(el.profileSignout, 'click', signOutAccount);
  bind(el.profileDlcAdd, 'click', () => { if (el.profileDlcFile) el.profileDlcFile.click(); });
  bind(el.profileDlcFile, 'change', handleDlcFile);
  bind(el.profileDelete, 'click', showDeleteAccount);
  bind(el.profileDeleteConfirm, 'click', confirmDeleteAccount);
  bind(el.profileDeleteCancel, 'click', cancelDeleteAccount);
  bind(el.profileSaveName, 'click', saveProfileName);
  bind(el.profileUsername, 'keydown', (e) => {
    if (e.code === 'Enter') { e.preventDefault(); saveProfileName(); }
  });
  el.continueSave.addEventListener('click', () => continueSave());
  el.importSaveMenu.addEventListener('click', chooseSaveFile);
  el.importSavePause.addEventListener('click', chooseSaveFile);
  el.saveFile.addEventListener('change', importSaveFile);
  el.saveExit.addEventListener('click', saveAndExit);
  el.exportSave.addEventListener('click', downloadSaveFile);
  el.saveConfirmCancel.addEventListener('click', () => cancelSaveConfirmation());
  el.saveConfirmAccept.addEventListener('click', acceptSaveConfirmation);
  el.pauseBtn.addEventListener('click', () => pauseGame(true));
  el.again.addEventListener('click', respawnAtBase);
  el.resume.addEventListener('click', resumeGame);
  el.mute.addEventListener('click', toggleMute);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseGame();
  });

  window.addEventListener('resize', resize);

  /* ------------------------------------------------------------------ loop */

  let last = 0;

  function frame(now) {
    if (!last) last = now;
    let dt = Math.min((now - last) / 1000, 0.05);
    // Never let a bad timestamp poison the simulation.
    if (!isFinite(dt) || dt < 0) dt = 0;
    last = now;

    if (state.mode === 'playing') update(dt);
    if (level) draw();
    requestAnimationFrame(frame);
  }

  /* ----------------------------------------------------------------- boot */

  function boot() {
    resize();
    primeHomeArtwork();
    restoreAccountSession();
    refreshAccountUI();
    refreshAccountCopy();
    buildBag();
    buildInventory();
    buildStorage();
    buildToolbelt();
    buildElevatorUI();
    buildGemUI();
    levels.home = buildHome();
    level = levels.home;
    player.x = level.spawn.x;
    player.y = level.spawn.y;
    camera.x = player.x;
    camera.y = player.y;
    showAreaName(level);
    syncVitals(); syncWardenUI(); syncVoidUI();
    refreshTierBadges();
    refreshStation();
    refreshSaveMenu();
    requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------- dev hook */

  window.MiningSim = {
    state,
    player,
    camera,
    inventory,
    storage,
    slimes,
    moles,
    spiders,
    scorpions,
    scorpions,
    golems,
    ghosts,
    graveDiggers,
    infectedSkeletons,
    get warden() { return warden; },
    melterBursts,
    get prospectors() { return level.prospectors; },
    get dynamites() { return level.dynamites; },
    get boneProjectiles() { return level.boneProjectiles; },
    get pickups() { return level.pickups; },
    BALANCE,
    TILES,
    ITEMS,
    FLOOR, WALL, STONE, COAL, COPPER, IRON, GOLD, SILVER, STALAGMITE, BAUXITE,
    WET, COBALT, QUARTZ, IRIDIUM, TITANIUM, MERCURY, RUBY, SAPPHIRE, DARKSTONE, BLACK_AMETHYST,
    AMETHYST, MOSSY_STONE, DIAMOND, BASALT, OBSIDIAN, BONE, NICKEL, MAGMA, STAIRS_DOWN, STAIRS_UP,
    VULCANITE, VAULT_DOOR, MAGMA_ROCK, KEY_ROCK,
    MAGMA_ATTACKS, MAGMA_TUNING, MAGMA_HP, updateMagmaWarden, damageMagmaWarden, useMagmaPedestal,
    magmaWardenActive, spawnBossKey, buildStage20, updateVaultDoor, updateTransition, clearMagmaFx, useTool, inflictEnemyPoison,
    drawWardenPedestal, startMagmaAttack, drawMagmaFx, followPlayer,
    get magmaFx() { return magmaFx; },
    activateScorchingEvolution, endScorchingEvolution, addTransformCharge, igniteEnemy, rollIgnite, updateIgnitions,
    magmaFistSwing, magmaFistDamage, damageSerpent, transformActive, updateScorchingEvolution,
    magmaDash, updateBeastDash, dealDamage, fistStrike, drawMagmaBeastBody, FIST_ATTACKS,
    drawPlayer, isSolidInLevel,
    addDlcFile, setDlcActive, useMinecart, dlcActive, dlcEntered, dlcAvailable, ownsDlc, ownedDlcs, DLC_CATALOG,
    get beastDash() { return beastDash; },
    isFireEnemy, syncTransformUI, drawBeastAura,
    get transformSword() { return transformSword; },
    get magmaWarden() { return magmaWarden; },
    set magmaWarden(v) { magmaWarden = v; },
    get magmaFx() { return magmaFx; },
    get level() { return level; },
    levels,
    getTile,
    setTile,
    isSolid,
    swing,
    selectTool,
    addItem,
    enterLevel,
    melter,
    traderUnlocked,
    openStation,
    closeStation,
    useElevator,
    activateElevator,
    travelByElevator,
    useWardenPedestal,
    useGolemShrine,
    activateVoidPower,
    melt,
    pressCoin,
    tradeCoin,
    sellAxolotl,
    polishGem,
    sellPolishedGem,
    craftTool,
    placeForgeItem, takeForgeItem, selectForgeTool, startForgeJob, forgeCarveAt,
    unlockAchievement, countStageKill, countPickaxeBreak, equipCosmetic, syncAchievementAccount, persistAchievements,
    achievementsForCraft, ACHIEVEMENTS, COSMETICS, die, useTool, makeGhost, drawPlayer, startGame,
    get achProgress() { return achProgress; }, get achRunState() { return achRun; },
    setDeathCause(cause) { achDeathCause = cause; },
    forgeStep, forgePourStart, forgePourRelease, forgeBench, forgeSamplePoints,
    upgradeMercurySword,
    equipment, TOOL_MATERIALS, makeTool, maxToolUses,
    openInventory, closeInventory, switchBagPage, moveInventoryItem, selectInventorySlot, equipInventoryTool, unequipTool, discardSelectedItem,
    createAccount, signIn, signOutAccount, deleteAccount, renameAccount, hashPassword,
    openAccountPanel, openProfile, closeAccountPanel, closeProfile,
    openHowto, closeHowto, cloudEnabled,
    cloudSignUp, cloudSignIn, cloudRename, cloudDelete,
    ACCOUNT_ITERATIONS,
    get account() { return account; },
    selectMelterOre,
    loadSlot,
    emptySlot,
    depositToStorage,
    withdrawFromStorage,
    halveResources,
    countItem,
    inventorySpace,
    removeItem,
    tierDamage,
    pickaxeHits,
    respawnAtBase,
    get melterState() { return melter; },
    spawnSlimeAwayFromPlayer,
    spawnMoleAwayFromPlayer,
    spawnSpiderAwayFromPlayer,
    spawnScorpionAwayFromPlayer,
    updateScorpions,
    damageScorpion,
    spawnGolemAwayFromPlayer,
    spawnGhostAwayFromPlayer,
    spawnGraveDiggerAwayFromPlayer,
    spawnInfectedSkeletonAwayFromPlayer,
    spawnProspectorAwayFromPlayer,
    throwDynamite,
    updateDynamites,
    updateGolems,
    refreshMeltingSandsOres,
    buildStage18,
    buildStage19,
    updateVaultDoor,
    updateSerpents,
    makeSerpent,
    updateFireZones,
    updateProspectors,
    bombableGolem,
    buildStage1,
    buildStage2,
    buildStage3,
    buildStage4,
    buildStage5,
    buildStage6,
    buildStage7,
    buildStage8,
    buildStage9,
    buildStage10,
    buildStage11,
    buildStage12,
    buildStage13,
    buildStage14,
    buildStage15,
    buildStage16,
    buildStage17,
    hitTile,
    updateMagmaWade,
    playerTile,
    buildSpecialCave,
    makeSlime,
    makeMole,
    makeSpider,
    makeScorpion,
    makeGolem,
    makeGhost,
    makeGraveDigger,
    makeInfectedSkeleton,
    makeProspector,
    pointer,
    pickaxeTarget,
    saveKey: SAVE_KEY,
    createSaveText,
    loadSaveText,
    slotSummary,
    putInSlot,
    deleteSlot,
    saveToBrowser,
    loadBrowserSave: () => loadBrowserSlot(1),
    loadBrowserSlot,
    renderSaveSlots,
    saveAndExit,
    continueSave,
    start: startGame,
  };

  boot();
})();
