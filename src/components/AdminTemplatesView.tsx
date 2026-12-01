import {
  ArrowLeft,
  Check,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileCode2,
  Layers,
  Link2,
  Pencil,
  Plus,
  Scissors,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { type ChangeEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BundleSummary,
  FieldDataType,
  PreviewBlock,
  TemplateDetail,
  TemplateField,
  TemplateSummary,
  TextTransform,
} from '../../shared/types.ts';
import { FIELD_TYPE_LABELS, applyLabelChange } from '../../shared/vn.ts';
import { apiFetch, downloadFileFromApi } from '../lib/api.ts';
import { DocumentPreview } from './DocumentPreview.tsx';

interface Props {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type Dialog =
  | { kind: 'newBundle' }
  | { kind: 'editBundle'; id: string }
  | { kind: 'newTemplate' }
  | { kind: 'editTemplate'; id: string }
  | { kind: 'delTemplate'; id: string }
  | { kind: 'delBundle'; id: string };

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-md bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-2xl p-5 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-[#231F1D] dark:text-[#F2EFE9]">{title}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-[#6E665F] hover:bg-[#F4F1EA] dark:hover:bg-[#2A2622]">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

interface ScanResponse {
  scanId: string;
  filename: string;
  fields: TemplateField[];
  previewBlocks: PreviewBlock[];
}

export function AdminTemplatesView({ onNotify }: Props) {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [bundles, setBundles] = useState<BundleSummary[]>([]);
  const [bundleId, setBundleId] = useState('');
  const [search, setSearch] = useState('');
  const [openBundleId, setOpenBundleId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dName, setDName] = useState('');
  const [dDesc, setDDesc] = useState('');
  const [dBundleId, setDBundleId] = useState('');
  const [dActive, setDActive] = useState(true);
  const [dPlacement, setDPlacement] = useState<'solo' | 'bundle'>('solo');
  const [loading, setLoading] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Studio state (null = list view; otherwise editing/creating)
  const [studioMode, setStudioMode] = useState<'create' | 'edit' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [scanId, setScanId] = useState<string | null>(null);
  const [filename, setFilename] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [active, setActive] = useState(true);
  const [fields, setFields] = useState<TemplateField[]>([]);
  const [previewBlocks, setPreviewBlocks] = useState<PreviewBlock[]>([]);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [expandedConstraintId, setExpandedConstraintId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadTemplates = async () => {
    setLoading(true);
    try {
      const [list, bundleList] = await Promise.all([
        apiFetch<TemplateSummary[]>('/api/admin/templates'),
        apiFetch<BundleSummary[]>('/api/bundles'),
      ]);
      setTemplates(list);
      setBundles(bundleList);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Không tải được danh sách biểu mẫu.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTemplates();
  }, []);

  const openCreateStudio = (presetBundleId = '') => {
    setStudioMode('create');
    setEditingId(null);
    setScanId(null);
    setFilename('');
    setName('');
    setDescription('');
    setActive(true);
    setBundleId(presetBundleId);
    setFields([]);
    setPreviewBlocks([]);
    setExpandedConstraintId(null);
  };

  const openEditStudio = async (id: string) => {
    try {
      const tpl = await apiFetch<TemplateDetail>(`/api/admin/templates/${id}`);
      setStudioMode('edit');
      setEditingId(tpl.id);
      setScanId(null);
      setFilename(tpl.filename);
      setName(tpl.name);
      setDescription(tpl.description);
      setActive(tpl.active);
      setBundleId(tpl.bundleId || '');
      setFields(tpl.config.fields || []);
      setPreviewBlocks(tpl.config.previewBlocks || []);
      setExpandedConstraintId(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Không tải được chi tiết biểu mẫu.');
    }
  };

  const handleScanFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanning(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch<ScanResponse>('/api/admin/templates/scan', {
        method: 'POST',
        body: fd,
      });
      setScanId(res.scanId);
      setFilename(res.filename);
      if (!name.trim()) {
        setName(res.filename.replace(/\.docx$/i, ''));
      }
      setFields(res.fields);
      setPreviewBlocks(res.previewBlocks);
      onNotify('success', `Đã nhận diện ${res.fields.length} thuộc tính từ tệp ${res.filename}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Không quét được tệp .docx.');
    } finally {
      setScanning(false);
    }
  };

  const updateField = (id: string, patch: Partial<TemplateField>) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const changeLabel = (id: string, typed: string) => {
    setFields((prev) => applyLabelChange(prev, id, typed));
  };

  const unlinkField = (id: string) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, sameAsId: null, label: '-' } : f)));
  };

  const toggleSectionBreak = (idx: number) => {
    if (idx === 0) return;
    setFields((prev) =>
      prev.map((f, i) => {
        if (i !== idx) return f;
        const nextBreak = !f.sectionBreak;
        return {
          ...f,
          sectionBreak: nextBreak,
          sectionTitle: nextBreak ? f.sectionTitle || `Khối mới` : '',
        };
      })
    );
  };

  const moneyFields = useMemo(() => fields.filter((f) => f.type === 'money' && !f.sameAsId), [fields]);

  // Các tên gọi đã đặt (của thuộc tính gốc) để chọn lại ở những vị trí lặp.
  const labelOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const f of fields) {
      const label = f.label.trim();
      if (f.sameAsId || !label || label === '-' || seen.has(label.toLowerCase())) continue;
      seen.add(label.toLowerCase());
      out.push(label);
    }
    return out;
  }, [fields]);

  const unmappedCount = useMemo(
    () => fields.filter((f) => !f.sameAsId && (!f.label.trim() || f.label.trim() === '-')).length,
    [fields]
  );

  const sampleTestValues = useMemo(() => {
    const out: Record<string, string> = {};
    fields.forEach((f) => {
      if (f.example) {
        out[f.id] = f.example;
      } else if (f.type === 'money') {
        out[f.id] = '25000000000';
      } else if (f.type === 'percent') {
        out[f.id] = '50';
      } else if (f.type === 'date') {
        out[f.id] = '28/11/2026';
      } else if (f.type === 'cccd') {
        out[f.id] = '079095001234';
      } else if (f.type === 'tax_id') {
        out[f.id] = '0312345678';
      } else if (f.type === 'number') {
        out[f.id] = '10';
      } else if (f.type !== 'money_words') {
        out[f.id] = f.label && f.label !== '-' ? `[Thử: ${f.label}]` : f.token;
      }
    });
    return out;
  }, [fields]);

  const handleTestExport = async () => {
    try {
      if (studioMode === 'create' && scanId) {
        await downloadFileFromApi(
          '/api/admin/templates/test-scan',
          {
            method: 'POST',
            body: JSON.stringify({ scanId, fields, values: sampleTestValues }),
          },
          `${name || 'tao_thu'}_thu.docx`
        );
      } else if (studioMode === 'edit' && editingId) {
        await downloadFileFromApi(
          `/api/templates/${editingId}/export`,
          {
            method: 'POST',
            body: JSON.stringify({ rows: [sampleTestValues] }),
          },
          `${name || 'tao_thu'}_thu.docx`
        );
      }
      onNotify('success', 'Đã tải file tạo thử (.docx).');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Không thể tạo thử.');
    }
  };

  const handleSaveTemplate = async () => {
    if (!name.trim()) {
      onNotify('error', 'Vui lòng nhập tên biểu mẫu.');
      return;
    }
    if (fields.length === 0) {
      onNotify('error', 'Vui lòng tải tệp Word (.docx) chứa thẻ {thuộc_tính} hoặc [thuộc_tính] trước.');
      return;
    }

    setSaving(true);
    try {
      if (studioMode === 'create') {
        if (!scanId) {
          onNotify('error', 'Chưa có tệp .docx được quét.');
          setSaving(false);
          return;
        }
        await apiFetch('/api/admin/templates', {
          method: 'POST',
          body: JSON.stringify({ scanId, name, description, active, bundleId: bundleId || null, fields }),
        });
        onNotify('success', 'Đã lưu và phát hành biểu mẫu mới.');
      } else if (studioMode === 'edit' && editingId) {
        await apiFetch(`/api/admin/templates/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({ name, description, active, bundleId: bundleId || null, fields }),
        });
        onNotify('success', 'Đã cập nhật cấu hình biểu mẫu.');
      }
      setStudioMode(null);
      await loadTemplates();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Lưu biểu mẫu thất bại.');
    } finally {
      setSaving(false);
    }
  };

  const openNewBundle = () => {
    setDName('');
    setDDesc('');
    setDialog({ kind: 'newBundle' });
  };

  const openEditBundle = (bundle: BundleSummary) => {
    setDName(bundle.name);
    setDDesc(bundle.description);
    setDialog({ kind: 'editBundle', id: bundle.id });
  };

  const openNewTemplate = () => {
    setDPlacement('solo');
    setDBundleId('');
    setDialog({ kind: 'newTemplate' });
  };

  const openEditTemplate = (tpl: TemplateSummary) => {
    setDName(tpl.name);
    setDDesc(tpl.description);
    setDActive(tpl.active);
    setDBundleId(tpl.bundleId || '');
    setDialog({ kind: 'editTemplate', id: tpl.id });
  };

  const submitBundle = async () => {
    const bundleName = dName.trim();
    if (!bundleName) {
      onNotify('error', 'Vui lòng nhập tên hồ sơ.');
      return;
    }
    try {
      if (dialog?.kind === 'editBundle') {
        await apiFetch(`/api/admin/bundles/${dialog.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name: bundleName, description: dDesc }),
        });
        onNotify('success', 'Đã cập nhật hồ sơ.');
      } else {
        await apiFetch('/api/admin/bundles', {
          method: 'POST',
          body: JSON.stringify({ name: bundleName, description: dDesc }),
        });
        onNotify('success', 'Đã tạo hồ sơ mới.');
      }
      setDialog(null);
      await loadTemplates();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Lưu hồ sơ thất bại.');
    }
  };

  const submitNewTemplate = () => {
    if (dPlacement === 'bundle' && !dBundleId) {
      onNotify('error', 'Vui lòng chọn bộ hồ sơ trước.');
      return;
    }
    setDialog(null);
    openCreateStudio(dPlacement === 'bundle' ? dBundleId : '');
  };

  const submitEditTemplate = async () => {
    if (dialog?.kind !== 'editTemplate') return;
    if (!dName.trim()) {
      onNotify('error', 'Vui lòng nhập tên biểu mẫu.');
      return;
    }
    try {
      await apiFetch(`/api/admin/templates/${dialog.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: dName, description: dDesc, active: dActive, bundleId: dBundleId || null }),
      });
      setDialog(null);
      onNotify('success', 'Đã cập nhật biểu mẫu.');
      await loadTemplates();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Cập nhật biểu mẫu thất bại.');
    }
  };

  const confirmDelete = async () => {
    if (!dialog) return;
    if (dialog.kind === 'delTemplate') {
      await handleDelete(dialog.id);
      setDialog(null);
      await loadTemplates();
    } else if (dialog.kind === 'delBundle') {
      try {
        await apiFetch(`/api/admin/bundles/${dialog.id}`, { method: 'DELETE' });
        if (openBundleId === dialog.id) setOpenBundleId(null);
        setDialog(null);
        onNotify('success', 'Đã xóa hồ sơ. Các biểu mẫu trong hồ sơ được chuyển về dạng riêng.');
        await loadTemplates();
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Xóa hồ sơ thất bại.');
      }
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/admin/templates/${id}`, { method: 'DELETE' });
      setTemplates((prev) => prev.filter((item) => item.id !== id));
      setConfirmDeleteId(null);
      onNotify('success', 'Đã xóa biểu mẫu.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Xóa thất bại.');
    }
  };

  if (studioMode) {
    return (
      <div className="space-y-5 pb-10">
        {/* Studio Header */}
        <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setStudioMode(null)}
              className="p-2 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-[#5E5650] dark:text-[#C5BEB5]"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h2 className="text-base font-semibold text-[#231F1D] dark:text-[#F2EFE9]">
                {studioMode === 'create'
                  ? 'Tải lên & Biên dịch biểu mẫu Word'
                  : `Chỉnh sửa ánh xạ: ${name}`}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {fields.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setShowPreviewModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] text-xs font-medium hover:border-[#C45A38]"
                >
                  <Eye className="w-3.5 h-3.5 text-[#C45A38]" />
                  <span>Xem trước</span>
                </button>
                <button
                  type="button"
                  onClick={handleTestExport}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] text-xs font-medium hover:border-[#C45A38]"
                >
                  <Download className="w-3.5 h-3.5 text-[#C45A38]" />
                  <span>Tạo thử .docx</span>
                </button>
              </>
            )}
            <button
              type="button"
              disabled={saving || fields.length === 0}
              onClick={handleSaveTemplate}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C45A38] hover:bg-[#AE4D2E] disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Đang lưu...' : 'Lưu biểu mẫu'}</span>
            </button>
          </div>
        </div>

        {/* Step 1: Upload Word & Metadata */}
        <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-5 space-y-4">
          {studioMode === 'create' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-dashed border-[#D6CFC2] dark:border-[#3A352F] bg-[#FAF9F5] dark:bg-[#161514]">
              <div>
                <p className="text-sm font-medium text-[#231F1D] dark:text-[#F2EFE9]">
                  {filename ? `Đã tải: ${filename}` : 'Chọn tệp Word mẫu (.docx)'}
                </p>
                <p className="text-xs text-[#6E665F] dark:text-[#A0988F] mt-0.5">
                  Ví dụ trong file Word: Kính gửi {'{ông}'} {'{Nguyễn Văn A}'}, số tiền {'[so_tien]'}.
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx"
                onChange={handleScanFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={scanning}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C45A38] hover:bg-[#AE4D2E] disabled:opacity-60 text-white text-xs font-semibold shrink-0"
              >
                <Upload className="w-4 h-4" />
                <span>{scanning ? 'Đang quét thẻ...' : filename ? 'Đổi tệp khác' : 'Tải lên .docx'}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-[#5E5650] dark:text-[#C5BEB5] mb-1.5">
                Tên biểu mẫu <span className="text-[#C45A38]">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ví dụ: Giấy ủy quyền đại diện doanh nghiệp"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] text-sm focus:outline-none focus:border-[#C45A38]"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-[#5E5650] dark:text-[#C5BEB5] mb-1.5">
                Mô tả ngắn
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Dùng cho thủ tục thay đổi đăng ký kinh doanh..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] text-sm focus:outline-none focus:border-[#C45A38]"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-[#5E5650] dark:text-[#C5BEB5] mb-1.5">
                Thuộc bộ hồ sơ
              </label>
              <select
                value={bundleId}
                onChange={(e) => setBundleId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] text-sm focus:outline-none focus:border-[#C45A38]"
              >
                <option value="">Riêng (không thuộc bộ nào)</option>
                {bundles.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2 flex flex-col justify-end pt-6">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-[#231F1D] dark:text-[#F2EFE9]">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="w-4 h-4 accent-[#C45A38] rounded"
                />
                <span>Cho phép sử dụng</span>
              </label>
            </div>
          </div>
        </div>

        {/* Step 2: Attribute Mapping Table */}
        {fields.length > 0 && (
          <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl overflow-hidden">
            <div className="p-4 border-b border-[#EAE6DC] dark:border-[#2E2B27] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#231F1D] dark:text-[#F2EFE9]">
                  Bảng ánh xạ thuộc tính ({fields.length} thẻ nhận diện)
                </h3>
                <p className="text-xs text-[#6E665F] dark:text-[#A0988F] mt-0.5">
                  Thay dấu <code className="font-mono">-</code> ở cột <strong>Tên gọi ánh xạ</strong> thành nhãn rõ ràng để người dùng biết cần nhập gì.
                </p>
              </div>
              {unmappedCount > 0 && (
                <span className="text-xs font-medium text-[#C45A38] tabular-nums">
                  Còn {unmappedCount} thuộc tính chưa đặt tên gọi
                </span>
              )}
            </div>

            <div className="overflow-x-auto">
              <datalist id="admin-label-options">
                {labelOptions.map((label) => (
                  <option key={label} value={label} />
                ))}
              </datalist>
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-[#F7F5EE] dark:bg-[#24211E] border-b border-[#EAE6DC] dark:border-[#2E2B27] text-xs font-semibold text-[#5E5650] dark:text-[#B8B0A6]">
                    <th className="py-3 px-4 min-w-[220px]">Tên gọi ánh xạ</th>
                    <th className="py-3 px-4 min-w-[180px]">Thuộc tính</th>
                    <th className="py-3 px-4 min-w-[190px]">Kiểu dữ liệu</th>
                    <th className="py-3 px-4 min-w-[220px]">Ràng buộc & Tùy chọn</th>
                    <th className="py-3 px-4 w-36 text-right">Ngắt khoảng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE6DC] dark:divide-[#2E2B27]">
                  {fields.map((field, idx) => {
                    const isSectionStart = idx === 0 || field.sectionBreak;
                    const showExtra = expandedConstraintId === field.id;

                    return (
                      <FragmentRow
                        key={field.id}
                        field={field}
                        idx={idx}
                        isSectionStart={Boolean(isSectionStart)}
                        showExtra={showExtra}
                        moneyFields={moneyFields}
                        rootField={field.sameAsId ? fields.find((f) => f.id === field.sameAsId) : undefined}
                        sharedCount={fields.filter((f) => f.sameAsId === field.id).length}
                        onChangeLabel={(value) => changeLabel(field.id, value)}
                        onUnlink={() => unlinkField(field.id)}
                        onToggleExtra={() =>
                          setExpandedConstraintId(showExtra ? null : field.id)
                        }
                        onUpdate={(patch) => updateField(field.id, patch)}
                        onToggleBreak={() => toggleSectionBreak(idx)}
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Preview Modal */}
        {showPreviewModal && (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-[#FAF9F5] dark:bg-[#161514] rounded-2xl overflow-hidden border border-[#E6E2D8] dark:border-[#2E2B27] shadow-xl">
              <div className="px-5 py-3.5 border-b border-[#E6E2D8] dark:border-[#2E2B27] flex items-center justify-between bg-white dark:bg-[#1E1C1A]">
                <span className="text-sm font-semibold">Xem trước cấu trúc biểu mẫu</span>
                <button
                  type="button"
                  onClick={() => setShowPreviewModal(false)}
                  className="p-1.5 rounded-lg text-[#6E665F] hover:bg-[#F4F1EA] dark:hover:bg-[#2A2622]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 overflow-y-auto">
                <DocumentPreview
                  blocks={previewBlocks}
                  fields={fields}
                  values={sampleTestValues}
                  title="Xem trước với dữ liệu mẫu"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const matches = (t: TemplateSummary) =>
    !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q) || t.filename.toLowerCase().includes(q);
  const soloTemplates = templates.filter((t) => (!t.bundleId || !bundles.some((b) => b.id === t.bundleId)) && matches(t));
  const visibleBundles = bundles.filter(
    (b) => !q || b.name.toLowerCase().includes(q) || templates.some((t) => t.bundleId === b.id && matches(t))
  );
  const currentBundle = openBundleId ? bundles.find((b) => b.id === openBundleId) || null : null;
  const bundleTemplates = currentBundle ? templates.filter((t) => t.bundleId === currentBundle.id && matches(t)) : [];
  const dialogTemplate = dialog && 'id' in dialog ? templates.find((t) => t.id === dialog.id) : undefined;
  const dialogBundle = dialog && 'id' in dialog ? bundles.find((b) => b.id === dialog.id) : undefined;

  const CARD = 'bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl';
  const ACT_BTN =
    'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-xs font-medium transition-colors';

  const renderTemplateCard = (tpl: TemplateSummary) => (
    <div key={tpl.id} className={`${CARD} p-5 flex flex-col justify-between gap-4`}>
      <div>
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-semibold text-[#231F1D] dark:text-[#F2EFE9] line-clamp-2">{tpl.name}</h3>
          {!tpl.active && (
            <span className="shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#EFECE3] dark:bg-[#2A2622] text-[#6E665F] dark:text-[#A0988F]">
              Đang ẩn
            </span>
          )}
        </div>
        {tpl.description && (
          <p className="mt-1.5 text-xs text-[#6E665F] dark:text-[#A0988F] line-clamp-2 leading-relaxed">
            {tpl.description}
          </p>
        )}
      </div>
      <div>
        <div className="pt-3 border-t border-[#F0ECE2] dark:border-[#2A2622] flex items-center gap-2 text-xs text-[#6E665F] dark:text-[#A0988F] tabular-nums">
          <span>{tpl.fieldCount} trường dữ liệu</span>
          <span aria-hidden="true">·</span>
          <span>{tpl.runCount} lượt tạo</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <button type="button" onClick={() => void openEditStudio(tpl.id)} className={ACT_BTN}>
            <Edit3 className="w-3.5 h-3.5 text-[#C45A38]" />
            <span>Biên dịch</span>
          </button>
          <button type="button" onClick={() => openEditTemplate(tpl)} className={ACT_BTN}>
            <Pencil className="w-3.5 h-3.5" />
            <span>Chỉnh sửa</span>
          </button>
          <button
            type="button"
            onClick={() => setDialog({ kind: 'delTemplate', id: tpl.id })}
            className={`${ACT_BTN} hover:!border-red-500 hover:text-red-600`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Xóa</span>
          </button>
        </div>
      </div>
    </div>
  );

  const INPUT =
    'w-full px-3.5 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] text-sm focus:outline-none focus:border-[#C45A38]';
  const PRIMARY =
    'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#C45A38] hover:bg-[#AE4D2E] disabled:opacity-50 text-white text-sm font-semibold transition-colors';
  const OUTLINE =
    'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] hover:border-[#C45A38] text-sm font-medium transition-colors';

  return (
    <div className="space-y-6">
      {currentBundle ? (
        <div className={`${CARD} p-4 flex flex-wrap items-center justify-between gap-3`}>
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setOpenBundleId(null)}
              className="p-2 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-[#5E5650] dark:text-[#C5BEB5]"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <Layers className="w-4 h-4 text-[#C45A38] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#231F1D] dark:text-[#F2EFE9] truncate">{currentBundle.name}</h2>
              {currentBundle.description && (
                <p className="text-xs text-[#6E665F] dark:text-[#A0988F] truncate">{currentBundle.description}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => openEditBundle(currentBundle)} className={ACT_BTN}>
              <Pencil className="w-3.5 h-3.5" />
              <span>Chỉnh sửa hồ sơ</span>
            </button>
            <button
              type="button"
              onClick={() => setDialog({ kind: 'delBundle', id: currentBundle.id })}
              className={`${ACT_BTN} hover:!border-red-500 hover:text-red-600`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Xóa hồ sơ</span>
            </button>
            <button type="button" onClick={() => openCreateStudio(currentBundle.id)} className={PRIMARY}>
              <Plus className="w-4 h-4" />
              <span>Tạo mới biểu mẫu</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-4 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#8D837A] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm kiếm biểu mẫu pháp lý..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] text-sm focus:outline-none focus:border-[#C45A38]"
              />
            </div>
            <div className="text-xs text-[#6E665F] dark:text-[#A0988F] tabular-nums shrink-0">
              {templates.length} biểu mẫu · {bundles.length} hồ sơ
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={openNewBundle} className={OUTLINE}>
              <Layers className="w-4 h-4 text-[#C45A38]" />
              <span>Tạo mới hồ sơ</span>
            </button>
            <button type="button" onClick={openNewTemplate} className={PRIMARY}>
              <Plus className="w-4 h-4" />
              <span>Tạo mới biểu mẫu</span>
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className={`h-36 ${CARD} animate-pulse`} />
          ))}
        </div>
      ) : currentBundle ? (
        bundleTemplates.length === 0 ? (
          <div className={`${CARD} p-10 text-center`}>
            <FileCode2 className="w-9 h-9 text-[#C45A38] mx-auto mb-3 opacity-80" />
            <p className="text-sm font-medium text-[#231F1D] dark:text-[#F2EFE9]">Hồ sơ này chưa có biểu mẫu nào</p>
            <button type="button" onClick={() => openCreateStudio(currentBundle.id)} className={`${PRIMARY} mt-4`}>
              <Plus className="w-4 h-4" />
              <span>Tạo mới biểu mẫu</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">{bundleTemplates.map(renderTemplateCard)}</div>
        )
      ) : visibleBundles.length === 0 && soloTemplates.length === 0 ? (
        <div className={`${CARD} p-10 text-center`}>
          <FileCode2 className="w-9 h-9 text-[#C45A38] mx-auto mb-3 opacity-80" />
          <p className="text-sm font-medium text-[#231F1D] dark:text-[#F2EFE9]">
            {templates.length + bundles.length === 0 ? 'Chưa có biểu mẫu hay hồ sơ nào trong hệ thống' : 'Không tìm thấy kết quả phù hợp'}
          </p>
        </div>
      ) : (
        <>
          {visibleBundles.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[#231F1D] dark:text-[#F2EFE9]">Bộ hồ sơ</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visibleBundles.map((bundle) => {
                  const items = templates.filter((t) => t.bundleId === bundle.id);
                  return (
                    <div
                      key={bundle.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setOpenBundleId(bundle.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setOpenBundleId(bundle.id);
                      }}
                      className={`${CARD} hover:border-[#C45A38] dark:hover:border-[#D96B47] p-5 flex flex-col gap-3 cursor-pointer transition-colors`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Layers className="w-4 h-4 text-[#C45A38] mt-1 shrink-0" />
                          <div className="min-w-0">
                            <h3 className="text-base font-semibold text-[#231F1D] dark:text-[#F2EFE9]">{bundle.name}</h3>
                            {bundle.description && (
                              <p className="mt-1 text-xs text-[#6E665F] dark:text-[#A0988F] leading-relaxed">
                                {bundle.description}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            title="Chỉnh sửa hồ sơ"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditBundle(bundle);
                            }}
                            className="p-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-[#6E665F]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Xóa hồ sơ"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDialog({ kind: 'delBundle', id: bundle.id });
                            }}
                            className="p-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-red-500 text-[#6E665F] hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {items.length === 0 ? (
                          <div className="px-3 py-2.5 rounded-lg border border-dashed border-[#E6E2D8] dark:border-[#2E2B27] text-sm text-[#8D837A]">
                            Chưa có biểu mẫu
                          </div>
                        ) : (
                          items.map((tpl) => (
                            <div
                              key={tpl.id}
                              className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514]"
                            >
                              <span className="text-sm font-medium text-[#231F1D] dark:text-[#F2EFE9] line-clamp-1">
                                {tpl.name}
                              </span>
                              {!tpl.active && <span className="text-xs text-[#8D837A] shrink-0">Đang ẩn</span>}
                            </div>
                          ))
                        )}
                      </div>

                      <p className="pt-2 border-t border-[#F0ECE2] dark:border-[#2A2622] text-xs text-[#6E665F] dark:text-[#A0988F] tabular-nums">
                        {items.length} biểu mẫu
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {soloTemplates.length > 0 && (
            <section className="space-y-3">
              {visibleBundles.length > 0 && (
                <h2 className="text-sm font-semibold text-[#231F1D] dark:text-[#F2EFE9]">Biểu mẫu riêng</h2>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">{soloTemplates.map(renderTemplateCard)}</div>
            </section>
          )}
        </>
      )}

      {/* Hộp thoại */}
      {dialog && (dialog.kind === 'newBundle' || dialog.kind === 'editBundle') && (
        <Modal title={dialog.kind === 'newBundle' ? 'Tạo mới hồ sơ' : 'Chỉnh sửa hồ sơ'} onClose={() => setDialog(null)}>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium mb-1.5">
                Tên hồ sơ <span className="text-[#C45A38]">*</span>
              </label>
              <input
                type="text"
                autoFocus
                value={dName}
                onChange={(e) => setDName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitBundle();
                }}
                placeholder="Ví dụ: Bộ hồ sơ vay vốn"
                className={INPUT}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Mô tả ngắn</label>
              <input type="text" value={dDesc} onChange={(e) => setDDesc(e.target.value)} className={INPUT} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDialog(null)} className={OUTLINE}>
              Hủy
            </button>
            <button type="button" onClick={() => void submitBundle()} className={PRIMARY}>
              {dialog.kind === 'newBundle' ? 'Tạo hồ sơ' : 'Lưu'}
            </button>
          </div>
        </Modal>
      )}

      {dialog?.kind === 'newTemplate' && (
        <Modal title="Tạo mới biểu mẫu" onClose={() => setDialog(null)}>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['solo', 'Biểu mẫu riêng biệt'],
                ['bundle', 'Nằm trong hồ sơ'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setDPlacement(val)}
                className={`px-3 py-3 rounded-xl border text-sm font-medium transition-colors ${
                  dPlacement === val
                    ? 'border-[#C45A38] bg-[#F3E6DE] dark:bg-[#33211B] text-[#C45A38]'
                    : 'border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {dPlacement === 'bundle' && (
            <div>
              <label className="block text-xs font-medium mb-1.5">
                Chọn bộ hồ sơ <span className="text-[#C45A38]">*</span>
              </label>
              {bundles.length === 0 ? (
                <p className="text-xs text-[#C45A38]">Chưa có hồ sơ nào. Hãy bấm “Tạo mới hồ sơ” trước.</p>
              ) : (
                <select value={dBundleId} onChange={(e) => setDBundleId(e.target.value)} className={INPUT}>
                  <option value="">Chọn bộ hồ sơ...</option>
                  {bundles.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDialog(null)} className={OUTLINE}>
              Hủy
            </button>
            <button
              type="button"
              disabled={dPlacement === 'bundle' && !dBundleId}
              onClick={submitNewTemplate}
              className={PRIMARY}
            >
              Tiếp tục
            </button>
          </div>
        </Modal>
      )}

      {dialog?.kind === 'editTemplate' && (
        <Modal title="Chỉnh sửa biểu mẫu" onClose={() => setDialog(null)}>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium mb-1.5">
                Tên biểu mẫu <span className="text-[#C45A38]">*</span>
              </label>
              <input type="text" value={dName} onChange={(e) => setDName(e.target.value)} className={INPUT} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Mô tả ngắn</label>
              <input type="text" value={dDesc} onChange={(e) => setDDesc(e.target.value)} className={INPUT} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Vị trí</label>
              <select value={dBundleId} onChange={(e) => setDBundleId(e.target.value)} className={INPUT}>
                <option value="">Riêng biệt</option>
                {bundles.map((b) => (
                  <option key={b.id} value={b.id}>
                    Trong hồ sơ: {b.name}
                  </option>
                ))}
              </select>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium">
              <input
                type="checkbox"
                checked={dActive}
                onChange={(e) => setDActive(e.target.checked)}
                className="w-4 h-4 accent-[#C45A38] rounded"
              />
              <span>Cho phép sử dụng</span>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDialog(null)} className={OUTLINE}>
              Hủy
            </button>
            <button type="button" onClick={() => void submitEditTemplate()} className={PRIMARY}>
              Lưu
            </button>
          </div>
        </Modal>
      )}

      {dialog && (dialog.kind === 'delTemplate' || dialog.kind === 'delBundle') && (
        <Modal title={dialog.kind === 'delTemplate' ? 'Xóa biểu mẫu' : 'Xóa hồ sơ'} onClose={() => setDialog(null)}>
          <p className="text-sm">
            Xóa <strong>{dialog.kind === 'delTemplate' ? dialogTemplate?.name : dialogBundle?.name}</strong>?
            {dialog.kind === 'delBundle' && ' Các biểu mẫu bên trong không bị xóa, chỉ chuyển về dạng riêng.'}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDialog(null)} className={OUTLINE}>
              Hủy
            </button>
            <button
              type="button"
              onClick={() => void confirmDelete()}
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
            >
              Xóa
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

interface RowProps {
  field: TemplateField;
  idx: number;
  isSectionStart: boolean;
  showExtra: boolean;
  moneyFields: TemplateField[];
  /** Thuộc tính gốc mà vị trí này dùng chung dữ liệu (nếu có). */
  rootField?: TemplateField;
  /** Số vị trí khác đang dùng chung dữ liệu với thuộc tính này. */
  sharedCount: number;
  onChangeLabel: (value: string) => void;
  onUnlink: () => void;
  onToggleExtra: () => void;
  onUpdate: (patch: Partial<TemplateField>) => void;
  onToggleBreak: () => void;
}

function FragmentRow({
  field,
  idx,
  isSectionStart,
  showExtra,
  moneyFields,
  rootField,
  sharedCount,
  onChangeLabel,
  onUnlink,
  onToggleExtra,
  onUpdate,
  onToggleBreak,
}: RowProps) {
  const isLinked = Boolean(field.sameAsId);
  const isUnmapped = !isLinked && (!field.label.trim() || field.label.trim() === '-');

  return (
    <>
      {isSectionStart && (
        <tr className="bg-[#FAF6EE] dark:bg-[#23201C] border-t border-[#DED8CC] dark:border-[#342F2A]">
          <td colSpan={5} className="py-2 px-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#C45A38]">
                  Tên khối hiển thị:
                </span>
                <input
                  type="text"
                  value={field.sectionTitle || ''}
                  onChange={(e) => onUpdate({ sectionTitle: e.target.value })}
                  placeholder="Ví dụ: Thông tin Bên A"
                  className="px-2.5 py-1 rounded-lg border border-[#E2DACD] dark:border-[#38332E] bg-white dark:bg-[#191715] text-xs font-medium focus:outline-none focus:border-[#C45A38] w-60"
                />
              </div>
              {idx > 0 && (
                <button
                  type="button"
                  onClick={onToggleBreak}
                  className="text-xs text-[#6E665F] hover:text-red-600 inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Bỏ ngắt khoảng</span>
                </button>
              )}
            </div>
          </td>
        </tr>
      )}

      <tr className="hover:bg-[#FAF8F3] dark:hover:bg-[#24211D]">
        <td className="py-3 px-4 align-top">
          <input
            type="text"
            list="admin-label-options"
            value={field.label.trim() === '-' ? '' : field.label}
            onChange={(e) => onChangeLabel(e.target.value)}
            placeholder="-"
            className={`w-full px-3 py-1.5 rounded-lg border text-sm focus:outline-none ${
              isUnmapped
                ? 'border-amber-400/80 bg-amber-50/40 dark:bg-amber-950/20 focus:border-[#C45A38]'
                : isLinked
                  ? 'border-[#C45A38]/50 bg-[#F3E6DE]/50 dark:bg-[#33211B]/50 focus:border-[#C45A38]'
                  : 'border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] focus:border-[#C45A38]'
            }`}
          />
          {isLinked && (
            <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#C45A38]">
              <Link2 className="w-3 h-3" />
              <span>Dùng chung 1 ô nhập</span>
            </div>
          )}
          {!isLinked && sharedCount > 0 && (
            <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#C45A38] tabular-nums">
              <Link2 className="w-3 h-3" />
              <span>Dùng chung cho {sharedCount + 1} vị trí</span>
            </div>
          )}
        </td>

        <td className="py-3 px-4 align-top">
          <div className="font-mono text-xs bg-[#F4F1EA] dark:bg-[#262320] px-2.5 py-1.5 rounded-lg inline-block break-all max-w-[420px] max-h-24 overflow-y-auto">
            {field.token}
          </div>
          {field.context && (
            <div className="mt-1 text-[11px] text-[#6E665F] dark:text-[#A0988F] break-words">
              Vị trí: {field.context}
            </div>
          )}
          {field.occurrences > 1 && !field.seq && field.seq !== 0 && (
            <div className="mt-1 text-[11px] text-[#6E665F] dark:text-[#A0988F] tabular-nums">
              Lặp {field.occurrences} vị trí
            </div>
          )}
        </td>

        {isLinked ? (
          <td className="py-3 px-4 align-top text-xs text-[#6E665F] dark:text-[#A0988F]">
            Theo <span className="font-medium text-[#231F1D] dark:text-[#F2EFE9]">“{rootField?.label || field.label}”</span>
            {rootField && <div className="mt-0.5">{FIELD_TYPE_LABELS[rootField.type]}</div>}
          </td>
        ) : (
        <td className="py-3 px-4 align-top">
          <select
            value={field.type}
            onChange={(e) => onUpdate({ type: e.target.value as FieldDataType })}
            className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] text-xs font-medium focus:outline-none focus:border-[#C45A38]"
          >
            {(Object.keys(FIELD_TYPE_LABELS) as FieldDataType[]).map((t) => (
              <option key={t} value={t}>
                {FIELD_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </td>
        )}

        {isLinked ? (
          <td className="py-3 px-4 align-top">
            <div className="flex flex-wrap items-center gap-3">
              {(rootField?.type === 'text' || rootField?.type === 'money_words') && (
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <span className="text-[#6E665F]">Định dạng chữ</span>
                  <select
                    value={field.textTransform || 'none'}
                    onChange={(e) => onUpdate({ textTransform: e.target.value as TextTransform })}
                    className="px-2 py-1 rounded border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A]"
                  >
                    <option value="none">Giữ nguyên</option>
                    <option value="upper">VIẾT HOA TOÀN BỘ</option>
                    <option value="lower">viết thường toàn bộ</option>
                    <option value="title">Viết Hoa Chữ Cái Đầu</option>
                  </select>
                </label>
              )}
              <button
                type="button"
                onClick={onUnlink}
                className="text-xs font-medium text-[#C45A38] hover:underline"
              >
                Bỏ dùng chung
              </button>
            </div>
          </td>
        ) : (
        <td className="py-3 px-4 align-top">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={field.required}
                onChange={(e) => onUpdate({ required: e.target.checked })}
                className="accent-[#C45A38]"
              />
              <span>Bắt buộc</span>
            </label>

            <button
              type="button"
              onClick={onToggleExtra}
              className="text-xs font-medium text-[#C45A38] hover:underline"
            >
              {showExtra ? 'Thu gọn ràng buộc' : 'Cấu hình ràng buộc'}
            </button>
          </div>

          {showExtra && (
            <div className="mt-2.5 p-3 rounded-lg bg-[#FAF9F5] dark:bg-[#161514] border border-[#EAE6DC] dark:border-[#2E2B27] space-y-2.5 text-xs">
              <div>
                <label className="block text-[11px] text-[#6E665F] mb-1">Ví dụ gợi ý</label>
                <input
                  type="text"
                  value={field.example || ''}
                  onChange={(e) => onUpdate({ example: e.target.value })}
                  placeholder="Ví dụ hiển thị cho người dùng"
                  className="w-full px-2.5 py-1 rounded border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A]"
                />
              </div>

              {(field.type === 'number' || field.type === 'money' || field.type === 'percent' || field.type === 'text') && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#6E665F] mb-1">
                      {field.type === 'text' ? 'Độ dài tối thiểu' : 'Giá trị tối thiểu'}
                    </label>
                    <input
                      type="number"
                      value={field.min ?? ''}
                      onChange={(e) =>
                        onUpdate({ min: e.target.value === '' ? null : Number(e.target.value) })
                      }
                      className="w-full px-2 py-1 rounded border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6E665F] mb-1">
                      {field.type === 'text' ? 'Độ dài tối đa' : 'Giá trị tối đa'}
                    </label>
                    <input
                      type="number"
                      value={field.max ?? ''}
                      onChange={(e) =>
                        onUpdate({ max: e.target.value === '' ? null : Number(e.target.value) })
                      }
                      className="w-full px-2 py-1 rounded border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] font-mono"
                    />
                  </div>
                </div>
              )}

              {field.type === 'number' && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(field.integerOnly)}
                    onChange={(e) => onUpdate({ integerOnly: e.target.checked })}
                    className="accent-[#C45A38]"
                  />
                  <span>Chỉ cho phép số nguyên</span>
                </label>
              )}

              {field.type === 'money' && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(field.moneySuffix)}
                    onChange={(e) => onUpdate({ moneySuffix: e.target.checked })}
                    className="accent-[#C45A38]"
                  />
                  <span>Tự thêm chữ "đồng" sau số tiền khi xuất</span>
                </label>
              )}

              {field.type === 'money_words' && (
                <div>
                  <label className="block text-[11px] text-[#6E665F] mb-1">
                    Tự động đọc từ trường tiền
                  </label>
                  <select
                    value={field.linkedMoneyFieldId || ''}
                    onChange={(e) =>
                      onUpdate({ linkedMoneyFieldId: e.target.value || null })
                    }
                    className="w-full px-2 py-1 rounded border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A]"
                  >
                    <option value="">-- Nhập độc lập --</option>
                    {moneyFields.map((mf) => (
                      <option key={mf.id} value={mf.id}>
                        {mf.label && mf.label !== '-' ? mf.label : mf.token}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(field.type === 'text' || field.type === 'money_words') && (
                <div>
                  <label className="block text-[11px] text-[#6E665F] mb-1">Định dạng chữ</label>
                  <select
                    value={field.textTransform || 'none'}
                    onChange={(e) => onUpdate({ textTransform: e.target.value as TextTransform })}
                    className="w-full px-2 py-1 rounded border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A]"
                  >
                    <option value="none">Giữ nguyên</option>
                    <option value="upper">VIẾT HOA TOÀN BỘ</option>
                    <option value="lower">viết thường toàn bộ</option>
                    <option value="title">Viết Hoa Chữ Cái Đầu</option>
                  </select>
                </div>
              )}
            </div>
          )}
        </td>
        )}

        <td className="py-3 px-4 align-top text-right">
          {idx > 0 && !field.sectionBreak && (
            <button
              type="button"
              onClick={onToggleBreak}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-xs text-[#5E5650] dark:text-[#C5BEB5]"
            >
              <Scissors className="w-3 h-3" />
              <span>Ngắt khối</span>
            </button>
          )}
        </td>
      </tr>
    </>
  );
}
