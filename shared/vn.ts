import type { FieldDataType, FieldValidationResult, TemplateField, TextTransform } from './types.ts';

/** Độ dài tối đa của nội dung bên trong một thẻ {...} hoặc [...] (đủ cho cả một câu/đoạn dài). */
export const PLACEHOLDER_MAX_LEN = 1500;

/** Dấu đánh số vị trí thẻ chèn vào văn bản xem trước: \u0001<số>\u0002 đứng ngay trước thẻ. */
export const SEQ_MARK_START = '\u0001';
export const SEQ_MARK_END = '\u0002';

/**
 * Regex nhận diện thẻ. Nhóm 1 = số thứ tự vị trí (nếu có dấu đánh số), nhóm 2 = toàn bộ thẻ {…} hoặc […].
 * Tạo mới ở mỗi lần gọi để tránh lỗi lastIndex dùng chung.
 */
export function createPlaceholderRegex(): RegExp {
  const n = PLACEHOLDER_MAX_LEN;
  return new RegExp(
    `(?:${SEQ_MARK_START}(\\d+)${SEQ_MARK_END})?(\\{[^{}\\r\\n\\t]{1,${n}}\\}|\\[[^\\[\\]\\r\\n\\t]{1,${n}}\\])`,
    'g'
  );
}

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const SCALES = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

function readThreeDigits(num: number, showZeroHundreds: boolean): string {
  const hundreds = Math.floor(num / 100);
  const tens = Math.floor((num % 100) / 10);
  const ones = num % 10;
  const parts: string[] = [];

  if (hundreds > 0 || showZeroHundreds) {
    parts.push(`${DIGITS[hundreds]} trăm`);
  }

  if (tens === 0 && ones > 0 && (hundreds > 0 || showZeroHundreds)) {
    parts.push('lẻ');
  } else if (tens === 1) {
    parts.push('mười');
  } else if (tens > 1) {
    parts.push(`${DIGITS[tens]} mươi`);
  }

  if (ones > 0) {
    if (ones === 1 && tens > 1) {
      parts.push('mốt');
    } else if (ones === 5 && tens >= 1) {
      parts.push('lăm');
    } else if (ones === 4 && tens > 1) {
      parts.push('tư');
    } else {
      parts.push(DIGITS[ones]);
    }
  }

  return parts.join(' ').trim();
}

export function numberToVietnameseWords(raw: string | number, capitalize = true): string {
  const cleaned = String(raw ?? '').replace(/[^\d-]/g, '');
  if (!cleaned || cleaned === '-') return '';
  let value = Number(cleaned);
  if (!Number.isFinite(value)) return '';
  if (value === 0) return capitalize ? 'Không đồng' : 'không đồng';

  const negative = value < 0;
  value = Math.abs(Math.trunc(value));

  const groups: number[] = [];
  let temp = value;
  while (temp > 0) {
    groups.push(temp % 1000);
    temp = Math.floor(temp / 1000);
  }

  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const grp = groups[i];
    if (grp === 0) continue;
    const showZeroHundreds = i < groups.length - 1;
    const words = readThreeDigits(grp, showZeroHundreds);
    const scale = SCALES[i] || '';
    parts.push(scale ? `${words} ${scale}` : words);
  }

  const sentence = `${negative ? 'âm ' : ''}${parts.join(' ').replace(/\s+/g, ' ').trim()} đồng`;
  if (!capitalize) return sentence;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

export function stripMoneyFormatting(raw: string): string {
  return String(raw ?? '').replace(/[^\d]/g, '');
}

export function formatMoneyDots(raw: string | number): string {
  const digits = stripMoneyFormatting(String(raw ?? ''));
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function applyTextTransform(value: string, transform?: TextTransform): string {
  if (!value) return value;
  if (transform === 'upper') return value.toLocaleUpperCase('vi-VN');
  if (transform === 'lower') return value.toLocaleLowerCase('vi-VN');
  if (transform === 'title') {
    return value
      .toLocaleLowerCase('vi-VN')
      .replace(/(^|\s)\S/g, (char) => char.toLocaleUpperCase('vi-VN'));
  }
  return value;
}

export function normalizeDateDMY(raw: string): string | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;

  // Handle ISO YYYY-MM-DD
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  let day = 0;
  let month = 0;
  let year = 0;

  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else {
    match = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(trimmed);
    if (!match) return null;
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
  }

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

export function maskDateInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export const FIELD_TYPE_LABELS: Record<FieldDataType, string> = {
  text: 'Chữ (Văn bản)',
  number: 'Số (Ràng buộc)',
  money: 'Số tiền (VNĐ)',
  money_words: 'Tiền bằng chữ',
  percent: 'Phần trăm (%)',
  date: 'Ngày tháng (dd/mm/yyyy)',
  tax_id: 'Mã số thuế',
  cccd: 'CCCD / CMND',
};

export function validateAndFormatField(
  field: TemplateField,
  rawValue: string | number | undefined | null,
  allValues?: Record<string, string>
): FieldValidationResult {
  let raw = String(rawValue ?? '').trim();

  // Auto-resolve money_words if linked to a money field and user left it empty or auto-linked
  if (field.type === 'money_words') {
    if (field.linkedMoneyFieldId && allValues) {
      const linkedRaw = allValues[field.linkedMoneyFieldId] ?? '';
      const digits = stripMoneyFormatting(linkedRaw);
      if (digits) {
        const words = numberToVietnameseWords(digits, field.textTransform !== 'lower');
        return {
          valid: true,
          formatted: applyTextTransform(words, field.textTransform),
        };
      }
    }
    if (!raw) {
      if (field.required) {
        return { valid: false, error: `${getFieldDisplayName(field)} không được để trống.`, formatted: '' };
      }
      return { valid: true, formatted: '' };
    }
    // If user typed digits into money_words directly, convert to words
    if (/^[\d.,\s]+$/.test(raw)) {
      const words = numberToVietnameseWords(stripMoneyFormatting(raw), field.textTransform !== 'lower');
      return { valid: true, formatted: applyTextTransform(words, field.textTransform) };
    }
    return { valid: true, formatted: applyTextTransform(raw, field.textTransform) };
  }

  if (!raw) {
    if (field.required) {
      return { valid: false, error: `${getFieldDisplayName(field)} là trường bắt buộc.`, formatted: '' };
    }
    return { valid: true, formatted: '' };
  }

  switch (field.type) {
    case 'text': {
      const formatted = applyTextTransform(raw, field.textTransform);
      if (field.min != null && formatted.length < field.min) {
        return {
          valid: false,
          error: `${getFieldDisplayName(field)} phải có ít nhất ${field.min} ký tự.`,
          formatted,
        };
      }
      if (field.max != null && formatted.length > field.max) {
        return {
          valid: false,
          error: `${getFieldDisplayName(field)} tối đa ${field.max} ký tự.`,
          formatted,
        };
      }
      return { valid: true, formatted };
    }

    case 'money': {
      const digits = stripMoneyFormatting(raw);
      if (!digits) {
        return { valid: false, error: `${getFieldDisplayName(field)} chỉ nhận chữ số tiền tệ.`, formatted: raw };
      }
      const num = Number(digits);
      if (!Number.isFinite(num) || num < 0) {
        return { valid: false, error: `${getFieldDisplayName(field)} không hợp lệ.`, formatted: raw };
      }
      if (field.min != null && num < field.min) {
        return {
          valid: false,
          error: `${getFieldDisplayName(field)} tối thiểu là ${formatMoneyDots(field.min)}.`,
          formatted: formatMoneyDots(digits),
        };
      }
      if (field.max != null && num > field.max) {
        return {
          valid: false,
          error: `${getFieldDisplayName(field)} tối đa là ${formatMoneyDots(field.max)}.`,
          formatted: formatMoneyDots(digits),
        };
      }
      const dotted = formatMoneyDots(digits);
      return {
        valid: true,
        formatted: field.moneySuffix ? `${dotted} đồng` : dotted,
      };
    }

    case 'number': {
      const normalized = raw.replace(/\s+/g, '').replace(',', '.');
      if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
        return { valid: false, error: `${getFieldDisplayName(field)} phải là một số hợp lệ.`, formatted: raw };
      }
      const num = Number(normalized);
      if (!Number.isFinite(num)) {
        return { valid: false, error: `${getFieldDisplayName(field)} vượt giới hạn số.`, formatted: raw };
      }
      if (field.integerOnly && !Number.isInteger(num)) {
        return { valid: false, error: `${getFieldDisplayName(field)} phải là số nguyên.`, formatted: raw };
      }
      if (field.min != null && num < field.min) {
        return {
          valid: false,
          error: `${getFieldDisplayName(field)} phải lớn hơn hoặc bằng ${field.min}.`,
          formatted: raw,
        };
      }
      if (field.max != null && num > field.max) {
        return {
          valid: false,
          error: `${getFieldDisplayName(field)} phải nhỏ hơn hoặc bằng ${field.max}.`,
          formatted: raw,
        };
      }
      return { valid: true, formatted: normalized.replace('.', ',') };
    }

    case 'percent': {
      const cleaned = raw.replace(/%/g, '').replace(/\s+/g, '').replace(',', '.');
      if (!/^\d+(\.\d+)?$/.test(cleaned)) {
        return { valid: false, error: `${getFieldDisplayName(field)} phải là tỷ lệ phần trăm hợp lệ.`, formatted: raw };
      }
      let num = Number(cleaned);
      // Handle Excel percentage fraction (e.g. 0.5 -> 50) only if explicitly flagged? Keep raw numeric 0-100 check
      if (num < 0 || num > 100) {
        return { valid: false, error: `${getFieldDisplayName(field)} phải nằm trong khoảng 0 đến 100%.`, formatted: raw };
      }
      if (field.min != null && num < field.min) {
        return { valid: false, error: `${getFieldDisplayName(field)} tối thiểu ${field.min}%.`, formatted: raw };
      }
      if (field.max != null && num > field.max) {
        return { valid: false, error: `${getFieldDisplayName(field)} tối đa ${field.max}%.`, formatted: raw };
      }
      const formattedNum = String(num).replace('.', ',');
      return { valid: true, formatted: `${formattedNum}%` };
    }

    case 'date': {
      const normalized = normalizeDateDMY(raw);
      if (!normalized) {
        return {
          valid: false,
          error: `${getFieldDisplayName(field)} phải theo định dạng dd/mm/yyyy hợp lệ.`,
          formatted: raw,
        };
      }
      return { valid: true, formatted: normalized };
    }

    case 'cccd': {
      const digits = raw.replace(/\s+/g, '');
      if (!/^\d{9}$|^\d{12}$/.test(digits)) {
        return {
          valid: false,
          error: `${getFieldDisplayName(field)} phải gồm đúng 9 hoặc 12 chữ số.`,
          formatted: digits,
        };
      }
      return { valid: true, formatted: digits };
    }

    case 'tax_id': {
      const cleaned = raw.replace(/\s+/g, '');
      if (!/^\d{10}(-\d{3})?$/.test(cleaned)) {
        return {
          valid: false,
          error: `${getFieldDisplayName(field)} phải gồm 10 số hoặc dạng 10 số-3 số (VD: 0101234567).`,
          formatted: cleaned,
        };
      }
      return { valid: true, formatted: cleaned };
    }
  }
}

export function getFieldDisplayName(field: TemplateField): string {
  const label = (field.label || '').trim();
  if (!label || label === '-') return field.token;
  return label;
}

/** Id của thuộc tính gốc mà thuộc tính này dùng chung dữ liệu (trả về chính id nếu nó là thuộc tính gốc). */
export function getRootFieldId(fields: TemplateField[], fieldId: string): string {
  const byId = new Map(fields.map((f) => [f.id, f] as const));
  let current = byId.get(fieldId);
  let guard = 0;
  while (current?.sameAsId && byId.has(current.sameAsId) && guard < 10) {
    current = byId.get(current.sameAsId);
    guard += 1;
  }
  return current?.id ?? fieldId;
}

/** Các thuộc tính cần người dùng nhập (bỏ những vị trí dùng chung dữ liệu với một thuộc tính khác). */
export function getInputFields(fields: TemplateField[]): TemplateField[] {
  return fields.filter((f) => !f.sameAsId);
}

/** Chia các thuộc tính cần nhập thành khối (theo "Ngắt khoảng"); bỏ khối không còn ô nhập nào. */
export function groupInputSections(fields: TemplateField[]): Array<{ title: string; fields: TemplateField[] }> {
  const sections: Array<{ title: string; fields: TemplateField[] }> = [];
  let current: { title: string; fields: TemplateField[] } | null = null;
  fields.forEach((f, idx) => {
    if (idx === 0 || f.sectionBreak) {
      current = { title: (f.sectionTitle || '').trim(), fields: [] };
      sections.push(current);
    }
    if (!f.sameAsId && current) current.fields.push(f);
  });
  const nonEmpty = sections.filter((sec) => sec.fields.length > 0);
  nonEmpty.forEach((sec, i) => {
    if (!sec.title) sec.title = `Phần ${i + 1}`;
  });
  return nonEmpty;
}

/**
 * Đặt tên gọi ánh xạ cho một vị trí thẻ. Gõ/chọn đúng tên của một thuộc tính đã có ⇒ vị trí này dùng chung
 * dữ liệu với thuộc tính đó (người dùng chỉ nhập một lần). Tên khác ⇒ thuộc tính riêng.
 * Các vị trí đang dùng chung với thuộc tính này đi theo nó (đổi tên, hoặc chuyển sang thuộc tính khác).
 */
export function applyLabelChange(fields: TemplateField[], id: string, typed: string): TemplateField[] {
  const self = fields.find((f) => f.id === id);
  if (!self) return fields;
  const norm = typed.trim().toLowerCase();
  const match = norm
    ? fields.find((f) => f.id !== id && !f.sameAsId && f.label.trim() !== '-' && f.label.trim().toLowerCase() === norm)
    : undefined;
  const ownLabel = typed === '' ? '-' : typed;

  return fields.map((f) => {
    if (f.id === id) {
      return match ? { ...f, sameAsId: match.id, label: match.label } : { ...f, sameAsId: null, label: ownLabel };
    }
    if (f.sameAsId === id) {
      return match ? { ...f, sameAsId: match.id, label: match.label } : { ...f, label: ownLabel };
    }
    return f;
  });
}

export function resolveRowValues(
  fields: TemplateField[],
  rawRow: Record<string, string>
): { resolved: Record<string, string>; errors: Record<string, string> } {
  const resolved: Record<string, string> = {};
  const errors: Record<string, string> = {};

  // Vị trí dùng chung dữ liệu: lấy giá trị nhập của thuộc tính gốc (để tính tiền bằng chữ, v.v. vẫn đúng).
  const rawWithLinks: Record<string, string> = { ...rawRow };
  for (const field of fields) {
    if (field.sameAsId) {
      rawWithLinks[field.id] = rawRow[getRootFieldId(fields, field.id)] ?? '';
    }
  }
  const roots = fields.filter((f) => !f.sameAsId);

  // First pass: non-money_words fields
  for (const field of roots) {
    if (field.type === 'money_words') continue;
    const res = validateAndFormatField(field, rawWithLinks[field.id], rawWithLinks);
    resolved[field.id] = res.formatted;
    if (!res.valid && res.error) errors[field.id] = res.error;
  }

  // Second pass: money_words fields (can read resolved/raw linked money field)
  for (const field of roots) {
    if (field.type !== 'money_words') continue;
    const res = validateAndFormatField(field, rawWithLinks[field.id], rawWithLinks);
    resolved[field.id] = res.formatted;
    if (!res.valid && res.error) errors[field.id] = res.error;
  }

  // Third pass: các vị trí dùng chung lấy kết quả của thuộc tính gốc (có thể đổi kiểu chữ riêng cho từng vị trí).
  for (const field of fields) {
    if (!field.sameAsId) continue;
    const base = resolved[getRootFieldId(fields, field.id)] ?? '';
    resolved[field.id] = applyTextTransform(base, field.textTransform);
  }

  return { resolved, errors };
}
