<template>
  <section class="book-shelf" @dragover.prevent @drop.prevent="drop">
    <header>
      <h1>听书</h1>
      <button type="button" :disabled="busy" @click="choose()">导入 TXT</button>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="busy" role="status">正在打开 TXT…</p>
    <ol v-if="books.length">
      <li v-for="(book, index) in books" :key="book.id">
        <router-link :to="{ name: 'audiobookReader', params: { id: book.id } }">
          <small v-if="index === 0">{{
            book.cursor
              ? book.cursor.finished
                ? '已听完'
                : `继续收听：${book.cursor.title}`
              : '继续阅读'
          }}</small>
          {{ book.name }}
        </router-link>
      </li>
    </ol>
  </section>
</template>

<script>
const { ipcRenderer } = window.require('electron');

export default {
  data: () => ({ books: [], busy: false, error: '' }),
  async created() {
    try {
      this.books = await ipcRenderer.invoke('audiobook', 'list');
    } catch (error) {
      this.error = error.message;
    }
  },
  methods: {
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

<style scoped>
.book-shelf {
  max-width: 800px;
  margin: 0 auto;
  min-height: 50vh;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
button,
a {
  color: var(--color-text);
  padding: 10px 16px;
  min-height: 44px;
  border-radius: 8px;
}
button,
li:first-child a {
  background: var(--color-secondary-bg);
}
button:focus-visible,
a:focus-visible {
  outline: 2px solid var(--color-primary);
}
ol {
  list-style: none;
  padding: 0;
}
li {
  border-bottom: 1px solid var(--color-secondary-bg);
}
li a {
  display: flex;
  flex-direction: column;
  justify-content: center;
  text-decoration: none;
  overflow-wrap: anywhere;
}
small {
  font-weight: 600;
}
</style>
