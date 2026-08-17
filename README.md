# Shatter

Shatter is a neon top-down space-rock shooter for the browser. The ship flies under inertia while bullets and rocks curve around a central gravity well. Large rocks are armored, the enemy saucer hunts the player, and the ship carries a guided torpedo on a 10-second recharge.

## Install

```bash
npm ci
```

## Development

```bash
npm run dev
```

Open the local Vite URL in a browser.

## Production Build

```bash
npm run build
```

The static site is written to `dist/` and can be served as-is from any static file server.

## Controls

- `Left`/`Right` or `A`/`D`: rotate
- `Up` or `W`: thrust
- `Space`: primary fire
- `F`: guided torpedo
- `Esc` or `P`: pause
- `M`: mute
- Backtick: debug overlay
- Menus: `Up`/`Down`, `Enter` or `Space`, `Esc`

## Automation

The browser exposes `window.__shatter` with the deterministic stepping and setup API described in `specs/instrumentation.md`. Run proof captures with:

```bash
npm run proof
```
