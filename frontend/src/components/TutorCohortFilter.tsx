import React, { useEffect, useMemo, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';
import type { User } from '../types';
import {
  buildTutorClassSections,
  type TutorHandledClassSection,
} from '../utils/tutorCohortHelpers';

export interface TutorCohortFilterProps {
  user: User | null;
  students?: User[];
  isLoading?: boolean;
  selectedAralLevel: 'all' | 'basic' | 'plus' | 'summer';
  onSelectAralLevel: (level: 'all' | 'basic' | 'plus' | 'summer') => void;
  selectedSubject: string;
  onSelectSubject: (subject: string) => void;
  selectedCohort: string;
  onSelectCohort: (cohort: string) => void;
  onSelectClass?: (level: 'all' | 'basic' | 'plus' | 'summer', subject: string, cohort: string) => void;
  allowAll?: boolean;
  title?: string;
}

export const TutorCohortFilter: React.FC<TutorCohortFilterProps> = ({
  user,
  students,
  isLoading = false,
  selectedAralLevel,
  onSelectAralLevel,
  selectedSubject,
  onSelectSubject,
  selectedCohort,
  onSelectCohort,
  onSelectClass,
  allowAll = false,
  title,
}) => {
  // Build concrete classes handled by the tutor with their respective students
  const classSections = useMemo<TutorHandledClassSection<User>[]>(() => {
    return buildTutorClassSections(user, students || []);
  }, [user, students]);

  // Determine active selected class key
  const activeClassKey = useMemo<string>(() => {
    const isAllAral = !selectedAralLevel || selectedAralLevel.toLowerCase() === 'all';
    const isAllSubject = !selectedSubject || selectedSubject.toLowerCase() === 'all';
    const isAllCohort =
      !selectedCohort ||
      selectedCohort.toLowerCase() === 'all' ||
      selectedCohort.toUpperCase() === 'ALL - ALL';

    if (isAllAral && isAllSubject && isAllCohort) {
      return allowAll ? 'ALL' : (classSections[0]?.key || 'ALL');
    }

    const directMatch = classSections.find((c) => {
      const matchAral = isAllAral || c.aralLevel.toLowerCase() === selectedAralLevel.toLowerCase();
      const matchSubj = isAllSubject || c.subject.toLowerCase() === selectedSubject.toLowerCase();
      const matchCohort = isAllCohort || c.cohort.toUpperCase() === selectedCohort.toUpperCase();
      return matchAral && matchSubj && matchCohort;
    });

    if (directMatch) return directMatch.key;

    // Fallback: match by cohort if available
    if (!isAllCohort) {
      const cohortMatch = classSections.find(
        (c) => c.cohort.toUpperCase() === selectedCohort.toUpperCase()
      );
      if (cohortMatch) return cohortMatch.key;
    }

    return allowAll ? 'ALL' : (classSections[0]?.key || 'ALL');
  }, [selectedAralLevel, selectedSubject, selectedCohort, classSections, allowAll]);

  // If allowAll is false and active selection is ALL, auto-select the first class
  useEffect(() => {
    if (!allowAll && activeClassKey === 'ALL' && classSections.length > 0) {
      const first = classSections[0];
      if (onSelectClass) {
        onSelectClass(first.aralLevel, first.subject, first.cohort);
      } else {
        onSelectAralLevel(first.aralLevel);
        onSelectSubject(first.subject);
        onSelectCohort(first.cohort);
      }
    }
  }, [allowAll, activeClassKey, classSections, onSelectAralLevel, onSelectSubject, onSelectCohort, onSelectClass]);

  // Handle class selection
  const handleClassSelect = (key: string) => {
    if (key === 'ALL') {
      if (onSelectClass) {
        onSelectClass('all', 'all', 'ALL - ALL');
      } else {
        onSelectAralLevel('all');
        onSelectSubject('all');
        onSelectCohort('ALL - ALL');
      }
      return;
    }

    const match = classSections.find((c) => c.key === key);
    if (match) {
      if (onSelectClass) {
        onSelectClass(match.aralLevel, match.subject, match.cohort);
      } else {
        onSelectAralLevel(match.aralLevel);
        onSelectSubject(match.subject);
        onSelectCohort(match.cohort);
      }
    }
  };

  const [isOpen, setIsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [topbarSlot, setTopbarSlot] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' ? document.getElementById('tutor-topbar-class-slot') : null
  );

  useEffect(() => {
    if (!topbarSlot && typeof document !== 'undefined') {
      setTopbarSlot(document.getElementById('tutor-topbar-class-slot'));
    }
  }, [topbarSlot]);

  const toggleMenu = () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const desiredWidth = Math.min(Math.max(rect.width, 280), Math.min(400, window.innerWidth - 24));
      const clampedLeft = Math.max(12, Math.min(rect.left, window.innerWidth - desiredWidth - 12));
      setMenuPos({
        top: rect.bottom + 6,
        left: clampedLeft,
        width: desiredWidth,
      });
    }
    setIsOpen(true);
  };

  // Close dropdown on outside click, Escape, scroll, or resize
  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const handleResizeOrScroll = () => setIsOpen(false);

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResizeOrScroll);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResizeOrScroll);
    };
  }, [isOpen]);

  const activeClassLabel = useMemo(() => {
    if (activeClassKey === 'ALL') {
      return 'All Classes';
    }
    const match = classSections.find((c) => c.key === activeClassKey);
    return match?.label || classSections[0]?.label || 'Select class';
  }, [activeClassKey, classSections]);

  const dropdownPortal =
    isOpen && menuPos
      ? createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              zIndex: 99999,
            }}
            className="rounded-xl border border-gray-200 dark:border-[#222222] bg-white dark:bg-[#111111] shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-100"
          >
            <div className="px-3 py-2 border-b border-gray-100 dark:border-[#1E1E1E] bg-gray-50/70 dark:bg-[#151515]">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                {title || 'Switch Handled Class'}
              </p>
            </div>
            <div
              role="listbox"
              aria-label="Handled Classes"
              className="max-h-64 overflow-y-auto dropdown-scroll p-1.5 flex flex-col gap-0.5"
            >
              {allowAll && (
                <button
                  type="button"
                  role="option"
                  aria-selected={activeClassKey === 'ALL'}
                  onClick={() => {
                    handleClassSelect('ALL');
                    setIsOpen(false);
                  }}
                  className={`w-full max-w-full flex items-center justify-between text-left rounded-lg px-2.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                    activeClassKey === 'ALL'
                      ? 'bg-[var(--brand-light)] text-[var(--brand-dark)] dark:bg-blue-950/60 dark:text-blue-300'
                      : 'text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-[#1A1A1A]'
                  }`}
                  title="ALL HANDLED CLASSES (OVERALL VIEW)"
                >
                  <span className="truncate">ALL HANDLED CLASSES (OVERALL VIEW)</span>
                  {activeClassKey === 'ALL' && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--brand)] dark:text-blue-400 ml-2" />}
                </button>
              )}
              {classSections.map((cls) => {
                const isSelected = activeClassKey === cls.key;
                return (
                  <button
                    key={cls.key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      handleClassSelect(cls.key);
                      setIsOpen(false);
                    }}
                    className={`w-full max-w-full flex items-center justify-between text-left rounded-lg px-2.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--brand-light)] text-[var(--brand-dark)] dark:bg-blue-950/60 dark:text-blue-300'
                        : 'text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-[#1A1A1A]'
                    }`}
                    title={cls.label}
                  >
                    <span className="truncate">{cls.label}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--brand)] dark:text-blue-400 ml-2" />}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )
      : null;

  const topbarControl = (
    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 max-w-full">
      <span
        className="text-black dark:text-white opacity-40 text-sm sm:text-base md:text-lg font-bold select-none shrink-0"
        style={{
          fontFamily: 'var(--font-heading)',
          letterSpacing: '-0.02em',
          lineHeight: 1.2,
        }}
        aria-hidden="true"
      >
        /
      </span>
      {isLoading && classSections.length === 0 ? (
        <div className="h-7 w-28 sm:w-44 rounded-md bg-gray-200 dark:bg-gray-800 animate-pulse" />
      ) : (
        <button
          ref={triggerRef}
          type="button"
          id="tutor-class-selector"
          onClick={toggleMenu}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-label="Select class to view or record"
          title={activeClassKey === 'ALL' ? 'ALL HANDLED CLASSES (OVERALL VIEW)' : activeClassLabel}
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 text-[11px] sm:text-xs font-bold transition-all cursor-pointer min-w-0 max-w-[140px] xs:max-w-[180px] sm:max-w-[260px] md:max-w-[330px] lg:max-w-[400px] ${
            isOpen
              ? 'border-[var(--brand)] bg-[var(--brand)]/5 text-[var(--brand)] dark:border-blue-500/60 dark:bg-blue-950/30 dark:text-blue-300 ring-2 ring-[var(--brand)]/15'
              : 'border-gray-200/90 dark:border-[#242424] bg-gray-50/80 dark:bg-[#141414] text-gray-800 dark:text-slate-100 hover:border-gray-300 dark:hover:border-[#333333] hover:bg-white dark:hover:bg-[#1A1A1A]'
          }`}
        >
          <span className="truncate">{activeClassLabel}</span>
          <ChevronDown
            className={`shrink-0 w-3.5 h-3.5 text-gray-400 dark:text-slate-500 transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-[var(--brand)] dark:text-blue-400' : ''
            }`}
          />
        </button>
      )}
    </div>
  );

  if (topbarSlot) {
    return (
      <>
        {createPortal(topbarControl, topbarSlot)}
        {dropdownPortal}
      </>
    );
  }

  return (
    <div className="w-full flex items-center">
      {topbarControl}
      {dropdownPortal}
    </div>
  );
};

export default TutorCohortFilter;
