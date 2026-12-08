import { z } from 'zod';
import { ImageUrl, imageUrlListIn, imageUrlListOut, MAX_GALLERY_PHOTOS, MAX_PLACE_PHOTOS } from '../image-url';
import { BIO_PHONE_MESSAGE, containsPhoneNumber } from '../phone-text';
import { Cents, CuisineTypes, Id, IsoDateTime, RateCents, startBeforeEnd, TimeRange, TipNote, TownCode, Weekday } from '../common';
import { CuisineType, MatchStatus, OfferKind, OfferStatus, PositionCode, PostingStatus, RaterRole, TimeBand, TipPolicy } from '../enums';

const Rating = z.number().min(1).max(5).nullable();
const Message = z.string().max(500);
/** A worker's "Sobre mí" (T1705): the same cap as the profile's bio (WorkerProfileDto). */
const Bio = z.string().max(1000);

/** What a restaurant sees in search. Never a phone number: only the verified flag. */
export const WorkerCardDto = z.object({
  userId: Id,
  firstName: z.string(),
  lastInitial: z.string().length(1),
  photoUrl: z.string().url().nullable(),
  /** Up to 2 more photos (T1701), same visibility as photoUrl. Optional so older responses still parse. */
  galleryUrls: imageUrlListOut(MAX_GALLERY_PHOTOS).optional(),
  positions: z.array(PositionCode),
  /** "Tipos de cocina que conoces" (T1700). Defaults to [] for a Marketplace that predates the field. */
  cuisineTypes: CuisineTypes.default([]),
  townCodes: z.array(TownCode),
  ratingAvg: Rating,
  ratingCount: z.number().int().min(0),
  phoneVerified: z.boolean(),
  availability: z.object({ windows: z.array(TimeRange) }).optional(),
  /** "Sobre mí" (max 1000, as on the profile). Optional so a Marketplace that predates the field still parses. */
  bio: Bio.nullable().optional(),
});

/**
 * The worker as a restaurant sees them on its own offers, applications and matches (T1100): name, photo, positions,
 * rating. No phone, no email, no surname. Shown to that restaurant even when the profile is not discoverable.
 */
export const WorkerSummaryDto = WorkerCardDto.pick({
  userId: true,
  firstName: true,
  lastInitial: true,
  photoUrl: true,
  galleryUrls: true,
  positions: true,
  cuisineTypes: true,
  ratingAvg: true,
  ratingCount: true,
  bio: true,
});

/** Public gig board item. Never a street address. */
export const PostingDto = z.object({
  id: Id,
  restaurant: z.object({
    id: Id,
    name: z.string(),
    slug: z.string(),
    townCode: TownCode,
    /** The restaurant's public description (T1705), up to Core's 2000. Optional so older responses still parse. */
    description: z.string().max(2000).nullable().optional(),
    logoUrl: z.string().url().nullable(),
    /** Photos of the place and the menu (T1701), like the logo. Optional so older responses still parse. */
    placePhotoUrls: imageUrlListOut(MAX_PLACE_PHOTOS).optional(),
    menuUrl: z.string().url().nullable().optional(),
    ratingAvg: Rating,
    tipPolicy: TipPolicy,
    tipNote: TipNote.nullable(),
    /** The restaurant's "Tipos de cocina" (T1700). Defaults to [] for a Marketplace that predates the field. */
    cuisineTypes: CuisineTypes.default([]),
  }),
  positionCode: PositionCode,
  startAt: IsoDateTime,
  endAt: IsoDateTime,
  hourlyRateCents: RateCents,
  estimatedPayCents: Cents,
  tipPolicy: TipPolicy,
  tipNote: TipNote.nullable(),
  note: Message.nullable(),
  status: PostingStatus,
});

export const GigsQuery = z.object({
  townCode: TownCode.optional(),
  positionCode: PositionCode.optional(),
  from: IsoDateTime.optional(),
  to: IsoDateTime.optional(),
  minRateCents: z.coerce.number().int().min(0).optional(),
  /** Gigs whose restaurant lists this cuisine (T1703). One value; an unknown code is refused. */
  cuisineType: CuisineType.optional(),
});

export const WorkerProfileDto = z.object({
  userId: Id,
  firstName: z.string(),
  lastInitial: z.string().length(1),
  bio: z.string().max(1000).nullable(),
  photoUrl: z.string().url().nullable(),
  /** Up to 2 more photos next to the main one, in display order (T1701). The main photo stays the card photo. */
  galleryUrls: imageUrlListOut(MAX_GALLERY_PHOTOS).optional(),
  positions: z.array(PositionCode),
  cuisineTypes: CuisineTypes.default([]),
  townCodes: z.array(TownCode),
  preferredDays: z.array(Weekday),
  preferredBands: z.array(TimeBand),
  maxHoursPerWeek: z.number().int().min(1).max(84).nullable(),
  minHourlyCents: RateCents.nullable(),
  minShiftMinutes: z.number().int().min(30).max(960).nullable(),
  maxShiftMinutes: z.number().int().min(30).max(960).nullable(),
  discoverable: z.boolean(),
  phoneVerified: z.boolean(),
  ratingAvg: Rating,
  ratingCount: z.number().int().min(0),
});
export const PutProfileBody = WorkerProfileDto.omit({
  userId: true,
  phoneVerified: true,
  ratingAvg: true,
  ratingCount: true,
}).extend({
  firstName: z.string().trim().min(1).max(60),
  lastInitial: z.string().trim().length(1),
  // T1705 review: no phone number in "Sobre mí" on save (restaurants see it). Output DTOs do not refuse: a bio stored
  // before this rule is masked on output instead (phone-text.ts).
  bio: z
    .string()
    .max(1000)
    .nullable()
    .refine((v) => v === null || !containsPhoneNumber(v), { message: BIO_PHONE_MESSAGE }),
  // Shape only here; Marketplace applies the host list (IMAGE_URL_HOSTS) before saving.
  photoUrl: ImageUrl.nullable().optional(),
  // T1701: shape only, at most 2, no repeats; Marketplace applies the host list. Absent keeps the stored list.
  galleryUrls: imageUrlListIn(MAX_GALLERY_PHOTOS).optional(),
  // Bounded by the number of distinct values (security review F2: every input array has a max).
  positions: z.array(PositionCode).max(PositionCode.options.length),
  townCodes: z.array(TownCode).max(TownCode.options.length),
  preferredDays: z.array(Weekday).max(7), // Weekday is 0..6
  preferredBands: z.array(TimeBand).max(TimeBand.options.length),
  // Optional: a caller that predates T1700 (or omits it) keeps the stored list; [] clears it. At most 5.
  cuisineTypes: CuisineTypes.optional(),
});

export const BlockBody = z.object({ restaurantId: Id });

export const CreatePostingBody = z
  .object({
    restaurantId: Id,
    positionCode: PositionCode,
    startAt: IsoDateTime,
    endAt: IsoDateTime,
    hourlyRateCents: RateCents,
    tipPolicyOverride: TipPolicy.optional(),
    note: Message.optional(),
  })
  .superRefine(startBeforeEnd);
/**
 * "Publicar como gig" (T1505): post an open schedule shift as it is. Position and times come from the shift; the
 * owner confirms the rate. No second shift is created: the posting references `shiftId`.
 */
export const CreatePostingFromShiftBody = z
  .object({
    restaurantId: Id,
    shiftId: Id,
    hourlyRateCents: RateCents,
    tipPolicyOverride: TipPolicy.optional(),
    note: Message.optional(),
  })
  .strict();
export const PatchPostingBody = z
  .object({
    version: z.number().int().min(1),
    startAt: IsoDateTime.optional(),
    endAt: IsoDateTime.optional(),
    hourlyRateCents: RateCents.optional(),
    note: Message.nullable().optional(),
  })
  .superRefine(startBeforeEnd);

export const SearchWorkersQuery = z.object({
  restaurantId: Id,
  positionCode: PositionCode.optional(),
  townCode: TownCode.optional(),
  from: IsoDateTime.optional(),
  to: IsoDateTime.optional(),
  minRating: z.coerce.number().min(1).max(5).optional(),
  q: z.string().trim().max(80).optional(),
  /** Workers whose profile lists this cuisine (T1703). One value; an unknown code is refused. */
  cuisineType: CuisineType.optional(),
  cursor: z.string().max(512).optional(),
});

/**
 * GET /workers/{userId}/visibility (T1104): may the token's restaurant see this worker's card, and so their photo?
 * True when the restaurant has any offer, application or match with the worker, or the worker is discoverable and
 * not blocked either way (Buscar personal / Cubrir turnos). Owner/manager only (`search:read`, tenant = restaurantId).
 */
export const WorkerVisibilityQuery = z.object({ restaurantId: Id });
export const WorkerVisibilityDto = z.object({ visible: z.boolean() });

/** POST /workers/summaries (T1705): the owner's team-page profiles. `userIds` are the restaurant's member ids. */
export const WorkerSummariesBody = z.object({
  restaurantId: Id,
  userIds: z.array(Id).min(1).max(200),
});
/**
 * A member's scheduling preferences from their worker profile (T1601), for the owner's shift suggestions ("Sugeridos"
 * in Horario). Days are 0=Mon..6=Sun; an empty list or null means no preference. Only on /workers/summaries, whose ids
 * are the restaurant's own members; never on search, offers or matches.
 */
export const WorkerSchedulePrefsDto = z.object({
  preferredDays: z.array(Weekday),
  preferredBands: z.array(TimeBand),
  maxHoursPerWeek: z.number().int().min(1).max(84).nullable(),
  minShiftMinutes: z.number().int().min(30).max(960).nullable(),
  maxShiftMinutes: z.number().int().min(30).max(960).nullable(),
});
/** One team-page profile: the summary plus the scheduling preferences (optional for a Marketplace before T1601). */
export const TeamWorkerSummaryDto = WorkerSummaryDto.extend({ schedule: WorkerSchedulePrefsDto.optional() });
export const WorkerSummariesDto = TeamWorkerSummaryDto.array();

export const RankedWorkerDto = WorkerCardDto.extend({ score: z.number(), reasons: z.array(z.string()) });
/**
 * A posting ranked for the worker (PREFERENCES). `mismatches` lists the worker preferences the posting misses
 * (T1306), as matching dictionary keys `matching.mismatch.{position,town,rate,shift_length,schedule,hours_cap}`;
 * empty when it fits them all. Strings, like `reasons`, so a new key never breaks an older reader. Defaults to []
 * for responses from a Marketplace that predates the field.
 */
export const RankedPostingDto = PostingDto.extend({
  score: z.number(),
  reasons: z.array(z.string()),
  mismatches: z.array(z.string()).max(16).default([]),
});

export const CreateOfferBody = z.object({ postingId: Id, workerUserId: Id, message: Message.optional() });
export const CreateApplicationBody = z.object({ postingId: Id, message: Message.optional() });
/** GET /postings/{id}/apply-check (T1501): whether the caller already has a shift or booking in the posting's window. */
export const ApplyCheckDto = z.object({ busy: z.boolean() });
export const RespondOfferBody = z.object({ action: z.enum(['ACCEPT', 'DECLINE']) });
/**
 * The match an accepted offer produced (T1301), so the owner's card and the worker's "Mis solicitudes" can say the
 * shift could not be assigned. `failureReason` is a code (WORKER_BUSY | SHIFT_UNAVAILABLE | SHIFT_TAKEN), never free
 * text; a FAILED match means the posting reopened. Null when the offer has no match (yet, or it was declined).
 */
export const OfferMatchDto = z.object({
  status: MatchStatus,
  failureReason: z.string().max(200).nullable(),
});
/** The job an offer or application is for (T1821): the restaurant's public name and slug, and the shift's position and window. */
const OfferJobDto = z.object({
  restaurantName: z.string().max(200),
  restaurantSlug: z.string(),
  positionCode: PositionCode,
  startAt: IsoDateTime,
  endAt: IsoDateTime,
});
export const OfferDto = z.object({
  id: Id,
  postingId: Id,
  kind: OfferKind,
  restaurantId: Id,
  workerUserId: Id,
  status: OfferStatus,
  hourlyRateCents: RateCents,
  tipPolicy: TipPolicy,
  message: Message.nullable(),
  expiresAt: IsoDateTime,
  /** Restaurant side only; null for the worker, or when the worker has no profile. Default keeps old producers valid. */
  worker: WorkerSummaryDto.nullable().default(null),
  /** The match this offer produced (T1301). Default keeps responses from a Marketplace that predates the field valid. */
  match: OfferMatchDto.nullable().default(null),
  /**
   * EXPIRED only (T1818): true when the posting was filled by someone else's acceptance, so the restaurant chose another
   * applicant; false or absent for a real expiry. Optional so responses from a Marketplace that predates it stay valid.
   */
  filledElsewhere: z.boolean().optional(),
  /** The job the offer is for (T1821). Default keeps responses from a Marketplace that predates it valid. */
  job: OfferJobDto.nullable().default(null),
});
export const ListOffersQuery = z.object({ role: z.enum(['restaurant', 'worker']), status: OfferStatus.optional() });

export const MatchDto = z.object({
  id: Id,
  offerId: Id,
  postingId: Id,
  restaurantId: Id,
  workerUserId: Id,
  shiftId: Id.nullable(),
  status: MatchStatus,
  /** FAILED only: WORKER_BUSY | SHIFT_UNAVAILABLE | SHIFT_TAKEN. */
  failureReason: z.string().max(200).nullable().optional(),
  startAt: IsoDateTime,
  endAt: IsoDateTime,
  hourlyRateCents: RateCents,
  /** The posting's position (T1505, Mis turnos). Optional so a Marketplace that predates the field still parses. */
  positionCode: PositionCode.optional(),
  /** Restaurant side only; null for the worker, or when the worker has no profile. Default keeps old producers valid. */
  worker: WorkerSummaryDto.nullable().default(null),
});
/** POST /offers/{id}/respond (T609): the offer after the action, and the match when both sides said yes. */
export const RespondOfferResult = z.object({ offer: OfferDto, match: MatchDto.nullable() });
export const ListMatchesQuery = z.object({ role: z.enum(['restaurant', 'worker']), status: MatchStatus.optional() });
export const CompleteMatchBody = z
  .object({
    confirmedMinutes: z.number().int().min(0).max(1440).optional(),
    adjustmentReason: z.string().trim().min(1).max(500).optional(),
  })
  .refine((v) => v.confirmedMinutes === undefined || v.adjustmentReason !== undefined, {
    path: ['adjustmentReason'],
    message: 'required when confirmedMinutes is given',
  });

export const CreateRatingBody = z.object({
  matchId: Id,
  stars: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
});
export const CreateReportBody = z.object({
  subjectUserId: Id.optional(),
  restaurantId: Id.optional(),
  reason: z.string().trim().min(1).max(1000),
});

/** A rating as its parties see it. The rater is named by role only, never by user id. */
export const RatingDto = z.object({
  id: Id,
  matchId: Id,
  raterRole: RaterRole,
  stars: z.number().int().min(1).max(5),
  comment: z.string().max(1000).nullable(),
  createdAt: IsoDateTime,
});
/** A block: `blockedBy` is the side that created it; only that side can remove it. */
export const BlockDto = z.object({
  userId: Id,
  restaurantId: Id,
  blockedBy: z.enum(['WORKER', 'RESTAURANT']),
  createdAt: IsoDateTime,
});
/** Restaurant side: block a worker (the restaurant is the token's tenant). */
export const RestaurantBlockBody = z.object({ workerUserId: Id });
/** Reports are write-only: the reporter gets back the id and time, nothing else. */
export const ReportDto = z.object({ id: Id, createdAt: IsoDateTime });

export type WorkerCardDto = z.infer<typeof WorkerCardDto>;
export type WorkerSummaryDto = z.infer<typeof WorkerSummaryDto>;
export type WorkerSummariesBody = z.infer<typeof WorkerSummariesBody>;
export type WorkerSchedulePrefsDto = z.infer<typeof WorkerSchedulePrefsDto>;
export type TeamWorkerSummaryDto = z.infer<typeof TeamWorkerSummaryDto>;
export type PostingDto = z.infer<typeof PostingDto>;
export type GigsQuery = z.infer<typeof GigsQuery>;
export type WorkerProfileDto = z.infer<typeof WorkerProfileDto>;
export type PutProfileBody = z.infer<typeof PutProfileBody>;
export type CreatePostingBody = z.infer<typeof CreatePostingBody>;
export type CreatePostingFromShiftBody = z.infer<typeof CreatePostingFromShiftBody>;
export type SearchWorkersQuery = z.infer<typeof SearchWorkersQuery>;
export type WorkerVisibilityQuery = z.infer<typeof WorkerVisibilityQuery>;
export type WorkerVisibilityDto = z.infer<typeof WorkerVisibilityDto>;
export type OfferMatchDto = z.infer<typeof OfferMatchDto>;
export type OfferDto = z.infer<typeof OfferDto>;
export type MatchDto = z.infer<typeof MatchDto>;
export type RespondOfferResult = z.infer<typeof RespondOfferResult>;
export type CompleteMatchBody = z.infer<typeof CompleteMatchBody>;
export type RatingDto = z.infer<typeof RatingDto>;
export type BlockDto = z.infer<typeof BlockDto>;
export type ReportDto = z.infer<typeof ReportDto>;
