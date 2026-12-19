"use client";

import { useEffect, useRef } from "react";

export function DemoVideo() {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      video.pause();
      return;
    }
    video.play().catch(() => {});
  }, []);

  return (
    <video
      ref={ref}
      className="block aspect-[640/351] w-full bg-[var(--landing-band)] object-cover"
      poster="/landing-page.png"
      controls
      muted
      loop
      playsInline
      preload="metadata"
      aria-label="Demo of exploring GO routes, designing a line, and simulating service"
    >
      <source src="/demo.mp4" type="video/mp4" />
    </video>
  );
}
