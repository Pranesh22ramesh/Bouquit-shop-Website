import { useLanguage } from '../context/LanguageContext';
import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  const { t } = useLanguage();
  return (
    <section className="page-width policy-page">
      <Helmet>
        <title>Page not found | Midhunyas Petals</title>
        <meta name="robots" content="noindex, follow" />
      </Helmet>
      <h1>{t("Page not found")}</h1>
      <p>{t("Check the address or find your way back to the flower collection.")}</p>
      <div className="button-row">
        <Link className="button" to="/gallery">{t("Shop flowers")}</Link>
        <Link className="text-link" to="/">{t("Go home")}</Link>
      </div>
    </section>
  );
}
