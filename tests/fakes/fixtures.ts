// Made-up records in the shapes the Stagera API returns.
export const EVENT_ID = "0a1b2c3d-0000-4000-8000-000000000001";
export const EVENT_2_ID = "0a1b2c3d-0000-4000-8000-000000000002";
export const SLOT_OPEN_ID = "0a1b2c3d-0000-4000-8000-0000000000a1";
export const SLOT_FULL_ID = "0a1b2c3d-0000-4000-8000-0000000000a2";
export const CREW_ID = "0a1b2c3d-0000-4000-8000-0000000000c1";

export const SHOP = { name: "Fake Sound Co", timezone: "America/Chicago" };

// 2026-11-28 03:00 UTC is 2026-11-27 9:00 PM in Chicago.
export const NOW = new Date("2026-11-28T03:00:00Z");

export const slotsForToday = {
  data: [
    {
      id: SLOT_FULL_ID,
      slot_id: SLOT_FULL_ID,
      event_id: EVENT_ID,
      role_id: null,
      role_name: "A1",
      quantity: 1,
      filled_count: 1,
      open_positions: 0,
      is_open: false,
      status: "open",
      call_time: "2026-11-27T14:00:00+00:00",
      end_time: "2026-11-27T23:00:00+00:00",
      event_day_shift_id: null,
      event_job_id: null,
      day_shift: null,
      shift_date: "2026-11-27",
      shift_date_source: "call_time",
      notes: null,
      candidates: [
        {
          candidate_id: "cand-1",
          crew_member: { id: "crew-a", name: "Avery Lane" },
          status: "confirmed",
          confirmed_at: null,
        },
      ],
      updated_at: "2026-11-01T00:00:00Z",
      changed_at: "2026-11-01T00:00:00Z",
    },
    {
      id: SLOT_OPEN_ID,
      slot_id: SLOT_OPEN_ID,
      event_id: EVENT_2_ID,
      role_id: null,
      role_name: "Stagehand",
      quantity: 2,
      filled_count: 0,
      open_positions: 2,
      is_open: true,
      status: "open",
      call_time: "2026-11-28T16:30:00+00:00",
      end_time: null,
      event_day_shift_id: null,
      event_job_id: null,
      day_shift: null,
      shift_date: "2026-11-28",
      shift_date_source: "call_time",
      notes: null,
      candidates: [],
      updated_at: "2026-11-01T00:00:00Z",
      changed_at: "2026-11-01T00:00:00Z",
    },
  ],
  events: [
    { id: EVENT_ID, name: "Harbor Gala", event_date: "2026-11-27", venue: "Pier 4", status: "confirmed" },
    { id: EVENT_2_ID, name: "Winter Market", event_date: "2026-11-28", venue: "Town Hall", status: "confirmed" },
  ],
  window: { start_date: "2026-11-27", end_date: "2026-11-28" },
  timezone: "America/Chicago",
  day_shifts: [],
  roles: [],
  truncated: false,
};

export const eventDetail = {
  data: {
    id: EVENT_ID,
    name: "Harbor Gala",
    status: "confirmed",
    status_label: "Confirmed",
    event_type: "corporate",
    start_date: "2026-11-27",
    end_date: "2026-11-27",
    event_date: "2026-11-27",
    event_start_time: "18:00:00",
    event_end_time: "23:00:00",
    venue: "Pier 4",
    venue_address: "4 Harbor Way",
    load_in_date: "2026-11-27",
    load_in_start_time: "12:00:00",
    load_in_end_time: null,
    load_out_date: "2026-11-28",
    load_out_start_time: "00:30:00",
    load_out_end_time: null,
    event_number: "EVT-2026-0042",
    client_quiet: false,
    tracking_only: false,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  },
};

export const slotsForEvent = {
  data: [
    { ...slotsForToday.data[0], event_id: EVENT_ID },
    { ...slotsForToday.data[1], event_id: EVENT_ID, call_time: "2026-11-27T17:00:00+00:00", shift_date: "2026-11-27" },
  ],
  event: { id: EVENT_ID, name: "Harbor Gala", event_date: "2026-11-27", venue: "Pier 4" },
  timezone: "America/Chicago",
  day_shifts: [],
  roles: [],
  truncated: false,
};

export const emptySlotsForEvent = { ...slotsForEvent, data: [] };

export const gearForEvent = {
  data: [
    {
      id: "res-1",
      equipment_id: "eq-1",
      event_id: EVENT_ID,
      vehicle_id: null,
      truck_position: null,
      start_date: "2026-11-27",
      end_date: "2026-11-28",
      quantity: 4,
      reservation_status: "confirmed",
      created_at: "2026-11-01T00:00:00Z",
      equipment: { id: "eq-1", name: "Wedge monitor", daily_rate: 25 },
    },
  ],
  pagination: { next_cursor: null, has_more: false },
};

export const emptyPage = { data: [], pagination: { next_cursor: null, has_more: false } };

export const crewMembers = {
  data: [
    { id: CREW_ID, first_name: "Jordan", last_name: "Reyes", is_active: true, email: null, created_at: "", worker_classification: "w2", updated_at: "", onboarding_forms: {} },
    { id: "inactive-crew", first_name: "Old", last_name: "Hand", is_active: false, email: null, created_at: "", worker_classification: "w2", updated_at: "", onboarding_forms: {} },
  ],
  pagination: { next_cursor: null, has_more: false },
};

export const gearOut = {
  data: [
    {
      id: "res-out-1",
      equipment_id: "eq-2",
      event_id: EVENT_ID,
      vehicle_id: null,
      truck_position: null,
      start_date: "2026-11-20",
      end_date: "2026-11-25",
      quantity: 2,
      reservation_status: "checked_out",
      created_at: "2026-11-01T00:00:00Z",
      equipment: { id: "eq-2", name: "Moving head", daily_rate: 80 },
      event: { id: EVENT_ID, name: "Harbor Gala", venue: "Pier 4", start_date: "2026-11-20", end_date: "2026-11-25" },
    },
    {
      id: "res-out-2",
      equipment_id: "eq-3",
      event_id: EVENT_2_ID,
      vehicle_id: null,
      truck_position: null,
      start_date: "2026-11-26",
      end_date: "2026-11-30",
      quantity: 1,
      reservation_status: "checked_out",
      created_at: "2026-11-01T00:00:00Z",
      equipment: { id: "eq-3", name: "Mixing console", daily_rate: 300 },
      event: { id: EVENT_2_ID, name: "Winter Market", venue: "Town Hall", start_date: "2026-11-26", end_date: "2026-11-30" },
    },
  ],
  pagination: { next_cursor: null, has_more: false },
};

export const preparedAssign = {
  prepared_id: "prep-1",
  action: "crew.assign",
  expires_at: "2026-11-28T03:05:00Z",
  preview: {
    summary: "Assign Jordan Reyes to Stagehand on Harbor Gala",
    target: { id: SLOT_OPEN_ID },
    changes: { crew_member_id: CREW_ID, allow_conflicts: false, double_book_reason: null },
    warnings: ["This crew member has an overlapping assignment."],
  },
};

export const confirmedAssign = {
  status: 201,
  body: {
    data: {
      candidate_id: "0a1b2c3d-0000-4000-8000-0000000000d1",
      slot_id: SLOT_OPEN_ID,
      crew_member_id: CREW_ID,
      status: "confirmed",
      delivery_status: "not_requested",
      conflict_override_used: false,
    },
  },
};
