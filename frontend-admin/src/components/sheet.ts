// Đọc bảng tính .xlsx (Office Open XML) hoặc .csv ngay trên trình duyệt, không dùng thư viện ngoài.
// .xlsx là tệp ZIP chứa XML: đọc thư mục trung tâm của ZIP, giải nén deflate bằng DecompressionStream.

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw" as CompressionFormat));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Tệp không phải định dạng .xlsx hợp lệ");
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const files = new Map<string, Uint8Array>();
  for (let k = 0; k < count; k++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error("Cấu trúc tệp .xlsx bị hỏng");
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) files.set(name, raw);
    else if (method === 8) files.set(name, await inflateRaw(raw));
    else throw new Error("Kiểu nén trong tệp .xlsx không được hỗ trợ");
  }
  return files;
}

const parseXml = (data: Uint8Array) => new DOMParser().parseFromString(new TextDecoder().decode(data), "application/xml");
const texts = (el: Element) => Array.from(el.getElementsByTagName("t")).map((t) => t.textContent ?? "").join("");

function columnIndex(ref: string) {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "").toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

async function readXlsx(buffer: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buffer);
  let sheetPath = "xl/worksheets/sheet1.xml";
  const workbook = files.get("xl/workbook.xml");
  const rels = files.get("xl/_rels/workbook.xml.rels");
  if (workbook && rels) {
    const first = parseXml(workbook).getElementsByTagName("sheet")[0];
    const id = first?.getAttribute("r:id");
    for (const rel of Array.from(parseXml(rels).getElementsByTagName("Relationship"))) {
      if (rel.getAttribute("Id") !== id) continue;
      const target = rel.getAttribute("Target") || "";
      sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    }
  }
  const shared: string[] = [];
  const sharedXml = files.get("xl/sharedStrings.xml");
  if (sharedXml) for (const si of Array.from(parseXml(sharedXml).getElementsByTagName("si"))) shared.push(texts(si));
  const sheet = files.get(sheetPath);
  if (!sheet) throw new Error("Không tìm thấy trang tính đầu tiên trong tệp");
  const rows: string[][] = [];
  for (const row of Array.from(parseXml(sheet).getElementsByTagName("row"))) {
    const cells: string[] = [];
    for (const c of Array.from(row.getElementsByTagName("c"))) {
      const type = c.getAttribute("t");
      const v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      const value = type === "s" ? shared[Number(v)] ?? "" : type === "inlineStr" ? texts(c) : v;
      const ref = c.getAttribute("r");
      cells[ref ? columnIndex(ref) : cells.length] = value;
    }
    rows.push(Array.from(cells, (x) => (x ?? "").trim()));
  }
  return rows.filter((r) => r.some(Boolean));
}

function readCsv(text: string): string[][] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ";" : ",";
  return lines.map((line) => {
    const out: string[] = []; let value = ""; let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && quoted && line[i + 1] === '"') { value += '"'; i++; }
      else if (ch === '"') quoted = !quoted;
      else if (ch === sep && !quoted) { out.push(value.trim()); value = ""; }
      else value += ch;
    }
    out.push(value.trim());
    return out;
  });
}

export async function readSheet(file: File): Promise<string[][]> {
  if (/\.xlsx$/i.test(file.name)) return readXlsx(await file.arrayBuffer());
  if (/\.csv$/i.test(file.name)) return readCsv(await file.text());
  throw new Error("Chỉ nhận tệp .xlsx hoặc .csv");
}

export type StudentRow = {
  studentCode: string; recipientName: string; dateOfBirth: string; email: string; cohort: string; username?: string;
};

export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();

const HEADERS: Record<string, keyof StudentRow> = {
  masinhvien: "studentCode", masv: "studentCode", studentcode: "studentCode",
  hovaten: "recipientName", hoten: "recipientName", recipientname: "recipientName",
  ngaysinh: "dateOfBirth", dateofbirth: "dateOfBirth",
  email: "email",
  nienkhoa: "cohort", cohort: "cohort",
  tendangnhap: "username", taikhoan: "username", username: "username",
};

// Ngày sinh: chấp nhận YYYY-MM-DD, DD/MM/YYYY hoặc số ngày kiểu Excel.
function isoDate(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const m = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if (/^\d+(\.\d+)?$/.test(value)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(value)) * 86400000).toISOString().slice(0, 10);
  return value;
}

export function toStudentRows(table: string[][]): StudentRow[] {
  if (table.length < 2) throw new Error("Tệp cần dòng tiêu đề và ít nhất một sinh viên");
  const keys = table[0].map((h) => HEADERS[fold(h).replace(/[^a-z0-9]/g, "")]);
  for (const need of ["studentCode", "recipientName", "dateOfBirth", "email", "cohort"] as const) {
    if (!keys.includes(need)) throw new Error(`Thiếu cột bắt buộc: ${need} (Mã sinh viên, Họ và tên, Ngày sinh, Email, Niên khóa)`);
  }
  return table.slice(1).map((cells) => {
    const row: Record<string, string> = {};
    keys.forEach((k, i) => { if (k) row[k] = (cells[i] ?? "").trim(); });
    row.dateOfBirth = isoDate(row.dateOfBirth ?? "");
    return row as StudentRow;
  });
}
