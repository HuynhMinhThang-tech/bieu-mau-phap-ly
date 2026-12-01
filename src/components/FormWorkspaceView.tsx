import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { TemplateDetail, TemplateField } from '../../shared/types.ts';
import {
  FIELD_TYPE_LABELS,
  formatMoneyDots,
  getFieldDisplayName,
  maskDateInput,
  numberToVietnameseWords,
  resolveRowValues,
  stripMoneyFormatting,
} from '../../shared/vn.ts';
import { apiFetch, downloadFileFromApi } from '../lib/api.ts';
import { DocumentPreview } from './DocumentPreview.tsx';

interface Props {
  templateId: string;
  onBack: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

interface ParsedBatchPayload {
  headers: string[];
  sections: string[];
  rows: Record<string, string>[];
}

function groupFieldsBySections(fields: TemplateField[]) {
  const sections: Array<{ title: string; fields: TemplateField[] }> = [];
  let current: { title: string; fields: TemplateField[] } | null = null;
  fields.forEach((f, idx) => {
    if (idx === 0 || f.sectionBreak) {
      current = {
        title: (f.sectionTitle || '').trim() || `Phần ${sections.length + 1}`,
        fields: [f],
      };
      sections.push(current);
    } else if (current) {
      current.fields.push(f);
    }
  });
  return sections;
}

export function FormWorkspaceView({ templateId, onBack, onNotify }: Props) {
  const [template, setTemplate] = useState<TemplateDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'manual' | 'batch'>('manual');
  const [activeFieldId, setActiveFieldId] = useState<string | null>(null);
  const [manualValues, setManualValues] = useState<Record<string, string>>({});
  const [showErrors, setShowErrors] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);

  // Batch states
  const [batchData, setBatchData] = useState<ParsedBatchPayload | null>(null);
  const [colMapping, setColMapping] = useState<Record<string, string>>({});
  const [batchParsing, setBatchParsing] = useState(false);
  const [previewBatchRowIdx, setPreviewBatchRowIdx] = useState<number | null>(null);
  const batchFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    apiFetch<TemplateDetail>(`/api/templates/${templateId}`)
      .then((tpl) => {
        if (!mounted) return;
        setTemplate(tpl);
        setManualValues({});
        setShowErrors(false);
        setBatchData(null);
      })
      .catch((err) => {
        if (mounted) onNotify('error', err instanceof Error ? err.message : 'Không tải được biểu mẫu.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [templateId, onNotify]);

  const fields = template?.config.fields || [];
  const previewBlocks = template?.config.previewBlocks || [];
  const sections = useMemo(() => groupFieldsBySections(fields), [fields]);

  const manualResolution = useMemo(() => resolveRowValues(fields, manualValues), [fields, manualValues]);

  // Compute linked money words automatically in manual mode for display
  const getEffectiveFieldDisplayValue = (f: TemplateField): string => {
    if (f.type === 'money_words' && f.linkedMoneyFieldId && !manualValues[f.id]) {
      const linkedDigits = stripMoneyFormatting(manualValues[f.linkedMoneyFieldId] || '');
      if (linkedDigits) {
        return numberToVietnameseWords(linkedDigits, f.textTransform !== 'lower');
      }
    }
    return manualValues[f.id] || '';
  };

  const handleManualExport = async () => {
    setShowErrors(true);
    const errList = Object.values(manualResolution.errors);
    if (errList.length > 0) {
      onNotify('error', errList[0]);
      return;
    }

    setExporting(true);
    try {
      await downloadFileFromApi(
        `/api/templates/${templateId}/export`,
        {
          method: 'POST',
          body: JSON.stringify({ rows: [manualValues] }),
        },
        `${template?.name || 'bieu_mau'}.docx`
      );
      onNotify('success', 'Đã xuất tệp Word (.docx) thành công.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Xuất tệp thất bại.');
    } finally {
      setExporting(false);
    }
  };

  // Batch helpers
  const autoMapColumns = (parsed: ParsedBatchPayload, tplFields: TemplateField[]) => {
    const map: Record<string, string> = {};
    const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

    let currentSection = '';
    const usedCols = new Set<number>();

    tplFields.forEach((f, idx) => {
      if (idx === 0 || f.sectionBreak) {
        currentSection = (f.sectionTitle || '').trim();
      }
      const targetLabel = normalize(getFieldDisplayName(f));
      const targetSec = normalize(currentSection);

      // Prefer exact section + label match first
      let foundIdx = parsed.headers.findIndex(
        (h, cIdx) =>
          !usedCols.has(cIdx) &&
          normalize(h) === targetLabel &&
          (!parsed.sections[cIdx] || normalize(parsed.sections[cIdx]) === targetSec)
      );

      // Fallback: label match only
      if (foundIdx < 0) {
        foundIdx = parsed.headers.findIndex(
          (h, cIdx) => !usedCols.has(cIdx) && normalize(h) === targetLabel
        );
      }

      if (foundIdx >= 0) {
        usedCols.add(foundIdx);
        map[f.id] = `col_${foundIdx}`;
      } else {
        map[f.id] = '';
      }
    });

    return map;
  };

  const handleBatchUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBatchParsing(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const parsed = await apiFetch<ParsedBatchPayload>(`/api/templates/${templateId}/parse-batch`, {
        method: 'POST',
        body: fd,
      });
      setBatchData(parsed);
      setColMapping(autoMapColumns(parsed, fields));
      onNotify('success', `Đã đọc ${parsed.rows.length} dòng dữ liệu từ tệp.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Không đọc được tệp Excel/CSV.');
    } finally {
      setBatchParsing(false);
    }
  };

  const mappedBatchRows = useMemo(() => {
    if (!batchData) return [];
    return batchData.rows.map((rawRow) => {
      const rowObj: Record<string, string> = {};
      fields.forEach((f) => {
        const colKey = colMapping[f.id];
        rowObj[f.id] = colKey ? rawRow[colKey] || '' : '';
      });
      const res = resolveRowValues(fields, rowObj);
      return {
        raw: rowObj,
        resolved: res.resolved,
        errors: res.errors,
        hasError: Object.keys(res.errors).length > 0,
      };
    });
  }, [batchData, fields, colMapping]);

  const errorRowCount = mappedBatchRows.filter((r) => r.hasError).length;

  const removeBatchRow = (idx: number) => {
    if (!batchData) return;
    setBatchData({
      ...batchData,
      rows: batchData.rows.filter((_, i) => i !== idx),
    });
  };

  const removeAllErrorRows = () => {
    if (!batchData) return;
    const validIndices = new Set(
      mappedBatchRows.map((r, i) => (!r.hasError ? i : -1)).filter((i) => i >= 0)
    );
    setBatchData({
      ...batchData,
      rows: batchData.rows.filter((_, i) => validIndices.has(i)),
    });
  };

  const handleBatchExport = async () => {
    if (mappedBatchRows.length === 0) return;
    if (errorRowCount > 0) {
      onNotify('error', `Còn ${errorRowCount} dòng có dữ liệu chưa hợp lệ. Hãy sửa hoặc loại bỏ các dòng lỗi.`);
      return;
    }

    setExporting(true);
    try {
      const ext = mappedBatchRows.length === 1 ? 'docx' : 'zip';
      await downloadFileFromApi(
        `/api/templates/${templateId}/export`,
        {
          method: 'POST',
          body: JSON.stringify({ rows: mappedBatchRows.map((r) => r.raw) }),
        },
        `${template?.name || 'ho_so'}.${ext}`
      );
      onNotify(
        'success',
        mappedBatchRows.length === 1
          ? 'Đã xuất tệp Word (.docx) thành công.'
          : `Đã xuất gói ${mappedBatchRows.length} tệp Word (.zip) thành công.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Xuất hàng loạt thất bại.');
    } finally {
      setExporting(false);
    }
  };

  if (loading || !template) {
    return (
      <div className="space-y-4">
        <div className="h-12 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] animate-pulse" />
        <div className="h-96 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20 lg:pb-6">
      {/* Sub-header & mode switch */}
      <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-[#5E5650] dark:text-[#C5BEB5] shrink-0"
            title="Quay lại danh sách"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-[#231F1D] dark:text-[#F2EFE9]">
              {template.name}
            </h2>
            {template.description && (
              <p className="text-xs text-[#6E665F] dark:text-[#A0988F] mt-0.5">{template.description}</p>
            )}
            {template.bundleName && (
              <p className="text-[11px] font-medium text-[#C45A38] mt-1">
                Thuộc bộ hồ sơ: {template.bundleName} · có thể dùng và xuất riêng biểu mẫu này
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F4F1EA] dark:bg-[#262320] self-start md:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setMode('manual')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'manual'
                ? 'bg-[#C45A38] text-white'
                : 'text-[#5E5650] dark:text-[#C5BEB5] hover:text-[#231F1D] dark:hover:text-white'
            }`}
          >
            Nhập tay
          </button>
          <button
            type="button"
            onClick={() => setMode('batch')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'batch'
                ? 'bg-[#C45A38] text-white'
                : 'text-[#5E5650] dark:text-[#C5BEB5] hover:text-[#231F1D] dark:hover:text-white'
            }`}
          >
            Excel / CSV hàng loạt
          </button>
        </div>
      </div>

      {mode === 'manual' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Manual Form Left Column */}
          <div className="lg:col-span-7 space-y-4">
            {sections.map((section, sIdx) => (
              <div
                key={sIdx}
                className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-5 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-[#F0ECE2] dark:border-[#2A2622] pb-3">
                  <h3 className="text-sm font-semibold text-[#231F1D] dark:text-[#F2EFE9]">
                    {section.title}
                  </h3>
                  <span className="text-xs text-[#6E665F] dark:text-[#A0988F] tabular-nums">
                    {section.fields.length} trường
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {section.fields.map((field) => {
                    const label = getFieldDisplayName(field);
                    const errMsg = showErrors ? manualResolution.errors[field.id] : undefined;
                    const val = manualValues[field.id] ?? '';
                    const isFullWidth = field.type === 'money_words' || field.type === 'text';

                    return (
                      <div
                        key={field.id}
                        className={isFullWidth ? 'sm:col-span-2' : ''}
                        onFocusCapture={() => setActiveFieldId(field.id)}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <label className="text-xs font-medium text-[#3D3733] dark:text-[#DED8CF]">
                            {label}
                            {field.required && <span className="text-[#C45A38] ml-1">*</span>}
                          </label>
                          <span className="text-[11px] text-[#8D837A] dark:text-[#7F766D] shrink-0">
                            {FIELD_TYPE_LABELS[field.type].split(' ')[0]}
                          </span>
                        </div>

                        {field.type === 'money' ? (
                          <div>
                            <div className="relative">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={formatMoneyDots(val)}
                                onChange={(e) => {
                                  const digits = stripMoneyFormatting(e.target.value);
                                  setManualValues((prev) => ({ ...prev, [field.id]: digits }));
                                }}
                                placeholder={field.example || 'Ví dụ: 25.000.000.000'}
                                className={`w-full pr-14 pl-3.5 py-2.5 rounded-xl border text-sm font-mono tabular-nums bg-[#FAF9F5] dark:bg-[#161514] focus:outline-none ${
                                  errMsg
                                    ? 'border-red-500'
                                    : 'border-[#E6E2D8] dark:border-[#2E2B27] focus:border-[#C45A38]'
                                }`}
                              />
                              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-[#6E665F] dark:text-[#A0988F]">
                                VNĐ
                              </span>
                            </div>
                            {stripMoneyFormatting(val) && (
                              <p className="mt-1.5 text-xs text-[#6E665F] dark:text-[#A0988F]">
                                Bằng chữ:{' '}
                                <span className="font-medium text-[#231F1D] dark:text-[#EAE4DB]">
                                  {numberToVietnameseWords(stripMoneyFormatting(val))}
                                </span>
                              </p>
                            )}
                          </div>
                        ) : field.type === 'money_words' ? (
                          <div>
                            <input
                              type="text"
                              value={getEffectiveFieldDisplayValue(field)}
                              onChange={(e) =>
                                setManualValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                              }
                              placeholder={
                                field.linkedMoneyFieldId
                                  ? 'Tự động đọc thành chữ từ trường tiền liên kết (có thể sửa tay)'
                                  : field.example || 'Nhập số tiền bằng chữ hoặc nhập số để tự quy đổi'
                              }
                              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-[#FAF9F5] dark:bg-[#161514] focus:outline-none ${
                                errMsg
                                  ? 'border-red-500'
                                  : 'border-[#E6E2D8] dark:border-[#2E2B27] focus:border-[#C45A38]'
                              }`}
                            />
                          </div>
                        ) : field.type === 'percent' ? (
                          <div className="relative">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={val}
                              onChange={(e) => {
                                const v = e.target.value.replace(/[^\d.,]/g, '');
                                setManualValues((prev) => ({ ...prev, [field.id]: v }));
                              }}
                              placeholder={field.example || '0 - 100'}
                              className={`w-full pr-10 pl-3.5 py-2.5 rounded-xl border text-sm font-mono tabular-nums bg-[#FAF9F5] dark:bg-[#161514] focus:outline-none ${
                                errMsg
                                  ? 'border-red-500'
                                  : 'border-[#E6E2D8] dark:border-[#2E2B27] focus:border-[#C45A38]'
                              }`}
                            />
                            <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-[#6E665F]">
                              %
                            </span>
                          </div>
                        ) : field.type === 'date' ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={val}
                              onChange={(e) =>
                                setManualValues((prev) => ({
                                  ...prev,
                                  [field.id]: maskDateInput(e.target.value),
                                }))
                              }
                              placeholder="dd/mm/yyyy"
                              className={`flex-1 px-3.5 py-2.5 rounded-xl border text-sm font-mono tabular-nums bg-[#FAF9F5] dark:bg-[#161514] focus:outline-none ${
                                errMsg
                                  ? 'border-red-500'
                                  : 'border-[#E6E2D8] dark:border-[#2E2B27] focus:border-[#C45A38]'
                              }`}
                            />
                            <label
                              title="Chọn từ lịch"
                              className="relative p-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] hover:border-[#C45A38] cursor-pointer text-[#5E5650] dark:text-[#C5BEB5]"
                            >
                              <Calendar className="w-4 h-4" />
                              <input
                                type="date"
                                className="absolute inset-0 opacity-0 cursor-pointer"
                                onChange={(e) => {
                                  const v = e.target.value; // YYYY-MM-DD
                                  if (v) {
                                    const [y, m, d] = v.split('-');
                                    setManualValues((prev) => ({
                                      ...prev,
                                      [field.id]: `${d}/${m}/${y}`,
                                    }));
                                  }
                                }}
                              />
                            </label>
                          </div>
                        ) : field.type === 'cccd' || field.type === 'tax_id' || field.type === 'number' ? (
                          <div>
                            <input
                              type="text"
                              inputMode={field.type === 'number' ? 'decimal' : 'numeric'}
                              value={val}
                              onChange={(e) =>
                                setManualValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                              }
                              placeholder={
                                field.example ||
                                (field.type === 'cccd'
                                  ? '9 hoặc 12 chữ số'
                                  : field.type === 'tax_id'
                                  ? '10 chữ số (hoặc 10-3)'
                                  : 'Nhập số')
                              }
                              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono tabular-nums bg-[#FAF9F5] dark:bg-[#161514] focus:outline-none ${
                                errMsg
                                  ? 'border-red-500'
                                  : 'border-[#E6E2D8] dark:border-[#2E2B27] focus:border-[#C45A38]'
                              }`}
                            />
                            {field.type === 'number' && (field.min != null || field.max != null || field.integerOnly) && (
                              <p className="mt-1 text-[11px] text-[#8D837A]">
                                {[
                                  field.integerOnly ? 'Số nguyên' : '',
                                  field.min != null ? `Tối thiểu ${field.min}` : '',
                                  field.max != null ? `Tối đa ${field.max}` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={val}
                            onChange={(e) =>
                              setManualValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                            }
                            placeholder={field.example || `Nhập ${label.toLowerCase()}...`}
                            className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-[#FAF9F5] dark:bg-[#161514] focus:outline-none ${
                              errMsg
                                ? 'border-red-500'
                                : 'border-[#E6E2D8] dark:border-[#2E2B27] focus:border-[#C45A38]'
                            }`}
                          />
                        )}

                        {errMsg && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errMsg}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* Desktop Action Bar */}
            <div className="hidden lg:flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setManualValues({});
                  setShowErrors(false);
                }}
                className="px-4 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] text-sm font-medium text-[#5E5650] dark:text-[#C5BEB5] hover:border-[#C45A38]"
              >
                Xóa trắng dữ liệu
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={handleManualExport}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C45A38] hover:bg-[#AE4D2E] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>{exporting ? 'Đang xuất tệp...' : 'Xuất file Word (.docx)'}</span>
              </button>
            </div>
          </div>

          {/* Desktop Live Preview Right Column */}
          <div className="hidden lg:block lg:col-span-5 sticky top-20">
            <DocumentPreview
              blocks={previewBlocks}
              fields={fields}
              values={manualValues}
              title="Xem trước trực tiếp"
              activeFieldId={activeFieldId}
            />
          </div>

          {/* Mobile Sticky Thumb Action Bar */}
          <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#FAF9F5]/95 dark:bg-[#161514]/95 backdrop-blur-md border-t border-[#E6E2D8] dark:border-[#2E2B27] px-4 py-3 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobilePreviewOpen(true)}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] text-sm font-medium"
            >
              <Eye className="w-4 h-4 text-[#C45A38]" />
              <span>Xem trước</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={handleManualExport}
              className="flex-[1.4] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#C45A38] hover:bg-[#AE4D2E] disabled:opacity-60 text-white text-sm font-semibold"
            >
              <Download className="w-4 h-4" />
              <span>{exporting ? 'Đang xuất...' : 'Xuất .docx'}</span>
            </button>
          </div>
        </div>
      ) : (
        /* Batch Excel / CSV Mode */
        <div className="space-y-5">
          {/* Step 1 & 2: Download Sample + Upload Filled File */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-5 flex flex-col justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#231F1D] dark:text-[#F2EFE9]">
                  1. Tải tệp mẫu chuẩn định dạng
                </h3>
                <p className="mt-1 text-xs text-[#6E665F] dark:text-[#A0988F] leading-relaxed">
                  Tệp Excel đã định sẵn các cột theo tên gọi ánh xạ, phân khối theo ngắt khoảng, định dạng tiền/ngày/CCCD và trang hướng dẫn.
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    void downloadFileFromApi(
                      `/api/templates/${templateId}/sample-excel`,
                      {},
                      `Mau_${template.name}.xlsx`
                    ).catch((err) => onNotify('error', err.message))
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FAF9F5] dark:bg-[#161514] border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-xs font-semibold"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#C45A38]" />
                  <span>Tải Excel mẫu (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void downloadFileFromApi(
                      `/api/templates/${templateId}/sample-csv`,
                      {},
                      `Mau_${template.name}.csv`
                    ).catch((err) => onNotify('error', err.message))
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FAF9F5] dark:bg-[#161514] border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-xs font-semibold"
                >
                  <FileText className="w-4 h-4 text-[#C45A38]" />
                  <span>Tải CSV mẫu (.csv)</span>
                </button>
              </div>
            </div>

            <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-5 flex flex-col justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#231F1D] dark:text-[#F2EFE9]">
                  2. Tải lên lại tệp đã điền dữ liệu
                </h3>
                <p className="mt-1 text-xs text-[#6E665F] dark:text-[#A0988F] leading-relaxed">
                  Hệ thống sẽ tự động đối chiếu cột, kiểm tra ràng buộc từng ô và cho phép bạn xem trước từng hồ sơ trước khi xuất.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <input
                  ref={batchFileInputRef}
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={handleBatchUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={batchParsing}
                  onClick={() => batchFileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C45A38] hover:bg-[#AE4D2E] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  <span>{batchParsing ? 'Đang đọc dữ liệu...' : 'Chọn tệp Excel / CSV'}</span>
                </button>
                {batchData && (
                  <button
                    type="button"
                    onClick={() => setBatchData(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] text-xs text-[#6E665F] hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa dữ liệu</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {batchData && (
            <>
              {/* Column Mapping Card */}
              <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#231F1D] dark:text-[#F2EFE9]">
                    3. Đối chiếu cột dữ liệu ({fields.length} trường)
                  </h3>
                  <span className="text-xs text-[#6E665F] dark:text-[#A0988F]">
                    Tự động ghép theo tên gọi ánh xạ
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {fields.map((f) => (
                    <div
                      key={f.id}
                      className="p-3 rounded-xl bg-[#FAF9F5] dark:bg-[#161514] border border-[#EAE6DC] dark:border-[#2A2622] space-y-1.5"
                    >
                      <div className="text-xs font-medium text-[#231F1D] dark:text-[#F2EFE9] truncate">
                        {getFieldDisplayName(f)}
                        {f.required && <span className="text-[#C45A38] ml-1">*</span>}
                      </div>
                      <select
                        value={colMapping[f.id] || ''}
                        onChange={(e) =>
                          setColMapping((prev) => ({ ...prev, [f.id]: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] text-xs focus:outline-none focus:border-[#C45A38]"
                      >
                        <option value="">-- Không ghép cột --</option>
                        {batchData.headers.map((h, cIdx) => (
                          <option key={cIdx} value={`col_${cIdx}`}>
                            {batchData.sections[cIdx] ? `[${batchData.sections[cIdx]}] ${h}` : h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {/* Validation & Preview Table */}
              <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl overflow-hidden">
                <div className="p-4 border-b border-[#EAE6DC] dark:border-[#2E2B27] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 text-sm">
                    <span className="font-semibold text-[#231F1D] dark:text-[#F2EFE9]">
                      4. Kiểm tra & Xem trước ({mappedBatchRows.length} dòng)
                    </span>
                    {errorRowCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                        <AlertCircle className="w-3.5 h-3.5" />
                        {errorRowCount} dòng có lỗi
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5">
                    {errorRowCount > 0 && (
                      <button
                        type="button"
                        onClick={removeAllErrorRows}
                        className="px-3 py-2 rounded-lg border border-red-300 dark:border-red-800 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        Bỏ các dòng lỗi
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={exporting || mappedBatchRows.length === 0 || errorRowCount > 0}
                      onClick={handleBatchExport}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#C45A38] hover:bg-[#AE4D2E] disabled:opacity-50 text-white text-xs font-semibold transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      <span>
                        {exporting
                          ? 'Đang tạo tệp...'
                          : mappedBatchRows.length === 1
                          ? 'Xuất 1 file .docx'
                          : `Xuất ${mappedBatchRows.length} hồ sơ (.zip)`}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F7F5EE] dark:bg-[#24211E] border-b border-[#EAE6DC] dark:border-[#2E2B27] text-[#5E5650] dark:text-[#B8B0A6]">
                        <th className="py-2.5 px-3 w-12 text-center">#</th>
                        <th className="py-2.5 px-3 w-28">Thao tác</th>
                        {fields.map((f) => (
                          <th key={f.id} className="py-2.5 px-3 min-w-[140px]">
                            {getFieldDisplayName(f)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE6DC] dark:divide-[#2E2B27]">
                      {mappedBatchRows.map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className={
                            row.hasError
                              ? 'bg-red-50/40 dark:bg-red-950/15'
                              : 'hover:bg-[#FAF8F3] dark:hover:bg-[#25221E]'
                          }
                        >
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums text-[#6E665F]">
                            {rIdx + 1}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewBatchRowIdx(rIdx)}
                                title="Xem trước bản mẫu dòng này"
                                className="p-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-[#5E5650] dark:text-[#C5BEB5]"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeBatchRow(rIdx)}
                                title="Xóa dòng này"
                                className="p-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-red-500 text-[#6E665F] hover:text-red-600"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          {fields.map((f) => {
                            const err = row.errors[f.id];
                            return (
                              <td
                                key={f.id}
                                className={`py-2.5 px-3 align-top ${
                                  err ? 'text-red-700 dark:text-red-300 bg-red-100/50 dark:bg-red-950/40' : ''
                                }`}
                              >
                                <div className="font-medium break-words">
                                  {row.resolved[f.id] || (
                                    <span className="text-[#9B9188] italic">—</span>
                                  )}
                                </div>
                                {err && <div className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">{err}</div>}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Mobile Manual Preview Modal */}
      {mobilePreviewOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col bg-[#FAF9F5] dark:bg-[#161514] rounded-t-2xl sm:rounded-2xl overflow-hidden border border-[#E6E2D8] dark:border-[#2E2B27]">
            <div className="px-4 py-3 border-b border-[#E6E2D8] dark:border-[#2E2B27] flex items-center justify-between bg-white dark:bg-[#1E1C1A]">
              <span className="text-sm font-semibold">Xem trước văn bản</span>
              <button
                type="button"
                onClick={() => setMobilePreviewOpen(false)}
                className="p-1.5 rounded-lg text-[#6E665F]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 overflow-y-auto">
              <DocumentPreview
                blocks={previewBlocks}
                fields={fields}
                values={manualValues}
                activeFieldId={activeFieldId}
              />
            </div>
          </div>
        </div>
      )}

      {/* Batch Row Preview Modal */}
      {previewBatchRowIdx !== null && mappedBatchRows[previewBatchRowIdx] && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-[#FAF9F5] dark:bg-[#161514] rounded-2xl overflow-hidden border border-[#E6E2D8] dark:border-[#2E2B27] shadow-xl">
            <div className="px-5 py-3.5 border-b border-[#E6E2D8] dark:border-[#2E2B27] flex items-center justify-between bg-white dark:bg-[#1E1C1A]">
              <span className="text-sm font-semibold">
                Xem trước bản mẫu — Dòng #{previewBatchRowIdx + 1}
              </span>
              <button
                type="button"
                onClick={() => setPreviewBatchRowIdx(null)}
                className="p-1.5 rounded-lg text-[#6E665F] hover:bg-[#F4F1EA] dark:hover:bg-[#2A2622]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto">
              <DocumentPreview
                blocks={previewBlocks}
                fields={fields}
                values={mappedBatchRows[previewBatchRowIdx].raw}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
