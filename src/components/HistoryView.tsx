import { Download, FileArchive, FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { RunRecord } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

interface Props {
  isAdmin: boolean;
}

export function HistoryView({ isAdmin }: Props) {
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    apiFetch<RunRecord[]>('/api/runs')
      .then((data) => {
        if (mounted) setRuns(data);
      })
      .catch((err) => {
        if (mounted) setError(err instanceof Error ? err.message : 'Không tải được lịch sử.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((n) => (
          <div
            key={n}
            className="h-14 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] animate-pulse"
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

  if (runs.length === 0) {
    return (
      <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-10 text-center">
        <Download className="w-8 h-8 text-[#C45A38] mx-auto mb-3 opacity-80" />
        <p className="text-sm font-medium text-[#231F1D] dark:text-[#F2EFE9]">
          Chưa có lịch sử xuất hồ sơ nào
        </p>
        <p className="mt-1 text-xs text-[#6E665F] dark:text-[#A0988F]">
          Khi bạn xuất tệp Word hoặc gói ZIP từ một biểu mẫu, lượt xuất sẽ được ghi nhận tại đây.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-[#EAE6DC] dark:border-[#2E2B27] bg-[#F7F5EE] dark:bg-[#24211E] text-xs font-semibold text-[#5E5650] dark:text-[#B8B0A6]">
              <th className="py-3 px-4">Biểu mẫu</th>
              {isAdmin && <th className="py-3 px-4">Người thực hiện</th>}
              <th className="py-3 px-4 text-right">Số bộ hồ sơ</th>
              <th className="py-3 px-4">Định dạng</th>
              <th className="py-3 px-4 text-right">Thời gian</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE6DC] dark:divide-[#2E2B27]">
            {runs.map((run) => (
              <tr key={run.id} className="hover:bg-[#FAF8F3] dark:hover:bg-[#25221E] transition-colors">
                <td className="py-3 px-4 font-medium text-[#231F1D] dark:text-[#F2EFE9]">
                  {run.templateName || 'Biểu mẫu đã xóa'}
                </td>
                {isAdmin && (
                  <td className="py-3 px-4 text-[#5E5650] dark:text-[#C5BEB5]">{run.userName}</td>
                )}
                <td className="py-3 px-4 text-right font-mono tabular-nums text-[#231F1D] dark:text-[#F2EFE9]">
                  {run.rowCount}
                </td>
                <td className="py-3 px-4">
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase text-[#6E665F] dark:text-[#A0988F]">
                    {run.format === 'zip' ? (
                      <FileArchive className="w-3.5 h-3.5 text-[#C45A38]" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-[#C45A38]" />
                    )}
                    {run.format}
                  </span>
                </td>
                <td className="py-3 px-4 text-right text-xs tabular-nums text-[#6E665F] dark:text-[#A0988F]">
                  {new Date(run.createdAt).toLocaleString('vi-VN')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
