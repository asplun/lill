/* ==========================================================================
   blackH · 音乐页交互控制器（v4.1.0）
   1. 开局百分比动画 = A24 源码（/tmp/a24src/layout.pretty.js shelf.preloader L260-310 + dC() L18372-18755）：
      - 3 位垂直数字滚筒（0-9×2，QS=5% 步进）+ % 后缀 + 4 拍百分比节拍（24..34% → 52..62% → 76..86% → 100%）
      - 沿入场光盘轨道环绕（theta 0→π，discGap .35，navGap .35）+ 两侧遮罩文字与 4 位年份滚筒（cC 缓动）
      - 100% 停顿 setOff .45s 后各槽位错峰 pushStagger .14 上推出框（-110%），同时展开 Blo 4 槽唱片架
   2. 音源引擎 = Blo 源码（~/Documents/zhuti/blo/assets/js/music.js L980-1205, L1479-1510）：
      - 支持多歌单标签切换（playlist / album / song / singles）、内置 meting.php 或外部 Meting API、
        单曲直链 + 平台单曲 ID 混排、6 小时 localStorage 缓存、playlist-info 元信息与远程 LRC 歌词拉取
      - 未配置歌单与单曲时回退旧版 musicPlaylist / 内置示例，缺音源诚实标注「未配置音源」、零假播、盘面静置不转
   3. 舞台与底栏交互 = Blo 全屏放大 + A24 滚轮包络 / 触感物理
   ========================================================================== */

import { createDiscStage, RACK, CURRENT_SLOT, WHEEL } from './music-room-stage.js?v=4.6.3';

/* A24 shelf.preloader 精确参数（/tmp/a24src/layout.pretty.js L260-311 & L18372-18725） */
const A24_PRE = {
  QS: 5,
  sceneShare: 0.18,
  sceneCreep: 0.45,
  minDuration: 1.95,
  roll: 0.52,
  rollStagger: 0.05,
  letter: 0.50,
  travel: 0.62,
  navGap: 0.35,
  discGap: 0.35,
  lift: 0.3,
  pushStagger: 0.14,
  yearRoll: 0.38,
  openAt: 0.08,
  open: 0.32,
  setOff: 0.72,
  exit: 0.42,
  chase: 8,
  beats: [
    { after: 0.24, at: 0.08, roll: 0.52, travel: 0.64 },
    { after: 0.78, at: 0.44, roll: 0.46, travel: 0.58 },
    { after: 1.32, at: 0.74, roll: 0.46, travel: 0.58 },
    { after: 1.82, at: 1.0, value: '100', roll: 0.50, travel: 0.60 },
  ],
  side: { in: 0.60, inStagger: 0.07, outStagger: 0.04, drift: 0.60 },
};

const EASE_FN = {
  'power3.out': (t) => 1 - Math.pow(1 - t, 3),
  'power3.in': (t) => t * t * t,
  'power3.inOut': (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  'power4.out': (t) => 1 - Math.pow(1 - t, 4),
  'power2.inOut': (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  'power2.out': (t) => 1 - Math.pow(1 - t, 2),
};

const PLATFORM_LABELS = {
  netease: '网易云音乐',
  tencent: 'QQ 音乐',
  kugou: '酷狗音乐',
  kuwo: '酷我音乐',
  migu: '咪咕音乐',
  qishui: '汽水音乐',
};

const CACHE_TTL = 6 * 3600 * 1000;

function initMusicRoom() {
  const page = document.querySelector('[data-mp]');
  if (!page) return function () {};
  const engine = window.BHNavMusic || null;
  let destroyed = false;
  let resizeObs = null;
  let docClickHandler = null;
  let keyHandler = null;
  let visHandler = null;

  const $ = (sel) => page.querySelector(sel);
  const stageEl = $('[data-stage]');
  const canvasEl = $('[data-gl]');
  const railEl = $('[data-rail]');
  const ghostEl = $('[data-ghost]');
  const lyrWrap = $('[data-lyr]');
  const lyrBase = $('[data-lyrics]');
  const lyrOn = $('[data-lyrics-on]');
  const countEl = $('.mp-count');
  const idxEl = $('[data-index]');
  const totEl = $('[data-total]');
  const preloaderEl = $('[data-preloader]');
  const metaTitleEl = $('[data-meta-title]');
  const metaPlatformEl = $('[data-meta-platform]');
  const metaSourceEl = $('[data-meta-source]');
  const metaCountEl = $('[data-meta-count]');
  const metaOwnerEl = $('[data-meta-owner]');
  const metaOwnerRow = $('[data-meta-owner-row]');
  const metaNoAudioEl = $('[data-meta-noaudio]');
  const rackIdxEl = $('[data-rack-index]');
  const rackTotEl = $('[data-rack-total]');
  const rackPrevBtn = $('[data-rack-prev]');
  const rackNextBtn = $('[data-rack-next]');
  const rackNoAudioEl = $('[data-rack-noaudio]');
  const titleEl = $('[data-title]');
  const artistEl = $('[data-artist]');
  const barNoAudioEl = $('[data-bar-noaudio]');
  const thumbEl = $('[data-thumb]');
  const playBtn = $('[data-play]');
  const prevBtn = $('[data-prev]');
  const nextBtn = $('[data-next]');
  const shuffleBtn = $('[data-shuffle]');
  const repeatBtn = $('[data-repeat]');
  const backRackBtn = $('[data-back-rack]');
  const timeEl = $('[data-time]');
  const durEl = $('[data-dur]');
  const seekLine = $('[data-line]');
  const stringCanvas = $('[data-string-canvas]');
  const seekEl = $('[data-seek]');
  const seekPreview = $('[data-seek-preview]');
  const volWrap = $('[data-vol-wrap]');
  const volToggle = $('[data-vol-toggle]');
  const volPop = $('[data-vol-pop]');
  const volRange = $('[data-volume]');
  const volVal = $('[data-vol-val]');
  const volFill = $('[data-vol-fill]');
  const muteBtn = $('[data-mute]');
  const drawerEl = $('[data-drawer]');
  const drawerScrim = $('[data-drawer-scrim]');
  const drawerToggles = [...document.querySelectorAll('[data-drawer-toggle]')];
  const drawerClose = $('[data-drawer-close]');
  const drawerSearch = $('[data-drawer-search]');
  const drawerList = $('[data-drawer-list]');
  const drawerTitle = $('[data-drawer-title]');
  const drawerCount = $('[data-drawer-count]');
  const miniEl = $('[data-mini]');
  const miniOpen = $('[data-mini-open]');
  const miniPlay = $('[data-mini-play]');
  const miniArt = $('[data-mini-art]');
  const miniTitle = $('[data-mini-title]');
  const miniArtist = $('[data-mini-artist]');
  const miniTime = $('[data-mini-time]');
  const statusEl = $('[data-status]');
  /* 全站唯一播放器：音乐页不新建 Audio，直接绑定全局引擎的单实例 */
  const audio = engine && typeof engine.getAudioElement === 'function' ? engine.getAudioElement() : $('[data-audio]');
  const discBtns = [...document.querySelectorAll('.mp-tab[data-disc]')];
  const audioUiListeners = [];
  function onAudioEvent(type, fn) {
    if (!audio) return;
    audio.addEventListener(type, fn);
    audioUiListeners.push([type, fn]);
  }

  const apiBase = page.getAttribute('data-api') || '';
  const infoApiBase = page.getAttribute('data-info-api') || apiBase;
  const defaultServer = page.getAttribute('data-server') || 'netease';
  const defaultMode = page.getAttribute('data-default-mode') || 'order';
  const defaultVolume = Math.max(0, Math.min(100, Number(page.getAttribute('data-default-volume') || 80)));
  const visualizerEnabled = page.getAttribute('data-visualizer') !== '0';

  let playlists = [];
  try {
    const parsedPl = JSON.parse(page.getAttribute('data-playlists') || '[]');
    if (Array.isArray(parsedPl)) playlists = parsedPl;
  } catch (_) {
    playlists = [];
  }

  let fallbackTracks = [];
  try {
    const parsedTr = JSON.parse(page.getAttribute('data-tracks') || '[]');
    if (Array.isArray(parsedTr)) fallbackTracks = parsedTr;
  } catch (_) {
    fallbackTracks = [];
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const narrowScreen = window.matchMedia('(max-width: 900px)');

  const store = {
    playlists,
    discIndex: 0,
    tracks: playlists.length ? [] : fallbackTracks.slice(),
    playlistInfo: {},
    index: 0,
    mode: page.getAttribute('data-mode') === 'player' ? 'player' : 'rack',
    introDone: page.getAttribute('data-mode') === 'player',
    shuffle: defaultMode === 'shuffle',
    repeat: defaultMode === 'repeat',
    activeSrc: '',
    playingIndex: -1,
    hasPlayed: false,
    drawerQuery: '',
    lyricsKey: '',
    lyricsRaw: null,
    visualizerEnabled,
  };

  /* 同一个全局播放器：进入音乐页只是把同一队列交给音乐页 UI 渲染，不做双播放器交接 */
  let queueForceReplace = false;
  let engineUnsub = null;
  let lastEngineKey = '';
  const initialEngine = engine && typeof engine.getSnapshot === 'function' ? engine.getSnapshot() : null;
  if (initialEngine && initialEngine.playing) {
    store.introDone = true;
    store.mode = 'player';
  }

  let gl = null;
  let glBusy = false;
  let stagePainted = false;
  let introPending = false;
  let loading = false;
  let captionsFrame = 0;
  let counterFrame = 0;
  let lastReflow = 0;
  let introClaimed = false;
  let statusTimer = 0;
  let seekPointer = null;
  let seekDragProgress = 0;
  let seekLift = 0;
  let seekReturn = 0;
  let lines = [];
  let linesOn = [];
  let times = [];
  let currentLine = -1;
  let lyricController = null;
  let loadController = null;
  const caps = new Map();
  const timers = { out: 0, in: 0, rise: 0, retry: 0 };

  const preloaderTelemetry = {
    running: false,
    value: '0%',
    theta: 0,
    beatsFired: 0,
    log: [],
  };

  let introDoneSignaled = false;
  function signalIntroDone() {
    if (destroyed || introDoneSignaled) return;
    introDoneSignaled = true;
    try { window.dispatchEvent(new Event('bh:mp-intro-done')); } catch (_) {}
  }

  function fmt(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function say(text, ms = 2200) {
    if (!statusEl) return;
    clearTimeout(statusTimer);
    statusEl.textContent = text || '';
    statusEl.classList.toggle('is-on', !!text);
    if (text && ms > 0) {
      statusTimer = setTimeout(() => {
        statusEl.classList.remove('is-on');
      }, ms);
    }
  }

  function wrapIndex(i) {
    const n = store.tracks.length;
    if (!n) return 0;
    return ((i % n) + n) % n;
  }

  function normalizeTrack(raw, idx) {
    return {
      title: String(raw.title || raw.name || '未知曲目').trim(),
      artist: String(raw.artist || raw.author || 'BOHE').trim(),
      cover: String(raw.cover || raw.pic || '').trim(),
      audioUrl: String(raw.audioUrl || raw.url || '').trim(),
      lyrics: String(raw.lyrics || raw.lrc || raw.lyric || '').trim(),
      durationSec: Number(raw.durationSec || 0) || 0,
      id: raw.id || String(idx),
    };
  }

  if (!playlists.length && fallbackTracks.length) {
    store.tracks = fallbackTracks.map(normalizeTrack);
  }

  function rackTrack(slot, selected = store.index) {
    const n = store.tracks.length;
    if (!n) return null;
    if (n >= RACK.length) {
      return wrapIndex(selected + slot - CURRENT_SLOT);
    }
    const i = selected + slot - CURRENT_SLOT;
    return i >= 0 && i < n ? i : null;
  }

  function artFor(i) {
    const t = store.tracks[i];
    if (!t) return null;
    return [t.cover || '', t.title || '未知曲目', t.artist || 'BOHE', i];
  }

  function rackArt(slot, selected = store.index) {
    const i = rackTrack(slot, selected);
    return i === null ? null : artFor(i);
  }

  function currentTrack() {
    return store.tracks[store.index] || null;
  }

  function currentPlaylist() {
    return store.playlists[store.discIndex] || null;
  }

  function nowPlayingMode() {
    return page.classList.contains('is-player') && !page.classList.contains('is-returning');
  }

  function anyTrackHasAudio() {
    return store.tracks.some((t) => !!t.audioUrl);
  }

  /* ---------- Blo Meting 缓存与歌单加载机制（blo/assets/js/music.js L980-1205） ---------- */
  function cacheKey(srv, type, id) {
    return 'blackh:mp:list:' + srv + ':' + (type || 'playlist') + ':' + id;
  }

  function readCache(srv, type, id) {
    try {
      const raw = localStorage.getItem(cacheKey(srv, type, id));
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || !Array.isArray(obj.data) || !obj.data.length) return null;
      if (Date.now() - (obj.ts || 0) > CACHE_TTL) return null;
      return obj.data;
    } catch (_) {
      return null;
    }
  }

  function writeCache(srv, type, id, data) {
    try {
      localStorage.setItem(cacheKey(srv, type, id), JSON.stringify({ ts: Date.now(), data }));
    } catch (_) {}
  }

  function buildMetingUrl(base, srv, type, id) {
    const u = new URL(base || apiBase, document.baseURI);
    u.searchParams.set('server', srv || defaultServer);
    u.searchParams.set('type', type || 'playlist');
    u.searchParams.set('id', id);
    return u.toString();
  }

  /* 消费 header 内联脚本提前发起的 Meting 请求（避免等模块下载完才发歌单/封面请求） */
  function earlyMeting(url) {
    const bag = window.__BH_MP_EARLY;
    if (!bag) return null;
    let key = url;
    try { key = new URL(url, document.baseURI).href; } catch (_) {}
    const task = bag[key];
    if (!task) return null;
    delete bag[key];
    return task;
  }

  function renderPlaylistMeta() {
    const pl = currentPlaylist();
    const info = store.playlistInfo[store.discIndex] || {};
    const activeBtn = discBtns[store.discIndex];
    const count = store.tracks.length || info.count || 0;
    const plType = (pl && pl.type) || 'fallback';
    const srv = (pl && pl.server) || defaultServer;
    const platText = !pl
      ? '主题歌单'
      : plType === 'singles'
        ? '精选单曲'
        : PLATFORM_LABELS[srv] || srv;
    const name = info.name || (pl && pl.name) || (activeBtn ? activeBtn.textContent.trim() : '音乐');

    if (metaTitleEl) metaTitleEl.textContent = name;
    if (metaPlatformEl) metaPlatformEl.textContent = platText;
    if (metaSourceEl) metaSourceEl.textContent = platText;
    if (drawerTitle) drawerTitle.textContent = name;
    if (drawerCount) drawerCount.textContent = count ? count + ' 首' : '';
    if (metaCountEl) metaCountEl.textContent = loading ? '载入中…' : count + ' 首';
    if (metaOwnerEl && metaOwnerRow) {
      metaOwnerEl.textContent = info.owner || '';
      metaOwnerRow.hidden = !info.owner;
    }
    const noAudio = !loading && !anyTrackHasAudio();
    if (metaNoAudioEl) metaNoAudioEl.hidden = !noAudio;
    if (rackNoAudioEl) rackNoAudioEl.hidden = !noAudio;
    if (activeBtn && info.name && !activeBtn.dataset.name) {
      activeBtn.textContent = info.name;
      activeBtn.hidden = false;
      activeBtn.removeAttribute('data-pending');
      const plId = activeBtn.getAttribute('data-pl-id');
      if (plId) {
        try { localStorage.setItem('blackh-mp-plname-' + plId, info.name); } catch (_) {}
      }
    }
    syncRackNav();
  }

  function fetchPlaylistInfo(pl, discIdx) {
    if (!pl || pl.type !== 'playlist' || !pl.id || !infoApiBase) return;
    const url = buildMetingUrl(infoApiBase, pl.server || defaultServer, 'playlist-info', pl.id);
    const early = earlyMeting(url);
    (early
      ? early.then((r) => (r && r.ok ? r.data : null))
      : fetch(url, { credentials: 'omit' }).then((r) => (r.ok ? r.json() : null))
    )
      .then((info) => {
        if (!info || typeof info !== 'object') return;
        store.playlistInfo[discIdx] = {
          name: typeof info.name === 'string' ? info.name.trim() : '',
          owner: typeof info.owner === 'string' ? info.owner.trim() : '',
          count: Number(info.count || 0) || 0,
        };
        if (discIdx === store.discIndex) renderPlaylistMeta();
      })
      .catch(() => {});
  }

  function resolveSinglesTracks(rawSingles, signal) {
    const tasks = rawSingles.map((item) => {
      if (!item || typeof item !== 'object') return Promise.resolve([]);
      if (item.sourceType === 'custom' || (item.url && !item.id)) {
        return Promise.resolve([
          normalizeTrack(
            {
              title: item.name || '未命名单曲',
              artist: item.artist || 'BOHE',
              audioUrl: item.url || '',
              cover: item.pic || item.cover || '',
              lyrics: item.lrc || '',
            },
            0
          ),
        ]);
      }
      if (item.id && apiBase) {
        const url = buildMetingUrl(apiBase, item.server || defaultServer, 'song', item.id);
        return fetch(url, { credentials: 'omit', signal })
          .then((r) => (r.ok ? r.json() : []))
          .then((data) => {
            const arr = Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : [];
            return arr.map((t, idx) =>
              normalizeTrack(
                {
                  title: item.name || t.name || t.title || '未知曲目',
                  artist: item.artist || t.artist || t.author || '',
                  audioUrl: t.url || '',
                  cover: item.pic || t.pic || t.cover || '',
                  lyrics: item.lrc || t.lrc || '',
                },
                idx
              )
            );
          })
          .catch(() => []);
      }
      return Promise.resolve([]);
    });
    return Promise.all(tasks).then((groups) => {
      const merged = [];
      groups.forEach((g) => {
        if (Array.isArray(g)) g.forEach((t) => { if (t && (t.audioUrl || t.title)) merged.push(t); });
      });
      return merged;
    });
  }

  /* A24 真实加载进度状态（对应 layout.pretty.js dC() _e() L18636-18654） */
  const bootLoad = {
    sceneReady: false,
    playlistReady: false,
    coversTotal: 0,
    coversLoaded: 0,
    fontsReady: false,
    timedOut: false,
  };
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { bootLoad.fontsReady = true; });
  } else {
    bootLoad.fontsReady = true;
  }

  function trackInitialRackCovers() {
    const urls = [];
    RACK.forEach((_, slot) => {
      const art = rackArt(slot);
      if (art && art[0] && urls.indexOf(art[0]) === -1) urls.push(art[0]);
    });
    bootLoad.coversTotal = urls.length;
    bootLoad.coversLoaded = 0;
    if (!urls.length) return;
    urls.forEach((u) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.referrerPolicy = 'no-referrer';
      const done = () => { bootLoad.coversLoaded = Math.min(bootLoad.coversTotal, bootLoad.coversLoaded + 1); };
      im.onload = done;
      im.onerror = done;
      im.src = u;
    });
    setTimeout(() => { bootLoad.timedOut = true; }, 2200);
  }

  function syncFromEngine(snap) {
    if (!snap) return;
    if (Array.isArray(snap.tracks)) store.tracks = snap.tracks;
    if (typeof snap.trackIndex === 'number') store.index = snap.trackIndex;
    const t = snap.track;
    store.activeSrc = t && t.audioUrl ? String(t.audioUrl) : '';
    store.playingIndex = store.activeSrc ? (typeof snap.trackIndex === 'number' ? snap.trackIndex : -1) : -1;
    store.hasPlayed = !!(snap.hasPlayed || snap.playing);
    store.shuffle = snap.playMode === 'shuffle';
    store.repeat = snap.playMode === 'single';
  }
  function syncModeButtons() {
    if (shuffleBtn) {
      shuffleBtn.setAttribute('aria-pressed', String(store.shuffle));
      shuffleBtn.classList.toggle('is-on', store.shuffle);
    }
    if (repeatBtn) {
      repeatBtn.setAttribute('aria-pressed', String(store.repeat));
      repeatBtn.classList.toggle('is-on', store.repeat);
    }
    if (audio) audio.loop = store.repeat;
  }
  function onEngineChange() {
    if (!engine || destroyed) return;
    const s = engine.getSnapshot();
    if (!s) return;
    const prevIndex = store.index;
    syncFromEngine(s);
    syncModeButtons();
    syncPlayStateUI();
    const key = [
      s.trackIndex,
      s.tracks ? s.tracks.length : 0,
      s.playing ? '1' : '0',
      s.playMode,
      s.volume,
      s.muted ? '1' : '0',
      s.track && s.track.audioUrl ? s.track.audioUrl : '',
      s.track && s.track.title ? s.track.title : ''
    ].join('|');
    const full = key !== lastEngineKey;
    lastEngineKey = key;
    if (full) {
      syncVolumeUI();
      syncRackNav();
      syncMini();
      if (s.trackIndex !== prevIndex) {
        showTrack();
        syncGL();
        if (!glBusy) place();
      }
    }
  }
  function applyTracks(rawList, notice) {
    const normalized = rawList.map(normalizeTrack);
    store.tracks = normalized;
    store.index = 0;
    store.lyricsKey = '';
    store.lyricsRaw = null;
    loading = false;
    if (engine && typeof engine.setQueue === 'function') {
      engine.setQueue(normalized, { owner: 'music', preserve: !queueForceReplace, index: 0 });
      queueForceReplace = false;
      syncFromEngine(engine.getSnapshot());
      syncModeButtons();
    } else {
      queueForceReplace = false;
      store.tracks = normalized;
      store.index = 0;
    }
    renderPlaylistMeta();
    if (notice) say(notice);
    showTrack();
    syncGL();
    place();
    syncMini();
    if (!bootLoad.playlistReady) {
      bootLoad.playlistReady = true;
      trackInitialRackCovers();
    }
    const snap = engine && typeof engine.getSnapshot === 'function' ? engine.getSnapshot() : null;
    const playingNow = !!(snap && snap.playing);
    if (playingNow) {
      store.introDone = true;
      introClaimed = true;
      store.mode = 'player';
      enterPlayer();
      return;
    }
    tryIntro();
  }

  function loadPlaylist(discIdx) {
    const prevBtn = discBtns.find((b) => b.classList.contains('is-active')) || null;
    const nextBtn = discBtns[discIdx] || null;
    if (discIdx !== store.discIndex) queueForceReplace = true;
    store.discIndex = discIdx;
    discBtns.forEach((b, i) => {
      const on = i === discIdx;
      if (b._bhTabLeaveTimer) {
        clearTimeout(b._bhTabLeaveTimer);
        b._bhTabLeaveTimer = 0;
      }
      b.classList.remove('is-leaving');
      if (prevBtn && b === prevBtn && b !== nextBtn) {
        b.classList.add('is-leaving');
        b._bhTabLeaveTimer = setTimeout(() => {
          b.classList.remove('is-leaving');
          b._bhTabLeaveTimer = 0;
        }, 520);
      }
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });

    const pl = currentPlaylist();
    if (!pl) {
      applyTracks(fallbackTracks, '');
      return;
    }

    clearTimeout(timers.retry);
    if (loadController) loadController.abort();
    loadController = 'AbortController' in window ? new AbortController() : null;
    const signal = loadController ? loadController.signal : undefined;

    const plType = pl.type || 'playlist';
    if (plType === 'singles') {
      const rawSingles = Array.isArray(pl.tracks) ? pl.tracks : [];
      if (!rawSingles.length) {
        applyTracks(fallbackTracks, '单曲列表为空，已回退内置展示');
        return;
      }
      loading = true;
      renderPlaylistMeta();
      resolveSinglesTracks(rawSingles, signal).then((resolved) => {
        if (destroyed || store.discIndex !== discIdx) return;
        if (resolved.length) {
          applyTracks(resolved, '');
        } else {
          applyTracks(fallbackTracks, '单曲读取失败，请检查歌曲 ID 或音频直链');
        }
      });
      return;
    }

    const id = pl.id || '';
    const srv = pl.server || defaultServer;
    if (!id || !apiBase) {
      applyTracks(fallbackTracks, '');
      return;
    }

    fetchPlaylistInfo(pl, discIdx);
    const warm = readCache(srv, plType, id);
    if (warm && warm.length) {
      applyTracks(warm, '');
    } else {
      loading = true;
      renderPlaylistMeta();
    }

    const url = buildMetingUrl(apiBase, srv, plType, id);
    let attempt = 0;
    const run = () => {
      attempt += 1;
      const early = attempt === 1 ? earlyMeting(url) : null;
      const request = early
        ? early.then((r) => {
            if (!r || !r.ok) throw new Error('HTTP ' + ((r && r.status) || 0));
            return r.data;
          })
        : fetch(url, { credentials: 'omit', signal }).then((r) => {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
          });
      request
        .then((data) => {
          if (destroyed || store.discIndex !== discIdx) return;
          if (Array.isArray(data) && data.length) {
            writeCache(srv, plType, id, data);
            if (warm && JSON.stringify(data) === JSON.stringify(warm)) return;
            applyTracks(data, '');
            return;
          }
          throw new Error('empty');
        })
        .catch(() => {
          if (destroyed || store.discIndex !== discIdx) return;
          if (warm && warm.length) return;
          if (attempt < 2) {
            timers.retry = setTimeout(run, 900);
            return;
          }
          applyTracks(fallbackTracks, '歌单接口暂时不可用，已回退展示曲目');
        });
    };
    run();
  }

  /* ---------- Blo 每张盘下方曲目标签 .mp-cap ---------- */
  function place() {
    if (destroyed) return;
    if (!railEl) return;
    const want = new Map();
    RACK.forEach((_, slot) => {
      const i = rackTrack(slot);
      if (i !== null) want.set(i, slot);
    });

    caps.forEach((cap, i) => {
      if (!want.has(i)) {
        cap.remove();
        caps.delete(i);
      }
    });

    want.forEach((slot, i) => {
      const t = store.tracks[i];
      if (!t) return;
      let cap = caps.get(i);
      if (!cap) {
        cap = document.createElement('button');
        cap.type = 'button';
        cap.className = 'mp-cap';
        cap.dataset.i = String(i);
        cap.innerHTML = '<small></small><span></span>';
        cap.addEventListener('click', () => {
          if (glBusy || page.classList.contains('is-intro')) return;
          if (i === store.index) enterPlayer();
          else select(i, false);
        });
        railEl.appendChild(cap);
        caps.set(i, cap);
      }
      cap.querySelector('small').textContent = (t.artist || 'BOHE').trim();
      cap.querySelector('span').textContent = (t.title || '未知曲目').trim();
      cap.classList.toggle('is-current', i === store.index);
      cap.setAttribute('aria-label', (i === store.index ? '播放 ' : '切换到 ') + (t.title || ''));
    });
  }

  /* ---------- Blo 双层歌词（支持内联 LRC 与远程 Meting LRC URL） ---------- */
  function parseLrc(text) {
    const out = [];
    String(text || '')
      .replace(/\r/g, '')
      .split('\n')
      .forEach((row) => {
        const m = row.match(/^\s*\[(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)\]\s*(.*)$/);
        if (!m) return;
        const body = m[3].trim();
        if (body) out.push({ t: parseInt(m[1], 10) * 60 + parseFloat(m[2]), text: body });
      });
    out.sort((a, b) => a.t - b.t);
    return out;
  }

  function renderLyrics(raw) {
    if (!lyrBase) return;
    lyrBase.textContent = '';
    if (lyrOn) lyrOn.textContent = '';
    lines = [];
    linesOn = [];
    times = [];
    currentLine = -1;

    const push = (text) => {
      const li = document.createElement('li');
      li.textContent = text;
      lyrBase.appendChild(li);
      lines.push(li);
      if (lyrOn) {
        const dup = document.createElement('li');
        dup.textContent = text;
        lyrOn.appendChild(dup);
        linesOn.push(dup);
      }
    };

    const parsed = parseLrc(raw);
    if (!parsed.length) {
      String(raw || '')
        .replace(/\r/g, '')
        .split('\n')
        .forEach((row) => {
          if (row.trim()) push(row.trim());
        });
    } else {
      times = parsed.map((p) => p.t);
      parsed.forEach((p) => push(p.text));
    }
    if (!lines.length) push('暂无歌词');
    currentLine = 0;
    if (lines[0]) lines[0].classList.add('is-current');
    if (linesOn[0]) linesOn[0].classList.add('is-current');
    reflow();
  }

  function loadLyrics(t) {
    const key = store.discIndex + ':' + store.index + ':' + (t.title || '');
    if (store.lyricsKey === key && store.lyricsRaw !== null) {
      renderLyrics(store.lyricsRaw);
      syncLyrics(audio ? audio.currentTime : 0);
      return;
    }
    const raw = t.lyrics || '';
    if (lyricController) lyricController.abort();
    lyricController = 'AbortController' in window ? new AbortController() : null;
    if (/^(?:https?:\/\/|\/(?!\/))/i.test(raw)) {
      renderLyrics('');
      fetch(raw, { credentials: 'omit', signal: lyricController ? lyricController.signal : undefined })
        .then((r) => (r.ok ? r.text() : ''))
        .then((text) => {
          if (currentTrack() !== t) return;
          store.lyricsKey = key;
          store.lyricsRaw = text;
          renderLyrics(text);
          syncLyrics(audio ? audio.currentTime : 0);
        })
        .catch(() => {
          if (currentTrack() === t) renderLyrics('');
        });
      return;
    }
    store.lyricsKey = key;
    store.lyricsRaw = raw;
    renderLyrics(raw);
    syncLyrics(audio ? audio.currentTime : 0);
  }

  function syncLyrics(t) {
    if (!times.length) return;
    let idx = 0;
    for (let i = 0; i < times.length; i++) {
      if (times[i] <= t + 0.12) idx = i;
      else break;
    }
    if (idx === currentLine) return;
    currentLine = idx;
    for (let j = 0; j < lines.length; j++) {
      lines[j].classList.toggle('is-current', j === idx);
      if (linesOn[j]) linesOn[j].classList.toggle('is-current', j === idx);
    }
    reflow();
  }

  let cachedStageRect = null;
  let cachedLyrRect = null;
  let lastClipPoly = '';

  function invalidateStageRects() {
    cachedStageRect = null;
    cachedLyrRect = null;
    lastClipPoly = '';
  }

  function clip(projected) {
    if (!lyrOn || !stageEl || !gl) return;
    if (!cachedStageRect) cachedStageRect = stageEl.getBoundingClientRect();
    if (!cachedLyrRect) cachedLyrRect = lyrOn.getBoundingClientRect();
    const sr = cachedStageRect;
    const lr = cachedLyrRect;
    const b = projected || gl.metrics()[gl.currentSlot];
    const polygon =
      b && b.visible
        ? b.outline
            .map((point) => Math.round(point.x + sr.left - lr.left) + 'px ' + Math.round(point.y + sr.top - lr.top) + 'px')
            .join(',')
        : '0 0, 0 0, 0 0';
    if (polygon === lastClipPoly) return;
    lastClipPoly = polygon;
    lyrOn.style.clipPath = 'polygon(' + polygon + ')';
    lyrOn.style.webkitClipPath = 'polygon(' + polygon + ')';
  }

  function reflow(projected) {
    if (destroyed) return;
    if (!lyrBase || !lines.length || !stageEl) return;
    const idx = currentLine >= 0 ? currentLine : 0;
    const line = lines[idx];
    if (!line) return;
    const hostH = lyrWrap ? lyrWrap.clientHeight : stageEl.clientHeight;
    const anchor = hostH * (narrowScreen.matches ? 0.17 : 0.23);
    const dy = anchor - (line.offsetTop + line.offsetHeight / 2);
    const tr = 'translate3d(0,' + Math.round(dy) + 'px,0)';
    if (lyrBase.style.transform !== tr) {
      lyrBase.style.transform = tr;
      if (lyrOn) lyrOn.style.transform = tr;
      cachedLyrRect = null;
    }
    clip(projected);
  }

  /* ---------- 真实音频驱动的一体化弹性水墨琴弦（WebAudio PCM 波形 + FFT 频谱 + 鼓点 Flux + Blo 拉扯弓） ---------- */
  const strCtx = stringCanvas ? stringCanvas.getContext('2d') : null;
  const STR_SAMPLES = 48;
  const strMainY = new Float32Array(STR_SAMPLES + 1);
  const strEchoY = new Float32Array(STR_SAMPLES + 1);
  const pcmSmooth = new Float32Array(STR_SAMPLES + 1);
  const echoSmooth = new Float32Array(STR_SAMPLES + 1);
  let strCssW = 0;
  let strCssH = 0;
  let strDpr = 1;
  let currentProgress = 0;
  let hoverProgress = -1;
  let dragBlend = 0;
  let livePull = 0;
  let echoPull = 0;
  let twangAmp = 0;
  let twangAge = 0;
  let vizLastFrame = 0;
  let lastWavePeakPx = 0;
  let lastHeadOffsetPx = 0;
  let strNeedsRedraw = true;
  let audioCtx = null;
  let mediaSource = null;
  let analyser = null;
  let freqBins = null;
  let timeBins = null;
  let analyserBound = false;
  let streamProxied = false;
  let streamFallbackUrl = '';
  let emaBass = 0;
  let beatKick = 0;
  let beatSign = 1;
  let lastBeatAt = 0;
  let liveRms = 0;
  let liveBass = 0;
  let liveMid = 0;
  let liveHigh = 0;

  function ensureStringCanvasSize() {
    if (!stringCanvas || !seekLine) return false;
    const w = seekLine.clientWidth || 0;
    const h = seekLine.clientHeight || 0;
    if (!w || !h) return false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w !== strCssW || h !== strCssH || dpr !== strDpr) {
      strCssW = w;
      strCssH = h;
      strDpr = dpr;
      stringCanvas.width = Math.round(w * dpr);
      stringCanvas.height = Math.round(h * dpr);
      strNeedsRedraw = true;
    }
    return true;
  }

  /* 将同源 meting.php 音频接口转为支持 Range + CORS 的代理流，确保 WebAudio AnalyserNode 读取到真实无污染 PCM/FFT */
  function resolvePlayableAudio(rawUrl) {
    if (!rawUrl) return { src: '', cors: false, fallback: '' };
    try {
      const parsed = new URL(rawUrl, window.location.origin);
      const isSameOrigin = parsed.origin === window.location.origin;
      const isMetingUrl = /\/meting(?:\.php)?$/i.test(parsed.pathname) && parsed.searchParams.get('type') === 'url';
      if (isSameOrigin && isMetingUrl) {
        parsed.searchParams.set('stream', '1');
        parsed.searchParams.set('_v', String(Date.now()));
        return { src: parsed.toString(), cors: true, fallback: rawUrl };
      }
      return { src: rawUrl, cors: isSameOrigin, fallback: '' };
    } catch (_) {
      return { src: rawUrl, cors: false, fallback: '' };
    }
  }

  function tryAttachAnalyser() {
    if (!audio || !store.visualizerEnabled) return;
    if (engine && typeof engine.ensureAnalyser === 'function') {
      try {
        const graph = engine.ensureAnalyser();
        if (graph) {
          audioCtx = graph.ctx;
          mediaSource = graph.source;
          analyser = graph.analyser;
          freqBins = graph.freqBins;
          timeBins = graph.timeBins;
          streamProxied = !!graph.proxied;
          analyserBound = !!graph.analyser;
        }
      } catch (_) {}
      return;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      if (!analyserBound) {
        mediaSource = audioCtx.createMediaElementSource(audio);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.62;
        mediaSource.connect(analyser);
        analyser.connect(audioCtx.destination);
        freqBins = new Uint8Array(analyser.frequencyBinCount);
        timeBins = new Uint8Array(analyser.fftSize);
        analyserBound = true;
      }
    } catch (_) {
      analyser = null;
    }
  }

  /* Blo 原始三次贝塞尔拉扯曲线（控制点与 Blo music.js drawSeek 完全一致：0.36/0.76, 0.81/0.90, 1.0/0.82） */
  function bloDragY(u, pullPx) {
    if (!pullPx) return 0;
    const inv = 1 - u;
    return (3 * inv * inv * u * 0.76 + 3 * inv * u * u * 0.9 + u * u * u * 0.82) * pullPx;
  }

  function drawSeek(position, lift) {
    currentProgress = Math.min(1, Math.max(0, position || 0));
    livePull = lift || 0;
    strNeedsRedraw = true;
    tickVisualizer(performance.now(), true);
  }

  function tickVisualizer(now, forceDraw = false) {
    if (destroyed) return;
    if (!strCtx || !ensureStringCanvasSize()) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - (vizLastFrame || now)) / 1000));
    vizLastFrame = now;

    const isDragging = seekPointer !== null;
    const isSettling = seekReturn !== 0;
    const t = currentTrack();
    const hasAudio = !!(t && t.audioUrl);
    const isRealPlaying = !!(hasAudio && audio && !audio.paused && !audio.ended && store.activeSrc);
    const analyserLive = !!(store.visualizerEnabled && nowPlayingMode() && !reducedMotion.matches && isRealPlaying && analyser && freqBins && timeBins && audioCtx && audioCtx.state === 'running');

    const targetDrag = isDragging ? 1 : 0;
    dragBlend += (targetDrag - dragBlend) * (1 - Math.exp(-18 * dt));
    if (Math.abs(dragBlend - targetDrag) < 0.004) dragBlend = targetDrag;

    /* 泛音副弦以柔性弹簧滞后跟随主拉扯，拖拉与回弹时自带水墨残影 */
    echoPull += (livePull - echoPull) * (1 - Math.exp(-10 * dt));
    if (Math.abs(echoPull - livePull) < 0.05) echoPull = livePull;

    /* 松手弹拨余震自然衰减 */
    let twangNow = 0;
    if (Math.abs(twangAmp) > 0.08) {
      twangAge += dt;
      twangNow = twangAmp * Math.exp(-5.8 * twangAge) * Math.cos(twangAge * 29);
      if (Math.abs(twangAmp * Math.exp(-5.8 * twangAge)) < 0.08) twangAmp = 0;
    }

    /* 读取真实音频 PCM 时域波形 + FFT 频谱 + 鼓点 Flux（绝不自顾自假动） */
    let rms = 0;
    let subBass = 0;
    let lowMid = 0;
    let vocals = 0;
    let air = 0;
    const pcmDecay = 1 - Math.exp(-26 * dt);
    const echoDecay = 1 - Math.exp(-10 * dt);

    if (analyserLive) {
      analyser.getByteTimeDomainData(timeBins);
      analyser.getByteFrequencyData(freqBins);

      /* 真实瞬时响度 RMS */
      let sq = 0;
      for (let i = 0; i < timeBins.length; i++) {
        const s = (timeBins[i] - 128) / 128;
        sq += s * s;
      }
      rms = Math.sqrt(sq / timeBins.length);

      /* 真实四频段能量（超低频鼓点 / 低中频贝斯军鼓 / 中频人声乐器 / 高频空气感） */
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0;
      for (let i = 1; i <= 4; i++) b0 += freqBins[i] || 0;
      for (let i = 5; i <= 14; i++) b1 += freqBins[i] || 0;
      for (let i = 15; i <= 40; i++) b2 += freqBins[i] || 0;
      for (let i = 41; i <= 88; i++) b3 += freqBins[i] || 0;
      subBass = b0 / (4 * 255);
      lowMid = b1 / (10 * 255);
      vocals = b2 / (26 * 255);
      air = b3 / (48 * 255);

      /* 真实节拍瞬态检测（Spectral Flux）：低频底鼓 + 中频军鼓/人声瞬态超过滑动均值即触发真实鼓点弹拨 */
      const bassNow = subBass * 0.72 + lowMid * 0.28;
      emaBass += (bassNow - emaBass) * (1 - Math.exp(-3.8 * dt));
      const flux = Math.max(0, bassNow - emaBass * 1.06 - 0.015);
      if (flux > 0.014) {
        if (now - lastBeatAt > 140) {
          beatSign = -beatSign;
          lastBeatAt = now;
        }
        beatKick = Math.min(1, beatKick + flux * 4.2);
      }

      /* 将真实 PCM 波形做 5 点空间平滑后映射到琴弦各采样点（严格随声波起伏） */
      const nTime = timeBins.length;
      const nFreq = freqBins.length;
      for (let i = 0; i <= STR_SAMPLES; i++) {
        const u = i / STR_SAMPLES;
        const center = Math.floor(u * (nTime - 1));
        let sum = 0;
        let cnt = 0;
        for (let k = -2; k <= 2; k++) {
          const idx = center + k;
          if (idx >= 0 && idx < nTime) {
            sum += (timeBins[idx] - 128) / 128;
            cnt += 1;
          }
        }
        const rawPcm = cnt ? sum / cnt : 0;
        pcmSmooth[i] += (rawPcm - pcmSmooth[i]) * pcmDecay;

        /* 泛音副弦直接读取对应位置的中高频 FFT 频谱包络并叠加极性，随人声与高频实时张合 */
        const fIdx = Math.min(nFreq - 1, 6 + Math.floor(u * 54));
        const specMag = (freqBins[fIdx] || 0) / 255;
        const echoTarget = -rawPcm * 0.55 + (i % 2 === 0 ? 1 : -1) * Math.max(0, specMag - 0.16) * 0.36;
        echoSmooth[i] += (echoTarget - echoSmooth[i]) * echoDecay;
      }
    } else {
      /* 暂停 / 静音 / 无真实音频：所有波形采样平滑归零，绝不自顾自摆动 */
      emaBass *= Math.exp(-4 * dt);
      for (let i = 0; i <= STR_SAMPLES; i++) {
        pcmSmooth[i] *= Math.exp(-14 * dt);
        echoSmooth[i] *= Math.exp(-10 * dt);
      }
    }

    beatKick *= Math.exp(-10.5 * dt);
    if (beatKick < 0.002) beatKick = 0;
    liveRms += (rms - liveRms) * (1 - Math.exp(-18 * dt));
    liveBass += (subBass - liveBass) * (1 - Math.exp(-18 * dt));
    liveMid += (vocals - liveMid) * (1 - Math.exp(-18 * dt));
    liveHigh += (air - liveHigh) * (1 - Math.exp(-18 * dt));

    let maxSmoothPcm = 0;
    for (let i = 0; i <= STR_SAMPLES; i++) {
      const a = Math.abs(pcmSmooth[i]);
      if (a > maxSmoothPcm) maxSmoothPcm = a;
    }

    const realEnergy = Math.min(1, liveRms * 2.4 + liveBass * 0.55 + beatKick * 0.45);
    const isDynamic =
      forceDraw ||
      strNeedsRedraw ||
      analyserLive ||
      isDragging ||
      isSettling ||
      dragBlend > 0.004 ||
      Math.abs(echoPull) > 0.05 ||
      Math.abs(twangAmp) > 0.08 ||
      maxSmoothPcm > 0.003 ||
      liveRms > 0.003 ||
      beatKick > 0.003;
    if (!isDynamic) return;
    strNeedsRedraw = false;

    const W = strCssW;
    const H = strCssH;
    const midY = H * 0.5;
    const padX = 5;
    const spanW = Math.max(1, W - padX * 2);
    const headX = padX + currentProgress * spanW;
    const playedW = Math.max(0, headX - padX);

    /* 拖拽手指按住琴弦时，真实声波随 dragBlend 阻尼归静，直接拉出 Blo 弹性弓 */
    const waveDamp = 1 - dragBlend * 0.94;
    const maxAmp = Math.min(13.5, H * 0.38);

    strCtx.save();
    strCtx.setTransform(strDpr, 0, 0, strDpr, 0, 0);
    strCtx.clearRect(0, 0, W, H);

    /* 1. 右侧未播琴弦（与播放头圆点 (headX, headY) 严丝合缝连接：拖拽形成对称弹性反弓，播放延续真实音频柔和余波） */
    const headPullY = bloDragY(1, livePull) + twangNow * 0.82;
    lastHeadOffsetPx = headPullY;
    strCtx.lineCap = 'round';
    strCtx.lineJoin = 'round';

    const rightStart = Math.min(padX + spanW, headX);
    const rightSpan = Math.max(0, padX + spanW - rightStart);
    if (rightSpan >= 1) {
      const rightSteps = 32;
      strCtx.beginPath();
      strCtx.moveTo(rightStart, midY + headPullY);
      for (let i = 1; i <= rightSteps; i++) {
        const s = i / rightSteps;
        const rx = rightStart + s * rightSpan;
        const rBow = bloDragY(1 - s, livePull) + bloDragY(1 - s, twangNow);
        const sampleIdx = Math.min(STR_SAMPLES, Math.round(s * STR_SAMPLES));
        const rWave =
          waveDamp > 0.01 && (maxSmoothPcm > 0.002 || beatKick > 0.005)
            ? Math.sin(Math.PI * s) *
              Math.pow(1 - s, 0.65) *
              (pcmSmooth[sampleIdx] * 1.1 + beatSign * beatKick * 0.28 * Math.sin(Math.PI * s)) *
              maxAmp *
              0.38 *
              waveDamp
            : 0;
        strCtx.lineTo(rx, midY + rBow + rWave);
      }
      strCtx.strokeStyle = isDragging ? 'rgba(22, 23, 26, 0.28)' : 'rgba(22, 23, 26, 0.22)';
      strCtx.lineWidth = isDragging ? 1.55 : 1.4;
      strCtx.stroke();
    }

    /* 悬停未播区时的轻墨预读段 */
    if (!isDragging && hoverProgress > currentProgress + 0.005) {
      const hoverX = padX + Math.min(1, hoverProgress) * spanW;
      strCtx.beginPath();
      strCtx.moveTo(headX, midY);
      strCtx.lineTo(hoverX, midY);
      strCtx.strokeStyle = 'rgba(22, 23, 26, 0.40)';
      strCtx.lineWidth = 1.7;
      strCtx.stroke();
    }

    /* 2. 左侧已播水墨琴弦（100% 真实 PCM 波形 + 低频鼓点基频弓 + 频谱泛音丝带，同方程无缝接 Blo 拖拽） */
    let peakWave = 0;

    if (playedW >= 2) {
      for (let i = 0; i <= STR_SAMPLES; i++) {
        const u = i / STR_SAMPLES;
        const pinWin = Math.pow(Math.sin(Math.PI * u), 0.75);
        let yWave = 0;
        let yEchoWave = 0;
        if (waveDamp > 0.01 && (maxSmoothPcm > 0.002 || liveBass > 0.01 || beatKick > 0.005)) {
          /* 主弦 = 真实时域声波 + 真实低频鼓点瞬态基频弯曲 */
          const pcmTerm = pcmSmooth[i] * (1.75 + beatKick * 0.85);
          const kickBow = beatSign * (liveBass * 0.36 + beatKick * 0.72) * Math.sin(Math.PI * u);
          const harmonic2 = -beatSign * liveMid * 0.26 * Math.sin(Math.PI * u * 2);
          yWave = pinWin * (pcmTerm + kickBow + harmonic2) * maxAmp * waveDamp;
          yWave = Math.max(-maxAmp, Math.min(maxAmp, yWave));

          /* 泛音副弦 = 真实人声/高频频谱包络随响度舒张 */
          yEchoWave =
            pinWin *
            (echoSmooth[i] * (1.25 + liveHigh * 0.8) - beatSign * liveBass * 0.24 * Math.sin(Math.PI * u)) *
            maxAmp *
            0.85 *
            waveDamp;
          yEchoWave = Math.max(-maxAmp, Math.min(maxAmp, yEchoWave));

          const a = Math.abs(yWave);
          if (a > peakWave) peakWave = a;
        }
        const yDrag = bloDragY(u, livePull);
        const yEchoDrag = bloDragY(u, echoPull * 0.58);
        const yTwang = bloDragY(u, twangNow);
        const yEchoTwang = bloDragY(u, twangNow * -0.35);

        strMainY[i] = midY + yDrag + yWave + yTwang;
        strEchoY[i] = midY + yEchoDrag + yEchoWave + yEchoTwang;
      }

      const traceSmooth = (ys) => {
        strCtx.moveTo(padX, ys[0]);
        for (let i = 1; i < STR_SAMPLES; i++) {
          const x1 = padX + (i / STR_SAMPLES) * playedW;
          const x2 = padX + ((i + 1) / STR_SAMPLES) * playedW;
          const xc = (x1 + x2) * 0.5;
          const yc = (ys[i] + ys[i + 1]) * 0.5;
          strCtx.quadraticCurveTo(x1, ys[i], xc, yc);
        }
        strCtx.lineTo(headX, ys[STR_SAMPLES]);
      };

      const pullRatio = Math.min(1, Math.abs(livePull) / 14);
      const ribbonAlpha = Math.min(0.11, realEnergy * 0.11 * waveDamp + pullRatio * 0.055);
      if (ribbonAlpha > 0.004) {
        /* 淡墨丝带填充（仅随真实响度或真实拖拽显现，静音时完全透明归静） */
        strCtx.beginPath();
        strCtx.moveTo(padX, strMainY[0]);
        for (let i = 1; i <= STR_SAMPLES; i++) {
          strCtx.lineTo(padX + (i / STR_SAMPLES) * playedW, strMainY[i]);
        }
        for (let i = STR_SAMPLES; i >= 0; i--) {
          strCtx.lineTo(padX + (i / STR_SAMPLES) * playedW, strEchoY[i]);
        }
        strCtx.closePath();
        strCtx.fillStyle = 'rgba(22, 23, 26, ' + ribbonAlpha.toFixed(3) + ')';
        strCtx.fill();

        /* 泛音副弦 / 拖拉残影弦 */
        strCtx.beginPath();
        traceSmooth(strEchoY);
        const echoAlpha = Math.min(0.32, realEnergy * 0.34 * waveDamp + pullRatio * 0.24);
        strCtx.strokeStyle = 'rgba(22, 23, 26, ' + echoAlpha.toFixed(3) + ')';
        strCtx.lineWidth = 1.1;
        strCtx.stroke();
      }

      /* 主水墨琴弦 */
      strCtx.beginPath();
      traceSmooth(strMainY);
      strCtx.strokeStyle = '#16171a';
      strCtx.lineWidth = 1.95;
      strCtx.stroke();
    }
    lastWavePeakPx = peakWave;

    /* 3. 琴码圆点（静息精致圆点 / 播放光晕严格随真实鼓点节拍脉动 / 拖拽放大跟随弓端） */
    if (currentProgress > 0.001 || isDragging || isSettling || hoverProgress >= 0) {
      const headY = midY + headPullY;
      const showHalo = (realEnergy > 0.03 && waveDamp > 0.05) || isDragging;
      if (showHalo) {
        const haloR = isDragging ? 8.5 : 4.8 + liveRms * 7.5 + beatKick * 6.5;
        strCtx.beginPath();
        strCtx.arc(headX, headY, haloR, 0, Math.PI * 2);
        const haloAlpha = isDragging ? 0.14 : Math.min(0.18, 0.04 + liveRms * 0.14 + beatKick * 0.10);
        strCtx.fillStyle = 'rgba(22, 23, 26, ' + haloAlpha.toFixed(3) + ')';
        strCtx.fill();
      }
      const dotR = isDragging ? 4.1 : hoverProgress >= 0 ? 3.6 : 3.1 + beatKick * 0.8;
      strCtx.beginPath();
      strCtx.arc(headX, headY, dotR, 0, Math.PI * 2);
      strCtx.fillStyle = '#16171a';
      strCtx.fill();
    }

    strCtx.restore();
    if (seekLine) seekLine.classList.toggle('is-viz', analyserLive && realEnergy > 0.02);
  }

  function progress(p) {
    currentProgress = Math.min(1, Math.max(0, p || 0));
    strNeedsRedraw = true;
    if (seekPointer === null && seekReturn === 0) tickVisualizer(performance.now(), true);
    if (seekEl) seekEl.value = String(Math.round(currentProgress * 1000));
  }

  function cancelSeek() {
    if (seekPointer !== null && seekEl && seekEl.hasPointerCapture && seekEl.hasPointerCapture(seekPointer)) {
      seekEl.releasePointerCapture(seekPointer);
    }
    seekPointer = null;
    seekLift = 0;
    livePull = 0;
    cancelAnimationFrame(seekReturn);
    seekReturn = 0;
    strNeedsRedraw = true;
    if (seekLine) seekLine.classList.remove('is-dragging', 'is-pulled');
    if (seekPreview) seekPreview.hidden = true;
  }

  function settleSeek(position) {
    const lift = seekLift;
    const start = performance.now();
    cancelSeek();
    if (!lift || reducedMotion.matches) {
      drawSeek(position, 0);
      return;
    }
    /* 松手同时注入弹拨余震，让拉扯弓自然弹回声波琴弦 */
    twangAmp = lift * 0.55;
    twangAge = 0;
    if (seekLine) seekLine.classList.add('is-pulled');
    function settle(now) {
      if (!page.isConnected) {
        seekReturn = 0;
        return;
      }
      const t = Math.min(1, (now - start) / 460);
      const played = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.currentTime / audio.duration : position;
      drawSeek(played, lift * (1 - t) ** 2.7 * Math.cos(t * 9));
      if (t < 1) seekReturn = requestAnimationFrame(settle);
      else {
        seekReturn = 0;
        if (seekLine) seekLine.classList.remove('is-pulled');
        progress(played);
      }
    }
    seekReturn = requestAnimationFrame(settle);
  }

  /* ---------- UI 同步 ---------- */
  function syncPlayStateUI() {
    const t = currentTrack();
    const hasAudio = !!(t && t.audioUrl);
    const playing = !!(hasAudio && audio && !audio.paused && store.activeSrc);
    page.classList.toggle('is-playing', playing);
    page.setAttribute('data-has-audio', hasAudio ? 'true' : 'false');
    if (playBtn) {
      playBtn.disabled = !hasAudio;
      playBtn.setAttribute('aria-label', playing ? '暂停' : '播放');
      playBtn.setAttribute('title', hasAudio ? (playing ? '暂停' : '播放') : '未配置音源');
    }
    if (miniPlay) miniPlay.disabled = !hasAudio;
    if (seekEl) {
      const hasDur = hasAudio && Number.isFinite(audio.duration) && audio.duration > 0;
      seekEl.disabled = !hasDur;
    }
    if (barNoAudioEl) barNoAudioEl.hidden = hasAudio;
    if (gl) {
      gl.setHasAudio(hasAudio);
      gl.setPlaying(playing, hasAudio);
    }
  }

  function syncVolumeUI() {
    if (!audio) return;
    const muted = audio.muted || audio.volume <= 0.001;
    const pct = Math.round((muted ? 0 : audio.volume) * 100);
    page.classList.toggle('is-muted', muted);
    if (muteBtn) muteBtn.setAttribute('aria-label', muted ? '取消静音' : '静音');
    if (volRange) volRange.value = String(pct);
    if (volVal) volVal.textContent = pct + '%';
    if (volFill) volFill.style.height = pct + '%';
  }

  function toggleVolumePop(force) {
    if (!volWrap || !volPop) return;
    const open = typeof force === 'boolean' ? force : volPop.hidden;
    volPop.hidden = !open;
    volWrap.classList.toggle('is-open', open);
    if (volToggle) volToggle.setAttribute('aria-expanded', String(open));
  }

  function syncRackNav() {
    const total = store.tracks.length;
    if (rackIdxEl) rackIdxEl.textContent = total ? pad2(store.index + 1) : '--';
    if (rackTotEl) rackTotEl.textContent = total ? pad2(total) : '--';
    if (rackPrevBtn) rackPrevBtn.disabled = loading || !total || (total < RACK.length && store.index <= 0);
    if (rackNextBtn) rackNextBtn.disabled = loading || !total || (total < RACK.length && store.index >= total - 1);
  }

  function syncMini() {
    if (!miniEl) return;
    const pt = store.playingIndex >= 0 ? store.tracks[store.playingIndex] : null;
    const show = !!(store.hasPlayed && pt && store.activeSrc);
    miniEl.hidden = !show;
    if (!show) return;
    if (miniTitle) miniTitle.textContent = (pt.title || '未知曲目').trim();
    if (miniArtist) miniArtist.textContent = (pt.artist || 'BOHE').trim();
    if (miniArt) miniArt.style.backgroundImage = pt.cover ? 'url("' + pt.cover.replace(/"/g, '\\"') + '")' : '';
    if (miniTime) {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? fmt(audio.duration) : '0:00';
      miniTime.textContent = fmt(audio.currentTime) + ' / ' + dur;
    }
  }

  function buildDrawer() {
    if (!drawerList) return;
    const scroll = drawerList.scrollTop;
    drawerList.textContent = '';
    const q = store.drawerQuery.trim().toLowerCase();
    let matched = 0;

    store.tracks.forEach((t, i) => {
      const name = (t.title || '').trim();
      const artist = (t.artist || 'BOHE').trim();
      if (q && name.toLowerCase().indexOf(q) === -1 && artist.toLowerCase().indexOf(q) === -1) return;
      matched += 1;
      const isActive = i === store.index;
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.i = String(i);
      btn.setAttribute('aria-current', isActive ? 'true' : 'false');

      const idx = document.createElement('span');
      idx.className = 'idx';
      idx.textContent = pad2(i + 1);
      btn.appendChild(idx);

      if (t.cover) {
        const img = document.createElement('img');
        img.className = 'cov';
        img.src = t.cover;
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        btn.appendChild(img);
      } else {
        const ph = document.createElement('span');
        ph.className = 'cov';
        btn.appendChild(ph);
      }

      const txt = document.createElement('span');
      txt.className = 'txt';
      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = name || '未知曲目';
      const ar = document.createElement('span');
      ar.className = 'ar';
      ar.textContent = artist;
      txt.appendChild(nm);
      txt.appendChild(ar);
      btn.appendChild(txt);

      const st = document.createElement('span');
      st.className = 'st';
      st.textContent = t.audioUrl ? (t.durationSec ? fmt(t.durationSec) : '可播') : '无音源';
      btn.appendChild(st);

      btn.addEventListener('click', () => {
        if (i === store.index) {
          if (!nowPlayingMode()) enterPlayer();
        } else {
          select(i, nowPlayingMode());
        }
        if (narrowScreen.matches) toggleDrawer(false);
      });

      li.appendChild(btn);
      drawerList.appendChild(li);
    });

    if (drawerCount) {
      drawerCount.textContent = q ? matched + ' / ' + store.tracks.length + ' 首' : store.tracks.length + ' 首';
    }
    drawerList.scrollTop = scroll;
  }

  function toggleDrawer(force) {
    if (!drawerEl) return;
    const open = typeof force === 'boolean' ? force : !page.classList.contains('is-drawer');
    page.classList.toggle('is-drawer', open);
    drawerEl.inert = !open;
    invalidateStageRects();
    strNeedsRedraw = true;
    drawerToggles.forEach((btn) => btn.setAttribute('aria-expanded', String(open)));
    if (thumbEl) thumbEl.setAttribute('aria-expanded', String(open));
    if (open) {
      buildDrawer();
      toggleVolumePop(false);
    }
  }

  function showTrack(opts = {}) {
    if (destroyed) return;
    const loadAudio = opts.loadAudio !== undefined ? !!opts.loadAudio : nowPlayingMode();
    const t = currentTrack();
    if (!t) return;
    const title = (t.title || '未知曲目').trim();
    const artist = (t.artist || 'BOHE').trim();

    if (titleEl) titleEl.textContent = title;
    if (artistEl) artistEl.textContent = artist;
    if (ghostEl) ghostEl.textContent = title;
    if (idxEl && !page.classList.contains('is-intro') && !page.classList.contains('is-returning')) {
      idxEl.textContent = pad2(store.index + 1);
    }
    if (totEl) totEl.textContent = pad2(store.tracks.length);
    if (thumbEl) thumbEl.style.backgroundImage = t.cover ? 'url("' + t.cover.replace(/"/g, '\\"') + '")' : '';
    syncRackNav();
    loadLyrics(t);
    if (audio) {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        if (durEl) durEl.textContent = fmt(audio.duration);
        if (timeEl) timeEl.textContent = fmt(audio.currentTime || 0);
        progress((audio.currentTime || 0) / audio.duration);
        syncLyrics(audio.currentTime || 0);
      }
    }

    if (!engine && loadAudio && audio) {
      /* 无全局引擎时的本地降级路径；正常全站统一使用 BHNavMusic 单播放器 */
      cancelSeek();
      const nextUrl = t.audioUrl || '';
      if (store.activeSrc !== nextUrl) {
        audio.pause();
        store.activeSrc = nextUrl;
        store.playingIndex = nextUrl ? store.index : -1;
        if (nextUrl) {
          const resolved = resolvePlayableAudio(nextUrl);
          streamProxied = resolved.cors && resolved.src.includes('stream=1');
          streamFallbackUrl = resolved.fallback;
          if (resolved.cors) audio.crossOrigin = 'anonymous';
          else audio.removeAttribute('crossorigin');
          audio.src = resolved.src;
        } else {
          streamProxied = false;
          streamFallbackUrl = '';
          audio.removeAttribute('src');
          audio.load();
        }
        if (timeEl) timeEl.textContent = '0:00';
        if (durEl) durEl.textContent = '0:00';
        progress(0);
      }
    }
    syncPlayStateUI();
    syncMini();
    if (drawerEl && !drawerEl.inert) buildDrawer();
  }

  function playAudio() {
    const t = currentTrack();
    if (!t || !t.audioUrl) {
      say('当前曲目未配置音源');
      syncPlayStateUI();
      return;
    }
    tryAttachAnalyser();
    if (engine && typeof engine.play === 'function') {
      try {
        const p = engine.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            say('浏览器拦截了自动播放，请点击播放按钮');
            syncPlayStateUI();
          });
        }
      } catch (_) {
        syncPlayStateUI();
      }
      return;
    }
    if (!store.activeSrc) showTrack({ loadAudio: true });
    audio
      .play()
      .then(() => {
        store.hasPlayed = true;
        store.playingIndex = store.index;
        store.activeSrc = t.audioUrl || '';
        tryAttachAnalyser();
        syncPlayStateUI();
        syncMini();
      })
      .catch(() => {
        say('浏览器拦截了自动播放，请点击播放按钮');
        syncPlayStateUI();
      });
  }

  /* ========================================================================
     A24 开局数字百分比滚筒动画（移植自 /tmp/a24src/layout.pretty.js dC() L18372-18755）
     ======================================================================== */
  function runA24Preloader() {
    if (destroyed) return;
    if (!gl) return;
    if (!preloaderEl || reducedMotion.matches) {
      store.introDone = true;
      page.classList.remove('is-booting', 'is-intro');
      gl.snapTo('rack');
      place();
      syncRackNav();
      signalIntroDone();
      return;
    }

    gl.intro();
    page.classList.add('is-intro');
    page.classList.remove('is-booting');

    const countWrap = preloaderEl.querySelector('[data-preloader-count]');
    const cells = [...countWrap.querySelectorAll('[data-preloader-cell]')].map((cell) => ({
      cell,
      kind: cell.getAttribute('data-preloader-cell'),
      shell: cell.querySelector('[data-preloader-shell]') || cell,
      inner: cell.querySelector('[data-preloader-inner]') || cell,
      widthPx: 0,
      shown: false,
      pos: 0,
    }));
    const drums = cells.filter((c) => c.kind === 'drum');
    const pctCell = cells.find((c) => c.kind === 'pct');
    const units = drums[drums.length - 1];
    const sideTexts = [...preloaderEl.querySelectorAll('[data-preloader-side-text]')];
    const sideGroups = [...preloaderEl.querySelectorAll('[data-preloader-side]')];
    const yearFrom = Number(preloaderEl.getAttribute('data-preloader-from')) || 2020;
    const yearTo = new Date().getFullYear();
    const yearCells = [...preloaderEl.querySelectorAll('[data-preloader-year]')].map((el) => {
      const inner = el.querySelector('[data-preloader-inner]') || el;
      const startDigit = Number(el.getAttribute('data-preloader-year')) || 0;
      inner.style.transform = 'translateY(' + -startDigit * A24_PRE.QS + '%)';
      return { el, inner, pos: startDigit };
    });

    /* 零依赖轻量 Tween 管理器（精确复现 A24 GSAP 缓动曲线） */
    const activeTweens = new Map();
    function tweenVal(key, from, to, durSec, easeName, delaySec, apply) {
      const start = performance.now() + (delaySec || 0) * 1000;
      const dur = Math.max(1, durSec * 1000);
      const ease = EASE_FN[easeName] || EASE_FN['power3.out'];
      activeTweens.set(key, { from, to, start, dur, ease, apply });
    }

    /* 测量各格自然宽度（加安全下限防字体未到时塌缩），按 A24 dC() 初始化：百/十位宽=0，个位从下推入（yPercent=QS→0） */
    const countFontPx = parseFloat(getComputedStyle(countWrap).fontSize) || 60;
    cells.forEach((c) => {
      c.cell.style.width = '';
      const measured = c.cell.getBoundingClientRect().width;
      const fallbackW = c.kind === 'pct' ? countFontPx * 0.56 : countFontPx * 0.72;
      c.widthPx = Math.max(measured, fallbackW);
    });
    drums.forEach((c) => {
      if (c !== units) {
        c.cell.style.width = '0px';
        c.shown = false;
      } else {
        c.shown = true;
        c.inner.style.transform = 'translateY(' + A24_PRE.QS + '%)';
      }
      c.shell.style.transform = 'translateY(0%)';
    });
    if (pctCell) {
      pctCell.shown = true;
      pctCell.inner.style.transform = 'translateY(100%)';
      pctCell.shell.style.transform = 'translateY(0%)';
    }
    sideTexts.forEach((el) => {
      el.style.transform = 'translateY(120%)';
    });
    sideGroups.forEach((el) => {
      el.style.transform = 'translateY(-50%)';
    });

    /* 初始 0% 推出（openAt: .30s, open: .38s power4.out）与两侧文字入场（side.in: .7s） */
    tweenVal('open-units', A24_PRE.QS, 0, A24_PRE.open, 'power4.out', A24_PRE.openAt, (v) => {
      units.inner.style.transform = 'translateY(' + v + '%)';
    });
    if (pctCell) {
      tweenVal('open-pct', 100, 0, A24_PRE.open, 'power4.out', A24_PRE.openAt, (v) => {
        pctCell.inner.style.transform = 'translateY(' + v + '%)';
      });
    }
    sideTexts.forEach((el, idx) => {
      tweenVal('side-in-' + idx, 120, 0, A24_PRE.side.in, 'power3.out', A24_PRE.openAt + idx * A24_PRE.side.inStagger, (v) => {
        el.style.transform = 'translateY(' + v + '%)';
      });
    });

    function unfoldCell(c, key) {
      if (c.shown) return;
      c.shown = true;
      tweenVal('w-' + key, 0, c.widthPx, A24_PRE.letter, 'power3.out', 0, (v) => {
        c.cell.style.width = v.toFixed(2) + 'px';
      });
    }

    function rollDrum(c, key, targetDigit, delaySec, durSec) {
      if (c.pos >= 10) {
        c.pos -= 10;
        c.inner.style.transform = 'translateY(' + -c.pos * A24_PRE.QS + '%)';
      }
      const nextPos = targetDigit > c.pos % 10 ? targetDigit : 10 + targetDigit;
      const fromPct = -c.pos * A24_PRE.QS;
      const toPct = -nextPos * A24_PRE.QS;
      c.pos = nextPos;
      tweenVal('roll-' + key, fromPct, toPct, durSec, 'power3.out', delaySec, (v) => {
        c.inner.style.transform = 'translateY(' + v + '%)';
      });
    }

    function setDigits(numStr, rollDur) {
      const padded = String(numStr).replace(/\D/g, '').slice(-3).padStart(3, ' ');
      drums.forEach((c, idx) => {
        const ch = padded[idx] || ' ';
        if (ch === ' ') return;
        const digit = parseInt(ch, 10);
        if (!c.shown) {
          const pre = Math.max(0, digit - 1);
          c.pos = pre;
          c.inner.style.transform = 'translateY(' + -pre * A24_PRE.QS + '%)';
          unfoldCell(c, 'd' + idx);
          if (pre === digit) return;
        }
        rollDrum(c, 'd' + idx, digit, (drums.length - 1 - idx) * A24_PRE.rollStagger, rollDur);
      });
      preloaderTelemetry.value = numStr + '%';
      preloaderTelemetry.log.push({ t: Math.round(performance.now() - startMs), val: numStr + '%' });
    }

    let currentYear = yearFrom;
    function updateYear(val) {
      const yr = Math.min(yearTo, Math.max(yearFrom, Math.round(val)));
      if (yr <= currentYear) return;
      currentYear = yr;
      const str = String(yr).padStart(yearCells.length, '0');
      yearCells.forEach((yc, i) => {
        const d = parseInt(str[i] || '0', 10);
        if (d !== yc.pos % 10) rollDrum(yc, 'y' + i, d, 0, A24_PRE.yearRoll);
      });
    }

    /* A24 轨道定位函数 z(cx, cy, r)（layout.pretty.js L18502-18520） */
    let theta = 0;
    let beatIdx = 0;
    let K = 0;
    let exiting = false;
    let exitLocked = false;
    const startMs = performance.now();
    let prevMs = startMs;
    const maxCountWidth = cells.reduce((acc, c) => acc + c.widthPx, 0);

    let pcVw = 0;
    let pcVh = 0;
    let pcH = 0;
    let pcBaseTop = 0;
    let pcNavBottom = 0;
    function measureCounterLayout() {
      pcVw = window.innerWidth;
      pcVh = window.innerHeight;
      pcH = countWrap.offsetHeight || Math.round(countFontPx * 1.15);
      pcBaseTop = countWrap.offsetTop || 28;
      const navEl = document.querySelector('.masthead');
      pcNavBottom = navEl ? navEl.getBoundingClientRect().bottom : 68;
    }
    measureCounterLayout();

    preloaderTelemetry.running = true;
    preloaderTelemetry.value = '0%';
    preloaderTelemetry.beatsFired = 0;
    preloaderTelemetry.log = [{ t: 0, val: '0%' }];

    function positionCounter() {
      if (exitLocked) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw !== pcVw || vh !== pcVh) measureCounterLayout();
      const H = pcH;
      const baseTop = pcBaseTop;
      const minY = Math.max(baseTop, pcNavBottom + H * A24_PRE.navGap);
      const maxY = vh - Math.max(36, baseTop);
      const anchor = gl && gl.introAnchor ? gl.introAnchor(gl.currentSlot) : null;
      const hasRec = !!(anchor && anchor.visible);
      const cx = hasRec ? anchor.x : vw * 0.5;
      const cy = hasRec ? anchor.y : vh * 0.5;
      const radius = hasRec ? anchor.radius : Math.min(vw, vh) * 0.18;

      const rx = radius + maxCountWidth * 0.5 + H * A24_PRE.discGap;
      const ry = radius + H * 0.5 + H * A24_PRE.discGap;
      const x = Math.min(vw - baseTop - maxCountWidth * 0.5, Math.max(baseTop + maxCountWidth * 0.5, cx - Math.sin(theta) * rx));
      const y = Math.min(maxY - H * 0.5, Math.max(minY + H * 0.5, cy + Math.cos(theta) * ry));
      countWrap.style.transform = 'translate3d(' + (x - vw * 0.5).toFixed(1) + 'px,' + (y - baseTop - H * 0.5).toFixed(1) + 'px,0)';
      preloaderTelemetry.theta = +theta.toFixed(3);
    }

    function beginExit() {
      if (exiting) return;
      exiting = true;
      updateYear(yearTo);
      const shownCells = cells.filter((c) => c.shown);
      const denom = Math.max(1, shownCells.length - 1);
      setTimeout(() => {
        if (!page.isConnected) return;
        exitLocked = true;
        /* A24 错峰上推退场（pushStagger .14，yPercent 0 → -110%） */
        shownCells.forEach((c, idx) => {
          const delay = (A24_PRE.pushStagger * idx) / denom;
          tweenVal('exit-c-' + idx, 0, -110, A24_PRE.exit, 'power3.in', delay, (v) => {
            c.shell.style.transform = 'translateY(' + v + '%)';
          });
        });
        sideTexts.forEach((el, idx) => {
          tweenVal('exit-s-' + idx, 0, -120, A24_PRE.exit, 'power3.in', idx * A24_PRE.side.outStagger, (v) => {
            el.style.transform = 'translateY(' + v + '%)';
          });
        });
        sideGroups.forEach((el, idx) => {
          tweenVal('exit-g-' + idx, -50, -72, A24_PRE.side.drift, 'power2.out', 0, (v) => {
            el.style.transform = 'translateY(' + v + '%)';
          });
        });
        /* 退场推开瞬间同步展开 Blo 4 槽唱片架 */
        store.introDone = true;
        gl.setMode('rack');
        if (idxEl) idxEl.textContent = pad2(store.index + 1);
        place();
        syncRackNav();
        setTimeout(() => {
          page.classList.remove('is-intro');
          preloaderTelemetry.running = false;
          cancelAnimationFrame(counterFrame);
          signalIntroDone();
        }, Math.round((A24_PRE.exit + A24_PRE.pushStagger + 0.12) * 1000));
      }, Math.round(A24_PRE.setOff * 1000));
    }

    /* A24 _e(now) 真实加载进度函数（layout.pretty.js L18651-18654） */
    function realLoadProgress(elapsedSec) {
      if (bootLoad.timedOut) return 1;
      let p;
      if (!bootLoad.playlistReady) {
        p = A24_PRE.sceneShare * Math.min(1, elapsedSec / A24_PRE.sceneCreep);
      } else if (bootLoad.coversTotal > 0) {
        p = A24_PRE.sceneShare + 0.1 + (bootLoad.coversLoaded / bootLoad.coversTotal) * (1 - A24_PRE.sceneShare - 0.1);
      } else {
        p = 1;
      }
      if (!bootLoad.fontsReady || !bootLoad.playlistReady) p = Math.min(p, 0.9);
      return Math.min(1, Math.max(0, p));
    }

    (function frame(now) {
      if (!page.isConnected) return;
      const dt = Math.min(0.1, Math.max(0.001, (now - prevMs) / 1000));
      prevMs = now;
      const elapsed = (now - startMs) / 1000;

      /* 推进所有活跃 Tween */
      activeTweens.forEach((tw, key) => {
        if (now < tw.start) return;
        const p = Math.min(1, (now - tw.start) / tw.dur);
        tw.apply(tw.from + (tw.to - tw.from) * tw.ease(p));
        if (p >= 1) activeTweens.delete(key);
      });

      /* A24 真实加载进度追赶曲线：r = min(_e(now), elapsed / minDuration)，K += (r - K) * (1 - exp(-chase * dt)) */
      const realP = realLoadProgress(elapsed);
      const timeCap = Math.min(1, elapsed / A24_PRE.minDuration);
      const targetProgress = Math.min(realP, timeCap);
      K += (targetProgress - K) * (1 - Math.exp(-A24_PRE.chase * dt));
      if (targetProgress >= 1 && K > 0.992) K = 1;

      /* 同步抬升中心入场光盘（A24 dC le.pose） */
      if (gl && gl.setIntroProgress) gl.setIntroProgress(K);

      /* 同步滚动右侧 4 位年份滚筒（cC 二次缓入缓出） */
      const cK = K < 0.5 ? 2 * K * K : 1 - Math.pow(-2 * K + 2, 2) / 2;
      updateYear(yearFrom + Math.floor(cK * (yearTo - yearFrom - 1) + 1e-6));

      /* 触发 4 拍百分比数字滚筒与圆弧轨道位移（按真实 K 从低到高严格递增） */
      const beat = A24_PRE.beats[beatIdx];
      if (beat && K >= beat.at && elapsed >= beat.after) {
        const val = beat.value
          ? beat.value
          : String(Math.max(12, Math.min(94, Math.round(Math.max(K, beat.at + 0.08) * 100))));
        setDigits(val, beat.roll);
        const nextTheta = Math.PI * ((beatIdx + 1) / A24_PRE.beats.length);
        tweenVal('theta', theta, nextTheta, beat.travel, 'power2.inOut', 0, (v) => {
          theta = v;
        });
        beatIdx += 1;
        preloaderTelemetry.beatsFired = beatIdx;
      }

      positionCounter();

      if (K >= 1 && beatIdx >= A24_PRE.beats.length && !exiting) {
        beginExit();
      }
      if (preloaderTelemetry.running) {
        counterFrame = requestAnimationFrame(frame);
      }
    })(startMs);
  }

  /* Blo 回架居中数字计数（00 → 100） */
  function countUpReturn(done, duration) {
    cancelAnimationFrame(counterFrame);
    const dur = duration || 930;
    const start = performance.now();
    (function step() {
      if (!page.isConnected) return;
      const t = Math.min(1, (performance.now() - start) / dur);
      if (countEl && stageEl) {
        const rect = stageEl.getBoundingClientRect();
        countEl.style.left = Math.max(30, window.innerWidth * 0.5 - rect.left) + 'px';
        countEl.style.top = stageEl.clientHeight * (1 - t * 0.5) + 'px';
      }
      if (idxEl) idxEl.textContent = pad2(Math.round(100 * t));
      if (t < 1) {
        counterFrame = requestAnimationFrame(step);
        return;
      }
      if (countEl) {
        countEl.style.removeProperty('left');
        countEl.style.removeProperty('top');
      }
      if (done) done();
    })();
  }

  function tryIntro() {
    if (destroyed) return;
    if (!gl || introClaimed || store.introDone || store.mode === 'player') return;
    if (!stagePainted && !reducedMotion.matches) {
      introPending = true;
      return;
    }
    introClaimed = true;
    runA24Preloader();
  }

  /* ---------- Blo 模式切换：enterPlayer / returnToRack / select ---------- */
  function enterPlayer() {
    if (!store.tracks.length || nowPlayingMode()) return;
    clearTimeout(timers.rise);
    clearTimeout(timers.out);
    clearTimeout(timers.in);
    store.mode = 'player';
    store.introDone = true;
    preloaderTelemetry.running = false;
    page.classList.remove('is-rack', 'is-booting', 'is-intro', 'is-returning', 'is-out', 'is-swap');
    page.classList.add('is-player', 'is-rise');
    toggleVolumePop(false);
    showTrack({ loadAudio: true });
    if (gl) {
      gl.setMode('player');
      timers.rise = setTimeout(() => {
        page.classList.remove('is-rise');
        reflow();
      }, gl.enterDuration || 1310);
    } else {
      page.classList.remove('is-rise');
    }
    const t = currentTrack();
    invalidateStageRects();
    strNeedsRedraw = true;
    if (t && t.audioUrl) playAudio();
    requestAnimationFrame(() => {
      reflow();
      tickVisualizer(performance.now(), true);
    });
  }

  function returnToRack(done) {
    if (!nowPlayingMode() || page.classList.contains('is-returning')) return;
    store.mode = 'rack';
    clearTimeout(timers.rise);
    clearTimeout(timers.out);
    clearTimeout(timers.in);
    say('');
    page.classList.remove('is-rise', 'is-out', 'is-swap');
    page.classList.add('is-returning');
    toggleDrawer(false);
    toggleVolumePop(false);
    const duration = gl ? gl.beginReturn() : 0;
    const finish = () => {
      page.classList.remove('is-returning', 'is-player');
      page.classList.add('is-rack');
      if (gl) gl.setMode('rack');
      if (idxEl) idxEl.textContent = pad2(store.index + 1);
      syncRackNav();
      syncMini();
      place();
      if (done) done();
    };
    if (duration) countUpReturn(finish, duration);
    else finish();
  }

  function syncGL() {
    if (!gl) return;
    RACK.forEach((_, slot) => {
      gl.setRackArt(slot, rackArt(slot));
    });
    syncPlayStateUI();
  }

  function shortestStep(from, to) {
    const n = store.tracks.length;
    if (n < RACK.length) return to - from;
    let diff = to - from;
    if (diff > n / 2) diff -= n;
    if (diff < -n / 2) diff += n;
    return diff;
  }

  function select(targetIndex, autoplay = false) {
    const n = store.tracks.length;
    if (!n || glBusy) return;
    const nextIdx = n >= RACK.length ? wrapIndex(targetIndex) : Math.max(0, Math.min(n - 1, targetIndex));
    if (nextIdx === store.index) {
      if (autoplay && !nowPlayingMode()) enterPlayer();
      return;
    }
    const nextTrack = store.tracks[nextIdx];
    const applySelection = (playNow) => {
      if (engine && typeof engine.selectTrack === 'function') {
        engine.selectTrack(nextIdx, playNow);
      } else {
        store.index = nextIdx;
        showTrack({ loadAudio: true });
        if (playNow) playAudio();
      }
    };
    const shouldPlay = !!(autoplay && nextTrack && nextTrack.audioUrl);

    if (nowPlayingMode()) {
      clearTimeout(timers.out);
      clearTimeout(timers.in);
      page.classList.remove('is-swap');
      page.classList.add('is-out');
      if (gl) {
        glBusy = true;
        gl.swapTo(nextTrack.cover || '', nextTrack.title || '', nextTrack.artist || 'BOHE', nextIdx, () => {
          applySelection(shouldPlay);
          syncGL();
          page.classList.remove('is-out');
          page.classList.add('is-swap');
          glBusy = false;
          timers.in = setTimeout(() => page.classList.remove('is-swap'), 640);
        });
      } else {
        applySelection(shouldPlay);
        page.classList.remove('is-out');
      }
      return;
    }

    const step = shortestStep(store.index, nextIdx);
    if (gl && Math.abs(step) <= 2 && step !== 0) {
      glBusy = true;
      gl.slide(
        step,
        (slot) => rackArt(slot, nextIdx),
        () => {
          applySelection(false);
          place();
          glBusy = false;
          if (autoplay) enterPlayer();
        }
      );
      return;
    }

    applySelection(false);
    syncGL();
    place();
    if (autoplay) enterPlayer();
  }

  function stepTrack(dir, autoplay = false) {
    const n = store.tracks.length;
    if (!n) return;
    if (store.shuffle && nowPlayingMode() && n > 1) {
      let pick = store.index;
      while (pick === store.index) pick = Math.floor(Math.random() * n);
      select(pick, autoplay);
      return;
    }
    select(store.index + dir, autoplay);
  }

  /* ---------- Blo followCaptions 主循环（脏检查 + translate3d + 后台休眠零消耗） ---------- */
  function followCaptions() {
    if (destroyed) return;
    if (!gl || !page.isConnected) return;
    if (document.hidden) {
      captionsFrame = 0;
      return;
    }
    tryIntro();
    const inPlayer = nowPlayingMode();
    const now = performance.now();

    if (inPlayer) {
      tickVisualizer(now);
      if (now - lastReflow > 180) {
        lastReflow = now;
        const m = gl.metrics();
        const selected = m[gl.currentSlot];
        reflow(selected);
      }
    } else if (caps.size && page.classList.contains('is-rack') && store.tracks.length && !page.classList.contains('is-intro')) {
      const m = gl.metrics();
      const inRack = true;
      RACK.forEach((_, slot) => {
        if (!store.tracks.length) return;
        const box = m[slot];
        const trackIdx = rackTrack(slot);
        const cap = trackIdx !== null ? caps.get(trackIdx) : null;
        if (!cap || !box) return;
        const cx = Math.round((box.left + box.right) / 2);
        const cy = Math.round(box.bottom + 8);
        const op = inRack && !glBusy && box.visible ? '1' : '0';
        const pe = op === '1' ? 'auto' : 'none';
        if (cap._cx !== cx || cap._cy !== cy) {
          cap._cx = cx;
          cap._cy = cy;
          cap.style.transform = 'translate3d(' + cx + 'px,' + cy + 'px,0) translateX(-50%)';
        }
        if (cap._op !== op) {
          cap._op = op;
          cap.style.opacity = op;
          cap.style.pointerEvents = pe;
        }
      });
    }

    captionsFrame = requestAnimationFrame(followCaptions);
  }

  /* ---------- A24 U_ / W_ 滚轮惯性状态机（/tmp/a24src/layout.pretty.js L12104-12163 原版移植：1 次拨动 = 精确 1 张，过滤触控板惯性尾波） ---------- */
  function normalizeWheelDelta(e) {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? null : 1;
    const dx = e.deltaX * (unit ?? window.innerWidth);
    const dy = e.deltaY * (unit ?? window.innerHeight);
    return Math.abs(dx) > Math.abs(dy) * 1.25 ? dx : dy;
  }

  const wheelGate = {
    armed: true,
    risingOnly: false,
    acc: 0,
    dir: 0,
    env: 0,
    peak: 0,
    ignoredCount: 0,
    lastStepAt: 0,
    lastEventAt: -1,
    idleTimer: 0,
    stepsFired: 0,
  };

  function resetWheelGate() {
    clearTimeout(wheelGate.idleTimer);
    wheelGate.idleTimer = 0;
    wheelGate.armed = true;
    wheelGate.risingOnly = false;
    wheelGate.acc = 0;
    wheelGate.dir = 0;
    wheelGate.env = 0;
    wheelGate.peak = 0;
    wheelGate.ignoredCount = 0;
    wheelGate.lastStepAt = 0;
    wheelGate.lastEventAt = -1;
  }

  function onWheel(e) {
    if (!page.classList.contains('is-rack') || page.classList.contains('is-intro') || page.classList.contains('is-drawer')) return;
    const delta = normalizeWheelDelta(e);
    const mag = Math.abs(delta);
    const now = performance.now();
    const gap = wheelGate.lastEventAt < 0 ? Infinity : now - wheelGate.lastEventAt;
    wheelGate.lastEventAt = now;

    clearTimeout(wheelGate.idleTimer);
    wheelGate.idleTimer = setTimeout(() => {
      wheelGate.idleTimer = 0;
      resetWheelGate();
    }, 220);

    const decayedEnv = gap === Infinity ? 0 : wheelGate.env * Math.exp(-gap / WHEEL.envelopeTau);
    if (mag < WHEEL.noiseFloor) {
      wheelGate.env = decayedEnv;
      return;
    }
    e.preventDefault();

    const isRising = mag > decayedEnv * 1.45;
    wheelGate.env = Math.max(mag, decayedEnv);

    /* 翻页动画进行中完全吞掉触控板惯性尾波，且递增 ignoredCount 防动画刚结束立刻误触发 */
    if (glBusy) {
      wheelGate.armed = false;
      wheelGate.acc = 0;
      wheelGate.ignoredCount += 1;
      wheelGate.peak = Math.max(wheelGate.peak, mag);
      return;
    }

    if (!wheelGate.armed) {
      wheelGate.ignoredCount += 1;
      wheelGate.peak = Math.max(wheelGate.peak, mag);
      const sinceStep = now - wheelGate.lastStepAt;
      const afterPause = gap >= 220 && sinceStep >= 380;
      const mouseNotch = gap >= 55 && mag >= 60 && mag >= wheelGate.peak * 0.92 && sinceStep >= 280;
      const newFlick = isRising && mag >= 18 && sinceStep >= 380;
      const sustained = sinceStep >= 560 && wheelGate.env >= wheelGate.peak * 0.85 && mag >= 16;
      if (!(afterPause || mouseNotch || newFlick || sustained)) return;
      wheelGate.armed = true;
      wheelGate.acc = 0;
      wheelGate.dir = 0;
      wheelGate.risingOnly = !(afterPause || mouseNotch || sustained);
    }

    const dir = delta > 0 ? 1 : -1;
    if (dir !== wheelGate.dir) {
      wheelGate.acc = 0;
      wheelGate.dir = dir;
    }
    wheelGate.acc += Math.min(wheelGate.risingOnly ? Math.max(0, mag - decayedEnv) : mag, WHEEL.eventCap);
    if (wheelGate.acc < WHEEL.stepThreshold) return;

    wheelGate.armed = false;
    wheelGate.risingOnly = false;
    wheelGate.acc = 0;
    wheelGate.lastStepAt = now;
    wheelGate.ignoredCount = 0;
    wheelGate.peak = mag;
    wheelGate.stepsFired += 1;
    stepTrack(dir, false);
  }

  /* ---------- 跟手 1:1 指针拖拽交互（拖多少光盘跟多少，松手最多切 1 张或弹性回位） ---------- */
  let ptrId = null;
  let ptrDownX = 0;
  let ptrDownY = 0;
  let ptrDownT = 0;
  let ptrDownSlot = -1;
  let ptrDragging = false;
  let ptrDragFrac = 0;

  function rackDragStepPx() {
    const w = stageEl ? stageEl.clientWidth : window.innerWidth;
    return Math.max(150, Math.min(280, w * 0.24));
  }

  if (canvasEl) {
    canvasEl.addEventListener('pointermove', (e) => {
      if (gl) gl.onPointerMove(e.clientX, e.clientY);
      if (ptrId !== e.pointerId || glBusy || !page.classList.contains('is-rack') || page.classList.contains('is-intro')) return;
      const dx = e.clientX - ptrDownX;
      const dy = e.clientY - ptrDownY;
      if (!ptrDragging) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.1) {
          ptrDragging = true;
          try { canvasEl.setPointerCapture(e.pointerId); } catch (_) {}
        } else {
          return;
        }
      }
      const stepPx = rackDragStepPx();
      ptrDragFrac = Math.max(-0.92, Math.min(0.92, dx / stepPx));
      if (gl && gl.setRackDrag) gl.setRackDrag(ptrDragFrac);
    });

    canvasEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      ptrId = e.pointerId;
      ptrDownX = e.clientX;
      ptrDownY = e.clientY;
      ptrDownT = performance.now();
      ptrDragging = false;
      ptrDragFrac = 0;
      ptrDownSlot = gl ? gl.onPointerDown(e.clientX, e.clientY) : -1;
    });

    canvasEl.addEventListener('pointerup', (e) => {
      if (gl) gl.onPointerUp();
      const wasTracked = ptrId === e.pointerId;
      const dx = e.clientX - ptrDownX;
      const dist = Math.hypot(dx, e.clientY - ptrDownY);
      const elapsed = Math.max(1, performance.now() - ptrDownT);
      const vx = Math.abs(dx) / elapsed;
      const wasDragging = ptrDragging;
      const frac = ptrDragFrac;
      const hitSlot = ptrDownSlot >= 0 ? ptrDownSlot : gl ? gl.pick(e.clientX, e.clientY) : -1;
      ptrId = null;
      ptrDownSlot = -1;
      ptrDragging = false;
      ptrDragFrac = 0;
      if (wasDragging) {
        try { canvasEl.releasePointerCapture(e.pointerId); } catch (_) {}
        if (!glBusy && (Math.abs(frac) >= 0.26 || (vx > 0.38 && Math.abs(dx) > 24))) {
          stepTrack(dx < 0 ? 1 : -1, false);
        } else if (gl && gl.cancelRackDrag) {
          gl.cancelRackDrag();
        }
        return;
      }
      if (!wasTracked || dist > 14 || glBusy || page.classList.contains('is-intro')) return;
      if (page.classList.contains('is-rack') && hitSlot >= 0) {
        if (hitSlot === CURRENT_SLOT) enterPlayer();
        else {
          const trackIdx = rackTrack(hitSlot);
          if (trackIdx !== null) select(trackIdx, false);
        }
      }
    });

    canvasEl.addEventListener('pointercancel', () => {
      if (gl) gl.onPointerUp();
      if (ptrDragging && gl && gl.cancelRackDrag) gl.cancelRackDrag();
      ptrId = null;
      ptrDownSlot = -1;
      ptrDragging = false;
      ptrDragFrac = 0;
    });

    canvasEl.addEventListener('pointerleave', () => {
      if (gl) gl.onPointerLeave();
    });
  }

  /* ---------- 控件与歌单标签事件绑定 ---------- */
  /* 启动时立刻从本地缓存回填未手填歌单名，首帧即展示真实歌单名 */
  discBtns.forEach((btn) => {
    if (!btn.dataset.name) {
      const plId = btn.getAttribute('data-pl-id');
      if (plId) {
        try {
          const cachedName = localStorage.getItem('blackh-mp-plname-' + plId);
          if (cachedName) btn.textContent = cachedName;
        } catch (_) {}
      }
    }
  });

  discBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      if (discBtns.length <= 1) {
        if (nowPlayingMode()) toggleDrawer();
        else toggleDrawer();
        return;
      }
      if (idx === store.discIndex && store.tracks.length) {
        toggleDrawer();
        return;
      }
      if (nowPlayingMode()) returnToRack();
      if (store.playlists.length) loadPlaylist(idx);
    });
  });

  if (stageEl) stageEl.addEventListener('wheel', onWheel, { passive: false });
  drawerToggles.forEach((btn) => btn.addEventListener('click', () => toggleDrawer()));
  if (thumbEl) thumbEl.addEventListener('click', () => toggleDrawer());
  if (drawerClose) drawerClose.addEventListener('click', () => toggleDrawer(false));
  if (drawerScrim) drawerScrim.addEventListener('click', () => toggleDrawer(false));
  if (drawerSearch) {
    drawerSearch.addEventListener('input', () => {
      store.drawerQuery = drawerSearch.value || '';
      buildDrawer();
    });
  }

  if (rackPrevBtn) rackPrevBtn.addEventListener('click', () => stepTrack(-1, false));
  if (rackNextBtn) rackNextBtn.addEventListener('click', () => stepTrack(1, false));
  if (prevBtn) prevBtn.addEventListener('click', () => stepTrack(-1, true));
  if (nextBtn) nextBtn.addEventListener('click', () => stepTrack(1, true));
  if (backRackBtn) backRackBtn.addEventListener('click', () => returnToRack());
  if (miniOpen) miniOpen.addEventListener('click', () => enterPlayer());

  const onTogglePlay = () => {
    const t = currentTrack();
    if (!t || !t.audioUrl) {
      say('当前曲目未配置音源');
      return;
    }
    if (engine && typeof engine.getSnapshot === 'function') {
      const s = engine.getSnapshot();
      if (s && s.playing) engine.pause();
      else playAudio();
      return;
    }
    if (audio.paused) playAudio();
    else audio.pause();
  };
  if (playBtn) playBtn.addEventListener('click', onTogglePlay);
  if (miniPlay) miniPlay.addEventListener('click', onTogglePlay);

  if (shuffleBtn) {
    shuffleBtn.addEventListener('click', () => {
      const next = !store.shuffle;
      if (engine && typeof engine.setPlayMode === 'function') {
        engine.setPlayMode(next ? 'shuffle' : 'list');
      } else {
        store.shuffle = next;
        syncModeButtons();
      }
      say(next ? '已开启随机播放' : '已关闭随机播放', 1400);
    });
  }
  if (repeatBtn) {
    repeatBtn.addEventListener('click', () => {
      const next = !store.repeat;
      if (engine && typeof engine.setPlayMode === 'function') {
        engine.setPlayMode(next ? 'single' : 'list');
      } else {
        store.repeat = next;
        syncModeButtons();
      }
      say(next ? '已开启单曲循环' : '已关闭单曲循环', 1400);
    });
  }
  if (engine && typeof engine.setVolume === 'function' && initialEngine && !initialEngine.hasPlayed && !initialEngine.playing) {
    engine.setVolume(defaultVolume / 100);
  }
  syncModeButtons();

  if (audio) {
    if (!engine) audio.volume = defaultVolume / 100;
    syncVolumeUI();
    onAudioEvent('play', syncPlayStateUI);
    onAudioEvent('pause', syncPlayStateUI);
    onAudioEvent('loadedmetadata', () => {
      if (durEl) durEl.textContent = fmt(audio.duration);
      syncPlayStateUI();
      syncMini();
    });
    onAudioEvent('timeupdate', () => {
      if (seekPointer !== null) return;
      if (timeEl) timeEl.textContent = fmt(audio.currentTime);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        progress(audio.currentTime / audio.duration);
      }
      syncLyrics(audio.currentTime);
      syncMini();
    });
  }

  if (volToggle) volToggle.addEventListener('click', (e) => { e.stopPropagation(); toggleVolumePop(); });
  if (volRange && audio) {
    volRange.addEventListener('input', () => {
      const v = Number(volRange.value) / 100;
      if (engine && typeof engine.setVolume === 'function') {
        engine.setVolume(v);
      } else {
        audio.volume = Math.min(1, Math.max(0, v));
        audio.muted = audio.volume <= 0.001;
      }
      syncVolumeUI();
    });
  }
  if (muteBtn && audio) {
    muteBtn.addEventListener('click', () => {
      if (engine && typeof engine.toggleMute === 'function') {
        engine.toggleMute();
      } else {
        audio.muted = !audio.muted;
        if (!audio.muted && audio.volume <= 0.001) audio.volume = 0.6;
      }
      syncVolumeUI();
    });
  }
  docClickHandler = (e) => {
    if (volWrap && volPop && !volPop.hidden && !volWrap.contains(e.target)) {
      toggleVolumePop(false);
    }
  };
  document.addEventListener('click', docClickHandler);

  if (seekEl && seekLine) {
    seekEl.addEventListener('pointerdown', (e) => {
      if (seekEl.disabled) return;
      cancelSeek();
      seekPointer = e.pointerId;
      try { if (seekEl.setPointerCapture) seekEl.setPointerCapture(e.pointerId); } catch (_) {}
      const rect = seekLine.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (e.clientX - rect.left) / (rect.width || 1)));
      seekDragProgress = p;
      seekEl.value = String(Math.round(p * 1000));
      seekLine.classList.add('is-dragging');
      drawSeek(p, 0);
      if (seekPreview && Number.isFinite(audio.duration) && audio.duration > 0) {
        seekPreview.hidden = false;
        seekPreview.textContent = fmt(p * audio.duration);
        seekPreview.style.left = (p * 100).toFixed(2) + '%';
      }
    });
    seekEl.addEventListener('pointermove', (e) => {
      if (seekEl.disabled) return;
      const rect = seekLine.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (e.clientX - rect.left) / (rect.width || 1)));
      if (seekPointer !== e.pointerId) {
        hoverProgress = p;
        strNeedsRedraw = true;
        tickVisualizer(performance.now(), true);
        if (seekPreview && Number.isFinite(audio.duration) && audio.duration > 0) {
          seekPreview.hidden = false;
          seekPreview.textContent = fmt(p * audio.duration);
          seekPreview.style.left = Math.round(p * 100) + '%';
        }
        return;
      }
      hoverProgress = -1;
      seekDragProgress = p;
      seekEl.value = String(Math.round(p * 1000));
      const dy = Math.max(-18, Math.min(18, e.clientY - (rect.top + rect.height / 2)));
      seekLift = dy;
      drawSeek(p, dy);
      if (seekPreview && Number.isFinite(audio.duration) && audio.duration > 0) {
        seekPreview.textContent = fmt(p * audio.duration);
        seekPreview.style.left = Math.round(p * 100) + '%';
      }
    });
    seekEl.addEventListener('pointerleave', () => {
      hoverProgress = -1;
      strNeedsRedraw = true;
      tickVisualizer(performance.now(), true);
      if (seekPointer === null && seekPreview) seekPreview.hidden = true;
    });
    seekEl.addEventListener('pointerup', () => {
      if (seekPointer === null) return;
      const p = seekDragProgress;
      seekEl.value = String(Math.round(p * 1000));
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        const target = p * audio.duration;
        if (engine && typeof engine.seek === 'function') engine.seek(target);
        else audio.currentTime = target;
      }
      settleSeek(p);
    });
    seekEl.addEventListener('pointercancel', cancelSeek);
  }

  keyHandler = (e) => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Escape' && page.classList.contains('is-drawer')) toggleDrawer(false);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      toggleDrawer(true);
      if (drawerSearch) drawerSearch.focus();
      return;
    }
    if (e.key === 'Escape') {
      if (page.classList.contains('is-drawer')) toggleDrawer(false);
      else if (nowPlayingMode()) returnToRack();
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepTrack(-1, nowPlayingMode());
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepTrack(1, nowPlayingMode());
    } else if (e.key === 'Enter' && page.classList.contains('is-rack') && !page.classList.contains('is-intro')) {
      e.preventDefault();
      enterPlayer();
    } else if (e.key === ' ') {
      e.preventDefault();
      if (page.classList.contains('is-rack') && !page.classList.contains('is-intro') && gl) {
        gl.toggleFlip();
      } else if (nowPlayingMode()) {
        onTogglePlay();
      }
    }
  };
  window.addEventListener('keydown', keyHandler);

  if (engine && typeof engine.subscribe === 'function') {
    engineUnsub = engine.subscribe(onEngineChange);
  }

  /* ---------- 启动 3D 舞台与音源 ---------- */
  if (canvasEl && stageEl) {
    try {
      gl = createDiscStage(canvasEl, { reducedMotion });
      page.classList.add('is-gl');
      gl.resize(stageEl.clientWidth, stageEl.clientHeight);
      if (gl.onFirstRender) {
        gl.onFirstRender(() => {
          stagePainted = true;
          if (introPending) tryIntro();
        });
      }
      if (typeof ResizeObserver === 'function') {
        resizeObs = new ResizeObserver(() => {
          if (destroyed || !gl || !stageEl) return;
          invalidateStageRects();
          strNeedsRedraw = true;
          gl.resize(stageEl.clientWidth, stageEl.clientHeight);
          place();
          reflow();
        });
        resizeObs.observe(stageEl);
        resizeObs.observe(canvasEl);
      }
      captionsFrame = requestAnimationFrame(followCaptions);
      visHandler = () => {
        if (destroyed) return;
        if (!document.hidden && !captionsFrame && gl && page.isConnected) {
          captionsFrame = requestAnimationFrame(followCaptions);
        }
      };
      document.addEventListener('visibilitychange', visHandler);
    } catch (_) {
      page.classList.remove('is-booting', 'is-intro');
      say('3D 舞台未能启动');
      signalIntroDone();
    }
  } else {
    page.classList.remove('is-booting', 'is-intro');
    signalIntroDone();
  }

  if (store.playlists.length) {
    bootLoad.sceneReady = !!gl;
    if (store.mode !== 'player' && !(initialEngine && initialEngine.playing)) tryIntro();
    loadPlaylist(0);
  } else {
    bootLoad.sceneReady = !!gl;
    if (engine && typeof engine.setQueue === 'function' && store.tracks.length) {
      engine.setQueue(store.tracks, { owner: 'music', preserve: true, index: 0 });
      syncFromEngine(engine.getSnapshot());
      syncModeButtons();
    }
    renderPlaylistMeta();
    showTrack();
    syncGL();
    bootLoad.playlistReady = true;
    trackInitialRackCovers();
    if (store.mode === 'player' && store.tracks.length && gl) {
      introClaimed = true;
      gl.snapTo('player', 0);
      page.classList.remove('is-booting', 'is-intro');
      signalIntroDone();
      clip();
      reflow();
    } else if (store.tracks.length) {
      place();
      tryIntro();
    } else {
      page.classList.remove('is-booting', 'is-intro');
      signalIntroDone();
    }
  }

  window.__MP_APP = {
    version: '4.8.0',
    wheelState: () => ({ armed: wheelGate.armed, stepsFired: wheelGate.stepsFired, env: +wheelGate.env.toFixed(2) }),
    get stage() { return gl; },
    mode: () => (nowPlayingMode() ? 'player' : page.classList.contains('is-intro') ? 'intro' : 'rack'),
    index: () => store.index,
    tracksCount: () => store.tracks.length,
    playlistsCount: () => store.playlists.length,
    preloaderState: () => ({
      running: preloaderTelemetry.running,
      value: preloaderTelemetry.value,
      theta: preloaderTelemetry.theta,
      beatsFired: preloaderTelemetry.beatsFired,
      log: preloaderTelemetry.log.slice(),
    }),
    countText: () => (idxEl ? idxEl.textContent : ''),
    metrics: () => (gl ? gl.metrics() : []),
    line: () => (gl ? gl.lineState() : null),
    perfInfo: () => (gl && gl.perfInfo ? gl.perfInfo() : null),
    visualizerState: () => ({
      engine: 'real-audio-elastic-string-canvas',
      enabled: store.visualizerEnabled,
      audioDriven: true,
      streamProxied,
      analyserActive: !!(analyserBound && analyser && audioCtx && audioCtx.state === 'running'),
      audioContextState: audioCtx ? audioCtx.state : 'uninitialized',
      audioPaused: audio ? audio.paused : true,
      audioCurrentTime: audio && Number.isFinite(audio.currentTime) ? +audio.currentTime.toFixed(2) : 0,
      audioDuration: audio && Number.isFinite(audio.duration) ? +audio.duration.toFixed(2) : 0,
      rms: +liveRms.toFixed(4),
      bass: +liveBass.toFixed(3),
      mid: +liveMid.toFixed(3),
      high: +liveHigh.toFixed(3),
      beatKick: +beatKick.toFixed(3),
      dragBlend: +dragBlend.toFixed(3),
      dragging: seekPointer !== null || seekReturn !== 0,
      pullPx: +livePull.toFixed(2),
      twangAmp: +twangAmp.toFixed(2),
      wavePeakPx: +lastWavePeakPx.toFixed(2),
      headYOffsetPx: +lastHeadOffsetPx.toFixed(2),
      isVizClass: seekLine ? seekLine.classList.contains('is-viz') : false,
      progress: +currentProgress.toFixed(3),
      canvasW: stringCanvas ? stringCanvas.width : 0,
      canvasH: stringCanvas ? stringCanvas.height : 0,
    }),
    previewVisualizer: (on, pos = 0.46) => {
      if (typeof pos === 'number') currentProgress = pos;
      strNeedsRedraw = true;
      tickVisualizer(performance.now(), true);
    },
    turn: () => (gl ? gl.getAngle() : 0),
    goTo: (i, auto) => select(i, !!auto),
    enterPlayer,
    exitPlayer: () => returnToRack(),
    toggleDrawer,
    toggleFlip: () => (gl ? gl.toggleFlip() : false),
  };

  return function cleanup() {
    if (destroyed) return;
    destroyed = true;
    if (engineUnsub) { try { engineUnsub(); } catch (_) {} engineUnsub = null; }
    audioUiListeners.forEach(([type, fn]) => { try { audio.removeEventListener(type, fn); } catch (_) {} });
    audioUiListeners.length = 0;
    if (resizeObs) { try { resizeObs.disconnect(); } catch (_) {} resizeObs = null; }
    if (docClickHandler) document.removeEventListener('click', docClickHandler);
    if (keyHandler) window.removeEventListener('keydown', keyHandler);
    if (visHandler) document.removeEventListener('visibilitychange', visHandler);
    clearTimeout(statusTimer);
    statusTimer = 0;
    Object.keys(timers).forEach((k) => { clearTimeout(timers[k]); timers[k] = 0; });
    if (captionsFrame) { cancelAnimationFrame(captionsFrame); captionsFrame = 0; }
    if (counterFrame) { cancelAnimationFrame(counterFrame); counterFrame = 0; }
    if (seekReturn) { cancelAnimationFrame(seekReturn); seekReturn = 0; }
    if (loadController && typeof loadController.abort === 'function') { try { loadController.abort(); } catch (_) {} }
    if (lyricController && typeof lyricController.abort === 'function') { try { lyricController.abort(); } catch (_) {} }
    if (gl && typeof gl.dispose === 'function') { try { gl.dispose(); } catch (_) {} }
    gl = null;
    /* 不暂停、不清空 src、不关闭共享 AudioContext：全站唯一播放器在下一页面继续同一首同一进度 */
    if (window.__MP_APP) window.__MP_APP = null;
    if (page.parentNode) page.remove();
  };
}

let activeMusicCleanup = null;
export function mountMusicRoom() {
  if (activeMusicCleanup) return activeMusicCleanup;
  const rawCleanup = initMusicRoom();
  const cleanup = function () {
    if (activeMusicCleanup === cleanup) activeMusicCleanup = null;
    if (typeof rawCleanup === 'function') rawCleanup();
  };
  activeMusicCleanup = cleanup;
  return cleanup;
}
export function unmountMusicRoom() {
  const cleanup = activeMusicCleanup;
  activeMusicCleanup = null;
  if (cleanup) cleanup();
}

window.BHMusicRoom = { mount: mountMusicRoom, unmount: unmountMusicRoom };

if (!window.__BH_PJAX_DEFER_AUTO__) {
  const auto = function () {
    const cleanup = mountMusicRoom();
    if (window.BHPjax && window.BHPjax.track) window.BHPjax.track(cleanup);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto, { once: true });
  else auto();
}
