# CARROM MASTER

A free, browser-based **2D Carrom Board Game** built with pure HTML5, CSS3, Vanilla JavaScript, and the HTML Canvas API. Play smoothly on desktop and mobile with realistic carrom physics, authentic rules, and zero paid libraries or backend dependencies.

## Game Modes
- **Local 2 Player:** Classic head-to-head match (Player 1 White vs Player 2 Black).
- **Local 4 Player (2 vs 2):** Anti-clockwise doubles seating around all 4 sides of the board (`P1 Bottom & P3 Top` as **Team White** vs `P2 Right & P4 Left` as **Team Black**) with shared team scoring.
- **Practice Mode:** Solo play targeting all 19 coins with shots, accuracy %, current/best streak, and instant re-rack.

## Features
- **Wooden Carrom Board:** Rosewood beveled frame, brass corner plates, honey-maple grain surface, ornate center rosette, four baselines with red end moons, diagonal foul arrows, and recessed corner pockets.
- **19-Coin Hexagonal Setup:** 1 red Queen, 9 White coins, 9 Black coins, and distinct team strikers.
- **Per-Player Side Sliders:** Dedicated touch & mouse striker sliders placed right next to every active player's edge (`Bottom`, `Top`, `Right`, `Left`), unlocking and highlighting only the active player's slider during their turn.
- **Slingshot Aiming & Raycast Preview:** Pull back from the striker to set direction and power with a live dotted trajectory line, ghost impact circle, deflection hint, and color-shifting power gauge.
- **Authentic Physics:** Sub-stepped 2D simulation with mass-weighted elastic collisions, cushion rebounds, pocket funneling, natural wood drag, and spiral pocket drop animations.
- **Authentic Rules:** Keep-turn on own coin pocket, Queen cover rule (`+30` bonus; returns to center if uncovered or fouled), striker foul penalty (`-10` + returned coin), cannot finish final coin before Queen is covered, and remaining opponent coin bonus (`+10` each).
- **Sound & UI:** Built-in Web Audio API sound effects with Sound On/Off toggle, custom player names, Pause/Resume (`P` / `Esc`), Restart, Rules modal, and Game-Over score breakdown.

## Controls
- **Slide Striker:** Drag the glowing gold slider on your side of the board, tap along your baseline, or press arrow keys (`←`/`→`, `↑`/`↓`, or `WASD`).
- **Aim & Shoot:** Click or touch the striker, pull back like a slingshot, and release.
- **Cancel Shot:** Drag back onto the striker or press `Esc`.
- **Pause / Resume:** Press `P` or click the pause button.

## How to Run Locally
No installation or server is required. Simply open `index.html` in any modern web browser.

## Tech Stack
- HTML5
- CSS3
- Vanilla JavaScript (ES6+)
- HTML Canvas API
- Web Audio API
- **Development Cost:** ₹0

## Project Structure
```text
carrom-master/
├── index.html
├── style.css
├── script.js
└── README.md
```
