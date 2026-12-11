import React, { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import { describeError } from '../utils/errors';
import { Loading } from '../components/ui';

const opts = { withCredentials: true };

const searchUrl = (rec) => {
  const query = encodeURIComponent(rec.search_query || rec.title);
  if (rec.resource_type === 'video') return `https://www.youtube.com/results?search_query=${query}`;
  if (rec.resource_type === 'paper') return `https://scholar.google.com/scholar?q=${query}`;
  return `https://www.google.com/search?q=${query}`;
};

const typeLabel = (type) => (type ? type.charAt(0).toUpperCase() + type.slice(1) : 'Resource');

function ForYou() {
  const { version } = useOutletContext();
  const [recs, setRecs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await axios.get('/api/recommendations', opts);
      setRecs(res.data.recommendations || []);
    } catch (error) {
      toast.error(`Couldn't load suggestions: ${describeError(error)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, version]);

  const generate = async () => {
    setGenerating(true);
    try {
      const res = await axios.post('/api/recommendations/generate', {}, opts);
      if (res.data.success) setRecs(res.data.recommendations);
    } catch (error) {
      toast.error(`Couldn't make new suggestions: ${describeError(error)}`);
    } finally {
      setGenerating(false);
    }
  };

  const react = async (rec, reaction) => {
    const next = rec.reaction === reaction ? null : reaction;
    try {
      await axios.post(`/api/recommendations/${rec.id}/react`, { reaction: next }, opts);
      setRecs((list) => list.map((r) => (r.id === rec.id ? { ...r, reaction: next } : r)));
    } catch (error) {
      toast.error(`Couldn't save that: ${describeError(error)}`);
    }
  };

  const addToTasks = async (rec) => {
    try {
      const res = await axios.post(`/api/recommendations/${rec.id}/add-to-tasks`, {}, opts);
      if (res.data.success) {
        setRecs((list) => list.filter((r) => r.id !== rec.id));
        toast.success('Added to today.');
      }
    } catch (error) {
      toast.error(`Couldn't add it: ${describeError(error)}`);
    }
  };

  return (
    <>
      <h1>For you</h1>
      <p className="lead">Things to read, watch or listen to, picked from your goals.</p>

      {loading && <Loading label="Loading suggestions" />}

      {!loading && recs.length === 0 && (
        <div className="note">
          Nothing here yet.
          <div className="row">
            <button type="button" className="btn primary" disabled={generating} onClick={generate}>{generating ? 'Thinking…' : 'Suggest something'}</button>
          </div>
        </div>
      )}

      {recs.length > 0 && (
        <>
          <div className="row" style={{ margin: '24px 0 16px' }}>
            <button type="button" className="btn" disabled={generating} onClick={generate}>{generating ? 'Thinking…' : 'Suggest new ones'}</button>
          </div>
          <div className="list">
            {recs.map((rec) => (
              <article className="rec" key={rec.id}>
                <div className="title">{rec.title}</div>
                <div className="small mute">{[typeLabel(rec.resource_type), rec.author_or_source].filter(Boolean).join(', ')}</div>
                <p style={{ margin: '8px 0' }}>{rec.description}</p>
                {rec.relevance_reason && <p className="small mute">{rec.relevance_reason}</p>}
                <div className="row" style={{ marginTop: 12 }}>
                  <button type="button" className="btn" disabled={rec.added_to_tasks} onClick={() => addToTasks(rec)}>{rec.added_to_tasks ? 'Added to tasks' : 'Add to tasks'}</button>
                  <a className="link" style={{ marginLeft: 6 }} href={searchUrl(rec)} target="_blank" rel="noopener noreferrer">Find it</a>
                  <span className="spread" />
                  <button type="button" className="chip small" aria-pressed={rec.reaction === 'liked'} onClick={() => react(rec, 'liked')}>Like</button>
                  <button type="button" className="chip small" aria-pressed={rec.reaction === 'disliked'} onClick={() => react(rec, 'disliked')}>Not for me</button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export default ForYou;
