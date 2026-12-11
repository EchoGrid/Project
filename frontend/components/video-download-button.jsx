"use client";

import { useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

export default function VideoDownloadButton({ video }) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function handleDownload() {
    const token = localStorage.getItem("token");
    if (!token) {
      setError("Sign in to download videos.");
      setMessage("");
      return;
    }
    if (!(video?.file instanceof Blob)) {
      setError("This video is not available in this browser's local library.");
      setMessage("");
      return;
    }

    setIsDownloading(true);
    setError("");
    setMessage("");
    let downloadId = "";
    let downloadStarted = false;

    try {
      const authorizeResponse = await fetch(`${apiUrl}/downloads/authorize`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          videoId: video.id,
          title: video.title,
          fileName: video.fileName,
          contentType: video.fileType || video.file.type || "video/mp4",
          fileSize: video.file.size,
          thumbnail: video.thumbnail && video.thumbnail.length <= 60000 ? video.thumbnail : "",
        }),
      });
      const authorization = await authorizeResponse.json();
      if (!authorizeResponse.ok) throw new Error(authorization.message || "Download was not authorized.");
      downloadId = authorization.record?._id;
      if (!downloadId) throw new Error("The server did not return a download authorization.");

      const fileUrl = URL.createObjectURL(video.file);
      const link = document.createElement("a");
      link.href = fileUrl;
      link.download = video.fileName || `${video.title || "video"}.mp4`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 60000);
      downloadStarted = true;

      try {
        const completeResponse = await fetch(`${apiUrl}/downloads/${downloadId}/complete`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!completeResponse.ok) throw new Error("Could not update download history.");
        const quota = authorization.quota;
        setMessage(authorization.alreadyDownloaded
          ? "Saved again. This video was already counted in today's quota."
          : `Download started. ${quota?.remaining ?? ""} downloads left today.`);
      } catch {
        setMessage("Download started. If history does not sync, reload Downloads later to reconcile its status.");
      }
    } catch (downloadError) {
      if (downloadId && !downloadStarted) {
        fetch(`${apiUrl}/downloads/${downloadId}/fail`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
      }
      setError(downloadError.message || "Could not start the download.");
    } finally {
      setIsDownloading(false);
    }
  }

  return (
    <div className="min-w-0">
      <Button type="button" size="sm" variant="outline" disabled={isDownloading} onClick={handleDownload}>
        {isDownloading ? <LoaderCircle size={15} className="animate-spin" /> : <Download size={15} />}
        {isDownloading ? "Preparing..." : "Download"}
      </Button>
      {error && <p role="alert" className="mt-1 max-w-64 text-xs text-red-600 dark:text-red-400">{error}</p>}
      {message && <p role="status" className="mt-1 max-w-64 text-xs text-green-700 dark:text-green-400">{message}</p>}
    </div>
  );
}
