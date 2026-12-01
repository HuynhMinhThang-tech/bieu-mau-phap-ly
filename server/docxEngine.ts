import { DOMParser, XMLSerializer, type Document as XmlDocument, type Element as XmlElement, type Node as XmlNode } from '@xmldom/xmldom';
import JSZip from 'jszip';
import type { PreviewBlock, TemplateField } from '../shared/types.ts';
import { SEQ_MARK_END, SEQ_MARK_START, createPlaceholderRegex, resolveRowValues } from '../shared/vn.ts';

// Thẻ {placeholder} hoặc [placeholder]: nội dung bên trong không chứa ngoặc, xuống dòng, tab (độ dài tối đa xem PLACEHOLDER_MAX_LEN).
/** Quét văn bản một đoạn, trả về từng thẻ (kèm vị trí) theo đúng thứ tự xuất hiện. */
function findPlaceholders(text: string): Array<{ token: string; inner: string; start: number; end: number }> {
  const re = createPlaceholderRegex();
  const out: Array<{ token: string; inner: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const token = m[2];
    const inner = token.slice(1, -1).trim();
    if (!inner) continue;
    out.push({ token, inner, start: m.index + (m[0].length - token.length), end: m.index + m[0].length });
  }
  return out;
}

function getXmlPartPaths(zip: JSZip): string[] {
  const paths: string[] = [];
  zip.forEach((relativePath) => {
    if (
      relativePath === 'word/document.xml' ||
      /^word\/header\d*\.xml$/i.test(relativePath) ||
      /^word\/footer\d*\.xml$/i.test(relativePath)
    ) {
      paths.push(relativePath);
    }
  });
  // Ensure document.xml comes first, then headers, then footers
  paths.sort((a, b) => {
    if (a === 'word/document.xml') return -1;
    if (b === 'word/document.xml') return 1;
    return a.localeCompare(b);
  });
  return paths;
}

interface TextSegment {
  node: XmlElement;
  text: string;
  start: number;
  end: number;
}

function collectParagraphSegments(pNode: XmlElement): { fullText: string; segments: TextSegment[] } {
  const segments: TextSegment[] = [];
  let fullText = '';

  function walk(node: XmlNode): void {
    if (node.nodeType !== 1) return;
    const el = node as XmlElement;
    const tag = el.tagName || '';

    // Skip deleted text in Word track changes
    if (tag === 'w:del' || tag === 'w:delText') return;

    if (tag === 'w:t') {
      const t = el.textContent ?? '';
      const start = fullText.length;
      fullText += t;
      const end = fullText.length;
      segments.push({ node: el, text: t, start, end });
      return;
    }

    if (tag === 'w:tab') {
      fullText += '\t';
      return;
    }

    if (tag === 'w:br' || tag === 'w:cr') {
      fullText += '\n';
      return;
    }

    const children = el.childNodes;
    for (let i = 0; i < children.length; i++) {
      walk(children[i]);
    }
  }

  walk(pNode);
  return { fullText, segments };
}

function getParagraphHeadingFlag(pNode: XmlElement): boolean {
  const pPr = pNode.getElementsByTagName('w:pPr')[0];
  if (!pPr) return false;
  const pStyle = pPr.getElementsByTagName('w:pStyle')[0];
  const val = pStyle?.getAttribute('w:val') || '';
  if (/heading|title|tieu|chuong/i.test(val)) return true;
  const jc = pPr.getElementsByTagName('w:jc')[0];
  if (jc?.getAttribute('w:val') === 'center') return true;
  return false;
}

function pushPageBreak(blocks: PreviewBlock[]): void {
  if (blocks.length > 0 && blocks[blocks.length - 1].type !== 'pagebreak') {
    blocks.push({ type: 'pagebreak' });
  }
}

function hasPageBreakAfter(p: XmlElement): boolean {
  const brs = p.getElementsByTagName('w:br');
  for (let i = 0; i < brs.length; i++) {
    if (brs[i].getAttribute('w:type') === 'page') return true;
  }
  const pPr = p.getElementsByTagName('w:pPr')[0];
  return !!pPr && pPr.getElementsByTagName('w:sectPr').length > 0;
}

/**
 * Văn bản của một đoạn dùng cho xem trước: trước mỗi thẻ có chèn dấu đánh số vị trí (seq),
 * để giao diện biết chính xác thẻ nào là thuộc tính nào (kể cả khi nhiều thẻ giống hệt nhau).
 */
function markedParagraphText(p: XmlElement, seqsByParagraph: Map<XmlElement, number[]>): string {
  const { fullText } = collectParagraphSegments(p);
  const seqs = seqsByParagraph.get(p);
  if (!seqs || seqs.length === 0) return fullText;
  const found = findPlaceholders(fullText);
  let out = '';
  let cursor = 0;
  found.forEach((ph, i) => {
    out += fullText.slice(cursor, ph.start);
    if (seqs[i] !== undefined) out += `${SEQ_MARK_START}${seqs[i]}${SEQ_MARK_END}`;
    out += fullText.slice(ph.start, ph.end);
    cursor = ph.end;
  });
  return out + fullText.slice(cursor);
}

function extractPreviewBlocksFromDoc(doc: XmlDocument, seqsByParagraph: Map<XmlElement, number[]>): PreviewBlock[] {
  const blocks: PreviewBlock[] = [];
  const body = doc.getElementsByTagName('w:body')[0];
  if (!body) return blocks;

  const children = body.childNodes;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.nodeType !== 1) continue;
    const el = child as XmlElement;

    if (el.tagName === 'w:p') {
      if (el.getElementsByTagName('w:pageBreakBefore').length > 0) pushPageBreak(blocks);
      const fullText = markedParagraphText(el, seqsByParagraph);
      const cleaned = fullText.replace(/\t+/g, '  ').trim();
      if (cleaned) {
        blocks.push({
          type: 'paragraph',
          text: cleaned,
          isHeading: getParagraphHeadingFlag(el),
        });
      }
      if (hasPageBreakAfter(el)) pushPageBreak(blocks);
    } else if (el.tagName === 'w:tbl') {
      const rows: string[][] = [];
      const trNodes = el.childNodes;
      for (let r = 0; r < trNodes.length; r++) {
        const tr = trNodes[r];
        if (tr.nodeType !== 1 || (tr as XmlElement).tagName !== 'w:tr') continue;
        const rowCells: string[] = [];
        const tcNodes = (tr as XmlElement).childNodes;
        for (let c = 0; c < tcNodes.length; c++) {
          const tc = tcNodes[c];
          if (tc.nodeType !== 1 || (tc as XmlElement).tagName !== 'w:tc') continue;
          const cellParagraphs = (tc as XmlElement).getElementsByTagName('w:p');
          const cellLines: string[] = [];
          for (let p = 0; p < cellParagraphs.length; p++) {
            const fullText = markedParagraphText(cellParagraphs[p], seqsByParagraph);
            const t = fullText.replace(/\t+/g, ' ').trim();
            if (t) cellLines.push(t);
          }
          rowCells.push(cellLines.join('\n'));
        }
        if (rowCells.some((cell) => cell.length > 0)) {
          rows.push(rowCells);
        }
      }
      if (rows.length > 0) {
        blocks.push({ type: 'table', rows });
      }
    }
  }

  return blocks;
}

function slugifyPlaceholder(inner: string, index: number): string {
  const folded = inner
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/g, '');
  return folded ? `${folded}_${index}` : `field_${index}`;
}

/** Đoạn chữ đứng trước thẻ (trong cùng dòng) để admin biết thẻ nằm ở đâu; nếu trống thì lấy đoạn chữ sau thẻ. */
function buildContext(fullText: string, start: number, end: number): string {
  const squash = (t: string) =>
    t
      .replace(/\{[^{}\r\n\t]*\}|\[[^\[\]\r\n\t]*\]/g, '…')
      .replace(/\s+/g, ' ')
      .trim();
  const lineStart = Math.max(fullText.lastIndexOf('\t', start - 1), fullText.lastIndexOf('\n', start - 1)) + 1;
  let before = squash(fullText.slice(lineStart, start));
  if (before.length > 42) before = `…${before.slice(before.length - 42)}`;
  if (before && before !== '…') return before;
  const nextBreak = fullText.slice(end).search(/[\t\n]/);
  let after = squash(fullText.slice(end, nextBreak >= 0 ? end + nextBreak : undefined));
  if (after.length > 42) after = `${after.slice(0, 42)}…`;
  return after && after !== '…' ? `trước: ${after}` : 'dòng chỉ có thẻ này';
}

export interface ScanDocxResult {
  fields: TemplateField[];
  previewBlocks: PreviewBlock[];
}

export async function scanDocxPlaceholders(buffer: Buffer): Promise<ScanDocxResult> {
  const zip = await JSZip.loadAsync(buffer);
  const xmlPaths = getXmlPartPaths(zip);
  if (!xmlPaths.includes('word/document.xml')) {
    throw new Error('Tệp .docx không hợp lệ (không tìm thấy nội dung word/document.xml).');
  }

  const parser = new DOMParser();
  const occurrences: Array<{ token: string; inner: string; context: string }> = [];
  let previewBlocks: PreviewBlock[] = [];

  for (const xmlPath of xmlPaths) {
    const fileEntry = zip.file(xmlPath);
    if (!fileEntry) continue;
    const xmlStr = await fileEntry.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');

    // Mỗi thẻ (mỗi cặp {} hoặc []) là MỘT thuộc tính riêng, đánh số theo thứ tự xuất hiện trong tệp.
    const seqsByParagraph = new Map<XmlElement, number[]>();
    const paragraphs = doc.getElementsByTagName('w:p');
    for (let i = 0; i < paragraphs.length; i++) {
      const { fullText } = collectParagraphSegments(paragraphs[i]);
      const found = findPlaceholders(fullText);
      if (found.length === 0) continue;
      const seqs: number[] = [];
      for (const ph of found) {
        seqs.push(occurrences.length);
        occurrences.push({ token: ph.token, inner: ph.inner, context: buildContext(fullText, ph.start, ph.end) });
      }
      seqsByParagraph.set(paragraphs[i], seqs);
    }

    if (xmlPath === 'word/document.xml') {
      previewBlocks = extractPreviewBlocksFromDoc(doc, seqsByParagraph);
    }
  }

  const fields: TemplateField[] = occurrences.map((occ, i) => {
    const idx = i + 1;
    return {
      id: `f_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      token: occ.token,
      key: slugifyPlaceholder(occ.inner, idx),
      label: '-',
      type: 'text',
      required: true,
      min: null,
      max: null,
      integerOnly: false,
      textTransform: 'none',
      moneySuffix: false,
      linkedMoneyFieldId: null,
      example: '',
      sectionBreak: idx === 1,
      sectionTitle: idx === 1 ? 'Thông tin chung' : '',
      occurrences: 1,
      seq: i,
      context: occ.context,
      sameAsId: null,
    };
  });

  return { fields, previewBlocks };
}

export async function fillDocxTemplate(
  buffer: Buffer,
  fields: TemplateField[],
  rawValues: Record<string, string>
): Promise<Buffer> {
  const { resolved } = resolveRowValues(fields, rawValues);

  // Biểu mẫu mới: thay theo VỊ TRÍ của từng thẻ (seq). Biểu mẫu cũ (chưa có seq): thay theo nội dung thẻ như trước.
  const positional = fields.some((f) => typeof f.seq === 'number');
  const replacementBySeq = new Map<number, string>();
  const replacementByToken = new Map<string, string>();
  for (const field of fields) {
    const value = resolved[field.id] ?? '';
    if (typeof field.seq === 'number') replacementBySeq.set(field.seq, value);
    else replacementByToken.set(field.token, value);
  }

  const zip = await JSZip.loadAsync(buffer);
  const xmlPaths = getXmlPartPaths(zip);
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  let seqCounter = 0; // phải đếm giống hệt lúc quét

  for (const xmlPath of xmlPaths) {
    const fileEntry = zip.file(xmlPath);
    if (!fileEntry) continue;
    const xmlStr = await fileEntry.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    let changed = false;

    const paragraphs = doc.getElementsByTagName('w:p');

    // Bước 1: đánh số vị trí thẻ trước khi sửa bất cứ gì (đếm đúng như lúc quét, kể cả đoạn lồng nhau).
    const seqPlan: Array<number[] | undefined> = [];
    for (let i = 0; i < paragraphs.length; i++) {
      const found = findPlaceholders(collectParagraphSegments(paragraphs[i]).fullText);
      if (found.length === 0) continue;
      seqPlan[i] = found.map(() => seqCounter++);
    }

    // Bước 2: thay nội dung.
    for (let i = 0; i < paragraphs.length; i++) {
      const seqs = seqPlan[i];
      if (!seqs) continue;
      const { fullText, segments } = collectParagraphSegments(paragraphs[i]);
      const found = findPlaceholders(fullText);
      if (found.length !== seqs.length) continue; // đoạn này đã được thay khi xử lý đoạn chứa nó

      const matches: Array<{ start: number; end: number; replacement: string }> = [];
      found.forEach((ph, k) => {
        const seq = seqs[k];
        let replacement: string | undefined;
        if (positional) {
          replacement = replacementBySeq.get(seq);
          if (replacement === undefined) replacement = replacementByToken.get(ph.token);
        } else {
          replacement = replacementByToken.get(ph.token);
        }
        if (replacement !== undefined) {
          matches.push({ start: ph.start, end: ph.end, replacement });
        }
      });

      if (!segments.length || !matches.length) continue;
      changed = true;

      // Apply matches right-to-left so earlier offsets stay intact
      for (let m = matches.length - 1; m >= 0; m--) {
        const { start, end, replacement } = matches[m];
        const overlapping = segments.filter((seg) => seg.end > start && seg.start < end);
        if (!overlapping.length) continue;

        const first = overlapping[0];
        const last = overlapping[overlapping.length - 1];

        const prefixLen = Math.max(0, start - first.start);
        const prefix = first.text.slice(0, prefixLen);
        const suffixOffset = Math.max(0, end - last.start);
        const suffix = last.text.slice(suffixOffset);

        if (first === last) {
          first.text = prefix + replacement + suffix;
        } else {
          first.text = prefix + replacement;
          for (let k = 1; k < overlapping.length - 1; k++) {
            overlapping[k].text = '';
          }
          last.text = suffix;
        }
      }

      for (const seg of segments) {
        seg.node.textContent = seg.text;
        if (seg.text.startsWith(' ') || seg.text.endsWith(' ')) {
          seg.node.setAttribute('xml:space', 'preserve');
        }
      }
    }

    if (changed) {
      zip.file(xmlPath, serializer.serializeToString(doc));
    }
  }

  return await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
