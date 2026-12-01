import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { authService } from '../api/authService';
import { useAuth } from '../context/AuthContext';

export default function VerifyEmailPage() {
  const { user, refreshUser } = useAuth();
  const [token] = useState(() => window.location.hash.slice(1));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await authService.verifyEmail(token);
      setDone(true);
      setMessage('Your email is verified.');
      if (user) await refreshUser();
    } catch (failure) {
      setError(failure.response?.data?.message || 'Email verification could not be completed. Try again.');
    } finally { setBusy(false); }
  }

  async function resend() {
    setBusy(true);
    setError('');
    try {
      const result = await authService.resendVerification();
      setMessage(result.verificationDelivery === 'sent' ? 'Verification email sent. Check your inbox and spam folder.' : 'Email verification is not required for your account.');
    } catch (failure) {
      setError(failure.response?.data?.message || 'Could not send the email. Try again later.');
    } finally { setBusy(false); }
  }

  return <section className="page-width policy-page">
    <Helmet><title>Verify your email | Midhunya’s Petals</title><meta name="robots" content="noindex, nofollow" /></Helmet>
    <h1>Verify your email</h1>
    {message && <p className="form-success" role="status">{message}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {done || user?.emailVerified
      ? <Link to={user ? '/gallery' : '/login'} className="button">Continue</Link>
      : <>
        {!token && <p>Open the link sent to your inbox to confirm your email.</p>}
        <div className="button-row">
          {token && <button type="button" className="button" disabled={busy} onClick={confirm}>Confirm email</button>}
          {user ? <button type="button" className="button secondary" disabled={busy} onClick={resend}>Send a new link</button>
            : <Link to="/login">Sign in to request a new link</Link>}
        </div>
      </>}
  </section>;
}
