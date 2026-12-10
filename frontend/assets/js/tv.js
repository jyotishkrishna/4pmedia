// 4P TV: latest videos from the 4P TV YouTube channel, via /api/v1/tv/videos.
// Self-contained: it only touches #tv-videos / #tv-empty. When the channel has
// videos it shows a featured player plus a list; otherwise the empty state stays.
// Loaded before main.js so its translation keys join the site's i18n table.
(() => {
  'use strict';

  const STRINGS = {
    np: {
      tvLatest: 'नयाँ भिडियो',
      tvPlay: '{title} हेर्नुहोस्',
      tvViews: '{count} पटक हेरिएको',
      tvOpenYoutube: 'YouTube मा खोल्नुहोस्',
    },
    en: {
      tvLatest: 'Latest video',
      tvPlay: 'Play {title}',
      tvViews: '{count} views',
      tvOpenYoutube: 'Open on YouTube',
    },
  };

  window.FOURP_I18N = window.FOURP_I18N || {};
  ['np', 'en'].forEach((lang) => {
    window.FOURP_I18N[lang] = Object.assign({}, STRINGS[lang], window.FOURP_I18N[lang] || {});
  });

  const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'np');
  const t = (key, vars = {}) => {
    const text = STRINGS[lang()][key] ?? STRINGS.np[key] ?? key;
    return text.replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? '');
  };
  const locale = () => (lang() === 'en' ? 'en-GB' : 'ne-NP');

  const apiBase = () => {
    const configured = String(window.FOURP_API_BASE || document.body.dataset.apiBase || '').replace(/\/$/, '');
    if (configured) return configured;
    const { protocol, hostname, port } = window.location;
    const isLocalHost = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
    if (protocol === 'file:' || (isLocalHost && port && port !== '4000')) return 'http://localhost:4000/api/v1';
    return '/api/v1';
  };

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };

  const formatDate = (iso) => {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat(locale(), { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(iso));
    } catch {
      return iso.slice(0, 10);
    }
  };
  const formatViews = (views) => (Number.isFinite(views)
    ? t('tvViews', { count: new Intl.NumberFormat(locale()).format(views) })
    : '');
  const meta = (video) => [formatDate(video.published_at), formatViews(video.views)].filter(Boolean).join(' · ');

  function init() {
    const wrap = document.getElementById('tv-videos');
    const featured = document.getElementById('tv-featured');
    const list = document.getElementById('tv-list');
    const empty = document.getElementById('tv-empty');
    if (!wrap || !featured || !list) return;

    let videos = [];
    let currentId = null;
    let playing = false;

    const playerFrame = (video) => {
      const frame = document.createElement('iframe');
      frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.id)}?autoplay=1&rel=0&modestbranding=1`;
      frame.title = video.title;
      frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.loading = 'lazy';
      return frame;
    };

    const renderFeatured = () => {
      const video = videos.find((item) => item.id === currentId) || videos[0];
      if (!video) return;
      featured.replaceChildren();

      const screen = el('div', 'tv-screen');
      if (playing) {
        screen.append(playerFrame(video));
      } else {
        // Thumbnail facade: the YouTube player only loads when someone presses play.
        const button = el('button', 'tv-poster');
        button.type = 'button';
        button.setAttribute('aria-label', t('tvPlay', { title: video.title }));
        const img = el('img');
        img.src = video.thumbnail;
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        button.append(img, el('span', 'tv-play-icon'));
        button.addEventListener('click', () => { playing = true; renderFeatured(); });
        screen.append(button);
      }

      const info = el('div', 'tv-featured-info');
      info.append(el('span', 'tv-badge', t('tvLatest')), el('h3', 'tv-featured-title', video.title));
      const details = meta(video);
      if (details) info.append(el('p', 'tv-meta', details));
      const link = el('a', 'tv-open', t('tvOpenYoutube'));
      link.href = video.url;
      link.target = '_blank';
      link.rel = 'noopener';
      info.append(link);

      featured.append(screen, info);
    };

    const renderList = () => {
      list.replaceChildren();
      videos.forEach((video) => {
        const item = el('li');
        const button = el('button', 'tv-item');
        button.type = 'button';
        if (video.id === currentId) button.setAttribute('aria-current', 'true');
        button.setAttribute('aria-label', t('tvPlay', { title: video.title }));
        const thumb = el('span', 'tv-thumb');
        const img = el('img');
        img.src = video.thumbnail;
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        thumb.append(img);
        const text = el('span', 'tv-item-text');
        text.append(el('span', 'tv-item-title', video.title));
        const details = meta(video);
        if (details) text.append(el('span', 'tv-meta', details));
        button.append(thumb, text);
        button.addEventListener('click', () => {
          currentId = video.id;
          playing = true;
          renderFeatured();
          renderList();
          featured.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
        item.append(button);
        list.append(item);
      });
      list.hidden = videos.length < 2;
    };

    const render = () => {
      if (!videos.length) return;
      renderFeatured();
      renderList();
    };

    const load = async () => {
      try {
        const response = await fetch(`${apiBase()}/tv/videos?limit=12`, { headers: { Accept: 'application/json' } });
        if (!response.ok) return;
        const data = await response.json();
        videos = (Array.isArray(data.videos) ? data.videos : []).filter((video) => video && /^[\w-]{11}$/.test(video.id));
        if (!videos.length) return;
        currentId = videos[0].id;
        render();
        wrap.hidden = false;
        if (empty) empty.hidden = true;
      } catch {
        // Keep the empty state and the channel link when the feed can't be reached.
      }
    };

    // Re-render labels and dates on language switch, without stopping a playing video.
    document.addEventListener('fourp:languagechange', () => {
      if (!videos.length) return;
      if (!playing) renderFeatured();
      renderList();
    });

    load();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
