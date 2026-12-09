import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import Avatar from './Avatar';
import { IconClose, IconSearch } from './Icons';

// Search people and pick several of them (used for new groups and adding members).
export default function PeoplePicker({ selected, onChange, exclude = [] }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { users } = await api(`/users?q=${encodeURIComponent(q.trim())}`);
        if (!cancelled) setFound(users);
      } catch { if (!cancelled) setFound([]); }
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [q]);

  const isSelected = (u) => selected.some((s) => s.id === u.id);
  const toggle = (u) => onChange(isSelected(u) ? selected.filter((s) => s.id !== u.id) : [...selected, u]);
  const options = found.filter((u) => !exclude.includes(u.id));

  return (
    <div className="picker">
      {selected.length > 0 && (
        <div className="chips">
          {selected.map((u) => (
            <span className="chip" key={u.id}>
              {u.displayName}
              <button type="button" onClick={() => toggle(u)} aria-label={`Remove ${u.displayName}`}><IconClose size={14} /></button>
            </span>
          ))}
        </div>
      )}
      <div className="search search--boxed">
        <IconSearch size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people by name or username"
          aria-label="Search people" />
      </div>
      <ul className="picker__list">
        {options.map((u) => (
          <li key={u.id}>
            <label className="row row--check">
              <input type="checkbox" checked={isSelected(u)} onChange={() => toggle(u)} />
              <Avatar id={u.id} name={u.displayName} size={36} online={u.online} />
              <span className="row__main">
                <span className="row__title">{u.displayName}</span>
                <span className="row__sub">@{u.username}</span>
              </span>
            </label>
          </li>
        ))}
        {!options.length && <li className="list-note">No one matches that search.</li>}
      </ul>
    </div>
  );
}
