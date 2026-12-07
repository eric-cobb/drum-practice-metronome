// Web MIDI input (SPEC §14). Owns the MIDIAccess object, listens to the
// selected input(s), and turns note-on messages into drum hits for whoever
// subscribes (the tracker, the pad-learn flow, calibration). No React here;
// the midi store wraps this with UI state.

export interface MidiInputInfo {
  id: string;
  name: string;
  manufacturer: string;
}

/** A raw note-on from the kit. `perfMs` is the message's own timestamp on the
 *  performance.now() clock, taken by the browser when it arrived — more
 *  accurate than reading the clock in the handler. */
export interface RawMidiHit {
  note: number;
  velocity: number;
  channel: number;
  perfMs: number;
  inputId: string;
}

type HitListener = (hit: RawMidiHit) => void;
type DevicesListener = (inputs: MidiInputInfo[]) => void;

const hitListeners = new Set<HitListener>();
const deviceListeners = new Set<DevicesListener>();
let access: MIDIAccess | null = null;
/** 'all' listens to every connected input. */
let selected: string = 'all';

export function isMidiSupported(): boolean {
  return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
}

export function onMidiHit(listener: HitListener): () => void {
  hitListeners.add(listener);
  return () => hitListeners.delete(listener);
}

export function onMidiDevices(listener: DevicesListener): () => void {
  deviceListeners.add(listener);
  return () => deviceListeners.delete(listener);
}

/** Parse one MIDI message into a hit, or null if it isn't a note-on. A note-on
 *  with velocity 0 is a note-off by convention; note-offs, CCs (hi-hat pedal
 *  position), and aftertouch (cymbal chokes) are ignored. */
export function parseNoteOn(
  data: Uint8Array | null | undefined,
): { note: number; velocity: number; channel: number } | null {
  if (!data || data.length < 3) return null;
  const status = data[0] & 0xf0;
  if (status !== 0x90 || data[2] === 0) return null;
  return { note: data[1], velocity: data[2], channel: (data[0] & 0x0f) + 1 };
}

function listInputs(): MidiInputInfo[] {
  if (!access) return [];
  const out: MidiInputInfo[] = [];
  access.inputs.forEach((input) => {
    if (input.state === 'connected') {
      out.push({
        id: input.id,
        name: input.name ?? 'MIDI input',
        manufacturer: input.manufacturer ?? '',
      });
    }
  });
  return out;
}

function handleMessage(this: MIDIInput, e: MIDIMessageEvent): void {
  const parsed = parseNoteOn(e.data);
  if (!parsed) return;
  const hit: RawMidiHit = { ...parsed, perfMs: e.timeStamp, inputId: this.id };
  hitListeners.forEach((l) => l(hit));
}

function attach(): void {
  if (!access) return;
  access.inputs.forEach((input) => {
    const listen = selected === 'all' || input.id === selected;
    input.onmidimessage = listen ? handleMessage : null;
  });
}

function notifyDevices(): void {
  const inputs = listInputs();
  deviceListeners.forEach((l) => l(inputs));
}

/** Request MIDI access (no SysEx — we only read notes) and start listening.
 *  Resolves with the connected inputs. Throws if the browser refuses. */
export async function connectMidi(): Promise<MidiInputInfo[]> {
  if (!isMidiSupported()) throw new Error('Web MIDI is not supported in this browser.');
  if (!access) {
    access = await navigator.requestMIDIAccess({ sysex: false });
    // Hot-plug: re-attach handlers and refresh the list when a kit is plugged
    // in or out (USB kits often re-enumerate after power-cycling).
    access.onstatechange = () => {
      attach();
      notifyDevices();
    };
  }
  attach();
  return listInputs();
}

/** Listen to one input by id, or 'all'. */
export function selectMidiInput(id: string): void {
  selected = id;
  attach();
}

/** Test hook: feed a hit as if it came from the kit (simulated input in dev and
 *  in tests — the browser pane has no MIDI device). */
export function injectMidiHit(hit: RawMidiHit): void {
  hitListeners.forEach((l) => l(hit));
}
