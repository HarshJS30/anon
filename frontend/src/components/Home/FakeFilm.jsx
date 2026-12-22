import styles from './FakeFilm.module.css';

// A still from a film that doesn't exist ("Last Light on Kestrel Bay"),
// drawn in SVG so the hero has a bright, original cover with no licensing.
export function FakeFilm({ caption = true }) {
    return (
        <div className={styles.film} aria-hidden="true">
            <svg className={styles.scene} viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice">
                <defs>
                    <linearGradient id="ff-sky" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#1b0f3d" />
                        <stop offset=".38" stopColor="#6b1f78" />
                        <stop offset=".62" stopColor="#e8487a" />
                        <stop offset=".8" stopColor="#ff9a4d" />
                    </linearGradient>
                    <linearGradient id="ff-sun" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#fff3a8" />
                        <stop offset=".55" stopColor="#ffc24a" />
                        <stop offset="1" stopColor="#ff6a3d" />
                    </linearGradient>
                    <linearGradient id="ff-sea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#3d1d5c" />
                        <stop offset="1" stopColor="#0c0820" />
                    </linearGradient>
                    <linearGradient id="ff-beam" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0" stopColor="#fff6c9" stopOpacity=".75" />
                        <stop offset="1" stopColor="#fff6c9" stopOpacity="0" />
                    </linearGradient>
                    <clipPath id="ff-sun-cuts">
                        <rect x="0" y="0" width="800" height="232" />
                        <rect x="0" y="238" width="800" height="12" />
                        <rect x="0" y="256" width="800" height="9" />
                        <rect x="0" y="271" width="800" height="7" />
                        <rect x="0" y="284" width="800" height="5" />
                        <rect x="0" y="295" width="800" height="3" />
                    </clipPath>
                </defs>

                <rect width="800" height="500" fill="url(#ff-sky)" />
                <g fill="#fff" opacity=".8">
                    <circle cx="90" cy="52" r="1.6" /><circle cx="180" cy="96" r="1.1" /><circle cx="300" cy="40" r="1.4" />
                    <circle cx="520" cy="70" r="1.2" /><circle cx="640" cy="34" r="1.7" /><circle cx="730" cy="110" r="1" />
                    <circle cx="410" cy="22" r="1" /><circle cx="40" cy="140" r="1" />
                </g>

                <circle cx="470" cy="250" r="118" fill="url(#ff-sun)" clipPath="url(#ff-sun-cuts)" />

                <path d="M0 268 L90 222 L170 250 L260 206 L350 246 L430 228 L520 258 L610 214 L700 244 L800 226 V320 H0Z" fill="#5a1d63" opacity=".85" />
                <path d="M0 290 L120 258 L220 280 L330 252 L440 284 L560 262 L680 286 L800 266 V320 H0Z" fill="#3b1450" />

                <rect y="300" width="800" height="200" fill="url(#ff-sea)" />
                <g fill="#ffcf6e">
                    <rect x="400" y="312" width="140" height="4" rx="2" opacity=".9" />
                    <rect x="415" y="326" width="110" height="4" rx="2" opacity=".75" />
                    <rect x="428" y="342" width="84" height="3" rx="1.5" opacity=".6" />
                    <rect x="440" y="358" width="60" height="3" rx="1.5" opacity=".45" />
                    <rect x="450" y="376" width="40" height="2" rx="1" opacity=".3" />
                </g>

                <path className={styles.beam} d="M146 196 L800 120 L800 250 Z" fill="url(#ff-beam)" />

                <path d="M0 260 C60 250 110 214 160 214 C200 214 230 240 250 300 L262 500 H0Z" fill="#0d0716" />
                <rect x="134" y="160" width="22" height="58" fill="#0d0716" />
                <path d="M130 162 H160 L152 146 H138Z" fill="#0d0716" />
                <rect x="139" y="166" width="12" height="9" fill="#fff4c2" className={styles.lamp} />

                <g fill="#0d0716">
                    <circle cx="208" cy="222" r="6" />
                    <path d="M201 228 h14 l3 18 h-20z" />
                    <circle cx="226" cy="226" r="5.4" />
                    <path d="M220 231 h12 l3 16 h-17z" />
                </g>
            </svg>
            {caption && <span className={styles.caption}>— You came back for the ending?</span>}
            <span className={styles.titleCard}>
                <em>Last Light on</em>
                <strong>Kestrel Bay</strong>
            </span>
        </div>
    );
}
