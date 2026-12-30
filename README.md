# VibePoly 3D

A serverless, peer-to-peer 3D property-trading board game for **2 to 8 players** built with React 19, TypeScript, Vite, Tailwind CSS, Three.js, and WebRTC (`trystero`). Play offline with pass-and-play and AI bots, or share an invite link for direct browser-to-browser multiplayer—**no backend server, database, login, or API keys required.**

> **Platform Status:** Desktop and landscape tablet layouts are polished and ready to play. **Mobile portrait layout is currently a work in progress**—see the [Mobile Layout Improvement Plan](docs/mobile-layout-plan.md) for details and planned fixes.

---

## Screenshots

| Lobby & House Rules | 3D Hero Overview |
| :---: | :---: |
| ![VibePoly 3D Lobby and House Rules](docs/screenshots/lobby.png) | ![VibePoly 3D Board Overview](docs/screenshots/board-3d.png) |

| Bird's-Eye Overhead View | Compact 2D Board View |
| :---: | :---: |
| ![Bird's-Eye Overhead 3D View](docs/screenshots/birdeye-3d.png) | ![2D Board View](docs/screenshots/board-2d.png) |

| Title Deed with Quick Trade | Trade Builder & Value Gap Guard |
| :---: | :---: |
| ![Property Title Deed with Trade button](docs/screenshots/deed-trade.png) | ![Trade Builder with pre-selected property and value gap bar](docs/screenshots/trade.png) |

---

## How to Play

### 1. Choose a Mode
- **Local & Bots (Offline):** Configure **2–8 seats** mixing local human players and AI bots (`Easy`, `Medium`, `Hard`). Great for solo games or pass-and-play on a single screen.
- **Online P2P (Multiplayer):** Enter a custom room code (or use the generated one), click **Enter Private Room**, and share the invite link (`#room=<slug>`) with friends via **Copy Invite**.
  - Inside a P2P lobby, player **names**, **accent colors**, and **3D tokens** lock automatically once claimed by another player so no two players collide.
  - Hosts can fill open seats with AI bots and adjust House Rules before starting.
- **Save & Resume:**
  - Use **Export / Import JSON** in the bottom dock to save or reload any match.
  - If you refresh or reopen the site (with or without the `#room=` invite link), VibePoly checks `localStorage` for your last active P2P room and offers a **Rejoin Last Match?** popup if that room is still live.

### 2. Turn Flow
1. **Pre-Roll Management:** Before rolling, manage your empire—upgrade owned color sets, sell buildings, mortgage/unmortgage deeds, or send trades.
2. **Roll & Move:** Click **Roll Dice** (in P2P, peers run a fair SHA-256 Commit-Reveal roll). All landing popups (Buy/Auction, Cards, Casino, Debt) wait until the 3D dice settle and your figure finishes hopping.
3. **Auto-End Turn:** There is no manual **End Turn** button after rolling. Once your landing action resolves, the turn automatically passes to the next player—or immediately stays with you if you rolled **doubles**.
4. **Trading from Anywhere:**
   - Click any player's **Trade icon** in **Players & Activity**.
   - Click any rival player chip under an owned category header in your **Assets** drawer.
   - Click any **owned property space** directly on the 3D or 2D board and press **Trade with {Owner}**—the clicked property is pre-selected automatically when tradable.
   - Off-turn trade offers are **queued** and automatically sent at the start of your next turn if still valid.

---

## Game Rules & Mechanics

- **Currency Formatting:** Values are denominated in Rupees (`₹`) and shown **in full below 6 digits** (e.g., `₹600`, `₹2,200`, `₹15,000`, `₹99,500`). Abbreviation (`K`) is only used at `₹100,000+` (`₹100K`, `₹125.5K`).
- **Board & Property Groups:** 40 spaces featuring bundled Indian & global brand logos across 8 color sets, plus 4 **Payment Platforms** (`Visa`, `Mastercard`, `UPI`, `RuPay`) whose rent scales by count owned, and 2 **Courier Services** (`FedEx`, `DHL`) charging `4×` or `10×` the dice roll.
- **Upgrades & Even-Build Rule:** Complete a color set to collect `2×` base rent and unlock 5 upgrade tiers (**Pop-Up Store → Retail Shop → Flagship Store → Regional Hub → Global HQ**). Upgrades and sales follow the even-build rule when enabled.
- **Special Corners & Tax Spaces:**
  - **Payday (#0):** Collect salary every time you pass (`2×` on exact landing if enabled).
  - **Jail / Just Visiting (#10):** Exit by rolling doubles, paying `₹500` bail, or spending a **Jail Pass** card. Three consecutive doubles send you straight to Jail.
  - **Go to Jail (#30):** Moves you straight to Jail without collecting Payday.
  - **Casino (#20):** Interactive RNG mini-game—pick **1–3 lucky numbers (1–6)**, place a bet, and roll 1 die. Payout scales with risk (`1 pick: 5×`, `2 picks: 2.5×`, `3 picks: 1.5×`). Taxes and missed Casino bets can optionally pool into a jackpot pot.
  - **Taxman Raid (-₹2,000) & Bling Tax (-₹1,000):** Fixed penalties (optionally feeding the Casino jackpot).
- **Context-Aware Event Cards:** **Market News** and **SMS Alert!** popups dynamically rewrite their perspective per observer—the active player sees `"You received..."` while other players see `"<Player> received... you paid ₹500 for your share"`.
- **Live Auctions:** Passing on an unowned property starts a timed simultaneous auction (default `15s`, customizable **`10–30s`**) with a configurable starting bid floor (`10%–100%` of list price).
- **Mortgages & Foreclosure:** Mortgage unbuilt deeds for instant cash; redeem at `+10%` interest. Mortgaged deeds carry a countdown (**default `8` owner turns**, customizable `4–16`). If not unmortgaged before the countdown hits zero, the property **reverts to the bank** for anyone to purchase again.
- **Debt Settlement & Bankruptcy:** When unable to cover a payment, a dedicated **Debt Settlement** modal guides you through selling upgrades or mortgaging deeds with inline countdown warnings. Declaring bankruptcy transfers remaining cash to the creditor and **returns ALL properties back to the bank** (unowned, unbuilt, unmortgaged) so other players can buy them immediately upon landing.
- **Fair Trading & Value Gap Cap:** Trades support cash + unbuilt deeds + Jail Pass cards with a live fairness comparator. A customizable **Max Trade Gap** (default **`₹5,000`**, adjustable `₹0–₹25,000`) **blocks both sides symmetrically** if `|offerTotal - requestTotal|` exceeds the limit.
- **Disconnection Recovery & Majority Voting (P2P):**
  - When a peer disconnects in a live match, the host can propose either **Skip Turns** or **Hard Bot Proxy**.
  - **Human-only voters** decide by majority; while voting is open or tied, disconnected players' turns are safely skipped.
  - When activated, the proxy always runs at **Hard** bot difficulty for fairness, and automatically hands control back the instant the player reconnects.

### House Rules Presets

| Setting | Classic | Turbo 45m | Chaos | Range |
| --- | :---: | :---: | :---: | --- |
| Starting Cash | `₹15,000` | `₹20,000` | `₹25,000` | `₹10,000 – ₹50,000` |
| Payday Salary | `₹2,000` | `₹3,000` | `₹4,000` | `₹1,000 – ₹5,000` |
| Auction Start Floor | `10%` | `10%` | `10%` | `10% – 100%` |
| Auction Time Limit | `15s` | `10s` | `20s` | `10s – 30s` |
| Max Trade Value Gap | `₹5,000` | `₹5,000` | `₹5,000` | `₹0 – ₹25,000` |
| Mortgage Expiry | `8 turns` | `8 turns` | `8 turns` | `4 – 16 turns` |
| Casino Jackpot Pot | Off | Off | On | Toggle |
| 2× Exact Payday | Off | On | On | Toggle |
| Turn Timer | Off | Off | Off | `Off / 30s / 60s / 90s` |

---

## Tech Stack

| Layer | Technology | Role |
| --- | --- | --- |
| **UI Framework** | React `19.0.1` + TypeScript `7.0.2` | Component architecture, strict typing, hooks |
| **Build Tool** | Vite `8.3.0` (`base: './'`) | Fast dev server, static relative-path bundle for any host |
| **Styling** | Tailwind CSS `4.3.3` (`@tailwindcss/vite`) | Utility-first dark HUD styling & crisp modal hierarchy |
| **3D Engine** | Three.js `0.188.0` (vanilla) | Custom procedural board, canvas texture atlas, tumbling dice, sculpted player tokens, 3D upgrade towers, dynamic camera presets |
| **Icons** | `lucide-react` `0.546.0` | Consistent vector UI iconography |
| **P2P Networking** | `trystero` `0.27.0` | Serverless WebRTC data channels & peer discovery |
| **Fair RNG** | Web Crypto API (`crypto.subtle`) | Browser-native SHA-256 Commit-Reveal dice rolls |
| **Assets** | **41** locally bundled SVG brand logos (`src/assets/logos/`) | Zero external image requests; works fully offline |
| **Tests** | Node built-in `node:test` + `tsx` | 27 deterministic unit tests for rules, economy, P2P lobby merging, trading, foreclosure & voting |

---

## Architecture: Platform-Independent Serverless Multiplayer

VibePoly 3D is intentionally engineered to run identically from **any static host** (GitHub Pages, Netlify, Cloudflare Pages, local `file://`/preview servers, or any modern browser on Windows/macOS/Linux/ChromeOS/tablets) without relying on a custom backend:

1. **Zero-Server WebRTC Full Mesh (`trystero`):**
   - Peers connect directly browser-to-browser using WebRTC data channels organized around three typed channels: `vp_action` (game actions), `vp_roll` (commit-reveal packets), and `vp_sync` (state snapshots).
   - No proprietary server, region lock, or database credentials exist—deploying the app is just serving static HTML/JS/CSS.
2. **Hash-Based Room Invites (`#room=<slug>`):**
   - Encoding rooms in the URL **hash** rather than a server route works on every static host (including GitHub Pages subpaths) with zero server rewrite rules.
   - `vite.config.ts` sets `base: './'` so all bundled scripts and 41 SVG logos resolve cleanly regardless of mount path.
3. **Pure Deterministic State Reducer (`src/game/reducer.ts`):**
   - All game rules live in pure TypeScript functions decoupled from React and Three.js. Every peer applies identical ordered actions (`GameAction`) against the same state shape (`GameState`), making replay, testing, and cross-browser sync predictable.
4. **Conflict-Free Lobby Merging & Majority-Version Sync:**
   - Equal-version solo lobbies created simultaneously merge deterministically via `mergeLobbyStates`, auto-resolving duplicate names, colors, or 3D tokens while preserving a single host.
   - During active play, late joiners or reconnecting peers request snapshots from connected peers and adopt the majority/highest `stateVersion` automatically.
5. **Anti-Cheat SHA-256 Commit-Reveal Dice (`src/game/rng.ts`):**
   - Relies strictly on the W3C standard `crypto.subtle` API—available across all modern desktop and mobile browsers—so no peer can rig dice outcomes or depend on a central RNG server.
6. **Hardware-Agnostic Rendering & Offline Persistence:**
   - `VibePolyStage` detects software/low-end WebGL renderers and scales DPR, anisotropy, and shadows automatically (`Auto` / `Eco` / `Balanced` / `High`), with a one-click **2D board fallback** and automatic WebGL context-loss recovery.
   - Active P2P sessions (`roomId`, `playerId`, timestamp) are saved in `localStorage`, and `probeRoomLive()` silently pings the room on return so reconnection works even if a user lost their invite link.

> **Network Caveat:** P2P multiplayer relies on public WebRTC signaling relays via `trystero`. Strict corporate or school firewalls/NATs may block peer-to-peer WebRTC connections; **Local Pass-and-Play and AI bot matches work 100% offline**.

---

## Mobile Layout (Work in Progress)

Small portrait phone screens (`< 768px`) are **still a work in progress**. Currently:
- Side drawers (`Assets` and `Players & Activity`) can overlap on narrow portrait viewports if left open from desktop width.
- Fixed landscape camera distances crop the left/right edges of the 3D board on tall portrait phones.
- The bottom dock overflows horizontally past `Follow`, hiding utility toggles without scrolling.

<p align="center">
  <img src="docs/screenshots/mobile-wip.png" alt="Current mobile portrait layout (WIP)" width="260" />
</p>

Desktop and landscape tablet layouts are unaffected. Read the full, phased upgrade roadmap in **[docs/mobile-layout-plan.md](docs/mobile-layout-plan.md)**.

---

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the local Vite dev server on port 3000 |
| `npm run build` | Build the static production bundle into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run TypeScript typechecking (`tsc --noEmit`) |

### Unit Tests

```bash
npx --yes tsx --test src/game/rules.test.ts
```

---

## Deploying to GitHub Pages

This repository is preconfigured for zero-config GitHub Pages deployment via `.github/workflows/deploy.yml` and relative asset paths (`base: './'`):

1. Push your code to the `main` branch.
2. Open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. The workflow builds `dist/`, adds `.nojekyll`, and publishes to `https://<your-username>.github.io/<repo-name>/`.
