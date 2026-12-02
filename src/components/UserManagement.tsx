import React, { useState, useEffect, useCallback } from 'react';
import { User, UserRole, ToastType } from '../types';
import { FACULTIES } from '../data/mockData';
import {
  Users,
  UserPlus,
  Edit2,
  Trash2,
  Shield,
  Wrench,
  GraduationCap,
  Lock,
  Search,
  X,
  Building2,
  User as UserIcon,
  Loader2,
  Check,
  RefreshCw
} from 'lucide-react';
import { getAvatarUrl } from '../utils';
import {
  getUserLoginHandle,
  validateRegistrationName,
  validatePasswordStrength
} from '../utils/authUtils';

interface UserManagementProps {
  currentUser: User;
  authToken: string | null;
  onAddToast: (title: string, message: string, type: ToastType) => void;
  faculties?: string[];
}

interface ManagedAccountRow {
  user: User;
  createdAt?: string;
  updatedAt?: string;
}

export const UserManagement: React.FC<UserManagementProps> = ({
  currentUser,
  authToken,
  onAddToast,
  faculties
}) => {
  const facultyList = faculties && faculties.length > 0 ? faculties : FACULTIES;
  const [usersList, setUsersList] = useState<ManagedAccountRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterRole, setFilterRole] = useState<string>('all');

  // Modal states
  const [isAddEditModalOpen, setIsAddEditModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Inline delete confirmation state (avoids window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form fields (Username-based — NO email)
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [department, setDepartment] = useState(facultyList[0] || 'Phòng Cơ sở vật chất');
  const [errorMsg, setErrorMsg] = useState('');

  const loadAllUsers = useCallback(async () => {
    if (!authToken) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/users', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onAddToast(
          'Không thể tải danh sách tài khoản',
          data.error || 'Vui lòng thử lại.',
          'error'
        );
        return;
      }
      setUsersList(Array.isArray(data.users) ? data.users : []);
    } catch {
      onAddToast('Lỗi kết nối', 'Không thể tải danh sách tài khoản từ máy chủ.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [authToken, onAddToast]);

  useEffect(() => {
    loadAllUsers();
  }, [loadAllUsers]);

  const handleOpenAddModal = () => {
    setEditingUser(null);
    setUsername('');
    setPassword('');
    setRole('staff');
    setDepartment(facultyList[0] || 'Phòng Cơ sở vật chất');
    setErrorMsg('');
    setIsAddEditModalOpen(true);
  };

  const handleOpenEditModal = (user: User) => {
    setEditingUser(user);
    setUsername(getUserLoginHandle(user));
    setPassword(''); // Blank means keep existing password
    setRole(user.role);
    setDepartment(user.department || facultyList[0] || 'Phòng Cơ sở vật chất');
    setErrorMsg('');
    setIsAddEditModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setErrorMsg('');

    const nameCheck = validateRegistrationName(username);
    if (!nameCheck.valid) {
      setErrorMsg(nameCheck.error || 'Tên đăng ký không hợp lệ.');
      return;
    }

    if (!editingUser || password.trim().length > 0) {
      const pwdCheck = validatePasswordStrength(password);
      if (!pwdCheck.valid) {
        setErrorMsg(pwdCheck.error || 'Mật khẩu không hợp lệ.');
        return;
      }
    }

    if (!authToken) {
      setErrorMsg('Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.');
      return;
    }

    setIsSaving(true);
    try {
      const url = editingUser ? `/api/auth/users/${editingUser.id}` : '/api/auth/users';
      const method = editingUser ? 'PUT' : 'POST';
      const payload: Record<string, string> = {
        username: nameCheck.cleaned,
        role,
        department: department.trim()
      };
      if (password.trim()) {
        payload.password = password;
      }

      const res = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể lưu thông tin tài khoản.');
        return;
      }

      onAddToast(
        editingUser ? 'Cập Nhật Tài Khoản Thành Công' : 'Thêm Tài Khoản Thành Công',
        editingUser
          ? `Đã cập nhật tài khoản "${nameCheck.cleaned}".`
          : `Đã tạo tài khoản mới "${nameCheck.cleaned}".`,
        'success'
      );
      setIsAddEditModalOpen(false);
      await loadAllUsers();
    } catch {
      setErrorMsg('Lỗi kết nối tới máy chủ. Vui lòng thử lại.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteUser = async (userToDelete: User) => {
    if (userToDelete.id === currentUser.id) {
      onAddToast(
        'Không Thể Xóa',
        'Bạn không thể xóa tài khoản quản trị viên đang đăng nhập.',
        'warning'
      );
      return;
    }
    if (!authToken) return;

    try {
      const res = await fetch(`/api/auth/users/${userToDelete.id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          Authorization: `Bearer ${authToken}`
        }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onAddToast('Không Thể Xóa', data.error || 'Xóa tài khoản thất bại.', 'error');
        return;
      }
      setConfirmDeleteId(null);
      onAddToast(
        'Đã Xóa Tài Khoản',
        `Tài khoản "${getUserLoginHandle(userToDelete)}" đã bị xóa khỏi hệ thống.`,
        'info'
      );
      await loadAllUsers();
    } catch {
      onAddToast('Lỗi kết nối', 'Không thể xóa tài khoản lúc này.', 'error');
    }
  };

  const filteredUsers = usersList.filter((item) => {
    const handle = getUserLoginHandle(item.user).toLowerCase();
    const q = searchTerm.toLowerCase().trim();
    const matchesSearch =
      !q ||
      item.user.name.toLowerCase().includes(q) ||
      handle.includes(q) ||
      item.user.department.toLowerCase().includes(q);

    const matchesRole = filterRole === 'all' || item.user.role === filterRole;
    return matchesSearch && matchesRole;
  });

  const getRoleBadge = (r: UserRole) => {
    switch (r) {
      case 'admin':
        return (
          <span className="inline-flex items-center gap-1 bg-purple-100 text-purple-800 border border-purple-300 px-2.5 py-1 rounded-full text-xs font-bold">
            <Shield className="h-3.5 w-3.5 text-purple-600" /> Quản Trị Viên
          </span>
        );
      case 'technician':
        return (
          <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 border border-amber-300 px-2.5 py-1 rounded-full text-xs font-bold">
            <Wrench className="h-3.5 w-3.5 text-amber-600" /> Kỹ Thuật Viên
          </span>
        );
      case 'staff':
      default:
        return (
          <span className="inline-flex items-center gap-1 bg-blue-100 text-blue-800 border border-blue-300 px-2.5 py-1 rounded-full text-xs font-bold">
            <GraduationCap className="h-3.5 w-3.5 text-blue-600" /> Cán Bộ Khoa
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 pb-12 animate-in fade-in duration-300">
      {/* Top Banner & Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-purple-600/10 rounded-xl text-purple-700">
              <Users className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
                Quản Lý Tài Khoản Hệ Thống
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Quản lý danh sách tài khoản đăng nhập bằng tên đăng ký, cấp lại mật khẩu và phân quyền người dùng
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => loadAllUsers()}
            disabled={isLoading}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 px-4 py-2.5 text-xs font-bold text-slate-700 transition"
            title="Tải lại danh sách người dùng mới nhất từ cơ sở dữ liệu"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
          <button
            onClick={handleOpenAddModal}
            className="flex items-center justify-center gap-2 rounded-xl bg-purple-600 hover:bg-purple-700 px-5 py-2.5 text-xs font-bold text-white shadow-md transition transform active:scale-95"
          >
            <UserPlus className="h-4 w-4" />
            Thêm Tài Khoản Mới
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-2xl shadow-sm border border-slate-200">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm kiếm theo tên đăng nhập, đơn vị..."
            className="w-full rounded-xl border border-slate-300 pl-10 pr-4 py-2 text-xs font-medium text-slate-900 focus:border-purple-600 focus:outline-hidden focus:ring-2 focus:ring-purple-600/20"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto no-scrollbar">
          <span className="text-xs font-bold text-slate-500 shrink-0">Lọc vai trò:</span>
          {[
            { id: 'all', label: 'Tất cả' },
            { id: 'admin', label: 'Quản trị' },
            { id: 'technician', label: 'Kỹ thuật' },
            { id: 'staff', label: 'Cán bộ Khoa' }
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilterRole(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition shrink-0 ${
                filterRole === tab.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-extrabold uppercase tracking-wider text-slate-600 border-b border-slate-200">
                <th className="py-3.5 px-4">Tên Đăng Ký / Đăng Nhập</th>
                <th className="py-3.5 px-4">Bảo Mật Mật Khẩu</th>
                <th className="py-3.5 px-4">Vai Trò</th>
                <th className="py-3.5 px-4">Đơn Vị / Khoa</th>
                <th className="py-3.5 px-4 text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400 font-semibold">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Đang tải danh sách tài khoản...
                    </span>
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400 font-semibold">
                    Không tìm thấy tài khoản người dùng phù hợp.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((item) => {
                  const loginHandle = getUserLoginHandle(item.user);
                  const isEnvAdmin = item.user.id === 'usr-env-admin';
                  return (
                    <tr key={item.user.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={getAvatarUrl(loginHandle)}
                            alt={loginHandle}
                            className="h-9 w-9 rounded-full object-cover border border-slate-200 shrink-0 shadow-xs"
                          />
                          <div>
                            <p className="font-bold text-slate-900">{loginHandle}</p>
                            <p className="text-[10px] text-slate-400 font-mono">ID: {item.user.id}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">
                        <span className="inline-flex items-center gap-1.5 bg-emerald-50 text-emerald-700 px-2.5 py-0.5 rounded text-[11px] border border-emerald-200 font-semibold">
                          <Lock className="h-3 w-3" />
                          Đã mã hóa trên máy chủ
                        </span>
                      </td>
                      <td className="py-3.5 px-4">{getRoleBadge(item.user.role)}</td>
                      <td className="py-3.5 px-4 text-slate-600">
                        <span className="flex items-center gap-1">
                          <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          {item.user.department}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {isEnvAdmin ? (
                          <span className="text-[11px] text-slate-400 italic">Cấu hình hệ thống</span>
                        ) : confirmDeleteId === item.user.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(item.user)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700 transition"
                            >
                              <Check className="h-3 w-3" /> Xác nhận xóa
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-semibold hover:bg-slate-200 transition"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleOpenEditModal(item.user)}
                              className="p-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition"
                              title="Chỉnh sửa / Đặt lại mật khẩu / Đổi vai trò"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            {item.user.id !== currentUser.id && (
                              <button
                                onClick={() => setConfirmDeleteId(item.user.id)}
                                className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 transition"
                                title="Xóa tài khoản"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit User Modal */}
      {isAddEditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in duration-200">
            {/* Modal Header */}
            <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-purple-600/30 rounded-lg text-purple-300">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">
                    {editingUser ? 'Chỉnh Sửa / Cấp Lại Mật Khẩu' : 'Thêm Tài Khoản Người Dùng Mới'}
                  </h3>
                  <p className="text-xs text-slate-300">
                    Người dùng đăng nhập trực tiếp bằng tên đăng ký (không dùng email)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsAddEditModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveUser} className="p-6 space-y-4">
              {errorMsg && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-700">
                  {errorMsg}
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                  <UserIcon className="h-3.5 w-3.5 text-purple-600" />
                  Tên đăng ký (Dùng để đăng nhập) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="VD: Nguyễn Văn A hoặc nguyenvana"
                  maxLength={80}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-900 focus:border-purple-600 focus:outline-hidden focus:ring-2 focus:ring-purple-600/20"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 mb-1 block">
                  {editingUser
                    ? 'Mật khẩu mới (Bỏ trống nếu giữ nguyên mật khẩu cũ)'
                    : 'Mật khẩu đăng nhập'}
                  {!editingUser && <span className="text-rose-500"> *</span>}
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Ít nhất 6 ký tự..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-900 focus:border-purple-600 focus:outline-hidden focus:ring-2 focus:ring-purple-600/20"
                  required={!editingUser}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 mb-1 block">
                  Vai trò hệ thống
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-900 focus:border-purple-600 focus:outline-hidden focus:ring-2 focus:ring-purple-600/20 bg-white"
                >
                  <option value="staff">Cán bộ Khoa / Giảng đường</option>
                  <option value="technician">Kỹ thuật viên (Bộ phận quản trị)</option>
                  <option value="admin">Quản trị viên (Admin)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 mb-1 block">
                  Đơn vị / Khoa trực thuộc
                </label>
                <select
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-900 focus:border-purple-600 focus:outline-hidden focus:ring-2 focus:ring-purple-600/20 bg-white"
                >
                  {facultyList.map((fac) => (
                    <option key={fac} value={fac}>
                      {fac}
                    </option>
                  ))}
                </select>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsAddEditModalOpen(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-60 px-5 py-2 text-xs font-bold text-white transition shadow-sm"
                >
                  {isSaving ? 'Đang lưu...' : editingUser ? 'Lưu Thay Đổi' : 'Tạo Tài Khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
