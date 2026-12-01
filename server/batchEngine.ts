import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import type { TemplateField } from '../shared/types.ts';
import { FIELD_TYPE_LABELS, getFieldDisplayName, getRootFieldId, groupInputSections } from '../shared/vn.ts';

export async function buildExcelSample(templateName: string, allFields: TemplateField[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Biểu Mẫu Pháp Lý';
  workbook.created = new Date();

  const dataSheet = workbook.addWorksheet('Du lieu');
  // Mỗi cột = một ô nhập của người dùng (các vị trí dùng chung dữ liệu chỉ có một cột).
  const sections = groupInputSections(allFields);
  const fields = sections.flatMap((sec) => sec.fields);
  const sectionStartIds = new Set(sections.map((sec) => sec.fields[0]?.id));
  const hasMultipleSections = sections.length > 1;
  const sharedCount = new Map<string, number>();
  for (const f of allFields) {
    if (f.sameAsId) {
      const root = getRootFieldId(allFields, f.id);
      sharedCount.set(root, (sharedCount.get(root) ?? 0) + 1);
    }
  }

  const sectionColors = ['FFF3E6DE', 'FFE9F0EC', 'FFECEBF5', 'FFF5EFE2'];
  let headerRowIdx = 1;

  if (hasMultipleSections) {
    headerRowIdx = 2;
    const secRow = dataSheet.getRow(1);
    secRow.height = 24;
    let colCursor = 1;

    sections.forEach((sec, sIdx) => {
      const startCol = colCursor;
      const endCol = colCursor + sec.fields.length - 1;
      const cell = secRow.getCell(startCol);
      cell.value = sec.title;
      cell.font = { bold: true, size: 11, color: { argb: 'FF231F1D' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: sectionColors[sIdx % sectionColors.length] },
      };

      if (endCol > startCol) {
        dataSheet.mergeCells(1, startCol, 1, endCol);
      }
      for (let c = startCol; c <= endCol; c++) {
        secRow.getCell(c).border = {
          top: { style: 'thin', color: { argb: 'FFD5CFC4' } },
          bottom: { style: 'thin', color: { argb: 'FFD5CFC4' } },
          left: c === startCol ? { style: 'medium', color: { argb: 'FFC45A38' } } : { style: 'thin', color: { argb: 'FFD5CFC4' } },
          right: { style: 'thin', color: { argb: 'FFD5CFC4' } },
        };
      }
      colCursor = endCol + 1;
    });
  }

  const headerRow = dataSheet.getRow(headerRowIdx);
  headerRow.height = 28;

  fields.forEach((field, idx) => {
    const colNum = idx + 1;
    const col = dataSheet.getColumn(colNum);
    const label = getFieldDisplayName(field);
    col.width = Math.max(20, Math.min(36, label.length + 8));

    const cell = headerRow.getCell(colNum);
    cell.value = label;
    cell.font = { bold: true, size: 11, color: { argb: 'FF231F1D' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F5EE' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFD5CFC4' } },
      bottom: { style: 'medium', color: { argb: 'FFC45A38' } },
      left: sectionStartIds.has(field.id) && hasMultipleSections ? { style: 'medium', color: { argb: 'FFC45A38' } } : { style: 'thin', color: { argb: 'FFD5CFC4' } },
      right: { style: 'thin', color: { argb: 'FFD5CFC4' } },
    };

    // Format and validation for data rows (rows headerRowIdx+1 .. headerRowIdx+100)
    for (let r = headerRowIdx + 1; r <= headerRowIdx + 100; r++) {
      const dCell = dataSheet.getRow(r).getCell(colNum);
      if (field.type === 'money') {
        dCell.numFmt = '#,##0';
      } else if (field.type === 'percent') {
        dCell.numFmt = '0.##"%"';
      } else if (field.type === 'date') {
        dCell.numFmt = 'dd/mm/yyyy';
      } else if (field.type === 'cccd' || field.type === 'tax_id') {
        dCell.numFmt = '@';
      }
    }
  });

  dataSheet.views = [{ state: 'frozen', ySplit: headerRowIdx }];

  // Guide Sheet
  const guideSheet = workbook.addWorksheet('Huong dan');
  guideSheet.addRow([`Hướng dẫn nhập liệu cho biểu mẫu: ${templateName}`]).font = { bold: true, size: 13 };
  guideSheet.addRow([]);
  const gHeader = guideSheet.addRow(['Thuộc khối', 'Tên cột (Ánh xạ)', 'Thẻ gốc trong Word', 'Kiểu dữ liệu', 'Bắt buộc', 'Ghi chú / Ví dụ']);
  gHeader.font = { bold: true };

  sections.forEach((sec) => {
    sec.fields.forEach((f) => {
      const rules: string[] = [];
      if (f.type === 'money') rules.push('Chỉ nhập chữ số (VD: 25000000000)');
      if (f.type === 'money_words') rules.push('Có thể để trống nếu đã liên kết tự động đọc từ cột tiền');
      if (f.type === 'percent') rules.push('Từ 0 đến 100');
      if (f.type === 'date') rules.push('Định dạng dd/mm/yyyy (VD: 28/11/2026)');
      if (f.type === 'cccd') rules.push('9 hoặc 12 chữ số (giữ số 0 ở đầu)');
      if (f.type === 'tax_id') rules.push('10 số hoặc 10 số-3 số');
      if (f.min != null) rules.push(`Tối thiểu: ${f.min}`);
      if (f.max != null) rules.push(`Tối đa: ${f.max}`);
      if (f.integerOnly) rules.push('Số nguyên');
      if (f.example) rules.push(`VD: ${f.example}`);
      const shared = sharedCount.get(f.id) ?? 0;
      if (shared > 0) rules.push(`Điền vào cả ${shared + 1} vị trí trong văn bản`);

      guideSheet.addRow([
        sec.title,
        getFieldDisplayName(f),
        f.token,
        FIELD_TYPE_LABELS[f.type],
        f.required ? 'Bắt buộc' : 'Tùy chọn',
        rules.join(' · ') || '—',
      ]);
    });
  });

  guideSheet.columns.forEach((c) => {
    c.width = 24;
  });

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}

export function buildCsvSample(allFields: TemplateField[]): Buffer {
  const fields = groupInputSections(allFields).flatMap((sec) => sec.fields);
  const headers = fields.map((f) => getFieldDisplayName(f));
  const exampleRow = fields.map((f) => {
    if (f.example) return f.example;
    if (f.type === 'money') return '25000000000';
    if (f.type === 'percent') return '50';
    if (f.type === 'date') return '28/11/2026';
    if (f.type === 'cccd') return '079095001234';
    if (f.type === 'tax_id') return '0312345678';
    return '';
  });

  const csv = Papa.unparse({
    fields: headers,
    data: [exampleRow],
  });

  // Prepend UTF-8 BOM for clean Vietnamese display in Excel
  return Buffer.from('\uFEFF' + csv, 'utf8');
}

function formatExcelCellValue(val: ExcelJS.CellValue, numFmt?: string): string {
  if (val == null) return '';
  if (val instanceof Date) {
    const d = String(val.getUTCDate()).padStart(2, '0');
    const m = String(val.getUTCMonth() + 1).padStart(2, '0');
    const y = val.getUTCFullYear();
    return `${d}/${m}/${y}`;
  }
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined) {
      return formatExcelCellValue(val.result as ExcelJS.CellValue, numFmt);
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('');
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
    return String(val);
  }
  if (typeof val === 'number') {
    // Convert Excel native percent fraction (e.g. 0.5 formatted as 0%) back to 50
    if (numFmt && numFmt.includes('%') && !numFmt.includes('"%"') && val >= 0 && val <= 1) {
      return String(Math.round(val * 10000) / 100);
    }
    return String(val);
  }
  return String(val).trim();
}

export interface ParsedBatchResult {
  headers: string[];
  sections: string[];
  rows: Record<string, string>[];
}

export async function parseUploadedBatchFile(
  buffer: Buffer,
  filename: string
): Promise<ParsedBatchResult> {
  const lower = filename.toLowerCase();

  if (lower.endsWith('.csv')) {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' });
    const allRows = parsed.data;
    if (!allRows.length) {
      throw new Error('Tệp CSV rỗng.');
    }
    const headers = allRows[0].map((h, i) => String(h ?? '').trim() || `Cột ${i + 1}`);
    const dataRows = allRows.slice(1).map((r) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        obj[`col_${i}`] = String(r[i] ?? '').trim();
      });
      return obj;
    });
    return {
      headers,
      sections: headers.map(() => ''),
      rows: dataRows.slice(0, 100),
    };
  }

  if (lower.endsWith('.xlsx')) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = workbook.getWorksheet('Du lieu') || workbook.worksheets[0];
    if (!sheet || sheet.rowCount < 1) {
      throw new Error('Tệp Excel không có dữ liệu.');
    }

    // Detect if Row 1 has merged cells (section header row)
    const row1 = sheet.getRow(1);
    const hasMergedRow1 = sheet.model.merges && sheet.model.merges.some((m) => m.startsWith('A1:') || /:[A-Z]+1$/.test(m));
    const headerRowIndex = hasMergedRow1 && sheet.rowCount >= 2 ? 2 : 1;
    const headerRow = sheet.getRow(headerRowIndex);

    const colCount = Math.max(headerRow.cellCount, row1.cellCount);
    const headers: string[] = [];
    const sections: string[] = [];

    for (let c = 1; c <= colCount; c++) {
      const hVal = formatExcelCellValue(headerRow.getCell(c).value);
      if (!hVal && c > headerRow.cellCount) continue;
      headers.push(hVal || `Cột ${c}`);
      sections.push(hasMergedRow1 ? formatExcelCellValue(row1.getCell(c).value) : '');
    }

    const rows: Record<string, string>[] = [];
    for (let r = headerRowIndex + 1; r <= sheet.rowCount && rows.length < 100; r++) {
      const excelRow = sheet.getRow(r);
      const obj: Record<string, string> = {};
      let nonEmpty = false;
      for (let c = 1; c <= headers.length; c++) {
        const cell = excelRow.getCell(c);
        const val = formatExcelCellValue(cell.value, cell.numFmt);
        if (val) nonEmpty = true;
        obj[`col_${c - 1}`] = val;
      }
      if (nonEmpty) rows.push(obj);
    }

    return { headers, sections, rows };
  }

  throw new Error('Chỉ hỗ trợ định dạng .xlsx hoặc .csv.');
}
