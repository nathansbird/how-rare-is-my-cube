const SIZE = { width: { ideal: 1280 }, height: { ideal: 720 } }

/** Multi-lens phones swap lenses mid-scan, which moves the picture. Ask for the plain back camera instead. */
async function oneLens(stream: MediaStream) {
  const track = stream.getVideoTracks()[0]
  if (/^back camera$/i.test(track.label) || !/dual|triple/i.test(track.label)) return stream
  try {
    const plain = (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === 'videoinput' && /^back camera$/i.test(d.label))
    if (!plain) return stream
    const next = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: plain.deviceId }, ...SIZE }, audio: false })
    track.stop()
    return next
  } catch { /* some phones allow one camera at a time */ }
  return track.readyState === 'live' ? stream : navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', ...SIZE }, audio: false })
}

export async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NoCamera')
  return oneLens(await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', ...SIZE }, audio: false }))
}

export function facesUser(track: MediaStreamTrack) {
  const mode = track.getSettings?.().facingMode
  if (mode) return mode === 'user'
  if (/front|facetime|user/i.test(track.label)) return true
  return !/back|rear|environment/i.test(track.label) && !matchMedia('(pointer:coarse)').matches
}

/** Stops the colours shifting once the cube reads well. */
export function holdColours(track?: MediaStreamTrack) {
  const can = track?.getCapabilities?.() as { whiteBalanceMode?: string[] } | undefined
  if (can?.whiteBalanceMode?.includes('manual')) track!.applyConstraints({ advanced: [{ whiteBalanceMode: 'manual' } as MediaTrackConstraintSet] }).catch(() => {})
}

export function cameraTrouble(e: unknown) {
  const name = (e as DOMException)?.name
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera found on this device. You can enter the colours by hand instead.'
  if (name === 'NotReadableError') return 'Another app or tab is using the camera. Close it, then try again.'
  if (name === 'NoCamera') return 'This browser will not share the camera. Open the page in Safari or Chrome, or enter the colours by hand.'
  return 'The camera is not allowed yet. Allow it, then try again. Inside another app, open this page in Safari or Chrome.'
}
