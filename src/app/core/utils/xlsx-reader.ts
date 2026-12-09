/**
 * Minimal read-only .xlsx reader (no dependencies).
 *
 * An .xlsx file is a ZIP of XML parts. This reads the ZIP central directory,
 * inflates entries with the browser's DecompressionStream('deflate-raw'), and
 * parses shared strings, cell styles (to tell date/time cells from numbers)
 * and every worksheet in workbook order. Values are returned raw; callers
 * decide how to interpret them.
 */

export type CellFormat = 'date' | 'time' | 'datetime' | null;

export interface SheetCell {
  value: string | number | boolean | null;
  format: CellFormat;
}

export interface XlsxWorkbook {
  sheets: { name: string; rows: SheetCell[][] }[];
  /** Workbook uses the 1904 date system (old Mac Excel). */
  date1904: boolean;
}

// ------------------------------------------------------------------ zip

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
}

function readZipEntries(buf: ArrayBuffer): Map<string, ZipEntry> {
  const view = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a valid .xlsx file (zip directory not found).');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    entries.set(name, { name, method, compressedSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readZipText(buf: ArrayBuffer, entry: ZipEntry | undefined): Promise<string | null> {
  if (!entry) return null;
  const view = new DataView(buf);
  const lo = entry.localOffset;
  if (view.getUint32(lo, true) !== 0x04034b50) throw new Error('Corrupt .xlsx file.');
  const start = lo + 30 + view.getUint16(lo + 26, true) + view.getUint16(lo + 28, true);
  const data = new Uint8Array(buf, start, entry.compressedSize);
  if (entry.method === 0) return new TextDecoder().decode(data);
  if (entry.method !== 8) throw new Error('Unsupported compression in .xlsx file.');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return await new Response(stream).text();
}

// ------------------------------------------------------------------ xml helpers

function xml(text: string): Document {
  return new DOMParser().parseFromString(text, 'application/xml');
}

/** Elements by local name (ignores namespace prefixes). */
function els(root: Document | Element, local: string): Element[] {
  return Array.from(root.getElementsByTagNameNS('*', local));
}

function colIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

// Built-in number formats that are dates/times.
const BUILTIN_DATE = new Set([14, 15, 16, 17, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58]);
const BUILTIN_TIME = new Set([18, 19, 20, 21, 45, 46, 47]);
const BUILTIN_DATETIME = new Set([22]);

function classifyFormatCode(code: string): CellFormat {
  const c = code
    .replace(/"[^"]*"/g, '') // quoted literals
    .replace(/\[[^\]]*\]/g, '') // [Red], [$-409], [h]
    .replace(/\\./g, '')
    .toLowerCase();
  const hasDate = /[dy]/.test(c);
  const hasTime = /[hs]/.test(c) || /am\/pm|a\/p/.test(c);
  if (hasDate && hasTime) return 'datetime';
  if (hasDate) return 'date';
  if (hasTime) return 'time';
  return null;
}

// ------------------------------------------------------------------ public

export async function readXlsx(file: Blob): Promise<XlsxWorkbook> {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read .xlsx files.');
  const buf = await file.arrayBuffer();
  const zip = readZipEntries(buf);

  const wbText = await readZipText(buf, zip.get('xl/workbook.xml'));
  if (!wbText) throw new Error('Not a valid .xlsx file (workbook missing).');
  const wb = xml(wbText);
  const date1904 = els(wb, 'workbookPr').some((e) => ['1', 'true'].includes(e.getAttribute('date1904') ?? ''));

  // Sheet order + names from the workbook, file paths from its relationships.
  const relsText = await readZipText(buf, zip.get('xl/_rels/workbook.xml.rels'));
  const rels = new Map<string, string>();
  if (relsText) {
    for (const r of els(xml(relsText), 'Relationship')) {
      const target = r.getAttribute('Target') ?? '';
      rels.set(r.getAttribute('Id') ?? '', target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    }
  }
  const sheetRefs = els(wb, 'sheet').map((s) => ({
    name: s.getAttribute('name') ?? 'Sheet',
    path: rels.get(s.getAttribute('r:id') ?? s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '') ?? '',
  }));

  // Shared strings.
  const shared: string[] = [];
  const ssText = await readZipText(buf, zip.get('xl/sharedStrings.xml'));
  if (ssText) {
    for (const si of els(xml(ssText), 'si')) shared.push(els(si, 't').map((t) => t.textContent ?? '').join(''));
  }

  // Cell styles → date/time classification.
  const styleFormat: CellFormat[] = [];
  const stText = await readZipText(buf, zip.get('xl/styles.xml'));
  if (stText) {
    const st = xml(stText);
    const custom = new Map<number, string>();
    for (const nf of els(st, 'numFmt')) custom.set(Number(nf.getAttribute('numFmtId')), nf.getAttribute('formatCode') ?? '');
    const cellXfs = els(st, 'cellXfs')[0];
    if (cellXfs) {
      for (const xf of Array.from(cellXfs.children).filter((e) => e.localName === 'xf')) {
        const id = Number(xf.getAttribute('numFmtId') ?? 0);
        styleFormat.push(
          custom.has(id)
            ? classifyFormatCode(custom.get(id)!)
            : BUILTIN_DATE.has(id)
              ? 'date'
              : BUILTIN_TIME.has(id)
                ? 'time'
                : BUILTIN_DATETIME.has(id)
                  ? 'datetime'
                  : null,
        );
      }
    }
  }

  const sheets: XlsxWorkbook['sheets'] = [];
  for (const ref of sheetRefs) {
    const text = await readZipText(buf, zip.get(ref.path));
    if (!text) continue;
    const rows: SheetCell[][] = [];
    for (const row of els(xml(text), 'row')) {
      const rIdx = Number(row.getAttribute('r') ?? rows.length + 1) - 1;
      const cells: SheetCell[] = [];
      for (const c of Array.from(row.children).filter((e) => e.localName === 'c')) {
        const idx = c.getAttribute('r') ? colIndex(c.getAttribute('r')!) : cells.length;
        const t = c.getAttribute('t');
        const v = Array.from(c.children).find((e) => e.localName === 'v')?.textContent ?? null;
        const format = styleFormat[Number(c.getAttribute('s') ?? -1)] ?? null;
        let value: SheetCell['value'] = null;
        if (t === 's') value = v !== null ? (shared[Number(v)] ?? '') : null;
        else if (t === 'inlineStr') value = els(c, 't').map((x) => x.textContent ?? '').join('');
        else if (t === 'str' || t === 'd' || t === 'e') value = v;
        else if (t === 'b') value = v === '1';
        else value = v !== null && v !== '' ? Number(v) : null;
        cells[idx] = { value, format: typeof value === 'number' ? format : t === 'd' ? 'datetime' : null };
      }
      for (let i = 0; i < cells.length; i++) cells[i] ??= { value: null, format: null };
      rows[rIdx] = cells;
    }
    for (let i = 0; i < rows.length; i++) rows[i] ??= [];
    sheets.push({ name: ref.name, rows });
  }
  return { sheets, date1904 };
}
