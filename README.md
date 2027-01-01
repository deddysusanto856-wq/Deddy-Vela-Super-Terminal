<div align="center">
  <img src="./public/icon.svg" alt="Deddy Vela" width="76" />
  <h1>Deddy Vela Super Terminal</h1>
  <p><strong>A focused workspace for multi-asset charting, technical analysis, and simulated trading.</strong></p>
  <p><a href="https://deddy-vela-super-terminal-iota.vercel.app"><strong>OPEN LIVE TERMINAL ↗</strong></a></p>
  <p>
    <a href="https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal/actions/workflows/ci.yml"><img src="https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal/actions/workflows/ci.yml/badge.svg?branch=main" alt="Continuous integration" /></a>
    <img src="https://img.shields.io/badge/release-2.28.0-c9a86a?style=flat-square" alt="Release 2.28.0" />
    <img src="https://img.shields.io/badge/indicators-68-477a61?style=flat-square" alt="68 chart indicators" />
    <img src="https://img.shields.io/badge/Node.js-24%2B-477a61?style=flat-square" alt="Node.js 24 or newer" />
  </p>
</div>

---

Versi: 2.28.0
Domain produksi aktif: https://deddy-vela-super-terminal-iota.vercel.app

## Market workspace

Deddy Vela brings live market charts, technical studies, drawing tools, and simulated position management into one responsive terminal.

| Workspace | Purpose |
| --- | --- |
| **Assets** | Discover instruments, search markets, and manage watchlists |
| **Chart** | Follow live prices, apply indicators, and annotate price action |
| **Trade** | Manage open simulated positions and shared-account risk |
| **History** | Review closed trades and performance |
| **Account** | Manage the local profile, balance, and workspace preferences |

## Technical analysis library

The chart library contains **68 core studies**: **25 overlays** and **43 lower-panel studies**. One searchable library keeps each terminal study in a single place; equivalent native Vela entries are filtered from the add list, while Vela-only studies remain available.

<div align="center">

| 25 overlays | 43 lower panels |
| :---: | :---: |
| Trend · Averages · Channels · Levels | Momentum · Volatility · Volume · Regime |

</div>

~~~mermaid
flowchart TD
    A["Live market candles"] --> B["Indicator library"]
    B --> C["Price overlays"]
    B --> D["Dedicated study panels"]
    C --> E["Chart workspace"]
    D --> E
    E --> F["Saved chart layout"]
    style A fill:#17232b,stroke:#65b8c6,color:#eaf7fa
    style B fill:#27231b,stroke:#d6ae66,color:#fff7e8
    style E fill:#203329,stroke:#55b78a,color:#eefaf2
~~~

The catalogue covers moving averages, volatility channels, trend systems, oscillators, volume studies, VWAP, Volume Profile, support and resistance, and the independent TRM studies. Each core entry has a calculation route, chart output, and configurable settings.

## Drawings that stay with the chart

Select a drawing tool, place its anchors, and save it to the active symbol. Drawings can be moved, edited, grouped, or removed from the chart toolbar.

~~~mermaid
flowchart LR
    A["Choose tool"] --> B["Place anchors"]
    B --> C["Adjust"]
    C --> D["Save to symbol"]
    D --> E["Reopen and edit"]
    style A fill:#17232b,stroke:#65b8c6,color:#eaf7fa
    style D fill:#203329,stroke:#55b78a,color:#eefaf2
~~~

## Shared-account simulation

Open positions share one account-equity pool. Unrealized profit and loss across the portfolio contributes to the shared liquidation threshold rather than treating each position as an isolated account.

~~~mermaid
flowchart LR
    W["Wallet balance"] --> E["Shared account equity"]
    U["Unrealized P/L"] --> E
    P["Open positions"] --> M["Maintenance margin"]
    E --> C{"Equity ≤ maintenance?"}
    M --> C
    C -->|Yes| L["LIQ"]
    C -->|No| O["Positions remain open"]
    style E fill:#172d3a,stroke:#63b8d0,color:#effaff
    style M fill:#31291b,stroke:#c9a35c,color:#fff8e8
    style L fill:#3b2527,stroke:#df777b,color:#fff2f2
    style O fill:#203329,stroke:#55b78a,color:#eefaf2
~~~

The maintenance calculation follows a consistent simulation policy. It is not represented as an exchange-specific liquidation schedule.

## Run locally

Requires Node.js 24 or newer.

~~~bash
npm ci
npm run dev
~~~

## Quality checks

~~~bash
npm run test:indicators
npm run test:paper-risk
npm run test:order-overlays
npm run test:drawing-gestures
npm run test:drawing-persistence
npm run test:binance-proxy
npm run test:ui-gates
npm run test:site-domain
npm run lint
npm run build
~~~

Market-data validation:

~~~bash
npm run test:api-sync
npm run test:api-stress
~~~

## Project links

- **Live application:** [deddy-vela-super-terminal-iota.vercel.app](https://deddy-vela-super-terminal-iota.vercel.app)
- **Source repository:** [Deddy-Vela-Super-Terminal](https://github.com/deddysusanto856-wq/Deddy-Vela-Super-Terminal)
- **Production branch:** main

Account data, drawings, and workspace preferences are stored locally in the application.
