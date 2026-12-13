const TRACKING_QUERY_PARAMETERS = new Set([
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "utm_campaign",
  "utm_content",
  "utm_medium",
  "utm_source",
  "utm_term",
]);

export function canonicalSourceUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_QUERY_PARAMETERS.has(key.toLocaleLowerCase())) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    const path = url.pathname;
    let end = path.length;
    while (end > 1 && path[end - 1] === "/") end--;
    if (end !== path.length) url.pathname = path.slice(0, end);
    return url.toString();
  } catch {
    return value;
  }
}
