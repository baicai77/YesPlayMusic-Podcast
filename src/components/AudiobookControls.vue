<template>
  <section class="book-controls" aria-label="听书播放控制" @click.stop>
    <div class="book-status">
      <router-link
        :to="{ name: 'audiobookReader', params: { id: state.book.id } }"
        >{{ state.book.name }}</router-link
      >
      <span role="status">{{ chapter }} · {{ status }}</span>
      <span v-if="state.error" role="alert">{{ state.error }}</span>
    </div>
    <button
      type="button"
      :disabled="!state.segment || !state.segment.previous"
      @click="session.jump(-1)"
      >上段</button
    >
    <button type="button" @click="toggle">{{ action }}</button>
    <button
      type="button"
      :disabled="!state.segment || state.phase === 'ended'"
      @click="session.jump(1)"
      >下段</button
    >
    <label
      >音量
      <input
        type="range"
        min="0"
        max="1"
        step="0.1"
        :value="state.volume"
        @change="set('volume', +$event.target.value)"
    /></label>
    <label
      >语速
      <select :value="state.rate" @change="set('rate', +$event.target.value)"
        ><option v-for="rate in rates" :key="rate" :value="rate"
          >{{ rate }}×</option
        ></select
      ></label
    >
    <button
      ref="voiceButton"
      type="button"
      aria-haspopup="dialog"
      @click="showVoices = true"
      >音色
      <span class="voice-kind">{{
        state.provider === 'online' ? '在线' : '本机'
      }}</span></button
    >
    <AudiobookVoices
      v-if="showVoices"
      :session="session"
      @close="closeVoices"
    />
    <button type="button" @click="session.leave()">退出朗读</button>
  </section>
</template>

<script>
import { mapState } from 'vuex';
import { RATES } from '../audiobook/session';
import AudiobookVoices from './AudiobookVoices.vue';

export default {
  components: { AudiobookVoices },
  data: () => ({ rates: RATES, showVoices: false }),
  computed: {
    ...mapState(['player']),
    session() {
      return this.player.audiobook;
    },
    state() {
      return this.player.audiobookState;
    },
    chapter() {
      return this.state.segment?.title || '正文';
    },
    status() {
      if (this.state.preview) return '正在试听';
      return {
        preparing: '准备中',
        playing: '朗读中',
        paused: '已暂停',
        ended: '已听完',
        error: '无法朗读',
      }[this.state.phase];
    },
    action() {
      if (this.state.phase === 'ended') return '从头重播';
      if (this.state.preview) return '停止试听';
      if (this.state.phase === 'error') return '重试';
      return ['preparing', 'playing'].includes(this.state.phase)
        ? '暂停'
        : '继续';
    },
  },
  methods: {
    closeVoices() {
      this.showVoices = false;
      this.$nextTick(() => this.$refs.voiceButton.focus());
    },
    toggle() {
      if (this.state.phase === 'ended')
        this.session.open(this.state.book, { chapter: 0 });
      else this.player.mediaCommand('toggle');
    },
    set(key, value) {
      this.session.configure(key, value);
    },
  },
};
</script>

<style scoped>
.book-controls {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
}
.book-status {
  display: grid;
  min-width: 9rem;
  flex: 1 1 10rem;
  overflow-wrap: anywhere;
}
.book-status a {
  font-weight: 700;
  color: var(--color-text);
}
.book-status span {
  font-size: 0.85rem;
}
.voice-kind {
  font-size: 0.75rem;
  font-weight: 600;
  margin-inline-start: 4px;
}
button,
select {
  min-height: 40px;
  border-radius: 6px;
  padding-inline: 8px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
}
label {
  display: flex;
  align-items: center;
  gap: 6px;
}
select {
  max-width: 9rem;
}
input {
  width: 4rem;
}
button:focus-visible,
input:focus-visible,
select:focus-visible,
a:focus-visible {
  outline: 2px solid var(--color-primary);
}
</style>
