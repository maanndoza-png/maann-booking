// Shared helpers for server-side SEO (Cloudflare Pages Functions).
export const SB = 'https://wqngwiagcoehytfbexil.supabase.co';
export const KEY = 'sb_publishable_Gb7BwZtFLVt5pnZ4chSccA_XuenGpK6'; // publishable key, safe to expose (row-level security)
export const PLATFORM_HOSTS = /(\.pages\.dev|localhost|127\.0\.0\.1)$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function rpc(fn, args, ttl = 120) {
  const r = await fetch(SB + '/rest/v1/rpc/' + fn, {
    method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {}), cf: { cacheTtl: ttl, cacheEverything: true }
  });
  if (!r.ok) throw new Error('rpc ' + fn + ' ' + r.status);
  return r.json();
}

// Which host does this request belong to? ?host=<uuid>, else a verified custom domain.
export async function resolveHost(url) {
  const q = url.searchParams.get('host');
  if (q && UUID.test(q)) return { id: q, viaDomain: false };
  const hn = url.hostname.toLowerCase();
  if (PLATFORM_HOSTS.test(hn)) return null;
  for (const d of [hn, hn.replace(/^www\./, '')]) {
    try { const id = await rpc('host_by_domain', { p_domain: d }, 300); if (id && UUID.test(id)) return { id, viaDomain: true }; } catch (e) { }
  }
  return null;
}

export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const plain = s => String(s == null ? '' : s).replace(/\*([^*]+)\*/g, '$1').replace(/\s+/g, ' ').trim();
export const cut = (s, n) => { s = plain(s); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…'; };
export const https = u => /^https:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '';
export const ld = o => JSON.stringify(o).replace(/</g, '\\u003c');

// Public address of a host's home page, and of one of their posts.
export function hostBase(origin, H) {
  if (H.domain) return 'https://' + H.domain + '/';
  return origin + '/?host=' + H.id;
}
export function postUrl(origin, H, slug) {
  const b = hostBase(origin, H);
  return b + (b.includes('?') ? '&' : '?') + 'post=' + encodeURIComponent(slug);
}
