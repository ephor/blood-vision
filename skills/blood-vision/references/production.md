# Production

`example/src/prod.blood` in the Blood Vision repository is a complete, tested wiring; start from it. It replaces `vision.Dev` with `vision.Prod` plus the four layers that `Prod` leaves to you, and drops `LocalCors`.

| Choice | Layer |
|---|---|
| Name and limits | `vision.core.Settings.Of(name, max_traces, max_logs)` |
| Telemetry | `vision.sqlite.Store`, or `vision.core.Store.Memory` |
| Events | `vision.sqlite.Events`, or `vision.queue.Events.Memory` (lost on restart) |
| Output | `vision.core.Feed.Console` prints requests, jobs and logs to stdout; leave it out for silence |
| Export | `vision.otlp.Exporter(url)` beside an `http.Client`, or `vision.core.Exporter.Noop` |

- The SQLite layers need `sql.sqlite.Open(path, .{})` in the same `provide`, and the packages `vision.sqlite`, `sql` and `sql.sqlite`; `vision.otlp.Exporter` needs the package `vision.otlp` (the lines are under "Production" in `README.md`). The application may use the same `sql.Db` for its own tables; the framework's start with `vision_`.
- `http.Client` refuses `http://` and private addresses by default, and a collector is usually both. Allow them with `http.ClientReactorConfig { allow_http: true, allow_private_ips: true }` only when it is.
- Resolve settings from `std.sys.Env` in `main`, in an outer `provide { std.sys.Host, ... }`, and pass them to the layers as arguments.
- The dashboard has no login. Reach it through a tunnel; leave the port closed.

## Cron

Register before `vision.serve`; the run arrives at `CronHandler.on_cron(name)`. Expressions have five fields and are in UTC. Schedules live in memory, so each running copy of the service fires its own.

```blood
layer Nightly: vision.queue.CronHandler needs { vision.queue.CronHandler, vision.Telemetry } {
    fn on_cron(name: str) fails { vision.queue.JobError } {
        if name == "report" { vision.core.log("info", "building the report") }
        vision.queue.CronHandler.on_cron(name)?
    }
}

fn register_jobs() needs { vision.queue.Cron, std.sys.Clock } fails { vision.queue.InvalidCron } {
    vision.queue.cron("report", "0 3 * * *")?
    vision.queue.every("sweep", 60_000)?
}
```
