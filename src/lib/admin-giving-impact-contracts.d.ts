interface GivingTotals {
  cents: number;
  giftCount: number;
}

export interface AdminGivingImpact extends GivingTotals {
  giverCount: number;
  parishes: (GivingTotals & { parishId: string; name: string; giverCount: number })[];
  monthly: (GivingTotals & { month: string })[];
}

export interface AdminParishGivingMetrics extends GivingTotals {
  asOf: string;
  year: number;
  giverCount: number;
  repeatGiverCount: number;
  lastGiftAt: string | null;
  monthly: (GivingTotals & { month: string })[];
  campaigns: (GivingTotals & { name: string })[];
}

export interface AdminParishMetrics {
  giving: AdminParishGivingMetrics | null;
  outside: ReportedOutsideGiving | null;
  funnel: AdminGivingFunnel | null;
  recurring: AdminRecurringGivingMetrics | null;
  stripe: {
    status: 'not_connected' | 'not_scanned' | 'complete';
    lastScanAt: string | null;
    donationPercent: number;
    unclassifiedNetCents: number;
    thresholdExposurePercent: number;
    riskBand: string;
  } | null;
}

export interface ReportedOutsideGiving extends GivingTotals {
  asOf: string;
}

export interface AdminGivingFunnel {
  firstTimeGivers: number;
  observedThirtyDays: number;
  madeSecondGiftWithinThirtyDays: number;
  firstGiftCampaigns: { name: string; giverCount: number }[];
}

export interface AdminRecurringGivingMetrics {
  active: number;
  paymentNeeded: number;
  unconfirmed: number;
  cancelledThisYear: number;
}

export interface AdminPaymentAttention {
  asOf: string;
  failedSince: string;
  churches: { parishId: string; failedGifts: number; openDisputes: number }[];
}

export interface AdminChurchGivingComparison {
  asOf: string;
  year: number;
  latestMonth: string;
  previousMonth: string;
  outsideAvailable: boolean;
  churches: (GivingTotals & {
    parishId: string;
    giverCount: number;
    latestMonthCents: number;
    previousMonthCents: number;
    outsideCents: number;
  })[];
}
