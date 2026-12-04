// Vite+ tasks for the `cf-os` CLI: `build` type-checks it (nothing is emitted; `node` runs the
// sources), and `test` runs its `node --test` suites.
//
// `test` uses the shared `@gadgets/scripts` test task, `node --test` rather than vitest, so only its
// watchdog part applies. `cwd: '../..'` because several suites are repository-wide guards rather than
// unit tests of this directory: they read the root manifests and the Worker configs under `packages/`
// and name those paths from the repository root.

import { TESTS_WITH_TIMEOUT_ENV, withTestTimeout } from '@gadgets/scripts/vitest-task'

export default {
  run: {
    tasks: {
      build: {
        command: 'tsc -p tsconfig.json',
        cache: {
          // Listed, not left to `{ auto: true }` alone: vp's automatic tracking does not see what tsc
          // (tsgo) reads, so with auto alone a type error replays the last cached pass. The types it
          // reads from elsewhere are `@gadgets/scripts` (the type-only `manifest-lib` import) and
          // dependencies, whose versions the lockfile pins.
          input: [
            { auto: true },
            { pattern: 'src/**/*.ts', base: 'package' },
            { pattern: '{package.json,tsconfig*.json,vite.config.ts}', base: 'package' },
            { pattern: '{tsconfig.json,bun.lock}', base: 'workspace' },
            { pattern: 'scripts/release/manifest-lib.ts', base: 'workspace' },
          ],
          output: [],
        },
      },
      test: {
        command: withTestTimeout("node --test 'packages/cf-os/src/**/*.test.ts'"),
        cwd: '../..',
        cache: {
          env: TESTS_WITH_TIMEOUT_ENV,
          // Workspace-wide, matching `cwd`: a guard that stopped seeing a file it asserts about would
          // cache-hit its way to a stale pass. Every fixture the suites write goes under the OS temp
          // directory, so none of them writes its own input, with one exception: `cf-os api`'s suite
          // regenerates the CLI's command table when it is stale. Those are generated outputs, so they
          // are left out.
          input: [
            { auto: true },
            { pattern: '!**/node_modules/.vite/**', base: 'workspace' },
            { pattern: '!**/node_modules/.vite-temp/**', base: 'workspace' },
            { pattern: '!**/.wrangler/**', base: 'workspace' },
            { pattern: '!packages/api-schema/generated/**', base: 'workspace' },
            { pattern: '!packages/api-cli/generated/**', base: 'workspace' },
          ],
          output: [],
        },
      },
    },
  },
}
