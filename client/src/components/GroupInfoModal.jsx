import { useState } from 'react';
import { useChat } from '../lib/ChatContext';
import { formatLastSeen } from '../lib/format';
import Avatar from './Avatar';
import Modal from './Modal';
import PeoplePicker from './PeoplePicker';

export default function GroupInfoModal({ conversation, onClose }) {
  const { me, actions } = useChat();
  const [adding, setAdding] = useState(false);
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');
  const isAdmin = conversation.myRole === 'admin';

  async function add() {
    if (!people.length) return;
    try {
      await actions.addMembers(conversation.id, people.map((p) => p.id));
      setPeople([]);
      setAdding(false);
    } catch (err) {
      setError(err.message);
    }
  }

  async function leave() {
    if (!window.confirm(`Leave "${conversation.name}"? You will stop getting its messages.`)) return;
    await actions.leaveGroup(conversation.id);
    onClose();
  }

  return (
    <Modal title={conversation.name} onClose={onClose}>
      <div className="modal__body">
        <h3 className="modal__sub">{conversation.members.length} members</h3>
        <ul className="member-list">
          {conversation.members.map((m) => (
            <li key={m.id} className="row row--static">
              <Avatar id={m.id} name={m.displayName} size={36} online={m.online} />
              <span className="row__main">
                <span className="row__title">
                  {m.id === me.id ? 'You' : m.displayName}
                  {m.role === 'admin' && <span className="tag">Admin</span>}
                </span>
                <span className="row__sub">{m.online ? 'online' : formatLastSeen(m.lastSeenAt)}</span>
              </span>
            </li>
          ))}
        </ul>

        {isAdmin && !adding && <button className="btn" onClick={() => setAdding(true)}>Add people</button>}
        {adding && (
          <div className="field">
            <span>Add people</span>
            <PeoplePicker selected={people} onChange={setPeople} exclude={conversation.members.map((m) => m.id)} />
            <div className="modal__actions">
              <button className="btn" onClick={() => { setAdding(false); setPeople([]); }}>Cancel</button>
              <button className="btn btn--primary" onClick={add} disabled={!people.length}>
                Add {people.length || ''} {people.length === 1 ? 'person' : 'people'}
              </button>
            </div>
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="modal__danger">
          <button className="btn btn--danger" onClick={leave}>Leave group</button>
        </div>
      </div>
    </Modal>
  );
}
