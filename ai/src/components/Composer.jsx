import { ArrowUp } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

// Auto-growing message box. Enter sends, Shift+Enter adds a line, IME composition is respected.
// The parent keeps ONE instance mounted for the whole session (see Assistant.jsx), so the textarea element
// is never re-created and can keep focus between messages.
const Composer = forwardRef(function Composer({ value, onChange, onSend, onFocusChange, disabled, loading, placeholder, hint }, ref) {
  const box = useRef(null);
  const form = useRef(null);
  useImperativeHandle(ref, () => ({
    focus: () => box.current?.focus({ preventScroll: true }),
    isFocused: () => document.activeElement === box.current,
    contains: (node) => Boolean(node && form.current?.contains(node)),
  }));

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`;
  }, [value]);

  const canSend = !disabled && !loading && value.trim().length > 0;
  return (
    <form ref={form} className="ai-composer" onSubmit={(event) => { event.preventDefault(); if (canSend) onSend(); }}>
      <div className="ai-composer-box">
        <textarea
          ref={box}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (canSend) onSend();
            }
          }}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          placeholder={placeholder}
          aria-label="Message the assistant"
          disabled={disabled}
          maxLength={8000}
        />
        <button
          type="submit"
          className="ai-send"
          // Pressing the button must not move focus to it: it becomes disabled right after sending, and a focused
          // disabled button drops focus to <body>. Keeping focus in the textarea also keeps the phone keyboard open.
          onMouseDown={(event) => event.preventDefault()}
          disabled={!canSend} aria-label={loading ? 'Waiting for the reply' : 'Send message'}>
          <ArrowUp size={18} />
        </button>
      </div>
      {hint && <p className="ai-hint">{hint}</p>}
    </form>
  );
});

export default Composer;
