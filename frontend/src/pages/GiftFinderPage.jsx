import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import SeoHead from '../seo/SeoHead';

export default function GiftFinderPage() {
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
    <h1>Find a flower gift</h1>
    <div className="studio-grid">
      <form className="studio-options" onSubmit={find}>
        <label>Occasion<select value={occasion} onChange={(event) => setOccasion(event.target.value)}>
          <option value="">Choose an occasion</option><option>Birthday</option><option>Anniversary</option>
          <option>Thank you</option><option value="wedding">Wedding or ceremony</option><option>Just because</option>
        </select></label>
        <label>Design preference<select name="design">
          <option value="">Suggested collection</option><option>Bouquets</option><option>Bridal Flowers</option><option>Hairstyles</option>
        </select></label>
        <label>Maximum budget (₹)<input type="number" name="budget" min="1" max="1000000" /></label>
        <label>Flower or design name<input name="search" maxLength={100} placeholder="Optional" /></label>
        <button className="button">See available designs</button>
      </form>
      <figure className="studio-photo"><img src="/gallery/bouquet/bouquet10.jpg" alt="A bouquet from the shop collection" width="640" height="640" /></figure>
    </div>
  </div>;
}
