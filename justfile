# os recipes (`just --list`): the contract the epoch root calls, over the pnpm scripts of package.json.
pnpm := "bunx $(jaq -r .packageManager package.json | cut -d+ -f1)"

default:
    @just --list

# Lint, script types and generated Worker configs
check:
    {{ pnpm }} install --frozen-lockfile
    {{ pnpm }} lint:check
    {{ pnpm }} types:scripts
    {{ pnpm }} configs:check

# Tests of every package
test:
    {{ pnpm }} run test

# Build of every package
build:
    {{ pnpm }} run build
