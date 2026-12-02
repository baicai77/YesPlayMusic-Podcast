const https = require('https');
const crypto = require('crypto');
const tunnel = require('tunnel');

const BASE_URL =
  'speech.platform.bing.com/consumer/speech/synthesize/readaloud';
const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const CHROMIUM_FULL_VERSION = '143.0.3650.75';
const CHROMIUM_MAJOR_VERSION = CHROMIUM_FULL_VERSION.split('.')[0];
const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;
const WIN_EPOCH = 11644473600;
const VOICE_PATTERN = /^[A-Za-z0-9-]{1,100}$/;

const SAMPLE = '清晨的河面映着微光，邮差推开了小站的门。';

const VOICE_DESC = {
  'zh-CN-XiaoxiaoNeural': { label: '晓晓', desc: '温暖自然 · 女声（推荐）' },
  'zh-CN-YunxiNeural': { label: '云希', desc: '阳光清朗 · 男声（小说推荐）' },
  'zh-CN-YunjianNeural': { label: '云健', desc: '沉稳磁性 · 男声（播讲推荐）' },
  'zh-CN-XiaoyiNeural': { label: '晓伊', desc: '活泼亲切 · 女声' },
  'zh-CN-YunyangNeural': { label: '云扬', desc: '专业新闻 · 男声' },
  'zh-CN-YunxiaNeural': { label: '云夏', desc: '少年清亮 · 男声' },
  'zh-CN-liaoning-XiaobeiNeural': { label: '晓北', desc: '东北方言 · 女声' },
  'zh-CN-shaanxi-XiaoniNeural': { label: '晓妮', desc: '陕西方言 · 女声' },
  'zh-HK-HiuMaanNeural': { label: '晓曼', desc: '粤语自然 · 女声' },
  'zh-HK-HiuGaaiNeural': { label: '晓佳', desc: '粤语柔和 · 女声' },
  'zh-HK-WanLungNeural': { label: '云龙', desc: '粤语沉稳 · 男声' },
  'zh-TW-HsiaoChenNeural': { label: '晓臻', desc: '台湾国语 · 女声' },
  'zh-TW-HsiaoYuNeural': { label: '晓雨', desc: '台湾国语 · 女声' },
  'zh-TW-YunJheNeural': { label: '云哲', desc: '台湾国语 · 男声' },
};

const VOICE_PRIORITY = Object.keys(VOICE_DESC);

// --- Sec-MS-GEC v2 DRM implementation ---

const SHA256_INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
  0x1f83d9ab, 0x5be0cd19,
];
const SHA256_STATE = [
  0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a, 0x6c006f49, 0x04bd35ab,
  0xfeb0a7e4, 0x03effbd2,
];
const SHA256_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba, 0xa622ee8c, 0xd1dd9491,
  0xc0dd25a0, 0xf9e70ab6, 0xf0c31573, 0x7058ce4e, 0x7188e606, 0x00e5ab33,
  0xd258b060, 0x72766564,
];
const SHA256_ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const SHA256_ADJUSTMENT = 0xc9dc06a7;
const SHA256_BLOCK_CONSTANTS = [
  ...SHA256_ROUND_CONSTANTS.slice(0, 14),
  SHA256_ADJUSTMENT,
  ...SHA256_ROUND_CONSTANTS.slice(15),
];
const SHA256_SIGMA0_ADJUSTMENT = 0x059c0b80;
const SHA256_SIGMA1_ADJUSTMENT = 0x000b92c0;

const CS64_COEFFICIENTS = [
  [0xe82e91b1, 0xb32700d0],
  [0x44de24c6, 0x88dff51d],
  [0x3beb65bc, 0x29514038],
  [0xc89c5933, 0xb328cbdf],
  [0x8d1ec211, 0xd405b4d5],
  [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6],
  [0xf0a5b9d5, 0x82b2c1fb],
  [0x06064cf3, 0xfa51a3da],
  [0xda79fa60, 0x207cc464],
  [0xbed20560, 0x3c3c74f3],
  [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1],
  [0xcb49e3c6, 0xc5626167],
];
const CS64_FACTOR = 0x82893933;
const CS64_ADJUSTMENT0 = 0xf2f90b1a;
const CS64_ADJUSTMENT1 = 0x0b1a0000;

const rotr = (v, n) => ((v >>> n) | (v << (32 - n))) >>> 0;
const rol16 = v => ((v << 16) | (v >>> 16)) >>> 0;
const sigma0 = v => (rotr(v, 7) ^ rotr(v, 18) ^ (v >>> 3)) >>> 0;
const sigma1 = v => (rotr(v, 17) ^ rotr(v, 19) ^ (v >>> 10)) >>> 0;

function expandSchedule(words, firstWord = 16) {
  for (let i = firstWord; i < 64; i++) {
    words[i] =
      (sigma1(words[i - 2]) +
        words[i - 7] +
        sigma0(words[i - 15]) +
        words[i - 16]) >>>
      0;
  }
}

function sha256Rounds(state, words, firstRound = 0) {
  let [a, b, c, d, e, f, g, h] = state;
  const constants =
    firstRound === 14 ? SHA256_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS;
  for (let i = firstRound; i < 64; i++) {
    const s1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
    const ch = ((e & f) ^ (~e & g)) >>> 0;
    const t1 = (h + s1 + ch + constants[i] + words[i]) >>> 0;
    const s0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
    const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
    const t2 = (s0 + maj) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }
  return [a, b, c, d, e, f, g, h];
}

function sha256Init(prefix7) {
  const words = new Array(64).fill(0);
  words[14] = ((prefix7[0] << 16) | (prefix7[1] << 8) | prefix7[2]) >>> 0;
  words[15] = prefix7.readUInt32BE(3);
  for (let i = 16; i < 30; i++) {
    let val = SHA256_SCHEDULE[i - 16];
    if (i - 2 >= 14) {
      const s1 = sigma1(words[i - 2]);
      val =
        (val + (i === 16 ? (s1 ^ SHA256_SIGMA1_ADJUSTMENT) >>> 0 : s1)) >>> 0;
    }
    if (i - 7 >= 14) {
      val = (val + words[i - 7]) >>> 0;
    }
    if (i - 15 >= 14) {
      const s0 = sigma0(words[i - 15]);
      val =
        (val + (i === 29 ? (s0 ^ SHA256_SIGMA0_ADJUSTMENT) >>> 0 : s0)) >>> 0;
    }
    words[i] = val >>> 0;
  }
  words[30] =
    (sigma1(words[28]) +
      words[23] +
      sigma0(words[15]) +
      words[14] +
      SHA256_ADJUSTMENT -
      SHA256_ROUND_CONSTANTS[14]) >>>
    0;
  expandSchedule(words, 31);
  const working = sha256Rounds(SHA256_STATE, words, 14);
  return SHA256_INITIAL.map((x, idx) => (x + working[idx]) >>> 0);
}

function sha256Digest(data) {
  const length = 57 + data.length;
  const padZeroLen = (((55 - length) % 64) + 64) % 64;
  const tail = data.slice(7);
  const padded = Buffer.alloc(tail.length + 1 + padZeroLen + 8);
  tail.copy(padded, 0);
  padded[tail.length] = 0x80;
  const bitLen = length * 8;
  padded.writeUInt32BE(Math.floor(bitLen / 0x100000000), padded.length - 8);
  padded.writeUInt32BE(bitLen >>> 0, padded.length - 4);

  let state = sha256Init(data.slice(0, 7));
  for (let offset = 0; offset < padded.length; offset += 64) {
    const words = new Array(64);
    for (let i = 0; i < 16; i++) {
      words[i] = padded.readUInt32BE(offset + i * 4);
    }
    expandSchedule(words, 16);
    const working = sha256Rounds(state, words, 0);
    state = state.map((x, idx) => (x + working[idx]) >>> 0);
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 8; i++) out.writeUInt32BE(state[i], i * 4);
  return out;
}

function wordsLe4Even(buf) {
  const padLen = (4 - (buf.length % 4)) % 4;
  const padded = padLen ? Buffer.concat([buf, Buffer.alloc(padLen)]) : buf;
  const words = [];
  for (let i = 0; i < padded.length; i += 4) {
    words.push(padded.readUInt32LE(i));
  }
  if (words.length % 2 === 1) words.push(0);
  return words;
}

function cs64Digest(data, digest) {
  const keyA = (digest.readUInt32LE(0) | 1) >>> 0;
  const keyB = (digest.readUInt32LE(4) | 1) >>> 0;
  const factors = [
    Math.imul(keyA, CS64_FACTOR) >>> 0,
    Math.imul(keyB, CS64_FACTOR) >>> 0,
  ];
  const terms = CS64_COEFFICIENTS.map(
    ([coeff], idx) => Math.imul(coeff, factors[idx % 2]) >>> 0
  );
  const offsets = CS64_COEFFICIENTS.map(([, off]) => off >>> 0);

  const prefixed = Buffer.concat([Buffer.from([0]), data]);
  const words = wordsLe4Even(prefixed);
  for (let idx = 0; idx < words.length; idx++) {
    const w = words[idx];
    let term = Math.imul(w, idx % 2 === 0 ? keyA : keyB) >>> 0;
    let offset =
      Math.imul(rol16(w), idx % 2 === 0 ? 0xef0569fb : 0xc31713db) >>> 0;
    if (idx === 0) {
      term = (term + (Math.imul(CS64_ADJUSTMENT0, factors[0]) >>> 0)) >>> 0;
      offset = (offset + CS64_ADJUSTMENT1) >>> 0;
    }
    terms.push(term);
    offsets.push(offset);
  }

  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i];
    const y = terms[i + 1];

    let t = rol16((offsets[i] + x) >>> 0);
    let q = Math.imul(t, 0x76f50f34) >>> 0;
    swapAcc =
      (swapAcc + (((Math.imul(rol16(q), 0xc3efea97) >>> 0) + q) >>> 0)) >>> 0;

    t = rol16((offsets[i + 1] + y) >>> 0);
    q = Math.imul(t, 0x1881ce3c) >>> 0;
    swapLast = ((Math.imul(rol16(q), 0x35bd1ec9) >>> 0) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;

    state = ((Math.imul(state, keyA) >>> 0) + x) >>> 0;
    state = Math.imul(rol16(state), 0xcf98b111) >>> 0;
    state = Math.imul(rol16(state), 0x87085b9f) >>> 0;
    state = Math.imul(rol16(state), 0x12ceb96d) >>> 0;
    state = Math.imul(rol16(state), 0x257e1d83) >>> 0;
    acc = (acc + state) >>> 0;

    t = ((Math.imul(state, keyB) >>> 0) + y) >>> 0;
    t = Math.imul(rol16(t), 0xa27416f5) >>> 0;
    t = Math.imul(rol16(t), 0xd38396ff) >>> 0;
    state =
      Math.imul(rol16(Math.imul(rol16(t), 0x7c932b89) >>> 0), 0xbfa49f69) >>> 0;
    acc = (acc + state) >>> 0;
  }

  return [(swapLast ^ state) >>> 0, (swapAcc ^ acc) >>> 0];
}

function generateSecMsGecV2(unixSeconds) {
  let ticks = Math.floor(unixSeconds) + WIN_EPOCH;
  ticks -= ticks % 300;
  const ticks100ns = `${ticks}0000000`;
  const data = Buffer.from(`${ticks100ns}${TRUSTED_CLIENT_TOKEN}`, 'ascii');
  const digest = sha256Digest(data);
  const [w0, w1] = cs64Digest(data, digest);
  const cs64Buf = Buffer.alloc(8);
  cs64Buf.writeUInt32LE(w0, 0);
  cs64Buf.writeUInt32LE(w1, 4);
  return `${cs64Buf.toString('hex').toUpperCase()}-${digest
    .toString('hex')
    .toUpperCase()}`;
}

const xmlEscape = value =>
  value.replace(
    /[<>&"']/g,
    c =>
      ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[
        c
      ])
  );

function getProxyAgent() {
  const proxyUrl =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy;
  if (!proxyUrl) return undefined;
  try {
    const parsed = new URL(proxyUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return tunnel.httpsOverHttp({
        proxy: {
          host: parsed.hostname,
          port: Number(parsed.port) || 80,
        },
      });
    }
  } catch {
    // ignore malformed proxy
  }
  return undefined;
}

function defaultFetchVoices(signal) {
  return new Promise((resolve, reject) => {
    const url = `https://${BASE_URL}/voices/list?trustedclienttoken=${TRUSTED_CLIENT_TOKEN}`;
    const agent = getProxyAgent();
    const req = https.get(
      url,
      {
        agent,
        headers: {
          Authority: 'speech.platform.bing.com',
          'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR_VERSION}.0.0.0`,
          Accept: '*/*',
        },
      },
      res => {
        const serverDate = res.headers.date || null;
        if (res.statusCode !== 200) {
          res.destroy();
          resolve({ status: res.statusCode, serverDate });
          return;
        }
        let size = 0;
        const chunks = [];
        res.on('data', chunk => {
          size += chunk.length;
          if (size > 4 * 1024 * 1024)
            req.destroy(new Error('Voice list too large'));
          else chunks.push(chunk);
        });
        res.on('end', () =>
          resolve({ status: 200, bytes: Buffer.concat(chunks), serverDate })
        );
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    signal.onAbort(() => req.destroy(new Error('Request cancelled')));
  });
}

function encodeWsTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  const mask = crypto.randomBytes(4);
  let headerLen = 2;
  if (len >= 126 && len < 65536) headerLen = 4;
  else if (len >= 65536) headerLen = 10;
  const frame = Buffer.alloc(headerLen + 4 + len);
  frame[0] = 0x81; // FIN + text opcode
  if (len < 126) {
    frame[1] = 0x80 | len;
  } else if (len < 65536) {
    frame[1] = 0x80 | 126;
    frame.writeUInt16BE(len, 2);
  } else {
    frame[1] = 0x80 | 127;
    frame.writeUInt32BE(Math.floor(len / 0x100000000), 2);
    frame.writeUInt32BE(len >>> 0, 6);
  }
  mask.copy(frame, headerLen);
  for (let i = 0; i < len; i++) {
    frame[headerLen + 4 + i] = payload[i] ^ mask[i & 3];
  }
  return frame;
}

function encodeWsControlFrame(opcode, payload = Buffer.alloc(0)) {
  const mask = crypto.randomBytes(4);
  const frame = Buffer.alloc(2 + 4 + payload.length);
  frame[0] = 0x80 | opcode;
  frame[1] = 0x80 | payload.length;
  mask.copy(frame, 2);
  for (let i = 0; i < payload.length; i++) {
    frame[6 + i] = payload[i] ^ mask[i & 3];
  }
  return frame;
}

function defaultSynthesizeWs({ url, headers, ssml, signal }) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url.replace(/^wss:/, 'https:'));
    const agent = getProxyAgent();
    const wsKey = crypto.randomBytes(16).toString('base64');
    const audioChunks = [];
    const audioMarker = Buffer.from('Path:audio\r\n');
    let totalBytes = 0;
    let settled = false;
    let socket = null;
    let recvBuf = Buffer.alloc(0);

    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      try {
        req.destroy();
      } catch {
        // ignore
      }
      if (socket) {
        try {
          socket.destroy();
        } catch {
          // ignore
        }
      }
      if (err) reject(err);
      else resolve(result);
    };

    const req = https.request({
      protocol: 'https:',
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: `${parsed.pathname}${parsed.search}`,
      method: 'GET',
      agent,
      headers: {
        ...headers,
        Host: parsed.host,
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': wsKey,
      },
    });

    signal.onAbort(() => finish(new Error('Request cancelled')));

    req.on('response', res => {
      const serverDate =
        res.headers && res.headers.date ? res.headers.date : null;
      res.destroy();
      const err = new Error(`HTTP ${res.statusCode}`);
      err.statusCode = res.statusCode;
      err.serverDate = serverDate;
      finish(err);
    });

    req.on('error', err => finish(err));

    const handleFrame = (opcode, payload) => {
      if (opcode === 0x08) {
        // Close frame
        if (audioChunks.length) finish(null, Buffer.concat(audioChunks));
        else finish(new Error('Edge TTS 连接已关闭'));
        return;
      }
      if (opcode === 0x09) {
        // Ping -> send Pong
        if (socket && !socket.destroyed)
          socket.write(encodeWsControlFrame(0x0a, payload));
        return;
      }
      if (opcode === 0x02) {
        const idx = payload.indexOf(audioMarker);
        if (idx !== -1) {
          const audio = payload.slice(idx + audioMarker.length);
          totalBytes += audio.length;
          if (totalBytes > 4 * 1024 * 1024) {
            finish(new Error('Speech response too large'));
            return;
          }
          if (audio.length) audioChunks.push(audio);
        }
        return;
      }
      if (opcode === 0x01) {
        const text = payload.toString('utf8');
        if (text.includes('Path:turn.end')) {
          if (socket && !socket.destroyed)
            socket.write(encodeWsControlFrame(0x08));
          finish(null, Buffer.concat(audioChunks));
        }
      }
    };

    let fragOpcode = 0;
    let fragChunks = [];

    const consumeFrames = chunk => {
      if (chunk.length) recvBuf = Buffer.concat([recvBuf, chunk]);
      while (recvBuf.length >= 2 && !settled) {
        const b0 = recvBuf[0];
        const b1 = recvBuf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;
        if (payloadLen === 126) {
          if (recvBuf.length < 4) return;
          payloadLen = recvBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (recvBuf.length < 10) return;
          payloadLen =
            recvBuf.readUInt32BE(2) * 0x100000000 + recvBuf.readUInt32BE(6);
          offset = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (recvBuf.length < offset + maskLen + payloadLen) return;
        let payload = recvBuf.slice(
          offset + maskLen,
          offset + maskLen + payloadLen
        );
        if (masked) {
          const maskKey = recvBuf.slice(offset, offset + 4);
          payload = Buffer.from(payload);
          for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
        }
        recvBuf = recvBuf.slice(offset + maskLen + payloadLen);

        if (opcode >= 0x08) {
          handleFrame(opcode, payload);
        } else if (opcode !== 0x00) {
          if (fin) {
            handleFrame(opcode, payload);
          } else {
            fragOpcode = opcode;
            fragChunks = [payload];
          }
        } else {
          fragChunks.push(payload);
          if (fin) {
            handleFrame(fragOpcode, Buffer.concat(fragChunks));
            fragOpcode = 0;
            fragChunks = [];
          }
        }
      }
    };

    req.on('upgrade', (res, sock, head) => {
      socket = sock;
      if (settled) {
        sock.destroy();
        return;
      }
      sock.on('data', consumeFrames);
      sock.on('error', err => finish(err));
      sock.on('close', () => {
        if (!settled) {
          if (audioChunks.length) finish(null, Buffer.concat(audioChunks));
          else finish(new Error('Edge TTS 连接意外关闭'));
        }
      });

      const ts = new Date().toUTCString();
      const configMsg =
        `X-Timestamp:${ts}\r\n` +
        'Content-Type:application/json; charset=utf-8\r\n' +
        'Path:speech.config\r\n\r\n' +
        '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n';
      const reqId = crypto.randomBytes(16).toString('hex');
      const ssmlMsg =
        `X-RequestId:${reqId}\r\n` +
        'Content-Type:application/ssml+xml\r\n' +
        `X-Timestamp:${ts}Z\r\n` +
        'Path:ssml\r\n\r\n' +
        ssml;
      sock.write(encodeWsTextFrame(configMsg));
      sock.write(encodeWsTextFrame(ssmlMsg));

      if (head && head.length) consumeFrames(head);
    });

    req.end();
  });
}

function makeController() {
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

function createEdgeSpeech({
  fetchVoices = defaultFetchVoices,
  synthesizeWs = defaultSynthesizeWs,
  timeoutMs = 15000,
  now = () => Date.now() / 1000,
} = {}) {
  let clockSkewSec = 0;
  let voicesMap = null;
  let voicesList = null;
  const activeRequests = new Map();
  let activeListing = null;

  function adjustSkew(serverDate) {
    if (!serverDate) return;
    const parsed = Date.parse(serverDate);
    if (!Number.isFinite(parsed)) return;
    clockSkewSec = parsed / 1000 - now();
  }

  function cancelAll() {
    if (activeListing) {
      activeListing.controller.abort();
      activeListing = null;
    }
    for (const entry of activeRequests.values()) {
      entry.controller.abort();
    }
    activeRequests.clear();
  }

  async function listVoices() {
    if (voicesList && voicesList.length) return voicesList;
    if (activeListing) activeListing.controller.abort();
    const entry = { controller: makeController(), timedOut: false };
    activeListing = entry;
    const timer = setTimeout(() => {
      entry.timedOut = true;
      entry.controller.abort();
    }, timeoutMs);
    try {
      const res = await fetchVoices(entry.controller.signal);
      if (activeListing !== entry || entry.controller.signal.aborted)
        throw new Error('免费语音列表请求已取消。');
      if (res.serverDate) adjustSkew(res.serverDate);
      if (res.status !== 200)
        throw new Error('无法获取免费神经语音列表，请检查网络后重试。');
      let raw;
      try {
        raw = JSON.parse(res.bytes.toString('utf8'));
      } catch {
        throw new Error('免费语音列表格式不正确。');
      }
      if (!Array.isArray(raw)) throw new Error('免费语音列表格式不正确。');

      const map = new Map();
      for (const item of raw) {
        if (
          !item ||
          typeof item.Locale !== 'string' ||
          !/^zh-[A-Z]{2}$/i.test(item.Locale) ||
          typeof item.ShortName !== 'string' ||
          !VOICE_PATTERN.test(item.ShortName)
        )
          continue;
        const meta = VOICE_DESC[item.ShortName];
        const fallbackName = item.ShortName.replace(
          /^zh-[A-Z]{2}-/,
          ''
        ).replace(/Neural$/, '');
        map.set(item.ShortName, {
          id: item.ShortName,
          name: meta ? meta.label : fallbackName,
          desc: meta
            ? meta.desc
            : `${item.Gender === 'Male' ? '男声' : '女声'} · ${item.Locale}`,
          gender: item.Gender || '',
          locale: item.Locale,
          provider: 'edge',
        });
      }
      if (!map.size) throw new Error('未找到可用的中文免费神经语音。');
      const sorted = Array.from(map.values()).sort((a, b) => {
        const ia = VOICE_PRIORITY.indexOf(a.id);
        const ib = VOICE_PRIORITY.indexOf(b.id);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.id.localeCompare(b.id);
      });
      voicesMap = map;
      voicesList = sorted;
      return sorted;
    } catch (error) {
      if (entry.timedOut) throw new Error('获取免费语音列表超时，请重试。');
      if (error.message && error.message.includes('免费语音')) throw error;
      throw new Error('无法连接免费神经语音服务，请检查网络或切换本机音色。');
    } finally {
      clearTimeout(timer);
      if (activeListing === entry) activeListing = null;
    }
  }

  async function runSynthesis(entry, voice, text, rate) {
    const speed = Math.round((rate - 1) * 100);
    const cleaned = Array.from(text)
      .filter(c => c.charCodeAt(0) >= 32 || '\t\n\r'.includes(c))
      .join('');
    const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${
      voice.locale
    }'><voice name='${voice.id}'><prosody pitch='+0Hz' rate='${
      speed >= 0 ? '+' : ''
    }${speed}%' volume='+0%'>${xmlEscape(cleaned)}</prosody></voice></speak>`;

    const buildRequest = () => {
      const secMsGec = generateSecMsGecV2(now() + clockSkewSec);
      const connId = crypto.randomBytes(16).toString('hex');
      const muid = crypto.randomBytes(16).toString('hex').toUpperCase();
      return {
        url: `wss://${BASE_URL}/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}&ConnectionId=${connId}`,
        headers: {
          Pragma: 'no-cache',
          'Cache-Control': 'no-cache',
          Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
          'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR_VERSION}.0.0.0`,
          'Accept-Encoding': 'gzip, deflate, br',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          Cookie: `muid=${muid};`,
        },
        ssml,
        signal: entry.controller.signal,
      };
    };

    try {
      return await synthesizeWs(buildRequest());
    } catch (error) {
      if (
        error &&
        error.statusCode === 403 &&
        error.serverDate &&
        !entry.controller.signal.aborted
      ) {
        adjustSkew(error.serverDate);
        return await synthesizeWs(buildRequest());
      }
      throw error;
    }
  }

  async function synthesize(id, voiceId, text, rate) {
    if (
      typeof id !== 'string' ||
      id.length > 64 ||
      typeof voiceId !== 'string' ||
      !VOICE_PATTERN.test(voiceId) ||
      typeof text !== 'string' ||
      !text.trim() ||
      Array.from(text).length > 200 ||
      ![0.8, 1, 1.25, 1.5, 2].includes(rate)
    )
      throw new Error('免费语音参数或朗读片段无效。');

    if (!voicesMap) await listVoices();
    const voice = voicesMap.get(voiceId);
    if (!voice) throw new Error('未找到所选免费音色，请重新选择。');

    if (activeRequests.has(id)) {
      activeRequests.get(id).controller.abort();
    }
    const entry = { id, controller: makeController(), timedOut: false };
    activeRequests.set(id, entry);
    const timer = setTimeout(() => {
      entry.timedOut = true;
      entry.controller.abort();
    }, timeoutMs);

    try {
      const bytes = await runSynthesis(entry, voice, text, rate);
      if (activeRequests.get(id) !== entry || entry.controller.signal.aborted)
        throw new Error('免费语音请求已取消。');
      if (!bytes || !bytes.length)
        throw new Error('免费语音服务未返回音频，请重试。');
      return new Uint8Array(bytes);
    } catch (error) {
      if (entry.timedOut) throw new Error('免费语音请求超时，请重试。');
      if (entry.controller.signal.aborted || activeRequests.get(id) !== entry)
        throw new Error('免费语音请求已取消。');
      if (error.message && error.message.startsWith('免费语音')) throw error;
      throw new Error('免费神经语音暂不可用，请重试或切换本机音色。');
    } finally {
      clearTimeout(timer);
      if (activeRequests.get(id) === entry) activeRequests.delete(id);
    }
  }

  return {
    listVoices,
    synthesize,
    cancel(id) {
      const entry = activeRequests.get(id);
      if (entry) entry.controller.abort();
    },
    disable: cancelAll,
  };
}

module.exports = { createEdgeSpeech, generateSecMsGecV2, SAMPLE };
