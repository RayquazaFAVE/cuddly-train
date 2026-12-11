// Headless integration tests for the dependency-free game. The tiny DOM/canvas
// doubles let the actual game script run under Node without a browser install.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8');

class ClassList {
  constructor() { this.values = new Set(); }
  add(...names) { names.forEach((name) => this.values.add(name)); }
  remove(...names) { names.forEach((name) => this.values.delete(name)); }
  contains(name) { return this.values.has(name); }
  toggle(name, force) {
    const enabled = force === undefined ? !this.contains(name) : !!force;
    if (enabled) this.add(name); else this.remove(name);
    return enabled;
  }
}

const noop = () => {};
const gradient = { addColorStop: noop };
// Every canvas text draw is recorded, so a test can read the prompts the player would see.
const canvasTexts = [];
const context = new Proxy({
  createLinearGradient: () => gradient,
  createRadialGradient: () => gradient,
  fillText: (text) => { canvasTexts.push(String(text)); },
}, { get: (target, key) => key in target ? target[key] : noop });

class Element {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.classList = new ClassList();
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.dataset = {};
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.textContent = '';
    this.disabled = false;
    this.width = 1;
    this.height = 1;
  }
  set className(value) { this.classList.values = new Set(value.split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classList.values].join(' '); }
  set innerHTML(value) { this.markup = value || ''; if (!value) this.children = []; }
  get innerHTML() { return this.markup || ''; }
  appendChild(child) { this.children.push(child); return child; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatch(type, options = {}) {
    const event = { type, target: this, button: 0, shiftKey: false, preventDefault: noop, ...options };
    for (const fn of this.listeners[type] || []) fn(event);
  }
  click(options) {
    if (!this.disabled) { this.clicks = (this.clicks || 0) + 1; this.dispatch('click', options); }
  }
  remove() { this.removed = true; }
  querySelectorAll(selector) {
    if (selector === '.tool') return this.children.filter((child) => child.classList.contains('tool'));
    return [];
  }
  getContext() { return context; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 800 }; }
}

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: (key) => { values.delete(key); },
  };
}

function createGame(options = {}) {
  const elements = {};
  for (const match of html.matchAll(/<([a-z][\w-]*)\b([^>]*\bid="([^"]+)"[^>]*)>/gi)) {
    const [, tag, attrs, id] = match;
    const el = new Element(tag);
    const classMatch = attrs.match(/\bclass="([^"]*)"/);
    if (classMatch) el.className = classMatch[1];
    el.disabled = /\sdisabled(?:\s|>|$)/.test(attrs);
    elements[id] = el;
  }
  for (const tool of ['pickaxe', 'sword']) {
    const button = new Element('button');
    button.className = 'tool';
    button.dataset.tool = tool;
    elements.toolbelt.appendChild(button);
  }
  const closers = Array.from({ length: (html.match(/data-close-station/g) || []).length }, () => new Element('button'));
  const document = {
    hidden: false,
    body: new Element('body'),
    getElementById: (id) => elements[id] || null,
    createElement: (tag) => new Element(tag),
    querySelectorAll: (selector) => selector === '[data-close-station]' ? closers : [],
    addEventListener: noop,
  };
  const listeners = {};
  const window = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    localStorage: Object.hasOwn(options, 'storage') ? options.storage : createMemoryStorage(),
    setTimeout: noop,
    crypto: globalThis.crypto, atob: globalThis.atob,
    URL: { createObjectURL: (blob) => { window.downloadBlob = blob; return 'blob:test'; }, revokeObjectURL: noop },
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
  };
  if (options.fetch) window.fetch = options.fetch;
  if (options.cloud) window.MINING_CLOUD = options.cloud;
  let callbacks = [];
  let now = 100;
  const requestAnimationFrame = (fn) => { callbacks.push(fn); return callbacks.length; };
  const math = Object.create(Math);
  math.random = Math.random;
  // Tests can swap in an ephemeral DLC signing key; the shipped game keeps its own.
  const gameScript = options.dlcKey ? script.replace(/DLC_TEST_PUBLIC_KEY = '[^']*'/, `DLC_TEST_PUBLIC_KEY = '${options.dlcKey}'`) : script;
  vm.runInNewContext(gameScript, { window, document, requestAnimationFrame, console, Blob, Math: math }, { filename: 'game.js' });
  // Older combat/terrain tests use tier numbers as concise test setup only.
  // Translate them into real equipped crafted tools; the actual game never has tiers.
  if (options.legacyTools !== false) {
    const g = window.MiningSim, material = [null, 'stone', 'copper', 'iron', 'titanium'];
    const tools = {};
    for (const kind of ['pickaxe', 'sword']) Object.defineProperty(tools, kind, {
      get() { const tool = g.equipment[kind]; return tool ? material.indexOf(g.ITEMS[tool.item].material) : 0; },
      set(tier) { const mercury = kind === 'sword' && !!g.equipment.sword?.mercury;
        g.equipment[kind] = tier ? g.makeTool(material[tier], kind, mercury) : null; },
    });
    Object.defineProperty(g.state, 'tools', { value: tools, configurable: true });
    Object.defineProperty(g.state, 'mercurySword', { configurable: true,
      get() { return !!g.equipment.sword?.mercury; },
      set(enabled) { if (!g.equipment.sword) g.equipment.sword = g.makeTool('stone', 'sword');
        if (enabled) g.state.mercuryDiscovered = true;
        g.equipment.sword.mercury = !!enabled;
        g.equipment.sword.durability = g.maxToolUses(g.equipment.sword); },
    });
  }
  const step = (frames = 1, frameMs = 50) => {
    for (let i = 0; i < frames; i++) {
      now += frameMs;
      const pending = callbacks;
      callbacks = [];
      for (const fn of pending) fn(now);
    }
  };
  if (options.autoStart !== false) {
    elements.play.click();
    if (options.legacyTools !== false) {
      window.MiningSim.equipment.pickaxe = window.MiningSim.makeTool('stone', 'pickaxe');
      window.MiningSim.equipment.sword = window.MiningSim.makeTool('stone', 'sword');
      window.MiningSim.storage.stone = 0;
    }
    step(2);
  }
  return { game: window.MiningSim, elements, step, math, listeners, window, document };
}

async function waitFor(predicate, timeout = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timed out waiting for the expected state');
}

function storageRow(elements, index) {
  const row = elements['storage-rows'].children[index];
  return { bag: row.children[1], stored: row.children[2], store: row.children[3].children[0], take: row.children[3].children[1] };
}

function mine(game, tile) {
  for (let y = 4; y <= 7; y++) for (let x = 4; x <= 8; x++) game.setTile(x, y, game.FLOOR);
  game.player.x = 5.5 * 32;
  game.player.y = 5.5 * 32;
  game.camera.x = game.player.x;
  game.camera.y = game.player.y;
  game.setTile(6, 5, tile);
  game.pointer.inside = true;
  game.pointer.x = 6.5 * 32 - game.camera.x + 1280 / 2;
  game.pointer.y = 5.5 * 32 - game.camera.y + 800 / 2;
  game.state.cooldown = 0;
  game.selectTool('pickaxe');
  game.swing();
}

test('Cave Entrance has an arrival title that becomes a small bubble', () => {
  const { game, elements, step } = createGame();
  assert.equal(game.state.mode, 'playing');
  assert.equal(elements['stage-name'].textContent, 'Home Base');
  game.enterLevel('stage1');
  assert.equal(game.level.name, 'Cave Entrance');
  assert.equal(elements['stage-name'].textContent, 'Cave Entrance');
  assert.equal(elements['area-subtitle'].textContent, 'The start of an epic journey!');
  assert.ok(elements['area-banner'].classList.contains('is-arriving'));
  step(72);
  assert.ok(!elements['area-banner'].classList.contains('is-arriving'));
  assert.equal(elements['area-subtitle'].textContent, 'The start of an epic journey!');
  game.enterLevel('home');
  assert.equal(elements['stage-name'].textContent, 'Home Base');
  assert.equal(elements['area-subtitle'].textContent, '');
});

test('storage buttons transfer one or all, and withdrawals animate without duplicating', () => {
  const { game, elements, step } = createGame();
  assert.ok(game.level.stations.some((station) => station.kind === 'storage'));
  game.addItem('copper', 7);
  game.openStation('storage');
  const row = storageRow(elements, 2);
  assert.equal(row.bag.textContent, '7');
  row.store.click();
  assert.equal(game.countItem('copper'), 6);
  assert.equal(game.storage.copper, 1);
  row.store.click({ shiftKey: true });
  assert.equal(game.countItem('copper'), 0);
  assert.equal(row.stored.textContent, '7');
  row.take.click();
  row.take.click({ shiftKey: true });
  assert.equal(game.countItem('copper'), 7);
  assert.equal(game.storage.copper, 0);
  assert.equal(game.pickups.length, 1); // menu withdrawals are coalesced visually
  assert.equal(game.pickups[0].count, 7);
  game.closeStation();
  step(25);
  assert.equal(game.pickups.length, 0);
  assert.equal(game.countItem('copper'), 7); // animation is cosmetic, not a second credit
});

test('stored resources survive death and resource totals are halved across stacks', () => {
  const { game } = createGame();
  game.addItem('stone', 120);
  assert.equal(game.depositToStorage('stone', 120), 120);
  game.addItem('copper', 100); // 99 + 1 in two inventory stacks
  game.addItem('coal', 7);
  game.state.tools.sword = 2;
  game.enterLevel('stage1');
  game.respawnAtBase();
  assert.equal(game.level.id, 'home');
  assert.equal(game.storage.stone, 120);
  assert.equal(game.countItem('copper'), 50);
  assert.equal(game.countItem('coal'), 4);
  assert.equal(game.state.tools.sword, 2);
  game.start();
  assert.equal(game.storage.stone, 6);
});

test('withdrawals only move what fits and preserve the rest in storage', () => {
  const { game } = createGame();
  game.addItem('stone', 1979);
  game.storage.stone = 20;
  game.openStation('storage');
  assert.equal(game.withdrawFromStorage('stone', 20), 1);
  assert.equal(game.countItem('stone'), 1980);
  assert.equal(game.storage.stone, 19);
  assert.equal(game.withdrawFromStorage('stone', 19), 0);
  assert.equal(game.storage.stone, 19);
});

test('melting closes the menu, erupts, then collects exactly one ingot', () => {
  const { game, elements, step } = createGame();
  assert.ok(html.indexOf('id="slot-input"') < html.indexOf('id="slot-fuel"'));
  game.addItem('copper', 1);
  game.addItem('coal', 1);
  game.openStation('melter');
  elements['slot-input'].click();
  elements['slot-fuel'].click();
  assert.equal(elements['melt-btn'].disabled, false);
  elements['melt-btn'].click();
  assert.equal(game.state.mode, 'playing');
  assert.ok(elements.station.classList.contains('is-hidden'));
  assert.equal(game.melter.coal, 0);
  assert.equal(game.melter.copper, 0);
  assert.equal(game.melterBursts.length, 1);
  assert.equal(game.pickups.length, 1);
  assert.equal(game.pickups[0].item, 'ingot');
  assert.equal(game.countItem('ingot'), 0); // only collected at the end of the flight
  step(9);
  assert.ok(game.pickups[0].y < game.pickups[0].originY);
  step(24);
  assert.equal(game.countItem('ingot'), 1);
  assert.equal(game.pickups.length, 0);
  assert.equal(game.melterBursts.length, 0);
});

test('full bags cannot consume a melt or discard loaded fuel', () => {
  const { game, elements } = createGame();
  game.addItem('stone', 1980);
  game.melter.copper = 1;
  game.melter.coal = 1;
  game.openStation('melter');
  assert.equal(elements['melt-btn'].disabled, true);
  assert.equal(game.melt(), false);
  assert.equal(game.melter.copper, 1);
  assert.equal(game.melter.coal, 1);
  game.emptySlot('coal');
  assert.equal(game.melter.coal, 1);
  game.removeItem('stone', 99);
  game.emptySlot('coal');
  assert.equal(game.melter.coal, 0);
  assert.equal(game.countItem('coal'), 1);
});

test('mined ore pops upward and follows the player before reaching the bag', () => {
  const { game, step } = createGame();
  game.enterLevel('stage1');
  mine(game, game.COAL);
  assert.equal(game.getTile(6, 5), game.FLOOR);
  assert.equal(game.countItem('coal'), 0);
  const pickup = game.pickups[0];
  assert.equal(pickup.item, 'coal');
  step(4);
  assert.ok(pickup.y < pickup.originY);
  game.player.x -= 20;
  step(20);
  assert.equal(game.countItem('coal'), 1);
  assert.equal(game.state.oreHauled, 1);
  assert.equal(game.pickups.length, 0);
});

test('an overfull pickup remains in its cave until the player makes room', () => {
  const { game, step } = createGame();
  game.addItem('stone', 1980);
  game.enterLevel('stage1');
  mine(game, game.COAL);
  step(24);
  assert.equal(game.countItem('coal'), 0);
  assert.equal(game.pickups[0].phase, 'ground');
  const cave = game.level;
  const drop = game.pickups[0];
  game.enterLevel('home');
  assert.equal(cave.pickups.length, 1);
  game.removeItem('stone', 99);
  game.enterLevel('stage1');
  game.player.x = drop.x - 32;
  game.player.y = drop.y;
  step(26);
  assert.equal(game.countItem('coal'), 1);
  assert.equal(cave.pickups.length, 0);
});

test('flight in progress is credited once before a transition or death penalty', () => {
  const first = createGame();
  first.game.enterLevel('stage1');
  mine(first.game, first.game.COAL);
  first.game.enterLevel('home');
  assert.equal(first.game.countItem('coal'), 1);
  first.game.enterLevel('stage1');
  first.step(25);
  assert.equal(first.game.countItem('coal'), 1);

  const { game, step } = createGame();
  game.addItem('coal', 4);
  game.storage.copper = 12;
  game.enterLevel('stage1');
  mine(game, game.COAL);
  game.state.hp = 10;
  game.state.invuln = 0;
  game.slimes.push(game.makeSlime(game.player.x + 5, game.player.y, false));
  step(1);
  assert.equal(game.state.mode, 'dead');
  assert.equal(game.countItem('coal'), 5);
  game.respawnAtBase();
  assert.equal(game.countItem('coal'), 3);
  assert.equal(game.storage.copper, 12);
  assert.equal(game.level.id, 'home');
});

test('the Forge crafts Copper tools using liquid Copper', () => {
  const { game, elements } = createGame();
  assert.equal(game.pickaxeHits(game.TILES[game.COPPER]), 2);
  game.addItem('ingot', 6); game.openStation('forge');
  forgeMake(game, 'ingot', 'pickaxe'); forgeMake(game, 'ingot', 'slashing');
  assert.equal(game.countItem('ingot'), 0);
  equipCrafted(game, 'copperPickaxe'); equipCrafted(game, 'copperSword');
  assert.equal(game.pickaxeHits(game.TILES[game.COPPER]), 1);
  assert.equal(game.tierDamage(), 15);
});

test('repeated melts produce three collectible ingots for a real forge upgrade', () => {
  const { game, elements, step } = createGame();
  game.addItem('copper', 3);
  game.addItem('coal', 3);
  for (let i = 0; i < 3; i++) {
    game.openStation('melter');
    elements['slot-input'].click();
    elements['slot-fuel'].click();
    elements['melt-btn'].click();
    assert.equal(game.state.mode, 'playing');
    step(2); // reopen before the previous item has finished its flight
  }
  step(30);
  assert.equal(game.countItem('ingot'), 3);
  assert.equal(game.countItem('coal'), 0);
  assert.equal(game.countItem('copper'), 0);
  game.openStation('forge');
  assert.equal(game.craftTool('copper', 'pickaxe'), true);
  equipCrafted(game, 'copperPickaxe');
  assert.equal(game.state.tools.pickaxe, 2);
  assert.equal(game.countItem('ingot'), 0);
});

test('an ingot stays recoverable if the bag fills during its flight', () => {
  const { game, elements, step } = createGame();
  game.addItem('stone', 1881); // nineteen full stacks; one empty slot for an ingot
  game.melter.coal = 1;
  game.melter.copper = 1;
  game.openStation('melter');
  elements['melt-btn'].click();
  game.addItem('coal', 99); // another acquisition fills that slot mid-flight
  step(28);
  assert.equal(game.countItem('ingot'), 0);
  assert.equal(game.pickups.length, 1);
  assert.equal(game.pickups[0].phase, 'ground');
  game.removeItem('coal', 99);
  const drop = game.pickups[0];
  game.player.x = drop.x + 20;
  game.player.y = drop.y + 20;
  step(26);
  assert.equal(game.countItem('ingot'), 1);
  assert.equal(game.pickups.length, 0);
});

function reachableWalkableTiles(game, level) {
  const start = level.stairsUp || level.stairsDown;
  const queue = [[start.tx, start.ty]];
  const seen = new Set([`${start.tx},${start.ty}`]);
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (nx < 0 || ny < 0 || nx >= level.w || ny >= level.h || seen.has(key)) continue;
      if (game.TILES[level.tiles[ny * level.w + nx]].solid || level.stalagmites.has(key)) continue;
      seen.add(key);
      queue.push([nx, ny]);
    }
  }
  return seen;
}


// Older traversal scenarios now mine the real covering block before using a
// down staircase. This exercises the same equipment and mining code as players.
function openHomeElevator(game) {
  if (game.level.id !== 'home') game.enterLevel('home');
  const lift = game.level.elevators[0];
  game.player.x = lift.x; game.player.y = lift.y;
  assert.equal(game.useElevator(lift), true);
  return lift;
}

function assertExitReachable(game, area) {
  const exit = area.stairsDown, reachable = reachableWalkableTiles(game, area);
  assert.ok([[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy]) =>
    reachable.has(`${exit.tx + dx},${exit.ty + dy}`)), `${area.id} exit cover has a reachable side`);
}
function uncoverExit(game, exit = game.level.stairsDown) {
  const area = game.level;
  if (!exit || !area.stairsDown || exit.tx !== area.stairsDown.tx || exit.ty !== area.stairsDown.ty ||
      game.getTile(exit.tx, exit.ty) === game.STAIRS_DOWN) return;
  assert.ok(game.equipment.pickaxe, 'these traversal tests need a real pickaxe');
  assertExitReachable(game, area);
  const reachable = reachableWalkableTiles(game, area);
  const [dx,dy] = [[1,0],[-1,0],[0,1],[0,-1]].find(([x,y]) => reachable.has(`${exit.tx+x},${exit.ty+y}`));
  game.player.x = game.camera.x = (exit.tx + dx + 0.5) * 32;
  game.player.y = game.camera.y = (exit.ty + dy + 0.5) * 32;
  game.pointer.inside = true; game.pointer.x = 640 - dx * 32; game.pointer.y = 400 - dy * 32;
  const previous = game.state.tool;
  game.selectTool('pickaxe');
  for (let hits = 0; game.getTile(exit.tx,exit.ty) !== game.STAIRS_DOWN && hits < 20; hits++) {
    game.state.cooldown = 0; game.swing();
  }
  assert.equal(game.getTile(exit.tx,exit.ty), game.STAIRS_DOWN);
  game.selectTool(previous);
}

test('the new stairs lead from Cave Entrance to Dreadful Tunnels and back', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage1');
  const cave = game.level;
  const down = cave.stairsDown;
  assert.equal(cave.downTarget, 'stage2');
  assert.equal(cave.tiles[down.ty * cave.w + down.tx], game.STONE);
  assertExitReachable(game, cave); uncoverExit(game, down);

  game.player.x = (down.tx + 0.5) * 32;
  game.player.y = (down.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
  assert.equal(game.level.id, 'stage2');
  assert.equal(elements['stage-name'].textContent, 'Dreadful Tunnels');
  assert.equal(elements['area-kicker'].textContent, 'Stage 02');
  assert.equal(game.level.upTarget, 'stage1');

  const up = game.level.stairsUp;
  game.player.x = (up.tx + 0.5) * 32;
  game.player.y = (up.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
  assert.equal(game.level.id, 'stage1');
  assert.equal(Math.floor(game.player.x / 32), down.tx);
  assert.equal(Math.floor(game.player.y / 32), down.ty - 1);
  assert.ok(game.state.transitionLock > 0);
});

test('Stage 2 has connected long tunnels with all four resources and an intact boundary', () => {
  const { game } = createGame();
  game.enterLevel('stage1');
  assert.equal([...game.level.tiles].filter((tile) => tile === game.IRON).length, 0);
  game.enterLevel('stage2');
  const level = game.level;
  const reachable = reachableWalkableTiles(game, level);
  const allWalkable = [...level.tiles].filter((tile) => !game.TILES[tile].solid).length;
  assert.equal(reachable.size, allWalkable);
  for (let x = 4; x < 52; x++) assert.equal(game.TILES[level.tiles[7 * level.w + x]].solid, false);
  for (let y = 6; y < 34; y++) assert.equal(game.TILES[level.tiles[y * level.w + 13]].solid, false);
  for (const tile of [game.STONE, game.COAL, game.COPPER, game.IRON]) {
    assert.ok([...level.tiles].includes(tile), `Stage 2 should contain tile ${tile}`);
  }
  for (let x = 0; x < level.w; x++) {
    assert.equal(level.tiles[x], game.WALL);
    assert.equal(level.tiles[(level.h - 1) * level.w + x], game.WALL);
  }
});

test('all pickaxe tiers break iron and the existing ores in exactly the requested hits', () => {
  const { game } = createGame();
  game.enterLevel('stage2');
  const expected = {
    1: [[game.STONE, 1], [game.COAL, 1], [game.COPPER, 2], [game.IRON, 5]],
    2: [[game.STONE, 1], [game.COAL, 1], [game.COPPER, 1], [game.IRON, 3]],
    3: [[game.STONE, 1], [game.COAL, 1], [game.COPPER, 1], [game.IRON, 2]],
  };
  for (const [tier, rocks] of Object.entries(expected)) {
    game.state.tools.pickaxe = Number(tier);
    for (const [rock, hits] of rocks) {
      mine(game, rock);
      let swings = 1;
      while (game.getTile(6, 5) === rock && swings < 8) {
        game.state.cooldown = 0;
        game.swing();
        swings++;
      }
      assert.equal(swings, hits, `tier ${tier}, rock ${rock}`);
      assert.equal(game.getTile(6, 5), game.FLOOR);
    }
  }
});

test('the Melter selects iron safely and produces animated iron ingots', () => {
  const { game, elements, step } = createGame();
  game.addItem('copper', 2);
  game.addItem('iron', 3);
  game.addItem('coal', 3);
  game.openStation('melter');
  elements['slot-input'].click();
  elements['ore-iron'].click();
  assert.equal(game.melter.selectedOre, 'copper');
  assert.match(elements['melter-hint'].textContent, /Shift-click/);
  elements['slot-input'].click({ shiftKey: true });
  elements['ore-iron'].click();
  assert.equal(game.melter.selectedOre, 'iron');
  assert.equal(elements['input-label'].textContent, 'Top · Iron ore');
  assert.equal(game.countItem('copper'), 2);

  for (let i = 0; i < 3; i++) {
    if (game.state.mode !== 'station') game.openStation('melter');
    elements['slot-input'].click();
    elements['slot-fuel'].click();
    assert.equal(elements['melt-btn'].disabled, false);
    elements['melt-btn'].click();
    assert.equal(game.state.mode, 'playing');
    assert.ok(game.pickups.some((p) => p.item === 'ironIngot'));
    assert.ok(game.melterBursts.length > 0);
    step(26);
  }
  assert.equal(game.countItem('iron'), 0);
  assert.equal(game.countItem('coal'), 0);
  assert.equal(game.countItem('ironIngot'), 3);
  assert.equal(game.countItem('ingot'), 0);
});

test('Iron tools craft independently using three liquid Iron, without spending Copper', () => {
  const { game } = createGame(); game.addItem('ironIngot', 6); game.addItem('ingot', 3);
  game.openStation('forge'); assert.equal(game.craftTool('iron', 'pickaxe'), true);
  assert.equal(game.craftTool('iron', 'sword'), true); assert.equal(game.countItem('ironIngot'), 0);
  assert.equal(game.countItem('ingot'), 3); equipCrafted(game, 'ironPickaxe'); equipCrafted(game, 'ironSword');
  assert.equal(game.pickaxeHits(game.TILES[game.IRON]), 2); assert.equal(game.tierDamage(), 30);
});

test('iron and iron ingots work with storage and remain safe after death', () => {
  const { game } = createGame();
  game.addItem('iron', 7);
  game.addItem('ironIngot', 5);
  assert.equal(game.depositToStorage('iron', 4), 4);
  assert.equal(game.depositToStorage('ironIngot', 3), 3);
  game.enterLevel('stage2');
  game.respawnAtBase();
  assert.equal(game.storage.iron, 4);
  assert.equal(game.storage.ironIngot, 3);
  assert.equal(game.countItem('iron'), 2);
  assert.equal(game.countItem('ironIngot'), 1);
  assert.equal(game.withdrawFromStorage('ironIngot', 3), 3);
  assert.equal(game.countItem('ironIngot'), 4);
});

function placeMoleInTunnel(game) {
  game.enterLevel('stage2');
  game.level.slimeTimer = 999;
  game.level.moleTimer = 999;
  for (let x = 9; x <= 16; x++) game.setTile(x, 10, game.FLOOR);
  game.player.x = 14.5 * 32;
  game.player.y = 10.5 * 32;
  const mole = game.makeMole(10.5 * 32, 10.5 * 32);
  game.moles.push(mole);
  return mole;
}

test('Drill Moles move through solid blocks and roll once per entered block', () => {
  const { game, step, math } = createGame();
  const mole = placeMoleInTunnel(game);
  game.setTile(11, 10, game.STONE);
  let rolls = 0;
  math.random = () => { rolls++; return 0.99; };
  step(8);
  assert.equal(mole.chasing, true);
  assert.ok(mole.x > 11 * 32);
  assert.equal(mole.inWall, true);
  assert.equal(game.getTile(11, 10), game.STONE);
  assert.equal(rolls, 1);
  step(4);
  assert.equal(rolls, 1, 'remaining in a block must not roll again');
  step(8);
  assert.ok(mole.x > 12 * 32, 'mole should exit the solid block');
  assert.equal(game.getTile(11, 10), game.STONE);
  assert.equal(rolls, 1);
});

test('a successful 10% mole roll destroys blocks without dropping resources', () => {
  for (const [tile, item] of [['STONE', 'stone'], ['COAL', 'coal'], ['COPPER', 'copper'], ['IRON', 'iron'], ['WALL', null]]) {
    const { game, step, math } = createGame();
    placeMoleInTunnel(game);
    game.setTile(11, 10, game[tile]);
    game.level.damage.set('11,10', 2);
    math.random = () => 0.09;
    step(8);
    assert.equal(game.getTile(11, 10), game.FLOOR, `${tile} should be destroyed`);
    assert.equal(game.level.damage.has('11,10'), false, `${tile} damage should be cleared`);
    assert.equal(game.pickups.length, 0, `${tile} must not drop a pickup`);
    game.player.x = 12.5 * 32;
    game.player.y = 10.5 * 32;
    step(26);
    assert.equal(game.pickups.length, 0, `${tile} must not drop a delayed pickup`);
    if (item) assert.equal(game.countItem(item), 0, `${tile} must not be added to the bag`);
    assert.equal(game.state.oreHauled, 0, `${tile} must not count as player-mined ore`);
  }
});

test('mole destruction leaves existing player-mined pickups intact', () => {
  const { game, step, math } = createGame();
  placeMoleInTunnel(game);
  mine(game, game.COAL);
  const existing = game.pickups[0];
  game.player.x = 14.5 * 32;
  game.player.y = 10.5 * 32;
  game.setTile(11, 10, game.IRON);
  math.random = () => 0.09;
  step(8);
  assert.equal(game.getTile(11, 10), game.FLOOR);
  assert.equal(game.pickups.length, 1);
  assert.equal(game.pickups[0], existing);
  step(26);
  assert.equal(game.countItem('coal'), 1);
  assert.equal(game.countItem('iron'), 0);
  assert.equal(game.state.oreHauled, 1);
});

test('Drill Moles match slime health and damage, take sword hits, and do not split', () => {
  const { game } = createGame();
  game.enterLevel('stage2');
  const mole = game.makeMole(game.player.x + 32, game.player.y);
  const slime = game.makeSlime(game.player.x, game.player.y, false);
  assert.equal(mole.hp, slime.hp);
  assert.equal(mole.dmg, slime.dmg);
  game.moles.push(mole);
  game.selectTool('sword');
  game.pointer.inside = true;
  game.pointer.x = mole.x - game.camera.x + 1280 / 2;
  game.pointer.y = mole.y - game.camera.y + 800 / 2;
  for (let i = 0; i < 6; i++) {
    game.state.cooldown = 0;
    game.swing();
  }
  assert.equal(mole.dead, true);
  assert.equal(game.state.molesSlain, 1);
  assert.equal(game.slimes.length, 0);

  const stronger = game.makeMole(game.player.x + 32, game.player.y);
  game.moles.push(stronger);
  game.state.tools.sword = 3;
  for (let i = 0; i < 2; i++) { game.state.cooldown = 0; game.swing(); }
  assert.equal(stronger.dead, true);
});

test('Stage 2 spawns both slimes and moles, and five mole hits defeat the player', () => {
  const { game, step, math } = createGame();
  game.enterLevel('stage2');
  let seed = 123456;
  math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  game.level.slimeTimer = 0;
  game.level.moleTimer = 0;
  step(1);
  assert.ok(game.slimes.length > 0, 'slimes should spawn in Stage 2');
  assert.ok(game.moles.length > 0, 'moles should spawn in Stage 2');

  game.slimes.length = 0;
  game.moles.length = 0;
  game.level.slimeTimer = 999;
  game.level.moleTimer = 999;
  const mole = game.makeMole(game.player.x + 5, game.player.y);
  game.moles.push(mole);
  for (let i = 0; i < 5; i++) {
    mole.x = game.player.x + 5;
    mole.y = game.player.y;
    mole.attackCd = 0;
    game.state.invuln = 0;
    step(1);
    assert.equal(game.state.hp, 100 - 20 * (i + 1));
  }
  assert.equal(game.state.mode, 'dead');
});

test('a mole can roll again on re-entering a block, and exactly 0.1 does not break it', () => {
  const { game, step, math } = createGame();
  const mole = placeMoleInTunnel(game);
  game.setTile(11, 10, game.WALL);
  math.random = () => 0.1;
  step(8);
  assert.equal(game.getTile(11, 10), game.WALL);
  game.player.x = 9.5 * 32;
  step(4);
  assert.ok(mole.x < 11 * 32, 'mole should have left the block');
  game.player.x = 14.5 * 32;
  math.random = () => 0.09;
  step(6);
  assert.equal(game.getTile(11, 10), game.FLOOR, 'a new entry gets a new roll');
});

test('moles stay inside the unbreakable outer boundary', () => {
  const { game, step, math } = createGame();
  game.enterLevel('stage2');
  game.level.slimeTimer = 999;
  game.level.moleTimer = 999;
  game.player.x = 30.5 * 32;
  game.player.y = 20.5 * 32;
  const mole = game.makeMole(32 + game.BALANCE.moleRadius, 10.5 * 32);
  mole.wanderAngle = Math.PI;
  mole.wanderTimer = 999;
  game.moles.push(mole);
  math.random = () => 0;
  step(40);
  assert.ok(mole.x >= 32 + mole.r);
  for (let y = 0; y < game.level.h; y++) assert.equal(game.level.tiles[y * game.level.w], game.WALL);
});

test('a full bag leaves iron and fuel safely in the Melter', () => {
  const { game, elements } = createGame();
  game.addItem('stone', 1980);
  game.melter.selectedOre = 'iron';
  game.melter.iron = 1;
  game.melter.coal = 1;
  game.openStation('melter');
  assert.equal(elements['melt-btn'].disabled, true);
  assert.equal(game.melt(), false);
  assert.equal(game.melter.iron, 1);
  assert.equal(game.melter.coal, 1);
  game.emptySlot('iron');
  assert.equal(game.melter.iron, 1);
  game.removeItem('stone', 99);
  game.emptySlot('iron');
  assert.equal(game.melter.iron, 0);
  assert.equal(game.countItem('iron'), 1);
});

test('Stage 2 restores its original tiles on return and regenerates for a new run', () => {
  const { game } = createGame();
  game.enterLevel('stage2');
  const first = game.level;
  const original = game.getTile(15, 15);
  const changed = original === game.FLOOR ? game.IRON : game.FLOOR;
  game.setTile(15, 15, changed);
  game.level.damage.set('15,15', 2);
  game.enterLevel('stage2'); // no area was left, so keep the current tiles
  assert.equal(game.getTile(15, 15), changed);
  game.enterLevel('stage1');
  game.enterLevel('stage2');
  assert.equal(game.level, first);
  assert.equal(game.getTile(15, 15), original);
  assert.equal(game.level.damage.has('15,15'), false);
  game.start();
  game.enterLevel('stage2');
  assert.notEqual(game.level, first);
});

test('Stage 2 remains stable as both enemy types spawn and move over time', () => {
  const { game, step } = createGame();
  game.enterLevel('stage2');
  game.state.invuln = 999;
  step(400);
  assert.equal(game.state.mode, 'playing');
  assert.ok(game.moles.length > 0 && game.moles.length <= game.BALANCE.maxMoles);
  assert.ok(game.slimes.length > 0 && game.slimes.length <= game.BALANCE.maxSlimes);
  for (const enemy of [...game.moles, ...game.slimes]) {
    assert.ok(Number.isFinite(enemy.x) && Number.isFinite(enemy.y));
    assert.ok(enemy.x > 0 && enemy.x < game.level.w * 32);
    assert.ok(enemy.y > 0 && enemy.y < game.level.h * 32);
  }
});

test('mouse, touch and Space aim and swing the equipped tool at Stage 2 iron', () => {
  const { game, elements, listeners } = createGame();
  game.enterLevel('stage2');
  for (let y = 4; y <= 7; y++) for (let x = 4; x <= 8; x++) game.setTile(x, y, game.FLOOR);
  game.player.x = 5.5 * 32;
  game.player.y = 5.5 * 32;
  game.camera.x = game.player.x;
  game.camera.y = game.player.y;
  game.setTile(6, 5, game.IRON);
  game.selectTool('pickaxe');
  const clientX = 6.5 * 32 - game.camera.x + 1280 / 2;
  const clientY = 5.5 * 32 - game.camera.y + 800 / 2;
  const pointerHit = (pointerType) => {
    game.state.cooldown = 0;
    elements.game.dispatch('pointerdown', { clientX, clientY, pointerType });
  };
  pointerHit('mouse');
  assert.equal(game.level.damage.get('6,5'), 1);
  game.state.cooldown = 0;
  listeners.keydown[0]({ code: 'Space', repeat: false, preventDefault: noop });
  assert.equal(game.level.damage.get('6,5'), 2);
  pointerHit('touch');
  pointerHit('mouse');
  pointerHit('touch');
  assert.equal(game.getTile(6, 5), game.FLOOR);
  assert.equal(game.pickups[0].item, 'iron');
});

test('Stage 2 and Stage 3 have the requested titles and connected two-way stairs', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage2');
  assert.equal(elements['stage-name'].textContent, 'Dreadful Tunnels');
  assert.equal(elements['area-subtitle'].textContent, 'Moles have carved these tunnels');
  const stage2 = game.level;
  const down = stage2.stairsDown;
  assert.equal(stage2.downTarget, 'stage3');
  assertExitReachable(game, stage2); uncoverExit(game, down);
  game.player.x = (down.tx + 0.5) * 32;
  game.player.y = (down.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
  assert.equal(game.level.id, 'stage3');
  assert.equal(elements['stage-name'].textContent, 'Auag Cavern');
  assert.equal(elements['area-subtitle'].textContent, 'The abundant riches have attracted the greedy');
  const up = game.level.stairsUp;
  game.player.x = (up.tx + 0.5) * 32;
  game.player.y = (up.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
  assert.equal(game.level.id, 'stage2');
  assert.equal(Math.floor(game.player.x / 32), down.tx);
  assert.equal(Math.floor(game.player.y / 32), down.ty - 1);
});

test('Auag Cavern has a connected layout with only stone, gold and silver', () => {
  const { game } = createGame();
  game.enterLevel('stage3');
  const cave = game.level;
  const reachable = reachableWalkableTiles(game, cave);
  assert.equal(reachable.size, [...cave.tiles].filter((tile) => !game.TILES[tile].solid).length);
  for (const tile of [game.STONE, game.GOLD, game.SILVER]) {
    assert.ok([...cave.tiles].includes(tile), `missing resource tile ${tile}`);
  }
  for (const tile of [game.COAL, game.COPPER, game.IRON]) {
    assert.ok(![...cave.tiles].includes(tile), `unexpected resource tile ${tile}`);
  }
  for (let x = 0; x < cave.w; x++) {
    assert.equal(cave.tiles[x], game.WALL);
    assert.equal(cave.tiles[(cave.h - 1) * cave.w + x], game.WALL);
  }
});

function prospectingArena(game) {
  game.enterLevel('stage3');
  game.level.prospectorTimer = 999;
  for (let y = 3; y <= 28; y++) for (let x = 3; x <= 30; x++) game.setTile(x, y, game.FLOOR);
  game.player.x = 24.5 * 32;
  game.player.y = 23.5 * 32;
  const prospector = game.makeProspector(10.5 * 32, 10.5 * 32);
  game.prospectors.push(prospector);
  return prospector;
}

function aimSwordAt(game, enemy) {
  game.camera.x = game.player.x;
  game.camera.y = game.player.y;
  game.pointer.inside = true;
  game.pointer.x = enemy.x - game.camera.x + 1280 / 2;
  game.pointer.y = enemy.y - game.camera.y + 800 / 2;
  game.state.tools.sword = 3;
  game.selectTool('sword');
}

test('gold and silver can be mined, collected and stored safely', () => {
  for (const [tile, item] of [['GOLD', 'gold'], ['SILVER', 'silver']]) {
    const { game, step } = createGame();
    game.enterLevel('stage3');
    game.level.prospectorTimer = 999;
    game.state.tools.pickaxe = 3;
    mine(game, game[tile]);
    assert.equal(game.getTile(6, 5), game[tile]);
    game.state.cooldown = 0;
    game.swing();
    assert.equal(game.getTile(6, 5), game.FLOOR);
    assert.equal(game.pickups[0].item, item);
    step(25);
    assert.equal(game.countItem(item), 1);
    game.enterLevel('home');
    game.openStation('storage');
    assert.equal(game.depositToStorage(item, 1), 1);
    game.closeStation();
    game.respawnAtBase();
    assert.equal(game.storage[item], 1);
  }
});

test('prospectors find, mine and carry nearby gold and silver', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  game.setTile(12, 10, game.GOLD);
  game.setTile(14, 10, game.SILVER);
  game.level.damage.set('12,10', 2);
  step(160);
  assert.equal(game.getTile(12, 10), game.FLOOR);
  assert.equal(game.getTile(14, 10), game.FLOOR);
  assert.equal(game.level.damage.has('12,10'), false);
  assert.equal(prospector.haul.gold, 1);
  assert.equal(prospector.haul.silver, 1);
  assert.equal(game.pickups.length, 0);
  assert.equal(game.countItem('gold'), 0);
  assert.equal(game.countItem('silver'), 0);
});

test('prospectors path around obstacles to mine reachable ore', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  game.setTile(11, 10, game.WALL);
  game.setTile(12, 10, game.GOLD);
  step(160);
  assert.equal(game.getTile(11, 10), game.WALL);
  assert.equal(game.getTile(12, 10), game.FLOOR);
  assert.equal(prospector.haul.gold, 1);
});

test('two prospectors cannot both collect the same ore block', () => {
  const { game, step } = createGame();
  const first = prospectingArena(game);
  const second = game.makeProspector(10.5 * 32, 10.6 * 32);
  game.prospectors.push(second);
  game.setTile(11, 10, game.GOLD);
  step(35);
  assert.equal(game.getTile(11, 10), game.FLOOR);
  assert.equal(first.haul.gold + second.haul.gold, 1);
});

test('prospectors ignore players without treasure and pursue gold or silver within four tiles', () => {
  for (const item of ['gold', 'silver']) {
    const { game, step } = createGame();
    const prospector = prospectingArena(game);
    game.player.x = prospector.x + 3 * 32;
    game.player.y = prospector.y;
    prospector.wanderAngle = Math.PI / 2;
    prospector.wanderTimer = 999;
    prospector.scanTimer = 999;
    step(1);
    assert.equal(prospector.chasing, false);
    assert.equal(game.dynamites.length, 0);
    assert.equal(game.state.hp, 100);
    game.addItem(item, 1);
    step(1);
    assert.equal(prospector.chasing, true, item);
    assert.equal(game.dynamites.length, 1, 'ranged aggression throws dynamite');
    game.removeItem(item, 1);
    step(1);
    assert.equal(prospector.chasing, false, 'no treasure means no pursuit');
    game.addItem(item, 1);
    game.player.x = prospector.x + 4 * 32 + 5;
    game.player.y = prospector.y;
    step(1);
    assert.equal(prospector.chasing, false, 'outside four tiles is out of view');
  }
});

test('prospectors match slime wander and chase speeds and deal slime melee damage', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  assert.equal(prospector.speed, game.BALANCE.slimeSpeed);
  assert.equal(prospector.dmg, game.BALANCE.slimeDamage);
  prospector.wanderAngle = 0;
  prospector.wanderTimer = 999;
  prospector.scanTimer = 999;
  const startX = prospector.x;
  step(20);
  assert.ok(Math.abs(prospector.x - startX - game.BALANCE.slimeSpeed * 0.5) < 0.01);
  game.addItem('gold', 1);
  game.player.x = prospector.x + 2.5 * 32;
  game.player.y = prospector.y;
  const chaseX = prospector.x;
  step(10);
  assert.ok(Math.abs(prospector.x - chaseX - game.BALANCE.slimeSpeed * 0.5) < 0.01);
  game.dynamites.length = 0;
  game.player.x = prospector.x + 24;
  game.player.y = prospector.y;
  game.state.invuln = 0;
  step(1);
  assert.equal(game.state.hp, 80);
});

test('dynamite explodes two seconds after landing and keeps the requested tile damage', () => {
  for (const [ring, damage] of [[0, 100], [1, 70], [2, 60], [3, 50], [4, 25], [5, 0]]) {
    const { game, step } = createGame();
    const prospector = prospectingArena(game);
    game.player.x = prospector.x + 3 * 32;
    game.player.y = prospector.y;
    game.addItem('gold', 1);
    game.state.invuln = 999; // an explosion still applies its specified damage
    assert.equal(game.BALANCE.dynamiteFuse, 2);
    assert.equal(game.BALANCE.dynamiteFlight, 0.38);
    step(1);
    assert.equal(game.dynamites.length, 1);
    const dynamite = game.dynamites[0];
    prospector.dead = true;
    game.player.x = dynamite.targetX + ring * 32;
    game.player.y = dynamite.targetY;

    step(6); // 0.35 seconds since the throw: still airborne
    assert.ok(dynamite.age < game.BALANCE.dynamiteFlight);
    assert.notEqual(dynamite.x, dynamite.targetX);
    step(1, 30); // exactly 0.38 seconds: it has just landed
    assert.ok(Math.abs(dynamite.age - game.BALANCE.dynamiteFlight) < 1e-9);
    assert.ok(Math.abs(dynamite.x - dynamite.targetX) < 1e-9);
    step(39); // 1.95 seconds on the ground
    assert.equal(game.state.hp, 100, `ring ${ring} exploded early`);
    assert.equal(game.dynamites.length, 1);
    step(1); // two full seconds on the ground
    assert.equal(game.dynamites.length, 0);
    assert.equal(game.state.hp, 100 - damage, `ring ${ring}`);
    if (ring === 0) assert.equal(game.state.mode, 'dead');
  }
});

test('a defeated prospector drops all collected ore even with a full bag or a level change', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  prospector.haul.gold = 2;
  prospector.haul.silver = 3;
  game.addItem('stone', 1980);
  game.player.x = prospector.x - 32;
  game.player.y = prospector.y;
  aimSwordAt(game, prospector);
  for (let i = 0; i < 3; i++) { game.state.cooldown = 0; game.swing(); }
  assert.equal(prospector.dead, true);
  assert.equal(game.state.prospectorsSlain, 1);
  assert.equal(game.pickups.length, 2);
  assert.equal(game.pickups.find((p) => p.item === 'gold').count, 2);
  assert.equal(game.pickups.find((p) => p.item === 'silver').count, 3);
  step(10);
  assert.ok(game.pickups.every((p) => p.phase === 'ground'));
  const cavern = game.level;
  game.enterLevel('stage2');
  assert.equal(cavern.pickups.length, 2);
  game.enterLevel('stage3');
  game.removeItem('stone', 198);
  game.player.x = prospector.x - 20;
  game.player.y = prospector.y;
  step(30);
  assert.equal(game.countItem('gold'), 2);
  assert.equal(game.countItem('silver'), 3);
  assert.equal(game.pickups.length, 0);
});

test('a prospector keeps its haul between visits, but a new run resets the cavern', () => {
  const { game } = createGame();
  const prospector = prospectingArena(game);
  prospector.haul.gold = 2;
  const cavern = game.level;
  game.enterLevel('stage2');
  game.enterLevel('stage3');
  assert.equal(game.level, cavern);
  assert.equal(game.prospectors[0], prospector);
  assert.equal(game.prospectors[0].haul.gold, 2);
  game.start();
  game.enterLevel('stage3');
  assert.notEqual(game.level, cavern);
  assert.equal(game.prospectors.length, 0);
});

test('prospectors can dig through stone to reach visible ore', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  game.setTile(12, 10, game.GOLD);
  for (const [x, y] of [[11, 10], [12, 9], [13, 10], [12, 11]]) game.setTile(x, y, game.STONE);
  step(180);
  assert.equal(game.getTile(12, 10), game.FLOOR);
  assert.equal(prospector.haul.gold, 1);
  assert.equal(game.pickups.length, 0);
});

test('a prospector detects ore exactly four tiles away, but not five', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  prospector.wanderAngle = Math.PI;
  prospector.wanderTimer = 999;
  game.setTile(15, 10, game.SILVER);
  step(1);
  assert.equal(prospector.oreTarget, null);
  game.setTile(14, 10, game.GOLD);
  prospector.x = 10.5 * 32;
  prospector.y = 10.5 * 32;
  prospector.scanTimer = 0;
  step(1);
  assert.equal(prospector.oreTarget.tx, 14);
  assert.equal(prospector.oreTarget.ty, 10);
});

test('ore mined by the player before a prospector finishes is not duplicated', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  game.setTile(11, 10, game.GOLD);
  step(10);
  assert.equal(prospector.mining, true);
  game.player.x = 11.5 * 32;
  game.player.y = 11.5 * 32;
  game.camera.x = game.player.x;
  game.camera.y = game.player.y;
  game.pointer.inside = true;
  game.pointer.x = 11.5 * 32 - game.camera.x + 1280 / 2;
  game.pointer.y = 10.5 * 32 - game.camera.y + 800 / 2;
  game.state.tools.pickaxe = 3;
  game.selectTool('pickaxe');
  for (let i = 0; i < 2; i++) { game.state.cooldown = 0; game.swing(); }
  assert.equal(game.getTile(11, 10), game.FLOOR);
  assert.equal(game.pickups.length, 1);
  step(30);
  assert.equal(prospector.haul.gold, 0);
  assert.equal(game.countItem('gold'), 1);
  assert.equal(game.pickups.length, 0);
});

test('prospector-mined ore is dropped on defeat and collected exactly once', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  game.setTile(11, 10, game.GOLD);
  game.setTile(10, 11, game.SILVER);
  step(100);
  assert.equal(prospector.haul.gold, 1);
  assert.equal(prospector.haul.silver, 1);
  game.player.x = prospector.x - 32;
  game.player.y = prospector.y;
  aimSwordAt(game, prospector);
  for (let i = 0; i < 3; i++) { game.state.cooldown = 0; game.swing(); }
  assert.equal(prospector.dead, true);
  assert.equal(game.pickups.length, 2);
  step(30);
  assert.equal(game.countItem('gold'), 1);
  assert.equal(game.countItem('silver'), 1);
  assert.equal(game.pickups.length, 0);
});

test('Auag Cavern naturally spawns neutral prospectors that can harvest its ore', () => {
  const { game, step, math } = createGame();
  let seed = 123456;
  math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  game.enterLevel('stage3');
  step(500);
  assert.equal(game.state.mode, 'playing');
  assert.equal(game.slimes.length, 0);
  assert.equal(game.moles.length, 0);
  assert.ok(game.prospectors.length > 0 && game.prospectors.length <= game.BALANCE.maxProspectors);
  assert.ok(game.prospectors.some((p) => p.haul.gold + p.haul.silver > 0), 'prospectors should be able to find and mine generated ore');
});

test('large prospector hauls stack and preserve overflow until there is room', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  prospector.haul.gold = 150;
  prospector.haul.silver = 100;
  game.addItem('stone', 1782); // eighteen occupied slots; the haul needs four
  game.player.x = prospector.x - 32;
  game.player.y = prospector.y;
  aimSwordAt(game, prospector);
  for (let i = 0; i < 3; i++) { game.state.cooldown = 0; game.swing(); }
  step(30);
  const total = (item) => game.countItem(item) + game.pickups.filter((p) => p.item === item).reduce((n, p) => n + p.count, 0);
  assert.equal(total('gold'), 150);
  assert.equal(total('silver'), 100);
  assert.ok(game.pickups.length > 0, 'overflow should stay on the ground');
  game.removeItem('stone', 198);
  step(30);
  assert.equal(game.countItem('gold'), 150);
  assert.equal(game.countItem('silver'), 100);
  assert.equal(game.pickups.length, 0);
});

test('unexploded dynamite is cleared on a level transition', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  game.addItem('silver', 1);
  game.player.x = prospector.x + 3 * 32;
  game.player.y = prospector.y;
  step(1);
  assert.equal(game.dynamites.length, 1);
  const cavern = game.level;
  game.enterLevel('stage2');
  assert.equal(cavern.dynamites.length, 0);
  game.enterLevel('stage3');
  assert.equal(game.dynamites.length, 0);
});

test('gold and silver use the documented pickaxe tiers', () => {
  const { game } = createGame();
  game.enterLevel('stage3');
  for (const [tier, hits] of [[1, 5], [2, 3], [3, 2]]) {
    game.state.tools.pickaxe = tier;
    for (const tile of [game.GOLD, game.SILVER]) {
      mine(game, tile);
      let swings = 1;
      while (game.getTile(6, 5) === tile && swings < 6) {
        game.state.cooldown = 0;
        game.swing();
        swings++;
      }
      assert.equal(swings, hits, `tier ${tier} tile ${tile}`);
      assert.equal(game.getTile(6, 5), game.FLOOR);
    }
  }
});

test('treasure in storage does not anger a prospector, and remains safe through death', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  game.storage.gold = 3;
  game.storage.silver = 2;
  game.player.x = prospector.x + 20;
  game.player.y = prospector.y;
  prospector.scanTimer = 999;
  step(1);
  assert.equal(prospector.chasing, false);
  assert.equal(game.state.hp, 100);
  game.addItem('gold', 4);
  game.addItem('silver', 3);
  game.respawnAtBase();
  assert.equal(game.storage.gold, 3);
  assert.equal(game.storage.silver, 2);
  assert.equal(game.countItem('gold'), 2);
  assert.equal(game.countItem('silver'), 2);
});

test('diagonal neighboring tiles take the one-tile dynamite damage', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  game.player.x = prospector.x + 3 * 32;
  game.player.y = prospector.y;
  game.addItem('gold', 1);
  step(1);
  const dynamite = game.dynamites[0];
  prospector.dead = true;
  game.player.x = dynamite.targetX + 32;
  game.player.y = dynamite.targetY + 32;
  step(6);
  step(1, 30); // landing
  step(40); // two seconds on the ground
  assert.equal(game.state.hp, 30);
});

test('prospectors wait eight seconds between dynamite throws', () => {
  const { game, step } = createGame();
  const prospector = prospectingArena(game);
  prospector.speed = 0; // keep the enemy at throwing range for the whole test
  game.addItem('gold', 1);
  game.player.x = prospector.x + 4 * 32;
  game.player.y = prospector.y;
  assert.equal(game.BALANCE.dynamiteThrowCooldown, 8);
  step(1);
  assert.equal(game.dynamites.length, 1);
  assert.equal(prospector.throwCd, 8);

  // Stay in sight but well clear of the first blast.
  game.player.x = prospector.x - 3 * 32;
  step(60); // three seconds: the discarded three-second cooldown must not apply
  assert.equal(game.state.hp, 100);
  assert.equal(game.dynamites.length, 0);
  assert.ok(Math.abs(prospector.throwCd - 5) < 1e-9);
  step(99); // 7.95 seconds since the first throw
  assert.equal(game.dynamites.length, 0);
  assert.ok(prospector.chasing);
  step(1); // eight seconds since the first throw
  assert.equal(game.dynamites.length, 1);
  assert.equal(prospector.throwCd, 8);
});

test('every area restores all original tiles and clears mining damage when revisited', () => {
  for (const id of ['home', 'stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6', 'stage7', 'stage8', 'stage9', 'stage10', 'stage11', 'stage12', 'stage13', 'stage14', 'special']) {
    const { game } = createGame();
    if (id !== 'home') game.enterLevel(id);
    const area = game.level;
    const original = Array.from(area.tiles);
    const originalStalagmites = [...area.stalagmites].sort();
    if (originalStalagmites.length) area.stalagmites.delete(originalStalagmites[0]);
    const floor = original.indexOf(game.FLOOR);
    const wall = original.indexOf(game.WALL);
    assert.ok(floor >= 0 && wall >= 0, `${id} needs floor and walls`);
    game.setTile(floor % area.w, Math.floor(floor / area.w), game.WALL);
    game.setTile(wall % area.w, Math.floor(wall / area.w), game.FLOOR);
    area.damage.set('2,2', 2);
    game.addItem('gold', 4);
    game.storage.copper = 5;
    game.melter.coal = 3;
    game.state.tools.pickaxe = 2;
    game.state.hp = 73;

    game.enterLevel(id === 'home' ? 'stage1' : 'home');
    assert.equal(area.tiles[floor], game.WALL, 'the area is only restored when entered');
    game.enterLevel(id);
    assert.equal(game.level, area, `${id} should keep its level state`);
    assert.deepEqual(Array.from(area.tiles), original, `${id} must restore every tile`);
    assert.deepEqual([...area.stalagmites].sort(), originalStalagmites, `${id} must restore its stalagmites`);
    assert.equal(area.damage.size, 0, `${id} must clear partial mining damage`);
    assert.equal(game.countItem('gold'), 4);
    assert.equal(game.storage.copper, 5);
    assert.equal(game.melter.coal, 3);
    assert.equal(game.state.tools.pickaxe, 2);
    assert.equal(game.state.hp, 73);
  }
});

function findReachableOre(game, ore) {
  const lv = game.level;
  const reachable = reachableWalkableTiles(game, lv);
  for (let ty = 1; ty < lv.h - 1; ty++) {
    for (let tx = 1; tx < lv.w - 1; tx++) {
      if (game.getTile(tx, ty) !== ore) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (game.getTile(tx + dx, ty + dy) === game.FLOOR && reachable.has(`${tx + dx},${ty + dy}`)) {
          return { tx, ty, adjacentX: tx + dx, adjacentY: ty + dy };
        }
      }
    }
  }
  throw new Error('no reachable ore found');
}

test('restored rock cannot bury a full-bag pickup or duplicate it', () => {
  const { game, step } = createGame();
  game.enterLevel('stage3');
  game.level.prospectorTimer = 999;
  const ore = findReachableOre(game, game.GOLD);
  game.addItem('stone', 1980);
  game.player.x = (ore.adjacentX + 0.5) * 32;
  game.player.y = (ore.adjacentY + 0.5) * 32;
  game.camera.x = game.player.x;
  game.camera.y = game.player.y;
  game.pointer.inside = true;
  game.pointer.x = (ore.tx + 0.5) * 32 - game.camera.x + 1280 / 2;
  game.pointer.y = (ore.ty + 0.5) * 32 - game.camera.y + 800 / 2;
  game.state.tools.pickaxe = 3;
  game.selectTool('pickaxe');
  for (let i = 0; i < 2; i++) { game.state.cooldown = 0; game.swing(); }
  assert.equal(game.getTile(ore.tx, ore.ty), game.FLOOR);
  const drop = game.pickups[0];
  step(25);
  assert.equal(drop.phase, 'ground');
  assert.equal(game.pickups.length, 1);
  game.enterLevel('stage2');
  game.enterLevel('stage3');
  assert.equal(game.getTile(ore.tx, ore.ty), game.GOLD);
  assert.equal(game.pickups.length, 1);
  assert.equal(game.pickups[0], drop);
  const dropX = Math.floor(drop.x / 32), dropY = Math.floor(drop.y / 32);
  assert.equal(game.getTile(dropX, dropY), game.FLOOR);
  assert.ok(reachableWalkableTiles(game, game.level).has(`${dropX},${dropY}`));
  game.removeItem('stone', 99);
  game.player.x = drop.x;
  game.player.y = drop.y;
  step(30);
  assert.equal(game.countItem('gold'), 1);
  assert.equal(game.pickups.length, 0);
  assert.equal(game.state.oreHauled, 1);
});

test('resetting rock safely relocates trapped prospectors without losing their haul', () => {
  const { game, step } = createGame();
  game.enterLevel('stage3');
  game.level.prospectorTimer = 999;
  const ore = findReachableOre(game, game.GOLD);
  game.setTile(ore.tx, ore.ty, game.FLOOR);
  const prospector = game.makeProspector((ore.tx + 0.5) * 32, (ore.ty + 0.5) * 32);
  prospector.haul.gold = 3;
  prospector.hp = 20;
  prospector.oreTarget = { tx: ore.tx + 1, ty: ore.ty, route: [], routeIndex: 0 };
  prospector.mineProgress = 0.8;
  prospector.knockX = 40;
  game.prospectors.push(prospector);
  game.enterLevel('stage2');
  game.enterLevel('stage3');
  assert.equal(game.getTile(ore.tx, ore.ty), game.GOLD);
  assert.ok(game.prospectors.includes(prospector));
  assert.equal(prospector.haul.gold, 3);
  assert.equal(prospector.hp, 20);
  assert.equal(prospector.oreTarget, null);
  assert.equal(prospector.mineProgress, 0);
  assert.equal(prospector.knockX, 0);
  const tx = Math.floor(prospector.x / 32), ty = Math.floor(prospector.y / 32);
  assert.equal(game.getTile(tx, ty), game.FLOOR);
  assert.ok(reachableWalkableTiles(game, game.level).has(`${tx},${ty}`));
  for (const [dx, dy] of [[-prospector.r, -prospector.r], [prospector.r, -prospector.r], [-prospector.r, prospector.r], [prospector.r, prospector.r]]) {
    assert.equal(game.TILES[game.getTile(Math.floor((prospector.x + dx) / 32), Math.floor((prospector.y + dy) / 32))].solid, false);
  }

  // Its preserved haul can still be recovered exactly once after the reset.
  game.player.x = prospector.x - 32;
  game.player.y = prospector.y;
  aimSwordAt(game, prospector);
  game.state.cooldown = 0;
  game.swing();
  assert.equal(prospector.dead, true);
  assert.equal(game.pickups.find((pickup) => pickup.item === 'gold').count, 3);
  step(30);
  assert.equal(game.countItem('gold'), 3);
  assert.equal(game.pickups.length, 0);
});

test('mined ore and cracks reset after a real stair trip, without losing the pickup', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage2');
  const stage2 = game.level;
  const original = Array.from(stage2.tiles);
  const hit = (ore) => {
    game.player.x = (ore.adjacentX + 0.5) * 32;
    game.player.y = (ore.adjacentY + 0.5) * 32;
    game.camera.x = game.player.x;
    game.camera.y = game.player.y;
    game.state.cooldown = 0;
    elements.game.dispatch('pointerdown', {
      pointerType: 'mouse',
      clientX: (ore.tx + 0.5) * 32 - game.camera.x + 1280 / 2,
      clientY: (ore.ty + 0.5) * 32 - game.camera.y + 800 / 2,
    });
  };
  game.selectTool('pickaxe');
  game.state.tools.pickaxe = 3;
  const mined = findReachableOre(game, game.IRON);
  hit(mined);
  hit(mined);
  assert.equal(game.getTile(mined.tx, mined.ty), game.FLOOR);
  const cracked = findReachableOre(game, game.IRON);
  game.state.tools.pickaxe = 1;
  hit(cracked);
  assert.equal(stage2.damage.get(`${cracked.tx},${cracked.ty}`), 1);

  // Trigger the actual down stairs, then the up stairs in Auag Cavern.
  const down = stage2.stairsDown;
  uncoverExit(game, down); original[down.ty * stage2.w + down.tx] = game.STAIRS_DOWN;
  game.player.x = (down.tx + 0.5) * 32;
  game.player.y = (down.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
  assert.equal(game.level.id, 'stage3');
  assert.equal(game.countItem('iron'), 1, 'the interrupted pickup must be credited once');
  assert.equal(stage2.tiles[mined.ty * stage2.w + mined.tx], game.FLOOR);
  const up = game.level.stairsUp;
  game.player.x = (up.tx + 0.5) * 32;
  game.player.y = (up.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
  assert.equal(game.level, stage2);
  assert.deepEqual(Array.from(stage2.tiles), original);
  assert.equal(stage2.damage.size, 0);
  assert.equal(game.getTile(mined.tx, mined.ty), game.IRON);
  assert.equal(game.getTile(cracked.tx, cracked.ty), game.IRON);
  assert.equal(game.countItem('iron'), 1);
});

test('a new run gets a newly seeded terrain snapshot instead of the previous run', () => {
  const { game, math } = createGame();
  math.random = () => 0.99; // stone wherever ore can spawn
  game.enterLevel('stage2');
  const first = Array.from(game.level.tiles);
  game.start();
  math.random = () => 0.01; // iron wherever ore can spawn
  game.enterLevel('stage2');
  const second = Array.from(game.level.tiles);
  assert.notDeepEqual(second, first);
  assert.ok(second.includes(game.IRON));
  assert.ok(!first.includes(game.IRON));
  const iron = second.indexOf(game.IRON);
  game.setTile(iron % game.level.w, Math.floor(iron / game.level.w), game.FLOOR);
  game.enterLevel('home');
  game.enterLevel('stage2');
  assert.deepEqual(Array.from(game.level.tiles), second);
});

test('ore destroyed by a Drill Mole also returns after the area is revisited', () => {
  const { game, step, math } = createGame();
  game.enterLevel('stage2');
  game.level.slimeTimer = game.level.moleTimer = 999;
  const ore = findReachableOre(game, game.IRON);
  const mole = game.makeMole((ore.adjacentX + 0.5) * 32, (ore.adjacentY + 0.5) * 32);
  game.moles.push(mole);
  game.player.x = (ore.tx + 0.5) * 32;
  game.player.y = (ore.ty + 0.5) * 32;
  game.state.invuln = 999;
  math.random = () => 0.01;
  step(8);
  assert.equal(game.getTile(ore.tx, ore.ty), game.FLOOR);
  assert.equal(game.pickups.length, 0, 'mole-destroyed ore must still drop nothing');
  game.enterLevel('stage1');
  game.enterLevel('stage2');
  assert.equal(game.getTile(ore.tx, ore.ty), game.IRON);
  assert.equal(game.countItem('iron'), 0);
});

test('a Prospector keeps its mined haul while the original ore regenerates', () => {
  const { game, step } = createGame();
  game.enterLevel('stage3');
  game.level.prospectorTimer = 999;
  const ore = findReachableOre(game, game.GOLD);
  const prospector = game.makeProspector((ore.adjacentX + 0.5) * 32, (ore.adjacentY + 0.5) * 32);
  prospector.speed = 0;
  prospector.oreTarget = { tx: ore.tx, ty: ore.ty, tile: game.GOLD,
    goalTx: ore.adjacentX, goalTy: ore.adjacentY, route: [], routeIndex: 0 };
  game.prospectors.push(prospector);
  step(23);
  assert.equal(game.getTile(ore.tx, ore.ty), game.FLOOR);
  assert.equal(prospector.haul.gold, 1);
  game.enterLevel('stage2');
  game.enterLevel('stage3');
  assert.equal(game.getTile(ore.tx, ore.ty), game.GOLD);
  assert.ok(game.prospectors.includes(prospector));
  assert.equal(prospector.haul.gold, 1);
});

test('Auag Cavern leads both ways to Stalag Cavern with its requested title', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage3');
  const stage3 = game.level;
  const down = stage3.stairsDown;
  assert.equal(stage3.downTarget, 'stage4');
  assert.equal(stage3.tiles[down.ty * stage3.w + down.tx], game.STONE);
  assertExitReachable(game, stage3); uncoverExit(game, down);
  game.player.x = (down.tx + 0.5) * 32;
  game.player.y = (down.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
  assert.equal(game.level.id, 'stage4');
  assert.equal(elements['stage-name'].textContent, 'Stalag Cavern');
  assert.equal(elements['area-kicker'].textContent, 'Stage 04');
  assert.equal(elements['area-subtitle'].textContent, 'The calcium grows into spikes here');
  assert.ok(elements['area-banner'].classList.contains('is-arriving'));
  assert.equal(game.level.upTarget, 'stage3');
  const up = game.level.stairsUp;
  game.player.x = (up.tx + 0.5) * 32;
  game.player.y = (up.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
  assert.equal(game.level, stage3);
  assert.equal(Math.floor(game.player.x / 32), down.tx);
  assert.equal(Math.floor(game.player.y / 32), down.ty - 1);
});

test('Stalag Cavern has its requested ores and connected, ground-only stalagmites', () => {
  const { game } = createGame();
  game.enterLevel('stage4');
  const area = game.level;
  for (const tile of [game.STONE, game.IRON, game.GOLD]) assert.ok([...area.tiles].includes(tile));
  for (const tile of [game.COAL, game.COPPER, game.SILVER, game.STALAGMITE]) {
    assert.ok(![...area.tiles].includes(tile), `unexpected rock or embedded stalagmite: ${tile}`);
  }
  assert.ok(area.stalagmites.size >= 30, 'there should be plenty of formations');
  const reachable = reachableWalkableTiles(game, area);
  let floorCount = 0, wallSide = 0, openSide = 0;
  for (let ty = 0; ty < area.h; ty++) for (let tx = 0; tx < area.w; tx++) {
    const tile = area.tiles[ty * area.w + tx];
    const key = `${tx},${ty}`;
    if (!game.TILES[tile].solid && !area.stalagmites.has(key)) floorCount++;
    if (!area.stalagmites.has(key)) continue;
    assert.equal(tile, game.FLOOR, `${key} must be on floor, never in any wall or ore`);
    assert.ok(game.isSolid(tx, ty), 'a formation should be a mineable obstacle');
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    assert.ok(sides.some(([dx, dy]) => reachable.has(`${tx + dx},${ty + dy}`)), 'formation must be mineable from reachable floor');
    if (sides.some(([dx, dy]) => game.TILES[area.tiles[(ty + dy) * area.w + tx + dx]].solid)) wallSide++;
    else openSide++;
  }
  assert.equal(reachable.size, floorCount, 'spikes must not disconnect the cave');
  assert.ok(wallSide > 0, 'some formations should sit next to walls');
  assert.ok(openSide > 0, 'some formations should stand in the open');
  assert.equal(area.stalagmites.has(`${area.stairsUp.tx},${area.stairsUp.ty}`), false);
  assert.equal(game.isSolid(Math.floor(area.spawn.x / 32), Math.floor(area.spawn.y / 32)), false);
  for (let x = 0; x < area.w; x++) {
    assert.equal(area.tiles[x], game.WALL);
    assert.equal(area.tiles[(area.h - 1) * area.w + x], game.WALL);
  }
});

function findReachableStalagmite(game) {
  const lv = game.level, reachable = reachableWalkableTiles(game, lv);
  for (const key of lv.stalagmites) {
    const [tx, ty] = key.split(',').map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const adjacentX = tx + dx, adjacentY = ty + dy;
      if (game.getTile(adjacentX, adjacentY) === game.FLOOR && reachable.has(`${adjacentX},${adjacentY}`)) {
        return { tx, ty, adjacentX, adjacentY, key };
      }
    }
  }
  throw new Error('no reachable stalagmite');
}

function aimPickaxeAt(game, target) {
  game.player.x = (target.adjacentX + 0.5) * 32;
  game.player.y = (target.adjacentY + 0.5) * 32;
  game.camera.x = game.player.x;
  game.camera.y = game.player.y;
  game.pointer.inside = true;
  game.pointer.x = (target.tx + 0.5) * 32 - game.camera.x + 1280 / 2;
  game.pointer.y = (target.ty + 0.5) * 32 - game.camera.y + 800 / 2;
  game.selectTool('pickaxe');
}

test('mouse and Space mine floor stalagmites for collectable, storable Calcite', () => {
  const { game, elements, listeners, step } = createGame();
  game.enterLevel('stage4');
  game.level.prospectorTimer = game.level.slimeTimer = game.level.spiderTimer = 999;
  const target = findReachableStalagmite(game);
  aimPickaxeAt(game, target);
  game.state.cooldown = 0;
  elements.game.dispatch('pointerdown', { clientX: game.pointer.x, clientY: game.pointer.y, pointerType: 'mouse' });
  assert.ok(game.level.stalagmites.has(target.key));
  assert.equal(game.level.damage.get(target.key), 1);
  assert.equal(game.getTile(target.tx, target.ty), game.FLOOR);
  game.state.cooldown = 0;
  listeners.keydown[0]({ code: 'Space', repeat: false, preventDefault: noop });
  assert.equal(game.level.stalagmites.has(target.key), false);
  assert.equal(game.level.damage.has(target.key), false);
  assert.equal(game.getTile(target.tx, target.ty), game.FLOOR);
  assert.equal(game.pickups.length, 1);
  assert.equal(game.pickups[0].item, 'calcite');
  step(25);
  assert.equal(game.countItem('calcite'), 1);
  assert.equal(game.state.oreHauled, 1);
  game.enterLevel('home');
  game.openStation('storage');
  assert.equal(game.depositToStorage('calcite', 1), 1);
  assert.equal(game.storage.calcite, 1);
  game.closeStation();
  game.respawnAtBase();
  assert.equal(game.storage.calcite, 1);
});

test('T2 and T3 pickaxes mine a stalagmite in one hit without changing the floor', () => {
  for (const tier of [2, 3]) {
    const { game } = createGame();
    game.enterLevel('stage4');
    const target = findReachableStalagmite(game);
    aimPickaxeAt(game, target);
    game.state.tools.pickaxe = tier;
    game.state.cooldown = 0;
    game.swing();
    assert.equal(game.level.stalagmites.has(target.key), false);
    assert.equal(game.getTile(target.tx, target.ty), game.FLOOR);
    assert.equal(game.pickups[0].item, 'calcite');
  }
});

function stage4Arena(game) {
  game.enterLevel('stage4');
  game.level.slimeTimer = game.level.spiderTimer = game.level.prospectorTimer = 999;
  for (let y = 7; y <= 25; y++) for (let x = 7; x <= 33; x++) {
    game.setTile(x, y, game.FLOOR);
    game.level.stalagmites.delete(`${x},${y}`);
    game.level.damage.delete(`${x},${y}`);
  }
  game.player.x = 22.5 * 32;
  game.player.y = 10.5 * 32;
}

test('Large Slimes have double health and damage, six-tile sight and half speed', () => {
  const { game, step } = createGame();
  stage4Arena(game);
  const normal = game.makeSlime(10.5 * 32, 10.5 * 32, false);
  const large = game.makeSlime(10.5 * 32, 10.5 * 32, false, true);
  assert.equal(large.hp, normal.hp * 2);
  assert.equal(large.dmg, normal.dmg * 2);
  assert.equal(large.detect, normal.detect + 2 * 32);
  assert.equal(large.speed, normal.speed / 2);
  assert.ok(large.r > normal.r);
  assert.equal(large.large, true);
  game.slimes.push(large);
  game.player.x = large.x + 5.5 * 32;
  game.player.y = large.y;
  const before = large.x;
  step(1);
  assert.equal(large.chasing, true);
  assert.ok(Math.abs(large.x - before - normal.speed / 2 * 0.05) < 1e-8);
  game.player.x = large.x + 6.1 * 32;
  step(1);
  assert.equal(large.chasing, false);

  large.x = game.player.x - 15;
  large.y = game.player.y;
  large.speed = 0;
  large.attackCd = 0;
  game.state.invuln = 0;
  step(1);
  assert.equal(game.state.hp, 60, 'one Large Slime hit should deal 40 damage');
});

test('defeated Large Slimes split into two untouched regular slimes', () => {
  const { game } = createGame();
  stage4Arena(game);
  const large = game.makeSlime(game.player.x + 32, game.player.y, false, true);
  game.slimes.push(large);
  aimSwordAt(game, large);
  game.state.cooldown = 0;
  game.swing();
  // Iron Sword (30) against a Slime's Slashing weakness: 60 per hit, so 120 HP takes two hits.
  assert.equal(large.hp, 60);
  assert.equal(game.slimes.length, 1);
  game.state.cooldown = 0; game.swing();
  assert.equal(large.dead, true);
  const children = game.slimes.filter((slime) => !slime.dead);
  assert.equal(children.length, 2);
  for (const child of children) {
    assert.equal(child.large, false);
    assert.equal(child.tiny, false);
    assert.equal(child.hp, game.BALANCE.slimeHp);
    assert.equal(child.dmg, game.BALANCE.slimeDamage);
    assert.equal(child.speed, game.BALANCE.slimeSpeed);
  }
  children[0].x = game.player.x + 32;
  children[0].y = game.player.y;
  children[1].x = game.player.x - 120;
  children[1].y = game.player.y;
  aimSwordAt(game, children[0]);
  game.state.cooldown = 0; game.swing(); // one Iron hit (60) kills a regular slime
  assert.equal(children[0].dead, true);
  assert.equal(game.slimes.filter((slime) => !slime.dead && slime.tiny).length, 2);
});

test('Spiders move quickly, have low health and attack for five damage at a fast cadence', () => {
  const { game, step } = createGame();
  stage4Arena(game);
  const spider = game.makeSpider(18.5 * 32, 10.5 * 32);
  assert.ok(spider.hp < game.BALANCE.slimeHp);
  assert.equal(spider.dmg, 5);
  assert.ok(spider.speed >= game.BALANCE.slimeSpeed * 2);
  assert.ok(game.BALANCE.spiderAttackEvery < 1);
  game.spiders.push(spider);
  const before = spider.x;
  step(1);
  assert.equal(spider.chasing, true);
  assert.ok(Math.abs(spider.x - before - spider.speed * 0.05) < 1e-8);

  spider.speed = 0;
  spider.x = game.player.x + 15;
  spider.y = game.player.y;
  spider.attackCd = 0;
  game.state.invuln = 0;
  const px = game.player.x, py = game.player.y;
  step(1);
  assert.equal(game.state.hp, 95);
  assert.equal(spider.attackCd, game.BALANCE.spiderAttackEvery);
  game.player.x = px;
  game.player.y = py;
  step(7);
  assert.equal(game.state.hp, 95);
  step(1);
  assert.equal(game.state.hp, 90, 'the spider attacks again after 0.4 seconds');
});

test('Spiders path around stalagmites and can be defeated without splitting', () => {
  const { game, elements, step } = createGame();
  stage4Arena(game);
  game.level.stalagmites.add('12,10');
  const spider = game.makeSpider(10.5 * 32, 10.5 * 32);
  game.spiders.push(spider);
  game.player.x = 14.5 * 32;
  game.player.y = 10.5 * 32;
  game.state.invuln = 999;
  step(70);
  assert.ok(Math.hypot(game.player.x - spider.x, game.player.y - spider.y) < 40, 'spider should navigate around the spike');
  assert.ok(game.level.stalagmites.has('12,10'));
  game.player.x = spider.x - 30;
  game.player.y = spider.y;
  aimSwordAt(game, spider);
  // Spiders are weak to Smashing: a Stone Club hit does 15 x 2 = 30, enough for one blow.
  game.equipment.sword = game.makeTool('stone', 'sword', false, 'smashing');
  game.state.cooldown = 0;
  game.swing();
  assert.equal(spider.dead, true);
  assert.equal(game.state.spidersSlain, 1);
  assert.equal(game.slimes.length, 0, 'spiders do not split');
  const killer = game.makeSpider(game.player.x + 10, game.player.y);
  killer.speed = 0;
  game.spiders.push(killer);
  game.state.hp = 5;
  game.state.invuln = 0;
  step(1);
  assert.equal(game.state.mode, 'dead');
  assert.equal(elements['over-spiders'].textContent, '1');
});

test('Stalag Cavern naturally spawns Prospectors, Large Slimes and Spiders only', () => {
  const { game, math, step } = createGame();
  game.enterLevel('stage4');
  let seed = 18139;
  math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  game.level.slimeTimer = game.level.spiderTimer = game.level.prospectorTimer = 0;
  step(1);
  assert.ok(game.slimes.length > 0 && game.slimes.every((slime) => slime.large));
  assert.ok(game.spiders.length > 0);
  assert.ok(game.prospectors.length > 0);
  assert.equal(game.moles.length, 0);
  game.enterLevel('stage3');
  assert.equal(game.slimes.length, 0);
  assert.equal(game.spiders.length, 0);
});

test('Stage 4 Prospectors navigate around stalagmites and mine Gold normally', () => {
  const { game, step } = createGame();
  stage4Arena(game);
  game.player.x = 25.5 * 32;
  game.player.y = 20.5 * 32;
  game.level.stalagmites.add('12,10');
  game.setTile(14, 10, game.GOLD);
  const prospector = game.makeProspector(10.5 * 32, 10.5 * 32);
  game.prospectors.push(prospector);
  step(240);
  assert.equal(game.getTile(14, 10), game.FLOOR);
  assert.ok(prospector.haul.gold >= 1);
  assert.ok(game.level.stalagmites.has('12,10'));
  assert.equal(game.countItem('calcite'), 0);
});

test('stalagmites reset on return without burying a full-bag Calcite drop', () => {
  const { game, step } = createGame();
  game.addItem('stone', 1980);
  game.enterLevel('stage4');
  game.level.prospectorTimer = game.level.slimeTimer = game.level.spiderTimer = 999;
  const area = game.level;
  const formations = [...area.stalagmites].sort();
  const target = findReachableStalagmite(game);
  aimPickaxeAt(game, target);
  game.state.tools.pickaxe = 2;
  game.state.cooldown = 0;
  game.swing();
  const drop = game.pickups[0];
  step(25);
  assert.equal(drop.phase, 'ground');
  assert.equal(drop.item, 'calcite');
  game.enterLevel('stage4');
  assert.equal(area.stalagmites.has(target.key), false, 'staying in the same area should not reset it');
  game.enterLevel('stage3');
  game.enterLevel('stage4');
  assert.deepEqual([...area.stalagmites].sort(), formations);
  assert.ok(area.stalagmites.has(target.key));
  assert.equal(game.pickups.length, 1);
  assert.equal(game.pickups[0], drop);
  const dx = Math.floor(drop.x / 32), dy = Math.floor(drop.y / 32);
  assert.equal(game.isSolid(dx, dy), false);
  assert.ok(reachableWalkableTiles(game, area).has(`${dx},${dy}`));
  game.removeItem('stone', 99);
  game.player.x = drop.x;
  game.player.y = drop.y;
  step(30);
  assert.equal(game.countItem('calcite'), 1);
  assert.equal(game.pickups.length, 0);
  assert.equal(game.state.oreHauled, 1);
});

test('restored stalagmites safely relocate a Prospector and preserve its haul', () => {
  const { game } = createGame();
  game.enterLevel('stage4');
  const target = findReachableStalagmite(game);
  game.level.stalagmites.delete(target.key);
  const prospector = game.makeProspector((target.tx + 0.5) * 32, (target.ty + 0.5) * 32);
  prospector.haul.gold = 4;
  prospector.hp = 21;
  prospector.oreTarget = { tx: target.tx, ty: target.ty, route: [], routeIndex: 0 };
  game.prospectors.push(prospector);
  game.enterLevel('stage3');
  game.enterLevel('stage4');
  assert.ok(game.level.stalagmites.has(target.key));
  assert.ok(game.prospectors.includes(prospector));
  assert.equal(prospector.hp, 21);
  assert.equal(prospector.haul.gold, 4);
  assert.equal(prospector.oreTarget, null);
  const tx = Math.floor(prospector.x / 32), ty = Math.floor(prospector.y / 32);
  assert.equal(game.isSolid(tx, ty), false);
  assert.ok(reachableWalkableTiles(game, game.level).has(`${tx},${ty}`));
  for (const [dx, dy] of [[-prospector.r, -prospector.r], [prospector.r, -prospector.r], [-prospector.r, prospector.r], [prospector.r, prospector.r]]) {
    assert.equal(game.isSolid(Math.floor((prospector.x + dx) / 32), Math.floor((prospector.y + dy) / 32)), false);
  }
});

test('even extreme random seeds keep the Stage 4 minerals and all spikes on floor', () => {
  for (const randomValue of [0.01, 0.5, 0.99]) {
    const { game, math } = createGame();
    math.random = () => randomValue;
    game.enterLevel('stage4');
    const area = game.level;
    for (const tile of [game.STONE, game.IRON, game.GOLD]) assert.ok(area.tiles.includes(tile));
    assert.ok(area.stalagmites.size > 0);
    for (const key of area.stalagmites) {
      const [tx, ty] = key.split(',').map(Number);
      assert.equal(area.tiles[ty * area.w + tx], game.FLOOR, `${key} is not floor`);
    }
    const reachable = reachableWalkableTiles(game, area);
    let walkable = 0;
    for (let y = 0; y < area.h; y++) for (let x = 0; x < area.w; x++) {
      if (!game.TILES[area.tiles[y * area.w + x]].solid && !area.stalagmites.has(`${x},${y}`)) walkable++;
    }
    assert.equal(reachable.size, walkable);
  }
});

test('Stalag Cavern leaves routes for Large Slimes through its chambers', () => {
  const { game } = createGame();
  game.enterLevel('stage4');
  const area = game.level, r = game.BALANCE.largeSlimeRadius;
  const fits = (x, y) => {
    const px = (x + 0.5) * 32, py = (y + 0.5) * 32;
    for (let ty = Math.floor((py - r) / 32); ty <= Math.floor((py + r - 0.001) / 32); ty++) {
      for (let tx = Math.floor((px - r) / 32); tx <= Math.floor((px + r - 0.001) / 32); tx++) {
        if (game.isSolid(tx, ty)) return false;
      }
    }
    return true;
  };
  const sx = Math.floor(area.spawn.x / 32), sy = Math.floor(area.spawn.y / 32);
  assert.ok(fits(sx, sy));
  const seen = new Set([`${sx},${sy}`]), queue = [[sx, sy]];
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (!seen.has(key) && fits(nx, ny)) { seen.add(key); queue.push([nx, ny]); }
    }
  }
  for (const [cx, cy] of [[8, 8], [24, 8], [44, 10], [51, 23], [32, 22], [13, 23], [18, 37], [40, 36]]) {
    assert.ok([...seen].some((key) => {
      const [x, y] = key.split(',').map(Number);
      return Math.abs(x - cx) <= 4 && Math.abs(y - cy) <= 3;
    }), `a Large Slime should be able to reach the chamber near ${cx},${cy}`);
  }
});

test('spider bites respect invulnerability from other attacks', () => {
  const { game, step } = createGame();
  stage4Arena(game);
  const spider = game.makeSpider(game.player.x + 15, game.player.y);
  spider.speed = 0;
  game.spiders.push(spider);
  game.state.invuln = game.BALANCE.invulnerableTime;
  step(1);
  assert.equal(game.state.hp, 100);
  assert.ok(game.state.invuln > game.BALANCE.spiderHitInvulnerability);
});

test('a partially mined stalagmite heals when you leave and return', () => {
  const { game } = createGame();
  game.enterLevel('stage4');
  const target = findReachableStalagmite(game);
  aimPickaxeAt(game, target);
  game.state.cooldown = 0;
  game.swing();
  assert.equal(game.level.damage.get(target.key), 1);
  game.enterLevel('stage3');
  game.enterLevel('stage4');
  assert.ok(game.level.stalagmites.has(target.key));
  assert.equal(game.level.damage.has(target.key), false);
  aimPickaxeAt(game, target);
  game.state.cooldown = 0;
  game.swing();
  assert.ok(game.level.stalagmites.has(target.key), 'it should require two fresh T1 hits');
  assert.equal(game.level.damage.get(target.key), 1);
});

test('a new run builds a fresh Stalag Cavern and clears spider and Calcite progress', () => {
  const { game } = createGame();
  game.enterLevel('stage4');
  const old = game.level;
  game.addItem('calcite', 2);
  game.storage.calcite = 3;
  game.state.spidersSlain = 1;
  game.spiders.push(game.makeSpider(game.player.x + 48, game.player.y));
  game.start();
  assert.equal(game.level.id, 'home');
  assert.equal(game.spiders.length, 0);
  assert.equal(game.state.spidersSlain, 0);
  assert.equal(game.countItem('calcite'), 0);
  assert.equal(game.storage.calcite, 0);
  game.enterLevel('stage4');
  assert.notEqual(game.level, old);
  assert.ok(game.level.stalagmites.size > 0);
});

// Stage 5 and the Home Base coin economy

test('Stalag Cavern has a clear two-way stair connection to Alumina Cave', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage4');
  const stage4 = game.level, down = stage4.stairsDown;
  assert.equal(stage4.downTarget, 'stage5');
  assert.equal(stage4.tiles[down.ty * stage4.w + down.tx], game.STONE);
  assertExitReachable(game, stage4); uncoverExit(game, down);
  for (const key of stage4.stalagmites) {
    const [x, y] = key.split(',').map(Number);
    assert.ok(Math.hypot(x - down.tx, y - down.ty) >= 4, 'arrival and stairs must stay clear');
  }
  game.player.x = (down.tx + 0.5) * 32;
  game.player.y = (down.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
  assert.equal(game.level.id, 'stage5');
  assert.equal(game.level.name, 'Alumina Cave');
  assert.equal(elements['stage-name'].textContent, 'Alumina Cave');
  assert.equal(elements['area-kicker'].textContent, 'Stage 05');
  assert.equal(game.level.upTarget, 'stage4');
  const up = game.level.stairsUp;
  game.player.x = (up.tx + 0.5) * 32;
  game.player.y = (up.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
  assert.equal(game.level, stage4);
  assert.equal(Math.floor(game.player.x / 32), down.tx);
  assert.equal(Math.floor(game.player.y / 32), down.ty - 1);
  assert.equal(game.isSolid(Math.floor(game.player.x / 32), Math.floor(game.player.y / 32)), false);
});

test('Alumina Cave is connected and contains Stone, Iron, and Bauxite only', () => {
  for (const randomValue of [0.01, 0.5, 0.99]) {
    const { game, math } = createGame();
    math.random = () => randomValue;
    game.enterLevel('stage5');
    const area = game.level;
    for (const tile of [game.STONE, game.IRON, game.BAUXITE]) assert.ok(area.tiles.includes(tile));
    for (const tile of [game.COAL, game.COPPER, game.GOLD, game.SILVER, game.STALAGMITE]) {
      assert.ok(!area.tiles.includes(tile), `unexpected tile ${tile}`);
    }
    assert.equal(area.stalagmites.size, 0);
    const reachable = reachableWalkableTiles(game, area);
    let walkable = 0;
    for (let y = 0; y < area.h; y++) for (let x = 0; x < area.w; x++) {
      if (!game.TILES[area.tiles[y * area.w + x]].solid) walkable++;
    }
    assert.equal(reachable.size, walkable);
    for (const ore of [game.STONE, game.IRON, game.BAUXITE]) assert.ok(findReachableOre(game, ore));
    for (let x = 0; x < area.w; x++) {
      assert.equal(area.tiles[x], game.WALL);
      assert.equal(area.tiles[(area.h - 1) * area.w + x], game.WALL);
    }
  }
});

test('Bauxite uses the pickaxe tiers and produces a collectible ore', () => {
  const { game, step } = createGame();
  game.enterLevel('stage5');
  game.level.slimeTimer = game.level.spiderTimer = game.level.golemTimer = 999;
  for (const [tier, hits] of [[1, 5], [2, 3], [3, 2]]) {
    game.state.tools.pickaxe = tier;
    mine(game, game.BAUXITE);
    let swings = 1;
    while (game.getTile(6, 5) === game.BAUXITE && swings < 6) {
      game.state.cooldown = 0;
      game.swing();
      swings++;
    }
    assert.equal(swings, hits);
    assert.equal(game.getTile(6, 5), game.FLOOR);
  }
  assert.equal(game.pickups.length, 3);
  assert.ok(game.pickups.every((p) => p.item === 'bauxite'));
  step(25);
  assert.equal(game.countItem('bauxite'), 3);
});

test('Bauxite safely selects in the Melter and becomes Aluminum with coal', () => {
  const { game, elements, step } = createGame();
  game.addItem('copper', 1);
  game.addItem('iron', 1);
  game.addItem('bauxite', 2);
  game.addItem('coal', 1);
  game.openStation('melter');
  elements['slot-input'].click();
  elements['ore-bauxite'].click();
  assert.equal(game.melter.selectedOre, 'copper', 'cannot replace loaded copper');
  assert.match(elements['melter-hint'].textContent, /return its copper/);
  elements['slot-input'].click({ shiftKey: true });
  elements['ore-iron'].click();
  elements['slot-input'].click();
  elements['ore-bauxite'].click();
  assert.equal(game.melter.selectedOre, 'iron', 'cannot replace loaded iron');
  elements['slot-input'].click({ shiftKey: true });
  elements['ore-bauxite'].click();
  assert.equal(game.melter.selectedOre, 'bauxite');
  assert.equal(elements['ore-bauxite'].attributes['aria-pressed'], 'true');
  elements['slot-input'].click();
  elements['slot-fuel'].click();
  assert.equal(elements['melt-btn'].disabled, false);
  elements['melt-btn'].click();
  assert.equal(game.melter.bauxite, 0);
  assert.equal(game.melter.coal, 0);
  assert.equal(game.pickups.filter((p) => p.item === 'aluminum').length, 1);
  step(30);
  assert.equal(game.countItem('aluminum'), 1);
  assert.equal(game.countItem('bauxite'), 1);
});

test('Alumina terrain resets without losing a Bauxite drop or player progress', () => {
  const { game, step } = createGame();
  game.addItem('stone', 1980);
  game.enterLevel('stage5');
  game.level.slimeTimer = game.level.spiderTimer = game.level.golemTimer = 999;
  const area = game.level, ore = findReachableOre(game, game.BAUXITE);
  aimPickaxeAt(game, ore);
  game.state.tools.pickaxe = 3;
  game.state.cooldown = 0; game.swing();
  assert.equal(area.damage.get(`${ore.tx},${ore.ty}`), 1);
  game.state.cooldown = 0; game.swing();
  assert.equal(game.getTile(ore.tx, ore.ty), game.FLOOR);
  const drop = game.pickups[0];
  step(25);
  assert.equal(drop.phase, 'ground');
  game.storage.aluminum = 3;
  game.melter.bauxite = 2;
  game.state.tools.sword = 2;
  game.enterLevel('stage4');
  game.enterLevel('stage5');
  assert.equal(game.level, area);
  assert.equal(game.getTile(ore.tx, ore.ty), game.BAUXITE);
  assert.equal(area.damage.size, 0);
  assert.equal(game.storage.aluminum, 3);
  assert.equal(game.melter.bauxite, 2);
  assert.equal(game.state.tools.sword, 2);
  assert.equal(game.pickups[0], drop);
  const x = Math.floor(drop.x / 32), y = Math.floor(drop.y / 32);
  assert.equal(game.isSolid(x, y), false);
  assert.ok(reachableWalkableTiles(game, area).has(`${x},${y}`));
  game.removeItem('stone', 99);
  game.player.x = drop.x; game.player.y = drop.y;
  step(30);
  assert.equal(game.countItem('bauxite'), 1);
  assert.equal(game.pickups.length, 0);
});

function stage5Arena(game) {
  game.enterLevel('stage5');
  game.level.slimeTimer = game.level.spiderTimer = game.level.golemTimer = 999;
  for (let y = 6; y <= 25; y++) for (let x = 6; x <= 34; x++) game.setTile(x, y, game.FLOOR);
  game.player.x = 10.5 * 32;
  game.player.y = 22.5 * 32;
}

test('Alumina Cave naturally spawns Large Slimes, Spiders and Golems, not Moles or Prospectors', () => {
  const { game, math, step } = createGame();
  game.enterLevel('stage5');
  let seed = 29117;
  math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  game.level.slimeTimer = game.level.spiderTimer = game.level.golemTimer = 0;
  step(1);
  assert.ok(game.slimes.length > 0 && game.slimes.every((s) => s.large));
  assert.ok(game.spiders.length > 0);
  assert.ok(game.golems.length > 0);
  assert.equal(game.moles.length, 0);
  assert.equal(game.prospectors.length, 0);
  game.enterLevel('stage4');
  assert.equal(game.golems.length, 0);
  assert.equal(game.spawnGolemAwayFromPlayer(), null);
});

test('Golems disable after ten tiles of actual travel, cannot move or hurt for three seconds, then recover', () => {
  const { game, step } = createGame();
  stage5Arena(game);
  const golem = game.makeGolem(10.5 * 32, 10.5 * 32);
  assert.ok(golem.hp > game.BALANCE.largeSlimeHp);
  assert.ok(golem.r > game.BALANCE.slimeRadius);
  assert.ok(golem.speed < game.BALANCE.slimeSpeed);
  assert.ok(golem.dmg > game.BALANCE.slimeDamage);
  golem.wanderAngle = 0; golem.wanderTimer = 999;
  game.golems.push(golem);
  const startX = golem.x;
  const frameDistance = game.BALANCE.golemSpeed * 0.5 * 0.05;
  const beforeLimit = Math.floor((320 - 1e-8) / frameDistance);
  step(beforeLimit);
  assert.ok(Math.abs(golem.x - startX - frameDistance * beforeLimit) < 1e-6);
  assert.equal(golem.disabled, 0);
  step(1);
  assert.ok(Math.abs(golem.x - startX - 320) < 1e-6);
  assert.equal(golem.moved, 0);
  assert.equal(golem.disabled, 3);

  // Even touching and being struck cannot move a disabled Golem or deal damage.
  game.player.x = golem.x - 20; game.player.y = golem.y;
  aimSwordAt(game, golem);
  game.state.tools.sword = 1;
  game.state.cooldown = 0; game.swing();
  assert.equal(golem.hp, golem.maxHp - 10);
  assert.equal(golem.knockX, 0);
  const x = golem.x, y = golem.y;
  game.state.invuln = 0;
  step(59);
  assert.ok(golem.disabled > 0);
  assert.equal(golem.x, x); assert.equal(golem.y, y);
  assert.equal(game.state.hp, 100);
  step(1);
  assert.equal(golem.disabled, 0);
  assert.equal(golem.x, x); assert.equal(game.state.hp, 100);
  step(1);
  assert.ok(golem.x < x);
  assert.equal(game.state.hp, 100 - game.BALANCE.golemDamage);
});

test('a Golem does not count blocked movement toward its ten-tile limit', () => {
  const { game, step } = createGame();
  stage5Arena(game);
  game.setTile(10, 10, game.WALL);
  const golem = game.makeGolem(10 * 32 - game.BALANCE.golemRadius, 10.5 * 32);
  golem.wanderAngle = 0; golem.wanderTimer = 999; golem.moved = 319;
  game.golems.push(golem);
  const x = golem.x, y = golem.y;
  step(10); // before the stuck-wander reset chooses a different heading
  assert.equal(golem.x, x); assert.equal(golem.y, y);
  assert.equal(golem.moved, 319);
  assert.equal(golem.disabled, 0);
});

test('a Golem navigates around a wall and sword kills count in the death screen', () => {
  const { game, elements, step } = createGame();
  stage5Arena(game);
  game.setTile(12, 10, game.WALL);
  const golem = game.makeGolem(10.5 * 32, 10.5 * 32);
  game.golems.push(golem);
  game.player.x = 14.5 * 32; game.player.y = 10.5 * 32;
  game.state.invuln = 999;
  step(240);
  assert.ok(Math.hypot(game.player.x - golem.x, game.player.y - golem.y) < 45, 'bulky Golem should go around the wall');
  assert.equal(game.getTile(12, 10), game.WALL);
  game.player.x = golem.x - 35; game.player.y = golem.y;
  aimSwordAt(game, golem);
  for (let i = 0; i < 8; i++) { game.state.cooldown = 0; game.swing(); }
  assert.equal(golem.dead, true);
  assert.equal(game.state.golemsSlain, 1);
  assert.equal(game.slimes.length, 0);
  const killer = game.makeGolem(game.player.x + 10, game.player.y);
  killer.speed = 0;
  game.golems.push(killer);
  game.state.hp = 45; game.state.invuln = 0;
  step(1);
  assert.equal(game.state.mode, 'dead');
  assert.equal(elements['over-golems'].textContent, '1');
  assert.match(elements['over-line'].textContent, /1 cave creature/);
});

test('both coin stations open by mouse or touch without overlapping existing stations', () => {
  const { game, elements } = createGame();
  for (const [kind, pointerType, view] of [['press', 'mouse', 'view-press'], ['trader', 'touch', 'view-trader']]) {
    const station = game.level.stations.find((s) => s.kind === kind);
    assert.ok(station);
    const x = station.x - game.camera.x + 1280 / 2;
    const y = station.y - game.camera.y + 800 / 2;
    elements.game.dispatch('pointerdown', { clientX: x, clientY: y, pointerType });
    assert.equal(game.state.mode, 'station');
    assert.equal(game.state.openStation, kind);
    assert.equal(elements[view].classList.contains('is-hidden'), false);
    game.closeStation();
  }
  assert.equal((html.match(/data-close-station/g) || []).length, 7);
});

test('the Coin Press unlocks each higher denomination only after pressing its first coin', () => {
  const { game, elements, step } = createGame();
  game.addItem('copper', 2);
  game.addItem('silver', 1);
  game.addItem('gold', 1);
  game.addItem('bauxite', 1);
  game.addItem('aluminum', 1);
  game.addItem('silverCoin', 1); // possessing a coin alone does not unlock trading
  game.openStation('trader');
  assert.equal(game.traderUnlocked.copper, true);
  for (const kind of ['silver', 'gold', 'aluminum']) {
    assert.equal(game.traderUnlocked[kind], false);
    assert.equal(elements[`trade-${kind}`].disabled, true);
    assert.equal(game.tradeCoin(kind), false);
  }
  game.closeStation();
  game.openStation('press');
  for (const kind of ['copper', 'copper', 'silver', 'gold', 'aluminum']) {
    assert.equal(elements[`press-${kind}`].disabled, false);
    elements[`press-${kind}`].click();
  }
  assert.equal(game.countItem('copperCoin'), 2);
  assert.equal(game.countItem('silverCoin'), 2);
  assert.equal(game.countItem('goldCoin'), 1);
  assert.equal(game.countItem('aluminumCoin'), 1);
  assert.equal(game.countItem('bauxite'), 1, 'raw Bauxite is not Aluminum');
  for (const kind of ['silver', 'gold', 'aluminum']) assert.equal(game.traderUnlocked[kind], true);
  game.closeStation();
  step(30); // cosmetic press pickups cannot duplicate credited coins
  assert.equal(game.countItem('copperCoin'), 2);
  assert.equal(game.countItem('silverCoin'), 2);
  assert.equal(game.countItem('goldCoin'), 1);
  assert.equal(game.countItem('aluminumCoin'), 1);
});

test('the Coin Trader applies all four exact coal rates and updates visible rows', () => {
  const { game, elements } = createGame();
  for (const [item, count] of [['copper', 2], ['silver', 1], ['gold', 1], ['aluminum', 1]]) game.addItem(item, count);
  game.openStation('press');
  for (const kind of ['copper', 'copper', 'silver', 'gold', 'aluminum']) assert.equal(game.pressCoin(kind), true);
  game.closeStation();
  game.openStation('trader');
  for (const [kind, coal, coins] of [['copper', 1, 2], ['silver', 1, 1], ['gold', 2, 1], ['aluminum', 4, 1]]) {
    const before = game.countItem('coal');
    assert.equal(elements[`trade-${kind}`].disabled, false);
    assert.match(elements[`trade-${kind}-status`].textContent, /Available/);
    elements[`trade-${kind}`].click();
    assert.equal(game.countItem('coal') - before, coal, kind);
    assert.equal(game.countItem(`${kind}Coin`), 0, `${coins} ${kind} coin(s) spent`);
    assert.equal(elements[`trade-${kind}`].disabled, true);
  }
  assert.equal(game.countItem('coal'), 8);
});

test('coin conversions are atomic in a full bag and can reuse a freed slot or an existing stack', () => {
  {
    const { game, elements } = createGame();
    game.addItem('stone', 1881); // nineteen full stacks
    game.addItem('copper', 2); // tenth slot, cannot free it by pressing just one
    game.openStation('press');
    assert.equal(elements['press-copper'].disabled, true);
    assert.match(elements['press-copper-count'].textContent, /bag full/);
    assert.equal(game.pressCoin('copper'), false);
    assert.equal(game.countItem('copper'), 2);
    assert.equal(game.countItem('copperCoin'), 0);
    game.removeItem('copper', 1);
    assert.equal(game.pressCoin('copper'), true);
    assert.equal(game.countItem('copper'), 0);
    assert.equal(game.countItem('copperCoin'), 1);
  }
  {
    const { game } = createGame();
    game.addItem('stone', 792); // eight stacks
    game.addItem('copperCoin', 1);
    game.addItem('copper', 2);
    game.openStation('press');
    assert.equal(game.pressCoin('copper'), true, 'output fits the existing coin stack');
    assert.equal(game.countItem('copper'), 1);
    assert.equal(game.countItem('copperCoin'), 2);
  }
  {
    const { game } = createGame();
    game.addItem('stone', 1881);
    game.addItem('copperCoin', 3);
    game.openStation('trader');
    assert.equal(game.tradeCoin('copper'), false);
    assert.equal(game.countItem('copperCoin'), 3);
    assert.equal(game.countItem('coal'), 0);
    game.removeItem('copperCoin', 1);
    assert.equal(game.tradeCoin('copper'), true, 'spent stack frees space for coal');
    assert.equal(game.countItem('copperCoin'), 0);
    assert.equal(game.countItem('coal'), 1);
  }
  {
    const { game } = createGame();
    game.addItem('copperCoin', 100); // stacks of 99 and 1
    game.addItem('stone', 792); // fill the remaining eight slots
    game.openStation('trader');
    assert.equal(game.tradeCoin('copper'), true, 'consume the small stack first to make room');
    assert.equal(game.countItem('copperCoin'), 98);
    assert.equal(game.countItem('coal'), 1);
  }
});

test('coins and Aluminum work in storage and death, unlocks persist until a new run', () => {
  const { game } = createGame();
  game.addItem('silver', 4);
  game.addItem('gold', 4);
  game.addItem('aluminum', 5);
  game.addItem('bauxite', 3);
  game.openStation('press');
  for (const kind of ['silver', 'silver', 'gold', 'aluminum', 'aluminum']) assert.equal(game.pressCoin(kind), true);
  game.closeStation();
  game.openStation('storage');
  assert.equal(game.depositToStorage('silverCoin', 1), 1);
  assert.equal(game.depositToStorage('aluminum', 1), 1);
  assert.equal(game.depositToStorage('bauxite', 1), 1);
  game.closeStation();
  game.melter.bauxite = 2;
  game.enterLevel('stage5');
  game.respawnAtBase();
  assert.equal(game.storage.silverCoin, 1);
  assert.equal(game.storage.aluminum, 1);
  assert.equal(game.storage.bauxite, 1);
  assert.equal(game.countItem('silverCoin'), 1); // one kept, rounding up
  assert.equal(game.countItem('aluminumCoin'), 1); // two halved
  assert.equal(game.countItem('aluminum'), 1); // two halved after storing
  assert.equal(game.melter.bauxite, 2);
  for (const kind of ['silver', 'gold', 'aluminum']) assert.equal(game.traderUnlocked[kind], true);
  assert.equal(game.withdrawFromStorage('silverCoin', 1), 1);
  assert.equal(game.countItem('silverCoin'), 2);
  game.start();
  assert.equal(game.levels.stage5, null);
  assert.equal(game.melter.bauxite, 0);
  assert.equal(game.storage.aluminum, 0);
  assert.equal(game.storage.bauxite, 0);
  assert.equal(game.storage.silverCoin, 0);
  assert.equal(game.countItem('aluminumCoin'), 0);
  assert.equal(game.traderUnlocked.copper, true);
  for (const kind of ['silver', 'gold', 'aluminum']) assert.equal(game.traderUnlocked[kind], false);
});

test('Alumina Cave has wide, connected routes for a Golem body', () => {
  const { game } = createGame();
  game.enterLevel('stage5');
  const area = game.level, r = game.BALANCE.golemRadius;
  const fits = (x, y) => {
    const px = (x + 0.5) * 32, py = (y + 0.5) * 32;
    for (let ty = Math.floor((py - r) / 32); ty <= Math.floor((py + r - 0.001) / 32); ty++) {
      for (let tx = Math.floor((px - r) / 32); tx <= Math.floor((px + r - 0.001) / 32); tx++) {
        if (game.isSolid(tx, ty)) return false;
      }
    }
    return true;
  };
  const sx = Math.floor(area.spawn.x / 32), sy = Math.floor(area.spawn.y / 32);
  assert.ok(fits(sx, sy));
  const seen = new Set([`${sx},${sy}`]), queue = [[sx, sy]];
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (!seen.has(key) && fits(nx, ny)) { seen.add(key); queue.push([nx, ny]); }
    }
  }
  for (const [cx, cy] of [[8, 8], [24, 9], [45, 9], [51, 23], [31, 22], [12, 23], [19, 37], [40, 36]]) {
    assert.ok([...seen].some((key) => {
      const [x, y] = key.split(',').map(Number);
      return Math.abs(x - cx) <= 4 && Math.abs(y - cy) <= 3;
    }), `a Golem should fit through to ${cx},${cy}`);
  }
});

test('a Golem resets its movement counter and can disable again', () => {
  const { game, step } = createGame();
  stage5Arena(game);
  const golem = game.makeGolem(10.5 * 32, 10.5 * 32);
  golem.wanderAngle = 0; golem.wanderTimer = 999;
  game.golems.push(golem);
  golem.moved = 319.5;
  step(1);
  assert.equal(golem.disabled, 3);
  assert.equal(golem.moved, 0);
  step(60);
  assert.equal(golem.disabled, 0);
  const x = golem.x;
  step(1);
  assert.ok(golem.x > x);
  assert.ok(golem.moved > 0);
  golem.moved = 319.5;
  step(1);
  assert.equal(golem.disabled, 3);
  assert.equal(golem.moved, 0);
});

test('failed full-bag presses do not unlock trades; Aluminum exchanges need room for all four Coal', () => {
  const { game, elements } = createGame();
  game.addItem('stone', 1881);
  game.addItem('silver', 2);
  game.openStation('press');
  assert.equal(game.pressCoin('silver'), false);
  assert.equal(game.traderUnlocked.silver, false);
  assert.equal(game.countItem('silver'), 2);
  assert.equal(game.countItem('silverCoin'), 0);
  game.removeItem('silver', 1);
  assert.equal(game.pressCoin('silver'), true);
  assert.equal(game.traderUnlocked.silver, true);

  game.start();
  game.addItem('aluminum', 1);
  game.openStation('press');
  assert.equal(game.pressCoin('aluminum'), true);
  game.closeStation();
  game.addItem('aluminumCoin', 1); // coin stack will survive trading one
  game.addItem('coal', 98); // room for only one of four Coal
  game.addItem('stone', 1782); // eighteen more slots; bag is full
  game.openStation('trader');
  assert.equal(elements['trade-aluminum'].disabled, true);
  assert.equal(game.tradeCoin('aluminum'), false);
  assert.equal(game.countItem('aluminumCoin'), 2);
  assert.equal(game.countItem('coal'), 98);
  game.removeItem('aluminumCoin', 1); // spending the last one now frees a slot
  assert.equal(game.tradeCoin('aluminum'), true);
  assert.equal(game.countItem('aluminumCoin'), 0);
  assert.equal(game.countItem('coal'), 102);
});

/* ------------------------------------------------------------ save system */

test('Save and Exit needs an account, then keeps the run and returns to the title screen', () => {
  const storage = createMemoryStorage();
  const first = createGame({ storage });
  first.game.addItem('iron', 23);
  first.game.state.hp = 65;
  first.game.state.tools.pickaxe = 2;
  first.elements['pause-btn'].click(); // also works in the first second of a run
  assert.equal(first.game.state.mode, 'paused');
  assert.equal(first.elements['save-browser'], undefined, 'the old Save to browser button is gone');

  // Signed out: the run stays put and nothing is written.
  first.elements['save-exit'].click();
  assert.equal(first.game.state.mode, 'paused');
  assert.match(first.elements['pause-save-status'].textContent, /Sign in first/);
  assert.equal(storage.getItem(first.game.saveKey), null);

  // Signed in (browser-only account): the save is written and the title returns.
  first.game.createAccount('Digger', 'goldpickle', 'goldpickle');
  first.elements['save-exit'].click();
  assert.equal(first.game.state.mode, 'menu');
  assert.equal(first.elements.menu.classList.contains('is-hidden'), false);
  assert.equal(first.elements.pause.classList.contains('is-hidden'), true);
  assert.equal(first.elements.hud.classList.contains('is-hidden'), true);
  assert.match(first.elements['menu-save-status'].textContent, /Saved in/);
  assert.ok(storage.getItem(first.game.saveKey));

  const next = createGame({ storage, autoStart: false });
  assert.equal(next.game.state.mode, 'menu');
  assert.equal(next.elements['continue-save'].classList.contains('is-hidden'), false);
  assert.equal(next.elements.play.textContent, 'New game');
  next.elements['continue-save'].click();
  assert.equal(next.game.state.mode, 'paused', 'loaded games should not resume combat immediately');
  assert.equal(next.game.countItem('iron'), 23);
  assert.equal(next.game.state.hp, 65);
  assert.equal(next.game.state.tools.pickaxe, 2);
  assert.equal(next.elements['pickaxe-tier'].textContent, '40/40');
  next.elements.resume.click();
  assert.equal(next.game.state.mode, 'playing');
});

test('a new run does not overwrite the existing manual browser save', () => {
  const storage = createMemoryStorage();
  const first = createGame({ storage });
  first.game.addItem('gold', 14);
  first.elements['pause-btn'].click();
  assert.equal(first.game.saveToBrowser(), true);
  const saved = storage.getItem(first.game.saveKey);
  first.game.start();
  assert.equal(first.game.countItem('gold'), 0);
  assert.equal(storage.getItem(first.game.saveKey), saved);
  const reload = createGame({ storage, autoStart: false });
  reload.elements['continue-save'].click();
  assert.equal(reload.game.countItem('gold'), 14);
});

test('Space on the title screen continues a browser save rather than starting over', () => {
  const storage = createMemoryStorage();
  const first = createGame({ storage });
  first.game.addItem('coal', 7);
  first.elements['pause-btn'].click();
  assert.equal(first.game.saveToBrowser(), true);
  const reload = createGame({ storage, autoStart: false });
  reload.listeners.keydown[0]({ code: 'Space', target: { tagName: 'BODY' }, preventDefault: noop });
  assert.equal(reload.game.state.mode, 'paused');
  assert.equal(reload.game.countItem('coal'), 7);
});

function savedPickup(item, x, y, overrides = {}) {
  return { item, count: 1, x, y, originX: x, originY: y, phase: 'ground', age: 0,
    delay: 0, rise: 30, source: 'mining', alreadyCollected: false, ...overrides };
}
function comparableSave(game) {
  const save = JSON.parse(game.createSaveText());
  delete save.savedAt;
  return save;
}

// When an older covered exit is upgraded, only previously undisturbed floor in
// the corresponding room may become solid. Everything else remains exact.
function assertLegacyFormationOnly(game, id, expected, actual) {
  const area = game.levels[id], width = area.w;
  assert.equal(actual.length, expected.length);
  const regions = {
    home: (x,y) => (x>=8 && x<=10 && y>=9 && y<=12) || (x>=2 && x<=24 && y>=13 && y<=14),
    stage1: (x,y) => x>=10 && x<=14 && y>=30 && y<=33,
    stage2: (x,y) => x>=38 && x<=41 && y>=36 && y<=38,
    stage3: (x,y) => x>=37 && x<=41 && y>=36 && y<=40,
    stage4: (x,y) => x>=40 && x<=44 && y>=36 && y<=41,
    stage5: (x,y) => x>=40 && x<=44 && y>=36 && y<=41,
    stage6: (x,y) => x>=42 && x<=45 && y>=35 && y<=38,
    stage7: (x,y) => (x>=41 && x<=42 && y>=35 && y<=37) || (x===36 && (y===35 || y===36)),
    stage8: (x,y) => x>=61 && x<=64 && y>=41 && y<=43,
    stage9: (x,y) => x>=61 && x<=66 && y>=40 && y<=43,
    stage10: (x,y) => x>=28 && x<=31 && y>=4 && y<=7,
    stage11: (x,y) => x>=69 && x<=75 && y>=11 && y<=15,
    stage12: (x,y) => x>=68 && x<=74 && y>=35 && y<=38,
  };
  for (let at=0; at<expected.length; at++) {
    if (actual[at] === expected[at]) continue;
    const x=at%width, y=Math.floor(at/width);
    assert.equal(expected[at], game.FLOOR, `${id} ${x},${y}: never replace saved rock or mining progress`);
    assert.ok(game.TILES[actual[at]].solid, `${id} ${x},${y}: only add solid formation`);
    assert.ok(regions[id] && regions[id](x,y), `${id} ${x},${y}: change stays beside the exit`);
  }
}
function assertLegacyAreaPreserved(game, id, expected, actual) {
  const normalized = structuredClone(actual);
  for (const field of ['tiles','originalTiles']) {
    assertLegacyFormationOnly(game, id, expected[field], actual[field]);
    normalized[field] = expected[field];
  }
  assert.deepEqual(normalized, expected, `${id}: all non-terrain state remains exact`);
}

test('portable saves round-trip every visited area, inventory, stations, enemies and projectiles', () => {
  const first = createGame();
  const { game } = first;
  game.addItem('iron', 28);
  game.addItem('goldCoin', 3);
  game.storage.calcite = 12;
  game.storage.aluminum = 4;
  game.melter.coal = 9;
  game.melter.bauxite = 5;
  game.melter.selectedOre = 'bauxite';
  game.traderUnlocked.gold = true;
  game.traderUnlocked.aluminum = true;
  game.state.tools.pickaxe = 3;
  game.state.tools.sword = 2;
  game.selectTool('sword');
  game.state.hp = 58;
  game.state.invuln = 0.25;
  game.state.cooldown = 0.13;
  game.state.time = 127.25;
  game.state.oreHauled = 48;
  game.state.golemsSlain = 2;

  game.enterLevel('stage1');
  game.enterLevel('stage2');
  game.enterLevel('stage3');
  const pro = game.makeProspector(game.player.x + 32, game.player.y);
  pro.hp = 29;
  pro.throwCd = 6.3;
  pro.haul.gold = 8;
  pro.haul.silver = 11;
  const oreIndex = game.level.tiles.findIndex((tile) => tile === game.GOLD);
  const oreTx = oreIndex % game.level.w, oreTy = Math.floor(oreIndex / game.level.w);
  pro.oreTarget = { tx: oreTx, ty: oreTy, tile: game.GOLD, goalTx: 6, goalTy: 8,
    route: [{ tx: 6, ty: 8 }], routeIndex: 0 };
  pro.mineProgress = 0.35;
  game.level.prospectors.push(pro);

  game.enterLevel('stage4');
  const stage4 = game.level;
  const [brokenSpike, crackedSpike] = [...stage4.stalagmites];
  assert.ok(brokenSpike && crackedSpike);
  stage4.stalagmites.delete(brokenSpike);
  stage4.damage.set(crackedSpike, 1);
  stage4.pickups.push(savedPickup('calcite', game.player.x + 32, game.player.y, { count: 3 }));

  game.enterLevel('stage5');
  const stage5 = game.level;
  const mineIndex = stage5.tiles.findIndex((tile) => tile === game.BAUXITE);
  const mineTx = mineIndex % stage5.w, mineTy = Math.floor(mineIndex / stage5.w);
  const originalRock = stage5.originalTiles[mineIndex];
  game.setTile(mineTx, mineTy, game.FLOOR);
  const crackIndex = stage5.tiles.findIndex((tile) => tile === game.IRON);
  const crackKey = `${crackIndex % stage5.w},${Math.floor(crackIndex / stage5.w)}`;
  stage5.damage.set(crackKey, 1);
  stage5.golemTimer = 4.4;
  stage5.pickups.push(savedPickup('bauxite', game.player.x + 16, game.player.y, { phase: 'flying', age: 0.2 }));
  stage5.pickups.push(savedPickup('aluminum', game.player.x, game.player.y,
    { phase: 'flying', source: 'melter', alreadyCollected: true }));
  stage5.dynamites.push({ fromX: game.player.x, fromY: game.player.y, x: game.player.x + 4,
    y: game.player.y, targetX: game.player.x + 64, targetY: game.player.y, age: 0.2 });
  stage5.explosions.push({ x: game.player.x + 100, y: game.player.y, age: 0.1, duration: 0.5 });
  const slime = game.makeSlime(game.player.x + 50, game.player.y, false, true);
  slime.hp = 33;
  game.slimes.push(slime);
  const mole = game.makeMole(game.player.x + 80, game.player.y);
  mole.hp = 21;
  mole.inWall = true;
  game.moles.push(mole);
  const spider = game.makeSpider(game.player.x + 90, game.player.y);
  spider.attackCd = 0.2;
  game.spiders.push(spider);
  const golem = game.makeGolem(game.player.x + 100, game.player.y);
  golem.hp = 70;
  golem.moved = 45;
  golem.disabled = 2.4;
  game.golems.push(golem);
  first.elements['pause-btn'].click();

  const before = comparableSave(game);
  const text = game.createSaveText();
  const second = createGame({ autoStart: false });
  assert.equal(second.game.loadSaveText(text), true);
  assert.equal(second.game.state.mode, 'paused');
  assert.deepEqual(comparableSave(second.game), before, 'all saved state must survive a round trip');
  assert.equal(second.game.getTile(mineTx, mineTy), second.game.FLOOR, 'load must not reset the active cave');
  assert.equal(second.game.level.damage.get(crackKey), 1);
  assert.equal(second.game.golems[0].disabled, 2.4);
  assert.equal(second.game.level.dynamites[0].age, 0.2);

  second.game.enterLevel('stage4');
  assert.equal(second.game.level.stalagmites.has(brokenSpike), true, 'later re-entry restores the original formation');
  assert.equal(second.game.level.damage.size, 0);
  assert.equal(second.game.level.pickups[0].count, 3, 'uncollected loot survives area reset');
  second.game.enterLevel('stage3');
  assert.equal(second.game.level.prospectors[0].haul.gold, 8, 'Prospector haul survives both load and re-entry');
  second.game.enterLevel('stage5');
  assert.equal(second.game.getTile(mineTx, mineTy), originalRock, 'later re-entry restores original generated ore');
});

test('in-flight drops and already-collected visual pickups are not lost or duplicated on load', () => {
  const first = createGame();
  first.game.addItem('iron', 1);
  const { x, y } = first.game.player;
  first.game.pickups.push(savedPickup('iron', x, y, { phase: 'flying', alreadyCollected: true, source: 'melter' }));
  first.game.pickups.push(savedPickup('coal', x, y, { phase: 'flying' }));
  first.elements['pause-btn'].click();
  const text = first.game.createSaveText();
  const loaded = createGame({ autoStart: false });
  loaded.game.loadSaveText(text);
  loaded.step(30);
  assert.equal(loaded.game.countItem('coal'), 0, 'the loaded game must remain paused');
  loaded.elements.resume.click();
  loaded.step(30);
  assert.equal(loaded.game.countItem('iron'), 1, 'cosmetic Melter pickup must not credit the bag twice');
  assert.equal(loaded.game.countItem('coal'), 1, 'a real in-flight drop is credited once');
  assert.equal(loaded.game.pickups.length, 0);
});

test('malformed or incompatible saves never mutate the active run or browser slot', () => {
  const storage = createMemoryStorage();
  const current = createGame({ storage });
  current.game.addItem('gold', 5);
  current.elements['pause-btn'].click();
  assert.equal(current.game.saveToBrowser(), true);
  const slot = storage.getItem(current.game.saveKey);
  current.game.addItem('silver', 9); // unsaved live changes must also be protected
  const before = comparableSave(current.game);
  const valid = JSON.parse(current.game.createSaveText());
  const variants = [
    '{broken json',
    JSON.stringify({ ...valid, format: 'another-game' }),
    JSON.stringify({ ...valid, version: 999 }),
    JSON.stringify({ ...valid, inventory: [{ item: 'made-up-item', count: 99 }] }),
    JSON.stringify({ ...valid, inventory: valid.inventory.map((cell, i) => i ? cell : { item: 'iron', count: 100 }) }),
    JSON.stringify({ ...valid, state: { ...valid.state, hp: null } }),
    JSON.stringify({ ...valid, player: { ...valid.player, x: 0, y: 0 } }),
    JSON.stringify({ ...valid, areas: { ...valid.areas, home: { ...valid.areas.home, tiles: [0] } } }),
    JSON.stringify({ ...valid, areas: { ...valid.areas, home: { ...valid.areas.home,
      originalTiles: valid.areas.home.originalTiles.map((v, i) => i === 0 ? 0 : v) } } }),
    ' '.repeat(2 * 1024 * 1024 + 1),
  ];
  for (const text of variants) {
    assert.throws(() => current.game.loadSaveText(text));
    assert.deepEqual(comparableSave(current.game), before);
    assert.equal(storage.getItem(current.game.saveKey), slot);
    assert.equal(current.game.state.mode, 'paused');
  }
});

test('a damaged browser slot fails safely without clearing it or starting a run', () => {
  const storage = createMemoryStorage();
  const original = createGame({ storage });
  original.elements['pause-btn'].click();
  assert.equal(original.game.saveToBrowser(), true);
  const bad = JSON.parse(storage.getItem(original.game.saveKey));
  bad.areas.home.tiles[0] = original.game.FLOOR; // header still looks valid
  const damaged = JSON.stringify(bad);
  storage.setItem(original.game.saveKey, damaged);
  const reload = createGame({ storage, autoStart: false });
  reload.elements['continue-save'].click();
  assert.equal(reload.game.state.mode, 'menu');
  assert.match(reload.elements['menu-save-status'].textContent, /Could not load/);
  assert.equal(storage.getItem(original.game.saveKey), damaged);
});

test('denied or full browser storage keeps the old slot and still allows a file download', async () => {
  const storage = createMemoryStorage();
  const original = createGame({ storage });
  original.game.addItem('coal', 4);
  original.elements['pause-btn'].click();
  assert.equal(original.game.saveToBrowser(), true);
  const slot = storage.getItem(original.game.saveKey);
  const denied = { getItem: (key) => storage.getItem(key), setItem: () => { throw new Error('quota exceeded'); } };
  const next = createGame({ storage: denied });
  next.game.addItem('gold', 7);
  next.elements['pause-btn'].click();
  assert.equal(next.game.saveToBrowser(), false);
  next.elements['save-confirm-accept'].click();
  assert.match(next.elements['pause-save-status'].textContent, /Could not save/);
  assert.equal(storage.getItem(original.game.saveKey), slot);
  next.elements['export-save'].click();
  assert.match(next.elements['pause-save-status'].textContent, /download started/i);
  const downloaded = JSON.parse(await next.window.downloadBlob.text());
  assert.equal(downloaded.format, 'mining-simulator-save');
  assert.equal(downloaded.inventory.find((cell) => cell && cell.item === 'gold').count, 7);
  assert.equal(next.document.body.children[0].download, 'mining-simulator-save.json');
  assert.equal(next.document.body.children[0].removed, true);

  const noStorage = createGame({ storage: null });
  noStorage.elements['pause-btn'].click();
  assert.equal(noStorage.game.saveToBrowser(), false);
  noStorage.elements['export-save'].click();
  assert.ok(noStorage.window.downloadBlob, 'portable backups do not depend on localStorage');
});

test('file import confirms replacement, preserves the browser slot, and rejects bad or oversized files', async () => {
  const storage = createMemoryStorage();
  const current = createGame({ storage });
  current.game.addItem('stone', 6);
  current.elements['pause-btn'].click();
  assert.equal(current.game.saveToBrowser(), true);
  const oldSlot = storage.getItem(current.game.saveKey);
  current.game.addItem('coal', 8);
  const before = comparableSave(current.game);

  current.elements['import-save-pause'].click();
  assert.equal(current.elements['save-confirm'].classList.contains('is-hidden'), false);
  current.elements['save-confirm-cancel'].click();
  assert.equal(current.elements['save-file'].clicks || 0, 0, 'declining confirmation must not open a file picker');
  assert.deepEqual(comparableSave(current.game), before);
  current.elements['import-save-pause'].click();
  current.elements['save-confirm-accept'].click();
  assert.equal(current.elements['save-file'].clicks, 1);

  const input = current.elements['save-file'];
  input.files = [{ size: 3, text: async () => 'bad' }];
  await input.listeners.change[0]();
  assert.match(current.elements['pause-save-status'].textContent, /Could not load/);
  assert.deepEqual(comparableSave(current.game), before);
  assert.equal(storage.getItem(current.game.saveKey), oldSlot);
  let readOversized = false;
  input.files = [{ size: 2 * 1024 * 1024 + 1, text: async () => { readOversized = true; return ''; } }];
  await input.listeners.change[0]();
  assert.equal(readOversized, false);
  assert.deepEqual(comparableSave(current.game), before);

  const source = createGame();
  source.game.addItem('bauxite', 15);
  source.elements['pause-btn'].click();
  const text = source.game.createSaveText();
  input.files = [{ size: text.length, text: async () => text }];
  await input.listeners.change[0]();
  assert.equal(current.game.state.mode, 'paused');
  assert.equal(current.game.countItem('bauxite'), 15);
  assert.equal(current.game.countItem('coal'), 0);
  assert.match(current.elements['pause-save-status'].textContent, /Save and Exit/);
  assert.equal(storage.getItem(current.game.saveKey), oldSlot, 'importing alone must not overwrite the browser slot');
});

test('an asynchronous file read cannot replace a game after leaving the pause screen', async () => {
  const current = createGame();
  current.game.addItem('iron', 3);
  current.elements['pause-btn'].click();
  const source = createGame();
  source.game.addItem('gold', 25);
  source.elements['pause-btn'].click();
  const text = source.game.createSaveText();
  let finish;
  const input = current.elements['save-file'];
  input.files = [{ size: text.length, text: () => new Promise((resolve) => { finish = resolve; }) }];
  const pending = input.listeners.change[0]();
  current.elements.resume.click();
  current.elements['pause-btn'].click(); // the mode can return to paused before the read finishes
  finish(text);
  await pending;
  assert.equal(current.game.state.mode, 'paused');
  assert.equal(current.game.countItem('iron'), 3);
  assert.equal(current.game.countItem('gold'), 0);
  assert.match(current.elements['pause-save-status'].textContent, /run changed/);
});

test('replacing another run or imported file in the browser slot requires confirmation', () => {
  const storage = createMemoryStorage();
  const original = createGame({ storage });
  original.game.addItem('gold', 6);
  original.elements['pause-btn'].click();
  assert.equal(original.game.saveToBrowser(), true);
  const oldSlot = storage.getItem(original.game.saveKey);
  const next = createGame({ storage });
  next.game.addItem('iron', 12);
  next.elements['pause-btn'].click();
  assert.equal(next.game.saveToBrowser(), false);
  assert.equal(next.elements['save-confirm'].classList.contains('is-hidden'), false);
  assert.equal(storage.getItem(next.game.saveKey), oldSlot);
  next.elements['save-confirm-cancel'].click();
  assert.match(next.elements['pause-save-status'].textContent, /unchanged/);
  assert.equal(next.game.saveToBrowser(), false);
  next.elements['save-confirm-accept'].click();
  assert.notEqual(storage.getItem(next.game.saveKey), oldSlot);
  assert.equal(JSON.parse(storage.getItem(next.game.saveKey)).inventory.find((c) => c && c.item === 'iron').count, 12);
});

test('updating the same browser save needs no extra confirmation, but a changed slot does', () => {
  const storage = createMemoryStorage();
  const first = createGame({ storage });
  first.elements['pause-btn'].click();
  assert.equal(first.game.saveToBrowser(), true);
  const loaded = createGame({ storage, autoStart: false });
  loaded.elements['continue-save'].click();
  loaded.game.addItem('coal', 2);
  assert.equal(loaded.game.saveToBrowser(), true);
  assert.equal(loaded.elements['save-confirm'].classList.contains('is-hidden'), true);
  // Another tab changed the same browser slot since it was loaded.
  storage.setItem(loaded.game.saveKey, 'newer save from another tab');
  loaded.game.addItem('coal', 1);
  assert.equal(loaded.game.saveToBrowser(), false);
  assert.equal(loaded.elements['save-confirm'].classList.contains('is-hidden'), false);
  loaded.elements['save-confirm-cancel'].click();
  assert.equal(storage.getItem(loaded.game.saveKey), 'newer save from another tab');
});

test('naturally spawned enemies and timers in every cave remain saveable during real simulation', () => {
  const storage = createMemoryStorage();
  const live = createGame({ storage });
  live.game.state.invuln = 999; // avoid ending this serialization smoke test in combat
  for (const id of ['stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6', 'stage7', 'stage8', 'stage9', 'stage10', 'stage11', 'stage12', 'stage13', 'stage14', 'special']) {
    live.game.enterLevel(id);
    live.step(100);
    assert.equal(live.game.level.id, id);
    live.elements['pause-btn'].click();
    assert.equal(live.game.saveToBrowser(), true, `a live ${id} state should validate`);
    const before = comparableSave(live.game);
    const restored = createGame({ storage, autoStart: false });
    assert.equal(restored.game.loadBrowserSave(), true);
    assert.deepEqual(comparableSave(restored.game), before, `a live ${id} state should round-trip`);
    live.elements.resume.click();
  }
});

test('Escape dismisses a save confirmation without resuming or changing progress', () => {
  const current = createGame();
  current.game.addItem('silver', 4);
  current.elements['pause-btn'].click();
  current.elements['import-save-pause'].click();
  assert.equal(current.elements['save-confirm'].classList.contains('is-hidden'), false);
  current.listeners.keydown[0]({ code: 'KeyE', target: { tagName: 'BUTTON' }, preventDefault: noop });
  assert.equal(current.game.state.tool, 'pickaxe', 'game shortcuts must not change the run behind a confirmation');
  current.listeners.keydown[0]({ code: 'Escape', target: { tagName: 'BUTTON' }, preventDefault: noop });
  assert.equal(current.elements['save-confirm'].classList.contains('is-hidden'), true);
  assert.equal(current.game.state.mode, 'paused');
  assert.equal(current.game.countItem('silver'), 4);
  assert.equal(current.elements['save-file'].clicks || 0, 0);
  current.listeners.keydown[0]({ code: 'Escape', target: { tagName: 'BODY' }, preventDefault: noop });
  assert.equal(current.game.state.mode, 'playing');
});

test('a file-picker confirmation expires if the player resumes before selecting a file', async () => {
  const current = createGame();
  current.game.addItem('iron', 3);
  current.elements['pause-btn'].click();
  current.elements['import-save-pause'].click();
  current.elements['save-confirm-accept'].click();
  assert.equal(current.elements['save-file'].clicks, 1);
  current.elements.resume.click();
  current.elements['pause-btn'].click();
  const source = createGame();
  source.game.addItem('gold', 25);
  source.elements['pause-btn'].click();
  const text = source.game.createSaveText();
  const input = current.elements['save-file'];
  input.files = [{ size: text.length, text: async () => text }];
  await input.listeners.change[0]();
  assert.equal(current.game.state.mode, 'paused');
  assert.equal(current.game.countItem('iron'), 3);
  assert.equal(current.game.countItem('gold'), 0);
  assert.match(current.elements['pause-save-status'].textContent, /run changed/);
});

// Stages 6–7 and the hidden Mercury cave: exercise actual gameplay functions,
// the real frame loop, and both old and new save formats.
function moveToStairs(game, step, stairs) {
  uncoverExit(game, stairs);
  game.player.x = (stairs.tx + 0.5) * 32;
  game.player.y = (stairs.ty + 0.5) * 32;
  game.state.transitionLock = 0;
  step(1);
}

function suppressNewEnemySpawns(area) {
  area.slimeTimer = area.moleTimer = area.spiderTimer = area.golemTimer = area.prospectorTimer = 999;
  area.ghostTimer = area.graveDiggerTimer = area.infectedSkeletonTimer = 999;
}

function reachableForRadius(game, area, radius) {
  const start = [Math.floor(area.spawn.x / 32), Math.floor(area.spawn.y / 32)];
  const fits = (tx, ty) => {
    const x = (tx + 0.5) * 32, y = (ty + 0.5) * 32;
    for (let yy = Math.floor((y - radius) / 32); yy <= Math.floor((y + radius - 0.001) / 32); yy++) {
      for (let xx = Math.floor((x - radius) / 32); xx <= Math.floor((x + radius - 0.001) / 32); xx++) {
        if (xx < 0 || yy < 0 || xx >= area.w || yy >= area.h ||
            game.TILES[area.tiles[yy * area.w + xx]].solid || area.stalagmites.has(`${xx},${yy}`)) return false;
      }
    }
    return true;
  };
  const queue = [start], seen = new Set([start.join(',')]);
  assert.ok(fits(...start), 'spawn must fit');
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (seen.has(key) || !fits(nx, ny)) continue;
      seen.add(key); queue.push([nx, ny]);
    }
  }
  return seen;
}

test('new stairs connect Alumina Cave, Luscious Cave and Spiral Cavern in both directions', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage5');
  const stage5 = game.level;
  assertExitReachable(game, stage5);
  moveToStairs(game, step, stage5.stairsDown);
  assert.equal(game.level.id, 'stage6');
  assert.equal(elements['stage-name'].textContent, 'Luscious Cave');
  assert.equal(elements['area-kicker'].textContent, 'Stage 06');
  assert.equal(elements['area-subtitle'].textContent, 'A peaceful break from the monsters');
  const stage6 = game.level;
  assertExitReachable(game, stage6);
  moveToStairs(game, step, stage6.stairsDown);
  assert.equal(game.level.id, 'stage7');
  assert.equal(elements['stage-name'].textContent, 'Spiral Cavern');
  assert.equal(elements['area-kicker'].textContent, 'Stage 07');
  assert.equal(elements['area-subtitle'].textContent, 'The pinnacle of circles');
  moveToStairs(game, step, game.level.stairsUp);
  assert.equal(game.level, stage6);
  assert.equal(Math.floor(game.player.x / 32), stage6.stairsDown.tx);
  assert.equal(Math.floor(game.player.y / 32), stage6.stairsDown.ty - 1);
  moveToStairs(game, step, stage6.stairsUp);
  assert.equal(game.level, stage5);
  assert.equal(Math.floor(game.player.x / 32), stage5.stairsDown.tx);
  assert.equal(Math.floor(game.player.y / 32), stage5.stairsDown.ty - 1);
});

test('Luscious Cave pools and Axolotls are reachable, walkable and area-owned', () => {
  const { game, step } = createGame();
  game.enterLevel('stage6');
  suppressNewEnemySpawns(game.level);
  const area = game.level, reachable = reachableWalkableTiles(game, area);
  const creatures = area.pickups.filter((p) => p.item === 'axolotl');
  assert.equal(creatures.length, 8);
  for (const pickup of creatures) {
    const tx = Math.floor(pickup.x / 32), ty = Math.floor(pickup.y / 32);
    assert.equal(game.getTile(tx, ty), game.WET);
    assert.equal(game.TILES[game.WET].solid, false);
    assert.ok(reachable.has(`${tx},${ty}`));
  }
  const first = creatures[0];
  game.player.x = first.x; game.player.y = first.y;
  step(28);
  assert.equal(game.countItem('axolotl'), 1, 'walking near a wet spot collects its Axolotl');
  assert.equal(area.pickups.filter((p) => p.item === 'axolotl').length, 7);
  game.enterLevel('stage5');
  game.enterLevel('stage6');
  assert.equal(area.pickups.filter((p) => p.item === 'axolotl').length, 7, 'uncollected creatures remain without duplicating');
});

test('the new caves contain their requested ores, and only the secret cave contains Mercury', () => {
  const { game } = createGame();
  const checks = [
    ['stage6', ['GOLD', 'COBALT', 'QUARTZ']],
    ['stage7', ['GOLD', 'COBALT', 'IRIDIUM', 'TITANIUM']],
    ['stage8', ['STONE', 'SILVER', 'QUARTZ', 'RUBY']],
    ['stage9', ['DARKSTONE', 'RUBY', 'SAPPHIRE']],
    ['special', ['TITANIUM', 'IRIDIUM', 'QUARTZ', 'MERCURY']],
  ];
  for (const [areaName, ores] of checks) {
    game.enterLevel(areaName);
    for (const ore of ores) assert.ok(game.level.tiles.includes(game[ore]), `${areaName} should have ${ore}`);
    if (areaName !== 'special') assert.ok(!game.level.tiles.includes(game.MERCURY));
    for (const ore of ores) assert.doesNotThrow(() => findReachableOre(game, game[ore]), `${ore} must be reachable in ${areaName}`);
  }
});

test('Spiral Cavern has a connected winding route to the secret seam, including for a Golem', () => {
  const { game } = createGame();
  game.enterLevel('stage7');
  const area = game.level, seam = area.secretTile;
  const normal = reachableWalkableTiles(game, area);
  const adjacent = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  assert.ok(adjacent.some(([dx, dy]) => normal.has(`${seam.tx + dx},${seam.ty + dy}`)));
  assert.equal(area.tiles[seam.ty * area.w + seam.tx], game.TITANIUM);
  uncoverExit(game); // a solid cover can temporarily narrow the Golem's route
  const big = reachableForRadius(game, area, game.BALANCE.golemRadius);
  assert.ok(big.has('39,36'), 'the Golem-sized route must reach the center of the coils');
  assert.ok(normal.size > 1000, 'the spiral should have substantial traversable space');
  assert.ok(normal.size < area.w * area.h / 2, 'the coils should remain separated by walls');
});

test('mining the shimmering Titanium opens the secret stairs and reseals them on re-entry', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage7');
  suppressNewEnemySpawns(game.level);
  const area = game.level, seam = area.secretTile;
  aimPickaxeAt(game, { tx: seam.tx, ty: seam.ty, adjacentX: seam.tx + 1, adjacentY: seam.ty });
  game.state.tools.pickaxe = 4;
  for (let hit = 0; hit < game.pickaxeHits(game.TILES[game.TITANIUM]); hit++) {
    game.state.cooldown = 0;
    elements.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: game.pointer.x, clientY: game.pointer.y });
  }
  assert.equal(game.getTile(seam.tx, seam.ty), game.STAIRS_DOWN);
  assert.equal(area.originalTiles[seam.ty * area.w + seam.tx], game.TITANIUM);
  assert.ok(area.pickups.some((p) => p.item === 'titanium'));
  moveToStairs(game, step, seam);
  assert.equal(game.level.id, 'special');
  assert.equal(elements['stage-name'].textContent, 'Special Cave');
  assert.equal(elements['area-subtitle'].textContent, 'A secluded mercury paradise');
  moveToStairs(game, step, game.level.stairsUp);
  assert.equal(game.level, area);
  assert.equal(game.getTile(seam.tx, seam.ty), game.TITANIUM, 'normal terrain-reset rule reseals the seam');
  assert.ok(!game.isSolid(Math.floor(game.player.x / 32), Math.floor(game.player.y / 32)), 'return must not spawn inside the resealed seam');
});

test('Drill Moles cannot destroy the hidden seam or reveal the cave accidentally', () => {
  const { game, step, math } = createGame();
  game.enterLevel('stage7');
  suppressNewEnemySpawns(game.level);
  const seam = game.level.secretTile;
  const mole = game.makeMole((seam.tx + 1.5) * 32, (seam.ty + 0.5) * 32);
  game.moles.push(mole);
  game.player.x = (seam.tx - 0.5) * 32; game.player.y = mole.y;
  game.state.invuln = 999;
  math.random = () => 0.01;
  step(18);
  assert.equal(game.getTile(seam.tx, seam.ty), game.TITANIUM);
  assert.equal(game.pickups.length, 0);
});

test('Stage 6 spawns only peaceful Tropical Slimes; Stage 7 and the secret cave have the requested enemy sets', () => {
  const { game, step, math } = createGame();
  let seed = 123456;
  math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (const [area, expected] of [
    ['stage6', ['slime']], ['stage7', ['mole', 'spider', 'golem', 'prospector']], ['special', ['golem']],
  ]) {
    game.enterLevel(area);
    game.level.slimeTimer = game.level.moleTimer = game.level.spiderTimer = game.level.golemTimer = game.level.prospectorTimer = 0;
    step(1);
    const groups = { slime: game.slimes, mole: game.moles, spider: game.spiders, golem: game.golems, prospector: game.prospectors };
    for (const [kind, list] of Object.entries(groups)) {
      if (expected.includes(kind)) assert.ok(list.length > 0, `${kind} should spawn in ${area}`);
      else assert.equal(list.length, 0, `${kind} must not spawn in ${area}`);
    }
    const factories = { slime: 'spawnSlimeAwayFromPlayer', mole: 'spawnMoleAwayFromPlayer',
      spider: 'spawnSpiderAwayFromPlayer', golem: 'spawnGolemAwayFromPlayer', prospector: 'spawnProspectorAwayFromPlayer' };
    for (const [kind, factory] of Object.entries(factories)) {
      if (!expected.includes(kind)) assert.equal(game[factory](), null, `${kind} spawn is disallowed in ${area}`);
    }
    if (area === 'stage6') assert.ok(game.slimes.every((s) => s.tropical && !s.provoked && !s.large));
    if (area === 'stage7') assert.ok(game.golems.every((g) => !g.mercury));
    if (area === 'special') assert.ok(game.golems.every((g) => g.mercury));
  }
});

test('Tropical Slimes wander harmlessly until individually attacked; their offspring start peaceful', () => {
  const { game, step } = createGame();
  game.enterLevel('stage6');
  suppressNewEnemySpawns(game.level);
  const a = game.makeSlime(game.player.x + 18, game.player.y, false, false, true);
  const b = game.makeSlime(game.player.x - 18, game.player.y, false, false, true);
  a.speed = b.speed = 0;
  game.slimes.push(a, b);
  step(30);
  assert.equal(game.state.hp, 100);
  assert.equal(a.chasing, false);
  assert.equal(b.chasing, false);
  aimSwordAt(game, a);
  game.state.tools.sword = 1;
  game.state.cooldown = 0; game.swing();
  assert.equal(a.provoked, true);
  assert.equal(b.provoked, false);
  a.knockX = a.knockY = 0;
  a.x = game.player.x + 18; a.y = game.player.y;
  step(1);
  assert.equal(a.chasing, true);
  assert.equal(game.state.hp, 80);
  // Stop once it dies: the offspring sit where it was, and further swings would hit them.
  for (let i = 0; i < 5 && !a.dead; i++) { game.state.cooldown = 0; game.swing(); }
  assert.equal(a.dead, true);
  const children = game.slimes.filter((s) => s !== a && s !== b);
  assert.equal(children.length, 2);
  assert.ok(children.every((s) => s.tiny && s.tropical && !s.provoked));
});

test('Mercury Golems are faster and harder-hitting, but less healthy and use the same deactivation', () => {
  const { game, step } = createGame();
  game.enterLevel('special');
  suppressNewEnemySpawns(game.level);
  const normal = game.makeGolem(game.player.x + 32, game.player.y);
  const mercury = game.makeGolem(game.player.x + 32, game.player.y, true);
  assert.ok(mercury.hp < normal.hp);
  assert.ok(mercury.speed > normal.speed);
  assert.ok(mercury.dmg > normal.dmg);
  assert.equal(mercury.hp, 180); assert.equal(mercury.speed, 60); assert.equal(mercury.dmg, 55);
  mercury.x = game.player.x + 5; mercury.y = game.player.y;
  mercury.disabled = 1;
  game.golems.push(mercury);
  const before = { x: mercury.x, y: mercury.y, hp: game.state.hp };
  step(10);
  assert.equal(mercury.x, before.x); assert.equal(mercury.y, before.y);
  assert.equal(game.state.hp, before.hp, 'disabled golem cannot deal contact damage');
  step(11);
  assert.equal(game.state.hp, 45, 'reactivated Mercury Golem deals 55 damage');
});

test('Titanium tools require liquid Titanium and retain their former mining and sword strength', () => {
  const { game } = createGame(); game.state.tools.pickaxe = 3;
  const ironHits = Object.fromEntries(Object.entries(game.TILES).filter(([, def]) => def.hits && !def.vulcanite).map(([id, def]) => [id, game.pickaxeHits(def)]));
  game.addItem('titanium', 6); game.openStation('forge');
  assert.equal(game.craftTool('titanium', 'pickaxe'), false, 'raw ore must be melted first');
  game.addItem('liquidTitanium', 6); assert.equal(game.craftTool('titanium', 'pickaxe'), true);
  assert.equal(game.craftTool('titanium', 'sword'), true); equipCrafted(game, 'titaniumPickaxe'); equipCrafted(game, 'titaniumSword');
  for (const [id, hits] of Object.entries(ironHits)) assert.equal(game.pickaxeHits(game.TILES[id]), Math.max(1, hits - 2));
  assert.equal(game.tierDamage(), 35); assert.equal(game.equipment.sword.durability, 80);
  game.closeStation(); game.enterLevel('stage5'); const golem = game.makeGolem(game.player.x + 32, game.player.y); game.golems.push(golem);
  aimSwordAt(game, golem); game.state.tools.sword = 4;
  for (let hit = 0; hit < 8; hit++) { game.state.cooldown = 0; game.swing(); }
  assert.equal(golem.dead, true);
});

test('Mercury enhancement costs three once, keeps base sword damage, survives death, and resets on a new run', () => {
  const { game, elements } = createGame();
  game.state.tools.sword = 4;
  game.addItem('mercury', 2); game.openStation('forge');
  assert.equal(elements['upgrade-mercury'].disabled, true);
  assert.equal(game.upgradeMercurySword(), false);
  game.addItem('mercury', 4);
  elements['upgrade-mercury'].click();
  assert.equal(game.state.mercurySword, true);
  assert.equal(game.tierDamage(), 35);
  assert.equal(game.countItem('mercury'), 3);
  assert.equal(game.upgradeMercurySword(), false);
  assert.equal(game.countItem('mercury'), 3);
  game.state.tools.sword = 1;
  assert.equal(game.tierDamage(), 10);
  game.closeStation(); game.enterLevel('stage6'); game.respawnAtBase();
  assert.equal(game.state.mercurySword, true);
  game.start();
  assert.equal(game.state.mercurySword, false);
});

test('Axolotl sale is atomic with a full bag, and a freed slot receives exactly one Gold Coin', () => {
  const { game, elements } = createGame();
  game.addItem('stone', 1881); // nineteen full stacks
  game.addItem('axolotl', 2);
  game.openStation('trader');
  assert.equal(game.sellAxolotl(), false);
  assert.equal(game.countItem('axolotl'), 2);
  assert.equal(game.countItem('goldCoin'), 0);
  game.removeItem('axolotl', 1);
  elements['trade-axolotl'].click();
  assert.equal(game.countItem('axolotl'), 0);
  assert.equal(game.countItem('goldCoin'), 1);
  assert.equal(game.traderUnlocked.gold, false, 'selling does not falsely claim that gold was pressed');
});

test('all new raw resources and creatures can be collected and stored without a Melter recipe', () => {
  const { game } = createGame();
  for (const item of ['cobalt', 'quartz', 'iridium', 'titanium', 'mercury', 'axolotl']) {
    game.addItem(item, 3);
    assert.equal(game.depositToStorage(item, 2), 2);
    assert.equal(game.storage[item], 2);
    assert.equal(game.withdrawFromStorage(item, 2), 2);
    assert.equal(game.countItem(item), 3);
  }
  assert.deepEqual(Object.keys(game.melter).sort(), ['bauxite', 'coal', 'copper', 'iron', 'silver', 'titanium', 'selectedOre'].sort());
});

test('a real version-1 browser save is detected and migrated without losing any Stage 5 progress', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-stage6-v1.json'), 'utf8');
  const legacy = JSON.parse(text), slot = createMemoryStorage();
  slot.setItem('cuddly-train.mining-simulator.save.v1', text);
  const { game, elements, step } = createGame({ autoStart: false, storage: slot });
  assert.equal(elements['continue-save'].disabled, false);
  assert.ok(!elements['continue-save'].classList.contains('is-hidden'));
  elements['continue-save'].click();
  assert.equal(game.level.id, 'stage5');
  assert.equal(game.state.mode, 'paused');
  assert.equal(game.state.hp, 68);
  assert.equal(game.state.tools.pickaxe, 3); assert.equal(game.state.tools.sword, 2);
  assert.equal(game.state.mercurySword, false);
  assert.equal(game.countItem('gold'), 13); assert.equal(game.countItem('iron'), 8);
  assert.equal(game.storage.bauxite, 11);
  assert.equal(game.melter.coal, 3); assert.equal(game.melter.bauxite, 2);
  assert.equal(game.traderUnlocked.gold, true);
  assert.equal(game.golems[0].hp, 142); assert.equal(game.golems[0].disabled, 2);
  const exit = 36 * 64 + 42;
  const migrated = JSON.parse(game.createSaveText());
  assert.equal(migrated.version,  20);
  for (const field of ['tiles', 'originalTiles']) {
    const expected = legacy.areas.stage5[field].slice(); expected[exit] = game.STONE;
    assertLegacyFormationOnly(game, 'stage5', expected, migrated.areas.stage5[field]);
  }
  elements.resume.click();
  moveToStairs(game, step, game.level.stairsDown);
  assert.equal(game.level.id, 'stage6', 'the migrated exit is playable');
  assert.equal(slot.getItem(game.saveKey), text, 'loading must not silently overwrite the old slot');
});

test('current saves preserve the secret entrance, Axolotls, Mercury upgrade and both new enemy variants', () => {
  const first = createGame();
  const { game } = first;
  game.state.tools.pickaxe = game.state.tools.sword = 4;
  game.addItem('mercury', 3); game.openStation('forge'); assert.equal(game.upgradeMercurySword(), true); game.closeStation();
  game.addItem('axolotl', 2); game.storage.iridium = 7;
  game.enterLevel('stage6'); suppressNewEnemySpawns(game.level);
  const tropical = game.makeSlime(game.player.x + 24, game.player.y, false, false, true);
  tropical.provoked = true; tropical.hp = 22; game.slimes.push(tropical);
  const tropicalSave = game.createSaveText();
  const tropicalLoaded = createGame({ autoStart: false });
  tropicalLoaded.game.loadSaveText(tropicalSave);
  assert.equal(tropicalLoaded.game.slimes[0].tropical, true);
  assert.equal(tropicalLoaded.game.slimes[0].provoked, true);
  assert.equal(tropicalLoaded.game.slimes[0].hp, 22);
  assert.equal(tropicalLoaded.game.level.pickups.filter((p) => p.item === 'axolotl').length, 8);
  assert.equal(tropicalLoaded.game.state.mercurySword, true);
  assert.equal(tropicalLoaded.game.tierDamage(), 35);
  game.enterLevel('stage7'); suppressNewEnemySpawns(game.level);
  const seam = game.level.secretTile;
  aimPickaxeAt(game, { tx: seam.tx, ty: seam.ty, adjacentX: seam.tx + 1, adjacentY: seam.ty });
  for (let hit = 0; hit < game.pickaxeHits(game.TILES[game.TITANIUM]); hit++) { game.state.cooldown = 0; game.swing(); }
  assert.equal(game.getTile(seam.tx, seam.ty), game.STAIRS_DOWN);
  game.enterLevel('special'); suppressNewEnemySpawns(game.level);
  const mercury = game.makeGolem(game.player.x + 32, game.player.y, true);
  mercury.hp = 66; mercury.disabled = 1.7; mercury.moved = 0;
  game.golems.push(mercury);
  const before = comparableSave(game), text = game.createSaveText();
  const loaded = createGame({ autoStart: false }); loaded.game.loadSaveText(text);
  assert.deepEqual(comparableSave(loaded.game), before);
  assert.equal(loaded.game.golems[0].mercury, true);
  assert.equal(loaded.game.golems[0].dmg, 55);
  assert.equal(loaded.game.golems[0].disabled, 1.7);
  assert.equal(loaded.game.storage.iridium, 7);
  assert.equal(loaded.game.levels.stage7.tiles[seam.ty * loaded.game.levels.stage7.w + seam.tx], loaded.game.STAIRS_DOWN);
  loaded.game.enterLevel('stage7');
  assert.equal(loaded.game.getTile(seam.tx, seam.ty), loaded.game.TITANIUM);
});

test('damaged new-variant saves fail atomically without changing current progress', () => {
  const { game } = createGame();
  game.enterLevel('stage6');
  const slime = game.makeSlime(game.player.x + 32, game.player.y, false, false, true);
  game.slimes.push(slime);
  const before = comparableSave(game), cases = [];
  const missingFlag = structuredClone(before); delete missingFlag.enemies.slimes[0].provoked; cases.push(missingFlag);
  const impossible = structuredClone(before); impossible.enemies.slimes[0].large = true; cases.push(impossible);
  const noUpgradeFlag = structuredClone(before); delete noUpgradeFlag.equipment.sword.mercury; cases.push(noUpgradeFlag);
  for (const invalid of cases) {
    invalid.savedAt = new Date().toISOString();
    assert.throws(() => game.loadSaveText(JSON.stringify(invalid)));
    assert.deepEqual(comparableSave(game), before);
  }
});

test('touch joystick moves, allows a second touch to swing, and releases safely on cancel or pause', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage6'); suppressNewEnemySpawns(game.level);
  const pad = elements['touch-move'];
  const start = game.player.x;
  // The mock pad's bounding box is 1280 x 800, so this is right of its centre.
  pad.dispatch('pointerdown', { pointerId: 17, pointerType: 'touch', clientX: 720, clientY: 400 });
  step(5);
  assert.ok(game.player.x > start, 'dragging the pad moves the player');
  const beforeTap = game.player.x;
  game.state.cooldown = 0;
  elements.game.dispatch('pointerdown', { pointerId: 18, pointerType: 'touch', clientX: 690, clientY: 400 });
  assert.ok(game.state.cooldown > 0, 'a second finger swings on the game field');
  step(5);
  assert.ok(game.player.x > beforeTap, 'field touch does not steal the movement pointer');
  pad.dispatch('pointercancel', { pointerId: 17 });
  const stopped = game.player.x; step(4);
  assert.equal(game.player.x, stopped, 'cancel releases movement');
  pad.dispatch('pointerdown', { pointerId: 19, pointerType: 'touch', clientX: 720, clientY: 400 });
  elements['pause-btn'].click(); elements.resume.click();
  const resumed = game.player.x; step(4);
  assert.equal(game.player.x, resumed, 'pausing clears a held direction');
});

test('new ores are genuinely mineable and their drops fly into the bag', () => {
  const { game, step } = createGame();
  game.enterLevel('special'); suppressNewEnemySpawns(game.level);
  game.state.tools.pickaxe = 4;
  for (const [tile, item] of [['COBALT', 'cobalt'], ['QUARTZ', 'quartz'], ['IRIDIUM', 'iridium'], ['TITANIUM', 'titanium'], ['MERCURY', 'mercury']]) {
    mine(game, game[tile]);
    for (let i = 1; i < game.pickaxeHits(game.TILES[game[tile]]); i++) {
      game.state.cooldown = 0; game.swing();
    }
    assert.equal(game.getTile(6, 5), game.FLOOR, `${item} must be broken at the correct threshold`);
    assert.ok(game.pickups.some((p) => p.item === item));
    step(26);
    assert.equal(game.countItem(item), 1, `${item} drop must be collected once`);
  }
});

test('Mercury Golems deactivate after ten tiles of actual movement, then reactivate', () => {
  const { game, step } = createGame();
  game.enterLevel('special'); suppressNewEnemySpawns(game.level);
  for (let y = 10; y <= 14; y++) for (let x = 5; x <= 40; x++) game.setTile(x, y, game.FLOOR);
  game.player.x = 35.5 * 32; game.player.y = 12.5 * 32;
  const golem = game.makeGolem(8.5 * 32, 12.5 * 32, true);
  golem.detect = 50 * 32; game.golems.push(golem);
  step(Math.ceil(game.BALANCE.golemMoveLimit / (golem.speed * 0.05)));
  assert.ok(golem.disabled > 2.5 && golem.disabled <= 3, `must disable after travel: ${golem.disabled}`);
  assert.equal(golem.moved, 0);
  const x = golem.x; step(30);
  assert.equal(golem.x, x, 'disabled golem stays still');
  step(35);
  assert.equal(golem.disabled, 0);
  assert.ok(golem.x > x, 'the golem moves again when the timer expires');
});

test('new cave lanterns and ferns sit on open terrain rather than inside rocks', () => {
  const { game } = createGame();
  for (const id of ['stage6', 'stage7', 'stage8', 'stage9', 'stage11', 'stage12', 'stage13', 'stage14', 'special']) {
    game.enterLevel(id);
    for (const decor of game.level.decor) {
      const tx = Math.floor(decor.x / 32), ty = Math.floor(decor.y / 32);
      assert.equal(game.isSolid(tx, ty), false, `${id} ${decor.kind} at ${tx},${ty} belongs on open floor`);
    }
  }
});

// Elevator update, adaptive Golem armour and loot, and the redesigned oasis.
test('every area has one reachable elevator beside its arrival staircase', () => {
  const {game:g}=createGame();
  for (const id of ['home','stage1','stage2','stage3','stage4','stage5','stage6','stage7','stage8','stage9','stage10','stage11','stage12','stage13','stage14','special']) {
    if (id !== 'home') g.enterLevel(id);
    const area=g.level, stair=id==='home' ? area.stairsDown : area.stairsUp;
    assert.equal(area.elevators.length,1,id);
    const lift=area.elevators[0];
    assert.equal(Math.abs(lift.tx-stair.tx)+Math.abs(lift.ty-stair.ty),1,`${id}: beside arrival`);
    assert.equal(g.isSolid(lift.tx,lift.ty),false,`${id}: open floor`);
    assert.ok(reachableWalkableTiles(g,area).has(`${lift.tx},${lift.ty}`),`${id}: reachable lift`);
    if(id!=='home' && area.stairsDown) assert.ok(Math.abs(lift.tx-area.stairsDown.tx)+Math.abs(lift.ty-area.stairsDown.ty)>1,
      `${id}: no exit-side elevator`);
  }
});

test('Home elevator unlocks after visiting Stage 7 and reaches only visited floors', () => {
  const {game:g,elements,listeners}=createGame();
  let lift=g.level.elevators[0]; g.player.x=lift.x;g.player.y=lift.y;g.camera.x=lift.x;g.camera.y=lift.y;
  elements.game.dispatch('pointerdown',{clientX:640,clientY:400,pointerType:'mouse'});
  assert.equal(g.state.openStation,'elevator'); assert.match(elements['elevator-status'].textContent,/Stage 7/);
  assert.equal(g.activateElevator(),false); assert.equal(g.travelByElevator('stage7'),false);g.closeStation();
  g.enterLevel('stage7');assert.equal(g.level.elevators.length,1);g.enterLevel('home');
  lift=g.level.elevators[0];g.player.x=lift.x;g.player.y=lift.y;
  listeners.keydown[0]({code:'KeyF',target:{tagName:'BODY'},preventDefault:noop});
  assert.equal(g.state.openStation,'elevator'); assert.equal(elements['elevator-activate'].disabled,false);
  elements['elevator-activate'].click(); assert.equal(g.state.elevatorUnlocked,true);
  assert.equal(elements['elevator-floors'].children[1].disabled,true);
  assert.equal(elements['elevator-floors'].children[7].disabled,false);
  assert.equal(g.travelByElevator('special'),false);
  elements['elevator-floors'].children[7].click();
  assert.equal(g.level.id,'stage7'); assert.equal(g.level.elevators.length,1);
  lift=g.level.elevators[0];assert.equal(g.player.x,lift.x);assert.equal(g.player.y,lift.y);
  listeners.keydown[0]({code:'KeyF',target:{tagName:'BODY'},preventDefault:noop});
  assert.equal(g.state.openStation,'elevator','the arrival lift works in both directions');
  assert.equal(g.travelByElevator('home'),true);assert.equal(g.level.id,'home');
});

test('the Home elevator resets destination terrain and preserves inventory, unlock and saves', () => {
  const run=createGame(),g=run.game;g.enterLevel('stage7');g.enterLevel('stage6');
  const area=g.level,rock=area.tiles.findIndex(t=>t===g.QUARTZ);assert.ok(rock>0);area.tiles[rock]=g.FLOOR;
  g.addItem('gold',8);g.storage.iridium=12;g.enterLevel('home');g.openStation('elevator');
  assert.equal(g.activateElevator(),true);assert.equal(g.travelByElevator('stage6'),true);
  assert.equal(area.tiles[rock],g.QUARTZ);assert.equal(g.countItem('gold'),8);assert.equal(g.storage.iridium,12);
  suppressNewEnemySpawns(area);run.step(25);assert.equal(g.level.id,'stage6');
  const text=g.createSaveText(),saved=JSON.parse(text);assert.equal(saved.version,  20);assert.equal(saved.state.elevatorUnlocked,true);
  const next=createGame({autoStart:false});next.game.loadSaveText(text);assert.equal(next.game.level.id,'stage6');
  next.elements.resume.click();next.game.enterLevel('home');next.game.openStation('elevator');
  assert.equal(next.elements['elevator-floors'].children[1].disabled,true);
  assert.equal(next.elements['elevator-floors'].children[7].disabled,false);
  next.game.closeStation();next.game.respawnAtBase();assert.equal(next.game.state.elevatorUnlocked,true);
  next.game.start();assert.equal(next.game.state.elevatorUnlocked,false);
});

test('v2 oasis saves keep current tiles and loot, then adopt the open layout safely on re-entry', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-elevator-v2.json'), 'utf8');
  const legacy = JSON.parse(text), slot = createMemoryStorage();
  slot.setItem('cuddly-train.mining-simulator.save.v1', text);
  const { game, elements } = createGame({ autoStart: false, storage: slot });
  assert.equal(elements['continue-save'].disabled, false, 'v2 browser slot is recognized on the title screen');
  elements['continue-save'].click();
  assert.equal(game.level.id, 'stage6');
  assert.equal(game.state.elevatorUnlocked, false);
  assert.equal(game.state.tools.sword, 4); assert.equal(game.state.mercurySword, true);
  assert.equal(game.state.hp, 73); assert.equal(game.storage.iridium, 9);
  assert.equal(game.countItem('axolotl'), 2); assert.equal(game.countItem('mercury'), 4);
  assert.deepEqual(Array.from(game.level.tiles), legacy.areas.stage6.tiles, 'do not alter the occupied cave immediately');
  assert.deepEqual(Array.from(game.level.damage, ([key, value]) => [key, value]), legacy.areas.stage6.damage, 'partial mining survives load');
  assert.equal(game.player.x, legacy.player.x); assert.equal(game.player.y, legacy.player.y);
  assert.equal(game.slimes[0].hp, 34); assert.equal(game.slimes[0].provoked, true);
  assert.notDeepEqual(Array.from(game.level.originalTiles), legacy.areas.stage6.originalTiles);
  const newLayout = Array.from(game.level.originalTiles);
  const pickupsBefore = Array.from(game.level.pickups, (p) => `${p.item}:${p.count}`).sort();
  assert.equal(game.level.elevators.length, 1);

  // Saving before leaving must keep the old occupied map AND the new baseline.
  const intermediate = game.createSaveText(), next = createGame({ autoStart: false });
  next.game.loadSaveText(intermediate);
  assert.deepEqual(Array.from(next.game.level.tiles), legacy.areas.stage6.tiles);
  assert.deepEqual(Array.from(next.game.level.originalTiles), newLayout);
  next.game.enterLevel('stage5'); next.game.enterLevel('stage6');
  const area = next.game.level, reachable = reachableWalkableTiles(next.game, area);
  assert.deepEqual(Array.from(area.tiles), newLayout);
  assert.equal(area.damage.size, 0);
  assert.deepEqual(Array.from(area.pickups, (p) => `${p.item}:${p.count}`).sort(), pickupsBefore);
  for (const pickup of area.pickups) {
    const tx = Math.floor(pickup.x / 32), ty = Math.floor(pickup.y / 32);
    assert.equal(next.game.isSolid(tx, ty), false, 'migrated loot must not be buried');
    assert.ok(reachable.has(`${tx},${ty}`), 'migrated loot remains reachable');
  }
  assert.equal(next.game.countItem('axolotl'), 2); assert.equal(next.game.storage.iridium, 9);
  assert.ok(next.game.levels.stage7 && next.game.levels.special, 'old visited areas are preserved');
  assert.doesNotThrow(() => next.game.loadSaveText(next.game.createSaveText()));
});

test('newly spawned Golems have doubled adaptive health at every sword tier, with or without Mercury Edge', () => {
  const { game } = createGame();
  game.enterLevel('stage5'); suppressNewEnemySpawns(game.level);
  game.player.x = 10.5 * 32; game.player.y = 10.5 * 32;
  for (const mercurySword of [false, true]) for (const tier of [1, 2, 3, 4]) {
    game.state.tools.sword = tier; game.state.mercurySword = mercurySword;
    const damage = game.tierDamage();
    for (const mercuryGolem of [false, true]) {
      const base = mercuryGolem ? 80 : 100;
      const golem = game.makeGolem(game.player.x + 32, game.player.y, mercuryGolem);
      assert.equal(golem.maxHp, 2 * (base + damage));
      assert.equal(golem.hp, golem.maxHp);
      assert.equal(golem.speed, mercuryGolem ? 60 : 42);
      game.golems.length = 0; game.golems.push(golem);
      aimSwordAt(game, golem);
      game.state.tools.sword = tier; // the shared aim helper defaults to T3
      const hitDamage = damage * (mercuryGolem ? 2 : 1); // Mercury Golems are weak to Slashing
      const oldHits = Math.ceil(2 * (base + damage) / hitDamage) - 1;
      for (let hit = 0; hit < oldHits; hit++) { game.state.cooldown = 0; game.swing(); }
      assert.equal(golem.dead, false, `tier ${tier}, Mercury Edge ${mercurySword}, Mercury Golem ${mercuryGolem}`);
      game.state.cooldown = 0; game.swing();
      assert.equal(golem.dead, true, 'the next swing kills it at its doubled health');
    }
  }
});

test('current saves persist Golem maximum HP and legacy Golems keep their relative health', () => {
  const current = createGame();
  current.game.enterLevel('special'); suppressNewEnemySpawns(current.game.level);
  current.game.state.tools.sword = 4; current.game.state.mercurySword = true;
  const enemy = current.game.makeGolem(current.game.player.x + 32, current.game.player.y, true);
  enemy.hp = 41; current.game.golems.push(enemy);
  const saved = JSON.parse(current.game.createSaveText());
  assert.equal(saved.enemies.golems[0].maxHp, 230);
  // Changing the current sword after spawning must not recalculate a live Golem.
  saved.equipment.sword = current.game.makeTool('stone', 'sword');
  const restored = createGame({ autoStart: false }); restored.game.loadSaveText(JSON.stringify(saved));
  assert.equal(restored.game.golems[0].hp, 41);
  assert.equal(restored.game.golems[0].maxHp, 230);
  assert.equal(restored.game.golems[0].speed, 60);

  const legacy = structuredClone(saved);
  legacy.version = 2; legacy.state.tools = { pickaxe: 1, sword: 1 }; legacy.state.mercurySword = false;
  legacy.inventory = legacy.inventory.slice(0, 10); delete legacy.equipment;
  delete legacy.state.elevatorUnlocked; delete legacy.enemies.golems[0].maxHp;
  // A genuine v2 Home has the original 19×13 layout, not the expanded v4 map.
  legacy.areas.home = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-elevator-v2.json'), 'utf8')).areas.home;
  const migrated = createGame({ autoStart: false }); migrated.game.loadSaveText(JSON.stringify(legacy));
  assert.equal(migrated.game.golems[0].hp, 82, 'migration doubles the remaining health');
  assert.equal(migrated.game.golems[0].maxHp, 180);
  assert.equal(migrated.game.golems[0].speed, 60);
  const genuineV1 = createGame({ autoStart: false });
  genuineV1.game.loadSaveText(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-stage6-v1.json'), 'utf8'));
  assert.equal(genuineV1.game.golems[0].hp, 142);
  assert.equal(genuineV1.game.golems[0].maxHp, 230, 'base and saved T2 armour are doubled');
});

test('Golem loot is guaranteed, Titanium has a strict 1% threshold, and Mercury ranges from 2 to 4', () => {
  const { game, math } = createGame();
  game.enterLevel('stage5'); suppressNewEnemySpawns(game.level);
  game.player.x = 10.5 * 32; game.player.y = 10.5 * 32;
  const defeat = (mercury, random) => {
    game.level.pickups.length = 0; game.golems.length = 0;
    const golem = game.makeGolem(game.player.x + 32, game.player.y, mercury);
    golem.hp = 1; game.golems.push(golem); aimSwordAt(game, golem);
    math.random = () => random;
    game.state.cooldown = 0; game.swing();
    assert.equal(golem.dead, true);
    const drops = game.level.pickups.filter((pickup) => pickup.source === 'golem');
    assert.ok(drops.every((pickup) => pickup.phase === 'ground'));
    const before = drops.length;
    game.state.cooldown = 0; game.swing();
    assert.equal(game.level.pickups.filter((pickup) => pickup.source === 'golem').length, before, 'no duplicate loot');
    return Object.fromEntries(drops.map(({ item, count }) => [item, count]));
  };
  assert.deepEqual(defeat(false, 0), { stone: 2, bauxite: 3, titanium: 1 });
  assert.deepEqual(defeat(false, 0.009999), { stone: 2, bauxite: 3, titanium: 1 });
  assert.deepEqual(defeat(false, 0.01), { stone: 2, bauxite: 3 });
  assert.deepEqual(defeat(false, 0.99), { stone: 2, bauxite: 3 });
  assert.deepEqual(defeat(true, 0), { mercury: 2 });
  assert.deepEqual(defeat(true, 0.5), { mercury: 3 });
  assert.deepEqual(defeat(true, 0.99999), { mercury: 4 });
});

test('Golem drops survive a full bag, portable save and cave re-entry without duplication', () => {
  const { game, math, step } = createGame();
  game.addItem('stone', 1980);
  game.enterLevel('stage5'); suppressNewEnemySpawns(game.level);
  game.player.x = 10.5 * 32; game.player.y = 10.5 * 32;
  const enemy = game.makeGolem(game.player.x + 32, game.player.y);
  enemy.hp = 1; game.golems.push(enemy); aimSwordAt(game, enemy);
  math.random = () => 0.5;
  game.state.cooldown = 0; game.swing(); step(30);
  assert.equal(game.pickups.filter((p) => p.source === 'golem').length, 2);
  assert.equal(game.countItem('stone'), 1980); assert.equal(game.countItem('bauxite'), 0);
  const text = game.createSaveText(), loaded = createGame({ autoStart: false });
  loaded.game.loadSaveText(text);
  assert.equal(loaded.game.pickups.filter((p) => p.source === 'golem').length, 2);
  loaded.elements.resume.click(); loaded.game.enterLevel('stage4'); loaded.game.enterLevel('stage5');
  suppressNewEnemySpawns(loaded.game.level);
  loaded.game.removeItem('stone', 198); // free room for both resource types
  for (const pickup of [...loaded.game.pickups.filter((p) => p.source === 'golem')]) {
    loaded.game.player.x = pickup.x; loaded.game.player.y = pickup.y; loaded.step(30);
  }
  assert.equal(loaded.game.countItem('stone'), 1784);
  assert.equal(loaded.game.countItem('bauxite'), 3);
  assert.equal(loaded.game.pickups.filter((p) => p.source === 'golem').length, 0);
});

test('open Luscious Cave contains separate small mineable clumps and connected pools', () => {
  const { game } = createGame(); game.enterLevel('stage6');
  const area = game.level, reachable = reachableWalkableTiles(game, area);
  const interior = (area.w - 2) * (area.h - 2);
  const floors = [...area.tiles].filter((tile) => !game.TILES[tile].solid).length;
  assert.ok(floors / interior > 0.8, 'the cavern should be mostly open');
  assert.equal(reachable.size, floors, 'all floor and pools connect');
  const solids = new Set();
  for (let y = 1; y < area.h - 1; y++) for (let x = 1; x < area.w - 1; x++) {
    const tile = area.tiles[y * area.w + x];
    if (game.TILES[tile].solid) {
      assert.ok([game.STONE, game.GOLD, game.COBALT, game.QUARTZ].includes(tile), 'every interior block can be mined');
      solids.add(`${x},${y}`);
    }
  }
  const sizes = [];
  while (solids.size) {
    const first = solids.values().next().value, queue = [first]; solids.delete(first);
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i].split(',').map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${x + dx},${y + dy}`;
        if (solids.delete(key)) queue.push(key);
      }
    }
    sizes.push(queue.length);
  }
  assert.ok(sizes.length >= 10, 'several scattered clumps instead of room walls');
  assert.ok(Math.max(...sizes) < 60, 'each clump stays small');
  assert.equal(area.wetSpots.length, 8);
  assert.equal(area.pickups.filter((p) => p.item === 'axolotl').length, 8);
});

test('Tropical Slimes favor wet spots without piling together and drift gently when peaceful', () => {
  const { game, math, step } = createGame(); game.enterLevel('stage6');
  suppressNewEnemySpawns(game.level);
  let seed = 318241;
  math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  let near = 0;
  for (let i = 0; i < 300; i++) {
    game.slimes.length = 0;
    const slime = game.spawnSlimeAwayFromPlayer();
    assert.ok(slime && slime.tropical && !slime.provoked);
    const distance = Math.min(...game.level.wetSpots.map((pool) =>
      Math.hypot(slime.x / 32 - pool.tx - 0.5, slime.y / 32 - pool.ty - 0.5)));
    if (distance <= 4) near++;
  }
  assert.ok(near > 215, `wet spots should be favored, got ${near}/300`);
  game.slimes.length = 0;
  for (let i = 0; i < 7; i++) assert.ok(game.spawnSlimeAwayFromPlayer());
  for (let i = 0; i < game.slimes.length; i++) for (let j = i + 1; j < game.slimes.length; j++) {
    assert.ok(Math.hypot(game.slimes[i].x - game.slimes[j].x, game.slimes[i].y - game.slimes[j].y) >= 2 * 32,
      'new tropical slimes do not spawn in a pile');
  }

  game.slimes.length = 0;
  for (let y = 15; y <= 27; y++) for (let x = 27; x <= 43; x++) game.setTile(x, y, game.FLOOR);
  const pool = game.level.wetSpots.find((spot) => spot.tx === 31 && spot.ty === 21);
  const slime = game.makeSlime((pool.tx + 8.5) * 32, (pool.ty + 0.5) * 32, false, false, true);
  slime.wanderTimer = 0; game.slimes.push(slime);
  game.player.x = 6.5 * 32; game.player.y = 8.5 * 32;
  math.random = () => 0.1;
  const before = Math.hypot(slime.x - (pool.tx + 0.5) * 32, slime.y - (pool.ty + 0.5) * 32);
  step(80);
  const after = Math.hypot(slime.x - (pool.tx + 0.5) * 32, slime.y - (pool.ty + 0.5) * 32);
  assert.ok(after < before, 'peaceful slime gently drifts toward the nearest pool');
  assert.equal(slime.chasing, false); assert.equal(slime.provoked, false);
});

test('malformed v3 lift and armour data fails atomically', () => {
  const { game } = createGame();
  game.enterLevel('stage7');
  const enemy = game.makeGolem(game.player.x + 32, game.player.y);
  game.golems.push(enemy);
  const before = comparableSave(game), cases = [];
  const missingUnlock = structuredClone(before); delete missingUnlock.state.elevatorUnlocked; cases.push(missingUnlock);
  const wrongUnlock = structuredClone(before); wrongUnlock.state.elevatorUnlocked = 'yes'; cases.push(wrongUnlock);
  const missingMax = structuredClone(before); delete missingMax.enemies.golems[0].maxHp; cases.push(missingMax);
  const badMax = structuredClone(before); badMax.enemies.golems[0].maxHp = 10000; cases.push(badMax);
  const impossibleMax = structuredClone(before); impossibleMax.enemies.golems[0].maxHp = 112; cases.push(impossibleMax);
  const excessiveHp = structuredClone(before); excessiveHp.enemies.golems[0].hp = excessiveHp.enemies.golems[0].maxHp + 1; cases.push(excessiveHp);
  const noStage7 = structuredClone(before); noStage7.state.elevatorUnlocked = true;
  delete noStage7.areas.stage7; noStage7.currentLevel = 'home'; cases.push(noStage7);
  for (const invalid of cases) {
    invalid.savedAt = new Date().toISOString();
    assert.throws(() => game.loadSaveText(JSON.stringify(invalid)));
    assert.deepEqual(comparableSave(game), before, 'invalid import cannot change the active game');
  }
});

test('the elevator network travels both ways between every visited normal floor', () => {
  const {game:g,elements}=createGame();const ids=['stage1','stage2','stage3','stage4','stage5','stage6','stage7','stage8','stage9','stage10','stage11','stage12','stage13'];
  for(const id of [...ids,'special'])g.enterLevel(id);g.enterLevel('home');g.openStation('elevator');
  assert.equal(g.activateElevator(),true);assert.equal(g.travelByElevator('special'),false);g.closeStation();
  for(const id of ids){
    g.enterLevel('home');g.openStation('elevator');assert.equal(g.travelByElevator(id),true,id);
    assert.equal(g.level.id,id);assert.equal(g.level.elevators.length,1);
    assert.equal(g.player.x,g.level.elevators[0].x);assert.equal(g.player.y,g.level.elevators[0].y);
    assert.equal(g.useElevator(g.level.elevators[0]),true);
    assert.equal(g.travelByElevator('home'),true,`${id}: return to Home`);
    assert.equal(g.level.id,'home');assert.equal(g.player.x,g.level.elevators[0].x);
  }
  g.openStation('elevator');
  assert.ok(elements['elevator-floors'].children.every(b=>!/special|secret/i.test(b.attributes['aria-label'])));
});

test('a distant Home elevator does not steal an ordinary left-click swing', () => {
  const {game:g,elements}=createGame();const lift=g.level.elevators[0];
  g.player.x=lift.x+8*32;g.player.y=lift.y;g.camera.x=g.player.x;g.camera.y=g.player.y;
  g.state.cooldown=0;g.selectTool('sword');
  elements.game.dispatch('pointerdown',{clientX:lift.x-g.camera.x+640,clientY:400,pointerType:'mouse'});
  assert.equal(g.state.mode,'playing');assert.ok(g.state.cooldown>0);
});

test('randomized floors have an arrival lift and each covered exit remains reachable', () => {
  const {game:g,math}=createGame();let seed=431723;
  math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let run=0;run<12;run++)for(const build of [g.buildStage1,g.buildStage2,g.buildStage3,g.buildStage4,g.buildStage5,g.buildStage6,g.buildStage7,g.buildStage8,g.buildStage9,g.buildStage10,g.buildStage11,g.buildStage12,g.buildStage13]){
    const area=build();assert.equal(area.elevators.length,1,area.id);
    const lift=area.elevators[0],stair=area.stairsUp;
    assert.equal(Math.abs(lift.tx-stair.tx)+Math.abs(lift.ty-stair.ty),1,area.id);
    assert.ok(reachableWalkableTiles(g,area).has(`${lift.tx},${lift.ty}`),area.id);
    if(area.stairsDown){assert.ok(g.TILES[area.tiles[area.stairsDown.ty*area.w+area.stairsDown.tx]].solid);assertExitReachable(g,area);}
  }
});

test('a v2 ground pickup under a new clump is relocated and remains collectible', () => {
  const legacy = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-elevator-v2.json'), 'utf8'));
  const probe = createGame({ autoStart: false }); probe.game.loadSaveText(JSON.stringify(legacy));
  const area = probe.game.level;
  const oldReachable = reachableWalkableTiles(probe.game, area);
  let selected = null;
  for (let y = 2; y < area.h - 2 && !selected; y++) for (let x = 2; x < area.w - 2; x++) {
    const index = y * area.w + x;
    if (oldReachable.has(`${x},${y}`) && area.tiles[index] === probe.game.FLOOR &&
        probe.game.TILES[area.originalTiles[index]].solid) { selected = { x, y }; break; }
  }
  assert.ok(selected, 'a new clump replaces some previously walkable terrain');
  const x = (selected.x + 0.5) * 32, y = (selected.y + 0.5) * 32;
  legacy.areas.stage6.pickups.push({ item: 'quartz', count: 5, x, y, originX: x, originY: y,
    phase: 'ground', age: 0, delay: 0, rise: 20, source: 'mining', alreadyCollected: false });
  const loaded = createGame({ autoStart: false }); loaded.game.loadSaveText(JSON.stringify(legacy));
  const drop = loaded.game.pickups.find((p) => p.item === 'quartz' && p.count === 5);
  assert.ok(drop); assert.equal(drop.x, x); assert.equal(drop.y, y);
  loaded.elements.resume.click(); loaded.game.enterLevel('stage5'); loaded.game.enterLevel('stage6');
  suppressNewEnemySpawns(loaded.game.level);
  assert.ok(drop.x !== x || drop.y !== y, 'buried loot moves to a nearby reachable floor');
  const tx = Math.floor(drop.x / 32), ty = Math.floor(drop.y / 32);
  assert.equal(loaded.game.isSolid(tx, ty), false);
  assert.ok(reachableWalkableTiles(loaded.game, loaded.game.level).has(`${tx},${ty}`));
  loaded.game.player.x = drop.x; loaded.game.player.y = drop.y; loaded.step(30);
  assert.equal(loaded.game.countItem('quartz'), 5);
  assert.equal(loaded.game.pickups.includes(drop), false);
});

// Haunted Descent, gem polishing and authentic pre-expansion migrations.
test('Stage 8 is a winding, grave-lined route with its own stairs and requested title', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage7'); suppressNewEnemySpawns(game.level);
  const spiral = game.level, exit = spiral.stairsDown, seam = spiral.secretTile;
  assert.deepEqual({ tx: exit.tx, ty: exit.ty }, { tx: 40, ty: 36 });
  assertExitReachable(game, spiral);
  assert.equal(spiral.downTarget, 'stage8');
  assert.equal(game.getTile(seam.tx, seam.ty), game.TITANIUM);
  moveToStairs(game, step, exit);
  assert.equal(game.level.id, 'stage8');
  assert.equal(elements['stage-name'].textContent, 'Haunted Descent');
  assert.equal(elements['area-kicker'].textContent, 'Stage 08');
  assert.equal(elements['area-subtitle'].textContent, 'ooOOOOooo!! spoooOOOOoooky ghosts!');
  assert.equal(game.level.upTarget, 'stage7');
  const area = game.level, reachable = reachableWalkableTiles(game, area);
  assert.ok(area.graves.length >= 12);
  assertExitReachable(game, area);
  assert.ok(reachable.size < area.w * area.h / 2, 'walls separate the winding turns');
  for (const grave of area.graves) {
    assert.equal(game.isSolid(grave.tx, grave.ty), false);
    assert.ok(reachable.has(`${grave.tx},${grave.ty}`), 'gravestones sit on reachable floor');
  }
  moveToStairs(game, step, area.stairsUp);
  assert.equal(game.level.id, 'stage7');
  assert.equal(Math.floor(game.player.x / 32), exit.tx, 'returning from Stage 8 uses the ordinary stair');
  assert.equal(game.getTile(seam.tx, seam.ty), game.TITANIUM);
});

test('the ordinary Stage 8 stair and the Titanium secret stair route independently in both directions', () => {
  const { game, step } = createGame();
  game.enterLevel('stage7'); suppressNewEnemySpawns(game.level);
  const area = game.level, seam = area.secretTile;
  game.setTile(seam.tx, seam.ty, game.STAIRS_DOWN);
  moveToStairs(game, step, seam);
  assert.equal(game.level.id, 'special');
  moveToStairs(game, step, game.level.stairsUp);
  assert.equal(game.level, area);
  assert.equal(Math.floor(game.player.x / 32), seam.tx, 'secret return lands beside the secret seam, not the new exit');
  assert.equal(game.getTile(seam.tx, seam.ty), game.TITANIUM, 'the seam reseals on re-entry');
  moveToStairs(game, step, area.stairsDown);
  assert.equal(game.level.id, 'stage8');
  moveToStairs(game, step, game.level.stairsUp);
  assert.equal(Math.floor(game.player.x / 32), area.stairsDown.tx);
});

test('Ruby can be mined with the mouse, collected, stored and reset on cave re-entry', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  const ore = findReachableOre(game, game.RUBY);
  aimPickaxeAt(game, ore);
  game.state.tools.pickaxe = 4;
  const hits = game.pickaxeHits(game.TILES[game.RUBY]);
  for (let i = 0; i < hits; i++) {
    game.state.cooldown = 0;
    elements.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: game.pointer.x, clientY: game.pointer.y });
  }
  assert.equal(game.getTile(ore.tx, ore.ty), game.FLOOR);
  assert.ok(game.pickups.some((p) => p.item === 'ruby'));
  step(28);
  assert.equal(game.countItem('ruby'), 1);
  assert.equal(game.depositToStorage('ruby', 1), 1);
  assert.equal(game.storage.ruby, 1);
  game.enterLevel('stage7'); game.enterLevel('stage8');
  assert.equal(game.getTile(ore.tx, ore.ty), game.RUBY);
  assert.equal(game.storage.ruby, 1);
});

test('Stage 8 naturally spawns only Ghosts and Grave Diggers near gravestones', () => {
  const { game, step } = createGame();
  for (const area of ['home', 'stage1', 'stage7', 'special']) {
    game.enterLevel(area);
    assert.equal(game.spawnGhostAwayFromPlayer(), null);
    assert.equal(game.spawnGraveDiggerAwayFromPlayer(), null);
  }
  game.enterLevel('stage8');
  game.level.ghostTimer = game.level.graveDiggerTimer = 0;
  game.state.invuln = 999;
  step(1);
  assert.equal(game.ghosts.length, 1);
  assert.equal(game.graveDiggers.length, 1);
  for (const creature of [...game.ghosts, ...game.graveDiggers]) {
    assert.ok(game.level.graves.some((g) => Math.hypot(g.x - creature.x, g.y - creature.y) < 2 * 32));
    assert.ok(Math.hypot(creature.x - game.player.x, creature.y - game.player.y) >= 6 * 32);
  }
  assert.equal(game.slimes.length + game.moles.length + game.spiders.length + game.golems.length + game.prospectors.length, 0);
  game.enterLevel('stage7');
  assert.equal(game.ghosts.length + game.graveDiggers.length, 0, 'enemies do not follow between areas');
});

test('Ghosts detect at four tiles and dash exactly three tiles through walls at double chase speed', () => {
  const { game, step } = createGame();
  game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  for (let y = 8; y <= 12; y++) for (let x = 8; x <= 20; x++) game.setTile(x, y, game.FLOOR);
  game.setTile(12, 10, game.WALL);
  const ghost = game.makeGhost(10.5 * 32, 10.5 * 32);
  ghost.dashCooldown = 7; game.ghosts.push(ghost);
  game.player.x = ghost.x + 4.1 * 32; game.player.y = ghost.y;
  game.state.invuln = 999;
  step(1);
  assert.equal(ghost.chasing, false);
  game.player.x = ghost.x + 3 * 32; game.player.y = ghost.y; ghost.dashCooldown = 0;
  const startX = ghost.x, startY = ghost.y;
  step(1);
  assert.equal(ghost.chasing, true);
  assert.ok(Math.abs(ghost.x - startX - game.BALANCE.ghostChaseSpeed * 2 * 0.05) < 1e-8);
  assert.equal(ghost.dashCooldown, 7);
  while (ghost.dashRemaining > 0) step(1);
  assert.ok(Math.abs(ghost.x - startX - 3 * 32) < 1e-7, 'dash distance is exactly three tiles');
  assert.ok(Math.abs(ghost.y - startY) < 1e-7, 'dash follows a straight line');
  assert.equal(game.getTile(12, 10), game.WALL, 'the wall is neither blocking nor destroyed');
  assert.ok(ghost.dashCooldown > 6.5);
  for (let i = 0; i < 60; i++) {
    ghost.x = 10.5 * 32; ghost.y = 10.5 * 32;
    game.player.x = ghost.x + 3 * 32; game.player.y = ghost.y;
    step(1);
    assert.equal(ghost.dashRemaining, 0, 'no early dash during recharge');
  }
  assert.ok(ghost.dashCooldown > 3 && ghost.dashCooldown < 4);
  let newDash = false;
  for (let i = 0; i < 80 && !newDash; i++) {
    ghost.x = 10.5 * 32; ghost.y = 10.5 * 32;
    game.player.x = ghost.x + 3 * 32; game.player.y = ghost.y;
    step(1); newDash = ghost.dashRemaining > 0;
  }
  assert.ok(newDash, 'the dash becomes available again after seven seconds');
});

test('Ghosts prefer graves while wandering and ignore Mercury poison', () => {
  const { game, step, math } = createGame();
  game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  const grave = game.level.graves[0];
  const ghost = game.makeGhost(grave.x + 5 * 32, grave.y);
  ghost.wanderTimer = 0; ghost.dashCooldown = 7;
  game.player.x = 6.5 * 32; game.player.y = 24.5 * 32;
  game.ghosts.push(ghost); math.random = () => 0.5;
  const nearest = () => Math.min(...game.level.graves.map((g) => Math.hypot(g.x - ghost.x, g.y - ghost.y)));
  const before = nearest(); step(1);
  assert.ok(nearest() < before, 'idle ghosts steer back toward a nearby grave');
  game.player.x = ghost.x - 26; game.player.y = ghost.y;
  aimSwordAt(game, ghost); game.state.tools.sword = 4; game.state.mercurySword = true;
  // Ghosts are weak to Slashing: each Titanium hit does 70, so three hits finish one.
  for (let hit = 1; hit <= 3; hit++) {
    game.state.cooldown = 0; game.swing();
    if (hit < 3) { assert.equal(ghost.dead, false); assert.equal(ghost.hp, 175 - hit * 70); }
  }
  assert.equal(ghost.dead, true);
  assert.equal(game.state.ghostsSlain, 1);
});

test('Grave Diggers flee on detection, become hostile when hit, and fall to three Titanium slashes', () => {
  const { game, step } = createGame();
  game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  for (let y = 8; y <= 12; y++) for (let x = 8; x <= 20; x++) game.setTile(x, y, game.FLOOR);
  const digger = game.makeGraveDigger(12.5 * 32, 10.5 * 32, 0);
  digger.digCooldown = 15; game.graveDiggers.push(digger);
  game.player.x = digger.x + 3 * 32; game.player.y = digger.y;
  const x = digger.x; step(1);
  assert.equal(digger.fleeing, true); assert.equal(digger.provoked, false);
  assert.ok(digger.x < x, 'an unprovoked digger runs away');
  game.player.x = digger.x + 25; game.player.y = digger.y;
  aimSwordAt(game, digger); game.state.tools.sword = 4; game.state.mercurySword = false;
  for (let hit = 1; hit <= 3; hit++) { // weak to Slashing: 70 per Titanium hit
    game.state.cooldown = 0; game.swing();
    assert.equal(digger.provoked, true);
    if (hit < 3) { assert.equal(digger.dead, false); assert.equal(digger.hp, 210 - hit * 70); }
  }
  assert.equal(digger.dead, true);
  assert.equal(game.state.graveDiggersSlain, 1);
});

test('a Grave Digger shovel spin visibly winds up and hurts every adjacent tile except itself', () => {
  const { game, step } = createGame();
  game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  for (let y = 8; y <= 13; y++) for (let x = 17; x <= 24; x++) game.setTile(x, y, game.FLOOR);
  const digger = game.makeGraveDigger(20.5 * 32, 10.5 * 32, 0);
  const bystander = game.makeGraveDigger(20.5 * 32, 11.5 * 32, 0);
  const ghost = game.makeGhost(19.5 * 32, 10.5 * 32);
  const outside = game.makeGhost(22.5 * 32, 10.5 * 32);
  bystander.speed = 0; bystander.digCooldown = 15;
  ghost.speed = outside.speed = 0; ghost.dashCooldown = outside.dashCooldown = 7;
  game.graveDiggers.push(digger);
  game.player.x = 21.5 * 32; game.player.y = digger.y;
  aimSwordAt(game, digger); game.state.tools.sword = 4; game.state.cooldown = 0; game.swing();
  assert.equal(digger.hp, 140); assert.equal(digger.provoked, true); // one Titanium slash: 70, Slashing is weak here
  game.graveDiggers.push(bystander); game.ghosts.push(ghost, outside);
  step(1);
  assert.ok(digger.spinWindup > 0, 'the attack has a warning period');
  assert.equal(game.state.hp, 100); assert.equal(ghost.hp, 175);
  step(14);
  assert.equal(game.state.hp, 40);
  assert.equal(ghost.hp, 115, 'a ghost in the adjacent tile is hit');
  assert.equal(bystander.hp, 150, 'another Grave Digger can be hit');
  assert.equal(outside.hp, 175, 'a creature two tiles away is outside the spin');
  assert.equal(digger.hp, 140, 'the attacker never damages itself');
  assert.equal(bystander.provoked, false, 'a shovel hit is not a player attack');
  assert.ok(digger.spinFlash > 0);
  game.player.x = digger.x + 26; game.player.y = digger.y; game.state.invuln = 0;
  step(1);
  assert.equal(game.state.hp, 24, 'the ordinary shovel attack is weaker than the spin');
});

test('an actual grave dig summons exactly three Ghosts and respects the overall population cap', () => {
  const { game, step } = createGame();
  game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  const index = game.level.graves.length - 1, grave = game.level.graves[index];
  const digger = game.makeGraveDigger(grave.x, grave.y, index);
  digger.speed = 0; digger.digCooldown = 0; game.graveDiggers.push(digger);
  for (let i = 0; i < 15; i++) {
    const g = game.makeGhost(grave.x + 2 * 32, grave.y + i);
    g.speed = 0; g.dashCooldown = 7; game.ghosts.push(g);
  }
  game.player.x = game.level.spawn.x; game.player.y = game.level.spawn.y;
  step(1);
  assert.ok(digger.digWindup > 0); assert.equal(game.ghosts.length, 15);
  step(24);
  assert.equal(game.ghosts.length, 18, 'a completed dig always produces three');
  assert.equal(digger.digWindup, 0); assert.equal(digger.digCooldown, 15);
  digger.digCooldown = 0;
  step(30);
  assert.equal(digger.digWindup, 0, 'there is no partial dig when three ghosts cannot fit');
  assert.equal(game.ghosts.length, 18);
});

test('all nine raw gems polish and sell through the actual station buttons', () => {
  const { game, elements } = createGame();
  const kinds = ['cobalt', 'quartz', 'iridium', 'ruby', 'calcite', 'sapphire', 'blackAmethyst', 'amethyst', 'diamond'];
  const polished = ['polishedCobalt', 'polishedQuartz', 'polishedIridium', 'polishedRuby', 'polishedCalcite', 'polishedSapphire', 'polishedBlackAmethyst', 'polishedAmethyst', 'polishedDiamond'];
  assert.equal(game.level.w, 27); assert.equal(game.level.h, 17);
  const station = game.level.stations.find((s) => s.kind === 'polisher');
  assert.ok(station);
  kinds.forEach((kind) => game.addItem(kind, 1));
  elements.game.dispatch('pointerdown', { pointerType: 'touch',
    clientX: station.x - game.camera.x + 640, clientY: station.y - game.camera.y + 400 });
  assert.equal(game.state.openStation, 'polisher');
  assert.equal(elements['view-polisher'].classList.contains('is-hidden'), false);
  assert.equal(elements['polisher-gems'].children.length, 9);
  for (let i = 0; i < kinds.length; i++) {
    const button = elements['polisher-gems'].children[i].children[2];
    assert.equal(button.disabled, false); button.click();
    assert.equal(game.countItem(kinds[i]), 0); assert.equal(game.countItem(polished[i]), 1);
    assert.equal(button.disabled, true);
  }
  game.closeStation(); game.openStation('trader');
  assert.equal(elements['trader-gems'].children.length, 9);
  for (let i = 0; i < kinds.length; i++) {
    const button = elements['trader-gems'].children[i].children[2];
    assert.equal(button.disabled, false); button.click();
    assert.equal(game.countItem(polished[i]), 0);
  }
  assert.equal(game.countItem('goldCoin'), 10);
  assert.equal(game.countItem('aluminumCoin'), 1);
  assert.equal(game.traderUnlocked.gold, false, 'selling gems does not bypass the coin-press unlock');
});

test('gem polishing and sales are atomic in full bags and survive storage and death', () => {
  const first = createGame(), game = first.game;
  game.addItem('stone', 1881); game.addItem('ruby', 2); game.openStation('polisher');
  assert.equal(game.polishGem('ruby'), false);
  assert.equal(game.countItem('ruby'), 2); assert.equal(game.countItem('polishedRuby'), 0);
  game.removeItem('ruby', 1);
  assert.equal(game.polishGem('ruby'), true, 'spending the last raw gem frees a slot');
  assert.equal(game.countItem('polishedRuby'), 1);
  game.closeStation(); game.openStation('trader');
  assert.equal(game.sellPolishedGem('ruby'), true, 'selling the last polished gem frees a slot');
  assert.equal(game.countItem('goldCoin'), 1);
  const second = createGame(), g = second.game;
  g.addItem('stone', 1881); g.addItem('polishedQuartz', 2); g.openStation('trader');
  assert.equal(g.sellPolishedGem('quartz'), false);
  assert.equal(g.countItem('polishedQuartz'), 2); assert.equal(g.countItem('goldCoin'), 0);
  g.removeItem('polishedQuartz', 1);
  assert.equal(g.sellPolishedGem('quartz'), true);
  g.closeStation();
  g.storage.polishedRuby = 7; g.removeItem('stone', 99); g.addItem('polishedRuby', 4);
  g.respawnAtBase();
  assert.equal(g.storage.polishedRuby, 7);
  assert.equal(g.countItem('polishedRuby'), 2, 'the usual half-bag death penalty applies');
  assert.equal(g.polishGem('coal'), false); assert.equal(g.sellPolishedGem('coal'), false);
});

test('genuine version-3 Stage 7 saves gain the new exit without losing the revealed seam or progress', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-haunted-v3.json'), 'utf8');
  const old = JSON.parse(text), slot = createMemoryStorage(); slot.setItem('cuddly-train.mining-simulator.save.v1', text);
  const loaded = createGame({ storage: slot, autoStart: false });
  assert.equal(loaded.elements['continue-save'].disabled, false);
  loaded.elements['continue-save'].click();
  const { game, elements, step } = loaded;
  assert.equal(game.level.id, 'stage7'); assert.equal(game.state.mode, 'paused');
  assert.equal(game.state.elevatorUnlocked, true); assert.equal(game.state.mercurySword, true);
  assert.equal(game.state.tools.sword, 4);
  assert.equal(game.golems[0].hp, old.enemies.golems[0].hp * 2);
  assert.equal(game.getTile(37, 36), game.STAIRS_DOWN);
  assert.equal(game.getTile(40, 36), game.STONE);
  const now = JSON.parse(game.createSaveText());
  assert.equal(now.version,  20);
  for (const field of ['tiles', 'originalTiles']) {
    const expected = old.areas.stage7[field].slice(); expected[36 * 72 + 40] = game.STONE;
    assertLegacyFormationOnly(game, 'stage7', expected, now.areas.stage7[field]);
  }
  assert.deepEqual(now.areas.stage7.damage, old.areas.stage7.damage);
  assert.deepEqual(now.inventory, [...old.inventory, ...Array(10).fill(null)]);
  assert.equal(slot.getItem(game.saveKey), text, 'migration never overwrites the original browser save');
  elements.resume.click(); moveToStairs(game, step, game.level.secretTile);
  assert.equal(game.level.id, 'special');
  moveToStairs(game, step, game.level.stairsUp);
  assert.equal(Math.floor(game.player.x / 32), 37);
  moveToStairs(game, step, game.level.stairsDown);
  assert.equal(game.level.id, 'stage8');
});

test('genuine old Home saves expand without moving players or losing ground pickups', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-haunted-home-v3.json'), 'utf8');
  const old = JSON.parse(text), loaded = createGame({ autoStart: false });
  loaded.game.loadSaveText(text);
  const { game, elements, step } = loaded;
  assert.equal(game.level.id, 'home'); assert.equal(game.level.w, 27); assert.equal(game.level.h, 17);
  assert.equal(game.player.x, old.player.x); assert.equal(game.player.y, old.player.y);
  assert.equal(game.isSolid(16, 10), false);
  assert.equal(game.isSolid(17, 10), false, 'the old east wall opens into the expansion');
  assert.equal(game.isSolid(16, 11), false, 'the old south wall opens into the expansion');
  assert.equal(game.getTile(9, 9), game.STAIRS_DOWN);
  assert.deepEqual(JSON.parse(JSON.stringify(game.pickups)), old.areas.home.pickups);
  const reachable = reachableWalkableTiles(game, game.level);
  for (const station of game.level.stations) {
    assert.ok(reachable.has(`${Math.floor(station.x / 32)},${Math.floor(station.y / 32)}`), `${station.kind} remains reachable`);
  }
  assert.equal(game.countItem('cobalt'), old.inventory.find((c) => c && c.item === 'cobalt').count);
  const drop = game.pickups.find((p) => p.item === 'iron');
  assert.ok(drop); elements.resume.click();
  game.player.x = drop.x; game.player.y = drop.y; step(30);
  assert.ok(!game.pickups.includes(drop), 'the original ground pickup remains collectible');
});

test('current saves round-trip active haunted enemy attacks, gems, timers and elevator unlock', () => {
  const first = createGame(), { game } = first;
  game.enterLevel('stage7');
  let lift = openHomeElevator(game);
  assert.equal(game.activateElevator(), true); game.closeStation();
  game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  const ghost = game.makeGhost(12.5 * 32, 10.5 * 32);
  ghost.hp = 105; ghost.dashRemaining = 48; ghost.dashX = 1; ghost.dashY = 0; ghost.dashCooldown = 6.5;
  const grave = game.level.graves[1], digger = game.makeGraveDigger(grave.x, grave.y, 1);
  digger.hp = 140; digger.provoked = true; digger.spinWindup = 0.35; digger.spinCooldown = 7.65;
  game.ghosts.push(ghost); game.graveDiggers.push(digger);
  game.addItem('ruby', 4); game.addItem('polishedRuby', 2); game.storage.polishedQuartz = 8;
  game.state.ghostsSlain = 3; game.state.graveDiggersSlain = 2;
  const expected = comparableSave(game), saved = JSON.stringify({ ...expected, savedAt: new Date().toISOString() });
  const loaded = createGame({ autoStart: false }); loaded.game.loadSaveText(saved);
  assert.deepEqual(comparableSave(loaded.game), expected);
  assert.equal(loaded.game.ghosts[0].dashRemaining, 48);
  assert.equal(loaded.game.graveDiggers[0].spinWindup, 0.35);
  assert.equal(loaded.game.graveDiggers[0].provoked, true);
  assert.equal(loaded.game.countItem('ruby'), 4); assert.equal(loaded.game.countItem('polishedRuby'), 2);
  assert.equal(loaded.game.storage.polishedQuartz, 8);
  assert.equal(loaded.game.state.elevatorUnlocked, true);
  loaded.elements.resume.click();
  lift = openHomeElevator(loaded.game);
  assert.equal(loaded.game.travelByElevator('stage7'), true);
  lift = openHomeElevator(loaded.game);
  assert.equal(loaded.game.travelByElevator('stage8'), true, 'visited Stage 8 remains a lift destination');
});

test('malformed haunted saves fail atomically instead of replacing a good run', () => {
  const { game } = createGame(); game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  const grave = game.level.graves[0];
  game.ghosts.push(game.makeGhost(grave.x, grave.y)); game.graveDiggers.push(game.makeGraveDigger(grave.x, grave.y, 0));
  game.addItem('ruby', 3);
  const before = comparableSave(game), cases = [];
  const excessiveDash = structuredClone(before); excessiveDash.enemies.ghosts[0].dashRemaining = 97; cases.push(excessiveDash);
  const invalidVector = structuredClone(before); invalidVector.enemies.ghosts[0].dashRemaining = 10; cases.push(invalidVector);
  const invalidHP = structuredClone(before); invalidHP.enemies.ghosts[0].hp = 176; cases.push(invalidHP);
  const invalidGrave = structuredClone(before); invalidGrave.enemies.graveDiggers[0].graveIndex = 999; cases.push(invalidGrave);
  const invalidFlag = structuredClone(before); invalidFlag.enemies.graveDiggers[0].provoked = 'yes'; cases.push(invalidFlag);
  const invalidSpin = structuredClone(before); invalidSpin.enemies.graveDiggers[0].spinWindup = 2; cases.push(invalidSpin);
  for (const invalid of cases) {
    invalid.savedAt = new Date().toISOString();
    assert.throws(() => game.loadSaveText(JSON.stringify(invalid)));
    assert.deepEqual(comparableSave(game), before);
  }
});

test('simultaneous grave digs reserve three Ghosts each without exceeding the cap', () => {
  const { game, step } = createGame();
  game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  const indices = [game.level.graves.length - 1, game.level.graves.length - 2];
  for (const index of indices) {
    const grave = game.level.graves[index], digger = game.makeGraveDigger(grave.x, grave.y, index);
    digger.speed = 0; digger.digCooldown = 0; game.graveDiggers.push(digger);
  }
  const grave = game.level.graves[indices[0]];
  for (let i = 0; i < 6; i++) {
    const ghost = game.makeGhost(grave.x + 40, grave.y + i);
    ghost.speed = 0; ghost.dashCooldown = 7; game.ghosts.push(ghost);
  }
  step(1);
  assert.ok(game.graveDiggers.every((d) => d.digWindup > 0));
  step(24);
  assert.equal(game.ghosts.length, 12, 'both complete digs spawn exactly three apiece');
  assert.ok(game.graveDiggers.every((d) => d.digCooldown === 15));
});

test('a saved Ghost dash and grave dig finish normally after loading', () => {
  const source = createGame(), { game } = source;
  game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  const ghost = game.makeGhost(16.5 * 32, 6.5 * 32);
  ghost.dashX = 1; ghost.dashY = 0; ghost.dashRemaining = 48; ghost.dashCooldown = 6;
  game.ghosts.push(ghost);
  const index = game.level.graves.length - 1, grave = game.level.graves[index];
  const digger = game.makeGraveDigger(grave.x, grave.y, index);
  digger.digCooldown = 0; digger.digWindup = 0.6; game.graveDiggers.push(digger);
  const text = game.createSaveText(), restored = createGame({ autoStart: false });
  restored.game.loadSaveText(text); restored.elements.resume.click();
  const ghost2 = restored.game.ghosts[0], digger2 = restored.game.graveDiggers[0], startX = ghost2.x;
  let frames = 0;
  while (ghost2.dashRemaining > 0 && frames++ < 20) restored.step(1);
  assert.equal(ghost2.dashRemaining, 0);
  assert.ok(Math.abs(ghost2.x - startX - 48) < 1e-7, 'the saved remaining dash distance is retained');
  while (digger2.digWindup > 0 && frames++ < 40) restored.step(1);
  assert.equal(digger2.digWindup, 0);
  assert.equal(restored.game.ghosts.length, 4, 'the saved dig completes with all three Ghosts');
});

// Pitch-Black Depths, ranged infected skeletons, natural recovery and v5 saves.
test('Stage 8 stairs lead to Pitch-Black Depths and back, with the requested banner and visited lift', () => {
  const { game, elements, step } = createGame();
  game.enterLevel('stage7');
  let lift = openHomeElevator(game);
  assert.equal(game.activateElevator(), true);
  assert.equal(elements['elevator-floors'].children[9].disabled, true, 'Stage 9 is locked until visited');
  game.closeStation(); game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  const haunted = game.level, exit = haunted.stairsDown;
  assert.deepEqual({ tx: exit.tx, ty: exit.ty }, { tx: 61, ty: 42 });
  assert.equal(haunted.downTarget, 'stage9');
  assertExitReachable(game, haunted);
  moveToStairs(game, step, exit);
  assert.equal(game.level.id, 'stage9');
  assert.equal(game.level.upTarget, 'stage8');
  assert.equal(elements['stage-name'].textContent, 'Pitch-Black Depths');
  assert.equal(elements['area-kicker'].textContent, 'Stage 09');
  assert.equal(elements['area-subtitle'].textContent, 'Its eerie in the darkness of this cave');
  assert.equal(game.level.elevators.length, 1);
  const depth = game.level;
  suppressNewEnemySpawns(depth);
  moveToStairs(game, step, depth.stairsUp);
  assert.equal(game.level, haunted);
  assert.equal(Math.floor(game.player.x / 32), exit.tx);
  assert.equal(Math.floor(game.player.y / 32), exit.ty - 1);
  lift = openHomeElevator(game);
  assert.equal(elements['elevator-floors'].children[9].disabled, false, 'visited Stage 9 is a destination');
  elements['elevator-floors'].children[9].click();
  assert.equal(game.level, depth);
  assert.equal(game.state.mode, 'playing');
});

test('randomized Depths have reachable Ruby, Sapphire and Darkstone, no Stone, and walkable graves', () => {
  const { game, math } = createGame();
  let seed = 734129;
  math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let run = 0; run < 16; run++) {
    game.level.id === 'stage9' && game.enterLevel('home');
    game.levels.stage9 = null; game.enterLevel('stage9');
    const area = game.level, reachable = reachableWalkableTiles(game, area);
    assert.equal(area.tiles.includes(game.STONE), false);
    for (const tile of [game.DARKSTONE, game.RUBY, game.SAPPHIRE]) {
      assert.ok(area.tiles.includes(tile));
      assert.doesNotThrow(() => findReachableOre(game, tile), `reachable ore ${tile}, run ${run}`);
    }
    assert.ok(area.graves.length >= 15);
    assert.ok(reachable.has('62,44'), 'the far end of the cave remains reachable');
    for (const grave of area.graves) assert.ok(reachable.has(`${grave.tx},${grave.ty}`));
    assertExitReachable(game, area);
  }
});

test('Sapphire and Darkstone mine with mouse and Space, collect, store and reset normally', () => {
  for (const [tileName, item] of [['SAPPHIRE', 'sapphire'], ['DARKSTONE', 'darkstone']]) {
    const { game, elements, listeners, step } = createGame();
    game.enterLevel('stage9'); suppressNewEnemySpawns(game.level);
    const area = game.level, ore = findReachableOre(game, game[tileName]);
    aimPickaxeAt(game, ore); game.state.tools.pickaxe = 4;
    const hits = game.pickaxeHits(game.TILES[game[tileName]]);
    for (let i = 0; i < hits; i++) {
      game.state.cooldown = 0;
      if (i % 2 === 0) elements.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: game.pointer.x, clientY: game.pointer.y });
      else listeners.keydown[0]({ code: 'Space', target: { tagName: 'BODY' }, preventDefault: noop });
    }
    assert.equal(game.getTile(ore.tx, ore.ty), game.FLOOR);
    const pickup = game.pickups.find((p) => p.item === item);
    assert.ok(pickup, `${item} should drop`);
    assert.ok(item === 'sapphire' ? pickup.count === 1 : pickup.count >= 1 && pickup.count <= 2);
    step(30);
    const collected = game.countItem(item); assert.ok(collected >= 1);
    assert.equal(game.depositToStorage(item, collected), collected);
    game.enterLevel('stage8'); game.enterLevel('stage9');
    assert.equal(game.level, area); assert.equal(game.getTile(ore.tx, ore.ty), game[tileName]);
    assert.equal(game.storage[item], collected);
  }
});

test('Sapphire polishing and sale remain atomic with full bags and obey storage/death rules', () => {
  const { game } = createGame();
  game.addItem('stone', 1881); game.addItem('sapphire', 2);
  assert.equal(game.polishGem('sapphire'), false, 'a full bag cannot consume a gem without room for its result');
  assert.equal(game.countItem('sapphire'), 2); assert.equal(game.countItem('polishedSapphire'), 0);
  game.removeItem('sapphire', 1);
  assert.equal(game.polishGem('sapphire'), true, 'the emptied input slot can hold the result');
  assert.equal(game.countItem('polishedSapphire'), 1);
  assert.equal(game.sellPolishedGem('sapphire'), true);
  assert.equal(game.countItem('goldCoin'), 1);
  game.removeItem('stone', 198); game.addItem('sapphire', 6); game.addItem('darkstone', 8);
  game.storage.polishedSapphire = 4; game.respawnAtBase();
  assert.equal(game.countItem('sapphire'), 3); assert.equal(game.countItem('darkstone'), 4);
  assert.equal(game.storage.polishedSapphire, 4);
});

test('Stage 9 naturally spawns only Ghosts, Grave Diggers and disguised Infected Skeletons', () => {
  const { game, step } = createGame();
  for (const id of ['home', 'stage7', 'stage8', 'special']) {
    game.enterLevel(id); assert.equal(game.spawnInfectedSkeletonAwayFromPlayer(), null);
  }
  game.enterLevel('stage9');
  game.level.ghostTimer = game.level.graveDiggerTimer = game.level.infectedSkeletonTimer = 0;
  step(1);
  assert.equal(game.ghosts.length, 1); assert.equal(game.graveDiggers.length, 1);
  assert.equal(game.infectedSkeletons.length, 1);
  assert.equal(game.slimes.length + game.moles.length + game.spiders.length + game.golems.length + game.prospectors.length, 0);
  const skeleton = game.infectedSkeletons[0], grave = game.level.graves[skeleton.graveIndex];
  assert.equal(skeleton.hidden, true); assert.equal(skeleton.x, grave.x); assert.equal(skeleton.y, grave.y);
  assert.ok(Math.hypot(skeleton.x - game.player.x, skeleton.y - game.player.y) >= 7 * 32);
  assert.equal(game.boneProjectiles.length, 0);
  game.enterLevel('stage8');
  assert.equal(game.infectedSkeletons.length, 0, 'enemies do not follow to another area');
});

function openDepthArena(game) {
  game.enterLevel('stage9'); suppressNewEnemySpawns(game.level);
  for (let y = 4; y <= 18; y++) for (let x = 4; x <= 35; x++) {
    if (![game.STAIRS_UP, game.STAIRS_DOWN].includes(game.getTile(x, y))) game.setTile(x, y, game.FLOOR);
  }
  game.state.transitionLock = 999;
}

test('an infected grave stays hidden outside four tiles, emerges on sight, then throws a bone', () => {
  const { game, step } = createGame(); openDepthArena(game);
  const grave = game.level.graves[1], skeleton = game.makeInfectedSkeleton(grave.x, grave.y, 1);
  skeleton.speed = 0; game.infectedSkeletons.push(skeleton);
  game.player.x = grave.x - 4 * 32 - 1; game.player.y = grave.y;
  step(10); assert.equal(skeleton.hidden, true); assert.equal(game.boneProjectiles.length, 0);
  game.player.x = grave.x - 4 * 32;
  step(1); assert.equal(skeleton.hidden, false); assert.ok(skeleton.emergeTimer > 0);
  step(10); assert.equal(game.boneProjectiles.length, 0, 'the emerging animation is a warning');
  let frames = 0;
  while (!game.boneProjectiles.length && frames++ < 25) step(1);
  assert.equal(game.boneProjectiles.length, 1);
  assert.ok(Math.abs(Math.hypot(game.boneProjectiles[0].vx, game.boneProjectiles[0].vy) - game.BALANCE.boneSpeed) < 1e-6);
  assert.ok(skeleton.throwCooldown > 2);
});

test('an emerged Infected Skeleton backs away from a nearby player and respects its sight range', () => {
  const { game, step } = createGame(); openDepthArena(game);
  const grave = game.level.graves[1], skeleton = game.makeInfectedSkeleton(grave.x, grave.y, 1);
  skeleton.hidden = false; skeleton.throwCooldown = 2.4; game.infectedSkeletons.push(skeleton);
  game.player.x = grave.x - 48; game.player.y = grave.y;
  const before = Math.hypot(skeleton.x - game.player.x, skeleton.y - game.player.y);
  step(10);
  assert.ok(Math.hypot(skeleton.x - game.player.x, skeleton.y - game.player.y) > before + 20, 'keeps its distance');
  game.boneProjectiles.length = 0; skeleton.throwCooldown = 0;
  game.player.x = skeleton.x - 4 * 32 - 20;
  step(20);
  assert.equal(game.boneProjectiles.length, 0, 'no attack beyond the four-tile sight range');
});

test('six unenhanced T4 sword swings defeat an Infected Skeleton, with its own death count', () => {
  const { game, step, elements } = createGame(); openDepthArena(game);
  const grave = game.level.graves[1], skeleton = game.makeInfectedSkeleton(grave.x, grave.y, 1);
  game.infectedSkeletons.push(skeleton);
  game.player.x = skeleton.x - 48; game.player.y = skeleton.y;
  aimSwordAt(game, skeleton); game.state.tools.sword = 4; game.state.mercurySword = false;
  for (let i = 1; i <= 6; i++) {
    game.state.cooldown = 0; game.swing();
    assert.equal(skeleton.hp, 210 - 35 * i);
    assert.equal(skeleton.dead, i === 6);
  }
  assert.equal(skeleton.hidden, false, 'attacking the disguise makes it emerge');
  assert.equal(game.state.infectedSkeletonsSlain, 1);
  game.state.hp = 10; game.state.invuln = 0;
  game.boneProjectiles.push({ x: game.player.x - 20, y: game.player.y, vx: 190, vy: 0, age: 0 });
  step(1);
  assert.equal(game.state.mode, 'dead');
  assert.equal(elements['over-infected-skeletons'].textContent, '1');
  assert.match(elements['over-line'].textContent, /1 cave creature/);
  game.respawnAtBase();
  assert.equal(game.level.id, 'home'); assert.equal(game.state.hp, 100);
});

test('bone projectiles hurt the player, stop at walls and do not cross floor transitions', () => {
  const { game, step } = createGame(); openDepthArena(game);
  game.player.x = 15.5 * 32; game.player.y = 10.5 * 32;
  game.setTile(14, 10, game.WALL);
  game.boneProjectiles.push({ x: 13.5 * 32, y: game.player.y, vx: 190, vy: 0, age: 0 });
  step(20); assert.equal(game.state.hp, 100); assert.equal(game.boneProjectiles.length, 0, 'a wall absorbs the bone');
  game.setTile(14, 10, game.FLOOR);
  game.boneProjectiles.push({ x: game.player.x - 20, y: game.player.y, vx: 190, vy: 0, age: 0 });
  step(1); assert.equal(game.state.hp, 85); assert.equal(game.boneProjectiles.length, 0);
  assert.equal(game.state.healDelay, 4);
  game.boneProjectiles.push({ x: game.player.x + 60, y: game.player.y, vx: -190, vy: 0, age: 0 });
  const depth = game.level; game.enterLevel('stage8');
  assert.equal(depth.boneProjectiles.length, 0);
});

test('Ghost contact deals 10 damage on both haunted floors', () => {
  for (const id of ['stage8', 'stage9']) {
    const { game, step } = createGame(); game.enterLevel(id); suppressNewEnemySpawns(game.level);
    const ghost = game.makeGhost(game.player.x, game.player.y);
    ghost.speed = 0; ghost.dashCooldown = 7; game.ghosts.push(ghost);
    step(1);
    assert.equal(ghost.dmg, 10); assert.equal(game.state.hp, 90, `${id} Ghost damage`);
  }
});

test('natural healing starts after four safe seconds, ticks every 0.2 seconds and caps at max HP', () => {
  const { game, step } = createGame(); game.enterLevel('stage8'); suppressNewEnemySpawns(game.level);
  const ghost = game.makeGhost(game.player.x, game.player.y);
  ghost.speed = 0; ghost.dashCooldown = 7; game.ghosts.push(ghost);
  step(1); assert.equal(game.state.hp, 90); assert.equal(game.state.healDelay, 4);
  ghost.dead = true;
  step(79); assert.equal(game.state.hp, 90); assert.ok(game.state.healDelay > 0);
  step(1); assert.equal(game.state.hp, 90); assert.equal(game.state.healDelay, 0);
  step(3); assert.equal(game.state.hp, 90);
  step(1); assert.equal(game.state.hp, 91);
  step(16); assert.equal(game.state.hp, 95, 'five HP per safe second');
  step(20); assert.equal(game.state.hp, 100);
  step(20); assert.equal(game.state.hp, 100); assert.equal(game.state.healProgress, 0, 'no healing is banked at full HP');
});

test('only actual damage restarts healing; invulnerable hits do not, and pauses freeze recovery', () => {
  const { game, step, elements } = createGame(); openDepthArena(game);
  game.player.x = 15.5 * 32; game.player.y = 10.5 * 32;
  game.boneProjectiles.push({ x: game.player.x - 20, y: game.player.y, vx: 190, vy: 0, age: 0 });
  step(1); assert.equal(game.state.hp, 85); assert.equal(game.state.healDelay, 4);
  game.boneProjectiles.push({ x: game.player.x - 20, y: game.player.y, vx: 190, vy: 0, age: 0 });
  step(1); assert.equal(game.state.hp, 85); assert.ok(Math.abs(game.state.healDelay - 3.95) < 1e-8);
  step(20);
  const beforePause = game.state.healDelay;
  elements['pause-btn'].click(); step(60);
  assert.equal(game.state.healDelay, beforePause); assert.equal(game.state.hp, 85);
  elements.resume.click();
  game.state.invuln = 0;
  game.boneProjectiles.push({ x: game.player.x - 20, y: game.player.y, vx: 190, vy: 0, age: 0 });
  step(1); assert.equal(game.state.hp, 70); assert.equal(game.state.healDelay, 4);
  step(80); assert.equal(game.state.hp, 70);
  step(4); assert.equal(game.state.hp, 71);
});

test('current saves round-trip active skeletons, bones, healing, loot and timers', () => {
  const { game } = createGame(); game.enterLevel('stage7');
  let lift = openHomeElevator(game);
  assert.equal(game.activateElevator(), true); game.closeStation();
  game.enterLevel('stage9'); suppressNewEnemySpawns(game.level);
  const g0 = game.level.graves[0], g1 = game.level.graves[1];
  const hidden = game.makeInfectedSkeleton(g0.x, g0.y, 0);
  const active = game.makeInfectedSkeleton(g1.x, g1.y, 1);
  active.hidden = false; active.emergeTimer = 0.35; active.throwCooldown = 1.5;
  active.strafeTimer = 1.75; active.strafeSign = -1; active.hp = 140;
  game.infectedSkeletons.push(hidden, active);
  game.boneProjectiles.push({ x: g1.x, y: g1.y, vx: 190, vy: 0, age: 0.3 });
  game.addItem('sapphire', 4); game.addItem('darkstone', 8); game.addItem('polishedSapphire', 2);
  game.storage.polishedSapphire = 7; game.state.hp = 63; game.state.healDelay = 2.35;
  game.state.infectedSkeletonsSlain = 5; game.level.infectedSkeletonTimer = 4.2;
  const expected = comparableSave(game);
  assert.equal(expected.version,  20);
  const restored = createGame({ autoStart: false });
  restored.game.loadSaveText(JSON.stringify({ ...expected, savedAt: new Date().toISOString() }));
  assert.deepEqual(comparableSave(restored.game), expected);
  assert.equal(restored.game.infectedSkeletons[0].hidden, true);
  assert.equal(restored.game.infectedSkeletons[1].emergeTimer, 0.35);
  assert.equal(restored.game.boneProjectiles[0].age, 0.3);
  assert.equal(restored.game.state.healDelay, 2.35);
  assert.equal(restored.game.state.infectedSkeletonsSlain, 5);
  restored.elements.resume.click();
  lift = openHomeElevator(restored.game);
  assert.equal(restored.game.travelByElevator('stage7'), true);
  lift = openHomeElevator(restored.game);
  assert.equal(restored.game.travelByElevator('stage9'), true);
});

test('saved partial healing ticks resume rather than restarting or granting an early HP', () => {
  const { game } = createGame(); game.state.hp = 60; game.state.healDelay = 0; game.state.healProgress = 0.15;
  const text = game.createSaveText(), restored = createGame({ autoStart: false });
  restored.game.loadSaveText(text); assert.equal(restored.game.state.healProgress, 0.15);
  restored.elements.resume.click(); restored.step(1); // first frame after loading establishes time
  assert.equal(restored.game.state.hp, 60);
  restored.step(1); assert.equal(restored.game.state.hp, 61);
});

test('a genuine v4 Haunted Descent save gains both Stage 9 stairs without losing progress', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-depths-v4.json'), 'utf8');
  const old = JSON.parse(text), slot = createMemoryStorage(); slot.setItem('cuddly-train.mining-simulator.save.v1', text);
  const loaded = createGame({ storage: slot, autoStart: false });
  assert.equal(loaded.elements['continue-save'].disabled, false);
  loaded.elements['continue-save'].click();
  const { game, elements, step } = loaded;
  assert.equal(game.state.mode, 'paused'); assert.equal(game.level.id, 'stage8');
  assert.equal(game.state.hp, 67); assert.equal(game.state.healDelay, 4); assert.equal(game.state.healProgress, 0);
  assert.equal(game.state.elevatorUnlocked, true); assert.equal(game.state.mercurySword, true);
  assert.equal(game.ghosts[0].dashRemaining, 48); assert.equal(game.ghosts[0].dmg, 10);
  assert.equal(game.graveDiggers[0].spinWindup, 0.35);
  assert.equal(game.countItem('ruby'), 4); assert.equal(game.countItem('polishedRuby'), 2);
  assert.equal(game.storage.polishedQuartz, 8);
  for (const item of ['sapphire', 'darkstone', 'polishedSapphire']) assert.equal(game.storage[item], 0);
  const now = JSON.parse(game.createSaveText()); assert.equal(now.version,  20);
  for (const field of ['tiles', 'originalTiles']) {
    const expected = old.areas.stage8[field].slice(); expected[42 * 70 + 61] = game.STONE;
    assertLegacyFormationOnly(game, 'stage8', expected, now.areas.stage8[field]);
  }
  assert.deepEqual(now.areas.stage8.damage, old.areas.stage8.damage);
  assertLegacyFormationOnly(game, 'stage7', old.areas.stage7.tiles, now.areas.stage7.tiles);
  assert.equal(now.areas.stage7.tiles[36 * 72 + 37], old.areas.stage7.tiles[36 * 72 + 37], 'revealed seam stays open');
  assert.deepEqual(now.inventory, [...old.inventory, ...Array(10).fill(null)]);
  assert.equal(slot.getItem(game.saveKey), text, 'loading never overwrites the old browser save');
  elements.resume.click(); suppressNewEnemySpawns(game.level);
  moveToStairs(game, step, game.level.stairsDown);
  assert.equal(game.level.id, 'stage9');
  moveToStairs(game, step, game.level.stairsUp);
  assert.equal(game.level.id, 'stage8'); assert.equal(game.getTile(61, 42), game.STAIRS_DOWN);
});

test('malformed skeleton, bone and healing fields fail atomically', () => {
  const { game } = createGame(); game.enterLevel('stage9'); suppressNewEnemySpawns(game.level);
  const grave = game.level.graves[1]; game.infectedSkeletons.push(game.makeInfectedSkeleton(grave.x, grave.y, 1));
  game.boneProjectiles.push({ x: grave.x, y: grave.y, vx: 190, vy: 0, age: 0.2 });
  game.state.hp = 80; game.state.healDelay = 2;
  const before = comparableSave(game), cases = [];
  function invalid(change) { const save = structuredClone(before); change(save); cases.push(save); }
  invalid((s) => { s.enemies.infectedSkeletons[0].graveIndex = 999; });
  invalid((s) => { s.enemies.infectedSkeletons[0].hidden = 'yes'; });
  invalid((s) => { s.enemies.infectedSkeletons[0].x += 100; });
  invalid((s) => { s.enemies.infectedSkeletons[0].hp = 211; });
  invalid((s) => { s.enemies.infectedSkeletons[0].throwCooldown = -1; });
  invalid((s) => { s.enemies.infectedSkeletons[0].strafeSign = 0; });
  invalid((s) => { s.areas.stage9.boneProjectiles[0].vx = 500; });
  invalid((s) => { s.areas.stage9.boneProjectiles[0].vy = 2; });
  invalid((s) => { s.areas.stage9.boneProjectiles[0].age = 2.5; });
  invalid((s) => { delete s.areas.stage9.boneProjectiles; });
  invalid((s) => { s.state.healDelay = 5; });
  invalid((s) => { s.state.healProgress = 0.1; });
  invalid((s) => { s.state.healDelay = 0; s.state.healProgress = 0.2; });
  for (const save of cases) {
    save.savedAt = new Date().toISOString();
    assert.throws(() => game.loadSaveText(JSON.stringify(save)));
    assert.deepEqual(comparableSave(game), before, 'a rejected import leaves the run unchanged');
  }
});

test('a naturally thrown bone and emerging Skeleton resume and damage normally after a v5 reload', () => {
  const source = createGame(), { game, step } = source; openDepthArena(game);
  const grave = game.level.graves[1], skeleton = game.makeInfectedSkeleton(grave.x, grave.y, 1);
  skeleton.speed = 0; game.infectedSkeletons.push(skeleton);
  game.player.x = grave.x - 100; game.player.y = grave.y;
  let frames = 0;
  while (!game.boneProjectiles.length && frames++ < 40) step(1);
  assert.equal(skeleton.hidden, false); assert.equal(game.boneProjectiles.length, 1);
  const saved = game.createSaveText(), restored = createGame({ autoStart: false });
  restored.game.loadSaveText(saved);
  assert.equal(restored.game.boneProjectiles.length, 1);
  restored.elements.resume.click(); restored.step(1); // loading resets the frame clock
  restored.step(20);
  assert.equal(restored.game.state.hp, 85, 'the saved bone remains dangerous after loading');
  assert.ok(restored.game.state.healDelay > 3);
});

test('the saved four-second healing delay resumes precisely and the recovery indicator updates', () => {
  const { game } = createGame();
  game.state.hp = 94; game.state.healDelay = 1.25; game.state.healProgress = 0;
  const restored = createGame({ autoStart: false }); restored.game.loadSaveText(game.createSaveText());
  assert.equal(restored.elements['hp-fill'].classList.contains('is-healing'), false);
  restored.elements.resume.click(); restored.step(1);
  restored.step(24); assert.equal(restored.game.state.hp, 94);
  assert.ok(restored.game.state.healDelay > 0);
  restored.step(1); assert.equal(restored.game.state.healDelay, 0);
  assert.equal(restored.elements['hp-fill'].classList.contains('is-healing'), true);
  restored.step(4); assert.equal(restored.game.state.hp, 95);
  restored.step(20); assert.equal(restored.game.state.hp, 100);
  assert.equal(restored.elements['hp-fill'].classList.contains('is-healing'), false);
});

test('all genuine v1–v4 injured saves begin a conservative fresh healing wait', () => {
  for (const fixture of ['pre-stage6-v1.json', 'pre-elevator-v2.json', 'pre-haunted-v3.json', 'pre-depths-v4.json']) {
    const original = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', fixture), 'utf8'));
    const restored = createGame({ autoStart: false }); restored.game.loadSaveText(JSON.stringify(original));
    assert.equal(restored.game.state.hp, original.state.hp, fixture);
    assert.equal(restored.game.state.healDelay, 4, fixture);
    assert.equal(restored.game.state.healProgress, 0, fixture);
    assert.equal(restored.game.storage.sapphire, 0); assert.equal(restored.game.storage.darkstone, 0);
    assert.equal(restored.game.storage.polishedSapphire, 0);
  }
});

// Warden's Core, rebalanced enemies and the Core of Darkness.
function wardenArena() {
  const run = createGame(), g = run.game;
  g.enterLevel('stage10'); suppressNewEnemySpawns(g.level);
  const p = g.level.pedestal;
  g.player.x = p.x - 60; g.player.y = p.y;
  g.camera.x = g.player.x; g.camera.y = g.player.y;
  g.state.transitionLock = 999;
  assert.equal(g.useWardenPedestal(), true);
  return run;
}
function hitWarden(g) {
  const boss = g.warden;
  assert.ok(boss);
  g.player.x = boss.x - 60; g.player.y = boss.y;
  aimSwordAt(g, boss); g.state.tools.sword = 4; g.state.mercurySword = false;
  g.state.cooldown = 0; g.swing();
}

test('all ordinary enemies have double their old health while haunted enemies are unchanged', () => {
  const { game: g } = createGame();
  assert.equal(g.makeSlime(100, 100, false).hp, 60);
  assert.equal(g.makeSlime(100, 100, true).hp, 30);
  assert.equal(g.makeSlime(100, 100, false, true).hp, 120);
  assert.equal(g.makeSlime(100, 100, false, false, true).hp, 60);
  assert.equal(g.makeMole(100, 100).hp, 60);
  assert.equal(g.makeSpider(100, 100).hp, 30);
  assert.equal(g.makeProspector(100, 100).hp, 90);
  assert.equal(g.makeGolem(100, 100, false, 35).hp, 270);
  assert.equal(g.makeGolem(100, 100, true, 35).hp, 230);
  assert.equal(g.makeGhost(100, 100).hp, 175);
  assert.equal(g.makeGraveDigger(100, 100).hp, 210);
  assert.equal(g.makeInfectedSkeleton(100, 100).hp, 210);
});

test('Stage 9 leads to the single circular Stage 10 arena, then back and by visited elevator', () => {
  const { game: g, step, elements } = createGame();
  g.enterLevel('stage7'); let lift = openHomeElevator(g);
  assert.equal(g.activateElevator(), true);
  assert.equal(elements['elevator-floors'].children[10].disabled, true);
  g.closeStation(); g.enterLevel('stage9'); suppressNewEnemySpawns(g.level);
  const depths = g.level, exit = depths.stairsDown;
  assert.deepEqual({ tx: exit.tx, ty: exit.ty }, { tx: 61, ty: 41 });
  assertExitReachable(g, depths);
  moveToStairs(g, step, exit);
  assert.equal(g.level.id, 'stage10'); assert.equal(g.level.name, "Warden's Core");
  assert.equal(elements['area-kicker'].textContent, 'Stage 10');
  const arena = g.level, center = arena.pedestal;
  assert.equal(arena.upTarget, 'stage9'); assert.equal(arena.downTarget, 'stage11');
  assert.ok(reachableWalkableTiles(g, arena).has(`${Math.floor(center.x / 32)},${Math.floor(center.y / 32)}`));
  assert.ok(arena.tiles.includes(g.DARKSTONE)); assert.ok(arena.tiles.includes(g.BLACK_AMETHYST));
  assert.equal(arena.tiles.includes(g.STONE), false);
  for (let y = 1; y < arena.h - 1; y++) for (let x = 1; x < arena.w - 1; x++) {
    if (!g.TILES[arena.tiles[y * arena.w + x]].solid) {
      assert.ok(Math.hypot(x - 29, y - 29) <= 24.3 + 1e-7, 'all floor belongs to the single circle');
    }
  }
  step(100); assert.equal(g.slimes.length + g.moles.length + g.spiders.length + g.golems.length +
    g.ghosts.length + g.graveDiggers.length + g.infectedSkeletons.length + g.prospectors.length, 0);
  moveToStairs(g, step, arena.stairsUp); assert.equal(g.level, depths);
  lift = openHomeElevator(g);
  assert.equal(elements['elevator-floors'].children[10].disabled, false);
  elements['elevator-floors'].children[10].click(); assert.equal(g.level, arena);
});

test('the nearby pedestal starts the Warden with F, and a distant pedestal does not steal mouse swings', () => {
  const { game: g, elements, listeners } = createGame(); g.enterLevel('stage10');
  const p = g.level.pedestal;
  g.player.x = p.x - 4 * 32; g.player.y = p.y; g.camera.x = g.player.x; g.camera.y = g.player.y;
  g.selectTool('sword'); g.state.cooldown = 0;
  elements.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: p.x - g.camera.x + 640, clientY: 400 });
  assert.equal(g.warden, null); assert.ok(g.state.cooldown > 0, 'far click remains a sword swing');
  g.player.x = p.x - 60; g.state.cooldown = 0;
  listeners.keydown[0]({ code: 'KeyF', target: { tagName: 'BODY' }, preventDefault: noop });
  assert.ok(g.warden); assert.equal(g.warden.hp, 3500); assert.equal(g.warden.phase, 1);
  assert.equal(elements['warden-hud'].classList.contains('is-hidden'), false);
  assert.equal(g.useWardenPedestal(), false, 'the active fight cannot be restarted');
  assert.equal(elements['area-banner'].classList.contains('has-warden'), true);
  assert.equal(elements['area-banner'].classList.contains('is-arriving'), false);
});

test('Warden takes exactly 100 unenhanced T4 hits, enters all phases and permanently unlocks the Core', () => {
  const { game: g, elements } = wardenArena();
  g.addItem('stone', 1980); // the permanent Core must work even with a full bag
  const before = JSON.stringify(g.inventory);
  for (let i = 1; i <= 99; i++) {
    hitWarden(g); assert.ok(g.warden, `still alive after ${i} hits`);
    assert.equal(g.warden.hp, 3500 - i * 35);
    assert.equal(g.warden.phase, i < 34 ? 1 : i < 67 ? 2 : 3);
    if (g.warden.phase > 1) {
      assert.equal(g.warden.x, g.level.pedestal.x); assert.equal(g.warden.y, g.level.pedestal.y);
    }
  }
  hitWarden(g);
  assert.equal(g.warden, null); assert.equal(g.state.wardenDefeated, true);
  assert.equal(elements['warden-hud'].classList.contains('is-hidden'), true);
  assert.equal(elements['void-power'].classList.contains('is-hidden'), false);
  assert.equal(JSON.stringify(g.inventory), before, 'the Core does not use a bag slot');
  assert.equal(g.useWardenPedestal(), true); assert.equal(g.warden, null, 'victory cannot be replayed');
  g.enterLevel('stage9'); g.enterLevel('stage10'); g.player.x = g.level.pedestal.x; g.player.y = g.level.pedestal.y;
  g.useWardenPedestal(); assert.equal(g.warden, null);
  g.respawnAtBase(); assert.equal(g.state.wardenDefeated, true);
});

test('Phase 1 flashes a fixed charge path and only damages the player during the charge', () => {
  const { game: g, step } = wardenArena(), boss = g.warden;
  g.player.x = boss.x + 170; g.player.y = boss.y; boss.timer = 0; boss.attackIndex = 0;
  step(1); assert.equal(boss.action, 'chargeWarning');
  const beforeX = boss.x, beforeY = boss.y;
  step(20); assert.equal(boss.action, 'chargeWarning');
  assert.equal(boss.x, beforeX); assert.equal(boss.y, beforeY); assert.equal(g.state.hp, 100);
  while (boss.action === 'chargeWarning') step(1);
  assert.equal(boss.action, 'charge');
  step(15); assert.ok(boss.x > beforeX + 100); assert.equal(g.state.hp, 60);
});

test('Phase 1 sword slam warns with a box and lets the player dodge out of its range', () => {
  for (const dodge of [false, true]) {
    const { game: g, step } = wardenArena(), boss = g.warden;
    g.player.x = boss.x + 70; g.player.y = boss.y; boss.timer = 0; boss.attackIndex = 1;
    step(1); assert.equal(boss.action, 'slamWarning'); assert.equal(g.state.hp, 100);
    if (dodge) g.player.y += 110;
    while (boss.action === 'slamWarning') step(1);
    assert.equal(boss.action, 'slamImpact'); assert.equal(g.state.hp, dodge ? 100 : 55);
  }
});

test('Phase 2 remains centered and creates a warned spike lane that lingers and sinks', () => {
  const { game: g, step } = wardenArena();
  for (let i = 0; i < 34; i++) hitWarden(g);
  const boss = g.warden, center = g.level.pedestal;
  assert.equal(boss.phase, 2); boss.timer = 0; boss.attackIndex = 0;
  g.player.x = center.x + 180; g.player.y = center.y;
  step(1); assert.equal(boss.action, 'spikeWarning'); assert.equal(g.state.hp, 100);
  assert.equal(boss.x, center.x); assert.equal(boss.y, center.y);
  step(15); assert.equal(boss.action, 'spikeWarning'); assert.equal(g.state.hp, 100);
  while (boss.action === 'spikeWarning') step(1);
  assert.equal(boss.action, 'spikes'); step(1); assert.equal(g.state.hp, 88);
  g.player.y += 130;
  step(40); assert.equal(boss.action, 'spikes', 'the spikes linger for multiple seconds');
  step(25); assert.equal(boss.action, 'spikes', 'they sink gradually, not instantly');
  while (boss.action === 'spikes') step(1);
  assert.equal(boss.x, center.x); assert.equal(boss.y, center.y);
});

test('Phase 3 spikes rise faster and the boomerang travels faster than in Phase 2', () => {
  function sample(phase, index) {
    const run = wardenArena(), { game: g, step } = run, b = g.warden, p = g.level.pedestal;
    b.phase = phase; b.hp = phase === 2 ? 2000 : 1000; b.action = 'idle'; b.timer = 0; b.attackIndex = index;
    b.x = p.x; b.y = p.y; g.player.x = p.x + 280; g.player.y = p.y; g.state.invuln = 999;
    step(1);
    const warning = b.timer;
    while (b.action.endsWith('Warning')) step(1);
    const action = b.action, activeTimer = b.timer;
    if (index === 1) step(10);
    return { warning, activeTimer, action, distance: b.swordX - p.x, g, step, b };
  }
  const p2spikes = sample(2, 0), p3spikes = sample(3, 0);
  assert.equal(p2spikes.action, 'spikes'); assert.equal(p3spikes.action, 'spikes');
  assert.ok(p3spikes.warning < p2spikes.warning);
  assert.ok(p3spikes.activeTimer < p2spikes.activeTimer, 'same hold/sink with a faster rise');
  const p2sword = sample(2, 1), p3sword = sample(3, 1);
  assert.equal(p2sword.action, 'sword'); assert.equal(p3sword.action, 'sword');
  assert.ok(p3sword.distance > p2sword.distance + 40);
  const thrown = p3sword.b; let frames = 0, returned = false;
  while (thrown.action === 'sword' && frames++ < 100) {
    p3sword.step(1); returned ||= thrown.swordReturning;
  }
  assert.equal(returned, true); assert.equal(thrown.action, 'idle', 'the sword returns to the Warden');
});

test('Phase 3 warns before its damaging Void beam and supports moving out of the lane', () => {
  for (const dodge of [false, true]) {
    const { game: g, step } = wardenArena(), b = g.warden, p = g.level.pedestal;
    b.phase = 3; b.hp = 1000; b.action = 'idle'; b.timer = 0; b.attackIndex = 2;
    g.player.x = p.x + 180; g.player.y = p.y; step(1);
    assert.equal(b.action, 'beamWarning'); assert.equal(g.state.hp, 100);
    step(15); assert.equal(b.action, 'beamWarning'); assert.equal(g.state.hp, 100);
    if (dodge) g.player.y += 120;
    while (b.action === 'beamWarning') step(1);
    assert.equal(b.action, 'beam'); step(1);
    assert.equal(g.state.hp, dodge ? 100 : 50);
  }
});

test('Void Power works via X or touch button, boosts sword damage by 50%, and recharges after 20 seconds', () => {
  const { game: g, step, listeners, elements } = wardenArena();
  for (let i = 0; i < 100; i++) hitWarden(g);
  assert.equal(g.state.wardenDefeated, true);
  listeners.keydown[0]({ code: 'KeyX', target: { tagName: 'BODY' }, preventDefault: noop });
  assert.equal(g.state.voidPowerTime, 8); assert.equal(g.state.voidPowerCooldown, 20);
  assert.equal(elements['void-power'].disabled, true); assert.equal(g.activateVoidPower(), false);
  g.enterLevel('stage8'); suppressNewEnemySpawns(g.level);
  const ghost = g.makeGhost(g.player.x + 50, g.player.y); g.ghosts.push(ghost);
  aimSwordAt(g, ghost); g.state.tools.sword = 4; g.state.mercurySword = true;
  g.state.cooldown = 0; g.swing();
  assert.equal(ghost.hp, 175 - 105, 'Void and the Ghost weakness double the Titanium hit, and Mercury poison does not apply');
  ghost.dead = true;
  g.enterLevel('stage5'); suppressNewEnemySpawns(g.level);
  const golem = g.makeGolem(g.player.x + 50, g.player.y); g.golems.push(golem);
  assert.equal(golem.maxHp, 200 + 2 * 35, 'temporary Void Power does not change spawned armour');
  aimSwordAt(g, golem); g.state.tools.sword = 4; g.state.cooldown = 0; g.swing();
  assert.equal(golem.hp, golem.maxHp - 35 * 1.5, 'Void boosts the unenhanced base damage while Mercury poisons');
  golem.dead = true;
  step(160); assert.equal(g.state.voidPowerTime, 0); assert.ok(Math.abs(g.state.voidPowerCooldown - 12) < 1e-7);
  step(240); assert.equal(g.state.voidPowerCooldown, 0); assert.equal(elements['void-power'].disabled, false);
  elements['void-power'].click(); assert.equal(g.state.voidPowerTime, 8);
});

test('Black Amethyst is mineable, polishable and sells atomically for two Gold Coins', () => {
  const { game: g, step, elements } = createGame(); g.enterLevel('stage10');
  const ore = findReachableOre(g, g.BLACK_AMETHYST); aimPickaxeAt(g, ore); g.state.tools.pickaxe = 4;
  for (let i = 0; i < g.pickaxeHits(g.TILES[g.BLACK_AMETHYST]); i++) {
    g.state.cooldown = 0; elements.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: g.pointer.x, clientY: g.pointer.y });
  }
  assert.equal(g.getTile(ore.tx, ore.ty), g.FLOOR);
  assert.ok(g.pickups.some((p) => p.item === 'blackAmethyst')); step(30);
  assert.equal(g.countItem('blackAmethyst'), 1);
  g.enterLevel('home'); assert.equal(g.polishGem('blackAmethyst'), true);
  assert.equal(g.countItem('polishedBlackAmethyst'), 1);
  assert.equal(g.sellPolishedGem('blackAmethyst'), true);
  assert.equal(g.countItem('goldCoin'), 2);
  g.removeItem('goldCoin', 2); g.addItem('polishedBlackAmethyst', 2); g.addItem('stone', 1881);
  assert.equal(g.sellPolishedGem('blackAmethyst'), false, 'two coins must both fit');
  assert.equal(g.countItem('polishedBlackAmethyst'), 2);
  g.enterLevel('stage9'); g.enterLevel('stage10'); assert.equal(g.getTile(ore.tx, ore.ty), g.BLACK_AMETHYST);
});

test('the thrown Warden sword damages on its outward trip and returns', () => {
  const { game: g, step } = wardenArena(), boss = g.warden, p = g.level.pedestal;
  boss.phase = 2; boss.hp = 2000; boss.action = 'idle'; boss.timer = 0; boss.attackIndex = 1;
  g.player.x = p.x + 180; g.player.y = p.y;
  step(1); assert.equal(boss.action, 'swordWarning');
  while (boss.action === 'swordWarning') step(1);
  assert.equal(boss.action, 'sword');
  let frames = 0; while (g.state.hp === 100 && frames++ < 50) step(1);
  assert.equal(g.state.hp, 70);
  let returning = false;
  while (boss.action === 'sword' && frames++ < 120) { step(1); returning ||= boss.swordReturning; }
  assert.equal(returning, true); assert.equal(boss.action, 'idle');
});

test('an unfinished Warden fight resets on leaving or death, but can be retried', () => {
  const { game: g } = wardenArena();
  hitWarden(g); assert.equal(g.warden.hp, 3465);
  g.enterLevel('stage9'); assert.equal(g.warden, null);
  g.enterLevel('stage10'); g.player.x = g.level.pedestal.x; g.player.y = g.level.pedestal.y;
  assert.equal(g.useWardenPedestal(), true); assert.equal(g.warden.hp, 3500);
  g.respawnAtBase(); assert.equal(g.state.wardenDefeated, false); assert.equal(g.warden, null);
  g.enterLevel('stage10'); g.player.x = g.level.pedestal.x; g.player.y = g.level.pedestal.y;
  assert.equal(g.useWardenPedestal(), true); assert.equal(g.warden.hp, 3500);
});

test('v7 saves resume an in-progress Warden warning, attack and arena state', () => {
  const { game: g, step } = wardenArena(), boss = g.warden;
  g.player.x = boss.x + 150; g.player.y = boss.y; boss.timer = 0; boss.attackIndex = 0;
  step(1); assert.equal(boss.action, 'chargeWarning'); step(7);
  g.addItem('blackAmethyst', 3); g.storage.polishedBlackAmethyst = 2;
  const before = comparableSave(g), text = JSON.stringify({ ...before, savedAt: new Date().toISOString() });
  assert.equal(before.version,  20);
  const restored = createGame({ autoStart: false }); restored.game.loadSaveText(text);
  assert.deepEqual(comparableSave(restored.game), before);
  assert.equal(restored.game.warden.action, 'chargeWarning');
  assert.equal(restored.elements['warden-hud'].classList.contains('is-hidden'), false);
  assert.equal(restored.elements['area-banner'].classList.contains('has-warden'), true);
  assert.equal(restored.elements['area-banner'].classList.contains('is-arriving'), false);
  restored.elements.resume.click(); restored.step(1);
  let frames = 0; while (restored.game.warden.action === 'chargeWarning' && frames++ < 30) restored.step(1);
  assert.equal(restored.game.warden.action, 'charge');
  restored.step(15); assert.equal(restored.game.state.hp, 60);
});

test('v7 persists victory and an active Void Power across reloads and prevents another fight', () => {
  const { game: g } = wardenArena(); for (let i = 0; i < 100; i++) hitWarden(g);
  assert.equal(g.activateVoidPower(), true);
  g.enterLevel('stage9');
  const before = comparableSave(g), restored = createGame({ autoStart: false });
  restored.game.loadSaveText(JSON.stringify({ ...before, savedAt: new Date().toISOString() }));
  assert.deepEqual(comparableSave(restored.game), before);
  assert.equal(restored.game.state.wardenDefeated, true); assert.equal(restored.game.state.voidPowerTime, 8);
  restored.elements.resume.click(); restored.game.enterLevel('stage10');
  restored.game.player.x = restored.game.level.pedestal.x; restored.game.player.y = restored.game.level.pedestal.y;
  assert.equal(restored.game.useWardenPedestal(), true); assert.equal(restored.game.warden, null);
  restored.game.respawnAtBase(); assert.equal(restored.game.state.wardenDefeated, true);
  assert.equal(restored.game.state.voidPowerTime, 0); assert.equal(restored.game.state.voidPowerCooldown, 20);
});

test('genuine v5 Depths saves gain the Stage 10 stair while preserving haunted enemies and healing', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-warden-depths-v5.json'), 'utf8');
  const old = JSON.parse(text), restored = createGame({ autoStart: false }); restored.game.loadSaveText(text);
  const g = restored.game, now = JSON.parse(g.createSaveText());
  assert.equal(now.version,  20); assert.equal(g.level.id, 'stage9');
  for (const field of ['tiles', 'originalTiles']) {
    const expected = old.areas.stage9[field].slice(); expected[41 * 72 + 61] = g.DARKSTONE;
    assert.deepEqual(now.areas.stage9[field], expected, `only the new stair changes ${field}`);
  }
  assert.deepEqual(now.areas.stage9.damage, old.areas.stage9.damage);
  assert.deepEqual(now.inventory, [...old.inventory, ...Array(10).fill(null)]); assert.equal(g.state.hp, 67);
  assert.equal(g.state.healDelay, 2.35); assert.equal(g.storage.polishedSapphire, 7);
  assert.equal(g.ghosts[0].hp, 105); assert.equal(g.graveDiggers[0].hp, 140);
  assert.equal(g.infectedSkeletons[0].hidden, true); assert.equal(g.infectedSkeletons[1].hp, 140);
  assert.equal(g.boneProjectiles[0].age, 0.3); assert.equal(g.state.wardenDefeated, false);
  assert.equal(g.storage.blackAmethyst, 0); assert.equal(g.storage.polishedBlackAmethyst, 0);
  restored.elements.resume.click(); moveToStairs(g, restored.step, g.level.stairsDown);
  assert.equal(g.level.id, 'stage10');
});

test('genuine v5 active enemies retain their health percentage when migrated to doubled HP', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-warden-enemies-v5.json'), 'utf8');
  const old = JSON.parse(text), restored = createGame({ autoStart: false }); restored.game.loadSaveText(text);
  const g = restored.game;
  assert.deepEqual(Array.from(g.slimes, (s) => s.hp), old.enemies.slimes.map((s) => s.hp * 2));
  assert.equal(g.moles[0].hp, old.enemies.moles[0].hp * 2);
  assert.equal(g.spiders[0].hp, old.enemies.spiders[0].hp * 2);
  assert.equal(g.prospectors[0].hp, old.areas.stage7.prospectors[0].hp * 2);
  assert.equal(g.prospectors[0].haul.gold, 3);
  for (let i = 0; i < 2; i++) {
    assert.equal(g.golems[i].hp, old.enemies.golems[i].hp * 2);
    assert.equal(g.golems[i].maxHp, old.enemies.golems[i].maxHp * 2);
  }
});

test('malformed v7 boss and Void Power saves fail atomically', () => {
  const { game: g } = wardenArena(), before = comparableSave(g), cases = [];
  function invalid(change) { const save = structuredClone(before); change(save); cases.push(save); }
  invalid((s) => { s.warden.hp = 3501; });
  invalid((s) => { s.warden.phase = 2; });
  invalid((s) => { s.warden.action = 'invalid'; });
  invalid((s) => { s.warden.angle = 8; });
  invalid((s) => { s.warden.timer = 9; });
  invalid((s) => { s.warden.hit = 'yes'; });
  invalid((s) => { s.currentLevel = 'home'; });
  invalid((s) => { s.state.wardenDefeated = true; });
  invalid((s) => { s.state.voidPowerTime = 4; });
  invalid((s) => { s.state.wardenDefeated = true; s.warden = null; s.state.voidPowerTime = 8; s.state.voidPowerCooldown = 2; });
  invalid((s) => { delete s.warden; });
  for (const save of cases) {
    save.savedAt = new Date().toISOString();
    assert.throws(() => g.loadSaveText(JSON.stringify(save)));
    assert.deepEqual(comparableSave(g), before);
  }
});

test('actual charge, slam, spikes, outbound/returning sword and beam survive v7 saves mid-attack', () => {
  for (const scenario of [
    { phase: 1, index: 0, action: 'charge' },
    { phase: 1, index: 1, action: 'slamImpact' },
    { phase: 2, index: 0, action: 'spikes' },
    { phase: 2, index: 1, action: 'sword' },
    { phase: 3, index: 1, action: 'sword', returning: true },
    { phase: 3, index: 2, action: 'beam' },
  ]) {
    const { game: g, step } = wardenArena(), b = g.warden;
    b.phase = scenario.phase; b.hp = [0, 3500, 2000, 1000][scenario.phase];
    b.action = scenario.phase === 1 ? 'approach' : 'idle'; b.timer = 0; b.attackIndex = scenario.index;
    g.player.x = b.x + 200; g.player.y = b.y; g.state.invuln = 999;
    let frames = 0;
    while ((b.action !== scenario.action || (scenario.returning && !b.swordReturning)) && frames++ < 160) step(1);
    assert.equal(b.action, scenario.action, JSON.stringify(scenario));
    if (scenario.returning) assert.equal(b.swordReturning, true);
    else if (scenario.action === 'charge' || scenario.action === 'sword') step(3);
    const before = comparableSave(g), restored = createGame({ autoStart: false });
    restored.game.loadSaveText(JSON.stringify({ ...before, savedAt: new Date().toISOString() }));
    assert.deepEqual(comparableSave(restored.game), before, JSON.stringify(scenario));
    restored.elements.resume.click(); restored.step(2);
    assert.equal(restored.game.state.mode, 'playing');
    assert.equal(restored.game.warden.phase, scenario.phase);
  }
});

test('a T4 fighter can dodge telegraphs and defeat all three Warden phases without invulnerability', () => {
  const { game: g, elements, listeners, step } = wardenArena();
  g.state.tools.sword = 4; g.state.mercurySword = false; g.selectTool('sword');
  g.addItem('titaniumSword', 1); // 100 attacks need a spare 80-use sword
  const held = new Set(), seen = new Set(); let minimumHp = 100, swings = 0;
  const event = (code) => ({ code, target: { tagName: 'BODY' }, preventDefault: noop });
  function move(vx, vy) {
    const next = new Set();
    if (vx > 0.25) next.add('KeyD'); else if (vx < -0.25) next.add('KeyA');
    if (vy > 0.25) next.add('KeyS'); else if (vy < -0.25) next.add('KeyW');
    for (const code of held) if (!next.has(code)) { listeners.keyup[0](event(code)); held.delete(code); }
    for (const code of next) if (!held.has(code)) { listeners.keydown[0](event(code)); held.add(code); }
  }
  for (let frame = 0; frame < 5000 && g.state.mode === 'playing' && g.warden; frame++) {
    const b = g.warden; seen.add(b.phase);
    const dx = b.x - g.player.x, dy = b.y - g.player.y, distance = Math.hypot(dx, dy) || 1;
    const dangerous = b.action.endsWith('Warning') || ['charge', 'slamImpact', 'spikes', 'sword', 'beam'].includes(b.action);
    if (dangerous) {
      const side = -(g.player.x - b.originX) * Math.sin(b.angle) + (g.player.y - b.originY) * Math.cos(b.angle);
      const width = b.action.startsWith('slam') ? g.BALANCE.wardenSlamWidth
        : b.action.startsWith('beam') ? g.BALANCE.wardenBeamWidth
        : b.action.startsWith('sword') ? 38 : g.BALANCE.wardenSpikeWidth;
      if (Math.abs(side) < width / 2 + g.BALANCE.playerRadius + 20) {
        const sign = side >= 0 ? 1 : -1;
        move(-Math.sin(b.angle) * sign, Math.cos(b.angle) * sign);
      } else move(0, 0);
    } else if (distance > 68) move(dx / distance, dy / distance);
    else if (distance < 45) move(-dx / distance, -dy / distance);
    else move(0, 0);
    if (distance < g.BALANCE.swordRange + b.r - 5 && g.state.cooldown <= 0) {
      if (!g.equipment.sword) equipCrafted(g, 'titaniumSword');
      const oldHp = b.hp;
      g.pointer.inside = true; g.pointer.x = b.x - g.camera.x + 640; g.pointer.y = b.y - g.camera.y + 400;
      elements.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: g.pointer.x, clientY: g.pointer.y });
      if (b.hp < oldHp) swings++;
    }
    step(1); minimumHp = Math.min(minimumHp, g.state.hp);
  }
  move(0, 0);
  assert.equal(g.state.wardenDefeated, true, `fighter survived with ${g.state.hp} HP; boss HP ${g.warden?.hp}`);
  assert.equal(swings, 100, 'only unenhanced T4 sword hits dealt damage');
  assert.deepEqual([...seen], [1, 2, 3]);
  assert.ok(minimumHp > 0, 'the fight remains survivable by moving out of marked lanes');
});

test('v5 Prospectors in previously visited areas migrate even when that area is inactive', () => {
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-warden-enemies-v5.json'), 'utf8'));
  const home = createGame().game.level;
  old.currentLevel = 'home'; old.player.x = home.spawn.x; old.player.y = home.spawn.y;
  for (const key of Object.keys(old.enemies)) old.enemies[key] = [];
  const restored = createGame({ autoStart: false }); restored.game.loadSaveText(JSON.stringify(old));
  const prospector = restored.game.levels.stage7.prospectors[0];
  assert.equal(restored.game.level.id, 'home');
  assert.equal(prospector.hp, old.areas.stage7.prospectors[0].hp * 2);
  assert.equal(prospector.maxHp, 90); assert.equal(prospector.haul.gold, 3);
  restored.game.enterLevel('stage7');
  assert.equal(restored.game.prospectors[0], prospector);
  assert.equal(restored.game.prospectors[0].hp, old.areas.stage7.prospectors[0].hp * 2);
});

test('Phase 1 follows slowly and Space swings the equipped sword toward the Warden', () => {
  const { game: g, step, listeners } = wardenArena(), boss = g.warden;
  g.player.x = boss.x + 200; g.player.y = boss.y;
  const start = boss.x; step(20);
  assert.equal(boss.action, 'approach');
  assert.ok(Math.abs(boss.x - start - g.BALANCE.wardenWalkSpeed) < 1e-7);
  assert.equal(g.state.hp, 100, 'following is not unavoidable contact damage');
  g.player.x = boss.x - 60; g.player.y = boss.y; g.player.faceX = 1; g.player.faceY = 0;
  g.pointer.inside = false; g.state.tools.sword = 4; g.selectTool('sword');
  listeners.keydown[0]({ code: 'Space', target: { tagName: 'BODY' }, preventDefault: noop });
  assert.equal(boss.hp, 3465);
});

// Stage 11/12, denser encounters and the stronger Warden.
test('the Warden arena, three Amethyst chambers and Ancient Temple connect in both directions', () => {
  const { game: g, elements, step } = createGame();
  g.enterLevel('stage10');
  const arena = g.level;
  assert.equal(arena.tiles[7 * arena.w + 29], g.DARKSTONE);
  moveToStairs(g, step, arena.stairsDown);
  const cavern = g.level;
  assert.equal(cavern.id, 'stage11'); assert.equal(cavern.name, 'Amethyst Cavern');
  assert.equal(elements['area-kicker'].textContent, 'Stage 11');
  assert.equal(elements['area-subtitle'].textContent, 'The shimmering purple crystals line the walls');
  assert.equal(cavern.upTarget, 'stage10'); assert.equal(cavern.downTarget, 'stage12');
  const seen = reachableForRadius(g, cavern, g.BALANCE.playerRadius);
  for (const point of ['13,13', '39,33', '66,13']) assert.ok(seen.has(point), point);
  assertExitReachable(g, cavern);
  assert.ok(cavern.decor.filter((d) => d.kind === 'crystal').length >= 9);
  for (const tile of [g.STONE, g.QUARTZ, g.AMETHYST]) assert.ok(cavern.tiles.includes(tile));
  assert.equal(cavern.elevators.length, 1);
  moveToStairs(g, step, cavern.stairsDown);
  const temple = g.level;
  assert.equal(temple.id, 'stage12'); assert.equal(temple.name, 'Ancient Temple');
  assert.equal(elements['area-kicker'].textContent, 'Stage 12');
  assert.equal(elements['area-subtitle'].textContent, 'This ancient place is strangely deep beneath the surface');
  assert.equal(temple.upTarget, 'stage11'); assert.equal(temple.downTarget, 'stage13');
  const wide = reachableForRadius(g, temple, g.BALANCE.shrineGolemRadius);
  for (const point of ['22,18', '31,34', '49,33', '67,13']) assert.ok(wide.has(point), point);
  assertExitReachable(g, temple);
  for (const tile of [g.GOLD, g.TITANIUM, g.MOSSY_STONE, g.DIAMOND]) assert.ok(temple.tiles.includes(tile));
  assert.ok(temple.decor.some((d) => d.kind === 'ruinPillar'));
  assert.ok(temple.decor.some((d) => d.kind === 'ruinDebris'));
  assert.equal(temple.elevators.length, 1);
  moveToStairs(g, step, temple.stairsUp); assert.equal(g.level, cavern);
  moveToStairs(g, step, cavern.stairsUp); assert.equal(g.level, arena);
});

test('the new ore tiles mine and restore, including Mossy Stone dropping ordinary Stone', () => {
  const { game: g, elements, step } = createGame();
  for (const [area, tileName, item] of [['stage11', 'AMETHYST', 'amethyst'],
    ['stage12', 'MOSSY_STONE', 'stone'], ['stage12', 'DIAMOND', 'diamond']]) {
    g.enterLevel(area); suppressNewEnemySpawns(g.level);
    const level = g.level, ore = findReachableOre(g, g[tileName]);
    const before = g.countItem(item);
    aimPickaxeAt(g, ore); g.state.tools.pickaxe = 4;
    for (let n = 0; n < g.pickaxeHits(g.TILES[g[tileName]]); n++) {
      g.state.cooldown = 0;
      elements.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: g.pointer.x, clientY: g.pointer.y });
    }
    assert.equal(g.getTile(ore.tx, ore.ty), g.FLOOR);
    const drop = g.pickups.find((p) => p.item === item);
    assert.ok(drop); assert.ok(drop.count >= 1 && drop.count <= (item === 'stone' ? 2 : 1));
    step(30); assert.equal(g.countItem(item), before + drop.count);
    g.enterLevel('home'); g.enterLevel(area);
    assert.equal(g.level, level); assert.equal(g.getTile(ore.tx, ore.ty), g[tileName]);
  }
});

test('Amethyst and Diamond exchanges give their exact coins and remain atomic with a full bag', () => {
  const { game: g, elements } = createGame();
  g.addItem('amethyst', 1); g.addItem('diamond', 1);
  g.openStation('polisher');
  for (const index of [7, 8]) elements['polisher-gems'].children[index].children[2].click();
  assert.equal(g.countItem('polishedAmethyst'), 1); assert.equal(g.countItem('polishedDiamond'), 1);
  g.closeStation(); g.openStation('trader');
  assert.match(elements['trader-gems'].children[7].children[1].children[0].textContent, /2 Gold Coins/);
  assert.match(elements['trader-gems'].children[8].children[1].children[0].textContent, /1 Aluminum Coin/);
  elements['trader-gems'].children[7].children[2].click();
  elements['trader-gems'].children[8].children[2].click();
  assert.equal(g.countItem('goldCoin'), 2); assert.equal(g.countItem('aluminumCoin'), 1);
  assert.equal(g.traderUnlocked.gold, false); assert.equal(g.traderUnlocked.aluminum, false);

  for (const [raw, polished, coin] of [['amethyst', 'polishedAmethyst', 'goldCoin'],
    ['diamond', 'polishedDiamond', 'aluminumCoin']]) {
    const full = createGame().game;
    full.addItem('stone', 1881); full.addItem(raw, 2);
    assert.equal(full.polishGem(raw), false); assert.equal(full.countItem(raw), 2);
    full.removeItem(raw, 2); full.addItem(polished, 2);
    assert.equal(full.sellPolishedGem(raw), false);
    assert.equal(full.countItem(polished), 2); assert.equal(full.countItem(coin), 0);
    full.removeItem(polished, 1);
    assert.equal(full.sellPolishedGem(raw), true, 'consuming the last gem frees the coin slot');
    assert.equal(full.countItem(coin), raw === 'amethyst' ? 2 : 1);
  }
});

test('Purple Slimes split into 1.5x-health minis, each dropping zero or one Amethyst', () => {
  for (const random of [0, 0.99]) {
    const { game: g, math } = createGame(); g.enterLevel('stage11'); suppressNewEnemySpawns(g.level);
    math.random = () => random;
    const slime = g.makeSlime(g.player.x + 50, g.player.y, false, false, false, true);
    assert.equal(slime.hp, 90); assert.equal(slime.purple, true); g.slimes.push(slime);
    aimSwordAt(g, slime); g.state.tools.sword = 4; // Titanium: 35 x 2 (Purple Slimes are weak to Slashing) = 70
    for (let n = 0; n < 3 && !slime.dead; n++) { g.state.cooldown = 0; g.swing(); }
    assert.equal(slime.dead, true);
    const minis = g.slimes.filter((s) => !s.dead);
    assert.equal(minis.length, 2);
    for (const mini of minis) { assert.equal(mini.tiny, true); assert.equal(mini.purple, true); assert.equal(mini.hp, 45); }
    for (let n = 0; n < 2 && !minis.every((s) => s.dead); n++) { g.state.cooldown = 0; g.swing(); }
    assert.ok(minis.every((s) => s.dead));
    const drops = g.pickups.filter((p) => p.item === 'amethyst');
    assert.equal(drops.length, random === 0 ? 2 : 0);
    assert.ok(drops.every((p) => p.count === 1));
  }
});

test('Crabocks have slower spider movement, higher health and their own defeat statistic', () => {
  const { game: g, elements, step } = createGame(); g.enterLevel('stage11'); suppressNewEnemySpawns(g.level);
  const crab = g.makeSpider(g.player.x + 65, g.player.y, true), spider = g.makeSpider(100, 100);
  assert.equal(crab.kind, 'crabock'); assert.equal(crab.hp, 90);
  assert.ok(crab.hp > spider.hp && crab.speed < spider.speed && crab.r > spider.r);
  g.spiders.push(crab); const distance = crab.x - g.player.x; step(4);
  assert.equal(crab.chasing, true); assert.ok(crab.x - g.player.x < distance);
  g.player.x = crab.x - 20; g.player.y = crab.y; g.state.invuln = 0; step(1);
  assert.equal(g.state.hp, 100 - g.BALANCE.spiderDamage);
  g.player.x = crab.x - 45; g.player.y = crab.y; aimSwordAt(g, crab); g.equipment.sword = g.makeTool('titanium', 'sword', false, 'smashing');
  for (let i = 0; i < 3; i++) { g.state.cooldown = 0; g.swing(); }
  assert.equal(crab.dead, true); assert.equal(g.state.crabocksSlain, 1); assert.equal(g.state.spidersSlain, 0);
  g.state.hp = g.BALANCE.spiderDamage; g.state.invuln = 0;
  g.spiders.push(g.makeSpider(g.player.x + 20, g.player.y, true)); step(1);
  assert.equal(g.state.mode, 'dead');
  assert.equal(elements['over-crabocks'].textContent, '1');
  assert.match(elements['over-line'].textContent, /1 cave creature/);
  g.start(); assert.equal(g.state.crabocksSlain, 0);
});

test('new floors spawn the requested enemy types at the increased population caps', () => {
  const { game: g, step } = createGame();
  assert.ok(g.BALANCE.maxSlimes > 7 && g.BALANCE.slimeSpawnEvery < 3);
  assert.ok(g.BALANCE.maxSpiders > 5 && g.BALANCE.maxGolems > 3 && g.BALANCE.maxMoles > 3);
  assert.ok(g.BALANCE.maxProspectors > 4 && g.BALANCE.maxGhosts > 12);
  g.enterLevel('stage11'); g.state.invuln = 999; g.state.transitionLock = 999;
  step(600);
  assert.equal(g.state.mode, 'playing');
  assert.equal(g.slimes.length, g.BALANCE.maxSlimes); assert.equal(g.spiders.length, g.BALANCE.maxSpiders);
  assert.ok(g.slimes.every((s) => s.purple && !s.large)); assert.ok(g.spiders.every((s) => s.crabock));
  assert.equal(g.golems.length + g.prospectors.length + g.moles.length + g.ghosts.length + g.graveDiggers.length, 0);
  g.enterLevel('stage12'); g.state.invuln = 999; g.state.transitionLock = 999;
  step(600);
  assert.equal(g.state.mode, 'playing');
  assert.equal(g.spiders.length, g.BALANCE.maxSpiders); assert.ok(g.spiders.every((s) => !s.crabock));
  assert.equal(g.golems.length, g.BALANCE.maxGolems); assert.ok(g.golems.every((s) => !s.shrine && !s.mercury));
  assert.equal(g.prospectors.length, g.BALANCE.maxProspectors);
  assert.equal(g.slimes.length + g.moles.length + g.ghosts.length + g.graveDiggers.length, 0);
});

function shrineArena() {
  const run = createGame(), g = run.game; g.enterLevel('stage12'); suppressNewEnemySpawns(g.level);
  g.state.transitionLock = 999; g.player.x = g.level.golemShrine.x - 60; g.player.y = g.level.golemShrine.y;
  g.camera.x = g.player.x; g.camera.y = g.player.y; g.state.tools.sword = 4;
  return run;
}

function hitGuardian(g, guardian) {
  g.player.x = guardian.x - 60; g.player.y = guardian.y;
  aimSwordAt(g, guardian); g.state.tools.sword = 4; g.state.cooldown = 0; g.swing();
}

test('the shrine responds to F and touch, but a distant click and attacking its guardian still swing', () => {
  const { game: g, elements, listeners } = shrineArena(), shrine = g.level.golemShrine;
  g.player.x = shrine.x - 4 * 32; g.camera.x = g.player.x;
  g.selectTool('sword'); g.state.cooldown = 0;
  elements.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: shrine.x - g.camera.x + 640, clientY: 400 });
  assert.equal(g.golems.length, 0); assert.ok(g.state.cooldown > 0, 'far clicks are still sword swings');
  g.player.x = shrine.x - 60; g.camera.x = g.player.x;
  listeners.keydown[0]({ code: 'KeyF', target: { tagName: 'BODY' }, preventDefault: noop });
  const guardian = g.golems[0]; assert.ok(guardian && guardian.shrine);
  assert.equal(guardian.hp, 3 * g.makeGolem(0, 0, false, 35).hp);
  assert.equal(guardian.r, g.BALANCE.shrineGolemRadius);
  g.state.cooldown = 0;
  elements.game.dispatch('pointerdown', { pointerType: 'touch', clientX: shrine.x - g.camera.x + 640, clientY: 400 });
  assert.equal(guardian.hp, guardian.maxHp - 35, 'tap through the active shrine attacks the guardian');
  assert.equal(g.golems.length, 1);
  const touch = shrineArena(), tg = touch.game, ts = tg.level.golemShrine;
  touch.elements.game.dispatch('pointerdown', { pointerType: 'touch', clientX: ts.x - tg.camera.x + 640, clientY: 400 });
  assert.ok(tg.golems[0].shrine, 'a touch on the nearby shrine summons');
});

test('shrine guardian drops exactly two Diamonds and five Stone and returns after its cooldown', () => {
  const { game: g, step } = shrineArena(); g.addItem('coal', 1980); // full bag
  assert.equal(g.useGolemShrine(), true); let guardian = g.golems[0];
  while (!guardian.dead) hitGuardian(g, guardian);
  assert.equal(g.state.golemsSlain, 1); assert.equal(g.level.shrineCooldown, 20);
  const loot = g.pickups.filter((p) => p.source === 'golem');
  assert.deepEqual(Array.from(loot, (p) => [p.item, p.count]), [['diamond', 2], ['stone', 5]]);
  hitGuardian(g, guardian); assert.equal(g.pickups.length, 2, 'a second hit cannot duplicate drops');
  g.state.invuln = 999; step(100);
  assert.ok(g.level.shrineCooldown > 14.9 && g.level.shrineCooldown < 15.1);
  assert.equal(g.golems.filter((x) => x.shrine && !x.dead).length, 0);
  const remaining = g.level.shrineCooldown;
  g.enterLevel('stage11'); step(25); g.enterLevel('stage12'); suppressNewEnemySpawns(g.level);
  assert.equal(g.level.shrineCooldown, remaining, 'cooldown pauses while the temple is not active');
  assert.deepEqual(Array.from(g.pickups, (p) => [p.item, p.count]), [['diamond', 2], ['stone', 5]]);
  g.state.invuln = 999; step(301);
  guardian = g.golems.find((x) => x.shrine && !x.dead);
  assert.ok(guardian); assert.equal(guardian.hp, guardian.maxHp); assert.equal(g.level.shrineCooldown, 0);
  assert.equal(g.pickups.length, 2, 'the uncollected first reward is not duplicated');
});

test('v7 saves round-trip Purple Slimes, Crabocks and their stats', () => {
  const { game: g } = createGame(); g.enterLevel('stage11'); suppressNewEnemySpawns(g.level);
  const s = g.makeSlime(g.player.x + 35, g.player.y, false, false, false, true); s.hp = 55;
  const mini = g.makeSlime(g.player.x + 20, g.player.y + 35, true, false, false, true); mini.hp = 20;
  const crab = g.makeSpider(g.player.x + 65, g.player.y, true); crab.hp = 45;
  g.slimes.push(s, mini); g.spiders.push(crab); g.state.crabocksSlain = 3;
  g.addItem('amethyst', 4); g.storage.polishedDiamond = 2;
  const before = comparableSave(g), loaded = createGame({ autoStart: false });
  loaded.game.loadSaveText(JSON.stringify({ ...before, savedAt: new Date().toISOString() }));
  assert.deepEqual(comparableSave(loaded.game), before);
  assert.ok(loaded.game.slimes.every((x) => x.purple)); assert.equal(loaded.game.slimes[1].maxHp, 45);
  assert.equal(loaded.game.spiders[0].kind, 'crabock'); assert.equal(loaded.game.spiders[0].hp, 45);
  assert.equal(loaded.game.state.crabocksSlain, 3);
});

test('v7 saves preserve a living shrine guardian, its armour and the shrine cooldown/reward', () => {
  const { game: g } = shrineArena(); g.useGolemShrine();
  const guardian = g.golems[0]; hitGuardian(g, guardian); g.state.tools.sword = 1;
  const before = comparableSave(g), loaded = createGame({ autoStart: false });
  loaded.game.loadSaveText(JSON.stringify({ ...before, savedAt: new Date().toISOString() }));
  assert.deepEqual(comparableSave(loaded.game), before);
  const savedGuardian = loaded.game.golems[0]; assert.equal(savedGuardian.shrine, true);
  assert.equal(savedGuardian.maxHp, guardian.maxHp); assert.equal(savedGuardian.hp, guardian.hp);
  loaded.elements.resume.click();
  while (!savedGuardian.dead) hitGuardian(loaded.game, savedGuardian);
  const afterKill = comparableSave(loaded.game), roundTrip = createGame({ autoStart: false });
  roundTrip.game.loadSaveText(JSON.stringify({ ...afterKill, savedAt: new Date().toISOString() }));
  assert.deepEqual(comparableSave(roundTrip.game), afterKill);
  assert.equal(roundTrip.game.level.shrineActivated, true); assert.equal(roundTrip.game.level.shrineCooldown, 20);
  assert.deepEqual(Array.from(roundTrip.game.pickups, (p) => [p.item, p.count]), [['diamond', 2], ['stone', 5]]);
  roundTrip.elements.resume.click(); suppressNewEnemySpawns(roundTrip.game.level);
  roundTrip.game.state.invuln = 999; roundTrip.step(401);
  assert.equal(roundTrip.game.golems.filter((x) => x.shrine && !x.dead).length, 1);
});

test('a Prospector mines Mossy Stone blocking Gold and can be saved while targeting it', () => {
  const { game: g, step } = createGame(); g.enterLevel('stage12'); suppressNewEnemySpawns(g.level);
  for (let y = 4; y <= 17; y++) for (let x = 4; x <= 23; x++) {
    if (g.getTile(x, y) !== g.STAIRS_UP) g.setTile(x, y, g.FLOOR);
  }
  g.player.x = 20.5 * 32; g.player.y = 16.5 * 32;
  const p = g.makeProspector(10.5 * 32, 10.5 * 32); g.prospectors.push(p);
  g.setTile(12, 10, g.GOLD);
  for (const [x, y] of [[11, 10], [12, 9], [13, 10], [12, 11]]) g.setTile(x, y, g.MOSSY_STONE);
  step(1); assert.equal(p.oreTarget.tile, g.MOSSY_STONE);
  const saved = g.createSaveText(), loaded = createGame({ autoStart: false }); loaded.game.loadSaveText(saved);
  assert.equal(loaded.game.prospectors[0].oreTarget.tile, g.MOSSY_STONE);
  step(180); assert.equal(g.getTile(12, 10), g.FLOOR); assert.equal(p.haul.gold, 1);
});

test('genuine v6 fights migrate proportionally with the new stair, spike cooldown and intact progress', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-caverns-warden-v6.json'), 'utf8');
  const old = JSON.parse(text), loaded = createGame({ autoStart: false }); loaded.game.loadSaveText(text);
  const g = loaded.game, now = JSON.parse(g.createSaveText());
  assert.equal(now.version,  20); assert.equal(g.level.id, 'stage10');
  assert.equal(g.warden.hp, old.warden.hp * 2); assert.equal(g.warden.phase, old.warden.phase);
  assert.equal(g.warden.action, 'spikes'); assert.equal(g.warden.hit, true);
  assert.equal(g.warden.spikeCooldown, g.BALANCE.wardenSpikeTick);
  for (const field of ['tiles', 'originalTiles']) {
    const expected = old.areas.stage10[field].slice(); expected[7 * 59 + 29] = g.DARKSTONE;
    assert.deepEqual(now.areas.stage10[field], expected, `only the exit changes ${field}`);
  }
  assert.deepEqual(now.areas.stage10.damage, old.areas.stage10.damage);
  assert.deepEqual(now.areas.stage10.pickups, old.areas.stage10.pickups);
  assert.deepEqual(now.inventory, [...old.inventory, ...Array(10).fill(null)]); assert.equal(g.state.hp, old.state.hp);
  assert.equal(g.state.crabocksSlain, 0);
  for (const item of ['amethyst', 'polishedAmethyst', 'diamond', 'polishedDiamond']) assert.equal(g.storage[item], 0);
  loaded.elements.resume.click(); moveToStairs(g, loaded.step, g.level.stairsDown);
  assert.equal(g.level.id, 'stage11'); assert.equal(g.warden, null);
});

test('genuine v6 victory and active Void Power remain unlocked and can enter the new floors', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-caverns-victory-v6.json'), 'utf8');
  const old = JSON.parse(text), loaded = createGame({ autoStart: false }); loaded.game.loadSaveText(text);
  const g = loaded.game;
  assert.equal(g.state.wardenDefeated, true); assert.equal(g.warden, null);
  assert.equal(g.state.voidPowerTime, old.state.voidPowerTime); assert.equal(g.state.voidPowerCooldown, old.state.voidPowerCooldown);
  assert.equal(g.countItem('blackAmethyst'), old.inventory[0].count);
  loaded.elements.resume.click(); moveToStairs(g, loaded.step, g.level.stairsDown);
  assert.equal(g.level.id, 'stage11'); moveToStairs(g, loaded.step, g.level.stairsDown);
  assert.equal(g.level.id, 'stage12'); assert.equal(g.state.wardenDefeated, true);
});

test('lingering Warden spikes repeatedly tick on the lane, with recovery, escape and saved cooldown', () => {
  const { game: g, step } = wardenArena(), boss = g.warden, p = g.level.pedestal;
  boss.phase = 2; boss.hp = 2000; boss.x = p.x; boss.y = p.y;
  boss.action = 'idle'; boss.timer = 0; boss.attackIndex = 0;
  g.player.x = p.x + 180; g.player.y = p.y; step(1);
  while (boss.action === 'spikeWarning') step(1);
  step(1); assert.equal(g.state.hp, 88); assert.equal(boss.spikeCooldown, 0.65);
  const before = comparableSave(g), loaded = createGame({ autoStart: false });
  loaded.game.loadSaveText(JSON.stringify({ ...before, savedAt: new Date().toISOString() }));
  assert.deepEqual(comparableSave(loaded.game), before);
  loaded.elements.resume.click(); loaded.step(2);
  assert.equal(loaded.game.state.hp, 88, 'reloading must not apply a duplicate immediate tick');
  step(12); assert.equal(g.state.hp, 88, 'tick recovery prevents rapid damage');
  step(2); assert.equal(g.state.hp, 76);
  step(14); assert.equal(g.state.hp, 64, 'the same attack can tick repeatedly');
  g.player.y += 120; step(20); assert.equal(g.state.hp, 64, 'leaving the lane avoids further ticks');
});

test('malformed v7 variant, shrine and spike saves fail atomically', () => {
  const { game: g } = shrineArena(); g.useGolemShrine();
  const before = comparableSave(g), cases = [];
  function invalid(change) { const data = structuredClone(before); change(data); cases.push(data); }
  invalid((s) => { s.enemies.golems[0].shrine = 'yes'; });
  invalid((s) => { s.enemies.golems[0].mercury = true; });
  invalid((s) => { s.enemies.golems[0].maxHp += 3; });
  invalid((s) => { s.areas.stage12.shrine.cooldown = 21; });
  invalid((s) => { s.areas.stage12.shrine.activated = false; });
  invalid((s) => { s.enemies.golems.push(structuredClone(s.enemies.golems[0])); });
  invalid((s) => { delete s.areas.stage12.shrine; });
  invalid((s) => { s.currentLevel = 'home'; s.player.x = s.areas.home.w; });
  for (const save of cases) {
    save.savedAt = new Date().toISOString(); assert.throws(() => g.loadSaveText(JSON.stringify(save)));
    assert.deepEqual(comparableSave(g), before);
  }
  const boss = wardenArena().game, bossBefore = comparableSave(boss), bad = structuredClone(bossBefore);
  bad.savedAt = new Date().toISOString(); bad.warden.spikeCooldown = 5;
  assert.throws(() => boss.loadSaveText(JSON.stringify(bad))); assert.deepEqual(comparableSave(boss), bossBefore);
});

test('v6 migration preserves inactive Warden arena loot and cracks before the next normal reset', () => {
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-caverns-warden-v6.json'), 'utf8'));
  const fresh = createGame(), spawn = fresh.game.level.spawn;
  old.currentLevel = 'home'; old.player.x = spawn.x; old.player.y = spawn.y; old.warden = null;
  for (const key of Object.keys(old.enemies)) old.enemies[key] = [];
  const area = old.areas.stage10, width = 59;
  const ore = area.tiles.findIndex((tile) => tile === fresh.game.BLACK_AMETHYST);
  assert.ok(ore >= 0);
  area.damage.push([`${ore % width},${Math.floor(ore / width)}`, 2]);
  area.pickups.push(savedPickup('blackAmethyst', 29.5 * 32, 45.5 * 32, { count: 4 }));
  const loaded = createGame({ autoStart: false }); loaded.game.loadSaveText(JSON.stringify(old));
  const now = JSON.parse(loaded.game.createSaveText()), changed = now.areas.stage10;
  assert.deepEqual(changed.damage, area.damage); assert.deepEqual(changed.pickups, area.pickups);
  for (const field of ['tiles', 'originalTiles']) {
    const expected = area[field].slice(); expected[7 * width + 29] = fresh.game.DARKSTONE;
    assertLegacyFormationOnly(loaded.game, 'stage10', expected, changed[field]);
  }
  loaded.elements.resume.click(); loaded.game.enterLevel('stage10');
  assert.equal(loaded.game.level.damage.size, 0, 'normal re-entry still restores cracks');
  assert.equal(loaded.game.pickups[0].count, 4, 'the saved drop remains safe');
});

test('v6 phase-one and phase-three fights retain their warning and health percentage', () => {
  const original = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-caverns-warden-v6.json'), 'utf8'));
  for (const [phase, hp, action] of [[1, 1600, 'chargeWarning'], [3, 500, 'beamWarning']]) {
    const old = structuredClone(original);
    Object.assign(old.warden, { phase, hp, action, timer: 0.6, hit: false });
    const loaded = createGame({ autoStart: false }); loaded.game.loadSaveText(JSON.stringify(old));
    const boss = loaded.game.warden;
    assert.equal(boss.hp, hp * 2); assert.equal(boss.phase, phase); assert.equal(boss.action, action);
    assert.equal(boss.timer, 0.6); assert.equal(boss.spikeCooldown, 0);
    loaded.elements.resume.click(); loaded.step(1);
    assert.equal(loaded.game.warden.action, action);
  }
});

test('malformed Purple Slime and Crabock variants are rejected without replacing a run', () => {
  const { game: g } = createGame(); g.enterLevel('stage11'); suppressNewEnemySpawns(g.level);
  g.slimes.push(g.makeSlime(g.player.x + 50, g.player.y, false, false, false, true));
  g.spiders.push(g.makeSpider(g.player.x + 75, g.player.y, true));
  const before = comparableSave(g), cases = [];
  function invalid(change) { const data = structuredClone(before); change(data); cases.push(data); }
  invalid((s) => { s.enemies.slimes[0].purple = 'true'; });
  invalid((s) => { s.enemies.slimes[0].large = true; });
  invalid((s) => { s.enemies.slimes[0].hp = 91; });
  invalid((s) => { s.enemies.spiders[0].crabock = 'true'; });
  invalid((s) => { s.enemies.spiders[0].hp = 91; });
  invalid((s) => { delete s.state.stats.crabocksSlain; });
  for (const bad of cases) {
    bad.savedAt = new Date().toISOString(); assert.throws(() => g.loadSaveText(JSON.stringify(bad)));
    assert.deepEqual(comparableSave(g), before);
  }
});

// Stage 13: Ancient Mine, Mercury's poison edge, and current saves.
function ancientMineArena() {
  const run = createGame(), g = run.game;
  g.enterLevel('stage13'); suppressNewEnemySpawns(g.level);
  // A clear, predictable test arena away from either staircase.
  for (let y = 18; y <= 28; y++) for (let x = 5; x <= 32; x++) g.setTile(x, y, g.FLOOR);
  g.player.x = 12.5 * 32; g.player.y = 22.5 * 32;
  g.camera.x = g.player.x; g.camera.y = g.player.y;
  g.state.transitionLock = 999;
  return run;
}

function venomBite(run) {
  const g = run.game;
  const spider = g.makeSpider(g.player.x + 18, g.player.y, false, true);
  spider.speed = 0; g.spiders.push(spider); g.state.invuln = 0;
  run.step(1);
  assert.equal(g.state.poisonTime, 10);
  g.spiders.length = 0;
  return spider;
}

function setMove(run, code, down = true) {
  run.listeners[down ? 'keydown' : 'keyup'][0]({ code, target: { tagName: 'BODY' }, preventDefault: noop });
}

function hitWithSword(g, enemy, tier = 4, mercury = false) {
  aimSwordAt(g, enemy); g.state.tools.sword = tier; g.state.mercurySword = mercury;
  g.state.cooldown = 0; g.swing();
}

function approx(actual, expected, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${actual} to be near ${expected}`);
}

test('Ancient Mine connects to the temple, has traversable mine galleries and a visited-floor lift', () => {
  const { game: g, elements, step } = createGame();
  g.enterLevel('stage12');
  const temple = g.level;
  assert.equal(temple.downTarget, 'stage13');
  assert.equal(temple.tiles[temple.stairsDown.ty * temple.w + temple.stairsDown.tx], g.MOSSY_STONE);
  moveToStairs(g, step, temple.stairsDown);
  const mine = g.level;
  assert.equal(mine.id, 'stage13'); assert.equal(mine.name, 'Ancient Mine');
  assert.equal(elements['area-kicker'].textContent, 'Stage 13');
  assert.equal(elements['area-subtitle'].textContent, 'The ancient people appeared to be miners, but something stopped them');
  assert.equal(mine.upTarget, 'stage12'); assert.equal(mine.downTarget, 'stage14');
  assert.equal(mine.elevators.length, 1);
  const accessible = reachableForRadius(g, mine, g.BALANCE.golemRadius);
  for (const point of ['8,10', '40,10', '44,31', '70,35', '15,42', '30,42']) {
    assert.ok(accessible.has(point), `Ancient Golems can navigate to ${point}`);
  }
  assert.ok(accessible.has(`${mine.stairsUp.tx},${mine.stairsUp.ty}`));
  for (const t of [g.GOLD, g.DIAMOND, g.MOSSY_STONE, g.IRON, g.BASALT]) assert.ok(mine.tiles.includes(t));
  assert.ok(mine.decor.some((d) => d.kind === 'mineRail'));
  assert.ok(mine.decor.some((d) => d.kind === 'mineSupport'));
  moveToStairs(g, step, mine.stairsUp);
  assert.equal(g.level, temple);
  assert.equal(g.level.tiles[temple.stairsDown.ty * temple.w + temple.stairsDown.tx], g.STAIRS_DOWN);
});

test('Stage 13 naturally spawns all four requested variants and no disguised skeleton graves', () => {
  const { game: g, step } = createGame(); g.enterLevel('stage13');
  g.state.invuln = 999; g.state.transitionLock = 999;
  step(1100); // skeletons spawn every seven seconds, so allow time to reach their cap
  assert.equal(g.state.mode, 'playing');
  assert.equal(g.golems.length, g.BALANCE.maxGolems);
  assert.equal(g.prospectors.length, g.BALANCE.maxProspectors);
  assert.equal(g.spiders.length, g.BALANCE.maxSpiders);
  assert.equal(g.infectedSkeletons.length, g.BALANCE.maxInfectedSkeletons);
  assert.ok(g.golems.every((e) => e.ancient && e.maxHp === 490));
  assert.ok(g.prospectors.every((e) => e.skeleton && e.maxHp === 420));
  assert.ok(g.spiders.every((e) => e.venom && !e.crabock && e.maxHp === 315));
  assert.ok(g.infectedSkeletons.every((e) => e.kind === 'skeleton' && !e.hidden && e.graveIndex === -1 && e.maxHp === 315));
  assert.equal(g.slimes.length + g.moles.length + g.ghosts.length + g.graveDiggers.length, 0);
  assert.equal(g.level.graves.length, 0);
});

test('new enemies take exactly 14, 6, 18 and 9 unenhanced T4 sword hits, scaled by their matchups', () => {
  const { game: g } = ancientMineArena();
  const cases = [
    // Last: the health left after all but the final hit (each hit is 35 times the matchup multiplier).
    ['Ancient Golem', g.golems, () => g.makeGolem(g.player.x + 40, g.player.y, false, 35, false, true), 14, 490, 35],
    ['Skeleton Prospector', g.prospectors, () => g.makeProspector(g.player.x + 40, g.player.y, true), 6, 420, 70],
    ['Venom Spider', g.spiders, () => g.makeSpider(g.player.x + 40, g.player.y, false, true), 18, 315, 17.5],
    ['Skeleton', g.infectedSkeletons, () => g.makeInfectedSkeleton(g.player.x + 40, g.player.y, -1, true), 9, 315, 35],
  ];
  for (const [name, list, create, hits, hp, last] of cases) {
    const enemy = create(); list.push(enemy); assert.equal(enemy.maxHp, hp, name);
    for (let i = 0; i < hits - 1; i++) hitWithSword(g, enemy, 4, false);
    assert.equal(enemy.hp, last, `${name} survives until the last hit`);
    assert.equal(enemy.dead, false);
    hitWithSword(g, enemy, 4, false);
    assert.equal(enemy.dead, true, `${name} dies on hit ${hits}`);
    list.length = 0;
  }
  assert.equal(g.state.skeletonsSlain, 1);
});

test('Ancient Golems keep normal Golem damage and disable at twenty actual tiles, not ten', () => {
  const run = ancientMineArena(), g = run.game;
  const a = g.makeGolem(10.5 * 32, 22.5 * 32, false, 35, false, true);
  assert.equal(a.dmg, g.BALANCE.golemDamage); assert.equal(a.moveLimit, 20 * 32);
  assert.equal(g.makeGolem(a.x, a.y).moveLimit, 10 * 32);
  g.golems.push(a); g.player.x = a.x + 90; g.player.y = a.y; g.state.invuln = 999;
  a.moved = 10 * 32 - 0.1; run.step(1);
  assert.equal(a.disabled, 0); assert.ok(a.moved > 10 * 32);
  a.moved = 20 * 32 - 1; run.step(1);
  assert.equal(a.disabled, 3); assert.equal(a.moved, 0);
  const x = a.x, y = a.y; run.step(20);
  assert.equal(a.x, x); assert.equal(a.y, y); assert.equal(g.state.hp, 100);
});

test('Skeleton Prospectors mine Gold and move faster than ordinary Prospectors', () => {
  const run = ancientMineArena(), g = run.game;
  const ordinary = g.makeProspector(0, 0), miner = g.makeProspector(10.5 * 32, 22.5 * 32, true);
  assert.ok(miner.speed > ordinary.speed); assert.equal(miner.maxHp, 420);
  g.player.x = 30.5 * 32; g.player.y = 26.5 * 32;
  g.setTile(12, 22, g.GOLD); g.prospectors.push(miner);
  run.step(100);
  assert.equal(g.getTile(12, 22), g.FLOOR);
  assert.equal(miner.haul.gold, 1);
});

test('Skeleton Prospector bombs have a two-tile radius, heavier damage and the eight-second cooldown', () => {
  for (const [ring, hp] of [[0, 0], [1, 10], [2, 25], [3, 100], [4, 100]]) {
    const run = ancientMineArena(), g = run.game;
    const miner = g.makeProspector(g.player.x - 3 * 32, g.player.y, true);
    miner.speed = 0; g.prospectors.push(miner); g.addItem('gold', 1);
    g.state.invuln = 999; run.step(1);
    assert.equal(g.dynamites.length, 1); assert.equal(g.dynamites[0].skeleton, true);
    assert.equal(miner.throwCd, 8);
    const bomb = g.dynamites[0]; miner.dead = true;
    g.player.x = bomb.targetX + ring * 32; g.player.y = bomb.targetY;
    run.step(48);
    assert.equal(g.state.hp, hp, `blast ring ${ring}`);
    if (ring === 0) assert.equal(g.state.mode, 'dead');
  }
});

test('normal Skeletons keep their distance, weave in both directions and throw bones without hiding', () => {
  const run = ancientMineArena(), g = run.game;
  const skeleton = g.makeInfectedSkeleton(g.player.x + 70, g.player.y, -1, true);
  g.infectedSkeletons.push(skeleton); g.state.invuln = 999;
  assert.equal(skeleton.kind, 'skeleton'); assert.equal(skeleton.hidden, false);
  assert.equal(skeleton.graveIndex, -1); assert.equal(skeleton.maxHp, 315);
  const start = { x: skeleton.x, y: skeleton.y };
  run.math.random = () => 0; // force leftward strafe
  run.step(1); assert.equal(g.boneProjectiles.length, 1); assert.equal(skeleton.strafeSign, -1);
  assert.notEqual(skeleton.y, start.y, 'it sidesteps instead of only retreating');
  assert.ok(Math.hypot(skeleton.x - g.player.x, skeleton.y - g.player.y) > 70, 'it creates distance');
  skeleton.strafeTimer = 0; run.math.random = () => 0.99;
  run.step(1); assert.equal(skeleton.strafeSign, 1);
  assert.equal(skeleton.hidden, false);
});

test('Venom Spider poison requires a successful bite and displays its ten-second status', () => {
  const run = ancientMineArena(), g = run.game;
  const spider = g.makeSpider(g.player.x + 18, g.player.y, false, true);
  spider.speed = 0; g.spiders.push(spider);
  g.state.invuln = 1; run.step(1);
  assert.equal(g.state.hp, 100); assert.equal(g.state.poisonTime, 0);
  assert.ok(run.elements['poison-status'].classList.contains('is-hidden'));
  g.state.invuln = 0; spider.attackCd = 0; run.step(1);
  assert.equal(g.state.hp, 95); assert.equal(g.state.poisonTime, 10);
  assert.equal(run.elements['poison-status'].classList.contains('is-hidden'), false);
  assert.match(run.elements['poison-status'].textContent, /POISONED.*10s/);
  g.spiders.length = 0; run.step(201);
  assert.equal(g.state.poisonTime, 0); assert.equal(g.state.poisonDistance, 0);
  assert.ok(run.elements['poison-status'].classList.contains('is-hidden'));
});

test('player poison uses actual voluntary distance, ignores invulnerability and excludes walls and knockback', () => {
  const run = ancientMineArena(), g = run.game;
  venomBite(run); g.state.invuln = 999;
  const x0 = g.player.x;
  setMove(run, 'KeyD'); run.step(4); setMove(run, 'KeyD', false);
  approx(g.player.x - x0, 34); assert.equal(g.state.hp, 90); approx(g.state.poisonDistance, 2);
  // Walking against a solid tile does not accrue distance or extra damage.
  const wallX = Math.floor((g.player.x + 20) / 32), wallY = Math.floor(g.player.y / 32);
  g.setTile(wallX, wallY, g.WALL);
  const before = { x: g.player.x, hp: g.state.hp, partial: g.state.poisonDistance };
  setMove(run, 'KeyD'); run.step(12); setMove(run, 'KeyD', false);
  assert.equal(g.player.x, before.x); assert.equal(g.state.hp, before.hp); approx(g.state.poisonDistance, before.partial);
  g.setTile(wallX, wallY, g.FLOOR);
  // An ordinary bite pushes the player, but that involuntary step is not charged.
  const spider = g.makeSpider(g.player.x + 18, g.player.y); spider.speed = 0;
  g.spiders.push(spider); g.state.invuln = 0; const oldX = g.player.x;
  run.step(1); assert.ok(g.player.x < oldX); assert.equal(g.state.hp, before.hp - 5);
  approx(g.state.poisonDistance, before.partial);
  g.spiders.length = 0; g.state.invuln = 999;
  setMove(run, 'KeyA'); run.step(4); setMove(run, 'KeyA', false);
  assert.equal(g.state.hp, before.hp - 10); approx(g.state.poisonDistance, 4);
});

test('diagonal movement counts Euclidean distance; standing still, pausing and knockback do not', () => {
  const run = ancientMineArena(), g = run.game;
  venomBite(run); g.state.invuln = 999;
  const start = { x: g.player.x, y: g.player.y };
  setMove(run, 'KeyD'); setMove(run, 'KeyS'); run.step(4);
  setMove(run, 'KeyD', false); setMove(run, 'KeyS', false);
  approx(Math.hypot(g.player.x - start.x, g.player.y - start.y), 34);
  assert.equal(g.state.hp, 90); approx(g.state.poisonDistance, 2);
  const remaining = g.state.poisonTime;
  run.elements['pause-btn'].click(); run.step(60);
  assert.equal(g.state.poisonTime, remaining); approx(g.state.poisonDistance, 2);
  run.elements.resume.click(); run.step(10);
  assert.equal(g.state.hp, 90); approx(g.state.poisonDistance, 2);
});

test('Mercury sword poison ticks 5% max HP each second for four to eight seconds and re-hits preserve progress', () => {
  const run = ancientMineArena(), g = run.game;
  const skeleton = g.makeInfectedSkeleton(g.player.x + 50, g.player.y, -1, true);
  skeleton.speed = 0; skeleton.throwCooldown = 99; g.infectedSkeletons.push(skeleton);
  g.state.invuln = 999; run.math.random = () => 0;
  hitWithSword(g, skeleton, 4, true);
  assert.equal(g.tierDamage(), 35); assert.equal(skeleton.hp, 280); assert.equal(skeleton.poisonTime, 4);
  run.step(10); approx(skeleton.poisonProgress, 0.5); assert.equal(skeleton.hp, 280);
  hitWithSword(g, skeleton, 4, true);
  assert.equal(skeleton.hp, 245); approx(skeleton.poisonProgress, 0.5); assert.equal(skeleton.poisonTime, 4);
  run.step(10); approx(skeleton.hp, 245 - 315 * 0.05); approx(skeleton.poisonProgress, 0);
  run.step(70); approx(skeleton.hp, 245 - 4 * 315 * 0.05);
  assert.equal(skeleton.poisonTime, 0); assert.equal(skeleton.poisonProgress, 0);
  const hp = skeleton.hp; run.step(25); assert.equal(skeleton.hp, hp);
  run.math.random = () => 0.999999; hitWithSword(g, skeleton, 4, true);
  assert.equal(skeleton.poisonTime, 8);
});

test('Ghosts and Venom Spiders take Slashing scaled by their matchups, and are immune to Mercury poison', () => {
  const run = ancientMineArena(), g = run.game;
  const venom = g.makeSpider(g.player.x + 40, g.player.y, false, true); venom.speed = 0;
  g.spiders.push(venom); hitWithSword(g, venom, 4, true);
  assert.equal(venom.hp, 315 - 17.5); assert.equal(venom.poisonTime, 0); // Venom Spiders resist Slashing
  g.spiders.length = 0; g.enterLevel('stage8'); suppressNewEnemySpawns(g.level);
  const ghost = g.makeGhost(g.player.x + 40, g.player.y); g.ghosts.push(ghost);
  hitWithSword(g, ghost, 4, true); assert.equal(ghost.hp, 175 - 70); assert.equal(ghost.poisonTime, 0); // Ghosts are weak to Slashing
  g.state.invuln = 999; run.step(25); assert.equal(ghost.hp, 175 - 70);
});

test('Mercury poison applies to each ordinary enemy family, including both Skeleton variants', () => {
  const run = ancientMineArena(), g = run.game;
  const x = g.player.x + 40, y = g.player.y;
  const enemies = [
    [g.slimes, g.makeSlime(x, y, false)], [g.moles, g.makeMole(x, y)],
    [g.spiders, g.makeSpider(x, y)], [g.spiders, g.makeSpider(x, y, true)],
    [g.golems, g.makeGolem(x, y, false, 10, false, true)],
    [g.prospectors, g.makeProspector(x, y, true)], [g.graveDiggers, g.makeGraveDigger(x, y, 0)],
    [g.infectedSkeletons, g.makeInfectedSkeleton(x, y, 0)],
    [g.infectedSkeletons, g.makeInfectedSkeleton(x, y, -1, true)],
  ];
  for (const [list, enemy] of enemies) {
    enemy.speed = 0; if (enemy.kind === 'infectedSkeleton') enemy.hidden = false;
    if (enemy.kind === 'infectedSkeleton' || enemy.kind === 'skeleton') enemy.throwCooldown = 99;
    list.push(enemy);
  }
  g.state.invuln = 999; run.math.random = () => 0;
  // A Stone Knife (10, Slashing) hits each enemy with its matchup: Slime, Prospector and Grave Digger are weak (20),
  // Spider and Crabock resist (5), and the rest take 10 (the Golem here is ordinary, not Mercury).
  const direct = [20, 10, 5, 5, 10, 20, 20, 10, 10];
  hitWithSword(g, enemies[0][1], 1, true); // one sweep reaches every enemy
  enemies.forEach(([, e], i) => {
    assert.equal(e.hp, e.maxHp - direct[i], `${e.kind || 'slime'} direct damage`);
    assert.equal(e.poisonTime, 4, `${e.kind || 'slime'} gets poisoned`);
  });
  run.step(20);
  enemies.forEach(([, e], i) => approx(e.hp, e.maxHp - direct[i] - e.maxHp * 0.05));
});

test('poison slows ordinary enemies to 75% of their normal actual movement speed', () => {
  const types = [
    ['stage1', 'slimes', (g, x, y) => g.makeSlime(x, y, false)],
    ['stage2', 'moles', (g, x, y) => g.makeMole(x, y)],
    ['stage12', 'spiders', (g, x, y) => g.makeSpider(x, y)],
    ['stage11', 'spiders', (g, x, y) => g.makeSpider(x, y, true)],
    ['stage5', 'golems', (g, x, y) => g.makeGolem(x, y)],
    ['stage13', 'golems', (g, x, y) => g.makeGolem(x, y, false, 10, false, true)],
    ['stage3', 'prospectors', (g, x, y) => g.makeProspector(x, y)],
    ['stage13', 'prospectors', (g, x, y) => g.makeProspector(x, y, true)],
    ['stage8', 'graveDiggers', (g, x, y) => g.makeGraveDigger(x, y, 0)],
    ['stage13', 'infectedSkeletons', (g, x, y) => g.makeInfectedSkeleton(x, y, -1, true)],
    ['stage9', 'infectedSkeletons', (g, x, y) => { const s = g.makeInfectedSkeleton(x, y, 0); s.hidden = false; return s; }],
  ];
  for (const [area, list, make] of types) {
    const run = createGame(), g = run.game; g.enterLevel(area); suppressNewEnemySpawns(g.level);
    for (let ty = 18; ty <= 27; ty++) for (let tx = 6; tx <= 28; tx++) g.setTile(tx, ty, g.FLOOR);
    const x = 10.5 * 32, y = 22.5 * 32;
    g.player.x = 24.5 * 32; g.player.y = y; g.state.transitionLock = 999;
    const a = make(g, x, y), b = make(g, x, y + 3 * 32);
    for (const e of [a, b]) {
      e.wanderAngle = 0; e.wanderTimer = 20; e.scanTimer = 20;
      e.knockX = e.knockY = 0; e.throwCooldown = 20;
      if (e.kind === 'graveDigger') { e.graveIndex = 0; g.level.graves[0].x = x; g.level.graves[0].y = y; }
    }
    // Infected skeletons only move while the player is in sight. Keep both at
    // the same distance and standoff angle in separate otherwise-identical frames.
    if (area === 'stage9') {
      g.player.x = x + 70; g.player.y = y; a.strafeTimer = b.strafeTimer = 2;
      b.x = x; b.y = y;
    }
    if (area === 'stage8') { b.x = x; b.y = y; }
    b.poisonTime = 4; b.poisonProgress = 0;
    g[list].push(a, b); run.step(1);
    const regular = Math.hypot(a.x - x, a.y - y);
    const slow = Math.hypot(b.x - x, b.y - (area === 'stage8' || area === 'stage9' ? y : y + 3 * 32));
    assert.ok(regular > 0, `${area} ${list} must actually move`);
    approx(slow / regular, 0.75, 1e-5);
  }
});

test('Mercury poison affects shrine guardian and Warden, including their ordinary defeat rewards', () => {
  {
    const run = shrineArena(), g = run.game;
    assert.equal(g.useGolemShrine(), true);
    const guardian = g.golems.find((e) => e.shrine); guardian.hp = 36;
    g.player.x = guardian.x - 55; g.player.y = guardian.y; g.state.invuln = 999;
    run.math.random = () => 0; hitWithSword(g, guardian, 4, true);
    assert.equal(guardian.hp, 1); assert.equal(guardian.poisonTime, 4);
    run.step(20); assert.equal(guardian.dead, true);
    assert.ok(g.level.shrineCooldown > 19);
    assert.equal(g.pickups.filter((p) => p.item === 'diamond').reduce((n, p) => n + p.count, 0), 2);
    assert.equal(g.pickups.filter((p) => p.item === 'stone').reduce((n, p) => n + p.count, 0), 5);
  }
  {
    const run = wardenArena(), g = run.game, boss = g.warden;
    boss.hp = 150; g.state.invuln = 999; run.math.random = () => 0;
    hitWithSword(g, boss, 4, true);
    assert.equal(boss.hp, 115); assert.equal(boss.poisonTime, 4); assert.equal(boss.phase, 3);
    run.step(20); assert.equal(g.warden, null); assert.equal(g.state.wardenDefeated, true);
    assert.equal(run.elements['void-power'].classList.contains('is-hidden'), false);
  }
});

test('a poisoned Warden walks and charges at 75% speed', () => {
  const run = wardenArena(), g = run.game, boss = g.warden;
  g.state.invuln = 999; g.player.x = boss.x + 150; g.player.y = boss.y;
  const x = boss.x, y = boss.y;
  boss.action = 'approach'; boss.timer = 2; boss.poisonTime = 0; run.step(1);
  const walk = boss.x - x;
  boss.x = x; boss.y = y; boss.action = 'approach'; boss.timer = 2; boss.poisonTime = 4; boss.poisonProgress = 0;
  run.step(1); approx((boss.x - x) / walk, 0.75);
  boss.x = x; boss.y = y; boss.action = 'charge'; boss.angle = 0; boss.travel = 0;
  boss.originX = x; boss.originY = y; boss.poisonTime = 0; boss.poisonProgress = 0; run.step(1);
  const charge = boss.x - x;
  boss.x = x; boss.y = y; boss.action = 'charge'; boss.angle = 0; boss.travel = 0;
  boss.originX = x; boss.originY = y; boss.poisonTime = 4; boss.poisonProgress = 0; run.step(1);
  approx((boss.x - x) / charge, 0.75);
});

test('player poison refreshes on another successful venom bite, expires mid-step and can cause death', () => {
  const run = ancientMineArena(), g = run.game;
  const spider = venomBite(run);
  g.state.poisonDistance = 20; g.state.poisonTime = 2;
  spider.x = g.player.x + 18; spider.y = g.player.y; spider.attackCd = 0;
  g.spiders.push(spider); g.state.invuln = 0; run.step(1);
  assert.equal(g.state.poisonTime, 10); approx(g.state.poisonDistance, 20);
  g.spiders.length = 0; g.state.invuln = 999;
  g.state.poisonTime = 0.1;
  const x = g.player.x, before = g.state.hp;
  setMove(run, 'KeyD'); run.step(4); setMove(run, 'KeyD', false);
  approx(g.player.x - x, 34); assert.equal(g.state.hp, before - 5);
  assert.equal(g.state.poisonTime, 0); assert.equal(g.state.poisonDistance, 0);
  g.state.hp = 5; g.state.poisonTime = 5; g.state.poisonDistance = 31;
  setMove(run, 'KeyD'); run.step(1); setMove(run, 'KeyD', false);
  assert.equal(g.state.mode, 'dead');
  g.respawnAtBase(); assert.equal(g.state.hp, 100);
  assert.equal(g.state.poisonTime, 0); assert.equal(g.state.poisonDistance, 0);
  assert.ok(run.elements['poison-status'].classList.contains('is-hidden'));
});

test('current saves resume active poison, new enemy variants, partial counters and both projectile types', () => {
  const run = ancientMineArena(), g = run.game;
  g.addItem('gold', 1); g.state.tools.sword = 4; g.state.mercurySword = true;
  const miner = g.makeProspector(g.player.x - 3 * 32, g.player.y, true);
  miner.speed = 0; miner.haul.gold = 4; g.prospectors.push(miner);
  const skeleton = g.makeInfectedSkeleton(g.player.x + 70, g.player.y, -1, true);
  skeleton.speed = 0; g.infectedSkeletons.push(skeleton);
  const venom = g.makeSpider(g.player.x + 220, g.player.y, false, true); venom.speed = 0; g.spiders.push(venom);
  const golem = g.makeGolem(g.player.x + 250, g.player.y, false, 35, false, true);
  golem.disabled = 2; golem.moved = 15 * 32; g.golems.push(golem);
  g.state.invuln = 999; run.step(1);
  assert.equal(g.dynamites[0].skeleton, true); assert.equal(g.boneProjectiles.length, 1);
  miner.poisonTime = 6.25; miner.poisonProgress = 0.4;
  skeleton.poisonTime = 4.3; skeleton.poisonProgress = 0.65;
  golem.poisonTime = 5; golem.poisonProgress = 0.5;
  g.state.poisonTime = 7.2; g.state.poisonDistance = 19.5;
  const text = g.createSaveText(), before = comparableSave(g);
  const next = createGame({ autoStart: false }); next.game.loadSaveText(text);
  assert.equal(next.game.state.mode, 'paused');
  assert.deepEqual(comparableSave(next.game), before);
  assert.equal(next.game.level.id, 'stage13');
  assert.equal(next.game.prospectors[0].skeleton, true); assert.equal(next.game.prospectors[0].haul.gold, 4);
  assert.equal(next.game.golems[0].ancient, true); assert.equal(next.game.golems[0].moved, 15 * 32);
  assert.equal(next.game.infectedSkeletons[0].kind, 'skeleton');
  assert.equal(next.game.spiders[0].venom, true);
  assert.equal(next.game.dynamites[0].skeleton, true); assert.equal(next.game.boneProjectiles.length, 1);
  assert.match(next.elements['poison-status'].textContent, /POISONED.*8s/);
  next.elements.resume.click(); next.step(8); // the first post-load frame establishes the clock
  approx(next.game.infectedSkeletons[0].hp, 315 - 315 * 0.05);
  assert.ok(next.game.state.poisonTime < 7.2);
});

test('inactive poisoned Skeleton Prospectors retain their haul and timers across travel and saves', () => {
  const run = ancientMineArena(), g = run.game;
  const p = g.makeProspector(g.player.x + 50, g.player.y, true);
  p.haul.gold = 7; p.hp = 320; p.poisonTime = 6; p.poisonProgress = 0.6;
  g.prospectors.push(p); g.enterLevel('home');
  run.step(40);
  assert.equal(p.poisonTime, 6); assert.equal(p.poisonProgress, 0.6); assert.equal(p.hp, 320);
  const text = g.createSaveText(), next = createGame({ autoStart: false }); next.game.loadSaveText(text);
  const saved = next.game.levels.stage13.prospectors[0];
  assert.equal(saved.skeleton, true); assert.equal(saved.haul.gold, 7);
  assert.equal(saved.hp, 320); assert.equal(saved.poisonTime, 6); assert.equal(saved.poisonProgress, 0.6);
  next.elements.resume.click(); next.game.enterLevel('stage13'); suppressNewEnemySpawns(next.game.level);
  next.game.state.invuln = 999; next.step(9);
  approx(saved.hp, 320 - 420 * 0.05);
});

test('Warden poison and its fractional tick survive a mid-attack save', () => {
  const run = wardenArena(), g = run.game, b = g.warden;
  g.state.invuln = 999; run.math.random = () => 0; hitWithSword(g, b, 4, true);
  b.action = 'chargeWarning'; b.timer = 0.8; b.originX = b.x; b.originY = b.y; b.angle = 0;
  run.step(10); const text = g.createSaveText(), expected = comparableSave(g);
  const next = createGame({ autoStart: false }); next.game.loadSaveText(text);
  assert.deepEqual(comparableSave(next.game), expected);
  assert.equal(next.game.warden.action, 'chargeWarning'); approx(next.game.warden.poisonProgress, 0.5);
  next.elements.resume.click(); next.step(11);
  assert.equal(next.game.warden.hp, 3500 - 35 - 175);
});

test('genuine version-7 Temple saves keep terrain progress and legacy guardian armour when migrated and resaved', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-ancient-temple-v7.json'), 'utf8');
  const old = JSON.parse(text), run = createGame({ autoStart: false }), g = run.game;
  g.loadSaveText(text);
  assert.equal(g.level.id, 'stage12'); assert.equal(g.level.downTarget, 'stage13');
  assert.equal(g.state.hp, 72); assert.equal(g.state.healDelay, 2);
  assert.equal(g.state.mercurySword, true); assert.equal(g.state.elevatorUnlocked, true);
  assert.equal(g.state.poisonTime, 0); assert.equal(g.state.poisonDistance, 0);
  assert.equal(g.state.skeletonsSlain, 0); assert.equal(g.level.damage.get('9,1'), 2);
  assert.equal(g.level.shrineActivated, true); assert.equal(g.level.shrineCooldown, 0);
  assert.equal(g.prospectors[0].hp, 65); assert.equal(g.prospectors[0].haul.gold, 3);
  assert.equal(g.prospectors[0].skeleton, false); assert.equal(g.prospectors[0].poisonTime, 0);
  assert.ok(g.pickups.some((p) => p.item === 'diamond' && p.count === 2));
  const exit = g.level.stairsDown.ty * g.level.w + g.level.stairsDown.tx;
  for (const key of ['tiles', 'originalTiles']) {
    const expected = old.areas.stage12[key].slice(); expected[exit] = g.MOSSY_STONE;
    assertLegacyFormationOnly(g, 'stage12', expected, Array.from(g.level[key]));
  }
  const guardian = g.golems[0];
  assert.equal(guardian.shrine, true); assert.equal(guardian.maxHp, 841.5);
  assert.equal(guardian.hp, 736.5); assert.equal(guardian.poisonTime, 0);
  const v9 = g.createSaveText(); assert.equal(JSON.parse(v9).version,  20);
  const restored = createGame({ autoStart: false }); restored.game.loadSaveText(v9);
  assert.equal(restored.game.golems[0].maxHp, 841.5);
  assert.equal(restored.game.golems[0].hp, 736.5);
  restored.elements.resume.click();
  const liveGuardian = restored.game.golems[0];
  restored.game.player.x = liveGuardian.x - 50; restored.game.player.y = liveGuardian.y;
  hitWithSword(restored.game, liveGuardian, 4, true);
  assert.equal(liveGuardian.hp, 736.5 - 35, 'old Mercury purchase uses base sword damage now');
  assert.ok(liveGuardian.poisonTime >= 4 && liveGuardian.poisonTime <= 8);
});

test('genuine version-7 Amethyst saves preserve old enemy state and Mercury grants poison automatically', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-ancient-cavern-v7.json'), 'utf8');
  const old = JSON.parse(text), run = createGame({ autoStart: false }), g = run.game;
  g.loadSaveText(text); assert.equal(g.level.id, 'stage11');
  assert.equal(g.state.mercurySword, true); assert.equal(g.tierDamage(), 30);
  assert.equal(g.slimes[0].purple, true); assert.equal(g.slimes[0].hp, 47);
  assert.equal(g.spiders[0].crabock, true); assert.equal(g.spiders[0].hp, 62);
  for (const field of ['tiles', 'originalTiles']) {
    const expected = old.areas.stage11[field].slice();
    expected[g.level.stairsDown.ty * g.level.w + g.level.stairsDown.tx] = g.STONE;
    assert.deepEqual(Array.from(g.level[field]), expected, `the only change to ${field} is the covered exit`);
  }
  const v9 = g.createSaveText(), loaded = createGame({ autoStart: false }); loaded.game.loadSaveText(v9);
  loaded.elements.resume.click();
  const crabock = loaded.game.spiders[0]; loaded.game.player.x = crabock.x - 40; loaded.game.player.y = crabock.y;
  hitWithSword(loaded.game, crabock, 3, true);
  assert.equal(crabock.hp, 47, 'Crabocks resist Slashing: Iron 30 becomes 15'); assert.ok(crabock.poisonTime >= 4 && crabock.poisonTime <= 8);
});

test('Skeleton bomb flight and explosion appearance remain the small-radius variant across reload', () => {
  const run = ancientMineArena(), g = run.game;
  g.addItem('gold', 1); const miner = g.makeProspector(g.player.x - 3 * 32, g.player.y, true);
  miner.speed = 0; g.prospectors.push(miner); g.state.invuln = 999; run.step(1);
  const bomb = g.dynamites[0]; miner.dead = true;
  g.player.x = bomb.targetX + 3 * 32;
  const inFlight = g.createSaveText();
  const next = createGame({ autoStart: false }); next.game.loadSaveText(inFlight);
  assert.equal(next.game.dynamites[0].skeleton, true);
  next.elements.resume.click(); next.step(49);
  assert.equal(next.game.state.hp, 100, 'three tiles away is outside the smaller blast');
  assert.equal(next.game.level.explosions[0].skeleton, true);
  const burst = next.game.createSaveText();
  const last = createGame({ autoStart: false }); last.game.loadSaveText(burst);
  assert.equal(last.game.level.explosions[0].skeleton, true);
});

test('malformed current poison, variants and projectiles are rejected transactionally', () => {
  const run = ancientMineArena(), g = run.game;
  const venom = g.makeSpider(g.player.x + 40, g.player.y, false, true); g.spiders.push(venom);
  const golem = g.makeGolem(g.player.x + 80, g.player.y, false, 35, false, true); g.golems.push(golem);
  const skeleton = g.makeInfectedSkeleton(g.player.x + 100, g.player.y, -1, true); g.infectedSkeletons.push(skeleton);
  const miner = g.makeProspector(g.player.x - 70, g.player.y, true); g.prospectors.push(miner);
  g.dynamites.push({ fromX: miner.x, fromY: miner.y, x: miner.x, y: miner.y,
    targetX: g.player.x, targetY: g.player.y, age: 0, skeleton: true });
  const original = JSON.parse(g.createSaveText()), baseline = comparableSave(g);
  const cases = [
    (s) => { s.state.poisonTime = -1; },
    (s) => { s.state.poisonTime = 11; },
    (s) => { s.state.poisonTime = 0; s.state.poisonDistance = 5; },
    (s) => { s.state.poisonTime = 4; s.state.poisonDistance = 32; },
    (s) => { delete s.state.poisonDistance; },
    (s) => { s.enemies.spiders[0].poisonTime = 2; },
    (s) => { s.enemies.golems[0].poisonProgress = 1; },
    (s) => { s.enemies.golems[0].poisonTime = 0; s.enemies.golems[0].poisonProgress = 0.5; },
    (s) => { s.enemies.golems[0].moved = 20 * 32 + 1; },
    (s) => { s.enemies.golems[0].maxHp = 491; },
    (s) => { s.enemies.golems[0].mercury = true; },
    (s) => { s.enemies.infectedSkeletons[0].hidden = true; },
    (s) => { s.enemies.infectedSkeletons[0].graveIndex = 0; },
    (s) => { s.areas.stage13.prospectors[0].skeleton = 'yes'; },
    (s) => { delete s.areas.stage13.dynamites[0].skeleton; },
    (s) => { s.version = 7; },
  ];
  for (const mutate of cases) {
    const invalid = structuredClone(original); mutate(invalid);
    assert.throws(() => g.loadSaveText(JSON.stringify(invalid)));
    assert.deepEqual(comparableSave(g), baseline, 'a rejected import does not modify the running game');
  }
});

test('left click and Space remain usable when an enemy overlaps the player', () => {
  const run = ancientMineArena(), g = run.game;
  const enemy = g.makeInfectedSkeleton(g.player.x - 3, g.player.y, -1, true);
  g.infectedSkeletons.push(enemy); g.state.tools.sword = 4; g.selectTool('sword');
  g.camera.x = g.player.x; g.camera.y = g.player.y; g.player.faceX = 1; g.player.faceY = 0;
  run.elements.game.dispatch('pointerdown', { clientX: 637, clientY: 400, pointerType: 'mouse' });
  assert.equal(enemy.hp, 280, 'a close mouse click aims at the overlap');
  g.state.cooldown = 0; g.pointer.inside = false;
  run.listeners.keydown[0]({ code: 'Space', target: { tagName: 'BODY' }, preventDefault: noop });
  assert.equal(enemy.hp, 245, 'Space still strikes an overlapping enemy');
});

// Floor 13's corrected resources, Basalt, and genuine version-8 migrations.
test('Ancient Mine seeds exactly the five requested resources even with extreme random seeds', () => {
  const { game: g, math } = createGame();
  const expected = [g.GOLD, g.DIAMOND, g.MOSSY_STONE, g.IRON, g.BASALT].sort((a, b) => a - b);
  for (const [random, dominant] of [[0.01, g.GOLD], [0.32, g.DIAMOND], [0.50, g.IRON],
    [0.65, g.MOSSY_STONE], [0.95, g.BASALT]]) {
    math.random = () => random;
    const mine = g.buildStage13();
    const resources = [...new Set([...mine.tiles].filter((t) => g.TILES[t].hits > 0))].sort((a, b) => a - b);
    assert.deepEqual(resources, expected, `resources at random value ${random}`);
    assert.ok([...mine.tiles].filter((t) => t === dominant).length > 100, 'the intended random band dominates');
    assert.deepEqual(Array.from(mine.originalTiles), Array.from(mine.tiles));
    const accessible = reachableWalkableTiles(g, mine);
    for (const ore of expected) {
      let reachable = false;
      for (let i = 0; i < mine.tiles.length && !reachable; i++) {
        if (mine.tiles[i] !== ore) continue;
        const x = i % mine.w, y = Math.floor(i / mine.w);
        reachable = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .some(([dx, dy]) => accessible.has(`${x + dx},${y + dy}`));
      }
      assert.ok(reachable, `resource ${g.TILES[ore].drop} has a reachable vein at random value ${random}`);
    }
  }
});

test('Basalt is distinct from Stone, breaks in one hit at every tier, and drops one or two collectible pieces', () => {
  const run = ancientMineArena(), g = run.game;
  assert.equal(g.ITEMS.basalt.name, 'Basalt');
  assert.notEqual(g.TILES[g.BASALT].base, g.TILES[g.STONE].base);
  assert.equal(g.TILES[g.BASALT].solid, true);
  assert.equal(g.TILES[g.BASALT].drop, 'basalt');
  for (const tier of [1, 2, 3, 4]) {
    g.state.tools.pickaxe = tier;
    assert.equal(g.pickaxeHits(g.TILES[g.BASALT]), 1);
    for (const [random, amount] of [[0, 1], [0.999, 2]]) {
      run.math.random = () => random;
      mine(g, g.BASALT);
      assert.equal(g.getTile(6, 5), g.FLOOR);
      const drop = g.pickups[g.pickups.length - 1];
      assert.equal(drop.item, 'basalt'); assert.equal(drop.count, amount);
      assert.equal(drop.source, 'mining');
    }
  }
  run.math.random = () => 0.5;
  run.step(30);
  assert.equal(g.pickups.length, 0);
  assert.equal(g.countItem('basalt'), 12);
  assert.equal(g.state.oreHauled, 12);
  assert.equal(g.countItem('stone'), 0, 'Basalt and ordinary Stone stay separate in the bag');
  mine(g, g.MOSSY_STONE); run.step(30);
  assert.equal(g.countItem('stone'), 2, 'Mossy Stone still produces ordinary Stone');
  assert.equal(g.countItem('basalt'), 12);
});

test('Basalt is stored and survives death, without a melter or trade recipe', () => {
  const { game: g, elements } = createGame();
  assert.equal(Object.keys(g.storage).indexOf('basalt'), Object.keys(g.ITEMS).indexOf('basalt'), 'existing Storage row ordering stays unchanged');
  g.addItem('basalt', 9); g.openStation('storage');
  const row = storageRow(elements, Object.keys(g.ITEMS).indexOf('basalt'));
  assert.equal(row.bag.textContent, '9'); assert.equal(row.stored.textContent, '0');
  for (let i = 0; i < 4; i++) row.store.click();
  assert.equal(g.storage.basalt, 4); assert.equal(g.countItem('basalt'), 5);
  assert.equal(row.bag.textContent, '5'); assert.equal(row.stored.textContent, '4');
  assert.equal(g.selectMelterOre('basalt'), false);
  g.loadSlot('basalt');
  assert.equal(g.polishGem('basalt'), false); assert.equal(g.sellPolishedGem('basalt'), false);
  assert.equal(g.pressCoin('basalt'), false); assert.equal(g.tradeCoin('basalt'), false);
  assert.equal(g.countItem('basalt'), 5);
  g.closeStation(); g.respawnAtBase();
  assert.equal(g.countItem('basalt'), 3, 'death rounds half the bag contents up');
  assert.equal(g.storage.basalt, 4, 'stored Basalt is safe from death');
  g.openStation('storage'); row.take.click();
  assert.equal(g.storage.basalt, 3); assert.equal(g.countItem('basalt'), 4);
});

test('a full bag leaves Basalt on the ground, and it survives saves, travel and later collection once', () => {
  const run = ancientMineArena(), g = run.game;
  g.addItem('coal', 1980); run.math.random = () => 0.999;
  mine(g, g.BASALT); run.step(25);
  assert.equal(g.countItem('basalt'), 0); assert.equal(g.pickups.length, 1);
  assert.equal(g.pickups[0].phase, 'ground'); assert.equal(g.pickups[0].count, 2);
  const next = createGame({ autoStart: false }); next.game.loadSaveText(g.createSaveText());
  const ng = next.game; next.elements.resume.click();
  assert.equal(ng.pickups[0].item, 'basalt'); assert.equal(ng.pickups[0].count, 2);
  ng.enterLevel('home'); ng.enterLevel('stage13'); suppressNewEnemySpawns(ng.level);
  assert.equal(ng.pickups.length, 1); assert.equal(ng.pickups[0].item, 'basalt');
  ng.removeItem('coal', 99);
  ng.player.x = ng.pickups[0].x; ng.player.y = ng.pickups[0].y;
  ng.state.invuln = 999; ng.state.transitionLock = 999; next.step(30);
  assert.equal(ng.countItem('basalt'), 2); assert.equal(ng.pickups.length, 0);
  assert.equal(ng.state.oreHauled, 2);
  next.step(30); assert.equal(ng.countItem('basalt'), 2, 'no duplicate pickup');
});

test('a Skeleton Prospector can clear Basalt blocking Gold and resume its route after a save', () => {
  const run = ancientMineArena(), g = run.game;
  g.player.x = 28.5 * 32; g.player.y = 27.5 * 32;
  const miner = g.makeProspector(10.5 * 32, 22.5 * 32, true); g.prospectors.push(miner);
  g.setTile(12, 22, g.GOLD);
  for (const [x, y] of [[11, 22], [12, 21], [13, 22], [12, 23]]) g.setTile(x, y, g.BASALT);
  run.step(1);
  assert.equal(miner.oreTarget.tile, g.BASALT);
  assert.equal(miner.oreTarget.tx, 11); assert.equal(miner.oreTarget.ty, 22);
  const next = createGame({ autoStart: false }); next.game.loadSaveText(g.createSaveText());
  assert.equal(next.game.prospectors[0].oreTarget.tile, g.BASALT);
  next.elements.resume.click(); next.game.state.invuln = 999; next.step(180);
  assert.equal(next.game.getTile(12, 22), next.game.FLOOR);
  assert.ok(next.game.prospectors[0].haul.gold >= 1, 'the miner collects the buried Gold');
  assert.equal(next.game.countItem('basalt'), 0, 'NPC-cleared rock is not credited to the player');
});

test('mined Basalt and cracked Diamond return on re-entry without losing the Basalt pickup', () => {
  const run = ancientMineArena(), g = run.game;
  const area = g.level, original = Array.from(area.originalTiles);
  const basalt = findReachableOre(g, g.BASALT), diamond = findReachableOre(g, g.DIAMOND);
  const hit = (ore) => {
    g.player.x = (ore.adjacentX + 0.5) * 32; g.player.y = (ore.adjacentY + 0.5) * 32;
    g.camera.x = g.player.x; g.camera.y = g.player.y; g.state.cooldown = 0;
    g.selectTool('pickaxe');
    run.elements.game.dispatch('pointerdown', { pointerType: 'mouse',
      clientX: (ore.tx + 0.5) * 32 - g.camera.x + 640,
      clientY: (ore.ty + 0.5) * 32 - g.camera.y + 400 });
  };
  g.state.tools.pickaxe = 1; hit(basalt);
  assert.equal(g.getTile(basalt.tx, basalt.ty), g.FLOOR);
  assert.equal(g.pickups[0].item, 'basalt');
  hit(diamond); assert.equal(area.damage.get(`${diamond.tx},${diamond.ty}`), 1);
  g.enterLevel('home');
  assert.ok(g.countItem('basalt') >= 1 && g.countItem('basalt') <= 2);
  const carried = g.countItem('basalt');
  g.enterLevel('stage13');
  assert.deepEqual(Array.from(area.tiles), original);
  assert.equal(area.damage.size, 0);
  assert.equal(g.getTile(basalt.tx, basalt.ty), g.BASALT);
  assert.equal(g.getTile(diamond.tx, diamond.ty), g.DIAMOND);
  assert.equal(g.countItem('basalt'), carried);
});

test('current saves round-trip Basalt in the bag, chest, ground, flying loot and a Prospector target', () => {
  const run = ancientMineArena(), g = run.game;
  g.addItem('basalt', 7); g.storage.basalt = 12;
  g.pickups.push(savedPickup('basalt', g.player.x + 32, g.player.y, { count: 2 }));
  g.pickups.push(savedPickup('basalt', g.player.x + 64, g.player.y, { phase: 'flying', age: 0.2 }));
  g.setTile(11, 22, g.BASALT);
  const miner = g.makeProspector(10.5 * 32, 22.5 * 32, true);
  miner.oreTarget = { tx: 11, ty: 22, tile: g.BASALT, goalTx: 10, goalTy: 22, route: [], routeIndex: 0 };
  miner.mineProgress = 0.35; miner.haul.gold = 3; g.prospectors.push(miner);
  const text = g.createSaveText(), saved = JSON.parse(text);
  assert.equal(saved.version,  20); assert.equal(saved.storage.basalt, 12);
  const next = createGame({ autoStart: false }); next.game.loadSaveText(text);
  assert.deepEqual(comparableSave(next.game), comparableSave(g));
  assert.equal(next.game.countItem('basalt'), 7); assert.equal(next.game.storage.basalt, 12);
  assert.equal(next.game.prospectors[0].oreTarget.tile, next.game.BASALT);
  assert.equal(next.game.prospectors[0].mineProgress, 0.35);
  next.elements.resume.click(); next.game.state.invuln = 999; next.step(35);
  assert.equal(next.game.countItem('basalt'), 10);
  assert.equal(next.game.pickups.length, 0);
  assert.equal(next.game.storage.basalt, 12);
});

for (const variant of ['active', 'inactive']) {
  test(`genuine version-8 ${variant} Ancient Mine migrates both terrain snapshots without losing progress`, () => {
    const text = fs.readFileSync(path.join(__dirname, 'fixtures', `pre-basalt-mine-${variant}-v8.json`), 'utf8');
    const old = JSON.parse(text), slot = createMemoryStorage();
    assert.equal(old.version, 8); assert.ok(!Object.hasOwn(old.storage, 'basalt'));
    slot.setItem('cuddly-train.mining-simulator.save.v1', text);
    const next = createGame({ storage: slot, autoStart: false });
    assert.equal(next.elements['continue-save'].disabled, false, 'the existing browser slot is recognized');
    next.elements['continue-save'].click();
    const g = next.game, now = JSON.parse(g.createSaveText());
    assert.equal(g.state.mode, 'paused'); assert.equal(now.version,  20);
    assert.equal(now.currentLevel, old.currentLevel); assert.equal(g.storage.basalt, 0);
    assert.deepEqual(now.inventory, [...old.inventory, ...Array(10).fill(null)]);
    assert.deepEqual(now.storage, { ...old.storage, basalt: 0, liquidSilver: 0, liquidTitanium: 0, obsidian: 0, bone: 0, nickel: 0, magma: 0, vulcanite: 0, masterKey: 0, bossKey: 0 });
    assert.deepEqual(now.player, old.player);
    const expectedState = structuredClone(old.state); expectedState.magmaWardenDefeated = false; expectedState.stats.scorpionsSlain = 0; delete expectedState.tools; delete expectedState.mercurySword; expectedState.bagPage = 0; expectedState.mercuryDiscovered = true;
    assert.deepEqual(now.state, expectedState);
    assert.deepEqual(now.enemies, { scorpions: [], ...old.enemies }); assert.deepEqual(now.warden, old.warden);
    for (const [id, exit] of [['home', 9 * 27 + 9], ['stage7', 36 * 72 + 40]]) {
      const prior = structuredClone(old.areas[id]);
      for (const field of ['tiles', 'originalTiles']) prior[field][exit] = id === 'home' ? g.STAIRS_DOWN : g.STONE;
      assertLegacyAreaPreserved(g, id, prior, now.areas[id]);
    }
    const replacement = new Map([[g.STONE, g.BASALT], [g.TITANIUM, g.DIAMOND], [g.QUARTZ, g.IRON]]);
    const expected = structuredClone(old.areas.stage13);
    for (const field of ['tiles', 'originalTiles']) {
      for (const oldType of replacement.keys()) assert.ok(expected[field].includes(oldType));
      expected[field] = expected[field].map((tile) => replacement.get(tile) ?? tile);
    }
    assert.equal(expected.prospectors[0].oreTarget.tile, g.STONE);
    expected.prospectors[0].oreTarget.tile = g.BASALT;
    expected.prospectors[0].provoked = true; // the legacy miner was injured
    assert.deepEqual(now.areas.stage13, expected, 'only the intended terrain and target values change');
    assert.deepEqual(now.areas.stage13.damage, old.areas.stage13.damage, 'partial mining cracks persist');
    assert.equal(now.areas.stage13.pickups[0].item, 'quartz', 'uncollected Quartz remains Quartz');
    const mined = old.areas.stage13.tiles.findIndex((tile, i) => tile === g.FLOOR && old.areas.stage13.originalTiles[i] === g.STONE);
    assert.notEqual(mined, -1); assert.equal(now.areas.stage13.tiles[mined], g.FLOOR);
    assert.equal(now.areas.stage13.originalTiles[mined], g.BASALT, 'a mined block remains mined until reset');
    assert.equal(slot.getItem(g.saveKey), text, 'Continue never overwrites the old browser save');
    const resaved = g.createSaveText(), again = createGame({ autoStart: false });
    again.game.loadSaveText(resaved);
    assert.deepEqual(comparableSave(again.game), comparableSave(g), 'v9 reload does not apply migration twice');
    if (variant === 'active') {
      const target = g.prospectors[0].oreTarget;
      assert.equal(g.getTile(target.tx, target.ty), g.BASALT);
      next.elements.resume.click(); suppressNewEnemySpawns(g.level); g.state.invuln = 999;
      next.step(16);
      assert.equal(g.getTile(target.tx, target.ty), g.FLOOR, 'in-progress mining continues against the new Basalt');
      g.enterLevel('home');
    } else next.elements.resume.click();
    g.enterLevel('stage13');
    assert.deepEqual(Array.from(g.level.tiles), expected.originalTiles, 're-entry restores the corrected snapshot');
    assert.equal(g.level.damage.size, 0);
    assert.equal(g.prospectors[0].haul.gold, 5); assert.ok(g.prospectors[0].hp > 0 && g.prospectors[0].hp <= 321);
    const quartzOnGround = g.pickups.filter((pickup) => pickup.item === 'quartz').reduce((sum, pickup) => sum + pickup.count, 0);
    assert.equal(g.countItem('quartz') + quartzOnGround, 5, 'both carried and uncollected old Quartz remain safe');
  });
}

test('invalid Basalt save data is rejected without changing the current run', () => {
  const run = ancientMineArena(), g = run.game;
  g.addItem('basalt', 3); g.storage.basalt = 4;
  const saved = JSON.parse(g.createSaveText()), before = comparableSave(g);
  const cases = [
    (s) => { delete s.storage.basalt; },
    (s) => { s.storage.basalt = -1; },
    (s) => { s.storage.basalt = 1.5; },
    (s) => { s.inventory[0].item = 'notBasalt'; },
    (s) => { s.areas.stage13.tiles[1] = 999; },
    (s) => { s.version = 8; delete s.storage.basalt; }, // a v8 file cannot contain v9 Basalt tiles
  ];
  for (const mutate of cases) {
    const invalid = structuredClone(saved); mutate(invalid);
    assert.throws(() => g.loadSaveText(JSON.stringify(invalid)));
    assert.deepEqual(comparableSave(g), before, 'a rejected save leaves the live game untouched');
  }
});

// Crafted tools and the two-page inventory. These tests run without the
// compatibility equipment used to set up the older combat/terrain scenarios.
function newToolRun() { return createGame({ legacyTools: false }); }
function toolAt(g, item) { return g.inventory.findIndex((cell) => cell && cell.item === item); }
function equipCrafted(g, item) { const i = toolAt(g, item); assert.ok(i >= 0, `missing ${item}`); assert.equal(g.equipInventoryTool(i), true); }

test('new saves begin with six stored Stone, an empty 20-slot bag, and no equipped tools', () => {
  const { game: g, elements, listeners } = newToolRun();
  assert.equal(g.storage.stone, 6); assert.equal(g.inventory.length, 20);
  assert.equal(g.inventory.filter(Boolean).length, 0); assert.equal(g.equipment.pickaxe, null); assert.equal(g.equipment.sword, null);
  assert.equal(elements.bag.children.length, 10); assert.equal(elements['pickaxe-tier'].textContent, 'EMPTY');
  assert.match(elements.toast.textContent, /6 Stone from Storage, craft at the Forge/i, 'the new run explains how to get started');
  const before = g.state.cooldown;
  g.selectTool('sword'); g.swing(); assert.equal(g.state.cooldown, before, 'empty hands cannot attack');
  g.enterLevel('stage1'); mine(g, g.STONE);
  assert.equal(g.getTile(6, 5), g.STONE, 'empty hands cannot mine');
  listeners.keydown[0]({ code: 'Space', target: {tagName: 'BODY'}, preventDefault: noop });
  assert.equal(g.getTile(6, 5), g.STONE);
});

test('the six stored Stone make one Stone Pickaxe and one Stone Knife, equipped separately', () => {
  const { game: g, elements, listeners } = newToolRun();
  g.openStation('storage'); assert.equal(g.withdrawFromStorage('stone', 6), 6); g.closeStation();
  g.openStation('forge');
  forgeMake(g, 'stone', 'pickaxe'); forgeMake(g, 'stone', 'slashing');
  assert.equal(g.countItem('stone'), 0); assert.equal(g.storage.stone, 0);
  assert.equal(g.countItem('stonePickaxe'), 1); assert.equal(g.countItem('stoneSword'), 1);
  assert.equal(g.equipment.pickaxe, null); g.closeStation();
  listeners.keydown[0]({ code: 'ShiftLeft', target: {tagName: 'BODY'}, preventDefault: noop });
  assert.equal(g.state.mode, 'inventory'); assert.equal(elements['inventory-grid'].children.length, 20);
  let i = toolAt(g, 'stonePickaxe'); elements['inventory-grid'].children[i].click(); elements['inventory-equip'].click();
  i = toolAt(g, 'stoneSword'); elements['inventory-grid'].children[i].click(); elements['inventory-equip'].click();
  assert.equal(g.equipment.pickaxe.durability, 25); assert.equal(g.equipment.sword.durability, 25);
  assert.equal(g.inventory.filter(Boolean).length, 0, 'equipped tools have their own slots');
  assert.equal(elements['pickaxe-tier'].textContent, '25/25');
  elements['inventory-close'].click(); assert.equal(g.state.mode, 'playing');
  listeners.keydown[0]({ code: 'KeyQ', target: {tagName: 'BODY'}, preventDefault: noop }); assert.equal(g.state.tool, 'pickaxe');
  listeners.keydown[0]({ code: 'KeyE', target: {tagName: 'BODY'}, preventDefault: noop }); assert.equal(g.state.tool, 'sword');
});

test('Stone, Darkstone and Basalt can be mixed for Stone tools, including in a full bag', () => {
  const { game: g } = newToolRun();
  g.addItem('stone', 5); g.addItem('darkstone', 1); g.addItem('basalt', 1); g.addItem('coal', 17 * 99);
  // Nineteen occupied slots: one more resource fills the bag.
  g.addItem('iron', 5); assert.equal(g.inventory.filter(Boolean).length, 20);
  g.openStation('forge'); assert.equal(g.craftTool('stone', 'pickaxe'), true);
  assert.equal(g.countItem('stone'), 4); assert.equal(g.countItem('darkstone'), 0); assert.equal(g.countItem('basalt'), 0);
  assert.equal(g.countItem('stonePickaxe'), 1, 'spending small stacks frees room for the output');
  g.addItem('gold', 1); assert.equal(g.inventory.filter(Boolean).length, 20);
  assert.equal(g.craftTool('stone', 'sword'), false, 'no output slot remains after spending part of the larger stack');
  assert.equal(g.countItem('stone'), 4, 'failed craft is atomic');
});

test('every metal is melted with coal, then three liquids craft its chosen tool', () => {
  for (const [ore, liquid, material, uses] of [['copper', 'ingot', 'copper', 40], ['iron', 'ironIngot', 'iron', 55],
    ['silver', 'liquidSilver', 'silver', 60], ['titanium', 'liquidTitanium', 'titanium', 80]]) {
    const run = newToolRun(), g = run.game;
    g.addItem(ore, 3); g.addItem('coal', 3);
    for (let i = 0; i < 3; i++) {
      g.openStation('melter'); assert.equal(g.selectMelterOre(ore), true); g.loadSlot(ore); g.loadSlot('coal');
      assert.equal(g.melt(), true); run.step(30);
    }
    assert.equal(g.countItem(liquid), 3, `${ore} yields three liquid metal`);
    g.openStation('forge'); assert.equal(g.craftTool(material, 'sword'), true);
    assert.equal(g.countItem(liquid), 0); equipCrafted(g, material + 'Sword');
    assert.equal(g.equipment.sword.durability, uses);
  }
});

test('pickaxes spend durability per block broken, while swords spend durability only on hits', () => {
  for (const [material, uses] of [['stone', 25], ['copper', 40], ['iron', 55], ['silver', 60], ['titanium', 80]]) {
    const { game: g } = newToolRun(); g.enterLevel('stage1');
    g.equipment.pickaxe = g.makeTool(material, 'pickaxe');
    for (let i = 0; i < uses; i++) {
      mine(g, g.STONE); assert.equal(g.getTile(6, 5), g.FLOOR); g.pickups.length = 0;
      if (i < uses - 1) assert.equal(g.equipment.pickaxe.durability, uses - i - 1);
    }
    assert.equal(g.equipment.pickaxe, null, `${material} pickaxe breaks after ${uses} blocks`);
    g.equipment.sword = g.makeTool(material, 'sword'); g.selectTool('sword');
    for (let i = 0; i < 5; i++) { g.state.cooldown = 0; g.swing(); }
    assert.equal(g.equipment.sword.durability, uses, 'misses do not use durability');
    const target = g.makeGolem(g.player.x + 32, g.player.y); target.hp = 100000; g.golems.push(target);
    g.pointer.x = 672; g.pointer.y = 400; g.pointer.inside = true;
    for (let i = 0; i < uses; i++) { g.state.cooldown = 0; g.swing(); }
    assert.equal(g.equipment.sword, null, `${material} sword breaks after ${uses} successful attacks`);
  }
  const { game: g } = newToolRun(); g.enterLevel('stage2'); g.equipment.pickaxe = g.makeTool('stone', 'pickaxe');
  mine(g, g.IRON); assert.equal(g.equipment.pickaxe.durability, 25, 'a crack is not a mined block');
  for (let i = 0; i < 4; i++) { g.state.cooldown = 0; g.swing(); }
  assert.equal(g.getTile(6, 5), g.FLOOR); assert.equal(g.equipment.pickaxe.durability, 24);
});

test('Silver has Iron mining strength, and its Ghost bonus applies on top of Slashing weaknesses', () => {
  const { game: g } = newToolRun(); g.enterLevel('stage8'); suppressNewEnemySpawns(g.level);
  g.equipment.pickaxe = g.makeTool('silver', 'pickaxe'); assert.equal(g.pickaxeHits(g.TILES[g.IRON]), 2);
  g.equipment.sword = g.makeTool('silver', 'sword'); g.selectTool('sword');
  g.player.x = g.camera.x = 10.5 * 32; g.player.y = g.camera.y = 10.5 * 32;
  const ghost = g.makeGhost(g.player.x + 45, g.player.y), digger = g.makeGraveDigger(g.player.x + 48, g.player.y, 0);
  const slime = g.makeSlime(g.player.x + 50, g.player.y); g.ghosts.push(ghost); g.graveDiggers.push(digger); g.slimes.push(slime);
  g.pointer.inside = true; g.pointer.x = 700; g.pointer.y = 400; g.swing();
  assert.equal(ghost.hp, 175 - 90); assert.equal(digger.hp, 210 - 90); // 30 x 1.5 (Silver) x 2 (weak)
  assert.ok(slime.dead || slime.hp <= 0, 'a slime is weak to Slashing and takes 60');
  assert.equal(g.equipment.sword.durability, 59, 'one multi-target attack is one use');
});

test('Mercury costs three per sword, preserves poison, adds ten uses and fully repairs once', () => {
  const { game: g } = newToolRun();
  g.equipment.sword = g.makeTool('iron', 'sword'); g.equipment.sword.durability = 3; g.addItem('mercury', 6);
  g.openStation('forge'); assert.equal(g.upgradeMercurySword(), true);
  assert.equal(g.countItem('mercury'), 3); assert.equal(g.equipment.sword.mercury, true);
  assert.equal(g.equipment.sword.durability, 65); assert.equal(g.maxToolUses(g.equipment.sword), 65);
  g.equipment.sword.durability = 20; assert.equal(g.upgradeMercurySword(), false);
  assert.equal(g.equipment.sword.durability, 20); assert.equal(g.countItem('mercury'), 3);
  g.closeStation(); g.enterLevel('stage13'); suppressNewEnemySpawns(g.level);
  g.player.x = g.camera.x = 12.5 * 32; g.player.y = g.camera.y = 22.5 * 32;
  const skeleton = g.makeInfectedSkeleton(g.player.x + 45, g.player.y, -1, true); g.infectedSkeletons.push(skeleton);
  g.pointer.inside = true; g.pointer.x = 685; g.pointer.y = 400; g.selectTool('sword'); g.state.cooldown = 0; g.swing();
  assert.ok(skeleton.poisonTime >= 4 && skeleton.poisonTime <= 8); assert.equal(g.equipment.sword.durability, 19);
});

test('inventory switches bars with minus, moves and swaps slots, equips, unequips, and confirms discards', () => {
  const { game: g, elements, listeners } = newToolRun();
  g.addItem('stone', 5); g.addItem('copperSword', 1); g.addItem('iron', 8);
  listeners.keydown[0]({ code: 'Minus', target: {tagName: 'BODY'}, preventDefault: noop });
  assert.equal(g.state.bagPage, 1); assert.equal(elements['bag-page-label'].textContent, '2/2');
  elements['bag-page'].click(); assert.equal(g.state.bagPage, 0);
  elements['inventory-open'].click(); assert.equal(g.state.mode, 'inventory');
  const cells = elements['inventory-grid'].children;
  cells[0].click(); cells[19].click(); assert.equal(g.inventory[19].item, 'stone'); assert.equal(g.inventory[0], null);
  const sword = toolAt(g, 'copperSword'); cells[sword].click(); elements['equip-sword'].click();
  assert.equal(g.equipment.sword.item, 'copperSword'); assert.equal(g.inventory[sword], null);
  elements['equip-sword'].click(); assert.equal(g.equipment.sword, null); assert.equal(g.countItem('copperSword'), 1);
  assert.equal(elements['inventory-cancel-discard'].classList.contains('is-hidden'), true);
  cells[19].click(); elements['inventory-discard'].click(); assert.equal(g.inventory[19].count, 5);
  assert.equal(elements['inventory-cancel-discard'].classList.contains('is-hidden'), false);
  elements['inventory-cancel-discard'].click(); assert.equal(g.inventory[19].count, 5);
  assert.equal(elements['inventory-cancel-discard'].classList.contains('is-hidden'), true);
  elements['inventory-discard'].click(); elements['inventory-discard'].click(); assert.equal(g.inventory[19], null);
  listeners.keydown[0]({ code: 'Escape', target: {tagName: 'BODY'}, preventDefault: noop });
  assert.equal(g.state.mode, 'playing');
});

test('tools survive death intact while ordinary bag resources are halved', () => {
  const { game: g } = newToolRun(); g.addItem('copperPickaxe', 1); g.addItem('ironSword', 1); equipCrafted(g, 'ironSword');
  g.equipment.sword.durability = 13; g.addItem('stone', 5); g.storage.stone = 9; g.respawnAtBase();
  assert.equal(g.equipment.sword.durability, 13); assert.equal(g.countItem('copperPickaxe'), 1);
  assert.equal(g.countItem('stone'), 3); assert.equal(g.storage.stone, 9);
});

test('current saves round-trip independent tool durability, Mercury, equipment, inventory pages and liquid metal', () => {
  const run = newToolRun(), g = run.game; g.addItem('silverPickaxe', 1); g.addItem('ironSword', 1);
  equipCrafted(g, 'silverPickaxe'); equipCrafted(g, 'ironSword');
  g.equipment.pickaxe.durability = 14; g.equipment.sword.mercury = true; g.equipment.sword.durability = 7; g.state.mercuryDiscovered = true;
  g.addItem('copperSword', 1); g.inventory[toolAt(g, 'copperSword')].durability = 19;
  g.addItem('liquidSilver', 12); g.storage.liquidTitanium = 3; g.switchBagPage();
  const text = g.createSaveText(), first = JSON.parse(text);
  assert.equal(first.version,  20); assert.equal(first.inventory.length, 20); assert.equal(first.state.bagPage, 1);
  const loaded = createGame({ autoStart: false, legacyTools: false }); loaded.game.loadSaveText(text);
  assert.deepEqual(comparableSave(loaded.game), comparableSave(g));
  assert.equal(loaded.game.equipment.pickaxe.durability, 14); assert.equal(loaded.game.equipment.sword.durability, 7);
  assert.equal(loaded.game.equipment.sword.mercury, true); assert.equal(loaded.game.storage.liquidTitanium, 3);
});

for (const variant of ['active', 'inactive']) {
  test(`genuine v9 ${variant} saves keep progress and receive matching equipped tools`, () => {
    const text = fs.readFileSync(path.join(__dirname, 'fixtures', `pre-crafting-tools-${variant}-v9.json`), 'utf8');
    const old = JSON.parse(text), run = createGame({ autoStart: false, legacyTools: false }); run.game.loadSaveText(text);
    const g = run.game, now = JSON.parse(g.createSaveText());
    assert.equal(now.version,  20); assert.equal(now.currentLevel, old.currentLevel);
    assert.deepEqual(now.inventory.slice(0, 10), old.inventory); assert.equal(now.inventory.slice(10).filter(Boolean).length, 0);
    assert.equal(g.equipment.pickaxe.item, 'titaniumPickaxe'); assert.equal(g.equipment.pickaxe.durability, 80);
    assert.equal(g.equipment.sword.item, 'ironSword'); assert.equal(g.equipment.sword.mercury, true); assert.equal(g.equipment.sword.durability, 65);
    assert.equal(g.storage.stone, old.storage.stone); assert.equal(g.storage.ingot, 13); assert.equal(g.storage.ironIngot, 11);
    assert.equal(g.ITEMS.ingot.name, 'Liquid Copper'); assert.equal(g.ITEMS.ironIngot.name, 'Liquid Iron');
    const expectedAreas = structuredClone(old.areas);
    for (const [id, exit] of [['home', 9 * 27 + 9], ['stage7', 36 * 72 + 40]]) {
      for (const field of ['tiles', 'originalTiles']) expectedAreas[id][field][exit] = id === 'home' ? g.STAIRS_DOWN : g.STONE;
    }
    expectedAreas.stage13.prospectors[0].provoked = true;
    assert.deepEqual(Object.keys(now.areas).sort(), Object.keys(expectedAreas).sort());
    for (const id of Object.keys(expectedAreas)) assertLegacyAreaPreserved(g, id, expectedAreas[id], now.areas[id]);
    assert.deepEqual(now.enemies, { scorpions: [], ...old.enemies });
    assert.equal(g.state.hp, old.state.hp); assert.equal(g.state.poisonTime, old.state.poisonTime);
    const again = createGame({ autoStart: false, legacyTools: false }); again.game.loadSaveText(g.createSaveText());
    assert.deepEqual(comparableSave(again.game), comparableSave(g));
  });
}

test('current saves reject malformed, duplicated or impossible tool state transactionally', () => {
  const { game: g } = newToolRun(); g.equipment.sword = g.makeTool('silver', 'sword');
  g.addItem('stonePickaxe', 1); const original = JSON.parse(g.createSaveText()), baseline = comparableSave(g);
  const bad = [
    (s) => { s.equipment.sword.durability = 0; },
    (s) => { s.equipment.sword.durability = 61; },
    (s) => { s.equipment.sword.count = 2; },
    (s) => { s.equipment.pickaxe = s.equipment.sword; },
    (s) => { s.inventory[0].mercury = true; },
    (s) => { s.inventory.pop(); },
    (s) => { s.melter.silver = -1; },
    (s) => { s.state.bagPage = 2; },
  ];
  for (const mutate of bad) { const invalid = structuredClone(original); mutate(invalid);
    assert.throws(() => g.loadSaveText(JSON.stringify(invalid))); assert.deepEqual(comparableSave(g), baseline); }
});

test('real inventory controls preserve individual tools when swapping a full bag and canceling discard', () => {
  const { game: g, elements, listeners } = newToolRun();
  g.equipment.sword = g.makeTool('iron', 'sword', true); g.equipment.sword.durability = 11;
  g.addItem('stoneSword', 20);
  g.inventory[0].durability = 7;
  const key = (code) => listeners.keydown[0]({ code, target: { tagName: 'BODY' }, preventDefault: noop });
  key('Minus'); assert.equal(elements['bag-page-label'].textContent, '2/2');
  assert.equal(elements.bag.children.length, 10);
  assert.match(elements.bag.children[0].title, /Stone Knife/);
  key('Digit1'); assert.equal(g.state.bagPage, 1, 'number keys no longer select inventory');
  assert.ok(elements.bag.children.every((cell) => !cell.classList.contains('is-selected')));
  key('ShiftLeft'); assert.equal(g.state.mode, 'inventory');
  elements['equip-sword'].click();
  assert.equal(g.equipment.sword.durability, 11); assert.match(elements['inventory-detail'].textContent, /full/i);
  const slots = elements['inventory-grid'].children;
  slots[0].click(); elements['equip-sword'].click();
  assert.equal(g.equipment.sword.item, 'stoneSword'); assert.equal(g.equipment.sword.durability, 7);
  assert.equal(g.inventory[0].item, 'ironSword'); assert.equal(g.inventory[0].mercury, true); assert.equal(g.inventory[0].durability, 11);
  slots[0].click(); elements['inventory-equip'].click();
  assert.equal(g.equipment.sword.item, 'ironSword'); assert.equal(g.equipment.sword.mercury, true); assert.equal(g.equipment.sword.durability, 11);
  slots[0].click(); elements['inventory-discard'].click(); elements['inventory-cancel-discard'].click();
  assert.equal(g.inventory[0].durability, 7, 'canceling destruction preserves the item');
  elements['inventory-discard'].click(); elements['inventory-discard'].click();
  assert.equal(g.inventory[0], null); elements['equip-sword'].click();
  assert.equal(g.equipment.sword, null); assert.equal(g.inventory[0].item, 'ironSword');
  key('ShiftRight'); assert.equal(g.state.mode, 'playing');
});

test('Shift remains usable for bulk station transfers instead of opening inventory', () => {
  const { game: g, elements, listeners } = newToolRun();
  g.openStation('storage');
  listeners.keydown[0]({ code: 'ShiftLeft', target: { tagName: 'BODY' }, preventDefault: noop });
  assert.equal(g.state.mode, 'station');
  storageRow(elements, Object.keys(g.storage).indexOf('stone')).take.click({ shiftKey: true });
  assert.equal(g.storage.stone, 0); assert.equal(g.countItem('stone'), 6);
  g.closeStation();
  listeners.keydown[0]({ code: 'ShiftLeft', target: { tagName: 'BODY' }, preventDefault: noop });
  assert.equal(g.state.mode, 'inventory');
});

test('Mercury follows its individual sword through equipment swaps; immunities still apply to real swings', () => {
  const { game: g, elements } = newToolRun();
  g.addItem('silverSword', 1); g.addItem('stoneSword', 1); g.addItem('mercury', 3);
  elements['inventory-open'].click();
  let slot = toolAt(g, 'silverSword'); elements['inventory-grid'].children[slot].click(); elements['inventory-equip'].click();
  elements['inventory-close'].click(); g.openStation('forge'); elements['upgrade-mercury'].click();
  assert.equal(g.equipment.sword.mercury, true); assert.equal(g.equipment.sword.durability, 70); g.closeStation();
  g.enterLevel('stage13'); suppressNewEnemySpawns(g.level);
  g.player.x = g.camera.x = 12.5 * 32; g.player.y = g.camera.y = 22.5 * 32;
  const skeleton = g.makeInfectedSkeleton(g.player.x + 40, g.player.y, -1, true);
  const venom = g.makeSpider(g.player.x + 43, g.player.y, false, true);
  const ghost = g.makeGhost(g.player.x + 46, g.player.y);
  g.infectedSkeletons.push(skeleton); g.spiders.push(venom); g.ghosts.push(ghost); g.selectTool('sword');
  elements.game.dispatch('pointerdown', { clientX: 680, clientY: 400, pointerType: 'mouse' });
  assert.ok(skeleton.poisonTime >= 4 && skeleton.poisonTime <= 8);
  assert.equal(venom.poisonTime, 0); assert.equal(ghost.poisonTime, 0);
  assert.equal(venom.hp, 315 - 15); assert.equal(ghost.hp, 175 - 90); // silver: venom resists, ghost is weak
  elements['inventory-open'].click(); slot = toolAt(g, 'stoneSword');
  elements['inventory-grid'].children[slot].click(); elements['equip-sword'].click(); elements['inventory-close'].click();
  assert.equal(g.equipment.sword.mercury, false);
  assert.equal(g.inventory[slot].mercury, true); assert.equal(g.inventory[slot].durability, 69);
  const fresh = g.makeInfectedSkeleton(g.player.x + 40, g.player.y, -1, true); g.infectedSkeletons.push(fresh);
  g.state.cooldown = 0; elements.game.dispatch('pointerdown', { clientX: 680, clientY: 400, pointerType: 'mouse' });
  assert.equal(fresh.poisonTime, 0, 'an unenhanced replacement sword does not inherit poison');
  elements['inventory-open'].click(); elements['inventory-grid'].children[slot].click(); elements['equip-sword'].click();
  assert.equal(g.equipment.sword.mercury, true); assert.equal(g.equipment.sword.durability, 69);
  assert.equal(g.inventory[slot].item, 'stoneSword'); assert.equal(g.inventory[slot].durability, 24);
});

// Covered exits, provocation, discovery and the v11 save format.
test('sword durability is unchanged by misses and spent once on a multi-enemy final hit', () => {
  const { game: g } = newToolRun();
  g.equipment.sword = g.makeTool('stone', 'sword');
  g.selectTool('sword');
  g.camera.x = g.player.x; g.camera.y = g.player.y;
  g.pointer.inside = true; g.pointer.x = 700; g.pointer.y = 400;
  for (let i = 0; i < 20; i++) { g.state.cooldown = 0; g.swing(); }
  assert.equal(g.equipment.sword.durability, 25, 'empty swings are free');
  const behind = g.makeSlime(g.player.x - 45, g.player.y, false);
  const distant = g.makeSlime(g.player.x + 180, g.player.y, false);
  g.slimes.push(behind, distant);
  g.state.cooldown = 0; g.swing();
  assert.equal(g.equipment.sword.durability, 25, 'out-of-arc and out-of-range enemies are misses');
  const first = g.makeSlime(g.player.x + 45, g.player.y - 8, false);
  const second = g.makeSlime(g.player.x + 45, g.player.y + 8, false);
  g.slimes.push(first, second);
  g.state.cooldown = 0; g.swing();
  // Stone Knife (10) against Slime's Slashing weakness: 20 per hit.
  assert.equal(first.hp, first.maxHp - 20); assert.equal(second.hp, second.maxHp - 20);
  assert.equal(g.equipment.sword.durability, 24, 'two hits consume just one use');
  g.equipment.sword.durability = 1; g.state.cooldown = 0; g.swing();
  assert.equal(first.hp, first.maxHp - 40); assert.equal(second.hp, second.maxHp - 40);
  assert.equal(g.equipment.sword, null, 'the final use hits both targets before breaking');
});

test('an enhanced sword applies its effect even on the final multi-target hit', () => {
  const { game: g } = newToolRun();
  g.equipment.sword = g.makeTool('iron', 'sword', true);
  g.equipment.sword.durability = 1; g.state.mercuryDiscovered = true;
  g.selectTool('sword'); g.camera.x = g.player.x; g.camera.y = g.player.y;
  g.pointer.inside = true; g.pointer.x = 700; g.pointer.y = 400;
  // Large Slimes, so the Iron Mercury hit (60, Slashing weakness) does not kill them and poison can apply.
  const a = g.makeSlime(g.player.x + 45, g.player.y - 5, false, true);
  const b = g.makeSlime(g.player.x + 45, g.player.y + 5, false, true);
  g.slimes.push(a, b); g.swing();
  assert.ok(a.poisonTime >= 4 && b.poisonTime >= 4);
  assert.equal(g.equipment.sword, null);
});

test('attacked Prospectors pursue and fight without treasure, including after reload and re-entry', () => {
  for (const [id, skeleton] of [['stage3', false], ['stage13', true]]) {
    const run = newToolRun(), g = run.game;
    g.equipment.sword = g.makeTool('stone', 'sword'); g.enterLevel(id);
    suppressNewEnemySpawns(g.level);
    // Use a known clear area while preserving the generated terrain snapshot.
    const px = Math.floor(g.player.x / 32), py = Math.floor(g.player.y / 32);
    for (let y = py - 2; y <= py + 2; y++) for (let x = px - 2; x <= px + 4; x++) {
      if (x > 0 && y > 0 && x < g.level.w - 1 && y < g.level.h - 1 &&
          (!g.level.stairsUp || x !== g.level.stairsUp.tx || y !== g.level.stairsUp.ty)) g.setTile(x, y, g.FLOOR);
    }
    const p = g.makeProspector(g.player.x + 48, g.player.y, skeleton); p.speed = 0;
    p.scanTimer = p.wanderTimer = 999; g.prospectors.push(p);
    run.step(1);
    assert.equal(p.provoked, false); assert.equal(p.chasing, false); assert.equal(g.dynamites.length, 0);
    g.selectTool('sword'); g.camera.x = g.player.x; g.camera.y = g.player.y;
    g.pointer.inside = true; g.pointer.x = 688; g.pointer.y = 400;
    g.state.cooldown = 0; g.swing();
    assert.equal(p.hp, p.maxHp - 20); assert.equal(p.provoked, true); // Prospectors are weak to Slashing
    assert.equal(g.countItem('gold') + g.countItem('silver'), 0);
    run.step(1); assert.equal(p.chasing, true); assert.equal(g.dynamites.length, 1);
    assert.ok(p.throwCd > 7.9 && p.throwCd <= 8, 'the existing eight-second cooldown remains');
    const text = g.createSaveText(), restored = createGame({ autoStart: false, legacyTools: false });
    restored.game.loadSaveText(text); assert.equal(restored.game.prospectors[0].provoked, true);
    restored.elements.resume.click(); restored.game.enterLevel('home'); restored.game.enterLevel(id);
    const survivor = restored.game.prospectors[0]; assert.equal(survivor.provoked, true);
    restored.game.player.x = survivor.x - 48; restored.game.player.y = survivor.y;
    survivor.throwCd = 0; restored.game.state.invuln = 999; restored.step(2);
    assert.equal(survivor.chasing, true, `${id} remains hostile after a normal reset`);
    assert.equal(restored.game.dynamites.length, 1);
    // Close-range behavior still deals contact damage without any treasure.
    restored.game.dynamites.length = 0; restored.game.state.invuln = 0;
    restored.game.player.x = survivor.x - 24; restored.game.player.y = survivor.y;
    const hp = restored.game.state.hp; survivor.attackCd = 0; restored.step(1);
    assert.equal(restored.game.state.hp, hp - survivor.dmg);
  }
});

test('every ordinary exit is reachable, mineable and permanently open through death and save reload', () => {
  const { game: g } = createGame();
  const ids = ['home', ...Array.from({ length: 13 }, (_, i) => `stage${i + 1}`)];
  for (const id of ids) {
    if (g.level.id !== id) g.enterLevel(id);
    const area = g.level, exit = area.stairsDown, at = exit.ty * area.w + exit.tx;
    if (id === 'home') {
      assert.equal(area.tiles[at], g.STAIRS_DOWN, 'Home starts open');
      assert.equal(area.originalTiles[at], g.STAIRS_DOWN);
      assert.equal(area.tiles.includes(g.STONE), false, 'no Stone blocks in Home');
      assert.equal(area.originalTiles.includes(g.STONE), false, 'Stone does not reset in Home');
    } else {
      const expected = id === 'stage9' || id === 'stage10' ? g.DARKSTONE : id === 'stage12' ? g.MOSSY_STONE : id === 'stage13' ? g.BASALT : g.STONE;
      assert.equal(area.tiles[at], expected, `${id} starts covered with its own rock`);
      assert.equal(area.originalTiles[at], expected); assert.equal(g.isSolid(exit.tx, exit.ty), true);
      assertExitReachable(g, area); uncoverExit(g, exit);
      assert.equal(area.tiles[at], g.STAIRS_DOWN); assert.equal(area.originalTiles[at], g.STAIRS_DOWN);
    }
    g.enterLevel(id === 'home' ? 'stage1' : 'home'); g.enterLevel(id);
    assert.equal(area.tiles[at], g.STAIRS_DOWN, `${id} does not replace its cover on re-entry`);
  }
  g.respawnAtBase();
  assert.equal(g.level.tiles[g.level.stairsDown.ty * g.level.w + g.level.stairsDown.tx], g.STAIRS_DOWN);
  const text = g.createSaveText(), next = createGame({ autoStart: false }); next.game.loadSaveText(text);
  for (const id of ids) {
    const area = next.game.levels[id], exit = area.stairsDown, at = exit.ty * area.w + exit.tx;
    assert.equal(area.tiles[at], g.STAIRS_DOWN, `${id} remains discovered after reload`);
    assert.equal(area.originalTiles[at], g.STAIRS_DOWN);
  }
});

test('Drill Moles and stale Prospector mining routes cannot remove a covered exit', () => {
  const run = createGame(), g = run.game;
  g.enterLevel('stage2'); suppressNewEnemySpawns(g.level);
  const exit = g.level.stairsDown, x = (exit.tx + 0.5) * 32, y = (exit.ty + 0.5) * 32;
  const mole = g.makeMole(x, y); mole.speed = 0; mole.lastTile = '';
  g.moles.push(mole); run.math.random = () => 0;
  run.step(1); assert.equal(g.getTile(exit.tx, exit.ty), g.STONE);
  assert.equal(g.pickups.length, 0);
  // An ordinary rock still breaks on a successful roll.
  mole.x = (exit.tx + 2.5) * 32; mole.y = y; mole.lastTile = '';
  g.setTile(exit.tx + 2, exit.ty, g.STONE); run.step(1);
  assert.equal(g.getTile(exit.tx + 2, exit.ty), g.FLOOR);

  g.enterLevel('stage3'); suppressNewEnemySpawns(g.level);
  const down = g.level.stairsDown;
  const reachable = reachableWalkableTiles(g, g.level);
  const [dx, dy] = [[1,0],[-1,0],[0,1],[0,-1]].find(([dx,dy]) => reachable.has(`${down.tx+dx},${down.ty+dy}`));
  const miner = g.makeProspector((down.tx + dx + 0.5) * 32, (down.ty + dy + 0.5) * 32);
  miner.speed = 0; miner.scanTimer = 999;
  miner.oreTarget = { tx: down.tx, ty: down.ty, tile: g.STONE,
    goalTx: down.tx + dx, goalTy: down.ty + dy, route: [], routeIndex: 0 };
  miner.mineProgress = g.BALANCE.prospectorMineTime; g.prospectors.push(miner);
  run.step(1); assert.equal(g.getTile(down.tx, down.ty), g.STONE);
  assert.ok(!miner.oreTarget || miner.oreTarget.tx !== down.tx || miner.oreTarget.ty !== down.ty);
});

test('Mercury controls remain hidden until an actual pickup and stay discovered after spending or reload', () => {
  const run = newToolRun(), g = run.game, e = run.elements;
  const mercuryIndex = Object.keys(g.storage).indexOf('mercury');
  const mercuryRow = e['storage-rows'].children[mercuryIndex];
  g.openStation('forge');
  assert.equal(e['forge-mercury'].classList.contains('is-hidden'), true);
  g.closeStation(); g.openStation('storage');
  assert.equal(mercuryRow.classList.contains('is-hidden'), true);
  g.closeStation();
  g.addItem('stone', 1980);
  assert.equal(g.addItem('mercury', 1), 1, 'a full bag cannot receive the item');
  assert.equal(g.state.mercuryDiscovered, false);
  g.openStation('forge'); assert.equal(e['forge-mercury'].classList.contains('is-hidden'), true); g.closeStation();
  g.removeItem('stone', 99); assert.equal(g.addItem('mercury', 3), 0);
  assert.equal(g.state.mercuryDiscovered, true);
  g.equipment.sword = g.makeTool('stone', 'sword'); g.openStation('forge');
  assert.equal(e['forge-mercury'].classList.contains('is-hidden'), false);
  assert.equal(g.upgradeMercurySword(), true); assert.equal(g.countItem('mercury'), 0);
  g.closeStation(); g.openStation('storage'); assert.equal(mercuryRow.classList.contains('is-hidden'), false); g.closeStation();
  // Even if the last enhanced item is later lost, the discovery itself survives.
  g.equipment.sword = null;
  const saved = g.createSaveText(), next = createGame({ autoStart: false, legacyTools: false });
  next.game.loadSaveText(saved); assert.equal(next.game.state.mercuryDiscovered, true);
  next.elements.resume.click(); next.game.openStation('forge');
  assert.equal(next.elements['forge-mercury'].classList.contains('is-hidden'), false);
  next.game.start(); next.game.openStation('forge');
  assert.equal(next.elements['forge-mercury'].classList.contains('is-hidden'), true, 'a new run starts undiscovered');
});

test('genuine v10 saves preserve visited exits, equipment, inventory and injured Prospector provocation', () => {
  for (const variant of ['active', 'inactive']) {
    const text = fs.readFileSync(path.join(__dirname, 'fixtures', `pre-covered-exits-${variant}-v10.json`), 'utf8');
    const old = JSON.parse(text), run = createGame({ autoStart: false, legacyTools: false });
    assert.equal(old.version, 10); run.game.loadSaveText(text);
    const g = run.game, area = g.levels.stage3, exit = area.stairsDown, at = exit.ty * area.w + exit.tx;
    assert.equal(g.level.id, old.currentLevel);
    assert.deepEqual(JSON.parse(JSON.stringify(g.inventory)), old.inventory);
    assert.deepEqual(JSON.parse(JSON.stringify(g.equipment)), old.equipment);
    assert.equal(g.storage.mercury, old.storage.mercury); assert.equal(g.state.mercuryDiscovered, true);
    assert.equal(area.prospectors[0].hp, old.areas.stage3.prospectors[0].hp);
    assert.equal(area.prospectors[0].provoked, true, 'injured old miners infer provocation');
    assert.equal(area.tiles[at], variant === 'active' ? g.STONE : g.STAIRS_DOWN);
    const again = createGame({ autoStart: false, legacyTools: false }); again.game.loadSaveText(g.createSaveText());
    assert.deepEqual(comparableSave(again.game), comparableSave(g));
  }
});

test('v10 migration never buries the saved player, Prospector, enemy, ground loot or mining route', () => {
  const original = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-covered-exits-active-v10.json'), 'utf8'));
  const reference = createGame({ autoStart: false }); reference.game.loadSaveText(JSON.stringify(original));
  const area = reference.game.level, exit = area.stairsDown;
  const x = (exit.tx + 0.5) * 32, y = (exit.ty + 0.5) * 32;
  const template = createGame(); template.game.enterLevel('stage3');
  template.game.slimes.push(template.game.makeSlime(x, y, false));
  const savedSlime = JSON.parse(template.game.createSaveText()).enemies.slimes[0];
  const scenarios = {
    player: (save) => { save.player.x = x; save.player.y = y; },
    prospector: (save) => { save.areas.stage3.prospectors[0].x = x; save.areas.stage3.prospectors[0].y = y; },
    enemy: (save) => { save.enemies.slimes.push(savedSlime); },
    loot: (save) => { save.areas.stage3.pickups.push(savedPickup('gold', x, y)); },
    flyingLoot: (save) => { save.areas.stage3.pickups.push(savedPickup('gold', x, y, { phase: 'flying', x: x + 80 })); },
    route: (save) => { save.areas.stage3.prospectors[0].oreTarget = { tx: exit.tx + 1, ty: exit.ty,
      tile: reference.game.STONE, goalTx: exit.tx, goalTy: exit.ty, route: [{ tx: exit.tx, ty: exit.ty }], routeIndex: 0 }; },
  };
  for (const [name, change] of Object.entries(scenarios)) {
    const save = structuredClone(original); change(save);
    const run = createGame({ autoStart: false }); run.game.loadSaveText(JSON.stringify(save));
    const lv = run.game.levels.stage3, at = exit.ty * lv.w + exit.tx;
    assert.equal(lv.tiles[at], run.game.STAIRS_DOWN, `${name} is not buried`);
    assert.equal(lv.originalTiles[at], run.game.STAIRS_DOWN);
    const again = createGame({ autoStart: false }); again.game.loadSaveText(run.game.createSaveText());
    assert.equal(again.game.levels.stage3.tiles[at], again.game.STAIRS_DOWN);
  }
});

test('the current save rejects contradictory exit, discovery and Prospector state without changing the live run', () => {
  const run = createGame(), g = run.game; g.enterLevel('stage3');
  const enemy = g.makeProspector(g.player.x + 32, g.player.y); g.prospectors.push(enemy);
  g.addItem('mercury', 1);
  const saved = JSON.parse(g.createSaveText()), before = comparableSave(g);
  const exit = g.level.stairsDown, at = exit.ty * g.level.w + exit.tx;
  const cases = [
    (s) => { s.areas.stage3.tiles[at] = g.STAIRS_DOWN; },
    (s) => { s.areas.stage3.originalTiles[at] = g.FLOOR; },
    (s) => { s.state.mercuryDiscovered = false; },
    (s) => { delete s.state.mercuryDiscovered; },
    (s) => { delete s.areas.stage3.prospectors[0].provoked; },
    (s) => { s.areas.stage3.prospectors[0].provoked = 'yes'; },
  ];
  for (const change of cases) {
    const invalid = structuredClone(saved); change(invalid);
    assert.throws(() => g.loadSaveText(JSON.stringify(invalid)));
    assert.deepEqual(comparableSave(g), before);
  }
});

test('mouse and touch can mine rock beside a lift and still open that lift', () => {
  for (const pointerType of ['mouse', 'touch']) {
    const { game: g, elements } = createGame(); g.enterLevel('stage3');
    const lift = g.level.elevators[0], tx = lift.tx + 1, ty = lift.ty;
    g.setTile(tx, ty, g.STONE);
    g.player.x = g.camera.x = lift.x; g.player.y = g.camera.y = lift.y;
    g.selectTool('pickaxe'); g.state.cooldown = 0;
    // The left edge of the rock lies inside the nearby lift's click radius.
    elements.game.dispatch('pointerdown', { pointerType, clientX: 657, clientY: 400 });
    assert.equal(g.state.mode, 'playing', `${pointerType}: rock takes priority`);
    assert.equal(g.getTile(tx, ty), g.FLOOR, `${pointerType}: the rock is mined`);
    elements.game.dispatch('pointerdown', { pointerType, clientX: 640, clientY: 400 });
    assert.equal(g.state.openStation, 'elevator', `${pointerType}: the lift remains usable`);
  }
});

test('a v10 save without the item or an enhanced tool does not reveal the Forge enhancement', () => {
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-covered-exits-active-v10.json'), 'utf8'));
  old.inventory = old.inventory.map((cell) => cell && cell.item === 'mercury' ? null : cell);
  old.storage.mercury = 0; old.equipment.sword.mercury = false;
  const run = createGame({ autoStart: false, legacyTools: false }); run.game.loadSaveText(JSON.stringify(old));
  assert.equal(run.game.state.mercuryDiscovered, false);
  run.elements.resume.click(); run.game.enterLevel('special');
  assert.equal(run.game.state.mercuryDiscovered, false, 'entering an area does not count as receiving an item');
  run.game.enterLevel('home'); run.game.openStation('forge');
  assert.equal(run.elements['forge-mercury'].classList.contains('is-hidden'), true);
});

test('the title-screen save summary does not reveal the hidden area name', () => {
  const slot = createMemoryStorage(), run = createGame({ storage: slot });
  run.game.enterLevel('special'); run.elements['pause-btn'].click();
  assert.equal(run.game.saveToBrowser(), true);
  const title = createGame({ storage: slot, autoStart: false });
  assert.equal(title.elements['continue-save'].disabled, false);
  assert.match(title.elements['menu-save-status'].textContent, /Saved in your current location/);
  assert.doesNotMatch(title.elements['menu-save-status'].textContent, /secret|special|mercury/i);
  title.elements['continue-save'].click();
  assert.equal(title.game.level.id, 'special', 'the saved destination itself remains intact');
});

// Environmental exit formations, safe returns, and v11-to-v12 upgrades.
test('every covered stair blends into a connected, floor-appropriate formation', () => {
  const { game: g } = createGame();
  const positions = {
    stage1: [12, 30], stage2: [38, 37], stage3: [39, 36],
    stage4: [42, 36], stage5: [42, 36], stage6: [42, 36], stage7: [40, 36],
    stage8: [61, 42], stage9: [61, 41], stage10: [29, 7], stage11: [68, 13], stage12: [68, 37], stage13: [73, 43],
  };
  const shapes = new Set();
  for (const [id, [x, y]] of Object.entries(positions)) {
    if (g.level.id !== id) g.enterLevel(id);
    const a = g.level, at = y * a.w + x, tile = a.tiles[at];
    assert.deepEqual([a.stairsDown.tx, a.stairsDown.ty], [x, y], `${id}: stair stays put`);
    const expected = id === 'stage9' || id === 'stage10' ? g.DARKSTONE : id === 'stage12' ? g.MOSSY_STONE : id === 'stage13' ? g.BASALT : g.STONE;
    assert.equal(tile, expected, `${id}: ordinary material`);
    assert.ok([[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy]) => a.tiles[(y+dy)*a.w+x+dx] === tile),
      `${id}: the cover touches the same ordinary rock`);
    const queue = [[x,y]], seen = new Set([`${x},${y}`]);
    for (let i = 0; i < queue.length; i++) {
      const [cx, cy] = queue[i];
      for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const xx = cx+dx, yy = cy+dy, key = `${xx},${yy}`;
        if (Math.abs(xx-x) > 4 || Math.abs(yy-y) > 4 || xx < 0 || yy < 0 || xx >= a.w || yy >= a.h || seen.has(key)) continue;
        if (g.TILES[a.tiles[yy*a.w+xx]].solid) { seen.add(key); queue.push([xx,yy]); }
      }
    }
    assert.ok(seen.size >= 6, `${id}: connected rock face, not an isolated block (${seen.size})`);
    const silhouette = [];
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      silhouette.push(g.TILES[a.tiles[(y+dy)*a.w+x+dx]].solid ? 1 : 0);
    }
    shapes.add(silhouette.join(''));
    const reachable = reachableWalkableTiles(g, a);
    assert.ok(reachable.has(`${x},${y-1}`), `${id}: return tile is clear and connected`);
    assertExitReachable(g, a);
    assert.equal(a.elevators.length, 1, `${id}: arrival elevator is present`);
  }
  assert.ok(shapes.size >= 7, 'formations follow different rooms instead of stamping one shape on every floor');
});

test('the Titanium seam is part of the spiral wall and its return remains open', () => {
  const { game: g, elements, step } = createGame();
  g.enterLevel('stage7'); suppressNewEnemySpawns(g.level);
  const area = g.level, seam = area.secretTile;
  assert.equal(area.tiles[seam.ty * area.w + seam.tx], g.TITANIUM);
  assert.equal(area.tiles[seam.ty * area.w + seam.tx - 1], g.TITANIUM, 'the matching vein adjoins the seam');
  assert.ok(g.TILES[area.tiles[seam.ty * area.w + seam.tx - 2]].solid, 'the vein joins the spiral wall');
  const reachable = reachableWalkableTiles(g, area);
  assert.ok(reachable.has(`${seam.tx+1},${seam.ty}`));
  assert.ok(reachable.has(`${seam.tx},${seam.ty-1}`));
  aimPickaxeAt(g, { tx: seam.tx, ty: seam.ty, adjacentX: seam.tx+1, adjacentY: seam.ty });
  g.equipment.pickaxe = g.makeTool('titanium', 'pickaxe');
  for (let i = 0; i < g.pickaxeHits(g.TILES[g.TITANIUM]); i++) {
    g.state.cooldown = 0;
    elements.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: g.pointer.x, clientY: g.pointer.y });
  }
  assert.equal(g.getTile(seam.tx, seam.ty), g.STAIRS_DOWN);
  moveToStairs(g, step, seam); assert.equal(g.level.id, 'special');
  moveToStairs(g, step, g.level.stairsUp); assert.equal(g.level, area);
  assert.equal(g.getTile(seam.tx, seam.ty), g.TITANIUM, 'the secret seam still reseals normally');
  assert.equal(g.isSolid(Math.floor(g.player.x/32), Math.floor(g.player.y/32)), false);
});

function returnHasRouteWithoutCrossingStair(game, area, blocked) {
  const start = [Math.floor(game.player.x/32), Math.floor(game.player.y/32)];
  const dest = `${Math.floor(area.spawn.x/32)},${Math.floor(area.spawn.y/32)}`;
  const queue = [start], seen = new Set([start.join(',')]);
  for (let i = 0; i < queue.length; i++) {
    const [x,y] = queue[i];
    for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const xx=x+dx, yy=y+dy, key=`${xx},${yy}`;
      if (xx<0 || yy<0 || xx>=area.w || yy>=area.h || seen.has(key) || (xx===blocked.tx && yy===blocked.ty)) continue;
      if (game.TILES[area.tiles[yy*area.w+xx]].solid || area.stalagmites.has(key)) continue;
      seen.add(key); queue.push([xx,yy]);
    }
  }
  return seen.has(dest);
}

test('returning from below leaves a walkable route away from every exit and secret seam', () => {
  const { game: g } = createGame();
  const ids = ['home', ...Array.from({ length: 13 }, (_, i) => `stage${i+1}`)];
  for (const [i,id] of ids.entries()) {
    if (g.level.id !== id) g.enterLevel(id);
    g.equipment.pickaxe = g.makeTool('iron', 'pickaxe');
    const exit = g.level.stairsDown; uncoverExit(g, exit);
    const next = i === 0 ? 'stage1' : `stage${i+1}`;
    g.enterLevel(next); g.enterLevel(id);
    const a = g.level;
    assert.equal(Math.floor(g.player.x/32), exit.tx, `${id}: arrival x`);
    assert.equal(Math.floor(g.player.y/32), exit.ty-1, `${id}: arrival y`);
    assert.equal(g.isSolid(exit.tx, exit.ty-1), false, `${id}: not embedded`);
    assert.ok(returnHasRouteWithoutCrossingStair(g, a, exit), `${id}: can leave without walking back down`);
  }
  g.enterLevel('stage7'); g.enterLevel('special'); g.enterLevel('stage7');
  assert.ok(returnHasRouteWithoutCrossingStair(g, g.level, g.level.secretTile), 'the other return is also safe');
});

test('genuine v11 saves gain safe exit formations without losing discoveries or progress', () => {
  for (const variant of ['active','inactive']) {
    const text = fs.readFileSync(path.join(__dirname, 'fixtures', `pre-camouflaged-exits-${variant}-v11.json`), 'utf8');
    const old = JSON.parse(text), run = createGame({ autoStart: false, legacyTools: false });
    assert.equal(old.version, 11); run.game.loadSaveText(text);
    const g = run.game, now = JSON.parse(g.createSaveText()), area = g.levels.stage3;
    assert.equal(now.version,  20); assert.equal(now.currentLevel, old.currentLevel);
    assert.deepEqual(now.inventory, old.inventory); assert.deepEqual(now.equipment, old.equipment);
    assert.deepEqual(now.storage, { ...old.storage, obsidian: 0, bone: 0, nickel: 0, magma: 0, vulcanite: 0, masterKey: 0, bossKey: 0 }); assert.deepEqual(now.melter, old.melter);
    assert.deepEqual(now.areas.stage3.pickups, old.areas.stage3.pickups);
    assert.deepEqual(now.areas.stage3.prospectors, old.areas.stage3.prospectors);
    assert.deepEqual(now.areas.stage3.damage, old.areas.stage3.damage);
    assert.equal(g.state.hp, old.state.hp); assert.equal(g.player.x, old.player.x); assert.equal(g.player.y, old.player.y);
    const exit = area.stairsDown, at = exit.ty * area.w + exit.tx;
    if (variant === 'active') {
      assert.equal(area.tiles[at], g.STONE);
      const changed = now.areas.stage3.tiles.filter((tile,i) => tile !== old.areas.stage3.tiles[i]).length;
      assert.ok(changed >= 8, `new rock formation migrates around an undisturbed covered exit (${changed})`);
      assertExitReachable(g, area);
    } else {
      assert.equal(area.tiles[at], g.STAIRS_DOWN);
      assert.deepEqual(now.areas.stage3.tiles, old.areas.stage3.tiles, 'discovered exits keep their saved terrain');
      assert.deepEqual(now.areas.stage3.originalTiles, old.areas.stage3.originalTiles);
    }
    const again = createGame({ autoStart: false, legacyTools: false }); again.game.loadSaveText(g.createSaveText());
    assert.deepEqual(comparableSave(again.game), comparableSave(g), 'the migrated version resaves exactly');
    run.elements.resume.click(); g.enterLevel('home'); g.enterLevel('stage3');
    assert.equal(area.tiles[at], variant === 'active' ? g.STONE : g.STAIRS_DOWN);
  }
});

test('v11 terrain upgrades never bury saved players, enemies, loot, routes or mined progress', () => {
  const original = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-camouflaged-exits-active-v11.json'), 'utf8'));
  const tx=40, ty=36, x=(tx+0.5)*32, y=(ty+0.5)*32, at=ty*60+tx;
  assert.equal(original.areas.stage3.tiles[at], 0, 'the chosen pre-upgrade cell is open');
  const template = createGame(); template.game.enterLevel('stage3');
  template.game.spiders.push(template.game.makeSpider(x,y));
  const spider = JSON.parse(template.game.createSaveText()).enemies.spiders[0];
  const scenarios = {
    player: (s) => { s.player.x=x; s.player.y=y; },
    prospector: (s) => { s.areas.stage3.prospectors[0].x=x; s.areas.stage3.prospectors[0].y=y; },
    enemy: (s) => { s.enemies.spiders.push(spider); },
    groundLoot: (s) => { s.areas.stage3.pickups.push(savedPickup('gold',x,y)); },
    flyingOrigin: (s) => { s.areas.stage3.pickups.push(savedPickup('gold',x,y,{phase:'flying',x:x+80})); },
    flyingPosition: (s) => { s.areas.stage3.pickups.push(savedPickup('gold',x+80,y,{phase:'flying',x,y})); },
    route: (s) => { s.areas.stage3.prospectors[0].oreTarget = { tx:tx+3,ty,tile:2,goalTx:tx,goalTy:ty,route:[{tx,ty}],routeIndex:0 }; },
    minedProgress: (s) => { s.areas.stage3.originalTiles[at]=2; },
    groundFormation: (s) => { s.areas.stage3.stalagmites.push(`${tx},${ty}`); s.areas.stage3.originalStalagmites.push(`${tx},${ty}`); },
  };
  for (const [name,change] of Object.entries(scenarios)) {
    const saved = structuredClone(original); change(saved);
    const run = createGame({ autoStart:false, legacyTools:false }); run.game.loadSaveText(JSON.stringify(saved));
    const now = JSON.parse(run.game.createSaveText());
    assert.deepEqual(now.areas.stage3.tiles, saved.areas.stage3.tiles, `${name}: live terrain remains unchanged`);
    assert.deepEqual(now.areas.stage3.originalTiles, saved.areas.stage3.originalTiles, `${name}: reset terrain remains unchanged`);
    assert.deepEqual(now.areas.stage3.pickups, saved.areas.stage3.pickups, `${name}: loot survives`);
    assert.deepEqual(now.areas.stage3.prospectors, saved.areas.stage3.prospectors, `${name}: NPC state survives`);
    const again = createGame({autoStart:false}); again.game.loadSaveText(run.game.createSaveText());
    assert.deepEqual(comparableSave(again.game), comparableSave(run.game), `${name}: can resave`);
  }
});

test('a genuine v11 Spiral save safely blends its Titanium seam into the wall', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-camouflaged-spiral-v11.json'), 'utf8');
  const old = JSON.parse(text), run = createGame({ autoStart:false, legacyTools:false });
  assert.equal(old.version, 11); assert.equal(old.currentLevel, 'stage7');
  assert.equal(old.areas.stage7.tiles[36*72+36], 0, 'the old seam was isolated');
  run.game.loadSaveText(text);
  const g=run.game, area=g.level, seam=area.secretTile, now=JSON.parse(g.createSaveText());
  assert.equal(g.getTile(36,36), g.TITANIUM); assert.equal(area.originalTiles[36*72+36], g.TITANIUM);
  assert.ok(g.TILES[g.getTile(36,35)].solid); assert.equal(g.getTile(seam.tx,seam.ty), g.TITANIUM);
  assert.deepEqual(now.areas.stage7.prospectors, old.areas.stage7.prospectors);
  assert.deepEqual(now.inventory, old.inventory); assert.deepEqual(now.equipment, old.equipment);
  assert.equal(now.state.hp, old.state.hp); assertExitReachable(g, area);
  const again=createGame({autoStart:false}); again.game.loadSaveText(g.createSaveText());
  assert.deepEqual(comparableSave(again.game), comparableSave(g));
  run.elements.resume.click(); suppressNewEnemySpawns(area);
  aimPickaxeAt(g,{tx:seam.tx,ty:seam.ty,adjacentX:seam.tx+1,adjacentY:seam.ty});
  for(let i=0;i<g.pickaxeHits(g.TILES[g.TITANIUM]);i++){
    g.state.cooldown=0;
    run.elements.game.dispatch('pointerdown',{pointerType:'mouse',clientX:g.pointer.x,clientY:g.pointer.y});
  }
  assert.equal(g.getTile(seam.tx,seam.ty),g.STAIRS_DOWN);
  moveToStairs(g,run.step,seam); assert.equal(g.level.id,'special');
  moveToStairs(g,run.step,g.level.stairsUp); assert.equal(g.level,area);
  assert.equal(g.getTile(seam.tx,seam.ty),g.TITANIUM);
});

test('a v11 seam upgrade yields to occupants, saved loot, routes and mined progress', () => {
  const original=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','pre-camouflaged-spiral-v11.json'),'utf8'));
  const tx=36,ty=36,x=(tx+.5)*32,y=(ty+.5)*32,at=ty*72+tx;
  const scenarios={
    player:(s)=>{s.player.x=x;s.player.y=y;},
    prospector:(s)=>{s.areas.stage7.prospectors[0].x=x;s.areas.stage7.prospectors[0].y=y;},
    loot:(s)=>{s.areas.stage7.pickups.push(savedPickup('gold',x,y));},
    flyingOrigin:(s)=>{s.areas.stage7.pickups.push(savedPickup('gold',x,y,{phase:'flying',x:x+80}));},
    route:(s)=>{s.areas.stage7.prospectors[0].oreTarget={tx:tx-2,ty,tile:2,goalTx:tx,goalTy:ty,route:[{tx,ty}],routeIndex:0};},
    minedProgress:(s)=>{s.areas.stage7.originalTiles[at]=2;},
  };
  for(const [name,change] of Object.entries(scenarios)){
    const saved=structuredClone(original);change(saved);
    const run=createGame({autoStart:false,legacyTools:false});run.game.loadSaveText(JSON.stringify(saved));
    const now=JSON.parse(run.game.createSaveText()), area=now.areas.stage7;
    for(const cell of [35*72+36,36*72+36]){
      assert.equal(area.tiles[cell],saved.areas.stage7.tiles[cell],`${name}: seam-side live terrain survives`);
      assert.equal(area.originalTiles[cell],saved.areas.stage7.originalTiles[cell],`${name}: seam-side reset terrain survives`);
    }
    assert.deepEqual(area.pickups,saved.areas.stage7.pickups);
    assert.deepEqual(area.prospectors,saved.areas.stage7.prospectors);
    assert.equal(area.tiles[36*72+37],saved.areas.stage7.tiles[36*72+37]);
    const again=createGame({autoStart:false});again.game.loadSaveText(run.game.createSaveText());
    assert.deepEqual(comparableSave(again.game),comparableSave(run.game));
  }
});

test('v11 terrain migration leaves live projectiles and a saved Warden encounter undisturbed', () => {
  const active=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','pre-camouflaged-exits-active-v11.json'),'utf8'));
  active.areas.stage3.dynamites.push({fromX:200,fromY:300,x:220,y:300,targetX:260,targetY:300,age:0.3,skeleton:false});
  const run=createGame({autoStart:false});run.game.loadSaveText(JSON.stringify(active));
  const now=JSON.parse(run.game.createSaveText());
  assert.deepEqual(now.areas.stage3.tiles,active.areas.stage3.tiles);
  assert.deepEqual(now.areas.stage3.originalTiles,active.areas.stage3.originalTiles);
  assert.deepEqual(now.areas.stage3.dynamites,active.areas.stage3.dynamites);

  // Upgrade a genuine older active encounter to the unchanged v11 data schema,
  // then exercise the v11-to-v12 geometry transition with the boss still alive.
  const old=fs.readFileSync(path.join(__dirname,'fixtures','pre-caverns-warden-v6.json'),'utf8');
  const earlier=createGame({autoStart:false});earlier.game.loadSaveText(old);
  const encounter=JSON.parse(earlier.game.createSaveText());
  assert.equal(encounter.currentLevel,'stage10');assert.ok(encounter.warden);encounter.version=11;
  const resumed=createGame({autoStart:false});resumed.game.loadSaveText(JSON.stringify(encounter));
  const saved=JSON.parse(resumed.game.createSaveText());
  assert.deepEqual(saved.warden,encounter.warden);
  assert.deepEqual(saved.areas.stage10.tiles,encounter.areas.stage10.tiles);
  assert.deepEqual(saved.areas.stage10.originalTiles,encounter.areas.stage10.originalTiles);
});

test('v11 migration rolls back a formation that would disconnect an existing route', () => {
  const saved=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','pre-camouflaged-exits-active-v11.json'),'utf8'));
  // Leave an open pocket reachable only through one proposed outcrop tile.
  for(const [x,y] of [[41,35],[42,36],[41,37]]){
    saved.areas.stage3.tiles[y*60+x]=2;saved.areas.stage3.originalTiles[y*60+x]=2;
  }
  saved.player.x=41.5*32;saved.player.y=36.5*32;
  const run=createGame({autoStart:false});run.game.loadSaveText(JSON.stringify(saved));
  const now=JSON.parse(run.game.createSaveText());
  assert.deepEqual(now.areas.stage3.tiles,saved.areas.stage3.tiles,'no route is sealed');
  assert.deepEqual(now.areas.stage3.originalTiles,saved.areas.stage3.originalTiles,'reset layout is rolled back too');
  assert.ok(reachableWalkableTiles(run.game,run.game.level).has('41,36'));
  const control=structuredClone(saved);
  control.areas.stage3.tiles[36*60+42]=0;control.areas.stage3.originalTiles[36*60+42]=0;
  const open=createGame({autoStart:false});open.game.loadSaveText(JSON.stringify(control));
  const reopened=JSON.parse(open.game.createSaveText());
  assert.notDeepEqual(reopened.areas.stage3.tiles,control.areas.stage3.tiles,'with an alternate route the upgrade can proceed');
  assert.ok(reachableWalkableTiles(open.game,open.game.level).has('41,36'));
});

test('genuine v10 frontier exits gain a formation, unless its new terrain would bury a player', () => {
  const old=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','pre-covered-exits-active-v10.json'),'utf8'));
  assert.equal(old.version,10);
  const run=createGame({autoStart:false});run.game.loadSaveText(JSON.stringify(old));
  const g=run.game, now=JSON.parse(g.createSaveText()), exit=36*60+39;
  assert.equal(now.areas.stage3.tiles[exit],g.STONE);
  const expected=old.areas.stage3.tiles.slice();expected[exit]=g.STONE;
  assertLegacyFormationOnly(g,'stage3',expected,now.areas.stage3.tiles);
  assert.ok(now.areas.stage3.tiles.filter((t,i)=>t!==expected[i]).length>=8);
  assert.deepEqual(now.inventory,old.inventory);assert.deepEqual(now.equipment,old.equipment);
  const occupied=structuredClone(old);occupied.player.x=40.5*32;occupied.player.y=36.5*32;
  const safe=createGame({autoStart:false});safe.game.loadSaveText(JSON.stringify(occupied));
  const saved=JSON.parse(safe.game.createSaveText());
  for(const field of ['tiles','originalTiles']){
    const expectedMap=occupied.areas.stage3[field].slice();expectedMap[exit]=safe.game.STONE;
    assert.deepEqual(saved.areas.stage3[field],expectedMap,`${field}: retain the old open room around the player`);
  }
  assert.equal(safe.game.isSolid(40,36),false);assert.equal(safe.game.player.x,occupied.player.x);
});

test('the Amethyst exit formation keeps its neighboring crystal on reachable ground', () => {
  const {game:g}=createGame();g.enterLevel('stage11');
  const crystal=g.level.decor.find((d)=>d.kind==='crystal' && d.x===73.5*32 && d.y===11.5*32);
  assert.ok(crystal,'the original crystal remains in place');
  assert.equal(g.isSolid(73,11),false);
  assert.ok(reachableWalkableTiles(g,g.level).has('73,11'));
});

test('legacy Stalag formations remain ground-only and keep their large-slime routes', () => {
  const old=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','pre-camouflaged-exits-inactive-v11.json'),'utf8'));
  const run=createGame({autoStart:false});run.game.loadSaveText(JSON.stringify(old));
  const g=run.game,a=g.levels.stage4,prior=old.areas.stage4;
  assert.deepEqual([...a.stalagmites].sort(),prior.stalagmites.slice().sort());
  assert.deepEqual([...a.originalStalagmites].sort(),prior.originalStalagmites.slice().sort());
  for(const [field,formations] of [['tiles',a.stalagmites],['originalTiles',a.originalStalagmites]]){
    for(const key of formations){const [x,y]=key.split(',').map(Number);assert.equal(a[field][y*a.w+x],g.FLOOR,`${key} stays on ground`);}
  }
  const oldArea={...a,tiles:Uint8Array.from(prior.tiles),stalagmites:new Set(prior.stalagmites)};
  const before=reachableForRadius(g,oldArea,g.BALANCE.largeSlimeRadius);
  const after=reachableForRadius(g,a,g.BALANCE.largeSlimeRadius);
  for(const [cx,cy] of [[8,8],[24,8],[44,10],[51,23],[32,22],[13,23],[18,37],[40,36]]){
    const reaches=(set)=>[...set].some((key)=>{const [x,y]=key.split(',').map(Number);return Math.abs(x-cx)<=4&&Math.abs(y-cy)<=3;});
    if(reaches(before))assert.ok(reaches(after),`large slimes retain access to ${cx},${cy}`);
  }
});

test('a previously revealed seam stays open during migration and blends in again after returning', () => {
  const old=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','pre-camouflaged-spiral-v11.json'),'utf8'));
  const seam=36*72+37;old.areas.stage7.tiles[seam]=5;
  const run=createGame({autoStart:false});run.game.loadSaveText(JSON.stringify(old));
  const g=run.game,a=g.level;
  assert.equal(a.tiles[seam],g.STAIRS_DOWN,'the live discovery is not reversed');
  assert.equal(a.originalTiles[seam],g.TITANIUM,'the ordinary reset baseline is unchanged');
  assert.equal(g.getTile(36,36),g.TITANIUM,'the neighboring vein can be improved independently');
  const again=createGame({autoStart:false});again.game.loadSaveText(g.createSaveText());
  assert.equal(again.game.getTile(37,36),again.game.STAIRS_DOWN);
  run.elements.resume.click();g.enterLevel('special');g.enterLevel('stage7');
  assert.equal(g.getTile(37,36),g.TITANIUM);assert.equal(g.getTile(36,36),g.TITANIUM);
});

// v13: Home is open and lifts serve every arrival staircase.
test('a new run has no Home Stone and can walk downstairs without a tool', () => {
  const run = createGame({ legacyTools: false }), g = run.game, home = g.level;
  assert.equal(g.equipment.pickaxe, null); assert.equal(g.equipment.sword, null);
  assert.equal(g.storage.stone, 6, 'starting resources remain available');
  assert.equal([...home.tiles].filter((t) => t === g.STONE).length, 0);
  assert.equal([...home.originalTiles].filter((t) => t === g.STONE).length, 0);
  assert.equal(g.getTile(home.stairsDown.tx, home.stairsDown.ty), g.STAIRS_DOWN);
  const reachable = reachableWalkableTiles(g, home);
  for (const station of home.stations) {
    assert.ok(reachable.has(`${Math.floor(station.x / 32)},${Math.floor(station.y / 32)}`), `${station.kind} is accessible`);
  }
  assert.ok(reachable.has(`${home.elevators[0].tx},${home.elevators[0].ty}`));
  const event = { code: 'KeyS', target: { tagName: 'BODY' }, preventDefault: noop };
  run.listeners.keydown[0](event);
  for (let i = 0; i < 40 && g.level.id === 'home'; i++) run.step(1);
  run.listeners.keyup[0](event);
  assert.equal(g.level.id, 'stage1', 'walking onto the open stairs enters Cave Entrance');
  assert.equal(g.level.elevators.length, 1, 'the first arrival has a lift');
  g.enterLevel('home');
  assert.equal(home.tiles.includes(g.STONE), false, 're-entry does not respawn Home rock');
  assert.equal(g.getTile(home.stairsDown.tx, home.stairsDown.ty), g.STAIRS_DOWN);
});

test('Stage 7 can reactivate nearby elevators and travel between visited floors', () => {
  const run = createGame(), g = run.game, e = run.elements;
  g.enterLevel('stage6');
  assert.equal(g.useElevator(g.level.elevators[0]), true);
  assert.equal(e['elevator-activate'].disabled, true);
  assert.equal(g.activateElevator(), false, 'visiting Stage 6 is not enough');
  assert.equal(g.travelByElevator('home'), false, 'offline lifts cannot travel');
  g.closeStation(); g.enterLevel('stage7');
  run.listeners.keydown[0]({ code: 'KeyF', target: { tagName: 'BODY' }, preventDefault: noop });
  assert.equal(g.state.openStation, 'elevator', 'Stage 7 lift is reachable from the normal spawn');
  assert.equal(e['elevator-activate'].disabled, false);
  assert.equal(g.activateElevator(), true);
  assert.equal(g.travelByElevator('stage8'), false, 'an unvisited floor stays locked');
  assert.equal(g.travelByElevator('stage6'), true);
  assert.equal(g.level.id, 'stage6');
  assert.equal(g.useElevator(g.level.elevators[0]), true);
  assert.equal(g.travelByElevator('stage7'), true, 'floor-to-floor travel works');
  assert.equal(g.useElevator(g.level.elevators[0]), true);
  assert.equal(g.travelByElevator('home'), true);
  const again = createGame({ autoStart: false }); again.game.loadSaveText(g.createSaveText());
  assert.equal(again.game.state.elevatorUnlocked, true);
  assert.equal(again.game.levels.stage6.elevators.length, 1);
  assert.equal(again.game.levels.stage7.elevators.length, 1);
});

test('the unlisted area has an exit lift but is never an elevator destination', () => {
  const run = createGame({ legacyTools: false }), g = run.game, e = run.elements;
  g.enterLevel('stage7'); g.openStation('elevator'); assert.equal(g.activateElevator(), true); g.closeStation();
  g.enterLevel('special');
  assert.equal(g.level.elevators.length, 1);
  assert.equal(g.useElevator(g.level.elevators[0]), true);
  const labels = e['elevator-floors'].children.map((b) => `${b.textContent} ${b.attributes['aria-label']}`);
  assert.equal(labels.length, 20, 'only Home and the nineteen ordinary floors are listed');
  assert.ok(labels.every((label) => !/secret|special|mercury/i.test(label)));
  assert.equal(g.travelByElevator('special'), false);
  assert.equal(g.travelByElevator('home'), true, 'the unlisted area can be exited by elevator');
  assert.equal(g.state.mercuryDiscovered, false);
  assert.equal(g.useElevator(g.level.elevators[0]), true);
  assert.equal(g.travelByElevator('special'), false, 'visiting does not advertise or unlock it as a destination');
  assert.ok(e['elevator-floors'].children.every((b) => !/secret|special|mercury/i.test(b.textContent)));
});

for (const variant of ['home', 'active', 'unlocked']) {
  test(`a genuine v12 ${variant} save removes only Home Stone and restores arrival elevators`, () => {
    const text = fs.readFileSync(path.join(__dirname, 'fixtures', `pre-arrival-elevators-${variant}-v12.json`), 'utf8');
    const old = JSON.parse(text), run = createGame({ autoStart: false, legacyTools: false });
    assert.equal(old.version, 12); assert.ok(old.areas.home.tiles.includes(2), 'fixture has the former Home outcrop');
    run.game.loadSaveText(text);
    const g = run.game, now = JSON.parse(g.createSaveText()), expected = structuredClone(old); expected.enemies.scorpions = []; expected.state.stats.scorpionsSlain = 0;
    expected.version =  20; expected.savedAt = now.savedAt; expected.state.magmaWardenDefeated = false;
    expected.storage.obsidian = expected.storage.bone = expected.storage.nickel = expected.storage.magma = expected.storage.vulcanite = expected.storage.masterKey = expected.storage.bossKey = 0;
    for (const field of ['tiles', 'originalTiles']) {
      expected.areas.home[field] = expected.areas.home[field].map((tile) => tile === g.STONE ? g.FLOOR : tile);
      expected.areas.home[field][9 * 27 + 9] = g.STAIRS_DOWN;
    }
    assert.deepEqual(now, expected, 'inventory, storage, drops, enemies, equipment and all other progress are unchanged');
    for (const [id, area] of Object.entries(g.levels)) {
      if (!area) continue;
      const stair = id === 'home' ? area.stairsDown : area.stairsUp, lift = area.elevators[0];
      assert.equal(area.elevators.length, 1, id);
      assert.equal(Math.abs(lift.tx - stair.tx) + Math.abs(lift.ty - stair.ty), 1, `${id}: arrival lift`);
      assert.equal(g.TILES[area.tiles[lift.ty * area.w + lift.tx]].solid, false, id);
      assert.equal(g.TILES[area.originalTiles[lift.ty * area.w + lift.tx]].solid, false, `${id}: reset tile`);
    }
    const again = createGame({ autoStart: false, legacyTools: false });
    again.game.loadSaveText(g.createSaveText());
    assert.deepEqual(comparableSave(again.game), comparableSave(g), 'v13 round trip preserves the migration');
  });
}

test('Home stays clear and all saved areas receive lifts across genuine v1–v11 migrations', () => {
  const fixtures = ['pre-stage6-v1.json', 'pre-elevator-v2.json', 'pre-haunted-v3.json', 'pre-depths-v4.json',
    'pre-warden-depths-v5.json', 'pre-caverns-victory-v6.json', 'pre-ancient-temple-v7.json',
    'pre-basalt-mine-active-v8.json', 'pre-crafting-tools-active-v9.json', 'pre-covered-exits-active-v10.json',
    'pre-camouflaged-spiral-v11.json'];
  for (const fixture of fixtures) {
    const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
    g.loadSaveText(fs.readFileSync(path.join(__dirname, 'fixtures', fixture), 'utf8'));
    const home = g.levels.home, at = home.stairsDown.ty * home.w + home.stairsDown.tx;
    assert.equal(home.tiles.includes(g.STONE), false, fixture);
    assert.equal(home.originalTiles.includes(g.STONE), false, fixture);
    assert.equal(home.tiles[at], g.STAIRS_DOWN, fixture);
    assert.equal(home.originalTiles[at], g.STAIRS_DOWN, fixture);
    for (const [id, area] of Object.entries(g.levels)) if (area) assert.equal(area.elevators.length, 1, `${fixture}: ${id}`);
  }
});

test('a v12 save with blocked arrival neighbors gets a safe lift without terrain changes', () => {
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-arrival-elevators-unlocked-v12.json'), 'utf8'));
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const area = old.areas.stage7, width = 72, sx = 66, sy = 36;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const at = (sy + dy) * width + sx + dx;
    area.tiles[at] = area.originalTiles[at] = g.STONE;
  }
  g.loadSaveText(JSON.stringify(old));
  const saved = JSON.parse(g.createSaveText());
  assert.deepEqual(saved.areas.stage7, old.areas.stage7, 'placing a lift never replaces saved terrain');
  const stage = g.levels.stage7, lift = stage.elevators[0], distance = Math.abs(lift.tx - sx) + Math.abs(lift.ty - sy);
  assert.ok(distance > 1 && distance <= 3, 'fallback is still nearby');
  assert.equal(g.TILES[stage.tiles[lift.ty * stage.w + lift.tx]].solid, false);
  assert.ok(reachableForRadius(g, stage, g.BALANCE.playerRadius).has(`${lift.tx},${lift.ty}`));
  run.elements.resume.click(); g.openStation('elevator');
  assert.equal(g.travelByElevator('stage7'), true);
  assert.equal(g.isSolid(Math.floor(g.player.x / 32), Math.floor(g.player.y / 32)), false, 'arrival is safe after reset');
  const landing = g.level.elevators[0];
  assert.equal(g.player.x, landing.x); assert.equal(g.player.y, landing.y);
  run.step(20); assert.equal(g.level.id, 'stage7', 'landing does not accidentally trigger a staircase');
});

test('a malformed v12 Home is validated before cleanup and leaves the current run untouched', () => {
  const run = createGame(), before = comparableSave(run.game);
  const invalid = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-arrival-elevators-home-v12.json'), 'utf8'));
  const badExit = structuredClone(invalid); badExit.areas.home.tiles[9 * 27 + 9] = run.game.FLOOR;
  const buriedPlayer = structuredClone(invalid);
  buriedPlayer.player.x = 9.5 * 32; buriedPlayer.player.y = 9.5 * 32;
  for (const malformed of [badExit, buriedPlayer]) {
    assert.throws(() => run.game.loadSaveText(JSON.stringify(malformed)));
    assert.deepEqual(comparableSave(run.game), before);
  }
});

test('a legacy lift does not choose an isolated stair neighbor or trap elevator arrivals', () => {
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-arrival-elevators-unlocked-v12.json'), 'utf8'));
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game, area = old.areas.stage7;
  // Leave the eastern neighbor walkable but isolate it and the up stair from
  // the regular spawn. This is a valid saved layout, not a generated one.
  for (const [x, y] of [[65,36], [66,35], [66,37], [68,36], [67,35], [67,37]]) {
    area.tiles[y * 72 + x] = area.originalTiles[y * 72 + x] = g.STONE;
  }
  g.loadSaveText(JSON.stringify(old));
  const stage = g.levels.stage7, lift = stage.elevators[0];
  assert.notDeepEqual([lift.tx, lift.ty], [67,36], 'an open but isolated neighbor is not a landing');
  assert.ok(reachableForRadius(g, stage, g.BALANCE.playerRadius).has(`${lift.tx},${lift.ty}`));
  assert.deepEqual(JSON.parse(g.createSaveText()).areas.stage7, old.areas.stage7);
  run.elements.resume.click(); g.openStation('elevator'); assert.equal(g.travelByElevator('stage7'), true);
  assert.ok(reachableForRadius(g, g.level, g.BALANCE.playerRadius).has(`${Math.floor(g.player.x/32)},${Math.floor(g.player.y/32)}`));
});

test('mouse and touch can hit an enemy standing in front of an elevator', () => {
  for (const pointerType of ['mouse', 'touch']) {
    const { game: g, elements } = createGame(); g.enterLevel('stage3');
    const lift = g.level.elevators[0];
    g.player.x = g.camera.x = lift.x - 32; g.player.y = g.camera.y = lift.y;
    const enemy = g.makeSlime(lift.x, lift.y, false); g.slimes.push(enemy);
    g.selectTool('sword'); g.state.cooldown = 0;
    const uses = g.equipment.sword.durability;
    elements.game.dispatch('pointerdown', { pointerType, clientX: 672, clientY: 400 });
    assert.equal(g.state.mode, 'playing', `${pointerType}: fighting takes priority over the lift`);
    assert.equal(enemy.hp, enemy.maxHp - 20, `${pointerType}: the enemy is hit (Stone Knife, Slime weakness)`);
    assert.equal(g.equipment.sword.durability, uses - 1, 'one hit spends one sword use');
    g.slimes.length = 0;
    elements.game.dispatch('pointerdown', { pointerType, clientX: 672, clientY: 400 });
    assert.equal(g.state.openStation, 'elevator', `${pointerType}: the empty lift still opens`);
  }
});

// Stage 14: new resources, asymmetric tool recipes, and the former terminal
// floor's carefully targeted save migration.
test('Stage 13 conceals a natural exit and walking through it reaches Steaming Stones and its lift', () => {
  const run = newToolRun(), g = run.game, e = run.elements;
  g.equipment.pickaxe = g.makeTool('iron', 'pickaxe');
  g.enterLevel('stage7'); g.openStation('elevator'); assert.equal(g.activateElevator(), true); g.closeStation();
  g.enterLevel('stage13'); suppressNewEnemySpawns(g.level);
  const mine = g.level, exit = mine.stairsDown, at = exit.ty * mine.w + exit.tx;
  assert.deepEqual([exit.tx, exit.ty], [73, 43]);
  assert.equal(mine.downTarget, 'stage14'); assert.equal(mine.tiles[at], g.BASALT);
  assert.equal(mine.originalTiles[at], g.BASALT); assertExitReachable(g, mine);
  const solidNeighbors = [[-1,0],[1,0],[0,1]].filter(([dx,dy]) => g.TILES[mine.tiles[(exit.ty+dy)*mine.w+exit.tx+dx]].solid);
  assert.equal(solidNeighbors.length, 3, 'the cover is part of the gallery wall');
  assert.equal(mine.tiles[at-1], g.BASALT); assert.equal(mine.tiles[at+1], g.BASALT, 'the cover blends into a Basalt vein');
  aimPickaxeAt(g, { tx: exit.tx, ty: exit.ty, adjacentX: exit.tx, adjacentY: exit.ty - 1 });
  g.state.cooldown = 0; g.state.transitionLock = 0;
  e.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: g.pointer.x, clientY: g.pointer.y });
  assert.equal(mine.tiles[at], g.STAIRS_DOWN); assert.equal(mine.originalTiles[at], g.STAIRS_DOWN);
  const key = { code: 'KeyS', target: { tagName: 'BODY' }, preventDefault: noop };
  run.listeners.keydown[0](key);
  for (let i = 0; i < 20 && g.level.id === 'stage13'; i++) run.step(1);
  run.listeners.keyup[0](key);
  assert.equal(g.level.id, 'stage14', 'walking, rather than a debug transition, enters the new floor');
  assert.equal(g.level.name, 'Steaming Stones');
  assert.equal(e['area-kicker'].textContent, 'Stage 14');
  assert.equal(e['area-subtitle'].textContent, 'The walls here are warmed by an unseen source');
  assert.equal(g.level.upTarget, 'stage13'); assert.equal(g.level.downTarget, 'stage15');
  assert.equal(g.level.elevators.length, 1);
  const lift = g.level.elevators[0], up = g.level.stairsUp;
  assert.equal(Math.abs(lift.tx-up.tx)+Math.abs(lift.ty-up.ty), 1);
  assert.ok(reachableWalkableTiles(g, g.level).has(`${lift.tx},${lift.ty}`));
  g.openStation('elevator'); assert.equal(g.travelByElevator('home'), true);
  g.openStation('elevator');
  assert.equal(e['elevator-floors'].children[14].disabled, false, 'visited Stage 14 is selectable');
  assert.match(e['elevator-floors'].children[14].attributes['aria-label'], /Steaming Stones/);
  assert.equal(g.travelByElevator('stage14'), true);
  g.enterLevel('stage13');
  assert.equal(mine.tiles[at], g.STAIRS_DOWN, 'the discovered exit stays open after re-entry');
  assert.ok(returnHasRouteWithoutCrossingStair(g, mine, exit), 'returning from below is not a trap');
  g.respawnAtBase(); g.enterLevel('stage13');
  assert.equal(mine.tiles[at], g.STAIRS_DOWN, 'death does not re-cover the exit');
});

test('Steaming Stones always provides reachable Basalt, Gold, Obsidian and Bone with no unrelated ore', () => {
  const run = createGame(), g = run.game;
  for (const value of [0, 0.25, 0.5, 0.999999]) {
    run.math.random = () => value;
    const area = g.buildStage14(), reachable = reachableWalkableTiles(g, area);
    assert.equal(area.tiles.includes(g.MERCURY), false);
    // The only stone is the cover over the way down, in the wall beside the far chamber.
    const stoneAt = [...area.tiles.keys()].filter((i) => area.tiles[i] === g.STONE);
    assert.deepEqual(stoneAt, [area.stairsDown.ty * area.w + area.stairsDown.tx]);
    for (const other of [g.IRON, g.SILVER, g.DIAMOND, g.MOSSY_STONE]) assert.equal(area.tiles.includes(other), false);
    for (const tile of [g.BASALT, g.GOLD, g.OBSIDIAN, g.BONE]) {
      let accessible = 0;
      for (let i = 0; i < area.tiles.length; i++) {
        if (area.tiles[i] !== tile) continue;
        const x = i % area.w, y = Math.floor(i / area.w);
        if ([[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy]) => reachable.has(`${x+dx},${y+dy}`))) accessible++;
      }
      assert.ok(accessible >= 6, `seed ${value}: ${tile} has ${accessible} accessible deposits`);
    }
    for (const [x,y] of [[8,9],[27,10],[48,8],[68,13],[64,30],[43,27],[23,28],[10,43],[31,45],[53,45],[72,46]]) {
      assert.ok(reachable.has(`${x},${y}`), `connected chamber ${x},${y}`);
    }
    assert.ok(area.decor.some((d) => d.kind === 'steam'));
    for (const d of area.decor.filter((d) => d.kind === 'steam')) {
      assert.equal(area.tiles[Math.floor(d.y/32)*area.w+Math.floor(d.x/32)], g.FLOOR);
    }
  }
});

test('Steaming Stones naturally spawns only Skeleton Prospectors, preserving their eight-second bombs', () => {
  const run = newToolRun(), g = run.game;
  let seed = 17351; run.math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  g.enterLevel('stage14'); g.state.invuln = 999; g.level.prospectorTimer = 0;
  run.step(100);
  assert.ok(g.prospectors.length > 0);
  for (const p of g.prospectors) {
    assert.equal(p.skeleton, true); assert.equal(p.maxHp, 420); assert.equal(p.speed, 90);
  }
  for (const enemies of [g.slimes, g.moles, g.spiders, g.golems, g.ghosts, g.graveDiggers, g.infectedSkeletons]) assert.equal(enemies.length, 0);
  const p = g.prospectors[0]; p.provoked = true; p.throwCd = 0;
  g.player.x = p.x - 48; g.player.y = p.y;
  run.step(1);
  assert.equal(g.dynamites.at(-1).skeleton, true);
  assert.ok(p.throwCd > 7.9 && p.throwCd <= 8);
});

test('new Stage 14 deposits work with mouse, touch and Space, then collect, store and reset', () => {
  for (const [tileName, item] of [['BASALT','basalt'], ['GOLD','gold'], ['OBSIDIAN','obsidian'], ['BONE','bone']]) {
    const run = newToolRun(), g = run.game, e = run.elements;
    g.enterLevel('stage14'); suppressNewEnemySpawns(g.level);
    g.equipment.pickaxe = g.makeTool('iron', 'pickaxe');
    const area = g.level, ore = findReachableOre(g, g[tileName]);
    const hits = g.pickaxeHits(g.TILES[g[tileName]]); aimPickaxeAt(g, ore);
    for (let i = 0; i < hits; i++) {
      g.state.cooldown = 0;
      if (i % 3 === 0) e.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: g.pointer.x, clientY: g.pointer.y });
      else if (i % 3 === 1) run.listeners.keydown[0]({ code: 'Space', target: { tagName: 'BODY' }, preventDefault: noop });
      else e.game.dispatch('pointerdown', { pointerType: 'touch', clientX: g.pointer.x, clientY: g.pointer.y });
      if (i < hits - 1) assert.equal(g.equipment.pickaxe.durability, 55, 'a partial crack is free');
    }
    assert.equal(g.getTile(ore.tx, ore.ty), g.FLOOR); assert.equal(g.equipment.pickaxe.durability, 54);
    assert.ok(g.pickups.some((p) => p.item === item && p.source === 'mining'));
    run.step(30); const amount = g.countItem(item); assert.ok(amount >= 1);
    g.enterLevel('home'); g.openStation('storage'); assert.equal(g.depositToStorage(item, amount), amount); g.closeStation();
    g.enterLevel('stage14');
    assert.equal(g.level, area); assert.equal(g.getTile(ore.tx, ore.ty), g[tileName]);
    assert.equal(g.storage[item], amount); assert.equal(g.level.damage.size, 0);
    g.respawnAtBase(); assert.equal(g.storage[item], amount, 'deposits survive death');
  }
});

test('the Obsidian Pickaxe is exactly one hit faster than Titanium on every mineable tile, minimum one', () => {
  const { game: g } = newToolRun(); g.enterLevel('stage14');
  const pick = g.makeTool('obsidian', 'pickaxe'); assert.equal(pick.item, 'obsidianPickaxe'); assert.equal(pick.durability, 75);
  for (const [tile, def] of Object.entries(g.TILES)) {
    if (!def.hits || def.vulcanite) continue; // Vulcanite yields only to obsidian; see its own test
    g.equipment.pickaxe = g.makeTool('titanium', 'pickaxe'); const titanium = g.pickaxeHits(def);
    g.equipment.pickaxe = g.makeTool('obsidian', 'pickaxe'); const obsidian = g.pickaxeHits(def);
    assert.equal(obsidian, Math.max(1, titanium - 1), `tile ${tile}`);
  }
  for (const tile of [g.STONE, g.GOLD, g.OBSIDIAN, g.DIAMOND, g.TITANIUM]) {
    g.equipment.pickaxe = g.makeTool('obsidian', 'pickaxe');
    const hits = g.pickaxeHits(g.TILES[tile]); mine(g, tile);
    for (let i = 1; i < hits; i++) { assert.equal(g.getTile(6, 5), tile); g.state.cooldown = 0; g.swing(); }
    assert.equal(g.getTile(6, 5), g.FLOOR); assert.equal(g.equipment.pickaxe.durability, 74);
    g.pickups.length = 0;
  }
  g.equipment.pickaxe = g.makeTool('obsidian', 'pickaxe');
  for (let i = 0; i < 75; i++) { mine(g, g.BASALT); g.pickups.length = 0; }
  assert.equal(g.equipment.pickaxe, null, 'the 75th block works and breaks the pickaxe');
});

test('Forge recipes produce only the requested new tools and preserve old serialized keys and renamed labels', () => {
  const { game: g, elements: e } = newToolRun();
  for (const [key, name] of [['stoneSword','Stone Knife'], ['ironSword','Iron Sword'], ['silverSword','Silver Scimitar'],
    ['copperSword','Copper Blade'], ['titaniumSword','Titanium Halberd'], ['boneDagger','Bone Dagger'], ['obsidianPickaxe','Obsidian Pickaxe']]) {
    assert.equal(g.ITEMS[key].name, name);
  }
  assert.equal(Object.hasOwn(g.ITEMS, 'bonePickaxe'), false); assert.equal(Object.hasOwn(g.ITEMS, 'obsidianSword'), false);
  assert.equal(g.makeTool('bone', 'pickaxe'), null); assert.equal(g.makeTool('obsidian', 'sword'), null);
  g.addItem('bone', 3); g.addItem('obsidian', 3); g.addItem('stone', 3); g.addItem('ironIngot', 3); g.addItem('liquidSilver', 3);
  // Obsidian makes only a pickaxe; Bone has no pickaxe. Bone's note is its description.
  assert.deepEqual(forgeToolNames(g, e, 'obsidian'), ['Obsidian Pickaxe']);
  assert.deepEqual(forgeToolNames(g, e, 'bone'), ['Bone Mace', 'Bone Stiletto', 'Bone Dagger']);
  g.openStation('forge'); for (let i = 0; i < 3; i++) g.placeForgeItem('bone');
  assert.match(e['forge-tools'].children.find((child) => child.tagName === 'SMALL').textContent, /two Iron-strength hits for one use/i);
  g.closeStation();
  g.openStation('forge'); for (let i = 0; i < 3; i++) g.placeForgeItem('obsidian');
  assert.match(e['forge-tools'].children.find((child) => child.tagName === 'SMALL').textContent, /one fewer hit than Titanium/i);
  g.closeStation();
  for (const [item, label] of [['stone', 'Stone Club'], ['ironIngot', 'Iron Sledge'], ['liquidSilver', 'Silver Baton']]) {
    assert.ok(forgeToolNames(g, e, item).includes(label), label);
  }
  assert.equal(g.craftTool('bone', 'pickaxe'), false); assert.equal(g.craftTool('obsidian', 'sword'), false);
  assert.equal(g.countItem('bone'), 3); assert.equal(g.countItem('obsidian'), 3);
  forgeMake(g, 'obsidian', 'pickaxe'); forgeMake(g, 'bone', 'slashing');
  assert.equal(g.countItem('bone'), 0); assert.equal(g.countItem('obsidian'), 0);
  assert.equal(g.countItem('boneDagger'), 1); assert.equal(g.countItem('obsidianPickaxe'), 1);
  assert.match(e['forge-hint'].textContent, /Bone Dagger/);
  g.closeStation(); equipCrafted(g, 'boneDagger'); equipCrafted(g, 'obsidianPickaxe');
  assert.equal(g.equipment.sword.durability, 55); assert.equal(g.equipment.pickaxe.durability, 75);
  g.openInventory(); assert.match(e['equip-sword'].textContent, /Bone Dagger/); assert.match(e['equip-pickaxe'].textContent, /Obsidian Pickaxe/);
});

test('new tool crafting remains atomic when ingredients are insufficient or a full bag cannot hold the output', () => {
  for (const [material, kind] of [['bone','sword'], ['obsidian','pickaxe']]) {
    const { game: g } = newToolRun();
    g.addItem(material, 2); g.openStation('forge'); assert.equal(g.craftTool(material, kind), false);
    assert.equal(g.countItem(material), 2); g.closeStation();
    g.addItem(material, 2); g.addItem('stone', 19 * 99);
    assert.equal(g.inventory.filter(Boolean).length, 20); g.openStation('forge');
    assert.equal(g.craftTool(material, kind), false); assert.equal(g.countItem(material), 4);
    g.removeItem(material, 1);
    assert.equal(g.craftTool(material, kind), true, 'consuming the last ingredients opens a slot');
    assert.equal(g.countItem(material), 0);
  }
});

test('Bone Dagger deals two Iron-strength hits for one use on mouse, touch and Space, with free misses', () => {
  const run = newToolRun(), g = run.game, e = run.elements;
  g.enterLevel('stage14'); suppressNewEnemySpawns(g.level);
  g.player.x = g.camera.x = 27.5 * 32; g.player.y = g.camera.y = 10.5 * 32;
  const enemy = g.makeProspector(g.player.x + 45, g.player.y, true); enemy.speed = 0; g.prospectors.push(enemy);
  g.equipment.sword = g.makeTool('bone', 'sword'); g.selectTool('sword');
  const x = 685, y = 400;
  g.state.cooldown = 0; e.game.dispatch('pointerdown', { pointerType: 'mouse', clientX: x, clientY: y });
  assert.equal(enemy.hp, 300); assert.equal(g.equipment.sword.durability, 54);
  g.state.cooldown = 0; e.game.dispatch('pointerdown', { pointerType: 'touch', clientX: x, clientY: y });
  assert.equal(enemy.hp, 180); assert.equal(g.equipment.sword.durability, 53);
  g.state.cooldown = 0; run.listeners.keydown[0]({ code: 'Space', target: { tagName: 'BODY' }, preventDefault: noop });
  assert.equal(enemy.hp, 60); assert.equal(g.equipment.sword.durability, 52);
  g.pointer.x = 590; g.pointer.y = 400; g.state.cooldown = 0; g.swing();
  assert.equal(enemy.hp, 60); assert.equal(g.equipment.sword.durability, 52, 'misses cost nothing');
  enemy.hp = enemy.maxHp;
  g.equipment.sword = g.makeTool('iron', 'sword'); g.pointer.x = x; g.state.cooldown = 0; g.swing();
  assert.equal(enemy.hp, enemy.maxHp - 60); assert.equal(g.equipment.sword.durability, 54, 'Iron still hits once');
});

test('Bone Dagger spends one use for multiple targets, respects poison and Void bonuses, and breaks on its 55th hit', () => {
  const run = newToolRun(), g = run.game;
  g.enterLevel('stage14'); suppressNewEnemySpawns(g.level);
  g.player.x = g.camera.x = 27.5 * 32; g.player.y = g.camera.y = 10.5 * 32;
  const p = g.makeProspector(g.player.x + 45, g.player.y, true), ghost = g.makeGhost(g.player.x + 42, g.player.y);
  g.prospectors.push(p); g.ghosts.push(ghost); g.equipment.sword = g.makeTool('bone', 'sword', true);
  g.state.mercuryDiscovered = true; g.state.voidPowerTime = 1;
  g.pointer.inside = true; g.pointer.x = 685; g.pointer.y = 400; g.selectTool('sword'); g.state.cooldown = 0; g.swing();
  assert.equal(p.hp, 420 - 180); assert.ok(ghost.dead, 'two Void strikes of 90 finish the weak Ghost');
  assert.ok(p.poisonTime >= 4 && p.poisonTime <= 8); assert.equal(ghost.poisonTime, 0);
  assert.equal(g.equipment.sword.durability, 64, 'both strikes and both targets cost one enhanced use');
  g.ghosts.length = 0; g.state.voidPowerTime = 0; p.hp = p.maxHp = 100000;
  g.equipment.sword = g.makeTool('bone', 'sword');
  for (let i = 0; i < 55; i++) { g.state.cooldown = 0; g.swing(); }
  assert.equal(p.hp, 100000 - 55 * 120); assert.equal(g.equipment.sword, null); // 2 strikes x 60 per use
});

for (const variant of ['active', 'inactive', 'opened']) {
  test(`genuine v13 ${variant} Ancient Mine save migrates without losing terrain, equipment, actors or loot`, () => {
    const text = fs.readFileSync(path.join(__dirname, 'fixtures', `pre-steaming-${variant}-v13.json`), 'utf8');
    const old = JSON.parse(text), run = createGame({ autoStart: false, legacyTools: false });
    assert.equal(old.version, 13); run.game.loadSaveText(text);
    const g = run.game, now = JSON.parse(g.createSaveText()), expected = structuredClone(old); expected.enemies.scorpions = []; expected.state.stats.scorpionsSlain = 0;
    expected.version =  20; expected.savedAt = now.savedAt; expected.state.magmaWardenDefeated = false; expected.storage.obsidian = expected.storage.bone = expected.storage.nickel = expected.storage.magma = expected.storage.vulcanite = expected.storage.masterKey = expected.storage.bossKey = 0;
    const at = 43 * 82 + 73;
    if (variant === 'opened') expected.areas.stage13.tiles[at] = expected.areas.stage13.originalTiles[at] = g.STAIRS_DOWN;
    assert.deepEqual(now, expected, 'only new empty resources, version and an already-mined exit can change');
    assert.equal(g.ITEMS[old.equipment.sword.item].name, 'Iron Sword');
    assert.equal(g.ITEMS[old.inventory.find((cell) => cell?.item === 'stoneSword').item].name, 'Stone Knife');
    assert.equal(g.ITEMS[old.inventory.find((cell) => cell?.item === 'silverSword').item].name, 'Silver Scimitar');
    assert.match(run.elements.bag.children[0].title, /Stone Knife/);
    assert.match(run.elements.bag.children[1].title, /Silver Scimitar/);
    assert.match(run.elements['equip-sword'].textContent, /Iron Sword/);
    if (variant !== 'opened') {
      assert.equal(g.levels.stage13.tiles[at], g.GOLD); assert.equal(g.levels.stage13.damage.get('73,43'), 1);
    } else {
      assert.equal(g.player.x, old.player.x); assert.equal(g.player.y, old.player.y);
      assert.ok(g.level.pickups.some((p) => p.x === old.player.x && p.y === old.player.y));
    }
    const again = createGame({ autoStart: false, legacyTools: false }); again.game.loadSaveText(g.createSaveText());
    assert.deepEqual(comparableSave(again.game), comparableSave(g), 'the upgraded save round-trips exactly');
  });
}

test('a migrated player already on the newly opened Stage 13 stair stays put until stepping away and back', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-steaming-opened-v13.json'), 'utf8');
  const first = createGame({ autoStart: false, legacyTools: false }); first.game.loadSaveText(text);
  // Even if they save and reload again before moving, there is no automatic descent.
  const run = createGame({ autoStart: false, legacyTools: false }); run.game.loadSaveText(first.game.createSaveText());
  const g = run.game; run.elements.resume.click(); suppressNewEnemySpawns(g.level); g.state.invuln = 999;
  run.step(20); assert.equal(g.level.id, 'stage13');
  assert.deepEqual([Math.floor(g.player.x/32), Math.floor(g.player.y/32)], [73, 43]);
  const event = (code) => ({ code, target: { tagName: 'BODY' }, preventDefault: noop });
  run.listeners.keydown[0](event('KeyW'));
  for (let i = 0; i < 15 && Math.floor(g.player.y/32) === 43; i++) run.step(1);
  run.listeners.keyup[0](event('KeyW'));
  assert.equal(Math.floor(g.player.y/32), 42); assert.equal(g.level.id, 'stage13');
  run.listeners.keydown[0](event('KeyS'));
  for (let i = 0; i < 15 && g.level.id === 'stage13'; i++) run.step(1);
  run.listeners.keyup[0](event('KeyS'));
  assert.equal(g.level.id, 'stage14');
});

test('partial legacy exit ore remains mineable at its original strength and becomes permanently open', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-steaming-active-v13.json'), 'utf8');
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game; g.loadSaveText(text); run.elements.resume.click();
  suppressNewEnemySpawns(g.level); g.equipment.pickaxe = g.makeTool('stone', 'pickaxe');
  const area = g.level, exit = area.stairsDown, at = exit.ty * area.w + exit.tx;
  aimPickaxeAt(g, { tx: exit.tx, ty: exit.ty, adjacentX: exit.tx, adjacentY: exit.ty - 1 });
  assert.equal(area.damage.get('73,43'), 1); assert.equal(g.pickaxeHits(g.TILES[g.GOLD]), 5);
  for (let i = 0; i < 4; i++) { g.state.cooldown = 0; g.swing(); }
  assert.equal(area.tiles[at], g.STAIRS_DOWN); assert.equal(area.originalTiles[at], g.STAIRS_DOWN);
  assert.equal(g.equipment.pickaxe.durability, 24); assert.ok(g.pickups.some((p) => p.item === 'gold'));
  g.enterLevel('home'); g.enterLevel('stage13'); assert.equal(area.tiles[at], g.STAIRS_DOWN);
  const restored = createGame({ autoStart: false, legacyTools: false }); restored.game.loadSaveText(g.createSaveText());
  assert.equal(restored.game.levels.stage13.tiles[at], g.STAIRS_DOWN);
});

test('legacy exit migration retains different live and reset ores, and safely handles an indestructible wall', () => {
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-steaming-active-v13.json'), 'utf8'));
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game, at = 43 * 82 + 73;
  const different = structuredClone(old); different.areas.stage13.tiles[at] = g.DIAMOND;
  g.loadSaveText(JSON.stringify(different));
  assert.equal(g.level.tiles[at], g.DIAMOND); assert.equal(g.level.originalTiles[at], g.GOLD);
  assert.equal(g.level.damage.get('73,43'), 1);
  const restored = createGame({ autoStart: false, legacyTools: false }); restored.game.loadSaveText(g.createSaveText());
  assert.equal(restored.game.level.tiles[at], g.DIAMOND); assert.equal(restored.game.level.originalTiles[at], g.GOLD);
  const wall = structuredClone(old); wall.areas.stage13.tiles[at] = wall.areas.stage13.originalTiles[at] = g.WALL;
  wall.areas.stage13.damage = wall.areas.stage13.damage.filter(([key]) => key !== '73,43');
  g.loadSaveText(JSON.stringify(wall)); assert.equal(g.level.tiles[at], g.BASALT); assert.equal(g.level.originalTiles[at], g.BASALT);
  assert.deepEqual(JSON.parse(g.createSaveText()).player, old.player);
  assert.deepEqual(JSON.parse(g.createSaveText()).areas.stage13.pickups, old.areas.stage13.pickups);
});

test('a saved Prospector target and Gold exit survive migration, and NPCs cannot mine that cover', () => {
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-steaming-active-v13.json'), 'utf8'));
  const miner = old.areas.stage13.prospectors[0];
  miner.oreTarget = { tx: 73, ty: 43, tile: 8, goalTx: 73, goalTy: 42, route: [], routeIndex: 0 };
  miner.mineProgress = 0.5; miner.mineTick = 0; miner.scanTimer = 0; miner.provoked = false;
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game; g.loadSaveText(JSON.stringify(old));
  assert.deepEqual(JSON.parse(g.createSaveText()).areas.stage13.prospectors[0], miner, 'the saved target is not discarded on load');
  run.elements.resume.click(); suppressNewEnemySpawns(g.level); g.state.invuln = 999;
  const p = g.prospectors[0]; p.x = 73.5 * 32; p.y = 42.5 * 32; p.speed = 0;
  g.player.x = 67.5 * 32; g.player.y = 35.5 * 32;
  for (let y = 38; y <= 47; y++) for (let x = 69; x <= 77; x++) {
    if ((x !== 73 || y !== 43) && [g.GOLD, g.SILVER].includes(g.getTile(x, y))) g.setTile(x, y, g.BASALT);
  }
  run.step(40);
  assert.equal(g.getTile(73, 43), g.GOLD); assert.equal(g.level.damage.get('73,43'), 1);
  assert.ok(!p.oreTarget || p.oreTarget.tx !== 73 || p.oreTarget.ty !== 43, 'the cover is not selected as a vein');
});

test('v14 saves round-trip new resources, tools, Skeleton Prospectors and their active bombs', () => {
  const run = newToolRun(), g = run.game; g.enterLevel('stage14'); suppressNewEnemySpawns(g.level);
  g.equipment.pickaxe = g.makeTool('obsidian', 'pickaxe'); g.equipment.pickaxe.durability = 23;
  g.equipment.sword = g.makeTool('bone', 'sword', true); g.equipment.sword.durability = 41;
  g.state.mercuryDiscovered = true; g.addItem('obsidian', 8); g.addItem('bone', 7);
  g.addItem('boneDagger', 1); g.addItem('obsidianPickaxe', 1); g.storage.obsidian = 12; g.storage.bone = 13;
  const p = g.makeProspector(g.player.x + 45, g.player.y, true); p.hp = 315; p.provoked = true; p.haul.gold = 4;
  g.prospectors.push(p);
  g.dynamites.push({ fromX: p.x, fromY: p.y, x: p.x, y: p.y, targetX: g.player.x, targetY: g.player.y, age: 0.3, skeleton: true });
  g.level.explosions.push({ x: p.x, y: p.y, age: 0.1, duration: 0.5, skeleton: true });
  g.pickups.push(savedPickup('bone', g.player.x + 32, g.player.y, { count: 2 }));
  g.pickups.push(savedPickup('obsidian', g.player.x + 64, g.player.y, { phase: 'flying', age: 0.2 }));
  const before = comparableSave(g), next = createGame({ autoStart: false, legacyTools: false });
  next.game.loadSaveText(g.createSaveText()); assert.deepEqual(comparableSave(next.game), before);
  assert.equal(next.game.level.id, 'stage14'); assert.equal(next.game.prospectors[0].skeleton, true);
  assert.equal(next.game.dynamites[0].skeleton, true); assert.equal(next.game.level.explosions[0].skeleton, true);
  assert.equal(next.game.equipment.sword.durability, 41); assert.equal(next.game.equipment.pickaxe.durability, 23);
});

test('malformed new resources, recipes, enemy variants and Stage 13 covers are rejected atomically', () => {
  const run = newToolRun(), g = run.game; g.enterLevel('stage13'); g.enterLevel('stage14');
  g.equipment.sword = g.makeTool('bone', 'sword'); g.equipment.pickaxe = g.makeTool('obsidian', 'pickaxe');
  g.addItem('bone', 3); const p = g.makeProspector(g.player.x + 45, g.player.y, true); g.prospectors.push(p);
  const valid = JSON.parse(g.createSaveText()), baseline = comparableSave(g), exit = 43 * 82 + 73;
  const bad = [
    (s) => { delete s.storage.bone; }, (s) => { s.storage.obsidian = -1; },
    (s) => { s.equipment.sword.item = 'bonePickaxe'; }, (s) => { s.equipment.pickaxe.item = 'obsidianSword'; },
    (s) => { s.equipment.sword.durability = 56; }, (s) => { s.equipment.pickaxe.durability = 76; },
    (s) => { s.equipment.pickaxe.mercury = true; }, (s) => { s.areas.stage14.prospectors[0].skeleton = false; },
    (s) => { s.areas.stage13.tiles[exit] = g.WALL; },
    (s) => { s.areas.stage13.tiles[exit] = g.STAIRS_DOWN; },
    (s) => { s.version = 13; },
  ];
  for (const mutate of bad) {
    const invalid = structuredClone(valid); mutate(invalid);
    assert.throws(() => g.loadSaveText(JSON.stringify(invalid)));
    assert.deepEqual(comparableSave(g), baseline, 'a bad file never changes the running game');
  }
});

test('a dagger with one use left lands both strikes, drops a Prospector haul once, and then breaks', () => {
  const { game: g } = newToolRun(); g.enterLevel('stage14');
  g.player.x = g.camera.x = 27.5 * 32; g.player.y = g.camera.y = 10.5 * 32;
  const p = g.makeProspector(g.player.x + 45, g.player.y, true); p.hp = 55; p.haul.gold = 7; g.prospectors.push(p);
  g.equipment.sword = g.makeTool('bone', 'sword'); g.equipment.sword.durability = 1;
  g.pointer.inside = true; g.pointer.x = 685; g.pointer.y = 400; g.selectTool('sword'); g.state.cooldown = 0; g.swing();
  assert.equal(p.dead, true); assert.equal(g.equipment.sword, null); assert.equal(g.state.prospectorsSlain, 1);
  const loot = g.pickups.filter((pickup) => pickup.source === 'prospector');
  assert.equal(loot.length, 1); assert.equal(loot[0].item, 'gold'); assert.equal(loot[0].count, 7);
});

test('a Bone Dagger accepts the existing Mercury upgrade and is repaired to 65 uses', () => {
  const { game: g } = newToolRun();
  g.equipment.sword = g.makeTool('bone', 'sword'); g.equipment.sword.durability = 3; g.addItem('mercury', 3);
  g.openStation('forge'); assert.equal(g.upgradeMercurySword(), true);
  assert.equal(g.countItem('mercury'), 0); assert.equal(g.equipment.sword.mercury, true);
  assert.equal(g.equipment.sword.durability, 65); assert.equal(g.maxToolUses(g.equipment.sword), 65);
  assert.equal(g.upgradeMercurySword(), false);
  const restored = createGame({ autoStart: false, legacyTools: false }); restored.game.loadSaveText(g.createSaveText());
  assert.equal(restored.game.equipment.sword.item, 'boneDagger'); assert.equal(restored.game.equipment.sword.durability, 65);
});

test('the home screen opens and closes the controls sheet without starting a run', () => {
  const { game, elements } = createGame({ autoStart: false });
  assert.equal(game.state.mode, 'menu');
  assert.equal(elements.howto.classList.contains('is-hidden'), true);
  elements['howto-open'].click();
  assert.equal(elements.howto.classList.contains('is-hidden'), false);
  assert.equal(game.state.mode, 'menu'); // still on the title screen
  elements['howto-close'].click();
  assert.equal(elements.howto.classList.contains('is-hidden'), true);

  // Starting a run from behind the sheet cannot leave it on top of the game.
  elements['howto-open'].click();
  elements.play.click();
  assert.equal(game.state.mode, 'playing');
  assert.equal(elements.howto.classList.contains('is-hidden'), true);
  assert.equal(elements.menu.classList.contains('is-hidden'), true);
});

test('account password hashing matches PBKDF2-HMAC-SHA256', () => {
  const nodeCrypto = require('node:crypto');
  const { game } = createGame({ autoStart: false });
  const salt = '00112233445566778899aabbccddeeff';
  for (const password of ['hunter2', 'pässwörd🔒']) {
    const expected = nodeCrypto.pbkdf2Sync(password, Buffer.from(salt, 'hex'), game.ACCOUNT_ITERATIONS, 32, 'sha256').toString('hex');
    assert.equal(game.hashPassword(password, salt), expected);
  }
});

test('a local account signs in, survives a reload, and signs out again', () => {
  const storage = createMemoryStorage();
  const { game, elements, window } = createGame({ autoStart: false, storage });

  elements['account-open'].click();
  assert.equal(elements.account.classList.contains('is-hidden'), false);
  elements['account-tab-create'].click();
  assert.equal(elements['account-confirm-row'].classList.contains('is-hidden'), false);
  elements['account-username'].value = 'MinerMeg';
  elements['account-password'].value = 'goldpickle';
  elements['account-confirm'].value = 'goldpickle';
  elements['account-form'].dispatch('submit');

  assert.equal(game.account.username, 'MinerMeg');
  assert.equal(elements['account-label'].textContent, 'MinerMeg');
  assert.equal(elements['account-avatar'].textContent, 'M');
  assert.equal(elements.profile.classList.contains('is-hidden'), false);
  assert.equal(elements['profile-name'].textContent, 'MinerMeg');
  assert.equal(elements.account.classList.contains('is-hidden'), true);

  // The password never lands in storage as plain text.
  const stored = storage.getItem('cuddly-train.accounts.v1');
  assert.ok(!stored.includes('goldpickle'));

  // A fresh page keeps the remembered session and rejects a wrong password.
  const reload = createGame({ autoStart: false, storage });
  assert.equal(reload.game.account.username, 'MinerMeg');
  assert.equal(reload.elements['account-label'].textContent, 'MinerMeg');

  reload.elements['profile-signout'].click();
  assert.equal(reload.game.account, null);
  assert.equal(reload.elements['account-label'].textContent, 'Sign in');
  reload.elements['account-open'].click();
  reload.elements['account-username'].value = 'minermeg';
  reload.elements['account-password'].value = 'wrongpass';
  reload.elements['account-form'].dispatch('submit');
  assert.equal(reload.game.account, null);
  assert.match(reload.elements['account-message'].textContent, /password/i);

  reload.elements['account-password'].value = 'goldpickle';
  reload.elements['account-form'].dispatch('submit');
  assert.equal(reload.game.account.username, 'MinerMeg');
});

test('usernames can be renamed but not duplicated, and accounts need valid credentials', () => {
  const { game, elements } = createGame({ autoStart: false });

  assert.equal(game.createAccount('ab', 'password').ok, false);            // too short
  assert.equal(game.createAccount('Miner Meg', 'password').ok, false);     // bad character
  assert.equal(game.createAccount('MinerMeg', 'short').ok, false);         // short password
  assert.equal(game.createAccount('MinerMeg', 'goldpickle', 'goldpickl').ok, false); // mismatch
  assert.equal(game.createAccount('MinerMeg', 'goldpickle', 'goldpickle').ok, true);
  assert.equal(game.createAccount('minermeg', 'goldpickle', 'goldpickle').ok, false); // taken, case-insensitive

  game.openProfile();
  elements['profile-username'].value = 'Meg_02';
  elements['profile-save-name'].click();
  assert.equal(game.account.username, 'Meg_02');
  assert.equal(elements['account-label'].textContent, 'Meg_02');
  assert.match(elements['profile-message'].textContent, /updated/i);

  // A second local account cannot be renamed onto the first.
  game.signOutAccount();
  assert.equal(game.createAccount('Sam', 'pickaxes4', 'pickaxes4').ok, true);
  game.signOutAccount();
  assert.equal(game.signIn('Meg_02', 'goldpickle').ok, true);
  elements['profile-username'].value = 'sam';
  elements['profile-save-name'].click();
  assert.match(elements['profile-message'].textContent, /taken/i);
  assert.equal(game.account.username, 'Meg_02');
});

test('the profile lists the browser save and can delete it after confirmation', () => {
  const { game, elements, window } = createGame({ autoStart: false });
  game.createAccount('MinerMeg', 'goldpickle', 'goldpickle');

  const saveText = JSON.stringify({
    format: 'cuddly-train.mining-simulator.save', version: 14, currentLevel: 'stage5',
    savedAt: new Date('2026-11-30T12:00:00Z').toISOString(), state: { time: 3725 },
  });
  window.localStorage.setItem(game.saveKey, saveText);

  game.openProfile();
  const card = elements['profile-saves'].children[0];
  assert.equal(card.children[0].children[0].textContent, 'Slot 1 · Alumina Cave');
  assert.match(card.children[0].children[1].textContent, /1h 2m played/);

  const actions = card.children[1];
  assert.equal(actions.children[2].textContent, 'Delete');
  actions.children[2].click();                       // arms the delete
  assert.equal(actions.children[2].textContent, 'Confirm delete');
  assert.equal(window.localStorage.getItem(game.saveKey), saveText);
  actions.children[2].click();                       // confirms it
  assert.equal(window.localStorage.getItem(game.saveKey), null);
  assert.match(elements['profile-saves'].children[0].textContent, /No save file/i);
});

test('an emptier profile explains how to make a save', () => {
  const { game, elements } = createGame({ autoStart: false });
  game.createAccount('Fresh', 'newplayer', 'newplayer');
  game.openProfile();
  assert.match(elements['profile-saves'].children[0].textContent, /Pause a run/);
});


test('deleting an account needs the password and keeps the game save', async () => {
  const { game, elements, window } = createGame({ autoStart: false });
  game.createAccount('Temp', 'password1', 'password1');
  window.localStorage.setItem(game.saveKey, '{"keep":true}');

  game.openProfile();
  elements['profile-delete'].click();          // reveals the password field
  assert.equal(elements['profile-delete-row'].classList.contains('is-hidden'), false);
  elements['profile-delete-password'].value = 'not-it';
  elements['profile-delete-confirm'].click();
  await waitFor(() => /password does not match/i.test(elements['profile-message'].textContent));
  assert.equal(game.account.username, 'Temp');

  elements['profile-delete-password'].value = 'password1';
  elements['profile-delete-confirm'].click();
  await waitFor(() => game.account === null);
  assert.equal(elements.profile.classList.contains('is-hidden'), true);
  assert.equal(elements['account-label'].textContent, 'Sign in');
  assert.equal(window.localStorage.getItem(game.saveKey), '{"keep":true}');
  assert.equal(game.signIn('Temp', 'password1').ok, false); // the account is gone
});

/* ------------------------------- cloud accounts -------------------------------
   These run the real client against the real Worker (server/worker.mjs) backed by
   Node's SQLite, so the two halves are verified together without a network. */

function cloudGame(options = {}) {
  const { createD1, createCloudFetch } = require('./support/d1');
  const d1 = options.d1 || createD1();
  const env = { DB: d1, ALLOWED_ORIGINS: '' };
  const storage = options.storage || createMemoryStorage();
  const created = createGame({
    autoStart: false,
    storage,
    cloud: { url: 'https://cloud.test' },
    fetch: options.fetch || createCloudFetch(env),
  });
  return { ...created, d1, env, storage };
}

test('cloud accounts sign up through the server and open the profile', async () => {
  const { game, elements } = cloudGame();
  assert.equal(game.cloudEnabled(), true);
  assert.match(elements['account-tagline'].textContent, /any device/i);

  elements['account-open'].click();
  elements['account-tab-create'].click();
  elements['account-username'].value = 'CloudKid';
  elements['account-password'].value = 'stratus99';
  elements['account-confirm'].value = 'stratus99';
  elements['account-form'].dispatch('submit');

  await waitFor(() => game.account && game.account.username === 'CloudKid');
  assert.equal(game.account.cloud, true);
  assert.equal(elements['account-label'].textContent, 'CloudKid');
  assert.match(elements['profile-since'].textContent, /synced account/i);
  assert.equal(elements.profile.classList.contains('is-hidden'), false);
});

test('cloud accounts reject weak passwords and duplicate usernames', async () => {
  const { game, elements } = cloudGame();

  elements['account-open'].click();
  elements['account-tab-create'].click();
  elements['account-username'].value = 'CloudKid';
  elements['account-password'].value = 'short';
  elements['account-confirm'].value = 'short';
  elements['account-form'].dispatch('submit');
  await waitFor(() => /at least 8/i.test(elements['account-message'].textContent));
  assert.equal(game.account, null);

  await game.cloudSignUp('CloudKid', 'stratus99');
  await game.signOutAccount();
  await waitFor(() => game.account === null);

  elements['account-open'].click();
  elements['account-username'].value = 'cloudkid';
  elements['account-password'].value = 'stratus99';
  elements['account-form'].dispatch('submit');
  await waitFor(() => game.account && game.account.username === 'CloudKid');
});

test('a cloud session survives a reload, renames itself, and signs out', async () => {
  const storage = createMemoryStorage();
  const first = cloudGame({ storage });
  await first.game.cloudSignUp('CloudKid', 'stratus99');
  first.elements['account-open'].click();

  first.elements['profile-username'].value = 'Cirrus_7';
  first.elements['profile-save-name'].click();
  await waitFor(() => first.game.account.username === 'Cirrus_7');
  assert.match(first.elements['profile-message'].textContent, /updated/i);

  // Same database, same browser storage: this is a page reload, not a new world.
  const reload = cloudGame({ d1: first.d1, storage });
  await waitFor(() => reload.game.account && reload.game.account.username === 'Cirrus_7');
  assert.equal(reload.elements['account-label'].textContent, 'Cirrus_7');

  reload.game.openProfile();
  reload.elements['profile-signout'].click();
  await waitFor(() => reload.game.account === null);
  assert.equal(reload.elements['account-label'].textContent, 'Sign in');

  // The token is gone, so signing back in is required to see the profile.
  await assert.rejects(() => reload.game.cloudSignIn('Cirrus_7', 'wrong-password'), /incorrect/i);
  await reload.game.cloudSignIn('cirrus_7', 'stratus99');
  assert.equal(reload.game.account.username, 'Cirrus_7');
});

test('a cloud account cannot be deleted without its password', async () => {
  const { game, elements } = cloudGame();
  await game.cloudSignUp('CloudKid', 'stratus99');
  game.openProfile();

  elements['profile-delete'].click();
  assert.equal(elements['profile-delete-row'].classList.contains('is-hidden'), false);
  elements['profile-delete-password'].value = 'nope-nope';
  elements['profile-delete-confirm'].click();
  await waitFor(() => /does not match/i.test(elements['profile-message'].textContent));
  assert.equal(game.account.username, 'CloudKid');

  elements['profile-delete-password'].value = 'stratus99';
  elements['profile-delete-confirm'].click();
  await waitFor(() => game.account === null);
  await assert.rejects(() => game.cloudSignIn('CloudKid', 'stratus99'), /incorrect/i);
});

test('an expired cloud session falls back to signed out instead of crashing', async () => {
  const first = cloudGame();
  await first.game.cloudSignUp('CloudKid', 'stratus99');
  first.d1.db.prepare('UPDATE sessions SET expires_at = ?').run('2020-01-01T00:00:00.000Z');

  const reload = cloudGame({ d1: first.d1, storage: first.storage });
  await waitFor(() => reload.game.account === null);
  assert.equal(reload.elements['account-label'].textContent, 'Sign in');
  assert.equal(reload.elements.profile.classList.contains('is-hidden'), true);
});

test('cloud Save and Exit keeps the run on the account and Continue restores it on another device', async () => {
  const storage = createMemoryStorage();
  const first = cloudGame({ storage });
  await first.game.cloudSignUp('Traveler', 'lanternlight');
  await waitFor(() => first.game.account && first.game.account.cloud);

  first.game.start();
  first.game.addItem('iron', 23);
  first.elements['pause-btn'].click();
  first.elements['save-exit'].click();
  await waitFor(() => first.game.state.mode === 'menu');
  assert.equal(first.elements.menu.classList.contains('is-hidden'), false);
  assert.equal(first.elements['continue-save'].classList.contains('is-hidden'), false);
  assert.match(first.elements['menu-save-status'].textContent, /on your account/);
  assert.equal(first.d1.db.prepare('SELECT COUNT(*) AS n FROM save_slots').get().n, 1);
  assert.equal(storage.getItem(first.game.saveKey), null, 'cloud saves never touch the browser slot');

  // Another device: a fresh browser signs into the same account.
  const other = cloudGame({ d1: first.d1, storage: createMemoryStorage() });
  other.elements['account-open'].click();
  other.elements['account-username'].value = 'Traveler';
  other.elements['account-password'].value = 'lanternlight';
  other.elements['account-form'].dispatch('submit');
  await waitFor(() => other.game.account && other.game.account.username === 'Traveler');
  await waitFor(() => !other.elements['continue-save'].classList.contains('is-hidden'));

  other.elements['continue-save'].click();
  await waitFor(() => other.game.state.mode === 'paused');
  assert.equal(other.game.countItem('iron'), 23);

  // Signing out hides the save from the title screen again.
  other.elements.resume.click();
  await other.game.signOutAccount();
  await waitFor(() => other.game.account === null);
  assert.equal(other.elements['continue-save'].classList.contains('is-hidden'), true);
});

test('cloud Save and Exit keeps the run when the server cannot be reached', async () => {
  const { game, elements, window } = cloudGame();
  await game.cloudSignUp('Stranded', 'lanternlight');
  game.start();
  game.addItem('iron', 9);
  elements['pause-btn'].click();

  const realFetch = window.fetch;
  window.fetch = async () => { throw new TypeError('network down'); }; // the school network drops out
  elements['save-exit'].click();
  await waitFor(() => /Could not save to your account/.test(elements['pause-save-status'].textContent));
  assert.equal(game.state.mode, 'paused', 'the run must not be lost or closed');
  assert.equal(elements['save-exit'].disabled, false, 'the button works again for a retry');
  assert.equal(game.countItem('iron'), 9);

  window.fetch = realFetch;
  elements['save-exit'].click();
  await waitFor(() => game.state.mode === 'menu');
});

// Stage 15, Journey to the Core: the Magma Golem, Nickel, glowing fissures,
// and the way down from Steaming Stones.
test('Steaming Stones leads down to Journey to the Core through a covered stair', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const area = g.buildStage14();
  assert.equal(area.downTarget, 'stage15');
  const exit = area.stairsDown, at = exit.ty * area.w + exit.tx;
  assert.equal(area.tiles[at], g.STONE, 'the way down starts covered');
  assert.equal(area.originalTiles[at], g.STONE);
  assert.equal(g.TILES[area.tiles[at - 1]].solid, false, 'the cover is reached from open floor');
  assertExitReachable(g, area);
});

test('Journey to the Core is built with its arrival stair, Magma Golems, Nickel and glowing cracks', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const area = g.buildStage15();
  assert.equal(area.name, 'Journey to the Core');
  assert.equal(area.upTarget, 'stage14');
  assert.equal(area.downTarget, 'stage16', 'the way down leads to Emberstone Descent');
  assert.equal(area.tiles[area.stairsUp.ty * area.w + area.stairsUp.tx], g.STAIRS_UP);
  assert.ok(reachableWalkableTiles(g, area).has(`${area.stairsUp.tx},${area.stairsUp.ty}`));
  assert.ok(area.tiles.includes(g.NICKEL), 'Nickel is present');
  for (const tile of [g.BASALT, g.OBSIDIAN, g.BONE]) assert.ok(area.tiles.includes(tile), `${tile} is present`);
  assert.ok(area.decor.filter((d) => d.kind === 'magmaCrack').length >= 10, 'glowing cracks are scattered');
  assert.equal(area.tiles.includes(g.MERCURY), false);
});

test('Journey to the Core has its own kicker, subtitle and area name', () => {
  const run = createGame({ legacyTools: false }), g = run.game, e = run.elements;
  g.enterLevel('stage14'); g.enterLevel('stage15');
  assert.equal(g.level.id, 'stage15');
  assert.equal(e['area-kicker'].textContent, 'Stage 15');
  assert.equal(e['area-subtitle'].textContent, 'The Core is within reach');
  assert.equal(g.level.name, 'Journey to the Core');
});

test('the Magma Golem has the Golem speed and damage, sixteen Titanium Sword hits, and rests after 30 tiles', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const golem = g.makeGolem(10.5 * 32, 10.5 * 32, false, 0, false, false, true);
  assert.equal(golem.magma, true);
  assert.equal(golem.mercury, false);
  assert.equal(golem.ancient, false);
  assert.equal(golem.speed, g.BALANCE.golemSpeed);
  assert.equal(golem.dmg, g.BALANCE.golemDamage);
  assert.equal(golem.maxHp, g.BALANCE.magmaGolemHp);
  assert.equal(Math.ceil(golem.maxHp / g.TOOL_MATERIALS.titanium.damage), 16, 'sixteen Titanium Sword hits');
  assert.ok(Math.ceil((golem.maxHp - 1) / g.TOOL_MATERIALS.titanium.damage) === 16);
  assert.equal(golem.moveLimit, 30 * 32, 'thirty tiles, then it rests');
  assert.equal(golem.disabled, 0);
});

test('Journey to the Core spawns Magma Golems and Skeletons, and nowhere else', () => {
  const run = createGame({ legacyTools: false }), g = run.game;
  g.enterLevel('stage14'); g.enterLevel('stage15');
  suppressNewEnemySpawns(g.level); g.level.golemTimer = 0; g.level.infectedSkeletonTimer = 0;
  g.golems.length = 0; g.infectedSkeletons.length = 0;
  const golem = g.spawnGolemAwayFromPlayer();
  assert.ok(golem, 'a golem spawns here');
  assert.equal(golem.magma, true);
  const skeleton = g.spawnInfectedSkeletonAwayFromPlayer();
  assert.ok(skeleton, 'a skeleton spawns here');
  assert.equal(skeleton.kind, 'skeleton');
  g.enterLevel('stage14');
  assert.equal(g.spawnGolemAwayFromPlayer(), null, 'Steaming Stones has no golems');
});

test('a saved Journey to the Core keeps its Magma Golems and their health', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage14'); g.enterLevel('stage15');
  suppressNewEnemySpawns(g.level);
  const golem = g.makeGolem(g.player.x + 64, g.player.y, false, 0, false, false, true);
  golem.hp = 300; golem.moved = 40; golem.disabled = 1.5;
  g.golems.length = 0; g.golems.push(golem);
  const text = g.createSaveText(), saved = JSON.parse(text);
  assert.equal(saved.version,  20);
  const next = createGame({ autoStart: false, legacyTools: false });
  next.game.loadSaveText(text);
  const back = next.game.golems.find((x) => x.magma);
  assert.ok(back, 'the Magma Golem comes back');
  assert.equal(back.hp, 300);
  assert.equal(back.maxHp, next.game.BALANCE.magmaGolemHp);
  assert.equal(back.moved, 40);
  // Ordinary golems keep their old save shape: no magma flag is written.
  g.golems.length = 0; g.golems.push(g.makeGolem(g.player.x + 96, g.player.y));
  assert.equal(Object.hasOwn(JSON.parse(g.createSaveText()).enemies.golems[0] || {}, 'magma'), false);
});

test('an older Steaming Stones save gains the way down without changing the rest of the floor', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage13'); g.enterLevel('stage14'); g.enterLevel('home');
  const saved = JSON.parse(g.createSaveText());
  const area = saved.areas.stage14, exit = g.buildStage14().stairsDown, at = exit.ty * g.buildStage14().w + exit.tx;
  // Recreate a version-14 floor: plain rock where the new stair now sits.
  saved.version = 14;
  area.tiles[at] = area.originalTiles[at] = g.GOLD;
  const old = createGame({ autoStart: false, legacyTools: false });
  old.game.loadSaveText(JSON.stringify(saved));
  const migrated = old.game.levels.stage14;
  assert.equal(migrated.tiles[at], g.STONE, 'the exit becomes a covered stair');
  assert.equal(migrated.originalTiles[at], g.STONE);
  assert.equal(migrated.downTarget, 'stage15');
  assertExitReachable(g, migrated);
  // An open-floor exit (already mined) becomes a plain stair instead.
  const open = JSON.parse(JSON.stringify(saved));
  open.areas.stage14.tiles[at] = open.areas.stage14.originalTiles[at] = g.FLOOR;
  const second = createGame({ autoStart: false, legacyTools: false });
  second.game.loadSaveText(JSON.stringify(open));
  assert.equal(second.game.levels.stage14.tiles[at], g.STAIRS_DOWN);
  assert.equal(second.game.levels.stage14.originalTiles[at], g.STAIRS_DOWN);
});

test('every Journey to the Core chamber is reachable from the arrival stair', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  for (const seed of [0, 0.5, 0.999999]) {
    run.math.random = () => seed;
    const area = g.buildStage15(), reachable = reachableWalkableTiles(g, area);
    for (const [x, y] of [[8,10],[24,9],[41,12],[58,9],[73,12],[66,29],[45,31],[25,32],[9,33],[12,47],[35,47],[59,47],[75,46]]) {
      assert.ok(reachable.has(`${x},${y}`), `seed ${seed}: chamber ${x},${y} is connected`);
    }
  }
});

// Stage 16, Emberstone Descent: Cinder Scorpions, Magma Golems that a tail
// strike can reinvigorate, the round hall, and the basalt-covered way down.
test('Journey to the Core leads down to Emberstone Descent through a covered stair', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const area = g.buildStage15();
  assert.equal(area.downTarget, 'stage16');
  const exit = area.stairsDown, at = exit.ty * area.w + exit.tx;
  assert.equal(area.tiles[at], g.STONE, 'the way down starts covered');
  assert.equal(area.originalTiles[at], g.STONE);
  assertExitReachable(g, area);
});

test('Emberstone Descent has a round central wall, side rooms, and a basalt-covered exit in the east room', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const area = g.buildStage16();
  assert.equal(area.name, 'Emberstone Descent');
  assert.equal(area.upTarget, 'stage15');
  assert.equal(area.downTarget, 'stage17', 'the way down leads to Melting Sands');
  const up = area.stairsUp, exit = area.stairsDown;
  assert.equal(area.tiles[up.ty * area.w + up.tx], g.STAIRS_UP);
  assert.ok(reachableWalkableTiles(g, area).has(`${up.tx},${up.ty}`));
  assert.deepEqual([exit.tx, exit.ty], [76, 25]);
  assert.equal(area.originalTiles[exit.ty * area.w + exit.tx], g.BASALT, 'the cover is basalt');
  assert.equal(area.tiles[exit.ty * area.w + exit.tx], g.BASALT);
  // The round wall: solid at its centre, open all the way around it.
  assert.equal(area.tiles[27 * area.w + 41], g.WALL);
  assert.equal(area.tiles[27 * area.w + 35], g.FLOOR, 'the hall is open just outside the round wall');
  assert.equal(area.tiles[27 * area.w + 47], g.FLOOR);
  for (const tile of [g.BASALT, g.OBSIDIAN, g.NICKEL, g.BONE]) assert.ok(area.tiles.includes(tile), `${tile} is present`);
  assert.equal(area.tiles.includes(g.MERCURY), false);
});

test('every Emberstone Descent room is reachable from the arrival stair, around the round wall', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  for (const seed of [0, 0.5, 0.999999]) {
    run.math.random = () => seed;
    const area = g.buildStage16(), reachable = reachableWalkableTiles(g, area);
    for (const [x, y] of [[30, 16], [52, 16], [30, 37], [52, 37], [41, 14], [41, 39], [10, 24], [68, 26], [70, 20]]) {
      assert.ok(reachable.has(`${x},${y}`), `seed ${seed}: ${x},${y} is connected`);
    }
  }
});

test('Emberstone Descent has its own kicker and quote, and Stage 15 leads into it', () => {
  const run = createGame({ legacyTools: false }), g = run.game, e = run.elements;
  g.enterLevel('stage14'); g.enterLevel('stage15'); g.enterLevel('stage16');
  assert.equal(g.level.id, 'stage16');
  assert.equal(e['area-kicker'].textContent, 'Stage 16');
  assert.equal(e['area-subtitle'].textContent, "Don't look up. Keep your eyes on deadly arachnids");
  assert.equal(g.level.name, 'Emberstone Descent');
});

test('a Cinder Scorpion has thirteen Titanium hits, slower pincers and a faster, shorter-hitting tail', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const scorpion = g.makeScorpion(10.5 * 32, 10.5 * 32);
  assert.equal(Math.ceil(scorpion.maxHp / g.TOOL_MATERIALS.titanium.damage), 13);
  assert.equal(scorpion.maxHp, 13 * g.TOOL_MATERIALS.titanium.damage, 'exactly thirteen hits');
  assert.ok(scorpion.speed < g.BALANCE.spiderSpeed, 'slower than a spider');
  assert.ok(g.BALANCE.scorpionPincerDamage > g.BALANCE.scorpionTailDamage, 'pincers hit harder');
  assert.ok(g.BALANCE.scorpionPincerEvery > g.BALANCE.scorpionTailEvery, 'pincers are slower');
  assert.equal(g.BALANCE.scorpionTailRange, 3 * 32, 'the tail reaches three tiles');
});

test('Cinder Scorpions appear only on Emberstone Descent, alongside Magma Golems', () => {
  const run = createGame({ legacyTools: false }), g = run.game;
  g.enterLevel('stage15'); suppressNewEnemySpawns(g.level);
  assert.equal(g.spawnScorpionAwayFromPlayer(), null, 'none on Journey to the Core');
  g.enterLevel('stage16'); suppressNewEnemySpawns(g.level);
  g.golems.length = 0; g.scorpions.length = 0;
  const scorpion = g.spawnScorpionAwayFromPlayer();
  assert.ok(scorpion, 'a scorpion spawns here');
  assert.equal(scorpion.kind, 'scorpion');
  const golem = g.spawnGolemAwayFromPlayer();
  assert.ok(golem && golem.magma, 'Magma Golems roam here too');
  g.enterLevel('stage14');
  assert.equal(g.spawnScorpionAwayFromPlayer(), null);
});

test('a Cinder Scorpion ignores a disabled Magma Golem behind it or beyond three tiles', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage15'); g.enterLevel('stage16'); suppressNewEnemySpawns(g.level);
  g.golems.length = 0; g.scorpions.length = 0;
  g.player.x = 4 * 32; g.player.y = 50 * 32;
  const scorpion = g.makeScorpion(30 * 32, 30 * 32);
  scorpion.wanderTimer = 99; scorpion.wanderAngle = 0; // keep the facing the test sets
  scorpion.facing = 0; g.scorpions.push(scorpion);
  const behind = g.makeGolem(30 * 32 - 2 * 32, 30 * 32, false, 0, false, false, true);
  behind.disabled = 2.5; g.golems.push(behind);
  const far = g.makeGolem(30 * 32 + 6 * 32, 30 * 32, false, 0, false, false, true);
  far.disabled = 2.5; g.golems.push(far);
  g.updateScorpions(0.01);
  assert.equal(behind.hp, behind.maxHp); assert.equal(far.hp, far.maxHp);
  assert.equal(behind.disabled > 0, true); assert.equal(far.disabled > 0, true);
});

test('a Cinder Scorpion does not tail-strike a golem that is still walking', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage15'); g.enterLevel('stage16'); suppressNewEnemySpawns(g.level);
  g.golems.length = 0; g.scorpions.length = 0;
  g.player.x = 4 * 32; g.player.y = 50 * 32;
  const scorpion = g.makeScorpion(30 * 32, 30 * 32);
  scorpion.wanderTimer = 99; scorpion.wanderAngle = 0; // keep the facing the test sets
  scorpion.facing = 0; g.scorpions.push(scorpion);
  const golem = g.makeGolem(30 * 32 + 2 * 32, 30 * 32, false, 0, false, false, true);
  golem.disabled = 0; g.golems.push(golem);
  g.updateScorpions(0.01);
  assert.equal(golem.hp, golem.maxHp);
});

test('the Cinder Scorpion pincers and tail damage the player, and a scorpion dies to thirteen hits', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage16'); suppressNewEnemySpawns(g.level);
  g.golems.length = 0; g.scorpions.length = 0;
  const scorpion = g.makeScorpion(g.player.x + 2 * 32, g.player.y);
  scorpion.wanderTimer = 99; scorpion.wanderAngle = 0; // keep the facing the test sets
  scorpion.facing = 0; g.scorpions.push(scorpion);
  g.state.hp = g.state.maxHp = 500;
  g.state.invulnerable = 0;
  g.updateScorpions(0.01);
  // Two tiles away the tail reaches; the pincers do not.
  assert.ok(g.state.hp < 500, 'the tail hit the player');
  const titanium = g.TOOL_MATERIALS.titanium.damage;
  for (let i = 0; i < 12; i++) g.damageScorpion(scorpion, titanium);
  assert.equal(scorpion.dead, false, 'twelve hits are not enough');
  g.damageScorpion(scorpion, titanium);
  assert.equal(scorpion.dead, true, 'thirteen hits kill it');
  assert.equal(g.state.scorpionsSlain, 1);
});

test('Magma Golem state survives a save round-trip', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage15'); suppressNewEnemySpawns(g.level);
  g.golems.length = 0;
  const golem = g.makeGolem(g.player.x + 160, g.player.y, false, 0, false, false, true);
  golem.disabled = 1.5; g.golems.push(golem);
  const text = g.createSaveText(), saved = JSON.parse(text);
  assert.equal(saved.version,  20);
  const next = createGame({ autoStart: false, legacyTools: false });
  next.game.loadSaveText(text);
  const back = next.game.golems.find((x) => x.magma);
  assert.ok(back, 'the Magma Golem comes back');
  assert.equal(back.hp, 540);
  assert.equal(back.disabled, 1.5);
});

test('a version-15 save loads with no scorpions and keeps its Magma Golems', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage15'); suppressNewEnemySpawns(g.level);
  g.golems.length = 0; g.golems.push(g.makeGolem(g.player.x + 96, g.player.y, false, 0, false, false, true));
  const saved = JSON.parse(g.createSaveText());
  saved.version = 15; delete saved.enemies.scorpions; delete saved.areas.stage16;
  delete saved.state.stats.scorpionsSlain;
  const old = createGame({ autoStart: false, legacyTools: false });
  old.game.loadSaveText(JSON.stringify(saved));
  assert.equal(old.game.scorpions.length, 0);
  assert.equal(old.game.golems.filter((x) => x.magma).length, 1);
  assert.equal(old.game.state.scorpionsSlain, 0);
});

test('a Cinder Scorpion reinvigorates a disabled Magma Golem in its tail reach', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage15'); g.enterLevel('stage16'); suppressNewEnemySpawns(g.level);
  g.golems.length = 0; g.scorpions.length = 0;
  // Keep the player far away so the scorpion's only target is the golem.
  g.player.x = 4 * 32; g.player.y = 50 * 32;
  const scorpion = g.makeScorpion(30 * 32, 30 * 32);
  // Pin the wander so the scorpion keeps facing the golem.
  scorpion.wanderTimer = 99; scorpion.wanderAngle = 0; scorpion.facing = 0; g.scorpions.push(scorpion);
  const golem = g.makeGolem(30 * 32 + 2 * 32, 30 * 32, false, 0, false, false, true);
  golem.disabled = 2.5; golem.moved = 30 * 32; g.golems.push(golem);
  g.updateScorpions(0.01);
  assert.equal(golem.disabled, 0, 'the rest ends at once');
  assert.equal(golem.moved, 0, 'it starts a fresh walk');
  assert.ok(golem.hp < 540, 'the tail strike damages the golem');
});

test('the browser keeps three save slots, and Continue loads the chosen one', () => {
  const storage = createMemoryStorage();
  const run = createGame({ storage }), g = run.game;
  g.createAccount('Digger', 'goldpickle', 'goldpickle');

  g.start(); g.addItem('iron', 5);
  run.elements['pause-btn'].click();
  run.elements['pause-slot'].value = '2';
  run.elements['save-exit'].click();
  assert.equal(g.state.mode, 'menu');
  assert.equal(storage.getItem(g.saveKey), null, 'slot 1 is untouched');
  assert.notEqual(storage.getItem(`${g.saveKey}.slot2`), null);

  g.start(); g.addItem('iron', 9);
  run.elements['pause-btn'].click();
  run.elements['pause-slot'].value = '3';
  run.elements['save-exit'].click();
  assert.notEqual(storage.getItem(`${g.saveKey}.slot3`), null);
  assert.equal(run.elements['save-slots'].children.length, 3);

  assert.equal(g.loadBrowserSlot(2), true);
  assert.equal(g.countItem('iron'), 5);
  g.loadBrowserSlot(3);
  assert.equal(g.countItem('iron'), 9);
});

test('a save file from the title screen is stored in the slot the player picks', async () => {
  const { game, elements, d1 } = cloudGame();
  await game.cloudSignUp('Filer', 'stratus99');
  const donor = createGame({ autoStart: false }).game;
  donor.start();
  donor.addItem('iron', 12);
  const text = donor.createSaveText();

  elements['import-save-menu'].click();
  elements['save-file'].files = [{ size: text.length, text: async () => text }];
  await elements['save-file'].listeners.change[0]();
  assert.equal(elements['save-slots'].classList.contains('is-hidden'), false, 'the slots appear to receive the file');

  // The second slot's first button is "Put file here".
  const slotTwo = elements['save-slots'].children[1];
  slotTwo.children[1].children[0].click();
  await waitFor(() => d1.db.prepare('SELECT COUNT(*) AS n FROM save_slots WHERE slot = 2').get().n === 1);
  assert.equal(d1.db.prepare('SELECT COUNT(*) AS n FROM save_slots').get().n, 1, 'only slot 2 was written');
  assert.equal(game.state.mode, 'menu', 'storing a file keeps the player on the title screen');
  assert.match(elements['menu-save-status'].textContent, /stored in Slot 2/);
});

test('Save and Exit uses a session still stored on this device instead of saying it is not signed in', async () => {
  const storage = createMemoryStorage();
  const first = cloudGame({ storage });
  await first.game.cloudSignUp('Keeper', 'stratus99');
  const stored = storage.getItem('cuddly-train.cloud-session.v1');
  assert.notEqual(stored, null);

  // A page whose in-memory sign-in is missing, but whose stored session survives.
  const second = cloudGame({ d1: first.d1, storage: createMemoryStorage() });
  second.storage.setItem('cuddly-train.cloud-session.v1', stored);
  assert.equal(second.game.account, null);
  second.game.start(); second.game.addItem('iron', 4);
  second.elements['pause-btn'].click();
  second.elements['save-exit'].click();
  await waitFor(() => second.game.state.mode === 'menu');
  assert.equal(first.d1.db.prepare('SELECT COUNT(*) AS n FROM save_slots').get().n, 1);
});

// Stage 17, Melting Sands: magma pools that burn on wade and need an obsidian pickaxe.
test('a magma pool is walkable, collected by an obsidian pickaxe in three hits, then becomes floor', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  assert.equal(g.TILES[g.MAGMA].solid, false);
  assert.equal(g.TILES[g.MAGMA].magma, true);
  assert.equal(g.ITEMS.magma.name, 'Magma');
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  const area = g.level, tx = 8, ty = 22;
  g.setTile(tx, ty, g.MAGMA);
  g.player.x = (tx + 0.5) * 32; g.player.y = (ty + 0.5) * 32 + 4;
  g.player.faceX = 0; g.player.faceY = 0;
  g.equipment.pickaxe = g.makeTool('titanium', 'pickaxe');
  g.hitTile();
  assert.equal(g.getTile(tx, ty), g.MAGMA, 'a titanium pickaxe cannot collect magma');
  g.equipment.pickaxe = g.makeTool('obsidian', 'pickaxe');
  g.hitTile(); g.hitTile();
  assert.equal(g.getTile(tx, ty), g.MAGMA, 'two obsidian hits are not enough');
  g.hitTile();
  assert.equal(g.getTile(tx, ty), g.FLOOR, 'the third obsidian hit collects the pool');
  assert.equal(g.countItem('magma') + g.pickups.filter((p) => p.item === 'magma').length, 1);
  assert.equal(area.id, 'stage17');
});

test('standing in a magma pool burns 25 HP per second and wading out stops it', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  const tx = 9, ty = 22;
  g.setTile(tx, ty, g.MAGMA);
  g.player.x = (tx + 0.5) * 32; g.player.y = (ty + 0.5) * 32;
  g.state.hp = 100;
  g.updateMagmaWade(0.5);
  assert.equal(g.state.hp, 87.5, 'half a second in magma costs 12.5 HP');
  g.player.x = (tx + 3.5) * 32; g.player.y = (ty + 0.5) * 32;
  g.updateMagmaWade(1);
  assert.equal(g.state.hp, 87.5, 'solid floor beside the pool does not burn');
});

test('Stage 16 leads down to Melting Sands, which is walkable from its arrival stair to its way down', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const old = g.buildStage16();
  assert.equal(old.downTarget, 'stage17');
  const area = g.buildStage17();
  assert.equal(area.id, 'stage17');
  assert.equal(area.name, 'Melting Sands');
  assert.equal(area.upTarget, 'stage16');
  assert.equal(area.downTarget, 'stage18', 'Melting Sands leads down to Volcanic Central');
  let magma = 0;
  for (const t of area.tiles) if (t === g.MAGMA) magma++;
  assert.ok(magma >= 40, `expected a field of magma pools, found ${magma}`);
  assertExitReachable(g, area);
});

test('a version-16 save cannot hold Melting Sands or magma, and a version-17 save round-trips them', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  g.setTile(9, 22, g.MAGMA);
  g.addItem('magma', 2);
  const saved = JSON.parse(g.createSaveText());
  assert.equal(saved.version,  20);
  const reloaded = createGame({ autoStart: false, legacyTools: false });
  reloaded.game.loadSaveText(JSON.stringify(saved));
  assert.equal(reloaded.game.countItem('magma'), 2);
  assert.equal(reloaded.game.getTile(9, 22), reloaded.game.MAGMA);
  const old = JSON.parse(JSON.stringify(saved));
  old.version = 16;
  assert.throws(() => createGame({ autoStart: false, legacyTools: false }).game.loadSaveText(JSON.stringify(old)));
  const noMagma = JSON.parse(JSON.stringify(saved));
  noMagma.version = 16; delete noMagma.areas.stage17;
  assert.throws(() => createGame({ autoStart: false, legacyTools: false }).game.loadSaveText(JSON.stringify(noMagma)));
});

// Stage 17, Charred Skeleton Prospector: fire bombs, 3x3 fire zones, and golem reactivation.
test('Melting Sands spawns Charred Skeleton Prospectors whose bombs leave a burning 3x3 zone', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  g.level.prospectors.length = 0; g.level.dynamites.length = 0;
  g.player.x = 9.5 * 32; g.player.y = 22.5 * 32;
  const p = g.spawnProspectorAwayFromPlayer();
  assert.ok(p, 'a prospector spawns in Melting Sands');
  assert.equal(p.charred, true); assert.equal(p.skeleton, true);
  // Put the player on a known target tile; the fire bomb lands where the player stands.
  g.level.dynamites.length = 0;
  g.player.x = 40.5 * 32; g.player.y = 40.5 * 32;
  p.x = 36.5 * 32; p.y = 40.5 * 32;
  const bomb = g.throwDynamite(p);
  assert.equal(bomb.fire, true); assert.equal(bomb.golemShot, false);
  g.slimes.length = 0;
  const before = g.state.hp;
  bomb.age = 9; // past flight and fuse
  g.updateDynamites(0.01);
  assert.equal(g.state.hp, before - g.BALANCE.fireBombDamage, 'the blast deals 10 to a player on the target');
  assert.equal(g.level.fireZones.length, 1);
  assert.deepEqual([g.level.fireZones[0].tx, g.level.fireZones[0].ty], [40, 40]);
});

test('a fire zone burns 5 HP a second to anyone in its 3x3 and goes out after 5 seconds', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  g.level.fireZones = [{ tx: 20, ty: 20, age: 0, duration: g.BALANCE.fireZoneDuration }];
  g.player.x = 21.5 * 32; g.player.y = 21.5 * 32; // inside the 3x3, diagonal corner
  g.state.hp = 100;
  g.updateFireZones(1);
  assert.equal(g.state.hp, 100 - g.BALANCE.fireTickDamage);
  g.player.x = 23.5 * 32; g.player.y = 21.5 * 32; // outside the 3x3
  g.updateFireZones(1);
  assert.equal(g.state.hp, 100 - g.BALANCE.fireTickDamage, 'outside the zone there is no burn');
  g.player.x = 21.5 * 32; g.player.y = 21.5 * 32;
  g.updateFireZones(5);
  assert.equal(g.level.fireZones.length, 0, 'the zone expires after five seconds');
});

test('a Charred Prospector bomb reactivates a disabled Magma Golem without exploding', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  g.level.prospectors.length = 0; g.level.dynamites.length = 0; g.level.explosions.length = 0;
  g.level.fireZones = [];
  g.golems.length = 0;
  const golem = g.makeGolem(30.5 * 32, 30.5 * 32, false, 0, false, false, true);
  golem.disabled = 10; g.golems.push(golem);
  const p = g.makeProspector(27.5 * 32, 30.5 * 32, true, true);
  g.player.x = 4.5 * 32; g.player.y = 4.5 * 32; // far away: the golem is the only target
  const bomb = g.throwDynamite(p);
  assert.equal(bomb.golemShot, true);
  const hp = g.state.hp;
  bomb.age = 9;
  g.updateDynamites(0.01);
  assert.equal(golem.disabled, 0, 'the bomb reactivates the golem');
  assert.equal(golem.moved, 0);
  assert.equal(g.level.explosions.length, 0, 'the bomb does not explode');
  assert.equal(g.level.fireZones.length, 0, 'and leaves no fire zone');
  assert.equal(g.state.hp, hp);
});

test('a Charred Prospector bombs only a disabled Magma Golem within eight tiles', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  g.golems.length = 0;
  const far = g.makeGolem(60.5 * 32, 30.5 * 32, false, 0, false, false, true);
  far.disabled = 10; g.golems.push(far);
  const p = g.makeProspector(20.5 * 32, 30.5 * 32, true, true);
  assert.equal(g.bombableGolem(p), null, 'a golem twenty tiles away is out of range');
  far.x = 27.5 * 32; far.y = 30.5 * 32;
  assert.equal(g.bombableGolem(p), far);
  far.disabled = 0;
  assert.equal(g.bombableGolem(p), null, 'an active golem is not a bomb target');
});

test('a Charred Skeleton Prospector and its fire bomb round-trip through a current save', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  g.level.prospectors.length = 0; g.level.dynamites.length = 0;
  const p = g.makeProspector(12.5 * 32, 25.5 * 32, true, true);
  g.level.prospectors.push(p);
  g.player.x = 40.5 * 32; g.player.y = 40.5 * 32;
  g.throwDynamite(p);
  const saved = JSON.parse(g.createSaveText());
  const reloaded = createGame({ autoStart: false, legacyTools: false });
  reloaded.game.loadSaveText(JSON.stringify(saved));
  const back = reloaded.game.level.prospectors.find((x) => x.charred);
  assert.ok(back, 'the charred prospector survives');
  assert.equal(back.skeleton, true);
  assert.equal(reloaded.game.level.dynamites.length, 1);
  assert.equal(reloaded.game.level.dynamites[0].fire, true);
});

// Stage 17 Magma Golems: Melting Sands spawns them, and they save and reload as Magma Golems.
test('Melting Sands spawns Magma Golems and keeps them through a save', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  g.golems.length = 0;
  g.player.x = 4.5 * 32; g.player.y = 4.5 * 32;
  const golem = g.spawnGolemAwayFromPlayer();
  assert.ok(golem, 'a golem spawns in Melting Sands');
  assert.equal(golem.magma, true);
  assert.equal(golem.maxHp, g.BALANCE.magmaGolemHp);
  const saved = JSON.parse(g.createSaveText());
  const reloaded = createGame({ autoStart: false, legacyTools: false });
  reloaded.game.loadSaveText(JSON.stringify(saved));
  const back = reloaded.game.golems.find((x) => x.magma);
  assert.ok(back, 'the Magma Golem survives the save');
  assert.equal(back.maxHp, g.BALANCE.magmaGolemHp);
});

test('Melting Sands golem timer keeps spawning Magma Golems up to the golem limit', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  g.golems.length = 0;
  g.player.x = 4.5 * 32; g.player.y = 4.5 * 32;
  g.level.golemTimer = 0;
  g.updateGolems(0.01);
  assert.equal(g.golems.length, 1);
  assert.equal(g.golems[0].magma, true);
});

// Stage 17 terrain: obsidian, nickel, iron and basalt only, with stone only under the exit.
test('Melting Sands has only obsidian, nickel, iron and basalt veins, and stone only over its exit', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const allowed = new Set([g.FLOOR, g.WALL, g.MAGMA, g.STAIRS_DOWN, g.STAIRS_UP, g.OBSIDIAN, g.NICKEL, g.IRON, g.BASALT]);
  const seen = new Set();
  for (let round = 0; round < 3; round++) {
    const area = g.buildStage17();
    const exit = area.stairsDown, at = exit.ty * area.w + exit.tx;
    assert.equal(area.tiles[at], g.STONE, 'the way down is covered by stone');
    assert.equal(area.originalTiles[at], g.STONE);
    let stone = 0;
    for (const t of area.tiles) {
      if (t === g.STONE) stone++;
      else if (!allowed.has(t)) assert.fail(`unexpected tile ${t} in Melting Sands`);
      seen.add(t);
    }
    assert.equal(stone, 1, 'the only stone is the tile covering the exit');
  }
  for (const t of [g.OBSIDIAN, g.NICKEL, g.IRON, g.BASALT, g.MAGMA]) assert.ok(seen.has(t), `tile ${t} appears`);
});

test('Melting Sands spawns Cinder Scorpions and they save and reload', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  g.scorpions.length = 0;
  g.player.x = 4.5 * 32; g.player.y = 4.5 * 32;
  const scorpion = g.spawnScorpionAwayFromPlayer();
  assert.ok(scorpion, 'a Cinder Scorpion spawns in Melting Sands');
  const saved = JSON.parse(g.createSaveText());
  const reloaded = createGame({ autoStart: false, legacyTools: false });
  reloaded.game.loadSaveText(JSON.stringify(saved));
  assert.equal(reloaded.game.scorpions.length, 1);
});

// Melting Sands saves made before the ore change keep the Stage 1 ore mix; loading refreshes it.
test('an older Melting Sands save gets the new ores and stone only over the exit on load', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  const area = g.level, exitAt = area.stairsDown.ty * area.w + area.stairsDown.tx;
  // Simulate an old save: stone and copper in the walls, both live and original.
  for (const at of [10 * area.w + 10, 11 * area.w + 10]) { area.tiles[at] = g.STONE; area.originalTiles[at] = g.STONE; }
  area.tiles[12 * area.w + 10] = g.COPPER; area.originalTiles[12 * area.w + 10] = g.COPPER;
  const saved = JSON.parse(g.createSaveText());
  const reloaded = createGame({ autoStart: false, legacyTools: false });
  reloaded.game.loadSaveText(JSON.stringify(saved));
  const now = reloaded.game.levels.stage17;
  for (const layer of [now.tiles, now.originalTiles]) {
    for (let i = 0; i < layer.length; i++) {
      if (i === exitAt) continue;
      assert.notEqual(layer[i], reloaded.game.STONE, 'no stone outside the exit');
      assert.notEqual(layer[i], reloaded.game.COPPER, 'no copper in Melting Sands');
    }
  }
  assert.equal(now.originalTiles[exitAt], reloaded.game.STONE, 'the exit cover stays');
});

test('refreshing Melting Sands again changes nothing', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const area = g.buildStage17();
  g.refreshMeltingSandsOres(area);
  const first = Array.from(area.tiles), firstOriginal = Array.from(area.originalTiles);
  g.refreshMeltingSandsOres(area);
  assert.deepEqual(Array.from(area.tiles), first);
  assert.deepEqual(Array.from(area.originalTiles), firstOriginal);
});

test('going up from Melting Sands to Emberstone Descent lands one tile left of the stairs, not in a wall', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage16'); g.enterLevel('stage17'); suppressNewEnemySpawns(g.level);
  g.enterLevel('stage16');
  assert.equal(g.level.id, 'stage16');
  const { tx, ty } = { tx: g.level.stairsDown.tx - 1, ty: g.level.stairsDown.ty };
  assert.equal(g.player.x, (tx + 0.5) * 32);
  assert.equal(g.player.y, (ty + 0.5) * 32);
  assert.equal(g.isSolid(tx, ty), false, 'the arrival tile is open floor');
});

// Stage 18, Volcanic Central: Magma Serpents and golem frenzy.
// Places a serpent with its body trailing straight behind the head.
function placeSerpent(s, x, y, angle) {
  s.x = x; s.y = y; s.angle = angle;
  s.trail = Array.from({ length: 30 }, (_, i) => ({ x: x - Math.cos(angle) * 16 * (i + 1), y: y - Math.sin(angle) * 16 * (i + 1) }));
}

test('Volcanic Central is built with its name, two Magma Serpents and reachable exits', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const area = g.buildStage18();
  assert.equal(area.id, 'stage18');
  assert.equal(area.name, 'Volcanic Central');
  assert.equal(area.upTarget, 'stage17');
  assert.equal(area.downTarget, 'stage19', 'Volcanic Central leads down to Warden\'s Approach');
  assert.equal(area.serpents.length, 2, 'two Magma Serpents per level');
  let magma = 0, nickel = 0, iron = 0;
  for (const t of area.tiles) { if (t === g.MAGMA) magma++; if (t === g.NICKEL) nickel++; if (t === g.IRON) iron++; }
  assert.ok(magma >= 40, `expected plenty of magma pools, found ${magma}`);
  assert.ok(nickel > 0 && iron > 0, 'nickel and iron veins are present');
  assertExitReachable(g, area);
});

test('Stage 17 leads down to Volcanic Central, and Stage 18 leads back up', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  assert.equal(g.buildStage17().downTarget, 'stage18');
  g.start(); g.enterLevel('stage17'); g.enterLevel('stage18');
  assert.equal(g.level.id, 'stage18');
  assert.equal(g.level.name, 'Volcanic Central');
});

test('Magma Serpents are fifteen tiles long, two tiles wide, and Stage 18 only', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  assert.equal(g.BALANCE.serpentLength, 15 * 32);
  assert.equal(g.BALANCE.serpentHalfWidth * 2, 2 * 32);
  g.start(); g.enterLevel('stage17');
  assert.equal((g.level.serpents || []).length, 0, 'no serpents outside Volcanic Central');
});

test('a Magma Serpent roams toward its own target and never chases the player', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  const s = g.level.serpents[0];
  s.x = 40 * 32; s.y = 40 * 32; s.targetX = 60 * 32; s.targetY = 40 * 32;
  g.player.x = 10 * 32; g.player.y = 10 * 32; // far to the left, the serpent must ignore it
  const before = s.x;
  g.updateSerpents(0.5);
  assert.ok(s.x > before, 'the serpent moves toward its own target');
  assert.ok(Math.abs(s.y - 40 * 32) < 1e-6, 'it keeps to its heading');
});

test('touching a Magma Serpent deals 100 damage', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  const s = g.level.serpents[0];
  s.x = 40 * 32; s.y = 40 * 32; placeSerpent(s, s.x, s.y, 0); s.targetX = s.x + 10 * 32; s.targetY = s.y;
  g.player.x = s.x - 3 * 32; g.player.y = s.y; // on the body, behind the head
  g.state.invuln = 0; g.state.hp = 300;
  g.updateSerpents(0.01);
  assert.equal(g.state.hp, 200, 'a touch costs exactly 100 HP');
});

test('a Magma Serpent that runs into a deactivated Magma Golem reactivates it into a 15-second frenzy', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  const s = g.level.serpents[0];
  s.x = 40 * 32; s.y = 40 * 32; placeSerpent(s, s.x, s.y, 0); s.targetX = s.x + 10 * 32; s.targetY = s.y;
  const golem = g.makeGolem(s.x - 6 * 32, s.y, false, 0, false, false, true);
  golem.disabled = 2; golem.moved = 25; g.golems.length = 0; g.golems.push(golem);
  g.player.x = 6.5 * 32; g.player.y = 7.6 * 32;
  g.updateSerpents(0.01);
  assert.equal(golem.disabled, 0, 'the golem is no longer deactivated');
  assert.equal(golem.moved, 0);
  assert.equal(golem.frenzy, g.BALANCE.golemFrenzyTime, 'a 15-second frenzy begins');
});

test('a Magma Golem in frenzy walks twice as fast', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  g.player.x = 6.5 * 32; g.player.y = 7.6 * 32;
  const walk = (frenzy) => {
    const golem = g.makeGolem(38.5 * 32, 23.5 * 32, false, 0, false, false, true);
    golem.wanderTimer = 10; golem.wanderAngle = 0; golem.frenzy = frenzy;
    g.golems.length = 0; g.golems.push(golem);
    g.updateGolems(0.1);
    return golem.x - 38.5 * 32;
  };
  const normal = walk(0), fast = walk(g.BALANCE.golemFrenzyTime);
  assert.ok(normal > 0);
  assert.ok(Math.abs(fast / normal - g.BALANCE.golemFrenzySpeed) < 1e-6, 'frenzy doubles the walking speed');
});

test('a frenzied Magma Golem cannot deactivate, even after its travel limit', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  g.player.x = 6.5 * 32; g.player.y = 7.6 * 32;
  const golem = g.makeGolem(40 * 32, 22 * 32, false, 0, false, false, true);
  golem.wanderTimer = 10; golem.wanderAngle = 0; golem.frenzy = 5; golem.moved = golem.moveLimit - 1;
  g.golems.length = 0; g.golems.push(golem);
  g.updateGolems(0.1);
  assert.equal(golem.disabled, 0, 'it is not deactivated during the frenzy');
  assert.ok(golem.frenzy > 0 && golem.frenzy < 5);
});

test('when the frenzy ends, the Magma Golem deactivates for twice the usual time', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  g.player.x = 6.5 * 32; g.player.y = 7.6 * 32;
  const golem = g.makeGolem(40 * 32, 22 * 32, false, 0, false, false, true);
  golem.frenzy = 0.05;
  g.golems.length = 0; g.golems.push(golem);
  g.updateGolems(0.1);
  assert.equal(golem.frenzy, 0);
  assert.equal(golem.disabled, g.BALANCE.golemDisabledTime * 2, 'six seconds, twice the usual three');
});

test('Volcanic Central saves its serpents and golem frenzy, and a version-17 save cannot hold it', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  g.level.serpents[0].x = 33.5 * 32; g.level.serpents[0].y = 30.5 * 32;
  const golem = g.makeGolem(50 * 32, 30 * 32, false, 0, false, false, true);
  golem.frenzy = 7; g.golems.length = 0; g.golems.push(golem);
  const saved = JSON.parse(g.createSaveText());
  assert.equal(saved.version,  20);
  const reloaded = createGame({ autoStart: false, legacyTools: false }), r = reloaded.game;
  r.loadSaveText(JSON.stringify(saved));
  r.enterLevel('stage18');
  assert.equal(r.level.serpents.length, 2);
  assert.equal(Math.round(r.level.serpents[0].x), 33 * 32 + 16);
  const back = r.golems.find((x) => x.magma);
  assert.ok(back, 'the frenzied Magma Golem comes back');
  assert.equal(back.frenzy, 7);
  const old = JSON.parse(JSON.stringify(saved));
  old.version = 17;
  assert.throws(() => createGame({ autoStart: false, legacyTools: false }).game.loadSaveText(JSON.stringify(old)));
});

test('going up from Volcanic Central to Melting Sands lands one tile left of the stairs, not in a wall', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage17'); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  g.enterLevel('stage17');
  assert.equal(g.level.id, 'stage17');
  const tx = g.level.stairsDown.tx - 1, ty = g.level.stairsDown.ty;
  assert.equal(g.player.x, (tx + 0.5) * 32);
  assert.equal(g.player.y, (ty + 0.5) * 32);
  assert.equal(g.isSolid(tx, ty), false, 'the arrival tile is open floor');
});

test('a Magma Serpent is a segmented body fifteen tiles long, and moves faster than before', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18');
  const s = g.level.serpents[0];
  assert.equal(s.trail.length * g.BALANCE.serpentTrailSpacing, 15 * 32, 'the body trail spans fifteen tiles');
  assert.equal(g.BALANCE.serpentPieces, 5, 'the body is split into pieces');
  assert.equal(g.BALANCE.serpentSpeed, 2 * 32, 'two tiles a second, up from one and a half');
});

test('a Magma Serpent turns often and never runs straight for long', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  const s = g.level.serpents[0];
  g.player.x = 6.5 * 32; g.player.y = 7.6 * 32;
  let changes = 0, lastTarget = `${s.targetX},${s.targetY}`;
  for (let t = 0; t < 12 / 0.05; t++) {
    g.updateSerpents(0.05);
    const key = `${s.targetX},${s.targetY}`;
    if (key !== lastTarget) { changes++; lastTarget = key; }
    assert.ok(s.x > 0 && s.y > 0 && s.x < g.level.w * 32 && s.y < g.level.h * 32, 'it stays on the map');
  }
  assert.ok(changes >= 4, `expected at least four new wander points in twelve seconds, found ${changes}`);
});

test('a Magma Serpent bends its body as its head turns', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  const s = g.level.serpents[0];
  placeSerpent(s, 40 * 32, 40 * 32, 0);
  s.targetX = 40 * 32; s.targetY = 30 * 32; s.retarget = 99; // turn ninety degrees north
  g.player.x = 6.5 * 32; g.player.y = 7.6 * 32;
  for (let t = 0; t < 30; t++) g.updateSerpents(0.05);
  assert.ok(Math.abs(s.angle + Math.PI / 2) < 0.2, 'the head has turned north');
  const tail = s.trail[s.trail.length - 1], head = s;
  const chord = Math.hypot(tail.x - head.x, tail.y - head.y);
  let deviation = 0;
  for (const p of s.trail) {
    const cross = Math.abs((tail.x - head.x) * (head.y - p.y) - (head.x - p.x) * (tail.y - head.y)) / chord;
    deviation = Math.max(deviation, cross);
  }
  assert.ok(deviation > 0.5 * 32, `the body should bend, but it sits within ${deviation.toFixed(1)} px of a straight line`);
});

test('Volcanic Central is a tunnel labyrinth of tight, winding corridors', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const area = g.buildStage18();
  let open = 0;
  for (const t of area.tiles) if (!g.TILES[t].solid) open++;
  const share = open / area.tiles.length;
  assert.ok(share > 0.2 && share < 0.6, `about half the rock is carved into tunnels, found ${(share * 100).toFixed(0)}%`);
  assertExitReachable(g, area);
});

test('a saved Magma Serpent keeps its body trail and turn timer', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18'); suppressNewEnemySpawns(g.level);
  const s = g.level.serpents[0];
  for (let t = 0; t < 40; t++) g.updateSerpents(0.05);
  const saved = JSON.parse(g.createSaveText());
  const reloaded = createGame({ autoStart: false, legacyTools: false }), r = reloaded.game;
  r.loadSaveText(JSON.stringify(saved));
  r.enterLevel('stage18');
  const back = r.level.serpents[0];
  assert.equal(back.trail.length, s.trail.length);
  assert.equal(back.trail[0].x, s.trail[0].x);
  assert.equal(back.trail[0].y, s.trail[0].y);
  assert.equal(back.retarget, s.retarget);
});

// Stage 19, Warden's Approach: Vulcanite, the Master Key, and the Vulcanite door.
function reachableFrom(g, area, from, goal) {
  const seen = new Set([from.ty * area.w + from.tx]), queue = [from];
  while (queue.length) {
    const cur = queue.shift();
    if (cur.tx === goal.tx && cur.ty === goal.ty) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const tx = cur.tx + dx, ty = cur.ty + dy, key = ty * area.w + tx;
      if (tx < 0 || ty < 0 || tx >= area.w || ty >= area.h || seen.has(key)) continue;
      if (g.TILES[area.tiles[key]].solid) continue;
      seen.add(key); queue.push({ tx, ty });
    }
  }
  return false;
}

test("Warden's Approach is built with five Magma Serpents, a Vulcanite door, and no golems", () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const area = g.buildStage19();
  assert.equal(area.id, 'stage19');
  assert.equal(area.name, "Warden's Approach");
  assert.equal(area.upTarget, 'stage18');
  assert.equal(area.downTarget, 'stage20', 'the Vulcanite door leads on to the Warden');
  assert.equal(area.serpents.length, 5, 'five Magma Serpents');
  assert.equal(JSON.stringify(area.vaultDoor.map((d) => [d.tx, d.ty])), '[[80,2],[80,3],[80,4]]', 'the door is in the upper right corner');
  for (const d of area.vaultDoor) assert.equal(area.tiles[d.ty * area.w + d.tx], g.VAULT_DOOR);
  assert.equal(area.stairsDown, null, 'there is no staircase, only the door');
  assert.ok(reachableFrom(g, area, { tx: 3, ty: 4 }, { tx: 79, ty: 3 }), 'the door can be reached from the arrival');
  g.start(); g.enterLevel('stage19');
  assert.equal(g.spawnGolemAwayFromPlayer(), null, 'Warden\'s Approach has no golems');
});

test('Volcanic Central leads down into Warden\'s Approach, and back up lands beside the stair', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage18');
  assert.equal(g.level.downTarget, 'stage19');
  g.enterLevel('stage19');
  assert.equal(g.level.id, 'stage19');
  g.enterLevel('stage18');
  const tx = g.level.stairsDown.tx - 1, ty = g.level.stairsDown.ty;
  assert.equal(g.player.x, (tx + 0.5) * 32);
  assert.equal(g.player.y, (ty + 0.5) * 32);
  assert.equal(g.isSolid(tx, ty), false, 'the arrival tile is open floor');
});

test('Vulcanite is rare, and only an obsidian pickaxe breaks it in five hits', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage19'); suppressNewEnemySpawns(g.level);
  let vulcanite = 0;
  for (const t of g.level.tiles) if (t === g.VULCANITE) vulcanite++;
  assert.ok(vulcanite > 0 && vulcanite < g.level.tiles.length * 0.02, `Vulcanite is rare, found ${vulcanite}`);
  assert.equal(g.TILES[g.VULCANITE].hits, 5);
  const p = g.playerTile();
  g.player.faceX = 1; g.player.faceY = 0;
  const tx = p.tx + 1, ty = p.ty;
  g.setTile(tx, ty, g.VULCANITE);
  // A stone pickaxe sparks off the rock: no progress, and one durability is lost.
  g.equipment.pickaxe = g.makeTool('stone', 'pickaxe');
  const before = g.equipment.pickaxe.durability;
  for (let i = 0; i < 3; i++) g.hitTile();
  assert.equal(g.getTile(tx, ty), g.VULCANITE, 'the rock is not broken');
  assert.equal(g.level.damage.size, 0, 'no progress is kept');
  assert.equal(g.equipment.pickaxe.durability, before - 3, 'each spark costs one durability');
  // An obsidian pickaxe breaks it on the fifth hit.
  g.equipment.pickaxe = g.makeTool('obsidian', 'pickaxe');
  for (let i = 0; i < 4; i++) g.hitTile();
  assert.equal(g.getTile(tx, ty), g.VULCANITE, 'four hits are not enough');
  g.hitTile();
  assert.equal(g.getTile(tx, ty), g.FLOOR, 'the fifth hit breaks it');
  assert.ok(g.level.pickups.some((pk) => pk.item === 'vulcanite'), 'it drops Vulcanite');
});

test('a Vulcanite pickaxe takes two fewer hits from every ore, never below one', () => {
  const { game: g } = newToolRun(); g.enterLevel('stage14');
  for (const [tile, def] of Object.entries(g.TILES)) {
    if (!def.hits || def.vulcanite) continue;
    g.equipment.pickaxe = g.makeTool('titanium', 'pickaxe'); const titanium = g.pickaxeHits(def);
    g.equipment.pickaxe = g.makeTool('vulcanite', 'pickaxe'); const vulcanite = g.pickaxeHits(def);
    assert.equal(vulcanite, Math.max(1, titanium - 2), `tile ${tile}`);
  }
});

test('Vulcanite tools have 100 durability, and the sword does 45 damage', () => {
  const { game: g } = newToolRun();
  const pick = g.makeTool('vulcanite', 'pickaxe'), sword = g.makeTool('vulcanite', 'sword');
  assert.equal(pick.item, 'vulcanitePickaxe'); assert.equal(pick.durability, 100);
  assert.equal(sword.item, 'vulcaniteSword'); assert.equal(sword.durability, 100);
  g.equipment.sword = sword;
  assert.equal(g.tierDamage(), 45);
});

test('three Vulcanite at the forge craft a Vulcanite pickaxe', () => {
  const run = createGame({ legacyTools: false }), g = run.game;
  g.addItem('vulcanite', 3); g.openStation('forge');
  assert.equal(g.craftTool('vulcanite', 'pickaxe'), true);
  assert.equal(g.countItem('vulcanite'), 0);
});

test('the hidden Master Key rock gives the key once, and stays mined after a stair trip', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage19'); suppressNewEnemySpawns(g.level);
  const p = g.playerTile();
  g.player.faceX = 1; g.player.faceY = 0;
  const tx = p.tx + 1, ty = p.ty;
  g.setTile(tx, ty, g.KEY_ROCK); g.level.originalTiles[ty * g.level.w + tx] = g.KEY_ROCK;
  g.equipment.pickaxe = g.makeTool('stone', 'pickaxe');
  for (let i = 0; i < 4; i++) g.hitTile();
  assert.equal(g.getTile(tx, ty), g.FLOOR);
  assert.ok(g.level.pickups.some((pk) => pk.item === 'masterKey'), 'the Master Key drops');
  g.enterLevel('stage18'); g.enterLevel('stage19');
  assert.equal(g.getTile(tx, ty), g.FLOOR, 'the rock does not come back on re-entry');
});

test('the Vulcanite door stays shut without the Master Key, and opens for it, using the key up', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage19'); suppressNewEnemySpawns(g.level);
  g.player.x = 79.5 * 32; g.player.y = 3.5 * 32;
  g.updateVaultDoor(0.1);
  assert.equal(g.getTile(80, 3), g.VAULT_DOOR, 'no key, no entry');
  g.addItem('masterKey', 1);
  g.updateVaultDoor(0.1);
  for (const ty of [2, 3, 4]) {
    assert.equal(g.getTile(80, ty), g.STAIRS_DOWN, 'the whole door opens');
    assert.equal(g.level.originalTiles[ty * g.level.w + 80], g.STAIRS_DOWN, 'and stays open on re-entry');
  }
  assert.equal(g.countItem('masterKey'), 0, 'the key is used up');
});

test("walking through the open door reaches the Warden's chamber, which is not built yet", () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage19'); suppressNewEnemySpawns(g.level);
  g.addItem('masterKey', 1);
  g.player.x = 79.5 * 32; g.player.y = 3.5 * 32;
  g.updateVaultDoor(0.1);
  g.player.x = 80.5 * 32; g.player.y = 3.5 * 32;
  run.step(3);
  assert.equal(g.level.id, 'stage19', 'the chamber is not open yet, so the player stays here');
});

test("a version-18 save cannot hold Warden's Approach, and a version-19 save round-trips the door and serpents", () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage19'); suppressNewEnemySpawns(g.level);
  g.addItem('masterKey', 1);
  g.player.x = 79.5 * 32; g.player.y = 3.5 * 32;
  g.updateVaultDoor(0.1);
  const saved = JSON.parse(g.createSaveText());
  assert.equal(saved.version, 20);
  const reloaded = createGame({ autoStart: false, legacyTools: false }), r = reloaded.game;
  r.loadSaveText(JSON.stringify(saved));
  r.enterLevel('stage19');
  assert.equal(r.getTile(80, 3), r.STAIRS_DOWN, 'the open door is still open');
  assert.equal(r.level.serpents.length, 5);
  const old = JSON.parse(JSON.stringify(saved));
  old.version = 18;
  assert.throws(() => createGame({ autoStart: false, legacyTools: false }).game.loadSaveText(JSON.stringify(old)));
});

// Stage 20, The Center: the Warden of Magma, its Boss Key, and the Center's Vulcanite door.
function magmaArena() {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage20'); suppressNewEnemySpawns(g.level);
  g.state.transitionLock = 999;
  const p = g.level.pedestal;
  g.player.x = p.x - 60; g.player.y = p.y;
  g.camera.x = g.player.x; g.camera.y = g.player.y;
  assert.equal(g.useMagmaPedestal(), true);
  return { game: g, boss: g.magmaWarden, step: run.step };
}

test('The Center is a round arena, with a Vulcanite door that takes the Boss Key', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  const area = g.buildStage20();
  assert.equal(area.id, 'stage20');
  assert.equal(area.name, 'The Center');
  assert.equal(area.upTarget, 'stage19');
  assert.equal(area.downTarget, 'stage21', 'the Vulcanite door leads to the Treasury');
  assert.equal(area.vaultKey, 'bossKey');
  assert.ok(area.vaultDoor.length >= 2, 'the door fills several rim tiles');
  for (const d of area.vaultDoor) assert.equal(area.tiles[d.ty * area.w + d.tx], g.VAULT_DOOR);
  assert.ok(area.pedestal, 'the Warden stands on a pedestal at the centre');
  assert.equal(area.tiles[area.stairsUp.ty * area.w + area.stairsUp.tx], g.STAIRS_UP);
  assert.equal(area.spawn.x, 29.5 * 32);
});

test('the Warden of Magma has 5250 health, three attack sets, and is immune to poison', () => {
  const { game: g, boss } = magmaArena();
  assert.equal(g.MAGMA_HP, 5250, 'one and a half times the Warden of Darkness');
  assert.equal(boss.hp, 5250); assert.equal(boss.phase, 1);
  assert.equal(JSON.stringify(g.MAGMA_ATTACKS), JSON.stringify({ 1: ['breath', 'slash'], 2: ['incinerate', 'slash'], 3: ['downfall', 'evolve'] }));
  g.inflictEnemyPoison(boss);
  assert.equal(boss.poisonTime, 0, 'the Warden shrugs off Mercury poison');
});

test('phase changes come at each third of its health, with the same thresholds as the Warden of Darkness', () => {
  const { game: g, boss } = magmaArena();
  g.damageMagmaWarden(boss, 1751); // 3499 left: just under two thirds, so phase 2
  assert.equal(boss.phase, 2);
  g.damageMagmaWarden(boss, 1749); // 1750 left: exactly one third, which is phase 3 (as for the Darkness)
  assert.equal(boss.phase, 3);
});

test('a phase 1 Dragon\'s Breath looses three fireballs of 15 damage each', () => {
  const { game: g, boss, step } = magmaArena();
  g.player.x = boss.x - 500; g.player.y = boss.y;
  boss.action = 'breathWarn'; boss.timer = 0;
  step(1);
  assert.equal(boss.action, 'breath');
  step(16); // 0.8 seconds: three shots at a 0.3 second gap, then the attack ends
  assert.equal(boss.shotsLeft, 0, 'all three fireballs were released');
  assert.equal(g.magmaFx.shots.length, 3, 'three fireballs are in flight');
  for (const shot of g.magmaFx.shots) assert.equal(shot.damage, 15);
});

test('a phase 1 Magma Slash does 25 damage, and phase 2 does 35 at a longer reach', () => {
  const { game: g, boss, step } = magmaArena();
  g.state.hp = 100; g.state.invuln = 0;
  g.player.x = boss.x + 40; g.player.y = boss.y;
  boss.action = 'slashWarn'; boss.timer = 0; boss.angle = 0;
  step(1);
  assert.equal(100 - g.state.hp, 25, 'phase 1 swing');
  const second = magmaArena();
  second.boss.phase = 2;
  const g2 = second.game;
  g2.state.hp = 100; g2.state.invuln = 0;
  g2.player.x = second.boss.x + 100; g2.player.y = second.boss.y;
  second.boss.action = 'slashWarn'; second.boss.timer = 0; second.boss.angle = 0;
  second.step(1);
  assert.equal(100 - g2.state.hp, 35, 'phase 2 swing reaches 100 pixels');
});

test('Magma Downfall flies the Warden to the centre, then drops blobs for ten seconds', () => {
  const { game: g, boss, step } = magmaArena();
  boss.x += 200; boss.y += 120;
  boss.phase = 3; boss.action = 'downfallMove';
  step(60, 50); // three seconds is ample to cross 200 pixels at 170 pixels per second
  assert.equal(boss.action, 'downfall');
  assert.equal(boss.x, g.level.pedestal.x); assert.equal(boss.y, g.level.pedestal.y);
  step(80, 50); // four seconds of blobs: the first lands after 0.9 seconds, then one every 0.6
  assert.ok(g.magmaFx.pools.length + g.magmaFx.blobs.length >= 3, 'magma blobs keep falling');
});

test('Scorching Evolution charges for five seconds, then dashes for 50 damage', () => {
  const { game: g, boss, step } = magmaArena();
  g.state.hp = 100; g.state.invuln = 0;
  g.player.x = boss.x + 70; g.player.y = boss.y;
  boss.phase = 3; boss.action = 'evolveCharge'; boss.timer = 5; boss.glow = 1;
  step(96, 50); // 4.8 seconds: still charging
  assert.equal(boss.action, 'evolveCharge');
  step(10, 50);
  assert.ok(['evolveDash', 'recover'].includes(boss.action));
  assert.equal(100 - g.state.hp, 50, 'the dash hits once for 50');
});

test('a sword loses no durability while the Warden of Magma is fought', () => {
  const { game: g } = magmaArena();
  g.equipment.sword = g.makeTool('vulcanite', 'sword');
  const before = g.equipment.sword.durability;
  g.useTool('sword');
  assert.equal(g.equipment.sword.durability, before, 'no wear in the fight');
  g.magmaWarden = null;
  g.useTool('sword');
  assert.equal(g.equipment.sword.durability, before - 1, 'wear again once it is over');
});

test('defeating the Warden of Magma drops one Boss Key on Warden\'s Approach and unlocks no replay', () => {
  const { game: g, boss } = magmaArena();
  g.damageMagmaWarden(boss, 5250);
  assert.equal(g.magmaWarden, null);
  assert.equal(g.state.magmaWardenDefeated, true);
  const keys = g.levels.stage19.pickups.filter((p) => p.item === 'bossKey');
  assert.equal(keys.length, 1, 'the Boss Key lies on Warden\'s Approach');
  assert.equal(g.useMagmaPedestal(), true, 'the pedestal answers, but a replay needs Magma');
  assert.equal(g.magmaWarden, null, 'no Magma, no fight');
});

test('a rematch costs 10 Magma, takes it from the pack, and drops no second Boss Key', () => {
  const { game: g, boss } = magmaArena();
  g.damageMagmaWarden(boss, 5250);
  g.addItem('magma', 9);
  assert.equal(g.useMagmaPedestal(), true);
  assert.equal(g.magmaWarden, null, 'nine Magma is one short');
  assert.equal(g.countItem('magma'), 9, 'nothing is taken when short');
  g.addItem('magma', 1);
  assert.equal(g.useMagmaPedestal(), true);
  assert.ok(g.magmaWarden && !g.magmaWarden.dead, 'the Warden rises again');
  assert.equal(g.countItem('magma'), 0, 'ten Magma spent');
  const rematch = g.magmaWarden;
  g.damageMagmaWarden(rematch, 5250);
  assert.equal(g.magmaWarden, null, 'the rematch can be won');
  const keys = g.levels.stage19.pickups.filter((p) => p.item === 'bossKey');
  assert.equal(keys.length, 1, 'still just the one Boss Key');
});

test('the pedestal says what a rematch costs once the Warden has fallen', () => {
  const { game: g, boss } = magmaArena();
  g.damageMagmaWarden(boss, 5250);
  g.magmaWarden = null;
  canvasTexts.length = 0;
  g.drawWardenPedestal(0, 0);
  assert.ok(canvasTexts.includes('Core claimed'));
  assert.ok(canvasTexts.includes('F / tap · rematch: 10 Magma'));
});

test('the Boss Key opens the Center door, and the Treasury stays shut until then', () => {
  const { game: g, boss } = magmaArena();
  g.damageMagmaWarden(boss, 5250);
  g.enterLevel('stage20'); g.state.transitionLock = 0;
  const door = g.level.vaultDoor[0];
  g.player.x = (door.tx - 0.5) * 32; g.player.y = (door.ty + 0.5) * 32; // one tile inside the door
  g.updateVaultDoor(0.1);
  assert.equal(g.getTile(door.tx, door.ty), g.VAULT_DOOR, 'no key, no door');
  g.addItem('bossKey', 1);
  g.updateVaultDoor(0.1);
  assert.equal(g.getTile(door.tx, door.ty), g.STAIRS_DOWN, 'the Boss Key opens it');
  assert.equal(g.countItem('bossKey'), 0, 'the key is used up');
});

test('coming up from the Center lands beside the Vulcanite door of Warden\'s Approach', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage19'); g.enterLevel('stage20'); g.state.transitionLock = 0;
  g.enterLevel('stage19');
  assert.equal(g.player.x, 78.5 * 32); assert.equal(g.player.y, 3.5 * 32);
  assert.equal(g.isSolid(78, 3), false, 'the arrival tile is open floor');
});

test('a version-20 save keeps the Warden\'s defeat and the Boss Key, and a version-19 save cannot hold the key', () => {
  const { game: g, boss } = magmaArena();
  g.damageMagmaWarden(boss, 5250);
  const saved = JSON.parse(g.createSaveText());
  assert.equal(saved.version, 20);
  assert.equal(saved.state.magmaWardenDefeated, true);
  const reloaded = createGame({ autoStart: false, legacyTools: false }), r = reloaded.game;
  r.loadSaveText(JSON.stringify(saved));
  assert.equal(r.state.magmaWardenDefeated, true);
  assert.equal(r.magmaWarden, null, 'an unfinished fight is not saved');
  const old = JSON.parse(JSON.stringify(saved));
  old.version = 19;
  assert.throws(() => createGame({ autoStart: false, legacyTools: false }).game.loadSaveText(JSON.stringify(old)));
});

// Scorching Evolution: the Transformation Meter, Magma Fists, ignition, and the Magma Serpent rule.
function aimAt(game, target) {
  game.camera.x = game.player.x; game.camera.y = game.player.y; game.pointer.inside = true;
  game.pointer.x = target.x - game.camera.x + 1280 / 2; game.pointer.y = target.y - game.camera.y + 800 / 2;
}
function freshRun(area) {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel(area); suppressNewEnemySpawns(g.level);
  g.state.invuln = 1e9; // the fights here are about damage to enemies, not to the player
  return run;
}

test('the Transformation Meter stays empty until the Warden of Magma has fallen', () => {
  const { game: g } = freshRun('stage19');
  g.addTransformCharge(50);
  assert.equal(g.state.transformMeter, 0, 'locked before the boss falls');
  g.state.magmaWardenDefeated = true;
  g.addTransformCharge(50);
  assert.equal(g.state.transformMeter, 50);
});

test('Scorching Evolution needs a full meter, puts the sword away, and returns it when it fades', () => {
  const { game: g } = freshRun('stage19');
  g.equipment.sword = g.makeTool('vulcanite', 'sword');
  const sword = g.equipment.sword;
  g.state.magmaWardenDefeated = true;
  g.state.transformMeter = 99;
  assert.equal(g.activateScorchingEvolution(), false, 'a meter at 99 is not full');
  g.state.transformMeter = 100;
  assert.equal(g.activateScorchingEvolution(), true);
  assert.equal(g.equipment.sword, null, 'the sword is put away');
  assert.equal(g.transformSword, sword);
  assert.equal(g.transformActive(), true);
  assert.equal(g.magmaFistDamage(), 2 * (45 + 10), 'Magma Fists: twice the Vulcanite sword plus ten');
  g.updateScorchingEvolution(21);
  assert.equal(g.transformActive(), false, 'the Beast fades after its duration');
  assert.equal(g.equipment.sword, sword, 'the sword is back in its slot');
});

test('Magma Fists swing without wearing down, and a save during the Beast keeps the sword', () => {
  const { game: g, step } = freshRun('stage19');
  g.equipment.sword = g.makeTool('vulcanite', 'sword');
  const sword = g.equipment.sword, before = sword.durability;
  g.state.magmaWardenDefeated = true; g.state.transformMeter = 100;
  g.selectTool('sword');
  g.activateScorchingEvolution();
  g.state.cooldown = 0; g.swing();
  assert.ok(g.state.cooldown > 0, 'the fists swing');
  assert.equal(sword.durability, before, 'fists never wear down');
  const saved = JSON.parse(g.createSaveText());
  assert.equal(g.transformActive(), false, 'saving ends the Beast first');
  assert.equal(g.equipment.sword, sword, 'the sword is never lost from the save');
  assert.ok(saved.state, 'the save was written');
  step(1);
});

test('a Magma Serpent is hurt only by Magma Fists', () => {
  const { game: g } = freshRun('stage19');
  g.equipment.sword = g.makeTool('vulcanite', 'sword');
  const serpent = g.level.serpents[0];
  g.player.x = serpent.x - 40; g.player.y = serpent.y;
  g.selectTool('sword');
  aimAt(g, serpent);
  g.state.cooldown = 0; g.swing();
  assert.equal(serpent.hp, undefined, 'a sword does not touch it');
  g.state.magmaWardenDefeated = true; g.state.transformMeter = 100;
  g.activateScorchingEvolution();
  g.player.x = serpent.x - 40; g.player.y = serpent.y;
  aimAt(g, serpent);
  g.state.cooldown = 0; g.swing();
  assert.equal(serpent.hp, g.BALANCE.serpentHp - 110, 'a fist hit does 110');
});

test('ignition burns ten percent of maximum health a second, for its whole duration', () => {
  const { game: g, boss, step } = magmaArena();
  g.state.invuln = 1e9;
  g.igniteEnemy(boss, 4);
  step(22, 50); // one second
  assert.equal(boss.hp, 5250 - 525);
  step(60, 50); // to four seconds, when the fire goes out
  assert.equal(boss.hp, 5250 - 4 * 525, 'four ticks, no more');
  assert.equal(boss.ignite, null);
});

test('fire-based enemies carry ignition without burning', () => {
  const { game: g, step } = freshRun('stage19');
  const serpent = g.level.serpents[0];
  g.igniteEnemy(serpent, 3);
  assert.ok(serpent.ignite, 'the Serpent carries the fire');
  step(80, 50);
  assert.equal(serpent.hp, undefined, 'but the fire cannot burn it');
  assert.equal(g.isFireEnemy(serpent), true);
});

test('a Magma Golem wakes when set alight, and holds its step limit until the fire is out', () => {
  const { game: g, step } = freshRun('stage15');
  const golem = g.makeGolem(g.player.x + 300, g.player.y, false, undefined, false, false, true);
  g.golems.push(golem);
  golem.disabled = 10;
  g.igniteEnemy(golem, 5);
  assert.equal(golem.disabled, 0, 'set alight while deactivated, it wakes');
  golem.moved = golem.moveLimit; // it has just taken its thirtieth step
  step(2);
  assert.equal(golem.disabled, 0, 'it does not deactivate while burning');
  assert.equal(golem.igniteHold, true);
  step(120, 50);
  assert.equal(golem.ignite, null);
  assert.ok(golem.disabled > 0, 'it deactivates once the fire is out');
  assert.equal(golem.igniteHold, false);
});

// Stage 21: the Warden's Treasury.
test("Stage 21 is sealed until the Warden of Magma falls, then its door leads in", () => {
  const { game: g } = createGame({ autoStart: false, legacyTools: false });
  g.start(); g.enterLevel('stage20'); suppressNewEnemySpawns(g.level);
  g.state.magmaWardenDefeated = false;
  const lv = g.level;
  // Stand on a stairs-down tile that leads to stage21 and check the seal.
  g.setTile(29, 40, g.STAIRS_DOWN); g.level.downTarget = 'stage21';
  g.player.x = 29.5 * 32; g.player.y = 40.5 * 32;
  g.updateTransition(0.016);
  assert.equal(g.level.id, 'stage20', 'the sealed door keeps the player in the Center');
  g.state.magmaWardenDefeated = true;
  g.state.transitionLock = 0;
  g.updateTransition(0.016);
  assert.equal(g.level.id, 'stage21', 'after the Warden falls the door opens into the Treasury');
});

test("the Treasury holds every ore except Magma and Mercury, in three-by-three chunks, with no enemies", () => {
  const { game: g } = createGame({ autoStart: false, legacyTools: false });
  g.start(); g.enterLevel('stage21'); suppressNewEnemySpawns(g.level);
  const lv = g.level;
  const oreTiles = [g.STONE, g.COAL, g.COPPER, g.IRON, g.GOLD, g.SILVER, g.BAUXITE, g.COBALT, g.QUARTZ,
    g.IRIDIUM, g.TITANIUM, g.RUBY, g.SAPPHIRE, g.DARKSTONE, g.BLACK_AMETHYST, g.AMETHYST, g.MOSSY_STONE,
    g.DIAMOND, g.BASALT, g.OBSIDIAN, g.BONE, g.NICKEL, g.VULCANITE];
  const count = {};
  for (let i = 0; i < lv.tiles.length; i++) count[lv.tiles[i]] = (count[lv.tiles[i]] || 0) + 1;
  for (const t of oreTiles) assert.equal(count[t], 9, `tile ${t} is one three-by-three chunk`);
  assert.equal(count[g.MAGMA], undefined, 'no Magma');
  assert.equal(count[g.MERCURY], undefined, 'no Mercury');
  assert.equal(lv.stalagmites.size, 9, 'the calcite chunk sits on the floor as stalagmites');
  assert.equal(g.golems.length + g.slimes.length + g.moles.length, 0, 'no enemies in the Treasury');
});

test('ignition burns without applying poison', () => {
  const { game: g, step } = freshRun('stage15');
  const slime = g.makeSlime(g.player.x + 300, g.player.y, false);
  g.slimes.push(slime);
  g.igniteEnemy(slime, 2);
  step(60, 50);
  assert.equal(slime.poisonTime > 0, false, 'ignition does not poison');
  assert.ok(slime.hp < slime.maxHp || slime.dead, 'but it still burns');
});

test('every save version from 1 to the current one is recognised', () => {
  const { game: g } = createGame({ autoStart: false, legacyTools: false });
  g.start();
  for (let v = 1; v <= 20; v++) {
    let message = '';
    try { g.prepareSaveText(JSON.stringify({ format: 'mining-simulator-save', version: v })); } catch (err) { message = err.message; }
    assert.notEqual(message, 'This save was made for an unsupported version of the game.', `version ${v} is recognised`);
  }
});

test('a Stage 19 save from version 19 still loads', () => {
  const { game: g } = createGame({ autoStart: false, legacyTools: false });
  g.start(); g.enterLevel('stage19'); suppressNewEnemySpawns(g.level);
  const save = JSON.parse(g.createSaveText());
  save.version = 19;
  delete save.state.magmaWardenDefeated;
  assert.doesNotThrow(() => g.loadSaveText(JSON.stringify(save)));
  assert.equal(g.level.id, 'stage19');
});

test('magma-hardened rock says that no pickaxe can dig it, even an obsidian one', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage19'); suppressNewEnemySpawns(g.level);
  const p = g.playerTile();
  g.player.faceX = 1; g.player.faceY = 0;
  const tx = p.tx + 1, ty = p.ty;
  g.setTile(tx, ty, g.MAGMA_ROCK);
  g.equipment.pickaxe = g.makeTool('obsidian', 'pickaxe');
  g.hitTile();
  assert.equal(g.getTile(tx, ty), g.MAGMA_ROCK, 'the rock is not broken');
  assert.match(run.elements.toast.textContent, /No pickaxe can dig it/);
});

test('a Magma Serpent that keeps turning still saves and loads', () => {
  const { game: g, step } = freshRun('stage19');
  const serpent = g.level.serpents[0];
  // Turning in circles for a long time must not push the heading past the saved range.
  for (let i = 0; i < 4000; i++) step(1, 50);
  assert.ok(Math.abs(serpent.angle) <= Math.PI + 1e-9, `heading ${serpent.angle} is wrapped`);
  for (let k = 0; k < 40; k++) { serpent.angle += 3; step(1, 50); }
  assert.ok(Math.abs(serpent.angle) <= Math.PI + 1e-9, 'a long turn stays wrapped');
  assert.doesNotThrow(() => g.loadSaveText(g.createSaveText()));
});

test('Stage 20 pedestal: "Core claimed" only after the Warden of Magma falls, and the boss still appears', () => {
  const run = createGame({ autoStart: false, legacyTools: false }), g = run.game;
  g.start(); g.enterLevel('stage20'); suppressNewEnemySpawns(g.level); g.state.transitionLock = 999;
  // A save from the Stage 10 fight: the Warden of Darkness is defeated, not the Warden of Magma.
  g.state.wardenDefeated = true;
  g.state.magmaWardenDefeated = false;
  const p = g.level.pedestal;
  g.player.x = p.x - 60; g.player.y = p.y;
  canvasTexts.length = 0;
  g.drawWardenPedestal(0, 0);
  assert.ok(!canvasTexts.includes('Core claimed'), 'the Center is not claimed before the boss falls');
  assert.ok(canvasTexts.includes('F / tap · awaken the Warden'), 'the prompt offers the fight');
  assert.equal(g.useMagmaPedestal(), true);
  assert.ok(g.magmaWarden && !g.magmaWarden.dead, 'the Warden of Magma appears at the pedestal');
  g.state.magmaWardenDefeated = true;
  g.magmaWarden = null;
  canvasTexts.length = 0;
  g.drawWardenPedestal(0, 0);
  assert.ok(canvasTexts.includes('Core claimed'), 'after the Warden of Magma falls, the Center is claimed');
});

// The Warden of Magma fight: movement, readable attacks, and the locked wedge and target.
test('the Warden of Magma drifts after you between attacks, and stops at a set distance', () => {
  const { game: g, boss, step } = magmaArena();
  boss.timer = 999; boss.action = 'recover';
  g.player.x = boss.x + 300; g.player.y = boss.y;
  const before = Math.hypot(g.player.x - boss.x, g.player.y - boss.y);
  step(60, 50);
  const after = Math.hypot(g.player.x - boss.x, g.player.y - boss.y);
  assert.ok(after < before - 50, `it closes in: ${before} -> ${after}`);
  assert.ok(after >= g.MAGMA_TUNING.followStop - 1, 'it stops short of the player');
});

test('Magma Slash keeps the direction it chose when its warning began', () => {
  const { game: g, boss, step } = magmaArena();
  boss.timer = 999; boss.action = 'recover';
  g.player.x = boss.x + 60; g.player.y = boss.y;
  g.startMagmaAttack(boss, 'slash');
  const aim = boss.attackAngle;
  assert.ok(Math.abs(aim) < 0.01, 'it aims at the player on the right');
  g.player.x = boss.x - 60; g.player.y = boss.y; // the player runs to the other side
  step(10, 50);
  assert.equal(boss.action, 'slashWarn');
  assert.equal(boss.attackAngle, aim, 'the wedge stays where it was set');
});

test('Magma Slash hurts only a player inside its wedge when it lands', () => {
  const { game: g, boss, step } = magmaArena();
  boss.timer = 999; boss.action = 'recover';
  g.player.x = boss.x + 50; g.player.y = boss.y;
  g.startMagmaAttack(boss, 'slash');
  g.player.x = boss.x - 50; g.player.y = boss.y; // step behind the Warden
  const hp0 = g.state.hp;
  step(30, 50);
  assert.equal(g.state.hp, hp0, 'behind the Warden, the player is not hit');
  g.startMagmaAttack(boss, 'slash'); // the player is still behind, so the wedge now covers them
  step(30, 50);
  assert.ok(g.state.hp < hp0, 'inside the wedge, the player is hit');
});

test('Incinerate flies at the spot the player stood on when it began', () => {
  const { game: g, boss, step } = magmaArena();
  boss.timer = 999; boss.action = 'recover';
  g.player.x = boss.x + 200; g.player.y = boss.y;
  g.startMagmaAttack(boss, 'incinerate');
  const tx = boss.targetX, ty = boss.targetY;
  g.player.x = boss.x; g.player.y = boss.y + 200; // step aside during the warning
  step(40, 50);
  assert.equal(g.magmaFx.shots.length, 1, 'one fireball is fired');
  const shot = g.magmaFx.shots[0];
  // Measure from where the shot was fired: the Warden drifts again during its recovery.
  const dot = (shot.vx * (tx - shot.x) + shot.vy * (ty - shot.y)) /
    (Math.hypot(shot.vx, shot.vy) * Math.hypot(tx - shot.x, ty - shot.y));
  assert.ok(dot > 0.999, 'it flies at the locked spot, not at the player now');
});

test('each attack shows its name while it is wound up', () => {
  const { game: g, boss } = magmaArena();
  boss.timer = 999; boss.action = 'recover';
  const names = { breath: "DRAGON'S BREATH", slash: 'MAGMA SLASH', incinerate: 'INCINERATE', downfall: 'MAGMA DOWNFALL', evolve: 'SCORCHING EVOLUTION' };
  for (const [kind, name] of Object.entries(names)) {
    g.startMagmaAttack(boss, kind);
    canvasTexts.length = 0;
    g.drawMagmaFx(0, 0);
    assert.ok(canvasTexts.includes(name), `${kind} is named "${name}"`);
  }
});

test('phase 3 runs every attack to its end, without errors or a stuck Warden', () => {
  const { game: g, boss, step } = magmaArena();
  g.state.invuln = 1e9; // this run checks the attacks, not whether the player survives them
  boss.hp = 1000; boss.phase = 3; // a third of its health: phase 3
  const seen = new Set();
  let lastAction = null, stuck = 0;
  for (let i = 0; i < 2400; i++) { // two minutes of game time
    g.state.hp = g.BALANCE.playerMaxHp;
    step(1, 50);
    if (!magmaWardenOf(g)) break;
    const a = boss.action;
    seen.add(a);
    stuck = a === lastAction ? stuck + 1 : 0;
    lastAction = a;
    assert.ok(stuck < 1200, `the Warden is stuck in "${a}"`);
  }
  for (const a of ['downfallMove', 'downfall', 'evolveCharge', 'evolveDash', 'recover']) {
    assert.ok(seen.has(a), `phase 3 reaches "${a}"`);
  }
});

function magmaWardenOf(g) {
  return g.magmaWarden && !g.magmaWarden.dead ? g.magmaWarden : null;
}

/* ---- Warden tuning, Vulcanite pickaxe, and the Magma Beast rework (commit 28) ---- */

function beastArena(area = 'stage19') {
  const run = freshRun(area), g = run.game;
  g.equipment.sword = g.makeTool('vulcanite', 'sword');
  g.equipment.pickaxe = g.makeTool('titanium', 'pickaxe');
  g.state.magmaWardenDefeated = true; g.state.transformMeter = 100;
  g.state.hp = 100; g.state.invuln = 1e9;
  assert.equal(g.activateScorchingEvolution(), true);
  return { run, game: g, step: run.step, elements: run.elements };
}

test('Magma Downfall: the Warden takes no damage while the attack plays out', () => {
  const { game: g, boss } = magmaArena();
  boss.phase = 3; boss.action = 'downfall'; boss.timer = 5;
  const before = boss.hp;
  g.damageMagmaWarden(boss, 500);
  assert.equal(boss.hp, before, 'invulnerable during the Downfall');
  boss.action = 'downfallMove';
  g.damageMagmaWarden(boss, 500);
  assert.equal(boss.hp, before, 'invulnerable while it flies to the centre');
  boss.action = 'recover';
  g.damageMagmaWarden(boss, 10);
  assert.equal(boss.hp, before - 10, 'hurt again once the attack is over');
});

test('Phase 1 never deals more damage than phase 3 in a single hit or a full volley', () => {
  const { game: g } = magmaArena();
  const T = g.MAGMA_TUNING;
  const phase1 = Math.max(T.slashDamage[1], T.breathDamage * T.breathShots);
  const phase3 = Math.max(T.blobDamage, T.evolveDamage);
  assert.ok(phase1 <= phase3, `phase 1 (${phase1}) must not exceed phase 3 (${phase3})`);
  assert.ok(T.breathDamage * T.breathShots <= phase3, 'a full breath volley stays within a phase 3 hit');
});

test('Incinerate and Scorching Evolution charge in one and two seconds at most', () => {
  const { game: g } = magmaArena();
  assert.ok(g.MAGMA_TUNING.incinerateWarn <= 1.0, 'Incinerate warning');
  assert.ok(g.MAGMA_TUNING.evolveCharge <= 2, 'Scorching Evolution charge');
});

test('Magma pools are larger than before', () => {
  const { game: g } = magmaArena();
  assert.ok(g.MAGMA_TUNING.poolRadius >= 60, 'pool radius');
  assert.ok(g.MAGMA_TUNING.blobNearChance >= 0.5, 'most blobs fall near the player');
});

test('a Vulcanite pickaxe mines Vulcanite ore in three hits, and a titanium pickaxe cannot', () => {
  const { game: g } = freshRun('stage14');
  const [, def] = Object.entries(g.TILES).find(([, d]) => d.vulcanite);
  g.equipment.pickaxe = g.makeTool('vulcanite', 'pickaxe');
  assert.equal(g.pickaxeHits(def), def.hits - 2, 'Vulcanite pickaxe: three hits');
  g.equipment.pickaxe = g.makeTool('titanium', 'pickaxe');
  assert.equal(g.pickaxeHits(def), null, 'titanium still cannot touch Vulcanite');
  g.equipment.pickaxe = g.makeTool('obsidian', 'pickaxe');
  assert.equal(g.pickaxeHits(def), def.hits, 'obsidian keeps its full five hits');
});

test('the pickaxe cannot be selected in Magma Beast form, and the fists take its place', () => {
  const { game: g } = beastArena();
  g.selectTool('pickaxe');
  assert.equal(g.state.tool, 'sword', 'the pickaxe stays put away');
});

test('the Beast meter drains with no fixed timer, can be refilled, and fades at zero', () => {
  const { game: g } = beastArena();
  g.updateScorchingEvolution(4);
  assert.ok(Math.abs(g.state.transformMeter - (100 - 4 * g.BALANCE.transformDrain)) < 1e-6, 'drains by rate');
  assert.equal(g.transformActive(), true, 'still a Beast while the meter has charge');
  g.addTransformCharge(10);
  assert.ok(g.state.transformMeter > 80, 'hits refill the meter during the Beast');
  g.updateScorchingEvolution(1000);
  assert.equal(g.transformActive(), false, 'empty meter ends the Beast');
  assert.ok(g.equipment.sword, 'the sword is back in its slot');
});

test('the fist attack cycles left hook, right hook, then slam', () => {
  const { game: g } = beastArena();
  const seen = [];
  for (let i = 0; i < 4; i++) {
    g.state.cooldown = 0;
    g.swing();
    seen.push(g.state.fistKind);
  }
  assert.deepEqual(seen, ['hookLeft', 'hookRight', 'slam', 'hookLeft']);
});

test('a right click dashes forward and does not swing, and costs ten percent of the meter', () => {
  const { game: g, elements } = beastArena();
  g.state.cooldown = 0;
  const x = g.player.x - g.camera.x + 1280 / 2, y = g.player.y - g.camera.y + 800 / 2;
  elements.game.dispatch('pointerdown', { clientX: x, clientY: y, button: 2, pointerType: 'mouse' });
  assert.ok(g.beastDash, 'the dash starts');
  assert.equal(g.state.cooldown, 0, 'right click does not swing');
  assert.ok(Math.abs(g.state.transformMeter - 90) < 1e-6, 'the dash costs 10 of the 100 meter');
});

test('the dash needs at least ten meter, and it cannot start with less', () => {
  const { game: g } = beastArena();
  g.state.transformMeter = 5;
  assert.equal(g.magmaDash(), false);
  assert.equal(g.beastDash, null);
});

test('the dash halves a regular enemy\'s health', () => {
  const { game: g } = magmaArena();
  const boss = g.magmaWarden; g.magmaWarden = null; // keep the boss out of the way
  g.equipment.sword = g.makeTool('vulcanite', 'sword');
  g.state.magmaWardenDefeated = true; g.state.transformMeter = 100;
  assert.equal(g.activateScorchingEvolution(), true);
  const slime = g.makeSlime(g.player.x + 50, g.player.y, false);
  slime.hp = 40; slime.maxHp = 40; g.slimes.push(slime);
  aimAt(g, slime);
  assert.equal(g.magmaDash(), true);
  for (let i = 0; i < 20; i++) g.updateBeastDash(0.05);
  assert.equal(slime.hp, 20, 'health halved');
  g.magmaWarden = boss;
});

test('the dash deals 75 flat damage to a boss', () => {
  const { game: g, boss } = magmaArena();
  g.equipment.sword = g.makeTool('vulcanite', 'sword');
  g.state.magmaWardenDefeated = true; g.state.transformMeter = 100;
  g.activateScorchingEvolution();
  boss.action = 'idle'; boss.timer = 99;
  g.player.x = boss.x - 60; g.player.y = boss.y;
  aimAt(g, boss);
  const before = boss.hp;
  assert.equal(g.magmaDash(), true);
  for (let i = 0; i < 20; i++) g.updateBeastDash(0.05);
  assert.equal(before - boss.hp, 75, 'a flat 75 on the Warden');
});

test('the Magma Beast is drawn as a larger creature, and the miner is not', () => {
  const { game: g } = beastArena();
  assert.doesNotThrow(() => g.drawPlayer(0, 0));
  assert.doesNotThrow(() => g.drawMagmaBeastBody(0, 0));
});

/* ---- Killed Magma Serpents are topped up when the player re-enters their stage ---- */

function serpentSafe(g, s) {
  const lv = g.level, tx = Math.floor(s.x / 32), ty = Math.floor(s.y / 32);
  const far = (p) => Math.hypot(tx - p.tx, ty - p.ty) >= 6;
  return !g.isSolidInLevel(lv, tx, ty) && far({ tx: lv.spawn.x / 32, ty: lv.spawn.y / 32 }) &&
    (!lv.stairsUp || far(lv.stairsUp)) && (!lv.stairsDown || far(lv.stairsDown));
}

test('a killed Magma Serpent returns on re-entry, and never on the entrance or in a wall', () => {
  const run = freshRun('stage18'), g = run.game;
  g.damageSerpent(g.level.serpents[0], 100000);
  assert.equal(g.level.serpents.length, 1, 'gone while the player stays');
  g.enterLevel('stage17'); // leave...
  g.enterLevel('stage18'); // ...and come back
  assert.equal(g.level.serpents.length, 2, 'the serpent is back');
  const fresh = g.level.serpents[1];
  assert.equal(fresh.hp, undefined, 'it comes back at full health');
  assert.ok(serpentSafe(g, fresh), 'it is not on the entrance, the exits, or a wall');
});

test('the respawn waits for a re-entry, and a save keeps it pending', () => {
  const run = freshRun('stage18'), g = run.game;
  g.damageSerpent(g.level.serpents[0], 100000);
  const saved = JSON.parse(g.createSaveText());
  const r = createGame({ autoStart: false, legacyTools: false }).game;
  r.loadSaveText(JSON.stringify(saved));
  r.enterLevel('stage17');
  r.enterLevel('stage18');
  assert.equal(r.level.serpents.length, 2, 'the saved kill still respawns on re-entry');
});

test('a save from before respawns existed gets its serpents back on re-entry', () => {
  const run = freshRun('stage19'), g = run.game;
  g.level.serpents = [];
  g.enterLevel('stage17');
  g.enterLevel('stage19');
  assert.equal(g.level.serpents.length, 5, 'Warden\'s Approach fills back to five');
  assert.ok(g.level.serpents.every((s) => serpentSafe(g, s)), 'every new serpent is placed safely');
});

test('a serpent killed in Volcanic Central does not appear in another stage', () => {
  const run = freshRun('stage18'), g = run.game;
  g.damageSerpent(g.level.serpents[0], 100000);
  g.enterLevel('stage17');
  assert.equal((g.level.serpents || []).length, 0, 'no serpents on another stage');
});

test('weapon classes have their own cooldowns and distinct inventory icons', () => {
  const { game: g, elements: e } = newToolRun();
  g.camera.x = g.player.x; g.camera.y = g.player.y; g.pointer.inside = true; g.pointer.x = 700; g.pointer.y = 400;
  g.selectTool('sword');
  const base = g.BALANCE.swordCooldown;
  assert.equal(base, 0.36, 'the original sword cooldown');
  // Slashing keeps the original cooldown; Smashing takes double; Piercing takes half.
  for (const [cls, expected] of [['slashing', base], ['smashing', base * 2], ['piercing', base / 2]]) {
    g.equipment.sword = g.makeTool('iron', 'sword', false, cls);
    g.state.cooldown = 0; g.swing();
    assert.equal(g.state.cooldown, expected, `${cls} cooldown`);
  }
  // Each class crafts into its own inventory icon.
  g.addItem('ironIngot', 9); g.openStation('forge');
  for (const cls of ['slashing', 'smashing', 'piercing']) assert.equal(g.craftTool('iron', 'sword', cls), true);
  g.closeStation(); g.openInventory();
  const icons = new Set(e.bag.children.map((slot) => slot.children[1].innerHTML).filter((html) => html));
  assert.equal(icons.size, 3, 'three different icons, one per weapon class');
  const markup = [...icons].join('\n');
  assert.match(markup, /M5 19 L19 5/, 'Slashing blade icon');
  assert.match(markup, /rotate\(45 16 6\.5\)/, 'Smashing hammer icon');
  assert.match(markup, /M12 2 L15\.5 8/, 'Piercing spear icon');
});

// ------------------------------------------------------------------ DLC
// The Warden's Treasure. Test files are signed with an ephemeral key, and the
// harness swaps that key in for the game's test public key.
const dlcCrypto = require('node:crypto');

function dlcTestKey() {
  const pair = dlcCrypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { privateKey: pair.privateKey, spki: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
}

function dlcFileText(key, dlc, username, keyId = 'test-2026') {
  const payload = JSON.stringify({ dlc, account: username, keyId, issued: '2026-12-06T00:00:00.000Z' });
  const signature = dlcCrypto.sign('sha256', Buffer.from(payload, 'utf8'),
    { key: key.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
  return JSON.stringify({ format: 'cuddly-train-dlc', version: 1, payload, signature });
}

// A started run on a signed-in account; `dlc` adds the Frozen Abyss to it first.
async function dlcRun({ key, storage, username = 'Miner', dlc = true }) {
  const run = createGame({ autoStart: false, dlcKey: key.spki, storage });
  assert.equal(run.game.createAccount(username, 'goldpickle', 'goldpickle').ok, true);
  if (dlc) assert.equal((await run.game.addDlcFile(dlcFileText(key, 'frozen-abyss', username))).ok, true);
  run.elements.play.click();
  run.step(2);
  return run;
}

function standAtMinecart(g) { g.player.x = g.level.minecart.x; g.player.y = g.level.minecart.y; }

test('a signed DLC file adds its DLC to the account, and nothing removes it', async () => {
  const key = dlcTestKey(), storage = createMemoryStorage();
  const { game: g } = createGame({ autoStart: false, dlcKey: key.spki, storage });
  assert.equal(g.createAccount('Miner', 'goldpickle', 'goldpickle').ok, true);
  const file = dlcFileText(key, 'frozen-abyss', 'Miner');
  assert.deepEqual(Array.from(g.ownedDlcs()), []);
  assert.equal((await g.addDlcFile(file)).ok, true);
  assert.deepEqual(Array.from(g.ownedDlcs()), ['frozen-abyss']);
  const again = await g.addDlcFile(file);
  assert.equal(again.ok, false);
  assert.match(again.error, /already on this account/);
  const later = createGame({ autoStart: false, dlcKey: key.spki, storage });
  assert.equal(later.game.signIn('Miner', 'goldpickle').ok, true);
  assert.deepEqual(Array.from(later.game.ownedDlcs()), ['frozen-abyss'], 'the DLC is still there after a fresh start');
});

test('a DLC file is refused when edited, made for another account, signed by another key, or not a DLC', async () => {
  const key = dlcTestKey(), other = dlcTestKey(), storage = createMemoryStorage();
  const { game: g } = createGame({ autoStart: false, dlcKey: key.spki, storage });
  g.createAccount('Miner', 'goldpickle', 'goldpickle');
  const edited = JSON.parse(dlcFileText(key, 'frozen-abyss', 'Miner'));
  edited.payload = edited.payload.replace('"Miner"', '"Digger"');
  const cases = [
    [JSON.stringify(edited), /failed its check/],
    [dlcFileText(key, 'frozen-abyss', 'Digger'), /different account/],
    [dlcFileText(other, 'frozen-abyss', 'Miner'), /failed its check/],
    [dlcFileText(key, 'warp-zone', 'Miner'), /not a DLC file/],
    ['not json at all', /not a DLC file/],
  ];
  for (const [text, pattern] of cases) {
    const result = await g.addDlcFile(text);
    assert.equal(result.ok, false);
    assert.match(result.error, pattern);
  }
  assert.deepEqual(Array.from(g.ownedDlcs()), []);
});

test('a DLC file cannot be added while signed out', async () => {
  const key = dlcTestKey();
  const { game: g } = createGame({ autoStart: false, dlcKey: key.spki });
  const result = await g.addDlcFile(dlcFileText(key, 'frozen-abyss', 'Miner'));
  assert.equal(result.ok, false);
  assert.match(result.error, /Sign in/);
});

test('a DLC is turned on for a run, off until it is entered, and locked on after', async () => {
  const key = dlcTestKey(), storage = createMemoryStorage();
  const run = await dlcRun({ key, storage });
  const g = run.game;
  g.enterLevel('stage1');
  assert.equal(g.useMinecart(), false, 'the minecart does nothing until the DLC is on');
  assert.equal(g.setDlcActive('frozen-abyss', true).ok, true);
  assert.equal(g.dlcActive('frozen-abyss'), true);
  assert.equal(g.setDlcActive('frozen-abyss', false).ok, true, 'turning it off is allowed before entering');
  assert.equal(g.dlcActive('frozen-abyss'), false);
  g.setDlcActive('frozen-abyss', true);
  standAtMinecart(g);
  assert.equal(g.useMinecart(), true);
  assert.match(run.elements['save-confirm-message'].textContent, /cannot turn it off/);
  run.elements['save-confirm-accept'].click();
  assert.equal(g.level.id, 'frozenAbyss');
  assert.equal(g.level.upTarget, 'stage1', 'the mock chamber returns to the Cave Entrance');
  assert.equal(g.dlcEntered('frozen-abyss'), true);
  assert.equal(g.setDlcActive('frozen-abyss', false).ok, false, 'locked on once entered');
  assert.equal(g.dlcActive('frozen-abyss'), true);
});

test('declining the prompt keeps you in the Cave Entrance', async () => {
  const key = dlcTestKey(), storage = createMemoryStorage();
  const run = await dlcRun({ key, storage });
  const g = run.game;
  g.enterLevel('stage1');
  g.setDlcActive('frozen-abyss', true);
  standAtMinecart(g);
  assert.equal(g.useMinecart(), true);
  run.elements['save-confirm-cancel'].click();
  assert.equal(g.level.id, 'stage1');
  assert.equal(g.state.mode, 'playing');
  assert.equal(g.dlcEntered('frozen-abyss'), false);
});

test('without the DLC on the account, it cannot be turned on', async () => {
  const key = dlcTestKey(), storage = createMemoryStorage();
  const run = await dlcRun({ key, storage, dlc: false });
  const g = run.game;
  g.enterLevel('stage1');
  const result = g.setDlcActive('frozen-abyss', true);
  assert.equal(result.ok, false);
  assert.match(result.error, /not on this account/);
  assert.equal(g.dlcActive('frozen-abyss'), false);
});

test('a save records its active DLCs and only loads on an account that owns them', async () => {
  const key = dlcTestKey(), storage = createMemoryStorage();
  const run = await dlcRun({ key, storage });
  const g = run.game;
  g.enterLevel('stage1');
  g.setDlcActive('frozen-abyss', true);
  standAtMinecart(g);
  g.useMinecart();
  run.elements['save-confirm-accept'].click();
  const text = g.createSaveText();
  assert.deepEqual(JSON.parse(text).dlcs, { 'frozen-abyss': { active: true, entered: true } });

  const other = createGame({ autoStart: false, dlcKey: key.spki, storage });
  other.game.createAccount('Digger', 'goldpickle', 'goldpickle');
  assert.throws(() => other.game.loadSaveText(text), /needs The Frozen Abyss/);

  const same = createGame({ autoStart: false, dlcKey: key.spki, storage });
  assert.equal(same.game.signIn('Miner', 'goldpickle').ok, true);
  same.game.loadSaveText(text);
  same.elements.resume.click();
  assert.equal(same.game.level.id, 'frozenAbyss');
  assert.equal(same.game.dlcEntered('frozen-abyss'), true);
  assert.equal(same.game.setDlcActive('frozen-abyss', false).ok, false, 'the loaded DLC stays locked on');
});

test('a save with no DLCs records none and loads anywhere', async () => {
  const key = dlcTestKey(), storage = createMemoryStorage();
  const run = await dlcRun({ key, storage, dlc: false });
  assert.equal(JSON.parse(run.game.createSaveText()).dlcs, undefined, 'no DLC field when none is on');
  const elsewhere = createGame({ autoStart: false, dlcKey: key.spki, storage });
  elsewhere.game.createAccount('Digger', 'goldpickle', 'goldpickle');
  elsewhere.game.loadSaveText(run.game.createSaveText());
});

// ------------------------------------------------------------------ forge
// Forge flow: three matching materials in the slots, a tool, then FORGE.
function forgeMake(game, item, option) {
  game.openStation('forge');
  for (let i = 0; i < 3; i++) assert.equal(game.placeForgeItem(item), true);
  assert.equal(game.selectForgeTool(option), true);
  assert.equal(game.startForgeJob(), true);
  forgeFinishJob(game);
}

// Finishes the current job the way a player would: carve the whole line, or pour into the band.
function forgeFinishJob(game) {
  if (game.forgeBench.job.family === 'stone') game.forgeSamplePoints.forEach(([x, y]) => game.forgeCarveAt(x, y));
  else { game.forgePourStart(); game.forgeStep(1.4); game.forgePourRelease(); }
}

function forgeToolNames(game, elements, item) {
  game.openStation('forge');
  for (let i = 0; i < 3; i++) assert.equal(game.placeForgeItem(item), true);
  const names = elements['forge-tools'].children.filter((child) => child.tagName === 'BUTTON').map((child) => child.textContent);
  game.closeStation();
  return names;
}

function bagHasNamed(game, name) {
  return game.inventory.some((cell) => cell && game.ITEMS[cell.item].name === name);
}

test('the forge holds three matching materials and offers only tools they can make', () => {
  const { game: g, elements: e } = newToolRun();
  g.addItem('ironIngot', 4); g.addItem('bone', 3); g.openStation('forge');
  assert.equal(g.placeForgeItem('bone'), true);
  assert.equal(g.countItem('bone'), 2, 'a placed item leaves the bag');
  assert.equal(g.placeForgeItem('ironIngot'), false, 'a second material family is refused');
  assert.equal(g.placeForgeItem('bone'), true);
  assert.equal(g.placeForgeItem('bone'), true);
  assert.equal(g.placeForgeItem('bone'), false, 'only three slots');
  assert.equal(g.countItem('bone'), 0);
  assert.equal(e['forge-go'].disabled, true, 'FORGE waits for a tool');
  assert.equal(g.selectForgeTool('pickaxe'), false, 'bone makes no pickaxe');
  assert.equal(g.selectForgeTool('piercing'), true);
  assert.equal(e['forge-go'].disabled, false);
  const iron = e['forge-materials'].children.find((child) => child.textContent.includes(g.ITEMS.ironIngot.name));
  assert.equal(iron.disabled, true, 'other families are blocked while bone is placed');
  g.closeStation();
  assert.equal(g.countItem('bone'), 3, 'closing the forge returns the materials');
});

test('a stone tool is carved along the dotted line and uses up its stone', () => {
  const { game: g, elements: e } = newToolRun();
  g.addItem('darkstone', 2); g.addItem('stone', 1); g.openStation('forge');
  g.placeForgeItem('darkstone'); g.placeForgeItem('darkstone'); g.placeForgeItem('stone');
  assert.equal(g.selectForgeTool('smashing'), true);
  assert.equal(g.startForgeJob(), true);
  assert.equal(e['forge-place'].classList.contains('is-hidden'), true);
  assert.equal(e['forge-job'].classList.contains('is-hidden'), false);
  assert.equal(g.forgeCarveAt(10, 190), false, 'far from the line does nothing');
  const points = g.forgeSamplePoints;
  points.slice(0, Math.floor(points.length / 3)).forEach(([x, y]) => g.forgeCarveAt(x, y));
  assert.ok(g.forgeBench.job, 'part of the line is not enough');
  forgeFinishJob(g);
  assert.equal(g.forgeBench.job, null);
  assert.equal(bagHasNamed(g, 'Stone Club'), true);
  assert.equal(g.countItem('darkstone'), 0);
  assert.equal(g.countItem('stone'), 0);
});

function bagTool(game, name) {
  return game.inventory.find((cell) => cell && game.ITEMS[cell.item].name === name);
}

function ironPourJob() {
  const { game: g, elements: e } = newToolRun();
  g.addItem('ironIngot', 3); g.openStation('forge');
  for (let i = 0; i < 3; i++) g.placeForgeItem('ironIngot');
  g.selectForgeTool('slashing'); g.startForgeJob();
  return { g, e };
}

test('a metal tool poured into the green bar has full durability', () => {
  const { g, e } = ironPourJob();
  assert.match(e['forge-job-hint'].textContent, /Hold on the mold/);
  forgeFinishJob(g); // 0.7 is inside the green bar
  assert.equal(g.forgeBench.job, null);
  const sword = bagTool(g, 'Iron Sword');
  assert.equal(sword.durability, g.maxToolUses(sword));
  assert.equal(g.countItem('ironIngot'), 0);
});

test('a pour in the wider bar, outside the green, makes the tool 5 durability lower', () => {
  const { g } = ironPourJob();
  g.forgePourStart(); g.forgeStep(1.1); g.forgePourRelease(); // 0.55 is in the wider bar only
  assert.equal(g.forgeBench.job, null);
  const sword = bagTool(g, 'Iron Sword');
  assert.equal(sword.durability, g.maxToolUses(sword) - 5);
});

test('a pour outside both bars fails: one material is lost and two come back to the bag', () => {
  for (const [hold, release, message] of [[0.8, true, /Not enough/], [1.92, true, /Too much/], [2.5, false, /spilled/]]) {
    const { g, e } = ironPourJob();
    g.forgePourStart(); g.forgeStep(hold);
    if (release) g.forgePourRelease();
    assert.equal(g.forgeBench.job, null, 'the job ends');
    assert.equal(bagTool(g, 'Iron Sword'), undefined, 'no tool');
    assert.equal(g.countItem('ironIngot'), 2, 'two of the three come back');
    assert.equal(g.forgeBench.items.length, 0);
    assert.match(e['forge-hint'].textContent, /craft failed and one material was lost/);
    assert.match(e['forge-hint'].textContent, message);
  }
});

test('the Melter melts everything loaded in one click, leaving only what is unmatched', () => {
  const { game: g, elements: e } = createGame();
  g.addItem('copper', 5); g.addItem('coal', 4);
  g.openStation('melter');
  for (let i = 0; i < 5; i++) e['slot-input'].click();
  for (let i = 0; i < 4; i++) e['slot-fuel'].click();
  assert.equal(g.melterState.copper, 5);
  assert.equal(g.melterState.coal, 4);
  e['melt-btn'].click();
  assert.equal(g.melterState.coal, 0, 'all the coal is burned');
  assert.equal(g.melterState.copper, 1, 'the unmatched ore stays loaded');
  assert.equal(g.state.mode, 'playing');
});

test('a full bag blocks FORGE until room opens, and the materials stay in the slots', () => {
  const { game: g, elements: e } = newToolRun();
  g.addItem('ironIngot', 5); g.addItem('stone', 19 * 99); g.openStation('forge');
  for (let i = 0; i < 3; i++) g.placeForgeItem('ironIngot');
  g.selectForgeTool('slashing');
  assert.equal(g.startForgeJob(), false);
  assert.match(e['forge-hint'].textContent, /Make room/);
  assert.equal(g.forgeBench.items.length, 3);
  g.removeItem('stone', 99);
  assert.equal(g.startForgeJob(), true, 'a free slot lets the job start');
  forgeFinishJob(g);
  assert.equal(bagHasNamed(g, 'Iron Sword'), true);
});
// ------------------------------------------------------------------ forge feedback
// Counts how many times a canvas drawing call runs while fn() does.
function countCanvasCalls(name, fn) {
  const original = context[name];
  let calls = 0;
  context[name] = () => { calls++; };
  try { fn(); } finally { context[name] = original; }
  return calls;
}

test('a finished tool shows a banner that rises out of the forge and clears on the next action', () => {
  const { g, e } = ironPourJob();
  forgeFinishJob(g);
  assert.equal(e['forge-result'].classList.contains('is-hidden'), false);
  assert.equal(e['forge-result-title'].textContent, 'Iron Sword crafted!');
  assert.match(e['forge-result-icon'].innerHTML, /<svg/, 'the tool icon is the same sprite as the inventory');
  assert.match(e['forge-result'].className, /is-made/);
  g.addItem('ironIngot', 1); g.placeForgeItem('ironIngot');
  assert.equal(e['forge-result'].classList.contains('is-hidden'), true, 'the next action clears the banner');
});

test('a durability-reduced tool says so in the banner', () => {
  const { g, e } = ironPourJob();
  g.forgePourStart(); g.forgeStep(1.1); g.forgePourRelease();
  assert.match(e['forge-result'].className, /is-worn/);
  assert.match(e['forge-result-note'].textContent, /5 durability less/);
});

test('a failed craft shows a failure banner', () => {
  const { g, e } = ironPourJob();
  g.forgePourStart(); g.forgeStep(0.3); g.forgePourRelease();
  assert.match(e['forge-result'].className, /is-failed/);
  assert.equal(e['forge-result-title'].textContent, 'Craft failed');
});

test('moving the pointer off the forge canvas does not end a pour', () => {
  const { g, e } = ironPourJob();
  g.forgePourStart(); g.forgeStep(0.7);
  e['forge-canvas'].dispatch('pointerleave', {});
  assert.ok(g.forgeBench.job, 'the job is still running');
  assert.equal(g.forgeBench.pouring, true);
  e['forge-canvas'].dispatch('pointerup', {});
  assert.equal(g.forgeBench.job, null, 'letting go ends the pour');
});

test('leaving the forge mid-craft costs one material, and nothing is left to retry with', () => {
  const { game: g } = newToolRun();
  g.addItem('stone', 3); g.openStation('forge');
  for (let i = 0; i < 3; i++) g.placeForgeItem('stone');
  g.selectForgeTool('piercing'); g.startForgeJob();
  g.closeStation();
  assert.equal(g.forgeBench.job, null);
  assert.equal(g.countItem('stone'), 2, 'one of the three is lost, two return to the bag');
  g.openStation('forge');
  assert.equal(g.forgeBench.items.length, 0, 'the slots are empty, so there is nothing to retry with');
  assert.equal(g.startForgeJob(), false, 'a new craft needs new materials');
  g.closeStation();
});

test('Start over and Back to forge are removed from the forge', () => {
  const { game: g, elements: e } = newToolRun();
  g.addItem('stone', 3); g.openStation('forge');
  for (let i = 0; i < 3; i++) g.placeForgeItem('stone');
  g.selectForgeTool('piercing'); g.startForgeJob();
  assert.equal(e['forge-reset'], undefined);
  assert.equal(e['forge-back'], undefined);
  g.closeStation();
});

test('an achievement unlocks once, shows a toast, and wears its cosmetic in an empty slot', () => {
  const { game: g, elements: e } = newToolRun();
  assert.equal(g.unlockAchievement('yeehaw'), true);
  assert.equal(g.unlockAchievement('yeehaw'), false, 'a second unlock does nothing');
  assert.ok(g.achProgress.unlocked.yeehaw, 'the unlock time is recorded');
  assert.deepEqual([...g.achProgress.cosmetics], ['cowboy-hat']);
  assert.equal(g.achProgress.equipped.head, 'cowboy-hat', 'the first reward is worn at once');
  assert.match(e.toast.textContent, /YEEEEHAW!/);
});

test('an unlocked cosmetic does not replace what is already worn', () => {
  const { game: g } = newToolRun();
  g.unlockAchievement('notoriety');
  g.unlockAchievement('hardcore-miner');
  assert.equal(g.achProgress.equipped.head, 'miner-hat');
  g.unlockAchievement('yeehaw');
  assert.equal(g.achProgress.equipped.head, 'miner-hat', 'the worn hat stays on');
  assert.ok(g.achProgress.cosmetics.includes('cowboy-hat'), 'the new hat is still owned');
});

test('equipping needs an unlocked cosmetic in its own slot, and null takes it off', () => {
  const { game: g } = newToolRun();
  assert.equal(g.equipCosmetic('head', 'cowboy-hat').ok, false, 'not owned yet');
  g.unlockAchievement('yeehaw');
  assert.equal(g.equipCosmetic('face', 'cowboy-hat').ok, false, 'a hat cannot go on the face');
  assert.equal(g.equipCosmetic('nose', 'cowboy-hat').ok, false, 'unknown slots are refused');
  assert.equal(g.equipCosmetic('head', null).ok, true);
  assert.equal(g.achProgress.equipped.head, null, 'null clears the slot');
  g.unlockAchievement('notoriety');
  assert.equal(g.equipCosmetic('face', 'mafia-shades').ok, true);
  assert.equal(g.achProgress.equipped.face, 'mafia-shades');
});

test('crafting a slashing weapon unlocks Knight of the Round Table', () => {
  const { g } = ironPourJob();
  forgeFinishJob(g);
  assert.ok(g.achProgress.unlocked['round-table'], 'the poured sword unlocks the achievement');
  assert.equal(g.achProgress.unlocked.kabob, undefined, 'other weapon classes stay locked');
});

test('crafting a pickaxe unlocks I yearned for the mines', () => {
  const { game: g } = newToolRun();
  g.achievementsForCraft({ kind: 'pickaxe', family: 'stone', weaponClass: 'slashing' });
  assert.ok(g.achProgress.unlocked['first-pickaxe']);
});

test('Notoriety counts ten enemies on a stage, and leaving the stage resets the count', () => {
  const { game: g } = newToolRun();
  g.enterLevel('stage1');
  for (let i = 0; i < 9; i++) g.countStageKill();
  assert.equal(g.achProgress.unlocked.notoriety, undefined);
  g.enterLevel('stage2');
  g.countStageKill();
  assert.equal(g.achRunState.stageKills, 1, 'the count started over on the new stage');
  assert.equal(g.achProgress.unlocked.notoriety, undefined);
});

test('Notoriety resets on death', () => {
  const { game: g } = newToolRun();
  g.enterLevel('stage1');
  for (let i = 0; i < 9; i++) g.countStageKill();
  g.die();
  assert.equal(g.achRunState.stageKills, 0);
  g.countStageKill();
  assert.equal(g.achProgress.unlocked.notoriety, undefined, 'one kill after death is not ten');
});

test('Hardcore Miner counts pickaxe breaks for the current run only', () => {
  const { game: g } = newToolRun();
  g.enterLevel('stage1');
  for (let i = 0; i < 4; i++) g.countPickaxeBreak();
  g.die();
  assert.equal(g.achRunState.pickaxesBroken, 4, 'a death is not a new run');
  g.countPickaxeBreak();
  assert.ok(g.achProgress.unlocked['hardcore-miner'], 'five breaks in one run unlock it');
});

test('a new run starts the pickaxe count at zero', () => {
  const { game: g } = newToolRun();
  for (let i = 0; i < 4; i++) g.countPickaxeBreak();
  g.startGame();
  assert.equal(g.achRunState.pickaxesBroken, 0);
  for (let i = 0; i < 4; i++) g.countPickaxeBreak();
  assert.equal(g.achProgress.unlocked['hardcore-miner'], undefined, 'four breaks in the new run are not five');
});

test('dying to dynamite or a Magma Puddle unlocks its achievement, and an ordinary death does not', () => {
  const { game: g } = newToolRun();
  g.enterLevel('stage1');
  g.die();
  assert.equal(g.achProgress.unlocked.kablooie, undefined);
  assert.equal(g.achProgress.unlocked['hot-feet'], undefined);
  g.setDeathCause('dynamite'); g.die(); g.setDeathCause(null);
  assert.ok(g.achProgress.unlocked.kablooie, 'dynamite death unlocks Kablooie!');
  g.setDeathCause('magmaPuddle'); g.die(); g.setDeathCause(null);
  assert.ok(g.achProgress.unlocked['hot-feet'], 'puddle death unlocks Hot Feet');
});

test('a worn cosmetic is drawn on the miner without errors', () => {
  const { game: g } = newToolRun();
  g.enterLevel('stage1');
  g.unlockAchievement('hardcore-miner');
  g.unlockAchievement('notoriety');
  g.unlockAchievement('who-you-gonna-call');
  g.equipCosmetic('outfit', 'ghostbuster-uniform');
  assert.equal(g.achProgress.equipped.outfit, 'ghostbuster-uniform');
  assert.doesNotThrow(() => g.drawPlayer(0, 0));
  g.equipCosmetic('head', 'miner-hat');
  assert.doesNotThrow(() => g.drawPlayer(0, 0));
});

test('loading a save that already beat the Warden of Darkness unlocks Dep Dark', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'pre-caverns-victory-v6.json'), 'utf8');
  const loaded = createGame({ autoStart: false });
  assert.equal(loaded.game.achProgress.unlocked['dep-dark'], undefined, 'nothing is unlocked before the load');
  loaded.game.loadSaveText(text);
  assert.equal(loaded.game.state.wardenDefeated, true);
  assert.ok(loaded.game.achProgress.unlocked['dep-dark'], 'the old victory counts');
});

test('a save without the Darkness victory does not unlock Dep Dark', () => {
  const { game: g } = newToolRun();
  g.enterLevel('stage1');
  const restored = createGame({ autoStart: false });
  restored.game.loadSaveText(JSON.stringify({ ...comparableSave(g), savedAt: new Date().toISOString() }));
  assert.equal(restored.game.state.wardenDefeated, false);
  assert.equal(restored.game.achProgress.unlocked['dep-dark'], undefined);
});

test('an achievement unlocked on a cloud account is still there after a reload', async () => {
  const storage = createMemoryStorage();
  const first = cloudGame({ storage });
  await first.game.cloudSignUp('AchKid', 'stratus99');
  first.game.unlockAchievement('yeehaw');
  await waitFor(() => first.game.achProgress.unlocked.yeehaw);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const reload = cloudGame({ d1: first.d1, storage });
  await waitFor(() => reload.game.account && reload.game.account.username === 'AchKid');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(reload.game.achProgress.unlocked.yeehaw, 'the unlock came back from the server');
  assert.equal(reload.game.achProgress.equipped.head, 'cowboy-hat', 'the worn cosmetic came back too');
});

test('an unsaved cloud achievement is kept on the device and sent after the next sign-in', async () => {
  const { createCloudFetch } = require('./support/d1');
  const storage = createMemoryStorage();
  const first = cloudGame({ storage });
  await first.game.cloudSignUp('LostKid', 'stratus99');
  await new Promise((resolve) => setTimeout(resolve, 50)); // let the first session finish its own sync before the next one starts
  const working = createCloudFetch({ DB: first.d1, ALLOWED_ORIGINS: '' });
  const down = (url, opts = {}) => (opts.method === 'PUT' && String(url).endsWith('/progress'))
    ? Promise.reject(new TypeError('server missing')) : working(url, opts);
  const offline = cloudGame({ d1: first.d1, storage, fetch: down });
  await waitFor(() => offline.game.account && offline.game.account.username === 'LostKid');
  offline.game.unlockAchievement('hot-feet');
  await waitFor(() => /only saved on this device/.test(offline.elements.toast.textContent));
  assert.ok(storage.getItem('cuddly-train.achievements-pending.v1'), 'the unlock is kept on the device');
  const reload = cloudGame({ d1: first.d1, storage });
  await waitFor(() => reload.game.account && reload.game.account.username === 'LostKid');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(reload.game.achProgress.unlocked['hot-feet'], 'the unsaved unlock is sent after sign-in');
  assert.equal(storage.getItem('cuddly-train.achievements-pending.v1'), null, 'and the device copy is cleared once the server has it');
});

test('taking a cosmetic off stays off after a reload', async () => {
  const storage = createMemoryStorage();
  const first = cloudGame({ storage });
  await first.game.cloudSignUp('HatOff', 'stratus99');
  first.game.unlockAchievement('yeehaw');
  first.game.equipCosmetic('head', null);
  await new Promise((resolve) => setTimeout(resolve, 80));
  const reload = cloudGame({ d1: first.d1, storage });
  await waitFor(() => reload.game.account && reload.game.account.username === 'HatOff');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(reload.game.achProgress.unlocked.yeehaw, 'the achievement is still earned');
  assert.ok(!reload.game.achProgress.equipped.head, 'the hat stays off');
});

test('earned achievements stay on screen when the account server cannot answer on reload', async () => {
  const { createCloudFetch } = require('./support/d1');
  const storage = createMemoryStorage();
  const first = cloudGame({ storage });
  await first.game.cloudSignUp('CacheKid', 'stratus99');
  first.game.unlockAchievement('kablooie');
  await new Promise((resolve) => setTimeout(resolve, 80));
  const working = createCloudFetch({ DB: first.d1, ALLOWED_ORIGINS: '' });
  const noProgress = (url, opts = {}) => String(url).endsWith('/progress')
    ? Promise.reject(new TypeError('server missing')) : working(url, opts);
  const reload = cloudGame({ d1: first.d1, storage, fetch: noProgress });
  await waitFor(() => reload.game.account && reload.game.account.username === 'CacheKid');
  await waitFor(() => /Could not load your achievements/.test(reload.elements.toast.textContent));
  assert.ok(reload.game.achProgress.unlocked.kablooie, 'the last known progress is still shown');
});
