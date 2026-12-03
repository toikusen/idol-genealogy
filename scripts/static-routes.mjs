// Prerendered static pages. Each one is built as <route>/index.html, so every route except '/'
// needs a '<route> <route>/ 200' rewrite in public/_redirects (scripts/redirects.test.ts checks it).

export const KNOWLEDGE_ROUTES = [
  '/learn/how-to-read-idol-history',
  '/learn/member-group-company-relationships',
  '/learn/data-source-and-correction',
  '/learn/upcoming-events-and-venues',
  '/learn/taiwan-underground-idol-info',
];

export const STATIC_ROUTES = [
  '/',
  '/members',
  '/groups',
  '/companies',
  '/contributors',
  '/leaderboard',
  '/events',
  '/sukigao',
  '/gacha',
  '/wanted',
  '/guide',
  '/learn',
  ...KNOWLEDGE_ROUTES,
  '/about',
  '/contact',
  '/privacy',
  '/terms',
];

/** Entity pages, prerendered per id; one sample path each is enough to match a rule. */
export const ENTITY_ROUTE_SAMPLES = ['/member/x', '/group/x', '/company/x', '/venue/x'];
