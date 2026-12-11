"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, Camera, CameraOff, Copy, FileUp, Hand, LoaderCircle,
  Lock, MessageCircle, Mic, MicOff, MonitorUp, PhoneOff, Send,
  ShieldCheck, Users, Video, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
const maxSharedFileSize = 2 * 1024 * 1024;

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remainingSeconds = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainingSeconds}`;
}

function addChatMessage(setChatMessages, event) {
  setChatMessages((current) => current.some((message) => message._id === event._id)
    ? current
    : [...current, event]);
}

function VideoTile({ participant, stream, isLocal, quality }) {
  const videoRef = useRef(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    if (!videoRef.current) return undefined;
    videoRef.current.srcObject = stream || null;
    if (!stream?.getAudioTracks().length) return undefined;

    let audioContext;
    let animationFrame;
    let analyser;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return undefined;
      audioContext = new AudioContextClass();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      const silentGain = audioContext.createGain();
      silentGain.gain.value = 0;
      audioContext.createMediaStreamSource(stream).connect(analyser);
      analyser.connect(silentGain);
      silentGain.connect(audioContext.destination);
      const levels = new Uint8Array(analyser.frequencyBinCount);
      function checkVoice() {
        analyser.getByteFrequencyData(levels);
        const average = levels.reduce((sum, level) => sum + level, 0) / levels.length;
        setIsSpeaking(average > 16);
        animationFrame = window.requestAnimationFrame(checkVoice);
      }
      checkVoice();
    } catch {
      // Some browsers do not allow audio level checks for a stream.
    }

    return () => {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      if (audioContext) audioContext.close().catch(() => {});
    };
  }, [stream]);

  const cameraIsOn = isLocal ? stream?.getVideoTracks().some((track) => track.enabled) : participant.isCameraOn;
  const nameInitial = (participant.username || "U").trim().charAt(0).toUpperCase();

  return (
    <article className={`relative overflow-hidden rounded-xl bg-slate-900 ${isSpeaking ? "ring-2 ring-green-400" : "ring-1 ring-slate-700"}`}>
      {stream && cameraIsOn ? (
        <video ref={videoRef} autoPlay playsInline muted={isLocal} className="aspect-video w-full object-cover" />
      ) : (
        <div className="flex aspect-video w-full items-center justify-center bg-slate-800 text-4xl font-semibold text-white">{nameInitial}</div>
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-3 pb-3 pt-8 text-sm text-white">
        <span className="flex items-center gap-2 truncate">
          {participant.username}{isLocal ? " (you)" : ""}{participant.role === "host" ? " · Host" : participant.role === "cohost" ? " · Co-host" : ""}
        </span>
        <span className="flex shrink-0 items-center gap-2" aria-label={`${participant.isMicOn ? "Microphone on" : "Microphone off"}`}>
          {participant.isMicOn ? <Mic size={15} /> : <MicOff size={15} />}
          {!isLocal && quality && <span className="text-xs">{quality}</span>}
        </span>
      </div>
      {participant.isSharingScreen && <span className="absolute left-2 top-2 rounded bg-black/60 px-2 py-1 text-xs text-white">Sharing screen</span>}
    </article>
  );
}

export default function CallRoom({ roomId }) {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [peerId, setPeerId] = useState("");
  const [localStream, setLocalStream] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [currentParticipant, setCurrentParticipant] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [connectionQuality, setConnectionQuality] = useState({});
  const [cameraDevices, setCameraDevices] = useState([]);
  const [microphoneDevices, setMicrophoneDevices] = useState([]);
  const [cameraId, setCameraId] = useState("");
  const [microphoneId, setMicrophoneId] = useState("");
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [roomLocked, setRoomLocked] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatText, setChatText] = useState("");
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSendingFile, setIsSendingFile] = useState(false);

  const tokenRef = useRef("");
  const peerIdRef = useRef("");
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const peerConnectionsRef = useRef(new Map());
  const dataChannelsRef = useRef(new Map());
  const remoteStreamsRef = useRef({});
  const participantsRef = useRef([]);
  const pendingCandidatesRef = useRef(new Map());
  const incomingFilesRef = useRef(new Map());
  const objectUrlsRef = useRef([]);
  const cursorRef = useRef("");
  const pollRunningRef = useRef(false);
  const activeRef = useRef(false);
  const startTimeRef = useRef(Date.now());
  const hostMutedRef = useRef(false);
  const iceServersRef = useRef([{ urls: "stun:stun.l.google.com:19302" }]);
  const micOnRef = useRef(true);
  const cameraOnRef = useRef(true);
  const sharingScreenRef = useRef(false);
  const handRaisedRef = useRef(false);
  const [maxParticipants, setMaxParticipants] = useState(4);
  const [facingMode, setFacingMode] = useState("user");

  const updateParticipants = useCallback((nextParticipants) => {
    participantsRef.current = nextParticipants;
    setParticipants(nextParticipants);
  }, []);

  const sendSignal = useCallback((toPeerId, type, payload) => {
    return fetch(`${apiUrl}/calls/${encodeURIComponent(roomId)}/signals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenRef.current}` },
      body: JSON.stringify({ peerId: peerIdRef.current, toPeerId, type, payload }),
    });
  }, [roomId]);

  const addRemoteFileMessage = useCallback((remotePeerId, fileName, fileType, fileData, transferId) => {
    const url = URL.createObjectURL(new Blob([fileData], { type: fileType || "application/octet-stream" }));
    objectUrlsRef.current.push(url);
    const remote = participantsRef.current.find((item) => item.peerId === remotePeerId);
    addChatMessage(setChatMessages, {
      _id: transferId,
      senderName: remote?.username || "Participant",
      senderPeerId: remotePeerId,
      type: "file",
      payload: { fileName, url },
      createdAt: new Date().toISOString(),
    });
  }, []);

  const setupDataChannel = useCallback((remotePeerId, channel) => {
    dataChannelsRef.current.set(remotePeerId, channel);
    channel.onclose = () => dataChannelsRef.current.delete(remotePeerId);
    channel.onerror = () => dataChannelsRef.current.delete(remotePeerId);
    channel.onmessage = (messageEvent) => {
      try {
        const message = JSON.parse(messageEvent.data);
        if (message.type === "file-start") {
          const remote = participantsRef.current.find((item) => item.peerId === remotePeerId);
          const maxChunks = Math.ceil(maxSharedFileSize / 12000);
          if (!remote?.canChat || !Number.isInteger(message.totalChunks) || message.totalChunks < 1
            || message.totalChunks > maxChunks || typeof message.fileName !== "string" || message.fileName.length > 255) return;
          incomingFilesRef.current.set(message.transferId, {
            fileName: message.fileName,
            fileType: message.fileType,
            totalChunks: message.totalChunks,
            chunks: new Array(message.totalChunks),
            received: 0,
          });
        } else if (message.type === "file-chunk") {
          const transfer = incomingFilesRef.current.get(message.transferId);
          if (transfer && Number.isInteger(message.index) && message.index >= 0 && message.index < transfer.totalChunks
            && typeof message.data === "string" && message.data.length <= 17000 && !transfer.chunks[message.index]) {
            const binary = atob(message.data);
            const bytes = new Uint8Array(binary.length);
            for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
            transfer.chunks[message.index] = bytes;
            transfer.received += 1;
          }
        } else if (message.type === "file-end") {
          const transfer = incomingFilesRef.current.get(message.transferId);
          if (transfer && transfer.received === transfer.totalChunks) {
            addRemoteFileMessage(remotePeerId, transfer.fileName, transfer.fileType, transfer.chunks, message.transferId);
            incomingFilesRef.current.delete(message.transferId);
          }
        }
      } catch {
        setError("A shared file could not be read.");
      }
    };
  }, [addRemoteFileMessage]);

  const createPeerConnection = useCallback(async (remotePeerId, makeOffer = false) => {
    const existing = peerConnectionsRef.current.get(remotePeerId);
    if (existing && !["closed", "failed", "disconnected"].includes(existing.connectionState)) return existing;
    if (existing) existing.close();

    const connection = new RTCPeerConnection({ iceServers: iceServersRef.current });
    peerConnectionsRef.current.set(remotePeerId, connection);
    localStreamRef.current?.getTracks().forEach((track) => connection.addTrack(track, localStreamRef.current));
    connection.onicecandidate = (event) => {
      if (event.candidate && activeRef.current) sendSignal(remotePeerId, "candidate", event.candidate.toJSON()).catch(() => {});
    };
    connection.ontrack = (event) => {
      const stream = event.streams[0] || new MediaStream([event.track]);
      remoteStreamsRef.current = { ...remoteStreamsRef.current, [remotePeerId]: stream };
      setRemoteStreams(remoteStreamsRef.current);
    };
    connection.ondatachannel = (event) => setupDataChannel(remotePeerId, event.channel);
    connection.onconnectionstatechange = () => {
      const state = connection.connectionState;
      setConnectionQuality((current) => ({ ...current, [remotePeerId]: state === "connected" ? "Connected" : state === "failed" || state === "disconnected" ? "Reconnecting" : "Connecting" }));
      if (state === "failed" && peerIdRef.current.localeCompare(remotePeerId) < 0) {
        connection.restartIce();
        connection.createOffer({ iceRestart: true }).then((offer) => connection.setLocalDescription(offer)).then(() => sendSignal(remotePeerId, "offer", connection.localDescription.toJSON())).catch(() => {});
      }
    };
    if (makeOffer) {
      setupDataChannel(remotePeerId, connection.createDataChannel("call-files"));
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      await sendSignal(remotePeerId, "offer", connection.localDescription.toJSON());
    }
    return connection;
  }, [sendSignal, setupDataChannel]);

  const handleSignal = useCallback(async (event) => {
    if (event.senderPeerId === peerIdRef.current) return;
    const connection = await createPeerConnection(event.senderPeerId, false);
    if (event.type === "offer") {
      await connection.setRemoteDescription(new RTCSessionDescription(event.payload));
      const queued = pendingCandidatesRef.current.get(event.senderPeerId) || [];
      for (const candidate of queued) await connection.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      pendingCandidatesRef.current.delete(event.senderPeerId);
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      await sendSignal(event.senderPeerId, "answer", connection.localDescription.toJSON());
    } else if (event.type === "answer") {
      if (connection.signalingState === "have-local-offer") {
        await connection.setRemoteDescription(new RTCSessionDescription(event.payload));
        const queued = pendingCandidatesRef.current.get(event.senderPeerId) || [];
        for (const candidate of queued) await connection.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        pendingCandidatesRef.current.delete(event.senderPeerId);
      }
    } else if (event.type === "candidate") {
      if (connection.remoteDescription) {
        await connection.addIceCandidate(new RTCIceCandidate(event.payload)).catch(() => {});
      } else {
        const queued = pendingCandidatesRef.current.get(event.senderPeerId) || [];
        queued.push(event.payload);
        pendingCandidatesRef.current.set(event.senderPeerId, queued);
      }
    }
  }, [createPeerConnection, sendSignal]);

  const applyCallControl = useCallback(async (event) => {
    const { action, value } = event.payload || {};
    if (action === "mute") {
      hostMutedRef.current = Boolean(value);
      localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !value; });
      micOnRef.current = !value;
      setIsMuted(Boolean(value));
      setNotice(value ? "The host muted your microphone." : "The host allowed you to unmute.");
    } else if (action === "sharePermission" && !value && sharingScreenRef.current) {
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current = null;
      const cameraTrack = localStreamRef.current?.getVideoTracks()[0];
      for (const connection of peerConnectionsRef.current.values()) {
        const sender = connection.getSenders().find((item) => item.track?.kind === "video");
        if (sender && cameraTrack) await sender.replaceTrack(cameraTrack).catch(() => {});
      }
      sharingScreenRef.current = false;
      setIsSharingScreen(false);
      setNotice("The host disabled your screen sharing.");
    }
  }, []);

  useEffect(() => {
    let pollTimer;
    let qualityTimer;
    let isCurrent = true;
    const peerConnections = peerConnectionsRef.current;
    const dataChannels = dataChannelsRef.current;
    const objectUrls = objectUrlsRef.current;

    async function startCall() {
      const token = localStorage.getItem("token");
      if (!token) {
        setError("Sign in to join this video call.");
        setIsLoading(false);
        return;
      }
      tokenRef.current = token;
      let id = sessionStorage.getItem(`call-peer:${roomId}`);
      if (!id) {
        id = crypto.randomUUID();
        sessionStorage.setItem(`call-peer:${roomId}`, id);
      }
      peerIdRef.current = id;
      setPeerId(id);

      try {
        const userResponse = await fetch(`${apiUrl}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
        const userData = await userResponse.json();
        if (!userResponse.ok) throw new Error(userData.message || "Sign in again to join this call.");
        if (isCurrent) setUser(userData);

        const iceResponse = await fetch(`${apiUrl}/calls/ice-servers`, { headers: { Authorization: `Bearer ${token}` } });
        if (iceResponse.ok) {
          const iceData = await iceResponse.json();
          if (Array.isArray(iceData.iceServers) && iceData.iceServers.length) iceServersRef.current = iceData.iceServers;
        }

        const media = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
        });
        if (!isCurrent) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        localStreamRef.current = media;
        setLocalStream(media);
        micOnRef.current = media.getAudioTracks().some((track) => track.enabled);
        cameraOnRef.current = media.getVideoTracks().some((track) => track.enabled);
        setIsMuted(!micOnRef.current);
        setIsCameraOn(cameraOnRef.current);
        const mediaDevices = await navigator.mediaDevices.enumerateDevices();
        setCameraDevices(mediaDevices.filter((device) => device.kind === "videoinput"));
        setMicrophoneDevices(mediaDevices.filter((device) => device.kind === "audioinput"));

        const response = await fetch(`${apiUrl}/calls/${encodeURIComponent(roomId)}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ peerId: id }),
        });
        const joined = await response.json();
        if (!response.ok) throw new Error(joined.message || "Could not join the call.");
        if (!isCurrent) return;

        activeRef.current = true;
        cursorRef.current = "";
        startTimeRef.current = new Date(joined.startedAt || Date.now()).getTime();
        setCurrentParticipant(joined.participants.find((item) => item.peerId === id) || null);
        updateParticipants(joined.participants || []);
        setRoomLocked(Boolean(joined.locked));
        setMaxParticipants(joined.maxParticipants || 4);

        for (const participant of joined.participants || []) {
          if (participant.peerId === id || !participant.connected) continue;
          const makeOffer = id.localeCompare(participant.peerId) < 0;
          createPeerConnection(participant.peerId, makeOffer).catch(() => {});
        }

        pollTimer = window.setInterval(async () => {
          if (pollRunningRef.current || !activeRef.current) return;
          pollRunningRef.current = true;
          try {
            const pollResponse = await fetch(`${apiUrl}/calls/${encodeURIComponent(roomId)}/poll`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenRef.current}` },
              body: JSON.stringify({
                peerId: peerIdRef.current,
                cursor: cursorRef.current,
                isMicOn: micOnRef.current,
                isCameraOn: cameraOnRef.current,
                isSharingScreen: sharingScreenRef.current,
                isHandRaised: handRaisedRef.current,
              }),
            });
            const update = await pollResponse.json();
            if (!pollResponse.ok) {
              if (pollResponse.status === 403 || pollResponse.status === 410) {
                activeRef.current = false;
                localStreamRef.current?.getTracks().forEach((track) => track.stop());
                setLocalStream(null);
                peerConnectionsRef.current.forEach((connection) => connection.close());
                peerConnectionsRef.current.clear();
              }
              throw new Error(update.message || "Call connection lost.");
            }
            if (!isCurrent) return;
            cursorRef.current = update.cursor || cursorRef.current;
            updateParticipants(update.participants || []);
            setCurrentParticipant(update.currentParticipant || null);
            setRoomLocked(Boolean(update.room?.locked));
            if (update.room?.endedAt) {
              setError("The host ended the call.");
              activeRef.current = false;
            }
            if (update.currentParticipant?.isMutedByHost && !hostMutedRef.current) {
              hostMutedRef.current = true;
              localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = false; });
              micOnRef.current = false;
              setIsMuted(true);
            }
            for (const participant of update.participants || []) {
              if (participant.peerId === peerIdRef.current || !participant.connected) continue;
              const makeOffer = peerIdRef.current.localeCompare(participant.peerId) < 0;
              createPeerConnection(participant.peerId, makeOffer).catch(() => {});
            }
            for (const event of update.events || []) {
              if (event.type === "chat") addChatMessage(setChatMessages, event);
              else if (event.type === "control" && event.recipientPeerId === peerIdRef.current) await applyCallControl(event);
              else if (["offer", "answer", "candidate"].includes(event.type)) await handleSignal(event).catch(() => {});
            }
          } catch (pollError) {
            if (isCurrent) setError(pollError.message || "Call connection lost. You can try refreshing to reconnect.");
          } finally {
            pollRunningRef.current = false;
          }
        }, 1200);

        qualityTimer = window.setInterval(async () => {
          const nextQuality = {};
          for (const [remotePeerId, connection] of peerConnectionsRef.current.entries()) {
            let quality = connection.connectionState === "connected" ? "Good" : "Connecting";
            let maxBitrate = 900000;
            try {
              const stats = await connection.getStats();
              stats.forEach((report) => {
                if (report.type === "candidate-pair" && report.state === "succeeded" && report.currentRoundTripTime) {
                  quality = report.currentRoundTripTime < 0.2 ? "Good" : report.currentRoundTripTime < 0.5 ? "Fair" : "Weak";
                  if (report.currentRoundTripTime >= 0.5) maxBitrate = 180000;
                  else if (report.currentRoundTripTime >= 0.2) maxBitrate = 450000;
                }
              });
              for (const sender of connection.getSenders()) {
                if (sender.track?.kind === "video") {
                  const parameters = sender.getParameters();
                  if (parameters.encodings?.length) {
                    parameters.encodings[0].maxBitrate = maxBitrate;
                    await sender.setParameters(parameters).catch(() => {});
                  }
                }
              }
            } catch {
              // Keep the connection state label when detailed stats are unavailable.
            }
            nextQuality[remotePeerId] = quality;
          }
          if (isCurrent) setConnectionQuality(nextQuality);
        }, 5000);
      } catch (startError) {
        localStreamRef.current?.getTracks().forEach((track) => track.stop());
        localStreamRef.current = null;
        if (isCurrent) {
          setLocalStream(null);
          setError(startError.message || "Camera or microphone permission was denied. Check your browser permissions and retry.");
        }
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    }

    queueMicrotask(startCall);
    return () => {
      isCurrent = false;
      activeRef.current = false;
      window.clearInterval(pollTimer);
      window.clearInterval(qualityTimer);
      if (tokenRef.current && peerIdRef.current) {
        fetch(`${apiUrl}/calls/${encodeURIComponent(roomId)}/leave`, {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenRef.current}` },
          body: JSON.stringify({ peerId: peerIdRef.current }),
        }).catch(() => {});
      }
      peerConnections.forEach((connection) => connection.close());
      peerConnections.clear();
      dataChannels.clear();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [roomId, createPeerConnection, handleSignal, applyCallControl, updateParticipants]);

  useEffect(() => {
    const timer = window.setInterval(() => setDuration(Math.max(0, Math.floor((Date.now() - startTimeRef.current) / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function setMicrophoneMuted(nextMuted) {
    if (hostMutedRef.current && !nextMuted) {
      setNotice("The host needs to unmute your microphone first.");
      return;
    }
    localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !nextMuted; });
    micOnRef.current = !nextMuted;
    setIsMuted(nextMuted);
  }

  async function changeCamera(constraints) {
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
      const nextTrack = nextStream.getVideoTracks()[0];
      const oldTracks = localStreamRef.current?.getVideoTracks() || [];
      nextTrack.enabled = isCameraOn;
      for (const connection of peerConnectionsRef.current.values()) {
        const sender = connection.getSenders().find((item) => item.track?.kind === "video");
        if (sender) await sender.replaceTrack(nextTrack);
      }
      const audioTracks = localStreamRef.current?.getAudioTracks() || [];
      const merged = new MediaStream([...audioTracks, nextTrack]);
      localStreamRef.current = merged;
      cameraOnRef.current = isCameraOn;
      setLocalStream(merged);
      oldTracks.forEach((track) => track.stop());
      setCameraId(nextTrack.getSettings().deviceId || "");
      setCameraDevices((await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput"));
      setError("");
    } catch {
      setError("Could not switch camera. Check that the selected camera is available.");
    }
  }

  async function switchCameraDevice(deviceId) {
    if (!deviceId) return;
      await changeCamera({ deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } });
  }

  async function flipCamera() {
    const nextMode = facingMode === "user" ? "environment" : "user";
    setFacingMode(nextMode);
    await changeCamera({ facingMode: nextMode, width: { ideal: 1280 }, height: { ideal: 720 } });
  }

  async function switchMicrophone(deviceId) {
    if (!deviceId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      const nextTrack = stream.getAudioTracks()[0];
      nextTrack.enabled = !isMuted && !hostMutedRef.current;
      for (const connection of peerConnectionsRef.current.values()) {
        const sender = connection.getSenders().find((item) => item.track?.kind === "audio");
        if (sender) await sender.replaceTrack(nextTrack);
      }
      const oldTracks = localStreamRef.current?.getAudioTracks() || [];
      const videoTracks = localStreamRef.current?.getVideoTracks() || [];
      const merged = new MediaStream([...videoTracks, nextTrack]);
      localStreamRef.current = merged;
      micOnRef.current = !isMuted && !hostMutedRef.current;
      setLocalStream(merged);
      oldTracks.forEach((track) => track.stop());
      setMicrophoneId(nextTrack.getSettings().deviceId || deviceId);
      setMicrophoneDevices((await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audioinput"));
      setError("");
    } catch {
      setError("Could not switch microphone. Check that the selected microphone is available.");
    }
  }

  async function startScreenShare() {
    if (!currentParticipant?.canShareScreen) {
      setError("The host disabled screen sharing for you.");
      return;
    }
    try {
      const share = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = share.getVideoTracks()[0];
      screenStreamRef.current = share;
      for (const connection of peerConnectionsRef.current.values()) {
        const sender = connection.getSenders().find((item) => item.track?.kind === "video");
        if (sender) await sender.replaceTrack(track);
      }
      setIsSharingScreen(true);
      sharingScreenRef.current = true;
      track.onended = () => stopScreenShare();
      setError("");
    } catch {
      setError("Screen sharing was canceled or not allowed by your browser.");
    }
  }

  async function stopScreenShare() {
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    const cameraTrack = localStreamRef.current?.getVideoTracks()[0];
    for (const connection of peerConnectionsRef.current.values()) {
      const sender = connection.getSenders().find((item) => item.track?.kind === "video");
      if (sender && cameraTrack) await sender.replaceTrack(cameraTrack).catch(() => {});
    }
    setIsSharingScreen(false);
    sharingScreenRef.current = false;
  }

  async function sendChat(event) {
    event.preventDefault();
    if (!currentParticipant?.canChat) {
      setError("The host disabled chat for you.");
      return;
    }
    const messageText = chatText.trim();
    if (!messageText) return;
    try {
      const response = await fetch(`${apiUrl}/calls/${encodeURIComponent(roomId)}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenRef.current}` },
        body: JSON.stringify({ peerId: peerIdRef.current, text: messageText }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not send this message.");
      addChatMessage(setChatMessages, data.event);
      setChatText("");
      setError("");
    } catch (chatError) {
      setError(chatError.message || "Could not send this message.");
    }
  }

  function base64FromBytes(bytes) {
    let binary = "";
    for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
    return btoa(binary);
  }

  async function waitForDataChannel(channel) {
    while (channel.readyState === "open" && channel.bufferedAmount > 250000) {
      await new Promise((resolve) => window.setTimeout(resolve, 40));
    }
  }

  async function sendFile(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    if (!currentParticipant?.canChat) {
      setError("The host disabled chat and file sharing for you.");
      input.value = "";
      return;
    }
    if (file.size > maxSharedFileSize) {
      setError("Shared files must be 2 MB or smaller.");
      input.value = "";
      return;
    }
    const channels = [...dataChannelsRef.current.values()].filter((channel) => channel.readyState === "open");
    if (!channels.length) {
      setError("Wait until at least one participant is connected before sharing a file.");
      input.value = "";
      return;
    }

    setIsSendingFile(true);
    setError("");
    try {
      const transferId = crypto.randomUUID();
      const fileBytes = new Uint8Array(await file.arrayBuffer());
      const chunkSize = 12000;
      const totalChunks = Math.ceil(fileBytes.length / chunkSize);
      for (const channel of channels) {
        channel.send(JSON.stringify({ type: "file-start", transferId, fileName: file.name, fileType: file.type, totalChunks }));
      }
      for (let index = 0; index < totalChunks; index += 1) {
        const chunk = fileBytes.slice(index * chunkSize, Math.min(fileBytes.length, (index + 1) * chunkSize));
        const message = JSON.stringify({ type: "file-chunk", transferId, index, data: base64FromBytes(chunk) });
        for (const channel of channels) {
          await waitForDataChannel(channel);
          if (channel.readyState === "open") channel.send(message);
        }
      }
      for (const channel of channels) {
        if (channel.readyState === "open") channel.send(JSON.stringify({ type: "file-end", transferId }));
      }
      const url = URL.createObjectURL(file);
      objectUrlsRef.current.push(url);
      addChatMessage(setChatMessages, {
        _id: transferId,
        senderName: user?.username || "You",
        senderPeerId: peerIdRef.current,
        type: "file",
        payload: { fileName: file.name, url },
        createdAt: new Date().toISOString(),
      });
    } catch {
      setError("Could not share that file. Try a smaller file or reconnect.");
    } finally {
      setIsSendingFile(false);
      input.value = "";
    }
  }

  async function manageParticipant(action, targetPeerId, value) {
    try {
      const response = await fetch(`${apiUrl}/calls/${encodeURIComponent(roomId)}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenRef.current}` },
        body: JSON.stringify({ peerId: peerIdRef.current, action, targetPeerId, value }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not update this participant.");
      setNotice("Call settings updated.");
      setError("");
    } catch (controlError) {
      setError(controlError.message || "Could not update this participant.");
    }
  }

  async function setRoomControl(action, value) {
    try {
      const response = await fetch(`${apiUrl}/calls/${encodeURIComponent(roomId)}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenRef.current}` },
        body: JSON.stringify({ peerId: peerIdRef.current, action, value }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not update the call.");
      if (action === "lock") setRoomLocked(Boolean(data.locked));
      if (action === "end") {
        setNotice("Call ended.");
        window.setTimeout(() => router.push("/call"), 1000);
      }
      setError("");
    } catch (controlError) {
      setError(controlError.message || "Could not update the call.");
    }
  }

  async function copyMeetingLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setNotice("Meeting link copied.");
    } catch {
      setError("Could not copy the meeting link. You can copy it from the address bar.");
    }
  }

  async function leaveCall() {
    await fetch(`${apiUrl}/calls/${encodeURIComponent(roomId)}/leave`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenRef.current}` },
      body: JSON.stringify({ peerId: peerIdRef.current }),
    }).catch(() => {});
    activeRef.current = false;
    router.push("/call");
  }

  const activeParticipants = participants.filter((participant) => participant.connected);
  const isHost = currentParticipant?.role === "host";
  const canModerate = isHost || currentParticipant?.role === "cohost";

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <Link href="/call" className="rounded-md p-2 text-slate-300 hover:bg-slate-800" aria-label="Back to calls"><ArrowLeft size={18} /></Link>
          <div>
            <h1 className="font-semibold">Video call</h1>
            <p className="text-xs text-slate-400">{formatDuration(duration)} · {activeParticipants.length} / {maxParticipants} participants</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={copyMeetingLink}><Copy size={15} /> Copy link</Button>
          {isHost && <Button size="sm" variant="outline" onClick={() => setRoomControl("lock", !roomLocked)}><Lock size={15} /> {roomLocked ? "Unlock" : "Lock"}</Button>}
          {isHost && <Button size="sm" variant="destructive" onClick={() => setRoomControl("end", true)}><PhoneOff size={15} /> End call</Button>}
        </div>
      </header>

      {(error || notice) && <div className="mx-4 mt-4 sm:mx-6">
        {error && <p role="alert" className="rounded-md bg-red-950/70 p-3 text-sm text-red-200">{error}</p>}
        {notice && <p role="status" className="rounded-md bg-green-950/70 p-3 text-sm text-green-200">{notice}</p>}
      </div>}

      {isLoading ? (
        <div className="flex min-h-[65vh] flex-col items-center justify-center gap-3 text-slate-300">
          <LoaderCircle className="h-7 w-7 animate-spin" />
          <p>Joining call and requesting camera and microphone...</p>
        </div>
      ) : (
        <div className="mx-auto grid max-w-7xl gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section>
            <div className="grid gap-3 sm:grid-cols-2">
              {participants.map((participant) => (
                <VideoTile
                  key={participant.peerId}
                  participant={participant}
                  isLocal={participant.peerId === peerId}
                  stream={participant.peerId === peerId ? localStream : remoteStreams[participant.peerId]}
                  quality={connectionQuality[participant.peerId]}
                />
              ))}
              {!participants.length && <p className="col-span-full rounded-lg bg-slate-900 p-8 text-center text-sm text-slate-400">Waiting for call members...</p>}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3">
              <Button variant={isMuted ? "destructive" : "outline"} aria-label={isMuted ? "Unmute microphone" : "Mute microphone"} onClick={() => setMicrophoneMuted(!isMuted)}><span className="flex items-center gap-2">{isMuted ? <MicOff size={17} /> : <Mic size={17} />}{isMuted ? "Unmute" : "Mute"}</span></Button>
              <Button variant={!isCameraOn ? "destructive" : "outline"} aria-label={isCameraOn ? "Turn camera off" : "Turn camera on"} onClick={() => {
                const next = !isCameraOn;
                localStreamRef.current?.getVideoTracks().forEach((track) => { track.enabled = next; });
                cameraOnRef.current = next;
                setIsCameraOn(next);
              }}><span className="flex items-center gap-2">{isCameraOn ? <Camera size={17} /> : <CameraOff size={17} />}{isCameraOn ? "Camera off" : "Camera on"}</span></Button>
              {currentParticipant?.canShareScreen && <Button variant={isSharingScreen ? "default" : "outline"} onClick={() => isSharingScreen ? stopScreenShare() : startScreenShare()}><span className="flex items-center gap-2"><MonitorUp size={17} />{isSharingScreen ? "Stop sharing" : "Share screen"}</span></Button>}
              <Button variant={isHandRaised ? "default" : "outline"} onClick={() => {
                const next = !isHandRaised;
                handRaisedRef.current = next;
                setIsHandRaised(next);
              }}><span className="flex items-center gap-2"><Hand size={17} />{isHandRaised ? "Lower hand" : "Raise hand"}</span></Button>
              {cameraDevices.length > 1 && (
                <select aria-label="Choose camera" value={cameraId} onChange={(event) => switchCameraDevice(event.target.value)} className="h-8 max-w-48 rounded-md border border-slate-700 bg-slate-950 px-2 text-xs text-white">
                  <option value="">Choose camera</option>
                  {cameraDevices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}
                </select>
              )}
              {microphoneDevices.length > 1 && (
                <select aria-label="Choose microphone" value={microphoneId} onChange={(event) => switchMicrophone(event.target.value)} className="h-8 max-w-48 rounded-md border border-slate-700 bg-slate-950 px-2 text-xs text-white">
                  <option value="">Choose microphone</option>
                  {microphoneDevices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
                </select>
              )}
              <Button size="sm" variant="outline" onClick={flipCamera}>Flip camera</Button>
              <Button variant="destructive" onClick={leaveCall}><span className="flex items-center gap-2"><PhoneOff size={17} />Leave call</span></Button>
            </div>
          </section>

          <aside className="flex min-h-[60vh] flex-col gap-4">
            <section className="rounded-xl border border-slate-800 bg-slate-900 p-4">
              <h2 className="flex items-center gap-2 font-semibold"><Users size={17} /> Participants ({activeParticipants.length})</h2>
              <ul className="mt-3 space-y-3">
                {participants.map((participant) => (
                  <li key={participant.peerId} className="rounded-md bg-slate-950 p-3">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate">{participant.username}{participant.peerId === peerId ? " (you)" : ""}</span>
                      <span className="text-xs text-slate-400">{participant.connected ? "Connected" : "Reconnecting"}</span>
                    </div>
                    <p className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                      <span>{participant.role === "host" ? "Host" : participant.role === "cohost" ? "Co-host" : "Participant"}</span>
                      {participant.isHandRaised && <span className="flex items-center gap-1 text-amber-300"><Hand size={13} /> Hand raised</span>}
                      {participant.isMutedByHost && <span>Host muted</span>}
                    </p>
                    {canModerate && participant.peerId !== peerId && participant.role !== "host" && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs text-blue-300">Manage participant</summary>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button size="xs" variant="outline" onClick={() => manageParticipant("mute", participant.peerId, !participant.isMutedByHost)}>{participant.isMutedByHost ? "Allow mic" : "Mute mic"}</Button>
                          {isHost && <Button size="xs" variant="outline" onClick={() => manageParticipant("cohost", participant.peerId, participant.role !== "cohost")}>{participant.role === "cohost" ? "Remove co-host" : "Make co-host"}</Button>}
                          <Button size="xs" variant="outline" onClick={() => manageParticipant("sharePermission", participant.peerId, !participant.canShareScreen)}>{participant.canShareScreen ? "Block sharing" : "Allow sharing"}</Button>
                          <Button size="xs" variant="outline" onClick={() => manageParticipant("chatPermission", participant.peerId, !participant.canChat)}>{participant.canChat ? "Block chat" : "Allow chat"}</Button>
                          <Button size="xs" variant="destructive" onClick={() => manageParticipant("remove", participant.peerId, true)}>Remove</Button>
                        </div>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
              {roomLocked && <p className="mt-3 flex items-center gap-2 text-xs text-amber-300"><Lock size={13} /> New participants cannot join while locked.</p>}
            </section>

            <section className="flex min-h-64 flex-1 flex-col rounded-xl border border-slate-800 bg-slate-900 p-4">
              <h2 className="flex items-center gap-2 font-semibold"><MessageCircle size={17} /> In-call chat</h2>
              <div className="mt-3 flex-1 space-y-3 overflow-y-auto" aria-live="polite">
                {chatMessages.map((message) => (
                  <article key={message._id} className="rounded-md bg-slate-950 p-2 text-sm">
                    <p className="text-xs font-medium text-slate-400">{message.senderName}</p>
                    {message.type === "file" ? (
                      <a className="mt-1 inline-flex items-center gap-2 text-blue-300 underline" href={message.payload.url} download={message.payload.fileName}><FileUp size={15} />{message.payload.fileName}</a>
                    ) : <p className="mt-1 whitespace-pre-wrap break-words">{message.payload?.text}</p>}
                  </article>
                ))}
                {!chatMessages.length && <p className="py-4 text-sm text-slate-500">Messages appear here while you’re in the call.</p>}
              </div>
              <form className="mt-3 flex gap-2" onSubmit={sendChat}>
                <Input value={chatText} onChange={(event) => setChatText(event.target.value)} maxLength={1000} disabled={!currentParticipant?.canChat} placeholder={currentParticipant?.canChat ? "Write a message" : "Chat disabled by host"} aria-label="Chat message" className="border-slate-700 bg-slate-950 text-white" />
                <Button type="submit" size="icon" disabled={!chatText.trim() || !currentParticipant?.canChat} aria-label="Send chat message"><Send size={16} /></Button>
              </form>
              <label className={`mt-2 inline-flex w-fit cursor-pointer items-center gap-2 text-xs ${currentParticipant?.canChat ? "text-slate-300 hover:text-white" : "cursor-not-allowed text-slate-600"}`}>
                <FileUp size={14} /> {isSendingFile ? "Sending file..." : "Share a file (up to 2 MB)"}
                <input type="file" className="sr-only" disabled={!currentParticipant?.canChat || isSendingFile} onChange={sendFile} />
              </label>
              {canModerate && <p className="mt-2 flex items-center gap-1 text-xs text-slate-500"><ShieldCheck size={13} /> Moderator controls are available above.</p>}
            </section>
          </aside>
        </div>
      )}
      {error && !isLoading && (
        <div className="mx-auto max-w-2xl px-4 pb-8 text-center">
          <Button variant="outline" onClick={() => router.push("/call")}><X size={15} /> Return to calls</Button>
        </div>
      )}
    </main>
  );
}
