// Auto-generated sitemap: every host home page and every published update.
// On a host's own domain it lists only that host's pages.
import { rpc, resolveHost, esc, hostBase, postUrl, PLATFORM_HOSTS } from './_seo.js';

export async function onRequest({ request }) {
  const url = new URL(request.url), origin = url.origin;
  let idx = { hosts: [], posts: [] }; try { idx = await rpc('seo_index', {}, 300); } catch (e) { }
  let hosts = idx.hosts || [];
  if (!PLATFORM_HOSTS.test(url.hostname)) {
    const h = await resolveHost(url).catch(() => null);
    hosts = h ? hosts.filter(x => x.id === h.id) : [];
  }
  if (PLATFORM_HOSTS.test(url.hostname)) hosts = hosts.filter(h => !h.domain); // hosts with their own domain are listed in that domain's sitemap
  else hosts = hosts.map(h => ({ ...h, domain: url.hostname.toLowerCase() }));
  const ids = new Set(hosts.map(h => h.id)), byId = Object.fromEntries(hosts.map(h => [h.id, h]));
  const entries = [];
  hosts.forEach(h => { const last = (idx.posts || []).filter(p => p.host === h.id).map(p => p.updatedAt).sort().pop(); entries.push([hostBase(origin, h), last]); });
  (idx.posts || []).filter(p => ids.has(p.host)).forEach(p => entries.push([postUrl(origin, byId[p.host], p.slug), p.updatedAt]));
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + entries.map(([loc, mod]) => `  <url><loc>${esc(loc)}</loc>${mod ? `<lastmod>${esc(String(mod).slice(0, 10))}</lastmod>` : ''}</url>`).join('\n') + '\n</urlset>\n';
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=600' } });
}
