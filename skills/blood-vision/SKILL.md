---
name: blood-vision
description: Build and change backend services on Blood Vision, the web framework for the Blood language. Use when a task adds or edits a service, endpoint, event handler, cron job, hook, middleware or test in a package that depends on `vision`, or wires such a service for production.
---

# Blood Vision

A service is four pieces in one namespace: the **types**, a `pub service` with routes (the interface), a **layer** that implements it, and a `main` that provides every layer and calls `vision.serve`. Observability is not wired by hand: requests, events and cron runs are traced because `vision.http.Trace` and `vision.serve` are in place.

Read Blood itself from the installed compiler: `blood guide`, `blood guide effects`, `blood show NAME --sig`. Your memory of Blood's syntax and standard library is unreliable; look names up before using them.

## Steps

1. **Read** the package's `package.blood` and its `main`. The provided layers there tell you what exists. No package yet: follow [references/new-package.md](references/new-package.md).
2. **Write the interface first**: types with `@derive(std.Json, Eq, Show)`, then the service. Every failure a handler can raise is listed in `fails`; each needs an HTTP status (`impl http.Status`), or the derive refuses it.
3. **Implement the layer.** List in its `needs` every service the body reaches, including those of the helpers it calls (table below).
4. **Wire it in `main`** and pass its contract to `vision.serve`.
5. **Write a test** that calls the endpoint in memory, for the success and for each failure.
6. **Verify.** Done means all three pass: `blood check`, `blood test`, `blood build ENTRY -o /tmp/app`. The last one is not redundant: some refusals appear only when code is generated.

## Template

```blood
namespace shop

@derive(std.Json, Eq, Show)
pub struct CreateOrder { pub email: str, pub quantity: u32 }

@derive(std.Json, Eq, Show)
pub struct Order { pub id: str, pub email: str, pub quantity: u32 }

@derive(http.Api)
pub service Orders {
    @http.post(path: "/orders", status: 201)
    @http.body(input)
    fn create(input: CreateOrder) -> Order fails { vision.http.ValidationError, vision.queue.QueueError }

    @http.get(path: "/orders/{id}")
    fn find(id: str) -> Order fails { std.NotFound }
}

pub layer Orders.Live: Orders needs { vision.Telemetry, vision.queue.Events } {
    fn create(input: CreateOrder) -> Order fails { vision.http.ValidationError, vision.queue.QueueError } {
        vision.http.email("email", input.email)?
        if input.quantity == 0 { fail vision.http.invalid("quantity", "must be at least 1") }
        let order = vision.core.span("orders.insert", { =>
            Order { id: "o_1", email: input.email.clone(), quantity: input.quantity }
        })
        vision.core.add_context("orderId", order.id)
        vision.core.log("info", "created order ${order.id}")
        let _ = vision.queue.emit("order.created", order)?
        order
    }

    fn find(id: str) -> Order fails { std.NotFound } {
        if id != "o_1" { fail std.NotFound {} }
        Order { id: id.clone(), email: "ada@example.com", quantity: 1 }
    }
}

pub layer Mailer: vision.queue.EventHandler needs { vision.queue.EventHandler, vision.Telemetry } {
    fn on_event(message: vision.queue.EventMessage) fails { vision.queue.JobError } {
        if message.topic == "order.created" {
            let order = message.decode<Order>()?
            vision.core.log("info", "mail to ${order.email}")
        }
        vision.queue.EventHandler.on_event(message)?
    }
}

pub fn main() fails { std.sys.IoError, std.os.Errno, http.RouteConflict } {
    provide {
        std.sys.Host, std.tasks.PoolTasks, vision.Dev, vision.core.Feed.Console, vision.core.Settings.Named("shop"),
        Orders.Live, Orders.Http.App, vision.queue.NoJobs, Mailer,
        vision.http.ErrorHandler, vision.http.LocalCors, vision.http.Trace,
    } {
        vision.serve(Orders.Http.contract(), [])?
    }
}

test "an order is created, queued and traced, and a bad one is refused" {
    provide {
        std.sys.Clock.Test, std.sys.Random.Fixed, vision.Dev, vision.core.Settings.Named("test"),
        Orders.Live, Orders.Http.App, vision.http.ErrorHandler, vision.http.Trace,
    } {
        let made = http.call_req(http.TestReq.post("/orders").body_json(r#"{"email":"ada@example.com","quantity":2}"#))
        assert made.status == 201 && made.json<Order>()?.quantity == 2
        assert vision.queue.Events.stats()[0].pending == 1
        let refused = http.call_req(http.TestReq.post("/orders").body_json(r#"{"email":"ada@example.com","quantity":0}"#))
        assert refused.status == 422 && refused.body_text()?.contains(r#""field":"quantity""#)
        assert http.call_req(http.TestReq.get("/orders/none")).status == 404
        assert vision.core.Store.traces(vision.core.TraceFilter {}).len() == 3
    }
}
```

## What each helper needs

| Call | Services for `needs` | Raises |
|---|---|---|
| `vision.core.span(name, { => ... })` | `vision.Telemetry` | what the body raises |
| `vision.core.add_context(key, value)` | `vision.Telemetry` | |
| `vision.core.log(level, text)` | `vision.Telemetry` | |
| `vision.core.here()`, `vision.core.in_trace(at, { => ... })` | `vision.core.Current` | what the body raises |
| `vision.http.non_empty`, `min_len`, `email`, `invalid` | `vision.core.Current` | `vision.http.ValidationError` |
| `vision.queue.emit(topic, value)` | `vision.queue.Events`, `vision.core.Current` | `vision.queue.QueueError` |
| `message.decode<T>()` | | `vision.queue.JobError` |
| `vision.queue.every(name, ms)`, `cron(name, expr)` | `vision.queue.Cron`, `std.sys.Clock` | `vision.queue.InvalidCron` |

`vision.Telemetry` is a bundle of the four services behind these calls; it also covers `vision.core.Current` in the rows below it.

## Rules the compiler does not tell you

- **Layer order.** In `provide`, `http.App` layers wrap left to right: the application first, then hooks and middleware, `vision.http.Trace` last, so that it records what the others answer. Write these layers out in `provide`; a `bundle` loses their order.
- **Events are delivered at least once.** With the SQLite queue a crash repeats the message, so make handlers safe to repeat.
- **Subscribers form a chain.** Each layer of `EventHandler` or `CronHandler` also `needs` that service, handles its own topic or job, and always ends with `vision.queue.EventHandler.on_event(message)?` (or `CronHandler.on_cron(name)?`). A layer that stops early silences the others. `vision.queue.NoJobs` is the end of both chains and is always provided. A failure retries the message for the whole chain.
- **A `fork` starts outside the trace.** Take `let at = vision.core.here()` before it and wrap the forked work in `vision.core.in_trace(at, { => ... })`.
- **Console output is a layer.** `vision.core.Feed.Console` after `vision.Dev` or `vision.Prod` prints requests, jobs and logs to stdout, one line each. To debug a running service read its output and search by the `trace=` prefix. Leave the layer out of tests: it needs `std.sys.Stdio`.
- **Secrets** are masked by key name. Give values telling keys (`apiKey`), and add your own names with `vision.core.Settings.WithSecrets(["iban"])` after the `Settings` layer. Text without a key is stored as it is.

## Further

- More than one service: folders, who calls whom, what to log: [references/structure.md](references/structure.md)
- Several services behind one address, hooks, auth, rate limits: [references/http.md](references/http.md)
- SQLite, OTLP, cron, deploying: [references/production.md](references/production.md)
- A refusal you cannot place: [references/refusals.md](references/refusals.md)
