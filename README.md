# Blood Vision

Batteries-included backend web framework for [Blood](https://github.com/anomalyco/blood) with built-in observability (Wide Events, traces, OTLP export), queues, cron scheduling, middleware layers, and a self-hosted dashboard — inspired by Elysia and Vision.

## Quick Start

```bash
blood pkg add http
# Copy the printed deps & grants into package.blood
blood pkg lock
blood check
blood test
blood run
```

## Architecture

- `src/core/` — Core contracts (`Vision.Store`, `Vision.Exporter`, `Vision.Dev`, `Vision.Prod`) and data types (`Trace`, `Span`, `WideEvent`, `RouteMeta`).
- `src/http/` — Elysia-style middleware wrapping layers over `pkg/http` (`Vision.Trace`, `Vision.Cors`, `Vision.Auth`, `Vision.RateLimit`, `Vision.ErrorHandler`) and field validators.
- `src/queue/` — Typed pub/sub (`Vision.Events`) and cron scheduling (`Vision.Cron`) with swappable `Memory` (dev) and `Redis` (prod) layers.
- `src/dashboard/` — Self-hosted dashboard server (`:9500`) with SSE live stream and `ui.web` WASM entry point.
- `src/tests/` — Socketless loopback tests for tracing, middleware, and queues.

## Status

Early scaffold for Blood pre-alpha. APIs will evolve alongside Blood toward 1.0.
