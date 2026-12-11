import React from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import useDay from '../hooks/useDay';
import { FullPage, Icon, Loading, TaskRow, ThemeButton } from '../components/ui';

function Focus() {
  const { version, openChat } = useOutletContext();
  const day = useDay(version);
  const task = day.queue[0];

  const top = (
    <>
      <button type="button" className="tool" onClick={openChat}><Icon name="chat" />I'm stuck</button>
      <ThemeButton />
      <Link className="tool" to="/dashboard"><Icon name="close" />Leave focus</Link>
    </>
  );

  let body;
  if (day.status === 'loading') body = <Loading label="Finding your next thing" />;
  else if (day.status === 'error') {
    body = (
      <>
        <h1>Your day didn't load</h1>
        <button type="button" className="btn primary" onClick={day.reload}>Try again</button>
      </>
    );
  } else if (!task) {
    body = (
      <>
        <h1>That was everything. Rest well.</h1>
        <Link className="btn" to="/dashboard">Back to today</Link>
      </>
    );
  } else {
    body = (
      <>
        <p className="mute">Just this, for now.</p>
        <h1 aria-live="polite">{task.title}</h1>
        {task.subtasks?.length > 0 && (
          <div>
            <div className="focus-subs">
              {task.subtasks.map((s) => (
                <TaskRow key={s.id} title={s.title} done={s.status === 'completed'} onToggle={() => day.setTaskStatus(s.id, s.status === 'completed' ? 'pending' : 'completed')} />
              ))}
            </div>
          </div>
        )}
        <div className="row actions">
          <button type="button" className="btn primary" onClick={() => day.setTaskStatus(task.id, 'completed')}>Done</button>
          {day.queue.length > 1 && <button type="button" className="link" onClick={() => day.skip(task.id)}>Not now</button>}
        </div>
      </>
    );
  }

  return <FullPage className="focus" top={top}>{body}</FullPage>;
}

export default Focus;
