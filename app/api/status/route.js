export const dynamic = 'force-dynamic';

export function GET() {
  const enabled = Boolean(process.env.GROQ_API_KEY?.trim());
  return Response.json({chat: enabled ? 'groq' : 'demo', transcription: enabled}, {
    headers: {'Cache-Control': 'no-store'}
  });
}
