"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LoaderCircle, Play, Trash2, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createVideoThumbnail, deleteLocalVideo, getLocalVideos, saveLocalVideo } from "@/lib/video-store";
import VideoDownloadButton from "@/components/video-download-button";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Home() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [isCheckingUser, setIsCheckingUser] = useState(true);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [videos, setVideos] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [videoStoreError, setVideoStoreError] = useState("");
  const fileInputRef = useRef(null);

  useEffect(() => {
    getLocalVideos()
      .then(setVideos)
      .catch(() => setVideoStoreError("Could not read videos from this browser's local storage."));
  }, []);

  useEffect(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) {
      document.documentElement.classList.toggle("dark", savedTheme === "dark");
    }

    async function loadUser() {
      const token = localStorage.getItem("token");

      if (!token) {
        setIsCheckingUser(false);
        return;
      }

      try {
        const response = await fetch(`${apiUrl}/auth/me`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          if (response.status === 401 || response.status === 404) {
            localStorage.removeItem("token");
          }
          return;
        }

        const user = await response.json();
        setUsername(user.username || "");
        if (user.theme) localStorage.setItem("theme", user.theme);
        document.documentElement.classList.toggle("dark", user.theme === "dark");
      } catch {
        setUsername("");
      } finally {
        setIsCheckingUser(false);
      }
    }

    loadUser();
  }, []);

  const avatarLetter = username.trim().charAt(0).toUpperCase();

  async function handleVideoSelected(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("video/") && !/\.(mp4|webm|ogg|mov|m4v)$/i.test(file.name)) {
      setVideoStoreError("Choose a video file such as MP4 or WebM.");
      input.value = "";
      return;
    }

    setIsUploading(true);
    setVideoStoreError("");

    try {
      const title = file.name.replace(/\.[^.]+$/, "");
      const newVideo = {
        id: window.crypto.randomUUID(),
        title,
        fileName: file.name,
        fileType: file.type || "video/mp4",
        fileSize: file.size,
        addedAt: new Date().toISOString(),
        thumbnail: await createVideoThumbnail(file),
        file,
      };

      await saveLocalVideo(newVideo);
      setVideos((currentVideos) => [newVideo, ...currentVideos]);
    } catch {
      setVideoStoreError("Could not save this video. The browser may be out of storage space.");
    } finally {
      setIsUploading(false);
      input.value = "";
    }
  }

  async function handleDeleteVideo(videoId) {
    setVideoStoreError("");
    try {
      await deleteLocalVideo(videoId);
      localStorage.removeItem(`watch-progress:${videoId}`);
      localStorage.removeItem(`watch-completed:${videoId}`);
      setVideos((currentVideos) => currentVideos.filter((video) => video.id !== videoId));
    } catch {
      setVideoStoreError("Could not remove that video from this browser.");
    }
  }

  async function handleLogout() {
    const token = localStorage.getItem("token");
    try {
      await fetch(`${apiUrl}/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Clear the local token even if the server cannot be reached.
    }
    localStorage.removeItem("token");
    window.location.reload();
  }

  return (
    <div className="min-h-screen bg-[#f9f9f9] dark:bg-slate-950">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 sm:px-8">
        <Link href="/" className="flex items-center gap-2" aria-label="YouTube home">
          <svg
            className="h-7 w-10"
            viewBox="0 0 40 28"
            role="img"
            aria-label="YouTube logo"
          >
            <rect x="1" y="1" width="38" height="26" rx="8" fill="#FF0033" />
            <path d="M17 8.5L27 14L17 19.5V8.5Z" fill="white" />
          </svg>
          <span className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            YouTube
          </span>
        </Link>

        <div className="flex min-w-24 justify-end">
          {isCheckingUser ? (
            <LoaderCircle className="h-5 w-5 animate-spin text-slate-500" aria-label="Checking account" />
          ) : avatarLetter ? (
            <div className="relative">
              <button
                type="button"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-sm font-semibold text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
                aria-label={`${username} account menu`}
                aria-expanded={isAccountMenuOpen}
                aria-haspopup="menu"
                title={username}
                onClick={() => setIsAccountMenuOpen(!isAccountMenuOpen)}
              >
                {avatarLetter}
              </button>
              {isAccountMenuOpen && (
                <div
                  className="absolute right-0 top-12 z-10 w-48 rounded-lg border border-slate-200 bg-white p-2 shadow-md dark:border-slate-700 dark:bg-slate-900"
                  role="menu"
                >
                  <p className="truncate px-3 py-2 text-sm text-slate-600 dark:text-slate-300">{username}</p>
                  <button
                    type="button"
                    className="w-full rounded-md px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:text-slate-100 dark:hover:bg-slate-800"
                    role="menuitem"
                    onClick={() => router.push("/call")}
                  >
                    Video calls
                  </button>
                  <button
                    type="button"
                    className="w-full rounded-md px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:text-slate-100 dark:hover:bg-slate-800"
                    role="menuitem"
                    onClick={() => router.push("/downloads")}
                  >
                    Downloads
                  </button>
                  <button
                    type="button"
                    className="w-full rounded-md px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:text-slate-100 dark:hover:bg-slate-800"
                    role="menuitem"
                    onClick={() => router.push("/subscriptions")}
                  >
                    Subscriptions
                  </button>
                  <button
                    type="button"
                    className="w-full rounded-md px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:text-slate-100 dark:hover:bg-slate-800"
                    role="menuitem"
                    onClick={() => router.push("/security")}
                  >
                    Account security
                  </button>
                  <button
                    type="button"
                    className="w-full rounded-md px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:text-slate-100 dark:hover:bg-slate-800"
                    role="menuitem"
                    onClick={handleLogout}
                  >
                    Log out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => router.push("/login")}>
                Log in
              </Button>
              <Button onClick={() => router.push("/register")}>
                Sign up
              </Button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">Home</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {username ? `Welcome, ${username}.` : "Explore videos and creators."}
        </p>
          </div>
          <input ref={fileInputRef} className="sr-only" type="file" accept="video/*" onChange={handleVideoSelected} aria-label="Choose a video to store locally" />
          <Button disabled={isUploading} onClick={() => fileInputRef.current?.click()}>
            {isUploading ? "Saving video..." : "Add a video"}
          </Button>
        </div>

        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">Videos are stored only in this browser and aren’t uploaded to a server.</p>
        {videoStoreError && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{videoStoreError}</p>}

        {videos.length ? (
          <section className="mt-8">
            <h2 className="mb-4 text-lg font-semibold text-slate-900 dark:text-white">Your videos</h2>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {videos.map((video) => (
                <article key={video.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <Link href={`/watch/${video.id}`} className="group block">
                    <div
                      className="relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-slate-900 bg-cover bg-center"
                      style={video.thumbnail ? { backgroundImage: `url("${video.thumbnail}")` } : undefined}
                    >
                      {!video.thumbnail && <Video className="h-10 w-10 text-slate-400" aria-hidden="true" />}
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/65 text-white transition group-hover:bg-red-600">
                        <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                      </span>
                    </div>
                    <h3 className="mt-3 truncate font-medium text-slate-900 group-hover:text-red-600 dark:text-white">{video.title}</h3>
                    <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">{video.fileName} · {formatFileSize(video.fileSize)}</p>
                  </Link>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Added {new Date(video.addedAt).toLocaleDateString()}</p>
                    <div className="flex items-center gap-1">
                      <VideoDownloadButton video={video} />
                      <Button size="sm" variant="ghost" aria-label={`Remove ${video.title}`} onClick={() => handleDeleteVideo(video.id)}>
                        <Trash2 size={16} /> Remove
                      </Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : (
          <div className="mt-8 rounded-xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:py-16">
            <Video className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
            <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">Your feed is empty</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600 dark:text-slate-300">Add a video file to keep it in this browser and see it in your feed.</p>
            <Button className="mt-5" disabled={isUploading} onClick={() => fileInputRef.current?.click()}>{isUploading ? "Saving video..." : "Choose a video"}</Button>
            <p className="mt-5 text-sm text-slate-500 dark:text-slate-400">Or <Link className="underline underline-offset-4 hover:text-slate-900 dark:hover:text-white" href="/watch">open a video URL</Link>.</p>
          </div>
        )}
      </main>
    </div>
  );
}
