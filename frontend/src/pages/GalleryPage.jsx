import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import CatalogActions from '../components/CatalogActions';
import CatalogSearch from '../components/CatalogSearch';
import { galleryService } from '../api/galleryService';
import SeoHead from '../seo/SeoHead';

const money = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const sorts = ['latest', 'price-low', 'price-high'];

export default function GalleryPage() {
  const [params, setParams] = useSearchParams();
  const search = (params.get('q') || '').trim().slice(0, 100);
  const category = (params.get('category') || '').trim().slice(0, 60);
  const sort = sorts.includes(params.get('sort')) ? params.get('sort') : 'latest';
  const requested = Number(params.get('page'));
  const page = Number.isInteger(requested) && requested > 0 && requested <= 10000 ? requested : 1;
  const requestedBudget = params.get('budget') || '';
  const budget = /^\d{1,7}(?:\.\d{1,2})?$/.test(requestedBudget) && Number(requestedBudget) >= 1 && Number(requestedBudget) <= 1000000 ? requestedBudget : undefined;
  const available = params.get('available') === 'true' ? 'true' : undefined;
  const filters = { search, category, sort, page, budget, available };
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['catalog', filters],
    queryFn: ({ signal }) => galleryService.catalog(filters, signal),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ['catalog-categories'],
    queryFn: () => galleryService.categories(),
    staleTime: 60_000,
  });

  const pageUrl = (nextPage) => {
    const next = new URLSearchParams(params);
    if (nextPage > 1) next.set('page', nextPage);
    else next.delete('page');
    return { search: next.toString() };
  };

  function changeFilter(key, value) {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  }

  return (
    <div className="page-width shop-page">
      <SeoHead seoOverride={{ title: 'Shop flowers | Midhunyas Petals' }} />
      <p className="eyebrow">The collection</p>
      <h1>Find flowers for your occasion</h1>
      <div className="catalog-toolbar">
        <CatalogSearch key={search} initialValue={search} onSearch={(value) => changeFilter('q', value)} />
        <label>
          Sort by
          <select value={sort} onChange={(event) => changeFilter('sort', event.target.value)}>
            <option value="latest">Latest designs</option>
            <option value="price-low">Price: low to high</option>
            <option value="price-high">Price: high to low</option>
          </select>
        </label>
      </div>
      <div className="button-row">
        <Link className="text-link" to="/gift-finder">Find a gift</Link>
        {budget && <button className="button secondary" onClick={() => changeFilter('budget', '')}>Remove {money.format(Number(budget))} budget</button>}
        {available && <button className="button secondary" onClick={() => changeFilter('available', '')}>Include unavailable designs</button>}
      </div>
      <nav className="category-nav" aria-label="Flower categories">
        {[{ value: '', label: 'All flowers' }, ...categories].map(({ value, label }) => (
          <button key={value} className={category === value ? 'selected' : ''} aria-pressed={category === value}
            onClick={() => changeFilter('category', value)}>
            {label}
          </button>
        ))}
      </nav>

      {isPending && <div role="status" className="loading-state"><span className="loading-spinner" />Loading flowers…</div>}
      {isError && (
        <div role="alert" className="empty-state">
          <h2>We couldn’t load the collection</h2>
          <button className="button" onClick={() => refetch()}>Try again</button>
        </div>
      )}
      {data && !data.products.length && (
        <div className="empty-state">
          <h2>{data.totalProducts ? 'This page is unavailable' : 'No designs found'}</h2>
          {data.totalProducts
            ? <Link className="button secondary" to={pageUrl(1)}>View first page</Link>
            : <button className="button secondary" onClick={() => setParams({})}>Clear filters</button>}
        </div>
      )}
      {data?.products.length > 0 && (
        <>
          <p className="results-count" role="status">
            {data.totalProducts} {data.totalProducts === 1 ? 'design' : 'designs'} · Page {page} of {data.totalPages}
          </p>
          <div className="product-grid">
            {data.products.map((product) => (
              <article className="catalog-card" key={product.id}>
                <Link to={`/product/${product.id}`}>
                  <div className="catalog-image">
                    <img src={product.image || '/logo.png'} alt="" loading="lazy" width="480" height="540" />
                  </div>
                  <p>{product.category}</p>
                  <h2>{product.name}</h2>
                  <div className="product-price">
                    {money.format(product.badge === 'Offer' ? product.offerPrice ?? product.price : product.price)}
                  </div>
                </Link>
                <span className="product-availability">{product.status === 'Unavailable' ? 'Currently unavailable' : 'View design & options'}</span>
                <CatalogActions product={product} />
              </article>
            ))}
          </div>
          {data.totalPages > 1 && (
            <nav className="catalog-pagination" aria-label="Collection pages">
              {page > 1 && <Link className="button secondary" to={pageUrl(page - 1)} rel="prev">Previous</Link>}
              {page < data.totalPages && page < 10000 && <Link className="button secondary" to={pageUrl(page + 1)} rel="next">Next</Link>}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
