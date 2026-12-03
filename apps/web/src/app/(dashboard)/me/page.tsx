import { redirect } from 'next/navigation';
import { requireUser } from 'lib/session';

export default async function MePage() {
  await requireUser();
  redirect('/me/shifts');
}
