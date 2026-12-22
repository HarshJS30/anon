// Open movies from the Blender Foundation, released under Creative Commons.
// Video files are Wikimedia Commons transcodes; Tears of Steel uses an
// adaptive HLS demo stream. The backend allowlists these ids.
const commons = (path) => `https://upload.wikimedia.org/wikipedia/commons/transcoded/${path}/${path.split('/').pop()}.720p.vp9.webm`;
const poster = (path) => `https://thumb.wikimedia.org/wikipedia/commons/thumb/${path}/500px-${path.split('/').pop()}.jpg`;

export const WATCH_LIBRARY = [
    {
        id: 'big-buck-bunny',
        title: 'Big Buck Bunny',
        year: 2008,
        length: '10:35',
        blurb: 'A gentle giant rabbit gets even with three bullying rodents.',
        type: 'file',
        url: commons('c/c0/Big_Buck_Bunny_4K.webm'),
        poster: poster('c/c0/Big_Buck_Bunny_4K.webm'),
        license: 'CC BY 3.0',
    },
    {
        id: 'sintel',
        title: 'Sintel',
        year: 2010,
        length: '14:48',
        blurb: 'A lone girl searches for the baby dragon she raised.',
        type: 'file',
        url: commons('f/f1/Sintel_movie_4K.webm'),
        poster: poster('f/f1/Sintel_movie_4K.webm'),
        license: 'CC BY 3.0',
    },
    {
        id: 'elephants-dream',
        title: 'Elephants Dream',
        year: 2006,
        length: '10:58',
        blurb: 'Two men wander a surreal machine that may only exist in their heads.',
        type: 'file',
        url: commons('2/28/Elephants_Dream_%282006%29_1080p24.webm'),
        poster: poster('2/28/Elephants_Dream_%282006%29_1080p24.webm'),
        license: 'CC BY 2.5',
    },
    {
        id: 'tears-of-steel-hls',
        title: 'Tears of Steel',
        year: 2012,
        length: '12:14',
        blurb: 'Live-action sci-fi: a breakup might be the key to stopping a robot uprising.',
        type: 'hls',
        badge: 'Adaptive HLS',
        url: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
        poster: poster('c/cb/Tears_of_Steel_1080p.webm'),
        license: 'CC BY 3.0',
    },
    {
        id: 'spring',
        title: 'Spring',
        year: 2019,
        length: '7:44',
        blurb: 'A shepherd girl and her dog face ancient spirits to bring back spring.',
        type: 'file',
        url: commons('a/a5/Spring_-_Blender_Open_Movie.webm'),
        poster: poster('a/a5/Spring_-_Blender_Open_Movie.webm'),
        license: 'CC BY 4.0',
    },
    {
        id: 'llamigos',
        title: 'Caminandes: Llamigos',
        year: 2016,
        length: '2:30',
        blurb: 'A llama and a penguin go to war over the last berries of winter.',
        type: 'file',
        url: commons('a/ab/Caminandes_3_-_Llamigos_-_Blender_Animated_Short.webm'),
        poster: poster('a/ab/Caminandes_3_-_Llamigos_-_Blender_Animated_Short.webm'),
        license: 'CC BY 3.0',
    },
];

export function resolveSource(source) {
    if (!source) return null;
    if (source.kind === 'youtube') {
        return { type: 'youtube', videoId: source.id, title: 'YouTube video', key: `youtube:${source.id}` };
    }
    const film = WATCH_LIBRARY.find((item) => item.id === source.id);
    return film ? { ...film, key: `library:${film.id}` } : null;
}
