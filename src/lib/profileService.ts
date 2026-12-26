import {
  ProfileDirectoryEntry,
  PublicUserProfile,
  UpdateOwnProfileInput,
} from '../types';
import { apiFetch } from './api';

async function parseError(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    if (body && typeof body.error === 'string' && body.error.trim()) {
      return body.error;
    }
  } catch {
    // ignore JSON parse error
  }
  return fallback;
}

/**
 * Verifies a URL is safe to bind to an anchor href on the client
 * and matches the expected social platform host.
 */
export function isSafeExternalProfileUrl(
  raw: string | undefined | null,
  platform: 'github' | 'linkedin'
): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return platform === 'github'
      ? host === 'github.com' || host === 'www.github.com'
      : host === 'linkedin.com' || host === 'www.linkedin.com';
  } catch {
    return false;
  }
}

export async function fetchProfileDirectory(params?: {
  role?: 'all' | 'student' | 'teacher' | 'admin';
  q?: string;
}): Promise<ProfileDirectoryEntry[]> {
  const qs = new URLSearchParams();
  if (params?.role && params.role !== 'all') qs.set('role', params.role);
  if (params?.q && params.q.trim()) qs.set('q', params.q.trim());
  const url = qs.toString() ? `/api/v1/profiles?${qs.toString()}` : '/api/v1/profiles';
  const res = await apiFetch(url);
  if (!res.ok) {
    throw new Error(await parseError(res, 'Failed to load profile directory'));
  }
  const data = await res.json();
  return Array.isArray(data?.profiles) ? data.profiles : [];
}

export async function fetchMyProfile(): Promise<PublicUserProfile> {
  const res = await apiFetch('/api/v1/profiles/me');
  if (!res.ok) {
    throw new Error(await parseError(res, 'Failed to load your profile'));
  }
  return res.json();
}

export async function fetchUserProfile(userId: string): Promise<PublicUserProfile> {
  const res = await apiFetch(`/api/v1/profiles/${encodeURIComponent(userId)}`);
  if (!res.ok) {
    throw new Error(await parseError(res, 'Failed to load user profile'));
  }
  return res.json();
}

export async function updateOwnProfile(
  patch: UpdateOwnProfileInput
): Promise<PublicUserProfile> {
  const res = await apiFetch('/api/v1/profiles/me', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    throw new Error(await parseError(res, 'Failed to save profile changes'));
  }
  return res.json();
}
