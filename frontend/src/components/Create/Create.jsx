import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Copy, RefreshCw } from 'lucide-react';
import { PageHeader } from '../PageHeader/PageHeader';
import styles from './Create.module.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

function chunk(code) {
    return code.match(/.{1,4}/g)?.join(' ') ?? code;
}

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
            const response = await fetch(`${API_URL}/api/create-room`);
            if (!response.ok) throw new Error('Room code unavailable. Please try again.');
            const data = await response.json();
            setCode(data.code);
        } catch (requestError) {
            setError(requestError.message || 'Sorry, we could not reach the server.');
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
            <PageHeader actions={<button className={styles.ghostButton} type="button" onClick={() => navigate('/')}><ArrowLeft size={16} aria-hidden="true" /> Home</button>} />
            <div className={styles.layout}>
                <section className={styles.mainCard} aria-labelledby="create-heading">
                    <div className={styles.cardTop}>
                        <span className={styles.badge}>Private room</span>
                        <span className={styles.meta}>expires 10 min after it empties</span>
                    </div>
                    <h1 id="create-heading">Your watch party is ready</h1>
                    <p className={styles.description}>Share this code with the people you want to invite. You join first, so you get the remote.</p>
                    <div className={styles.codeRow}>
                        <output className={styles.code} aria-live="polite" aria-label="Room code">
                            {isLoading ? 'generating…' : code ? chunk(code) : 'unavailable'}
                        </output>
                        <button className={styles.copyButton} type="button" onClick={copyCode} disabled={!code}>
                            {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />} {copied ? 'Copied' : 'Copy'}
                        </button>
                    </div>
                    {error && <p className={styles.error} role="alert">{error}</p>}
                    <div className={styles.buttons}>
                        <button className={styles.primaryButton} type="button" onClick={() => navigate(`/room/${code}`)} disabled={isLoading || !code}>Open room <ArrowRight size={17} aria-hidden="true" /></button>
                        <button className={styles.secondaryButton} type="button" onClick={getCode} disabled={isLoading}><RefreshCw size={15} aria-hidden="true" /> New code</button>
                    </div>
                </section>
                <aside className={styles.sideCard}>
                    <span className={styles.badgeDark}>No accounts</span>
                    <h2>Private by design</h2>
                    <p>You&apos;ll get a random alias when you join. Room names and aliases are never listed anywhere public.</p>
                    <button className={styles.textButton} type="button" onClick={() => navigate('/join')}>Have a code? Join a room <ArrowRight size={15} aria-hidden="true" /></button>
                </aside>
            </div>
        </main>
    );
}
