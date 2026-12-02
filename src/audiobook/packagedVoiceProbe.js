import { app, BrowserWindow } from 'electron';
import { appendFileSync, mkdirSync } from 'fs';
import { dirname, isAbsolute } from 'path';

// Serialized into an isolated renderer; do not close over main-process state.
async function runProbe() {
  const synth = window.speechSynthesis;
  const events = [];
  const record = (type, detail = {}) =>
    events.push({ type, time: Date.now(), ...detail });
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  try {
    if (!synth) throw new Error('speechSynthesis unavailable');
    const list = () =>
      synth.getVoices().map(({ voiceURI, name, lang, localService }) => ({
        voiceURI,
        name,
        lang,
        localService,
      }));
    const changed = () => record('voiceschanged', { count: list().length });
    synth.addEventListener('voiceschanged', changed);
    record('initial-voices', { voices: list() });
    const chineseLocal = () =>
      synth.getVoices().find(v => /^zh(?:-|$)/i.test(v.lang) && v.localService);
    for (let i = 0; i < 40 && !chineseLocal(); i++) await wait(250);
    await wait(500);
    synth.removeEventListener('voiceschanged', changed);
    const voice = chineseLocal();
    record('final-voices', { voices: list() });
    if (!voice) throw new Error('No local Chinese voice after enumeration');
    record('selected', { voiceURI: voice.voiceURI, lang: voice.lang });

    const speak = (segment, text, cancelAfterStart = false) =>
      new Promise((resolve, reject) => {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        let cancelTimer;
        let cancelled = false;
        const finish = error => {
          clearTimeout(timeout);
          clearTimeout(cancelTimer);
          utterance.onstart = utterance.onend = utterance.onerror = null;
          if (error) reject(error);
          else resolve();
        };
        const timeout = setTimeout(
          () => finish(new Error(`Speech timeout at ${segment}`)),
          15000
        );
        utterance.onstart = () => {
          record('start', { segment });
          if (cancelAfterStart) {
            cancelTimer = setTimeout(async () => {
              cancelled = true;
              record('cancel', { segment });
              synth.cancel();
              await wait(1500);
              const speaking = synth.speaking;
              const pending = synth.pending;
              record('after-cancel', { speaking, pending });
              finish(
                speaking || pending ? new Error('Speech still active') : null
              );
            }, 900);
          }
        };
        utterance.onend = () => {
          record('end', { segment });
          if (!cancelled) {
            finish(
              cancelAfterStart ? new Error('Ended before cancellation') : null
            );
          }
        };
        utterance.onerror = e => {
          record('error', { segment, reason: e.error });
          if (!cancelled)
            finish(new Error(`Speech failed at ${segment}: ${e.error}`));
        };
        synth.speak(utterance);
      });

    await wait(2000);
    for (let i = 1; i <= 20; i++) {
      await speak(i, `第${i}段。山脚的小站亮起一盏灯。`);
    }
    await wait(1600);
    await speak(
      21,
      '邮差沿着河堤走向村口，远处的风车慢慢转动。'.repeat(6),
      true
    );
    await speak(22, '取消后再次朗读，测试结束。');
    await wait(1500);
    return { ok: true, events };
  } catch (e) {
    return { ok: false, error: e.message, events };
  } finally {
    if (synth) synth.cancel();
  }
}

export function maybeRunPackagedVoiceProbe() {
  const prefix = '--audiobook-voice-probe=';
  const arg = process.argv.find(value => value.startsWith(prefix));
  if (!app.isPackaged || process.platform !== 'win32' || !arg) return false;
  const report = arg.slice(prefix.length);
  if (!isAbsolute(report)) {
    app.exit(2);
    return true;
  }
  mkdirSync(dirname(report), { recursive: true });
  app.setPath('userData', dirname(report));
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        title: 'YesPlayMusic — offline voice probe',
        webPreferences: {
          partition: 'audiobook-voice-probe',
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          backgroundThrottling: false,
        },
      });
      const session = win.webContents.session;
      const requests = [];
      session.webRequest.onBeforeRequest(
        { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
        (details, cb) => {
          requests.push(new URL(details.url).protocol);
          cb({ cancel: true });
        }
      );
      let timer;
      const run = async () => {
        await win.loadURL('data:text/html,<title>Offline voice probe</title>');
        session.enableNetworkEmulation({ offline: true });
        return win.webContents.executeJavaScript(
          `(${runProbe.toString()})()`,
          true
        );
      };
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Probe timed out')), 120000);
      });
      const result = await Promise.race([run(), deadline])
        .catch(error => ({ ok: false, error: error.message }))
        .finally(() => clearTimeout(timer));
      appendFileSync(
        report,
        JSON.stringify(
          {
            ...result,
            electron: process.versions.electron,
            network: 'renderer offline + webRequest deny HTTP(S)/WS(S)',
            blockedProtocols: requests,
          },
          null,
          2
        ) + '\n',
        { flag: 'wx' }
      );
      app.exit(result.ok ? 0 : 1);
    })
    .catch(error => {
      console.error(error);
      app.exit(1);
    });
  return true;
}
