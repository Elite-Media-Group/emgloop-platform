"use client";
import { Messages } from "./messages";
import type { Item } from "./domain";
import { useState } from "react";
export function DocumentRequests({
  contact,
  practice = false,
  initial = "",
  disabled = false,
}: {
  initial?: string;
  contact?: Item;
  practice?: boolean;
  disabled?: boolean;
}) {
  const [selected, change] = useState(initial.split(",").filter(Boolean));
  return (
    <details className="ccRequests">
      <summary>SMS · Email · Request documents</summary>
      {!disabled && contact && (
        <Messages key={contact.id} contact={contact} practice={practice} />
      )}
      <h3>Track outstanding documents</h3>
      {[
        ["license", "Driver’s license · upload"],
        ["upload", "Supporting documents · upload"],
        ["retainer", "Retainer · signature"],
        ["signature", "Additional paperwork · signature"],
      ].map(([key, label]) => (
        <label key={key}>
          <input
            type="checkbox"
            disabled={disabled}
            checked={selected.includes(key!)}
            onChange={(e) =>
              change(
                e.target.checked
                  ? [...selected, key!]
                  : selected.filter((k) => k !== key),
              )
            }
          />
          {label}
        </label>
      ))}
      <input
        type="hidden"
        name="requestedDocs"
        value={disabled ? "" : selected.join(",")}
      />
      {selected.length > 0 && (
        <p role="status">
          Saving intake adds {selected.length} outstanding request(s) to the
          contact’s document checklist. Never request ID images by text.
        </p>
      )}
    </details>
  );
}
