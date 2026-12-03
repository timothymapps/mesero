// Sensors for the scheduler (T523). Mouse and pen use PointerSensor with a 4 px activation distance. Touch uses
// TouchSensor with a 250 ms long-press (5 px tolerance), so a finger that moves before the press scrolls the page.
// PointerSensor also receives touch pointer events, so its activator ignores them to keep the long-press rule.
import { PointerSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';

class MouseAndPenSensor extends PointerSensor {
  static override activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: (event: Parameters<NonNullable<(typeof PointerSensor.activators)[number]['handler']>>[0], options: Parameters<NonNullable<(typeof PointerSensor.activators)[number]['handler']>>[1]) =>
        event.nativeEvent.pointerType !== 'touch' && PointerSensor.activators[0]!.handler(event, options),
    },
  ];
}

export const TOUCH_DELAY_MS = 250;
export const TOUCH_TOLERANCE_PX = 5;
export const POINTER_DISTANCE_PX = 4;

export function useSchedulerSensors() {
  return useSensors(
    useSensor(MouseAndPenSensor, { activationConstraint: { distance: POINTER_DISTANCE_PX } }),
    useSensor(TouchSensor, { activationConstraint: { delay: TOUCH_DELAY_MS, tolerance: TOUCH_TOLERANCE_PX } }),
  );
}
