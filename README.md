<div align="center">
  <img src="./public/icon.svg" alt="Deddy Vela Super Terminal" width="76" />
  <h1>Deddy Vela Super Terminal</h1>
  <p><strong>Multi-asset charting · Technical analysis · Paper trading</strong></p>
</div>

Versi: 2.25.3  
Domain produksi aktif: https://deddy-vela-super-terminal-iota.vercel.app

<div align="center">
  <p><a href="https://deddy-vela-super-terminal-iota.vercel.app"><strong>Open production terminal ↗</strong></a></p>
  <p>
    <a href="https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal/actions/workflows/ci.yml">
      <img src="https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status" />
    </a>
    <img src="https://img.shields.io/badge/version-2.25.3-c9a86a?style=flat-square" alt="Version 2.25.3" />
    <img src="https://img.shields.io/badge/Node.js-24%2B-477a61?style=flat-square" alt="Node.js 24 or newer" />
  </p>
</div>

---

## Overview

A focused trading workspace for market exploration, technical analysis, and simulated position management. A dark, low-glare interface and responsive layout keep the essential tools accessible across desktop, tablet, and mobile.

| Workspace | Capabilities |
| --- | --- |
| **Assets** | Multi-asset discovery, search, and watchlists |
| **Chart** | Live charts, technical indicators, and drawing tools |
| **Trade** | Open-position management, order targets, and risk monitoring |
| **History** | Closed-position records and performance statistics |
| **Account** | Local account controls and workspace preferences |

## Chart levels

Active positions are shown directly on the chart with a short label and a horizontal price line.

| Label | Meaning | Line |
| --- | --- | --- |
| **BUY / SELL** | Entry side | Solid |
| **TP** | Take profit | Dashed green |
| **SL** | Stop loss | Dashed red |
| **LIQ** | Liquidation threshold | Dashed amber |

Liquidation is calculated from shared account equity and the open portfolio (**cross-margin**). The chart overlay stays limited to these short labels and price lines.

## Run locally

```bash
npm ci
npm run dev
```

## Quality checks

```bash
npm run test:paper-risk
npm run test:order-overlays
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

The `main` branch contains the current source. Changes are validated by the repository quality workflow, then the connected Vercel project builds and publishes the matching commit.

## Project

- **Production:** [deddy-vela-super-terminal-iota.vercel.app](https://deddy-vela-super-terminal-iota.vercel.app)
- **Source:** [Deddy-Vela-Super-Terminal](https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal)
- **Default branch:** `main`

User account data and live workspace state are handled by the application and are not stored in this repository.
