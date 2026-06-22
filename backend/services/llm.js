import Groq from "groq-sdk";
import { SYSTEM_PROMPT, GROQ_MODELS } from "../config.js";

export function createLLMService(apiKey) {
  const groq = new Groq({ apiKey });

  return async function getAgentResponse(conversationHistory) {
    const messages = [
      { role: "system", content: SYSTEM_PROMPT },
      ...conversationHistory
    ];

    const completion = await groq.chat.completions.create({
      model: GROQ_MODELS.llm,
      messages,
      temperature: 0.7,
      max_tokens: 200
    });

    return completion.choices[0].message.content;
  };
}
