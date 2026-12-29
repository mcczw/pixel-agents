import type { StandingSpot } from '../../../../core/src/layout/approvals.js';
import { APPROVALS_LINE_LEAVE_SEC } from '../../constants.js';
import type { Character } from '../types.js';

/** Whether an agent is waiting on the user: a permission to give, or an answer. */
export function waitsOnUser(ch: Character): boolean {
  return ch.permissionPending === true || (!ch.isActive && ch.waitingAwaitingInput === true);
}

/** What the line needs of the office (OfficeState supplies it). */
export interface ApprovalsLineWorld {
  readonly characters: ReadonlyMap<number, Character>;
  /** The line's places, the first at the desk; none without an approvals desk. */
  spots(): readonly StandingSpot[];
  /** Send a character to a place, or on to another; false when it can't go. */
  stand(agentId: number, spot: StandingSpot, onLost: () => void): boolean;
  /** Take a character out of its place. */
  leave(agentId: number): void;
}

/**
 * The line in front of the approvals desk (CONTEXT.md): agents waiting on the user, first
 * come first. Each stands at its place in the order; as one leaves, those behind move up.
 * Agents past the last place wait where they are, as in an office with no such desk, and
 * walk over as places free up.
 */
export class ApprovalsLine {
  private readonly world: ApprovalsLineWorld;
  /** Who waits, first come first, and the seconds since each one's wait ended (0 while on). */
  private readonly waiting = new Map<number, number>();
  /** Agents with no way to their place in this layout: they wait at their desks. */
  private readonly cutOff = new Set<number>();

  constructor(world: ApprovalsLineWorld) {
    this.world = world;
  }

  /** The agents in line or waiting for a place, in order. */
  order(): number[] {
    return [...this.waiting.keys()];
  }

  /** The layout changed: everyone may try again. */
  layoutChanged(): void {
    this.cutOff.clear();
  }

  update(dt: number): void {
    const spots = this.world.spots();
    if (spots.length === 0) {
      for (const id of this.waiting.keys()) this.world.leave(id);
      this.waiting.clear();
      return;
    }
    for (const ch of this.world.characters.values()) {
      if (!waitsOnUser(ch)) this.cutOff.delete(ch.id);
      if (this.canQueue(ch)) this.waiting.set(ch.id, 0);
    }
    for (const [id, since] of this.waiting) {
      const ch = this.world.characters.get(id);
      if (ch && this.canQueue(ch)) continue;
      const gone = !ch || this.cutOff.has(id) || ch.handPlaced;
      if (!gone && since + dt < APPROVALS_LINE_LEAVE_SEC) {
        this.waiting.set(id, since + dt);
        continue;
      }
      this.waiting.delete(id);
      this.world.leave(id);
    }
    let place = 0;
    for (const id of [...this.waiting.keys()]) {
      if (place >= spots.length) this.world.leave(id);
      else if (this.world.stand(id, spots[place], () => this.cutOff.add(id))) place++;
    }
  }

  private canQueue(ch: Character): boolean {
    return (
      !ch.isSubagent &&
      ch.matrixEffect !== 'despawn' &&
      waitsOnUser(ch) &&
      !ch.handPlaced &&
      !this.cutOff.has(ch.id)
    );
  }
}
