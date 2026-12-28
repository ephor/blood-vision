# A new package

1. `blood new shop`.
2. Take the `package.blood` block from "A new service" in Blood Vision's `README.md` and change the name and the entry. Blood wants every capability spelled out; the block is the same for every service.
3. Write `main.blood` from the template in `SKILL.md`.
4. `blood pkg lock`, then `blood run`.

`blood pkg lock` refuses with "authority approval required" when a dependency needs more. It prints the missing `Dep` or `Grant` line: read what it asks for, and paste it if that is expected. In a workspace, `grants` go in `workspace.blood` and paths must point at members.

The API listens on `PORT` (3000) and the dashboard on `VISION_PORT` (9500, loopback only).
