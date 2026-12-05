import { Button } from "@cloudflare/kumo";
import { CaretRight, File, Folder, FloppyDisk, UploadSimple } from "@phosphor-icons/react";
import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import type { RpcStub } from "capnweb";
import type { CraftAppApi, CraftEntry, CraftMe } from "../src/app-types";
import { reportIssue } from "./error-reporting";

type Opened = { entry: CraftEntry; text: string | null; size: number };

/** Decodes a file for a preview when it is text; other files show their size only. */
function previewOf(entry: CraftEntry, bytes: Uint8Array): string | null {
  const textual = entry.mime?.startsWith("text/") || /json|xml|javascript|markdown/.test(entry.mime ?? "");
  return textual ? new TextDecoder().decode(bytes) : null;
}

/** The Craft file manager: the signed-in person's apps, folders and files. */
export default function CraftPage({ api }: { api: RpcStub<CraftAppApi> }) {
  const [me, setMe] = useState<CraftMe | null>(null);
  const [folder, setFolder] = useState("");
  const [entries, setEntries] = useState<CraftEntry[] | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = useCallback((what: string, error: unknown) => {
    reportIssue("craft.request", error, { handled: true });
    setStatus(`${what}: ${error instanceof Error ? error.message : String(error)}`);
  }, []);

  const load = useCallback(async (next: string) => {
    try {
      setEntries(await api.list(next));
      setFolder(next);
    } catch (error) {
      fail("Could not list the folder", error);
    }
  }, [api, fail]);

  useEffect(() => {
    api.me().then(setMe).catch((error) => fail("Could not reach Craft", error));
    void load("");
  }, [api, fail, load]);

  const open = async (entry: CraftEntry) => {
    setBusy(true);
    try {
      const file = await api.read(entry.id);
      setOpened({ entry: file.entry, text: previewOf(file.entry, file.bytes), size: file.bytes.byteLength });
      setStatus(null);
    } catch (error) {
      fail("Could not open the file", error);
    } finally {
      setBusy(false);
    }
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>, replace: boolean) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (replace && opened) {
        const saved = await api.write(opened.entry.id, bytes, opened.entry.etag ?? undefined);
        setStatus(`Saved ${saved.name}.`);
      } else {
        const saved = await api.create(folder, file.name, bytes);
        setStatus(`Created ${saved.name}.`);
      }
      setOpened(null);
      await load(folder);
    } catch (error) {
      fail("Could not save the file", error);
    } finally {
      setBusy(false);
    }
  };

  const crumbs = folder ? folder.split("/").filter(Boolean) : [];

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-4 p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold">Craft</h1>
        <p className="text-sm text-kumo-subtle">
          {me ? `Signed in as ${me.display}. Apps: ${me.apps.join(", ") || "none"}.` : "Connecting to Craft…"}
        </p>
      </header>

      <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Folder">
        <button className="underline" onClick={() => load("")}>Root</button>
        {crumbs.map((name, index) => (
          <span key={`${index}-${name}`} className="flex items-center gap-1">
            <CaretRight size={12} />
            <button className="underline" onClick={() => load(crumbs.slice(0, index + 1).join("/"))}>{name}</button>
          </span>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-kumo-line px-3 py-2 text-sm">
          <UploadSimple size={16} />
          New file in this folder
          <input type="file" className="sr-only" onChange={(event) => upload(event, false)} disabled={busy} />
        </label>
      </div>

      {status ? <p role="status" className="text-sm">{status}</p> : null}

      {entries === null ? <p className="text-sm text-kumo-subtle">Loading…</p> : null}
      {entries && entries.length === 0 ? <p className="text-sm text-kumo-subtle">This folder is empty.</p> : null}
      {entries && entries.length > 0 ? (
        <ul className="divide-y divide-kumo-line rounded-md border border-kumo-line">
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <button
                className="flex items-center gap-2 text-left"
                onClick={() => (entry.kind === "folder" ? load(entry.path) : open(entry))}
                disabled={busy}
              >
                {entry.kind === "folder" ? <Folder size={16} /> : <File size={16} />}
                <span>{entry.name}</span>
              </button>
              <span className="text-xs text-kumo-subtle">
                {entry.size === null ? "" : `${entry.size.toLocaleString()} bytes`}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {opened ? (
        <section className="flex flex-col gap-3 rounded-md border border-kumo-line p-4" aria-label="Open file">
          <h2 className="font-semibold">{opened.entry.name}</h2>
          {opened.text !== null ? (
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-kumo-tint p-3 text-xs">{opened.text}</pre>
          ) : (
            <p className="text-sm text-kumo-subtle">
              This file type has no preview here ({opened.size.toLocaleString()} bytes). Open it in its Craft app.
            </p>
          )}
          {opened.entry.writable ? (
            <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-md border border-kumo-line px-3 py-2 text-sm">
              <FloppyDisk size={16} />
              Replace with a file from disk
              <input type="file" className="sr-only" onChange={(event) => upload(event, true)} disabled={busy} />
            </label>
          ) : null}
          <Button variant="ghost" onClick={() => setOpened(null)}>Close</Button>
        </section>
      ) : null}
    </main>
  );
}
