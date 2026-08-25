/*
  Playlist configuration for Mehfil.

  ── Using a real YouTube playlist ────────────────────────────────────────
  Open your playlist on YouTube. The URL looks like:

      https://www.youtube.com/playlist?list=PLb1cQKGdLm0xxxxxxxxxxxx
                                            ^^^^^^^^^^^^^^^^^^^^^^^^
  Copy that `list=` value into `playlistId` below. It can mix videos from
  any number of channels — YouTube owns the queue, so this app never needs
  to know what is in it.

  The playlist must be Public or Unlisted. Private playlists will not load
  in an embed, and individual videos whose owners disabled embedding are
  skipped automatically.

  ── Or keep hand-picked videos ───────────────────────────────────────────
  Leave `playlistId` empty and fill `tracks` with plain video ids instead.
  Both routes end up in the same place: the queue is handed to the player,
  so next/previous behave identically either way.
*/

const playlists = {
  naat: {
    label: 'نعت',
    labelEn: 'Naat',
    description: 'Praise of the Prophet ﷺ',
    video: '/videos/naat-bg.mp4',
    playlistId: 'PLB3vMBU5x7_E',   // "naat listen"
    tracks: [],
  },

  hamd: {
    label: 'حمد',
    labelEn: 'Hamd',
    description: 'Praise of Allah ﷻ',
    video: '/videos/hamd-bg.mp4',
    playlistId: 'PLaU25lb5K1Eo',   // "Hamd"
    tracks: [],
  },

  ghazal: {
    label: 'غزل',
    labelEn: 'Ghazal',
    description: 'Poetry of the heart',
    video: '/videos/ghazal-bg.mp4',
    playlistId: 'PL3aGKtOcQqtwsDEnoYxRoI67Ls-dr-qT0',   // "Dil Ki Dunya Ghazals"
    tracks: [],
  },
};

/* What to hand the player for a given mode. A YouTube playlist id and a
   hand-written list of video ids are both accepted by cuePlaylist, so the
   rest of the app has one code path either way. */
export function queueFor(mode) {
  const cfg = playlists[mode];
  if (!cfg) return null;

  if (cfg.playlistId) {
    return { list: cfg.playlistId, listType: 'playlist', index: 0 };
  }
  const ids = (cfg.tracks || []).map((t) => t.id).filter(Boolean);
  return ids.length ? { playlist: ids, index: 0 } : null;
}

/* Local titles are usually tidier than the raw YouTube ones, so prefer them
   when we happen to know the video. */
export function localTrack(mode, videoId) {
  return playlists[mode]?.tracks?.find((t) => t.id === videoId) || null;
}

if (import.meta.env?.DEV) {
  const unconfigured = Object.entries(playlists)
    .filter(([, cfg]) => !cfg.playlistId && !(cfg.tracks || []).length)
    .map(([mode]) => `  ${mode} — add a playlistId, or video ids in tracks`);

  if (unconfigured.length) {
    console.warn(
      [`[mehfil] ${unconfigured.length} mode(s) have no queue:`, ...unconfigured].join('\n')
    );
  }
}

export default playlists;
