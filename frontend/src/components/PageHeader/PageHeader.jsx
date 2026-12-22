import { Link } from 'react-router-dom';
import { Mascot } from '../Mascot/Mascot';
import styles from './PageHeader.module.css';

export function PageHeader({ actions, aside, wide = false }) {
    return (
        <header className={`${styles.header} ${wide ? styles.wide : ''}`}>
            <div className={styles.main}>
                <Link className={styles.brand} to="/" aria-label="Anon home">
                    <Mascot size={34} className={styles.logo} />
                    <span>Anon</span>
                </Link>
                <div className={styles.actions}>{actions}</div>
            </div>
            <div className={styles.aside}>{aside}</div>
        </header>
    );
}
