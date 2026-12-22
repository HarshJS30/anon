import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FaMapPin, FaPlus, FaSearch, FaRss } from 'react-icons/fa';
import icon from '../../assets/transfrly-round.ico';
import { isValidRoomCode, normalizeRoomCode } from '../../utils/roomCode';
import { PageHeader } from '../PageHeader/PageHeader';
import styles from './Home.module.css';

const rooms = [
    {
        group: 'live', time: 'Started recently', title: 'Late night word games',
        aliases: ['Mica', 'Orbit', 'Clover'], topic: 'A relaxed room for quick games and good company',
        status: 'Live', thumbnail: '🎲', tone: 'violet',
    },
    {
        group: 'live', time: 'Live now', title: 'Small wins of the week',
        aliases: ['Juniper', 'Sol', 'Pebble'], topic: 'Share one thing that went well this week',
        status: 'Full', thumbnail: '🌱', tone: 'green',
    },
    {
        group: 'soon', time: 'Starting soon', title: 'A quiet co-working room',
        aliases: ['Fern', 'Mica'], topic: 'Bring a task and work alongside the group',
        status: 'Soon', thumbnail: '☕', tone: 'amber',
    },
    {
        group: 'later', time: 'Later today', title: 'Songs we keep coming back to',
        aliases: ['Orbit', 'Clover', 'Juniper'], topic: 'Trade a song and the story behind it',
        status: 'Later', thumbnail: '🎧', tone: 'blue',
    },
];

const groups = [
    { id: 'live', title: 'Live now', subtitle: 'Happening now' },
    { id: 'soon', title: 'Starting soon', subtitle: 'Coming up' },
    { id: 'later', title: 'Later', subtitle: 'More to explore' },
];

const avatarColors = ['#e9d5ff', '#dbeafe', '#dcfce7', '#ffedd5', '#fce7f3'];

function initials(alias) {
    return alias.slice(0, 1).toUpperCase();
}

function AvatarStack({ aliases, label }) {
    return (
        <span className={styles.avatarStack} role="img" aria-label={label}>
            {aliases.map((alias, index) => (
                <span
                    className={styles.avatar}
                    key={`${alias}-${index}`}
                    style={{ backgroundColor: avatarColors[(alias.length + index) % avatarColors.length] }}
                    aria-hidden="true"
                >
                    {initials(alias)}
                </span>
            ))}
            <span className={styles.avatarMore} aria-hidden="true">+N</span>
        </span>
    );
}

function RoomCard({ room }) {
    const statusClass = room.status === 'Live' ? styles.statusLive
        : room.status === 'Full' ? styles.statusFull : styles.statusUpcoming;
    return (
        <article className={styles.roomCard}>
            <div className={styles.roomInfo}>
                <span className={styles.roomTime}>{room.time}</span>
                <h3>{room.title}</h3>
                <div className={styles.hostLine}>
                    <AvatarStack aliases={room.aliases.slice(0, 2)} label="Generated example avatars" />
                    <span>By {room.aliases.join(', ')}</span>
                </div>
                <p className={styles.topic}><FaMapPin aria-hidden="true" />{room.topic}</p>
                <div className={styles.roomFooter}>
                    <span className={`${styles.statusPill} ${statusClass}`}>{room.status}</span>
                    <AvatarStack aliases={room.aliases} label="Generated example attendee avatars" />
                </div>
            </div>
            <div className={`${styles.thumbnail} ${styles[`thumbnail${room.tone}`]}`} aria-hidden="true">
                <span>{room.thumbnail}</span>
            </div>
        </article>
    );
}

export function Home() {
    const navigate = useNavigate();
    const [filter, setFilter] = useState('all');
    const [roomCode, setRoomCode] = useState('');
    const [codeError, setCodeError] = useState('');
    const [summary, setSummary] = useState(null);
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    useEffect(() => {
        let disposed = false;
        const loadSummary = async () => {
            try {
                const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3000'}/api/rooms/summary`);
                if (!response.ok) throw new Error('Room summary unavailable');
                const data = await response.json();
                if (!disposed) setSummary(data);
            } catch {
                if (!disposed) setSummary(null);
            }
        };
        loadSummary();
        const refreshId = window.setInterval(loadSummary, 15000);
        return () => {
            disposed = true;
            window.clearInterval(refreshId);
        };
    }, []);

    function joinRoom(event) {
        event.preventDefault();
        const normalizedCode = normalizeRoomCode(roomCode);
        if (!isValidRoomCode(normalizedCode)) {
            setCodeError('Enter a valid 12-character room code.');
            return;
        }
        setCodeError('');
        navigate(`/room/${normalizedCode}`);
    }

    const visibleGroups = groups.filter((group) => {
        if (filter === 'all') return true;
        if (filter === 'live') return group.id === 'live';
        return group.id !== 'live';
    }).map((group) => ({ ...group, rooms: rooms.filter((room) => room.group === group.id && `${room.title} ${room.topic} ${room.aliases.join(' ')}`.toLowerCase().includes(searchQuery.toLowerCase())) })).filter((group) => group.rooms.length);

    return (
        <main className={styles.page}>
            <PageHeader actions={<><button className={styles.createButton} type="button" onClick={() => navigate('/create')}><FaPlus aria-hidden="true" /> <span>Create room</span></button><button className={styles.headerIconButton} type="button" aria-label="Show live rooms" onClick={() => setFilter(filter === 'live' ? 'all' : 'live')}><FaRss aria-hidden="true" /></button><button className={styles.headerIconButton} type="button" aria-label={searchOpen ? 'Close search' : 'Search rooms'} aria-expanded={searchOpen} onClick={() => { setSearchOpen(!searchOpen); setSearchQuery(''); }}><FaSearch aria-hidden="true" /></button></>} aside={<span className={styles.headerTag}>No accounts needed</span>} />
            <div className={styles.layout}>
                <section className={styles.feed} aria-labelledby="rooms-heading">
                    <header className={styles.feedHeader}>
                        <div>
                            <h1 id="rooms-heading">Rooms</h1>
                            <p>Find a room, then join with its private code.</p>
                        </div>
                    </header>

                    <div className={styles.filters} role="group" aria-label="Filter room examples">
                        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All rooms</button>
                        <button type="button" aria-pressed={filter === 'live'} onClick={() => setFilter('live')}>Live</button>
                        <button type="button" aria-pressed={filter === 'upcoming'} onClick={() => setFilter('upcoming')}>Upcoming</button>
                    </div>

                    {searchOpen && <label className={styles.searchBox}><span className={styles.visuallyHidden}>Search preview rooms</span><input autoFocus type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search room previews" /></label>}

                    <p className={styles.previewNote}>Example cards · private rooms are only open to people with the code.</p>

                    <div className={styles.timeline}>
                        {visibleGroups.map((group) => {
                            if (group.rooms.length === 0) return null;
                            return (
                                <section className={styles.timelineGroup} key={group.id} aria-labelledby={`group-${group.id}`}>
                                    <header className={styles.groupHeader}>
                                        <span className={styles.timelineDot} aria-hidden="true" />
                                        <h2 id={`group-${group.id}`}>{group.title}</h2>
                                        <span>{group.subtitle}</span>
                                    </header>
                                    <div className={styles.groupCards}>
                                        {group.rooms.map((room) => <RoomCard key={room.title} room={room} />)}
                                    </div>
                                </section>
                            );
                        })}
                    </div>
                </section>

                <aside className={styles.sidebar} aria-label="Join a private room">
                    <section className={styles.brandCard}>
                        <img className={styles.appIcon} src={icon} alt="" />
                        <h2>Anon</h2>
                        <p>Private, temporary rooms. No account needed.</p>
                        <form className={styles.joinForm} onSubmit={joinRoom} noValidate>
                            <label className={styles.visuallyHidden} htmlFor="home-room-code">Room code</label>
                            <input
                                id="home-room-code"
                                type="text"
                                inputMode="text"
                                autoCapitalize="none"
                                autoComplete="off"
                                maxLength={12}
                                placeholder="Enter room code"
                                value={roomCode}
                                onChange={(event) => {
                                    setRoomCode(event.target.value);
                                    setCodeError('');
                                }}
                                aria-invalid={Boolean(codeError)}
                                aria-describedby={codeError ? 'home-code-error' : undefined}
                            />
                            <button type="submit">Join with code</button>
                        </form>
                        {codeError && <p className={styles.formError} id="home-code-error" role="alert">{codeError}</p>}
                    </section>

                    <section className={styles.statsCard} aria-live="polite">
                        <h2>Live activity</h2>
                        <div className={styles.statsGrid}>
                            <div><span>Live rooms</span><strong>{summary ? summary.liveRooms : '—'}</strong></div>
                            <div><span>People online</span><strong>{summary ? summary.peopleOnline : '—'}</strong></div>
                        </div>
                        <p>Counts include private rooms. Codes and participant names stay private.</p>
                    </section>
                </aside>
            </div>
        </main>
    );
}
