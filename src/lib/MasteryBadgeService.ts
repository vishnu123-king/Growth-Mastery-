import { BadgeDefinition, BadgeStatusItem, StudentMasteryProfile } from '../types';
import { apiFetch } from './api';

export interface MyBadgesResponse {
  studentId: string;
  earnedCount: number;
  totalCount: number;
  badges: BadgeStatusItem[];
  generatedAt: string;
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    if (body && typeof body.error === 'string' && body.error.trim()) {
      return body.error;
    }
  } catch {
    // ignore JSON parse errors
  }
  return fallback;
}

export async function fetchMyMastery(): Promise<StudentMasteryProfile> {
  const res = await apiFetch('/api/v1/mastery/me');
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Failed to load skill mastery profile'));
  }
  return res.json();
}

export async function fetchMyBadges(): Promise<MyBadgesResponse> {
  const res = await apiFetch('/api/v1/mastery/me/badges');
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Failed to load achievement badges'));
  }
  return res.json();
}

export async function fetchBadgeCatalog(): Promise<BadgeDefinition[]> {
  const res = await apiFetch('/api/v1/mastery/badges');
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Failed to load badge catalog'));
  }
  const data = await res.json();
  return Array.isArray(data?.badges) ? data.badges : [];
}

export async function fetchStudentMasteryForTeacher(
  studentId: string
): Promise<StudentMasteryProfile> {
  const res = await apiFetch(
    `/api/v1/teacher/students/${encodeURIComponent(studentId)}/mastery`
  );
  if (!res.ok) {
    throw new Error(
      await parseErrorMessage(res, 'Failed to load student mastery profile')
    );
  }
  return res.json();
}
