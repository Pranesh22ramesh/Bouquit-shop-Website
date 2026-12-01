import React, { useState } from 'react';
import api from '../api/axios';

export default function OrderReferences({ order }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ids = [...new Set((order.orderItems || []).map((item) => item.customization?.referenceImageId).filter(Boolean))];
  if (!ids.length) return null;

  async function download(id) {
    setBusy(true);
    setError('');
    try {
      const result = await api.get('/orders/' + encodeURIComponent(order.id || order._id) + '/reference/' + encodeURIComponent(id), { responseType: 'blob' });
      const url = URL.createObjectURL(result.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'order-reference.webp';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch { setError('The reference photo could not be downloaded.'); }
    finally { setBusy(false); }
  }

  return <div className="mt-3">
    {ids.map((id, index) => <button key={id} className="button secondary" type="button" disabled={busy} onClick={() => download(id)}>
      Download reference photo{ids.length > 1 ? ' ' + (index + 1) : ''}
    </button>)}
    {error && <p role="alert">{error}</p>}
  </div>;
}
