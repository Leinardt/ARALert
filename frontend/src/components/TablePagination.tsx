import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface TablePaginationProps {
  currentPage: number;
  totalItems: number;
  totalPages?: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  className?: string;
  itemLabel?: string;
  customShowingText?: React.ReactNode;
}

export const TablePagination: React.FC<TablePaginationProps> = ({
  currentPage,
  totalItems,
  totalPages: propTotalPages,
  pageSize = 30,
  onPageChange,
  className = '',
  itemLabel,
  customShowingText,
}) => {
  const totalPages = propTotalPages !== undefined ? propTotalPages : Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(Math.max(1, currentPage), totalPages);

  // Group pages into blocks of 5 (1-5, 6-10, 11-15, ...)
  const startPage = Math.floor((page - 1) / 5) * 5 + 1;
  const endPage = Math.min(startPage + 4, totalPages);

  // Generate page numbers for current 5-page window (only existing pages)
  const pageNumbers: number[] = [];
  for (let i = startPage; i <= endPage; i++) {
    pageNumbers.push(i);
  }

  const canGoPrev = page > 1;
  const canGoNext = page < totalPages;
  const currentCount = totalItems === 0 ? 0 : Math.min(pageSize, Math.max(0, totalItems - (page - 1) * pageSize));

  return (
    <div className={`px-4 py-2.5 bg-gray-50/70 dark:bg-[#111111] border-t border-gray-100 dark:border-[#1A1A1A] flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs ${className}`}>
      <div className="flex items-center gap-2 text-gray-500 dark:text-slate-400">
        {customShowingText ? (
          customShowingText
        ) : (
          <span>
            Showing <strong className="font-semibold text-gray-800 dark:text-slate-200">{currentCount}</strong> of{' '}
            <strong className="font-semibold text-gray-800 dark:text-slate-200">{totalItems}</strong> {itemLabel || 'records'}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
        <span className="text-[11px] font-medium text-gray-400 dark:text-slate-500 whitespace-nowrap">
          Page {page} of {totalPages}
        </span>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canGoPrev}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            className="w-7 h-7 flex items-center justify-center rounded-md border border-gray-200 dark:border-[#222222] bg-white dark:bg-[#0A0A0A] text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-neutral-800 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-white dark:disabled:hover:bg-[#0A0A0A]"
            title="Previous page"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          {startPage > 1 && (
            <>
              <button
                type="button"
                onClick={() => onPageChange(1)}
                className="min-w-[28px] h-7 px-2 flex items-center justify-center rounded-md text-xs font-bold bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#222222] text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-neutral-800 transition cursor-pointer"
                aria-label="Page 1"
              >
                1
              </button>
              {startPage > 2 && (
                <span className="px-1 text-gray-400 dark:text-slate-500 select-none">...</span>
              )}
            </>
          )}

          {pageNumbers.map((p) => {
            const isCurrent = p === page;
            return (
              <button
                key={`page-${p}`}
                type="button"
                onClick={() => onPageChange(p)}
                className={`min-w-[28px] h-7 px-2 flex items-center justify-center rounded-md text-xs font-bold transition cursor-pointer ${
                  isCurrent
                    ? 'bg-[var(--brand)] text-white shadow-xs'
                    : 'bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#222222] text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-neutral-800'
                }`}
                aria-label={`Page ${p}`}
                aria-current={isCurrent ? 'page' : undefined}
              >
                {p}
              </button>
            );
          })}

          {endPage < totalPages && (
            <>
              {endPage < totalPages - 1 && (
                <span className="px-1 text-gray-400 dark:text-slate-500 select-none">...</span>
              )}
              <button
                type="button"
                onClick={() => onPageChange(totalPages)}
                className="min-w-[28px] h-7 px-2 flex items-center justify-center rounded-md text-xs font-bold bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#222222] text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-neutral-800 transition cursor-pointer"
                aria-label={`Page ${totalPages}`}
              >
                {totalPages}
              </button>
            </>
          )}

          <button
            type="button"
            disabled={!canGoNext}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            className="w-7 h-7 flex items-center justify-center rounded-md border border-gray-200 dark:border-[#222222] bg-white dark:bg-[#0A0A0A] text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-neutral-800 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-white dark:disabled:hover:bg-[#0A0A0A]"
            title="Next page"
            aria-label="Next page"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
