# AGENTS.md

Notes for coding agents, and for anyone opening a pull request.

## Commands

- `npm install`
- `npm run dev`: scans `public/songs` (symlinked packs work), serves http://localhost:3000/stepmania99/
- `npx vitest run`: tests (`tests/**/*.test.ts`, jsdom)
- `npx tsc --noEmit`: typecheck
- `npm run build`: what GitHub Pages deploys on every push to `main`

## Conventions

- `docs/decisions.md`: why the clock, the judge and the renderer work the way they do. Read it before touching timing
- Most files open with a comment block that says what the file does and why. Keep it up to date
- Settings and records live in `localStorage`, through `src/ui/storage.ts`. Saved data is checked on load: anything malformed falls back to the default
- Player options are declared once in `src/ui/options.ts`: label, hotkeys, hint, value

## Every change

- Comes with tests: a new feature, a fix, a behavior change
- Run `npx vitest run` and `npx tsc --noEmit` before opening a pull request

## Screenshots

- Screenshots can come from headless Chrome (for example with Playwright). WebGL needs `--use-angle=swiftshader --enable-unsafe-swiftshader`, and the title screen needs Enter before song select
- To show gamepad or dance pad input, fake it by overriding `navigator.getGamepads` in an init script
