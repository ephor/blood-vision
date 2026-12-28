# A codebase with several services

`example/` in the Blood Vision repository is a tested shop built this way: orders call inventory and payments, mail and receipts listen to events.

## Folders

One folder and one namespace per service.

| File | Holds |
|---|---|
| `orders/orders.blood` | The interface: types, errors with their status, `pub service`, names of its topics |
| `orders/live.blood` | The layers: the implementation, its subscribers and cron jobs |
| `main.blood` | The root service that mounts the others, `pub bundle Services`, `main` |

A service without endpoints is a plain `pub service` without `@derive(http.Api)`. A feature that only listens, such as mail, is a folder with a subscriber and no service.

Adding a service: put its layers in `Services`; when it has endpoints, also mount it in the root and pass its contract to `vision.serve`. The production entry reuses the same `Services`.

Keep `http.App` middleware out of `Services` (a bundle loses its order), and layers with parameters too (a bundle refuses them): both go in `provide`.

## Who calls whom

- **The caller needs the answer** (reserve stock, charge a card): list the other service in `needs` and call its interface. It is a function call in the same trace. Name the interface, never its `Live` layer: tests then put a double in its place.
- **It only follows from what happened** (mail, receipt, statistics): `emit`, and let the other side subscribe.
- **Two services need each other**: layers cannot form a circle. Turn one direction into an event, or move the shared part into a third service.
- **A later step fails**: undo the earlier one with `errdefer`, as `place` in `orders/live.blood` releases the stock.

## What to record

One request makes one trace and one wide event, through however many services it goes.

- `span` around each public operation of a service, named `service.action`. The dashboard groups logs under the span they were written in, so a service's lines stay together, and draws the lines between services on its map from these names: spell `service` as the service is called (`Orders`, `orders.create`).
- `add_context` for facts to look requests up by. Use one key per service holding a struct: a second value under the same key replaces the first.
- `log` for the course of events. A line that only carries data belongs in `add_context`.
