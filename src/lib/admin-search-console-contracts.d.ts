interface SearchTotals {
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
}

export interface SearchConsoleReport {
  startDate: string;
  endDate: string;
  current: SearchTotals;
  previous: SearchTotals;
  daily: { date: string; clicks: number; impressions: number }[];
  pages: { url: string; clicks: number; impressions: number }[];
}

export type SearchConsoleReply =
  { status: 'ready'; report: SearchConsoleReport; syncedAt: string } | { status: 'awaitingSync' | 'unavailable' };
