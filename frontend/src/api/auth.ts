import { useAuthStore } from '../store/auth';
import { api, unwrap } from './client';

/** POST /api/auth/login; on success the session is stored. Throws ApiError otherwise. */
export async function login(loginName: string, password: string): Promise<void> {
  if (import.meta.env.MODE === 'mock') return;
  const body = await unwrap(api.POST('/api/auth/login', { body: { login: loginName, password } }));
  useAuthStore.getState().setSession({ token: body.access_token, user: body.user });
}
