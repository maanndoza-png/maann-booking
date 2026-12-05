// Fills each host's page with real titles, descriptions, structured data and readable
// text before it is sent, so Google and AI search tools can read it without running JavaScript.
import { rpc, resolveHost, esc, plain, cut, https, ld, hostBase, postUrl } from './_seo.js';

const TYPE = { staycation: 'LodgingBusiness', real_estate: 'RealEstateAgent', business: 'LocalBusiness' };
const KIND = { unit: 'Place to stay', listing: 'Property', service: 'Service', product: 'Product' };
const peso = n => Number(n) > 0 ? '₱' + Math.round(Number(n)).toLocaleString('en-US') : '';

function bodyHtml(t) {
  const hd = l => { const m = l.match(/^(#{2,3})\s+(.+)$/); return m ? `<h${m[1].length}>${esc(m[2])}</h${m[1].length}>` : null; };
  const para = ls => !ls.length ? '' : ls.every(l => /^[-*•]\s+/.test(l)) ? '<ul>' + ls.map(l => `<li>${esc(l.replace(/^[-*•]\s+/, ''))}</li>`).join('') + '</ul>' : `<p>${ls.map(esc).join('<br>')}</p>`;
  return String(t || '').replace(/\r\n/g, '\n').split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).map(b => { const ls = b.split('\n').map(l => l.trim()), h = hd(ls[0]); return h ? h + para(ls.slice(1)) : para(ls); }).join('');
}

export function buildSeo(H, url) {
  const origin = url.origin, S = H.site || {}, name = plain(H.businessName) || 'Our business';
  const home = hostBase(origin, H), slug = url.searchParams.get('post');
  const post = slug ? (H.posts || []).find(p => p.slug === slug) : null;
  const faq = (Array.isArray(S.faq) ? S.faq : []).filter(f => f && f.q && f.a);
  const items = Array.isArray(H.items) ? H.items : [], posts = Array.isArray(H.posts) ? H.posts : [];
  const sameAs = Object.values(H.socials || {}).map(https).filter(Boolean);
  const words = (Array.isArray(S.words) ? S.words : []).map(plain).filter(Boolean);
  const area = plain(S.mapQuery);
  const biz = {
    '@type': TYPE[H.businessType] || 'LocalBusiness', '@id': home + '#business', name, url: home,
    description: cut(H.tagline || S.hook || H.about, 300) || undefined,
    logo: https(H.logoUrl) || undefined, image: https(S.bgUrl) || https(H.logoUrl) || undefined,
    telephone: plain(H.contactPhone) || undefined, email: plain(H.contactEmail) || undefined,
    address: area ? { '@type': 'PostalAddress', streetAddress: area, addressCountry: 'PH' } : undefined,
    areaServed: area || undefined, sameAs: sameAs.length ? sameAs : undefined,
    founder: plain(S.ownerName) ? { '@type': 'Person', name: plain(S.ownerName) } : undefined,
    knowsAbout: words.length ? words : undefined,
    makesOffer: items.length ? items.slice(0, 30).map(i => ({ '@type': 'Offer', name: plain(i.name), price: Number(i.price) > 0 ? Number(i.price) : undefined, priceCurrency: Number(i.price) > 0 ? 'PHP' : undefined, url: home, itemOffered: { '@type': i.kind === 'product' ? 'Product' : 'Service', name: plain(i.name), description: cut(i.description, 200) || undefined, image: https(i.image) || undefined } })) : undefined
  };
  let title, desc, canon, image, ogType = 'website', graph, html;
  if (post) {
    canon = postUrl(origin, H, post.slug); title = plain(post.title) + ' | ' + name;
    desc = cut(post.summary || post.body, 160); image = https(post.photoUrl); ogType = 'article';
    graph = [biz, {
      '@type': 'BlogPosting', headline: plain(post.title), description: desc, image: image ? [image] : undefined, datePublished: post.publishedAt, dateModified: post.updatedAt || post.publishedAt,
      keywords: plain(post.keywords) || undefined, wordCount: (String(post.body || '').match(/\S+/g) || []).length, mainEntityOfPage: canon, url: canon,
      author: { '@id': home + '#business' }, publisher: { '@id': home + '#business' }
    }, { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name, item: home }, { '@type': 'ListItem', position: 2, name: plain(post.title), item: canon }] }];
    html = `<article><p><a href="${esc(home)}">${esc(name)}</a> › Latest updates</p><h1>${esc(plain(post.title))}</h1><p>${esc(String(post.publishedAt || '').slice(0, 10))}</p>${image ? `<img src="${esc(image)}" alt="${esc(plain(post.photoAlt) || plain(post.title))}" width="720">` : ''}${bodyHtml(post.body)}</article>`;
  } else {
    canon = home; title = name + (plain(H.tagline) ? ' | ' + plain(H.tagline) : (words.length ? ' | ' + words.slice(0, 3).join(', ') : ''));
    desc = cut([S.hook, S.hookSub, H.about].map(plain).filter(Boolean).join('. '), 160); image = https(S.bgUrl) || https(H.logoUrl);
    graph = [biz, { '@type': 'WebSite', '@id': home + '#website', url: home, name, publisher: { '@id': home + '#business' } }];
    if (faq.length) graph.push({ '@type': 'FAQPage', mainEntity: faq.slice(0, 12).map(f => ({ '@type': 'Question', name: plain(f.q), acceptedAnswer: { '@type': 'Answer', text: plain(f.a) } })) });
    html = `<h1>${esc(name)}</h1>${H.tagline ? `<p>${esc(plain(H.tagline))}</p>` : ''}${S.hook ? `<h2>${esc(plain(S.hook))}</h2>` : ''}${S.hookSub ? `<p>${esc(plain(S.hookSub))}</p>` : ''}`
      + (words.length ? `<h2>What we offer</h2><ul>${words.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '')
      + (items.length ? `<h2>Listings and services</h2><ul>${items.slice(0, 30).map(i => `<li><b>${esc(plain(i.name))}</b>${i.location ? ' · ' + esc(plain(i.location)) : ''}${peso(i.price) ? ' · ' + peso(i.price) + (i.unit ? ' per ' + esc(i.unit) : '') : ''}${i.description ? ' · ' + esc(cut(i.description, 160)) : ''}</li>`).join('')}</ul>` : '')
      + (H.about ? `<h2>About ${esc(name)}</h2>${bodyHtml(H.about)}` : '')
      + (S.mission ? `<h3>Mission</h3><p>${esc(plain(S.mission))}</p>` : '') + (S.vision ? `<h3>Vision</h3><p>${esc(plain(S.vision))}</p>` : '')
      + (faq.length ? `<h2>Frequently asked questions</h2>${faq.map(f => `<h3>${esc(plain(f.q))}</h3><p>${esc(plain(f.a))}</p>`).join('')}` : '')
      + (posts.length ? `<h2>Latest updates</h2><ul>${posts.slice(0, 20).map(p => `<li><a href="${esc(postUrl(origin, H, p.slug))}">${esc(plain(p.title))}</a>${p.summary ? ' · ' + esc(cut(p.summary, 160)) : ''}</li>`).join('')}</ul>` : '')
      + `<h2>Contact</h2><p>${[area && 'Location: ' + esc(area), plain(H.contactPhone) && 'Phone: ' + esc(plain(H.contactPhone)), plain(H.contactEmail) && 'Email: ' + esc(plain(H.contactEmail))].filter(Boolean).join(' · ')}</p>`;
  }
  const head = [
    `<title>${esc(title)}</title>`,
    desc && `<meta name="description" content="${esc(desc)}">`,
    `<link rel="canonical" href="${esc(canon)}">`,
    `<meta property="og:type" content="${ogType}">`, `<meta property="og:title" content="${esc(post ? plain(post.title) : title)}">`,
    desc && `<meta property="og:description" content="${esc(desc)}">`, `<meta property="og:url" content="${esc(canon)}">`,
    `<meta property="og:site_name" content="${esc(name)}">`, image && `<meta property="og:image" content="${esc(image)}">`,
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    post && post.keywords ? `<meta name="keywords" content="${esc(plain(post.keywords))}">` : '',
    `<script type="application/ld+json" id="${post ? 'ld-post' : 'ld-biz'}">${ld({ '@context': 'https://schema.org', '@graph': graph })}</script>`
  ].filter(Boolean).join('\n');
  return { head, html, title };
}

export function inject(page, seo) {
  let out = page.replace(/<title>[^<]*<\/title>/i, '');
  out = out.replace(/<\/head>/i, seo.head + '\n</head>');
  out = out.replace(/<main>/i, '<main>\n<div id="ssr" class="ssr">' + seo.html + '</div>');
  return out;
}

export async function onRequest(context) {
  const { request, next } = context, url = new URL(request.url);
  const p = url.pathname;
  if (request.method !== 'GET' || !(p === '/' || p === '/index.html' || p === '/index')) return next();
  const res = await next();
  const ct = res.headers.get('content-type') || '';
  if (res.status !== 200 || !ct.includes('text/html')) return res;
  let host = null; try { host = await resolveHost(url); } catch (e) { }
  if (!host) return res;
  let H = null; try { H = await rpc('host_seo', { p_host: host.id }); } catch (e) { }
  if (!H || !H.id) return res;
  if (host.viaDomain) H.domain = url.hostname.toLowerCase();
  try {
    const page = await res.text();
    const out = inject(page, buildSeo(H, url));
    const h = new Headers(res.headers); h.delete('content-length'); h.set('cache-control', 'public, max-age=0, s-maxage=300'); h.set('x-seo', 'prerendered');
    return new Response(out, { status: 200, headers: h });
  } catch (e) { return next(); }
}
