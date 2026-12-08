import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  MASTER_VOLUME_MAX,
  parsePreferences,
} from './preferences';

describe('parsePreferences', () => {
  it('returns defaults for missing or corrupt storage', () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{not json')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('"a string"')).toEqual(DEFAULT_PREFERENCES);
  });

  it('keeps valid fields and replaces invalid ones', () => {
    const p = parsePreferences(
      JSON.stringify({
        clickSound: 'cowbell',
        masterVolume: 9,
        subVolume: -1,
        beatVolume: 'loud',
        stickingColors: false,
        downbeatFlash: 'yes',
      }),
    );
    expect(p.clickSound).toBe('cowbell');
    expect(p.masterVolume).toBe(MASTER_VOLUME_MAX);
    expect(p.subVolume).toBe(0);
    expect(p.beatVolume).toBe(DEFAULT_PREFERENCES.beatVolume);
    expect(p.stickingColors).toBe(false);
    expect(p.downbeatFlash).toBe(DEFAULT_PREFERENCES.downbeatFlash);
  });

  it('rejects an unknown click sound', () => {
    expect(parsePreferences('{"clickSound":"gong"}').clickSound).toBe(
      'classic',
    );
  });
});
