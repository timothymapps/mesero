// Mis turnos (T1504): which of the signed-in person's shifts a staff member may see. Drafts are hidden until the owner
// publishes the week ("Publicar semana"); Calendar may still hold their time, but the list does not show them.

export interface MyShiftCandidate {
  userId: string | null;
  status: string;
}

/** The shifts assigned to `userId` that are not drafts. Other people's shifts are dropped as well. */
export function visibleMyShifts<T extends MyShiftCandidate>(shifts: readonly T[], userId: string): T[] {
  return shifts.filter((s) => s.userId === userId && s.status !== 'DRAFT');
}
