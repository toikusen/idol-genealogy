import { STALE_RELOAD_GUARD_MS, recoverStaticPage, reloadOntoNewVersion } from './not-found.component';

const fakeWindow = (pathname: string, stored: string | null = null) => {
  const store = new Map<string, string>(stored ? [['swRecover', stored]] : []);
  const unregister = jasmine.createSpy('unregister').and.resolveTo(true);
  const reload = jasmine.createSpy('reload');
  const w = {
    location: { pathname, reload },
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    navigator: { serviceWorker: { getRegistrations: () => Promise.resolve([{ unregister }]) } },
  };
  return { w: w as unknown as Window, unregister, reload };
};

describe('recoverStaticPage', () => {
  it('drops the stale service worker and reloads once on /view', async () => {
    const { w, unregister, reload } = fakeWindow('/view');
    expect(recoverStaticPage(w)).toBeTrue();
    await new Promise(r => setTimeout(r));
    expect(unregister).toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
  });

  it('does not loop: a second landing in the same tab shows the 404', () => {
    const { w, reload } = fakeWindow('/view', '1');
    expect(recoverStaticPage(w)).toBeFalse();
    expect(reload).not.toHaveBeenCalled();
  });

  it('leaves real 404s alone', () => {
    const { w } = fakeWindow('/viewer-not-here');
    expect(recoverStaticPage(w)).toBeFalse();
    expect(recoverStaticPage(fakeWindow('/members/xyz').w)).toBeFalse();
  });
});

describe('reloadOntoNewVersion', () => {
  const setup = (opts: { enabled?: boolean; found?: boolean | 'reject'; stale?: boolean; lastReload?: number } = {}) => {
    const store = new Map<string, string>(opts.lastReload === undefined ? [] : [['swStaleReload', String(opts.lastReload)]]);
    const reload = jasmine.createSpy('reload');
    const w = {
      location: { pathname: '/gacha', reload },
      sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    } as unknown as Window;
    const sw = {
      isEnabled: opts.enabled ?? true,
      checkForUpdate: jasmine.createSpy('checkForUpdate').and.callFake(() =>
        opts.found === 'reject' ? Promise.reject(new Error('offline')) : Promise.resolve(opts.found ?? false)),
      activateUpdate: jasmine.createSpy('activateUpdate').and.resolveTo(opts.stale ?? false),
    };
    return { w, sw, reload };
  };
  const NOW = 1_800_000_000_000;

  it('reloads once when a new deploy is waiting: an old app shell does not know the new route', async () => {
    const { w, sw, reload } = setup({ found: true, stale: true });
    expect(await reloadOntoNewVersion(sw, w, NOW)).toBeTrue();
    expect(sw.checkForUpdate).toHaveBeenCalledBefore(sw.activateUpdate);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads when the worker had already downloaded the new version itself', async () => {
    const { w, sw, reload } = setup({ found: false, stale: true });
    expect(await reloadOntoNewVersion(sw, w, NOW)).toBeTrue();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('leaves a real 404 alone: the tab already runs the latest version', async () => {
    const { w, sw, reload } = setup({ found: false, stale: false });
    expect(await reloadOntoNewVersion(sw, w, NOW)).toBeFalse();
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not loop: no second reload inside the guard window, and the tab is not moved either', async () => {
    const { w, sw, reload } = setup({ found: true, stale: true, lastReload: NOW - STALE_RELOAD_GUARD_MS + 1 });
    expect(await reloadOntoNewVersion(sw, w, NOW)).toBeFalse();
    expect(sw.activateUpdate).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('recovers again for a later deploy once the guard window has passed', async () => {
    const { w, sw, reload } = setup({ found: true, stale: true, lastReload: NOW - STALE_RELOAD_GUARD_MS });
    expect(await reloadOntoNewVersion(sw, w, NOW)).toBeTrue();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload a visitor who left the 404 while the new version was downloading', async () => {
    const during = setup({ found: true, stale: true });
    during.sw.checkForUpdate.and.callFake(() => { (during.w.location as { pathname: string }).pathname = '/'; return Promise.resolve(true); });
    expect(await reloadOntoNewVersion(during.sw, during.w, NOW)).toBeFalse();
    expect(during.sw.activateUpdate).not.toHaveBeenCalled();

    const after = setup({ found: true, stale: true });
    after.sw.activateUpdate.and.callFake(() => { (after.w.location as { pathname: string }).pathname = '/'; return Promise.resolve(true); });
    expect(await reloadOntoNewVersion(after.sw, after.w, NOW)).toBeFalse();
    expect(during.reload).not.toHaveBeenCalled();
    expect(after.reload).not.toHaveBeenCalled();
  });

  it('stays on the 404 when offline or without a service worker', async () => {
    const offline = setup({ found: 'reject', stale: false });
    expect(await reloadOntoNewVersion(offline.sw, offline.w, NOW)).toBeFalse();
    const disabled = setup({ enabled: false, stale: true });
    expect(await reloadOntoNewVersion(disabled.sw, disabled.w, NOW)).toBeFalse();
    expect(disabled.sw.checkForUpdate).not.toHaveBeenCalled();
    expect(await reloadOntoNewVersion(null, disabled.w, NOW)).toBeFalse();
    expect(offline.reload).not.toHaveBeenCalled();
    expect(disabled.reload).not.toHaveBeenCalled();
  });
});
