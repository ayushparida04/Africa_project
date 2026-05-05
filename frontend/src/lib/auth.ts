import { UserRole } from './mockData';

export interface AuthUser {
  token: string;
  role: UserRole;
  name: string;
  email?: string;
  id?: string;
  team_name?: string | null;
}

const AUTH_STORAGE_KEY = 'habitatscan_auth';

export function saveAuth(user: AuthUser): void {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
}

export function getAuth(): AuthUser | null {
  const stored = localStorage.getItem(AUTH_STORAGE_KEY);
  if (!stored) return null;
  
  try {
    return JSON.parse(stored);
  } catch {
    return null;
  }
}

export function clearAuth(): void {
  localStorage.removeItem(AUTH_STORAGE_KEY);
}

export function getAuthToken(): string | null {
  return getAuth()?.token ?? null;
}

export function getRoleHomePath(role: UserRole): string {
  switch (role) {
    case 'field_worker':
      return '/map';
    case 'admin':
      return '/dashboard';
    case 'pipeline_operator':
      return '/pipeline';
    default:
      return '/login';
  }
}
