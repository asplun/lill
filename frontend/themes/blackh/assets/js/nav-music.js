/* blackH · 全站导航音乐引擎 v1.0.0
   - 单一 Audio 实例 + 状态存储：首页 React NavMusic、内页导航音乐组件、PJAX 换页共用同一个播放状态
   - 真实音频源（Meting）走 <audio>，无音源曲目回退 WebAudio 氛围和弦
   - 只在用户手势内启动播放；进入音乐页时暂停并隐藏，离开后保持暂停状态
   - 内页 UI 复制首页 .nav-music / .nmc-* 结构，桌面悬停展开，390 收为圆盘触发播放 */
(function () {
  'use strict';
  if (window.BHNavMusic) return;

  var HOME_ENABLED_KEY = 'bohe-theme';
  var BRIDGE_URL = '/themes/blackh/bridge.js?v=1.8.0';
  var ASSET_PREFIX = '/themes/blackh/assets';

  function sample(name) { return ASSET_PREFIX + '/samples/' + name; }

  var PLACEHOLDER_DISC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#d8dce2"/><circle cx="16" cy="16" r="6" fill="#f9f9fa"/></svg>');

  var DEFAULT_TRACKS = [
    { id: 'trk-harbor', title: '雨停前的港口', artist: '薄荷电台', year: '2026', cover: PLACEHOLDER_DISC, durationSec: 192, chords: [[261.63, 329.63, 392.0, 493.88], [220.0, 293.66, 392.0, 440.0], [246.94, 329.63, 392.0, 493.88], [196.0, 293.66, 349.23, 440.0]] },
    { id: 'trk-drip', title: '十一点的挂耳', artist: '林间慢行', year: '2026', cover: sample('art-warm-coffee.jpg'), durationSec: 164, chords: [[293.66, 369.99, 440.0, 554.37], [246.94, 329.63, 440.0, 493.88], [220.0, 293.66, 369.99, 493.88], [196.0, 293.66, 369.99, 440.0]] },
    { id: 'trk-tide', title: '退潮后的石阶', artist: '海岸线录音', year: '2025', cover: sample('photo-1.jpg'), durationSec: 208, chords: [[220.0, 261.63, 329.63, 392.0], [174.61, 220.0, 261.63, 329.63], [196.0, 246.94, 293.66, 392.0], [261.63, 329.63, 392.0, 523.25]] },
    { id: 'trk-autumn', title: '深秋窗边的风', artist: '北窗', year: '2025', cover: sample('art-red-autumn.jpg'), durationSec: 186, chords: [[196.0, 246.94, 293.66, 369.99], [220.0, 261.63, 329.63, 440.0], [174.61, 220.0, 261.63, 349.23], [246.94, 293.66, 369.99, 493.88]] },
    { id: 'trk-alley', title: '雨后窄巷回声', artist: '旧城胶片', year: '2024', cover: sample('art-portrait-alley.jpg'), durationSec: 174, chords: [[233.08, 293.66, 349.23, 440.0], [196.0, 233.08, 293.66, 392.0], [174.61, 220.0, 261.63, 329.63], [220.0, 261.63, 349.23, 440.0]] },
    { id: 'trk-mist', title: '清晨森林雾气', artist: '雾色电波', year: '2024', cover: sample('art-vivid-forest.jpg'), durationSec: 215, chords: [[246.94, 293.66, 369.99, 440.0], [196.0, 246.94, 329.63, 392.0], [220.0, 277.18, 329.63, 440.0], [293.66, 369.99, 440.0, 587.33]] },
    { id: 'trk-sunset', title: '晚风穿过老街', artist: '南岸', year: '2024', cover: sample('art-warm-sunset.jpg'), durationSec: 182, chords: [[261.63, 311.13, 392.0, 466.16], [220.0, 261.63, 329.63, 392.0], [174.61, 220.0, 261.63, 349.23], [196.0, 246.94, 293.66, 392.0]] }
  ];
  var DEFAULT_CHORDS = DEFAULT_TRACKS[0].chords;
  var PLAY_MODES = ['list', 'single', 'shuffle'];
  var PLAY_MODE_LABEL = { list: '列表循环', single: '单曲循环', shuffle: '随机播放' };

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function num(v, fallback) { var n = Number(v); return Number.isFinite(n) ? n : fallback; }
  function fmtTime(sec) {
    var safe = Math.max(0, Math.floor(num(sec, 0)));
    var m = Math.floor(safe / 60);
    var s = safe % 60;
    return m + ':' + (s < 10 ? '0' + s : '' + s);
  }
  function coverUrl(raw) {
    var u = String(raw || '').trim();
    if (!u) return sample('fallback-mist.jpg');
    if (/\/meting(?:\.php)?\b/i.test(u) && /[?&]type=pic\b/i.test(u)) {
      u = u.replace(/([?&]param=)(?:800y800|600y600|500y500)\b/i, '$1240y240');
    }
    if (/^(https?:)?\/\//i.test(u) || u.indexOf('data:') === 0 || u.indexOf('blob:') === 0) return u;
    if (u.indexOf(ASSET_PREFIX + '/') === 0) return u;
    if (u.indexOf('/samples/') === 0 || u.indexOf('/fonts/') === 0 || u.indexOf('/brand/') === 0) return ASSET_PREFIX + u;
    if (u.charAt(0) === '/') return u;
    return ASSET_PREFIX + '/samples/' + u.replace(/^samples\//, '');
  }
  function normalizeTrack(raw, idx) {
    if (!raw || typeof raw !== 'object') return null;
    var title = String(raw.title || raw.name || '').trim();
    if (!title) return null;
    var audioUrl = raw.audioUrl ? String(raw.audioUrl).trim() : '';
    var dur = Math.max(0, num(raw.durationSec, 0));
    return {
      id: String(raw.id || ('trk-' + (idx + 1))),
      title: title,
      artist: String(raw.artist || raw.author || '薄荷电台').trim() || '薄荷电台',
      year: String(raw.year || ''),
      cover: coverUrl(raw.cover || raw.pic),
      durationSec: dur > 0 ? dur : (audioUrl ? 0 : 180),
      chords: Array.isArray(raw.chords) && raw.chords.length ? raw.chords : DEFAULT_CHORDS,
      lyrics: String(raw.lyrics || raw.lrc || raw.lyric || '').trim(),
      audioUrl: audioUrl
    };
  }
  function normalizeTracks(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (raw, i) {
      var t = normalizeTrack(raw, i);
      if (t) out.push(t);
    });
    return out.length ? out : DEFAULT_TRACKS.map(function (t, i) { return normalizeTrack(t, i); });
  }
  function tracksKey(list) {
    if (!list || !list.length) return '0';
    return list.length + ':' + (list[0].id || list[0].title) + ':' + (list[list.length - 1].id || list[list.length - 1].title);
  }

  var state = {
    tracks: normalizeTracks(DEFAULT_TRACKS),
    trackIndex: 0,
    playing: false,
    currentTime: 0,
    volume: 0.72,
    muted: false,
    playMode: 'list',
    audioDuration: 0,
    enabled: true,
    tracksLoaded: false,
    hasPlayed: false,
    queueOwner: 'home',
    activeSrc: ''
  };
  var audioEl = null;
  var audioCtx = null;
  var masterGain = null;
  var synthFilter = null;
  var chordTimer = 0;
  var chordStep = 0;
  var tickTimer = 0;
  var lastTickAt = 0;
  var historyStack = [];
  var subs = new Set();
  var snapshot = null;
  var tracksPromise = null;
  var pendingSeek = null;
  var currentSrcRaw = '';
  var streamFallbackUrl = '';
  var streamProxied = false;
  var mediaSource = null;
  var analyser = null;
  var analyserBound = false;
  var freqBins = null;
  var timeBins = null;

  function currentTrack() {
    return state.tracks[state.trackIndex] || state.tracks[0] || DEFAULT_TRACKS[0];
  }
  function currentDuration() {
    var t = currentTrack();
    if (t && t.audioUrl && state.audioDuration > 0) return state.audioDuration;
    return (t && t.durationSec) || 180;
  }

  /* ---------- 真实音频（全站唯一 <audio> 实例：首页/内页/音乐页共用） ---------- */
  function liveCurrentTime() {
    var t = currentTrack();
    var src = t && t.audioUrl ? t.audioUrl.trim() : '';
    if (audioEl && src && currentSrcRaw === src && audioEl.readyState >= 1 && Number.isFinite(audioEl.currentTime)) {
      return Math.max(0, audioEl.currentTime);
    }
    return state.currentTime;
  }
  function resolveSource(rawUrl) {
    var raw = String(rawUrl || '').trim();
    if (!raw) return { src: '', cors: false, fallback: '' };
    try {
      var parsed = new URL(raw, window.location.origin);
      var isSameOrigin = parsed.origin === window.location.origin;
      var isMetingUrl = /\/meting(?:\.php)?$/i.test(parsed.pathname) && parsed.searchParams.get('type') === 'url';
      if (isSameOrigin && isMetingUrl) {
        parsed.searchParams.set('stream', '1');
        parsed.searchParams.set('_v', String(Date.now()));
        return { src: parsed.toString(), cors: true, fallback: raw };
      }
      return { src: raw, cors: isSameOrigin, fallback: '' };
    } catch (e) {
      return { src: raw, cors: false, fallback: '' };
    }
  }
  function applyPendingSeek() {
    if (!audioEl || pendingSeek == null) return;
    var sec = pendingSeek;
    if (!(sec > 0.05)) { pendingSeek = null; return; }
    if (audioEl.readyState < 1) return;
    try {
      var d = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : Math.max(sec + 1, sec);
      var target = Math.min(sec, Math.max(0, d - 0.05));
      audioEl.currentTime = target;
      state.currentTime = target;
    } catch (e) {}
    pendingSeek = null;
  }
  function clearAudioSource() {
    currentSrcRaw = '';
    streamFallbackUrl = '';
    streamProxied = false;
    state.activeSrc = '';
    state.audioDuration = 0;
    if (audioEl) {
      try { audioEl.pause(); audioEl.removeAttribute('src'); audioEl.load(); } catch (e) {}
    }
  }
  function ensureAudioEl(src) {
    if (typeof window === 'undefined') return null;
    if (!audioEl) {
      audioEl = new Audio();
      audioEl.preload = 'metadata';
      audioEl.addEventListener('loadedmetadata', function () {
        if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
          state.audioDuration = audioEl.duration;
        }
        applyPendingSeek();
        notify();
      });
      audioEl.addEventListener('durationchange', function () {
        if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
          state.audioDuration = audioEl.duration;
        }
        applyPendingSeek();
        notify();
      });
      audioEl.addEventListener('ended', function () {
        var t = currentTrack();
        if (!t || !t.audioUrl || state.playMode === 'single') return;
        advanceOnEnd();
      });
      audioEl.addEventListener('error', function () {
        if (!audioEl || !streamFallbackUrl) return;
        var fb = streamFallbackUrl;
        streamFallbackUrl = '';
        streamProxied = false;
        currentSrcRaw = '';
        try { audioEl.removeAttribute('crossorigin'); } catch (e) {}
        try {
          audioEl.src = fb;
          if (state.playing) {
            var p = audioEl.play();
            if (p && typeof p.catch === 'function') p.catch(function () {});
          }
        } catch (e) {}
      });
    }
    if (src) {
      var raw = String(src).trim();
      if (raw && currentSrcRaw !== raw) {
        var resolved = resolveSource(raw);
        currentSrcRaw = raw;
        state.activeSrc = raw;
        streamProxied = !!(resolved.cors && resolved.src !== raw);
        streamFallbackUrl = resolved.fallback || '';
        try {
          if (resolved.cors) audioEl.crossOrigin = 'anonymous';
          else audioEl.removeAttribute('crossorigin');
        } catch (e) {}
        audioEl.src = resolved.src;
        state.audioDuration = 0;
      }
    }
    audioEl.volume = clamp(state.volume, 0, 1);
    audioEl.muted = state.muted;
    audioEl.loop = state.playMode === 'single';
    return audioEl;
  }
  function ensureAnalyser() {
    var el = ensureAudioEl(null);
    if (!el) return null;
    var ctx = ensureAudioCtx();
    if (!ctx) return null;
    try {
      if (ctx.state === 'suspended') { ctx.resume().catch(function () {}); }
      if (!analyserBound) {
        mediaSource = ctx.createMediaElementSource(el);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.62;
        mediaSource.connect(analyser);
        analyser.connect(ctx.destination);
        freqBins = new Uint8Array(analyser.frequencyBinCount);
        timeBins = new Uint8Array(analyser.fftSize);
        analyserBound = true;
      }
    } catch (e) {
      analyser = null;
    }
    return analyserBound ? {
      ctx: audioCtx,
      source: mediaSource,
      analyser: analyser,
      freqBins: freqBins,
      timeBins: timeBins,
      proxied: streamProxied
    } : null;
  }

  /* ---------- WebAudio 氛围和弦（无真实音源曲目回退） ---------- */
  function computeGain(isPlaying, vol, isMuted) {
    if (!isPlaying || isMuted || vol <= 0.001) return 0.0001;
    return Math.max(0.0001, Math.min(0.16, vol * 0.13));
  }
  function syncMasterGain(isPlaying, vol, isMuted, tau) {
    if (!audioCtx || !masterGain) return;
    try {
      var target = computeGain(isPlaying, vol, isMuted);
      masterGain.gain.cancelScheduledValues(audioCtx.currentTime);
      masterGain.gain.setTargetAtTime(target, audioCtx.currentTime, tau || 0.08);
    } catch (e) {}
  }
  function ensureAudioCtx() {
    if (audioCtx) return audioCtx;
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
    synthFilter = audioCtx.createBiquadFilter();
    synthFilter.type = 'lowpass';
    synthFilter.frequency.value = 920;
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.0001;
    synthFilter.connect(masterGain);
    masterGain.connect(audioCtx.destination);
    return audioCtx;
  }
  function triggerChord(chord) {
    if (!audioCtx || !synthFilter) return;
    var now = audioCtx.currentTime;
    (chord && chord.length ? chord : DEFAULT_CHORDS[0]).forEach(function (freq, idx) {
      if (!audioCtx) return;
      var osc = audioCtx.createOscillator();
      var env = audioCtx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      env.gain.setValueAtTime(0.0001, now + idx * 0.14);
      env.gain.exponentialRampToValueAtTime(idx === 0 ? 0.22 : 0.11, now + idx * 0.14 + 0.65);
      env.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 3.1);
      osc.connect(env);
      env.connect(synthFilter);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 3.25);
    });
  }
  function stopChordScheduler() {
    if (chordTimer) {
      clearInterval(chordTimer);
      chordTimer = 0;
    }
  }
  function startChordScheduler() {
    stopChordScheduler();
    chordStep = 0;
    var chords = currentTrack().chords && currentTrack().chords.length ? currentTrack().chords : DEFAULT_CHORDS;
    triggerChord(chords[0]);
    chordTimer = setInterval(function () {
      if (!state.playing) return;
      var list = currentTrack().chords && currentTrack().chords.length ? currentTrack().chords : DEFAULT_CHORDS;
      chordStep = (chordStep + 1) % list.length;
      triggerChord(list[chordStep]);
    }, 2800);
  }

  /* ---------- 播放控制 ---------- */
  function startSynth() {
    var ctx = ensureAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try { ctx.resume(); } catch (e) {}
    }
    syncMasterGain(true, state.volume, state.muted, 0.22);
    startChordScheduler();
  }
  function stopSynth() {
    stopChordScheduler();
    syncMasterGain(false, state.volume, state.muted, 0.14);
  }
  function startPlayback() {
    var t = currentTrack();
    var src = t && t.audioUrl ? t.audioUrl.trim() : '';
    if (src) {
      var el = ensureAudioEl(src);
      if (!el) { state.playing = false; return; }
      state.hasPlayed = true;
      el.muted = state.muted;
      el.volume = clamp(state.volume, 0, 1);
      el.loop = state.playMode === 'single';
      if (audioCtx && audioCtx.state === 'suspended') {
        try { audioCtx.resume(); } catch (e) {}
      }
      applyPendingSeek();
      var promise = el.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(function () {
          if (state.playing) { state.playing = false; notify(); }
        });
      }
      return promise;
    }
    startSynth();
  }
  function stopPlayback() {
    if (audioEl) { try { audioEl.pause(); } catch (e) {} }
    stopSynth();
  }
  function resetAudioForTrack() {
    var t = currentTrack();
    var src = t && t.audioUrl ? t.audioUrl.trim() : '';
    state.currentTime = 0;
    pendingSeek = null;
    if (audioEl) { try { audioEl.pause(); } catch (e) {} }
    stopChordScheduler();
    if (src) {
      ensureAudioEl(src);
      state.activeSrc = src;
      if (audioEl) {
        audioEl.loop = state.playMode === 'single';
        try { audioEl.currentTime = 0; } catch (e) {}
        state.audioDuration = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 0;
      }
    } else {
      clearAudioSource();
    }
    if (state.playing) startPlayback();
  }
  function pickShuffleIndex(current) {
    var count = state.tracks.length || 1;
    if (count <= 1) return 0;
    var next = current;
    while (next === current) next = Math.floor(Math.random() * count);
    return next;
  }
  function advanceOnEnd() {
    var mode = state.playMode;
    if (mode === 'single') {
      state.currentTime = 0;
      if (currentTrack().audioUrl) {
        if (audioEl) { try { audioEl.currentTime = 0; } catch (e) {} }
      } else if (state.playing) {
        startChordScheduler();
      }
      notify();
      return;
    }
    if (mode === 'shuffle') {
      historyStack.push(state.trackIndex);
      if (historyStack.length > 20) historyStack.shift();
      state.trackIndex = pickShuffleIndex(state.trackIndex);
    } else {
      state.trackIndex = (state.trackIndex + 1) % (state.tracks.length || 1);
    }
    resetAudioForTrack();
    notify();
  }
  function ensureTickTimer() {
    if (tickTimer) return;
    lastTickAt = performance.now();
    tickTimer = setInterval(tick, 100);
  }
  function stopTickTimer() {
    if (tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
  }
  function tick() {
    if (!state.playing) return;
    var t = currentTrack();
    var src = t && t.audioUrl ? t.audioUrl.trim() : '';
    if (audioEl && audioEl.getAttribute('src') && (src || !audioEl.paused)) {
      var dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 0;
      if (dur <= 0) return;
      if (audioEl.currentTime !== state.currentTime) {
        state.currentTime = Math.min(dur, Math.max(0, audioEl.currentTime));
        notify();
      }
      return;
    }
    var now = performance.now();
    var dt = Math.min(0.5, Math.max(0, (now - lastTickAt) / 1000));
    lastTickAt = now;
    var d = (t && t.durationSec) || 180;
    var next = state.currentTime + dt;
    if (next >= d) {
      if (state.playMode === 'single') {
        state.currentTime = 0;
        startChordScheduler();
      } else {
        advanceOnEnd();
        return;
      }
    } else {
      state.currentTime = next;
    }
    notify();
  }

  function play() {
    if (state.playing) return;
    state.playing = true;
    lastTickAt = performance.now();
    ensureTickTimer();
    var promise = startPlayback();
    notify();
    return promise;
  }
  function togglePlay() {
    if (state.playing) pause();
    else play();
  }
  function pause() {
    if (!state.playing) return;
    state.currentTime = liveCurrentTime();
    state.playing = false;
    stopPlayback();
    notify();
  }
  function skipNext() {
    state.currentTime = 0;
    if (state.playMode === 'shuffle') {
      historyStack.push(state.trackIndex);
      if (historyStack.length > 20) historyStack.shift();
      state.trackIndex = pickShuffleIndex(state.trackIndex);
    } else {
      state.trackIndex = (state.trackIndex + 1) % (state.tracks.length || 1);
    }
    resetAudioForTrack();
    notify();
  }
  function skipPrev() {
    state.currentTime = 0;
    if (state.playMode === 'shuffle' && historyStack.length) {
      state.trackIndex = historyStack.pop();
    } else {
      var count = state.tracks.length || 1;
      state.trackIndex = (state.trackIndex - 1 + count) % count;
    }
    resetAudioForTrack();
    notify();
  }
  function selectTrack(index, autoPlay) {
    var count = state.tracks.length || 1;
    var normalized = ((Math.floor(index) % count) + count) % count;
    var changed = normalized !== state.trackIndex;
    state.trackIndex = normalized;
    state.currentTime = 0;
    if (changed) resetAudioForTrack();
    if (autoPlay && !state.playing) {
      state.playing = true;
      lastTickAt = performance.now();
      ensureTickTimer();
      startPlayback();
    }
    notify();
  }
  function seek(seconds) {
    var d = currentDuration();
    var clamped = clamp(num(seconds, 0), 0, d);
    state.currentTime = clamped;
    var t = currentTrack();
    var src = t && t.audioUrl ? t.audioUrl.trim() : '';
    if (src && audioEl && currentSrcRaw === src) {
      try { audioEl.currentTime = clamped; } catch (e) {}
    } else if (state.playing && audioCtx) {
      var chords = t.chords && t.chords.length ? t.chords : DEFAULT_CHORDS;
      chordStep = Math.floor(clamped / 2.8) % chords.length;
      triggerChord(chords[chordStep]);
    }
    notify();
  }
  function seekRatio(ratio) {
    seek(clamp(num(ratio, 0), 0, 1) * currentDuration());
  }
  function setVolume(v) {
    state.volume = clamp(num(v, state.volume), 0, 1);
    if (state.volume > 0.001 && state.muted) state.muted = false;
    if (audioEl) { audioEl.volume = state.volume; audioEl.muted = state.muted; }
    syncMasterGain(state.playing, state.volume, state.muted, 0.08);
    notify();
  }
  function toggleMute() {
    if (state.muted) {
      state.muted = false;
      if (state.volume <= 0.01) state.volume = 0.65;
    } else {
      state.muted = true;
    }
    if (audioEl) { audioEl.volume = state.volume; audioEl.muted = state.muted; }
    syncMasterGain(state.playing, state.volume, state.muted, 0.08);
    notify();
  }
  function setPlayMode(mode) {
    if (PLAY_MODES.indexOf(mode) === -1) return;
    state.playMode = mode;
    if (audioEl) audioEl.loop = mode === 'single';
    notify();
  }
  function cyclePlayMode() {
    var idx = PLAY_MODES.indexOf(state.playMode);
    setPlayMode(PLAY_MODES[(idx + 1) % PLAY_MODES.length]);
  }

  function setTracks(list, config) {
    if (state.queueOwner === 'music' && state.tracksLoaded && !(config && config.force)) return;
    var enabled = !config || config.enabled !== false;
    if (!enabled) {
      state.enabled = false;
      pause();
      notify();
      return;
    }
    var nextTracks = normalizeTracks(list);
    state.queueOwner = 'home';
    var changed = tracksKey(nextTracks) !== tracksKey(state.tracks);
    state.enabled = true;
    state.tracksLoaded = true;
    if (changed) {
      var cur = currentTrack();
      var matchIdx = -1;
      for (var i = 0; i < nextTracks.length; i++) {
        if (sameTrackKey(nextTracks[i], cur)) { matchIdx = i; break; }
      }
      if (matchIdx >= 0 && (state.playing || state.currentTime > 0)) {
        nextTracks[matchIdx] = Object.assign({}, nextTracks[matchIdx], {
          audioUrl: cur.audioUrl || nextTracks[matchIdx].audioUrl,
          cover: cur.cover || nextTracks[matchIdx].cover,
          title: cur.title || nextTracks[matchIdx].title,
          artist: cur.artist || nextTracks[matchIdx].artist
        });
        state.tracks = nextTracks;
        state.trackIndex = matchIdx;
      } else {
        var wasPlaying = state.playing;
        state.tracks = nextTracks;
        state.trackIndex = clamp(state.trackIndex, 0, nextTracks.length - 1);
        state.currentTime = 0;
        if (wasPlaying) resetAudioForTrack();
        else resetAudioIdle();
      }
    }
    notify();
  }
  function resetAudioIdle() {
    var t = currentTrack();
    var src = t && t.audioUrl ? t.audioUrl.trim() : '';
    pendingSeek = null;
    if (src) {
      ensureAudioEl(src);
      state.activeSrc = src;
      if (audioEl) { try { audioEl.pause(); } catch (e) {} }
    } else {
      clearAudioSource();
    }
  }
  function getThemeScope() {
    try {
      if (window.__LILL_SSR__ && window.__LILL_SSR__.scope && window.__LILL_SSR__.scope.theme) return window.__LILL_SSR__.scope.theme;
      if (window.__LILL_SCOPE__ && window.__LILL_SCOPE__.theme) return window.__LILL_SCOPE__.theme;
    } catch (e) {}
    return {};
  }
  function ensureTracks() {
    if (state.queueOwner === 'music' || state.tracksLoaded) return Promise.resolve();
    if (tracksPromise) return tracksPromise;
    var theme = getThemeScope();
    if (String(theme.homeMusicEnabled == null ? '1' : theme.homeMusicEnabled) === '0') {
      state.enabled = false;
      tracksPromise = Promise.resolve();
      notify();
      return tracksPromise;
    }
    if (state.tracksLoaded) return Promise.resolve();
    if (window.__BLACKH_DATA__ && Array.isArray(window.__BLACKH_DATA__.tracks) && window.__BLACKH_DATA__.tracks.length > 0) {
      setTracks(window.__BLACKH_DATA__.tracks, window.__BLACKH_DATA__.homeMusic || null);
      tracksPromise = Promise.resolve();
      return tracksPromise;
    }
    tracksPromise = import(BRIDGE_URL)
      .then(function (mod) { return mod.resolveHomeMusic(theme); })
      .then(function (res) { setTracks(res && res.tracks ? res.tracks : [], res && res.homeMusic ? res.homeMusic : null); })
      .catch(function (err) {
        try { console.warn('[BH NavMusic] tracks load failed', err); } catch (e) {}
        setTracks(DEFAULT_TRACKS, null);
      });
    return tracksPromise;
  }

  function sameTrackKey(a, b) {
    if (!a || !b) return false;
    var at = String(a.title || '').trim().toLowerCase();
    var bt = String(b.title || '').trim().toLowerCase();
    var aa = String(a.artist || '').trim().toLowerCase();
    var ba = String(b.artist || '').trim().toLowerCase();
    if (at && bt && at === bt && (!aa || !ba || aa === ba)) return true;
    if (a.audioUrl && b.audioUrl && String(a.audioUrl) === String(b.audioUrl)) return true;
    return false;
  }

  /* ---------- 音乐页共享队列：同一个队列/同一个 Audio，不做双播放器切换 ---------- */
  function setQueue(list, opts) {
    opts = opts || {};
    var nextTracks = normalizeTracks(list);
    if (!nextTracks.length) return false;
    var owner = opts.owner || 'music';
    var cur = currentTrack();
    var liveTime = liveCurrentTime();
    var matchIdx = -1;
    if (cur) {
      for (var i = 0; i < nextTracks.length; i++) {
        if (sameTrackKey(nextTracks[i], cur)) { matchIdx = i; break; }
      }
    }
    var preserve = opts.preserve !== false && state.tracksLoaded;
    var curActive = !!(cur && (state.playing || state.hasPlayed || liveTime > 0.05 || state.queueOwner === owner));
    if (preserve && curActive) {
      if (matchIdx >= 0) {
        var merged = nextTracks.slice();
        merged[matchIdx] = Object.assign({}, merged[matchIdx], {
          audioUrl: cur.audioUrl || merged[matchIdx].audioUrl,
          cover: cur.cover || merged[matchIdx].cover,
          title: cur.title || merged[matchIdx].title,
          artist: cur.artist || merged[matchIdx].artist,
          durationSec: cur.durationSec || merged[matchIdx].durationSec,
          lyrics: cur.lyrics || merged[matchIdx].lyrics
        });
        state.tracks = merged;
        state.trackIndex = matchIdx;
        state.tracksLoaded = true;
        state.enabled = true;
        state.queueOwner = owner;
        state.currentTime = liveTime;
        var keepSrc = (merged[matchIdx].audioUrl || '').trim();
        if (state.playing) {
          if (keepSrc && currentSrcRaw !== keepSrc) {
            ensureAudioEl(keepSrc);
            pendingSeek = liveTime > 0.05 ? liveTime : null;
            startPlayback();
          } else if (audioEl) {
            audioEl.loop = state.playMode === 'single';
          }
          ensureTickTimer();
        } else if (keepSrc) {
          if (currentSrcRaw !== keepSrc) {
            ensureAudioEl(keepSrc);
            pendingSeek = liveTime > 0.05 ? liveTime : null;
          }
          if (audioEl) audioEl.loop = state.playMode === 'single';
        }
        notify();
        return true;
      }
      if (state.playing && cur && cur.audioUrl) {
        var keep = nextTracks.slice();
        keep.unshift(Object.assign({}, cur));
        state.tracks = keep;
        state.trackIndex = 0;
        state.tracksLoaded = true;
        state.enabled = true;
        state.queueOwner = owner;
        notify();
        return true;
      }
    }
    state.tracks = nextTracks;
    state.tracksLoaded = true;
    state.enabled = true;
    state.queueOwner = owner;
    state.trackIndex = clamp(num(opts.index, 0), 0, nextTracks.length - 1);
    state.currentTime = 0;
    pendingSeek = null;
    state.hasPlayed = false;
    stopChordScheduler();
    if (audioEl) {
      try { audioEl.pause(); audioEl.currentTime = 0; } catch (e) {}
    }
    var nt = currentTrack();
    var nsrc = nt && nt.audioUrl ? nt.audioUrl.trim() : '';
    if (nsrc) {
      ensureAudioEl(nsrc);
      state.activeSrc = nsrc;
      if (audioEl) { try { audioEl.currentTime = 0; } catch (e) {} }
    } else {
      clearAudioSource();
    }
    state.playing = !!opts.autoplay && !!nsrc;
    lastTickAt = performance.now();
    if (state.playing) {
      ensureTickTimer();
      startPlayback();
    } else {
      stopTickTimer();
      stopSynth();
    }
    notify();
    return true;
  }

  /* ---------- 供 React useSyncExternalStore 消费的快照 ---------- */
  function buildSnapshot() {
    var t = currentTrack();
    var d = currentDuration();
    var cur = state.playing ? liveCurrentTime() : state.currentTime;
    return {
      playing: state.playing,
      hasPlayed: state.hasPlayed,
      queueOwner: state.queueOwner,
      trackIndex: state.trackIndex,
      track: t,
      tracks: state.tracks,
      currentTime: cur,
      duration: d,
      progress: d > 0 ? clamp(cur / d, 0, 1) : 0,
      volume: state.volume,
      muted: state.muted,
      playMode: state.playMode,
      togglePlay: togglePlay,
      nextTrack: skipNext,
      prevTrack: skipPrev,
      selectTrack: selectTrack,
      seek: seek,
      seekRatio: seekRatio,
      setVolume: setVolume,
      toggleMute: toggleMute,
      setPlayMode: setPlayMode,
      cyclePlayMode: cyclePlayMode
    };
  }
  function notify() {
    snapshot = buildSnapshot();
    subs.forEach(function (cb) { try { cb(); } catch (e) { console.error('[BH NavMusic] subscriber', e); } });
  }
  function subscribe(cb) {
    subs.add(cb);
    return function () { subs.delete(cb); };
  }
  function getSnapshot() {
    if (!snapshot) snapshot = buildSnapshot();
    return snapshot;
  }

  var engine = {
    getSnapshot: getSnapshot,
    subscribe: subscribe,
    play: play,
    pause: pause,
    togglePlay: togglePlay,
    nextTrack: skipNext,
    prevTrack: skipPrev,
    selectTrack: selectTrack,
    seek: seek,
    seekRatio: seekRatio,
    setVolume: setVolume,
    toggleMute: toggleMute,
    setPlayMode: setPlayMode,
    cyclePlayMode: cyclePlayMode,
    setTracks: setTracks,
    setQueue: setQueue,
    ensureTracks: ensureTracks,
    getAudioElement: function () { return ensureAudioEl(null); },
    ensureAnalyser: ensureAnalyser,
    formatTime: fmtTime,
    playModes: PLAY_MODES,
    modeLabel: function (m) { return PLAY_MODE_LABEL[m] || PLAY_MODE_LABEL.list; }
  };
  window.BHNavMusic = engine;

  /* ========================================================================
     内页导航音乐组件（vanilla DOM，复用同一 .nav-music / .nmc-* 结构与样式）
     ======================================================================== */
  var ICON_PLAY = '<svg class="bohe-icon" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.8 4.8L15.4 10L6.8 15.2V4.8Z"/></svg>';
  var ICON_PAUSE = '<svg class="bohe-icon" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="7.2" y1="5" x2="7.2" y2="15"/><line x1="12.8" y1="5" x2="12.8" y2="15"/></svg>';
  var ICON_PREV = '<svg class="bohe-icon" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4.8" y1="5.2" x2="4.8" y2="14.8"/><path d="M15 5.4L8.2 10L15 14.6V5.4Z"/></svg>';
  var ICON_NEXT = '<svg class="bohe-icon" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5.4L11.8 10L5 14.6V5.4Z"/><line x1="15.2" y1="5.2" x2="15.2" y2="14.8"/></svg>';
  var ICON_REPEAT = '<svg class="bohe-icon" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.6 3.8L16 6.1L13.6 8.4"/><path d="M4.2 9.4V8.2A2.1 2.1 0 0 1 6.3 6.1H15.8"/><path d="M6.4 16.2L4 13.9L6.4 11.6"/><path d="M15.8 10.6V11.8A2.1 2.1 0 0 1 13.7 13.9H4.2"/></svg>';
  var ICON_REPEAT_ONE = '<svg class="bohe-icon" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.6 3.8L16 6.1L13.6 8.4"/><path d="M4.2 9.4V8.2A2.1 2.1 0 0 1 6.3 6.1H15.8"/><path d="M6.4 16.2L4 13.9L6.4 11.6"/><path d="M15.8 10.6V11.8A2.1 2.1 0 0 1 13.7 13.9H4.2"/><path d="M9.4 9.1L10.3 8.4V11.7"/></svg>';
  var ICON_SHUFFLE = '<svg class="bohe-icon" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.8 14H5.6C6.8 14 7.8 13.3 8.5 12.2L11.5 7.8C12.2 6.7 13.2 6 14.4 6H16"/><path d="M13.9 4L16.1 6L13.9 8"/><path d="M3.8 6H5.6C6.7 6 7.6 6.6 8.3 7.5"/><path d="M16 14H14.4C13.3 14 12.4 13.4 11.7 12.5"/><path d="M13.9 12L16.1 14L13.9 16"/></svg>';
  function iconVolume(level) {
    var extra = level === 'muted'
      ? '<line x1="13.8" y1="7.8" x2="17.2" y2="12.2"/><line x1="17.2" y1="7.8" x2="13.8" y2="12.2"/>'
      : level === 'low'
        ? '<path d="M13.9 7.8C15 9 15 11 13.9 12.2"/>'
        : '<path d="M13.6 7.8C14.7 9 14.7 11 13.6 12.2"/><path d="M15.8 5.8C17.8 8 17.8 12 15.8 14.2"/>';
    return '<svg class="bohe-icon" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.2C3.2 7.65 3.65 7.2 4.2 7.2H6.7L10.4 4.3C10.75 4.02 11.2 4.28 11.2 4.72V15.28C11.2 15.72 10.75 15.98 10.4 15.7L6.7 12.8H4.2C3.65 12.8 3.2 12.35 3.2 11.8V8.2Z"/>' + extra + '</svg>';
  }
  function modeIcon(mode) { return mode === 'single' ? ICON_REPEAT_ONE : mode === 'shuffle' ? ICON_SHUFFLE : ICON_REPEAT; }
  function volumeLevel(snap) {
    var v = snap.muted ? 0 : snap.volume;
    return v <= 0.001 ? 'muted' : v < 0.5 ? 'low' : 'high';
  }

  var UI_TEMPLATE = '' +
    '<div class="nmc-surface">' +
      '<div class="nmc-player" role="region" aria-label="导航胶囊音乐播放器">' +
        '<button type="button" class="nmc-head-btn" data-music-head-btn aria-label="播放">' +
          '<span class="nmc-disc" data-playing="false" aria-hidden="true">' +
            '<img src="" alt="" class="nmc-disc-cover" decoding="async" draggable="false">' +
            '<span class="nmc-disc-core"></span>' +
          '</span>' +
          '<span class="nmc-title" data-music-title>—</span>' +
        '</button>' +
        '<div class="nmc-reveal-tray" data-music-controls-tray aria-hidden="true">' +
          '<div class="nmc-reveal-tray-inner">' +
            '<div class="nmc-transport" role="group" aria-label="播放控制">' +
              '<button type="button" class="nmc-btn" data-music-prev-btn aria-label="上一首" title="上一首">' + ICON_PREV + '</button>' +
              '<button type="button" class="nmc-play-btn" data-music-panel-play-btn data-playing="false" aria-pressed="false" aria-label="播放" title="播放">' + ICON_PLAY + '</button>' +
              '<button type="button" class="nmc-btn" data-music-next-btn aria-label="下一首" title="下一首">' + ICON_NEXT + '</button>' +
            '</div>' +
            '<div class="nmc-aux">' +
              '<button type="button" class="nmc-btn nmc-mode-btn" data-music-mode-btn data-play-mode="list" aria-label="切换播放模式" title="播放模式：列表循环">' + ICON_REPEAT + '</button>' +
              '<div class="nmc-volume-cluster" data-volume-open="false">' +
                '<button type="button" class="nmc-btn nmc-vol-trigger" data-music-volume-toggle data-muted="false" aria-expanded="false" aria-label="音量调节" title="音量 72%">' + iconVolume('high') + '</button>' +
                '<div class="nmc-vol-vertical" data-music-volume-drawer data-tone="default" role="dialog" aria-label="音量调节" hidden>' +
                  '<span class="nmc-vol-v-val" data-music-volume-val>72%</span>' +
                  '<div class="nmc-vol-v-slider" role="slider" aria-orientation="vertical" tabindex="0" aria-label="音量" aria-valuemin="0" aria-valuemax="100" aria-valuenow="72" data-music-volume-slider>' +
                    '<span class="nmc-vol-v-rail" aria-hidden="true"><span class="nmc-vol-v-fill"></span></span>' +
                    '<span class="nmc-vol-v-thumb" aria-hidden="true"></span>' +
                  '</div>' +
                  '<button type="button" class="nmc-vol-v-mute" data-music-mute-btn data-muted="false" aria-label="静音" title="点击静音">' + iconVolume('high') + '</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="nmc-edge-progress" role="slider" tabindex="-1" aria-label="播放进度" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" data-music-progress>' +
          '<span class="nmc-edge-rail" aria-hidden="true"><span class="nmc-edge-fill"></span></span>' +
          '<span class="nmc-edge-dot" aria-hidden="true"></span>' +
          '<div class="nmc-time-tip" data-tone="default" style="display:none">' +
            '<span data-music-time-current>0:00</span><span class="nmc-time-sep">/</span><span data-music-time-total>0:00</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';

  function createUI(slot) {
    var root = document.createElement('div');
    root.className = 'nav-music';
    root.setAttribute('data-nav-music', '');
    root.setAttribute('data-playing', 'false');
    root.setAttribute('data-track-index', '0');
    root.setAttribute('data-expanded', 'false');
    root.setAttribute('data-volume-open', 'false');
    root.setAttribute('data-tone', 'default');
    root.innerHTML = UI_TEMPLATE;
    slot.appendChild(root);

    var q = function (sel) { return root.querySelector(sel); };
    var player = q('.nmc-player');
    var headBtn = q('[data-music-head-btn]');
    var disc = q('.nmc-disc');
    var coverImg = q('.nmc-disc-cover');
    var titleEl = q('[data-music-title]');
    var tray = q('[data-music-controls-tray]');
    var trayInner = q('.nmc-reveal-tray-inner');
    var prevBtn = q('[data-music-prev-btn]');
    var playBtn = q('[data-music-panel-play-btn]');
    var nextBtn = q('[data-music-next-btn]');
    var modeBtn = q('[data-music-mode-btn]');
    var volumeCluster = q('.nmc-volume-cluster');
    var volumeBtn = q('[data-music-volume-toggle]');
    var volumeDrawer = q('[data-music-volume-drawer]');
    var volumeSlider = q('[data-music-volume-slider]');
    var volumeVal = q('[data-music-volume-val]');
    var volumeFill = q('.nmc-vol-v-fill');
    var volumeThumb = q('.nmc-vol-v-thumb');
    var muteBtn = q('[data-music-mute-btn]');
    var progressEl = q('[data-music-progress]');
    var progressFill = q('.nmc-edge-fill');
    var progressDot = q('.nmc-edge-dot');
    var timeTip = q('.nmc-time-tip');
    var timeCur = q('[data-music-time-current]');
    var timeDur = q('[data-music-time-total]');

    var mobileMq = window.matchMedia ? window.matchMedia('(max-width: 960px)') : null;
    var isMobile = mobileMq ? mobileMq.matches : window.innerWidth <= 960;
    var hoverOpen = false;
    var focusOpen = false;
    var tapOpen = false;
    var volumeOpen = false;
    var scrubbing = false;
    var scrubPreview = null;
    var draggingProgress = false;
    var draggingVolume = false;
    var leaveTimer = 0;
    var destroyed = false;
    var lastTrackId = '';
    var lastCover = '';

    function onMobileChange() {
      isMobile = mobileMq ? mobileMq.matches : window.innerWidth <= 960;
      if (isMobile) { hoverOpen = false; focusOpen = false; tapOpen = false; volumeOpen = false; }
      syncExpanded();
      render(engine.getSnapshot());
    }
    if (mobileMq) {
      if (mobileMq.addEventListener) mobileMq.addEventListener('change', onMobileChange);
      else if (mobileMq.addListener) mobileMq.addListener(onMobileChange);
    }

    function computeExpanded() {
      if (isMobile) return false;
      return !!(hoverOpen || focusOpen || tapOpen || volumeOpen || scrubbing);
    }
    function measureTray() {
      if (!trayInner) return 0;
      var w = Math.ceil(trayInner.getBoundingClientRect().width);
      return w > 0 ? w : 0;
    }
    function syncExpanded() {
      var expanded = computeExpanded();
      root.setAttribute('data-expanded', expanded ? 'true' : 'false');
      player.setAttribute('data-expanded', expanded ? 'true' : 'false');
      player.setAttribute('data-volume-open', volumeOpen ? 'true' : 'false');
      root.setAttribute('data-volume-open', volumeOpen ? 'true' : 'false');
      volumeCluster.setAttribute('data-volume-open', volumeOpen ? 'true' : 'false');
      volumeBtn.classList.toggle('is-open', volumeOpen);
      volumeBtn.setAttribute('aria-expanded', volumeOpen ? 'true' : 'false');
      volumeBtn.setAttribute('aria-label', volumeOpen ? '收起音量条' : ('音量调节'));
      volumeDrawer.hidden = !volumeOpen;
      var w = expanded ? measureTray() : 0;
      tray.style.width = w ? w + 'px' : '0px';
      tray.style.opacity = expanded ? '1' : '0';
      tray.style.pointerEvents = expanded ? 'auto' : 'none';
      trayInner.style.transform = expanded ? 'translateX(0)' : 'translateX(-6px)';
      tray.setAttribute('aria-hidden', expanded ? 'false' : 'true');
      [prevBtn, playBtn, nextBtn, modeBtn, volumeBtn, volumeSlider].forEach(function (el) {
        if (!el) return;
        el.tabIndex = expanded ? 0 : -1;
      });
      progressEl.tabIndex = expanded ? 0 : -1;
      progressEl.style.pointerEvents = expanded ? 'auto' : 'none';
      progressEl.style.opacity = expanded ? '1' : '0';
      progressEl.style.transform = expanded ? 'scaleX(1)' : 'scaleX(.86)';
    }

    function setHover(open) {
      if (isMobile) return;
      clearTimeout(leaveTimer);
      leaveTimer = 0;
      hoverOpen = open;
      syncExpanded();
    }
    function setHoverLeave() {
      if (isMobile) return;
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(function () {
        leaveTimer = 0;
        hoverOpen = false;
        syncExpanded();
      }, 150);
    }
    function collapseAll() {
      hoverOpen = false; focusOpen = false; tapOpen = false; volumeOpen = false;
      scrubbing = false; scrubPreview = null; draggingProgress = false; draggingVolume = false;
      syncExpanded();
    }

    function render(snap) {
      if (destroyed || !snap) return;
      var track = snap.track || DEFAULT_TRACKS[0];
      var playMode = snap.playMode || 'list';
      var playing = !!snap.playing;
      var volume = snap.volume;
      var muted = snap.muted;
      var effectiveVolume = muted ? 0 : volume;
      var volumePct = Math.round(effectiveVolume * 100);
      var progressPct = +(clamp(snap.progress || 0, 0, 1) * 100).toFixed(2);
      var expanded = computeExpanded();
      var showTimeTip = expanded && (scrubbing || scrubPreview !== null);
      var displayTime = scrubbing ? snap.currentTime : (scrubPreview ? scrubPreview.sec : snap.currentTime);
      var displayTipPct = Math.max(8, Math.min(92, (scrubbing ? progressPct : (scrubPreview ? scrubPreview.ratio * 100 : progressPct))));

      root.setAttribute('data-playing', playing ? 'true' : 'false');
      root.setAttribute('data-track-index', String(snap.trackIndex || 0));
      player.setAttribute('data-playing', playing ? 'true' : 'false');
      player.setAttribute('data-play-mode', playMode);
      player.setAttribute('data-scrubbing', showTimeTip ? 'true' : 'false');
      disc.setAttribute('data-playing', playing ? 'true' : 'false');

      if (lastTrackId !== track.id || lastCover !== track.cover) {
        lastTrackId = track.id;
        lastCover = track.cover;
        coverImg.src = track.cover;
        titleEl.textContent = track.title;
        if (expanded) syncExpanded();
      }

      var playLabel = playing ? ('暂停：' + track.title) : ('播放：' + track.title);
      var headAria = (isMobile && !expanded) ? ('播放或暂停：' + track.title) : playLabel;
      headBtn.setAttribute('aria-label', headAria);
      headBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      if (expanded) headBtn.removeAttribute('data-music-expand-trigger');
      else headBtn.setAttribute('data-music-expand-trigger', '');

      playBtn.setAttribute('data-playing', playing ? 'true' : 'false');
      playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
      playBtn.setAttribute('aria-label', playLabel);
      playBtn.title = playing ? '暂停' : '播放';
      playBtn.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;

      var modeMeta = PLAY_MODE_LABEL[playMode] || PLAY_MODE_LABEL.list;
      modeBtn.setAttribute('data-play-mode', playMode);
      modeBtn.classList.toggle('is-active', playMode !== 'list');
      modeBtn.setAttribute('aria-label', '切换播放模式，当前：' + modeMeta);
      modeBtn.title = '播放模式：' + modeMeta;
      modeBtn.innerHTML = modeIcon(playMode);

      var level = volumeLevel({ muted: muted, volume: volume });
      volumeBtn.setAttribute('data-muted', (muted || effectiveVolume <= 0.001) ? 'true' : 'false');
      volumeBtn.setAttribute('aria-label', volumeOpen ? '收起音量条' : ('音量调节（当前' + (muted ? '静音' : volumePct + '%') + '）'));
      volumeBtn.title = volumeOpen ? '收起音量' : ('音量 ' + (muted ? '静音' : volumePct + '%'));
      volumeBtn.innerHTML = iconVolume(level);
      muteBtn.setAttribute('data-muted', (muted || effectiveVolume <= 0.001) ? 'true' : 'false');
      muteBtn.setAttribute('aria-label', muted ? '取消静音' : '静音');
      muteBtn.title = muted ? '点击取消静音' : '点击静音';
      muteBtn.innerHTML = iconVolume(level);
      volumeVal.textContent = (muted || effectiveVolume <= 0.001) ? '静音' : (volumePct + '%');
      volumeFill.style.height = volumePct + '%';
      volumeThumb.style.bottom = volumePct + '%';
      volumeSlider.setAttribute('aria-valuenow', String(volumePct));
      volumeSlider.setAttribute('aria-valuetext', muted ? '静音' : (volumePct + '%'));

      progressFill.style.width = progressPct + '%';
      progressDot.style.left = progressPct + '%';
      progressEl.setAttribute('data-progress-pct', String(progressPct));
      progressEl.setAttribute('aria-valuemax', String(Math.round(snap.duration || 0)));
      progressEl.setAttribute('aria-valuenow', String(Math.round(snap.currentTime || 0)));
      progressEl.setAttribute('aria-valuetext', fmtTime(snap.currentTime) + ' / ' + fmtTime(snap.duration));
      progressEl.setAttribute('data-scrubbing', showTimeTip ? 'true' : 'false');
      timeTip.style.display = showTimeTip ? '' : 'none';
      if (showTimeTip) {
        timeTip.style.left = displayTipPct + '%';
        timeCur.textContent = fmtTime(displayTime);
        timeDur.textContent = fmtTime(snap.duration);
      }
    }

    function onHeadClick() {
      if (isMobile && !computeExpanded()) {
        engine.togglePlay();
        return;
      }
      if ((isMobile || tapOpen) && !computeExpanded()) {
        tapOpen = true;
        syncExpanded();
        return;
      }
      engine.togglePlay();
    }

    function ratioFromClientX(clientX) {
      var rect = progressEl.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return clamp((clientX - rect.left) / rect.width, 0, 1);
    }
    function seekFromClientX(clientX) {
      var ratio = ratioFromClientX(clientX);
      engine.seekRatio(ratio);
      scrubPreview = { ratio: ratio, sec: ratio * engine.getSnapshot().duration };
    }
    function onProgressDown(e) {
      if (isMobile || !computeExpanded()) return;
      e.preventDefault();
      draggingProgress = true;
      scrubbing = true;
      try { progressEl.setPointerCapture(e.pointerId); } catch (err) {}
      seekFromClientX(e.clientX);
      syncExpanded();
      render(engine.getSnapshot());
    }
    function onProgressMove(e) {
      if (isMobile) return;
      if (draggingProgress) {
        seekFromClientX(e.clientX);
        render(engine.getSnapshot());
        return;
      }
      if (computeExpanded()) {
        var ratio = ratioFromClientX(e.clientX);
        scrubPreview = { ratio: ratio, sec: ratio * (engine.getSnapshot().duration || 0) };
        render(engine.getSnapshot());
      }
    }
    function onProgressUp(e) {
      if (!draggingProgress) return;
      draggingProgress = false;
      scrubbing = false;
      try { progressEl.releasePointerCapture(e.pointerId); } catch (err) {}
      setTimeout(function () { if (!draggingProgress) scrubPreview = null; render(engine.getSnapshot()); }, 0);
      render(engine.getSnapshot());
    }
    function onProgressLeave() {
      if (!draggingProgress) {
        scrubPreview = null;
        render(engine.getSnapshot());
      }
    }
    function onProgressKey(e) {
      var snap = engine.getSnapshot();
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault(); engine.seek(snap.currentTime + 5);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault(); engine.seek(snap.currentTime - 5);
      } else if (e.key === 'Home') {
        e.preventDefault(); engine.seek(0);
      } else if (e.key === 'End') {
        e.preventDefault(); engine.seek(snap.duration);
      }
    }
    function volumeFromClientY(clientY) {
      var rect = volumeSlider.getBoundingClientRect();
      if (rect.height <= 0) return;
      engine.setVolume((rect.bottom - clientY) / rect.height);
    }
    function onVolumeDown(e) {
      e.preventDefault();
      draggingVolume = true;
      try { volumeSlider.setPointerCapture(e.pointerId); } catch (err) {}
      volumeFromClientY(e.clientY);
    }
    function onVolumeMove(e) {
      if (!draggingVolume) return;
      volumeFromClientY(e.clientY);
    }
    function onVolumeUp(e) {
      if (!draggingVolume) return;
      draggingVolume = false;
      try { volumeSlider.releasePointerCapture(e.pointerId); } catch (err) {}
    }
    function onVolumeKey(e) {
      var snap = engine.getSnapshot();
      var effective = snap.muted ? 0 : snap.volume;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault(); engine.setVolume(effective + 0.08);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault(); engine.setVolume(effective - 0.08);
      }
    }
    function onDocPointerDown(e) {
      if (!volumeOpen && !tapOpen && !focusOpen) return;
      if (!root.contains(e.target)) {
        volumeOpen = false; tapOpen = false; focusOpen = false; hoverOpen = false;
        syncExpanded();
      }
    }
    function onDocKeyDown(e) {
      if (e.key !== 'Escape') return;
      if (!volumeOpen && !tapOpen && !focusOpen) return;
      if (volumeOpen) volumeOpen = false;
      else { tapOpen = false; focusOpen = false; hoverOpen = false; }
      syncExpanded();
    }

    root.addEventListener('pointerover', function (e) {
      if (e.pointerType === 'touch' || isMobile) return;
      if (e.relatedTarget && root.contains(e.relatedTarget)) return;
      setHover(true);
    });
    root.addEventListener('pointerout', function (e) {
      if (e.pointerType === 'touch' || isMobile) return;
      if (e.relatedTarget && root.contains(e.relatedTarget)) return;
      if (!draggingProgress) { scrubPreview = null; render(engine.getSnapshot()); }
      setHoverLeave();
    });
    root.addEventListener('focusin', function (e) {
      if (isMobile) return;
      var target = e.target;
      if (target && target.matches && target.matches(':focus-visible')) {
        focusOpen = true;
        syncExpanded();
      }
    });
    root.addEventListener('focusout', function (e) {
      if (isMobile) return;
      if (e.relatedTarget && root.contains(e.relatedTarget)) return;
      focusOpen = false;
      syncExpanded();
    });
    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('keydown', onDocKeyDown);

    headBtn.addEventListener('click', onHeadClick);
    prevBtn.addEventListener('click', function () { engine.prevTrack(); });
    nextBtn.addEventListener('click', function () { engine.nextTrack(); });
    playBtn.addEventListener('click', function () { engine.togglePlay(); });
    modeBtn.addEventListener('click', function () { engine.cyclePlayMode(); });
    volumeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (isMobile) return;
      volumeOpen = !volumeOpen;
      syncExpanded();
      render(engine.getSnapshot());
    });
    muteBtn.addEventListener('click', function () { engine.toggleMute(); });
    progressEl.addEventListener('pointerdown', onProgressDown);
    progressEl.addEventListener('pointermove', onProgressMove);
    progressEl.addEventListener('pointerup', onProgressUp);
    progressEl.addEventListener('pointercancel', onProgressUp);
    progressEl.addEventListener('pointerleave', onProgressLeave);
    progressEl.addEventListener('keydown', onProgressKey);
    volumeSlider.addEventListener('pointerdown', onVolumeDown);
    volumeSlider.addEventListener('pointermove', onVolumeMove);
    volumeSlider.addEventListener('pointerup', onVolumeUp);
    volumeSlider.addEventListener('pointercancel', onVolumeUp);
    volumeSlider.addEventListener('keydown', onVolumeKey);

    var unsub = engine.subscribe(function () { render(engine.getSnapshot()); });
    syncExpanded();
    render(engine.getSnapshot());

    return {
      slot: slot,
      root: root,
      collapse: function () {
        hoverOpen = false; focusOpen = false; tapOpen = false; volumeOpen = false;
        scrubbing = false; scrubPreview = null; draggingProgress = false;
        syncExpanded();
      },
      render: function () { render(engine.getSnapshot()); },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        clearTimeout(leaveTimer);
        unsub();
        document.removeEventListener('pointerdown', onDocPointerDown);
        document.removeEventListener('keydown', onDocKeyDown);
        if (mobileMq) {
          if (mobileMq.removeEventListener) mobileMq.removeEventListener('change', onMobileChange);
          else if (mobileMq.removeListener) mobileMq.removeListener(onMobileChange);
        }
        if (root.parentNode) root.parentNode.removeChild(root);
      }
    };
  }

  var activeUi = null;

  function uiDestroy() {
    if (activeUi) {
      activeUi.destroy();
      activeUi = null;
    }
  }
  function uiSync() {
    var isMusicPage = document.body.classList.contains('bh-music') || !!document.querySelector('[data-mp]');
    if (isMusicPage) {
      /* 音乐页由音乐页 UI 接管同一播放器，全局引擎保持播放，不暂停、不换源 */
      if (activeUi) activeUi.collapse();
      var musicSlot = document.querySelector('[data-nav-music-mount]');
      if (musicSlot) musicSlot.hidden = true;
      return;
    }
    var theme = getThemeScope();
    if (String(theme.homeMusicEnabled == null ? '1' : theme.homeMusicEnabled) === '0') {
      uiDestroy();
      var hiddenSlot = document.querySelector('[data-nav-music-mount]');
      if (hiddenSlot) hiddenSlot.hidden = true;
      return;
    }
    var slot = document.querySelector('[data-nav-music-mount]');
    if (!slot) {
      if (activeUi && !activeUi.slot.isConnected) uiDestroy();
      return;
    }
    if (activeUi && !activeUi.slot.isConnected) uiDestroy();
    if (activeUi && activeUi.slot !== slot) uiDestroy();
    slot.hidden = false;
    slot.removeAttribute('aria-hidden');
    if (!activeUi) {
      activeUi = createUI(slot);
      engine.ensureTracks();
    } else {
      activeUi.render();
    }
  }
  function uiBeforeNavigate() {
    if (activeUi) activeUi.collapse();
  }

  window.BHNavMusicUI = {
    sync: uiSync,
    beforeNavigate: uiBeforeNavigate,
    destroy: uiDestroy
  };

  function bootNavMusic() {
    uiSync();
    if (document.body.classList.contains('bh-music') || document.querySelector('[data-mp]')) return;
    // 首页由 bridge.js bootHome 统一异步拉取并推送歌单，避免首屏重复请求
    var isHome = document.body.classList.contains('bh-home') || !!document.querySelector('#root.home-shell');
    if (isHome) {
      setTimeout(function () {
        if (!state.tracksLoaded) engine.ensureTracks();
      }, 2400);
      return;
    }
    engine.ensureTracks();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootNavMusic);
  } else {
    bootNavMusic();
  }

  window.addEventListener('pagehide', function () { engine.pause(); });
})();
