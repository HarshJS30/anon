import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { isValidRoomCode, normalizeRoomCode } from '../../utils/roomCode';
import { PageHeader } from '../PageHeader/PageHeader';
import styles from './Join.module.css';

export function Join() {
    const [error, setError] = useState('');
    const [inputValue, setInputValue] = useState('');
    const navigate = useNavigate();

    function submit(event) {
        event.preventDefault();
        const code = normalizeRoomCode(inputValue);
        if (!isValidRoomCode(code)) {
            setError('Room codes are 12 characters: letters a–f and numbers.');
            return;
        }
        navigate(`/room/${code}`);
    }

    return (
        <main className={styles.page}>
            <PageHeader actions={<button className={styles.ghostButton} type="button" onClick={() => navigate('/')}><ArrowLeft size={16} aria-hidden="true" /> Home</button>} />
            <section className={styles.card} aria-labelledby="join-heading">
                <span className={styles.badge}>Got invited?</span>
                <h1 id="join-heading">Join a watch party</h1>
                <p>Enter the code someone shared with you. You&apos;ll get a random alias, so no one knows who you are.</p>
                <form className={styles.form} onSubmit={submit} noValidate>
                    <label className={styles.visuallyHidden} htmlFor="join-room-code">Room code</label>
                    <input
                        id="join-room-code"
                        placeholder="a1b2c3d4e5f6"
                        maxLength={12}
                        autoCapitalize="none"
                        autoComplete="off"
                        spellCheck={false}
                        value={inputValue}
                        onChange={(event) => { setInputValue(event.target.value); setError(''); }}
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? 'join-room-error' : undefined}
                    />
                    <button type="submit">Join room <ArrowRight size={17} aria-hidden="true" /></button>
                </form>
                {error && <p className={styles.error} id="join-room-error" role="alert">{error}</p>}
                <button className={styles.textButton} type="button" onClick={() => navigate('/create')}>No code? Start your own watch party</button>
            </section>
        </main>
    );
}
