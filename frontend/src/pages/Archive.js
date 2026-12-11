import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import axios from 'axios';
import { format } from 'date-fns';
import { fromDay, localDay, longDay, toDay } from '../utils/day';
import { Loading } from '../components/ui';

const opts = { withCredentials: true };

function Archive() {
  const { version } = useOutletContext();
  const [selected, setSelected] = useState(localDay());
  const [calendar, setCalendar] = useState([]);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    axios.get('/api/archive/calendar', opts)
      .then((res) => setCalendar((res.data.calendar || []).map((item) => toDay(item.date))))
      .catch((error) => console.error('Failed to load calendar:', error));
  }, [version]);

  useEffect(() => {
    let current = true;
    setData(null);
    setFailed(false);
    axios.get(`/api/archive/date/${selected}`, opts)
      .then((res) => current && setData(res.data))
      .catch(() => current && setFailed(true));
    return () => { current = false; };
  }, [selected, version]);

  const tasks = data?.tasks || [];
  const habits = data?.habits || [];
  const quiet = data && tasks.length === 0 && habits.length === 0;

  return (
    <>
      <h1>Archive</h1>
      <p className="lead">Everything you finished, day by day.</p>

      <div className="row" style={{ marginTop: 24 }}>
        {calendar.slice(0, 7).map((d) => (
          <button type="button" key={d} className="chip" aria-pressed={selected === d} onClick={() => setSelected(d)}>
            {format(fromDay(d), 'EEE d')}
          </button>
        ))}
        <input className="input auto" type="date" value={selected} max={localDay()} onChange={(e) => e.target.value && setSelected(e.target.value)} aria-label="Pick a date" />
      </div>

      <h2>{longDay(fromDay(selected))}</h2>

      {!data && !failed && <Loading label="Looking back" />}
      {failed && <div className="note">That day didn't load. Check that the server is running and pick it again.</div>}
      {quiet && <div className="note">Nothing was recorded on this day. Rest days count too.</div>}

      {data?.summary?.praise && !quiet && <div className="note" style={{ marginTop: 8 }}>{data.summary.praise}</div>}

      {tasks.length > 0 && (
        <>
          <h2>Tasks ({tasks.length})</h2>
          <div className="list">
            {tasks.map((t) => (
              <div className="item" key={t.id}>
                <div className="grow">
                  {t.title}
                  {t.description && <span className="detail">{t.description}</span>}
                </div>
                {t.completed_at && <span className="small mute">{format(new Date(t.completed_at), 'HH:mm')}</span>}
              </div>
            ))}
          </div>
        </>
      )}

      {habits.length > 0 && (
        <>
          <h2>Habits ({habits.length})</h2>
          <div className="list">
            {habits.map((h) => (
              <div className="item" key={h.id}>
                <div className="grow">
                  {h.name}
                  {h.notes && <span className="detail">{h.notes}</span>}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export default Archive;
