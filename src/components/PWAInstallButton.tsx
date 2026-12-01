import { Download, Share, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface Props {
  collapsed?: boolean;
}

export function PWAInstallButton({ collapsed = false }: Props) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;
  if (!isInstallable && !isIOS) return null;

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="Cài đặt ứng dụng lên thiết bị"
        className="w-full flex items-center justify-center gap-2.5 px-3 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#211F1C] text-xs font-medium text-[#231F1D] dark:text-[#F2EFE9] hover:border-[#C45A38] transition-colors whitespace-nowrap"
      >
        <Download className="w-4 h-4 text-[#C45A38] shrink-0" />
        {!collapsed && <span>{isIOS ? 'Cài lên iPhone / iPad' : 'Cài đặt ứng dụng'}</span>}
      </button>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#231F1D] dark:text-[#F2EFE9]">
                Cài đặt trên iPhone / iPad
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 rounded-lg text-[#6E665F] hover:bg-[#F3EFE6] dark:hover:bg-[#2A2622]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-4 space-y-2.5 text-sm text-[#5E5650] dark:text-[#C5BEB5]">
              <p className="flex items-center gap-2">
                <span className="font-semibold text-[#C45A38]">1.</span>
                <span>
                  Chạm nút <strong className="inline-flex items-center gap-1"><Share className="w-3.5 h-3.5" /> Chia sẻ</strong> trên thanh Safari.
                </span>
              </p>
              <p>
                <span className="font-semibold text-[#C45A38] mr-2">2.</span>
                Cuộn xuống và chọn <strong>Thêm vào Màn hình chính</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full py-2.5 rounded-lg bg-[#C45A38] hover:bg-[#AE4D2E] text-white text-sm font-medium transition-colors"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
}
