const TOKEN_KEY = 'smartprint_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) {
      setToken(null);
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function formatINR(paise) {
  const rupees = (Number(paise) || 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: rupees % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function rupeesToPaise(val) {
  const num = parseFloat(val);
  if (Number.isNaN(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function paiseToRupees(paise) {
  return ((Number(paise) || 0) / 100).toFixed(2).replace(/\.00$/, '');
}
