const fs = require('fs').promises;
const path = require('path');
const { createHash, randomBytes } = require('crypto');
const {
  ENCODINGS,
  detect,
  buildIndex,
  readWindow,
  speechChunk,
} = require('./text');

const makeId = () => randomBytes(16).toString('hex');

async function source(file, action) {
  let handle;
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new Error('请选择普通 TXT 文件');
    handle = await fs.open(file, 'r');
    const info = await handle.stat();
    if (!info.isFile()) throw new Error('请选择普通 TXT 文件');
    const hash = createHash('sha256');
    const length = Math.min(info.size, 4096);
    const buf = Buffer.alloc(length);
    for (const offset of [0, info.size - length]) {
      const { bytesRead } = await handle.read(buf, 0, length, offset);
      if (bytesRead !== length) throw new Error('文件读取期间发生变化');
      hash.update(buf);
    }
    const bom =
      length >= 3 &&
      buf.length >= 3 &&
      (await handle.read(buf, 0, 3, 0)).bytesRead === 3 &&
      buf.subarray(0, 3).equals(Buffer.from([239, 187, 191]));
    const identity = {
      size: info.size,
      mtime: info.mtimeMs,
      digest: hash.digest('hex'),
    };
    const result = await action(handle, identity, bom);
    const after = await handle.stat();
    if (after.mtimeMs !== info.mtimeMs || after.size !== info.size)
      throw new Error('文件读取期间发生变化');
    return result;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EACCES')
      throw new Error('无法打开原书，请重新定位 TXT');
    if (error instanceof TypeError)
      throw new Error('正文与所选编码不符，请尝试切换编码');
    throw error;
  } finally {
    if (handle) await handle.close();
  }
}

function same(a, b) {
  return a.size === b.size && a.digest === b.digest;
}

function createLibrary(directory) {
  const metadata = path.join(directory, 'library.json');
  const books = new Map();
  let queue = Promise.resolve();
  let ready;
  const load = () =>
    fs
      .readFile(metadata, 'utf8')
      .then(text => {
        const saved = JSON.parse(text);
        if (saved.version !== 1 || !Array.isArray(saved.books))
          throw new Error('不支持的书架版本');
        for (const book of saved.books) books.set(book.id, book);
      })
      .catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
  const serial =
    fn =>
    (...args) => {
      const next = queue
        .then(() => {
          if (!ready) ready = load();
          return ready;
        })
        .then(() => fn(...args));
      queue = next.catch(() => {});
      return next;
    };
  async function save(id, replacement) {
    const updated = new Map(books);
    if (replacement) updated.set(id, replacement);
    else updated.delete(id);
    await fs.mkdir(directory, { recursive: true });
    const temp = metadata + '.tmp';
    await fs.writeFile(
      temp,
      JSON.stringify({ version: 1, books: Array.from(updated.values()) })
    );
    await fs.rename(temp, metadata);
    if (replacement) books.set(id, replacement);
    else books.delete(id);
  }
  function get(id) {
    if (!books.has(id)) throw new Error('书籍已不在书架中');
    return books.get(id);
  }
  function describe(book) {
    const index = indexes.get(book.id);
    return {
      id: book.id,
      name: book.name,
      encoding: book.encoding,
      opened: book.opened,
      size: book.identity ? book.identity.size : null,
      chapterCount: index ? index.chapters.length : null,
      indexing: !!(index && index.pending),
      indexError: index && index.error,
      cursor: book.cursor || null,
    };
  }
  const indexes = new Map();
  const pages = new Map();
  const tickets = new Map();
  const neighbors = new Map();
  const peeked = new Map();
  let lastSpeechBook;
  function sectionAt(chapters, at) {
    let low = 0;
    let high = chapters.length;
    while (low + 1 < high) {
      const mid = (low + high) >> 1;
      if (chapters[mid].start <= at) low = mid;
      else high = mid;
    }
    return low;
  }
  async function getSpeech(id, position) {
    const book = get(id);
    indexBook(book);
    const index = indexes.get(id);
    if (index.error) throw new Error(index.error);
    if (lastSpeechBook !== id) {
      neighbors.clear();
      lastSpeechBook = id;
    }
    const chapters = index.chapters;
    if (!position && book.cursor && book.cursor.finished) return null;
    const at = position && position.at;
    const chapter = position && position.chapter;
    const step = (position && position.step) || 0;
    if (![-1, 0, 1].includes(step)) throw new Error('朗读方向无效');
    let start = book.start;
    if (step && at == null) throw new Error('朗读位置无效');
    if (at != null) {
      const previous = tickets.get(id);
      if (
        !Number.isSafeInteger(at) ||
        !(
          neighbors.has(at) ||
          (previous && previous.start === at) ||
          (book.cursor && book.cursor.start === at)
        )
      )
        throw new Error('朗读位置已失效，请重新打开');
      start = at;
    } else if (chapter != null) {
      if (
        !Number.isSafeInteger(chapter) ||
        chapter < 0 ||
        (chapter && !chapters[chapter])
      )
        throw new Error('章节范围无效');
      if (chapters[chapter]) start = chapters[chapter].start;
    } else if (book.cursor) start = book.cursor.start;
    return source(book.file, async (handle, identity) => {
      verify(book, identity);
      function sectionEnd(offset) {
        const next = chapters[sectionAt(chapters, offset) + 1];
        return next ? next.start : identity.size;
      }
      const chunk = offset =>
        speechChunk(handle, offset, sectionEnd(offset), book.encoding);
      let prior = null;
      if (step === 1 && start < identity.size) {
        prior = start;
        const ticket = tickets.get(id);
        start =
          ticket && ticket.start === start
            ? ticket.next
            : (await chunk(start)).next;
      } else if (step === -1 && start > book.start) {
        let earlier = neighbors.get(start);
        if (earlier == null) {
          const entry = chapters[sectionAt(chapters, start - 1)];
          let scan = entry ? entry.start : book.start;
          while (scan < start) {
            const part = await chunk(scan);
            if (part.text.trim()) earlier = scan;
            scan = part.next;
          }
        }
        if (earlier == null) return null;
        start = earlier;
      }
      while (start < identity.size) {
        const part = await chunk(start);
        if (part.text.trim()) {
          const ordinal = sectionAt(chapters, start);
          const section = chapters[ordinal];
          const title = section ? section.title : '正文';
          const result = {
            ticket: makeId(),
            text: part.text,
            start,
            next: part.next,
            chapter: ordinal,
            title,
            previous: start > book.start,
          };
          if (prior != null) neighbors.set(start, prior);
          else if (!neighbors.has(start)) neighbors.set(start, null);
          if (neighbors.size > 512)
            neighbors.delete(neighbors.keys().next().value);
          tickets.set(id, result);
          return result;
        }
        start = part.next;
      }
      return null;
    });
  }
  function indexBook(book) {
    if (indexes.has(book.id)) return;
    const index = { pending: true, chapters: [] };
    indexes.set(book.id, index);
    source(book.file, (handle, identity) => {
      verify(book, identity);
      return buildIndex(handle, book.start, identity.size, book.encoding);
    })
      .then(
        chapters => {
          index.chapters = chapters;
        },
        error => {
          index.error = error.message;
        }
      )
      .finally(() => {
        index.pending = false;
      });
  }
  function verify(book, identity) {
    if (
      !same(book.identity, identity) ||
      book.identity.mtime !== identity.mtime
    )
      throw new Error('原书内容已变化，请重新索引');
  }
  async function prepare(file, encoding, former, unchangedOnly) {
    if (
      typeof file !== 'string' ||
      !path.isAbsolute(file) ||
      path.extname(file).toLowerCase() !== '.txt'
    )
      throw new Error('请选择普通 TXT 文件');
    const canonical = await fs.realpath(file);
    if (path.extname(canonical).toLowerCase() !== '.txt')
      throw new Error('请选择普通 TXT 文件');
    const key =
      process.platform === 'win32' ? canonical.toLowerCase() : canonical;
    const existing = Array.from(books.values()).find(b => b.key === key);
    if (former && existing && existing.id !== former.id)
      throw new Error('该文件已在书架中');
    if (!former && existing) return existing;
    const book = await source(canonical, async (handle, identity, bom) => {
      if (unchangedOnly && !same(former.identity, identity))
        throw new Error('所选文件和原书不一致，请选择原书或重新导入');
      const selected = encoding || (await detect(handle, identity.size));
      const start = bom && selected === 'utf-8' ? 3 : 0;
      if (start === identity.size) throw new Error('TXT 没有可阅读的正文');
      await readWindow(handle, start, identity.size, selected);
      return {
        id: former ? former.id : makeId(),
        file: canonical,
        key,
        name: path.basename(canonical, path.extname(canonical)),
        opened: Date.now(),
        identity,
        encoding: selected,
        start,
        cursor: unchangedOnly ? former.cursor : null,
      };
    });
    await save(book.id, book);
    indexes.delete(book.id);
    pages.delete(book.id);
    tickets.delete(book.id);
    neighbors.clear();
    indexBook(book);
    return book;
  }
  return {
    flush: () => queue,
    speechText(id, ticket) {
      const segment = tickets.get(id);
      if (!segment || segment.ticket !== ticket)
        throw new Error('朗读片段已失效');
      return segment.text;
    },
    peekText(id, start) {
      const text = peeked.get(`${id}:${start}`);
      if (typeof text !== 'string' || !text.trim())
        throw new Error('预加载片段已失效');
      return text;
    },
    peekSpeech: serial(async (id, offset, count = 3) => {
      const book = get(id);
      indexBook(book);
      const { chapters } = indexes.get(id);
      const limit = Math.min(Math.max(1, Number(count) || 3), 5);
      if (
        !Number.isSafeInteger(offset) ||
        offset < book.start ||
        offset >= book.identity.size
      )
        return [];
      return source(book.file, async (handle, identity) => {
        verify(book, identity);
        function sectionEnd(pos) {
          const next = chapters[sectionAt(chapters, pos) + 1];
          return next ? next.start : identity.size;
        }
        const results = [];
        let cursor = offset;
        while (cursor < identity.size && results.length < limit) {
          const part = await speechChunk(
            handle,
            cursor,
            sectionEnd(cursor),
            book.encoding
          );
          if (part.text.trim()) {
            const key = `${id}:${cursor}`;
            peeked.set(key, part.text);
            if (peeked.size > 32) peeked.delete(peeked.keys().next().value);
            results.push({ start: cursor, next: part.next });
          }
          if (part.next <= cursor) break;
          cursor = part.next;
        }
        return results;
      });
    }),
    speech: serial(getSpeech),
    speechPage: serial(async (id, ticket) => {
      const book = get(id);
      const segment = tickets.get(id);
      if (!segment || segment.ticket !== ticket)
        throw new Error('朗读已前进，请再定位一次');
      const sections = indexes.get(id).chapters;
      const following = sections[segment.chapter + 1];
      const end = following ? following.start : book.identity.size;
      const tail = await source(book.file, (handle, identity) => {
        verify(book, identity);
        return readWindow(handle, segment.next, end, book.encoding, 30000);
      });
      const next = tail.next < end ? makeId() : null;
      pages.set(id, {
        token: next,
        offset: tail.next,
        chapter: segment.chapter,
        end,
      });
      return {
        text: segment.text + tail.text,
        offset: segment.start,
        end: tail.next,
        next,
      };
    }),
    markSpeech: serial(async (id, ticket, finished) => {
      const book = get(id);
      const segment = tickets.get(id);
      if (
        !segment ||
        segment.ticket !== ticket ||
        typeof finished !== 'boolean'
      )
        throw new Error('朗读断点已失效');
      await save(id, {
        ...book,
        cursor: {
          start: segment.start,
          next: segment.next,
          chapter: segment.chapter,
          title: segment.title,
          finished,
        },
        opened: Date.now(),
      });
    }),
    list: serial(() =>
      Array.from(books.values())
        .sort((a, b) => b.opened - a.opened)
        .map(describe)
    ),
    add: serial(async (file, encoding) =>
      describe(await prepare(file, encoding))
    ),
    open: serial(async id => {
      const book = get(id);
      await source(book.file, (_, identity) => verify(book, identity));
      const updated = { ...book, opened: Date.now() };
      await save(id, updated);
      indexBook(updated);
      return describe(updated);
    }),
    directory: serial((id, start = 0) => {
      const book = get(id);
      if (!Number.isSafeInteger(start) || start < 0)
        throw new Error('目录范围无效');
      indexBook(book);
      const { chapters } = indexes.get(id);
      return {
        ...describe(book),
        chapters: chapters.slice(start, start + 100),
      };
    }),
    window: serial(async (id, chapter = 0, token) => {
      const book = get(id);
      indexBook(book);
      const index = indexes.get(id);
      if (
        !Number.isSafeInteger(chapter) ||
        chapter < 0 ||
        (chapter > 0 && !index.chapters[chapter])
      )
        throw new Error('章节范围无效');
      const section = index.chapters[chapter];
      const following = index.chapters[chapter + 1];
      const start = section ? section.start : book.start;
      const prior = pages.get(id);
      if (
        token != null &&
        (!prior || prior.token !== token || prior.chapter !== chapter)
      )
        throw new Error('阅读位置已失效，请重新打开本章');
      const chapterEnd = following ? following.start : book.identity.size;
      const end = token == null ? chapterEnd : prior.end;
      const offset = token == null ? start : prior.offset;
      const page = await source(book.file, (handle, identity) => {
        verify(book, identity);
        return readWindow(handle, offset, end, book.encoding);
      });
      const next = page.next < end ? makeId() : null;
      pages.set(id, { token: next, offset: page.next, chapter, end });
      return { text: page.text, next, offset, end: page.next };
    }),
    rebuild: serial(async (id, encoding) => {
      if (!ENCODINGS.includes(encoding)) throw new Error('不支持的文本编码');
      const book = get(id);
      return describe(await prepare(book.file, encoding, book, false));
    }),
    relocate: serial(async (id, file) => {
      const book = get(id);
      return describe(await prepare(file, book.encoding, book, true));
    }),
    remove: serial(async id => {
      get(id);
      await save(id, null);
      indexes.delete(id);
      pages.delete(id);
      tickets.delete(id);
      neighbors.clear();
    }),
  };
}

module.exports = { createLibrary };
