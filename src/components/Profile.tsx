import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useFocusTrap } from '../lib/focusTrap';
import { useHebrewDates } from '../lib/hebrewSetting';
import { SYSTEM_ADMIN_LABEL } from '../lib/types';
import { useAction, useMe, useQuery } from '../lib/hooks';
import { isIos, isStandalone, useInstall } from '../lib/pwa';
import { supabase } from '../lib/supabase';
import { MyPhoneSection, formatPhone } from './MyPhone';
import { pushState, type PushState } from '../lib/push';
import { syncEnabled } from '../lib/gcalSync';
import { useSyncStatus } from '../lib/useGcalSync';
import { CalendarFeedSection } from './CalendarFeed';
import { GcalSyncSection } from './GcalSync';
import { AssistantsSection } from './Assistants';
import { PushSection } from './PushSection';
import { ChevronLeftIcon, EyeIcon, ShareIosIcon } from './Icons';
import { setShareOffersEnabled, shareOffersEnabled, useFeedback } from './Feedback';
import { WhatsAppButton, inviteText } from './SwapRequests';
import { bugReportText, deviceLine, featureRequestText } from '../lib/feedback';
import { api } from '../lib/api';
import { GuardReminderSettings } from './GuardReminder';

/** Admin controls shown in the profile: the admin/user mode switch and acting as a user. */
export interface ProfileAdmin {
  /** Admin mode is on. */
  mode: boolean;
  /** False for a system admin, who is always in admin mode. */
  canSwitch: boolean;
  onToggleMode: () => void;
  /** Only in admin mode. */
  onActAs?: () => void;
  /** Opens the WhatsApp reminder screen for the night's guards. */
  onGuardReminder?: () => void;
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
  // One part open at a time; tapping the open one closes it.
  const [openItem, setOpenItem] = useState<string | null>(null);
  const item = (id: string) => ({ open: openItem === id, onToggle: () => setOpenItem(openItem === id ? null : id) });

  // The one-line status of each part, so what is set up shows without opening anything.
  const phone = useQuery(api.myPhone, []);
  const support = useQuery(api.supportContact, []);
  const gcal = useQuery(api.myGcalStatus, []);
  const browserSync = useSyncStatus();
  const [push, setPush] = useState<PushState | null>(null);
  useEffect(() => {
    pushState().then(setPush, () => setPush('unsupported'));
  }, [openItem]);
  const calendarSummary: { text: string; tone?: Tone } = gcal.data
    ? !gcal.data.connected
      ? { text: 'לא מחובר', tone: 'muted' }
      : gcal.data.last_error === 'revoked'
        ? { text: 'צריך להתחבר מחדש', tone: 'warn' }
        : gcal.data.last_error
          ? { text: 'הסנכרון נכשל', tone: 'error' }
          : { text: 'מחובר ✓', tone: 'ok' }
    : !syncEnabled()
      ? { text: 'לא מחובר', tone: 'muted' }
      : browserSync.state === 'needs-login'
        ? { text: 'צריך להתחבר מחדש', tone: 'warn' }
        : browserSync.state === 'error'
          ? { text: 'הסנכרון נכשל', tone: 'error' }
          : { text: 'מחובר ✓', tone: 'ok' };
  const pushSummary: { text: string; tone?: Tone } =
    push === 'on'
      ? { text: 'פועלות ✓', tone: 'ok' }
      : push === 'blocked'
        ? { text: 'חסומות בדפדפן', tone: 'warn' }
        : push === 'needs-install'
          ? { text: 'דורש התקנה', tone: 'muted' }
          : push === 'unsupported'
            ? { text: 'לא נתמך כאן', tone: 'muted' }
            : { text: 'כבויות', tone: 'muted' };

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

        {/* Each part is one line with its status; tapping it opens the details. One open at a time. */}
        <div className="profile-items">
          {!acting && me.profile.display_name && (
            <ProfileItem id="calendar" title="יומן גוגל" summary={calendarSummary.text} tone={calendarSummary.tone} {...item('calendar')}>
              <GcalSyncSection />
              <details className="advanced">
                <summary>
                  <strong>מתקדם:</strong> מנוי ליומן באייפון או באפליקציות אחרות
                </summary>
                <CalendarFeedSection />
              </details>
            </ProfileItem>
          )}
          {!acting && (
            <ProfileItem id="push" title="התראות לטלפון" summary={pushSummary.text} tone={pushSummary.tone} {...item('push')}>
              <PushSection />
            </ProfileItem>
          )}
          {!me.readOnly && !me.actingUnregistered && (
            <ProfileItem
              id="phone"
              title={acting ? `מספר הטלפון של ${acting}` : 'מספר הטלפון שלי'}
              summary={phone.data ? <span className="ltr-inline">{formatPhone(phone.data)}</span> : 'לא הוגדר'}
              tone={phone.data ? undefined : 'muted'}
              {...item('phone')}
            >
              <MyPhoneSection />
            </ProfileItem>
          )}
          {!acting && me.profile.display_name && (
            <ProfileItem id="assistants" title="עוזר AI" summary="Claude" tone="muted" {...item('assistants')}>
              <AssistantsSection />
            </ProfileItem>
          )}
          <ProfileItem
            id="settings"
            title="הגדרות"
            summary={[hebrew && 'תאריך עברי', offers && 'הצעות וואטסאפ'].filter(Boolean).join(' · ') || 'רגיל'}
            {...item('settings')}
          >
            <section className="profile-section">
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
          </ProfileItem>
          {showInstall && (
            <ProfileItem id="install" title="התקנה כאפליקציה" summary="לא מותקנת" tone="muted" {...item('install')}>
              <section className="profile-section">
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
            </ProfileItem>
          )}
          {admin && (
            <ProfileItem id="admin" title="הגדרות מנהל" summary={admin.mode ? 'מצב מנהל' : 'מצב משתמש'} {...item('admin')}>
              <section className="profile-section admin-section">
                {admin.canSwitch && (
                  <div className="admin-group">
                    <h4>תצוגה</h4>
                    <div className="segmented" role="group" aria-label="תצוגה">
                      <button className={admin.mode ? 'selected' : undefined} aria-pressed={admin.mode}
                        onClick={() => !admin.mode && admin.onToggleMode()}>
                        מנהל
                      </button>
                      <button className={admin.mode ? undefined : 'selected'} aria-pressed={!admin.mode}
                        onClick={() => admin.mode && admin.onToggleMode()}>
                        משתמש רגיל
                      </button>
                    </div>
                    <p className="muted small">
                      {admin.mode
                        ? 'לשונית "ניהול", עריכת משמרות ופעולה בשם משתמשים.'
                        : 'האפליקציה מוצגת כמו לכל משתמש. ההרשאות שלך נשארות.'}
                    </p>
                  </div>
                )}
                <div className="admin-group">
                  <h4>התראות אליי</h4>
                  <p className="muted small">בטלפון (אם ההתראות מופעלות) ובפעמון שבאפליקציה.</p>
                  <AdminNotify />
                  <GuardReminderSettings onOpen={admin.onGuardReminder} />
                </div>
                {admin.onActAs && (
                  <div className="admin-group">
                    <h4>עזרה למשתמש</h4>
                    <p className="muted small">
                      לראות את האפליקציה כמו בחשבון של מישהו אחר ולפעול בשמו. כל פעולה נרשמת עם השם שלך.
                    </p>
                    <button onClick={admin.onActAs}>
                      <EyeIcon size={17} /> פעולה בשם משתמש…
                    </button>
                  </div>
                )}
              </section>
            </ProfileItem>
          )}
          {(support.data?.phone || admin) && (
            <ProfileItem id="support" title="באג או רעיון לשיפור" {...item('support')}>
              <SupportSection reporter={reporter} isAdmin={Boolean(admin)} />
            </ProfileItem>
          )}
          <ProfileItem id="invite" title="הזמנה לאפליקציה" {...item('invite')}>
            <section className="profile-section">
          <p className="muted small">יש בשמירה מי שעוד לא הצטרפו? אפשר לשלוח להם קישור והסבר קצר.</p>
          <WhatsAppButton text={inviteText()} label="הזמנה בוואטסאפ" />
            </section>
          </ProfileItem>
        </div>

        <div className="profile-footer">
          <button className="link danger small" onClick={signOut}>
            התנתקות
          </button>
          <span className="muted small">·</span>
          <a className="small" href="./privacy.html">
            מדיניות פרטיות
          </a>
        </div>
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
            : 'עוד לא הוגדר תומך טכני, ולכן המשתמשים לא רואים כפתורי דיווח. כדי להגדיר: לשונית "ניהול" ← משתמשים ← מנהל ← "הגדרה כתומך טכני".'}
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
        <span>משתמש חדש מחכה לאישור</span>
      </label>
      {error && <p className="error small">{error}</p>}
    </>
  );
}

type Tone = 'ok' | 'warn' | 'error' | 'muted';

/** One part of the profile: a line with its title and status; tapping it opens the details below. */
function ProfileItem({
  id,
  title,
  summary,
  tone,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: ReactNode;
  summary?: ReactNode;
  tone?: Tone;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className={open ? 'profile-item open' : 'profile-item'}>
      <button className="profile-item-head" aria-expanded={open} aria-controls={`profile-${id}`} onClick={onToggle}>
        <span className="profile-item-title">{title}</span>
        {summary && <span className={`profile-item-summary${tone ? ` ${tone}` : ''}`}>{summary}</span>}
        <ChevronLeftIcon size={18} />
      </button>
      {open && (
        <div id={`profile-${id}`} className="profile-item-body">
          {children}
        </div>
      )}
    </section>
  );
}
