const databaseName = "video-platform-library";
const storeName = "videos";

function openVideoDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(storeName)) {
        database.createObjectStore(storeName, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open the local video library."));
  });
}

export async function saveLocalVideo(video) {
  const database = await openVideoDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(video);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error("Could not save this video."));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error("Saving this video was canceled."));
    };
  });
}

export async function getLocalVideos() {
  const database = await openVideoDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).getAll();
    let videos = [];

    request.onsuccess = () => { videos = request.result || []; };
    transaction.oncomplete = () => {
      database.close();
      videos.sort((first, second) => new Date(second.addedAt) - new Date(first.addedAt));
      resolve(videos);
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error("Could not read the local video library."));
    };
  });
}

export async function getLocalVideo(videoId) {
  const database = await openVideoDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).get(videoId);

    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Could not open this video."));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error("Could not open this video."));
    };
  });
}

export async function deleteLocalVideo(videoId) {
  const database = await openVideoDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).delete(videoId);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error("Could not delete this video."));
    };
  });
}

export function createVideoThumbnail(file) {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const fileUrl = URL.createObjectURL(file);
    let finished = false;
    const thumbnailTimeout = window.setTimeout(() => finish(), 8000);

    function finish(thumbnail = "") {
      if (finished) return;
      finished = true;
      window.clearTimeout(thumbnailTimeout);
      URL.revokeObjectURL(fileUrl);
      resolve(thumbnail);
    }

    function captureFrame() {
      try {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 320 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const context = canvas.getContext("2d");
        if (!context || !canvas.width || !canvas.height) {
          finish();
          return;
        }
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL("image/jpeg", 0.65));
      } catch {
        finish();
      }
    }

    video.muted = true;
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const time = Number.isFinite(video.duration) ? Math.min(1, video.duration / 2) : 0;
      if (time === 0) {
        video.onloadeddata = captureFrame;
      } else {
        video.currentTime = time;
        video.onseeked = captureFrame;
      }
    };
    video.onerror = () => finish();
    video.src = fileUrl;
    video.load();
  });
}
