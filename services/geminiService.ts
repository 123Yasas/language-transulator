
import { GoogleGenAI, Type, Modality } from "@google/genai";
import { Subtitle, TargetLanguage } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });

// Helper to decode base64 to Uint8Array
export function decodeBase64(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

// Helper to decode raw PCM to AudioBuffer
export async function decodePCM(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number = 24000,
  numChannels: number = 1,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

export const processVideoTranslation = async (
  videoUrl: string, 
  targetLang: TargetLanguage,
  onProgress: (step: string) => void
): Promise<{ title: string; subtitles: (Subtitle & { audioBuffer?: AudioBuffer })[] }> => {
  onProgress('Analyzing video content...');
  
  // Switching to Flash model and removing googleSearch tool to avoid the 500 RPC error
  // gemini-3-flash-preview is highly capable and less prone to environment-specific tool errors
  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: `Analyze this YouTube video URL: ${videoUrl}. Identify what this video is likely about. Generate a Title and a representative 30-second transcript (approx 5 sentences) in English that captures the essence of the video based on its URL and typical content.`,
  });

  const videoContext = response.text || "Unknown Video Content";
  onProgress(`Translating to ${targetLang}...`);

  const subtitleResponse = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: `Based on this video context: "${videoContext}", generate exactly 5 synchronized subtitle entries in ${targetLang}. 
    Each entry must be a single complete sentence.
    Return as a JSON array of objects with startTime (seconds), endTime (seconds), and text. 
    The timings should start from 0 and end around 30 seconds.`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            startTime: { type: Type.NUMBER },
            endTime: { type: Type.NUMBER },
            text: { type: Type.STRING }
          },
          required: ["startTime", "endTime", "text"]
        }
      }
    }
  });

  let subtitles: Subtitle[] = [];
  try {
    subtitles = JSON.parse(subtitleResponse.text || '[]');
  } catch (e) {
    throw new Error("Failed to parse subtitles. Please try again.");
  }

  onProgress(`Generating ${targetLang} AI voice...`);
  
  const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
  const resultSubtitles: (Subtitle & { audioBuffer?: AudioBuffer })[] = [];

  // Generate audio for each subtitle using Gemini TTS
  for (const sub of subtitles) {
    try {
      const ttsResponse = await ai.models.generateContent({
        model: "gemini-2.5-flash-preview-tts",
        contents: [{ parts: [{ text: `Say in ${targetLang}: ${sub.text}` }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });

      const base64Audio = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (base64Audio) {
        const audioData = decodeBase64(base64Audio);
        const buffer = await decodePCM(audioData, audioContext, 24000, 1);
        resultSubtitles.push({ ...sub, audioBuffer: buffer });
      } else {
        resultSubtitles.push(sub);
      }
    } catch (err) {
      console.error("TTS failed for a chunk:", err);
      resultSubtitles.push(sub); // Fallback to subtitle only if audio fails
    }
  }

  const titleMatch = videoContext.match(/Title:?\s*(.*)/i);
  const title = titleMatch ? titleMatch[1].split('\n')[0] : "Translated Video Content";
  
  return { title, subtitles: resultSubtitles };
};
