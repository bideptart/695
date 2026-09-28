//@ts-nocheck
import { Chevron } from "../../assets/Icons";
import CustomSelect from "../CustomSelect";

const perPagesArr = [25, 50, 100, 200, 300, 500];

const Pagination = ({
  currentPage,
  setCurrentPage,
  totalRecords = 0,
  // isBorder = true,
  isBorder = false,
  perPage,
  setPerPage,
  paginationClass = "",
}) => {
  const totalPages = Math.ceil(totalRecords / perPage?.value);

  const handlePageChange = (page) => {
    if (page > 0 && page <= totalPages) setCurrentPage(page);
  };

  const renderPageNumbers = () => {
    const maxPagesToShow = 6;
    let pages = [];
    let startPage, endPage;

    if (totalPages <= maxPagesToShow) {
      startPage = 1;
      endPage = totalPages;
    } else {
      if (currentPage <= Math.ceil(maxPagesToShow / 2)) {
        startPage = 1;
        endPage = maxPagesToShow;
      } else if (currentPage + Math.floor(maxPagesToShow / 2) >= totalPages) {
        startPage = totalPages - maxPagesToShow + 1;
        endPage = totalPages;
      } else {
        startPage = currentPage - Math.floor(maxPagesToShow / 2);
        endPage = currentPage + Math.floor(maxPagesToShow / 2);
      }
    }

    for (let i = startPage; i <= endPage; i++) {
      pages.push(
        <PageNumber
          key={i}
          page={i}
          currentPage={currentPage}
          onClick={handlePageChange}
        />
      );
    }

    if (endPage < totalPages) {
      if (endPage !== totalPages - 1) {
        pages.push(
          <span key="ellipsis" className="px-2">
            ...
          </span>
        );
      }
      pages.push(
        <PageNumber
          key={totalPages}
          page={totalPages}
          currentPage={currentPage}
          onClick={handlePageChange}
        />
      );
    }

    return pages;
  };

  return (
    // <div
    //   className={`flex items-center justify-between ${
    //     isBorder ? "border-t border-grey-300" : ""
    //   } py-3 text-black/70 font-medium ${paginationClass}`}
    // >
    <div
      className={`flex items-center justify-between ${
        isBorder ? "border-t border-gray-200" : ""
      } bg-gray-50 border border-gray-200 px-3 py-1 text-black/70 font-medium ${paginationClass}`}
    >
      <small>{`Total: ${totalRecords}`}</small>
      <div className="flex gap-4">
        <div className="flex gap-2 items-center">
          <label className="text-xs">{"Select"}: </label>
          <CustomSelect
            options={perPagesArr?.map((page) => ({ label: page, value: page }))}
            onChange={(value) => {
              setPerPage(value);
              setCurrentPage(1);
            }}
            value={perPage}
            hideCloseIcon={true}
          />
        </div>
        <div className="flex items-center gap-2.5">
          <span
            className="text-black-700 hover:text-black-700/80 cursor-pointer"
            onClick={() => handlePageChange(1)}
          >
            &laquo;
          </span>
          <span
            className="text-black-700 hover:text-black-700/80 cursor-pointer"
            onClick={() => handlePageChange(currentPage - 1)}
          >
            <Chevron className="rotate-90" />
          </span>

          {renderPageNumbers()}

          <span
            className="text-black-700 hover:text-black-700/80 cursor-pointer"
            onClick={() => handlePageChange(currentPage + 1)}
          >
            <Chevron className="-rotate-90" />
          </span>
          <span
            className="text-black-700 hover:text-black-700/80 cursor-pointer"
            onClick={() => handlePageChange(totalPages)}
          >
            &raquo;
          </span>
        </div>
      </div>
    </div>
  );
};

const PageNumber = ({ page, currentPage, onClick }) => {
  const activeClass =
    page === currentPage
      ? "bg-primary  text-white"
      : "bg-gray-200 text-black/70";
  return (
    <div
      className={`${activeClass} w-6 h-6 rounded-sm font-medium flex items-center justify-center cursor-pointer`}
      onClick={() => onClick(page)}
    >
      <small>{page}</small>
    </div>
  );
};

export default Pagination;
