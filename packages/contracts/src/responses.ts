import type { z } from 'zod';
import { Problem, page } from './common';
import * as core from './api/core';
import * as workforce from './api/workforce';
import * as calendar from './api/calendar';
import * as marketplace from './api/marketplace';
import * as payments from './api/payments';
import * as notifications from './api/notifications';

/**
 * Every schema a service may send back to a caller. The privacy test walks this registry.
 * Add new response schemas here.
 */
export const RESPONSE_SCHEMAS: Readonly<Record<string, z.ZodTypeAny>> = {
  Problem,
  ContactGrantDto: core.ContactGrantDto,
  MembershipDto: core.MembershipDto,
  RestaurantPublicDto: core.RestaurantPublicDto,
  ContactRevealDto: core.ContactRevealDto,
  ShiftDto: workforce.ShiftDto,
  ShiftPage: page(workforce.ShiftDto),
  PublishShiftsResult: workforce.PublishShiftsResult,
  StaffDto: workforce.StaffDto,
  StaffList: workforce.StaffList,
  PositionDto: workforce.PositionDto,
  PositionList: workforce.PositionList,
  HoursDto: workforce.HoursDto,
  TimeOffDto: workforce.TimeOffDto,
  TimeOffList: workforce.TimeOffList,
  SwapDto: workforce.SwapDto,
  SwapList: workforce.SwapList,
  ReservationDto: calendar.ReservationDto,
  CheckManyDto: calendar.CheckManyDto,
  ImportResultDto: calendar.ImportResultDto,
  MyAvailabilityDto: calendar.MyAvailabilityDto,
  AvailabilityWindowsDto: calendar.AvailabilityWindowsDto,
  TeamAvailabilityDto: calendar.TeamAvailabilityDto,
  MyHoursDto: calendar.MyHoursDto,
  FeedTokenDto: calendar.FeedTokenDto,
  WorkerCardDto: marketplace.WorkerCardDto,
  WorkerCardPage: page(marketplace.WorkerCardDto),
  WorkerSummaryDto: marketplace.WorkerSummaryDto,
  WorkerSchedulePrefsDto: marketplace.WorkerSchedulePrefsDto,
  TeamWorkerSummaryDto: marketplace.TeamWorkerSummaryDto,
  WorkerSummariesDto: marketplace.WorkerSummariesDto,
  OfferMatchDto: marketplace.OfferMatchDto,
  WorkerVisibilityDto: marketplace.WorkerVisibilityDto,
  PostingDto: marketplace.PostingDto,
  WorkerProfileDto: marketplace.WorkerProfileDto,
  RankedWorkerDto: marketplace.RankedWorkerDto,
  RankedPostingDto: marketplace.RankedPostingDto,
  OfferDto: marketplace.OfferDto,
  MatchDto: marketplace.MatchDto,
  RatingDto: marketplace.RatingDto,
  BlockDto: marketplace.BlockDto,
  ReportDto: marketplace.ReportDto,
  ApplyCheckDto: marketplace.ApplyCheckDto,
  OnboardingDto: payments.OnboardingDto,
  AccountStatusDto: payments.AccountStatusDto,
  SetupIntentDto: payments.SetupIntentDto,
  PaymentMethodDto: payments.PaymentMethodDto,
  EarningsDto: payments.EarningsDto,
  ChargesDto: payments.ChargesDto,
  AutoPaySettingDto: payments.AutoPaySettingDto,
  QuoteDto: payments.QuoteDto,
  PaymentDto: payments.PaymentDto,
  NotificationPreferencesDto: notifications.NotificationPreferencesDto,
  NotificationItemDto: notifications.NotificationItemDto,
  NotificationInboxDto: notifications.NotificationInboxDto,
};

/** The only response schema allowed to contain a phone number. */
export const PHONE_ALLOWED_RESPONSES: readonly string[] = ['ContactRevealDto'];
