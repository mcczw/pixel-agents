import {
  WANDER_MOVES_BEFORE_REST_MAX,
  WANDER_MOVES_BEFORE_REST_MIN,
  WANDER_PAUSE_MAX_SEC,
  WANDER_PAUSE_MIN_SEC,
} from '../../constants.js';
import type { Character, Seat } from '../types.js';
import { CharacterState } from '../types.js';
import { waitsOnUser } from './approvalsLine.js';
import { restInChair, walkAlong } from './characters.js';

type Tile = { col: number; row: number };

/** What the Lounge needs of the office (OfficeState supplies it). */
export interface LoungeWorld {
  readonly characters: ReadonlyMap<number, Character>;
  /** The Lounge's seats, by id; none without a Lounge. */
  seats(): ReadonlyMap<string, Seat>;
  /** The Lounge's walkable tiles. */
  tiles(): readonly Tile[];
  /** The tiles other characters stand on or walk to, as `col,row`. */
  taken(ch: Character): ReadonlySet<string>;
  /** The way from where `ch` stands to `to` (a seat's chair counts as open); null when
   *  there is none, empty when it stands there. */
  pathTo(ch: Character, to: Tile): Tile[] | null;
  /** Walk a character back to its own seat. */
  walkToSeat(ch: Character): void;
}

/** What an agent in the Lounge is up to. */
export interface LoungeStay {
  /** The Lounge seat it keeps for itself while there. Never its assigned seat: that one
   *  (`Character.seatId`) stays its own the whole time. */
  seatId: string | null;
  /** Walks left before it sits down again. */
  strollsLeft: number;
}

/**
 * The Lounge (CONTEXT.md): where agents go once their turn is over. Each takes a free seat
 * there, or stands when none is, gets up for a stroll inside the Area now and then, and
 * goes back to its own desk with its next turn. An office with no Lounge, or none an agent
 * can walk to, leaves it to wander as usual.
 */
export class Lounge {
  private readonly world: LoungeWorld;
  /** Agents with no way into the Lounge in this layout. */
  private readonly cutOff = new Set<number>();

  constructor(world: LoungeWorld) {
    this.world = world;
  }

  /** The layout changed: everyone may try again, and each stay finds its place anew. */
  layoutChanged(): void {
    this.cutOff.clear();
    for (const ch of this.world.characters.values()) {
      if (!ch.lounge) continue;
      if (this.world.tiles().length === 0 && this.world.seats().size === 0) {
        ch.lounge = undefined;
        continue;
      }
      ch.lounge.strollsLeft = 0;
      ch.state = CharacterState.IDLE;
      ch.wanderTimer = 0;
    }
  }

  /** One frame of an agent on no errand. False when the Lounge is not for it: the usual
   *  FSM moves it. */
  step(ch: Character, dt: number): boolean {
    if (!this.isFor(ch)) {
      if (ch.lounge) {
        ch.lounge = undefined;
        if (ch.seatId) this.world.walkToSeat(ch);
        else ch.state = CharacterState.IDLE;
      }
      return false;
    }
    if (!ch.lounge) {
      if (!this.enter(ch)) {
        this.cutOff.add(ch.id);
        return false;
      }
    } else if (!this.stillFree(ch, ch.lounge.seatId)) {
      ch.lounge.seatId = null;
      if (ch.state === CharacterState.TYPE) {
        this.stand(ch);
        ch.wanderTimer = 0;
      }
    }

    if (ch.path.length > 0) {
      walkAlong(ch, dt);
      if (ch.path.length === 0) this.arrive(ch);
      return true;
    }
    if (ch.state === CharacterState.WALK) this.arrive(ch);
    if (ch.state === CharacterState.TYPE) {
      ch.seatTimer -= dt;
      if (ch.seatTimer <= 0) {
        this.stand(ch);
        ch.lounge!.strollsLeft = randomInt(
          WANDER_MOVES_BEFORE_REST_MIN,
          WANDER_MOVES_BEFORE_REST_MAX,
        );
      }
      return true;
    }
    ch.wanderTimer -= dt;
    if (ch.wanderTimer <= 0) this.moveOn(ch);
    return true;
  }

  /** The agent is off on something else: its Lounge seat is free again. */
  leave(ch: Character): void {
    ch.lounge = undefined;
  }

  private isFor(ch: Character): boolean {
    return (
      !ch.isSubagent &&
      !ch.isActive &&
      !waitsOnUser(ch) &&
      !ch.handPlaced &&
      !this.cutOff.has(ch.id) &&
      (this.world.seats().size > 0 || this.world.tiles().length > 0)
    );
  }

  private enter(ch: Character): boolean {
    ch.lounge = { seatId: null, strollsLeft: 0 };
    if (this.goSit(ch) || this.goStand(ch)) return true;
    ch.lounge = undefined;
    return false;
  }

  /** The pause is over: another stroll, or a seat when it has had enough (or none yet). */
  private moveOn(ch: Character): void {
    const stay = ch.lounge!;
    if (stay.strollsLeft <= 0 || !stay.seatId) {
      if (this.goSit(ch)) return;
    }
    stay.strollsLeft--;
    if (!this.goStand(ch)) this.pause(ch);
  }

  /** Set off for its Lounge seat, or a free one; false when there is none to reach. */
  private goSit(ch: Character): boolean {
    const stay = ch.lounge!;
    const seats = this.world.seats();
    const free = shuffled([...seats.keys()].filter((id) => this.stillFree(ch, id)));
    const usual = stay.seatId ?? (ch.seatId && seats.has(ch.seatId) ? ch.seatId : null);
    if (usual) free.unshift(usual);
    for (const id of free) {
      const seat = seats.get(id)!;
      const path = this.world.pathTo(ch, { col: seat.seatCol, row: seat.seatRow });
      if (!path) continue;
      stay.seatId = id;
      this.setOff(ch, path);
      return true;
    }
    return false;
  }

  /** Set off for a free tile of the Lounge; false when there is none to reach. */
  private goStand(ch: Character): boolean {
    const taken = this.world.taken(ch);
    const free = this.world.tiles().filter((t) => !taken.has(`${t.col},${t.row}`));
    for (const tile of shuffled(free)) {
      const path = this.world.pathTo(ch, tile);
      if (!path) continue;
      this.setOff(ch, path);
      return true;
    }
    return false;
  }

  /** Whether a Lounge seat is free for `ch`: its own, or no one's desk and no one's stay. */
  private stillFree(ch: Character, seatId: string | null): boolean {
    if (seatId === null) return true;
    const seat = this.world.seats().get(seatId);
    if (!seat) return false;
    if (seatId === ch.seatId) return true;
    if (seat.assigned) return false;
    for (const other of this.world.characters.values()) {
      if (other !== ch && other.lounge?.seatId === seatId) return false;
    }
    return true;
  }

  private setOff(ch: Character, path: Tile[]): void {
    ch.path = path;
    if (path.length === 0) {
      ch.moveProgress = 0;
      this.arrive(ch);
      return;
    }
    if (ch.state !== CharacterState.WALK) {
      ch.moveProgress = 0;
      ch.frame = 0;
      ch.frameTimer = 0;
    }
    ch.state = CharacterState.WALK;
  }

  private arrive(ch: Character): void {
    const seat = ch.lounge?.seatId ? this.world.seats().get(ch.lounge.seatId) : undefined;
    if (seat && seat.seatCol === ch.tileCol && seat.seatRow === ch.tileRow) {
      ch.state = CharacterState.TYPE;
      ch.dir = seat.facingDir;
      ch.frame = 0;
      ch.frameTimer = 0;
      restInChair(ch);
      return;
    }
    this.stand(ch);
  }

  private stand(ch: Character): void {
    ch.state = CharacterState.IDLE;
    ch.frame = 0;
    ch.frameTimer = 0;
    this.pause(ch);
  }

  private pause(ch: Character): void {
    ch.wanderTimer =
      WANDER_PAUSE_MIN_SEC + Math.random() * (WANDER_PAUSE_MAX_SEC - WANDER_PAUSE_MIN_SEC);
  }
}

function randomInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function shuffled<T>(items: readonly T[]): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
