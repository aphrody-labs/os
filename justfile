# os recipes (`just --list`): the contract the epoch root calls, over the Bun scripts of package.json.

default:
    @just --list

# Lint, script types, generated Worker configs, then every deploy dry-run (cf-os check)
check:
    bun install --frozen-lockfile
    bun run lint
    bun run check

# Tests of every package
test:
    bun run test

# Build of every package
build:
    bun run build

# Deploy os.aphrody.com from deployment.jsonc
deploy:
    bun run deploy
