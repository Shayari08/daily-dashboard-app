import React, { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import axios from 'axios';
import useDay from '../hooks/useDay';
import { ConfirmDialog, Icon, Loading } from '../components/ui';

const opts = { withCredentials: true };

const target = (g) => {
  if (g.frequency === 'daily') return 7;
  if (g.frequency === 'specific_days') return g.specific_days?.length || 1;
  return g.times_per_week || 1;
};

const howOften = (g) => {
  if (g.frequency === 'daily') return 'Every day';
  if (g.frequency === 'specific_days') return (g.specific_days || []).map((d) => d.slice(0, 3)).join(', ');
  return g.times_per_week === 1 ? 'Once a week' : `${g.times_per_week} times a week`;
};

const history = (g) => {
  if (g.streak > 0) return `${g.streak} day streak`;
  const total = Number(g.total_completions) || 0;
  return total > 0 ? `${total} ${total === 1 ? 'check-in' : 'check-ins'} so far` : 'Not started yet';
};

function Habits() {
  const { version } = useOutletContext();
  const day = useDay(version);
  const [title, setTitle] = useState('');
  const [times, setTimes] = useState(0); // 0 = every day
  const [deleting, setDeleting] = useState(null);

  const add = async (e) => {
    e.preventDefault();
    const value = title.trim();
    if (!value) return;
    const body = {
      title: value,
      category: 'Habit',
      frequency: times === 0 ? 'daily' : 'x_per_week',
      timesPerWeek: times === 0 ? 7 : times
    };
    const ok = await day.run(() => axios.post('/api/recurring-goals', body, opts), "Couldn't add the habit");
    if (ok) {
      setTitle('');
      setTimes(0);
    }
  };

  if (day.status === 'loading') return <Loading label="Gathering your habits" />;

  return (
    <>
      <h1>Habits</h1>
      <p className="lead">Small things you want to keep doing. The ones due today also show on your Today page.</p>

      {day.habits.length === 0 ? (
        <div className="note">No habits yet. Pick one small thing below.</div>
      ) : (
        <div className="list" style={{ marginTop: 32 }}>
          {day.habits.map((g) => {
            const total = target(g);
            const done = Math.min(g.times_completed_this_week || 0, total);
            return (
              <div className="item wrap" key={g.id}>
                <div className="grow">
                  <div className="strong">{g.title}</div>
                  <div className="small mute">{howOften(g)}. {history(g)}</div>
                </div>
                <div className="dots" role="img" aria-label={`${done} of ${total} this week`}>
                  {Array.from({ length: total }, (_, i) => <i key={i} className={i < done ? 'f' : ''} />)}
                </div>
                <button type="button" className="btn" disabled={g.completed_today} onClick={() => day.checkIn(g.id)}>
                  {g.completed_today ? 'Done today' : 'Check in'}
                </button>
                <button type="button" className="tool" aria-label={`Delete ${g.title}`} onClick={() => setDeleting(g)}><Icon name="trash" /></button>
              </div>
            );
          })}
        </div>
      )}

      <form onSubmit={add}>
        <h2>Start a new one</h2>
        <label className="field">
          <span>What would you like to keep doing?</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example, stretch for ten minutes" />
        </label>
        <div className="field">
          <span>How often?</span>
          <div className="chips">
            {[0, 1, 2, 3, 4, 5, 6].map((n) => (
              <button type="button" key={n} className="chip" aria-pressed={times === n} onClick={() => setTimes(n)}>
                {n === 0 ? 'Every day' : `${n}× a week`}
              </button>
            ))}
          </div>
        </div>
        <div className="row" style={{ marginTop: 20 }}><button type="submit" className="btn primary" disabled={!title.trim()}>Add habit</button></div>
      </form>

      {deleting && (
        <ConfirmDialog
          title="Delete this habit?"
          body={deleting.title}
          confirmLabel="Delete"
          onConfirm={() => day.run(() => axios.delete(`/api/recurring-goals/${deleting.id}`, opts), "Couldn't delete the habit")}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}

export default Habits;
