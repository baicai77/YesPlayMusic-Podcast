<template>
  <dialog
    ref="dialog"
    class="voice-dialog"
    aria-labelledby="voice-heading"
    @close="$emit('close')"
  >
    <header class="voice-head">
      <div
        ><h2 id="voice-heading">选择音色</h2
        ><p>用同一段样文试听，不改变收听进度。</p></div
      >
      <button type="button" autofocus @click="$refs.dialog.close()"
        >关闭</button
      >
    </header>
    <div class="voice-tabs" role="group" aria-label="音色分类">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        :aria-pressed="group === tab.id"
        @click="group = tab.id"
        >{{ tab.name }}</button
      >
    </div>
    <div class="voice-content">
      <template v-if="group === 'online'">
        <p v-if="state.onlineVoices.length" class="voice-note"
          >已连接。本次仅发送当前朗读片段；试听只发送样文。<button
            type="button"
            @click="disconnect"
            >断开在线音色</button
          ></p
        >
        <form v-else class="voice-form" @submit.prevent="connect">
          <p
            >在线朗读会把当前片段发送到所选 Azure
            地区，可能产生费用。密钥只在本次会话使用，不会保存。</p
          >
          <label
            >Azure 资源地区
            <input
              v-model.trim="region"
              required
              placeholder="例如 eastasia"
              autocomplete="off"
          /></label>
          <label
            >订阅密钥
            <input ref="key" type="password" required autocomplete="off"
          /></label>
          <label class="consent"
            ><input v-model="consent" type="checkbox" />
            我同意上述文本传输及可能的费用</label
          >
          <button type="submit" :disabled="busy || !consent">{{
            busy ? '正在连接…' : '连接并加载中文音色'
          }}</button>
        </form>
      </template>
      <p
        v-if="error || (state.phase === 'error' && state.error)"
        role="alert"
        >{{ error || state.error }}</p
      >
      <p v-if="!items.length && group !== 'online'" role="status">{{
        group === 'favorites'
          ? '还没有可用的收藏。可以在音色列表中收藏喜欢的声音。'
          : loadingLocal
          ? '正在查找本机中文音色…'
          : '未找到本机中文音色，可在 Windows 设置中添加。'
      }}</p>
      <ul v-if="items.length" class="voice-list">
        <li v-for="voice in items" :key="keyFor(voice)">
          <div
            ><strong>{{ voice.name }}</strong
            ><small>{{
              voice.online ? voice.locale + ' · 在线' : '本机 · 离线'
            }}</small></div
          >
          <div class="voice-actions">
            <button
              type="button"
              :aria-label="'试听 ' + voice.name"
              @click="session.preview(voice)"
              >试听</button
            >
            <button
              type="button"
              :aria-label="
                (favorite(voice) ? '取消收藏 ' : '收藏 ') + voice.name
              "
              :aria-pressed="favorite(voice)"
              @click="session.favorite(voice)"
              >{{ favorite(voice) ? '已收藏' : '收藏' }}</button
            >
            <button
              type="button"
              :aria-label="'使用 ' + voice.name"
              :disabled="selected(voice)"
              @click="session.selectVoice(voice)"
              >{{ selected(voice) ? '当前' : '使用' }}</button
            >
          </div>
        </li>
      </ul>
    </div>
    <footer v-if="state.preview"
      ><button type="button" @click="session.pause()">停止试听</button></footer
    >
  </dialog>
</template>

<script>
export default {
  props: { session: { type: Object, required: true } },
  data: () => ({
    group: 'local',
    region: '',
    consent: false,
    busy: false,
    error: '',
    loadingLocal: true,
    tabs: [
      { id: 'local', name: '本机' },
      { id: 'online', name: '在线' },
      { id: 'favorites', name: '收藏' },
    ],
  }),
  computed: {
    state() {
      return this.session.state;
    },
    items() {
      if (this.group === 'local') return this.state.voices;
      if (this.group === 'online') return this.state.onlineVoices;
      return [...this.state.voices, ...this.state.onlineVoices].filter(
        this.favorite
      );
    },
  },
  async mounted() {
    this.$refs.dialog.showModal();
    try {
      await this.session.loadLocal();
    } finally {
      this.loadingLocal = false;
    }
  },
  beforeDestroy() {
    if (this.busy) this.call('onlineDisable').catch(() => {});
  },
  methods: {
    call(op, ...args) {
      return window
        .require('electron')
        .ipcRenderer.invoke('audiobook', op, ...args);
    },
    keyFor(voice) {
      return `${voice.online ? 'online' : 'local'}:${voice.id}`;
    },
    favorite(voice) {
      return this.state.favorites.includes(this.keyFor(voice));
    },
    selected(voice) {
      return (
        this.state.voice === voice.id &&
        this.state.provider === (voice.online ? 'online' : 'local')
      );
    },
    async connect() {
      if (this.busy) return;
      this.busy = true;
      this.error = '';
      const request = this.call(
        'onlineEnable',
        this.region.toLowerCase(),
        this.$refs.key.value.trim(),
        this.consent
      );
      this.$refs.key.value = '';
      try {
        this.session.setOnline(await request);
      } catch (error) {
        this.error = error.message.replace(
          /^Error invoking remote method '[^']+': Error: /,
          ''
        );
      } finally {
        this.busy = false;
      }
    },
    async disconnect() {
      this.session.disconnect();
      await this.call('onlineDisable');
      this.consent = false;
    },
  },
};
</script>

<style scoped>
.voice-dialog {
  width: min(680px, calc(100vw - 48px));
  max-height: 82vh;
  padding: 24px;
  border: 1px solid var(--color-secondary-bg);
  border-radius: 16px;
  background: var(--color-body-bg);
  color: var(--color-text);
  box-sizing: border-box;
  overflow: auto;
}
.voice-dialog::backdrop {
  background: rgba(0, 0, 0, 0.52);
}
.voice-head,
.voice-list li,
.voice-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
h2,
.voice-head p {
  margin: 0 0 8px;
}
.voice-tabs,
.voice-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.voice-tabs {
  margin: 16px 0;
}
.voice-list {
  list-style: none;
  padding: 0;
  margin: 0;
}
.voice-list li {
  border-top: 1px solid var(--color-secondary-bg);
  padding: 12px 0;
}
.voice-list small {
  display: block;
}
.voice-form {
  display: grid;
  gap: 12px;
}
.voice-form label {
  display: grid;
  gap: 6px;
}
.voice-form .consent {
  display: flex;
  align-items: center;
}
button,
input:not([type='checkbox']) {
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
}
button[aria-pressed='true'] {
  background: var(--color-primary-bg);
  font-weight: 700;
}
button:focus-visible,
input:focus-visible {
  outline: 2px solid var(--color-primary);
}
</style>
