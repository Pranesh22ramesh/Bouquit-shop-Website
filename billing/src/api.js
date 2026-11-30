export async function api(path, { body, headers, ...options } = {}) {
  const response = await fetch('/api/billing' + path, {
    ...options,
    credentials: 'same-origin',
    headers: {
      'X-Requested-With': 'petals-billing',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    if (response.status === 401 && path !== '/session') window.dispatchEvent(new Event('billing-expired'));
    throw Object.assign(new Error(result?.message || 'The billing service could not complete the request.'), { status: response.status });
  }
  return response.headers.get('Content-Disposition') ? response.blob() : response.json();
}

export async function download(path, filename) {
  const blob = await api(path);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
