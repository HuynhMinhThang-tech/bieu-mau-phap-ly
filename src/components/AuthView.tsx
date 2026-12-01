import { CheckCircle2, FileText, Lock, Mail, Moon, Sun, User } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import type { UserRole } from '../../shared/types.ts';
import { apiFetch, setAuthToken } from '../lib/api.ts';

export interface AuthUser {
  id: string;
  displayName: string;
  email: string;
  role: UserRole;
}

interface Props {
  needsBootstrap: boolean;
  dark: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthView({ needsBootstrap, dark, onToggleTheme, onAuthenticated }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>(needsBootstrap ? 'register' : 'login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingSuccess, setPendingSuccess] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setPendingSuccess('');
    setLoading(true);

    try {
      if (mode === 'login') {
        const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await apiFetch<{
          approved: boolean;
          autoSignedIn?: boolean;
          token?: string;
          user?: AuthUser;
          message?: string;
        }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ displayName, email, password }),
        });
        if (res.autoSignedIn && res.token && res.user) {
          setAuthToken(res.token);
          onAuthenticated(res.user);
        } else {
          setPendingSuccess(
            res.message || 'Đăng ký thành công. Vui lòng chờ Quản trị viên duyệt tài khoản.'
          );
          setPassword('');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi xảy ra, vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F5] dark:bg-[#161514] text-[#231F1D] dark:text-[#F2EFE9] flex flex-col justify-between px-4 py-6 sm:px-6">
      <div className="w-full max-w-5xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#C45A38] flex items-center justify-center text-white">
            <FileText className="w-5 h-5" />
          </div>
          <span className="text-lg font-semibold tracking-tight">Biểu Mẫu Pháp Lý</span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] text-xs font-medium text-[#5E5650] dark:text-[#C5BEB5] hover:border-[#C45A38] transition-colors"
        >
          {dark ? <Moon className="w-4 h-4 text-[#D96B47]" /> : <Sun className="w-4 h-4 text-[#C45A38]" />}
          <span>{dark ? 'Giao diện Tối' : 'Giao diện Sáng'}</span>
        </button>
      </div>

      <div className="w-full max-w-md mx-auto my-auto py-8">
        <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-2xl p-6 sm:p-8 shadow-xs">
          <div className="mb-6">
            <h1 className="text-xl font-semibold tracking-tight text-[#231F1D] dark:text-[#F2EFE9]">
              {mode === 'login' ? 'Đăng nhập hệ thống' : 'Đăng ký tài khoản'}
            </h1>
            <p className="mt-1.5 text-sm text-[#6E665F] dark:text-[#A0988F]">
              {mode === 'login'
                ? 'Truy cập kho biểu mẫu pháp lý và tạo hồ sơ Word nhanh chóng.'
                : 'Điền thông tin bên dưới để gửi yêu cầu kích hoạt tới Quản trị viên.'}
            </p>
          </div>

          {needsBootstrap && (
            <div className="mb-5 rounded-xl bg-[#F3E6DE] dark:bg-[#35221B] border border-[#E3C6B8] dark:border-[#523428] px-4 py-3 text-xs text-[#8D391F] dark:text-[#F2A78D]">
              Hệ thống mới khởi tạo. Tài khoản đầu tiên đăng ký sẽ tự động được cấp quyền{' '}
              <strong>Quản trị viên</strong>.
            </div>
          )}

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F4F1EA] dark:bg-[#262320] mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2 text-sm font-medium rounded-lg transition-colors ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#1E1C1A] text-[#231F1D] dark:text-[#F2EFE9] shadow-xs'
                  : 'text-[#6E665F] dark:text-[#A0988F] hover:text-[#231F1D] dark:hover:text-white'
              }`}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`py-2 text-sm font-medium rounded-lg transition-colors ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#1E1C1A] text-[#231F1D] dark:text-[#F2EFE9] shadow-xs'
                  : 'text-[#6E665F] dark:text-[#A0988F] hover:text-[#231F1D] dark:hover:text-white'
              }`}
            >
              Đăng ký
            </button>
          </div>

          {pendingSuccess && (
            <div className="mb-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <span>{pendingSuccess}</span>
            </div>
          )}

          {error && (
            <div className="mb-5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 px-4 py-3 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-[#5E5650] dark:text-[#C5BEB5] mb-1.5">
                  Tên hiển thị
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#8D837A] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={50}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ví dụ: Thắng Huỳnh"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] text-sm focus:outline-none focus:border-[#C45A38]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#5E5650] dark:text-[#C5BEB5] mb-1.5">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#8D837A] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ten@congty.vn"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] text-sm focus:outline-none focus:border-[#C45A38]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5E5650] dark:text-[#C5BEB5] mb-1.5">
                Mật khẩu
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8D837A] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Ít nhất 6 ký tự"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] text-sm focus:outline-none focus:border-[#C45A38]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-[#C45A38] hover:bg-[#AE4D2E] disabled:opacity-60 text-white text-sm font-semibold transition-colors mt-2"
            >
              {loading
                ? 'Đang xử lý...'
                : mode === 'login'
                ? 'Đăng nhập'
                : 'Gửi đăng ký'}
            </button>
          </form>
        </div>
      </div>

      <div className="text-center text-xs text-[#8D837A] dark:text-[#787068]">
        Biểu Mẫu Pháp Lý · Hỗ trợ soạn thảo hồ sơ Word chuẩn định dạng
      </div>
    </div>
  );
}
