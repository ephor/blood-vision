# HTTP beyond one service

## Several services

A root service mounts the others. The handler of a mount only passes the request on.

```blood
@derive(http.Api)
pub service Shop {
    @http.mount(path: "/v1")
    fn orders(mut at: http.At<Orders.Http.Routes>) -> http.Response
}

pub layer Shop.Live: Shop needs { Orders } {
    fn orders(mut at: http.At<Orders.Http.Routes>) -> http.Response { Orders.Http.handle(mut at) }
}
```

Provide `Orders.Live, Shop.Live, Shop.Http.App`: one `Http.App`, that of the root. Pass the mounted contracts second, so that the dashboard lists them apart: `vision.serve(Shop.Http.contract(), [Orders.Http.contract()])`.

## Hooks

Implement only the steps you need: `on_request`, `before_handle`, `after_handle`, `on_error`, `finished`. A response from the first two answers at once.

```blood
layer SignIn: vision.http.Hooks needs { vision.http.Locals } {
    fn before_handle(mut req: http.Request) -> Option<http.Response> {
        if (req.bearer() ?? "") != "secret" {
            return .Some(http.Response.error_json(401, "unauthorized", "sign in first"))
        }
        vision.http.put_local("member", "ada")
        .None
    }
}
```

Provide `vision.http.Locals.Memory, SignIn` and then the layer that runs them, after `Http.App`: `vision.http.Lifecycle` for every request or `vision.http.Guard("/admin")` for routes at or below a prefix. A handler reads `vision.http.local<str>("member")`. A `provide` holds one `Hooks`; put a second set in a nested `provide`.

## Ready middleware

`vision.http.BearerAuth(token)`, `vision.http.RateLimit(vision.http.RateLimitConfig { ... })`, `vision.http.Cors(http.CorsConfig { ... })`. `vision.http.LocalCors` admits pages on this machine, which the dashboard's Send button needs: for development only.

## Your own failures

```blood
@derive(Eq, Show)
pub struct SoldOut { pub sku: str }

impl http.Status for SoldOut {
    fn status(_e: Self) -> u16 { 409 }
}
```

List it in `fails` of the interface and of the layer.
