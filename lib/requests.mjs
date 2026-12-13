export function fromApp(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const host = request.headers.get('host') || new URL(request.url).host;
    const sender = new URL(origin);
    return sender.host === host && ['http:', 'https:'].includes(sender.protocol);
  } catch {
    return false;
  }
}

export async function limitedBody(request, maxSize) {
  const length = Number(request.headers.get('content-length'));
  if (length > maxSize) throw new RangeError('This upload is too large.');
  if (!request.body) throw new Error('No request data received.');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxSize) {
        await reader.cancel();
        throw new RangeError('This upload is too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Blob(chunks);
}
