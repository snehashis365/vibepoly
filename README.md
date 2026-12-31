# VibePoly 3D

A 3D property-trading board game for **2 to 8 players** built with React 19, TypeScript, Vite, Tailwind CSS, Three.js, WebRTC (`trystero`), and optional Cloudflare Durable Objects. Play offline with pass-and-play and AI bots, jump into serverless browser-to-browser **P2P** rooms, or use **Cloud Hosted** WebSocket rooms for NAT-proof multiplayer.

> **Highlights:** Hybrid **Medallion → Chess Pawn** 3D avatar tokens (supporting uploaded profile pictures & initials), smart **Auto-Cam** that zooms in on moves and holds during buy decisions, a prominent centered Buy/Auction card, turn-based local auctions, a **Meme Soundboard**, **`1×` / `2×` speed mode**, and full host rematch/lobby controls.

---

## Screenshots

| Lobby & Medallion Finish Picker | 3D Hero Overview |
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
- **Cloud Hosted (Recommended Online):** Create or join an authoritative Cloudflare Durable Object room over WebSockets (`#cloud=<slug>`). Zero NAT/relay issues, server-side RNG, and instant auction sequencing.
- **Online P2P (Serverless):** Enter a custom room code (or use the generated one), click **Create / Join**, and share the invite link (`#room=<slug>`) with friends via **Copy Invite**.
  - Inside a lobby, player **names**, **accent colors**, and **metallic medallion rim finishes** lock automatically once claimed by another player so no two players collide.
  - Hosts can fill open seats with AI bots and adjust House Rules before starting.
- **Local & Bots (Offline):** Configure **2–8 seats** mixing local human players and AI bots (`Easy`, `Medium`, `Hard`). Great for solo games or pass-and-play on a single screen.
- **Save & Resume:**
  - Use **Export / Import JSON** in the bottom dock to save or reload any match.
  - If you refresh or reopen the site, VibePoly checks `localStorage` for your last active P2P room and offers a **Rejoin Last Match?** popup if that room is still live.

### 2. Customize Your 3D Piece
In the Lobby profile panel:
- Upload an optional **profile picture** (hover the avatar circle to reveal the edit icon) — compressed to a 128×128 JPEG, stored in `localStorage`, and projected directly onto your 3D token.
- Without a photo, your token cleanly displays bold **1–2 letter initials**.
- Pick from **8 Accent Colors** and **8 Metallic Rim Finishes** (*Gold Brass*, *Brushed Chrome*, *Copper Bronze*, *Rose Gold*, *Obsidian*, *Champagne*, *Cobalt Steel*, *Royal Pearl*).
- On the board, **idle players** sit as low-profile poker-chip medallions; the **active player** smoothly rises into a sculpted chess pawn with a floating camera-facing avatar orb (waiting until every hop finishes before transitioning to the next player).

### 3. Camera, Pacing & Controls
- **Smart Auto-Cam (default `ON` in `Overview`):** Automatically zooms in and tracks moving pieces, holds the close-up while you decide whether to Buy or Auction, and smoothly eases back out to `Overview` afterward. Toggle **`Auto-Cam ON/OFF`** anytime in the dock (persisted in `localStorage`).
- **Camera Presets:** Switch freely between **`Overview`**, **`Follow`** (persistent close-up tracking across hops & turn changes), **`Dice`** (dynamically frames each roll's seeded landing spot), and **`Bird's-Eye`** (overhead view of all 40 spaces). Clicking any tile highlights it with a gold selection ring on both 3D and 2D boards.
- **Speed Toggle (`1×` / `2×`):** Speeds up 3D dice/hop animations and bot/card delays (persisted in `localStorage`).
- **Keyboard Shortcuts:**
  - `Space` / `Enter` — Roll dice, buy landed property, or dismiss active Card/Rent modals.
  - `Esc` — Close/minimize active modals (`DeedModal`, `TradeModal`, `CardModal`, `RentModal`, `DebtModal`).
  - `H` — Hide / show HUD controls.
  - Local Turn-Based Auctions: `P` to Pass, `1`–`4` for quick bids.

### 4. Host Match Controls & Rematches
- Clicking the **Home** button during an active match opens a confirmation dialog:
  - **Host:** Choose **`End Match & Show Standings`**, **`Return to Lobby (Keep Players)`**, or **`Disband & Main Menu`**.
  - **Guest:** Choose **`Leave Match`**.
- When a match finishes naturally, the **Game Over** modal offers **`Rematch (Current Lobby)`**, **`Keep Lobby`**, or **`Disband & Menu`**.

### 5. Turn Flow
1. **Pre-Roll Management:** Before rolling, manage your empire—upgrade owned color sets, sell buildings, mortgage/unmortgage deeds, or send trades.
2. **Roll & Move:** Click **Roll Dice** (or press `Space`/`Enter`). All landing popups wait until the 3D dice settle and your piece finishes hopping.
3. **Prominent Buy / Auction Decision:** Landing on an unowned property opens a centered decision card with brand logo, **`Completes Full Set!`** / **`X of Y owned`** badge, **Price / Cash / Left After**, rent snapshot, and quick **Buy** / **Send to Auction** buttons.
4. **Auto-End Turn:** Once your landing action resolves, the turn automatically passes—or stays with you if you rolled **doubles** (3rd consecutive double sends you to Jail, with a dock warning at streak 2).
5. **Trading from Anywhere:** Trade from **Players & Activity**, category rival chips in **Assets**, or directly from any owned tile's **Title Deed**. Off-turn trades queue automatically for your next turn.

---

## Game Rules & Mechanics

- **Currency Formatting:** Values are denominated in Rupees (`₹`) and shown **in full below 6 digits** (e.g., `₹600`, `₹2,200`, `₹15,000`, `₹99,500`). Abbreviation (`K`) is only used at `₹100,000+` (`₹100K`, `₹125.5K`).
- **Board & Property Groups:** 40 spaces featuring bundled Indian & global brand logos across 8 color sets, plus 4 **Payment Platforms** (`Visa`, `Mastercard`, `UPI`, `RuPay`) whose rent scales by count owned, and 2 **Courier Services** (`FedEx`, `DHL`) charging `4×` or `10×` the dice roll.
- **Upgrades & Even-Build Rule:** Complete a color set to collect `2×` base rent and unlock 5 upgrade tiers (**Pop-Up Store → Retail Shop → Flagship Store → Regional Hub → Global HQ**). Upgrades and sales follow the even-build rule when enabled.
- **Special Corners & Tax Spaces:**
  - **Payday (#0):** Collect salary every time you pass (`2×` on exact landing if enabled).
  - **Jail / Just Visiting (#10):** Exit by rolling doubles, paying `₹500` bail, or spending a **Jail Pass** card.
  - **Go to Jail (#30):** Moves you straight to Jail without collecting Payday.
  - **Casino (#20):** Interactive RNG mini-game—pick **1–3 lucky numbers (1–6)**, place a bet, and roll 1 die. Payout scales with risk (`1 pick: 5×`, `2 picks: 2.5×`, `3 picks: 1.5×`).
  - **Taxman Raid (-₹2,000) & Bling Tax (-₹1,000):** Fixed penalties (optionally feeding the Casino jackpot).
- **Live Auctions:**
  - **Online (P2P & Cloud):** Timed simultaneous auction (`10–30s`, default `15s`) with bidder status chips (`Leading` / `Passed`) and configurable starting bid floor (`10%–100%`).
  - **Local & Bots:** **Turn-based round-robin auction** with no racing timer—cycles smoothly through eligible human bidders while bots bid/pass automatically.
- **Meme Soundboard:** Trigger sound clips with cooldown protection, customize match-wide event sound slots (heavy/light rent, penalty, bankruptcy), and toggle penalty audio anytime.
- **Mortgages & Foreclosure:** Mortgage unbuilt deeds for instant cash; redeem at `+10%` interest. Mortgaged deeds revert to the bank if not redeemed within the countdown (**default `8` owner turns**, customizable `4–16`).
- **Debt Settlement & Bankruptcy:** Dedicated **Debt Settlement** modal guides you through selling upgrades or mortgaging deeds. Declaring bankruptcy transfers remaining cash to the creditor and returns all properties unowned to the bank.
- **Fair Trading & Value Gap Cap:** Customizable **Max Trade Gap** (default **`₹5,000`**, adjustable `₹0–₹25,000`) blocks trades if `|offerTotal - requestTotal|` exceeds the limit.
- **Disconnection Recovery & Majority Voting (Online):** When a peer disconnects, the host can propose **Skip Turns** or **Hard Bot Proxy**, decided by majority vote of connected human players.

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

## Experimental: Card Game (UNO)

An experimental 2–8 player 3D card game (**UNO**) is currently included using similar Cloudflare Durable Object WebSocket logic (with server-side hidden hands, shared VibePoly profile & avatar, stacking/house-rule toggles, and a 2D fallback). It can be opened directly via `#uno` or `?game=uno` and will be moved to its own dedicated repository in the future.

---

## Tech Stack

| Layer | Technology | Role |
| --- | --- | --- |
| **UI Framework** | React `19.0.1` + TypeScript `7.0.2` | Component architecture, strict typing, hooks |
| **Build Tool** | Vite `8.3.0` (`base: './'`) | Fast dev server, static relative-path bundle for any host |
| **Styling** | Tailwind CSS `4.3.3` (`@tailwindcss/vite`) | Utility-first dark HUD styling & smooth entrance animations |
| **3D Engine** | Three.js `0.188.0` (vanilla) | Procedural board, texture atlas, tumbling dice, hybrid avatar tokens, 3D upgrade towers, smart Auto-Cam |
| **Icons** | `lucide-react` `0.546.0` | Consistent vector UI iconography |
| **Networking** | Cloudflare Workers + Durable Objects & `trystero` `0.27.0` | Authoritative Cloud WebSockets + serverless WebRTC P2P |
| **Fair RNG** | Web Crypto API (`crypto.subtle`) | Browser-native SHA-256 Commit-Reveal dice rolls |
| **Assets** | **41** locally bundled SVG brand logos + SVG favicon | Zero external image requests; works fully offline |
| **Tests** | Node built-in `node:test` + `tsx` | Deterministic unit tests for rules, economy, P2P lobby merging, trading, foreclosure & voting |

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

## Deployment

### Frontend (GitHub Pages)
Preconfigured via `.github/workflows/deploy.yml` with relative paths (`base: './'`):
1. Push your code to the `main` branch.
2. Open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. The workflow builds `dist/`, adds `.nojekyll`, and publishes automatically.

### Cloud Hosted Backend (Cloudflare Worker)
Whenever `src/game/reducer.ts` or `worker/` changes, redeploy the Worker:
```bash
cd worker && npx wrangler deploy
```
