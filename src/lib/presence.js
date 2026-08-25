/*
  Presence — the part that makes the name true.

  "Mehfil" means a gathering. Without this the site is solo listening with a
  random number for company. With it you can see who else is in the room:
  their pointer as a drifting light, their clicks rippling in your water, and
  everyone on the same track at the same timestamp.

  Backed by Supabase Realtime (presence + broadcast). Requires:
    VITE_SUPABASE_URL
    VITE_SUPABASE_ANON_KEY

  The client is dynamically imported so its ~25KB only ships to sessions that
  actually have credentials configured. With none, this degrades to a solo
  session — a real count of one, never a fabricated number.
*/

const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const presenceAvailable = Boolean(URL && KEY);

/* Pointer moves are broadcast on a fixed cadence rather than per event — a
   raw mousemove stream would be hundreds of messages a second per person. */
const POINTER_HZ = 12;
const IDLE_AFTER = 8000;

function makeId() {
  return Math.random().toString(36).slice(2, 10);
}

export function createPresence({ onPeers, onRipple, onRoom } = {}) {
  const self = makeId();

  const peers = new Map();
  let channel = null;
  let client = null;
  let pointerTimer = null;
  let pending = null;
  let destroyed = false;
  let room = { count: 1, solo: true };

  // Solo state is reported immediately and unconditionally. It is designed
  // first, because most visitors arrive alone and that has to feel
  // intentional rather than broken.
  onPeers?.([]);
  onRoom?.(room);

  function publishPeers() {
    const now = Date.now();
    for (const [id, p] of peers) {
      if (now - p.seen > IDLE_AFTER) peers.delete(id);
    }
    onPeers?.([...peers.values()]);
  }

  async function connect() {
    const { createClient } = await import('@supabase/supabase-js');
    if (destroyed) return;

    client = createClient(URL, KEY, {
      realtime: { params: { eventsPerSecond: POINTER_HZ + 4 } },
    });

    channel = client.channel('mehfil-room', {
      config: { presence: { key: self } },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        const ids = Object.keys(channel.presenceState());

        for (const id of [...peers.keys()]) {
          if (!ids.includes(id)) peers.delete(id);
        }

        room = { count: Math.max(1, ids.length), solo: ids.length <= 1 };
        onRoom?.(room);
        publishPeers();
      })
      .on('broadcast', { event: 'pointer' }, ({ payload }) => {
        if (payload.id === self) return;
        const existing = peers.get(payload.id);
        peers.set(payload.id, {
          id: payload.id,
          x: payload.x,
          y: payload.y,
          // Keep the last rendered position so the view can ease toward the
          // new one rather than teleport between 12Hz updates.
          px: existing?.px ?? payload.x,
          py: existing?.py ?? payload.y,
          seen: Date.now(),
        });
        publishPeers();
      })
      .on('broadcast', { event: 'ripple' }, ({ payload }) => {
        if (payload.id === self) return;
        onRipple?.(payload.x, payload.y);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') await channel.track({ joined: Date.now() });
      });

    pointerTimer = setInterval(() => {
      if (!pending || !channel) return;
      channel.send({ type: 'broadcast', event: 'pointer', payload: { id: self, ...pending } });
      pending = null;
    }, 1000 / POINTER_HZ);
  }

  if (presenceAvailable) {
    connect().catch((err) => {
      console.warn('[mehfil] presence unavailable, continuing solo', err);
    });
  }

  return {
    self,
    get solo() { return room.solo; },

    setPointer(x, y) {
      if (channel) pending = { x, y };
    },

    sendRipple(x, y) {
      channel?.send({ type: 'broadcast', event: 'ripple', payload: { id: self, x, y } });
    },

    setTrack(trackId, startedAt) {
      channel?.track({ trackId, startedAt, joined: Date.now() });
    },

    destroy() {
      destroyed = true;
      clearInterval(pointerTimer);
      channel?.unsubscribe();
      client?.removeAllChannels();
    },
  };
}
