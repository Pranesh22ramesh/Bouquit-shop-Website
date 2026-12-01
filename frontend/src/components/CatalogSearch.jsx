import { useLanguage } from '../context/LanguageContext';
import React, { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { galleryService } from '../api/galleryService';

export default function CatalogSearch({ initialValue = '', onSearch }) {
  const { t } = useLanguage();
  const id = useId();
  const [input, setInput] = useState(initialValue);
  const [suggestionQuery, setSuggestionQuery] = useState('');
  const search = input.trim();
  useEffect(() => {
    const timer = setTimeout(() => setSuggestionQuery(search), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const { data } = useQuery({
    queryKey: ['catalog-suggestions', suggestionQuery],
    queryFn: ({ signal }) => galleryService.catalog({ search: suggestionQuery, limit: 6 }, signal),
    enabled: suggestionQuery.length >= 2 && suggestionQuery === search && search !== initialValue,
    staleTime: 60_000,
  });
  const suggestions = suggestionQuery === search ? [...new Set(data?.products.map(({ name }) => name))] : [];

  return (
    <form className="catalog-search" onSubmit={(event) => { event.preventDefault(); onSearch(search); }}>
      <label className="sr-only" htmlFor={id}>{t("Search flowers")}</label>
      <input id={id} type="search" value={input} maxLength={100} list={`${id}-suggestions`}
        onChange={(event) => setInput(event.target.value)} placeholder={t("Search flowers")} autoComplete="off" />
      <datalist id={`${id}-suggestions`}>
        {suggestions.map((name) => <option value={name} key={name} />)}
      </datalist>
      <button className="button secondary" type="submit">{t("Search")}</button>
    </form>
  );
}
