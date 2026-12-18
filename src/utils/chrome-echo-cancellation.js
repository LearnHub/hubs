import isMobile from "./is-mobile";

// AVN: Chrome 141 and later can remove all of the system's playout from the microphone when the
// microphone is requested with echoCancellation "all". The RTCPeerConnection loopback in audio-system.js is then
// not needed. The loopback pair exchanges this machine's LAN address, which raises Chrome's
// "Local network" permission prompt once WebRTC is covered by Local Network Access.
const ECHO_CANCELLATION_ALL_MIN_CHROME = 141;
export function chromeCancelsAllEcho() {
  if (isMobile()) return false;
  const match = /(?:Chrome|Chromium)\/(\d+)/.exec(navigator.userAgent);
  return match !== null && parseInt(match[1], 10) >= ECHO_CANCELLATION_ALL_MIN_CHROME;
}
