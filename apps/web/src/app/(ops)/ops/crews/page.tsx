"use client";
import { CrewDesk, useCrewDesk } from "@/components/CrewDesk";
export default function CrewQueue() {
  const desk = useCrewDesk(true);
  return (
    <div className="card">
      <CrewDesk desk={desk} operations />
    </div>
  );
}
