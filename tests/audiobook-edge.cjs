const assert = require('assert').strict;
const {
  createEdgeSpeech,
  generateSecMsGecV2,
  SAMPLE,
} = require('../src/audiobook/edgeSpeech');

async function run() {
  const token = generateSecMsGecV2(1700000000);
  assert.match(token, /^[0-9A-F]{16}-[0-9A-F]{64}$/);
  assert.equal(token, generateSecMsGecV2(1700000050)); // same 5-minute window

  const wsCalls = [];
  let fail403Once = true;
  let stall = false;

  const speech = createEdgeSpeech({
    now: () => 1700000000,
    timeoutMs: 40,
    async fetchVoices() {
      return {
        status: 200,
        serverDate: new Date(1700000000 * 1000).toUTCString(),
        bytes: Buffer.from(
          JSON.stringify([
            {
              Locale: 'zh-TW',
              ShortName: 'zh-TW-HsiaoChenNeural',
              Gender: 'Female',
            },
            {
              Locale: 'zh-CN',
              ShortName: 'zh-CN-YunxiNeural',
              Gender: 'Male',
            },
            {
              Locale: 'zh-CN',
              ShortName: 'zh-CN-XiaoxiaoNeural',
              Gender: 'Female',
            },
            {
              Locale: 'en-US',
              ShortName: 'en-US-JennyNeural',
              Gender: 'Female',
            },
            {
              Locale: 'zh-CN',
              ShortName: '<bad>',
              Gender: 'Female',
            },
          ])
        ),
      };
    },
    async synthesizeWs({ url, headers, ssml, signal }) {
      wsCalls.push({ url, headers, ssml });
      if (stall) {
        await new Promise((_, reject) =>
          signal.onAbort(() => reject(new Error('aborted')))
        );
      }
      if (fail403Once) {
        fail403Once = false;
        const err = new Error('HTTP 403');
        err.statusCode = 403;
        err.serverDate = new Date(1700000600 * 1000).toUTCString();
        throw err;
      }
      return Buffer.from([0xff, 0xf3, 0x64, 0xc4]);
    },
  });

  const voices = await speech.listVoices();
  assert.equal(voices.length, 3);
  assert.equal(voices[0].id, 'zh-CN-XiaoxiaoNeural');
  assert.equal(voices[0].name, '晓晓');
  assert.equal(voices[1].id, 'zh-CN-YunxiNeural');
  assert.equal(voices[2].id, 'zh-TW-HsiaoChenNeural');

  const bytes = await speech.synthesize(
    'e1',
    'zh-CN-XiaoxiaoNeural',
    SAMPLE + '<>&"',
    1.25
  );
  assert.deepEqual(Array.from(bytes), [0xff, 0xf3, 0x64, 0xc4]);
  assert.equal(wsCalls.length, 2); // retried once after 403 clock-skew adjustment
  assert.notEqual(wsCalls[0].url, wsCalls[1].url);
  assert(wsCalls[1].ssml.includes('&lt;&gt;&amp;&quot;'));
  assert(wsCalls[1].ssml.includes("rate='+25%'"));

  await assert.rejects(
    speech.synthesize('e2', 'zh-CN-UnknownNeural', SAMPLE, 1),
    /未找到所选免费音色/
  );
  await assert.rejects(
    speech.synthesize('e3', 'zh-CN-XiaoxiaoNeural', '字'.repeat(201), 1),
    /无效/
  );

  stall = true;
  await assert.rejects(
    speech.synthesize('e4', 'zh-CN-XiaoxiaoNeural', SAMPLE, 1),
    /超时/
  );
  const pending = speech.synthesize('e5', 'zh-CN-XiaoxiaoNeural', SAMPLE, 1);
  speech.cancel('e5');
  await assert.rejects(pending, /已取消/);

  console.log(
    'PASS Edge Neural TTS mock: v2 DRM token, Chinese priority sort, SSML escaping, 403 skew retry, timeout and cancel'
  );
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
