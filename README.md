<img src="docs/logo.svg" width="96" alt="">

# Blood Vision

A backend framework for [Blood](https://github.com/anomalyco/blood) with built-in observability: request traces, wide events, logs, OTLP export, queues, cron, lifecycle hooks, HTTP middleware and a self-hosted dashboard written in Blood's own `ui` and compiled to WebAssembly. The developer experience follows Elysia.

![The overview: a map of the services of a shop, drawn from its traces, and the latest requests](docs/overview.png)

![A trace of one order: spans of three services and the wide event](docs/trace.png)

Status: early, on Blood 0.0.26 (pre-alpha). Storage and queues live in memory or in SQLite.

## A new service

`blood new shop`, then declare the framework in `shop/package.blood`. Blood asks a package to spell out what its dependencies may touch, so this block is the same for every service. The URL needs a pushed tag of this repository.

```blood
Package {
    name: "shop"
    entry: "shop.main"
    deps: [
        Dep {
            name: "vision", source: .Git { url: "https://github.com/ephor/blood-vision.git", tag: "v0.2.1", path: "vision" },
            caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio],
        }
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
    ]
    grants: [
        Grant { via: ["vision", "otel"], caps: [.Clock, .Env, .Random] }
        Grant { via: ["vision", "schedule"], caps: [.Clock] }
        Grant { via: ["http", "tls"], caps: [.Fs] }
        Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }
    ]
}
```

Write the service in `shop/main.blood`: an interface, a layer that implements it, and a `main` that wires them.

```blood
namespace shop

@derive(std.Json, Eq, Show)
pub struct Product { pub id: str, pub title: str }

@derive(http.Api)
pub service Products {
    @http.get(path: "/products/{id}")
    fn find(id: str) -> Product fails { std.NotFound }
}

layer Products.Live: Products needs { vision.Telemetry } {
    fn find(id: str) -> Product fails { std.NotFound } {
        if id != "1" { fail std.NotFound {} }
        vision.core.log("info", "found product $id")
        Product { id: id.clone(), title: "Mug" }
    }
}

pub fn main() fails { std.sys.IoError, std.os.Errno, http.RouteConflict } {
    provide {
        std.sys.Host, std.tasks.PoolTasks, vision.Dev, vision.core.Feed.Console, vision.core.Settings.Named("shop"),
        Products.Live, Products.Http.App, vision.queue.NoJobs,
        vision.http.ErrorHandler, vision.http.LocalCors, vision.http.Trace,
    } {
        vision.serve(Products.Http.contract(), [])?
    }
}
```

```sh
blood pkg lock
blood run
```

The API listens on `http://localhost:3000` (`PORT`) and the dashboard on `http://localhost:9500` (`VISION_PORT`). The dashboard is compiled in; there is nothing to copy or install.

- **Events**: emit with `vision.queue.emit(topic, value)` and subscribe with layers of `vision.queue.EventHandler`.
- **Cron**: call `vision.queue.every(name, period_ms)` or `vision.queue.cron(name, expression)` before `vision.serve` and handle the runs in layers of `vision.queue.CronHandler`.
- Handlers form a chain: each one also `needs` the service it implements and ends by calling it, which passes the message on. `vision.queue.NoJobs` ends both chains, so provide it always.
- `vision.Telemetry` is what a layer `needs` to call `log`, `span` and `add_context`.
- `vision.core.Feed.Console` prints every finished request, job and log line to standard output, one line each, with secrets masked. `trace=` holds the first eight characters of the trace id. Request bodies are not printed, `add_context` values are. Without this layer the process prints only its two addresses.

### Several services

One `http.App` answers all requests, so a root service mounts the others:

```blood
@derive(http.Api)
pub service Shop {
    @http.mount(path: "/catalog")
    fn products(mut at: http.At<Products.Http.Routes>) -> http.Response

    @http.mount(path: "/reviews")
    fn reviews(mut at: http.At<Reviews.Http.Routes>) -> http.Response
}

layer Shop.Live: Shop needs { Products, Reviews } {
    fn products(mut at: http.At<Products.Http.Routes>) -> http.Response { Products.Http.handle(mut at) }
    fn reviews(mut at: http.At<Reviews.Http.Routes>) -> http.Response { Reviews.Http.handle(mut at) }
}
```

Provide `Products.Live, Reviews.Live, Shop.Live, Shop.Http.App` and call `vision.serve(Shop.Http.contract(), [Products.Http.contract(), Reviews.Http.contract()])`. The dashboard then shows each service on its own.

### Example

`example/` is a shop of several services that call each other:

- `orders/` reserves stock, charges the card and emits `order.created`. When the payment is declined, it puts the stock back.
- `inventory/` and `payments/` are called by orders. Inventory also has endpoints and a cron job; payments has neither.
- `notifications/` only listens to events, and so does the receipt in `payments/`.
- `main.blood` mounts the services and lists their layers; `shop_test.blood` runs orders against a payment provider that is down.

Each folder keeps the interface apart from its layers (`live.blood`). Run it from this repository:

```sh
blood pkg fetch
blood check && blood test
blood run app.main
```

`example/src/prod.blood` is the same application wired for production; run it with `blood run app.prod.main`.

### Writing services with an agent

`skills/blood-vision/` is a skill for coding agents: the steps, a tested template, what each helper needs, and what common refusals mean. Copy or link the folder to where your agent looks for skills, for Claude Code `.claude/skills/blood-vision` in your project or `~/.claude/skills/blood-vision`.

## Layout

- `vision/src/serve.blood`: `vision.serve` and the bundle `vision.Dev`.
- `vision/src/core/`: `Trace`, `Span`, `LogEntry`, `WideEvent`; the services `Store`, `Current`, `Exporter`, `Feed`, `Registry`, `Settings`; secret masking.
- `vision/src/http/`: the `http.App` layers `Trace`, `Cors`, `LocalCors`, `BearerAuth`, `RateLimit`, `ErrorHandler`, `Ingest`, `Lifecycle` and `Guard`, plus `Hooks`, `Locals` and validators.
- `vision/src/queue/`: `Events` and `Cron` with `Memory` layers, and the worker that runs them.
- `vision/src/dashboard/`: the JSON API, the SSE stream and the server for the interface, which is embedded in `embedded.blood`.
- `sqlite/`: the package `vision.sqlite`, with `Store` and `Events` kept in a SQLite file.
- `otlp/`: the package `vision.otlp`, which sends traces to an OpenTelemetry collector.
- `dashboard/`: the source of the interface, a separate package on `ui.web`.
- `example/`: a complete application, for local work and for production.
- `skills/`: the skill for coding agents.

## In a handler

```blood
let user = vision.core.span("users.insert", { => insert(input) })
vision.core.add_context("userId", user.id)
vision.core.log("info", "created user ${user.id}")
let _ = vision.queue.emit("user.created", user)?
```

`emit` fails with `QueueError` (503) when the queue cannot store the event. Every log line belongs to the span it was written in, and the dashboard groups a trace's logs by span. Name spans `service.action` and a trace through several services stays readable. The map on the overview draws its lines between services from the same names, so a call appears there once a stored trace contains it. The event remembers the route and the trace that emitted it: the dashboard draws the line on the map and links the job's trace to the request.

A `fork` runs outside the trace. Carry it over:

```blood
let at = vision.core.here()
let (a, b) = all {
    vision.core.in_trace(at, { => load_a() }),
    vision.core.in_trace(at, { => load_b() }),
}
```

The validators in `vision.http` and `vision.http.invalid(field, message)` answer 422 with `{"code":"validation_failed","message":"...","field":"..."}` when `ErrorHandler` is provided.

Layers stack left to right, the last one outermost. Keep `vision.http.Trace` last: it records what the layers before it answer. Write the middleware out in `provide` rather than in a `bundle`, which does not keep the order.

## Hooks

A layer of `vision.http.Hooks` implements the steps it needs: `on_request`, `before_handle`, `after_handle`, `on_error`, `finished`. `Lifecycle` runs them on every request, `Guard(prefix)` only on routes at or below a prefix. Returning a response from one of the first two skips the handler.

```blood
layer SignIn: vision.http.Hooks needs { vision.http.Locals } {
    fn before_handle(mut req: http.Request) -> Option<http.Response> {
        if (req.bearer() ?? "") != "ada" {
            return .Some(http.Response.error_json(401, "unauthorized", "sign in first"))
        }
        vision.http.put_local("member", Member { name: "Ada", admin: true })
        .None
    }
}

provide { vision.http.Locals.Memory, Users.Http.App, SignIn, vision.http.Guard("/admin"), vision.http.Trace } { ... }
```

A handler reads the value back with `vision.http.local<Member>("member")`; it is gone when the request ends. Blood allows one `Hooks` per `provide`, so a second set goes into a nested one. `finished` runs just before the answer is sent, not after. For route groups use Blood's `@http.Api(prefix: "/api")` and `@http.mount`.

## Secrets

Traces and logs are masked before they reach the store, the exporter or the dashboard, ingested ones included. Request bodies up to 64 KiB are stored with their trace.

- A JSON member, attribute or context value whose key ends in a secret name becomes `[REDACTED]`. Case, `_` and `-` do not matter: `userPassword` and `X-Api-Key` match, `max_tokens` does not.
- In text, the value in `key=value`, `key: value` and quoted JSON is masked, and so is a `Bearer` token.
- `vision.core.Settings.WithSecrets(["iban"])` adds names to the default list in `vision/src/core/redact.blood`.

A secret without a telling key, such as one in a path segment or in a sentence, is not recognised. Payloads of queued events stay as they are in the queue.

## Sending telemetry from another backend

`POST http://localhost:9500/_vision/ingest` accepts traces and logs as JSON. Every part is optional:

```json
{ "service": "billing", "traces": [], "logs": [], "routes": [] }
```

The dashboard listens on loopback only. Pass a token to `vision.dashboard.serve` to require `Authorization: Bearer <token>` for ingest. The dashboard itself has no login.

## Changing the interface

The built interface is committed as `vision/src/dashboard/embedded.blood`. After a change in `dashboard/src/` or `dashboard/host/`:

```sh
(cd dashboard && blood check && blood test)
dashboard/build.sh
```

The build needs `wasm-ld`: `brew install lld`, or point `BLOOD_WASM_LD` at one, such as `gcc-ld/wasm-ld` in a Rust toolchain.

## Production

`vision.Dev` and `vision.http.LocalCors` are for local work: everything is in memory, and `LocalCors` lets any page on this machine call the API. For a deployment provide `vision.Prod` and choose the rest, as `example/src/prod.blood` does:

- `vision.core.Settings.Of(name, max_traces, max_logs)`.
- `vision.sqlite.Store` and `vision.sqlite.Events` over `sql.sqlite.Open(path, .{})`. They make their own tables, all starting with `vision_`. An event leaves the file only when it is handled or out of attempts, so one that a crash interrupted is delivered again after five minutes: handlers must cope with a repeat.
- `vision.otlp.Exporter(url)`, which sends protobuf over HTTP and needs an `http.Client`. The default client refuses `http://` and private addresses. Traces that cannot be delivered are dropped and counted in `droppedExports` of `/api/status`.

`vision.sqlite` and `vision.otlp` are packages of their own:

```blood
// in deps
Dep {
    name: "vision.sqlite", source: .Git { url: "https://github.com/ephor/blood-vision.git", tag: "v0.2.1", path: "sqlite" },
    caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio],
}
Dep {
    name: "vision.otlp", source: .Git { url: "https://github.com/ephor/blood-vision.git", tag: "v0.2.1", path: "otlp" },
    caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio],
}
Dep { name: "sql", source: .Blood, caps: [.Clock] }
Dep { name: "sql.sqlite", source: .Blood, caps: [.Clock, .Fs, .Stdio] }
// in grants
Grant { via: ["sql.sqlite", "bsqlite"], caps: [.Clock, .Fs, .Stdio] }
Grant { via: ["vision.otlp", "otel.http"], caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio] }
Grant { via: ["vision.otlp", "otel.http", "log"], caps: [.Clock, .Env, .Fs, .Stdio] }
```

## Known gaps

- Events and telemetry have SQLite and memory layers; there is none for Redis or PostgreSQL. Cron schedules live in memory, so each copy of a service fires its own.
- CPU and memory on the overview come from `ps`. Where there is none, as in a minimal container, the card is hidden. Blood offers these figures only to packages with FFI rights, which every user would have to grant.
- The interface is painted on a canvas. Screen readers get its buttons and fields and a text version of the open page, not the visual structure.
- The dashboard has no login; it listens on loopback only.

## License

MIT, see `LICENSE`. The embedded dashboard contains code from Blood: `THIRD-PARTY-NOTICES.md`.
