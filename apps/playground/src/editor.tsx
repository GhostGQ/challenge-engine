export interface EditorProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
}

/** The simplest editor. Any component with the same props can replace it. */
export function TextEditor({ value, onChange }: EditorProps) {
  return (
    <textarea
      aria-label="Код решения"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      rows={10}
      spellCheck={false}
      autoCapitalize="off"
    />
  );
}
