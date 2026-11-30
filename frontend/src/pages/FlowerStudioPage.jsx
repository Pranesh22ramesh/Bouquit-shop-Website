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
    <h1>{title}</h1>
    <p className="page-intro">{bridal
      ? 'Tell us your wedding date, outfit colours and the designs you need. The shop will confirm options and prepare a quote.'
      : 'Plan a bouquet with your preferred flowers and finishing touches. Ask the shop to confirm availability and quote your design.'}</p>
    <div className="studio-grid">
      <figure className="studio-photo">
        <img src={pictures[design]} alt={bridal ? 'Example from the bridal collection' : 'Example bouquet from the shop'} width="640" height="640" />
        <figcaption>Example from the shop collection</figcaption>
      </figure>
      <form className="studio-options" onSubmit={prepare} onChange={() => setPreview('')}>
        {bridal ? <label>Design<select name="Design" value={design} onChange={(event) => setDesign(event.target.value)}>
          <option value="bridal">Bridal jadai</option><option value="hair">Hairstyle flowers</option><option value="garland">Wedding garlands</option>
        </select></label> : <label>Preferred flowers<input name="Flowers" maxLength={120} placeholder="For example, roses or mixed flowers" /></label>}
        <div className="studio-fields">
          <label>{bridal ? 'Wedding date' : 'Occasion date'}<input name="Occasion date" type="date" /></label>
          <label>{bridal ? 'Number of pieces' : 'Approximate stem count'}<input name="Quantity" type="number" min="1" max="1000" /></label>
        </div>
        <fieldset className="studio-colours">
          <legend>Colour swatches</legend>
          <label>Main colour<input type="color" value={primary} onChange={(event) => setPrimary(event.target.value)} /></label>
          <label>Accent colour<input type="color" value={accent} onChange={(event) => setAccent(event.target.value)} /></label>
        </fieldset>
        {!bridal && <div className="studio-fields">
          <label>Wrapping<input name="Wrapping" maxLength={70} placeholder="Your preferred wrapping" /></label>
          <label>Ribbon<input name="Ribbon" maxLength={70} placeholder="Your preferred ribbon" /></label>
        </div>}
        <label>Budget (₹)<input name="Budget (INR)" type="number" min="1" max="1000000" /></label>
        <label>{bridal ? 'Outfit or wedding theme' : 'Gift message'}
          <textarea name={bridal ? 'Outfit or theme' : 'Gift message'} maxLength={420} rows="3" />
        </label>
        <button type="submit" className="button">Review request</button>
        {preview && <section className="studio-note" aria-label="Request preview">
          <h2>Request preview</h2>
          <p style={{ whiteSpace: 'pre-line' }}>{preview}</p>
          {/^[1-9]\d{9,14}$/.test(phone)
            ? <a className="button" href={`https://wa.me/${phone}?text=${encodeURIComponent(preview)}`} target="_blank" rel="noopener noreferrer">Continue in WhatsApp</a>
            : <Link className="button" to="/contact">Contact the shop</Link>}
        </section>}
      </form>
    </div>
  </div>;
}
