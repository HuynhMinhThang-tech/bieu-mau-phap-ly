import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { PreviewBlock, TemplateField } from '../../shared/types.ts';
import { createPlaceholderRegex, getFieldDisplayName, getRootFieldId, resolveRowValues } from '../../shared/vn.ts';

interface Props {
  blocks: PreviewBlock[];
  fields: TemplateField[];
  values: Record<string, string>;
  title?: string;
  /** Trường đang được chọn ở form nhập: văn bản sẽ cuộn tới và tô nổi vị trí của trường này. */
  activeFieldId?: string | null;
}

/** Ước lượng sức chứa một trang (số ký tự); ngắt trang thật trong .docx luôn được ưu tiên. */
const CHARS_PER_PAGE = 2400;

function blockWeight(block: PreviewBlock): number {
  if (block.type === 'paragraph') return Math.max(80, block.text.length) + 40;
  if (block.type === 'table') {
    return block.rows.reduce((sum, row) => sum + Math.max(60, row.join(' ').length) + 40, 0);
  }
  return 0;
}

function paginate(blocks: PreviewBlock[]): PreviewBlock[][] {
  const pages: PreviewBlock[][] = [[]];
  let used = 0;
  for (const block of blocks) {
    const current = pages[pages.length - 1];
    if (block.type === 'pagebreak') {
      if (current.length > 0) {
        pages.push([]);
        used = 0;
      }
      continue;
    }
    const weight = blockWeight(block);
    if (used + weight > CHARS_PER_PAGE && current.length > 0) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(block);
    used += weight;
  }
  return pages.filter((p) => p.length > 0);
}

export function DocumentPreview({ blocks, fields, values, title, activeFieldId }: Props) {
  const { resolved } = useMemo(() => resolveRowValues(fields, values), [fields, values]);
  const pages = useMemo(() => paginate(blocks), [blocks]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [pageNo, setPageNo] = useState(1);

  // Biểu mẫu mới: mỗi thẻ có số thứ tự vị trí (seq) nên nhận đúng từng vị trí. Biểu mẫu cũ: nhận theo nội dung thẻ.
  const { fieldBySeq, fieldByToken } = useMemo(() => {
    const bySeq = new Map<number, TemplateField>();
    const byToken = new Map<string, TemplateField>();
    for (const f of fields) {
      if (typeof f.seq === 'number') bySeq.set(f.seq, f);
      else byToken.set(f.token, f);
    }
    return { fieldBySeq: bySeq, fieldByToken: byToken };
  }, [fields]);

  // Chọn ô nhập dùng chung: mọi vị trí của nó trong văn bản cùng được tô nổi.
  // Trường money_words liên kết với ô số tiền cũng được tô nổi khi chọn ô số tiền.
  const isActiveField = (field: TemplateField): boolean =>
    !!activeFieldId &&
    (field.id === activeFieldId ||
      getRootFieldId(fields, field.id) === activeFieldId ||
      field.linkedMoneyFieldId === activeFieldId);

  /** Tách văn bản thành các đoạn chữ thường và các thẻ (kèm thuộc tính tương ứng nếu có). */
  const splitText = (text: string): Array<{ text: string; field?: TemplateField }> => {
    const out: Array<{ text: string; field?: TemplateField }> = [];
    const re = createPlaceholderRegex();
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const token = m[2];
      if (m.index > last) out.push({ text: text.slice(last, m.index) });
      const field = m[1] !== undefined ? fieldBySeq.get(Number(m[1])) : undefined;
      out.push({ text: token, field: field ?? fieldByToken.get(token) });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ text: text.slice(last) });
    return out;
  };

  const textHasActive = (text: string): boolean => {
    if (!activeFieldId) return false;
    return splitText(text).some((part) => !!part.field && isActiveField(part.field));
  };

  // Khi đổi ô đang chọn: cuộn khung xem trước tới vị trí trường (có thể ở trang khác).
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !activeFieldId) return;
    const target = container.querySelector<HTMLElement>('[data-active="1"]');
    if (!target) return;
    const cRect = container.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    container.scrollTo({
      top: container.scrollTop + (tRect.top - cRect.top) - container.clientHeight / 3,
      behavior: 'smooth',
    });
    const page = target.closest<HTMLElement>('[data-page]');
    if (page) setPageNo(Number(page.dataset.page) || 1);
  }, [activeFieldId]);

  const handleScroll = () => {
    const container = scrollRef.current;
    if (!container) return;
    const cTop = container.getBoundingClientRect().top;
    let current = 1;
    container.querySelectorAll<HTMLElement>('[data-page]').forEach((el) => {
      if (el.getBoundingClientRect().top - cTop <= container.clientHeight * 0.4) {
        current = Number(el.dataset.page) || current;
      }
    });
    setPageNo(current);
  };

  const renderInterpolatedText = (text: string) => {
    return splitText(text).map((piece, idx) => {
      const field = piece.field;
      if (!field) {
        return <Fragment key={idx}>{piece.text}</Fragment>;
      }
      const active = isActiveField(field);
      const filled = resolved[field.id];
      if (filled) {
        return (
          <mark
            key={idx}
            data-active={active ? '1' : undefined}
            title={`${getFieldDisplayName(field)} (${field.token})`}
            className={`px-1 py-0.5 rounded font-medium transition-colors ${
              active
                ? 'bg-[#C45A38] text-white ring-2 ring-[#C45A38]/40'
                : 'bg-[#F3E6DE] dark:bg-[#3B241C] text-[#9A3A1E] dark:text-[#F29E82]'
            }`}
          >
            {filled}
          </mark>
        );
      }
      return (
        <span
          key={idx}
          data-active={active ? '1' : undefined}
          title={`Chưa điền: ${getFieldDisplayName(field)}`}
          className={`inline-block border border-dashed px-1.5 py-0.2 rounded font-mono text-[0.85em] ${
            active
              ? 'border-[#C45A38] bg-[#F3E6DE] dark:bg-[#3B241C] text-[#9A3A1E] dark:text-[#F29E82] ring-2 ring-[#C45A38]/40'
              : 'border-[#C45A38]/60 bg-[#FAF6F1] dark:bg-[#2A2521] text-[#8A7E74] dark:text-[#A59A8F]'
          }`}
        >
          {getFieldDisplayName(field) !== field.token
            ? getFieldDisplayName(field)
            : field.token.length > 60
              ? `${field.token.slice(0, 60)}…`
              : field.token}
        </span>
      );
    });
  };

  const activeParagraph = 'bg-[#C45A38]/10 -mx-2 px-2 rounded';

  return (
    <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-[#EAE6DC] dark:border-[#2E2B27] bg-[#F7F5EE] dark:bg-[#24211E] flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#231F1D] dark:text-[#F2EFE9] truncate">
          {title || 'Xem trước nội dung văn bản'}
        </span>
        <span className="text-[11px] text-[#6E665F] dark:text-[#A0988F] shrink-0 tabular-nums">
          {pages.length > 0 ? `Trang ${Math.min(pageNo, pages.length)}/${pages.length}` : 'Giữ nguyên định dạng khi xuất .docx'}
        </span>
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="p-3 sm:p-4 max-h-[68vh] overflow-y-auto space-y-3 bg-[#F0EDE4] dark:bg-[#141312] text-[13.5px] leading-relaxed text-[#231F1D] dark:text-[#ECE8DF]"
      >
        {pages.length === 0 ? (
          <p className="text-sm text-[#6E665F] dark:text-[#A0988F] text-center py-8">
            Chưa có dữ liệu xem trước cho biểu mẫu này.
          </p>
        ) : (
          pages.map((pageBlocks, pIdx) => (
            <div
              key={pIdx}
              data-page={pIdx + 1}
              className="relative bg-white dark:bg-[#211F1C] border border-[#E6E2D8] dark:border-[#2E2B27] rounded shadow-sm px-5 sm:px-6 pt-5 pb-9 space-y-3"
            >
              {pageBlocks.map((block, bIdx) => {
                if (block.type === 'paragraph') {
                  const hot = textHasActive(block.text);
                  return (
                    <p
                      key={bIdx}
                      className={`${
                        block.isHeading
                          ? 'font-semibold text-center text-[#1B1816] dark:text-[#F6F3ED] py-0.5'
                          : 'whitespace-pre-wrap'
                      } ${hot ? activeParagraph : ''}`}
                    >
                      {renderInterpolatedText(block.text)}
                    </p>
                  );
                }
                if (block.type === 'table') {
                  return (
                    <div key={bIdx} className="overflow-x-auto my-3">
                      <table className="w-full border-collapse text-xs">
                        <tbody>
                          {block.rows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className={`border border-[#DED9CE] dark:border-[#36322D] px-2.5 py-2 align-top whitespace-pre-wrap ${
                                    textHasActive(cell) ? 'bg-[#C45A38]/10' : ''
                                  }`}
                                >
                                  {renderInterpolatedText(cell)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }
                return null;
              })}
              <span className="absolute bottom-2.5 right-4 text-[11px] text-[#8D837A] tabular-nums">
                Trang {pIdx + 1}/{pages.length}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
