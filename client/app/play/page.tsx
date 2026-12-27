import type { Metadata } from "next";
import CareerGame from "@/components/game/CareerGame";
import "./play.css";

export const metadata: Metadata = {
  title: "Career mode | TransitFlow",
  description:
    "Grow a regional transit network over ten years. Build bus lines, respond to delays and earn the funding for rail.",
  alternates: { canonical: "/play" },
};

export default function PlayPage() {
  return <CareerGame />;
}
