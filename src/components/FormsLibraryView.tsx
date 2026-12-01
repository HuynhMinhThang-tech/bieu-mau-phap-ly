import { ArrowLeft, ArrowRight, FileText, Layers, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { BundleSummary, TemplateSummary } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

interface Props {
  onSelectTemplate: (id: string) => void;
  /** Bộ hồ sơ đang mở (màn bên trong); null = màn hình chính. Giữ ở App để quay lại từ màn nhập vẫn đúng chỗ. */
  openBundleId: string | null;
  onOpenBundle: (id: string | null) => void;
  isAdmin: boolean;
  onGoAdminTemplates?: () => void;
}

function TemplateCard({ tpl, onSelect }: { tpl: TemplateSummary; onSelect: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(tpl.id)}
      className="group text-left bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] dark:hover:border-[#D96B47] rounded-xl p-5 transition-colors flex flex-col justify-between gap-4"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-semibold text-[#231F1D] dark:text-[#F2EFE9] group-hover:text-[#C45A38] transition-colors line-clamp-2">
            {tpl.name}
          </h3>
          <ArrowRight className="w-4 h-4 text-[#8D837A] group-hover:text-[#C45A38] group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
        </div>
        {tpl.description && (
          <p className="mt-1.5 text-xs text-[#6E665F] dark:text-[#A0988F] line-clamp-2 leading-relaxed">
            {tpl.description}
          </p>
        )}
      </div>

      <div className="pt-3 border-t border-[#F0ECE2] dark:border-[#2A2622] flex items-center gap-2 text-xs text-[#6E665F] dark:text-[#A0988F] tabular-nums">
        <span>{tpl.fieldCount} trường dữ liệu</span>
        <span aria-hidden="true">·</span>
        <span>{tpl.runCount} lượt tạo</span>
      </div>
    </button>
  );
}

export function FormsLibraryView({ onSelectTemplate, openBundleId, onOpenBundle, isAdmin, onGoAdminTemplates }: Props) {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [bundles, setBundles] = useState<BundleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    Promise.all([
      apiFetch<TemplateSummary[]>('/api/templates'),
      apiFetch<BundleSummary[]>('/api/bundles').catch(() => [] as BundleSummary[]),
    ])
      .then(([tpls, bnds]) => {
        if (!mounted) return;
        setTemplates(tpls);
        setBundles(bnds);
      })
      .catch((err) => {
        if (mounted) setError(err instanceof Error ? err.message : 'Không tải được danh sách biểu mẫu.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.filename.toLowerCase().includes(q) ||
        (t.bundleName || '').toLowerCase().includes(q)
    );
  }, [templates, search]);

  const bundleGroups = useMemo(
    () =>
      bundles
        .map((bundle) => ({ bundle, items: filtered.filter((t) => t.bundleId === bundle.id) }))
        .filter((g) => g.items.length > 0),
    [bundles, filtered]
  );

  const soloTemplates = useMemo(
    () => filtered.filter((t) => !t.bundleId || !bundles.some((b) => b.id === t.bundleId)),
    [filtered, bundles]
  );

  if (loading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-36 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 p-4 text-sm text-red-700 dark:text-red-300">
        {error}
      </div>
    );
  }

  // Màn bên trong một bộ hồ sơ: liệt kê các biểu mẫu của bộ.
  const openBundle = openBundleId ? bundles.find((b) => b.id === openBundleId) : undefined;
  if (openBundle) {
    const items = templates.filter((t) => t.bundleId === openBundle.id);
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => onOpenBundle(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6E665F] dark:text-[#A0988F] hover:text-[#C45A38] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại Hồ sơ biểu mẫu</span>
        </button>

        <div className="flex items-start gap-3">
          <Layers className="w-5 h-5 text-[#C45A38] mt-1 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[#231F1D] dark:text-[#F2EFE9]">{openBundle.name}</h2>
            {openBundle.description && (
              <p className="mt-1 text-sm text-[#6E665F] dark:text-[#A0988F] leading-relaxed">{openBundle.description}</p>
            )}
            <p className="mt-1 text-xs text-[#6E665F] dark:text-[#A0988F] tabular-nums">
              {items.length} biểu mẫu · dùng riêng từng biểu mẫu, không cần dùng cả bộ
            </p>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-10 text-center text-sm text-[#6E665F] dark:text-[#A0988F]">
            Bộ hồ sơ này chưa có biểu mẫu nào khả dụng.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((tpl) => (
              <TemplateCard key={tpl.id} tpl={tpl} onSelect={onSelectTemplate} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
        <div className="text-xs text-[#6E665F] dark:text-[#A0988F] tabular-nums">
          {filtered.length} biểu mẫu khả dụng
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-10 text-center">
          <FileText className="w-9 h-9 text-[#C45A38] mx-auto mb-3 opacity-80" />
          <p className="text-sm font-medium text-[#231F1D] dark:text-[#F2EFE9]">
            {templates.length === 0
              ? 'Chưa có biểu mẫu nào được phát hành'
              : 'Không tìm thấy biểu mẫu phù hợp'}
          </p>
          <p className="mt-1 text-xs text-[#6E665F] dark:text-[#A0988F] max-w-md mx-auto">
            {templates.length === 0
              ? 'Quản trị viên cần tải tệp Word (.docx) chứa thẻ {thuộc_tính} hoặc [thuộc_tính] lên và biên dịch ánh xạ trường.'
              : 'Thử từ khóa tìm kiếm khác.'}
          </p>
          {templates.length === 0 && isAdmin && onGoAdminTemplates && (
            <button
              type="button"
              onClick={onGoAdminTemplates}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#C45A38] hover:bg-[#AE4D2E] text-white text-xs font-semibold transition-colors"
            >
              Đi tới Biên dịch biểu mẫu
            </button>
          )}
        </div>
      ) : (
        <>
          {bundleGroups.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[#231F1D] dark:text-[#F2EFE9]">Bộ hồ sơ</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {bundleGroups.map(({ bundle, items }) => (
                  <button
                    key={bundle.id}
                    type="button"
                    onClick={() => onOpenBundle(bundle.id)}
                    className="group text-left bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] dark:hover:border-[#D96B47] rounded-xl p-5 transition-colors flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Layers className="w-4 h-4 text-[#C45A38] mt-1 shrink-0" />
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-[#231F1D] dark:text-[#F2EFE9] group-hover:text-[#C45A38] transition-colors line-clamp-2">
                            {bundle.name}
                          </h3>
                          {bundle.description && (
                            <p className="mt-1 text-xs text-[#6E665F] dark:text-[#A0988F] line-clamp-2 leading-relaxed">
                              {bundle.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#8D837A] group-hover:text-[#C45A38] group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
                    </div>

                    <p className="pt-3 border-t border-[#F0ECE2] dark:border-[#2A2622] text-xs text-[#6E665F] dark:text-[#A0988F] tabular-nums">
                      {items.length} biểu mẫu
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {soloTemplates.length > 0 && (
            <section className="space-y-3">
              {bundleGroups.length > 0 && (
                <h2 className="text-sm font-semibold text-[#231F1D] dark:text-[#F2EFE9]">Biểu mẫu riêng</h2>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {soloTemplates.map((tpl) => (
                  <TemplateCard key={tpl.id} tpl={tpl} onSelect={onSelectTemplate} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
