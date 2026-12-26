const API_BASE = (import.meta.env.VITE_API_URL || window.location.origin).replace(/\/+$/, '');

function getAuthHeaders() {
  const token = localStorage.getItem('auth_token');
  if (!token) return {};

  let brandId;
  try {
    const user = JSON.parse(localStorage.getItem('auth_user') || 'null');
    brandId = user?.brand_id;
  } catch {
    brandId = undefined;
  }

  return {
    Authorization: `Bearer ${token}`,
    ...(brandId ? { 'x-brand-id': brandId } : {}),
  };
}

export async function apiFetch(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...getAuthHeaders(),
    ...options.headers,
  };

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: options.credentials || 'include',
    headers,
  });

  if (response.status === 401) {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_user');
    window.location.hash = '#/login';
    throw new Error('Session expired');
  }

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || data.message || 'Request failed');
  }

  return data;
}
