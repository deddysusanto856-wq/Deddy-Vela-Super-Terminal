<div align="center">
  <img src="./public/icon.svg" alt="Deddy Vela Super Terminal" width="76" />
  <h1>Deddy Vela Super Terminal</h1>
  <p><strong>Multi-asset charting · Technical analysis · Paper trading</strong></p>
  <p><a href="https://deddy-vela-super-terminal-iota.vercel.app"><strong>Open production terminal ↗</strong></a></p>
  <p>
    <a href="https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal/actions/workflows/ci.yml">
      <img src="https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status" />
    </a>
    <img src="https://img.shields.io/badge/version-2.26.0-c9a86a?style=flat-square" alt="Version 2.26.0" />
    <img src="https://img.shields.io/badge/Node.js-24%2B-477a61?style=flat-square" alt="Node.js 24 or newer" />
  </p>
</div>

Versi: 2.26.0  
Domain produksi aktif: https://deddy-vela-super-terminal-iota.vercel.app

---

## Overview

A focused workspace for live market charts, technical analysis, and simulated position management. The responsive interface keeps chart tools and account workflows consistent across desktop, tablet, and mobile.

| Workspace | Capabilities |
| --- | --- |
| **Assets** | Multi-asset discovery, search, and watchlists |
| **Chart** | Live charts, technical indicators, and drawing tools |
| **Trade** | Open-position management, targets, and risk monitoring |
| **History** | Closed-position records and performance statistics |
| **Account** | Local account controls and workspace preferences |

## Drawing workspace

One native drawing toolbar organizes the chart tools into lines and channels, Fibonacci, patterns, measurements, shapes, text, and markers. Select a tool once, drag across the chart, and release to save it at the final chart coordinates. Freehand tools capture the complete stroke.

```mermaid
flowchart LR
    A["Select drawing tool"] --> B["Press on chart"]
    B --> C["Drag from start to finish"]
    C --> D["Release touch"]
    D --> E["Drawing saved"]
    E --> F["Stored for active symbol"]
```

Drawings stay anchored to time and price, can be selected and edited, and are restored with the symbol they belong to.

## Chart order levels

Open positions use short chart tags and horizontal price lines only.

| Label | Meaning | Line |
| --- | --- | --- |
| **BUY / SELL** | Entry side | Solid |
| **TP** | Take profit | Dashed green |
| **SL** | Stop loss | Dashed red |
| **LIQ** | Cross-margin liquidation threshold | Dashed amber |

Liquidation is calculated from shared account equity and the open portfolio.

## Run locally

```bash
npm ci
npm run dev
```

## Quality checks

```bash
npm run test:paper-risk
npm run test:order-overlays
npm run test:drawing-gestures
npm run test:drawing-persistence
npm run lint
npm run build
```

<details>
  <summary><strong>Additional market-data checks</strong></summary>

  ```bash
  npm run test:binance-proxy
  npm run test:site-domain
  npm run test:api-sync
  npm run test:api-stress
  ```

</details>

## Release

The `main` branch contains the current source. Every change is validated through repository checks, then built and published by the connected Vercel project.

## Project

- **Production:** [deddy-vela-super-terminal-iota.vercel.app](https://deddy-vela-super-terminal-iota.vercel.app)
- **Source:** [Deddy-Vela-Super-Terminal](https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal)
- **Default branch:** `main`

User account data and live workspace state remain within the application and are not stored in this repository.
