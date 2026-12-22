const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

/** Extract an 11-character video id from a YouTube link or a bare id. */
export function parseYouTubeId(input) {
    const value = String(input || '').trim();
    if (VIDEO_ID.test(value)) return value;
    let url;
    try {
        url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
        return null;
    }
    const host = url.hostname.toLowerCase();
    let candidate = null;
    if (host === 'youtu.be') {
        candidate = url.pathname.split('/')[1];
    } else if (YOUTUBE_HOSTS.has(host)) {
        const [, first, second] = url.pathname.split('/');
        if (first === 'watch') candidate = url.searchParams.get('v');
        else if (['embed', 'shorts', 'live', 'v'].includes(first)) candidate = second;
    }
    return candidate && VIDEO_ID.test(candidate) ? candidate : null;
}

let apiPromise = null;

/** Load the YouTube IFrame Player API once per page. */
export function loadYouTubeApi() {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (apiPromise) return apiPromise;
    apiPromise = new Promise((resolve, reject) => {
        const previous = window.onYouTubeIframeAPIReady;
        const timer = setTimeout(() => fail(new Error('YouTube player timed out')), 15000);
        function fail(error) {
            clearTimeout(timer);
            apiPromise = null;
            reject(error);
        }
        window.onYouTubeIframeAPIReady = () => {
            clearTimeout(timer);
            previous?.();
            resolve(window.YT);
        };
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.onerror = () => fail(new Error('YouTube player failed to load'));
        document.head.appendChild(script);
    });
    return apiPromise;
}
