export type RegistrationStatus = 'Processed' | 'Pending Review' | 'Rejected' | 'Processing' | 'Failed';

export interface Registration {
  id: string;
  applicantName: string;
  submissionDate: string;
  status: RegistrationStatus;
  location: string;
  email: string;
  phone: string;
  content: string;
  requiredFieldsFilled: boolean;
  attachmentsIncluded: boolean;
  officer?: string;
  remarks?: string;
  rejectionReason?: string;
  assignedReviewerId?: string;
  updatedAt?: string;
  isPrinted?: boolean;
  isSchoolRegistration?: boolean;
  schoolName?: string;
  isInstitutionRegistration?: boolean;
  institutionName?: string;
}

export interface DashboardStats {
  total: number;
  processed: number;
  pendingReview: number;
  rejected: number;
  processing: number;
  failed: number;
  totalOfficers: number;
  activeOfficers: number;
  pendingOfficers: number;
  onDutyOfficers: number;
  institutionsCount?: number;
  institutionRecordsCount?: number;
}

export interface DailyReport {
  id: string;
  officerId: string;
  date: string;
  ethioCount: number;
  safaricomCount: number;
  total: number;
  remarks?: string;
  timestamp?: any;
  isSchoolRegistration?: boolean;
  schoolName?: string;
  isInstitutionRegistration?: boolean;
  institutionName?: string;
  studentCount?: number;
  nonStudentCount?: number;
}

export interface MonthlySummary {
  id: string;
  officerId: string;
  month: string;
  year: string;
  ethio: number;
  safaricom: number;
  total: number;
  processed: number;
  processing: number;
  rejected: number;
  failed: number;
  pendingReview: number;
  timestamp?: any;
}

export interface Notification {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  isRead: boolean;
  createdAt: string;
  actionHref?: string;
}

export interface SharedRegistrationPayload {
  id: string;
  applicantName: string;
  status: RegistrationStatus;
  phone?: string;
  location?: string;
  institutionName?: string;
  submissionDate?: string;
}

export interface Message {
  id: string;
  conversationId: string;
  text?: string;
  audioUrl?: string;
  audioDurationSeconds?: number;
  senderId: string;
  senderName: string;
  senderEmail: string;
  timestamp: any; 
  isEdited?: boolean;
  deletedFor?: string[];
  updatedAt?: any;
  replyToId?: string;
  replyToSenderName?: string;
  replyToText?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentType?: 'image' | 'file';
  sharedRegistration?: SharedRegistrationPayload;
  isCallLog?: boolean;
  callLogData?: {
    callType: 'voice' | 'video';
    event: 'started' | 'ended' | 'missed' | 'declined';
    durationSeconds?: number;
  };
  isExamSubmission?: boolean;
  examSubmission?: MeetingExamSubmission;
}

export interface Conversation {
  id: string;
  type: 'dm' | 'group';
  members: string[];
  name?: string;
  description?: string;
  lastMessage?: string;
  lastTimestamp?: any;
  lastSenderId?: string;
  lastSenderName?: string;
  lastReadBy?: Record<string, string>;
  typingBy?: Record<string, string>;
  createdBy?: string;
  pinnedMessageId?: string;
  activeCall?: CallSession | null;
  isMeetingRoom?: boolean;
  meetingData?: MeetingSession;
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  type: 'info' | 'alert' | 'update';
  author?: string;
  authorId?: string;
  targetRegion?: string;
  targetRole?: 'all' | 'admin' | 'reviewer';
  date: string;
  timestamp?: any;
  isPinned?: boolean;
  status?: 'published' | 'draft';
  expiresAt?: string;
  ctaLabel?: string;
  ctaHref?: string;
  updatedAt?: string;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: string;
  region?: string;
  cluster?: string;
  profilePhoto?: string;
  lastAnnouncementReadAt?: string;
  readAnnouncementIds?: string[];
  dismissedAnnouncementIds?: string[];
  lastMessageReadAt?: string;
  lastCallsViewedAt?: string;
  updatedAt?: string;
  isDutyActive?: boolean;
  isOnline?: boolean;
  lastSeenAt?: string;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  isSuspended?: boolean;
  suspendedReason?: string;
  suspendedAt?: string;
  suspendedUntil?: string;
  suspendedBy?: string;
}

export type LogoShape = 'rounded' | 'square' | 'circle';
export type NavStyle = 'floating-glass' | 'clay-3d' | 'docked-bar' | 'minimal-line';
export type TabBarStyle = 'clay-3d' | 'glass-pill' | 'underline' | 'segmented-solid';
export type MobileDockStyle = 'clay-dock' | 'floating-pill' | 'edge-bar';
export type ToastStyle = 'striped-bar' | 'frosted-glass' | 'solid-banner' | 'minimal-clean';
export type ToastPosition = 'bottom-right' | 'top-right' | 'top-center' | 'bottom-center';
export type ThemePresetId = 'fayda-navy' | 'emerald-civic' | 'royal-indigo' | 'amber-sovereign' | 'crimson-bureau' | 'custom';
export type SurfaceStyle = 'glass' | 'clay' | 'flat';
export type BorderRadiusScale = 'sharp' | 'balanced' | 'rounded' | 'pill';
export type UiDensity = 'comfortable' | 'compact';
export type AnnouncementTone = 'info' | 'success' | 'warning' | 'urgent';

export interface SystemSettings {
  id: string;
  bureauName: string;
  bureauTagline?: string;
  logoUrl: string;
  logoShape?: LogoShape;
  contactEmail?: string;
  contactPhone?: string;
  officeAddress?: string;
  operationalHours?: string;
  systemProtocol?: string;
  maintenanceMode?: boolean;
  maintenanceTitle?: string;
  maintenanceMessage?: string;
  maintenanceEndTime?: string;
  maintenanceAutoDisable?: boolean;
  maintenanceAllowStatusCheck?: boolean;
  maintenanceAllowedEmails?: string[];
  publicLookupEnabled?: boolean;
  primaryLanguage?: string;
  dateFormat?: string;
  institutionTargets?: Record<string, number>;
  slaTargetPct?: number;
  // Navigation & Tabs
  navStyle?: NavStyle;
  tabBarStyle?: TabBarStyle;
  mobileDockStyle?: MobileDockStyle;
  // Notification Toasts
  toastStyle?: ToastStyle;
  toastPosition?: ToastPosition;
  toastDurationMs?: number;
  toastShowProgress?: boolean;
  // Global Theme & Surfaces
  themePreset?: ThemePresetId;
  primaryColorHex?: string;
  accentColorHex?: string;
  surfaceStyle?: SurfaceStyle;
  borderRadius?: BorderRadiusScale;
  uiDensity?: UiDensity;
  // Global Announcement Ribbon
  announcementEnabled?: boolean;
  announcementText?: string;
  announcementTone?: AnnouncementTone;
  announcementDismissible?: boolean;
  updatedAt: any;
}

export interface AuditLog {
  id: string;
  officerId: string;
  officerName: string;
  action: string;
  targetId: string;
  details: string;
  timestamp: any;
}

export interface CallParticipantState {
  uid: string;
  name: string;
  role?: string;
  photoUrl?: string;
  isMuted: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
  isHandRaised?: boolean;
  joinedAt: string;
}

export interface CallSession {
  id: string;
  conversationId: string;
  conversationName: string;
  conversationType: 'dm' | 'group';
  callType: 'voice' | 'video';
  status: 'ringing' | 'active' | 'ended' | 'declined';
  callerId: string;
  callerName: string;
  targetMemberIds: string[];
  activeParticipantIds: string[];
  participants?: Record<string, CallParticipantState>;
  screenSharerId?: string;
  screenSharerName?: string;
  sharedScreenImage?: string;
  sharedScreenLabel?: string;
  offerSdp?: string;
  answerSdp?: string;
  sdpOffererId?: string;
  callerCandidates?: string[];
  calleeCandidates?: string[];
  sdpVersion?: number;
  startedAt: string;
  connectedAt?: string;
  endedAt?: string;
  endedBy?: string;
  updatedAt?: any;
}

export interface MeetingQuestion {
  id: string;
  question: string;
  options: string[];
  correctOptionIndex: number;
  points: number;
  explanation?: string;
}

export interface MeetingPoll {
  id: string;
  question: string;
  options: string[];
  votes?: Record<string, number>;
  isOpen: boolean;
}

export interface MeetingSession {
  id: string;
  title: string;
  agenda: string;
  category: 'Protocol Briefing' | 'Institution Training' | 'Quality Audit' | 'Emergency Sync';
  status: 'scheduled' | 'live' | 'ended';
  hostId: string;
  hostName: string;
  scheduledFor: string;
  startedAt?: string;
  endedAt?: string;
  activeParticipantIds: string[];
  attendeeIds: string[];
  participants?: Record<string, CallParticipantState>;
  screenSharerId?: string;
  screenSharerName?: string;
  sharedScreenImage?: string;
  sharedScreenLabel?: string;
  offerSdp?: string;
  answerSdp?: string;
  meetingNotes?: string;
  activePoll?: MeetingPoll;
  hasExam: boolean;
  examUnlocked: boolean;
  passingScorePct: number;
  examDurationMinutes: number;
  questions: MeetingQuestion[];
  createdAt: string;
  updatedAt?: any;
}

export interface MeetingExamSubmission {
  id: string;
  meetingId: string;
  meetingTitle: string;
  officerId: string;
  officerName: string;
  officerEmail?: string;
  answers: number[];
  correctCount: number;
  totalQuestions: number;
  earnedPoints: number;
  totalPoints: number;
  exactScorePct: number;
  passed: boolean;
  submittedAt: string;
}

export interface WebSupportTicket {
  id: string;
  reporterId: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole?: string;
  affectedPage: string;
  category:
    | 'PAGE_ERROR'
    | 'SYNC_DATA'
    | 'CALL_MEDIA'
    | 'EXPORT_PRINT'
    | 'UI_DISPLAY'
    | 'ACCOUNT_AUTH'
    | 'OTHER';
  severity: 'normal' | 'high' | 'critical';
  status: 'open' | 'investigating' | 'resolved';
  subject: string;
  description: string;
  diagnostics: {
    userAgent: string;
    viewport: string;
    language: string;
    online: boolean;
    pathname: string;
  };
  adminReply?: string;
  resolvedByName?: string;
  createdAt: string;
  updatedAt?: string;
}


