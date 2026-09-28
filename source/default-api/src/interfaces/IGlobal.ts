export interface IGlobalSearchRequest {
  searchText: string;
  limit?: number;
}

export interface IGlobalSearchItem {
  type: string;
  id: string;
  title: string;
  subtitle?: string;
  raw: any;
  score?: number;
}
