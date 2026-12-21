import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Admin } from './components/Admin';
import { api } from './lib/api';
import { syncPush } from './lib/push';
import { Board } from './components/Board';
import { Calendar } from './components/Calendar';
import { WelcomeSheet, welcomeDone } from './components/Welcome';
import { FeedbackProvider, useFeedback } from './components/Feedback';
import { History } from './components/History';
import { AccessPending, Login, SetupMissing } from './components/Login';
import { MyShifts } from './components/MyShifts';
import { NamePicker } from './components/NamePicker';
import { OAuthConsent } from './components/OAuthConsent';
import { ProfileSheet } from './components/Profile';
import { CalendarIcon, HistoryIcon, SettingsIcon, SwapIcon, UserIcon } from './components/Icons';
import { InboxButton, InboxSheet, useInbox } from './components/Inbox';
import { GuardReminderSheet } from './components/GuardReminder';
import { reminderNight, takeReminderFromUrl } from './lib/guardReminder';
import { PeopleShiftsSheet } from './components/PersonShifts';
import { RosterShareButton } from './components/RosterShare';
import { ShiftSheet } from './components/ShiftSheet';
import { ViewAsPicker } from './components/ViewAs';
import {
  MeContext,
  RefreshContext,
  RosterContext,
  sameName,
  useLiveRefresh,
  useQuery,
  useRefresh,
  useSession,
  type Me,
} from './lib/hooks';
import { awaitingMyDecision, incomingForMe } from './lib/attention';
import { useOnline } from './lib/pwa';
import { useGcalSync, useServerGcalOnOpen } from './lib/useGcalSync';
import { loadIncomingRequests, loadPendingOffers, loadProfile, loadUpcomingShifts } from './lib/queries';
import { pendingAuthorization } from './lib/oauthConsent';
import { clearSharedShift, readSharedShift } from './lib/share';
import { isConfigured, supabase } from './lib/supabase';
import { SYSTEM_ADMIN_LABEL, type Profile, type ShiftKey } from './lib/types';
import { SkeletonPage } from './components/Skeleton';

type Tab = 'calendar' | 'board' | 'mine' | 'history' | 'admin';

const TABS: { id: Tab; label: string; icon: ReactNode; adminOnly?: boolean }[] = [
  { id: 'calendar', label: 'יומן', icon: <CalendarIcon /> },
  { id: 'board', label: 'חילופים', icon: <SwapIcon /> },
  { id: 'mine', label: 'שלי', icon: <UserIcon /> },
  { id: 'history', label: 'היסטוריה', icon: <HistoryIcon /> },
  { id: 'admin', label: 'ניהול', icon: <SettingsIcon />, adminOnly: true },
];

export function App() {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const refreshValue = useMemo(() => ({ version, refresh }), [version, refresh]);

  if (!isConfigured) return <SetupMissing />;

  return (
    <RefreshContext.Provider value={refreshValue}>
      <FeedbackProvider>
        <SignedInGate />
      </FeedbackProvider>
    </RefreshContext.Provider>
  );
}

function SignedInGate() {
  const { session, ready } = useSession();
  if (!ready) return <SkeletonPage />;
  if (!session) return <Login />;
  return <ProfileGate userId={session.user.id} email={session.user.email ?? ''} />;
}

function ProfileGate({ userId, email }: { userId: string; email: string }) {
  const profile = useQuery(() => loadProfile(userId), [userId]);
  // An assistant asking for access to the roster (MCP sign-in): decided before anything else.
  const [authorization, setAuthorization] = useState(pendingAuthorization);
  const approved = profile.data?.status === 'approved';
  // Keep this device's phone notifications tied to whoever is signed in now.
  useEffect(() => {
    if (approved) syncPush().catch(() => undefined);
  }, [approved, userId]);

  const missing = !profile.loading && !profile.error && profile.data === null;
  if ((profile.error && !profile.data) || missing) {
    return (
      <div className="center-page">
        <div className="card">
          <p className="error">{profile.error ?? 'לא נמצא פרופיל למשתמש הזה. כדאי להתחבר מחדש, ואם זה חוזר – לפנות למנהל.'}</p>
          <button onClick={() => supabase.auth.signOut()}>התנתקות</button>
        </div>
      </div>
    );
  }
  if (!profile.data) return <SkeletonPage />;
  if (profile.data.status !== 'approved') return <AccessPending status={profile.data.status} email={email} />;
  if (authorization) {
    return <OAuthConsent authorizationId={authorization} profile={profile.data} onDone={() => setAuthorization(null)} />;
  }
  // Admins may have no roster name: a system manager who runs the roster but is not one of the guards.
  if (!profile.data.display_name && !profile.data.is_admin) return <NamePicker email={email} />;
  return <Shell profile={profile.data} email={email} />;
}

const ADMIN_MODE_KEY = 'admin-mode';

/** The tab a link asked for (?tab=admin), taken off the address so a reload starts normally. */
function tabFromUrl(): Tab {
  const url = new URL(window.location.href);
  const asked = url.searchParams.get('tab');
  if (asked === null) return 'calendar';
  url.searchParams.delete('tab');
  window.history.replaceState(null, '', url.toString());
  return TABS.some((t) => t.id === asked) ? (asked as Tab) : 'calendar';
}

function Shell({ profile, email }: { profile: Profile; email: string }) {
  const { refresh } = useRefresh();
  const { confirm, toast, toastUndo } = useFeedback();
  // A notification can open a tab (e.g. ?tab=admin for a new user waiting for approval).
  const [tab, setTab] = useState<Tab>(tabFromUrl);
  // A shift shared by link (e.g. on WhatsApp) opens right away.
  const [open, setOpen] = useState<ShiftKey | null>(readSharedShift);
  const [profileOpen, setProfileOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  // An admin's daily reminder notice opens the WhatsApp messages for that night's guards.
  const [reminder, setReminder] = useState<string | null>(() => (profile.is_admin ? takeReminderFromUrl() : null));
  // The welcome checklist: once for each user with a roster name (also reopened from the profile).
  const [welcome, setWelcome] = useState(() => Boolean(profile.display_name) && !welcomeDone());
  // "Whose shifts?": the picker, then that person's upcoming shifts.
  // "Whose shifts?": open, and on whom (undefined: the people chosen last time).
  const [people, setPeople] = useState<{ initial?: string } | null>(null);
  const online = useOnline();
  useEffect(clearSharedShift, []);
  // Admins can switch to the regular user's view; the server still knows they are an admin.
  const [adminMode, setAdminMode] = useState(() => localStorage.getItem(ADMIN_MODE_KEY) !== 'off');
  useLiveRefresh(true, refresh);

  const system = !profile.display_name; // only admins get this far without a name
  const users = useQuery(() => (profile.is_admin ? api.adminListUsers() : Promise.resolve([])), [profile.is_admin]);
  // Any admin can act as another user: the server then runs every action as that user and records the admin
  // in the history. For a roster name nobody has claimed yet, actions run under the admin's account with that
  // name. (Before that migration such a name can only be viewed.)
  const acting = useQuery(() => (profile.is_admin ? api.myActAs() : Promise.resolve(null)), [profile.is_admin]);
  const actingName = useQuery(() => (profile.is_admin ? api.myActAsName() : Promise.resolve(null)), [profile.is_admin]);
  const [viewOnly, setViewOnly] = useState<string | null>(null);
  const [pickingViewAs, setPickingViewAs] = useState(false);
  const actingUser = acting.data ? (users.data ?? []).find((u) => u.id === acting.data) : undefined;
  const unregistered = !actingUser && !acting.data ? (actingName.data ?? null) : null;
  const viewing = actingUser?.display_name ?? unregistered ?? (acting.data ? null : viewOnly);
  const readOnly = !actingUser && !unregistered && viewOnly ? viewOnly : null;
  const ownId = actingUser?.id ?? (unregistered ? profile.id : readOnly ? '' : profile.id);
  const isAdmin = !viewing && profile.is_admin && (adminMode || system);
  const shown: Profile = viewing
    ? {
        id: actingUser?.id ?? '', // a name nobody has claimed yet: no offers or requests of their own
        display_name: viewing,
        is_admin: false,
        status: 'approved',
        created_at: actingUser?.created_at ?? profile.created_at,
      }
    : profile;
  const me: Me = useMemo(
    () => ({
      profile: { ...shown, is_admin: isAdmin },
      email: viewing ? (actingUser?.email ?? '') : email,
      isMine: (assignee) => sameName(assignee, shown.display_name),
      // A shift opens on top of "whose shifts", so closing it comes back there.
      openShift: (night, slot) => setOpen({ night, slot }),
      openPerson: (name) => {
        setOpen(null);
        setPeople({ initial: name });
      },
      readOnly,
      actingFor: viewing,
      actingUnregistered: Boolean(unregistered),
      ownId,
      ownsRecord: (accountId, name) => accountId === ownId && sameName(name, shown.display_name),
    }),
    // `shown` is rebuilt every render; these are what it is made of.
    [profile, email, isAdmin, viewing, actingUser, readOnly, unregistered, ownId],
  );

  async function viewAs(name: string | null) {
    const previous = viewing;
    const user = name ? (users.data ?? []).find((u) => u.status === 'approved' && sameName(u.display_name, name)) : undefined;
    try {
      let viewOnlyName: string | null = null;
      if (name && !user) {
        // A name with no account: act for it if the server can, otherwise only view it.
        try {
          await api.adminActAsName(name);
        } catch (e) {
          if (!/admin_act_as_name|function|schema cache/i.test((e as Error).message)) throw e;
          if (acting.data || actingName.data) await api.adminActAs(null);
          viewOnlyName = name;
        }
      } else if (user || acting.data || actingName.data) {
        await api.adminActAs(user?.id ?? null);
      }
      setViewOnly(viewOnlyName);
      setTab('calendar');
      // Undo goes back to whoever was shown before (another name, or the admin's own view).
      const back = () => viewAs(previous);
      if (name)
        toastUndo(
          viewOnlyName
            ? `${name} עוד לא באפליקציה: תצוגה בלבד`
            : user
              ? `מעכשיו הפעולות נעשות בשם ${name}`
              : `מעכשיו הפעולות נעשות בשם ${name} (עוד לא באפליקציה)`,
          back,
        );
      else if (previous) toastUndo('יצאת מ"פעולה בשם"', back);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      refresh();
    }
  }

  // Acting as someone is kept on the server (for up to 12 hours), so it survives closing the app. When the app
  // opens already acting for someone, ask once whether to go on, so nothing is done for them by mistake.
  const askedResume = useRef(false);
  const resumedName = acting.data ? actingUser?.display_name : (actingName.data ?? undefined);
  useEffect(() => {
    if (askedResume.current || acting.loading || actingName.loading || users.loading) return;
    askedResume.current = true;
    if (!resumedName) return;
    confirm({
      title: `עדיין פועלים בשם ${resumedName}`,
      message: `"פעולה בשם" נשארה פעילה מהפעם הקודמת. כל פעולה תירשם כאילו ${resumedName} עשו אותה, עם השם שלך לצדה.`,
      confirmLabel: `המשך בשם ${resumedName}`,
      cancelLabel: 'יציאה מ"פעולה בשם"',
    }).then((goOn) => {
      if (!goOn) viewAs(null);
    });
    // Only the first load decides; later changes come from the admin's own choices.
  }, [acting.loading, actingName.loading, users.loading, resumedName]);

  function toggleAdminMode() {
    const next = !adminMode;
    setAdminMode(next);
    localStorage.setItem(ADMIN_MODE_KEY, next ? 'on' : 'off');
    toast(next ? 'עברת למצב מנהל' : 'עברת למצב משתמש: כך האפליקציה נראית למשתמש רגיל', 'info');
  }

  const upcoming = useQuery(loadUpcomingShifts, []);
  const pendingOffers = useQuery(loadPendingOffers, []);
  const incoming = useQuery(() => loadIncomingRequests(shown.display_name ?? ''), [shown.display_name]);
  const phones = useQuery(api.memberPhones, []);
  const roster = useMemo(
    () => ({ upcoming, pendingOffers, incoming, phones }),
    [upcoming, pendingOffers, incoming, phones],
  );
  // My shifts in Google Calendar, kept up to date while the app is open (not while acting for someone).
  useGcalSync(upcoming.data, me.isMine, !viewing && Boolean(profile.display_name));
  useServerGcalOnOpen(!viewing && Boolean(profile.display_name), api.myGcalStatus, () => api.gcal({ action: 'sync' }));

  const decisionCount = useMemo(() => {
    const shifts = upcoming.data ?? [];
    return (
      awaitingMyDecision(shifts, pendingOffers.data ?? [], me.isMine).length +
      incomingForMe(shifts, incoming.data ?? [], me.isMine).length
    );
  }, [upcoming.data, pendingOffers.data, incoming.data, me]);

  const tabs = TABS.filter((t) => (!t.adminOnly || isAdmin) && !(system && !viewing && t.id === 'mine'));
  const pendingCount = isAdmin ? (users.data ?? []).filter((u) => u.status === 'pending').length : 0;
  const inbox = useInbox();
  const activeTab = tabs.some((t) => t.id === tab) ? tab : 'calendar';

  return (
    <MeContext.Provider value={me}>
    <RosterContext.Provider value={roster}>
      <header className={isAdmin ? 'top-bar admin-mode' : 'top-bar'}>
        <span className="app-title">משמרות וחילופים</span>
        <span className="user">
          <RosterShareButton />
          {inbox.data && !unregistered && <InboxButton items={inbox.data} onOpen={() => setInboxOpen(true)} />}
          <button className="user-button" onClick={() => setProfileOpen(true)} aria-label="פרופיל והגדרות">
            <UserIcon size={18} /> {profile.display_name ?? SYSTEM_ADMIN_LABEL}
            {isAdmin && <span className="mode-pill">מנהל</span>}
          </button>
        </span>
      </header>

      {viewing && (
        <div className="view-as-bar" role="status">
          <span>
            {readOnly ? (
              <>
                תצוגה בלבד: <strong>{viewing}</strong> עוד לא באפליקציה
              </>
            ) : (
              <>
                פעולה בשם <strong>{viewing}</strong>
                {unregistered && ' (עוד לא באפליקציה)'}: כל פעולה תירשם בהיסטוריה כ&quot;
                {profile.display_name ?? SYSTEM_ADMIN_LABEL} בשם {viewing}&quot;. נגמר מעצמו אחרי 12 שעות.
              </>
            )}
          </span>
          <span className="view-as-buttons">
            <button className="small" onClick={() => setPickingViewAs(true)}>
              החלפה
            </button>
            <button className="small" onClick={() => viewAs(null)}>
              יציאה
            </button>
          </span>
        </div>
      )}

      {!online && (
        <div className="offline-bar" role="status">
          אין חיבור לאינטרנט. המידע עשוי להיות לא מעודכן, ואי אפשר לבצע פעולות עד שהחיבור יחזור.
        </div>
      )}

      <main>
        {activeTab === 'calendar' && <Calendar />}
        {activeTab === 'board' && <Board />}
        {activeTab === 'mine' && <MyShifts />}
        {activeTab === 'history' && <History />}
        {activeTab === 'admin' && <Admin />}
      </main>

      <nav className="tab-bar">
        {tabs.map((t) => (
          <button
            key={t.id}
            className={t.id === activeTab ? 'active' : undefined}
            aria-current={t.id === activeTab ? 'page' : undefined}
            onClick={() => setTab(t.id)}
          >
            <span aria-hidden="true">{t.icon}</span>
            {t.label}
            {t.id === 'admin' && pendingCount > 0 && (
              <b className="tab-badge" aria-label={`${pendingCount} ממתינים לאישור`}>
                {pendingCount}
              </b>
            )}
            {t.id === 'mine' && decisionCount > 0 && (
              <b className="tab-badge" aria-label={`${decisionCount} ממתינים להחלטה שלך`}>
                {decisionCount}
              </b>
            )}
          </button>
        ))}
      </nav>

      {pickingViewAs && (
        <ViewAsPicker
          current={viewing}
          onPick={(name) => {
            setPickingViewAs(false);
            viewAs(name);
          }}
          onClose={() => setPickingViewAs(false)}
        />
      )}
      {profileOpen && (
        <ProfileSheet
          onClose={() => setProfileOpen(false)}
          onWelcome={() => {
            setProfileOpen(false);
            setWelcome(true);
          }}
          admin={
            profile.is_admin && !viewing
              ? {
                  mode: isAdmin,
                  canSwitch: !system,
                  onToggleMode: toggleAdminMode,
                  onGuardReminder: () => {
                    setProfileOpen(false);
                    setReminder(reminderNight());
                  },
                  onActAs: isAdmin
                    ? () => {
                        setProfileOpen(false);
                        setPickingViewAs(true);
                      }
                    : undefined,
                }
              : undefined
          }
        />
      )}
      {people && (
        <PeopleShiftsSheet
          key={people.initial ?? ''}
          initial={people.initial}
          covered={Boolean(open)}
          onClose={() => setPeople(null)}
        />
      )}
      {welcome && !viewing && <WelcomeSheet onClose={() => setWelcome(false)} />}
      {inboxOpen && (
        <InboxSheet
          items={inbox.data ?? undefined}
          onClose={() => setInboxOpen(false)}
          onOpenAdmin={() => {
            setInboxOpen(false);
            setTab('admin');
          }}
          onOpenReminder={
            profile.is_admin
              ? (night) => {
                  setInboxOpen(false);
                  setReminder(night);
                }
              : undefined
          }
        />
      )}
      {reminder && profile.is_admin && <GuardReminderSheet night={reminder} onClose={() => setReminder(null)} />}
      {open && <ShiftSheet key={`${open.night}/${open.slot}`} target={open} onClose={() => setOpen(null)} />}
    </RosterContext.Provider>
    </MeContext.Provider>
  );
}
