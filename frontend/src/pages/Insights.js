import React, { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import { describeError } from '../utils/errors';
import { ConfirmDialog, Loading } from '../components/ui';

const opts = { withCredentials: true };

const TRENDS = {
  improving: 'That is going up compared with earlier in this period.',
  declining: 'That is a little lower than earlier in this period. Quieter weeks happen.',
  stable: 'That has been steady across this period.'
};

const bestTime = (hour) => {
  if (hour >= 5 && hour < 12) return 'Mornings are your best time';
  if (hour >= 12 && hour < 17) return 'Afternoons are your best time';
  if (hour >= 17 && hour < 22) return 'Evenings are your best time';
  return 'You do your best work late at night';
};

// Every hour between the first and last active one, so gaps stay visible.
const fillHours = (rows) => {
  const counts = new Map(rows.map((r) => [Number(r.hour), Number(r.count)]));
  if (counts.size === 0) return [];
  const from = Math.min(...counts.keys());
  const to = Math.max(...counts.keys());
  return Array.from({ length: to - from + 1 }, (_, i) => ({ hour: from + i, count: counts.get(from + i) || 0 }));
};

function HourChart({ rows }) {
  const max = Math.max(...rows.map((r) => r.count));
  const every = rows.length > 14 ? 2 : 1;
  return (
    <>
      <div className="bars">
        {rows.map((r) => (
          <div key={r.hour} tabIndex={0} data-tip={`${r.hour}:00, ${r.count} ${r.count === 1 ? 'task' : 'tasks'}`} aria-label={`${r.hour}:00, ${r.count} tasks`}>
            <i style={{ height: `${(r.count / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axis" aria-hidden="true">{rows.map((r, i) => <span key={r.hour}>{i % every === 0 ? r.hour : ''}</span>)}</div>
      <details>
        <summary>View as a table</summary>
        <table>
          <thead><tr><th>Hour</th><th>Tasks finished</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.hour}><td>{r.hour}:00</td><td>{r.count}</td></tr>)}</tbody>
        </table>
      </details>
    </>
  );
}

function Report({ insights }) {
  const { productivityTrends, timeOfDay, procrastination, habitConsistency } = insights;
  const hours = fillHours(timeOfDay.hourlyDistribution || []);
  const finishedSomething = hours.length > 0;

  return (
    <>
      {finishedSomething ? (
        <>
          <h2>You finish about {productivityTrends.avgTasksPerDay} {productivityTrends.avgTasksPerDay === 1 ? 'task' : 'tasks'} a day</h2>
          <p>{TRENDS[productivityTrends.trend]}</p>

          {timeOfDay.peakHour !== null && (
            <>
              <h2>{bestTime(timeOfDay.peakHour)}</h2>
              <p>Most tasks get finished around {timeOfDay.peakHour}:00. Try putting the hardest one there.</p>
              <HourChart rows={hours} />
            </>
          )}

          <h2>Tasks take about {procrastination.avgHours} hours to finish</h2>
          <p>{procrastination.delayedPercent}% waited more than a day. {procrastination.summary}</p>
        </>
      ) : (
        <div className="note">No finished tasks in this period yet. Once you complete a few, your patterns show up here.</div>
      )}

      {habitConsistency.habits.length > 0 ? (
        <>
          <h2>Your habits average a {habitConsistency.avgStreak} day streak</h2>
          <div className="list">
            {habitConsistency.habits.map((h, i) => (
              <div className="item" key={i}>
                <span className="grow">{h.name}</span>
                <span className="mute">{h.streak || 0} {h.streak === 1 ? 'day' : 'days'}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <h2>Habits</h2>
          <p className="mute">No active habits yet.</p>
        </>
      )}
    </>
  );
}

function Insights() {
  const { version } = useOutletContext();
  const [days, setDays] = useState(30);
  const [insights, setInsights] = useState(null);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(`/api/insights/behavioral?days=${days}`, opts);
      setInsights(res.data.success ? res.data.insights : null);
    } catch (error) {
      console.error('Failed to load insights:', error);
      setInsights(null);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => { load(); }, [load, version]);

  const resetGoals = async () => {
    try {
      await axios.delete('/api/profile/goals', opts);
      toast.success('Your goals have been reset.');
      load();
    } catch (error) {
      toast.error(`Couldn't reset your goals: ${describeError(error)}`);
    }
  };

  return (
    <>
      <h1>Insights</h1>
      <p className="lead">A gentle look back, so you can plan around how you actually work.</p>
      <div className="seg" role="group" aria-label="Time range" style={{ marginTop: 24 }}>
        {[7, 30, 90].map((d) => (
          <button type="button" key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>
        ))}
      </div>

      {loading && <Loading label="Looking at your patterns" />}
      {!loading && insights && <Report insights={insights} />}
      {!loading && !insights && (
        <div className="note">
          Insights didn't load.
          <div className="row"><button type="button" className="btn" onClick={load}>Try again</button></div>
        </div>
      )}

      <p style={{ marginTop: 48 }}><button type="button" className="link" onClick={() => setResetting(true)}>Reset my goals</button></p>
      {resetting && (
        <ConfirmDialog
          title="Reset your goals?"
          body="This deletes your setup answers, your habits and any tasks that were suggested for you. Tasks you wrote yourself stay. It cannot be undone."
          confirmLabel="Reset goals"
          onConfirm={resetGoals}
          onClose={() => setResetting(false)}
        />
      )}
    </>
  );
}

export default Insights;
