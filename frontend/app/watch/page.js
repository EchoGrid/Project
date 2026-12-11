"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import VideoPlayer from "@/components/video-player";

export default function WatchPage() {
  const [videoUrl, setVideoUrl] = useState("");
  const [videoTitle, setVideoTitle] = useState("");
  const [captionsUrl, setCaptionsUrl] = useState("");
  const [nextVideoUrl, setNextVideoUrl] = useState("");
  const [nextVideoTitle, setNextVideoTitle] = useState("");
  const [currentVideo, setCurrentVideo] = useState(null);

  function handleSubmit(event) {
    event.preventDefault();
    setCurrentVideo({
      id: videoUrl,
      src: videoUrl,
      title: videoTitle || "Untitled video",
      captionsSrc: captionsUrl,
      nextVideo: nextVideoUrl
        ? { id: nextVideoUrl, src: nextVideoUrl, title: nextVideoTitle || "Next video" }
        : null,
    });
  }

  function playNextVideo(nextVideo) {
    setCurrentVideo({ ...nextVideo, captionsSrc: "", nextVideo: null });
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
          <ArrowLeft size={16} /> Home
        </Link>
        <h1 className="mt-5 text-2xl font-semibold text-slate-900 dark:text-white">Video player</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Play a direct MP4 or WebM video URL. YouTube watch-page links are not direct video files.
        </p>

        {!currentVideo ? (
          <form onSubmit={handleSubmit} className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="video-url">Video URL</Label>
              <Input id="video-url" type="url" placeholder="https://example.com/video.mp4" value={videoUrl} onChange={(event) => setVideoUrl(event.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="video-title">Title</Label>
              <Input id="video-title" placeholder="My video" value={videoTitle} onChange={(event) => setVideoTitle(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="captions-url">Captions file URL (optional)</Label>
              <Input id="captions-url" type="url" placeholder="https://example.com/captions.vtt" value={captionsUrl} onChange={(event) => setCaptionsUrl(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="next-video-url">Next video URL (optional)</Label>
              <Input id="next-video-url" type="url" placeholder="https://example.com/next.mp4" value={nextVideoUrl} onChange={(event) => setNextVideoUrl(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="next-video-title">Next video title (optional)</Label>
              <Input id="next-video-title" placeholder="Next video" value={nextVideoTitle} onChange={(event) => setNextVideoTitle(event.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit"><Play size={16} /> Load video</Button>
            </div>
          </form>
        ) : (
          <div className="mt-6">
            <VideoPlayer
              key={currentVideo.id}
              videoId={currentVideo.id}
              src={currentVideo.src}
              title={currentVideo.title}
              captionsSrc={currentVideo.captionsSrc}
              nextVideo={currentVideo.nextVideo}
              onNextVideo={playNextVideo}
            />
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              Shortcuts: Space play/pause · ←/→ seek 10s · Shift + ←/→ seek 30s · ↑/↓ volume · M mute · S speed · P PiP · T theater · C captions · F fullscreen · N next.
            </p>
            <Button className="mt-5" variant="outline" onClick={() => setCurrentVideo(null)}>Choose another video</Button>
          </div>
        )}
      </div>
    </main>
  );
}
