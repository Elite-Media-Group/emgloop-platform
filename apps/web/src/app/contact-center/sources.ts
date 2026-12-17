import { check, val, type Firm, type Input } from "./domain";
export type Attribution = {
  campaign: string;
  source: string;
  firm_code: string;
  did: string;
  sourceId: string;
};
export type Route = Attribution & {
  start: number;
  end?: number;
  pool?: string;
};
export type Directory = {
  rentals?: import("./rental").Rental[];
  campaigns: string[];
  sources: { id: string; name: string; code: string; email: string }[];
  routes: Route[];
  numbers: string[];
};
export function directory(f: Firm, practice = false): Directory {
  return (
    f.settings.directory ?? {
      campaigns: [f.vertical === "SSDI law" ? "SSDI" : f.vertical],
      sources: [],
      routes: [],
      numbers: practice ? ["+12025550101", "+12025550102", "+12025550103"] : [],
    }
  );
}
export function resolveRoute(
  book: Directory,
  did: string,
  time: number,
): Attribution | undefined {
  const found = book.routes.filter(
    (r) =>
      r.did === did && r.start <= time && (r.end === undefined || time < r.end),
  );
  if (found.length !== 1) return;
  const { source, sourceId, campaign, firm_code } = found[0]!;
  return { source, sourceId, campaign, firm_code, did };
}
export function updateDirectory(
  f: Firm,
  p: Input,
  inventory: string[],
  id: string,
  time: number,
  practice = false,
) {
  check(
    Number(p.rev) === f.revision,
    "Workspace changed. Refresh before editing.",
  );
  const book = structuredClone(directory(f, practice));
  const clean = (s: string | undefined, n = 80) => {
    const x = val(s, n, true);
    check(!/^[=+@-]|[\u0000-\u001f]/.test(x), "Use a plain name or code.");
    return x;
  };
  const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  if (p.action === "campaign") {
    const name = clean(p.campaign);
    check(!book.campaigns.some((c) => eq(c, name)), "Campaign already exists.");
    book.campaigns.push(name);
  } else if (p.action === "release") {
    const r = book.routes.find((x) => x.did === p.did && !x.end);
    check(r, "Assignment no longer active.");
    r.end = time;
  } else {
    check(
      p.action === "assign" && book.campaigns.includes(p.campaign!),
      "Select a campaign.",
    );
    let src = book.sources.find((x) => x.id === p.sourceId);
    if (!src) {
      check(!p.sourceId, "Select an existing source.");
      const name = clean(p.name),
        code = clean(p.code || name);
      check(
        !book.sources.some((x) => eq(x.name, name) || eq(x.code, code)),
        "Name or firm code already used. Select the existing source.",
      );
      const email = val(p.email || "", 180);
      check(
        !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        "Enter a valid email.",
      );
      src = { id, name, code, email };
      book.sources.push(src);
    }
    const numbers = val(p.numbers ?? "", 1800)
      .split(",")
      .filter(Boolean);
    const pool = val(p.pool || "", 60);
    if (pool) {
      clean(pool);
      check(numbers.length > 1, "Choose at least two numbers for a pool.");
      check(
        !book.routes.some((r) => !r.end && r.pool && eq(r.pool, pool)),
        "Choose a different pool name.",
      );
    }
    check(
      numbers.length > 0 && numbers.length <= 50,
      "Select 1–50 phone numbers.",
    );
    for (const did of numbers) {
      check(
        inventory.includes(did) &&
          !book.routes.some((r) => r.did === did && !r.end),
        "Number unavailable or already assigned.",
      );
      book.routes.push({
        did,
        start: time,
        pool,
        sourceId: src.id,
        source: src.name,
        firm_code: src.code,
        campaign: p.campaign!,
      });
    }
  }
  return book;
}
