<template>
  <section class="book-controls" aria-label="听书播放控制" @click.stop>
    <div class="left-info">
      <router-link
        class="book-badge"
        :to="{ name: 'audiobookReader', params: { id: state.book.id } }"
        aria-hidden="true"
        tabindex="-1"
      >
        {{ bookInitial }}
      </router-link>
      <div class="book-status">
        <router-link
          class="book-title"
          :to="{ name: 'audiobookReader', params: { id: state.book.id } }"
          :title="state.book.name"
        >
          {{ state.book.name }}
        </router-link>
        <div class="book-sub" role="status">
          <span class="phase-dot" :class="'phase-' + state.phase" />
          <span class="chapter-text" :title="chapter">{{ chapter }}</span>
          <span class="sep">·</span>
          <span>{{ status }}</span>
        </div>
        <span v-if="state.error" class="book-error" role="alert">
          {{ state.error }}
        </span>
      </div>
    </div>

    <div class="center-transport">
      <button
        type="button"
        class="transport-btn"
        title="上一段"
        aria-label="上一段"
        :disabled="!state.segment || !state.segment.previous"
        @click="session.jump(-1)"
      >
        <svg-icon icon-class="previous" />
      </button>
      <button
        type="button"
        class="play-btn"
        :title="action"
        :aria-label="action"
        @click="toggle"
      >
        <svg-icon :icon-class="isPlayingLike ? 'pause' : 'play'" />
      </button>
      <button
        type="button"
        class="transport-btn"
        title="下一段"
        aria-label="下一段"
        :disabled="!state.segment || state.phase === 'ended'"
        @click="session.jump(1)"
      >
        <svg-icon icon-class="next" />
      </button>
    </div>

    <div class="right-tools">
      <label class="rate-box" title="朗读语速">
        <select
          aria-label="朗读语速"
          :value="state.rate"
          @change="set('rate', +$event.target.value)"
        >
          <option v-for="rate in rates" :key="rate" :value="rate">
            {{ rate }}×
          </option>
        </select>
      </label>

      <button
        ref="voiceButton"
        type="button"
        class="voice-pill"
        aria-haspopup="dialog"
        @click="showVoices = true"
      >
        <span class="voice-name">{{ currentVoiceLabel }}</span>
        <span class="voice-kind" :class="'kind-' + state.provider">
          {{ providerLabel }}
        </span>
      </button>

      <label class="volume-box" title="朗读音量">
        <svg-icon
          :icon-class="state.volume === 0 ? 'volume-mute' : 'volume'"
          class="vol-icon"
        />
        <input
          type="range"
          aria-label="朗读音量"
          min="0"
          max="1"
          step="0.05"
          :value="state.volume"
          @input="set('volume', +$event.target.value)"
        />
      </label>

      <button
        type="button"
        class="exit-btn"
        title="退出朗读"
        aria-label="退出朗读"
        @click="session.leave()"
      >
        <svg-icon icon-class="x" />
      </button>
    </div>

    <AudiobookVoices
      v-if="showVoices"
      :session="session"
      @close="closeVoices"
    />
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
    bookInitial() {
      const cleaned = (this.state.book?.name || '书').replace(/^[《【\s]+/, '');
      return Array.from(cleaned)[0] || '书';
    },
    chapter() {
      return this.state.segment?.title || '正文';
    },
    isPlayingLike() {
      return (
        this.state.preview ||
        ['preparing', 'playing'].includes(this.state.phase)
      );
    },
    providerLabel() {
      if (this.state.provider === 'edge') return '免费神经';
      if (this.state.provider === 'online') return 'Azure';
      return '本机';
    },
    currentVoiceLabel() {
      const list =
        this.state.provider === 'edge'
          ? this.state.edgeVoices || []
          : this.state.provider === 'online'
          ? this.state.onlineVoices || []
          : this.state.voices || [];
      const found = list.find(v => v.id === this.state.voice);
      return found ? found.name : '音色';
    },
    status() {
      if (this.state.preview) return '试听中';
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
      return this.isPlayingLike ? '暂停' : '继续';
    },
  },
  methods: {
    closeVoices() {
      this.showVoices = false;
      this.$nextTick(() => this.$refs.voiceButton?.focus());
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

<style lang="scss" scoped>
.book-controls {
  display: grid;
  grid-template-columns: minmax(180px, 1.15fr) auto minmax(240px, 1.15fr);
  align-items: center;
  gap: 16px;
  width: 100%;
  height: 100%;
  padding: 0 6vw;
  box-sizing: border-box;
  color: var(--color-text);
}

@media (max-width: 1100px) {
  .book-controls {
    padding: 0 20px;
    gap: 10px;
  }
}

.left-info {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.book-badge {
  flex-shrink: 0;
  width: 42px;
  height: 42px;
  border-radius: 10px;
  background: linear-gradient(135deg, var(--color-primary), #6c88ff);
  color: #ffffff;
  font-weight: 800;
  font-size: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
  box-shadow: 0 4px 12px rgba(51, 94, 234, 0.28);
  &:hover {
    text-decoration: none;
    opacity: 0.92;
  }
}

.book-status {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.book-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.book-sub {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--color-secondary);
  min-width: 0;
}

.chapter-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 180px;
}

.phase-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--color-secondary);

  &.phase-playing {
    background: var(--color-primary);
    box-shadow: 0 0 0 3px var(--color-primary-bg-for-transparent);
  }
  &.phase-preparing {
    background: #f59e0b;
  }
  &.phase-error {
    background: #e5484d;
  }
}

.book-error {
  font-size: 11px;
  color: #e5484d;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.center-transport {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.transport-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  color: var(--color-text);
  transition: background 0.15s ease, opacity 0.15s ease;

  &:hover:not(:disabled) {
    background: var(--color-secondary-bg-for-transparent);
  }
  &:disabled {
    opacity: 0.35;
  }
}

.play-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: var(--color-primary);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(51, 94, 234, 0.32);
  transition: transform 0.15s ease, opacity 0.15s ease;

  &:hover {
    transform: scale(1.05);
  }
  &:active {
    transform: scale(0.96);
  }
}

.right-tools {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.rate-box select {
  height: 32px;
  padding: 0 8px;
  border: none;
  border-radius: 8px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
  font-size: 12px;
  font-weight: 700;
}

.voice-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
  font-size: 12px;
  font-weight: 600;
  max-width: 150px;

  &:hover {
    opacity: 0.88;
  }
}

.voice-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.voice-kind {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 999px;
  font-weight: 700;
  flex-shrink: 0;
  background: var(--color-primary-bg);
  color: var(--color-primary);

  &.kind-local {
    background: var(--color-secondary-bg-for-transparent);
    color: var(--color-secondary);
  }
}

.volume-box {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text);

  .vol-icon {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
  }
  input[type='range'] {
    width: 68px;
    accent-color: var(--color-primary);
  }
}

.exit-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  color: var(--color-secondary);

  &:hover {
    background: var(--color-secondary-bg);
    color: var(--color-text);
  }
}

button:focus-visible,
input:focus-visible,
select:focus-visible,
a:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
</style>
