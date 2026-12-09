import { useEffect, useRef, useState } from 'react';
import { useChat } from '../lib/ChatContext';
import { uploadFile } from '../lib/api';
import { formatBytes } from '../lib/format';
import { IconAttach, IconClose, IconEdit, IconFile, IconReply, IconSend } from './Icons';

const MAX_FILE_MB = 10;
const TYPING_REPEAT_MS = 2500; // re-send "typing" at most this often
const TYPING_STOP_MS = 3000;   // send "stopped typing" after this much quiet

export default function Composer({ conversation, replyTo, editing, onCancelReply, onCancelEdit }) {
  const { me, actions } = useChat();
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const typing = useRef({ active: false, lastSent: 0, timer: null });

  // When "Edit" is chosen, put that message's text in the box.
  useEffect(() => {
    if (editing) { setText(editing.body || ''); setFile(null); }
    else setText((t) => t);
    inputRef.current?.focus();
  }, [editing, replyTo]);

  // Grow the text box with its content, up to a limit (set in CSS).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  useEffect(() => () => stopTyping(), []); // eslint-disable-line react-hooks/exhaustive-deps

  function stopTyping() {
    clearTimeout(typing.current.timer);
    if (typing.current.active) actions.sendTyping(conversation.id, false);
    typing.current.active = false;
  }

  function onChange(e) {
    setText(e.target.value);
    if (editing) return;
    const now = Date.now();
    if (!typing.current.active || now - typing.current.lastSent > TYPING_REPEAT_MS) {
      actions.sendTyping(conversation.id, true);
      typing.current = { ...typing.current, active: true, lastSent: now };
    }
    clearTimeout(typing.current.timer);
    typing.current.timer = setTimeout(stopTyping, TYPING_STOP_MS);
  }

  function pickFile(e) {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    if (chosen.size > MAX_FILE_MB * 1024 * 1024) {
      actions.toast(`Files can be at most ${MAX_FILE_MB} MB.`);
      return;
    }
    setFile(chosen);
    inputRef.current?.focus();
  }

  async function submit(e) {
    e?.preventDefault();
    const body = text.trim();
    if (progress !== null) return;

    if (editing) {
      if (!body || body === editing.body) { onCancelEdit(); setText(''); return; }
      if (await actions.editMessage(editing.id, body)) { onCancelEdit(); setText(''); }
      return;
    }
    if (!body && !file) return;

    stopTyping();
    let attachment = null;
    if (file) {
      try {
        setProgress(0);
        attachment = await uploadFile(file, setProgress);
      } catch (err) {
        actions.toast(err.message);
        setProgress(null);
        return;
      }
      setProgress(null);
      setFile(null);
    }
    setText('');
    const reply = replyTo;
    onCancelReply();
    await actions.sendMessage(conversation.id, { body, replyTo: reply, attachment });
  }

  function onKeyDown(e) {
    // Enter sends; Shift+Enter makes a new line.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
    if (e.key === 'Escape') {
      if (editing) { onCancelEdit(); setText(''); }
      else if (replyTo) onCancelReply();
    }
  }

  return (
    <form className="composer" onSubmit={submit}>
      {(replyTo || editing) && (
        <div className="composer__context">
          {editing ? <IconEdit size={18} /> : <IconReply size={18} />}
          <span className="composer__context-text">
            <span className="composer__context-title">
              {editing ? 'Editing message' : `Replying to ${replyTo.senderId === me.id ? 'yourself' : replyTo.senderName}`}
            </span>
            <span className="composer__context-body">
              {(editing || replyTo).body || (editing || replyTo).attachment?.name}
            </span>
          </span>
          <button type="button" className="icon-btn icon-btn--small" aria-label="Cancel"
            onClick={() => { if (editing) { onCancelEdit(); setText(''); } else onCancelReply(); }}>
            <IconClose size={16} />
          </button>
        </div>
      )}

      {file && (
        <div className="composer__file">
          <IconFile size={18} />
          <span className="composer__file-name">{file.name}</span>
          <span className="composer__file-size">
            {progress !== null ? `Uploading ${Math.round(progress * 100)}%` : formatBytes(file.size)}
          </span>
          {progress === null && (
            <button type="button" className="icon-btn icon-btn--small" onClick={() => setFile(null)} aria-label="Remove file">
              <IconClose size={16} />
            </button>
          )}
          {progress !== null && <span className="composer__progress" style={{ width: `${progress * 100}%` }} />}
        </div>
      )}

      <div className="composer__row">
        {!editing && (
          <>
            <button type="button" className="icon-btn" onClick={() => fileRef.current?.click()} aria-label="Attach a file" title="Attach a file">
              <IconAttach />
            </button>
            <input ref={fileRef} type="file" hidden onChange={pickFile}
              accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,text/plain,.docx,.xlsx,.pptx,.zip" />
          </>
        )}
        <textarea
          ref={inputRef}
          className="composer__input"
          rows={1}
          value={text}
          onChange={onChange}
          onKeyDown={onKeyDown}
          placeholder={file ? 'Add a caption (optional)' : 'Type a message'}
          aria-label="Message"
          maxLength={4000}
        />
        <button className="send-btn" disabled={(!text.trim() && !file) || progress !== null}
          aria-label={editing ? 'Save edit' : 'Send'} title={editing ? 'Save edit' : 'Send'}>
          <IconSend />
        </button>
      </div>
    </form>
  );
}
