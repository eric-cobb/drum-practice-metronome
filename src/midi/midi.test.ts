import { describe, expect, it } from 'vitest';
import { parseNoteOn } from './midiInput';
import { notesForVoice, voiceFamily, voiceForNote } from './drumMap';
import { computeCalibration, median } from './calibration';
import { parseMidiSettings } from '../state/midi';

describe('parseNoteOn', () => {
  it('reads note-on on any channel', () => {
    expect(parseNoteOn(new Uint8Array([0x99, 38, 100]))).toEqual({
      note: 38,
      velocity: 100,
      channel: 10,
    });
  });
  it('ignores note-off, velocity-0 note-on, CC and short messages', () => {
    expect(parseNoteOn(new Uint8Array([0x89, 38, 64]))).toBeNull();
    expect(parseNoteOn(new Uint8Array([0x99, 38, 0]))).toBeNull();
    expect(parseNoteOn(new Uint8Array([0xb9, 4, 90]))).toBeNull();
    expect(parseNoteOn(new Uint8Array([0xf8]))).toBeNull();
    expect(parseNoteOn(null)).toBeNull();
  });
});

describe('drum map', () => {
  it('maps General MIDI defaults', () => {
    expect(voiceForNote(38, {})).toBe('snare');
    expect(voiceForNote(36, {})).toBe('kick');
    expect(voiceForNote(42, {})).toBe('hihat-closed');
    expect(voiceForNote(99, {})).toBeNull();
  });
  it('lets overrides remap or ignore a note', () => {
    expect(voiceForNote(38, { 38: 'tom-high' })).toBe('tom-high');
    expect(voiceForNote(38, { 38: null })).toBeNull();
    expect(voiceForNote(99, { 99: 'crash' })).toBe('crash');
  });
  it('lists notes per voice with overrides applied', () => {
    expect(notesForVoice('snare', {})).toEqual([37, 38, 40]);
    expect(notesForVoice('snare', { 40: 'tom-high', 99: 'snare' })).toEqual([37, 38, 99]);
  });
  it('groups hi-hat and ride articulations into families', () => {
    expect(voiceFamily('hihat-open')).toBe(voiceFamily('hihat-closed'));
    expect(voiceFamily('ride-bell')).toBe(voiceFamily('ride'));
    expect(voiceFamily('hihat-foot')).not.toBe(voiceFamily('hihat-closed'));
  });
});

describe('calibration', () => {
  const beat = 60 / 90;
  const clicks = Array.from({ length: 24 }, (_, i) => 1 + i * beat);

  it('finds a constant latency through small jitter', () => {
    const jitter = [3, -2, 4, -5, 1, 0, 2, -3, 5, -1];
    const hits = clicks.map((c, i) => c + 0.025 + jitter[i % jitter.length] / 1000);
    const r = computeCalibration(clicks, hits, beat);
    expect(r.ok).toBe(true);
    expect(r.latencyMs).toBeGreaterThanOrEqual(24);
    expect(r.latencyMs).toBeLessThanOrEqual(27);
    expect(r.hits).toBe(20); // 4 warm-up clicks dropped
  });

  it('trims a single flub', () => {
    const hits = clicks.map((c) => c + 0.02);
    hits[10] = clicks[10] + 0.2;
    const r = computeCalibration(clicks, hits, beat);
    expect(r.ok).toBe(true);
    expect(r.latencyMs).toBe(20);
  });

  it('rejects too few hits', () => {
    const r = computeCalibration(clicks, clicks.slice(0, 8), beat);
    expect(r.ok).toBe(false);
  });

  it('median handles even and odd lengths', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe('parseMidiSettings', () => {
  it('falls back to defaults on garbage and clamps latency', () => {
    expect(parseMidiSettings('nope').latencyMs).toBe(0);
    const s = parseMidiSettings(
      JSON.stringify({ latencyMs: 9999, overrides: { 38: 'snare', 300: 'kick', x: 'tom' } }),
    );
    expect(s.latencyMs).toBe(300);
    expect(s.overrides).toEqual({ 38: 'snare' });
  });
});
