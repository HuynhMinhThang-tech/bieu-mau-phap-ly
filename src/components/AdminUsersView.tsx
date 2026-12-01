import { Check, KeyRound, Search, Shield, ShieldOff, Trash2, Users, X } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import type { UserRecord, UserRole } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

interface Props {
  currentUserId: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onPendingCountChange?: (count: number) => void;
}

export function AdminUsersView({ currentUserId, onNotify, onPendingCountChange }: Props) {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'admin'>('all');
  const [search, setSearch] = useState('');
  const [confirmRoleId, setConfirmRoleId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<UserRecord | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetting, setResetting] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const list = await apiFetch<UserRecord[]>('/api/admin/users');
      setUsers(list);
      onPendingCountChange?.(list.filter((u) => u.status === 'pending').length);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Không tải được danh sách người dùng.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === 'pending' && u.status !== 'pending') return false;
      if (filter === 'approved' && u.status !== 'approved') return false;
      if (filter === 'admin' && u.role !== 'admin') return false;
      if (q && !u.displayName.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [users, filter, search]);

  const pendingCount = useMemo(() => users.filter((u) => u.status === 'pending').length, [users]);

  const handleApprove = async (user: UserRecord) => {
    try {
      await apiFetch(`/api/admin/users/${user.id}/approve`, { method: 'POST' });
      onNotify('success', `Đã duyệt kích hoạt tài khoản ${user.displayName}.`);
      await loadUsers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Duyệt thất bại.');
    }
  };

  const handleApproveAsAdmin = async (user: UserRecord) => {
    try {
      await apiFetch(`/api/admin/users/${user.id}/approve`, { method: 'POST' });
      await apiFetch(`/api/admin/users/${user.id}/role`, {
        method: 'POST',
        body: JSON.stringify({ role: 'admin' }),
      });
      onNotify('success', `Đã duyệt và cấp quyền Quản trị cho ${user.displayName}.`);
      await loadUsers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Duyệt và cấp quyền thất bại.');
      await loadUsers();
    }
  };

  const handleChangeRole = async (user: UserRecord, nextRole: UserRole) => {
    try {
      await apiFetch(`/api/admin/users/${user.id}/role`, {
        method: 'POST',
        body: JSON.stringify({ role: nextRole }),
      });
      setConfirmRoleId(null);
      onNotify(
        'success',
        nextRole === 'admin'
          ? `Đã cấp quyền Quản trị cho ${user.displayName}.`
          : `Đã chuyển ${user.displayName} về Người dùng thường.`
      );
      await loadUsers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Đổi quyền thất bại.');
    }
  };

  const handleDelete = async (user: UserRecord) => {
    try {
      await apiFetch(`/api/admin/users/${user.id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      onNotify('success', `Đã xóa tài khoản ${user.displayName}.`);
      await loadUsers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Xóa tài khoản thất bại.');
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetting(true);
    try {
      await apiFetch(`/api/admin/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      });
      onNotify('success', `Đã đặt lại mật khẩu cho ${resetTarget.displayName}.`);
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Đặt lại mật khẩu thất bại.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#EFECE3] dark:bg-[#24211E] self-start">
          {[
            { id: 'all', label: `Tất cả (${users.length})` },
            { id: 'pending', label: `Chờ duyệt (${pendingCount})` },
            { id: 'approved', label: 'Đã duyệt' },
            { id: 'admin', label: 'Quản trị viên' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id as typeof filter)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white dark:bg-[#1E1C1A] text-[#231F1D] dark:text-[#F2EFE9] shadow-xs'
                  : 'text-[#5E5650] dark:text-[#A0988F] hover:text-[#231F1D] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#8D837A] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên hoặc email..."
            className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#1E1C1A] text-sm focus:outline-none focus:border-[#C45A38]"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-16 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl p-10 text-center">
          <Users className="w-8 h-8 text-[#C45A38] mx-auto mb-3 opacity-80" />
          <p className="text-sm font-medium">Không có tài khoản nào trong mục này</p>
        </div>
      ) : (
        <div className="bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F7F5EE] dark:bg-[#24211E] border-b border-[#EAE6DC] dark:border-[#2E2B27] text-xs font-semibold text-[#5E5650] dark:text-[#B8B0A6]">
                  <th className="py-3 px-4">Người dùng</th>
                  <th className="py-3 px-4">Vai trò</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4">Ngày đăng ký</th>
                  <th className="py-3 px-4 text-right">Quản trị</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE6DC] dark:divide-[#2E2B27]">
                {filtered.map((user) => {
                  const isSelf = user.id === currentUserId;
                  return (
                    <tr key={user.id} className="hover:bg-[#FAF8F3] dark:hover:bg-[#25221E] transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-[#231F1D] dark:text-[#F2EFE9]">
                          {user.displayName}
                          {isSelf && (
                            <span className="ml-2 text-xs font-normal text-[#C45A38]">(Bạn)</span>
                          )}
                        </div>
                        <div className="text-xs text-[#6E665F] dark:text-[#A0988F]">{user.email}</div>
                      </td>

                      <td className="py-3.5 px-4 text-xs font-medium">
                        {user.role === 'admin' ? (
                          <span className="text-[#C45A38]">Quản trị viên</span>
                        ) : (
                          <span className="text-[#5E5650] dark:text-[#C5BEB5]">Người dùng</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-xs font-medium">
                        {user.status === 'approved' ? (
                          <span className="text-emerald-700 dark:text-emerald-400">Đã duyệt</span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">Chờ duyệt</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-xs tabular-nums text-[#6E665F] dark:text-[#A0988F]">
                        {new Date(user.createdAt).toLocaleDateString('vi-VN')}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {user.status === 'pending' && (
                            <>
                            <button
                              type="button"
                              onClick={() => void handleApprove(user)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C45A38] hover:bg-[#AE4D2E] text-white text-xs font-semibold"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Duyệt</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleApproveAsAdmin(user)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#C45A38] text-[#C45A38] hover:bg-[#F3E6DE] dark:hover:bg-[#33211B] text-xs font-semibold"
                            >
                              <Shield className="w-3.5 h-3.5" />
                              <span>Duyệt và cấp Admin</span>
                            </button>
                            </>
                          )}

                          {!isSelf && user.status === 'approved' && (
                            confirmRoleId === user.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleChangeRole(user, user.role === 'admin' ? 'user' : 'admin')
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-[#231F1D] dark:bg-[#F2EFE9] text-white dark:text-[#161514] text-xs font-medium"
                                >
                                  {user.role === 'admin' ? 'Xác nhận gỡ' : 'Xác nhận cấp'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRoleId(null)}
                                  className="px-2 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] text-xs"
                                >
                                  Hủy
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRoleId(user.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-xs font-medium"
                              >
                                {user.role === 'admin' ? (
                                  <>
                                    <ShieldOff className="w-3.5 h-3.5 text-[#6E665F]" />
                                    <span>Gỡ Admin</span>
                                  </>
                                ) : (
                                  <>
                                    <Shield className="w-3.5 h-3.5 text-[#C45A38]" />
                                    <span>Cấp Admin</span>
                                  </>
                                )}
                              </button>
                            )
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(user);
                              setNewPassword('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-[#C45A38] text-xs font-medium"
                            title="Đặt lại mật khẩu"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Đổi mật khẩu</span>
                          </button>

                          {!isSelf && (
                            confirmDeleteId === user.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(user)}
                                  className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium"
                                >
                                  Xác nhận xóa
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] text-xs"
                                >
                                  Hủy
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(user.id)}
                                className="p-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2E2B27] hover:border-red-500 text-[#6E665F] hover:text-red-600"
                                title="Xóa tài khoản"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-[#1E1C1A] border border-[#E6E2D8] dark:border-[#2E2B27] rounded-2xl p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Đặt lại mật khẩu</h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1.5 rounded-lg text-[#6E665F]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#6E665F] dark:text-[#A0988F] mb-4">
              Nhập mật khẩu mới cho tài khoản <strong>{resetTarget.displayName}</strong> ({resetTarget.email}).
            </p>
            <form onSubmit={handleResetPassword} className="space-y-4">
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mật khẩu mới (tối thiểu 6 ký tự)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-[#FAF9F5] dark:bg-[#161514] text-sm focus:outline-none focus:border-[#C45A38]"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] text-xs font-medium"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="px-4 py-2 rounded-xl bg-[#C45A38] hover:bg-[#AE4D2E] disabled:opacity-60 text-white text-xs font-semibold"
                >
                  {resetting ? 'Đang cập nhật...' : 'Xác nhận đặt lại'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
