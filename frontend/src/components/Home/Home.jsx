import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Pause, Popcorn } from 'lucide-react';
import { isValidRoomCode, normalizeRoomCode } from '../../utils/roomCode';
import { WATCH_LIBRARY } from '../../watch/library';
import { Mascot } from '../Mascot/Mascot';
import { FakeFilm } from './FakeFilm';
import styles from './Home.module.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const facts = [
    ['Accounts', 'none'],
    ['Room codes', '12 hex chars'],
    ['Messages logged', 'never'],
    ['Empty rooms', 'gone in 10 min'],
    ['Playback clock', 'shared Redis'],
];

function Pill({ tone, children }) {
    return <span className={`${styles.pill} ${styles[tone]}`}>{children}</span>;
}

function useLiveSummary() {
    const [summary, setSummary] = useState(null);
    useEffect(() => {
        let disposed = false;
        async function load() {
            try {
                const response = await fetch(`${API_URL}/api/rooms/summary`);
                if (!response.ok) throw new Error('unavailable');
                const data = await response.json();
                if (!disposed) setSummary(data);
            } catch {
                if (!disposed) setSummary(null);
            }
        }
        load();
        const timer = window.setInterval(load, 15000);
        return () => {
            disposed = true;
            window.clearInterval(timer);
        };
    }, []);
    return summary;
}

function PlayerMock() {
    return (
        <div className={styles.playerMock} aria-hidden="true">
            <div className={styles.mockScreen}>
                <FakeFilm caption={false} />
                <span className={styles.mockFloat} style={{ left: '18%', animationDelay: '0s' }}>🔥</span>
                <span className={styles.mockFloat} style={{ left: '46%', animationDelay: '1.1s' }}>😂</span>
                <span className={styles.mockFloat} style={{ left: '72%', animationDelay: '2.2s' }}>❤️</span>
                <span className={styles.mockSync}>In sync · 38 ms</span>
            </div>
            <div className={styles.mockControls}>
                <span className={styles.mockPlay}><Pause size={12} fill="currentColor" /></span>
                <span className={styles.mockTrack}>
                    {[12, 30, 18, 64, 100, 40, 22, 54, 16].map((height, index) => (
                        <span key={index} className={styles.mockHeat} style={{ left: `${8 + index * 10}%`, height: `${height}%` }} />
                    ))}
                    <span className={styles.mockProgress} />
                </span>
                <span className={styles.mockTime}>6:12 / 14:48</span>
            </div>
        </div>
    );
}

export function Home() {
    const navigate = useNavigate();
    const summary = useLiveSummary();
    const [roomCode, setRoomCode] = useState('');
    const [codeError, setCodeError] = useState('');

    function joinRoom(event) {
        event.preventDefault();
        const code = normalizeRoomCode(roomCode);
        if (!isValidRoomCode(code)) {
            setCodeError('Enter the 12-character room code you were sent.');
            return;
        }
        navigate(`/room/${code}`);
    }

    return (
        <main className={styles.page}>
            <div className={styles.shell}>
                <aside className={styles.profile}>
                    <Mascot size={128} />
                    <h1 className={styles.name}>Anon</h1>
                    <p className={styles.intro}>
                        Watch <Pill tone="blue">movies</Pill> together, <Pill tone="red">chat <ArrowUpRight size={14} strokeWidth={2.5} aria-hidden="true" /></Pill> about
                        every scene, and stay <Pill tone="yellow">anonymous</Pill> the whole time.
                    </p>

                    <section className={styles.nowLive} aria-live="polite">
                        <div>
                            <span className={styles.label}>Live right now</span>
                            <strong>{summary ? `${summary.liveRooms} ${summary.liveRooms === 1 ? 'room' : 'rooms'}` : 'Rooms'}</strong>
                            <span className={styles.liveSub}>{summary ? `${summary.peopleOnline} people watching` : 'Counts load from the server'}</span>
                        </div>
                        <span className={styles.record} aria-hidden="true"><span><Popcorn size={18} /></span></span>
                    </section>

                    <form className={styles.joinForm} onSubmit={joinRoom} noValidate>
                        <label className={styles.label} htmlFor="home-room-code">Have a code?</label>
                        <div className={styles.joinRow}>
                            <input
                                id="home-room-code"
                                type="text"
                                autoCapitalize="none"
                                autoComplete="off"
                                spellCheck={false}
                                maxLength={12}
                                placeholder="a1b2c3d4e5f6"
                                value={roomCode}
                                onChange={(event) => { setRoomCode(event.target.value); setCodeError(''); }}
                                aria-invalid={Boolean(codeError)}
                                aria-describedby={codeError ? 'home-code-error' : undefined}
                            />
                            <button type="submit">Join</button>
                        </div>
                        {codeError && <p className={styles.formError} id="home-code-error" role="alert">{codeError}</p>}
                    </form>

                    <section className={styles.facts} aria-labelledby="facts-heading">
                        <h2 id="facts-heading" className={styles.label}>How it works</h2>
                        <dl>
                            {facts.map(([term, value]) => (
                                <div key={term}><dt>{term}</dt><dd>{value}</dd></div>
                            ))}
                        </dl>
                    </section>
                </aside>

                <section className={styles.board} aria-labelledby="board-heading">
                    <div className={styles.boardHead}>
                        <h2 id="board-heading" className={styles.label}>What&apos;s inside</h2>
                        <Link className={styles.ctaPill} to="/create">Start a watch party <ArrowRight size={15} aria-hidden="true" /></Link>
                    </div>

                    <div className={styles.bento}>
                        <article className={`${styles.card} ${styles.cardBlue} ${styles.cardWide}`}>
                            <div className={styles.cardTop}>
                                <span className={styles.badge}>Synced to ~40 ms</span>
                                <span className={styles.cardMeta}>host has the remote</span>
                            </div>
                            <h3>Watch party</h3>
                            <p>One remote, everyone in sync. Play, pause and seek for the whole room, from any server instance.</p>
                            <PlayerMock />
                        </article>

                        <article className={`${styles.card} ${styles.cardGreen}`}>
                            <div className={styles.cardTop}>
                                <span className={`${styles.badge} ${styles.badgeDark}`}>{WATCH_LIBRARY.length} open films</span>
                                <span className={styles.cardMeta}>CC licensed</span>
                            </div>
                            <h3>Movie night</h3>
                            <p>Blender open movies, ready to play.</p>
                            <div className={styles.posterStack} aria-hidden="true">
                                {WATCH_LIBRARY.slice(0, 3).map((film) => (
                                    <span key={film.id} style={{ backgroundImage: `url("${film.poster}")` }} />
                                ))}
                            </div>
                        </article>

                        <article className={`${styles.card} ${styles.cardPurple}`}>
                            <div className={styles.cardTop}>
                                <span className={`${styles.badge} ${styles.badgeLight}`}>Any link</span>
                                <span className={styles.cardMeta}>youtube-nocookie</span>
                            </div>
                            <h3>YouTube, together</h3>
                            <p>Paste a link and it plays for everyone.</p>
                            <div className={styles.linkMock} aria-hidden="true">
                                <span>youtube.com/watch?v=…</span>
                                <span className={styles.linkGo}>Watch together</span>
                            </div>
                        </article>

                        <article className={`${styles.card} ${styles.cardOrange}`}>
                            <div className={styles.cardTop}>
                                <span className={`${styles.badge} ${styles.badgeDark}`}>Live heatmap</span>
                            </div>
                            <h3>Reactions that remember</h3>
                            <p>Every 🔥 is pinned to the second it happened. Jump to the peak.</p>
                            <div className={styles.heatMock} aria-hidden="true">
                                {[18, 26, 14, 40, 22, 58, 100, 64, 30, 20, 44, 16].map((height, index) => (
                                    <span key={index} style={{ height: `${height}%` }} className={height === 100 ? styles.heatPeak : undefined} />
                                ))}
                            </div>
                        </article>

                        <article className={`${styles.card} ${styles.cardYellow}`}>
                            <div className={styles.cardTop}>
                                <span className={`${styles.badge} ${styles.badgeDark}`}>No accounts</span>
                            </div>
                            <h3>Private by design</h3>
                            <p>Random aliases, codes only you share, messages masked for PII and never logged.</p>
                        </article>
                    </div>

                    <section className={styles.lineup} aria-labelledby="lineup-heading">
                        <h2 id="lineup-heading">Tonight&apos;s lineup on <span>Anon</span></h2>
                        <div className={styles.posters}>
                            {WATCH_LIBRARY.map((film) => (
                                <Link key={film.id} to="/create" className={styles.film}>
                                    <span className={styles.poster} style={{ backgroundImage: `url("${film.poster}")` }}>
                                        {film.badge && <span className={styles.posterBadge}>{film.badge}</span>}
                                    </span>
                                    <strong>{film.title}</strong>
                                    <span>{film.year} · {film.length}</span>
                                </Link>
                            ))}
                        </div>
                    </section>
                </section>
            </div>
        </main>
    );
}
