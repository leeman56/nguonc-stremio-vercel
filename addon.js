const { addonBuilder } = require("stremio-addon-sdk");

const API = (process.env.NGUONC_API || "https://phim.nguonc.com/api").replace(/\/$/, "");


const CATALOGS = [
  { id: "latest", name: "Phim mới cập nhật", path: "/films/phim-moi-cap-nhat" },
  { id: "series", name: "Phim bộ", path: "/films/danh-sach/phim-bo" },
  { id: "movies", name: "Phim lẻ", path: "/films/danh-sach/phim-le" },
  { id: "animation", name: "Hoạt hình", path: "/films/the-loai/hoat-hinh" },
  { id: "tvshows", name: "TV Shows", path: "/films/danh-sach/tv-shows" }
];

const manifest = {
  id: "community.nguonc.stremio",
  version: "2.1.2",
  name: "NguonC",
  description: "Catalog phim NguonC; ưu tiên stream HLS/MP4 trực tiếp, fallback link embed.",
  logo: "https://phim.nguonc.com/favicon.ico",
  resources: ["catalog", "meta", "stream"],
  types: ["movie", "series"],
  idPrefixes: ["nguonc:"],
  catalogs: CATALOGS.map(c => ({
    type: "movie",
    id: c.id,
    name: c.name,
    extra: [
      { name: "skip", isRequired: false },
      { name: "search", isRequired: false }
    ]
  }))
};

const builder = new addonBuilder(manifest);
const cache = new Map();
const CACHE_TTL = 90 * 1000;

async function api(path) {
  const url = `${API}${path}`;
  const cached = cache.get(url);
  if (cached && Date.now() - cached.time < CACHE_TTL) return cached.data;

  const response = await fetch(url, {
    headers: {
      "accept": "application/json, text/plain, */*",
      "accept-language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "referer": "https://phim.nguonc.com/",
      "origin": "https://phim.nguonc.com",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin"
    },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300).replace(/\s+/g, " ");
    throw new Error(`NguonC API HTTP ${response.status} at ${url}${detail ? `: ${detail}` : ""}`);
  }
  const data = await response.json();
  cache.set(url, { time: Date.now(), data });
  return data;
}

function values(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return Object.values(value);
  return [];
}
function absoluteUrl(value) {
  if (!value || typeof value !== "string") return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  return `https://phim.nguonc.com${value.startsWith("/") ? "" : "/"}${value}`;
}
function isDirectMedia(url) {
  return typeof url === "string" &&
    /^https?:\/\//i.test(url) &&
    /\.(m3u8|mp4)(?:$|[?#])/i.test(url);
}
function episodeDirectUrl(ep) {
  const candidates = [
    ep.link_m3u8, ep.m3u8, ep.link_mp4, ep.mp4,
    ep.file_url, ep.video_url, ep.url, ep.embed
  ].filter(v => typeof v === "string");
  return candidates.map(absoluteUrl).find(isDirectMedia);
}
function episodeEmbed(ep) {
  const candidate = ep.embed || ep.link_embed || ep.url;
  if (!candidate || typeof candidate !== "string") return undefined;
  const url = absoluteUrl(candidate);
  return /^https?:\/\//i.test(url || "") ? url : undefined;
}
function detailMovie(data) {
  return data?.movie || data?.data?.movie || data?.data || data;
}
function movieItems(data) {
  return values(data?.items || data?.data?.items);
}
function slugOf(item) {
  return item?.slug || item?._id || item?.id;
}
function movieType(movie) {
  const episodes = values(movie?.episodes);
  const count = episodes.reduce((n, server) => n + values(server?.items).length, 0);
  const text = `${movie?.type || ""} ${movie?.current_episode || ""}`.toLowerCase();
  return count > 1 || /phim bộ|series|tập\s*\d/i.test(text) ? "series" : "movie";
}
function toMeta(item, forcedSlug) {
  const slug = forcedSlug || slugOf(item);
  if (!slug) return null;
  const title = item.name || item.title || item.origin_name || slug;
  const categories = values(item.category);
  const genres = categories.map(c => c?.name || c?.list?.[0]?.name).filter(Boolean);
  const poster = absoluteUrl(item.poster_url || item.thumb_url || item.poster);
  const meta = {
    id: `nguonc:${slug}`,
    type: movieType(item),
    name: title,
    poster,
    posterShape: "poster",
    background: absoluteUrl(item.thumb_url || item.poster_url),
    description: item.description || item.content || "",
    releaseInfo: String(item.year || item.release_year || "").match(/\d{4}/)?.[0],
    genres: genres.length ? [...new Set(genres)] : undefined,
    runtime: item.time || undefined
  };
  return meta;
}
function getServers(movie) {
  return values(movie?.episodes).map((server, index) => ({
    name: server.server_name || server.name || `Server ${index + 1}`,
    items: values(server.items || server.server_data)
  }));
}

builder.defineCatalogHandler(async ({ id, extra }) => {
  try {
    const catalog = CATALOGS.find(c => c.id === id);
    if (!catalog) return { metas: [] };

    const skip = Math.max(0, Number(extra?.skip || 0));
    const page = Math.floor(skip / 20) + 1;
    const path = extra?.search
      ? `/films/search?keyword=${encodeURIComponent(extra.search)}&page=${page}`
      : `${catalog.path}?page=${page}`;

    const data = await api(path);
    return { metas: movieItems(data).map(toMeta).filter(Boolean) };
  } catch (error) {
    console.error("catalog error:", error.message);
    return { metas: [] };
  }
});

builder.defineMetaHandler(async ({ id }) => {
  try {
    const slug = id.replace(/^nguonc:/, "");
    const data = await api(`/film/${encodeURIComponent(slug)}`);
    const movie = detailMovie(data);
    const meta = toMeta(movie, slug);
    if (!meta) return { meta: null };

    const videos = [];
    const servers = getServers(movie);
    servers.forEach((server, serverIndex) => {
      server.items.forEach((ep, episodeIndex) => {
        const episodeSlug = ep.slug || ep.name || `episode-${episodeIndex + 1}`;
        videos.push({
          id: `${meta.id}:s${serverIndex}e${episodeIndex}`,
          title: `${server.name} · ${ep.name || `Tập ${episodeIndex + 1}`}`,
          season: 1,
          episode: episodeIndex + 1
        });
      });
    });
    if (videos.length && meta.type === "series") meta.videos = videos;
    return { meta };
  } catch (error) {
    console.error("meta error:", error.message);
    return { meta: null };
  }
});

builder.defineStreamHandler(async ({ id }) => {
  try {
    const match = id.match(/^nguonc:([^:]+)(?::s(\d+)e(\d+))?$/);
    if (!match) return { streams: [] };

    const [, slug, serverPart, episodePart] = match;
    const data = await api(`/film/${encodeURIComponent(slug)}`);
    const movie = detailMovie(data);
    const servers = getServers(movie);
    const selected = serverPart === undefined
      ? servers.flatMap((s, si) => s.items.map((ep, ei) => ({ server: s, ep, si, ei })))
      : (servers[Number(serverPart)]?.items[Number(episodePart)]
          ? [{ server: servers[Number(serverPart)], ep: servers[Number(serverPart)].items[Number(episodePart)], si: Number(serverPart), ei: Number(episodePart) }]
          : []);

    const streams = [];
    for (const entry of selected) {
      const { server, ep, si, ei } = entry;
      const title = `${server.name} · ${ep.name || `Tập ${ei + 1}`}`;
      const direct = episodeDirectUrl(ep);
      if (direct) {
        streams.push({
          name: `NguonC · ${server.name}`,
          title: `${title} · Direct`,
          url: direct
        });
      }
      const embed = episodeEmbed(ep);
      if (embed && embed !== direct) {
        streams.push({
          name: `NguonC · ${server.name}`,
          title: `${title} · Embed fallback`,
          externalUrl: embed
        });
      }
    }
    return { streams };
  } catch (error) {
    console.error("stream error:", error.message);
    return { streams: [] };
  }
});

module.exports = builder.getInterface();
