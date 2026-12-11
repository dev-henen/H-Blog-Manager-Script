/*
 * Built-in starters for the Design section: sections to drop into a page and page layouts to start from.
 * Each call builds fresh nodes (new ids). Text colours mostly inherit the theme; dark bands set their own.
 */
import type { Design, DNode, Style } from './render.js';
import { newId, makeNode } from './model.js';

export interface SectionPreset { id: string; name: string; description: string; build: () => DNode }
export interface LayoutPreset { id: string; name: string; description: string; layout: 'theme' | 'canvas'; build: () => Design }

const IMG = '/images/placeholder.svg';

/* Small builders keep the presets readable. */
const frame = (style: Style, children: DNode[], extra: Partial<DNode> = {}): DNode => ({ id: newId(), type: 'frame', style, children, ...extra });
const text = (t: string, style: Style = {}, extra: Partial<DNode> = {}): DNode => ({ id: newId(), type: 'text', text: t, style, ...extra });
const heading = (t: string, level: 1 | 2 | 3, style: Style = {}): DNode =>
    text(t, { size: level === 1 ? 56 : level === 2 ? 40 : 22, weight: level === 3 ? 600 : 700, lh: level === 3 ? 1.3 : 1.1, ls: level === 1 ? -1 : 0, ...style }, { tag: 'h' + level });
const para = (t: string, style: Style = {}): DNode => text(t, { size: 18, lh: 1.6, opacity: 0.8, ...style });
const button = (t: string, style: Style = {}, href = '#'): DNode => ({ id: newId(), type: 'button', text: t, href, style });
const image = (style: Style = {}, alt = ''): DNode => ({ id: newId(), type: 'image', src: IMG, alt, style: { radius: 12, ...style } });
const pad = (v: number, h: number): [number, number, number, number] => [v, h, v, h];

export const SECTIONS: SectionPreset[] = [
    {
        id: 'hero-center', name: 'Hero, centred', description: 'Big headline, a line of text and two buttons',
        build: () => frame({ padding: pad(96, 24), gap: 24, ax: 'center', minH: 420, ay: 'center' }, [
            heading('A bold headline that says what you do', 1, { align: 'center', maxW: 860 }),
            para('One or two sentences that explain the value. Keep it short and clear.', { align: 'center', maxW: 640, size: 20 }),
            frame({ layout: 'row', gap: 12, w: 'hug', wrap: true, stack: 'never' }, [button('Get started'), button('Learn more', { bg: 'transparent', color: '#111111', borderW: 1, borderC: '#11111133' })]),
        ], { name: 'Hero', tag: 'section' }),
    },
    {
        id: 'hero-split', name: 'Hero with image', description: 'Text and buttons beside a large picture',
        build: () => frame({ layout: 'row', padding: pad(80, 24), gap: 48, ay: 'center' }, [
            frame({ gap: 20 }, [
                text('NEW', { size: 13, weight: 700, ls: 2, opacity: 0.6 }),
                heading('Make something people remember', 1),
                para('Describe your offer in a sentence or two, and invite people to take the next step.'),
                frame({ layout: 'row', gap: 12, w: 'hug', wrap: true, stack: 'never' }, [button('Start now'), button('See examples', { bg: 'transparent', color: '#111111', borderW: 1, borderC: '#11111133' })]),
            ]),
            image({ h: 420, shadow: 'lg' }, 'Hero picture'),
        ], { name: 'Hero with image', tag: 'section' }),
    },
    {
        id: 'hero-dark', name: 'Hero, dark band', description: 'Full-width dark section with a headline',
        build: () => frame({ padding: pad(110, 24), gap: 22, ax: 'center', bg: '#0d1426' }, [
            heading('Built for people who move fast', 1, { align: 'center', color: '#ffffff', maxW: 900 }),
            para('A short promise that makes people want to scroll further.', { align: 'center', color: '#c8d1e6', opacity: 1, maxW: 640, size: 20 }),
            button('Get started', { bg: '#ffffff', color: '#0d1426' }),
        ], { name: 'Dark hero', tag: 'section', bleed: true }),
    },
    {
        id: 'features-3', name: 'Three features', description: 'A title and three cards in a grid',
        build: () => frame({ padding: pad(64, 24), gap: 32 }, [
            frame({ gap: 12, ax: 'center' }, [heading('Why people choose us', 2, { align: 'center' }), para('Three reasons, each in a few words.', { align: 'center' })]),
            frame({ layout: 'grid', columns: 3, gap: 20 }, [1, 2, 3].map((i) => frame({ padding: pad(28, 28), gap: 10, radius: 14, bg: '#f4f4f2', h: 'fill' }, [
                text(String(i).padStart(2, '0'), { size: 14, weight: 700, opacity: 0.5 }),
                heading(['Fast', 'Simple', 'Reliable'][i - 1], 3),
                para('Explain this benefit in one or two short sentences.', { size: 16 }),
            ]))),
        ], { name: 'Features', tag: 'section' }),
    },
    {
        id: 'image-text', name: 'Image and text', description: 'A picture beside a paragraph and a link',
        build: () => frame({ layout: 'row', padding: pad(64, 24), gap: 48, ay: 'center' }, [
            image({ h: 380 }, 'Illustration'),
            frame({ gap: 16 }, [heading('Tell the story behind it', 2), para('Use this space for a longer explanation, a bit of history or how it works. Two or three sentences read best.'), button('Read more', { bg: 'transparent', color: '#111111', padding: [0, 0, 0, 0], underline: true })]),
        ], { name: 'Image and text', tag: 'section' }),
    },
    {
        id: 'stats', name: 'Numbers', description: 'Four big numbers with labels',
        build: () => frame({ layout: 'grid', columns: 4, gap: 24, padding: pad(56, 24) }, [['10k+', 'Readers'], ['4.9', 'Average rating'], ['120', 'Recipes'], ['24/7', 'Support']].map(([n, l]) =>
            frame({ gap: 4, ax: 'center' }, [text(n, { size: 44, weight: 800, align: 'center' }), text(l, { size: 15, opacity: 0.65, align: 'center' })])), { name: 'Numbers', tag: 'section' }),
    },
    {
        id: 'testimonial', name: 'Testimonial', description: 'A quote with the person\'s name',
        build: () => frame({ padding: pad(72, 24), gap: 20, ax: 'center' }, [
            text('“This changed how we work. Simple, fast, and it just looks right.”', { size: 28, lh: 1.4, align: 'center', italic: true, maxW: 820, font: 'serif' }),
            text('Alex Morgan, Studio Lead', { size: 15, weight: 600, align: 'center', opacity: 0.7 }),
        ], { name: 'Testimonial', tag: 'section' }),
    },
    {
        id: 'pricing', name: 'Pricing', description: 'Three plans side by side',
        build: () => frame({ padding: pad(64, 24), gap: 32 }, [
            heading('Simple pricing', 2, { align: 'center' }),
            frame({ layout: 'grid', columns: 3, gap: 20 }, [['Starter', '0', 'For trying things out'], ['Pro', '12', 'For growing sites'], ['Team', '29', 'For organisations']].map(([name, price, note], i) =>
                frame({ padding: pad(32, 28), gap: 14, radius: 16, bg: i === 1 ? '#0d1426' : '#f4f4f2', h: 'fill' }, [
                    text(name, { size: 15, weight: 700, ...(i === 1 ? { color: '#c8d1e6' } : { opacity: 0.7 }) }),
                    text(`$${price}/mo`, { size: 40, weight: 800, ...(i === 1 ? { color: '#ffffff' } : {}) }),
                    text(note, { size: 15, ...(i === 1 ? { color: '#c8d1e6' } : { opacity: 0.7 }) }),
                    button('Choose', i === 1 ? { bg: '#ffffff', color: '#0d1426', w: 'fill' } : { w: 'fill' }),
                ]))),
        ], { name: 'Pricing', tag: 'section' }),
    },
    {
        id: 'faq', name: 'Questions and answers', description: 'A short list of common questions',
        build: () => frame({ padding: pad(64, 24), gap: 28, maxW: 820 }, [
            heading('Questions', 2),
            ...[1, 2, 3].map((i) => frame({ gap: 6 }, [text(`Question number ${i}?`, { size: 19, weight: 600 }), para('A clear, short answer that settles the question.', { size: 16 })])),
        ], { name: 'Questions', tag: 'section' }),
    },
    {
        id: 'gallery', name: 'Gallery', description: 'Six pictures in a grid',
        build: () => frame({ layout: 'grid', columns: 3, gap: 12, padding: pad(48, 24) }, [1, 2, 3, 4, 5, 6].map((i) => image({ h: 220, radius: 10 }, `Picture ${i}`)), { name: 'Gallery', tag: 'section' }),
    },
    {
        id: 'cta', name: 'Call to action', description: 'A coloured band asking people to act',
        build: () => frame({ layout: 'row', padding: pad(48, 40), gap: 24, ay: 'center', spread: true, radius: 20, bg: '#3a6ff0', wrap: true }, [
            frame({ gap: 6, w: 'hug' }, [heading('Ready to start?', 2, { color: '#ffffff', size: 32 }), text('It takes less than a minute.', { color: '#dbe6ff', size: 17 })]),
            button('Get started', { bg: '#ffffff', color: '#1d3f99' }),
        ], { name: 'Call to action', tag: 'section' }),
    },
    {
        id: 'contact', name: 'Contact', description: 'Ways to get in touch',
        build: () => frame({ layout: 'row', padding: pad(56, 24), gap: 40, wrap: true }, [
            frame({ gap: 10 }, [heading('Get in touch', 2), para('We usually reply within a day.')]),
            frame({ gap: 8, w: 'hug' }, [text('hello@example.com', { size: 18, weight: 600 }, { href: 'mailto:hello@example.com' }), text('+1 555 0100', { size: 18 }, { href: 'tel:+15550100' })]),
        ], { name: 'Contact', tag: 'section' }),
    },
    {
        id: 'contact-form', name: 'Contact form', description: 'A title, a line of text and a form people can send',
        build: () => frame({ padding: pad(56, 24), gap: 24, maxW: 720 }, [
            frame({ gap: 10 }, [heading('Write to us', 2), para('Send us a message and we will get back to you.')]),
            { ...makeNode('form'), name: 'Contact form' },
        ], { name: 'Contact form', tag: 'section' }),
    },
    {
        id: 'footer', name: 'Footer', description: 'Copyright and links (for full-canvas pages)',
        build: () => frame({ layout: 'row', padding: pad(32, 24), gap: 16, spread: true, ay: 'center', wrap: true, bg: '#f4f4f2' }, [
            text('© Your name', { size: 14, opacity: 0.7 }, { tag: 'p' }),
            frame({ layout: 'row', gap: 20, w: 'hug', stack: 'never', wrap: true }, ['About', 'Contact', 'Privacy'].map((l) => text(l, { size: 14, w: 'hug' }, { href: '/p/' + l.toLowerCase() }))),
        ], { name: 'Footer', tag: 'footer', bleed: true }),
    },
];

const page = (style: Style, children: DNode[]): Design => ({ version: 1, root: { id: 'root', type: 'frame', style: { maxW: 1200, ...style }, children } });
const section = (id: string): DNode => (SECTIONS.find((s) => s.id === id) as SectionPreset).build();

export const LAYOUTS: LayoutPreset[] = [
    { id: 'blank', name: 'Blank', description: 'An empty page', layout: 'theme', build: () => page({ gap: 32, padding: [32, 24, 64, 24] }, []) },
    { id: 'landing', name: 'Landing page', description: 'Hero, features, numbers, testimonial and a call to action', layout: 'theme',
        build: () => page({ gap: 24, padding: [0, 0, 64, 0] }, [section('hero-split'), section('features-3'), section('stats'), section('testimonial'), section('cta')]) },
    { id: 'about', name: 'About us', description: 'Story, pictures and a contact band', layout: 'theme',
        build: () => page({ gap: 16, padding: [0, 0, 64, 0] }, [section('hero-center'), section('image-text'), section('gallery'), section('contact')]) },
    { id: 'pricing-page', name: 'Pricing page', description: 'Plans and common questions', layout: 'theme',
        build: () => page({ gap: 16, padding: [0, 0, 64, 0] }, [section('pricing'), section('faq'), section('cta')]) },
    { id: 'coming-soon', name: 'Coming soon', description: 'A full-window dark page on its own', layout: 'canvas',
        build: () => ({ version: 1, root: { id: 'root', type: 'frame', style: { h: 'fill', bg: '#0d1426', ax: 'center', ay: 'center', padding: pad(48, 24), gap: 20 }, children: [
            text('SOON', { size: 14, weight: 700, ls: 4, color: '#8fa3cc', align: 'center' }),
            heading('Something new is on the way', 1, { color: '#ffffff', align: 'center', maxW: 760 }),
            para('Leave your email in the footer of our site and we will tell you first.', { color: '#c8d1e6', opacity: 1, align: 'center', maxW: 560 }),
        ] } }) },
    { id: 'canvas-landing', name: 'Full-canvas landing page', description: 'A landing page with its own footer, no theme around it', layout: 'canvas',
        build: () => page({ maxW: undefined, gap: 0 }, [section('hero-dark'), section('features-3'), section('testimonial'), section('footer')]) },
];
