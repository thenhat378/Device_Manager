export async function parseJsonSafe<T = any>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  if (!text) {
    return {} as T;
  }
  if (contentType.includes('application/json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
    try {
      return JSON.parse(text) as T;
    } catch {
      // Fall through to descriptive non-JSON error object
    }
  }
  return {
    error: `Máy chủ API trả về dữ liệu không phải JSON (HTTP ${res.status}). Vui lòng kiểm tra cấu hình triển khai máy chủ /api.`
  } as T;
}
