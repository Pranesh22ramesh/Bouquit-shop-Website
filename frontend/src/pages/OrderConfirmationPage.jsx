import { useLanguage } from '../context/LanguageContext';
import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
export default function OrderConfirmationPage() {
  const { t } = useLanguage();
 const [params] = useSearchParams(); const id = params.get('order') || ''; const [copyMessage, setCopyMessage] = useState('');
 const valid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
 const { user } = useAuth();
 const { data: order, isLoading, isError } = useQuery({
   queryKey: ['order', user?.id, id],
   enabled: valid && Boolean(user?.id),
   retry: false,
   queryFn: async ({ signal }) => (await api.get(`/orders/${id}`, { signal })).data,
 });
 return <article className="page-width policy-page"><p className="eyebrow">{t("YOUR ORDER")}</p>{isLoading ? <p role="status">{t("Loading order...")}</p> : isError || !order ? <><h1>{t("Order unavailable")}</h1><p>{t("We could not find an order you can access. Check My orders or contact the shop for help.")}</p></> : <><h1>{t("Order received")}</h1><p>{t("Order number:")} <strong>{order._id}</strong></p><p>{t("Status:")} {order.status}</p><p>{t("Total:")} {new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(order.totalPrice)}</p><p>{t("Payment:")} {order.paymentMethod}</p><p>{t("Last updated:")} <time dateTime={order.updatedAt}>{new Date(order.updatedAt || order.createdAt).toLocaleString('en-IN')}</time></p><div className="button-row"><button className="button secondary" onClick={async () => { try { await navigator.clipboard.writeText(order._id); setCopyMessage('Order number copied.'); } catch { setCopyMessage('Select the order number above to copy it.'); } }}>{t("Copy order number")}</button><button className="button secondary" onClick={() => window.print()}>{t("Print order")}</button></div><p role="status">{copyMessage}</p></>}<div className="button-row"><Link className="button" to="/my-orders">{t("View my orders")}</Link><Link className="text-link" to="/gallery">{t("Continue shopping")}</Link></div></article>;
}
