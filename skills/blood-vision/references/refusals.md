# Refusals and their usual cause

| The compiler says | Do |
|---|---|
| `service_wiring`, `missing_provider` | A body reaches a service that its `needs` lacks. Add it there and on every caller up to `main`. |
| `cannot provide layer ... in a non-entry function` | Only `main` and tests provide layers. Move the `provide` there and give the function `needs`. |
| `ambiguous_provider` | Two layers give one service, often because a bundle has it already. Keep one. |
| `package does not declare capabilities .Ffi` | A call reaches C, even some in `std` (`std.perf.rss_bytes`). Find a service in `std.sys` that does the job. |
| `layer_service_mismatch ... shareable` | A `shareable service` cannot stand on one that is not, such as `sql.Db`. Drop `shareable` from your service. |
| `unsigned_dep` with no line that explains it | A call in a layer's method does not infer. Move the bodies into plain functions one at a time. |
| `does not resolve to a workspace member` | Add the package to `members` in `workspace.blood`. |
| `UseUninit` from `blood build` alone | `all { }` over services whose layers take plain parameters, up to 0.0.26. Use `scope` with `fork`, as `vision/src/serve.blood` does. |
| `command not found: blood` in a service manager | `PATH="$HOME/.blood/bin:$PATH" blood run ...` |
| A package is missing from the cache | `blood pkg fetch` |
| A layer with parameters is refused inside a `bundle` | Put it in `provide` next to the bundle. |
| A closure kept in a `let` is refused because it captures or infers too little | Make it a named function. |
