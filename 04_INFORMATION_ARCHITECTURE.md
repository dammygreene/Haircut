# 04. Information Architecture

## 1. Sitemap

```text
/
├── /leaderboard
│   ├── /leaderboard?status=verified
│   └── /assets/[mint]
├── /simulator
├── /methodology
├── /verify/[assessmentId]
└── /developers (optional, may be a documentation section)
```

`/` is the overview. Assessment detail pages are asset-centric, with each assessment version accessible through its timestamp or assessment ID. `/verify/[assessmentId]` may redirect to or render the same assessment page with the attestation panel focused.

## 2. Primary navigation

| Label | Route | Job |
|---|---|---|
| Overview | `/` | Explain product and surface current observations |
| Leaderboard | `/leaderboard` | Discover and compare assets |
| Simulator | `/simulator` | Test a quantity and stress assumptions |
| Methodology | `/methodology` | Understand calculations and limitations |

Do not add separate primary navigation for Wallet, Attestations, API or Settings in the MVP.

## 3. Key journeys

### Journey A: risk analyst investigates collateral

Overview → Leaderboard → Filter to verified collateral → Select asset → Inspect severe scenario → Open collateral evidence → Export/share assessment.

### Journey B: trader checks a holding

Search mint → Asset detail → Enter a quantity in simulator → Compare current quote and simulated stress result → Copy/share report.

### Journey C: DAO member verifies a report

Open shared assessment link → Scroll to Solana attestation → Open Explorer → Compare report digest and memo payload.

## 4. Route behaviour

- Keep filter and sort state in URL query parameters so links can be shared.
- A direct asset URL must render without requiring a previous navigation step.
- Unknown mint addresses show a helpful not-found state and a search option.
- Assets without enough data may render an incomplete assessment with explicit unavailable fields. Do not silently omit the data-quality reason.
- Verify routes must show the requested assessment version, not merely the latest assessment for that asset.

## 5. Content hierarchy

### Overview

Purpose → main action → platform context → selected observations → explanation of source labels.

### Leaderboard

Controls → sortable asset rows → pagination/load-more → methodology note.

### Asset detail

Identity/status → recovery summary → scenario comparison → liquidity context → methodology/inputs → attestation.

### Simulator

Inputs → outputs → assumptions → share/save action.

### Methodology

Definitions → formula → stress model → data sources → limitations → version history.
