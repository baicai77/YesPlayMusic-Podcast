const { TextDecoder } = require('util');

const BLOCK = 65536;
const WINDOW = 32768;
const ENCODINGS = ['utf-8', 'gb18030'];
const heading =
  /^第[零〇一二三四五六七八九十百千万两\d]+[章节回卷部](?:\s*.*)?$/u;

function decoderFor(encoding) {
  if (!ENCODINGS.includes(encoding)) throw new Error('不支持的文本编码');
  return new TextDecoder(encoding, { fatal: true, ignoreBOM: true });
}

async function detect(handle, size) {
  const buf = Buffer.alloc(BLOCK);
  const decoder = decoderFor('utf-8');
  for (let offset = 0; offset < size; ) {
    const { bytesRead } = await handle.read(
      buf,
      0,
      Math.min(BLOCK, size - offset),
      offset
    );
    if (!bytesRead) throw new Error('文件内容已变化，请重新索引');
    if (
      !offset &&
      bytesRead >= 3 &&
      buf.subarray(0, 3).equals(Buffer.from([239, 187, 191]))
    )
      return 'utf-8';
    offset += bytesRead;
    try {
      decoder.decode(buf.subarray(0, bytesRead), { stream: offset < size });
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      return 'gb18030';
    }
  }
  return 'utf-8';
}

// Rows are bounded even when the source has no newline. Only completed short
// lines are eligible for chapter headings. Byte positions are source positions.
async function* rows(handle, offset, end, encoding, block = BLOCK) {
  const decoder = decoderFor(encoding);
  const buf = Buffer.alloc(block);
  let carry = Buffer.alloc(0);
  let from = offset;
  let continued = false;
  for (let pos = offset; pos < end || carry.length; ) {
    const count = Math.min(block, end - pos);
    const { bytesRead } = count
      ? await handle.read(buf, 0, count, pos)
      : { bytesRead: 0 };
    if (count && !bytesRead) throw new Error('文件内容已变化，请重新索引');
    pos += bytesRead;
    const data = Buffer.concat([carry, buf.subarray(0, bytesRead)]);
    let start = 0;
    while (start < data.length) {
      const nl = data.indexOf(10, start);
      const lineEnd = nl >= 0 ? nl + 1 : data.length;
      let stop = lineEnd;
      if (lineEnd - start > 4096) {
        stop = start;
        while (stop - start < 4092) stop += byteWidth(data, stop, encoding);
      } else if (nl < 0 && pos < end) break;
      const complete = stop === lineEnd && (nl >= 0 || pos === end);
      const text = decoder.decode(data.subarray(start, stop));
      const next = from + stop - start;
      yield { text, start: from, end: next, wholeLine: !continued && complete };
      continued = !complete;
      from = next;
      start = stop;
    }
    carry = data.subarray(start);
  }
}

function byteWidth(data, i, encoding) {
  const b = data[i];
  if (b < 128) return 1;
  if (encoding === 'gb18030') {
    if (b === 128) return 1;
    return data[i + 1] >= 48 && data[i + 1] <= 57 ? 4 : 2;
  }
  return b < 224 ? 2 : b < 240 ? 3 : 4;
}

async function buildIndex(handle, start, size, encoding) {
  const chapters = [{ title: '正文', start }];
  let hasText = false;
  for await (const row of rows(handle, start, size, encoding)) {
    const text = row.text.trim();
    if (!text) continue;
    if (row.wholeLine && text.length <= 80 && heading.test(text)) {
      if (!hasText && chapters.length === 1)
        chapters[0] = { title: text, start };
      else chapters.push({ title: text, start: row.start });
    }
    hasText = true;
  }
  if (!hasText) throw new Error('TXT 没有可阅读的正文');
  if (chapters.length > 1 && chapters[0].title === '正文')
    chapters[0].title = '序章';
  return chapters;
}

async function readWindow(handle, start, end, encoding, limit = WINDOW) {
  const size = Math.min(end - start, limit);
  const buf = Buffer.alloc(size);
  let read = 0;
  while (read < size) {
    const { bytesRead } = await handle.read(
      buf,
      read,
      size - read,
      start + read
    );
    if (!bytesRead) throw new Error('文件内容已变化，请重新索引');
    read += bytesRead;
  }
  let stop = 0;
  while (stop < size) {
    const next = stop + byteWidth(buf, stop, encoding);
    if (next > size) break;
    stop = next;
  }
  // A final GB18030 lead byte might need the following digit to establish width.
  if (stop > 1 && start + stop < end && buf[stop - 1] === 13) stop--;
  if (size === end - start && stop !== size) decoderFor(encoding).decode(buf);
  const decoder = decoderFor(encoding);
  let text = decoder.decode(buf.subarray(0, stop));
  if (Buffer.byteLength(text) > limit) {
    // Valid GB18030 text expands by at most 3 UTF-8 bytes per 2 source bytes.
    const bound = Math.floor((limit * 2) / 3);
    stop = 0;
    while (stop < bound) {
      const next = stop + byteWidth(buf, stop, encoding);
      if (next > bound) break;
      stop = next;
    }
    if (stop > 1 && buf[stop - 1] === 13) stop--;
    text = decoder.decode(buf.subarray(0, stop));
  }
  return { text, next: start + stop };
}

async function speechChunk(handle, start, end, encoding) {
  const length = Math.min(1024, end - start);
  const buffer = Buffer.alloc(length);
  let read = 0;
  while (read < length) {
    const result = await handle.read(buffer, read, length - read, start + read);
    if (!result.bytesRead) throw new Error('文件内容已变化，请重新索引');
    read += result.bytesRead;
  }
  const positions = [0];
  for (let i = 0; i < length && positions.length <= 208; ) {
    i += byteWidth(buffer, i, encoding);
    if (i > length) break;
    positions.push(i);
  }
  const text = Array.from(
    decoderFor(encoding).decode(
      buffer.subarray(0, positions[positions.length - 1])
    )
  );
  const cap = Math.min(200, text.length);
  let stop = cap;
  if (start + positions[cap] < end) {
    for (let i = 0; i < cap; i++) {
      if (
        !/[。！？!?；;\n]/u.test(text[i]) ||
        !text
          .slice(0, i + 1)
          .join('')
          .trim()
      )
        continue;
      let after = i + 1;
      while (after < text.length && /[”’」』）】"']/u.test(text[after]))
        after++;
      if (after <= cap && after >= 16) stop = after;
    }
  }
  if (stop > 1 && text[stop - 1] === '\r' && text[stop] === '\n') stop--;
  if (!stop) throw new Error('无法解码朗读位置，请重建目录');
  return { text: text.slice(0, stop).join(''), next: start + positions[stop] };
}

module.exports = {
  speechChunk,
  BLOCK,
  WINDOW,
  ENCODINGS,
  detect,
  rows,
  buildIndex,
  readWindow,
};
