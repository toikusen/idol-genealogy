import { AudioLike, PackSound, PackSoundEnv, SOUND_KEY } from './collection-sound';

/** A fake page: records plays per file, a Map for localStorage. */
export const fakeSoundEnv = (opts: { stored?: string; visible?: boolean; refuse?: boolean | string; session?: { type: string } } = {}) => {
  const plays: string[] = [];
  /** Muted plays (iOS unlock), kept apart from what the player hears. */
  const primes: string[] = [];
  const els: AudioLike[] = [];
  const store = new Map<string, string>(opts.stored ? [[SOUND_KEY, opts.stored]] : []);
  const env: PackSoundEnv = {
    makeAudio: src => {
      const a: AudioLike = {
        currentTime: 0, preload: '', muted: false,
        play: () => {
          (a.muted ? primes : plays).push(src.split('/').pop()!);
          const refusal = opts.refuse === true ? 'NotAllowedError' : opts.refuse;
          return refusal ? Promise.reject(new DOMException('x', refusal)) : Promise.resolve();
        },
        pause: () => {},
      };
      els.push(a);
      return a;
    },
    storage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
    visible: () => opts.visible ?? true,
    audioSession: () => opts.session,
  };
  return { env, plays, primes, els, store };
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

  it('sets navigator.audioSession to ambient once, before the first sound, where it exists', () => {
    const session = { type: 'auto' };
    const { env } = fakeSoundEnv({ session });
    const sound = new PackSound(env);
    expect(session.type).toBe('auto');
    sound.play('flip');
    expect(session.type).toBe('ambient');
    session.type = 'playback';
    sound.play('flip');
    expect(session.type).toBe('playback');
  });

  it('works without navigator.audioSession and leaves it alone when off', () => {
    expect(() => new PackSound(fakeSoundEnv().env).play('flip')).not.toThrow();
    const session = { type: 'auto' };
    new PackSound(fakeSoundEnv({ stored: 'off', session }).env).play('flip');
    expect(session.type).toBe('auto');
  });

  it('primes a sound muted on a press, once, and a real play after it is heard unmuted', async () => {
    const { env, plays, primes, els } = fakeSoundEnv();
    const sound = new PackSound(env);
    sound.prime('tear');
    sound.prime('tear');
    expect(primes).toEqual(['tear.m4a']);
    expect(plays).toEqual([]);
    await Promise.resolve();
    expect(els[0].muted).toBeFalse();
    sound.play('tear');
    expect(plays).toEqual(['tear.m4a']);
  });

  it('a real play before the muted start settles keeps playing, unmuted', async () => {
    const { env, els } = fakeSoundEnv();
    const sound = new PackSound(env);
    sound.prime('tear');
    sound.play('tear');
    const pause = spyOn(els[0], 'pause');
    await Promise.resolve();
    expect(els[0].muted).toBeFalse();
    expect(pause).not.toHaveBeenCalled();
  });

  it('a muted start the browser aborts leaves the sound unprimed, so the next click tries again', async () => {
    const { env, primes, els } = fakeSoundEnv({ refuse: 'AbortError' });
    const sound = new PackSound(env);
    sound.prime('tear');
    await Promise.resolve();
    await Promise.resolve();
    expect(els[0].muted).toBeFalse();
    sound.prime('tear');
    expect(primes).toEqual(['tear.m4a', 'tear.m4a']);
  });

  it('primes nothing while off', () => {
    const { env, primes } = fakeSoundEnv({ stored: 'off' });
    new PackSound(env).prime('tear');
    expect(primes).toEqual([]);
  });
});
