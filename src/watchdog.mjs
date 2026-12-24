// Ends an advance that has stopped moving, whatever the reason. It knows nothing
// about sockets or settling: it only watches whether time or the run count moves,
// and how long the whole thing has taken.
export function watchdog({ progress, stallMs, maxMs, every = 250 }) {
  let timer;
  const fired = new Promise((resolve) => {
    const began = performance.now();
    let last = progress();
    let since = began;
    timer = setInterval(() => {
      const now = performance.now();
      const value = progress();
      if (value !== last) {
        last = value;
        since = now;
      }
      if (now - began > maxMs) resolve('max');
      else if (now - since > stallMs) resolve('stalled');
    }, every);
  });
  return { fired, stop: () => clearInterval(timer) };
}
