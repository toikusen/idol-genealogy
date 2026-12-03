import { nameWidth, PACK_ART, PACK_ARTS, packNameSize, packSrcset } from './collection-pack.component';

describe('collection pack art', () => {
  it('uses pack B, with its torn picture', () => {
    expect(PACK_ART).toBe(PACK_ARTS.lilac);
    expect(PACK_ART.open).toBe('open');
    expect(PACK_ARTS.pearl.open).toBeNull();
  });

  it('keeps the tear line inside the pouch, measured on the 1250 × 2050 canvas', () => {
    for (const art of [PACK_ARTS.lilac, PACK_ARTS.pearl]) {
      expect(art.height).toBe(164);
      expect(art.notchX).toBeLessThan(art.endX);
    }
    expect(PACK_ARTS.lilac.tearY * 12.5).toBeCloseTo(304, 0);
    expect(PACK_ARTS.pearl.tearY * 12.5).toBeCloseTo(307, 0);
  });

  it('serves 1x and 2x WebP', () => {
    expect(packSrcset('lilac')).toBe('/collection/pack/lilac.webp 1x, /collection/pack/lilac@2x.webp 2x');
  });

  it('sets short group names on one line at full size, shrinks, then wraps onto two lines', () => {
    expect(packNameSize('AXIA')).toEqual({ size: 17, lines: 1 });
    const mid = packNameSize('月宵◇クレシェンテ');
    expect(mid.lines).toBe(1);
    expect(mid.size).toBeLessThanOrEqual(17);
    expect(mid.size).toBeGreaterThanOrEqual(11);
    const long = packNameSize('とっても長いアイドルグループの名前がここに入りますプロジェクト');
    expect(long.lines).toBe(2);
    expect(long.size).toBeGreaterThanOrEqual(9);
    expect(long.size).toBeLessThanOrEqual(13);
    // Capitals are wide: a mixed name that would just fit by character count wraps instead (seen in WebKit).
    expect(packNameSize('存在証明 NO FACE NO REaLiTY').lines).toBe(2);
    for (const name of ['AXIA', '月宵◇クレシェンテ', 'Very Long English Group Name']) {
      const { size, lines } = packNameSize(name);
      if (lines === 1) expect(size * nameWidth(name)).toBeLessThanOrEqual(170.01);
    }
  });
});
