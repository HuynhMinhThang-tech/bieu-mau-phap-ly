import {
  CheckCircle2,
  FileCode2,
  FileText,
  History,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { UserRecord } from '../shared/types.ts';
import { AdminTemplatesView } from './components/AdminTemplatesView.tsx';
import { AdminUsersView } from './components/AdminUsersView.tsx';
import { type AuthUser, AuthView } from './components/AuthView.tsx';
import { FormWorkspaceView } from './components/FormWorkspaceView.tsx';
import { FormsLibraryView } from './components/FormsLibraryView.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { apiFetch, setAuthToken } from './lib/api.ts';

type NavTab = 'forms' | 'history' | 'admin-templates' | 'admin-users';

interface ToastMessage {
  id: number;
  type: 'success' | 'error';
  text: string;
}

function getTimeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Chào buổi sáng';
  if (h < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}

export default function App() {
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bmpl_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [checkingSession, setCheckingSession] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('forms');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [openBundleId, setOpenBundleId] = useState<string | null>(null);
  const [pendingUserCount, setPendingUserCount] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('bmpl_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [dark]);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshBootstrapAndSession = useCallback(async () => {
    setCheckingSession(true);
    try {
      const sys = await apiFetch<{ needsBootstrap: boolean }>('/api/system/info');
      setNeedsBootstrap(sys.needsBootstrap);
    } catch {
      // ignore
    }

    try {
      const me = await apiFetch<{ user: AuthUser }>('/api/auth/me');
      setUser(me.user);
    } catch {
      setUser(null);
    } finally {
      setCheckingSession(false);
    }
  }, []);

  useEffect(() => {
    void refreshBootstrapAndSession();
  }, [refreshBootstrapAndSession]);

  useEffect(() => {
    if (user?.role === 'admin') {
      apiFetch<UserRecord[]>('/api/admin/users')
        .then((list) => setPendingUserCount(list.filter((u) => u.status === 'pending').length))
        .catch(() => {});
    } else {
      setPendingUserCount(0);
    }
  }, [user]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setSelectedTemplateId(null);
    setOpenBundleId(null);
    setActiveTab('forms');
    void refreshBootstrapAndSession();
  };

  const handleNavClick = (tab: NavTab) => {
    setActiveTab(tab);
    setSelectedTemplateId(null);
    setOpenBundleId(null);
    setMobileMenuOpen(false);
  };

  const pageTitle = (() => {
    if (activeTab === 'forms') return selectedTemplateId ? 'Soạn thảo biểu mẫu' : 'Hồ sơ biểu mẫu';
    if (activeTab === 'history') return 'Lịch sử xuất file';
    if (activeTab === 'admin-templates') return 'Quản lý biểu mẫu và bộ hồ sơ';
    if (activeTab === 'admin-users') return 'Người dùng';
    return 'Hồ sơ biểu mẫu';
  })();

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#FAF9F5] dark:bg-[#161514] flex items-center justify-center">
        <div className="text-sm text-[#6E665F] dark:text-[#A0988F]">Đang tải hệ thống...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthView
          needsBootstrap={needsBootstrap}
          dark={dark}
          onToggleTheme={() => setDark((d) => !d)}
          onAuthenticated={(u) => {
            setUser(u);
            setNeedsBootstrap(false);
            setActiveTab('forms');
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  const isAdmin = user.role === 'admin';

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: typeof FileText;
    adminOnly?: boolean;
    count?: number;
  }> = [
    { id: 'forms', label: 'Hồ sơ biểu mẫu', icon: FileText },
    { id: 'history', label: 'Lịch sử xuất file', icon: History },
    ...(isAdmin
      ? [
          { id: 'admin-templates' as const, label: 'Quản lý biểu mẫu và bộ hồ sơ', icon: FileCode2, adminOnly: true },
          {
            id: 'admin-users' as const,
            label: 'Người dùng',
            icon: Users,
            adminOnly: true,
            count: pendingUserCount > 0 ? pendingUserCount : undefined,
          },
        ]
      : []),
  ];

  const renderSidebarContent = (isMobileDrawer: boolean) => {
    const collapsed = !isMobileDrawer && sidebarCollapsed;

    return (
      <div className="h-full flex flex-col justify-between bg-[#F7F5EE] dark:bg-[#1B1917] border-r border-[#E6E2D8] dark:border-[#2E2B27] select-none">
        <div>
          {/* Brand Header */}
          <div className="h-16 px-4 flex items-center justify-between gap-2 border-b border-[#EAE6DC]/70 dark:border-[#2A2622]">
            {!collapsed && (
              <span className="text-[17px] font-semibold tracking-tight text-[#231F1D] dark:text-[#F2EFE9] truncate">
                Biểu Mẫu Pháp Lý
              </span>
            )}
            {isMobileDrawer ? (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-[#6E665F] hover:bg-[#ECE8DD] dark:hover:bg-[#272420]"
                aria-label="Đóng menu"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                className="p-1.5 rounded-lg border border-[#E2DDD2] dark:border-[#2E2B27] bg-white/70 dark:bg-[#24211D] text-[#6E665F] dark:text-[#A0988F] hover:text-[#231F1D] dark:hover:text-white transition-colors mx-auto"
                title={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
              >
                {collapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>
            )}
          </div>

          {/* Navigation Links */}
          <nav className="p-3 space-y-1">
            {navItems.map((item, idx) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const showAdminDivider = item.adminOnly && idx > 0 && !navItems[idx - 1].adminOnly;

              return (
                <div key={item.id}>
                  {showAdminDivider && (
                    <div className="my-3 pt-3 border-t border-[#E6E2D8] dark:border-[#2E2B27]">
                      {!collapsed && (
                        <div className="px-3 pb-1.5 text-[11px] font-semibold text-[#8D837A] dark:text-[#7F766D]">
                          Quản trị
                        </div>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    title={collapsed ? item.label : undefined}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-sm transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#F3E6DE] dark:bg-[#33211B] text-[#C45A38] dark:text-[#EE9476] font-medium'
                        : 'text-[#5E5650] dark:text-[#B8B0A6] hover:bg-[#EFECE3] dark:hover:bg-[#25221E] hover:text-[#231F1D] dark:hover:text-[#F2EFE9]'
                    }`}
                  >
                    <span className={`flex items-center gap-3 ${collapsed ? 'mx-auto' : ''}`}>
                      <Icon className="w-[18px] h-[18px] shrink-0" />
                      {!collapsed && <span>{item.label}</span>}
                    </span>
                    {!collapsed && item.count !== undefined && (
                      <span className="text-xs font-mono tabular-nums text-[#C45A38] font-semibold">
                        {item.count}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer: PWA Install + Theme Toggle */}
        <div className="p-3 space-y-2 border-t border-[#EAE6DC]/70 dark:border-[#2A2622]">
          <PWAInstallButton collapsed={collapsed} />

          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            title={dark ? 'Chuyển sang Giao diện Sáng' : 'Chuyển sang Giao diện Tối'}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#211F1C] text-xs font-medium text-[#231F1D] dark:text-[#F2EFE9] hover:border-[#C45A38] transition-colors whitespace-nowrap"
          >
            {!collapsed && <span>{dark ? 'Giao diện Tối' : 'Giao diện Sáng'}</span>}
            {dark ? (
              <Moon className={`w-4 h-4 text-[#D96B47] shrink-0 ${collapsed ? 'mx-auto' : ''}`} />
            ) : (
              <Sun className={`w-4 h-4 text-[#C45A38] shrink-0 ${collapsed ? 'mx-auto' : ''}`} />
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#FAF9F5] dark:bg-[#161514] text-[#231F1D] dark:text-[#F2EFE9] flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-68 max-w-[82vw] h-full">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar matching reference screenshot */}
        <header className="sticky top-0 z-20 h-16 px-4 sm:px-6 bg-[#FAF9F5]/95 dark:bg-[#161514]/95 backdrop-blur-md border-b border-[#EAE6DC] dark:border-[#2A2622] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 -ml-1 rounded-lg text-[#5E5650] dark:text-[#C5BEB5] hover:bg-[#EFECE3] dark:hover:bg-[#25221E]"
              aria-label="Mở menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[#231F1D] dark:text-[#F2EFE9] truncate">
              {pageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 text-sm text-[#5E5650] dark:text-[#B8B0A6]">
              {dark ? (
                <Moon className="w-4 h-4 text-[#D96B47]" />
              ) : (
                <Sun className="w-4 h-4 text-[#C45A38]" />
              )}
              <span>{getTimeGreeting()},</span>
              <span className="font-semibold text-[#231F1D] dark:text-[#F2EFE9] max-w-[160px] truncate">
                {user.displayName}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2E2B27] bg-white dark:bg-[#211F1C] hover:bg-[#FDF4F2] dark:hover:bg-[#2E1F1C] text-xs sm:text-sm font-medium text-[#B84A32] dark:text-[#F08C74] transition-colors whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {activeTab === 'forms' &&
            (selectedTemplateId ? (
              <FormWorkspaceView
                templateId={selectedTemplateId}
                onBack={() => setSelectedTemplateId(null)}
                onFinished={() => {
                  // Xuất xong: đóng màn nhập, quay về màn hình chính (kể cả khi mở từ trong một bộ hồ sơ).
                  setSelectedTemplateId(null);
                  setOpenBundleId(null);
                }}
                onNotify={notify}
              />
            ) : (
              <FormsLibraryView
                onSelectTemplate={(id) => setSelectedTemplateId(id)}
                openBundleId={openBundleId}
                onOpenBundle={setOpenBundleId}
                isAdmin={isAdmin}
                onGoAdminTemplates={() => handleNavClick('admin-templates')}
              />
            ))}

          {activeTab === 'history' && <HistoryView isAdmin={isAdmin} />}

          {activeTab === 'admin-templates' && isAdmin && (
            <AdminTemplatesView onNotify={notify} />
          )}

          {activeTab === 'admin-users' && isAdmin && (
            <AdminUsersView
              currentUserId={user.id}
              onNotify={notify}
              onPendingCountChange={setPendingUserCount}
            />
          )}
        </main>
      </div>

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full px-4 sm:px-0 pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-xs font-medium ${
                t.type === 'success'
                  ? 'bg-white dark:bg-[#1E1C1A] border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-white dark:bg-[#1E1C1A] border-red-300 dark:border-red-800 text-red-700 dark:text-red-300'
              }`}
            >
              <CheckCircle2
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  t.type === 'success' ? 'text-emerald-600' : 'text-red-500'
                }`}
              />
              <span className="flex-1">{t.text}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                className="text-[#8D837A] hover:text-[#231F1D]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
