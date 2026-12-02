<template>
  <dialog
    ref="dialog"
    class="voice-dialog"
    aria-labelledby="voice-heading"
    @close="$emit('close')"
    @click.self="$refs.dialog.close()"
  >
    <div class="voice-shell">
      <header class="voice-head">
        <div>
          <h2 id="voice-heading">选择朗读音色</h2>
          <p class="voice-sub">
            支持免费微软神经语音（免密钥）与本机离线语音，试听不影响阅读进度。
          </p>
        </div>
        <button
          type="button"
          class="icon-close"
          aria-label="关闭音色面板"
          autofocus
          @click="$refs.dialog.close()"
        >
          <svg-icon icon-class="x" />
        </button>
      </header>

      <div class="voice-tabs" role="group" aria-label="音色分类">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          class="tab-pill"
          :class="{ active: group === tab.id }"
          :aria-pressed="group === tab.id"
          @click="switchTab(tab.id)"
        >
          <span>{{ tab.name }}</span>
          <span v-if="tab.badge" class="tab-badge">{{ tab.badge }}</span>
        </button>
      </div>

      <div class="voice-content">
        <div v-if="group === 'edge'" class="provider-banner banner-free">
          <div class="banner-text">
            <strong>微软免费神经语音（Edge Neural）</strong>
            <span>自然拟人、无需配置密钥，联网即用。</span>
          </div>
          <button
            v-if="!loadingEdge && !state.edgeVoices.length"
            type="button"
            class="mini-action"
            @click="loadEdgeVoices"
          >
            重新加载
          </button>
        </div>

        <template v-if="group === 'online'">
          <div v-if="state.onlineVoices.length" class="provider-banner">
            <div class="banner-text">
              <strong>已连接 Azure Speech</strong>
              <span>仅发送当前朗读片段，密钥仅保留在本次会话内存中。</span>
            </div>
            <button
              type="button"
              class="mini-action danger"
              @click="disconnect"
            >
              断开连接
            </button>
          </div>
          <form v-else class="voice-form" @submit.prevent="connect">
            <p class="form-desc">
              如果您有自己的 Azure Speech
              订阅，可在此连接自定义区域音色。密钥只在本次会话使用，不会落盘保存。
            </p>
            <div class="form-grid">
              <label>
                <span>Azure 资源地区</span>
                <input
                  v-model.trim="region"
                  required
                  placeholder="例如 eastasia"
                  autocomplete="off"
                />
              </label>
              <label>
                <span>订阅密钥</span>
                <input
                  ref="key"
                  type="password"
                  required
                  placeholder="输入订阅密钥"
                  autocomplete="off"
                />
              </label>
            </div>
            <label class="consent">
              <input v-model="consent" type="checkbox" />
              <span
                >我同意将当前朗读文本发送到所选 Azure 区域并承担可能费用</span
              >
            </label>
            <button
              type="submit"
              class="submit-btn"
              :disabled="busy || !consent"
            >
              {{ busy ? '正在连接…' : '连接并加载中文音色' }}
            </button>
          </form>
        </template>

        <div
          v-if="error || (state.phase === 'error' && state.error)"
          class="voice-alert"
          role="alert"
        >
          {{ error || state.error }}
        </div>

        <div v-if="emptyMessage" class="voice-empty" role="status">
          {{ emptyMessage }}
        </div>

        <ul v-if="items.length" class="voice-list">
          <li
            v-for="voice in items"
            :key="keyFor(voice)"
            class="voice-row"
            :class="{ current: selected(voice) }"
          >
            <div class="voice-info">
              <div
                class="voice-avatar"
                :class="avatarClass(voice)"
                aria-hidden="true"
              >
                {{ avatarChar(voice) }}
              </div>
              <div class="voice-text">
                <div class="voice-name-line">
                  <strong>{{ voice.name }}</strong>
                  <span class="source-tag" :class="'tag-' + providerOf(voice)">
                    {{ sourceLabel(voice) }}
                  </span>
                </div>
                <small>{{ voiceSubtitle(voice) }}</small>
              </div>
            </div>

            <div class="voice-actions">
              <button
                type="button"
                class="action-btn"
                :aria-label="'试听 ' + voice.name"
                @click="previewVoice(voice)"
              >
                <svg-icon
                  :icon-class="
                    state.preview && previewingKey === keyFor(voice)
                      ? 'pause'
                      : 'play'
                  "
                  class="btn-svg"
                />
                <span>{{
                  state.preview && previewingKey === keyFor(voice)
                    ? '停止'
                    : '试听'
                }}</span>
              </button>
              <button
                type="button"
                class="icon-btn"
                :class="{ favored: favorite(voice) }"
                :aria-label="
                  (favorite(voice) ? '取消收藏 ' : '收藏 ') + voice.name
                "
                :aria-pressed="favorite(voice)"
                :title="favorite(voice) ? '取消收藏' : '收藏音色'"
                @click="session.favorite(voice)"
              >
                <svg-icon
                  :icon-class="favorite(voice) ? 'heart-solid' : 'heart'"
                />
              </button>
              <button
                type="button"
                class="use-btn"
                :class="{ active: selected(voice) }"
                :aria-label="'使用 ' + voice.name"
                :disabled="selected(voice)"
                @click="session.selectVoice(voice)"
              >
                {{ selected(voice) ? '使用中' : '使用' }}
              </button>
            </div>
          </li>
        </ul>
      </div>

      <footer v-if="state.preview" class="voice-footer">
        <span class="preview-indicator">
          <span class="pulse-dot" />
          正在试听样文…
        </span>
        <button type="button" class="mini-action" @click="session.pause()">
          停止试听
        </button>
      </footer>
    </div>
  </dialog>
</template>

<script>
export default {
  props: { session: { type: Object, required: true } },
  data: () => ({
    group: 'edge',
    region: '',
    consent: false,
    busy: false,
    error: '',
    loadingLocal: true,
    loadingEdge: false,
    previewingKey: '',
    tabs: [
      { id: 'edge', name: '免费神经语音', badge: '推荐' },
      { id: 'local', name: '本机离线' },
      { id: 'favorites', name: '收藏' },
      { id: 'online', name: 'Azure 密钥' },
    ],
  }),
  computed: {
    state() {
      return this.session.state;
    },
    items() {
      if (this.group === 'edge') return this.state.edgeVoices || [];
      if (this.group === 'local') return this.state.voices || [];
      if (this.group === 'online') return this.state.onlineVoices || [];
      return [
        ...(this.state.edgeVoices || []),
        ...(this.state.voices || []),
        ...(this.state.onlineVoices || []),
      ].filter(this.favorite);
    },
    emptyMessage() {
      if (this.items.length) return '';
      if (this.group === 'edge') {
        return this.loadingEdge
          ? '正在获取免费神经语音列表…'
          : '未能加载免费神经语音，请检查网络后点击“重新加载”，或切换至本机离线语音。';
      }
      if (this.group === 'local') {
        return this.loadingLocal
          ? '正在查找本机中文语音…'
          : '未找到本机中文语音，推荐直接使用“免费神经语音”，或在 Windows 设置中安装中文语音包。';
      }
      if (this.group === 'favorites') {
        return '还没有收藏的音色，点击音色右侧心形图标即可收藏。';
      }
      return '';
    },
  },
  watch: {
    'state.preview'(val) {
      if (!val) this.previewingKey = '';
    },
  },
  async mounted() {
    this.$refs.dialog.showModal();
    if (this.state.provider === 'local') this.group = 'local';
    else if (this.state.provider === 'online') this.group = 'online';
    else this.group = 'edge';

    const tasks = [
      this.session
        .loadLocal()
        .catch(() => {})
        .finally(() => {
          this.loadingLocal = false;
        }),
      this.loadEdgeVoices(),
    ];
    await Promise.all(tasks);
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
    providerOf(voice) {
      return voice.provider || (voice.online ? 'online' : 'local');
    },
    keyFor(voice) {
      return `${this.providerOf(voice)}:${voice.id}`;
    },
    sourceLabel(voice) {
      const p = this.providerOf(voice);
      if (p === 'edge') return '免费神经';
      if (p === 'online') return 'Azure';
      return '本机离线';
    },
    voiceSubtitle(voice) {
      if (voice.desc) return voice.desc;
      const p = this.providerOf(voice);
      if (p === 'online') return `${voice.locale || 'zh-CN'} · 云端合成`;
      if (p === 'edge') return `${voice.locale || 'zh-CN'} · 神经语音`;
      return '系统内置语音 · 离线可用';
    },
    avatarChar(voice) {
      const first = Array.from(voice.name || '声')[0];
      return first || '声';
    },
    avatarClass(voice) {
      const p = this.providerOf(voice);
      if (voice.gender === 'Male') return 'avatar-male';
      if (voice.gender === 'Female') return 'avatar-female';
      return p === 'local' ? 'avatar-local' : 'avatar-female';
    },
    favorite(voice) {
      return this.state.favorites.includes(this.keyFor(voice));
    },
    selected(voice) {
      return (
        this.state.voice === voice.id &&
        this.state.provider === this.providerOf(voice)
      );
    },
    switchTab(id) {
      this.group = id;
      this.error = '';
      if (id === 'edge' && !(this.state.edgeVoices || []).length) {
        this.loadEdgeVoices();
      }
    },
    async loadEdgeVoices() {
      if (this.loadingEdge) return;
      if ((this.state.edgeVoices || []).length) return;
      this.loadingEdge = true;
      this.error = '';
      try {
        await this.session.loadEdge();
      } catch (error) {
        if (this.group === 'edge') {
          this.error = error.message.replace(
            /^Error invoking remote method '[^']+': Error: /,
            ''
          );
        }
      } finally {
        this.loadingEdge = false;
      }
    },
    previewVoice(voice) {
      const key = this.keyFor(voice);
      if (this.state.preview && this.previewingKey === key) {
        this.session.pause();
        return;
      }
      this.previewingKey = key;
      this.session.preview(voice);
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

<style lang="scss" scoped>
.voice-dialog {
  width: min(720px, calc(100vw - 40px));
  max-height: 84vh;
  padding: 0;
  border: 1px solid var(--color-secondary-bg);
  border-radius: 18px;
  background: var(--color-body-bg);
  color: var(--color-text);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.28);
  overflow: hidden;
}

.voice-dialog::backdrop {
  background: rgba(0, 0, 0, 0.48);
  backdrop-filter: blur(6px);
}

.voice-shell {
  display: flex;
  flex-direction: column;
  max-height: 84vh;
}

.voice-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 24px 12px;

  h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 800;
  }
}

.voice-sub {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--color-secondary);
}

.icon-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
  flex-shrink: 0;

  &:hover {
    opacity: 0.85;
  }
}

.voice-tabs {
  display: flex;
  gap: 8px;
  padding: 4px 24px 16px;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--color-secondary-bg);
}

.tab-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
  font-size: 13px;
  font-weight: 600;
  transition: background 0.15s ease, color 0.15s ease;

  &.active {
    background: var(--color-primary);
    color: #ffffff;
    .tab-badge {
      background: rgba(255, 255, 255, 0.24);
      color: #ffffff;
    }
  }
}

.tab-badge {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--color-primary-bg);
  color: var(--color-primary);
  font-weight: 700;
}

.voice-content {
  padding: 16px 24px 22px;
  overflow-y: auto;
  flex: 1;
}

.provider-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-radius: 12px;
  background: var(--color-secondary-bg);
  margin-bottom: 14px;
  flex-wrap: wrap;
}

.banner-free {
  background: var(--color-primary-bg-for-transparent);
}

.banner-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  strong {
    font-size: 14px;
  }
  span {
    font-size: 12px;
    color: var(--color-secondary);
  }
}

.voice-alert {
  padding: 10px 14px;
  border-radius: 10px;
  background: rgba(229, 72, 77, 0.12);
  color: #e5484d;
  font-size: 13px;
  margin-bottom: 14px;
}

.voice-empty {
  padding: 36px 16px;
  text-align: center;
  font-size: 14px;
  color: var(--color-secondary);
}

.voice-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.voice-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--color-secondary-bg-for-transparent);
  border: 1px solid transparent;
  transition: background 0.15s ease, border-color 0.15s ease;
  flex-wrap: wrap;

  &:hover {
    background: var(--color-secondary-bg);
  }
  &.current {
    border-color: var(--color-primary);
    background: var(--color-primary-bg-for-transparent);
  }
}

.voice-info {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1 1 200px;
}

.voice-avatar {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  font-weight: 800;
  font-size: 16px;
  flex-shrink: 0;
  user-select: none;
}

.avatar-female {
  background: linear-gradient(135deg, #5e72e4, #825ee4);
}
.avatar-male {
  background: linear-gradient(135deg, #2b8cbe, #38b2ac);
}
.avatar-local {
  background: linear-gradient(135deg, #6b7280, #9ca3af);
}

.voice-text {
  min-width: 0;
  small {
    display: block;
    margin-top: 3px;
    font-size: 12px;
    color: var(--color-secondary);
  }
}

.voice-name-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  strong {
    font-size: 15px;
    font-weight: 700;
  }
}

.source-tag {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 6px;
  font-weight: 700;
}

.tag-edge {
  background: rgba(51, 94, 234, 0.14);
  color: var(--color-primary);
}
.tag-local {
  background: var(--color-secondary-bg);
  color: var(--color-secondary);
}
.tag-online {
  background: rgba(16, 185, 129, 0.14);
  color: #10b981;
}

.voice-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.action-btn,
.mini-action {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 34px;
  padding: 0 12px;
  border-radius: 8px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
  font-size: 13px;
  font-weight: 600;

  &:hover {
    opacity: 0.88;
  }
  &.danger {
    color: #e5484d;
  }
}

.btn-svg {
  width: 12px;
  height: 12px;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 8px;
  background: var(--color-secondary-bg);
  color: var(--color-secondary);

  &.favored {
    color: #e5484d;
  }
  &:hover {
    opacity: 0.88;
  }
}

.use-btn {
  height: 34px;
  padding: 0 14px;
  border-radius: 8px;
  background: var(--color-primary);
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;

  &.active,
  &:disabled {
    background: var(--color-primary-bg);
    color: var(--color-primary);
  }
}

.voice-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  border-radius: 14px;
  background: var(--color-secondary-bg-for-transparent);
}

.form-desc {
  margin: 0;
  font-size: 13px;
  color: var(--color-secondary);
  line-height: 1.5;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 12px;

  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
  }

  input {
    height: 38px;
    padding: 0 12px;
    border-radius: 8px;
    border: 1px solid var(--color-secondary-bg);
    background: var(--color-body-bg);
    color: var(--color-text);
    font-size: 14px;
  }
}

.consent {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--color-secondary);
}

.submit-btn {
  align-self: flex-start;
  height: 38px;
  padding: 0 18px;
  border-radius: 10px;
  background: var(--color-primary);
  color: #ffffff;
  font-size: 14px;
  font-weight: 700;
  &:disabled {
    opacity: 0.5;
  }
}

.voice-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 24px;
  border-top: 1px solid var(--color-secondary-bg);
  background: var(--color-secondary-bg-for-transparent);
}

.preview-indicator {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-primary);
}

.pulse-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--color-primary);
  animation: pulse 1.2s infinite ease-in-out;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.4;
    transform: scale(0.8);
  }
}

button:focus-visible,
input:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
</style>
