import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, useOutletContext } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import type { LandingSectionId, PublicLayoutContext } from '../../layouts/PublicLayout';
import LogoImg from '../../assets/ARALert_Logo_LIGHT.png';
import { AnimatedCounter } from '../../components/AnimatedCounter';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Info,
  Pencil,
  X,
} from 'lucide-react';

interface FAQItem {
  id: number;
  questionNumber: string;
  question: string;
  topic: string;
  answer: string;
}

const SLIDES: ReadonlyArray<{ id: LandingSectionId; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'about', label: 'About' },
  { id: 'features', label: 'Features' },
  { id: 'faq', label: 'FAQ' },
];

type FloatingIconKind = 'book' | 'pencil' | 'cap';

const FALLING_BG_ITEMS: ReadonlyArray<{
  id: number;
  kind: FloatingIconKind;
  left: string;
  size: number;
  duration: number;
  delay: number;
  drift: number;
  startRot: number;
  endRot: number;
  desktopOnly?: boolean;
}> = [
  { id: 1, kind: 'book', left: '5%', size: 28, duration: 24, delay: -4, drift: 18, startRot: -12, endRot: 22 },
  { id: 2, kind: 'pencil', left: '12%', size: 22, duration: 20, delay: -14, drift: -14, startRot: 15, endRot: -25, desktopOnly: true },
  { id: 3, kind: 'cap', left: '20%', size: 26, duration: 27, delay: -8, drift: 16, startRot: -18, endRot: 18 },
  { id: 4, kind: 'book', left: '29%', size: 30, duration: 29, delay: -21, drift: -16, startRot: 8, endRot: -20, desktopOnly: true },
  { id: 5, kind: 'pencil', left: '38%', size: 21, duration: 22, delay: -3, drift: 12, startRot: -20, endRot: 24 },
  { id: 6, kind: 'cap', left: '47%', size: 27, duration: 26, delay: -16, drift: -18, startRot: 10, endRot: -18, desktopOnly: true },
  { id: 7, kind: 'book', left: '56%', size: 26, duration: 25, delay: -11, drift: 15, startRot: -10, endRot: 26 },
  { id: 8, kind: 'pencil', left: '64%', size: 23, duration: 21, delay: -19, drift: -12, startRot: 22, endRot: -14, desktopOnly: true },
  { id: 9, kind: 'cap', left: '72%', size: 26, duration: 28, delay: -6, drift: 20, startRot: -15, endRot: 20 },
  { id: 10, kind: 'book', left: '80%', size: 32, duration: 30, delay: -23, drift: -14, startRot: 12, endRot: -24, desktopOnly: true },
  { id: 11, kind: 'pencil', left: '88%', size: 22, duration: 23, delay: -13, drift: 14, startRot: -22, endRot: 16 },
  { id: 12, kind: 'cap', left: '94%', size: 28, duration: 26, delay: -2, drift: -16, startRot: 18, endRot: -22, desktopOnly: true },
];

type SampleAnalyticsTab = 'overall' | 'attendance' | 'score';
type SamplePeriod = 'day' | 'week' | 'month';

const SAMPLE_RISK_BY_PERIOD: Record<
  SamplePeriod,
  ReadonlyArray<{ label: string; period: string; high: number; moderate: number; low: number }>
> = {
  day: [
    { label: 'Mon', period: 'Mon, Nov 9', high: 6, moderate: 8, low: 14 },
    { label: 'Tue', period: 'Tue, Nov 10', high: 5, moderate: 8, low: 15 },
    { label: 'Wed', period: 'Wed, Nov 11', high: 4, moderate: 8, low: 16 },
    { label: 'Thu', period: 'Thu, Nov 12', high: 4, moderate: 7, low: 17 },
    { label: 'Fri', period: 'Fri, Nov 13', high: 3, moderate: 7, low: 18 },
  ],
  week: [
    { label: 'Oct 5', period: 'Oct 5 – 9', high: 12, moderate: 10, low: 6 },
    { label: 'Oct 12', period: 'Oct 12 – 16', high: 10, moderate: 10, low: 8 },
    { label: 'Oct 19', period: 'Oct 19 – 23', high: 8, moderate: 9, low: 11 },
    { label: 'Oct 26', period: 'Oct 26 – 30', high: 6, moderate: 9, low: 13 },
    { label: 'Nov 2', period: 'Nov 2 – 6', high: 4, moderate: 8, low: 16 },
    { label: 'Nov 9', period: 'Nov 9 – 13', high: 3, moderate: 7, low: 18 },
  ],
  month: [
    { label: 'Aug', period: 'August', high: 15, moderate: 9, low: 4 },
    { label: 'Sep', period: 'September', high: 11, moderate: 10, low: 7 },
    { label: 'Oct', period: 'October', high: 6, moderate: 9, low: 13 },
    { label: 'Nov', period: 'November', high: 3, moderate: 7, low: 18 },
  ],
};

const SAMPLE_ATTENDANCE_BY_PERIOD: Record<
  SamplePeriod,
  ReadonlyArray<{ label: string; period: string; value: number }>
> = {
  day: [
    { label: 'Mon', period: 'Mon, Nov 9', value: 82.1 },
    { label: 'Tue', period: 'Tue, Nov 10', value: 85.7 },
    { label: 'Wed', period: 'Wed, Nov 11', value: 89.3 },
    { label: 'Thu', period: 'Thu, Nov 12', value: 85.7 },
    { label: 'Fri', period: 'Fri, Nov 13', value: 92.9 },
  ],
  week: [
    { label: 'Oct 5', period: 'Oct 5 – 9', value: 74.0 },
    { label: 'Oct 12', period: 'Oct 12 – 16', value: 78.5 },
    { label: 'Oct 19', period: 'Oct 19 – 23', value: 82.0 },
    { label: 'Oct 26', period: 'Oct 26 – 30', value: 85.5 },
    { label: 'Nov 2', period: 'Nov 2 – 6', value: 87.2 },
    { label: 'Nov 9', period: 'Nov 9 – 13', value: 88.4 },
  ],
  month: [
    { label: 'Aug', period: 'August', value: 72.5 },
    { label: 'Sep', period: 'September', value: 79.0 },
    { label: 'Oct', period: 'October', value: 84.2 },
    { label: 'Nov', period: 'November', value: 88.4 },
  ],
};

const SAMPLE_SCORE_BY_PERIOD: Record<
  SamplePeriod,
  ReadonlyArray<{ label: string; period: string; value: number }>
> = {
  day: [
    { label: 'Mon', period: 'Mon, Nov 9', value: 76.5 },
    { label: 'Tue', period: 'Tue, Nov 10', value: 79.0 },
    { label: 'Wed', period: 'Wed, Nov 11', value: 81.8 },
    { label: 'Thu', period: 'Thu, Nov 12', value: 83.2 },
    { label: 'Fri', period: 'Fri, Nov 13', value: 84.5 },
  ],
  week: [
    { label: 'Oct 5', period: 'Oct 5 – 9', value: 66.0 },
    { label: 'Oct 12', period: 'Oct 12 – 16', value: 71.5 },
    { label: 'Oct 19', period: 'Oct 19 – 23', value: 75.2 },
    { label: 'Oct 26', period: 'Oct 26 – 30', value: 79.4 },
    { label: 'Nov 2', period: 'Nov 2 – 6', value: 82.1 },
    { label: 'Nov 9', period: 'Nov 9 – 13', value: 84.5 },
  ],
  month: [
    { label: 'Aug', period: 'August', value: 65.0 },
    { label: 'Sep', period: 'September', value: 73.4 },
    { label: 'Oct', period: 'October', value: 79.8 },
    { label: 'Nov', period: 'November', value: 84.5 },
  ],
};

const SAMPLE_CHART_MAX = 30;
const SAMPLE_Y_STEPS = [0, 10, 20, 30] as const;
const SAMPLE_PCT_STEPS = [0, 25, 50, 75, 100] as const;

const SampleRiskRangeInfo: React.FC<{ range: string; align?: 'left' | 'right' }> = ({
  range,
  align = 'right',
}) => (
  <span className="group relative inline-flex">
    <button
      type="button"
      aria-label={`Show ${range} risk range`}
      className="cursor-pointer inline-flex h-4 w-4 items-center justify-center rounded-full text-gray-400 opacity-80 transition hover:bg-black/5 dark:hover:bg-white/10 hover:text-gray-600 dark:hover:text-slate-200 hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-[#0052B7]/30"
    >
      <Info className="h-3 w-3" />
    </button>
    <span
      className={`pointer-events-none absolute bottom-full mb-1.5 z-30 hidden whitespace-nowrap rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 dark:text-white shadow-lg group-hover:block group-focus-within:block ${
        align === 'left' ? 'left-0' : 'right-0'
      }`}
    >
      {range}
    </span>
  </span>
);

const FAQ_DATA: FAQItem[] = [
  {
    id: 1,
    questionNumber: 'Q1',
    topic: 'Mandate & Coverage',
    question: 'What is the primary mandate and coverage of the ARAL Program?',
    answer:
      'Established under Republic Act No. 12028 (Academic Recovery and Accessible Learning Program Act), the ARAL initiative organizes targeted intervention sessions in English, Filipino, Mathematics, and Science for learners at Palanas National Agriculture High School to recover critical academic competencies.',
  },
  {
    id: 2,
    questionNumber: 'Q2',
    topic: 'Risk Detection',
    question: 'How does ARALert automatically identify learners at academic risk?',
    answer:
      'ARALert continuously tracks weekly intervention activity scores (60%) and session attendance records (40%), alongside a 75% minimum attendance threshold. Learners are automatically categorized into Low, Moderate, or High Risk cohorts for timely tutor and school intervention.',
  },
  {
    id: 3,
    questionNumber: 'Q3',
    topic: 'Access & Roles',
    question: 'Who is authorized to access student performance records and evaluations?',
    answer:
      'System access is strictly governed by institutional role: School Principals and Administrators oversee school-wide cohort analytics; Tutors manage their assigned student groups; while Students have individualized access to review their personal score trajectories and attendance records.',
  },
  {
    id: 4,
    questionNumber: 'Q4',
    topic: 'Attendance Security',
    question: 'How does the dynamic QR attendance verification prevent proxy attendance?',
    answer:
      'Tutors conduct time-bounded attendance sessions where learners scan QR codes (with unique student PIN and manual tutor entry as classroom fallbacks), immediately logging verified attendance timestamps without manual paper roll calls.',
  },
  {
    id: 5,
    questionNumber: 'Q5',
    topic: 'Grade Adjustments',
    question: 'Can tutors submit score updates or assessment corrections after submission?',
    answer:
      'Yes. Tutors can update recorded student intervention scores and profile records directly through their portal, while preserving original session dates and recording every modification in the system audit trail for transparency.',
  },
  {
    id: 6,
    questionNumber: 'Q6',
    topic: 'Data Privacy',
    question: 'How does ARALert protect learner data under Philippine privacy laws?',
    answer:
      'All learner records—including Learner Reference Numbers (LRN), academic scores, and attendance logs—are secured under Republic Act No. 10173 (Data Privacy Act of 2012) using encrypted authentication, role-based access control, and comprehensive audit trails.',
  },
];

export const Landing: React.FC = () => {
  const { isAuthenticated, user } = useAuth();
  const outletContext = useOutletContext<PublicLayoutContext | undefined>();
  const [fallbackSection, setFallbackSection] = useState<LandingSectionId>('home');

  const activeSection = outletContext?.activeSection ?? fallbackSection;
  const setActiveSection = outletContext?.setActiveSection ?? setFallbackSection;

  // Keep all FAQ items collapsed until clicked
  const [openFAQ, setOpenFAQ] = useState<number | null>(null);
  const [sampleTab, setSampleTab] = useState<SampleAnalyticsTab>('overall');
  const [samplePeriod, setSamplePeriod] = useState<SamplePeriod>('week');
  const [hoveredSampleIdx, setHoveredSampleIdx] = useState<number | null>(null);
  const [featuresVisitCount, setFeaturesVisitCount] = useState(0);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (activeSection === 'features') {
      setFeaturesVisitCount((c) => c + 1);
    }
  }, [activeSection]);

  const sampleRiskData = SAMPLE_RISK_BY_PERIOD[samplePeriod];
  const sampleLineData =
    sampleTab === 'attendance'
      ? SAMPLE_ATTENDANCE_BY_PERIOD[samplePeriod]
      : SAMPLE_SCORE_BY_PERIOD[samplePeriod];
  const sampleCounterKey = `${featuresVisitCount}_${sampleTab}`;
  const sampleChartKey = `${featuresVisitCount}_${sampleTab}_${samplePeriod}`;

  const activeIndex = Math.max(
    0,
    SLIDES.findIndex((slide) => slide.id === activeSection)
  );

  // Seamless infinite carousel track:
  // [0: FAQ clone, 1: Home, 2: About, 3: Features, 4: FAQ, 5: Home clone]
  const [trackIndex, setTrackIndex] = useState<number>(() => activeIndex + 1);
  const [isTrackAnimated, setIsTrackAnimated] = useState<boolean>(true);
  const trackIndexRef = useRef<number>(trackIndex);
  trackIndexRef.current = trackIndex;
  const trackRef = useRef<HTMLDivElement | null>(null);
  const skipExternalSyncRef = useRef<boolean>(false);

  const finalizeWrapIfNeeded = useCallback(() => {
    const cur = trackIndexRef.current;
    if (cur === SLIDES.length + 1) {
      setIsTrackAnimated(false);
      setTrackIndex(1);
    } else if (cur === 0) {
      setIsTrackAnimated(false);
      setTrackIndex(SLIDES.length);
    }
  }, []);

  // Re-enable CSS transition smoothly after an instant wrap snap
  useEffect(() => {
    if (isTrackAnimated) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setIsTrackAnimated(true);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [isTrackAnimated]);

  // Safety fallback wrap finalizer (e.g., when prefers-reduced-motion disables transitions)
  useEffect(() => {
    if (trackIndex !== 0 && trackIndex !== SLIDES.length + 1) return;
    const timer = window.setTimeout(() => {
      finalizeWrapIfNeeded();
    }, 560);
    return () => window.clearTimeout(timer);
  }, [trackIndex, finalizeWrapIfNeeded]);

  // Sync external navigation (top navbar clicks / hero FAQ button) to real track slots 1..4
  useEffect(() => {
    if (skipExternalSyncRef.current) {
      skipExternalSyncRef.current = false;
      return;
    }
    setIsTrackAnimated(true);
    setTrackIndex(activeIndex + 1);
  }, [activeIndex]);

  const stepSlide = useCallback(
    (delta: 1 | -1) => {
      const curTrack = trackIndexRef.current;
      let nextTrack = curTrack + delta;

      // Handle rapid clicks while already sitting on a wrap clone
      if (nextTrack > SLIDES.length + 1) {
        if (trackRef.current) {
          trackRef.current.style.transition = 'none';
          trackRef.current.style.transform = `translateX(-${1 * 100}%)`;
          void trackRef.current.getBoundingClientRect();
          trackRef.current.style.transition = '';
        }
        nextTrack = 2;
      } else if (nextTrack < 0) {
        if (trackRef.current) {
          trackRef.current.style.transition = 'none';
          trackRef.current.style.transform = `translateX(-${SLIDES.length * 100}%)`;
          void trackRef.current.getBoundingClientRect();
          trackRef.current.style.transition = '';
        }
        nextTrack = SLIDES.length - 1;
      }

      const nextRealIndex = (nextTrack - 1 + SLIDES.length) % SLIDES.length;
      skipExternalSyncRef.current = true;
      setIsTrackAnimated(true);
      setTrackIndex(nextTrack);
      setActiveSection(SLIDES[nextRealIndex].id);
    },
    [setActiveSection]
  );

  // Collapse open FAQ item whenever navigating away from the FAQ slide
  useEffect(() => {
    if (activeSection !== 'faq' && openFAQ !== null) {
      setOpenFAQ(null);
    }
  }, [activeSection, openFAQ]);

  // Keyboard left/right arrow carousel navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepSlide(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepSlide(-1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [stepSlide]);

  const getDashboardLink = () => {
    if (!user) return '/login';
    if (user.is_superuser) return '/superadmin';
    return `/${user.role}`;
  };

  const toggleFAQ = (id: number) => {
    setOpenFAQ((prev) => (prev === id ? null : id));
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = touchStartX.current - endX;
    touchStartX.current = null;
    if (Math.abs(delta) > 55) {
      stepSlide(delta > 0 ? 1 : -1);
    }
  };

  const renderHomeSlide = (isClone: boolean) => (
    <section
      id={isClone ? undefined : 'home'}
      aria-hidden={isClone || activeSection !== 'home'}
      className={`w-full shrink-0 px-6 sm:px-10 lg:px-20 py-6 sm:py-10 box-border ${
        activeSection !== 'home' ? 'max-h-[540px] overflow-hidden' : ''
      } ${isClone ? 'pointer-events-none select-none' : ''}`}
    >
      <div className="max-w-7xl mx-auto w-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          {/* Left Side: Animated Large Brand Logo */}
          <div className="lg:col-span-5 flex flex-col items-center justify-center">
            <div className="group relative flex flex-col items-center">
              <div className="hero-logo-float">
                <img
                  src={LogoImg}
                  alt={isClone ? '' : 'ARALert Logo'}
                  className="w-40 sm:w-52 md:w-64 lg:w-[290px] xl:w-[330px] h-auto object-contain select-none transition-transform duration-500 ease-out group-hover:scale-[1.04] group-hover:-rotate-2 drop-shadow-[0_20px_40px_rgba(0,82,183,0.16)] dark:drop-shadow-[0_24px_52px_rgba(59,130,246,0.22)] dark:brightness-110"
                />
              </div>
              {/* Synchronized ambient floor shadow */}
              <div
                aria-hidden="true"
                className="hero-logo-shadow mt-6 w-28 sm:w-36 lg:w-44 h-4 rounded-full bg-[#0052B7]/35 dark:bg-blue-400/35 blur-md pointer-events-none"
              />
            </div>
          </div>

          {/* Right Side: Main Hero Copy & Actions */}
          <div className="lg:col-span-7 text-center lg:text-left">
            {isClone ? (
              <div className="font-heading text-5xl sm:text-6xl md:text-7xl lg:text-[5.25rem] font-extrabold tracking-[-0.04em] leading-none select-none text-[#0052B7] dark:text-blue-400 mb-6 sm:mb-7">
                ARALert
              </div>
            ) : (
              <h1 className="font-heading text-5xl sm:text-6xl md:text-7xl lg:text-[5.25rem] font-extrabold tracking-[-0.04em] leading-none select-none text-[#0052B7] dark:text-blue-400 mb-6 sm:mb-7">
                ARALert
              </h1>
            )}

            <p className="max-w-2xl mx-auto lg:mx-0 text-lg sm:text-xl md:text-[1.25rem] leading-[1.7] tracking-[-0.01em] text-slate-600 dark:text-slate-300 font-medium mb-9 sm:mb-10">
              A Student Performance Monitoring and Early Academic Risk Detection System for the ARAL Program of Palanas National Agriculture High School.
            </p>

            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3.5 sm:gap-4">
              <Link
                id={isClone ? undefined : 'hero-portal-cta'}
                to={isAuthenticated ? getDashboardLink() : '/login'}
                tabIndex={!isClone && activeSection === 'home' ? 0 : -1}
                onClick={() => {
                  if (!isClone) window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="group inline-flex items-center justify-center gap-2.5 h-12 px-7 rounded-xl bg-[#0052B7] hover:bg-[#003982] dark:bg-[#0052B7] dark:hover:bg-[#2563EB] text-white font-semibold text-sm sm:text-[15px] whitespace-nowrap cursor-pointer select-none transition-all duration-200 shadow-[0_8px_24px_-6px_rgba(0,82,183,0.42)] hover:shadow-[0_14px_30px_-6px_rgba(0,57,130,0.58)] hover:-translate-y-0.5 active:translate-y-0"
              >
                <span>
                  {isAuthenticated ? 'Go to Dashboard' : 'Access System Portal'}
                </span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform duration-200 shrink-0" />
              </Link>

              <button
                id={isClone ? undefined : 'hero-faq-cta'}
                type="button"
                tabIndex={!isClone && activeSection === 'home' ? 0 : -1}
                onClick={() => {
                  if (!isClone) setActiveSection('faq');
                }}
                className="group inline-flex items-center justify-center h-12 px-7 rounded-xl bg-white/85 dark:bg-white/[0.06] backdrop-blur-md border border-slate-200/90 dark:border-white/15 text-slate-900 dark:text-white hover:border-[#0052B7] dark:hover:border-blue-400 hover:text-[#0052B7] dark:hover:text-blue-400 font-semibold text-sm sm:text-[15px] whitespace-nowrap cursor-pointer select-none transition-all duration-200 shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
              >
                <span>FAQ</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );

  const renderFaqSlide = (isClone: boolean) => (
    <section
      id={isClone ? undefined : 'faq'}
      aria-hidden={isClone || activeSection !== 'faq'}
      className={`w-full shrink-0 px-6 sm:px-10 lg:px-20 py-6 sm:py-10 box-border ${
        activeSection !== 'faq' ? 'max-h-[540px] overflow-hidden' : ''
      } ${isClone ? 'pointer-events-none select-none' : ''}`}
    >
      <div className="max-w-7xl mx-auto w-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start text-left">
          {/* Header Column */}
          <div className="lg:col-span-4">
            <div className="text-xs font-semibold tracking-[0.14em] uppercase text-[#0052B7] dark:text-blue-400 mb-3">
              Frequently Asked Questions
            </div>
            <h2 className="text-2xl sm:text-3xl lg:text-[2.5rem] font-extrabold text-slate-900 dark:text-white tracking-tight leading-[1.15] mb-4">
              Everything you need to know.
            </h2>
            <p className="text-sm sm:text-base lg:text-[17px] text-slate-600 dark:text-slate-300 leading-relaxed">
              Find clear answers regarding ARALert workflows, early risk detection, and attendance verification.
            </p>
          </div>

          {/* Accordion Column */}
          <div className="lg:col-span-8 rounded-2xl bg-white/95 dark:bg-neutral-900/80 backdrop-blur-xl border border-slate-200/90 dark:border-white/15 divide-y divide-slate-200/85 dark:divide-white/10 shadow-[0_10px_28px_rgba(15,23,42,0.08)] dark:shadow-none overflow-hidden">
            {FAQ_DATA.map((faq) => {
              const isOpen = !isClone && openFAQ === faq.id;

              return (
                <div
                  key={faq.id}
                  className={`transition-colors duration-200 ${
                    isOpen
                      ? 'bg-white/60 dark:bg-white/[0.02]'
                      : 'hover:bg-white/40 dark:hover:bg-white/[0.01]'
                  }`}
                >
                  <button
                    type="button"
                    id={isClone ? undefined : `faq-question-${faq.id}`}
                    tabIndex={!isClone && activeSection === 'faq' ? 0 : -1}
                    aria-expanded={isOpen}
                    aria-controls={isClone ? undefined : `faq-answer-${faq.id}`}
                    onClick={() => {
                      if (!isClone) toggleFAQ(faq.id);
                    }}
                    className="w-full flex items-center justify-between gap-4 px-6 sm:px-8 py-4 sm:py-5 text-left cursor-pointer select-none group"
                  >
                    <span
                      className={`text-base sm:text-[17px] font-semibold tracking-tight leading-snug transition-colors ${
                        isOpen
                          ? 'text-[#0052B7] dark:text-blue-400'
                          : 'text-slate-900 dark:text-white group-hover:text-[#0052B7] dark:group-hover:text-blue-400'
                      }`}
                    >
                      {faq.question}
                    </span>

                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-all duration-200 ${
                        isOpen
                          ? 'bg-[#0052B7]/10 dark:bg-blue-400/15 text-[#0052B7] dark:text-blue-400'
                          : 'text-slate-400 dark:text-slate-500 group-hover:text-[#0052B7] dark:group-hover:text-blue-400'
                      }`}
                    >
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-200 ease-out ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </button>

                  <div
                    id={isClone ? undefined : `faq-answer-${faq.id}`}
                    role="region"
                    aria-labelledby={isClone ? undefined : `faq-question-${faq.id}`}
                    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                      isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                    }`}
                  >
                    <div className="overflow-hidden">
                      <p className="px-6 sm:px-8 pb-5 text-sm sm:text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed">
                        {faq.answer}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );

  return (
    <div
      className="landing-canvas relative min-h-[100svh] w-full flex items-center text-slate-900 dark:text-white transition-colors duration-200 pt-20 pb-10 box-border"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Subtle Slowly Falling Open Book, Pencil & Graduation Cap Background */}
      <style>{`
        @keyframes landingIconFall {
          0% {
            transform: translate3d(0, -12vh, 0) rotate(var(--start-rot, -10deg));
            opacity: 0;
          }
          10% {
            opacity: 1;
          }
          50% {
            transform: translate3d(var(--drift-x, 14px), 52vh, 0) rotate(var(--mid-rot, 4deg));
          }
          90% {
            opacity: 1;
          }
          100% {
            transform: translate3d(0, 114vh, 0) rotate(var(--end-rot, 18deg));
            opacity: 0;
          }
        }
        .landing-falling-icon {
          animation-name: landingIconFall;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
          will-change: transform, opacity;
        }
        @media (prefers-reduced-motion: reduce) {
          .landing-falling-icon {
            display: none !important;
          }
        }
      `}</style>
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-[1] overflow-hidden"
      >
        {FALLING_BG_ITEMS.map((item) => {
          const IconComp =
            item.kind === 'book' ? BookOpen : item.kind === 'pencil' ? Pencil : GraduationCap;
          const midRot = Math.round((item.startRot + item.endRot) / 2);
          return (
            <div
              key={item.id}
              className={`landing-falling-icon absolute top-0 text-[#0052B7]/[0.08] dark:text-blue-300/[0.08] ${
                item.desktopOnly ? 'hidden sm:block' : ''
              }`}
              style={
                {
                  left: item.left,
                  animationDuration: `${item.duration}s`,
                  animationDelay: `${item.delay}s`,
                  '--drift-x': `${item.drift}px`,
                  '--start-rot': `${item.startRot}deg`,
                  '--mid-rot': `${midRot}deg`,
                  '--end-rot': `${item.endRot}deg`,
                } as React.CSSProperties
              }
            >
              <IconComp size={item.size} strokeWidth={1.45} />
            </div>
          );
        })}
      </div>

      {/* Fixed Viewport Side Carousel Arrows (Consistent position across all slides & scroll states) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <>
            <button
              type="button"
              onClick={() => stepSlide(-1)}
              aria-label="Previous slide"
              className="hidden lg:flex items-center justify-center fixed left-3 xl:left-5 top-1/2 -translate-y-1/2 z-30 p-2 bg-transparent border-0 text-slate-400/80 dark:text-slate-500/80 hover:text-slate-700 dark:hover:text-slate-200 transition-colors duration-200 cursor-pointer"
            >
              <ChevronLeft className="w-7 h-7" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={() => stepSlide(1)}
              aria-label="Next slide"
              className="hidden lg:flex items-center justify-center fixed right-3 xl:right-5 top-1/2 -translate-y-1/2 z-30 p-2 bg-transparent border-0 text-slate-400/80 dark:text-slate-500/80 hover:text-slate-700 dark:hover:text-slate-200 transition-colors duration-200 cursor-pointer"
            >
              <ChevronRight className="w-7 h-7" strokeWidth={1.75} />
            </button>
          </>,
          document.body
        )}

      {/* ═══════════════════════════════════════════════════════════════
          FULL-WIDTH EDGE-TO-EDGE INFINITE-LOOP CAROUSEL STAGE
          ═══════════════════════════════════════════════════════════════ */}
      <div className="relative z-[2] w-full overflow-hidden">
        <div
          ref={trackRef}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === 'transform') {
              finalizeWrapIfNeeded();
            }
          }}
          className={`flex w-full items-start lg:items-center will-change-transform ${
            isTrackAnimated
              ? 'transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]'
              : 'transition-none'
          }`}
          style={{ transform: `translateX(-${trackIndex * 100}%)` }}
        >
          {/* ── Leading Wrap Clone: FAQ (for seamless left loop from Home) ── */}
          {renderFaqSlide(true)}

          {/* ───────────────────────────────────────────────────────────
              SLIDE 1: HOME (Original Hero Design)
              ─────────────────────────────────────────────────────────── */}
          {renderHomeSlide(false)}

          {/* ───────────────────────────────────────────────────────────
              SLIDE 2: ABOUT (Original Minimalist Pillars Design)
              ─────────────────────────────────────────────────────────── */}
          <section
            id="about"
            aria-hidden={activeSection !== 'about'}
            className={`w-full shrink-0 px-6 sm:px-10 lg:px-20 py-6 sm:py-10 box-border ${
              activeSection !== 'about' ? 'max-h-[540px] overflow-hidden' : ''
            }`}
          >
            <div className="max-w-7xl mx-auto w-full">
              {/* Section Header */}
              <div className="max-w-3xl text-left mb-10 sm:mb-12">
                <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#0052B7] dark:text-blue-400 mb-3">
                  About the Initiative
                </p>
                <h2 className="text-2xl sm:text-3xl lg:text-[2.5rem] font-extrabold text-slate-900 dark:text-white tracking-tight leading-[1.15] mb-4">
                  Bridging learning gaps through purposeful academic monitoring.
                </h2>
                <p className="text-sm sm:text-base lg:text-[17px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  Designed for Palanas National Agriculture High School, ARALert provides educators, tutors, and administrators with clear real-time visibility into student performance and attendance.
                </p>
              </div>

              {/* 3 Minimalist Pillars */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5 lg:gap-7 text-left">
                <div className="rounded-2xl bg-white/95 dark:bg-neutral-900/80 backdrop-blur-xl border border-slate-200/90 dark:border-white/15 p-7 sm:p-8 shadow-[0_10px_28px_rgba(15,23,42,0.07)] dark:shadow-none transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 dark:hover:border-white/25 hover:shadow-[0_14px_34px_rgba(15,23,42,0.1)]">
                  <h3 className="text-lg sm:text-[19px] font-bold text-slate-900 dark:text-white tracking-tight mb-2.5">
                    Targeted Interventions
                  </h3>
                  <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed">
                    Focuses on essential foundational competencies in English, Filipino, Science, and Mathematics through structured, tutor-led remedial sessions tailored to learner needs.
                  </p>
                </div>

                <div className="rounded-2xl bg-white/95 dark:bg-neutral-900/80 backdrop-blur-xl border border-slate-200/90 dark:border-white/15 p-7 sm:p-8 shadow-[0_10px_28px_rgba(15,23,42,0.07)] dark:shadow-none transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 dark:hover:border-white/25 hover:shadow-[0_14px_34px_rgba(15,23,42,0.1)]">
                  <h3 className="text-lg sm:text-[19px] font-bold text-slate-900 dark:text-white tracking-tight mb-2.5">
                    Early Risk Detection
                  </h3>
                  <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed">
                    Eliminates end-of-term surprises by tracking assessments and attendance in real time, alerting tutors and school leaders early to adapt learning interventions.
                  </p>
                </div>

                <div className="rounded-2xl bg-white/95 dark:bg-neutral-900/80 backdrop-blur-xl border border-slate-200/90 dark:border-white/15 p-7 sm:p-8 shadow-[0_10px_28px_rgba(15,23,42,0.07)] dark:shadow-none transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 dark:hover:border-white/25 hover:shadow-[0_14px_34px_rgba(15,23,42,0.1)]">
                  <h3 className="text-lg sm:text-[19px] font-bold text-slate-900 dark:text-white tracking-tight mb-2.5">
                    Unified Community
                  </h3>
                  <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed">
                    Connects the school principal, administrators, ARAL tutors, and students on a single transparent platform with role-based access and shared accountability.
                  </p>
                </div>
              </div>

              <p className="mt-8 text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 text-left">
                Aligned with Republic Act No. 12028 (Academic Recovery and Accessible Learning Program Act) to advance learning equity.
              </p>
            </div>
          </section>

          {/* ───────────────────────────────────────────────────────────
              SLIDE 3: FEATURES (Subtle Green/Orange/Red Cards + Analytics Preview)
              ─────────────────────────────────────────────────────────── */}
          <section
            id="features"
            aria-hidden={activeSection !== 'features'}
            className={`w-full shrink-0 px-6 sm:px-10 lg:px-20 py-6 sm:py-10 box-border ${
              activeSection !== 'features' ? 'max-h-[540px] overflow-hidden' : ''
            }`}
          >
            <div className="max-w-7xl mx-auto w-full">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center text-left">
                {/* Left Column: Header + Sample Data Analytics Visual Preview */}
                <div className="lg:col-span-6 space-y-5">
                  <div>
                    <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#0052B7] dark:text-blue-400 mb-2">
                      Platform Capabilities
                    </p>
                    <h2 className="text-2xl sm:text-3xl lg:text-[2.25rem] font-extrabold text-slate-900 dark:text-white tracking-tight leading-[1.15] mb-3">
                      Practical tools built for modern classroom workflows.
                    </h2>
                    <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                      Purpose-built modules that eliminate paperwork and turn attendance and scores into clear, actionable data analytics.
                    </p>
                  </div>

                  {/* Sample Data Analytics Preview (Styled like ARALert's Data Analytics) */}
                  <div className="rounded-xl bg-slate-50/95 dark:bg-[#050505] border border-slate-200/90 dark:border-[#1F1F1F] p-3.5 sm:p-4 shadow-[0_12px_32px_rgba(15,23,42,0.08)] dark:shadow-none space-y-3">
                    {/* Top Header + Interactive View Tabs */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#0052B7] dark:text-blue-400">
                        Data Analytics Preview
                      </p>
                      <div
                        role="tablist"
                        aria-label="Sample analytics view"
                        className="inline-flex items-center rounded-md bg-gray-200/80 dark:bg-[#141414] p-0.5 text-[10px] font-bold"
                      >
                        {(
                          [
                            { id: 'overall', label: 'Overall' },
                            { id: 'attendance', label: 'Attendance' },
                            { id: 'score', label: 'Score' },
                          ] as const
                        ).map((tab) => {
                          const isActive = sampleTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              role="tab"
                              aria-selected={isActive}
                              tabIndex={activeSection === 'features' ? 0 : -1}
                              onClick={() => {
                                setSampleTab(tab.id);
                                setHoveredSampleIdx(null);
                              }}
                              className={`px-2.5 py-0.5 rounded-sm transition-all duration-150 cursor-pointer select-none ${
                                isActive
                                  ? 'bg-white dark:bg-[#222222] text-[#0052B7] dark:text-blue-400 shadow-2xs'
                                  : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-200'
                              }`}
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Tab-Specific Summary Cards (Fixed height across all tabs so layout never shifts) */}
                    <div className="h-[78px]">
                    {sampleTab === 'overall' && (
                      <div className="grid grid-cols-3 gap-2 sm:gap-2.5 h-full">
                        <div className="relative h-full flex flex-col justify-center rounded-md border border-rose-500 bg-white dark:bg-[#0A0A0A] px-2.5 py-2 shadow-2xs">
                          <div className="absolute right-1.5 top-1.5">
                            <SampleRiskRangeInfo
                              range="Composite rating is 69% and below"
                              align="left"
                            />
                          </div>
                          <p className="text-[9px] font-bold uppercase tracking-wider text-[#EF4444] pr-4 truncate">
                            High Risk
                          </p>
                          <p className="text-xl sm:text-2xl font-black text-[#EF4444] tracking-tight leading-tight mt-0.5 tabular-nums">
                            <AnimatedCounter key={`${sampleCounterKey}_high`} value={3} alwaysFromZero />
                          </p>
                          <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5 truncate">
                            Needs intervention
                          </p>
                        </div>

                        <div className="relative h-full flex flex-col justify-center rounded-md border border-amber-500 bg-white dark:bg-[#0A0A0A] px-2.5 py-2 shadow-2xs">
                          <div className="absolute right-1.5 top-1.5">
                            <SampleRiskRangeInfo
                              range="Composite rating is between 70% to 85%"
                              align="right"
                            />
                          </div>
                          <p className="text-[9px] font-bold uppercase tracking-wider text-[#F59E0B] pr-4 truncate">
                            Moderate Risk
                          </p>
                          <p className="text-xl sm:text-2xl font-black text-[#F59E0B] tracking-tight leading-tight mt-0.5 tabular-nums">
                            <AnimatedCounter key={`${sampleCounterKey}_mod`} value={7} alwaysFromZero />
                          </p>
                          <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5 truncate">
                            Requires monitoring
                          </p>
                        </div>

                        <div className="relative h-full flex flex-col justify-center rounded-md border border-emerald-500 bg-white dark:bg-[#0A0A0A] px-2.5 py-2 shadow-2xs">
                          <div className="absolute right-1.5 top-1.5">
                            <SampleRiskRangeInfo
                              range="Composite rating is between 86% to 100%"
                              align="right"
                            />
                          </div>
                          <p className="text-[9px] font-bold uppercase tracking-wider text-[#22C55E] pr-4 truncate">
                            Low Risk
                          </p>
                          <p className="text-xl sm:text-2xl font-black text-[#22C55E] tracking-tight leading-tight mt-0.5 tabular-nums">
                            <AnimatedCounter key={`${sampleCounterKey}_low`} value={18} alwaysFromZero />
                          </p>
                          <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5 truncate">
                            Performing well
                          </p>
                        </div>
                      </div>
                    )}

                    {sampleTab === 'attendance' && (
                      <div className="grid grid-cols-3 gap-2 sm:gap-2.5 h-full">
                        <div className="h-full rounded-md border border-emerald-500 bg-white dark:bg-[#0A0A0A] px-2.5 py-2 flex items-center gap-2 shadow-2xs">
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={3} />
                          <div className="min-w-0">
                            <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 truncate">
                              Present Today
                            </p>
                            <p className="text-xl sm:text-2xl font-black text-emerald-900 dark:text-emerald-100 tracking-tight leading-tight mt-0.5 tabular-nums">
                              <AnimatedCounter key={`${sampleCounterKey}_pres`} value={24} alwaysFromZero />
                            </p>
                            <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5 truncate">
                              Marked present
                            </p>
                          </div>
                        </div>

                        <div className="h-full rounded-md border border-rose-500 bg-white dark:bg-[#0A0A0A] px-2.5 py-2 flex items-center gap-2 shadow-2xs">
                          <X className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={3} />
                          <div className="min-w-0">
                            <p className="text-[9px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 truncate">
                              Absent Today
                            </p>
                            <p className="text-xl sm:text-2xl font-black text-rose-900 dark:text-rose-100 tracking-tight leading-tight mt-0.5 tabular-nums">
                              <AnimatedCounter key={`${sampleCounterKey}_abs`} value={4} alwaysFromZero />
                            </p>
                            <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5 truncate">
                              Marked absent
                            </p>
                          </div>
                        </div>

                        <div className="h-full flex flex-col justify-center rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] px-2.5 py-2 shadow-2xs">
                          <p className="text-[9px] font-bold uppercase tracking-wider text-gray-900 dark:text-slate-100 truncate">
                            Avg Attendance
                          </p>
                          <p className="text-xl sm:text-2xl font-black text-[#22C55E] tracking-tight leading-tight mt-0.5 tabular-nums">
                            <AnimatedCounter
                              key={`${sampleCounterKey}_att_avg`}
                              value={88.4}
                              decimals={1}
                              suffix="%"
                              alwaysFromZero
                            />
                          </p>
                          <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5 truncate">
                            Class average rate
                          </p>
                        </div>
                      </div>
                    )}

                    {sampleTab === 'score' && (
                      <div className="grid grid-cols-3 gap-2 sm:gap-2.5 h-full">
                        <div className="h-full rounded-md border border-emerald-500 bg-white dark:bg-[#0A0A0A] px-2.5 py-2 flex items-center gap-2 shadow-2xs">
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={3} />
                          <div className="min-w-0">
                            <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 truncate">
                              Passed Today
                            </p>
                            <p className="text-xl sm:text-2xl font-black text-emerald-900 dark:text-emerald-100 tracking-tight leading-tight mt-0.5 tabular-nums">
                              <AnimatedCounter key={`${sampleCounterKey}_pass`} value={22} alwaysFromZero />
                            </p>
                            <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5 truncate">
                              Scored 70% or above
                            </p>
                          </div>
                        </div>

                        <div className="h-full rounded-md border border-rose-500 bg-white dark:bg-[#0A0A0A] px-2.5 py-2 flex items-center gap-2 shadow-2xs">
                          <X className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={3} />
                          <div className="min-w-0">
                            <p className="text-[9px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 truncate">
                              Failed Today
                            </p>
                            <p className="text-xl sm:text-2xl font-black text-rose-900 dark:text-rose-100 tracking-tight leading-tight mt-0.5 tabular-nums">
                              <AnimatedCounter key={`${sampleCounterKey}_fail`} value={6} alwaysFromZero />
                            </p>
                            <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5 truncate">
                              Scored below 70%
                            </p>
                          </div>
                        </div>

                        <div className="h-full flex flex-col justify-center rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] px-2.5 py-2 shadow-2xs">
                          <p className="text-[9px] font-bold uppercase tracking-wider text-gray-900 dark:text-slate-100 truncate">
                            Avg Score Rate
                          </p>
                          <p className="text-xl sm:text-2xl font-black text-[#22C55E] tracking-tight leading-tight mt-0.5 tabular-nums">
                            <AnimatedCounter
                              key={`${sampleCounterKey}_scr_avg`}
                              value={84.5}
                              decimals={1}
                              suffix="%"
                              alwaysFromZero
                            />
                          </p>
                          <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5 truncate">
                            Class average score
                          </p>
                        </div>
                      </div>
                    )}
                    </div>

                    {/* ARALert Trend Chart Panel */}
                    <div className="rounded-md border border-gray-200 bg-white p-3 dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-2xs">
                      <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-2 h-[30px] dark:border-[#1A1A1A]">
                        <h3 className="text-[11px] font-bold uppercase tracking-tight text-gray-900 dark:text-slate-100 whitespace-nowrap truncate">
                          {sampleTab === 'overall'
                            ? 'Risk Level Trend'
                            : sampleTab === 'attendance'
                            ? 'Attendance Trend'
                            : 'Score Trend'}
                        </h3>
                        <div className="flex items-center gap-2 shrink-0">
                          {sampleTab === 'overall' ? (
                            <div className="hidden sm:flex items-center gap-2 text-[9.5px] font-semibold text-gray-600 dark:text-slate-300 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1">
                                <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                                High
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
                                Mod
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                                Low
                              </span>
                            </div>
                          ) : (
                            <div className="hidden sm:flex items-center gap-1.5 text-[9.5px] font-semibold text-gray-600 dark:text-slate-300 whitespace-nowrap">
                              <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#0052B7]" />
                              {sampleTab === 'attendance' ? 'Attendance Rate' : 'Score Rate'}
                            </div>
                          )}
                          <div
                            role="group"
                            aria-label="Sample trend period"
                            className="inline-flex items-center rounded-sm bg-gray-100 dark:bg-[#141414] p-0.5 text-[9px] font-bold uppercase"
                          >
                            {(['day', 'week', 'month'] as const).map((period) => {
                              const isSelected = samplePeriod === period;
                              return (
                                <button
                                  key={period}
                                  type="button"
                                  tabIndex={activeSection === 'features' ? 0 : -1}
                                  onClick={() => {
                                    setSamplePeriod(period);
                                    setHoveredSampleIdx(null);
                                  }}
                                  className={`px-1.5 py-0.5 rounded-xs transition-colors cursor-pointer select-none ${
                                    isSelected
                                      ? 'bg-white dark:bg-[#222222] text-gray-900 dark:text-white shadow-2xs'
                                      : 'text-gray-500 dark:text-slate-400 hover:text-gray-800 dark:hover:text-slate-200'
                                  }`}
                                >
                                  {period}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Chart Plot Box (Locked height so bar/line chart swap never shifts layout) */}
                      <div className="relative mt-2.5 h-[144px] rounded-md border border-gray-100 bg-gray-50/70 p-2 dark:border-[#1A1A1A] dark:bg-[#111111]">
                        {sampleTab === 'overall' ? (
                          <>
                            {hoveredSampleIdx !== null && sampleRiskData[hoveredSampleIdx] && (
                              <div className="pointer-events-none absolute right-2.5 top-2 z-10 rounded-md border border-slate-200 dark:border-neutral-700 bg-white/95 dark:bg-neutral-900/95 px-2.5 py-1.5 text-[10px] shadow-sm">
                                <p className="font-bold text-slate-800 dark:text-slate-100">
                                  {sampleRiskData[hoveredSampleIdx].period}
                                </p>
                                <div className="mt-0.5 flex items-center gap-2 font-semibold tabular-nums">
                                  <span className="text-[#EF4444]">
                                    High: {sampleRiskData[hoveredSampleIdx].high}
                                  </span>
                                  <span className="text-[#F59E0B]">
                                    Mod: {sampleRiskData[hoveredSampleIdx].moderate}
                                  </span>
                                  <span className="text-[#22C55E]">
                                    Low: {sampleRiskData[hoveredSampleIdx].low}
                                  </span>
                                </div>
                              </div>
                            )}
                            <svg
                              viewBox="0 0 460 132"
                              className="h-[126px] w-full overflow-visible select-none"
                              role="img"
                              aria-label="Sample ARALert risk level trend chart"
                            >
                              <defs>
                                <style>{`
                                  @keyframes landingGrowBar {
                                    0% { transform: scaleY(0); opacity: 0; }
                                    100% { transform: scaleY(1); opacity: 1; }
                                  }
                                  .landing-bar-grow {
                                    transform-box: view-box;
                                    transform: scaleY(0);
                                    opacity: 0;
                                    animation: landingGrowBar 0.65s cubic-bezier(0.16, 1, 0.3, 1) both;
                                  }
                                  @media (prefers-reduced-motion: reduce) {
                                    .landing-bar-grow {
                                      animation: none !important;
                                      transform: none !important;
                                      opacity: 1 !important;
                                    }
                                  }
                                `}</style>
                              </defs>
                              {SAMPLE_Y_STEPS.map((val) => {
                                const y = 12 + 92 - (val / SAMPLE_CHART_MAX) * 92;
                                return (
                                  <g key={val}>
                                    <line
                                      x1={34}
                                      y1={y}
                                      x2={446}
                                      y2={y}
                                      stroke="currentColor"
                                      className="text-slate-200 dark:text-neutral-800"
                                      strokeWidth="0.8"
                                      strokeDasharray="3 3"
                                    />
                                    <text
                                      x={26}
                                      y={y + 3.5}
                                      textAnchor="end"
                                      className="fill-slate-400 font-semibold text-[9.5px]"
                                    >
                                      {val}
                                    </text>
                                  </g>
                                );
                              })}

                              <g key={sampleChartKey}>
                                {sampleRiskData.map((point, idx) => {
                                  const barWidth = 26;
                                  const chartLeft = 48;
                                  const chartSpan = 384;
                                  const x =
                                    sampleRiskData.length <= 1
                                      ? chartLeft + chartSpan / 2
                                      : chartLeft +
                                        barWidth / 2 +
                                        (idx * (chartSpan - barWidth)) / (sampleRiskData.length - 1);
                                  const baseBottom = 104;
                                  const lowH = (point.low / SAMPLE_CHART_MAX) * 92;
                                  const modH = (point.moderate / SAMPLE_CHART_MAX) * 92;
                                  const highH = (point.high / SAMPLE_CHART_MAX) * 92;
                                  const lowY = baseBottom - lowH;
                                  const modY = lowY - modH;
                                  const highY = modY - highH;

                                  return (
                                    <g
                                      key={point.label}
                                      onMouseEnter={() => setHoveredSampleIdx(idx)}
                                      onMouseLeave={() => setHoveredSampleIdx(null)}
                                      className="cursor-pointer"
                                    >
                                      <g
                                        className="landing-bar-grow"
                                        style={{
                                          transformOrigin: `${x}px ${baseBottom}px`,
                                          animationDelay: `${(idx * 0.06).toFixed(2)}s`,
                                        }}
                                      >
                                        <rect
                                          x={x - barWidth / 2}
                                          y={lowY}
                                          width={barWidth}
                                          height={lowH}
                                          fill="#22C55E"
                                          fillOpacity="0.84"
                                          stroke="white"
                                          strokeWidth="1.25"
                                          strokeOpacity="0.85"
                                        />
                                        <rect
                                          x={x - barWidth / 2}
                                          y={modY}
                                          width={barWidth}
                                          height={modH}
                                          fill="#F59E0B"
                                          fillOpacity="0.84"
                                          stroke="white"
                                          strokeWidth="1.25"
                                          strokeOpacity="0.85"
                                        />
                                        <rect
                                          x={x - barWidth / 2}
                                          y={highY}
                                          width={barWidth}
                                          height={highH}
                                          fill="#EF4444"
                                          fillOpacity="0.84"
                                          stroke="white"
                                          strokeWidth="1.25"
                                          strokeOpacity="0.85"
                                        />
                                      </g>
                                      {hoveredSampleIdx === idx && (
                                        <rect
                                          x={x - barWidth / 2}
                                          y={highY}
                                          width={barWidth}
                                          height={baseBottom - highY}
                                          fill="none"
                                          stroke="#64748B"
                                          strokeWidth="1.5"
                                          opacity="0.85"
                                        />
                                      )}
                                      <text
                                        x={x}
                                        y={122}
                                        textAnchor="middle"
                                        className="fill-slate-500 dark:fill-slate-400 font-semibold text-[9.5px]"
                                      >
                                        {point.label}
                                      </text>
                                      <rect
                                        x={x - barWidth / 2 - 4}
                                        y={12}
                                        width={barWidth + 8}
                                        height={94}
                                        fill="transparent"
                                      />
                                    </g>
                                  );
                                })}
                              </g>
                            </svg>
                          </>
                        ) : (
                          (() => {
                            const chartLeft = 44;
                            const chartRight = 440;
                            const chartTop = 12;
                            const chartBottom = 104;
                            const chartH = chartBottom - chartTop;
                            const chartW = chartRight - chartLeft;
                            const pts = sampleLineData.map((d, idx) => {
                              const x =
                                sampleLineData.length <= 1
                                  ? chartLeft + chartW / 2
                                  : chartLeft + (idx * chartW) / (sampleLineData.length - 1);
                              const y = chartBottom - (d.value / 100) * chartH;
                              return { ...d, x, y };
                            });
                            const linePath = pts
                              .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                              .join(' ');
                            const areaPath =
                              pts.length > 0
                                ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${chartBottom} L ${pts[0].x.toFixed(1)} ${chartBottom} Z`
                                : '';
                            const hoveredPt =
                              hoveredSampleIdx !== null ? pts[hoveredSampleIdx] ?? null : null;

                            return (
                              <>
                                {hoveredPt && (
                                  <div className="pointer-events-none absolute right-2.5 top-2 z-10 rounded-md border border-slate-200 dark:border-neutral-700 bg-white/95 dark:bg-neutral-900/95 px-2.5 py-1.5 text-[10px] shadow-sm">
                                    <p className="font-bold text-slate-800 dark:text-slate-100">
                                      {hoveredPt.period}
                                    </p>
                                    <p className="mt-0.5 font-semibold text-[#0052B7] dark:text-blue-400 tabular-nums">
                                      {sampleTab === 'attendance' ? 'Attendance Rate' : 'Average Score'}:{' '}
                                      {hoveredPt.value.toFixed(1)}%
                                    </p>
                                  </div>
                                )}
                                <svg
                                  viewBox="0 0 460 132"
                                  className="h-[126px] w-full overflow-visible select-none"
                                  role="img"
                                  aria-label={
                                    sampleTab === 'attendance'
                                      ? 'Sample ARALert attendance trend chart'
                                      : 'Sample ARALert score trend chart'
                                  }
                                >
                                  <defs>
                                    <style>{`
                                      @keyframes landingTraceLine {
                                        0% { stroke-dashoffset: 1000; }
                                        100% { stroke-dashoffset: 0; }
                                      }
                                      @keyframes landingRevealArea {
                                        0% { opacity: 0; }
                                        25% { opacity: 0; }
                                        100% { opacity: 1; }
                                      }
                                      @keyframes landingPopMarker {
                                        0% { opacity: 0; transform: scale(0); }
                                        70% { opacity: 0.95; transform: scale(1.3); }
                                        100% { opacity: 1; transform: scale(1); }
                                      }
                                      .landing-line-trace {
                                        stroke-dasharray: 1000;
                                        stroke-dashoffset: 1000;
                                        animation: landingTraceLine 1.25s cubic-bezier(0.22, 1, 0.36, 1) both;
                                      }
                                      .landing-area-reveal {
                                        opacity: 0;
                                        animation: landingRevealArea 1.4s ease-out both;
                                      }
                                      .landing-marker-pop {
                                        transform-box: fill-box;
                                        transform-origin: center;
                                        opacity: 0;
                                        animation: landingPopMarker 0.35s cubic-bezier(0.34, 1.56, 0.64, 1) both;
                                      }
                                      @media (prefers-reduced-motion: reduce) {
                                        .landing-line-trace,
                                        .landing-area-reveal,
                                        .landing-marker-pop {
                                          animation: none !important;
                                          stroke-dashoffset: 0 !important;
                                          opacity: 1 !important;
                                          transform: none !important;
                                        }
                                      }
                                    `}</style>
                                    <linearGradient id="landingSampleLineFill" x1="0" y1="0" x2="0" y2="1">
                                      <stop offset="0%" stopColor="#0052B7" stopOpacity="0.22" />
                                      <stop offset="100%" stopColor="#0052B7" stopOpacity="0.01" />
                                    </linearGradient>
                                  </defs>

                                  {SAMPLE_PCT_STEPS.map((val) => {
                                    const y = chartBottom - (val / 100) * chartH;
                                    return (
                                      <g key={val}>
                                        <line
                                          x1={chartLeft}
                                          y1={y}
                                          x2={chartRight + 6}
                                          y2={y}
                                          stroke="currentColor"
                                          className="text-slate-200 dark:text-neutral-800"
                                          strokeWidth="0.8"
                                          strokeDasharray="3 3"
                                        />
                                        <text
                                          x={chartLeft - 8}
                                          y={y + 3.5}
                                          textAnchor="end"
                                          className="fill-slate-400 font-semibold text-[9px]"
                                        >
                                          {val}%
                                        </text>
                                      </g>
                                    );
                                  })}

                                  <g key={sampleChartKey}>
                                    {areaPath && (
                                      <path
                                        d={areaPath}
                                        fill="url(#landingSampleLineFill)"
                                        className="landing-area-reveal"
                                      />
                                    )}
                                    {linePath && (
                                      <path
                                        d={linePath}
                                        fill="none"
                                        stroke="#0052B7"
                                        strokeWidth="2.4"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        className="landing-line-trace"
                                      />
                                    )}
                                  </g>

                                  {hoveredPt && (
                                    <line
                                      x1={hoveredPt.x}
                                      y1={chartTop}
                                      x2={hoveredPt.x}
                                      y2={chartBottom}
                                      stroke="#94A3B8"
                                      strokeWidth="1"
                                      strokeDasharray="3 3"
                                    />
                                  )}

                                  <g key={`${sampleChartKey}_pts`}>
                                    {pts.map((p, idx) => {
                                      const isHovered = hoveredSampleIdx === idx;
                                      return (
                                        <g
                                          key={p.label}
                                          onMouseEnter={() => setHoveredSampleIdx(idx)}
                                          onMouseLeave={() => setHoveredSampleIdx(null)}
                                          className="cursor-pointer"
                                        >
                                          <circle
                                            cx={p.x}
                                            cy={p.y}
                                            r={isHovered ? 5 : 3.75}
                                            fill="#0052B7"
                                            stroke="white"
                                            strokeWidth="1.75"
                                            className="landing-marker-pop"
                                            style={{ animationDelay: `${(0.2 + idx * 0.08).toFixed(2)}s` }}
                                          />
                                          <text
                                            x={p.x}
                                            y={122}
                                            textAnchor="middle"
                                            className="fill-slate-500 dark:fill-slate-400 font-semibold text-[9.5px]"
                                          >
                                            {p.label}
                                          </text>
                                          <rect
                                            x={p.x - 22}
                                            y={chartTop}
                                            width={44}
                                            height={chartH + 8}
                                            fill="transparent"
                                          />
                                        </g>
                                      );
                                    })}
                                  </g>
                                </svg>
                              </>
                            );
                          })()
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Column: 3 Original Feature Cards with Subtle Green, Orange, and Red Accents */}
                <div className="lg:col-span-6 flex flex-col gap-4 sm:gap-5">
                  <div className="rounded-2xl bg-emerald-50/85 dark:bg-emerald-950/30 backdrop-blur-xl border border-emerald-200/90 dark:border-emerald-500/25 border-l-4 border-l-emerald-500 dark:border-l-emerald-400 p-6 sm:p-7 shadow-[0_10px_28px_rgba(16,185,129,0.08)] dark:shadow-none transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_34px_rgba(16,185,129,0.12)] dark:hover:border-emerald-400/40">
                    <h3 className="text-lg sm:text-[19px] font-bold text-slate-900 dark:text-white tracking-tight mb-2">
                      Automated Grade Tracking
                    </h3>
                    <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed">
                      Consolidates weekly intervention activity scores and milestone assessments with automated 60/40 weighted computations, visual analytics, and submission-ready exports.
                    </p>
                  </div>

                  <div className="rounded-2xl bg-orange-50/85 dark:bg-orange-950/30 backdrop-blur-xl border border-orange-200/90 dark:border-orange-500/25 border-l-4 border-l-orange-400 dark:border-l-orange-400 p-6 sm:p-7 shadow-[0_10px_28px_rgba(249,115,22,0.08)] dark:shadow-none transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_34px_rgba(249,115,22,0.12)] dark:hover:border-orange-400/40">
                    <h3 className="text-lg sm:text-[19px] font-bold text-slate-900 dark:text-white tracking-tight mb-2">
                      Dynamic QR Attendance
                    </h3>
                    <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed">
                      Rapid session check-in via QR codes, unique student PIN, or manual entry prevents proxy attendance and instantly syncs verified timestamps to student records.
                    </p>
                  </div>

                  <div className="rounded-2xl bg-red-50/85 dark:bg-red-950/30 backdrop-blur-xl border border-red-200/90 dark:border-red-500/25 border-l-4 border-l-red-500 dark:border-l-red-400 p-6 sm:p-7 shadow-[0_10px_28px_rgba(239,68,68,0.08)] dark:shadow-none transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_34px_rgba(239,68,68,0.12)] dark:hover:border-red-400/40">
                    <h3 className="text-lg sm:text-[19px] font-bold text-slate-900 dark:text-white tracking-tight mb-2">
                      Proactive Risk Alerts
                    </h3>
                    <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed">
                      Instantly categorizes learners into Low, Moderate, or High Risk cohorts and delivers automated system and email alerts when scores drop or absences mount.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* ───────────────────────────────────────────────────────────
              SLIDE 4: FAQ (Original Split Layout, All Collapsed Until Clicked)
              ─────────────────────────────────────────────────────────── */}
          {renderFaqSlide(false)}

          {/* ── Trailing Wrap Clone: Home (for seamless right loop from FAQ) ── */}
          {renderHomeSlide(true)}
        </div>
      </div>
    </div>
  );
};

export default Landing;
