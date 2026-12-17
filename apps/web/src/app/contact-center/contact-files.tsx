"use client";
import { useState, useEffect, useRef } from "react";
import { validDocument } from "./file-policy";
type Row = { id: string; name: string; file?: File };
const demo = new Map<string, Row[]>();
export default function ContactFiles({
  item,
  practice,
}: {
  item: string;
  practice: boolean;
}) {
  const [rows, set] = useState<Row[]>([]),
    [message, note] = useState(""),
    [busy, lock] = useState(true);
  const picker = useRef<HTMLInputElement>(null);
  async function request(op: string, id = "", file?: File) {
    const res = await fetch(
      "/contact-center/files?" + new URLSearchParams({ op, item, id }),
      {
        method: "POST",
        headers: {
          "x-loop-document": "1",
          "x-file-name": encodeURIComponent(file?.name || ""),
        },
        body: file,
      },
    );
    if (!res.ok)
      throw Error(
        res.status === 409
          ? "This contact has reached 25 files."
          : "File unavailable. Refresh and check contact access.",
      );
    return res;
  }
  useEffect(() => {
    let alive = true;
    if (practice) {
      set(demo.get(item) || []);
      lock(false);
      return;
    }
    request("list")
      .then((r) => r.json())
      .then((data) => {
        if (alive) set(data);
      })
      .catch(() => {
        if (alive) note("Unable to load files. Refresh to retry.");
      })
      .finally(() => {
        if (alive) lock(false);
      });
    return () => {
      alive = false;
    };
  }, [item, practice]);
  async function action(file?: File, row?: Row) {
    lock(true);
    note("");
    try {
      if (file) {
        if (
          file.size > 2097152 ||
          !validDocument(file.name, new Uint8Array(await file.arrayBuffer()))
        )
          throw Error(
            "Choose a PDF, JPEG or PNG up to 2 MB with a simple filename.",
          );
        if (rows.length >= 25) throw Error("Limit of 25 files per contact.");
        const next = practice
          ? [{ id: crypto.randomUUID(), name: file.name, file }, ...rows]
          : await (await request("upload", "", file)).json();
        if (practice) demo.set(item, next);
        set(next);
        note(practice ? "Added for practice only." : "File uploaded.");
      } else if (row) {
        const blob =
          row.file || (await (await request("download", row.id)).blob());
        const a = document.createElement("a");
        a.download = row.name;
        a.href = URL.createObjectURL(blob);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      }
    } catch (e) {
      note(e instanceof Error ? e.message : "Unable to complete file request.");
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <h2>Contact files</h2>
      <p>
        PDF, JPEG or PNG · 2 MB each · 25 files per contact. Use fictional files
        only. {practice ? "Practice files clear on reload." : ""}
      </p>
      <input
        hidden
        type="file"
        ref={picker}
        accept=".pdf,.jpg,.jpeg,.png"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void action(file);
        }}
      />
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={() => picker.current?.click()}
      >
        Upload file
      </button>
      <p role="status">{busy ? "Working…" : message}</p>
      {rows.map((row) => (
        <div className="line" key={row.id}>
          <span className="grow">{row.name}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => action(undefined, row)}
          >
            Download
          </button>
        </div>
      ))}
    </>
  );
}
