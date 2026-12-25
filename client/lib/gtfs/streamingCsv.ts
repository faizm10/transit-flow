/**
 * Incremental CSV parser: feed it decoded text chunks, it emits complete rows.
 * Handles quoted fields (including embedded commas/newlines) spanning chunks.
 */
export class StreamingCsv {
  private buf = "";
  header: string[] | null = null;

  constructor(private onRow: (fields: string[]) => void) {}

  push(text: string, final = false): void {
    this.buf += text;
    let start = 0;

    for (;;) {
      // Fast path: find next newline; only do the slow quote-aware scan when
      // the candidate line actually contains a quote character.
      const nl = this.buf.indexOf("\n", start);
      if (nl === -1) break;

      let line = this.buf.slice(start, nl);
      let consumedTo = nl + 1;

      if (line.includes('"')) {
        // Quotes may hide the real line end — scan with state.
        const scan = this.scanQuoted(start);
        if (scan === null) break; // row incomplete, wait for more data
        line = this.buf.slice(start, scan.end);
        consumedTo = scan.next;
      }

      this.emitLine(line);
      start = consumedTo;
    }

    this.buf = this.buf.slice(start);

    if (final && this.buf.trim().length > 0) {
      this.emitLine(this.buf);
      this.buf = "";
    }
  }

  /** Find the true end of a row starting at `from`, respecting quotes. */
  private scanQuoted(from: number): { end: number; next: number } | null {
    let inQuotes = false;
    for (let i = from; i < this.buf.length; i++) {
      const c = this.buf.charCodeAt(i);
      if (c === 34 /* " */) inQuotes = !inQuotes;
      else if (c === 10 /* \n */ && !inQuotes) return { end: i, next: i + 1 };
    }
    return null;
  }

  private emitLine(rawLine: string): void {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line.length === 0) return;

    const fields = line.includes('"') ? parseQuotedCsvLine(line) : line.split(",");

    if (!this.header) {
      // Strip UTF-8 BOM from the first header cell
      if (fields[0]?.charCodeAt(0) === 0xfeff) fields[0] = fields[0].slice(1);
      this.header = fields.map((f) => f.trim().toLowerCase());
      return;
    }
    this.onRow(fields);
  }
}

function parseQuotedCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(field);
      field = "";
    } else {
      field += ch;
    }
  }
  out.push(field);
  return out;
}
