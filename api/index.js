// Vercel serverless entry point for the Stremio Add-on Protocol.
const addon = require("../addon");

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Origin");
  res.setHeader("Cache-Control", "public, max-age=30");
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Origin");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });

  try {
    // vercel.json rewrites all paths to /api/index and passes the original path here.
    let pathname = typeof req.query?.path === "string" ? `/${req.query.path}` : "/";
    if (pathname === "/") {
      return send(res, 200, {
        name: "NguonC Stremio Add-on",
        manifest: "/manifest.json",
        status: "ok"
      });
    }
    if (pathname === "/manifest.json") return send(res, 200, addon.manifest);

    const match = pathname.match(/^\/(catalog|meta|stream)\/([^/]+)\/(.+)\.json$/);
    if (!match) return send(res, 404, { error: "Stremio endpoint not found", path: pathname });

    const [, resource, type, encodedId] = match;
    const id = decodeURIComponent(encodedId);
    const extra = { ...(req.query || {}) };
    delete extra.path;
    for (const key of Object.keys(extra)) {
      if (Array.isArray(extra[key])) extra[key] = extra[key][0];
    }

    const result = await addon.get({ resource, type, id, extra });
    return send(res, 200, result || {});
  } catch (error) {
    console.error("NguonC Vercel handler error:", error);
    return send(res, 200, { metas: [], streams: [], meta: null, error: "NguonC API temporarily unavailable" });
  }
};
