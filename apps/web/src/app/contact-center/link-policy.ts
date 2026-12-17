export function secureUrl(raw: string) {
  try {
    const u = new URL(raw);
    return raw.length <= 1600 &&
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      u.hostname.includes(".") &&
      !/\s/.test(raw)
      ? u.href
      : "";
  } catch {
    return "";
  }
}
