import {fromApp, limitedBody} from '../../../lib/requests.mjs';

export const runtime = 'nodejs';
const MAX_AUDIO_BYTES = 4_000_000;
const formats = {'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'mp4', 'audio/mpeg': 'mp3', 'audio/wav': 'wav'};

export async function POST(request) {
  if (!fromApp(request)) return Response.json({error: 'Request must come from this app.'}, {status: 403});
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) return Response.json({error: 'Groq transcription requires an API key.'}, {status: 503});
  const type = request.headers.get('content-type');
  if (!type?.startsWith('multipart/form-data')) {
    return Response.json({error: 'Send a recorded audio file.'}, {status: 415});
  }
  let outbound;
  try {
    const body = await limitedBody(request, MAX_AUDIO_BYTES + 65_536);
    const data = await new Response(body, {headers: {'Content-Type': type}}).formData();
    const audio = data.get('audio');
    const extension = audio instanceof File && formats[audio.type.split(';')[0]];
    if (!extension || !audio.size) throw new Error('The recording is empty or uses an unsupported format.');
    if (audio.size > MAX_AUDIO_BYTES) throw new RangeError('This recording is too large.');
    outbound = new FormData();
    outbound.set('file', audio, 'recording.' + extension);
    outbound.set('model', process.env.GROQ_TRANSCRIPTION_MODEL || 'whisper-large-v3-turbo');
    outbound.set('response_format', 'json');
    const language = data.get('language');
    if (language === 'en' || language === 'hi') outbound.set('language', language);
  } catch (error) {
    return Response.json({error: error.message}, {status: error instanceof RangeError ? 413 : 400});
  }
  try {
    const result = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {'Authorization': 'Bearer ' + key},
      body: outbound,
      signal: AbortSignal.timeout(20_000)
    });
    if (!result.ok) throw new Error('Groq HTTP ' + result.status);
    const {text} = await result.json();
    if (typeof text !== 'string' || !text.trim()) {
      return Response.json({error: 'No speech was detected. Try another recording.'}, {status: 422});
    }
    return Response.json({text: text.trim()});
  } catch (error) {
    console.warn('Transcription unavailable:', error.message);
    return Response.json({error: 'Transcription is unavailable. You can play the clip or use browser dictation.'}, {status: 502});
  }
}
