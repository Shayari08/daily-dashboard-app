import React, { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import useDay from '../hooks/useDay';
import { greeting, longDay } from '../utils/day';
import { ConfirmDialog, Dialog, Icon, Loading, TaskRow } from '../components/ui';

const opts = { withCredentials: true };

function BreakdownDialog({ task, day, onClose }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const steps = text.split('\n').map((s) => s.trim().replace(/^\d+\.\s*/, '')).filter(Boolean);

  const save = async (request) => {
    setBusy(true);
    const ok = await day.run(request, "Couldn't add steps");
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog
      title="Break this into steps"
      onClose={onClose}
      actions={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn" disabled={busy} onClick={() => save(() => axios.post(`/api/tasks/${task.id}/ai-breakdown`, {}, opts))}>
          {busy ? 'Working…' : 'Suggest steps'}
        </button>
        <button type="button" className="btn primary" disabled={busy || steps.length === 0} onClick={() => save(() => axios.post(`/api/tasks/${task.id}/breakdown`, { subtasks: steps.map((title) => ({ title })) }, opts))}>
          Add steps
        </button>
      </>}
    >
      <p className="mute">{task.title}. Write one step per line, or ask for suggestions.</p>
      <textarea className="input" value={text} onChange={(e) => setText(e.target.value)} aria-label="Steps" autoFocus />
    </Dialog>
  );
}

function PendingTask({ task, day, onBreakdown, onDelete }) {
  const subtasks = task.subtasks || [];
  return (
    <>
      <TaskRow
        title={task.title}
        onToggle={() => day.setTaskStatus(task.id, 'completed')}
        extra={<>
          {task.description && <span className="detail">{task.description}</span>}
          {task.deadline && <span className="detail">Due {format(new Date(task.deadline), 'EEE d MMM')}</span>}
        </>}
      >
        <span className="acts">
          <button type="button" onClick={() => onBreakdown(task)}>Break down</button>
          <button type="button" onClick={() => onDelete(task)}>Delete</button>
        </span>
      </TaskRow>
      {subtasks.length > 0 && (
        <div className="subs">
          {subtasks.map((s) => (
            <TaskRow key={s.id} title={s.title} done={s.status === 'completed'} onToggle={() => day.setTaskStatus(s.id, s.status === 'completed' ? 'pending' : 'completed')} />
          ))}
        </div>
      )}
    </>
  );
}

function AddTask({ day, big, placeholder }) {
  const [title, setTitle] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    const value = title.trim();
    if (!value) return;
    setTitle('');
    const ok = await day.run(() => axios.post('/api/tasks', { title: value, status: 'pending' }, opts), "Couldn't add the task");
    if (!ok) setTitle(value);
  };
  return (
    <form className={`add${big ? ' big' : ''}`} onSubmit={submit}>
      <Icon name="plus" />
      <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Add a task" placeholder={placeholder} />
    </form>
  );
}

function Today() {
  const { firstName, version, openChat } = useOutletContext();
  const day = useDay(version);
  const [breakdown, setBreakdown] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [clearing, setClearing] = useState(false);
  const [suggesting, setSuggesting] = useState(false);

  const { queue, completed, habits } = day;
  const [first, ...later] = queue;
  const todaysHabits = habits.filter((h) => h.due_today || h.completed_today);

  const suggest = async () => {
    setSuggesting(true);
    await day.run(async () => {
      const res = await axios.post('/api/tasks/generate-and-save', {}, opts);
      if (!res.data.success) throw new Error('No tasks were generated');
      toast.success(`Added ${res.data.count} ${res.data.count === 1 ? 'task' : 'tasks'} based on your goals.`);
    }, "Couldn't suggest tasks");
    setSuggesting(false);
  };

  if (day.status === 'loading') return <Loading label="Opening your day" />;
  if (day.status === 'error') {
    return (
      <>
        <h1>Your day didn't load</h1>
        <p className="lead">The server may be waking up. Give it a moment and try again.</p>
        <div className="row" style={{ marginTop: 24 }}><button type="button" className="btn primary" onClick={day.reload}>Try again</button></div>
      </>
    );
  }

  const isBlank = queue.length === 0 && completed.length === 0;
  const hello = `${greeting()}${firstName ? `, ${firstName}` : ''}.`;
  let encouragement = 'Start with one small piece.';
  if (isBlank) encouragement = "A clear page. What is one thing you'd like to get done today?";
  else if (queue.length === 0) encouragement = 'Everything on your list is done. Rest well.';
  else if (completed.length === 1) encouragement = "You've already done one thing. Start with one small piece of the next.";
  else if (completed.length > 1) encouragement = `You've already done ${completed.length} things. Start with one small piece of the next.`;

  const rowProps = { day, onBreakdown: setBreakdown, onDelete: setDeleting };

  return (
    <>
      <h1>{longDay()}</h1>
      <p className="lead">{hello} {encouragement}</p>

      {first && (
        <div className="now">
          <PendingTask key={first.id} task={first} {...rowProps} />
          <div className="row"><Link className="btn primary" to="/focus">Focus on this</Link></div>
        </div>
      )}

      {later.length > 0 && <h2>Later today</h2>}
      {later.map((t) => <PendingTask key={t.id} task={t} {...rowProps} />)}
      <AddTask day={day} big={isBlank} placeholder={isBlank ? 'Write it here and press Enter' : 'Add a task and press Enter'} />

      {isBlank ? (
        <div className="note">
          Not sure where to start? I can suggest a few tasks based on your goals.
          <div className="row">
            <button type="button" className="btn primary" disabled={suggesting} onClick={suggest}>{suggesting ? 'Thinking…' : 'Suggest tasks for me'}</button>
            <button type="button" className="btn" onClick={openChat}>Talk it through</button>
          </div>
        </div>
      ) : (
        <div className="row">
          <button type="button" className="link" disabled={suggesting} onClick={suggest}><Icon name="edit" />{suggesting ? 'Thinking about your goals…' : 'Suggest tasks from my goals'}</button>
        </div>
      )}

      {todaysHabits.length > 0 && <h2>Habits</h2>}
      {todaysHabits.map((h) => (
        <TaskRow key={h.id} title={h.title} done={h.completed_today} locked={h.completed_today} onToggle={() => day.checkIn(h.id)} />
      ))}

      {completed.length > 0 && (
        <>
          <h2>Done</h2>
          {completed.map((t) => <TaskRow key={t.id} title={t.title} done onToggle={() => day.setTaskStatus(t.id, 'pending')} />)}
        </>
      )}

      {!isBlank && (
        <p style={{ marginTop: 40 }}>
          <button type="button" className="link" onClick={() => setClearing(true)}><Icon name="trash" />Clear all tasks</button>
        </p>
      )}

      {breakdown && <BreakdownDialog task={breakdown} day={day} onClose={() => setBreakdown(null)} />}
      {deleting && (
        <ConfirmDialog
          title="Delete this task?"
          body={deleting.title}
          confirmLabel="Delete"
          onConfirm={() => day.run(() => axios.delete(`/api/tasks/${deleting.id}`, opts), "Couldn't delete the task")}
          onClose={() => setDeleting(null)}
        />
      )}
      {clearing && (
        <ConfirmDialog
          title="Clear all tasks?"
          body="Every task will be deleted, including finished ones in your Archive. This cannot be undone."
          confirmLabel="Delete all tasks"
          onConfirm={() => day.run(() => axios.delete('/api/tasks/clear-all', opts), "Couldn't clear your tasks")}
          onClose={() => setClearing(false)}
        />
      )}
    </>
  );
}

export default Today;
