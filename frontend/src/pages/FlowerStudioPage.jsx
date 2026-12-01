import { useLanguage } from '../context/LanguageContext';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useSeoConfig } from '../seo/useSeo';
import SeoHead from '../seo/SeoHead';

const pictures = {
  bouquet: '/gallery/bouquet/bouquet1.jpg',
  bridal: '/gallery/bridal/flower11.jpg',
  hair: '/gallery/hairstyle/hairstyle_1.jpg',
  garland: '/gallery/garlands/garland9.jpg',
};

export default function FlowerStudioPage({ bridal = false }) {
  const { t } = useLanguage();
  const config = useSeoConfig();
  const [design, setDesign] = useState(bridal ? 'bridal' : 'bouquet');
  const [primary, setPrimary] = useState('#651f3c');
  const [accent, setAccent] = useState('#d9b8b8');
  const [preview, setPreview] = useState('');
  const title = bridal ? 'Bridal flower studio' : 'Build your own bouquet';
  const phone = config.whatsapp?.replace(/[^0-9]/g, '') || '';

  function prepare(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const messages = [title];
    for (const [label, value] of fields) {
      if (value && label !== 'Design') messages.push(label + ': ' + value);
    }
    if (bridal) messages.push('Design: ' + ({ bridal: 'Bridal jadai', hair: 'Hairstyle flowers', garland: 'Wedding garlands' }[design]));
    messages.push('Preferred colours: ' + primary + ' and ' + accent);
    setPreview(messages.join('\n'));
  }

  return <div className="page-width studio-page">
    <SeoHead seoOverride={{ title: title + ' | Midhunyas Petals', description: bridal
      ? 'Plan bridal jadai, wedding garlands and hairstyle flowers with Midhunyas Petals in Karur.'
      : 'Plan a custom gift bouquet with Midhunyas Petals in Karur.' }} />
    <h1>{t(title)}</h1>
    <p className="page-intro">{bridal
      ? t("Tell us your wedding date, outfit colours and the designs you need. The shop will confirm options and prepare a quote.")
      : t("Plan a bouquet with your preferred flowers and finishing touches. Ask the shop to confirm availability and quote your design.")}</p>
    <div className="studio-grid">
      <figure className="studio-photo">
        <img src={pictures[design]} alt={bridal ? t("Example from the bridal collection") : t("Example bouquet from the shop")} width="640" height="640" />
        <figcaption>{t("Example from the shop collection")}</figcaption>
      </figure>
      <form className="studio-options" onSubmit={prepare} onChange={() => setPreview('')}>
        {bridal ? <label>{t("Design")}<select name="Design" value={design} onChange={(event) => setDesign(event.target.value)}>
          <option value="bridal">{t("Bridal jadai")}</option><option value="hair">{t("Hairstyle flowers")}</option><option value="garland">{t("Wedding garlands")}</option>
        </select></label> : <label>{t("Preferred flowers")}<input name="Flowers" maxLength={120} placeholder={t("For example, roses or mixed flowers")} /></label>}
        <div className="studio-fields">
          <label>{bridal ? t("Wedding date") : t("Occasion date")}<input name="Occasion date" type="date" /></label>
          <label>{bridal ? t("Number of pieces") : t("Approximate stem count")}<input name="Quantity" type="number" min="1" max="1000" /></label>
        </div>
        <fieldset className="studio-colours">
          <legend>{t("Colour swatches")}</legend>
          <label>{t("Main colour")}<input type="color" value={primary} onChange={(event) => setPrimary(event.target.value)} /></label>
          <label>{t("Accent colour")}<input type="color" value={accent} onChange={(event) => setAccent(event.target.value)} /></label>
        </fieldset>
        {!bridal && <div className="studio-fields">
          <label>{t("Wrapping")}<input name="Wrapping" maxLength={70} placeholder={t("Your preferred wrapping")} /></label>
          <label>{t("Ribbon")}<input name="Ribbon" maxLength={70} placeholder={t("Your preferred ribbon")} /></label>
        </div>}
        <label>{t("Budget (₹)")}<input name="Budget (INR)" type="number" min="1" max="1000000" /></label>
        <label>{bridal ? t("Outfit or wedding theme") : t("Gift message")}
          <textarea name={bridal ? 'Outfit or theme' : 'Gift message'} maxLength={420} rows="3" />
        </label>
        <button type="submit" className="button">{t("Review request")}</button>
        {preview && <section className="studio-note" aria-label={t("Request preview")}>
          <h2>{t("Request preview")}</h2>
          <p style={{ whiteSpace: 'pre-line' }}>{preview}</p>
          {/^[1-9]\d{9,14}$/.test(phone)
            ? <a className="button" href={`https://wa.me/${phone}?text=${encodeURIComponent(preview)}`} target="_blank" rel="noopener noreferrer">{t("Continue in WhatsApp")}</a>
            : <Link className="button" to="/contact">{t("Contact the shop")}</Link>}
        </section>}
      </form>
    </div>
  </div>;
}
