const https = require('https');

const SAMPLE = '清晨的河面映着微光，邮差推开了小站的门。';
const xml = value =>
  value.replace(
    /[<>&"']/g,
    c =>
      ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[
        c
      ])
  );
const VOICE = /^[A-Za-z0-9-]{1,100}$/;

function controller() {
  let listener;
  const signal = {
    aborted: false,
    onAbort(fn) {
      listener = fn;
      if (signal.aborted) fn();
    },
  };
  return {
    signal,
    abort() {
      if (signal.aborted) return;
      signal.aborted = true;
      if (listener) listener();
    },
  };
}

function callAzure(url, options, signal) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      { method: options.method, headers: options.headers },
      res => {
        if (res.statusCode !== 200) {
          res.destroy();
          resolve({ status: res.statusCode });
          return;
        }
        let size = 0;
        const chunks = [];
        res.on('data', chunk => {
          size += chunk.length;
          if (size > 4 * 1024 * 1024)
            req.destroy(new Error('Speech response too large'));
          else chunks.push(chunk);
        });
        res.on('end', () =>
          resolve({ status: 200, bytes: Buffer.concat(chunks) })
        );
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    signal.onAbort(() => req.destroy(new Error('Speech request cancelled')));
    req.end(options.body);
  });
}

function createAzureSpeech(transport = callAzure, timeoutMs = 15000) {
  let account = null;
  let listing = null;
  let speech = null;
  const current = (slot, entry) =>
    (slot === 'listing' ? listing : speech) === entry;
  function disable() {
    account = null;
    if (listing) listing.controller.abort();
    if (speech) speech.controller.abort();
    listing = speech = null;
  }
  async function send(slot, entry, url, options) {
    const timer = setTimeout(() => {
      entry.timedOut = true;
      entry.controller.abort();
    }, timeoutMs);
    try {
      const response = await transport(url, options, entry.controller.signal);
      if (!current(slot, entry) || entry.controller.signal.aborted)
        throw new Error();
      if (response.status === 401 || response.status === 403)
        throw new Error('Azure 拒绝请求，请核对地区和订阅密钥。');
      if (response.status === 429)
        throw new Error('Azure 请求过多，请稍后重试或手动切换本机音色。');
      if (response.status !== 200)
        throw new Error('Azure 暂不可用，请重试或手动切换本机音色。');
      return response.bytes;
    } catch (error) {
      if (entry.timedOut) throw new Error('Azure 请求超时，请重试。');
      if (entry.controller.signal.aborted || !current(slot, entry))
        throw new Error('在线语音请求已取消。');
      if (error.message.startsWith('Azure ')) throw error;
      throw new Error('无法连接 Azure，请检查网络或切换本机音色。');
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    disable,
    cancel(id) {
      if (speech && speech.id === id) speech.controller.abort();
    },
    async enable(region, key, consent) {
      if (
        consent !== true ||
        typeof region !== 'string' ||
        !/^[a-z][a-z0-9]{1,29}$/.test(region) ||
        typeof key !== 'string' ||
        !/^[A-Za-z0-9]{16,128}$/.test(key)
      )
        throw new Error('请输入 Azure 资源地区、订阅密钥并确认联网。');
      disable();
      const entry = { controller: controller() };
      listing = entry;
      const base = `https://${region}.tts.speech.microsoft.com/cognitiveservices`;
      try {
        const bytes = await send('listing', entry, `${base}/voices/list`, {
          method: 'GET',
          headers: { 'Ocp-Apim-Subscription-Key': key },
        });
        let list;
        try {
          list = JSON.parse(bytes.toString('utf8'));
        } catch {
          throw new Error('Azure 音色列表格式不正确。');
        }
        if (!Array.isArray(list)) throw new Error('Azure 音色列表格式不正确。');
        const voices = new Map();
        for (const item of list) {
          if (
            !item ||
            typeof item.Locale !== 'string' ||
            !/^zh-[A-Z]{2}$/i.test(item.Locale) ||
            typeof item.ShortName !== 'string' ||
            !VOICE.test(item.ShortName)
          )
            continue;
          const name = [item.LocalName, item.DisplayName, item.ShortName].find(
            s => typeof s === 'string' && s.trim()
          );
          voices.set(item.ShortName, {
            id: item.ShortName,
            name: name.slice(0, 100),
            locale: item.Locale,
          });
        }
        if (!voices.size) throw new Error('该 Azure 地区未返回中文音色。');
        account = { base, key, voices };
        return Array.from(voices.values());
      } finally {
        if (listing === entry) listing = null;
      }
    },
    async synthesize(id, voiceId, text, rate) {
      if (!account)
        throw new Error('在线音色未连接，请重新配置或切换本机音色。');
      const voice = account.voices.get(voiceId);
      if (
        !voice ||
        typeof id !== 'string' ||
        id.length > 64 ||
        typeof text !== 'string' ||
        !text.trim() ||
        Array.from(text).length > 200 ||
        ![0.8, 1, 1.25, 1.5, 2].includes(rate)
      )
        throw new Error('在线音色或朗读片段无效。');
      if (speech) speech.controller.abort();
      const entry = { id, controller: controller() };
      speech = entry;
      const { base, key } = account;
      const speed = Math.round((rate - 1) * 100);
      const body = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${
        voice.locale
      }"><voice name="${voice.id}"><prosody rate="${
        speed >= 0 ? '+' : ''
      }${speed}%">${xml(
        Array.from(text)
          .filter(c => c.charCodeAt(0) >= 32 || '\t\n\r'.includes(c))
          .join('')
      )}</prosody></voice></speak>`;
      try {
        const bytes = await send('speech', entry, `${base}/v1`, {
          method: 'POST',
          headers: {
            'Ocp-Apim-Subscription-Key': key,
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
            'Content-Length': Buffer.byteLength(body),
            'User-Agent': 'YesPlayMusic',
          },
          body,
        });
        if (!bytes.length) throw new Error('Azure 没有返回音频，请重试。');
        return new Uint8Array(bytes);
      } finally {
        if (speech === entry) speech = null;
      }
    },
  };
}

module.exports = { createAzureSpeech, SAMPLE };
