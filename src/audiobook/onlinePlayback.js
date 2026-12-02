export function addOnlinePlayback(local, request) {
  let serial = 0;
  return {
    ...local,
    speak(text, voice, state, events, context) {
      if (!voice.online) return local.speak(text, voice, state, events);
      const id = `voice-${++serial}`;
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
      request('onlineSpeak', id, voice.id, state.rate, context)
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
            fail(new Error('无法播放 Azure 音频，请重试。'));
          return player
            .play()
            .catch(() => fail(new Error('无法播放 Azure 音频，请重试。')));
        })
        .catch(fail);
      return () => {
        if (!alive) return;
        cleanup();
        request('onlineCancel', id).catch(() => {});
      };
    },
  };
}
