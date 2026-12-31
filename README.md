<div align="center">
  <img src="./public/icon.svg" alt="Deddy Vela Super Terminal" width="78" />
  <h1>Deddy Vela Super Terminal</h1>
  <p><strong>One workspace for multi-asset charts, technical analysis, and simulated trading.</strong></p>
  <p>
    <a href="https://deddy-vela-super-terminal-iota.vercel.app"><strong>OPEN LIVE TERMINAL ↗</strong></a>
  </p>
  <p>
    <a href="https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal/actions/workflows/ci.yml">
      <img src="https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal/actions/workflows/ci.yml/badge.svg?branch=main" alt="Continuous integration" />
    </a>
    <img src="https://img.shields.io/badge/release-2.27.0-c9a86a?style=flat-square" alt="Release 2.27.0" />
    <img src="https://img.shields.io/badge/Node.js-24%2B-477a61?style=flat-square" alt="Node.js 24 or newer" />
  </p>
</div>

Versi: 2.27.0  
Domain produksi aktif: https://deddy-vela-super-terminal-iota.vercel.app

---

## A clear workspace for market activity

Deddy Vela brings live market charts, technical indicators, drawing tools, and simulated position management into one responsive workspace.

| Workspace | What it brings together |
| --- | --- |
| **Assets** | Market discovery, search, and watchlists |
| **Chart** | Live prices, indicators, and native drawing tools |
| **Trade** | Open positions, targets, and shared-account risk |
| **History** | Closed trades and performance records |
| **Account** | Local profile, balance, and workspace preferences |

## One chart. One drawing flow.

Choose a drawing tool, drag on the chart, and release to place it. Freehand tools preserve the full stroke. Drawings remain attached to their symbol and can be edited or removed from the same native toolbar.

```mermaid
flowchart LR
    A["Choose tool"] --> B["Press"]
    B --> C["Drag"]
    C --> D["Release"]
    D --> E["Saved drawing"]
    E --> F["Active symbol"]
    style A fill:#17232b,stroke:#65b8c6,color:#eaf7fa
    style E fill:#203329,stroke:#55b78a,color:#eefaf2
    style F fill:#203329,stroke:#55b78a,color:#eefaf2
```

## Clear order levels

The chart displays only five compact order tags beside their price levels. No explanatory sentences or extra line titles are added to the chart.

| Tag | Level |
| --- | --- |
| **BUY** | Buy entry |
| **SELL** | Sell entry |
| **SL** | Stop loss |
| **TP** | Take profit |
| **LIQ** | Cross-margin liquidation |

## Shared-account risk

Open positions use one shared equity pool. Unrealized profit and loss across the portfolio affect the account's liquidation threshold; a position is not liquidated using an isolated margin balance.

```mermaid
flowchart LR
    W["Wallet balance"] --> E["Shared account equity"]
    U["Unrealized PnL<br/>open positions"] --> E
    P["Open positions"] --> M["Maintenance margin"]
    E --> C{"Equity at or below<br/>maintenance?"}
    M --> C
    C -->|Yes| L["LIQ"]
    C -->|No| O["Positions remain open"]
    style E fill:#172d3a,stroke:#63b8d0,color:#effaff
    style M fill:#31291b,stroke:#c9a35c,color:#fff8e8
    style L fill:#3b2527,stroke:#df777b,color:#fff2f2
    style O fill:#203329,stroke:#55b78a,color:#eefaf2
```

The maintenance calculation follows a consistent simulation policy. It is not presented as an exchange-specific liquidation schedule.

## Run locally

```bash
npm ci
npm run dev
```

## Quality checks

```bash
npm run test:paper-risk
npm run test:order-overlays
npm run test:ui-gates
npm run test:drawing-gestures
npm run test:drawing-persistence
npm run test:binance-proxy
npm run test:site-domain
npm run lint
npm run build
```

Additional market-data validation:

```bash
npm run test:api-sync
npm run test:api-stress
```

## Project links

- **Live application:** [deddy-vela-super-terminal-iota.vercel.app](https://deddy-vela-super-terminal-iota.vercel.app)
- **Source repository:** [Deddy-Vela-Super-Terminal](https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal)
- **Production branch:** `main`

Account data, drawings, and workspace preferences are stored locally in the application.
