import { getAlbum } from '@/api/album';
import { getArtist } from '@/api/artist';
import { trackScrobble, trackUpdateNowPlaying } from '@/api/lastfm';
import { fmTrash, personalFM } from '@/api/others';
import { getPlaylistDetail, intelligencePlaylist } from '@/api/playlist';
import { getLyric, getMP3, getTrackDetail, scrobble } from '@/api/track';
import store from '@/store';
import { isAccountLoggedIn } from '@/utils/auth';
import { cacheTrackSource, getTrackSource } from '@/utils/db';
import { isCreateMpris, isCreateTray } from '@/utils/platform';
import { Howl, Howler } from 'howler';
import shuffle from 'lodash/shuffle';
import { decode as base642Buffer } from '@/utils/base64';
import { createSession } from '../audiobook/session';
import { createLocalSpeech } from '../audiobook/localSpeech';
import { addOnlinePlayback } from '../audiobook/onlinePlayback';

function savedVoiceFavorites() {
  try {
    const value = JSON.parse(localStorage.getItem('audiobook.favorites'));
    return Array.isArray(value) ? value.filter(v => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

const PLAY_PAUSE_FADE_DURATION = 200;

const INDEX_IN_PLAY_NEXT = -1;

/**
 * @readonly
 * @enum {string}
 */
const UNPLAYABLE_CONDITION = {
  PLAY_NEXT_TRACK: 'playNextTrack',
  PLAY_PREV_TRACK: 'playPrevTrack',
};

const electron =
  process.env.IS_ELECTRON === true ? window.require('electron') : null;
const ipcRenderer =
  process.env.IS_ELECTRON === true ? electron.ipcRenderer : null;
const delay = ms =>
  new Promise(resolve => {
    setTimeout(() => {
      resolve('');
    }, ms);
  });
const excludeSaveKeys = [
  '_playing',
  '_personalFMLoading',
  '_personalFMNextLoading',
  'audiobookState',
  '_mediaIntent',
  '_parkedAudio',
];

function setTitle(track) {
  document.title = track
    ? `${track.name} · ${track.ar[0].name} - YesPlayMusic`
    : 'YesPlayMusic';
  if (isCreateTray) {
    ipcRenderer?.send('updateTrayTooltip', document.title);
  }
  store.commit('updateTitle', document.title);
}

function setTrayLikeState(isLiked) {
  if (isCreateTray) {
    ipcRenderer?.send('updateTrayLikeState', isLiked);
  }
}

export default class {
  constructor() {
    // 播放器状态
    this._playing = false; // 是否正在播放中
    this._progress = 0; // 当前播放歌曲的进度
    this._enabled = false; // 是否启用Player
    this._repeatMode = 'off'; // off | on | one
    this._shuffle = false; // true | false
    this._reversed = false;
    this._volume = 1; // 0 to 1
    this._volumeBeforeMuted = 1; // 用于保存静音前的音量
    this._personalFMLoading = false; // 是否正在私人FM中加载新的track
    this._personalFMNextLoading = false; // 是否正在缓存私人FM的下一首歌曲

    // 播放信息
    this._list = []; // 播放列表
    this._current = 0; // 当前播放歌曲在播放列表里的index
    this._shuffledList = []; // 被随机打乱的播放列表，随机播放模式下会使用此播放列表
    this._shuffledCurrent = 0; // 当前播放歌曲在随机列表里面的index
    this._playlistSource = { type: 'album', id: 123 }; // 当前播放列表的信息
    this._currentTrack = { id: 86827685 }; // 当前播放歌曲的详细信息
    this._playNextList = []; // 当这个list不为空时，会优先播放这个list的歌
    this._isPersonalFM = false; // 是否是私人FM模式
    this._personalFMTrack = { id: 0 }; // 私人FM当前歌曲
    this._personalFMNextTrack = {
      id: 0,
    }; // 私人FM下一首歌曲信息（为了快速加载下一首）
    this._playbackRate =
      Number(localStorage.getItem('playerPlaybackRate')) || 1.0;
    this._lastXyzProgressSync = 0;

    /**
     * The blob records for cleanup.
     *
     * @private
     * @type {string[]}
     */
    this.createdBlobRecords = [];

    // howler (https://github.com/goldfire/howler.js)
    this._howler = null;
    Object.defineProperty(this, '_howler', {
      enumerable: false,
    });

    if (ipcRenderer && process.platform === 'win32') {
      const request = (operation, ...args) =>
        ipcRenderer.invoke('audiobook', operation, ...args);
      const session = createSession({
        request,
        engine: addOnlinePlayback(
          createLocalSpeech(
            window.speechSynthesis,
            window.SpeechSynthesisUtterance
          ),
          request
        ),
        claim: () => {
          const resume = this._howler?.playing();
          this._yieldToAudiobook();
          const intent = this._mediaIntent;
          return () => {
            if (resume && intent === this._mediaIntent) this.play();
          };
        },
        changed: state => this._updateBookMedia(state),
        preferences: {
          rate: Number(localStorage.getItem('audiobook.rate')),
          provider: localStorage.getItem('audiobook.provider') || 'edge',
          voice: localStorage.getItem('audiobook.voice'),
          favorites: savedVoiceFavorites(),
          save: values => {
            localStorage.setItem('audiobook.rate', values.rate);
            if (values.provider)
              localStorage.setItem('audiobook.provider', values.provider);
            if (values.voice)
              localStorage.setItem('audiobook.voice', values.voice);
            localStorage.setItem(
              'audiobook.favorites',
              JSON.stringify(values.favorites)
            );
          },
        },
      });
      Object.defineProperty(this, 'audiobook', { value: session });
      this.audiobookState = session.state;
      const stop = () => {
        if (session.state.active) session.leave();
      };
      ipcRenderer.on('stopAudiobookForQuit', stop);
      window.addEventListener('beforeunload', stop);
    }
    // init
    this._init();

    window.yesplaymusic = {};
    window.yesplaymusic.player = this;
  }

  get repeatMode() {
    return this._repeatMode;
  }
  set repeatMode(mode) {
    if (this._isPersonalFM) return;
    if (!['off', 'on', 'one'].includes(mode)) {
      console.warn("repeatMode: invalid args, must be 'on' | 'off' | 'one'");
      return;
    }
    this._repeatMode = mode;
  }
  get shuffle() {
    return this._shuffle;
  }
  set shuffle(shuffle) {
    if (this._isPersonalFM) return;
    if (shuffle !== true && shuffle !== false) {
      console.warn('shuffle: invalid args, must be Boolean');
      return;
    }
    this._shuffle = shuffle;
    if (shuffle) {
      this._shuffleTheList();
    }
    // 同步当前歌曲在列表中的下标
    this.current = this.list.indexOf(this.currentTrackID);
  }
  get reversed() {
    return this._reversed;
  }
  set reversed(reversed) {
    if (this._isPersonalFM) return;
    if (reversed !== true && reversed !== false) {
      console.warn('reversed: invalid args, must be Boolean');
      return;
    }
    console.log('changing reversed to:', reversed);
    this._reversed = reversed;
  }
  get volume() {
    return this._volume;
  }
  set volume(volume) {
    this._volume = volume;
    this._howler?.volume(volume);
  }
  get list() {
    return this.shuffle ? this._shuffledList : this._list;
  }
  set list(list) {
    this._list = list;
  }
  get current() {
    return this.shuffle ? this._shuffledCurrent : this._current;
  }
  set current(current) {
    if (this.shuffle) {
      this._shuffledCurrent = current;
    } else {
      this._current = current;
    }
  }
  get enabled() {
    return this._enabled;
  }
  get playing() {
    return this._playing;
  }
  get currentTrack() {
    return this._currentTrack;
  }
  get currentTrackID() {
    return this._currentTrack?.id ?? 0;
  }
  get playlistSource() {
    return this._playlistSource;
  }
  get playNextList() {
    return this._playNextList;
  }
  get isPersonalFM() {
    return this._isPersonalFM;
  }
  get personalFMTrack() {
    return this._personalFMTrack;
  }
  get currentTrackDuration() {
    if (this._currentTrack.localPodcast) {
      return Math.max(1, Math.ceil((this._currentTrack.dt || 0) / 1000));
    }
    const trackDuration = this._currentTrack.dt || 1000;
    let duration = ~~(trackDuration / 1000);
    return duration > 1 ? duration - 1 : duration;
  }
  get progress() {
    return this._progress;
  }
  set progress(value) {
    if (this._howler) {
      this._howler.seek(value);
      if (isCreateMpris) {
        ipcRenderer?.send('seeked', this._howler.seek());
      }
    }
  }
  get isCurrentTrackLiked() {
    return store.state.liked.songs.includes(this.currentTrack.id);
  }
  get playbackRate() {
    return this._playbackRate || 1.0;
  }
  set playbackRate(val) {
    if (![0.8, 1, 1.25, 1.5, 1.75, 2].includes(val)) return;
    this._playbackRate = val;
    if (this._howler) {
      this._howler.rate(this.isPodcast ? val : 1);
    }
    localStorage.setItem('playerPlaybackRate', val);
  }
  get isPodcast() {
    return (
      this._currentTrack?.isPodcast ||
      String(this._currentTrack?.id || '').startsWith('xyz_')
    );
  }
  skipSeconds(delta) {
    const target = Math.max(
      0,
      Math.min(this.currentTrackDuration, (this._progress || 0) + delta)
    );
    this.progress = target;
  }

  _init() {
    this._loadSelfFromLocalStorage();
    this._howler?.volume(this.volume);

    if (this._enabled) {
      // 恢复当前播放歌曲
      this._replaceCurrentTrack(this.currentTrackID, false).then(replaced => {
        if (!replaced) return;
        this._howler?.seek(localStorage.getItem('playerCurrentTrackTime') ?? 0);
      }); // update audio source and init howler
    }
    this._initMediaSession();

    this._setIntervals();

    // 初始化私人FM
    if (
      this._personalFMTrack.id === 0 ||
      this._personalFMNextTrack.id === 0 ||
      this._personalFMTrack.id === this._personalFMNextTrack.id
    ) {
      personalFM().then(result => {
        this._personalFMTrack = result.data[0];
        this._personalFMNextTrack = result.data[1];
        return this._personalFMTrack;
      });
    }
  }
  _yieldToAudiobook() {
    this._mediaIntent = (this._mediaIntent || 0) + 1;
    this._trackRequest = (this._trackRequest || 0) + 1;
    this._parkedAudio = this._howler;
    this._syncPodcastProgress();
    this._howler?.off('fade');
    this._howler?.off('play');
    this._howler?.pause();
    this._setPlaying(false);
    this._pauseDiscordPresence(this._currentTrack);
  }
  _claimMusic() {
    this._mediaIntent = (this._mediaIntent || 0) + 1;
    if (this.audiobookState?.active || this.audiobookState?.preview)
      this.audiobook.leave();
    return this._mediaIntent;
  }
  _updateBookMedia(state) {
    if (navigator.mediaSession) {
      if (state.active) {
        navigator.mediaSession.metadata = new window.MediaMetadata({
          title: state.book?.name || '听书',
          artist: state.segment?.title || '',
        });
        navigator.mediaSession.playbackState =
          state.phase === 'playing' ? 'playing' : 'paused';
        navigator.mediaSession.setPositionState?.();
      } else {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
      }
    }
    if (isCreateTray)
      ipcRenderer?.send(
        'updateTrayPlayState',
        state.phase === 'playing' || state.preview
      );
  }
  mediaCommand(command) {
    if (this.audiobookState?.preview && !this.audiobookState.active) {
      if (command === 'pause' || command === 'toggle')
        return this.audiobook.pause();
      this.audiobook.leave();
    }
    if (this.audiobookState?.active) {
      if (command === 'next' || command === 'previous')
        return this.audiobook.jump(command === 'next' ? 1 : -1);
      return this.audiobook[command]();
    }
    if (command === 'next') return this._playNextTrack(this.isPersonalFM);
    if (command === 'previous') return this.playPrevTrack();
    if (command === 'toggle') return this.playOrPause();
    return this[command]();
  }
  _setPlaying(isPlaying) {
    this._playing = isPlaying;
    if (isCreateTray) {
      ipcRenderer?.send('updateTrayPlayState', this._playing);
    }
  }
  _setIntervals() {
    // 同步播放进度
    // TODO: 如果 _progress 在别的地方被改变了，
    // 这个定时器会覆盖之前改变的值，是bug
    setInterval(() => {
      if (this._howler === null) return;
      this._progress = this._howler.seek();
      localStorage.setItem('playerCurrentTrackTime', this._progress);
      if (isCreateMpris) {
        ipcRenderer?.send('playerCurrentTrackTime', this._progress);
      }
      // 小宇宙播客进度静默同步（每 15 秒上报一次）
      if (this.playing && this.isPodcast && this._currentTrack?.eid) {
        const now = Date.now();
        if (
          !this._lastXyzProgressSync ||
          now - this._lastXyzProgressSync > 15000
        ) {
          this._lastXyzProgressSync = now;
          this._syncPodcastProgress();
        }
      }
    }, 1000);
  }
  _getNextTrack() {
    const next = this._reversed ? this.current - 1 : this.current + 1;

    if (this._playNextList.length > 0) {
      let trackID = this._playNextList[0];
      return [trackID, INDEX_IN_PLAY_NEXT];
    }

    // 循环模式开启，则重新播放当前模式下的相对的下一首
    if (this.repeatMode === 'on') {
      if (this._reversed && this.current === 0) {
        // 倒序模式，当前歌曲是第一首，则重新播放列表最后一首
        return [this.list[this.list.length - 1], this.list.length - 1];
      } else if (this.list.length === this.current + 1) {
        // 正序模式，当前歌曲是最后一首，则重新播放第一首
        return [this.list[0], 0];
      }
    }

    // 返回 [trackID, index]
    return [this.list[next], next];
  }
  _getPrevTrack() {
    const next = this._reversed ? this.current + 1 : this.current - 1;

    // 循环模式开启，则重新播放当前模式下的相对的下一首
    if (this.repeatMode === 'on') {
      if (this._reversed && this.current === 0) {
        // 倒序模式，当前歌曲是最后一首，则重新播放列表第一首
        return [this.list[0], 0];
      } else if (this.list.length === this.current + 1) {
        // 正序模式，当前歌曲是第一首，则重新播放列表最后一首
        return [this.list[this.list.length - 1], this.list.length - 1];
      }
    }

    // 返回 [trackID, index]
    return [this.list[next], next];
  }
  async _shuffleTheList(firstTrackID = this.currentTrackID) {
    let list = this._list.filter(tid => tid !== firstTrackID);
    if (firstTrackID === 'first') list = this._list;
    this._shuffledList = shuffle(list);
    if (firstTrackID !== 'first') this._shuffledList.unshift(firstTrackID);
  }
  async _scrobble(track, time, completed = false) {
    if (track?.isPodcast) return;
    console.debug(
      `[debug][Player.js] scrobble track 👉 ${track.name} by ${track.ar[0].name} 👉 time:${time} completed: ${completed}`
    );
    const trackDuration = ~~(track.dt / 1000);
    time = completed ? trackDuration : ~~time;

    // 一次播放只上报一次：歌曲自然播完时会先走 _nextTrackCallback，
    // 紧接着切歌又会走 _replaceCurrentTrack，两边都会调用到这里。
    // 没有真正播放过的歌曲 (时长为 0) 也不需要上报。
    const howler = this._howler;
    if (howler?._scrobbled || time < 1) return;
    if (howler) howler._scrobbled = true;

    scrobble({
      id: track.id,
      sourceid: this.playlistSource.id,
      time,
    }).catch(error => {
      console.debug('[debug][Player.js] scrobble failed', error);
    });
    if (
      store.state.lastfm.key !== undefined &&
      (time >= trackDuration / 2 || time >= 240)
    ) {
      const timestamp = ~~(new Date().getTime() / 1000) - time;
      trackScrobble({
        artist: track.ar[0].name,
        track: track.name,
        timestamp,
        album: track.al.name,
        trackNumber: track.no,
        duration: trackDuration,
      });
    }
  }
  _playAudioSource(source, autoplay = true) {
    if (this.audiobookState?.active) return;
    this._parkedAudio = null;
    Howler.unload();
    this._howler = new Howl({
      src: [source],
      html5: true,
      preload: true,
      format: ['mp3', 'flac', 'm4a', 'aac', 'ogg', 'wav'],
      onend: () => {
        if (
          this._howler !== audio ||
          this.audiobookState?.active ||
          this._parkedAudio === audio
        )
          return;
        this._syncPodcastProgress();
        this._nextTrackCallback();
      },
    });
    const audio = this._howler;
    this._howler._xyzEid = this._currentTrack?.eid;
    this._howler.rate(this.isPodcast ? this.playbackRate : 1);
    if (this._currentTrack?.eid) {
      const track = this._currentTrack;
      const local = localStorage.getItem(`xyz_progress_${track.eid}`);
      const resume =
        Number(
          track._preferCloudProgress
            ? track.playbackProgress
            : local ?? track.playbackProgress
        ) || 0;
      delete track._preferCloudProgress;
      audio.once('load', () => {
        if (this._howler !== audio || this._currentTrack !== track) return;
        const duration = audio.duration();
        if (track.localPodcast && Number.isFinite(duration) && duration > 0) {
          track.dt = duration * 1000;
          track.duration = duration;
        }
        audio.seek(resume > 0 && resume < duration - 5 ? resume : 0);
      });
    }
    this._howler.on('loaderror', (_, errCode) => {
      if (
        this._howler !== audio ||
        this.audiobookState?.active ||
        this._parkedAudio === audio
      )
        return;
      // https://developer.mozilla.org/en-US/docs/Web/API/MediaError/code
      // code 3: MEDIA_ERR_DECODE
      if (errCode === 3) {
        this._playNextTrack(this._isPersonalFM);
      } else if (errCode === 4) {
        // code 4: MEDIA_ERR_SRC_NOT_SUPPORTED
        store.dispatch('showToast', `无法播放: 不支持的音频格式`);
        this._playNextTrack(this._isPersonalFM);
      } else {
        const t = this.progress;
        this._replaceCurrentTrackAudio(this.currentTrack, false, false).then(
          replaced => {
            // 如果 replaced 为 false，代表当前的 track 已经不是这里想要替换的track
            // 此时则不修改当前的歌曲进度
            if (replaced) {
              this._howler?.seek(t);
              this.play();
            }
          }
        );
      }
    });
    if (autoplay) {
      this.play();
      if (this._currentTrack.name) {
        setTitle(this._currentTrack);
      }
      setTrayLikeState(store.state.liked.songs.includes(this.currentTrack.id));
    }
    this.setOutputDevice();
  }
  _getAudioSourceBlobURL(data) {
    // Create a new object URL.
    const source = URL.createObjectURL(new Blob([data]));

    // Clean up the previous object URLs since we've created a new one.
    // Revoke object URLs can release the memory taken by a Blob,
    // which occupied a large proportion of memory.
    for (const url in this.createdBlobRecords) {
      URL.revokeObjectURL(url);
    }

    // Then, we replace the createBlobRecords with new one with
    // our newly created object URL.
    this.createdBlobRecords = [source];

    return source;
  }
  _getAudioSourceFromCache(id) {
    return getTrackSource(id).then(t => {
      if (!t) return null;
      return this._getAudioSourceBlobURL(t.source);
    });
  }
  _getAudioSourceFromNetease(track) {
    if (isAccountLoggedIn()) {
      return getMP3(track.id).then(result => {
        if (!result.data[0]) return null;
        if (!result.data[0].url) return null;
        if (result.data[0].freeTrialInfo !== null) return null; // 跳过只能试听的歌曲
        const source = result.data[0].url.replace(/^http:/, 'https:');
        if (store.state.settings.automaticallyCacheSongs) {
          cacheTrackSource(track, source, result.data[0].br);
        }
        return source;
      });
    } else {
      return new Promise(resolve => {
        resolve(`https://music.163.com/song/media/outer/url?id=${track.id}`);
      });
    }
  }
  async _getAudioSourceFromUnblockMusic(track) {
    console.debug(`[debug][Player.js] _getAudioSourceFromUnblockMusic`);

    if (
      process.env.IS_ELECTRON !== true ||
      store.state.settings.enableUnblockNeteaseMusic === false
    ) {
      return null;
    }

    /**
     *
     * @param {string=} searchMode
     * @returns {import("@unblockneteasemusic/rust-napi").SearchMode}
     */
    const determineSearchMode = searchMode => {
      /**
       * FastFirst = 0
       * OrderFirst = 1
       */
      switch (searchMode) {
        case 'fast-first':
          return 0;
        case 'order-first':
          return 1;
        default:
          return 0;
      }
    };

    const retrieveSongInfo = await ipcRenderer.invoke(
      'unblock-music',
      store.state.settings.unmSource,
      track,
      {
        enableFlac: store.state.settings.unmEnableFlac || null,
        proxyUri: store.state.settings.unmProxyUri || null,
        searchMode: determineSearchMode(store.state.settings.unmSearchMode),
        config: {
          'joox:cookie': store.state.settings.unmJooxCookie || null,
          'qq:cookie': store.state.settings.unmQQCookie || null,
          'ytdl:exe': store.state.settings.unmYtDlExe || null,
        },
      }
    );

    if (store.state.settings.automaticallyCacheSongs && retrieveSongInfo?.url) {
      // 对于来自 bilibili 的音源
      // retrieveSongInfo.url 是音频数据的base64编码
      // 其他音源为实际url
      const url =
        retrieveSongInfo.source === 'bilibili'
          ? `data:application/octet-stream;base64,${retrieveSongInfo.url}`
          : retrieveSongInfo.url;
      cacheTrackSource(track, url, 128000, `unm:${retrieveSongInfo.source}`);
    }

    if (!retrieveSongInfo) {
      return null;
    }

    if (retrieveSongInfo.source !== 'bilibili') {
      return retrieveSongInfo.url;
    }

    const buffer = base642Buffer(retrieveSongInfo.url);
    return this._getAudioSourceBlobURL(buffer);
  }
  _getAudioSource(track) {
    if (track.isPodcast || String(track.id).startsWith('xyz_') || track.url) {
      return Promise.resolve(track.url);
    }
    return this._getAudioSourceFromCache(String(track.id))
      .then(source => {
        return source ?? this._getAudioSourceFromNetease(track);
      })
      .then(source => {
        return source ?? this._getAudioSourceFromUnblockMusic(track);
      });
  }
  _replaceCurrentTrack(
    id,
    autoplay = true,
    ifUnplayableThen = UNPLAYABLE_CONDITION.PLAY_NEXT_TRACK
  ) {
    if (autoplay) this._claimMusic();
    const request = (this._trackRequest || 0) + 1;
    this._trackRequest = request;
    if (this._currentTrack?.id !== id) this._syncPodcastProgress();
    if (autoplay && this._currentTrack.name) {
      this._scrobble(this.currentTrack, this._howler?.seek());
    }
    if (String(id).startsWith('rss:')) {
      const { findPublicEpisode } = require('@/xyz/rss');
      const track =
        this._currentTrack?.id === id
          ? this._currentTrack
          : findPublicEpisode(id);
      if (!track) return Promise.resolve(false);
      this._currentTrack = track;
      this._updateMediaSessionMetaData(track);
      return this._replaceCurrentTrackAudio(
        track,
        autoplay,
        false,
        ifUnplayableThen
      );
    }
    if (String(id).startsWith('xyz_')) {
      if (this._currentTrack?.id === id && this._currentTrack?.url) {
        this._updateMediaSessionMetaData(this._currentTrack);
        return this._replaceCurrentTrackAudio(
          this._currentTrack,
          autoplay,
          false,
          ifUnplayableThen
        );
      }
      const eid = String(id).replace('xyz_', '');
      const { xyzService } = require('@/xyz/client');
      const { adaptEpisodeToTrack } = require('@/xyz/adapter');
      return xyzService.getEpisodeDetail(eid).then(res => {
        if (request !== this._trackRequest) return false;
        const epData = res?.data || res;
        const track = adaptEpisodeToTrack(epData?.episode || epData);
        if (!track) throw new Error('单集详情不可用');
        this._currentTrack = track;
        this._updateMediaSessionMetaData(track);
        return this._replaceCurrentTrackAudio(
          track,
          autoplay,
          false,
          ifUnplayableThen
        );
      });
    }
    return getTrackDetail(id).then(data => {
      if (request !== this._trackRequest) return false;
      const track = data.songs[0];
      this._currentTrack = track;
      this._updateMediaSessionMetaData(track);
      return this._replaceCurrentTrackAudio(
        track,
        autoplay,
        true,
        ifUnplayableThen
      );
    });
  }
  /**
   * @returns 是否成功加载音频，并使用加载完成的音频替换了howler实例
   */
  _replaceCurrentTrackAudio(
    track,
    autoplay,
    isCacheNextTrack,
    ifUnplayableThen = UNPLAYABLE_CONDITION.PLAY_NEXT_TRACK
  ) {
    const request = this._trackRequest;
    return this._getAudioSource(track).then(async source => {
      if (request !== this._trackRequest || this.audiobookState?.active)
        return false;
      if (track.eid) {
        const { xyzService, canSyncXyzProgress } = require('@/xyz/client');
        if (!track.localPodcast && canSyncXyzProgress()) {
          try {
            const { xyzList } = require('@/xyz/adapter');
            const response = await xyzService.getPlaybackProgress([track.eid]);
            const remote = xyzList(response).find(
              item => item.eid === track.eid
            );
            const localTime =
              Number(localStorage.getItem(`xyz_progress_time_${track.eid}`)) ||
              0;
            if (
              remote &&
              Number.isFinite(remote.progress) &&
              remote.progress >= 0 &&
              Date.parse(remote.playedAt) > localTime
            ) {
              track.playbackProgress = remote.progress;
              track._preferCloudProgress = true;
            }
          } catch {
            // A progress lookup must not block playback when the service is unavailable.
          }
        }
      }
      if (request !== this._trackRequest || track.id !== this.currentTrackID)
        return false;
      if (source) {
        let replaced = false;
        if (track.id === this.currentTrackID) {
          this._playAudioSource(source, autoplay);
          replaced = true;
        }
        if (isCacheNextTrack) {
          this._cacheNextTrack();
        }
        return replaced;
      } else {
        store.dispatch('showToast', `无法播放 ${track.name}`);
        switch (ifUnplayableThen) {
          case UNPLAYABLE_CONDITION.PLAY_NEXT_TRACK:
            this._playNextTrack(this.isPersonalFM);
            break;
          case UNPLAYABLE_CONDITION.PLAY_PREV_TRACK:
            this.playPrevTrack();
            break;
          default:
            store.dispatch(
              'showToast',
              `undefined Unplayable condition: ${ifUnplayableThen}`
            );
            break;
        }
        return false;
      }
    });
  }
  _cacheNextTrack() {
    let nextTrackID = this._isPersonalFM
      ? this._personalFMNextTrack?.id ?? 0
      : this._getNextTrack()[0];
    if (!nextTrackID) return;
    if (/^(xyz_|rss:)/.test(String(nextTrackID))) return;
    if (this._personalFMTrack.id == nextTrackID) return;
    getTrackDetail(nextTrackID).then(data => {
      let track = data.songs[0];
      this._getAudioSource(track);
    });
  }
  _loadSelfFromLocalStorage() {
    const player = JSON.parse(localStorage.getItem('player'));
    if (!player) return;
    for (const [key, value] of Object.entries(player)) {
      this[key] = value;
    }
  }
  _initMediaSession() {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('play', () => {
        this.mediaCommand('play');
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        this.mediaCommand('pause');
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        this.mediaCommand('previous');
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        this.mediaCommand('next');
      });
      navigator.mediaSession.setActionHandler('stop', () => {
        this.mediaCommand('pause');
      });
      navigator.mediaSession.setActionHandler('seekto', event => {
        if (this.audiobookState?.active) return;
        this.seek(event.seekTime);
        this._updateMediaSessionPositionState();
      });
      navigator.mediaSession.setActionHandler('seekbackward', event => {
        if (this.audiobookState?.active) return;
        this.seek(this.seek() - (event.seekOffset || 10));
        this._updateMediaSessionPositionState();
      });
      navigator.mediaSession.setActionHandler('seekforward', event => {
        if (this.audiobookState?.active) return;
        this.seek(this.seek() + (event.seekOffset || 10));
        this._updateMediaSessionPositionState();
      });
    }
  }
  _updateMediaSessionMetaData(track) {
    if ('mediaSession' in navigator === false) {
      return;
    }
    let artists = track.ar.map(a => a.name);
    const metadata = {
      title: track.name,
      artist: artists.join(','),
      album: track.al.name,
      artwork: [
        {
          src: track.al.picUrl + '?param=224y224',
          type: 'image/jpg',
          sizes: '224x224',
        },
        {
          src: track.al.picUrl + '?param=512y512',
          type: 'image/jpg',
          sizes: '512x512',
        },
      ],
      length: this.currentTrackDuration,
      trackId: this.current,
      url: '/trackid/' + track.id,
    };

    navigator.mediaSession.metadata = new window.MediaMetadata(metadata);
    if (isCreateMpris) {
      this._updateMprisState(track, metadata);
    }
  }
  // OSDLyrics 会检测 Mpris 状态并寻找对应歌词文件，所以要在更新 Mpris 状态之前保证歌词下载完成
  async _updateMprisState(track, metadata) {
    if (!store.state.settings.enableOsdlyricsSupport) {
      return ipcRenderer?.send('metadata', metadata);
    }

    let lyricContent = await getLyric(track.id);

    if (!lyricContent.lrc || !lyricContent.lrc.lyric) {
      return ipcRenderer?.send('metadata', metadata);
    }

    ipcRenderer.send('sendLyrics', {
      track,
      lyrics: lyricContent.lrc.lyric,
    });

    ipcRenderer.on('saveLyricFinished', () => {
      ipcRenderer?.send('metadata', metadata);
    });
  }
  _updateMediaSessionPositionState() {
    if (this.audiobookState?.active) return;
    if ('mediaSession' in navigator === false) {
      return;
    }
    if ('setPositionState' in navigator.mediaSession) {
      navigator.mediaSession.setPositionState({
        duration: ~~(this.currentTrack.dt / 1000),
        playbackRate: this.isPodcast ? this.playbackRate : 1,
        position: this.seek(),
      });
    }
  }
  _nextTrackCallback() {
    this._scrobble(this._currentTrack, 0, true);
    if (!this.isPersonalFM && this.repeatMode === 'one') {
      this._replaceCurrentTrack(this.currentTrackID);
    } else {
      this._playNextTrack(this.isPersonalFM);
    }
  }
  _loadPersonalFMNextTrack() {
    if (this._personalFMNextLoading) {
      return [false, undefined];
    }
    this._personalFMNextLoading = true;
    return personalFM()
      .then(result => {
        if (!result || !result.data) {
          this._personalFMNextTrack = undefined;
        } else {
          this._personalFMNextTrack = result.data[0];
          this._cacheNextTrack(); // cache next track
        }
        this._personalFMNextLoading = false;
        return [true, this._personalFMNextTrack];
      })
      .catch(() => {
        this._personalFMNextTrack = undefined;
        this._personalFMNextLoading = false;
        return [false, this._personalFMNextTrack];
      });
  }
  _playDiscordPresence(track, seekTime = 0) {
    if (
      process.env.IS_ELECTRON !== true ||
      store.state.settings.enableDiscordRichPresence === false
    ) {
      return null;
    }
    let copyTrack = { ...track };
    copyTrack.dt -= seekTime * 1000;
    ipcRenderer?.send('playDiscordPresence', copyTrack);
  }
  _pauseDiscordPresence(track) {
    if (
      process.env.IS_ELECTRON !== true ||
      store.state.settings.enableDiscordRichPresence === false
    ) {
      return null;
    }
    ipcRenderer?.send('pauseDiscordPresence', track);
  }
  _playNextTrack(isPersonal) {
    if (isPersonal) {
      this.playNextFMTrack();
    } else {
      this.playNextTrack();
    }
  }

  appendTrack(trackID) {
    this.list.append(trackID);
  }
  playNextTrack() {
    // TODO: 切换歌曲时增加加载中的状态
    const [trackID, index] = this._getNextTrack();
    if (trackID === undefined) {
      this._howler?.stop();
      this._setPlaying(false);
      return false;
    }
    let next = index;
    if (index === INDEX_IN_PLAY_NEXT) {
      this._playNextList.shift();
      next = this.current;
    }
    this.current = next;
    this._replaceCurrentTrack(trackID);
    return true;
  }
  async playNextFMTrack() {
    const intent = this._claimMusic();
    if (this._personalFMLoading) {
      return false;
    }

    this._isPersonalFM = true;
    if (!this._personalFMNextTrack) {
      this._personalFMLoading = true;
      let result = null;
      let retryCount = 5;
      for (; retryCount >= 0; retryCount--) {
        result = await personalFM().catch(() => null);
        if (intent !== this._mediaIntent) {
          this._personalFMLoading = false;
          return false;
        }
        if (!result) {
          this._personalFMLoading = false;
          store.dispatch('showToast', 'personal fm timeout');
          return false;
        }
        if (result.data?.length > 0) {
          break;
        } else if (retryCount > 0) {
          await delay(1000);
        }
      }
      this._personalFMLoading = false;

      if (retryCount < 0) {
        let content = '获取私人FM数据时重试次数过多，请手动切换下一首';
        store.dispatch('showToast', content);
        console.log(content);
        return false;
      }
      // 这里只能拿到一条数据
      this._personalFMTrack = result.data[0];
    } else {
      if (this._personalFMNextTrack.id === this._personalFMTrack.id) {
        return false;
      }
      this._personalFMTrack = this._personalFMNextTrack;
    }
    if (this._isPersonalFM) {
      this._replaceCurrentTrack(this._personalFMTrack.id);
    }
    this._loadPersonalFMNextTrack();
    return true;
  }
  playPrevTrack() {
    const [trackID, index] = this._getPrevTrack();
    if (trackID === undefined) return false;
    this.current = index;
    this._replaceCurrentTrack(
      trackID,
      true,
      UNPLAYABLE_CONDITION.PLAY_PREV_TRACK
    );
    return true;
  }
  saveSelfToLocalStorage() {
    let player = {};
    for (let [key, value] of Object.entries(this)) {
      if (excludeSaveKeys.includes(key)) continue;
      player[key] = value;
    }

    localStorage.setItem('player', JSON.stringify(player));
  }

  pause() {
    this._syncPodcastProgress();
    if (!this._howler?.playing()) return;
    const audio = this._howler;
    this._howler?.fade(this.volume, 0, PLAY_PAUSE_FADE_DURATION);

    this._howler?.once('fade', () => {
      if (this._howler !== audio || this.audiobookState?.active) return;
      audio.pause();
      this._setPlaying(false);
      setTitle(null);
      this._pauseDiscordPresence(this._currentTrack);
    });
  }
  play() {
    if (this.audiobookState?.active) return;
    if (this._howler?.playing()) return;
    const audio = this._howler;
    this._parkedAudio = null;

    this._howler?.play();

    this._howler?.once('play', () => {
      if (this._howler !== audio || this.audiobookState?.active) return;
      this._howler?.fade(0, this.volume, PLAY_PAUSE_FADE_DURATION);

      // 播放时确保开启player.
      // 避免因"忘记设置"导致在播放时播放器不显示的Bug
      this._enabled = true;
      this._setPlaying(true);
      if (this._currentTrack.name) {
        setTitle(this._currentTrack);
      }
      this._playDiscordPresence(this._currentTrack, this.seek());
      if (store.state.lastfm.key !== undefined) {
        trackUpdateNowPlaying({
          artist: this.currentTrack.ar[0].name,
          track: this.currentTrack.name,
          album: this.currentTrack.al.name,
          trackNumber: this.currentTrack.no,
          duration: ~~(this.currentTrack.dt / 1000),
        });
      }
    });
  }
  playOrPause() {
    if (this.audiobookState?.active) this._claimMusic();
    if (this._howler?.playing()) {
      this.pause();
    } else {
      this.play();
    }
  }
  seek(time = null, sendMpris = true) {
    if (isCreateMpris && sendMpris && time) {
      ipcRenderer?.send('seeked', time);
    }
    if (time !== null) {
      this._howler?.seek(time);
      if (this._playing)
        this._playDiscordPresence(this._currentTrack, this.seek(null, false));
    }
    return this._howler === null ? 0 : this._howler.seek();
  }
  mute() {
    if (this.volume === 0) {
      this.volume = this._volumeBeforeMuted;
    } else {
      this._volumeBeforeMuted = this.volume;
      this.volume = 0;
    }
  }
  setOutputDevice() {
    if (this._howler?._sounds.length <= 0 || !this._howler?._sounds[0]._node) {
      return;
    }
    this._howler?._sounds[0]._node.setSinkId(store.state.settings.outputDevice);
  }

  replacePlaylist(
    trackIDs,
    playlistSourceID,
    playlistSourceType,
    autoPlayTrackID = 'first'
  ) {
    this._isPersonalFM = false;
    this.list = trackIDs;
    this.current = 0;
    this._playlistSource = {
      type: playlistSourceType,
      id: playlistSourceID,
    };
    if (this.shuffle) this._shuffleTheList(autoPlayTrackID);
    if (autoPlayTrackID === 'first') {
      this._replaceCurrentTrack(this.list[0]);
    } else {
      this.current = this.list.indexOf(autoPlayTrackID);
      this._replaceCurrentTrack(autoPlayTrackID);
    }
  }
  playAlbumByID(id, trackID = 'first') {
    const intent = this._claimMusic();
    getAlbum(id).then(data => {
      if (intent !== this._mediaIntent) return;
      let trackIDs = data.songs.map(t => t.id);
      this.replacePlaylist(trackIDs, id, 'album', trackID);
    });
  }
  playPlaylistByID(id, trackID = 'first', noCache = false) {
    const intent = this._claimMusic();
    console.debug(
      `[debug][Player.js] playPlaylistByID 👉 id:${id} trackID:${trackID} noCache:${noCache}`
    );
    getPlaylistDetail(id, noCache).then(data => {
      if (intent !== this._mediaIntent) return;
      let trackIDs = data.playlist.trackIds.map(t => t.id);
      this.replacePlaylist(trackIDs, id, 'playlist', trackID);
    });
  }
  playArtistByID(id, trackID = 'first') {
    const intent = this._claimMusic();
    getArtist(id).then(data => {
      if (intent !== this._mediaIntent) return;
      let trackIDs = data.hotSongs.map(t => t.id);
      this.replacePlaylist(trackIDs, id, 'artist', trackID);
    });
  }
  playPodcastByID(pid, trackID = 'first') {
    const intent = this._claimMusic();
    const { xyzService } = require('@/xyz/client');
    const { adaptEpisodeToTrack } = require('@/xyz/adapter');
    xyzService.getEpisodeList({ pid, limit: 100, order: 'desc' }).then(res => {
      if (intent !== this._mediaIntent) return;
      const episodes = res?.data || res || [];
      const adaptedTracks = episodes.map(item => adaptEpisodeToTrack(item));
      const trackIDs = adaptedTracks.map(t => t.id);
      this.replacePlaylist(trackIDs, pid, 'podcast', trackID);
    });
  }
  async playPodcastEpisode(episode, playlist = []) {
    if (!episode?.eid) throw new Error('无效的播客单集');
    this._syncPodcastProgress();
    this._isPersonalFM = false;
    this._shuffle = false;
    this._reversed = false;
    this._playNextList = [];
    this._playlistSource = { type: 'podcast', id: episode.pid };
    this._list = playlist.length ? playlist.map(e => e.id) : [episode.id];
    this._current = Math.max(0, this._list.indexOf(episode.id));
    if (!this._list.includes(episode.id)) this._list.unshift(episode.id);
    this._currentTrack = episode;
    this._enabled = true;
    this._lastXyzProgressSync = 0;
    return this._replaceCurrentTrack(episode.id);
  }

  _syncPodcastProgress() {
    if (
      !this._currentTrack?.eid ||
      !this._howler ||
      this._howler._xyzEid !== this._currentTrack.eid ||
      (this._howler.state && this._howler.state() !== 'loaded')
    )
      return;
    const {
      xyzService,
      canSyncXyzProgress,
      getXyzSessionVersion,
    } = require('@/xyz/client');
    const progress = Number(this._howler.seek());
    if (!Number.isFinite(progress)) return;
    localStorage.setItem(
      `xyz_progress_${this._currentTrack.eid}`,
      String(progress)
    );
    localStorage.setItem(
      `xyz_progress_time_${this._currentTrack.eid}`,
      String(Date.now())
    );
    if (!this._currentTrack.localPodcast && canSyncXyzProgress()) {
      const sessionVersion = getXyzSessionVersion();
      const syncKey = `${sessionVersion}:${this._currentTrack.eid}:${Math.floor(
        progress
      )}`;
      const pending =
        this._pendingCloudSync || (this._pendingCloudSync = new Set());
      if (this._lastCloudSyncedKey === syncKey || pending.has(syncKey)) return;
      pending.add(syncKey);
      xyzService
        .updatePlaybackProgress({
          pid: this._currentTrack.pid,
          eid: this._currentTrack.eid,
          progress,
          duration: this.currentTrackDuration,
        })
        .then(() => {
          if (getXyzSessionVersion() === sessionVersion) {
            this._lastCloudSyncedKey = syncKey;
          }
        })
        .catch(() => {})
        .finally(() => pending.delete(syncKey));
    }
  }
  playTrackOnListByID(id, listName = 'default') {
    if (listName === 'default') {
      this._current = this._list.findIndex(t => t === id);
    }
    this._replaceCurrentTrack(id);
  }
  playIntelligenceListById(id, trackID = 'first', noCache = false) {
    const intent = this._claimMusic();
    getPlaylistDetail(id, noCache).then(data => {
      const randomId = Math.floor(
        Math.random() * (data.playlist.trackIds.length + 1)
      );
      const songId = data.playlist.trackIds[randomId].id;
      intelligencePlaylist({ id: songId, pid: id }).then(result => {
        if (intent !== this._mediaIntent) return;
        let trackIDs = result.data.map(t => t.id);
        this.replacePlaylist(trackIDs, id, 'playlist', trackID);
      });
    });
  }
  addTrackToPlayNext(trackID, playNow = false) {
    this._playNextList.push(trackID);
    if (playNow) {
      this.playNextTrack();
    }
  }
  playPersonalFM() {
    this._claimMusic();
    this._isPersonalFM = true;
    if (this.currentTrackID !== this._personalFMTrack.id) {
      this._replaceCurrentTrack(this._personalFMTrack.id, true);
    } else {
      this.playOrPause();
    }
  }
  async moveToFMTrash() {
    this._isPersonalFM = true;
    let id = this._personalFMTrack.id;
    if (await this.playNextFMTrack()) {
      fmTrash(id);
    }
  }

  sendSelfToIpcMain() {
    if (process.env.IS_ELECTRON !== true) return false;
    let liked = store.state.liked.songs.includes(this.currentTrack.id);
    ipcRenderer?.send('player', {
      playing: this.playing,
      likedCurrentTrack: liked,
    });
    setTrayLikeState(liked);
  }

  switchRepeatMode() {
    if (this._repeatMode === 'on') {
      this.repeatMode = 'one';
    } else if (this._repeatMode === 'one') {
      this.repeatMode = 'off';
    } else {
      this.repeatMode = 'on';
    }
    if (isCreateMpris) {
      ipcRenderer?.send('switchRepeatMode', this.repeatMode);
    }
  }
  switchShuffle() {
    this.shuffle = !this.shuffle;
    if (isCreateMpris) {
      ipcRenderer?.send('switchShuffle', this.shuffle);
    }
  }
  switchReversed() {
    this.reversed = !this.reversed;
  }

  clearPlayNextList() {
    this._playNextList = [];
  }
  removeTrackFromQueue(index) {
    this._playNextList.splice(index, 1);
  }
}
