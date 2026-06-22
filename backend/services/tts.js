import { GROQ_MODELS, TTS_VOICE, TTS_CHUNK_SIZE, TTS_RESPONSE_FORMAT, GROQ_BASE_URL } from "../config.js";

export function createTTSService(apiKey) {
  function splitIntoChunks(text) {
    const chunks = [];
    let remaining = text;

    while (remaining.length > 0) {
      if (remaining.length <= TTS_CHUNK_SIZE) {
        chunks.push(remaining);
        break;
      }

      let splitIndex = -1;
      const delimiters = [". ", "! ", "? ", ", ", "; ", " "];

      for (const delimiter of delimiters) {
        const lastIdx = remaining.lastIndexOf(delimiter, TTS_CHUNK_SIZE);
        if (lastIdx > TTS_CHUNK_SIZE * 0.3) {
          splitIndex = lastIdx + delimiter.length;
          break;
        }
      }

      if (splitIndex === -1) {
        splitIndex = TTS_CHUNK_SIZE;
      }

      chunks.push(remaining.slice(0, splitIndex).trim());
      remaining = remaining.slice(splitIndex).trim();
    }

    return chunks.filter(chunk => chunk.length > 0);
  }

  async function textToSpeech(text) {
    const response = await fetch(`${GROQ_BASE_URL}/audio/speech`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODELS.tts,
        voice: TTS_VOICE,
        input: text,
        response_format: TTS_RESPONSE_FORMAT
      })
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`TTS API error: ${response.status} - ${error}`);
    }

    return Buffer.from(await response.arrayBuffer());
  }

  return async function synthesizeSpeech(text) {
    const chunks = splitIntoChunks(text);
    const audioBuffers = [];

    for (const chunk of chunks) {
      const prefixedChunk = chunks.indexOf(chunk) === 0 ? `[cheerful] ${chunk}` : chunk;
      const buffer = await textToSpeech(prefixedChunk);
      audioBuffers.push(buffer);
    }

    return audioBuffers;
  };
}
