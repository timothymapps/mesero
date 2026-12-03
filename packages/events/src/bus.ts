import type { EventEnvelope, EventType } from '@mesero/contracts';

export interface EventBus {
  /** Must throw if the event was not accepted. Delivery is at-least-once. */
  publish(event: EventEnvelope): Promise<void>;
}

export type BusHandler = (event: EventEnvelope) => Promise<void> | void;

/** In-process bus for EVENT_BUS=memory (local dev and tests). Handlers run in order. */
export class InMemoryBus implements EventBus {
  readonly published: EventEnvelope[] = [];
  private readonly handlers = new Map<string, BusHandler[]>();

  subscribe(type: EventType | '*', handler: BusHandler): () => void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler);
    this.handlers.set(type, list);
    return () => {
      const current = this.handlers.get(type) ?? [];
      this.handlers.set(
        type,
        current.filter((h) => h !== handler),
      );
    };
  }

  async publish(event: EventEnvelope): Promise<void> {
    for (const h of [...(this.handlers.get(event.type) ?? []), ...(this.handlers.get('*') ?? [])]) {
      await h(event);
    }
    this.published.push(event);
  }
}
