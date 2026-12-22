import { Link } from 'react-router-dom';
import { FaCommentDots } from 'react-icons/fa';
import styles from './PageHeader.module.css';

export function PageHeader({ actions, aside }) {
    return (
        <header className={styles.header}>
            <div className={styles.main}>
                <Link className={styles.brand} to="/" aria-label="Anon home">
                    <span className={styles.logoMark} aria-hidden="true"><FaCommentDots /></span>
                    <span>Anon</span>
                </Link>
                <div className={styles.actions}>{actions}</div>
            </div>
            <div className={styles.aside}>{aside}</div>
        </header>
    );
}
