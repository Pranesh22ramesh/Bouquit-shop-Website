import React from 'react';
import { Link } from 'react-router-dom';
import FAQ from '../components/FAQ';
import SeoHead from '../seo/SeoHead';
export default function HomePage() {
  const collections = [['Bouquets', '/gallery/bouquet/collection.webp', 'Flowers to give'], ['Bridal Flowers', '/gallery/bridal/collection.webp', 'Flowers for the ceremony'], ['Hairstyles', '/gallery/hairstyle/collection.webp', 'The finishing detail']];
  return <><SeoHead seoOverride={{ title: 'Bouquets & bridal flowers in Karur | Midhunyas Petals', description: 'Browse bouquets, bridal flowers and garlands from Midhunyas Petals in Karur. Choose a design and contact the shop about your occasion.', schemaType: 'WebSite' }} />
    <section className="home-hero page-width">
      <div className="hero-copy">
        <p className="eyebrow">Florist in Karur, Tamil Nadu</p>
        <h1>Flowers for the moments <em>you’ll remember.</em></h1>
        <p>Gift bouquets, bridal jadai and flowers for your hair. Browse our designs or tell us what you have in mind.</p>
        <div className="button-row">
          <Link className="button" to="/gallery">Browse flowers</Link>
          <Link className="text-link" to="/bridal-studio">Explore bridal flowers</Link>
        </div>
      </div>
      <figure className="hero-photo">
        <picture>
          <source media="(max-width: 760px)" sizes="calc(100vw - 40px)"
            srcSet="/gallery/bouquet/hero-480.webp 480w, /gallery/bouquet/hero-640.webp 640w" />
          <img src="/gallery/bouquet/hero-800.webp"
            alt="A hand wrapped bouquet from the Midhunyas Petals collection" width="800" height="900" fetchPriority="high" />
        </picture>
      </figure>
    </section>
    <section className="collection-section page-width">
      <div className="section-heading"><h2>Shop by collection</h2><Link className="text-link" to="/gallery">View all designs</Link></div>
      <div className="collection-grid">
        {collections.map(([name, image, caption]) => (
          <Link key={name} className="collection-card" to={`/gallery?category=${encodeURIComponent(name)}`}>
            <div><img src={image} alt="" width="480" height="560" loading="lazy" /></div>
            <p>{caption}</p><h3>{name}</h3>
          </Link>
        ))}
      </div>
    </section>
    <section className="ordering-note">
      <div className="page-width">
        <h2>Build your own bouquet</h2>
        <p>Choose your colours, flowers and wrapping, then check availability and pricing with the shop.</p>
        <Link className="button secondary" to="/bouquet-studio">Plan a bouquet</Link>
      </div>
    </section>
    <div className="page-width"><FAQ /></div>
  </>;
}
