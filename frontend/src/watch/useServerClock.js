import { useEffect, useMemo, useRef, useState } from 'react';
import { socket } from '../socket';
import { bestClockOffset } from './sync';

const SAMPLES_PER_ROUND = 5;
const RESYNC_MS = 30000;

function sampleOnce() {
    return new Promise((resolve) => {
        const sentAt = Date.now();
        socket.timeout(2000).emit('time-sync', (error, serverNow) => {
            resolve({ sentAt, receivedAt: Date.now(), serverNow: error ? null : serverNow });
        });
    });
}

/**
 * Estimates the offset between this browser's clock and the shared Redis
 * clock, so every viewer computes the same "live" playback position.
 */
export function useServerClock() {
    const offsetRef = useRef(0);
    const [roundTrip, setRoundTrip] = useState(null);

    useEffect(() => {
        let cancelled = false;
        async function syncRound() {
            const samples = [];
            for (let index = 0; index < SAMPLES_PER_ROUND && !cancelled; index += 1) {
                samples.push(await sampleOnce());
            }
            const result = bestClockOffset(samples);
            if (!cancelled && result) {
                offsetRef.current = result.offset;
                setRoundTrip(result.roundTrip);
            }
        }
        void syncRound();
        const timer = setInterval(syncRound, RESYNC_MS);
        socket.on('connect', syncRound);
        return () => {
            cancelled = true;
            clearInterval(timer);
            socket.off('connect', syncRound);
        };
    }, []);

    return useMemo(() => ({ now: () => Date.now() + offsetRef.current, roundTrip }), [roundTrip]);
}
