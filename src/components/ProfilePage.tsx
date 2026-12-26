import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BookOpen,
  Briefcase,
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Github,
  GraduationCap,
  Linkedin,
  Lock,
  MapPin,
  RefreshCw,
  Save,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { PublicUserProfile, UpdateOwnProfileInput } from '../types';
import {
  fetchUserProfile,
  isSafeExternalProfileUrl,
  updateOwnProfile,
} from '../lib/profileService';
import { BadgeCollection } from './BadgeCollection';
import { StudentMasteryHeatMap } from './StudentMasteryHeatMap';
import { TeacherBadgeEmblem } from './TeacherBadgeEmblem';

interface ProfilePageProps {
  profileUserId: string;
  initialProfile?: PublicUserProfile | null;
  onBack?: () => void;
  onOpenUserProfile?: (userId: string) => void;
  onPracticeCompetency?: (competencyId: string, domainId: string) => void;
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDate(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function splitLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  profileUserId,
  initialProfile = null,
  onBack,
  onOpenUserProfile,
  onPracticeCompetency,
}) => {
  const [profile, setProfile] = useState<PublicUserProfile | null>(initialProfile);
  const [loading, setLoading] = useState<boolean>(!initialProfile);
  const [error, setError] = useState<string>('');

  // Edit state (only active when viewing own profile)
  const [editing, setEditing] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string>('');
  const [saveSuccess, setSaveSuccess] = useState<string>('');
  const [form, setForm] = useState({
    headline: '',
    bio: '',
    location: '',
    githubUrl: '',
    linkedinUrl: '',
    department: '',
    experienceYears: '',
    qualificationsText: '',
    achievementsText: '',
    specializationsText: '',
  });

  const syncFormFromProfile = (data: PublicUserProfile) => {
    setForm({
      headline: data.headline || '',
      bio: data.bio || '',
      location: data.location || '',
      githubUrl: data.githubUrl || '',
      linkedinUrl: data.linkedinUrl || '',
      department: data.teacherData?.department || '',
      experienceYears:
        data.teacherData?.experienceYears !== undefined
          ? String(data.teacherData.experienceYears)
          : '',
      qualificationsText: (data.teacherData?.qualifications || []).join('\n'),
      achievementsText: (data.teacherData?.achievements || []).join('\n'),
      specializationsText: (data.teacherData?.specializations || []).join('\n'),
    });
  };

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchUserProfile(profileUserId);
      setProfile(data);
      syncFormFromProfile(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load this profile.');
    } finally {
      setLoading(false);
    }
  }, [profileUserId]);

  useEffect(() => {
    if (initialProfile && initialProfile.id === profileUserId) {
      setProfile(initialProfile);
      syncFormFromProfile(initialProfile);
      setLoading(false);
      return;
    }
    setEditing(false);
    setSaveError('');
    setSaveSuccess('');
    loadProfile();
  }, [profileUserId, initialProfile, loadProfile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setSaveError('');
    setSaveSuccess('');

    try {
      const patch: UpdateOwnProfileInput = {
        headline: form.headline,
        bio: form.bio,
        location: form.location,
        githubUrl: form.githubUrl,
        linkedinUrl: form.linkedinUrl,
      };
      if (profile.role === 'teacher' || profile.role === 'admin') {
        patch.department = form.department;
        patch.experienceYears =
          form.experienceYears.trim() === ''
            ? undefined
            : Number(form.experienceYears);
        patch.qualifications = splitLines(form.qualificationsText);
        patch.achievements = splitLines(form.achievementsText);
        patch.specializations = splitLines(form.specializationsText);
      }
      const updated = await updateOwnProfile(patch);
      setProfile(updated);
      syncFormFromProfile(updated);
      setEditing(false);
      setSaveSuccess('Profile updated successfully.');
      setTimeout(() => setSaveSuccess(''), 3500);
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to save profile changes.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse" aria-busy="true">
        <div className="h-44 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl" />
          ))}
        </div>
        <div className="h-64 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl" />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="p-8 bg-[#1B1B1B] border border-[#D96B6B]/40 rounded-2xl text-center space-y-4">
        <AlertCircle size={24} className="text-[#D96B6B] mx-auto" />
        <p className="text-xs text-[#A8A29E]">{error || 'Profile not found.'}</p>
        <div className="flex items-center justify-center gap-3">
          {onBack && (
            <button type="button" onClick={onBack} className="btn-charcoal-secondary text-xs">
              <ArrowLeft size={14} />
              <span>Back to Directory</span>
            </button>
          )}
          <button type="button" onClick={loadProfile} className="btn-copper-primary text-xs">
            <RefreshCw size={14} />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  const safeGithub = isSafeExternalProfileUrl(profile.githubUrl, 'github')
    ? profile.githubUrl
    : '';
  const safeLinkedin = isSafeExternalProfileUrl(profile.linkedinUrl, 'linkedin')
    ? profile.linkedinUrl
    : '';

  const isTeacherOrAdmin = profile.role === 'teacher' || profile.role === 'admin';
  const roleLabel =
    profile.role === 'teacher'
      ? 'Faculty Instructor'
      : profile.role === 'admin'
      ? 'System Administrator'
      : 'Student Scholar';
  const roleAccent =
    profile.role === 'teacher'
      ? 'text-[#6D927A] border-[#6D927A]/40 bg-[#6D927A]/12'
      : profile.role === 'admin'
      ? 'text-[#D7B87B] border-[#D7B87B]/40 bg-[#D7B87B]/12'
      : 'text-[#C47C4A] border-[#C47C4A]/40 bg-[#C47C4A]/12';

  return (
    <div className="space-y-8" id="user-profile-page">
      {/* Top Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="text-xs font-medium text-[#A8A29E] hover:text-[#F3EEE6] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft size={14} />
            <span>Back to Profile Directory</span>
          </button>
        ) : (
          <span />
        )}

        {saveSuccess && (
          <div className="inline-flex items-center gap-1.5 text-xs text-[#6D927A] font-medium">
            <CheckCircle2 size={14} />
            <span>{saveSuccess}</span>
          </div>
        )}
      </div>

      {/* Hero Profile Header */}
      <header className="p-6 sm:p-8 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-start gap-5 min-w-0">
            <div
              className={`w-20 h-20 rounded-2xl border font-serif font-semibold text-2xl flex items-center justify-center shrink-0 ${roleAccent}`}
            >
              {getInitials(profile.name)}
            </div>

            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-[11px] font-mono uppercase tracking-wider px-2.5 py-0.5 rounded border ${roleAccent}`}>
                  {roleLabel}
                </span>
                {profile.teacherData?.department && (
                  <span className="text-[11px] font-mono text-[#A8A29E] border border-[#2C2C2C] bg-[#222222] px-2.5 py-0.5 rounded">
                    {profile.teacherData.department}
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-serif font-semibold text-[#F3EEE6]">
                {profile.name}
              </h1>

              {profile.headline && (
                <p className="text-sm font-medium text-[#D6D0C7]">{profile.headline}</p>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#A8A29E]">
                {profile.email && (
                  <span className="font-mono text-[#A8A29E]">{profile.email}</span>
                )}
                {profile.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin size={13} className="text-[#78716C]" />
                    {profile.location}
                  </span>
                )}
                {profile.teacherData?.experienceYears !== undefined && (
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Briefcase size={12} className="text-[#78716C]" />
                    {profile.teacherData.experienceYears} yrs experience
                  </span>
                )}
                <span className="inline-flex items-center gap-1 font-mono">
                  <Calendar size={12} className="text-[#78716C]" />
                  Joined {formatDate(profile.createdAt)}
                </span>
              </div>
            </div>
          </div>

          {/* Right Actions: Social Links & Edit Profile */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {safeGithub && (
              <a
                href={safeGithub}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-charcoal-secondary text-xs"
              >
                <Github size={15} />
                <span>GitHub</span>
                <ExternalLink size={12} className="text-[#78716C]" />
              </a>
            )}
            {safeLinkedin && (
              <a
                href={safeLinkedin}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-charcoal-secondary text-xs"
              >
                <Linkedin size={15} className="text-[#D7B87B]" />
                <span>LinkedIn</span>
                <ExternalLink size={12} className="text-[#78716C]" />
              </a>
            )}
            {profile.isOwnProfile && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="btn-copper-primary text-xs"
              >
                {editing ? <X size={15} /> : <Edit3 size={15} />}
                <span>{editing ? 'Cancel Edit' : 'Edit Profile'}</span>
              </button>
            )}
          </div>
        </div>

        {profile.bio && (
          <p className="text-sm text-[#D6D0C7] leading-relaxed pt-4 border-t border-[#262626] max-w-4xl whitespace-pre-line">
            {profile.bio}
          </p>
        )}

        {!safeGithub && !safeLinkedin && !profile.bio && !editing && (
          <p className="text-xs text-[#78716C] pt-3 border-t border-[#262626]">
            {profile.isOwnProfile
              ? 'Click Edit Profile to add your bio, GitHub, LinkedIn, and credentials.'
              : 'No bio or social profile links added yet.'}
          </p>
        )}
      </header>

      {/* INLINE EDIT PROFILE FORM (OWNER ONLY) */}
      {profile.isOwnProfile && editing && (
        <form
          onSubmit={handleSave}
          className="p-6 bg-[#1B1B1B] border border-[#C47C4A]/45 rounded-2xl space-y-5"
        >
          <div className="border-b border-[#262626] pb-3">
            <h2 className="text-lg font-serif font-semibold text-[#F3EEE6]">
              Edit Your Profile
            </h2>
            <p className="text-xs text-[#A8A29E]">
              Updates are immediately visible to students and faculty browsing profiles.
            </p>
          </div>

          {saveError && (
            <div className="p-3 bg-[#D96B6B]/14 border border-[#D96B6B]/40 rounded-xl text-xs text-[#D96B6B]">
              {saveError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1.5 text-xs">
              <span className="font-mono uppercase tracking-wider text-[#A8A29E] block">
                Headline
              </span>
              <input
                type="text"
                maxLength={120}
                value={form.headline}
                onChange={(e) => setForm({ ...form, headline: e.target.value })}
                placeholder={
                  isTeacherOrAdmin
                    ? 'e.g. Senior Systems Instructor & Curriculum Lead'
                    : 'e.g. Computer Science Learner · Full-Stack & DSA'
                }
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-mono uppercase tracking-wider text-[#A8A29E] block">
                Location
              </span>
              <input
                type="text"
                maxLength={120}
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="e.g. Bengaluru, India"
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-mono uppercase tracking-wider text-[#A8A29E] flex items-center gap-1.5">
                <Github size={12} /> GitHub URL
              </span>
              <input
                type="text"
                value={form.githubUrl}
                onChange={(e) => setForm({ ...form, githubUrl: e.target.value })}
                placeholder="https://github.com/username"
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-mono uppercase tracking-wider text-[#A8A29E] flex items-center gap-1.5">
                <Linkedin size={12} /> LinkedIn URL
              </span>
              <input
                type="text"
                value={form.linkedinUrl}
                onChange={(e) => setForm({ ...form, linkedinUrl: e.target.value })}
                placeholder="https://www.linkedin.com/in/username"
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
              />
            </label>
          </div>

          <label className="space-y-1.5 text-xs block">
            <span className="font-mono uppercase tracking-wider text-[#A8A29E] block">
              Bio / About
            </span>
            <textarea
              rows={3}
              maxLength={800}
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              placeholder="Share your learning goals, teaching philosophy, or technical interests..."
              className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
            />
          </label>

          {isTeacherOrAdmin && (
            <div className="space-y-4 pt-3 border-t border-[#262626]">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="space-y-1.5 text-xs">
                  <span className="font-mono uppercase tracking-wider text-[#A8A29E] block">
                    Department / Discipline
                  </span>
                  <input
                    type="text"
                    maxLength={120}
                    value={form.department}
                    onChange={(e) => setForm({ ...form, department: e.target.value })}
                    placeholder="e.g. Computer Science & Systems"
                    className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-mono uppercase tracking-wider text-[#A8A29E] block">
                    Years of Experience
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={form.experienceYears}
                    onChange={(e) => setForm({ ...form, experienceYears: e.target.value })}
                    placeholder="e.g. 8"
                    className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </label>
              </div>

              <label className="space-y-1.5 text-xs block">
                <span className="font-mono uppercase tracking-wider text-[#A8A29E] block">
                  Qualifications (one per line)
                </span>
                <textarea
                  rows={3}
                  value={form.qualificationsText}
                  onChange={(e) =>
                    setForm({ ...form, qualificationsText: e.target.value })
                  }
                  placeholder={'M.Tech in Computer Science — IIT Madras\nAWS Certified Solutions Architect'}
                  className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                />
              </label>

              <label className="space-y-1.5 text-xs block">
                <span className="font-mono uppercase tracking-wider text-[#A8A29E] block">
                  Achievements & Honors (one per line)
                </span>
                <textarea
                  rows={3}
                  value={form.achievementsText}
                  onChange={(e) =>
                    setForm({ ...form, achievementsText: e.target.value })
                  }
                  placeholder={'Published 6 research papers on adaptive learning\nMentored 200+ graduates into engineering roles'}
                  className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                />
              </label>

              <label className="space-y-1.5 text-xs block">
                <span className="font-mono uppercase tracking-wider text-[#A8A29E] block">
                  Specializations (one per line)
                </span>
                <textarea
                  rows={2}
                  value={form.specializationsText}
                  onChange={(e) =>
                    setForm({ ...form, specializationsText: e.target.value })
                  }
                  placeholder={'Distributed Systems\nPython & Data Structures'}
                  className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                />
              </label>
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="btn-charcoal-secondary text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-copper-primary text-xs">
              <Save size={14} />
              <span>{saving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </form>
      )}

      {/* ==================== STUDENT PROFILE VIEW ==================== */}
      {profile.role === 'student' && profile.studentData && (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
                Overall Mastery
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#F3EEE6] mt-1">
                {profile.studentData.mastery.summary.overallMastery === null
                  ? '—'
                  : `${profile.studentData.mastery.summary.overallMastery}%`}
              </div>
              <div className="text-[11px] text-[#78716C] mt-0.5">
                {profile.studentData.mastery.summary.overallClassification}
              </div>
            </div>

            <div className="p-4 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#6D927A]">
                Courses Completed
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#6D927A] mt-1">
                {profile.studentData.coursesCompletedCount}
              </div>
              <div className="text-[11px] text-[#78716C] mt-0.5 font-mono tabular-nums">
                {profile.studentData.enrolledCoursesCount} enrolled
              </div>
            </div>

            <div className="p-4 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
                Assessments
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#F3EEE6] mt-1">
                {profile.studentData.assessmentsCompletedCount}
              </div>
              <div className="text-[11px] text-[#78716C] mt-0.5">
                completed diagnostics
              </div>
            </div>

            <div className="p-4 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#D7B87B]">
                Badges Owned
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#D7B87B] mt-1">
                {profile.studentData.earnedBadgesCount}/{profile.studentData.totalBadgesCount}
              </div>
              <div className="text-[11px] text-[#78716C] mt-0.5">
                verified credentials
              </div>
            </div>
          </div>

          {/* Courses Completed */}
          <section className="p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
            <div className="border-b border-[#262626] pb-3">
              <h2 className="text-lg font-serif font-semibold text-[#F3EEE6] inline-flex items-center gap-2">
                <BookOpen size={18} className="text-[#6D927A]" />
                <span>Courses Completed</span>
              </h2>
              <p className="text-xs text-[#A8A29E]">
                Domains with graded assessment completions
              </p>
            </div>

            {profile.studentData.completedCourses.length === 0 ? (
              <p className="text-xs text-[#78716C]">
                No courses completed yet. Once an assessment is completed in a course, it appears here.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {profile.studentData.completedCourses.map((course) => (
                  <div
                    key={course.domainId}
                    className="p-4 bg-[#222222] border border-[#2C2C2C] rounded-xl space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#F3EEE6]">
                        {course.domainName}
                      </h3>
                      <span className="text-xs font-mono font-bold text-[#6D927A] tabular-nums shrink-0">
                        Best {course.bestScore}%
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-[#A8A29E] tabular-nums">
                      <span>{course.attemptsCount} exam{course.attemptsCount === 1 ? '' : 's'}</span>
                      <span>
                        Mastery:{' '}
                        {course.masteryScore === null ? '—' : `${course.masteryScore}%`}
                      </span>
                      <span>{formatDate(course.lastCompletedAt)}</span>
                    </div>
                    {course.instructor && (
                      <div className="text-[11px] text-[#78716C] pt-1">
                        Instructor:{' '}
                        {course.instructorId && onOpenUserProfile ? (
                          <button
                            type="button"
                            onClick={() => onOpenUserProfile(course.instructorId!)}
                            className="text-[#C47C4A] hover:text-[#D18958] font-medium cursor-pointer"
                          >
                            {course.instructor}
                          </button>
                        ) : (
                          <span className="text-[#D6D0C7]">{course.instructor}</span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Student Achievement Badges */}
          <section className="p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
            <div className="border-b border-[#262626] pb-3">
              <h2 className="text-lg font-serif font-semibold text-[#F3EEE6] inline-flex items-center gap-2">
                <Award size={18} className="text-[#D7B87B]" />
                <span>Achievement Badges</span>
              </h2>
              <p className="text-xs text-[#A8A29E]">
                Earned permanently from verified assessment evidence
              </p>
            </div>
            <BadgeCollection
              badges={profile.studentData.badges}
              emptyMessage="No achievement badges earned yet."
            />
          </section>

          {/* Skill Mastery Heat Map */}
          <section className="space-y-3">
            <div>
              <h2 className="text-xl font-serif font-semibold text-[#F3EEE6]">
                Skill Mastery Heat Map
              </h2>
              <p className="text-xs text-[#A8A29E]">
                Live competency evidence based on the latest 5 valid observations per skill
              </p>
            </div>
            <StudentMasteryHeatMap
              domains={profile.studentData.mastery.domains}
              summary={profile.studentData.mastery.summary}
              mode={profile.isOwnProfile ? 'student' : 'teacher'}
              onPracticeCompetency={
                profile.isOwnProfile ? onPracticeCompetency : undefined
              }
            />
          </section>

          {/* Completed Assessments History */}
          <section className="p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
            <div className="border-b border-[#262626] pb-3">
              <h2 className="text-lg font-serif font-semibold text-[#F3EEE6]">
                Completed Assessments
              </h2>
              <p className="text-xs text-[#A8A29E]">
                Diagnostic assessment record contributing to skill mastery
              </p>
            </div>

            {profile.studentData.assessments.length === 0 ? (
              <p className="text-xs text-[#78716C]">No completed assessments yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[#78716C] font-mono uppercase tracking-wider border-b border-[#262626]">
                    <tr>
                      <th className="py-2.5 pr-4">Assessment</th>
                      <th className="py-2.5 pr-4">Course</th>
                      <th className="py-2.5 pr-4">Questions</th>
                      <th className="py-2.5 pr-4">Score</th>
                      <th className="py-2.5 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262626]">
                    {profile.studentData.assessments.map((a) => (
                      <tr key={a.resultId}>
                        <td className="py-3 pr-4 font-medium text-[#F3EEE6]">{a.title}</td>
                        <td className="py-3 pr-4 text-[#A8A29E]">{a.domainName}</td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-[#A8A29E]">
                          {a.correctCount}/{a.totalQuestions}
                        </td>
                        <td className="py-3 pr-4 font-mono font-bold tabular-nums text-[#F3EEE6]">
                          {a.overallScore}%
                        </td>
                        <td className="py-3 text-right font-mono text-[#78716C] whitespace-nowrap">
                          {formatDate(a.completedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ==================== TEACHER / ADMIN PROFILE VIEW ==================== */}
      {isTeacherOrAdmin && profile.teacherData && (
        <>
          {/* Faculty KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#6D927A]">
                Courses Led
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#6D927A] mt-1">
                {profile.teacherData.stats.coursesLedCount}
              </div>
              <div className="text-[11px] text-[#78716C] mt-0.5">active curriculum</div>
            </div>

            <div className="p-4 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
                Published Exams
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#F3EEE6] mt-1">
                {profile.teacherData.stats.publishedExamsCount}
              </div>
              <div className="text-[11px] text-[#78716C] mt-0.5">diagnostic templates</div>
            </div>

            <div className="p-4 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
                Students Reached
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#F3EEE6] mt-1">
                {profile.teacherData.stats.studentsReachedCount}
              </div>
              <div className="text-[11px] text-[#78716C] mt-0.5">enrolled learners</div>
            </div>

            <div className="p-4 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#D7B87B]">
                Educator Badges
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#D7B87B] mt-1">
                {profile.teacherData.earnedBadgesCount}/{profile.teacherData.totalBadgesCount}
              </div>
              <div className="text-[11px] text-[#78716C] mt-0.5 font-mono tabular-nums">
                {profile.teacherData.stats.gradedSubmissionsCount} evaluated
              </div>
            </div>
          </div>

          {/* Qualifications & Achievements */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
              <div className="border-b border-[#262626] pb-3">
                <h2 className="text-lg font-serif font-semibold text-[#F3EEE6] inline-flex items-center gap-2">
                  <GraduationCap size={18} className="text-[#6D927A]" />
                  <span>Qualifications & Credentials</span>
                </h2>
                <p className="text-xs text-[#A8A29E]">Academic degrees, certifications, and fellowships</p>
              </div>
              {profile.teacherData.qualifications.length === 0 ? (
                <p className="text-xs text-[#78716C]">
                  {profile.isOwnProfile
                    ? 'Add your degrees and certifications using Edit Profile.'
                    : 'No qualifications listed yet.'}
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {profile.teacherData.qualifications.map((q, idx) => (
                    <li
                      key={idx}
                      className="p-3 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] flex items-start gap-2.5"
                    >
                      <CheckCircle2 size={15} className="text-[#6D927A] shrink-0 mt-0.5" />
                      <span>{q}</span>
                    </li>
                  ))}
                </ul>
              )}

              {profile.teacherData.specializations.length > 0 && (
                <div className="pt-3 border-t border-[#262626] space-y-2">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E] inline-flex items-center gap-1.5">
                    <Sparkles size={12} className="text-[#D7B87B]" />
                    <span>Specializations</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {profile.teacherData.specializations.map((spec, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 bg-[#222222] border border-[#2C2C2C] rounded-lg text-xs text-[#D6D0C7]"
                      >
                        {spec}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section className="p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
              <div className="border-b border-[#262626] pb-3">
                <h2 className="text-lg font-serif font-semibold text-[#F3EEE6] inline-flex items-center gap-2">
                  <Trophy size={18} className="text-[#D7B87B]" />
                  <span>Achievements & Honors</span>
                </h2>
                <p className="text-xs text-[#A8A29E]">Publications, awards, and mentoring milestones</p>
              </div>
              {profile.teacherData.achievements.length === 0 ? (
                <p className="text-xs text-[#78716C]">
                  {profile.isOwnProfile
                    ? 'Highlight key awards, research, or student outcomes using Edit Profile.'
                    : 'No achievements listed yet.'}
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {profile.teacherData.achievements.map((ach, idx) => (
                    <li
                      key={idx}
                      className="p-3 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] flex items-start gap-2.5"
                    >
                      <Award size={15} className="text-[#D7B87B] shrink-0 mt-0.5" />
                      <span>{ach}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Educator Badges */}
          <section className="p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
            <div className="border-b border-[#262626] pb-3">
              <h2 className="text-lg font-serif font-semibold text-[#F3EEE6] inline-flex items-center gap-2">
                <Award size={18} className="text-[#C47C4A]" />
                <span>Educator Badges</span>
              </h2>
              <p className="text-xs text-[#A8A29E]">
                Computed directly from authored courses, published assessments, and verified profile details
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {profile.teacherData.badges.map((badge) => (
                <article
                  key={badge.id}
                  className={`p-4 rounded-2xl border flex flex-col gap-3 ${
                    badge.earned
                      ? 'bg-[#222222] border-[#C47C4A]/40'
                      : 'bg-[#181818] border-[#2C2C2C]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <TeacherBadgeEmblem
                      badgeId={badge.id}
                      name={badge.name}
                      tier={badge.tier}
                      earned={badge.earned}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#D7B87B]">
                          {badge.tier}
                        </span>
                        {badge.earned ? (
                          <CheckCircle2 size={14} className="text-[#6D927A] shrink-0" />
                        ) : (
                          <Lock size={13} className="text-[#78716C] shrink-0" />
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-[#F3EEE6] leading-snug">
                        {badge.name}
                      </h3>
                    </div>
                  </div>
                  <p className="text-xs text-[#A8A29E] leading-relaxed">
                    {badge.description}
                  </p>
                  <div className="mt-auto pt-2.5 border-t border-[#2C2C2C] space-y-1.5">
                    <div
                      className={`text-[11px] font-medium ${
                        badge.earned ? 'text-[#6D927A]' : 'text-[#A8A29E]'
                      }`}
                    >
                      {badge.evidenceSummary}
                    </div>
                    {!badge.earned && (
                      <div className="w-full h-1.5 bg-[#282828] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#C47C4A] rounded-full"
                          style={{ width: `${badge.progressPercent}%` }}
                        />
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* Courses Taught */}
          <section className="p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
            <div className="border-b border-[#262626] pb-3">
              <h2 className="text-lg font-serif font-semibold text-[#F3EEE6] inline-flex items-center gap-2">
                <BookOpen size={18} className="text-[#6D927A]" />
                <span>Courses Led</span>
              </h2>
              <p className="text-xs text-[#A8A29E]">Active learning paths taught or authored</p>
            </div>
            {profile.teacherData.coursesTaught.length === 0 ? (
              <p className="text-xs text-[#78716C]">No courses assigned to this faculty profile yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {profile.teacherData.coursesTaught.map((c) => (
                  <div
                    key={c.domainId}
                    className="p-4 bg-[#222222] border border-[#2C2C2C] rounded-xl space-y-2"
                  >
                    <h3 className="text-sm font-semibold text-[#F3EEE6]">{c.domainName}</h3>
                    <p className="text-xs text-[#A8A29E] line-clamp-2 leading-relaxed">
                      {c.description}
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-[#78716C] tabular-nums pt-1">
                      <span>{c.enrolledCount} learners</span>
                      <span>{c.publishedExamsCount} published exams</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
