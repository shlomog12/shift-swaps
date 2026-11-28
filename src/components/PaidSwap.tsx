import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useFocusTrap } from '../lib/focusTrap';
import { usePhoneOf } from '../lib/hooks';
import { DEFAULT_SWAP_PRICE, MAX_SWAP_PRICE, MIN_SWAP_PRICE, PRICE_PRESETS } from '../lib/types';
import { useFeedback } from './Feedback';
import { formatPhone } from './MyPhone';

/**
 * "Offer a payment" checkbox with the amount (default ₪250, ₪10 to ₪500) and quick picks. Calls back with
 * null when off, and with NaN while the amount is empty or out of range (see priceInvalid), so the form can
 * block sending instead of silently sending another amount.
 */
export function PriceField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (price: number | null) => void;
}) {
  const [amount, setAmount] = useState(String(value ?? DEFAULT_SWAP_PRICE));
  const on = value !== null;
  const invalid = priceInvalid(value);

  function set(text: string) {
    setAmount(text);
    onChange(parsePrice(text));
  }

  return (
    <div className="price-field">
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => onChange(e.target.checked ? parsePrice(amount) : null)}
        />
        <span>{label}</span>
      </label>
      {on && (
        <>
          <div className="price-presets" role="group" aria-label="סכומים מהירים">
            {PRICE_PRESETS.map((n) => (
              <button
                key={n}
                type="button"
                className={value === n ? 'chip selected' : 'chip'}
                aria-pressed={value === n}
                onClick={() => set(String(n))}
              >
                ₪{n}
              </button>
            ))}
          </div>
          <label className="price-input">
            <span>₪</span>
            <input
              type="number"
              inputMode="numeric"
              min={MIN_SWAP_PRICE}
              max={MAX_SWAP_PRICE}
              step={10}
              value={amount}
              aria-label="סכום בשקלים"
              aria-invalid={invalid}
              onChange={(e) => set(e.target.value)}
            />
            <span className="muted small">
              ₪{MIN_SWAP_PRICE} עד ₪{MAX_SWAP_PRICE}
            </span>
          </label>
          {invalid && (
            <p className="error small" role="alert">
              {amount.trim() === '' ? 'צריך לכתוב סכום, או לבטל את הסימון.' : `הסכום צריך להיות בין ₪${MIN_SWAP_PRICE} ל־₪${MAX_SWAP_PRICE}, בשקלים שלמים.`}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function parsePrice(text: string): number {
  const n = Number(text);
  return text.trim() !== '' && Number.isInteger(n) && n >= MIN_SWAP_PRICE && n <= MAX_SWAP_PRICE ? n : NaN;
}

/** True when a payment is on but its amount cannot be sent. */
export function priceInvalid(price: number | null): boolean {
  return price !== null && Number.isNaN(price);
}

/** The publish-a-swap-request dialog: an optional note and, when paid swaps are available, an amount. */
export function SwapRequestDialog({
  title,
  message,
  withPrice,
  onSubmit,
  onClose,
}: {
  title: string;
  message: ReactNode;
  withPrice: boolean;
  onSubmit: (note: string, price: number | null) => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  const [price, setPrice] = useState<number | null>(null);
  const ref = useRef<HTMLFormElement>(null);
  useFocusTrap(ref);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div
      className="dialog-backdrop"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <form
        ref={ref}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="swap-request-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!priceInvalid(price)) onSubmit(note, price);
        }}
      >
        <h2 id="swap-request-title">{title}</h2>
        <div className="dialog-message">{message}</div>
        <input
          value={note}
          maxLength={300}
          placeholder="הערה (לא חובה), למשל: אפשר להחליף ביום חמישי"
          aria-label="הערה"
          onChange={(e) => setNote(e.target.value)}
        />
        {withPrice && <PriceField label="להציע תשלום למי שיחליף" value={price} onChange={setPrice} />}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            ביטול
          </button>
          <button type="submit" className="primary" disabled={priceInvalid(price)}>
            {price && !priceInvalid(price) ? `פרסום הבקשה (₪${price})` : 'פרסום הבקשה'}
          </button>
        </div>
      </form>
    </div>
  );
}

/** A ₪ tag for a swap request or offer with an amount. */
export function PriceTag({ price }: { price: number | null | undefined }) {
  if (!price) return null;
  return <span className="tag price-tag">₪{price}</span>;
}

/**
 * Right after approving a paid swap: who to pay and how much, with the payee's phone ready to paste in
 * PayBox. The app does not track the payment: the two people settle it between themselves.
 */
export function usePayPrompt() {
  const { confirm, toast } = useFeedback();
  const phoneOf = usePhoneOf();

  return useCallback(
    async (payee: string, amount: number) => {
      const phone = phoneOf(payee);
      const shown = phone ? formatPhone(phone) : null;
      const ok = await confirm({
        title: `סוכם: ₪${amount} ל${payee}`,
        message: shown ? (
          <p>
            התשלום ביניכם, למשל בפייבוקס. הטלפון של {payee}: <span className="ltr-inline">{shown}</span>
          </p>
        ) : (
          <p>התשלום ביניכם, למשל בפייבוקס. ל{payee} אין עדיין מספר טלפון באפליקציה, אפשר לבקש בוואטסאפ.</p>
        ),
        confirmLabel: shown ? 'העתקת הטלפון לפייבוקס' : 'הבנתי',
        cancelLabel: 'סגירה',
      });
      if (!ok || !shown) return;
      try {
        await navigator.clipboard.writeText(shown.replace(/-/g, ''));
        toast('המספר הועתק. בפייבוקס: העברת כסף ומדביקים');
      } catch {
        toast(shown, 'info');
      }
    },
    [confirm, toast, phoneOf],
  );
}
