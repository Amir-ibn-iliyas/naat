import { useEffect, useRef, useState } from 'react';
import { fetchTitles, cachedTitle } from '../lib/oembed';
import { sound } from '../lib/sound';
import { cleanTitle } from '../lib/title';

/*
  The whole playlist, so you can pick rather than skip through.

  Titles arrive from oEmbed one batch at a time, so the list is usable
  immediately and fills in as it resolves rather than blocking on the
  slowest lookup.
*/
export default function Queue({ open, ids, index, modeLabel, onSelect, onClose }) {
  const [titles, setTitles] = useState({});
  const listRef = useRef(null);
  const activeRef = useRef(null);

  useEffect(() => {
    if (!open || !ids.length) return;

    // Anything already looked up should paint on the first frame.
    const seeded = {};
    for (const id of ids) {
      const hit = cachedTitle(id);
      if (hit) seeded[id] = cleanTitle(hit);
    }
    if (Object.keys(seeded).length) setTitles((t) => ({ ...t, ...seeded }));

    const controller = new AbortController();
    fetchTitles(
      ids.filter((id) => !cachedTitle(id)),
      (id, title) => setTitles((t) => ({ ...t, [id]: cleanTitle(title) })),
      controller.signal
    );

    return () => controller.abort();
  }, [open, ids]);

  // Open onto the track that is playing, not the top of the list.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      activeRef.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
    }, 60);
    return () => clearTimeout(t);
  }, [open, index]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!ids.length) return null;

  return (
    <div
      className={`queue ${open ? 'is-open' : ''}`}
      role="dialog"
      aria-label={`${modeLabel} playlist`}
      aria-hidden={!open}
    >
      <div className="queue-head">
        <span className="queue-title">{modeLabel}</span>
        <span className="queue-count">{ids.length} tracks</span>
        <button
          type="button"
          className="queue-close control-btn"
          onClick={onClose}
          aria-label="Close playlist"
          tabIndex={open ? 0 : -1}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
               strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <ul className="queue-list" ref={listRef}>
        {ids.map((id, i) => {
          const current = i === index;
          return (
            <li key={`${id}-${i}`} ref={current ? activeRef : null}>
              <button
                type="button"
                className={`queue-row ${current ? 'is-current' : ''}`}
                onClick={() => { sound.tick(); onSelect(i); }}
                onMouseEnter={sound.hover}
                tabIndex={open ? 0 : -1}
                aria-current={current ? 'true' : undefined}
              >
                <span className="queue-num" aria-hidden="true">
                  {current ? <span className="queue-bars"><i /><i /><i /></span> : i + 1}
                </span>

                <img
                  className="queue-art"
                  src={`https://img.youtube.com/vi/${id}/default.jpg`}
                  alt=""
                  loading="lazy"
                  width="44"
                  height="33"
                />

                <span className="queue-name">
                  {titles[id] || <span className="queue-pending">Track {i + 1}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
