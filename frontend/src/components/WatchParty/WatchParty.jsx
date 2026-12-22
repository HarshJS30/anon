import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Clapperboard, Film, Flame, Link2, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Tv, Volume2, VolumeX, X,
} from 'lucide-react';
import styles from './WatchParty.module.css';
import { socket } from '../../socket';
import { WATCH_LIBRARY, resolveSource } from '../../watch/library';
import { driftCorrection, expectedPosition, formatTime, momentBars } from '../../watch/sync';
import { useServerClock } from '../../watch/useServerClock';
import { loadYouTubeApi, parseYouTubeId } from '../../watch/youtube';

// Must match the server's allowlist in backend/room-store.js.
const REACTIONS = ['❤️', '😂', '👏', '🔥', '👀'];
const TICK_MS = 500;
const SEEK_COOLDOWN_MS = 2000;
const MAX_FLOATERS = 24;
const IDLE_MS = 2600;

function createVideoAdapter(video) {
    return {
        canAdjustRate: true,
        getTime: () => video.currentTime,
        getDuration: () => (Number.isFinite(video.duration) ? video.duration : 0),
        isPlaying: () => !video.paused && !video.ended,
        play: () => video.play(),
        pause: () => video.pause(),
        seek: (time) => { video.currentTime = time; },
        setRate: (rate) => { if (video.playbackRate !== rate) video.playbackRate = rate; },
        setMuted: (muted) => { video.muted = muted; },
    };
}

function createYouTubeAdapter(player) {
    return {
        canAdjustRate: false,
        getTime: () => player.getCurrentTime() || 0,
        getDuration: () => player.getDuration() || 0,
        isPlaying: () => [1, 3].includes(player.getPlayerState()),
        play: () => player.playVideo(),
        pause: () => player.pauseVideo(),
        seek: (time) => player.seekTo(time, true),
        setRate: () => {},
        setMuted: (muted) => (muted ? player.mute() : player.unMute()),
    };
}

function VideoPicker({ onClose, onLibrary, onYouTube }) {
    const [link, setLink] = useState('');
    const [linkError, setLinkError] = useState('');
    const inputRef = useRef(null);

    useEffect(() => {
        inputRef.current?.focus();
        const onKey = (event) => { if (event.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    function submit(event) {
        event.preventDefault();
        const id = parseYouTubeId(link);
        if (!id) {
            setLinkError('That doesn’t look like a YouTube video link.');
            return;
        }
        onYouTube(id);
    }

    return (
        <div className={styles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
            <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="picker-title">
                <header className={styles.dialogHead}>
                    <div>
                        <h2 id="picker-title">What are we watching?</h2>
                        <p>It starts paused for everyone. Hit play when the room is ready.</p>
                    </div>
                    <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Close"><X size={18} /></button>
                </header>

                <form className={styles.linkForm} onSubmit={submit}>
                    <Link2 size={18} className={styles.linkIcon} aria-hidden="true" />
                    <input
                        ref={inputRef}
                        type="text"
                        value={link}
                        onChange={(event) => { setLink(event.target.value); setLinkError(''); }}
                        placeholder="Paste a YouTube link"
                        aria-label="YouTube link"
                        aria-invalid={Boolean(linkError)}
                    />
                    <button type="submit">Play this</button>
                </form>
                {linkError && <p className={styles.linkError} role="alert">{linkError}</p>}
                <p className={styles.privacy}>Plays through youtube-nocookie.com. Some videos block embedding.</p>

                <h3 className={styles.libraryTitle}><Film size={15} aria-hidden="true" /> Open films</h3>
                <div className={styles.library}>
                    {WATCH_LIBRARY.map((film) => (
                        <button key={film.id} type="button" className={styles.film} onClick={() => onLibrary(film.id)}>
                            <span className={styles.poster} style={{ backgroundImage: `url("${film.poster}")` }}>
                                <span className={styles.length}>{film.length}</span>
                                {film.badge && <span className={styles.posterBadge}>{film.badge}</span>}
                            </span>
                            <strong>{film.title}</strong>
                            <span>{film.blurb}</span>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}

export function WatchParty({ code, username, playback }) {
    const { state, host } = playback;
    const isHost = Boolean(host) && host === username;
    const media = useMemo(() => resolveSource(state?.source), [state?.source]);
    const mediaKey = media?.key ?? null;
    const clock = useServerClock();

    const [engaged, setEngaged] = useState(false);
    const [displayTime, setDisplayTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [drift, setDrift] = useState(null);
    const [muted, setMuted] = useState(false);
    const [scrub, setScrub] = useState(null);
    const [pendingSeek, setPendingSeek] = useState(null);
    const [mediaError, setMediaError] = useState('');
    const [pickerOpen, setPickerOpen] = useState(false);
    const [moments, setMoments] = useState({ bucketSeconds: 5, counts: {} });
    const [reactionTotals, setReactionTotals] = useState({});
    const [floaters, setFloaters] = useState([]);
    const [idle, setIdle] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);

    const stageRef = useRef(null);
    const videoRef = useRef(null);
    const youtubeHostRef = useRef(null);
    const scrubberRef = useRef(null);
    const playerRef = useRef(null);
    const stateRef = useRef(state);
    const clockRef = useRef(clock);
    const mutedRef = useRef(muted);
    const lastSeekRef = useRef(0);
    const appliedRevRef = useRef(null);
    const previousMediaKeyRef = useRef(mediaKey);
    const tickRef = useRef(() => {});
    const idleTimerRef = useRef(null);

    useEffect(() => { stateRef.current = state; }, [state]);
    useEffect(() => { clockRef.current = clock; }, [clock]);
    useEffect(() => {
        mutedRef.current = muted;
        playerRef.current?.setMuted(muted);
    }, [muted]);

    // Hold the scrubber where the host dropped it until the server confirms.
    useEffect(() => {
        if (pendingSeek && state && state.rev > pendingSeek.rev) setPendingSeek(null);
    }, [state, pendingSeek]);
    useEffect(() => {
        if (!pendingSeek) return undefined;
        const timer = setTimeout(() => setPendingSeek(null), 3000);
        return () => clearTimeout(timer);
    }, [pendingSeek]);

    useEffect(() => {
        if (previousMediaKeyRef.current && previousMediaKeyRef.current !== mediaKey) {
            setMoments((current) => ({ ...current, counts: {} }));
        }
        previousMediaKeyRef.current = mediaKey;
        appliedRevRef.current = null;
        setDuration(0);
        setDisplayTime(0);
        setDrift(null);
        setMediaError('');
    }, [mediaKey]);

    // HTML5 video: WebM files directly, HLS through a lazily loaded hls.js.
    useEffect(() => {
        if (!media || media.type === 'youtube') return undefined;
        const video = videoRef.current;
        let hls = null;
        let cancelled = false;
        const nativeHls = video.canPlayType('application/vnd.apple.mpegurl') !== '';
        if (media.type === 'hls' && !nativeHls) {
            import('hls.js').then(({ default: Hls }) => {
                if (cancelled) return;
                if (!Hls.isSupported()) {
                    setMediaError('This browser cannot play HLS streams.');
                    return;
                }
                hls = new Hls({ capLevelToPlayerSize: true });
                hls.on(Hls.Events.ERROR, (_, data) => {
                    if (data.fatal) setMediaError('The stream could not be loaded.');
                });
                hls.loadSource(media.url);
                hls.attachMedia(video);
            }).catch(() => setMediaError('The stream player could not be loaded.'));
        } else {
            video.src = media.url;
        }
        const onMetadata = () => setDuration(video.duration);
        const onError = () => setMediaError('This video could not be loaded in your browser.');
        video.addEventListener('loadedmetadata', onMetadata);
        video.addEventListener('error', onError);
        const adapter = createVideoAdapter(video);
        adapter.setMuted(mutedRef.current);
        playerRef.current = adapter;
        tickRef.current();
        return () => {
            cancelled = true;
            playerRef.current = null;
            video.removeEventListener('loadedmetadata', onMetadata);
            video.removeEventListener('error', onError);
            hls?.destroy();
            video.removeAttribute('src');
            video.load();
        };
        // media is derived from mediaKey; reloading on other changes would restart playback.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mediaKey]);

    // YouTube: privacy-enhanced embed with native controls off, driven by our sync loop.
    useEffect(() => {
        if (media?.type !== 'youtube') return undefined;
        const container = youtubeHostRef.current;
        const mount = document.createElement('div');
        container.appendChild(mount);
        let cancelled = false;
        let player = null;
        loadYouTubeApi().then((YT) => {
            if (cancelled) return;
            player = new YT.Player(mount, {
                host: 'https://www.youtube-nocookie.com',
                videoId: media.videoId,
                width: '100%',
                height: '100%',
                playerVars: { controls: 0, disablekb: 1, rel: 0, playsinline: 1, iv_load_policy: 3, fs: 0, origin: window.location.origin },
                events: {
                    onReady: () => {
                        if (cancelled) return;
                        const adapter = createYouTubeAdapter(player);
                        adapter.setMuted(mutedRef.current);
                        playerRef.current = adapter;
                        tickRef.current();
                    },
                    onError: () => setMediaError('This YouTube video can’t be embedded. Try another link.'),
                },
            });
        }).catch(() => setMediaError('The YouTube player could not be loaded. Check your connection.'));
        return () => {
            cancelled = true;
            playerRef.current = null;
            player?.destroy();
            container.replaceChildren();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mediaKey]);

    // The sync loop: converge the local player on the room's server-stamped state.
    useEffect(() => {
        tickRef.current = () => {
            const current = stateRef.current;
            const player = playerRef.current;
            if (!current?.source || !player) return;
            const total = player.getDuration();
            if (total > 0) setDuration(total);
            let target = expectedPosition(current, clockRef.current.now());
            const finished = total > 0 && target >= total - 0.25;
            if (finished) target = total;
            const actual = player.getTime();
            setDisplayTime(engaged && !current.paused && !finished ? actual : target);
            if (!engaged) return;

            // A new command from the host (play, pause, seek) is applied at once;
            // only automatic drift corrections are rate-limited by the cooldown.
            const freshCommand = appliedRevRef.current !== current.rev;
            appliedRevRef.current = current.rev;
            const now = Date.now();
            const canSeek = freshCommand || now - lastSeekRef.current > SEEK_COOLDOWN_MS;
            const seek = () => {
                player.seek(target);
                lastSeekRef.current = now;
            };

            if (current.paused || finished) {
                if (player.isPlaying()) player.pause();
                player.setRate(1);
                if (Math.abs(actual - target) > 0.5 && canSeek) seek();
                setDrift(null);
                return;
            }
            const correction = freshCommand && Math.abs(actual - target) > 0.3
                ? { type: 'seek' }
                : driftCorrection(actual - target, player);
            if (correction.type === 'seek') {
                if (canSeek) seek();
            } else {
                player.setRate(correction.rate);
            }
            if (!player.isPlaying()) {
                const attempt = player.play();
                attempt?.catch?.(() => setEngaged(false));
            }
            setDrift(actual - target);
        };
    }, [engaged]);

    useEffect(() => {
        tickRef.current();
        const timer = setInterval(() => tickRef.current(), TICK_MS);
        return () => clearInterval(timer);
    }, [engaged]);

    useEffect(() => { tickRef.current(); }, [state]);

    // Reactions: totals, floating bursts over the video, and the shared heatmap.
    useEffect(() => {
        function onMoments(data) {
            if (data.roomCode === code) setMoments({ bucketSeconds: data.bucketSeconds, counts: data.counts });
        }
        function onReactionBatch(batch) {
            if (batch.roomCode !== code) return;
            setReactionTotals((current) => ({
                ...current,
                ...Object.fromEntries(Object.entries(batch.counts).map(([emoji, count]) => [emoji, (current[emoji] || 0) + count])),
            }));
            const burst = Object.entries(batch.counts).flatMap(([emoji, count]) => (
                Array.from({ length: Math.min(count, 6) }, () => ({
                    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
                    emoji,
                    left: 8 + Math.random() * 84,
                    delay: Math.random() * 400,
                }))
            ));
            setFloaters((current) => [...current, ...burst].slice(-MAX_FLOATERS));
            const current = stateRef.current;
            if (current?.source) {
                setMoments((previous) => {
                    const bucket = Math.floor(expectedPosition(current, clockRef.current.now()) / previous.bucketSeconds);
                    const added = Object.values(batch.counts).reduce((sum, count) => sum + count, 0);
                    return { ...previous, counts: { ...previous.counts, [bucket]: (previous.counts[bucket] || 0) + added } };
                });
            }
        }
        socket.on('moments', onMoments);
        socket.on('reaction-batch', onReactionBatch);
        return () => {
            socket.off('moments', onMoments);
            socket.off('reaction-batch', onReactionBatch);
        };
    }, [code]);

    // Auto-hide the controls while playing; any pointer movement brings them back.
    const wake = useCallback(() => {
        setIdle(false);
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = setTimeout(() => setIdle(true), IDLE_MS);
    }, []);
    useEffect(() => () => clearTimeout(idleTimerRef.current), []);

    useEffect(() => {
        const onChange = () => setFullscreen(document.fullscreenElement === stageRef.current);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);

    const removeFloater = useCallback((id) => {
        setFloaters((current) => current.filter((floater) => floater.id !== id));
    }, []);

    const control = useCallback((action, extra = {}) => {
        socket.emit('playback-control', { roomCode: code, action, ...extra });
    }, [code]);

    const clamp = useCallback((position) => Math.max(0, Math.min(position, duration || position)), [duration]);

    const seekTo = useCallback((position) => {
        const target = clamp(position);
        setPendingSeek({ position: target, rev: stateRef.current?.rev ?? 0 });
        setDisplayTime(target);
        playerRef.current?.seek(target); // optimistic: the host sees it move instantly
        lastSeekRef.current = Date.now();
        control('seek', { position: target });
    }, [clamp, control]);

    // Commit on the native `change` event: it fires once when a drag ends
    // (wherever the pointer is released) and once per arrow-key press.
    useEffect(() => {
        const input = scrubberRef.current;
        if (!input) return undefined;
        const onCommit = () => {
            setScrub(null);
            seekTo(Number(input.value));
        };
        input.addEventListener('change', onCommit);
        return () => input.removeEventListener('change', onCommit);
    }, [seekTo, mediaKey]);

    function currentPosition() {
        return playerRef.current?.getTime() ?? expectedPosition(state, clock.now());
    }

    function togglePlay() {
        if (!isHost || !state?.source) return;
        setEngaged(true);
        control(state.paused ? 'play' : 'pause', { position: clamp(currentPosition()) });
    }

    const closePicker = useCallback(() => setPickerOpen(false), []);

    function load(source) {
        setEngaged(true);
        setPickerOpen(false);
        control('load', { source });
    }

    function toggleFullscreen() {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void stageRef.current?.requestFullscreen?.();
    }

    const bars = momentBars(moments.counts, moments.bucketSeconds, duration);
    const peak = bars.find((bar) => bar.isPeak && bar.count >= 3);
    const shownTime = scrub ?? pendingSeek?.position ?? displayTime;
    const progress = duration ? (Math.min(shownTime, duration) / duration) * 100 : 0;
    const playing = Boolean(state?.source) && !state.paused;
    const syncLabel = drift === null ? null
        : Math.abs(drift) < 0.25 ? `In sync · ${Math.round(Math.abs(drift) * 1000)} ms` : 'Catching up…';
    const hideChrome = playing && engaged && idle && !pickerOpen;
    const remoteLabel = isHost ? 'You have the remote' : host ? `${host} has the remote` : 'Waiting for a host';

    return (
        <section className={styles.party} aria-label="Watch party">
            <div
                ref={stageRef}
                className={`${styles.stage} ${hideChrome ? styles.idle : ''}`}
                onPointerMove={wake}
                onPointerDown={wake}
            >
                {media?.type === 'youtube' ? (
                    <div ref={youtubeHostRef} className={styles.youtube} />
                ) : media ? (
                    <video ref={videoRef} className={styles.video} playsInline preload="auto" poster={media.poster} />
                ) : (
                    <div className={styles.empty}>
                        <Clapperboard size={40} strokeWidth={1.5} aria-hidden="true" />
                        <strong>{isHost ? 'Pick tonight’s watch' : 'Nothing playing yet'}</strong>
                        <span>{isHost ? 'You have the remote. Paste any YouTube link or choose an open film.' : `${host || 'The host'} has the remote and is picking something.`}</span>
                        {isHost && (
                            <button type="button" className={styles.primaryButton} onClick={() => setPickerOpen(true)}>
                                <Clapperboard size={16} aria-hidden="true" /> Choose a video
                            </button>
                        )}
                    </div>
                )}

                {/* Shields the YouTube iframe so clicks can't desync it; click toggles play for the host. */}
                {media && engaged && <div className={styles.clickShield} onClick={togglePlay} onDoubleClick={toggleFullscreen} aria-hidden="true" />}

                <div className={styles.floaters} aria-hidden="true">
                    {floaters.map((floater) => (
                        <span
                            key={floater.id}
                            className={styles.floater}
                            style={{ left: `${floater.left}%`, animationDelay: `${floater.delay}ms` }}
                            onAnimationEnd={() => removeFloater(floater.id)}
                        >
                            {floater.emoji}
                        </span>
                    ))}
                </div>

                {media && (
                    <div className={styles.topBar}>
                        <span className={styles.chip}><Tv size={14} aria-hidden="true" /> {remoteLabel}</span>
                        {syncLabel && (
                            <span className={`${styles.chip} ${styles.syncChip}`} title={clock.roundTrip !== null ? `Clock round trip ${clock.roundTrip} ms` : undefined}>
                                <span className={styles.syncDot} aria-hidden="true" /> {syncLabel}
                            </span>
                        )}
                    </div>
                )}

                {media && !engaged && (
                    <button type="button" className={styles.joinOverlay} onClick={() => { setEngaged(true); wake(); }}>
                        <span className={styles.bigPlay} aria-hidden="true"><Play size={30} fill="currentColor" /></span>
                        <strong>Join the watch party</strong>
                        <span>You’ll jump to wherever the room is</span>
                    </button>
                )}

                {media && engaged && state.paused && isHost && (
                    <button type="button" className={styles.centerPlay} onClick={togglePlay} aria-label="Play for everyone">
                        <Play size={30} fill="currentColor" />
                    </button>
                )}

                {mediaError && <div className={styles.mediaError} role="alert">{mediaError}</div>}

                {media && (
                    <div className={styles.controls}>
                        <div className={styles.timeline}>
                            <div className={styles.heatmap} aria-hidden="true">
                                {bars.map((bar) => (
                                    <span
                                        key={bar.bucket}
                                        className={`${styles.heatBar} ${bar.isPeak ? styles.heatPeak : ''}`}
                                        style={{ left: `${bar.left}%`, width: `${bar.width}%`, height: `${25 + bar.intensity * 75}%` }}
                                    />
                                ))}
                            </div>
                            <input
                                ref={scrubberRef}
                                type="range"
                                className={styles.scrubber}
                                min={0}
                                max={duration || 1}
                                step={0.1}
                                value={Math.min(shownTime, duration || 1)}
                                disabled={!isHost || !duration}
                                onChange={(event) => setScrub(Number(event.target.value))}
                                aria-label="Playback position"
                                aria-valuetext={`${formatTime(shownTime)} of ${formatTime(duration)}`}
                                style={{ '--progress': `${progress}%` }}
                            />
                        </div>
                        <div className={styles.buttons}>
                            <button
                                type="button"
                                className={styles.controlButton}
                                onClick={togglePlay}
                                disabled={!isHost}
                                aria-label={state.paused ? 'Play for everyone' : 'Pause for everyone'}
                                title={isHost ? undefined : `Only ${host || 'the host'} can control playback`}
                            >
                                {state.paused ? <Play size={20} fill="currentColor" /> : <Pause size={20} fill="currentColor" />}
                            </button>
                            {isHost && (
                                <>
                                    <button type="button" className={styles.controlButton} onClick={() => seekTo(currentPosition() - 10)} aria-label="Back 10 seconds"><RotateCcw size={18} /></button>
                                    <button type="button" className={styles.controlButton} onClick={() => seekTo(currentPosition() + 10)} aria-label="Forward 10 seconds"><RotateCw size={18} /></button>
                                </>
                            )}
                            <span className={styles.time}>{formatTime(shownTime)} <span>/ {formatTime(duration)}</span></span>
                            <span className={styles.spacer} />
                            {peak && (
                                <button type="button" className={styles.peakButton} disabled={!isHost} onClick={() => seekTo(peak.start)} title={isHost ? 'Jump everyone to the most-reacted moment' : 'The most-reacted moment so far'}>
                                    <Flame size={15} aria-hidden="true" /> Peak {formatTime(peak.start)}
                                </button>
                            )}
                            {isHost && (
                                <button type="button" className={styles.changeButton} onClick={() => setPickerOpen(true)}>
                                    <Clapperboard size={15} aria-hidden="true" /> Change video
                                </button>
                            )}
                            <button type="button" className={styles.controlButton} onClick={() => setMuted((value) => !value)} aria-label={muted ? 'Unmute' : 'Mute'}>
                                {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
                            </button>
                            <button type="button" className={styles.controlButton} onClick={toggleFullscreen} aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}>
                                {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
                            </button>
                        </div>
                    </div>
                )}
            </div>

            <div className={styles.below}>
                <div className={styles.nowPlaying}>
                    <span className={styles.eyebrow}>{media ? 'Now playing' : 'Up next'}</span>
                    <strong className={styles.title}>{media ? media.title : 'Nothing yet'}</strong>
                    {media?.year && <span className={styles.credit}>{media.year} · © Blender Foundation · {media.license}{media.badge ? ` · ${media.badge}` : ''}</span>}
                </div>
                <div className={styles.reactions} aria-label="Reactions">
                    {REACTIONS.map((reaction) => (
                        <button
                            key={reaction}
                            className={styles.reactionButton}
                            type="button"
                            aria-label={`Send ${reaction} reaction`}
                            onClick={() => socket.emit('reaction', { roomCode: code, reaction })}
                        >
                            <span aria-hidden="true">{reaction}</span>
                            {reactionTotals[reaction] > 0 && <span className={styles.reactionCount}>{reactionTotals[reaction]}</span>}
                        </button>
                    ))}
                </div>
            </div>

            {pickerOpen && (
                <VideoPicker
                    onClose={closePicker}
                    onLibrary={(id) => load({ kind: 'library', id })}
                    onYouTube={(id) => load({ kind: 'youtube', id })}
                />
            )}
        </section>
    );
}
