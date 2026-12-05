// Ranked items as the Marketplace client returns them (T606). Contracts export these as values (zod schemas) only,
// so the types are the card types plus the engine's score and reasons (and, for postings, the worker preferences the
// posting misses, T1306).
import type { PostingDto, WorkerCardDto } from '@mesero/contracts';

export type RankedWorkerDto = WorkerCardDto & { score: number; reasons: string[] };
export type RankedPostingDto = PostingDto & { score: number; reasons: string[]; mismatches: string[] };
