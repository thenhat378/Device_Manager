import React from 'react';
import { User, UserRole } from '../types';
import { 
  Wrench, 
  BarChart3, 
  Layers, 
  ArrowLeftRight, 
  Users, 
  ClipboardList,
  X,
  ShieldCheck,
  Settings,
  Bot,
  Sparkles,
  BookOpen,
  Building2,
  MapPin
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { getAvatarUrl } from '../utils';

export type AppTab = 'devices' | 'units' | 'areas' | 'incidents' | 'knowledge_base' | 'maintenance' | 'transfers' | 'analytics' | 'users' | 'inventory';

interface SidebarProps {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  currentUser: User | null;
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  onOpenAdminProfile?: () => void;
  onOpenChatbot?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  currentUser,
  isOpen,
  setIsOpen,
  onOpenAdminProfile,
  onOpenChatbot
}) => {
  if (!currentUser) return null;

  const menuItems = [
    {
      id: 'devices' as const,
      label: 'Quản Lý Thiết Bị',
      icon: Layers,
      roles: ['admin', 'technician'] as UserRole[]
    },
    {
      id: 'units' as const,
      label: 'Đơn Vị Chức Năng',
      icon: Building2,
      roles: ['admin', 'technician'] as UserRole[]
    },
    {
      id: 'areas' as const,
      label: 'Khu Vực & Giảng Đường',
      icon: MapPin,
      roles: ['admin', 'technician'] as UserRole[]
    },
    {
      id: 'incidents' as const,
      label: 'Sự Cố & Trợ Lý AI',
      icon: Sparkles,
      roles: ['admin', 'technician'] as UserRole[]
    },
    {
      id: 'knowledge_base' as const,
      label: 'Kho Tri Thức AI',
      icon: BookOpen,
      roles: ['admin', 'technician'] as UserRole[]
    },
    {
      id: 'maintenance' as const,
      label: currentUser.role === 'staff' ? 'Chatbot CSVC & Báo Hỏng Telegram' : 'Kiểm Tra & Thay Vật Tư',
      icon: currentUser.role === 'staff' ? Bot : Wrench,
      roles: ['admin', 'technician', 'staff'] as UserRole[]
    },
    {
      id: 'transfers' as const,
      label: 'Điều Chuyển & Thu Hồi',
      icon: ArrowLeftRight,
      roles: ['admin', 'technician'] as UserRole[]
    },
    {
      id: 'inventory' as const,
      label: 'Kiểm Kê Thiết Bị',
      icon: ClipboardList,
      roles: ['admin', 'technician'] as UserRole[]
    },
    {
      id: 'analytics' as const,
      label: 'Thống Kê Báo Cáo',
      icon: BarChart3,
      roles: ['admin', 'technician'] as UserRole[]
    },
    {
      id: 'users' as const,
      label: 'Quản Lý Tài Khoản',
      icon: Users,
      roles: ['admin'] as UserRole[]
    }
  ];

  const filteredItems = menuItems.filter(item => item.roles.includes(currentUser.role));

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsOpen(false)}
            className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs lg:hidden"
            id="sidebar-overlay"
          />
        )}
      </AnimatePresence>

      {/* Sidebar Navigation Panel (Clean bright light theme) */}
      <motion.aside
        id="app-sidebar"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 max-w-[85vw] flex-col border-r border-slate-200 bg-white text-slate-800 transition-transform duration-300 ease-in-out lg:sticky lg:top-20 lg:z-auto lg:h-[calc(100vh-6rem)] lg:w-56 xl:w-64 lg:shrink-0 lg:translate-x-0 lg:rounded-2xl lg:border lg:shadow-xs lg:overflow-hidden ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Sidebar Header for Mobile only / Branding reinforcement */}
        <div className="flex h-16 items-center justify-between border-b border-slate-100 px-4 xl:px-5 shrink-0 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-2xs">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <span className="text-sm font-bold text-slate-800 tracking-wide uppercase">Menu Chức Năng</span>
              <p className="text-[10px] text-slate-500 font-medium">Hệ Thống Thiết Bị</p>
            </div>
          </div>
          <button
            onClick={() => setIsOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800 lg:hidden transition"
            id="sidebar-close-btn"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* User context card inside sidebar */}
        <div className="border-b border-slate-100 px-4 py-4 lg:px-6 bg-slate-50/40">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={getAvatarUrl(currentUser.name)}
                alt={currentUser.name}
                className="h-10 w-10 rounded-full object-cover border-2 border-blue-500 shrink-0 shadow-xs"
              />
              <div className="min-w-0 flex-1">
                <h4 className="text-xs font-bold text-slate-800 truncate">{currentUser.name}</h4>
                <p className="text-[10px] text-slate-500 font-medium truncate flex items-center gap-1 mt-0.5">
                  <span className={`inline-block h-1.5 w-1.5 rounded-full ${
                    currentUser.role === 'admin' ? 'bg-purple-500' :
                    currentUser.role === 'technician' ? 'bg-amber-500' : 'bg-emerald-500'
                  }`} />
                  {currentUser.role === 'admin' ? 'Quản trị viên' :
                   currentUser.role === 'technician' ? 'Kỹ thuật viên' : 'Cán bộ Khoa'}
                </p>
              </div>
            </div>

            {currentUser.role === 'admin' && onOpenAdminProfile && (
              <button
                onClick={onOpenAdminProfile}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-blue-600 transition shrink-0"
                title="Thay đổi tên đăng nhập & mật khẩu quản lý"
                id="sidebar-admin-settings-btn"
              >
                <Settings className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Navigation items list */}
        <nav className="flex-1 space-y-1.5 px-3 py-4 lg:px-4 overflow-y-auto no-scrollbar">
          {filteredItems.map((item) => {
            const IconComponent = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                id={`sidebar-tab-${item.id}`}
                onClick={() => {
                  setActiveTab(item.id);
                  setIsOpen(false); // Close on mobile after click
                }}
                className={`group flex w-full items-center gap-3 rounded-xl px-4 py-3 text-xs font-semibold transition duration-150 ${
                  isActive
                    ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-sm shadow-blue-500/20'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <IconComponent className={`h-4 w-4 shrink-0 transition-transform group-hover:scale-105 ${
                  isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-700'
                }`} />
                <span className="truncate">{item.label}</span>
                {isActive && (
                  <span className="ml-auto h-1.5 w-1.5 rounded-full bg-white shadow-xs" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Chatbot Quick Launcher Widget */}
        {onOpenChatbot && (
          <div className="px-3 py-2 border-t border-slate-100 shrink-0">
            <button
              onClick={() => {
                onOpenChatbot();
                setIsOpen(false);
              }}
              className="flex w-full items-center justify-between gap-2.5 rounded-xl bg-gradient-to-r from-blue-50 to-indigo-50 hover:from-blue-100 hover:to-indigo-100 border border-blue-200 p-2.5 text-left transition group"
              title="Mở Trợ lý AI CSVC DUE"
              id="sidebar-open-chatbot-btn"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shrink-0 group-hover:scale-105 transition-transform shadow-2xs">
                  <Bot className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800 truncate">Trợ Lý AI CSVC</p>
                  <p className="text-[10px] text-blue-600 font-medium truncate">Chát nhanh & Báo hỏng</p>
                </div>
              </div>
              <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            </button>
          </div>
        )}

        {/* Sidebar Footer */}
        <div className="border-t border-slate-100 p-4 bg-slate-50/60 text-center shrink-0">
          <p className="text-[10px] text-slate-500 font-medium">© 2026 Đại học Kinh tế - ĐHĐN</p>
          <p className="text-[9px] text-slate-400 mt-0.5">Phòng Cơ Sở Vật Chất</p>
        </div>
      </motion.aside>
    </>
  );
};
