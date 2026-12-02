const assert = require('assert').strict;
const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { createHash } = require('crypto');
const { rows, readWindow, WINDOW } = require('../src/audiobook/text');
const { createLibrary } = require('../src/audiobook/library');

async function fixture(filename) {
  const handle = await fs.open(filename, 'wx');
  try {
    const block = Buffer.from(
      '河边的邮差把一叠信放在柜台上。😀\r\n'.repeat(1000)
    );
    for (let chapter = 1; chapter <= 617; chapter++) {
      await handle.writeFile(`第${chapter}章 清晨\r\n`);
      await handle.writeFile(block);
    }
  } finally {
    await handle.close();
  }
  console.log(`Fixture: ${(await fs.stat(filename)).size} bytes`);
}

async function directory(library, id, start) {
  for (let i = 0; i < 200; i++) {
    const info = await library.directory(id, start);
    if (!info.indexing) return info;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('Index did not finish');
}

async function run() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yesplay-audiobook-'));
  try {
    const write = async (name, content) => {
      const file = path.join(dir, name);
      await fs.writeFile(file, content);
      return file;
    };
    const digest = async file =>
      createHash('sha256')
        .update(await fs.readFile(file))
        .digest('hex');
    const preface = '钟声😀\r\n';
    const first = '第一章 风起\r\n一封信。\r\n';
    const last = '第一章 风起\r\n最后没有换行';
    const bom = await write('bom.txt', '\uFEFF' + preface + first + last);
    const original = await digest(bom);
    const legacy = await write(
      'gb.txt',
      Buffer.from('b5dacb283132bbd8', 'hex')
    );
    const gbk = await write('gbk.txt', Buffer.from('d6d0cec4', 'hex'));
    const gb4 = await write('gb4.txt', Buffer.from('d6d0cec49439fc36', 'hex'));
    const long = '😀'.repeat(19000) + '尾';
    const longFile = await write('long.txt', long);
    const empty = await write('empty.txt', '');
    const blank = await write('blank.txt', ' \r\n　');
    const store = path.join(dir, 'profile', 'audiobook');
    const library = createLibrary(store);
    const book = await library.add(bom);
    assert.equal(book.encoding, 'utf-8');
    assert.equal((await library.add(bom)).id, book.id);
    assert(!('file' in book));
    const info = await directory(library, book.id);
    assert.deepEqual(
      info.chapters.map(entry => [entry.title, entry.start]),
      [
        ['序章', 3],
        ['第一章 风起', 3 + Buffer.byteLength(preface)],
        ['第一章 风起', 3 + Buffer.byteLength(preface + first)],
      ]
    );
    assert.equal((await library.window(book.id, 0)).text, preface);
    assert.equal((await library.window(book.id, 1)).text, first);
    assert.equal((await library.window(book.id, 2)).text, last);
    for (const [file, text] of [
      [gbk, '中文'],
      [gb4, '中文😀'],
    ]) {
      const item = await library.add(file);
      assert.equal(item.encoding, 'gb18030');
      assert.equal((await library.window(item.id)).text, text);
      await assert.rejects(library.rebuild(item.id, 'utf-8'), /所选编码/);
      assert.equal((await library.rebuild(item.id, 'gb18030')).id, item.id);
    }
    await assert.rejects(library.add(legacy, 'utf-8'), /所选编码/);
    await assert.rejects(library.add(empty), /没有可阅读/);
    const white = await library.add(blank);
    assert.match((await directory(library, white.id)).indexError, /没有可阅读/);
    await assert.rejects(library.window(bom), /不在书架/);
    await assert.rejects(library.window(book.id, -1), /范围/);
    await assert.rejects(library.window(book.id, 0, 'forged'), /位置/);
    const item = await library.add(longFile);
    const longIndex = await directory(library, item.id);
    assert.deepEqual(longIndex.chapters, [{ start: 0, title: '正文' }]);
    const pieces = [];
    let token = null;
    do {
      const page = await library.window(item.id, 0, token);
      assert(Buffer.byteLength(page.text) <= WINDOW);
      pieces.push(page.text);
      token = page.next;
    } while (token);
    assert.equal(pieces.join(''), long);
    for (const [file, encoding, offset, end, expected] of [
      [bom, 'utf-8', 3, (await fs.stat(bom)).size, preface + first + last],
      [gb4, 'gb18030', 0, 8, '中文😀'],
    ]) {
      const handle = await fs.open(file, 'r');
      try {
        for (const block of [1, 2, 3, 5, 7]) {
          let text = '';
          for await (const row of rows(handle, offset, end, encoding, block))
            text += row.text;
          assert.equal(text, expected);
        }
        let text = '';
        for (let position = offset; position < end; ) {
          const page = await readWindow(handle, position, end, encoding, 5);
          assert(page.next > position);
          text += page.text;
          position = page.next;
        }
        assert.equal(text, expected);
      } finally {
        await handle.close();
      }
    }
    const reopened = createLibrary(store);
    assert((await reopened.list()).some(entry => entry.id === book.id));
    const moved = path.join(dir, 'moved.txt');
    await fs.rename(bom, moved);
    await assert.rejects(reopened.open(book.id), /重新定位/);
    await assert.rejects(reopened.relocate(book.id, empty), /不一致/);
    assert.equal((await reopened.relocate(book.id, moved)).id, book.id);
    assert.equal(await digest(moved), original);
    await fs.appendFile(moved, '\r\n内容已改变');
    await assert.rejects(reopened.open(book.id), /重新索引/);
    await reopened.rebuild(book.id, 'utf-8');
    const changed = await digest(moved);
    await reopened.remove(book.id);
    assert.equal(await digest(moved), changed);
    await assert.rejects(reopened.open(book.id), /不在书架/);
    console.log(
      'PASS encodings, BOM, split CRLF and multibyte, duplicate headings, bounded windows, empty files, persistence, relocation and source preservation'
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

const job = process.argv[2] === '--fixture' ? fixture(process.argv[3]) : run();
job.catch(error => {
  console.error(error);
  process.exitCode = 1;
});
