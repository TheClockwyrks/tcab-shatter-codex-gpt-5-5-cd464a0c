import "./styles.css";

const W = 1280, H = 720, DT = 1 / 120, MU = 4500000;
const STAR = { x: 640, y: 360, core: 30 };
const P = {
  bg: "#060910", ship: "#6cf0ff", flame: "#ffd166", bullet: "#f2f5f7", rock: "#9aa7bd",
  core: "#ffd27a", halo: "#ff7b3d", saucer: "#ff5c8a", text: "#e6edf3", dim: "#8a94a6",
  faint: "#4a5567", torp: "#b8ff5c"
};
const ROCK = {
  large: { r: 46, min: 60, max: 110, hp: 3, score: 20 },
  medium: { r: 26, min: 90, max: 150, hp: 2, score: 50 },
  small: { r: 14, min: 130, max: 210, hp: 1, score: 100 }
};
const TWO = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (v, m) => ((v % m) + m) % m;
const len = (x, y) => Math.hypot(x, y);
const angleVec = a => ({ x: Math.cos(a), y: Math.sin(a) });
const wrapDelta = (ax, ay, bx, by) => {
  let dx = bx - ax, dy = by - ay;
  if (dx > W / 2) dx -= W; if (dx < -W / 2) dx += W;
  if (dy > H / 2) dy -= H; if (dy < -H / 2) dy += H;
  return { dx, dy, d: Math.hypot(dx, dy) };
};
const normAng = a => Math.atan2(Math.sin(a), Math.cos(a));
const shortestTurn = (from, to) => normAng(to - from);

class RNG {
  constructor(seed = 123456789) { this.s = seed >>> 0 || 1; }
  next() { this.s = (1664525 * this.s + 1013904223) >>> 0; return this.s / 4294967296; }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(a) { return a[Math.floor(this.next() * a.length)]; }
}

class AudioBus {
  constructor() { this.ctx = null; this.muted = false; this.thrust = null; }
  init() {
    if (this.ctx || this.muted) return;
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { this.ctx = null; }
  }
  tone(freq, dur, type = "sine", gain = 0.05, slide = 1) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  fire() { this.tone(780, 0.055, "square", 0.025, 1.5); }
  shatter() { this.tone(130, 0.22, "sawtooth", 0.05, 0.35); }
  death() { this.tone(90, 0.5, "triangle", 0.08, 0.25); }
  saucer() { this.tone(420, 0.35, "sawtooth", 0.035, 1.8); }
  startThrust() {
    if (!this.ctx || this.muted || this.thrust) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = "sawtooth"; o.frequency.value = 85; g.gain.value = 0.018;
    o.connect(g).connect(this.ctx.destination); o.start(); this.thrust = { o, g };
  }
  stopThrust() {
    if (!this.thrust || !this.ctx) return;
    this.thrust.g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.05);
    this.thrust.o.stop(this.ctx.currentTime + 0.07); this.thrust = null;
  }
}

class Game {
  constructor() {
    this.canvas = document.getElementById("game");
    this.ctx = this.canvas.getContext("2d");
    this.audio = new AudioBus();
    this.keys = new Set();
    this.debug = false;
    this.autoStep = true;
    this.acc = 0; this.last = performance.now();
    this.reset({ seed: 1 });
    this.bind();
    requestAnimationFrame(t => this.frame(t));
  }
  reset(options = {}) {
    this.rng = new RNG(options.seed ?? 1);
    this.screen = "title"; this.menuIndex = 0; this.pauseIndex = 0; this.overIndex = 0;
    this.score = 0; this.nextLife = 10000; this.lives = 3; this.wave = 0; this.waveBanner = false;
    this.bannerText = ""; this.bannerTimer = 0; this.pendingWave = 0; this.simTime = 0;
    this.ship = { x: 640, y: 560, vx: 0, vy: 0, angle: -Math.PI / 2, thrusting: false, r: 14, invuln: 0 };
    this.bullets = []; this.rocks = []; this.enemyBullets = []; this.torpedoes = [];
    this.saucer = null; this.saucerTimer = 18; this.fireCooldown = 0;
    this.torpedoReady = true; this.torpedoRecharge = 1; this.extraTimer = 0;
    this.titleRocks = [this.makeRock("large", 230, 190, 24, 18), this.makeRock("medium", 980, 520, -32, 16), this.makeRock("small", 1080, 180, -22, -28)];
    this.autoStep = false; return this.snapshot();
  }
  bind() {
    window.addEventListener("keydown", e => { if (!e.repeat) this.keyDown(e.code); if (["Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.code)) e.preventDefault(); });
    window.addEventListener("keyup", e => this.keyUp(e.code));
  }
  keyDown(code) {
    this.audio.init(); this.keys.add(code);
    if (code === "Backquote") this.debug = !this.debug;
    if (code === "KeyM") { this.audio.muted = !this.audio.muted; if (this.audio.muted) this.audio.stopThrust(); }
    if (this.screen === "title") this.menuKey(code, ["PLAY", "HOW TO PLAY"], i => i === 0 ? this.startGame() : (this.screen = "howto"));
    else if (this.screen === "howto" && (code === "Escape" || code === "Enter" || code === "Space")) this.screen = "title";
    else if (this.screen === "paused") this.menuKey(code, ["RESUME", "RESTART", "QUIT TO MENU"], i => { if (i === 0) this.screen = "playing"; if (i === 1) this.startGame(); if (i === 2) this.screen = "title"; }, "pauseIndex");
    else if (this.screen === "gameover") this.menuKey(code, ["PLAY AGAIN", "MENU"], i => i === 0 ? this.startGame() : (this.screen = "title"), "overIndex");
    else if (this.screen === "playing") {
      if (code === "Escape" || code === "KeyP") this.screen = "paused";
      if (code === "Space") this.fireBullet();
      if (code === "KeyF") this.fireTorpedo();
    }
  }
  keyUp(code) { this.keys.delete(code); if (code === "ArrowUp" || code === "KeyW") this.audio.stopThrust(); }
  press(code) { this.keyDown(code); this.keyUp(code); }
  menuKey(code, items, action, prop = "menuIndex") {
    if (code === "ArrowUp" || code === "KeyW") this[prop] = (this[prop] + items.length - 1) % items.length;
    if (code === "ArrowDown" || code === "KeyS") this[prop] = (this[prop] + 1) % items.length;
    if (code === "Enter" || code === "Space") action(this[prop]);
    if (code === "Escape" && this.screen !== "title") this.screen = "title";
  }
  startGame() {
    this.screen = "playing"; this.score = 0; this.nextLife = 10000; this.lives = 3; this.wave = 0;
    this.ship = { x: 640, y: 560, vx: 0, vy: 0, angle: -Math.PI / 2, thrusting: false, r: 14, invuln: 2.5 };
    this.bullets = []; this.enemyBullets = []; this.torpedoes = []; this.rocks = []; this.saucer = null;
    this.saucerTimer = 18; this.fireCooldown = 0; this.torpedoReady = true; this.torpedoRecharge = 1; this.simTime = 0;
    this.beginWave(1);
  }
  beginWave(n) { this.wave = n; this.waveBanner = true; this.bannerText = `WAVE ${n}`; this.bannerTimer = 1.5; this.pendingWave = n; }
  spawnWave(n) {
    const count = 3 + n, scale = 1 + Math.min(0.4, (n - 1) * 0.04);
    for (let i = 0; i < count; i++) {
      let x, y, tries = 0;
      do { x = this.rng.range(60, W - 60); y = this.rng.range(60, H - 60); tries++; }
      while ((len(x - this.ship.x, y - this.ship.y) < 300 || len(x - STAR.x, y - STAR.y) < 200) && tries < 200);
      const a = this.rng.range(0, TWO), sp = this.rng.range(ROCK.large.min, ROCK.large.max) * scale;
      this.rocks.push(this.makeRock("large", x, y, Math.cos(a) * sp, Math.sin(a) * sp));
    }
  }
  makeRock(size, x, y, vx, vy, health = ROCK[size].hp) {
    const pts = [], n = size === "large" ? 13 : size === "medium" ? 10 : 8;
    for (let i = 0; i < n; i++) pts.push(this.rng.range(0.72, 1.18));
    return { size, x, y, vx, vy, radius: ROCK[size].r, health, maxHealth: ROCK[size].hp, spin: this.rng.range(-1.5, 1.5), rot: this.rng.range(0, TWO), pts, flash: 0 };
  }
  fireBullet() {
    if (this.screen !== "playing" || this.fireCooldown > 0 || this.bullets.length >= 4) return;
    const v = angleVec(this.ship.angle), nose = 22;
    this.bullets.push({ x: wrap(this.ship.x + v.x * nose, W), y: wrap(this.ship.y + v.y * nose, H), vx: this.ship.vx + v.x * 520, vy: this.ship.vy + v.y * 520, r: 3, life: 1.5, trail: [] });
    this.fireCooldown = 22; this.audio.fire();
  }
  fireTorpedo() {
    if (!this.torpedoReady || this.torpedoes.length) return;
    const v = angleVec(this.ship.angle), nose = 24;
    this.torpedoes.push({ x: wrap(this.ship.x + v.x * nose, W), y: wrap(this.ship.y + v.y * nose, H), vx: v.x * 420, vy: v.y * 420, heading: this.ship.angle, r: 6, life: 3.5, trail: [] });
    this.torpedoReady = false; this.torpedoRecharge = 0; this.audio.fire();
  }
  frame(t) {
    const elapsed = Math.min(0.05, (t - this.last) / 1000); this.last = t;
    if (this.autoStep && this.screen === "playing") {
      this.acc += elapsed;
      while (this.acc >= DT) { this.stepOne(); this.acc -= DT; }
    } else if (this.screen !== "playing") {
      for (const r of this.titleRocks) { r.x = wrap(r.x + r.vx * elapsed, W); r.y = wrap(r.y + r.vy * elapsed, H); r.rot += r.spin * elapsed; }
    }
    this.draw(); requestAnimationFrame(n => this.frame(n));
  }
  step(ticks) {
    if (!Number.isInteger(ticks) || ticks < 0) throw new Error("step(ticks) requires a non-negative integer");
    this.autoStep = false; for (let i = 0; i < ticks; i++) if (this.screen === "playing") this.stepOne();
  }
  stepOne() {
    this.simTime += DT; const s = this.ship;
    if (this.waveBanner) { this.bannerTimer -= DT; if (this.bannerTimer <= 0) { this.waveBanner = false; this.spawnWave(this.pendingWave); } }
    if (this.extraTimer > 0) this.extraTimer -= DT;
    if (this.fireCooldown > 0) this.fireCooldown--;
    if (!this.torpedoReady) { this.torpedoRecharge = clamp(this.torpedoRecharge + DT / 10, 0, 1); if (this.torpedoRecharge >= 1) this.torpedoReady = true; }
    if (s.invuln > 0) s.invuln = Math.max(0, s.invuln - DT);
    const left = this.keys.has("ArrowLeft") || this.keys.has("KeyA"), right = this.keys.has("ArrowRight") || this.keys.has("KeyD");
    if (left) s.angle -= 300 * Math.PI / 180 * DT; if (right) s.angle += 300 * Math.PI / 180 * DT;
    s.thrusting = this.keys.has("ArrowUp") || this.keys.has("KeyW");
    if (s.thrusting) { const v = angleVec(s.angle); s.vx += v.x * 480 * DT; s.vy += v.y * 480 * DT; this.audio.startThrust(); } else this.audio.stopThrust();
    const drag = Math.pow(0.5, DT / 3); s.vx *= drag; s.vy *= drag;
    const speed = len(s.vx, s.vy); if (speed > 680) { s.vx = s.vx / speed * 680; s.vy = s.vy / speed * 680; }
    s.x = wrap(s.x + s.vx * DT, W); s.y = wrap(s.y + s.vy * DT, H); this.shipStarSlide();
    this.updateBallistics(this.bullets, true); this.updateBallistics(this.enemyBullets, true); this.updateRocks(); this.updateTorpedoes(); this.updateSaucer();
    if (this.keys.has("Space") && this.fireCooldown <= 0) this.fireBullet();
    this.collide();
    if (!this.waveBanner && this.rocks.length === 0) this.beginWave(this.wave + 1);
  }
  gravity(b) {
    const dx = STAR.x - b.x, dy = STAR.y - b.y, d = Math.max(1, Math.hypot(dx, dy)), de = Math.max(d, 90), a = MU / (de * de);
    b.vx += dx / d * a * DT; b.vy += dy / d * a * DT;
  }
  updateBallistics(arr, trails) {
    for (const b of arr) {
      this.gravity(b); b.x = wrap(b.x + b.vx * DT, W); b.y = wrap(b.y + b.vy * DT, H); b.life -= DT;
      if (trails && b.trail) { b.trail.push({ x: b.x, y: b.y }); while (b.trail.length > 18) b.trail.shift(); }
    }
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i].life <= 0 || len(arr[i].x - STAR.x, arr[i].y - STAR.y) <= STAR.core + (arr[i].r || 3)) arr.splice(i, 1);
  }
  updateRocks() {
    for (const r of this.rocks) { this.gravity(r); r.x = wrap(r.x + r.vx * DT, W); r.y = wrap(r.y + r.vy * DT, H); r.rot += r.spin * DT; if (r.flash > 0) r.flash -= DT; }
    for (let i = this.rocks.length - 1; i >= 0; i--) if (len(this.rocks[i].x - STAR.x, this.rocks[i].y - STAR.y) <= STAR.core + this.rocks[i].radius) this.recycleRock(i);
  }
  updateTorpedoes() {
    for (const t of this.torpedoes) {
      let best = null;
      for (const target of [...this.rocks, ...(this.saucer ? [this.saucer] : [])]) {
        const d = wrapDelta(t.x, t.y, target.x, target.y), a = Math.atan2(d.dy, d.dx);
        if (Math.abs(shortestTurn(t.heading, a)) <= Math.PI / 12 && (!best || d.d < best.d)) best = { a, d: d.d };
      }
      if (best) t.heading += clamp(shortestTurn(t.heading, best.a), -160 * Math.PI / 180 * DT, 160 * Math.PI / 180 * DT);
      const v = angleVec(t.heading); t.vx = v.x * 420; t.vy = v.y * 420; t.x = wrap(t.x + t.vx * DT, W); t.y = wrap(t.y + t.vy * DT, H); t.life -= DT;
      t.trail.push({ x: t.x, y: t.y }); while (t.trail.length > 14) t.trail.shift();
    }
    for (let i = this.torpedoes.length - 1; i >= 0; i--) if (this.torpedoes[i].life <= 0 || len(this.torpedoes[i].x - STAR.x, this.torpedoes[i].y - STAR.y) <= STAR.core + 6) this.torpedoes.splice(i, 1);
  }
  updateSaucer() {
    if (!this.saucer) {
      this.saucerTimer -= DT; if (this.saucerTimer <= 0 && this.lives > 0) this.spawnSaucer(); return;
    }
    const u = this.saucer; u.age += DT; u.weave -= DT; u.fire -= DT;
    if (u.weave <= 0) { u.vy = this.rng.range(-80, 80); u.weave = this.rng.range(0.7, 1.2); }
    const ds = len(u.x - STAR.x, u.y - STAR.y); if (ds < 90) u.vy += (u.y < STAR.y ? -1 : 1) * 300 * DT;
    u.x += u.vx * DT; u.y = wrap(u.y + u.vy * DT, H); u.travel += Math.abs(u.vx) * DT;
    if (u.fire <= 0) { this.saucerFire(); u.fire = 1.6; }
    if (u.travel > W * 1.5 || u.age > 12) { this.saucer = null; this.saucerTimer = this.rng.range(25, 35); }
  }
  spawnSaucer() {
    const side = this.rng.next() < 0.5 ? -1 : 1, y = this.rng.range(70, H - 70);
    this.saucer = { x: side < 0 ? 0 : W, y, vx: side < 0 ? 140 : -140, vy: this.rng.range(-50, 50), r: 18, age: 0, travel: 0, weave: 1, fire: 0.8 };
    this.audio.saucer();
  }
  saucerFire() {
    if (!this.saucer) return;
    const d = wrapDelta(this.saucer.x, this.saucer.y, this.ship.x, this.ship.y), a = Math.atan2(d.dy, d.dx) + this.rng.range(-10, 10) * Math.PI / 180, v = angleVec(a);
    this.enemyBullets.push({ x: this.saucer.x, y: this.saucer.y, vx: this.saucer.vx + v.x * 300, vy: this.saucer.vy + v.y * 300, r: 3, life: 1.4 });
  }
  shipStarSlide() {
    const dx = this.ship.x - STAR.x, dy = this.ship.y - STAR.y, d = Math.hypot(dx, dy), min = STAR.core + this.ship.r;
    if (d < min) {
      const nx = dx / (d || 1), ny = dy / (d || 1); this.ship.x = STAR.x + nx * min; this.ship.y = STAR.y + ny * min;
      const inward = this.ship.vx * nx + this.ship.vy * ny; if (inward < 0) { this.ship.vx -= inward * nx; this.ship.vy -= inward * ny; }
    }
  }
  collide() {
    for (let bi = this.bullets.length - 1; bi >= 0; bi--) {
      const b = this.bullets[bi]; let used = false;
      for (let ri = this.rocks.length - 1; ri >= 0 && !used; ri--) if (wrapDelta(b.x, b.y, this.rocks[ri].x, this.rocks[ri].y).d <= this.rocks[ri].radius + 3) { this.hitRock(ri, b, false); this.bullets.splice(bi, 1); used = true; }
      if (!used && this.saucer && wrapDelta(b.x, b.y, this.saucer.x, this.saucer.y).d <= 21) { this.score += 200; this.saucer = null; this.bullets.splice(bi, 1); this.audio.shatter(); }
    }
    for (let ti = this.torpedoes.length - 1; ti >= 0; ti--) {
      const t = this.torpedoes[ti]; let used = false;
      for (let ri = this.rocks.length - 1; ri >= 0 && !used; ri--) if (wrapDelta(t.x, t.y, this.rocks[ri].x, this.rocks[ri].y).d <= this.rocks[ri].radius + 6) { this.hitRock(ri, t, true); this.torpedoes.splice(ti, 1); used = true; }
      if (!used && this.saucer && wrapDelta(t.x, t.y, this.saucer.x, this.saucer.y).d <= 24) { this.score += 200; this.saucer = null; this.torpedoes.splice(ti, 1); this.audio.shatter(); }
    }
    if (this.ship.invuln <= 0) {
      for (const r of this.rocks) if (wrapDelta(this.ship.x, this.ship.y, r.x, r.y).d <= this.ship.r + r.radius) return this.killShip();
      if (this.saucer && wrapDelta(this.ship.x, this.ship.y, this.saucer.x, this.saucer.y).d <= 32) return this.killShip();
      for (let i = this.enemyBullets.length - 1; i >= 0; i--) if (wrapDelta(this.ship.x, this.ship.y, this.enemyBullets[i].x, this.enemyBullets[i].y).d <= 17) { this.enemyBullets.splice(i, 1); return this.killShip(); }
    }
  }
  hitRock(i, shot, torp) {
    const r = this.rocks[i];
    if (!torp && --r.health > 0) { r.flash = 0.1; return; }
    this.score += ROCK[r.size].score; this.checkExtraLife(); this.rocks.splice(i, 1); this.splitRock(r, shot, torp); this.audio.shatter();
  }
  splitRock(r, shot, torp) {
    const next = r.size === "large" ? "medium" : r.size === "medium" ? "small" : null; if (!next) return;
    const base = Math.atan2(shot.vy || Math.sin(shot.heading), shot.vx || Math.cos(shot.heading));
    for (const sign of [-1, 1]) {
      const a = torp ? Math.atan2((r.y - shot.y), (r.x - shot.x)) + sign * 0.55 : base + sign * Math.PI / 2;
      const kick = torp ? 240 : 90;
      this.rocks.push(this.makeRock(next, r.x, r.y, r.vx + Math.cos(a) * kick, r.vy + Math.sin(a) * kick));
    }
  }
  recycleRock(i) {
    const r = this.rocks[i], side = this.rng.int(0, 3), sp = this.rng.range(ROCK[r.size].min, ROCK[r.size].max);
    let x, y, a;
    if (side === 0) { x = -r.radius; y = this.rng.range(0, H); a = this.rng.range(-0.5, 0.5); }
    if (side === 1) { x = W + r.radius; y = this.rng.range(0, H); a = Math.PI + this.rng.range(-0.5, 0.5); }
    if (side === 2) { x = this.rng.range(0, W); y = -r.radius; a = Math.PI / 2 + this.rng.range(-0.5, 0.5); }
    if (side === 3) { x = this.rng.range(0, W); y = H + r.radius; a = -Math.PI / 2 + this.rng.range(-0.5, 0.5); }
    Object.assign(r, { x: wrap(x, W), y: wrap(y, H), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp });
  }
  killShip() {
    this.audio.death(); this.lives -= 1; this.torpedoes = []; this.torpedoReady = true; this.torpedoRecharge = 1;
    if (this.lives <= 0) { this.screen = "gameover"; this.audio.stopThrust(); return; }
    Object.assign(this.ship, { x: 640, y: 560, vx: 0, vy: 0, angle: -Math.PI / 2, invuln: 2.5 });
  }
  checkExtraLife() { while (this.score >= this.nextLife) { this.lives++; this.extraTimer = 1.4; this.nextLife += 10000; } }
  setAutoStep(v) { this.autoStep = !!v; }
  snapshot() {
    return { version: 1, screen: this.screen, menuIndex: this.screen === "paused" ? this.pauseIndex : this.screen === "gameover" ? this.overIndex : this.menuIndex,
      score: this.score, lives: this.lives, wave: this.wave, waveBanner: this.waveBanner, muted: this.audio.muted, invuln: this.ship.invuln,
      ship: { x: this.ship.x, y: this.ship.y, vx: this.ship.vx, vy: this.ship.vy, angle: this.ship.angle, speed: len(this.ship.vx, this.ship.vy), thrusting: this.ship.thrusting },
      bullets: this.bullets.map(b => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, life: b.life })),
      rocks: this.rocks.map(r => ({ x: r.x, y: r.y, vx: r.vx, vy: r.vy, size: r.size, radius: r.radius, health: r.health })),
      saucer: this.saucer ? { x: this.saucer.x, y: this.saucer.y, vx: this.saucer.vx, vy: this.saucer.vy } : null,
      enemyBullets: this.enemyBullets.map(b => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, life: b.life })),
      torpedoes: this.torpedoes.map(t => ({ x: t.x, y: t.y, vx: t.vx, vy: t.vy, heading: t.heading, life: t.life })),
      torpedoReady: this.torpedoReady, torpedoRecharge: this.torpedoRecharge, simTime: this.simTime };
  }
  draw() {
    const c = this.ctx; c.setTransform(1,0,0,1,0,0); c.clearRect(0,0,W,H); c.fillStyle = P.bg; c.fillRect(0,0,W,H);
    this.drawStars(c); this.drawStar(c);
    if (this.screen === "title" || this.screen === "howto") for (const r of this.titleRocks) this.drawWrapped(r, () => this.drawRock(c, r, 0.35));
    else { this.drawWorld(c); this.drawHud(c); }
    if (this.screen === "title") this.drawMenu(c, "SHATTER", "GRAVITY WELL SHOOTER", ["PLAY", "HOW TO PLAY"], this.menuIndex);
    if (this.screen === "howto") this.drawHowto(c);
    if (this.screen === "paused") this.drawMenu(c, "PAUSED", "FIELD FROZEN", ["RESUME", "RESTART", "QUIT TO MENU"], this.pauseIndex);
    if (this.screen === "gameover") this.drawMenu(c, "GAME OVER", `FINAL SCORE ${this.score}   WAVE ${this.wave}`, ["PLAY AGAIN", "MENU"], this.overIndex);
    if (this.debug) this.drawDebug(c);
  }
  drawWorld(c) {
    for (const b of this.bullets) this.drawBullet(c, b); for (const e of this.enemyBullets) this.drawEnemyBullet(c, e);
    for (const t of this.torpedoes) this.drawTorpedo(c, t); for (const r of this.rocks) this.drawWrapped(r, () => this.drawRock(c, r, 1));
    if (this.saucer) this.drawWrapped(this.saucer, () => this.drawSaucer(c, this.saucer));
    if (!(this.ship.invuln > 0 && Math.floor(this.simTime * 12) % 2 === 0)) this.drawWrapped(this.ship, () => this.drawShip(c, this.ship, 1));
  }
  drawStars(c) { c.save(); c.fillStyle = "#111827"; for (let i = 0; i < 90; i++) { const x = (i * 239) % W, y = (i * 151) % H; c.globalAlpha = 0.25 + (i % 5) * 0.08; c.fillRect(x, y, 2, 2); } c.restore(); }
  drawStar(c) {
    const g = c.createRadialGradient(STAR.x, STAR.y, 8, STAR.x, STAR.y, 125); g.addColorStop(0, "#ffd27add"); g.addColorStop(0.25, "#ff7b3d77"); g.addColorStop(1, "#ff7b3d00");
    c.fillStyle = g; c.beginPath(); c.arc(STAR.x, STAR.y, 125, 0, TWO); c.fill();
    c.shadowColor = P.halo; c.shadowBlur = 28; c.fillStyle = P.core; c.beginPath(); c.arc(STAR.x, STAR.y, STAR.core, 0, TWO); c.fill(); c.shadowBlur = 0;
    c.strokeStyle = "#fff2bc"; c.globalAlpha = 0.7; c.lineWidth = 2; c.beginPath(); c.arc(STAR.x, STAR.y, 18 + Math.sin(performance.now()/250)*2, 0, TWO); c.stroke(); c.globalAlpha = 1;
  }
  drawWrapped(b, fn) { const c = this.ctx; for (const ox of [-W,0,W]) for (const oy of [-H,0,H]) if (b.x + ox > -80 && b.x + ox < W + 80 && b.y + oy > -80 && b.y + oy < H + 80) { c.save(); c.translate(ox, oy); fn(); c.restore(); } }
  drawShip(c, s, alpha) {
    c.save(); c.translate(s.x, s.y); c.rotate(s.angle); c.globalAlpha = alpha; c.strokeStyle = P.ship; c.lineWidth = 3; c.shadowColor = P.ship; c.shadowBlur = 14;
    c.beginPath(); c.moveTo(20,0); c.lineTo(-14,-13); c.lineTo(-8,0); c.lineTo(-14,13); c.closePath(); c.stroke();
    if (s.thrusting) { c.strokeStyle = P.flame; c.shadowColor = P.flame; c.beginPath(); c.moveTo(-12,0); c.lineTo(-28 + Math.random()*-8, Math.random()*10-5); c.stroke(); }
    c.restore();
  }
  drawRock(c, r, alpha) {
    c.save(); c.translate(r.x, r.y); c.rotate(r.rot); c.globalAlpha = alpha; const damaged = 1 - r.health / r.maxHealth;
    c.strokeStyle = r.flash > 0 ? "#ffffff" : P.rock; c.lineWidth = 2.5 + damaged * 1.5; c.shadowColor = P.rock; c.shadowBlur = 10 + damaged * 12;
    c.beginPath(); for (let i = 0; i < r.pts.length; i++) { const a = i / r.pts.length * TWO, rr = r.radius * r.pts[i] * (1 + damaged * (i % 2 ? 0.18 : -0.04)); const x = Math.cos(a)*rr, y = Math.sin(a)*rr; i ? c.lineTo(x,y) : c.moveTo(x,y); } c.closePath(); c.stroke();
    if (damaged > 0) { c.globalAlpha = alpha * 0.65; c.strokeStyle = "#e6edf3"; for (let i = 0; i < r.maxHealth - r.health; i++) { c.beginPath(); c.moveTo(-r.radius*0.5+i*9, -r.radius*0.25); c.lineTo(r.radius*0.2, r.radius*(0.15+i*0.12)); c.stroke(); } }
    c.restore();
  }
  drawBullet(c, b) {
    this.drawTrail(c, b.trail, P.bullet, 6); c.save(); c.fillStyle = P.bullet; c.shadowColor = P.bullet; c.shadowBlur = 12; c.beginPath(); c.arc(b.x,b.y,3,0,TWO); c.fill(); c.restore();
  }
  drawEnemyBullet(c, b) { c.save(); c.fillStyle = P.saucer; c.shadowColor = P.saucer; c.shadowBlur = 10; c.beginPath(); c.arc(b.x,b.y,3,0,TWO); c.fill(); c.restore(); }
  drawTrail(c, trail, color, width) {
    if (!trail || trail.length < 2) return; c.save(); c.lineCap = "round";
    for (let i = 1; i < trail.length; i++) { const a = i / trail.length, p = trail[i-1], q = trail[i]; if (Math.abs(p.x-q.x)>W/2 || Math.abs(p.y-q.y)>H/2) continue; c.globalAlpha = a * 0.55; c.strokeStyle = color; c.lineWidth = width * a; c.beginPath(); c.moveTo(p.x,p.y); c.lineTo(q.x,q.y); c.stroke(); }
    c.restore();
  }
  drawTorpedo(c, t) {
    this.drawTrail(c, t.trail, P.torp, 5); c.save(); c.translate(t.x,t.y); c.rotate(t.heading); c.strokeStyle = P.torp; c.fillStyle = P.torp; c.shadowColor = P.torp; c.shadowBlur = 15; c.lineWidth = 2;
    c.beginPath(); c.moveTo(10,0); c.lineTo(-6,-4); c.lineTo(-4,0); c.lineTo(-6,4); c.closePath(); c.stroke(); c.strokeStyle = P.flame; c.beginPath(); c.moveTo(-7,0); c.lineTo(-18,0); c.stroke(); c.restore();
  }
  drawSaucer(c, u) {
    c.save(); c.translate(u.x,u.y); c.strokeStyle = P.saucer; c.shadowColor = P.saucer; c.shadowBlur = 16; c.lineWidth = 3;
    c.beginPath(); c.ellipse(0,0,26,9,0,0,TWO); c.stroke(); c.beginPath(); c.arc(0,-3,12,Math.PI,0); c.stroke(); c.restore();
  }
  drawHud(c) {
    c.save(); c.font = "44px ui-monospace, monospace"; c.fillStyle = P.text; c.fillText(String(this.score).padStart(5,"0"), 40, 68);
    for (let i = 0; i < Math.max(0, this.lives - 1); i++) { c.save(); c.translate(54 + i*30, 104); c.scale(0.55,0.55); this.drawShip(c, { x:0,y:0,angle:-Math.PI/2,thrusting:false }, 1); c.restore(); }
    c.strokeStyle = this.torpedoReady ? P.torp : P.faint; c.fillStyle = this.torpedoReady ? P.torp : P.faint; c.shadowColor = P.torp; c.shadowBlur = this.torpedoReady ? 12 : 0; c.strokeRect(44, 150, 92, 7); c.fillRect(44,150,92*this.torpedoRecharge,7); c.beginPath(); c.moveTo(52,136); c.lineTo(72,130); c.lineTo(72,142); c.closePath(); c.stroke();
    if (this.screen === "playing" && this.waveBanner) { c.font = "56px ui-monospace, monospace"; c.textAlign = "center"; c.fillStyle = P.text; c.fillText(this.bannerText, W/2, H/2 - 96); }
    if (this.extraTimer > 0) { c.font = "22px ui-monospace, monospace"; c.fillStyle = P.torp; c.fillText("EXTRA SHIP", 44, 184); }
    c.restore();
  }
  drawMenu(c, title, sub, items, idx) {
    c.save(); c.fillStyle = "rgba(6,9,16,0.55)"; c.fillRect(0,0,W,H); c.textAlign = "center"; c.font = "96px ui-monospace, monospace"; c.fillStyle = P.text; c.shadowColor = P.ship; c.shadowBlur = 22; c.fillText(title, W/2, 190);
    c.shadowBlur = 0; c.font = "24px ui-monospace, monospace"; c.fillStyle = P.dim; c.fillText(sub, W/2, 232); c.font = "34px ui-monospace, monospace";
    items.forEach((it,i) => { c.fillStyle = i === idx ? P.ship : P.dim; c.fillText((i === idx ? "> " : "  ") + it + (i === idx ? " <" : "  "), W/2, 330 + i*54); }); c.restore();
  }
  drawHowto(c) {
    c.save(); c.fillStyle = "rgba(6,9,16,0.72)"; c.fillRect(0,0,W,H); c.textAlign = "center"; c.font = "64px ui-monospace, monospace"; c.fillStyle = P.text; c.fillText("HOW TO PLAY", W/2, 105);
    c.textAlign = "left"; c.font = "22px ui-monospace, monospace"; c.fillStyle = P.dim;
    ["ROTATE A/D OR ARROWS    THRUST W/UP    FIRE SPACE    TORPEDO F", "Bullets and rocks bend around the central gravity well. Your ship does not.", "Shoot armored rocks until they shatter: large rocks take 3 hits, medium rocks take 2.", "The guided torpedo recharges in 10 seconds, homes only inside its forward cone,", "destroys any rock outright, and blasts fragments outward harder than bullets.", "Clear every rock to advance waves. Avoid rocks, saucer fire, and the saucer.", "PRESS ESC, ENTER, OR SPACE TO RETURN"].forEach((t,i) => c.fillText(t, 170, 190 + i*48));
    c.restore();
  }
  drawDebug(c) {
    const s = this.snapshot(); c.save(); c.fillStyle = "rgba(0,0,0,0.72)"; c.fillRect(900, 18, 350, 230); c.font = "15px ui-monospace, monospace"; c.fillStyle = P.text;
    [`screen ${s.screen}`, `score ${s.score} lives ${s.lives} wave ${s.wave}`, `ship ${s.ship.x.toFixed(1)},${s.ship.y.toFixed(1)}`, `vel ${s.ship.vx.toFixed(1)},${s.ship.vy.toFixed(1)} speed ${s.ship.speed.toFixed(1)}`, `angle ${s.ship.angle.toFixed(2)} invuln ${s.invuln.toFixed(2)}`, `bullets ${s.bullets.length} rocks ${s.rocks.length}`, `saucer ${s.saucer ? `${s.saucer.x.toFixed(0)},${s.saucer.y.toFixed(0)}` : "none"}`, `torpedo ${s.torpedoReady ? "ready" : s.torpedoRecharge.toFixed(2)}`, `sim ${s.simTime.toFixed(2)} auto ${this.autoStep}`].forEach((t,i)=>c.fillText(t, 916, 45+i*22)); c.restore();
  }
}

const game = new Game();
window.__shatter = {
  version: 1,
  reset: o => game.reset(o),
  step: t => game.step(t),
  setAutoStep: e => game.setAutoStep(e),
  snapshot: () => game.snapshot(),
  startGame: () => game.startGame(),
  setScore: n => { game.score = Number(n); },
  setLives: n => { game.lives = Number(n); },
  setInvuln: s => { game.ship.invuln = Math.max(0, Number(s)); },
  setShip: st => Object.assign(game.ship, st),
  clearRocks: () => { game.rocks = []; },
  addRock: (size, st = {}) => { const r = game.makeRock(size, st.x ?? 200, st.y ?? 200, st.vx ?? 0, st.vy ?? 0, st.health ?? ROCK[size].hp); game.rocks.push(r); return game.rocks.length - 1; },
  addBullet: (st = {}) => { game.bullets.push({ x: st.x ?? 0, y: st.y ?? 0, vx: st.vx ?? 0, vy: st.vy ?? 0, r: 3, life: st.life ?? 1.5, trail: [] }); return game.bullets.length - 1; },
  spawnSaucer: () => game.spawnSaucer(),
  setSaucer: st => { if (game.saucer) Object.assign(game.saucer, st); },
  removeSaucer: () => { game.saucer = null; },
  setTorpedoReady: ready => { game.torpedoReady = !!ready; game.torpedoRecharge = ready ? 1 : 0; },
  keyDown: c => game.keyDown(c),
  keyUp: c => game.keyUp(c),
  press: c => game.press(c)
};
