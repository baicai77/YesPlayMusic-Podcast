const RATES = [0.8, 1, 1.25, 1.5, 2];

function createSession({ request, engine, claim, changed, preferences }) {
  const state = {
    active: false,
    book: null,
    segment: null,
    phase: 'paused',
    error: '',
    voices: [],
    edgeVoices: [],
    onlineVoices: [],
    provider: preferences.provider || 'local',
    favorites: preferences.favorites || [],
    rate: preferences.rate || 1,
    voice: preferences.voice || '',
    volume: 1,
    preview: false,
  };
  let generation = 0;
  let cancel = () => {};
  let target = null;
  let previewRestore;
  const invalidate = () => {
    generation++;
    cancel();
    cancel = () => {};
    state.preview = false;
    previewRestore = null;
    return generation;
  };
  const phase = value => {
    state.phase = value;
    changed(state);
  };
  const moving = () => ['preparing', 'playing'].includes(state.phase);
  const fail = (mark, error) => {
    if (mark !== generation) return;
    invalidate();
    state.error = (
      error && error.message ? error.message : String(error)
    ).replace(/^Error invoking remote method '[^']+': Error: /, '');
    phase('error');
  };
  const providerOf = voice =>
    voice.provider || (voice.online ? 'online' : 'local');
  const getVoice = async mark => {
    if (state.provider === 'edge') {
      if (!state.edgeVoices.length) {
        const list = await request('edgeVoices');
        if (mark !== generation) return null;
        state.edgeVoices = (list || []).map(v => ({ ...v, provider: 'edge' }));
      }
      if (!state.edgeVoices.length)
        throw new Error('未获取到免费神经语音，请检查网络或切换本机音色。');
      const voice =
        state.edgeVoices.find(v => v.id === state.voice) || state.edgeVoices[0];
      state.voice = voice.id;
      return voice;
    }
    if (state.provider === 'online') {
      const voice = state.onlineVoices.find(v => v.id === state.voice);
      if (!voice) throw new Error('未选在线音色，请重新连接或切换本机。');
      return voice;
    }
    const voices = await engine.voices();
    if (mark !== generation) return null;
    state.voices = voices;
    if (!state.voices.length)
      throw new Error(
        '未找到本机中文语音。请在 Windows 设置中安装中文语音，或切换至免费神经语音。'
      );
    const voice =
      state.voices.find(v => v.id === state.voice) || state.voices[0];
    state.voice = voice.id;
    return voice;
  };
  async function run(book, position, speak = true) {
    const mark = invalidate();
    target = position;
    if (!state.book || state.book.id !== book.id) state.segment = null;
    state.book = book;
    state.error = '';
    phase(speak ? 'preparing' : 'paused');
    try {
      const segment = await request('speech', book.id, position);
      if (mark !== generation) return;
      if (!segment) {
        if (speak && position && position.step === 1 && state.segment) {
          await request('markSpeech', book.id, state.segment.ticket, true);
          if (mark !== generation) return;
        }
        phase('ended');
        return;
      }
      state.segment = segment;
      target = { at: segment.start };
      if (!speak) return changed(state);
      const voice = await getVoice(mark);
      if (!voice) return;
      let started = false;
      const prefetchNext = () => {
        if (
          typeof engine.prefetch !== 'function' ||
          voice.provider !== 'edge' ||
          segment.next == null
        )
          return;
        request('peekSpeech', book.id, segment.next, 3)
          .then(upcoming => {
            if (mark !== generation || !Array.isArray(upcoming)) return;
            for (const item of upcoming) {
              engine.prefetch(voice, state, {
                book: book.id,
                start: item.start,
              });
            }
          })
          .catch(() => {});
      };
      prefetchNext();
      cancel = engine.speak(
        segment.text,
        voice,
        state,
        {
          start() {
            if (mark !== generation || started) return;
            started = true;
            phase('playing');
            request('markSpeech', book.id, segment.ticket, false).catch(error =>
              fail(mark, error)
            );
          },
          end() {
            if (mark !== generation) return;
            if (!started) return fail(mark, new Error('语音未开始，请重试。'));
            run(book, { at: segment.start, step: 1 });
          },
          error(error) {
            fail(mark, error);
          },
        },
        { book: book.id, ticket: segment.ticket, start: segment.start }
      );
    } catch (error) {
      fail(mark, error);
    }
  }
  function pause() {
    if (!moving() && !state.preview) return;
    invalidate();
    phase('paused');
  }
  function play() {
    if (!state.active || !state.book || moving() || state.phase === 'ended')
      return;
    return run(state.book, target);
  }
  function save() {
    preferences.save({
      rate: state.rate,
      provider: state.provider === 'online' ? null : state.provider,
      voice: state.provider === 'online' ? null : state.voice,
      favorites: state.favorites,
    });
  }
  return {
    state,
    async loadLocal() {
      state.voices = await engine.voices();
    },
    async loadEdge() {
      const list = await request('edgeVoices');
      state.edgeVoices = (list || []).map(v => ({ ...v, provider: 'edge' }));
      return state.edgeVoices;
    },
    setOnline(voices) {
      state.onlineVoices = voices.map(v => ({
        ...v,
        online: true,
        provider: 'online',
      }));
    },
    selectVoice(voice) {
      const provider = providerOf(voice);
      if (provider === state.provider && voice.id === state.voice) return;
      state.provider = provider;
      state.voice = voice.id;
      if (typeof engine.clearPrefetch === 'function') engine.clearPrefetch();
      save();
      if (moving()) return run(state.book, target);
      if (state.preview) pause();
      changed(state);
    },
    favorite(voice) {
      const key = `${providerOf(voice)}:${voice.id}`;
      state.favorites = state.favorites.includes(key)
        ? state.favorites.filter(id => id !== key)
        : [...state.favorites, key];
      save();
    },
    disconnect() {
      if (state.preview) pause();
      state.onlineVoices = [];
      if (state.provider === 'online') {
        pause();
        state.error = '在线语音已断开。请选择本机音色或重新连接。';
        phase('error');
      }
    },
    open(book, position) {
      if (!state.active) claim();
      state.active = true;
      if (!state.book || state.book.id !== book.id || position == null)
        state.segment = null;
      return run(book, position);
    },
    leave() {
      invalidate();
      if (typeof engine.clearPrefetch === 'function') engine.clearPrefetch();
      state.active = false;
      phase('paused');
    },
    play,
    pause,
    toggle() {
      return moving() || state.preview ? pause() : play();
    },
    jump(step) {
      if (!state.active || !state.book || !state.segment) return;
      if (step < 0 && state.phase === 'ended')
        return run(state.book, { at: state.segment.start }, false);
      if (!state.segment.previous && step < 0) return;
      return run(state.book, { at: state.segment.start, step }, moving());
    },
    configure(key, value) {
      if (key === 'rate' && !RATES.includes(value)) return;
      if (
        key === 'volume' &&
        (!Number.isFinite(value) || value < 0 || value > 1)
      )
        return;
      if (key === 'voice' && !state.voices.some(v => v.id === value)) return;
      if (!['rate', 'volume', 'voice'].includes(key)) return;
      state[key] = value;
      if (key === 'rate' && typeof engine.clearPrefetch === 'function')
        engine.clearPrefetch();
      if (key !== 'volume') save();
      if (state.active && state.book && moving())
        return run(state.book, target);
      if (state.preview) pause();
      changed(state);
    },
    async preview(selected) {
      const restore = state.preview
        ? previewRestore
        : state.active
        ? moving()
        : claim();
      const mark = invalidate();
      previewRestore = restore;
      state.preview = true;
      state.error = '';
      phase('paused');
      try {
        const voice = selected || (await getVoice(mark));
        if (!voice || mark !== generation) return;
        cancel = engine.speak(
          '清晨的河面映着微光，邮差推开了小站的门。',
          voice,
          state,
          {
            start() {},
            end() {
              if (mark !== generation) return;
              invalidate();
              if (typeof restore === 'function') restore();
              else if (restore) play();
              changed(state);
            },
            error(error) {
              fail(mark, error);
            },
          },
          'preview'
        );
      } catch (error) {
        fail(mark, error);
      }
    },
  };
}

module.exports = { createSession, RATES };
