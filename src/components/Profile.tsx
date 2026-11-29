import { useEffect, useRef, useState } from 'react';
import { useFocusTrap } from '../lib/focusTrap';
import { useHebrewDates } from '../lib/hebrewSetting';
import { SYSTEM_ADMIN_LABEL } from '../lib/types';
import { useAction, useMe, useQuery } from '../lib/hooks';
import { isIos, isStandalone, useInstall } from '../lib/pwa';
import { supabase } from '../lib/supabase';
import { MyPhoneSection } from './MyPhone';
import { CalendarFeedSection } from './CalendarFeed';
import { GcalSyncSection } from './GcalSync';
import { PushSection } from './PushSection';
import { EyeIcon, ShareIosIcon } from './Icons';
import { setShareOffersEnabled, shareOffersEnabled, useFeedback } from './Feedback';
import { WhatsAppButton, inviteText } from './SwapRequests';
import { bugReportText, deviceLine, featureRequestText } from '../lib/feedback';
import { api } from '../lib/api';

/** Admin controls shown in the profile: the admin/user mode switch and acting as a user. */
export interface ProfileAdmin {
  /** Admin mode is on. */
  mode: boolean;
  /** False for a system admin, who is always in admin mode. */
  canSwitch: boolean;
  onToggleMode: () => void;
  /** Only in admin mode. */
  onActAs?: () => void;
}

/** The signed-in user's details and personal settings, opened from the name in the top bar. */
export function ProfileSheet({
  onClose,
  admin,
  onWelcome,
}: {
  onClose: () => void;
  admin?: ProfileAdmin;
  /** Opens the welcome checklist again. */
  onWelcome?: () => void;
}) {
  const me = useMe();
  const acting = me.actingFor;
  const reporter = me.profile.display_name ?? SYSTEM_ADMIN_LABEL;
  const { confirm, toast } = useFeedback();
  const { canInstall, install } = useInstall();
  const showInstall = !isStandalone() && (canInstall || isIos());
  const [offers, setOffers] = useState(shareOffersEnabled);
  const [hebrew, setHebrew] = useHebrewDates();
  const sheetRef = useRef<HTMLDivElement>(null);
  useFocusTrap(sheetRef);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function signOut() {
    if (await confirm({ title: 'להתנתק?', confirmLabel: 'התנתקות' })) supabase.auth.signOut();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={sheetRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-header">
          <div>
            <h2 id="profile-title">{me.profile.display_name ?? SYSTEM_ADMIN_LABEL}</h2>
            <p className="muted ltr-inline">{me.email}</p>
          </div>
          <button className="icon" aria-label="סגירה" onClick={onClose}>
            ✕
          </button>
        </header>
        {acting ? (
          <p className="warning-note small" role="status">
            זה הפרופיל של {acting}, כי כרגע פועלים בשם החשבון הזה. התראות לטלפון וחיבור ליומן שייכים לחשבון
            ולמכשיר שלך, ולכן לא מוצגים כאן. כדי לשנות אותם צריך קודם לצאת מ&quot;פעולה בשם&quot;.
          </p>
        ) : (
          <p className="muted small">
            {me.profile.display_name
              ? 'השם ברשימה נבחר פעם אחת. כדי לשנות אותו צריך לפנות למנהל.'
              : 'חשבון אחראי מערכת: מנהל בלי שם ברשימה, שלא משובץ למשמרות.'}
          </p>
        )}

        {onWelcome && !acting && me.profile.display_name && (
          <button className="link small" onClick={onWelcome}>
            ✓ מה כדאי להגדיר? (טלפון, התראות, יומן, התקנה)
          </button>
        )}

        {admin && (
          <section className="profile-section admin-section">
            <h3>ניהול</h3>
            {admin.canSwitch && (
              <>
                <p className="muted small">
                  {admin.mode
                    ? 'כרגע במצב מנהל: לשונית "ניהול", עריכת משמרות ופעולה בשם משתמשים.'
                    : 'כרגע במצב משתמש: האפליקציה מוצגת כמו לכל משתמש רגיל. ההרשאות שלך נשארות.'}
                </p>
                <button className={admin.mode ? undefined : 'primary'} onClick={admin.onToggleMode}>
                  {admin.mode ? 'מעבר למצב משתמש' : 'מעבר למצב מנהל'}
                </button>
              </>
            )}
            <AdminNotify />
            {admin.onActAs && (
              <>
                <p className="muted small">
                  לראות את האפליקציה כפי שהיא נראית בחשבון של מישהו אחר ולפעול בשם החשבון, למשל כשמבקשים עזרה. כל פעולה תירשם
                  עם השם שלך.
                </p>
                <button onClick={admin.onActAs}>
                  <EyeIcon size={17} /> פעולה בשם משתמש…
                </button>
              </>
            )}
          </section>
        )}

        {showInstall && (
          <section className="profile-section">
            <h3>התקנה כאפליקציה</h3>
            <p className="muted small">אייקון במסך הבית, פתיחה במסך מלא בלי שורת הדפדפן.</p>
            {canInstall ? (
              <button
                className="primary"
                onClick={async () => {
                  if (await install()) toast('האפליקציה הותקנה');
                }}
              >
                התקנה במסך הבית
              </button>
            ) : (
              <p className="small">
                בספארי: לחיצה על כפתור השיתוף <ShareIosIcon /> ואז <strong>"הוספה למסך הבית"</strong>.
              </p>
            )}
          </section>
        )}

        {/* While acting for someone, the calendar link would be theirs (and "new link" would break their
            subscription), and notifications belong to this device and account: both stay hidden. */}
        {!acting && me.profile.display_name && <GcalSyncSection />}
        {!acting && me.profile.display_name && <CalendarFeedSection />}
        {!me.readOnly && !me.actingUnregistered && <MyPhoneSection />}
        {!acting && <PushSection />}

        <section className="profile-section">
          <h3>הגדרות</h3>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={offers}
              onChange={(e) => {
                setOffers(e.target.checked);
                setShareOffersEnabled(e.target.checked);
              }}
            />
            <span>
              אחרי פעולה, להציע לשלוח עדכון בוואטסאפ
              <span className="muted small"> (למשל אחרי התנדבות או אישור)</span>
            </span>
          </label>
          <label className="toggle-row">
            <input type="checkbox" checked={hebrew} onChange={(e) => setHebrew(e.target.checked)} />
            <span>
              הצגת תאריך עברי
              <span className="muted small"> (ביומן, ברשימות ובחלון המשמרת. חגים מסומנים תמיד)</span>
            </span>
          </label>
        </section>

        <SupportSection reporter={reporter} isAdmin={Boolean(admin)} />

        <section className="profile-section">
          <h3>הזמנה לאפליקציה</h3>
          <p className="muted small">יש בשמירה מי שעוד לא הצטרפו? אפשר לשלוח להם קישור והסבר קצר.</p>
          <WhatsAppButton text={inviteText()} label="הזמנה בוואטסאפ" />
        </section>


        <section className="profile-section">
          <button className="danger" onClick={signOut}>
            התנתקות
          </button>
          <p className="small">
            <a href="./privacy.html">מדיניות פרטיות</a>
          </p>
        </section>
      </div>
    </div>
  );
}

/**
 * "Report a bug" / "request a feature": a WhatsApp chat with the admin marked as technical support, on the
 * phone from their profile. Hidden for users while nobody is set (or the contact has no phone); admins see
 * how to set it up.
 */
function SupportSection({ reporter, isAdmin }: { reporter: string; isAdmin: boolean }) {
  const contact = useQuery(api.supportContact, []);
  if (contact.loading && contact.data === undefined) return null;
  const phone = contact.data?.phone ?? null;
  const name = contact.data?.name ?? SYSTEM_ADMIN_LABEL;

  if (!phone) {
    if (!isAdmin) return null;
    return (
      <section className="profile-section">
        <h3>דיווח על באגים ובקשות</h3>
        <p className="muted small">
          {contact.data
            ? `ל${name}, התומך הטכני, אין מספר טלפון בפרופיל, ולכן הכפתורים מוסתרים. כדי להפעיל: להוסיף מספר בפרופיל של החשבון הזה.`
            : 'עוד לא הוגדר תומך טכני, ולכן המשתמשים לא רואים כפתורי דיווח. כדי להגדיר: ניהול ← משתמשים ← מנהל ← "הגדרה כתומך טכני".'}
        </p>
      </section>
    );
  }

  return (
    <section className="profile-section">
      <h3>משהו לא עובד? רעיון לשיפור?</h3>
      <p className="muted small">נפתחת שיחת וואטסאפ עם {name}, התומך הטכני, עם תבנית קצרה למילוי.</p>
      <div className="row wrap">
        <WhatsAppButton text={bugReportText(reporter, deviceLine())} phone={phone} label="דיווח על באג" />
        <WhatsAppButton text={featureRequestText(reporter)} phone={phone} label="בקשה לפיצ'ר" />
      </div>
    </section>
  );
}

/** Admins: which admin notices to get on the phone and in the bell. */
function AdminNotify() {
  const prefs = useQuery(api.myAdminNotify, []);
  const { busy, error, run } = useAction();
  const { toast } = useFeedback();
  if (!prefs.data) return null;
  return (
    <>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={prefs.data.new_users}
          disabled={busy}
          onChange={(e) => {
            const on = e.target.checked;
            run(
              () => api.setAdminNotify(on),
              () => toast(on ? 'מעכשיו תגיע התראה על כל משתמש חדש שמחכה לאישור' : 'ההתראה על משתמשים חדשים כובתה'),
            );
          }}
        />
        <span>
          התראה כשמשתמש חדש מחכה לאישור
          <span className="muted small"> (בטלפון, אם ההתראות מופעלות, ובפעמון)</span>
        </span>
      </label>
      {error && <p className="error small">{error}</p>}
    </>
  );
}
