# os-deploy recipes (`just --list`): the contract the epoch root calls, over the pnpm scripts of package.json.
pnpm := "bunx $(jaq -r .packageManager package.json | cut -d+ -f1)"

default:
    @just --list

# Lint, then every Worker config generated and each deploy dry-run (cf-os check)
check:
    {{ pnpm }} install --frozen-lockfile
    {{ pnpm }} lint:check
    {{ pnpm }} run check

# Tests of every package
test:
    {{ pnpm }} run test

# Build of every package
build:
    {{ pnpm }} run build
