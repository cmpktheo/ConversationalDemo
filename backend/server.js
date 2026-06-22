import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import cors from "cors";
import { createSTTService } from "./services/stt.js";
import { createLLMService } from "./services/llm.js";
import { createTTSService } from "./services/tts.js";

const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CORS_ORIGIN?.split(",") || ["http://localhost:5173"],
    methods: ["GET", "POST"]
  }
});

app.use(cors());
app.use(express.json());

const apiKey = process.env.GROQ_API_KEY;
if (!apiKey) {
  console.error("Missing GROQ_API_KEY in .env");
  process.exit(1);
}

const transcribe = createSTTService(apiKey);
const getAgentResponse = createLLMService(apiKey);
const synthesizeSpeech = createTTSService(apiKey);

const sessions = new Map();

function createSession(socketId) {
  return {
    conversationHistory: [],
    greetingSent: false,
    processing: false
  };
}

async function sendGreeting(socket) {
  const session = sessions.get(socket.id);
  if (!session || session.greetingSent) return;

  session.greetingSent = true;
  const greeting = "Hi there! I can help you report damage or a malfunction in your home. What kind of issue are you experiencing? For example, a leak, broken appliance, or something else?";

  session.conversationHistory.push({ role: "assistant", content: greeting });

  socket.emit("status", "speaking");

  try {
    const audioBuffers = await synthesizeSpeech(greeting);
    console.log(`TTS greeting: ${audioBuffers.length} chunks`);
    for (const buffer of audioBuffers) {
      socket.emit("agent-audio", buffer.toString("base64"));
    }
    socket.emit("agent-audio-done");
    socket.emit("status", "idle");
  } catch (err) {
    console.error("TTS greeting error:", err.message);
    socket.emit("agent-text", greeting);
    socket.emit("status", "idle");
  }
}

async function extractReport(conversationHistory) {
  const extractPrompt = [
    {
      role: "system",
      content: `You are a data extractor. Given a conversation about home damage, extract a report with two fields:
- "header": A short summary title (max 10 words), like "Kitchen sink leak" or "Broken heater in living room"
- "details": A 2-3 sentence summary of the damage/malfunction, location, and current status.

Respond with valid JSON only, no markdown. Example: {"header":"Bathroom ceiling water stain","details":"There is a water stain on the bathroom ceiling that appeared 2 days ago. The stain is about 6 inches wide and seems to be getting slightly larger. The renter believes it is coming from the apartment above."}`
    },
    {
      role: "user",
      content: JSON.stringify(conversationHistory.filter(m => m.role !== "system"))
    }
  ];

  try {
    const completion = await getAgentResponse(extractPrompt);
    const cleaned = completion.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
    return JSON.parse(cleaned);
  } catch (err) {
    console.error("Report extraction error:", err);
    return { header: "Home Damage Report", details: "A damage report was submitted." };
  }
}

io.on("connection", (socket) => {
  console.log(`Client connected: ${socket.id}`);
  sessions.set(socket.id, createSession(socket.id));

  socket.on("start-session", () => {
    sendGreeting(socket);
  });

  socket.on("audio-chunk", async (audioData) => {
    const session = sessions.get(socket.id);
    if (!session || session.processing) return;

    session.processing = true;
    socket.emit("status", "processing");

    try {
      // 1. STT
      const userText = await transcribe(Buffer.from(audioData));
      console.log(`User: ${userText}`);

      if (!userText || userText.trim().length === 0) {
        socket.emit("status", "idle");
        session.processing = false;
        return;
      }

      // 2. LLM
      session.conversationHistory.push({ role: "user", content: userText });
      const agentText = await getAgentResponse(session.conversationHistory);
      console.log(`Agent: ${agentText}`);

      session.conversationHistory.push({ role: "assistant", content: agentText });

      // 3. TTS
      socket.emit("status", "speaking");
      const audioBuffers = await synthesizeSpeech(agentText);
      console.log(`TTS: ${audioBuffers.length} chunks`);
      for (const buffer of audioBuffers) {
        socket.emit("agent-audio", buffer.toString("base64"));
      }
      socket.emit("agent-audio-done");

      // 4. Check if agent signaled completion
      const isComplete = agentText.toLowerCase().includes("everything i need") ||
                         agentText.toLowerCase().includes("have all the information") ||
                         agentText.toLowerCase().includes("that's all i need");

      if (isComplete) {
        console.log("Conversation complete. Extracting report...");
        const report = await extractReport(session.conversationHistory);
        console.log("Report:", report);
        socket.emit("report-ready", report);
      }

      socket.emit("status", "idle");
    } catch (err) {
      console.error("Processing error:", err);
      socket.emit("error", "Failed to process audio. Please try again.");
      socket.emit("status", "idle");
    } finally {
      session.processing = false;
    }
  });

  socket.on("disconnect", () => {
    console.log(`Client disconnected: ${socket.id}`);
    sessions.delete(socket.id);
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok", sessions: sessions.size });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
});
