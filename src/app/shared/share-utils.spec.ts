import { canShareFile, copyText, downloadBlob, shareImageFile } from './share-utils';

describe('share-utils (IDOL-042)', () => {
  const png = () => new File([new Uint8Array(1)], 'a.png', { type: 'image/png' });
  const nav = navigator as Navigator & { share?: unknown; canShare?: unknown };
  let original: { share: unknown; canShare: unknown };
  const stub = (key: 'share' | 'canShare', value: unknown) => Object.defineProperty(navigator, key, { configurable: true, value });

  beforeEach(() => (original = { share: nav.share, canShare: nav.canShare }));
  afterEach(() => { stub('share', original.share); stub('canShare', original.canShare); });

  it('shares exactly one image file, no text or link beside it', async () => {
    const share = jasmine.createSpy('share').and.resolveTo();
    stub('share', share);
    const file = png();
    expect(await shareImageFile(file)).toBe('shared');
    expect(share).toHaveBeenCalledOnceWith({ files: [file] });
  });

  it('tells a closed sheet from a refusal', async () => {
    stub('share', () => Promise.reject(new DOMException('x', 'AbortError')));
    expect(await shareImageFile(png())).toBe('cancelled');
    stub('share', () => Promise.reject(new DOMException('x', 'NotAllowedError')));
    expect(await shareImageFile(png())).toBe('failed');
  });

  it('canShareFile follows navigator.canShare and survives its absence or a throw', () => {
    stub('canShare', undefined);
    expect(canShareFile(png())).toBeFalse();
    stub('canShare', () => { throw new TypeError('x'); });
    expect(canShareFile(png())).toBeFalse();
    stub('canShare', () => true);
    expect(canShareFile(png())).toBeTrue();
  });

  it('copies text only: the link, never an image', async () => {
    const writeText = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    const write = spyOn(navigator.clipboard, 'write').and.resolveTo();
    expect(await copyText('https://idolmaps.com/collection?card=x')).toBeTrue();
    expect(writeText).toHaveBeenCalledOnceWith('https://idolmaps.com/collection?card=x');
    expect(write).not.toHaveBeenCalled();
  });

  it('downloads under the given file name', () => {
    const click = spyOn(HTMLAnchorElement.prototype, 'click');
    downloadBlob(new Blob(['x'], { type: 'image/png' }), 'idolmaps-card.png');
    const a = click.calls.mostRecent().object as HTMLAnchorElement;
    expect(a.download).toBe('idolmaps-card.png');
    expect(a.href).toMatch(/^blob:/);
    expect(a.isConnected).toBeFalse();
  });
});
