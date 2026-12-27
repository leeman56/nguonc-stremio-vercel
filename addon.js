'use strict';

const { addonBuilder } = require('stremio-addon-sdk');

const API_BASE = (process.env.NGUONC_API || 'https://phim.nguonc.com/api').replace(/\/$/, '');
const CACHE_TTL_MS = Math.max(0, Number(process.env.CACHE_TTL_SECONDS || 90)) * 1000;
const PAGE_SIZE = 10; // NguonC API sample reports items_per_page = 10
const cache = new Map();

const CATALOGS = [
  { id: 'latest', type: 'movie', name: 'NguonC · Mới cập nhật', path: '/films/phim-moi-cap-nhat', filter: 'movie' },
  { id: 'latest-series', type: 'series', name: 'NguonC · Phim bộ mới', path: '/films/phim-moi-cap-nhat', filter: 'series' },
  { id: 'movies', type: 'movie', name: 'NguonC · Phim lẻ', path: '/films/danh-sach/phim-le', filter: 'movie' },
  { id: 'series', type: 'series', name: 'NguonC · Phim bộ', path: '/films/danh-sach/phim-bo', filter: 'series' },
  // These routes were present in the previous Vercel project; keep them as optional catalogs.
  { id: 'animation', type: 'movie', name: 'NguonC · Hoạt hình', path: '/films/the-loai/hoat-hinh', filter: 'any' },
  { id: 'tvshows', type: 'series', name: 'NguonC · TV Shows', path: '/films/danh-sach/tv-shows', filter: 'series' }
];

const manifest = {
  id: 'community.nguonc.stremio',
  version: '2.2.0',
  name: 'NguonC',
  description: 'NguonC catalogs, movie details and episode streams. Direct HLS/MP4 when supplied by the API; embed fallback.',
  logo: 'https://phim.nguonc.com/favicon.ico',
  resources: ['catalog', 'meta', 'stream'],
  types: ['movie', 'series'],
  idPrefixes: ['nguonc:'],
  catalogs: CATALOGS.map(c => ({
    type: c.type,
    id: c.id,
    name: c.name,
    extra: [
      { name: 'search', isRequired: false },
      { name: 'skip', isRequired: false }
    ]
  }))
};

const builder = new addonBuilder(manifest);

function list(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') return Object.values(value);
  return [];
}

function cleanText(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function absoluteUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const v = value.trim();
  try { return new URL(v, 'https://phim.nguonc.com').toString(); }
  catch (_) { return undefined; }
}

function isDirectMedia(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url) && /\.(?:m3u8|mp4)(?:$|[?#])/i.test(url);
}

function detectType(item) {
  const tmdbType = String(item?.tmdb?.type || item?.type || '').toLowerCase();
  if (tmdbType === 'tv' || tmdbType === 'series' || tmdbType === 'tvshow') return 'series';
  const current = String(item?.current_episode || '').toLowerCase();
  if (current && current !== 'full' && !/^full\b/.test(current)) return 'series';
  const eps = list(item?.episodes);
  const count = eps.reduce((n, server) => n + list(server?.items || server?.server_data).length, 0);
  return count > 1 ? 'series' : 'movie';
}

function categoryNames(category) {
  const out = [];
  for (const c of list(category)) {
    if (typeof c === 'string') out.push(c);
    else if (c?.name) out.push(c.name);
    else if (c?.group?.name) out.push(c.group.name);
  }
  return [...new Set(out.filter(Boolean))];
}

function toMeta(item, slugOverride) {
  if (!item || typeof item !== 'object') return null;
  const slug = slugOverride || item.slug || item._id || item.id;
  if (!slug) return null;
  const poster = absoluteUrl(item.poster_url || item.thumb_url || item.poster);
  const background = absoluteUrl(item.thumb_url || item.poster_url || item.background);
  const yearMatch = String(item.year || item.release_year || '').match(/\d{4}/);
  const meta = {
    id: `nguonc:${slug}`,
    type: detectType(item),
    name: cleanText(item.name || item.title || item.original_name || slug),
    poster,
    posterShape: 'poster',
    background,
    description: cleanText(item.description || item.content || ''),
    releaseInfo: yearMatch ? yearMatch[0] : undefined,
    genres: categoryNames(item.category),
    runtime: item.time || undefined
  };
  if (!meta.poster) delete meta.poster;
  if (!meta.background) delete meta.background;
  if (!meta.releaseInfo) delete meta.releaseInfo;
  if (!meta.genres.length) delete meta.genres;
  return meta;
}

function getMovie(data) {
  return data?.movie || data?.data?.movie || data?.data || data;
}

function getItems(data) {
  return list(data?.items || data?.data?.items);
}

function getServers(movie) {
  return list(movie?.episodes).map((server, index) => ({
    name: cleanText(server?.server_name || server?.name || `Server ${index + 1}`),
    items: list(server?.items || server?.server_data)
  }));
}

function findDirectUrl(ep) {
  const candidates = [
    ep?.link_m3u8, ep?.m3u8, ep?.link_mp4, ep?.mp4,
    ep?.file_url, ep?.video_url, ep?.direct_url, ep?.url, ep?.embed,
    ep?.link?.m3u8, ep?.link?.mp4
  ];
  for (const value of candidates) {
    const url = absoluteUrl(value);
    if (isDirectMedia(url)) return url;
  }
  return undefined;
}

function findEmbedUrl(ep) {
  const candidates = [ep?.embed, ep?.link_embed, ep?.iframe, ep?.url];
  for (const value of candidates) {
    const url = absoluteUrl(value);
    if (url && /^https?:\/\//i.test(url) && !isDirectMedia(url)) return url;
  }
  return undefined;
}

function authHeaders() {
  const headers = {
    accept: 'application/json, text/plain, */*',
    'accept-language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    referer: 'https://phim.nguonc.com/',
    origin: 'https://phim.nguonc.com'
  };
  // Only configure this if NguonC has explicitly issued an API credential/header for your use.
  if (process.env.NGUONC_AUTH_HEADER && process.env.NGUONC_AUTH_VALUE) {
    headers[process.env.NGUONC_AUTH_HEADER] = process.env.NGUONC_AUTH_VALUE;
  }
  return headers;
}

async function requestApi(path) {
  const url = `${API_BASE}${path}`;
  const cached = cache.get(url);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;

  const timeoutMs = Math.max(3000, Math.min(25000, Number(process.env.NGUONC_TIMEOUT_MS || 15000)));
  const response = await fetch(url, {
    method: 'GET',
    headers: authHeaders(),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const bodyText = await response.text();
  if (!response.ok) {
    const preview = bodyText.slice(0, 180).replace(/\s+/g, ' ');
    throw new Error(`NguonC API HTTP ${response.status}; content-type=${response.headers.get('content-type') || 'unknown'}; body=${preview}`);
  }
  let data;
  try { data = JSON.parse(bodyText); }
  catch (_) { throw new Error(`NguonC API returned non-JSON response; content-type=${response.headers.get('content-type') || 'unknown'}`); }
  if (CACHE_TTL_MS > 0) cache.set(url, { at: Date.now(), data });
  return data;
}

function pageFromExtra(extra) {
  const skip = Math.max(0, Number.parseInt(extra?.skip || '0', 10) || 0);
  return Math.floor(skip / PAGE_SIZE) + 1;
}

builder.defineCatalogHandler(async ({ type, id, extra = {} }) => {
  const catalog = CATALOGS.find(c => c.id === id && c.type === type);
  if (!catalog) return { metas: [] };
  try {
    const page = pageFromExtra(extra);
    let path;
    if (extra.search) {
      path = `/films/search?keyword=${encodeURIComponent(String(extra.search))}&page=${page}`;
    } else {
      path = `${catalog.path}?page=${page}`;
    }
    const data = await requestApi(path);
    const items = getItems(data);
    const metas = items
      .filter(item => catalog.filter === 'any' || detectType(item) === catalog.filter)
      .map(item => toMeta(item))
      .filter(Boolean);
    return { metas };
  } catch (error) {
    console.error(`catalog error [${id}]:`, error.message);
    return { metas: [] };
  }
});

builder.defineMetaHandler(async ({ id }) => {
  try {
    const slug = String(id || '').replace(/^nguonc:/, '');
    if (!slug || slug.includes('/')) return { meta: null };
    const data = await requestApi(`/film/${encodeURIComponent(slug)}`);
    const movie = getMovie(data);
    if (!movie || typeof movie !== 'object') return { meta: null };
    const meta = toMeta(movie, slug);
    if (!meta) return { meta: null };

    if (meta.type === 'series') {
      const videos = [];
      getServers(movie).forEach((server, serverIndex) => {
        server.items.forEach((ep, episodeIndex) => {
          videos.push({
            id: `${meta.id}:s${serverIndex}e${episodeIndex}`,
            title: `${server.name} · ${cleanText(ep?.name || `Tập ${episodeIndex + 1}`)}`,
            season: 1,
            episode: episodeIndex + 1
          });
        });
      });
      if (videos.length) meta.videos = videos;
    }
    return { meta };
  } catch (error) {
    console.error('meta error:', error.message);
    return { meta: null };
  }
});

builder.defineStreamHandler(async ({ id }) => {
  try {
    const match = String(id || '').match(/^nguonc:([^:]+)(?::s(\d+)e(\d+))?$/);
    if (!match) return { streams: [] };
    const [, slug, serverText, episodeText] = match;
    const data = await requestApi(`/film/${encodeURIComponent(slug)}`);
    const movie = getMovie(data);
    const servers = getServers(movie);
    const selected = serverText === undefined
      ? servers.flatMap((server, si) => server.items.map((ep, ei) => ({ server, ep, si, ei })))
      : (() => {
          const si = Number(serverText), ei = Number(episodeText);
          const server = servers[si];
          return server && server.items[ei] ? [{ server, ep: server.items[ei], si, ei }] : [];
        })();

    const streams = [];
    for (const { server, ep, ei } of selected) {
      const episodeName = cleanText(ep?.name || `Tập ${ei + 1}`);
      const title = `${server.name} · ${episodeName}`;
      const direct = findDirectUrl(ep);
      const embed = findEmbedUrl(ep);
      if (direct) {
        streams.push({ name: `NguonC · ${server.name}`, title: `${title} · Direct`, url: direct });
      }
      if (embed && embed !== direct) {
        streams.push({ name: `NguonC · ${server.name}`, title: `${title} · Embed`, externalUrl: embed });
      }
    }
    return { streams };
  } catch (error) {
    console.error('stream error:', error.message);
    return { streams: [] };
  }
});

module.exports = builder.getInterface();
