/*
  Titles for every track in a playlist.

  getVideoData() only ever describes the video that is loaded, so it cannot
  fill a list. YouTube's oEmbed endpoint can: it is public, needs no API key
  or quota, and sends CORS headers, so it works straight from the browser.

  Requests are capped and cached — a 23-track playlist is 23 lookups, and
  firing those in parallel gets throttled.
*/

const cache = new Map();
const CONCURRENCY = 4;

function endpoint(id) {
  return `https://www.youtube.com/oembed?url=${
    encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)
  }&format=json`;
}

export function cachedTitle(id) {
  const hit = cache.get(id);
  return typeof hit === 'string' ? hit : null;
}

async function lookup(id) {
  if (cache.has(id)) return cache.get(id);

  const request = fetch(endpoint(id))
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const title = data?.title || null;
      cache.set(id, title);      // replace the promise with the value
      return title;
    })
    .catch(() => {
      cache.set(id, null);       // private, deleted, or region-blocked
      return null;
    });

  cache.set(id, request);
  return request;
}

/*
  Resolves titles for a list of ids, calling back as each batch lands so the
  list fills in progressively rather than waiting on the slowest request.
*/
export function fetchTitles(ids, onBatch, signal) {
  let cursor = 0;

  async function worker() {
    while (cursor < ids.length) {
      if (signal?.aborted) return;
      const id = ids[cursor++];
      const title = await lookup(id);
      if (signal?.aborted) return;
      if (title) onBatch(id, title);
    }
  }

  return Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker)
  );
}
