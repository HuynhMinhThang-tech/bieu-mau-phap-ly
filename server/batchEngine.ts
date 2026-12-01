import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import type { TemplateField } from '../shared/types.ts';
import { FIELD_TYPE_LABELS, getFieldDisplayName, getRootFieldId, groupInputSections } from '../shared/vn.ts';

/** Ô đầu mỗi khối khi tệp Excel xếp các khối từ trên xuống dưới (dùng để nhận biết khi đọc lại). */
export const STT_HEADER = 'STT hồ sơ';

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
  const thin = { style: 'thin' as const, color: { argb: 'FFD5CFC4' } };
  const accent = { style: 'medium' as const, color: { argb: 'FFC45A38' } };

  const applyDataFormat = (dCell: ExcelJS.Cell, field: TemplateField) => {
    if (field.type === 'money') dCell.numFmt = '#,##0';
    else if (field.type === 'percent') dCell.numFmt = '0.##"%"';
    else if (field.type === 'date') dCell.numFmt = 'dd/mm/yyyy';
    else if (field.type === 'cccd' || field.type === 'tax_id') dCell.numFmt = '@';
  };

  const styleHeaderCell = (cell: ExcelJS.Cell, text: string, leftAccent: boolean) => {
    cell.value = text;
    cell.font = { bold: true, size: 11, color: { argb: 'FF231F1D' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F5EE' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = { top: thin, bottom: accent, left: leftAccent ? accent : thin, right: thin };
  };

  if (!hasMultipleSections) {
    // Một khối duy nhất: một dòng tiêu đề, mỗi hồ sơ một dòng.
    const headerRow = dataSheet.getRow(1);
    headerRow.height = 28;
    fields.forEach((field, idx) => {
      const colNum = idx + 1;
      const label = getFieldDisplayName(field);
      dataSheet.getColumn(colNum).width = Math.max(20, Math.min(36, label.length + 8));
      styleHeaderCell(headerRow.getCell(colNum), label, false);
      for (let r = 2; r <= 101; r++) applyDataFormat(dataSheet.getRow(r).getCell(colNum), field);
    });
    dataSheet.views = [{ state: 'frozen', ySplit: 1 }];
  } else {
    // Nhiều khối ("Ngắt khoảng"): mỗi khối nằm ở một vùng riêng, xếp từ TRÊN xuống DƯỚI.
    // Cột A là "STT hồ sơ": hồ sơ số n = dòng số n của mọi khối. Ô "STT hồ sơ" là dấu nhận biết đầu mỗi khối khi đọc lại tệp.
    const ROWS_PER_BLOCK = 10;
    dataSheet.getColumn(1).width = 12;
    let row = 1;
    sections.forEach((sec, sIdx) => {
      const lastCol = sec.fields.length + 1;

      // Dòng tên khối (gộp ô từ cột A tới cột cuối của khối)
      const titleRow = dataSheet.getRow(row);
      titleRow.height = 24;
      const tCell = titleRow.getCell(1);
      tCell.value = sec.title;
      tCell.font = { bold: true, size: 11, color: { argb: 'FF231F1D' } };
      tCell.alignment = { vertical: 'middle', horizontal: 'left' };
      tCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: sectionColors[sIdx % sectionColors.length] } };
      if (lastCol > 1) dataSheet.mergeCells(row, 1, row, lastCol);
      for (let c = 1; c <= lastCol; c++) {
        titleRow.getCell(c).border = { top: thin, bottom: thin, left: c === 1 ? accent : thin, right: thin };
      }

      // Dòng tiêu đề cột
      const headerRow = dataSheet.getRow(row + 1);
      headerRow.height = 28;
      styleHeaderCell(headerRow.getCell(1), STT_HEADER, true);
      sec.fields.forEach((field, i) => {
        const colNum = i + 2;
        const label = getFieldDisplayName(field);
        const col = dataSheet.getColumn(colNum);
        col.width = Math.max(col.width ?? 0, Math.max(20, Math.min(36, label.length + 8)));
        styleHeaderCell(headerRow.getCell(colNum), label, false);
      });

      // Các dòng nhập liệu: cột A đánh số hồ sơ
      for (let k = 1; k <= ROWS_PER_BLOCK; k++) {
        const dataRow = dataSheet.getRow(row + 1 + k);
        const nCell = dataRow.getCell(1);
        nCell.value = k;
        nCell.font = { color: { argb: 'FF8D837A' } };
        nCell.alignment = { horizontal: 'center' };
        nCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAF8F3' } };
        sec.fields.forEach((field, i) => applyDataFormat(dataRow.getCell(i + 2), field));
      }

      row += ROWS_PER_BLOCK + 3; // chừa 1 dòng trống giữa hai khối
    });
    dataSheet.views = [{ state: 'frozen', xSplit: 1 }];
  }

  // Guide Sheet
  const guideSheet = workbook.addWorksheet('Huong dan');
  guideSheet.addRow([`Hướng dẫn nhập liệu cho biểu mẫu: ${templateName}`]).font = { bold: true, size: 13 };
  guideSheet.addRow([]);
  if (hasMultipleSections) {
    guideSheet.addRow([
      `Cách nhập: tệp chia thành ${sections.length} khối xếp từ trên xuống dưới. Hồ sơ số n được ghép từ dòng số n (cột "${STT_HEADER}") của tất cả các khối. ` +
        'Chỉ cần làm 1 hồ sơ thì điền dòng 1 của mỗi khối. Không xóa hoặc đổi tên ô "' + STT_HEADER + '" ở đầu mỗi khối.',
    ]);
    guideSheet.addRow([]);
  }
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

    // Tệp xếp các khối từ trên xuống dưới: nhận biết bằng ô "STT hồ sơ" ở cột A đầu mỗi khối.
    const normalizeCell = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim();
    const stackedHeaderRows: number[] = [];
    for (let r = 1; r <= sheet.rowCount; r++) {
      if (normalizeCell(formatExcelCellValue(sheet.getRow(r).getCell(1).value)) === normalizeCell(STT_HEADER)) {
        stackedHeaderRows.push(r);
      }
    }
    if (stackedHeaderRows.length > 0) {
      const headers: string[] = [];
      const sections: string[] = [];
      const blocks: Array<{ firstCol: number; headerRow: number; lastRow: number; colCount: number }> = [];

      stackedHeaderRows.forEach((hr, i) => {
        const headerRow = sheet.getRow(hr);
        const title = hr > 1 ? formatExcelCellValue(sheet.getRow(hr - 1).getCell(1).value) : '';
        // Số cột của khối: tới ô tiêu đề có chữ cuối cùng.
        let colCount = 0;
        for (let c = 2; c <= headerRow.cellCount; c++) {
          if (formatExcelCellValue(headerRow.getCell(c).value)) colCount = c - 1;
        }
        const nextTitleRow = i + 1 < stackedHeaderRows.length ? stackedHeaderRows[i + 1] - 1 : sheet.rowCount + 1;
        blocks.push({ firstCol: headers.length, headerRow: hr, lastRow: nextTitleRow - 1, colCount });
        for (let c = 1; c <= colCount; c++) {
          headers.push(formatExcelCellValue(headerRow.getCell(c + 1).value) || `Cột ${headers.length + 1}`);
          sections.push(title);
        }
      });

      // Hồ sơ thứ k = dòng thứ k của mỗi khối (giữ nguyên vị trí, kể cả dòng trống).
      const maxLen = Math.max(0, ...blocks.map((b) => b.lastRow - b.headerRow));
      const rows: Record<string, string>[] = [];
      for (let k = 1; k <= maxLen && rows.length < 100; k++) {
        const obj: Record<string, string> = {};
        let nonEmpty = false;
        for (const b of blocks) {
          const excelRow = b.headerRow + k <= b.lastRow ? sheet.getRow(b.headerRow + k) : null;
          for (let c = 1; c <= b.colCount; c++) {
            const cell = excelRow?.getCell(c + 1);
            const val = cell ? formatExcelCellValue(cell.value, cell.numFmt) : '';
            if (val) nonEmpty = true;
            obj[`col_${b.firstCol + c - 1}`] = val;
          }
        }
        if (nonEmpty) rows.push(obj);
      }
      return { headers, sections, rows };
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
