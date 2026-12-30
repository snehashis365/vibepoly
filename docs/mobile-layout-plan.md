# VibePoly 3D — Mobile Layout Improvement Plan

> **Scope constraint:** Desktop (`>= 1200px`) and tablets in **landscape** orientation are already finalized and must **not** change visually or structurally. Every change in this plan is gated behind compact breakpoints (`max-width: 1023px` / portrait phones and narrow split-screen windows) and `matchMedia` resize listeners.

## 1. Current Mobile Issues (Observed at `390×844`)

![Current mobile layout (WIP)](./screenshots/mobile-wip.png)

Testing the live app on a standard portrait smartphone (`390×844`) reveals five concrete layout defects:

1. **Overlapping Side Drawers (`AssetsDrawer` & `RosterTradeDrawer`)**
   - Both sidebars default to `open` when initialized at desktop width (`>= 1200px`) and do not auto-collapse if the viewport shrinks or rotates into portrait.
   - Each drawer is `w-[240px] max-w-[82vw]`, so when both are open on a `390px` screen (`480px > 390px`), they stack directly on top of each other and completely block the board.
2. **3D Board Cropped on Portrait Aspect Ratios**
   - Both `Overview` (`position: (0, 32, 26.5)`) and `Bird's-Eye` (`position: (0, 42, 0.8)`) use fixed camera distances tuned for `16:9` landscape screens.
   - On narrow portrait screens (`aspect ≈ 0.46`), horizontal FOV shrinks dramatically and crops the left and right edges of the 40-space board.
3. **Horizontal Overflow in `BottomDock`**
   - Action buttons, camera presets (`Bird's-Eye`, `Overview`, `Follow`), graphics tier `<select>`, `2D` toggle, audio mute, export/import, and hide-HUD all live on one `overflow-x-auto` row.
   - On `390px` screens, everything past `Follow` (`Auto`, `2D`, audio, save/load, hide HUD) is clipped off-screen with no obvious scroll cue.
4. **Tiny 2D Board Tiles & Touch Targets**
   - The `11×11` CSS Grid inside `Board2DFallback` compresses 40 spaces to `~32×32px` on `390px` phones—below the `44×44px` recommended touch target and too small to read brand prices comfortably without pinch-zoom.
5. **Long Vertical Scroll in Lobby & Dual-Column Trade Modal**
   - The Lobby stacks Profile, Local Seats/P2P Room, and House Rules into one long scroll list.
   - The Trade Modal works as a single column on small screens, but its Value Gap Comparison block scrolls away from the offer/request controls.

---

## 2. Target Breakpoints (Desktop & Landscape Tablet Protected)

| Viewport Class | Breakpoint Rule | Layout Mode |
| --- | --- | --- |
| **Desktop & Landscape Tablet** | `>= 1024px` (and landscape `>= 900px` wide) | **Unchanged** — floating left Assets sidebar, floating right Players & Feed sidebar, single-row `BottomDock`, current 3D camera distances |
| **Compact Tablet / Split-Screen** | `768px – 1023px` | Side drawers start collapsed, mutually exclusive overlay drawers, compact `BottomDock` |
| **Portrait Phone** | `< 768px` (or portrait `< 900px`) | Bottom-sheet HUD architecture, two-tier mobile action bar, aspect-aware 3D camera framing, zoomable 2D board |

---

## 3. Proposed Mobile Architecture

### Phase 1 — Drawer & Chrome Safety (Quickest High-Impact Win)
- **Resize-aware auto-collapse (`src/App.tsx`)**: Listen to `window.matchMedia('(min-width: 1200px)')` so shrinking/rotating below desktop width automatically collapses both drawers cleanly.
- **Mutual exclusion on `< 1024px`**: Opening **Assets** automatically closes **Players & Activity** (and vice versa), with a subtle dimmed backdrop tapping out to close.
- **Convert drawers to slide-up bottom sheets on `< 768px`**:
  - Anchor `Assets` and `Players & Activity` to the bottom (`inset-x-0 bottom-0 max-h-[70dvh] rounded-t-2xl`) with a drag-handle bar and close button.
  - Keep side-mounted drawers unchanged for `>= 768px` landscape / `>= 1024px` desktop.
- **Dynamic viewport & safe-area support (`index.html` + `src/index.css`)**:
  - Use `100dvh` instead of `100vh` so mobile browser URL bars never clip the bottom dock.
  - Add `viewport-fit=cover` and apply `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` padding to the top bar, bottom dock, and bottom sheets.

### Phase 2 — Mobile Action Bar & Quick HUD Strip
- **Compact Two-Tier Bottom Dock (`< 768px`)**:
  - **Primary Row (always visible, zero horizontal scroll)**: Left button toggles **Assets** sheet (showing live cash pill e.g. `₹15,000`), center holds the **primary contextual CTA** (`Roll Dice`, `Buy / Auction`, `Settle Debt`, `Moving…`), right button toggles **Players / Feed** sheet (with unread dot badge for pending trades or disconnect votes).
  - **Secondary Quick Tools Row (collapsed behind a compact `More` / `⋯` popover button)**: `Bird's-Eye`, `Overview`, `Follow`, `2D / 3D`, Graphics Tier (`Auto` / `Eco` default suggestion on mobile), `Mute`, `Export/Import JSON`, `Hide HUD`.
- **Streamlined Top Status Pill (`< 768px`)**:
  - Show only `VibePoly` mark, active player dot + name, turn number, and lobby icon—truncating long names cleanly with `max-w` so nothing wraps onto two lines.

### Phase 3 — Aspect-Aware 3D Camera & Touch Controls
- **Responsive camera framing (`src/three/VibePolyStage.ts`)**:
  - Compute the minimum camera distance from `boardHalfExtent`, vertical `fov`, and `camera.aspect` so the **entire board width** fits with comfortable horizontal margin even on `9:19.5` portrait phones:
    ```ts
    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * camera.aspect);
    const fitDistH = boardHalfSpan / Math.tan(hFovRad / 2);
    const fitDistV = boardHalfSpan / Math.tan(vFovRad / 2);
    const fitDistance = Math.max(fitDistH, fitDistV) * paddingFactor;
    ```
  - Apply the same aspect scaling to both `overview` and `topdown` (**Bird's-Eye**) presets whenever `aspect < 1.1` (leaving desktop/landscape tablet coordinates **exact and unchanged**).
- **Touch gesture polish**:
  - Set `touch-action: none` on the canvas mount container so OrbitControls handles 1-finger orbit and 2-finger pinch-zoom without fighting browser pull-to-refresh or page bounce.
  - Distinguish quick tap (`< 8px` pointer delta) from drag-orbit so players don't accidentally open a Title Deed popup while panning the board.

### Phase 4 — Readable Mobile 2D Board & Modals
- **Pan & Zoom 2D Board (`Board2DFallback.tsx`)**:
  - On `< 768px`, wrap the 2D board in a smooth pinch/double-tap zoom container (`1×` fit-to-screen overview ↔ `2.2×` readable close-up) with a subtle `"Tap to zoom"` hint and `"Center on active player"` button.
  - When zoomed out, prioritize the color strip, compact logo, and player dot chip; reveal exact prices cleanly as you zoom in or tap any space.
- **Tabbed Mobile Lobby (`LobbyModal.tsx`)**:
  - On `< 768px`, split the lobby into 3 clean horizontal tabs (**Profile**, **Players**, **Rules**) above the sticky **Start Match / Enter Room** footer so there is minimal scrolling and the primary CTA is always reachable with one thumb.
- **Sticky Summary Trade Modal (`TradeModal.tsx`)**:
  - Keep the **Value Gap & Fairness Meter** sticky above the Cancel / Send Trade Offer footer on mobile so users always see whether their offer is within the `₹5,000` (or custom) gap cap while toggling properties and typing cash amounts.
  - Use `inputMode="numeric"` on cash inputs to pull up the clean mobile number pad immediately.
- **Deed, Debt, Casino & Auction Modals**:
  - Render `DeedModal`, `DebtModal`, `CasinoModal`, and `AuctionBar` as full-width bottom-anchored cards on `< 768px` with `>= 44px` tap targets.
  - Ensure `AuctionBar` never overlaps the `BottomDock` primary button while bidding is live.

---

## 4. Mobile Performance Considerations

- Default `graphicsTier: 'auto'` should favor **Eco / Balanced** settings on mobile GPUs (cap `dpr` to `1.5`, simplify shadow map resolution to `1024`, skip unnecessary post-processing) to preserve battery and prevent thermal throttling during long P2P matches.
- Keep `visibilitychange` handling mindful of mobile backgrounding: when a phone user switches apps briefly and returns, silently trigger `RECONNECT_PLAYER` + `requestMajoritySync()` so their turn and board state catch up instantly without stale UI.

---

## 5. Verification Matrix (Before Shipping Mobile Updates)

| Device Preset | Viewport | Key Checks |
| --- | --- | --- |
| Small Android | `360×800` | Zero drawer overlap, full primary dock visible, lobby tabs switch smoothly |
| Standard iPhone | `390×844` | Full 3D board fits inside portrait viewport (Overview & Bird's-Eye), bottom sheets open/close cleanly, safe-area padding respected |
| Tablet Portrait | `768×1024` | Drawers collapse cleanly, zoomable 2D board and modals feel roomy |
| Tablet Landscape | `1024×768` | Unchanged desktop-style floating layout verified intact |
| Desktop | `1440×900` | **Zero regression** against existing finalized screenshots |
