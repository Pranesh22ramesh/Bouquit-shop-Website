import { useLanguage } from '../context/LanguageContext';
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import SeoHead from '../seo/SeoHead';

export default function GiftFinderPage() {
  const { t } = useLanguage();
  const [occasion, setOccasion] = useState('');
  const navigate = useNavigate();
  function find(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams({ available: 'true', sort: 'price-low' });
    const design = form.get('design') || (occasion === 'wedding' ? 'Bridal Flowers' : 'Bouquets');
    params.set('category', design);
    if (form.get('budget')) params.set('budget', form.get('budget'));
    if (form.get('search').trim()) params.set('q', form.get('search').trim());
    navigate('/gallery?' + params.toString());
  }
  return <div className="page-width studio-page">
    <SeoHead seoOverride={{ title: 'Find a flower gift | Midhunyas Petals' }} />
    <h1>{t("Find a flower gift")}</h1>
    <div className="studio-grid">
      <form className="studio-options" onSubmit={find}>
        <label>{t("Occasion")}<select value={occasion} onChange={(event) => setOccasion(event.target.value)}>
          <option value="">{t("Choose an occasion")}</option><option value="Birthday">{t("Birthday")}</option><option value="Anniversary">{t("Anniversary")}</option>
          <option value="Thank you">{t("Thank you")}</option><option value="wedding">{t("Wedding or ceremony")}</option><option value="Just because">{t("Just because")}</option>
        </select></label>
        <label>{t("Design preference")}<select name="design">
          <option value="">{t("Suggested collection")}</option><option value="Bouquets">{t("Bouquets")}</option><option value="Bridal Flowers">{t("Bridal Flowers")}</option><option value="Hairstyles">{t("Hairstyles")}</option>
        </select></label>
        <label>{t("Maximum budget (₹)")}<input type="number" name="budget" min="1" max="1000000" /></label>
        <label>{t("Flower or design name")}<input name="search" maxLength={100} placeholder={t("Optional")} /></label>
        <button className="button">{t("See available designs")}</button>
      </form>
      <figure className="studio-photo"><img src="/gallery/bouquet/bouquet10.jpg" alt={t("A bouquet from the shop collection")} width="640" height="640" /></figure>
    </div>
  </div>;
}
