# Tethered (Rope Bound) — 2-Player Online Co-op Game

A lightweight, fast-loading, cross-platform 2-player cooperative browser game built with **HTML5 Canvas**, **vanilla JavaScript**, **Web Audio API**, **Node.js**, and **Socket.io**.

## Project Files
- `index.html` — Minimal flat-vector UI (home, lobby, level select, HUD, quick-chat popup, touch controls, disconnect overlay)
- `style.css` — Responsive flat-cartoon styling for desktop and mobile phones
- `game.js` — Complete 2D engine, Verlet rope physics, Web Audio synth, Socket.io sync + interpolation, and all 6 cooperative levels
- `server.js` — Lightweight Node.js + Socket.io room server (4-digit codes, strict 2-player lock, 60s reconnect grace window, compact volatile packet relay)
- `package.json` — Dependencies (`express`, `socket.io`) and start script

## Controls
- **Desktop:**
  - `WASD` or `Arrow Keys` — Move & Jump (and switch rails in Level 4 / steer boat in Level 2)
  - `Space`, `E`, `Shift`, or `Mouse Click` — Action (Anchor / Pull rope, Row boat, Fire cannon/blaster, Latch boss ring)
  - Quick Chat — Click the bottom-right chat bubble icon to pop up one-tap speech bubbles (`Jump!`, `Wait!`, `Pull!`, `Go!`, `Help!`, `Look!`)
- **Mobile (Auto-Detected):**
  - Left virtual joystick — Move / Steer / Aim
  - Right buttons — `JUMP` and `ACTION`
- **Local Test Mode (No Server Needed):**
  - `P1 (Blue)`: `WASD` + `Space`
  - `P2 (Orange)`: `Arrow Keys` + `Shift`/`Enter` (or leave idle and smart AI assists you automatically!)

## Run Locally (Step-by-Step)
1. **Install Node.js** (v18+ recommended) from https://nodejs.org/ if you don't already have it installed.
2. Open a terminal inside this project folder:
   ```bash
   cd "d:\source\Web Development\Online Game"
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Start the server:
   ```bash
   npm start
   ```
5. Open your browser to `http://localhost:3000`.
6. To test 2-player online play locally:
   - Open `http://localhost:3000` in **Tab 1** → click **Create Room** → note the 4-digit code (or copy the share link).
   - Open the share link (or `http://localhost:3000`) in **Tab 2** (or another device on your Wi-Fi) → enter the code → click **Join Room**.

> **Tip:** You can also open `index.html` directly and click **Local Test Mode** to try all 6 levels immediately without running Node.js!

## Deploy for Free on Render
1. Push this folder (`index.html`, `style.css`, `game.js`, `server.js`, `package.json`) to a GitHub repository.
2. Sign in to [Render](https://render.com/) and click **New + → Web Service**.
3. Connect your GitHub repository.
4. Configure the service:
   - **Environment:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
5. Click **Create Web Service**.
6. Once deployed, Render gives you a free HTTPS URL (e.g., `https://tethered-coop.onrender.com`). Share that link with your friend — both desktop and mobile browsers can join rooms instantly!
   - *Note:* Render's free tier sleeps after ~15 minutes of inactivity, so the first visit after idle may take ~30–50 seconds to wake up. The server includes a `/health` endpoint for quick status checks.

## Gameplay Summary (6 Levels)
1. **Mountain Ascent** — Rope platforming, crumbling bridges, light wind, twin summit levers.
2. **River Crossing** — Split-role wooden boat (Oar/Combat & Steer/Defense + **Swap Roles** button), rocks, whirlpools, river enemies.
3. **Skyscraper Climb** — Vertical scaffolding ascent, spikes, moving cranes, falling debris, patrolling drones.
4. **Sunken Minecart** — High-speed split-role dark cave rails (Speed/Switch & Lantern/Blaster + **Swap Roles** button), broken tracks, lava, cave bats, stalactites.
5. **Stormy Ruins** — Floating ruins, heavy crosswinds, tilting seesaws, lightning telegraph strikes, wide rope-swing gaps.
6. **Rooftop Boss** — Collapsing rooftops & giant **MEGA-DRONE** boss fight: latch/pull the hanging ring to expose the glowing core, then blast it through 3 phases!
