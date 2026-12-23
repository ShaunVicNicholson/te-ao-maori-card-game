import { useState } from 'react';
import { REO_GLOSSARY, type LanguageMode } from './i18n';

interface ReoTermProps {
  term: keyof typeof REO_GLOSSARY | string;
  lang: LanguageMode;
  children?: React.ReactNode;
}

/**
 * Renders a tappable underlined Te Reo Māori glossary term in Reo Rua mode.
 * Clicking/tapping reveals pronunciation and definition inline.
 */
export function ReoTerm({ term, lang, children }: ReoTermProps) {
  const [open, setOpen] = useState(false);
  const entry = REO_GLOSSARY[term];
  const label = children ?? term;

  if (lang !== 'REO_RUA' || !entry) {
    return <>{label}</>;
  }

  return (
    <span className="reo-term-wrap">
      <button
        type="button"
        className="reo-term-btn"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title={`${entry.term} (${entry.pronunciation})`}
      >
        {label}
      </button>
      {open && (
        <span
          className="reo-tooltip"
          role="dialog"
          aria-label={entry.term}
          onClick={(e) => e.stopPropagation()}
        >
          <strong>{entry.term}</strong>
          <em className="reo-pron">{entry.pronunciation}</em>
          <span className="reo-meaning">{entry.meaning}</span>
          <button
            type="button"
            className="reo-tooltip-close"
            onClick={() => setOpen(false)}
            aria-label="Close definition"
          >
            ×
          </button>
        </span>
      )}
    </span>
  );
}
