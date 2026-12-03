const PRODUCTION_HOST = 'idolmaps.com';

export function isSpaRoute(pathname: string): boolean {
  if (pathname === '/login' || pathname === '/login/') return true;
  if (pathname === '/my-contributions' || pathname === '/my-contributions/') return true;
  if (pathname === '/my-favorites' || pathname === '/my-favorites/') return true;
  if (pathname === '/upload-plan' || pathname === '/upload-plan/') return true;
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return true;
  if (pathname.startsWith('/@')) return true;
  // idolmaps COLLECTION books are personal (localStorage): SPA shell, noindex.
  if (pathname === '/collection' || pathname === '/collection/' || pathname.startsWith('/collection/groups/')) return true;
  return false;
}

// Entity detail pages are prerendered per-build, so a newly created member/group/company
// has no static HTML yet until the next deploy. Fall back to the SPA shell instead of 404
// so the Angular app can fetch the entity from Supabase client-side.
function isDynamicEntityRoute(pathname: string): boolean {
  return /^\/(?:member|group|company|venue)\/[^/]+\/?$/.test(pathname);
}

// Constant-time string comparison to avoid leaking credential info via response timing.
function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

// Basic Auth for UAT/preview hosts so crawlers can never fetch (and thus never
// index or report) non-production URLs. Enabled by setting UAT_BASIC_AUTH="user:pass"
// in the Pages environment; when unset, behavior is unchanged.
function basicAuthChallenge(expected: string | undefined, authHeader: string | null): Response | null {
  const want = expected?.trim();
  if (!want) return null;
  if (authHeader && timingSafeEqual(authHeader, 'Basic ' + btoa(want))) return null;
  return new Response('Authentication required', {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Basic realm="Staging"',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

function robotsForNonProduction(): Response {
  return new Response('User-agent: *\nDisallow: /\n', {
    headers: {
      'Content-Type': 'text/plain; charset=UTF-8',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

function withNoIndexHeader(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function withQueryNoIndexHeader(response: Response, cacheControl: string | null): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex, follow');
  if (cacheControl) headers.set('Cache-Control', cacheControl);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Static files (icons, images, manifest…) are cache-busted with ?v=N; only HTML
// pages need the duplicate-URL noindex, so skip any path with a non-HTML extension.
function isStaticAssetPath(pathname: string): boolean {
  const ext = /\.([a-z0-9]+)$/i.exec(pathname)?.[1]?.toLowerCase();
  return !!ext && ext !== 'html';
}

export function shouldNoIndexQueryUrl(url: URL): boolean {
  if (!url.search) return false;
  if (isStaticAssetPath(url.pathname)) return false;
  if (url.pathname.startsWith('/api/')) return false;
  return true;
}

/**
 * /view with junk glued on (a share text's "。", an emoji, ")" or /View) → the /view path, so links
 * auto-detected inside a post still open the simulator; null when the path is fine as it is.
 */
export function viewAliasPath(pathname: string): string | null {
  if (pathname === '/view' || pathname.startsWith('/view/')) return null;
  return pathname.toLowerCase().startsWith('/view') ? '/view' : null;
}

function shouldRedirectTrailingSlash(pathname: string): boolean {
  if (pathname === '/' || !pathname.endsWith('/')) return false;
  return !/\.[^/]+\/$/.test(pathname);
}

async function serveSpaShell(env: unknown, origin: string): Promise<Response> {
  const shellUrl = new URL('/index.csr.html', origin);
  const shell = await (env as any).ASSETS.fetch(new Request(shellUrl.toString()));
  const response = new Response(shell.body, { status: 200, headers: shell.headers });
  return withNoIndexHeader(response);
}

export const onRequest: PagesFunction = async ({ request, next, env }) => {
  const url = new URL(request.url);
  if (url.hostname === 'idol-genealogy.pages.dev') {
    url.hostname = 'idolmaps.com';
    return Response.redirect(url.toString(), 301);
  }

  const isProductionHost = url.hostname === PRODUCTION_HOST;

  if (!isProductionHost) {
    const challenge = basicAuthChallenge((env as any).UAT_BASIC_AUTH, request.headers.get('Authorization'));
    if (challenge) return challenge;
  }

  const viewAlias = viewAliasPath(url.pathname);
  if (viewAlias) {
    url.pathname = viewAlias;
    return Response.redirect(url.toString(), 301);
  }

  if (isProductionHost && shouldRedirectTrailingSlash(url.pathname)) {
    url.pathname = url.pathname.slice(0, -1);
    return Response.redirect(url.toString(), 301);
  }

  if (!isProductionHost && url.pathname === '/robots.txt') {
    return robotsForNonProduction();
  }

  if (isSpaRoute(url.pathname)) {
    return serveSpaShell(env, url.origin);
  }

  let response = await next();

  if (isDynamicEntityRoute(url.pathname) && response.status === 404) {
    response = await serveSpaShell(env, url.origin);
  }

  const cacheControl = cacheControlForPath(url.pathname, response.status);
  if (isProductionHost && shouldNoIndexQueryUrl(url)) {
    return withQueryNoIndexHeader(response, cacheControl);
  }
  if (!cacheControl && isProductionHost) return response;

  const headers = new Headers(response.headers);
  if (cacheControl) headers.set('Cache-Control', cacheControl);
  if (!isProductionHost) headers.set('X-Robots-Tag', 'noindex, nofollow');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

function cacheControlForPath(pathname: string, status: number): string | null {
  if (status !== 200 && /\.(?:js|css|woff2|png|ico|webp)$/.test(pathname)) {
    return 'no-store';
  }

  if (status !== 200) {
    return null;
  }

  if (/\.(?:js|css|woff2)$/.test(pathname)) {
    return 'public, max-age=31536000, immutable';
  }
  if (/\.(?:png|ico|webp)$/.test(pathname)) {
    return 'public, max-age=2592000';
  }
  return null;
}
