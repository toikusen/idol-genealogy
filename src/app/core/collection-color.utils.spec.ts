import { normalizeMemberColor, readableOn } from './collection-color.utils';

describe('collection colour utils', () => {
  it('normalises the colour formats found in members.color', () => {
    expect(normalizeMemberColor('#D05253')).toBe('#d05253');
    expect(normalizeMemberColor('#9175c0 ')).toBe('#9175c0');
    expect(normalizeMemberColor('#fa0')).toBe('#ffaa00');
    expect(normalizeMemberColor('red')).toBe('#e53935');
    expect(normalizeMemberColor('')).toBeNull();
    expect(normalizeMemberColor(null)).toBeNull();
    expect(normalizeMemberColor('javascript:alert(1)')).toBeNull();
  });

  it('picks a readable text colour for light and dark member colours', () => {
    expect(readableOn('#ffffff')).toBe('#211b38');
    expect(readableOn('#ffd700')).toBe('#211b38');
    expect(readableOn('#00008b')).toBe('#ffffff');
    expect(readableOn('#921aff')).toBe('#ffffff');
  });
});
