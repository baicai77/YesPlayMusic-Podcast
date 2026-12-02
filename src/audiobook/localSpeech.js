function createLocalSpeech(synth, Utterance, clock = window) {
  function voices() {
    return new Promise(resolve => {
      if (!synth) return resolve([]);
      const read = () =>
        synth
          .getVoices()
          .filter(v => v.localService && /^zh(?:-|$)/i.test(v.lang));
      const immediate = read();
      if (immediate.length) return resolve(immediate.map(describe));
      const done = () => {
        clock.clearTimeout(timer);
        synth.removeEventListener('voiceschanged', update);
        resolve(read().map(describe));
      };
      const update = () => {
        if (read().length) done();
      };
      const timer = clock.setTimeout(done, 3000);
      synth.addEventListener('voiceschanged', update);
    });
  }
  const describe = voice => ({ id: voice.voiceURI, name: voice.name });
  function speak(text, voice, state, events) {
    const native = synth
      .getVoices()
      .find(
        v =>
          v.voiceURI === voice.id &&
          v.localService &&
          /^zh(?:-|$)/i.test(v.lang)
      );
    if (!native) throw new Error('本机中文语音不可用，请重试。');
    const utterance = new Utterance(text);
    utterance.voice = native;
    utterance.lang = native.lang;
    utterance.rate = state.rate;
    utterance.volume = state.volume;
    let live = true;
    const clear = () => {
      live = false;
      clock.clearTimeout(timer);
      utterance.onstart = utterance.onend = utterance.onerror = null;
    };
    const timer = clock.setTimeout(() => {
      clear();
      synth.cancel();
      events.error(new Error('本机语音没有及时开始，请重试。'));
    }, 15000);
    utterance.onstart = () => {
      clock.clearTimeout(timer);
      events.start();
    };
    utterance.onend = () => {
      clear();
      events.end();
    };
    utterance.onerror = e => {
      clear();
      events.error(new Error(`本机语音失败（${e.error}），请重试。`));
    };
    synth.speak(utterance);
    return () => {
      if (live) {
        clear();
        synth.cancel();
      }
    };
  }
  return { voices, speak };
}

module.exports = { createLocalSpeech };
