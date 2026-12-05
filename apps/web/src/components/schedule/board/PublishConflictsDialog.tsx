'use client';

// "Publicar semana" with conflicts (T1600): lists the week's draft shifts that have a conflict, each with its reason,
// before publishing. Conflicts warn and never block: the owner publishes anyway or goes back to fix them.
import { esPR } from '@mesero/ui/i18n';
import { useId } from 'react';
import { Button } from 'components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from 'components/ui/dialog';

const copy = esPR.owner.schedule.availability;

export interface PublishConflict {
  id: string;
  /** "Valeria Ortiz" */
  who: string;
  /** "martes, 2 de marzo" */
  day: string;
  /** "5:00–11:00 p. m." */
  time: string;
  reason: string;
}

export interface PublishConflictsDialogProps {
  conflicts: readonly PublishConflict[];
  busy: boolean;
  onPublish(): void;
  onClose(): void;
}

export function PublishConflictsDialog({ conflicts, busy, onPublish, onClose }: PublishConflictsDialogProps) {
  const id = useId();
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent aria-describedby={`${id}-intro`}>
        <DialogHeader>
          <DialogTitle>{copy.publishTitle}</DialogTitle>
          <DialogDescription id={`${id}-intro`}>{copy.publishIntro(conflicts.length)}</DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto text-sm" aria-label={copy.publishTitle}>
          {conflicts.map((c) => (
            <li key={c.id} className="rounded-control border border-destructive px-3 py-2" data-conflict={c.id}>
              <span className="font-semibold text-ink">{c.who}</span>
              {' · '}
              <span>{c.day}</span>
              {' · '}
              <span className="tabular-nums">{c.time}</span>
              <span className="block font-medium text-status-cancelled-foreground">{c.reason}</span>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {copy.publishBack}
          </Button>
          <Button disabled={busy} onClick={onPublish}>
            {copy.publishAnyway}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
