export type ReportTarget =
  | "discussion"
  | `comment-${string}`
  | `request-${string}`;

export function reportLinkTarget(
  query: Pick<URLSearchParams, "get">,
): ReportTarget | undefined {
  const comment = query.get("comment");
  const request = query.get("request");
  if (comment) return `comment-${comment}`;
  if (request) return `request-${request}`;
}

export function closeReportURL(search: string) {
  const query = new URLSearchParams(search);
  for (const name of ["report", "comment", "request"]) query.delete(name);
  return query.size ? `/?${query}` : "/";
}

// The dialog already shows this title. Preserve all other headings and the
// original Markdown used for editing, copying, and extracting Context.
export function reportReadingBody(title: string, body: string) {
  const heading = body.match(
    /^(?:[ \t]*\r?\n)* {0,3}#{1,6}[ \t]+([^\r\n]+)\r?\n/,
  );
  if (!heading || heading[1].trim() !== title.trim()) return body;
  const rest = body.slice(heading[0].length);
  return rest.trim() ? rest : body;
}

// Bound work per row, even when the report contains a large log or code block.
export function reportPreview(title: string, body: string) {
  let summary = "";
  let fence = "";
  const sample = body.slice(0, 4096);
  for (const raw of sample.split(/\r?\n/)) {
    const line = raw.trim();
    const marker = line.match(/^(`{3,}|~{3,})/)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence)) fence = "";
      continue;
    }
    if (!line || fence || /^[-=|:*_\s]+$/.test(line)) continue;
    const text = line
      .replace(/^(?:>\s*)+/, "")
      .replace(/^(?:#{1,6}|[-+*]|\d+[.)])\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "")
      .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
      .replace(/(``?|\*\*|~~|__)(.+?)\1/g, "$2")
      .replace(/^\||\|$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || (!summary && text === title.trim())) continue;
    if (summary) summary += /[。！？.!?…：:]$/.test(summary) ? " " : " · ";
    summary += text;
    if (summary.length > 360) {
      const chars = Array.from(summary);
      if (chars.length > 360)
        return chars.slice(0, 359).join("").trimEnd() + "…";
    }
  }
  return summary;
}
