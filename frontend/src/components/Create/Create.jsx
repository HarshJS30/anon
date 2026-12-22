import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FaArrowLeft, FaCopy, FaLock, FaRedoAlt } from 'react-icons/fa';
import { PageHeader } from '../PageHeader/PageHeader';
import styles from './Create.module.css';

export function Create() {
    const [code, setCode] = useState('');
    const [error, setError] = useState('');
    const [copied, setCopied] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const navigate = useNavigate();

    async function getCode() {
        setIsLoading(true);
        setError('');
        try {
            const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3000'}/api/create-room`);
            if (!response.ok) throw new Error('Room code unavailable. Please try again.');
            const data = await response.json();
            setCode(data.code);
        } catch (requestError) {
            setError(requestError.message || 'Sorry, we could not reach the backend.');
            setCode('');
        } finally {
            setIsLoading(false);
        }
    }

    useEffect(() => { getCode(); }, []);

    async function copyCode() {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            setError('Clipboard access is unavailable. Select and copy the code.');
        }
    }

    return (
        <main className={styles.page}>
            <PageHeader actions={<button className={styles.backButton} type="button" onClick={() => navigate('/')}><FaArrowLeft aria-hidden="true" /> Rooms</button>} />
            <div className={styles.layout}>
                <section className={styles.mainCard} aria-labelledby="create-heading">
                    <span className={styles.eyebrow}><FaLock aria-hidden="true" /> Private room</span>
                    <h1 id="create-heading">Create a room</h1>
                    <p className={styles.description}>Your room is private. Share its code only with the people you want to invite.</p>
                    <label className={styles.codeLabel} htmlFor="created-room-code">Your room code</label>
                    <div className={styles.codeRow}>
                        <output className={styles.code} id="created-room-code" aria-live="polite">{isLoading ? 'Generating…' : code || 'Unavailable'}</output>
                        <button className={styles.copyButton} type="button" onClick={copyCode} disabled={!code} aria-label="Copy room code"><FaCopy aria-hidden="true" /> <span>{copied ? 'Copied' : 'Copy'}</span></button>
                    </div>
                    {error && <p className={styles.error} role="alert">{error}</p>}
                    <div className={styles.buttons}>
                        <button className={styles.primaryButton} type="button" onClick={() => navigate(`/room/${code}`)} disabled={isLoading || !code}>Open room</button>
                        <button className={styles.secondaryButton} type="button" onClick={getCode} disabled={isLoading}><FaRedoAlt aria-hidden="true" /> Generate another</button>
                    </div>
                    <p className={styles.aliasNote}>A temporary display name is assigned when you join. No account is needed.</p>
                </section>
                <aside className={styles.sideCard}>
                    <span className={styles.sideIcon} aria-hidden="true">✦</span>
                    <h2>Private by design</h2>
                    <p>Rooms are joined with a private code. Room names and participant aliases are not listed publicly.</p>
                    <button className={styles.textButton} type="button" onClick={() => navigate('/join')}>Have a code? Join a room</button>
                </aside>
            </div>
        </main>
    );
}
