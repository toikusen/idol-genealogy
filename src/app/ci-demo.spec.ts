describe('CI demo (intentionally failing, do not merge)', () => {
  it('fails on purpose', () => {
    expect(1 + 1).toBe(3);
  });
});
