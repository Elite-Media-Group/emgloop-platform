"use client";
import { useState, useEffect, useRef } from "react";
import { validDocument } from "./file-policy";
import { SecureReturns } from "./secure-returns";
type Row = { id: string; name: string; file?: File; folder: string };
const demo = new Map<string, Row[]>();
export default function ContactFiles({
  item,
  practice,
  manager = false,
  intakes = [],
  documents = [],
}: {
  item: string;
  practice: boolean;
  manager?: boolean;
  intakes?: { id: string; at: string }[];
  documents?: {id:string;name:string;received:boolean}[];
}) {
  const company = item === "company";
  const folders = company
    ? ["Criteria", "Scripts", "Blank retainers", "Policies", "Other"].map(
        (id) => ({ id, label: id }),
      )
    : [
        ...intakes.map((x) => ({
          id: x.id,
          label:
            "Intake " +
            new Date(x.at).toLocaleString() +
            " · " +
            x.id.slice(-6),
        })),
        { id: "General", label: "General contact files" },
      ];
  const [folder, choose] = useState(folders[0]!.id);
  const [rows, set] = useState<Row[]>([]),
    [message, note] = useState(""),
    [busy, lock] = useState(true);
  const picker = useRef<HTMLInputElement>(null);
  async function request(op: string, id = "", file?: File) {
    const res = await fetch(
      "/contact-center/files?" + new URLSearchParams({ op, item, id, folder }),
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
          ? "This folder collection has reached 25 files."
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
        if (rows.length >= 25)
          throw Error("Limit of 25 files per contact or company library.");
        const next = practice
          ? [
              { id: crypto.randomUUID(), name: file.name, file, folder },
              ...rows,
            ]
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
      <h2>{company ? "Company library" : "Customer files"}</h2>
      {company && (
        <p>
          Team resources only. Keep completed paperwork in the customer’s
          intake.
        </p>
      )}
      <p>
        PDF, JPEG or PNG · 2 MB each · 25 files per contact or company library.
        Use fictional files only.{" "}
        {practice ? "Practice files clear on reload." : ""}
      </p>
      {(!company || manager) && (
        <>
          <label>
            {company ? "Document category" : "Attach to"}
            <select
              value={folder}
              onChange={(e) => choose(e.target.value)}
              disabled={busy}
            >
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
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
            {company ? "Upload company document" : "Upload file"}
          </button>
        </>
      )}
      <p role="status">{busy ? "Working…" : message}</p>
      {!company && <SecureReturns item={item} folder={folder} documents={documents} manager={manager} practice={practice}/> }
      {Array.from(new Set(rows.map((r) => r.folder))).map((group) => (
        <div key={group}>
          <h3>
            {folders.find((f) => f.id === group)?.label || "Intake " + group}
          </h3>
          {rows
            .filter((r) => r.folder === group)
            .map((row) => (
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
        </div>
      ))}
    </>
  );
}

