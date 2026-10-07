import { create } from 'zustand';
import type { components } from '../api/generated';
import type { UserRole } from '../api/wsTypes';

export type AuthUser = components['schemas']['UserBrief'];

interface Session {
  token: string;
  user: AuthUser;
}

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  setSession: (session: Session) => void;
  logout: () => void;
  hasRole: (...roles: UserRole[]) => boolean;
}

const STORAGE_KEY = 'logistics.auth';

/** Dev mock has no backend: everyone is a logged-in admin. */
const MOCK_SESSION: Session = {
  token: 'mock',
  user: { id: 0, login: 'admin', role: 'admin', full_name: 'Администратор (мок)' },
};

function loadSession(): Session | null {
  if (import.meta.env.MODE === 'mock') return MOCK_SESSION;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session>;
    return parsed.token && parsed.user ? (parsed as Session) : null;
  } catch {
    return null;
  }
}

function saveSession(session: Session | null): void {
  try {
    if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be unavailable (private mode): the session just will not survive a reload.
  }
}

const initial = loadSession();

export const useAuthStore = create<AuthState>()((set, get) => ({
  token: initial?.token ?? null,
  user: initial?.user ?? null,
  setSession: (session) => {
    saveSession(session);
    set(session);
  },
  logout: () => {
    if (import.meta.env.MODE === 'mock') return;
    saveSession(null);
    set({ token: null, user: null });
  },
  hasRole: (...roles) => {
    const role = get().user?.role;
    return role !== undefined && roles.includes(role);
  },
}));
