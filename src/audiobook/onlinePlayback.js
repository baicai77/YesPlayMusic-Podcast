export function addOnlinePlayback(local, request) {
  let serial = 0;
  const audioCache = new Map();
  const MAX_CACHE = 8;

  const cacheKeyFor = (voice, rate, context) => {
    if (
      !context ||
      context === 'preview' ||
      !context.book ||
      context.start == null
    )
      return null;
    const provider = voice.provider || (voice.online ? 'online' : 'local');
    return `${provider}:${voice.id}:${rate}:${context.book}:${context.start}`;
  };

  function clearPrefetch() {
    for (const entry of audioCache.values()) {
      if (entry.pending) request('edgeCancel', entry.id).catch(() => {});
    }
    audioCache.clear();
  }

  function prefetch(voice, state, context) {
    if (!voice || voice.provider !== 'edge') return;
    const key = cacheKeyFor(voice, state.rate, context);
    if (!key || audioCache.has(key)) return;
    const id = `prefetch-${++serial}`;
    const entry = { id, pending: true, promise: null };
    entry.promise = request('edgePrefetch', id, voice.id, state.rate, context)
      .then(bytes => {
        entry.pending = false;
        return bytes;
      })
      .catch(err => {
        entry.pending = false;
        if (audioCache.get(key) === entry) audioCache.delete(key);
        throw err;
      });
    // Suppress unhandled rejection for background prefetch failures
    entry.promise.catch(() => {});
    audioCache.set(key, entry);
    while (audioCache.size > MAX_CACHE) {
      const oldestKey = audioCache.keys().next().value;
      const oldest = audioCache.get(oldestKey);
      if (oldest && oldest.pending)
        request('edgeCancel', oldest.id).catch(() => {});
      audioCache.delete(oldestKey);
    }
  }

  return {
    ...local,
    prefetch,
    clearPrefetch,
    speak(text, voice, state, events, context) {
      const isEdge = voice.provider === 'edge';
      const isOnline = Boolean(voice.online) || voice.provider === 'online';
      if (!isEdge && !isOnline) return local.speak(text, voice, state, events);
      const speakOp = isEdge ? 'edgeSpeak' : 'onlineSpeak';
      const cancelOp = isEdge ? 'edgeCancel' : 'onlineCancel';
      const label = isEdge ? '免费神经语音' : 'Azure';
      const cacheKey = isEdge ? cacheKeyFor(voice, state.rate, context) : null;
      const cached = cacheKey ? audioCache.get(cacheKey) : null;
      if (cached) audioCache.delete(cacheKey);
      const id = cached ? cached.id : `voice-${++serial}`;
      let alive = true;
      let player;
      let url;
      const cleanup = () => {
        if (!alive) return;
        alive = false;
        if (player) {
          player.onplaying = player.onended = player.onerror = null;
          player.pause();
          player.removeAttribute('src');
          player.load();
        }
        if (url) URL.revokeObjectURL(url);
      };
      const fail = error => {
        if (!alive) return;
        cleanup();
        events.error(error);
      };
      const bytesPromise = cached
        ? cached.promise.catch(() =>
            request(speakOp, `voice-${++serial}`, voice.id, state.rate, context)
          )
        : request(speakOp, id, voice.id, state.rate, context);
      bytesPromise
        .then(bytes => {
          if (!alive) return;
          url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
          player = new Audio(url);
          player.volume = state.volume;
          player.onplaying = () => {
            if (alive) events.start();
          };
          player.onended = () => {
            if (alive) {
              cleanup();
              events.end();
            }
          };
          player.onerror = () =>
            fail(new Error(`无法播放 ${label} 音频，请重试。`));
          return player
            .play()
            .catch(() => fail(new Error(`无法播放 ${label} 音频，请重试。`)));
        })
        .catch(fail);
      return () => {
        if (!alive) return;
        cleanup();
        request(cancelOp, id).catch(() => {});
      };
    },
  };
}
