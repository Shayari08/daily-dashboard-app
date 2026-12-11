// Frame around every signed-in page: sidebar, top bar, companion, end of day, account.
import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import { describeError } from '../utils/errors';
import { localDay } from '../utils/day';
import Companion from './Companion';
import { ConfirmDialog, Dialog, Icon, ThemeButton } from './ui';

const opts = { withCredentials: true };
const SECTIONS = [
  ['/dashboard', 'today', 'Today'],
  ['/habits', 'habits', 'Habits'],
  ['/insights', 'insights', 'Insights'],
  ['/for-you', 'foryou', 'For you'],
  ['/archive', 'archive', 'Archive']
];

function DeleteAccount({ onClose }) {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');

  const next = async () => {
    if (step === 1) {
      if (typed !== 'DELETE') return setError('Type DELETE in capital letters.');
      setError('');
      return setStep(2);
    }
    try {
      await axios.delete('/api/profile/account', opts);
      onClose();
      navigate('/login');
    } catch (err) {
      setError(`Couldn't delete your account: ${describeError(err)}`);
    }
  };

  return (
    <Dialog
      title={step === 1 ? 'Delete your account' : 'Are you absolutely sure?'}
      onClose={onClose}
      actions={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn danger" onClick={next}>{step === 1 ? 'Continue' : 'Delete my account'}</button>
      </>}
    >
      {step === 1 ? (
        <>
          <p className="mute">This permanently deletes your account and all your data. It cannot be undone.</p>
          <label className="field">
            <span>Type DELETE to continue</span>
            <input className="input" value={typed} autoFocus onChange={(e) => { setTyped(e.target.value); setError(''); }} onKeyDown={(e) => e.key === 'Enter' && next()} />
          </label>
        </>
      ) : (
        <p className="mute">Every task, habit and insight will be gone.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </Dialog>
  );
}

function AppShell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [user, setUser] = useState(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState(null); // end-day | summary | account
  const [summary, setSummary] = useState(null);
  const [version, setVersion] = useState(0); // pages re-read their data when this changes

  useEffect(() => {
    axios.get('/api/auth/me', opts)
      .then((res) => setUser(res.data.user))
      .catch((error) => error.response?.status === 401 && navigate('/login', { replace: true }));
  }, [navigate]);

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);

  const changed = () => setVersion((v) => v + 1);
  const firstName = user?.name?.split(' ')[0] || '';

  const endDay = async () => {
    try {
      const done = await axios.get('/api/tasks?status=completed', opts);
      const count = (done.data.tasks || []).length;
      await axios.post('/api/tasks/reset-daily', {}, opts);
      const archive = await axios.post('/api/archive/daily', { date: localDay() }, opts);
      setSummary({ count, praise: archive.data.archive?.praise });
      setDialog('summary');
    } catch (error) {
      console.error('End of day failed:', error);
      toast.error(`Couldn't close the day: ${describeError(error)}`);
    }
    changed();
  };

  const logout = async () => {
    try {
      await axios.post('/api/auth/logout', {}, opts);
    } catch (error) {
      console.error('Failed to log out:', error);
    }
    navigate('/login');
  };

  const context = { user, firstName, version, openChat: () => setChatOpen(true) };
  const links = SECTIONS.map(([to, icon, label]) => (
    <NavLink key={to} to={to}><Icon name={icon} />{label}</NavLink>
  ));

  const overlays = (
    <>
      {chatOpen && <Companion onClose={() => setChatOpen(false)} onChanged={changed} />}

      {menuOpen && (
        <div className="menu" onKeyDown={(e) => e.key === 'Escape' && setMenuOpen(false)}>
          <p>{user?.email}</p>
          <button type="button" autoFocus onClick={logout}>Log out</button>
          <button type="button" className="destructive" onClick={() => { setMenuOpen(false); setDialog('account'); }}>Delete account</button>
          <button type="button" onClick={() => setMenuOpen(false)}>Close menu</button>
        </div>
      )}

      {dialog === 'end-day' && (
        <ConfirmDialog
          title="Ready to close the day?"
          body="Finished tasks move to your Archive and tomorrow starts fresh."
          confirmLabel="End my day"
          danger={false}
          onConfirm={endDay}
          onClose={() => setDialog((d) => (d === 'end-day' ? null : d))}
        />
      )}
      {dialog === 'summary' && summary && (
        <Dialog title="That's a day" onClose={() => setDialog(null)} actions={<button type="button" className="btn primary" onClick={() => setDialog(null)}>Close</button>}>
          <p>You finished {summary.count} {summary.count === 1 ? 'thing' : 'things'}.</p>
          {summary.praise && <p className="mute">{summary.praise}</p>}
        </Dialog>
      )}
      {dialog === 'account' && <DeleteAccount onClose={() => setDialog(null)} />}
    </>
  );

  if (pathname === '/focus') {
    return <><Outlet context={context} />{overlays}</>;
  }

  return (
    <>
      <div className="shell">
        <nav className="side" aria-label="Sections">
          <strong>Daily Dashboard</strong>
          {links}
          <button type="button" className="end" onClick={() => setDialog('end-day')}><Icon name="sunset" />End my day</button>
          <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen}>{firstName || 'Account'}</button>
        </nav>

        <div className="main">
          <div className="top">
            <button type="button" className="tool phone" onClick={() => setDialog('end-day')} aria-label="End my day"><Icon name="sunset" /></button>
            <button type="button" className="tool phone" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen}>{firstName || 'Account'}</button>
            {pathname === '/dashboard' && (
              <Link className="tool" to="/focus" aria-label="Focus"><Icon name="focus" /><span className="label">Focus</span></Link>
            )}
            <button type="button" className="tool" onClick={() => setChatOpen(true)} aria-label="Talk it through"><Icon name="chat" /><span className="label">Talk it through</span></button>
            <ThemeButton />
          </div>
          <main className="page"><Outlet context={context} /></main>
        </div>
      </div>
      <nav className="tabs" aria-label="Sections">{links}</nav>
      {overlays}
    </>
  );
}

export default AppShell;
