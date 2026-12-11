// Today's tasks and habits, shared by the Today and Focus pages.
import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { describeError } from '../utils/errors';

const opts = { withCredentials: true };
const SKIP_KEY = 'skipped_tasks';

const readSkipped = () => {
  try {
    return JSON.parse(sessionStorage.getItem(SKIP_KEY)) || [];
  } catch (e) {
    return [];
  }
};

export default function useDay(version) {
  const [tasks, setTasks] = useState([]);
  const [completed, setCompleted] = useState([]);
  const [habits, setHabits] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [skipped, setSkipped] = useState(readSkipped);

  const reload = useCallback(async () => {
    try {
      const [pending, done, goals] = await Promise.all([
        axios.get('/api/tasks?status=pending', opts),
        axios.get('/api/tasks?status=completed', opts),
        axios.get('/api/recurring-goals/today-status', opts).catch(() => ({ data: { goals: [] } }))
      ]);
      setTasks(pending.data.tasks || []);
      setCompleted(done.data.tasks || []);
      setHabits(goals.data.goals || []);
      setStatus('ready');
    } catch (error) {
      console.error('Failed to load the day:', error);
      setStatus((s) => (s === 'ready' ? s : 'error'));
    }
  }, []);

  useEffect(() => { reload(); }, [reload, version]);

  // Runs a change, then re-reads from the server either way.
  const run = async (request, failure) => {
    try {
      await request();
      return true;
    } catch (error) {
      console.error(failure, error);
      toast.error(`${failure}: ${describeError(error)}`);
      return false;
    } finally {
      await reload();
    }
  };

  const setTaskStatus = (id, next) =>
    run(() => axios.put(`/api/tasks/${id}`, { status: next }, opts), "Couldn't update the task");

  const checkIn = (id) =>
    run(() => axios.post(`/api/recurring-goals/${id}/complete`, {}, opts), "Couldn't check in");

  // "Not now" moves a task to the back of the line for this browser session.
  const skip = (id) => {
    const next = [...skipped.filter((s) => s !== id), id];
    setSkipped(next);
    sessionStorage.setItem(SKIP_KEY, JSON.stringify(next));
  };

  const queue = [...tasks].sort((a, b) => skipped.indexOf(a.id) - skipped.indexOf(b.id));

  return { status, queue, completed, habits, reload, run, setTaskStatus, checkIn, skip };
}
