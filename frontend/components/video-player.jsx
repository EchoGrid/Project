"use client";

import { useEffect, useRef, useState } from "react";
import {
  Captions,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Settings2,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";

const speeds = [0.5, 1, 1.25, 1.5, 2];

function formatTime(time) {
  if (!Number.isFinite(time)) return "0:00";
  const minutes = Math.floor(time / 60);
  const seconds = Math.floor(time % 60).toString().padStart(2, "0");
  const hours = Math.floor(minutes / 60);
  if (hours > 0) return `${hours}:${(minutes % 60).toString().padStart(2, "0")}:${seconds}`;
  return `${minutes}:${seconds}`;
}

export default function VideoPlayer({
  videoId,
  src,
  title,
  poster = "",
  captionsSrc = "",
  nextVideo = null,
  onNextVideo,
  completionPercent = 90,
}) {
  const containerRef = useRef(null);
  const videoRef = useRef(null);
  const previewVideoRef = useRef(null);
  const lastSavedTime = useRef(0);
  const completionWasSaved = useRef(false);
  const hideControlsTimer = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isTheaterMode, setIsTheaterMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isPlayerActive, setIsPlayerActive] = useState(false);
  const [videoQuality, setVideoQuality] = useState("");
  const [preview, setPreview] = useState(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [nextCountdown, setNextCountdown] = useState(null);
  const [message, setMessage] = useState("");

  const progressKey = `watch-progress:${videoId}`;
  const completedKey = `watch-completed:${videoId}`;

  useEffect(() => {
    if (!preview || !previewReady || !previewVideoRef.current) return;
    try {
      previewVideoRef.current.currentTime = preview.time;
    } catch {
      // The video frame may not be ready yet.
    }
  }, [preview, previewReady]);

  useEffect(() => {
    if (!src) return undefined;
    const player = videoRef.current;
    const savedTime = Number(localStorage.getItem(progressKey) || 0);
    const playbackChannel = "BroadcastChannel" in window
      ? new BroadcastChannel("video-player-playback")
      : null;
    completionWasSaved.current = localStorage.getItem(completedKey) === "true";

    function resumeVideo() {
      if (savedTime > 3 && savedTime < player.duration - 5) {
        player.currentTime = savedTime;
        setCurrentTime(savedTime);
        setMessage(`Resumed from ${formatTime(savedTime)}.`);
        window.setTimeout(() => setMessage(""), 2500);
      }
      setVideoQuality(player.videoWidth && player.videoHeight
        ? `${player.videoWidth} × ${player.videoHeight}`
        : "Auto quality");
    }

    function onPlay() {
      window.dispatchEvent(new CustomEvent("app-video-play", { detail: videoId }));
      playbackChannel?.postMessage(videoId);
      setIsPlaying(true);
      setShowControls(true);
      if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
      hideControlsTimer.current = window.setTimeout(() => setShowControls(false), 3000);
    }

    function onPause() {
      setIsPlaying(false);
      setShowControls(true);
      if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
      saveWatchPosition();
    }

    function onTimeUpdate() {
      setCurrentTime(player.currentTime);
      if (player.duration > 0 && player.currentTime - lastSavedTime.current >= 5) {
        saveWatchPosition();
        lastSavedTime.current = player.currentTime;
      }

      const watchedPercent = player.duration > 0 ? (player.currentTime / player.duration) * 100 : 0;
      if (watchedPercent >= completionPercent && !completionWasSaved.current) {
        completionWasSaved.current = true;
        localStorage.setItem(completedKey, "true");
      }
    }

    function onProgress() {
      if (!player.duration || !player.buffered.length) return;
      const lastRange = player.buffered.length - 1;
      setBufferedPercent((player.buffered.end(lastRange) / player.duration) * 100);
    }

    function onEnded() {
      setIsPlaying(false);
      setShowControls(true);
      if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
      saveWatchPosition();
      if (nextVideo && onNextVideo) setNextCountdown(10);
    }

    function onOtherVideoPlay(event) {
      if (event.detail !== videoId) player.pause();
    }

    function onOtherTabVideoPlay(event) {
      if (event.data !== videoId) player.pause();
    }

    function onFullscreenChange() {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    }

    function onLoadedMetadata() {
      setDuration(player.duration || 0);
      setVideoQuality(player.videoWidth && player.videoHeight
        ? `${player.videoWidth} × ${player.videoHeight}`
        : "Auto quality");
    }
    function onLoadedData() { setIsLoading(false); }
    function onWaiting() { setIsLoading(true); }
    function onCanPlay() { setIsLoading(false); }

    player.addEventListener("loadedmetadata", resumeVideo);
    player.addEventListener("loadedmetadata", onLoadedMetadata);
    player.addEventListener("loadeddata", onLoadedData);
    player.addEventListener("waiting", onWaiting);
    player.addEventListener("canplay", onCanPlay);
    player.addEventListener("play", onPlay);
    player.addEventListener("pause", onPause);
    player.addEventListener("timeupdate", onTimeUpdate);
    player.addEventListener("progress", onProgress);
    player.addEventListener("ended", onEnded);
    window.addEventListener("app-video-play", onOtherVideoPlay);
    playbackChannel?.addEventListener("message", onOtherTabVideoPlay);
    document.addEventListener("fullscreenchange", onFullscreenChange);

    return () => {
      saveWatchPosition();
      player.removeEventListener("loadedmetadata", resumeVideo);
      player.removeEventListener("loadedmetadata", onLoadedMetadata);
      player.removeEventListener("loadeddata", onLoadedData);
      player.removeEventListener("waiting", onWaiting);
      player.removeEventListener("canplay", onCanPlay);
      player.removeEventListener("play", onPlay);
      player.removeEventListener("pause", onPause);
      player.removeEventListener("timeupdate", onTimeUpdate);
      player.removeEventListener("progress", onProgress);
      player.removeEventListener("ended", onEnded);
      window.removeEventListener("app-video-play", onOtherVideoPlay);
      playbackChannel?.removeEventListener("message", onOtherTabVideoPlay);
      playbackChannel?.close();
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
    };
    // The source is treated as fixed for each video player instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, videoId, progressKey, completedKey, completionPercent, nextVideo, onNextVideo]);

  useEffect(() => {
    if (nextCountdown === null) return undefined;
    if (nextCountdown === 0) {
      onNextVideo?.(nextVideo);
      return undefined;
    }
    const timer = window.setTimeout(() => setNextCountdown(nextCountdown - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [nextCountdown, nextVideo, onNextVideo]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (!isPlayerActive || !videoRef.current) return;
      const targetTag = event.target?.tagName;
      if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(targetTag)) return;
      const video = videoRef.current;

      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const skip = event.shiftKey ? 30 : 10;
        video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + (event.key === "ArrowRight" ? skip : -skip)));
      } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        const nextVolume = Math.max(0, Math.min(1, video.volume + (event.key === "ArrowUp" ? 0.05 : -0.05)));
        video.volume = nextVolume;
        setVolume(nextVolume);
        setIsMuted(nextVolume === 0);
      } else if (event.key.toLowerCase() === "m") {
        toggleMute();
      } else if (event.key.toLowerCase() === "s") {
        changeSpeed();
      } else if (event.key.toLowerCase() === "p") {
        togglePictureInPicture();
      } else if (event.key.toLowerCase() === "t") {
        setIsTheaterMode((current) => !current);
      } else if (event.key.toLowerCase() === "c") {
        toggleCaptions();
      } else if (event.key.toLowerCase() === "f") {
        toggleFullscreen();
      } else if (event.key.toLowerCase() === "n" && nextVideo && onNextVideo) {
        onNextVideo(nextVideo);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // Player actions are stable for this mounted video.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlayerActive, nextVideo, onNextVideo]);

  function saveWatchPosition() {
    const player = videoRef.current;
    if (!player || !Number.isFinite(player.currentTime)) return;
    localStorage.setItem(progressKey, String(player.currentTime));
  }

  async function togglePlay() {
    const player = videoRef.current;
    if (!player) return;
    if (player.paused) {
      try {
        await player.play();
        setNextCountdown(null);
      } catch {
        setMessage("The video could not start. Check the video URL and try again.");
      }
    } else {
      player.pause();
    }
  }

  function seekBy(seconds) {
    const player = videoRef.current;
    if (!player) return;
    player.currentTime = Math.max(0, Math.min(player.duration || 0, player.currentTime + seconds));
  }

  function toggleMute() {
    const player = videoRef.current;
    if (!player) return;
    player.muted = !player.muted;
    setIsMuted(player.muted);
  }

  function setPlayerVolume(nextVolume) {
    const player = videoRef.current;
    if (!player) return;
    player.volume = nextVolume;
    player.muted = nextVolume === 0;
    setVolume(nextVolume);
    setIsMuted(player.muted);
  }

  function changeSpeed() {
    const currentIndex = speeds.indexOf(playbackRate);
    const nextRate = speeds[(currentIndex + 1) % speeds.length];
    if (videoRef.current) videoRef.current.playbackRate = nextRate;
    setPlaybackRate(nextRate);
  }

  async function toggleFullscreen() {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await containerRef.current.requestFullscreen();
    }
  }

  async function togglePictureInPicture() {
    const player = videoRef.current;
    if (!player || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await player.requestPictureInPicture();
    } catch {
      setMessage("Picture-in-Picture is not available for this video.");
    }
  }

  function toggleCaptions() {
    const player = videoRef.current;
    if (!player?.textTracks?.length) return;
    const nextEnabled = !captionsEnabled;
    player.textTracks[0].mode = nextEnabled ? "showing" : "hidden";
    setCaptionsEnabled(nextEnabled);
  }

  function handleTimelineHover(event) {
    if (!duration) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const percent = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    const seconds = percent * duration;
    setPreview({ percent: percent * 100, time: seconds });
    if (previewReady && previewVideoRef.current) {
      try {
        previewVideoRef.current.currentTime = seconds;
      } catch {
        // The preview video may still be loading metadata.
      }
    }
  }

  function showPlayerControls() {
    setShowControls(true);
    if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
    if (videoRef.current && !videoRef.current.paused) {
      hideControlsTimer.current = window.setTimeout(() => setShowControls(false), 3000);
    }
  }

  const progressPercent = duration ? (currentTime / duration) * 100 : 0;

  return (
    <div
      ref={containerRef}
      className={`relative mx-auto w-full overflow-hidden bg-black text-white ${isTheaterMode ? "max-w-none" : "max-w-5xl"}`}
      onMouseEnter={() => { setIsPlayerActive(true); showPlayerControls(); }}
      onMouseLeave={() => { setIsPlayerActive(false); setPreview(null); setPreviewReady(false); }}
      onMouseMove={showPlayerControls}
      onFocusCapture={() => setIsPlayerActive(true)}
      onBlurCapture={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget)) setIsPlayerActive(false);
      }}
      onDoubleClick={toggleFullscreen}
    >
      {src ? (
        <video
          ref={videoRef}
          className={`block aspect-video w-full bg-black object-contain ${isTheaterMode ? "max-h-[82vh]" : ""}`}
          src={src}
          poster={poster}
          preload="metadata"
          playsInline
          onClick={togglePlay}
          onWaiting={() => setIsLoading(true)}
          onCanPlay={() => setIsLoading(false)}
          onLoadedData={() => setIsLoading(false)}
          onError={() => { setIsLoading(false); setHasError(true); }}
        >
          {captionsSrc && <track kind="captions" src={captionsSrc} srcLang="en" label="English" />}
        </video>
      ) : (
        <div className="flex aspect-video items-center justify-center px-6 text-center text-sm text-slate-300">
          Add a direct video URL to start playback.
        </div>
      )}

      {isLoading && src && !hasError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20" aria-label="Video loading">
          <span className="h-10 w-10 animate-spin rounded-full border-4 border-white/30 border-t-white" />
        </div>
      )}

      {hasError && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 px-6 text-center text-sm">
          This video could not be loaded. Check that the URL points directly to a playable video file.
        </div>
      )}

      {message && <div className="absolute left-1/2 top-4 -translate-x-1/2 rounded-md bg-black/75 px-3 py-2 text-sm">{message}</div>}

      {nextCountdown !== null && nextVideo && (
        <div className="absolute right-4 top-4 z-10 max-w-xs rounded-lg bg-black/85 p-4 shadow-lg">
          <p className="text-sm font-medium">Next video in {nextCountdown} seconds</p>
          <p className="mt-1 truncate text-xs text-slate-300">{nextVideo.title}</p>
          <div className="mt-3 flex gap-2">
            <button className="rounded bg-red-600 px-3 py-1.5 text-xs font-medium hover:bg-red-700" onClick={() => onNextVideo?.(nextVideo)}>Play now</button>
            <button className="rounded border border-white/30 px-3 py-1.5 text-xs hover:bg-white/10" onClick={() => setNextCountdown(null)}>Cancel</button>
          </div>
        </div>
      )}

      {showControls && src && (
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/65 to-transparent px-3 pb-3 pt-10 sm:px-5 sm:pb-4">
          <div className="mb-2 flex items-center justify-between text-xs text-white/80">
            <span>{videoQuality || "Loading quality…"}</span>
            <span>{title}</span>
          </div>

          <div
            className="group/timeline relative mb-2 h-5 cursor-pointer touch-none"
            onMouseMove={handleTimelineHover}
            onMouseLeave={() => { setPreview(null); setPreviewReady(false); }}
          >
            {preview && (
              <div className="pointer-events-none absolute bottom-6 z-10 w-36 -translate-x-1/2 overflow-hidden rounded border border-white/40 bg-black shadow-lg" style={{ left: `${preview.percent}%` }}>
                <video
                  ref={previewVideoRef}
                  className="aspect-video w-full bg-black object-cover"
                  key={src}
                  src={src}
                  muted
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={(event) => {
                    setPreviewReady(true);
                    if (preview) event.currentTarget.currentTime = preview.time;
                  }}
                />
                <div className="px-2 py-1 text-center text-xs">{formatTime(preview.time)}</div>
              </div>
            )}
            <div className="absolute left-0 right-0 top-2 h-1 rounded bg-white/30">
              <div className="absolute left-0 top-0 h-full rounded bg-white/40" style={{ width: `${bufferedPercent}%` }} />
              <div className="absolute left-0 top-0 h-full rounded bg-red-600" style={{ width: `${progressPercent}%` }} />
            </div>
            <input
              aria-label="Seek video"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              type="range"
              min="0"
              max={duration || 0}
              step="0.1"
              value={currentTime}
              onChange={(event) => {
                if (videoRef.current) videoRef.current.currentTime = Number(event.target.value);
              }}
            />
            <span className="absolute left-0 top-0 h-5 w-5 -translate-x-1/2 rounded-full bg-red-600 opacity-0 transition-opacity group-hover/timeline:opacity-100" style={{ left: `${progressPercent}%` }} />
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <button aria-label={isPlaying ? "Pause" : "Play"} title="Play or pause (Space)" onClick={togglePlay} className="rounded p-1 hover:bg-white/15">
              {isPlaying ? <Pause size={20} /> : <Play size={20} />}
            </button>
            <button aria-label="Back 10 seconds" title="Back 10 seconds (←)" onClick={() => seekBy(-10)} className="rounded p-1 hover:bg-white/15"><SkipBack size={18} /></button>
            <button aria-label="Forward 10 seconds" title="Forward 10 seconds (→)" onClick={() => seekBy(10)} className="rounded p-1 hover:bg-white/15"><SkipForward size={18} /></button>
            <button aria-label={isMuted ? "Unmute" : "Mute"} title="Mute or unmute (M)" onClick={toggleMute} className="rounded p-1 hover:bg-white/15">
              {isMuted ? <VolumeX size={19} /> : <Volume2 size={19} />}
            </button>
            <input aria-label="Volume" title="Volume (↑/↓)" className="w-20 accent-red-600" type="range" min="0" max="1" step="0.01" value={isMuted ? 0 : volume} onChange={(event) => setPlayerVolume(Number(event.target.value))} />
            <span className="whitespace-nowrap text-xs tabular-nums text-white/90">
              {formatTime(currentTime)} / {formatTime(duration)} <span className="text-white/60">(-{formatTime(Math.max(0, duration - currentTime))})</span>
            </span>

            <div className="ml-auto flex items-center gap-2">
              <button title={`Playback speed ${playbackRate}× (S)`} aria-label={`Playback speed ${playbackRate} times`} onClick={changeSpeed} className="flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-white/15">
                <Settings2 size={16} /> {playbackRate}×
              </button>
              <button title="Toggle captions (C)" aria-label={captionsEnabled ? "Disable captions" : "Enable captions"} disabled={!captionsSrc} onClick={toggleCaptions} className={`rounded p-1 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40 ${captionsEnabled ? "text-red-400" : ""}`}>
                <Captions size={19} />
              </button>
              {nextVideo && <button title="Play next (N)" onClick={() => onNextVideo?.(nextVideo)} className="rounded px-2 py-1 text-xs hover:bg-white/15">Next</button>}
              <button title="Toggle theater mode (T)" aria-label="Toggle theater mode" onClick={() => setIsTheaterMode(!isTheaterMode)} className={`rounded p-1 hover:bg-white/15 ${isTheaterMode ? "text-red-400" : ""}`}><span className="text-xs font-medium">Theater</span></button>
              <button title="Picture-in-Picture (P)" aria-label="Picture-in-Picture" onClick={togglePictureInPicture} className="rounded p-1 hover:bg-white/15"><PictureInPicture2 size={19} /></button>
              <button title="Fullscreen (F)" aria-label={isFullscreen ? "Exit full screen" : "Full screen"} onClick={toggleFullscreen} className="rounded p-1 hover:bg-white/15">
                {isFullscreen ? <Minimize size={19} /> : <Maximize size={19} />}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
