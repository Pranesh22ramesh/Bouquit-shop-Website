import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <section className="page-width policy-page">
      <Helmet>
        <title>Page not found | Midhunyas Petals</title>
        <meta name="robots" content="noindex, follow" />
      </Helmet>
      <h1>Page not found</h1>
      <p>Check the address or find your way back to the flower collection.</p>
      <div className="button-row">
        <Link className="button" to="/gallery">Shop flowers</Link>
        <Link className="text-link" to="/">Go home</Link>
      </div>
    </section>
  );
}
