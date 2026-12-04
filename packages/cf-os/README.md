# cf-os

The command line for this Cloudflare OS fork: it configures `deployment.jsonc`, checks and deploys the Workers, and drives the running instance through its API. Run it from anywhere inside the repository with `bun run cf-os <command>`.

```sh
bun run cf-os init                  # configure the deployment, then offer to deploy
bun run cf-os check                 # validate, check the account, test, build, dry-run every deploy
bun run cf-os deploy                # the same, then deploy for real
bun run cf-os secrets               # set the optional Gatekeepers' OAuth credentials
bun run cf-os access                # find or create the Access application, write its issuer and audience
bun run cf-os update                # merge upstream cloudflare/cloudflare-os main into this fork
bun run cf-os api list-workspaces   # call the running instance's API: here, list its workspaces
```

## Commands

| Command | What it does | Account |
| --- | --- | --- |
| `init` | Configures `deployment.jsonc`: signs in to `cf`, asks for the values still placeholders, and offers the optional Gatekeepers. With `--take-over <instance>` it takes over a hosted instance (see below) | Reads; writes the file |
| `import [<instance>]` | Reads what a hosted instance runs and reports its release, its commit, whether this fork is behind it, and the values that redeploy over it. Nothing is written without `--out` | Read-only |
| `access [--dry-run]` | Finds or creates the Access application for the router's hostname, and writes `access.issuer` and `access.audience` | Creates one application, unless one already names the hostname |
| `secrets [<slug>...]` | Asks, masked, for the OAuth credentials an optional Gatekeeper's Worker lacks, and sets them with `wrangler secret bulk` on stdin. Never creates a Worker | Sets secrets on existing Workers |
| `check` | Validates the file, checks the account has what it names, refuses a deploy over Durable Object storage a newer release migrated, runs the tests and builds, and dry-runs every deploy | Read-only |
| `deploy` | The same checks, then deploys every Worker. No confirmation | Deploys |
| `update [--to <commit>] [--dry-run]` | Merges upstream's `main` (or `--to <commit>` on it) into the checkout, never backwards, and writes `.cf-os/update.md` listing what came in | Git only |
| `api [public] <command> [<arguments>]...` | Calls the running instance's API with this repository's CLI (`packages/api-cli`). Each command calls a method on what the one before returned. `api search "<task>"` finds the command line for a task | Calls the instance |

Every command takes `--config <path>` (default: `deployment.jsonc` in the project root), `--account <id>` (`init` and `import` use it ahead of the file's `accountId`; `check`, `deploy`, `access` and `secrets` refuse one other than the file's), `--profile <name>` (passed to every `cf` call), and `--help`.

Sign-in is `cf`'s. Alternatively set `CLOUDFLARE_API_TOKEN`; `deploy` needs either, because before it builds it reads each Worker's Durable Object migrations.

Questions are asked only when stdin and stdout are both terminals and `CI` is unset. Without a terminal, a missing answer fails and names the flag to pass. Results meant for scripts are JSON on stdout.

## Taking over a hosted instance

```sh
bun run cf-os init --take-over <instance> --account <id> [--router <name>] [--backend <name>] [--release <id>] [--commit <sha>] [--pdf-renderer <name>]
bun run cf-os import <instance> --account <id>            # report only
bun run cf-os import <instance> --account <id> --out deployment.jsonc
```

The takeover redeploys this repository over the Workers the instance already runs, so its data stays where it is. The fork is never moved behind the instance: a commit behind the instance's is moved forward first, staged, and a takeover stops when that is not possible. The full procedure is [Migrating from the hosted deploy](../../docs/deploy/migrate-from-hosted.md).

## Driving an instance: `cf-os api`

`cf-os api` calls a running instance's [Cap'n Web](https://github.com/cloudflare/capnweb) API, the one its frontend uses, so an agent can list workspaces, read chats and approve actions without a browser. It runs `packages/api-cli` as a child process and passes every argument through, except the global `--config`, `--account` and `--profile`.

```sh
bun run cf-os api search "list chats"       # the commands for a task, as JSON (connects to nothing)
bun run cf-os api --help                    # the commands, and the default instance or why there is none
bun run cf-os api whoami                    # who the session signed in as
bun run cf-os api whoami --url http://localhost:8787 --username <name>   # a dev server
```

The default instance is the deployment's public origin from `deployment.jsonc`. On a deployment only its admins may use the API; sign in as an admin with `cloudflared access login <origin>`. A local dev server allows anyone.

## Output

`import`, `access`, `secrets`, `update` and `api --dry-run` print JSON on stdout for scripts; everything else prints text.
