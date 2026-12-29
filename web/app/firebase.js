import { initializeApp } from "firebase/app";
import {
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
} from "firebase/auth";
const app = initializeApp({
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: "lifeos-d0e7a.firebaseapp.com",
  projectId: "lifeos-d0e7a",
  storageBucket: "lifeos-d0e7a.firebasestorage.app",
  messagingSenderId: "287120259843",
  appId: "1:287120259843:web:4c03c0b181b90717644736",
});
const auth = process.env.NEXT_PUBLIC_LIFE_API
  ? getAuth(app)
  : initializeAuth(app, {
      persistence: inMemoryPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
// A tab displaying one workspace must never submit a draft as another user.
let tabUser;
function bindUser(user) {
  const uid = user?.uid;
  if (tabUser && tabUser !== uid) {
    sessionStorage.removeItem("life.focus");
    location.reload();
    return false;
  }
  if (uid) {
    if (sessionStorage.workspaceUid !== uid) {
      sessionStorage.removeItem("life.focus");
      sessionStorage.workspaceUid = uid;
    }
    if (localStorage.workspaceUid && localStorage.workspaceUid !== uid) {
      for (const key of [
        "lifeCloud",
        "push",
        "foreground",
        "phoneReminders",
        "hours",
      ])
        localStorage.removeItem(key);
    }
    localStorage.workspaceUid = uid;
    tabUser = uid;
  }
  return true;
}
if (process.env.NEXT_PUBLIC_LIFE_API && typeof window !== "undefined")
  onAuthStateChanged(auth, bindUser);

const pending = "life.googleRedirect";
export async function finishRedirect() {
  if (!process.env.NEXT_PUBLIC_LIFE_API || !sessionStorage.getItem(pending))
    return;
  sessionStorage.removeItem(pending);
  const result = await getRedirectResult(auth);
  if (!result?.user && !auth.currentUser)
    throw Object.assign(new Error(), { code: "auth/redirect-incomplete" });
}

export async function loginGoogle(sameTab = false) {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  if (sameTab && process.env.NEXT_PUBLIC_LIFE_API) {
    sessionStorage.setItem(pending, "1");
    try {
      await signInWithRedirect(auth, provider);
      return;
    } catch (error) {
      sessionStorage.removeItem(pending);
      throw error;
    }
  }
  return (await signInWithPopup(auth, provider)).user;
}
export async function logoutGoogle() {
  tabUser = undefined;
  await signOut(auth);
}
export async function token() {
  await auth.authStateReady();
  if (!bindUser(auth.currentUser) || !auth.currentUser)
    throw Object.assign(Error("Sign in with your Google account."), {
      code: 401,
    });
  return auth.currentUser.getIdToken();
}
export async function pushToken(registration, vapidKey) {
  const { getMessaging, getToken, isSupported } =
    await import("firebase/messaging");
  if (!(await isSupported()))
    throw Error("Firebase push is unavailable in this browser.");
  const messaging = getMessaging(app);
  return getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: registration,
  });
}
export async function clearPush() {
  const { getMessaging, deleteToken } = await import("firebase/messaging");
  await deleteToken(getMessaging(app));
}
