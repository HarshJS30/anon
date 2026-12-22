// Pure playback-sync math, shared by the player loop and unit tests.

export const SOFT_DRIFT_SECONDS = 0.15;
export const RATE_SEEK_SECONDS = 2;
export const SEEK_ONLY_SECONDS = 1;
const MAX_RATE_NUDGE = 0.1;

/** Where the room's video should be right now, from server-stamped state. */
export function expectedPosition(state, serverNow) {
    if (!state?.source) return 0;
    if (state.paused) return state.position;
    return Math.max(0, state.position + (serverNow - state.updatedAt) / 1000);
}

/**
 * Decide how to correct drift (actual - expected, in seconds).
 * Players that support fractional playback rates are nudged smoothly;
 * players that do not (YouTube) only hard-seek once drift is noticeable.
 */
export function driftCorrection(drift, { canAdjustRate }) {
    const magnitude = Math.abs(drift);
    if (magnitude > (canAdjustRate ? RATE_SEEK_SECONDS : SEEK_ONLY_SECONDS)) return { type: 'seek' };
    if (!canAdjustRate || magnitude < SOFT_DRIFT_SECONDS) return { type: 'rate', rate: 1 };
    const nudge = Math.max(-MAX_RATE_NUDGE, Math.min(MAX_RATE_NUDGE, drift * 0.5));
    return { type: 'rate', rate: Number((1 - nudge).toFixed(3)) };
}

/**
 * NTP-style clock offset: the sample with the smallest round trip has the
 * least uncertainty, and we assume the server stamped it halfway through.
 */
export function bestClockOffset(samples) {
    const valid = samples.filter((sample) => Number.isFinite(sample.serverNow) && sample.receivedAt >= sample.sentAt);
    if (valid.length === 0) return null;
    const best = valid.reduce((a, b) => (b.receivedAt - b.sentAt < a.receivedAt - a.sentAt ? b : a));
    const roundTrip = best.receivedAt - best.sentAt;
    return { offset: best.serverNow - (best.sentAt + roundTrip / 2), roundTrip };
}

export function formatTime(seconds) {
    const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = String(total % 60).padStart(2, '0');
    return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

/** Turn bucketed reaction counts into positioned heatmap bars. */
export function momentBars(counts, bucketSeconds, duration) {
    if (!(duration > 0)) return [];
    const entries = Object.entries(counts)
        .map(([bucket, count]) => ({ bucket: Number(bucket), count }))
        .filter(({ bucket, count }) => Number.isInteger(bucket) && bucket >= 0 && count > 0 && bucket * bucketSeconds < duration);
    const peak = Math.max(0, ...entries.map((entry) => entry.count));
    return entries
        .sort((a, b) => a.bucket - b.bucket)
        .map(({ bucket, count }) => ({
            bucket,
            count,
            start: bucket * bucketSeconds,
            left: (bucket * bucketSeconds / duration) * 100,
            width: Math.min(bucketSeconds, duration - bucket * bucketSeconds) / duration * 100,
            intensity: count / peak,
            isPeak: count === peak,
        }));
}
