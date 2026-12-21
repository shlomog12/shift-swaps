import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFocusTrap } from '../lib/focusTrap';
import { whatsappUrl } from '../lib/share';
import { WhatsAppIcon } from './WhatsAppIcon';

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Styles the confirm button as destructive. */
  danger?: boolean;
  /** The user must type this word before the confirm button is enabled. */
  requireText?: string;
}

export interface AskOptions {
  title: string;
  message?: ReactNode;
  confirmLabel: string;
  initial?: string;
  placeholder?: string;
  maxLength?: number;
}

type ToastKind = 'success' | 'error' | 'info';

/** After an action, an offer to tell the other person on WhatsApp. */
export interface ShareOffer {
  /** Who to tell, e.g. "אפשר לעדכן את דני בוואטסאפ". */
  message: string;
  /** The WhatsApp message. */
  text: string;
  /** Label of the WhatsApp button. */
  label: string;
  /** Straight to this person's chat (international form), when they added a phone. */
  phone?: string | null;
  /**
   * The person will not hear of it otherwise (no phone notifications): the bar stays until closed, stands out,
   * and shows even when these offers were turned off.
   */
  urgent?: boolean;
  /**
   * Part of a swap: the other side must not miss it. Stays until sent or closed, shows even when these offers
   * were turned off, and has no "לא להציע שוב".
   */
  sticky?: boolean;
  /** More people to message from the same bar; it then stays until each was sent or it was closed. */
  more?: ShareTarget[];
  /** Replaces `message` once the main button was used and only `more` is left. */
  moreMessage?: string;
}

/** One more WhatsApp button on a share bar. */
export interface ShareTarget {
  label: string;
  text: string;
  phone?: string | null;
}

const SHARE_OFF_KEY = 'share-offers';
const SHARE_MS = 15_000;

export function shareOffersEnabled(): boolean {
  return localStorage.getItem(SHARE_OFF_KEY) !== 'off';
}

export function setShareOffersEnabled(on: boolean) {
  localStorage.setItem(SHARE_OFF_KEY, on ? 'on' : 'off');
}

interface Feedback {
  /** Resolves to true when the user confirms. */
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  /** Resolves to the entered text, or null when cancelled. */
  ask: (options: AskOptions) => Promise<string | null>;
  toast: (message: string, kind?: ToastKind) => void;
  /** A success toast with a "ביטול" button that runs `undo`, shown longer (10 seconds). */
  toastUndo: (message: string, undo: () => void) => void;
  /** Shows a dismissible WhatsApp offer that does not block the screen (unless the user turned these off). */
  shareOffer: (offer: ShareOffer) => void;
}

const FeedbackContext = createContext<Feedback | null>(null);

export function useFeedback(): Feedback {
  const value = useContext(FeedbackContext);
  if (!value) throw new Error('useFeedback must be used inside FeedbackProvider');
  return value;
}

type DialogState =
  | { type: 'confirm'; options: ConfirmOptions; resolve: (ok: boolean) => void }
  | { type: 'ask'; options: AskOptions; resolve: (text: string | null) => void };

interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
  undo?: () => void;
}

const TOAST_MS = 3500;
const UNDO_MS = 10_000;

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const [share, setShare] = useState<ShareOffer | null>(null);
  const shareTimer = useRef<number | undefined>(undefined);

  const confirm = useCallback(
    (options: ConfirmOptions) => new Promise<boolean>((resolve) => setDialog({ type: 'confirm', options, resolve })),
    [],
  );
  const ask = useCallback(
    (options: AskOptions) => new Promise<string | null>((resolve) => setDialog({ type: 'ask', options, resolve })),
    [],
  );
  const toast = useCallback((message: string, kind: ToastKind = 'success') => {
    const id = ++nextId.current;
    setToasts((list) => [...list, { id, message, kind }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), TOAST_MS);
  }, []);
  const toastUndo = useCallback((message: string, undo: () => void) => {
    const id = ++nextId.current;
    setToasts((list) => [...list, { id, message, kind: 'success', undo }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), UNDO_MS);
  }, []);

  const shareOffer = useCallback((offer: ShareOffer) => {
    const sticky = offer.urgent || offer.sticky;
    if (!sticky && !shareOffersEnabled()) return;
    setShare(offer);
    window.clearTimeout(shareTimer.current);
    if (!sticky && !offer.more?.length) shareTimer.current = window.setTimeout(() => setShare(null), SHARE_MS);
  }, []);

  const value = useMemo(
    () => ({ confirm, ask, toast, toastUndo, shareOffer }),
    [confirm, ask, toast, toastUndo, shareOffer],
  );

  function close(result: boolean, text: string) {
    if (!dialog) return;
    if (dialog.type === 'confirm') dialog.resolve(result);
    else dialog.resolve(result ? text : null);
    setDialog(null);
  }

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      {dialog && <Dialog key={dialog.options.title} state={dialog} onClose={close} />}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={t.undo ? `toast ${t.kind} with-undo` : `toast ${t.kind}`}>
            {t.message}
            {t.undo && (
              <button
                className="toast-undo"
                onClick={() => {
                  setToasts((list) => list.filter((x) => x.id !== t.id));
                  t.undo!();
                }}
              >
                ביטול
              </button>
            )}
          </div>
        ))}
        {share && (
          <div className={share.urgent ? 'share-bar urgent' : 'share-bar'} role={share.urgent ? 'alert' : undefined}>
            <span>{share.message}</span>
            <span className="share-bar-actions">
              {share.text ? (
                <a
                  className="button whatsapp small"
                  href={whatsappUrl(share.text, share.phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    setShare(share.more?.length ? { ...share, text: '', message: share.moreMessage ?? share.message } : null)
                  }
                >
                  <WhatsAppIcon />
                  {share.label}
                </a>
              ) : (
                <span className="share-bar-spacer" />
              )}
              {!share.urgent && !share.sticky && (
              <button
                className="link small"
                onClick={() => {
                  setShareOffersEnabled(false);
                  setShare(null);
                  toast('לא נציע יותר. אפשר להחזיר את זה במסך הפרופיל', 'info');
                }}
              >
                לא להציע שוב
              </button>
              )}
              <button className="icon small-icon" aria-label="סגירה" onClick={() => setShare(null)}>
                ✕
              </button>
            </span>
            {share.more && share.more.length > 0 && (
              <span className="share-bar-more">
                {share.more.map((t) => (
                  <a
                    key={t.label}
                    className="button whatsapp small"
                    href={whatsappUrl(t.text, t.phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      const more = share.more!.filter((m) => m !== t);
                      setShare(more.length || share.text ? { ...share, more } : null);
                    }}
                  >
                    <WhatsAppIcon />
                    {t.label}
                  </a>
                ))}
              </span>
            )}
          </div>
        )}
      </div>
    </FeedbackContext.Provider>
  );
}

function Dialog({ state, onClose }: { state: DialogState; onClose: (ok: boolean, text: string) => void }) {
  const { options } = state;
  const required = state.type === 'confirm' ? state.options.requireText : undefined;
  const hasInput = state.type === 'ask' || required !== undefined;
  const [text, setText] = useState(state.type === 'ask' ? (state.options.initial ?? '') : '');
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusTrap(formRef, false);
  const danger = state.type === 'confirm' && state.options.danger;
  const blocked = required !== undefined && text.trim() !== required;

  useEffect(() => {
    if (hasInput) inputRef.current?.focus();
    else confirmRef.current?.focus();
  }, [hasInput]);

  return (
    <div
      className="dialog-backdrop"
      onClick={() => onClose(false, text)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose(false, text);
        }
      }}
    >
      <form
        ref={formRef}
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!blocked) onClose(true, text);
        }}
      >
        <h2 id="dialog-title">{options.title}</h2>
        {options.message && <div className="dialog-message">{options.message}</div>}
        {hasInput && (
          <input
            ref={inputRef}
            value={text}
            placeholder={state.type === 'ask' ? state.options.placeholder : `הקלדת "${required}" לאישור`}
            aria-label={state.type === 'ask' ? options.title : `הקלדת "${required}" לאישור`}
            maxLength={state.type === 'ask' ? state.options.maxLength : undefined}
            onChange={(e) => setText(e.target.value)}
          />
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={() => onClose(false, text)}>
            {(state.type === 'confirm' && state.options.cancelLabel) || 'ביטול'}
          </button>
          <button ref={confirmRef} type="submit" className={danger ? 'danger solid' : 'primary'} disabled={blocked}>
            {options.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
