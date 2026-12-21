import { initializeApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  Auth,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  Firestore,
} from 'firebase/firestore';
import { GameState } from '../types/game';
import { normalizeLoadedState } from './storage';

export interface FirebaseConfigJson {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

export interface AuthUserInfo {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let configured = false;
let currentUser: AuthUserInfo | null = null;
let cloudSaveTimer: number | null = null;

function toUserInfo(u: User | null): AuthUserInfo | null {
  if (!u) return null;
  return {
    uid: u.uid,
    displayName: u.displayName || u.email?.split('@')[0] || '플레이어',
    email: u.email || '',
    photoURL: u.photoURL || '',
  };
}

export function isFirebaseConfigured(): boolean {
  return configured;
}

export function getCurrentAuthUser(): AuthUserInfo | null {
  return currentUser;
}

let savedOnUserChange: ((user: AuthUserInfo | null) => Promise<void> | void) | null = null;

export async function initFirebaseAuth(
  onUserChange: (user: AuthUserInfo | null) => Promise<void> | void
): Promise<boolean> {
  savedOnUserChange = onUserChange;
  try {
    const res = await fetch(`/data/firebase.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const cfg = (await res.json()) as FirebaseConfigJson;
    if (!cfg.apiKey || !cfg.projectId || !cfg.authDomain) {
      configured = false;
      return false;
    }

    if (!app) {
      app = initializeApp(cfg);
      auth = getAuth(app);
      db = getFirestore(app);
    }
    configured = true;

    // 리다이렉트 로그인 복귀 처리 (팝업 차단 환경 폴백용)
    try {
      const redir = await getRedirectResult(auth!);
      if (redir?.user) {
        currentUser = toUserInfo(redir.user);
      }
    } catch (e) {
      console.warn('Google 리다이렉트 로그인 복귀 처리 중 경고:', e);
    }

    return await new Promise<boolean>((resolve) => {
      let resolved = false;
      onAuthStateChanged(auth!, async (u) => {
        currentUser = toUserInfo(u);
        if (!resolved) {
          resolved = true;
          await onUserChange(currentUser);
          resolve(true);
        } else {
          await onUserChange(currentUser);
        }
      });
    });
  } catch (e) {
    console.warn('Firebase 초기화 건너뜀 (설정 미입력 또는 오류):', e);
    configured = false;
    return false;
  }
}

function isInAppBrowser(): boolean {
  const ua = navigator.userAgent || '';
  return /KAKAOTALK|Instagram|FBAN|FBAV|NAVER|Line\/|wv\)/i.test(ua);
}

export async function signInWithGoogle(): Promise<{ ok: boolean; user?: AuthUserInfo; redirecting?: boolean; error?: string }> {
  if (isInAppBrowser()) {
    return {
      ok: false,
      error: '카카오톡·인스타 등 인앱 브라우저에서는 구글 로그인이 차단됩니다.\n우측 상단/하단 메뉴(⋮)에서 "다른 브라우저로 열기(Chrome / Safari)"로 접속해 주세요!',
    };
  }
  if (!configured || !auth) {
    if (savedOnUserChange) {
      await initFirebaseAuth(savedOnUserChange);
    }
  }
  if (!configured || !auth) {
    return { ok: false, error: 'NOT_CONFIGURED' };
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    currentUser = toUserInfo(cred.user);
    return { ok: true, user: currentUser ?? undefined };
  } catch (e: unknown) {
    const code = (e as { code?: string })?.code ?? '';
    const msg = e instanceof Error ? e.message : String(e);
    // 팝업이 차단되었거나 모바일/환경 제약으로 팝업이 안 열리면 리다이렉트 로그인으로 자동 전환
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      msg.includes('popup-blocked')
    ) {
      try {
        await signInWithRedirect(auth, provider);
        return { ok: true, redirecting: true };
      } catch (redirErr: unknown) {
        const redirMsg = redirErr instanceof Error ? redirErr.message : String(redirErr);
        return { ok: false, error: redirMsg };
      }
    }
    return { ok: false, error: msg };
  }
}

export async function signOutGoogle(): Promise<void> {
  if (!auth) return;
  if (cloudSaveTimer !== null) {
    window.clearTimeout(cloudSaveTimer);
    cloudSaveTimer = null;
  }
  await signOut(auth);
  currentUser = null;
}

export async function loadCloudGame(uid: string): Promise<GameState | null> {
  if (!db || !uid) return null;
  try {
    const ref = doc(db, 'saves', uid);
    const snap = await Promise.race([
      getDoc(ref),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000)),
    ]);
    if (!snap || !snap.exists()) return null;
    const raw = snap.data()?.stateJson;
    if (typeof raw !== 'string') return null;
    return normalizeLoadedState(JSON.parse(raw) as GameState);
  } catch (e) {
    console.warn('클라우드 세이브 불러오기 실패 (로컬 캐시 사용):', e);
    return null;
  }
}

export function scheduleCloudSave(uid: string, state: GameState, immediate = false): void {
  if (!db || !uid) return;
  const doSave = async () => {
    cloudSaveTimer = null;
    try {
      const ref = doc(db!, 'saves', uid);
      await setDoc(ref, {
        stateJson: JSON.stringify(state),
        updatedAt: Date.now(),
        month: state.month,
        cycle: state.cycle,
      });
    } catch (e) {
      console.warn('클라우드 세이브 저장 실패:', e);
    }
  };

  if (cloudSaveTimer !== null) {
    window.clearTimeout(cloudSaveTimer);
    cloudSaveTimer = null;
  }
  if (immediate) {
    void doSave();
  } else {
    cloudSaveTimer = window.setTimeout(() => void doSave(), 4000);
  }
}

export async function clearCloudGame(uid: string): Promise<void> {
  if (!db || !uid) return;
  try {
    await deleteDoc(doc(db, 'saves', uid));
  } catch (e) {
    console.warn('클라우드 세이브 삭제 실패:', e);
  }
}
