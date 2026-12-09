import { useState } from 'react';
import { useChat } from '../lib/ChatContext';
import Modal from './Modal';
import PeoplePicker from './PeoplePicker';

export default function NewGroupModal({ onClose }) {
  const { actions } = useChat();
  const [name, setName] = useState('');
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function create(e) {
    e.preventDefault();
    if (!name.trim()) return setError('Give the group a name.');
    if (!people.length) return setError('Add at least one person.');
    setBusy(true);
    try {
      await actions.createGroup(name.trim(), people.map((p) => p.id));
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="New group" onClose={onClose}>
      <form className="modal__body" onSubmit={create}>
        <label className="field">
          <span>Group name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Major project team" />
        </label>
        <div className="field">
          <span>Members</span>
          <PeoplePicker selected={people} onChange={setPeople} />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal__actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn--primary" disabled={busy}>
            {busy ? 'Creating…' : `Create group${people.length ? ` with ${people.length + 1} people` : ''}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
