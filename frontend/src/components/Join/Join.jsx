import styles from '../Join/Join.module.css';
import icon from "../../assets/transfrly-round.ico";
import { FaUser } from 'react-icons/fa';
import { FaUnlock } from 'react-icons/fa';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { isValidRoomCode, normalizeRoomCode } from '../../utils/roomCode';

export function Join() {

    const [error,setError] = useState('');
    const [inputValue, setInputValue] = useState('');
    const navigate = useNavigate();

    function Submit(event) {
        event.preventDefault();
        const normalizedCode = normalizeRoomCode(inputValue);
        if (!isValidRoomCode(normalizedCode)) {
            setError('Enter a valid 12-character room code');
        } else {
            navigate(`/room/${normalizedCode}`);
        }
    }

    return(
        <div className={styles.join}>
            <div className={styles.left}>
                <div className={styles.box}>
                    <div className={styles.iconbox1}>
                        <FaUnlock className={styles.ic1} />
                        <h2 className={styles.head1}>Join a room</h2>
                    </div>
                    <p className={styles.para}>Enter the Code to connect</p>
                    <FaUser className={styles.ic2} />
                    <form onSubmit={Submit}>
                        <label className={styles.visuallyHidden} htmlFor="join-room-code">Room code</label>
                        <input
                            id="join-room-code"
                            className={styles.rnc}
                            placeholder="12-character code"
                            maxLength={12}
                            autoCapitalize="none"
                            autoComplete="off"
                            value={inputValue}
                            onChange={(event) => {
                                setInputValue(event.target.value);
                                setError('');
                            }}
                            aria-invalid={Boolean(error)}
                            aria-describedby={error ? 'join-room-error' : undefined}
                        />
                        {error && <div className={styles.error} id="join-room-error" role="alert">{error}</div>}
                        <button className={styles.jn1} type="submit">Join this room</button>
                    </form>
                    <button className={styles.cr1} type="button" onClick={() => navigate('/create')}>Create a room</button>
                </div>
            </div>

            <div className={styles.right}>
                <img src={icon} className={styles.image} alt="icon"></img>
            </div>
        </div>
    )
}
