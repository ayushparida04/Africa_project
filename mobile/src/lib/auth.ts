import AsyncStorage from '@react-native-async-storage/async-storage';
import type { UserRole } from './mockData';

export interface AuthUser {
  token: string;
  role: UserRole;
  name: string;
}

const AUTH_STORAGE_KEY = 'habitatscan_auth';

let cachedAuth: AuthUser | null = null;

export async function saveAuth(user: AuthUser): Promise<void> {
  cachedAuth = user;
  await AsyncStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
}

export function getAuth(): AuthUser | null {
  return cachedAuth;
}

export async function loadAuth(): Promise<AuthUser | null> {
  try {
    const stored = await AsyncStorage.getItem(AUTH_STORAGE_KEY);
    cachedAuth = stored ? JSON.parse(stored) : null;
  } catch {
    cachedAuth = null;
  }
  return cachedAuth;
}

export async function clearAuth(): Promise<void> {
  cachedAuth = null;
  await AsyncStorage.removeItem(AUTH_STORAGE_KEY);
}

export function getRoleHomeScreen(role: UserRole): string {
  switch (role) {
    case 'field_worker':
      return 'MapView';
    case 'admin':
      return 'Dashboard';
    case 'pipeline_operator':
      return 'Pipeline';
    default:
      return 'Login';
  }
}
