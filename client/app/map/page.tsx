import { Suspense } from "react";
import MapPage from "@/components/map/MapPage";

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="flex h-dvh items-center justify-center bg-[var(--landing-band)] text-sm text-[var(--landing-muted)]">
          Loading map…
        </div>
      }
    >
      <MapPage />
    </Suspense>
  );
}
