# 02. UI/UX Specification

## 1. UX direction

Build a modern financial research terminal that feels calm, precise and easy to navigate. It should look professional without copying a dense trading terminal. The user should never need to learn a complicated navigation system before using the product.

**Design principle:** show the answer first, then let users inspect the evidence.

The primary question on every assessment page is: *For this quantity, what is the gap between displayed value and expected recovery?* Supporting metrics come after that answer.

## 2. Navigation model

### Desktop

Use a fixed, narrow left sidebar with the HAIRCUT wordmark and four primary destinations:

1. Overview
2. Leaderboard
3. Simulator
4. Methodology

Place utility controls in the top bar: global asset search, network indicator (Solana), last data refresh, and an optional wallet connection control. The wallet control is not a primary call to action.

Do not add separate top-level navigation items for every feature. Asset assessments open from leaderboard rows and search results. API documentation can sit in the footer or a small Developer link, not in the main navigation.

### Mobile

Use a compact top bar with wordmark and search. Use a four-item bottom navigation for Overview, Assets, Simulator and Method. Keep filters inside a slide-over sheet. Tables become stacked asset rows or horizontally scrollable only within the table component, never across the whole page.

## 3. Page specifications

### 3.1 Overview

**Purpose:** orient the visitor and direct them to the main product experience.

Order:

1. Compact page heading: "Know what collateral can actually recover."
2. One-line explanation.
3. Primary action: "Explore leaderboard". Secondary action: "Run a scenario".
4. A small set of current platform totals only when real data exists: assets assessed, verified collateral markets, latest assessment time.
5. Featured risk observations, each with source and timestamp.
6. Short explanation of data labels and how an assessment works.

Avoid a wall of cards. Use one primary insight region and one compact data table preview.

### 3.2 Leaderboard

**Purpose:** make it easy to compare collateral assets.

Desktop table columns:

- Asset (icon, name, ticker, shortened mint)
- Collateral status
- Market value for standard assessment size
- Quote recovery (if quote exists)
- Severe-stress recovery (if model can calculate it)
- Haircut estimate
- Data freshness

Controls above table:

- Search input.
- Status filter: Verified collateral / Watchlist / All.
- Data-quality filter: Current / Stale / Incomplete.
- Sort menu: Lowest haircut, Lowest recovery, Highest liquidity, Recently assessed.

Defaults: Verified collateral only, sorted by lowest severe-stress recovery percentage or highest haircut, with sort label visible. Do not combine incompatible metrics into a hidden overall rank.

Each row has a clear click target and a visible hover/focus state.

### 3.3 Asset assessment

**Purpose:** give the user a defensible, understandable assessment.

Above the fold:

- Breadcrumb: Leaderboard / Asset symbol.
- Token name, symbol and shortened mint with copy action.
- Collateral status with evidence link.
- Assessment timestamp and freshness.
- Hero comparison: Reference market value vs recovery estimate.
- Prominent tag for the recovery figure: `QUOTE-BASED` or `SIMULATED`.

Below the fold, in this order:

1. Scenario comparison: standard, moderate, severe.
2. Potential debt shortfall when debt is provided.
3. Pool liquidity and concentration details.
4. Volume and price-history context.
5. Assumptions and methodology version.
6. Data-source table with source, observed time and freshness.
7. Solana attestation with verification state and Explorer link.

Use expandable "How this was calculated" sections. Do not hide critical assumptions behind tooltips.

### 3.4 Simulator

**Purpose:** let users test the impact of position size and market stress.

Two-column desktop layout:

- Left: input panel with quantity, output asset, market shock, liquidity reduction and debt.
- Right: result panel with market value, quote result, simulated recovery and potential shortfall.

On mobile, stack the input panel first, then result. A sticky "Run scenario" button may be used, but it must not cover inputs.

The simulator should update only after a deliberate action or a debounced valid input change. Display the active assumptions next to the output.

### 3.5 Methodology

Explain in plain language:

- What market value means.
- What a route quote means.
- What is simulated.
- What the haircut formula means.
- Why an asset may be excluded from the leaderboard.
- The limitations of pool-level data and market depth proxies.
- How to verify an onchain assessment commitment.

Include a version and last-updated date. Link to source documentation.

## 4. Global interaction rules

- Search supports token name, symbol and mint address.
- Copy actions show an explicit success toast.
- External links open in a new tab and include a clear external-link indicator.
- Every async action has loading, success, empty and error states.
- Do not use colour alone to distinguish risk classes; pair colour with text and icon/shape.
- Use skeletons with the same shape as the final component, not a full-screen spinner.
- Never show `0` when the value is unavailable. Use `Not available` with a reason.
- If a provider response is stale, show the stale badge beside the value.
- Avoid modal dialogs for routine navigation. Use side sheets for filters and small contextual details.

## 5. Accessibility and usability

- All controls have accessible names.
- Keyboard users can reach the sidebar, search, table rows, filters and buttons.
- Focus styles are visible against dark backgrounds.
- Maintain WCAG AA contrast for body text and important UI.
- Tables have semantic headers; mobile versions preserve labels.
- Number formatting is consistent and supports exact raw values in a detail popover or copy action.
- Use plain English beside technical terms: "Estimated recovery (how much could be received)".

## 6. UX acceptance walkthrough

A first-time visitor should be able to:

1. Understand HAIRCUT from the overview headline and supporting sentence.
2. Open the leaderboard with one click.
3. Find an asset by symbol or mint.
4. Understand the current status and the recovery estimate without reading the full methodology.
5. Expand the calculation explanation and inspect sources.
6. Run a different stress scenario.
7. Verify the report commitment on Solana.

Target: no more than two navigation actions from the overview to an asset's core recovery comparison.
