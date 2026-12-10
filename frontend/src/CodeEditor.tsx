import { useLayoutEffect, useRef } from 'react';

export function CodeEditor({ label, value, onChange, disabled, rows, maxLength }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  rows: number;
  maxLength: number;
}) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const nextCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (nextCaret.current === null) return;
    editor.current?.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  }, [value]);

  return <label>{label}<textarea ref={editor} aria-label={label} className="code-entry"
    rows={rows} maxLength={maxLength} value={value} disabled={disabled} spellCheck={false}
    autoCapitalize="off" autoCorrect="off" onChange={event => onChange(event.target.value)}
    onKeyDown={event => {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      const { selectionStart, selectionEnd } = event.currentTarget;
      const before = value.slice(0, selectionStart);
      const line = before.slice(before.lastIndexOf('\n') + 1);
      const indentation = line.match(/^[ \t]+/)?.[0];
      if (!indentation || value.length - (selectionEnd - selectionStart) + indentation.length + 1 > maxLength) return;
      const next = before + '\n' + indentation + value.slice(selectionEnd);
      if (next === value) return;
      event.preventDefault();
      nextCaret.current = selectionStart + indentation.length + 1;
      onChange(next);
    }}/></label>;
}
