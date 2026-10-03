import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import CustomSelect from './custom-select';

/* The pager under every TableManager table (table-manager.tsx), for tables
   that hold all their rows already: same markup and classes - "10 per page",
   "N record(s)", first / previous / five page numbers / next / last - but it
   pages an array in the browser instead of asking the server. */

const PER_PAGE = [10, 25, 50, 100, 200];
const PAGE_LINKS = 5;

export const usePagedRows = <T,>(rows: T[], resetKey?: unknown) => {
  const [pageSize, setPageSize] = useState(10);
  const [pageIndex, setPageIndex] = useState(0);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));

  /* Back to the first page when the list itself changes (new filter, week,
     search), and never past the last page after rows go away. */
  useEffect(() => setPageIndex(0), [resetKey, pageSize]);
  useEffect(() => {
    if (pageIndex > pageCount - 1) setPageIndex(pageCount - 1);
  }, [pageIndex, pageCount]);

  const pageRows = useMemo(
    () => rows.slice(pageIndex * pageSize, pageIndex * pageSize + pageSize),
    [rows, pageIndex, pageSize],
  );
  return {
    pageRows,
    pageIndex,
    setPageIndex,
    pageSize,
    setPageSize,
    pageCount,
    total: rows.length,
  };
};

type Props = ReturnType<typeof usePagedRows<any>>;

const ClientPager = ({
  pageIndex,
  setPageIndex,
  pageSize,
  setPageSize,
  pageCount,
  total,
}: Props) => {
  let start = pageIndex - Math.floor(PAGE_LINKS / 2);
  let end = pageIndex + Math.ceil(PAGE_LINKS / 2);
  if (start < 0) {
    end += Math.abs(start);
    start = 0;
  }
  const canPrev = pageIndex > 0;
  const canNext = pageIndex < pageCount - 1;

  return (
    <div className="z-10 flex w-full flex-col gap-2 rounded-xl border border-gray-200 bg-white px-2 py-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 font-semibold sm:gap-3">
          <div className="flex flex-wrap items-center gap-3 sm:divide-x sm:divide-gray-200">
            <div className="flex items-center gap-2">
              <div className="w-20 tableSelect">
                <CustomSelect
                  options={PER_PAGE.map((page) => ({ label: page, value: page }))}
                  handleChange={(value: any) => setPageSize(Number(value?.value) || 10)}
                  value={{ label: pageSize, value: pageSize }}
                  menuPlacement="top"
                />
              </div>
              <Label className="text-gray-900/80 sm:pr-3">per page</Label>
            </div>
            <Label className="text-gray-900/80 sm:pl-3">{total} record(s)</Label>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1 sm:justify-end">
          <Button
            className="cursor-pointer hover:text-primary max-w-7 min-w-7 max-h-7 min-h-7"
            variant={'ghost'}
            type="button"
            onClick={() => setPageIndex(0)}
            disabled={!canPrev}
          >
            <ChevronsLeft className="w-4 h-4" />
          </Button>
          <Button
            className="cursor-pointer hover:text-primary max-w-7 min-w-7 max-h-7 min-h-7"
            variant={'ghost'}
            type="button"
            onClick={() => setPageIndex(pageIndex - 1)}
            disabled={!canPrev}
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          {Array.from({ length: pageCount }, (_, page) => page)
            .filter((page) => page >= start && page < end)
            .map((page) => (
              <div
                className={`max-w-7 min-w-7 max-h-7 min-h-7  font-medium rounded-xl flex items-center justify-center cursor-pointer shadow-none text-sm
                            ${pageIndex === page ? 'text-white font-semibold bg-primary rounded-xl' : ' text-gray-900'}
                            `}
                key={page}
                onClick={() => setPageIndex(page)}
              >
                {page + 1}
              </div>
            ))}
          <Button
            className="cursor-pointer hover:text-primary max-w-7 min-w-7 max-h-7 min-h-7"
            type="button"
            variant={'ghost'}
            onClick={() => setPageIndex(pageIndex + 1)}
            disabled={!canNext}
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button
            className="cursor-pointer hover:text-primary max-w-7 min-w-7 max-h-7 min-h-7"
            type="button"
            variant={'ghost'}
            onClick={() => setPageIndex(pageCount - 1)}
            disabled={!canNext}
          >
            <ChevronsRight className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ClientPager;
