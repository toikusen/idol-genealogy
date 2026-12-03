import { sharePathFor } from './gacha.component';

describe('sharePathFor', () => {
  it('links the pack that was opened, not whatever the address bar says later', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(sharePathFor('all')).toBe('/gacha');
    expect(sharePathFor(id)).toBe(`/gacha?group=${id}`);
  });
});
