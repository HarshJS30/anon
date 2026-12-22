import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import styles from './Room.module.css';
import { socket } from '../../socket';
import { PageHeader } from '../PageHeader/PageHeader';

const reactions = ['❤️', '😂', '👏', '🔥', '👀'];
const testStreamUrl = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

export function Room() {
    const { code } = useParams();
    const navigate = useNavigate();
    const [messages, setMessages] = useState([]);
    const [participants, setParticipants] = useState([]);
    const [inputMessage, setInputMessage] = useState('');
    const [error, setError] = useState('');
    const [username, setUsername] = useState('');
    const [viewerCount, setViewerCount] = useState(0);
    const [reactionTotals, setReactionTotals] = useState({});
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
        setReactionTotals({});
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
        socket.on('reaction-batch', (batch) => {
            if (batch.roomCode !== code) return;
            setReactionTotals((current) => Object.fromEntries(reactions.map((reaction) => [
                reaction,
                (current[reaction] || 0) + (batch.counts[reaction] || 0),
            ])));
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
            socket.off('reaction-batch');
            socket.off('slow-mode');
            socket.off('message-rejected');
        };
    }, [code]);

    return (
        <main className={styles.page}>
            <PageHeader actions={<button className={styles.headerButton} type="button" onClick={() => navigate('/')}>Rooms</button>} aside={<button className={styles.leaveButton} type="button" onClick={() => { socket.disconnect(); navigate('/'); }}>Leave room</button>} />
            <div className={styles.chat}>
                <section className={styles.right} aria-label="Room conversation">
                    <header className={styles.roomIntro}>
                        <div><span className={styles.roomEyebrow}>Private room</span><h1>Room chat</h1><p>Share thoughts with people who have this room code.</p></div>
                        <div className={styles.viewerCount} aria-live="polite"><strong>{visibleViewerCount}</strong><span>online</span></div>
                    </header>
                    {error && <div className={styles.error} role="alert">{error}</div>}
                    <div className={styles.messagesContainer}>
                    <section className={styles.streamCard} aria-label="Room stream">
                        <div className={styles.streamHeader}>
                            <h2>Room stream</h2>
                            <span>HLS test stream</span>
                        </div>
                        <video className={styles.streamPlayer} controls playsInline preload="none">
                            <source src={testStreamUrl} type="application/vnd.apple.mpegurl" />
                            Your browser does not support native HLS playback.
                        </video>
                        <a className={styles.streamLink} href={testStreamUrl} target="_blank" rel="noreferrer">
                            Open stream source
                        </a>
                    </section>

                    <section className={styles.reactions} aria-label="Room reactions">
                        <span className={styles.reactionLabel}>React</span>
                        {reactions.map((reaction) => (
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
                    </section>

                    {messages.map((message, index) => (
                        message.username === 'System' ? (
                            <div key={index} className={styles.systemMessage}>{message.text}</div>
                        ) : (
                            <div key={index} className={styles.message}>
                                <span className={styles.messageUsername}>{message.username}:</span>
                                {message.text}
                            </div>
                        )
                    ))}
                    <div ref={messagesEndRef} />
                    </div>
                    <form onSubmit={handleSubmit} className={styles.messageForm}>
                    <input
                        type="text"
                        value={inputMessage}
                        onChange={(event) => setInputMessage(event.target.value)}
                        placeholder="Type your message"
                        className={styles.inputbox}
                        aria-label="Message"
                    />
                    <button type="submit" className={styles.sendButton}>Send</button>
                    </form>
                    {slowModeNotice && <div className={styles.notice} role="status">{slowModeNotice}</div>}
                    {moderationNotice && <div className={styles.notice} role="status">{moderationNotice}</div>}
                </section>
                <aside className={styles.left}>
                    <section className={styles.sideCard}>
                        <span className={styles.sideIcon} aria-hidden="true">✦</span>
                        <h2>People here</h2>
                        <p className={styles.sideSummary}>{visibleViewerCount} {visibleViewerCount === 1 ? 'person' : 'people'} online</p>
                        <div className={styles.participants}>
                            {participants.map((user) => <div key={user} className={`${styles.participant} ${user === username ? styles.you : ''}`}><span className={styles.avatar} aria-hidden="true">{user.slice(0, 1).toUpperCase()}</span><span>{user}{user === username ? ' · you' : ''}</span></div>)}
                        </div>
                    </section>
                    <section className={styles.roomCodeCard}><span>Room code</span><strong>{code}</strong><p>Only people with this code can join.</p></section>
                </aside>
            </div>
        </main>
    );
}
