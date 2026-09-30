import { ReactNode } from "react";

interface TableAction<T> {
  label: string;
  icon?: ReactNode;
  cb: (data: T[] | null) => void;
}

interface TableColumn<T> {
  accessor: string;
  header: string;
  subHeader?: ReactNode;
  isSubHeader?: boolean;
  // cell?: (value: T[keyof T]) => ReactNode;
  cell?: any;
  memberArray?: Array<any>;
}

export interface CommonTableProps<T> {
  queryKey?: string;
  queryFn?: (payload: { page: number; limit: number }) => Promise<any>;
  columns?: TableColumn<T>[];
  tableActions?: TableAction<T>[];
  uniqueKey?: string;
  emptyTablePlaceholder?: string;
  mainClass?: string;
  search?: string;
  filters?: Array<{ key: string; value: string }>;
  setCommonTableData?: any;
  numberType?: string;
  table_Data?: Array<any>;
  service?: string;
  destination?: string;
  ratecard_uuid?: string;
  global_search?: string;
  search_filters?: any;
  uuid?: string;
  isCompanyUuid?: boolean;
  log_key?: string;
  value?: string;
  paginationClass?: string;
  uuidTablePlaceholder?: string;
  isPagination?: boolean;
  setTableDataResult?: any;
  errorMessage?: string;
  minTableHeight?: number;
}
