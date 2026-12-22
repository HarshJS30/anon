import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styles from './WatchParty.module.css';
import { socket } from '../../socket';
import { WATCH_LIBRARY, resolveSource } from '../../watch/library';
import { driftCorrection, expectedPosition, formatTime, momentBars } from '../../watch/sync';
import { useServerClock } from '../../watch/useServerClock';
import { loadYouTubeApi, parseYouTubeId } from '../../watch/youtube';

const REACTIONS = ['❤️', '😂', '👏', '🔥', '👀'];
const TICK_MS = 500;
const SEEK_COOLDOWN_MS = 2000;
const MAX_FLOATERS = 24;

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
    const [mediaError, setMediaError] = useState('');
    const [pickerOpen, setPickerOpen] = useState(false);
    const [youtubeLink, setYoutubeLink] = useState('');
    const [linkError, setLinkError] = useState('');
    const [moments, setMoments] = useState({ bucketSeconds: 5, counts: {} });
    const [reactionTotals, setReactionTotals] = useState({});
    const [floaters, setFloaters] = useState([]);

    const videoRef = useRef(null);
    const youtubeHostRef = useRef(null);
    const playerRef = useRef(null);
    const stateRef = useRef(state);
    const clockRef = useRef(clock);
    const mutedRef = useRef(muted);
    const lastSeekRef = useRef(0);
    const previousMediaKeyRef = useRef(mediaKey);
    const tickRef = useRef(() => {});

    useEffect(() => { stateRef.current = state; }, [state]);
    useEffect(() => { clockRef.current = clock; }, [clock]);
    useEffect(() => {
        mutedRef.current = muted;
        playerRef.current?.setMuted(muted);
    }, [muted]);

    // A new title wipes the old reaction heatmap (the server clears it too).
    useEffect(() => {
        if (previousMediaKeyRef.current && previousMediaKeyRef.current !== mediaKey) {
            setMoments((current) => ({ ...current, counts: {} }));
        }
        previousMediaKeyRef.current = mediaKey;
        setDuration(0);
        setDisplayTime(0);
        setDrift(null);
        setMediaError('');
    }, [mediaKey]);

    // HTML5 video: WebM files directly, HLS through hls.js where MSE is available.
    useEffect(() => {
        if (!media || media.type === 'youtube') return undefined;
        const video = videoRef.current;
        let hls = null;
        let cancelled = false;
        const nativeHls = video.canPlayType('application/vnd.apple.mpegurl') !== '';
        if (media.type === 'hls' && !nativeHls) {
            // hls.js is ~500 kB, so it is only downloaded when an HLS title is chosen.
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

    // YouTube: privacy-enhanced embed with native controls off, driven by our own sync loop.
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
                playerVars: { controls: 0, disablekb: 1, rel: 0, playsinline: 1, iv_load_policy: 3, origin: window.location.origin },
                events: {
                    onReady: () => {
                        if (cancelled) return;
                        const adapter = createYouTubeAdapter(player);
                        adapter.setMuted(mutedRef.current);
                        playerRef.current = adapter;
                        tickRef.current();
                    },
                    onError: () => setMediaError('This YouTube video cannot be embedded. Try another link.'),
                },
            });
        }).catch(() => setMediaError('The YouTube player could not be loaded.'));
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

            const now = Date.now();
            const canSeek = now - lastSeekRef.current > SEEK_COOLDOWN_MS;
            if (current.paused || finished) {
                if (player.isPlaying()) player.pause();
                player.setRate(1);
                if (Math.abs(actual - target) > 0.5 && canSeek) {
                    player.seek(target);
                    lastSeekRef.current = now;
                }
                setDrift(null);
                return;
            }
            const correction = driftCorrection(actual - target, player);
            if (correction.type === 'seek') {
                if (canSeek) {
                    player.seek(target);
                    lastSeekRef.current = now;
                }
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
            setReactionTotals((current) => Object.fromEntries(REACTIONS.map((reaction) => [
                reaction, (current[reaction] || 0) + (batch.counts[reaction] || 0),
            ])));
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

    const removeFloater = useCallback((id) => {
        setFloaters((current) => current.filter((floater) => floater.id !== id));
    }, []);

    const control = useCallback((action, extra = {}) => {
        socket.emit('playback-control', { roomCode: code, action, ...extra });
    }, [code]);

    function currentPosition() {
        return playerRef.current?.getTime() ?? expectedPosition(state, clock.now());
    }

    function togglePlay() {
        setEngaged(true);
        const position = Math.min(Math.max(0, currentPosition()), duration || Infinity);
        control(state.paused ? 'play' : 'pause', { position });
    }

    function seekTo(position) {
        control('seek', { position: Math.max(0, Math.min(position, duration || position)) });
    }

    function loadLibrary(id) {
        setEngaged(true);
        setPickerOpen(false);
        control('load', { source: { kind: 'library', id } });
    }

    function loadYouTube(event) {
        event.preventDefault();
        const id = parseYouTubeId(youtubeLink);
        if (!id) {
            setLinkError('Paste a YouTube video link, like youtube.com/watch?v=…');
            return;
        }
        setLinkError('');
        setYoutubeLink('');
        setEngaged(true);
        setPickerOpen(false);
        control('load', { source: { kind: 'youtube', id } });
    }

    function commitScrub() {
        if (scrub === null) return;
        seekTo(scrub);
        setScrub(null);
    }

    const bars = momentBars(moments.counts, moments.bucketSeconds, duration);
    const peak = bars.find((bar) => bar.isPeak && bar.count >= 3);
    const shownTime = scrub ?? displayTime;
    const syncLabel = drift === null ? null
        : Math.abs(drift) < 0.25 ? `In sync · ${Math.round(Math.abs(drift) * 1000)} ms`
            : 'Catching up…';
    const showPicker = isHost && (pickerOpen || !media);

    return (
        <section className={styles.party} aria-label="Watch party">
            <div className={styles.stage}>
                {media?.type === 'youtube' ? (
                    <div ref={youtubeHostRef} className={styles.youtube} />
                ) : media ? (
                    <video ref={videoRef} className={styles.video} playsInline preload="auto" poster={media.poster} />
                ) : (
                    <div className={styles.empty}>
                        <span className={styles.emptyIcon} aria-hidden="true">🍿</span>
                        <strong>{isHost ? 'Pick something to watch' : 'Nothing playing yet'}</strong>
                        <span>{isHost ? 'You have the remote. Choose a film below or paste a YouTube link.' : `${host || 'The host'} has the remote and will pick something soon.`}</span>
                    </div>
                )}

                {media && !engaged && (
                    <button type="button" className={styles.joinOverlay} onClick={() => setEngaged(true)}>
                        <span className={styles.joinPlay} aria-hidden="true">▶</span>
                        <strong>Join the watch party</strong>
                        <span>Playback stays in sync with everyone in the room</span>
                    </button>
                )}

                {mediaError && <div className={styles.mediaError} role="alert">{mediaError}</div>}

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
            </div>

            {media && (
                <div className={styles.controls}>
                    <button
                        type="button"
                        className={styles.playButton}
                        onClick={togglePlay}
                        disabled={!isHost}
                        aria-label={state.paused ? 'Play for everyone' : 'Pause for everyone'}
                        title={isHost ? undefined : `Only ${host || 'the host'} can control playback`}
                    >
                        {state.paused ? '▶' : '❚❚'}
                    </button>
                    <div className={styles.timeline}>
                        <div className={styles.heatmap} aria-hidden="true">
                            {bars.map((bar) => (
                                <span
                                    key={bar.bucket}
                                    className={`${styles.heatBar} ${bar.isPeak ? styles.heatPeak : ''}`}
                                    style={{ left: `${bar.left}%`, width: `${bar.width}%`, height: `${20 + bar.intensity * 80}%` }}
                                />
                            ))}
                        </div>
                        <input
                            type="range"
                            className={styles.scrubber}
                            min={0}
                            max={duration || 1}
                            step={0.1}
                            value={Math.min(shownTime, duration || 1)}
                            disabled={!isHost || !duration}
                            onChange={(event) => setScrub(Number(event.target.value))}
                            onPointerUp={commitScrub}
                            onKeyUp={commitScrub}
                            onBlur={commitScrub}
                            aria-label="Playback position"
                            style={{ '--progress': `${duration ? (Math.min(shownTime, duration) / duration) * 100 : 0}%` }}
                        />
                    </div>
                    <span className={styles.time}>{formatTime(shownTime)} / {formatTime(duration)}</span>
                    <button type="button" className={styles.iconButton} onClick={() => setMuted((value) => !value)} aria-label={muted ? 'Unmute' : 'Mute'}>
                        {muted ? '🔇' : '🔊'}
                    </button>
                </div>
            )}

            <div className={styles.meta}>
                <div className={styles.nowPlaying}>
                    <span className={styles.remote}>
                        📺 {isHost ? 'You have the remote' : host ? `${host} has the remote` : 'Waiting for a host'}
                    </span>
                    {media && (
                        <span className={styles.title}>
                            {media.title}
                            {media.year && <span className={styles.muted}> · {media.year} · © Blender Foundation, {media.license}</span>}
                            {media.badge && <span className={styles.badge}>{media.badge}</span>}
                        </span>
                    )}
                </div>
                <div className={styles.metaRight}>
                    {syncLabel && <span className={styles.sync} title={clock.roundTrip !== null ? `Clock round trip ${clock.roundTrip} ms` : undefined}>{syncLabel}</span>}
                    {peak && (
                        <button type="button" className={styles.peakButton} disabled={!isHost} onClick={() => seekTo(peak.start)} title={isHost ? 'Jump everyone to the most-reacted moment' : 'The most-reacted moment so far'}>
                            🔥 Peak at {formatTime(peak.start)}
                        </button>
                    )}
                    {isHost && media && (
                        <button type="button" className={styles.changeButton} onClick={() => setPickerOpen((open) => !open)}>
                            {pickerOpen ? 'Close' : 'Change'}
                        </button>
                    )}
                </div>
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
                        <span className={styles.reactionCount}>{reactionTotals[reaction] || 0}</span>
                    </button>
                ))}
                {media && <span className={styles.reactionHint}>Reactions are pinned to the moment they happen</span>}
            </div>

            {showPicker && (
                <div className={styles.picker}>
                    <div className={styles.library}>
                        {WATCH_LIBRARY.map((film) => (
                            <button key={film.id} type="button" className={styles.film} onClick={() => loadLibrary(film.id)}>
                                <span className={styles.poster} style={{ backgroundImage: `url("${film.poster}")` }}>
                                    <span className={styles.length}>{film.length}</span>
                                    {film.badge && <span className={styles.posterBadge}>{film.badge}</span>}
                                </span>
                                <strong>{film.title}</strong>
                                <span>{film.blurb}</span>
                            </button>
                        ))}
                    </div>
                    <form className={styles.youtubeForm} onSubmit={loadYouTube}>
                        <input
                            type="text"
                            value={youtubeLink}
                            onChange={(event) => setYoutubeLink(event.target.value)}
                            placeholder="…or paste a YouTube link"
                            aria-label="YouTube link"
                            className={styles.youtubeInput}
                        />
                        <button type="submit" className={styles.youtubeButton}>Watch together</button>
                    </form>
                    {linkError && <p className={styles.linkError} role="alert">{linkError}</p>}
                    <p className={styles.privacy}>YouTube videos load from youtube-nocookie.com, so YouTube can see each viewer&apos;s IP address.</p>
                </div>
            )}
        </section>
    );
}
