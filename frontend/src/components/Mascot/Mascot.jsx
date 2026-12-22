import styles from './Mascot.module.css';

// Anon's mascot: a ghost in shades with a bucket of popcorn, drawn as a
// die-cut sticker (thick white outline + drop shadow).
export function Mascot({ size = 132, className = '' }) {
    return (
        <svg
            className={`${styles.mascot} ${className}`}
            width={size}
            height={size}
            viewBox="0 0 160 160"
            role="img"
            aria-label="Anon mascot: a ghost in sunglasses holding popcorn"
        >
            <g stroke="#fff" strokeWidth="14" strokeLinejoin="round" fill="#fff">
                <path d="M34 140V72c0-27 20-48 46-48s46 21 46 48v68l-11.5-9-11.5 9-11.5-9L80 140l-11.5-9-11.5 9-11.5-9z" />
                <path d="M98 96h44l-6 50h-32z" />
            </g>
            <path d="M34 140V72c0-27 20-48 46-48s46 21 46 48v68l-11.5-9-11.5 9-11.5-9L80 140l-11.5-9-11.5 9-11.5-9z" fill="#f7f7f2" stroke="#111" strokeWidth="4" strokeLinejoin="round" />
            <path d="M46 68h30c3 0 5 2 4.6 5l-1.6 9c-.8 5-5 8-10 8h-9c-6 0-10.6-4.4-11.4-10L48 73c-.4-3 .4-5 2-5z" fill="#111" />
            <path d="M84 68h30c3 0 4 2 3.4 5l-1.6 9c-.8 5-5 8-10 8h-9c-6 0-10.4-4.4-11-10L84 73c-.3-3 0-5 0-5z" fill="#111" />
            <path d="M74 72h14" stroke="#111" strokeWidth="4" strokeLinecap="round" />
            <path d="M54 73l8 0" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".55" />
            <path d="M92 73l8 0" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".55" />
            <path d="M68 104c5 5 15 5 20 0" fill="none" stroke="#111" strokeWidth="4" strokeLinecap="round" />
            <g>
                <circle cx="106" cy="94" r="8" fill="#fff6d6" stroke="#111" strokeWidth="3" />
                <circle cx="118" cy="90" r="8.5" fill="#fff6d6" stroke="#111" strokeWidth="3" />
                <circle cx="130" cy="94" r="8" fill="#fff6d6" stroke="#111" strokeWidth="3" />
                <circle cx="112" cy="84" r="7" fill="#fff1bd" stroke="#111" strokeWidth="3" />
                <circle cx="125" cy="83" r="7" fill="#fff1bd" stroke="#111" strokeWidth="3" />
            </g>
            <path d="M100 98h40l-6 46h-28z" fill="#ff3b3b" stroke="#111" strokeWidth="4" strokeLinejoin="round" />
            <path d="M113 99l1.6 45M127 99l-1.6 45" stroke="#fff" strokeWidth="6" />
            <path d="M100 98h40l-6 46h-28z" fill="none" stroke="#111" strokeWidth="4" strokeLinejoin="round" />
        </svg>
    );
}
