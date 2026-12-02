const assert = require('assert').strict;
const { createAzureSpeech, SAMPLE } = require('../src/audiobook/azureSpeech');

async function run() {
  const key = 'TESTONLY0123456789';
  const requests = [];
  let status = 200;
  let stall = false;
  const speech = createAzureSpeech(async (url, opts, signal) => {
    requests.push({ url, opts });
    if (stall)
      await new Promise((_, reject) =>
        signal.onAbort(() => reject(new Error('aborted')))
      );
    if (status !== 200) return { status };
    if (opts.method === 'GET')
      return {
        status,
        bytes: Buffer.from(
          JSON.stringify([
            {
              Locale: 'zh-CN',
              ShortName: 'zh-CN-FirstNeural',
              LocalName: '测试甲',
            },
            {
              Locale: 'zh-TW',
              ShortName: 'zh-TW-SecondNeural',
              LocalName: '测试乙',
            },
            { Locale: 'en-US', ShortName: 'en-US-TestNeural' },
            { Locale: 'zh-CN', ShortName: '<invalid>' },
          ])
        ),
      };
    return { status, bytes: Buffer.from([1, 2, 3]) };
  }, 35);
  await assert.rejects(
    speech.synthesize('1', 'zh-CN-FirstNeural', SAMPLE, 1),
    /未连接/
  );
  await assert.rejects(speech.enable('eastasia', key, false), /确认联网/);
  await assert.rejects(speech.enable('bad.example', key, true), /确认联网/);
  assert.equal(requests.length, 0);
  for (const code of [401, 403, 429, 302]) {
    status = code;
    await assert.rejects(
      speech.enable('eastasia', key, true),
      code === 429 ? /请求过多/ : code === 302 ? /暂不可用/ : /订阅密钥/
    );
  }
  status = 200;
  const voices = await speech.enable('eastasia', key, true);
  assert.equal(voices.length, 2);
  assert(!JSON.stringify(voices).includes(key));
  await assert.rejects(speech.synthesize('1', 'not-listed', SAMPLE, 1), /无效/);
  await assert.rejects(
    speech.synthesize('1', voices[0].id, '字'.repeat(201), 1),
    /无效/
  );
  const bytes = await speech.synthesize(
    '1',
    voices[0].id,
    SAMPLE + '<>&"',
    1.25
  );
  assert.deepEqual(Array.from(bytes), [1, 2, 3]);
  let req = requests[requests.length - 1];
  assert.equal(
    req.url,
    'https://eastasia.tts.speech.microsoft.com/cognitiveservices/v1'
  );
  assert(req.opts.body.includes(`name="${voices[0].id}"`));
  assert(req.opts.body.includes('&lt;&gt;&amp;&quot;'));
  assert(req.opts.body.includes('+25%'));
  assert(!req.opts.body.includes(key));
  await speech.synthesize('2', voices[1].id, SAMPLE, 1);
  req = requests[requests.length - 1];
  assert(req.opts.body.includes(`name="${voices[1].id}"`));
  status = 429;
  await assert.rejects(
    speech.synthesize('3', voices[0].id, SAMPLE, 1),
    /请求过多/
  );
  status = 200;
  stall = true;
  await assert.rejects(speech.synthesize('4', voices[0].id, SAMPLE, 1), /超时/);
  const pending = speech.synthesize('5', voices[0].id, SAMPLE, 1);
  speech.cancel('wrong');
  speech.cancel('5');
  await assert.rejects(pending, /已取消/);
  const listing = speech.enable('eastasia', key, true);
  speech.disable();
  await assert.rejects(listing, /已取消/);
  await assert.rejects(
    speech.synthesize('6', voices[0].id, SAMPLE, 1),
    /未连接/
  );
  console.log(
    'PASS Azure mock: opt-in isolation, fixed domains, Chinese filtering, distinct voices, SSML escaping, 401/403/429, redirect rejection, timeout, cancel and disconnect'
  );
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
