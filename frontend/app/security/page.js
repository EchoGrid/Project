"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

function formatDate(date) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(date));
}

function getPlace(metadata) {
  return [metadata.city, metadata.state, metadata.country].filter(Boolean).join(", ") || "Location unavailable";
}

function getDeviceName(metadata) {
  const browser = [metadata.browser, metadata.browserVersion].filter(Boolean).join(" ") || "Unknown browser";
  const device = [metadata.deviceModel, metadata.deviceType, metadata.operatingSystem].filter(Boolean).join(" · ");
  return device ? `${browser} · ${device}` : browser;
}

export default function SecurityPage() {
  const router = useRouter();
  const [profile, setProfile] = useState(null);
  const [security, setSecurity] = useState(null);
  const [theme, setTheme] = useState("light");
  const [isLoading, setIsLoading] = useState(true);
  const [workingItem, setWorkingItem] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadPage() {
      const token = localStorage.getItem("token");
      if (!token) {
        router.replace("/login");
        return;
      }

      try {
        const headers = { Authorization: `Bearer ${token}` };
        const [profileResponse, securityResponse] = await Promise.all([
          fetch(`${apiUrl}/auth/me`, { headers }),
          fetch(`${apiUrl}/auth/security`, { headers }),
        ]);

        if (profileResponse.status === 401 || securityResponse.status === 401) {
          localStorage.removeItem("token");
          router.replace("/login");
          return;
        }

        const profileData = await profileResponse.json();
        const securityData = await securityResponse.json();
        if (!profileResponse.ok || !securityResponse.ok) {
          throw new Error(profileData.message || securityData.message || "Could not load security settings.");
        }

        setProfile(profileData);
        setSecurity(securityData);
        setTheme(profileData.theme || "dark");
        if (profileData.theme) localStorage.setItem("theme", profileData.theme);
        document.documentElement.classList.toggle("dark", profileData.theme === "dark");
      } catch (requestError) {
        setError(requestError.message || "Could not connect to the server.");
      } finally {
        setIsLoading(false);
      }
    }

    loadPage();
  }, [router]);

  async function saveTheme(nextTheme) {
    const token = localStorage.getItem("token");
    setWorkingItem("theme");
    setError("");

    try {
      const response = await fetch(`${apiUrl}/auth/theme`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ theme: nextTheme }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not save theme preference.");

      setTheme(result.theme);
      localStorage.setItem("theme", result.theme);
      setProfile((currentProfile) => ({ ...currentProfile, theme: result.theme, themeManuallySet: true }));
      document.documentElement.classList.toggle("dark", result.theme === "dark");
    } catch (requestError) {
      setError(requestError.message || "Could not save theme preference.");
    } finally {
      setWorkingItem("");
    }
  }

  async function revokeItem(kind, item) {
    const token = localStorage.getItem("token");
    const itemId = item._id;
    const url = kind === "session"
      ? `${apiUrl}/auth/security/sessions/${itemId}`
      : `${apiUrl}/auth/security/devices/${itemId}`;
    setWorkingItem(itemId);
    setError("");

    try {
      const response = await fetch(url, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not update this item.");

      if (kind === "session") {
        setSecurity((current) => ({
          ...current,
          sessions: current.sessions.map((session) => session._id === itemId
            ? { ...session, revokedAt: new Date().toISOString() }
            : session),
        }));
        if (itemId === security.currentSessionId) {
          localStorage.removeItem("token");
          router.replace("/login");
        }
      } else {
        setSecurity((current) => ({
          ...current,
          trustedDevices: current.trustedDevices.map((device) => device._id === itemId
            ? { ...device, revokedAt: new Date().toISOString() }
            : device),
        }));
      }
    } catch (requestError) {
      setError(requestError.message || "Could not update this item.");
    } finally {
      setWorkingItem("");
    }
  }

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <LoaderCircle className="h-6 w-6 animate-spin text-slate-500" aria-label="Loading security settings" />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <Button variant="ghost" className="mb-5" onClick={() => router.push("/")}>
          <ArrowLeft /> Home
        </Button>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Account security</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Review your sign-ins, trusted devices, and display preference.
        </p>
        {profile && <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Signed in as {profile.username} · {profile.email}</p>}

        {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <section className="mt-7 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-semibold text-slate-900 dark:text-white">Theme preference</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            If you have not chosen a theme here, sign-ins from 5:00 AM to 11:59 AM IST use light theme, and sign-ins at other times use dark theme. Your manual choice is saved to your account and takes priority on later sign-ins.
          </p>
          <div className="mt-4 flex gap-2">
            <Button variant={theme === "light" ? "default" : "outline"} disabled={workingItem === "theme"} onClick={() => saveTheme("light")}>Light</Button>
            <Button variant={theme === "dark" ? "default" : "outline"} disabled={workingItem === "theme"} onClick={() => saveTheme("dark")}>Dark</Button>
          </div>
        </section>

        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-semibold text-slate-900 dark:text-white">Active sessions</h2>
          <div className="mt-4 space-y-3">
            {security?.sessions?.length ? security.sessions.map((session) => {
              const isActive = !session.revokedAt && new Date(session.expiresAt) > new Date();
              return (
                <div key={session._id} className="flex flex-col gap-3 border-t border-slate-100 pt-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {getDeviceName(session.metadata)} {session._id === security.currentSessionId && "· This session"}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {getPlace(session.metadata)} · IP {session.metadata.ip || "Unknown"} · Signed in {formatDate(session.createdAt)}
                    </p>
                    {!isActive && <p className="mt-1 text-xs text-slate-500">Ended {session.revokedAt ? formatDate(session.revokedAt) : "after expiry"}</p>}
                  </div>
                  {isActive && (
                    <Button variant="outline" disabled={workingItem === session._id} onClick={() => revokeItem("session", session)}>
                      {workingItem === session._id ? "Revoking..." : "Revoke session"}
                    </Button>
                  )}
                </div>
              );
            }) : <p className="text-sm text-slate-500 dark:text-slate-400">No sessions recorded yet.</p>}
          </div>
        </section>

        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-semibold text-slate-900 dark:text-white">Trusted devices</h2>
          <div className="mt-4 space-y-3">
            {security?.trustedDevices?.length ? security.trustedDevices.map((device) => {
              const isTrusted = !device.revokedAt && new Date(device.trustUntil) > new Date();
              return (
                <div key={device._id} className="flex flex-col gap-3 border-t border-slate-100 pt-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{getDeviceName(device.metadata)}</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {getPlace(device.metadata)} · Last used {formatDate(device.lastUsedAt)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {isTrusted ? `Trusted until ${formatDate(device.trustUntil)}` : device.revokedAt ? `Removed ${formatDate(device.revokedAt)}` : "Trust period ended"}
                    </p>
                  </div>
                  {isTrusted && (
                    <Button variant="outline" disabled={workingItem === device._id} onClick={() => revokeItem("device", device)}>
                      {workingItem === device._id ? "Removing..." : "Remove device"}
                    </Button>
                  )}
                </div>
              );
            }) : <p className="text-sm text-slate-500 dark:text-slate-400">No trusted devices yet.</p>}
          </div>
        </section>

        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-semibold text-slate-900 dark:text-white">Login history</h2>
          <div className="mt-4 space-y-3">
            {security?.events?.length ? security.events.map((event) => (
              <div key={event._id} className="border-t border-slate-100 pt-3 dark:border-slate-800">
                <p className="text-sm font-medium capitalize text-slate-900 dark:text-slate-100">{event.eventType.replaceAll("_", " ")}</p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{event.message} · {formatDate(event.createdAt)}</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {getDeviceName(event.metadata || {})} · {getPlace(event.metadata || {})} · IP {(event.metadata || {}).ip || "Unknown"}
                </p>
                {(event.metadata || {}).approximateLocation && (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Approximate coordinates: {event.metadata.approximateLocation}</p>
                )}
              </div>
            )) : <p className="text-sm text-slate-500 dark:text-slate-400">No login history yet.</p>}
          </div>
        </section>
      </div>
    </main>
  );
}
