import React, { useState, useEffect } from 'react';
import { User, UserRole } from '../types';
import { FACULTIES } from '../data/mockData';
import { DUELogo } from './DUELogo';
import {
  Lock,
  ArrowRight,
  CheckCircle2,
  UserPlus,
  LogIn,
  Building2,
  User as UserIcon,
  Wrench,
  Eye,
  EyeOff,
  ShieldCheck,
  Loader2,
  Info
} from 'lucide-react';
import { validateRegistrationName, validatePasswordStrength } from '../utils/authUtils';

interface LoginFormProps {
  onLoginSuccess: (user: User, authToken: string) => void;
  faculties?: string[];
  onOpenQuickReport?: () => void;
}

type AuthMode = 'login' | 'register' | 'bootstrap_admin' | 'forgot';

export const LoginForm: React.FC<LoginFormProps> = ({
  onLoginSuccess,
  faculties,
  onOpenQuickReport
}) => {
  const facultyList = faculties && faculties.length > 0 ? faculties : FACULTIES;
  const [mode, setMode] = useState<AuthMode>('login');

  // Server auth status (for one-time first-run admin claim)
  const [adminConfigured, setAdminConfigured] = useState<boolean>(true);
  const [totalAccounts, setTotalAccounts] = useState<number>(1);
  const [statusLoaded, setStatusLoaded] = useState<boolean>(false);

  // Form fields (NO email — login uses the exact registered name)
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [selectedRole, setSelectedRole] = useState<Exclude<UserRole, 'admin'>>('staff');
  const [selectedFaculty, setSelectedFaculty] = useState<string>(
    facultyList[0] || 'Phòng Cơ sở vật chất'
  );
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status', {
      credentials: 'same-origin',
      cache: 'no-store'
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setAdminConfigured(Boolean(data.adminConfigured));
        setTotalAccounts(typeof data.totalAccounts === 'number' ? data.totalAccounts : 0);
        setStatusLoaded(true);
      })
      .catch(() => {
        if (active) setStatusLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg('');
    setSuccessMsg('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    if (nextMode === 'bootstrap_admin' && !username.trim()) {
      setUsername('Quản trị viên');
    } else if (nextMode !== 'bootstrap_admin' && username === 'Quản trị viên') {
      setUsername('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setSuccessMsg('');

    const trimmedName = username.trim().replace(/\s+/g, ' ');

    if (mode === 'login') {
      if (!trimmedName) {
        setErrorMsg('Vui lòng nhập tên đăng nhập (tên đã đăng ký).');
        return;
      }
      if (!password) {
        setErrorMsg('Vui lòng nhập mật khẩu.');
        return;
      }

      setIsSubmitting(true);
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest'
          },
          body: JSON.stringify({ username: trimmedName, password })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrorMsg(data.error || 'Tên đăng nhập hoặc mật khẩu không đúng.');
          return;
        }
        onLoginSuccess(data.user, data.token);
      } catch {
        setErrorMsg('Không thể kết nối tới máy chủ xác thực. Vui lòng thử lại.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Registration or First-Run Admin Setup
    const nameValidation = validateRegistrationName(trimmedName);
    if (!nameValidation.valid) {
      setErrorMsg(nameValidation.error || 'Tên đăng ký không hợp lệ.');
      return;
    }

    const pwdValidation = validatePasswordStrength(password);
    if (!pwdValidation.valid) {
      setErrorMsg(pwdValidation.error || 'Mật khẩu không hợp lệ.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận không khớp. Vui lòng kiểm tra lại.');
      return;
    }

    setIsSubmitting(true);
    try {
      const endpoint =
        mode === 'bootstrap_admin' ? '/api/auth/bootstrap-admin' : '/api/auth/register';
      const payload =
        mode === 'bootstrap_admin'
          ? {
              username: nameValidation.cleaned,
              password,
              department: selectedFaculty
            }
          : {
              username: nameValidation.cleaned,
              password,
              role: selectedRole,
              department: selectedFaculty
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể hoàn tất đăng ký tài khoản.');
        if (mode === 'bootstrap_admin' && res.status === 409) {
          setAdminConfigured(true);
        }
        return;
      }

      if (mode === 'bootstrap_admin') {
        setAdminConfigured(true);
      }

      setSuccessMsg(
        `Đăng ký thành công tài khoản "${data.user?.username || nameValidation.cleaned}"! Đang tự động đăng nhập...`
      );
      setTimeout(() => {
        onLoginSuccess(data.user, data.token);
      }, 600);
    } catch {
      setErrorMsg('Không thể kết nối tới máy chủ. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const titleText =
    mode === 'register'
      ? 'Đăng Ký Tài Khoản'
      : mode === 'bootstrap_admin'
      ? 'Khởi Tạo Quản Trị Viên'
      : mode === 'forgot'
      ? 'Hỗ Trợ Cấp Lại Mật Khẩu'
      : 'Quản trị thiết bị';

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-slate-50 p-3 sm:p-6 py-8">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 sm:p-8 shadow-xl border border-slate-100 space-y-5">
        {/* Brand Header with DUE Shield Logo */}
        <div className="text-center space-y-3">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white shadow-md border border-slate-200 p-2">
            <DUELogo size="xl" />
          </div>
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 text-center">
              {titleText}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Đăng nhập bằng chính tên đã đăng ký — không cần dùng địa chỉ email
            </p>
          </div>
        </div>

        {/* One-time First-Run Admin Setup Prompt (shown only before any account or admin exists) */}
        {statusLoaded && !adminConfigured && totalAccounts === 0 && mode !== 'bootstrap_admin' && mode !== 'forgot' && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 space-y-2">
            <div className="flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-amber-950">
                  Hệ thống chưa có tài khoản Quản trị viên
                </p>
                <p className="text-[11px] leading-relaxed text-amber-800">
                  Nếu bạn là cán bộ quản trị Phòng Cơ sở vật chất, hãy khởi tạo tài khoản Quản trị viên lần đầu để quản lý thiết bị và phân quyền người dùng.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => switchMode('bootstrap_admin')}
              className="w-full rounded-lg bg-amber-600 hover:bg-amber-700 text-white py-2 text-xs font-bold transition flex items-center justify-center gap-1.5"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Khởi tạo tài khoản Quản trị viên lần đầu
            </button>
          </div>
        )}

        {/* Tab Switcher: Login vs Register */}
        {mode !== 'forgot' && mode !== 'bootstrap_admin' && (
          <div className="flex rounded-xl bg-slate-100 p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-bold rounded-lg transition ${
                mode === 'login'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LogIn className="h-4 w-4" />
              Đăng Nhập
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-bold rounded-lg transition ${
                mode === 'register'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserPlus className="h-4 w-4" />
              Đăng Ký
            </button>
          </div>
        )}

        {/* Feedback messages */}
        {errorMsg && mode !== 'forgot' && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 font-medium">
            {errorMsg}
          </div>
        )}
        {successMsg && mode !== 'forgot' && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 font-medium flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Main Auth Form: Login / Register / First-Run Admin Bootstrap */}
        {mode !== 'forgot' && (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'bootstrap_admin' && (
              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 text-xs text-blue-900 leading-relaxed">
                Thiết lập duy nhất 1 lần tên đăng nhập và mật khẩu cho tài khoản <strong>Quản trị viên</strong>. Sau khi tạo, biểu mẫu này sẽ tự động khóa.
              </div>
            )}

            {/* Registered Name / Username Input (NO Email) */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {mode === 'login'
                  ? 'Tên đăng nhập (Tên đã đăng ký)'
                  : mode === 'bootstrap_admin'
                  ? 'Tên đăng nhập Quản trị viên'
                  : 'Tên đăng ký (Dùng để đăng nhập)'}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <UserIcon className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  autoComplete="username"
                  maxLength={80}
                  className="w-full rounded-lg border border-slate-300 pl-10 pr-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  placeholder={
                    mode === 'login'
                      ? 'Nhập tên đã đăng ký (VD: Nguyễn Văn An)'
                      : mode === 'bootstrap_admin'
                      ? 'VD: Nguyễn Văn Quản Trị hoặc admin'
                      : 'VD: Nguyễn Văn An hoặc nguyenvanan'
                  }
                />
              </div>
              {mode === 'register' && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Hệ thống dùng chính tên này để đăng nhập và hiển thị tài khoản (không dùng email).
                </p>
              )}
            </div>

            {/* Department Selection (Register & Admin Setup) */}
            {(mode === 'register' || mode === 'bootstrap_admin') && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Khoa / Đơn vị công tác <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Building2 className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                  <select
                    value={selectedFaculty}
                    onChange={(e) => setSelectedFaculty(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 pl-10 pr-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                  >
                    {facultyList.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Role Selection (Only during Registration — Login uses role saved on server) */}
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Vai trò đăng ký <span className="text-rose-500">*</span>
                </label>
                <select
                  value={selectedRole}
                  onChange={(e) =>
                    setSelectedRole(e.target.value as Exclude<UserRole, 'admin'>)
                  }
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                >
                  <option value="staff">Cán bộ Khoa / Giảng đường</option>
                  <option value="technician">Kỹ thuật viên (Bộ phận quản trị)</option>
                </select>
              </div>
            )}

            {/* Password */}
            <div>
              {mode === 'login' ? (
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Mật khẩu <span className="text-rose-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-semibold text-blue-600 hover:text-blue-800 transition"
                  >
                    Quên mật khẩu?
                  </button>
                </div>
              ) : (
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mật khẩu <span className="text-rose-500">*</span>
                </label>
              )}
              <div className="relative">
                <Lock className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="w-full rounded-lg border border-slate-300 pl-10 pr-10 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  placeholder={mode === 'login' ? 'Nhập mật khẩu' : 'Ít nhất 6 ký tự'}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Confirm Password (Register & Admin Setup) */}
            {(mode === 'register' || mode === 'bootstrap_admin') && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Xác nhận lại mật khẩu <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    className="w-full rounded-lg border border-slate-300 pl-10 pr-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    placeholder="Nhập lại mật khẩu"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60 transition shadow-sm active:scale-95 mt-2"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  <span>Đang xử lý...</span>
                </>
              ) : (
                <>
                  <span>
                    {mode === 'register'
                      ? 'Xác Nhận Đăng Ký Tài Khoản'
                      : mode === 'bootstrap_admin'
                      ? 'Tạo Tài Khoản Quản Trị Viên'
                      : 'Đăng Nhập'}
                  </span>
                  <ArrowRight className="h-4 w-4 text-white" />
                </>
              )}
            </button>

            {mode === 'bootstrap_admin' && (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full text-center text-xs font-semibold text-slate-600 hover:text-slate-900 py-1.5 transition"
              >
                ← Quay lại đăng nhập / đăng ký thường
              </button>
            )}
          </form>
        )}

        {/* FORGOT PASSWORD GUIDANCE VIEW (Prevents unauthenticated password resets) */}
        {mode === 'forgot' && (
          <div className="space-y-4">
            <div className="rounded-xl bg-blue-50 border border-blue-200 p-4 text-xs text-blue-900 leading-relaxed space-y-2">
              <div className="flex items-start gap-2">
                <Info className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <p className="font-bold text-blue-950">
                    Yêu cầu cấp lại mật khẩu an toàn
                  </p>
                  <p>
                    Vì tài khoản đăng nhập trực tiếp bằng <strong>Tên đăng ký</strong> (không gắn email xác thực), để bảo vệ an toàn dữ liệu thiết bị, vui lòng liên hệ <strong>Quản trị viên Phòng Cơ sở vật chất</strong> để được đặt lại mật khẩu trong mục <em>Quản lý Tài khoản</em>.
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => switchMode('login')}
              className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 text-white py-2.5 text-xs font-bold transition"
            >
              ← Quay lại đăng nhập
            </button>
          </div>
        )}

        {onOpenQuickReport && mode !== 'forgot' && (
          <div className="pt-4 border-t border-slate-200 space-y-2">
            <button
              type="button"
              onClick={onOpenQuickReport}
              className="w-full min-h-[42px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 hover:border-[#0F4C81] text-slate-800 px-4 py-2.5 text-xs font-bold transition"
            >
              <Wrench className="h-4 w-4 text-[#0F4C81] shrink-0" />
              <span>Báo hỏng nhanh trên máy tính (Không cần đăng nhập)</span>
            </button>
            <p className="text-[11px] text-slate-500 text-center">
              Chọn trực tiếp phòng học hoặc phòng ban để gửi báo hỏng mà không cần quét mã QR
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
