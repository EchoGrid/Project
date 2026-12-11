"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

export default function CallHomePage() {
  const router = useRouter();
  const [roomCode, setRoomCode] = useState("");
  const [error, setError] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  async function createCall() {
    const token = localStorage.getItem("token");
    if (!token) {
      setNeedsSignIn(true);
      setError("Sign in to start or join a video call.");
      return;
    }
    setNeedsSignIn(false);
    setIsCreating(true);
    setError("");
    try {
      const response = await fetch(`${apiUrl}/calls`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not create the call.");
      router.push(data.link);
    } catch (createError) {
      setError(createError.message || "Could not create the call.");
    } finally {
      setIsCreating(false);
    }
  }

  async function joinCall(event) {
    event.preventDefault();
    const token = localStorage.getItem("token");
    if (!token) {
      setNeedsSignIn(true);
      setError("Sign in to start or join a video call.");
      return;
    }
    setNeedsSignIn(false);
    let id = roomCode.trim();
    try {
      id = new URL(id, window.location.origin).pathname.split("/").filter(Boolean).pop() || id;
    } catch {
      // The value can be a short room code instead of a full link.
    }
    if (!id) {
      setError("Enter a meeting link or room ID.");
      return;
    }
    setIsJoining(true);
    setError("");
    try {
      const response = await fetch(`${apiUrl}/calls/${encodeURIComponent(id)}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ peerId: sessionStorage.getItem(`call-peer:${id}`) || crypto.randomUUID() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not join the call.");
      sessionStorage.setItem(`call-peer:${id}`, data.peerId);
      router.push(`/call/${encodeURIComponent(id)}`);
    } catch (joinError) {
      setError(joinError.message || "Could not join the call.");
    } finally {
      setIsJoining(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950 sm:px-8">
      <div className="mx-auto max-w-xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
          <ArrowLeft size={16} /> Home
        </Link>
        <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 sm:p-8">
          <Video className="h-8 w-8 text-slate-700 dark:text-slate-200" />
          <h1 className="mt-4 text-2xl font-semibold text-slate-900 dark:text-white">Video calls</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Create a private meeting link or enter a link from someone else.</p>
          {error && <p role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error} {needsSignIn && <Link href="/login" className="underline">Sign in</Link>}</p>}
          <Button className="mt-6 w-full" disabled={isCreating} onClick={createCall}>{isCreating ? "Creating call..." : "Create a call"}</Button>
          <form className="mt-7 space-y-3 border-t border-slate-200 pt-6 dark:border-slate-800" onSubmit={joinCall}>
            <Label htmlFor="room-code">Join with a link or room ID</Label>
            <Input id="room-code" value={roomCode} onChange={(event) => setRoomCode(event.target.value)} placeholder="Paste meeting link or room ID" />
            <Button type="submit" variant="outline" className="w-full" disabled={isJoining}>{isJoining ? "Joining..." : "Join call"}</Button>
          </form>
          <p className="mt-6 text-xs leading-5 text-slate-500 dark:text-slate-400">Calls are peer-to-peer and allow up to four people by default. A TURN server may be needed for some networks.</p>
        </section>
      </div>
    </main>
  );
}
