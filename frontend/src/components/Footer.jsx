import { useLanguage } from '../context/LanguageContext';
import React from 'react';
import { Link } from 'react-router-dom';
export default function Footer() {
  const { t } = useLanguage();
  return <footer className="site-footer"><div className="page-width footer-grid"><div><Link to="/" className="wordmark"><span>MIDHUNYAS</span><small>PETALS / KARUR</small></Link><p>{t("Bouquets, bridal flowers and garlands.")}<br />{t("Karur, Tamil Nadu.")}</p></div><nav aria-label={t("Footer shop links")}><Link to="/gallery">{t("Browse flowers")}</Link><Link to="/contact">{t("Contact the shop")}</Link><Link to="/faq">{t("Ordering questions")}</Link></nav><nav aria-label={t("Policy links")}><Link to="/privacy">{t("Privacy policy")}</Link><Link to="/terms">{t("Terms & conditions")}</Link><button className="text-button" onClick={() => window.dispatchEvent(new Event('shop:cookie-settings'))}>{t("Cookie preferences")}</button></nav></div><div className="page-width footer-bottom"><span>&copy; {new Date().getFullYear()} Midhunyas Petals</span><a href="tel:+919942071721">+91 99420 71721</a><span>{t("Site updated")} <time dateTime="2026-11-17">17 November 2026</time></span></div></footer>;
}
