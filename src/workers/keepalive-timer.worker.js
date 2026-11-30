// Posts a message every given number of milliseconds. A timer in a worker keeps its pace when the tab is hidden;
// Chrome slows a hidden page's own timers to once a minute after five minutes.
let interval = null;

self.onmessage = e => {
  if (interval) {
    clearInterval(interval);
    interval = null;
  }
  if (e.data && e.data.intervalMs) {
    interval = setInterval(() => self.postMessage(null), e.data.intervalMs);
  }
};
