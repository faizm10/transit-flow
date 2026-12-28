"use client";

import { useEffect, useRef, useState } from "react";
import type { Map } from "mapbox-gl";
import { ArrowUp, Minus, Plus } from "lucide-react";
import { Card } from "@astryxdesign/core/Card";
import { IconButton } from "@astryxdesign/core/IconButton";

function readCamera(map: Map) {
  return {
    bearing: map.getBearing(),
    canZoomIn: map.getZoom() < map.getMaxZoom(),
    canZoomOut: map.getZoom() > map.getMinZoom(),
  };
}

export default function MapCameraControls({ map }: { map: Map }) {
  const [camera, setCamera] = useState(() => readCamera(map));
  const compassDrag = useRef<{ x: number; bearing: number; moved: boolean } | null>(null);

  useEffect(() => {
    const updateCamera = () => setCamera(readCamera(map));
    map.on("zoom", updateCamera);
    map.on("rotate", updateCamera);
    return () => {
      map.off("zoom", updateCamera);
      map.off("rotate", updateCamera);
    };
  }, [map]);

  return (
    <div role="group" aria-label="Map camera" className="absolute right-2.5 top-2.5 z-10">
      <Card padding={0.5} className="flex flex-col gap-0.5 shadow-md">
        <IconButton label="Zoom in" icon={<Plus aria-hidden />} variant="ghost" isDisabled={!camera.canZoomIn} onClick={() => map.zoomIn()} />
        <IconButton label="Zoom out" icon={<Minus aria-hidden />} variant="ghost" isDisabled={!camera.canZoomOut} onClick={() => map.zoomOut()} />
        <IconButton
          label="Reset map bearing to north"
          icon={<ArrowUp style={{ transform: `rotate(${-camera.bearing}deg)` }} aria-hidden />}
          variant="ghost"
          className="touch-none"
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            compassDrag.current = { x: event.clientX, bearing: map.getBearing(), moved: false };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const drag = compassDrag.current;
            if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const distance = event.clientX - drag.x;
            if (!drag.moved && Math.abs(distance) < 4) return;
            drag.moved = true;
            map.setBearing(drag.bearing + distance * 0.8);
          }}
          onPointerCancel={() => { compassDrag.current = null; }}
          onClick={(event) => {
            if (event.detail === 0 || !compassDrag.current?.moved) map.resetNorth();
            compassDrag.current = null;
          }}
        />
      </Card>
    </div>
  );
}
