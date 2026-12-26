import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Github,
  Linkedin,
  MapPin,
  RefreshCw,
  Search,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { ProfileDirectoryEntry, UserRole } from '../types';
import { fetchProfileDirectory } from '../lib/profileService';

interface ProfileDirectoryProps {
  currentUserId: string;
  onSelectProfile: (userId: string) => void;
  initialEntries?: ProfileDirectoryEntry[];
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const ROLE_STYLES: Record<
  UserRole,
  { label: string; badgeClass: string; avatarBg: string }
> = {
  teacher: {
    label: 'Teacher',
    badgeClass: 'text-[#6D927A] border-[#6D927A]/35 bg-[#6D927A]/12',
    avatarBg: 'bg-[#6D927A]/18 text-[#6D927A] border-[#6D927A]/35',
  },
  student: {
    label: 'Student',
    badgeClass: 'text-[#C47C4A] border-[#C47C4A]/35 bg-[#C47C4A]/12',
    avatarBg: 'bg-[#C47C4A]/18 text-[#C47C4A] border-[#C47C4A]/35',
  },
  admin: {
    label: 'Admin',
    badgeClass: 'text-[#D7B87B] border-[#D7B87B]/35 bg-[#D7B87B]/12',
    avatarBg: 'bg-[#D7B87B]/18 text-[#D7B87B] border-[#D7B87B]/35',
  },
};

export const ProfileDirectory: React.FC<ProfileDirectoryProps> = ({
  currentUserId,
  onSelectProfile,
  initialEntries,
}) => {
  const [roleFilter, setRoleFilter] = useState<'all' | 'teacher' | 'student' | 'admin'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [entries, setEntries] = useState<ProfileDirectoryEntry[]>(initialEntries || []);
  const [loading, setLoading] = useState<boolean>(!initialEntries);
  const [error, setError] = useState<string>('');

  const loadDirectory = async (role: 'all' | 'teacher' | 'student' | 'admin', q: string) => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchProfileDirectory({ role, q });
      setEntries(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load community profiles.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialEntries && roleFilter === 'all' && !searchQuery.trim()) {
      return;
    }
    const timer = setTimeout(() => {
      loadDirectory(roleFilter, searchQuery);
    }, 150);
    return () => clearTimeout(timer);
  }, [roleFilter, searchQuery]);

  return (
    <div className="space-y-6" id="profile-directory-view">
      {/* Header */}
      <header className="p-6 sm:p-7 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#D7B87B] inline-flex items-center gap-1.5">
            <Users size={13} />
            <span>Community Directory</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold text-[#F3EEE6]">
            Student & Teacher Profiles
          </h1>
          <p className="text-xs text-[#A8A29E] max-w-2xl leading-relaxed">
            Explore verified qualifications, achievements, completed courses, mastery heat maps, earned badges, and GitHub / LinkedIn profiles across the entire Growth Mastery community.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onSelectProfile(currentUserId)}
          className="btn-copper-primary text-xs shrink-0 self-start md:self-auto"
        >
          <UserIcon size={15} />
          <span>Open My Profile</span>
        </button>
      </header>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl overflow-x-auto max-w-full">
          {(
            [
              { id: 'all', label: 'All Profiles' },
              { id: 'teacher', label: 'Teachers' },
              { id: 'student', label: 'Students' },
              { id: 'admin', label: 'Admins' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                roleFilter === tab.id
                  ? 'bg-[#C47C4A]/15 text-[#F3EEE6] border border-[#C47C4A]/45'
                  : 'text-[#A8A29E] hover:text-[#F3EEE6] border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            size={15}
            className="text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, skill, or qualification..."
            className="w-full pl-9 pr-3 py-2 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] min-h-[42px]"
            aria-label="Search profiles"
          />
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 animate-pulse">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-44 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl"
            />
          ))}
        </div>
      ) : error ? (
        <div className="p-8 bg-[#1B1B1B] border border-[#D96B6B]/40 rounded-2xl text-center space-y-3">
          <AlertCircle size={22} className="text-[#D96B6B] mx-auto" />
          <p className="text-xs text-[#A8A29E]">{error}</p>
          <button
            type="button"
            onClick={() => loadDirectory(roleFilter, searchQuery)}
            className="btn-charcoal-secondary text-xs mx-auto"
          >
            <RefreshCw size={14} />
            <span>Retry</span>
          </button>
        </div>
      ) : entries.length === 0 ? (
        <div className="p-10 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl text-center space-y-2">
          <p className="text-sm font-semibold text-[#F3EEE6]">No matching profiles found</p>
          <p className="text-xs text-[#A8A29E]">
            Try clearing your search or switching role filters.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {entries.map((person) => {
            const roleStyle = ROLE_STYLES[person.role] || ROLE_STYLES.student;
            const isMe = person.id === currentUserId;

            return (
              <article
                key={person.id}
                className="p-5 bg-[#1B1B1B] border border-[#2C2C2C] hover:border-[#C47C4A]/45 rounded-2xl flex flex-col gap-4 transition-colors"
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`w-12 h-12 rounded-xl border font-serif font-semibold text-base flex items-center justify-center shrink-0 ${roleStyle.avatarBg}`}
                  >
                    {getInitials(person.name)}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded border ${roleStyle.badgeClass}`}
                      >
                        {roleStyle.label}
                        {isMe ? ' · You' : ''}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#D7B87B] tabular-nums">
                        <Award size={12} />
                        {person.earnedBadgesCount}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-[#F3EEE6] truncate">
                      {person.name}
                    </h3>
                    <p className="text-xs text-[#A8A29E] truncate">{person.headline}</p>
                  </div>
                </div>

                {(person.department || person.location) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#78716C] font-mono">
                    {person.department && <span className="truncate">{person.department}</span>}
                    {person.location && (
                      <span className="inline-flex items-center gap-1 truncate">
                        <MapPin size={11} />
                        {person.location}
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#262626] text-xs">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#78716C]">
                      {person.primaryMetricLabel}
                    </div>
                    <div className="font-mono font-semibold text-[#F3EEE6] tabular-nums mt-0.5 truncate">
                      {person.primaryMetricValue}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#78716C]">
                      {person.secondaryMetricLabel}
                    </div>
                    <div className="font-mono font-semibold text-[#D6D0C7] tabular-nums mt-0.5 truncate">
                      {person.secondaryMetricValue}
                    </div>
                  </div>
                </div>

                <div className="mt-auto pt-2 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[#78716C]">
                    <span
                      title={person.githubUrl ? 'GitHub linked' : 'No GitHub linked'}
                      className={person.githubUrl ? 'text-[#F3EEE6]' : 'opacity-35'}
                    >
                      <Github size={15} />
                    </span>
                    <span
                      title={person.linkedinUrl ? 'LinkedIn linked' : 'No LinkedIn linked'}
                      className={person.linkedinUrl ? 'text-[#D7B87B]' : 'opacity-35'}
                    >
                      <Linkedin size={15} />
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectProfile(person.id)}
                    className="text-xs font-semibold text-[#C47C4A] hover:text-[#D18958] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>View Profile</span>
                    <ArrowRight size={13} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
