import { useLanguage } from '../context/LanguageContext';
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
  const { t } = useLanguage();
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
      <p className="eyebrow">{t("The collection")}</p>
      <h1>{t("Find flowers for your occasion")}</h1>
      <div className="catalog-toolbar">
        <CatalogSearch key={search} initialValue={search} onSearch={(value) => changeFilter('q', value)} />
        <label>
          {t("Sort by")}
          <select value={sort} onChange={(event) => changeFilter('sort', event.target.value)}>
            <option value="latest">{t("Latest designs")}</option>
            <option value="price-low">{t("Price: low to high")}</option>
            <option value="price-high">{t("Price: high to low")}</option>
          </select>
        </label>
      </div>
      <div className="button-row">
        <Link className="text-link" to="/gift-finder">{t("Find a gift")}</Link>
        {budget && <button className="button secondary" onClick={() => changeFilter('budget', '')}>
          {t('Remove {amount} budget', { amount: money.format(Number(budget)) })}
        </button>}
        {available && <button className="button secondary" onClick={() => changeFilter('available', '')}>{t("Include unavailable designs")}</button>}
      </div>
      <nav className="category-nav" aria-label={t("Flower categories")}>
        {[{ value: '', label: 'All flowers' }, ...categories].map(({ value, label }) => (
          <button key={value} className={category === value ? 'selected' : ''} aria-pressed={category === value}
            onClick={() => changeFilter('category', value)}>
            {t(label)}
          </button>
        ))}
      </nav>

      {isPending && <div role="status" className="loading-state"><span className="loading-spinner" />{t("Loading flowers…")}</div>}
      {isError && (
        <div role="alert" className="empty-state">
          <h2>{t("We couldn’t load the collection")}</h2>
          <button className="button" onClick={() => refetch()}>{t("Try again")}</button>
        </div>
      )}
      {data && !data.products.length && (
        <div className="empty-state">
          <h2>{data.totalProducts ? t("This page is unavailable") : t("No designs found")}</h2>
          {data.totalProducts
            ? <Link className="button secondary" to={pageUrl(1)}>{t("View first page")}</Link>
            : <button className="button secondary" onClick={() => setParams({})}>{t("Clear filters")}</button>}
        </div>
      )}
      {data?.products.length > 0 && (
        <>
          <p className="results-count" role="status">
            {t(data.totalProducts === 1 ? '{count} design · Page {page} of {total}' : '{count} designs · Page {page} of {total}',
              { count: data.totalProducts, page, total: data.totalPages })}
          </p>
          <div className="product-grid">
            {data.products.map((product) => (
              <article className="catalog-card" key={product.id}>
                <Link to={`/product/${product.id}`}>
                  <div className="catalog-image">
                    <img src={product.image || '/logo.png'} alt="" loading="lazy" width="480" height="540" />
                  </div>
                  <p>{t(product.category)}</p>
                  <h2>{product.name}</h2>
                  <div className="product-price">
                    {money.format(product.badge === 'Offer' ? product.offerPrice ?? product.price : product.price)}
                  </div>
                </Link>
                <span className="product-availability">{product.status === 'Unavailable' ? t("Currently unavailable") : t("View design & options")}</span>
                <CatalogActions product={product} />
              </article>
            ))}
          </div>
          {data.totalPages > 1 && (
            <nav className="catalog-pagination" aria-label={t("Collection pages")}>
              {page > 1 && <Link className="button secondary" to={pageUrl(page - 1)} rel="prev">{t("Previous")}</Link>}
              {page < data.totalPages && page < 10000 && <Link className="button secondary" to={pageUrl(page + 1)} rel="next">{t("Next")}</Link>}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
