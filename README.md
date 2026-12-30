# VibePoly 3D

A serverless, peer-to-peer 3D property-trading board game for 2 to 8 players built with React 19, TypeScript, Vite, Tailwind CSS, Three.js, and WebRTC (`trystero`). Play locally with pass-and-play and AI bots, or share an invite link for direct browser-to-browser multiplayer—no backend server, database, or API keys required.

## Features

- **Serverless P2P Multiplayer & Local Mode**
  - Host private rooms encoded in the URL hash (`#room=<slug>`) and invite friends directly via **Copy Invite Link**.
  - Full-mesh WebRTC networking via `trystero` with deterministic action-based state sync and majority-version reconnect recovery.
  - Local Pass-and-Play mode with configurable AI bots (`Easy`, `Medium`, `Hard`) for solo play or filling empty seats.
- **Anti-Cheat Commit-Reveal Dice**
  - Uses the browser's Web Crypto API (`crypto.subtle`) for SHA-256 Commit-Reveal dice rolls across connected peers.
- **Interactive 3D Board & 2D Compact View**
  - Custom Three.js board with real-world brand tiles (28 locally bundled SVG logos—zero external network requests), 3D dice tumbling before token movement, sculpted color-coded player figures with overhead location pin blips, active-turn beacons, and 3D upgrade buildings/HQ towers.
  - Toggleable **2D** view, graphics quality selector (`Auto` / `Eco` / `Balanced` / `High`), and automatic WebGL context-loss fallback.
- **Customizable House Rules**
  - Presets (`Classic`, `Turbo`, `Chaos`) plus granular controls: starting cash, Payday salary, 2x exact-landing salary, Cashback Lounge jackpot, mandatory auctions, auction starting price (`10%–100%`), even-build rule, multiple builds per turn, and Jail rent rules.
- **Side-by-Side Trade Comparison**
  - Trade cash, brands, and Jail Pass cards with live value totals, fairness balance indicator, and monopoly completion badges.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000` (or `http://localhost:5173` if Vite selects its default port).

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the local development server on port 3000 |
| `npm run build` | Build the static production bundle into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run TypeScript typechecking (`tsc --noEmit`) |

### Unit Tests

```bash
npx --yes tsx --test src/game/rules.test.ts
```

## Deploying to GitHub Pages

This repository is preconfigured for GitHub Pages with relative asset paths (`base: './'` in `vite.config.ts`) and an automated workflow at `.github/workflows/deploy.yml`.

1. Push your code to the `main` branch.
2. In your GitHub repository, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. The workflow builds `dist/`, adds `.nojekyll`, and publishes the site to `https://<your-username>.github.io/<repo-name>/`.

> **Note:** P2P multiplayer rooms rely on public WebRTC signaling relays via `trystero`. Strict corporate or school networks/firewalls may block peer-to-peer WebRTC connections; Local Pass-and-Play and AI bot matches work completely offline.
