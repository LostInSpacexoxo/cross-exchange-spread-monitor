# Cross-exchange spread monitor v0.1.0

## Goal

Ship an ESM library and CLI for keyless, read-only comparisons of spot or linear perpetual books on Gate, KuCoin, Coinbase, Kraken, HTX and Hyperliquid.

## Decisions

- Use the six public SDK clients for market discovery and depth. Resolve actual instruments, verify quote and settlement currencies, and convert contract quantities to base units from instrument metadata. Report unavailable markets per venue. Keep USD, USDT and USDC distinct.
- Sort and validate book levels before selecting the top. Reject locally crossed books. Use decimal.js for financial arithmetic and serialize decimal results as strings.
- Compare each ordered pair of distinct venues. Use the buy ask as the basis for gap bps and executable cost. Use the median venue mid as the basis for mid deviation.
- Share analysis and polling between the CLI and library. Supply deterministic offline books. Poll sequentially and retain errors alongside usable venues.
- Ship a live public smoke command for manual use. Run verification offline, respecting the task's restriction on production API access.

## Acceptance criteria

All twelve adapters produce comparable base quantities or descriptive errors. Snapshot, watch, count, exchange selection, threshold, output formats and exit statuses work via the installed command. The package builds on GitHub installation, ships declarations and the MIT license, and includes a README with reproducible output.

## Test plan

Exercise exact decimal calculations, malformed and unsorted books, metadata and contract sizes, selection and per-venue failures, watch termination, CLI parsing and output with outbound network blocked. Match captured CLI output against the README byte for byte. Run typecheck, tests, build, and inspect npm pack contents.
