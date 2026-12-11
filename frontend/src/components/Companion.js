import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { describeError } from '../utils/errors';
import { ConfirmDialog, Icon } from './ui';

const WELCOME = "Hey, I'm glad you're here. You can vent, think out loud, or ask for help when you're stuck. What's going on today?";
const COMMANDS = ['add task: ', 'mark done: ', 'breakdown: ', 'clear completed tasks'];

// Bold, italic and code from the assistant's replies.
function formatInline(text) {
  return text.split(/(\*\*.*?\*\*|\*.*?\*|`.*?`)/g).map((part, i) => {
    if (part.length >= 4 && part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.length >= 2 && part.startsWith('*') && part.endsWith('*')) return <em key={i}>{part.slice(1, -1)}</em>;
    if (part.length >= 2 && part.startsWith('`') && part.endsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    return part;
  });
}

function Companion({ onClose, onChanged }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const logRef = useRef(null);
  const inputRef = useRef(null);

  const welcome = () => setMessages([{ role: 'assistant', content: WELCOME }]);

  useEffect(() => {
    inputRef.current?.focus();
    axios.get('/api/chat/history?limit=20', { withCredentials: true, timeout: 5000 })
      .then((res) => (res.data?.messages?.length ? setMessages(res.data.messages) : welcome()))
      .catch(welcome);
  }, []);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages, waiting]);

  const send = async (e) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || waiting) return;

    setInput('');
    setWaiting(true);
    setMessages((m) => [...m, { role: 'user', content: text }]);

    let reply;
    try {
      const res = await axios.post('/api/chat/message', { message: text }, {
        withCredentials: true,
        timeout: 180000 // local AI (Ollama) can take a while on first load
      });
      if (!res.data?.response) throw new Error('Invalid response format');
      reply = res.data.response;
      onChanged(); // the companion may have added or finished something
    } catch (error) {
      console.error('Chat error:', error);
      reply = error.response
        ? `Something went wrong: ${error.response.data?.details || error.response.data?.error || error.message}`
        : "I can't reach the backend right now. Make sure the backend server is running (start-dashboard.bat).";
    }
    setMessages((m) => [...m, { role: 'assistant', content: reply }]);
    setWaiting(false);
  };

  const deleteHistory = async () => {
    try {
      await axios.delete('/api/chat/history', { withCredentials: true });
      welcome();
    } catch (error) {
      toast.error(`Couldn't delete the history: ${describeError(error)}`);
    }
  };

  const fillCommand = (command) => {
    setInput(command);
    inputRef.current?.focus();
  };

  return (
    <aside className="panel" aria-label="Your companion" onKeyDown={(e) => e.key === 'Escape' && !confirmDelete && onClose()}>
      <header>
        <strong>Your companion</strong>
        <button type="button" className="tool" onClick={welcome}>New chat</button>
        <button type="button" className="tool" onClick={() => setConfirmDelete(true)} aria-label="Delete chat history"><Icon name="trash" /></button>
        <button type="button" className="tool" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
      </header>

      <div className="log" ref={logRef} aria-live="polite">
        {messages.map((m, i) => (
          <p key={m.id || i} className={`said${m.role === 'user' ? ' you' : ''}`}>{formatInline(m.content || '')}</p>
        ))}
        {waiting && (
          <div>
            <div className="typing" aria-label="Thinking"><i /><i /><i /></div>
            <p className="small mute">The first reply can take a little while.</p>
          </div>
        )}
      </div>

      <div className="compose">
        <div className="chips">
          {COMMANDS.map((c) => (
            <button type="button" key={c} className="chip" onClick={() => fillCommand(c)}>{c.endsWith(' ') ? `${c}…` : c}</button>
          ))}
        </div>
        <form onSubmit={send}>
          <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} aria-label="Message your companion" placeholder="Write what's on your mind" />
          <button type="submit" className="btn primary" disabled={waiting || !input.trim()}>Send</button>
        </form>
      </div>

      {confirmDelete && (
        <ConfirmDialog
          title="Delete your chat history?"
          body="This cannot be undone."
          confirmLabel="Delete history"
          onConfirm={deleteHistory}
          onClose={() => setConfirmDelete(false)}
        />
      )}
    </aside>
  );
}

export default Companion;
