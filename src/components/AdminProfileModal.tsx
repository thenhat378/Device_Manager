import React, { useState, useEffect } from 'react';
import { User, ToastType } from '../types';
import { X, UserCog, Lock, Save, User as UserIcon } from 'lucide-react';
import {
  getUserLoginHandle,
  validateRegistrationName,
  validatePasswordStrength
} from '../utils/authUtils';

interface AdminProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User;
  authToken: string | null;
  onUpdateUser: (updatedUser: User, nextAuthToken?: string) => void;
  onAddToast: (title: string, message: string, type: ToastType) => void;
}

export const AdminProfileModal: React.FC<AdminProfileModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  authToken,
  onUpdateUser,
  onAddToast
}) => {
  const [username, setUsername] = useState(getUserLoginHandle(currentUser));
  const [department, setDepartment] = useState(currentUser.department);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setUsername(getUserLoginHandle(currentUser));
      setDepartment(currentUser.department);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setErrorMsg('');
    }
  }, [isOpen, currentUser]);

  if (!isOpen) return null;

  const isEnvAdmin = currentUser.id === 'usr-env-admin';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setErrorMsg('');

    const nameCheck = validateRegistrationName(username);
    if (!nameCheck.valid) {
      setErrorMsg(nameCheck.error || 'Tên đăng nhập không hợp lệ.');
      return;
    }

    if (newPassword) {
      if (!currentPassword) {
        setErrorMsg('Vui lòng nhập mật khẩu hiện tại để đổi mật khẩu mới.');
        return;
      }
      const pwdCheck = validatePasswordStrength(newPassword);
      if (!pwdCheck.valid) {
        setErrorMsg(pwdCheck.error || 'Mật khẩu mới không hợp lệ.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setErrorMsg('Mật khẩu xác nhận không khớp.');
        return;
      }
    }

    if (!authToken) {
      setErrorMsg('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch('/api/auth/me', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          username: nameCheck.cleaned,
          department: department.trim(),
          ...(newPassword ? { currentPassword, newPassword } : {})
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể cập nhật thông tin tài khoản.');
        return;
      }

      onUpdateUser(data.user, data.token);
      onAddToast(
        'Cập Nhật Tài Khoản Thành Công',
        'Tên đăng nhập và thông tin bảo mật của bạn đã được lưu.',
        'success'
      );
      onClose();
    } catch {
      setErrorMsg('Lỗi kết nối tới máy chủ. Vui lòng thử lại.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in duration-200">
        {/* Header */}
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-purple-600/30 rounded-lg border border-purple-400/30 text-purple-300">
              <UserCog className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold tracking-tight">Cài Đặt Tài Khoản Cá Nhân</h3>
              <p className="text-xs text-slate-300">Quản lý tên đăng nhập và mật khẩu bảo mật</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="p-6 space-y-4">
          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          {isEnvAdmin && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
              Tài khoản Quản trị viên này đang được cấu hình qua biến môi trường (ADMIN_USERNAME / ADMIN_PASSWORD). Hãy chỉnh sửa trong Settings → Secrets nếu cần đổi.
            </div>
          )}

          <div>
            <label className="text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
              <UserIcon className="h-3.5 w-3.5 text-blue-600" />
              Tên đăng ký (Dùng để đăng nhập)
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={isEnvAdmin}
              maxLength={80}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-hidden focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
              required
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 mb-1 block">
              Đơn vị / Phòng ban công tác
            </label>
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              disabled={isEnvAdmin}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-hidden focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
              required
            />
          </div>

          {!isEnvAdmin && (
            <div className="border-t border-slate-200 pt-4 mt-4 space-y-3">
              <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-purple-600" />
                Đổi Mật Khẩu (Tùy chọn)
              </h4>

              <div>
                <label className="text-xs font-semibold text-slate-600 mb-1 block">
                  Mật khẩu mới (Bỏ trống nếu không muốn đổi)
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Ít nhất 6 ký tự..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-hidden focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              {newPassword && (
                <>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 mb-1 block">
                      Mật khẩu hiện tại <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Nhập mật khẩu hiện tại để xác thực..."
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-hidden focus:ring-2 focus:ring-blue-600/20"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 mb-1 block">
                      Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Nhập lại mật khẩu mới..."
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-hidden focus:ring-2 focus:ring-blue-600/20"
                      required
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
            >
              Hủy bỏ
            </button>
            {!isEnvAdmin && (
              <button
                type="submit"
                disabled={isSaving}
                className="flex items-center gap-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white transition shadow-sm"
              >
                <Save className="h-4 w-4" />
                {isSaving ? 'Đang lưu...' : 'Lưu Cập Nhật'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
