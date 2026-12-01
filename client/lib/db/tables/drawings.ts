import {
  pgTable,
  text,
  timestamp,
  integer,
  jsonb,
  primaryKey,
  index,
} from "drizzle-orm/pg-core";
import { users } from "./community";

// ── Map drawings ───────────────────────────────────────────────────────────
// Snapshot of the custom routes and stations each browser has drawn on /map
// (drizzle/0004_map_drawings.sql). Written only by POST /api/drawings, read
// only by the owner dashboard.
export const mapDrawings = pgTable(
  "map_drawings",
  {
    deviceId: text("device_id").notNull(),   // random per-browser id (localStorage)
    clientId: text("client_id").notNull(),   // the drawing's own id in the browser
    kind: text("kind").notNull(),            // "route" | "station"
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name"),
    routeType: text("route_type"),           // "bus" | "train" | "mixed"
    stopCount: integer("stop_count").notNull().default(0),
    data: jsonb("data").notNull(),           // CustomRoute | CustomStation as drawn
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ name: "map_drawings_pk", columns: [t.deviceId, t.kind, t.clientId] }),
    index("map_drawings_updated_idx").on(t.updatedAt.desc()),
  ]
);
