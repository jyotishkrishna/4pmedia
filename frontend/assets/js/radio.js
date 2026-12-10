// 4P Radio: live radio stations from the public Radio Browser API
// (https://www.radio-browser.info, the API wrapped by ivandotv/radio-browser-api).
// Self-contained: it only touches #radio and its own floating mini player.
// Loaded before main.js so its translation keys join the site's i18n table.
(() => {
  'use strict';

  const STRINGS = {
    np: {
      radioTitle: 'लाइभ रेडियो',
      radioSubtitle: 'नेपाल तथा विश्वभरका रेडियो स्टेशनहरू यहीँबाट सिधै सुन्नुहोस्।',
      radioSearchPlaceholder: 'स्टेशन खोज्नुहोस्…',
      radioSearchAria: 'रेडियो स्टेशन खोज्नुहोस्',
      radioTabsAria: 'रेडियो स्टेशन समूह',
      radioTabNepal: 'नेपाल',
      radioTabNews: 'समाचार',
      radioTabMusic: 'संगीत',
      radioTabPopular: 'विश्वमा लोकप्रिय',
      radioCredit: 'स्टेशन विवरण: <a href="https://www.radio-browser.info" target="_blank" rel="noopener">radio-browser.info</a>। स्ट्रिमहरू सम्बन्धित रेडियोका हुन्।',
      radioLoading: 'स्टेशनहरू लोड हुँदैछन्…',
      radioEmpty: 'यस समूहमा अहिले बज्न मिल्ने स्टेशन भेटिएन।',
      radioError: 'रेडियो सूची लोड गर्न सकिएन। केही बेरपछि फेरि प्रयास गर्नुहोस्।',
      radioRetry: 'फेरि प्रयास गर्नुहोस्',
      radioShowMore: 'थप स्टेशन हेर्नुहोस्',
      radioResults: '{count} स्टेशन',
      radioConnecting: 'जोडिँदैछ…',
      radioLive: 'लाइभ',
      radioPaused: 'रोकिएको',
      radioPlayFailed: 'यो स्टेशन अहिले बज्न सकेन। अर्को प्रयास गर्नुहोस्।',
      radioPlay: '{name} बजाउनुहोस्',
      radioPause: 'रोक्नुहोस्',
      radioResume: 'बजाउनुहोस्',
      radioVolume: 'आवाज',
      radioStop: 'रेडियो बन्द गर्नुहोस्',
      radioNowPlaying: 'अहिले बजिरहेको',
      radioHomepage: 'वेबसाइट',
      radioOpenSection: 'रेडियोमा जानुहोस्',
      radioOwnName: '4P Radio',
      radioOwnLive: '4P Radio · लाइभ',
      radioOwnEmpty: 'छिट्टै सुरु हुँदैछ',
      radioOwnTagline: 'दिनभरि नेपाली–हिन्दी गीत · भजन {start}–{end}',
      radioOwnTaglinePlain: 'दिनभरि नेपाली गीत',
      radioOwnNow: 'अहिले: {song}',
      radioOwnPlay: '4P Radio सुन्नुहोस्',
      radioOwnFailed: '4P Radio अहिले बज्न सकेन। केही बेरपछि फेरि प्रयास गर्नुहोस्।',
      radioKindBhajan: 'भजन',
      radioKindNepali: 'नेपाली गीत',
      radioKindHindi: 'हिन्दी गीत',
    },
    en: {
      radioTitle: 'Live Radio',
      radioSubtitle: 'Listen to stations from Nepal and around the world, right here.',
      radioSearchPlaceholder: 'Search stations…',
      radioSearchAria: 'Search radio stations',
      radioTabsAria: 'Radio station groups',
      radioTabNepal: 'Nepal',
      radioTabNews: 'News',
      radioTabMusic: 'Music',
      radioTabPopular: 'Popular worldwide',
      radioCredit: 'Station data: <a href="https://www.radio-browser.info" target="_blank" rel="noopener">radio-browser.info</a>. Streams belong to their broadcasters.',
      radioLoading: 'Loading stations…',
      radioEmpty: 'No playable stations found here right now.',
      radioError: 'Could not load the radio list. Please try again shortly.',
      radioRetry: 'Try again',
      radioShowMore: 'Show more stations',
      radioResults: '{count} stations',
      radioConnecting: 'Connecting…',
      radioLive: 'Live',
      radioPaused: 'Paused',
      radioPlayFailed: 'This station could not play right now. Try another one.',
      radioPlay: 'Play {name}',
      radioPause: 'Pause',
      radioResume: 'Play',
      radioVolume: 'Volume',
      radioStop: 'Stop radio',
      radioNowPlaying: 'Now playing',
      radioHomepage: 'Website',
      radioOpenSection: 'Go to radio',
      radioOwnName: '4P Radio',
      radioOwnLive: '4P Radio · Live',
      radioOwnEmpty: 'Starting soon',
      radioOwnTagline: 'Nepali & Hindi songs all day · Bhajans {start}–{end}',
      radioOwnTaglinePlain: 'Nepali songs all day',
      radioOwnNow: 'Now: {song}',
      radioOwnPlay: 'Listen to 4P Radio',
      radioOwnFailed: '4P Radio could not play right now. Please try again shortly.',
      radioKindBhajan: 'Bhajan',
      radioKindNepali: 'Nepali song',
      radioKindHindi: 'Hindi song',
    },
  };

  // Register static keys with the site's translation table (main.js merges it).
  window.FOURP_I18N = window.FOURP_I18N || {};
  ['np', 'en'].forEach((lang) => {
    window.FOURP_I18N[lang] = Object.assign({}, STRINGS[lang], window.FOURP_I18N[lang] || {});
  });

  // Known API mirrors; the live list is fetched first and these are the fallback.
  const FALLBACK_SERVERS = [
    'https://de1.api.radio-browser.info',
    'https://de2.api.radio-browser.info',
  ];
  const FETCH_LIMIT = 80;
  const PAGE_SIZE = 18;
  const REQUEST_TIMEOUT = 9000;
  const VOLUME_KEY = '4p-radio-volume';

  const GROUPS = {
    nepal: { countrycode: 'NP', order: 'clickcount' },
    news: { tag: 'news', order: 'clickcount' },
    music: { tag: 'music', order: 'clickcount' },
    popular: { order: 'votes' },
  };

  const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'np');
  const t = (key, vars) => {
    let text = STRINGS[lang()][key] ?? STRINGS.np[key] ?? key;
    if (vars) Object.keys(vars).forEach((name) => { text = text.replace(`{${name}}`, vars[name]); });
    return text;
  };
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
  const safeHttpsUrl = (value) => {
    try {
      const url = new URL(String(value || '').trim());
      return url.protocol === 'https:' ? url.href : '';
    } catch {
      return '';
    }
  };
  const icon = (id) => `<svg class="icon" aria-hidden="true" focusable="false"><use href="#${id}"/></svg>`;

  const init = () => {
    const root = document.getElementById('radio');
    if (!root) return;

    const grid = root.querySelector('[data-radio-grid]');
    const statusEl = root.querySelector('[data-radio-status]');
    const moreBtn = root.querySelector('[data-radio-more]');
    const countEl = root.querySelector('[data-radio-count]');
    const searchForm = root.querySelector('[data-radio-search]');
    const searchInput = searchForm?.querySelector('input');
    const tabs = [...root.querySelectorAll('[data-radio-group]')];
    const player = root.querySelector('[data-radio-player]');
    const mini = document.querySelector('[data-radio-mini]');
    const ownBtn = root.querySelector('[data-radio-own]');

    const canPlayHls = (() => {
      try { return Boolean(document.createElement('audio').canPlayType('application/vnd.apple.mpegurl')); } catch { return false; }
    })();

    const audio = new Audio();
    audio.preload = 'none';
    let savedVolume = NaN;
    try {
      const stored = localStorage.getItem(VOLUME_KEY);
      if (stored !== null) savedVolume = Number(stored);
    } catch { /* storage blocked */ }
    audio.volume = savedVolume >= 0 && savedVolume <= 1 ? savedVolume : 0.8;

    const state = {
      server: null,
      stations: [],
      shown: PAGE_SIZE,
      group: 'nepal',
      query: '',
      requestId: 0,
      current: null,
      playback: 'idle', // idle | connecting | playing | paused | error
      // 4P Radio (own station): last /radio/now answer and playback bookkeeping.
      ownInfo: null,
      ownFetchedAt: 0,
      ownPlayId: null,
      ownToken: 0,
      ownErrors: 0,
      ownSeekPending: false,
    };

    // ---- API ----------------------------------------------------------
    const fetchJson = async (url) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
      try {
        const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
      } finally {
        clearTimeout(timer);
      }
    };

    let serverListPromise = null;
    const serverList = () => {
      if (!serverListPromise) {
        serverListPromise = fetchJson('https://all.api.radio-browser.info/json/servers')
          .then((list) => {
            const names = [...new Set((Array.isArray(list) ? list : []).map((s) => s && s.name).filter(Boolean))];
            const discovered = names.map((name) => `https://${name}`);
            const merged = [...new Set([...discovered, ...FALLBACK_SERVERS])];
            return merged.sort(() => Math.random() - 0.5);
          })
          .catch(() => [...FALLBACK_SERVERS].sort(() => Math.random() - 0.5));
      }
      return serverListPromise;
    };

    const api = async (path) => {
      const servers = state.server ? [state.server, ...(await serverList()).filter((s) => s !== state.server)] : await serverList();
      // A mirror can be out of sync and answer with an empty list, so an empty
      // answer is only trusted once every mirror has given one.
      let lastError;
      let emptyFrom = null;
      for (const server of servers) {
        try {
          const data = await fetchJson(`${server}${path}`);
          if (Array.isArray(data) && data.length === 0) {
            emptyFrom = emptyFrom || server;
            continue;
          }
          state.server = server;
          return data;
        } catch (error) {
          lastError = error;
        }
      }
      if (emptyFrom) return [];
      throw lastError || new Error('No radio server reachable');
    };

    const searchPath = () => {
      const params = new URLSearchParams({
        hidebroken: 'true',
        reverse: 'true',
        limit: String(FETCH_LIMIT),
      });
      if (state.query) {
        params.set('name', state.query);
        params.set('order', 'clickcount');
      } else {
        Object.entries(GROUPS[state.group] || GROUPS.nepal).forEach(([key, value]) => params.set(key, value));
      }
      return `/json/stations/search?${params}`;
    };

    // Only streams the page can actually play: HTTPS (no mixed content) and,
    // outside Safari, no HLS playlists.
    const normalise = (list) => {
      const seen = new Set();
      return (Array.isArray(list) ? list : []).map((s) => ({
        id: String(s.stationuuid || ''),
        name: String(s.name || '').trim(),
        url: safeHttpsUrl(s.url_resolved) || safeHttpsUrl(s.url),
        favicon: safeHttpsUrl(s.favicon),
        homepage: safeHttpsUrl(s.homepage),
        country: String(s.country || '').trim(),
        tags: String(s.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, 2),
        codec: String(s.codec || '').trim(),
        bitrate: Number(s.bitrate) || 0,
        hls: Number(s.hls) === 1,
      })).filter((s) => {
        if (!s.id || !s.name || !s.url || (s.hls && !canPlayHls)) return false;
        const key = `${s.name.toLowerCase()}|${s.url}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    };

    // Counts a listen, as the Radio Browser API asks clients to do.
    const registerClick = (station) => {
      if (!state.server || !station.id) return;
      fetch(`${state.server}/json/url/${encodeURIComponent(station.id)}`).catch(() => {});
    };

    // ---- Rendering ----------------------------------------------------
    const initials = (name) => escapeHtml((name.match(/[\p{L}\p{N}]/u) || ['R'])[0].toUpperCase());

    const logoHtml = (station, className) => `
      <span class="${className}" aria-hidden="true">
        <span class="radio-logo-fallback">${initials(station.name)}</span>
        ${station.favicon ? `<img src="${escapeHtml(station.favicon)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
      </span>`;

    // ---- 4P Radio (own station) helpers -----------------------------
    const OWN_ID = '4p-radio';
    const apiBase = () => String(window.FOURP_API_BASE || '/api/v1').replace(/\/$/, '');
    const ownStation = () => ({
      id: OWN_ID, own: true, name: t('radioOwnName'), url: '', homepage: '', country: '', tags: [], codec: '', bitrate: 0,
      favicon: new URL('assets/images/4p-logo.png', document.baseURI).href,
    });
    const songLabel = (track) => [track?.title, track?.artist].filter(Boolean).join(' — ');
    const kindLabel = (kind) => t({ bhajan: 'radioKindBhajan', nepali: 'radioKindNepali', hindi: 'radioKindHindi' }[kind] || '');

    const metaText = (station) => {
      if (station.own) return songLabel(state.ownInfo?.track);
      const parts = [];
      if (station.country) parts.push(station.country);
      if (station.tags.length) parts.push(station.tags.join(', '));
      return parts.join(' · ');
    };

    const qualityText = (station) => (station.own
      ? (state.ownInfo?.track ? kindLabel(state.ownInfo.track.kind) : '')
      : [station.codec, station.bitrate ? `${station.bitrate} kbps` : ''].filter(Boolean).join(' · '));

    // The 4P Radio card in the radio header.
    const renderOwnCard = () => {
      if (!ownBtn) return;
      const info = state.ownInfo;
      if (!info) { ownBtn.hidden = true; return; }
      const busy = Boolean(state.current?.own) && (state.playback === 'playing' || state.playback === 'connecting');
      ownBtn.hidden = false;
      ownBtn.disabled = !info.live;
      ownBtn.dataset.state = !info.live ? 'empty' : busy ? 'playing' : 'ready';
      ownBtn.classList.toggle('is-playing', busy);
      ownBtn.setAttribute('aria-pressed', busy ? 'true' : 'false');
      ownBtn.setAttribute('aria-label', busy ? `${t('radioOwnName')} — ${t('radioPause')}` : t('radioOwnPlay'));
      const set = (selector, text) => { const el = ownBtn.querySelector(selector); if (el) el.textContent = text; };
      set('[data-radio-own-status]', info.live ? t('radioOwnLive') : t('radioOwnEmpty'));
      set('[data-radio-own-title]', t('radioOwnName'));
      const schedule = info.schedule || {};
      set('[data-radio-own-sub]', info.live && info.track
        ? t('radioOwnNow', { song: songLabel(info.track) })
        : schedule.bhajan_start && schedule.bhajan_start === schedule.bhajan_end
          ? t('radioOwnTaglinePlain') // bhajan hours switched off
          : t('radioOwnTagline', { start: schedule.bhajan_start || '05:00', end: schedule.bhajan_end || '08:00' }));
      const iconEl = ownBtn.querySelector('[data-radio-own-icon]');
      if (iconEl) iconEl.innerHTML = busy ? '<span class="radio-eq"><i></i><i></i><i></i></span>' : icon('i-play');
    };

    let statusKey = '';
    const setStatus = (key) => {
      statusKey = key || '';
      if (!statusEl) return;
      statusEl.hidden = !statusKey;
      const retry = statusKey === 'radioError';
      statusEl.innerHTML = statusKey
        ? `<span>${escapeHtml(t(statusKey))}</span>${retry ? ` <button type="button" class="radio-retry" data-radio-retry>${escapeHtml(t('radioRetry'))}</button>` : ''}`
        : '';
    };

    const renderGrid = () => {
      if (!grid) return;
      const focusedId = document.activeElement?.closest?.('[data-radio-play]')?.dataset.radioPlay || '';
      const visible = state.stations.slice(0, state.shown);
      grid.innerHTML = visible.map((station) => {
        const active = state.current && state.current.id === station.id;
        const playing = active && (state.playback === 'playing' || state.playback === 'connecting');
        return `
          <li class="radio-card${active ? ' is-active' : ''}${playing ? ' is-playing' : ''}">
            <button type="button" class="radio-card-btn" data-radio-play="${escapeHtml(station.id)}"
              aria-pressed="${playing ? 'true' : 'false'}" aria-label="${escapeHtml(t('radioPlay', { name: station.name }))}">
              ${logoHtml(station, 'radio-logo')}
              <span class="radio-card-text">
                <span class="radio-card-name">${escapeHtml(station.name)}</span>
                <span class="radio-card-meta">${escapeHtml(metaText(station))}</span>
                ${qualityText(station) ? `<span class="radio-card-quality">${escapeHtml(qualityText(station))}</span>` : ''}
              </span>
              <span class="radio-card-action" aria-hidden="true">
                ${playing ? '<span class="radio-eq"><i></i><i></i><i></i></span>' : icon('i-play')}
              </span>
            </button>
          </li>`;
      }).join('');
      bindLogoFallbacks(grid);
      if (focusedId) {
        [...grid.querySelectorAll('[data-radio-play]')].find((btn) => btn.dataset.radioPlay === focusedId)?.focus({ preventScroll: true });
      }
      if (moreBtn) moreBtn.hidden = state.stations.length <= state.shown;
      if (countEl) {
        countEl.textContent = state.stations.length ? t('radioResults', { count: state.stations.length }) : '';
      }
    };

    // Hide broken favicons so the coloured initial shows instead.
    const bindLogoFallbacks = (scope) => {
      scope.querySelectorAll('.radio-logo img, .radio-player-logo img, .radio-mini-logo img').forEach((img) => {
        if (img.dataset.bound) return;
        img.dataset.bound = '1';
        const fail = () => img.remove();
        img.addEventListener('error', fail, { once: true });
        if (img.complete && img.naturalWidth === 0 && img.src) fail();
      });
    };

    const statusLabel = () => ({
      connecting: t('radioConnecting'),
      playing: state.current?.own ? t('radioOwnLive') : t('radioLive'),
      paused: t('radioPaused'),
      error: state.current?.own ? t('radioOwnFailed') : t('radioPlayFailed'),
    }[state.playback] || '');

    const renderPlayer = () => {
      const station = state.current;
      const busy = state.playback === 'playing' || state.playback === 'connecting';
      [player, mini].forEach((el) => {
        if (!el) return;
        if (!station) {
          el.hidden = true;
          el.innerHTML = '';
          return;
        }
        const isMini = el === mini;
        const hadToggleFocus = Boolean(document.activeElement && el.contains(document.activeElement)
          && document.activeElement.matches('[data-radio-toggle]'));
        el.hidden = false;
        el.dataset.state = state.playback;
        el.innerHTML = `
          ${logoHtml(station, isMini ? 'radio-mini-logo' : 'radio-player-logo')}
          <div class="${isMini ? 'radio-mini-text' : 'radio-player-text'}">
            <span class="radio-player-label">
              <span class="radio-live-dot" aria-hidden="true"></span>
              <span>${escapeHtml(statusLabel() || t('radioNowPlaying'))}</span>
            </span>
            ${isMini
              ? `<a class="radio-mini-name" href="#radio" title="${escapeHtml(t('radioOpenSection'))}">${escapeHtml(station.own && state.ownInfo?.track ? `${station.name} · ${state.ownInfo.track.title}` : station.name)}</a>`
              : `<strong class="radio-player-name">${escapeHtml(station.name)}</strong>
                 <span class="radio-player-meta">${escapeHtml([metaText(station), qualityText(station)].filter(Boolean).join(' · '))}${
                   station.homepage ? ` · <a href="${escapeHtml(station.homepage)}" target="_blank" rel="noopener">${escapeHtml(t('radioHomepage'))}</a>` : ''}</span>`}
          </div>
          <div class="radio-player-controls">
            <button type="button" class="radio-toggle" data-radio-toggle aria-label="${escapeHtml(busy ? t('radioPause') : t('radioResume'))}">
              ${icon(busy ? 'i-pause' : 'i-play')}
            </button>
            ${isMini
              ? `<button type="button" class="radio-close" data-radio-stop aria-label="${escapeHtml(t('radioStop'))}">×</button>`
              : `<label class="radio-volume">
                   <span class="visually-hidden-radio">${escapeHtml(t('radioVolume'))}</span>
                   <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a4.5 4.5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
                   <input type="range" min="0" max="1" step="0.05" value="${audio.volume}" data-radio-volume aria-label="${escapeHtml(t('radioVolume'))}">
                 </label>
                 <button type="button" class="radio-close" data-radio-stop aria-label="${escapeHtml(t('radioStop'))}">×</button>`}
          </div>`;
        bindLogoFallbacks(el);
        if (hadToggleFocus) el.querySelector('[data-radio-toggle]')?.focus({ preventScroll: true });
      });
      updateMiniVisibility();
    };

    const render = () => { renderGrid(); renderPlayer(); renderOwnCard(); };

    // ---- Loading stations ---------------------------------------------
    const load = async () => {
      const requestId = ++state.requestId;
      state.shown = PAGE_SIZE;
      setStatus('radioLoading');
      root.classList.add('is-loading');
      if (grid && !state.stations.length) {
        grid.innerHTML = Array.from({ length: 6 }, () => '<li class="radio-card radio-card-skeleton" aria-hidden="true"><span></span></li>').join('');
      }
      try {
        const stations = normalise(await api(searchPath()));
        if (requestId !== state.requestId) return;
        state.stations = stations;
        setStatus(stations.length ? '' : 'radioEmpty');
        renderGrid();
      } catch {
        if (requestId !== state.requestId) return;
        state.stations = [];
        renderGrid();
        setStatus('radioError');
      } finally {
        if (requestId === state.requestId) root.classList.remove('is-loading');
      }
    };

    // ---- Playback -------------------------------------------------------
    const setPlayback = (value) => {
      state.playback = value;
      render();
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = value === 'playing' ? 'playing' : value === 'paused' ? 'paused' : 'none';
      }
    };

    const updateMediaSession = (station) => {
      if (!('mediaSession' in navigator) || typeof window.MediaMetadata !== 'function') return;
      try {
        const track = station.own ? state.ownInfo?.track : null;
        navigator.mediaSession.metadata = new window.MediaMetadata({
          title: track ? track.title : station.name,
          artist: track ? [track.artist, '4P Radio'].filter(Boolean).join(' · ') : [station.country, '4P Radio'].filter(Boolean).join(' · '),
          artwork: station.favicon ? [{ src: station.favicon }] : [],
        });
        navigator.mediaSession.setActionHandler('play', () => resume());
        navigator.mediaSession.setActionHandler('pause', () => pause());
        navigator.mediaSession.setActionHandler('stop', () => stop());
      } catch { /* optional feature */ }
    };

    const play = (station) => {
      state.ownToken += 1; // cancels any pending 4P Radio step
      state.current = station;
      audio.src = station.url;
      setPlayback('connecting');
      updateMediaSession(station);
      registerClick(station);
      const attempt = audio.play();
      if (attempt && typeof attempt.catch === 'function') {
        attempt.catch((error) => {
          if (state.current !== station) return;
          if (error && error.name === 'AbortError') return;
          setPlayback('error');
        });
      }
    };

    const pause = () => {
      audio.pause();
      if (state.current) setPlayback('paused');
    };

    const resume = () => {
      if (!state.current) return;
      // Reconnect to the live edge rather than resuming a stale buffer.
      if (state.current.own) playOwn();
      else play(state.current);
    };

    // ---- 4P Radio playback ----------------------------------------------
    // The server decides what is on air; we join the current song at the same
    // point as every other listener, then follow the station to the next song.
    const fetchOwnNow = async () => {
      const data = await fetchJson(`${apiBase()}/radio/now`);
      state.ownInfo = data && data.enabled ? data : null;
      state.ownFetchedAt = performance.now();
      renderOwnCard();
      return state.ownInfo;
    };
    const ownOffsetNow = () => {
      const info = state.ownInfo;
      if (!info) return 0;
      return Math.max(0, info.offset_seconds + (performance.now() - state.ownFetchedAt) / 1000);
    };

    const startOwnTrack = (station) => {
      const info = state.ownInfo;
      state.ownPlayId = info.play_id;
      state.ownSeekPending = true;
      // The media fragment starts playback mid-song; loadedmetadata corrects any drift.
      audio.src = `${info.track.url}#t=${ownOffsetNow().toFixed(1)}`;
      updateMediaSession(station);
      render();
      const attempt = audio.play();
      if (attempt && typeof attempt.catch === 'function') {
        attempt.catch((error) => {
          if (state.current !== station || (error && error.name === 'AbortError')) return;
          setPlayback('error');
        });
      }
    };

    const playOwn = async () => {
      const station = ownStation();
      const token = ++state.ownToken;
      state.current = station;
      state.ownErrors = 0;
      setPlayback('connecting');
      let info = null;
      try { info = await fetchOwnNow(); } catch { /* handled below */ }
      if (token !== state.ownToken || state.current !== station) return;
      if (!info || !info.live || !info.track?.url) { setPlayback('error'); return; }
      startOwnTrack(station);
    };

    // Called when our copy of a song ends (or fails): move to whatever is on air now.
    const continueOwn = async () => {
      const station = state.current;
      if (!station?.own) return;
      const token = ++state.ownToken;
      let info = null;
      try { info = await fetchOwnNow(); } catch { /* handled below */ }
      if (token !== state.ownToken || state.current !== station) return;
      if (!info || !info.live || !info.track?.url) { setPlayback('error'); return; }
      if (info.play_id === state.ownPlayId) {
        // Our copy finished a moment early: wait for the station to move on.
        setPlayback('connecting');
        const wait = Math.min(15, Math.max(1, (info.remaining_seconds || 0) + 0.5)) * 1000;
        setTimeout(() => { if (token === state.ownToken && state.current === station) continueOwn(); }, wait);
        return;
      }
      startOwnTrack(station);
    };

    audio.addEventListener('loadedmetadata', () => {
      if (!state.current?.own || !state.ownSeekPending) return;
      state.ownSeekPending = false;
      const target = ownOffsetNow();
      if (Number.isFinite(audio.duration) && target < audio.duration - 1 && Math.abs(audio.currentTime - target) > 1.5) {
        try { audio.currentTime = target; } catch { /* seeking unsupported: plays from the start */ }
      }
    });
    audio.addEventListener('ended', () => { if (state.current?.own) continueOwn(); });

    const stop = () => {
      state.ownToken += 1;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      state.current = null;
      setPlayback('idle');
      if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    };

    audio.addEventListener('playing', () => {
      if (!state.current) return;
      if (state.current.own) state.ownErrors = 0;
      setPlayback('playing');
    });
    audio.addEventListener('waiting', () => { if (state.current && state.playback === 'playing') setPlayback('connecting'); });
    audio.addEventListener('error', () => {
      if (!state.current || !audio.getAttribute('src')) return;
      // 4P Radio: a song that will not load is skipped, a few times, before giving up.
      if (state.current.own && state.ownErrors < 3) {
        state.ownErrors += 1;
        const station = state.current;
        const token = state.ownToken;
        setPlayback('connecting');
        setTimeout(() => { if (token === state.ownToken && state.current === station) continueOwn(); }, 3000);
        return;
      }
      setPlayback('error');
    });

    // ---- Mini player: shown only while audio plays and the radio is off screen.
    let radioOnScreen = false;
    const updateMiniVisibility = () => {
      if (!mini) return;
      const active = Boolean(state.current) && state.playback !== 'idle';
      const rootShown = root.offsetParent !== null || root.getClientRects().length > 0;
      mini.classList.toggle('is-visible', active && !(rootShown && radioOnScreen));
    };

    // ---- Events ---------------------------------------------------------
    const handleClick = (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest('[data-radio-own]')) {
        const ownBusy = state.current?.own && (state.playback === 'playing' || state.playback === 'connecting');
        if (ownBusy) pause();
        else playOwn();
        return;
      }
      const playBtn = target.closest('[data-radio-play]');
      if (playBtn) {
        const station = state.stations.find((s) => s.id === playBtn.dataset.radioPlay);
        if (!station) return;
        const same = state.current && state.current.id === station.id;
        if (same && (state.playback === 'playing' || state.playback === 'connecting')) pause();
        else play(station);
        return;
      }
      if (target.closest('[data-radio-toggle]')) {
        if (state.playback === 'playing' || state.playback === 'connecting') pause();
        else resume();
        return;
      }
      if (target.closest('[data-radio-stop]')) { stop(); return; }
      if (target.closest('[data-radio-retry]')) { load(); return; }
      if (target.closest('[data-radio-more]')) {
        state.shown += PAGE_SIZE;
        renderGrid();
      }
    };
    root.addEventListener('click', handleClick);
    mini?.addEventListener('click', handleClick);

    root.addEventListener('input', (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.matches('[data-radio-volume]')) {
        audio.volume = Number(target.value);
        try { localStorage.setItem(VOLUME_KEY, String(audio.volume)); } catch { /* private mode */ }
      }
    });

    const selectTab = (group) => {
      state.group = GROUPS[group] ? group : 'nepal';
      tabs.forEach((tab) => {
        const selected = tab.dataset.radioGroup === state.group && !state.query;
        tab.classList.toggle('is-active', selected);
        tab.setAttribute('aria-pressed', selected ? 'true' : 'false');
      });
    };

    tabs.forEach((tab) => tab.addEventListener('click', () => {
      state.query = '';
      if (searchInput) searchInput.value = '';
      selectTab(tab.dataset.radioGroup);
      load();
    }));

    let searchTimer = 0;
    const runSearch = () => {
      const query = (searchInput?.value || '').trim().slice(0, 80);
      if (query === state.query) return;
      state.query = query.length >= 2 ? query : '';
      selectTab(state.group);
      load();
    };
    searchForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      clearTimeout(searchTimer);
      runSearch();
    });
    searchInput?.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(runSearch, 450);
    });

    document.addEventListener('fourp:languagechange', () => {
      render();
      setStatus(statusKey);
    });

    // Load stations only once the radio is actually seen (the TV page is
    // hidden on other pages), so other pages make no extra requests.
    let loaded = false;
    // 4P Radio card: what is on air, refreshed while the radio is on screen.
    const refreshOwnCard = () => {
      fetchOwnNow().catch(() => { state.ownInfo = null; renderOwnCard(); });
    };
    setInterval(() => {
      if (!loaded || document.hidden || !radioOnScreen || state.current?.own) return;
      refreshOwnCard();
    }, 60 * 1000);

    const startLoading = () => {
      if (loaded) return;
      loaded = true;
      selectTab('nepal');
      load();
      refreshOwnCard();
    };
    if ('IntersectionObserver' in window) {
      // Start fetching a little before the radio scrolls into view.
      new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) startLoading();
      }, { rootMargin: '200px 0px' }).observe(root);
      // Track whether the radio is actually visible, for the mini player.
      new IntersectionObserver((entries) => {
        radioOnScreen = entries.some((entry) => entry.isIntersecting);
        updateMiniVisibility();
      }).observe(root);
    } else {
      startLoading();
    }
    window.addEventListener('popstate', () => setTimeout(updateMiniVisibility, 0));
    document.addEventListener('click', () => setTimeout(updateMiniVisibility, 0));
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
