# Commands: self-host and Cloudflare deploy

Both run from the repository root with Bun (`packageManager` in `package.json`).

## Self-host on workerd (one origin, local state)

```sh
bun install
bun run run-local        # builds the frontend, then starts the backend and Gatekeepers on workerd
curl http://localhost:8787/api/version   # the backend's build answer; the origin run-local prints is the same
```

`run-local` serves the frontend and API on one origin. Pass `--use-workers-ai-binding` to route models
through the Workers AI binding in local development.

## Cloudflare deploy (the account in `deployment.jsonc`)

```sh
bun install
bun run cf-os check     # dry run of every Worker: test suites, generated configs, build
bun run cf-os deploy    # deploys every Worker and binding in deployment.jsonc
```

Needs `CLOUDFLARE_API_TOKEN` (Workers, KV, R2, D1, Access, AI Gateway). Every push to `main` runs
`cf-os check` then `cf-os deploy` in `.github/workflows/deploy.yml`, which reads that token from the repository secret of the same name.
