import type { Item } from "./domain";
export function requestedDocuments(
  item: Item,
  raw: string | undefined,
  id: string,
) {
  if (!raw || item.archived || item.dnc) return;
  const docs = (item.documents ??= []);
  const choices = {
    license: "Driver’s license upload",
    upload: "Supporting documents upload",
    retainer: "Retainer signature",
    signature: "Additional paperwork signature",
  };
  for (const [key, title] of Object.entries(choices)) {
    const name = title + " · outstanding";
    if (
      raw.split(",").includes(key) &&
      !docs.some((d) => d.name === name && !d.received)
    ) {
      if (docs.length >= 100) throw new Error("Document checklist full");
      docs.push({ id: id + "-" + key, name, received: false });
    }
  }
}
