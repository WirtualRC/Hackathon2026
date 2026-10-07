import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from './auth';

const session = {
  token: 'jwt',
  user: { id: 2, login: 'dispatcher', role: 'dispatcher' as const, full_name: 'Диспетчер' },
};

describe('auth store', () => {
  beforeEach(() => useAuthStore.getState().logout());

  it('stores and clears the session', () => {
    useAuthStore.getState().setSession(session);
    expect(useAuthStore.getState().token).toBe('jwt');
    useAuthStore.getState().logout();
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('checks roles', () => {
    expect(useAuthStore.getState().hasRole('admin')).toBe(false);
    useAuthStore.getState().setSession(session);
    expect(useAuthStore.getState().hasRole('admin')).toBe(false);
    expect(useAuthStore.getState().hasRole('admin', 'dispatcher')).toBe(true);
  });
});
