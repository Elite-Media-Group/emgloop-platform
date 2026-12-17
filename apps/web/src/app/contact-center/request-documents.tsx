"use client";
import { useState } from "react";
export function DocumentRequests({
  initial = "",
  disabled = false,
}: {
  initial?: string;
  disabled?: boolean;
}) {
  const [selected, change] = useState(initial.split(",").filter(Boolean));
  return (
    <details>
      <summary>Request documents by SMS</summary>
      <p>
        Prepare requests for this intake. SMS delivery and secure links are
        pending setup. No texts will be sent.
      </p>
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
