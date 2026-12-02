import React, { useState, useEffect, useRef } from 'react';
import { User, UserRole } from '../types';
import { DUELogo } from './DUELogo';
import { TELEGRAM_BOT_DISPLAY_NAME, TELEGRAM_BOT_LINK } from '../lib/telegramRoomQr';
import { 
  Camera, 
  LogOut, 
  Bell, 
  Download, 
  Menu,
  Bot, 
  Send,
  Palette,
  Check
} from 'lucide-react';

export type HeaderTheme = 'white' | 'blue' | 'sky';

interface HeaderProps {
  currentUser: User | null;
  onLogout: () => void;
  onOpenQuickScan: () => void;
  toastCount?: number;
  onTriggerTestToast?: () => void;
  onOpenAdminProfile?: () => void;
  isInstallable?: boolean;
  onInstallApp?: () => void;
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  onOpenChatbot?: () => void;
  telegramChatId?: string;
  onOpenTelegramConfig?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  onLogout,
  onOpenQuickScan,
  toastCount = 0,
  onTriggerTestToast,
  onOpenAdminProfile,
  isInstallable,
  onInstallApp,
  isSidebarOpen = false,
  onToggleSidebar,
  onOpenChatbot,
  telegramChatId,
  onOpenTelegramConfig
}) => {
  // Theme state: default to 'white' (bright, high-contrast, clean)
  const [headerTheme, setHeaderTheme] = useState<HeaderTheme>(() => {
    try {
      const saved = localStorage.getItem('due_header_theme');
      if (saved === 'white' || saved === 'blue' || saved === 'sky') return saved;
      return 'white';
    } catch {
      return 'white';
    }
  });

  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  // Sync theme changes to localStorage
  const handleSelectTheme = (theme: HeaderTheme) => {
    setHeaderTheme(theme);
    try {
      localStorage.setItem('due_header_theme', theme);
    } catch {
      // Ignore storage errors
    }
    setIsThemeMenuOpen(false);
  };

  // Close theme menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node)) {
        setIsThemeMenuOpen(false);
      }
    };
    if (isThemeMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isThemeMenuOpen]);

  // Dynamic styling classes based on selected theme
  const getHeaderStyles = () => {
    switch (headerTheme) {
      case 'blue':
        return {
          container: 'bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 text-white shadow-md border-b border-blue-500/40',
          title: 'text-white font-extrabold tracking-tight',
          badge: 'bg-white/20 text-white border border-white/30 backdrop-blur-xs',
          subtext: 'text-blue-100 font-medium',
          subtextHighlight: 'text-white font-semibold',
          logoBox: 'bg-white p-0.5 sm:p-1.5 rounded-xl shadow-xs border border-white/30',
          burgerBtn: 'text-blue-100 hover:bg-white/10 hover:text-white border border-white/20',
          themeBtn: 'bg-white/15 hover:bg-white/25 text-white border border-white/25',
          bellBtn: 'bg-white/15 hover:bg-white/25 text-white border border-white/25',
          scanBtn: 'bg-white text-blue-700 hover:bg-blue-50 font-bold shadow-xs',
          telegramBtn: 'bg-white text-sky-700 hover:bg-sky-50 font-bold shadow-xs border border-white/40',
          telegramIcon: 'text-sky-600',
          logoutBtn: 'bg-white/15 hover:bg-rose-500 text-white border border-white/25'
        };
      case 'sky':
        return {
          container: 'bg-sky-50/95 backdrop-blur-md text-slate-800 shadow-xs border-b border-sky-200/80',
          title: 'text-sky-950 font-extrabold tracking-tight',
          badge: 'bg-white text-sky-800 border border-sky-300/80 font-bold shadow-2xs',
          subtext: 'text-slate-600 font-medium',
          subtextHighlight: 'text-sky-800 font-semibold',
          logoBox: 'bg-white p-0.5 sm:p-1.5 rounded-xl shadow-xs border border-sky-200',
          burgerBtn: 'text-sky-800 hover:bg-sky-100 hover:text-sky-950 border border-sky-200',
          themeBtn: 'bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 shadow-2xs',
          bellBtn: 'bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 shadow-2xs',
          scanBtn: 'bg-sky-600 hover:bg-sky-700 text-white shadow-xs',
          telegramBtn: 'bg-sky-600 hover:bg-sky-700 text-white shadow-xs border border-sky-500/40',
          telegramIcon: 'text-sky-200',
          logoutBtn: 'bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-sky-200 shadow-2xs'
        };
      case 'white':
      default:
        return {
          container: 'bg-white/95 backdrop-blur-md text-slate-800 shadow-xs border-b border-slate-200/90',
          title: 'text-slate-900 font-extrabold tracking-tight',
          badge: 'bg-blue-50 text-blue-700 border border-blue-200/90 font-bold',
          subtext: 'text-slate-500 font-medium',
          subtextHighlight: 'text-blue-700 font-semibold',
          logoBox: 'bg-slate-50/80 p-0.5 sm:p-1.5 rounded-xl shadow-2xs border border-slate-200/90',
          burgerBtn: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/80',
          themeBtn: 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/90',
          bellBtn: 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/90',
          scanBtn: 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs',
          telegramBtn: 'bg-sky-500 hover:bg-sky-600 text-white shadow-xs border border-sky-400/40',
          telegramIcon: 'text-sky-100',
          logoutBtn: 'bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200/90'
        };
    }
  };

  const styles = getHeaderStyles();

  return (
    <header className={`sticky top-0 z-30 w-full transition-colors duration-200 ${styles.container}`}>
      <div className="mx-auto w-full max-w-[1600px] px-3 sm:px-5 lg:px-6">
        <div className="flex h-14 sm:h-16 items-center justify-between gap-2 sm:gap-3">
          
          {/* Burger Menu Button (Mobile/Tablet only) and DUE Shield Logo & Brand Title */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            {currentUser && onToggleSidebar && (
              <button
                onClick={onToggleSidebar}
                className={`rounded-lg p-1.5 transition shrink-0 lg:hidden ${styles.burgerBtn}`}
                title="Mở menu chức năng"
                id="mobile-sidebar-toggle"
              >
                <Menu className="h-5 w-5" />
              </button>
            )}

            <div className={`flex items-center justify-center shrink-0 ${styles.logoBox}`}>
              <div className="sm:hidden">
                <DUELogo size="sm" />
              </div>
              <div className="hidden sm:block">
                <DUELogo size="md" />
              </div>
            </div>
            <div className="min-w-0">
              <h1 className="text-xs sm:text-base lg:text-lg flex items-center gap-2 leading-tight min-w-0">
                <span className={`${styles.title} truncate`}>Quản trị thiết bị</span>
                <span className={`hidden 2xl:inline-block shrink-0 rounded-md px-2 py-0.5 text-[10px] uppercase tracking-wider ${styles.badge}`}>
                  Phòng Cơ Sở Vật Chất
                </span>
              </h1>
              <p className={`text-[11px] hidden sm:block truncate ${styles.subtext}`}>
                Đơn vị quản lý: <strong className={styles.subtextHighlight}>Phòng Cơ sở vật chất</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            
            {/* Theme / Brightness Palette Switcher */}
            <div className="relative" ref={themeMenuRef}>
              <button
                onClick={() => setIsThemeMenuOpen(!isThemeMenuOpen)}
                className={`flex items-center gap-1.5 rounded-lg p-1.5 sm:px-2.5 sm:py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition active:scale-95 ${styles.themeBtn}`}
                title="Chọn tông màu sáng cho giao diện"
                id="header-theme-switcher-btn"
              >
                <Palette className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span className="hidden xl:inline">Màu sáng</span>
              </button>

              {/* Theme Dropdown Menu */}
              {isThemeMenuOpen && (
                <div className="absolute right-0 mt-2 w-52 rounded-xl bg-white p-2 shadow-xl border border-slate-200 z-50 animate-fade-in text-slate-800">
                  <p className="px-2.5 py-1.5 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Tùy chọn màu sáng
                  </p>
                  
                  <button
                    onClick={() => handleSelectTheme('white')}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                      headerTheme === 'white' ? 'bg-blue-50 text-blue-700 font-bold' : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="h-4 w-4 rounded-full border border-slate-300 bg-white shadow-2xs" />
                      <span>Trắng sáng tinh khôi</span>
                    </div>
                    {headerTheme === 'white' && <Check className="h-3.5 w-3.5 text-blue-600" />}
                  </button>

                  <button
                    onClick={() => handleSelectTheme('blue')}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                      headerTheme === 'blue' ? 'bg-blue-50 text-blue-700 font-bold' : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="h-4 w-4 rounded-full bg-blue-600 shadow-2xs" />
                      <span>Xanh DUE tươi sáng</span>
                    </div>
                    {headerTheme === 'blue' && <Check className="h-3.5 w-3.5 text-blue-600" />}
                  </button>

                  <button
                    onClick={() => handleSelectTheme('sky')}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                      headerTheme === 'sky' ? 'bg-blue-50 text-blue-700 font-bold' : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="h-4 w-4 rounded-full border border-sky-300 bg-sky-100 shadow-2xs" />
                      <span>Xanh pastel dịu mát</span>
                    </div>
                    {headerTheme === 'sky' && <Check className="h-3.5 w-3.5 text-blue-600" />}
                  </button>
                </div>
              )}
            </div>

            {/* Install PWA Button */}
            {isInstallable && (
              <button
                onClick={onInstallApp}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition shadow-xs active:scale-95 animate-pulse"
                title="Cài đặt ứng dụng vào màn hình chính"
              >
                <Download className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span className="hidden lg:inline">Cài Đặt</span>
              </button>
            )}

            {/* Quick Camera Scanner Button (Header Action) */}
            {currentUser?.role === 'admin' && (
              <button
                onClick={onOpenQuickScan}
                className={`flex items-center gap-1.5 rounded-lg px-2 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition active:scale-95 ${styles.scanBtn}`}
                title="Mở camera điện thoại quét nhanh SN/QR mã thiết bị"
              >
                <Camera className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span className="hidden md:inline">Quét Camera</span>
              </button>
            )}

            {/* Notification Bell Badge Button */}
            {onTriggerTestToast && (
              <button
                onClick={onTriggerTestToast}
                className={`relative flex items-center justify-center p-1.5 sm:p-2 rounded-lg shrink-0 transition ${styles.bellBtn}`}
                title="Thử nghiệm gửi Toast Notification cảnh báo"
              >
                <Bell className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                {toastCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white shadow-xs animate-pulse">
                    {toastCount}
                  </span>
                )}
              </button>
            )}

            {/* Quick Chatbot AI Assistant Button */}
            {currentUser && onOpenChatbot && (
              <button
                onClick={onOpenChatbot}
                className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 px-2 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition shadow-xs active:scale-95"
                title="Mở Trợ lý Chatbot CSVC DUE (Chát nhanh & Báo hỏng)"
                id="header-open-chatbot-btn"
              >
                <Bot className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-300 shrink-0" />
                <span className="hidden md:inline">Trợ Lý AI</span>
              </button>
            )}

            {/* Telegram Bot Button */}
            {currentUser && (
              <a
                href={TELEGRAM_BOT_LINK}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex items-center gap-1.5 rounded-lg px-2 sm:px-3 py-1.5 sm:py-2 text-xs font-bold whitespace-nowrap shrink-0 transition active:scale-95 ${styles.telegramBtn}`}
                title={`Kênh Telegram Kỹ thuật CSVC: ${TELEGRAM_BOT_DISPLAY_NAME}`}
                id="header-telegram-btn"
              >
                <Send className={`h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 ${styles.telegramIcon}`} />
                <span className="hidden xl:inline">{TELEGRAM_BOT_DISPLAY_NAME}</span>
              </a>
            )}

            {/* Simple User Logout without Avatar */}
            {currentUser && (
              <button
                onClick={onLogout}
                className={`flex items-center justify-center p-2 rounded-lg transition shrink-0 ${styles.logoutBtn}`}
                title="Đăng xuất tài khoản"
                id="header-logout-btn"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
