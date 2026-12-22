import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ArrowRight, EyeOff, Flame, KeyRound, Link2, Play, Send, ShieldCheck, Sparkles, Timer, Tv, Zap,
} from 'lucide-react';
import { WATCH_LIBRARY } from '../../watch/library';
import { Mascot } from '../Mascot/Mascot';
import { FakeFilm } from './FakeFilm';
import styles from './Home.module.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const DEMO_CHAT = [
    ['NebulaWhisper', '#5b9bff', 'okay the dragon is TOO cute'],
    ['SilverWolf', '#3fd463', 'wait wait rewind that'],
    ['LunarEcho', '#c77dff', 'host pls 10 seconds back 🙏'],
    ['QuantumPioneer', '#ff8a3d', 'done. watch her face'],
    ['NebulaWhisper', '#5b9bff', 'I am not crying you are'],
    ['CobaltStorm', '#ffd23f', 'who picked this, iconic'],
    ['SilverWolf', '#3fd463', 'the ending is going to wreck us'],
];
const DEMO_EMOJI = ['🔥', '😭', '❤️', '😂', '👏'];

const STEPS = [
    { icon: KeyRound, title: 'Grab a room', text: 'One click gets you a private 12-character code, and the remote.' },
    { icon: Send, title: 'Share the code', text: 'Drop it in the group chat. Whoever has it can walk in. No sign-up.' },
    { icon: Play, title: 'Press play', text: 'Everyone sees the same frame at the same time. React, chat, argue about the ending.' },
];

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

// A looping, purely decorative "room" so visitors see the product in two seconds.
function LiveDemo() {
    const [tick, setTick] = useState(4);
    useEffect(() => {
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
        const timer = window.setInterval(() => setTick((value) => value + 1), 2200);
        return () => window.clearInterval(timer);
    }, []);
    const visible = Array.from({ length: 4 }, (_, index) => {
        const n = tick - 3 + index;
        return { n, message: DEMO_CHAT[((n % DEMO_CHAT.length) + DEMO_CHAT.length) % DEMO_CHAT.length] };
    });
    const progress = 38 + ((tick * 3) % 30);

    return (
        <div className={styles.demo} aria-hidden="true">
            <div className={styles.demoStage}>
                <FakeFilm />
                <div className={styles.demoTop}>
                    <span className={styles.demoChip}><Tv size={12} /> QuantumPioneer has the remote</span>
                    <span className={`${styles.demoChip} ${styles.demoSync}`}><span className={styles.dot} /> In sync · 38 ms</span>
                </div>
                <span key={tick} className={styles.demoEmoji} style={{ left: `${20 + ((tick * 17) % 60)}%` }}>{DEMO_EMOJI[tick % DEMO_EMOJI.length]}</span>
                <div className={styles.demoBar}>
                    <span className={styles.demoPlay}><Play size={12} fill="currentColor" /></span>
                    <span className={styles.demoTrack}>
                        {[10, 22, 14, 48, 100, 36, 18, 60, 26].map((height, index) => (
                            <span key={index} className={styles.demoHeat} style={{ left: `${6 + index * 10.5}%`, height: `${height}%` }} />
                        ))}
                        <span className={styles.demoProgress} style={{ width: `${progress}%` }} />
                    </span>
                </div>
            </div>
            <div className={styles.demoChat}>
                <span className={styles.demoChatHead}>Chat · 5 watching</span>
                {visible.map(({ n, message: [name, color, text] }) => (
                    <p key={n} className={styles.demoMessage}><strong style={{ color }}>{name}</strong> {text}</p>
                ))}
            </div>
            <span className={styles.demoTicket}><KeyRound size={13} /> a1b2 c3d4 e5f6</span>
            <Mascot size={96} className={styles.demoMascot} />
        </div>
    );
}

export function Home() {
    const summary = useLiveSummary();
    const live = summary && summary.liveRooms > 0
        ? `${summary.liveRooms} ${summary.liveRooms === 1 ? 'room' : 'rooms'} live · ${summary.peopleOnline} watching`
        : 'Free · no sign-up · open source';

    return (
        <main className={styles.page}>
            <nav className={styles.nav} aria-label="Main">
                <Link to="/" className={styles.brand}><Mascot size={34} className={styles.navMascot} /> Anon</Link>
                <div className={styles.navLinks}>
                    <a href="#how">How it works</a>
                    <a href="#lineup">Lineup</a>
                </div>
                <div className={styles.navActions}>
                    <Link to="/join" className={styles.ghostButton}>I have a code</Link>
                    <Link to="/create" className={styles.whiteButton}>Start a party</Link>
                </div>
            </nav>

            <header className={styles.hero}>
                <div className={styles.heroCopy}>
                    <span className={styles.livePill} aria-live="polite"><span className={styles.liveDot} aria-hidden="true" />{live}</span>
                    <h1>
                        Movie night,<br />
                        <span className={styles.marker}>minus the names.</span>
                    </h1>
                    <p className={styles.lede}>
                        Spin up a room, share a code, and watch anything in <strong>perfect sync</strong> with whoever shows up.
                        No accounts, no profiles, and no trace once the room empties.
                    </p>
                    <div className={styles.heroActions}>
                        <Link to="/create" className={styles.bigButton}>Start a watch party <ArrowRight size={18} aria-hidden="true" /></Link>
                        <Link to="/join" className={styles.textLink}>Got a code? Jump in</Link>
                    </div>
                    <ul className={styles.trust}>
                        <li><ShieldCheck size={16} aria-hidden="true" /> No sign-up</li>
                        <li><Zap size={16} aria-hidden="true" /> Synced to ~40 ms</li>
                        <li><EyeOff size={16} aria-hidden="true" /> Chats never logged</li>
                        <li><Timer size={16} aria-hidden="true" /> Rooms self-destruct</li>
                    </ul>
                </div>
                <LiveDemo />
            </header>

            <section id="how" className={styles.section} aria-labelledby="how-heading">
                <h2 id="how-heading" className={styles.sectionTitle}>Three steps. Zero accounts.</h2>
                <ol className={styles.steps}>
                    {STEPS.map((step, index) => {
                        const StepIcon = step.icon;
                        return (
                            <li key={step.title} className={styles.step}>
                                <span className={styles.stepNumber}>0{index + 1}</span>
                                <StepIcon size={22} className={styles.stepIcon} aria-hidden="true" />
                                <h3>{step.title}</h3>
                                <p>{step.text}</p>
                            </li>
                        );
                    })}
                </ol>
            </section>

            <section className={styles.section} aria-labelledby="features-heading">
                <h2 id="features-heading" className={styles.sectionTitle}>Built for the good parts of movie night</h2>
                <div className={styles.features}>
                    <article className={`${styles.feature} ${styles.featureWide}`} style={{ '--accent': 'var(--blue)' }}>
                        <span className={styles.featureIcon}><Tv size={20} /></span>
                        <h3>One remote. Everyone in sync.</h3>
                        <p>The host plays, pauses and scrubs for the whole room. Every viewer computes the same position from a shared server clock, then quietly nudges playback speed to stay locked in.</p>
                        <div className={styles.syncViz} aria-hidden="true">
                            {['You', 'SilverWolf', 'LunarEcho'].map((name, index) => (
                                <div key={name} className={styles.syncRow}>
                                    <span>{name}</span>
                                    <span className={styles.syncTrack}><span style={{ width: `${62 + index * 0.4}%` }} /></span>
                                    <em>{['0 ms', '+18 ms', '−24 ms'][index]}</em>
                                </div>
                            ))}
                        </div>
                    </article>

                    <article className={styles.feature} style={{ '--accent': 'var(--red)' }}>
                        <span className={styles.featureIcon}><Link2 size={20} /></span>
                        <h3>Anything on YouTube</h3>
                        <p>Paste a link, it plays for everyone. Or pick a free open film from the lineup.</p>
                    </article>

                    <article className={styles.feature} style={{ '--accent': 'var(--orange)' }}>
                        <span className={styles.featureIcon}><Flame size={20} /></span>
                        <h3>Reactions that remember</h3>
                        <p>Every reaction is pinned to the second it happened. The timeline lights up, and the host can jump to the peak.</p>
                        <div className={styles.heatViz} aria-hidden="true">
                            {[14, 22, 12, 34, 20, 52, 100, 58, 28, 18, 40, 14, 24].map((height, index) => (
                                <span key={index} style={{ height: `${height}%` }} className={height === 100 ? styles.heatPeak : undefined} />
                            ))}
                        </div>
                    </article>

                    <article className={styles.feature} style={{ '--accent': 'var(--green)' }}>
                        <span className={styles.featureIcon}><ShieldCheck size={20} /></span>
                        <h3>Nobody knows it’s you</h3>
                        <p>You get a random alias at the door. Phone numbers and emails are masked, and toxic messages are blocked before anyone sees them.</p>
                        <div className={styles.aliases} aria-hidden="true">
                            {['SilverWolf', 'LunarEcho', 'CobaltStorm', 'JadeTiger'].map((alias) => <span key={alias}>{alias}</span>)}
                        </div>
                    </article>
                </div>
            </section>

            <section id="lineup" className={styles.section} aria-labelledby="lineup-heading">
                <h2 id="lineup-heading" className={styles.sectionTitle}>Tonight’s lineup on <span className={styles.accentWord}>Anon</span></h2>
                <div className={styles.posters}>
                    {WATCH_LIBRARY.map((film) => (
                        <Link key={film.id} to="/create" className={styles.film}>
                            <span className={styles.poster} style={{ backgroundImage: `url("${film.poster}")` }}>
                                {film.badge && <span className={styles.posterBadge}>{film.badge}</span>}
                                <span className={styles.posterPlay}><Play size={16} fill="currentColor" /></span>
                            </span>
                            <strong>{film.title}</strong>
                            <span>{film.year} · {film.length}</span>
                        </Link>
                    ))}
                </div>
                <p className={styles.footnote}>Free Blender open movies (Creative Commons), or paste any YouTube link.</p>
            </section>

            <section className={styles.finale}>
                <Mascot size={110} className={styles.finaleMascot} />
                <div>
                    <h2>Your couch is wherever the code is.</h2>
                    <p>Rooms are free, take two seconds to open, and disappear ten minutes after the last person leaves.</p>
                </div>
                <Link to="/create" className={styles.bigButtonDark}><Sparkles size={18} aria-hidden="true" /> Start a watch party</Link>
            </section>

            <footer className={styles.footer}>
                <span>Anon · anonymous watch parties</span>
                <span>React · Socket.IO · Redis · FastAPI</span>
            </footer>
        </main>
    );
}
