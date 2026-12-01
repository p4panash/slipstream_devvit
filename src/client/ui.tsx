// Small shared UI pieces: icons (inline SVG), the place plate, the panel shell, How to play.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { avatarUrl } from './avatars';
import { HOW_TITLE, howTo } from './howto';
import type { Platform } from './platform';
import { colourFor } from './visuals';

const Svg = ({ children }: { children: ReactNode }) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);

export const SoundIcon = ({ on }: { on: boolean }) => (
  <Svg>
    <path d="M4 9v6h4l5 4V5L8 9H4z" />
    {on ? (
      <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
    ) : (
      <path d="M17 9l5 6M22 9l-5 6" />
    )}
  </Svg>
);

export const HelpIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M9.5 9.3a2.6 2.6 0 0 1 5 1c0 1.8-2.5 2.2-2.5 3.9" />
    <path d="M12 17.2v.1" />
  </Svg>
);

export const CloseIcon = () => (
  <Svg>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);

export const ChevronIcon = () => (
  <Svg>
    <path d="M9 5l7 7-7 7" />
  </Svg>
);

export const PaintIcon = () => (
  <Svg>
    <path d="M5 17l7-7 4 4-7 7H5v-4z" />
    <path d="M14 8l2-2a2.8 2.8 0 0 1 4 4l-2 2" />
  </Svg>
);

export const TrophyIcon = () => (
  <Svg>
    <path d="M8 4h8v5a4 4 0 0 1-8 0V4z" />
    <path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8" />
  </Svg>
);

/** A player's Reddit avatar, or a colour disc with their initial (no avatar, or it won't load). */
export const Avatar = ({
  name,
  url,
  me = false,
}: {
  name: string;
  /** From a board row; otherwise looked up by name. */
  url?: string | null;
  me?: boolean;
}) => {
  const [broken, setBroken] = useState(false);
  const src = url ?? avatarUrl(name);
  return (
    <span
      className="av"
      style={{ background: me ? 'var(--me)' : colourFor(name) }}
      aria-hidden="true"
    >
      {src && !broken ? (
        <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        (name.replace(/^u\//, '')[0] ?? '?').toUpperCase()
      )}
    </span>
  );
};

/** A race-number plate: P1 gold, P2 silver, P3 bronze, otherwise plain. */
export const Plate = ({ text, place }: { text: string; place: number }) => (
  <span
    className="plate"
    data-tier={
      place === 1
        ? 'gold'
        : place === 2
          ? 'silver'
          : place === 3
            ? 'bronze'
            : ''
    }
  >
    {text}
  </span>
);

/** A panel over the race: a bottom sheet on a phone, a side panel on a wide screen. */
export const Panel = ({
  title,
  onClose,
  kind,
  children,
}: {
  title: string;
  onClose: () => void;
  kind: string;
  children: ReactNode;
}) => {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus({ preventScroll: true });
    const kd = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [onClose]);
  return (
    <section
      className="panel"
      data-kind={kind}
      role="dialog"
      aria-label={title}
    >
      <header className="panel-head">
        <h2>{title}</h2>
        <button
          ref={close}
          type="button"
          className="icon-btn"
          aria-label="Close"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
};

/** How to play, worded for the platform (the same lines as the feed card's). */
export const HowToCard = ({
  platform,
  onClose,
}: {
  platform: Platform;
  onClose: () => void;
}) => {
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ok.current?.focus({ preventScroll: true });
    const kd = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [onClose]);
  return (
    <section
      className="howto"
      role="dialog"
      aria-modal="false"
      aria-label={HOW_TITLE}
    >
      <p className="howto-title">{HOW_TITLE}</p>
      <ul className="howto-list">
        {howTo(platform).map((l) => (
          <li key={l.title}>
            {/* The drawings are this app's own static markup (howto.ts). */}
            <span
              className="howto-art"
              dangerouslySetInnerHTML={{ __html: l.art }}
            />
            <span>
              <b>{l.title}</b>
              {l.text}
            </span>
          </li>
        ))}
      </ul>
      <button
        ref={ok}
        type="button"
        className="btn-race howto-ok"
        onClick={onClose}
      >
        <span>Got it</span>
      </button>
    </section>
  );
};
