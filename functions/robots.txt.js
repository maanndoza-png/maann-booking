// robots.txt: allow search engines and AI search tools, keep private pages out, point to the sitemap.
export function onRequest({ request }) {
  const origin = new URL(request.url).origin;
  const txt = ['User-agent: *', 'Allow: /', 'Disallow: /admin.html', 'Disallow: /admin', 'Disallow: /admin.html%201', 'Disallow: /admin.html%202', '', 'Sitemap: ' + origin + '/sitemap.xml', ''].join('\n');
  return new Response(txt, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
