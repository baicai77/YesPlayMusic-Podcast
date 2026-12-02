<template>
  <section
    class="book-shelf"
    :class="{ dragging }"
    @dragenter.prevent="onDragEnter"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="onDragLeave"
    @drop.prevent="drop"
  >
    <header class="shelf-header">
      <div class="header-title">
        <h1>听书书架</h1>
        <p class="subtitle">
          {{
            books.length
              ? `共 ${books.length} 本本地读物 · 支持拖入 TXT 直接导入`
              : '导入本地 TXT 小说，搭配免费微软神经语音沉浸听书'
          }}
        </p>
      </div>
      <button
        type="button"
        class="primary-btn"
        :disabled="busy"
        @click="choose()"
      >
        <svg-icon icon-class="plus" class="btn-icon" />
        <span>{{ busy ? '正在打开…' : '导入 TXT' }}</span>
      </button>
    </header>

    <div v-if="error" class="banner banner-error" role="alert">
      <span>{{ error }}</span>
      <button type="button" class="banner-close" @click="error = ''">
        <svg-icon icon-class="x" />
      </button>
    </div>

    <div v-if="busy" class="banner banner-status" role="status">
      正在读取并建立书目索引…
    </div>

    <div v-if="dragging" class="drop-overlay">
      <div class="drop-overlay-inner">
        <span class="drop-badge">TXT</span>
        <p>松开鼠标，立即导入书架</p>
      </div>
    </div>

    <div v-if="!books.length && !busy" class="empty-state">
      <div class="empty-icon" aria-hidden="true">
        <svg viewBox="0 0 64 64" fill="none">
          <rect
            x="10"
            y="10"
            width="44"
            height="44"
            rx="12"
            stroke="currentColor"
            stroke-width="2.5"
          />
          <path
            d="M22 24h20M22 32h20M22 40h12"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <h2>书架还是空的</h2>
      <p>将电脑里的 TXT 小说拖放到此处，或点击下方按钮选择文件导入。</p>
      <button type="button" class="primary-btn" @click="choose()">
        <svg-icon icon-class="plus" class="btn-icon" />
        <span>选择本地 TXT</span>
      </button>
    </div>

    <template v-else-if="books.length">
      <router-link
        class="featured-card"
        :to="{ name: 'audiobookReader', params: { id: books[0].id } }"
      >
        <div
          class="book-cover cover-lg"
          :style="coverStyle(books[0].name)"
          aria-hidden="true"
        >
          <span class="cover-spine" />
          <span class="cover-char">{{ bookInitial(books[0].name) }}</span>
        </div>
        <div class="featured-body">
          <span class="pill-tag">
            {{
              books[0].cursor && books[0].cursor.finished
                ? '已听完'
                : '最近收听'
            }}
          </span>
          <h2 class="featured-title">{{ books[0].name }}</h2>
          <p class="featured-meta">
            {{
              books[0].cursor
                ? books[0].cursor.finished
                  ? '全书已播完 · 100%，可随时从头重播'
                  : `上次进度：${books[0].cursor.title}${
                      progressPercent(books[0]) != null
                        ? ' · ' + progressPercent(books[0]) + '%'
                        : ''
                    }`
                : '尚未开始朗读，点击进入阅读与听书'
            }}
          </p>
          <div
            v-if="progressPercent(books[0]) != null"
            class="shelf-progress"
            aria-hidden="true"
          >
            <div
              class="shelf-progress-fill"
              :style="{ width: progressPercent(books[0]) + '%' }"
            />
          </div>
        </div>
        <div class="featured-cta">
          <span class="cta-pill">
            <svg-icon icon-class="play" class="cta-icon" />
            {{
              books[0].cursor && !books[0].cursor.finished
                ? '继续收听'
                : '打开阅读'
            }}
          </span>
        </div>
      </router-link>

      <div v-if="books.length > 1" class="shelf-section">
        <h3 class="section-label">全部读物</h3>
        <ol class="book-grid">
          <li v-for="book in books.slice(1)" :key="book.id" class="book-item">
            <router-link
              class="book-card"
              :to="{ name: 'audiobookReader', params: { id: book.id } }"
            >
              <div
                class="book-cover"
                :style="coverStyle(book.name)"
                aria-hidden="true"
              >
                <span class="cover-spine" />
                <span class="cover-char">{{ bookInitial(book.name) }}</span>
              </div>
              <div class="book-meta">
                <strong class="book-name" :title="book.name">{{
                  book.name
                }}</strong>
                <span class="book-progress">
                  {{
                    book.cursor
                      ? book.cursor.finished
                        ? '已听完'
                        : book.cursor.title
                      : '未开始'
                  }}
                </span>
              </div>
            </router-link>
          </li>
        </ol>
      </div>
    </template>
  </section>
</template>

<script>
const { ipcRenderer } = window.require('electron');

const COVER_PALETTES = [
  ['#4f6ef7', '#7b93ff'],
  ['#1f9d7a', '#4bc4a1'],
  ['#d96b43', '#f29a72'],
  ['#7c5ce6', '#a88ef5'],
  ['#2b8cbe', '#5eb5e0'],
  ['#c4557a', '#e684a3'],
  ['#b8822c', '#dfae59'],
];

export default {
  data: () => ({
    books: [],
    busy: false,
    error: '',
    dragging: false,
    dragDepth: 0,
  }),
  async created() {
    try {
      this.books = await ipcRenderer.invoke('audiobook', 'list');
    } catch (error) {
      this.error = error.message;
    }
  },
  methods: {
    progressPercent(book) {
      if (!book || !book.cursor) return null;
      if (book.cursor.finished) return 100;
      if (book.size && book.size > 0 && Number.isFinite(book.cursor.start)) {
        return Math.min(
          99.9,
          Math.max(0.1, (book.cursor.start / book.size) * 100)
        ).toFixed(1);
      }
      return null;
    },
    bookInitial(name) {
      const cleaned = (name || '书').replace(/^[《【\s]+/, '');
      return Array.from(cleaned)[0] || '书';
    },
    coverStyle(name) {
      let hash = 0;
      for (const ch of name || '') {
        hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
      }
      const [from, to] = COVER_PALETTES[hash % COVER_PALETTES.length];
      return {
        background: `linear-gradient(135deg, ${from}, ${to})`,
      };
    },
    onDragEnter() {
      this.dragDepth += 1;
      this.dragging = true;
    },
    onDragLeave() {
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (this.dragDepth === 0) this.dragging = false;
    },
    async choose(suggested) {
      if (this.busy) return;
      this.busy = true;
      this.error = '';
      try {
        const book = await ipcRenderer.invoke(
          'audiobook',
          'choose',
          null,
          suggested
        );
        if (book)
          this.$router.push({
            name: 'audiobookReader',
            params: { id: book.id },
          });
      } catch (error) {
        this.error = error.message;
      } finally {
        this.busy = false;
      }
    },
    drop(event) {
      this.dragDepth = 0;
      this.dragging = false;
      const [file] = event.dataTransfer.files;
      if (
        !file ||
        !/\.txt$/i.test(file.name) ||
        event.dataTransfer.files.length !== 1
      ) {
        this.error = '请一次拖入一个 TXT 文件';
        return;
      }
      this.choose(file.path);
    },
  },
};
</script>

<style lang="scss" scoped>
.book-shelf {
  position: relative;
  max-width: 1080px;
  margin: 0 auto;
  padding: 24px 0 80px;
  min-height: 62vh;
  color: var(--color-text);
}

.shelf-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 28px;
  flex-wrap: wrap;
}

.header-title h1 {
  margin: 0;
  font-size: 36px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.2;
}

.subtitle {
  margin: 8px 0 0;
  font-size: 14px;
  color: var(--color-secondary);
}

.primary-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 42px;
  padding: 0 20px;
  border-radius: 10px;
  background: var(--color-primary);
  color: #ffffff;
  font-size: 15px;
  font-weight: 600;
  transition: transform 0.16s ease, opacity 0.16s ease;

  &:hover:not(:disabled) {
    opacity: 0.92;
    transform: translateY(-1px);
  }
  &:active:not(:disabled) {
    transform: scale(0.98);
  }
  &:disabled {
    opacity: 0.55;
  }
}

.btn-icon {
  width: 15px;
  height: 15px;
}

.banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-radius: 12px;
  margin-bottom: 20px;
  font-size: 14px;
}

.banner-error {
  background: rgba(229, 72, 77, 0.12);
  color: #e5484d;
}

.banner-status {
  background: var(--color-secondary-bg);
  color: var(--color-text);
}

.banner-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  color: inherit;
  &:hover {
    background: rgba(229, 72, 77, 0.14);
  }
}

.drop-overlay {
  position: fixed;
  inset: 72px 24px 80px;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 20px;
  border: 2px dashed var(--color-primary);
  background: var(--color-navbar-bg);
  backdrop-filter: blur(12px);
  pointer-events: none;
}

.drop-overlay-inner {
  text-align: center;
  p {
    margin: 12px 0 0;
    font-size: 18px;
    font-weight: 700;
  }
}

.drop-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 6px 14px;
  border-radius: 999px;
  background: var(--color-primary);
  color: #fff;
  font-weight: 800;
  font-size: 13px;
  letter-spacing: 0.08em;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 64px 24px;
  border-radius: 20px;
  border: 2px dashed var(--color-secondary-bg);
  background: var(--color-secondary-bg-for-transparent);

  .empty-icon {
    width: 64px;
    height: 64px;
    color: var(--color-primary);
    margin-bottom: 16px;
  }
  h2 {
    margin: 0 0 8px;
    font-size: 20px;
    font-weight: 700;
  }
  p {
    margin: 0 0 24px;
    font-size: 14px;
    color: var(--color-secondary);
    max-width: 380px;
    line-height: 1.6;
  }
}

.featured-card {
  display: flex;
  align-items: center;
  gap: 22px;
  padding: 22px 26px;
  border-radius: 18px;
  background: var(--color-secondary-bg);
  text-decoration: none;
  color: var(--color-text);
  transition: transform 0.2s ease, box-shadow 0.2s ease;

  &:hover {
    text-decoration: none;
    transform: translateY(-2px);
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.08);
  }
}

.book-cover {
  position: relative;
  flex-shrink: 0;
  width: 56px;
  height: 74px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  font-weight: 800;
  font-size: 24px;
  box-shadow: 0 6px 14px rgba(0, 0, 0, 0.16);
  overflow: hidden;
  user-select: none;
}

.cover-lg {
  width: 72px;
  height: 96px;
  font-size: 30px;
  border-radius: 10px;
}

.cover-spine {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 7px;
  background: rgba(0, 0, 0, 0.18);
}

.cover-char {
  margin-left: 4px;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
}

.featured-body {
  flex: 1;
  min-width: 0;
}

.pill-tag {
  display: inline-block;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--color-primary-bg);
  color: var(--color-primary);
  font-size: 12px;
  font-weight: 700;
  margin-bottom: 8px;
}

.featured-title {
  margin: 0;
  font-size: 22px;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.featured-meta {
  margin: 6px 0 0;
  font-size: 14px;
  color: var(--color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.shelf-progress {
  margin-top: 10px;
  height: 5px;
  max-width: 320px;
  border-radius: 999px;
  background: var(--color-body-bg);
  overflow: hidden;
}

.shelf-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--color-primary);
  transition: width 0.25s ease;
}

.featured-cta {
  flex-shrink: 0;
}

.cta-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 18px;
  border-radius: 999px;
  background: var(--color-primary);
  color: #ffffff;
  font-size: 14px;
  font-weight: 700;
}

.cta-icon {
  width: 13px;
  height: 13px;
}

.shelf-section {
  margin-top: 32px;
}

.section-label {
  margin: 0 0 16px;
  font-size: 15px;
  font-weight: 700;
  color: var(--color-secondary);
}

.book-grid {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 16px;
}

.book-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
  border-radius: 14px;
  background: var(--color-secondary-bg);
  text-decoration: none;
  color: var(--color-text);
  transition: transform 0.18s ease, box-shadow 0.18s ease;

  &:hover {
    text-decoration: none;
    transform: translateY(-2px);
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.07);
  }
}

.book-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.book-name {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.book-progress {
  font-size: 12px;
  color: var(--color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

button:focus-visible,
a:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

@media (max-width: 640px) {
  .featured-card {
    flex-direction: column;
    align-items: flex-start;
  }
  .featured-cta {
    width: 100%;
  }
}
</style>
