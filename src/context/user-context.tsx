import { SESSION_NAME } from '@/lib/utils';
import { companyStripeStore, readCompanyStripe } from '@/lib/company-stripe';
import { PERSON_FORGOTTEN_EVENT, forgetPersonInThisTab } from '@/lib/sign-out-storage';
import {
  dropSessionHere,
  endSessionForThisTab,
  sessionEndNoticeIsUp,
  signOutHere,
  somethingIsLiveHere,
  tabIsCutOff,
  tabMustReloadFor,
  whenNothingIsLiveHere,
} from '@/lib/session-end';
import { getUserDetails } from '@/services/api';
import { fetchSelfProfile, SELF_PROFILE_QUERY_KEY } from '@/services/profile-self';
import { useQuery } from '@tanstack/react-query';
import { createContext, useEffect, useRef, useState, type ReactNode } from 'react';

interface UserContextType {
  user: any;
  isConnectedToInternet: boolean;
  loader: boolean;
  handleSetUser: (user: any) => void;
  handleRemoveUser: () => void;
  refetch: () => void;
  isDialerEnable: boolean;
  setIsDialerEnable: (value: boolean) => void;
}
export const UserContext = createContext<UserContextType>({
  user: undefined,
  loader: false,
  isConnectedToInternet: navigator.onLine,
  handleSetUser: () => {},
  handleRemoveUser: () => {},
  refetch: () => {},
  isDialerEnable: false,
  setIsDialerEnable: () => {},
});

// Comfortably inside the relay credential's lifetime (TURN_VALIDITY on the API,
// 24 hours today), so a missed refresh or two still leaves working credentials.
const TURN_CREDENTIAL_REFRESH_MS = 6 * 60 * 60 * 1000;

export const UserProvider = ({ children }: { children: ReactNode }) => {
  const [user, setCurrentUser] = useState<any>(() => {
    const token = localStorage.getItem(SESSION_NAME);
    return token ? { token } : undefined;
  });
  const [hasHydratedStoredUser, setHasHydratedStoredUser] = useState(
    () => !localStorage.getItem(SESSION_NAME),
  );

  const [isConnectedToInternet, setIsConnectedToInternet] = useState<boolean>(navigator.onLine);
  const [isDialerEnable, setIsDialerEnable] = useState<boolean>(false);
  const lastSyncedDataRef = useRef<{ userDetails: unknown; selfProfile: unknown }>({
    userDetails: null,
    selfProfile: null,
  });

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['getUsersDetails'],
    queryFn: getUserDetails,
    select: (data) => data?.data?.data?.result,
    enabled: Boolean(user?.token) || Boolean(localStorage.getItem(SESSION_NAME)),
    retry: 3,
    // This response carries the softphone's relay (TURN) credentials, and those
    // expire. They used to be fetched once at login and never again, so a tab
    // left open past their lifetime lost its relay and calls went silent - then
    // died about fifteen seconds in when the carrier gave up. Refreshing well
    // inside that window keeps them valid. It does not disturb an established
    // call: the SIP connection is only rebuilt when the server, domain or
    // extension changes, and the relay password is read fresh for each new call.
    refetchInterval: TURN_CREDENTIAL_REFRESH_MS,
    refetchIntervalInBackground: true,
  });

  /* The company's own Stripe mode and publishable key (server patch
     apply-stripe-modes.sh), for the card forms. A
     record without them leaves the organisation's key in use. */
  useEffect(() => {
    if (data) companyStripeStore.set(readCompanyStripe(data));
  }, [data]);

  /* However the session ends - sign out, a 401, the idle timeout, another tab -
     the company's Stripe choice is dropped with the rest of what is held for
     the person (lib/sign-out-storage.ts: PERSON_FORGOTTEN_EVENT), so the next
     person on this browser never starts from it. */
  useEffect(() => {
    const forget = () => companyStripeStore.reset();
    window.addEventListener(PERSON_FORGOTTEN_EVENT, forget);
    return () => window.removeEventListener(PERSON_FORGOTTEN_EVENT, forget);
  }, []);

  /* `getUserDetails` remains the broad session/bootstrap response, but it can
     lag behind a profile edit. Overlay the central self-profile so every UI
     consumer (including Jitsi) observes the authoritative name and version. */
  const { data: selfProfile } = useQuery({
    queryKey: SELF_PROFILE_QUERY_KEY,
    queryFn: fetchSelfProfile,
    enabled: Boolean(user?.token) || Boolean(localStorage.getItem(SESSION_NAME)),
    retry: false,
    staleTime: 30_000,
    refetchInterval: 30_000,
  });

  const hasStoredSession = Boolean(localStorage.getItem(SESSION_NAME));
  const isSynchronizingUser = hasStoredSession && !isError && !hasHydratedStoredUser;
  const loader = isLoading || isSynchronizingUser;

  function handleInternetConnectivity() {
    setIsConnectedToInternet(navigator.onLine);
  }

  function handleSetUser(payload: any) {
    if (!localStorage.getItem(SESSION_NAME) && payload?.token) {
      localStorage.setItem(SESSION_NAME, payload?.token);
    }
    setCurrentUser((prev: any) => ({ ...prev, ...payload }));
  }

  /* The end of this browser's session.
     `forgetPerson` also removes everything else the portal stored for whoever
     was signed in - their filters, hidden notifications, starred people and
     the rest - and keeps only what belongs to the device
     (lib/sign-out-storage.ts says which, and why). */
  function endLocalSession(leave: () => void) {
    try {
      leave();
      setCurrentUser(undefined);
      companyStripeStore.reset();
      window.location.reload();
    } catch (error) {
      console.error('Error during user cleanup:', (error as Error)?.message);
      // Force user logout even if there's an error
      setCurrentUser(undefined);
    }
  }

  /* Sign out: the person asked to leave. The token, then everything stored
     for them (lib/session-end.ts: one rule for every way a session leaves). */
  function handleRemoveUser() {
    endLocalSession(signOutHere);
  }

  /* The session stopped working without anybody asking. Treated as a sign-out
     unless a sign-up payment or a plan renewal is in progress, which keeps its
     place in storage as it always has. */
  function dropUnusableSession() {
    endLocalSession(dropSessionHere);
  }

  /* Another tab signed out, or signed in as somebody else. This tab was using
     the token that is no longer the one in storage, so it reloads rather than
     go on showing one person's screens with another's session - or with none
     (lib/session-end.ts: tabMustReloadFor). */
  const tokenInUseRef = useRef<string>('');
  tokenInUseRef.current = typeof user?.token === 'string' ? user.token : '';
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea && event.storageArea !== window.localStorage) return;
      if (!tabMustReloadFor({ key: event.key, oldValue: event.oldValue, newValue: event.newValue }, tokenInUseRef.current)) return;
      /* FIRST, what this tab still holds of the person. The tab that signed
         out emptied the storage the tabs share; it could not reach this tab's
         own - what is in memory here, and this tab's session storage, which
         survives the reload below. An unsent draft typed in this tab was
         still there for whoever signed in on it next. Local storage is not
         touched: it may already hold the next person's things. */
      forgetPersonInThisTab();
      /* THEN THE SESSION IS ENDED FOR THIS TAB, WHATEVER BECOMES OF THE
         RELOAD. A reload can be refused: a tab with a live call, joined to a
         campaign or saving a recording asks "leave this page?", and Stay
         kept the tab - showing the first person's screens, and after a
         different token was stored elsewhere, sending the second person's.
         So the reload is not what takes the screens away. The window is
         marked, this tab is cut off from the API and the session-ended event
         is raised: the guard takes the signed-in screens off the page and the
         softphone takes nothing new. Storage is not touched - never
         `endSessionHere` here, it would remove the new person's token. */
      endSessionForThisTab();

      /* NOT UNDER A CALL OR A MEETING. A reload ends both, and the person on
         the call did not cause this. The call is kept, on the notice's own
         strip, and the reload waits until what is in progress has ended.
         Where the Session Terminated notice is up by then, it stays, and its
         Okay does the leaving. */
      if (somethingIsLiveHere()) {
        whenNothingIsLiveHere(() => {
          if (!sessionEndNoticeIsUp()) window.location.reload();
        });
        return;
      }
      window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    window.addEventListener('online', handleInternetConnectivity);
    window.addEventListener('offline', handleInternetConnectivity);

    return () => {
      window.removeEventListener('online', handleInternetConnectivity);
      window.removeEventListener('offline', handleInternetConnectivity);
    };
  }, []);

  useEffect(() => {
    // Only remove user after 3 retries are exhausted (isError and not refetching)
    if (isError && !isFetching) {
      /* Not from under the Session Terminated notice. Once it is up the cache
         has been emptied and nothing can be read again until somebody signs
         in, so every later attempt fails - and reloading on that would take
         the notice away before it had been read. "Okay" does the leaving. */
      if (sessionEndNoticeIsUp()) return;
      /* Nor from under a call or a meeting this tab is seeing out after
         another tab took the session (see the storage listener below): the
         reload waits for it to end, and storage is the other tab's. */
      if (tabIsCutOff()) return;
      dropUnusableSession();
      return;
    }

    const previous = lastSyncedDataRef.current;
    if (data && (previous.userDetails !== data || previous.selfProfile !== selfProfile)) {
      lastSyncedDataRef.current = { userDetails: data, selfProfile };
      const centralIdentity = selfProfile?.uuid && selfProfile.uuid === (data as any)?.uuid
        ? {
            first_name: selfProfile.first_name,
            last_name: selfProfile.last_name,
            job_title: selfProfile.job_title,
            pronouns: selfProfile.pronouns,
            interface_language: selfProfile.interface_language,
            profile_version: selfProfile.profile_version,
          }
        : {};
      handleSetUser({
        ...data,
        user_info: { ...(data as any)?.user_info, ...centralIdentity },
        profile_version: selfProfile?.profile_version ?? (data as any)?.profile_version,
        token: localStorage.getItem(SESSION_NAME),
      });
      setHasHydratedStoredUser(true);
    }
  }, [data, selfProfile, isError, isFetching]);

  return (
    <UserContext.Provider
      value={{
        user,
        handleSetUser,
        isConnectedToInternet,
        loader,
        handleRemoveUser,
        refetch,
        isDialerEnable,
        setIsDialerEnable,
      }}
    >
      {children}
    </UserContext.Provider>
  );
};

export default UserProvider;
