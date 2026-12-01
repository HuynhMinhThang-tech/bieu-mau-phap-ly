import { DOMParser, XMLSerializer, type Document as XmlDocument, type Element as XmlElement, type Node as XmlNode } from '@xmldom/xmldom';
import JSZip from 'jszip';
import type { PreviewBlock, TemplateField } from '../shared/types.ts';
import { resolveRowValues } from '../shared/vn.ts';

// Matches {placeholder} or [placeholder] with 1..120 non-bracket, non-newline chars
const PLACEHOLDER_REGEX = /\{([^{}\r\n\t]{1,120})\}|\[([^\[\]\r\n\t]{1,120})\]/g;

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

function extractPreviewBlocksFromDoc(doc: XmlDocument): PreviewBlock[] {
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
      const { fullText } = collectParagraphSegments(el);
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
            const { fullText } = collectParagraphSegments(cellParagraphs[p]);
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
    .replace(/^_+|_+$/g, '');
  return folded ? `${folded}_${index}` : `field_${index}`;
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
  const tokenMap = new Map<string, { inner: string; occurrences: number }>();
  let previewBlocks: PreviewBlock[] = [];

  for (const xmlPath of xmlPaths) {
    const fileEntry = zip.file(xmlPath);
    if (!fileEntry) continue;
    const xmlStr = await fileEntry.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');

    if (xmlPath === 'word/document.xml') {
      previewBlocks = extractPreviewBlocksFromDoc(doc);
    }

    const paragraphs = doc.getElementsByTagName('w:p');
    for (let i = 0; i < paragraphs.length; i++) {
      const { fullText } = collectParagraphSegments(paragraphs[i]);
      PLACEHOLDER_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = PLACEHOLDER_REGEX.exec(fullText)) !== null) {
        const token = match[0];
        const inner = (match[1] ?? match[2] ?? '').trim();
        if (!inner) continue;
        const existing = tokenMap.get(token);
        if (existing) {
          existing.occurrences += 1;
        } else {
          tokenMap.set(token, { inner, occurrences: 1 });
        }
      }
    }
  }

  const fields: TemplateField[] = [];
  let idx = 1;
  for (const [token, info] of tokenMap.entries()) {
    const id = `f_${idx}_${Math.random().toString(36).slice(2, 6)}`;
    fields.push({
      id,
      token,
      key: slugifyPlaceholder(info.inner, idx),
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
      occurrences: info.occurrences,
    });
    idx += 1;
  }

  return { fields, previewBlocks };
}

export async function fillDocxTemplate(
  buffer: Buffer,
  fields: TemplateField[],
  rawValues: Record<string, string>
): Promise<Buffer> {
  const { resolved } = resolveRowValues(fields, rawValues);
  const replacementByToken = new Map<string, string>();
  for (const field of fields) {
    replacementByToken.set(field.token, resolved[field.id] ?? '');
  }

  const zip = await JSZip.loadAsync(buffer);
  const xmlPaths = getXmlPartPaths(zip);
  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  for (const xmlPath of xmlPaths) {
    const fileEntry = zip.file(xmlPath);
    if (!fileEntry) continue;
    const xmlStr = await fileEntry.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    let changed = false;

    const paragraphs = doc.getElementsByTagName('w:p');
    for (let i = 0; i < paragraphs.length; i++) {
      const { fullText, segments } = collectParagraphSegments(paragraphs[i]);
      if (!segments.length) continue;

      const matches: Array<{ start: number; end: number; replacement: string }> = [];
      PLACEHOLDER_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = PLACEHOLDER_REGEX.exec(fullText)) !== null) {
        const token = match[0];
        if (replacementByToken.has(token)) {
          matches.push({
            start: match.index,
            end: match.index + token.length,
            replacement: replacementByToken.get(token) ?? '',
          });
        }
      }

      if (!matches.length) continue;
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
