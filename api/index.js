'use strict';

const addon = require('../addon');

function send(res, status, body, cache = 'no-store') {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Origin');
  res.setHeader('Cache-Control', cache);
  res.end(JSON.stringify(body));
}

function first(value) {
  return Array.isArray(value) ? value[0] : value;
}

function parseRequest(req) {
  const url = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
  let pathname = url.pathname;
  const rewrittenPath = first(req.query?.path);
  if (typeof rewrittenPath === 'string') pathname = `/${rewrittenPath.replace(/^\/+/, '')}`;

  // Preserve query parameters from the original Stremio request and from the rewrite.
  const params = new URLSearchParams(url.search);
  if (req.query && typeof req.query === 'object') {
    for (const [key, raw] of Object.entries(req.query)) {
      if (key === 'path') continue;
      params.delete(key);
      for (const value of Array.isArray(raw) ? raw : [raw]) {
        if (value !== undefined && value !== null) params.append(key, String(value));
      }
    }
  }

  // Stremio also supports extra arguments encoded in the route, e.g. /catalog/movie/id/search=abc.json
  const match = pathname.match(/^\/(catalog|meta|stream)\/([^/]+)\/(.+)\.json$/);
  if (!match) return { pathname, params };
  const tail = match[3].split('/');
  const id = decodeURIComponent(tail.shift());
  for (const segment of tail) {
    const eq = segment.indexOf('=');
    if (eq > 0) params.set(decodeURIComponent(segment.slice(0, eq)), decodeURIComponent(segment.slice(eq + 1)));
  }
  return { pathname, params, route: { resource: match[1], type: match[2], id } };
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Origin');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, { error: 'Method not allowed' });
  }

  try {
    const parsed = parseRequest(req);
    if (parsed.pathname === '/' || parsed.pathname === '/index.html') {
      return send(res, 200, { name: 'NguonC Stremio Add-on', status: 'ok', manifest: '/manifest.json', version: addon.manifest.version }, 'public, max-age=30');
    }
    if (parsed.pathname === '/health' || parsed.pathname === '/health.json') {
      return send(res, 200, { status: 'ok', version: addon.manifest.version, apiConfigured: Boolean(process.env.NGUONC_API || 'https://phim.nguonc.com/api') }, 'no-store');
    }
    if (parsed.pathname === '/manifest.json') {
      return send(res, 200, addon.manifest, 'public, max-age=300');
    }
    if (!parsed.route) return send(res, 404, { error: 'Stremio endpoint not found', path: parsed.pathname });

    const extra = {};
    for (const [key, value] of parsed.params.entries()) extra[key] = value;
    const { resource, type, id } = parsed.route;
    // stremio-addon-sdk 1.6.x addonInterface.get uses positional arguments.
    const result = await addon.get(resource, type, id, extra);
    return send(res, 200, result || {}, 'public, max-age=30');
  } catch (error) {
    console.error('NguonC Vercel handler error:', error?.stack || error?.message || error);
    return send(res, 500, { error: 'Addon request failed' });
  }
};
