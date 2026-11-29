interface DonorSaintStory {
  primary?: boolean;
  name?: string;
  title?: string;
  storyText?: string;
  iconUrl?: string;
  reposeCentury?: string;
  feastRank?: string;
}
interface DonorLiturgicalDay {
  feastRank?: string;
  civilDate?: string;
  calendarType?: string;
  calendarDate?: string;
  saintStories?: DonorSaintStory[];
  saints?: string[];
  primarySaintTitle?: string;
  readingAppointments?: { type: string; ref: string; appointment?: string; preview?: string }[];
  epistleRef?: string;
  gospelRef?: string;
  epistlePreview?: string;
  gospelPreview?: string;
  feastTitle?: string;
  fastingRule?: string;
  nameDays?: { displayName: string; saintName: string }[];
  sourceConnected?: boolean;
  tone?: string;
  saintQuote?: string;
  saintQuoteAttribution?: string;
}
interface DonorSacramentRequest {
  status: string;
  confirmedDate?: string;
  requestedDate?: string;
  confirmedTime?: string;
  requestedTimeWindow?: string;
  otherTypeLabel?: string;
  sacramentType: string;
  clergyAssigned?: string;
}
interface DonorParishCalendarEvent {
  typeLabel?: string;
  hostName?: string;
  availabilityLabel?: string;
  href?: string;
  startsAt?: string;
  allDay?: boolean;
  commerceKind?: string;
  title?: string;
  url?: string;
  location?: string;
  description?: string;
  endsAt?: string;
}
interface DonorCalendarCelebration {
  date: string;
  type: string;
  years?: number;
  detail?: string;
  typeLabel?: string;
  label?: string;
}
interface DonorCalendarCelebrations {
  items?: DonorCalendarCelebration[];
}
interface DonorPagePayload {
  ok?: boolean;
  calendar?: string;
  date?: string;
  today?: DonorLiturgicalDay;
  feast?: ParishCalendarFeast | null;
  error?: string;
  requests?: DonorSacramentRequest[];
  subscriptionUrl?: string;
  events?: DonorParishCalendarEvent[];
  connected?: boolean;
  unavailable?: boolean;
  timezone?: string;
  milestones?: DonorCalendarCelebrations;
}
interface AppHeaderParish {
  liturgicalCalendar?: string;
  patronalFeast?: string;
  parishPatronalFeast?: string;
  patronalFeastId?: string;
  parishPatronalFeastName?: string;
  patronalFeastName?: string;
  parishName?: string;
  city?: string;
  parishPatronalFeastDate?: string;
  patronalFeastDate?: string;
  patronalFeastChurchDate?: string;
  funds?: ParishGivingOption[];
}
interface AppHeaderDonorProfile {
  liturgicalCalendar?: string;
}
declare function calendarLabel(calendar: string): string;
declare function nextFeastForCalendar(calendar?: string): ParishCalendarFeast | null;
declare const donorGiftUrl: import('./app.js').DonorAppBindings['donorGiftUrl'];
declare function parishHasGivingPlus(parish: AppHeaderParish): boolean;
declare const activeParishCampaigns: import('./app.js').DonorAppBindings['activeParishCampaigns'];
declare const campaignGoalCents: import('./app-giving-and-login.js').DonorAppPart2['campaignGoalCents'];
declare const campaignRaisedCents: import('./app-giving-and-login.js').DonorAppPart2['campaignRaisedCents'];
declare const campaignLabel: import('./app.js').DonorAppBindings['campaignLabel'];
declare const sacramentTypeLabels: Record<string, string>;

declare function setHtml(id: string, html: string): void;

interface DonorCalendarCelebration {
  icon?: string;
}
interface DonorSacramentRequest {
  id: string;
  locationAddress?: string;
}
interface AppHeaderParish {
  signupsEnabled?: boolean;
}
