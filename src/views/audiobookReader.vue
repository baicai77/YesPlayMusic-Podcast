<template>
  <section class="reader">
    <div class="reader-header-group">
      <header class="reader-topbar">
        <div class="topbar-left">
          <router-link to="/audiobook" class="back-btn" title="返回书架">
            <svg-icon icon-class="arrow-left" class="icon-sm" />
            <span>书架</span>
          </router-link>
          <div class="book-heading">
            <h1 :title="book ? book.name : '阅读 TXT'">
              {{ book ? book.name : '阅读 TXT' }}
            </h1>
            <div v-if="book" class="chapter-sub">
              <span class="chapter-name">{{ chapterTitle }}</span>
              <span v-if="book.chapterCount" class="chapter-progress-meta">
                · 第 {{ current + 1 }} / {{ book.chapterCount }} 章
              </span>
              <span v-if="progressPercent != null" class="progress-badge">
                {{ progressPercent }}%
              </span>
            </div>
          </div>
        </div>

        <div class="topbar-actions">
          <button
            v-if="page && book"
            type="button"
            class="primary-pill"
            :disabled="busy"
            @click="listen()"
          >
            <svg-icon icon-class="play" class="icon-xs" />
            <span>{{
              book.cursor && book.cursor.finished
                ? '从头重播'
                : book.cursor
                ? '继续收听'
                : '开始朗读'
            }}</span>
          </button>
          <button
            v-if="page && book"
            type="button"
            class="tool-btn"
            :disabled="busy"
            @click="listen(current)"
          >
            朗读本章
          </button>
          <button
            v-if="spoken"
            type="button"
            class="tool-btn"
            :class="{ active: autoFollow }"
            :aria-pressed="autoFollow"
            title="开启后阅读页面与滚动条会自动跟随当前朗读位置"
            @click="toggleAutoFollow"
          >
            {{ autoFollow ? '已开启跟随' : '跟随朗读' }}
          </button>
          <button
            v-if="spoken && !highlight"
            type="button"
            class="tool-btn accent-btn"
            :disabled="busy"
            @click="returnToSpeech"
          >
            回到朗读位置
          </button>
          <button
            type="button"
            class="tool-btn"
            :class="{ active: contents }"
            :aria-expanded="contents"
            aria-controls="book-contents"
            @click="contents = !contents"
          >
            <svg-icon icon-class="list" class="icon-xs" />
            <span>{{ contents ? '隐藏目录' : '目录' }}</span>
          </button>
          <button
            ref="voiceButton"
            type="button"
            class="tool-btn"
            aria-haspopup="dialog"
            @click="showVoices = true"
          >
            <span>音色</span>
            <span class="voice-chip">{{ voiceBadge }}</span>
          </button>
          <button
            type="button"
            class="tool-btn icon-only"
            :class="{ active: showSettings }"
            :aria-expanded="showSettings"
            aria-label="排版与文件设置"
            title="排版与文件设置"
            @click="showSettings = !showSettings"
          >
            <svg-icon icon-class="settings" class="icon-sm" />
          </button>
        </div>
      </header>

      <div
        v-if="progressPercent != null"
        class="header-progress-track"
        :title="`当前阅读进度 ${progressPercent}%`"
      >
        <div
          class="header-progress-fill"
          :style="{ width: progressPercent + '%' }"
        />
      </div>

      <section
        v-if="showSettings"
        class="settings-panel"
        aria-label="排版与文件设置"
      >
        <div class="settings-row">
          <div class="settings-group">
            <span class="group-label">字体</span>
            <div class="segmented">
              <button
                v-for="opt in fontOptions"
                :key="opt.id"
                type="button"
                :class="{ active: fontFamily === opt.id }"
                @click="setFontFamily(opt.id)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <div class="settings-group">
            <span class="group-label">字号</span>
            <div class="stepper">
              <button
                type="button"
                class="step-btn"
                :disabled="fontSize <= 14"
                @click="setFontSize(fontSize - 2)"
              >
                A-
              </button>
              <span class="step-val">{{ fontSize }}px</span>
              <button
                type="button"
                class="step-btn"
                :disabled="fontSize >= 28"
                @click="setFontSize(fontSize + 2)"
              >
                A+
              </button>
            </div>
          </div>

          <div class="settings-group">
            <span class="group-label">行距</span>
            <div class="segmented">
              <button
                v-for="opt in lineHeightOptions"
                :key="opt.value"
                type="button"
                :class="{ active: lineHeight === opt.value }"
                @click="setLineHeight(opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <div class="settings-group">
            <span class="group-label">纸张</span>
            <div class="theme-swatches">
              <button
                v-for="opt in paperOptions"
                :key="opt.id"
                type="button"
                class="swatch-btn"
                :class="{ active: paperTheme === opt.id }"
                @click="setPaperTheme(opt.id)"
              >
                <span class="swatch-dot" :style="{ background: opt.dot }" />
                <span>{{ opt.label }}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="settings-row settings-row-file">
          <div class="settings-group">
            <label class="encoding-field">
              <span class="group-label">文本编码</span>
              <select v-model="encoding" :disabled="busy">
                <option value="utf-8">UTF-8</option>
                <option value="gb18030">GBK / GB18030</option>
              </select>
            </label>
            <button
              type="button"
              class="mini-btn"
              :disabled="busy"
              @click="rebuild"
            >
              重建目录
            </button>
            <button
              type="button"
              class="mini-btn"
              :disabled="busy"
              @click="relocate"
            >
              重新定位
            </button>
            <button
              type="button"
              class="mini-btn danger-btn"
              :disabled="busy"
              @click="remove"
            >
              移出书架
            </button>
          </div>
        </div>
      </section>
    </div>

    <AudiobookVoices
      v-if="showVoices"
      :session="player.audiobook"
      @close="closeVoices"
    />

    <div v-if="error" class="toast toast-error" role="alert">{{ error }}</div>
    <div v-if="notice" class="toast toast-info" role="status">{{ notice }}</div>
    <div v-if="busy || indexing" class="toast toast-status" role="status">
      {{ busy ? '正在读取章节内容…' : '正在后台建立全书目录，可先开始阅读。' }}
    </div>

    <div class="reader-layout" :class="{ 'no-sidebar': !contents }">
      <aside
        v-show="contents"
        id="book-contents"
        class="chapter-sidebar"
        aria-label="章节目录"
      >
        <div class="sidebar-head">
          <strong>章节目录</strong>
          <span v-if="book && book.chapterCount" class="chapter-count">
            {{ current + 1 }} / {{ book.chapterCount }}
          </span>
        </div>
        <div ref="chapterList" class="chapter-list">
          <button
            v-for="(item, i) in chapters"
            :key="item.start"
            type="button"
            class="chapter-item"
            :disabled="busy"
            :aria-current="current === directoryStart + i ? 'true' : null"
            @click="navigate(directoryStart + i)"
          >
            {{ item.title }}
          </button>
        </div>
        <div
          v-if="
            directoryStart ||
            (book && directoryStart + chapters.length < book.chapterCount)
          "
          class="sidebar-pager"
        >
          <button
            type="button"
            class="mini-btn"
            :disabled="busy || !directoryStart"
            @click="loadDirectory(Math.max(0, directoryStart - 100))"
          >
            上一页
          </button>
          <button
            type="button"
            class="mini-btn"
            :disabled="
              busy ||
              !(book && directoryStart + chapters.length < book.chapterCount)
            "
            @click="loadDirectory(directoryStart + 100)"
          >
            下一页
          </button>
        </div>
      </aside>

      <article
        v-if="page"
        class="reading-canvas"
        :class="'paper-' + paperTheme"
      >
        <header class="chapter-header">
          <h2 ref="pageTitle" tabindex="-1">
            {{ chapterTitle }}
            <small v-if="pageNumber > 1"> · 第 {{ pageNumber }} 页</small>
          </h2>
          <div v-if="progressPercent != null" class="chapter-header-meta">
            <span>进度 {{ progressPercent }}%</span>
            <span v-if="spoken">· 正在朗读</span>
          </div>
        </header>

        <div v-if="highlight" class="prose" :style="proseStyle"
          >{{ highlight.before
          }}<mark ref="speaking" class="speaking" aria-label="正在朗读">{{
            highlight.text
          }}</mark
          >{{ highlight.after }}</div
        >
        <div v-else class="prose" :style="proseStyle">{{ page.text }}</div>

        <footer class="chapter-footer">
          <button
            v-if="current > 0"
            type="button"
            class="nav-btn"
            :disabled="busy"
            @click="navigate(current - 1)"
          >
            <svg-icon icon-class="arrow-left" class="icon-xs" />
            <span>上一章</span>
          </button>
          <button
            v-if="pageNumber > 1"
            type="button"
            class="nav-btn"
            :disabled="busy"
            @click="navigate(current)"
          >
            回到本章开头
          </button>
          <button
            v-if="page.next"
            type="button"
            class="nav-btn primary-nav"
            :disabled="busy"
            @click="navigate(current, page.next)"
          >
            继续本章下一页
          </button>
          <button
            v-if="book && current + 1 < book.chapterCount"
            type="button"
            class="nav-btn primary-nav"
            :disabled="busy"
            @click="navigate(current + 1)"
          >
            <span>下一章</span>
            <svg-icon icon-class="arrow-right" class="icon-xs" />
          </button>
        </footer>
      </article>
    </div>
  </section>
</template>

<script>
import AudiobookVoices from '../components/AudiobookVoices.vue';
const { ipcRenderer } = window.require('electron');

function readSavedNumber(key, fallback, min, max) {
  const value = Number(localStorage.getItem(key));
  if (Number.isFinite(value) && value >= min && value <= max) return value;
  return fallback;
}

function readSavedString(key, allowed, fallback) {
  const value = localStorage.getItem(key);
  return allowed.includes(value) ? value : fallback;
}

const FONT_STACKS = {
  sans: "'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', 'Source Han Sans SC', sans-serif",
  serif:
    "'Source Han Serif SC', 'Noto Serif SC', 'Songti SC', 'SimSun', Georgia, serif",
  kai: "'LXGW WenKai', 'Kaiti SC', 'STKaiti', 'KaiTi', 'FangSong', serif",
};

export default {
  components: { AudiobookVoices },
  data: () => ({
    showVoices: false,
    showSettings: false,
    autoFollow: localStorage.getItem('audiobook.autoFollow') !== 'false',
    fontFamily: readSavedString(
      'audiobook.fontFamily',
      ['sans', 'serif', 'kai'],
      'serif'
    ),
    paperTheme: readSavedString(
      'audiobook.paperTheme',
      ['auto', 'warm', 'green', 'dark'],
      'auto'
    ),
    fontSize: readSavedNumber('audiobook.fontSize', 19, 14, 28),
    lineHeight: readSavedNumber('audiobook.lineHeight', 1.9, 1.5, 2.2),
    fontOptions: [
      { id: 'sans', label: '黑体' },
      { id: 'serif', label: '宋体' },
      { id: 'kai', label: '楷体' },
    ],
    lineHeightOptions: [
      { label: '紧凑', value: 1.65 },
      { label: '舒适', value: 1.9 },
      { label: '宽松', value: 2.15 },
    ],
    paperOptions: [
      { id: 'auto', label: '默认', dot: '#e5e7eb' },
      { id: 'warm', label: '暖纸', dot: '#f5ecd7' },
      { id: 'green', label: '护眼', dot: '#dff0e2' },
      { id: 'dark', label: '夜间', dot: '#23262d' },
    ],
    book: null,
    page: null,
    chapterTitle: '正文',
    encoding: 'utf-8',
    contents: true,
    chapters: [],
    directoryStart: 0,
    current: 0,
    pageNumber: 1,
    pendingRestoreChapter: null,
    userNavigated: false,
    busy: false,
    indexing: false,
    error: '',
    notice: '',
    timer: null,
    generation: 0,
  }),
  computed: {
    player() {
      return this.$store.state.player;
    },
    proseStyle() {
      return {
        fontSize: `${this.fontSize}px`,
        lineHeight: String(this.lineHeight),
        fontFamily: FONT_STACKS[this.fontFamily] || FONT_STACKS.serif,
      };
    },
    voiceBadge() {
      const state = this.player.audiobookState;
      if (!state) return '神经';
      if (state.provider === 'edge') return '免费神经';
      if (state.provider === 'online') return 'Azure';
      return '本机';
    },
    spoken() {
      const state = this.player.audiobookState;
      return state?.active && state.book?.id === this.$route.params.id
        ? state.segment
        : null;
    },
    progressPercent() {
      if (!this.book) return null;
      if (this.spoken && this.book.size > 0) {
        return Math.min(
          100,
          Math.max(0.1, (this.spoken.start / this.book.size) * 100)
        ).toFixed(1);
      }
      if (this.page && this.book.size > 0) {
        return Math.min(
          100,
          Math.max(0.1, (this.page.offset / this.book.size) * 100)
        ).toFixed(1);
      }
      if (this.book.chapterCount > 0) {
        return Math.min(
          100,
          ((this.current + 1) / this.book.chapterCount) * 100
        ).toFixed(1);
      }
      return null;
    },
    highlight() {
      const segment = this.spoken;
      const page = this.page;
      if (
        !segment ||
        !page ||
        segment.start < page.offset ||
        segment.next > page.end
      )
        return null;
      const bytes = segment.start - page.offset;
      let index = 0;
      let consumed = 0;
      if (this.book.encoding === 'gb18030') {
        // GB18030 source bytes cannot be derived from JavaScript indices.
        if (bytes !== 0) return null;
      } else {
        for (const char of page.text) {
          if (consumed === bytes) break;
          const code = char.codePointAt(0);
          consumed += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
          index += char.length;
        }
        if (consumed !== bytes) return null;
      }
      const end = index + segment.text.length;
      if (page.text.slice(index, end) !== segment.text) return null;
      return {
        before: page.text.slice(0, index),
        text: segment.text,
        after: page.text.slice(end),
      };
    },
  },
  watch: {
    '$route.params.id': 'open',
    spoken: {
      immediate: false,
      handler(segment) {
        if (!segment) return;
        if (this.book) {
          this.book = {
            ...this.book,
            cursor: {
              start: segment.start,
              next: segment.next,
              chapter: segment.chapter,
              title: segment.title,
              finished: false,
            },
          };
          this.saveReadChapter(segment.chapter);
        }
        if (this.autoFollow) {
          this.followSpeech(segment);
        }
      },
    },
  },
  created() {
    this.open();
  },
  beforeDestroy() {
    this.generation++;
    clearTimeout(this.timer);
  },
  methods: {
    readChapterKey(id = this.$route.params.id) {
      return `audiobook.readChapter.${id}`;
    },
    saveReadChapter(chapter) {
      if (!this.$route.params.id || !Number.isSafeInteger(chapter)) return;
      localStorage.setItem(this.readChapterKey(), String(chapter));
    },
    getSavedReadChapter() {
      const value = Number(localStorage.getItem(this.readChapterKey()));
      return Number.isSafeInteger(value) && value >= 0 ? value : null;
    },
    toggleAutoFollow() {
      this.autoFollow = !this.autoFollow;
      localStorage.setItem('audiobook.autoFollow', String(this.autoFollow));
      if (this.autoFollow && this.spoken) {
        this.followSpeech(this.spoken);
      }
    },
    setFontFamily(id) {
      this.fontFamily = id;
      localStorage.setItem('audiobook.fontFamily', id);
    },
    setPaperTheme(id) {
      this.paperTheme = id;
      localStorage.setItem('audiobook.paperTheme', id);
    },
    setFontSize(value) {
      this.fontSize = Math.min(28, Math.max(14, value));
      localStorage.setItem('audiobook.fontSize', String(this.fontSize));
    },
    setLineHeight(value) {
      this.lineHeight = value;
      localStorage.setItem('audiobook.lineHeight', String(this.lineHeight));
    },
    closeVoices() {
      this.showVoices = false;
      this.$nextTick(() => this.$refs.voiceButton?.focus());
    },
    scrollSpeakingIntoView() {
      this.$nextTick(() => {
        const el = this.$refs.speaking;
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    },
    scrollActiveChapterIntoView() {
      this.$nextTick(() => {
        const list = this.$refs.chapterList;
        if (!list) return;
        const activeBtn = list.querySelector('[aria-current="true"]');
        if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
          activeBtn.scrollIntoView({ block: 'nearest' });
        }
      });
    },
    async followSpeech(segment) {
      if (!segment) return;
      if (this.highlight) {
        this.scrollSpeakingIntoView();
        return;
      }
      const mark = this.generation;
      try {
        const page = await this.call('speechPage', segment.ticket);
        if (mark !== this.generation) return;
        this.page = page;
        this.current = segment.chapter;
        this.chapterTitle = segment.title;
        this.pageNumber = 1;
        const dirStart = Math.floor(segment.chapter / 100) * 100;
        if (dirStart !== this.directoryStart || !this.chapters.length) {
          await this.loadDirectory(dirStart);
        } else {
          this.scrollActiveChapterIntoView();
        }
        this.scrollSpeakingIntoView();
      } catch {
        // Ignore stale ticket while rapidly advancing segments
      }
    },
    listen(chapter) {
      const position =
        chapter != null
          ? { chapter }
          : this.book.cursor?.finished
          ? { chapter: 0 }
          : null;
      this.player.audiobook.open(this.book, position);
    },
    returnToSpeech() {
      return this.perform(async active => {
        const segment = this.spoken;
        if (!segment) return;
        const page = await this.call('speechPage', segment.ticket);
        if (!active()) return;
        this.page = page;
        this.current = segment.chapter;
        this.chapterTitle = segment.title;
        this.pageNumber = 1;
        const dirStart = Math.floor(segment.chapter / 100) * 100;
        if (dirStart !== this.directoryStart) {
          await this.loadDirectory(dirStart);
        }
        this.scrollSpeakingIntoView();
      });
    },
    call(operation, ...args) {
      return ipcRenderer.invoke(
        'audiobook',
        operation,
        this.$route.params.id,
        ...args
      );
    },
    async perform(action) {
      const mark = this.generation;
      this.busy = true;
      this.error = '';
      try {
        await action(() => this.generation === mark);
      } catch (error) {
        if (this.generation === mark) this.error = error.message;
      } finally {
        if (this.generation === mark) this.busy = false;
      }
    },
    open() {
      if (!this.$route.params.id) return;
      this.generation++;
      clearTimeout(this.timer);
      this.page = this.book = null;
      this.chapters = [];
      this.current = this.directoryStart = 0;
      this.pendingRestoreChapter = null;
      this.userNavigated = false;
      this.notice = '';
      this.indexing = false;
      return this.perform(async active => {
        // Metadata remains available when the source moved, so relocation has a stable book ID.
        const info = await this.call('directory');
        if (!active()) return;
        this.book = info;
        this.encoding = info.encoding;
        await this.call('open');
        if (!active()) return;

        // 1. If currently speaking this book, jump straight to spoken page
        if (this.spoken) {
          try {
            const page = await this.call('speechPage', this.spoken.ticket);
            if (!active()) return;
            this.page = page;
            this.current = this.spoken.chapter;
            this.chapterTitle = this.spoken.title;
            this.pageNumber = 1;
            await this.loadDirectory(
              Math.floor(this.spoken.chapter / 100) * 100
            );
            this.scrollSpeakingIntoView();
            return;
          } catch {
            // Fall through to saved chapter restoration
          }
        }

        // 2. Determine saved progress chapter (playback cursor > last read chapter > 0)
        const savedCursorChapter =
          info.cursor && Number.isSafeInteger(info.cursor.chapter)
            ? info.cursor.chapter
            : null;
        const savedRead = this.getSavedReadChapter();
        const targetChapter =
          savedCursorChapter != null
            ? savedCursorChapter
            : savedRead != null
            ? savedRead
            : 0;

        if (
          targetChapter > 0 &&
          info.chapterCount != null &&
          targetChapter < info.chapterCount
        ) {
          await this.show(targetChapter, null, active);
          if (active())
            await this.loadDirectory(Math.floor(targetChapter / 100) * 100);
        } else {
          if (targetChapter > 0) {
            this.pendingRestoreChapter = targetChapter;
          }
          await this.show(0, null, active);
          if (active()) await this.loadDirectory(0);
        }
      });
    },
    async loadDirectory(start) {
      const mark = this.generation;
      clearTimeout(this.timer);
      try {
        const info = await this.call('directory', start);
        if (mark !== this.generation) return;
        this.book = info;
        this.chapters = info.chapters;
        this.directoryStart = start;
        this.indexing = info.indexing;
        if (
          start <= this.current &&
          this.current < start + info.chapters.length
        )
          this.chapterTitle = info.chapters[this.current - start].title;
        if (info.indexError) this.error = info.indexError;

        // If indexing just finished and we had a saved chapter waiting to be restored, jump to it!
        if (
          !info.indexing &&
          this.pendingRestoreChapter != null &&
          !this.userNavigated &&
          info.chapterCount > 0
        ) {
          const target = Math.min(
            this.pendingRestoreChapter,
            info.chapterCount - 1
          );
          this.pendingRestoreChapter = null;
          if (target !== this.current) {
            await this.perform(async active => {
              await this.show(target, null, active);
              if (!active()) return;
              await this.loadDirectory(Math.floor(target / 100) * 100);
            });
            return;
          }
        }

        this.scrollActiveChapterIntoView();
        if (info.indexing)
          this.timer = setTimeout(() => this.loadDirectory(start), 350);
      } catch (error) {
        if (mark === this.generation) this.error = error.message;
      }
    },
    async show(index, token, active) {
      const page = await this.call('window', index, token);
      if (!active()) return;
      this.page = page;
      this.current = index;
      this.pageNumber = token ? this.pageNumber + 1 : 1;
      this.saveReadChapter(index);
    },
    navigate(index, token) {
      this.userNavigated = true;
      this.pendingRestoreChapter = null;
      return this.perform(async active => {
        await this.show(index, token, active);
        if (!active()) return;
        await this.loadDirectory(Math.floor(index / 100) * 100);
        this.$nextTick(() => this.$refs.pageTitle?.focus());
      });
    },
    async rebuild() {
      await this.perform(async active => {
        await this.call('rebuild', this.encoding);
        if (!active()) return;
        this.saveReadChapter(0);
        await this.open();
        this.notice = '已按所选编码重新定位到书首。';
      });
    },
    async relocate() {
      await this.perform(async active => {
        const result = await this.call('relocate');
        if (result && active()) await this.open();
      });
    },
    remove() {
      if (!window.confirm('移出这本书？原 TXT 文件不会被删除。')) return;
      return this.perform(async active => {
        if (this.spoken) this.player.audiobook.leave();
        localStorage.removeItem(this.readChapterKey());
        await this.call('remove');
        if (active()) this.$router.push('/audiobook');
      });
    },
  },
};
</script>

<style lang="scss" scoped>
.reader {
  max-width: 1180px;
  margin: 0 auto;
  padding: 12px 0 96px;
  color: var(--color-text);
}

.reader-header-group {
  margin-bottom: 20px;
  border-radius: 14px;
  background: var(--color-body-bg);
  border: 1px solid var(--color-secondary-bg);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.05);
  overflow: hidden;
}

.reader-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 12px 16px;
}

.header-progress-track {
  height: 3px;
  width: 100%;
  background: var(--color-secondary-bg);
}

.header-progress-fill {
  height: 100%;
  background: var(--color-primary);
  transition: width 0.25s ease;
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  flex: 1 1 240px;
}

.back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 12px;
  border-radius: 10px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  flex-shrink: 0;
  &:hover {
    text-decoration: none;
    opacity: 0.88;
  }
}

.book-heading {
  min-width: 0;
  h1 {
    margin: 0;
    font-size: 17px;
    font-weight: 800;
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.chapter-sub {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 3px;
  font-size: 12px;
  color: var(--color-secondary);
  min-width: 0;
}

.chapter-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}

.chapter-progress-meta {
  flex-shrink: 0;
}

.progress-badge {
  flex-shrink: 0;
  margin-left: 4px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--color-primary-bg);
  color: var(--color-primary);
  font-size: 11px;
  font-weight: 700;
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.primary-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 16px;
  border-radius: 10px;
  background: var(--color-primary);
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
  transition: opacity 0.15s ease;

  &:hover:not(:disabled) {
    opacity: 0.92;
  }
  &:disabled {
    opacity: 0.55;
  }
}

.tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 12px;
  border-radius: 10px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease;

  &:hover:not(:disabled) {
    opacity: 0.88;
  }
  &.active,
  &.accent-btn {
    background: var(--color-primary-bg);
    color: var(--color-primary);
  }
  &.icon-only {
    width: 36px;
    padding: 0;
  }
}

.voice-chip {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--color-primary-bg);
  color: var(--color-primary);
  font-weight: 700;
}

.icon-sm {
  width: 15px;
  height: 15px;
}

.icon-xs {
  width: 12px;
  height: 12px;
}

.settings-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  border-top: 1px solid var(--color-secondary-bg);
  background: var(--color-secondary-bg);
}

.settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 14px;
}

.settings-row-file {
  padding-top: 10px;
  border-top: 1px solid var(--color-secondary-bg-for-transparent);
}

.settings-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.group-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--color-secondary);
}

.stepper,
.segmented,
.theme-swatches {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: 10px;
  background: var(--color-body-bg);
}

.step-btn,
.segmented button,
.swatch-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 700;
  color: var(--color-text);

  &.active {
    background: var(--color-primary);
    color: #ffffff;
  }
  &:disabled {
    opacity: 0.4;
  }
}

.swatch-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1px solid rgba(0, 0, 0, 0.16);
}

.step-val {
  min-width: 42px;
  text-align: center;
  font-size: 12px;
  font-weight: 700;
}

.encoding-field {
  display: inline-flex;
  align-items: center;
  gap: 8px;

  select {
    height: 32px;
    padding: 0 10px;
    border-radius: 8px;
    border: none;
    background: var(--color-body-bg);
    color: var(--color-text);
    font-size: 12px;
    font-weight: 600;
  }
}

.mini-btn {
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  background: var(--color-body-bg);
  color: var(--color-text);
  font-size: 12px;
  font-weight: 600;
  &:hover:not(:disabled) {
    opacity: 0.85;
  }
  &:disabled {
    opacity: 0.45;
  }
}

.danger-btn {
  color: #e5484d;
}

.toast {
  padding: 10px 14px;
  border-radius: 10px;
  margin-bottom: 14px;
  font-size: 13px;
}

.toast-error {
  background: rgba(229, 72, 77, 0.12);
  color: #e5484d;
}

.toast-info {
  background: var(--color-primary-bg-for-transparent);
  color: var(--color-primary);
}

.toast-status {
  background: var(--color-secondary-bg);
  color: var(--color-secondary);
}

.reader-layout {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 24px;
  align-items: start;

  &.no-sidebar {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 860px) {
  .reader-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}

.chapter-sidebar {
  position: sticky;
  top: 78px;
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 180px);
  border-radius: 16px;
  background: var(--color-secondary-bg);
  padding: 14px;
  box-sizing: border-box;
}

.sidebar-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 6px 10px;
  border-bottom: 1px solid var(--color-secondary-bg-for-transparent);
  margin-bottom: 8px;
  strong {
    font-size: 14px;
  }
}

.chapter-count {
  font-size: 12px;
  color: var(--color-secondary);
}

.chapter-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px 4px 6px 0;
}

.chapter-item {
  flex-shrink: 0;
  text-align: left;
  padding: 9px 10px;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.45;
  color: var(--color-text);
  overflow-wrap: anywhere;
  transition: background 0.12s ease;

  &:hover:not(:disabled) {
    background: var(--color-secondary-bg-for-transparent);
  }
  &[aria-current='true'] {
    background: var(--color-primary-bg);
    color: var(--color-primary);
    font-weight: 700;
    box-shadow: inset 3px 0 0 var(--color-primary);
  }
}

.sidebar-pager {
  flex-shrink: 0;
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding-top: 10px;
  margin-top: 8px;
  border-top: 1px solid var(--color-secondary-bg-for-transparent);
  button {
    flex: 1;
  }
}

.reading-canvas {
  min-width: 0;
  max-width: 780px;
  width: 100%;
  margin: 0 auto;
  padding: 38px 46px 44px;
  border-radius: 18px;
  background: var(--color-secondary-bg-for-transparent);
  box-sizing: border-box;
  transition: background 0.2s ease, color 0.2s ease;

  &.paper-warm {
    background: #f7f1e3;
    color: #362e23;
    .chapter-header {
      border-bottom-color: rgba(54, 46, 35, 0.12);
    }
    .chapter-header-meta {
      color: #7c6f5b;
    }
    .prose {
      color: #362e23;
    }
    .speaking {
      background: rgba(217, 119, 6, 0.18);
      color: #261e14;
    }
    .chapter-footer {
      border-top-color: rgba(54, 46, 35, 0.12);
    }
  }

  &.paper-green {
    background: #e8f3ea;
    color: #243629;
    .chapter-header {
      border-bottom-color: rgba(36, 54, 41, 0.12);
    }
    .chapter-header-meta {
      color: #5b7562;
    }
    .prose {
      color: #243629;
    }
    .speaking {
      background: rgba(16, 150, 96, 0.18);
      color: #15281c;
    }
    .chapter-footer {
      border-top-color: rgba(36, 54, 41, 0.12);
    }
  }

  &.paper-dark {
    background: #1c1e24;
    color: #d7dae0;
    .chapter-header {
      border-bottom-color: rgba(255, 255, 255, 0.08);
    }
    .chapter-header-meta {
      color: #8f96a3;
    }
    .prose {
      color: #d7dae0;
    }
    .speaking {
      background: rgba(91, 134, 255, 0.24);
      color: #ffffff;
    }
    .chapter-footer {
      border-top-color: rgba(255, 255, 255, 0.08);
    }
  }
}

@media (max-width: 640px) {
  .reading-canvas {
    padding: 24px 20px 30px;
  }
}

.chapter-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 18px;
  margin-bottom: 26px;
  border-bottom: 1px solid var(--color-secondary-bg);

  h2 {
    margin: 0;
    font-size: 24px;
    font-weight: 800;
    line-height: 1.35;
    overflow-wrap: anywhere;
    small {
      font-size: 14px;
      font-weight: 600;
      color: var(--color-secondary);
    }
  }
}

.chapter-header-meta {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-secondary);
  flex-shrink: 0;
}

.prose {
  user-select: text;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--color-text);
  letter-spacing: 0.02em;
  text-align: justify;
}

.speaking {
  background: rgba(51, 94, 234, 0.14);
  color: inherit;
  padding: 2px 3px;
  border-radius: 5px;
  transition: background 0.2s ease;
}

.chapter-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 42px;
  padding-top: 24px;
  border-top: 1px solid var(--color-secondary-bg);
}

.nav-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 40px;
  padding: 0 18px;
  border-radius: 10px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
  font-size: 14px;
  font-weight: 600;

  &:hover:not(:disabled) {
    opacity: 0.88;
  }
  &.primary-nav {
    background: var(--color-primary-bg);
    color: var(--color-primary);
    font-weight: 700;
  }
}

button:focus-visible,
select:focus-visible,
a:focus-visible,
h2:focus {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
</style>
