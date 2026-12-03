import type {
  Engagement,
  MatchStatus,
  OfferStatus,
  PositionCode,
  PostingStatus,
  Role,
  ShiftStatus,
  TimeBand,
  TipPolicy,
} from './enums';

// Spanish (Puerto Rico) display labels for user-facing enums.

export const POSITION_LABELS: Readonly<Record<PositionCode, string>> = {
  SERVER: 'Mesero/a',
  BUSSER: 'Ayudante de mesero',
  HOST: 'Anfitrión/a',
  BARTENDER: 'Bartender',
  COOK: 'Cocinero/a',
  DISHWASHER: 'Lavaplatos',
  MANAGER: 'Gerente',
  OTHER: 'Otro',
};

export const TIP_POLICY_LABELS: Readonly<Record<TipPolicy, string>> = {
  POOLED: 'Propinas en pozo común',
  INDIVIDUAL: 'Propinas individuales',
  NONE: 'Sin propinas',
};

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  OWNER: 'Dueño/a',
  MANAGER: 'Gerente',
  STAFF: 'Empleado/a',
};

export const ENGAGEMENT_LABELS: Readonly<Record<Engagement, string>> = {
  PERMANENT: 'Fijo',
  GIG: 'Por turno',
};

export const SHIFT_STATUS_LABELS: Readonly<Record<ShiftStatus, string>> = {
  DRAFT: 'Borrador',
  PUBLISHED: 'Publicado',
  ASSIGNED: 'Asignado',
  COMPLETED: 'Completado',
  CANCELLED: 'Cancelado',
};

export const TIME_BAND_LABELS: Readonly<Record<TimeBand, string>> = {
  MORNING: 'Mañana',
  LUNCH: 'Almuerzo',
  AFTERNOON: 'Tarde',
  DINNER: 'Cena',
  LATE: 'Noche',
};

export const POSTING_STATUS_LABELS: Readonly<Record<PostingStatus, string>> = {
  OPEN: 'Abierto',
  FILLED: 'Cubierto',
  CANCELLED: 'Cancelado',
  EXPIRED: 'Vencido',
};

export const OFFER_STATUS_LABELS: Readonly<Record<OfferStatus, string>> = {
  OFFERED: 'Ofrecido',
  APPLIED: 'Solicitado',
  ACCEPTED_BY_WORKER: 'Aceptado por el trabajador',
  ACCEPTED_BY_RESTAURANT: 'Aceptado por el restaurante',
  DECLINED: 'Rechazado',
  EXPIRED: 'Vencido',
};

export const MATCH_STATUS_LABELS: Readonly<Record<MatchStatus, string>> = {
  RESERVING: 'Reservando',
  CONFIRMED: 'Confirmado',
  FAILED: 'Fallido',
  COMPLETED: 'Completado',
  PAID: 'Pagado',
  CANCELLED: 'Cancelado',
};
