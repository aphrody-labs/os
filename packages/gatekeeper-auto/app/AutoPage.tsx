import { Button } from "@cloudflare/kumo";
import { CaretRight, Play, Wrench } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { RpcStub } from "capnweb";
import type { AutoAppApi, AutoMe, AutoTool } from "../src/app-types";
import { reportIssue } from "./error-reporting";

/** Pretty-prints an MCP result, or the refusal text when the tool itself reported an error. */
function render(result: unknown): string {
  return JSON.stringify(result, null, 2);
}

/** The Auto page: the signed-in person's Auto tools, run one at a time with JSON arguments they type. */
export default function AutoPage({ api }: { api: RpcStub<AutoAppApi> }) {
  const [me, setMe] = useState<AutoMe | null>(null);
  const [tools, setTools] = useState<AutoTool[] | null>(null);
  const [selected, setSelected] = useState<AutoTool | null>(null);
  const [argsText, setArgsText] = useState("{}");
  const [result, setResult] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const fail = (what: string) => (error: unknown) => {
      reportIssue("auto.request", error, { handled: true });
      setStatus(`${what}: ${error instanceof Error ? error.message : String(error)}`);
    };
    api.me().then(setMe).catch(fail("Could not reach Auto"));
    api.tools().then(setTools).catch(fail("Could not list Auto's tools"));
  }, [api]);

  const run = async () => {
    if (!selected) return;
    let args: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(argsText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("The arguments must be a JSON object.");
      args = parsed as Record<string, unknown>;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "The arguments are not JSON.");
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      setResult(render(await api.callTool(selected.name, args)));
    } catch (error) {
      reportIssue("auto.tool", error, { handled: true });
      setStatus(`${selected.name} failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-4 p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold">Auto</h1>
        <p className="text-sm text-kumo-subtle">{me ? `Signed in as ${me.name} (${me.email}).` : "Connecting to Auto…"}</p>
      </header>

      {status ? <p role="status" className="text-sm text-kumo-danger">{status}</p> : null}
      {tools === null ? <p className="text-sm text-kumo-subtle">Loading tools…</p> : null}

      {tools && tools.length > 0 ? (
        <ul className="divide-y divide-kumo-line rounded-md border border-kumo-line">
          {tools.map((tool) => (
            <li key={tool.name}>
              <button
                className={`flex w-full items-center gap-2 px-3 py-2 text-left ${selected?.name === tool.name ? "bg-kumo-tint" : ""}`}
                onClick={() => {
                  setSelected(tool);
                  setResult(null);
                  setArgsText("{}");
                }}
              >
                <Wrench size={16} />
                <span className="font-medium">{tool.name}</span>
                <span className="truncate text-sm text-kumo-subtle">{tool.description ?? ""}</span>
                <CaretRight size={12} className="ml-auto" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {selected ? (
        <section className="flex flex-col gap-3 rounded-md border border-kumo-line p-4" aria-label="Run a tool">
          <h2 className="font-semibold">{selected.name}</h2>
          {selected.inputSchema ? (
            <pre className="max-h-48 overflow-auto rounded bg-kumo-tint p-3 text-xs">{render(selected.inputSchema)}</pre>
          ) : null}
          <label className="flex flex-col gap-1 text-sm">
            Arguments (JSON object)
            <textarea
              className="min-h-24 rounded-md border border-kumo-line bg-kumo-control p-2 font-mono text-xs"
              value={argsText}
              onChange={(event) => setArgsText(event.target.value)}
            />
          </label>
          <Button onClick={run} disabled={busy} icon={<Play size={16} />}>
            Run {selected.name}
          </Button>
          {result !== null ? <pre className="max-h-96 overflow-auto rounded bg-kumo-tint p-3 text-xs">{result}</pre> : null}
        </section>
      ) : null}
    </main>
  );
}
