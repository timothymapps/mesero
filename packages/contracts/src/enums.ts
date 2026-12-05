import { z } from 'zod';

// Values must match docs/plan/schemas.md exactly (enum-parity test enforces it).

// core
export const Role = z.enum(['OWNER', 'MANAGER', 'STAFF']);
export const MembershipStatus = z.enum(['INVITED', 'PENDING', 'ACTIVE', 'ENDED', 'REJECTED']);
export const Engagement = z.enum(['PERMANENT', 'GIG']);
export const TipPolicy = z.enum(['POOLED', 'INDIVIDUAL', 'NONE']);
export const GrantReason = z.enum(['HIRE', 'BOOKING']);
export const InviteStatus = z.enum(['OPEN', 'ACCEPTED', 'EXPIRED', 'REVOKED']);

// shared (core restaurants, marketplace worker profiles); stored as text[], labels in @mesero/ui es-PR (T1700)
export const CuisineType = z.enum([
  'CRIOLLA',
  'TIPICA',
  'ASIATICA',
  'ITALIANA',
  'MEXICANA',
  'MARISCOS',
  'PARRILLA',
  'AMERICANA',
  'MEDITERRANEA',
  'VEGETARIANA',
  'PANADERIA',
  'DESAYUNOS',
  'BAR',
  'ELEGANTE',
  'FUSION',
]);

// workforce
export const PositionCode = z.enum([
  'SERVER',
  'BUSSER',
  'HOST',
  'BARTENDER',
  'COOK',
  'DISHWASHER',
  'MANAGER',
  'OTHER',
]);
export const ShiftStatus = z.enum(['DRAFT', 'PUBLISHED', 'ASSIGNED', 'COMPLETED', 'CANCELLED']);
export const ShiftSource = z.enum(['SCHEDULE', 'GIG']);
export const RequestStatus = z.enum(['PENDING', 'APPROVED', 'DENIED', 'CANCELLED']);

// calendar
export const OccupancyKind = z.enum(['SHIFT', 'RESERVED', 'IMPORTED_BUSY']);
export const RuleKind = z.enum(['WEEKLY', 'ONE_OFF']);

// marketplace
export const TimeBand = z.enum(['MORNING', 'LUNCH', 'AFTERNOON', 'DINNER', 'LATE']);
export const PostingStatus = z.enum(['OPEN', 'FILLED', 'CANCELLED', 'EXPIRED']);
export const OfferKind = z.enum(['OFFER', 'APPLICATION']);
export const OfferStatus = z.enum([
  'OFFERED',
  'APPLIED',
  'ACCEPTED_BY_WORKER',
  'ACCEPTED_BY_RESTAURANT',
  'DECLINED',
  'EXPIRED',
]);
export const MatchStatus = z.enum(['RESERVING', 'CONFIRMED', 'FAILED', 'COMPLETED', 'PAID', 'CANCELLED']);
export const RaterRole = z.enum(['RESTAURANT', 'WORKER']);

// payments
export const PaymentStatus = z.enum([
  'PENDING',
  'REQUIRES_ACTION',
  'SUCCEEDED',
  'FAILED',
  'REFUNDED',
  'CANCELLED',
]);
export const LedgerAccount = z.enum([
  'RESTAURANT_RECEIVABLE',
  'WORKER_PAYABLE',
  'PLATFORM_FEE',
  'STRIPE_FEES',
  'PLATFORM_CASH',
]);

// notifications
export const Channel = z.enum(['PUSH', 'SMS', 'EMAIL']);
export const DeliveryStatus = z.enum(['PENDING', 'SENT', 'FAILED', 'SKIPPED']);

/** Every enum by its schemas.md name (used by the parity test). */
export const ENUMS = {
  Role,
  MembershipStatus,
  Engagement,
  TipPolicy,
  GrantReason,
  InviteStatus,
  CuisineType,
  PositionCode,
  ShiftStatus,
  ShiftSource,
  RequestStatus,
  OccupancyKind,
  RuleKind,
  TimeBand,
  PostingStatus,
  OfferKind,
  OfferStatus,
  MatchStatus,
  RaterRole,
  PaymentStatus,
  LedgerAccount,
  Channel,
  DeliveryStatus,
} as const;

export type Role = z.infer<typeof Role>;
export type MembershipStatus = z.infer<typeof MembershipStatus>;
export type Engagement = z.infer<typeof Engagement>;
export type TipPolicy = z.infer<typeof TipPolicy>;
export type GrantReason = z.infer<typeof GrantReason>;
export type InviteStatus = z.infer<typeof InviteStatus>;
export type CuisineType = z.infer<typeof CuisineType>;
export type PositionCode = z.infer<typeof PositionCode>;
export type ShiftStatus = z.infer<typeof ShiftStatus>;
export type ShiftSource = z.infer<typeof ShiftSource>;
export type RequestStatus = z.infer<typeof RequestStatus>;
export type OccupancyKind = z.infer<typeof OccupancyKind>;
export type RuleKind = z.infer<typeof RuleKind>;
export type TimeBand = z.infer<typeof TimeBand>;
export type PostingStatus = z.infer<typeof PostingStatus>;
export type OfferKind = z.infer<typeof OfferKind>;
export type OfferStatus = z.infer<typeof OfferStatus>;
export type MatchStatus = z.infer<typeof MatchStatus>;
export type RaterRole = z.infer<typeof RaterRole>;
export type PaymentStatus = z.infer<typeof PaymentStatus>;
export type LedgerAccount = z.infer<typeof LedgerAccount>;
export type Channel = z.infer<typeof Channel>;
export type DeliveryStatus = z.infer<typeof DeliveryStatus>;
