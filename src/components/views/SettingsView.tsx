import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import { useMetronomeStore } from '../../state/metronome';
import {
  useExerciseStore,
  COUNT_IN_BARS_MIN,
  COUNT_IN_BARS_MAX,
} from '../../state/exercises';
import {
  useSessionStore,
  downloadSessions,
  parseSessionImport,
} from '../../state/sessions';
import { useThemeStore, type Theme } from '../../state/theme';
import { useTourStore } from '../../state/tour';
import { askConfirm } from '../../state/confirm';
import {
  getPersistenceStatus,
  type PersistenceStatus,
} from '../../db/persistence';
import { MessageSquare, Volume2 } from 'lucide-react';
import {
  usePreferences,
  CLICK_SOUNDS,
  MASTER_VOLUME_MAX,
} from '../../state/preferences';
import { previewClickSound } from '../../audio/scheduler';
import { isWakeLockSupported } from '../../hooks/useWakeLock';
import { Button, Toggle, Stepper, cn } from '../ui';
import { Section, Row } from '../Settings/SettingsRow';
import { MidiSection } from '../Settings/MidiSection';
import { AccountSection } from '../Settings/AccountSection';
import { useAccountStore } from '../../state/account';
import { accountsAvailable } from '../../sync/firebaseConfig';
import { FEEDBACK_URL } from '../../feedback';

const THEMES: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Auto' },
];

/** Global keyboard shortcuts, mirroring useKeyboardShortcuts (SPEC §9). */
const SHORTCUTS: { keys: string[]; action: string }[] = [
  { keys: ['Space'], action: 'Play / stop (skip count-in)' },
  { keys: ['↑', '↓'], action: 'Tempo ±1 BPM (Shift: ±5)' },
  { keys: ['T'], action: 'Tap tempo' },
  { keys: ['R'], action: 'Reset rep counter' },
  { keys: ['N'], action: 'Next exercise (Exercise mode)' },
  { keys: ['P'], action: 'Previous exercise (Exercise mode)' },
  { keys: ['Esc'], action: 'Stop & discard session' },
];

/** A single key-cap. */
function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="surface-deep inline-flex min-w-[22px] items-center justify-center rounded-[8px] px-1.5 py-0.5 text-[10px] font-medium leading-none text-fg-secondary">
      {children}
    </kbd>
  );
}

/** A labeled 0–max volume slider shown as a percentage ("Off" at 0). */
function VolumeSlider({
  label,
  value,
  max = 1,
  onChange,
}: {
  label: string;
  value: number;
  max?: number;
  onChange: (v: number) => void;
}) {
  const pct = Math.round(value * 100);
  return (
    <label className="flex items-center gap-3">
      <span className="w-24 shrink-0 text-sm text-fg">{label}</span>
      <input
        type="range"
        min={0}
        max={Math.round(max * 100)}
        step={5}
        value={pct}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        aria-label={`${label} volume`}
        className="w-full accent-[var(--color-accent)]"
      />
      <span className="w-10 shrink-0 text-right text-xs tabular-nums text-fg-secondary">
        {pct === 0 ? 'Off' : `${pct}%`}
      </span>
    </label>
  );
}

function Hairline() {
  return <div className="my-6 h-px bg-line" />;
}

export function SettingsView() {
  const accountsShown = useAccountStore((s) => s.status !== 'unavailable');
  const countInEnabled = useExerciseStore((s) => s.countInEnabled);
  const setCountInEnabled = useExerciseStore((s) => s.setCountInEnabled);
  const countInBars = useExerciseStore((s) => s.countInBars);
  const setCountInBars = useExerciseStore((s) => s.setCountInBars);
  const autoStartNext = useExerciseStore((s) => s.autoStartNext);
  const setAutoStartNext = useExerciseStore((s) => s.setAutoStartNext);
  const preRollEnabled = useMetronomeStore((s) => s.preRollEnabled);
  const setPreRollEnabled = useMetronomeStore((s) => s.setPreRollEnabled);

  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const startTour = useTourStore((s) => s.start);
  const prefs = usePreferences();
  const setPref = prefs.setPreference;

  const sessions = useSessionStore((s) => s.sessions);
  const importSessions = useSessionStore((s) => s.importSessions);

  const [storage, setStorage] = useState<PersistenceStatus>('unknown');
  useEffect(() => {
    void getPersistenceStatus().then(setStorage);
  }, []);

  const [replaceAll, setReplaceAll] = useState(false);
  const [importMsg, setImportMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const onPickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportMsg(null);
    try {
      const parsed = parseSessionImport(JSON.parse(await file.text()));
      if (!parsed.ok) {
        setImportMsg({ ok: false, text: parsed.error });
        return;
      }
      if (
        replaceAll &&
        !(await askConfirm({
          title: 'Replace all session history?',
          body: 'This deletes your current session history and replaces it with the imported file.',
          confirmLabel: 'Replace all',
          destructive: true,
        }))
      ) {
        return;
      }
      const { added, skipped } = await importSessions(
        parsed.sessions,
        replaceAll,
      );
      setImportMsg({
        ok: true,
        text: `Imported ${added} new ${added === 1 ? 'session' : 'sessions'}, skipped ${skipped} ${skipped === 1 ? 'duplicate' : 'duplicates'}.`,
      });
    } catch {
      setImportMsg({ ok: false, text: 'Could not read the file as JSON.' });
    }
  };

  return (
    <div className="mx-auto max-w-[720px] px-4 pb-10 pt-4 sm:px-8 sm:pt-8">
      <div className="mb-6 flex flex-col gap-1">
        <h1 className="text-[1.3rem] font-semibold leading-tight tracking-[-0.02em] text-fg sm:text-[1.55rem]">
          Settings
        </h1>
        <p className="mt-1 text-sm text-fg-secondary">
          Appearance, sound, practice defaults, and local storage.
        </p>
      </div>

      {accountsShown && (
        <>
          <AccountSection />
          <Hairline />
        </>
      )}

      <Section title="Appearance">
        <Row label="Theme">
          <div
            role="radiogroup"
            aria-label="Theme"
            className="surface-deep inline-flex rounded-[8px] p-0.5"
          >
            {THEMES.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                onClick={() => setTheme(value)}
                className={cn(
                  'h-7 rounded-[8px] px-3 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                  theme === value
                    ? 'bg-surface-raised text-fg shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                    : 'text-fg-tertiary hover:text-fg-secondary',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </Row>
        <Row>
          <Toggle
            label="Color R/L sticking"
            checked={prefs.stickingColors}
            onChange={(v) => setPref('stickingColors', v)}
          />
        </Row>
        <Row>
          <Toggle
            label="Flash notation on each downbeat"
            checked={prefs.downbeatFlash}
            onChange={(v) => setPref('downbeatFlash', v)}
          />
        </Row>
        {isWakeLockSupported() && (
          <Row>
            <Toggle
              label="Keep screen awake while playing"
              checked={prefs.keepAwake}
              onChange={(v) => setPref('keepAwake', v)}
            />
          </Row>
        )}
      </Section>

      <Hairline />

      <Section title="Sound">
        <Row>
          <div className="flex flex-col gap-2 py-1">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-fg">Click sound</span>
              <Button variant="ghost" size="sm" onClick={previewClickSound}>
                <Volume2 size={14} strokeWidth={1.5} aria-hidden />
                Preview
              </Button>
            </div>
            <div
              role="radiogroup"
              aria-label="Click sound"
              className="surface-deep flex flex-wrap rounded-[8px] p-0.5"
            >
              {CLICK_SOUNDS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.clickSound === value}
                  onClick={() => {
                    setPref('clickSound', value);
                    previewClickSound();
                  }}
                  className={cn(
                    'h-7 flex-1 rounded-[8px] px-2 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                    prefs.clickSound === value
                      ? 'bg-surface-raised text-fg shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                      : 'text-fg-tertiary hover:text-fg-secondary',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </Row>
        <Row>
          <div className="flex flex-col gap-2 py-1">
            <VolumeSlider
              label="Master"
              value={prefs.masterVolume}
              max={MASTER_VOLUME_MAX}
              onChange={(v) => setPref('masterVolume', v)}
            />
            <VolumeSlider
              label="Accent"
              value={prefs.accentVolume}
              onChange={(v) => setPref('accentVolume', v)}
            />
            <VolumeSlider
              label="Beat"
              value={prefs.beatVolume}
              onChange={(v) => setPref('beatVolume', v)}
            />
            <VolumeSlider
              label="Subdivision"
              value={prefs.subVolume}
              onChange={(v) => setPref('subVolume', v)}
            />
          </div>
        </Row>
        <p className="px-1 text-[11px] text-fg-muted">
          Set Subdivision to Off to hear only the main beats. Changes apply
          while playing.
        </p>
      </Section>

      <Hairline />

      <MidiSection />

      <Hairline />

      <Section title="Practice defaults">
        <Row>
          <Toggle
            label="Count-in between exercises"
            checked={countInEnabled}
            onChange={setCountInEnabled}
          />
        </Row>
        <Row>
          <Stepper
            label="Default count-in bars"
            value={countInBars}
            min={COUNT_IN_BARS_MIN}
            max={COUNT_IN_BARS_MAX}
            onChange={setCountInBars}
          />
        </Row>
        <Row>
          <Toggle
            label="Pre-roll countdown"
            checked={preRollEnabled}
            onChange={setPreRollEnabled}
          />
        </Row>
        <Row>
          <Toggle
            label="Auto-start next exercise"
            checked={autoStartNext}
            onChange={setAutoStartNext}
          />
        </Row>
      </Section>

      <Hairline />

      <Section title="Storage">
        <Row label="Storage">
          <span className="text-sm tabular-nums text-fg-secondary">
            {storage === 'persistent'
              ? 'Persistent ✓'
              : storage === 'best-effort'
                ? 'Best-effort'
                : 'Unknown'}
          </span>
        </Row>
        <Row label="Export sessions">
          <Button
            variant="secondary"
            size="sm"
            disabled={sessions.length === 0}
            onClick={() => downloadSessions(sessions)}
          >
            Export
          </Button>
        </Row>
        <Row label="Import sessions">
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-fg-tertiary">
              <input
                type="checkbox"
                checked={replaceAll}
                onChange={(e) => setReplaceAll(e.target.checked)}
                className="accent-[var(--color-accent)]"
              />
              Replace all
            </label>
            {/* No `accept` filter — see LibraryActions: the application/json
                MIME can grey out .json files in the OS dialog. */}
            <input
              ref={fileRef}
              type="file"
              onChange={onPickFile}
              className="hidden"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileRef.current?.click()}
            >
              Import
            </Button>
          </div>
        </Row>
        {importMsg && (
          <p
            role="status"
            className={cn(
              'px-1 text-xs',
              importMsg.ok
                ? 'text-[color:var(--color-accent-text)]'
                : 'text-danger-text',
            )}
          >
            {importMsg.text}
          </p>
        )}
        <p className="px-1 text-[11px] text-fg-muted">
          {accountsAvailable
            ? 'Sessions are stored in your browser, and in your account while you’re signed in. Export to keep a backup of your own.'
            : 'Sessions are stored locally in your browser. Export regularly as a backup.'}
        </p>
      </Section>

      <Hairline />

      <Section title="Help">
        {/* Stacked (label above the buttons): three tour buttons won't fit beside
            an inline label on a narrow panel, where the label would wrap. */}
        <Row>
          <div className="flex flex-col gap-2">
            <span className="text-sm text-fg">Take the tour</span>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => startTour('free')}
              >
                Free mode
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => startTour('practice')}
              >
                Exercise mode
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => startTour('library')}
              >
                Library
              </Button>
            </div>
          </div>
        </Row>
        <Row>
          <div className="flex flex-col gap-2">
            <span className="text-sm text-fg">Keyboard shortcuts</span>
            <dl className="flex flex-col gap-1.5">
              {SHORTCUTS.map(({ keys, action }) => (
                <div key={action} className="flex items-center gap-3">
                  <dt className="flex w-16 shrink-0 items-center gap-1">
                    {keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </dt>
                  <dd className="text-xs text-fg-secondary">{action}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Row>
        <Row label="Send feedback">
          <a
            href={FEEDBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="surface-deep inline-flex h-8 items-center gap-2 rounded-[8px] px-3 text-xs font-medium text-fg transition duration-[120ms] hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
          >
            <MessageSquare size={14} strokeWidth={1.5} aria-hidden />
            Open form
          </a>
        </Row>
      </Section>
    </div>
  );
}
