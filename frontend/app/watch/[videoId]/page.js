"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle } from "lucide-react";
import VideoPlayer from "@/components/video-player";
import CommentSection from "@/components/comment-section";
import VideoDownloadButton from "@/components/video-download-button";
import { getLocalVideo } from "@/lib/video-store";

function StoredVideoContent() {
  const params = useParams();
  const videoId = String(params.videoId || "");
  const [video, setVideo] = useState(null);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    let videoUrl = "";

    async function loadVideo() {
      try {
        const savedVideo = await getLocalVideo(videoId);
        if (!savedVideo) {
          if (isMounted) setError("This video is not stored in this browser.");
          return;
        }

        videoUrl = URL.createObjectURL(savedVideo.file);
        if (isMounted) setVideo({ ...savedVideo, src: videoUrl });
      } catch {
        if (isMounted) setError("Could not open this video from the local library.");
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    loadVideo();

    return () => {
      isMounted = false;
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoId]);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
          <ArrowLeft size={16} /> Your video feed
        </Link>
        {isLoading ? (
          <div className="flex min-h-[50vh] items-center justify-center">
            <LoaderCircle className="h-6 w-6 animate-spin text-slate-500" aria-label="Loading video" />
          </div>
        ) : error ? (
          <p role="alert" className="mt-8 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>
        ) : video ? (
          <div className="mt-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-xl font-semibold text-slate-900 dark:text-white">{video.title}</h1>
              <VideoDownloadButton video={video} />
            </div>
            <VideoPlayer videoId={video.id} src={video.src} title={video.title} />
            <CommentSection videoId={video.id} />
          </div>
        ) : null}
      </div>
    </main>
  );
}

export default function StoredVideoPage() {
  return (
    <Suspense fallback={(
      <main className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <LoaderCircle className="h-6 w-6 animate-spin text-slate-500" aria-label="Loading video" />
      </main>
    )}>
      <StoredVideoContent />
    </Suspense>
  );
}
