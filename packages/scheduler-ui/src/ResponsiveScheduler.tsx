// Picks the agenda below 768 px and the resource timeline above it. Same props as Scheduler.
import { Agenda } from './Agenda';
import { Scheduler } from './Scheduler';
import { useMediaQuery } from './useMediaQuery';
import type { SchedulerProps } from './types';

export const MOBILE_QUERY = '(max-width: 767px)';

export function ResponsiveScheduler(props: SchedulerProps) {
  const mobile = useMediaQuery(MOBILE_QUERY);
  return mobile ? <Agenda {...props} /> : <Scheduler {...props} />;
}
