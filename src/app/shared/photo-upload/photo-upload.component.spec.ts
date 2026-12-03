import { PhotoUploadComponent } from './photo-upload.component';
import { isSquarePhoto } from '../../core/storage.service';
import { isDiscPhoto } from '../../pages/collection/collection-card.component';

const BASE = 'https://x.supabase.co/storage/v1/object/public/member-photos';

/** A solid red source image of the given size, as a data URL. */
const redImage = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f00';
  ctx.fillRect(0, 0, w, h);
  return c.toDataURL('image/png');
};

const decode = async (blob: Blob) => {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  return { w: bmp.width, h: bmp.height, px: (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data };
};

describe('PhotoUploadComponent crop output', () => {
  it('uploads a full square with no black corners', async () => {
    const c = new PhotoUploadComponent({} as never);
    c.cropSrc = redImage(800, 600);
    const img = new Image();
    await new Promise(r => { img.onload = r; img.src = c.cropSrc; });
    c.onImageLoad(img);
    c.offsetX = 40; // dragged off-centre still covers the square

    const out = await decode(await (c as any).renderCrop());
    expect(out.w).toBe(out.h);
    for (const [x, y] of [[0, 0], [out.w - 1, 0], [0, out.h - 1], [out.w - 1, out.h - 1]]) {
      const [r, g, b] = out.px(x, y);
      expect(r).toBeGreaterThan(200);
      expect(g + b).toBeLessThan(60);
    }
  });
});

describe('photo shape detection', () => {
  it('tells new square uploads from old circle ones', () => {
    const fresh = `${BASE}/members/sq-1764800000000-abc.jpg`;
    const old = `${BASE}/members/1764800000000-abc.jpg`;
    expect(isSquarePhoto(fresh)).toBeTrue();
    expect(isSquarePhoto(`${fresh}?width=320`)).toBeTrue();
    expect(isSquarePhoto(old)).toBeFalse();
    expect(isSquarePhoto('https://cdn.example/sq-a.jpg')).toBeFalse();
    expect(isSquarePhoto(null)).toBeFalse();

    expect(isDiscPhoto(old)).toBeTrue();
    expect(isDiscPhoto(fresh)).toBeFalse();
    expect(isDiscPhoto(`${BASE}/ig/abc.jpg`)).toBeFalse();
  });
});
