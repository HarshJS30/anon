import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import styles from './Room.module.css';
import { socket } from '../../socket';
import { PageHeader } from '../PageHeader/PageHeader';
import { WatchParty } from '../WatchParty/WatchParty';
import { Copy, LogOut, Users } from 'lucide-react';

const emptyPlayback = { state: null, host: null };
const ALIAS_COLORS = ['#5b9bff', '#3fd463', '#c77dff', '#ff8a3d', '#ffd23f', '#ff5c7a', '#2ed3c6'];

function aliasColor(alias) {
    let hash = 0;
    for (const char of alias) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return ALIAS_COLORS[hash % ALIAS_COLORS.length];
}

export function Room() {
    const { code } = useParams();
    const navigate = useNavigate();
    const [messages, setMessages] = useState([]);
    const [participants, setParticipants] = useState([]);
    const [inputMessage, setInputMessage] = useState('');
    const [error, setError] = useState('');
    const [username, setUsername] = useState('');
    const [viewerCount, setViewerCount] = useState(0);
    const [playback, setPlayback] = useState(emptyPlayback);
    const [slowModeNotice, setSlowModeNotice] = useState('');
    const [moderationNotice, setModerationNotice] = useState('');
    const messagesEndRef = useRef(null);

    function handleSubmit(event) {
        event.preventDefault();
        if (!inputMessage.trim()) return;
        setSlowModeNotice('');
        setModerationNotice('');
        socket.emit('message', { roomCode: code, msg: inputMessage });
        setInputMessage('');
    }

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    const visibleViewerCount = Math.max(viewerCount, participants.length);

    useEffect(() => {
        setMessages([]);
        setParticipants([]);
        setViewerCount(0);
        setPlayback(emptyPlayback);
        setError('');
        setSlowModeNotice('');
        setModerationNotice('');
        if (!socket.connected) socket.connect();
        socket.emit('join-room', { roomCode: code });

        socket.on('joined-room', (data) => setUsername(data.username));
        socket.on('previous-messages', (history) => setMessages((current) => {
            const byMessage = new Map([...history, ...current].map((message) => [
                `${message.timeStamp}:${message.username}:${message.text}`,
                message,
            ]));
            return [...byMessage.values()].sort((a, b) => a.timeStamp - b.timeStamp);
        }));
        socket.on('message', (message) => setMessages((current) => [...current, message]));
        socket.on('user-left', (data) => setMessages((current) => [
            ...current,
            { username: 'System', text: `${data.username} left the room` },
        ]));
        socket.on('error', (data) => setError(data.message));
        socket.on('total-participants', setParticipants);
        socket.on('viewer-count', setViewerCount);
        socket.on('playback-state', (data) => {
            if (data.roomCode === code) setPlayback({ state: data.state, host: data.host });
        });
        socket.on('slow-mode', ({ retryAfterMs }) => {
            const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
            setSlowModeNotice(`Slow mode: wait ${seconds} second${seconds === 1 ? '' : 's'} before sending again.`);
        });
        socket.on('message-rejected', ({ reason }) => {
            setModerationNotice(reason === 'toxicity'
                ? 'That message could not be sent.'
                : 'Message checking is temporarily unavailable.');
        });

        return () => {
            socket.off('message');
            socket.off('joined-room');
            socket.off('previous-messages');
            socket.off('user-left');
            socket.off('error');
            socket.off('total-participants');
            socket.off('viewer-count');
            socket.off('playback-state');
            socket.off('slow-mode');
            socket.off('message-rejected');
        };
    }, [code]);

    return (
        <main className={styles.page}>
            <PageHeader
                wide
                actions={<span className={styles.liveTag}><span className={styles.liveDot} aria-hidden="true" />Live · {visibleViewerCount} watching</span>}
                aside={<button className={styles.leaveButton} type="button" onClick={() => { socket.disconnect(); navigate('/'); }}><LogOut size={15} aria-hidden="true" /> Leave</button>}
            />
            <div className={styles.layout}>
                <div className={styles.mainCol}>
                    <WatchParty key={code} code={code} username={username} playback={playback} />
                    <div className={styles.infoRow}>
                        <section className={styles.peopleCard} aria-labelledby="people-heading">
                            <div className={styles.cardHead}>
                                <h2 id="people-heading"><Users size={17} aria-hidden="true" /> People here</h2>
                                <span>{visibleViewerCount} online</span>
                            </div>
                            <div className={styles.participants}>
                                {participants.map((user) => (
                                    <div key={user} className={styles.participant}>
                                        <span className={styles.avatar} style={{ background: aliasColor(user) }} aria-hidden="true">{user.slice(0, 1).toUpperCase()}</span>
                                        <span className={styles.participantName}>
                                            {user}
                                            {user === username && <span className={styles.you}> · you</span>}
                                            {user === playback.host && <span className={styles.hostBadge} title="Has the remote">📺 remote</span>}
                                        </span>
                                        {playback.host === username && user !== username && (
                                            <button type="button" className={styles.giveRemote} onClick={() => socket.emit('transfer-host', { roomCode: code, alias: user })}>
                                                Give remote
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </section>
                        <section className={styles.codeCard}>
                            <span className={styles.codeBadge}>Invite</span>
                            <strong>{code.match(/.{1,4}/g)?.join(' ')}</strong>
                            <p>Only people with this code can join.</p>
                            <button type="button" className={styles.copyButton} onClick={() => navigator.clipboard?.writeText(code)}><Copy size={13} aria-hidden="true" /> Copy code</button>
                        </section>
                    </div>
                </div>

                <section className={styles.chat} aria-label="Room chat">
                    <header className={styles.chatHead}>
                        <div>
                            <h1>Chat</h1>
                            <span>{username ? <>You are <strong style={{ color: aliasColor(username) }}>{username}</strong></> : 'Joining…'}</span>
                        </div>
                    </header>
                    {error && <div className={styles.error} role="alert">{error}</div>}
                    <div className={styles.messages}>
                        {messages.length === 0 && <p className={styles.emptyChat}>No messages yet. Say hi 👋</p>}
                        {messages.map((message, index) => (
                            message.username === 'System' ? (
                                <div key={index} className={styles.systemMessage}>{message.text}</div>
                            ) : (
                                <div key={index} className={styles.message}>
                                    <span className={styles.messageUsername} style={{ color: aliasColor(message.username) }}>{message.username}</span>
                                    <span className={styles.messageText}>{message.text}</span>
                                </div>
                            )
                        ))}
                        <div ref={messagesEndRef} />
                    </div>
                    {slowModeNotice && <div className={styles.notice} role="status">{slowModeNotice}</div>}
                    {moderationNotice && <div className={styles.notice} role="status">{moderationNotice}</div>}
                    <form onSubmit={handleSubmit} className={styles.messageForm}>
                        <input
                            type="text"
                            value={inputMessage}
                            onChange={(event) => setInputMessage(event.target.value)}
                            placeholder="Say something…"
                            className={styles.inputbox}
                            aria-label="Message"
                            maxLength={2000}
                        />
                        <button type="submit" className={styles.sendButton}>Send</button>
                    </form>
                </section>
            </div>
        </main>
    );
}
