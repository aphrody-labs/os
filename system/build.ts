#!/usr/bin/env bun
// Builds the system layer pinned in system/ (submodules at release tags), each with its own build system.
//   bun system/build.ts sync                 fetch the pinned submodules (shallow)
//   bun system/build.ts build [name...]      cargo upstreams, each with its pinned toolchain and own target dir
//   bun system/build.ts kernel [config]      Linux from system/linux (defconfig unless a .config is given)
//   bun system/build.ts asterinas            Asterinas through its OSDK
import { $ } from "bun";
import { cpus } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const system = (name: string) => join(root, "system", name);

// Extra cargo arguments per upstream (everything else is a plain `cargo build --release`).
const CARGO: Record<string, string[]> = {
  kiri: [],
  youki: ["-p", "youki"],
  coreutils: ["--features", "unix"],
  findutils: [],
  diffutils: [],
  sed: [],
  grep: [],
  "fish-shell": [],
};

async function sync() {
  await $`git -C ${root} submodule update --init --depth 1 system`;
}

async function build(names: string[]) {
  for (const name of names.length ? names : Object.keys(CARGO)) {
    const extra = CARGO[name];
    if (!extra) throw new Error(`unknown upstream ${name} (known: ${Object.keys(CARGO).join(", ")})`);
    const dir = system(name);
    // `rustup run` pins every rustc of the build to the upstream's toolchain; an own target/build dir per upstream
    // keeps artifacts of different toolchains and global cargo wrappers apart.
    const toolchain = (await $`rustup show active-toolchain`.cwd(dir).text()).split(" ")[0];
    const target = join(root, "target", "system", name);
    await $`rustup run ${toolchain} cargo build --release ${extra}`
      .cwd(dir)
      .env({ ...Bun.env, CARGO_TARGET_DIR: target, CARGO_BUILD_BUILD_DIR: target });
  }
}

async function kernel(config?: string) {
  const dir = system("linux");
  if (config) {
    await Bun.write(join(dir, ".config"), Bun.file(resolve(config)));
    await $`make -C ${dir} olddefconfig`;
  } else {
    await $`make -C ${dir} defconfig`;
  }
  await $`make -C ${dir} -j${cpus().length}`;
}

async function asterinas() {
  const dir = system("asterinas");
  await $`cargo install --locked --path ${join(dir, "osdk")}`;
  await $`make -C ${dir} kernel`;
}

const [cmd, ...args] = Bun.argv.slice(2);
if (cmd === "sync") await sync();
else if (cmd === "build") await build(args);
else if (cmd === "kernel") await kernel(args[0]);
else if (cmd === "asterinas") await asterinas();
else {
  console.error("usage: bun system/build.ts sync | build [name...] | kernel [config] | asterinas");
  process.exit(2);
}
