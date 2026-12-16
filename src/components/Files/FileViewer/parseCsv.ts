/**
 * Splits CSV text into rows of cells (RFC 4180: quoted fields, doubled quotes
 * and line breaks inside quotes). Stops after `maxRows` rows. `partial`
 * says the text ended inside a row (no line break after it, or an open
 * quote), as text cut off mid-file does.
 */
export function parseCsv(text: string, maxRows: number) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (rows.length >= maxRows) {
        return {
          rows,
          truncated: text.slice(i + 1).trim().length > 0,
          partial: false,
        };
      }
    } else {
      cell += char;
    }
  }
  const partial = !!cell || row.length > 0 || inQuotes;
  if (partial) {
    row.push(cell);
    rows.push(row);
  }
  return { rows, truncated: false, partial };
}
