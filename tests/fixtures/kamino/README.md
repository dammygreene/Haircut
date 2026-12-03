# Kamino fixtures

`reserves-metrics-main-market-partial.json` is a **partial transcription** of the first chunk of
`GET https://api.kamino.finance/kamino-market/7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF/reserves/metrics?env=mainnet-beta`
(fetched 2026-12-03). Only the fields the classifier reads, plus `totalSupplyUsd`, are kept, and only
reserves that were fully present in the fetched chunk. The response has 3 chunks; later reserves are not
in this file. The fixture is for offline tests and the recorded-mode seed. It is not a live source.
