import type { Metadata } from "next";
import CareerGame from "@/components/game/CareerGame";
import "./play.css";

export const metadata: Metadata = {
  title: "Career mode | TransitFlow",
  description:
    "Build bus and train lines across the region. Place stops, set frequencies and reinvest daily fare profits.",
  alternates: { canonical: "/play" },
};

export default function PlayPage() {
  return <CareerGame />;
}
