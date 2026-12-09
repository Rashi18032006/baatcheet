import { avatarColour, initials } from '../lib/format';
import { IconGroup } from './Icons';

// Initials in a coloured circle, with a green dot when the person is online.
export default function Avatar({ id, name, size = 44, online = false, group = false }) {
  return (
    <span className="avatar" style={{ width: size, height: size, background: avatarColour(id), fontSize: size * 0.38 }}>
      {group ? <IconGroup size={size * 0.5} /> : initials(name)}
      {online && <span className="avatar__online" aria-label="online" />}
    </span>
  );
}
