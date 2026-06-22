import Groq from "groq-sdk";
import { GROQ_MODELS } from "../config.js";

export function createSTTService(apiKey) {
  const groq = new Groq({ apiKey });

  return async function transcribe(audioBuffer, filename = "audio.webm") {
    const file = new File([audioBuffer], filename, { type: "audio/webm" });

    const transcription = await groq.audio.transcriptions.create({
      file,
      model: GROQ_MODELS.stt,
      language: "en",
      response_format: "json"
    });

    return transcription.text;
  };
}
