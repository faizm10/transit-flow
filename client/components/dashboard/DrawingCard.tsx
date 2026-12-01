import Link from "next/link";
import { Bus, MapPin, Train } from "lucide-react";
import type { CustomRoute } from "@/lib/gtfs";
import { buildStaticMapUrl } from "@/lib/mapboxStaticImage";
import { drawingHref, type DrawingRow } from "@/lib/drawingStats";
import { formatRelativeTime, formatTimestamp } from "@/lib/format";
import { UserAvatar } from "./Section";

/** Static map of a drawn route, or a placeholder when it has under two points. */
export function DrawingThumb({
  drawing,
  width,
  height,
  className = "",
  eager = false,
}: {
  drawing: Pick<DrawingRow, "kind" | "data" | "name">;
  width: number;
  height: number;
  className?: string;
  /** Load immediately; for the large map at the top of a page. */
  eager?: boolean;
}) {
  const url = drawing.kind === "route" ? buildStaticMapUrl(drawing.data as CustomRoute, width, height) : null;
  if (!url) {
    return (
      <div
        className={`flex items-center justify-center bg-gray-100 text-xs text-gray-400 ${className}`}
        style={{ aspectRatio: `${width} / ${height}` }}
      >
        {drawing.kind === "station" ? <MapPin className="h-5 w-5" aria-label="Station" /> : "Not enough points to draw"}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Mapbox static image, already sized
    <img
      src={url}
      alt={`Map of ${drawing.name || "an unnamed route"}`}
      width={width}
      height={height}
      loading={eager ? "eager" : "lazy"}
      className={`w-full bg-gray-100 object-cover ${className}`}
      style={{ aspectRatio: `${width} / ${height}` }}
    />
  );
}

/** Who drew it: the account, or the anonymous browser. */
export function DrawingOwner({ drawing }: { drawing: DrawingRow }) {
  if (drawing.userId) {
    const label = drawing.userName ?? drawing.userLogin ?? "Signed-in user";
    return (
      <Link
        href={`/dashboard/users/${encodeURIComponent(drawing.userId)}`}
        className="relative z-10 inline-flex min-w-0 items-center gap-1.5 hover:text-[#007A33]"
      >
        <UserAvatar name={label} avatarUrl={drawing.userAvatar} size={18} />
        <span className="truncate">{label}</span>
      </Link>
    );
  }
  return (
    <span className="truncate" title={`Browser ${drawing.deviceId}`}>
      Anonymous · <span className="font-mono">{drawing.deviceId.slice(0, 8)}</span>
    </span>
  );
}

export function DrawingCard({ drawing }: { drawing: DrawingRow }) {
  const Icon = drawing.routeType === "train" ? Train : Bus;
  return (
    <li className="relative overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm transition-shadow focus-within:ring-2 focus-within:ring-[#007A33] hover:shadow-md">
      <DrawingThumb drawing={drawing} width={320} height={160} />
      <div className="space-y-1 p-3 text-sm">
        <div className="flex items-center gap-2">
          <Icon className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-label={drawing.routeType === "train" ? "Train" : "Bus"} />
          <Link
            href={drawingHref(drawing)}
            className="min-w-0 flex-1 truncate font-medium text-gray-900 after:absolute after:inset-0 focus:outline-none"
          >
            {drawing.name || "Untitled route"}
          </Link>
          {drawing.deletedAt && (
            <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-500">
              Deleted
            </span>
          )}
        </div>
        <p className="text-xs text-gray-400">
          {drawing.stopCount} stop{drawing.stopCount === 1 ? "" : "s"} ·{" "}
          <time dateTime={new Date(drawing.updatedAt).toISOString()} title={formatTimestamp(drawing.updatedAt)}>
            {formatRelativeTime(drawing.updatedAt)}
          </time>
        </p>
        <div className="flex min-w-0 text-xs text-gray-500">
          <DrawingOwner drawing={drawing} />
        </div>
      </div>
    </li>
  );
}
