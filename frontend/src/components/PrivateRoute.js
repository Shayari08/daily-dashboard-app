import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import axios from 'axios';
import { FullPage, Loading } from './ui';

/**
 * Protects routes requiring authentication.
 * - If signed out (401), redirects to /login.
 * - If authenticated, renders the requested page.
 * - If server is waking up or unreachable, provides a retry button.
 */
function PrivateRoute({ children }) {
  const [status, setStatus] = useState('loading'); // loading | authenticated | anonymous | error

  const checkAuth = async () => {
    setStatus('loading');
    try {
      await axios.get('/api/auth/me', { withCredentials: true });
      setStatus('authenticated');
    } catch (error) {
      // 401 = genuinely signed out. Anything else (timeout, server waking up) is NOT "signed out".
      setStatus(error.response?.status === 401 ? 'anonymous' : 'error');
    }
  };

  useEffect(() => {
    checkAuth();
  }, []);

  if (status === 'loading') {
    return <FullPage><Loading label="Opening your day" /></FullPage>;
  }

  if (status === 'anonymous') return <Navigate to="/login" replace />;

  if (status === 'error') {
    return (
      <FullPage>
        <h1>Your day didn't load</h1>
        <p className="lead">The server may be waking up. This can take up to a minute on the free tier.</p>
        <p style={{ marginTop: 24 }}><button type="button" className="btn primary" onClick={checkAuth}>Try again</button></p>
      </FullPage>
    );
  }

  return children;
}

export default PrivateRoute;
