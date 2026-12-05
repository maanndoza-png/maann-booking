// Google Search Console ownership file. Served by a Function so it returns 200 at the exact .html address.
export function onRequest() {
  return new Response('google-site-verification: google556de2506dbc2e70.html', { headers: { 'content-type': 'text/html; charset=utf-8' } });
}
