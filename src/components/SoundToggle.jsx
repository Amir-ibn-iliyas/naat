/*
  Master mute.

  A speaker icon on a music site reads as "mute the music" — so it does
  exactly that. It silences the track and the interface tones together,
  rather than only the synthesised UI sounds it used to control.
*/
export default function SoundToggle({ muted, onToggle }) {
  return (
    <button
      type="button"
      className="sound-toggle control-btn"
      onClick={onToggle}
      aria-pressed={muted}
      aria-label={muted ? 'Unmute' : 'Mute'}
      title={muted ? 'Muted' : 'Sound on'}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M4 9v6h4l5 4V5L8 9H4z" />
        {muted ? (
          <path d="M16.5 9.5l5 5m0-5l-5 5"
                fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        ) : (
          <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"
                fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        )}
      </svg>
    </button>
  );
}
