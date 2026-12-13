import type React from 'react';
import type { User } from '../types';

export const isNaMiddleName = (middleName?: string | null): boolean => {
  const clean = (middleName || '').trim().toUpperCase();
  return clean === 'N/A' || clean === 'NA' || clean === 'N.A.' || clean === 'NONE';
};

export const normalizeMiddleNameInput = (middleName?: string | null): string => {
  const clean = (middleName || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!clean) return '';
  if (isNaMiddleName(clean)) return 'N/A';
  return clean;
};

export const isValidFullMiddleName = (middleName?: string | null): boolean => {
  const norm = normalizeMiddleNameInput(middleName);
  if (!norm) return false;
  if (norm === 'N/A') return true;
  const lettersOnly = norm.replace(/[^A-ZÑ]/g, '');
  return lettersOnly.length >= 2;
};

export const getStudentBaseNameKey = (
  student: Partial<User> | { first_name?: string; last_name?: string } | null | undefined
): string => {
  if (!student) return '';
  const ln = (student.last_name || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const fn = (student.first_name || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!ln || !fn) return '';
  return `${ln}|${fn}`;
};

export const getDuplicateStudentBaseNameKeys = (
  students: Array<Partial<User> | { first_name?: string; last_name?: string }>
): Set<string> => {
  const counts = new Map<string, number>();
  students.forEach((s) => {
    const key = getStudentBaseNameKey(s);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  });
  const dups = new Set<string>();
  counts.forEach((count, key) => {
    if (count > 1) dups.add(key);
  });
  return dups;
};

/**
 * Format student name to the standard academic / DepEd format:
 * LASTNAME, FIRSTNAME M.I. (or LASTNAME, FIRSTNAME FULL_MIDDLE when fullMiddle=true).
 * Treats explicit 'N/A' middle names as absent for display.
 */
export const formatStudentName = (
  student: Partial<User> | { first_name?: string; last_name?: string; middle_name?: string; full_name?: string } | string | null | undefined,
  options?: { fullMiddle?: boolean }
): string => {
  if (!student) return '';

  if (typeof student === 'string') {
    const trimmed = student.trim();
    if (trimmed.includes(',')) {
      return trimmed.toUpperCase();
    }
    const { lastName, firstName } = extractLastNameAndFirstName(trimmed);
    if (lastName && firstName) {
      return `${lastName.toUpperCase()}, ${firstName.toUpperCase()}`;
    }
    return trimmed.toUpperCase();
  }

  const ln = (student.last_name || '').toUpperCase().trim();
  const fn = (student.first_name || '').toUpperCase().trim();
  const rawMid = (student.middle_name || '').toUpperCase().trim();
  let mi = '';
  if (rawMid && !isNaMiddleName(rawMid)) {
    mi = options?.fullMiddle ? rawMid : `${rawMid[0]}.`;
  }

  if (ln && fn) {
    return `${ln}, ${fn}${mi ? ' ' + mi : ''}`;
  }
  if (ln) {
    return ln;
  }
  if (fn) {
    return `${fn}${mi ? ' ' + mi : ''}`;
  }

  if (student.full_name) {
    const { lastName, firstName } = extractLastNameAndFirstName(student.full_name);
    if (lastName && firstName) {
      return `${lastName.toUpperCase()}, ${firstName.toUpperCase()}`;
    }
  }

  return (student.full_name || '').toUpperCase().trim();
};

/**
 * Format a student's name for tables/lists, automatically expanding to the full Middle Name
 * whenever another student shares the same First + Last name.
 */
export const formatDisambiguatedStudentName = (
  student: Partial<User> | { first_name?: string; last_name?: string; middle_name?: string; full_name?: string },
  duplicateBaseKeys?: Set<string>
): string => {
  const baseKey = getStudentBaseNameKey(student);
  const needsFullMiddle = Boolean(baseKey && duplicateBaseKeys?.has(baseKey));
  if (needsFullMiddle) {
    return formatStudentName(student, { fullMiddle: true });
  }
  if (student.full_name && student.full_name.trim()) {
    return student.full_name;
  }
  return formatStudentName(student);
};

/**
 * Extract the default profile initial (first letter of the first name) for a user or student.
 * For example:
 * - 'SANTIAGO, JUAN' -> 'J'
 * - 'JUAN SANTIAGO' -> 'J'
 * - 'CLERIGO, RAYVIN C.' -> 'R'
 * - { first_name: 'Juan', last_name: 'Santiago' } -> 'J'
 */
export const getUserInitial = (
  userOrName:
    | Partial<User>
    | {
        last_name?: string;
        first_name?: string;
        middle_name?: string;
        username?: string;
        full_name?: string;
        name?: string;
        email?: string;
      }
    | string
    | null
    | undefined
): string => {
  if (!userOrName) return 'U';

  if (typeof userOrName === 'string') {
    const trimmed = userOrName.trim();
    if (!trimmed) return 'U';

    // Academic format: 'LASTNAME, FIRSTNAME M.I.' -> take first letter of FIRSTNAME (after comma)
    if (trimmed.includes(',')) {
      const afterComma = trimmed.split(',')[1]?.trim();
      if (afterComma) {
        const firstWord = afterComma.split(/\s+/)[0]?.replace(/[^a-zA-Z0-9]/g, '');
        if (firstWord && firstWord.length > 0) {
          return firstWord[0].toUpperCase();
        }
      }
      // Fallback to before comma if after comma is empty
      const beforeComma = trimmed.split(',')[0].trim().replace(/[^a-zA-Z0-9]/g, '');
      if (beforeComma.length > 0) {
        return beforeComma[0].toUpperCase();
      }
    }

    // Natural order or single name: 'JUAN SANTIAGO' or 'JUAN' -> first word is the first name
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length > 0) {
      const firstWord = words[0].replace(/[^a-zA-Z0-9]/g, '');
      if (firstWord.length > 0) {
        return firstWord[0].toUpperCase();
      }
    }

    const clean = trimmed.replace(/[^a-zA-Z0-9]/g, '');
    return clean ? clean[0].toUpperCase() : 'U';
  }

  // Object case: prioritize user's first name
  const fn = (userOrName.first_name || '').trim().replace(/[^a-zA-Z0-9]/g, '');
  if (fn.length > 0) {
    return fn[0].toUpperCase();
  }

  // If full_name or name is available, parse first name from it
  const candidate = userOrName.full_name || (userOrName as any).name;
  if (candidate && typeof candidate === 'string') {
    const initial = getUserInitial(candidate);
    if (initial && initial !== 'U') return initial;
  }

  const un = (userOrName.username || '').trim().replace(/[^a-zA-Z0-9]/g, '');
  if (un.length > 0) {
    return un[0].toUpperCase();
  }

  const em = (userOrName.email || '').trim().replace(/[^a-zA-Z0-9]/g, '');
  if (em.length > 0) {
    return em[0].toUpperCase();
  }

  // Fallback to last name if no first name or username is available
  const ln = (userOrName.last_name || '').trim().replace(/[^a-zA-Z0-9]/g, '');
  if (ln.length > 0) {
    return ln[0].toUpperCase();
  }

  return 'U';
};

/**
 * Default avatar initial for students and users.
 * Uses the first letter of their first name (e.g. 'CLERIGO, RAYVIN C.' -> 'R').
 * Maintained for backward compatibility across all student and user roster tables.
 */
export const getStudentInitials = (
  nameOrUser:
    | Partial<User>
    | {
        last_name?: string;
        first_name?: string;
        middle_name?: string;
        username?: string;
        full_name?: string;
        name?: string;
        email?: string;
      }
    | string
    | null
    | undefined
): string => {
  return getUserInitial(nameOrUser);
};

/**
 * Simple, neutral color for all student avatars.
 * Clean light gray background with dark charcoal text matching the reference design.
 */
export const DEFAULT_STUDENT_AVATAR_COLOR =
  'bg-gray-100 text-gray-700 dark:bg-slate-800 dark:text-slate-200 border border-gray-200/60 dark:border-slate-700/60';

export const AVATAR_COLORS = [
  DEFAULT_STUDENT_AVATAR_COLOR,
];

export const buildAvatarColorMap = (
  _allStudents?: (Partial<User> | { id?: string | number; full_name?: string; name?: string; last_name?: string; first_name?: string } | string)[]
): ((studentOrName: Partial<User> | { id?: string | number; full_name?: string; name?: string; last_name?: string; first_name?: string } | string | null | undefined) => string) => {
  return () => DEFAULT_STUDENT_AVATAR_COLOR;
};

/**
 * Get the simple, neutral avatar color for a student or student name.
 */
export const getStudentAvatarColor = (
  _studentOrName?: Partial<User> | { id?: string | number; full_name?: string; name?: string; last_name?: string; first_name?: string } | string | null | undefined,
  _allStudents?: (Partial<User> | { id?: string | number; full_name?: string; name?: string; last_name?: string; first_name?: string } | string)[]
): string => {
  return DEFAULT_STUDENT_AVATAR_COLOR;
};

export const getTutorAvatarColor = getStudentAvatarColor;
/** @deprecated Use role-aware helpers below for non-student roles */
export const getUserAvatarColor = getStudentAvatarColor;

// ─── Role-Aware Avatar Color Helpers ─────────────────────────────────────────

/**
 * Returns true only when the role is 'student'.
 * Everything else — including null/undefined (SuperAdmin) and any unknown
 * future role — is treated as staff and gets the brand-color avatar.
 * Fail-safe: unknown roles → brand color, never a random palette hue.
 */
export const isStudentRole = (role: string | null | undefined): boolean =>
  role === 'student';

/**
 * Returns a React CSSProperties object that paints a staff avatar
 * with the live `--brand` CSS variable.
 *
 * ⚠️ CONTRAST NOTE: white text (#fff) passes WCAG AA against the default
 * ARALert brand (#0052B7, contrast ≈ 7.4:1). If the brand is ever changed
 * to a much lighter hue (yellows, light cyans, pastels), white text may
 * fail contrast. At that point, switch `color` below to a dark text token.
 *
 * Do NOT copy the hex out of this function — always reference `var(--brand)`
 * so a theme change in theme.css updates all staff avatars automatically.
 */
export const getStaffAvatarStyle = (): React.CSSProperties => ({
  background: 'var(--brand)',
  color: '#fff',
});

/**
 * Role-aware avatar color resolver for any user record.
 *
 * Returns one of two shapes depending on role:
 *  - student  → `{ kind: 'class', value: string }` — a Tailwind class string
 *                to spread as `className` on the avatar div.
 *  - staff/unknown → `{ kind: 'style', value: React.CSSProperties }` — inline
 *                style referencing `var(--brand)` live.
 *
 * Usage in JSX:
 * ```tsx
 * const av = getUserAvatarColorResolved(user);
 * <div
 *   className={av.kind === 'class' ? `... ${av.value}` : '...'}
 *   style={av.kind === 'style' ? av.value : undefined}
 * >
 *   {initial}
 * </div>
 * ```
 */
export const getUserAvatarColorResolved = (
  user: Partial<User> | { role?: string | null; id?: string | number; first_name?: string; last_name?: string; full_name?: string } | null | undefined
): { kind: 'class'; value: string } | { kind: 'style'; value: React.CSSProperties } => {
  if (user && isStudentRole((user as any).role)) {
    return { kind: 'class', value: getStudentAvatarColor(user) };
  }
  return { kind: 'style', value: getStaffAvatarStyle() };
};

/**
 * Returns an array of the latest N school weekdays (Monday–Friday) ending on or before refDate.
 * Skips weekends (Saturday and Sunday) so that educational charts track active school days.
 * The returned array is sorted in chronological order (oldest to newest).
 */
export const getRecentSchoolWeekdays = (count: number, refDate: Date = new Date()): Date[] => {
  const days: Date[] = [];
  const curr = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  while (days.length < count) {
    const dayOfWeek = curr.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      days.unshift(new Date(curr));
    }
    curr.setDate(curr.getDate() - 1);
  }
  return days;
};

/**
 * Splits a full name or single string into { lastName, firstName }.
 * Supports "LAST, FIRST", "FIRST LAST", and multi-part Filipino surnames (e.g., "DELA CRUZ", "DE GUZMAN", "SAN JUAN").
 */
export function extractLastNameAndFirstName(fullName: string): { lastName: string; firstName: string } {
  if (!fullName) return { lastName: '', firstName: '' };
  const trimmed = fullName.trim();
  if (trimmed.includes(',')) {
    const [last, ...rest] = trimmed.split(',');
    return { lastName: last.trim(), firstName: rest.join(',').trim() };
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length <= 1) return { lastName: trimmed, firstName: '' };

  const multiWordPrefixes = [
    'DE', 'DEL', 'DELA', 'DE LA', 'SAN', 'SANTA', 'SANTO', 'DELOS', 'DE LOS',
    'VAN', 'VON', 'AL', 'EL', 'MC', 'MAC', 'DA', 'DOS', 'DAS', 'DI', 'DU'
  ];
  for (let i = 0; i < parts.length - 1; i++) {
    const candidate = parts.slice(i, parts.length - 1).join(' ').toUpperCase();
    if (multiWordPrefixes.includes(candidate)) {
      return {
        lastName: parts.slice(i).join(' '),
        firstName: parts.slice(0, i).join(' '),
      };
    }
  }

  const lastName = parts[parts.length - 1];
  const firstName = parts.slice(0, parts.length - 1).join(' ');
  return { lastName, firstName };
};

/**
 * Standard comparator to sort any user, student, or name string by LAST NAME ascending,
 * breaking ties with first name.
 */
export const compareNamesByLastName = (
  a: Partial<User> | { first_name?: string; last_name?: string; full_name?: string; user_name?: string; student_name?: string; name?: string } | string | null | undefined,
  b: Partial<User> | { first_name?: string; last_name?: string; full_name?: string; user_name?: string; student_name?: string; name?: string } | string | null | undefined
): number => {
  const parseName = (item: any) => {
    if (!item) return { last: '', first: '' };
    if (typeof item === 'string') {
      const { lastName, firstName } = extractLastNameAndFirstName(item);
      return { last: lastName, first: firstName };
    }
    if (typeof item === 'object') {
      if (item.last_name || item.first_name) {
        return { last: item.last_name || '', first: item.first_name || '' };
      }
      const candidateStr = item.full_name || item.student_name || item.user_name || item.name;
      if (candidateStr && typeof candidateStr === 'string') {
        const { lastName, firstName } = extractLastNameAndFirstName(candidateStr);
        return { last: lastName, first: firstName };
      }
    }
    return { last: '', first: '' };
  };

  const parsedA = parseName(a);
  const parsedB = parseName(b);

  const lastCmp = parsedA.last.localeCompare(parsedB.last, undefined, { numeric: true, sensitivity: 'base' });
  if (lastCmp !== 0) return lastCmp;
  return parsedA.first.localeCompare(parsedB.first, undefined, { numeric: true, sensitivity: 'base' });
};

/**
 * Format reviewer label for profile edit request feedback:
 * e.g. "Super Admin LEINARDT" or "Admin JOHN"
 */
export const getReviewerLabel = (
  req?: {
    reviewed_by_role?: string | null;
    required_reviewer_role?: 'admin' | 'superadmin' | string;
    reviewed_by_first_name?: string | null;
    reviewed_by_name?: string | null;
  } | null
): string => {
  if (!req) return 'Admin';
  const role = req.reviewed_by_role || (req.required_reviewer_role === 'superadmin' ? 'Super Admin' : 'Admin');
  let firstName = (req.reviewed_by_first_name || '').trim();
  if (!firstName && req.reviewed_by_name) {
    const raw = req.reviewed_by_name.trim();
    if (raw.includes(',')) {
      const afterComma = raw.split(',')[1]?.trim() || '';
      firstName = afterComma.split(/\s+/)[0] || '';
    } else {
      firstName = raw.split(/\s+/)[0] || '';
    }
  }
  return firstName ? `${role} ${firstName}` : role;
};

/**
 * Formats the active date/period range displayed between the left (<) and right (>)
 * chart navigation buttons for Day (10 school days), Week (6 school weeks), or Month (6 months).
 */
export const formatChartPeriodRange = (
  filter: 'day' | 'week' | 'month',
  pageOffset: number = 0,
  refDate: Date = new Date()
): string => {
  const now = refDate;
  const oneDay = 24 * 60 * 60 * 1000;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const formatDate = (date: Date) =>
    date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  if (filter === 'day') {
    const count = 10 * (pageOffset + 1);
    const allSchoolDays = getRecentSchoolWeekdays(count, now);
    const schoolDays = allSchoolDays.slice(0, 10);
    if (schoolDays.length === 0) return '';
    const first = schoolDays[0];
    const last = schoolDays[schoolDays.length - 1];
    return `${formatDate(first)} – ${formatDate(last)}`;
  }

  const periodCount = 6;
  const totalOffsetFirst = (periodCount - 1) + pageOffset * periodCount;
  const totalOffsetLast = pageOffset * periodCount;

  if (filter === 'month') {
    const firstMonth = new Date(now.getFullYear(), now.getMonth() - totalOffsetFirst, 1);
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - totalOffsetLast, 1);
    const firstMonthShort = firstMonth.toLocaleDateString('en-US', { month: 'short' });
    const lastMonthShort = lastMonth.toLocaleDateString('en-US', { month: 'short' });
    const firstYear = firstMonth.getFullYear();
    const lastYear = lastMonth.getFullYear();
    if (firstYear === lastYear) {
      return `${firstMonthShort} – ${lastMonthShort} ${lastYear}`;
    }
    return `${firstMonthShort} ${firstYear} – ${lastMonthShort} ${lastYear}`;
  }

  // week (Monday of first week to Friday of last week)
  const dayOfWeek = now.getDay();
  const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const currentWeekMon = new Date(startOfToday.getTime() + diffToMon * oneDay);
  const firstMon = new Date(currentWeekMon.getTime() - totalOffsetFirst * 7 * oneDay);
  const lastMon = new Date(currentWeekMon.getTime() - totalOffsetLast * 7 * oneDay);
  const lastFri = new Date(lastMon.getTime() + 4 * oneDay);
  return `${formatDate(firstMon)} – ${formatDate(lastFri)}`;
};


