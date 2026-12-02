<template>
  <section class="reader">
    <router-link to="/audiobook">返回书架</router-link>
    <h1>{{ book ? book.name : '阅读 TXT' }}</h1>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="controls">
      <button
        v-if="page && book"
        type="button"
        :disabled="busy"
        @click="listen()"
        >{{
          book.cursor && book.cursor.finished
            ? '从头重播'
            : book.cursor
            ? '继续收听'
            : '开始朗读'
        }}</button
      >
      <button
        v-if="page && book"
        type="button"
        :disabled="busy"
        @click="listen(current)"
        >朗读本章</button
      >
      <button
        v-if="spoken"
        type="button"
        :disabled="busy"
        @click="returnToSpeech"
        >回到正在朗读</button
      >
      <button
        type="button"
        :aria-expanded="contents"
        aria-controls="book-contents"
        @click="contents = !contents"
      >
        {{ contents ? '收起目录' : '展开目录' }}
      </button>
      <button
        ref="voiceButton"
        type="button"
        aria-haspopup="dialog"
        @click="showVoices = true"
        >选择音色</button
      >
    </div>
    <details class="book-settings">
      <summary>文本与文件</summary>
      <div class="controls">
        <label
          >文本编码
          <select v-model="encoding" :disabled="busy">
            <option value="utf-8">UTF-8</option>
            <option value="gb18030">GBK / GB18030</option>
          </select>
        </label>
        <button type="button" :disabled="busy" @click="rebuild"
          >重建目录</button
        >
        <button type="button" :disabled="busy" @click="relocate"
          >重新定位</button
        >
        <button type="button" :disabled="busy" @click="remove">移出书架</button>
      </div>
    </details>
    <AudiobookVoices
      v-if="showVoices"
      :session="player.audiobook"
      @close="closeVoices"
    />
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="busy || indexing" role="status">{{
      busy ? '正在读取…' : '正在建立目录，可以先阅读正文。'
    }}</p>
    <div class="layout">
      <aside v-show="contents" id="book-contents" aria-label="章节目录">
        <button
          v-for="(item, i) in chapters"
          :key="item.start"
          type="button"
          :disabled="busy"
          :aria-current="current === directoryStart + i ? 'true' : null"
          @click="navigate(directoryStart + i)"
          >{{ item.title }}</button
        >
        <button
          v-if="directoryStart"
          type="button"
          :disabled="busy"
          @click="loadDirectory(directoryStart - 100)"
          >目录上一页</button
        >
        <button
          v-if="book && directoryStart + chapters.length < book.chapterCount"
          type="button"
          :disabled="busy"
          @click="loadDirectory(directoryStart + 100)"
          >目录下一页</button
        >
      </aside>
      <article v-if="page">
        <h2 ref="pageTitle" tabindex="-1"
          >{{ chapterTitle
          }}<small v-if="pageNumber > 1"> · 第 {{ pageNumber }} 页</small></h2
        >
        <div v-if="highlight" class="prose"
          >{{ highlight.before
          }}<mark ref="speaking" class="speaking" aria-label="正在朗读">{{
            highlight.text
          }}</mark
          >{{ highlight.after }}</div
        >
        <div v-else class="prose">{{ page.text }}</div>
        <footer class="controls">
          <button
            v-if="current > 0"
            type="button"
            :disabled="busy"
            @click="navigate(current - 1)"
            >上一章</button
          >
          <button
            v-if="pageNumber > 1"
            type="button"
            :disabled="busy"
            @click="navigate(current)"
            >本章开头</button
          >
          <button
            v-if="page.next"
            type="button"
            :disabled="busy"
            @click="navigate(current, page.next)"
            >继续本章</button
          >
          <button
            v-if="book && current + 1 < book.chapterCount"
            type="button"
            :disabled="busy"
            @click="navigate(current + 1)"
            >下一章</button
          >
        </footer>
      </article>
    </div>
  </section>
</template>

<script>
import AudiobookVoices from '../components/AudiobookVoices.vue';
const { ipcRenderer } = window.require('electron');

export default {
  components: { AudiobookVoices },
  data: () => ({
    showVoices: false,
    book: null,
    page: null,
    chapterTitle: '正文',
    encoding: 'utf-8',
    contents: true,
    chapters: [],
    directoryStart: 0,
    current: 0,
    pageNumber: 1,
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
    spoken() {
      const state = this.player.audiobookState;
      return state?.active && state.book?.id === this.$route.params.id
        ? state.segment
        : null;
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
  watch: { '$route.params.id': 'open' },
  created() {
    this.open();
  },
  beforeDestroy() {
    this.generation++;
    clearTimeout(this.timer);
  },
  methods: {
    closeVoices() {
      this.showVoices = false;
      this.$nextTick(() => this.$refs.voiceButton?.focus());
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
        this.$nextTick(() =>
          this.$refs.speaking?.scrollIntoView({ block: 'center' })
        );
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
        await this.show(0, null, active);
        if (active()) await this.loadDirectory(0);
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
    },
    navigate(index, token) {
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
        await this.call('remove');
        if (active()) this.$router.push('/audiobook');
      });
    },
  },
};
</script>

<style scoped>
.book-settings {
  margin-top: 16px;
  padding: 10px 0;
  border-bottom: 1px solid var(--color-secondary-bg);
}
.book-settings summary {
  cursor: pointer;
  width: fit-content;
  padding: 6px 0;
}
.book-settings .controls {
  margin-top: 8px;
}
.reader > .controls > button:first-child {
  background: var(--color-primary-bg);
  font-weight: 700;
}
summary:focus-visible {
  outline: 2px solid var(--color-primary);
}
.reader {
  max-width: 1100px;
  margin-inline: auto;
}
h1,
h2,
.prose {
  overflow-wrap: anywhere;
}
.controls,
.layout {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.layout {
  margin-top: 20px;
  align-items: flex-start;
}
aside {
  display: grid;
  width: min(100%, 13rem);
  max-height: 55vh;
  overflow: auto;
  gap: 4px;
  padding: 4px;
}
article {
  flex: 1 1 25rem;
  min-width: 0;
  max-width: 38rem;
  margin-inline: auto;
}
.prose {
  user-select: text;
  white-space: pre-wrap;
  font-size: 18px;
  line-height: 1.7;
  color: var(--color-text);
}
.speaking {
  background: var(--color-primary-bg);
  color: var(--color-text);
  border-left: 3px solid var(--color-primary);
}
footer {
  margin-block: 24px;
}
button,
select {
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
}
button[aria-current='true'] {
  border-left: 4px solid var(--color-primary);
  font-weight: 700;
}
button:focus-visible,
select:focus-visible,
a:focus-visible,
h2:focus {
  outline: 2px solid var(--color-primary);
}
</style>
