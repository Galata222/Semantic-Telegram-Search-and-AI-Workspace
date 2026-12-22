import { useState, useEffect, useRef } from "react";
import type { SearchResult, SearchOptions } from "@telegram-search/core";

const DEBOUNCE_MS = 300;

export interface SearchFilterState {
  chatIds: string[];
  workspaceIds: string[];
  messageTypes: string[];
  senderNames: string[];
  dateFrom: number | undefined;
  dateTo: number | undefined;
}

const EMPTY_FILTERS: SearchFilterState = {
  chatIds: [],
  workspaceIds: [],
  messageTypes: [],
  senderNames: [],
  dateFrom: undefined,
  dateTo: undefined,
};

export interface UseSearchReturn {
  query: string;
  setQuery: (q: string) => void;
  results: SearchResult[];
  isSearching: boolean;
  totalFound: number;
  durationMs: number;
  filters: SearchFilterState;
  setFilters: (f: SearchFilterState) => void;
  activeFilterCount: number;
}

export function useSearch(): UseSearchReturn {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<SearchFilterState>(EMPTY_FILTERS);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [totalFound, setTotalFound] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeFilterCount =
    filters.chatIds.length +
    filters.workspaceIds.length +
    filters.messageTypes.length +
    filters.senderNames.length +
    (filters.dateFrom !== undefined ? 1 : 0) +
    (filters.dateTo !== undefined ? 1 : 0);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (!query.trim()) {
      setResults([]);
      setTotalFound(0);
      return;
    }

    timer.current = setTimeout(() => {
      setIsSearching(true);

      const searchFilters = {
        ...(filters.chatIds.length > 0 && { chatIds: filters.chatIds }),
        ...(filters.workspaceIds.length > 0 && { workspaceIds: filters.workspaceIds }),
        ...(filters.messageTypes.length > 0 && { messageTypes: filters.messageTypes }),
        ...(filters.senderNames.length > 0 && { senderNames: filters.senderNames }),
        ...(filters.dateFrom !== undefined && { dateFrom: filters.dateFrom }),
        ...(filters.dateTo !== undefined && { dateTo: filters.dateTo }),
      };

      const options: SearchOptions = {
        query,
        ...(Object.keys(searchFilters).length > 0 && { filters: searchFilters }),
        limit: 30,
      };

      chrome.runtime
        .sendMessage({ type: "SEARCH", payload: options })
        .then((res: unknown) => {
          const r = res as { ok: boolean; result: { results: SearchResult[]; totalFound: number; durationMs: number } };
          if (r.ok) {
            setResults(r.result.results);
            setTotalFound(r.result.totalFound);
            setDurationMs(r.result.durationMs);
          }
        })
        .catch(() => setResults([]))
        .finally(() => setIsSearching(false));
    }, DEBOUNCE_MS);

    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [query, filters]);

  return { query, setQuery, results, isSearching, totalFound, durationMs, filters, setFilters, activeFilterCount };
}
