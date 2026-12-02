const assert = require('assert').strict;
const fs = require('fs').promises;
const path = require('path');
const os = require('os');
const { createSession } = require('../src/audiobook/session');
const { createLibrary } = require('../src/audiobook/library');
const tick = () => new Promise(resolve => setImmediate(resolve));

async function stateTest() {
  const voice = { id: 'local-zh', name: 'Local' };
  const calls = [];
  const writes = [];
  const pending = [];
  let claims = 0;
  let voices = [voice];
  const session = createSession({
    request(op, id, value, finished) {
      if (op === 'markSpeech') {
        writes.push([id, value, finished]);
        return Promise.resolve();
      }
      return new Promise(resolve => pending.push({ resolve, id, value }));
    },
    engine: {
      voices: async () => voices,
      speak(text, chosen, state, events) {
        const call = { text, events, rate: state.rate, cancelled: false };
        assert.equal(chosen, voice);
        calls.push(call);
        return () => {
          call.cancelled = true;
        };
      },
    },
    claim() {
      claims++;
    },
    changed() {},
    preferences: { save() {} },
  });
  const book = { id: 'one' };
  const part = (id, start) => ({
    text: id,
    ticket: id,
    start,
    previous: start > 0,
  });
  const first = session.open(book);
  session.pause();
  pending.shift().resolve(part('stale', 0));
  await first;
  assert.equal(calls.length, 0);
  const playing = session.play();
  assert.equal(session.play(), undefined);
  pending.shift().resolve(part('initial', 0));
  await playing;
  calls[0].events.start();
  assert.deepEqual(writes, [['one', 'initial', false]]);
  const jump = session.jump(1);
  calls[0].events.end();
  calls[0].events.start();
  assert.equal(pending.length, 1);
  pending.shift().resolve(part('next', 20));
  await jump;
  assert(calls[0].cancelled);
  calls[1].events.start();
  await session.preview();
  assert(calls[1].cancelled);
  calls[2].events.start();
  assert.equal(writes.length, 2);
  session.leave();
  calls[2].events.end();
  assert.equal(pending.length, 0);
  assert.equal(session.state.active, false);
  const another = session.open({ id: 'two' });
  pending.shift().resolve(part('second-book', 0));
  await another;
  calls[3].events.start();
  assert.equal(writes[writes.length - 1][0], 'two');
  session.pause();
  session.configure('rate', 1.5);
  assert.equal(calls.length, 4);
  const retry = session.play();
  pending.shift().resolve(part('retry', 0));
  await retry;
  const lastCall = calls[calls.length - 1];
  assert.equal(lastCall.rate, 1.5);
  lastCall.events.start();
  lastCall.events.end();
  pending.shift().resolve(null);
  await tick();
  assert.equal(session.state.phase, 'ended');
  assert.equal(writes[writes.length - 1][2], true);
  assert.equal(session.play(), undefined);
  voices = [];
  const unavailable = session.open(book, { chapter: 0 });
  pending.shift().resolve(part('not-spoken', 0));
  await unavailable;
  assert.match(session.state.error, /未找到本机中文语音/);
  assert.equal(claims, 2);
  console.log(
    'PASS session: delayed preparation, idempotent play, cancellation, stale callbacks, preview, cross-book writes, rate, completion, no local voice'
  );
}

async function storageTest() {
  const dir = await fs.mkdtemp(
    path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(), 'speech-')
  );
  try {
    const file = path.join(dir, 'sample.txt');
    const prefix = '序言。😀\r\n';
    const second =
      '第一章 河岸\r\n' +
      '长'.repeat(180) +
      '。' +
      '”' +
      '😀'.repeat(250) +
      '\r\n';
    const third = '第二章 信件\r\n邮差回到了小站。';
    const text = prefix + second + third;
    await fs.writeFile(file, text);
    const folder = path.join(dir, 'profile');
    const library = createLibrary(folder);
    const book = await library.add(file);
    for (let i = 0; (await library.directory(book.id)).indexing; i++) {
      assert(i < 100);
      await new Promise(r => setTimeout(r, 5));
    }
    let part = await library.speech(book.id);
    assert.equal((await library.list())[0].cursor, null);
    assert.equal(part.text, prefix);
    await assert.rejects(library.markSpeech(book.id, 'forged', false), /失效/);
    await library.markSpeech(book.id, part.ticket, false);
    const join = [part.text];
    const seen = [part.chapter];
    while (true) {
      const next = await library.speech(book.id, { at: part.start, step: 1 });
      if (!next) break;
      assert(Array.from(next.text).length <= 200);
      assert.equal(next.start, part.next);
      assert.equal(
        Buffer.from(text).subarray(next.start, next.next).toString(),
        next.text
      );
      await library.markSpeech(book.id, next.ticket, false);
      join.push(next.text);
      seen.push(next.chapter);
      part = next;
    }
    assert.equal(join.join(''), text);
    assert.deepEqual([...new Set(seen)], [0, 1, 2]);
    assert.equal(
      (await createLibrary(folder).speech(book.id)).start,
      part.start
    );
    await library.markSpeech(book.id, part.ticket, true);
    assert.equal(await createLibrary(folder).speech(book.id), null);
    const atStart = await library.speech(book.id, { chapter: 0 });
    const page = await library.speechPage(book.id, atStart.ticket);
    assert.equal(page.text, prefix);
    const later = await library.speech(book.id, { at: atStart.start, step: 1 });
    assert.equal(
      (await library.speech(book.id, { at: later.start, step: -1 })).start,
      atStart.start
    );
    await library.rebuild(book.id, 'utf-8');
    assert.equal((await library.list())[0].cursor, null);
    await assert.rejects(
      library.markSpeech(book.id, atStart.ticket, false),
      /失效/
    );
    assert.equal(await fs.readFile(file, 'utf8'), text);
    console.log(
      'PASS storage: byte-exact Unicode slices, 200-code-point cap, cross-chapter resume, completion, seek, stale ticket, source unchanged'
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

stateTest()
  .then(storageTest)
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
