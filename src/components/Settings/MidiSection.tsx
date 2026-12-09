import { useEffect, useRef, useState } from 'react';
import { accountsAvailable } from '../../sync/firebaseConfig';
import { Activity, Plug } from 'lucide-react';
import { useMidiStore } from '../../state/midi';
import { LEARNABLE_VOICES, notesForVoice } from '../../midi/drumMap';
import {
  startCalibration,
  type CalibrationRun,
} from '../../midi/runCalibration';
import type { CalibrationResult } from '../../midi/calibration';
import { useMetronomeStore } from '../../state/metronome';
import { Button, Toggle, Stepper, cn } from '../ui';
import { Section, Row } from './SettingsRow';

const VOICE_LABEL = Object.fromEntries(
  LEARNABLE_VOICES.map((v) => [v.voice, v.label]),
);

/** Settings → Drum kit (MIDI) (SPEC §14): connect, choose the input, map pads,
 *  and calibrate latency. */
export function MidiSection() {
  const status = useMidiStore((s) => s.status);
  const connect = useMidiStore((s) => s.connect);

  return (
    <Section title="Drum kit (MIDI)">
      {status === 'unsupported' ? (
        <p className="px-1 text-xs text-fg-secondary">
          Connecting an electronic kit needs Web MIDI, which Chrome, Edge and
          Firefox support on a computer. Safari and iPhone/iPad browsers
          don&apos;t.
        </p>
      ) : status === 'ready' ? (
        <Connected />
      ) : (
        <>
          <Row label="Electronic kit">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void connect()}
              disabled={status === 'connecting'}
            >
              <Plug size={14} strokeWidth={1.5} aria-hidden />
              {status === 'connecting' ? 'Connecting…' : 'Connect'}
            </Button>
          </Row>
          <p className="px-1 text-[11px] text-fg-muted">
            {status === 'denied'
              ? 'MIDI access was blocked. Allow it in the browser’s site settings, then connect again.'
              : `Plug your kit in over USB, then connect. Your playing is scored against the click: timing, consistency and dynamics. ${
                  accountsAvailable
                    ? 'Hit-by-hit detail stays in this browser; when you’re signed in, each session’s summary syncs with your history.'
                    : 'Nothing leaves your browser.'
                }`}
          </p>
        </>
      )}
    </Section>
  );
}

function Connected() {
  const inputs = useMidiStore((s) => s.inputs);
  const inputId = useMidiStore((s) => s.inputId);
  const selectInput = useMidiStore((s) => s.selectInput);
  const tracking = useMidiStore((s) => s.trackingEnabled);
  const setTracking = useMidiStore((s) => s.setTrackingEnabled);
  const lastHit = useMidiStore((s) => s.lastHit);

  return (
    <>
      <Row label="Input">
        {inputs.length === 0 ? (
          <span className="text-xs text-fg-tertiary">
            No device found — is the kit on?
          </span>
        ) : (
          <select
            value={inputId}
            onChange={(e) => selectInput(e.target.value)}
            aria-label="MIDI input"
            className="surface-deep h-8 max-w-[220px] rounded-[8px] px-2 text-xs text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="all">All inputs</option>
            {inputs.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        )}
      </Row>
      <Row>
        <Toggle
          label="Score my playing"
          checked={tracking}
          onChange={setTracking}
        />
      </Row>
      <Row label="Last hit">
        <span
          className="flex items-center gap-1.5 text-xs tabular-nums text-fg-secondary"
          aria-live="polite"
        >
          <Activity size={13} strokeWidth={1.5} aria-hidden />
          {lastHit
            ? `${lastHit.voice ? (VOICE_LABEL[lastHit.voice] ?? lastHit.voice) : 'Unmapped'} · note ${lastHit.note} · vel ${lastHit.velocity}`
            : 'Hit any pad'}
        </span>
      </Row>
      <PadMapping />
      <Latency />
    </>
  );
}

function PadMapping() {
  const overrides = useMidiStore((s) => s.overrides);
  const learning = useMidiStore((s) => s.learning);
  const startLearning = useMidiStore((s) => s.startLearning);
  const cancelLearning = useMidiStore((s) => s.cancelLearning);
  const resetMapping = useMidiStore((s) => s.resetMapping);

  // Leaving the screen mid-learn shouldn't leave the next hit swallowed.
  useEffect(() => () => cancelLearning(), [cancelLearning]);

  return (
    <Row>
      <details className="group py-1">
        <summary className="flex cursor-pointer list-none items-center justify-between text-sm text-fg">
          Pad mapping
          <span className="text-xs text-fg-tertiary group-open:hidden">
            General MIDI + your changes
          </span>
        </summary>
        <p className="mt-2 text-[11px] text-fg-muted">
          Press Learn, then hit that pad. Each pad can have several notes (head,
          rim, edge).
        </p>
        <ul className="mt-2 flex flex-col gap-1.5">
          {LEARNABLE_VOICES.map(({ voice, label }) => {
            const notes = notesForVoice(voice, overrides);
            const waiting = learning === voice;
            return (
              <li
                key={voice}
                className="flex items-center justify-between gap-3"
              >
                <span className="text-xs text-fg">{label}</span>
                <span className="flex items-center gap-2">
                  <span className="text-[11px] tabular-nums text-fg-tertiary">
                    {notes.length ? notes.join(', ') : '—'}
                  </span>
                  <Button
                    variant={waiting ? 'primary' : 'ghost'}
                    size="sm"
                    onClick={() =>
                      waiting ? cancelLearning() : startLearning(voice)
                    }
                  >
                    {waiting ? 'Hit the pad…' : 'Learn'}
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex justify-end">
          <Button variant="ghost" size="sm" onClick={resetMapping}>
            Reset to defaults
          </Button>
        </div>
      </details>
    </Row>
  );
}

function Latency() {
  const latencyMs = useMidiStore((s) => s.latencyMs);
  const calibratedAt = useMidiStore((s) => s.calibratedAt);
  const setLatency = useMidiStore((s) => s.setLatency);
  const isPlaying = useMetronomeStore((s) => s.isPlaying);

  const [progress, setProgress] = useState<{ i: number; total: number } | null>(
    null,
  );
  const [result, setResult] = useState<CalibrationResult | null>(null);
  const run = useRef<CalibrationRun | null>(null);
  useEffect(() => () => run.current?.cancel(), []);

  const begin = () => {
    setResult(null);
    const r = startCalibration((i, total) => setProgress({ i, total }));
    run.current = r;
    void r.done.then((res) => {
      run.current = null;
      setProgress(null);
      if (!res) return;
      setResult(res);
      if (res.ok) setLatency(res.latencyMs, true);
    });
  };

  return (
    <Row>
      <div className="flex flex-col gap-2 py-1">
        <Stepper
          label="Latency correction (ms)"
          value={latencyMs}
          min={-100}
          max={300}
          onChange={(v) => setLatency(v, false)}
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-fg-muted">
            {calibratedAt
              ? `Calibrated ${new Date(calibratedAt).toLocaleDateString()}`
              : 'Not calibrated yet — scores may read late.'}
          </span>
          {progress ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => run.current?.cancel()}
            >
              Cancel
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={begin}
              disabled={isPlaying}
            >
              Calibrate
            </Button>
          )}
        </div>
        {progress && (
          <div className="flex flex-col gap-1.5">
            <p className="text-xs text-fg-secondary">
              Hit the snare once on every click. The first 4 are warm-up.
            </p>
            <div className="flex gap-1" aria-hidden>
              {Array.from({ length: progress.total }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    'h-1.5 flex-1 rounded-full',
                    i <= progress.i ? 'bg-accent-gradient' : 'bg-fg/15',
                  )}
                />
              ))}
            </div>
          </div>
        )}
        {result && (
          <p
            role="status"
            className={cn(
              'text-xs',
              result.ok
                ? 'text-[color:var(--color-accent-text)]'
                : 'text-danger-text',
            )}
          >
            {result.ok
              ? `Saved: ${result.latencyMs} ms (±${result.sdMs} ms over ${result.hits} hits).`
              : result.reason}
          </p>
        )}
      </div>
    </Row>
  );
}
