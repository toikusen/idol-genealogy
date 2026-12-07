import { AudioLike, PackSound, PackSoundEnv, SOUND_KEY } from './collection-sound';

/** A fake page: records plays per file, a Map for localStorage. */
export const fakeSoundEnv = (opts: { stored?: string; visible?: boolean; refuse?: boolean } = {}) => {
  const plays: string[] = [];
  const store = new Map<string, string>(opts.stored ? [[SOUND_KEY, opts.stored]] : []);
  const env: PackSoundEnv = {
    makeAudio: src => {
      const a: AudioLike = {
        currentTime: 0, preload: '',
        play: () => { plays.push(src.split('/').pop()!); return opts.refuse ? Promise.reject(new DOMException('x', 'NotAllowedError')) : Promise.resolve(); },
        pause: () => {},
      };
      return a;
    },
    storage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
    visible: () => opts.visible ?? true,
  };
  return { env, plays, store };
};

describe('PackSound (IDOL-032)', () => {
  it('is on by default and remembers being turned off', () => {
    const { env, plays, store } = fakeSoundEnv();
    const sound = new PackSound(env);
    expect(sound.enabled).toBeTrue();
    sound.setEnabled(false);
    sound.play('flip');
    expect(plays).toEqual([]);
    expect(store.get(SOUND_KEY)).toBe('off');
    expect(new PackSound(env).enabled).toBeFalse();
  });

  it('plays nothing at all once off, not even a warm-up load', () => {
    const { env, plays } = fakeSoundEnv({ stored: 'off' });
    const made = spyOn(env, 'makeAudio').and.callThrough();
    const sound = new PackSound(env);
    sound.warm();
    (['tear', 'flip', 'revealAll', 'newCard'] as const).forEach(n => sound.play(n));
    expect(plays).toEqual([]);
    expect(made).not.toHaveBeenCalled();
  });

  it('restarts a sound instead of stacking it, one element per sound', () => {
    const { env, plays } = fakeSoundEnv();
    const made = spyOn(env, 'makeAudio').and.callThrough();
    const sound = new PackSound(env);
    for (let i = 0; i < 5; i++) sound.play('flip');
    expect(plays.length).toBe(5);
    expect(made).toHaveBeenCalledTimes(1);
  });

  it('stays quiet in the background and swallows an autoplay refusal', async () => {
    const hidden = fakeSoundEnv({ visible: false });
    new PackSound(hidden.env).play('tear');
    expect(hidden.plays).toEqual([]);
    const refused = fakeSoundEnv({ refuse: true });
    expect(() => new PackSound(refused.env).play('tear')).not.toThrow();
    await new Promise(r => setTimeout(r));
    expect(refused.plays).toEqual(['tear.m4a']);
  });
});
