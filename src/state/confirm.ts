// A tiny global confirm dialog (replaces native window.confirm, which can't be
// styled to match the app and has accessibility quirks). Call `askConfirm({...})`
// from anywhere; it returns a Promise<boolean>. <ConfirmHost> (rendered once at
// the app root) shows the dialog and resolves the promise.
//
// `askConfirmWithOption` adds one checkbox (off by default), for a choice that
// goes with the action, like removing this browser's data when signing out.

import { create } from 'zustand';

export interface ConfirmOptions {
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Style the confirm button as destructive (red). */
  destructive?: boolean;
}

export interface ConfirmCheckbox {
  label: string;
  /** A line under the label, shown while it's ticked. */
  hint?: string;
  /** Confirm button label while ticked (default: unchanged). */
  confirmLabel?: string;
  /** Style the confirm button as destructive while ticked. */
  destructive?: boolean;
}

export interface ConfirmResult {
  confirmed: boolean;
  /** Whether the checkbox was ticked (false when cancelled). */
  checked: boolean;
}

interface PendingConfirm extends ConfirmOptions {
  /** Distinguishes one dialog from the next (the host's React key). */
  id: number;
  checkbox?: ConfirmCheckbox;
  resolve: (result: ConfirmResult) => void;
}

interface ConfirmState {
  request: PendingConfirm | null;
  open: (
    opts: ConfirmOptions & { checkbox?: ConfirmCheckbox },
  ) => Promise<ConfirmResult>;
  resolve: (ok: boolean, checked?: boolean) => void;
}

let nextId = 0;

export const useConfirmStore = create<ConfirmState>((set, get) => ({
  request: null,
  open: (opts) =>
    new Promise<ConfirmResult>((resolve) => {
      // If a confirm is already open, dismiss it as cancelled first.
      const existing = get().request;
      if (existing) existing.resolve({ confirmed: false, checked: false });
      set({ request: { ...opts, id: ++nextId, resolve } });
    }),
  resolve: (ok, checked = false) => {
    const req = get().request;
    if (req) {
      req.resolve({ confirmed: ok, checked: ok && checked });
      set({ request: null });
    }
  },
}));

/** Show a confirm dialog and resolve to true (confirmed) / false (cancelled). */
export const askConfirm = async (opts: ConfirmOptions): Promise<boolean> =>
  (await useConfirmStore.getState().open(opts)).confirmed;

/** A confirm dialog with one checkbox, unticked to start. */
export const askConfirmWithOption = (
  opts: ConfirmOptions & { checkbox: ConfirmCheckbox },
): Promise<ConfirmResult> => useConfirmStore.getState().open(opts);
