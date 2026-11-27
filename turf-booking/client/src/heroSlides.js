// The pictures that shuffle in the home page frame.
// Add, remove or rename pictures freely (put the files in client/public/images/hero/).
export const HERO_SLIDES = [
  '/images/hero/slide1.jpg',
  '/images/hero/slide2.svg',
  '/images/hero/slide3.svg',
  '/images/hero/slide4.svg',
  '/images/hero/slide5.svg',
];

// How long each picture stays on screen (the loading bar fills over this time).
export const SLIDE_SECONDS = 3;

export const GALLERY_CATEGORIES = ['All', 'Photos', 'Videos', 'Night Matches', 'Turf & Gear'];

// Gallery items shown on the Gallery page (auto-preview, filters, cards, lightbox).
// type: 'photo' | 'video'
// categories: any of ['Photos', 'Videos', 'Night Matches', 'Turf & Gear']
export const GALLERY_ITEMS = [
  {
    id: 'night-kickoff',
    type: 'photo',
    src: '/images/hero/slide1.jpg',
    title: 'Night Kick-off',
    caption: 'Opening whistle under the floodlights.',
    categories: ['Photos', 'Night Matches'],
  },
  {
    id: 'legends-frame',
    type: 'photo',
    src: '/media/hero-legends.jpg',
    title: 'Legends on the Pitch',
    caption: 'A matchday moment worth framing.',
    categories: ['Photos', 'Night Matches'],
  },
  {
    id: 'stadium-lights',
    type: 'photo',
    src: '/media/stadium-night.svg',
    title: 'Stadium at Night',
    caption: 'Bright lights and a pitch ready for play.',
    categories: ['Photos', 'Night Matches', 'Turf & Gear'],
  },
  {
    id: 'pitch-layout',
    type: 'photo',
    src: '/media/pitch-top.svg',
    title: 'Pitch & Markings',
    caption: 'Clean lines and a true playing surface.',
    categories: ['Photos', 'Turf & Gear'],
  },
  {
    id: 'training-prep',
    type: 'photo',
    src: '/images/hero/slide2.svg',
    title: 'Training Prep',
    caption: 'Set up and ready before the first drill.',
    categories: ['Photos', 'Turf & Gear'],
  },
  {
    id: 'team-huddle',
    type: 'photo',
    src: '/images/hero/slide3.svg',
    title: 'Team Huddle',
    caption: 'Quick tactics before the match starts.',
    categories: ['Photos', 'Night Matches'],
  },
  {
    id: 'gear-check',
    type: 'photo',
    src: '/images/hero/slide4.svg',
    title: 'Gear Check',
    caption: 'Boots, ball, and everything in place.',
    categories: ['Photos', 'Turf & Gear'],
  },
  {
    id: 'matchday-frame',
    type: 'photo',
    src: '/images/hero/slide5.svg',
    title: 'Matchday Frame',
    caption: 'Another evening of football at Nahid Turf.',
    categories: ['Photos', 'Night Matches'],
  },
  {
    id: 'broll-highlight',
    type: 'video',
    src: '/media/broll.mp4',
    poster: '/media/login-poster.jpg',
    title: 'Turf B-Roll Highlight',
    caption: 'A quick look around the ground in motion.',
    categories: ['Videos', 'Night Matches'],
  },
  {
    id: 'pitch-highlight',
    type: 'video',
    src: '/media/login.mp4',
    poster: '/media/stadium-night.svg',
    title: 'Match Highlights Reel',
    caption: 'Atmosphere, pace, and late-night football energy.',
    categories: ['Videos', 'Night Matches', 'Turf & Gear'],
  },
];
