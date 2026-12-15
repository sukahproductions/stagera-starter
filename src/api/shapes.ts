// Reply shapes the spec leaves as a plain "object". Written from Stagera's API
// code (supabase/functions/api in the product repo) at API 2.88.0. Only the
// fields the pages use are listed; the reply carries more.
import type { components } from "./schema";

export type Crew = { id: string; name: string };

export type SlotCandidate = {
  candidate_id: string;
  crew_member: Crew;
  status: string;
  confirmed_at: string | null;
};

/** GET /shift_role_slots row: one crew spot (role) on a job. */
export type Slot = {
  id: string;
  slot_id: string;
  event_id: string;
  role_name: string;
  quantity: number;
  filled_count: number;
  open_positions: number;
  is_open: boolean;
  status: string;
  /** Timestamp with zone, or null when the spot has no time yet. */
  call_time: string | null;
  end_time: string | null;
  shift_date: string | null;
  candidates: SlotCandidate[];
};

export type SlotEvent = { id: string; name: string; event_date: string | null; venue: string | null; status?: string | null };

/** GET /shift_role_slots?start_date=&end_date= */
export type SlotRange = { data: Slot[]; events: SlotEvent[]; timezone: string };

/** GET /shift_role_slots?event_id= */
export type SlotsForJob = { data: Slot[]; event: SlotEvent; timezone: string };

/** GET /account_settings (only the fields used here). */
export type AccountSettings = { data: { company_name: string | null; timezone: string | null } };

export type Job = components["schemas"]["Event"];

/** GET /equipment_reservations with expand=equipment,event. */
export type Reservation = components["schemas"]["EquipmentReservation"] & {
  equipment?: { id: string; name: string } | null;
  event?: { id: string; name: string; venue: string | null } | null;
};

export type CrewMember = components["schemas"]["CrewMember"];

/** GET /me in hosted mode. There is no display name in this response. */
export type Me = {
  data: {
    user_id: string;
    organization_id: string;
    role: string;
    tier: number;
    capability_groups: string[];
    scopes: string[];
    sees_prices: boolean;
  };
};
