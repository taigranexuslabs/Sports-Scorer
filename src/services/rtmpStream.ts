export function createRtmpStreamUrl(baseUrl: string, streamKey: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  const key = streamKey.trim();

  if (!/^rtmps?:\/\/[^/\s]+(?:\/.*)?$/i.test(base)) {
    throw new Error('Enter a valid RTMP or RTMPS stream URL.');
  }
  if (!key || /\s/.test(key)) {
    throw new Error('Enter a valid stream key.');
  }

  return `${base}/${key}`;
}
