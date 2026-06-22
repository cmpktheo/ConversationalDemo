import { useState, useEffect, useRef, useCallback } from "react";
import { io } from "socket.io-client";

const STATUS_LABELS = {
  idle: "Ready",
  listening: "Listening...",
  processing: "Processing...",
  speaking: "Agent speaking...",
  connected: "Connected",
  disconnected: "Disconnected"
};

export default function App() {
  const [status, setStatus] = useState("disconnected");
  const [isRecording, setIsRecording] = useState(false);
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [report, setReport] = useState(null);
  const [header, setHeader] = useState("");
  const [details, setDetails] = useState("");

  const socketRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioQueueRef = useRef([]);
  const isPlayingRef = useRef(false);

  useEffect(() => {
    const socket = io(import.meta.env.VITE_BACKEND_URL || "http://localhost:3001");
    socketRef.current = socket;

    socket.on("connect", () => {
      setStatus("connected");
    });

    socket.on("disconnect", () => {
      setStatus("disconnected");
      setIsSessionActive(false);
    });

    socket.on("status", (newStatus) => {
      setStatus(newStatus);
    });

    socket.on("agent-audio", (base64Data) => {
      audioQueueRef.current.push(base64Data);
      playNextChunk();
    });

    socket.on("agent-audio-done", () => {});

    socket.on("agent-text", (text) => {
      console.log("Agent text (TTS fallback):", text);
    });

    socket.on("error", (msg) => {
      console.error("Server error:", msg);
      setStatus("idle");
    });

    socket.on("report-ready", (reportData) => {
      console.log("Report ready:", reportData);
      setReport(reportData);
      setHeader(reportData.header || "");
      setDetails(reportData.details || "");
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  function base64ToBlob(base64, type) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type });
  }

  async function playNextChunk() {
    if (isPlayingRef.current || audioQueueRef.current.length === 0) return;

    isPlayingRef.current = true;
    const base64Data = audioQueueRef.current.shift();

    try {
      const blob = base64ToBlob(base64Data, "audio/wav");
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);

      audio.onended = () => {
        URL.revokeObjectURL(url);
        isPlayingRef.current = false;
        playNextChunk();
      };

      audio.onerror = (e) => {
        console.error("Audio element error:", e);
        URL.revokeObjectURL(url);
        isPlayingRef.current = false;
        playNextChunk();
      };

      await audio.play();
    } catch (err) {
      console.error("Audio playback error:", err);
      isPlayingRef.current = false;
      playNextChunk();
    }
  }

  const startSession = useCallback(() => {
    if (socketRef.current) {
      setIsSessionActive(true);
      setReport(null);
      audioQueueRef.current = [];
      isPlayingRef.current = false;
      socketRef.current.emit("start-session");
    }
  }, []);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: "audio/webm"
      });
      mediaRecorderRef.current = mediaRecorder;

      const chunks = [];
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunks.push(e.data);
        }
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(chunks, { type: "audio/webm" });
        blob.arrayBuffer().then((buffer) => {
          if (socketRef.current) {
            socketRef.current.emit("audio-chunk", buffer);
          }
        });
        stream.getTracks().forEach((track) => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      setStatus("listening");
    } catch (err) {
      console.error("Microphone error:", err);
      alert("Could not access microphone. Please allow microphone access.");
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      setStatus("processing");
    }
  }, [isRecording]);

  const handleMouseDown = () => {
    if (!isRecording && status !== "speaking" && status !== "processing") {
      startRecording();
    }
  };

  const handleMouseUp = () => {
    if (isRecording) {
      stopRecording();
    }
  };

  const handleTouchStart = (e) => {
    e.preventDefault();
    handleMouseDown();
  };

  const handleTouchEnd = (e) => {
    e.preventDefault();
    handleMouseUp();
  };

  const handleSubmit = () => {
    console.log("Report submitted:", { header, details });
    setReport(null);
    setIsSessionActive(false);
  };

  const handleCancel = () => {
    setReport(null);
    setIsSessionActive(false);
  };

  return (
    <div className="app">
      <div className="container">
        <h1 className="title">Damage Reporter</h1>
        <p className="subtitle">Report a malfunction or damage in your home</p>

        <div className={`status-indicator ${status}`}>
          <div className="status-dot"></div>
          <span>{STATUS_LABELS[status] || status}</span>
        </div>

        {!isSessionActive ? (
          <button className="start-button" onClick={startSession}>
            Start Report
          </button>
        ) : (
          <div className="mic-area">
            <button
              className={`mic-button ${isRecording ? "recording" : ""} ${status === "speaking" ? "disabled" : ""}`}
              onMouseDown={handleMouseDown}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              disabled={status === "speaking" || status === "processing"}
            >
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                width="48"
                height="48"
              >
                <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
                <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
              </svg>
            </button>
            <p className="mic-hint">
              {isRecording
                ? "Release to send"
                : status === "speaking"
                  ? "Agent is speaking..."
                  : "Hold to speak"}
            </p>
          </div>
        )}
      </div>

      {report && (
        <div className="modal-overlay">
          <div className="modal">
            <h2 className="modal-title">Damage Report</h2>

            <label className="modal-label" htmlFor="header">Header</label>
            <input
              id="header"
              className="modal-input"
              type="text"
              value={header}
              onChange={(e) => setHeader(e.target.value)}
            />

            <label className="modal-label" htmlFor="details">Details</label>
            <textarea
              id="details"
              className="modal-textarea"
              rows={5}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />

            <div className="modal-buttons">
              <button className="btn-cancel" onClick={handleCancel}>Cancel</button>
              <button className="btn-submit" onClick={handleSubmit}>Submit</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
