"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, LoaderCircle } from "lucide-react";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

function formatFileSize(bytes) {
  if (!bytes) return "Unknown size";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(date) {
  if (!date) return "Not finished";
  return new Date(date).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function statusLabel(status) {
  if (status === "started") return "Started in browser";
  if (status === "authorized") return "Starting";
  if (status === "interrupted") return "Interrupted";
  return "Failed";
}

export default function DownloadsPage() {
  const [records, setRecords] = useState([]);
  const [quota, setQuota] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadDownloads() {
      const token = localStorage.getItem("token");
      if (!token) {
        setError("Sign in to view your downloads.");
        setIsLoading(false);
        return;
      }

      try {
        const response = await fetch(`${apiUrl}/downloads`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load downloads.");
        setRecords(data.records || []);
        setQuota(data.quota || null);
      } catch (loadError) {
        setError(loadError.message || "Could not load downloads.");
      } finally {
        setIsLoading(false);
      }
    }

    queueMicrotask(loadDownloads);
  }, []);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-white sm:px-8">
      <div className="mx-auto max-w-5xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
          <ArrowLeft size={16} /> Home
        </Link>
        <div className="mt-5 flex items-center gap-3">
          <Download size={23} />
          <h1 className="text-2xl font-semibold">Downloads</h1>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Your daily limit resets at midnight India time. Download status records when the browser starts saving; browsers do not report when the file is fully saved.</p>

        {quota && (
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900" aria-label="Download quota">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm text-slate-500 dark:text-slate-400">Current plan</p>
                <p className="mt-1 text-lg font-semibold capitalize">{quota.plan}</p>
                {quota.subscriptionExpiresAt && <p className="mt-1 text-xs text-slate-500">Expires {formatDate(quota.subscriptionExpiresAt)}</p>}
              </div>
              <div className="text-right">
                <p className="text-sm text-slate-500 dark:text-slate-400">Downloads remaining today</p>
                <p className="mt-1 text-2xl font-semibold">{quota.remaining} <span className="text-base font-normal text-slate-500">/ {quota.limit}</span></p>
                <p className="mt-1 text-xs text-slate-500">{quota.used} used</p>
              </div>
            </div>
          </section>
        )}

        {error && (
          <div role="alert" className="mt-6 rounded-lg bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
            <p>{error}</p>
            {error.includes("Sign in") && <Link href="/login" className="mt-2 inline-block font-medium underline">Go to sign in</Link>}
          </div>
        )}

        <section className="mt-8" aria-label="Download history">
          <h2 className="text-lg font-semibold">Download history</h2>
          {isLoading ? (
            <div className="flex justify-center py-12"><LoaderCircle className="h-6 w-6 animate-spin text-slate-500" aria-label="Loading downloads" /></div>
          ) : records.length ? (
            <div className="mt-4 space-y-3">
              {records.map((record) => (
                <article key={record._id} className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center">
                  <div
                    role={record.thumbnail ? "img" : undefined}
                    aria-label={record.thumbnail ? `${record.title} thumbnail` : undefined}
                    className="flex aspect-video w-full shrink-0 items-center justify-center rounded-lg bg-slate-100 bg-cover bg-center text-slate-400 dark:bg-slate-800 sm:w-44"
                    style={record.thumbnail ? { backgroundImage: `url("${record.thumbnail}")` } : undefined}
                  >
                    {!record.thumbnail && <Download size={22} aria-hidden="true" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-medium">{record.title}</h3>
                    <p className="mt-1 truncate text-sm text-slate-500 dark:text-slate-400">{record.fileName}</p>
                    <div className="mt-3 grid gap-x-5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 sm:grid-cols-2">
                      <p>Downloaded: {formatDate(record.downloadedAt || record.createdAt)}</p>
                      <p>File size: {formatFileSize(record.fileSize)}</p>
                      <p>Plan used: <span className="capitalize">{record.subscriptionPlan}</span></p>
                      <p>Status: {statusLabel(record.status)}</p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
              <p className="text-sm text-slate-600 dark:text-slate-300">You haven’t downloaded any videos yet.</p>
              <Link href="/" className="mt-4 inline-flex rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white">Browse your local videos</Link>
            </div>
          )}
        </section>
        <p className="mt-8 text-xs text-slate-500 dark:text-slate-400">Video files remain in this browser’s local library. Download saves a copy to your device and does not upload the video to the server.</p>
      </div>
    </main>
  );
}
