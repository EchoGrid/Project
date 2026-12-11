"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import CallRoom from "@/components/call-room";

function CallRoomContent() {
  const params = useParams();
  return <CallRoom roomId={String(params.roomId || "")} />;
}

export default function CallRoomPage() {
  return (
    <Suspense fallback={<main className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">Opening call...</main>}>
      <CallRoomContent />
    </Suspense>
  );
}
