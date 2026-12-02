import type { User } from '../types';

/**
 * Normalize a registered display/login name for case-insensitive, whitespace-normalized comparison.
 * Example: "  Nguyễn   Văn An  " -> "nguyễn văn an"
 */
export function normalizeLoginName(input: string): string {
  return String(input || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Clean a user-entered registration name while preserving Vietnamese capitalization & single spaces.
 */
export function formatRegistrationName(input: string): string {
  return String(input || '')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Validate a registration / login name ("dùng chính tên đăng ký để đăng nhập", không dùng email).
 */
export function validateRegistrationName(input: string): { valid: boolean; cleaned: string; error?: string } {
  const cleaned = formatRegistrationName(input);

  if (!cleaned) {
    return {
      valid: false,
      cleaned,
      error: 'Vui lòng nhập tên đăng ký.'
    };
  }

  if (cleaned.includes('@')) {
    return {
      valid: false,
      cleaned,
      error: 'Không sử dụng địa chỉ email. Vui lòng nhập trực tiếp tên đăng ký (VD: Nguyễn Văn An hoặc nguyenvanan).'
    };
  }

  if (cleaned.length < 2) {
    return {
      valid: false,
      cleaned,
      error: 'Tên đăng ký phải có ít nhất 2 ký tự.'
    };
  }

  if (cleaned.length > 80) {
    return {
      valid: false,
      cleaned,
      error: 'Tên đăng ký tối đa 80 ký tự.'
    };
  }

  // Disallow control characters or angle brackets to keep display names clean and safe
  if (/[<>[\]{}\\/|]/.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      error: 'Tên đăng ký không được chứa các ký tự đặc biệt < > [ ] { } \\ / |.'
    };
  }

  return { valid: true, cleaned };
}

/**
 * Validate password strength for registration, admin creation, and password changes.
 */
export function validatePasswordStrength(password: string): { valid: boolean; error?: string } {
  if (!password) {
    return { valid: false, error: 'Vui lòng nhập mật khẩu.' };
  }
  if (password.length < 6) {
    return { valid: false, error: 'Mật khẩu phải có ít nhất 6 ký tự.' };
  }
  if (password.length > 128) {
    return { valid: false, error: 'Mật khẩu tối đa 128 ký tự.' };
  }
  return { valid: true };
}

/**
 * Return the primary login handle for a user (registered username, falling back to name).
 */
export function getUserLoginHandle(user: Pick<User, 'username' | 'name' | 'email'>): string {
  const candidate = (user.username || user.name || user.email || '').trim();
  return candidate;
}
