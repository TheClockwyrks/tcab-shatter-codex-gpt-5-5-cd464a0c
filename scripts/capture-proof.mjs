import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const dist = path.join(root, "dist");
const proof = path.join(root, "proof");
mkdirSync(proof, { recursive: true });

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".webm": "video/webm"
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  let file = path.join(dist, url.pathname === "/" ? "index.html" : url.pathname);
  if (!file.startsWith(dist) || !existsSync(file)) file = path.join(dist, "index.html");
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": mime[path.extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404); res.end("not found");
  }
});

await new Promise(resolve => server.listen(4173, "127.0.0.1", resolve));
const browser = await chromium.launch({ args: ["--no-sandbox"] });

async function pageWithVideo(name) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    recordVideo: { dir: proof, size: { width: 1280, height: 720 } }
  });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__shatter);
  return { context, page, name };
}

async function still(name, setup) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__shatter);
  if (setup) await setup(page);
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(proof, name) });
  await context.close();
}

await still("title.png");

await still("gameplay.png", async page => {
  await page.evaluate(() => {
    const s = window.__shatter;
    s.reset({ seed: 9 }); s.startGame(); s.step(181); s.clearRocks();
    s.setShip({ x: 265, y: 470, vx: 80, vy: -30, angle: -0.38, invuln: 0 });
    s.addRock("large", { x: 850, y: 175, vx: -85, vy: 40 });
    s.addRock("large", { x: 980, y: 545, vx: -70, vy: -35, health: 2 });
    s.addRock("medium", { x: 520, y: 220, vx: 35, vy: 80 });
    s.addRock("small", { x: 1090, y: 330, vx: -140, vy: 20 });
    s.addBullet({ x: 280, y: 415, vx: 540, vy: -115, life: 1.5 });
    s.step(54);
  });
});

await still("game-over.png", async page => {
  await page.evaluate(() => {
    const s = window.__shatter;
    s.reset({ seed: 13 }); s.startGame(); s.step(181); s.clearRocks(); s.setLives(1); s.setInvuln(0);
    s.setShip({ x: 640, y: 560, vx: 0, vy: 0, angle: -Math.PI / 2 });
    s.addRock("large", { x: 640, y: 560, vx: 0, vy: 0 });
    s.step(1);
  });
});

await still("warhead.png", async page => {
  await page.evaluate(() => {
    const s = window.__shatter;
    s.reset({ seed: 21 }); s.startGame(); s.step(181); s.clearRocks();
    s.setShip({ x: 235, y: 360, vx: 0, vy: 0, angle: -0.08, invuln: 0 });
    s.addRock("large", { x: 980, y: 520, vx: -30, vy: -20, health: 1 });
    s.addRock("large", { x: 760, y: 310, vx: -20, vy: 15, health: 3 });
    s.addRock("medium", { x: 560, y: 385, vx: 55, vy: -60 });
    s.press("KeyF");
    s.step(62);
  });
});

async function record(name, setup, ticks, batch = 2) {
  const { context, page } = await pageWithVideo(name);
  await setup(page);
  for (let i = 0; i < ticks; i += batch) {
    await page.evaluate(n => window.__shatter.step(n), batch);
    await page.waitForTimeout(1000 / 60);
  }
  const video = page.video();
  await context.close();
  const videoPath = await video.path();
  const target = path.join(proof, name);
  copyFileSync(videoPath, target);
  if (videoPath !== target) rmSync(videoPath, { force: true });
}

await record("gravity.webm", async page => {
  await page.evaluate(() => {
    const s = window.__shatter;
    s.reset({ seed: 31 }); s.startGame(); s.step(181); s.clearRocks();
    s.setShip({ x: 160, y: 555, vx: 0, vy: 0, angle: -0.32, invuln: 0 });
    s.addRock("large", { x: 470, y: 155, vx: 185, vy: 25 });
    s.addRock("medium", { x: 820, y: 575, vx: -170, vy: -35 });
    s.addRock("small", { x: 930, y: 255, vx: -125, vy: 70 });
    s.addBullet({ x: 185, y: 420, vx: 560, vy: -35, life: 1.5 });
    s.addBullet({ x: 190, y: 445, vx: 535, vy: -75, life: 1.5 });
  });
}, 210);

await record("torpedo.webm", async page => {
  await page.evaluate(() => {
    const s = window.__shatter;
    s.reset({ seed: 41 }); s.startGame(); s.step(181); s.clearRocks();
    s.setShip({ x: 210, y: 400, vx: 0, vy: 0, angle: -0.16, invuln: 0 });
    s.addRock("large", { x: 760, y: 290, vx: -30, vy: 5, health: 2 });
    s.addRock("medium", { x: 950, y: 540, vx: -20, vy: -40 });
    s.press("KeyF");
  });
}, 170);

await browser.close();
server.close();
