import React, { useEffect, useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { userService, UserActivityItem, invalidateTutorStudentsCache } from '../../services/userService';
import type { User } from '../../types';
import {
  Search, Plus,
  ChevronLeft, ChevronRight, ArrowUpDown, UserCheck, Users,
  CheckSquare, Square, RefreshCw, History, LogIn, LogOut, Clock, X, Monitor,
  ChevronUp, ChevronDown, User as UserIcon, CheckCircle2, AlertCircle, AlertTriangle,
  MoreHorizontal
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { TablePagination } from '../../components/TablePagination';
import { AnimatedCounter } from '../../components/AnimatedCounter';
import { isTutorEligibleForStudent } from '../../utils/tutorCohortHelpers';
import { getDuplicateStudentBaseNameKeys, formatDisambiguatedStudentName } from '../../utils/studentFormatters';
import { GRADE_LEVEL_OPTIONS } from '../../config/academicConfig';

const USER_LIST_PAGE_SIZE = 25;

const ARAL_LEVEL_CODE_MAP: Record<string, { code: string; full: string }> = {
  basic: { code: 'BSC', full: 'Basic' },
  plus: { code: 'PLS', full: 'Plus' },
  summer: { code: 'SMR', full: 'Summer' },
};

const SUBJECT_CODE_MAP: Record<string, { code: string; full: string }> = {
  english: { code: 'ENG', full: 'English' },
  filipino: { code: 'FIL', full: 'Filipino' },
  science: { code: 'SCI', full: 'Science' },
  math: { code: 'MATH', full: 'Mathematics' },
  mathematics: { code: 'MATH', full: 'Mathematics' },
};

const toSubjectCode = (rawSubject: string): { code: string; full: string } => {
  const key = rawSubject.trim().toLowerCase();
  if (SUBJECT_CODE_MAP[key]) return SUBJECT_CODE_MAP[key];
  const full = rawSubject.trim()
    ? rawSubject.trim().charAt(0).toUpperCase() + rawSubject.trim().slice(1)
    : '—';
  return { code: full.slice(0, 4).toUpperCase(), full };
};

const formatCompactGradeDisplay = (rawGrade?: string | null): { short: string; full: string } => {
  if (!rawGrade || rawGrade === '—') return { short: '—', full: '—' };
  const parts = rawGrade
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const shortParts: string[] = [];
  const fullParts: string[] = [];
  parts.forEach((p) => {
    const match = p.match(/(\d{1,2})/);
    if (match) {
      if (!shortParts.includes(match[1])) shortParts.push(match[1]);
      const fullLabel = `Grade ${match[1]}`;
      if (!fullParts.includes(fullLabel)) fullParts.push(fullLabel);
    } else {
      if (!shortParts.includes(p)) shortParts.push(p);
      if (!fullParts.includes(p)) fullParts.push(p);
    }
  });
  return {
    short: shortParts.join(', ') || '—',
    full: fullParts.join(', ') || '—',
  };
};

const formatCompactSectionDisplay = (rawSection?: string | null): { short: string; full: string } => {
  if (!rawSection || rawSection === '—') return { short: '—', full: '—' };
  const parts = rawSection
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return { short: '—', full: '—' };
  const full = parts.join(', ');
  if (parts.length === 1) {
    const first = parts[0];
    const short = first.length > 10 ? `${first.slice(0, 9).trim()}…` : first;
    return { short, full };
  }
  const primary = parts[0].length > 8 ? `${parts[0].slice(0, 7).trim()}…` : parts[0];
  return { short: `${primary} +${parts.length - 1}`, full };
};

const formatNumericDateTime = (dateStr?: string | null, fallback?: string): string => {
  if (!dateStr) return fallback || '—';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return fallback || dateStr;
  return parsed.toLocaleString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

/* ─── ARAL Badge Helper (Compact code with full-label hover tooltip) ─── */
const getAralBadge = (level?: string | null) => {
  if (!level) {
    return (
      <span
        className="font-semibold text-gray-700 dark:text-slate-300 uppercase cursor-help"
        title="Basic"
      >
        BSC
      </span>
    );
  }
  const uniqueParts: string[] = [];
  level
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)
    .forEach((p) => {
      if (!uniqueParts.includes(p)) uniqueParts.push(p);
    });
  const mapped = uniqueParts.map((p) => ARAL_LEVEL_CODE_MAP[p] || { code: p.slice(0, 3).toUpperCase(), full: p.charAt(0).toUpperCase() + p.slice(1) });
  return (
    <span
      className="font-semibold text-gray-700 dark:text-slate-300 uppercase cursor-help"
      title={mapped.map((m) => m.full).join(', ')}
    >
      {mapped.map((m) => m.code).join(', ')}
    </span>
  );
};

/* ─── Subject Badge Helper (Compact code with full-label hover tooltip) ── */
const getSubjectBadge = (subject?: string | null, aralLevel?: string | null) => {
  const isPlus = (aralLevel || '').toLowerCase().includes('plus');
  if (!subject) {
    const fallback = isPlus ? SUBJECT_CODE_MAP.english : SUBJECT_CODE_MAP.filipino;
    return (
      <span
        className="font-semibold text-gray-700 dark:text-slate-300 uppercase cursor-help"
        title={fallback.full}
      >
        {fallback.code}
      </span>
    );
  }
  const parts = subject
    .split(',')
    .map((s) => {
      const trimmed = s.trim();
      if (trimmed.toLowerCase() === 'reading') {
        return isPlus ? 'English' : 'Filipino';
      }
      if (isPlus && trimmed.toLowerCase() === 'filipino') {
        return 'English';
      }
      return trimmed;
    })
    .filter(Boolean);
  const mapped = parts.map(toSubjectCode);
  return (
    <span
      className="font-semibold text-gray-700 dark:text-slate-300 uppercase cursor-help"
      title={mapped.map((m) => m.full).join(', ')}
    >
      {mapped.map((m) => m.code).join(', ')}
    </span>
  );
};

/* ─── Tutor Level Display Helper ─── */
const getTutorLevelDisplay = (tutor: User) => {
  const rawLevel = (tutor.aral_level || '').toLowerCase();
  const rawType = (tutor.tutor_type || '').toLowerCase();
  const handlesBasic = rawLevel.includes('basic') || rawType.includes('basic') || rawType === 'basic_plus' || (!rawLevel && !rawType);
  const handlesPlus = rawLevel.includes('plus') || rawType.includes('plus') || rawType === 'basic_plus';
  const handlesSummer = rawLevel.includes('summer') || rawType.includes('summer');

  if (handlesBasic && handlesPlus) return 'BASIC & PLUS';
  if (handlesSummer) return 'SUMMER';
  if (handlesPlus) return 'PLUS';
  return 'BASIC';
};

/* ─── Tutor Subject Display Helper (Compact code with hover tooltip) ─── */
const getTutorDisplaySubjects = (user: User) => {
  const rawSub = (user.subject || '').trim();
  const rawLevel = (user.aral_level || '').toLowerCase();
  const rawType = (user.tutor_type || '').toLowerCase();
  const isBasicPlus =
    (rawLevel.includes('basic') && rawLevel.includes('plus')) ||
    rawType === 'basic_plus' ||
    rawType === 'basic,plus';

  const subs: string[] = [];
  if (rawSub) {
    rawSub.split(',').forEach((s) => {
      const trimmed = s.trim();
      const norm = trimmed.toLowerCase() === 'reading' ? 'Filipino' : trimmed;
      if (norm && !subs.some((existing) => existing.toLowerCase() === norm.toLowerCase())) {
        subs.push(norm.charAt(0).toUpperCase() + norm.slice(1));
      }
    });
  }

  // If tutor is configured for both Basic and Plus levels, ensure both Filipino and English are present
  if (isBasicPlus) {
    if (!subs.some((s) => s.toLowerCase() === 'filipino')) subs.unshift('Filipino');
    if (!subs.some((s) => s.toLowerCase() === 'english')) {
      const filipinoIdx = subs.findIndex((s) => s.toLowerCase() === 'filipino');
      subs.splice(filipinoIdx + 1, 0, 'English');
    }
  }

  if (subs.length === 0) {
    subs.push(rawLevel.includes('plus') ? 'English' : 'Filipino');
  }

  const mapped = subs.map(toSubjectCode);
  return (
    <span
      className="font-semibold text-gray-700 dark:text-slate-300 uppercase cursor-help"
      title={mapped.map((m) => m.full).join(', ')}
    >
      {mapped.map((m) => m.code).join(', ')}
    </span>
  );
};

type AccountTab = 'student' | 'tutor' | 'principal' | 'admin' | 'superadmin' | 'archived';

const ARCHIVE_REASONS_BY_ROLE: Record<string, string[]> = {
  student: [
    'Transferred to Another School',
    'Dropped / Withdrawn',
    'Graduated / Completed ARAL Program',
    'Deceased',
    'Duplicate / Erroneous Record',
  ],
  tutor: [
    'Reassigned Out of ARAL Program',
    'Transferred to Another School',
    'Resigned / Separated from Service',
    'Retired',
    'Deceased',
    'Duplicate / Erroneous Record',
  ],
  principal: [
    'End of Term / Replaced as Principal',
    'Transferred / Reassigned to Another School',
    'Retired',
    'Resigned / Separated from Service',
    'Deceased',
    'Duplicate / Erroneous Record',
  ],
  admin: [
    'Reassigned / Change of Role',
    'Transferred to Another School',
    'Resigned / Separated from Service',
    'Retired',
    'Deceased',
    'Duplicate / Erroneous Record',
  ],
  superadmin: [
    'Reassigned / Change of Role',
    'Transferred to Another School',
    'Resigned / Separated from Service',
    'Retired',
    'Deceased',
    'Duplicate / Erroneous Record',
  ],
};

const getArchiveReasonsForUser = (target?: User | null): string[] => {
  if (!target) return ARCHIVE_REASONS_BY_ROLE.student;
  const key = target.is_superuser ? 'superadmin' : (target.role || 'student').toLowerCase();
  return ARCHIVE_REASONS_BY_ROLE[key] || ARCHIVE_REASONS_BY_ROLE.student;
};

const formatNumericDate = (dateStr?: string | null): string => {
  if (!dateStr) return '—';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  });
};

const getUserRoleDisplayLabel = (target: User): string => {
  if (target.is_superuser) return 'Super Admin';
  if (!target.role) return 'User';
  return target.role.charAt(0).toUpperCase() + target.role.slice(1);
};

export const cleanSectionName = (raw?: string | null): string => {
  if (!raw) return '';
  let s = raw.trim();
  // Strip any leading Grade prefixes repeatedly (e.g. "GRADE 8 - LANSONES", "Grade 8 – Lansones", "8 - Lansones")
  while (/^(?:GRADE\s*\d+|\d+)\s*[-–—:\s]\s*/i.test(s)) {
    s = s.replace(/^(?:GRADE\s*\d+|\d+)\s*[-–—:\s]\s*/i, '').trim();
  }
  // Strip leading and trailing dashes, colons, or whitespace
  s = s.replace(/^[-–—:\s]+|[-–—:\s]+$/g, '').trim();
  // If the remnant is just a grade tag like "GRADE 8" or purely numeric or placeholder dash, ignore it
  if (/^(?:GRADE\s*\d+|\d+)$/i.test(s) || s === '—') {
    return '';
  }
  return s.toUpperCase();
};

const getGradeAndSection = (gradeLevel?: string | null, fallbackSection?: string | null) => {
  const cleanFallback = cleanSectionName(fallbackSection);
  if (!gradeLevel) {
    return {
      grade: '—',
      section: cleanFallback || '—',
    };
  }

  const normalized = gradeLevel.replace(/[–—]/g, '-').trim();

  if (normalized.includes(' - ') || /GRADE\s*\d+\s*-\s*[A-Z]/i.test(normalized)) {
    const parts = normalized.split(/\s*-\s*/).map((p) => p.trim()).filter(Boolean);
    const gMatch = normalized.match(/GRADE\s*(\d+)/i) || normalized.match(/\b(\d{1,2})\b/);
    const g = gMatch ? gMatch[1] : parts[0].replace(/grade\s*/i, '').trim();
    const rawSection = parts.slice(1).join(' - ').trim();
    const cleanSec = cleanSectionName(rawSection) || cleanFallback || '—';
    return {
      grade: g || '—',
      section: cleanSec,
    };
  }

  const gMatch = normalized.match(/GRADE\s*(\d+)/i);
  if (gMatch) {
    return {
      grade: gMatch[1],
      section: cleanFallback || '—',
    };
  }

  const clean = normalized.replace(/grade\s*/i, '').trim();
  if (/^[a-zA-Z\s]+$/.test(clean)) {
    return {
      grade: '—',
      section: cleanSectionName(clean) || cleanFallback || '—',
    };
  }

  return {
    grade: clean || '—',
    section: cleanFallback || '—',
  };
};

const getTutorDisplayCohorts = (gradeLevel?: string | null, section?: string | null) => {
  const cleanFallback = cleanSectionName(section);
  if (!gradeLevel) {
    return {
      grade: '—',
      section: cleanFallback || '—',
    };
  }

  const raw = gradeLevel.trim();
  const grades: string[] = [];
  const sections: string[] = [];

  const commaChunks = raw.split(',').map((c) => c.trim()).filter(Boolean);

  commaChunks.forEach((chunk) => {
    const normalizedChunk = chunk.replace(/[–—]/g, '-').trim();
    if (normalizedChunk.includes('-')) {
      const parts = normalizedChunk.split(/\s*-\s*/).map((p) => p.trim()).filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i].toUpperCase();
        const gradeMatch = part.match(/GRADE\s*(\d+)/i) || part.match(/^(\d{1,2})$/);
        if (gradeMatch) {
          const gLabel = `Grade ${gradeMatch[1]}`;
          if (!grades.includes(gLabel)) grades.push(gLabel);
          if (i + 1 < parts.length) {
            const nextPart = parts[i + 1].toUpperCase();
            if (!nextPart.match(/GRADE\s*(\d+)/i) && !nextPart.match(/^(\d{1,2})$/)) {
              const sLabel = cleanSectionName(nextPart);
              if (sLabel && !sections.includes(sLabel)) sections.push(sLabel);
              i++;
            }
          }
        } else {
          const sLabel = cleanSectionName(part);
          if (sLabel && !sections.includes(sLabel)) {
            sections.push(sLabel);
          }
        }
      }
    } else {
      const part = normalizedChunk.toUpperCase();
      const gradeMatch = part.match(/GRADE\s*(\d+)/i) || part.match(/^(\d{1,2})$/);
      if (gradeMatch) {
        const gLabel = `Grade ${gradeMatch[1]}`;
        if (!grades.includes(gLabel)) grades.push(gLabel);
      } else {
        const sLabel = cleanSectionName(part);
        if (sLabel && !sections.includes(sLabel)) {
          sections.push(sLabel);
        }
      }
    }
  });

  if (sections.length === 0 && cleanFallback) {
    sections.push(cleanFallback);
  }

  if (grades.length === 0) {
    const allGradeMatches = Array.from(new Set(Array.from(raw.matchAll(/GRADE\s*(\d+)/gi)).map((m) => `Grade ${m[1]}`)));
    if (allGradeMatches.length > 0) {
      grades.push(...allGradeMatches);
    } else {
      const cleanG = raw.trim();
      const cleanUpper = cleanG.toUpperCase();
      if (!sections.includes(cleanUpper) && cleanSectionName(cleanG) !== cleanUpper) {
        grades.push(cleanG);
      }
    }
  }

  return {
    grade: grades.join(', ') || '—',
    section: sections.join(', ') || '—',
  };
};

export const UserList: React.FC = () => {
  const { user: currentUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const isSuperUser = Boolean(currentUser?.is_superuser);

  // Determine active tab from URL pathname
  const initialTab = useMemo<AccountTab>(() => {
    if (location.pathname.includes('/users/archived')) return 'archived';
    if (location.pathname.includes('/superadmins') && isSuperUser) return 'superadmin';
    if (location.pathname.includes('/admins') && isSuperUser) return 'admin';
    if (location.pathname.includes('/principals')) return 'principal';
    if (location.pathname.includes('/tutors')) return 'tutor';
    return 'student';
  }, [location.pathname, isSuperUser]);

  const [activeTab, setActiveTab] = useState<AccountTab>(initialTab);
  const [users, setUsers] = useState<User[]>([]);
  const [tutors, setTutors] = useState<User[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filter, Search, Sort & Pagination States
  const [search, setSearch] = useState('');
  const [assignedTutorFilter, setAssignedTutorFilter] = useState('');
  const [aralLevelFilter, setAralLevelFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [gradeLevelFilter, setGradeLevelFilter] = useState('');
  const [sectionFilter, setSectionFilter] = useState('');
  const [archivedRoleFilter, setArchivedRoleFilter] = useState('');
  const [ordering, setOrdering] = useState(initialTab === 'archived' ? '-archived_at' : 'last_name');
  const [page, setPage] = useState(1);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterContainerRef = useRef<HTMLDivElement>(null);

  // Three-dot (...) row action menu portal state
  const [actionMenu, setActionMenu] = useState<{
    user: User;
    top: number;
    right: number;
    openUpward: boolean;
  } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsFilterOpen(false);
    setActionMenu(null);
  }, [activeTab]);

  useEffect(() => {
    setActionMenu(null);
  }, [page]);

  useEffect(() => {
    if (!isFilterOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (filterContainerRef.current && !filterContainerRef.current.contains(e.target as Node)) {
        setIsFilterOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFilterOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isFilterOpen]);

  useEffect(() => {
    if (!actionMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (actionMenuRef.current && actionMenuRef.current.contains(target as Node)) return;
      if (target?.closest('[data-row-action-trigger="true"]')) return;
      setActionMenu(null);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActionMenu(null);
    };
    const handleScrollOrResize = () => setActionMenu(null);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [actionMenu]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (activeTab === 'archived') {
      if (archivedRoleFilter) count += 1;
      return count;
    }
    if (activeTab === 'student' && assignedTutorFilter) count += 1;
    if ((activeTab === 'student' || activeTab === 'tutor') && aralLevelFilter) count += 1;
    if ((activeTab === 'student' || activeTab === 'tutor') && subjectFilter) count += 1;
    if ((activeTab === 'student' || activeTab === 'tutor') && gradeLevelFilter) count += 1;
    if ((activeTab === 'student' || activeTab === 'tutor') && sectionFilter) count += 1;
    return count;
  }, [activeTab, assignedTutorFilter, aralLevelFilter, subjectFilter, gradeLevelFilter, sectionFilter, archivedRoleFilter]);

  const clearAllFilters = () => {
    setAssignedTutorFilter('');
    setAralLevelFilter('');
    setSubjectFilter('');
    setGradeLevelFilter('');
    setSectionFilter('');
    setArchivedRoleFilter('');
    setPage(1);
  };

  const getEditLink = (targetUser: User) => {
    if (currentUser?.is_superuser) {
      return `/superadmin/users/edit/${targetUser.id}`;
    }
    if (activeTab === 'student') return `/admin/students/edit/${targetUser.id}`;
    if (activeTab === 'tutor') return `/admin/tutors/edit/${targetUser.id}`;
    if (activeTab === 'admin') return `/admin/admins/edit/${targetUser.id}`;
    return `/admin/principals/edit/${targetUser.id}`;
  };

  const toggleActionMenu = (targetUser: User, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (actionMenu && actionMenu.user.id === targetUser.id) {
      setActionMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const openUpward = window.innerHeight - rect.bottom < 120;
    setActionMenu({
      user: targetUser,
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      right: Math.max(12, window.innerWidth - rect.right),
      openUpward,
    });
  };

  // Multi-select state for students (Bulk assign)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBulkDropdownOpen, setIsBulkDropdownOpen] = useState(false);
  const [isSubmittingBulk, setIsSubmittingBulk] = useState(false);
  const bulkButtonRef = useRef<HTMLButtonElement>(null);
  const bulkDropdownRef = useRef<HTMLDivElement>(null);
  const [dropdownPosition, setDropdownPosition] = useState<{ top: number; right: number } | null>(null);

  // Detect students in the visible list sharing identical First + Last names
  // so full Middle Names are always shown for disambiguation.
  const duplicateStudentBaseNames = useMemo(
    () => (activeTab === 'student' ? getDuplicateStudentBaseNameKeys(users) : new Set<string>()),
    [activeTab, users]
  );

  // Selected student user objects from active user list
  const selectedStudents = useMemo(() => {
    if (selectedIds.length === 0) return [];
    return users.filter((u) => selectedIds.includes(u.id));
  }, [users, selectedIds]);

  // Filter tutors eligible to teach ALL currently selected students
  const eligibleTutors = useMemo(() => {
    if (selectedStudents.length === 0) return tutors;
    return tutors.filter((tutor) =>
      selectedStudents.every((student) => {
        const { grade, section } = getGradeAndSection(student.grade_level, (student as any).section);
        return isTutorEligibleForStudent(tutor, {
          grade: grade !== '—' ? grade : student.grade_level,
          section: section !== '—' ? section : (student as any).section,
          aral_level: student.aral_level,
          subject: student.subject,
        });
      })
    );
  }, [tutors, selectedStudents]);

  const toggleBulkDropdown = () => {
    if (!isBulkDropdownOpen && bulkButtonRef.current) {
      const rect = bulkButtonRef.current.getBoundingClientRect();
      setDropdownPosition({
        top: rect.bottom + 4,
        right: Math.max(12, window.innerWidth - rect.right),
      });
    }
    setIsBulkDropdownOpen((prev) => !prev);
  };

  // User Activity History Modal State
  const [activityModalUser, setActivityModalUser] = useState<User | null>(null);
  const [userActivities, setUserActivities] = useState<UserActivityItem[]>([]);
  const [isLoadingActivities, setIsLoadingActivities] = useState(false);
  // Floating Toast Notification
  const [toastNotification, setToastNotification] = useState<{
    show: boolean;
    type: 'success' | 'error';
    title: string;
    message: string;
  }>({
    show: false,
    type: 'success',
    title: '',
    message: '',
  });

  useEffect(() => {
    if (!toastNotification.show) return;
    const timer = setTimeout(() => {
      setToastNotification((prev) => ({ ...prev, show: false }));
    }, 4500);
    return () => clearTimeout(timer);
  }, [toastNotification.show]);

  // Reposition dropdown on scroll or resize while open
  useEffect(() => {
    if (!isBulkDropdownOpen) return;
    const updatePosition = () => {
      if (bulkButtonRef.current) {
        const rect = bulkButtonRef.current.getBoundingClientRect();
        setDropdownPosition({
          top: rect.bottom + 4,
          right: Math.max(12, window.innerWidth - rect.right),
        });
      }
    };
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isBulkDropdownOpen]);

  // Click outside to close bulk assign dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        bulkDropdownRef.current &&
        !bulkDropdownRef.current.contains(target) &&
        bulkButtonRef.current &&
        !bulkButtonRef.current.contains(target)
      ) {
        setIsBulkDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Catch toast notifications passed from navigation state (e.g., from CreateUser or EditUser)
  useEffect(() => {
    if (location.state?.toastNotification) {
      setToastNotification({
        show: true,
        type: location.state.toastNotification.type || 'success',
        title: location.state.toastNotification.title || 'Success',
        message: location.state.toastNotification.message || '',
      });
      // Clear navigation state so browser refresh does not re-trigger toast
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  // Sync active role directory with sidebar route & reset per-role filters cleanly
  useEffect(() => {
    let nextTab: AccountTab = 'student';
    if (location.pathname.includes('/users/archived')) {
      nextTab = 'archived';
    } else if (location.pathname.includes('/superadmins')) {
      if (isSuperUser) {
        nextTab = 'superadmin';
      } else {
        navigate('/admin/students', { replace: true });
        return;
      }
    } else if (location.pathname.includes('/admins')) {
      if (isSuperUser) {
        nextTab = 'admin';
      } else {
        navigate('/admin/students', { replace: true });
        return;
      }
    } else if (location.pathname.includes('/principals')) {
      nextTab = 'principal';
    } else if (location.pathname.includes('/tutors')) {
      nextTab = 'tutor';
    } else {
      nextTab = 'student';
    }

    if (nextTab !== activeTab) {
      const nextOrdering = nextTab === 'archived' ? '-archived_at' : 'last_name';
      const nextCacheKey = [nextTab, '', '', '', '', '', '', '', '', nextOrdering, 1].join('|');
      const cached = usersCacheRef.current[nextCacheKey];
      if (cached) {
        setUsers(cached.results);
        setTotalCount(cached.count);
        setIsLoading(false);
      } else {
        setUsers([]);
        setTotalCount(0);
        setIsLoading(true);
      }
      setActiveTab(nextTab);
      setOrdering(nextOrdering);
      setPage(1);
      setSearch('');
      setAssignedTutorFilter('');
      setAralLevelFilter('');
      setSubjectFilter('');
      setGradeLevelFilter('');
      setSectionFilter('');
      setArchivedRoleFilter('');
      setSelectedIds([]);
    }
  }, [location.pathname, isSuperUser, navigate, activeTab]);

  const availableTabs = useMemo<{ id: AccountTab; label: string; shortLabel?: string }[]>(() => {
    const tabs: { id: AccountTab; label: string; shortLabel?: string }[] = [
      { id: 'student', label: 'STUDENTS' },
      { id: 'tutor', label: 'TUTORS' },
      { id: 'principal', label: 'PRINCIPALS' },
    ];
    if (isSuperUser) {
      tabs.push({ id: 'admin', label: 'ADMINS' });
      tabs.push({ id: 'superadmin', label: 'SUPER ADMINS', shortLabel: 'SUPERADMIN' });
    }
    return tabs;
  }, [isSuperUser]);

  const fetchRequestId = useRef(0);
  const usersCacheRef = useRef<Record<string, { results: User[]; count: number }>>({});

  const fetchUsers = async () => {
    const currentRequestId = ++fetchRequestId.current;
    const cacheKey = [
      activeTab,
      search,
      activeTab === 'student' ? assignedTutorFilter : '',
      activeTab === 'student' || activeTab === 'tutor' ? aralLevelFilter : '',
      activeTab === 'student' || activeTab === 'tutor' ? subjectFilter : '',
      gradeLevelFilter,
      sectionFilter,
      activeTab === 'archived' ? archivedRoleFilter : '',
      ordering,
      page,
    ].join('|');

    const cached = usersCacheRef.current[cacheKey];
    if (cached) {
      setUsers(cached.results);
      setTotalCount(cached.count);
      setSelectedIds([]);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }
    setError(null);
    try {
      const data = await userService.getUsers({
        search: search || undefined,
        role: activeTab === 'archived' ? (archivedRoleFilter || undefined) : activeTab,
        archived: activeTab === 'archived' ? true : undefined,
        assigned_tutor: activeTab === 'student' ? (assignedTutorFilter || undefined) : undefined,
        aral_level: (activeTab === 'student' || activeTab === 'tutor') ? (aralLevelFilter || undefined) : undefined,
        subject: (activeTab === 'student' || activeTab === 'tutor') ? (subjectFilter || undefined) : undefined,
        grade_level: activeTab !== 'archived' ? (gradeLevelFilter || undefined) : undefined,
        section: activeTab !== 'archived' ? (sectionFilter || undefined) : undefined,
        ordering,
        page,
        page_size: USER_LIST_PAGE_SIZE,
      });
      usersCacheRef.current[cacheKey] = { results: data.results, count: data.count };
      if (currentRequestId === fetchRequestId.current) {
        setUsers(data.results);
        setTotalCount(data.count);
        setSelectedIds([]);
      }
    } catch (err) {
      if (currentRequestId === fetchRequestId.current && !cached) {
        console.error(err);
        setError('Failed to fetch user directory.');
      }
    } finally {
      if (currentRequestId === fetchRequestId.current) {
        setIsLoading(false);
      }
    }
  };

  const fetchTutorsList = async () => {
    try {
      const list = await userService.getTutors();
      const sorted = Array.isArray(list)
        ? [...list].sort((a, b) => {
            const nameA = a.full_name || `${a.first_name || ''} ${a.last_name || ''}`.trim() || a.username;
            const nameB = b.full_name || `${b.first_name || ''} ${b.last_name || ''}`.trim() || b.username;
            return nameA.localeCompare(nameB);
          })
        : [];
      setTutors(sorted);
    } catch (err) {
      console.error('Failed to fetch tutors list', err);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, [activeTab, assignedTutorFilter, aralLevelFilter, subjectFilter, gradeLevelFilter, sectionFilter, archivedRoleFilter, ordering, page, search]);

  useEffect(() => {
    fetchTutorsList();
  }, []);

  useEffect(() => {
    const prefetchTabs = async () => {
      await Promise.allSettled(
        availableTabs
          .filter((tab) => tab.id !== activeTab)
          .map(async (tab) => {
            const cacheKey = [tab.id, '', '', '', '', '', '', '', 'last_name', 1].join('|');
            if (usersCacheRef.current[cacheKey]) return;
            try {
              const data = await userService.getUsers({
                role: tab.id,
                ordering: 'last_name',
                page: 1,
                page_size: USER_LIST_PAGE_SIZE,
              });
              usersCacheRef.current[cacheKey] = { results: data.results, count: data.count };
            } catch {
              // Silent background prefetch failure
            }
          })
      );
    };
    prefetchTabs();
  }, [availableTabs]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchUsers();
  };

const ROOT_SUPERADMIN_EMAIL = 'lro2023-4992-68567@bicol-u.edu.ph';
const ROOT_SUPERADMIN_EMAILS = [
  'lro2023-4992-68567@bicol-u.edu.ph',
  'ro2023-4992-68567@bicol-u.edu.ph',
];

const isRootSuperAdmin = (target?: Partial<User> | null): boolean => {
  if (!target?.email) return false;
  return ROOT_SUPERADMIN_EMAILS.includes(target.email.trim().toLowerCase());
};

const isSelfUser = (target?: Partial<User> | null, current?: Partial<User> | null): boolean => {
  if (!target || !current) return false;
  if (target.id && current.id && String(target.id) === String(current.id)) return true;
  if (target.email && current.email && target.email.trim().toLowerCase() === current.email.trim().toLowerCase()) return true;
  return false;
};

  const [archiveModalUser, setArchiveModalUser] = useState<User | null>(null);
  const [archiveReason, setArchiveReason] = useState('');
  const [isArchiving, setIsArchiving] = useState(false);

  const [restoreModalUser, setRestoreModalUser] = useState<User | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  const handleArchiveClick = (targetUser: User) => {
    if (isRootSuperAdmin(targetUser)) {
      setToastNotification({
        show: true,
        type: 'error',
        title: 'Action Protected',
        message: `The Primary Root SuperAdmin account (${ROOT_SUPERADMIN_EMAIL}) is protected and cannot be archived.`,
      });
      return;
    }
    if (isSelfUser(targetUser, currentUser)) {
      setToastNotification({
        show: true,
        type: 'error',
        title: 'Action Not Allowed',
        message: 'You cannot archive your own account.',
      });
      return;
    }
    setArchiveReason('');
    setArchiveModalUser(targetUser);
  };

  const confirmArchive = async () => {
    if (!archiveModalUser || !archiveReason) return;
    setIsArchiving(true);
    try {
      await userService.archiveUser(archiveModalUser.id, archiveReason);
      if (archiveModalUser.role === 'student') {
        invalidateTutorStudentsCache(archiveModalUser.assigned_tutor || undefined);
      }
      usersCacheRef.current = {};
      fetchUsers();
      setToastNotification({
        show: true,
        type: 'success',
        title: 'Account Archived',
        message: `Account moved to Archived Users (${archiveReason}).`,
      });
      setArchiveModalUser(null);
      setArchiveReason('');
    } catch (err: any) {
      console.error(err);
      const detailMsg = err?.response?.data?.detail || 'Failed to archive account.';
      setToastNotification({
        show: true,
        type: 'error',
        title: 'Archive Failed',
        message: detailMsg,
      });
    } finally {
      setIsArchiving(false);
    }
  };

  const confirmRestore = async () => {
    if (!restoreModalUser) return;
    setIsRestoring(true);
    try {
      await userService.restoreUser(restoreModalUser.id);
      if (restoreModalUser.role === 'student') {
        invalidateTutorStudentsCache(restoreModalUser.assigned_tutor || undefined);
      }
      usersCacheRef.current = {};
      fetchUsers();
      setToastNotification({
        show: true,
        type: 'success',
        title: 'Account Restored',
        message: 'Account has been restored to active User Management.',
      });
      setRestoreModalUser(null);
    } catch (err: any) {
      console.error(err);
      const detailMsg = err?.response?.data?.detail || 'Failed to restore account.';
      setToastNotification({
        show: true,
        type: 'error',
        title: 'Restore Failed',
        message: detailMsg,
      });
    } finally {
      setIsRestoring(false);
    }
  };

  const handleSort = (field: string) => {
    if (ordering === field) {
      setOrdering(`-${field}`);
    } else {
      setOrdering(field);
    }
    setPage(1);
  };

  // Dynamic sections extraction strictly from existing system data (no pre-filled mock values)
  const [knownSections, setKnownSections] = useState<string[]>([]);

  // Fetch sections that actually exist in the system from the backend
  useEffect(() => {
    if (activeTab !== 'student' && activeTab !== 'tutor') return;
    let isMounted = true;
    userService.getExistingSections(gradeLevelFilter).then((apiSections) => {
      if (!isMounted) return;
      const sorted = Array.isArray(apiSections)
        ? Array.from(new Set(apiSections.map(cleanSectionName).filter(Boolean))).sort((a, b) => a.localeCompare(b))
        : [];
      setKnownSections((prev) => {
        const combined = new Set([...sorted, ...prev]);
        return Array.from(combined).sort((a, b) => a.localeCompare(b));
      });
      if (sectionFilter && sorted.length > 0 && !sorted.includes(cleanSectionName(sectionFilter))) {
        setSectionFilter('');
      }
    });
    return () => { isMounted = false; };
  }, [gradeLevelFilter, activeTab]);

  useEffect(() => {
    if (!users || users.length === 0) return;
    setKnownSections((prev) => {
      const nextSet = new Set(prev);
      users.forEach((u) => {
        const sec = activeTab === 'tutor'
          ? getTutorDisplayCohorts(u.grade_level, u.section).section
          : getGradeAndSection(u.grade_level, u.section).section;
        if (sec && sec !== '—') {
          sec.split(',').forEach((s) => {
            const cleaned = cleanSectionName(s);
            if (cleaned && cleaned !== '—') nextSet.add(cleaned);
          });
        }
      });
      return Array.from(nextSet).sort((a, b) => a.localeCompare(b));
    });
  }, [users, activeTab]);

  // Client-side filtering wrapper for seamless real-time response
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (activeTab === 'student' && u.role !== 'student') return false;
      if (activeTab === 'tutor' && u.role !== 'tutor') return false;
      if (activeTab === 'principal' && u.role !== 'principal') return false;
      if (activeTab === 'admin' && (u.role !== 'admin' || u.is_superuser)) return false;
      if (activeTab === 'superadmin' && !u.is_superuser && String(u.role) !== 'superadmin') return false;
      if (activeTab === 'student') {
        if (subjectFilter) {
          const s = (u.subject || '').toLowerCase();
          const aral = (u.aral_level || '').toLowerCase();
          const target = subjectFilter.toLowerCase();
          const matches =
            target === 'filipino'
              ? s === 'filipino' || s === 'reading' || aral === 'basic'
              : target === 'english'
              ? s === 'english' || aral === 'plus'
              : s === target;
          if (!matches) return false;
        }
        if (gradeLevelFilter) {
          const { grade } = getGradeAndSection(u.grade_level, u.section);
          const gTarget = gradeLevelFilter.replace(/grade\s*/i, '').trim();
          if (grade !== gTarget) return false;
        }
        if (sectionFilter) {
          const { section } = getGradeAndSection(u.grade_level, u.section);
          const target = cleanSectionName(sectionFilter);
          if (cleanSectionName(section) !== target) return false;
        }
      } else if (activeTab === 'tutor') {
        if (aralLevelFilter) {
          const aral = (u.aral_level || '').toLowerCase();
          const tType = (u.tutor_type || '').toLowerCase();
          const target = aralLevelFilter.toLowerCase();
          if (!aral.includes(target) && !tType.includes(target)) return false;
        }
        if (subjectFilter) {
          const s = (u.subject || '').toLowerCase();
          const aral = (u.aral_level || '').toLowerCase();
          const target = subjectFilter.toLowerCase();
          const matches =
            target === 'filipino'
              ? s.includes('filipino') || s.includes('reading') || aral.includes('basic')
              : target === 'english'
              ? s.includes('english') || aral.includes('plus')
              : s.includes(target);
          if (!matches) return false;
        }
        if (gradeLevelFilter) {
          const { grade } = getTutorDisplayCohorts(u.grade_level, u.section);
          const gTarget = gradeLevelFilter.replace(/grade\s*/i, '').trim();
          const gradeTokens = grade.split(',').map((g) => g.replace(/grade\s*/i, '').trim());
          if (!gradeTokens.includes(gTarget)) return false;
        }
        if (sectionFilter) {
          const { section } = getTutorDisplayCohorts(u.grade_level, u.section);
          const target = cleanSectionName(sectionFilter);
          const secTokens = section.split(',').map(cleanSectionName);
          if (!secTokens.includes(target)) return false;
        }
      }
      return true;
    });
  }, [users, activeTab, subjectFilter, gradeLevelFilter, sectionFilter, aralLevelFilter]);

  const sortedAndFilteredUsers = useMemo(() => {
    const list = [...filteredUsers];
    if (!ordering) return list;

    const isDesc = ordering.startsWith('-');
    const field = isDesc ? ordering.slice(1) : ordering;

    const extractGradeNum = (gradeStr?: string | null) => {
      if (!gradeStr) return 0;
      const match = gradeStr.match(/\d+/);
      return match ? parseInt(match[0], 10) : 0;
    };

    const getSectionStr = (u: User) => {
      if (u.role === 'tutor') {
        return cleanSectionName(getTutorDisplayCohorts(u.grade_level, (u as any).section).section);
      }
      return cleanSectionName(getGradeAndSection(u.grade_level, (u as any).section).section);
    };

    return list.sort((a, b) => {
      let comparison = 0;

      if (field === 'grade_level') {
        const gradeA = a.role === 'tutor'
          ? extractGradeNum(getTutorDisplayCohorts(a.grade_level, (a as any).section).grade)
          : extractGradeNum(getGradeAndSection(a.grade_level).grade);
        const gradeB = b.role === 'tutor'
          ? extractGradeNum(getTutorDisplayCohorts(b.grade_level, (b as any).section).grade)
          : extractGradeNum(getGradeAndSection(b.grade_level).grade);
        comparison = gradeA - gradeB;
      } else if (field === 'section') {
        const secA = getSectionStr(a);
        const secB = getSectionStr(b);
        comparison = secA.localeCompare(secB);
      } else if (field === 'last_name' || field === 'first_name' || field === 'name') {
        const nameA = (a.full_name || `${a.last_name} ${a.first_name}`).toUpperCase();
        const nameB = (b.full_name || `${b.last_name} ${b.first_name}`).toUpperCase();
        comparison = nameA.localeCompare(nameB);
      } else if (field === 'assigned_tutor') {
        const tutA = (a.assigned_tutor_name || '').toUpperCase();
        const tutB = (b.assigned_tutor_name || '').toUpperCase();
        comparison = tutA.localeCompare(tutB);
      } else if (field === 'aral_level') {
        const aralOrder: Record<string, number> = { basic: 1, plus: 2, 'basic,plus': 2.5, summer: 3 };
        const lvlA = aralOrder[(a.aral_level || '').toLowerCase()] || 99;
        const lvlB = aralOrder[(b.aral_level || '').toLowerCase()] || 99;
        comparison = lvlA - lvlB;
      } else if (field === 'subject') {
        comparison = (a.subject || '').localeCompare(b.subject || '');
      } else if (field === 'lrn') {
        comparison = (a.lrn || '').localeCompare(b.lrn || '', undefined, { numeric: true });
      } else if (field === 'parent_guardian_name') {
        comparison = (a.parent_guardian_name || '').localeCompare(b.parent_guardian_name || '');
      } else if (field === 'contact_number') {
        comparison = (a.contact_number || '').localeCompare(b.contact_number || '');
      } else if (field === 'email') {
        comparison = (a.email || '').localeCompare(b.email || '');
      } else {
        const valA = String((a as any)[field] ?? '').toUpperCase();
        const valB = String((b as any)[field] ?? '').toUpperCase();
        comparison = valA.localeCompare(valB, undefined, { numeric: true });
      }

      if (comparison === 0) {
        const nameA = (a.full_name || `${a.last_name} ${a.first_name}`).toUpperCase();
        const nameB = (b.full_name || `${b.last_name} ${b.first_name}`).toUpperCase();
        comparison = nameA.localeCompare(nameB);
      }

      return isDesc ? -comparison : comparison;
    });
  }, [filteredUsers, ordering]);

  // Multi-select handlers for students
  const toggleSelectAll = () => {
    const studentUserIds = sortedAndFilteredUsers.filter((u) => u.role === 'student').map((u) => u.id);
    if (selectedIds.length === studentUserIds.length && studentUserIds.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(studentUserIds);
    }
  };

  const toggleSelectRow = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((i) => i !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const handleBulkAssignDirect = async (tutorId: string) => {
    if (!selectedIds.length) return;
    setIsSubmittingBulk(true);
    setIsBulkDropdownOpen(false);
    try {
      const tutorIdToPass = tutorId === 'tba' ? null : tutorId;
      const res = await userService.bulkAssignTutor(selectedIds, tutorIdToPass);
      setSelectedIds([]);
      usersCacheRef.current = {};
      fetchUsers();
      setToastNotification({
        show: true,
        type: 'success',
        title: 'Tutor Assigned Successfully',
        message: res.detail || `Successfully assigned ${selectedIds.length} student(s).`,
      });
    } catch (err: any) {
      console.error(err);
      const data = err?.response?.data;
      let detailMsg = 'Failed to perform bulk tutor assignment.';
      if (typeof data === 'string') {
        detailMsg = data;
      } else if (data?.detail && typeof data.detail === 'string') {
        detailMsg = data.detail;
      } else if (data?.error && typeof data.error === 'string') {
        detailMsg = data.error;
      } else if (data?.message && typeof data.message === 'string') {
        detailMsg = data.message;
      } else if (data?.tutor_id) {
        detailMsg = Array.isArray(data.tutor_id) ? data.tutor_id[0] : String(data.tutor_id);
      } else if (data?.student_ids) {
        detailMsg = Array.isArray(data.student_ids) ? data.student_ids[0] : String(data.student_ids);
      } else if (data && typeof data === 'object') {
        const firstVal = Object.values(data)[0];
        if (Array.isArray(firstVal) && firstVal.length > 0) {
          detailMsg = String(firstVal[0]);
        } else if (firstVal && typeof firstVal === 'string') {
          detailMsg = String(firstVal);
        }
      }
      setToastNotification({
        show: true,
        type: 'error',
        title: 'Assignment Failed',
        message: detailMsg,
      });
    } finally {
      setIsSubmittingBulk(false);
    }
  };

  // Activity History Modal
  const openActivityModal = async (targetUser: User) => {
    setActivityModalUser(targetUser);
    setIsLoadingActivities(true);
    try {
      const data = await userService.getUserActivity(targetUser.id);
      setUserActivities(data.activities);
    } catch (err) {
      console.error('Failed to load activity logs', err);
      setUserActivities([]);
    } finally {
      setIsLoadingActivities(false);
    }
  };

  const SortableHeader: React.FC<{
    label: string;
    field: string;
    align?: 'left' | 'center' | 'right';
    className?: string;
  }> = ({
    label,
    field,
    align = 'left',
    className = '',
  }) => {
    const isActive = ordering === field || ordering === `-${field}`;
    const isAscending = ordering === field;

    return (
      <button
        type="button"
        onClick={() => handleSort(field)}
        className={`inline-flex items-center gap-1 whitespace-nowrap text-${align} transition-colors hover:text-gray-900 dark:hover:text-slate-100 select-none text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide ${
          isActive ? 'text-[var(--brand)] font-extrabold' : 'text-gray-600 dark:text-slate-300'
        } cursor-pointer ${className}`}
        aria-label={`Sort by ${label}`}
      >
        <span className="whitespace-nowrap">{label}</span>
        {isActive ? (
          isAscending ? (
            <ChevronUp className="w-3 h-3 shrink-0" />
          ) : (
            <ChevronDown className="w-3 h-3 shrink-0" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
        )}
      </button>
    );
  };

  const getCreateLink = () => {
    if (currentUser?.is_superuser) {
      return `/superadmin/users/create?role=${activeTab}`;
    }
    if (activeTab === 'student') return '/admin/students/create?role=student';
    if (activeTab === 'tutor') return '/admin/tutors/create?role=tutor';
    if (activeTab === 'principal') return '/admin/principals/create?role=principal';
    return '/admin/tutors/create?role=tutor';
  };

  const getCreateLabel = () => {
    if (activeTab === 'student') return 'Enroll Student';
    if (activeTab === 'tutor') return 'Add Tutor';
    if (activeTab === 'principal') return 'Add Principal';
    if (activeTab === 'admin') return 'Add Admin';
    if (activeTab === 'superadmin') return 'Add Super Admin';
    return 'Add User';
  };

  const getSearchPlaceholder = () => {
    if (activeTab === 'archived') return 'Search archived name, LRN, email...';
    if (activeTab === 'student') return 'Search student, LRN...';
    if (activeTab === 'tutor') return 'Search tutor, email...';
    if (activeTab === 'principal') return 'Search principal, email...';
    if (activeTab === 'admin') return 'Search admin, email...';
    if (activeTab === 'superadmin') return 'Search super admin, email...';
    return 'Search name, email...';
  };

  return (
    <div className="space-y-4 sm:space-y-5" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
      {/* ── Main Integrated Directory Table Card ──────────────────────── */}
      <div className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] relative shadow-sm">
        <div key={activeTab} className="tab-panel-enter">
        {/* Table Toolbar (Single Top Row: Title + Filter Popover + Search + Primary Action) */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 px-3 sm:px-3.5 py-2 border-b border-gray-100 dark:border-[#1A1A1A] overflow-visible">
          {/* Left: Title & Counter */}
          <div className="shrink-0 flex items-center justify-between lg:justify-start gap-2">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-gray-900 dark:text-slate-100 text-xs sm:text-sm uppercase tracking-tight whitespace-nowrap">
                {activeTab === 'archived'
                  ? 'ARCHIVED USERS'
                  : activeTab === 'student'
                    ? 'STUDENTS DIRECTORY'
                    : activeTab === 'tutor'
                      ? 'TUTORS DIRECTORY'
                      : activeTab === 'principal'
                        ? 'PRINCIPALS DIRECTORY'
                        : activeTab === 'admin'
                          ? 'ADMINS DIRECTORY'
                          : activeTab === 'superadmin'
                            ? 'SUPER ADMINS DIRECTORY'
                            : 'USER DIRECTORY'}
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-[#1A1A1A] text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-[#262626] whitespace-nowrap">
                <AnimatedCounter value={totalCount} /> {totalCount === 1 ? 'user' : 'users'}
              </span>
            </div>
          </div>

          {/* Right: Single Row — Filter Button + Search + Enroll/Assign Action */}
          <div className="flex flex-wrap sm:flex-nowrap items-center sm:justify-start lg:justify-end gap-2 w-full lg:w-auto min-w-0">
            {/* Consolidated Filter Button & Popover (Student, Tutor & Archived Views) */}
            {(activeTab === 'student' || activeTab === 'tutor' || activeTab === 'archived') && (
              <div ref={filterContainerRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setIsFilterOpen((prev) => !prev)}
                  aria-expanded={isFilterOpen}
                  aria-haspopup="true"
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                    activeFilterCount > 0 || isFilterOpen
                      ? 'border-[var(--brand)] bg-[var(--brand)]/10 text-[var(--brand)] dark:border-blue-500/60 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-gray-200 bg-gray-50 text-gray-700 hover:border-gray-300 hover:bg-gray-100 dark:border-[#222222] dark:bg-[#161616] dark:text-slate-200 dark:hover:border-[#2E2E2E] dark:hover:bg-[#1C1C1C]'
                  }`}
                >
                  <span>Filter</span>
                  {activeFilterCount > 0 && (
                    <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[10px] font-extrabold text-white">
                      {activeFilterCount}
                    </span>
                  )}
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${isFilterOpen ? 'rotate-180' : ''}`} />
                </button>

                {isFilterOpen && (
                  <div className="absolute left-0 sm:left-auto sm:right-0 top-full z-50 mt-1.5 w-72 sm:w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-gray-200 dark:border-[#222222] bg-white dark:bg-[#111111] shadow-xl p-3.5 space-y-3 animate-in fade-in zoom-in-95 duration-100">
                    <div className="flex items-center justify-between border-b border-gray-100 dark:border-[#1E1E1E] pb-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-gray-700 dark:text-slate-200">
                        Filter {activeTab === 'archived' ? 'Archived Users' : activeTab === 'student' ? 'Students' : 'Tutors'}
                      </span>
                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={clearAllFilters}
                          className="text-[11px] font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                        >
                          Clear all
                        </button>
                      )}
                    </div>

                    {activeTab === 'archived' ? (
                      <div className="space-y-1">
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                          Role
                        </label>
                        <select
                          value={archivedRoleFilter}
                          onChange={(e) => {
                            setArchivedRoleFilter(e.target.value);
                            setPage(1);
                          }}
                          className="h-8 w-full rounded-md border border-gray-200 dark:border-[#262626] bg-gray-50 dark:bg-[#161616] px-2.5 text-xs font-medium text-gray-800 dark:text-slate-200 focus:border-[var(--brand)] focus:outline-none"
                        >
                          <option value="">All Roles</option>
                          <option value="student">Students</option>
                          <option value="tutor">Tutors</option>
                          <option value="principal">Principals</option>
                          {isSuperUser && <option value="admin">Admins</option>}
                          {isSuperUser && <option value="superadmin">Super Admins</option>}
                        </select>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {activeTab === 'student' && (
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                              Assigned Tutor
                            </label>
                            <select
                              value={assignedTutorFilter}
                              onChange={(e) => {
                                setAssignedTutorFilter(e.target.value);
                                setPage(1);
                              }}
                              className="h-8 w-full rounded-md border border-gray-200 dark:border-[#262626] bg-gray-50 dark:bg-[#161616] px-2.5 text-xs font-medium text-gray-800 dark:text-slate-200 focus:border-[var(--brand)] focus:outline-none"
                            >
                              <option value="">All Tutors</option>
                              <option value="none">TBA (Unassigned)</option>
                              {tutors.map((t) => (
                                <option key={t.id} value={String(t.id)}>
                                  {t.full_name || `${t.first_name} ${t.last_name}`}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                              ARAL Level
                            </label>
                            <select
                              value={aralLevelFilter}
                              onChange={(e) => {
                                setAralLevelFilter(e.target.value);
                                setPage(1);
                              }}
                              className="h-8 w-full rounded-md border border-gray-200 dark:border-[#262626] bg-gray-50 dark:bg-[#161616] px-2 text-xs font-medium text-gray-800 dark:text-slate-200 focus:border-[var(--brand)] focus:outline-none"
                            >
                              <option value="">All Levels</option>
                              <option value="basic">Basic (BSC)</option>
                              <option value="plus">Plus (PLS)</option>
                              <option value="summer">Summer (SMR)</option>
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                              Subject
                            </label>
                            <select
                              value={subjectFilter}
                              onChange={(e) => {
                                setSubjectFilter(e.target.value);
                                setPage(1);
                              }}
                              className="h-8 w-full rounded-md border border-gray-200 dark:border-[#262626] bg-gray-50 dark:bg-[#161616] px-2 text-xs font-medium text-gray-800 dark:text-slate-200 focus:border-[var(--brand)] focus:outline-none"
                            >
                              <option value="">All Subjects</option>
                              <option value="Filipino">Filipino (FIL)</option>
                              <option value="English">English (ENG)</option>
                              <option value="Science">Science (SCI)</option>
                              <option value="Math">Mathematics (MATH)</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                              Grade Level
                            </label>
                            <select
                              value={gradeLevelFilter}
                              onChange={(e) => {
                                setGradeLevelFilter(e.target.value);
                                setPage(1);
                              }}
                              className="h-8 w-full rounded-md border border-gray-200 dark:border-[#262626] bg-gray-50 dark:bg-[#161616] px-2 text-xs font-medium text-gray-800 dark:text-slate-200 focus:border-[var(--brand)] focus:outline-none"
                            >
                              <option value="">All Grades</option>
                              {GRADE_LEVEL_OPTIONS.map((g) => (
                                <option key={g} value={g.replace(/\D/g, '')}>
                                  {g}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                              Section
                            </label>
                            <select
                              value={sectionFilter}
                              onChange={(e) => {
                                setSectionFilter(e.target.value);
                                setPage(1);
                              }}
                              className="h-8 w-full rounded-md border border-gray-200 dark:border-[#262626] bg-gray-50 dark:bg-[#161616] px-2 text-xs font-medium text-gray-800 dark:text-slate-200 focus:border-[var(--brand)] focus:outline-none"
                            >
                              <option value="">All Sections</option>
                              {knownSections.map((sec) => (
                                <option key={sec} value={sec}>
                                  {sec.toUpperCase()}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end pt-2 border-t border-gray-100 dark:border-[#1E1E1E]">
                      <button
                        type="button"
                        onClick={() => setIsFilterOpen(false)}
                        className="px-3 py-1 rounded-md bg-[var(--brand)] hover:bg-[var(--brand-dark)] text-white text-[11px] font-bold cursor-pointer transition"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Search Input Bar */}
            <form onSubmit={handleSearchSubmit} className="relative flex flex-1 sm:flex-none sm:w-52 md:w-60 items-center min-w-[160px]">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-gray-400" />
              <input
                type="search"
                placeholder={getSearchPlaceholder()}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search users"
                className="h-8 w-full rounded-md border border-gray-200 dark:border-[#222222] bg-gray-50 dark:bg-[#161616] pl-8 pr-2.5 text-[11px] font-semibold text-gray-700 dark:text-slate-200 outline-none transition placeholder:text-gray-400 focus:border-[var(--brand)] focus:bg-white dark:focus:bg-[#0A0A0A] focus:ring-2 focus:ring-[var(--brand)]/10"
              />
            </form>

            {/* Dynamic Action Buttons: When students are selected, replace Enroll Student with Assign Student/s to a Tutor Dropdown */}
            {activeTab === 'student' && selectedIds.length > 0 ? (
              <div className="relative inline-block shrink-0 w-full sm:w-auto">
                <button
                  ref={bulkButtonRef}
                  type="button"
                  onClick={toggleBulkDropdown}
                  disabled={isSubmittingBulk}
                  className="inline-flex items-center justify-center bg-[var(--brand)] hover:bg-[var(--brand-dark)] text-white px-3 py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer shrink-0 w-full sm:w-auto shadow-2xs h-8 whitespace-nowrap gap-1.5 disabled:opacity-60"
                  aria-expanded={isBulkDropdownOpen}
                  aria-haspopup="true"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{isSubmittingBulk ? 'Assigning...' : `Assign to Tutor (${selectedIds.length})`}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isBulkDropdownOpen ? 'rotate-180' : ''}`} />
                </button>

                {isBulkDropdownOpen && dropdownPosition && (
                  <div
                    ref={bulkDropdownRef}
                    style={{
                      position: 'fixed',
                      top: `${dropdownPosition.top}px`,
                      right: `${dropdownPosition.right}px`,
                      zIndex: 99999,
                    }}
                    className="w-72 sm:w-80 rounded-xl bg-white dark:bg-[#111111] shadow-2xl border border-gray-200 dark:border-[#222222] overflow-hidden animate-in fade-in zoom-in-95 duration-100 flex flex-col"
                  >
                    <div className="px-3 py-2 text-[10px] font-bold text-gray-400 dark:text-zinc-500 uppercase tracking-wider border-b border-gray-100 dark:border-[#1E1E1E] bg-gray-50/70 dark:bg-zinc-900/50 shrink-0">
                      Select Tutor to Assign ({selectedIds.length} Student{selectedIds.length > 1 ? 's' : ''})
                    </div>

                    <div className="max-h-64 overflow-y-auto dropdown-scroll p-1 flex flex-col">

                    {/* TBA Option */}
                    <button
                      type="button"
                      onClick={() => handleBulkAssignDirect('tba')}
                      className="w-full text-left px-3 py-2 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800/70 transition-colors flex items-center justify-between cursor-pointer border-b border-gray-100 dark:border-[#1E1E1E]"
                    >
                      <span className="text-gray-500 dark:text-zinc-400 italic">-- TBA (Unassign Tutor) --</span>
                    </button>

                    {/* Tutor List (Filtered by compatibility with selected students) */}
                    {tutors.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-gray-400 text-center">
                        No active tutors found
                      </div>
                    ) : eligibleTutors.length === 0 ? (
                      <div className="px-3 py-4 text-center select-none">
                        <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                          No compatible tutors found
                        </p>
                        <p className="text-[10px] text-gray-500 dark:text-zinc-400 mt-1 leading-normal max-w-xs mx-auto">
                          Selected students have mixed subjects, grades, or ARAL levels. Please use the filters above to select students within the same cohort.
                        </p>
                      </div>
                    ) : (
                      eligibleTutors.map((tutor) => {
                        const tutorLevelDisplay = getTutorLevelDisplay(tutor);
                        return (
                          <button
                            key={tutor.id}
                            type="button"
                            onClick={() => handleBulkAssignDirect(tutor.id)}
                            className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer group flex flex-col gap-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-gray-800 dark:text-zinc-100 group-hover:text-[var(--brand)] truncate">
                                {tutor.full_name || `${tutor.first_name} ${tutor.last_name}`}
                              </span>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 uppercase shrink-0">
                                {tutorLevelDisplay}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[11px] text-gray-400 dark:text-zinc-500">
                              <span className="truncate font-medium">{tutor.subject || 'All Subjects'}</span>
                              <span className="font-mono text-[10px] shrink-0">{tutor.email}</span>
                            </div>
                          </button>
                        );
                      })
                    )}
                    </div>
                  </div>
                )}
              </div>
            ) : activeTab !== 'archived' ? (
              <div className="flex items-center gap-1.5 w-full sm:w-auto">
                <Link
                  to={getCreateLink()}
                  className="inline-flex items-center justify-center bg-[var(--brand)] hover:bg-[var(--brand-dark)] text-white px-3 py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer shrink-0 w-full sm:w-auto h-8 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  {getCreateLabel()}
                </Link>
              </div>
            ) : null}
          </div>
        </div>

        {/* ── Compact Short-Code Legend Strip (Student & Tutor Tabs) ── */}
        {(activeTab === 'student' || activeTab === 'tutor') && (
          <div className="px-3 sm:px-3.5 py-1 bg-slate-50/80 dark:bg-[#141414] border-b border-gray-100 dark:border-[#1A1A1A] flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-[10px] text-gray-500 dark:text-slate-400">
            <span>
              <strong className="font-semibold text-gray-700 dark:text-slate-300">Level:</strong> BSC (Basic), PLS (Plus), SMR (Summer)
            </span>
            <span>
              <strong className="font-semibold text-gray-700 dark:text-slate-300">Subject:</strong> ENG (English), FIL (Filipino), SCI (Science), MATH (Mathematics)
            </span>
            <span className="text-gray-400 dark:text-slate-500 italic">
              Hover codes or shortened labels for full details
            </span>
          </div>
        )}

        {/* ── Table Content ────────────────────────────────────────── */}
        {/* ── Mobile View (< 768px): Pinned Sticky Name Column Table ── */}
        <div className="md:hidden overflow-x-auto table-scroll-container mobile-scroll-table w-full">
          <table className={`${activeTab === 'student' ? 'min-w-[800px]' : activeTab === 'tutor' ? 'min-w-[740px]' : activeTab === 'archived' ? 'min-w-[660px]' : 'min-w-[460px]'} w-full border-separate border-spacing-0 text-xs text-left font-normal`}>
            <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515]">
              <tr className="bg-gray-50 dark:bg-[#151515]">
                {/* Sticky User Name Column */}
                <th className="sticky left-0 top-0 z-30 bg-gray-50 dark:bg-[#151515] min-w-[155px] max-w-[170px] px-2.5 py-2.5 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)]">
                  {activeTab === 'student' ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={toggleSelectAll}
                        className="text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer shrink-0"
                        title="Select All Students"
                      >
                        {selectedIds.length === sortedAndFilteredUsers.length && sortedAndFilteredUsers.length > 0 ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[var(--brand)]" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <SortableHeader label="STUDENT" field="last_name" />
                    </div>
                  ) : (
                    <SortableHeader
                      label={
                        activeTab === 'archived' ? 'USER' :
                        activeTab === 'tutor' ? 'TUTOR' :
                        activeTab === 'principal' ? 'PRINCIPAL' :
                        activeTab === 'admin' ? 'ADMIN' :
                        activeTab === 'superadmin' ? 'SUPER ADMIN' : 'STAFF'
                      }
                      field="last_name"
                    />
                  )}
                </th>

                {activeTab === 'student' ? (
                  <>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[95px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="LRN" field="lrn" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[65px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="LEVEL" field="aral_level" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[125px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="ASSIGNED TUTOR" field="assigned_tutor" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[70px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="SUBJ." field="subject" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[60px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="GR." field="grade_level" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[85px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="SECTION" field="section" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[125px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="PARENT / GUARDIAN" field="parent_guardian_name" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[105px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="CONTACT NO." field="contact_number" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[70px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      STATUS
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-14 min-w-[54px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-gray-100 dark:border-[#1A1A1A]">
                      ACTION
                    </th>
                  </>
                ) : activeTab === 'tutor' ? (
                  <>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[130px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="EMAIL" field="email" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[105px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="CONTACT NO." field="contact_number" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[75px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="SUBJ." field="subject" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[65px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="LEVEL" field="aral_level" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[65px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="GR." field="grade_level" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[85px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="SECTION" field="section" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[70px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      STATUS
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-14 min-w-[54px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-gray-100 dark:border-[#1A1A1A]">
                      ACTION
                    </th>
                  </>
                ) : activeTab === 'archived' ? (
                  <>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[85px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="ROLE" field="role" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[130px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      LRN / EMAIL
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[160px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="STATUS" field="archive_reason" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[95px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="ARCHIVED" field="archived_at" align="center" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-14 min-w-[54px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-gray-100 dark:border-[#1A1A1A]">
                      ACTION
                    </th>
                  </>
                ) : (
                  <>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[140px] px-2.5 py-2.5 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      <SortableHeader label="EMAIL" field="email" />
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[75px] px-2 py-2.5 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                      STATUS
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-16 min-w-[70px] px-2 py-2.5 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-gray-100 dark:border-[#1A1A1A]">
                      ACTION
                    </th>
                  </>
                )}
              </tr>
            </thead>

            <tbody className="bg-white dark:bg-[#0A0A0A]">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`mob-skel-${i}`} className="animate-pulse">
                    <td className="sticky left-0 z-10 bg-white dark:bg-[#0A0A0A] px-2.5 py-3 border-b border-r border-gray-200 dark:border-[#222222]">
                      <div className="h-3.5 w-28 rounded bg-gray-200 dark:bg-gray-800" />
                    </td>
                    {activeTab === 'student' ? (
                      <>
                        <td className="px-2.5 py-3 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-16 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-3 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-14 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-3 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-20 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-3 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-14 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-3 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-12 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-3 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-14 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-3 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-20 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-3 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-16 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-3 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-4 w-12 mx-auto rounded-full bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-3 border-b border-gray-100 dark:border-[#1A1A1A]"><div className="h-4 w-10 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                      </>
                    ) : activeTab === 'tutor' ? (
                      <>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-24 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-20 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-12 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-10 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-10 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-14 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-4 w-12 mx-auto rounded-full bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-gray-100 dark:border-[#1A1A1A]"><div className="h-4 w-6 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                      </>
                    ) : activeTab === 'archived' ? (
                      <>
                        <td className="px-2 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-14 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-28 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-32 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-16 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-2.5 border-b border-gray-100 dark:border-[#1A1A1A]"><div className="h-4 w-6 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                      </>
                    ) : (
                      <>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-3.5 w-28 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-r border-gray-100 dark:border-[#1A1A1A]"><div className="h-4 w-12 mx-auto rounded-full bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2.5 py-2.5 border-b border-gray-100 dark:border-[#1A1A1A]"><div className="h-4 w-6 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                      </>
                    )}
                  </tr>
                ))
              ) : error ? (
                <tr>
                  <td
                    colSpan={activeTab === 'student' ? 11 : activeTab === 'tutor' ? 9 : activeTab === 'archived' ? 6 : 4}
                    className="p-8 text-center text-red-600 dark:text-red-400 bg-red-50/50 dark:bg-red-950/20"
                  >
                    <p className="text-xs font-semibold">{error}</p>
                    <button
                      type="button"
                      onClick={fetchUsers}
                      className="mt-2 px-3 py-1 bg-[var(--brand)] text-white rounded-md text-xs font-bold cursor-pointer hover:bg-[var(--brand-dark)] transition"
                    >
                      Retry
                    </button>
                  </td>
                </tr>
              ) : sortedAndFilteredUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={activeTab === 'student' ? 11 : activeTab === 'tutor' ? 9 : activeTab === 'archived' ? 6 : 4}
                    className="py-12 text-center text-gray-400 dark:text-slate-500"
                  >
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Users className="w-8 h-8 text-gray-300 dark:text-gray-700 stroke-[1.5]" />
                      <p className="text-xs font-semibold text-gray-600 dark:text-slate-300">
                        {activeTab === 'archived' ? 'No archived users found' : `No ${activeTab} accounts found`}
                      </p>
                      <p className="text-[11px] text-gray-400 dark:text-slate-500 max-w-xs">
                        {activeTab === 'archived'
                          ? 'Archived accounts will appear here with their reason and restore option.'
                          : 'Try adjusting your search query, filters, or enroll a new account.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                sortedAndFilteredUsers.map((u, index) => {
                  const isSelected = selectedIds.includes(u.id);
                  const isStudentRow = u.role === 'student';
                  const isEvenRow = index % 2 === 1;
                  const studentGradeSec = getGradeAndSection(u.grade_level, u.section);
                  const studentGradeDisp = formatCompactGradeDisplay(studentGradeSec.grade);
                  const studentSecDisp = formatCompactSectionDisplay(studentGradeSec.section);
                  const tutorCohort = activeTab === 'tutor' ? getTutorDisplayCohorts(u.grade_level, u.section) : null;
                  const tutorGradeDisp = tutorCohort ? formatCompactGradeDisplay(tutorCohort.grade) : { short: '—', full: '—' };
                  const tutorSecDisp = tutorCohort ? formatCompactSectionDisplay(tutorCohort.section) : { short: '—', full: '—' };

                  return (
                    <tr
                      key={`mob-user-${u.id}`}
                      className={`group transition-colors hover:bg-blue-50/40 dark:hover:bg-white/[0.04] ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : isEvenRow
                            ? 'bg-slate-50/80 dark:bg-[#141414]'
                            : 'bg-white dark:bg-[#0A0A0A]'
                      }`}
                    >
                      {/* Sticky User Column */}
                      <td
                        className={`sticky left-0 z-10 px-2.5 py-2 whitespace-nowrap border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)] transition-colors ${
                          isSelected
                            ? 'bg-blue-50 dark:bg-[#0f1d36]'
                            : isEvenRow
                              ? 'bg-slate-50 dark:bg-[#141414]'
                              : 'bg-white dark:bg-[#0A0A0A]'
                        } group-hover:bg-blue-50/70 dark:group-hover:bg-[#1a1a1a]`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {activeTab === 'student' && isStudentRow && (
                            <button
                              type="button"
                              onClick={() => toggleSelectRow(u.id)}
                              className="text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer shrink-0"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-3.5 h-3.5 text-[var(--brand)]" />
                              ) : (
                                <Square className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          <span className="text-[10px] text-gray-400 dark:text-slate-500 font-mono shrink-0 w-4 text-right">
                            {(page - 1) * USER_LIST_PAGE_SIZE + index + 1}.
                          </span>
                          <span
                            className="truncate max-w-[110px] text-xs font-semibold text-gray-900 dark:text-slate-100"
                            title={
                              activeTab === 'student'
                                ? formatDisambiguatedStudentName(u, duplicateStudentBaseNames)
                                : u.full_name || `${u.first_name} ${u.last_name}`
                            }
                          >
                            {activeTab === 'student'
                              ? formatDisambiguatedStudentName(u, duplicateStudentBaseNames)
                              : u.full_name || `${u.first_name} ${u.last_name}`}
                          </span>
                        </div>
                      </td>

                      {/* Student Mobile Columns */}
                      {activeTab === 'student' && (
                        <>
                          <td className="px-2 py-2 text-center text-gray-600 dark:text-slate-300 whitespace-nowrap text-xs font-mono border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {u.lrn || 'N/A'}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {getAralBadge(u.aral_level)}
                          </td>
                          <td className="px-2.5 py-2 whitespace-nowrap text-xs border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {u.assigned_tutor_name && u.assigned_tutor_name !== 'TBA' ? (
                              <span className="font-semibold text-gray-800 dark:text-slate-200">
                                {u.assigned_tutor_name}
                              </span>
                            ) : (
                              <span className="text-gray-400 dark:text-slate-500 font-medium text-xs">
                                - TBA -
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {getSubjectBadge(u.subject, u.aral_level)}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap text-xs text-gray-700 dark:text-slate-300 font-medium border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <span title={studentGradeDisp.full} className="cursor-help">
                              {studentGradeDisp.short}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap text-xs text-gray-700 dark:text-slate-300 font-medium uppercase border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <span title={studentSecDisp.full} className="cursor-help">
                              {studentSecDisp.short}
                            </span>
                          </td>
                          <td className="px-2.5 py-2 whitespace-nowrap text-xs text-gray-700 dark:text-slate-300 font-medium uppercase border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <span title={u.parent_guardian_name || '—'}>
                              {u.parent_guardian_name || '—'}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap text-xs text-gray-700 dark:text-slate-300 font-mono border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {u.contact_number || '—'}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/60">
                              Active
                            </span>
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-gray-100 dark:border-[#1A1A1A]">
                            <button
                              type="button"
                              data-row-action-trigger="true"
                              onClick={(e) => toggleActionMenu(u, e)}
                              className="inline-flex items-center justify-center p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                              title="Actions"
                              aria-label={`Actions for ${u.full_name || u.first_name}`}
                              aria-haspopup="menu"
                              aria-expanded={actionMenu?.user.id === u.id}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          </td>
                        </>
                      )}

                      {/* Tutor Mobile Columns */}
                      {activeTab === 'tutor' && (
                        <>
                          <td className="px-2.5 py-2 text-gray-600 dark:text-slate-300 whitespace-nowrap text-xs font-medium border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {u.email ? (
                              <a
                                href={`mailto:${u.email}`}
                                className="hover:text-[var(--brand)] hover:underline transition-colors"
                                title={`Email ${u.email}`}
                              >
                                {u.email}
                              </a>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap text-xs text-gray-700 dark:text-slate-300 font-mono border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {u.contact_number ? (
                              <a
                                href={`tel:${u.contact_number.replace(/[^\d+]/g, '')}`}
                                className="hover:text-[var(--brand)] hover:underline transition-colors"
                                title={`Call ${u.contact_number}`}
                              >
                                {u.contact_number}
                              </a>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {getTutorDisplaySubjects(u)}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {getAralBadge(u.aral_level)}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap text-xs text-gray-700 dark:text-slate-300 font-medium border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <span title={tutorGradeDisp.full} className="cursor-help">
                              {tutorGradeDisp.short}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap text-xs text-gray-700 dark:text-slate-300 font-medium uppercase border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <span title={tutorSecDisp.full} className="cursor-help">
                              {tutorSecDisp.short}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/60">
                              Active
                            </span>
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-gray-100 dark:border-[#1A1A1A]">
                            <button
                              type="button"
                              data-row-action-trigger="true"
                              onClick={(e) => toggleActionMenu(u, e)}
                              className="inline-flex items-center justify-center p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                              title="Actions"
                              aria-label={`Actions for ${u.full_name || u.first_name}`}
                              aria-haspopup="menu"
                              aria-expanded={actionMenu?.user.id === u.id}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          </td>
                        </>
                      )}

                      {/* Archived Users Mobile Columns */}
                      {activeTab === 'archived' && (
                        <>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                              {getUserRoleDisplayLabel(u)}
                            </span>
                          </td>
                          <td className="px-2.5 py-2 text-gray-600 dark:text-slate-300 whitespace-nowrap text-xs font-mono border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {u.role === 'student' ? u.lrn || '—' : u.email || '—'}
                          </td>
                          <td className="px-2.5 py-2 whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-400 dark:border-rose-500/60">
                              {u.archive_reason || 'Inactive Account'}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-center text-gray-600 dark:text-slate-400 whitespace-nowrap text-xs font-mono border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {formatNumericDate(u.archived_at)}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-gray-100 dark:border-[#1A1A1A]">
                            <button
                              type="button"
                              data-row-action-trigger="true"
                              onClick={(e) => toggleActionMenu(u, e)}
                              className="inline-flex items-center justify-center p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                              title="Actions"
                              aria-label={`Actions for ${u.full_name || u.first_name}`}
                              aria-haspopup="menu"
                              aria-expanded={actionMenu?.user.id === u.id}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          </td>
                        </>
                      )}

                      {/* Principal / Admin Mobile Columns */}
                      {(activeTab === 'principal' || activeTab === 'admin' || activeTab === 'superadmin') && (
                        <>
                          <td className="px-2.5 py-2 text-gray-600 dark:text-slate-300 whitespace-nowrap text-xs font-medium border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            {u.email ? (
                              <a
                                href={`mailto:${u.email}`}
                                className="hover:text-[var(--brand)] hover:underline transition-colors"
                              >
                                {u.email}
                              </a>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/60">
                              Active
                            </span>
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap border-b border-gray-100 dark:border-[#1A1A1A]">
                            <button
                              type="button"
                              data-row-action-trigger="true"
                              onClick={(e) => toggleActionMenu(u, e)}
                              className="inline-flex items-center justify-center p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                              title="Actions"
                              aria-label={`Actions for ${u.full_name || u.first_name}`}
                              aria-haspopup="menu"
                              aria-expanded={actionMenu?.user.id === u.id}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* ── Desktop View (>= 768px): Compact Single-Screen Table ── */}
        <div className="hidden md:block overflow-x-auto table-scroll-container mobile-scroll-table w-full">
          <table className="w-full divide-y divide-gray-100 dark:divide-[#1A1A1A] text-left text-[10px] xl:text-[10.5px] leading-tight font-normal">
            <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] shadow-xs">
              <tr className="divide-x divide-gray-100 dark:divide-[#1A1A1A] bg-gray-50 dark:bg-[#151515]">
                  {/* Select All Checkbox (Students) */}
                  {activeTab === 'student' && (
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] w-7 px-1.5 py-1.5 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={toggleSelectAll}
                        className="text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                        title="Select All Students"
                      >
                        {selectedIds.length === sortedAndFilteredUsers.length && sortedAndFilteredUsers.length > 0 ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[var(--brand)]" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </th>
                  )}

                  <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] w-7 px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                    #
                  </th>

                  <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                    <SortableHeader
                      label={
                        activeTab === 'archived' ? 'USER' :
                        activeTab === 'student' ? 'STUDENT' :
                        activeTab === 'tutor' ? 'TUTOR' :
                        activeTab === 'principal' ? 'PRINCIPAL' :
                        activeTab === 'admin' ? 'ADMIN' :
                        activeTab === 'superadmin' ? 'SUPER ADMIN' : 'STAFF'
                      }
                      field="last_name"
                    />
                  </th>

                  {activeTab === 'student' ? (
                    <>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                        <SortableHeader label="LRN" field="lrn" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center whitespace-nowrap">
                        <SortableHeader label="LEVEL" field="aral_level" align="center" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                        <SortableHeader label="ASSIGNED TUTOR" field="assigned_tutor" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center whitespace-nowrap">
                        <SortableHeader label="SUBJ." field="subject" align="center" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center whitespace-nowrap">
                        <SortableHeader label="GR." field="grade_level" align="center" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                        <SortableHeader label="SECTION" field="section" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                        <SortableHeader label="PARENT / GUARDIAN" field="parent_guardian_name" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                        <SortableHeader label="CONTACT NO." field="contact_number" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        STATUS
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] w-11 px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        ACTION
                      </th>
                    </>
                  ) : activeTab === 'tutor' ? (
                    <>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                        <SortableHeader label="EMAIL" field="email" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                        <SortableHeader label="CONTACT NO." field="contact_number" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center whitespace-nowrap">
                        <SortableHeader label="SUBJ." field="subject" align="center" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center whitespace-nowrap">
                        <SortableHeader label="LEVEL" field="aral_level" align="center" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center whitespace-nowrap">
                        <SortableHeader label="GR." field="grade_level" align="center" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                        <SortableHeader label="SECTION" field="section" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        STATUS
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] w-11 px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        ACTION
                      </th>
                    </>
                  ) : activeTab === 'archived' ? (
                    <>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-center whitespace-nowrap">
                        <SortableHeader label="ROLE" field="role" align="center" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        LRN / EMAIL
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                        <SortableHeader label="STATUS" field="archive_reason" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-center whitespace-nowrap">
                        <SortableHeader label="DATE ARCHIVED" field="archived_at" align="center" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] w-11 px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        ACTION
                      </th>
                    </>
                  ) : (
                    <>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left whitespace-nowrap">
                        <SortableHeader label="EMAIL" field="email" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        STATUS
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] w-11 px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        ACTION
                      </th>
                    </>
                  )}
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100 dark:divide-[#1A1A1A] bg-white dark:bg-[#0A0A0A]">
                {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="animate-pulse divide-x divide-gray-100 dark:divide-[#1A1A1A]">
                    {activeTab === 'student' && (
                      <td className="w-7 px-1.5 py-1.5 text-center">
                        <div className="w-3.5 h-3.5 mx-auto rounded bg-gray-200 dark:bg-gray-800" />
                      </td>
                    )}
                    <td className="w-7 px-1.5 py-1.5 text-center">
                      <div className="w-4 h-3 mx-auto rounded bg-gray-200 dark:bg-gray-800" />
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="h-3 w-28 rounded bg-gray-200 dark:bg-gray-800" />
                    </td>
                    {activeTab === 'student' ? (
                      <>
                        <td className="px-2 py-1.5"><div className="h-3 w-20 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-1.5 py-1.5"><div className="h-3 w-8 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-1.5"><div className="h-3 w-24 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-1.5 py-1.5"><div className="h-3 w-8 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-1.5 py-1.5"><div className="h-3 w-6 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-1.5"><div className="h-3 w-12 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-1.5"><div className="h-3 w-24 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-1.5"><div className="h-3 w-16 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-1.5 py-1.5"><div className="h-4 w-12 mx-auto rounded-full bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="w-11 px-1.5 py-1.5 text-center"><div className="h-3.5 w-5 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                      </>
                    ) : activeTab === 'tutor' ? (
                      <>
                        <td className="px-2 py-1.5"><div className="h-3 w-32 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-1.5"><div className="h-3 w-20 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-1.5 py-1.5"><div className="h-3 w-10 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-1.5 py-1.5"><div className="h-3 w-8 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-1.5 py-1.5"><div className="h-3 w-8 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-1.5"><div className="h-3 w-14 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-1.5 py-1.5"><div className="h-4 w-12 mx-auto rounded-full bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="w-11 px-1.5 py-1.5 text-center"><div className="h-3.5 w-5 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                      </>
                    ) : activeTab === 'archived' ? (
                      <>
                        <td className="px-2 py-1.5"><div className="h-3 w-14 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-1.5"><div className="h-3 w-32 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-1.5"><div className="h-3 w-36 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-2 py-1.5"><div className="h-3 w-16 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="w-11 px-1.5 py-1.5 text-center"><div className="h-3.5 w-5 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                      </>
                    ) : (
                      <>
                        <td className="px-2 py-1.5"><div className="h-3 w-40 rounded bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="px-1.5 py-1.5"><div className="h-4 w-12 mx-auto rounded-full bg-gray-200 dark:bg-gray-800" /></td>
                        <td className="w-11 px-1.5 py-1.5 text-center"><div className="h-3.5 w-5 mx-auto rounded bg-gray-200 dark:bg-gray-800" /></td>
                      </>
                    )}
                  </tr>
                ))
              ) : error ? (
                <tr>
                  <td
                    colSpan={activeTab === 'student' ? 13 : activeTab === 'tutor' ? 10 : activeTab === 'archived' ? 7 : 5}
                    className="p-10 text-center text-red-600 dark:text-red-400 bg-red-50/50 dark:bg-red-950/20"
                  >
                    <p className="text-sm font-semibold">{error}</p>
                    <button
                      type="button"
                      onClick={fetchUsers}
                      className="mt-3 px-4 py-1.5 bg-[var(--brand)] text-white rounded-md text-xs font-bold cursor-pointer hover:bg-[var(--brand-dark)] transition"
                    >
                      Retry
                    </button>
                  </td>
                </tr>
              ) : sortedAndFilteredUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={activeTab === 'student' ? 13 : activeTab === 'tutor' ? 10 : activeTab === 'archived' ? 7 : 5}
                      className="py-16 text-center text-gray-400 dark:text-slate-500"
                    >
                      <div className="flex flex-col items-center justify-center gap-2">
                        <Users className="w-10 h-10 text-gray-300 dark:text-gray-700 stroke-[1.5]" />
                        <p className="text-sm font-semibold text-gray-600 dark:text-slate-300">
                          {activeTab === 'archived' ? 'No archived users found' : `No ${activeTab} accounts found`}
                        </p>
                        <p className="text-xs text-gray-400 dark:text-slate-500 max-w-sm">
                          {activeTab === 'archived'
                            ? 'Archived accounts will appear here with their reason and restore option.'
                            : 'Try adjusting your search query, filters, or enroll a new account.'}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  sortedAndFilteredUsers.map((u, index) => {
                    const isSelected = selectedIds.includes(u.id);
                    const isStudentRow = u.role === 'student';
                    const studentGradeSec = getGradeAndSection(u.grade_level, u.section);
                    const studentGradeDisp = formatCompactGradeDisplay(studentGradeSec.grade);
                    const studentSecDisp = formatCompactSectionDisplay(studentGradeSec.section);
                    const tutorCohort = activeTab === 'tutor' ? getTutorDisplayCohorts(u.grade_level, u.section) : null;
                    const tutorGradeDisp = tutorCohort ? formatCompactGradeDisplay(tutorCohort.grade) : { short: '—', full: '—' };
                    const tutorSecDisp = tutorCohort ? formatCompactSectionDisplay(tutorCohort.section) : { short: '—', full: '—' };

                    return (
                      <tr
                        key={u.id}
                        className={`group divide-x divide-gray-100 dark:divide-[#1A1A1A] transition-colors hover:bg-blue-50/40 dark:hover:bg-white/[0.04] ${
                          isSelected
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'odd:bg-white even:bg-slate-50/75 dark:odd:bg-[#0A0A0A] dark:even:bg-[#141414]'
                        }`}
                      >
                        {/* Selection checkbox */}
                        {activeTab === 'student' && (
                          <td className="px-1.5 py-1 text-center">
                            {isStudentRow && (
                              <button
                                type="button"
                                onClick={() => toggleSelectRow(u.id)}
                                className="inline-flex items-center justify-center text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                              >
                                {isSelected ? (
                                  <CheckSquare className="w-3.5 h-3.5 text-[var(--brand)]" />
                                ) : (
                                  <Square className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </td>
                        )}

                        {/* Row number */}
                        <td className="px-1.5 py-1 text-center font-normal text-gray-400 dark:text-slate-500 whitespace-nowrap">
                          {(page - 1) * USER_LIST_PAGE_SIZE + index + 1}
                        </td>

                        {/* Full Name */}
                        <td className="px-2 py-1 font-semibold text-gray-800 dark:text-slate-100 whitespace-nowrap">
                          <span
                            className="font-semibold text-gray-900 dark:text-slate-100"
                            title={
                              activeTab === 'student'
                                ? formatDisambiguatedStudentName(u, duplicateStudentBaseNames)
                                : u.full_name || `${u.first_name} ${u.last_name}`
                            }
                          >
                            {activeTab === 'student'
                              ? formatDisambiguatedStudentName(u, duplicateStudentBaseNames)
                              : u.full_name || `${u.first_name} ${u.last_name}`}
                          </span>
                        </td>

                        {/* Student Columns */}
                        {activeTab === 'student' && (
                          <>
                            <td className="px-2 py-1 text-gray-600 dark:text-slate-300 whitespace-nowrap font-mono">
                              {u.lrn || 'N/A'}
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              {getAralBadge(u.aral_level)}
                            </td>
                            <td className="px-2 py-1 whitespace-nowrap">
                              {u.assigned_tutor_name && u.assigned_tutor_name !== 'TBA' ? (
                                <span
                                  className="font-semibold text-gray-800 dark:text-slate-200"
                                  title={u.assigned_tutor_name}
                                >
                                  {u.assigned_tutor_name}
                                </span>
                              ) : (
                                <span className="text-gray-400 dark:text-slate-500 font-medium">
                                  - TBA -
                                </span>
                              )}
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              {getSubjectBadge(u.subject, u.aral_level)}
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap text-gray-700 dark:text-slate-300 font-medium">
                              <span title={studentGradeDisp.full} className="cursor-help">
                                {studentGradeDisp.short}
                              </span>
                            </td>
                            <td className="px-2 py-1 whitespace-nowrap text-gray-700 dark:text-slate-300 font-medium uppercase">
                              <span title={studentSecDisp.full} className="cursor-help">
                                {studentSecDisp.short}
                              </span>
                            </td>
                            <td className="px-2 py-1 whitespace-nowrap text-gray-700 dark:text-slate-300 font-medium uppercase">
                              <span title={u.parent_guardian_name || '—'}>
                                {u.parent_guardian_name || '—'}
                              </span>
                            </td>
                            <td className="px-2 py-1 whitespace-nowrap text-gray-700 dark:text-slate-300 font-mono">
                              {u.contact_number || '—'}
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              <span className="inline-flex items-center px-1.5 py-0 rounded-full text-[9.5px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/60">
                                Active
                              </span>
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              <button
                                type="button"
                                data-row-action-trigger="true"
                                onClick={(e) => toggleActionMenu(u, e)}
                                className="inline-flex items-center justify-center p-0.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                                title="Actions"
                                aria-label={`Actions for ${u.full_name || u.first_name}`}
                                aria-haspopup="menu"
                                aria-expanded={actionMenu?.user.id === u.id}
                              >
                                <MoreHorizontal className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </>
                        )}

                        {/* Tutor Columns */}
                        {activeTab === 'tutor' && (
                          <>
                            <td className="px-2 py-1 text-gray-600 dark:text-slate-300 whitespace-nowrap font-medium">
                              {u.email ? (
                                <a
                                  href={`mailto:${u.email}`}
                                  className="hover:text-[var(--brand)] hover:underline transition-colors"
                                  title={`Email ${u.email}`}
                                >
                                  {u.email}
                                </a>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-2 py-1 text-gray-700 dark:text-slate-300 whitespace-nowrap font-mono">
                              {u.contact_number ? (
                                <a
                                  href={`tel:${u.contact_number.replace(/[^\d+]/g, '')}`}
                                  className="hover:text-[var(--brand)] hover:underline transition-colors"
                                  title={`Call ${u.contact_number}`}
                                >
                                  {u.contact_number}
                                </a>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              {getTutorDisplaySubjects(u)}
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              {getAralBadge(u.aral_level)}
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap text-gray-700 dark:text-slate-300 font-medium">
                              <span title={tutorGradeDisp.full} className="cursor-help">
                                {tutorGradeDisp.short}
                              </span>
                            </td>
                            <td className="px-2 py-1 whitespace-nowrap text-gray-700 dark:text-slate-300 font-medium uppercase">
                              <span title={tutorSecDisp.full} className="cursor-help">
                                {tutorSecDisp.short}
                              </span>
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              <span className="inline-flex items-center px-1.5 py-0 rounded-full text-[9.5px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/60">
                                Active
                              </span>
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              <button
                                type="button"
                                data-row-action-trigger="true"
                                onClick={(e) => toggleActionMenu(u, e)}
                                className="inline-flex items-center justify-center p-0.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                                title="Actions"
                                aria-label={`Actions for ${u.full_name || u.first_name}`}
                                aria-haspopup="menu"
                                aria-expanded={actionMenu?.user.id === u.id}
                              >
                                <MoreHorizontal className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </>
                        )}

                        {/* Archived Users Columns */}
                        {activeTab === 'archived' && (
                          <>
                            <td className="px-2 py-1 text-center whitespace-nowrap">
                              <span className="inline-flex items-center px-1.5 py-0 rounded-full text-[9.5px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                                {getUserRoleDisplayLabel(u)}
                              </span>
                            </td>
                            <td className="px-2 py-1 text-gray-600 dark:text-slate-300 whitespace-nowrap font-mono">
                              {u.role === 'student' ? u.lrn || '—' : u.email || '—'}
                            </td>
                            <td className="px-2 py-1 whitespace-nowrap">
                              <span className="inline-flex items-center px-2 py-0 rounded-full text-[9.5px] font-semibold border bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-400 dark:border-rose-500/60">
                                {u.archive_reason || 'Inactive Account'}
                              </span>
                            </td>
                            <td className="px-2 py-1 text-center text-gray-600 dark:text-slate-400 whitespace-nowrap font-mono">
                              {formatNumericDate(u.archived_at)}
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              <button
                                type="button"
                                data-row-action-trigger="true"
                                onClick={(e) => toggleActionMenu(u, e)}
                                className="inline-flex items-center justify-center p-0.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                                title="Actions"
                                aria-label={`Actions for ${u.full_name || u.first_name}`}
                                aria-haspopup="menu"
                                aria-expanded={actionMenu?.user.id === u.id}
                              >
                                <MoreHorizontal className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </>
                        )}

                        {/* Principal, Admin & SuperAdmin Columns */}
                        {(activeTab === 'principal' || activeTab === 'admin' || activeTab === 'superadmin') && (
                          <>
                            <td className="px-2 py-1 text-gray-600 dark:text-slate-300 whitespace-nowrap font-medium">
                              {u.email ? (
                                <a
                                  href={`mailto:${u.email}`}
                                  className="hover:text-[var(--brand)] hover:underline transition-colors"
                                >
                                  {u.email}
                                </a>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              <span className="inline-flex items-center px-1.5 py-0 rounded-full text-[9.5px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/60">
                                Active
                              </span>
                            </td>
                            <td className="px-1.5 py-1 text-center whitespace-nowrap">
                              <button
                                type="button"
                                data-row-action-trigger="true"
                                onClick={(e) => toggleActionMenu(u, e)}
                                className="inline-flex items-center justify-center p-0.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                                title="Actions"
                                aria-label={`Actions for ${u.full_name || u.first_name}`}
                                aria-haspopup="menu"
                                aria-expanded={actionMenu?.user.id === u.id}
                              >
                                <MoreHorizontal className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

        {/* ── Pagination Footer ───────────────────────────────────────── */}
        <TablePagination
          currentPage={page}
          totalItems={totalCount}
          pageSize={USER_LIST_PAGE_SIZE}
          onPageChange={setPage}
          itemLabel="users"
          className="!py-1.5"
        />
        </div>
      </div>

      {/* ── Three-Dot (...) Row Action Menu Portal ──────────────────────── */}
      {actionMenu &&
        createPortal(
          <div
            ref={actionMenuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: `${actionMenu.top}px`,
              right: `${actionMenu.right}px`,
              transform: actionMenu.openUpward ? 'translateY(-100%)' : undefined,
              zIndex: 99999,
            }}
            className="w-44 rounded-lg border border-gray-200 dark:border-[#262626] bg-white dark:bg-[#111111] shadow-xl py-1 animate-in fade-in zoom-in-95 duration-100"
          >
            {activeTab === 'archived' ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = actionMenu.user;
                  setActionMenu(null);
                  setRestoreModalUser(target);
                }}
                className="block w-full px-3 py-2 text-left text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer"
              >
                Restore Account
              </button>
            ) : (
              <>
                <Link
                  to={getEditLink(actionMenu.user)}
                  onClick={() => setActionMenu(null)}
                  role="menuitem"
                  className="block w-full px-3 py-2 text-left text-xs font-semibold text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-white/[0.06] transition-colors"
                >
                  Edit Account
                </Link>
                <div className="my-1 border-t border-gray-100 dark:border-[#1E1E1E]" />
                {isRootSuperAdmin(actionMenu.user) ? (
                  <div
                    className="px-3 py-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 cursor-not-allowed select-none"
                    title={`Primary Root SuperAdmin (${ROOT_SUPERADMIN_EMAIL}) - Protected from archiving`}
                  >
                    Protected Account
                  </div>
                ) : isSelfUser(actionMenu.user, currentUser) ? (
                  <div
                    className="px-3 py-2 text-[11px] font-medium text-gray-400 dark:text-slate-500 cursor-not-allowed select-none"
                    title="You cannot archive your own account"
                  >
                    Current Account
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const target = actionMenu.user;
                      setActionMenu(null);
                      handleArchiveClick(target);
                    }}
                    className="block w-full px-3 py-2 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                  >
                    Archive Account
                  </button>
                )}
              </>
            )}
          </div>,
          document.body
        )}

      {/* ── Controlled Archive Account Modal (Predefined Reason Required) ── */}
      {archiveModalUser &&
        createPortal(
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#0A0A0A] rounded-lg p-6 max-w-md w-full shadow-xl border border-gray-200 dark:border-[#1A1A1A] space-y-4 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-bold text-gray-900 dark:text-slate-100">
                    Archive {getUserRoleDisplayLabel(archiveModalUser)} Account
                  </h3>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 mt-0.5 truncate">
                    {archiveModalUser.full_name || `${archiveModalUser.first_name} ${archiveModalUser.last_name}`} (
                    {archiveModalUser.role === 'student'
                      ? archiveModalUser.lrn || 'Student'
                      : archiveModalUser.email || archiveModalUser.username}
                    )
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="archive-reason-select"
                  className="block text-xs font-bold text-gray-700 dark:text-slate-300"
                >
                  Reason for Archiving <span className="text-red-500">*</span>
                </label>
                <select
                  id="archive-reason-select"
                  value={archiveReason}
                  onChange={(e) => setArchiveReason(e.target.value)}
                  className="w-full rounded-md border border-gray-300 dark:border-[#262626] bg-white dark:bg-[#141414] px-3 py-2 text-xs font-medium text-gray-800 dark:text-slate-100 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20"
                >
                  <option value="">Select a predefined reason...</option>
                  {getArchiveReasonsForUser(archiveModalUser).map((reason) => (
                    <option key={reason} value={reason}>
                      {reason}
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#141414] border border-gray-200 dark:border-[#222222]">
                <p className="text-[11px] text-gray-600 dark:text-slate-400 leading-relaxed">
                  {archiveModalUser.role === 'student'
                    ? 'Archiving this student removes them from active User Management and excludes their records from all system data analytics until restored. All historical records are preserved in '
                    : 'Archiving this account removes it from active User Management and signs out active sessions. It is moved to '}
                  <strong className="font-semibold text-gray-800 dark:text-slate-200">User Management &rarr; Archived Users</strong>
                  {archiveModalUser.role === 'student' ? ', where the student can be restored anytime.' : ', where it can be restored anytime.'}
                </p>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-gray-100 dark:border-[#1A1A1A]">
                <button
                  type="button"
                  disabled={isArchiving}
                  onClick={() => {
                    setArchiveModalUser(null);
                    setArchiveReason('');
                  }}
                  className="px-4 py-2 border border-gray-200 dark:border-[#1A1A1A] rounded-md text-xs font-semibold text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isArchiving || !archiveReason}
                  onClick={confirmArchive}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-md text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs transition-colors"
                >
                  {isArchiving ? 'Archiving...' : 'Confirm Archive'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ── Restore Archived Account Confirmation Modal ─────────────────── */}
      {restoreModalUser &&
        createPortal(
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#0A0A0A] rounded-lg p-6 max-w-md w-full shadow-xl border border-gray-200 dark:border-[#1A1A1A] space-y-4 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-bold text-gray-900 dark:text-slate-100">
                    Restore Archived Account
                  </h3>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 mt-0.5 truncate">
                    {restoreModalUser.full_name || `${restoreModalUser.first_name} ${restoreModalUser.last_name}`} (
                    {getUserRoleDisplayLabel(restoreModalUser)})
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-md bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/50 space-y-1">
                <p className="text-xs font-medium text-emerald-900 dark:text-emerald-200 leading-relaxed">
                  Restoring this account will reactivate it and return it to active User Management.
                </p>
                {restoreModalUser.archive_reason && (
                  <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                    Previous archive reason: <strong>{restoreModalUser.archive_reason}</strong>
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-gray-100 dark:border-[#1A1A1A]">
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={() => setRestoreModalUser(null)}
                  className="px-4 py-2 border border-gray-200 dark:border-[#1A1A1A] rounded-md text-xs font-semibold text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={confirmRestore}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-bold cursor-pointer disabled:opacity-50 shadow-xs transition-colors"
                >
                  {isRestoring ? 'Restoring...' : 'Restore Account'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}



      {/* ── User Login & Logout History Timeline Modal ────────────────── */}
      {activityModalUser &&
        createPortal(
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0A0A0A] rounded-lg p-6 max-w-xl w-full shadow-xl border border-gray-200 dark:border-[#1A1A1A] space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-start border-b border-gray-100 dark:border-[#1A1A1A] pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <History className="w-5 h-5 text-[var(--brand)]" />
                  <h3 className="text-lg font-bold text-gray-900 dark:text-slate-100">
                    Login & Logout History
                  </h3>
                </div>
                <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                  User: <span className="font-semibold text-gray-900 dark:text-slate-100">{activityModalUser.full_name || `${activityModalUser.first_name} ${activityModalUser.last_name}`}</span> ({activityModalUser.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivityModalUser(null)}
                className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 rounded-md hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Timeline content body */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-4">
              {isLoadingActivities ? (
                <div className="space-y-3 animate-pulse p-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="p-3 rounded-md border border-gray-100 dark:border-[#1A1A1A] bg-gray-50/50 dark:bg-[#111111] flex items-center justify-between">
                      <div className="space-y-1.5 flex-1">
                        <div className="h-3.5 w-32 rounded bg-gray-200 dark:bg-gray-800" />
                        <div className="h-2.5 w-48 rounded bg-gray-100 dark:bg-gray-800" />
                      </div>
                      <div className="h-3 w-20 rounded bg-gray-100 dark:bg-gray-800" />
                    </div>
                  ))}
                </div>
              ) : userActivities.length === 0 ? (
                <div className="p-8 text-center text-gray-500 dark:text-slate-400 bg-gray-50 dark:bg-[#111111] rounded-md border border-gray-200 dark:border-[#1A1A1A]">
                  <Clock className="w-8 h-8 mx-auto text-gray-400 mb-2" />
                  <p className="font-semibold text-gray-700 dark:text-slate-300 text-sm">No login or logout activity recorded yet.</p>
                  <p className="text-xs text-gray-400 dark:text-slate-500 mt-1">Activity logs will appear here after the user logs in for the first time.</p>
                </div>
              ) : (
                <div className="relative pl-6 border-l-2 border-gray-200 dark:border-[#1A1A1A] space-y-6">
                  {userActivities.map((act) => {
                    const isLogin = act.event_type === 'LOGIN';
                    const isLogout = act.event_type === 'LOGOUT';

                    return (
                      <div key={act.id} className="relative group">
                        {/* Dot badge */}
                        <div className={`absolute -left-[31px] top-0.5 p-1 rounded-full border-2 bg-white dark:bg-[#0A0A0A] ${isLogin ? 'border-emerald-500 text-emerald-600' :
                          isLogout ? 'border-rose-500 text-rose-600' :
                            'border-gray-400 text-gray-600'
                          }`}>
                          {isLogin ? <LogIn className="w-3.5 h-3.5" /> : isLogout ? <LogOut className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                        </div>

                        {/* Event Content */}
                        <div className="bg-gray-50 dark:bg-[#111111] p-3.5 rounded-md border border-gray-200 dark:border-[#1A1A1A] space-y-1 hover:bg-gray-100/70 dark:hover:bg-white/[0.04] transition-colors">
                          <div className="flex items-center justify-between">
                            <span className={`px-2 py-0.5 rounded text-xs font-bold ${isLogin ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' :
                              isLogout ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300' :
                                'bg-gray-200 text-gray-800 dark:bg-gray-800 dark:text-gray-300'
                              }`}>
                              {isLogin ? 'LOGGED IN' : isLogout ? 'LOGGED OUT' : act.action}
                            </span>
                            <span
                              className="text-xs text-gray-500 dark:text-slate-400 font-medium font-mono"
                              title={act.formatted_time}
                            >
                              {formatNumericDateTime(act.timestamp, act.formatted_time)}
                            </span>
                          </div>

                          <div className="flex items-center gap-4 text-xs text-gray-500 dark:text-slate-400 pt-1">
                            <span className="flex items-center gap-1">
                              <Monitor className="w-3.5 h-3.5 text-gray-400" />
                              IP: <span className="font-mono text-gray-700 dark:text-slate-300">{act.ip_address}</span>
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-gray-100 dark:border-[#1A1A1A] flex justify-end">
              <button
                type="button"
                onClick={() => setActivityModalUser(null)}
                className="px-5 py-2 bg-gray-900 hover:bg-gray-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-md text-xs font-bold cursor-pointer"
              >
                Close History
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* ── Floating Notification Toast ─────────────────────── */}
      {toastNotification.show &&
        createPortal(
          <aside
            aria-live="polite"
            className="fixed top-20 right-4 sm:right-6 z-[9999] max-w-sm w-[calc(100vw-2.5rem)] animate-in fade-in slide-in-from-top-3 duration-200"
          >
            <div
              className={`flex items-start gap-3 rounded-lg border p-3.5 shadow-xl bg-white dark:bg-[#111111] ${
                toastNotification.type === 'error'
                  ? 'border-rose-200 dark:border-rose-800/60'
                  : 'border-emerald-200 dark:border-emerald-800/60'
              }`}
            >
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
                  toastNotification.type === 'error'
                    ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 border-rose-200 dark:border-rose-800/60'
                    : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60'
                }`}
              >
                {toastNotification.type === 'error' ? (
                  <AlertCircle className="h-4 w-4" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-gray-900 dark:text-slate-100">
                    {toastNotification.title}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setToastNotification((prev) => ({ ...prev, show: false }))}
                    className="rounded-md p-1 text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 hover:bg-gray-100 dark:hover:bg-white/10 transition cursor-pointer"
                    aria-label="Close notification"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-gray-600 dark:text-slate-300 leading-relaxed">
                  {toastNotification.message}
                </p>
              </div>
            </div>
          </aside>,
          document.body
        )}

    </div>
  );
};

