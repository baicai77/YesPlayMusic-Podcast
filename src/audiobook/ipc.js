import { app, dialog, ipcMain } from 'electron';
import path from 'path';
import { createLibrary } from './library';
import { createAzureSpeech, SAMPLE } from './azureSpeech';
import { createEdgeSpeech } from './edgeSpeech';

export function registerAudiobook(window) {
  let library;
  const online = createAzureSpeech();
  const edge = createEdgeSpeech();
  const allowed = new Set([
    'list',
    'open',
    'directory',
    'window',
    'rebuild',
    'remove',
    'speech',
    'peekSpeech',
    'speechPage',
    'markSpeech',
  ]);
  const origin = new URL(
    process.env.WEBPACK_DEV_SERVER_URL || 'http://localhost:27232'
  ).origin;
  ipcMain.handle('audiobook', async (event, operation, ...args) => {
    const frame = event.senderFrame;
    if (
      event.sender !== window.webContents ||
      !frame ||
      frame.parent ||
      new URL(frame.url).origin !== origin
    )
      throw new Error('当前页面不能访问听书书架');
    if (!library)
      library = createLibrary(path.join(app.getPath('userData'), 'audiobook'));
    if (operation === 'edgeVoices') return edge.listVoices();
    if (operation === 'edgeCancel') return edge.cancel(args[0]);
    if (operation === 'edgeSpeak') {
      const [id, voice, rate, context] = args;
      const text =
        context === 'preview'
          ? SAMPLE
          : library.speechText(
              context && context.book,
              context && context.ticket
            );
      return edge.synthesize(id, voice, text, rate);
    }
    if (operation === 'edgePrefetch') {
      const [id, voice, rate, context] = args;
      const text = library.peekText(
        context && context.book,
        context && context.start
      );
      return edge.synthesize(id, voice, text, rate);
    }
    if (operation === 'onlineEnable') return online.enable(...args);
    if (operation === 'onlineDisable') return online.disable();
    if (operation === 'onlineCancel') return online.cancel(args[0]);
    if (operation === 'onlineSpeak') {
      const [id, voice, rate, context] = args;
      const text =
        context === 'preview'
          ? SAMPLE
          : library.speechText(
              context && context.book,
              context && context.ticket
            );
      return online.synthesize(id, voice, text, rate);
    }
    if (operation === 'choose' || operation === 'relocate') {
      const [id, suggested] = args;
      const result = await dialog.showOpenDialog(window, {
        title: operation === 'relocate' ? '重新定位 TXT 原书' : '导入 TXT',
        properties: ['openFile'],
        filters: [{ name: 'TXT 文本', extensions: ['txt'] }],
        defaultPath:
          typeof suggested === 'string' && path.isAbsolute(suggested)
            ? suggested
            : undefined,
      });
      if (result.canceled) return null;
      return operation === 'choose'
        ? library.add(result.filePaths[0])
        : library.relocate(id, result.filePaths[0]);
    }
    if (allowed.has(operation)) return library[operation](...args);
    throw new Error('不支持的听书操作');
  });
  let quitting = false;
  const flush = event => {
    if (!library || quitting) return;
    event.preventDefault();
    quitting = true;
    online.disable();
    edge.disable();
    window.webContents.send('stopAudiobookForQuit');
    library.flush().finally(() => app.quit());
  };
  app.on('before-quit', flush);
  window.once('closed', () => {
    online.disable();
    edge.disable();
    app.removeListener('before-quit', flush);
    ipcMain.removeHandler('audiobook');
  });
}
